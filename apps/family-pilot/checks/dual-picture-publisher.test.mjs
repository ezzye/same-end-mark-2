import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const built=await build({entryPoints:['src/dual-picture-publisher.ts'],bundle:true,platform:'node',format:'esm',write:false});const {startDualPicturePublisher}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const part=(kind,sequence,id)=>({kind,sequence,codecConfigId:id,bytes:new Uint8Array(100),track:'muxed',mediaStartMs:sequence*2000,durationMs:2000,mime:'video/mp4'});
function setup({failLive=false}={}){
 const originalTracks=[{stops:0,stop(){this.stops++}}],cloneTracks=[{stops:0,stop(){this.stops++}}];const clone={getTracks:()=>cloneTracks},stream={getTracks:()=>originalTracks,clone:()=>clone};const saved=[],seen=[],calls=[],stops=[],added=[],removed=[],failed=[],finished=[],ctl=new AbortController();
 const opts={signal:ctl.signal,width:640,height:360,videoBitrate:400000,audioBitrate:96000,videoFrameTiming:'native',onObject:async o=>saved.push(o),onState:()=>{},onAudioPacket:()=>{},onAudioSample:()=>{},onMediaOrigin:()=>{},experimentalAudio:{}};
 const deps={start:async(s,o)=>{const type=s===clone?'live':'saved';calls.push({type,o});if(type==='live'&&failLive)throw Error('second encoder unavailable');await o.onObject(part('init',0,type));return {stop:async()=>stops.push(type),setVideoBitrate:()=>true}},observe:(o,signal)=>seen.push({id:o.codecConfigId,seq:o.sequence,signal}),finish:s=>{finished.push(s);return true},addLive:p=>added.push(p),removeLive:p=>removed.push(p),syncLive:()=>{},liveFailed:e=>failed.push(e)};
 return {stream,opts,deps,saved,seen,calls,stops,added,removed,failed,finished,ctl,cloneTracks,originalTracks};
}
test('separates live and nominal streams, retains hooks only on nominal, and releases only clones',async()=>{
 const x=setup(),p=await startDualPicturePublisher(x.stream,x.opts,x.deps);assert.deepEqual(x.saved.map(o=>o.codecConfigId),['saved']);assert.deepEqual(x.seen.map(o=>o.id),['live']);assert.equal(x.added.length,1);
 const live=x.calls.find(x=>x.type==='live').o,normal=x.calls.find(x=>x.type==='saved').o;for(const hook of ['onAudioPacket','onAudioSample','onMediaOrigin','experimentalAudio']){assert.equal(live[hook],undefined);assert.ok(normal[hook])}
 assert.equal(live.videoFrameTiming,'native');assert.equal(normal.videoFrameTiming,'native');
 await live.onObject(part('media',1,'live'));await normal.onObject(part('media',1,'saved'));assert.deepEqual(x.seen.map(o=>o.id),['live','live']);assert.deepEqual(x.saved.map(o=>o.codecConfigId),['saved','saved']);
 await p.stop();assert.deepEqual(x.stops.sort(),['live','saved']);assert.equal(x.cloneTracks[0].stops,1);assert.equal(x.originalTracks[0].stops,0);assert.equal(x.removed.length,1);
});
test('second encoder startup failure falls back to original nominal live stream',async()=>{
 const x=setup({failLive:true}),p=await startDualPicturePublisher(x.stream,x.opts,x.deps);assert.deepEqual(x.seen.map(o=>o.id),['saved']);assert.equal(x.added.length,0);assert.equal(x.cloneTracks[0].stops,1);await p.stop();assert.equal(x.originalTracks[0].stops,0);
});
test('late live encoder failure ends only its own stream and leaves saved recording active',async()=>{
 const x=setup(),p=await startDualPicturePublisher(x.stream,x.opts,x.deps);const live=x.calls.find(c=>c.type==='live').o,normal=x.calls.find(c=>c.type==='saved').o;live.onState('error','hardware failed');assert.equal(x.failed[0],'hardware failed');assert.equal(x.finished[0],live.signal);assert.equal(x.cloneTracks[0].stops,1);await normal.onObject(part('media',1,'saved'));assert.equal(x.saved.at(-1).codecConfigId,'saved');assert.equal(x.seen.length,1);await p.stop();assert.equal(x.originalTracks[0].stops,0);
});
test('pending startup overflow forwards every nominal part including the triggering part exactly once',async()=>{
 const x=setup();let resolveLive;const liveReady=new Promise(r=>resolveLive=r);let liveStop=0;x.deps.start=async(s,o)=>{if(s!==x.stream)return liveReady;for(let n=0;n<=10;n++)await o.onObject(part(n?'media':'init',n,'saved'));return {stop:async()=>{}}};
 const p=await startDualPicturePublisher(x.stream,x.opts,x.deps);assert.deepEqual(x.seen.map(o=>o.seq),Array.from({length:11},(_,i)=>i));assert.equal(p.setVideoBitrate,undefined);assert.equal(x.cloneTracks[0].stops,1);
 resolveLive({stop:async()=>{liveStop++}});await new Promise(r=>setTimeout(r,0));assert.equal(liveStop,1);await p.stop();assert.equal(x.originalTracks[0].stops,0);
});
test('nominal startup failure stops an already-started live encoder and releases clones',async()=>{
 const x=setup();let liveStop=0;x.deps.start=async(s,o)=>{if(s===x.stream)throw Error('nominal failed');await o.onObject(part('init',0,'live'));return {stop:async()=>{liveStop++}}};
 await assert.rejects(startDualPicturePublisher(x.stream,x.opts,x.deps),/nominal failed/);await new Promise(r=>setTimeout(r,0));assert.equal(liveStop,1);assert.equal(x.cloneTracks[0].stops,1);assert.equal(x.originalTracks[0].stops,0);
});

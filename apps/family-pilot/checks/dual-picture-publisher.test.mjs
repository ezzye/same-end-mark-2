import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const built=await build({entryPoints:['src/dual-picture-publisher.ts'],bundle:true,platform:'node',format:'esm',write:false});const {startDualPicturePublisher,livePictureClock}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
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
test('the fine clip clock stays on the recording while both encoders sample at 25 frames per second',async()=>{
 const x=setup();
 const p=await startDualPicturePublisher(x.stream,{...x.opts,frameRate:25,videoFrameTiming:undefined,preciseClipTiming:true},x.deps);
 try{
  const live=x.calls.find(c=>c.type==='live').o,saved=x.calls.find(c=>c.type==='saved').o;
  assert.equal(saved.preciseClipTiming,true);assert.equal(live.preciseClipTiming,undefined);
  assert.equal(live.frameRate,25);assert.equal(saved.frameRate,25);
 }finally{await p.stop()}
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

const makeDraft=deps=>(stream,options)=>startDualPicturePublisher(stream,options,deps,options.signal);
test('three short drafts share one live init and keep filling the 30 second viewer buffer',async()=>{
  const x=setup(),start=makeDraft(x.deps);
  let sequence=0;
  for(let round=0;round<3;round++){
    const draft=await start(x.stream,x.opts);
    const live=x.calls.find(c=>c.type==='live').o;
    for(let i=0;i<14;i++)await live.onObject(part('media',++sequence,'live'));
    await draft.stop();
    assert.equal(live.signal.aborted,false);
    assert.equal(x.cloneTracks[0].stops,0);
    assert.equal(x.finished.length,0);
    if(round===1)assert.ok(x.seen.filter(p=>p.seq>0).length*2>=30);
  }
  assert.deepEqual(x.calls.map(c=>c.type),['live','saved','saved','saved']);
  assert.deepEqual(x.seen.map(p=>p.seq),Array.from({length:43},(_,i)=>i));
  assert.deepEqual(x.saved.map(p=>p.codecConfigId),['saved','saved','saved']);
  const live=x.calls[0].o;
  for(const hook of ['onAudioPacket','onAudioSample','onMediaOrigin','experimentalAudio']){
    assert.equal(live[hook],undefined);
    assert.ok(x.calls.slice(1).every(({o})=>o[hook]===x.opts[hook]));
  }
  assert.equal(live.videoFrameTiming,'native');
  x.ctl.abort();
  assert.equal(live.signal.aborted,true);
  assert.equal(x.seen[0].signal.aborted,true);
  assert.deepEqual(x.removed,x.added);
  assert.equal(x.cloneTracks[0].stops,1);
  assert.equal(x.originalTracks[0].stops,0);
  assert.deepEqual(x.stops,['saved','saved','saved','live']);
  await live.onObject(part('media',44,'live'));
  assert.equal(x.seen.length,43);
  await assert.rejects(start(x.stream,x.opts),{name:'AbortError'});
});

test('a late live failure retries once on the next draft and stale callbacks cannot stop its replacement',async()=>{
  const x=setup(),start=makeDraft(x.deps);
  const first=await start(x.stream,x.opts);
  const old=x.calls[0].o;
  old.onState('error','encoder failed');
  await first.stop();
  const second=await start(x.stream,x.opts);
  const current=x.calls[2].o;
  assert.equal(old.signal.aborted,true);
  assert.equal(current.signal.aborted,false);
  old.onState('capture-ended');
  await old.onObject(part('init',0,'stale'));
  await current.onObject(part('media',1,'live'));
  assert.deepEqual(x.seen.map(p=>p.id),['live','live','live']);
  assert.equal(x.failed.length,1);
  assert.equal(x.finished.length,1);
  assert.equal(x.added.length,2);
  assert.equal(x.removed.length,1);
  await second.stop();x.ctl.abort();
  assert.deepEqual(x.removed,x.added);
});

test('stop during draft live startup closes a late encoder without attaching it',async()=>{
  const x=setup(),normal=x.deps.start;
  let resolveLive,callbacks,closed=0;
  x.deps.start=async(s,o)=>{if(s===x.stream)return normal(s,o);callbacks=o;return new Promise(r=>{resolveLive=r})};
  const draft=makeDraft(x.deps)(x.stream,x.opts);
  await new Promise(r=>setImmediate(r));
  x.ctl.abort();
  assert.equal(callbacks.signal.aborted,true);
  await callbacks.onObject(part('init',0,'late'));
  resolveLive({stop:async()=>{closed++}});
  await assert.rejects(draft,{name:'AbortError'});
  await new Promise(r=>setImmediate(r));
  assert.equal(closed,1);
  assert.equal(x.added.length,0);
  assert.equal(x.seen.length,0);
  assert.equal(x.failed.length,0);
  assert.equal(x.cloneTracks[0].stops,1);
});

test('a device without a second encoder can still use the nominal recording',async()=>{
  const x=setup({failLive:true}),start=makeDraft(x.deps);
  const draft=await start(x.stream,x.opts);
  assert.equal(x.failed.length,0);
  assert.deepEqual(x.seen.map(p=>p.id),['saved']);
  assert.equal(x.saved.length,1);
  assert.equal(x.originalTracks[0].stops,0);
  assert.equal(x.cloneTracks[0].stops,1);
  await draft.stop();x.ctl.abort();
});

test('switching from continuous capture to short drafts preserves the live encoder until selection ends',async()=>{
  const x=setup(),selection=new AbortController(),backup=new AbortController();
  const regular=await startDualPicturePublisher(x.stream,x.opts,x.deps,selection.signal);
  const live=x.calls[0].o;
  await live.onObject(part('media',1,'live'));
  x.ctl.abort();await regular.stop();
  assert.equal(live.signal.aborted,false);
  const draft=await startDualPicturePublisher(x.stream,{...x.opts,signal:backup.signal},x.deps,selection.signal);
  await live.onObject(part('media',2,'live'));await draft.stop();
  assert.deepEqual(x.seen.map(p=>p.seq),[0,1,2]);
  assert.equal(x.added.length,1);
  assert.deepEqual(x.stops,['saved','saved']);
  selection.abort();
  assert.deepEqual(x.stops,['saved','saved','live']);
  assert.equal(live.signal.aborted,true);
  assert.deepEqual(x.added,x.removed);
  assert.equal(x.cloneTracks[0].stops,1);
  assert.equal(x.originalTracks[0].stops,0);
});

test('the selected second encoder has its own origin, retired on replacement, a second initialisation or stop',async()=>{
  for(const exit of ['stop','error','init']){
    const x=setup(),sel=new AbortController(),start=x.deps.start;
    let now=940;
    x.deps.liveNow=()=>now;
    x.deps.start=(stream,options)=>{
      if(stream!==x.stream){
        options.onMediaOrigin('earliest');now=1110;options.onMediaOrigin('latest');
      }
      return start(stream,options);
    };
    const p=await startDualPicturePublisher(x.stream,x.opts,x.deps,sel.signal);
    const live=x.calls.find(c=>c.type==='live').o;
    const id=livePictureClock(sel.signal);
    assert.equal(id.codecConfigId,'live');
    assert.equal(id.originEarliestMonoMs,940);assert.equal(id.originLatestMonoMs,1110);
    assert.equal(id.current(),true);
    assert.equal(livePictureClock(x.ctl.signal),undefined);
    assert.notEqual(live.onMediaOrigin,x.opts.onMediaOrigin);
    if(exit==='stop')sel.abort();
    if(exit==='error')live.onState('error','no longer live');
    if(exit==='init')await live.onObject(part('init',0,'different'));
    assert.equal(id.current(),false);assert.equal(livePictureClock(sel.signal),undefined);
    sel.abort();await p.stop();
  }
});

test('an unmeasured or missing second encoder leaves the live picture alone and offers no backup',async()=>{
  for(const failLive of [false,true]){
    const x=setup({failLive}),sel=new AbortController();
    x.deps.liveNow=()=>{throw Error('observer unavailable')};
    const p=await startDualPicturePublisher(x.stream,x.opts,x.deps,sel.signal);
    assert.equal(livePictureClock(sel.signal),undefined);
    assert.equal(x.seen[0].id,failLive?'saved':'live');
    sel.abort();await p.stop();
  }
});

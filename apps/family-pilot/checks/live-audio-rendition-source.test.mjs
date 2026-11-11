import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['src/live-audio-rendition-source.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createLiveAudioRenditionSource,LIVE_AUDIO_RENDITION_BITRATE}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
function fixture({blocked=false,onObject,cleanupWaitMs=30}={}){
  let callbacks, deliver, cancelled=0, finished=0, adds=0, closed=0, remuxState='idle', encoderState='pending';
  const gate=deferred(),done=deferred(),objects=[];
  const runtime={encoder(c){callbacks=c;return {start:async()=>{encoderState='started'},state:()=>encoderState,add:async()=>{adds++;if(blocked)await gate.promise},finish:async()=>{finished++;encoderState='finalized'},cancel:async()=>{cancelled++;encoderState='canceled'}}},remux(fn){deliver=fn;return {start:async()=>{remuxState='running'},tap:()=>true,finish:async()=>{remuxState='finished';done.resolve({state:'finished'})},cancel:()=>{remuxState='cancelled';done.resolve({state:'cancelled'})},status:()=>({state:remuxState,packets:0,queuedPackets:0,queuedBytes:0}),whenSettled:()=>done.promise,whenCleanup:async()=>({verified:true,pendingOperations:0,outputState:remuxState==='finished'?'finalized':'canceled'})}}};
  const handle=createLiveAudioRenditionSource({runtime,cleanupWaitMs,onObject:async obj=>{objects.push(obj);await onObject?.(obj)},onState:()=>{throw Error('observer')}});
  const sample=(rate=48000,frames=480)=>({sampleRate:rate,numberOfChannels:2,numberOfFrames:frames,timestamp:1,clone(){return {close(){closed++}}}});
  return {handle,sample,gate,objects,callbacks:()=>callbacks,deliver:o=>deliver(o),stats:()=>({adds,closed,cancelled,finished})};
}
test('encodes cloned samples serially and finishes without closing caller samples',async()=>{
 const f=fixture();f.handle.tap(f.sample());f.handle.tap(f.sample());const result=await f.handle.stop();assert.equal(result.state,'finished');assert.equal(result.samples,2);assert.equal(result.queuedSamples,0);assert.equal(f.stats().closed,2);assert.equal(f.stats().finished,1);assert.equal((await f.handle.whenSettled()).state,'finished');
});
test('queue overload disables optional encoder without throwing into capture',async()=>{
 const f=fixture({blocked:true});f.handle.tap(f.sample());await tick();for(let i=0;i<64;i++)assert.doesNotThrow(()=>f.handle.tap(f.sample()));assert.equal(f.handle.status().state,'failed');assert.match(f.handle.status().detail,/queue exceeded/);assert.equal(f.stats().closed,63);assert.equal(f.handle.status().queuedSamples,1);f.gate.resolve();await tick();assert.equal(f.stats().closed,64);assert.equal(f.handle.status().queuedSamples,0);
});
test('the experimental encoder accepts only the named 48 kbps target',async()=>{
 assert.equal(LIVE_AUDIO_RENDITION_BITRATE,48000);
 const f=fixture();f.handle.tap(f.sample());f.callbacks().config({codec:'mp4a.40.2',sampleRate:48000,numberOfChannels:1,bitrate:LIVE_AUDIO_RENDITION_BITRATE});assert.equal(f.handle.status().state,'running');assert.equal((await f.handle.stop('cancel')).cleanup.verified,true);
 const g=fixture();g.handle.tap(g.sample());g.callbacks().config({codec:'mp4a.40.2',sampleRate:48000,numberOfChannels:1,bitrate:32000});assert.equal(g.handle.status().state,'failed');assert.equal((await g.handle.whenSettled()).cleanup.verified,true);
});
test('rate changes and unexpected actual encoder format fail independently',async()=>{
 const f=fixture();f.handle.tap(f.sample());f.handle.tap(f.sample(44100));assert.equal(f.handle.status().state,'failed');assert.match(f.handle.status().detail,/sample rate changed/);
 const g=fixture();g.handle.tap(g.sample());g.callbacks().config({codec:'mp4a.40.2',sampleRate:48000,numberOfChannels:2,bitrate:LIVE_AUDIO_RENDITION_BITRATE});assert.equal(g.handle.status().state,'failed');assert.match(g.handle.status().detail,/encoder configuration/);
});
test('cancel fences later consumer callbacks and releases in-flight sample when add returns',async()=>{
 const f=fixture({blocked:true});f.handle.tap(f.sample());await tick();const cancelled=f.handle.stop('cancel');await f.deliver({kind:'init'});assert.equal(f.objects.length,0);assert.equal(f.stats().closed,0);f.gate.resolve();assert.equal((await cancelled).cleanup.verified,true);await tick();assert.equal(f.stats().closed,1);assert.equal(f.handle.status().queuedSamples,0);assert.equal(f.stats().finished,0);
});
test('finish without source samples is a failure, and clone exceptions never escape',async()=>{
 const f=fixture();assert.equal((await f.handle.stop()).state,'failed');
 const g=fixture();const s=g.sample();s.clone=()=>{throw Error('clone failed')};assert.doesNotThrow(()=>g.handle.tap(s));assert.equal(g.handle.status().state,'failed');assert.match(g.handle.status().detail,/clone failed/);
});

test('held encoder work reports cleanup unknown, not a false clean cancellation',async()=>{
 const f=fixture({blocked:true});f.handle.tap(f.sample());await tick();const result=await f.handle.stop('cancel');assert.equal(result.state,'cancelled');assert.equal(result.cleanup.verified,false);assert.ok(result.cleanup.pendingOperations>0);assert.equal(f.stats().closed,0);f.gate.resolve();await tick();assert.equal(f.stats().closed,1);
});

test('late encoder start is cancelled again and joined',async()=>{
 const gate=deferred();let state='pending',cancels=0;const done=deferred();let remuxState='idle';
 const runtime={encoder:()=>({state:()=>state,start:async()=>{await gate.promise;state='started'},add:async()=>{},finish:async()=>{},cancel:async()=>{cancels++;state='canceled'}}),remux:()=>({start:async()=>{remuxState='running'},tap:()=>true,finish:async()=>{},cancel:()=>{remuxState='cancelled';done.resolve({state:'cancelled'})},status:()=>({state:remuxState}),whenSettled:()=>done.promise,whenCleanup:async()=>({verified:true,pendingOperations:0,outputState:'canceled'})})};
 const h=createLiveAudioRenditionSource({runtime,cleanupWaitMs:100,onObject:async()=>{}});await tick();const stopping=h.stop('cancel');await tick();gate.resolve();const result=await stopping;assert.equal(result.cleanup.verified,true);assert.equal(cancels,2);assert.equal(state,'canceled');
});
test('rejected cancellation remains unverified even if output reports canceled',async()=>{
 const done=deferred();let state='pending';const runtime={encoder:()=>({state:()=>state,start:async()=>{state='started'},add:async()=>{},finish:async()=>{},cancel:async()=>{state='canceled';throw Error('release failed')}}),remux:()=>({start:async()=>{},tap:()=>true,finish:async()=>{},cancel:()=>done.resolve({state:'cancelled'}),status:()=>({state:'running'}),whenSettled:()=>done.promise,whenCleanup:async()=>({verified:true,pendingOperations:0,outputState:'canceled'})})};
 const h=createLiveAudioRenditionSource({runtime,cleanupWaitMs:100,onObject:async()=>{}});await tick();const result=await h.stop('cancel');assert.equal(result.cleanup.verified,false);assert.match(result.cleanup.detail,/release failed/);
});

test('held consumer is joined before cancellation can report verified cleanup',async()=>{
 const gate=deferred(),f=fixture({cleanupWaitMs:100,onObject:()=>gate.promise});await tick();const delivery=f.deliver({kind:'init'});await tick();let done=false;const cancelled=f.handle.stop('cancel').then(r=>{done=true;return r});await tick();assert.equal(done,false);gate.resolve();await delivery;assert.equal((await cancelled).cleanup.verified,true);
});
test('constructor callback failure cannot certify cleanup before the returned encoder is cancelled',async()=>{
 let state='pending',cancelled=0,remuxState='idle';const done=deferred();const runtime={encoder:callbacks=>{callbacks.config({codec:'wrong',numberOfChannels:1,sampleRate:48000,bitrate:LIVE_AUDIO_RENDITION_BITRATE});return{state:()=>state,start:async()=>{state='started'},add:async()=>{},finish:async()=>{},cancel:async()=>{cancelled++;state='canceled'}}},remux:()=>({start:async()=>{remuxState='running'},tap:()=>true,finish:async()=>{},cancel:()=>{remuxState='cancelled';done.resolve({state:'cancelled'})},status:()=>({state:remuxState}),whenSettled:()=>done.promise,whenCleanup:async()=>({verified:remuxState==='cancelled',pendingOperations:0,outputState:remuxState==='cancelled'?'canceled':'started'})})};
 const h=createLiveAudioRenditionSource({runtime,cleanupWaitMs:100,onObject:async()=>{}}),r=await h.whenSettled();assert.equal(r.state,'failed');assert.equal(r.cleanup.verified,true);assert.ok(cancelled>=1);assert.equal(state,'canceled');
});
test('cleanup snapshots cannot mutate internal evidence',async()=>{const f=fixture();const result=await f.handle.stop('cancel');assert.equal(result.cleanup.verified,true);result.cleanup.verified=false;assert.equal(f.handle.status().cleanup.verified,true)});

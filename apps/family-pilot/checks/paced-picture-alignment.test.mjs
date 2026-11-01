import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const bundle=await build({entryPoints:['checks/fixtures/paced-picture-alignment.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {observeAndAlignPicture}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
class FakeVideo {
  callbacks=new Map(); next=0; cancelled=[]; paused=false; seeking=false; readyState=4;
  requestVideoFrameCallback(callback){const id=++this.next;this.callbacks.set(id,callback);return id;}
  cancelVideoFrameCallback(id){this.cancelled.push(id);this.callbacks.delete(id);}
  frame(data){const [id,callback]=this.callbacks.entries().next().value;this.callbacks.delete(id);callback(performance.now(),data);}
}
function fixture({prime}={}) {
  const video=new FakeVideo(),audio={currentTime:10,paused:false,seeking:false,readyState:4},owner=new AbortController();let current=true,calls=0;
  const promise=observeAndAlignPicture({video,audio,offset:0,signal:owner.signal,isCurrent:()=>current,
    prime:async signal=>{calls++;return prime?prime(signal):{target:audio.currentTime};}});
  const frame=(mediaTime,presentedFrames,presentationTime=performance.now()+1)=>video.frame({mediaTime,presentedFrames,presentationTime});
  return {video,audio,owner,promise,frame,setCurrent:value=>current=value,get calls(){return calls}};
}
test('two fresh advancing pairs within 15 ms need no correction',async()=>{
  const f=fixture();f.frame(9.985,1);f.audio.currentTime=10.05;f.frame(10.035,2);
  const result=await f.promise;assert.equal(result.aligned,true);assert.equal(result.corrected,false);assert.equal(f.calls,0);assert.equal(result.samples.length,2);assert.equal(result.samples[1].audioTime,10.05);
});
test('presented frames 50 ms behind trigger exactly one prime even when element clocks agree',async()=>{
  const f=fixture();f.video.currentTime=10;f.frame(9.95,1);f.audio.currentTime=10.05;f.video.currentTime=10.05;f.frame(10,2);
  const result=await f.promise;assert.equal(result.aligned,true);assert.equal(result.corrected,true);assert.equal(f.calls,1);assert.equal(result.samples.length,2);
});
test('old, invalid, repeated and nonadvancing frames cannot form the two pairs',async()=>{
  const f=fixture();f.frame(9,1,-1);f.frame(NaN,2);f.frame(9.9,3);f.frame(9.9,4);f.frame(9.95,3);f.frame(9.95,4);
  const result=await f.promise;assert.deepEqual(result.samples.map(p=>p.presentedFrames),[3,4]);assert.equal(f.calls,1);
});
test('seeking and paused frames are skipped until both media are ready',async()=>{
  const f=fixture();
  f.video.seeking=true;f.frame(9.8,1);f.video.seeking=false;
  f.audio.paused=true;f.frame(9.85,2);f.audio.paused=false;
  f.audio.readyState=1;f.frame(9.9,3);f.audio.readyState=4;
  f.frame(9.985,4);f.audio.currentTime=10.05;f.frame(10.035,5);
  const result=await f.promise;
  assert.deepEqual(result.samples.map(p=>p.presentedFrames),[4,5]);
  assert.equal(result.corrected,false);
});
for(const reason of ['pause','close','supersede'])test(`${reason} cancels pending frame observation and disposes callback`,async()=>{
  const f=fixture();const stale=[...f.video.callbacks.values()][0];f.owner.abort();await assert.rejects(f.promise,/cancelled/);assert.equal(f.video.callbacks.size,0);stale(0,{mediaTime:1,presentedFrames:1,presentationTime:performance.now()+1});assert.equal(f.calls,0);assert.equal(f.video.callbacks.size,0);
});
test('owner change before a callback prevents correction',async()=>{
  const f=fixture();f.setCurrent(false);f.frame(9.9,1);await assert.rejects(f.promise,/cancelled/);assert.equal(f.calls,0);
});
test('abort during a held prime rejects and does not accept a late completion',async()=>{
  let release,signal;const f=fixture({prime:s=>{signal=s;return new Promise(resolve=>{release=resolve;});}});
  f.frame(9.9,1);f.frame(9.95,2);await tick();f.owner.abort();await assert.rejects(f.promise,/cancelled/);assert.equal(signal.aborted,true);release({});await tick();assert.equal(f.calls,1);
});
for(const reason of ['Correction target unavailable or too far','Correction target frame missed'])test(`prime failure propagates: ${reason}`,async()=>{
  const f=fixture({prime:async()=>{throw Error(reason);}});f.frame(9.9,1);f.frame(9.95,2);await assert.rejects(f.promise,new RegExp(reason));assert.equal(f.calls,1);
});
test('absolute deadline rejects an unpresented frame and disposes callback',{timeout:4000},async()=>{
  const f=fixture();f.audio.seeking=true;f.frame(9.985,1);f.frame(10.035,2);await assert.rejects(f.promise,/timed out/);assert.equal(f.video.callbacks.size,0);assert.equal(f.calls,0);
});

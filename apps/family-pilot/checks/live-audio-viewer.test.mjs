import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const timing=`export class AudioMp4Timing {constructor(b,first,rate){this.first=first;this.rate=rate} inspect(b){return {mapping:{timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000},fragment:{startTicks:(b[0]-1)*48000,durationTicks:48000}}}}`;
const native=`export function createExperimentalNativeAudio(el,mime,onState,rolling){globalThis.__audioNativeCreated=(globalThis.__audioNativeCreated||0)+1;let playing=false,playWork;const b=[];return {async append(kind,seq){if(kind==='media')b.push(seq);onState({state:'ready',intent:false,currentTime:0,buffered:[[0,b.length]],queuedBytes:0})},async play(){playing=true;globalThis.__plays=(globalThis.__plays||0)+1;if(globalThis.__nativePlay){playWork=globalThis.__nativePlay();await playWork}},async whenSettled(){if(playWork)await playWork},pause(){playing=false},end(){},async close(){},snapshot(){return {state:playing?'playing':'ready',intent:playing,currentTime:el.currentTime,buffered:[[0,b.length]],queuedBytes:0}}}}`;
const built=await build({entryPoints:['src/live-audio-viewer.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'fakes',setup(b){b.onResolve({filter:/\.\/(audio-mp4-timing|experimental-native-audio)$/},a=>({path:a.path,namespace:'fake'}));b.onLoad({filter:/.*/,namespace:'fake'},a=>({contents:a.path.includes('timing')?timing:native,loader:'js'}))}}]});
const {createLiveAudioViewer,liveReturnPosition,liveAudioTailStart}=await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString('base64')}`);
const map={timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000};
const desc=n=>({kind:n?'media':'init',track:'audio',sequence:n,startTicks:n?(n-1)*48000:0,durationTicks:n?48000:0});
const head=(epoch='A')=>({type:'live-audio-head',version:1,epochId:epoch,sequence:1,issuedAtMs:100000,expiresAtMs:115000,state:'running',map,init:desc(0),media:[desc(1),desc(2),desc(3),desc(4)]});
const flush=()=>new Promise(r=>setTimeout(r,10));
test('receive appends while silent; explicit back to live seeks latest with a buffer',async()=>{globalThis.__plays=0;const el={currentTime:0};const v=createLiveAudioViewer({element:el,now:()=>100000,fetch:async d=>new Uint8Array([d.sequence])});v.update(head());await flush();assert.equal(globalThis.__plays,0);assert.equal(v.status().bufferSeconds,4);assert.equal(v.status().receivedEdgeMs,4000);assert.equal(v.status().recordingId,'A');await v.backToLive();assert.equal(globalThis.__plays,1);assert.equal(el.currentTime,0.5);v.close()});
test('old epoch in-flight fetch cannot append or start playback',async()=>{let release;const gate=new Promise(r=>release=r);let count=0;const v=createLiveAudioViewer({element:{currentTime:0},now:()=>100000,fetch:async d=>{if(++count===1)await gate;return new Uint8Array([d.sequence])}});v.update(head('A'));v.update(head('B'));release();await flush();v.tick();await flush();assert.equal(v.status().epochId,'B');assert.equal(v.status().bufferSeconds,4);v.close()});

test('long paused position expires without decoder spinning; explicit return joins newest verified buffer',async()=>{globalThis.__audioNativeCreated=0;globalThis.__plays=0;const el={currentTime:0};const v=createLiveAudioViewer({element:el,now:()=>100000,fetch:async d=>new Uint8Array([d.sequence])});v.update(head());await flush();for(let last=5;last<=36;last++){const h=head();h.media=Array.from({length:6},(_,i)=>desc(last-5+i));v.update(h);await flush();if(v.status().positionExpired)break}assert.equal(v.status().positionExpired,true);assert.equal(v.status().receivedEdgeMs,null);const created=globalThis.__audioNativeCreated;for(let i=0;i<5;i++){const h=head();h.media=Array.from({length:6},(_,j)=>desc(36-5+j));v.update(h);v.tick();await flush()}assert.equal(globalThis.__audioNativeCreated,created);assert.equal(globalThis.__plays,0);await v.backToLive();assert.equal(v.status().positionExpired,false);assert.equal(v.status().joiningLatest,false);assert.equal(v.status().receivedEdgeMs,36000);assert.equal(globalThis.__plays,1);assert.equal(globalThis.__audioNativeCreated,created+1);v.close()});

test('clip ownership keeps latest live buffer silently for a long highlight',async()=>{globalThis.__audioNativeCreated=0;globalThis.__plays=0;const el={currentTime:0};const v=createLiveAudioViewer({element:el,now:()=>100000,fetch:async d=>new Uint8Array([d.sequence])});v.update(head());await flush();v.pause({keepLatest:true});for(let last=5;last<=46;last++){const h=head();h.media=Array.from({length:6},(_,i)=>desc(last-5+i));v.update(h);await flush()}assert.equal(v.status().positionExpired,false);assert.equal(v.status().receivedEdgeMs,46000);assert.equal(globalThis.__audioNativeCreated,1);assert.equal(globalThis.__plays,0);assert(el.currentTime>0);await v.backToLive();assert.equal(globalThis.__plays,1);v.close()});

test('new live audio needs a contiguous startup reserve and an ended short tail remains playable',async()=>{
 const v=createLiveAudioViewer({element:{currentTime:0},now:()=>100000,fetch:async d=>new Uint8Array([d.sequence])});const one=head();one.media=[desc(1)];v.update(one);await flush();assert.equal(v.status().bufferSeconds,1,JSON.stringify(v.status()));assert.equal(v.status().startReady,false);
 v.update({...one,state:'ended'});assert.equal(v.status().startReady,true);v.close();
});
test('return point is 3.5 seconds behind the newest edge, clamped within the latest range',()=>{
 assert.equal(liveReturnPosition(12,20),16.5);assert.equal(liveReturnPosition(19,20),19);assert.throws(()=>liveReturnPosition(20,19));assert.throws(()=>liveReturnPosition(NaN,1));
});

test('joining selects the shortest contiguous validated tail covering 3.5 seconds',()=>{
 const varied=[.2,.8,1.2,.8,.7,.6];let start=0;const h=head();h.media=varied.map((seconds,i)=>{const d={...desc(i+1),startTicks:start,durationTicks:seconds*48000};start+=d.durationTicks;return d});
 assert.equal(liveAudioTailStart(h).sequence,2); // Last four total 3.3 seconds; last five total 4.1.
 h.media=h.media.slice(-3);assert.equal(liveAudioTailStart(h).sequence,4); // insufficient retained tail: use all
 h.state='ended';assert.equal(liveAudioTailStart(h).sequence,4);
 h.media[1]={...h.media[1],durationTicks:0};assert.throws(()=>liveAudioTailStart(h),/tail timing/);
});
test('closing joins a held fetch rather than reporting false settlement',async()=>{let release,done=false;const gate=new Promise(r=>release=r);const v=createLiveAudioViewer({element:{currentTime:0},now:()=>100000,fetch:async()=>{await gate;return Uint8Array.of(0)}});v.update(head());v.close();const settled=v.whenSettled().then(x=>{done=true;return x});await flush();assert.equal(done,false);release();assert.equal((await settled).pendingOperations,0);});

test('hold receiving finishes an in-flight fetch then resumes without changing playback intent',async()=>{
 let release;const gate=new Promise(r=>release=r),seen=[];const el={currentTime:0};const v=createLiveAudioViewer({element:el,now:()=>100000,fetch:async d=>{seen.push(d.sequence);if(d.sequence===1)await gate;return Uint8Array.of(d.sequence)}});v.update(head());await flush();v.setReceiving(false);assert.equal(v.status().receivingHeld,true);release();await flush();assert.deepEqual(seen,[0,1]);assert.equal(v.status().bufferSeconds,1);v.setReceiving(true);await flush();assert.deepEqual(seen,[0,1,2,3,4]);assert.equal(v.status().receivingHeld,false);v.close();await v.whenSettled();
});
test('public play and back-to-live operations remain unsettled while raw play is held',async()=>{
 for(const action of ['play','back']){let release,done=false;globalThis.__nativePlay=()=>new Promise(r=>release=r);const v=createLiveAudioViewer({element:{currentTime:0},now:()=>100000,fetch:async d=>Uint8Array.of(d.sequence)});v.update(head());await flush();const attempt=action==='play'?v.play():v.backToLive();await flush();v.close();const settled=v.whenSettled().then(()=>done=true);await flush();assert.equal(done,false);release();await attempt;await settled;assert.equal(done,true);delete globalThis.__nativePlay;}
});
test('back-to-live wait is joined when closed before a held initial fetch resolves',async()=>{
 let release,done=false;const gate=new Promise(r=>release=r);const v=createLiveAudioViewer({element:{currentTime:0},now:()=>100000,fetch:async()=>{await gate;return Uint8Array.of(0)}});v.update(head());const back=v.backToLive().catch(()=>{});await flush();v.close();const settled=v.whenSettled().then(()=>done=true);await flush();assert.equal(done,false);release();await back;await settled;assert.equal(done,true);
});

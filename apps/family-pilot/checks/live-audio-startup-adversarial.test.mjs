import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

// The native fake exposes individual half-second appends and a controllable
// playhead. The coordinator, receiver and admission policy are real modules.
const timing=`export class AudioMp4Timing { inspect(b){return {mapping:{timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000},fragment:{startTicks:(b[0]-1)*24000,durationTicks:24000}}} }`;
const native=`export function createExperimentalNativeAudio(el,mime,onState){let start=null,end=0,playing=false;el.currentTime=0;const snapshot=()=>({state:playing?'playing':'ready',intent:playing,currentTime:el.currentTime,buffered:start===null?[]:[[start,end]],queuedBytes:0});globalThis.__nativeNotify=()=>onState(snapshot());return {async append(kind,seq){if(kind==='media'){if(start===null){start=(seq-1)/2;if(el.currentTime<start)el.currentTime=start}end=seq/2}onState(snapshot())},async play(){playing=true;globalThis.__starts++;onState(snapshot())},pause(){playing=false;onState(snapshot())},end(){},async close(){},snapshot}}`;
const built=await build({stdin:{contents:`export {createLiveAudioViewer,liveReturnPosition} from './src/live-audio-viewer';export {createProgrammePlayback} from './src/programme-playback';export {AdaptiveDeliveryPolicy} from './src/adaptive-delivery';`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'native-and-timing',setup(b){b.onResolve({filter:/\.\/(audio-mp4-timing|experimental-native-audio)$/},a=>({path:a.path,namespace:'fake'}));b.onLoad({filter:/.*/,namespace:'fake'},a=>({contents:a.path.includes('timing')?timing:native,loader:'js'}))}}]});
const {createLiveAudioViewer,liveReturnPosition,createProgrammePlayback,AdaptiveDeliveryPolicy}=await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString('base64')}`);
const desc=n=>({kind:n?'media':'init',track:'audio',sequence:n,startTicks:n?(n-1)*24000:0,durationTicks:n?24000:0});
const map={timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000};
const head=(epoch,count)=>({type:'live-audio-head',version:1,epochId:epoch,sequence:count,issuedAtMs:100000,expiresAtMs:115000,state:'running',map,init:desc(0),media:Array.from({length:Math.min(count,6)},(_,i)=>desc(count-Math.min(count,6)+i+1))});
const settle=()=>new Promise(r=>setTimeout(r,10));

test('half-second live fragments build startup reserve, admit optional media and preserve user intent',async()=>{
 globalThis.__starts=0;let queued=false,epoch='A',clock=1;const element={currentTime:0,buffered:{length:0,start(){return 0},end(){return 0}}};const policy=new AdaptiveDeliveryPolicy();let programme;
 const viewer=createLiveAudioViewer({element,now:()=>100000,fetch:async d=>new Uint8Array([d.sequence]),onChange:()=>{if(!queued){queued=true;queueMicrotask(()=>{queued=false;sync()})}}});
 const quiet={mute(){},pause(){},play(){}};
 programme=createProgrammePlayback({ports:{live:{mute(){},pause(){viewer.pause()},play(){return viewer.play()},seekLatest(){const b=element.buffered;if(b.length)element.currentTime=liveReturnPosition(b.start(b.length-1),b.end(b.length-1))}},video:quiet,audio:quiet}});
 function sync(){const s=viewer.status();const b=s.native?.buffered??[];element.buffered={length:b.length,start(i){return b[i][0]},end(i){return b[i][1]}};policy.setLiveAudio({required:true,atMs:clock++,bufferSeconds:s.bufferSeconds,stalled:s.stalled||!s.recordingId});programme.setLive({sourceId:epoch,available:b.length>0,connected:true,decodable:b.length>0&&!!s.native&&!['error','closed','ended'].includes(s.native.state),startReady:s.startReady,returnReady:s.returnReady,positionExpired:s.positionExpired})}
 programme.resume();viewer.update(head('A',1));await settle();assert.equal(viewer.status().bufferSeconds,.5);assert.equal(globalThis.__starts,0,'first fragment must not start playback');assert.equal(policy.liveAudioHealth(clock).critical,true);
 viewer.update(head('A',2));await settle();assert.equal(globalThis.__starts,0,'one second must still build the reserve');
 viewer.update(head('A',3));await settle();assert.equal(globalThis.__starts,0,'1.5 seconds is below the new reserve');
 viewer.update(head('A',4));await settle();assert.equal(globalThis.__starts,0,'two seconds is below the new reserve');
 viewer.update(head('A',5));await settle();assert.equal(globalThis.__starts,0,'2.5 seconds remains below reserve');
 viewer.update(head('A',6));await settle();assert.equal(globalThis.__starts,0,'the six-fragment head is still below reserve');assert.equal(viewer.status().startReady,false);
 const next=head('A',7);assert.equal(next.media.length,6);assert.equal(next.media[0].sequence,2);viewer.update(next);await settle();assert.equal(globalThis.__starts,1);assert.equal(programme.state.owner,'live');assert.equal(policy.liveAudioHealth(clock).critical,false,'startup buffer allows optional media admission');
 element.currentTime=3.3;globalThis.__nativeNotify();await settle();assert.equal(policy.liveAudioHealth(clock).critical,true);assert.equal(programme.state.owner,'live','low steady buffer must not pause a playing owner');assert.equal(globalThis.__starts,1);
 programme.pause();epoch='B';viewer.update(head('B',6));await settle();assert.equal(programme.state.intent,'paused');assert.equal(programme.state.owner,null);assert.equal(globalThis.__starts,1,'a new source must not undo a user pause');assert.equal(viewer.status().returnReady,false);
 viewer.update(head('B',7));await settle();assert.equal(viewer.status().returnReady,true);assert.equal(globalThis.__starts,1,'a later head must not undo a user pause');
 programme.backToLive();await settle();assert.equal(programme.state.intent,'live');assert.equal(programme.state.owner,'live');assert.equal(globalThis.__starts,2,'explicit return starts the new buffered source');viewer.close();
});

test('same-source return tests the latest range, not the old near-edge playhead',async()=>{
 globalThis.__starts=0;const element={currentTime:0};const viewer=createLiveAudioViewer({element,now:()=>100000,fetch:async d=>new Uint8Array([d.sequence])});
 viewer.update(head('A',6));await settle();assert.equal(viewer.status().returnReady,false);viewer.update(head('A',7));await settle();viewer.pause({keepLatest:true});element.currentTime=3.4;globalThis.__nativeNotify();await settle();
 assert.equal(viewer.status().startReady,false);assert.equal(viewer.status().returnReady,true);assert.equal(globalThis.__starts,0,'borrowed sound must remain paused');
 await viewer.backToLive();assert.equal(element.currentTime,0);assert.equal(globalThis.__starts,1);viewer.close();
});

test('short ended native tail is return-ready without undoing explicit pause',async()=>{
 globalThis.__starts=0;const element={currentTime:0};const viewer=createLiveAudioViewer({element,now:()=>100000,fetch:async d=>new Uint8Array([d.sequence])});const terminal=head('A',1);terminal.state='ended';viewer.update(terminal);await settle();viewer.pause();element.currentTime=.49;globalThis.__nativeNotify();
 assert.equal(viewer.status().returnReady,true);assert.equal(globalThis.__starts,0);await viewer.backToLive();assert.equal(element.currentTime,0);assert.equal(globalThis.__starts,1);viewer.close();
});

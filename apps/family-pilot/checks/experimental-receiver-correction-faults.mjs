// Controlled held seek: an old correction must not pause a newer play intent.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['checks/fixtures/experimental-paced-receiver.ts'],bundle:true,write:false,platform:'node',format:'esm',plugins:[{name:'native-boundaries',setup(build){
  build.onResolve({filter:/native-marker-observer$/},()=>({path:'marker',namespace:'stub'}));
  build.onResolve({filter:/experimental-native-audio$/},()=>({path:'audio',namespace:'stub'}));
  build.onLoad({filter:/.*/,namespace:'stub'},args=>({loader:'js',contents:args.path==='marker'?`export async function createNativeMarkerObserver(){return {dispose(){},sampleClock(){},events(){return {events:[],overflow:false}}}}`:`export function createExperimentalNativeAudio(el){let intent=false;return {play:async()=>{intent=true;el.paused=false},pause:()=>{intent=false;el.paused=true},close:async()=>{},snapshot:()=>({intent,state:intent?'playing':'paused',currentTime:el.currentTime,buffered:[],queuedBytes:0}),append:async()=>{},end(){}}}`}));
}}]});
class MediaElement extends EventTarget {
  constructor(tag){super();this.tag=tag;this.current=.0;this.paused=true;this.seeking=false;this.ended=false;this.readyState=4;this.buffered={length:1,start:()=>0,end:()=>10};this.disableRemotePlayback=false;this.frames=new Map();this.nextFrame=0;}
  get currentTime(){return this.current;} set currentTime(value){this.current=value; /* deliberately held seek */}
  set src(value){this.source=value;if(this.tag==='video'&&value)queueMicrotask(()=>FakeMedia.latest.dispatchEvent(new Event('sourceopen')));} get src(){return this.source||'';}
  async play(){this.paused=false;} pause(){this.paused=true;} load(){} removeAttribute(){this.source='';} remove(){}
  requestVideoFrameCallback(fn){const id=++this.nextFrame;this.frames.set(id,fn);return id;} cancelVideoFrameCallback(id){this.frames.delete(id);} present(mediaTime,count){const [id,fn]=[...this.frames.entries()].at(-1);this.frames.delete(id);fn(performance.now(),{mediaTime,presentedFrames:count,presentationTime:performance.now()+1});}
}
class FakeMedia extends EventTarget {static latest;readyState='open';constructor(){super();FakeMedia.latest=this;}addSourceBuffer(){return {mode:'segments',updating:false};}}
class FakeContext {state='running';sampleRate=48000;currentTime=1;baseLatency=0;outputLatency=0;destination={};async resume(){}async close(){this.state='closed';}createAnalyser(){return {fftSize:0,frequencyBinCount:32,smoothingTimeConstant:0,connect(){},disconnect(){}};}createMediaElementSource(){return {connect(){},disconnect(){}};}}
globalThis.window=globalThis;globalThis.document={body:{append(){}},createElement:tag=>tag==='canvas'?{getContext:()=>({})}:new MediaElement(tag)};
globalThis.AudioContext=FakeContext;globalThis.MediaSource=FakeMedia;URL.createObjectURL=()=> 'blob:held';URL.revokeObjectURL=()=>{};
await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const created=[];globalThis.document.createElement=tag=>{const item=tag==='canvas'?{getContext:()=>({})}:new MediaElement(tag);created.push({tag,item});return item;};
const next=await globalThis.createPacedReceiver('audio/mp4; codecs="mp4a.40.2"','video/mp4');const audio=created.find(x=>x.tag==='audio').item,video=created.find(x=>x.tag==='video').item;
audio.currentTime=.1;await next.play();
const held=next.alignPicture(0);video.present(0,1);video.present(.01,2);await Promise.resolve();
next.pause();await next.play();await assert.rejects(held,/cancelled/);
assert.equal(video.paused,false);assert.equal(next.stats().audio.intent,true);
video.dispatchEvent(new Event('seeked'));await Promise.resolve();assert.equal(video.paused,false);

// Unbuffered and excessive jumps must fail before any seek or restart.
video.currentTime=0;video.buffered={length:1,start:()=>1,end:()=>2};
let attempt=next.alignPicture(0);video.present(0,3);video.present(.01,4);
await assert.rejects(attempt,/unavailable or too far/);
assert.equal(video.currentTime,0);assert.equal(video.paused,false);
video.buffered={length:1,start:()=>0,end:()=>10};audio.currentTime=1;
attempt=next.alignPicture(0);video.present(0,5);video.present(.01,6);
await assert.rejects(attempt,/unavailable or too far/);
assert.equal(video.currentTime,0);assert.equal(video.paused,false);

// Once seek completes, a pending native play cannot restart a cancelled correction.
audio.currentTime=.1;let releasePlay;const nativePlay=video.play.bind(video);
video.play=()=>new Promise(resolve=>{releasePlay=()=>{video.paused=false;resolve();};});
attempt=next.alignPicture(0);video.present(0,7);video.present(.01,8);await Promise.resolve();
video.dispatchEvent(new Event('seeked'));await Promise.resolve();await Promise.resolve();
assert.equal(typeof releasePlay,'function');next.pause();await assert.rejects(attempt,/cancelled/);
releasePlay();await Promise.resolve();await Promise.resolve();assert.equal(video.paused,true);
video.play=nativePlay;video.currentTime=0;await next.play();
attempt=next.alignPicture(0);video.present(0,9);video.present(.01,10);await Promise.resolve();
video.dispatchEvent(new Event('seeked'));
for(let i=0;i<20&&video.frames.size<2;i++)await new Promise(resolve=>setTimeout(resolve,0));
assert.equal(video.frames.size,2);video.present(.1,11);const aligned=await attempt;
assert.equal(aligned.corrected,true);assert.equal(aligned.result.target,.1);
assert.equal(aligned.result.pair.audioTime,.1);assert.equal(aligned.result.pair.mediaTime,.1);

// The captured frame must be compared with audio at callback time, not the old seek target.
video.currentTime=0;audio.currentTime=.1;
attempt=next.alignPicture(0);video.present(0,12);video.present(.01,13);await Promise.resolve();
video.dispatchEvent(new Event('seeked'));
for(let i=0;i<20&&video.frames.size<2;i++)await new Promise(resolve=>setTimeout(resolve,0));
assert.equal(video.frames.size,2);audio.currentTime=.4;video.present(.1,14);
await assert.rejects(attempt,/target frame missed/);
await next.close();
console.log('correction ownership, target limits and held play checks passed');

// Controlled held seek: an old correction must not pause a newer play intent.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['checks/fixtures/experimental-paced-receiver.ts'],bundle:true,write:false,platform:'node',format:'esm',plugins:[{name:'native-boundaries',setup(build){
  build.onResolve({filter:/native-marker-observer$/},()=>({path:'marker',namespace:'stub'}));
  build.onResolve({filter:/experimental-native-audio$/},()=>({path:'audio',namespace:'stub'}));
  build.onLoad({filter:/.*/,namespace:'stub'},args=>({loader:'js',contents:args.path==='marker'?`export async function createNativeMarkerObserver(){return {dispose(){},sampleClock(){},events(){return {events:[],overflow:false}}}}`:`export function createExperimentalNativeAudio(el){let intent=false;return {play:async()=>{intent=true;el.paused=false},pause:()=>{intent=false;el.paused=true},close:async()=>{},snapshot:()=>({intent,state:intent?'playing':'paused',currentTime:el.currentTime,buffered:[],queuedBytes:0}),append:async()=>{},end(){}}}`}));
}}]});
class MediaElement extends EventTarget {
  constructor(tag){super();this.tag=tag;this.current=.0;this.paused=true;this.ended=false;this.readyState=4;this.buffered={length:1,start:()=>0,end:()=>10};this.disableRemotePlayback=false;}
  get currentTime(){return this.current;} set currentTime(value){this.current=value; /* deliberately held seek */}
  set src(value){this.source=value;if(this.tag==='video'&&value)queueMicrotask(()=>FakeMedia.latest.dispatchEvent(new Event('sourceopen')));} get src(){return this.source||'';}
  async play(){this.paused=false;} pause(){this.paused=true;} load(){} removeAttribute(){this.source='';} remove(){}
  requestVideoFrameCallback(){return 1;} cancelVideoFrameCallback(){}
}
class FakeMedia extends EventTarget {static latest;readyState='open';constructor(){super();FakeMedia.latest=this;}addSourceBuffer(){return {mode:'segments',updating:false};}}
class FakeContext {state='running';sampleRate=48000;currentTime=1;baseLatency=0;outputLatency=0;destination={};async resume(){}async close(){this.state='closed';}createAnalyser(){return {fftSize:0,frequencyBinCount:32,smoothingTimeConstant:0,connect(){},disconnect(){}};}createMediaElementSource(){return {connect(){},disconnect(){}};}}
globalThis.window=globalThis;globalThis.document={body:{append(){}},createElement:tag=>tag==='canvas'?{getContext:()=>({})}:new MediaElement(tag)};
globalThis.AudioContext=FakeContext;globalThis.MediaSource=FakeMedia;URL.createObjectURL=()=> 'blob:held';URL.revokeObjectURL=()=>{};
await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const created=[];globalThis.document.createElement=tag=>{const item=tag==='canvas'?{getContext:()=>({})}:new MediaElement(tag);created.push({tag,item});return item;};
const next=await globalThis.createPacedReceiver('audio/mp4; codecs="mp4a.40.2"','video/mp4');const audio=created.find(x=>x.tag==='audio').item,video=created.find(x=>x.tag==='video').item;
audio.currentTime=.1;await next.play();const held=next.primeVideoToAudio(0,.2);await Promise.resolve();next.pause();await next.play();await assert.rejects(held,/cancelled/);
assert.equal(video.paused,false);assert.equal(next.stats().audio.intent,true);video.dispatchEvent(new Event('seeked'));await Promise.resolve();assert.equal(video.paused,false);await next.close();
console.log('held correction cannot pause a newer play intent');

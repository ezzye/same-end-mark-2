// Real native-audio adapter and audio-master coordinator, with controlled browser elements/MSE.
// These tests do not establish native browser decoding or audible playback.
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({entryPoints:['src/experimental-native-audio.ts','src/audio-master-playout.ts'],bundle:true,write:false,outdir:'out',platform:'node',format:'esm',plugins:[{name:'video-stub',setup(b){b.onResolve({filter:/^\.\/playout$/},()=>({path:'video',namespace:'stub'}));b.onLoad({filter:/.*/,namespace:'stub'},()=>({loader:'js',contents:`export function createPlayout({element}) {return {append:async()=>{},play:()=>element.play(),pause:()=>element.pause(),end(){},close:async()=>element.pause(),stats:()=>({})};}`}));}}]});
const load=async name=>import('data:text/javascript;base64,'+Buffer.from(built.outputFiles.find(f=>f.path.endsWith('/'+name+'.js')).contents).toString('base64'));
const {createExperimentalNativeAudio}=await load('experimental-native-audio'),{createAudioMasterPlayout}=await load('audio-master-playout');
class FakeBuffer extends EventTarget {updating=false;mode='';buffered={length:0};appendBuffer(){this.updating=true;queueMicrotask(()=>{this.updating=false;this.dispatchEvent(new Event('updateend'));});}abort(){this.updating=false;}}
class FakeMedia extends EventTarget {static isTypeSupported(){return true;}readyState='open';buffer=new FakeBuffer();addSourceBuffer(){return this.buffer;}endOfStream(){this.readyState='ended';}}
class FakeElement extends EventTarget {src='';currentTime=0;buffered={length:1,start:()=>0,end:()=>5};paused=true;ended=false;seeking=false;readyState=4;dataset={};playCount=0;callbacks=new Map();next=0;
 async play(){this.playCount++;this.paused=false;}pause(){this.paused=true;}after(){}remove(){}removeAttribute(){this.src='';}load(){}requestVideoFrameCallback(cb){const id=++this.next;this.callbacks.set(id,cb);return id;}cancelVideoFrameCallback(id){this.callbacks.delete(id);}}
const oldMedia=Object.getOwnPropertyDescriptor(globalThis,'MediaSource'),oldDocument=Object.getOwnPropertyDescriptor(globalThis,'document'),oldCreate=URL.createObjectURL,oldRevoke=URL.revokeObjectURL;
Object.defineProperty(globalThis,'MediaSource',{configurable:true,value:FakeMedia});URL.createObjectURL=()=> 'blob:test';URL.revokeObjectURL=()=>{};
after(()=>{if(oldMedia)Object.defineProperty(globalThis,'MediaSource',oldMedia);else delete globalThis.MediaSource;if(oldDocument)Object.defineProperty(globalThis,'document',oldDocument);else delete globalThis.document;URL.createObjectURL=oldCreate;URL.revokeObjectURL=oldRevoke;});
const tick=()=>new Promise(r=>setTimeout(r,0)),mime='audio/mp4; codecs="mp4a.40.2"';
test('real adapter resumes retained tail after EOS request and rejects actual native end',async()=>{
 const el=new FakeElement(),adapter=createExperimentalNativeAudio(el,mime);await adapter.append('init',0,new Uint8Array([1]));await adapter.append('media',1,new Uint8Array([2]));await adapter.play();adapter.pause();adapter.end();await tick();assert.equal(adapter.snapshot().state,'ending');await assert.rejects(adapter.append('media',2,new Uint8Array([3])),/ending/);
 await adapter.play();assert.equal(el.paused,false);assert.equal(adapter.snapshot().state,'playing');el.currentTime=4;assert.equal(adapter.snapshot().currentTime,4);
 el.ended=true;el.paused=true;el.dispatchEvent(new Event('ended'));assert.equal(adapter.snapshot().state,'ended');const count=el.playCount;await assert.rejects(adapter.play(),/cannot play/);assert.equal(el.playCount,count);await adapter.close();
});
test('native ended property rejects replay even before its ended event arrives',async()=>{
 const el=new FakeElement(),adapter=createExperimentalNativeAudio(el,mime);await adapter.append('init',0,new Uint8Array([1]));el.ended=true;await assert.rejects(adapter.play(),/cannot play/);assert.equal(el.playCount,0);await adapter.close();
});
test('coordinator resumes sound tail after pause and EOS request without replay after native end',async()=>{
 const video=new FakeElement(),audio=new FakeElement();globalThis.document={createElement:()=>audio};const map={timescale:1000,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:1000,editMediaTimeTicks:0,movieTimescale:1000};
 const player=createAudioMasterPlayout({element:video,audioMap:map,videoMap:map,startCommonSeconds:0,firstAudioSequence:1});await player.append({kind:'init',track:'audio',sequence:0,mime},new Uint8Array([1]));const starting=player.play();await tick();for(const [id,cb] of video.callbacks){video.callbacks.delete(id);cb(0,{mediaTime:0});}await starting;
 player.pause();player.end('audio');await tick();await player.play();assert.equal(audio.paused,false);audio.currentTime=1;video.currentTime=1;assert.equal(player.stats().audioTime,1);
 audio.ended=true;audio.paused=true;audio.dispatchEvent(new Event('ended'));const count=audio.playCount;await player.play();assert.equal(audio.playCount,count,'ended audio must not replay');assert.equal(video.paused,false,'remaining picture tail keeps playing');video.currentTime=2;assert.equal(player.stats().videoTime,2);assert.equal(player.stats().intent,true);await player.close();
});
test('native end cannot be overwritten by an already queued EOS request',async()=>{
 const el=new FakeElement(),adapter=createExperimentalNativeAudio(el,mime);await adapter.append('init',0,new Uint8Array([1]));adapter.end();el.ended=true;el.dispatchEvent(new Event('ended'));await tick();assert.equal(adapter.snapshot().state,'ended');await assert.rejects(adapter.play(),/cannot play/);await adapter.close();
});
test('play immediately after EOS request can resume while EOS completion is queued',async()=>{
 const el=new FakeElement(),adapter=createExperimentalNativeAudio(el,mime);await adapter.append('init',0,new Uint8Array([1]));adapter.end();await adapter.play();await tick();assert.equal(adapter.snapshot().state,'playing');assert.equal(el.paused,false);await adapter.close();
});

test('queued EOS does not claim playing while native play is unresolved',async()=>{
 const el=new FakeElement(),adapter=createExperimentalNativeAudio(el,mime);await adapter.append('init',0,new Uint8Array([1]));let release;el.play=()=>{el.playCount++;return new Promise(resolve=>{release=()=>{el.paused=false;resolve();};});};adapter.end();const pending=adapter.play();await tick();assert.equal(el.paused,true);assert.equal(adapter.snapshot().state,'ending');release();await pending;assert.equal(adapter.snapshot().state,'playing');await adapter.close();
});
test('queued EOS cannot claim playing when native play rejects',async()=>{
 const el=new FakeElement(),adapter=createExperimentalNativeAudio(el,mime);await adapter.append('init',0,new Uint8Array([1]));let reject;el.play=()=>new Promise((_,r)=>{reject=r;});adapter.end();const pending=adapter.play();await tick();assert.equal(adapter.snapshot().state,'ending');reject(Error('permission denied'));await assert.rejects(pending,/permission denied/);assert.equal(adapter.snapshot().state,'blocked');assert.equal(el.paused,true);await adapter.close();
});

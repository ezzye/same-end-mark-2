import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const stubs={
  './playout':`export function createPlayout({element,onState}) { element.reportNativeVideoError=()=>onState('error','native video decode failed'); return {append:async()=>{}, play:()=>element.play(), pause:()=>element.pause(),end(){},close:async()=>element.pause(),stats:()=>({})};}`,
  './experimental-native-audio':`export function createExperimentalNativeAudio(element,mime,onState) {element.reportNativeAudioError=()=>onState({state:'error',detail:'native audio decode failed'});let intent=false; return {append:async()=>{}, play:async()=>{intent=true; await element.play()},pause:()=>{intent=false;element.pause()},end(){},close:async()=>element.pause(),snapshot:()=>({state:'ready',intent,currentTime:element.currentTime,buffered:[[0,100]],queuedBytes:0})};}`,
};
const built=await build({entryPoints:['src/audio-master-playout.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'boundaries',setup(b){b.onResolve({filter:/^\.\/(playout|experimental-native-audio)$/},args=>({path:args.path,namespace:'stub'}));b.onLoad({filter:/.*/,namespace:'stub'},args=>({contents:stubs[args.path],loader:'js'}));}}]});
const {createAudioMasterPlayout}=await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString('base64')}`);
class Element extends EventTarget {
  constructor(){super();this.dataset={};this.attached=false;this.currentTime=0;this.readyState=4;this.seeking=false;this.paused=true;this.playbackRate=1;this.buffered={length:1,start:()=>0,end:()=>100};this.callbacks=new Map();this.next=0;}
  play(){this.paused=false;return this.playPromise||Promise.resolve();} pause(){this.paused=true;} after(child){child.attached=true;} remove(){this.attached=false;}
  requestVideoFrameCallback(callback){const id=++this.next;this.callbacks.set(id,callback);return id;}
  cancelVideoFrameCallback(id){this.callbacks.delete(id);}
}
const map={timescale:1000,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:1000,editMediaTimeTicks:0,movieTimescale:1000};
const init={kind:'init',track:'audio',sequence:0,mime:'audio/mp4; codecs="mp4a.40.2"'};
function setup(){const video=new Element(),audio=new Element();globalThis.document={createElement:()=>audio};const states=[];const player=createAudioMasterPlayout({element:video,audioMap:map,videoMap:map,startCommonSeconds:0,firstAudioSequence:1,onState:s=>states.push(s)});return {video,audio,player,states};}
test('pause cancels a held play and late resolution does not revive it',async()=>{const {video,audio,player}=setup();let release;video.playPromise=new Promise(resolve=>{release=resolve});await player.append(init,new Uint8Array([1]));const playing=player.play();await new Promise(resolve=>setTimeout(resolve,0));player.pause();await assert.rejects(playing,/cancelled/);release();await new Promise(resolve=>setTimeout(resolve,0));assert.equal(video.paused,true);assert.equal(audio.paused,true);assert.equal(player.stats().intent,false);await player.close();});
test('a video element cannot be reused until its previous owner closes',async()=>{const {video,player}=setup();assert.throws(()=>createAudioMasterPlayout({element:video,audioMap:map,videoMap:map,startCommonSeconds:0,firstAudioSequence:1}),/owner/);await player.close();const replacement=createAudioMasterPlayout({element:video,audioMap:map,videoMap:map,startCommonSeconds:0,firstAudioSequence:1});await replacement.close();});
test('pause during a held alignment seek prevents a late resume',async()=>{const {video,audio,player}=setup();let target=0;Object.defineProperty(video,'currentTime',{configurable:true,get:()=>target,set:value=>{target=value;video.seeking=true;}});const originalPlay=video.play.bind(video);video.play=()=>{audio.currentTime=.05;return originalPlay();};await player.append(init,new Uint8Array([1]));const pending=player.play();await new Promise(resolve=>setTimeout(resolve,0));assert.equal(video.seeking,true);player.pause();await assert.rejects(pending,/cancelled/);video.seeking=false;video.dispatchEvent(new Event('seeked'));await new Promise(resolve=>setTimeout(resolve,0));assert.equal(player.stats().intent,false);assert.equal(video.paused,true);assert.equal(audio.paused,true);assert.equal(video.callbacks.size,0);await player.close();});
test('video recovery follows a buffered audio clock without pausing audio',async()=>{const {video,audio,player}=setup();let target=0;Object.defineProperty(video,'currentTime',{configurable:true,get:()=>target,set:value=>{target=value;video.seeking=true;queueMicrotask(()=>{video.seeking=false;video.dispatchEvent(new Event('seeked'));});}});const present=()=>{for(const [id,callback] of video.callbacks){video.callbacks.delete(id);callback(0,{mediaTime:target});}};await player.append(init,new Uint8Array([1]));const started=player.play();await new Promise(resolve=>setTimeout(resolve,0));present();await started;audio.currentTime=5;await player.append({kind:'media',track:'muxed',sequence:1},new Uint8Array([1]));await new Promise(resolve=>setTimeout(resolve,0));assert.equal(audio.paused,false);assert.equal(target,5);for(let i=0;i<7;i++){audio.currentTime=5+i*.1;target=audio.currentTime;for(const [id,callback] of video.callbacks){video.callbacks.delete(id);callback(i*100,{mediaTime:target});}await new Promise(resolve=>setTimeout(resolve,0));}assert.equal(player.stats().presentedSkewSeconds,0);assert.equal(player.stats().intent,true);await player.close();});
test('recovery waits when the audio position is outside the video buffer',async()=>{const {video,audio,player}=setup();await player.append(init,new Uint8Array([1]));const started=player.play();await new Promise(resolve=>setTimeout(resolve,0));for(const [id,callback] of video.callbacks){video.callbacks.delete(id);callback(0,{mediaTime:0});}await started;audio.currentTime=110;await player.append({kind:'media',track:'muxed',sequence:1},new Uint8Array([1]));assert.equal(video.currentTime,0);assert.equal(audio.paused,false);assert.equal(player.stats().intent,true);await player.close();});
test('late old play resolution cannot pause a replacement owner',async()=>{const {video,player}=setup();let release;video.playPromise=new Promise(resolve=>{release=resolve});await player.append(init,new Uint8Array([1]));const pending=player.play();await new Promise(resolve=>setTimeout(resolve,0));await player.close();await assert.rejects(pending,/cancelled/);video.playPromise=undefined;const replacement=createAudioMasterPlayout({element:video,audioMap:map,videoMap:map,startCommonSeconds:0,firstAudioSequence:1});await replacement.append(init,new Uint8Array([1]));const start=replacement.play();await new Promise(resolve=>setTimeout(resolve,0));for(const [id,callback] of video.callbacks){video.callbacks.delete(id);callback(0,{mediaTime:0});}await start;release();await new Promise(resolve=>setTimeout(resolve,0));assert.equal(video.paused,false);assert.equal(replacement.stats().intent,true);await replacement.close();});
test('pause after initial seek resolves but before continuation never invokes play',async()=>{const video=new Element(),audio=new Element();globalThis.document={createElement:()=>audio};let audioTime=0,videoTime=0,plays=0;for(const [el,get,set] of [[audio,()=>audioTime,value=>{audioTime=value;}],[video,()=>videoTime,value=>{videoTime=value;}]]){Object.defineProperty(el,'currentTime',{get,set});el.play=()=>{plays++;el.paused=false;return Promise.resolve();};}const player=createAudioMasterPlayout({element:video,audioMap:map,videoMap:map,startCommonSeconds:1,firstAudioSequence:1});await player.append(init,new Uint8Array([1]));const pending=player.play();audio.dispatchEvent(new Event('seeked'));video.dispatchEvent(new Event('seeked'));player.pause();await assert.rejects(pending,/cancelled/);assert.equal(plays,0);assert.equal(audio.paused,true);assert.equal(video.paused,true);await player.close();});

test('owned sound element is attached and removed despite a video close failure',async()=>{const {video,audio,player}=setup();assert.equal(audio.attached,true);assert.equal(audio.dataset.role,'independent-audio');video.pause=()=>{throw Error('controlled native pause failure')};await assert.rejects(player.close(),/cleanup/);assert.equal(audio.attached,false);video.pause=()=>{};const replacement=createAudioMasterPlayout({element:video,audioMap:map,videoMap:map,startCommonSeconds:0,firstAudioSequence:1});await replacement.close();assert.equal(audio.attached,false);});

const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
async function recoverySetup(){
  const ctx=setup(),{video,audio,player}=ctx;let videoTime=0;
  Object.defineProperty(video,'currentTime',{get:()=>videoTime,set:value=>{videoTime=value;video.seeking=true;queueMicrotask(()=>{video.seeking=false;video.dispatchEvent(new Event('seeked'));});}});
  let audioPauses=0;const originalPause=audio.pause.bind(audio);audio.pause=()=>{audioPauses++;originalPause();};
  const frame=async(now,media,audioTime)=>{videoTime=media;audio.currentTime=audioTime;const pending=[...video.callbacks];for(const [id,callback] of pending){video.callbacks.delete(id);callback(now,{mediaTime:media});}await tick();};
  await player.append(init,new Uint8Array([1]));const started=player.play();await tick();await frame(0,0,0);await started;
  const recover=async()=>{audio.currentTime=5;await player.append({kind:'media',track:'muxed',sequence:1},new Uint8Array([1]));await tick();};
  return {...ctx,frame,recover,getAudioPauses:()=>audioPauses};
}
for(const [label,offset,rate] of [['behind',-.2,1.25],['ahead',.2,.8]])test(`recovery corrects video ${label}, settles and proves 500 ms at normal rate`,async()=>{
  const {video,audio,player,states,frame,recover,getAudioPauses}=await recoverySetup();await recover();
  await frame(10,5+offset,5);assert.equal(video.playbackRate,rate);assert.equal(getAudioPauses(),0);
  await frame(110,5.1,5.1);assert.equal(video.playbackRate,1);
  await frame(210,5.2,5.25);assert.equal(video.playbackRate,1,'hysteresis retains normal rate at 50 ms');
  for(let i=3;i<=9;i++)await frame(i*100+10,5+i*.1,5+i*.1);
  assert.equal(video.playbackRate,1);assert.equal(player.stats().intent,true);assert.equal(audio.paused,false);assert.equal(getAudioPauses(),0);assert.ok(player.stats().recoveryTrace.length>=8);assert.equal(states.includes('picture-delayed'),false);await player.close();
});
test('recovery timeout restores rate and preserves sound without retrying on append',async()=>{
  const {video,audio,player,states,frame,recover,getAudioPauses}=await recoverySetup();await recover();await frame(10,4.8,5);assert.equal(video.playbackRate,1.25);
  await new Promise(resolve=>setTimeout(resolve,3100));assert.equal(video.playbackRate,1);assert.equal(audio.paused,false);assert.equal(getAudioPauses(),0);assert.equal(player.stats().intent,true);assert.ok(states.includes('picture-delayed'));
  await player.append({kind:'media',track:'muxed',sequence:2},new Uint8Array([1]));assert.equal(video.callbacks.size,0);let audioPlays=0;const play=audio.play.bind(audio);audio.play=()=>{audioPlays++;return play();};const retry=player.play();await tick();await frame(100,5,5);for(let i=1;i<=7;i++)await frame(100+i*100,5+i*.1,5+i*.1);await retry;assert.equal(audioPlays,0);assert.equal(getAudioPauses(),0);await player.close();
});
test('pause during recovery cancels frame observation and restores rate',async()=>{
  const {video,audio,player,frame,recover}=await recoverySetup();await recover();await frame(10,4.8,5);assert.equal(video.playbackRate,1.25);player.pause();await tick();assert.equal(video.playbackRate,1);assert.equal(video.callbacks.size,0);assert.equal(audio.paused,true);assert.equal(player.stats().intent,false);await player.close();
});
test('automatic recovery waits for a buffered picture while sound remains playing',async()=>{
  const {video,audio,player,states}=await recoverySetup();audio.currentTime=110;await player.append({kind:'media',track:'muxed',sequence:1},new Uint8Array([1]));await tick();assert.equal(states.includes('picture-delayed'),false);assert.equal(audio.paused,false);assert.equal(video.playbackRate,1);assert.equal(player.stats().recoveryTrace.length,0);await player.close();
});
test('native video decode failure remains fatal while recovering',async()=>{
  const {video,audio,player,states,frame,recover}=await recoverySetup();await recover();await frame(10,4.8,5);video.reportNativeVideoError();await tick();assert.equal(video.playbackRate,1);assert.equal(audio.paused,true);assert.equal(player.stats().intent,false);assert.ok(states.includes('error'));assert.equal(video.callbacks.size,0);await player.close();
});
test('pause then play cancels old recovery and can recover again without stale rate restoration',async()=>{
  const {video,audio,player,frame,recover}=await recoverySetup();await recover();await frame(10,4.8,5);assert.equal(video.playbackRate,1.25);
  player.pause();const playing=player.play();await tick();assert.equal(video.playbackRate,1);await frame(100,4.8,5);assert.equal(video.playbackRate,1.25);
  await frame(200,5.1,5.1);for(let i=3;i<=9;i++)await frame(i*100,5+i*.1-.1,5+i*.1-.1);await playing;assert.equal(video.playbackRate,1);assert.equal(audio.paused,false);await player.close();
});
test('close during recovery cannot alter a replacement owner',async()=>{
  const {video,player,frame,recover}=await recoverySetup();await recover();await frame(10,4.8,5);await player.close();const replacement=createAudioMasterPlayout({element:video,audioMap:map,videoMap:map,startCommonSeconds:0,firstAudioSequence:1});video.playbackRate=.9;await tick();assert.equal(video.playbackRate,.9);await replacement.close();
});
test('native audio decode failure remains fatal while recovering',async()=>{
  const {video,audio,player,states,frame,recover}=await recoverySetup();await recover();await frame(10,4.8,5);audio.reportNativeAudioError();await tick();assert.equal(video.playbackRate,1);assert.equal(audio.paused,true);assert.equal(player.stats().intent,false);assert.ok(states.includes('error'));await player.close();
});
test('a failed picture seek reports delay and preserves sound',async()=>{
  const {video,audio,player,states}=await recoverySetup();Object.defineProperty(video,'currentTime',{configurable:true,get:()=>0,set:()=>{throw Error('controlled seek failure');}});audio.currentTime=5;await player.append({kind:'media',track:'muxed',sequence:1},new Uint8Array([1]));await tick();assert.equal(audio.paused,false);assert.equal(player.stats().intent,true);assert.ok(states.includes('picture-delayed'));await player.close();
});
test('new play waits for an aborted native seek before issuing another seek',async()=>{
  const {video,audio,player,frame}=await recoverySetup();let videoTime=0,assignments=[];
  Object.defineProperty(video,'currentTime',{configurable:true,get:()=>videoTime,set:value=>{assignments.push(value);videoTime=value;video.seeking=true;}});
  audio.currentTime=5;await player.append({kind:'media',track:'muxed',sequence:1},new Uint8Array([1]));await tick();assert.deepEqual(assignments,[5]);
  player.pause();const playing=player.play();await tick();assert.deepEqual(assignments,[5]);audio.currentTime=6;video.seeking=false;video.dispatchEvent(new Event('seeked'));await tick();assert.deepEqual(assignments,[5,6]);video.seeking=false;video.dispatchEvent(new Event('seeked'));await tick();
  await frame(100,6,6);for(let i=1;i<=7;i++)await frame(100+i*100,6+i*.1,6+i*.1);await playing;assert.equal(audio.paused,false);await player.close();
});
test('rate reset failure does not prevent pause or owner cleanup',async()=>{
  const {video,audio,player}=await recoverySetup();Object.defineProperty(video,'playbackRate',{configurable:true,get:()=>1,set:()=>{throw Error('controlled rate failure');}});
  assert.doesNotThrow(()=>player.pause());assert.equal(audio.paused,true);assert.equal(video.paused,true);await assert.rejects(player.close(),/cleanup/);assert.equal(audio.attached,false);
  Object.defineProperty(video,'playbackRate',{configurable:true,writable:true,value:1});const replacement=createAudioMasterPlayout({element:video,audioMap:map,videoMap:map,startCommonSeconds:0,firstAudioSequence:1});await replacement.close();
});
test('throwing native seek setter removes its listeners before close and retry',async()=>{
  const {video,audio,player}=await recoverySetup();const active=new Map(),add=video.addEventListener.bind(video),remove=video.removeEventListener.bind(video);
  video.addEventListener=(type,listener,options)=>{if(type==='seeked'||type==='error')active.set(listener,type);return add(type,listener,options);};video.removeEventListener=(type,listener,options)=>{active.delete(listener);return remove(type,listener,options);};
  Object.defineProperty(video,'currentTime',{configurable:true,get:()=>0,set:()=>{throw Error('controlled seek setter failure');}});audio.currentTime=5;
  await player.append({kind:'media',track:'muxed',sequence:1},new Uint8Array([1]));await tick();assert.equal(active.size,0);await player.close();assert.equal(active.size,0);
});
test('repeated play with 50 ms picture lag leaves healthy audio untouched',async()=>{
  const {video,audio,player,frame}=await recoverySetup();let pauses=0,plays=0;const pause=audio.pause.bind(audio),play=audio.play.bind(audio);audio.pause=()=>{pauses++;pause();};audio.play=()=>{plays++;return play();};
  await frame(100,0,.05);await player.play();assert.equal(pauses,0);assert.equal(plays,0);assert.equal(audio.paused,false);assert.equal(video.callbacks.size,0);await player.close();
});
test('resume with 50 ms lag aligns video without a second audio pause or play',async()=>{
  const {audio,player,frame}=await recoverySetup();let pauses=0,plays=0;const pause=audio.pause.bind(audio),play=audio.play.bind(audio);audio.pause=()=>{pauses++;pause();};audio.play=()=>{plays++;return play();};
  player.pause();await frame(100,0,.05);const resumed=player.play();await tick();assert.equal(pauses,1);assert.equal(plays,1);
  await frame(200,.05,.05);for(let i=1;i<=7;i++)await frame(200+i*100,.05+i*.1,.05+i*.1);await resumed;assert.equal(pauses,1);assert.equal(plays,1);assert.equal(audio.paused,false);await player.close();
});
test('play joining a recovery rejects when pause cancels that recovery',async()=>{
  const {player,recover}=await recoverySetup();await recover();const joining=player.play();player.pause();await assert.rejects(joining,/cancelled/);await player.close();
});
test('explicit play resumes only independently paused video and leaves audio alone',async()=>{
  const {video,audio,player}=await recoverySetup();let audioPlays=0,audioPauses=0,videoPlays=0;const ap=audio.play.bind(audio),az=audio.pause.bind(audio),vp=video.play.bind(video);audio.play=()=>{audioPlays++;return ap();};audio.pause=()=>{audioPauses++;az();};video.play=()=>{videoPlays++;return vp();};video.paused=true;
  await player.play();assert.equal(videoPlays,1);assert.equal(audioPlays,0);assert.equal(audioPauses,0);assert.equal(video.paused,false);assert.equal(audio.paused,false);await player.close();
});
test('explicit play resumes only independently paused audio and leaves video alone',async()=>{
  const {video,audio,player}=await recoverySetup();let audioPlays=0,videoPlays=0,videoPauses=0;const ap=audio.play.bind(audio),vp=video.play.bind(video),vz=video.pause.bind(video);audio.play=()=>{audioPlays++;return ap();};video.play=()=>{videoPlays++;return vp();};video.pause=()=>{videoPauses++;vz();};audio.paused=true;
  await player.play();assert.equal(audioPlays,1);assert.equal(videoPlays,0);assert.equal(videoPauses,0);assert.equal(audio.paused,false);assert.equal(video.paused,false);await player.close();
});
test('concurrent resume calls coalesce and both reject promptly on pause',async()=>{
  const {video,audio,player}=await recoverySetup();let release,videoPlays=0,audioPlays=0;video.paused=true;video.play=()=>{videoPlays++;return new Promise(resolve=>{release=resolve});};const ap=audio.play.bind(audio);audio.play=()=>{audioPlays++;return ap();};
  const first=player.play(),second=player.play();await tick();assert.equal(videoPlays,1);player.pause();await Promise.all([assert.rejects(first,/cancelled/),assert.rejects(second,/cancelled/)]);assert.equal(audioPlays,0);release();await tick();await player.close();
});
test('explicit play resumes picture paused during an existing recovery',async()=>{
  const {video,audio,player,frame,recover}=await recoverySetup();await recover();let videoPlays=0,audioPlays=0;const vp=video.play.bind(video),ap=audio.play.bind(audio);video.play=()=>{videoPlays++;return vp();};audio.play=()=>{audioPlays++;return ap();};video.paused=true;const joining=player.play();await tick();assert.equal(videoPlays,1);assert.equal(audioPlays,0);assert.equal(video.paused,false);
  await frame(100,5,5);for(let i=1;i<=7;i++)await frame(100+i*100,5+i*.1,5+i*.1);await joining;assert.equal(audio.paused,false);await player.close();
});
test('resume checks whether the other element paused while its native play was pending',async()=>{
  const {video,audio,player}=await recoverySetup();let release,videoPlays=0,audioPlays=0;video.paused=true;video.play=()=>{videoPlays++;return new Promise(resolve=>{release=()=>{video.paused=false;resolve();};});};const ap=audio.play.bind(audio);audio.play=()=>{audioPlays++;return ap();};const playing=player.play();await tick();audio.paused=true;release();await playing;assert.equal(videoPlays,1);assert.equal(audioPlays,1);assert.equal(audio.paused,false);await player.close();
});
test('held picture waits through audio appends then recovers automatically when video covers the sound clock',async()=>{
  const {video,audio,player,states,frame,getAudioPauses}=await recoverySetup();let end=4;video.buffered={length:1,start:()=>0,end:()=>end};
  audio.currentTime=5;await player.append({kind:'media',track:'audio',sequence:1},new Uint8Array([1]));await tick();assert.equal(player.stats().recoveryTrace.length,0);assert.equal(states.includes('picture-delayed'),false);assert.equal(audio.paused,false);assert.equal(getAudioPauses(),0);
  audio.currentTime=5.2;await player.append({kind:'media',track:'audio',sequence:2},new Uint8Array([1]));await tick();assert.equal(player.stats().recoveryTrace.length,0);assert.equal(video.callbacks.size,0);
  end=10;await player.append({kind:'media',track:'muxed',sequence:1},new Uint8Array([1]));await tick();assert.equal(video.currentTime,5.2);assert.equal(audio.paused,false);
  await frame(100,5.2,5.2);for(let i=1;i<=7;i++)await frame(100+i*100,5.2+i*.1,5.2+i*.1);assert.ok(player.stats().recoveryTrace.length>=6);assert.equal(states.includes('picture-delayed'),false);assert.equal(getAudioPauses(),0);assert.equal(video.playbackRate,1);await player.close();
});
test('automatic recovery waits again if the audio clock outruns the buffer during a previous seek',async()=>{
  const {video,audio,player,states,frame}=await recoverySetup();let end=6;video.buffered={length:1,start:()=>0,end:()=>end};video.seeking=true;audio.currentTime=5;
  await player.append({kind:'media',track:'audio',sequence:1},new Uint8Array([1]));await tick();audio.currentTime=7;video.seeking=false;video.dispatchEvent(new Event('seeked'));await tick();assert.equal(states.includes('picture-delayed'),false);assert.equal(audio.paused,false);assert.equal(video.callbacks.size,0);
  end=10;await player.append({kind:'media',track:'muxed',sequence:1},new Uint8Array([1]));await tick();await frame(100,7,7);for(let i=1;i<=7;i++)await frame(100+i*100,7+i*.1,7+i*.1);assert.ok(player.stats().recoveryTrace.length>=6);assert.equal(states.includes('picture-delayed'),false);await player.close();
});
test('new covering data arriving while prior-seek recovery unwinds triggers one automatic recheck',async()=>{
  const {video,audio,player,states,frame}=await recoverySetup();let end=6;video.buffered={length:1,start:()=>0,end:()=>end};video.seeking=true;audio.currentTime=5;
  await player.append({kind:'media',track:'audio',sequence:1},new Uint8Array([1]));await tick();audio.currentTime=7;video.seeking=false;video.dispatchEvent(new Event('seeked'));
  await Promise.resolve();end=10;await player.append({kind:'media',track:'muxed',sequence:1},new Uint8Array([1]));await tick();assert.equal(video.currentTime,7);assert.equal(audio.paused,false);assert.equal(states.includes('picture-delayed'),false);
  await frame(100,7,7);for(let i=1;i<=7;i++)await frame(100+i*100,7+i*.1,7+i*.1);assert.ok(player.stats().recoveryTrace.length>=6);await player.close();
});
test('repeated unbuffered appends do not seek or start frame observation',async()=>{
  const {video,audio,player,states}=await recoverySetup();let seeks=0;Object.defineProperty(video,'currentTime',{configurable:true,get:()=>0,set:()=>{seeks++;}});video.buffered={length:1,start:()=>0,end:()=>4};audio.currentTime=5;
  for(let i=1;i<=10;i++)await player.append({kind:'media',track:'audio',sequence:i},new Uint8Array([1]));await tick();assert.equal(seeks,0);assert.equal(video.callbacks.size,0);assert.equal(player.stats().recoveryTrace.length,0);assert.equal(states.includes('picture-delayed'),false);assert.equal(audio.paused,false);await player.close();
});
const edgeAudioMap={timescale:44100,firstPtsTicks:0,editMediaTimeTicks:2112,firstCommonTicks:-2112,commonTimescale:44100,movieTimescale:1000};
async function edgeStartup({common=.019,audioTime=.018999,firstCommon=19,pts=1,videoTime=1/30,ranges=[[1/30,10]],shiftedAudio=false,shouldPass=true,error=/Correction target is not buffered/}){
  const video=new Element(),audio=new Element();globalThis.document={createElement:()=>audio};
  const audioMap=shiftedAudio?{timescale:1000,firstPtsTicks:0,editMediaTimeTicks:0,firstCommonTicks:-10,commonTimescale:1000,movieTimescale:1000}:edgeAudioMap;
  const videoMap={timescale:30,firstPtsTicks:pts,editMediaTimeTicks:0,firstCommonTicks:firstCommon,commonTimescale:1000,movieTimescale:1000};
  audio.currentTime=audioTime;video.currentTime=videoTime;video.buffered={length:ranges.length,start:i=>ranges[i][0],end:i=>ranges[i][1]};
  const player=createAudioMasterPlayout({element:video,audioMap,videoMap,startCommonSeconds:common,firstAudioSequence:1});await player.append(init,new Uint8Array([1]));
  const pending=player.play();if(shouldPass){await tick();for(const [id,callback] of video.callbacks){video.callbacks.delete(id);callback(0,{mediaTime:videoTime});}await pending;assert.equal(audio.paused,false);}else await assert.rejects(pending,error);
  await player.close();
}
for(const scenario of [
  {name:'nonzero PTS first edge'},
  {name:'late join first edge',common:.519,audioTime:.518999,videoTime:.5333333333333333,ranges:[[.5333333333333333,10]]},
  {name:'zero native video start',pts:0,videoTime:0,ranges:[[0,10]]},
  {name:'negative source common at common zero',common:0,audioTime:.009999,firstCommon:-10,pts:0,videoTime:.01,ranges:[[.01,10]],shiftedAudio:true},
])test(`startup accepts rounded clock at ${scenario.name}`,async()=>{await edgeStartup(scenario);});
test('startup rejects target more than two microseconds below first edge',async()=>{await edgeStartup({audioTime:.018997,shouldPass:false});});
test('startup does not clamp an interior buffer gap',async()=>{await edgeStartup({common:.519,audioTime:.518999,videoTime:.5333333333333333,ranges:[[0,.3],[.5333333333333333,10]],shouldPass:false});});
test('startup does not clamp when the requested start is not the first edge',async()=>{await edgeStartup({common:.0191,audioTime:.018999,videoTime:1/30+.0001,shouldPass:false});});
test('automatic recovery does not clamp a clock just below a buffer start',async()=>{
  const {video,audio,player,states}=await recoverySetup();video.buffered={length:2,start:i=>i?5:0,end:i=>i?10:1};audio.currentTime=4.999999;
  await player.append({kind:'media',track:'muxed',sequence:1},new Uint8Array([1]));await tick();assert.equal(player.stats().recoveryTrace.length,0);assert.equal(video.callbacks.size,0);assert.equal(states.includes('picture-delayed'),false);assert.equal(audio.paused,false);await player.close();
});

test('initial video seek accepts requested start one microsecond below first edge',async()=>{await edgeStartup({common:.018999,audioTime:.018999});});
test('initial video seek rejects requested start more than two microseconds below first edge',async()=>{await edgeStartup({common:.018997,audioTime:.018997,shouldPass:false,error:/Playback target is not buffered/});});

test('initial readiness uses the signed target in each actual range, not pre-seek clocks',async()=>{
  const video=new Element(),audio=new Element();globalThis.document={createElement:()=>audio};
  const ranges=(xs)=>({length:xs.length,start:i=>xs[i][0],end:i=>xs[i][1]});
  audio.buffered=ranges([[10,14]]);video.buffered=ranges([[10,14]]);audio.currentTime=10;video.currentTime=0;
  const player=createAudioMasterPlayout({element:video,audioMap:map,videoMap:map,startCommonSeconds:11,firstAudioSequence:10});
  try{
    assert.equal(player.readyToPlay(1),false,'sound adapter not initialized');await player.append(init,new Uint8Array([1]));
    assert.equal(player.readyToPlay(1),true);assert.equal(video.currentTime,0,'readiness must not seek');assert.equal(audio.currentTime,10);
    for(const gap of [[[10,10.5],[11.5,14]],[[0,5]]]){video.buffered=ranges(gap);assert.equal(player.readyToPlay(0),false);}
    video.buffered=ranges([[11,12]]);assert.equal(player.readyToPlay(1),true);assert.equal(player.readyToPlay(1.001),false);
    video.buffered=ranges([[11,11.05]]);assert.equal(player.readyToPlay(0),false,'initial seek retains 50ms end guard');
    video.buffered=ranges([[10,14]]);audio.buffered=ranges([[10,10.5],[11.5,14]]);assert.equal(player.readyToPlay(0),false);
    assert.equal(player.readyToPlay(NaN),false);assert.equal(player.readyToPlay(-1),false);
  }finally{await player.close();}assert.equal(player.readyToPlay(0),false);
});

test('initial readiness retains only the existing two-microsecond first-video-edge allowance',async()=>{
  for(const [edge,allowed] of [[1.000001,true],[1.000003,false]]){
    const video=new Element(),audio=new Element();globalThis.document={createElement:()=>audio};video.buffered={length:1,start:()=>edge,end:()=>4};audio.buffered={length:1,start:()=>0,end:()=>4};
    const player=createAudioMasterPlayout({element:video,audioMap:map,videoMap:map,startCommonSeconds:1,firstAudioSequence:1});try{await player.append(init,new Uint8Array([1]));assert.equal(player.readyToPlay(0),allowed);}finally{await player.close();}
  }
});

test('initial readiness maps a shared target independently into audio and video clocks',async()=>{
  const video=new Element(),audio=new Element();globalThis.document={createElement:()=>audio};
  // Common 11 s maps to native audio 13 s and native video 8 s.
  const audioMap={...map,firstCommonTicks:-2000};
  const videoMap={...map,firstCommonTicks:3000};
  audio.buffered={length:1,start:()=>13,end:()=>15};video.buffered={length:1,start:()=>8,end:()=>10};
  const player=createAudioMasterPlayout({element:video,audioMap,videoMap,startCommonSeconds:11,firstAudioSequence:10});
  try{
    await player.append(init,new Uint8Array([1]));assert.equal(player.readyToPlay(1),true);
    audio.buffered={length:1,start:()=>11,end:()=>12};assert.equal(player.readyToPlay(0),false);
    audio.buffered={length:1,start:()=>13,end:()=>15};video.buffered={length:1,start:()=>11,end:()=>12};assert.equal(player.readyToPlay(0),false);
  }finally{await player.close();}
});

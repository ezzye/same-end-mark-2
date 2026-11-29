import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({stdin:{contents:"export {createClipViewer} from './src/clip-viewer';export {createClipAudioPlayer} from './src/clip-audio-player';",resolveDir:process.cwd(),sourcefile:'hold-test.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createClipViewer,createClipAudioPlayer}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
function setup(sharedPause=false,onAutomaticEnd){
 const originalURL=globalThis.URL,created=[],revoked=[],videoCalls=[],audioCalls=[];
 globalThis.URL={createObjectURL(){const url='blob:'+created.length;created.push(url);return url},revokeObjectURL(url){revoked.push(url)}};
 class Media extends EventTarget{classList={add(){},remove(){}};src='';ended=false;paused=true;playing=false;plays=0;play(){this.plays++;this.playing=true;this.paused=false;this.dispatchEvent(new Event('play'));return Promise.resolve()}pause(){this.paused=true;if(this.playing){this.playing=false;this.dispatchEvent(new Event('pause'))}}removeAttribute(){this.src=''}load(){}}
 const video=new Media(),audio=new Media(),now=Date.now(),cards=[{clipId:'a',durationMs:30000,manifest:{sha256:'a'.repeat(64)},issuedAtMs:now,totalBytes:3,expiresAtMs:now+60000}],assets=[{clipId:'a',signature:'a',expiresAtMs:now+60000,audioDescriptor:{lengthBytes:3}}];
 let videoDownload=async(id,signal)=>{videoCalls.push({id,signal});return [Uint8Array.of(1,2,3)]};
 const viewer=createClipViewer({cards:()=>cards,has:()=>false,available:()=>1,download:(id,signal)=>videoDownload(id,signal),current:()=>true,video,status(){},transfer(){},changed(){}});
 let audioDownload=async(id,signal)=>{audioCalls.push({id,signal});return Uint8Array.of(1,2,3)};
 const player=createClipAudioPlayer({...(onAutomaticEnd?{delivery:()=>({decide:()=>({allowed:true,reservationId:1}),begin:()=>true,settle(){},cancel(){}})}:{}),cards:()=>assets,current:()=>true,usable:()=>true,download:(id,signal)=>audioDownload(id,signal),audio,
  acquire:()=>viewer.setHeld(true),release:()=>viewer.setHeld(false),onAutomaticEnd:()=>onAutomaticEnd?.(viewer.held),
  onUserPause:sharedPause?()=>{viewer.stop();viewer.setHeld(true)}:undefined,
  onUserPlay:sharedPause?()=>{if(viewer.userPaused){viewer.setHeld(true);viewer.start('highlights')}}:undefined,changed(){},status(){}});
 return {viewer,player,video,audio,cards,assets,videoCalls,audioCalls,created,revoked,set videoDownload(fn){videoDownload=fn},set audioDownload(fn){audioDownload=fn},close(){player.stop();viewer.stop();globalThis.URL=originalURL}};
}

test('an unfinished automatic sound download must not hold playing video',async()=>{
 const h=setup(false,()=>{});try{const d=deferred();h.audioDownload=()=>d.promise;h.viewer.start('highlights');await tick();assert(h.video.playing);assert(h.player.selectAutomatic('a'));await tick();assert.equal(h.viewer.held,false);assert.equal(h.video.playing,true);assert.equal(h.player.ownsPlayback,false);h.player.stop();d.resolve(Uint8Array.of(1,2,3));await tick();assert.equal(h.audio.plays,0)}finally{h.close()}
});

test('audio selection holds video and its release resumes automatic viewing without resetting mode',async()=>{
 const h=setup();try{h.viewer.start('highlights');await tick();assert.equal(h.video.plays,1);
  h.player.select('a');await tick();assert(h.viewer.held);assert.equal(h.video.playing,false);assert.equal(h.audio.plays,1);assert(h.viewer.enabled);assert.equal(h.viewer.mode,'highlights');
  h.player.stop();await tick();await tick();assert.equal(h.viewer.held,false);assert(h.video.plays>=2);assert.equal(h.audio.playing,false);
 }finally{h.close()}
});

test('hold cancels an abort-resistant video fetch and latest pending plays only after release',async()=>{
 const h=setup();try{const d=deferred();h.videoDownload=(id,signal)=>{h.videoCalls.push({id,signal});return h.videoCalls.length===1?d.promise:Promise.resolve([Uint8Array.of(1,2,3)])};
  h.viewer.start('highlights');await tick();h.player.select('a');await tick();assert(h.videoCalls[0].signal.aborted);
  h.cards.push({clipId:'new',durationMs:30000,manifest:{sha256:'b'.repeat(64)},issuedAtMs:Date.now()+1,totalBytes:3,expiresAtMs:Date.now()+60000});h.viewer.observe();d.resolve([Uint8Array.of(1,2,3)]);await tick();
  assert.equal(h.video.plays,0);assert.deepEqual(h.videoCalls.map(x=>x.id),['a']);h.player.stop();await tick();await tick();
  assert.deepEqual(h.videoCalls.map(x=>x.id),['a','new']);assert.equal(h.video.plays,1);
 }finally{h.close()}
});

test('user video pause survives audio hold and same-room reconnect',async()=>{
 const h=setup();try{h.viewer.start('highlights');await tick();h.video.pause();assert(h.viewer.userPaused);
  h.player.select('a');await tick();assert(h.viewer.held);h.viewer.suspend();h.viewer.reattach();h.player.stop();await tick();
  assert(h.viewer.enabled);assert(h.viewer.userPaused);assert.equal(h.video.plays,1);
 }finally{h.close()}
});

test('manual video selection after stopping audio has a single playback owner',async()=>{
 const h=setup();try{h.player.select('a');await tick();assert(h.audio.playing);assert(h.viewer.held);
  // The app's manual-video action relinquishes audio before requesting video.
  h.player.stop();h.viewer.request('a','play');await tick();await tick();
  assert.equal(h.audio.playing,false);assert(h.video.playing);assert.equal(h.viewer.held,false);assert.equal(h.player.ownsPlayback,false);
 }finally{h.close()}
});

test('audio pause prevents automatic video after expiry, removal and reconnect',async()=>{
 const h=setup(true);try{h.viewer.start('highlights');await tick();h.player.select('a');await tick();const count=h.video.plays;
 h.player.pause();assert(h.player.userPaused);assert(h.viewer.userPaused);assert.equal(h.viewer.enabled,false);
 h.viewer.suspend();h.viewer.reattach();h.assets[0].expiresAtMs=0;h.player.observe();h.assets.length=0;h.player.observe();await tick();await tick();
 assert.equal(h.video.plays,count);assert.equal(h.viewer.enabled,false);assert(h.viewer.userPaused);
 }finally{h.close()}
});
test('native audio resume restores automatic viewing but holds it until natural end',async()=>{
 const h=setup(true);try{h.viewer.start('highlights');await tick();h.player.select('a');await tick();const count=h.video.plays;
 h.audio.pause();assert(h.player.userPaused);assert.equal(h.viewer.enabled,false);h.player.resume();await tick();
 assert.equal(h.player.userPaused,false);assert(h.viewer.enabled);assert(h.viewer.held);assert.equal(h.video.plays,count);
 h.audio.ended=true;h.audio.dispatchEvent(new Event('ended'));await tick();await tick();assert.equal(h.viewer.held,false);assert(h.video.plays>count);
 }finally{h.close()}
});
test('ordinary natural audio completion resumes automatic video without pause event',async()=>{
 const h=setup(true);try{h.viewer.start('highlights');await tick();h.player.select('a');await tick();const count=h.video.plays;
 h.audio.ended=true;h.audio.dispatchEvent(new Event('ended'));await tick();await tick();assert(h.viewer.enabled);assert(!h.viewer.userPaused);assert(h.video.plays>count);
 }finally{h.close()}
});

test('only natural automatic audio completion signals after releasing its video hold',async()=>{
 const events=[];const h=setup(false,held=>events.push(held));try{
  h.player.selectAutomatic('a');await tick();h.audio.ended=true;h.audio.dispatchEvent(new Event('ended'));await tick();assert.deepEqual(events,[false]);
  h.audio.ended=false;h.player.select('a');await tick();h.audio.ended=true;h.audio.dispatchEvent(new Event('ended'));await tick();assert.deepEqual(events,[false]);
 }finally{h.close()}
});

test('automatic highlights wait while the live picture works, and for sound, until both let go',async()=>{
 const h=setup();try{
  h.viewer.setAutomaticHeld(true,'picture');h.viewer.start('highlights');await tick();
  assert.equal(h.videoCalls.length,0,'nothing is fetched while the picture holds');
  h.viewer.setAutomaticHeld(true);h.viewer.setAutomaticHeld(false,'picture');await tick();
  assert.equal(h.videoCalls.length,0,'sound still holds');
  h.viewer.setAutomaticHeld(false);await tick();await tick();
  assert.equal(h.videoCalls.length,1);assert(h.video.playing);
 }finally{h.close()}
});

test('an explicit clip play bypasses the picture hold',async()=>{
 const h=setup();try{
  h.viewer.setAutomaticHeld(true,'picture');h.viewer.start('highlights');await tick();
  h.viewer.request('a','play');await tick();await tick();
  assert.equal(h.videoCalls.length,1);assert(h.video.playing);
 }finally{h.close()}
});

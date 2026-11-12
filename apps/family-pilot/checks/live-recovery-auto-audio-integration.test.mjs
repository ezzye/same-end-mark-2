import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({stdin:{contents:"export {createProgrammePlayback} from './src/programme-playback'; export {createClipAudioPlayer} from './src/clip-audio-player';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createProgrammePlayback,createClipAudioPlayer}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const tick=()=>new Promise(r=>setImmediate(r));
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {resolve,promise}};
for (const stage of ['before-download','before-canplay','pending-play']) test(`live recovery cancels automatic excerpt ${stage}`,async()=>{
 const originalURL=globalThis.URL;let made=0,revoked=0;globalThis.URL={createObjectURL:()=>`blob:${++made}`,revokeObjectURL:()=>revoked++};
 class Audio extends EventTarget {src='';ended=false;paused=true;muted=true;plays=0;readyState=0;currentSrc='';error=null;getAttribute(name){return name==='src'?(this.src||null):null} play(){this.plays++;this.paused=false;return attempt.promise.then(()=>{this.paused=false})} pause(){this.paused=true} removeAttribute(){this.src=''} load(){} }
 const audio=new Audio(),attempt=deferred(),download=deferred(),liveCalls=[],signalBox={},holds=[];
 const ports={live:{mute:x=>liveCalls.push(['mute',x]),pause:()=>liveCalls.push(['pause']),play:()=>{liveCalls.push(['play']);return Promise.resolve()},seekLatest:()=>liveCalls.push(['seek'])},audio:{mute:x=>audio.muted=x,pause:()=>audio.pause(),play:()=>audio.play()},video:{mute:()=>{},pause:()=>{},play:()=>Promise.resolve()}};
 const programme=createProgrammePlayback({ports});let token;
 const policy={decide:()=>({allowed:true,reservationId:1}),begin:()=>true,settle:()=>{},cancel:()=>{}};
 const player=createClipAudioPlayer({cards:()=>[{clipId:'a',signature:'a',expiresAtMs:Date.now()+60000,audioDescriptor:{lengthBytes:3}}],current:()=>true,usable:()=>true,download:(_id,signal)=>{signalBox.signal=signal;return download.promise},delivery:()=>policy,audio,acquire:()=>holds.push(true),release:()=>holds.push(false),changed:()=>{},status:()=>{},programmeSelect:(id,origin)=>(token=programme.selectClip('audio',id,origin))!==undefined,programmeReady:()=>{if(token)programme.clipReady(token)},programmeEnd:(_id,reason)=>{if(token){if(reason==='ended')programme.clipEnded(token);else programme.clipError(token)}}});
 // Mirrors the current syncProgrammeLive controller/player handoff.
 const recover=()=>{programme.setLive({sourceId:'s',available:true,decodable:true,connected:false,startReady:true});if(player.origin==='auto'&&programme.state.intent==='live'&&programme.state.live.available&&programme.state.live.decodable&&!programme.state.live.positionExpired){if(token)programme.clipEnded(token);player.stop('Live sound is available again.')}};
 try {programme.backToLive();assert(player.selectAutomatic('a'));assert.equal(player.ownsPlayback,false);assert.deepEqual(holds,[]);
 if(stage!=='before-download'){download.resolve(Uint8Array.of(1,2,3));await tick();assert.equal(made,1);assert.equal(player.ownsPlayback,false);assert.deepEqual(holds,[]);if(stage==='pending-play'){audio.currentSrc=audio.src;audio.readyState=3;audio.dispatchEvent(new Event('canplay'));assert.equal(player.ownsPlayback,true);assert.equal(audio.plays,1)}}
 recover();await tick();assert.equal(player.ownsPlayback,false);assert.equal(programme.state.owner,'live');assert.equal(audio.muted,true);assert.equal(audio.paused,true);assert.deepEqual(holds,stage==='pending-play'?[true,false]:[]);assert.equal(programme.state.selection,undefined);
 if(stage==='before-download'){assert(signalBox.signal.aborted);download.resolve(Uint8Array.of(1,2,3));await tick();assert.equal(made,0)}else assert.equal(revoked,1);
 if(stage!=='pending-play'){audio.readyState=3;audio.dispatchEvent(new Event('canplay'));await tick();assert.equal(audio.plays,0);assert.equal(player.ownsPlayback,false);assert.equal(programme.state.owner,'live');assert.deepEqual(holds,[])}
 if(stage==='pending-play'){attempt.resolve();await tick();assert.equal(programme.state.owner,'live');assert.equal(audio.muted,true);assert.equal(audio.paused,true)}
 }finally{player.stop();globalThis.URL=originalURL}
});

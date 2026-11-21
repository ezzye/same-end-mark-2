import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,bindFixtureAudioParents} from './clip-app-fixture.mjs';
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('expired room rejects new video and audio actions even before its delayed timer',async()=>{
 const realNow=Date.now;let now=realNow();Date.now=()=>now;const f=await fixture({defaults:true}),state=globalThis.__clip,deadline=now+60000;
 f.api.connect();f.api.authenticatePlayback(deadline);bindFixtureAudioParents(f);
 f.room.list=()=>[{clipId:'video',durationMs:30000,signature:'video',expiresAtMs:deadline+60000,totalBytes:1,manifest:{lengthBytes:1,sha256:'a'.repeat(64)}}];
 state.assets.list=()=>[{clipId:'sound',durationMs:30000,signature:'sound',issuedAtMs:realNow(),expiresAtMs:deadline+60000,audioDescriptor:{lengthBytes:3}}];
 let fetches=0;f.room.download=async()=>{fetches++;return [Uint8Array.of(1)]};state.assets.download=async()=>{fetches++;return Uint8Array.of(1,2,3)};
 try{
  location.hash='#example-room';
  now=deadline;f.api.request('video','play');state.playAudio('sound');
  assert.equal(f.elements('stream-status').textContent,'Room access has expired.');
  await f.waitForExpiry();
  assert.equal(fetches,0);assert.equal(f.api.programme().selection,undefined);
 }finally{Date.now=realNow}
});

test('expiry retires mounted sound and late canplay and native play cannot revive it',async()=>{
 const realNow=Date.now;let now=realNow();Date.now=()=>now;const f=await fixture({defaults:true}),state=globalThis.__clip,audio=f.elements('clip-audio-player'),deadline=now+60000;
 f.api.connect();f.api.authenticatePlayback(deadline);bindFixtureAudioParents(f);
 state.assets.list=()=>[{clipId:'sound',durationMs:30000,signature:'sound',issuedAtMs:realNow(),expiresAtMs:deadline+60000,audioDescriptor:{lengthBytes:3}}];state.assets.has=()=>false;state.assets.available=()=>1;state.assets.download=async()=>Uint8Array.of(1,2,3);
 state.playAudio('sound');await tick();assert(audio.src);
 try{
  location.hash='#example-room';
  now=deadline;f.elements('watch-start').onclick();
  assert.equal(audio.src,'');assert.equal(f.api.audioPlayer.selection,undefined);
  audio.currentSrc='blob:stale';audio.readyState=3;audio.dispatchEvent(new Event('canplay'));
  audio.paused=false;audio.dispatchEvent(new Event('play'));
  assert.equal(audio.paused,true);assert.equal(f.api.programme().owner,null);
  await f.waitForExpiry();
 }finally{Date.now=realNow}
});

test('expiry retires a mounted video and cannot revive it through a stale decoder event',async()=>{
 const realNow=Date.now;let now=realNow();Date.now=()=>now;const f=await fixture({defaults:true}),video=f.elements('clip-player'),deadline=now+60000;
 f.api.connect();f.api.authenticatePlayback(deadline);
 f.room.list=()=>[{clipId:'video',durationMs:30000,signature:'video',expiresAtMs:deadline+60000,totalBytes:1,manifest:{lengthBytes:1,sha256:'a'.repeat(64)}}];f.room.available=()=>1;f.room.download=async()=>[Uint8Array.of(1)];
 f.api.request('video','play');await tick();await tick();assert(video.src,JSON.stringify({viewer:f.api.viewer.debugSnapshot(),status:f.elements('stream-status').textContent,transfer:f.elements('watch-transfer').textContent}));
 try{
  location.hash='#example-room';
  now=deadline;video.dispatchEvent(new Event('timeupdate'));
  assert.equal(video.src,'');assert.equal(f.api.viewer.selection,undefined);
  video.currentSrc='blob:stale';video.readyState=3;video.dispatchEvent(new Event('canplay'));
  video.paused=false;video.dispatchEvent(new Event('play'));
  assert.equal(video.paused,true);assert.equal(f.api.programme().selection,undefined);
  await f.waitForExpiry();
 }finally{Date.now=realNow}
});

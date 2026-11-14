import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,bindFixtureAudioParents} from './clip-app-fixture.mjs';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};

for(const action of ['global','video-button','native-video','manual-video']) test(`${action==='native-video'?'stale native pause preserves':'newer '+action+' intent fences'} an unfinished sound download`,async()=>{
 const f=await fixture({defaults:true}),state=globalThis.__clip,video=f.elements('clip-player'),audio=f.elements('clip-audio-player');f.api.connect();f.api.authenticatePlayback();
 const expiry=Date.now()+60000,asset={clipId:'sound',durationMs:30000,signature:'sound-signature',issuedAtMs:Date.now(),expiresAtMs:expiry,audioDescriptor:{lengthBytes:3}};
 bindFixtureAudioParents(f);state.assets.list=()=>[asset];state.assets.has=()=>false;state.assets.available=()=>1;let signal,localOnly;const work=deferred();state.assets.download=(_id,s,local)=>{signal=s;localOnly=local;return work.promise};
 if(action==='native-video'){
  const card={clipId:'video',durationMs:30000,expiresAtMs:expiry,totalBytes:1};f.room.list=()=>[card];f.room.download=async()=>[Uint8Array.of(1)];video.play=()=>{video.paused=false;return Promise.resolve()};f.api.request('video','play');await tick();
 }
 state.playAudio('sound');assert(signal);assert.notEqual(localOnly,true,'pending request must be permitted to fetch from the peer');assert.equal(f.api.audioPlayer.ownsPlayback,false);
 if(action==='global')f.elements('watch-stop').onclick();
 else if(action==='video-button')f.elements('watch-pause-current').onclick();
 else if(action==='manual-video')f.api.request('new-video','play');
 else {video.paused=true;video.dispatchEvent(new Event('pause'));}
 if(action==='native-video'){assert.equal(signal.aborted,false);work.resolve(Uint8Array.of(1,2,3));await tick();assert(audio.src);assert.equal(f.api.audioPlayer.ownsPlayback,false);return}
 assert.equal(signal.aborted,true);work.resolve(Uint8Array.of(1,2,3));await tick();await tick();assert.equal(f.api.audioPlayer.ownsPlayback,false);assert.equal(f.api.audioPlayer.selection,undefined);assert.equal(audio.src,'');
});

test('an already-paused programme does not treat its later native pause event as new intent',async()=>{
 const f=await fixture({defaults:true}),state=globalThis.__clip,video=f.elements('clip-player');f.api.connect();f.api.authenticatePlayback();const expiry=Date.now()+60000;
 const card={clipId:'video',durationMs:30000,expiresAtMs:expiry,totalBytes:1};f.room.list=()=>[card];f.room.download=async()=>[Uint8Array.of(1)];video.play=()=>{video.paused=false;return Promise.resolve()};f.api.request('video','play');await tick();
 bindFixtureAudioParents(f);state.assets.list=()=>[{clipId:'sound',durationMs:30000,signature:'sound-signature',issuedAtMs:Date.now(),expiresAtMs:expiry,audioDescriptor:{lengthBytes:3}}];state.assets.has=()=>false;state.assets.available=()=>1;let signal;const work=deferred();state.assets.download=(_id,s)=>{signal=s;return work.promise};state.playAudio('sound');assert(signal);
 f.api.programmer().pause();video.paused=true;video.dispatchEvent(new Event('pause'));assert.equal(signal.aborted,false);f.api.audioPlayer.stop();work.resolve(Uint8Array.of(1,2,3));await tick();
});

test('global pause also cancels downloaded sound that has not reached canplay',async()=>{
 const f=await fixture({defaults:true}),state=globalThis.__clip,audio=f.elements('clip-audio-player');f.api.connect();f.api.authenticatePlayback();const expiry=Date.now()+60000;
 bindFixtureAudioParents(f);state.assets.list=()=>[{clipId:'sound',durationMs:30000,signature:'sound-signature',issuedAtMs:Date.now(),expiresAtMs:expiry,audioDescriptor:{lengthBytes:3}}];state.assets.has=()=>false;state.assets.available=()=>1;state.assets.download=async()=>Uint8Array.of(1,2,3);
 state.playAudio('sound');await tick();assert(audio.src);assert.equal(f.api.audioPlayer.busy,false);assert.equal(f.api.audioPlayer.ownsPlayback,false);assert.deepEqual(f.api.audioPlayer.selection,{clipId:'sound'});
 f.elements('watch-stop').onclick();assert.equal(audio.src,'');audio.dispatchEvent(new Event('canplay'));await tick();assert.equal(f.api.audioPlayer.selection,undefined);assert.equal(f.api.audioPlayer.ownsPlayback,false);
});

for(const laterPause of [false,true]) test(`explicit Listen after global pause ${laterPause?'does not override a later pause':'resumes when that exact sound is ready'}`,async()=>{
 const f=await fixture({defaults:true}),state=globalThis.__clip,audio=f.elements('clip-audio-player');f.api.connect();f.api.authenticatePlayback();const expiry=Date.now()+60000;
 bindFixtureAudioParents(f);state.assets.list=()=>[{clipId:'sound',durationMs:30000,signature:'sound-signature',issuedAtMs:Date.now(),expiresAtMs:expiry,audioDescriptor:{lengthBytes:3}}];state.assets.has=()=>false;state.assets.available=()=>1;state.assets.download=async()=>Uint8Array.of(1,2,3);
 let plays=0;audio.play=()=>{plays++;audio.paused=false;return Promise.resolve()};f.elements('watch-stop').onclick();assert.equal(f.api.programme().intent,'paused');
 // Invoke the actual timeline Play handler captured by the shared fixture.
 state.playAudio('sound');await tick();assert(audio.src);if(laterPause)f.elements('watch-stop').onclick();
 audio.currentSrc=audio.src;audio.readyState=3;audio.error=null;audio.dispatchEvent(new Event('canplay'));await tick();
 if(laterPause){assert.equal(plays,0);assert.equal(f.api.programme().intent,'paused');assert.equal(f.api.audioPlayer.selection,undefined)}
 else {assert.equal(plays,1);assert.equal(f.api.programme().intent,'manual');assert.equal(f.api.programme().selection?.id,'sound')}
});

test('an unsolicited native live-audio play is suppressed while a sound is preparing',async()=>{
 const f=await fixture({defaults:true}),state=globalThis.__clip,live=f.elements('programme-live-audio'),audio=f.elements('clip-audio-player');f.api.connect();f.api.authenticatePlayback();const expiry=Date.now()+60000;
 bindFixtureAudioParents(f);state.assets.list=()=>[{clipId:'sound',durationMs:30000,signature:'sound-signature',issuedAtMs:Date.now(),expiresAtMs:expiry,audioDescriptor:{lengthBytes:3}}];state.assets.has=()=>false;state.assets.available=()=>1;const work=deferred();state.assets.download=()=>work.promise;state.playAudio('sound');
 live.paused=false;live.dispatchEvent(new Event('play'));assert.equal(live.paused,true);assert.equal(f.api.programme().owner,null);work.resolve(Uint8Array.of(1,2,3));await tick();audio.dispatchEvent(new Event('canplay'));assert.equal(f.api.audioPlayer.ownsPlayback,false);
});

test('a reentrant newer pause during audio selection cannot be undone by late readiness',async()=>{
 const f=await fixture({defaults:true}),state=globalThis.__clip,audio=f.elements('clip-audio-player'),programme=f.api.programmer();f.api.connect();f.api.authenticatePlayback();const expiry=Date.now()+60000;
 bindFixtureAudioParents(f);state.assets.list=()=>[{clipId:'sound',durationMs:30000,signature:'sound-signature',issuedAtMs:Date.now(),expiresAtMs:expiry,audioDescriptor:{lengthBytes:3}}];state.assets.has=()=>false;state.assets.available=()=>1;state.assets.download=async()=>Uint8Array.of(1,2,3);
 let plays=0;audio.play=()=>{plays++;audio.paused=false;return Promise.resolve()};f.elements('watch-stop').onclick();
 const select=programme.selectClip.bind(programme);programme.selectClip=(...args)=>{const token=select(...args);f.elements('watch-stop').onclick();return token};
 state.playAudio('sound');await tick();
 audio.currentSrc=audio.src;audio.readyState=3;audio.error=null;audio.dispatchEvent(new Event('canplay'));await tick();assert.equal(plays,0);assert.equal(f.api.programme().intent,'paused');assert.equal(f.api.audioPlayer.selection,undefined);
});

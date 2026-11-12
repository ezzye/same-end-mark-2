import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './clip-app-fixture.mjs';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};

for(const action of ['global','video-button','native-video','manual-video']) test(`newer ${action} intent fences an unfinished sound download`,async()=>{
 const f=await fixture({defaults:true}),state=globalThis.__clip,video=f.elements('clip-player'),audio=f.elements('clip-audio-player');f.api.connect();
 const expiry=Date.now()+60000,asset={clipId:'sound',durationMs:30000,signature:'sound-signature',issuedAtMs:Date.now(),expiresAtMs:expiry,audioDescriptor:{lengthBytes:3}};
 state.assets.list=()=>[asset];state.assets.has=()=>true;let signal;const work=deferred();state.assets.download=(_id,s)=>{signal=s;return work.promise};
 if(action==='native-video'){
  const card={clipId:'video',durationMs:30000,expiresAtMs:expiry,totalBytes:1};f.room.list=()=>[card];f.room.download=async()=>[Uint8Array.of(1)];video.play=()=>{video.paused=false;return Promise.resolve()};f.api.request('video','play');await tick();
 }
 f.api.audioPlayer.select('sound');assert(signal);assert.equal(f.api.audioPlayer.ownsPlayback,false);
 if(action==='global')f.elements('watch-stop').onclick();
 else if(action==='video-button')f.elements('watch-pause-current').onclick();
 else if(action==='manual-video')f.api.request('new-video','play');
 else {video.paused=true;video.dispatchEvent(new Event('pause'));}
 assert.equal(signal.aborted,true);work.resolve(Uint8Array.of(1,2,3));await tick();await tick();assert.equal(f.api.audioPlayer.ownsPlayback,false);assert.equal(f.api.audioPlayer.selection,undefined);assert.equal(audio.src,'');
});

test('an already-paused programme does not treat its later native pause event as new intent',async()=>{
 const f=await fixture({defaults:true}),state=globalThis.__clip,video=f.elements('clip-player');f.api.connect();const expiry=Date.now()+60000;
 const card={clipId:'video',durationMs:30000,expiresAtMs:expiry,totalBytes:1};f.room.list=()=>[card];f.room.download=async()=>[Uint8Array.of(1)];video.play=()=>{video.paused=false;return Promise.resolve()};f.api.request('video','play');await tick();
 state.assets.list=()=>[{clipId:'sound',durationMs:30000,signature:'sound-signature',issuedAtMs:Date.now(),expiresAtMs:expiry,audioDescriptor:{lengthBytes:3}}];state.assets.has=()=>true;let signal;const work=deferred();state.assets.download=(_id,s)=>{signal=s;return work.promise};f.api.audioPlayer.select('sound');assert(signal);
 f.api.programmer().pause();video.paused=true;video.dispatchEvent(new Event('pause'));assert.equal(signal.aborted,false);f.api.audioPlayer.stop();work.resolve(Uint8Array.of(1,2,3));await tick();
});

test('global pause also cancels downloaded sound that has not reached canplay',async()=>{
 const f=await fixture({defaults:true}),state=globalThis.__clip,audio=f.elements('clip-audio-player');f.api.connect();const expiry=Date.now()+60000;
 state.assets.list=()=>[{clipId:'sound',durationMs:30000,signature:'sound-signature',issuedAtMs:Date.now(),expiresAtMs:expiry,audioDescriptor:{lengthBytes:3}}];state.assets.has=()=>true;state.assets.download=async()=>Uint8Array.of(1,2,3);
 f.api.audioPlayer.select('sound');await tick();assert(audio.src);assert.equal(f.api.audioPlayer.busy,false);assert.equal(f.api.audioPlayer.ownsPlayback,false);assert.deepEqual(f.api.audioPlayer.selection,{clipId:'sound'});
 f.elements('watch-stop').onclick();assert.equal(audio.src,'');audio.dispatchEvent(new Event('canplay'));await tick();assert.equal(f.api.audioPlayer.selection,undefined);assert.equal(f.api.audioPlayer.ownsPlayback,false);
});

for(const laterPause of [false,true]) test(`explicit Listen after global pause ${laterPause?'does not override a later pause':'resumes when that exact sound is ready'}`,async()=>{
 const f=await fixture({defaults:true}),state=globalThis.__clip,audio=f.elements('clip-audio-player');f.api.connect();const expiry=Date.now()+60000;
 state.assets.list=()=>[{clipId:'sound',durationMs:30000,signature:'sound-signature',issuedAtMs:Date.now(),expiresAtMs:expiry,audioDescriptor:{lengthBytes:3}}];state.assets.has=()=>true;state.assets.download=async()=>Uint8Array.of(1,2,3);
 let plays=0;audio.play=()=>{plays++;audio.paused=false;return Promise.resolve()};f.elements('watch-stop').onclick();assert.equal(f.api.programme().intent,'paused');
 // Same direct Listen selection used by the timeline callback; the actual app
 // programmeSelect/programmeReady callbacks perform the eventual handoff.
 f.api.audioPlayer.select('sound');await tick();assert(audio.src);if(laterPause)f.elements('watch-stop').onclick();
 audio.currentSrc=audio.src;audio.readyState=3;audio.error=null;audio.dispatchEvent(new Event('canplay'));await tick();
 if(laterPause){assert.equal(plays,0);assert.equal(f.api.programme().intent,'paused');assert.equal(f.api.audioPlayer.selection,undefined)}
 else {assert.equal(plays,1);assert.equal(f.api.programme().intent,'manual');assert.equal(f.api.programme().selection?.id,'sound')}
});

test('a later native live-audio pause cancels pending Listen before it can resume',async()=>{
 const f=await fixture({defaults:true}),state=globalThis.__clip,live=f.elements('programme-live-audio'),audio=f.elements('clip-audio-player');f.api.connect();const expiry=Date.now()+60000;
 const status={epochId:'epoch',recordingId:'epoch',positionExpired:false,joiningLatest:false,sourceState:'running',state:'ready',stalled:false,bufferSeconds:10,startReady:true,receivedEdgeMs:10000,native:{state:'ready',buffered:[[0,10]]}};
 live.play=()=>{live.paused=false;return Promise.resolve()};f.api.setLiveAudioHarness({status:()=>status,pause(){},play:()=>live.play(),close(){}},{currentHead:()=>({}),close(){}});f.api.programmer().backToLive();await tick();assert.equal(f.api.programme().owner,'live');
 state.assets.list=()=>[{clipId:'sound',durationMs:30000,signature:'sound-signature',issuedAtMs:Date.now(),expiresAtMs:expiry,audioDescriptor:{lengthBytes:3}}];state.assets.has=()=>true;const work=deferred();let signal;state.assets.download=(_id,s)=>{signal=s;return work.promise};f.api.audioPlayer.select('sound');assert(signal);
 live.paused=true;live.dispatchEvent(new Event('pause'));assert(signal.aborted);assert.equal(f.api.programme().intent,'paused');work.resolve(Uint8Array.of(1,2,3));await tick();audio.dispatchEvent(new Event('canplay'));assert.equal(f.api.programme().intent,'paused');assert.equal(f.api.audioPlayer.ownsPlayback,false);
});

test('a reentrant newer pause during audio selection cannot be undone by late readiness',async()=>{
 const f=await fixture({defaults:true}),state=globalThis.__clip,audio=f.elements('clip-audio-player'),programme=f.api.programmer();f.api.connect();const expiry=Date.now()+60000;
 state.assets.list=()=>[{clipId:'sound',durationMs:30000,signature:'sound-signature',issuedAtMs:Date.now(),expiresAtMs:expiry,audioDescriptor:{lengthBytes:3}}];state.assets.has=()=>true;state.assets.download=async()=>Uint8Array.of(1,2,3);
 let plays=0;audio.play=()=>{plays++;audio.paused=false;return Promise.resolve()};f.elements('watch-stop').onclick();f.api.audioPlayer.select('sound');await tick();
 const select=programme.selectClip.bind(programme);programme.selectClip=(...args)=>{const token=select(...args);f.elements('watch-stop').onclick();return token};
 audio.currentSrc=audio.src;audio.readyState=3;audio.error=null;audio.dispatchEvent(new Event('canplay'));await tick();assert.equal(plays,0);assert.equal(f.api.programme().intent,'paused');assert.equal(f.api.audioPlayer.selection,undefined);
});

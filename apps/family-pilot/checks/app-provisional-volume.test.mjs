import test from 'node:test';import assert from 'node:assert/strict';
import {fixture,tick,defer} from './clip-app-fixture.mjs';
// A task-queued volumechange models the browser; the media promise remains pending
// until the test explicitly acknowledges or cancels the attempted native play.
function installRetained(f){
 const media=f.elements('programme-live-audio'),gate=defer(),log=[];let phase='paused',leases=0,releases=0;
 const bridge={status:()=>({begun:true,closed:false,failed:null,identity:{recordingId:'r',epochId:'e',profile:'aac96'},receiver:{phase:'awaiting-media',detail:'',ledger:{recordingId:'r',cursor:0,receivedEdge:12}},playback:{phase,positioned:true,sourceCurrentTime:0,native:{state:phase,currentTime:0,buffered:[[0,12]]}}}),
  pause(){log.push(['pause',f.api.programmer().canConsumeLive,media.muted]);media.paused=true;phase='paused'},pauseCommitted:()=>true,
  setMuted(value){log.push(['mute',value,f.api.programmer().canConsumeLive]);media.muted=value},
  play(){log.push(['play',f.api.programmer().canConsumeLive,media.muted]);return gate.promise.then(()=>{if(media.muted)throw Error('native play cancelled by mute');media.paused=false;phase='playing'})},
  previewReservation:()=>({ok:true}),reserve:()=>{leases++;let released=false;return {ok:true,lease:{release(){if(released)return false;released=true;releases++;return true}}}},
  close:async()=>{},tick(){}};
 f.api.setRetainedHarness(bridge);
 f.api.authenticatePlayback();
 const programme=f.api.programmer();programme.setLive({sourceId:'r',available:true,connected:true,decodable:true,startReady:true});programme.backToLive();
 return {bridge,media,gate,log,programme,get leases(){return leases},get releases(){return releases}};
}
test('live readiness and queued volume events never start background sound',async()=>{const f=await fixture({queuedVolumeEvents:true}),x=installRetained(f);await tick();assert.equal(x.programme.canConsumeLive,false);assert.notEqual(x.programme.state.pending,'live');assert.equal(x.log.filter(e=>e[0]==='play').length,0);x.media.muted=false;await tick();assert.equal(x.media.muted,true)});
test('mute and unmute cannot start live sound while the feed is idle',async()=>{const f=await fixture({queuedVolumeEvents:true}),x=installRetained(f);f.elements('stream-sound').onclick();assert.equal(f.api.soundEnabled(),false);f.elements('stream-sound').onclick();assert.equal(f.api.soundEnabled(),true);await tick();assert.equal(x.log.filter(e=>e[0]==='play').length,0);assert.equal(x.media.muted,true)});
test('stale and non-owner unmute attempts are silenced',async()=>{const f=await fixture({queuedVolumeEvents:true}),x=installRetained(f),video=f.elements('clip-player');x.media.muted=false;video.muted=false;await tick();assert.equal(x.media.muted,true);assert.equal(video.muted,true);x.gate.resolve();await tick();assert.notEqual(x.programme.state.owner,'live')});
test('a manually selected sounding clip is silent until native play resolves',async()=>{const f=await fixture({queuedVolumeEvents:true}),x=installRetained(f),video=f.elements('clip-player'),clipGate=defer();video.play=()=>clipGate.promise;const token=x.programme.selectClip('video','clip','manual',{sound:'recorded',hasVerifiedAudio:true});x.programme.clipReady(token);assert.equal(x.programme.state.pending,'video');assert.equal(video.muted,true);video.muted=false;await tick();assert.equal(video.muted,true);clipGate.resolve();await tick();assert.equal(x.programme.state.owner,'video');assert.equal(video.muted,false);assert.equal(x.media.muted,true);assert.equal(x.leases,0)});
test('pausing a pending explicit clip fences its late native play',async()=>{
 const f=await fixture({queuedVolumeEvents:true}),x=installRetained(f),video=f.elements('clip-player'),clipGate=defer();let videoPlays=0;
 // Native pause cannot cancel a pending play promise. Model that promise
 // becoming active after pause, so the stale completion must pause it again.
 video.play=()=>{videoPlays++;return clipGate.promise.then(()=>{video.paused=false})};
 const token=x.programme.selectClip('video','clip','manual',{sound:'recorded',hasVerifiedAudio:true});
 x.programme.clipReady(token);assert.equal(videoPlays,1);x.programme.pause();
 clipGate.resolve();await tick();
 assert.notEqual(x.programme.state.owner,'video');assert.equal(video.muted,true);assert.equal(video.paused,true);assert.equal(videoPlays,1);
 assert.equal(x.log.filter(e=>e[0]==='play').length,0);
});
for(const mode of ['host','nonretained'])test(`no automatic source sound for ${mode}`,async()=>{const f=await fixture({queuedVolumeEvents:true}),x=installRetained(f);if(mode==='host')f.api.setRole('host');else f.api.dropRetained();x.media.muted=false;await tick();assert.equal(x.media.muted,true);assert.equal(x.log.filter(e=>e[0]==='play').length,0)});
test('source replacement cannot start or unmute background sound',async()=>{const f=await fixture({queuedVolumeEvents:true}),x=installRetained(f);x.programme.setLive({sourceId:'new',available:true,connected:true,decodable:true,startReady:true});x.media.muted=false;await tick();assert.equal(x.media.muted,true);assert.equal(x.log.filter(e=>e[0]==='play').length,0)});

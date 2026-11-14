// Opt-in, generated-media same-Mac scenario. Gates are declared before launch:
// B is fetched over a real peer channel and saved, A is partially transferred;
// sole holder leaves, receiver reopens, A remains readable/waiting, and B
// is explicitly played, paused and resumed with an unsent draft. Returning holder repairs A
// silently while B remains the sole audible player and continues advancing.
// Finally a trusted Play decodes A. Same-network synthetic test only.
import assert from 'node:assert/strict';
import {runSocialFeedRecovery} from './social-feed-recovery-case.mjs';
import {assertNoAudioStarts} from './saved-audio-outage-case.mjs';
import {assertSavedAudio,committedAudio} from './durable-audio-case.mjs';
import {assertNoPlaySinceNavigation,decodedAudioEvidence,observation,playPost,requirePost} from './social-feed-journey-observer.mjs';

export function assertPreserved(before,after,id,draft){
 assert(before&&after&&before.post===id&&after.post===id,'same selected audio post required');
 assert(!before.paused&&!after.paused&&!before.muted&&!after.muted,'audio must continue sounding');
 assert(Number.isFinite(before.time)&&Number.isFinite(after.time)&&after.time>before.time+.15,'selected audio did not advance during repair');
 assert.equal(after.draft,draft,'unsent chat draft changed');
 assert.equal(after.calls,before.calls,'repair attempted another play');
 assert(before.src&&before.src===after.src,'selected audio source changed');
 assert(after.maxAudible<=1&&after.audible===1,'sound must retain sole audible ownership');
}
export async function runAvailableDuringRepair(ctx){
 const {host,longInputObjects,longAudioBytes,actualPost,asset,wait,hash,inspectPlayingBlob,pause,resume,result}=ctx;
 const text='Generated sound post: this audio remains available while another post waits.',draft='Draft stays while the missing post is repaired.';
 let second,secondAudio,before,afterSound;
 const scenario={
  async beforeRecovery(viewer){
   result.evidence.availableStage='publish-independent-post';second=await actualPost(host,viewer,longInputObjects,text,90000);secondAudio=await asset(host,viewer,second,'audio',longAudioBytes,90000);await requirePost(viewer,second.clipId,'audio',text);
   await wait(viewer,id=>!!window.sameEndPilotTest?.fixtureAudioReady(id),second.clipId,45000);
   const deadline=Date.now()+30000;let saved=[];while(Date.now()<deadline){saved=await committedAudio(viewer,second);if(saved.length)break;await new Promise(r=>setTimeout(r,150))}assertSavedAudio(saved,second,secondAudio,hash(longAudioBytes));
   const peer=await viewer.evaluate(()=>window.__socialWire.requests),wire=await host.evaluate(()=>window.__r125HostWire.snapshot());assert.deepEqual(wire.errors,[]);assert(peer.some(x=>x.op==='OPEN'&&x.hash===secondAudio.audioDescriptor.infoHash),'sound needs real peer OPEN');const open=wire.events.filter(e=>e.type==='open'&&e.direction==='incoming'&&e.hash===secondAudio.audioDescriptor.infoHash);assert(open.some(o=>wire.events.some(e=>e.type==='piece'&&e.direction==='outgoing'&&e.openId===o.openId&&e.hash===o.hash&&e.length>0)),'sound requires a matching peer-sent piece');
   result.evidence.availablePost={id:second.clipId,sha256:hash(longAudioBytes),bytes:longAudioBytes.length,peerPiece:true,saved:true};
  },
  async beforeClose(viewer){await assertNoPlaySinceNavigation(viewer);assertNoAudioStarts(await viewer.evaluate(()=>({...window.__savedAudioStarts})));result.checks.noAutoplayBeforeReceiverClose=true},
  async whileMissing(viewer,missing){
   assert.notEqual(second.clipId,missing.clipId,'two independently signed posts required');await assertNoPlaySinceNavigation(viewer);assertNoAudioStarts(await viewer.evaluate(()=>({...window.__savedAudioStarts})));result.evidence.availableStage='play-and-pause-while-missing';await requirePost(viewer,second.clipId,'audio',text,45000);const start=await playPost(viewer,second.clipId,'audio'),blob=await inspectPlayingBlob(viewer,'audio');assert.equal(blob.sha256,hash(longAudioBytes));assert.equal(blob.audioCount,1);assert.equal(blob.videoCount,0);assert.match(blob.audioCodec,/^mp4a\.40\.2/);assert(decodedAudioEvidence(start.before,start.after,'clip-audio-player').qualified);
   await viewer.fill('#chat-text',draft);const paused=await pause(viewer,'audio'),pausedMedia=paused.second.media.find(x=>x.id==='clip-audio-player');assert(pausedMedia?.paused&&pausedMedia.post===second.clipId&&pausedMedia.time>0,'trusted pause must stop the selected audio');const resumed=await resume(viewer,'audio',second.clipId),current=await observation(viewer),media=current.media.find(x=>x.id==='clip-audio-player');assert(resumed.after.observer.clicks.some(x=>x.id==='audio-resume'&&x.post===second.clipId),'explicit resume required');before={...media,draft:current.draft,calls:current.observer.calls.length,src:await viewer.locator('#clip-audio-player').evaluate(e=>e.currentSrc||e.src),maxAudible:current.observer.maxAudible,audible:current.media.filter(x=>!x.paused&&!x.muted&&!x.ended).length};assert(!before.paused&&!before.muted&&before.post===second.clipId&&before.audible===1);result.evidence.availablePost.pause={at:pausedMedia.time,explicitlyResumed:true};await viewer.evaluate(()=>{const audio=document.querySelector('#clip-audio-player'),src=audio.currentSrc||audio.src,m=window.__r125PlaybackMonitor={samples:[],events:[],overflow:false};const add=(a,v)=>{if(a.length<512)a.push(v);else m.overflow=true};for(const type of ['pause','ended','emptied','error'])audio.addEventListener(type,()=>add(m.events,type));m.timer=setInterval(()=>{const a=document.querySelector('#clip-audio-player'),audible=[...document.querySelectorAll('audio,video')].filter(x=>!x.paused&&!x.muted&&!x.ended&&x.volume>0).length;add(m.samples,{at:performance.now(),time:a.currentTime,paused:a.paused,muted:a.muted,same:(a.currentSrc||a.src)===src,audible})},200)});result.checks.otherPostPlaysAndPausesWithNoHolder=true;
  },
  async beforeRepair(viewer,missing){
   result.evidence.availableStage='repair-with-sound-playing';const state=await observation(viewer),current=state.media.find(x=>x.id==='clip-audio-player');assert(current&&!current.paused&&!current.muted&&current.post===second.clipId,'sound must be playing at repair start');assert.notEqual(state.posts.find(x=>x.id===missing.clipId)?.format,'video','repair must still be incomplete at start');const wire=await host.evaluate(()=>window.__r125HostWire.snapshot());assert.deepEqual(wire.errors,[]);before.repairWireOffset=wire.events.length;before.repairTime=current.time;
  },
  async afterRepair(viewer,missing,final){
   result.evidence.availableStage='confirm-preserved-after-repair';const media=final.media.find(x=>x.id==='clip-audio-player'),after={...media,draft:final.draft,calls:final.observer.calls.length,src:await viewer.locator('#clip-audio-player').evaluate(e=>e.currentSrc||e.src),maxAudible:final.observer.maxAudible,audible:final.media.filter(x=>!x.paused&&!x.muted&&!x.ended).length};assertPreserved(before,after,second.clipId,draft);assert(after.time>before.repairTime+.15,'sound must advance after repair starts');const monitor=await viewer.evaluate(()=>{const m=window.__r125PlaybackMonitor;clearInterval(m.timer);return {samples:m.samples,events:m.events,overflow:m.overflow}});assert(!monitor.overflow&&monitor.samples.length>=3&&monitor.events.length===0,'sound interruption or missing sample evidence');for(let i=0;i<monitor.samples.length;i++){const x=monitor.samples[i];assert(!x.paused&&!x.muted&&x.same&&x.audible===1,'selected sound lost sole audible ownership');if(i){const prev=monitor.samples[i-1],dt=x.at-prev.at;assert(dt>0&&dt<=900&&Math.abs((x.time-prev.time)-dt/1000)<.5,'sound clock stalled during return or repair')}}const proof=await viewer.evaluate(card=>window.__socialDiskProof(card),missing),wire=await host.evaluate(()=>window.__r125HostWire.snapshot());assert.deepEqual(wire.errors,[]);const hashes=new Set(proof.hashes);assert(wire.events.slice(before.repairWireOffset).some(e=>e.type==='piece'&&e.direction==='outgoing'&&e.length>0&&hashes.has(e.hash)),'a matching missing-video piece must be sent while the selected sound is playing');result.evidence.availablePost.repairMonitoring={samples:monitor.samples.length,events:monitor.events.length,matchingPeerPiece:true};assert.equal(final.posts.filter(x=>x.id===missing.clipId).length,1);assert.equal(final.posts.filter(x=>x.id===second.clipId).length,1);afterSound=after;result.evidence.availablePost.repairPlayback={before:before.time,after:after.time,draftPreserved:true,samePlayerSource:true,soleAudible:true};result.checks.otherPostAndDraftSurviveRepair=true;
  },
  async afterAPlay(viewer){
   result.evidence.availableStage='switch-to-repaired-video';const read=async()=>{const state=await observation(viewer),a=state.media.find(x=>x.id==='clip-audio-player');return {...a,src:await viewer.locator('#clip-audio-player').evaluate(e=>e.currentSrc||e.src),draft:state.draft}};const first=await read();assert(first.paused&&first.src===afterSound.src&&first.time>=afterSound.time-.15&&first.time<=afterSound.time+2&&first.draft===draft,'switch must pause and retain the prior audio source, position and draft');await viewer.waitForTimeout(700);const later=await read();assert(later.paused&&later.src===first.src&&Math.abs(later.time-first.time)<.15,'old audio must remain paused and stationary');result.checks.repairedPlayPausesPriorAudio=true;
  }
 };
 return runSocialFeedRecovery({...ctx,scenario});
}

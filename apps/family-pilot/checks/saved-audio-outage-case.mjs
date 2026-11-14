// Prepared local-only case. The caller supplies bounded owned resources and a
// real signed peer fixture; no browser is launched by this module.
import assert from 'node:assert/strict';
import {assertNoPlaySinceNavigation, decodedAudioEvidence, observation, playPost} from './social-feed-journey-observer.mjs';

export function installAudioStartProbe(){
 const p=window.__savedAudioStarts={resumes:0,starts:0};
 if(window.AudioContext){const resume=AudioContext.prototype.resume;AudioContext.prototype.resume=function(...a){p.resumes++;return Reflect.apply(resume,this,a)}}
 if(window.AudioScheduledSourceNode){const start=AudioScheduledSourceNode.prototype.start;AudioScheduledSourceNode.prototype.start=function(...a){p.starts++;return Reflect.apply(start,this,a)}}
}
export function assertNoAudioStarts(p){assert.deepEqual(p,{resumes:0,starts:0},'unsolicited WebAudio start before explicit Play')}
export async function runSavedAudioOutageCase({host,viewer,base,inputObjects,audioBytes,actualPost,asset,requirePost,inspectPlayingBlob,pause,ready,wait,hash,stopCoordinator,restartCoordinator,result}){
 const caption='Generated audio: a saved 440 Hz tone.';
 const parent=await actualPost(host,viewer,inputObjects,caption);
 const audio=await asset(host,viewer,parent,'audio',audioBytes);
 await requirePost(viewer,parent.clipId,'audio',caption);
 assert.equal(audio.audioDescriptor.sha256,hash(audioBytes),'signed audio receipt must identify fixture');
 await viewer.evaluate(({parent,audio})=>window.__socialValidateCards(parent,audio,null),{parent,audio});
 await wait(viewer,id=>!!window.sameEndPilotTest?.fixtureAudioReady(id),parent.clipId,45000);
 const download=await viewer.evaluate(id=>window.sameEndPilotTest.fixtureAudioReady(id),parent.clipId);
 assert.deepEqual(download,{id:parent.clipId,sha256:audio.audioDescriptor.sha256,bytes:audio.audioDescriptor.lengthBytes},'successful verified receipt must match signed audio');
 const wire=await viewer.evaluate(()=>({cards:window.__socialWire.cards,requests:window.__socialWire.requests,overflow:window.__socialWire.overflow}));
 assert(!wire.overflow&&wire.cards.some(c=>c.signature===audio.signature),'receiver observed the exact signed audio receipt');
 assert(wire.requests.some(r=>r.op==='OPEN'&&r.hash===audio.audioDescriptor.infoHash),'receiver requested the exact audio object over P2P');
 await assertNoPlaySinceNavigation(viewer);assertNoAudioStarts(await viewer.evaluate(()=>({...window.__savedAudioStarts})));
 const receipt=await fetch(base,{signal:AbortSignal.timeout(3000)});assert(receipt.ok,'fresh HTTP request must succeed before outage');
 await stopCoordinator();await assert.rejects(fetch(base,{signal:AbortSignal.timeout(3000)}),'fresh HTTP request must fail while coordinator is stopped');
 await wait(viewer,()=>window.sameEndPilotTest?.storyState()?.roomConnected===false,undefined,10000);
 await assertNoPlaySinceNavigation(viewer);assertNoAudioStarts(await viewer.evaluate(()=>({...window.__savedAudioStarts})));
 const play=await playPost(viewer,parent.clipId,'audio');
 assert.equal(play.after.observer.clicks.filter(x=>x.action==='listen').length,1,'exactly one trusted audio Play click');
 const blob=await inspectPlayingBlob(viewer,'audio');assert.equal(blob.sha256,audio.audioDescriptor.sha256);assert.equal(blob.bytes,audioBytes.length);assert.equal(blob.audioCount,1);assert.equal(blob.videoCount,0);assert.match(blob.audioCodec,/^mp4a\.40\.2/);
 const decode=decodedAudioEvidence(play.before,play.after,'clip-audio-player');assert(decode.qualified,'native AAC decoded byte counter required');
 await pause(viewer,'audio');const before=await observation(viewer),webAudio=await viewer.evaluate(()=>({...window.__savedAudioStarts}));
 await restartCoordinator();await ready(viewer);await viewer.waitForTimeout(1200);
 const after=await observation(viewer),later=after.media.find(x=>x.id==='clip-audio-player'),earlier=before.media.find(x=>x.id==='clip-audio-player');
 assert(later?.paused&&Math.abs(later.time-earlier.time)<.15,'pause must survive restart');assert.equal(after.observer.calls.length,before.observer.calls.length,'rejoin attempted playback');assert.deepEqual(await viewer.evaluate(()=>({...window.__savedAudioStarts})),webAudio,'rejoin started WebAudio');
 result.evidence.savedAudioOutage={receipt:{...download,infoHash:audio.audioDescriptor.infoHash,priorHttpStatus:receipt.status},blob,decode,playSeconds:play.active.time,pausedAt:later.time,acquisition:'automatic social audio preparation; passive test-only receipt does not trigger download',scope:'one generated signed AAC post delivered over local P2P; no physical listening or separate network'};
 result.checks.savedAudioOutage=true;
}

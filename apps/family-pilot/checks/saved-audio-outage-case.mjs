// Prepared local-only case. The caller supplies bounded owned resources and a
// real signed peer fixture; no browser is launched by this module.
import assert from 'node:assert/strict';
import {assertNoPlaySinceNavigation, decodedAudioEvidence, observation, playPost, assertPlayAttribution} from './social-feed-journey-observer.mjs';

export function installAudioStartProbe(){
 const p=window.__savedAudioStarts={resumes:0,starts:0};
 if(window.AudioContext){const resume=AudioContext.prototype.resume;AudioContext.prototype.resume=function(...a){p.resumes++;return Reflect.apply(resume,this,a)}}
 if(window.AudioScheduledSourceNode){const start=AudioScheduledSourceNode.prototype.start;AudioScheduledSourceNode.prototype.start=function(...a){p.starts++;return Reflect.apply(start,this,a)}}
}
export function assertNoAudioStarts(p){assert.deepEqual(p,{resumes:0,starts:0},'unsolicited WebAudio start before explicit Play')}
export function assertResumePosition(saved,first,advanced){assert(Number.isFinite(saved)&&saved>=2,'initial saved position must be nontrivial');assert(Number.isFinite(first)&&first>=saved-.4&&first<=saved+2.5,'first native playing position must match saved position');assert(Number.isFinite(advanced)&&advanced>first+.15,'resumed position must advance')}
export async function runSavedAudioOutageCase({host,viewer,base,inputObjects,audioBytes,actualPost,asset,requirePost,inspectPlayingBlob,pause,ready,wait,hash,stopCoordinator,restartCoordinator,result}){
 const caption='Generated audio: a saved 440 Hz tone.';
 const evidence=result.evidence.savedAudioOutage={stage:'publish',acquisition:'automatic social audio preparation; passive test-only receipt does not trigger download',scope:'one generated signed AAC post delivered over local P2P; no physical listening or separate network'};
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
 evidence.receipt={...download,infoHash:audio.audioDescriptor.infoHash,priorHttpStatus:receipt.status};evidence.stage='receipt-verified';result.checks.savedAudioPeerReceipt=true;
 await stopCoordinator();await assert.rejects(fetch(base,{signal:AbortSignal.timeout(3000)}),'fresh HTTP request must fail while coordinator is stopped');
 await wait(viewer,()=>window.sameEndPilotTest?.storyState()?.roomConnected===false,undefined,10000);
 await assertNoPlaySinceNavigation(viewer);assertNoAudioStarts(await viewer.evaluate(()=>({...window.__savedAudioStarts})));evidence.stage='outage-proven';result.checks.savedAudioCoordinatorDown=true;
 const play=await playPost(viewer,parent.clipId,'audio');
 assert.equal(play.after.observer.clicks.filter(x=>x.action==='listen').length,1,'exactly one trusted audio Play click');
 const blob=await inspectPlayingBlob(viewer,'audio');assert.equal(blob.sha256,audio.audioDescriptor.sha256);assert.equal(blob.bytes,audioBytes.length);assert.equal(blob.audioCount,1);assert.equal(blob.videoCount,0);assert.match(blob.audioCodec,/^mp4a\.40\.2/);
 const decode=decodedAudioEvidence(play.before,play.after,'clip-audio-player');assert(decode.qualified,'native AAC decoded byte counter required');
 evidence.offlinePlayback={post:parent.clipId,sha256:blob.sha256,blob,decode,initialTime:play.active.time};evidence.stage='offline-play-verified';result.checks.savedAudioOfflineDecoded=true;
 // Record a meaningful position, then prove it is stationary before restart.
 await wait(viewer,()=>document.querySelector('#clip-audio-player')?.currentTime>=2.5,undefined,10000);
 await pause(viewer,'audio');const before=await observation(viewer),webAudio=await viewer.evaluate(()=>({...window.__savedAudioStarts}));const earlier=before.media.find(x=>x.id==='clip-audio-player');
 assert(earlier?.paused&&earlier.post===parent.clipId&&earlier.time>=2,'pause requires same selected source and nontrivial time');evidence.pauseBeforeRestart={post:earlier.post,time:earlier.time,readyState:earlier.readyState,sha256:blob.sha256};evidence.stage='paused-before-restart';
 await viewer.evaluate(()=>{window.__restartAudioEvents=[];const a=document.querySelector('#clip-audio-player');for(const name of ['play','playing'])a.addEventListener(name,()=>window.__restartAudioEvents.push({type:name,time:a.currentTime}))});
 await restartCoordinator();await ready(viewer);await viewer.waitForTimeout(1200);
 const after=await observation(viewer),later=after.media.find(x=>x.id==='clip-audio-player');
 evidence.afterRestart={media:later??null,playCalls:after.observer.calls.length,events:await viewer.evaluate(()=>window.__restartAudioEvents.slice()),webAudio:await viewer.evaluate(()=>({...window.__savedAudioStarts}))};
 assert(later?.paused,'player must remain paused after restart');assert.deepEqual(evidence.afterRestart.events,[],'native play or playing event during rejoin');assert(!after.observer.overflow&&!before.observer.overflow,'play observer overflow');assert.equal(after.observer.calls.length,before.observer.calls.length,'rejoin attempted playback');assert.deepEqual(evidence.afterRestart.webAudio,webAudio,'rejoin started WebAudio');
 // A retained element must remain at the paused position. An unloaded one may
 // expose time zero; explicit resume below must independently prove the saved
 // position and the exact selected source before accepting that outcome.
 const unloaded=later.readyState===0&&later.time===0;if(!unloaded)assert(later.post===parent.clipId&&Math.abs(later.time-earlier.time)<.15,'loaded player must retain its paused position');
 evidence.afterRestart.unloaded=unloaded;evidence.stage='paused-after-restart';result.checks.savedAudioNoAutoOnRejoin=true;
 const beforeResume=await observation(viewer);await viewer.evaluate(()=>{window.__resumePlaying=[];const a=document.querySelector('#clip-audio-player');a.addEventListener('playing',()=>window.__resumePlaying.push({time:a.currentTime,post:a.closest('li[data-clip-id]')?.dataset.clipId||null}),{once:true})});
 const resumeButton=viewer.locator('#audio-resume');let action;if(await resumeButton.isVisible()){action='resume';await resumeButton.click()}else{action='listen';const rows=viewer.locator('li[data-entry-type="clip"]');let target;for(let i=0;i<await rows.count();i++)if(await rows.nth(i).getAttribute('data-clip-id')===parent.clipId)target=rows.nth(i);assert(target,'saved post missing');await target.locator('[data-action="listen"]').click()}
 await wait(viewer,()=>window.__resumePlaying?.length>0,undefined,30000);const first=(await viewer.evaluate(()=>window.__resumePlaying))[0];
 await wait(viewer,x=>{const a=document.querySelector('#clip-audio-player');return a&&!a.paused&&a.currentTime>x+.15},first.time,10000);const resumed=await observation(viewer),active=resumed.media.find(x=>x.id==='clip-audio-player');
 evidence.resume={action,first,after:active};assert.equal(first.post,parent.clipId,'resume must target same post');assert.equal(active?.post,parent.clipId);assertResumePosition(earlier.time,first.time,active.time);assertPlayAttribution(beforeResume,resumed,parent.clipId,'clip-audio-player');assert(resumed.observer.clicks.slice(beforeResume.observer.clicks.length).some(x=>x.post===parent.clipId&&(action==='resume'?x.id==='audio-resume':x.action==='listen')),'trusted resume action must target same post');
 const resumedBlob=await inspectPlayingBlob(viewer,'audio');assert.equal(resumedBlob.sha256,blob.sha256,'resumed blob must equal the original signed source');assert.equal(resumedBlob.bytes,blob.bytes);evidence.resume.blob=resumedBlob;evidence.stage='explicit-resume-verified';result.checks.savedAudioExplicitResumeAtPosition=true;
 await pause(viewer,'audio');const final=await observation(viewer),finalAudio=final.media.find(x=>x.id==='clip-audio-player');assert(finalAudio?.paused&&finalAudio.post===parent.clipId&&finalAudio.time>=earlier.time-.4,'explicitly resumed audio must pause again');evidence.finalPause=finalAudio;evidence.stage='complete';result.checks.savedAudioPausedAgain=true;result.checks.savedAudioOutage=true;
}

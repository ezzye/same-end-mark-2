import assert from 'node:assert/strict';
import {observation, passiveCheckpoint, playPost, openImage, decodedAudioEvidence, assertNoPlaySinceNavigation} from './social-feed-journey-observer.mjs';

// Audio is ready but never selected when the richer copy arrives. Exercise the
// same actual button afterwards, so a replaced or repurposed target fails.
export async function runUnselectedAudioUpgradeCase({host,viewer,inputObjects,audioBytes,sourcePlayable,mime,actualPost,asset,requirePost,prepareVideo,inspectPlayingBlob,wait,hash,result}) {
 const caption='Generated test pattern: moving colours and a steady 440 Hz tone.';
 const parent=await actualPost(host,viewer,inputObjects,caption);
 await requirePost(viewer,parent.clipId,'text',caption);
 const audio=await asset(host,viewer,parent,'audio',audioBytes);
 await requirePost(viewer,parent.clipId,'audio',caption);
 await viewer.evaluate(({parent,audio})=>window.__socialValidateCards(parent,audio,null),{parent,audio});
 const row=viewer.locator('li[data-entry-type="clip"]').filter({has:viewer.locator('[data-action="listen"]')});
 assert.equal(await row.count(),1);
 assert.equal(await row.getAttribute('data-clip-id'),parent.clipId);
 const button=row.locator('[data-action="listen"]');
 assert(await button.isVisible());
 await row.locator('details > summary').click();
 await wait(viewer,id=>{const r=[...document.querySelectorAll('li[data-entry-type=clip]')].find(e=>e.dataset.clipId===id);return r?.querySelector('[data-action=get]')?.getAttribute('aria-disabled')==='false'},parent.clipId,30000);
 await button.evaluate(e=>{window.__trialAudioButton=e});
 const geometry=action=>row.evaluate((r,action)=>{const a=r.querySelector('[data-action=listen]').getBoundingClientRect(),v=r.querySelector(`[data-action=${action}]`).getBoundingClientRect(),p=r.getBoundingClientRect();return {viewport:innerWidth,audioCenterX:a.x+a.width/2-p.x,audioCenterY:a.y+a.height/2-p.y,videoWidth:v.width,videoHeight:v.height}},action);
 const geometryBefore=await geometry('get');
 const before=await assertNoPlaySinceNavigation(viewer);
 await passiveCheckpoint(viewer,'video arrives before audio selection',async()=>{
  await row.locator('[data-action=get]').click();
  await wait(viewer,id=>window.sameEndPilotTest?.sharedLinkState()?.clipRoom?.cards?.some(c=>c.clipId===id&&(c.memory?.complete||c.disk?.indexed)),parent.clipId,60000);
  await wait(viewer,id=>[...document.querySelectorAll('li[data-entry-type=clip]')].some(r=>r.dataset.clipId===id&&r.dataset.local==='true'&&r.querySelector('[data-action=play]')),parent.clipId,30000);
 },800);
 const after=await assertNoPlaySinceNavigation(viewer);
 assert.equal(after.posts.filter(p=>p.id===parent.clipId).length,1);
 assert(await button.isVisible(),'audio action must stay visible after video arrival');
 assert(await button.evaluate(e=>e===window.__trialAudioButton),'audio action target replaced during upgrade');
 assert.match(await button.innerText(),/play audio/i);
 const layout=await row.evaluate(r=>{const ae=r.querySelector('[data-action=listen]'),ve=r.querySelector('[data-action=play]'),a=ae.getBoundingClientRect(),v=ve.getBoundingClientRect(),media=r.querySelector('.card-media').getBoundingClientRect();return {audio:{top:a.top,bottom:a.bottom},video:{top:v.top,bottom:v.bottom},mediaBottom:media.bottom,audioFollowsVideo:!!(ve.compareDocumentPosition(ae)&Node.DOCUMENT_POSITION_FOLLOWING)}});
 assert(layout.audioFollowsVideo&&layout.audio.top>=layout.mediaBottom-1,'audio action must follow video and appear below media');
 const geometryAfter=await geometry('play');
 for(const key of ['audioCenterX','audioCenterY','videoWidth','videoHeight'])assert(Math.abs(geometryBefore[key]-geometryAfter[key])<=1,`${key} moved on upgrade`);
 const sound=await playPost(viewer,parent.clipId,'audio');
 const audioBlob=await inspectPlayingBlob(viewer,'audio');assert.equal(audioBlob.sha256,hash(audioBytes));assert.equal(audioBlob.audioCount,1);assert.equal(audioBlob.videoCount,0);
 const audioDecode=decodedAudioEvidence(sound.before,sound.after,'clip-audio-player');assert(audioDecode.qualified);
 const video=await playPost(viewer,parent.clipId,'video');
 const stopped=video.after.media.find(m=>m.id==='clip-audio-player');assert(stopped.paused);
 const videoBlob=await inspectPlayingBlob(viewer,'video');assert.equal(videoBlob.sha256,hash(sourcePlayable));assert.equal(videoBlob.videoCount,1);assert.equal(videoBlob.audioCount,1);
 const videoDecode=decodedAudioEvidence(video.before,video.after,'clip-player');assert(videoDecode.qualified);
 const proof=await viewer.evaluate(parent=>window.__socialDiskProof(parent),parent);assert(proof.valid&&proof.mime===mime);
 const wire=await viewer.evaluate(()=>({requests:window.__socialWire.requests,cards:window.__socialWire.cards.filter(c=>c.type==='clip-audio-fragment-card'),overflow:window.__socialWire.overflow}));
 const fragment=wire.cards.find(c=>c.clipId===parent.clipId);
 let fragmentValidated=false;if(fragment){await viewer.evaluate(({fragment,audio,parent})=>window.__socialValidateAudioFragment(fragment,audio,parent),{fragment,audio,parent});fragmentValidated=true}
 const opens=wire.requests.filter(r=>r.op==='OPEN').map(r=>r.hash),known=new Set([audio.audioDescriptor.infoHash,parent.manifest.infoHash,...proof.hashes,fragment?.manifest.infoHash]);
 const peerOpens={audioWhole:opens.includes(audio.audioDescriptor.infoHash),audioFragmentManifest:!!fragment&&opens.includes(fragment.manifest.infoHash),otherUniqueOpenCount:new Set(opens.filter(h=>!known.has(h))).size,videoManifest:opens.includes(parent.manifest.infoHash),videoObjects:proof.hashes.map(h=>opens.includes(h)),fragmentValidated,overflow:wire.overflow};
 result.evidence.peerOpens=peerOpens;
 result.evidence.preAssertionPlayback={audio:audioBlob,video:videoBlob,audioDecode,videoDecode,proof,layout,geometryBefore,geometryAfter,playedAudioMatchesSigned:audioBlob.sha256===audio.audioDescriptor.sha256,playCalls:(await observation(viewer)).observer.calls};
 assert(!wire.overflow);
 assert(peerOpens.videoManifest&&peerOpens.videoObjects.every(Boolean),'signed video manifest and objects must be opened over peer channel');
 assert(peerOpens.audioWhole||(fragmentValidated&&peerOpens.audioFragmentManifest),'audio peer transfer path not observed');
 if(!peerOpens.audioWhole)result.limits.push('Audio fragment manifest OPEN and other unique OPENs observed; individual fragment descriptors were not independently captured, so fragment-by-fragment wire coverage is not claimed');
 const end=await observation(viewer);assert.equal(end.observer.calls.length,2);assert(end.observer.maxAudible<=1);
 assert(!end.observer.clicks.some(c=>/share/i.test(c.action||'')||/share/i.test(c.id||'')),'upgrade or playback activated Share');
 result.checks.unselectedAudioUpgrade=true;
 result.evidence.unselectedAudioUpgrade={parent:parent.clipId,stableButton:true,layout,geometryBefore,geometryAfter,noAutoplayCalls:after.observer.calls.length,audio:audioBlob,video:videoBlob,audioDecode,videoDecode,videoManifest:proof,playCalls:end.observer.calls,clicks:end.observer.clicks,peerOpenCount:wire.requests.filter(r=>r.op==='OPEN').length};
}

// One genuine signed parent, with peer-delivered generated representations.
export async function runOneMomentCase({host,viewer,inputObjects,audioBytes,imageBytes,sourcePlayable,mime,actualPost,asset,requirePost,prepareVideo,inspectPlayingBlob,wait,hash,screenshot,result}) {
 const caption='Generated test pattern: moving colours and a steady 440 Hz tone.';
 let parent,image,audio;
 await passiveCheckpoint(viewer,'text arrival',async()=>{
  parent=await actualPost(host,viewer,inputObjects,caption);
  await requirePost(viewer,parent.clipId,'text',caption);
 },800);
 await passiveCheckpoint(viewer,'image arrival',async()=>{
  image=await asset(host,viewer,parent,'image',imageBytes);
  await requirePost(viewer,parent.clipId,'image',caption);
  await wait(viewer,id=>{const r=[...document.querySelectorAll('li[data-entry-type=clip]')].find(e=>e.dataset.clipId===id),i=r?.querySelector('img');return i?.complete&&i.naturalWidth>0},parent.clipId,45000);
 },800);
 await openImage(viewer,parent.clipId);
 await passiveCheckpoint(viewer,'opened decoded image screenshot',()=>screenshot(viewer,'image',parent.clipId),200);
 const imageHash=await viewer.evaluate(async id=>{const r=[...document.querySelectorAll('li[data-entry-type=clip]')].find(e=>e.dataset.clipId===id);return (await window.__observedPreviewBlobs.inspect(r.querySelector('img').src)).sha256},parent.clipId);
 assert.equal(imageHash,hash(imageBytes));assert.equal(imageHash,image.imageDescriptor.sha256);
 // The signed parent is advertised by its publisher, while only the useful
 // image fallback is local. The download affordance must be visible in-card.
 const rows=viewer.locator('li[data-entry-type=clip]');let row;
 for(let i=0;i<await rows.count();i++)if(await rows.nth(i).getAttribute('data-clip-id')===parent.clipId)row=rows.nth(i);
 assert(row,'signed parent post missing');
 await wait(viewer,id=>{const r=[...document.querySelectorAll('li[data-entry-type=clip]')].find(e=>e.dataset.clipId===id);return r?.dataset.local==='false'&&r.querySelector('[data-action=get]')?.getAttribute('aria-disabled')==='false'},parent.clipId,30000);
 const get=row.locator('[data-action=get]');assert(await get.isVisible(),'advertised remote video must offer visible Get video');assert.match(await get.innerText(),/get video/i);assert(await row.locator('img').isVisible(),'decoded image fallback must remain visible before download');assert((await row.innerText()).includes(caption),'caption fallback must remain readable');await assertNoPlaySinceNavigation(viewer);
 await passiveCheckpoint(viewer,'audio arrival',async()=>{audio=await asset(host,viewer,parent,'audio',audioBytes);await requirePost(viewer,parent.clipId,'audio',caption)},800);
 await viewer.evaluate(({parent,audio,image})=>window.__socialValidateCards(parent,audio,image),{parent,audio,image});
 const sound=await playPost(viewer,parent.clipId,'audio');
 const audioBlob=await inspectPlayingBlob(viewer,'audio');assert.equal(audioBlob.sha256,hash(audioBytes));assert.equal(audioBlob.audioCount,1);assert.equal(audioBlob.videoCount,0);
 const audioDecode=decodedAudioEvidence(sound.before,sound.after,'clip-audio-player');assert(audioDecode.qualified);
 await viewer.fill('#chat-text','Draft preserved during this moment');
 const anchor=()=>viewer.evaluate(id=>{const r=[...document.querySelectorAll('li[data-entry-type=clip]')].find(e=>e.dataset.clipId===id);return r?.getBoundingClientRect().top},parent.clipId);
 await get.waitFor({state:'visible'});
 await wait(viewer,id=>{const r=[...document.querySelectorAll('li[data-entry-type=clip]')].find(e=>e.dataset.clipId===id);return r?.querySelector('[data-action=get]')?.getAttribute('aria-disabled')==='false'},parent.clipId,30000);
 await get.scrollIntoViewIfNeeded();
 let beforeAnchor,focusBefore;
 const focusState=()=>viewer.evaluate(()=>{const e=document.querySelector('#chat-text');return {focused:document.activeElement===e,start:e.selectionStart,end:e.selectionEnd,value:e.value}});
 const upgrade=await passiveCheckpoint(viewer,'video preparation while listening and reading',async()=>{
  await get.click();
  await viewer.locator('#chat-text').focus();
  await viewer.locator('#chat-text').evaluate(e=>e.setSelectionRange(6,15));
  focusBefore=await focusState();assert(focusBefore.focused&&focusBefore.start===6&&focusBefore.end===15);
  beforeAnchor=await anchor();
  const pending=await viewer.evaluate(id=>!window.sameEndPilotTest?.sharedLinkState()?.clipRoom?.cards?.some(c=>c.clipId===id&&(c.memory?.complete||c.disk?.indexed)),parent.clipId);
  assert(pending,'video completed before focused composer observation; arrival focus cannot be qualified');
  await wait(viewer,id=>window.sameEndPilotTest?.sharedLinkState()?.clipRoom?.cards?.some(c=>c.clipId===id&&(c.memory?.complete||c.disk?.indexed)),parent.clipId,60000);
 },800);
 const focusAfter=await focusState();assert.deepEqual(focusAfter,focusBefore,'video arrival must preserve composer focus, selection and draft');
 const afterAnchor=await anchor(), playing=upgrade.after.media.find(m=>m.id==='clip-audio-player');
 assert(playing?.post===parent.clipId&&!playing.paused&&playing.time>sound.after.media.find(m=>m.id==='clip-audio-player').time,'audio must continue during video arrival');
 assert.equal(upgrade.after.draft,'Draft preserved during this moment');
 assert(Number.isFinite(beforeAnchor)&&Number.isFinite(afterAnchor)&&Math.abs(afterAnchor-beforeAnchor)<=24,'reading anchor moved');
 assert.equal(upgrade.after.posts.filter(p=>p.id===parent.clipId).length,1);assert.equal(upgrade.after.posts.find(p=>p.id===parent.clipId).format,'audio');
 assert.equal(await row.getAttribute('data-local'),'true','same card must expose a local verified copy');assert((await row.innerText()).includes(caption),'fallback caption must remain useful after upgrade');
 const videoButton=row.locator('[data-action=play]');assert(await videoButton.isVisible(),'ready video must be directly selectable while audio plays');
 const video=await playPost(viewer,parent.clipId,'video');
 const stopped=video.after.media.find(m=>m.id==='clip-audio-player');assert(stopped.paused,'audio must pause when video plays');
 await viewer.waitForTimeout(700);const stoppedLater=(await observation(viewer)).media.find(m=>m.id==='clip-audio-player');
 assert(stoppedLater.paused&&Math.abs(stoppedLater.time-stopped.time)<.15,'old audio player must remain silent and stationary');
 const videoBlob=await inspectPlayingBlob(viewer,'video');assert.equal(videoBlob.sha256,hash(sourcePlayable));assert.equal(videoBlob.videoCount,1);assert.equal(videoBlob.audioCount,1);
 const videoDecode=decodedAudioEvidence(video.before,video.after,'clip-player');assert(videoDecode.qualified);
 const proof=await viewer.evaluate(parent=>window.__socialDiskProof(parent),parent);assert(proof.valid&&proof.mime===mime);
 const wire=await viewer.evaluate(()=>({requests:window.__socialWire.requests,overflow:window.__socialWire.overflow}));assert(!wire.overflow);
 for(const h of [image.imageDescriptor.infoHash,audio.audioDescriptor.infoHash,parent.manifest.infoHash,...proof.hashes])assert(wire.requests.some(r=>r.op==='OPEN'&&r.hash===h),'signed media must be obtained over peer channel');
 const end=await observation(viewer);assert.equal(end.posts.filter(p=>p.id===parent.clipId).length,1);assert.equal(end.draft,'Draft preserved during this moment');assert.equal(end.observer.calls.length,2,'only the two explicit play gestures may invoke playback');assert(end.observer.maxAudible<=1);
 result.checks.oneMomentJourney=true;result.evidence.oneMoment={parent:parent.clipId,imageHash,audio:audioBlob,video:videoBlob,audioDecode,videoDecode,videoManifest:proof,readingAnchor:{before:beforeAnchor,after:afterAnchor},composer:{before:focusBefore,after:focusAfter},playCalls:end.observer.calls,peerOpenCount:wire.requests.filter(r=>r.op==='OPEN').length};
}

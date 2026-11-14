import assert from 'node:assert/strict';
import {observation, passiveCheckpoint, playPost, openImage, decodedAudioEvidence, assertNoPlaySinceNavigation} from './social-feed-journey-observer.mjs';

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

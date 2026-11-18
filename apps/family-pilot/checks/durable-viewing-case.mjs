import assert from 'node:assert/strict';
import {observation, passiveCheckpoint, requirePost, playPost, assertNoPlaySinceNavigation, decodedAudioEvidence} from './social-feed-journey-observer.mjs';

// Frozen case: 30 s generated media, one local publisher/viewer and real page close.
// Resume tolerance: saved position -0.4 s through saved position +4 s after
// observed advancing playback. The two saved video positions must have disjoint
// tolerance windows before switches and again before rejoining. Anchor: within 32 CSS px.
export async function runDurableViewingCase(ctx) {
 const {host,viewerContext,invite,base,inputObjects,audioBytes,actualPost,asset,prepareVideo,pause,ready,wait,observePage,screenshot,result}=ctx;
 let viewer=ctx.viewer;
 const expanded=ctx.expanded===true;
 const step=name=>{result.evidence.durableViewingStage=name};
 const audioCaption='Durable trial audio: generated tone and verified post.';
 const videoCaption='Durable trial video: generated moving picture and tone.';
 const secondVideoCaption='Durable trial second video: independent playback position.';
 step('publish-audio');
 const audio=await actualPost(host,viewer,inputObjects,audioCaption);
 step('publish-audio-asset');
 await asset(host,viewer,audio,'audio',audioBytes);
 step('await-audio-post');
 await requirePost(viewer,audio.clipId,'audio',audioCaption);
 step('publish-video');
 const video=await actualPost(host,viewer,inputObjects,videoCaption);
 step('await-video-text');
 await requirePost(viewer,video.clipId,'text',videoCaption);
 step('prepare-video');
 await prepareVideo(viewer,video.clipId);
 step('await-video-post');
 await requirePost(viewer,video.clipId,'video',videoCaption,60000);
 let secondVideo,secondVideoPosition,secondTime;
 if(expanded){
 step('publish-second-video');
 secondVideo=await actualPost(host,viewer,inputObjects,secondVideoCaption);
 await requirePost(viewer,secondVideo.clipId,'text',secondVideoCaption);
 await prepareVideo(viewer,secondVideo.clipId);
 await requirePost(viewer,secondVideo.clipId,'video',secondVideoCaption,60000);
 assert.notEqual(secondVideo.clipId,video.clipId,'video posts must have distinct identities');
 }
 step('play-audio');
 await playPost(viewer,audio.clipId,'audio');
 await viewer.waitForTimeout(2500);
 step('pause-audio');
 const audioPause=await pause(viewer,'audio');
 const audioPosition=audioPause.second.media.find(x=>x.id==='clip-audio-player').time;
 assert(Number.isFinite(audioPosition)&&audioPosition>=2,'audio pause requires at least two seconds of observed playback');
 step('play-video');
 await playPost(viewer,video.clipId,'video');
 await viewer.waitForTimeout(2500);
 step('pause-video');
 const videoPause=await pause(viewer,'video');
 let videoPosition=videoPause.second.media.find(x=>x.id==='clip-player').time;
 assert(Number.isFinite(videoPosition)&&videoPosition>=2,'video pause requires at least two seconds of observed playback');
 if(expanded){
 step('switch-video-posts');
 await playPost(viewer,secondVideo.clipId,'video');
 await viewer.waitForFunction(({id,minimum})=>{
  const active=document.querySelector('#clip-player');
  return active?.closest('li[data-clip-id]')?.dataset.clipId===id&&!active.paused&&active.currentTime>=minimum;
 },{id:secondVideo.clipId,minimum:videoPosition+10},{timeout:22000});
 const secondVideoPause=await pause(viewer,'video');
 secondVideoPosition=secondVideoPause.second.media.find(x=>x.id==='clip-player').time;
 assert(secondVideoPosition>=videoPosition+8,'the videos must have non-overlapping resume ranges on switch');
 const firstSwitch=await playPost(viewer,video.clipId,'video');
 assert(firstSwitch.active.time>=videoPosition-.4&&firstSwitch.active.time<=videoPosition+4,'first video retains its position on switch');
 const firstSwitchPause=await pause(viewer,'video');videoPosition=firstSwitchPause.second.media.find(x=>x.id==='clip-player').time;
 const secondSwitch=await playPost(viewer,secondVideo.clipId,'video');
 assert(secondSwitch.active.time>=secondVideoPosition-.4&&secondSwitch.active.time<=secondVideoPosition+4,'second video retains its position on switch');
 const secondSwitchPause=await pause(viewer,'video');secondVideoPosition=secondSwitchPause.second.media.find(x=>x.id==='clip-player').time;
 const lastSwitch=await playPost(viewer,video.clipId,'video');
 assert(lastSwitch.active.time>=videoPosition-.4&&lastSwitch.active.time<=videoPosition+4,'first video retains its position on the final switch before rejoin');
 const finalVideoPause=await pause(viewer,'video');videoPosition=finalVideoPause.second.media.find(x=>x.id==='clip-player').time;
 assert(secondVideoPosition>=videoPosition+8,'the frozen positions must still have non-overlapping resume ranges before rejoin');
 }
 step('mute-selected-video');
 const sound=viewer.locator('#video-sound');
 assert.equal(await sound.getAttribute('aria-pressed'),'true','selected post must start unmuted for this mute test');
 const mute=await passiveCheckpoint(viewer,'mute selected post',()=>sound.click(),200);
 assert(mute.after.observer.clicks.slice(mute.before.observer.clicks.length).some(click=>click.id==='video-sound'&&click.post===video.clipId),'mute must use the selected post control');
 assert.equal(await sound.getAttribute('aria-pressed'),'false','trusted mute must change the selected post preference');
 step('write-draft');
 await viewer.fill('#chat-text','Unsent durable trial draft');
 // A trusted wheel establishes reader intent; the captured visible older row
 // is read from the app's committed state, never planted in storage.
 step('capture-reading-anchor');
 await viewer.locator(`li[data-entry-type="clip"]`).last().scrollIntoViewIfNeeded();
 await viewer.mouse.wheel(0,-150);
 await viewer.waitForTimeout(1200);
 step('read-committed-state');
 const saved=await viewer.evaluate(async ({room,key})=>{
  const request=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
  const db=await request(indexedDB.open('same-end-social-feed-v1'));
  try{return (await request(db.transaction('state').objectStore('state').get(JSON.stringify([room,key]))))?.viewing}finally{db.close()}
 },{room:video.roomId,key:video.sourceKey});
 assert(saved?.positions?.some(p=>p.kind==='video'&&p.post===video.clipId));
 assert(saved.positions.some(p=>p.kind==='audio'&&p.post===audio.clipId));
 if(expanded)assert(saved.positions.some(p=>p.kind==='video'&&p.post===secondVideo.clipId));
 assert.equal(saved.draft,'Unsent durable trial draft');assert.equal(saved.muted,true);
 assert.equal(saved.selected?.post,video.clipId);assert(saved.anchor?.post,'visible saved post anchor required');
 step('read-anchor-before-close');
 const anchorBefore=await viewer.evaluate(id=>[...document.querySelectorAll('li[data-entry-type="clip"]')].find(e=>e.dataset.clipId===id)?.getBoundingClientRect().top,saved.anchor.post);
 assert(Number.isFinite(anchorBefore));
 const anchorGeometry=async(page,id,offset)=>page.evaluate(({id,offset})=>{
  const row=[...document.querySelectorAll('li[data-entry-type="clip"]')].find(e=>e.dataset.clipId===id);
  if(!row)return null;
  const top=row.getBoundingClientRect().top,maxScroll=Math.max(0,document.documentElement.scrollHeight-innerHeight);
  const desiredScroll=scrollY+top-offset;
  const timeline=document.querySelector('#room-timeline');
  const inner=timeline?{scrollTop:timeline.scrollTop,scrollHeight:timeline.scrollHeight,clientHeight:timeline.clientHeight,maxScroll:Math.max(0,timeline.scrollHeight-timeline.clientHeight),overflowY:getComputedStyle(timeline).overflowY}:null;
  return {top,offset,scrollY,maxScroll,desiredScroll,inner,reachable:desiredScroll>=-1&&desiredScroll<=maxScroll+1,viewportHeight:innerHeight,documentHeight:document.documentElement.scrollHeight,rows:[...document.querySelectorAll('li[data-entry-type="clip"]')].map(e=>({id:e.dataset.clipId,top:e.getBoundingClientRect().top,height:e.getBoundingClientRect().height,detailsOpen:!!e.querySelector('details[open]')}))};
 },{id,offset});
 // Read only native evidence from the actual anchored post before any new Play.
 const presentation=page=>page.evaluate(id=>{
  const row=Array.from(document.querySelectorAll('li[data-entry-type="clip"]')).find(el=>el.dataset.clipId===id);
  const player=row?.querySelector('#clip-player'),summary=row&&Array.from(row.querySelectorAll('summary')).find(el=>el.textContent==='Clip details and options');
  return {open:summary?.parentElement?.open===true,frame:player?.currentSrc?.startsWith('blob:')&&player.videoWidth>0?
   {paused:player.paused,time:player.currentTime,width:player.videoWidth,height:player.videoHeight}:null};
 },saved.anchor.post);
 const presentationBefore=await presentation(viewer);
 const geometryBefore=await anchorGeometry(viewer,saved.anchor.post,saved.anchor.offset);
 result.evidence.anchorGeometry={before:geometryBefore};
 step('close-and-reopen');
 await viewer.close();viewer=await viewerContext.newPage();observePage(viewer);ctx.setViewer(viewer);
 step('load-fresh-page');
 await viewer.goto(base,{waitUntil:'load'});await assertNoPlaySinceNavigation(viewer);
 await wait(viewer,()=>!document.querySelector('#join')?.disabled);
 step('prepare-rejoin');
 await viewer.fill('#invite-input',invite);
 // Match the original staged join: otherwise automatic video preparation can
 // legitimately upgrade the audio-only row before its explicit audio Play.
 await viewer.evaluate(()=>{document.querySelector('#join-video-auto').checked=false});
 step('join-and-restore');
 await passiveCheckpoint(viewer,'restore durable viewing state',async()=>{
  await viewer.click('#join');await ready(viewer);
  await wait(viewer,ids=>ids.every(id=>[...document.querySelectorAll('li[data-entry-type="clip"]')].some(e=>e.dataset.clipId===id)),[audio.clipId,video.clipId,...(expanded?[secondVideo.clipId]:[])],60000);
  await wait(viewer,()=>document.querySelector('#chat-text')?.value==='Unsent durable trial draft',undefined,20000);
 },1200);
 step('verify-restored-state');
 const restored=await observation(viewer);
 assert.equal(restored.draft,'Unsent durable trial draft');
 assert.equal(await viewer.locator('#video-sound').getAttribute('aria-pressed'),'false');
 const current=await viewer.evaluate(id=>{const row=[...document.querySelectorAll('li[data-entry-type="clip"]')].find(e=>e.dataset.clipId===id);return {selected:row?.getAttribute('aria-current'),top:row?.getBoundingClientRect().top,focus:document.activeElement?.id}},saved.selected.post);
 assert.equal(current.selected,'true');
 const anchorAfter=await viewer.evaluate(id=>[...document.querySelectorAll('li[data-entry-type="clip"]')].find(e=>e.dataset.clipId===id)?.getBoundingClientRect().top,saved.anchor.post);
 const geometryAfter=await anchorGeometry(viewer,saved.anchor.post,saved.anchor.offset);
 result.evidence.anchorGeometry.after=geometryAfter;
 const presentationAfter=await presentation(viewer);
 result.evidence.readingPresentation={before:presentationBefore,after:presentationAfter};
 if(presentationBefore.open)assert(presentationAfter.open,'the signed post disclosure must still be open');
 if(presentationBefore.frame?.paused){
  assert(saved.anchor.pausedVideo,'the displayed paused representation must be saved');
  assert(presentationAfter.frame?.paused,'the retained frame must be visible and paused before Play');
  assert.equal(presentationAfter.frame.width,presentationBefore.frame.width);
  assert.equal(presentationAfter.frame.height,presentationBefore.frame.height);
  assert(Math.abs(presentationAfter.frame.time-presentationBefore.frame.time)<=.4,'the displayed frame must be within 0.4 s of its paused bookmark');
 }
 const anchorPass=Number.isFinite(anchorAfter)&&Math.abs(anchorAfter-saved.anchor.offset)<=32;
 if(!expanded)assert(anchorPass,'saved reading anchor must return within 32 CSS px');
 assert.notEqual(current.focus,'chat-text');assert.equal(restored.observer.calls.length,0);
 step('resume-video');
 const videoResume=await playPost(viewer,video.clipId,'video');
 const vt=videoResume.active.time;assert(vt>=videoPosition-.4&&vt<=videoPosition+4,'video resumes matching saved position');
 assert(decodedAudioEvidence(videoResume.before,videoResume.after,'clip-player').qualified,'video audio decode required');
 step('screenshot-restored-video');
 await passiveCheckpoint(viewer,'restored video screenshot',()=>screenshot(viewer,'video',video.clipId),200);
 if(expanded){
 step('resume-second-video');
 const secondResume=await playPost(viewer,secondVideo.clipId,'video');
 secondTime=secondResume.active.time;
 assert(secondTime>=secondVideoPosition-.4&&secondTime<=secondVideoPosition+4,'second video resumes its own saved position');
 }
 step('resume-audio');
 const audioResume=await playPost(viewer,audio.clipId,'audio');
 const at=audioResume.active.time;assert(at>=audioPosition-.4&&at<=audioPosition+4,'audio resumes matching saved position');
 assert(decodedAudioEvidence(audioResume.before,audioResume.after,'clip-audio-player').qualified,'audio decode required');
 step('screenshot-restored-audio');
 await passiveCheckpoint(viewer,'restored audio screenshot',()=>screenshot(viewer,'audio',audio.clipId),200);
 if(expanded){
 step('playback-positions-complete');
 result.checks.durableExplicitPlayPositions=true;
 result.evidence.durableExplicitPlayPositions={videoPosition,secondVideoPosition,audioPosition,videoResumed:vt,secondVideoResumed:secondTime,audioResumed:at,noPlayBeforeAction:restored.observer.calls.length};
 step('verify-captured-anchor');
 assert(anchorPass,`saved reading anchor must return within 32 CSS px: expected ${saved.anchor.offset}, observed ${anchorAfter}, desired scroll ${geometryAfter?.desiredScroll}, max scroll ${geometryAfter?.maxScroll}, reachable ${geometryAfter?.reachable}`);
 }
 step('complete');
 result.checks.durableViewingCloseReopen=true;
 result.evidence.durableViewing={videoPosition,secondVideoPosition,audioPosition,videoResumed:vt,secondVideoResumed:secondTime,audioResumed:at,anchorBefore,anchorSaved:saved.anchor.offset,anchorAfter,selected:saved.selected.post,noPlayBeforeAction:restored.observer.calls.length};
 return viewer;
}

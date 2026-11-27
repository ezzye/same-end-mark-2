import {clickChatPost} from './test-nickname.mjs';
import assert from 'node:assert/strict';
import {observation, passiveCheckpoint, requirePost, playPost, assertNoPlaySinceNavigation, decodedAudioEvidence} from './social-feed-journey-observer.mjs';

// One real publisher/viewer pair. Replies use ordinary forms and authenticated
// peer messages; this case never injects received chat or acknowledges it itself.
export async function runFeedRepliesCase(ctx) {
 const {host,viewerContext,invite,base,inputObjects,actualPost,prepareVideo,pause,ready,wait,observePage,screenshot,result}=ctx;
 let viewer=ctx.viewer;
 const step=name=>{result.evidence.replyStage=name};
 async function section(page,key){
  const sections=page.locator('section.inline-replies');let match;
  for(let i=0;i<await sections.count();i++)if(await sections.nth(i).getAttribute('data-reply-parent')===key){assert(!match,'duplicate reply parent');match=sections.nth(i)}
  assert(match,'reply parent missing');return match;
 }
 async function open(page,key){const s=await section(page,key);if(!await s.locator('form').isVisible())await s.locator('[data-action="reply"]').click();return s}
 async function received(page,key,text){await wait(page,({key,text})=>{const s=[...document.querySelectorAll('section.inline-replies')].find(x=>x.dataset.replyParent===key);return s&&[...s.querySelectorAll(':scope > div > p > span')].some(x=>x.textContent===text)},{key,text},20000)}
 async function send(page,key,text){const s=await open(page,key);await s.locator('textarea').fill(text);await s.locator('button[type="submit"]').click();assert.equal(await s.locator('textarea').inputValue(),'','successful queue clears only the submitted reply draft')}
 const parentText='This generated pattern is our connection check. Tell us whether the picture and tone work for you.';
 step('ordinary-member-post');
 await host.fill('#chat-name','Trial host');await viewer.fill('#chat-name','Trial viewer');
 await passiveCheckpoint(viewer,'member post arrival',async()=>{await host.fill('#chat-text',parentText);await clickChatPost(host);await wait(viewer,text=>[...document.querySelectorAll('#room-timeline li[data-entry-type="text"]')].some(e=>e.textContent.includes(text)),parentText)},500);
 const parentRow=viewer.locator('#room-timeline li[data-entry-type="text"]').filter({hasText:parentText});assert.equal(await parentRow.count(),1);
 const chatKey=await parentRow.locator('section.inline-replies').getAttribute('data-reply-parent');assert.equal(JSON.parse(chatKey)[0],'text');
 const visitorReply='I have joined. I will press Play to check the generated picture and tone.';
 const hostReply='Thanks. Nothing should play until you choose it.';
 step('two-way-replies');
 await passiveCheckpoint(viewer,'two-way replies before Play',async()=>{await send(viewer,chatKey,visitorReply);await received(host,chatKey,visitorReply);await send(host,chatKey,hostReply);await received(viewer,chatKey,hostReply)},700);
 const authors=await (await section(viewer,chatKey)).locator(':scope > div > p > strong').allTextContents();assert(authors.includes('You: ')&&authors.includes('Trial host: '),'received reply must retain its actual sender name');
 await wait(viewer,key=>{const s=[...document.querySelectorAll('section.inline-replies')].find(x=>x.dataset.replyParent===key);return s?.textContent.includes('Accepted by 1 of 1')},chatKey,10000);
 assert.equal((await observation(viewer)).observer.calls.length,0);result.checks.peerRepliesBeforePlay=true;
 await screenshot(viewer,'replies');
 step('publish-and-prepare-video');
 const caption='Generated connection check: moving colours and a steady 440 Hz tone.';
 const card=await actualPost(host,viewer,inputObjects,caption);await requirePost(viewer,card.clipId,'text',caption);
 await passiveCheckpoint(viewer,'prepare reply video',async()=>{await prepareVideo(viewer,card.clipId);await requirePost(viewer,card.clipId,'video',caption,60000)},300);
 const clipKey=JSON.stringify(['clip',card.clipId]);
 step('explicit-video-play');const play=await playPost(viewer,card.clipId,'video');assert(decodedAudioEvidence(play.before,play.after,'clip-player').qualified,'native decoded audio required');
 await viewer.waitForTimeout(1500);const paused=await pause(viewer,'video'),position=paused.second.media.find(x=>x.id==='clip-player').time;assert(position>=1,'observed playback position required');
 step('preserve-deliberate-reader');
 const videoRow=viewer.locator('li[data-entry-type="clip"]').filter({hasText:caption});await videoRow.scrollIntoViewIfNeeded();await viewer.mouse.wheel(0,-80);await viewer.waitForTimeout(200);
 const readerBefore=await videoRow.evaluate(e=>e.getBoundingClientRect().top);
 await passiveCheckpoint(viewer,'incoming reply while reading',async()=>{await send(host,clipKey,'The moving colours and tone are a generated connection check.');await received(viewer,clipKey,'The moving colours and tone are a generated connection check.')},500);
 const readerAfter=await videoRow.evaluate(e=>e.getBoundingClientRect().top);result.evidence.replyReaderAnchor={before:readerBefore,after:readerAfter,delta:readerAfter-readerBefore};assert(Math.abs(readerAfter-readerBefore)<=24,'incoming reply moved the deliberate reader anchor');
 step('preserve-drafts-and-focus');
 await viewer.fill('#chat-text','Keep this separate main-post draft.');
 const s=await open(viewer,clipKey),draft='The picture played here. I am keeping this reply unfinished while another member writes.';
 await s.locator('textarea').fill(draft);
 await s.locator('textarea').evaluate(e=>e.setSelectionRange(8,18));
 const before=await viewer.evaluate(key=>{const s=[...document.querySelectorAll('section.inline-replies')].find(x=>x.dataset.replyParent===key);window.__replyInput=s.querySelector('textarea');const r=window.__replyInput.getBoundingClientRect(),y1=Math.max(0,r.top),y2=Math.min(innerHeight,r.bottom),x=Math.max(0,Math.min(innerWidth-1,r.left+r.width/2));const visible=y2-y1>=24&&document.elementFromPoint(x,(y1+y2)/2)===window.__replyInput;return {visible,start:window.__replyInput.selectionStart,end:window.__replyInput.selectionEnd,rowTop:s.closest('li').getBoundingClientRect().top,editorTop:window.__replyInput.getBoundingClientRect().top,focused:document.activeElement===window.__replyInput}},clipKey);result.evidence.replyEditorBefore=before;assert(before.focused&&before.visible,'reply editor must be visibly focused before arrival');
 const newReply='This is generated test footage, so the tone is a test signal rather than commentary.';
 await passiveCheckpoint(viewer,'incoming clip reply while typing',async()=>{await send(host,clipKey,newReply);await received(viewer,clipKey,newReply)},700);
 const after=await viewer.evaluate(key=>{const s=[...document.querySelectorAll('section.inline-replies')].find(x=>x.dataset.replyParent===key),v=document.querySelector('#clip-player'),r=window.__replyInput.getBoundingClientRect(),y1=Math.max(0,r.top),y2=Math.min(innerHeight,r.bottom),x=Math.max(0,Math.min(innerWidth-1,r.left+r.width/2));const visible=y2-y1>=24&&document.elementFromPoint(x,(y1+y2)/2)===window.__replyInput;return {visible,start:window.__replyInput.selectionStart,end:window.__replyInput.selectionEnd,rowTop:s.closest('li').getBoundingClientRect().top,editorTop:window.__replyInput.getBoundingClientRect().top,focused:document.activeElement===window.__replyInput,same:s.querySelector('textarea')===window.__replyInput,text:window.__replyInput.value,paused:v.paused,time:v.currentTime}},clipKey);
 result.evidence.replyPreservation={before,after,position,rowDelta:after.rowTop-before.rowTop,editorDelta:after.editorTop-before.editorTop};
 assert(after.same&&after.focused&&after.visible,'reply editor must remain visibly focused');assert.equal(after.start,before.start);assert.equal(after.end,before.end);assert.equal(after.text,draft);assert.equal((await observation(viewer)).draft,'Keep this separate main-post draft.');assert(after.paused&&Math.abs(after.time-position)<.15);assert(Math.abs(after.editorTop-before.editorTop)<=24,'reply arrival moved the focused editor anchor');
 result.checks.replyDraftAndPlaybackPreserved=true;
 await screenshot(viewer,'reply-draft');
 step('submit-kept-draft');await passiveCheckpoint(viewer,'submit completed reply',async()=>{await s.locator('button[type="submit"]').click();await received(host,clipKey,draft)},500);assert.equal(await s.locator('textarea').inputValue(),'');
 step('unavailable-parent-after-reopen');
 await viewer.close();viewer=await viewerContext.newPage();observePage(viewer);ctx.setViewer(viewer);
 await viewer.goto(base,{waitUntil:'load'});await assertNoPlaySinceNavigation(viewer);await wait(viewer,()=>!document.querySelector('#join')?.disabled);await viewer.evaluate(()=>{document.querySelector('#join-video-auto').checked=false});await viewer.fill('#invite-input',invite);
 await passiveCheckpoint(viewer,'reopen before new reply',async()=>{await viewer.click('#join');await ready(viewer);await ready(host)},600);
 const late='I am replying to the earlier connection-check message. Its original text may no longer be on this device.';
 await passiveCheckpoint(viewer,'reply with unavailable parent',async()=>{await send(host,chatKey,late);await wait(viewer,text=>document.querySelector('.missing-replies')?.textContent.includes(text),late)},600);
 assert.equal((await observation(viewer)).observer.calls.length,0);assert.equal(await viewer.locator('.missing-replies').isVisible(),true);assert((await viewer.locator('.missing-replies').textContent()).includes('Trial host'));
 await screenshot(viewer,'missing-reply');result.checks.unavailableParentReplyVisible=true;
 step('draft-parent-eviction');
 const evictionText='An earlier discussion can leave the bounded feed while a reply is still being written.';
 await host.fill('#chat-text',evictionText);await clickChatPost(host);await wait(viewer,text=>[...document.querySelectorAll('#room-timeline li[data-entry-type="text"]')].some(e=>e.textContent.includes(text)),evictionText);
 const evictionRow=viewer.locator('#room-timeline li[data-entry-type="text"]').filter({hasText:evictionText});assert.equal(await evictionRow.count(),1);
 const evictionKey=await evictionRow.locator('section.inline-replies').getAttribute('data-reply-parent'),evictionSection=await open(viewer,evictionKey),evictionDraft='Please keep this unfinished reply available even if the original post leaves the feed.';
 await evictionSection.locator('textarea').fill(evictionDraft);
 await viewer.evaluate(key=>{const s=[...document.querySelectorAll('section.inline-replies')].find(x=>x.dataset.replyParent===key);window.__evictedReplyInput=s.querySelector('textarea');window.__evictedReplyInput.setSelectionRange(7,18)},evictionKey);
 // 205 ordinary UI posts exercise the declared 200-entry history rollover.
 // Pace below the existing 10-per-second send/receive limit. No synthetic ACKs.
 await passiveCheckpoint(viewer,'history rollover while composing',async()=>{
  for(let i=0;i<205;i++){
   await host.fill('#chat-text',`Generated history check ${i+1}: a complete ordinary test message.`);await clickChatPost(host);
   assert.equal(await host.locator('#chat-text').inputValue(),'','history post must actually queue');await host.waitForTimeout(160);
  }
  await wait(viewer,()=>document.querySelector('.missing-replies')?.contains(window.__evictedReplyInput),undefined,20000);
 },300);
 const eviction=await viewer.evaluate(()=>({same:document.activeElement===window.__evictedReplyInput,connected:window.__evictedReplyInput.isConnected,text:window.__evictedReplyInput.value,start:window.__evictedReplyInput.selectionStart,end:window.__evictedReplyInput.selectionEnd,visible:!!window.__evictedReplyInput.getClientRects().length}));
 assert(eviction.same&&eviction.connected&&eviction.visible,'evicted draft must remain accessible and focused');assert.equal(eviction.text,evictionDraft);assert.equal(eviction.start,7);assert.equal(eviction.end,18);
 result.checks.evictedReplyDraftPreservesFocus=true;result.evidence.replyEviction={posts:205,...eviction};await screenshot(viewer,'evicted-draft');
 result.evidence.replies={ordinaryPeerForms:true,replyTexts:[visitorReply,hostReply,newReply,draft,late],authorLabels:authors,noPlayBeforeFirstAction:play.before.observer.calls.length,noPlayAfterReopen:(await observation(viewer)).observer.calls.length};
 return viewer;
}

// Viewer-side evidence helpers for an owned, real two-peer browser journey.
// Install before navigation in the VIEWER context only. The caller owns browser,
// server, resource guard, source publication, cleanup and the private report.
import assert from 'node:assert/strict';

export async function installSocialFeedObserver(context) {
 await context.addInitScript(() => {
  const calls=[], clicks=[], ends=[], starts=[], max=512, original=HTMLMediaElement.prototype.play;
  let overflow=false,maxAudible=0;
  const sampleAudible=()=>{const n=[...document.querySelectorAll('audio,video')].filter(e=>!e.paused&&!e.muted&&!e.ended&&e.volume>0).length;maxAudible=Math.max(maxAudible,n)};
  for(const type of ['playing','pause','volumechange','ended'])document.addEventListener(type,sampleAudible,true);
  // The app parks and clears the shared player in its ended listener. Read the
  // selected post, playback ranges and decoder counters in capture phase.
  for (const eventName of ['playing','ended']) {
   document.addEventListener(eventName, event => {
    const element = event.target;
    if (!(element instanceof HTMLMediaElement)) return;
    const row = element.closest('li[data-clip-id],li[data-parent-clip-id]');
    const record = {id:element.id || null, post:row?.dataset.clipId || row?.dataset.parentClipId || null,
     trusted:event.isTrusted, at:performance.now()};
    if (eventName === 'playing') {push(starts, {...record, position:element.currentTime, muted:element.muted}); return;}
    const played = element.played;
    push(ends, {...record, duration:element.duration, position:element.currentTime,
     ranges:played.length, from:played.length ? played.start(0) : null, to:played.length ? played.end(played.length-1) : null,
     frames:element.getVideoPlaybackQuality?.().totalVideoFrames ?? null});
   }, true);
  }
  setInterval(sampleAudible,100);
  const push=(list,value)=>{if(list.length<max)list.push(value);else overflow=true};
  document.addEventListener('click', event=>{
   if(!event.isTrusted)return;
   const button=event.target instanceof Element?event.target.closest('button'):null;
   if(!button)return;
   const row=button.closest('li[data-clip-id],li[data-parent-clip-id]');
   push(clicks,{at:performance.now(),id:button.id||null,action:button.dataset.action||null,
    post:row?.dataset.clipId||row?.dataset.parentClipId||null});
  },true);
  HTMLMediaElement.prototype.play=function(...args){
   const row=this.closest('li[data-clip-id],li[data-parent-clip-id]');
   const entry={at:performance.now(),id:this.id||null,post:row?.dataset.clipId||row?.dataset.parentClipId||null,
    activation:navigator.userActivation?.isActive??null,outcome:'pending'};
   push(calls,entry);
   try {const p=original.apply(this,args);Promise.resolve(p).then(()=>{entry.outcome='resolved'},()=>{entry.outcome='rejected'});return p}
   catch(e){entry.outcome='threw';throw e}
  };
  window.__socialFeedObserver={snapshot:()=>({calls:calls.map(x=>({...x})),clicks:clicks.map(x=>({...x})),ends:ends.map(x=>({...x})),starts:starts.map(x=>({...x})),overflow,maxAudible})};
 });
}

export async function observation(page){
 return page.evaluate(()=>{
  const observer=window.__socialFeedObserver?.snapshot();
  const media=['clip-player','clip-audio-player','programme-live-audio','programme-live-audio-alternate'].map(id=>{
   const e=document.getElementById(id);if(!e)return null;
   const row=e.closest('li[data-clip-id],li[data-parent-clip-id]');
   return {id,post:row?.dataset.clipId||row?.dataset.parentClipId||null,paused:e.paused,muted:e.muted,
    ended:e.ended,time:Number.isFinite(e.currentTime)?e.currentTime:null,readyState:e.readyState,
    frames:e.getVideoPlaybackQuality?.().totalVideoFrames??null,decodedAudioBytes:e.webkitAudioDecodedByteCount??null};
  }).filter(Boolean);
  return {observer,media,posts:[...document.querySelectorAll('li[data-entry-type="clip"]')].map(e=>({
   id:e.dataset.clipId,format:e.dataset.postFormat,text:(e.innerText||'').slice(0,2000),
   imageLoaded:!!e.querySelector('img')?.complete&&!!e.querySelector('img')?.naturalWidth,
   expanded:e.querySelector('[data-action="picture"]')?.getAttribute('aria-expanded')==='true'})),
   draft:document.querySelector('#chat-text')?.value??null,scrollY:window.scrollY};
 });
}

// Native calls are observed even when the browser rejects them. Require exactly
// one call for each trusted Play/Resume; retries need their own explicit proof.
export function assertPlayAttribution(before,after,post,player){
 assert(before.observer&&!before.observer.overflow&&after.observer&&!after.observer.overflow,'viewer observer missing or overflow');
 const calls=after.observer.calls.slice(before.observer.calls.length);
 assert.equal(calls.length,1,'explicit action must make exactly one native play attempt');
 assert.equal(calls[0].id,player,'native play targeted a different player');
 assert.equal(calls[0].post,post,'native play targeted a different post');
 return calls[0];
}
export async function assertNoPlaySinceNavigation(page){
 const state=await observation(page);assert(state.observer&&!state.observer.overflow,'viewer observer missing or overflow');
 assert.equal(state.observer.calls.length,0,'load or restore attempted native playback');return state;
}

export async function passiveCheckpoint(page, label, action, settleMs=1200){
 const before=await observation(page);assert(before.observer&&!before.observer.overflow,'viewer observer missing or overflow');
 await action();await page.waitForTimeout(settleMs);
 const after=await observation(page);assert(after.observer&&!after.observer.overflow,'viewer observer missing or overflow');
 assert.equal(after.observer.calls.length,before.observer.calls.length,`${label}: unsolicited play attempt`);
 assert(after.observer.maxAudible<=1&&after.media.filter(x=>!x.paused&&!x.muted&&!x.ended).length<=1,`${label}: multiple audible players`);
 return {label,before,after};
}

// The exact post ID comes from a real publisher receipt, never a fabricated DOM card.
export async function requirePost(page, id, format, caption, timeout=45000){
 assert(typeof id==='string'&&id.length>0&&typeof caption==='string'&&caption.length>0);
 await page.waitForFunction(({id,format,caption})=>{
  const rows=[...document.querySelectorAll('li[data-entry-type="clip"]')].filter(e=>e.dataset.clipId===id);
  return rows.length===1&&rows[0].dataset.postFormat===format&&(rows[0].innerText||'').includes(caption);
 },{id,format,caption},{timeout,polling:200});
 const result=await observation(page);
 assert.equal(result.posts.filter(x=>x.id===id).length,1,'representations must share one parent post');
 return result.posts.find(x=>x.id===id);
}

export async function playPost(page,id,kind,timeout=45000){
 assert(['video','audio'].includes(kind));
 // Locate by data attribute comparison to avoid interpolating a receipt into CSS.
 const matching=page.locator('li[data-entry-type="clip"]').filter({has:page.locator(`[data-action="${kind==='video'?'play':'listen'}"]`)});
 const count=await matching.count();let target;
 for(let i=0;i<count;i++)if(await matching.nth(i).getAttribute('data-clip-id')===id){assert(!target,'duplicate parent post');target=matching.nth(i)}
 assert(target,'post not found');
 const before=await observation(page),button=target.locator(`[data-action="${kind==='video'?'play':'listen'}"]`);
 await button.click();
 await page.waitForFunction(({id,kind})=>{
  const e=document.getElementById(kind==='video'?'clip-player':'clip-audio-player');
  return !!e&&!e.paused&&!e.ended&&e.closest('li[data-clip-id]')?.dataset.clipId===id&&e.currentTime>0;
 },{id,kind},{timeout,polling:200});
 const first=await observation(page);
 await page.waitForFunction(({kind,t})=>{const e=document.getElementById(kind==='video'?'clip-player':'clip-audio-player');return !!e&&!e.paused&&e.currentTime>t+.4},
  {kind,t:first.media.find(x=>x.id===(kind==='video'?'clip-player':'clip-audio-player')).time},{timeout:12000,polling:200});
 const after=await observation(page),click=after.observer.clicks.slice(before.observer.clicks.length).find(x=>x.post===id&&x.action===(kind==='video'?'play':'listen'));
 assert(click,'trusted click must identify the requested post');
 const nativeCall=assertPlayAttribution(before,after,id,kind==='video'?'clip-player':'clip-audio-player');
 const active=after.media.find(x=>x.id===(kind==='video'?'clip-player':'clip-audio-player'));
 assert(active.readyState>=2,'native media must have current decoded data');
 if(kind==='video')assert(active.frames>0,'native video frames required');
 assert(after.observer.maxAudible<=1&&after.media.filter(x=>!x.paused&&!x.muted&&!x.ended).length<=1,'multiple audible players');
 return {click,nativeCall,active,before,after};
}

export async function openImage(page,id){
 const rows=page.locator('li[data-entry-type="clip"]');let target;
 for(let i=0;i<await rows.count();i++)if(await rows.nth(i).getAttribute('data-clip-id')===id){assert(!target,'duplicate parent post');target=rows.nth(i)}
 assert(target,'image parent not found');
 const before=await observation(page),post=before.posts.find(x=>x.id===id);
 assert(post?.format==='image'&&post.imageLoaded,'image must actually be loaded');
 await target.locator('[data-action="picture"]').click();
 const after=await observation(page),opened=after.posts.find(x=>x.id===id);
 assert(opened?.expanded&&opened.imageLoaded,'trusted Open image must retain and enlarge the loaded image');
 assert.equal(after.observer.calls.length,before.observer.calls.length,'opening an image must not attempt playback');
 assert(after.observer.clicks.slice(before.observer.clicks.length).some(x=>x.post===id&&x.action==='picture'),'trusted image click must identify the post');
 return {before,after};
}

// Chromium's decoded-byte counter is optional; absence is explicitly unqualified.
export function decodedAudioEvidence(first,last,id){
 const a=first.media.find(x=>x.id===id),b=last.media.find(x=>x.id===id);
 assert(a&&b,'selected media absent');
 if(a.decodedAudioBytes===null||b.decodedAudioBytes===null)return {qualified:false,reason:'native decoded-audio counter unavailable'};
 assert(b.decodedAudioBytes>a.decodedAudioBytes,'native decoded audio bytes must advance');
 return {qualified:true,decodedAudioBytesBefore:a.decodedAudioBytes,decodedAudioBytesAfter:b.decodedAudioBytes};
}

/** Match actual peer requests to the signed whole AAC object or every fragment. */
export async function audioPeerDelivery(viewer, parent, audio) {
 const wire = await viewer.evaluate(() => ({
  cards: window.__socialWire.cards.filter(card => card.type === 'clip-audio-fragment-card'),
  requests: window.__socialWire.requests, overflow: window.__socialWire.overflow,
 }));
 assert(!wire.overflow, 'incomplete peer observation');
 const opened = hash => wire.requests.some(r => r.op === 'OPEN' && r.hash === hash);
 const fragment = wire.cards.find(c => c.clipId === parent.clipId && c.audioSignature === audio.signature);
 const fragmentHashes = fragment ? await viewer.evaluate(
  ({fragment, audio, parent}) => window.__socialFragmentProof(fragment, audio, parent),
  {fragment, audio, parent},
 ) : [];
 const wholeOpen = opened(audio.audioDescriptor.infoHash);
 const fragmentManifestOpen = !!fragment && opened(fragment.manifest.infoHash);
 const audioPartsOpened = fragmentHashes.map(opened);
 assert(wholeOpen || (fragmentManifestOpen && fragmentHashes.length && audioPartsOpened.every(Boolean)),
  'the whole audio object or its signed manifest and every fragment must be opened on the peer channel');
 return {wholeOpen, fragmentManifestOpen, fragmentHashes, audioPartsOpened};
}

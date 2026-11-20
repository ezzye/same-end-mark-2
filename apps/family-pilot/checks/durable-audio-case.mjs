// Prepared local generated-media case. Real UI joins/plays/opts out; the
// read-only IndexedDB snapshot and fixture publication are test evidence seams.
import assert from 'node:assert/strict';
import {audioPeerDelivery,assertNoPlaySinceNavigation,decodedAudioEvidence,observation,passiveCheckpoint,playPost,requirePost} from './social-feed-journey-observer.mjs';
import {assertNoAudioStarts,assertResumePosition} from './saved-audio-outage-case.mjs';

const AUDIO_PLAYER='clip-audio-player';
const recordedAudio=state=>state.media.find(media=>media.id===AUDIO_PLAYER);

export async function prepareDurableAudioJoin(page,invite,wait){
 // Config can arrive after load. Keep navigation and preferences on the same
 // visible path as a viewer pasting a link into the homepage.
 await wait(page,()=>document.querySelector('#join')?.disabled===false);
 const video=page.locator('#join-video-auto');
 if(await video.isChecked()){
  const summary=page.locator('.home-invitation details').filter({has:video}).locator(':scope > summary');
  if(!(await video.isVisible()))await summary.click();
  await video.uncheck();
 }
 await page.locator('#invite-input').fill(invite);
}

async function committedViewing(page,parent){
 return page.evaluate(async ({roomId,sourceKey})=>{
  const request=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
  const db=await request(indexedDB.open('same-end-social-feed-v1'));
  try{
   const {viewing}=await request(db.transaction('state','readonly').objectStore('state').get(JSON.stringify([roomId,sourceKey])))??{};
   return viewing?{muted:viewing.muted,positions:viewing.positions}:null;
  }finally{db.close()}
 },{roomId:parent.roomId,sourceKey:parent.sourceKey});
}

async function assertSilentNavigation(page){
 const state=await assertNoPlaySinceNavigation(page);
 assert.equal(state.observer.starts.length,0,'native playback started before explicit Play');
 assert(state.media.every(media=>media.paused),'restored media must remain paused');
 const webAudio=await page.evaluate(()=>({...window.__savedAudioStarts}));
 assertNoAudioStarts(webAudio);
 return {player:recordedAudio(state),nativePlayCalls:state.observer.calls.length,nativeStarts:state.observer.starts.length,webAudio};
}

export function assertMutedAudioResume(played,post,savedPosition){
 assert.equal(played.before.observer.calls.length,0,'restore attempted native playback before this click');
 assert.equal(played.before.observer.starts.length,0,'restore started native playback before this click');
 const starts=played.after.observer.starts;
 assert.equal(starts.length,1,'explicit Play must start exactly one native player');
 const first=starts[0];
 assert.equal(first.trusted,true,'a native playing event is required');
 assert.equal(first.id,AUDIO_PLAYER);
 assert.equal(first.post,post,'native playback must start on the saved post');
 assert.equal(first.muted,true,'native audio must be muted from the first playing event');
 const active=played.active;
 assert.equal(active.post,post,'the saved post must remain selected');
 assert.equal(active.paused,false,'mute must be verified during active playback');
 assert.equal(active.muted,true,'active native audio must retain room mute');
 assertResumePosition(savedPosition,first.position,active.time);
 return first;
}

export function installDurableAudioReadFailure(){
 // Only this reopened fixture tab. The app's savedAudio() validates and can
 // discard invalid rows in a read-write transaction. Leave our independent
 // readonly inspection, quota checks on writes, and the original bytes alone.
 const getAllKeys=IDBObjectStore.prototype.getAllKeys;
 const fault=window.__durableAudioReads={blocked:0,afterRetry:0,released:false};
 IDBObjectStore.prototype.getAllKeys=function(...args){
  const tx=this.transaction;
  if(args[0] instanceof IDBKeyRange&&this.name==='audio'&&tx.db.name==='same-end-social-feed-v1'&&tx.mode==='readwrite'&&tx.objectStoreNames.length===2&&tx.objectStoreNames.contains('state')){
   if(!fault.released){fault.blocked++;throw new DOMException('Synthetic temporary saved audio read error','UnknownError')}
   fault.afterRetry++;
  }
  return Reflect.apply(getAllKeys,this,args);
 };
 document.addEventListener('click',event=>{
  if(event.isTrusted&&event.target instanceof Element&&event.target.closest('#clip-storage-retry'))fault.released=true;
 },true);
}

export function assertSavedAudio(snapshot,parent,audio,sha256){
 assert.equal(snapshot.length,1,'exactly one committed audio row for this room and source');
 const row=snapshot[0];assert.equal(row.id,parent.clipId);assert.equal(row.sourceKey,parent.sourceKey);assert.equal(row.parentSignature,parent.signature);assert.equal(row.audioSignature,audio.signature);assert.equal(row.sha256,sha256);assert.equal(row.bytes,audio.audioDescriptor.lengthBytes);assert.equal(row.until,parent.expiresAtMs);assert(row.until>Date.now(),'signed parent must not be expired');
}
export async function committedAudio(page, parent, ownerKey=parent.sourceKey) {
 return page.evaluate(async ({parent, ownerKey}) => {
  const req = request => new Promise((resolve, reject) => {
   request.onsuccess = () => resolve(request.result);
   request.onerror = () => reject(request.error);
  });
  if (!(await indexedDB.databases()).some(db => db.name === 'same-end-social-feed-v1')) return [];
  const db = await req(indexedDB.open('same-end-social-feed-v1'));
  try {
   if (!db.objectStoreNames.contains('audio')) return [];
   const ns = JSON.stringify([parent.roomId, ownerKey]);
   const range = IDBKeyRange.bound([ns, parent.clipId], [ns, parent.clipId + '\u0000'], false, true);
   const tx = db.transaction('audio','readonly');
   const finished = new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = tx.onerror = () => reject(tx.error);
   });
   const [rows] = await Promise.all([req(tx.objectStore('audio').getAll(range)), finished]);
   return Promise.all(rows.map(async row => ({
    id:row.id, sourceKey:row.sourceKey, parentSignature:row.parent?.signature, audioSignature:row.audio?.signature,
    until:row.until, bytes:row.bytes?.length, sha256:[...new Uint8Array(await crypto.subtle.digest('SHA-256',row.bytes))]
     .map(byte => byte.toString(16).padStart(2,'0')).join(''),
   })));
  } finally { db.close() }
 }, {parent, ownerKey});
}
// Traverse the same disclosure controls available to a person, including the
// responsive Room rail. Only click closed sections; never toggle an open one.
export async function openStorageControls(page,step){
 const sections=[['opt-out-open-room','#room-controls'],['opt-out-open-connection','#viewing-options >> xpath=..'],['opt-out-open-viewing','#viewing-options'],['opt-out-open-storage','#clip-storage']];
 for(const [name,selector] of sections){step(name);const section=page.locator(selector);if(await section.getAttribute('open')===null)await section.locator(':scope > summary').click();assert.notEqual(await section.getAttribute('open'),null,`${name} did not open`)}
}
export async function runDurableAudioCase(ctx){
 const {host,hostContext,viewerContext,invite,base,inputObjects,audioBytes,actualPost,asset,wait,hash,inspectPlayingBlob,pause,observePage,result,retryOnReadFailure}=ctx;
 let viewer=ctx.viewer;
 const step=name=>{result.evidence.durableAudioStage=name;(result.evidence.durableAudioStages??=[]).push(name)};
 const evidence=result.evidence.durableAudio={scope:'One generated signed AAC post, ordinary playback, mute and storage controls, sole sharer and viewer close',expiry:'Signed expiry verified future'};
 const caption='Generated durable audio: a saved 440 Hz tone.',sha256=hash(audioBytes);
 const poll=async(read,predicate,label)=>{
  const until=Date.now()+30000;
  while(Date.now()<until){const value=await read();if(predicate(value))return value;await viewer.waitForTimeout(150)}
  throw Error(`Timed out waiting for ${label}`);
 };
 const openHome=async(failSavedAudioRead=false)=>{
  await viewer.close();
  assert(viewer.isClosed(),'the original viewer page must actually close');
  viewer=await viewerContext.newPage();observePage(viewer);ctx.setViewer(viewer);
  if(failSavedAudioRead)await viewer.addInitScript(installDurableAudioReadFailure);
  await viewer.goto(base,{waitUntil:'load'});
  await assertSilentNavigation(viewer);
 };
 const joinAlone=async()=>{
  await prepareDurableAudioJoin(viewer,invite,wait);
  await viewer.locator('#join').click();
  await wait(viewer,()=>window.sameEndPilotTest?.storyState()?.roomConnected===true&&window.sameEndPilotTest?.snapshot()?.peers===0,undefined,45000);
 };
 step('automatic-peer-copy');
 const parent=await actualPost(host,viewer,inputObjects,caption),audio=await asset(host,viewer,parent,'audio',audioBytes);
 const inspect=()=>committedAudio(viewer,parent);
 const ready=()=>wait(viewer,id=>!!window.sameEndPilotTest?.fixtureAudioReady(id),parent.clipId,45000);
 await requirePost(viewer,parent.clipId,'audio',caption);
 await ready();
 const receipt=await viewer.evaluate(id=>window.sameEndPilotTest.fixtureAudioReady(id),parent.clipId);
 assert.deepEqual(receipt,{id:parent.clipId,sha256,bytes:audioBytes.length});
 const committed=await poll(inspect,x=>x.length===1,'committed audio');
 assertSavedAudio(committed,parent,audio,sha256);
 const passive=await viewer.evaluate(id=>window.sameEndPilotTest.durableAudioSnapshot(id),parent.clipId);
 assert(passive&&passive.id===parent.clipId&&passive.sha256===sha256&&passive.bytes===audioBytes.length&&passive.expiresAtMs===parent.expiresAtMs,'passive store receipt must match the committed signed binding');
 await assertSilentNavigation(viewer);
 Object.assign(evidence,{receipt,passive,committed});
 result.checks.audioPersistedFromPeer=true;

 step('play-mute-and-pause-before-close');
 const initial=await playPost(viewer,parent.clipId,'audio');
 evidence.peerDelivery=await audioPeerDelivery(viewer,parent,audio);
 const initialDecode=decodedAudioEvidence(initial.before,initial.after,AUDIO_PLAYER);
 assert(initialDecode.qualified,'native AAC must decode before close');
 assert.equal(initial.active.muted,false,'initial active audio must be unmuted');
 const sound=viewer.locator('#audio-sound');
 assert.equal(await sound.getAttribute('aria-pressed'),'true','room sound must initially be enabled');
 const mute=await passiveCheckpoint(viewer,'mute the playing post',()=>sound.click(),200);
 assert(mute.after.observer.clicks.slice(mute.before.observer.clicks.length).some(click=>click.id==='audio-sound'&&click.post===parent.clipId),'mute must use the trusted selected-post control');
 assert.equal(await sound.getAttribute('aria-pressed'),'false');
 const mutedAudio=recordedAudio(mute.after);
 assert(mutedAudio?.post===parent.clipId&&mutedAudio.muted&&!mutedAudio.paused,'trusted mute must quiet the active audio without pausing');
 await wait(viewer,()=>document.querySelector('#clip-audio-player')?.currentTime>=2.5,undefined,10000);
 const paused=recordedAudio((await pause(viewer,'audio')).second);
 assert(paused?.post===parent.clipId&&paused.paused&&paused.time>=2.5&&paused.muted,'same audio must pause with a nonzero position and room mute');
 const matchesBookmark=p=>p.kind==='audio'&&p.post===parent.clipId&&p.asset===sha256&&p.expires===audio.expiresAtMs&&Math.abs(p.seconds-paused.time)<.15;
 const saved=await poll(()=>committedViewing(viewer,parent),s=>s?.muted===true&&s.positions?.some(matchesBookmark),'committed audio bookmark and room mute');
 evidence.beforeClose={initialDecode,paused,bookmark:saved.positions.find(matchesBookmark),roomMuted:saved.muted};
 result.checks.roomMuteAndAudioPositionPersisted=true;

 step('sole-sharer-departure-and-reload');
 await hostContext.close();assert(host.isClosed(),'sole sharer context must actually close');
 await wait(viewer,()=>window.sameEndPilotTest?.snapshot()?.peers===0,undefined,30000);
 await openHome(retryOnReadFailure);
 assert.equal(await viewer.locator('li[data-entry-type="clip"]').count(),0,'private saved posts cannot appear before rejoin');
 await joinAlone();
 if(retryOnReadFailure){
  step('saved-audio-read-failure');
  await wait(viewer,()=>window.__durableAudioReads.blocked>0,undefined,15000);
  await openStorageControls(viewer,step);
  const retry=viewer.locator('#clip-storage-retry');
  await retry.waitFor({state:'visible',timeout:15000});
  const status=await viewer.locator('#clip-storage-status').innerText();
  assert.equal(await viewer.evaluate(id=>!!window.sameEndPilotTest?.fixtureAudioReady(id),parent.clipId),false,'saved audio cannot hydrate while its reads fail');
  assertSavedAudio(await inspect(),parent,audio,sha256);
  const before=await viewer.evaluate(()=>({...window.__durableAudioReads}));
  assert(before.blocked>0&&!before.released&&before.afterRetry===0,'the failure must remain active until Retry');
  await assertSilentNavigation(viewer);
  step('retry-saved-audio-read');
  evidence.readRetry={status,before};
  const retryStarted=Date.now();
  await retry.click();
  await wait(viewer,()=>window.__durableAudioReads.released&&window.__durableAudioReads.afterRetry>0,undefined,15000);
  await ready();
  await wait(viewer,()=>!/could not read its saved audio|saved audio could not be read/i.test(document.querySelector('#clip-storage-status').textContent),undefined,15000);
  const after=await viewer.evaluate(()=>({...window.__durableAudioReads,peers:window.sameEndPilotTest.snapshot().peers}));
  assert.equal(after.peers,0,'storage retry must recover without a sharer');
  assert.match(status,/could not read its saved audio|saved audio could not be read/i,'storage status must identify the saved audio read failure');
  assert.doesNotMatch(status,/remains available from participants/i,'an empty room cannot promise another copy');
  evidence.readRetry={status,before,after,retryMs:Date.now()-retryStarted};
  result.checks.savedAudioReadRetryWithoutSharer=true;
 }
 await requirePost(viewer,parent.clipId,'audio',caption,60000);
 await ready();
 assertSavedAudio(await inspect(),parent,audio,sha256);
 await wait(viewer,()=>document.querySelector('#stream-sound')?.getAttribute('aria-pressed')==='false',undefined,15000);
 const restored=evidence.restoredBeforePlay=await assertSilentNavigation(viewer);
 assert(restored.player?.paused,'saved audio must remain paused before deliberate Play');
 if(restored.player.readyState>0){
  assert.equal(restored.player.post,parent.clipId,'the prepared player must belong to the saved post');
  assert(Math.abs(restored.player.time-evidence.beforeClose.bookmark.seconds)<.4,'prepared audio must be at the bookmark');
 }
 result.checks.sameRoomRestoreWithNoSharer=true;

 step('explicit-play-at-saved-position');
 const played=await playPost(viewer,parent.clipId,'audio');
 const first=assertMutedAudioResume(played,parent.clipId,evidence.beforeClose.bookmark.seconds);
 const blob=await inspectPlayingBlob(viewer,'audio');
 assert.equal(blob.sha256,sha256);assert.equal(blob.bytes,audioBytes.length);
 assert.equal(blob.audioCount,1);assert.equal(blob.videoCount,0);assert.match(blob.audioCodec,/^mp4a\.40\.2/);
 const decode=decodedAudioEvidence(played.before,played.after,AUDIO_PLAYER);assert(decode.qualified);
 Object.assign(evidence,{blob,decode,resume:{first,active:played.active}});
 result.checks.restoredAudioExplicitNativePlay=true;

 await openStorageControls(viewer,step);
 step('opt-out-toggle');
 const box=viewer.locator('#clip-storage-opt-in');
 assert(await box.isVisible(),'temporary copies toggle must be visible');
 assert(await box.isChecked(),'temporary copies must be enabled for deletion test');
 await box.uncheck();
 step('opt-out-disk-deletion');
 await poll(inspect,x=>x.length===0,'saved audio removal');
 step('opt-out-memory-cleared');
 await wait(viewer,id=>!window.sameEndPilotTest?.fixtureAudioReady(id),parent.clipId,30000);
 assert(recordedAudio(await observation(viewer))?.paused,'opt-out stops selected audio');
 step('opt-out-reload-and-rejoin');
 await openHome();
 await joinAlone();
 await openStorageControls(viewer,step);
 step('opt-out-verify-no-restore');
 assert.equal(await viewer.locator('#clip-storage-opt-in').isChecked(),false,'temporary browser copies must remain disabled after reopen');
 assert.equal((await inspect()).length,0);
 assert.equal(await viewer.evaluate(id=>!!window.sameEndPilotTest?.fixtureAudioReady(id),parent.clipId),false);
 await assertSilentNavigation(viewer);
 result.checks.optOutDeletesAndDoesNotRestore=true;
 return viewer;
}

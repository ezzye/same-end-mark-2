// Actual-app P2P recovery from a returning image-only holder. Generated signed
// fixtures replace capture; storage, joins, grants, rendering and bytes are real.
import assert from 'node:assert/strict';
import {assertNoPlaySinceNavigation,observation,requirePost} from './social-feed-journey-observer.mjs';
import {pieceEvidence} from './holder-receipt.mjs';
const imageId=card=>card.version==='semk2-clip-still/2'?`extra:${card.clipId}:${card.atMs}:${card.imageDescriptor.sha256}`:card.clipId;
export async function runReturnedImagesCase(ctx){
 const {host,hostContext,holderContext,makePublisher,makeNewcomer,invite,base,inputObjects,imageBytes,extraImageBytes,actualPost,asset,wait,hash,observePage,result,screenshot}=ctx;let holder=ctx.holder;
 const stage=name=>{result.evidence.returnedImagesStage=name;(result.evidence.returnedImagesStages??=[]).push(name)};
 const join=async page=>{await page.goto(base,{waitUntil:'load'});await assertNoPlaySinceNavigation(page);await wait(page,()=>!document.querySelector('#join')?.disabled);await page.evaluate(()=>{document.querySelector('#join-video-auto').checked=false});await page.fill('#invite-input',invite);await page.click('#join');await wait(page,()=>window.sameEndPilotTest?.storyState()?.roomConnected===true,undefined,45000)};
 const loaded=async(page,card)=>{await wait(page,({parent,id})=>window.sameEndPilotTest?.fixtureImageReady(parent)?.variants.some(x=>x.id===id),{parent:card.clipId,id:imageId(card)},45000);return page.evaluate(({parent,id})=>window.sameEndPilotTest.fixtureImageReady(parent).variants.find(x=>x.id===id),{parent:card.clipId,id:imageId(card)})};
 const ownerKey=new URLSearchParams(new URL(invite).hash.slice(1)).get('source');assert(ownerKey);
 const disk=async(page,parent)=>page.evaluate(async({parent,ownerKey})=>{
  const request=r=>new Promise((yes,no)=>{r.onsuccess=()=>yes(r.result);r.onerror=()=>no(r.error)});const db=await request(indexedDB.open('same-end-social-feed-v1'));
  try{const tx=db.transaction('audio','readonly'),done=new Promise((yes,no)=>{tx.oncomplete=yes;tx.onerror=tx.onabort=()=>no(tx.error)}),rows=await request(tx.objectStore('audio').getAll());await done;return Promise.all(rows.filter(x=>x.ns===JSON.stringify([parent.roomId,ownerKey])&&x.parent?.clipId===parent.clipId&&x.id.startsWith('still:')).map(async x=>({id:x.id,source:x.source??null,parentSignature:x.parent.signature,card:x.card,bytes:x.bytes.length,sha256:[...new Uint8Array(await crypto.subtle.digest('SHA-256',x.bytes))].map(v=>v.toString(16).padStart(2,'0')).join('')})))}finally{db.close()}
 },{parent,ownerKey});
 stage('authorise-second-sharer');const pc=await makePublisher(),publisher=pc.p;await join(publisher);
 for(const page of [publisher,host]){const rail=page.locator('#room-controls');if(await rail.getAttribute('open')===null)await rail.locator(':scope > summary').click()}
 await publisher.locator('#publisher-request').click();const approve=host.locator('#publisher-requests button[data-publisher-approve]');await approve.waitFor({state:'visible',timeout:30000});assert.equal(await approve.count(),1);await approve.click();await publisher.locator('#publisher-start').waitFor({state:'visible',timeout:30000});result.checks.sourcePublisherAuthorised=true;
 const posts=[];
 for(const [page,kind] of [[host,'owner'],[publisher,'additional']]){
  const bytesFor=bytes=>kind==='additional'?Buffer.from([255,216,255,254,0,3,7,...bytes.subarray(2)]):bytes;const primaryBytes=bytesFor(imageBytes),secondaryBytes=bytesFor(extraImageBytes);
  stage(`${kind}-publication`);const caption=`Generated ${kind} picture pair: coloured test patterns.`,parent=await actualPost(page,holder,inputObjects,caption),primary=await asset(page,holder,parent,'image',primaryBytes),extra=await asset(page,holder,parent,'image',secondaryBytes,30000,true);
  await loaded(holder,primary);await loaded(holder,extra);await requirePost(holder,parent.clipId,'image',caption);
  let saved=[];for(let i=0;i<150;i++){saved=await disk(holder,parent);if(saved.length===2)break;await new Promise(r=>setTimeout(r,200))}assert.equal(saved.length,2);
  for(const [card,bytes] of [[primary,primaryBytes],[extra,secondaryBytes]]){const row=saved.find(x=>x.id===`still:${imageId(card)}`);assert(row);assert.equal(row.parentSignature,parent.signature);assert.deepEqual(row.card,card);assert.equal(row.sha256,hash(bytes));assert.equal(row.bytes,bytes.length)}
  if(kind==='additional')assert(saved.every(x=>x.source?.sourceKey===parent.sourceKey&&Number.isInteger(x.source.generation)));else assert(saved.every(x=>x.source===null));
  posts.push({kind,parent,primary,extra,caption,saved});await assertNoPlaySinceNavigation(holder);
 }
 assert.equal(new Set(posts.flatMap(p=>[p.primary.imageDescriptor.sha256,p.extra.imageDescriptor.sha256])).size,4,'four independent image objects required');result.checks.holderCommittedFourImages=true;
 stage('all-originals-offline');await pc.c.close();await hostContext.close();await wait(holder,()=>window.sameEndPilotTest?.snapshot()?.peers===0,undefined,30000);await holder.close();
 const nc=await makeNewcomer(),newcomer=nc.p;await join(newcomer);await wait(newcomer,()=>window.sameEndPilotTest?.snapshot()?.peers===0,undefined,30000);await newcomer.fill('#chat-text','Draft kept while saved pictures return');await newcomer.waitForTimeout(1200);for(const post of posts)assert.equal(await newcomer.evaluate(id=>!!window.sameEndPilotTest?.fixtureImageReady(id),post.parent.clipId),false);result.checks.allCopiesOffline=true;
 stage('holder-reopens');holder=await holderContext.newPage();observePage(holder);await join(holder);
 for(const post of posts){await loaded(holder,post.primary);await loaded(holder,post.extra);if(post.kind==='additional'){const snap=await holder.evaluate(id=>window.sameEndPilotTest.additionalClipStorage(id),post.parent.clipId);assert(snap.stillCommitted&&snap.hasImage&&!snap.hasVideo);result.evidence.additionalImageHolder=snap}await assertNoPlaySinceNavigation(holder)}result.checks.holderRestoredImages=true;
 stage('newcomer-receives');const receipts=[];
 for(const post of posts){for(const card of [post.primary,post.extra]){const ready=await loaded(newcomer,card);assert.equal(ready.sha256,card.imageDescriptor.sha256);receipts.push(ready)}await requirePost(newcomer,post.parent.clipId,'image',post.caption);await assertNoPlaySinceNavigation(newcomer)}
 const wires=await newcomer.evaluate(()=>({requests:window.__socialWire.requests,overflow:window.__socialWire.overflow}));assert(!wires.overflow);const pieces=pieceEvidence(await holder.evaluate(()=>window.__returnedAudioWire.snapshot()));
 for(const post of posts)for(const card of [post.primary,post.extra]){assert(wires.requests.some(x=>x.op==='OPEN'&&x.hash===card.imageDescriptor.infoHash));assert(pieces.some(x=>x.infoHash===card.imageDescriptor.infoHash),'sole returning holder sent exact image pieces')}
 result.checks.returnedHolderSentImages=true;
 stage('open-rendered-image');const post=posts[1],row=newcomer.locator(`li[data-entry-type="clip"][data-clip-id="${post.parent.clipId}"]`);await row.locator('[data-action="picture"]').click();assert.equal(await row.locator('[data-action="picture"]').getAttribute('aria-expanded'),'true','Open image expands the selected post');
 const visual=await row.locator('img').first().evaluate(async image=>({width:image.naturalWidth,height:image.naturalHeight,complete:image.complete,sha256:(await window.__observedPreviewBlobs.inspect(image.src)).sha256}));result.evidence.openedPicture=visual;assert.equal(visual.width,320,'rendered picture width');assert.equal(visual.height,180,'rendered picture height');assert(visual.complete,'picture decoded');assert([post.primary,post.extra].some(card=>card.imageDescriptor.sha256===visual.sha256),'visible poster is one of this post’s exact verified pictures');await screenshot(newcomer,'image',post.parent.clipId);
 assert.equal((await observation(newcomer)).draft,'Draft kept while saved pictures return');await assertNoPlaySinceNavigation(newcomer);result.checks.openImagePreservesDraftAndSilence=true;
 const before=await newcomer.evaluate(()=>window.__socialWire.envelopes.length);await newcomer.waitForTimeout(2500);const after=await newcomer.evaluate(()=>window.__socialWire.envelopes.length);assert(after-before<30,'saved-image introduction must settle rather than loop');result.checks.imageRecoverySettles=true;
 result.evidence.returnedImages={scope:'Generated signed pictures; one Mac, four separate browser contexts, actual RTC and IndexedDB. No tab capture, phone, WAN or editorial acceptance.',posts,receipts,visual,settledEnvelopeGrowth:after-before,holderPieces:pieces.filter(x=>posts.some(p=>[p.primary,p.extra].some(c=>c.imageDescriptor.infoHash===x.infoHash)))};
 return newcomer;
}

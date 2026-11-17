// Capture-free additional-publisher recovery. Publication uses the existing signed test
// fixture API; joins, storage, RTC transport and playback are the actual app.
import assert from 'node:assert/strict';
import {committedAudio,assertSavedAudio} from './durable-audio-case.mjs';
import {assertNoPlaySinceNavigation,decodedAudioEvidence,observation,playPost,requirePost} from './social-feed-journey-observer.mjs';
import {assertNoAudioStarts} from './saved-audio-outage-case.mjs';
import {pieceEvidence} from './holder-receipt.mjs';

export async function runSourceReturnedAudioCase(ctx){
 const {host,hostContext,holderContext,makePublisher,makeNewcomer,invite,base,inputObjects,audioBytes,actualPost,asset,wait,hash,inspectPlayingBlob,observePage,result}=ctx;
 let holder=ctx.holder;
 const stage=name=>{result.evidence.sourceReturnedAudioStage=name;(result.evidence.sourceReturnedAudioStages??=[]).push(name)};
 const caption='Generated durable audio: a saved 440 Hz tone.',digest=hash(audioBytes);
 const ownerKey=new URLSearchParams(new URL(invite).hash.slice(1)).get('source');assert(ownerKey,'room owner key required for the shared viewing store');
 const noPlay=async p=>{await assertNoPlaySinceNavigation(p);assertNoAudioStarts(await p.evaluate(()=>({...window.__savedAudioStarts})))};
 const join=async p=>{await p.goto(base,{waitUntil:'load'});await noPlay(p);await wait(p,()=>!document.querySelector('#join')?.disabled);await p.evaluate(()=>{document.querySelector('#join-video-auto').checked=false});await p.fill('#invite-input',invite);await p.click('#join');await wait(p,()=>window.sameEndPilotTest?.storyState()?.roomConnected===true,undefined,45000)};
 stage('authorize-publisher-join');
 const publisherContext=await makePublisher(),publisher=publisherContext.p;await join(publisher);
 stage('authorize-publisher-request');
 for(const page of [publisher,host]){const rail=page.locator('#room-controls');if(await rail.getAttribute('open')===null)await rail.locator(':scope > summary').click()}
 await publisher.locator('#publisher-request').click();
 stage('authorize-publisher-grant');
 const approve=host.locator('#publisher-requests button[data-publisher-approve]');await approve.waitFor({state:'visible',timeout:30000});assert.equal(await approve.count(),1);await approve.click();
 await publisher.locator('#publisher-start').waitFor({state:'visible',timeout:30000});result.checks.sourcePublisherAuthorised=true;
 stage('publisher-signed-publication');
 const parent=await actualPost(publisher,holder,inputObjects,caption),audio=await asset(publisher,holder,parent,'audio',audioBytes);
 stage('holder-peer-receipt');
 const wrapped=await holder.evaluate(id=>window.__socialWire.envelopes.filter(e=>e.payload?.clipId===id),parent.clipId);
 const sourceParent=wrapped.find(e=>e.type==='source-clip/1'&&e.payload.type==='clip-card');
 const sourceAudio=wrapped.find(e=>e.type==='source-asset/1'&&e.payload.type==='clip-audio-asset-card');
 assert(sourceParent&&sourceAudio,'additional publisher signed parent and audio must arrive wrapped over peer');
 assert.equal(sourceParent.source.sourceKey,parent.sourceKey);assert.deepEqual(sourceAudio.source,sourceParent.source);
 assert(sourceParent.source.member&&Number.isInteger(sourceParent.source.generation),'publisher identity and grant generation required');
 assert.equal(sourceParent.payload.signature,parent.signature);assert.equal(sourceAudio.payload.signature,audio.signature);
 await requirePost(holder,parent.clipId,'audio',caption);
 await wait(holder,id=>!!window.sameEndPilotTest?.fixtureAudioReady(id),parent.clipId,45000);
 const delivery=async page=>{
  const wire=await page.evaluate(()=>({requests:window.__socialWire.requests,cards:window.__socialWire.cards,overflow:window.__socialWire.overflow}));
  assert(!wire.overflow,'audio wire observation overflow');
  const opened=hash=>wire.requests.some(x=>x.op==='OPEN'&&x.hash===hash);
  const whole=opened(audio.audioDescriptor.infoHash);
  const fragment=wire.cards.find(c=>c.type==='clip-audio-fragment-card'&&c.clipId===parent.clipId);
  let parts=[];
  if(fragment)parts=await page.evaluate(async({fragment,audio,parent,bytes})=>{window.__socialAudioProofBlob=new Blob([Uint8Array.from(bytes)]);try{return await window.__socialFragmentProof(fragment,audio,parent)}finally{delete window.__socialAudioProofBlob}},{fragment,audio,parent,bytes:[...audioBytes]});
  const fragmentOpened=!!fragment&&opened(fragment.manifest.infoHash)&&parts.length>0&&parts.every(opened);
  assert(whole||fragmentOpened,'signed audio whole object or validated manifest and every fragment must be requested over peer');
  return {whole,fragmentOpened,manifest:fragmentOpened?fragment.manifest.infoHash:null,parts:fragmentOpened?parts:[]};
 };
 const received=await delivery(holder);
 let committed=[];const until=Date.now()+30000;while(Date.now()<until){committed=await committedAudio(holder,parent,ownerKey);if(committed.length)break;await new Promise(r=>setTimeout(r,150))}
 assertSavedAudio(committed,parent,audio,digest);const saved=await holder.evaluate(id=>window.sameEndPilotTest.durableAudioSnapshot(id),parent.clipId);assert.deepEqual(saved.source,sourceParent.source,'saved audio must bind authorised publisher identity and generation');await noPlay(holder);result.checks.holderCommittedAudio=true;
 stage('publisher-owner-and-holder-offline');await publisherContext.c.close();assert(publisher.isClosed());await hostContext.close();assert(host.isClosed());await wait(holder,()=>window.sameEndPilotTest?.snapshot()?.peers===0,undefined,30000);await holder.close();assert(holder.isClosed());
 const nc=await makeNewcomer(), newcomer=nc.p;await join(newcomer);await wait(newcomer,()=>window.sameEndPilotTest?.snapshot()?.peers===0,undefined,30000);await newcomer.fill('#chat-text','Draft kept while the audio holder returns');
 await newcomer.waitForTimeout(4000);await noPlay(newcomer);const absent=await observation(newcomer);assert(!await newcomer.evaluate(id=>!!window.sameEndPilotTest?.fixtureAudioReady(id),parent.clipId),'newcomer cannot have audio while all holders are offline');result.checks.allCopiesOffline=true;
 stage('holder-rejoins');holder=await holderContext.newPage();observePage(holder);await join(holder);
 // Separate the saved-copy restoration from its subsequent peer delivery.
 stage('holder-local-restored');await wait(holder,id=>!!window.sameEndPilotTest?.fixtureAudioReady(id),parent.clipId,30000);await noPlay(holder);const restored=await holder.evaluate(id=>window.sameEndPilotTest.additionalClipStorage(id),parent.clipId);assert(restored.audioCommitted&&restored.hasAudio&&!restored.hasVideo,'audio-only holder must have current commitment, audio and no original or small video');result.evidence.sourceHolderRestored=restored;result.checks.holderRestoredSavedAudio=true;
 stage('newcomer-card');await requirePost(newcomer,parent.clipId,'audio',caption,60000);
 stage('newcomer-audio');await wait(newcomer,id=>!!window.sameEndPilotTest?.fixtureAudioReady(id),parent.clipId,60000);await noPlay(newcomer);
 const incoming=await delivery(newcomer);
 const wire=await holder.evaluate(()=>window.__returnedAudioWire.snapshot());const pieces=pieceEvidence(wire);
 const hasPiece=infoHash=>pieces.some(p=>p.infoHash===infoHash);
 assert((incoming.whole&&hasPiece(audio.audioDescriptor.infoHash))||(incoming.fragmentOpened&&hasPiece(incoming.manifest)&&incoming.parts.every(hasPiece)),'returning holder must send pieces for the exact requested whole audio or signed fragment manifest and every fragment');
 const matchingPieces=pieces.filter(p=>[audio.audioDescriptor.infoHash,incoming.manifest,...incoming.parts].includes(p.infoHash));
 const ready=await observation(newcomer);assert.equal(ready.draft,'Draft kept while the audio holder returns');assert.equal(ready.posts.filter(p=>p.id===parent.clipId).length,1);result.checks.returnedHolderSentAudio=true;
 stage('trusted-play');const played=await playPost(newcomer,parent.clipId,'audio'),blob=await inspectPlayingBlob(newcomer,'audio');assert.equal(blob.sha256,digest);assert.equal(blob.bytes,audioBytes.length);assert.equal(blob.audioCount,1);assert.equal(blob.videoCount,0);assert.match(blob.audioCodec,/^mp4a\.40\.2/);const decode=decodedAudioEvidence(played.before,played.after,'clip-audio-player');assert(decode.qualified);assert.equal((await observation(newcomer)).draft,'Draft kept while the audio holder returns');result.checks.returnedAudioExplicitPlay=true;
 result.evidence.returnedAudio={scope:'UI-authorised additional publisher, generated signed fixtures, local coordinator, four contexts and real RTC; no capture, physical hearing or WAN' ,source:sourceParent.source,savedSource:saved.source,postId:parent.clipId,caption,sha256:digest,bytes:audioBytes.length,committed,absentPostVisible:absent.posts.some(p=>p.id===parent.clipId),holderReceipt:received,newcomerReceipt:incoming,holderPieces:matchingPieces,blob,decode};return newcomer;
}

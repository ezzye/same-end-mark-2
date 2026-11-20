import {validateClipRenditionCard,type ClipRenditionCard,type VideoLadderProfile} from './clip-rendition-contract';
import {createClipRoom,type DecodeRecoveryCriteria} from './clip-room';
import {createClipCaptionRoom,validateClipCaptionEntry,type ClipCaptionEntry,type ClipCaptionReading} from './clip-caption-room';
import {createExportPermissionRoom,type ExportBinding} from './export-permission-room';
import type {CommentaryResult} from './commentary-contract';
import type {ClipAudioProof} from './clip-caption-contract';
import {createClipStillRoom} from './clip-still-room';
import {createClipAudioAssets,type AudioRestoreUpdate} from './clip-audio-assets';
import {stillId,stillParentId,validateClipStillCard,type ClipStillCard} from './clip-still-contract';
import {validateClipCard,type ClipCard} from './clip-contract';
import {publisherPostCardDigest,publisherCaptionDigest,publisherRenditionDigest,publisherAudioDigest,publisherStillDigest,validateCommittedPublisherCard,type CommittedPublisherPost} from './publisher-post-card';
import type {MediaInput,PeerEngine} from './contracts';
import {CLIP_ROOM_CARD_LIMIT,CLIP_ROOM_RETAINED_BYTES} from './clip-policy';
import {createSourceClipBudget} from './source-clip-budget';
import {createSourceContextPool} from './source-context-pool';

type Source = {member:string;sourceKey:string;generation:number};
type Context = Source & {room:ReturnType<typeof createClipRoom>;stills:ReturnType<typeof createClipStillRoom>;audio:ReturnType<typeof createClipAudioAssets>;captions:ReturnType<typeof createClipCaptionRoom>;exports:ReturnType<typeof createExportPermissionRoom>;privateKey?:CryptoKey;local:boolean;active:boolean;bound:boolean;publishing?:Source};
type Admission = Source & {peerId:string;clipId:string;signature:string;expiresAtMs:number};
type Options = {
 selfId?:string;
 holderObserved?:(card:ClipCard,peer:string,via:'peer'|'tracker')=>void;
 roomId:string; ownerKey?:string; onStorageFailure?:()=>void; expiresAtMs:number; engine:PeerEngine; current:()=>boolean;
 peers:()=>string[]; send:(peer:string,raw:string)=>boolean; canForward:()=>boolean;
 // This callback must consult the current authenticated coordinator registry and
 // actual peer/session generation. It is never inferred from an envelope.
 mayPublish:(source:Source,peer:string,local:boolean)=>boolean;
 mayDisplayAccepted?:(source:Source)=>boolean;
 resolveExport?:(binding:ExportBinding)=>boolean; exportConsent?:(source:Source)=>boolean; publisherPeer?:(source:Source)=>string|undefined; keepObject?:(hash:string)=>boolean; otherAssets?:()=>{count:number;bytes:number}; changed:()=>void; added:(card:ClipCard,source:Source)=>void;
 restoreCandidate?:(family:'audio'|'still')=>void;
 retainAudio?:(parent:ClipCard,card:import('./clip-audio-asset-contract').ClipAudioAssetCard,bytes:Uint8Array,source:Source)=>void;
 retainStill?:(parent:ClipCard,card:ClipStillCard,bytes:Uint8Array,source:Source)=>void;
 committedStill?:(id:string,variant:'primary'|'extra')=>{entry:CommittedPublisherPost;stillSha256:string;now:number}|undefined;
 committedAudio?:(id:string)=>{entry:CommittedPublisherPost;audioSha256:string;now:number}|undefined;
 committedRendition?:(id:string,profile?:'tiny'|'small'|'medium')=>{entry:CommittedPublisherPost;renditionSha256:string;now:number}|undefined;
 committed?:(id:string)=>{entry:CommittedPublisherPost;now:number}|undefined; committedCaption?:(id:string)=>{entry:CommittedPublisherPost;captionSha256:string;now:number}|undefined;
};
const validSource=(s:Source)=>/^[a-f0-9]{64}$/.test(s.member)&&/^[A-Za-z0-9_-]{43}$/.test(s.sourceKey)&&Number.isSafeInteger(s.generation)&&s.generation>0;
const key=(s:Source)=>JSON.stringify([s.member,s.sourceKey]);
const sameGrant=(a:Source,b:Source)=>key(a)===key(b)&&a.generation===b.generation;
const types=new Set(['clip-card','clip-have','clip-fragments','clip-withdraw','clip-hello','clip-rendition-hello','clip-rendition-ack','clip-ladder-hello/2','clip-rendition-card','clip-rendition-have','clip-rendition-withdraw']);
const assetTypes=new Set(['clip-still-card','clip-still-hello','clip-still-want','clip-still-have','clip-still-v2-card','clip-still-v2-hello','clip-still-v2-want','clip-still-v2-have','clip-audio-asset-card','clip-audio-asset-hello','clip-audio-asset-have','clip-audio-asset-withdraw','clip-audio-fragment-card','clip-audio-fragment-have']);
const exportTypes=new Set(['export-permission-request','export-permission-grant','export-permission-revoke']);
const captionTypes=new Set(['ai-clip-caption','clip-audio-passages/1','clip-audio-transcript','clip-caption-hello','clip-caption-want']);
const isAssetCard=(type:string)=>type==='clip-still-card'||type==='clip-still-v2-card'||type==='clip-audio-asset-card';

/** Additional publisher contexts. Legacy owner clips remain in the existing room.
 * Admission is page-local metadata evidence, not proof of complete media or a
 * portable pre-revocation attestation. Disk restoration requires fresh source and audio admission. */
export function createSourceClipHub(initial:Options){
 let options=initial;
 const contexts=new Map<string,Context>(),admissions=new Map<string,Admission>(),portable=new Map<string,{signature:string;hash:string}>(),discoveries=new Map<string,string>();const portableCaptions=new Map<string,{signature:string;hash:string}>(),restoredCaptions=new Set<string>(),pendingCaptions=new Map<string,symbol>();let captionCursor=0;const pendingRetained=new Set<string>(),pendingHaves=new Map<string,Map<string,string>>();
 const storageCards=new Map<string,string[]>();
 const delayedRenditions=new Map<string,{peer:string;raw:string}>();
 const portableAudio=new Map<string,{hash:string;card:string}>(),pendingAudio=new Set<string>(),delayedAudio=new Map<string,{peer:string;raw:string;at:number}>();
 // Older tabs can replace a row without notifying this page. Recheck a
 // signed commitment mismatch after two minutes or immediately on our write.
 const staleSavedAudio=new Map<string,{commitment:string;retryAt:number}>();
 const audioCommitment=(proof:{entry:CommittedPublisherPost;audioSha256:string})=>JSON.stringify([proof.entry,proof.audioSha256]);
 const portableStills=new Map<string,{hash:string;card:string}>(),pendingStills=new Map<string,symbol>(),delayedStills=new Map<string,{peer:string;raw:string;at:number}>();
 const portableRenditions=new Map<string,{hash:string;envelope:string}>(),pendingRenditions=new Set<string>(),renditionStorageIndex=new Map<string,string>();
 let closed=false,epoch=0,captionReservations=0,refreshing:Promise<void>|undefined,refreshRequested=false,storageWanted=false,storageEpoch=0;const storagePending=new Map<Context,Promise<void>>(),storageRescan=new Set<Context>(),storageFailures=new Set<Context>(),storageIndex=new Map<string,string>();const assetReservations=new Map<symbol,number>();
 // Shared across source contexts and existing owner assets, not a per-source budget.
 const assetRoom=()=>{const other=options.otherAssets?.()??{count:0,bytes:0};const images=[...contexts.values()].flatMap(c=>c.stills.list()),audio=[...contexts.values()].flatMap(c=>c.audio.list());return {count:other.count+images.length+audio.length+assetReservations.size,bytes:other.bytes+images.reduce((n,x)=>n+x.imageDescriptor.lengthBytes,0)+audio.reduce((n,x)=>n+x.audioDescriptor.lengthBytes,0)+[...assetReservations.values()].reduce((n,x)=>n+x,0)}};
 const reserveAsset=(bytes:number)=>{const usage=assetRoom();if(usage.count>=64||usage.bytes+bytes>32*1024*1024)throw Error('Shared enrichment budget full');const token=Symbol();assetReservations.set(token,bytes);return ()=>assetReservations.delete(token)};
 const clipBudget=createSourceClipBudget(CLIP_ROOM_RETAINED_BYTES,()=>[...contexts.values()].reduce((n,c)=>n+c.room.used+c.room.reservedBytes,0));
 const releaseAfterDigests=(release:()=>void,engine:PeerEngine)=>{try{const pending=engine.whenDigestsSettled?.();if(pending){void pending.then(release,release);return}}catch{}release()};
 const current=()=>!closed&&options.current()&&Date.now()<options.expiresAtMs;
 const sourceOf=(c:Source):Source=>({member:c.member,sourceKey:c.sourceKey,generation:c.generation});
 const find=(id:string)=>[...contexts.values()].find(c=>c.room.list().some(card=>card.clipId===id));
 function assetContext(id:string){
  let owner:Context|undefined;
  for(const c of contexts.values())if(c.room.parentForAsset(id)){
   if(owner)return null;
   owner=c;
  }
  return owner;
 }
 function admittedAudioParent(c:Context,id:string) {
  const admission=admissions.get(id),parent=c.room.list().find(card=>card.clipId===id);
  return !closed&&Date.now()<options.expiresAtMs&&!!admission&&!!parent&&
    admission.expiresAtMs>Date.now()&&admission.signature===parent.signature&&sameGrant(admission,sourceOf(c));
 }
 // Preserve pending admissions until their storage scan adds the cards.
 function liveAdmissions(){
  for(const [id,admission] of admissions){
   if(admission.expiresAtMs>Date.now()&&(storagePending.size||find(id)))continue;
   admissions.delete(id);portable.delete(id);portableCaptions.delete(id);for(const [child,item] of portableRenditions)if(JSON.parse(item.envelope).parentClipId===id)portableRenditions.delete(child);portableAudio.delete(id);
   for(const image of portableStills.keys())if(stillParentId(image)===id)portableStills.delete(image);
  }
 }
 // A fresh grant permits retained sharing after departure. Revocation or a
 // later generation removes that permission.
 const grantCurrent=(source:Source)=>options.mayDisplayAccepted?.(source)!==false;
 function eligible(card:ClipCard,source:Source){
  const proof=options.committed?.(card.clipId),cached=portable.get(card.clipId),admission=admissions.get(card.clipId);
  return grantCurrent(source)&&!!proof&&!!cached&&!!admission&&sameGrant(admission,source)&&
   sameGrant(proof.entry,source)&&proof.entry.expiresAtMs===card.expiresAtMs&&
   proof.entry.cardSha256===cached.hash&&cached.signature===card.signature;
 }
 function renditionProof(card:ClipCard,source:Source,envelope:ClipRenditionCard,hash:string,parentHash=portable.get(card.clipId)?.hash){
  const parent=options.committed?.(card.clipId),proof=options.committedRendition?.(card.clipId,envelope.version==='semk2-clip-rendition/2'?envelope.profile.name:undefined);
  return grantCurrent(source)&&!!parent&&!!proof&&current()&&card.expiresAtMs>Date.now()&&
   proof.now<card.expiresAtMs&&sameGrant(proof.entry,source)&&
   JSON.stringify(proof.entry)===JSON.stringify(parent.entry)&&proof.entry.clipId===card.clipId&&
   proof.entry.cardSha256===parentHash&&proof.renditionSha256===hash&&envelope.parentClipId===card.clipId;
 }
 function eligibleRendition(card:ClipCard,source:Source,envelope:ClipRenditionCard){
  const saved=portableRenditions.get(envelope.child.clipId);
  return !!saved&&saved.envelope===JSON.stringify(envelope)&&eligible(card,source)&&renditionProof(card,source,envelope,saved.hash);
 }
 function audioProof(card:ClipCard,source:Source,audio:import('./clip-audio-asset-contract').ClipAudioAssetCard,hash:string){
  const parent=options.committed?.(card.clipId),proof=options.committedAudio?.(card.clipId);
  return current()&&grantCurrent(source)&&card.expiresAtMs>Date.now()&&!!parent&&!!proof&&proof.now<card.expiresAtMs&&
   sameGrant(proof.entry,source)&&JSON.stringify(proof.entry)===JSON.stringify(parent.entry)&&proof.entry.clipId===card.clipId&&
   proof.entry.expiresAtMs===card.expiresAtMs&&proof.entry.cardSha256===portable.get(card.clipId)?.hash&&
   proof.audioSha256===hash&&audio.clipId===card.clipId&&audio.manifestSha256===card.manifest.sha256&&audio.expiresAtMs===card.expiresAtMs;
 }
 function eligibleAudio(c:Context,id:string){
  const parent=c.room.card(id),a=admissions.get(id),audio=c.audio.get(id),cached=portableAudio.get(id);
  return !!parent&&!!a&&!!audio&&!!cached&&cached.card===JSON.stringify(audio)&&eligible(parent,a)&&audioProof(parent,a,audio,cached.hash);
 }
 function audioHashAllowed(c:Context,hash:string){
  return c.audio.objectAssociations(hash).some(({clipId,kind})=>{
   const admission=admissions.get(clipId);
   if(!admission||!admittedAudioParent(c,clipId)||!grantCurrent(admission))return false;
   // A portable commitment covers the whole signed audio card, not its
   // separate fragment manifest. Other independently authorised associations
   // for the same hash remain available.
   if(portableAudio.has(clipId))return kind==='whole'&&eligibleAudio(c,clipId);
   return true;
  });
 }
 function localFamily(c:Context,card:ClipCard,source:Source){
  if(c.room.has(card.clipId))return true;
  if(c.stills.list().some(image=>image.clipId===card.clipId&&c.stills.has(stillId(image))&&eligibleStill(c,image)))return true;
  if(c.audio.has(card.clipId)&&eligibleAudio(c,card.clipId))return true;
  return c.room.renditions(card.clipId).some(envelope=>c.room.has(envelope.child.clipId)&&eligibleRendition(card,source,envelope));
 }
 const stillVariant=(card:ClipStillCard)=>card.version==='semk2-clip-still/2'?'extra' as const:'primary' as const;
 function stillProof(parent:ClipCard,source:Source,card:ClipStillCard,hash:string){
  const committed=options.committed?.(parent.clipId),proof=options.committedStill?.(parent.clipId,stillVariant(card));
  return current()&&grantCurrent(source)&&card.expiresAtMs>Date.now()&&!!committed&&!!proof&&proof.now<card.expiresAtMs&&
   sameGrant(proof.entry,source)&&JSON.stringify(proof.entry)===JSON.stringify(committed.entry)&&
   proof.entry.cardSha256===portable.get(parent.clipId)?.hash&&proof.entry.expiresAtMs===parent.expiresAtMs&&
   proof.stillSha256===hash&&card.clipId===parent.clipId&&card.manifestSha256===parent.manifest.sha256;
 }
 function eligibleStill(c:Context,card:ClipStillCard){
  const parent=c.room.card(card.clipId),source=admissions.get(card.clipId),saved=portableStills.get(stillId(card));
  return !!parent&&!!source&&!!saved&&saved.card===JSON.stringify(card)&&eligible(parent,source)&&stillProof(parent,source,card,saved.hash);
 }
 function imageAllowed(c:Context,card:ClipStillCard){
  const admission=admissions.get(card.clipId);
  return current()&&!!admission&&admittedAudioParent(c,card.clipId)&&grantCurrent(admission)&&(!portableStills.has(stillId(card))||eligibleStill(c,card));
 }
 function stillHashAllowed(c:Context,hash:string){
  return c.stills.objectAssociations(hash).some(({id,clipId})=>{
   const admission=admissions.get(clipId),card=c.stills.list().find(x=>stillId(x)===id);
   return !!admission&&!!card&&admittedAudioParent(c,clipId)&&grantCurrent(admission)&&(!portableStills.has(id)||eligibleStill(c,card));
  });
 }
 function portableStillMessageAllowed(c:Context,payload:any){
  if(payload.type==='clip-still-card'||payload.type==='clip-still-v2-card')return !portableStills.has(stillId(payload));
  const ids=payload.type==='clip-still-have'?payload.clipIds:payload.type==='clip-still-v2-have'?payload.imageIds:[];
  return Array.isArray(ids)&&ids.every((id:string)=>!portableStills.has(id)||c.stills.list().some(card=>stillId(card)===id&&eligibleStill(c,card)));
 }
 function replayDelayedStills(){
  for(const [id,item] of [...delayedStills]){delayedStills.delete(id);if(Date.now()-item.at<15000&&options.peers().includes(item.peer))receive(item.peer,item.raw)}
 }
 // A child recovered through the index needs its exact commitment; original bytes do not.
 function roomHashAllowed(c:Context,hash:string){
  return c.room.representationAssociations(hash).some(({parent,representation})=>{
   const admission=admissions.get(parent.clipId);
   if(!admission||!grantCurrent(admission))return false;
   if(representation.clipId===parent.clipId||!portableRenditions.has(representation.clipId))return true;
   const envelope=c.room.renditions(parent.clipId).find(x=>x.child.clipId===representation.clipId);
   return !!envelope&&eligibleRendition(parent,admission,envelope);
  });
 }
 // A holder may introduce only the exact child committed by the publisher.
 function outboundRenditionSource(c:Context,peer:string,payload:ReturnType<Context['room']['rendition']>){
  if(!payload)return;
  const parent=c.room.list().find(card=>card.clipId===payload.parentClipId);
  const admission=admissions.get(payload.parentClipId);
  if(!parent||!admission||admission.signature!==parent.signature||
     !c.room.renditions(parent.clipId).some(x=>JSON.stringify(x)===JSON.stringify(payload)))return;
  const source=sourceOf(admission);
  if(c.local&&sameGrant(c,source)&&options.mayPublish(source,peer,true))return source;
  if((c.local||options.canForward())&&eligibleRendition(parent,source,payload)&&c.room.has(payload.child.clipId))return source;
 }
 async function refreshPortable(){liveAdmissions();for(const c of contexts.values())for(const card of c.room.list()){const admission=admissions.get(card.clipId),proof=options.committed?.(card.clipId);if(!admission||!proof||!sameGrant(admission,proof.entry)||proof.entry.expiresAtMs!==card.expiresAtMs)continue;try{const hash=await publisherPostCardDigest(card);if(current()&&options.committed?.(card.clipId)?.entry.cardSha256===hash&&admissions.get(card.clipId)===admission)portable.set(card.clipId,{signature:card.signature,hash})}catch{}}}
 const eligibleCaption=(entry:ClipCaptionEntry,source:Source)=>{const card=find(entry.clipId)?.room.list().find(x=>x.clipId===entry.clipId),proof=options.committedCaption?.(entry.clipId),cached=portableCaptions.get(entry.clipId);return !!card&&eligible(card,source)&&!!proof&&sameGrant(proof.entry,source)&&proof.entry.cardSha256===portable.get(entry.clipId)?.hash&&!!cached&&cached.hash===proof.captionSha256&&cached.signature===entry.signature};
 async function refreshPortableCaptions(){for(const c of contexts.values())for(const entry of c.captions.list()){const a=admissions.get(entry.clipId),proof=options.committedCaption?.(entry.clipId);if(!a||!proof||!sameGrant(a,proof.entry))continue;try{const hash=await publisherCaptionDigest(entry);if(current()&&options.committedCaption?.(entry.clipId)?.captionSha256===hash&&admissions.get(entry.clipId)===a)portableCaptions.set(entry.clipId,{signature:entry.signature,hash})}catch{}}}
 // A saved caption is merely a candidate. Re-admit the verified media parent first,
 // then independently check the current authenticated commitment and signature.
 const captionStoragePending = new Set<string>();
 let captionReconcile: Promise<void> | undefined;
 let captionRescan = false;
 async function reconcileStoredCaptionsOnce() {
  if (!storageWanted || !current()) return;
  const session = epoch, storageSession = storageEpoch;
  for (const c of contexts.values()) {
   for (const card of c.room.list()) {
    const id = card.clipId;
    const admission = admissions.get(id);
    const proof = options.committedCaption?.(id);
    if (!admission || !proof || !localFamily(c,card,admission) || !eligible(card, admission) ||
        !sameGrant(admission, proof.entry) || captionStoragePending.has(id)) continue;

    const existing = c.captions.list().find(entry => entry.clipId === id);
    const candidate = existing ?? c.room.storedCaption(id);
    if (!candidate) continue;
    try {
     if (new TextEncoder().encode(JSON.stringify(candidate)).length > 4096) continue;
    } catch { continue; }

    captionStoragePending.add(id);
    try {
     const entry = validateClipCaptionEntry(candidate, options.roomId, c.sourceKey, card);
     const hash = await publisherCaptionDigest(entry);
     const stillAuthorized = () => {
      const latest = options.committedCaption?.(id);
      return session === epoch && storageSession === storageEpoch && storageWanted && current() &&
       admissions.get(id) === admission && eligible(card, admission) && localFamily(c,card,admission) &&
       !!latest && hash === proof.captionSha256 && latest.captionSha256 === hash &&
       JSON.stringify(latest.entry) === JSON.stringify(proof.entry);
     };
     if (!stillAuthorized()) continue;

     if (!existing) {
      const total = [...contexts.values()].reduce((n, x) => n + x.captions.list().length, 0);
      if (total + captionReservations + pendingCaptions.size + captionStoragePending.size > 64) continue;
      restoredCaptions.add(id);
      c.captions.restore(entry);
      if (!c.captions.list().some(saved => saved.clipId === id && saved.signature === entry.signature)) {
       restoredCaptions.delete(id);
       continue;
      }
     }
     portableCaptions.set(id, {signature: entry.signature, hash});
     if (!existing) options.changed();
     if (JSON.stringify(c.room.storedCaption(id)) !== JSON.stringify(entry)) {
      await c.room.saveStoredCaption(id, entry, stillAuthorized);
     }
    } catch { /* Invalid optional context never prevents the clip playing. */ }
    finally { captionStoragePending.delete(id); }
   }
  }
 }
 function reconcileStoredCaptions(): Promise<void> {
  captionRescan = true;
  if (!captionReconcile) {
   const run = async () => {
    while (captionRescan) {
     captionRescan = false;
     await reconcileStoredCaptionsOnce();
    }
   };
   captionReconcile = run().finally(() => { captionReconcile = undefined; });
  }
  return captionReconcile;
 }
 function requestRetainedCaption(peer:string,id:string){const admission=admissions.get(id),proof=options.committedCaption?.(id),c=find(id);if(!admission||!proof||!sameGrant(admission,proof.entry)||!c||c.captions.list().some(e=>e.clipId===id))return false;return options.send(peer,JSON.stringify({type:'source-retained-caption-want/1',source:{member:admission.member,sourceKey:admission.sourceKey,generation:admission.generation},payload:{type:'clip-caption-want',clipId:id}}))}
 function refreshCommitted():Promise<void>{
  // A newer index can arrive while an earlier digest or disk write is pending.
  // Coalesce those arrivals into a fresh pass rather than reusing a stale one.
  refreshRequested=true;
  if(refreshing)return refreshing;
  const run=async()=>{
   while(refreshRequested&&current()){
    refreshRequested=false;
    const attempt=epoch;
    await refreshPortable();
    if(attempt!==epoch||!current())continue;
    for(const c of contexts.values())for(const card of c.room.list()){
     const admission=admissions.get(card.clipId);if(!admission)continue;
     for(const envelope of c.room.renditions(card.clipId))try{const hash=await publisherRenditionDigest(envelope);if(renditionProof(card,admission,envelope,hash))portableRenditions.set(envelope.child.clipId,{hash,envelope:JSON.stringify(envelope)})}catch{/* Optional metadata cannot block the parent. */}
    }
    for(const c of contexts.values())for(const image of c.stills.list()){
     const parent=c.room.card(image.clipId),admission=admissions.get(image.clipId);
     if(!parent||!admission)continue;
     try{const hash=await publisherStillDigest(image);if(attempt===epoch&&admissions.get(image.clipId)===admission&&stillProof(parent,admission,image,hash))portableStills.set(stillId(image),{hash,card:JSON.stringify(image)})}catch{/* Optional image metadata cannot block the parent. */}
    }
    if(storageWanted&&options.committedRendition)for(const [key,c] of contexts){
     const ids=new Set([...(storageCards.get(key)??[]),...c.room.list().map(card=>card.clipId)]);
     const marker=JSON.stringify([...ids].map(id=>{const proofs=[undefined,'tiny','small','medium'].map(profile=>options.committedRendition?.(id,profile as 'tiny'|'small'|'medium'|undefined));return [id,...proofs.map(proof=>[proof?.entry,proof?.renditionSha256])]}).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
     if(renditionStorageIndex.get(key)!==marker){renditionStorageIndex.set(key,marker);startStorage(c,true)}
    }
    if(storageWanted&&options.committedRendition)await Promise.all([...storagePending.values()]);
    await refreshPortableCaptions();
    if(attempt!==epoch||!current())continue;
    await reconcileStoredCaptions();
    if(attempt!==epoch||!current())continue;
    const ids=[...admissions.keys()];
    const selected=Array.from({length:Math.min(8,ids.length)},(_,i)=>ids[(captionCursor+i)%ids.length]);
    captionCursor+=selected.length;
    for(const peer of options.peers()){
     for(const c of pool.attached()){c.room.ready(peer);c.captions.ready(peer)}
     for(const id of selected)requestRetainedCaption(peer,id);
    }
   }
  };
  refreshing=run().finally(()=>{refreshing=undefined});
  return refreshing;
 }
 function attachExports(c:Context){
  const source=sourceOf(c);
  const matching=(b:ExportBinding)=>{const a=admissions.get(stillParentId(b.postId));return b.sourceKey===source.sourceKey&&!!a&&sameGrant(a,source)&&!!options.resolveExport?.(b)};
  c.exports.attach({roomId:options.roomId,sourceKey:source.sourceKey,privateKey:c.privateKey,current,peers:options.peers,
   send:(peer,raw)=>{let payload:any;try{payload=JSON.parse(raw)}catch{return false}if(!current()||!sameGrant(c,source)||!exportTypes.has(payload?.type))return false;return options.send(peer,JSON.stringify({type:'source-export/1',source,payload}))},
   authority:(peer,key)=>key===source.sourceKey&&sameGrant(c,source)&&options.mayPublish(source,peer,false),
   resolvePublished:matching,consent:()=>c.local&&sameGrant(c,source)&&options.mayPublish(source,'',true)&&!!options.exportConsent?.(source),changed:options.changed});
 }
 // A different signed reading for an existing clip uses its original slot.
 // The caption room validates its binding and selects the strongest source reading.
 function hasRecognitionSlot(c:Context,clipId:string){
  if(c.captions.recognitions().some(proof=>proof.clipId===clipId))return true;
  const count=[...contexts.values()].reduce((n,context)=>n+context.captions.recognitions().length,0);
  return count<CLIP_ROOM_CARD_LIMIT;
 }
 function recognitionVisible(c:Context,id:string,parents?:ReadonlyMap<string,ClipCard>){
  const admission=admissions.get(id);
  if(!admission||admission.expiresAtMs<=Date.now()||!sameGrant(admission,sourceOf(c))||
     admission.signature!==(parents?parents.get(id):c.room.list().find(card=>card.clipId===id))?.signature)return false;
  if(options.mayDisplayAccepted)return options.mayDisplayAccepted(sourceOf(admission));
  if(c.local)return options.mayPublish(admission,'',true);
  const peer=options.publisherPeer?.(admission)??admission.peerId;
  return options.peers().includes(peer)&&options.mayPublish(admission,peer,false);
 }
 function attach(c:Context){
  attachExports(c);
  const assetSend=(peer:string,raw:string)=>{if(!current())return false;let payload:any;try{payload=JSON.parse(raw)}catch{return false}if(!assetTypes.has(payload?.type))return false;
   // An asset descriptor may only be emitted by its authorized creator, or by
   // a peer which already admitted that exact signed descriptor locally.
   if(isAssetCard(payload.type)){const accepted=payload.type==='clip-audio-asset-card'?c.audio.get(payload.clipId):c.stills.list().find(x=>stillId(x)===(payload.type==='clip-still-v2-card'?stillId(payload):payload.clipId));if(!accepted||JSON.stringify(accepted)!==JSON.stringify(payload))return false;}
   if(payload.type==='clip-audio-fragment-card'&&JSON.stringify(c.audio.getFragmentCard(payload.clipId))!==JSON.stringify(payload))return false;
   if(payload.type==='clip-audio-asset-card'&&portableAudio.has(payload.clipId)){if(!(c.local||options.canForward())||!eligibleAudio(c,payload.clipId)||!c.audio.has(payload.clipId))return false;return options.send(peer,JSON.stringify({type:'source-retained-audio/1',source:sourceOf(admissions.get(payload.clipId)!),payload}))}
   if(payload.type==='clip-audio-fragment-card'&&portableAudio.has(payload.clipId))return false;
   if(payload.type==='clip-audio-fragment-have'&&portableAudio.has(payload.clipId))return false;
   if(payload.type==='clip-audio-asset-have'&&payload.clipIds.some((id:string)=>portableAudio.has(id)&&!eligibleAudio(c,id)))return false;
   if((payload.type==='clip-still-card'||payload.type==='clip-still-v2-card')&&portableStills.has(stillId(payload))){
    if(!(c.local||options.canForward())||!eligibleStill(c,payload)||!c.stills.has(stillId(payload)))return false;
    return options.send(peer,JSON.stringify({type:'source-retained-still/1',source:sourceOf(admissions.get(payload.clipId)!),payload}));
   }
   if(!portableStillMessageAllowed(c,payload))return false;
   return options.send(peer,JSON.stringify({type:'source-asset/1',source:sourceOf(c),payload}));};
  const common={selfId:options.selfId,roomId:options.roomId,sourceKey:c.sourceKey,engine:options.engine,privateKey:c.privateKey,current,peers:options.peers,send:assetSend,canForward:()=>c.local||options.canForward(),changed:options.changed,card:(id:string)=>c.room.list().find(x=>x.clipId===id)};
  const keepOther=(hash:string)=>!!options.keepObject?.(hash)||[...contexts.values()].some(x=>x.room.ownsObject(hash)||x.audio.ownsObject(hash)||x!==c&&x.stills.ownsObject(hash));
  c.captions.attach({roomId:options.roomId,sourceKey:c.sourceKey,privateKey:c.privateKey,current,peers:options.peers,changed:options.changed,card:id=>c.room.card(id),send:(peer,raw)=>{if(!current())return false;let payload:any;try{payload=JSON.parse(raw)}catch{return false}if(!captionTypes.has(payload?.type))return false;if(payload.type==='clip-audio-passages/1'){const id=payload.primary?.clipId,accepted=c.captions.passages().find(e=>e.primary.clipId===id),admitted=admissions.get(id);return !!accepted&&JSON.stringify(accepted)===JSON.stringify(payload)&&!!admitted&&c.local&&sameGrant(admitted,sourceOf(c))&&options.mayPublish(sourceOf(c),peer,true)&&options.send(peer,JSON.stringify({type:'source-caption/1',source:sourceOf(c),payload}))}if(payload.type==='clip-audio-transcript'){const accepted=c.captions.recognitions().find(e=>e.clipId===payload.clipId),admitted=admissions.get(payload.clipId);return !!accepted&&JSON.stringify(accepted)===JSON.stringify(payload)&&!!admitted&&c.local&&sameGrant(admitted,sourceOf(c))&&options.mayPublish(sourceOf(c),peer,true)&&options.send(peer,JSON.stringify({type:'source-caption/1',source:sourceOf(c),payload}))}if(payload.type==='ai-clip-caption'){const accepted=c.captions.list().find(e=>e.clipId===payload.clipId),admitted=admissions.get(payload.clipId);if(!accepted||JSON.stringify(accepted)!==JSON.stringify(payload)||!admitted)return false;if(c.local&&sameGrant(admitted,sourceOf(c))&&options.mayPublish(sourceOf(c),peer,true))return options.send(peer,JSON.stringify({type:'source-caption/1',source:sourceOf(c),payload}));if((c.local||options.canForward())&&localFamily(c,c.room.card(payload.clipId)!,admitted)&&eligibleCaption(accepted,admitted))return options.send(peer,JSON.stringify({type:'source-retained-caption/1',source:{member:admitted.member,sourceKey:admitted.sourceKey,generation:admitted.generation},payload}));return false}return options.send(peer,JSON.stringify({type:'source-caption/1',source:sourceOf(c),payload}))}});
  c.stills.attach({...common,cards:()=>c.room.list(),keepObject:keepOther,retained:(parent,card,bytes)=>{const admission=admissions.get(parent.clipId);if(admission&&admission.signature===parent.signature)options.retainStill?.(parent,card,bytes,sourceOf(admission))}});c.audio.attach({...common,card:id=>c.room.card(id),retained:(parent,card,bytes)=>{const admission=admissions.get(parent.clipId);if(admission&&admission.signature===parent.signature)options.retainAudio?.(parent,card,bytes,{member:admission.member,sourceKey:admission.sourceKey,generation:admission.generation})},keepObject:(hash:string)=>!!options.keepObject?.(hash)||[...contexts.values()].some(x=>x.room.ownsObject(hash)||x.stills.ownsObject(hash)||x.audio.ownsObject(hash))});
  c.room.attach({selfId:options.selfId,holderObserved:options.holderObserved,roomId:options.roomId,sourceKey:c.sourceKey,engine:options.engine,privateKey:c.privateKey,
   current,peers:options.peers,canForward:()=>c.local||options.canForward(),changed:options.changed,maxExpiresAtMs:options.expiresAtMs,
   storageOwnerKey:options.ownerKey,mediaOnlyStorage:true,storageStatus:message=>{if(/unavailable|full|could not|failed|blocked|changed/i.test(message)){storageFailures.add(c);options.onStorageFailure?.()}},acceptStored:async (card,family)=>{
    const proof=options.committed?.(card.clipId),attempt=storageEpoch,session=epoch;
    if(!storageWanted||!proof||!grantCurrent(proof.entry)||key(proof.entry)!==key(c))return false;
    // A disk header alone is not authority: a new page needs either a child admitted
    // directly in this session or an exact current authenticated commitment.
    let familyHash:string|undefined;
    const alreadyAdmitted=()=>!!family&&c.room.renditions(card.clipId).some(x=>JSON.stringify(x)===JSON.stringify(family.envelope));
    if(family&&!alreadyAdmitted())try{validateClipRenditionCard(family.envelope,options.roomId,c.sourceKey,card);familyHash=await publisherRenditionDigest(family.envelope)}catch{return false}
    const admittedFamily=()=>!family||alreadyAdmitted()||!!familyHash&&renditionProof(card,proof.entry,family.envelope,familyHash,proof.entry.cardSha256);
    if(!admittedFamily())return false;
    try{await validateCommittedPublisherCard(card,proof.entry,options.roomId,options.expiresAtMs,proof.now);
     const latest=options.committed?.(card.clipId),old=admissions.get(card.clipId),owner=assetContext(card.clipId);
     if(!storageWanted||attempt!==storageEpoch||session!==epoch||!current()||!grantCurrent(proof.entry)||!admittedFamily()||!latest||JSON.stringify(latest.entry)!==JSON.stringify(proof.entry)||key(proof.entry)!==key(c)||owner===null||owner&&owner!==c||old&&(old.signature!==card.signature||!sameGrant(old,proof.entry)))return false;
     if(!old)admissions.set(card.clipId,{member:proof.entry.member,sourceKey:proof.entry.sourceKey,generation:proof.entry.generation,peerId:'stored',clipId:card.clipId,signature:card.signature,expiresAtMs:card.expiresAtMs});
     portable.set(card.clipId,{signature:card.signature,hash:proof.entry.cardSha256});if(family&&familyHash)portableRenditions.set(family.envelope.child.clipId,{hash:familyHash,envelope:JSON.stringify(family.envelope)});return true;
    }catch{return false}
   },
   keepObject:hash=>!!options.keepObject?.(hash)||[...contexts.values()].some(other=>other.stills.ownsObject(hash)||other.audio.ownsObject(hash)||other!==c&&other.room.ownsObject(hash)),
   send:(peer,raw)=>{if(!current())return false;let payload:any;try{payload=JSON.parse(raw)}catch{return false}
    if(!types.has(payload?.type))return false;
    // A new descriptor can only be sent by its currently authorized publisher.
    if(payload.type==='clip-card'){const admitted=admissions.get(payload.clipId);if(c.local&&admitted&&sameGrant(admitted,sourceOf(c))&&options.mayPublish(sourceOf(c),peer,true))return options.send(peer,JSON.stringify({type:'source-clip/1',source:sourceOf(c),payload}));if((c.local||options.canForward())&&admitted&&localFamily(c,payload,admitted)&&eligible(payload,admitted))return options.send(peer,JSON.stringify({type:'source-retained/1',source:{member:admitted.member,sourceKey:admitted.sourceKey,generation:admitted.generation},payload}));return false;}
    if(payload.type==='clip-rendition-have'&&payload.clipIds.some((id:string)=>{const parent=c.room.parentForAsset(id),card=parent&&c.room.card(parent),a=parent&&admissions.get(parent),envelope=parent&&c.room.renditions(parent).find(x=>x.child.clipId===id);return !a||!card||!grantCurrent(a)||(portableRenditions.has(id)&&(!envelope||!eligibleRendition(card,a,envelope)))}))return false;
    if(payload.type==='clip-rendition-card'){
     const source=outboundRenditionSource(c,peer,payload);
     return !!source&&options.send(peer,JSON.stringify({type:'source-clip/1',source,payload}));
    }
    return options.send(peer,JSON.stringify({type:'source-clip/1',source:sourceOf(c),payload}));}});
 }
 // Parking only stops scheduling control traffic. The room stays bound so its
 // verified content, claims and partial transfer survive without re-creation.
 const bind=(c:Context)=>{if(!c.bound){attach(c);c.bound=true}};
 const pool=createSourceContextPool<Context>(4,{attach:bind,detach:()=>{},canDetach:c=>!c.active&&!c.publishing&&c.room.suspendable&&!c.stills.busy&&!c.audio.busy});
 const syncPool=()=>pool.setActive([...contexts.values()].filter(c=>c.active));
 const waitingHellos=new Map<string,{peer:string;raw:string}>();let helloTimer:ReturnType<typeof setTimeout>|undefined;
 function scheduleHellos(){if(helloTimer||!waitingHellos.size||!current())return;helloTimer=setTimeout(()=>{helloTimer=undefined;if(!current()){waitingHellos.clear();return}for(const [id,item] of [...waitingHellos]){waitingHellos.delete(id);if(options.peers().includes(item.peer))receive(item.peer,item.raw)}scheduleHellos()},300)}
 function queueHello(peer:string,raw:string,source:Source){const id=JSON.stringify([peer,key(source)]);if(waitingHellos.has(id)||waitingHellos.size<128)waitingHellos.set(id,{peer,raw});scheduleHellos()}
 function reclaimEmpty(){for(const [id,c] of contexts){if(c.active||c.publishing||!c.room.suspendable||c.stills.busy||c.audio.busy||c.room.list().length||c.room.reservedBytes||c.stills.list().length||c.audio.list().length)continue;pool.remove(c);c.room.clear();c.stills.clear();c.audio.clear();c.captions.clear();c.exports.detach();contexts.delete(id)}syncPool()}
 function register(source:Source,privateKey?:CryptoKey,retained=false){
  if(!current()||!validSource(source))throw Error('Invalid source context');
  const id=key(source),existing=contexts.get(id);
  if(existing){if(!retained){existing.active=true;syncPool();if(!pool.acquire(existing))throw Error('Source transport unavailable')}if(privateKey&&existing.privateKey&&existing.privateKey!==privateKey)throw Error('Source identity conflict');if(source.generation<existing.generation)throw Error('Stale source generation');if(privateKey&&!existing.privateKey){if(!options.mayPublish(source,'',true))throw Error('Publisher authorization unavailable');existing.privateKey=privateKey;existing.local=true;attach(existing)}const changed=source.generation!==existing.generation;existing.generation=source.generation;if(changed)attachExports(existing);return}
  // Bound distinct member/key contexts, not grant renewals. Old accepted clips
  // remain in the same context but retain their original admission generation.
  reclaimEmpty();if(contexts.size>=(retained?64:66)||[...contexts.values()].some(c=>c.sourceKey===source.sourceKey&&c.member!==source.member||c.member===source.member&&c.sourceKey!==source.sourceKey))throw Error('Publisher context limit reached');
  const local=!!privateKey;
  const room=createClipRoom(card=>{const c=contexts.get(id);if(!c)return;liveAdmissions();if(c.publishing&&sameGrant(c.publishing,sourceOf(c))&&options.mayPublish(c.publishing,'',true))admissions.set(card.clipId,{...c.publishing,peerId:'self',clipId:card.clipId,signature:card.signature,expiresAtMs:card.expiresAtMs});const admitted=admissions.get(card.clipId);if(admitted)options.added(card,admitted)});
  const stills=createClipStillRoom(()=>options.changed()),audio=createClipAudioAssets(()=>options.changed()),captions=createClipCaptionRoom(()=>{options.changed();void reconcileStoredCaptions()}),exports=createExportPermissionRoom();
  const context:Context={...source,room,stills,audio,captions,exports,privateKey,local,active:!retained,bound:false};contexts.set(id,context);syncPool();
  if(!pool.acquire(context)){if(retained)bind(context);else{contexts.delete(id);syncPool();throw Error('Source transport unavailable')}}
  startStorage(context);
 }
 // At most one selected download waits per source, without holding media budget.
 const storageWaiters = new Map<Context,{cancel:()=>void}>();
 function cancelStorageWaiters(){for(const waiter of [...storageWaiters.values()])waiter.cancel()}
 function waitForStorage(c:Context, signal:AbortSignal):Promise<void> {
  if (!storagePending.has(c)) return Promise.resolve();
  if (storageWaiters.has(c)) return Promise.reject(Error('A clip is already waiting for storage'));
  return new Promise((resolve,reject)=>{
   let done=false;let timer:ReturnType<typeof setTimeout>;
   const finish=(error?:Error)=>{
    if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',abort);
    if(storageWaiters.get(c)===waiter)storageWaiters.delete(c);
    error?reject(error):resolve();
   };
   const abort=()=>finish(new DOMException('Clip cancelled','AbortError'));
   const waiter={cancel:abort};storageWaiters.set(c,waiter);
   const advance=()=>{if(done)return;const pending=storagePending.get(c);if(!pending){finish();return}void pending.then(advance,advance)};
   signal.addEventListener('abort',abort,{once:true});
   timer=setTimeout(()=>finish(Error('Clip preparation timed out waiting for storage')),30000);
   if(signal.aborted)abort();else advance();
  });
 }
 function startStorage(c:Context,force=false){
  if(!storageWanted||!options.ownerKey||!current())return;
  if(storagePending.has(c)){if(force)storageRescan.add(c);return}if(c.room.busy){storageRescan.add(c);return}
  if(c.room.storageEnabled()&&!force)return;
  storageRescan.delete(c);storageFailures.delete(c);const attempt=storageEpoch;const task=c.room.enableStorage().then(async()=>{if(storageWanted&&attempt===storageEpoch&&current()){options.changed();await reconcileStoredCaptions()}}).catch(()=>{if(storageWanted&&attempt===storageEpoch){storageFailures.add(c);options.onStorageFailure?.()}}).finally(()=>{if(storagePending.get(c)===task)storagePending.delete(c);if(storageWanted&&attempt===storageEpoch&&storageRescan.delete(c))startStorage(c,true)});storagePending.set(c,task);
 }
 function receive(peer:string,raw:string){
  if(typeof raw!=='string'||new TextEncoder().encode(raw).length>4096)return false;let m:any;try{m=JSON.parse(raw)}catch{return false}if(m?.type!=='source-clip/1'&&m?.type!=='source-asset/1'&&m?.type!=='source-retained/1'&&m?.type!=='source-caption/1'&&m?.type!=='source-export/1'&&m?.type!=='source-retained-caption/1'&&m?.type!=='source-retained-caption-want/1'&&m?.type!=='source-retained-audio/1'&&m?.type!=='source-retained-still/1')return false;
  if(!current()||!options.peers().includes(peer)||Object.keys(m).sort().join(',')!=='payload,source,type'||!m.source||Object.keys(m.source).sort().join(',')!=='generation,member,sourceKey'||!validSource(m.source))return true;
  let c=contexts.get(key(m.source));if(!m.payload)return true;
  if(m.type==='source-retained-still/1'){
   if(m.payload?.type!=='clip-still-card'&&m.payload?.type!=='clip-still-v2-card')return true;
   let id:string;try{id=stillId(m.payload)}catch{return true}
   const parent=c?.room.card(m.payload.clipId),admission=admissions.get(m.payload.clipId),proof=options.committedStill?.(m.payload.clipId,stillVariant(m.payload));
   if(typeof id!=='string')return true;
   if(!proof||!admission||!parent||m.payload.version==='semk2-clip-still/2'&&!c?.stills.list().some(x=>x.clipId===m.payload.clipId&&x.version==='semk2-clip-still/1')){
    for(const [key,item] of delayedStills)if(Date.now()-item.at>=15000)delayedStills.delete(key);
    if(!delayedStills.has(id)&&delayedStills.size>=8)delayedStills.delete(delayedStills.keys().next().value!);
    delayedStills.set(id,{peer,raw,at:Date.now()});return true;
   }
   if(!c||!pool.acquire(c)||!sameGrant(admission,m.source)||!eligible(parent,admission)||pendingStills.size>=8||pendingStills.has(id))return true;
   if(portableStills.get(id)?.card===JSON.stringify(m.payload)&&eligibleStill(c,m.payload))return true;
   const context=c,attempt=epoch,token=Symbol(),snapshot=structuredClone(m.payload);pendingStills.set(id,token);
   void publisherStillDigest(snapshot).then(hash=>{
    const latest=options.committedStill?.(snapshot.clipId,stillVariant(snapshot));
    if(epoch!==attempt||!current()||!options.peers().includes(peer)||admissions.get(snapshot.clipId)!==admission||!latest||JSON.stringify(latest.entry)!==JSON.stringify(proof.entry)||!stillProof(parent,admission,snapshot,hash))return;
    validateClipStillCard(snapshot,options.roomId,context.sourceKey,parent);
    if(!context.stills.list().some(x=>stillId(x)===id)&&(assetRoom().count>=64||assetRoom().bytes+snapshot.imageDescriptor.lengthBytes>32*1024*1024))return;
    // Restore validates the exact signed descriptor; it does not grant bytes or
    // claim availability. Separate peer-have messages still drive downloading.
    context.stills.restore(snapshot);
    if(context.stills.list().some(x=>JSON.stringify(x)===JSON.stringify(snapshot))){portableStills.set(id,{hash,card:JSON.stringify(snapshot)});options.restoreCandidate?.('still');context.stills.ready(peer);context.stills.request(peer,id);options.changed();queueMicrotask(replayDelayedStills)}
   }).catch(()=>{}).finally(()=>{if(pendingStills.get(id)===token)pendingStills.delete(id)});return true;
  }
  if(m.type==='source-retained-audio/1'){
   const id=m.payload?.clipId,proof=options.committedAudio?.(id),admission=admissions.get(id),parent=c?.room.card(id);
   if(typeof id!=='string'||m.payload?.type!=='clip-audio-asset-card')return true;
   if(!proof||!admission||!parent){for(const [key,item] of delayedAudio)if(Date.now()-item.at>15000)delayedAudio.delete(key);if(!delayedAudio.has(id)&&delayedAudio.size>=8)delayedAudio.delete(delayedAudio.keys().next().value!);delayedAudio.set(id,{peer,raw,at:Date.now()});return true}
   if(!c||!pool.acquire(c)||!sameGrant(admission,m.source)||!eligible(parent,admission)||pendingAudio.size>=8||pendingAudio.has(id))return true;
   const accepted=portableAudio.get(id);
   if(accepted?.card===JSON.stringify(m.payload)&&audioProof(parent,admission,m.payload,accepted.hash)&&c.audio.get(id)?.signature===m.payload.signature)return true;
   const context=c,attempt=epoch,snapshot=structuredClone(m.payload);pendingAudio.add(id);
   void publisherAudioDigest(snapshot).then(hash=>{
    const latest=options.committedAudio?.(id);if(attempt!==epoch||!current()||!options.peers().includes(peer)||admissions.get(id)!==admission||!latest||JSON.stringify(latest.entry)!==JSON.stringify(proof.entry)||latest.audioSha256!==hash||!audioProof(parent,admission,snapshot,hash))return;
    if(!context.audio.get(id)&&(assetRoom().count>=64||assetRoom().bytes+snapshot.audioDescriptor.lengthBytes>32*1024*1024))return;
    context.audio.receive(peer,JSON.stringify(snapshot));if(JSON.stringify(context.audio.get(id))===JSON.stringify(snapshot)){portableAudio.set(id,{hash,card:JSON.stringify(snapshot)});options.restoreCandidate?.('audio');context.audio.ready(peer);options.changed()}
   }).catch(()=>{}).finally(()=>pendingAudio.delete(id));return true;
  }
  if(m.type==='source-retained-caption-want/1'){
   if(!c||!pool.acquire(c))return true;
   if(Object.keys(m.payload||{}).sort().join(',')!=='clipId,type'||m.payload.type!=='clip-caption-want')return true;
   const admission=admissions.get(m.payload.clipId),proof=options.committedCaption?.(m.payload.clipId),entry=c.captions.list().find(e=>e.clipId===m.payload.clipId);
   if(admission&&proof&&entry&&sameGrant(admission,m.source)&&sameGrant(proof.entry,m.source)&&eligibleCaption(entry,admission)&&localFamily(c,c.room.card(entry.clipId)!,admission)&&(c.local||options.canForward()))c.captions.receive(peer,JSON.stringify(m.payload));return true;
  }
  if(m.type==='source-retained-caption/1'){
   if(!c||!pool.acquire(c))return true;const context=c;
   const id=m.payload?.clipId,admission=admissions.get(id),proof=options.committedCaption?.(id),card=c.room.list().find(x=>x.clipId===id);
   if(!admission||!proof||!card||!sameGrant(admission,m.source)||!sameGrant(proof.entry,m.source)||!eligible(card,admission)||pendingCaptions.size>=8||pendingCaptions.has(id)||(!c.captions.list().some(e=>e.clipId===id)&&[...contexts.values()].reduce((n,x)=>n+x.captions.list().length,0)+captionReservations+pendingCaptions.size+captionStoragePending.size>=64))return true;
   const attempt=epoch,snapshot=structuredClone(m.payload),token=Symbol();pendingCaptions.set(id,token);let timer:ReturnType<typeof setTimeout>;const deadline=new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Retained caption validation timed out')),5000)});
   void Promise.race([publisherCaptionDigest(snapshot),deadline]).then(hash=>{const latest=options.committedCaption?.(id),parent=admissions.get(id);if(attempt!==epoch||!current()||!options.peers().includes(peer)||hash!==proof.captionSha256||!latest||latest.captionSha256!==hash||JSON.stringify(latest.entry)!==JSON.stringify(proof.entry)||parent!==admission)return;try{const entry=validateClipCaptionEntry(snapshot,options.roomId,context.sourceKey,card);const already=context.captions.list().some(e=>e.clipId===id);if(!already&&[...contexts.values()].reduce((n,x)=>n+x.captions.list().length,0)+captionReservations>=64)return;context.captions.receive(peer,JSON.stringify(entry));if(context.captions.list().some(e=>e.clipId===id&&e.signature===entry.signature))portableCaptions.set(id,{signature:entry.signature,hash})}catch{}}).catch(()=>{}).finally(()=>{clearTimeout(timer);if(pendingCaptions.get(id)===token)pendingCaptions.delete(id)});return true;
  }
  if(m.type==='source-retained/1'){
   const proof=options.committed?.(m.payload.clipId);if(!proof||!grantCurrent(m.source)||!sameGrant(proof.entry,m.source)||pendingRetained.size>=8||pendingRetained.has(m.payload.clipId)||m.payload.type!=='clip-card')return true;
   const id=m.payload.clipId,attempt=epoch;pendingRetained.add(id);let timer:ReturnType<typeof setTimeout>;const deadline=new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Retained validation timed out')),5000)});void Promise.race([validateCommittedPublisherCard(m.payload,proof.entry,options.roomId,options.expiresAtMs,proof.now),deadline]).then(card=>{
    const still=options.committed?.(id),old=admissions.get(id),owner=assetContext(id);if(attempt!==epoch||!current()||!options.peers().includes(peer)||!grantCurrent(m.source)||!still||JSON.stringify(still.entry)!==JSON.stringify(proof.entry)||owner===null||owner&&owner!==c||old&&(old.signature!==card.signature||!sameGrant(old,m.source)))return;
    const newContext=!c;if(!c){try{register(m.source,undefined,true);c=contexts.get(key(m.source))}catch{return}}if(!c)return;bind(c);
    if(!old)admissions.set(id,{...m.source,peerId:peer,clipId:id,signature:card.signature,expiresAtMs:card.expiresAtMs});
    c.room.receive(peer,JSON.stringify(card));if(!c.room.list().some(x=>x.clipId===id&&x.signature===card.signature)){if(!old)admissions.delete(id);return}portable.set(id,{signature:card.signature,hash:proof.entry.cardSha256});requestRetainedCaption(peer,id);queueMicrotask(replayDelayedStills);const pendingAudioCard=delayedAudio.get(id);if(pendingAudioCard){delayedAudio.delete(id);queueMicrotask(()=>receive(pendingAudioCard.peer,pendingAudioCard.raw))}if(newContext)c.room.ready(peer);for(const [pendingKey,delayed] of delayedRenditions)if(pendingKey.startsWith(id+':')){delayedRenditions.delete(pendingKey);queueMicrotask(()=>receive(delayed.peer,delayed.raw))}for(const [sender,raw] of pendingHaves.get(id)??[])if(options.peers().includes(sender))c.room.receive(sender,raw);
   }).catch(()=>{}).finally(()=>{clearTimeout(timer);pendingRetained.delete(id);pendingHaves.delete(id);for(const pendingKey of delayedRenditions.keys())if(pendingKey.startsWith(id+':'))delayedRenditions.delete(pendingKey)});return true;
  }
  if(m.type==='source-clip/1'&&m.payload.type==='clip-have'&&Array.isArray(m.payload.clipIds)&&m.payload.clipIds.length<=12&&m.payload.clipIds.every((id:unknown)=>typeof id==='string'&&id.length<=64)){for(const id of m.payload.clipIds)if(pendingRetained.has(id)){const claims=pendingHaves.get(id)??new Map<string,string>();if(claims.size<8)claims.set(peer,JSON.stringify(m.payload));pendingHaves.set(id,claims)}}
  if(m.type==='source-clip/1'&&m.payload.type==='clip-rendition-card'&&pendingRetained.has(m.payload.parentClipId)&&!admissions.has(m.payload.parentClipId)){if(delayedRenditions.size<24&&typeof m.payload.child?.clipId==='string')delayedRenditions.set(m.payload.parentClipId+':'+m.payload.child.clipId,{peer,raw});return true}
  if(!c)return true;
  if(!pool.acquire(c)){if(m.type==='source-clip/1'&&m.payload.type==='clip-hello')queueHello(peer,raw,m.source);return true}
  // Availability messages carry no publication authority. A holder may still
  // have an older committed card when its source has since been re-granted.
  if(!sameGrant(c,m.source)&&(m.type!=='source-clip/1'||m.payload.type==='clip-card'))return true;
  if(m.type==='source-export/1'){if(exportTypes.has(m.payload.type))c.exports.receive(peer,JSON.stringify(m.payload));return true}
  if(m.type==='source-caption/1'){
   if(!captionTypes.has(m.payload.type))return true;
   if(m.payload.type==='clip-audio-passages/1'||m.payload.type==='clip-audio-transcript'){
    const primary=m.payload.type==='clip-audio-passages/1'?m.payload.primary:m.payload;
    const id=primary?.clipId, parent=admissions.get(id);
    if(!parent||!sameGrant(parent,m.source)||!options.mayPublish(m.source,peer,false))return true;
    if(!hasRecognitionSlot(c,id))return true;
   }
   if(m.payload.type==='ai-clip-caption'){
    const parent=admissions.get(m.payload.clipId),previous=c.captions.list().find(e=>e.clipId===m.payload.clipId);
    if(!parent||(!previous&&(!sameGrant(parent,m.source)||!options.mayPublish(m.source,peer,false)||[...contexts.values()].reduce((n,x)=>n+x.captions.list().length,0)+captionReservations>=64)))return true;
    if(previous&&JSON.stringify(previous)!==JSON.stringify(m.payload))return true;
   }
   c.captions.receive(peer,JSON.stringify(m.payload));return true;
  }
  if(m.type==='source-asset/1'){
   if(!assetTypes.has(m.payload.type))return true;
   if(m.payload.type==='clip-audio-fragment-card'||m.payload.type==='clip-audio-fragment-have'){
    const parent=admissions.get(m.payload.clipId);
    if(!parent||!sameGrant(parent,m.source)||!admittedAudioParent(c,m.payload.clipId))return true;
    if(m.payload.type==='clip-audio-fragment-card'){
     const previous=c.audio.getFragmentCard(m.payload.clipId);
     if(previous?JSON.stringify(previous)!==JSON.stringify(m.payload):!options.mayPublish(m.source,peer,false))return true;
    }
   }
   if(isAssetCard(m.payload.type)){
    const parent=admissions.get(m.payload.clipId);if(!parent)return true;
    const previous=m.payload.type==='clip-audio-asset-card'?c.audio.get(m.payload.clipId):c.stills.list().find(x=>stillId(x)===(m.payload.type==='clip-still-v2-card'?stillId(m.payload):m.payload.clipId));
    if(!previous&&(!sameGrant(parent,m.source)||!options.mayPublish(m.source,peer,false)||assetRoom().count>=64))return true;
    if(!previous){const length=m.payload.type==='clip-audio-asset-card'?m.payload.audioDescriptor?.lengthBytes:m.payload.imageDescriptor?.lengthBytes;if(!Number.isSafeInteger(length)||length<1||assetRoom().bytes+length>32*1024*1024)return true;}
    if(previous&&JSON.stringify(previous)!==JSON.stringify(m.payload))return true;
   }
   (m.payload.type.startsWith('clip-audio-')?c.audio:c.stills).receive(peer,JSON.stringify(m.payload));if(m.payload.type==='clip-audio-asset-card'&&c.audio.get(m.payload.clipId)?.signature===m.payload.signature||m.payload.type.startsWith('clip-still-')&&isAssetCard(m.payload.type))options.restoreCandidate?.(m.payload.type==='clip-audio-asset-card'?'audio':'still');return true;
  }
  if(!types.has(m.payload.type))return true;
  if(m.payload.type==='clip-fragments'){
   const parentId=c.room.parentForAsset(m.payload.clipId);
   const admission=parentId&&admissions.get(parentId);
   if(!admission||!sameGrant(admission,m.source))return true;
  }
  if(m.payload.type==='clip-rendition-card'){
   const parent=admissions.get(m.payload.parentClipId),card=c.room.list().find(x=>x.clipId===m.payload.parentClipId),previous=c.room.renditions(m.payload.parentClipId).find(x=>x.version==='semk2-clip-rendition/1'?m.payload.version==='semk2-clip-rendition/1'||m.payload.profile?.name==='small':m.payload.version==='semk2-clip-rendition/1'?x.profile.name==='small':x.profile.name===m.payload.profile?.name);
   if(!parent||!card||parent.signature!==card.signature||!sameGrant(parent,m.source))return true;
   if(previous){if(JSON.stringify(previous)!==JSON.stringify(m.payload))return true;}
   else if(!sameGrant(c,m.source)||!options.mayPublish(m.source,peer,false)){
    const id=card.clipId,childId=m.payload.child?.clipId,profile=m.payload.version==='semk2-clip-rendition/2'?m.payload.profile?.name:undefined,proof=options.committedRendition?.(id,profile),attempt=epoch,snapshot=structuredClone(m.payload),source=structuredClone(m.source),context=c;
    if(!proof||!eligible(card,parent)||!sameGrant(proof.entry,source)||pendingRenditions.has(childId)||pendingRenditions.size>=8)return true;
    pendingRenditions.add(childId);void (async()=>{try{const envelope=validateClipRenditionCard(snapshot,options.roomId,context.sourceKey,card),hash=await publisherRenditionDigest(envelope);if(attempt!==epoch||!options.peers().includes(peer)||admissions.get(id)!==parent||!renditionProof(card,source,envelope,hash)||!eligible(card,source)||context.room.renditions(id).some(x=>(x.version==='semk2-clip-rendition/1'?'small':x.profile.name)===(envelope.version==='semk2-clip-rendition/1'?'small':envelope.profile.name))||[...contexts.values()].some(other=>other!==context&&!!other.room.parentForAsset(envelope.child.clipId)))return;portableRenditions.set(envelope.child.clipId,{hash,envelope:JSON.stringify(envelope)});context.room.receive(peer,JSON.stringify(envelope));if(context.room.renditions(id).some(x=>JSON.stringify(x)===JSON.stringify(envelope))){context.room.ready(peer);startStorage(context,true)}}catch{}finally{pendingRenditions.delete(childId)}})();return true;
   }
   if([...contexts.values()].some(other=>other!==c&&!!other.room.parentForAsset(m.payload.child?.clipId)))return true;
   c.room.receive(peer,JSON.stringify(m.payload));
   if(!previous&&c.room.renditions(card.clipId).some(x=>JSON.stringify(x)===JSON.stringify(m.payload)))startStorage(c,true);
   return true;
  }
  if(m.payload.type==='clip-card'){
   if(!options.mayPublish(m.source,peer,false))return true;
   try{
    const card=validateClipCard(m.payload,options.roomId,c.sourceKey);
    if(card.expiresAtMs>options.expiresAtMs)return true;
    const old=admissions.get(card.clipId);if(old&&(old.signature!==card.signature||!sameGrant(old,m.source)))return true;
    // Cross-source collision must not change attribution or object routing.
    if([...contexts.values()].some(other=>other!==c&&!!other.room.parentForAsset(card.clipId)))return true;
    if(!old)admissions.set(card.clipId,{...m.source,peerId:peer,clipId:card.clipId,signature:card.signature,expiresAtMs:card.expiresAtMs});
    c.room.receive(peer,JSON.stringify(card));
    if(!c.room.list().some(x=>x.clipId===card.clipId&&x.signature===card.signature)){if(!old)admissions.delete(card.clipId)}else c.captions.request(peer,card.clipId);
   }catch{}return true;
  }
  c.room.receive(peer,JSON.stringify(m.payload));return true;
 }
 return {
  register,receive,
  async enableStorage(){if(!storageWanted){storageWanted=true;storageEpoch++}for(const id of discoveries.values()){const proof=options.committed?.(id);if(proof&&!contexts.has(key(proof.entry)))try{register(proof.entry,undefined,true)}catch{}}for(const c of contexts.values())startStorage(c,storageFailures.has(c));await Promise.all([...storagePending.values()])},
  closeStorage(){cancelStorageWaiters();staleSavedAudio.clear();storageWanted=false;storageEpoch++;storageRescan.clear();storageFailures.clear();storageIndex.clear();storageCards.clear();renditionStorageIndex.clear();for(const c of contexts.values())c.room.closeStorage()},
  storageSummaries(){return Array.from(contexts.values(),c=>c.room.storageSummary())},
  storedClipStatus(id:string){const c=find(id);if(!c)return null;return {source:sourceOf(c),card:c.room.debugSnapshot().cards.find(row=>row.clipId===id)??null}},
  syncSources(sources:Source[],local?:{source:Source;privateKey:CryptoKey}){
   const unique=[...new Map(sources.map(source=>[key(source),source])).values()];
   unique.sort((a,b)=>{const priority=(s:Source)=>local&&sameGrant(s,local.source)?0:contexts.get(key(s))?.active?1:2;return priority(a)-priority(b)||(key(a)<key(b)?-1:key(a)>key(b)?1:0)});
   const selected=unique.slice(0,2),keys=new Set(selected.map(key));for(const c of contexts.values())c.active=keys.has(key(c));syncPool();
   let failed=false;for(const source of selected)try{register(source,local&&sameGrant(source,local.source)?local.privateKey:undefined)}catch{failed=true}if(failed)throw Error('A source could not be loaded');return {omitted:unique.length-selected.length};
  },
  discover(entries:CommittedPublisherPost[]){
   discoveries.clear();const grouped=new Map<string,CommittedPublisherPost[]>();
   for(const entry of entries)if(validSource(entry)&&options.committed?.(entry.clipId)){const k=key(entry);discoveries.set(k,entry.clipId);const rows=grouped.get(k)??[];rows.push(entry);grouped.set(k,rows)}
   for(const [k,rows] of grouped){storageCards.set(k,rows.map(row=>row.clipId));const fingerprint=JSON.stringify(rows.map(x=>[x.clipId,x.generation,x.cardSha256,x.expiresAtMs]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));const changed=storageIndex.get(k)!==fingerprint;storageIndex.set(k,fingerprint);if(storageWanted&&changed){try{if(!contexts.has(k))register(rows[0],undefined,true);const c=contexts.get(k);if(c)startStorage(c,true)}catch{}}}
   for(const k of [...storageIndex.keys()])if(!grouped.has(k)){storageIndex.delete(k);storageCards.delete(k);renditionStorageIndex.delete(k)}
   for(const id of discoveries.values()){const proof=options.committed?.(id);if(proof){const {member,sourceKey,generation}=proof.entry;for(const peer of options.peers())options.send(peer,JSON.stringify({type:'source-clip/1',source:{member,sourceKey,generation},payload:{type:'clip-hello'}}))}}
  },
  refreshCommitted:async()=>{await refreshCommitted();replayDelayedStills();for(const [id,item] of [...delayedAudio]){delayedAudio.delete(id);if(options.peers().includes(item.peer))receive(item.peer,item.raw)}},
  detach(){cancelStorageWaiters();delayedRenditions.clear();delayedAudio.clear();delayedStills.clear();pendingStills.clear();epoch++;if(helloTimer)clearTimeout(helloTimer);helloTimer=undefined;waitingHellos.clear();pool.detachAll();for(const c of contexts.values()){c.room.detach();c.stills.detach();c.audio.detach();c.captions.detach();c.exports.detach();c.bound=false}},
  async rebind(next:Options){if(next.roomId!==options.roomId||next.ownerKey!==options.ownerKey||next.expiresAtMs!==options.expiresAtMs||closed)throw Error('Source room changed');staleSavedAudio.clear();cancelStorageWaiters();delayedRenditions.clear();delayedAudio.clear();delayedStills.clear();pendingStills.clear();epoch++;if(helloTimer)clearTimeout(helloTimer);helloTimer=undefined;waitingHellos.clear();pool.detachAll();for(const c of contexts.values()){c.room.detach();c.stills.detach();c.audio.detach();c.captions.detach();c.exports.detach();c.bound=false}options=next;for(const c of contexts.values()){bind(c);await c.room.restore();if(c.active&&!pool.acquire(c))throw Error('Source restore busy')}},
  canSend(peer:string,raw:string){try{const m=JSON.parse(raw),c=contexts.get(key(m.source));if(m.type==='source-retained-still/1')return current()&&options.peers().includes(peer)&&!!c&&(c.local||options.canForward())&&['clip-still-card','clip-still-v2-card'].includes(m.payload?.type)&&sameGrant(c,m.source)&&eligibleStill(c,m.payload)&&c.stills.has(stillId(m.payload))&&c.stills.canSend(peer,JSON.stringify(m.payload));if(m.type==='source-retained-audio/1')return current()&&options.peers().includes(peer)&&!!c&&(c.local||options.canForward())&&m.payload?.type==='clip-audio-asset-card'&&sameGrant(c,m.source)&&eligibleAudio(c,m.payload.clipId)&&c.audio.has(m.payload.clipId)&&JSON.stringify(c.audio.get(m.payload.clipId))===JSON.stringify(m.payload)&&c.audio.canSend(peer,JSON.stringify(m.payload));if(m.type==='source-retained-caption-want/1'){const a=admissions.get(m.payload?.clipId),proof=options.committedCaption?.(m.payload?.clipId);return !!a&&!!proof&&sameGrant(a,m.source)&&sameGrant(proof.entry,m.source)&&m.payload?.type==='clip-caption-want'&&Object.keys(m.payload).length===2}if(m.type==='source-retained-caption/1'){const a=admissions.get(m.payload?.clipId);return !!c&&!!a&&(c.local||options.canForward())&&localFamily(c,c.room.card(m.payload.clipId)!,a)&&sameGrant(a,m.source)&&eligibleCaption(m.payload,a)&&c.captions.canSend(peer,JSON.stringify(m.payload))}if(m.type==='source-retained/1')return !!c&&(c.local||options.canForward())&&m.payload?.type==='clip-card'&&localFamily(c,m.payload,m.source)&&eligible(m.payload,m.source)&&c.room.canSend(peer,JSON.stringify(m.payload));if(m.type==='source-export/1')return !!c&&sameGrant(c,m.source)&&exportTypes.has(m.payload?.type)&&c.exports.canSend(peer,JSON.stringify(m.payload));if(m.type==='source-caption/1')return !!c&&sameGrant(c,m.source)&&captionTypes.has(m.payload?.type)&&(!['clip-audio-transcript','clip-audio-passages/1'].includes(m.payload.type)||(()=>{const id=m.payload.type==='clip-audio-transcript'?m.payload.clipId:m.payload.primary?.clipId;return c.local&&!!admissions.get(id)&&sameGrant(admissions.get(id)!,m.source)&&options.mayPublish(m.source,peer,true)})())&&(m.payload.type!=='ai-clip-caption'||!c.local||!!admissions.get(m.payload.clipId)&&sameGrant(admissions.get(m.payload.clipId)!,m.source)&&options.mayPublish(m.source,peer,true))&&c.captions.canSend(peer,JSON.stringify(m.payload));if(m.type==='source-asset/1')return !!c&&sameGrant(c,m.source)&&assetTypes.has(m.payload?.type)&&portableStillMessageAllowed(c,m.payload)&&!(m.payload.type==='clip-audio-asset-card'&&portableAudio.has(m.payload.clipId))&&!(m.payload.type.startsWith('clip-audio-fragment-')&&portableAudio.has(m.payload.clipId))&&!(m.payload.type==='clip-audio-asset-have'&&m.payload.clipIds?.some((id:string)=>portableAudio.has(id)&&!eligibleAudio(c,id)))&&(m.payload.type.startsWith('clip-audio-')?c.audio:c.stills).canSend(peer,JSON.stringify(m.payload));if(!c&&m.type==='source-clip/1'&&m.payload?.type==='clip-hello'&&Object.keys(m.payload).length===1){const id=discoveries.get(key(m.source)),proof=id&&options.committed?.(id);return !!proof&&sameGrant(proof.entry,m.source)}if(m.type==='source-clip/1'&&m.payload?.type==='clip-rendition-have'){return !!c&&Array.isArray(m.payload.clipIds)&&m.payload.clipIds.every((id:string)=>{const parent=c.room.parentForAsset(id),card=parent&&c.room.card(parent),a=parent&&admissions.get(parent),envelope=parent&&c.room.renditions(parent).find(x=>x.child.clipId===id);return !!a&&!!card&&grantCurrent(a)&&(!portableRenditions.has(id)||!!envelope&&eligibleRendition(card,a,envelope))})&&c.room.canSend(peer,JSON.stringify(m.payload))}if(m.type==='source-clip/1'&&m.payload?.type==='clip-rendition-card'){
   const source=c&&outboundRenditionSource(c,peer,m.payload);
   return !!c&&!!source&&sameGrant(source,m.source)&&c.room.canSend(peer,JSON.stringify(m.payload));
  }return !!c&&sameGrant(c,m.source)&&m.type==='source-clip/1'&&types.has(m.payload?.type)&&(m.payload.type!=='clip-card'||c.local&&!!admissions.get(m.payload.clipId)&&sameGrant(admissions.get(m.payload.clipId)!,m.source)&&options.mayPublish(m.source,peer,true))&&c.room.canSend(peer,JSON.stringify(m.payload))}catch{return false}},
  queueExpired(peer:string,raw:string){try{const m=JSON.parse(raw),c=contexts.get(key(m.source));if(current()&&options.peers().includes(peer)&&c&&((m.type==='source-clip/1'&&sameGrant(c,m.source)&&types.has(m.payload?.type))||(m.type==='source-retained/1'&&m.payload?.type==='clip-card'&&(c.local||options.canForward())&&localFamily(c,m.payload,m.source)&&eligible(m.payload,m.source))))c.room.queueExpired(peer,JSON.stringify(m.payload))}catch{}},
  ready(peer:string){for(const id of discoveries.values()){const proof=options.committed?.(id);if(proof){const {member,sourceKey,generation}=proof.entry;options.send(peer,JSON.stringify({type:'source-clip/1',source:{member,sourceKey,generation},payload:{type:'clip-hello'}}))}}for(const c of pool.attached()){c.room.ready(peer);c.stills.ready(peer);c.audio.ready(peer);c.captions.ready(peer)}},
  tick(){pool.trim();for(const c of [...storageRescan])if(!c.room.busy&&!storagePending.has(c))startStorage(c,true);for(const c of pool.attached()){c.room.tick();c.stills.tick();c.audio.tick();c.captions.tick()}},
  forgetPeer(peer:string){for(const [id,item] of delayedAudio)if(item.peer===peer)delayedAudio.delete(id);for(const [id,item] of delayedRenditions)if(item.peer===peer)delayedRenditions.delete(id);for(const c of contexts.values()){c.room.forgetPeer(peer);c.stills.forgetPeer(peer);c.audio.forgetPeer(peer);c.captions.forgetPeer(peer)}},
  directoryEntries(){return [...contexts.values()].flatMap(c=>c.room.directoryEntries().filter(e=>{
   const parent=c.room.parentForAsset(e.card.clipId);return !!parent&&admissions.has(parent)&&assetContext(e.card.clipId)===c;
  }))},
  confirmHolder(peer:string,id:string,hash:string){const c=assetContext(id),parent=c?.room.parentForAsset(id);if(c&&parent&&admissions.has(parent))c.room.confirmHolder(peer,id,hash)},
  list(){return [...contexts.values()].flatMap(c=>c.room.list())},
  firstReceivedAt(id:string){const admission=admissions.get(id);return admission&&contexts.get(key(admission))?.room.firstReceivedAt(id)},
  sourceFor(id:string){liveAdmissions();const a=admissions.get(id);return a?{member:a.member,sourceKey:a.sourceKey,generation:a.generation}:undefined},
  admission(id:string){liveAdmissions();const a=admissions.get(id);return a?{...a,verifiedComplete:find(id)?.room.has(id)===true}:undefined},
  has(id:string){return assetContext(id)?.room.has(id)??false},available(id:string){return assetContext(id)?.room.available(id)??0},
  canStageAsset(id:string){return assetContext(id)?.room.canStageAsset(id)??false},canResume(id:string){return find(id)?.room.canResume(id)??false},canResumeAsset(id:string){return assetContext(id)?.room.canResumeAsset(id)??false},discardResume(id?:string){if(id)find(id)?.room.discardResume(id);else for(const c of contexts.values())c.room.discardResume()},retainResumeFor(id:string){find(id)?.room.retainResumeFor(id)},
  parentForAsset(id:string){
   const c=assetContext(id);
   return c===null?null:c?.room.parentForAsset(id);
  },
  rendition(parentId:string){return find(parentId)?.room.rendition(parentId)},renditions(parentId:string){return find(parentId)?.room.renditions(parentId)??[]},representationCandidates(parentId:string){return find(parentId)?.room.representationCandidates(parentId)??[]},
  localRepresentationByHash(id:string,hash:string){return find(id)?.room.localRepresentationByHash(id,hash)},
  representation(id:string,preferSmall=false){return find(id)?.room.representation(id,preferSmall)},fallbackChild(id:string){return find(id)?.room.fallbackChild(id)},recoveryChild(id:string,criteria:DecodeRecoveryCriteria){return find(id)?.room.recoveryChild(id,criteria)},representationCurrent(id:string,card:ClipCard){return find(id)?.room.representationCurrent(id,card)??false},
  hasPlayable(id:string){return find(id)?.room.hasPlayable(id)??false},availablePlayable(id:string){return find(id)?.room.availablePlayable(id)??0},
  async readLocal(parentId:string,signal:AbortSignal,authorised:()=>boolean,transferId=parentId){
   const c=find(parentId),admission=admissions.get(parentId),attempt=epoch;
   const parent=c?.room.list().find(card=>card.clipId===parentId);
   const transfer=c?.room.localRepresentation(parentId,transferId);
   const valid=()=>!closed&&epoch===attempt&&Date.now()<options.expiresAtMs&&authorised()&&!!c&&!!parent&&!!admission&&
    admissions.get(parentId)===admission&&admission.expiresAtMs>Date.now()&&admission.signature===parent.signature&&
    key(admission)===key(c)&&c.room.list().some(card=>card===parent)&&
    !!transfer&&transfer.clipId===transferId&&c.room.representationCurrent(parentId,transfer);
   if(!c||!valid())throw Error('Local source clip unavailable');
   return c.room.readLocal(transferId,signal,valid);
  },
  localStillSnapshot(){return [...contexts.values()].flatMap(c=>c.stills.localSnapshot().flatMap(item=>{const a=admissions.get(item.parent.clipId);return a&&a.signature===item.parent.signature&&(!portableStills.has(stillId(item.card))||eligibleStill(c,item.card))?[{...item,source:{member:a.member,sourceKey:a.sourceKey,generation:a.generation}}]:[]}))},
  async restoreSavedStill(parent:ClipCard,card:ClipStillCard,bytes:Uint8Array,source:Source,authorised:()=>boolean){
   const attempt=epoch,storageAttempt=storageEpoch,id=parent.clipId,proof=options.committedStill?.(id,stillVariant(card)),parentProof=options.committed?.(id);
   // Legacy coordinators retain the previous, strictly live-source admission path.
   if(!proof||!parentProof){
    const c=find(id),admission=admissions.get(id);
    const live=()=>!!admission&&(admission.peerId==='self'?options.mayPublish(source,'',true):options.peers().includes(admission.peerId)&&options.mayPublish(source,admission.peerId,false));
    const valid=()=>epoch===attempt&&storageAttempt===storageEpoch&&storageWanted&&current()&&authorised()&&!!c&&!!admission&&admissions.get(id)===admission&&sameGrant(admission,source)&&admission.signature===parent.signature&&live()&&JSON.stringify(c.room.card(id))===JSON.stringify(parent)&&JSON.stringify(c.stills.list().find(x=>stillId(x)===stillId(card)))===JSON.stringify(card);
    if(!c||!valid())return false;try{await c.stills.restoreLocal(card,bytes,valid);return valid()&&c.stills.hasLocal(stillId(card))}catch{return false}
   }
   if(!sameGrant(proof.entry,source)||JSON.stringify(proof.entry)!==JSON.stringify(parentProof.entry)||!grantCurrent(source))return false;
   const cached=find(id);if(storageWanted&&authorised()&&cached&&cached.stills.objectAssociations(card.imageDescriptor.infoHash).some(row=>row.id===stillId(card))&&eligibleStill(cached,card))return true;
   const parentSnapshot=structuredClone(parent),imageSnapshot=structuredClone(card),proofSnapshot=JSON.stringify(proof.entry);
   const validProof=()=>{const latest=options.committedStill?.(id,stillVariant(card)),p=options.committed?.(id);return epoch===attempt&&storageAttempt===storageEpoch&&storageWanted&&current()&&authorised()&&grantCurrent(source)&&!!latest&&!!p&&latest.now<imageSnapshot.expiresAtMs&&JSON.stringify(latest.entry)===proofSnapshot&&JSON.stringify(p.entry)===proofSnapshot&&latest.stillSha256===proof.stillSha256};
   try{
    const validated=await validateCommittedPublisherCard(parentSnapshot,proof.entry,options.roomId,options.expiresAtMs,proof.now);validateClipStillCard(imageSnapshot,options.roomId,source.sourceKey,validated);const hash=await publisherStillDigest(imageSnapshot);
    if(!validProof()||hash!==proof.stillSha256)return false;
    let c=contexts.get(key(source));const owner=assetContext(id),old=admissions.get(id);
    if(owner===null||owner&&owner!==c||old&&(!sameGrant(old,source)||old.signature!==validated.signature))return false;
    if(!c){register(source,undefined,true);c=contexts.get(key(source))}if(!c||!pool.acquire(c)||!sameGrant(c,source))return false;
    const context=c;if(!context.stills.list().some(x=>stillId(x)===stillId(imageSnapshot))&&(assetRoom().count>=64||assetRoom().bytes+bytes.length>32*1024*1024))return false;if(!old)admissions.set(id,{...source,peerId:'',clipId:id,signature:validated.signature,expiresAtMs:validated.expiresAtMs});
    const admission=admissions.get(id)!;portable.set(id,{signature:validated.signature,hash:proof.entry.cardSha256});
    if(!context.room.restoreMetadata(validated,validProof)){if(!old)admissions.delete(id);portable.delete(id);return false}
    portableStills.set(stillId(imageSnapshot),{hash,card:JSON.stringify(imageSnapshot)});
    const valid=()=>validProof()&&admissions.get(id)===admission&&context.room.card(id)?.signature===validated.signature&&stillProof(validated,source,imageSnapshot,hash);
    await context.stills.restoreLocal(imageSnapshot,bytes,valid);if(!valid()||!eligibleStill(context,imageSnapshot)||!context.stills.hasLocal(stillId(imageSnapshot)))return false;
    void reconcileStoredCaptions();for(const peer of options.peers()){context.room.ready(peer);context.stills.ready(peer)}options.changed();queueMicrotask(replayDelayedStills);return true;
   }catch{return false}
  },
  clearLocalStills(){for(const c of contexts.values())c.stills.clearLocal()},
  localAudioSnapshot(){return [...contexts.values()].flatMap(c=>c.audio.localSnapshot().flatMap(item=>{const a=admissions.get(item.parent.clipId);return a&&a.signature===item.parent.signature&&(!portableAudio.has(item.parent.clipId)||eligibleAudio(c,item.parent.clipId))?[{...item,source:{member:a.member,sourceKey:a.sourceKey,generation:a.generation}}]:[]}))},
  savedAudioWritten(id:string){staleSavedAudio.delete(id)},
  savedAudioCandidate(id:string,sourceKey:string){
   if(!current())return;
   const proof=options.committedAudio?.(id),post=options.committed?.(id),admission=admissions.get(id);
   const c=admission&&contexts.get(key(admission));
   const retained=c?.audio.retainedCopy(id);
   if(proof&&post){
    if(!storageWanted||proof.entry.sourceKey!==sourceKey||!grantCurrent(proof.entry)||
      proof.now>=proof.entry.expiresAtMs||JSON.stringify(proof.entry)!==JSON.stringify(post.entry))return;
    const stale=staleSavedAudio.get(id);
    if(stale&&stale.retryAt>Date.now()&&stale.commitment===audioCommitment(proof))return;
    staleSavedAudio.delete(id);
    // A new commitment must independently admit the saved parent and audio.
    const cached=portableAudio.get(id);
    if(!c||!admission||!retained||!sameGrant(admission,proof.entry)||!cached||
       cached.card!==JSON.stringify(retained.card)||!eligible(retained.parent,admission)||
       !audioProof(retained.parent,admission,retained.card,cached.hash))return 'disk' as const;
   }else{
    if(!c||!admission||admission.sourceKey!==sourceKey||admission.expiresAtMs<=Date.now()||
      !(admission.peerId==='self'?options.mayPublish(admission,'',true):
        options.peers().includes(admission.peerId)&&options.mayPublish(admission,admission.peerId,false)))return;
    if(!retained)return c.audio.get(id)?'disk' as const:undefined;
   }
   if(!retained.seeded)return {parent:retained.parent,audio:retained.card,source:sourceOf(admission)};
  },
  async restoreSavedAudio(parent:ClipCard,card:import('./clip-audio-asset-contract').ClipAudioAssetCard,bytes:Uint8Array|undefined,source:Source,authorised:()=>boolean,update:AudioRestoreUpdate=mutation=>mutation(),invalidBytes?:()=>Promise<void>){
   const attempt=epoch,storageAttempt=storageEpoch,id=parent.clipId,proof=options.committedAudio?.(id),parentProof=options.committed?.(id);
   // Legacy coordinators retain the previous, strictly live-source admission path.
   if(!proof||!parentProof){
    const c=find(id),admission=admissions.get(id);
    const live=()=>!!admission&&(admission.peerId==='self'?options.mayPublish(source,'',true):options.peers().includes(admission.peerId)&&options.mayPublish(source,admission.peerId,false));
    const valid=()=>epoch===attempt&&storageAttempt===storageEpoch&&current()&&authorised()&&!!c&&!!admission&&admissions.get(id)===admission&&sameGrant(admission,source)&&admission.signature===parent.signature&&live()&&JSON.stringify(c.room.card(id))===JSON.stringify(parent)&&JSON.stringify(c.audio.get(id))===JSON.stringify(card);
    if(!c||!valid())return false;try{await c.audio.restoreLocal(card,bytes,valid,update,invalidBytes);return valid()}catch{return false}
   }
   if(JSON.stringify(proof.entry)!==JSON.stringify(parentProof.entry)||!grantCurrent(proof.entry))return false;
   const parentSnapshot=structuredClone(parent),audioSnapshot=structuredClone(card),proofSnapshot=JSON.stringify(proof.entry);
   const validProof=()=>{const latest=options.committedAudio?.(id),p=options.committed?.(id);return epoch===attempt&&storageAttempt===storageEpoch&&storageWanted&&current()&&authorised()&&grantCurrent(proof.entry)&&!!latest&&!!p&&latest.now<proof.entry.expiresAtMs&&JSON.stringify(latest.entry)===proofSnapshot&&JSON.stringify(p.entry)===proofSnapshot&&latest.audioSha256===proof.audioSha256};
   const staleRow=()=>{
    if(bytes&&validProof()){
     if(staleSavedAudio.size>=256)staleSavedAudio.delete(staleSavedAudio.keys().next().value!);
     staleSavedAudio.set(id,{commitment:audioCommitment(proof),retryAt:Date.now()+120000});
    }
    return false;
   };
   if(!sameGrant(proof.entry,source))return staleRow();
   try{
    let validated:ClipCard;
    try{validated=await validateCommittedPublisherCard(parentSnapshot,proof.entry,options.roomId,options.expiresAtMs,proof.now)}
    catch(error){if(error instanceof Error&&error.message==='Committed descriptor mismatch')return staleRow();throw error}
    const hash=await publisherAudioDigest(audioSnapshot);
    if(!validProof())return false;
    if(hash!==proof.audioSha256)return staleRow();
    staleSavedAudio.delete(id);
    const admitted=update(()=>{
     let c=contexts.get(key(source));const owner=assetContext(id),old=admissions.get(id);
     if(owner===null||owner&&owner!==c||old&&(!sameGrant(old,source)||old.signature!==validated.signature))return undefined;
     if(!c){register(source,undefined,true);c=contexts.get(key(source))}if(!c||!pool.acquire(c)||!sameGrant(c,source))return undefined;
     const context=c;if(!old)admissions.set(id,{...source,peerId:'',clipId:id,signature:validated.signature,expiresAtMs:validated.expiresAtMs});
     const admission=admissions.get(id)!;portable.set(id,{signature:validated.signature,hash:proof.entry.cardSha256});
     if(!context.room.restoreMetadata(validated,validProof)){if(!old)admissions.delete(id);portable.delete(id);return undefined}
     portableAudio.set(id,{hash,card:JSON.stringify(audioSnapshot)});
     return {context,admission};
    });
    if(!admitted)return false;
    const {context,admission}=admitted;
    const valid=()=>validProof()&&admissions.get(id)===admission&&context.room.card(id)?.signature===validated.signature&&audioProof(validated,source,audioSnapshot,hash);
    await context.audio.restoreLocal(audioSnapshot,bytes,valid,update,invalidBytes);if(!valid()||!eligibleAudio(context,id))return false;
    // In-memory reseeding already announces and notifies when the engine takes
    // the object. A full cache leaves the existing local playback state intact.
    if(bytes)update(()=>{void reconcileStoredCaptions();for(const peer of options.peers()){context.room.ready(peer);context.audio.ready(peer)}options.changed()});return true;
   }catch{return false}
  },
  audioHasLocal(id:string){const c=find(id);return !!c&&admittedAudioParent(c,id)&&(!portableAudio.has(id)||eligibleAudio(c,id))&&c.audio.hasLocal(id)},
  clearLocalAudio(){for(const c of contexts.values())c.audio.clearLocal()},
  async readLocalAudio(id:string,signal:AbortSignal,authorised:()=>boolean){
   const c=find(id),admission=admissions.get(id),attempt=epoch,parent=c?.room.list().find(card=>card.clipId===id);
   const valid=()=>epoch===attempt&&authorised()&&!!c&&admittedAudioParent(c,id)&&(!portableAudio.has(id)||eligibleAudio(c,id))&&admissions.get(id)===admission&&c.room.list().some(card=>card===parent);
   if(!c||!valid())throw Error('Local source audio unavailable');return c.audio.readLocal(id,signal,valid);
  },
  async download(id:string,signal:AbortSignal,onProgress?:Parameters<ReturnType<typeof createClipRoom>['download']>[2],localOnly=false,downloadOptions?:Parameters<ReturnType<typeof createClipRoom>['download']>[4]){
   const c=assetContext(id);if(!c||!pool.acquire(c))throw Error('Source clip unavailable');
   const parent=c.room.parentForAsset(id),card=parent&&c.room.localRepresentation(parent,id);
   if(!card)throw Error('Source clip unavailable');
   const attempt=epoch,signature=card.signature;
   if(storagePending.has(c)) await waitForStorage(c,signal);
   if(signal.aborted||epoch!==attempt||!current()||assetContext(id)!==c||c.room.parentForAsset(id)!==parent||c.room.localRepresentation(parent,id)?.signature!==signature)throw new DOMException('Clip cancelled','AbortError');
   const bytes=card.totalBytes+card.manifest.lengthBytes;
   const engine=options.engine,release=clipBudget.reserve(c.room.has(id)?0:Math.max(0,bytes-c.room.reservationFor(id)));
   try{const result=await c.room.download(id,signal,onProgress,localOnly,downloadOptions);await reconcileStoredCaptions();return result}
   finally{releaseAfterDigests(release,engine)}
  },
  async publish(source:Source,caption:string,objects:MediaInput[],duration:number,signal:AbortSignal,stillCurrent:()=>boolean=()=>true){const c=contexts.get(key(source));if(!c?.local||c.publishing||!sameGrant(c,source)||!options.mayPublish(source,'',true))throw Error('Publisher authorization unavailable');if(!pool.acquire(c))throw Error('Source transport unavailable');const valid=()=>current()&&stillCurrent()&&sameGrant(c,source)&&options.mayPublish(source,'',true),engine=options.engine,release=clipBudget.reserve(objects.reduce((n,x)=>n+x.bytes.length,65536));c.publishing=source;try{return await c.room.publish(caption,objects,duration,signal,valid)}finally{releaseAfterDigests(release,engine);if(c.publishing===source)c.publishing=undefined}},
  async publishRendition(source:Source,parent:ClipCard,objects:MediaInput[],durationMs:number,signal:AbortSignal,valid:()=>boolean,profile?:VideoLadderProfile){
   const c=contexts.get(key(source)),admission=admissions.get(parent.clipId);
   const allowed=()=>current()&&!!c?.local&&sameGrant(c,source)&&!!admission&&admissions.get(parent.clipId)===admission&&
    sameGrant(admission,source)&&admission.signature===parent.signature&&options.mayPublish(source,'',true)&&valid();
   if(!c||!allowed())throw Error('Publisher authorization unavailable');
   if(!pool.acquire(c))throw Error('Source transport unavailable');
   const engine=options.engine,release=clipBudget.reserve(objects.reduce((n,x)=>n+x.bytes.length,65536));
   try{return await c.room.publishRendition(parent,objects,durationMs,signal,allowed,profile)}
   finally{releaseAfterDigests(release,engine)}
  },
  exportCan(binding:ExportBinding){const c=find(stillParentId(binding.postId)),a=admissions.get(stillParentId(binding.postId));return !!c&&!!a&&sameGrant(a,sourceOf(c))&&binding.sourceKey===c.sourceKey&&!!options.resolveExport?.(binding)&&c.exports.canExport(binding)},
  exportLocalConsent(binding:ExportBinding){
   const c=find(stillParentId(binding.postId)),a=admissions.get(stillParentId(binding.postId));
   if(!c?.local||binding.sourceKey!==c.sourceKey)return;
   const source=sourceOf(c);
   return current()&&!!a&&sameGrant(a,source)&&!!options.resolveExport?.(binding)&&options.mayPublish(source,'',true)&&!!options.exportConsent?.(source);
  },
  exportRequest(binding:ExportBinding){const c=find(stillParentId(binding.postId)),a=admissions.get(stillParentId(binding.postId));if(!c||!a||!sameGrant(a,sourceOf(c))||binding.sourceKey!==c.sourceKey||!options.resolveExport?.(binding))return false;if(c.local)return c.exports.issueLocal(binding);const peer=options.publisherPeer?.(sourceOf(c));return !!peer&&c.exports.request(peer,binding)},
  async revokeLocalExports(){return (await Promise.all([...contexts.values()].filter(c=>c.local).map(c=>c.exports.revokeAll()))).every(Boolean)},
  captionFor(card:ClipCard):ClipCaptionReading{
   const attempt=epoch,c=[...contexts.values()].find(context=>context.sourceKey===card.sourceKey);
   if(!c||card.roomId!==options.roomId)return {};
   const view=c.captions.readFor(card.clipId);if(epoch!==attempt)return {};
   if(view.caption&&restoredCaptions.has(card.clipId)){const a=admissions.get(card.clipId);if(!a||!eligibleCaption(view.caption,a))delete view.caption}
   const parent=c.room.card(card.clipId),parents=new Map(parent?[[parent.clipId,parent]]:[]);
   if(!current()||!recognitionVisible(c,card.clipId,parents)){delete view.recognition;delete view.passages}
   return epoch===attempt?view:{};
  },
  captions(){return [...contexts.values()].flatMap(c=>c.captions.list().filter(entry=>{if(!restoredCaptions.has(entry.clipId))return true;const a=admissions.get(entry.clipId);return !!a&&eligibleCaption(entry,a)}))},
  recognitions(){
   return current()?[...contexts.values()].flatMap(c=>c.captions.recognitions().filter(e=>recognitionVisible(c,e.clipId))):[];
  },
  passages(){
   return current()?[...contexts.values()].flatMap(c=>c.captions.passages().filter(e=>recognitionVisible(c,e.primary.clipId))):[];
  },
  publishRecognition(source:Source,card:ClipCard,proof:ClipAudioProof,valid:()=>boolean){
   const c=contexts.get(key(source));
   const allowed=()=>current()&&!!c&&c.local&&sameGrant(c,source)&&recognitionVisible(c,card.clipId)&&valid();
   if(!c||!allowed()||!hasRecognitionSlot(c,card.clipId))return false;
   return c.captions.publishRecognition(card,proof,allowed);
  },
  publishPassages(source:Source,card:ClipCard,primary:ClipAudioProof,secondary:ClipAudioProof,valid:()=>boolean){
   const c=contexts.get(key(source));
   const allowed=()=>current()&&!!c&&c.local&&sameGrant(c,source)&&recognitionVisible(c,card.clipId)&&valid();
   if(!c||!allowed()||!c.captions.recognitions().some(e=>e.clipId===card.clipId&&JSON.stringify(e)===JSON.stringify(primary)))return false;
   return c.captions.publishPassages(card,primary,secondary,allowed);
  },
  async publishCaption(source:Source,card:ClipCard,result:CommentaryResult,proofs:ClipAudioProof[],valid:()=>boolean){const c=contexts.get(key(source));const currentGrant=()=>current()&&!!c&&c.local&&sameGrant(c,source)&&options.mayPublish(source,'',true)&&valid();if(!c||!currentGrant()||!admissions.get(card.clipId)||!sameGrant(admissions.get(card.clipId)!,source))throw Error('Publisher authorization unavailable');if([...contexts.values()].reduce((n,x)=>n+x.captions.list().length,0)+captionReservations>=64)throw Error('Shared caption budget full');captionReservations++;try{return await c.captions.publish(card,result,proofs,currentGrant)}finally{captionReservations--}},
  async audioInput(id:string,signal:AbortSignal){const c=find(id);if(!c||!pool.acquire(c))throw Error('Source clip unavailable');const card=c.room.list().find(x=>x.clipId===id)!;const engine=options.engine,release=clipBudget.reserve(c.room.has(id)?0:Math.max(0,card.totalBytes+card.manifest.lengthBytes-c.room.reservationFor(id)));try{return await c.room.audioInput(id,signal)}finally{releaseAfterDigests(release,engine)}},
  async publishStill(source:Source,card:ClipCard,input:Parameters<ReturnType<typeof createClipStillRoom>['publish']>[1],signal:AbortSignal,valid:()=>boolean,isExtra=false){const c=contexts.get(key(source));const currentGrant=()=>current()&&!!c&&c.local&&sameGrant(c,source)&&options.mayPublish(source,'',true)&&valid();if(!c||!currentGrant()||admissions.get(card.clipId)?.generation!==source.generation)throw Error('Publisher authorization unavailable');const release=reserveAsset(input.bytes.length);try{return await c.stills.publish(card,input,signal,currentGrant,isExtra)}finally{release()}},
  async publishAudio(source:Source,card:ClipCard,input:Parameters<ReturnType<typeof createClipAudioAssets>['publish']>[1],signal:AbortSignal,valid:()=>boolean){const c=contexts.get(key(source));const currentGrant=()=>current()&&!!c&&c.local&&sameGrant(c,source)&&options.mayPublish(source,'',true)&&valid();if(!c||!currentGrant()||admissions.get(card.clipId)?.generation!==source.generation)throw Error('Publisher authorization unavailable');const release=reserveAsset(input.bytes.length);try{return await c.audio.publish(card,input,signal,currentGrant)}finally{release()}},
  images(){return [...contexts.values()].flatMap(c=>c.stills.list().filter(card=>imageAllowed(c,card)))},
  imageHas(id:string){const c=find(stillParentId(id)),card=c?.stills.list().find(x=>stillId(x)===id);return !!c&&!!card&&imageAllowed(c,card)&&c.stills.has(id)},
  imageHasLocal(id:string){const c=find(stillParentId(id)),card=c?.stills.list().find(x=>stillId(x)===id);return !!c&&!!card&&imageAllowed(c,card)&&c.stills.hasLocal(id)},
  imageAvailable(id:string){const c=find(stillParentId(id)),card=c?.stills.list().find(x=>stillId(x)===id);return c&&card&&imageAllowed(c,card)?c.stills.available(id):0},
  async imageDownload(id:string,signal:AbortSignal,localOnly=false){
   const c=find(stillParentId(id)),card=c?.stills.list().find(x=>stillId(x)===id),attempt=epoch;
   const valid=()=>epoch===attempt&&!!c&&!!card&&imageAllowed(c,card)&&c.stills.list().includes(card);
   if(!c||!valid()||!pool.acquire(c))throw Error('Source picture unavailable');const result=await c.stills.download(id,signal,localOnly,valid);if(!valid())throw Error('Source picture unavailable');return result;
  },
  audios(){return [...contexts.values()].flatMap(c=>c.audio.list().filter(card=>admittedAudioParent(c,card.clipId)&&(!portableAudio.has(card.clipId)||eligibleAudio(c,card.clipId))))},audioHas(id:string){const c=find(id);return !!c&&(!portableAudio.has(id)||eligibleAudio(c,id))&&c.audio.has(id)},audioAvailable(id:string){const c=find(id);return c&&(!portableAudio.has(id)||eligibleAudio(c,id))?c.audio.available(id):0},async audioDownload(id:string,signal:AbortSignal,localOnly=false){const c=find(id),attempt=epoch;if(!c||!pool.acquire(c)||portableAudio.has(id)&&!eligibleAudio(c,id))throw Error('Source audio unavailable');const result=await c.audio.download(id,signal,localOnly);if(attempt!==epoch||portableAudio.has(id)&&!eligibleAudio(c,id))throw Error('Source audio unavailable');return result},
  clipAssociations(hash:string){
   if(!current())return [];
   return [...contexts.values()].filter(c=>(c.local||options.canForward())&&roomHashAllowed(c,hash)).flatMap(c=>c.room.clipAssociations(hash));
  },
  hasOtherServableObject(hash:string){
   return current()&&[...contexts.values()].some(c=>(c.local||options.canForward())&&(c.stills.canServeHash(hash)&&stillHashAllowed(c,hash)||c.audio.canServeHash(hash)&&audioHashAllowed(c,hash)));
  },
  canServeHash(hash:string){if(!current())return false;return [...contexts.values()].some(c=>(c.local||options.canForward())&&(c.room.ownsObject(hash)||c.stills.ownsObject(hash)||c.audio.ownsObject(hash))&&pool.acquire(c)&&(c.room.canServeHash(hash)&&roomHashAllowed(c,hash)||c.stills.canServeHash(hash)&&stillHashAllowed(c,hash)||c.audio.canServeHash(hash)&&audioHashAllowed(c,hash)))},
  async authorizeObject(hash:string){if(!current())return false;for(const c of contexts.values())if((c.local||options.canForward())&&(c.room.ownsObject(hash)||c.stills.ownsObject(hash)||c.audio.ownsObject(hash))&&pool.acquire(c)){if(c.room.canServeHash(hash)&&roomHashAllowed(c,hash)&&await c.room.authorizeObject(hash)&&roomHashAllowed(c,hash))return true;if(c.stills.canServeHash(hash)&&stillHashAllowed(c,hash)&&await c.stills.authorizeObject(hash)&&stillHashAllowed(c,hash))return true;if(c.audio.canServeHash(hash)&&audioHashAllowed(c,hash)&&await c.audio.authorizeObject(hash)&&audioHashAllowed(c,hash))return true};return false},
  async loadObject(hash:string){if(!current())return undefined;for(const c of contexts.values())if((c.local||options.canForward())&&(c.room.ownsObject(hash)||c.stills.ownsObject(hash))&&pool.acquire(c)){for(const room of [c.room,c.stills])if(room.canServeHash(hash)&&(room===c.room?roomHashAllowed(c,hash):stillHashAllowed(c,hash))){const result=await room.loadObject(hash);if(result&&(room===c.room?roomHashAllowed(c,hash):stillHashAllowed(c,hash)))return result}}return undefined},
  hasLocalPublisher(){return [...contexts.values()].some(c=>c.local)},
  ownsObject(hash:string){return [...contexts.values()].some(c=>c.room.ownsObject(hash)||c.stills.ownsObject(hash)||c.audio.ownsObject(hash))},
  // Capture shares its own source room with publication and serving. Unrelated
  // source reads use separate rooms; shared byte reservations remain enforced.
  captureCapacity(source:Source|undefined){const c=source&&contexts.get(key(source));return {used:[...contexts.values()].reduce((n,x)=>n+x.room.used,0),count:[...contexts.values()].reduce((n,x)=>n+x.room.list().length,0),busy:!c||!c.local||!sameGrant(c,source!)||!!c.publishing||c.room.busy}},
  get used(){return [...contexts.values()].reduce((n,c)=>n+c.room.used,0)},get busy(){return [...contexts.values()].some(c=>c.room.busy)},
  clear(){cancelStorageWaiters();closed=true;epoch++;storageWanted=false;storageEpoch++;if(helloTimer)clearTimeout(helloTimer);helloTimer=undefined;waitingHellos.clear();pool.clear();for(const c of contexts.values()){c.stills.clear();c.audio.clear();c.captions.clear();c.exports.detach();c.room.clear()}contexts.clear();admissions.clear();portable.clear();portableCaptions.clear();portableRenditions.clear();pendingRenditions.clear();delayedRenditions.clear();portableAudio.clear();pendingAudio.clear();delayedAudio.clear();portableStills.clear();pendingStills.clear();delayedStills.clear();renditionStorageIndex.clear();storageCards.clear();restoredCaptions.clear();pendingCaptions.clear();discoveries.clear();pendingRetained.clear();pendingHaves.clear()}
 };
}

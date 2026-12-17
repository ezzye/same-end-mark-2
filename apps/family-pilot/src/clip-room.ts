import {earliestReceipt} from './post-receipt-time';
import {openSocialFeedDisk,deleteSocialFeedDisk,type SocialPostRecord} from './social-feed-disk';
import {LEGACY_CLIP_LIFETIME_MS,CLIP_MAX_OBJECTS,CLIP_MANIFEST_MIME,signClipCard,validateClipCard,validateClipManifest,type ClipCard,type ClipManifest} from './clip-contract';
import {randomKey} from './authority';
import {signClipRenditionCard,validateClipRenditionCard,validateClipRenditionManifest,type ClipRenditionCard,type VideoLadderProfile,VIDEO_LADDER_LIMITS} from './clip-rendition-contract';
import {CLIP_ROOM_CARD_LIMIT, CLIP_ROOM_RETAINED_BYTES, CLIP_INVENTORY_CHUNK, CLIP_AVAILABILITY_TTL_MS, CLIP_INVENTORY_REFRESH_MS} from './clip-policy';
import {createClipDisk} from './clip-disk';
import {deleteClipStorage} from './clip-storage';
import {verifyObjectBytes} from './object-integrity';
import {createClipResumePool} from './clip-resume-pool';
import {cheaperSmallClip} from './clip-fallback-policy';
import {isAudioSafetyHold,isClipReconnect,isAutomaticClipTimeout,isManualClipStall,isClipResumableError} from './audio-safety-cancellation';
import {PeerFetchTimeout,PeerFetchUnavailable,PartialSupplierUnresponsive} from './peer-fetch-errors';
import {fetchFromFragmentSuppliers} from './fragment-fetch';
import type {MediaInput,ObjectDescriptor,PeerEngine} from './contracts';
const encoder=new TextEncoder(), decoder=new TextDecoder('utf-8',{fatal:true});
export type PendingClipCaption={text:string;current:()=>boolean;committed?:()=>void};
export type ClipDownloadOptions={deliberate?:boolean;startupFirst?:boolean;onVerifiedFragment?:(bytes:Uint8Array,index:number,descriptor:ObjectDescriptor)=>void};
export type ClipProgress={clipId:string;verifiedBytes:number;totalBytes:number;source:'peer'|'local';remoteVerifiedBytes?:number};
type Stored={card:ClipCard;items:{descriptor:ObjectDescriptor;bytes:Uint8Array}[]};
type HolderClaim={wall:number;mono:number;direct?:{link?:object};trackerLink?:object};
type Context={selfId?:string;holderObserved?:(card:ClipCard,peer:string,via:'peer'|'tracker')=>void;roomId:string;sourceKey:string;storageOwnerKey?:string;mediaOnlyStorage?:boolean;acceptStored?:(card:ClipCard,family?:import('./clip-storage').DiskHeader['family'])=>Promise<boolean>;engine:PeerEngine;privateKey?:CryptoKey;current:()=>boolean;peers:()=>string[];send:(id:string,raw:string)=>boolean;canForward:()=>boolean;canOfferPost?:(id:string)=>boolean;changed:()=>void;storageStatus?:(message:string)=>void;maxExpiresAtMs?:number;preferredClipIds?:()=>readonly string[];protectedClipIds?:()=>readonly string[];protectedMetadataClipIds?:()=>readonly string[];keepObject?:(hash:string)=>boolean;proofs?:(id:string)=>Pick<SocialPostRecord,'stills'|'audio'|'caption'|'recognition'|'passages'|'position'>;restoreProofs?:(record:SocialPostRecord)=>void};
function withinRoomDeadline(card: ClipCard, c: Context) {
 return c.maxExpiresAtMs === undefined || card.expiresAtMs <= c.maxExpiresAtMs;
}
class RenditionFamilyMap {
 private children = new Map<string,ClipRenditionCard>();
 get size(){return this.children.size}
 all(parent:string){return [...this.children.values()].filter(x=>x.parentClipId===parent)}
 get(parent:string){const rows=this.all(parent);return rows.find(x=>x.version==='semk2-clip-rendition/1')??rows.find(x=>x.version==='semk2-clip-rendition/2'&&x.profile.name==='small')??rows[0]}
 byChild(id:string){return this.children.get(id)}
 slot(parent:string,slot:string){return this.all(parent).find(x=>(x.version==='semk2-clip-rendition/1'?'small':x.profile.name)===slot)}
 has(parent:string){return !!this.get(parent)}
 set(parent:string,entry:ClipRenditionCard){if(parent!==entry.parentClipId||this.slot(parent,entry.version==='semk2-clip-rendition/1'?'small':entry.profile.name)||this.children.has(entry.child.clipId)||this.all(parent).length>=3)throw Error('Rendition family conflict');this.children.set(entry.child.clipId,entry);return this}
 deleteChild(id:string){return this.children.delete(id)}
 delete(parent:string){for(const x of this.all(parent))this.children.delete(x.child.clipId)}
 clear(){this.children.clear()}
 values(){return this.children.values()}
 *entries():IterableIterator<[string,ClipRenditionCard]>{for(const x of this.children.values())yield [x.parentClipId,x]}
 [Symbol.iterator](){return this.entries()}
}
export type DecodeRecoveryCriteria={
 failed:ClipCard;
 localOnly:boolean;
 eligible:(child:ClipCard,profile?:VideoLadderProfile)=>boolean;
};
export function createClipRoom(added?:(card:ClipCard,via?:'peer'|'tracker')=>void){
 const resume=createClipResumePool(CLIP_ROOM_RETAINED_BYTES,5*60*1000);let resumeRoom='';
 const resumeIdentity=(card:ClipCard)=>{const parentId=childParents.get(card.clipId);return parentId?JSON.stringify([renditions.get(parentId)?.parentSignature,card]):JSON.stringify(card)};
 function rememberReceipt(id:string,time:number|null|undefined){
  const earliest=earliestReceipt(receivedAt.get(id),time);
  if(earliest!==undefined)receivedAt.set(id,earliest);
 }
 const emitAdded=(card:ClipCard,via?:'peer'|'tracker',time:number|null=Date.now())=>{rememberReceipt(card.clipId,time);try{added?.(card,via)}catch{/* Rendering observers cannot undo an accepted clip. */}};
 let offerPolicy:Context['canOfferPost'];
 let ctx:Context|undefined,version=0,busy=false;const disk=createClipDisk();let feed:Awaited<ReturnType<typeof openSocialFeedDisk>>|undefined;let pieceWrites=0,restoringPosts=false,storageEpoch=0;let postStorageFailure:'blocked'|'unavailable'|undefined;const receivedAt=new Map<string,number>();
 // Retire only the exact local post displaced when a replacement can be
 // saved. A failed write leaves both the old context and this retry intact.
 const displacedPosts=new Map<string,ClipCard>();
 function persistPost(id:string){
  const c=ctx,store=feed,card=cards.get(id);
  if(!c||!store||!card||!c.current()||restoringPosts)return;
  displacedPosts.delete(id);
  const displaced=[...displacedPosts.values()];
  const proofs=c.proofs?.(id)??{stills:[]};
  const record:SocialPostRecord={version:'same-end-local-post/1',parent:card,rendition:renditions.all(id).find(x=>x.version==='semk2-clip-rendition/1'),renditions:renditions.all(id).filter(x=>x.version==='semk2-clip-rendition/2'),...proofs,captureSession:null,sourceOrder:null,eventTime:null,receivedAtMs:receivedAt.get(id)??null};
  void store.savePost(record,displaced).then(()=>{
   if(feed!==store)return;
   for(const victim of displaced)if(displacedPosts.get(victim.clipId)===victim)displacedPosts.delete(victim.clipId);
  }).catch(error=>{
   if(ctx===c&&feed===store)c.storageStatus?.(error instanceof Error&&error.message==='Saved post limit reached'
    ?'This browser has reached the saved post limit. New post details are available only in this page.'
    :'Post context could not be saved. It remains available in this page.');
  });
 }
const syncing=new Map<string,symbol>(), restoreAnnouncements=new Map<string,Set<string>>(), lastSync=new Map<string,{wall:number;mono:number}>();const diskOnly=new Set<string>(), evictedDiskCards=new Map<string,number>();const cards=new Map<string,ClipCard>(),stored=new Map<string,Stored>(),availability=new Map<string,Map<string,HolderClaim>>(), pins=new Map<string,Set<symbol>>();let used=0, lastRefresh: {wall:number;mono:number}|undefined;
 // Partial ownership exists only while the download holds its bounded reservation.
 const fragments=new Map<string,{card:ClipCard;indices:Map<number,ObjectDescriptor>;live:()=>boolean}>();
 const fragmentClaims=new Map<string,Map<string,{indices:Set<number>;at:ReturnType<typeof stamp>}>>();
 const fragmentTransfer={partialObjects:0,partialBytes:0,fallbackObjects:0,fallbackBytes:0};
 const fragmentRates=new Map<string,{at:number;count:number}>();
 const partialAllowed=(id:string,hash?:string)=>{const c=ctx,f=fragments.get(id);return !!c&&c.current()&&c.canForward()&&canOffer(id)&&!!f&&f.live()&&asset(id)===f.card&&f.card.expiresAtMs>Date.now()&&[...f.indices.values()].some(d=>(!hash||d.infoHash===hash)&&c.engine.has(d.infoHash))};
 const fragmentMessage=(id:string)=>{const f=fragments.get(id),c=ctx;if(!f||!c||!partialAllowed(id))return;const indices=[...f.indices].filter(([,d])=>c.engine.has(d.infoHash)).map(([i])=>i).sort((a,b)=>a-b);if(indices.length)return {type:'clip-fragments',clipId:id,manifestSha256:f.card.manifest.sha256,indices}};
 const announceFragments=(id:string,peer?:string)=>{const m=fragmentMessage(id);if(m){if(peer)send(peer,m);else broadcast(m)}};
 const clearFragments=(id:string)=>{fragments.delete(id)};
 const renditions=new RenditionFamilyMap(),childParents=new Map<string,string>(),renditionPeers=new Set<string>(),ladderPeers=new Set<string>(),ladderHello=new Set<string>(),helloSent=new Set<string>(),helloAnswered=new Set<string>();
 const ladderAttempts=new Map<string,{at:number;count:number}>();
 const PARENT_RETRY_INTERVAL_MS=3000, PARENT_RETRY_WINDOW_MS=45000, PARENT_RETRY_LIMIT=3;
 type ParentRetry={card:ClipCard;attempts:number;nextAt:number|null;startedAt:number};
 const parentRetries=new Map<string,Map<string,ParentRetry>>();
 const negotiationRetries=new Map<string,Map<string,{nextAt:number|null}>>(), negotiationAttempts=new Map<string,Map<string,number>>(), awaitingAck=new Set<string>();
 const asset=(id:string)=>cards.get(id)??renditions.byChild(id)?.child;
 const family=(id:string)=>childParents.get(id)??id;
 const canOffer=(id:string)=>!offerPolicy||!!ctx?.current()&&offerPolicy(family(id));
 const familyCards=(id:string)=>{const parentId=family(id),parent=cards.get(parentId);return [parent,...renditions.all(parentId).map(x=>x.child)].filter((x):x is ClipCard=>!!x)};
 const familyHasResume=(id:string)=>familyCards(id).some(card=>!!resume.find(resumeIdentity(card)));
 const clearAssetResume=(card:ClipCard)=>resume.find(resumeIdentity(card))?.clear();
 const resumeFamily=(card:ClipCard)=>{const parent=cards.get(childParents.get(card.clipId)??card.clipId);if(!parent)throw Error("Clip parent unavailable");return JSON.stringify([parent.roomId,parent.sourceKey,parent.clipId,parent.signature])};
 const check=(c:Context,v:number)=>{if(ctx!==c||v!==version||!c.current())throw new DOMException('Clip cancelled','AbortError')};
 // Enrichment already coalesces reads; permit one bounded waiter behind a room
 // operation, while keeping the same single owner through manifest verification.
 let idleWaiter:{wake:()=>void;cancel:()=>void}|undefined;
 function finishBusy(c:Context,v:number){
  if(ctx!==c||version!==v)return;
  if(downloadOwner?.version===v&&c.engine.whenDigestsSettled)downloadOwner.draining=true;
  busy=false;if(!roomBusy()){const waiter=idleWaiter;idleWaiter=undefined;waiter?.wake()}notify();
 }
 function cancelIdleWaiter(){const waiter=idleWaiter;idleWaiter=undefined;waiter?.cancel()}
 function waitForIdle(c:Context,v:number,id:string,signal:AbortSignal,started:{wall:number;mono:number}):Promise<void>{
  check(c,v);if(signal.aborted)throw new DOMException('Clip cancelled','AbortError');
  const card=cards.get(id);if(!card||card.expiresAtMs<=Date.now())throw Error('Clip expired');
  const remaining=30000-elapsed(started);
  if(remaining<=0)throw Error('Clip preparation timed out waiting for the current operation');
  if(idleWaiter)throw Error('Clip enrichment waiter limit reached');
  return new Promise((resolve,reject)=>{
   let finished=false;let timer:ReturnType<typeof setTimeout>;
   const finish=(error?:Error)=>{if(finished)return;finished=true;clearTimeout(timer);signal.removeEventListener('abort',onAbort);if(idleWaiter===waiter)idleWaiter=undefined;error?reject(error):resolve()};
   const onAbort=()=>finish(new DOMException('Clip cancelled','AbortError'));
   const waiter={wake:()=>finish(),cancel:onAbort};idleWaiter=waiter;
   signal.addEventListener('abort',onAbort,{once:true});
   timer=setTimeout(()=>finish(Error('Clip preparation timed out waiting for the current operation')),Math.max(1,Math.min(remaining,card.expiresAtMs-Date.now())));
   if(signal.aborted)onAbort();
  });
 }

 const stamp=()=>({wall:Date.now(),mono:typeof performance==='undefined'?Date.now():performance.now()});
 const elapsed=(from:{wall:number;mono:number},to=stamp())=>Math.max(0,to.wall-from.wall,to.mono-from.mono);
 const protectedIds=()=>{const ids=new Set([...pins.keys(),...disk.pinnedIds(),...(ctx?.protectedClipIds?.()||[])]);for(const id of [...ids]){const parent=family(id);ids.add(parent);for(const e of renditions.all(parent))ids.add(e.child.clipId)}for(const [parent,envelope] of renditions)if(familyHasResume(parent)){ids.add(parent);ids.add(envelope.child.clipId)}return ids};
 const hasLocal=(id:string)=>stored.has(id)||disk.has(id);
 const referenced=(hash:string)=>[...stored.values()].some(item=>item.items.some(part=>part.descriptor.infoHash===hash))||!!ctx?.keepObject?.(hash);
 const dropHashes=(hashes:string[],retain:ReadonlySet<string>=new Set())=>{for(const hash of hashes)if(!retain.has(hash)&&!referenced(hash))ctx?.engine.drop(hash)};
 // One download owns this room's transfer slot. A fresh inventory message
 // can wake it after a supplier disconnects, including between media objects.
 let holderChanged:(()=>void)|undefined;
 function waitForHolder(ready:()=>boolean,signal:AbortSignal,started:ReturnType<typeof stamp>,limit:number):Promise<boolean>{
  if(limit<=0||signal.aborted)return Promise.resolve(false);
  return new Promise(resolve=>{
   const finish=(offered:boolean)=>{
    clearTimeout(timer);
    signal.removeEventListener('abort',cancel);
    if(holderChanged===changed)holderChanged=undefined;
    resolve(offered);
   };
   const cancel=()=>finish(false);
   const changed=()=>{
    if(signal.aborted||elapsed(started)>=limit)cancel();
    else if(ready())finish(true);
   };
   const timer=setTimeout(cancel,Math.max(0,limit-elapsed(started)));
   holderChanged=changed;
   signal.addEventListener('abort',cancel,{once:true});
   changed();
  });
 }
 const notify=()=>{holderChanged?.();try{ctx?.changed()}catch{/* An observer cannot undo an accepted clip. */}};
 const send=(id:string,value:unknown)=>{const raw=JSON.stringify(value);return encoder.encode(raw).length<=4096 && (!ctx?.canOfferPost||canSend(id,raw)) && ctx?.send(id,raw)===true};
 const retryClock=()=>{try{const t=performance.now();return Number.isFinite(t)&&t>=0?t:undefined}catch{return undefined}};
 const deferNegotiation=(peer:string,type:string)=>{const c=ctx;if(!c?.current()||!c.peers().includes(peer)||!(type==='clip-rendition-hello'&&helloSent.has(peer)||type==='clip-rendition-ack'&&helloAnswered.has(peer)))return;const t=retryClock(),byType=negotiationRetries.get(peer)??new Map();byType.set(type,{nextAt:t===undefined?null:t+3000});negotiationRetries.set(peer,byType)};
 const sendNegotiation=(peer:string,type:string)=>{const c=ctx,v=version,t=retryClock(),attempts=negotiationAttempts.get(peer)??new Map<string,number>();if(t!==undefined){attempts.set(type,t);negotiationAttempts.set(peer,attempts)}if(type==='clip-rendition-hello')awaitingAck.add(peer);const sent=send(peer,{type});if(ctx===c&&version===v){if(!sent)deferNegotiation(peer,type);else if(type==='clip-rendition-ack'&&renditionPeers.has(peer)){syncing.delete(peer);void announce(peer).catch(()=>{})}}};
 // Re-ready can follow a queue discard. Duplicate hellos receive a paced ack so
 // both sides can recover even when only one side noticed the interruption.
 const repeatNegotiation=(peer:string,type:string)=>{const t=retryClock(),previous=negotiationAttempts.get(peer)?.get(type);if(t===undefined||previous!==undefined&&t<previous+3000){deferNegotiation(peer,type);return}sendNegotiation(peer,type)};
 // Queue admission is not delivery. Keep the allowance after admission so a
 // later queue expiry cannot replenish it; duplicate expiries coalesce.
 function deferParent(peer:string,card:ClipCard){
  const c=ctx,t=retryClock();
  if(!c?.current()||!c.peers().includes(peer)||cards.get(card.clipId)!==card||card.expiresAtMs<=Date.now()||t===undefined)return;
  let pending=parentRetries.get(peer);
  if(!pending){
   pending=new Map();parentRetries.set(peer,pending);
  }
  const prior=pending.get(card.clipId);
  if(prior){
   if(prior.card===card&&prior.attempts<PARENT_RETRY_LIMIT&&prior.nextAt===null)prior.nextAt=t+PARENT_RETRY_INTERVAL_MS;
   return;
  }
  if(pending.size<CLIP_ROOM_CARD_LIMIT)pending.set(card.clipId,{card,attempts:0,nextAt:t+PARENT_RETRY_INTERVAL_MS,startedAt:t});
 }
 function queueExpired(peer:string,raw:string){
  try{
   const m=JSON.parse(raw);
   if(Object.keys(m).length===1)deferNegotiation(peer,m.type);
   else if(m.type==='clip-card'){
    const card=cards.get(m.clipId);
    if(card&&JSON.stringify(card)===raw&&canSend(peer,raw))deferParent(peer,card);
   }else if(m.type==='clip-rendition-card'&&canSend(peer,raw)){
    const card=cards.get(m.parentClipId);
    if(card)deferParent(peer,card);
   }
  }catch{/* Ignore malformed or untrusted queue reports. */}
 }
 const broadcast=(value:unknown)=>{for(const id of ctx?.peers()||[])send(id,value)};
 const chunks=(ids:string[],fn:(ids:string[])=>void)=>{for(let i=0;i<ids.length;i+=CLIP_INVENTORY_CHUNK)fn(ids.slice(i,i+CLIP_INVENTORY_CHUNK))};
 function withdraw(ids:string[]){chunks(ids,part=>broadcast({type:'clip-withdraw',clipIds:part}))}
 function renditionBroadcast(value:unknown){for(const peer of ctx?.peers()||[])if(renditionPeers.has(peer)&&(!(value as ClipRenditionCard)?.version?.endsWith('/2')||ladderPeers.has(peer)))send(peer,value)}
 function removeMemory(id:string,retain:ReadonlySet<string>=new Set()){
  const old=stored.get(id);if(!old)return;
  stored.delete(id);used-=old.items.reduce((n,x)=>n+x.bytes.length,0);
  dropHashes(old.items.map(x=>x.descriptor.infoHash),retain);
  if(!hasLocal(id)){if(childParents.has(id))renditionBroadcast({type:'clip-rendition-withdraw',clipIds:[id]});else withdraw([id])}
 }
 function removeRendition(parentId:string,retain:ReadonlySet<string>=new Set(),childId?:string){for(const entry of renditions.all(parentId)){const id=entry.child.clipId;if(childId&&id!==childId)continue;const had=stored.has(id);if(!disk.forget(id))continue;clearAssetResume(entry.child);removeMemory(id,retain);renditions.deleteChild(id);childParents.delete(id);for(const set of availability.values())set.delete(id);if(!had)renditionBroadcast({type:'clip-rendition-withdraw',clipIds:[id]})}}
 function purge(){
  resume.purge();disk.expire();const now=Date.now(),clock=stamp();for(const [id,expires] of evictedDiskCards)if(expires<=now)evictedDiskCards.delete(id);
  for(const [id,card] of cards)if(card.expiresAtMs<=now){clearAssetResume(card);removeRendition(id);cards.delete(id);receivedAt.delete(id);removeMemory(id);diskOnly.delete(id);for(const set of availability.values())set.delete(id)}
  for(const [peer,claims] of fragmentClaims){for(const [id,claim] of claims)if(!asset(id)||elapsed(claim.at,clock)>=CLIP_AVAILABILITY_TTL_MS)claims.delete(id);if(!claims.size)fragmentClaims.delete(peer)}
  for(const [peer,claims] of availability){for(const [id,at] of claims)if(!asset(id)||elapsed(at,clock)>=CLIP_AVAILABILITY_TTL_MS)claims.delete(id);if(!claims.size)availability.delete(peer)}
 }
 // A standing editorial decision can change or be withdrawn. Read it when
 // reclaiming space; it never grants permission to serve or extends expiry.
 function preferredIds():Set<string>{
  const ids=new Set<string>();
  if(!ctx?.privateKey||!ctx.current())return ids;
  let ranked:readonly string[];
  try{ranked=ctx.preferredClipIds?.()??[]}catch{return ids}
  for(const parent of ranked){
   if(!cards.has(parent))continue;
   ids.add(parent);
   for(const e of renditions.all(parent))ids.add(e.child.clipId);
  }
  return ids;
 }
 function planMemory(bytes:number,optional=false,replacing?:NonNullable<ReturnType<typeof resume.find>>):string[]{
  if(!Number.isSafeInteger(bytes)||bytes<0||bytes>CLIP_ROOM_RETAINED_BYTES)throw Error('Not enough room in the temporary clip memory');
  let remaining=used+(replacing?resume.reservedExcluding(replacing):resume.reserved);
  if(remaining+bytes<=CLIP_ROOM_RETAINED_BYTES)return [];
  const protectedSet=protectedIds(), preferred=preferredIds(), victims:string[]=[];
  const candidates=[...stored.values()]
   .filter(x=>!protectedSet.has(x.card.clipId)&&(!optional||childParents.has(x.card.clipId)))
   .sort((a,b)=>Number(preferred.has(a.card.clipId))-Number(preferred.has(b.card.clipId))
    ||Number(childParents.has(b.card.clipId))-Number(childParents.has(a.card.clipId))
    ||a.card.issuedAtMs-b.card.issuedAtMs||a.card.clipId.localeCompare(b.card.clipId));
  for(const item of candidates){if(remaining+bytes<=CLIP_ROOM_RETAINED_BYTES)break;victims.push(item.card.clipId);remaining-=item.items.reduce((n,x)=>n+x.bytes.length,0)}
  if(remaining+bytes>CLIP_ROOM_RETAINED_BYTES)throw Error('Not enough room in the temporary clip memory');
  return victims;
 }
 function optionalVictim(held=protectedIds(),preferred=preferredIds()){
  let fallback:string|undefined;
  for(const [parent,e] of renditions){
   if(held.has(parent)||held.has(e.child.clipId))continue;
   if(!preferred.has(parent))return parent;
   fallback??=parent;
  }
  return fallback;
 }
 function slotVictim(incoming:ClipCard):{kind:'rendition';parent:string}|{kind:'card';card:ClipCard}|undefined{
  if(cards.size+renditions.size<CLIP_ROOM_CARD_LIMIT)return;
  const held=protectedIds(),preferred=preferredIds();
  const optional=optionalVictim(held,preferred);
  if(optional&&!preferred.has(optional))return {kind:'rendition',parent:optional};
  for(const id of ctx?.protectedMetadataClipIds?.()??[])held.add(id);
  const oldest=[...cards.values()]
   .filter(card=>!held.has(card.clipId)&&card.issuedAtMs<=incoming.issuedAtMs)
   .sort((a,b)=>Number(preferred.has(a.clipId))-Number(preferred.has(b.clipId))
    ||a.issuedAtMs-b.issuedAtMs||a.clipId.localeCompare(b.clipId))[0];
  if(optional&&(!oldest||preferred.has(oldest.clipId)))return {kind:'rendition',parent:optional};
  if(!oldest)throw Error('Room clip limit reached');
  if(disk.has(oldest.clipId)&&evictedDiskCards.size>=256&&!evictedDiskCards.has(oldest.clipId))throw Error('Older browser copies are still being removed');
  return {kind:'card',card:oldest};
 }
 function evictCard(card:ClipCard,retain:ReadonlySet<string>=new Set()){
  if(feed&&ctx?.privateKey&&displacedPosts.size<CLIP_ROOM_CARD_LIMIT)displacedPosts.set(card.clipId,card);
  clearAssetResume(card);removeRendition(card.clipId,retain);cards.delete(card.clipId);receivedAt.delete(card.clipId);removeMemory(card.clipId,retain);diskOnly.delete(card.clipId);withdraw([card.clipId]);
  for(const set of availability.values())set.delete(card.clipId);
  if(disk.has(card.clipId)){
   evictedDiskCards.set(card.clipId,card.expiresAtMs);const c=ctx,v=version;
   void disk.discardById(card.clipId).then(()=>{if(ctx===c&&version===v&&!disk.has(card.clipId))evictedDiskCards.delete(card.clipId)}).catch(()=>{if(ctx===c&&version===v)c?.storageStatus?.('An older browser copy could not be removed; it is no longer shown in the room.')});
  }
 }
 function makeCardRoom(incoming:ClipCard,retain:ReadonlySet<string>=new Set()){
  try{
   const victim=slotVictim(incoming);
   if(victim?.kind==='rendition')removeRendition(victim.parent,retain);
   if(victim?.kind==='card')evictCard(victim.card,retain);
   return true;
  }catch{return false}
 }
 function pin(id:string){
  const token=Symbol(), active=pins.get(id)||new Set<symbol>();active.add(token);pins.set(id,active);
  return ()=>{const current=pins.get(id);if(!current)return;current.delete(token);if(!current.size)pins.delete(id)};
 }
 function announceParent(c:Context,id:string,card:ClipCard,live:()=>boolean,authorizeDisk:()=>Promise<boolean>,offerOriginal:boolean){
  const current=()=>live()&&cards.get(card.clipId)===card&&card.expiresAtMs>Date.now();
  if(!current())return false;
  if(!send(id,card)){deferParent(id,card);return false}
  const retry=parentRetries.get(id)?.get(card.clipId);if(retry)retry.nextAt=null;
  const canSendChild=(envelope:ClipRenditionCard)=>current()&&renditionPeers.has(id)&&
   (envelope.version==='semk2-clip-rendition/1'||ladderPeers.has(id))&&renditions.byChild(envelope.child.clipId)===envelope;
  // Offers only count after the receiver knows the signed parent and rendition.
  // Pair them with each card so a cold viewer can fetch during the paced history pass.
  function offer(assetId:string,envelope?:ClipRenditionCard){
   const permitted=()=>c.canForward()&&(envelope?canSendChild(envelope):current());
   const sendOffer=()=>{
    const type=envelope?'clip-rendition-have':'clip-have';
    if(!send(id,{type,clipIds:[assetId]})&&current())deferParent(id,card);
   };
   if(!permitted())return;
   if(stored.has(assetId))sendOffer();
   else if(disk.has(assetId))void authorizeDisk().then(allowed=>{
    if(allowed&&permitted()&&disk.has(assetId))sendOffer();
   }).catch(()=>{});
  }
  for(const envelope of renditions.all(card.clipId)){
   if(!canSendChild(envelope)||!(c.privateKey||c.canForward()))continue;
   if(send(id,envelope))offer(envelope.child.clipId,envelope);
   else if(current())deferParent(id,card);
  }
  if(offerOriginal)offer(card.clipId);
  return true;
 }
 async function announce(id:string,{only,expediteOriginal=true}:{only?:ReadonlySet<string>;expediteOriginal?:boolean}={}){
  const c=ctx,v=version;if(!c||syncing.has(id))return;
  const token=Symbol();syncing.set(id,token);
  const live=()=>ctx===c&&version===v&&syncing.get(id)===token&&c.current()&&c.peers().includes(id);
  let diskAuthorization:Promise<boolean>|undefined;
  const authorizeDisk=()=>diskAuthorization??=disk.authorize('');
  let offeredOriginal=false;
  const pendingOriginals:ClipCard[]=[];
  const flushOriginals=()=>{
   if(!pendingOriginals.length)return;
   const batch=pendingOriginals.splice(0);
   const offerBatch=(diskAuthorized:boolean)=>{
    if(!live()||!c.canForward())return;
    const ids=batch.filter(card=>canOffer(card.clipId)&&cards.get(card.clipId)===card&&card.expiresAtMs>Date.now()&&
     (stored.has(card.clipId)||(diskAuthorized&&disk.has(card.clipId)))).map(card=>card.clipId);
    if(ids.length)send(id,{type:'clip-have',clipIds:ids});
   };
   if(batch.some(card=>!stored.has(card.clipId)&&disk.has(card.clipId)))void authorizeDisk().then(offerBatch).catch(()=>{});
   else offerBatch(false);
  };
  try{
   purge();
   const history=[...cards.values()].filter(card=>canOffer(card.clipId)&&(!only||only.has(card.clipId)))
    .sort((a,b)=>b.issuedAtMs-a.issuedAtMs||a.clipId.localeCompare(b.clipId));
   for(const [index,card] of history.entries()){
    if(!live())return;
    // The one early original lets a modern newcomer start fetching without
    // doubling the history rate. Legacy peers and periodic renewal use batches.
    const early=expediteOriginal&&!offeredOriginal&&renditionPeers.has(id)&&c.canForward()&&hasLocal(card.clipId);
    if(announceParent(c,id,card,live,authorizeDisk,early)){
     if(early)offeredOriginal=true;
     else if(c.canForward()&&hasLocal(card.clipId))pendingOriginals.push(card);
    }
    // The final description and its inventory go out in the same turn so
    // a newcomer can choose an older clip as soon as its history arrives.
    if(pendingOriginals.length===CLIP_INVENTORY_CHUNK||index===history.length-1)flushOriginals();
    await new Promise(r=>setTimeout(r,250));
   }
   if(!live()||!c.canForward())return;
   for(const key of fragments.keys())if(!only||only.has(family(key)))announceFragments(key,id);
   await diskAuthorization;
  }finally{
   if(syncing.get(id)===token){
    syncing.delete(id);
    const pending=restoreAnnouncements.get(id);restoreAnnouncements.delete(id);
    if(pending?.size&&ctx===c&&version===v&&c.current()&&c.peers().includes(id))void announce(id,{only:pending}).catch(()=>{});
   }
  }
 }

 async function refreshInventory(){
  const c=ctx,v=version;if(!c||!c.current()||!c.canForward())return;
  const peers=c.peers();if(!peers.length)return;
  const authorized=await disk.authorize('');if(ctx!==c||v!==version||!c.current()||!c.canForward())return;
  const ids=[...cards.keys()].filter(id=>canOffer(id)&&(stored.has(id)||(authorized&&disk.has(id))));
  const connected=new Set(c.peers());
  for(const peer of peers){
   if(!connected.has(peer))continue;
   for(const key of fragments.keys())announceFragments(key,peer);
   chunks(ids,part=>send(peer,{type:'clip-have',clipIds:part}));
   if(!renditionPeers.has(peer))continue;
   const children=[...renditions.values()].filter(e=>e.version==='semk2-clip-rendition/1'||ladderPeers.has(peer))
    .map(e=>e.child.clipId).filter(id=>canOffer(id)&&(stored.has(id)||(authorized&&disk.has(id))));
   chunks(children,part=>send(peer,{type:'clip-rendition-have',clipIds:part}));
  }
 }
 function retryParents(current:Context,fence:number,t:number){
  for(const [peer,pending] of parentRetries){
   if(!current.peers().includes(peer)){parentRetries.delete(peer);continue}
   for(const [id,retry] of pending){
    const card=cards.get(id);
    if(card!==retry.card||card.expiresAtMs<=Date.now()||t-retry.startedAt>=PARENT_RETRY_WINDOW_MS){pending.delete(id);continue}
    if(retry.nextAt===null||t<retry.nextAt||retry.attempts>=PARENT_RETRY_LIMIT)continue;
    retry.attempts++;retry.nextAt=t+PARENT_RETRY_INTERVAL_MS;
    const live=()=>ctx===current&&version===fence&&current.current()&&current.peers().includes(peer)&&parentRetries.get(peer)===pending&&cards.get(id)===card&&card.expiresAtMs>Date.now();
    let diskAuthorization:Promise<boolean>|undefined;
    announceParent(current,peer,card,live,()=>diskAuthorization??=disk.authorize(''),true);
    break; // At most one parent repair per peer per tick.
   }
   if(!pending.size){parentRetries.delete(peer)}
  }
 }
 function tick(){const current=ctx,fence=version,clock=stamp();const t=retryClock();
  if(current?.current()&&t!==undefined){retryParents(current,fence,t);for(const [peer,attempt] of ladderAttempts){if(!current.peers().includes(peer)||ladderPeers.has(peer)){ladderAttempts.delete(peer);continue}if(attempt.count<3&&t-attempt.at>=3000){attempt.at=t;attempt.count++;send(peer,{type:'clip-ladder-hello/2'})}}}
  if(current?.current()&&t!==undefined)for(const [peer,byType] of negotiationRetries){if(!current.peers().includes(peer)){negotiationRetries.delete(peer);continue}for(const [type,retry] of byType){if(retry.nextAt===null){retry.nextAt=t+3000;continue}if(t<retry.nextAt)continue;const raw=JSON.stringify({type});if(!canSend(peer,raw)){byType.delete(type);continue}retry.nextAt=t+3000;const attempts=negotiationAttempts.get(peer)??new Map<string,number>();attempts.set(type,t);negotiationAttempts.set(peer,attempts);if(type==='clip-rendition-hello')awaitingAck.add(peer);if(current.send(peer,raw)&&ctx===current&&version===fence&&current.current()&&negotiationRetries.get(peer)===byType&&byType.get(type)===retry){byType.delete(type);if(type==='clip-rendition-ack'&&renditionPeers.has(peer)){syncing.delete(peer);void announce(peer).catch(()=>{})}}}if(!byType.size)negotiationRetries.delete(peer)}if(current?.current())for(const peer of current.peers()){const previous=lastSync.get(peer);if(!previous||elapsed(previous,clock)>=45000){lastSync.set(peer,clock);void announce(peer,{expediteOriginal:false}).catch(()=>{})}}const before=[...availability.values()].reduce((n,claims)=>n+claims.size,0);purge();if(before!==[...availability.values()].reduce((n,claims)=>n+claims.size,0))notify();if(!lastRefresh||elapsed(lastRefresh,clock)>=CLIP_INVENTORY_REFRESH_MS){lastRefresh=clock;void refreshInventory().catch(()=>{})}}
 function removed(ids:string[]){const gone=ids.filter(id=>!hasLocal(id));for(const id of gone)diskOnly.delete(id);const children=gone.filter(id=>childParents.has(id)),parents=gone.filter(id=>!childParents.has(id));if(parents.length)withdraw(parents);if(children.length)chunks(children,part=>renditionBroadcast({type:'clip-rendition-withdraw',clipIds:part}));if(gone.length)notify()}
 function diskContext(c:Context,v:number){return {roomId:c.roomId,sourceKey:c.sourceKey,ownerKey:c.storageOwnerKey,preferredClipIds:()=>[...preferredIds()],acceptStored:async(card:ClipCard,family?:import('./clip-storage').DiskHeader['family'])=>
   withinRoomDeadline(card,c) && (!c.acceptStored || await c.acceptStored(card,family)),engine:c.engine,current:()=>ctx===c&&version===v&&c.current(),status:(message:string)=>{if(ctx===c&&version===v)c.storageStatus?.(message)},released:(hashes:string[])=>{if(ctx===c&&version===v)dropReleased(c,hashes)},removed:(ids:string[])=>{if(ctx===c&&version===v)removed(ids)}}}
 function attach(c:Context){offerPolicy=c.canOfferPost;cancelIdleWaiter();const identity=JSON.stringify([c.roomId,c.sourceKey]);if(resumeRoom&&resumeRoom!==identity){feed?.close();feed=undefined;displacedPosts.clear();resume.clear();cards.clear();receivedAt.clear();renditions.clear();childParents.clear();stored.clear();availability.clear();pins.clear();diskOnly.clear();evictedDiskCards.clear();used=0;busy=false}resumeRoom=identity;ctx=c;version++;fragments.clear();fragmentClaims.clear();fragmentRates.clear();renditionPeers.clear();ladderPeers.clear();ladderHello.clear();ladderAttempts.clear();helloSent.clear();helloAnswered.clear();negotiationRetries.clear();negotiationAttempts.clear();awaitingAck.clear();syncing.clear();restoreAnnouncements.clear();parentRetries.clear();lastSync.clear();lastRefresh=undefined;disk.rebind(diskContext(c,version));purge();notify()}
 async function restore(){const c=ctx;if(!c)return;const v=version;purge();for(const item of stored.values()){for(const part of item.items){check(c,v);const actual=await c.engine.put({...part.descriptor,bytes:part.bytes});check(c,v);if(actual.infoHash!==part.descriptor.infoHash||actual.sha256!==part.descriptor.sha256)throw Error('Clip restoration failed')}if(!item.items.every(x=>c.engine.has(x.descriptor.infoHash)))throw Error('Clip no longer available')}notify()}
 async function publish(caption:string,objects:MediaInput[],durationMs:number,signal:AbortSignal,ownerCurrent:()=>boolean=()=>true,scoreCaption?:PendingClipCaption,captionCommitted?:()=>void){
  if(scoreCaption?.current()){
   const original=ctx, generation=version;
   const readingExpired=new Error('The optional scoreboard reading expired before the clip committed.');
   try {
    return await publishCard(scoreCaption.text,objects,durationMs,signal,()=>{
     if(!ownerCurrent())return false;
     // publishCard calls this guard only before installing or announcing the signed card.
     if(!scoreCaption.current())throw readingExpired;
     return true;
    },scoreCaption.committed);
   }catch(error){
    if(error!==readingExpired||ctx!==original||version!==generation||signal.aborted||!ownerCurrent())throw error;
   }
  }
  return publishCard(caption,objects,durationMs,signal,ownerCurrent,captionCommitted);
 }
 async function publishCard(caption:string,objects:MediaInput[],durationMs:number,signal:AbortSignal,ownerCurrent:()=>boolean,captionCommitted?:()=>void){
  const c=ctx;if(!c?.privateKey||busy)throw Error('Clip capture unavailable');const v=version;const assertCurrent=()=>{check(c,v);if(signal.aborted||!ownerCurrent())throw new DOMException('Clip cancelled','AbortError')};busy=true;notify();const added:string[]=[];let committed=false;try{
   purge();if(!caption.trim()||caption.length>120)throw Error('Enter a caption of up to 120 characters');if(objects.length<2||objects.length>CLIP_MAX_OBJECTS||durationMs<1||durationMs>180000)throw Error('Clip is incomplete or too long');
   const size=objects.reduce((n,x)=>n+x.bytes.length,0);planMemory(size+65536);
   const parts:{descriptor:ObjectDescriptor;bytes:Uint8Array}[]=[];for(const object of objects){assertCurrent();const descriptor=await c.engine.put(object);added.push(descriptor.infoHash);assertCurrent();parts.push({descriptor,bytes:object.bytes})}
   const clipId=randomKey();if(asset(clipId)||disk.has(clipId))throw Error('Clip identity collision');const manifest:ClipManifest={version:'semk2-clip-manifest/1',roomId:c.roomId,sourceKey:c.sourceKey,clipId,objects:parts.map(p=>p.descriptor)},manifestBytes=encoder.encode(JSON.stringify(manifest));
   if(manifestBytes.length>65536||size+manifestBytes.length>CLIP_ROOM_RETAINED_BYTES)throw Error('Clip manifest exceeds available memory');
   const md=await c.engine.put({kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:CLIP_MANIFEST_MIME,codecConfigId:'clip-manifest/1',bytes:manifestBytes});added.push(md.infoHash);assertCurrent();
   const now=Date.now(),unsigned={type:'clip-card' as const,version:'semk2-clip/1' as const,roomId:c.roomId,sourceKey:c.sourceKey,clipId,caption:caption.trim(),issuedAtMs:now,expiresAtMs:c.maxExpiresAtMs ?? now + LEGACY_CLIP_LIFETIME_MS,durationMs,totalBytes:size,objectCount:parts.length,manifest:md};
   const card=await signClipCard(unsigned,c.privateKey);assertCurrent();validateClipCard(card,c.roomId,c.sourceKey);validateClipManifest(manifest,card);
   const all=[{descriptor:md,bytes:manifestBytes},...parts];if(!all.every(x=>c.engine.has(x.descriptor.infoHash)))throw Error('Clip could not be retained');
   slotVictim(card);
   let saved:string|false=false,authorized=false;
   try {
    if(disk.enabled)saved=await disk.save(card,all,signal,[...protectedIds()],undefined,now);
    assertCurrent();authorized=await disk.authorize('');assertCurrent();
    if(saved&&!authorized){await disk.discard(clipId,saved).catch(()=>{});saved=false;assertCurrent()}
    const memoryVictims=saved?[]:planMemory(size+manifestBytes.length);
    assertCurrent();
    const staged=new Set(added);if(!makeCardRoom(card,staged))throw Error('Room clip limit reached');for(const id of memoryVictims)removeMemory(id,staged);
    cards.set(clipId,card);if(saved)diskOnly.add(clipId);
    if(!saved){used+=size+manifestBytes.length;stored.set(clipId,{card,items:all})}else dropHashes(all.map(part=>part.descriptor.infoHash));
    committed=true;
   } catch(error) {
    if(saved&&ctx===c&&version===v)await disk.discard(clipId,saved).catch(()=>{});
    throw error;
   }
   try { captionCommitted?.(); } catch { /* An observer cannot undo the signed card. */ }
   emitAdded(card,undefined,now);persistPost(card.clipId);for(const peer of c.peers())if(!send(peer,card))deferParent(peer,card);if(c.canForward()&&(authorized||stored.has(clipId)))broadcast({type:'clip-have',clipIds:[clipId]});notify();return card;
  }finally{if(!committed&&ctx===c&&v===version)dropHashes(added);finishBusy(c,v)}
 }
 async function publishRendition(parent:ClipCard,objects:MediaInput[],durationMs:number,signal:AbortSignal,ownerCurrent:()=>boolean=()=>true,profile?:VideoLadderProfile):Promise<ClipRenditionCard>{
  const c=ctx;if(!c?.privateKey||roomBusy())throw Error('Rendition unavailable');const v=version;
  const savedParent=cards.get(parent.clipId),signature=JSON.stringify(parent);
  const assertCurrent=()=>{check(c,v);if(signal.aborted||!ownerCurrent()||!savedParent||cards.get(parent.clipId)!==savedParent||JSON.stringify(savedParent)!==signature||savedParent.expiresAtMs<=Date.now()||!!renditions.slot(parent.clipId,profile?.name??'small')||renditions.all(parent.clipId).length>=3)throw new DOMException('Rendition cancelled','AbortError')};
  busy=true;const release=pin(parent.clipId),added:string[]=[];let committed=false;notify();
  try{
   purge();assertCurrent();validateClipCard(savedParent!,c.roomId,c.sourceKey);
   if(!Array.isArray(objects)||objects.length<2||objects.length>CLIP_MAX_OBJECTS||!Number.isSafeInteger(durationMs))throw Error('Invalid rendition');
   let size=0;const limit=profile?VIDEO_LADDER_LIMITS[profile.name]?.bytes:2*1024*1024;if(!limit)throw Error('Invalid rendition profile');const copies=objects.map(item=>{if(!(item?.bytes instanceof Uint8Array)||!item.bytes.length||(size+=item.bytes.length)>limit-65536)throw Error('Rendition too large');return {...item,bytes:item.bytes.slice()}});
   const victims=planMemory(size+65536,true);for(const id of victims)removeMemory(id);
   const parts:{descriptor:ObjectDescriptor;bytes:Uint8Array}[]=[];
   for(const item of copies){assertCurrent();const descriptor=await c.engine.put(item);added.push(descriptor.infoHash);assertCurrent();if(!await verifyObjectBytes(item.bytes,descriptor))throw Error('Rendition object integrity failed');parts.push({descriptor,bytes:item.bytes})}
   const clipId=randomKey();if(asset(clipId)||disk.has(clipId))throw Error('Rendition identity collision');
   const manifest:ClipManifest={version:'semk2-clip-manifest/1',roomId:c.roomId,sourceKey:c.sourceKey,clipId,objects:parts.map(x=>x.descriptor)},manifestBytes=encoder.encode(JSON.stringify(manifest));
   if(manifestBytes.length>65536)throw Error('Rendition manifest too large');
   const md=await c.engine.put({kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:CLIP_MANIFEST_MIME,codecConfigId:'clip-manifest/1',bytes:manifestBytes});added.push(md.infoHash);assertCurrent();
   const now=Date.now(),child=await signClipCard({type:'clip-card',version:'semk2-clip/1',roomId:c.roomId,sourceKey:c.sourceKey,clipId,caption:savedParent!.caption,issuedAtMs:now,expiresAtMs:savedParent!.expiresAtMs,durationMs,totalBytes:size,objectCount:parts.length,manifest:md},c.privateKey);assertCurrent();
   const common={type:'clip-rendition-card' as const,roomId:c.roomId,sourceKey:c.sourceKey,parentClipId:savedParent!.clipId,parentSignature:savedParent!.signature,parentManifestSha256:savedParent!.manifest.sha256,issuedAtMs:now,expiresAtMs:savedParent!.expiresAtMs,child};const envelope=await signClipRenditionCard(profile?{...common,version:'semk2-clip-rendition/2',rendition:'video-ladder/2',profile}:{...common,version:'semk2-clip-rendition/1',rendition:'small-video/1'},c.privateKey,savedParent!);assertCurrent();
   await validateClipRenditionManifest(manifestBytes,envelope,c.roomId,c.sourceKey,savedParent!);assertCurrent();
   if(cards.size+renditions.size>=CLIP_ROOM_CARD_LIMIT){const victim=optionalVictim();if(!victim)throw Error('Rendition limit reached');removeRendition(victim,new Set(added))}
   if(asset(clipId)||!parts.every(x=>c.engine.has(x.descriptor.infoHash))||!c.engine.has(md.infoHash))throw Error('Rendition could not be retained');
   renditions.set(savedParent!.clipId,envelope);childParents.set(clipId,savedParent!.clipId);persistPost(savedParent!.clipId);stored.set(clipId,{card:envelope.child,items:[{descriptor:md,bytes:manifestBytes},...parts]});used+=size+manifestBytes.length;committed=true;
   if(disk.enabled){const writeId=await disk.save(envelope.child,[{descriptor:md,bytes:manifestBytes},...parts],signal,[...protectedIds()],{kind:envelope.version==='semk2-clip-rendition/1'?'small-video/1':'video-ladder/2',parent:savedParent!,envelope},receivedAt.get(parent.clipId));
    const current=ctx===c&&version===v&&c.current()&&!signal.aborted&&cards.get(savedParent!.clipId)===savedParent&&renditions.byChild(clipId)===envelope;
    if(!current){if(writeId)await disk.discard(clipId,writeId).catch(()=>{});if(ctx===c&&version===v&&renditions.byChild(clipId)===envelope)removeRendition(savedParent!.clipId,new Set(),clipId);throw new DOMException('Rendition cancelled','AbortError')}
    if(writeId)offload(clipId,c);
   }
   const authorized=await disk.authorize('');check(c,v);if(signal.aborted||renditions.byChild(clipId)!==envelope)throw new DOMException('Rendition cancelled','AbortError');
   renditionBroadcast(envelope);if(c.canForward()&&(stored.has(clipId)||(authorized&&disk.has(clipId))))renditionBroadcast({type:'clip-rendition-have',clipIds:[clipId]});notify();return envelope;
  }finally{if(!committed&&ctx===c&&version===v)dropHashes(added);release();finishBusy(c,v)}
 }
 const holderLink=(c:Context,peer:string)=>c.engine.peekPeers?.().find(link=>link.id===peer)?.identity;
 function recordHolder(c:Context,claims:Map<string,HolderClaim>,card:ClipCard,peer:string,via:'peer'|'tracker',link?:object){
  if(!claims.has(card.clipId)&&claims.size>=CLIP_ROOM_CARD_LIMIT)return false;
  const prior=claims.get(card.clipId);
  claims.set(card.clipId,{...stamp(),direct:via==='peer'?{link}:prior?.direct,trackerLink:via==='tracker'?link:prior?.trackerLink});c.holderObserved?.(card,peer,via);return true;
 }
 function confirmHolder(peer:string,id:string,hash:string){
  const c=ctx,card=asset(id);
  if(!c?.current()||!c.peers().includes(peer)||!card||card.expiresAtMs<=Date.now()||card.manifest.sha256!==hash)return;
  let claims=availability.get(peer);if(!claims){claims=new Map();availability.set(peer,claims)}
  if(recordHolder(c,claims,card,peer,'tracker',holderLink(c,peer)))notify();
 }
 function directoryEntries(){
  purge();const c=ctx;if(!c?.current())return [];
  const peers=c.peers();
  return [...cards.values(),...[...renditions.values()].map(e=>e.child)].filter(card=>canOffer(card.clipId))
   .map(card=>({card,local:hasLocal(card.clipId),offered:peers.some(peer=>availability.get(peer)?.has(card.clipId))}));
 }
 function receive(peer:string,raw:string){
  const c=ctx;if(!c||!c.current()||!c.peers().includes(peer)||encoder.encode(raw).length>4096)return false;
  let m:any;try{m=JSON.parse(raw)}catch{return false}if(!m||typeof m!=='object'||Array.isArray(m))return false;
  if(m.type==='clip-fragments'){
   const card=asset(m.clipId);if(Object.keys(m).length!==4||!card||card.expiresAtMs<=Date.now()||m.manifestSha256!==card.manifest.sha256||!Array.isArray(m.indices)||!m.indices.length||m.indices.length>CLIP_MAX_OBJECTS||!m.indices.every((index:unknown,i:number)=>Number.isSafeInteger(index)&&Number(index)>=0&&Number(index)<card.objectCount&&(i===0||Number(m.indices[i-1])<Number(index))))return true;
   const now=Date.now(),rate=fragmentRates.get(peer);if(!rate||now<rate.at||now-rate.at>=10000)fragmentRates.set(peer,{at:now,count:1});else if(++rate.count>120)return true;
   purge();let claims=fragmentClaims.get(peer);if(!claims){claims=new Map();fragmentClaims.set(peer,claims)}claims.set(card.clipId,{indices:new Set<number>(m.indices),at:stamp()});notify();return true;
  }
  if(m.type==='clip-hello'&&Object.keys(m).length===1){void announce(peer);return true}
  if(m.type==='clip-rendition-hello'&&Object.keys(m).length===1){if(!helloAnswered.has(peer)){helloAnswered.add(peer);sendNegotiation(peer,'clip-rendition-ack')}else repeatNegotiation(peer,'clip-rendition-ack');if(helloSent.has(peer)&&!renditionPeers.has(peer)){renditionPeers.add(peer);syncing.delete(peer);void announce(peer).catch(()=>{})}return true}
  if(m.type==='clip-rendition-ack'&&Object.keys(m).length===1){if(helloSent.has(peer)&&awaitingAck.delete(peer)){renditionPeers.add(peer);syncing.delete(peer);void announce(peer).catch(()=>{})}return true}
  if(m.type==='clip-ladder-hello/2'&&Object.keys(m).length===1){if(!ladderPeers.has(peer)){ladderHello.add(peer);ladderPeers.add(peer);send(peer,{type:'clip-ladder-hello/2'});syncing.delete(peer);void announce(peer).catch(()=>{})}return true}
  if(m.type==='clip-rendition-card'){
   if(!renditionPeers.has(peer)&&!(helloSent.has(peer)&&helloAnswered.has(peer)))return true;
   try{purge();const parent=cards.get(m.parentClipId);if(!parent)return true;const envelope=validateClipRenditionCard(m,c.roomId,c.sourceKey,parent),slot=envelope.version==='semk2-clip-rendition/1'?'small':envelope.profile.name;if(envelope.version==='semk2-clip-rendition/2'&&!ladderPeers.has(peer)||renditions.slot(parent.clipId,slot)||renditions.all(parent.clipId).length>=3)return true;
    if(asset(envelope.child.clipId)||disk.has(envelope.child.clipId))return true;
    if(cards.size+renditions.size>=CLIP_ROOM_CARD_LIMIT){const victim=optionalVictim();if(!victim)return true;removeRendition(victim)}
    renditions.set(parent.clipId,envelope);childParents.set(envelope.child.clipId,parent.clipId);persistPost(parent.clipId);notify();
   }catch{}return true;
  }
  if(m.type==='clip-rendition-have'||m.type==='clip-rendition-withdraw'){
   if(!renditionPeers.has(peer)||Object.keys(m).length!==2||!Array.isArray(m.clipIds)||m.clipIds.length>CLIP_INVENTORY_CHUNK||!m.clipIds.every((id:unknown)=>typeof id==='string'&&id.length<=64))return true;
   purge();let claims=availability.get(peer);if(!claims){claims=new Map();availability.set(peer,claims)}
   const link=m.type==='clip-rendition-have'?holderLink(c,peer):undefined;
   for(const id of m.clipIds){if(m.type==='clip-rendition-withdraw')claims.delete(id);else if(childParents.has(id)){const card=asset(id);if(card)recordHolder(c,claims,card,peer,'peer',link)}}notify();return true;
  }
  if(m.type==='clip-have'||m.type==='clip-withdraw'){
   if(Object.keys(m).length!==2||!Array.isArray(m.clipIds)||m.clipIds.length>CLIP_INVENTORY_CHUNK||!m.clipIds.every((id:unknown)=>typeof id==='string'&&id.length<=64))return true;
   purge();let claims=availability.get(peer);if(!claims){claims=new Map();availability.set(peer,claims)}
   const link=m.type==='clip-have'?holderLink(c,peer):undefined;
   for(const id of m.clipIds){if(m.type==='clip-withdraw')claims.delete(id);else {const card=cards.get(id);if(card)recordHolder(c,claims,card,peer,'peer',link)}}
   notify();return true;
  }
  if(m.type!=='clip-card')return false;
  acceptCard(m,c,'peer');return true;
 }
 // A coordinator description is only another route for the signed card. It
 // never claims a holder or grants access to any media object.
 function acceptCard(m:unknown,c:Context,via:'peer'|'tracker'|undefined){
  try{if(ctx!==c||!c.current()||encoder.encode(JSON.stringify(m)).length>4096)return false;purge();const card=validateClipCard(m,c.roomId,c.sourceKey);if(!withinRoomDeadline(card,c))return false;const old=cards.get(card.clipId);if(old)return JSON.stringify(old)===JSON.stringify(card);if(childParents.has(card.clipId)||!makeCardRoom(card))return false;cards.set(card.clipId,card);emitAdded(card,via);persistPost(card.clipId);notify();return true}catch{return false}
 }
 function canSend(peer:string,raw:string){
  const c=ctx;if(!c||!c.current()||!c.peers().includes(peer)||encoder.encode(raw).length>4096)return false;
  let m:any;try{m=JSON.parse(raw)}catch{return false}
  if(m?.type==='clip-fragments'){const expected=fragmentMessage(m.clipId);return !!expected&&JSON.stringify(expected)===raw}
  if(m?.type==='clip-hello')return Object.keys(m).length===1;
  if(m?.type==='clip-rendition-hello')return Object.keys(m).length===1&&helloSent.has(peer);
  if(m?.type==='clip-rendition-ack')return Object.keys(m).length===1&&helloAnswered.has(peer);
  if(m?.type==='clip-ladder-hello/2')return Object.keys(m).length===1&&ladderHello.has(peer);
  if(m?.type==='clip-rendition-card'){const e=renditions.byChild(m.child?.clipId);return renditionPeers.has(peer)&&!!e&&canOffer(e.child.clipId)&&(e.version==='semk2-clip-rendition/1'||ladderPeers.has(peer))&&JSON.stringify(e)===raw&&(!!c.privateKey||c.canForward())}
  if(m?.type==='clip-rendition-have'||m?.type==='clip-rendition-withdraw')return renditionPeers.has(peer)&&Object.keys(m).length===2&&Array.isArray(m.clipIds)&&m.clipIds.length>0&&m.clipIds.length<=CLIP_INVENTORY_CHUNK&&m.clipIds.every((id:unknown)=>typeof id==='string'&&(m.type==='clip-rendition-have'?c.canForward()&&childParents.has(id)&&hasLocal(id)&&canOffer(id):!childParents.has(id)||!hasLocal(id)||!canOffer(id)));

  if(m?.type==='clip-card'){const card=cards.get(m.clipId);return !!card&&canOffer(card.clipId)&&card.expiresAtMs>Date.now()&&JSON.stringify(card)===raw}
  if(m?.type==='clip-have'||m?.type==='clip-withdraw'){
   return Object.keys(m).length===2&&Array.isArray(m.clipIds)&&m.clipIds.length>0&&m.clipIds.length<=CLIP_INVENTORY_CHUNK&&m.clipIds.every((id:unknown)=>typeof id==='string'&&(m.type==='clip-have'?c.canForward()&&cards.has(id)&&hasLocal(id)&&canOffer(id):!cards.has(id)||!hasLocal(id)||!canOffer(id)));
  }
  return false;
 }
 // Read only an already-complete local copy. Caller authority is independent of
 // the transport socket and must remain valid for the whole verified read.
 async function readLocal(id:string,signal:AbortSignal,authorised:()=>boolean):Promise<Uint8Array[]>{
  purge();const card=asset(id),scope=resumeRoom,v=version,storageVersion=storageEpoch;
  if(!card||!scope)throw Error('Local clip copy unavailable');
  const checkLocal=()=>{
   if(signal.aborted||version!==v||storageEpoch!==storageVersion||resumeRoom!==scope||asset(id)!==card||card.expiresAtMs<=Date.now()||!authorised())
    throw new DOMException('Local clip cancelled','AbortError');
  };
  checkLocal();const release=pin(id);
  try{
   const cached=stored.get(id);
   if(!cached){
    if(!disk.has(id))throw Error('Local clip copy unavailable');
    const parts=await disk.readClip(id,signal,checkLocal);checkLocal();return parts.map(part=>part.slice());
   }
   const parentId=childParents.get(id),parent=parentId?cards.get(parentId):undefined,envelope=parentId?renditions.byChild(id):undefined;
   if(!cached.items.length)throw Error('Local clip incomplete');
   const manifestBytes=cached.items[0].bytes.slice();
   if(!await verifyObjectBytes(manifestBytes,card.manifest))throw Error('Clip manifest integrity failed');
   checkLocal();if(stored.get(id)!==cached)throw new DOMException('Local clip cancelled','AbortError');
   const manifest=parentId?(parent&&envelope?await validateClipRenditionManifest(manifestBytes,envelope,card.roomId,card.sourceKey,parent):(()=>{throw Error('Rendition parent unavailable')})()):validateClipManifest(JSON.parse(decoder.decode(manifestBytes)),card);
   checkLocal();if(cached.items.length!==manifest.objects.length+1)throw Error('Local clip incomplete');
   const parts:Uint8Array[]=[];
   for(let i=0;i<manifest.objects.length;i++){
    const part=cached.items[i+1].bytes.slice();
    if(!await verifyObjectBytes(part,manifest.objects[i]))throw Error('Clip object integrity failed');
    checkLocal();if(stored.get(id)!==cached)throw new DOMException('Local clip cancelled','AbortError');parts.push(part);
   }
   checkLocal();return parts;
  }finally{release()}
 }
 async function download(id:string,signal:AbortSignal,onProgress?:(progress:ClipProgress)=>void,localOnly=false,options?:ClipDownloadOptions){
  const release=pin(id);try{return await downloadInner(id,signal,onProgress,false,localOnly,options)}finally{release()}
 }
 // A replacement engine must not reuse staging until the old operation has
 // classified its final outcome. A timed-out owner retains its guarded staging
 // but blocks successors until its outstanding digests settle.
 let downloadOwner:{version:number;settled:Promise<void>;timedOut:boolean;draining:boolean;resume?:ReturnType<typeof resume.find>}|undefined;
 const roomBusy=()=>busy||!!downloadOwner?.draining;
 async function downloadInner(id:string,signal:AbortSignal,onProgress?:(progress:ClipProgress)=>void,reserved=false,localOnly=false,options?:ClipDownloadOptions){
  const c=ctx,v=version;if(!c||busy&&!reserved)throw Error('Another clip operation is in progress');
  const prior=downloadOwner;let claimedBusy=false;
  // Reserve the room synchronously before awaiting the previous digest owner.
  // A woken enrichment waiter must see this preemption, as it did before the
  // drain barrier existed, and continue against its original 30-second clock.
  if(prior&&!reserved){busy=true;claimedBusy=true;notify()}
  try{
   if(prior){
    if(prior.timedOut)throw Error('Previous clip operation has not settled');
    let timer:ReturnType<typeof setTimeout>|undefined;let onAbort:()=>void=()=>{};
    try{const settled=await Promise.race([prior.settled.then(()=>true),new Promise<boolean>((resolve,reject)=>{timer=setTimeout(()=>resolve(false),12000);onAbort=()=>reject(new DOMException('Clip cancelled','AbortError'));signal.addEventListener('abort',onAbort,{once:true});if(signal.aborted)onAbort()})]);if(!settled){prior.timedOut=true;throw Error('Previous clip operation has not settled')}}
    finally{clearTimeout(timer);signal.removeEventListener('abort',onAbort)}
    check(c,v);if(signal.aborted)throw new DOMException('Clip cancelled','AbortError');
   }
   let release!:()=>void;const owner:{version:number;timedOut:boolean;draining:boolean;settled:Promise<void>;resume?:ReturnType<typeof resume.find>}={version:v,timedOut:false,draining:false,settled:new Promise<void>(resolve=>{release=resolve})};downloadOwner=owner;
   try{return await downloadOperation(id,signal,onProgress,reserved||claimedBusy,localOnly,owner,options)}finally{const done=()=>{if(downloadOwner===owner){downloadOwner=undefined;if(!busy){const waiter=idleWaiter;idleWaiter=undefined;waiter?.wake()}notify()}release()};try{const draining=c.engine.whenDigestsSettled?.();if(draining){owner.draining=true;notify();void draining.then(done,done)}else done()}catch{done()}}
  }finally{if(claimedBusy)finishBusy(c,v)}
 }
 async function downloadOperation(id:string,signal:AbortSignal,onProgress?:(progress:ClipProgress)=>void,reserved=false,localOnly=false,owner?:NonNullable<typeof downloadOwner>,options?:ClipDownloadOptions){const c=ctx;if(!c||busy&&!reserved)throw Error('Another clip operation is in progress');const v=version;purge();const card=asset(id);if(!card)throw Error('Clip expired');const assertCurrent=()=>{check(c,v);if(signal.aborted||card.expiresAtMs<=Date.now()||asset(id)!==card)throw new DOMException('Clip expired or cancelled','AbortError')};const report=(verifiedBytes:number,source:'peer'|'local',remoteVerifiedBytes=0)=>{assertCurrent();try{onProgress?.({clipId:id,verifiedBytes,totalBytes:card.totalBytes,source,remoteVerifiedBytes})}catch{/* Progress observers cannot affect accepted data. */}};const emit=(bytes:Uint8Array,index:number,descriptor:ObjectDescriptor)=>{assertCurrent();try{options?.onVerifiedFragment?.(bytes.slice(),index,{...descriptor})}catch{/* Playback observers cannot affect accepted data. */}};const cached=stored.get(id);if(options?.startupFirst&&(cached||disk.has(id))){const parts=await readLocal(id,signal,()=>ctx===c&&version===v&&c.current());assertCurrent();const manifestEntry=cached?.items[0]??await disk.load(card.manifest.infoHash);assertCurrent();if(!manifestEntry||!await verifyObjectBytes(manifestEntry.bytes,card.manifest))throw Error('Clip manifest integrity failed');assertCurrent();const parentId=childParents.get(id),parent=parentId?cards.get(parentId):undefined,envelope=parentId?renditions.byChild(id):undefined;const manifest=parentId?(parent&&envelope?await validateClipRenditionManifest(manifestEntry.bytes,envelope,c.roomId,c.sourceKey,parent):(()=>{throw Error('Rendition parent unavailable')})()):validateClipManifest(JSON.parse(decoder.decode(manifestEntry.bytes)),card);assertCurrent();if(parts.length!==manifest.objects.length)throw Error('Local clip incomplete');for(let i=0;i<parts.length;i++)emit(parts[i],i,manifest.objects[i]);report(card.totalBytes,'local');return parts}if(cached){assertCurrent();if(childParents.has(id)){const parentId=childParents.get(id)!,parent=cards.get(parentId),envelope=renditions.byChild(id);if(!parent||!envelope)throw Error('Rendition parent unavailable');const manifest=await validateClipRenditionManifest(cached.items[0].bytes,envelope,c.roomId,c.sourceKey,parent);assertCurrent();const copies=cached.items.slice(1).map(x=>x.bytes.slice());if(copies.length!==manifest.objects.length)throw Error('Rendition objects incomplete');for(let i=0;i<copies.length;i++){if(!await verifyObjectBytes(copies[i],manifest.objects[i]))throw Error('Rendition object integrity failed');assertCurrent()}report(card.totalBytes,'local');return copies}report(card.totalBytes,'local');assertCurrent();return cached.items.slice(1).map(x=>x.bytes)}if(disk.has(id)){if(!reserved){busy=true;notify()}try{const bytes=await disk.readClip(id,signal);assertCurrent();report(card.totalBytes,'local');assertCurrent();return bytes}finally{if(!reserved)finishBusy(c,v)}}if(localOnly)throw Error('Local clip copy unavailable');const suppliers=()=>{purge();return c.peers().filter(p=>availability.get(p)?.has(id))};const source=suppliers();if(!source.length)throw new PeerFetchUnavailable('Clip is not currently available from connected peers');const identity=resumeIdentity(card),reservation=card.totalBytes+card.manifest.lengthBytes,family=resumeFamily(card);resume.retainFamily(family);let entry=resume.find(identity);if(!entry){for(const victim of planMemory(reservation,childParents.has(id)))removeMemory(victim);entry=resume.begin(family,identity,card.expiresAtMs,reservation,used)}if(owner)owner.resume=entry;if(!reserved){busy=true;notify()}let savedPieces:Awaited<ReturnType<NonNullable<typeof feed>['pieces']>>=[];const added:string[]=[];let committed=false;const ownsResume=entry.alive;const onAbort=()=>{if(ownsResume()&&!isAudioSafetyHold(signal)&&!isClipReconnect(signal)&&!isAutomaticClipTimeout(signal)&&!isManualClipStall(signal)){entry.clear();if(feed)void feed.removePieces(id).catch(()=>{})}};signal.addEventListener('abort',onAbort,{once:true});if(signal.aborted)onAbort();const lease=(descriptor:ObjectDescriptor)=>{const owned=entry.object(descriptor,16384);for(const row of savedPieces){if(row.descriptor===JSON.stringify(descriptor))try{owned.put(row.index,row.bytes)}catch{/* Damaged pieces are ignored; the peer engine rechecks accepted pieces. */}}const alive=()=>ctx===c&&version===v&&c.current()&&!signal.aborted&&asset(id)===card&&card.expiresAtMs>Date.now()&&owned.alive();return {alive,discard:()=>{owned.discard();savedPieces=[];if(feed)void feed.removePieces(id).catch(()=>{})},invalidate:()=>{if(!ownsResume())return;entry.clear();if(feed)void feed.removePieces(id).catch(()=>{});if(savedPieces.length&&ctx===c&&version===v)c.storageStatus?.('Saved transfer progress could not be verified and will restart.')},get:(index:number)=>alive()?owned.get(index):undefined,put:(index:number,bytes:Uint8Array)=>{if(!alive()||!owned.put(index,bytes))return false;const store=feed;if(store&&pieceWrites<32){pieceWrites++;void store.savePiece(id,identity,descriptor,index,bytes,card.expiresAtMs).catch(()=>{if(ctx===c&&feed===store)c.storageStatus?.('Some transfer progress could not be saved and may restart after closing this page.')}).finally(()=>{pieceWrites--})}else if(store)c.storageStatus?.('Some transfer progress could not be saved and may restart after closing this page.');return true}}};try{
  // Keep verified pieces across up to two handovers for a deliberate request.
  // Background preparation and enrichment keep their single recovery round.
  const deliberate=options?.deliberate===true,refreshLimit=deliberate?2:1;
  let refreshes=0,receivedPayload=false;
  // An unavailable partial holder should not delay every subsequent object.
  type FragmentInventory=NonNullable<ReturnType<typeof fragmentClaims.get>>;
  const partialCooldown=new WeakMap<FragmentInventory,number>();
  const fetchObject=async(descriptor:ObjectDescriptor,initial:string[],progress?:Parameters<PeerEngine['fetch']>[3],partialSuppliers?:()=>string[],selected?:(partial:boolean)=>void)=>{
   const objectLease=lease(descriptor);
   const attemptedInventories=new Map<string,{inventory:ReturnType<typeof availability.get>;direct?:HolderClaim['direct'];link?:object}>();
   const attemptedFragmentInventories=new Map<string,ReturnType<typeof fragmentClaims.get>>();
   const peerLinks=()=>deliberate&&c.engine.peekPeers?new Map(c.engine.peekPeers().map(peer=>[peer.id,peer.identity])):undefined;
   let priorRemote=0;
   const attempt=async(complete:string[],partial:string[])=>{
    let active=true,attemptRemote=0,attemptVerified=0;
    const onProgress:Parameters<PeerEngine['fetch']>[3]=progress?p=>{
     if(!active)return;const remote=p.remoteVerifiedBytes??p.verifiedBytes;
     if(p.totalBytes!==descriptor.lengthBytes||!Number.isSafeInteger(p.verifiedBytes)||p.verifiedBytes<attemptVerified||p.verifiedBytes>descriptor.lengthBytes||!Number.isSafeInteger(remote)||remote<attemptRemote||remote>p.verifiedBytes)return;
     attemptVerified=p.verifiedBytes;attemptRemote=remote;if(remote>0)receivedPayload=true;
     progress({...p,remoteVerifiedBytes:Math.min(p.verifiedBytes,priorRemote+remote)});
    }:undefined;
    try{
     if(!partial.length){
      const bytes=await c.engine.fetch(descriptor,complete,signal,onProgress,objectLease);
      selected?.(false);
      return bytes;
     }
     const roundInventories=new Map(partial.map(peer=>[peer,fragmentClaims.get(peer)]));
     let chosen='';
     const result=await fetchFromFragmentSuppliers(descriptor,partial,complete,signal,onProgress,objectLease,
      async(d,peers,attemptSignal,onPiece,resume)=>{
       try{
        const bytes=await c.engine.fetch(d,peers,attemptSignal,onPiece,resume);
        chosen=peers[0];
        return bytes;
       }catch(error){
        if(error instanceof PartialSupplierUnresponsive)objectLease.discard();
        throw error;
       }
      },
      {onSupplierUnavailable:peer=>{
       const inventory=roundInventories.get(peer);
       if(inventory)partialCooldown.set(inventory,Date.now()+30000);
      }},
     );
     selected?.(partial.includes(chosen));
     return result;
    }finally{active=false;priorRemote+=attemptRemote}
   };
   const alternatives=()=>{
    const links=peerLinks();
    return {
     complete:suppliers().filter(peer=>{
      const prior=attemptedInventories.get(peer);
      const inventory=availability.get(peer),claim=inventory?.get(id),direct=claim?.direct;
      if(links){
       const link=links.get(peer);
       if(!link)return false;
       // A new holder can come from the tracker. Retrying a previous holder
       // requires a direct offer on its replacement link.
       const directOffer=direct?.link===link;
       return prior?directOffer&&link!==prior.link:directOffer||claim?.trackerLink===link;
      }
      if(!prior)return true;
      if(!direct)return false;
      return deliberate?inventory!==prior.inventory:direct!==prior.direct;
     }).sort((a,b)=>Number(attemptedInventories.has(a))-Number(attemptedInventories.has(b))),
     partial:(partialSuppliers?.()??[]).filter(peer=>(!links||links.has(peer))&&attemptedFragmentInventories.get(peer)!==fragmentClaims.get(peer)),
    };
   };
   const offered=()=>{const {complete,partial}=alternatives();return !!(complete.length||partial.length)};
   let holders={complete:initial,partial:partialSuppliers?.()??[]};
   for(;;){
    const links=peerLinks();
    for(const peer of holders.complete){const inventory=availability.get(peer);attemptedInventories.set(peer,{inventory,direct:inventory?.get(id)?.direct,link:links?.get(peer)})}
    for(const peer of holders.partial)attemptedFragmentInventories.set(peer,fragmentClaims.get(peer));
    try{return await attempt(holders.complete,holders.partial)}catch(error){
     if(!(error instanceof PeerFetchUnavailable)||refreshes>=refreshLimit||!objectLease.alive())throw error;
     assertCurrent();
     holders=alternatives();
     const started=stamp();
     const limit=Math.min(CLIP_INVENTORY_REFRESH_MS+5_000,card.expiresAtMs-started.wall);
     while(!holders.complete.length&&!holders.partial.length){
      if(!receivedPayload&&!(error instanceof PeerFetchTimeout)||elapsed(started)>=limit)throw error;
      const changed=await waitForHolder(()=>!objectLease.alive()||offered(),signal,started,limit);
      assertCurrent();
      if(!changed||!objectLease.alive())throw error;
      holders=alternatives();
     }
     refreshes++;
    }
   }
  };
  savedPieces=feed?await feed.pieces(id,identity).catch(()=>{if(ctx===c&&version===v)c.storageStatus?.('Saved transfer progress could not be read; this download is restarting.');return []}):[];assertCurrent();
  const manifestBytes=await fetchObject(card.manifest,suppliers());added.push(card.manifest.infoHash);if(!await verifyObjectBytes(manifestBytes,card.manifest))throw Error('Clip manifest integrity failed');check(c,v);if(signal.aborted)throw new DOMException('Clip cancelled','AbortError');const parentId=childParents.get(id),parent=parentId?cards.get(parentId):undefined,envelope=parentId?renditions.byChild(id):undefined;const manifest=parentId?(parent&&envelope?await validateClipRenditionManifest(manifestBytes,envelope,c.roomId,c.sourceKey,parent):(()=>{throw Error('Rendition parent unavailable')})()):validateClipManifest(JSON.parse(decoder.decode(manifestBytes)),card);assertCurrent();
  const partial={card,indices:new Map<number,ObjectDescriptor>(),live:()=>ctx===c&&version===v&&c.current()&&!signal.aborted&&entry.alive()};fragments.set(id,partial);
  const ordered=new Array<{descriptor:ObjectDescriptor;bytes:Uint8Array}>(manifest.objects.length);let verifiedBytes=0,reportedBytes=0,remoteVerifiedBytes=0;
  // Stable member rank spreads concurrent cold receivers across different whole objects.
  const members=[...new Set([...c.peers(),...(c.selfId?[c.selfId]:[])])].sort(),rank=c.selfId?Math.max(0,members.indexOf(c.selfId)):0;
  let seed=0;for(const ch of card.clipId)seed=(Math.imul(seed,31)+ch.charCodeAt(0))>>>0;
  const start=options?.startupFirst?0:c.selfId?(seed+rank)%manifest.objects.length:0;
  for(let step=0;step<manifest.objects.length;step++){const index=(start+step)%manifest.objects.length,descriptor=manifest.objects[index];
   assertCurrent();const completedBytes=verifiedBytes;let open=true,objectReported=0,objectRemote=0;
   const progress=(p:{verifiedBytes:number;totalBytes:number;remoteVerifiedBytes?:number})=>{if(!open)return;try{assertCurrent();const remote=p.remoteVerifiedBytes??p.verifiedBytes;if(p.totalBytes!==descriptor.lengthBytes||!Number.isSafeInteger(p.verifiedBytes)||p.verifiedBytes<=objectReported||p.verifiedBytes>descriptor.lengthBytes||!Number.isSafeInteger(remote)||remote<objectRemote||remote>p.verifiedBytes)return;remoteVerifiedBytes+=remote-objectRemote;objectRemote=remote;objectReported=p.verifiedBytes;const count=completedBytes+objectReported;if(count>reportedBytes&&count<=card.totalBytes){reportedBytes=count;report(count,'peer',remoteVerifiedBytes)}}catch{/* Old, cancelled or expired transfer cannot publish progress. */}};
   const partialSuppliers=()=>{
    purge();
    return c.peers().filter(peer=>{
     const inventory=fragmentClaims.get(peer);
     return inventory?.get(id)?.indices.has(index) && !availability.get(peer)?.has(id) &&
      (partialCooldown.get(inventory)??0)<=Date.now();
    });
   };
   let data:Uint8Array,selectedPartial:boolean|undefined;try{data=await fetchObject(descriptor,suppliers(),progress,partialSuppliers,value=>{selectedPartial=value})}finally{open=false}
   added.push(descriptor.infoHash);assertCurrent();if(!await verifyObjectBytes(data,descriptor))throw Error('Clip object integrity failed');assertCurrent();if(!c.engine.has(descriptor.infoHash))throw Error('Clip object could not be retained');if(selectedPartial===true){fragmentTransfer.partialObjects++;fragmentTransfer.partialBytes+=data.byteLength}else if(selectedPartial===false){fragmentTransfer.fallbackObjects++;fragmentTransfer.fallbackBytes+=data.byteLength}ordered[index]={descriptor,bytes:data};if(options?.startupFirst)emit(data,index,descriptor);partial.indices.set(index,descriptor);announceFragments(id);verifiedBytes+=data.byteLength;if(verifiedBytes>reportedBytes){reportedBytes=verifiedBytes;report(verifiedBytes,'peer',remoteVerifiedBytes)}
  }
  const parts=[{descriptor:card.manifest,bytes:manifestBytes},...ordered];
  assertCurrent();if(!parts.every(x=>c.engine.has(x.descriptor.infoHash)))throw Error('Clip could not be retained');
  let saved:string|false=false,authorized=false;
  try {
   if(disk.enabled){const family=parentId&&parent&&envelope?{kind:envelope.version==='semk2-clip-rendition/1'?'small-video/1' as const:'video-ladder/2' as const,parent,envelope}:undefined;saved=await disk.save(card,parts,signal,[...protectedIds()],family,receivedAt.get(family?.parent.clipId??id))}
   assertCurrent();authorized=await disk.authorize('');assertCurrent();
   if(saved&&!authorized){await disk.discard(id,saved).catch(()=>{});saved=false;assertCurrent()}
   if(!entry.alive())throw Error('Clip resume expired before commit');
   const memoryVictims=saved?[]:planMemory(card.totalBytes+card.manifest.lengthBytes,childParents.has(id),entry);
   assertCurrent();const staged=new Set(added);for(const victim of memoryVictims)removeMemory(victim,staged);
   if(!saved){used+=parts.reduce((n,x)=>n+x.bytes.length,0);stored.set(id,{card,items:parts})}
   else{diskOnly.add(id);dropHashes(parts.map(part=>part.descriptor.infoHash))}
   committed=true;entry.clear();if(feed)void feed.removePieces(id).catch(()=>{});if(childParents.has(id)){const parent=cards.get(childParents.get(id)!);if(parent)clearAssetResume(parent)}
  } catch(error) {
   if(saved&&ctx===c&&version===v)await disk.discard(id,saved).catch(()=>{});
   throw error;
  }
  const childResult=childParents.has(id);if(c.canForward()&&(authorized||stored.has(id))){if(childResult)renditionBroadcast({type:'clip-rendition-have',clipIds:[id]});else broadcast({type:'clip-have',clipIds:[id]})}notify();return parts.slice(1).map(x=>childResult?x.bytes.slice():x.bytes);
 }catch(error){if(ownsResume()&&!(isClipResumableError(error)||!signal.aborted&&error instanceof PeerFetchUnavailable)){entry.clear();if(feed)void feed.removePieces(id).catch(()=>{})}throw error}finally{if(ctx===c&&version===v)clearFragments(id);signal.removeEventListener('abort',onAbort);if(!committed&&ctx===c&&v===version)dropHashes(added);if(!reserved)finishBusy(c,v)}}
 async function audioInput(id:string,signal:AbortSignal){
  const c=ctx,v=version;if(!c)throw Error('Clip unavailable');
  const release=pin(id),started=stamp();let ownsBusy=false,waited=false;
  try{
   while(roomBusy()){waited=true;await waitForIdle(c,v,id,signal,started);check(c,v)}
   if(waited&&elapsed(started)>=30000)throw Error('Clip preparation timed out waiting for the current operation');
   check(c,v);if(signal.aborted)throw new DOMException('Clip cancelled','AbortError');
   busy=true;ownsBusy=true;notify();
   const parts=await downloadInner(id,signal,undefined,true);check(c,v);purge();const card=cards.get(id);if(!card||signal.aborted)throw Error('Clip expired or cancelled');
  const cached=stored.get(id),entry=cached?.items[0]||await disk.load(card.manifest.infoHash);check(c,v);
  if(!entry)throw Error('Clip manifest integrity failed');const manifestBytes=entry.bytes.slice();if(!await verifyObjectBytes(manifestBytes,card.manifest))throw Error('Clip manifest integrity failed');
  const manifest=validateClipManifest(JSON.parse(decoder.decode(manifestBytes)),card);
  for(let i=0;i<parts.length;i++){check(c,v);if(signal.aborted||card.expiresAtMs<=Date.now())throw Error('Clip expired or cancelled');if(!await verifyObjectBytes(parts[i],manifest.objects[i]))throw Error('Clip audio integrity failed')}
  check(c,v);if(signal.aborted||card.expiresAtMs<=Date.now())throw Error('Clip expired or cancelled');return {card,parts,manifestBytes};}finally{release();if(ownsBusy)finishBusy(c,v)}
 }
 function dropReleased(c:Context,hashes:string[]){if(ctx===c)dropHashes(hashes)}
 function offload(id:string,c:Context){const item=stored.get(id);if(!item)return;stored.delete(id);diskOnly.add(id);used-=item.items.reduce((n,x)=>n+x.bytes.length,0);dropHashes(item.items.map(x=>x.descriptor.infoHash))}
 async function enableStorage(){
  const c=ctx;if(!c||busy)throw Error('Finish the current clip operation first');const v=version,storageVersion=storageEpoch;busy=true;notify();
  const before=new Map([...cards].map(([id])=>[id,JSON.stringify(renditions.all(id).map(e=>e.child.clipId).sort())] as const));
  const localBefore=new Set([...cards.keys(),...childParents.keys()].filter(hasLocal));
  try{
   const restored=await disk.enable(diskContext(c,v));check(c,v);
   let opened:Awaited<ReturnType<typeof openSocialFeedDisk>>|undefined;
   if(!c.mediaOnlyStorage)try{opened=await openSocialFeedDisk(c.roomId,c.sourceKey);check(c,v);if(storageEpoch!==storageVersion)throw new DOMException('Storage cancelled','AbortError');const posts=(await opened.posts()).filter(post=>withinRoomDeadline(post.parent,c));
    // Storage for posts and drafts remains useful if only the optional byte estimate fails.
    await opened.restorePieceEstimates(posts).catch(()=>{});check(c,v);if(storageEpoch!==storageVersion)throw new DOMException('Storage cancelled','AbortError');feed?.close();feed=opened;opened=undefined;postStorageFailure=undefined;restoringPosts=true;for(const record of posts){const card=record.parent,old=cards.get(card.clipId);if(old&&JSON.stringify(old)!==JSON.stringify(card))continue;if(!old&&!childParents.has(card.clipId)&&makeCardRoom(card)){cards.set(card.clipId,card);emitAdded(card,undefined,record.receivedAtMs)}if(!cards.has(card.clipId))continue;rememberReceipt(card.clipId,record.receivedAtMs);for(const item of [...(record.rendition?[record.rendition]:[]),...(record.renditions??[])]){const slot=item.version==='semk2-clip-rendition/1'?'small':item.profile.name;if(!renditions.slot(card.clipId,slot)&&renditions.all(card.clipId).length<3&&cards.size+renditions.size<CLIP_ROOM_CARD_LIMIT&&!asset(item.child.clipId)){renditions.set(card.clipId,item);childParents.set(item.child.clipId,card.clipId)}}c.restoreProofs?.(record)}restoringPosts=false;for(const id of cards.keys())persistPost(id)}catch(error){opened?.close();restoringPosts=false;if(ctx!==c||version!==v||storageEpoch!==storageVersion)throw error;feed?.close();feed=undefined;postStorageFailure=error instanceof Error&&(error.message==='Feed storage blocked'||error.message==='Feed storage unavailable'&&postStorageFailure==='blocked')?'blocked':'unavailable';c.storageStatus?.(postStorageFailure==='blocked'?'Saved post storage is blocked by another tab. Close other Same End tabs, then use Retry.':'Post context and partial progress storage unavailable. Complete video copies can still be saved.')}

   for(const record of restored){
    const card=record.family?.parent||record.card;check(c,v);if(storageEpoch!==storageVersion)throw new DOMException('Storage cancelled','AbortError');if(evictedDiskCards.has(card.clipId))continue;
    const old=cards.get(card.clipId);
    if(old&&JSON.stringify(old)!==JSON.stringify(card))continue;
    if(!old&&!childParents.has(card.clipId)&&makeCardRoom(card)){cards.set(card.clipId,card);emitAdded(card,undefined,record.receivedAtMs??null)}
    if(!cards.has(card.clipId))continue;
    rememberReceipt(card.clipId,record.receivedAtMs);
    if(record.family){const envelope=record.family.envelope,slot=envelope.version==='semk2-clip-rendition/1'?'small':envelope.profile.name,existing=renditions.slot(card.clipId,slot);
     if(!existing&&renditions.all(card.clipId).length<3&&!asset(envelope.child.clipId)&&cards.size+renditions.size<CLIP_ROOM_CARD_LIMIT){renditions.set(card.clipId,envelope);childParents.set(envelope.child.clipId,card.clipId)}
     if(JSON.stringify(renditions.byChild(envelope.child.clipId))===JSON.stringify(envelope))diskOnly.add(envelope.child.clipId);
    }else diskOnly.add(card.clipId);
   }
   for(const [id,item] of [...stored]){
    const parentId=childParents.get(id),parent=parentId?cards.get(parentId):undefined,envelope=parentId?renditions.byChild(id):undefined;
    const family=parent&&envelope?{kind:envelope.version==='semk2-clip-rendition/1'?'small-video/1' as const:'video-ladder/2' as const,parent,envelope}:undefined;
    if(parentId&&!family)continue;
    if(await disk.save(item.card,item.items,undefined,[...protectedIds()],family,receivedAt.get(parentId??id))){check(c,v);offload(id,c)}
   }
   // A paced announcement may have snapshotted cards before disk restoration.
   // Coalesce only newly restored metadata or copies into a follow-up pass.
   const changed = new Set<string>();
   for (const cardId of cards.keys()) {
    const renditionId = JSON.stringify(renditions.all(cardId).map(e=>e.child.clipId).sort());
    if (before.get(cardId) !== renditionId) changed.add(cardId);
   }
   const gained = new Set<string>();
   for (const clipId of [...cards.keys(), ...childParents.keys()]) {
    if (hasLocal(clipId) && !localBefore.has(clipId)) gained.add(family(clipId));
   }
   for(const id of c.peers()){
    // A retained source may have refused its known parent while it had no
    // local copy. Retry only those previously refused cards when bytes arrive.
    const delta = new Set(changed);
    const refused = parentRetries.get(id);
    for (const cardId of gained) {
     if (refused?.has(cardId)) delta.add(cardId);
    }
    if (!delta.size) continue;
    if (!syncing.has(id)) {
     void announce(id, {only:delta}).catch(() => {});
     continue;
    }
    const pending = restoreAnnouncements.get(id) ?? new Set<string>();
    for (const cardId of pending) {
     if (!cards.has(cardId)) pending.delete(cardId);
    }
    for (const cardId of delta) {
     if (cards.has(cardId) && pending.size < CLIP_ROOM_CARD_LIMIT) pending.add(cardId);
    }
    restoreAnnouncements.set(id, pending);
   }
   // Existing metadata can gain a disk copy without needing its card replayed.
   // Inventory refresh is bounded and checks forwarding consent and storage.
   if(gained.size)void refreshInventory().catch(()=>{});notify();
  }finally{finishBusy(c,v)}
 }
 function closeStorage(){displacedPosts.clear();storageEpoch++;feed?.close();feed=undefined;const ids=[...cards.keys(),...childParents.keys()].filter(id=>disk.has(id));if(ctx)dropReleased(ctx,disk.hashes());disk.close();removed(ids)}
 async function deleteStorage(roomId:string,sourceKey:string){resume.clear();closeStorage();await Promise.all([deleteClipStorage(roomId,sourceKey,true),deleteSocialFeedDisk(roomId,sourceKey)])}
 async function clearStorage(){displacedPosts.clear();resume.clear();const c=ctx;storageEpoch++;feed?.close();feed=undefined;await disk.clear();if(c)await deleteSocialFeedDisk(c.roomId,c.sourceKey);notify()}
 // Local counts only. Sampling the panel must never start disk I/O or peer work.
 function storageSummary(){
  const time=Date.now();
  let known=0,memoryComplete=0,diskIndexed=0,indexedBytes=0;
  for(const card of cards.values()){
   if(card.expiresAtMs<=time)continue;
   known++;
   let memory=false;
   for(const asset of familyCards(card.clipId)){
    if(asset.expiresAtMs<=time)continue;
    if(stored.get(asset.clipId)?.items.length===asset.objectCount+1)memory=true;
    if(disk.has(asset.clipId)){diskIndexed++;indexedBytes+=asset.totalBytes+asset.manifest.lengthBytes}
   }
   if(memory)memoryComplete++;
  }
  return {known,memoryComplete,diskIndexed,indexedBytes};
 }
 function debugSnapshot(){
  // Pure diagnostic view: do not call purge(), load(), verify(), or change peer/cache state.
  const t=stamp(),livePeers=new Set(ctx?.peers()||[]),all=[...cards.values()];
  return {busy,storedBytes:used,totalCards:all.length,renditionCount:renditions.size,totalAssets:all.length+renditions.size,
   fragmentTransfer:{...fragmentTransfer},renditions:[...renditions.entries()].slice(0,CLIP_ROOM_CARD_LIMIT).map(([parentId,envelope])=>{const child=envelope.child,cached=stored.get(child.clipId);const freshClaims=[...availability].filter(([peer,claims])=>{const at=claims.get(child.clipId);return livePeers.has(peer)&&!!at&&elapsed(at,t)<CLIP_AVAILABILITY_TTL_MS}).length;return {parentId,clipId:child.clipId,expiresAtMs:child.expiresAtMs,validNow:child.expiresAtMs>t.wall,totalBytes:child.totalBytes,manifestBytes:child.manifest.lengthBytes,objectCount:child.objectCount,local:!!cached&&cached.items.length===child.objectCount+1||disk.has(child.clipId),freshAvailabilityClaims:freshClaims}}),
   truncated:all.length>64,cards:all.slice(-64).map(card=>{
   const cached=stored.get(card.clipId),diskEntry=disk.debugDescribe(card.clipId);
   const freshClaims=[...availability].filter(([peer,claims])=>{const at=claims.get(card.clipId);return livePeers.has(peer)&&!!at&&elapsed(at,t)<CLIP_AVAILABILITY_TTL_MS}).length;
   return {clipId:card.clipId,issuedAtMs:card.issuedAtMs,expiresAtMs:card.expiresAtMs,validNow:card.expiresAtMs>t.wall,totalBytes:card.totalBytes,objectCount:card.objectCount,manifest:{infoHash:card.manifest.infoHash,sha256:card.manifest.sha256},freshAvailabilityClaims:freshClaims,memory:cached?{complete:cached.items.length===card.objectCount+1,descriptors:cached.items.slice(0,97).map(x=>({kind:x.descriptor.kind,infoHash:x.descriptor.infoHash,sha256:x.descriptor.sha256})),truncated:cached.items.length>97}:null,disk:diskEntry??null};
  })};
 }
 function canStageAsset(id:string){
  purge();const card=asset(id);if(!card)return false;if(hasLocal(id)||resume.find(resumeIdentity(card)))return true;
  try{planMemory(card.totalBytes+card.manifest.lengthBytes,childParents.has(id));return true}catch{return false}
 }
 // A decoder fallback belongs to the same post. Prefer complete local media
 // before asking a peer, then choose the smallest eligible copy in that group.
 function recoveryChild(parentId:string,{failed,localOnly,eligible}:DecodeRecoveryCriteria){
  purge();
  const parent=cards.get(parentId),c=ctx;
  if(!parent||!c)return;
  const bytes=(card:ClipCard)=>card.totalBytes+card.manifest.lengthBytes;
  const candidates=renditions.all(parentId).map(envelope=>({envelope,local:hasLocal(envelope.child.clipId)}));
  candidates.sort((a,b)=>Number(b.local)-Number(a.local)||bytes(a.envelope.child)-bytes(b.envelope.child));
  for(const {envelope,local} of candidates){
   const child=envelope.child;
   if(child.clipId===failed.clipId||child.manifest.sha256===failed.manifest.sha256||bytes(child)>=bytes(failed))continue;
   if(!local&&(localOnly||!c.peers().some(peer=>availability.get(peer)?.has(child.clipId))))continue;
   try{validateClipRenditionCard(envelope,c.roomId,c.sourceKey,parent)}catch{continue}
   const profile=envelope.version==='semk2-clip-rendition/2'?envelope.profile:undefined;
   if(eligible(child,profile)&&canStageAsset(child.clipId))return child;
  }
 }
 function fallbackChild(parentId:string){
  purge();if(downloadOwner?.timedOut)return;if(roomBusy()||downloadOwner)return {waitMs:250};
  const parent=cards.get(parentId),c=ctx;if(!parent||!c||hasLocal(parentId))return;
  for(const envelope of renditions.all(parentId).sort((a,b)=>a.child.totalBytes-b.child.totalBytes)){
   const child=envelope.child;try{validateClipRenditionCard(envelope,c.roomId,c.sourceKey,parent)}catch{continue}
   const available=hasLocal(child.clipId)||c.peers().some(peer=>availability.get(peer)?.has(child.clipId));
   const original=resume.find(resumeIdentity(parent))?.snapshot(),partial=resume.find(resumeIdentity(child))?.snapshot();
   if(canStageAsset(child.clipId)&&cheaperSmallClip(parent,child,original,partial,available))return child;
  }
 }
 function representationCandidates(parentId:string){
  purge();
  const parent=cards.get(parentId);
  if(!parent)return [];
  function candidate(card:ClipCard,profile?:VideoLadderProfile){
   const identity=resumeIdentity(card);
   const inMemory=resume.find(identity)?.snapshot()?.presentBytes??0;
   const onDisk=feed?.estimatedSavedBytes(card.clipId,identity)??0;
   // Disk and memory can contain the same ranges. Count the larger estimate once.
   return {card,profile,savedBytes:Math.max(inMemory,onDisk)};
  }
  return [candidate(parent),...renditions.all(parentId).map(e=>candidate(e.child,e.version==='semk2-clip-rendition/2'?e.profile:undefined))];
 }
 const memoryOffersHash=(hash:string)=>[...stored].some(([id,item])=>canOffer(id)&&item.items.some(part=>part.descriptor.infoHash===hash));
 const diskOffersHash=(hash:string)=>offerPolicy?disk.clipAssociations(hash).some(card=>canOffer(card.clipId)):disk.hasHash(hash);
 function canServeHash(hash:string){
  purge();
  return [...fragments.keys()].some(id=>partialAllowed(id,hash))||memoryOffersHash(hash)||diskOffersHash(hash);
 }
 async function authorizeObject(hash:string){
  const c=ctx,policy=offerPolicy;
  if(policy&&!canServeHash(hash))return false;
  const partial=[...fragments].filter(([,f])=>[...f.indices.values()].some(d=>d.infoHash===hash));
  if(partial.length&&!partial.some(([id])=>partialAllowed(id,hash))&&!referenced(hash)&&!diskOffersHash(hash))return false;
  const allowed=partial.some(([id])=>partialAllowed(id,hash))||await disk.authorize(hash)||memoryOffersHash(hash);
  return allowed&&(!policy||ctx===c&&canServeHash(hash));
 }
 async function loadObject(hash:string){
  const c=ctx,policy=offerPolicy;
  if(policy&&!canServeHash(hash))return;
  const loaded=await disk.load(hash);
  if(!policy||ctx===c&&canServeHash(hash))return loaded;
 }
 return {ingestDescription(value:unknown){const c=ctx;return !!c&&acceptCard(value,c,'tracker')},directoryEntries,confirmHolder,rendition(parentId:string){purge();return renditions.get(parentId)},renditions(parentId:string){purge();return renditions.all(parentId)},representationCandidates,fallbackChild,recoveryChild,canStageAsset,canResumeAsset(id:string){const card=asset(id);return !!card&&!!resume.find(resumeIdentity(card))},canResume(id:string){return familyHasResume(id)},discardResume(id?:string){if(!id||familyHasResume(id))resume.clear()},retainResumeFor(id:string){if(!familyHasResume(id))resume.clear()},
 representation(parentId:string,preferSmall:boolean){
  purge();
  const parent=cards.get(parentId);if(!parent)return;
  const child=renditions.get(parentId)?.child;
  if(!child)return parent;
  const offered=(id:string)=>!!ctx&&ctx.peers().some(peer=>availability.get(peer)?.has(id));
  const parentLocal=hasLocal(parentId),childLocal=hasLocal(child.clipId);
  const parentOffered=offered(parentId),childOffered=offered(child.clipId);
  const partial=[parent,child].find(card=>resume.find(resumeIdentity(card)));
  if(partial){
   // A complete copy plays immediately. Otherwise retain the exact partial
   // while its supplier is reachable, or no usable alternate can be staged.
   if(parentLocal)return parent;
   if(childLocal)return child;
   const other=partial===parent?child:parent;
   if(offered(partial.clipId)||!offered(other.clipId)||!canStageAsset(other.clipId))return partial;
   return other;
  }
  if(preferSmall&&parent.totalBytes+parent.manifest.lengthBytes>3*1024*1024&&(childLocal||childOffered))return child;
  if(!parentLocal&&!childLocal&&parentOffered&&childOffered&&feed){
   const parentSaved=feed.estimatedSavedBytes(parentId,resumeIdentity(parent));
   const childSaved=feed.estimatedSavedBytes(child.clipId,resumeIdentity(child));
   const originalBytes=parent.totalBytes+parent.manifest.lengthBytes;
   const smallBytes=child.totalBytes+child.manifest.lengthBytes;
   // Only change the ordinary preference if the estimated remainder of the
   // partially saved option is cheaper. An estimate never makes a clip ready.
   const originalRemaining=originalBytes-parentSaved,smallRemaining=smallBytes-childSaved;
   if(parentSaved>0&&originalRemaining<smallRemaining)return parent;
   if(childSaved>0&&smallRemaining<originalRemaining)return child;
  }
  if(parentLocal)return parent;
  if(childLocal||(preferSmall||!parentOffered)&&childOffered)return child;
  return parent;
 },
 hasPlayable(parentId:string){purge();if(!cards.has(parentId))return false;return familyCards(parentId).some(card=>hasLocal(card.clipId))},
 availablePlayable(parentId:string){purge();if(!ctx||!cards.has(parentId))return 0;const ids=familyCards(parentId).map(card=>card.clipId);return new Set(ctx.peers().filter(peer=>ids.some(id=>availability.get(peer)?.has(id)))).size},
 localRepresentationByHash(parentId:string,hash:string){
  purge();const parent=cards.get(parentId);if(!parent)return;
  const children=renditions.all(parentId).map(e=>e.child);
  for(const card of [parent,...children]){
   if(!card||card.manifest.sha256!==hash||!hasLocal(card.clipId))continue;
   if(card===parent)return card;
   const envelope=renditions.byChild(card.clipId);
   try{if(!envelope)return;validateClipRenditionCard(envelope,parent.roomId,parent.sourceKey,parent);return card}catch{return}
  }
 },
 localRepresentation(parentId:string,transferId:string){purge();const parent=cards.get(parentId);if(!parent)return;const e=renditions.byChild(transferId);const transfer=transferId===parentId?parent:e?.parentClipId===parentId?e.child:undefined;return transfer?.clipId===transferId?transfer:undefined},
 representationCurrent(parentId:string,transfer:ClipCard){purge();const parent=cards.get(parentId);if(!parent)return false;if(JSON.stringify(parent)===JSON.stringify(transfer))return true;const envelope=renditions.byChild(transfer.clipId);if(!envelope||envelope.parentClipId!==parentId||JSON.stringify(envelope.child)!==JSON.stringify(transfer))return false;try{validateClipRenditionCard(envelope,parent.roomId,parent.sourceKey,parent);return true}catch{return false}},
 firstReceivedAt(id:string){return receivedAt.get(id)},debugSnapshot,storageSummary,saveStoredCaption:disk.saveCaption,storedCaption:disk.storedCaption,viewingStore(){return feed},async durableSnapshot(id:string){const card=asset(id),store=feed;if(!card||!store)return {available:false,pending:pieceWrites,candidates:[]};const rows=await store.pieces(id,resumeIdentity(card));if(feed!==store)return {available:false,pending:pieceWrites,candidates:[]};return {available:true,pending:pieceWrites,candidates:rows.map(row=>({index:row.index,bytes:row.bytes.length,descriptor:row.descriptor,until:row.until}))}},attach,restore,persistPost,publish,publishRendition,receive,canSend,queueExpired,tick,download,readLocal,audioInput,restoreMetadata(value:unknown,authorised:()=>boolean){const c=ctx;return !!c&&authorised()&&acceptCard(value,c,undefined)},enableStorage,deleteStorage,clearStorage,closeStorage,storageEnabled:()=>disk.enabled,postStorageEnabled:()=>!!feed,postStorageFailure:()=>postStorageFailure,authorizeObject,loadObject,get diskBytes(){return disk.bytes},ready(id:string){send(id,{type:'clip-hello'});ladderHello.add(id);if(!ladderPeers.has(id)){const t=retryClock();if(t!==undefined&&!ladderAttempts.has(id))ladderAttempts.set(id,{at:t,count:1});send(id,{type:'clip-ladder-hello/2'})};if(!helloSent.has(id)){helloSent.add(id);sendNegotiation(id,'clip-rendition-hello')}else repeatNegotiation(id,'clip-rendition-hello')},forgetPeer(id:string){parentRetries.delete(id);fragmentClaims.delete(id);fragmentRates.delete(id);negotiationRetries.delete(id);negotiationAttempts.delete(id);awaitingAck.delete(id);lastSync.delete(id);syncing.delete(id);restoreAnnouncements.delete(id);renditionPeers.delete(id);ladderPeers.delete(id);ladderHello.delete(id);ladderAttempts.delete(id);helloSent.delete(id);helloAnswered.delete(id);if(availability.delete(id))notify()},/** Current primary metadata only; callers still validate signed card content. */
 card(id:string){const card=cards.get(id);return card&&card.expiresAtMs>Date.now()?card:undefined},available(id:string){purge();if(!ctx||!asset(id))return 0;return ctx.peers().filter(peer=>availability.get(peer)?.has(id)).length},list(){purge();return [...cards.values()]},parentForAsset(id:string){purge();if(!asset(id))return;return childParents.get(id)??id},has(id:string){purge();return !!asset(id)&&hasLocal(id)},get used(){purge();return used},get reservedBytes(){purge();return resume.reserved},reservationFor(id:string){purge();const card=asset(id);return card?resume.find(resumeIdentity(card))?.reserved??0:0},get busy(){return roomBusy()},get suspendable(){return !roomBusy()&&!downloadOwner&&!pins.size&&!disk.pinnedIds().length&&!syncing.size},clipAssociations(hash:string):ClipCard[]{
  purge();const result:ClipCard[]=[];
  const add=(id:string)=>{const parent=cards.get(childParents.get(id)??id);if(parent&&parent.expiresAtMs>Date.now())result.push(parent)};
  for(const [id,item] of stored)if(item.items.some(part=>part.descriptor.infoHash===hash))add(id);
  for(const [id,f] of fragments)if(partialAllowed(id,hash)&&[...f.indices.values()].some(d=>d.infoHash===hash))add(id);
  result.push(...disk.clipAssociations(hash));return result;
 },representationAssociations(hash:string):Array<{parent:ClipCard;representation:ClipCard}>{
  purge();const result:Array<{parent:ClipCard;representation:ClipCard}>=[];
  const add=(id:string)=>{const parent=cards.get(childParents.get(id)??id),representation=asset(id);if(parent&&representation&&parent.expiresAtMs>Date.now())result.push({parent,representation})};
  for(const [id,item] of stored)if(item.items.some(part=>part.descriptor.infoHash===hash))add(id);
  for(const [id,f] of fragments)if(partialAllowed(id,hash)&&[...f.indices.values()].some(d=>d.infoHash===hash))add(id);
  result.push(...disk.representationAssociations(hash));return result;
 },ownsObject(hash:string){return [...fragments.keys()].some(id=>partialAllowed(id,hash))||[...stored.values()].some(item=>item.items.some(part=>part.descriptor.infoHash===hash))||disk.hasHash(hash)},canServeHash,clear(){offerPolicy=undefined;cancelIdleWaiter();resume.clear();holderChanged?.();resumeRoom='';displacedPosts.clear();version++;ctx=undefined;storageEpoch++;feed?.close();feed=undefined;disk.close();receivedAt.clear();diskOnly.clear();evictedDiskCards.clear();cards.clear();renditions.clear();childParents.clear();renditionPeers.clear();ladderPeers.clear();ladderHello.clear();ladderAttempts.clear();helloSent.clear();helloAnswered.clear();negotiationRetries.clear();negotiationAttempts.clear();awaitingAck.clear();syncing.clear();restoreAnnouncements.clear();parentRetries.clear();stored.clear();availability.clear();fragments.clear();fragmentClaims.clear();fragmentRates.clear();Object.assign(fragmentTransfer,{partialObjects:0,partialBytes:0,fallbackObjects:0,fallbackBytes:0});pins.clear();lastSync.clear();lastRefresh=undefined;used=0;busy=false},detach(){cancelIdleWaiter();const previous=ctx;if(previous)version++;ctx=undefined;holderChanged?.();if(previous){const v=version,scope=resumeRoom;disk.rebind({...diskContext(previous,v),current:()=>ctx===undefined&&version===v&&resumeRoom===scope})}availability.clear();fragments.clear();fragmentClaims.clear();fragmentRates.clear();renditionPeers.clear();ladderPeers.clear();ladderHello.clear();ladderAttempts.clear();helloSent.clear();helloAnswered.clear();negotiationRetries.clear();negotiationAttempts.clear();awaitingAck.clear();syncing.clear();restoreAnnouncements.clear();parentRetries.clear();lastSync.clear();lastRefresh=undefined;busy=false}};
}

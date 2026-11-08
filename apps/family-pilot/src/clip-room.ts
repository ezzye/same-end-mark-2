import {CLIP_MAX_AGE,CLIP_MAX_OBJECTS,CLIP_MANIFEST_MIME,signClipCard,validateClipCard,validateClipManifest,type ClipCard,type ClipManifest} from './clip-contract';
import {randomKey} from './authority';
import {CLIP_ROOM_CARD_LIMIT, CLIP_ROOM_RETAINED_BYTES, CLIP_INVENTORY_CHUNK, CLIP_AVAILABILITY_TTL_MS, CLIP_INVENTORY_REFRESH_MS} from './clip-policy';
import {createClipDisk} from './clip-disk';
import {deleteClipStorage} from './clip-storage';
import {verifyObjectBytes} from './object-integrity';
import {createClipResume} from './clip-resume';
import {isAudioSafetyHold,isClipReconnect,isAutomaticClipTimeout,isClipResumableError} from './audio-safety-cancellation';
import {PeerFetchUnavailable} from './peer-fetch-errors';
import type {MediaInput,ObjectDescriptor,PeerEngine} from './contracts';
const encoder=new TextEncoder(), decoder=new TextDecoder('utf-8',{fatal:true});
export type ClipProgress={clipId:string;verifiedBytes:number;totalBytes:number;source:'peer'|'local';remoteVerifiedBytes?:number};
type Stored={card:ClipCard;items:{descriptor:ObjectDescriptor;bytes:Uint8Array}[]};
type Context={roomId:string;sourceKey:string;engine:PeerEngine;privateKey?:CryptoKey;current:()=>boolean;peers:()=>string[];send:(id:string,raw:string)=>boolean;canForward:()=>boolean;changed:()=>void;storageStatus?:(message:string)=>void;protectedClipIds?:()=>readonly string[];protectedMetadataClipIds?:()=>readonly string[];keepObject?:(hash:string)=>boolean};
export function createClipRoom(added?:(card:ClipCard)=>void){
 const resume=createClipResume(CLIP_ROOM_RETAINED_BYTES,5*60*1000);let resumeRoom='';
 const resumeIdentity=(card:ClipCard)=>JSON.stringify(card);
 const emitAdded=(card:ClipCard)=>{try{added?.(card)}catch{/* Rendering observers cannot undo an accepted clip. */}};
 let ctx:Context|undefined,version=0,busy=false;const disk=createClipDisk();const syncing=new Map<string,number>(), lastSync=new Map<string,{wall:number;mono:number}>();const diskOnly=new Set<string>(), evictedDiskCards=new Map<string,number>();const cards=new Map<string,ClipCard>(),stored=new Map<string,Stored>(),availability=new Map<string,Map<string,{wall:number;mono:number}>>(), pins=new Map<string,Set<symbol>>();let used=0, lastRefresh: {wall:number;mono:number}|undefined;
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
 const protectedIds=()=>new Set([...pins.keys(),...(ctx?.protectedClipIds?.()||[])]);
 const hasLocal=(id:string)=>stored.has(id)||disk.has(id);
 const referenced=(hash:string)=>[...stored.values()].some(item=>item.items.some(part=>part.descriptor.infoHash===hash))||!!ctx?.keepObject?.(hash);
 const dropHashes=(hashes:string[],retain:ReadonlySet<string>=new Set())=>{for(const hash of hashes)if(!retain.has(hash)&&!referenced(hash))ctx?.engine.drop(hash)};
 const notify=()=>{try{ctx?.changed()}catch{/* An observer cannot undo an accepted clip. */}};
 const send=(id:string,value:unknown)=>{const raw=JSON.stringify(value);if(encoder.encode(raw).length<=4096)ctx?.send(id,raw)};
 const broadcast=(value:unknown)=>{for(const id of ctx?.peers()||[])send(id,value)};
 const chunks=(ids:string[],fn:(ids:string[])=>void)=>{for(let i=0;i<ids.length;i+=CLIP_INVENTORY_CHUNK)fn(ids.slice(i,i+CLIP_INVENTORY_CHUNK))};
 function withdraw(ids:string[]){chunks(ids,part=>broadcast({type:'clip-withdraw',clipIds:part}))}
 function removeMemory(id:string,retain:ReadonlySet<string>=new Set()){
  const old=stored.get(id);if(!old)return;
  stored.delete(id);used-=old.items.reduce((n,x)=>n+x.bytes.length,0);
  dropHashes(old.items.map(x=>x.descriptor.infoHash),retain);
  if(!hasLocal(id))withdraw([id]);
 }
 function purge(){
  resume.purge();disk.expire();const now=Date.now(),clock=stamp();for(const [id,expires] of evictedDiskCards)if(expires<=now)evictedDiskCards.delete(id);
  for(const [id,card] of cards)if(card.expiresAtMs<=now){if(resume.matches(resumeIdentity(card)))resume.clear();cards.delete(id);removeMemory(id);diskOnly.delete(id);for(const set of availability.values())set.delete(id)}
  for(const [peer,claims] of availability){for(const [id,at] of claims)if(!cards.has(id)||elapsed(at,clock)>=CLIP_AVAILABILITY_TTL_MS)claims.delete(id);if(!claims.size)availability.delete(peer)}
 }
 function planMemory(bytes:number):string[]{
  if(!Number.isSafeInteger(bytes)||bytes<0||bytes>CLIP_ROOM_RETAINED_BYTES)throw Error('Not enough room in the temporary clip memory');
  const protectedSet=protectedIds();let remaining=used+resume.reserved;const victims:string[]=[];
  const candidates=[...stored.values()].filter(x=>!protectedSet.has(x.card.clipId)).sort((a,b)=>a.card.issuedAtMs-b.card.issuedAtMs||a.card.clipId.localeCompare(b.card.clipId));
  for(const item of candidates){if(remaining+bytes<=CLIP_ROOM_RETAINED_BYTES)break;victims.push(item.card.clipId);remaining-=item.items.reduce((n,x)=>n+x.bytes.length,0)}
  if(remaining+bytes>CLIP_ROOM_RETAINED_BYTES)throw Error('Not enough room in the temporary clip memory');
  return victims;
 }
 function cardVictim(incoming:ClipCard):ClipCard|undefined{
  if(cards.size<CLIP_ROOM_CARD_LIMIT)return;
  const protectedSet=new Set([...protectedIds(),...(ctx?.protectedMetadataClipIds?.()||[])]);
  const oldest=[...cards.values()].filter(card=>!protectedSet.has(card.clipId)).sort((a,b)=>a.issuedAtMs-b.issuedAtMs||a.clipId.localeCompare(b.clipId))[0];
  if(!oldest||oldest.issuedAtMs>incoming.issuedAtMs)throw Error('Room clip limit reached');
  if(disk.has(oldest.clipId)&&evictedDiskCards.size>=256&&!evictedDiskCards.has(oldest.clipId))throw Error('Older browser copies are still being removed');
  return oldest;
 }
 function evictCard(card:ClipCard,retain:ReadonlySet<string>=new Set()){
  if(resume.matches(resumeIdentity(card)))resume.clear();cards.delete(card.clipId);removeMemory(card.clipId,retain);diskOnly.delete(card.clipId);withdraw([card.clipId]);
  for(const set of availability.values())set.delete(card.clipId);
  if(disk.has(card.clipId)){
   evictedDiskCards.set(card.clipId,card.expiresAtMs);const c=ctx,v=version;
   void disk.discardById(card.clipId).then(()=>{if(ctx===c&&version===v&&!disk.has(card.clipId))evictedDiskCards.delete(card.clipId)}).catch(()=>{if(ctx===c&&version===v)c?.storageStatus?.('An older browser copy could not be removed; it is no longer shown in the room.')});
  }
 }
 function makeCardRoom(incoming:ClipCard){try{const victim=cardVictim(incoming);if(victim)evictCard(victim);return true}catch{return false}}
 function pin(id:string){
  const token=Symbol(), active=pins.get(id)||new Set<symbol>();active.add(token);pins.set(id,active);
  return ()=>{const current=pins.get(id);if(!current)return;current.delete(token);if(!current.size)pins.delete(id)};
 }
 const announce=async(id:string)=>{const c=ctx,v=version;if(syncing.get(id)===v)return;syncing.set(id,v);try{purge();for(const card of [...cards.values()].sort((a,b)=>b.issuedAtMs-a.issuedAtMs||a.clipId.localeCompare(b.clipId))){if(!c||ctx!==c||v!==version||!c.current()||!c.peers().includes(id))return;send(id,card);await new Promise(r=>setTimeout(r,250))}if(ctx===c&&v===version&&c?.canForward()){const authorized=await disk.authorize('');if(ctx!==c||v!==version||!c.current())return;const ids=[...cards.keys()].filter(key=>stored.has(key)||(authorized&&disk.has(key)));chunks(ids,part=>send(id,{type:'clip-have',clipIds:part}))}}finally{if(syncing.get(id)===v)syncing.delete(id)}};
 async function refreshInventory(){
  const c=ctx,v=version;if(!c||!c.current()||!c.canForward())return;
  const authorized=await disk.authorize('');if(ctx!==c||v!==version||!c.current()||!c.canForward())return;
  const ids=[...cards.keys()].filter(id=>stored.has(id)||(authorized&&disk.has(id)));
  for(const peer of c.peers())chunks(ids,part=>send(peer,{type:'clip-have',clipIds:part}));
 }
 function tick(){const current=ctx,clock=stamp();if(current?.current())for(const peer of current.peers()){const previous=lastSync.get(peer);if(!previous||elapsed(previous,clock)>=45000){lastSync.set(peer,clock);void announce(peer).catch(()=>{})}}const before=[...availability.values()].reduce((n,claims)=>n+claims.size,0);purge();if(before!==[...availability.values()].reduce((n,claims)=>n+claims.size,0))notify();if(!lastRefresh||elapsed(lastRefresh,clock)>=CLIP_INVENTORY_REFRESH_MS){lastRefresh=clock;void refreshInventory().catch(()=>{})}}
 function removed(ids:string[]){const gone=ids.filter(id=>!hasLocal(id));for(const id of gone)diskOnly.delete(id);if(gone.length){withdraw(gone);notify()}}
 function diskContext(c:Context,v:number){return {roomId:c.roomId,sourceKey:c.sourceKey,engine:c.engine,current:()=>ctx===c&&version===v&&c.current(),status:(message:string)=>{if(ctx===c&&version===v)c.storageStatus?.(message)},released:(hashes:string[])=>{if(ctx===c&&version===v)dropReleased(c,hashes)},removed:(ids:string[])=>{if(ctx===c&&version===v)removed(ids)}}}
 function attach(c:Context){cancelIdleWaiter();const identity=JSON.stringify([c.roomId,c.sourceKey]);if(resumeRoom&&resumeRoom!==identity){resume.clear();cards.clear();stored.clear();availability.clear();pins.clear();diskOnly.clear();evictedDiskCards.clear();used=0;busy=false}resumeRoom=identity;ctx=c;version++;lastSync.clear();lastRefresh=undefined;disk.rebind(diskContext(c,version));purge();notify()}
 async function restore(){const c=ctx;if(!c)return;const v=version;purge();for(const item of stored.values()){for(const part of item.items){check(c,v);const actual=await c.engine.put({...part.descriptor,bytes:part.bytes});check(c,v);if(actual.infoHash!==part.descriptor.infoHash||actual.sha256!==part.descriptor.sha256)throw Error('Clip restoration failed')}if(!item.items.every(x=>c.engine.has(x.descriptor.infoHash)))throw Error('Clip no longer available')}notify()}
 async function publish(caption:string,objects:MediaInput[],durationMs:number,signal:AbortSignal,ownerCurrent:()=>boolean=()=>true){
  const c=ctx;if(!c?.privateKey||busy)throw Error('Clip capture unavailable');const v=version;const assertCurrent=()=>{check(c,v);if(signal.aborted||!ownerCurrent())throw new DOMException('Clip cancelled','AbortError')};busy=true;notify();const added:string[]=[];let committed=false;try{
   purge();if(!caption.trim()||caption.length>120)throw Error('Enter a caption of up to 120 characters');if(objects.length<2||objects.length>CLIP_MAX_OBJECTS||durationMs<1||durationMs>180000)throw Error('Clip is incomplete or too long');
   const size=objects.reduce((n,x)=>n+x.bytes.length,0);planMemory(size+65536);
   const parts:{descriptor:ObjectDescriptor;bytes:Uint8Array}[]=[];for(const object of objects){assertCurrent();const descriptor=await c.engine.put(object);added.push(descriptor.infoHash);assertCurrent();parts.push({descriptor,bytes:object.bytes})}
   const clipId=randomKey(),manifest:ClipManifest={version:'semk2-clip-manifest/1',roomId:c.roomId,sourceKey:c.sourceKey,clipId,objects:parts.map(p=>p.descriptor)},manifestBytes=encoder.encode(JSON.stringify(manifest));
   if(manifestBytes.length>65536||size+manifestBytes.length>CLIP_ROOM_RETAINED_BYTES)throw Error('Clip manifest exceeds available memory');
   const md=await c.engine.put({kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:CLIP_MANIFEST_MIME,codecConfigId:'clip-manifest/1',bytes:manifestBytes});added.push(md.infoHash);assertCurrent();
   const now=Date.now(),unsigned={type:'clip-card' as const,version:'semk2-clip/1' as const,roomId:c.roomId,sourceKey:c.sourceKey,clipId,caption:caption.trim(),issuedAtMs:now,expiresAtMs:now+CLIP_MAX_AGE,durationMs,totalBytes:size,objectCount:parts.length,manifest:md};
   const card=await signClipCard(unsigned,c.privateKey);assertCurrent();validateClipCard(card,c.roomId,c.sourceKey);validateClipManifest(manifest,card);
   const all=[{descriptor:md,bytes:manifestBytes},...parts];if(!all.every(x=>c.engine.has(x.descriptor.infoHash)))throw Error('Clip could not be retained');
   cardVictim(card);
   let saved:string|false=false,authorized=false;
   try {
    if(disk.enabled)saved=await disk.save(card,all,signal,[...protectedIds()]);
    assertCurrent();authorized=await disk.authorize('');assertCurrent();
    if(saved&&!authorized){await disk.discard(clipId,saved).catch(()=>{});saved=false;assertCurrent()}
    const victim=cardVictim(card), memoryVictims=saved?[]:planMemory(size+manifestBytes.length);
    assertCurrent();
    const staged=new Set(added);if(victim)evictCard(victim,staged);for(const id of memoryVictims)removeMemory(id,staged);
    cards.set(clipId,card);if(saved)diskOnly.add(clipId);
    if(!saved){used+=size+manifestBytes.length;stored.set(clipId,{card,items:all})}else dropHashes(all.map(part=>part.descriptor.infoHash));
    committed=true;
   } catch(error) {
    if(saved&&ctx===c&&version===v)await disk.discard(clipId,saved).catch(()=>{});
    throw error;
   }
   emitAdded(card);broadcast(card);if(c.canForward()&&(authorized||stored.has(clipId)))broadcast({type:'clip-have',clipIds:[clipId]});notify();return card;
  }finally{if(!committed&&ctx===c&&v===version)dropHashes(added);finishBusy(c,v)}
 }
 function receive(peer:string,raw:string){
  const c=ctx;if(!c||!c.current()||!c.peers().includes(peer)||encoder.encode(raw).length>4096)return false;
  let m:any;try{m=JSON.parse(raw)}catch{return false}if(!m||typeof m!=='object'||Array.isArray(m))return false;
  if(m.type==='clip-hello'&&Object.keys(m).length===1){void announce(peer);return true}
  if(m.type==='clip-have'||m.type==='clip-withdraw'){
   if(Object.keys(m).length!==2||!Array.isArray(m.clipIds)||m.clipIds.length>CLIP_INVENTORY_CHUNK||!m.clipIds.every((id:unknown)=>typeof id==='string'&&id.length<=64))return true;
   purge();let claims=availability.get(peer);if(!claims){claims=new Map();availability.set(peer,claims)}
   for(const id of m.clipIds){if(m.type==='clip-withdraw')claims.delete(id);else if(cards.has(id)&&(claims.has(id)||claims.size<CLIP_ROOM_CARD_LIMIT))claims.set(id,stamp())}
   notify();return true;
  }
  if(m.type!=='clip-card')return false;
  try{purge();const card=validateClipCard(m,c.roomId,c.sourceKey);const old=cards.get(card.clipId);if(old&&JSON.stringify(old)!==JSON.stringify(card))return true;if(!old&&makeCardRoom(card)){cards.set(card.clipId,card);emitAdded(card);notify()}return true}catch{return true}
 }
 function canSend(peer:string,raw:string){
  const c=ctx;if(!c||!c.current()||!c.peers().includes(peer)||encoder.encode(raw).length>4096)return false;
  let m:any;try{m=JSON.parse(raw)}catch{return false}
  if(m?.type==='clip-hello')return Object.keys(m).length===1;
  if(m?.type==='clip-card'){const card=cards.get(m.clipId);return !!card&&JSON.stringify(card)===raw}
  if(m?.type==='clip-have'||m?.type==='clip-withdraw'){
   return Object.keys(m).length===2&&Array.isArray(m.clipIds)&&m.clipIds.length>0&&m.clipIds.length<=CLIP_INVENTORY_CHUNK&&m.clipIds.every((id:unknown)=>typeof id==='string'&&(m.type==='clip-have'?c.canForward()&&cards.has(id)&&hasLocal(id):!cards.has(id)||!hasLocal(id)));
  }
  return false;
 }
 async function download(id:string,signal:AbortSignal,onProgress?:(progress:ClipProgress)=>void,localOnly=false){
  const release=pin(id);try{return await downloadInner(id,signal,onProgress,false,localOnly)}finally{release()}
 }
 // A replacement engine must not reuse staging until the old operation has
 // classified its final outcome. A stuck old operation loses its reservation.
 let downloadOwner:{version:number;settled:Promise<void>;timedOut:boolean;draining:boolean}|undefined;
 const roomBusy=()=>busy||!!downloadOwner?.draining;
 async function downloadInner(id:string,signal:AbortSignal,onProgress?:(progress:ClipProgress)=>void,reserved=false,localOnly=false){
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
    try{const settled=await Promise.race([prior.settled.then(()=>true),new Promise<boolean>((resolve,reject)=>{timer=setTimeout(()=>resolve(false),12000);onAbort=()=>reject(new DOMException('Clip cancelled','AbortError'));signal.addEventListener('abort',onAbort,{once:true});if(signal.aborted)onAbort()})]);if(!settled){prior.timedOut=true;resume.clear();throw Error('Previous clip operation has not settled')}}
    finally{clearTimeout(timer);signal.removeEventListener('abort',onAbort)}
    check(c,v);if(signal.aborted)throw new DOMException('Clip cancelled','AbortError');
   }
   let release!:()=>void;const owner={version:v,timedOut:false,draining:false,settled:new Promise<void>(resolve=>{release=resolve})};downloadOwner=owner;
   try{return await downloadOperation(id,signal,onProgress,reserved||claimedBusy,localOnly)}finally{const done=()=>{if(downloadOwner===owner){downloadOwner=undefined;if(!busy){const waiter=idleWaiter;idleWaiter=undefined;waiter?.wake()}notify()}release()};try{const draining=c.engine.whenDigestsSettled?.();if(draining){owner.draining=true;notify();void draining.then(done,done)}else done()}catch{done()}}
  }finally{if(claimedBusy)finishBusy(c,v)}
 }
 async function downloadOperation(id:string,signal:AbortSignal,onProgress?:(progress:ClipProgress)=>void,reserved=false,localOnly=false){const c=ctx;if(!c||busy&&!reserved)throw Error('Another clip operation is in progress');const v=version;purge();const card=cards.get(id);if(!card)throw Error('Clip expired');const assertCurrent=()=>{check(c,v);if(signal.aborted||card.expiresAtMs<=Date.now()||cards.get(id)!==card)throw new DOMException('Clip expired or cancelled','AbortError')};const report=(verifiedBytes:number,source:'peer'|'local',remoteVerifiedBytes=0)=>{assertCurrent();try{onProgress?.({clipId:id,verifiedBytes,totalBytes:card.totalBytes,source,remoteVerifiedBytes})}catch{/* Progress observers cannot affect accepted data. */}};const cached=stored.get(id);if(cached){assertCurrent();report(card.totalBytes,'local');assertCurrent();return cached.items.slice(1).map(x=>x.bytes)}if(disk.has(id)){if(!reserved){busy=true;notify()}try{const bytes=await disk.readClip(id,signal);assertCurrent();report(card.totalBytes,'local');assertCurrent();return bytes}finally{if(!reserved)finishBusy(c,v)}}if(localOnly)throw Error('Local clip copy unavailable');const suppliers=()=>c.peers().filter(p=>availability.get(p)?.has(id));const source=suppliers();if(!source.length)throw new PeerFetchUnavailable('Clip is not currently available from connected peers');const identity=resumeIdentity(card),reservation=card.totalBytes+card.manifest.lengthBytes;if(!resume.matches(identity)){resume.clear();for(const victim of planMemory(reservation))removeMemory(victim);resume.begin(identity,card.expiresAtMs,reservation)}if(!reserved){busy=true;notify()}const added:string[]=[];let committed=false;const ownsResume=resume.guard();const onAbort=()=>{if(ownsResume()&&!isAudioSafetyHold(signal)&&!isClipReconnect(signal)&&!isAutomaticClipTimeout(signal))resume.clear()};signal.addEventListener('abort',onAbort,{once:true});if(signal.aborted)onAbort();const lease=(descriptor:ObjectDescriptor)=>{const owned=resume.object(descriptor,16384);const alive=()=>ctx===c&&version===v&&c.current()&&!signal.aborted&&cards.get(id)===card&&card.expiresAtMs>Date.now()&&owned.alive();return {alive,invalidate:()=>{if(ownsResume())resume.clear()},get:(index:number)=>alive()?owned.get(index):undefined,put:(index:number,bytes:Uint8Array)=>alive()&&owned.put(index,bytes)}};try{
  const manifestBytes=await c.engine.fetch(card.manifest,source,signal,undefined,lease(card.manifest));added.push(card.manifest.infoHash);check(c,v);if(signal.aborted)throw new DOMException('Clip cancelled','AbortError');const manifest=validateClipManifest(JSON.parse(decoder.decode(manifestBytes)),card);
  const parts:{descriptor:ObjectDescriptor;bytes:Uint8Array}[]=[{descriptor:card.manifest,bytes:manifestBytes}];let verifiedBytes=0,reportedBytes=0,remoteVerifiedBytes=0;for(const descriptor of manifest.objects){
   assertCurrent();const completedBytes=verifiedBytes;let open=true,objectReported=0,objectRemote=0;
   const progress=(p:{verifiedBytes:number;totalBytes:number;remoteVerifiedBytes?:number})=>{if(!open)return;try{assertCurrent();const remote=p.remoteVerifiedBytes??p.verifiedBytes;if(p.totalBytes!==descriptor.lengthBytes||!Number.isSafeInteger(p.verifiedBytes)||p.verifiedBytes<=objectReported||p.verifiedBytes>descriptor.lengthBytes||!Number.isSafeInteger(remote)||remote<objectRemote||remote>p.verifiedBytes)return;remoteVerifiedBytes+=remote-objectRemote;objectRemote=remote;objectReported=p.verifiedBytes;const count=completedBytes+objectReported;if(count>reportedBytes&&count<=card.totalBytes){reportedBytes=count;report(count,'peer',remoteVerifiedBytes)}}catch{/* Old, cancelled or expired transfer cannot publish progress. */}};
   let data:Uint8Array;try{data=await c.engine.fetch(descriptor,suppliers(),signal,progress,lease(descriptor))}finally{open=false}
   added.push(descriptor.infoHash);assertCurrent();parts.push({descriptor,bytes:data});verifiedBytes+=data.byteLength;if(verifiedBytes>reportedBytes){reportedBytes=verifiedBytes;report(verifiedBytes,'peer',remoteVerifiedBytes)}
  }
  assertCurrent();if(!parts.every(x=>c.engine.has(x.descriptor.infoHash)))throw Error('Clip could not be retained');
  let saved:string|false=false,authorized=false;
  try {
   if(disk.enabled)saved=await disk.save(card,parts,signal,[...protectedIds()]);
   assertCurrent();authorized=await disk.authorize('');assertCurrent();
   if(saved&&!authorized){await disk.discard(id,saved).catch(()=>{});saved=false;assertCurrent()}
   resume.clear();const memoryVictims=saved?[]:planMemory(card.totalBytes+card.manifest.lengthBytes);
   assertCurrent();const staged=new Set(added);for(const victim of memoryVictims)removeMemory(victim,staged);
   if(!saved){used+=parts.reduce((n,x)=>n+x.bytes.length,0);stored.set(id,{card,items:parts})}
   else{diskOnly.add(id);dropHashes(parts.map(part=>part.descriptor.infoHash))}
   committed=true;
  } catch(error) {
   if(saved&&ctx===c&&version===v)await disk.discard(id,saved).catch(()=>{});
   throw error;
  }
  if(c.canForward()&&(authorized||stored.has(id)))broadcast({type:'clip-have',clipIds:[id]});notify();return parts.slice(1).map(x=>x.bytes);
 }catch(error){if(ownsResume()&&!(isClipResumableError(error)||!signal.aborted&&error instanceof PeerFetchUnavailable))resume.clear();throw error}finally{signal.removeEventListener('abort',onAbort);if(!committed&&ctx===c&&v===version)dropHashes(added);if(!reserved)finishBusy(c,v)}}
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
  if(!entry||!await verifyObjectBytes(entry.bytes,card.manifest))throw Error('Clip manifest integrity failed');
  const manifest=validateClipManifest(JSON.parse(decoder.decode(entry.bytes)),card);
  for(let i=0;i<parts.length;i++){check(c,v);if(signal.aborted||card.expiresAtMs<=Date.now())throw Error('Clip expired or cancelled');if(!await verifyObjectBytes(parts[i],manifest.objects[i]))throw Error('Clip audio integrity failed')}
  check(c,v);if(signal.aborted||card.expiresAtMs<=Date.now())throw Error('Clip expired or cancelled');return {card,parts};}finally{release();if(ownsBusy)finishBusy(c,v)}
 }
 function dropReleased(c:Context,hashes:string[]){if(ctx===c)dropHashes(hashes)}
 function offload(id:string,c:Context){const item=stored.get(id);if(!item)return;stored.delete(id);diskOnly.add(id);used-=item.items.reduce((n,x)=>n+x.bytes.length,0);dropHashes(item.items.map(x=>x.descriptor.infoHash))}
 async function enableStorage(){const c=ctx;if(!c||busy)throw Error('Finish the current clip operation first');const v=version;busy=true;notify();try{const restored=await disk.enable(diskContext(c,v));check(c,v);for(const card of restored){if(evictedDiskCards.has(card.clipId))continue;const old=cards.get(card.clipId);if(!old&&makeCardRoom(card)){cards.set(card.clipId,card);diskOnly.add(card.clipId);emitAdded(card)}}for(const [id,item] of [...stored]){if(await disk.save(item.card,item.items,undefined,[...protectedIds()])){check(c,v);offload(id,c)}}for(const id of c.peers())void announce(id);notify()}finally{finishBusy(c,v)}}
 function closeStorage(){const ids=[...cards.keys()].filter(id=>disk.has(id));if(ctx)dropReleased(ctx,disk.hashes());disk.close();removed(ids)}
 async function deleteStorage(roomId:string,sourceKey:string){resume.clear();closeStorage();await deleteClipStorage(roomId,sourceKey)}
 async function clearStorage(){resume.clear();await disk.clear();notify()}
 function debugSnapshot(){
  // Pure diagnostic view: do not call purge(), load(), verify(), or change peer/cache state.
  const t=stamp(),livePeers=new Set(ctx?.peers()||[]),all=[...cards.values()];
  return {busy,storedBytes:used,totalCards:all.length,truncated:all.length>64,cards:all.slice(-64).map(card=>{
   const cached=stored.get(card.clipId),diskEntry=disk.debugDescribe(card.clipId);
   const freshClaims=[...availability].filter(([peer,claims])=>{const at=claims.get(card.clipId);return livePeers.has(peer)&&!!at&&elapsed(at,t)<CLIP_AVAILABILITY_TTL_MS}).length;
   return {clipId:card.clipId,issuedAtMs:card.issuedAtMs,expiresAtMs:card.expiresAtMs,validNow:card.expiresAtMs>t.wall,totalBytes:card.totalBytes,objectCount:card.objectCount,manifest:{infoHash:card.manifest.infoHash,sha256:card.manifest.sha256},freshAvailabilityClaims:freshClaims,memory:cached?{complete:cached.items.length===card.objectCount+1,descriptors:cached.items.slice(0,97).map(x=>({kind:x.descriptor.kind,infoHash:x.descriptor.infoHash,sha256:x.descriptor.sha256})),truncated:cached.items.length>97}:null,disk:diskEntry??null};
  })};
 }
 return {canResume(id:string){const card=cards.get(id);return !!card&&resume.matches(resumeIdentity(card))},discardResume(id?:string){const card=id?cards.get(id):undefined;if(!id||card&&resume.matches(resumeIdentity(card)))resume.clear()},retainResumeFor(id:string){const card=cards.get(id);if(!card||!resume.matches(resumeIdentity(card)))resume.clear()},debugSnapshot,attach,restore,publish,receive,canSend,tick,download,audioInput,enableStorage,deleteStorage,clearStorage,closeStorage,storageEnabled:()=>disk.enabled,authorizeObject:async(hash:string)=>await disk.authorize(hash)||[...stored.values()].some(item=>item.items.some(part=>part.descriptor.infoHash===hash)),loadObject:(hash:string)=>disk.load(hash),get diskBytes(){return disk.bytes},ready(id:string){send(id,{type:'clip-hello'})},forgetPeer(id:string){lastSync.delete(id);if(availability.delete(id))notify()},available(id:string){purge();if(!ctx||!cards.has(id))return 0;return ctx.peers().filter(peer=>availability.get(peer)?.has(id)).length},list(){purge();return [...cards.values()]},has(id:string){purge();return cards.has(id)&&hasLocal(id)},get used(){purge();return used},get busy(){return roomBusy()},ownsObject(hash:string){return [...stored.values()].some(item=>item.items.some(part=>part.descriptor.infoHash===hash))||disk.hasHash(hash)},canServeHash(hash:string){purge();return [...stored.values()].some(item=>item.items.some(part=>part.descriptor.infoHash===hash))||disk.hasHash(hash)},clear(){cancelIdleWaiter();resume.clear();resumeRoom='';version++;ctx=undefined;disk.close();diskOnly.clear();evictedDiskCards.clear();cards.clear();stored.clear();availability.clear();pins.clear();lastSync.clear();lastRefresh=undefined;used=0;busy=false},detach(){cancelIdleWaiter();version++;ctx=undefined;availability.clear();lastSync.clear();lastRefresh=undefined;busy=false}};
}

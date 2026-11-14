import {createClipRoom} from './clip-room';
import {createClipCaptionRoom} from './clip-caption-room';
import {createExportPermissionRoom,type ExportBinding} from './export-permission-room';
import type {CommentaryResult} from './commentary-contract';
import type {ClipAudioProof} from './clip-caption-contract';
import {createClipStillRoom} from './clip-still-room';
import {createClipAudioAssets} from './clip-audio-assets';
import {stillId,stillParentId} from './clip-still-contract';
import {validateClipCard,type ClipCard} from './clip-contract';
import type {MediaInput,PeerEngine} from './contracts';

type Source = {member:string;sourceKey:string;generation:number};
type Context = Source & {room:ReturnType<typeof createClipRoom>;stills:ReturnType<typeof createClipStillRoom>;audio:ReturnType<typeof createClipAudioAssets>;captions:ReturnType<typeof createClipCaptionRoom>;exports:ReturnType<typeof createExportPermissionRoom>;privateKey?:CryptoKey;local:boolean;publishing?:Source};
type Admission = Source & {peerId:string;clipId:string;signature:string;expiresAtMs:number};
type Options = {
 roomId:string; expiresAtMs:number; engine:PeerEngine; current:()=>boolean;
 peers:()=>string[]; send:(peer:string,raw:string)=>boolean; canForward:()=>boolean;
 // This callback must consult the current authenticated coordinator registry and
 // actual peer/session generation. It is never inferred from an envelope.
 mayPublish:(source:Source,peer:string,local:boolean)=>boolean;
 resolveExport?:(binding:ExportBinding)=>boolean; exportConsent?:(source:Source)=>boolean; publisherPeer?:(source:Source)=>string|undefined; keepObject?:(hash:string)=>boolean; otherAssets?:()=>{count:number;bytes:number}; changed:()=>void; added:(card:ClipCard,source:Source)=>void;
};
const validSource=(s:Source)=>/^[a-f0-9]{64}$/.test(s.member)&&/^[A-Za-z0-9_-]{43}$/.test(s.sourceKey)&&Number.isSafeInteger(s.generation)&&s.generation>0;
const key=(s:Source)=>JSON.stringify([s.member,s.sourceKey]);
const sameGrant=(a:Source,b:Source)=>key(a)===key(b)&&a.generation===b.generation;
const types=new Set(['clip-card','clip-have','clip-withdraw','clip-hello']);
const assetTypes=new Set(['clip-still-card','clip-still-hello','clip-still-want','clip-still-have','clip-still-v2-card','clip-still-v2-hello','clip-still-v2-want','clip-still-v2-have','clip-audio-asset-card','clip-audio-asset-hello','clip-audio-asset-have','clip-audio-asset-withdraw']);
const exportTypes=new Set(['export-permission-request','export-permission-grant','export-permission-revoke']);
const captionTypes=new Set(['ai-clip-caption','clip-caption-hello','clip-caption-want']);
const isAssetCard=(type:string)=>type==='clip-still-card'||type==='clip-still-v2-card'||type==='clip-audio-asset-card';

/** Additional publisher contexts. Legacy owner clips remain in the existing room.
 * Admission is page-local metadata evidence, not proof of complete media or a
 * portable pre-revocation attestation. No disk restore is enabled here. */
export function createSourceClipHub(initial:Options){
 let options=initial;
 const contexts=new Map<string,Context>(),admissions=new Map<string,Admission>();
 let closed=false,captionReservations=0;const assetReservations=new Map<symbol,number>();
 // Shared across source contexts and existing owner assets, not a per-source budget.
 const assetRoom=()=>{const other=options.otherAssets?.()??{count:0,bytes:0};const images=[...contexts.values()].flatMap(c=>c.stills.list()),audio=[...contexts.values()].flatMap(c=>c.audio.list());return {count:other.count+images.length+audio.length+assetReservations.size,bytes:other.bytes+images.reduce((n,x)=>n+x.imageDescriptor.lengthBytes,0)+audio.reduce((n,x)=>n+x.audioDescriptor.lengthBytes,0)+[...assetReservations.values()].reduce((n,x)=>n+x,0)}};
 const reserveAsset=(bytes:number)=>{const usage=assetRoom();if(usage.count>=64||usage.bytes+bytes>32*1024*1024)throw Error('Shared enrichment budget full');const token=Symbol();assetReservations.set(token,bytes);return ()=>assetReservations.delete(token)};
 const current=()=>!closed&&options.current()&&Date.now()<options.expiresAtMs;
 const sourceOf=(c:Context):Source=>({member:c.member,sourceKey:c.sourceKey,generation:c.generation});
 const find=(id:string)=>[...contexts.values()].find(c=>c.room.list().some(card=>card.clipId===id));
 const liveAdmissions=()=>{for(const [id,a] of admissions)if(a.expiresAtMs<=Date.now()||!find(id))admissions.delete(id)};
 function attachExports(c:Context){
  const source=sourceOf(c);
  const matching=(b:ExportBinding)=>{const a=admissions.get(stillParentId(b.postId));return b.sourceKey===source.sourceKey&&!!a&&sameGrant(a,source)&&!!options.resolveExport?.(b)};
  c.exports.attach({roomId:options.roomId,sourceKey:source.sourceKey,privateKey:c.privateKey,current,peers:options.peers,
   send:(peer,raw)=>{let payload:any;try{payload=JSON.parse(raw)}catch{return false}if(!current()||!sameGrant(c,source)||!exportTypes.has(payload?.type))return false;return options.send(peer,JSON.stringify({type:'source-export/1',source,payload}))},
   authority:(peer,key)=>key===source.sourceKey&&sameGrant(c,source)&&options.mayPublish(source,peer,false),
   resolvePublished:matching,consent:()=>c.local&&sameGrant(c,source)&&options.mayPublish(source,'',true)&&!!options.exportConsent?.(source),changed:options.changed});
 }
 function attach(c:Context){
  attachExports(c);
  const assetSend=(peer:string,raw:string)=>{if(!current())return false;let payload:any;try{payload=JSON.parse(raw)}catch{return false}if(!assetTypes.has(payload?.type))return false;
   // An asset descriptor may only be emitted by its authorized creator, or by
   // a peer which already admitted that exact signed descriptor locally.
   if(isAssetCard(payload.type)){const accepted=payload.type==='clip-audio-asset-card'?c.audio.get(payload.clipId):c.stills.list().find(x=>stillId(x)===(payload.type==='clip-still-v2-card'?stillId(payload):payload.clipId));if(!accepted||JSON.stringify(accepted)!==JSON.stringify(payload))return false;}
   return options.send(peer,JSON.stringify({type:'source-asset/1',source:sourceOf(c),payload}));};
  const common={roomId:options.roomId,sourceKey:c.sourceKey,engine:options.engine,privateKey:c.privateKey,current,peers:options.peers,send:assetSend,canForward:()=>c.local||options.canForward(),changed:options.changed,card:(id:string)=>c.room.list().find(x=>x.clipId===id)};
  const keepOther=(hash:string)=>!!options.keepObject?.(hash)||[...contexts.values()].some(x=>x.room.ownsObject(hash)||x.audio.ownsObject(hash)||x!==c&&x.stills.ownsObject(hash));
  c.captions.attach({roomId:options.roomId,sourceKey:c.sourceKey,privateKey:c.privateKey,current,peers:options.peers,changed:options.changed,card:common.card,send:(peer,raw)=>{if(!current())return false;let payload:any;try{payload=JSON.parse(raw)}catch{return false}if(!captionTypes.has(payload?.type))return false;if(payload.type==='ai-clip-caption'){const accepted=c.captions.list().find(e=>e.clipId===payload.clipId),admitted=admissions.get(payload.clipId);if(!accepted||JSON.stringify(accepted)!==JSON.stringify(payload)||!admitted)return false;if(c.local&&(!sameGrant(admitted,sourceOf(c))||!options.mayPublish(sourceOf(c),peer,true)))return false}return options.send(peer,JSON.stringify({type:'source-caption/1',source:sourceOf(c),payload}))}});
  c.stills.attach({...common,keepObject:keepOther});c.audio.attach({...common,keepObject:(hash:string)=>!!options.keepObject?.(hash)||[...contexts.values()].some(x=>x.room.ownsObject(hash)||x.stills.ownsObject(hash)||x.audio.ownsObject(hash))});
  c.room.attach({roomId:options.roomId,sourceKey:c.sourceKey,engine:options.engine,privateKey:c.privateKey,
   current,peers:options.peers,canForward:()=>c.local||options.canForward(),changed:options.changed,maxExpiresAtMs:options.expiresAtMs,
   keepObject:hash=>!!options.keepObject?.(hash)||[...contexts.values()].some(other=>other.stills.ownsObject(hash)||other.audio.ownsObject(hash)||other!==c&&other.room.ownsObject(hash)),
   send:(peer,raw)=>{if(!current())return false;let payload:any;try{payload=JSON.parse(raw)}catch{return false}
    if(!types.has(payload?.type))return false;
    // A new descriptor can only be sent by its currently authorized publisher.
    if(payload.type==='clip-card'){const admitted=admissions.get(payload.clipId);if(!c.local||!admitted||!sameGrant(admitted,sourceOf(c))||!options.mayPublish(sourceOf(c),peer,true))return false;}
    return options.send(peer,JSON.stringify({type:'source-clip/1',source:sourceOf(c),payload}));}});
 }
 function register(source:Source,privateKey?:CryptoKey){
  if(!current()||!validSource(source))throw Error('Invalid source context');
  const id=key(source),existing=contexts.get(id);
  if(existing){if(privateKey&&existing.privateKey!==privateKey)throw Error('Source identity conflict');if(source.generation<existing.generation)throw Error('Stale source generation');if(source.generation!==existing.generation){existing.generation=source.generation;attachExports(existing)}return}
  // Bound distinct member/key contexts, not grant renewals. Old accepted clips
  // remain in the same context but retain their original admission generation.
  if(contexts.size>=2||[...contexts.values()].some(c=>c.sourceKey===source.sourceKey&&c.member!==source.member||c.member===source.member&&c.sourceKey!==source.sourceKey))throw Error('Publisher context limit reached');
  const local=!!privateKey;
  const room=createClipRoom(card=>{const c=contexts.get(id);if(!c)return;liveAdmissions();if(c.publishing&&sameGrant(c.publishing,sourceOf(c))&&options.mayPublish(c.publishing,'',true))admissions.set(card.clipId,{...c.publishing,peerId:'self',clipId:card.clipId,signature:card.signature,expiresAtMs:card.expiresAtMs});const admitted=admissions.get(card.clipId);if(admitted)options.added(card,admitted)});
  const stills=createClipStillRoom(()=>options.changed()),audio=createClipAudioAssets(()=>options.changed()),captions=createClipCaptionRoom(()=>options.changed()),exports=createExportPermissionRoom();
  const context:Context={...source,room,stills,audio,captions,exports,privateKey,local};contexts.set(id,context);
  attach(context);
 }
 function receive(peer:string,raw:string){
  let m:any;try{m=JSON.parse(raw)}catch{return false}if(m?.type!=='source-clip/1'&&m?.type!=='source-asset/1'&&m?.type!=='source-caption/1'&&m?.type!=='source-export/1')return false;
  if(!current()||!options.peers().includes(peer)||Object.keys(m).sort().join(',')!=='payload,source,type'||!m.source||Object.keys(m.source).sort().join(',')!=='generation,member,sourceKey'||!validSource(m.source))return true;
  const c=contexts.get(key(m.source));if(!c||!sameGrant(c,m.source)||!m.payload)return true;
  if(m.type==='source-export/1'){if(exportTypes.has(m.payload.type))c.exports.receive(peer,JSON.stringify(m.payload));return true}
  if(m.type==='source-caption/1'){
   if(!captionTypes.has(m.payload.type))return true;
   if(m.payload.type==='ai-clip-caption'){
    const parent=admissions.get(m.payload.clipId),previous=c.captions.list().find(e=>e.clipId===m.payload.clipId);
    if(!parent||(!previous&&(!sameGrant(parent,m.source)||!options.mayPublish(m.source,peer,false)||[...contexts.values()].reduce((n,x)=>n+x.captions.list().length,0)+captionReservations>=64)))return true;
    if(previous&&JSON.stringify(previous)!==JSON.stringify(m.payload))return true;
   }
   c.captions.receive(peer,JSON.stringify(m.payload));return true;
  }
  if(m.type==='source-asset/1'){
   if(!assetTypes.has(m.payload.type))return true;
   if(isAssetCard(m.payload.type)){
    const parent=admissions.get(m.payload.clipId);if(!parent)return true;
    const previous=m.payload.type==='clip-audio-asset-card'?c.audio.get(m.payload.clipId):c.stills.list().find(x=>stillId(x)===(m.payload.type==='clip-still-v2-card'?stillId(m.payload):m.payload.clipId));
    if(!previous&&(!sameGrant(parent,m.source)||!options.mayPublish(m.source,peer,false)||assetRoom().count>=64))return true;
    if(!previous){const length=m.payload.type==='clip-audio-asset-card'?m.payload.audioDescriptor?.lengthBytes:m.payload.imageDescriptor?.lengthBytes;if(!Number.isSafeInteger(length)||length<1||assetRoom().bytes+length>32*1024*1024)return true;}
    if(previous&&JSON.stringify(previous)!==JSON.stringify(m.payload))return true;
   }
   (m.payload.type.startsWith('clip-audio-')?c.audio:c.stills).receive(peer,JSON.stringify(m.payload));return true;
  }
  if(!types.has(m.payload.type))return true;
  if(m.payload.type==='clip-card'){
   if(!options.mayPublish(m.source,peer,false))return true;
   try{
    const card=validateClipCard(m.payload,options.roomId,c.sourceKey);
    if(card.expiresAtMs>options.expiresAtMs)return true;
    const old=admissions.get(card.clipId);if(old&&(old.signature!==card.signature||!sameGrant(old,m.source)))return true;
    // Cross-source collision must not change attribution or object routing.
    const owner=find(card.clipId);if(owner&&owner!==c)return true;
    if(!old)admissions.set(card.clipId,{...m.source,peerId:peer,clipId:card.clipId,signature:card.signature,expiresAtMs:card.expiresAtMs});
    c.room.receive(peer,JSON.stringify(card));
    if(!c.room.list().some(x=>x.clipId===card.clipId&&x.signature===card.signature)){if(!old)admissions.delete(card.clipId)}else c.captions.request(peer,card.clipId);
   }catch{}return true;
  }
  c.room.receive(peer,JSON.stringify(m.payload));return true;
 }
 return {
  register,receive,
  detach(){for(const c of contexts.values()){c.room.detach();c.stills.detach();c.audio.detach();c.captions.detach();c.exports.detach()}},
  async rebind(next:Options){if(next.roomId!==options.roomId||next.expiresAtMs!==options.expiresAtMs||closed)throw Error('Source room changed');options=next;for(const c of contexts.values())attach(c);for(const c of contexts.values())await c.room.restore()},
  canSend(peer:string,raw:string){try{const m=JSON.parse(raw),c=contexts.get(key(m.source));if(m.type==='source-export/1')return !!c&&sameGrant(c,m.source)&&exportTypes.has(m.payload?.type)&&c.exports.canSend(peer,JSON.stringify(m.payload));if(m.type==='source-caption/1')return !!c&&sameGrant(c,m.source)&&captionTypes.has(m.payload?.type)&&(m.payload.type!=='ai-clip-caption'||!c.local||!!admissions.get(m.payload.clipId)&&sameGrant(admissions.get(m.payload.clipId)!,m.source)&&options.mayPublish(m.source,peer,true))&&c.captions.canSend(peer,JSON.stringify(m.payload));if(m.type==='source-asset/1')return !!c&&sameGrant(c,m.source)&&assetTypes.has(m.payload?.type)&&(m.payload.type.startsWith('clip-audio-')?c.audio:c.stills).canSend(peer,JSON.stringify(m.payload));return !!c&&sameGrant(c,m.source)&&m.type==='source-clip/1'&&types.has(m.payload?.type)&&(m.payload.type!=='clip-card'||c.local&&!!admissions.get(m.payload.clipId)&&sameGrant(admissions.get(m.payload.clipId)!,m.source)&&options.mayPublish(m.source,peer,true))&&c.room.canSend(peer,JSON.stringify(m.payload))}catch{return false}},
  ready(peer:string){for(const c of contexts.values()){c.room.ready(peer);c.stills.ready(peer);c.audio.ready(peer);c.captions.ready(peer)}},
  tick(){for(const c of contexts.values()){c.room.tick();c.stills.tick();c.audio.tick();c.captions.tick()}},
  forgetPeer(peer:string){for(const c of contexts.values()){c.room.forgetPeer(peer);c.stills.forgetPeer(peer);c.audio.forgetPeer(peer);c.captions.forgetPeer(peer)}},
  list(){return [...contexts.values()].flatMap(c=>c.room.list())},
  sourceFor(id:string){liveAdmissions();const a=admissions.get(id);return a?{member:a.member,sourceKey:a.sourceKey,generation:a.generation}:undefined},
  admission(id:string){liveAdmissions();const a=admissions.get(id);return a?{...a,verifiedComplete:find(id)?.room.has(id)===true}:undefined},
  has(id:string){return find(id)?.room.has(id)??false},available(id:string){return find(id)?.room.available(id)??0},
  canStageAsset(id:string){return find(id)?.room.canStageAsset(id)??false},canResume(id:string){return find(id)?.room.canResume(id)??false},canResumeAsset(id:string){return find(id)?.room.canResumeAsset(id)??false},discardResume(id?:string){if(id)find(id)?.room.discardResume(id);else for(const c of contexts.values())c.room.discardResume()},retainResumeFor(id:string){find(id)?.room.retainResumeFor(id)},
  representation(id:string){return find(id)?.room.representation(id,false)},representationCurrent(id:string,card:ClipCard){return find(id)?.room.representationCurrent(id,card)??false},
  hasPlayable(id:string){return find(id)?.room.hasPlayable(id)??false},availablePlayable(id:string){return find(id)?.room.availablePlayable(id)??0},
  async download(id:string,signal:AbortSignal,onProgress?:Parameters<ReturnType<typeof createClipRoom>['download']>[2],localOnly=false){const c=find(id);if(!c)throw Error('Source clip unavailable');return c.room.download(id,signal,onProgress,localOnly)},
  async publish(source:Source,caption:string,objects:MediaInput[],duration:number,signal:AbortSignal){const c=contexts.get(key(source));if(!c?.local||c.publishing||!sameGrant(c,source)||!options.mayPublish(source,'',true))throw Error('Publisher authorization unavailable');const valid=()=>current()&&sameGrant(c,source)&&options.mayPublish(source,'',true);c.publishing=source;try{return await c.room.publish(caption,objects,duration,signal,valid)}finally{if(c.publishing===source)c.publishing=undefined}},
  exportCan(binding:ExportBinding){const c=find(stillParentId(binding.postId)),a=admissions.get(stillParentId(binding.postId));return !!c&&!!a&&sameGrant(a,sourceOf(c))&&binding.sourceKey===c.sourceKey&&!!options.resolveExport?.(binding)&&c.exports.canExport(binding)},
  exportRequest(binding:ExportBinding){const c=find(stillParentId(binding.postId)),a=admissions.get(stillParentId(binding.postId));if(!c||!a||!sameGrant(a,sourceOf(c))||binding.sourceKey!==c.sourceKey||!options.resolveExport?.(binding))return false;if(c.local)return c.exports.issueLocal(binding);const peer=options.publisherPeer?.(sourceOf(c));return !!peer&&c.exports.request(peer,binding)},
  async revokeLocalExports(){return (await Promise.all([...contexts.values()].filter(c=>c.local).map(c=>c.exports.revokeAll()))).every(Boolean)},
  captions(){return [...contexts.values()].flatMap(c=>c.captions.list())},
  async publishCaption(source:Source,card:ClipCard,result:CommentaryResult,proofs:ClipAudioProof[],valid:()=>boolean){const c=contexts.get(key(source));const currentGrant=()=>current()&&!!c&&c.local&&sameGrant(c,source)&&options.mayPublish(source,'',true)&&valid();if(!c||!currentGrant()||!admissions.get(card.clipId)||!sameGrant(admissions.get(card.clipId)!,source))throw Error('Publisher authorization unavailable');if([...contexts.values()].reduce((n,x)=>n+x.captions.list().length,0)+captionReservations>=64)throw Error('Shared caption budget full');captionReservations++;try{return await c.captions.publish(card,result,proofs,currentGrant)}finally{captionReservations--}},
  audioInput(id:string,signal:AbortSignal){const c=find(id);if(!c)throw Error('Source clip unavailable');return c.room.audioInput(id,signal)},
  async publishStill(source:Source,card:ClipCard,input:Parameters<ReturnType<typeof createClipStillRoom>['publish']>[1],signal:AbortSignal,valid:()=>boolean,isExtra=false){const c=contexts.get(key(source));const currentGrant=()=>current()&&!!c&&c.local&&sameGrant(c,source)&&options.mayPublish(source,'',true)&&valid();if(!c||!currentGrant()||admissions.get(card.clipId)?.generation!==source.generation)throw Error('Publisher authorization unavailable');const release=reserveAsset(input.bytes.length);try{return await c.stills.publish(card,input,signal,currentGrant,isExtra)}finally{release()}},
  async publishAudio(source:Source,card:ClipCard,input:Parameters<ReturnType<typeof createClipAudioAssets>['publish']>[1],signal:AbortSignal,valid:()=>boolean){const c=contexts.get(key(source));const currentGrant=()=>current()&&!!c&&c.local&&sameGrant(c,source)&&options.mayPublish(source,'',true)&&valid();if(!c||!currentGrant()||admissions.get(card.clipId)?.generation!==source.generation)throw Error('Publisher authorization unavailable');const release=reserveAsset(input.bytes.length);try{return await c.audio.publish(card,input,signal,currentGrant)}finally{release()}},
  images(){return [...contexts.values()].flatMap(c=>c.stills.list())},imageHas(id:string){return find(stillParentId(id))?.stills.has(id)??false},imageAvailable(id:string){return find(stillParentId(id))?.stills.available(id)??0},imageDownload(id:string,signal:AbortSignal,localOnly=false){const c=find(stillParentId(id));if(!c)throw Error('Source picture unavailable');return c.stills.download(id,signal,localOnly)},
  audios(){return [...contexts.values()].flatMap(c=>c.audio.list())},audioHas(id:string){return find(id)?.audio.has(id)??false},audioAvailable(id:string){return find(id)?.audio.available(id)??0},audioDownload(id:string,signal:AbortSignal,localOnly=false){const c=find(id);if(!c)throw Error('Source audio unavailable');return c.audio.download(id,signal,localOnly)},
  canServeHash(hash:string){return current()&&[...contexts.values()].some(c=>(c.local||options.canForward())&&(c.room.canServeHash(hash)||c.stills.canServeHash(hash)||c.audio.canServeHash(hash)))},
  async authorizeObject(hash:string){if(!current())return false;for(const c of contexts.values())if(c.local||options.canForward()){if(c.room.canServeHash(hash)&&await c.room.authorizeObject(hash))return true;if(c.stills.canServeHash(hash)&&await c.stills.authorizeObject(hash))return true;if(c.audio.canServeHash(hash)&&await c.audio.authorizeObject(hash))return true};return false},
  async loadObject(hash:string){if(!current())return undefined;for(const c of contexts.values())if(c.local||options.canForward()){for(const room of [c.room,c.stills])if(room.canServeHash(hash)){const result=await room.loadObject(hash);if(result)return result}}return undefined},
  hasLocalPublisher(){return [...contexts.values()].some(c=>c.local)},
  ownsObject(hash:string){return [...contexts.values()].some(c=>c.room.ownsObject(hash)||c.stills.ownsObject(hash)||c.audio.ownsObject(hash))},
  get used(){return [...contexts.values()].reduce((n,c)=>n+c.room.used,0)},get busy(){return [...contexts.values()].some(c=>c.room.busy)},
  clear(){closed=true;for(const c of contexts.values()){c.stills.clear();c.audio.clear();c.captions.clear();c.exports.detach();c.room.clear()}contexts.clear();admissions.clear()}
 };
}

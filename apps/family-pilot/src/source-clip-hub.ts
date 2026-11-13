import {createClipRoom} from './clip-room';
import {validateClipCard,type ClipCard} from './clip-contract';
import type {MediaInput,PeerEngine} from './contracts';

type Source = {member:string;sourceKey:string;generation:number};
type Context = Source & {room:ReturnType<typeof createClipRoom>;privateKey?:CryptoKey;local:boolean;publishing?:Source};
type Admission = Source & {peerId:string;clipId:string;signature:string;expiresAtMs:number};
type Options = {
 roomId:string; expiresAtMs:number; engine:PeerEngine; current:()=>boolean;
 peers:()=>string[]; send:(peer:string,raw:string)=>boolean; canForward:()=>boolean;
 // This callback must consult the current authenticated coordinator registry and
 // actual peer/session generation. It is never inferred from an envelope.
 mayPublish:(source:Source,peer:string,local:boolean)=>boolean;
 keepObject?:(hash:string)=>boolean; changed:()=>void; added:(card:ClipCard,source:Source)=>void;
};
const validSource=(s:Source)=>/^[a-f0-9]{64}$/.test(s.member)&&/^[A-Za-z0-9_-]{43}$/.test(s.sourceKey)&&Number.isSafeInteger(s.generation)&&s.generation>0;
const key=(s:Source)=>JSON.stringify([s.member,s.sourceKey]);
const sameGrant=(a:Source,b:Source)=>key(a)===key(b)&&a.generation===b.generation;
const types=new Set(['clip-card','clip-have','clip-withdraw','clip-hello']);

/** Additional publisher contexts. Legacy owner clips remain in the existing room.
 * Admission is page-local metadata evidence, not proof of complete media or a
 * portable pre-revocation attestation. No disk restore is enabled here. */
export function createSourceClipHub(initial:Options){
 let options=initial;
 const contexts=new Map<string,Context>(),admissions=new Map<string,Admission>();
 let closed=false;
 const current=()=>!closed&&options.current()&&Date.now()<options.expiresAtMs;
 const sourceOf=(c:Context):Source=>({member:c.member,sourceKey:c.sourceKey,generation:c.generation});
 const find=(id:string)=>[...contexts.values()].find(c=>c.room.list().some(card=>card.clipId===id));
 const liveAdmissions=()=>{for(const [id,a] of admissions)if(a.expiresAtMs<=Date.now()||!find(id))admissions.delete(id)};
 function attach(c:Context){
  c.room.attach({roomId:options.roomId,sourceKey:c.sourceKey,engine:options.engine,privateKey:c.privateKey,
   current,peers:options.peers,canForward:()=>c.local||options.canForward(),changed:options.changed,maxExpiresAtMs:options.expiresAtMs,
   keepObject:hash=>!!options.keepObject?.(hash)||[...contexts.values()].some(other=>other!==c&&other.room.ownsObject(hash)),
   send:(peer,raw)=>{if(!current())return false;let payload:any;try{payload=JSON.parse(raw)}catch{return false}
    if(!types.has(payload?.type))return false;
    // A new descriptor can only be sent by its currently authorized publisher.
    if(payload.type==='clip-card'){const admitted=admissions.get(payload.clipId);if(!c.local||!admitted||!sameGrant(admitted,sourceOf(c))||!options.mayPublish(sourceOf(c),peer,true))return false;}
    return options.send(peer,JSON.stringify({type:'source-clip/1',source:sourceOf(c),payload}));}});
 }
 function register(source:Source,privateKey?:CryptoKey){
  if(!current()||!validSource(source))throw Error('Invalid source context');
  const id=key(source),existing=contexts.get(id);
  if(existing){if(privateKey&&existing.privateKey!==privateKey)throw Error('Source identity conflict');if(source.generation<existing.generation)throw Error('Stale source generation');existing.generation=source.generation;return}
  // Bound distinct member/key contexts, not grant renewals. Old accepted clips
  // remain in the same context but retain their original admission generation.
  if(contexts.size>=2||[...contexts.values()].some(c=>c.sourceKey===source.sourceKey&&c.member!==source.member||c.member===source.member&&c.sourceKey!==source.sourceKey))throw Error('Publisher context limit reached');
  const local=!!privateKey;
  const room=createClipRoom(card=>{const c=contexts.get(id);if(!c)return;liveAdmissions();if(c.publishing&&sameGrant(c.publishing,sourceOf(c))&&options.mayPublish(c.publishing,'',true))admissions.set(card.clipId,{...c.publishing,peerId:'self',clipId:card.clipId,signature:card.signature,expiresAtMs:card.expiresAtMs});const admitted=admissions.get(card.clipId);if(admitted)options.added(card,admitted)});
  const context:Context={...source,room,privateKey,local};contexts.set(id,context);
  attach(context);
 }
 function receive(peer:string,raw:string){
  let m:any;try{m=JSON.parse(raw)}catch{return false}if(m?.type!=='source-clip/1')return false;
  if(!current()||!options.peers().includes(peer)||Object.keys(m).sort().join(',')!=='payload,source,type'||!m.source||Object.keys(m.source).sort().join(',')!=='generation,member,sourceKey'||!validSource(m.source))return true;
  const c=contexts.get(key(m.source));if(!c||!sameGrant(c,m.source)||!m.payload||!types.has(m.payload.type))return true;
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
    if(!c.room.list().some(x=>x.clipId===card.clipId&&x.signature===card.signature)&&!old)admissions.delete(card.clipId);
   }catch{}return true;
  }
  c.room.receive(peer,JSON.stringify(m.payload));return true;
 }
 return {
  register,receive,
  detach(){for(const c of contexts.values())c.room.detach()},
  async rebind(next:Options){if(next.roomId!==options.roomId||next.expiresAtMs!==options.expiresAtMs||closed)throw Error('Source room changed');options=next;for(const c of contexts.values())attach(c);for(const c of contexts.values())await c.room.restore()},
  canSend(peer:string,raw:string){try{const m=JSON.parse(raw),c=contexts.get(key(m.source));return !!c&&sameGrant(c,m.source)&&m.type==='source-clip/1'&&types.has(m.payload?.type)&&(m.payload.type!=='clip-card'||c.local&&!!admissions.get(m.payload.clipId)&&sameGrant(admissions.get(m.payload.clipId)!,m.source)&&options.mayPublish(m.source,peer,true))&&c.room.canSend(peer,JSON.stringify(m.payload))}catch{return false}},
  ready(peer:string){for(const c of contexts.values())c.room.ready(peer)},
  tick(){for(const c of contexts.values())c.room.tick()},
  forgetPeer(peer:string){for(const c of contexts.values())c.room.forgetPeer(peer)},
  list(){return [...contexts.values()].flatMap(c=>c.room.list())},
  sourceFor(id:string){liveAdmissions();const a=admissions.get(id);return a?{member:a.member,sourceKey:a.sourceKey,generation:a.generation}:undefined},
  admission(id:string){liveAdmissions();const a=admissions.get(id);return a?{...a,verifiedComplete:find(id)?.room.has(id)===true}:undefined},
  has(id:string){return find(id)?.room.has(id)??false},available(id:string){return find(id)?.room.available(id)??0},
  canStageAsset(id:string){return find(id)?.room.canStageAsset(id)??false},canResume(id:string){return find(id)?.room.canResume(id)??false},canResumeAsset(id:string){return find(id)?.room.canResumeAsset(id)??false},discardResume(id?:string){if(id)find(id)?.room.discardResume(id);else for(const c of contexts.values())c.room.discardResume()},retainResumeFor(id:string){find(id)?.room.retainResumeFor(id)},
  representation(id:string){return find(id)?.room.representation(id,false)},representationCurrent(id:string,card:ClipCard){return find(id)?.room.representationCurrent(id,card)??false},
  hasPlayable(id:string){return find(id)?.room.hasPlayable(id)??false},availablePlayable(id:string){return find(id)?.room.availablePlayable(id)??0},
  async download(id:string,signal:AbortSignal,onProgress?:Parameters<ReturnType<typeof createClipRoom>['download']>[2],localOnly=false){const c=find(id);if(!c)throw Error('Source clip unavailable');return c.room.download(id,signal,onProgress,localOnly)},
  async publish(source:Source,caption:string,objects:MediaInput[],duration:number,signal:AbortSignal){const c=contexts.get(key(source));if(!c?.local||c.publishing||!sameGrant(c,source)||!options.mayPublish(source,'',true))throw Error('Publisher authorization unavailable');const valid=()=>current()&&sameGrant(c,source)&&options.mayPublish(source,'',true);c.publishing=source;try{return await c.room.publish(caption,objects,duration,signal,valid)}finally{if(c.publishing===source)c.publishing=undefined}},
  canServeHash(hash:string){return current()&&[...contexts.values()].some(c=>(c.local||options.canForward())&&c.room.canServeHash(hash))},
  async authorizeObject(hash:string){if(!current())return false;for(const c of contexts.values())if((c.local||options.canForward())&&c.room.canServeHash(hash)&&await c.room.authorizeObject(hash))return true;return false},
  async loadObject(hash:string){if(!current())return undefined;for(const c of contexts.values())if((c.local||options.canForward())&&c.room.canServeHash(hash)){const result=await c.room.loadObject(hash);if(result)return result}return undefined},
  hasLocalPublisher(){return [...contexts.values()].some(c=>c.local)},
  ownsObject(hash:string){return [...contexts.values()].some(c=>c.room.ownsObject(hash))},
  get used(){return [...contexts.values()].reduce((n,c)=>n+c.room.used,0)},get busy(){return [...contexts.values()].some(c=>c.room.busy)},
  clear(){closed=true;for(const c of contexts.values())c.room.clear();contexts.clear();admissions.clear()}
 };
}

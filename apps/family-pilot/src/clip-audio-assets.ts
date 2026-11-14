import canonicalize from 'canonicalize';
import {validateClipCard,type ClipCard} from './clip-contract';
import {CLIP_AUDIO_ASSET_MAX_BYTES,CLIP_AUDIO_ASSET_MIME,CLIP_AUDIO_ASSET_CONFIG,signClipAudioAssetCard,validateClipAudioAssetCard,type ClipAudioAssetCard} from './clip-audio-asset-contract';
import {CLIP_ROOM_CARD_LIMIT,CLIP_INVENTORY_CHUNK,CLIP_AVAILABILITY_TTL_MS,CLIP_INVENTORY_REFRESH_MS} from './clip-policy';
import {inspectClipAudioAsset} from './clip-audio-asset-source';
import {verifyObjectBytes} from './object-integrity';
import type {PeerEngine,ObjectDescriptor} from './contracts';

type Context={roomId:string;sourceKey:string;engine:PeerEngine;privateKey?:CryptoKey;current:()=>boolean;
  peers:()=>string[];send:(peer:string,raw:string)=>boolean;canForward:()=>boolean;changed:()=>void;
  card:(id:string)=>ClipCard|undefined;keepObject?:(hash:string)=>boolean;retained?:(parent:ClipCard,card:ClipAudioAssetCard,bytes:Uint8Array)=>void};
type Clock={wall:number;mono:number};
const stamp=():Clock=>({wall:Date.now(),mono:typeof performance==='undefined'?Date.now():performance.now()});
const elapsed=(from:Clock,to=stamp())=>Math.max(0,to.wall-from.wall,to.mono-from.mono);
const same=(a:unknown,b:unknown)=>canonicalize(a)===canonicalize(b);
const length=(raw:string)=>new TextEncoder().encode(raw).length;
const aborted=()=>new DOMException('Audio asset cancelled','AbortError');

/** Signed audio with a bounded, page-local verified copy for explicit playback during reconnect. */
export function createClipAudioAssets(added:(card:ClipAudioAssetCard)=>void=()=>{}){
  let ctx:Context|undefined,localContext:Context|undefined,version=0,localVersion=0,binding='',lastEngine:PeerEngine|undefined,lastRefresh:Clock|undefined;
  const localBytes=new Map<string,Uint8Array>();let localSize=0;
  const forgetLocal=(id:string)=>{const bytes=localBytes.get(id);if(bytes){localSize-=bytes.length;localBytes.delete(id)}};
  const retainLocal=(id:string,bytes:Uint8Array)=>{forgetLocal(id);while(localSize+bytes.length>32*1024*1024&&localBytes.size)forgetLocal(localBytes.keys().next().value!);localBytes.set(id,bytes.slice());localSize+=bytes.length};
  const cards=new Map<string,ClipAudioAssetCard>(),validLocal=new Set<string>(),parentSignatures=new Map<string,string>();
  const pendingHashes=new Map<string,Set<symbol>>();
  const availability=new Map<string,Map<string,Clock>>(),syncing=new Map<string,symbol>(),lastSync=new Map<string,Clock>();
  const publishing=new Map<string,symbol>(),downloads=new Map<string,symbol>(),rates=new Map<string,{at:number;count:number}>();
  const notify=()=>{try{ctx?.changed()}catch{/* Observers cannot own the operation. */}};
  const currentParent=(c:Context,id:string)=>{try{const parent=c.card(id);return parent&&validateClipCard(parent,c.roomId,c.sourceKey)}catch{return undefined}};
  const check=(c:Context,v:number,parent:ClipCard,signal?:AbortSignal,ownerCurrent:()=>boolean=()=>true)=>{
    if(ctx!==c||version!==v||!c.current()||signal?.aborted||!ownerCurrent()||!same(currentParent(c,parent.clipId),parent))throw aborted();
  };
  const inCache=(id:string)=>{const card=cards.get(id);return !!card&&validLocal.has(id)&&!!ctx?.engine.peek?.(card.audioDescriptor.infoHash)};
  const send=(peer:string,message:unknown)=>{const raw=JSON.stringify(message);return length(raw)<=4096&&!!ctx?.send(peer,raw)};
  const broadcast=(message:unknown)=>{for(const peer of ctx?.peers()||[])send(peer,message)};
  const chunks=(ids:string[],run:(chunk:string[])=>void)=>{for(let i=0;i<ids.length;i+=CLIP_INVENTORY_CHUNK)run(ids.slice(i,i+CLIP_INVENTORY_CHUNK))};
  const withdraw=(ids:string[])=>chunks(ids,chunk=>broadcast({type:'clip-audio-asset-withdraw',clipIds:chunk}));
  function holdHash(hash:string,token:symbol){const set=pendingHashes.get(hash)||new Set<symbol>();set.add(token);pendingHashes.set(hash,set)}
  function releaseHash(hash:string,token:symbol){const set=pendingHashes.get(hash);if(!set)return;set.delete(token);if(!set.size)pendingHashes.delete(hash)}
  function dropUnowned(c:Context,hash:string){
    if(ctx!==c||pendingHashes.has(hash))return;
    if([...cards.values()].some(card=>card.audioDescriptor.infoHash===hash&&validLocal.has(card.clipId)))return;
    if(!c.keepObject?.(hash))c.engine.drop(hash);
  }
  function purge(){
    const c=ctx;if(!c)return;const now=Date.now(),clock=stamp(),lost:string[]=[];
    const previousClaims=[...availability.values()].reduce((n,claims)=>n+claims.size,0);
    for(const [id,card] of cards){
      const parent=currentParent(c,id);
      if(!parent||parent.manifest.sha256!==card.manifestSha256||parent.signature!==parentSignatures.get(id)||parent.expiresAtMs!==card.expiresAtMs||card.expiresAtMs<=now){
        cards.delete(id);parentSignatures.delete(id);forgetLocal(id);const had=validLocal.delete(id);for(const claims of availability.values())claims.delete(id);
        if(had){lost.push(id);dropUnowned(c,card.audioDescriptor.infoHash)}
      } else if(validLocal.has(id)&&!c.engine.peek?.(card.audioDescriptor.infoHash)){validLocal.delete(id);lost.push(id)}
    }
    for(const [peer,claims] of availability){for(const [id,at] of claims)if(!cards.has(id)||elapsed(at,clock)>=CLIP_AVAILABILITY_TTL_MS)claims.delete(id);if(!claims.size)availability.delete(peer)}
    if(lost.length)withdraw(lost);
    if(lost.length||previousClaims!==[...availability.values()].reduce((n,claims)=>n+claims.size,0))notify();
  }
  function accept(card:ClipAudioAssetCard,parent:ClipCard){
    purge();const existing=cards.get(card.clipId);if(existing)return same(existing,card);
    if(cards.size>=CLIP_ROOM_CARD_LIMIT)return false;
    const accepted=Object.freeze({...card,audioDescriptor:Object.freeze({...card.audioDescriptor})});
    cards.set(card.clipId,accepted);parentSignatures.set(card.clipId,parent.signature);try{added(accepted)}catch{}notify();return true;
  }
  function clearState(){localVersion++;localBytes.clear();localSize=0;cards.clear();validLocal.clear();parentSignatures.clear();pendingHashes.clear();availability.clear();syncing.clear();lastSync.clear();publishing.clear();downloads.clear();rates.clear();lastRefresh=undefined}
  async function announce(peer:string){
    const c=ctx,v=version;if(!c||syncing.has(peer))return;const token=Symbol();syncing.set(peer,token);
    try{
      purge();const snapshot=[...cards.values()].sort((a,b)=>b.issuedAtMs-a.issuedAtMs||a.clipId.localeCompare(b.clipId));
      for(const card of snapshot){
        if(ctx!==c||version!==v||syncing.get(peer)!==token||!c.current()||!c.peers().includes(peer))return;
        if(c.privateKey||c.canForward())send(peer,card);
        await new Promise(resolve=>setTimeout(resolve,500));
      }
      if(ctx!==c||version!==v||!c.current()||!c.peers().includes(peer)||!c.canForward())return;
      purge();chunks([...cards.keys()].filter(inCache),ids=>send(peer,{type:'clip-audio-asset-have',clipIds:ids}));
    }finally{if(syncing.get(peer)===token)syncing.delete(peer)}
  }
  function tick(){
    const c=ctx;if(!c||!c.current())return;purge();const clock=stamp();
    if(!lastRefresh||elapsed(lastRefresh,clock)>=CLIP_INVENTORY_REFRESH_MS){lastRefresh=clock;if(c.canForward())for(const peer of c.peers())chunks([...cards.keys()].filter(inCache),ids=>send(peer,{type:'clip-audio-asset-have',clipIds:ids}))}
    for(const peer of c.peers()){const last=lastSync.get(peer);if(!last||elapsed(last,clock)>=45000){lastSync.set(peer,clock);void announce(peer).catch(()=>{})}}
  }
  async function publish(parent:ClipCard,input:{bytes:Uint8Array;durationMs:number},signal:AbortSignal,ownerCurrent:()=>boolean=()=>true){
    const c=ctx,v=version;if(!c?.privateKey||!c.engine.peek||publishing.size>=2||publishing.has(parent.clipId))throw Error('Audio asset unavailable');
    check(c,v,parent,signal,ownerCurrent);purge();if(cards.has(parent.clipId)||cards.size>=CLIP_ROOM_CARD_LIMIT)throw Error('Audio asset already exists or limit reached');
    if(!(input.bytes instanceof Uint8Array)||input.bytes.length<1||input.bytes.length>CLIP_AUDIO_ASSET_MAX_BYTES||!Number.isSafeInteger(input.durationMs))throw Error('Invalid audio asset');
    const bytes=input.bytes.slice(),token=Symbol();publishing.set(parent.clipId,token);let descriptor:ObjectDescriptor|undefined,committed=false;
    try{
      const inspected=await inspectClipAudioAsset(bytes,parent.durationMs,signal);check(c,v,parent,signal,ownerCurrent);
      if(Math.abs(inspected.durationMs-input.durationMs)>50)throw Error('Audio asset duration mismatch');
      descriptor=await c.engine.put({kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:CLIP_AUDIO_ASSET_MIME,codecConfigId:CLIP_AUDIO_ASSET_CONFIG,bytes});
      holdHash(descriptor.infoHash,token);check(c,v,parent,signal,ownerCurrent);if(!await verifyObjectBytes(bytes,descriptor))throw Error('Audio asset integrity failed');
      check(c,v,parent,signal,ownerCurrent);const now=Date.now();
      const signed=await signClipAudioAssetCard({type:'clip-audio-asset-card',version:'semk2-audio-asset/1',roomId:c.roomId,sourceKey:c.sourceKey,clipId:parent.clipId,manifestSha256:parent.manifest.sha256,issuedAtMs:now,expiresAtMs:parent.expiresAtMs,durationMs:inspected.durationMs,audioDescriptor:descriptor},c.privateKey);
      check(c,v,parent,signal,ownerCurrent);validateClipAudioAssetCard(signed,c.roomId,c.sourceKey,parent);
      if(!c.engine.peek(descriptor.infoHash)||!accept(signed,parent))throw Error('Audio asset could not be retained');
      validLocal.add(parent.clipId);retainLocal(parent.clipId,bytes);try{c.retained?.(parent,signed,bytes.slice())}catch{}committed=true;broadcast(signed);if(c.canForward())broadcast({type:'clip-audio-asset-have',clipIds:[parent.clipId]});notify();return cards.get(parent.clipId)!;
    }finally{if(descriptor)releaseHash(descriptor.infoHash,token);if(publishing.get(parent.clipId)===token)publishing.delete(parent.clipId);if(ctx===c&&version===v&&!committed&&descriptor)dropUnowned(c,descriptor.infoHash)}
  }
  async function download(id:string,signal:AbortSignal,localOnly=false){
    const c=ctx,v=version;if(!c||!c.engine.peek||downloads.size>=2||downloads.has(id))throw Error('Audio asset unavailable');
    purge();const card=cards.get(id),parent=currentParent(c,id);if(!card||!parent)throw Error('Audio asset expired');
    validateClipAudioAssetCard(card,c.roomId,c.sourceKey,parent);check(c,v,parent,signal);
    const cached=inCache(id);if(localOnly&&!cached)throw Error('Audio asset no longer local');
    const suppliers=cached?[]:c.peers().filter(peer=>availability.get(peer)?.has(id));
    if(!cached&&!suppliers.length)throw Error('Audio asset has no connected supplier');
    const token=Symbol();downloads.set(id,token);holdHash(card.audioDescriptor.infoHash,token);let committed=false;
    try{
      const bytes=await c.engine.fetch(card.audioDescriptor,suppliers,signal);check(c,v,parent,signal);
      if(cards.get(id)!==card||!await verifyObjectBytes(bytes,card.audioDescriptor))throw Error('Audio asset integrity failed');
      check(c,v,parent,signal);const inspected=await inspectClipAudioAsset(bytes,parent.durationMs,signal);check(c,v,parent,signal);
      if(cards.get(id)!==card||Math.abs(inspected.durationMs-card.durationMs)>50||!c.engine.peek(card.audioDescriptor.infoHash))throw Error('Audio asset changed or duration mismatch');
      validLocal.add(id);retainLocal(id,bytes);try{c.retained?.(parent,card,bytes.slice())}catch{}committed=true;if(c.canForward())broadcast({type:'clip-audio-asset-have',clipIds:[id]});notify();return bytes;
    }finally{releaseHash(card.audioDescriptor.infoHash,token);if(downloads.get(id)===token)downloads.delete(id);if(ctx===c&&version===v&&!committed&&!cached)dropUnowned(c,card.audioDescriptor.infoHash)}
  }
  function receive(peer:string,raw:string){
    if(typeof raw!=='string'||length(raw)>4096)return false;let m:any;try{m=JSON.parse(raw)}catch{return false}
    if(!m||!['clip-audio-asset-card','clip-audio-asset-hello','clip-audio-asset-have','clip-audio-asset-withdraw'].includes(m.type))return false;
    const c=ctx;if(!c||!c.current()||!c.peers().includes(peer))return true;
    const now=Date.now(),rate=rates.get(peer);if(!rate||now-rate.at>=10000){if(!rate&&rates.size>=8)return true;rates.set(peer,{at:now,count:1})}else if(++rate.count>40)return true;
    purge();
    if(m.type==='clip-audio-asset-hello'){if(Object.keys(m).length===1)void announce(peer).catch(()=>{});return true}
    if(m.type==='clip-audio-asset-have'||m.type==='clip-audio-asset-withdraw'){
      if(Object.keys(m).sort().join(',')!=='clipIds,type'||!Array.isArray(m.clipIds)||m.clipIds.length>CLIP_INVENTORY_CHUNK||!m.clipIds.every((id:unknown)=>typeof id==='string'&&id.length<=64))return true;
      let claims=availability.get(peer);if(!claims){claims=new Map();availability.set(peer,claims)}
      for(const id of m.clipIds){if(m.type==='clip-audio-asset-withdraw')claims.delete(id);else if(cards.has(id)&&(claims.has(id)||claims.size<CLIP_ROOM_CARD_LIMIT))claims.set(id,stamp())}notify();return true;
    }
    try{const parent=currentParent(c,m.clipId);if(parent)accept(validateClipAudioAssetCard(m,c.roomId,c.sourceKey,parent),parent)}catch{}return true;
  }
  function canSend(peer:string,raw:string){
    const c=ctx;if(!c||!c.current()||!c.peers().includes(peer)||typeof raw!=='string'||length(raw)>4096)return false;
    let m:any;try{m=JSON.parse(raw)}catch{return false}if(!m||typeof m!=='object'||Array.isArray(m))return false;purge();
    if(m.type==='clip-audio-asset-hello')return Object.keys(m).length===1;
    if(m.type==='clip-audio-asset-card')return (Boolean(c.privateKey)||c.canForward())&&!!cards.get(m.clipId)&&same(cards.get(m.clipId),m);
    if(m.type==='clip-audio-asset-have'||m.type==='clip-audio-asset-withdraw')return Object.keys(m).sort().join(',')==='clipIds,type'&&Array.isArray(m.clipIds)&&m.clipIds.length>0&&m.clipIds.length<=CLIP_INVENTORY_CHUNK&&m.clipIds.every((id:unknown)=>typeof id==='string'&&(m.type==='clip-audio-asset-have'?c.canForward()&&inCache(id):!inCache(id)));
    return false;
  }
  return {
    attach(c:Context){const next=JSON.stringify([c.roomId,c.sourceKey]);if(binding&&binding!==next){const old=ctx;const hashes=[...cards.values()].map(card=>card.audioDescriptor.infoHash);clearState();if(old)for(const hash of hashes)if(!old.keepObject?.(hash))old.engine.drop(hash)}else if(lastEngine&&lastEngine!==c.engine)validLocal.clear();binding=next;ctx=c;localContext=c;localVersion++;lastEngine=c.engine;version++;availability.clear();syncing.clear();lastSync.clear();rates.clear();lastRefresh=undefined;purge();notify()},
    detach(){version++;ctx=undefined;availability.clear();syncing.clear();lastSync.clear();rates.clear();lastRefresh=undefined},
    clear(){const c=ctx;version++;const hashes=[...cards.values()].map(card=>card.audioDescriptor.infoHash);clearState();if(c)for(const hash of hashes)if(!c.keepObject?.(hash))c.engine.drop(hash);ctx=undefined;localContext=undefined;lastEngine=undefined;binding=''},
    publish,download,receive,canSend,tick,
    localSnapshot(){const c=localContext;if(!c)return [];return [...localBytes].flatMap(([id,bytes])=>{const card=cards.get(id),parent=currentParent(c,id);return card&&parent&&card.expiresAtMs>Date.now()&&parent.signature===parentSignatures.get(id)?[{parent,card,bytes:bytes.slice()}]:[]})},
    async restoreLocal(card:ClipAudioAssetCard,bytes:Uint8Array,authorised:()=>boolean){
      const c=ctx,v=version,parent=c&&currentParent(c,card.clipId);if(!c||!parent||!c.current()||!authorised())throw aborted();
      const valid=()=>ctx===c&&version===v&&c.current()&&authorised()&&same(currentParent(c,card.clipId),parent)&&card.expiresAtMs>Date.now();
      validateClipAudioAssetCard(card,c.roomId,c.sourceKey,parent);const copy=bytes.slice();if(!await verifyObjectBytes(copy,card.audioDescriptor)||!valid())throw aborted();
      const inspected=await inspectClipAudioAsset(copy,parent.durationMs,new AbortController().signal);if(!valid()||Math.abs(inspected.durationMs-card.durationMs)>50)throw aborted();
      if(!accept(card,parent)||!valid())throw aborted();retainLocal(card.clipId,copy);notify();
    },
    clearLocal(){localVersion++;localBytes.clear();localSize=0},
    hasLocal(id:string){const c=localContext,card=cards.get(id),parent=c&&currentParent(c,id);return !!c&&!!card&&!!parent&&parent.signature===parentSignatures.get(id)&&parent.manifest.sha256===card.manifestSha256&&parent.expiresAtMs===card.expiresAtMs&&card.expiresAtMs>Date.now()&&localBytes.has(id)},
    async readLocal(id:string,signal:AbortSignal,authorised:()=>boolean){
      const c=localContext,card=cards.get(id),parent=c&&currentParent(c,id),bytes=localBytes.get(id),v=localVersion;
      const checkLocal=()=>{if(!c||localContext!==c||localVersion!==v||signal.aborted||!authorised()||!card||cards.get(id)!==card||!parent||!same(currentParent(c,id),parent)||parent.signature!==parentSignatures.get(id)||parent.manifest.sha256!==card.manifestSha256||parent.expiresAtMs!==card.expiresAtMs||card.expiresAtMs<=Date.now()||localBytes.get(id)!==bytes)throw aborted()};
      checkLocal();if(!bytes)throw Error('Local audio unavailable');validateClipAudioAssetCard(card!,c!.roomId,c!.sourceKey,parent!);const copy=bytes.slice();
      if(!await verifyObjectBytes(copy,card!.audioDescriptor))throw Error('Audio asset integrity failed');checkLocal();
      const inspected=await inspectClipAudioAsset(copy,parent!.durationMs,signal);checkLocal();if(Math.abs(inspected.durationMs-card!.durationMs)>50)throw Error('Audio asset duration mismatch');return copy;
    },
    ready(peer:string){if(ctx?.current()){send(peer,{type:'clip-audio-asset-hello'});void announce(peer).catch(()=>{})}},
    forgetPeer(peer:string){availability.delete(peer);syncing.delete(peer);lastSync.delete(peer);rates.delete(peer);notify()},
    inspectLocal(){if(!ctx?.engine.inspectCache)return null;let count=0,bytes=0;for(const card of cards.values())if(card.expiresAtMs>Date.now()&&validLocal.has(card.clipId)&&!!ctx?.engine.inspectCache?.(card.audioDescriptor.infoHash)){count++;bytes+=card.audioDescriptor.lengthBytes}return {count,bytes};},
    restore(card:ClipAudioAssetCard){const c=ctx;if(!c?.current())return;try{const parent=currentParent(c,card.clipId);if(parent)accept(validateClipAudioAssetCard(card,c.roomId,c.sourceKey,parent),parent)}catch{}},
    get busy(){return !!(publishing.size||downloads.size||syncing.size)},
    list(){purge();return [...cards.values()]},get(id:string){purge();return cards.get(id)},
    has(id:string){purge();return inCache(id)},available(id:string){purge();return ctx?.peers().filter(peer=>availability.get(peer)?.has(id)).length||0},
    ownsObject(hash:string){return [...cards.values()].some(card=>card.audioDescriptor.infoHash===hash&&validLocal.has(card.clipId)&&!!ctx?.engine.peek?.(hash))},
    canServeHash(hash:string){purge();return !!ctx?.current()&&!!ctx.canForward()&&[...cards.values()].some(card=>card.audioDescriptor.infoHash===hash&&inCache(card.clipId))},
    async authorizeObject(hash:string){purge();return !!ctx?.current()&&!!ctx.canForward()&&[...cards.values()].some(card=>card.audioDescriptor.infoHash===hash&&inCache(card.clipId))},
  };
}

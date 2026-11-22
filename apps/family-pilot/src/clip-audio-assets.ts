import canonicalize from 'canonicalize';
import {validateClipCard,type ClipCard} from './clip-contract';
import {CLIP_AUDIO_ASSET_MAX_BYTES,CLIP_AUDIO_ASSET_MIME,CLIP_AUDIO_ASSET_CONFIG,signClipAudioAssetCard,validateClipAudioAssetCard,type ClipAudioAssetCard} from './clip-audio-asset-contract';
import {CLIP_ROOM_CARD_LIMIT,CLIP_INVENTORY_CHUNK,CLIP_AVAILABILITY_TTL_MS,CLIP_INVENTORY_REFRESH_MS} from './clip-policy';
import {inspectClipAudioAsset} from './clip-audio-asset-source';
import {verifyObjectBytes} from './object-integrity';
import type {PeerEngine,ObjectDescriptor,ObjectResumeLease} from './contracts';
import {AUDIO_FRAGMENT_SIZE,AUDIO_FRAGMENT_CONFIG,AUDIO_FRAGMENT_MIME,signAudioFragmentCard,validateAudioFragmentCard,validateAudioFragmentManifest,type AudioFragmentCard} from './clip-audio-fragment-contract';
import {fetchFromFragmentSuppliers} from './fragment-fetch';
import {PeerFetchUnavailable,PartialSupplierUnresponsive} from './peer-fetch-errors';

export type AudioRestoreUpdate = <T>(update:()=>T)=>T;

type Context={roomId:string;sourceKey:string;selfId?:string;engine:PeerEngine;privateKey?:CryptoKey;current:()=>boolean;
  peers:()=>string[];send:(peer:string,raw:string)=>boolean;canForward:()=>boolean;changed:()=>void;
  card:(id:string)=>ClipCard|undefined;canOfferPost?:(id:string)=>boolean;keepObject?:(hash:string)=>boolean;retained?:(parent:ClipCard,card:ClipAudioAssetCard,bytes:Uint8Array)=>void};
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
  type Fragments={card:AudioFragmentCard;objects:ObjectDescriptor[];verified:Set<number>;manifestReady:boolean;active:boolean};
  const fragments=new Map<string,Fragments>(),fragmentCards=new Map<string,AudioFragmentCard>(),fragmentClaims=new Map<string,Map<string,{at:Clock;indices:number[]}>>();
  const fragmentCounters={partialObjects:0,partialBytes:0,fallbackObjects:0,fallbackBytes:0};
  const pendingHashes=new Map<string,Set<symbol>>();
  const availability=new Map<string,Map<string,Clock>>(),syncing=new Map<string,symbol>(),lastSync=new Map<string,Clock>();
  const publishing=new Map<string,symbol>(),downloads=new Map<string,symbol>(),rates=new Map<string,{at:number;count:number}>();
  const notify=()=>{try{ctx?.changed()}catch{/* Observers cannot own the operation. */}};
  const currentParent=(c:Context,id:string)=>{try{const parent=c.card(id);return parent&&validateClipCard(parent,c.roomId,c.sourceKey)}catch{return undefined}};
  const check=(c:Context,v:number,parent:ClipCard,signal?:AbortSignal,ownerCurrent:()=>boolean=()=>true)=>{
    if(ctx!==c||version!==v||!c.current()||signal?.aborted||!ownerCurrent()||!same(currentParent(c,parent.clipId),parent))throw aborted();
  };
  const inCache=(id:string)=>{const card=cards.get(id);return !!card&&validLocal.has(id)&&!!ctx?.engine.peek?.(card.audioDescriptor.infoHash)};
  const canOffer=(id:string)=>ctx?.canOfferPost?.(id)!==false;
  const availableToOffer=(id:string)=>canOffer(id)&&inCache(id);
  const send=(peer:string,message:unknown)=>{const raw=JSON.stringify(message);return length(raw)<=4096&&(!ctx?.canOfferPost||canSend(peer,raw))&&!!ctx?.send(peer,raw)};
  const broadcast=(message:unknown)=>{for(const peer of ctx?.peers()||[])send(peer,message)};
  const chunks=(ids:string[],run:(chunk:string[])=>void)=>{for(let i=0;i<ids.length;i+=CLIP_INVENTORY_CHUNK)run(ids.slice(i,i+CLIP_INVENTORY_CHUNK))};
  const withdraw=(ids:string[])=>chunks(ids,chunk=>broadcast({type:'clip-audio-asset-withdraw',clipIds:chunk}));
  function holdHash(hash:string,token:symbol){const set=pendingHashes.get(hash)||new Set<symbol>();set.add(token);pendingHashes.set(hash,set)}
  function releaseHash(hash:string,token:symbol){const set=pendingHashes.get(hash);if(!set)return;set.delete(token);if(!set.size)pendingHashes.delete(hash)}
  function dropUnowned(c:Context,hash:string){
    if(ctx!==c||pendingHashes.has(hash)||fragmentHas(hash))return;
    if([...cards.values()].some(card=>card.audioDescriptor.infoHash===hash&&validLocal.has(card.clipId)))return;
    if(!c.keepObject?.(hash))c.engine.drop(hash);
  }
  function fragmentLive(id:string) {
    const c=ctx, f=fragments.get(id), card=cards.get(id);
    return !!c?.current() && c.canForward() && canOffer(id) && !!f?.active && !!card &&
      card.expiresAtMs>Date.now() && fragmentCards.get(id)===f.card;
  }
  function fragmentHas(hash:string) {
    if(!ctx?.engine.peek?.(hash))return false;
    for(const [id,f] of fragments) {
      if(!fragmentLive(id))continue;
      if(f.manifestReady && f.card.manifest.infoHash===hash)return true;
      for(const i of f.verified)if(f.objects[i].infoHash===hash)return true;
    }
    return false;
  }
  function fragmentMessage(id:string) {
    const f=fragments.get(id), c=ctx;
    if(!c||!f?.manifestReady||!fragmentLive(id)||!c.engine.peek?.(f.card.manifest.infoHash))return;
    const indices=[...f.verified].filter(i=>c.engine.peek?.(f.objects[i].infoHash)).sort((a,b)=>a-b);
    return {type:'clip-audio-fragment-have',clipId:id,audioSha256:f.card.audioSha256,indices};
  }
  function announceFragments(id:string,includeCard=false) {
    const f=fragments.get(id), message=fragmentMessage(id);
    if(!f||!message)return;
    if(includeCard)broadcast(f.card);
    broadcast(message);
  }
  function releaseFragments(c:Context,id:string) {
    const f=fragments.get(id);
    if(!f)return;
    fragments.delete(id);
    f.active=false;
    dropUnowned(c,f.card.manifest.infoHash);
    for(const i of f.verified)dropUnowned(c,f.objects[i].infoHash);
  }
  // A keyed read validates its own parent and claims immediately. Full sweeps
  // remain in mutation, inventory and authorization paths and on the room tick.
  function purge(onlyId?:string){
    const c=ctx;if(!c)return;const now=Date.now(),clock=stamp(),lost:string[]=[];
    const claimsCount=()=>{let n=0;for(const claims of availability.values())n+=onlyId===undefined?claims.size:Number(claims.has(onlyId));return n};
    const previousClaims=claimsCount();
    const selected:Iterable<[string,ClipAudioAssetCard]>=onlyId===undefined?cards:(cards.has(onlyId)?[[onlyId,cards.get(onlyId)!]]:[]);
    for(const [id,card] of selected){
      const parent=currentParent(c,id);
      if(!parent||parent.manifest.sha256!==card.manifestSha256||parent.signature!==parentSignatures.get(id)||parent.expiresAtMs!==card.expiresAtMs||card.expiresAtMs<=now){
        cards.delete(id);fragmentCards.delete(id);releaseFragments(c,id);for(const claims of fragmentClaims.values())claims.delete(id);parentSignatures.delete(id);forgetLocal(id);const had=validLocal.delete(id);for(const claims of availability.values())claims.delete(id);
        if(had){lost.push(id);dropUnowned(c,card.audioDescriptor.infoHash)}
      } else if(validLocal.has(id)&&!c.engine.peek?.(card.audioDescriptor.infoHash)){validLocal.delete(id);lost.push(id)}
    }
    for(const [peer,claims] of availability){
      if(onlyId===undefined){for(const [id,at] of claims)if(!cards.has(id)||elapsed(at,clock)>=CLIP_AVAILABILITY_TTL_MS)claims.delete(id)}
      else {const at=claims.get(onlyId);if(at&&(!cards.has(onlyId)||elapsed(at,clock)>=CLIP_AVAILABILITY_TTL_MS))claims.delete(onlyId)}
      if(!claims.size)availability.delete(peer);
    }
    for(const [peer,claims] of fragmentClaims){
      if(onlyId===undefined){for(const [id,claim] of claims)if(!cards.has(id)||elapsed(claim.at,clock)>=CLIP_AVAILABILITY_TTL_MS)claims.delete(id)}
      else {const claim=claims.get(onlyId);if(claim&&(!cards.has(onlyId)||elapsed(claim.at,clock)>=CLIP_AVAILABILITY_TTL_MS))claims.delete(onlyId)}
      if(!claims.size)fragmentClaims.delete(peer);
    }
    if(lost.length)withdraw(lost);
    if(lost.length||previousClaims!==claimsCount())notify();
  }
  function accept(card:ClipAudioAssetCard,parent:ClipCard){
    purge();const existing=cards.get(card.clipId);if(existing)return same(existing,card);
    if(cards.size>=CLIP_ROOM_CARD_LIMIT)return false;
    const accepted=Object.freeze({...card,audioDescriptor:Object.freeze({...card.audioDescriptor})});
    cards.set(card.clipId,accepted);parentSignatures.set(card.clipId,parent.signature);try{added(accepted)}catch{}notify();return true;
  }
  // Only an I/O hint. Playback and forwarding still check their own authority.
  function retainedCopy(id:string){
    const parent=ctx?.card(id),card=cards.get(id);
    if(!parent||!card||!localBytes.has(id)||parent.signature!==parentSignatures.get(id)||
      parent.sourceKey!==card.sourceKey||parent.manifest.sha256!==card.manifestSha256||
      parent.expiresAtMs!==card.expiresAtMs||card.expiresAtMs<=Date.now())return;
    return {parent,card,seeded:inCache(id)};
  }
  function clearState(){localVersion++;localBytes.clear();localSize=0;cards.clear();validLocal.clear();parentSignatures.clear();pendingHashes.clear();fragments.clear();fragmentCards.clear();fragmentClaims.clear();Object.assign(fragmentCounters,{partialObjects:0,partialBytes:0,fallbackObjects:0,fallbackBytes:0});availability.clear();syncing.clear();lastSync.clear();publishing.clear();downloads.clear();rates.clear();lastRefresh=undefined}
  async function announce(peer:string){
    const c=ctx,v=version;if(!c||syncing.has(peer))return;const token=Symbol();syncing.set(peer,token);
    try{
      purge();const snapshot=[...cards.values()].filter(card=>canOffer(card.clipId)).sort((a,b)=>b.issuedAtMs-a.issuedAtMs||a.clipId.localeCompare(b.clipId));
      for(const card of snapshot){
        if(ctx!==c||version!==v||syncing.get(peer)!==token||!c.current()||!c.peers().includes(peer))return;
        if(c.privateKey||c.canForward())send(peer,card);
        const f=fragments.get(card.clipId),m=fragmentMessage(card.clipId);if(f&&m){send(peer,f.card);send(peer,m)}
        await new Promise(resolve=>setTimeout(resolve,500));
      }
      if(ctx!==c||version!==v||!c.current()||!c.peers().includes(peer)||!c.canForward())return;
      purge();chunks([...cards.keys()].filter(availableToOffer),ids=>send(peer,{type:'clip-audio-asset-have',clipIds:ids}));
    }finally{if(syncing.get(peer)===token)syncing.delete(peer)}
  }
  function tick(){
    const c=ctx;if(!c||!c.current())return;purge();const clock=stamp();
    if(!lastRefresh||elapsed(lastRefresh,clock)>=CLIP_INVENTORY_REFRESH_MS){lastRefresh=clock;if(c.canForward())for(const peer of c.peers()){chunks([...cards.keys()].filter(availableToOffer),ids=>send(peer,{type:'clip-audio-asset-have',clipIds:ids}));for(const id of fragments.keys()){const m=fragmentMessage(id);if(m)send(peer,m)}}}
    for(const peer of c.peers()){const last=lastSync.get(peer);if(!last||elapsed(last,clock)>=45000){lastSync.set(peer,clock);void announce(peer).catch(()=>{})}}
  }
  async function publish(parent:ClipCard,input:{bytes:Uint8Array;durationMs:number},signal:AbortSignal,ownerCurrent:()=>boolean=()=>true){
    const c=ctx,v=version;if(!c?.privateKey||!c.engine.peek||publishing.size>=2||publishing.has(parent.clipId))throw Error('Audio asset unavailable');
    check(c,v,parent,signal,ownerCurrent);purge();if(cards.has(parent.clipId)||cards.size>=CLIP_ROOM_CARD_LIMIT)throw Error('Audio asset already exists or limit reached');
    if(!(input.bytes instanceof Uint8Array)||input.bytes.length<1||input.bytes.length>CLIP_AUDIO_ASSET_MAX_BYTES||!Number.isSafeInteger(input.durationMs))throw Error('Invalid audio asset');
    const bytes=input.bytes.slice(),token=Symbol();publishing.set(parent.clipId,token);let descriptor:ObjectDescriptor|undefined,committed=false;const staged:ObjectDescriptor[]=[];
    try{
      const inspected=await inspectClipAudioAsset(bytes,parent.durationMs,signal);check(c,v,parent,signal,ownerCurrent);
      if(Math.abs(inspected.durationMs-input.durationMs)>50)throw Error('Audio asset duration mismatch');
      descriptor=await c.engine.put({kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:CLIP_AUDIO_ASSET_MIME,codecConfigId:CLIP_AUDIO_ASSET_CONFIG,bytes});
      holdHash(descriptor.infoHash,token);check(c,v,parent,signal,ownerCurrent);if(!await verifyObjectBytes(bytes,descriptor))throw Error('Audio asset integrity failed');
      check(c,v,parent,signal,ownerCurrent);const now=Date.now();
      const signed=await signClipAudioAssetCard({type:'clip-audio-asset-card',version:'semk2-audio-asset/1',roomId:c.roomId,sourceKey:c.sourceKey,clipId:parent.clipId,manifestSha256:parent.manifest.sha256,issuedAtMs:now,expiresAtMs:parent.expiresAtMs,durationMs:inspected.durationMs,audioDescriptor:descriptor},c.privateKey);
      check(c,v,parent,signal,ownerCurrent);validateClipAudioAssetCard(signed,c.roomId,c.sourceKey,parent);
      let prepared:Fragments|undefined;
      if(bytes.length>AUDIO_FRAGMENT_SIZE){
       try{
        for(let offset=0;offset<bytes.length;offset+=AUDIO_FRAGMENT_SIZE){const part=bytes.slice(offset,offset+AUDIO_FRAGMENT_SIZE);const d=await c.engine.put({kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'application/octet-stream',codecConfigId:AUDIO_FRAGMENT_CONFIG,bytes:part});staged.push(d);holdHash(d.infoHash,token);check(c,v,parent,signal,ownerCurrent);if(!await verifyObjectBytes(part,d))throw Error('Audio fragment integrity failed')}
        const manifestBytes=new TextEncoder().encode(JSON.stringify({version:'semk2-audio-fragments/1',audioSha256:descriptor.sha256,objects:staged}));
        const manifest=await c.engine.put({kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:AUDIO_FRAGMENT_MIME,codecConfigId:AUDIO_FRAGMENT_CONFIG,bytes:manifestBytes});staged.push(manifest);holdHash(manifest.infoHash,token);check(c,v,parent,signal,ownerCurrent);if(!await verifyObjectBytes(manifestBytes,manifest))throw Error('Audio fragment manifest integrity failed');
        const fragmentCard=await signAudioFragmentCard({type:'clip-audio-fragment-card',version:'semk2-audio-fragments/1',roomId:c.roomId,sourceKey:c.sourceKey,clipId:parent.clipId,audioSha256:descriptor.sha256,audioSignature:signed.signature,expiresAtMs:parent.expiresAtMs,manifest},c.privateKey);check(c,v,parent,signal,ownerCurrent);validateAudioFragmentCard(fragmentCard,signed,parent);const objects=validateAudioFragmentManifest(JSON.parse(new TextDecoder().decode(manifestBytes)),signed);if(staged.some(d=>!c.engine.peek?.(d.infoHash)))throw Error('Audio fragment cache full');prepared={card:fragmentCard,objects,verified:new Set(objects.map((_,i)=>i)),manifestReady:true,active:true};
       }catch(error){check(c,v,parent,signal,ownerCurrent);for(const d of staged){releaseHash(d.infoHash,token);dropUnowned(c,d.infoHash)}staged.length=0;}
      }
      if(!c.engine.peek(descriptor.infoHash)||!accept(signed,parent))throw Error('Audio asset could not be retained');
      if(prepared){fragmentCards.set(parent.clipId,prepared.card);fragments.set(parent.clipId,prepared)}for(const d of staged)releaseHash(d.infoHash,token);
      validLocal.add(parent.clipId);retainLocal(parent.clipId,bytes);try{c.retained?.(parent,signed,bytes.slice())}catch{}committed=true;broadcast(signed);announceFragments(parent.clipId,true);if(c.canForward())broadcast({type:'clip-audio-asset-have',clipIds:[parent.clipId]});notify();return cards.get(parent.clipId)!;
    }finally{for(const d of staged){releaseHash(d.infoHash,token);if(!committed)dropUnowned(c,d.infoHash)}if(descriptor)releaseHash(descriptor.infoHash,token);if(publishing.get(parent.clipId)===token)publishing.delete(parent.clipId);if(ctx===c&&version===v&&!committed&&descriptor)dropUnowned(c,descriptor.infoHash)}
  }
  async function download(id:string,signal:AbortSignal,localOnly=false){
    const c=ctx,v=version;if(!c||!c.engine.peek||downloads.size>=2||downloads.has(id))throw Error('Audio asset unavailable');
    purge();const card=cards.get(id),parent=currentParent(c,id);if(!card||!parent)throw Error('Audio asset expired');
    validateClipAudioAssetCard(card,c.roomId,c.sourceKey,parent);check(c,v,parent,signal);
    const cached=inCache(id);if(localOnly&&!cached)throw Error('Audio asset no longer local');
    const suppliers=cached?[]:c.peers().filter(peer=>availability.get(peer)?.has(id));
    const fragmentCard=fragmentCards.get(id);const fragmentPeers=()=>c.peers().filter(peer=>fragmentClaims.get(peer)?.has(id));
    if(!cached&&!suppliers.length&&(!fragmentCard||!fragmentPeers().length))throw Error('Audio asset has no connected supplier');
    const fragmentCooldowns=new Map<string,number>();
    const token=Symbol();downloads.set(id,token);holdHash(card.audioDescriptor.infoHash,token);let committed=false,downloadFragment:Fragments|undefined;
    try{
      let bytes:Uint8Array;
      const owned=()=>ctx===c && version===v && c.current() && !signal.aborted &&
        cards.get(id)===card && card.expiresAtMs>Date.now();
      // A single object keeps its verified engine pieces across supplier changes.
      async function fetchPart(descriptor:ObjectDescriptor,partial:string[],complete:string[]) {
        const pieces=new Map<number,Uint8Array>();
        let valid=true, selected='';
        const lease:ObjectResumeLease={
          alive:()=>valid&&owned(),
          get:index=>pieces.get(index),
          put(index,part){if(!this.alive())return false;pieces.set(index,part.slice());return true},
          invalidate(){valid=false;pieces.clear()},
        };
        try {
          const bytes=await fetchFromFragmentSuppliers(descriptor,partial,complete,signal,undefined,lease,
            async(d,peers,child,progress,resume)=>{
              try {
                const data=await c!.engine.fetch(d,peers,child,progress,resume);
                selected=peers[0];
                return data;
              } catch(error) {
                if(error instanceof PartialSupplierUnresponsive)pieces.clear();
                throw error;
              }
            },{onSupplierUnavailable(peer){fragmentCooldowns.set(peer,Date.now()+30000)}});
          return {bytes,selected};
        }catch(error){check(c!,v,parent!,signal);throw error}
        finally{pieces.clear()}
      }
      const fetchWhole=async()=>(await fetchPart(card.audioDescriptor,[],suppliers)).bytes;
      if(!cached&&fragmentCard&&fragmentPeers().length){
       try {
        validateAudioFragmentCard(fragmentCard,card,parent);
        const manifestBytes=(await fetchPart(fragmentCard.manifest,[],fragmentPeers())).bytes;
        check(c,v,parent,signal);
        if(!await verifyObjectBytes(manifestBytes,fragmentCard.manifest))throw Error('Audio fragment manifest integrity failed');
        check(c,v,parent,signal);
        const objects=validateAudioFragmentManifest(JSON.parse(new TextDecoder().decode(manifestBytes)),card);
        const f:Fragments={card:fragmentCard,objects,verified:new Set(),manifestReady:true,active:true};
        fragments.set(id,f);downloadFragment=f;announceFragments(id,true);
        const parts:Uint8Array[]=new Array(objects.length);
        let seed=0;
        for(const ch of c.selfId??'')seed=(Math.imul(seed,33)+ch.charCodeAt(0))>>>0;
        for(let step=0;step<objects.length;step++){
          const i=(seed+step)%objects.length,d=objects[i];
          const partial:string[]=[],complete:string[]=[];
          for(const peer of fragmentPeers()){
            const claim=fragmentClaims.get(peer)?.get(id);
            if(!claim?.indices.includes(i)||(fragmentCooldowns.get(peer)??0)>Date.now())continue;
            (claim.indices.length<objects.length?partial:complete).push(peer);
          }
          const {bytes:part,selected}=await fetchPart(d,partial,complete);
          check(c,v,parent,signal);
          if(!await verifyObjectBytes(part,d))throw Error('Audio fragment integrity failed');
          check(c,v,parent,signal);
          parts[i]=part;f.verified.add(i);
          if(partial.includes(selected)){fragmentCounters.partialObjects++;fragmentCounters.partialBytes+=part.length}
          else {fragmentCounters.fallbackObjects++;fragmentCounters.fallbackBytes+=part.length}
          if(step===0||step%4===3||step===objects.length-1)announceFragments(id);
        }
        bytes=new Uint8Array(card.audioDescriptor.lengthBytes);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length}if(!await verifyObjectBytes(bytes,card.audioDescriptor))throw Error('Audio asset integrity failed');check(c,v,parent,signal);
        const restored=await c.engine.put({kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:card.audioDescriptor.mime,codecConfigId:card.audioDescriptor.codecConfigId,bytes});check(c,v,parent,signal);if(!same(restored,card.audioDescriptor))throw Error('Audio asset descriptor mismatch');
       }catch(error){
         if(downloadFragment && fragments.get(id)===downloadFragment)releaseFragments(c,id);
         if(!(error instanceof PeerFetchUnavailable)||!suppliers.length||signal.aborted)throw error;
         check(c,v,parent,signal);
         bytes=await fetchWhole();
       }
      }else bytes=cached?await c.engine.fetch(card.audioDescriptor,[],signal):await fetchWhole();check(c,v,parent,signal);
      if(cards.get(id)!==card||!await verifyObjectBytes(bytes,card.audioDescriptor))throw Error('Audio asset integrity failed');
      check(c,v,parent,signal);const inspected=await inspectClipAudioAsset(bytes,parent.durationMs,signal);check(c,v,parent,signal);
      if(cards.get(id)!==card||Math.abs(inspected.durationMs-card.durationMs)>50||!c.engine.peek(card.audioDescriptor.infoHash))throw Error('Audio asset changed or duration mismatch');
      validLocal.add(id);retainLocal(id,bytes);try{c.retained?.(parent,card,bytes.slice())}catch{}committed=true;if(c.canForward())broadcast({type:'clip-audio-asset-have',clipIds:[id]});notify();return bytes;
    }finally{if(!committed&&downloadFragment&&fragments.get(id)===downloadFragment)releaseFragments(c,id);releaseHash(card.audioDescriptor.infoHash,token);if(downloads.get(id)===token)downloads.delete(id);if(ctx===c&&version===v&&!committed&&!cached)dropUnowned(c,card.audioDescriptor.infoHash)}
  }
  function receive(peer:string,raw:string){
    if(typeof raw!=='string'||length(raw)>4096)return false;let m:any;try{m=JSON.parse(raw)}catch{return false}
    if(!m||!['clip-audio-asset-card','clip-audio-asset-hello','clip-audio-asset-have','clip-audio-asset-withdraw','clip-audio-fragment-card','clip-audio-fragment-have'].includes(m.type))return false;
    const c=ctx;if(!c||!c.current()||!c.peers().includes(peer))return true;
    const now=Date.now(),rate=rates.get(peer);if(!rate||now-rate.at>=10000){rates.set(peer,{at:now,count:1})}else if(++rate.count>40)return true;
    purge();
    if(m.type==='clip-audio-fragment-card'){try{const audio=cards.get(m.clipId),parent=currentParent(c,m.clipId);if(audio&&parent){const valid=validateAudioFragmentCard(m,audio,parent);const old=fragmentCards.get(m.clipId);if(!old||same(old,valid))fragmentCards.set(m.clipId,old??Object.freeze({...valid,manifest:Object.freeze({...valid.manifest})}))}}catch{}return true}
    if(m.type==='clip-audio-fragment-have'){const audio=cards.get(m.clipId),fragment=fragmentCards.get(m.clipId);if(Object.keys(m).sort().join(',')!=='audioSha256,clipId,indices,type'||!audio||!fragment||m.audioSha256!==audio.audioDescriptor.sha256||!Array.isArray(m.indices)||m.indices.length>48||!m.indices.every((i:unknown)=>Number.isInteger(i)&&Number(i)>=0&&Number(i)<Math.ceil(audio.audioDescriptor.lengthBytes/AUDIO_FRAGMENT_SIZE))||new Set(m.indices).size!==m.indices.length)return true;let claims=fragmentClaims.get(peer);if(!claims){claims=new Map();fragmentClaims.set(peer,claims)}if(claims.has(m.clipId)||claims.size<CLIP_ROOM_CARD_LIMIT)claims.set(m.clipId,{at:stamp(),indices:m.indices.slice()});return true}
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
    if(m.type==='clip-audio-fragment-card')return !!fragmentMessage(m.clipId)&&same(fragmentCards.get(m.clipId),m);
    if(m.type==='clip-audio-fragment-have')return same(fragmentMessage(m.clipId),m);
    if(m.type==='clip-audio-asset-hello')return Object.keys(m).length===1;
    if(m.type==='clip-audio-asset-card')return (Boolean(c.privateKey)||c.canForward())&&canOffer(m.clipId)&&!!cards.get(m.clipId)&&same(cards.get(m.clipId),m);
    if(m.type==='clip-audio-asset-have'||m.type==='clip-audio-asset-withdraw')return Object.keys(m).sort().join(',')==='clipIds,type'&&Array.isArray(m.clipIds)&&m.clipIds.length>0&&m.clipIds.length<=CLIP_INVENTORY_CHUNK&&m.clipIds.every((id:unknown)=>typeof id==='string'&&(m.type==='clip-audio-asset-have'?c.canForward()&&availableToOffer(id):!availableToOffer(id)));
    return false;
  }
  function canServeHash(hash:string){purge();return !!ctx?.current()&&!!ctx.canForward()&&(fragmentHas(hash)||[...cards.values()].some(card=>card.audioDescriptor.infoHash===hash&&availableToOffer(card.clipId)));}
  return {
    attach(c:Context){const next=JSON.stringify([c.roomId,c.sourceKey]);if(binding&&binding!==next){const old=ctx;if(old)for(const id of fragments.keys())releaseFragments(old,id);const hashes=[...cards.values()].map(card=>card.audioDescriptor.infoHash);clearState();if(old)for(const hash of hashes)if(!old.keepObject?.(hash))old.engine.drop(hash)}else if(lastEngine&&lastEngine!==c.engine)validLocal.clear();binding=next;ctx=c;localContext=c;localVersion++;lastEngine=c.engine;version++;availability.clear();fragmentClaims.clear();syncing.clear();lastSync.clear();rates.clear();lastRefresh=undefined;purge();notify()},
    detach(){version++;ctx=undefined;availability.clear();fragmentClaims.clear();syncing.clear();lastSync.clear();rates.clear();lastRefresh=undefined},
    clear(){const c=ctx;version++;if(c)for(const id of fragments.keys())releaseFragments(c,id);const hashes=[...cards.values()].map(card=>card.audioDescriptor.infoHash);clearState();if(c)for(const hash of hashes)if(!c.keepObject?.(hash))c.engine.drop(hash);ctx=undefined;localContext=undefined;lastEngine=undefined;binding=''},
    publish,download,receive,canSend,tick,getFragmentCard(id:string){purge();return fragmentCards.get(id)},fragmentStats(){return {...fragmentCounters}},
    localSnapshot(){const c=localContext;if(!c)return [];return [...localBytes].flatMap(([id,bytes])=>{const card=cards.get(id),parent=currentParent(c,id);return card&&parent&&card.expiresAtMs>Date.now()&&parent.signature===parentSignatures.get(id)?[{parent,card,bytes:bytes.slice()}]:[]})},
    retainedCopy,
    async restoreLocal(card:ClipAudioAssetCard,bytes:Uint8Array|undefined,authorised:()=>boolean,update:AudioRestoreUpdate=mutation=>mutation(),invalidBytes?:()=>Promise<void>){
      const c=ctx,v=version,lv=localVersion,parent=c&&currentParent(c,card.clipId);if(!c||!parent||!c.current()||!authorised())throw aborted();
      const valid=()=>ctx===c&&version===v&&localVersion===lv&&c.current()&&authorised()&&same(currentParent(c,card.clipId),parent)&&card.expiresAtMs>Date.now();
      validateClipAudioAssetCard(card,c.roomId,c.sourceKey,parent);
      let copy:Uint8Array;
      if(bytes){
        copy=bytes.slice();
        if(!await verifyObjectBytes(copy,card.audioDescriptor)){if(valid())await invalidBytes?.();throw aborted()}
        if(!valid())throw aborted();
        const inspected=await inspectClipAudioAsset(copy,parent.durationMs,new AbortController().signal);if(!valid()||Math.abs(inspected.durationMs-card.durationMs)>50)throw aborted();
        update(()=>{if(!accept(card,parent)||!valid())throw aborted();retainLocal(card.clipId,copy);notify()});
      }else{
        const retained=retainedCopy(card.clipId);
        if(!retained||!same(retained.card,card)||!valid())throw aborted();
        if(retained.seeded)return;
        copy=localBytes.get(card.clipId)!;
      }
      // A verified local copy remains playable even if the bounded peer cache is full.
      // Hold its known hash across the asynchronous put so concurrent owners can
      // neither discard it nor inherit stale forwarding authority.
      const descriptor=card.audioDescriptor,token=Symbol();let committed=false;
      holdHash(descriptor.infoHash,token);
      try{
        let stored:ObjectDescriptor;
        try{stored=await c.engine.put({kind:descriptor.kind,track:descriptor.track,sequence:descriptor.sequence,mediaStartMs:descriptor.mediaStartMs,durationMs:descriptor.durationMs,mime:descriptor.mime,codecConfigId:descriptor.codecConfigId,bytes:copy})}
        catch{if(!valid())throw aborted();return}
        if(!valid()||!same(cards.get(card.clipId),card))throw aborted();
        if(!same(stored,descriptor))throw Error('Restored audio descriptor mismatch');
        if(!c.engine.peek?.(descriptor.infoHash))return;
        validLocal.add(card.clipId);committed=true;
        update(()=>{if(c.canForward())broadcast({type:'clip-audio-asset-have',clipIds:[card.clipId]});notify()});
      }finally{
        releaseHash(descriptor.infoHash,token);
        if(ctx===c&&version===v&&!committed)dropUnowned(c,descriptor.infoHash);
      }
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
    forgetPeer(peer:string){fragmentClaims.delete(peer);availability.delete(peer);syncing.delete(peer);lastSync.delete(peer);rates.delete(peer);notify()},
    inspectLocal(){if(!ctx?.engine.inspectCache)return null;let count=0,bytes=0;for(const card of cards.values())if(card.expiresAtMs>Date.now()&&validLocal.has(card.clipId)&&!!ctx?.engine.inspectCache?.(card.audioDescriptor.infoHash)){count++;bytes+=card.audioDescriptor.lengthBytes}return {count,bytes};},
    restore(card:ClipAudioAssetCard){const c=ctx;if(!c?.current())return;try{const parent=currentParent(c,card.clipId);if(parent)accept(validateClipAudioAssetCard(card,c.roomId,c.sourceKey,parent),parent)}catch{}},
    get busy(){return !!(publishing.size||downloads.size||syncing.size)},
    list(){purge();return [...cards.values()]},get(id:string){purge(id);return cards.get(id)},
    has(id:string){purge(id);return inCache(id)},available(id:string){purge(id);return ctx?.peers().filter(peer=>availability.get(peer)?.has(id)).length||0},
    ownsObject(hash:string){return fragmentHas(hash)||[...cards.values()].some(card=>card.audioDescriptor.infoHash===hash&&validLocal.has(card.clipId)&&!!ctx?.engine.peek?.(hash))},
    // Only associations which actually own a verified local object are exposed.
    // The caller must independently authorize each parent and representation.
    objectAssociations(hash:string):Array<{clipId:string;kind:'whole'|'fragment'}>{
      purge();const c=ctx;if(!c?.current()||!c.engine.peek?.(hash))return [];
      const result:Array<{clipId:string;kind:'whole'|'fragment'}>=[];
      for(const card of cards.values())if(card.audioDescriptor.infoHash===hash&&inCache(card.clipId))result.push({clipId:card.clipId,kind:'whole'});
      for(const [id,f] of fragments){if(!fragmentLive(id))continue;if(f.manifestReady&&f.card.manifest.infoHash===hash||[...f.verified].some(i=>f.objects[i].infoHash===hash))result.push({clipId:id,kind:'fragment'})}
      return result;
    },
    canServeHash,
    async authorizeObject(hash:string){return canServeHash(hash);},
  };
}

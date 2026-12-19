import {pageContentHash,verifyPageManifest,type PageEntry,type PageHead,type PageManifest} from '../page-manifest.mjs';
import type {ObjectDescriptor} from './contracts';
import type {ObjectEngine} from './current-engine';
import type {PageStore} from './kept-page-store';
import {fetchParts,type SwarmOptions} from './part-swarm';
import {readReceipt,type RoomCopy} from './room-copy';
import {createKeptUnavailable} from './kept-page-unavailable';
import {CHUNK,LIMIT,MANIFEST_LIMIT,chunkScope,seal,unseal,validDescriptor,validTarget,type Target} from './kept-page-replica-wire';

type Options={roomId:string;sourceKey:string;engine:ObjectEngine;store:PageStore;readHead:()=>Promise<PageHead|null>;
  receipt?:(peer:string,copy:RoomCopy)=>void;
  reading?:()=>boolean;
  channelOpen?:(peer:string)=>boolean;
  visitorReply?:(peer:string,head:string,id:string)=>void;
  isOwnerPeer?:(peer:string)=>boolean;copyIdentity?:()=>string;
  keepEntry?:(entry:PageEntry)=>boolean;skipEntry?:(entry:PageEntry)=>boolean;
  automaticAsset?:(entry:PageEntry)=>boolean;holdBackgroundMedia?:()=>boolean;holdBackgroundVideo?:()=>boolean;availabilityChanged?:()=>void;fullReplica?:()=>boolean;holdMs?:number;canServe:()=>boolean;canReceive:()=>boolean;unavailable?:(kind:'waiting'|'gone')=>void;current:()=>boolean;send:(peer:string,raw:string)=>boolean;changed:(page:PageManifest|null)=>void};
type Chunk={d:ObjectDescriptor;size:number};
type BackgroundCopy={allowed:()=>boolean;signal:AbortSignal;space?:{free:number;sizeKey:string}};
type PartAttempt={signal:AbortSignal;admit:(bytes:number)=>void};
type Grant={peer:string;head:string;target:Target;index:number;descriptor:ObjectDescriptor;until:number};
const type='kept-page/1',epochHash=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
class KeptContentUnavailable extends Error {constructor(){super('Kept content unavailable')}}
const ASSET_HINT_BATCH=24, ASSET_HINTS_PER_PEER=128, ASSET_HINT_INTERVAL_MS=150;
const GRANT_MS=30_000, GRANT_REFRESH_MARGIN_MS=5_000;
function rotateClipParts(parts:readonly string[],peer:string){
  if(parts.length<2||!peer)return parts;
  let salt=0x811c9dc5;
  for(let i=0;i<peer.length;i++)salt=Math.imul(salt^peer.charCodeAt(i),0x01000193);
  const start=(salt>>>0)%parts.length;
  return [...parts.slice(start),...parts.slice(0,start)];
}
export type PageReplica=ReturnType<typeof createKeptPageReplica>;
export function createKeptPageReplica(o:Options) {
  const answered=new Map<string,number>();
  const peers=new Set<string>(),willing=new Set<string>(),busy=new Map<string,number>();
  const grants=new Map<string,Grant>(),offers=new Map<string,string>(),rates=new Map<string,{start:number;n:number}>();
  const assetHints=new Map<string,Set<string>>(),pendingAssetHints=new Set<string>();
  const negative=createKeptUnavailable();let negativeTimer:ReturnType<typeof setTimeout>|undefined,negativeAt=Infinity;
  let assetHintTimer:ReturnType<typeof setTimeout>|undefined;
  const replies=new Map<number,{peer:string;head:string;ok:(c:Chunk)=>void;no:(e:Error)=>void}>();
  let active=true,sequence=0,downloading=false,nextRetry=0,visible:string|undefined,headFlight:Promise<PageHead|null>|undefined;
  const supplierListeners=new Set<()=>void>();
  const supplierChanged=()=>{for(const wake of supplierListeners)wake();};
  const subscribe=(wake:()=>void)=>{supplierListeners.add(wake);return ()=>supplierListeners.delete(wake);};
  let background:AbortController|undefined;
  let foreground:AbortController|undefined;
  const partQueue=new Map<string,Promise<unknown>>();
  const transfers=new Map<string,{head:string;controller:AbortController}>();
  // A size from one supplier is a hint for that supplier and revision only.
  const oversized=new Map<string,number>();
  const backgroundRate=new Map<string,{start:number;count:number}>();
  const stillReceiving=(page:PageHead)=>isCurrentHead(page)&&o.canReceive();
  const readyOwner=(peer:string)=>peers.has(peer)&&willing.has(peer)&&o.isOwnerPeer?.(peer)===true;
  const ownerSupplier=()=>[...peers].find(readyOwner);
  const canPull=(peer:string,h:string,target:Target)=>live()&&o.canReceive()&&cachedHead?.hash===h&&peers.has(peer)&&
    (offers.get(peer)===h||target.kind!=='manifest'&&readyOwner(peer));
  // The channel also carries foreground requests, replies and presence messages.
  // Leave headroom under its 64-message receive window when copying a long page on a LAN.
  async function backgroundSlot(peer:string){
    const now=Date.now(),rate=backgroundRate.get(peer);
    if(!rate||now-rate.start>=1000)backgroundRate.set(peer,{start:now,count:1});
    else if(++rate.count>30){
      await new Promise(resolve=>setTimeout(resolve,1001-(now-rate.start)));
      backgroundRate.set(peer,{start:Date.now(),count:1});
    }
  }
  function replaceTransfers(keep?:string){
    for(const [peer,transfer] of transfers)if(transfer.head!==keep){transfer.controller.abort();transfers.delete(peer);}
    for(const [id,r] of replies)if(r.head!==keep){replies.delete(id);r.no(Error('Page revision changed'));}
  }
  function clearAssetHints(){
    assetHints.clear();pendingAssetHints.clear();clearTimeout(assetHintTimer);assetHintTimer=undefined;
    negative.clear();clearTimeout(negativeTimer);negativeTimer=undefined;negativeAt=Infinity;
  }
  function shareCopiedAsset(page:PageManifest,hash:string){
    if(!stillReceiving(page)||!o.canServe()||!o.copyIdentity?.()||o.holdBackgroundVideo?.())return;
    if(pendingAssetHints.size>=ASSET_HINT_BATCH)pendingAssetHints.delete(pendingAssetHints.values().next().value!);
    pendingAssetHints.add(hash);
    assetHintTimer??=setTimeout(()=>{
      assetHintTimer=undefined;
      const assets=[...pendingAssetHints];pendingAssetHints.clear();
      if(!stillReceiving(page)||!o.canServe()||!o.copyIdentity?.()||o.holdBackgroundVideo?.())return;
      for(const peer of willing)send(peer,{op:'have',head:page.hash,assets});
    },ASSET_HINT_INTERVAL_MS);
  }
  const live=()=>active&&o.current();
  const send=(peer:string,details:Record<string,unknown>)=>live()&&peers.has(peer)&&o.send(peer,JSON.stringify({type,...details}));
  let cachedHead:PageHead|null=null,headUntil=0,visiblePage:PageManifest|null=null,lastNotification=0;
  let notification:ReturnType<typeof setTimeout>|undefined;
  let latestHead:PageHead|null=null,unavailable:'waiting'|'gone'|undefined;
  function announce(kind:'waiting'|'gone'){
    if(!live()||kind===unavailable)return;
    unavailable=kind;o.unavailable?.(kind);
  }
  let holding:ReturnType<typeof setTimeout>|undefined,holdUntil=0,holdUntilWall=0;
  function clearHold(){
    clearTimeout(holding);holding=undefined;holdUntil=0;holdUntilWall=0;
  }
  function expireHold(){
    if(holding&&(performance.now()>=holdUntil||Date.now()>=holdUntilWall))show(null);
  }
  function isCurrentHead(page:PageHead|null){
    return live()&&!!page&&!!cachedHead&&page.hash===cachedHead.hash&&page.revision===cachedHead.revision;
  }
  function observeHead(next:PageHead|null){
    if(!live())return null;
    // The coordinator can acknowledge a later revision before any peer has sent its signed list.
    // Only an already displayed page gets the grace period. Object service follows the new head immediately.
    if(next&&(!epochHash(next.hash)||!Number.isSafeInteger(next.revision)||next.revision<1||
      next.roomId!==o.roomId||next.sourceKey!==o.sourceKey))next=null;
    if(next&&latestHead){
      const sameRevision=next.revision===latestHead.revision;
      const sameHash=next.hash===latestHead.hash;
      if(next.revision<latestHead.revision||sameRevision!==sameHash)next=null;
    }
    const moved=cachedHead?.hash!==next?.hash;
    if(moved){grants.clear();oversized.clear();clearAssetHints();}
    cachedHead=next;
    if(moved)o.availabilityChanged?.();
    if(next)latestHead=next;
    replaceTransfers(next?.hash);
    if(!next){announce('gone');show(null);}
    else if(isCurrentHead(visiblePage))clearHold();
    else if(visiblePage&&!holding){
      announce('waiting');
      const delay=o.holdMs??4000;
      holdUntil=performance.now()+delay;holdUntilWall=Date.now()+delay;
      holding=setTimeout(()=>show(null),delay);
    }
    return next;
  }
  // One confirmed head is valid for up to two seconds of object service. A new advertised revision bypasses this window.
  function head(fresh=false){
    if(!fresh&&Date.now()<headUntil)return Promise.resolve(cachedHead);
    if(!headFlight)headFlight=o.readHead().then(h=>{
      headUntil=Date.now()+2000;return observeHead(h);
    },error=>{
      headUntil=0;cachedHead=null;grants.clear();clearAssetHints();if(live())o.availabilityChanged?.();
      const status=error?.status;
      if(error instanceof SyntaxError || status>=400&&status<500&&status!==408&&status!==429)observeHead(null);
      else announce('waiting');
      throw error;
    }).finally(()=>{headFlight=undefined;});
    return headFlight;
  }
  async function servingPage(hash?:string){
    if(!live()||!o.canServe())return null;
    const [h,p]=await Promise.all([head(),o.store.readPage(o.roomId)]);
    if(!h||!p||hash&&p.hash!==hash||!await verifyPageManifest(p,o.sourceKey,h)||!isCurrentHead(p)||!o.canServe())return null;
    return p;
  }
  async function offer(peer:string){
    const p=await servingPage();
    if(p&&willing.has(peer))send(peer,{op:'offer',head:p.hash});
  }
  function wantsTarget(page:PageManifest,target:Target){
    return target.kind==='manifest'||page.entries.some(e=>!o.skipEntry?.(e)&&
      (target.kind==='asset'?e.assets?.includes(target.key):e.id===target.key));
  }
  async function material(page:PageManifest,target:Target){
    if(!wantsTarget(page,target))return null;
    if(target.kind==='manifest')return enc.encode(JSON.stringify(page));
    if(target.kind==='post'){
      const entry=page.entries.find(e=>e.id===target.key);
      const bytes=entry&&await o.store.readPost(o.roomId,target.key);
      return bytes&&await pageContentHash(bytes)===entry.hash?bytes:null;
    }
    return page.entries.some(e=>e.assets?.includes(target.key))?o.store.readAsset(o.roomId,target.key):null;
  }
  async function bytesFor(page:PageManifest,target:Target,index:number){
    const all=await material(page,target);
    if(!all||all.length>(target.kind==='manifest'?MANIFEST_LIMIT:LIMIT)||index*CHUNK>=all.length)throw Error('Kept object unavailable');
    const scope=chunkScope(o.roomId,page.hash,target,index);
    return {bytes:seal(all.subarray(index*CHUNK,(index+1)*CHUNK),scope),size:all.length};
  }
  function revokeExpired(){
    const now=Date.now();
    for(const [key,g] of grants)if(g.until<now||!peers.has(g.peer))grants.delete(key);
  }
  const grantKey=(h:string,p?:string)=>p?h+'/'+p:[...grants.keys()].find(k=>k.startsWith(h+'/'))??'';
  function grant(h:string,peer?:string){
    revokeExpired();
    const granted=grants.get(grantKey(h,peer));
    // The peer engine calls this before each piece, including queued sends.
    if(!granted||!live()||!o.canServe()||granted.head!==cachedHead?.hash)return;
    if(o.skipEntry&&visiblePage?.hash===granted.head&&!wantsTarget(visiblePage,granted.target))return;
    return granted;
  }
  async function answer(peer:string,id:number,h:string,t:Target,i:number){
    const n=busy.get(peer)??0;
    if(!willing.has(peer)||!o.canServe()||n>=3||busy.size>=16){send(peer,{op:'unavailable',id});return;}
    busy.set(peer,n+1);
    try{
      const page=await servingPage(h);if(!page)throw Error("Kept page unavailable");
      const {bytes,size}=await bytesFor(page,t,i);
      const d=await o.engine.put({kind:'init',track:'muxed',sequence:i,mediaStartMs:0,durationMs:0,mime:'application/octet-stream',codecConfigId:'kept/1',bytes});
      if(!isCurrentHead(page)||!o.canServe()||!peers.has(peer))return;
      revokeExpired();
      if(grants.size>=256)grants.delete(grants.keys().next().value!);
      grants.set(grantKey(d.infoHash,peer),{peer,head:h,target:t,index:i,descriptor:d,until:Date.now()+GRANT_MS});
      send(peer,{op:'object',id,size,d});
    }catch{send(peer,{op:'unavailable',id});}
    finally{const left=(busy.get(peer)??1)-1;if(left)busy.set(peer,left);else busy.delete(peer);}
  }
  function scheduleNegativeRetry(){
    // Do not postpone an already-due wake merely because another event ran first.
    if(negativeTimer!==undefined&&negativeAt<=Date.now())return;
    const at=negative.next();if(at===negativeAt)return;
    clearTimeout(negativeTimer);negativeTimer=undefined;negativeAt=at;
    if(Number.isFinite(at))negativeTimer=setTimeout(()=>{negativeTimer=undefined;negativeAt=Infinity;if(live())void sync()},Math.max(1,at-Date.now()+1));
  }
  function ask(peer:string,h:string,t:Target,i:number,signal?:AbortSignal):Promise<Chunk>{
    if(signal?.aborted||!live()||!o.canReceive()||cachedHead?.hash!==h)return Promise.reject(Error('Page transfer stopped'));
    const id=++sequence;
    return new Promise<Chunk>((ok,no)=>{
      const dispose=()=>{clearTimeout(timer);replies.delete(id);signal?.removeEventListener('abort',abort);};
      const fail=(error:Error)=>{dispose();no(error);};
      const abort=()=>fail(Error('Page transfer stopped'));
      const timer=setTimeout(()=>fail(Error('Page peer timed out')),12_000);
      replies.set(id,{peer,head:h,ok:c=>{dispose();ok(c);},no:fail});
      signal?.addEventListener('abort',abort,{once:true});
      if(!send(peer,{op:'get',id,head:h,t,i}))fail(Error('Page peer unavailable'));
    });
  }
  async function pull(peer:string,h:string,t:Target,automatic?:BackgroundCopy,attempt?:PartAttempt){
    let out:Uint8Array|undefined;
    const stop=attempt?.signal??automatic?.signal;
    for(let i=0;;i++){
      if(automatic){
        await backgroundSlot(peer);
        if(!automatic.allowed())throw Error('Background transfer stopped');
      }
      if(!canPull(peer,h,t))throw Error('Page transfer stopped');
      let askedAt=Date.now();
      const askChunk=async(requestSignal=stop)=>{
        if(automatic&&negative.remaining(peer,h,t)>0){scheduleNegativeRetry();throw new KeptContentUnavailable()}
        try{const result=await ask(peer,h,t,i,requestSignal);if(negative.available(peer,h,t))scheduleNegativeRetry();return result}
        catch(error){if(automatic&&!requestSignal?.aborted&&error instanceof KeptContentUnavailable){negative.unavailable(peer,h,t);if(t.kind==='asset')assetHints.get(peer)?.delete(t.key);scheduleNegativeRetry()}throw error}
      };
      const {d,size}=await askChunk();
      stop?.throwIfAborted();
      if(cachedHead?.hash!==h)throw Error('Page revision changed');
      if(!validDescriptor(d,i)||!Number.isSafeInteger(size)||size<1||size>(t.kind==='manifest'?MANIFEST_LIMIT:LIMIT)||
        (out&&out.length!==size))throw Error('Invalid kept-object description');
      const scope=chunkScope(o.roomId,h,t,i), expected=Math.min(CHUNK,size-i*CHUNK);
      if(d.lengthBytes!==expected+seal(new Uint8Array(),scope).length)throw Error('Invalid chunk length');
      if(automatic?.space&&size>automatic.space.free){
        oversized.set(automatic.space.sizeKey,size);
        throw Error('Replica budget is full');
      }
      if(i===0)attempt?.admit(size);
      let transfer=transfers.get(peer);
      if(!transfer){transfer={head:h,controller:new AbortController()};transfers.set(peer,transfer);}
      const signal=stop?AbortSignal.any([stop,transfer.controller.signal]):transfer.controller.signal;
      const renewAfterWait=async()=>{
        if(Date.now()-askedAt<GRANT_MS-GRANT_REFRESH_MARGIN_MS)return;
        signal.throwIfAborted();
        if(!canPull(peer,h,t)||automatic&&!automatic.allowed())throw Error('Page transfer stopped');
        askedAt=Date.now();
        // Request a new ordinary grant for the same verified target. This
        // never changes the old grant's expiry or accepts a replacement part.
        const next=await askChunk(signal);
        if(!validDescriptor(next.d,i)||next.size!==size||next.d.infoHash!==d.infoHash||
          next.d.sha256!==d.sha256||next.d.lengthBytes!==d.lengthBytes)throw Error('Kept object changed');
      };
      const received=await o.engine.fetch(d,[peer],signal,undefined,undefined,undefined,{
        expectedManifest:t.kind==='manifest'&&i===0,renewAfterWait,
      });
      signal.throwIfAborted();
      if(!canPull(peer,h,t))throw Error('Page transfer stopped');
      const bytes=unseal(received,scope);
      if(bytes.length!==expected)throw Error('Incomplete kept object');
      out??=new Uint8Array(size);out.set(bytes,i*CHUNK);
      if((i+1)*CHUNK>=size)return out;
    }
  }
  function show(page:PageManifest|null,progress=false){
    if(!live()||page&&!isCurrentHead(page))return;
    clearHold();
    const h=page?.hash??'';
    visiblePage=page;
    const recovered=page&&unavailable;
    if(page)unavailable=undefined;
    if(visible!==h||recovered){visible=h;lastNotification=Date.now();o.changed(page);return;}
    if(!progress||notification)return;
    notification=setTimeout(()=>{notification=undefined;if(isCurrentHead(visiblePage)){lastNotification=Date.now();o.changed(visiblePage);}},Math.max(0,150-(Date.now()-lastNotification)));
  }
  async function transferContent(peer:string,page:PageManifest,target:Target,hash:string,automatic?:BackgroundCopy,attempt?:PartAttempt){
    if(!stillReceiving(page)||!wantsTarget(page,target))throw Error('Page transfer stopped');
    const bytes=await pull(peer,page.hash,target,automatic,attempt);
    await head();
    attempt?.signal.throwIfAborted();
    if(!stillReceiving(page)||automatic&&!automatic.allowed())throw Error('The room has changed');
    try{
      if(automatic&&!automatic.space)await o.store.putReplicaContent(o.roomId,page.hash,hash,bytes,false,true);
      else await o.store.putReplicaContent(o.roomId,page.hash,hash,bytes,!!automatic);
      if(target.kind==='asset'&&stillReceiving(page))o.availabilityChanged?.();
    }catch(error){
      // A deliberate Play can use verified bytes even when a durable archive is full.
      if(automatic||!stillReceiving(page)||!/budget is full/i.test(String(error))||await pageContentHash(bytes)!==hash)throw error;
    }
    attempt?.signal.throwIfAborted();
    if(!stillReceiving(page))throw Error('The room has changed');
    show(page,true);
    return bytes;
  }
  const receiving=new Map<string,{work:Promise<Uint8Array>;background:boolean}>();
  function receiveContent(peer:string,page:PageManifest,target:Target,hash:string,automatic?:BackgroundCopy):Promise<Uint8Array>{
    const key=JSON.stringify([peer,page.hash,hash]);
    const existing=receiving.get(key);
    if(existing){
      if(automatic||!existing.background)return existing.work;
      // Join a transfer already in progress. If it only failed because it was automatic, retry with the user's priority.
      return existing.work.catch(()=>{
        if(!stillReceiving(page)||!canPull(peer,page.hash,target))throw Error('Page transfer stopped');
        return receiveContent(peer,page,target,hash);
      });
    }
    const pending=transferContent(peer,page,target,hash,automatic).finally(()=>receiving.delete(key));
    receiving.set(key,{work:pending,background:!!automatic});
    return pending;
  }
  async function loadManifest(peer:string,h:string){
    const publicHead=await head(cachedHead?.hash!==h);
    if(!publicHead||publicHead.hash!==h||!live()||!o.canReceive())return;
    let page=await o.store.readPage(o.roomId);
    if(!page||!await verifyPageManifest(page,o.sourceKey,publicHead)){
      if(!isCurrentHead(publicHead))return;
      const wire=await pull(peer,h,{kind:'manifest',key:''});
      page=JSON.parse(dec.decode(wire)) as PageManifest;
      if(page.roomId!==o.roomId||!await verifyPageManifest(page,o.sourceKey,publicHead))throw Error('Untrusted page');
      const confirmed=await head(true);
      if(!confirmed||!await verifyPageManifest(page,o.sourceKey,confirmed)||!isCurrentHead(page)||!o.canReceive())throw Error('Page moved');
      await o.store.prepareReplica(o.sourceKey,page,confirmed);
    }
    if(!stillReceiving(page))return;
    show(page);
    return page;
  }
  function suppliers(hash:string){
    return [...offers].filter(([peer,h])=>peers.has(peer)&&h===hash).map(([peer])=>peer);
  }
  function contentSuppliers(hash:string){
    const offered=suppliers(hash),owner=ownerSupplier();
    return owner&&!offered.includes(owner)?[...offered,owner]:offered;
  }
  async function fetchPageAssets<T>(request:SwarmOptions<T>){
    // An offer means the peer has the current signed page, not each asset.
    // Keep the usual order and parallelism, then try the authenticated owner
    // for missing assets that pass did not ask it for.
    const ownerAttempts=new Map<string,Set<string>>();
    const now=o.engine.bulkClock;
    const first=await fetchParts({now,...request,fetch(peer,hash,signal,receiving){
      if(readyOwner(peer)){
        let attempted=ownerAttempts.get(peer);
        if(!attempted){attempted=new Set();ownerAttempts.set(peer,attempted);}
        attempted.add(hash);
      }
      return request.fetch(peer,hash,signal,receiving);
    }});
    const owner=ownerSupplier();
    if(!first.missing.length||!owner||request.signal?.aborted||request.live?.()===false||request.mayStart?.()===false)return first;
    const attempted=ownerAttempts.get(owner);
    const fallback=first.missing.filter(hash=>!attempted?.has(hash));
    if(!fallback.length)return first;
    const last=await fetchParts({now,...request,parts:fallback,suppliers:()=>readyOwner(owner)?[owner]:[]});
    for(const [hash,bytes] of last.parts)first.parts.set(hash,bytes);
    return {parts:first.parts,missing:first.missing.filter(hash=>!first.parts.has(hash))};
  }
  // Foreground playback can cancel automatic media without aborting unrelated room traffic.
  // A canceled attempt keeps its supplier slot until the peer engine unwinds.
  function transferPart(peer:string,page:PageManifest,hash:string,signal:AbortSignal,admit:PartAttempt['admit'],automatic?:BackgroundCopy){
    const previous=partQueue.get(peer);
    const work=Promise.resolve(previous).catch(()=>{}).then(()=>{
      signal.throwIfAborted();
      return transferContent(peer,page,{kind:'asset',key:hash},hash,automatic,{signal,admit});
    });
    partQueue.set(peer,work);
    return work.finally(()=>{if(partQueue.get(peer)===work)partQueue.delete(peer);});
  }
  async function copyMissing(page:PageManifest,signal:AbortSignal,pinned=false){
    const wants=(entry:PageEntry)=>!o.skipEntry?.(entry)&&(!pinned||o.keepEntry?.(entry)===true);
    const entries=page.entries.filter(wants).reverse();
    if(!entries.length)return;
    const held=await o.store.heldContent(o.roomId);
    let free=(await o.store.status()).freeBytes;
    const slow=new Set<string>();
    const current=()=>!signal.aborted&&stillReceiving(page);
    const hasSpace=()=>current()&&(pinned||free>0);
    async function copyPost(entry:PageEntry){
      if(!hasSpace()||held.has(entry.hash))return;
      const allowed=()=>current()&&wants(entry);
      for(const peer of contentSuppliers(page.hash)){
        const sizeKey=JSON.stringify([peer,entry.hash]);
        if(!allowed()||slow.has(peer)||!pinned&&(oversized.get(sizeKey)??0)>free)continue;
        try{
          const bytes=await receiveContent(peer,page,{kind:'post',key:entry.id},entry.hash,{allowed,signal,space:pinned?undefined:{free,sizeKey}});
          held.add(entry.hash);free=Math.max(0,free-bytes.length);
          break;
        }catch(error){if(String(error).includes('timed out'))slow.add(peer);}
      }
    }
    const picture=(entry:PageEntry)=>entry.kind==='photo'||entry.kind==='image';
    const full=()=>o.fullReplica?.()===true;
    const allowsMedia=(entry:PageEntry)=>current()&&wants(entry)&&(pinned||full()||o.automaticAsset?.(entry)!==false);
    // Pressure gates new automatic parts. The peer engine pauses admitted
    // bytes and retains their progress while the signed page stays current.
    const mayStartMedia=(entry:PageEntry)=>allowsMedia(entry)&&(pinned||
      ((entry.kind!=='clip'||!o.holdBackgroundVideo?.())&&(full()||!o.holdBackgroundMedia?.())));
    async function copyMedia(entry:PageEntry){
      if(!hasSpace())return false;
      const allowed=()=>allowsMedia(entry);
      const mayStart=()=>mayStartMedia(entry);
      const copyPeer=o.copyIdentity?.()??'';
      const coldClip=entry.kind==='clip'&&!pinned&&!!copyPeer;
      const assets=entry.assets??[];
      const ordered=coldClip?rotateClipParts(assets,copyPeer):assets;
      const wanted=ordered.filter(hash=>!held.has(hash));
      if(!wanted.length||!mayStart())return false;
      await fetchPageAssets({parts:wanted,signal,subscribe,live:allowed,mayStart,
        suppliers:()=>suppliers(page.hash).filter(peer=>!slow.has(peer)),
        hasPart:coldClip?(peer,hash)=>assetHints.get(peer)?.has(hash)===true:undefined,
        async fetch(peer,hash,attempt,receiving){
          const sizeKey=JSON.stringify([peer,hash]);
          if(!pinned&&(oversized.get(sizeKey)??0)>free)throw Error('Replica budget is full');
          let reserved=0;
          try{
            await transferPart(peer,page,hash,attempt,size=>{
              receiving();
              if(!pinned){
                if(size>free)throw Error('Replica budget is full');
                free-=size;reserved=size;
              }
            },{allowed,signal,space:pinned?undefined:{free,sizeKey}});
            if(!held.has(hash)){held.add(hash);reserved=0;if(coldClip)shareCopiedAsset(page,hash);}
          }catch(error){
            if(!attempt.aborted&&coldClip)assetHints.get(peer)?.delete(hash);
            if(String(error).includes('timed out'))slow.add(peer);throw error;
          }
          finally{free+=reserved;}
        }});
      return true;
    }
    // A waiting clip or audio envelope can delay an otherwise available still.
    // Give one single-asset photo a turn after text when the live link has room.
    const hasPendingMediaPost=entries.some(e=>(e.kind==='clip'||e.kind==='audio')&&e.assets?.length&&!held.has(e.hash));
    const earlyPhoto=!pinned&&hasPendingMediaPost&&!o.holdBackgroundMedia?.()
      ?entries.find(e=>picture(e)&&e.assets?.length===1&&!held.has(e.assets[0])&&mayStartMedia(e))
      :undefined;
    let triedPhoto=false;
    if(earlyPhoto){
      for(const entry of entries)if(!entry.assets?.length)await copyPost(entry);
      await copyPost(earlyPhoto);
      if(!o.holdBackgroundMedia?.())triedPhoto=await copyMedia(earlyPhoto);
    }
    for(const entry of entries){
      if(!hasSpace())return;
      if(!earlyPhoto||(entry!==earlyPhoto&&entry.assets?.length))await copyPost(entry);
    }
    const media=[...entries.filter(picture),...entries.filter(e=>e.kind==='audio'),...entries.filter(e=>!picture(e)&&e.kind!=='audio')];
    for(const entry of media){
      if(!hasSpace())return;
      if(!triedPhoto||entry!==earlyPhoto)await copyMedia(entry);
    }
  }
  /** Read one signed file, retaining its signed part order including repeated parts. */
  async function onDemandParts(hashes:readonly string[],requested?:AbortSignal){
    if(requested?.aborted)return null;
    foreground?.abort();
    const job=new AbortController();
    foreground=job;
    const signal=requested?AbortSignal.any([job.signal,requested]):job.signal;
    try{
      const page=visiblePage;
      if(signal.aborted||!page||!stillReceiving(page))return null;
      const includes=()=>page.entries.some(e=>!o.skipEntry?.(e)&&e.assets?.length===hashes.length&&e.assets.every((hash,i)=>hash===hashes[i]));
      if(!includes())return null;
      const count=new Map<string,number>();
      for(const hash of hashes)count.set(hash,(count.get(hash)??0)+1);
      const found=new Map<string,Uint8Array>();
      const held=await o.store.heldContent(o.roomId,[...count.keys()]);
      let remaining=LIMIT;
      for(const [hash,copies] of count){
        if(signal.aborted||!stillReceiving(page))return null;
        if(!held.has(hash))continue;
        const local=await o.store.readAsset(o.roomId,hash);
        if(!local)continue;
        remaining-=local.length*copies;
        if(remaining<0)return null;
        found.set(hash,local);
      }
      const wanted=[...count.keys()].filter(hash=>!found.has(hash));
      if(wanted.length){
        background?.abort();
        await head();
        if(signal.aborted||!stillReceiving(page))return null;
        // A hedge for the same hash and length reserves the same logical file bytes.
        // The scheduler independently limits the number of buffers in flight.
        const reservations=new Map<string,{cost:number;claims:number}>();
        const fetched=await fetchPageAssets({parts:wanted,signal,subscribe,
          suppliers:()=>suppliers(page.hash),live:()=>stillReceiving(page)&&includes(),
          async fetch(peer,hash,attempt){
            let key:string|undefined;
            try{
              return await transferPart(peer,page,hash,attempt,size=>{
                const next=hash+':'+size;
                const reserved=reservations.get(next);
                const cost=size*count.get(hash)!;
                if(!reserved&&cost>remaining)throw Error('Saved media is too large');
                if(reserved)reserved.claims++;
                else{remaining-=cost;reservations.set(next,{cost,claims:1});}
                key=next;
              });
            }catch(error){
              const reserved=key&&reservations.get(key);
              if(reserved&&--reserved.claims===0){reservations.delete(key!);remaining+=reserved.cost;}
              throw error;
            }
          }});
        if(fetched.missing.length)return null;
        for(const [hash,bytes] of fetched.parts)found.set(hash,bytes);
      }
      return signal.aborted||!stillReceiving(page)||!includes()?null:hashes.map(hash=>found.get(hash)!);
    }finally{
      if(foreground===job){foreground=undefined;void sync();}
    }
  }
  async function onDemand(target:Target,hash:string){
    const h=await head(),page=await o.store.readPage(o.roomId);
    if(!h||!page||!await verifyPageManifest(page,o.sourceKey,h)||!stillReceiving(page))return null;
    if(!wantsTarget(page,target)||target.kind==='post'&&!page.entries.some(e=>e.id===target.key&&e.hash===hash))return null;
    const mayRead=()=>stillReceiving(page)&&wantsTarget(page,target);
    const local=await (target.kind==='asset'?o.store.readAsset(o.roomId,hash):o.store.readPost(o.roomId,target.key));
    if(!mayRead())return null;
    if(local)return local;
    for(const peer of contentSuppliers(page.hash)){
      if(!mayRead())return null;
      try{const received=await receiveContent(peer,page,target,hash);return mayRead()?received:null;}
      catch{/* Try another current peer. */}
    }
    return null;
  }
  let retryTimer:ReturnType<typeof setTimeout>|undefined,retryRequested=false;
  async function sync(){
    if(!live()||!o.canReceive()||foreground)return;
    if(downloading){retryRequested=true;return;}
    if(nextRetry>Date.now()){
      if(!retryTimer)retryTimer=setTimeout(()=>{retryTimer=undefined;void sync();},nextRetry-Date.now()+1);
      return;
    }
    downloading=true;
    const job=new AbortController();background=job;
    try{
      for(const [peer,h] of offers){
        if(job.signal.aborted)break;
        try{
          const page=await loadManifest(peer,h);
          if(page){
            if(!job.signal.aborted&&o.keepEntry)await copyMissing(page,job.signal,true);
            if(!job.signal.aborted)await copyMissing(page,job.signal);
            return;
          }
        }catch{/* Another peer may have the manifest. */}
      }
      // A previously verified local page can still need the owner's assets,
      // even when none of the connected peers re-advertised that page.
      if(!job.signal.aborted&&ownerSupplier()){
        try{
          const page=await o.store.readPage(o.roomId);
          const confirmed=page&&await head(true);
          if(page&&confirmed&&await verifyPageManifest(page,o.sourceKey,confirmed)&&stillReceiving(page)){
            show(page);
            if(!job.signal.aborted&&o.keepEntry)await copyMissing(page,job.signal,true);
            if(!job.signal.aborted)await copyMissing(page,job.signal);
          }
        }catch{/* Retry through the normal page refresh. */}
      }
    }finally{
      background=undefined;downloading=false;nextRetry=Date.now()+500;
      if(retryRequested){retryRequested=false;void sync();}
    }
  }
  let announcedTimer:ReturnType<typeof setTimeout>|undefined,lastCheck=0;
  function checkAnnounced(){
    if(announcedTimer)return;
    announcedTimer=setTimeout(()=>{
      announcedTimer=undefined;lastCheck=Date.now();
      void head(true).then(h=>{
        if(h&&isCurrentHead(h)&&visiblePage?.hash!==h.hash&&[...offers.values()].includes(h.hash))void sync();
      }).catch(()=>{});
    },Math.max(0,350-(Date.now()-lastCheck)));
  }
  function ready(peer:string){peers.add(peer);send(peer,{op:'hello'});}
  function forget(peer:string){
    answered.delete(peer);peers.delete(peer);willing.delete(peer);assetHints.delete(peer);negative.forget(peer);scheduleNegativeRetry();const wasOffering=offers.delete(peer);rates.delete(peer);backgroundRate.delete(peer);
    transfers.get(peer)?.controller.abort();transfers.delete(peer);
    if(live()&&wasOffering){supplierChanged();o.availabilityChanged?.();}
    for(const [id,r] of replies)if(r.peer===peer){replies.delete(id);r.no(Error('Page peer left'));}
    revokeExpired();
  }
  function receive(peer:string,raw:string){
    if(!live()||!peers.has(peer)||typeof raw!=='string'||raw.length>2048||!raw.includes(type))return false;
    let m;try{m=JSON.parse(raw);}catch{return false;}
    if(m?.type!==type)return false;
    const now=Date.now(),rate=rates.get(peer);
    if(!rate||now-rate.start>=1000)rates.set(peer,{start:now,n:1});else if(++rate.n>64)return true;
    // An ordinary reader confirms only the signed revision it actually has.
    // This exchanges no invitation, content, admission rights or stored data.
    if(m.op==='visit'||m.op==='visited'){
      if(!willing.has(peer)||!o.channelOpen?.(peer)||!isCurrentHead(visiblePage)||visiblePage?.hash!==m.head||
         !epochHash(m.head)||typeof m.id!=='string'||!/^[0-9a-f-]{36}$/.test(m.id))return true;
      if(m.op==='visited')o.visitorReply?.(peer,m.head,m.id);
      else if(o.reading?.()&&o.canReceive()){
        const at=answered.get(peer);
        if(at!==undefined&&at<=now&&now-at<1500)return true;
        answered.set(peer,now);
        send(peer,{op:'visited',head:m.head,id:m.id});
      }
      return true;
    }
    if(m.op==='stored'){
      const copy=readReceipt(m);
      if(copy&&copy.head===cachedHead?.hash)o.receipt?.(peer,copy);
      return true;
    }
    if(m.op==='hello'){
      const first=!willing.has(peer);willing.add(peer);
      if(first){send(peer,{op:'hello'});if(readyOwner(peer))void sync();}
      void offer(peer).catch(()=>{});
    }
    if(m.op==='offer'&&epochHash(m.head)){
      // A reader can replace its local replica while the peer connection stays open.
      // An offer shows that the peer supports replicas, even if it has already said hello.
      willing.add(peer);
      const old=offers.get(peer);
      offers.set(peer,m.head);
      if(old!==m.head){assetHints.delete(peer);supplierChanged();o.availabilityChanged?.();}
      if(old!==m.head||!visiblePage){
        if(downloading&&m.head!==cachedHead?.hash)checkAnnounced();
        else void sync();
      }
    }
    if(m.op==='withdraw'&&offers.get(peer)===m.head&&offers.delete(peer)){assetHints.delete(peer);supplierChanged();o.availabilityChanged?.();}
    // A hint is optional and only informs this revision's automatic scheduler.
    // All content still goes through the existing signed manifest and hash checks.
    if(m.op==='have'&&cachedHead?.hash===m.head&&offers.get(peer)===m.head&&Array.isArray(m.assets)&&m.assets.length<=ASSET_HINT_BATCH){
      const hints=assetHints.get(peer)??new Set<string>();
      let changed=false;
      for(const hash of m.assets){
        if(!epochHash(hash)||hints.has(hash))continue;
        if(negative.hinted(peer,m.head,hash))scheduleNegativeRetry();
        if(hints.size>=ASSET_HINTS_PER_PEER)hints.delete(hints.values().next().value!);
        hints.add(hash);changed=true;
      }
      if(changed){assetHints.set(peer,hints);if(!o.holdBackgroundVideo?.())supplierChanged();}
    }
    if(m.op==='get'&&Number.isSafeInteger(m.id)&&epochHash(m.head)&&validTarget(m.t)&&Number.isSafeInteger(m.i)&&m.i>=0&&m.i<LIMIT/CHUNK){
      void answer(peer,m.id,m.head,m.t,m.i).catch(()=>{});
    }
    if(m.op==='unavailable'){const r=replies.get(m.id);if(r?.peer===peer){replies.delete(m.id);r.no(new KeptContentUnavailable());}}
    if(m.op==='object'){const r=replies.get(m.id);if(r?.peer===peer){replies.delete(m.id);r.ok({d:m.d,size:m.size});}}
    return true;
  }
  async function refresh(){
    if(!live())return;
    const h=await head(true),p=await o.store.readPage(o.roomId);
    if(!live())return;
    if(p&&h&&await verifyPageManifest(p,o.sourceKey,h)&&isCurrentHead(p)){
      show(p,true);
      const op=o.canServe()?'offer':'withdraw';
      for(const id of willing)send(id,{op,head:p.hash});
      for(const id of peers)if(o.isOwnerPeer?.(id)&&!willing.has(id))send(id,{op:'hello'});
    }
    else{for(const id of peers)send(id,{op:'hello'});}
    await sync();
  }
  // A failed check leaves the last confirmed page on screen: nothing has said it was replaced.
  const timer=setInterval(()=>{void refresh().catch(()=>{});},20_000);
  const doc=globalThis.document;
  doc?.addEventListener('visibilitychange',expireHold);
  doc?.defaultView?.addEventListener('pageshow',expireHold);
  return {ready,forget,receive,refresh,isCurrentHead,
    probeVisitor(peer:string,head:string,id:string){
      return willing.has(peer)&&!!o.channelOpen?.(peer)&&o.canServe()&&isCurrentHead(visiblePage)&&
        visiblePage?.hash===head&&send(peer,{op:'visit',head,id});
    },
    receipt(copy:RoomCopy){
      if(copy.head!==cachedHead?.hash)return;
      for(const peer of willing)if(o.isOwnerPeer?.(peer))send(peer,{op:'stored',...copy});
    },
    deliveryChanged(){supplierChanged();void sync();},
    choicesChanged(){background?.abort();void sync();},
    requestAsset:(hash:string)=>onDemand({kind:'asset',key:hash},hash),requestAssets:onDemandParts,
    /** A peer offers the current page. A particular file may be held by a different peer. */
    reachable:()=>isCurrentHead(visiblePage)&&[...offers].some(([peer,offer])=>peers.has(peer)&&offer===visiblePage!.hash),
    async requestPost(id:string){const e=visiblePage?.entries.find(e=>e.id===id);return e?onDemand({kind:'post',key:id},e.hash):null;},
    canServeHash:(h:string,p?:string)=>!!grant(h,p),
    async authorizeObject(h:string,p?:string){const g=grant(h,p);return !!(g&&await servingPage(g.head)&&grant(h,p));},
    async loadObject(h:string,p?:string){
      const g=grant(h,p);if(!g)return;
      const page=await servingPage(g.head);if(!page)return;
      const {bytes}=await bytesFor(page,g.target,g.index);
      if(await pageContentHash(bytes)!==g.descriptor.sha256||!grant(h,p))return;
      return {descriptor:g.descriptor,bytes};
    },
    close(){
      active=false;background?.abort();foreground?.abort();doc?.removeEventListener('visibilitychange',expireHold);doc?.defaultView?.removeEventListener('pageshow',expireHold);
      clearHold();clearAssetHints();clearTimeout(notification);clearTimeout(retryTimer);clearTimeout(announcedTimer);clearInterval(timer);
      replaceTransfers();for(const peer of peers)forget(peer);grants.clear();
    }};
}

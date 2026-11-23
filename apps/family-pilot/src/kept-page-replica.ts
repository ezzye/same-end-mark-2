import {pageContentHash,verifyPageManifest,type PageEntry,type PageHead,type PageManifest} from '../page-manifest.mjs';
import type {ObjectDescriptor} from './contracts';
import type {ObjectEngine} from './current-engine';
import type {PageStore} from './kept-page-store';
import {CHUNK,LIMIT,MANIFEST_LIMIT,chunkScope,seal,unseal,validDescriptor,validTarget,type Target} from './kept-page-replica-wire';

type Options={roomId:string;sourceKey:string;engine:ObjectEngine;store:PageStore;readHead:()=>Promise<PageHead|null>;
  fullReplica?:()=>boolean;holdMs?:number;canServe:()=>boolean;canReceive:()=>boolean;current:()=>boolean;send:(peer:string,raw:string)=>boolean;changed:(page:PageManifest|null)=>void};
type Chunk={d:ObjectDescriptor;size:number};
type Grant={peer:string;head:string;target:Target;index:number;descriptor:ObjectDescriptor;until:number};
const type='kept-page/1',epochHash=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
export type PageReplica=ReturnType<typeof createKeptPageReplica>;
export function createKeptPageReplica(o:Options) {
  const peers=new Set<string>(),willing=new Set<string>(),busy=new Map<string,number>();
  const grants=new Map<string,Grant>(),offers=new Map<string,string>(),rates=new Map<string,{start:number;n:number}>();
  const replies=new Map<number,{peer:string;head:string;ok:(c:Chunk)=>void;no:(e:Error)=>void}>();
  let active=true,sequence=0,downloading=false,nextRetry=0,visible:string|undefined,headFlight:Promise<PageHead|null>|undefined;
  const transfers=new Map<string,AbortController>();
  function replaceTransfers(keep?:string){
    for(const [hash,controller] of transfers)if(hash!==keep){controller.abort();transfers.delete(hash);}
    for(const [id,r] of replies)if(r.head!==keep){replies.delete(id);r.no(Error('Page revision changed'));}
  }
  const live=()=>active&&o.current();
  const send=(peer:string,details:Record<string,unknown>)=>live()&&peers.has(peer)&&o.send(peer,JSON.stringify({type,...details}));
  let cachedHead:PageHead|null=null,headUntil=0,visiblePage:PageManifest|null=null,lastNotification=0;
  let notification:ReturnType<typeof setTimeout>|undefined;
  let latestHead:PageHead|null=null;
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
    if(cachedHead?.hash!==next?.hash)grants.clear();
    cachedHead=next;
    if(next)latestHead=next;
    replaceTransfers(next?.hash);
    if(!next)show(null);
    else if(isCurrentHead(visiblePage))clearHold();
    else if(visiblePage&&!holding){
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
      headUntil=0;cachedHead=null;grants.clear();
      const status=error?.status;
      if(error instanceof SyntaxError || status>=400&&status<500&&status!==408&&status!==429)observeHead(null);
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
  async function material(page:PageManifest,target:Target){
    if(target.kind==='manifest')return enc.encode(JSON.stringify(page));
    if(target.kind==='post')return o.store.readPost(o.roomId,target.key);
    return o.store.readAsset(o.roomId,target.key);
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
    return live()&&o.canServe()&&granted?.head===cachedHead?.hash ? granted : undefined;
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
      grants.set(grantKey(d.infoHash,peer),{peer,head:h,target:t,index:i,descriptor:d,until:Date.now()+30_000});
      send(peer,{op:'object',id,size,d});
    }catch{send(peer,{op:'unavailable',id});}
    finally{const left=(busy.get(peer)??1)-1;if(left)busy.set(peer,left);else busy.delete(peer);}
  }
  function ask(peer:string,h:string,t:Target,i:number):Promise<Chunk>{
    if(!live()||!o.canReceive()||cachedHead?.hash!==h)return Promise.reject(Error('Page transfer stopped'));
    const id=++sequence;
    return new Promise<Chunk>((ok,no)=>{
      const timer=setTimeout(()=>{replies.delete(id);no(Error('Page peer timed out'));},12_000);
      replies.set(id,{peer,head:h,ok:c=>{clearTimeout(timer);ok(c);},no:e=>{clearTimeout(timer);no(e);}});
      if(!send(peer,{op:'get',id,head:h,t,i})){clearTimeout(timer);replies.delete(id);no(Error('Page peer unavailable'));}
    });
  }
  async function pull(peer:string,h:string,t:Target){
    let out:Uint8Array|undefined;
    for(let i=0;;i++){
      const {d,size}=await ask(peer,h,t,i);
      if(cachedHead?.hash!==h)throw Error('Page revision changed');
      if(!validDescriptor(d,i)||!Number.isSafeInteger(size)||size<1||size>(t.kind==='manifest'?MANIFEST_LIMIT:LIMIT)||
        (out&&out.length!==size))throw Error('Invalid kept-object description');
      const scope=chunkScope(o.roomId,h,t,i), expected=Math.min(CHUNK,size-i*CHUNK);
      if(d.lengthBytes!==expected+seal(new Uint8Array(),scope).length)throw Error('Invalid chunk length');
      let transfer=transfers.get(h);
      if(!transfer){transfer=new AbortController();transfers.set(h,transfer);}
      const received=await o.engine.fetch(d,[peer],transfer.signal);
      if(!live()||!o.canReceive()||!peers.has(peer)||offers.get(peer)!==h||cachedHead?.hash!==h)throw Error('Page transfer stopped');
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
    if(visible!==h){visible=h;lastNotification=Date.now();o.changed(page);return;}
    if(!progress||notification)return;
    notification=setTimeout(()=>{notification=undefined;if(isCurrentHead(visiblePage)){lastNotification=Date.now();o.changed(visiblePage);}},Math.max(0,150-(Date.now()-lastNotification)));
  }
  async function copyOne(peer:string,page:PageManifest,t:Target,hash:string){
    if(await o.store.hasContent(o.roomId,hash))return;
    const bytes=await pull(peer,page.hash,t);
    if(!live()||!o.canReceive())throw Error('Transfer stopped');
    const confirmed=await head();
    if(!confirmed||!isCurrentHead(page)||!o.canReceive())throw Error('The room has changed');
    await o.store.putReplicaContent(o.roomId,page.hash,hash,bytes);
    show(page,true);
  }
  async function copy(peer:string,h:string){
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
    if(!isCurrentHead(page)||!o.canReceive())return;
    show(page);
    const newest=[...page.entries].reverse(),full=()=>Boolean(o.fullReplica?.());
    const recent=full()?newest:newest.slice(0,160);
    const preferNewHead=()=>!live()||!o.canReceive()||offers.get(peer)!==h;
    for(const entry of recent){
      if(preferNewHead())return;
      await copyOne(peer,page,{kind:'post',key:entry.id},entry.hash);
    }
    // Everything on the page reaches a reader in the end: pictures first, then sound, then video, newest first.
    // A reader who is not keeping a full copy stops while there is still room, so nothing already held is pushed out.
    const picture=(e:PageEntry)=>e.kind==='photo'||e.kind==='image';
    const pool=full()?newest:recent;
    const media=[...pool.filter(picture),...pool.filter(e=>e.kind==='audio'),...pool.filter(e=>!picture(e)&&e.kind!=='audio')];
    for(const e of media)for(const hash of e.assets??[]){
      if(preferNewHead())return;
      if(!full()&&!picture(e)&&!await o.store.hasContent(o.roomId,hash)&&(await o.store.status()).freeBytes<2*CHUNK)return;
      await copyOne(peer,page,{kind:'asset',key:hash},hash);
    }
  }
  async function onDemand(target:Target,hash:string){
    const h=await head(),p=await o.store.readPage(o.roomId);
    if(!live()||!o.canReceive()||!p||!h||!await verifyPageManifest(p,o.sourceKey,h))return null;
    if(target.kind==='asset'?!p.entries.some(e=>e.assets?.includes(hash)):!p.entries.some(e=>e.id===target.key&&e.hash===hash))return null;
    for(const [peer,offer] of offers)if(offer===p.hash)try{await copyOne(peer,p,target,hash);break;}catch{/* Try a second holder. */}
    const bytes=await (target.kind==='asset'?o.store.readAsset(o.roomId,hash):o.store.readPost(o.roomId,target.key));
    return isCurrentHead(p)&&o.canReceive()?bytes:null;
  }
  let retryTimer:ReturnType<typeof setTimeout>|undefined,retryRequested=false;
  async function sync(){
    if(!live()||!o.canReceive())return;
    if(downloading){retryRequested=true;return;}
    if(nextRetry>Date.now()){
      if(!retryTimer)retryTimer=setTimeout(()=>{retryTimer=undefined;void sync();},nextRetry-Date.now()+1);
      return;
    }
    downloading=true;
    try{
      for(const [peer,h] of offers){
        try{await copy(peer,h);if(visible===h && offers.get(peer)===h)break;}catch{/* Next peer can complete the verified sparse copy. */}
      }
    }finally{
      downloading=false;nextRetry=Date.now()+500;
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
    peers.delete(peer);willing.delete(peer);offers.delete(peer);rates.delete(peer);
    for(const [id,r] of replies)if(r.peer===peer){replies.delete(id);r.no(Error('Page peer left'));}
    revokeExpired();
  }
  function receive(peer:string,raw:string){
    if(!live()||!peers.has(peer)||typeof raw!=='string'||raw.length>2048||!raw.includes(type))return false;
    let m;try{m=JSON.parse(raw);}catch{return false;}
    if(m?.type!==type)return false;
    const now=Date.now(),rate=rates.get(peer);
    if(!rate||now-rate.start>=1000)rates.set(peer,{start:now,n:1});else if(++rate.n>64)return true;
    if(m.op==='hello'){const first=!willing.has(peer);willing.add(peer);if(first)send(peer,{op:'hello'});void offer(peer).catch(()=>{});}
    if(m.op==='offer'&&willing.has(peer)&&epochHash(m.head)){const old=offers.get(peer);offers.set(peer,m.head);if(old!==m.head||!visiblePage){
      if(downloading&&m.head!==cachedHead?.hash)checkAnnounced();
      else void sync();
    }}
    if(m.op==='get'&&Number.isSafeInteger(m.id)&&epochHash(m.head)&&validTarget(m.t)&&Number.isSafeInteger(m.i)&&m.i>=0&&m.i<LIMIT/CHUNK){
      void answer(peer,m.id,m.head,m.t,m.i).catch(()=>{});
    }
    if(m.op==='unavailable'){const r=replies.get(m.id);if(r?.peer===peer){replies.delete(m.id);r.no(Error('Kept content unavailable'));}}
    if(m.op==='object'){const r=replies.get(m.id);if(r?.peer===peer){replies.delete(m.id);r.ok({d:m.d,size:m.size});}}
    return true;
  }
  async function refresh(){
    if(!live())return;
    const h=await head(true),p=await o.store.readPage(o.roomId);
    if(!live())return;
    if(p&&h&&await verifyPageManifest(p,o.sourceKey,h)&&isCurrentHead(p)){show(p);if(o.canServe())for(const id of willing)send(id,{op:'offer',head:p.hash});}
    else{for(const id of peers)send(id,{op:'hello'});}
    await sync();
  }
  // A failed check leaves the last confirmed page on screen: nothing has said it was replaced.
  const timer=setInterval(()=>{void refresh().catch(()=>{});},20_000);
  const doc=globalThis.document;
  doc?.addEventListener('visibilitychange',expireHold);
  doc?.defaultView?.addEventListener('pageshow',expireHold);
  return {ready,forget,receive,refresh,isCurrentHead,
    requestAsset:(hash:string)=>onDemand({kind:'asset',key:hash},hash),
    /** True when a connected peer is offering the page on screen, so a missing file can be fetched now. */
    reachable:()=>!!visiblePage&&[...offers].some(([peer,offer])=>peers.has(peer)&&offer===visiblePage!.hash),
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
      active=false;doc?.removeEventListener('visibilitychange',expireHold);doc?.defaultView?.removeEventListener('pageshow',expireHold);
      clearHold();clearTimeout(notification);clearTimeout(retryTimer);clearTimeout(announcedTimer);clearInterval(timer);
      replaceTransfers();for(const peer of peers)forget(peer);grants.clear();
    }};
}

import type {AdaptiveDeliveryPolicy} from './adaptive-delivery';
import {stillId,CLIP_STILL_MAX_BYTES,type ClipStillCard} from './clip-still-contract';
import {CLIP_ROOM_CARD_LIMIT} from './clip-policy';
import {validateClipJpeg} from './clip-jpeg';

type Picture={url:string;width:number;height:number};
type Context={cards:()=>ClipStillCard[];available:(id:string)=>number;has:(id:string)=>boolean;download:(id:string,signal:AbortSignal,localOnly?:boolean)=>Promise<Uint8Array>;delivery?:()=>AdaptiveDeliveryPolicy|undefined;current:()=>boolean;holdRemoteAutomatic?:()=>boolean;changed:()=>void;status:(text:string)=>void};
type Pending={id:string;resolve:()=>void};
type Cached={cardKey:string;picture:Picture};
// Give previously waiting available pictures a turn without bypassing delivery admission.
const AUTO_PICTURE_AGING_MS=30_000;

/** Locally downloaded P2P pictures only. Automatic loading starts disabled. */
export function createClipPictureViewer(ctx:Context) {
  let auto=false, suspended=false, replayTarget:string|undefined, generation=0, scheduled=false, workBusy=false;
  let active:{id:string;kind:'manual'|'auto';abort:AbortController}|undefined;
  let pending:Pending|undefined;
  let retryTimer:ReturnType<typeof setTimeout>|undefined, retryDue=Infinity;
  const mono=()=>performance.now();
  const cache=new Map<string,Cached>();
  const failed=new Map<string,{signature:string;availability:number;next:number;attempt:number}>();
  const waitingSince=new Map<string,{signature:string;at:number}>();
  const key=(card:ClipStillCard)=>JSON.stringify(card);
  const cards=()=>ctx.cards().filter(c=>c.expiresAtMs>Date.now()).sort((a,b)=>b.issuedAtMs-a.issuedAtMs);
  // Match the validated room still limits, including a worst-case decoded pixel bound.
  const fits=(c:ClipStillCard)=>Number.isInteger(c.width)&&c.width>0&&c.width<=640&&Number.isInteger(c.height)&&c.height>0&&c.height<=360&&Number.isInteger(c.imageDescriptor.lengthBytes)&&c.imageDescriptor.lengthBytes>0&&c.imageDescriptor.lengthBytes<=CLIP_STILL_MAX_BYTES;
  const cardFor=(id:string)=>cards().find(c=>stillId(c)===id);
  const usable=(id:string)=>ctx.has(id)||ctx.available(id)>0;
  const availability=(id:string)=>(ctx.has(id)?1000000:0)+Math.max(0,ctx.available(id));
  function revoke(id:string){const item=cache.get(id);if(item){cache.delete(id);URL.revokeObjectURL(item.picture.url)}}
  function prune() {
    const list=cards();
    if(replayTarget&&!list.some(c=>stillId(c)===replayTarget))replayTarget=undefined;
    let removed=false;
    for(const id of waitingSince.keys())if(!list.some(c=>stillId(c)===id)||cache.has(id))waitingSince.delete(id);
    for(const [id,item] of cache){const c=list.find(x=>stillId(x)===id);if(!c||key(c)!==item.cardKey){revoke(id);removed=true}}
    for(const [id,item] of failed){const c=list.find(x=>stillId(x)===id);if(!c||c.signature!==item.signature||availability(id)!==item.availability)failed.delete(id)}
    return {list,removed};
  }
  function notify(){if(ctx.current())ctx.changed()}
  function schedule(){if(scheduled)return;scheduled=true;queueMicrotask(()=>{scheduled=false;pump()})}
  function scheduleRetry(delay:number){
    if(!Number.isFinite(delay))return;
    const wait=Math.max(50,Math.min(60000,delay)), due=mono()+wait;
    if(retryTimer&&retryDue<=due)return;
    if(retryTimer)clearTimeout(retryTimer);
    retryDue=due;retryTimer=setTimeout(()=>{retryTimer=undefined;retryDue=Infinity;schedule()},wait);
  }
  function valid(card:ClipStillCard, stamp:number, signal:AbortSignal){const now=cardFor(stillId(card));return !signal.aborted&&!suspended&&ctx.current()&&stamp===generation&&!!now&&key(now)===key(card)}
  async function load(card:ClipStillCard, kind:'manual'|'auto', abort:AbortController, admission?:{policy:AdaptiveDeliveryPolicy;id?:number;local:boolean;timeout?:number}) {
    const stamp=generation, signal=abort.signal;
    let timer:ReturnType<typeof setTimeout>|undefined, timedOut=false;
    let rejectStop:(reason:Error)=>void=()=>{};
    const stopped=new Promise<never>((_,reject)=>{rejectStop=reject});
    const onAbort=()=>rejectStop(new DOMException('Picture cancelled.','AbortError'));
    signal.addEventListener('abort',onAbort,{once:true});
    // Manual loads retain their existing 10-second limit; a normally admitted
    // automatic image may use the policy's 60-second delivery target.
    timer=setTimeout(()=>{timedOut=true;abort.abort()},admission ? (admission.timeout ?? 60000) : 10000);
    const check=()=>{if(!valid(card,stamp,signal))throw new DOMException('Picture cancelled.','AbortError')};
    const work=async()=>{
      const bytes=await ctx.download(stillId(card),signal,admission?.local);check();
      validateClipJpeg(bytes,{width:card.width,height:card.height});
      if(typeof createImageBitmap!=='function')throw Error('Picture decoding is unavailable.');
      const blob=new Blob([bytes as BlobPart],{type:'image/jpeg'});
      const bitmapPromise=createImageBitmap(blob);
      let bitmapClosed=false;
      const closeBitmap=(bitmap:ImageBitmap)=>{if(!bitmapClosed){bitmapClosed=true;bitmap.close()}};
      // A late decoder result must be closed even after the caller has stopped waiting.
      bitmapPromise.then(bitmap=>{if(!valid(card,stamp,signal))closeBitmap(bitmap)},()=>{});
      const bitmap=await bitmapPromise;
      try {check();if(bitmap.width!==card.width||bitmap.height!==card.height)throw Error('Picture dimensions do not match.')} finally {closeBitmap(bitmap)}
      check();
      const url=URL.createObjectURL(blob);
      if(!valid(card,stamp,signal)){URL.revokeObjectURL(url);throw new DOMException('Picture cancelled.','AbortError')}
      revoke(stillId(card));cache.set(stillId(card),{cardKey:key(card),picture:{url,width:card.width,height:card.height}});failed.delete(stillId(card));
      prune();ctx.status('');notify();
    };
    workBusy=true;
    const operation=work();
    // An uncooperative download or bitmap decoder may outlive cancellation. Do not
    // start a second operation until that underlying work has actually settled.
    const release=()=>{workBusy=false;notify();schedule()};
    operation.then(release,release);
    try {await Promise.race([operation,stopped])}
    catch(error){
      const present=cardFor(stillId(card));
      if((!signal.aborted||timedOut) && ctx.current() && stamp===generation && present && key(present)===key(card)){
        const previous=failed.get(stillId(card)), attempt=Math.min(3,(previous?.attempt??0)+1);
        const delay=[5000,15000,60000][attempt-1];
        failed.set(stillId(card),{signature:card.signature,availability:availability(stillId(card)),next:Date.now()+delay,attempt});
        while(failed.size>128)failed.delete(failed.keys().next().value!);
        if(kind==='auto')scheduleRetry(delay);
        if(timedOut)ctx.status('Picture loading stopped. If it keeps waiting, reopen the room link. Clips and chat are still available.');else if(kind==='manual')ctx.status('Picture unavailable. Try again when a peer has it.');
      }
    } finally {clearTimeout(timer);signal.removeEventListener('abort',onAbort);if(admission?.id!==undefined)admission.policy.settle(admission.id,mono(),0)}
  }
  function pump(){
    if(active||workBusy)return;
    if(suspended||!ctx.current()){if(pending){pending.resolve();pending=undefined}return}
    const {list}=prune();
    if(pending){
      const request=pending;pending=undefined;const card=list.find(c=>stillId(c)===request.id);
      if(!card){request.resolve();schedule();return}
      if(cache.has(stillId(card))){request.resolve();notify();schedule();return}
      if(cache.size>=CLIP_ROOM_CARD_LIMIT||!fits(card)){request.resolve();ctx.status(cache.size>=CLIP_ROOM_CARD_LIMIT?'Picture unavailable while picture storage is full.':'Picture unavailable.');notify();schedule();return}
      const abort=new AbortController();active={id:stillId(card),kind:'manual',abort};notify();
      void load(card,'manual',abort).finally(()=>{if(active?.abort===abort)active=undefined;request.resolve();notify();schedule()});return;
    }
    if(!auto)return;
    if(cache.size>=CLIP_ROOM_CARD_LIMIT)return;
    const now=mono();
    // Bound bookkeeping by the existing room limit; ties retain newest-first order.
    for(const c of list){const id=stillId(c),seen=waitingSince.get(id);if(seen&&seen.signature!==c.signature)waitingSince.delete(id);if(!cache.has(id)&&!waitingSince.has(id)&&waitingSince.size<CLIP_ROOM_CARD_LIMIT)waitingSince.set(id,{signature:c.signature,at:now})}
    const holdRemote=ctx.holdRemoteAutomatic?.()===true;
    const eligible=(c:ClipStillCard)=>{const id=stillId(c);return (!holdRemote||ctx.has(id))&&fits(c)&&!cache.has(id)&&(failed.get(id)?.next??0)<=Date.now()&&usable(id)};
    const aged=list.filter(c=>{const seen=waitingSince.get(stillId(c));return !!seen&&now-seen.at>=AUTO_PICTURE_AGING_MS}).sort((a,b)=>(waitingSince.get(stillId(a))?.at??now)-(waitingSince.get(stillId(b))?.at??now));
    // Consider each eligible picture at most once. A denied large object must
    // not hide a smaller object the same real policy would admit.
    const replay=list.find(c=>stillId(c)===replayTarget),order=[...(replay?[replay]:[]),...aged,...list],seen=new Set<string>();
    let card:ClipStillCard|undefined,policy:AdaptiveDeliveryPolicy|undefined,policyLoaded=false,earliestRetry=Infinity;
    let admission:{policy:AdaptiveDeliveryPolicy;id?:number;local:boolean;timeout?:number}|undefined;
    for(const candidate of order){
      const id=stillId(candidate);if(seen.has(id))continue;if(seen.size>=CLIP_ROOM_CARD_LIMIT)break;seen.add(id);if(!eligible(candidate))continue;
      if(!policyLoaded){policy=ctx.delivery?.();policyLoaded=true}
      if(!policy){card=candidate;break}
      const local=ctx.has(id),decision=policy.decide({kind:'image',bytes:candidate.imageDescriptor.lengthBytes,local,atMs:mono()});
      if(!decision.allowed){if(Number.isFinite(decision.retryAtMs))earliestRetry=Math.min(earliestRetry,decision.retryAtMs);continue}
      admission={policy,id:decision.reservationId,local,timeout:decision.probeTimeoutMs};
      if(admission.id!==undefined&&!policy.begin(admission.id,mono())){policy.cancel(admission.id);return}
      card=candidate;break;
    }
    if(!card){if(Number.isFinite(earliestRetry))scheduleRetry(earliestRetry-mono());return}
    const abort=new AbortController();active={id:stillId(card),kind:'auto',abort};notify();
    void load(card,'auto',abort,admission).finally(()=>{if(active?.abort===abort)active=undefined;notify();schedule()});
  }
  return {
    open(id:string):Promise<void>{
      replayTarget=undefined;failed.delete(id);prune();
      if(pending)pending.resolve();
      const promise=new Promise<void>(resolve=>{pending={id,resolve}});
      if(active?.kind==='auto')active.abort.abort();
      schedule();return promise;
    },
    showReplay(id:string){if(!auto||!cardFor(id))return;replayTarget=id;prune();notify();schedule()},
    enableAuto(value:boolean){suspended=false;auto=value;if(!auto){waitingSince.clear();if(retryTimer){clearTimeout(retryTimer);retryTimer=undefined;retryDue=Infinity}replayTarget=undefined;prune()} if(!auto&&active?.kind==='auto')active.abort.abort();if(auto)schedule()},
    refresh(){const {removed}=prune();if(removed)notify();schedule()},
    get(id:string):Picture|undefined{prune();return cache.get(id)?.picture},
    busyFor(id:string){return active?.id===id||pending?.id===id},
    get busy(){return !!active||!!pending||workBusy},
    suspend(){generation++;suspended=true;if(retryTimer){clearTimeout(retryTimer);retryTimer=undefined;retryDue=Infinity}active?.abort.abort();if(pending){pending.resolve();pending=undefined}},
    clear(){waitingSince.clear();if(retryTimer){clearTimeout(retryTimer);retryTimer=undefined;retryDue=Infinity}generation++;auto=false;suspended=false;replayTarget=undefined;active?.abort.abort();if(pending){pending.resolve();pending=undefined}for(const id of [...cache.keys()])revoke(id);failed.clear()}
  };
}

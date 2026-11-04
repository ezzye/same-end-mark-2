import type {ClipStillCard} from './clip-still-contract';
import {validateClipJpeg} from './clip-jpeg';

type Picture={url:string;width:number;height:number};
type Context={cards:()=>ClipStillCard[];available:(id:string)=>number;has:(id:string)=>boolean;download:(id:string,signal:AbortSignal)=>Promise<Uint8Array>;current:()=>boolean;changed:()=>void;status:(text:string)=>void};
type Pending={id:string;resolve:()=>void};
type Cached={cardKey:string;picture:Picture};

/** Locally downloaded P2P pictures only. Automatic loading starts disabled. */
export function createClipPictureViewer(ctx:Context) {
  let auto=false, pinned:string|undefined, replayTarget:string|undefined, generation=0, scheduled=false, workBusy=false;
  let active:{id:string;kind:'manual'|'auto';abort:AbortController}|undefined;
  let pending:Pending|undefined;
  const cache=new Map<string,Cached>();
  const failed=new Map<string,{signature:string;availability:number}>();
  const key=(card:ClipStillCard)=>JSON.stringify(card);
  const cards=()=>ctx.current()?ctx.cards().filter(c=>c.expiresAtMs>Date.now()).sort((a,b)=>b.issuedAtMs-a.issuedAtMs):[];
  const cardFor=(id:string)=>cards().find(c=>c.clipId===id);
  const usable=(id:string)=>ctx.has(id)||ctx.available(id)>0;
  const availability=(id:string)=>(ctx.has(id)?1000000:0)+Math.max(0,ctx.available(id));
  function revoke(id:string){const item=cache.get(id);if(item){cache.delete(id);URL.revokeObjectURL(item.picture.url)}}
  function targets(list:ClipStillCard[]) {
    const ids:string[]=[];
    for(const id of [pinned,replayTarget,...list.map(c=>c.clipId)]){
      if(id && list.some(c=>c.clipId===id) && !ids.includes(id))ids.push(id);
      if(ids.length===4)break;
    }
    return new Set(ids);
  }
  function prune() {
    const list=cards();
    if(replayTarget&&!list.some(c=>c.clipId===replayTarget))replayTarget=undefined;
    const keep=targets(list);
    let removed=false;
    for(const [id,item] of cache){const c=list.find(x=>x.clipId===id);if(!c||key(c)!==item.cardKey||!keep.has(id)){revoke(id);removed=true}}
    for(const [id,item] of failed){const c=list.find(x=>x.clipId===id);if(!c||c.signature!==item.signature||availability(id)!==item.availability)failed.delete(id)}
    return {list,removed};
  }
  function notify(){if(ctx.current())ctx.changed()}
  function schedule(){if(scheduled)return;scheduled=true;queueMicrotask(()=>{scheduled=false;pump()})}
  function valid(card:ClipStillCard, stamp:number, signal:AbortSignal){const now=cardFor(card.clipId);return !signal.aborted&&stamp===generation&&!!now&&key(now)===key(card)}
  async function load(card:ClipStillCard, kind:'manual'|'auto', abort:AbortController) {
    const stamp=generation, signal=abort.signal;
    let timer:ReturnType<typeof setTimeout>|undefined, timedOut=false;
    let rejectStop:(reason:Error)=>void=()=>{};
    const stopped=new Promise<never>((_,reject)=>{rejectStop=reject});
    const onAbort=()=>rejectStop(new DOMException('Picture cancelled.','AbortError'));
    signal.addEventListener('abort',onAbort,{once:true});
    timer=setTimeout(()=>{timedOut=true;abort.abort()},10000);
    const check=()=>{if(!valid(card,stamp,signal))throw new DOMException('Picture cancelled.','AbortError')};
    const work=async()=>{
      const bytes=await ctx.download(card.clipId,signal);check();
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
      revoke(card.clipId);cache.set(card.clipId,{cardKey:key(card),picture:{url,width:card.width,height:card.height}});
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
      const present=cardFor(card.clipId);
      if((!signal.aborted||timedOut) && ctx.current() && stamp===generation && present && key(present)===key(card)){
        failed.set(card.clipId,{signature:card.signature,availability:availability(card.clipId)});
        if(timedOut)ctx.status('Picture loading stopped. If it keeps waiting, reopen the room link. Clips and chat are still available.');else if(kind==='manual')ctx.status('Picture unavailable. Try again when a peer has it.');
      }
    } finally {clearTimeout(timer);signal.removeEventListener('abort',onAbort)}
  }
  function pump(){
    if(active||workBusy)return;
    if(!ctx.current()){if(pending){pending.resolve();pending=undefined}return}
    const {list}=prune();
    if(pending){
      const request=pending;pending=undefined;const card=list.find(c=>c.clipId===request.id);
      if(!card){request.resolve();schedule();return}
      if(cache.has(card.clipId)){request.resolve();notify();schedule();return}
      const abort=new AbortController();active={id:card.clipId,kind:'manual',abort};notify();
      void load(card,'manual',abort).finally(()=>{if(active?.abort===abort)active=undefined;request.resolve();notify();schedule()});return;
    }
    if(!auto)return;
    const wanted=targets(list);
    const eligible=(c:ClipStillCard)=>wanted.has(c.clipId)&&!cache.has(c.clipId)&&!failed.has(c.clipId)&&usable(c.clipId);
    const card=list.find(c=>c.clipId===replayTarget&&eligible(c))||list.find(eligible);
    if(!card)return;
    const abort=new AbortController();active={id:card.clipId,kind:'auto',abort};notify();
    void load(card,'auto',abort).finally(()=>{if(active?.abort===abort)active=undefined;notify();schedule()});
  }
  return {
    open(id:string):Promise<void>{
      pinned=id;replayTarget=undefined;failed.delete(id);prune();
      if(pending)pending.resolve();
      const promise=new Promise<void>(resolve=>{pending={id,resolve}});
      if(active?.kind==='auto')active.abort.abort();
      schedule();return promise;
    },
    showReplay(id:string){if(!auto||!cardFor(id))return;replayTarget=id;prune();notify();schedule()},
    enableAuto(value:boolean){auto=value;if(!auto){replayTarget=undefined;prune()} if(!auto&&active?.kind==='auto')active.abort.abort();if(auto)schedule()},
    refresh(){const {removed}=prune();if(removed)notify();schedule()},
    get(id:string):Picture|undefined{prune();return cache.get(id)?.picture},
    get busy(){return !!active||!!pending||workBusy},
    clear(){generation++;auto=false;pinned=undefined;replayTarget=undefined;active?.abort.abort();if(pending){pending.resolve();pending=undefined}for(const id of [...cache.keys()])revoke(id);failed.clear()}
  };
}

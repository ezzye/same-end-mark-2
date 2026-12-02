export type SwarmOptions<T>={
  parts:readonly string[];
  suppliers:()=>readonly string[];
  fetch:(peer:string,part:string,signal:AbortSignal,receiving:()=>void)=>Promise<T>;
  /** Optional hint of a supplier that recently stored this exact part. */
  hasPart?:(peer:string,part:string)=>boolean;
  signal?:AbortSignal;
  /** Wake the scheduler when the set of current suppliers changes. */
  subscribe?:(wake:()=>void)=>(()=>void);
  live?:()=>boolean;
  /** Stop starting attempts while allowing already admitted transfers to settle. */
  mayStart?:()=>boolean;
  now?:()=>number;
  timer?:(ms:number,run:()=>void)=>()=>void;
};
export type SwarmResult<T>={parts:Map<string,T>;missing:string[];carried:Map<string,number>};

type Attempt={peer:string;part:string;began:number;controller:AbortController;receiving:boolean};
const MAX_LINKS=4, MULTI_PEER_TIMEOUT_MS=12_000;
const FIRST_HEDGE_MS=4000, MIN_HEDGE_MS=1500, OWN_PACE_FLOOR_MS=250;
const median=(times:number[])=>[...times].sort((a,b)=>a-b)[times.length>>1];

/** Fetch each part once per supplier, with one extra attempt for an overdue part. */
export function fetchParts<T>(o:SwarmOptions<T>):Promise<SwarmResult<T>> {
  const now=o.now??(()=>performance.now());
  const timer=o.timer??((ms,run)=>{const t=setTimeout(run,ms);return ()=>clearTimeout(t);});
  const order=[...new Set(o.parts)];
  const waiting=new Set(order);
  const parts=new Map<string,T>(),carried=new Map<string,number>();
  const flights=new Map<string,Set<Attempt>>();
  // Hold the link until the fetch settles, even if it is cleaning up an abort.
  const busy=new Map<string,Attempt>();
  const tried=new Map<string,Set<string>>(),timedOut=new Map<string,Set<string>>();
  const taken:number[]=[],pace=new Map<string,number[]>();
  let cancelTimer:(()=>void)|undefined,unsubscribe:(()=>void)|undefined;
  let finish!:(r:SwarmResult<T>)=>void,finished=false;

  const stopped=()=>o.signal?.aborted||o.live?.()===false;
  const may=(peer:string,part:string)=>!tried.get(part)?.has(peer);
  const fetching=(peer:string,part:string)=>{
    const attempt=busy.get(peer);
    return attempt?.part===part&&!attempt.controller.signal.aborted;
  };
  const patience=(peer:string)=>pace.has(peer)?Math.max(OWN_PACE_FLOOR_MS,median(pace.get(peer)!))
    :taken.length?Math.max(MIN_HEDGE_MS,3*median(taken)):FIRST_HEDGE_MS;
  function end(){
    if(finished)return;
    finished=true;
    cancelTimer?.();unsubscribe?.();o.signal?.removeEventListener('abort',end);
    for(const attempt of busy.values())attempt.controller.abort();
    finish({parts,missing:order.filter(part=>!parts.has(part)),carried});
  }
  function remove(attempt:Attempt){
    const flight=flights.get(attempt.part);
    flight?.delete(attempt);
    if(!flight?.size){
      flights.delete(attempt.part);
      if(!parts.has(attempt.part))waiting.add(attempt.part);
    }
  }
  function cancel(attempt:Attempt){
    remove(attempt);
    attempt.controller.abort();
  }
  function start(peer:string,part:string){
    const attempt={peer,part,began:now(),controller:new AbortController(),receiving:false};
    const attempted=tried.get(part)??new Set<string>();
    attempted.add(peer);tried.set(part,attempted);
    const flight=flights.get(part)??new Set<Attempt>();
    flight.add(attempt);flights.set(part,flight);
    waiting.delete(part);busy.set(peer,attempt);
    const signal=attempt.controller.signal;
    const settle=()=>{
      busy.delete(peer);
      if(finished)return;
      if(!signal.aborted)remove(attempt);
      hand();
    };
    void Promise.resolve().then(()=>{
      signal.throwIfAborted();
      return o.fetch(peer,part,signal,()=>{attempt.receiving=true;});
    }).then(value=>{
      if(!finished&&!signal.aborted&&!stopped()){
        const ms=now()-attempt.began;
        parts.set(part,value);carried.set(peer,(carried.get(peer)??0)+1);
        pace.set(peer,[...(pace.get(peer)??[]).slice(-7),ms]);
        taken.push(ms);
        for(const other of flight)if(other!==attempt)cancel(other);
      }
      settle();
    },settle);
  }
  function hand(){
    if(finished)return;
    cancelTimer?.();cancelTimer=undefined;
    if(parts.size===order.length||stopped()){end();return;}
    const t=now(),everyone=[...new Set(o.suppliers())];
    const available=new Set(everyone);
    let wake=Infinity;
    for(const attempt of busy.values()){
      if(attempt.controller.signal.aborted)continue;
      const {peer,part,began}=attempt;
      if(!available.has(peer)){cancel(attempt);continue;}
      // Let the ordinary transport manage the sole remaining candidate.
      const otherPossible=everyone.some(other=>other!==peer&&
        (may(other,part)||fetching(other,part)||timedOut.get(part)?.has(other)));
      if(!otherPossible)continue;
      const due=began+MULTI_PEER_TIMEOUT_MS-t;
      if(due<=0){
        const expired=timedOut.get(part)??new Set<string>();
        expired.add(peer);timedOut.set(part,expired);
        cancel(attempt);
      }
      else wake=Math.min(wake,due);
    }
    if(o.mayStart?.()===false){
      if(!flights.size){end();return;}
      if(wake<Infinity)cancelTimer=timer(wake+1,hand);
      return;
    }
    if(o.hasPart)for(const peer of everyone){
      if(busy.size>=MAX_LINKS)break;
      if(busy.has(peer))continue;
      const preferred=order.find(part=>{
        if(!may(peer,part)||!o.hasPart!(peer,part))return false;
        if(waiting.has(part))return true;
        const flight=flights.get(part);
        if(flight?.size!==1)return false;
        const first=flight.values().next().value!;
        // A new verified holder can cover an unanswered request. Leave an
        // acknowledged transfer and the ordinary hedge rules in place.
        return !first.receiving&&!o.hasPart!(first.peer,part);
      });
      if(preferred!==undefined)start(peer,preferred);
    }
    for(const peer of everyone){
      if(busy.size>=MAX_LINKS)break;
      if(busy.has(peer))continue;
      const next=order.find(part=>waiting.has(part)&&may(peer,part));
      if(next!==undefined){start(peer,next);continue;}
      // An idle supplier can help with the oldest outstanding part once it is overdue.
      let oldest:Attempt|undefined;
      for(const [part,flight] of flights){
        if(flight.size!==1||!may(peer,part))continue;
        const attempt=flight.values().next().value!;
        if(!oldest||attempt.began<oldest.began)oldest=attempt;
      }
      if(!oldest)continue;
      const due=oldest.began+patience(peer)-t;
      if(due<=0)start(peer,oldest.part);else wake=Math.min(wake,due);
    }
    if(!flights.size&&!everyone.some(peer=>order.some(part=>waiting.has(part)&&may(peer,part)))){end();return;}
    if(wake<Infinity)cancelTimer=timer(wake+1,hand);
  }
  return new Promise<SwarmResult<T>>(resolve=>{
    finish=resolve;
    o.signal?.addEventListener('abort',end,{once:true});
    unsubscribe=o.subscribe?.(()=>queueMicrotask(hand));
    hand();
  });
}

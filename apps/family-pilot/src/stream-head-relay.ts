// Passing the sharer's signed heads from neighbour to neighbour (ADR-126). A head says which fragments make up
// the stream just now. The sharer signs a short one for every new fragment, and each person passes it on, so the
// coordinator is not needed while the stream runs.
//
// Two kinds of neighbour are served. A current one takes the short heads in order. An older one (see PR #545)
// needs one head listing the whole window, which only the sharer can sign: a viewer with such a neighbour asks
// for it along the ring, and the answer comes back the way the question went.
import {randomKey, verifyHead} from './authority';
import type {LiveHead, PeerEngine} from './contracts';

const ROUTE_ID=/^[A-Za-z0-9_-]{43}$/,ROUTE_MS=10_000,MAX_ROUTES=128,MAX_HOPS=4,PUMP_MS=50;

export function createHeadRelay(o:{engine:PeerEngine;roomId:string;sourceKey:string;
  /** This person signs the heads. */
  source:boolean;
  /** Membership knows who signs every ordinary head. Capability messages can still go there. */
  isSigner:(peer:string)=>boolean;
  /** Heads kept for replaying to a new neighbour, and how many of them one neighbour is sent. */
  retention:number;windowSize:number;
  current:()=>boolean;links:()=>string[];hasPeer:(id:string)=>boolean;
  head:()=>LiveHead|undefined;epoch:()=>string;
  /** The neighbour has the head or was the original signer. Its matching HAVEs may require their own retry. */
  delivered:(peer:string,head:LiveHead)=>void}){
  const {engine}=o;
  const history=new Map<number,LiveHead>(),outbound=new Map<string,LiveHead[]>();
  const routes=new Map<string,{from:string;until:number}>(),stale=new Set<string>();
  let whole:LiveHead|undefined,pumpTimer:ReturnType<typeof setTimeout>|undefined;
  const compact=(id:string)=>engine.liveCompact?.(id)??true;
  const olderNeighbour=()=>o.links().some(id=>!compact(id));
  const route=(id:string,from:string)=>{
    routes.set(id,{from,until:Date.now()+ROUTE_MS});
    while(routes.size>MAX_ROUTES)routes.delete(routes.keys().next().value!);
  };
  function schedulePump(){if(!pumpTimer&&o.current())pumpTimer=setTimeout(pump,PUMP_MS);}
  function enqueue(peer:string,h:LiveHead){
    const queue=outbound.get(peer)??[];
    if(!queue.some(x=>x.epochId===h.epochId&&x.sequence===h.sequence))queue.push(h);
    while(queue.length>o.windowSize+1)queue.shift();
    outbound.set(peer,queue);schedulePump();
  }
  const replace=(peer:string,h:LiveHead)=>{outbound.delete(peer);enqueue(peer,h);};
  function pump(){
    pumpTimer=undefined;
    if(!o.current())return;
    const neighbours=new Set(o.links());
    for(const [peer,queue] of [...outbound]){
      if(!neighbours.has(peer)){outbound.delete(peer);continue;}
      while(queue.length&&(queue[0].expiresAtMs<=Date.now()||queue[0].epochId!==o.epoch()))queue.shift();
      const h=queue[0];
      if(!h){outbound.delete(peer);continue;}
      // The signer already has this head. Feeding a late joiner's whole history
      // back to it can exhaust the ordered control queue behind an OPEN.
      // Keep the paced HAVE callback and the independent repair/receipt messages.
      if((o.source||!o.isSigner(peer))&&!engine.sendLiveHead?.(peer,h))continue;
      queue.shift();
      o.delivered(peer,h);
      // If the shared sender fits only one head this pass, start the next pass
      // with the peers which are still waiting for their turn.
      outbound.delete(peer);
      if(queue.length)outbound.set(peer,queue);
    }
    if(outbound.size)schedulePump();
  }
  function askForWhole(){
    if(o.source||!o.head()||!olderNeighbour())return;
    const id=randomKey();route(id,'');
    for(const peer of o.links())if(compact(peer))engine.sendLiveHead?.(peer,{capability:'edge-stream/window-request',id,hops:MAX_HOPS});
  }
  const wholeIsBehind=()=>!whole||whole.sequence<o.head()!.sequence;
  function sendCurrent(peer:string){
    const head=o.head();
    if(!head||!o.current()||head.expiresAtMs<=Date.now())return;
    stale.delete(peer);
    if(!compact(peer)){
      if(whole&&whole.epochId===o.epoch()&&whole.expiresAtMs>Date.now())replace(peer,whole);else askForWhole();
      return;
    }
    const recent=[...history.values()].filter(h=>h.epochId===o.epoch()&&h.expiresAtMs>Date.now())
      .sort((a,b)=>a.sequence-b.sequence).slice(-o.windowSize);
    for(const h of recent.length?recent:[head])enqueue(peer,h);
  }
  return {
    compact,
    remember(h:LiveHead){
      history.set(h.sequence,h);
      while(history.size>o.retention+1)history.delete(Math.min(...history.keys()));
    },
    /** The newest head listing the whole window, for older neighbours. */
    setWhole(h:LiveHead){whole=h;},
    /** Sends the current head to every neighbour but the one it came from. */
    fanout(exclude?:string){
      const head=o.head()!;
      for(const id of o.links()){
        if(id===exclude)continue;
        if(compact(id))enqueue(id,head);else if(whole&&whole.sequence===head.sequence)replace(id,whole);
      }
      if(olderNeighbour()&&wholeIsBehind())askForWhole();
    },
    sendCurrent,
    /** Forwards one head a neighbour was missing to the neighbours who take short heads. */
    passOn(h:LiveHead,from:string){for(const peer of o.links())if(peer!==from&&compact(peer))enqueue(peer,h);},
    /** A question or an answer about the whole window, from a neighbour. */
    async control(peer:string,value:Record<string,unknown>){
      const id=value.id;
      if(typeof id!=='string'||!ROUTE_ID.test(id))return;
      if(value.capability==='edge-stream/window-request'){
        const hops=value.hops;
        if(typeof hops!=='number'||!Number.isInteger(hops)||hops<1||hops>MAX_HOPS||routes.has(id))return;
        route(id,peer);
        if(o.source&&whole&&whole.expiresAtMs>Date.now())engine.sendLiveHead?.(peer,{capability:'edge-stream/window-response',id,head:whole});
        else if(hops>1)for(const next of o.links())if(next!==peer&&compact(next))engine.sendLiveHead?.(next,{capability:'edge-stream/window-request',id,hops:hops-1});
      }else if(value.capability==='edge-stream/window-response'){
        const asked=routes.get(id),h=value.head as LiveHead;
        if(!asked||asked.until<Date.now()||!h)return;
        try{await verifyHead(h,o.roomId,o.sourceKey);}catch{return;}
        const head=o.head();
        if(!o.current()||!o.hasPeer(peer)||!head||h.epochId!==o.epoch()||h.sequence>head.sequence||h.expiresAtMs<=Date.now())return;
        if(asked.from){if(o.hasPeer(asked.from))engine.sendLiveHead?.(asked.from,{capability:'edge-stream/window-response',id,head:h});}
        else if(!whole||h.sequence>whole.sequence){whole=h;for(const target of o.links())if(!compact(target))replace(target,h);}
        routes.delete(id);
      }
    },
    /** Marks a neighbour to be sent the current window again at the next tick. */
    backfill(peer:string){stale.add(peer);},
    /** Once a second, before the head's own expiry is looked at. */
    refresh(){
      if(o.head()&&olderNeighbour()&&wholeIsBehind())askForWhole();
      for(const [id,asked] of routes)if(asked.until<Date.now())routes.delete(id);
    },
    /** Once a second, while the head is still good. */
    sendStale(){for(const peer of stale)if(o.links().includes(peer))sendCurrent(peer);else stale.delete(peer);},
    /** Drops what was queued for one neighbour, so the window can be sent to them afresh. */
    restart(peer:string){outbound.delete(peer);},
    forget(peer:string){outbound.delete(peer);stale.delete(peer);},
    /** The stream has ended: nothing queued is worth sending. */
    stopSending(){outbound.clear();},
    /** A new epoch. Neighbours still marked stale stay marked. */
    reset(){whole=undefined;routes.clear();history.clear();outbound.clear();},
    close(){if(pumpTimer)clearTimeout(pumpTimer);pumpTimer=undefined;stale.clear();},
  };
}

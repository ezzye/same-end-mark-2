// Fetching a live stream from everyone who holds it (ADR-126). part-swarm.ts fetches one finished file; this
// keeps going as new fragments are announced. The fragments about to play come first and go to the fastest known
// holder; the rest of the buffer is fetched rarest first, so that what few people hold gets spread around.
import type {SwarmSettings} from './streaming-config';

export function catchUpWindow(targetSeconds:number,fragmentSeconds:number,slowFraction:number){
  return {afterMs:targetSeconds*500,maxPending:Math.floor(targetSeconds*slowFraction/fragmentSeconds)};
}
export type LiveFragment={id:string;sequence:number;bytes:number};
export type LiveSwarmOptions<T>={
  settings:Pick<SwarmSettings,'urgentFragments'|'requestsPerPeer'|'maxRequests'|'hedgeFirstMs'|'hedgeMinMs'|'retryMs'|'askSharerAfterMs'|'fillOrder'|'moveAfterMs'>;
  /** Peers known to hold this fragment and willing to serve it, right now. */
  holders:(fragment:LiveFragment)=>readonly string[];
  /** Call `flowing` whenever new bytes arrive. Until the first call, the request may only be queued. */
  fetch:(peer:string,fragment:LiveFragment,signal:AbortSignal,flowing:()=>void)=>Promise<T>;
  deliver:(fragment:LiveFragment,value:T,peer:string,began:number,ended:number)=>void;
  /** Optional unverified first-piece activity, in ms since reception. Only affects a move back to the sharer. */
  partialAge?:(peer:string,fragment:LiveFragment,signal:AbortSignal)=>number|undefined;
  /** New wire bytes in the completed attempt, excluding any locally reverified pieces. */
  wireBytes?:(fragment:LiveFragment,value:T)=>number;
  /**
   * True for a fragment that is about to play. Without this, the earliest few wanted fragments count as urgent.
   * A viewer who is still filling the buffer has nothing urgent, and should say so: then everyone fetches in a
   * different order and has something to give each other.
   */
  urgent?:(fragment:LiveFragment)=>boolean;
  /** First playable gap while opening or recovering: prefer it without duplicate urgent hedges. */
  cursor?:(fragment:LiveFragment)=>boolean;
  /** The opening gap gets cursor priority. Only the selected relay skips the sharer turn. */
  openingCursor?:(fragment:LiveFragment)=>'prompt'|'staggered'|undefined;
  /**
   * Prefer the earliest missing lookahead when a viewer who has played has little in reserve.
   * Urgency, first-copy reservations, and each viewer's turn with the sharer still apply.
   */
  inOrder?:()=>boolean;
  /** Bounded contiguous work needed to refill a previously playing viewer. */
  refill?:(fragment:LiveFragment)=>boolean;
  /** Fill a selected contiguous section before unrelated lookahead, without bypassing the sharer's pacing. */
  prefer?:(fragment:LiveFragment)=>boolean;
  /** The sharer has kept this fragment for this viewer: take it without waiting for a turn, so it can be passed on. */
  granted?:(fragment:LiveFragment)=>boolean;
  /** Decides each viewer's own order among fragments that are equally rare. Random unless given. */
  salt?:number;
  /** How many requests may run at once just now, if fewer than the settings allow. See parallelRequests. */
  parallel?:()=>number;
  /** Lower is asked first when speed does not decide. The sharer gets a higher number so viewers lean on each other. */
  rank?:(peer:string)=>number;
  // Spread non-urgent work over eligible relays using measured capacity.
  weighted?:boolean;
  // Promote only an isolated, recoverable gap. A full slow-start backlog
  // needs the normal replacement/lower-quality path, not a catch-up burst.
  catchUp?:{afterMs:number;maxPending:number};
  now?:()=>number;
  timer?:(ms:number,run:()=>void)=>()=>void;
};
export type LiveSwarmStats={requests:number;hedges:number;moves:number;failures:number;wanted:number;inFlight:number;carried:Map<string,number>};
export type LiveSwarm={
  want(fragment:LiveFragment):void;
  /** Stop caring about fragments before this one: they have played, or the viewer skipped ahead. */
  dropBelow(sequence:number,keepInit?:boolean):void;
  /** Withdraw selected requests that have seen no new bytes for `quietMs` so they can be asked again. */
  restartQuiet(quietMs:number,needed:(fragment:LiveFragment)=>boolean):number;
  /** An in-flight request from a currently eligible supplier, preferring one already receiving pieces. */
  activeSupplier(id:string,eligible:readonly string[]):string|undefined;
  /** Keep at most one running attempt for the selected fragment. */
  focus(id:string,peer?:string):void;
  /** Call when holders change. */
  wake():void;
  close():void;
  stats():LiveSwarmStats;
};

type Attempt={peer:string;fragment:LiveFragment;began:number;controller:AbortController;flowing:boolean;
  /** When bytes last arrived, or when the request began. */
  heardAt:number};
const median=(values:number[])=>[...values].sort((a,b)=>a-b)[values.length>>1];

/**
 * How many fragments a viewer should fetch at once. Each request takes a sending place from someone, and a slow
 * viewer who asks six people at once holds six places for a long time and slows the whole room. So a viewer asks
 * for only as many as its measured speed can finish in good time, plus one to find out whether it could go faster,
 * and starts cautiously before it has a measure.
 */
export function parallelRequests(o:{deliveryBitsPerSecond:number|null;fragmentBytes:number;settings:Pick<SwarmSettings,'maxRequests'|'startRequests'|'targetFetchSeconds'>}):number{
  if(o.deliveryBitsPerSecond===null)return Math.min(o.settings.startRequests,o.settings.maxRequests);
  const fit=Math.floor(o.deliveryBitsPerSecond*o.settings.targetFetchSeconds/(o.fragmentBytes*8));
  // One more than the speed supports. If the limit was the senders, the extra request raises the measured speed
  // and the count climbs; if it was this viewer's own connection, the speed stays put and so does the count.
  return Math.max(1,Math.min(o.settings.maxRequests,fit+1));
}

export function createLiveSwarm<T>(o:LiveSwarmOptions<T>):LiveSwarm{
  const now=o.now??(()=>performance.now());
  const timer=o.timer??((ms,run)=>{const t=setTimeout(run,ms);return ()=>clearTimeout(t);});
  const {settings}=o,rank=o.rank??(()=>0),salt=o.salt??Math.floor(Math.random()*0x100000000);
  const shuffled=(sequence:number)=>{
    let h=Math.imul((sequence+1)^salt,0x9E3779B1);
    h=Math.imul(h^h>>>15,0x85EBCA6B);
    return (h^h>>>13)>>>0;
  };
  const wanted=new Map<string,LiveFragment>(),wantedAt=new Map<string,number>(),flights=new Map<string,Set<Attempt>>(),load=new Map<string,number>();
  // Milliseconds per byte for each peer's recent fragments, and when a failed pairing may be tried again.
  const pace=new Map<string,number[]>(),retryAt=new Map<string,number>(),carried=new Map<string,number>();
  // Peer IDs change as people leave and rejoin; keep only a bounded recent history.
  const remember=<V>(map:Map<string,V>,peer:string,value:V)=>{map.delete(peer);map.set(peer,value);while(map.size>256)map.delete(map.keys().next().value!);};
  let closed=false,queued=false,cancelTimer:(()=>void)|undefined,requests=0,hedges=0,moves=0,failures=0;

  const key=(peer:string,fragment:LiveFragment)=>peer+'\n'+fragment.id;
  const busy=(peer:string)=>load.get(peer)??0;
  const expected=(peer:string,fragment:LiveFragment)=>{
    const known=pace.get(peer);
    return known?.length?median(known)*fragment.bytes:undefined;
  };
  // A second request costs someone's upload, so what is about to play gets one quickly and the rest of the
  // buffer only once the first has plainly got stuck, for instance in a busy person's queue.
  const patience=(peer:string,fragment:LiveFragment,urgent:boolean)=>{
    const usual=expected(peer,fragment);
    return (usual===undefined?settings.hedgeFirstMs:Math.max(settings.hedgeMinMs,3*usual))*(urgent?1:3);
  };
  function settle(attempt:Attempt){
    const flight=flights.get(attempt.fragment.id);
    flight?.delete(attempt);
    if(!flight?.size)flights.delete(attempt.fragment.id);
    const left=busy(attempt.peer)-1;
    if(left>0)load.set(attempt.peer,left);else load.delete(attempt.peer);
  }
  function start(peer:string,fragment:LiveFragment){
    const began=now();
    const attempt:Attempt={peer,fragment,began,controller:new AbortController(),flowing:false,heardAt:began};
    const flight=flights.get(fragment.id)??new Set<Attempt>();
    flight.add(attempt);flights.set(fragment.id,flight);
    load.set(peer,busy(peer)+1);requests++;
    const signal=attempt.controller.signal;
    void Promise.resolve().then(()=>o.fetch(peer,fragment,signal,()=>{attempt.flowing=true;attempt.heardAt=now();})).then(value=>{
      settle(attempt);
      if(closed||signal.aborted||!wanted.has(fragment.id))return;
      const ended=now();
      wanted.delete(fragment.id);wantedAt.delete(fragment.id);
      const bytes=o.wireBytes?.(fragment,value)??fragment.bytes;
      if(Number.isFinite(bytes)&&bytes>0&&bytes<=fragment.bytes){
        remember(pace,peer,[...(pace.get(peer)??[]).slice(-7),(ended-attempt.began)/bytes]);
        remember(carried,peer,(carried.get(peer)??0)+bytes);
      }
      for(const other of [...(flights.get(fragment.id)??[])])other.controller.abort();
      o.deliver(fragment,value,peer,attempt.began,ended);
    },()=>{
      settle(attempt);
      if(closed||signal.aborted)return;
      failures++;
      retryAt.set(key(peer,fragment),now()+settings.retryMs);
    }).then(wake);
  }
  function choose(candidates:string[],fragment:LiveFragment,urgent:boolean){
    const typical=[...pace.values()].flat();
    const guess=typical.length?median(typical)*fragment.bytes:0;
    // Each viewer has a distinct salt. For the same fragment the choice is
    // repeatable. Use an exponential race (weight proportional to throughput).
    // A near-deadline transfer keeps the fastest-completion rule below.
    if(o.weighted&&!urgent&&candidates.length>1){
      const tier=Math.min(...candidates.map(rank));
      const eligible=candidates.filter(peer=>rank(peer)===tier);
      const score=(peer:string)=>{
        let h=shuffled(fragment.sequence);
        for(const c of peer)h=Math.imul(h^c.charCodeAt(0),16777619);
        h=Math.imul(h^(h>>>16),0x7feb352d);h=Math.imul(h^(h>>>15),0x846ca68b);
        const u=(((h^(h>>>16))>>>0)+0.5)/4294967296;
        return -Math.log(u)*Math.max(1,expected(peer,fragment)??(guess||500))*(1+busy(peer));
      };
      return eligible.map(peer=>({peer,s:score(peer)})).sort((a,b)=>a.s-b.s||a.peer.localeCompare(b.peer))[0].peer;
    }
    const cost=(peer:string)=>{
      // A peer already sending something will be slower by about that much.
      const time=(expected(peer,fragment)??(urgent?guess*1.5:0))*(busy(peer)+1);
      return urgent?[time,rank(peer),busy(peer)]:[rank(peer),busy(peer),time];
    };
    return candidates.map(peer=>({peer,cost:cost(peer)})).sort((a,b)=>
      a.cost[0]-b.cost[0]||a.cost[1]-b.cost[1]||a.cost[2]-b.cost[2]||(carried.get(a.peer)??0)-(carried.get(b.peer)??0)||a.peer.localeCompare(b.peer))[0].peer;
  }
  function hand(){
    queued=false;
    if(closed)return;
    cancelTimer?.();cancelTimer=undefined;
    const t=now();
    for(const [pairing,at] of retryAt)if(at<=t)retryAt.delete(pairing);
    const inOrder=[...wanted.values()].sort((a,b)=>a.sequence-b.sequence);
    const opening=new Map(inOrder.map(fragment=>[fragment.id,o.openingCursor?.(fragment)] as const));
    const urgent=(o.urgent?inOrder.filter(o.urgent):inOrder).filter(fragment=>!opening.get(fragment.id)).slice(0,settings.urgentFragments);
    const holders=new Map(inOrder.map(fragment=>[fragment.id,o.holders(fragment)] as const));
    const rest=inOrder.filter(fragment=>!urgent.includes(fragment));
    // The player may still be adding the previous piece. Use what is missing from the download queue.
    const gap=o.inOrder?.()===true?inOrder[0]:undefined;
    const priority=(fragment:LiveFragment)=>urgent.includes(fragment)?0:opening.get(fragment.id)||o.cursor?.(fragment)||o.refill?.(fragment)?1:fragment===gap||o.prefer?.(fragment)||o.granted?.(fragment)?2:3;
    const earliest=settings.fillOrder==='earliest'||gap!==undefined;
    // Keep the room trading rare pieces, but do not let a single old gap
    // consume the whole reserve. Only the oldest missing piece moves ahead
    // of other ordinary work. In-flight transfers keep their slots.
    const oldest=inOrder[0];
    const due=oldest&&o.catchUp&&inOrder.length<=o.catchUp.maxPending&&
      t-(wantedAt.get(oldest.id)??t)>=o.catchUp.afterMs?oldest:undefined;
    rest.sort((a,b)=>priority(a)-priority(b)||Number(b===due)-Number(a===due)||(priority(a)<3||earliest
      ?a.sequence-b.sequence
      :holders.get(a.id)!.length-holders.get(b.id)!.length||shuffled(a.sequence)-shuffled(b.sequence)));
    let active=0,wakeIn=Infinity;
    const limit=Math.max(1,Math.min(settings.maxRequests,o.parallel?.()??settings.maxRequests));
    for(const flight of flights.values())active+=flight.size;
    const free=(fragment:LiveFragment,except?:string)=>holders.get(fragment.id)!.filter(peer=>{
      if(peer===except||busy(peer)>=settings.requestsPerPeer)return false;
      const again=retryAt.get(key(peer,fragment));
      if(again!==undefined)wakeIn=Math.min(wakeIn,again-t);
      return again===undefined;
    });
    const release=(attempt:Attempt)=>{
      attempt.controller.abort();
      retryAt.set(key(attempt.peer,attempt.fragment),t+settings.retryMs);
      moves++;
    };
    function makeRoom(fragment:LiveFragment,canStart:(peer:string)=>boolean){
      if(active>limit)return false; // A reduced limit already needs existing attempts to settle.
      const attempts=[...flights.values()].flatMap(group=>[...group]);
      if(attempts.some(attempt=>attempt.controller.signal.aborted))return false;
      const candidates=holders.get(fragment.id)!.filter(peer=>!retryAt.has(key(peer,fragment))&&canStart(peer));
      const replace=attempts.find(attempt=>!attempt.flowing&&priority(attempt.fragment)>priority(fragment)&&
        !(priority(fragment)===1&&o.granted?.(attempt.fragment))&&
        candidates.some(peer=>busy(peer)-Number(peer===attempt.peer)<settings.requestsPerPeer));
      if(!replace)return false;
      release(replace);
      return true;
    }
    for(const fragment of [...urgent,...rest]){
      const flight=flights.get(fragment.id),isUrgent=urgent.includes(fragment);
      if(active>=limit&&priority(fragment)===3)break;
      const openingTurn=opening.get(fragment.id);
      const turn=wantedAt.get(fragment.id)!+settings.askSharerAfterMs*shuffled(fragment.sequence)/0x100000000-t;
      const canStart=(peer:string)=>{
        if(openingTurn!=='staggered'||rank(peer)<=0||turn<=0||o.granted?.(fragment))return true;
        wakeIn=Math.min(wakeIn,turn);return false;
      };
      if(!flight?.size){
        const candidates=free(fragment).filter(canStart);
        if(active>=limit||!candidates.length){
          // A queued lookahead must not starve the fragment or section needed to resume.
          // Wait for the aborted request to release its slot before issuing a replacement.
          if(priority(fragment)<3&&makeRoom(fragment,canStart))return;
          continue;
        }
        // When only the sharer has a fragment, viewers take turns to ask: whoever asks first can pass it on,
        // and the sharer sends it once instead of once per viewer. What is about to play does not wait.
        if(!isUrgent&&openingTurn!=='prompt'&&!o.cursor?.(fragment)&&!o.granted?.(fragment)&&candidates.every(peer=>rank(peer)>0)){
          if(turn>0){wakeIn=Math.min(wakeIn,turn);continue;}
        }
        const peer=choose(candidates,fragment,isUrgent);
        start(peer,fragment);active++;
        wakeIn=Math.min(wakeIn,patience(peer,fragment,isUrgent));
        continue;
      }
      if(flight.size!==1)continue;
      const first=flight.values().next().value!;
      if(openingTurn&&first.flowing)continue;
      // Still waiting in one person's queue when someone else who holds it is free: go to them instead.
      if(!first.flowing){
        const waited=t-first.began-settings.moveAfterMs;
        if(waited<0)wakeIn=Math.min(wakeIn,-waited);
        else{
          const idle=free(fragment,first.peer).filter(peer=>!busy(peer)&&canStart(peer));
          if(idle.length&&!first.controller.signal.aborted){
            // A slow peer can already be sending the first piece. Keep it for at most one
            // more move interval, never past the ordinary hedge or a full interval of silence.
            // This does not turn 'flowing' on or interfere with a move away from the source.
            if(waited<settings.moveAfterMs&&rank(first.peer)<=0&&idle.every(p=>rank(p)>0)&&
                holders.get(fragment.id)!.includes(first.peer)){
              const age=o.partialAge?.(first.peer,fragment,first.controller.signal);
              if(age!==undefined&&age>=0){
                const left=Math.min(settings.moveAfterMs-Math.max(waited,age),
                  first.began+patience(first.peer,fragment,isUrgent)-t);
                if(left>0){wakeIn=Math.min(wakeIn,left);continue;}
              }
            }
            release(first);
            // A cancelled OPEN can wait for the old wire to close. Keep it charged
            // to both limits, but let an idle relay fill the gap in a spare slot.
            const relays=idle.filter(peer=>rank(peer)<=0);
            if(fragment!==oldest||active>=limit||!relays.length)return;
            start(choose(relays,fragment,isUrgent),fragment);active++;
            continue;
          }
        }
      }
      if(active>=limit)continue;
      const due=first.began+patience(first.peer,fragment,isUrgent)-t;
      if(due>0){wakeIn=Math.min(wakeIn,due);continue;}
      const candidates=free(fragment,first.peer).filter(canStart);
      if(!candidates.length)continue;
      // What is about to play is asked for twice and the first copy wins. Anything else is moved instead:
      // the stuck request is withdrawn, so no one sends the same fragment here twice.
      if(!isUrgent){release(first);return;}
      hedges++;
      start(choose(candidates,fragment,isUrgent),fragment);active++;
    }
    if(wakeIn<Infinity)cancelTimer=timer(Math.max(1,wakeIn)+1,hand);
  }
  function wake(){
    if(closed||queued)return;
    queued=true;queueMicrotask(hand);
  }
  function activeAttempt(id:string,eligible?:(peer:string)=>boolean){
    let current:Attempt|undefined;
    for(const attempt of flights.get(id)??[]){
      if(attempt.controller.signal.aborted||eligible&&!eligible(attempt.peer))continue;
      if(!current||attempt.flowing)current=attempt;
    }
    return current;
  }
  return {
    want(fragment){
      if(closed||wanted.has(fragment.id))return;
      wanted.set(fragment.id,fragment);wantedAt.set(fragment.id,now());wake();
    },
    dropBelow(sequence,keepInit=false){
      for(const [id,fragment] of wanted){
        if(fragment.sequence>=sequence||(keepInit&&fragment.sequence===0))continue;
        wanted.delete(id);wantedAt.delete(id);
        for(const attempt of [...(flights.get(id)??[])])attempt.controller.abort();
      }
      wake();
    },
    restartQuiet(quietMs,needed){
      const t=now();let restarted=0;
      for(const flight of flights.values())for(const attempt of flight){
        if(attempt.controller.signal.aborted||t-attempt.heardAt<quietMs||!needed(attempt.fragment))continue;
        attempt.controller.abort();retryAt.delete(key(attempt.peer,attempt.fragment));restarted++;moves++;
      }
      if(restarted)wake();
      return restarted;
    },
    activeSupplier(id,eligible){return activeAttempt(id,peer=>eligible.includes(peer))?.peer;},
    focus(id,peer){
      const keep=activeAttempt(id,peer===undefined?undefined:id=>id===peer);
      for(const flight of flights.values())for(const attempt of flight)if(attempt!==keep)attempt.controller.abort();
      wake();
    },
    wake,
    close(){
      closed=true;cancelTimer?.();
      for(const flight of flights.values())for(const attempt of flight)attempt.controller.abort();
      wanted.clear();
    },
    stats(){
      let inFlight=0;
      for(const flight of flights.values())inFlight+=flight.size;
      return {requests,hedges,moves,failures,wanted:wanted.size,inFlight,carried:new Map(carried)};
    },
  };
}

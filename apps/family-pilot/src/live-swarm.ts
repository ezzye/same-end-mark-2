// Fetching a live stream from everyone who holds it (ADR-126). part-swarm.ts fetches one finished file; this
// keeps going as new fragments are announced. The fragments about to play come first and go to the fastest known
// holder; the rest of the buffer is fetched rarest first, so that what few people hold gets spread around.
import type {SwarmSettings} from './streaming-config';

export type LiveFragment={id:string;sequence:number;bytes:number};
export type LiveSwarmOptions<T>={
  settings:Pick<SwarmSettings,'urgentFragments'|'requestsPerPeer'|'maxRequests'|'hedgeFirstMs'|'hedgeMinMs'|'retryMs'|'askSharerAfterMs'|'fillOrder'|'moveAfterMs'>;
  /** Peers known to hold this fragment and willing to serve it, right now. */
  holders:(fragment:LiveFragment)=>readonly string[];
  /** Call `flowing` whenever new bytes arrive. Until the first call, the request may only be queued. */
  fetch:(peer:string,fragment:LiveFragment,signal:AbortSignal,flowing:()=>void)=>Promise<T>;
  deliver:(fragment:LiveFragment,value:T,peer:string,began:number,ended:number)=>void;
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
  /** Prefer an available peer to an optional fallback, even when the fallback was previously faster. */
  fallback?:(peer:string)=>boolean;
  /** Prefer a confirmed shared copy, optionally over an incumbent that has not delivered a piece. */
  preferred?:(peer:string,fragment:LiveFragment,over?:string)=>boolean;
  /** Time to try an ordinary peer when this confirmed copy is delaying the play cursor. */
  peerBackupMs?:(peer:string,fragment:LiveFragment)=>number|undefined;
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
  activeSupplier(id:string,eligible:readonly string[],flowingOnly?:boolean):string|undefined;
  /** Withdraw a sole queued attempt while room policy defers this supplier, without penalising its next turn. */
  deferQueuedSupplier(id:string,peer:string):void;
  cancelSupplier(id:string,peer:string):void;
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
    const preferred=o.preferred&&candidates.find(peer=>o.preferred!(peer,fragment));
    if(preferred)return preferred;
    const primary=o.fallback?candidates.filter(peer=>!o.fallback!(peer)):candidates;
    const typical=[...pace.values()].flat();
    const guess=typical.length?median(typical)*fragment.bytes:0;
    const cost=(peer:string)=>{
      // A peer already sending something will be slower by about that much.
      const time=(expected(peer,fragment)??(urgent?guess*1.5:0))*(busy(peer)+1);
      return urgent?[time,rank(peer),busy(peer)]:[rank(peer),busy(peer),time];
    };
    return (primary.length?primary:candidates).map(peer=>({peer,cost:cost(peer)})).sort((a,b)=>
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
    const priority=(fragment:LiveFragment)=>urgent.includes(fragment)?0:opening.get(fragment.id)||o.cursor?.(fragment)||o.refill?.(fragment)?1:o.prefer?.(fragment)||o.granted?.(fragment)?2:3;
    const earliest=settings.fillOrder==='earliest'||o.inOrder?.()===true;
    rest.sort((a,b)=>priority(a)-priority(b)||(priority(a)<3||earliest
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
        wakeIn=Math.min(wakeIn,patience(peer,fragment,isUrgent),o.peerBackupMs?.(peer,fragment)??Infinity);
        continue;
      }
      if(flight.size!==1)continue;
      const first=flight.values().next().value!;
      // A shared copy can become available after the direct host request joined its queue.
      // Keep that request until one supplier verifies the object, including if the helper fails.
      if(o.preferred&&!first.flowing&&!first.controller.signal.aborted&&active<limit){
        const shared=free(fragment,first.peer).find(peer=>canStart(peer)&&o.preferred!(peer,fragment,first.peer));
        if(shared!==undefined){
          hedges++;start(shared,fragment);active++;continue;
        }
      }
      const backupMs=o.peerBackupMs?.(first.peer,fragment);
      if(backupMs!==undefined){
        const left=first.began+backupMs-t;
        if(left>0)wakeIn=Math.min(wakeIn,left);
        else{
          const eligible=(peer:string)=>peer!==first.peer&&!o.fallback?.(peer)&&canStart(peer);
          const backups=free(fragment,first.peer).filter(eligible);
          if(!backups.length&&makeRoom(fragment,eligible))return;
          if(backups.length&&!first.controller.signal.aborted){
            if(active>=limit){release(first);return;}
            hedges++;start(choose(backups,fragment,isUrgent),fragment);active++;continue;
          }
        }
      }
      if(openingTurn&&first.flowing)continue;
      // Still waiting in one person's queue when someone else who holds it is free: go to them instead.
      if(!first.flowing){
        const waited=t-first.began-settings.moveAfterMs;
        if(waited<0)wakeIn=Math.min(wakeIn,-waited);
        else{
          const idle=free(fragment,first.peer).filter(peer=>!busy(peer)&&canStart(peer)&&!o.fallback?.(peer));
          if(idle.length&&!first.controller.signal.aborted){release(first);return;}
        }
      }
      if(active>=limit)continue;
      const due=first.began+patience(first.peer,fragment,isUrgent)-t;
      if(due>0){wakeIn=Math.min(wakeIn,due);continue;}
      const candidates=free(fragment,first.peer).filter(canStart);
      if(!candidates.length)continue;
      // What is about to play is asked for twice and the first copy wins. Anything else is moved instead:
      // the stuck request is withdrawn, so no one sends the same fragment here twice.
      if(!isUrgent){
        // A helper outage should never cancel a peer transfer. Only ordinary peers replace queued lookahead.
        if(!o.fallback||candidates.some(peer=>!o.fallback!(peer))){release(first);return;}
        continue;
      }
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
    deferQueuedSupplier(id,peer){
      const flight=flights.get(id);
      if(flight?.size!==1)return;
      const attempt=flight.values().next().value!;
      if(attempt.peer!==peer||attempt.flowing||attempt.controller.signal.aborted)return;
      attempt.controller.abort();
      moves++;
      wake();
    },
    cancelSupplier(id,peer){
      for(const attempt of flights.get(id)??[])if(attempt.peer===peer)attempt.controller.abort();
      wake();
    },
    activeSupplier(id,eligible,flowingOnly=false){
      const attempt=activeAttempt(id,peer=>eligible.includes(peer));
      if(attempt&&(!flowingOnly||attempt.flowing))return attempt.peer;
    },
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

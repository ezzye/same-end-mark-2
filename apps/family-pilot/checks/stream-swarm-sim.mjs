/**
 * A room on a made-up clock, for trying the stream's settings without a network (ADR-126).
 *
 * Every viewer runs the real scheduler, have-map, delay ladder and play-button rule from src/. What is made up is
 * the network: each person has an upload and a download speed, shared equally between whatever they are sending
 * or receiving at that moment, plus a fixed delay per message. Time moves only when everything that can run has
 * run, so a seed gives the same result every time.
 *
 * It is a model. It says whether the logic holds together and which settings are worth trying on real devices;
 * it does not say what a real phone on a real network will do.
 */
import {build} from 'esbuild';

export async function loadStreamModules(){
  const bundled=await build({stdin:{contents:`
    export * from './src/streaming-config';export * from './src/delay-ladder';export * from './src/stream-readiness';
    export * from './src/have-map';export * from './src/live-swarm';export * from './src/neighbour-choice';export * from './src/serve-order';export * from './src/grant-order';`,resolveDir:process.cwd(),loader:'ts'},
    bundle:true,platform:'node',format:'esm',write:false,logLevel:'silent'});
  return import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));
}

export function random(seed){
  let a=seed>>>0;
  return ()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;};
}

const SOURCE='source';
const gone=(why)=>Object.assign(Error(why),{gone:true});

/**
 * people: [{id, device:'laptop'|'phone', upBps, downBps, joinAt?, leaveAt?, serves?, dip?:{everyMs,forMs,downBps}}]
 * strategy: 'swarm' is the scheduler in src/live-swarm.ts, where each viewer asks for what it wants; 'grant' is
 * src/grant-order.ts, where whoever has upload free offers it and the receiver chooses the fragment;
 * 'one-at-a-time' is how a live cast fetched before either.
 */
export async function simulate({modules,config,seed=1,seconds=180,strategy='swarm',video,people,source={upBps:2_000_000},lossRate=0,latencyMs=40,trial:asked={}}){
  // What the search settled on for 'grant'. Each can be overridden to see what it is worth.
  const trial=strategy==='grant'?{startFrom:'edge',rare:1,startSkip:6000,fillUpload:3,...asked}:asked;
  const {createLiveSwarm,parallelRequests,createHaveMap,createDelayLadder,createStepAdvisor,streamButton,createDeliveryMeter,streamBitsPerSecond,chooseNeighbours,answerNeighbour,roomFor,neighbourLimit,chooseGrant,chooseRequest,nextToServe,sharerShouldDefer}=modules;
  const rand=random(seed),fragMs=config.fragmentSeconds*1000,endAt=seconds*1000;
  let t=0,order=0;
  const events=[];
  const at=(ms,run)=>{
    const e={t:t+Math.max(0,ms),n:order++,run};
    let lo=0,hi=events.length;
    while(lo<hi){const mid=lo+hi>>1;if(events[mid].t<e.t||events[mid].t===e.t&&events[mid].n<e.n)lo=mid+1;else hi=mid;}
    events.splice(lo,0,e);
    return ()=>{const i=events.indexOf(e);if(i>=0)events.splice(i,1);};
  };
  const now=()=>t;

  const nodes=new Map(),transfers=new Set();
  // Today's cast has no sending queue: everyone who asks is sent to at once.
  const serveAtOnce=strategy==='swarm'?config.swarm.serveAtOnce:Infinity;
  const grants=strategy==='grant',managed=strategy!=='one-at-a-time';
  const published=[];                                   // sequence -> bytes, as the sharer makes them
  const sizeOf=(node)=>Math.round(streamBitsPerSecond(config,node.device,video)*config.fragmentSeconds/8);
  const downNow=(node)=>node.dip&&t>=(node.dip.fromMs??0)&&(t-(node.dip.fromMs??0))%node.dip.everyMs<node.dip.forMs?node.dip.downBps:node.downBps;

  function rate(tr){
    const up=tr.from.upBps/Math.max(1,tr.from.sending.size),down=downNow(tr.to)/Math.max(1,tr.to.receiving.size);
    return Math.min(up,down)/8/1000;                    // bytes per millisecond
  }
  function account(tr){
    if(!tr.flowing)return;
    const bytes=Math.min(tr.left,Math.max(0,tr.rate*(t-tr.since)));
    tr.left-=bytes;tr.from.wireBytes+=bytes;tr.since=t;
  }
  function retime(node){
    for(const tr of [...node.sending,...node.receiving]){
      if(!tr.flowing)continue;
      account(tr);tr.rate=rate(tr);
      tr.cancel?.();
      tr.cancel=at(tr.rate>0?Math.max(0,tr.left)/tr.rate:1e12,()=>finish(tr));
    }
  }
  function close(tr){
    if(!transfers.delete(tr))return false;
    account(tr);tr.cancel?.();tr.from.sending.delete(tr);tr.to.receiving.delete(tr);
    const waiting=tr.from.queue.indexOf(tr);
    if(waiting>=0)tr.from.queue.splice(waiting,1);
    // A place to send has come free: the next person waiting gets it.
    while(tr.from.present&&tr.from.queue.length&&tr.from.sending.size<serveAtOnce){
      const next=nextToServe(tr.from.queue,id=>tr.from.sent.get(id)??0);
      tr.from.queue.splice(tr.from.queue.indexOf(next),1);begin(next);
    }
    retime(tr.from);retime(tr.to);
    return true;
  }
  function begin(tr){
    tr.from.sent.set(tr.fragment,(tr.from.sent.get(tr.fragment)??0)+1);
    if(tr.to.serves&&!tr.from.spread.has(Number(tr.fragment)))tr.from.spread.set(Number(tr.fragment),t);
    tr.flowing=true;tr.flowing_?.();tr.since=t;tr.from.sending.add(tr);tr.to.receiving.add(tr);retime(tr.from);retime(tr.to);
  }
  function finish(tr){
    if(!close(tr))return;
    if(tr.failAt!==undefined)return tr.no(Error('lost'));
    tr.from.sentBytes+=tr.bytes;
    at(latencyMs,()=>tr.ok({from:tr.from.id,bytes:tr.bytes}));
  }
  /** One fragment from one person to another. Rejects if they have left, do not hold it, or the link drops it. */
  function transfer(fromId,to,seq,signal,urgent=false,flowing){
    return new Promise((ok,no)=>{
      const from=nodes.get(fromId);
      if(signal.aborted)return no(Error('aborted'));
      if(!from?.present||!to.present)return at(latencyMs,()=>no(gone('left')));
      if(!from.serves||!from.held.has(seq))return at(latencyMs*2,()=>no(Error('unavailable')));
      if(from===sharer&&strategy==='swarm'&&sharerShouldDefer({urgent,beganSendingToSharerAt:from.spread.get(seq),now:t,spreadMs:config.swarm.sharerSpreadMs}))
        return at(latencyMs*2,()=>no(Error('ask a viewer')));
      const bytes=published[seq];
      const tr={peer:to.id,fragment:String(seq),askedAt:t,serves:to.serves,urgent,flowing_:flowing,from,to,bytes,left:bytes,rate:0,since:t,flowing:false,ok,no,failAt:rand()<lossRate?rand():undefined};
      if(tr.failAt!==undefined)tr.left=bytes*tr.failAt;
      transfers.add(tr);
      const abort=()=>{if(close(tr))no(Error('aborted'));};
      signal.addEventListener('abort',abort,{once:true});
      // The request travels first; bytes flow after it arrives.
      at(latencyMs,()=>{
        if(!transfers.has(tr))return;
        if(!from.present){close(tr);return no(gone('left'));}
        if(from.sending.size<serveAtOnce)begin(tr);else from.queue.push(tr);
      });
    });
  }

  // ---- strategy 'grant': the sender offers a place, the receiver chooses the fragment (src/grant-order.ts) ----
  const slots=(node)=>{
    const base=trial.slots??1;
    if(!trial.fillUpload)return base;
    // A receiver on a slow connection cannot take all this sender can give: open another place.
    let used=0;for(const tr of node.sending)used+=tr.rate*8000;
    return node.sending.size>=base&&used<node.upBps*0.8?Math.min(node.sending.size+1,trial.fillUpload):base;
  };
  function kick(node){
    if(!grants||node.kicked||!node.present)return;
    node.kicked=true;at(0,()=>{node.kicked=false;offer(node);});
  }
  function offer(node){
    if(!node.present||!node.serves)return;
    while(node.sending.size+node.pending<slots(node)){
      const neighbours=[];let wake=Infinity;
      for(const id of node.neighbours){
        const n=nodes.get(id);
        if(!n?.present||n===sharer||node.sendingTo.has(id))continue;
        const until=node.declined.get(id);
        if(until!==undefined){if(until>t){wake=Math.min(wake,until-t);continue;}node.declined.delete(id);}
        const base=node.baseSeen.get(id);
        if(base===undefined)continue;
        const lacks=[];for(const seq of node.held.keys())if(seq>=base&&!node.have.has(id,seq))lacks.push(seq);
        lacks.sort((a,b)=>a-b);
        const urgent=node.urgentSeen.get(id);
        neighbours.push({id,spreads:n.serves,capacity:n.serves?(trial.equalCapacity?1:n.upBps/reference.bits):0,lacks,urgent:urgent!==undefined&&node.held.has(urgent)?urgent:undefined,given:node.given.get(id)??0});
      }
      const grant=chooseGrant({sharer:node===sharer,others:Math.max(1,[...nodes.values()].filter(n=>n.present&&n!==sharer).length-1),neighbours,fresh:seq=>!node.spread.has(seq),holders:trial.rare===undefined?undefined:seq=>node.have.holders(seq,node.neighbours).length,rare:trial.rare,random:rand});
      if(!grant){if(wake<Infinity)at(wake+1,()=>kick(node));return;}
      const to=nodes.get(grant.id);
      node.pending++;node.sendingTo.add(to.id);
      at(latencyMs,()=>{
        const seq=to.present&&node.present?to.pick(node,grant.sequences):undefined;
        const first=seq!==undefined&&node===sharer&&to.serves&&!node.spread.has(seq);
        if(first){node.spread.set(seq,t);node.given.set(to.id,(node.given.get(to.id)??0)+1);}
        // A first copy that never arrives was not a first copy: the fragment is still the sharer's to spread.
        const undo=()=>{if(first&&!to.held.has(seq)){node.spread.delete(seq);node.given.set(to.id,Math.max(0,(node.given.get(to.id)??1)-1));}};
        at(latencyMs,()=>{
          node.pending--;
          if(seq===undefined||!node.present||!to.present||!node.held.has(seq)){
            undo();node.sendingTo.delete(to.id);to.flight?.delete(seq);node.declined.set(to.id,t+(trial.declineMs??400));kick(node);return;
          }
          const bytes=published[seq],began=t;
          const done=()=>{node.sendingTo.delete(to.id);to.flight.delete(seq);kick(node);kick(to);};
          const tr={peer:to.id,fragment:String(seq),askedAt:t,serves:to.serves,urgent:false,from:node,to,bytes,left:bytes,rate:0,since:t,flowing:false,
            ok:()=>{done();to.receive(seq,node.id,began);},no:()=>{undo();done();},failAt:rand()<lossRate?rand():undefined};
          if(tr.failAt!==undefined)tr.left=bytes*tr.failAt;
          transfers.add(tr);begin(tr);
        });
      });
    }
  }

  function link(a,b){a.neighbours.add(b.id);b.neighbours.add(a.id);}
  function unlink(a,b){
    for(const [x,y] of [[a,b],[b,a]]){x.neighbours.delete(y.id);x.have?.forget(y.id);x.baseSeen?.delete(y.id);x.urgentSeen?.delete(y.id);x.swarm?.wake();}
  }
  const counted=(ids)=>[...ids].map(id=>{
    const n=nodes.get(id);
    return {id,neighbours:n.neighbours.size,serves:n.serves,sharer:n===sharer,leaves:[...n.neighbours].filter(x=>!nodes.get(x).serves).length};
  });
  function topUp(node){
    if(!node.present)return;
    const waited=config.swarm.strandedAfterSeconds*1000;
    const fed=[...node.neighbours].some(id=>nodes.get(id).serves);
    const stranded=node!==sharer&&(!fed||t-node.joinedAt>waited&&t-node.heardAt>waited);
    const present=counted([...nodes.values()].filter(n=>n!==node&&n.present).map(n=>n.id));
    for(const id of chooseNeighbours({mine:counted(node.neighbours),serves:node.serves,sharer:node===sharer,present,settings:config.swarm,stranded,random:rand})){
      if(node.neighbours.size>=neighbourLimit(config.swarm,node===sharer)){
        const spare=roomFor(counted(node.neighbours));
        if(!spare)break;
        unlink(node,nodes.get(spare));
      }
      const n=nodes.get(id),answer=answerNeighbour({mine:counted(n.neighbours),sharer:n===sharer,settings:config.swarm,asker:{serves:node.serves,stranded}});
      if(!answer.accept)continue;
      if(answer.release)unlink(n,nodes.get(answer.release));
      link(node,n);
      // New neighbours tell each other what they already hold, and the newest fragment they know of.
      for(const [x,y] of [[node,n],[n,node]])at(latencyMs,()=>{
        if(!x.present||!y.present)return;
        if(grants){if(x.base!==undefined)y.baseSeen.set(x.id,x.base);kick(y);}
        if((x.serves||grants)&&x.held.size){const seqs=[...x.held.keys()];y.have?.note(x.id,Math.max(Math.min(...seqs),Math.max(...seqs)-500),Math.max(...seqs));}
        if(x.newest>=0)hear(y,x.newest);
        y.swarm?.wake();
      });
    }
  }
  /** A person learns that fragments up to seq exist, and passes it on once. */
  function hear(node,seq){
    if(!node.present||seq<=node.newest)return;
    node.newest=seq;node.heardAt=t;
    for(const id of node.neighbours)at(latencyMs,()=>{const n=nodes.get(id);if(n)hear(n,seq);});
    node.onHead?.(seq);
  }
  function hold(node,seq){
    node.held.set(seq,published[seq]);node.cacheBytes+=published[seq];
    node.peakCache=Math.max(node.peakCache,node.cacheBytes);
    if(node.serves||grants)for(const id of node.neighbours)at(latencyMs,()=>{const n=nodes.get(id);if(n?.present){n.have?.note(node.id,seq);n.swarm?.wake();if(grants)kick(n);}});
    if(grants)kick(node);
  }
  function leave(node){
    if(!node.present)return;
    node.present=false;node.leftAt=t;node.swarm?.close();node.stopped=true;
    for(const tr of [...node.sending,...node.receiving,...node.queue])if(close(tr))tr.no(gone('left'));
    for(const id of node.neighbours){const n=nodes.get(id);n.neighbours.delete(node.id);n.have?.forget(node.id);n.baseSeen?.delete(node.id);n.urgentSeen?.delete(node.id);n.sendingTo?.delete(node.id);n.swarm?.wake();kick(n);}
    node.neighbours.clear();
  }

  // The sharer.
  const sharer={id:SOURCE,device:'laptop',present:true,serves:true,upBps:source.upBps,downBps:1e9,neighbours:new Set(),
    sending:new Set(),receiving:new Set(),queue:[],sent:new Map(),spread:new Map(),held:new Map(),cacheBytes:0,peakCache:0,sentBytes:0,wireBytes:0,newest:-1,joinedAt:0,heardAt:0,
    pending:0,sendingTo:new Set(),declined:new Map(),given:new Map(),baseSeen:new Map(),urgentSeen:new Map(),have:grants?createHaveMap():undefined};
  nodes.set(SOURCE,sharer);
  const reference={device:'laptop'};reference.bits=streamBitsPerSecond(config,'laptop',video);
  const publish=()=>{
    const seq=published.length;
    published.push(sizeOf(reference));
    hold(sharer,seq);hear(sharer,seq);
    const keep=Math.ceil(config.headRetentionSeconds/config.fragmentSeconds);
    if(sharer.held.has(seq-keep)){sharer.cacheBytes-=sharer.held.get(seq-keep);sharer.held.delete(seq-keep);}
    if(t+fragMs<=endAt)at(fragMs,publish);
  };
  at(fragMs,publish);

  function viewer(spec){
    const node={id:spec.id,device:spec.device??'laptop',present:false,serves:spec.serves!==false,upBps:spec.upBps,downBps:spec.downBps,dip:spec.dip,
      neighbours:new Set(),sending:new Set(),receiving:new Set(),queue:[],sent:new Map(),spread:new Map(),held:new Map(),cacheBytes:0,peakCache:0,sentBytes:0,wireBytes:0,newest:-1,heardAt:0,
      pending:0,sendingTo:new Set(),declined:new Map(),given:new Map(),baseSeen:new Map(),urgentSeen:new Map(),flight:new Set(),
      fromSource:0,fromPeers:0,stalls:0,stallTimes:[],stalledMs:0,playedMs:0,skips:0,startupMs:null,lowerQuality:false,state:'filling',joinedAt:0};
    nodes.set(node.id,node);
    const device=config.devices[node.device],bits=streamBitsPerSecond(config,node.device,video);
    const share=device.cacheBytes*config.cacheShareForStream;
    const ladder=createDelayLadder({config,device:node.device,bitsPerSecond:bits,now}),meter=createDeliveryMeter({now}),advise=createStepAdvisor({config,now});
    let first=null,position=0,wanted=-1;                // position: milliseconds of programme, from fragment 0
    const index=()=>Math.floor(position/fragMs);
    const speed=()=>meter.bitsPerSecond(Math.max(20_000,ladder.delaySeconds()*2000));
    const buffered=()=>{let seq=index(),ms=-(position%fragMs);while(node.held.has(seq)){ms+=fragMs;seq++;}return Math.max(0,ms);};
    const received=(seq,from)=>{
      if(node.stopped||node.held.has(seq)||seq<index())return;
      hold(node,seq);
      if(from===SOURCE)node.fromSource+=published[seq];else node.fromPeers+=published[seq];
    };
    const forgetBefore=(seq)=>{
      let dropped=false;
      for(const [held,bytes] of node.held)if(held<seq){node.held.delete(held);node.cacheBytes-=bytes;dropped=true;}
      if(dropped&&(node.serves||grants))for(const id of node.neighbours)at(latencyMs,()=>nodes.get(id)?.have?.dropped(node.id,seq));
    };
    const want=()=>{
      if(first===null)return;
      for(let seq=Math.max(wanted+1,first,index());seq<=node.newest;seq++){
        wanted=seq;
        if(!node.held.has(seq))node.swarm?.want({id:String(seq),sequence:seq,bytes:published[seq]});
      }
    };
    const skipTo=(seq)=>{position=seq*fragMs;first=seq;wanted=seq-1;node.swarm?.dropBelow(seq);forgetBefore(seq);want();};

    const urgent=f=>node.state!=='filling'&&f.sequence<index()+config.swarm.urgentFragments+1;
    if(grants){
      node.have=createHaveMap();
      node.receive=(seq,from,began)=>{meter.add(began,t,published[seq]);received(seq,from);};
      node.pick=(granter,only)=>{
        if(first===null||node.stopped||node.flight.size>=config.swarm.maxRequests)return undefined;
        const available=[];
        for(let seq=index();seq<=node.newest;seq++)if(!node.held.has(seq)&&!node.flight.has(seq)&&granter.held.has(seq)&&(!only||only.includes(seq)))available.push(seq);
        const seq=only&&available.length?Math.min(...available):chooseRequest({available,position:index(),soon:trial.soon??3,holders:s=>node.have.holders(s,node.neighbours).length});
        if(seq!==undefined)node.flight.add(seq);
        return seq;
      };
      const tell=()=>{
        const base=first===null?undefined:index();
        if(base!==node.base){node.base=base;for(const id of node.neighbours)at(latencyMs,()=>{const n=nodes.get(id);if(n?.present){n.baseSeen.set(node.id,base);kick(n);}});}
        let urgent;
        if(first!==null&&(node.state==='stalled'||node.state==='playing'&&buffered()<config.swarm.urgentFragments*fragMs||trial.urgentWhileFilling&&node.state==='filling')){urgent=index();while(node.held.has(urgent))urgent++;if(urgent>node.newest||node.flight.has(urgent))urgent=undefined;}
        if(urgent!==node.urgentTold){node.urgentTold=urgent;for(const id of node.neighbours)at(latencyMs,()=>{const n=nodes.get(id);if(n?.present){if(urgent===undefined)n.urgentSeen.delete(node.id);else n.urgentSeen.set(node.id,urgent);kick(n);}});}
      };
      node.tell=tell;
    } else if(strategy==='swarm'){
      node.have=createHaveMap();
      node.swarm=createLiveSwarm({weighted:true,
        catchUp:modules.catchUpWindow(config.delayLadderSeconds[config.devices[node.device].startRung-1],config.fragmentSeconds,config.ready.playWhenSlowAtFraction),
        settings:config.swarm,now,timer:at,rank:peer=>peer===SOURCE?1:0,salt:Math.floor(rand()*0x100000000),
        urgent,parallel:()=>parallelRequests({deliveryBitsPerSecond:speed(),fragmentBytes:published[published.length-1],settings:config.swarm}),
        holders:f=>node.have.holders(f.sequence,node.neighbours),
        fetch:(peer,f,signal,flowing)=>transfer(peer,node,f.sequence,signal,urgent(f),flowing),
        deliver:(f,value,peer,began,ended)=>{meter.add(began,ended,f.bytes);received(f.sequence,peer);}});
      node.onHead=want;
    } else {
      // Today's live cast: one fragment at a time, forwarding viewers first in name order, then the sharer,
      // without knowing who holds it. Three tries, half a second apart, then start the round again.
      let running=false;
      const loop=async()=>{
        if(running)return;running=true;
        while(!node.stopped&&first!==null){
          const seq=Math.max(first,index(),...[...node.held.keys()].map(k=>k+1));
          if(seq>node.newest)break;
          const suppliers=[...node.neighbours].filter(id=>id!==SOURCE&&nodes.get(id)?.serves).sort();
          if(node.neighbours.has(SOURCE))suppliers.push(SOURCE);
          let got=false;
          for(const peer of suppliers){
            const began=t;
            try{await transfer(peer,node,seq,new AbortController().signal);meter.add(began,t,published[seq]);received(seq,peer);got=true;break;}catch{/* next supplier */}
            if(node.stopped)break;
          }
          if(!got)await new Promise(r=>at(500,r));
        }
        running=false;
      };
      node.onHead=()=>void loop();
    }

    const tickMs=250;
    const tick=()=>{
      if(node.stopped)return;
      at(tickMs,tick);
      if(node.newest<0)return;
      const keep=Math.ceil(config.headRetentionSeconds/config.fragmentSeconds);
      const delayFragments=Math.ceil((managed?ladder.delaySeconds():config.fragmentSeconds*3)/config.fragmentSeconds);
      if(first===null){skipTo(trial.startFrom==='edge'?node.newest:Math.max(0,node.newest-delayFragments+1));node.onHead?.(node.newest);}
      // Fallen off the end of what anyone still lists: jump back to the chosen delay.
      if(index()<node.newest-keep){node.skips++;skipTo(Math.max(0,node.newest-delayFragments+1));node.state=node.state==='playing'?'stalled':node.state;}
      // Not yet playing, and the first fragment wanted has not come while later ones have: begin from those instead.
      if(trial.startSkip&&node.startupMs===null){
        let hole=index();while(node.held.has(hole))hole++;
        const later=[...node.held.keys()].filter(k=>k>hole).sort((x,y)=>x-y)[0];
        if(later===undefined||node.hole!==hole){node.hole=hole;node.holeSince=t;}
        else if(t-node.holeSince>trial.startSkip){skipTo(later);node.hole=undefined;}
      }
      const ahead=buffered()/1000;
      if(node.state==='playing'){
        if(node.held.has(index())){position+=tickMs;node.playedMs+=tickMs;}
        else{
          node.state='stalled';node.stalls++;node.stallTimes.push(t-node.joinedAt);
          if(managed)ladder.stall();
        }
      } else {
        if(node.state==='stalled')node.stalledMs+=tickMs;
        const caughtUp=index()+Math.round(ahead*1000/fragMs)>=node.newest;
        const ready=managed
          ?streamButton({config,hasStream:true,bufferedSeconds:ahead,delaySeconds:ladder.delaySeconds(),deliveryBitsPerSecond:speed(),streamBitsPerSecond:bits,caughtUp}).state==='ready'
          :ahead>=1;
        if(ready){
          if(node.startupMs===null)node.startupMs=t-node.joinedAt;
          node.state='playing';
          // A slow fill leaves the viewer further behind than the rung asks for. Move up to the rung's delay,
          // as far as what is already held allows, so memory stays within what the rung was sized for.
          if(managed){
            const target=(node.newest+1)*fragMs-ladder.delaySeconds()*1000;
            if(target>position&&target<=position+ahead*1000)position=target;
          }
        }
      }
      if(managed&&advise({state:node.state,deliveryBitsPerSecond:speed(),streamBitsPerSecond:bits,rung:ladder.rung(),topRung:ladder.topRung()})==='lower-quality')node.lowerQuality=true;
      // Keep what has played while there is room: someone further behind may still want it.
      if(node.cacheBytes>share){
        let seq=Math.min(...node.held.keys());
        while(node.cacheBytes>share&&seq<index()-1)seq++,forgetBefore(seq);
      }
      node.swarm?.dropBelow(index());
      node.tell?.();
      node.rung=managed?ladder.rung():0;
      node.at=index();node.missing=[];for(let seq=index();seq<=node.newest&&node.missing.length<8;seq++)if(!node.held.has(seq))node.missing.push(seq);node.speed=speed();node.left=node.swarm?.stats();
    };
    at(spec.joinAt??0,()=>{node.present=true;node.joinedAt=t;node.heardAt=t;topUp(node);at(tickMs,tick);});
    if(spec.leaveAt!==undefined)at(spec.leaveAt,()=>leave(node));
    if(spec.dip){
      // The speed changes at each edge of a dip, so anything in flight is re-timed there.
      const edge=(ms)=>at(ms,()=>{if(node.stopped)return;retime(node);const into=(t-(spec.dip.fromMs??0))%spec.dip.everyMs;edge(into<spec.dip.forMs?spec.dip.forMs-into:spec.dip.everyMs-into);});
      edge(spec.dip.fromMs??0);
    }
    return node;
  }
  const viewers=people.map(viewer);
  // People keep looking for neighbours, so a gap left by someone leaving gets filled.
  const mend=()=>{for(const node of nodes.values())if(node.present)topUp(node);if(t<endAt)at(5000,mend);};
  at(5000,mend);

  for(;;){
    for(let i=0;i<12;i++)await Promise.resolve();
    const e=events[0];
    if(!e||e.t>endAt)break;
    events.shift();t=e.t;e.run();
  }
  t=endAt;
  for(const tr of transfers)account(tr);
  for(const node of nodes.values()){node.stopped=true;node.swarm?.close();}

  const per=viewers.map(n=>{
    const present=(n.leftAt??endAt)-n.joinedAt,watching=n.playedMs+n.stalledMs;
    return {id:n.id,device:n.device,startupMs:n.startupMs,stalls:n.stalls,stallTimes:n.stallTimes,stalledMs:n.stalledMs,playedMs:n.playedMs,
      rebuffer:watching?n.stalledMs/watching:(n.startupMs===null?1:0),neverStarted:n.startupMs===null&&present>20_000,
      rung:n.rung??0,peakCacheBytes:n.peakCache,fromSource:n.fromSource,fromPeers:n.fromPeers,sentBytes:n.sentBytes,skips:n.skips,lowerQuality:n.lowerQuality,
      at:n.at,newest:n.newest,missing:n.missing,state:n.state,speed:n.speed,neighbours:[...n.neighbours],left:n.left,
      hedges:n.swarm?.stats().hedges??0,requests:n.swarm?.stats().requests??0};
  });
  const sum=(f)=>per.reduce((a,p)=>a+f(p),0),starts=per.map(p=>p.startupMs).filter(v=>v!==null).sort((a,b)=>a-b);
  const total=sum(p=>p.fromSource+p.fromPeers),watched=sum(p=>p.playedMs+p.stalledMs);
  return {strategy,seed,seconds,people:per.length,per,
    rebuffer:watched?sum(p=>p.stalledMs)/watched:1,
    sourceShare:total?sum(p=>p.fromSource)/total:1,
    sourceUploadBps:sharer.sentBytes*8/seconds,
    sourceWireUploadBps:sharer.wireBytes*8/seconds,
    medianStartupMs:starts.length?starts[starts.length>>1]:null,
    neverStarted:per.filter(p=>p.neverStarted).length,
    stalls:sum(p=>p.stalls),skips:sum(p=>p.skips),lowerQuality:per.filter(p=>p.lowerQuality).length};
}

/** A room of people who all joined around the same time. */
export function room({laptops=0,phones=0,laptop={upBps:5_000_000,downBps:30_000_000},phone={upBps:1_000_000,downBps:10_000_000,serves:true},joinWithinMs=3000,joinFromMs=60_000,seed=1}){
  const rand=random(seed*7919+1),people=[];
  for(let i=0;i<laptops;i++)people.push({id:'laptop-'+String(i).padStart(2,'0'),device:'laptop',...laptop,joinAt:joinFromMs+rand()*joinWithinMs});
  for(let i=0;i<phones;i++)people.push({id:'phone-'+String(i).padStart(2,'0'),device:'phone',...phone,joinAt:joinFromMs+rand()*joinWithinMs});
  return people;
}

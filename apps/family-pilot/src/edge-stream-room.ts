import {randomKey, signHead, verifyHead} from './authority';
import type {LiveControlMessage, LiveHead, MediaInput, ObjectDescriptor, PeerEngine} from './contracts';
import {createHaveMap} from './have-map';
import {createLiveSwarm, parallelRequests} from './live-swarm';
import {createDeliveryMeter} from './stream-readiness';
import {createStreamNetworkPolicy} from './stream-network-policy';
import type {DeviceClass, StreamingConfig} from './streaming-config';

export type PictureSink = {
  append(d:ObjectDescriptor, bytes:Uint8Array, timing?:{beganMs:number;endedMs:number}):Promise<void>;
  setStreamAvailable(value:boolean):void;
  setSuppliers(n:number):void;
  setCaughtUp(value:boolean):void;
  snapshot():{bufferedSeconds:number;bufferTargetSeconds?:number;pausedByUser:boolean;state?:string;qualityAdvice?:'hold'|'lower-quality';stalled?:boolean;playing?:boolean;away?:boolean;breakMode?:string;breakSoundChosen?:boolean};
  restoreBreak?(mode:'sound'|'words',chosen:boolean):void;
  setNetworkPaused?(paused:boolean):void;
  setWaitingForPicture?(reason:'gap'|'refilling'|null):void;
  pause?():void;
  fail?(detail?:string):void;
  close():Promise<void>;
};
type Options = {
  roomId:string; sourceKey:string; privateKey?:CryptoKey; selfId:string; engine:PeerEngine;
  config:StreamingConfig; device:DeviceClass; current():boolean; isHost(id:string):boolean;
  forward():boolean; openPicture():PictureSink; now?:()=>number;
};
type StreamTransfer={bytes:Uint8Array;remote:boolean};
type Ready = StreamTransfer & {d:ObjectDescriptor; beganMs:number; endedMs:number; arrivedAt:number};
type PendingProbe={item:Ready;before:number;exact:boolean};
type ProbeTarget={part:ObjectDescriptor;peer?:string};

/** A signed sliding head travels over existing admitted RTC links. Old clients keep their normal room feed. */
export function createEdgeStreamRoom(o:Options){
  const {config,engine}=o;
  const clock=o.now??(()=>performance.now());
  const device=config.devices[o.device];
  const retention=Math.ceil(config.headRetentionSeconds/config.fragmentSeconds);
  const windowSize=Math.min(24,Math.ceil(config.delayLadderSeconds[device.startRung-1]/config.fragmentSeconds)+3);
  const byteLimit=Math.floor(device.cacheBytes*config.cacheShareForStream);
  const media=new Map<number,ObjectDescriptor>(), known=new Map<string,ObjectDescriptor>();
  const ready=new Map<number,Ready>(), peers=new Set<string>();
  const needsBackfill=new Set<string>();
  // Source-signed heads remain compatible with PR #545; replay them in order.
  const history=new Map<number,LiveHead>(), outbound=new Map<string,LiveHead[]>();
  let pumpTimer:ReturnType<typeof setTimeout>|undefined;
  const pendingHave=new Map<string,Map<string,number>>();
  const advertised=new Map<string,Map<string,{epoch:string;d:ObjectDescriptor}>>();
  const urgentClaims=new Map<string,{hash:string;until:number}>(), spreadStarted=new Map<string,number>();
  const directRepairs=new Set<string>();
  const repairDelay=200+(Array.from(o.selfId).reduce((n,c)=>Math.imul(n,31)+c.charCodeAt(0),0)>>>0)%601;
  const repairEvidenceMs=2*config.fragmentSeconds*1000;
  let repairEvidence:{hash:string;at:number}|undefined;
  let repairWake:ReturnType<typeof setTimeout>|undefined;
  let activeDirectRepair:{hash:string}|undefined;
  let have=createHaveMap(), meter=createDeliveryMeter();
  const network=createStreamNetworkPolicy({cooldownMs:config.slowPicture.pauseSeconds*1000,probeMs:config.slowPicture.probeSeconds*1000,minimumBitsPerSecond:config.renditions[device.video].bitsPerSecond});
  let legacyHead:LiveHead|undefined;
  const routes=new Map<string,{from:string;until:number}>();
  let head:LiveHead|undefined, epoch='', init:ObjectDescriptor|undefined, next=0, sequence=0, lastIssued=0;
  let sink:PictureSink|undefined, draining=false, closed=false, initAppended=false, failedDecoder=false;
  let lastSignature='', published=0, receivedFromHost=0, receivedFromViewers=0, appended=0, approximateBytes=0;
  let sampleBytes=100_000, changing=0, publication=0, missingSequence=0, missingSince=0;
  let replacement:{first:number;last:number;until:number}|undefined;
  let pendingProbe:PendingProbe|undefined,probeOnly:string|undefined;
  let localInit:Ready|undefined, localLatest:Ready|undefined, verifiedInit:Ready|undefined, lastPlayableProgress=clock();
  let wasAway=false;
  const receivedSizes:number[]=[];
  const pictureRate=()=>receivedSizes.length<3?config.renditions[device.video].bitsPerSecond:receivedSizes.reduce((a,b)=>a+b,0)*8/(receivedSizes.length*config.fragmentSeconds);
  const current=()=>!closed&&o.current();
  const fresh=()=>!!head&&head.expiresAtMs>Date.now()&&!head.ended&&current();
  function links(){
    // Ring neighbours see each other even when more people join than one device should serve.
    const sorted=[...peers,o.selfId].sort(), index=sorted.indexOf(o.selfId);
    const count=Math.min(peers.size,config.swarm.maxNeighbours), links:string[]=[];
    for(let n=1;links.length<count;n++){
      for(const offset of [n,-n]){
        const id=sorted[(index+offset+sorted.length)%sorted.length];
        if(id!==o.selfId&&!links.includes(id))links.push(id);
        if(links.length===count)break;
      }
    }
    // Keep a ready host link inside the same cap. The viewer with the last
    // surviving host link must be able to seed the rest of the ring.
    if(!o.privateKey&&links.length&&!links.some(id=>o.isHost(id))){
      const source=sorted.find(id=>id!==o.selfId&&o.isHost(id));
      if(source)links[links.length-1]=source;
    }
    return links;
  }
  const holds=(d:ObjectDescriptor)=>!!engine.has(d.infoHash);
  function canServe(hash:string,peer?:string){return fresh()&&o.forward()&&known.has(hash)&&(!peer||peers.has(peer));}
  function urgent(hash:string,peer:string){const claim=urgentClaims.get(peer);return canServe(hash,peer)&&claim?.hash===hash&&claim.until>Date.now();}
  function defer(hash:string,peer:string){
    const d=known.get(hash),started=spreadStarted.get(hash);
    return !!o.privateKey&&!!d&&fresh()&&compact(peer)&&started!==undefined&&Date.now()-started<config.swarm.sharerSpreadMs&&
      have.holders(d.sequence,links()).some(id=>id!==peer);
  }
  function noteHave(peer:string,hash:string,seq:number){
    have.note(peer,seq);
    if(o.privateKey&&!spreadStarted.has(hash)){spreadStarted.set(hash,Date.now());while(spreadStarted.size>retention+1)spreadStarted.delete(spreadStarted.keys().next().value!);}
  }
  function offer(id:string,d:ObjectDescriptor){
    if(!engine.announceLiveHave?.(id,d))return false;
    const sent=advertised.get(id)??new Map();sent.set(d.infoHash,{epoch,d});advertised.set(id,sent);return true;
  }
  function announce(d:ObjectDescriptor){if(o.forward())for(const id of links())if(!offer(id,d))needsBackfill.add(id);}
  // Inspect without touching TTL. Individual objects (including init) can be evicted.
  function reconcile(){
    const forwarding=o.forward()&&fresh();
    for(const [id,entries] of advertised){
      for(const [hash,claim] of entries){
        const present=engine.inspectCache?.(hash)??engine.peek?.(hash)??engine.has(hash);
        if(forwarding&&claim.epoch===epoch&&known.has(hash)&&present)continue;
        if(!forwarding&&!head?.ended)engine.revokeServe?.(id,hash);
        if(engine.sendLiveWithdraw?.(id,claim.epoch,claim.d)){entries.delete(hash);continue;}
        // Legacy prefix withdrawal is conservative; backfill remaining objects.
        if(engine.sendLiveDropped?.(id,claim.d.sequence+1)){
          for(const [key,value] of entries)if(value.d.sequence<=claim.d.sequence)entries.delete(key);
          needsBackfill.add(id);
        }
      }
      if(!entries.size)advertised.delete(id);
    }
  }
  function forwardingChanged(){
    if(!o.forward())for(const id of peers)for(const d of known.values())engine.revokeServe?.(id,d.infoHash);
    reconcile();
    if(o.forward())for(const id of links())needsBackfill.add(id);
  }
  function schedulePump(){if(!pumpTimer&&current())pumpTimer=setTimeout(pump,50);}
  function enqueue(peer:string,h:LiveHead){
    const q=outbound.get(peer)??[];
    if(!q.some(x=>x.epochId===h.epochId&&x.sequence===h.sequence))q.push(h);
    while(q.length>windowSize+1)q.shift();
    outbound.set(peer,q);schedulePump();
  }
  function pump(){
    pumpTimer=undefined;if(!current())return;
    for(const [peer,q] of outbound){
      if(!links().includes(peer)){outbound.delete(peer);continue;}
      while(q.length&&(q[0].expiresAtMs<=Date.now()||q[0].epochId!==epoch))q.shift();
      const h=q[0];if(!h){outbound.delete(peer);continue;}
      if(engine.sendLiveHead?.(peer,h)){
        q.shift();
        if(!h.ended&&o.forward())for(const d of h.objects)if(holds(d)&&!offer(peer,d))needsBackfill.add(peer);
        if(!q.length)outbound.delete(peer);
      }
    }
    if(outbound.size)schedulePump();
  }
  function remember(h:LiveHead){
    history.set(h.sequence,h);
    while(history.size>retention+1)history.delete(Math.min(...history.keys()));
  }
  const compact=(id:string)=>engine.liveCompact?.(id)??true;
  function requestLegacy(){
    if(o.privateKey||!head||!links().some(id=>!compact(id)))return;
    const id=randomKey();routes.set(id,{from:'',until:Date.now()+10000});
    for(const peer of links())if(compact(peer))engine.sendLiveHead?.(peer,{capability:'edge-stream/window-request',id,hops:4});
    while(routes.size>128)routes.delete(routes.keys().next().value!);
  }
  async function legacyControl(peer:string,value:Record<string,unknown>){
    const id=value.id;if(typeof id!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(id))return;
    if(value.capability==='edge-stream/window-request'){
      if(!Number.isInteger(value.hops)||Number(value.hops)<1||Number(value.hops)>4||routes.has(id))return;
      routes.set(id,{from:peer,until:Date.now()+10000});while(routes.size>128)routes.delete(routes.keys().next().value!);
      if(o.privateKey&&legacyHead&&legacyHead.expiresAtMs>Date.now())engine.sendLiveHead?.(peer,{capability:'edge-stream/window-response',id,head:legacyHead});
      else if(Number(value.hops)>1)for(const nextPeer of links())if(nextPeer!==peer&&compact(nextPeer))engine.sendLiveHead?.(nextPeer,{capability:'edge-stream/window-request',id,hops:Number(value.hops)-1});
    }else if(value.capability==='edge-stream/window-response'){
      const route=routes.get(id),h=value.head as LiveHead;if(!route||route.until<Date.now()||!h)return;
      try{await verifyHead(h,o.roomId,o.sourceKey)}catch{return}
      if(!current()||!peers.has(peer)||!head||h.epochId!==epoch||h.sequence>head.sequence||h.expiresAtMs<=Date.now())return;
      if(route.from){if(peers.has(route.from))engine.sendLiveHead?.(route.from,{capability:'edge-stream/window-response',id,head:h});}
      else if(!legacyHead||h.sequence>legacyHead.sequence){legacyHead=h;for(const target of links())if(!compact(target)){outbound.delete(target);enqueue(target,h);}}
      routes.delete(id);
    }
  }
  function sendCurrent(peer:string){
    if(!head||!current()||head.expiresAtMs<=Date.now())return;
    if(!compact(peer)){if(legacyHead&&legacyHead.epochId===epoch&&legacyHead.expiresAtMs>Date.now()){outbound.delete(peer);enqueue(peer,legacyHead)}else requestLegacy();needsBackfill.delete(peer);return;}
    const recent=[...history.values()].filter(h=>h.epochId===epoch&&h.expiresAtMs>Date.now())
      .sort((a,b)=>a.sequence-b.sequence).slice(-windowSize);
    for(const h of recent.length?recent:[head])enqueue(peer,h);
    needsBackfill.delete(peer);
  }
  function fanout(exclude?:string){for(const id of links())if(id!==exclude){if(compact(id))enqueue(id,head!);else if(legacyHead&&legacyHead.sequence===head!.sequence){outbound.delete(id);enqueue(id,legacyHead)}}if(links().some(id=>!compact(id))&&(!legacyHead||legacyHead.sequence<head!.sequence))requestLegacy();}
  function retain(d:ObjectDescriptor){
    if(known.has(d.infoHash))return;
    known.set(d.infoHash,d);
    if(d.kind==='init'){init=d;return;}
    media.set(d.sequence,d);approximateBytes+=d.lengthBytes;sampleBytes=d.lengthBytes;
    while(media.size>retention||approximateBytes>byteLimit){
      const seq=Math.min(...media.keys()),old=media.get(seq)!;
      media.delete(seq);known.delete(old.infoHash);directRepairs.delete(old.infoHash);ready.delete(seq);approximateBytes-=old.lengthBytes;swarm.dropBelow(seq+1,true);
    }
  }
  function restartViewer(){
    const old=sink;sink=undefined;if(old)void old.close().catch(()=>{});
    draining=false;initAppended=false;pendingProbe=undefined;ready.clear();lastPlayableProgress=clock();changing++;
  }
  function reset(){
    restartViewer();swarm.close();swarm=makeSwarm();head=undefined;init=undefined;media.clear();known.clear();
    clearTimeout(repairWake);repairWake=undefined;repairEvidence=undefined;activeDirectRepair=undefined;directRepairs.clear();
    epoch='';next=0;sequence=0;approximateBytes=0;missingSequence=0;missingSince=0;replacement=undefined;legacyHead=undefined;routes.clear();history.clear();outbound.clear();urgentClaims.clear();spreadStarted.clear();failedDecoder=false;localInit=undefined;localLatest=undefined;verifiedInit=undefined;wasAway=false;receivedSizes.length=0;have=createHaveMap();meter=createDeliveryMeter();probeOnly=undefined;network.reset();
  }
  async function drain(){
    if(draining||!sink||!fresh()||failedDecoder)return;
    const player=sink, generation=changing;draining=true;
    try{
      while(current()&&player===sink&&fresh()&&!player.snapshot().away){
        const slot=initAppended?next:0,item=ready.get(slot);if(!item)break;
        if(player.snapshot().bufferedSeconds>=config.delayLadderSeconds[device.maxRung-1]+config.fragmentSeconds)break;
        const bufferedBefore=player.snapshot().bufferedSeconds;
        await player.append(item.d,item.bytes,item);
        if(player!==sink||generation!==changing||!current())return;
        const after=player.snapshot(),grew=after.bufferedSeconds>bufferedBefore;
        if(grew)lastPlayableProgress=clock();
        ready.delete(slot);appended++;if(slot===0){initAppended=true;if(!next)next=1;}else next++;
        if(grew&&after.state==='ready'&&!after.pausedByUser&&network.state()==='cooldown'){
          resumePictureNetwork();updateViewer();
        }
      }
      player.setCaughtUp(initAppended&&next>(head?.objects.at(-1)?.sequence??0));
    }catch{
      if(player===sink){failedDecoder=true;player.fail?.();swarm.close();}
    }finally{if(generation===changing){draining=false;settlePendingProbe();}}
  }
  /** The fragment the player needs next, when it has stopped for it or is about to. */
  function waitingFor(sequence:number){
    if(sequence!==next||!sink)return false;
    const s=sink.snapshot();
    return s.stalled===true||missingSequence===sequence||s.bufferedSeconds<config.swarm.urgentFragments*config.fragmentSeconds;
  }
  function preferBufferedCursor(sequence:number){
    if(sequence!==next||!sink)return false;
    const state=sink.snapshot(),part=media.get(sequence);
    if(!state.playing||state.pausedByUser||state.away||!part)return false;
    const normal=config.swarm.urgentFragments*config.fragmentSeconds;
    const lead=normal+Math.min(config.fragmentSeconds,part.durationMs/1000);
    if(state.bufferedSeconds<normal||state.bufferedSeconds>=lead)return false;
    if(have.holders(sequence,links()).length!==1||(!ready.has(sequence+1)&&!ready.has(sequence+2)))return false;
    const rate=meter.bitsPerSecond();
    return !!rate&&part.lengthBytes*8/rate<=lead;
  }
  function repairCursor(){
    const state=sink?.snapshot();
    if(o.privateKey||!fresh()||!initAppended||!state?.stalled||state.pausedByUser||state.away||state.breakSoundChosen||state.breakMode==='words'||
       network.state()==='cooldown'||ready.has(next))return;
    return media.get(next);
  }
  function nearRepairCursor(sequence:number,cursor:number){
    const maxLead=Math.ceil(replacementSeconds('sound')/config.fragmentSeconds);
    return sequence>cursor&&sequence-cursor<=maxLead;
  }
  function noteRepairEvidence(d:ObjectDescriptor,requestedCursor:number,requestedEpoch:string){
    const cursor=repairCursor();
    if(!cursor||epoch!==requestedEpoch||cursor.sequence!==requestedCursor||
       !nearRepairCursor(d.sequence,cursor.sequence)||directRepairs.has(cursor.infoHash))return;
    const at=clock();
    if(repairEvidence?.hash===cursor.infoHash&&at-repairEvidence.at<repairEvidenceMs)return;
    repairEvidence={hash:cursor.infoHash,at};
    clearTimeout(repairWake);
    repairWake=setTimeout(()=>{repairWake=undefined;swarm.wake();},repairDelay);
  }
  function repairOwner(hash:string,offered:readonly string[],neighbours:readonly string[]){
    if(offered.length||directRepairs.has(hash)||repairEvidence?.hash!==hash)return;
    const age=clock()-repairEvidence.at;
    if(age<repairDelay||age>=repairEvidenceMs||repairCursor()?.infoHash!==hash)return;
    // This role comes from current authenticated membership. Requests still
    // use the existing live engine, source cache checks and upload limits.
    return neighbours.find(o.isHost);
  }
  function fragmentSuppliers(f:{id:string;sequence:number}){
    const neighbours=links(),offered=have.holders(f.sequence,neighbours),owner=repairOwner(f.id,offered,neighbours);
    return owner?[owner]:offered;
  }
  function makeSwarm(){return createLiveSwarm<StreamTransfer>({settings:config.swarm,
    holders:f=>pendingProbe||probeOnly&&f.id!==probeOnly?[]:fragmentSuppliers(f),rank:id=>o.isHost(id)?1:0,
    parallel:()=>network.state()==='probing'?1:parallelRequests({deliveryBitsPerSecond:meter.bitsPerSecond(),fragmentBytes:sampleBytes,settings:config.swarm}),
    urgent:f=>f.sequence===0||waitingFor(f.sequence),
    // A lone holder may need one more fragment of lead. Keep this below
    // actual urgency, with ordinary spreading, hedging and upload limits.
    prefer:f=>preferBufferedCursor(f.sequence)||!!replacement&&f.sequence>=replacement.first&&f.sequence<=replacement.last,
    fetch:(peer,f,signal,flowing)=>{const d=known.get(f.id);if(!d||!fresh()||signal.aborted)return Promise.reject(Error('Stream fragment expired'));
      const neighbours=links(),offered=have.holders(f.sequence,neighbours);
      let direct:{hash:string}|undefined;
      if(!offered.includes(peer)){
        // Re-check after selection. An intervening HAVE takes precedence,
        // and a failed unadvertised request is not repeated for this cursor.
        if(repairOwner(f.id,offered,neighbours)!==peer)return Promise.reject(Error('Stream supplier unavailable'));
        directRepairs.add(f.id);activeDirectRepair=direct={hash:f.id};
      }
      if(f.sequence===0||waitingFor(f.sequence))engine.sendLiveUrgent?.(peer,epoch,d);
      const requestedCursor=next,requestedEpoch=epoch;
      let remoteBytes=0;
      return engine.fetch(d,[peer],signal,progress=>{
        if(progress.verifiedBytes>0)flowing();
        remoteBytes=progress.remoteVerifiedBytes??0;
      }).then(bytes=>{
        // A stale signed head or cached hit does not show that the link can
        // deliver anything. Require an entire later fragment verified from a peer.
        const remote=remoteBytes===d.lengthBytes;
        if(!signal.aborted&&remote)noteRepairEvidence(d,requestedCursor,requestedEpoch);
        return {bytes,remote};
      }).finally(()=>{if(direct&&activeDirectRepair===direct)activeDirectRepair=undefined;});},
    deliver:(f,{bytes,remote},id,beganMs,endedMs)=>{const d=known.get(f.id);if(!d||!fresh())return;
      if(o.isHost(id))receivedFromHost+=bytes.length;else receivedFromViewers+=bytes.length;
      meter.add(beganMs,endedMs,bytes.length);announce(d);
      if(d.kind==='media'){receivedSizes.push(bytes.length);if(receivedSizes.length>15)receivedSizes.shift();}
      const item={d,bytes,remote,beganMs,endedMs,arrivedAt:clock()};
      if(network.state()==='probing'&&d.kind==='media'&&(!probeOnly||probeOnly===d.infoHash)){
        // Decide from the resulting in-order buffer before dropping the supplier.
        const fillingReplacement=probeOnly===d.infoHash&&replacement&&d.sequence>=replacement.first&&d.sequence<=replacement.last;
        if((d.sequence===next||fillingReplacement)&&sink&&!network.fast(bytes.length,endedMs-beganMs,pictureRate()))
          pendingProbe={item,before:sink.snapshot().bufferedSeconds,exact:d.sequence===next};
        else finishProbe(item);
      }
      if(d.kind==='init')verifiedInit=item;
      if(d.sequence===0&&!initAppended||d.sequence>=next)ready.set(d.sequence,item);
      void drain();}
  });}
  let swarm=makeSwarm();
  // A viewer whose page is out of sight asks for no more picture: what it would have taken is left for the others.
  function request(d:ObjectDescriptor){if(d.kind==='init'?initAppended:d.sequence<next)return;
    if(sink?.snapshot().away)return;
    if(!ready.has(d.sequence))swarm.want({id:d.infoHash,sequence:d.sequence,bytes:d.lengthBytes});}
  function updateViewer(){
    if(failedDecoder||network.state()==='cooldown')return;
    if(!sink){sink=o.openPicture();sink.setStreamAvailable(true);}
    if(sink.snapshot().away){pauseAway();return;}
    if(wasAway){resumeAway();return;}
    sink.setSuppliers(links().filter(id=>[...known.values()].some(d=>have.has(id,d.sequence))).length);
    sink.setCaughtUp(false);
    if(!next)next=[...media.keys()][0]??1;
    if(init)request(init);
    for(const d of media.values())request(d);
    swarm.wake();void drain();
  }
  function planReplacement(need:number){
    if(replacement&&clock()<replacement.until)return;
    const count=Math.ceil(need/config.fragmentSeconds), neighbours=links();
    const eligible=[...media.keys()].filter(seq=>seq>next&&(ready.has(seq)||have.holders(seq,neighbours).length>0)).sort((a,b)=>a-b);
    let firstIndex=0,received=0,best=-1;
    replacement=undefined;
    for(let i=0;i<eligible.length;i++){
      const seq=eligible[i];
      if(i&&seq!==eligible[i-1]+1){firstIndex=i;received=0;}
      if(ready.has(seq))received++;
      if(i-firstIndex+1>count){if(ready.has(eligible[firstIndex]))received--;firstIndex++;}
      if(i-firstIndex+1<count||received<best)continue;
      best=received;
      replacement={first:eligible[firstIndex],last:seq,until:clock()+2*config.swarm.strandedAfterSeconds*1000};
    }
    if(replacement)swarm.wake();
  }
  function probeCanFinish(part:ObjectDescriptor|undefined,proof:Ready,leftMs:number):part is ObjectDescriptor{
    const elapsed=proof.endedMs-proof.beganMs;
    return !!part&&proof.remote&&elapsed>0&&leftMs>0&&elapsed*part.lengthBytes/proof.bytes.length<leftMs&&
      (activeDirectRepair?.hash===part.infoHash&&repairCursor()?.infoHash===part.infoHash||
       fragmentSuppliers({id:part.infoHash,sequence:part.sequence}).length>0);
  }
  function finishProbe(item:Ready,followUp?:ObjectDescriptor){
    if(network.state()!=='probing')return;
    const mode=network.probe(item.bytes.length,item.endedMs-item.beganMs,clock(),pictureRate(),!!followUp);
    if(mode==='probing'&&followUp){probeOnly=followUp.infoHash;updateViewer();return;}
    probeOnly=undefined;
    sink?.setNetworkPaused?.(mode==='cooldown');
    if(mode==='cooldown'){const old=swarm;queueMicrotask(()=>old.close());}
  }
  function settlePendingProbe(){
    const pending=pendingProbe;pendingProbe=undefined;
    if(!pending||network.state()!=='probing'||!sink||!fresh()||failedDecoder)return;
    const state=sink.snapshot();
    const grew=state.bufferedSeconds>pending.before&&next>pending.item.d.sequence;
    if(grew&&state.state==='ready'&&!state.pausedByUser&&!state.away){
      resumePictureNetwork();updateViewer();return;
    }
    if(!grew&&ready.has(pending.item.d.sequence)&&recoverViewerGap())return;
    const nextPart=media.get(next);
    const target=state.bufferTargetSeconds??Math.min(config.delayLadderSeconds[device.startRung-1]*config.ready.bufferFraction,3*config.fragmentSeconds);
    const deficit=target-state.bufferedSeconds;
    const useful=grew&&state.stalled&&!state.pausedByUser&&!state.away&&deficit>0.05&&
      probeCanFinish(nextPart,pending.item,network.remainingProbeMs(clock()))&&nextPart.durationMs/1000>=deficit-0.05;
    if(!useful&&grew&&pending.exact&&pending.item.remote&&state.stalled&&!state.pausedByUser&&
       !state.away&&!state.breakSoundChosen&&state.breakMode!=='words'){
      // An exact missing part really advanced the contiguous buffer. Give
      // normal refill its existing no-progress interval after this one probe.
      resumePictureNetwork();updateViewer();return;
    }
    finishProbe(pending.item,useful?nextPart:undefined);
  }
  function replacementSeconds(breakMode?:string){
    return breakMode==='sound'||breakMode==='words'
      ?Math.min(config.delayLadderSeconds[device.startRung-1]*config.ready.bufferFraction,3*config.fragmentSeconds)
      :config.delayLadderSeconds[0]*config.ready.bufferFraction;
  }
  function recoveryProbeTarget():ProbeTarget|undefined{
    if(!sink||!fresh()||!verifiedInit)return;
    const state=sink.snapshot();
    if(state.pausedByUser||state.away||!state.stalled||ready.has(next))return;
    const recent=(item:Ready|undefined):item is Ready=>!!item&&clock()-item.arrivedAt<=config.swarm.strandedAfterSeconds*1000;
    const seconds=config.slowPicture.probeSeconds*1000,adjacent=ready.get(next+1),atCursor=media.get(next);
    if(atCursor&&repairCursor()?.infoHash===atCursor.infoHash){
      const neighbours=links(),offered=have.holders(next,neighbours);
      // A currently advertised supplier is already working on the missing
      // fragment. Focus the existing probe on it without restarting its wire.
      const peer=swarm.activeSupplier(atCursor.infoHash,offered);
      if(peer!==undefined)return {part:atCursor,peer};
      const direct=activeDirectRepair?.hash===atCursor.infoHash||repairOwner(atCursor.infoHash,offered,neighbours);
      if(direct)for(const item of ready.values()){
        if(nearRepairCursor(item.d.sequence,next)&&recent(item)&&probeCanFinish(atCursor,item,seconds))return {part:atCursor};
      }
    }
    if(recent(adjacent)&&probeCanFinish(atCursor,adjacent,seconds))return {part:atCursor};
    if(![...ready.values()].some(item=>item.d.sequence>next&&recent(item)))return;
    // A known replacement is useful early only when one received part proves
    // that a verified contiguous section is already one part away.
    planReplacement(replacementSeconds(state.breakMode));
    if(!replacement)return;
    let proof:Ready|undefined,missing:ObjectDescriptor|undefined;
    for(let seq=replacement.first;seq<=replacement.last;seq++){
      const part=ready.get(seq);
      if(part){if(recent(part))proof=part;continue;}
      if(missing||!media.has(seq))return;
      missing=media.get(seq);
    }
    if(proof&&probeCanFinish(missing,proof,seconds))return {part:missing};
  }
  function resumePictureNetwork(){
    if(network.state()==='normal')return;
    pendingProbe=undefined;probeOnly=undefined;network.reset();swarm.close();swarm=makeSwarm();sink?.setNetworkPaused?.(false);
  }
  function recoverViewerGap(){
    const player=sink,state=player?.snapshot();
    if(!player||!state||!fresh()||!next||draining||failedDecoder||state.pausedByUser||ready.has(next)||
       ![...ready.keys()].some(seq=>seq>next)){
      if(missingSequence){missingSequence=0;replacement=undefined;player?.setWaitingForPicture?.(null);}
      return false;
    }
    // Give the missing fragment a chance to arrive. Rejoin only once there is
    // an independently decodable, contiguous section already verified here.
    const need=replacementSeconds(state.breakMode);
    const newer=[...ready].filter(([seq])=>seq>next).sort(([a],[b])=>a-b);
    let start=0,previous=0,seconds=0,rejoin=0;
    for(const [seq,item] of newer){
      if(!start||seq!==previous+1){start=seq;seconds=0;}
      previous=seq;seconds+=item.d.durationMs/1000;
      if(seconds>=need-0.05)rejoin=start;
    }
    const canRejoin=!!rejoin&&!!verifiedInit;
    if(state.playing&&!canRejoin){
      if(missingSequence){missingSequence=0;replacement=undefined;player.setWaitingForPicture?.(null);}
      return false;
    }
    if(missingSequence!==next){
      missingSequence=next;missingSince=clock();replacement=undefined;swarm.wake();
    }
    // Age a known gap while the current range still plays, without replacing it.
    player.setWaitingForPicture?.(state.playing?null:'gap');
    if(state.playing||clock()-missingSince<config.swarm.strandedAfterSeconds*1000)return canRejoin;
    if(!rejoin||!verifiedInit){planReplacement(need);return false;}
    restartViewer();next=rejoin;missingSequence=0;replacement=undefined;swarm.dropBelow(next,true);
    ready.set(0,verifiedInit);
    for(const [seq,item] of newer)if(seq>=next)ready.set(seq,item);
    sink=o.openPicture();
    if(state.breakMode==='sound'||state.breakMode==='words')sink.restoreBreak?.(state.breakMode,!!state.breakSoundChosen);
    // A local repair also proves we have playable work, even during a network cooldown.
    resumePictureNetwork();
    sink.setWaitingForPicture?.('refilling');sink.setStreamAvailable(true);
    updateViewer();
    return true;
  }
  function trimLocalPreview(){
    const sequences=[...ready.keys()].filter(seq=>seq>0).sort((a,b)=>a-b);
    for(const seq of sequences.slice(0,-windowSize))ready.delete(seq);
    ready.delete(0);
  }
  function pauseAway(){
    if(!wasAway){wasAway=true;if(!o.privateKey){swarm.close();swarm=makeSwarm();ready.clear();}else if(localLatest){ready.set(localLatest.d.sequence,localLatest);trimLocalPreview();}missingSequence=0;replacement=undefined;}
  }
  function resumeAway(){
    wasAway=false;
    if(o.privateKey){
      if(!localInit||!localLatest)return;
      const state=sink?.snapshot(),initial=localInit;
      const recent=[...ready.entries()].filter(([seq])=>seq>0).sort((a,b)=>a[0]-b[0]);
      let start=recent.length-1;while(start>0&&recent[start-1][0]+1===recent[start][0])start--;
      const suffix=recent.slice(start);if(!suffix.length)return;
      restartViewer();next=suffix[0][0];sink=o.openPicture();if(state?.breakMode==='sound'||state?.breakMode==='words')sink.restoreBreak?.(state.breakMode,!!state.breakSoundChosen);if(state?.pausedByUser)sink.pause?.();sink.setStreamAvailable(true);ready.set(0,initial);for(const [seq,item] of suffix)ready.set(seq,item);void drain();
    }else if(head&&fresh()){
      const sequences=[...media.keys()],newest=sequences.length?Math.max(...sequences):undefined;
      resetViewerWindow(newest===undefined?undefined:Math.max(Math.min(...sequences),newest-windowSize+1));updateViewer();
    }
  }
  function resetViewerWindow(start?:number){
    const state=sink?.snapshot();restartViewer();swarm.close();swarm=makeSwarm();next=start??[...media.keys()][0]??1;
    sink=o.openPicture();if(state?.breakMode==='sound'||state?.breakMode==='words')sink.restoreBreak?.(state.breakMode,!!state.breakSoundChosen);if(state?.pausedByUser)sink.pause?.();sink.setStreamAvailable(true);
  }
  // Relay paths can deliver two valid compact heads in a different order. The latest head
  // still controls the stream. An earlier signature can identify a single missing object.
  function missingFromEarlierHead(h:LiveHead){
    if(!head||!fresh()||h.ended||h.epochId!==epoch||h.sequence>=head.sequence||
       h.issuedAtMs>lastIssued||h.expiresAtMs<=Date.now()||h.objects.length!==2||
       !init||h.objects[0]?.infoHash!==init.infoHash||h.objects[0]?.sha256!==init.sha256||
       h.objects[0]?.mime!==init.mime||h.objects[0]?.codecConfigId!==init.codecConfigId)return false;
    const part=h.objects[1],latest=head.objects.at(-1)?.sequence??0;
    return part?.kind==='media'&&part.sequence>=Math.max(1,next,latest-retention+1)&&
      part.sequence<latest&&!media.has(part.sequence);
  }
  async function accept(id:string,value:unknown){
    if(o.privateKey||!current()||!peers.has(id)||!value||typeof value!=='object')return;
    const h=value as LiveHead;
    if(!Array.isArray(h.objects)||h.objects.length>25||h.signature===lastSignature)return;
    if(h.epochId===epoch&&head&&h.sequence<=head.sequence&&!missingFromEarlierHead(h))return;
    try{await verifyHead(h,o.roomId,o.sourceKey);}catch{return;}
    if(!current()||!peers.has(id)||h.expiresAtMs<=Date.now())return;
    const [initial,...parts]=h.objects;
    if(!initial||initial.kind!=='init'||initial.sequence!==0||parts.some((d,i)=>d.kind!=='media'||d.sequence<1||i>0&&d.sequence!==parts[i-1].sequence+1||d.mime!==initial.mime||d.codecConfigId!==initial.codecConfigId))return;
    if(h.epochId===epoch&&head&&h.sequence<=head.sequence){
      if(!missingFromEarlierHead(h))return;
      retain(parts[0]);
      if(!media.has(parts[0].sequence))return;
      remember(h);
      for(const peer of links())if(peer!==id&&compact(peer))enqueue(peer,h);
    }else{
      if(h.issuedAtMs<lastIssued)return;
      if(h.epochId!==epoch){if(lastIssued&&h.issuedAtMs<=lastIssued)return;reset();epoch=h.epochId;}
      if(init&&initial.infoHash!==init.infoHash||head?.ended)return;
      head=h;lastIssued=h.issuedAtMs;lastSignature=h.signature;if(!compact(id)||h.objects.length>2)legacyHead=h;remember(h);fanout(id);
      if(h.ended){engine.endLiveServing?.();restartViewer();swarm.close();return;}
      for(const d of h.objects)retain(d);
    }
    for(const [peer,claims] of pendingHave){
      for(const [hash,seq] of claims)if(known.get(hash)?.sequence===seq){noteHave(peer,hash,seq);claims.delete(hash);}
    }
    updateViewer();
  }
  function message(id:string,m:LiveControlMessage){
    if(!current()||!peers.has(id))return;
    if(m.op==='LIVE_HEAD'){const h=m.head as Record<string,unknown>;if(h&&typeof h==='object'&&typeof h.capability==='string'&&h.capability.startsWith('edge-stream/window-')){if(compact(id))void legacyControl(id,h);return}void accept(id,m.head);return;}
    if(m.op==='HAVE'){
      if(known.get(m.infoHash)?.sequence===m.from){noteHave(id,m.infoHash,m.from);swarm.wake();}
      else {
        // HAVE can overtake asynchronous signature verification. A claim becomes usable only after an exact signed hash match.
        const claims=pendingHave.get(id)??new Map<string,number>();claims.set(m.infoHash,m.from);
        if(claims.size>32)claims.delete(claims.keys().next().value!);pendingHave.set(id,claims);
      }
    }
    if(m.op==='LIVE_URGENT'&&m.epochId===epoch&&known.get(m.infoHash)?.sequence===m.sequence&&fresh()){
      urgentClaims.set(id,{hash:m.infoHash,until:Date.now()+3000});
    }
    if(m.op==='DROPPED'){have.dropped(id,m.below);const claims=pendingHave.get(id);if(claims)for(const [hash,seq] of claims)if(seq<m.below)claims.delete(hash);swarm.wake();}
    if(m.op==='LIVE_WITHDRAW'){
      // A withdrawal may arrive while the head is still being verified.
      if(pendingHave.get(id)?.get(m.infoHash)===m.sequence)pendingHave.get(id)!.delete(m.infoHash);
      if(m.epochId===epoch&&known.get(m.infoHash)?.sequence===m.sequence)have.remove(id,m.sequence);
      swarm.wake();
    }
  }
  function readyPeer(id:string,up:boolean){
    const previous=new Set(links());
    if(up)peers.add(id);else{peers.delete(id);have.forget(id);pendingHave.delete(id);needsBackfill.delete(id);outbound.delete(id);advertised.delete(id);urgentClaims.delete(id);}
    for(const peer of links())if(!previous.has(peer)||up&&peer===id){outbound.delete(peer);sendCurrent(peer);}
    swarm.wake();
  }
  async function sign(ended:boolean,fence:number){
    if(!o.privateKey||!init||!current()||publication!==fence)return;
    const now=Math.max(Date.now(),lastIssued+1);lastIssued=now;
    const h=await signHead({version:'semk2-pilot/1',roomId:o.roomId,epochId:epoch,sequence:++sequence,
      issuedAtMs:now,expiresAtMs:now+45000,ended,objects:[init,...[...media.values()].slice(-1)]},o.privateKey);
    const {signature: _signature,...unsigned}=h;
    const full=await signHead({...unsigned,objects:[init,...[...media.values()].slice(-windowSize)]},o.privateKey);
    if(fence!==publication||!current()||head&&head.sequence>=h.sequence)return;
    legacyHead=full;head=h;remember(h);if(ended){engine.endLiveServing?.();outbound.clear();}fanout();if(!ended){const d=h.objects.at(-1)!;announce(d);}
  }
  /** The sharer watches the same picture, at the same delay, in the same pinned player as everyone else. */
  function preview(d:ObjectDescriptor,bytes:Uint8Array){
    if(failedDecoder)return;
    if(!sink){sink=o.openPicture();sink.setStreamAvailable(true);}
    sink.setSuppliers(links().length);
    const at=clock(),item={d,bytes,remote:false,beganMs:at,endedMs:at,arrivedAt:at};
    if(d.kind==='init')localInit=item;else localLatest=item;
    // The sharer is usually looking at the tab being shared, not this page. Decoding a picture nobody sees costs
    // the laptop that has least to spare; the preview reopens from the newest fragments when they look again.
    if(d.kind!=='init'&&sink.snapshot().away){pauseAway();ready.set(d.sequence,item);trimLocalPreview();return;}
    if(d.kind!=='init'&&wasAway){ready.set(d.sequence,item);trimLocalPreview();resumeAway();return;}
    ready.set(d.sequence,item);
    void drain();
  }
  async function publish(input:MediaInput){
    if(!o.privateKey||!current())return;
    if(input.kind==='init'){publication++;reset();epoch=randomKey();}
    else if(!init||init.codecConfigId!==input.codecConfigId||head?.ended)return;
    const fence=publication,d=await engine.put(input);if(!current()||publication!==fence)return;
    retain(d);published++;await sign(false,fence);
    if(config.sharerSeesPicture&&current()&&publication===fence&&known.has(d.infoHash))preview(d,input.bytes);
  }
  function stop(){const fence=++publication;restartViewer();localInit=undefined;localLatest=undefined;wasAway=false;void sign(true,fence).catch(()=>{});}
  function slowEnoughToPause(){
    const s=sink?.snapshot(),when=config.slowPicture.pauseWhen;
    // An estimated slow rate can coexist with steadily growing playable video.
    // Let the active refill keep going before switching to sparse network probes.
    return !!s&&when!=='never'&&s.qualityAdvice==='lower-quality'&&
      (when==='slow'||s.stalled===true)&&clock()-lastPlayableProgress>=config.slowPicture.probeSeconds*1000;
  }
  function tick(){if(!current())return;
    reconcile();
    if(head&&links().some(id=>!compact(id))&&(!legacyHead||legacyHead.sequence<head.sequence))requestLegacy();
    for(const [id,route] of routes)if(route.until<Date.now())routes.delete(id);
    if(head&&head.expiresAtMs<=Date.now()){if(!o.privateKey&&sink){reset();lastSignature='';}return;}
    for(const id of needsBackfill)if(links().includes(id))sendCurrent(id);else needsBackfill.delete(id);
    if(sink?.snapshot().away){pauseAway();return;}
    if(wasAway){resumeAway();return;}
    if(o.privateKey){
      // A paused or full local player may fall behind the bounded retained window. Reopen at its oldest retained fragment.
      const oldest=[...media.keys()][0];
      if(sink&&!sink.snapshot().pausedByUser&&!draining&&localInit&&oldest!==undefined&&next>0&&next<oldest){
        const state=sink.snapshot(),initial=localInit,remaining=[...ready.entries()].filter(([seq])=>seq>=oldest);
        restartViewer();next=oldest;for(const [seq,item] of remaining)ready.set(seq,item);
        sink=o.openPicture();if(state.breakMode==='sound'||state.breakMode==='words')sink.restoreBreak?.(state.breakMode,!!state.breakSoundChosen);if(state.pausedByUser)sink.pause?.();sink.setStreamAvailable(true);ready.set(0,initial);
      }
      void drain();
    }else{
      // Leave downloads active while a verified local replacement is waiting out the gap grace.
      const localRepair=recoverViewerGap();
      const before=network.state(),slow=!localRepair&&slowEnoughToPause();
      const recoveryTarget=before==='normal'&&slow?recoveryProbeTarget():undefined;
      const after=network.tick(clock(),slow,!!sink?.snapshot().pausedByUser,!!recoveryTarget);
      if(after!==before){
        pendingProbe=undefined;probeOnly=after==='probing'?recoveryTarget?.part.infoHash:undefined;
        sink?.setNetworkPaused?.(after==='cooldown');
        if(after==='probing'&&recoveryTarget)swarm.focus(recoveryTarget.part.infoHash,recoveryTarget.peer);
        else{swarm.close();swarm=makeSwarm();}
        if(after!=='cooldown'&&head)updateViewer();
      }
      void drain();
    }
  }
  const timer=setInterval(tick,1000);
  return {publish,stop,message,readyPeer,canServe,urgent,defer,tick,forwardingChanged,
    hasLivePicture:()=>fresh(),
    isLiveObject:(hash:string)=>fresh()&&known.has(hash),
    isUrgentLiveObject(hash:string){const d=known.get(hash);return fresh()&&!!d&&(d.kind==='init'||waitingFor(d.sequence));},
    sharingPicture:()=>!!o.privateKey&&fresh()&&head?.objects.some(d=>d.kind==='media')===true,
    snapshot(){
      const stats=swarm.stats();
      const receiveProgress=o.privateKey||!sink?null:{
        next,hasNext:media.has(next),nextHolders:have.holders(next,links()).length,inFlight:stats.inFlight,
        ready:[...ready.keys()].sort((a,b)=>a-b).slice(0,25),replacement:replacement&&{first:replacement.first,last:replacement.last}
      };
      return {published,receivedFromHost,receivedFromViewers,network:network.snapshot(),headSequence:head?.sequence??0,mediaSequence:head?.objects.at(-1)?.sequence??0,peers:peers.size,wanted:stats.wanted,delivered:appended,player:sink?.snapshot()??null,receiveProgress};
    },
    close(){closed=true;publication++;clearInterval(timer);if(pumpTimer)clearTimeout(pumpTimer);reset();swarm.close();peers.clear();pendingHave.clear();needsBackfill.clear();}
  };
}

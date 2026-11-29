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
  snapshot():{bufferedSeconds:number;pausedByUser:boolean;qualityAdvice?:'hold'|'lower-quality'};
  setNetworkPaused?(paused:boolean):void;
  pause?():void;
  fail?(detail?:string):void;
  close():Promise<void>;
};
type Options = {
  roomId:string; sourceKey:string; privateKey?:CryptoKey; selfId:string; engine:PeerEngine;
  config:StreamingConfig; device:DeviceClass; current():boolean; isHost(id:string):boolean;
  forward():boolean; openPicture():PictureSink; now?:()=>number;
};
type Ready = {d:ObjectDescriptor; bytes:Uint8Array; beganMs:number; endedMs:number};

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
  const pendingHave=new Map<string,Map<string,number>>();
  let have=createHaveMap(), meter=createDeliveryMeter();
  const network=createStreamNetworkPolicy({cooldownMs:30_000,probeMs:15_000,minimumBitsPerSecond:config.renditions[device.video].bitsPerSecond});
  let head:LiveHead|undefined, epoch='', init:ObjectDescriptor|undefined, next=0, sequence=0, lastIssued=0;
  let sink:PictureSink|undefined, draining=false, closed=false, initAppended=false, failedDecoder=false;
  let lastSignature='', published=0, receivedFromHost=0, receivedFromViewers=0, appended=0, approximateBytes=0;
  let sampleBytes=100_000, changing=0, publication=0;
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
    return links;
  }
  const holds=(d:ObjectDescriptor)=>!!engine.has(d.infoHash);
  function canServe(hash:string,peer?:string){return fresh()&&o.forward()&&known.has(hash)&&(!peer||peers.has(peer));}
  function announce(d:ObjectDescriptor){if(o.forward())for(const id of links())if(!engine.announceLiveHave?.(id,d))needsBackfill.add(id);}
  function sendCurrent(peer:string){
    if(!head||!current()||head.expiresAtMs<=Date.now())return;
    let sent=!!engine.sendLiveHead?.(peer,head);
    if(!head.ended&&o.forward())for(const d of head.objects)if(holds(d)&&!engine.announceLiveHave?.(peer,d))sent=false;
    if(sent)needsBackfill.delete(peer);else needsBackfill.add(peer);
  }
  function fanout(exclude?:string){for(const id of links())if(id!==exclude&&!engine.sendLiveHead?.(id,head!))needsBackfill.add(id);}
  function retain(d:ObjectDescriptor){
    if(known.has(d.infoHash))return;
    known.set(d.infoHash,d);
    if(d.kind==='init'){init=d;return;}
    media.set(d.sequence,d);approximateBytes+=d.lengthBytes;sampleBytes=d.lengthBytes;
    while(media.size>retention||approximateBytes>byteLimit){
      const [seq,old]=media.entries().next().value!;
      media.delete(seq);known.delete(old.infoHash);ready.delete(seq);approximateBytes-=old.lengthBytes;swarm.dropBelow(seq+1,true);
    }
  }
  function restartViewer(){
    const old=sink;sink=undefined;if(old)void old.close().catch(()=>{});
    draining=false;initAppended=false;ready.clear();changing++;
  }
  function reset(){
    restartViewer();swarm.close();swarm=makeSwarm();head=undefined;init=undefined;media.clear();known.clear();
    epoch='';next=0;sequence=0;approximateBytes=0;failedDecoder=false;have=createHaveMap();meter=createDeliveryMeter();network.reset();
  }
  async function drain(){
    if(draining||!sink||!fresh()||failedDecoder)return;
    const player=sink, generation=changing;draining=true;
    try{
      while(current()&&player===sink&&fresh()){
        const slot=initAppended?next:0,item=ready.get(slot);if(!item)break;
        if(player.snapshot().bufferedSeconds>=config.delayLadderSeconds[device.maxRung-1]+config.fragmentSeconds)break;
        await player.append(item.d,item.bytes,item);
        if(player!==sink||!current())return;
        ready.delete(slot);appended++;if(slot===0)initAppended=true;else next++;
      }
      player.setCaughtUp(initAppended&&next>(head?.objects.at(-1)?.sequence??0));
    }catch{
      if(player===sink){failedDecoder=true;player.fail?.();swarm.close();}
    }finally{if(generation===changing)draining=false;}
  }
  function makeSwarm(){return createLiveSwarm<Uint8Array>({settings:config.swarm,
    holders:f=>have.holders(f.sequence,links()),rank:id=>o.isHost(id)?1:0,
    parallel:()=>network.state()==='probing'?1:parallelRequests({deliveryBitsPerSecond:meter.bitsPerSecond(),fragmentBytes:sampleBytes,settings:config.swarm}),
    urgent:f=>f.sequence===0||!!sink&&sink.snapshot().bufferedSeconds>0&&sink.snapshot().bufferedSeconds<4&&f.sequence===next,
    fetch:(peer,f,signal,flowing)=>{const d=known.get(f.id);if(!d||!fresh())return Promise.reject(Error('Stream fragment expired'));
      return engine.fetch(d,[peer],signal,progress=>{if(progress.verifiedBytes>0)flowing()});},
    deliver:(f,bytes,id,beganMs,endedMs)=>{const d=known.get(f.id);if(!d||!fresh())return;
      if(o.isHost(id))receivedFromHost+=bytes.length;else receivedFromViewers+=bytes.length;
      meter.add(beganMs,endedMs,bytes.length);announce(d);
      if(network.state()==='probing'&&d.kind==='media'){const paused=network.probe(bytes.length,endedMs-beganMs,clock())==='cooldown';sink?.setNetworkPaused?.(paused);if(paused){const old=swarm;queueMicrotask(()=>old.close());}}
      if(d.sequence===0&&!initAppended||d.sequence>=next)ready.set(d.sequence,{d,bytes,beganMs,endedMs});
      void drain();}
  });}
  let swarm=makeSwarm();
  function request(d:ObjectDescriptor){if(d.kind==='init'?initAppended:d.sequence<next)return;
    if(!ready.has(d.sequence))swarm.want({id:d.infoHash,sequence:d.sequence,bytes:d.lengthBytes});}
  function updateViewer(h:LiveHead){
    if(failedDecoder||network.state()==='cooldown')return;
    if(!sink){sink=o.openPicture();sink.setStreamAvailable(true);}
    sink.setSuppliers(links().filter(id=>h.objects.some(d=>have.has(id,d.sequence))).length);
    sink.setCaughtUp(false);
    // A receiver which falls outside the retained window can rejoin at the newest independently decodable fragment.
    if(next&&!ready.has(next)&&!draining&&next<(h.objects[1]?.sequence??0)){
      resetViewerWindow(h);
    }
    if(!next)next=h.objects[1]?.sequence??1;
    if(init)request(init);
    for(const d of h.objects)if(d.kind==='media')request(d);
    swarm.wake();void drain();
  }
  function resetViewerWindow(h:LiveHead){
    const paused=sink?.snapshot().pausedByUser;restartViewer();swarm.close();swarm=makeSwarm();next=h.objects[1]?.sequence??1;
    sink=o.openPicture();sink.setStreamAvailable(true);if(paused)sink.pause?.();
  }
  async function accept(id:string,value:unknown){
    if(o.privateKey||!current()||!peers.has(id)||!value||typeof value!=='object')return;
    const h=value as LiveHead;
    if(!Array.isArray(h.objects)||h.objects.length>25||h.signature===lastSignature||h.epochId===epoch&&head&&h.sequence<=head.sequence)return;
    try{await verifyHead(h,o.roomId,o.sourceKey);}catch{return;}
    if(!current()||!peers.has(id)||h.issuedAtMs<lastIssued||h.epochId===epoch&&head&&h.sequence<=head.sequence)return;
    const [initial,...parts]=h.objects;
    if(!initial||initial.kind!=='init'||initial.sequence!==0||parts.some((d,i)=>d.kind!=='media'||d.sequence<1||i>0&&d.sequence!==parts[i-1].sequence+1||d.mime!==initial.mime||d.codecConfigId!==initial.codecConfigId))return;
    if(h.epochId!==epoch){if(lastIssued&&h.issuedAtMs<=lastIssued)return;reset();epoch=h.epochId;}
    if(init&&initial.infoHash!==init.infoHash||head?.ended)return;
    head=h;lastIssued=h.issuedAtMs;lastSignature=h.signature;fanout(id);
    if(h.ended){restartViewer();swarm.close();return;}
    for(const d of h.objects){retain(d);if(o.isHost(id))have.note(id,d.sequence);}
    for(const [peer,claims] of pendingHave){
      for(const [hash,seq] of claims)if(known.get(hash)?.sequence===seq){have.note(peer,seq);claims.delete(hash);}
    }
    updateViewer(h);
  }
  function message(id:string,m:LiveControlMessage){
    if(!current()||!peers.has(id))return;
    if(m.op==='LIVE_HEAD'){void accept(id,m.head);return;}
    if(m.op==='HAVE'){
      if(known.get(m.infoHash)?.sequence===m.from){have.note(id,m.from);swarm.wake();}
      else {
        // HAVE can overtake asynchronous signature verification. A claim becomes usable only after an exact signed hash match.
        const claims=pendingHave.get(id)??new Map<string,number>();claims.set(m.infoHash,m.from);
        if(claims.size>32)claims.delete(claims.keys().next().value!);pendingHave.set(id,claims);
      }
    }
    if(m.op==='DROPPED'){have.dropped(id,m.below);swarm.wake();}
  }
  function readyPeer(id:string,up:boolean){
    const previous=new Set(links());
    if(up)peers.add(id);else{peers.delete(id);have.forget(id);pendingHave.delete(id);needsBackfill.delete(id);}
    for(const peer of links())if(!previous.has(peer))sendCurrent(peer);
    swarm.wake();
  }
  async function sign(ended:boolean,fence:number){
    if(!o.privateKey||!init||!current()||publication!==fence)return;
    const now=Math.max(Date.now(),lastIssued+1);lastIssued=now;
    const h=await signHead({version:'semk2-pilot/1',roomId:o.roomId,epochId:epoch,sequence:++sequence,
      issuedAtMs:now,expiresAtMs:now+45000,ended,objects:[init,...[...media.values()].slice(-windowSize)]},o.privateKey);
    if(fence!==publication||!current()||head&&head.sequence>=h.sequence)return;
    head=h;fanout();if(!ended){const d=h.objects.at(-1)!;announce(d);}
  }
  async function publish(input:MediaInput){
    if(!o.privateKey||!current())return;
    if(input.kind==='init'){publication++;reset();epoch=randomKey();}
    else if(!init||init.codecConfigId!==input.codecConfigId||head?.ended)return;
    const fence=publication,d=await engine.put(input);if(!current()||publication!==fence)return;
    retain(d);published++;await sign(false,fence);
  }
  function stop(){const fence=++publication;void sign(true,fence).catch(()=>{});}
  function tick(){if(!current())return;
    if(head&&head.expiresAtMs<=Date.now()){if(!o.privateKey&&sink){reset();lastSignature='';}return;}
    for(const id of needsBackfill)if(links().includes(id))sendCurrent(id);else needsBackfill.delete(id);
    if(!o.privateKey){
      const before=network.state(),after=network.tick(clock(),sink?.snapshot().qualityAdvice==='lower-quality',!!sink?.snapshot().pausedByUser);
      if(after!==before){
        sink?.setNetworkPaused?.(after==='cooldown');
        swarm.close();swarm=makeSwarm();
        if(after!=='cooldown'&&head)updateViewer(head);
      }
      void drain();
    }
  }
  const timer=setInterval(tick,1000);
  return {publish,stop,message,readyPeer,canServe,tick,
    snapshot:()=>({published,receivedFromHost,receivedFromViewers,network:network.snapshot(),headSequence:head?.sequence??0,mediaSequence:head?.objects.at(-1)?.sequence??0,peers:peers.size,wanted:swarm.stats().wanted,delivered:appended,player:sink?.snapshot()??null}),
    close(){closed=true;publication++;clearInterval(timer);reset();swarm.close();peers.clear();pendingHave.clear();needsBackfill.clear();}
  };
}

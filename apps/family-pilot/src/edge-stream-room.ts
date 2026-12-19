import {fraction,seedLedger,SEED_READY,SEED_MISS,SEED_OFF} from './partial-seed';
import {WEB_SOURCE_PEER,type WebSourceFetcher,type WebSourceUploader} from './web-source';
import {randomKey, signHead, verifyHead} from './authority';
import {createSituationPicture} from './situation-picture';
import type {LiveControlMessage, LiveHead, MediaInput, ObjectDescriptor, PeerEngine, PictureRefillProgress} from './contracts';
import {createFirstCopies} from './first-copy';
import {createHaveMap} from './have-map';
import {createHeadRelay} from './stream-head-relay';
import {createStreamAdverts} from './stream-adverts';
import {ringNeighbours} from './stream-links';
import {createLiveSwarm, parallelRequests, catchUpWindow} from './live-swarm';
import {createLiveFragmentResume} from './live-fragment-resume';
import {createDeliveryMeter} from './stream-readiness';
import {createStreamNetworkPolicy} from './stream-network-policy';
import type {DeviceClass, StreamingConfig} from './streaming-config';
import type {LiveGoalClock,LiveGoalSource} from './live-goal-window';

export type PictureSink = {
  append(d:ObjectDescriptor, bytes:Uint8Array, timing?:{beganMs:number;endedMs:number;remote?:boolean;fromSource?:boolean}):Promise<void>;
  observeRefillProgress?(d:ObjectDescriptor, progress:PictureRefillProgress):void;
  setStreamAvailable(value:boolean):void;
  setSuppliers(n:number):void;
  setCaughtUp(value:boolean):void;
  snapshot():{bufferedSeconds:number;bufferTargetSeconds?:number;pausedByUser:boolean;state?:string;qualityAdvice?:'hold'|'lower-quality';stalled?:boolean;playing?:boolean;presentedFrames?:number;presentedPlayback?:boolean;away?:boolean;breakMode?:string;breakSoundChosen?:boolean;startupReason?:'ordinary'|'reserve'|null};
  restoreBreak?(mode:'sound'|'words',chosen:boolean):void;
  setNetworkPaused?(paused:boolean):void;
  setWaitingForPicture?(reason:'header'|'gap'|'refilling'|null):void;
  pause?():void;
  fail?(detail?:string):void;
  close():Promise<void>;
};
type Options = {
  roomId:string; sourceKey:string; privateKey?:CryptoKey; selfId:string; engine:PeerEngine;
  config:StreamingConfig; device:DeviceClass; current():boolean; isHost(id:string):boolean;
  webSource?:{fetch?:WebSourceFetcher;upload?:WebSourceUploader;lifetimeSeconds:number;listed?:()=>boolean};
  forward():boolean; openPicture():PictureSink; now?:()=>number;
  /** Whether a neighbour has chosen to pass the stream on. Everyone, unless told. */
  forwards?(id:string):boolean;
  /** Room membership survives an interrupted live link. */
  hasAudience?():boolean;
  hasMember?(id:string):boolean;
  /** A hidden viewer may still serve cached objects, but cannot receive fresh reservations. */
  firstCopyVisible?():boolean;
  setPictureBits?(bitsPerSecond:number):boolean;
};
type StreamTransfer={web?:boolean;bytes:Uint8Array;remote:boolean;reused:boolean;remoteBytes:number};
type Ready = StreamTransfer & {d:ObjectDescriptor; beganMs:number; endedMs:number; arrivedAt:number;fromSource?:boolean};
type PendingProbe={item:Ready;before:number;exact:boolean};
type ProbeTarget={part:ObjectDescriptor;peer?:string};
/** Sent by the sharer with a first copy: this fragment is being kept for you, take it now (first-copy.ts). */
const FIRST_COPY='edge-stream/first-copy';
const FIRST_COPY_READY='edge-stream/first-copy-ready';
const RELAY_UPLOAD='edge-stream/relay-upload',RELAY_DOWNLOAD='edge-stream/relay-download';
const INFO_HASH=/^[0-9a-f]{40}$/,EPOCH_ID=/^[A-Za-z0-9_-]{43}$/;
const SILENCE_FRAGMENTS=3;
const QUIET_REQUEST_MS=3000;

/** A signed sliding head travels over existing admitted RTC links. Old clients keep their normal room feed. */
export function createEdgeStreamRoom(o:Options){
  const {config,engine}=o;
  const clock=o.now??(()=>performance.now());
  const device=config.devices[o.device];
  const retention=Math.ceil(config.headRetentionSeconds/config.fragmentSeconds);
  const windowSize=Math.min(24,Math.ceil(config.delayLadderSeconds[device.startRung-1]/config.fragmentSeconds)+3);
  const byteLimit=Math.floor(device.cacheBytes*config.cacheShareForStream);
  const resume=createLiveFragmentResume(Math.max(1,Math.min(byteLimit,1024*1024)),()=>Date.now(),clock);
  const media=new Map<number,ObjectDescriptor>(), known=new Map<string,ObjectDescriptor>();
  const ready=new Map<number,Ready>(), peers=new Set<string>();
  const pendingHave=new Map<string,Map<string,number>>();
  const urgentClaims=new Map<string,{hash:string;until:number}>(), spreadStarted=new Map<string,number>();
  const directRepairs=new Set<string>();
  const fragmentMs=config.fragmentSeconds*1000;
  // The sharer's side of first copies, and for a viewer the fragments the sharer has said it is keeping for them.
  const firstCopies=o.privateKey?createFirstCopies({settings:config.firstCopy,fragmentMs,now:clock}):undefined;
  const keptForMe=new Map<string,{sequence:number;epochId:string;until:number}>();
  const available=new Map<string,{sequence:number;until:number;initCredit?:{used:boolean}}>();
  // Keep a bounded per-epoch record across reconnects so a repeated init can never restore credit.
  const initCreditSeen=new Set<string>();
  let announcedReady=false,unofferedCursor:{hash:string;since:number;asked:boolean}|undefined;
  const repairDelay=200+(Array.from(o.selfId).reduce((n,c)=>Math.imul(n,31)+c.charCodeAt(0),0)>>>0)%601;
  const repairEvidenceMs=2*config.fragmentSeconds*1000;
  let repairEvidence:{hash:string;at:number}|undefined;
  let repairWake:ReturnType<typeof setTimeout>|undefined;
  let activeDirectRepair:{hash:string}|undefined;
  let cursorUrgency:{epoch:string;hash:string;peer:string;at:number;accepted:boolean}|undefined;
  let have=createHaveMap(), meter=createDeliveryMeter();
  const network=createStreamNetworkPolicy({cooldownMs:config.slowPicture.pauseSeconds*1000,probeMs:config.slowPicture.probeSeconds*1000,minimumBitsPerSecond:config.renditions[device.video].bitsPerSecond});
  let head:LiveHead|undefined, epoch='', init:ObjectDescriptor|undefined, next=0, sequence=0, lastIssued=0;
  let lastAdvanceAt:number|undefined;
  let sink:PictureSink|undefined, draining=false, closed=false, initAppended=false, failedDecoder=false;
  let lastSignature='', published=0, receivedFromHost=0, receivedFromViewers=0, appended=0, approximateBytes=0;
  let sampleBytes=100_000, changing=0, publication=0, missingSequence=0, missingSince=0;
  let replacement:{first:number;last:number;until:number}|undefined;
  let pendingProbe:PendingProbe|undefined,probeOnly:string|undefined;
  let localInit:Ready|undefined, localLatest:Ready|undefined, verifiedInit:Ready|undefined, lastPlayableProgress=clock();
  let wasAway=false,waitingForHeader=false;
  let everPresented=false,refillPlayer:PictureSink|undefined,refillFrame=0,refillActive=false;
  let openingRequests=0,openingVerified=0,openingPromotions=0;
  let refillTelemetry={activations:0,resumptions:0,requestedSequences:[] as number[],verifiedSequences:[] as number[],appendedSequences:[] as number[]};
  const keptRelaySequences:number[]=[],verifiedRelaySequences:number[]=[];
  const noteRefill=(list:number[],value:number)=>{if(!list.includes(value)){list.push(value);if(list.length>64)list.shift();}};
  const receivedSizes:number[]=[];
  const pictureRate=()=>receivedSizes.length<3?config.renditions[device.video].bitsPerSecond:receivedSizes.reduce((a,b)=>a+b,0)*8/(receivedSizes.length*config.fragmentSeconds);
  const current=()=>!closed&&o.current();
  const fresh=()=>!!head&&head.expiresAtMs>Date.now()&&!head.ended&&current();
  const links=()=>ringNeighbours({selfId:o.selfId,peers,limit:config.swarm.maxNeighbours,isHost:o.isHost,keepHost:!o.privateKey});
  // The host remains an ordinary supplier. A short reservation only defers its
  // unsolicited HAVE, never a direct request, signed head, init or peer relay.
  const ledger=seedLedger(),outputRates:number[]=[];
  const grants=new Map<string,{host:string;epoch:string;sequence:number;until:number}>();
  const confirmed=new Map<string,Set<string>>();
  let reads=new AbortController();
  function clearOffers(){grants.clear();reads.abort();reads=new AbortController();}
  let placing:{d:ObjectDescriptor;alarm:ReturnType<typeof setTimeout>}|undefined;
  let seedDisabled=false,receivedFromWeb=0,appendedWebMediaBytes=0,readyCount=0,missCount=0,readFailures=0;
  let trial:'unused'|'queued'|'sending'|'sent'='unused',sentFragments=0,addedFragments=0;
  const listed=()=>o.webSource?.listed?.()===true;
  function canTestSeed(){
    return !!o.privateKey&&!!o.webSource?.upload&&pictureActive&&fresh()&&!seedDisabled&&trial==='unused'&&listed()&&links().length>0;
  }
  function requestSeedTest(){
    if(!canTestSeed())return false;
    trial='queued';return true;
  }
  function seedStatus(){
    if(!o.webSource||!fresh()||o.privateKey&&!pictureActive)return null;
    return {host:!!o.privateKey,disabled:seedDisabled,trial,sent:sentFragments,received:addedFragments,canTest:canTestSeed()};
  }
  function clearSeed(){
    trial='unused';sentFragments=addedFragments=0;
    if(placing)clearTimeout(placing.alarm);
    placing=undefined;clearOffers();confirmed.clear();outputRates.length=0;ledger.reset();
    o.webSource?.upload?.reset();
    seedDisabled=false;readyCount=missCount=readFailures=0;
  }
  function releaseSeed(d:ObjectDescriptor){
    if(placing?.d!==d)return;
    clearTimeout(placing.alarm);placing=undefined;
    if(fresh()&&known.get(d.infoHash)===d)tellTheRest(d);
  }
  function retireSeed(){
    if(seedDisabled)return;
    seedDisabled=true;clearOffers();
    if(o.privateKey&&fresh())for(const id of links())engine.sendLiveHead?.(id,{capability:SEED_OFF,epochId:epoch});
    if(placing)releaseSeed(placing.d);
    o.webSource?.upload?.reset();swarm.wake();
  }
  function placeSeed(d:ObjectDescriptor,bytes:Uint8Array){
    const upload=o.webSource?.upload;
    if(!o.privateKey||!upload||d.kind!=='media'||d.lengthBytes!==bytes.length)return false;
    const neighbours=links(),delivery=firstCopies?.snapshot().relayCapacity;
    const sent=situation?.snapshot().upload;
    outputRates.push(d.lengthBytes*8000/Math.max(1,d.durationMs));
    if(outputRates.length>10)outputRates.shift();
    const share=seedDisabled||!sent?0:fraction({
      viewers:neighbours.length,hostBps:sent.bitsPerSecond,busyShare:sent.busyShare,
      relayStreams:neighbours.reduce((sum,p)=>sum+((o.forwards?.(p)??true)?delivery?.[p]??0:0),0),
      mediaBps:outputRates.reduce((a,b)=>a+b,0)/outputRates.length,
    });
    if(trial==='queued'&&(!listed()||!neighbours.length))trial='unused';
    const testing=trial==='queued'&&!seedDisabled;
    if(!ledger.reserve(d.sequence,d.lengthBytes,share,!placing,testing))return false;
    if(testing)trial='sending';
    const permitted=()=>!seedDisabled&&placing?.d===d&&fresh()&&known.get(d.infoHash)===d&&
      (testing?listed()&&links().length>0:links().length>=2);
    // At most one active upload. Timeout or a first hard failure releases that
    // copy and stops further placements for the epoch, with no catch-up burst.
    placing={d,alarm:setTimeout(()=>{if(placing?.d===d)retireSeed();},3*fragmentMs)};
    upload.offer(d,bytes,false,permitted,()=>{
      if(!permitted()){releaseSeed(d);return;}
      sentFragments++;
      if(testing)trial='sent';
      // Allow edge propagation before issuing the first content-addressed GET.
      // A miss is *not* a reason to PUT the same object again.
      if(placing?.d!==d)return;
      clearTimeout(placing.alarm);
      placing.alarm=setTimeout(()=>{
        if(!permitted()){releaseSeed(d);return;}
        const offered=new Set<string>();
        confirmed.set(d.infoHash,offered);
        while(confirmed.size>32)confirmed.delete(confirmed.keys().next().value!);
        for(const id of links()){
          if(engine.sendLiveHead?.(id,{capability:SEED_READY,epochId:epoch,sequence:d.sequence,infoHash:d.infoHash})){
            offered.add(id);readyCount++;
          }
        }
        if(placing?.d!==d)return;
        clearTimeout(placing.alarm);
        // Briefly let the accepted object propagate. No client has to trust an
        // object-store acknowledgement, and older clients hear the usual HAVE.
        placing.alarm=setTimeout(()=>releaseSeed(d),Math.min(fragmentMs/2,850));
      },300);
    },undefined,()=>{if(placing?.d===d)retireSeed();});
    return true;
  }
  function seedMessage(id:string,h:Record<string,unknown>){
    if(!o.webSource||!fresh()||seedDisabled||h.epochId!==epoch||!peers.has(id)||
       typeof h.infoHash!=='string'||o.hasMember?.(id)===false)return;
    const d=known.get(h.infoHash);
    if(!d||d.kind!=='media'||h.sequence!==d.sequence)return;
    if(h.capability===SEED_MISS){
      if(!o.privateKey||!confirmed.get(d.infoHash)?.delete(id))return;
      // No edge re-uploads. A miss makes this session peer-only.
      missCount++;retireSeed();return;
    }
    if(o.privateKey||!o.webSource.fetch||!o.isHost(id)||d.sequence<next||ready.has(d.sequence)||grants.has(d.infoHash))return;
    grants.set(d.infoHash,{host:id,epoch,sequence:d.sequence,until:clock()+Math.min(8000,o.webSource.lifetimeSeconds*1000)});
    while(grants.size>32)grants.delete(grants.keys().next().value!);
    swarm.wake();
  }
  function grantedSeed(f:{id:string;sequence:number}){
    const g=grants.get(f.id);
    return !seedDisabled&&!!g&&!!o.webSource?.fetch&&g.epoch===epoch&&g.until>clock()&&f.sequence===g.sequence&&
      known.get(f.id)?.sequence===f.sequence&&peers.has(g.host)&&o.isHost(g.host)&&o.hasMember?.(g.host)!==false;
  }
  async function getSeed(d:ObjectDescriptor,signal:AbortSignal,flowing:()=>void):Promise<StreamTransfer>{
    const grant=grants.get(d.infoHash),f={id:d.infoHash,sequence:d.sequence};
    const valid=()=>!signal.aborted&&fresh()&&known.get(d.infoHash)===d&&grants.get(d.infoHash)===grant&&grantedSeed(f);
    if(!grant||!valid())throw Error('Web seed is no longer offered');
    try{
      const bytes=await o.webSource!.fetch!.get(d,AbortSignal.any([signal,reads.signal]),flowing,1);
      if(!valid())throw Error('Web seed expired');
      // Check signed SHA-256, info hash and current room generation at insertion.
      await engine.put({kind:d.kind,track:d.track,sequence:d.sequence,mediaStartMs:d.mediaStartMs,durationMs:d.durationMs,
        mime:d.mime,codecConfigId:d.codecConfigId,bytes},{infoHash:d.infoHash,sha256:d.sha256,current:valid});
      if(!valid())throw Error('Web seed expired');
      return {bytes,remote:true,reused:false,remoteBytes:bytes.length,web:true};
    }catch(error){
      if(valid()){
        readFailures++;
        engine.sendLiveHead?.(grant.host,{capability:SEED_MISS,epochId:epoch,sequence:d.sequence,infoHash:d.infoHash});
        retireSeed();
      }
      throw error;
    }
  }

  const holds=(d:ObjectDescriptor)=>!!engine.has(d.infoHash);
  function canServe(hash:string,peer?:string){return fresh()&&o.forward()&&known.has(hash)&&(!peer||peers.has(peer));}
  /** Sent ahead of the sharer's queue: what a viewer's playback is waiting for, and a first copy to the neighbour chosen for it. */
  function urgent(hash:string,peer:string){
    if(!canServe(hash,peer))return false;
    if(firstCopies?.waitingFor(hash)===peer)return true;
    const claim=urgentClaims.get(peer);
    return claim?.hash===hash&&claim.until>Date.now();
  }
  /** A fragment the sharer is keeping for one neighbour is not for this one yet. */
  function keptFromPeer(hash:string,peer:string){
    if(placing?.d.infoHash===hash)return true;
    const chosen=firstCopies?.waitingFor(hash);
    return chosen!==undefined&&chosen!==peer;
  }
  /** Sent after the others in the sharer's queue: a fragment this neighbour can soon get from someone else. */
  function defer(hash:string,peer:string){
    const d=known.get(hash),started=spreadStarted.get(hash);
    if(d&&fresh()&&compact(peer)&&keptFromPeer(hash,peer))return true;
    // Before the first HAVE, let a proven relay request the piece first. The serve
    // gate still bypasses this hint for urgent or aged requests.
    if(o.privateKey&&config.firstCopy.enabled&&started===undefined&&d?.kind==='media'&&
       fresh()&&compact(peer)&&o.forwards?.(peer)===false){
      return links().some(id=>{
        const ready=available.get(id);
        return id!==peer&&compact(id)&&o.forwards?.(id)===true&&!!ready&&ready.sequence>0&&ready.until!==-Infinity;
      });
    }
    if(!o.privateKey||!d||!fresh()||!compact(peer)||started===undefined||Date.now()-started>=config.swarm.sharerSpreadMs)return false;
    const alternatives=have.holders(d.sequence,links()).filter(id=>id!==peer);
    if(!alternatives.length)return false;
    // In the second half of the initial fill, an existing request can use
    // spare host capacity if every alternative is measured below programme
    // pace. Compare one media interval with two copies (2 × 8 bits × 1000 ms).
    // This only drops the ordinary spread hint. Keep active transfers protected.
    const target=config.delayLadderSeconds[device.startRung-1]*config.ready.bufferFraction;
    if(d.kind==='media'&&d.sequence*config.fragmentSeconds>target/2&&
       d.sequence<=Math.ceil(target/config.fragmentSeconds)&&pictureActive&&situation&&firstCopies){
      const {level,upload}=situation.snapshot();
      if(!level&&!upload.pressed&&upload.bitsPerSecond&&d.durationMs>0&&upload.bitsPerSecond*d.durationMs>=16_000*d.lengthBytes){
        const {relayCapacity}=firstCopies.snapshot();
        if(alternatives.every(id=>relayCapacity[id]>0&&relayCapacity[id]<1))return false;
      }
    }
    return true;
  }
  function noteHave(peer:string,hash:string,seq:number){
    have.note(peer,seq);
    if(!o.privateKey)return;
    if(!spreadStarted.has(hash)){spreadStarted.set(hash,Date.now());while(spreadStarted.size>retention+1)spreadStarted.delete(spreadStarted.keys().next().value!);}
    // The first copy has landed: everyone else may now hear that the sharer holds it too.
    const d=known.get(hash);
    if(d&&firstCopies?.held(hash,peer))tellTheRest(d);
  }
  const adverts=createStreamAdverts({engine,epoch:()=>epoch,retention,backfill:peer=>relay.backfill(peer),
    mayRetry:(peer,d)=>canServe(d.infoHash,peer)&&links().includes(peer)&&holds(d)&&!keptFromPeer(d.infoHash,peer)});
  const relay=createHeadRelay({engine,roomId:o.roomId,sourceKey:o.sourceKey,source:!!o.privateKey,isSigner:id=>o.isHost(id),retention,windowSize,
    current,links,hasPeer:id=>peers.has(id),head:()=>head,epoch:()=>epoch,
    // A neighbour who has just been sent a head can be told which of its fragments are already held here.
    delivered:(peer,h)=>{
      if(h.ended||!o.forward())return;
      for(const d of h.objects)if(holds(d)&&!keptFromPeer(d.infoHash,peer))adverts.announce(peer,d);
    }});
  const compact=relay.compact;
  function announce(d:ObjectDescriptor){if(o.forward())for(const id of links())adverts.announce(id,d);}
  function tellTheRest(d:ObjectDescriptor){for(const id of links())if(!adverts.has(id,d.infoHash))adverts.announce(id,d);}
  // Ordinary HAVEs, including repeated advertisements for the init object, are not readiness signals.
  const spreaders=()=>links().filter(compact).map(id=>{
    const report=available.get(id),initCredit=report?.initCredit;
    // Selection spends the credit; an in-flight transfer keeps its ordinary completion deadline.
    const until=(report?.until??-Infinity)+(initCredit?.used?config.firstCopy.waitMs:0);
    const willing=o.forwards?.(id)??true;
    return {id,spreads:willing&&until>clock(),initCredit,awaitingMedia:willing&&report?.sequence===0&&report.until!==-Infinity};
  });
  function activeReceiver(){
    const state=sink?.snapshot();
    return config.firstCopy.enabled&&fresh()&&(o.firstCopyVisible?.()??true)&&!!state&&
      !failedDecoder&&!state.away&&!state.pausedByUser&&network.state()==='normal';
  }
  const canTakeFirstCopy=()=>o.forward()&&activeReceiver();
  function reportReadiness(d?:ObjectDescriptor,received?:{supplier:string;elapsedMs:number}){
    if(o.privateKey||!config.firstCopy.enabled)return;
    const active=activeReceiver(),ready=active&&o.forward();
    const receiptOnly=active&&!ready&&d&&received;
    if((ready&&!d)||(!ready&&!announcedReady&&!receiptOnly))return;
    const host=links().find(o.isHost);
    if(!host||!compact(host))return;
    // A viewer may verify a relay's delivery while choosing never to serve the picture.
    if(receiptOnly){
      engine.sendLiveHead?.(host,{capability:RELAY_DOWNLOAD,epochId:epoch,sequence:d.sequence,infoHash:d.infoHash,...received});
      if(!announcedReady)return;
    }
    if(engine.sendLiveHead?.(host,{capability:FIRST_COPY_READY,epochId:epoch,ready,
      ...(ready&&d?{sequence:d.sequence,infoHash:d.infoHash,...received}:{})}))announcedReady=ready;
  }
  // Completed original media copies establish sender pressure. Outstanding demand and verified pieces identify silence.
  const situation=o.privateKey&&o.setPictureBits?createSituationPicture(config.renditions.video360.bitsPerSecond,clock,config.renditions[device.sound].bitsPerSecond):undefined;
  let pictureActive=false,pictureAudience=false,pictureApplied:number|null=null,pictureForwarded:number|null=null;
  function syncPictureAudience(){
    const audience=o.hasAudience?.()??peers.size>0;
    if(audience!==pictureAudience){situation?.audienceChanged();pictureAudience=audience;}
    return audience;
  }
  function pricePicture(){
    if(!pictureActive||!situation)return;
    syncPictureAudience();
    const want=situation.update();
    if(want!==pictureApplied||want!==pictureForwarded){pictureForwarded=want;if(o.setPictureBits!(want))pictureApplied=want;}
  }
  const stopUploadReports=(situation||(!o.privateKey&&config.firstCopy.enabled))?engine.observeLiveUploads?.((receiver,hash,elapsedMs)=>{
    const d=known.get(hash),host=links().find(o.isHost);
    if(situation&&pictureActive&&peers.has(receiver)&&d?.kind==='media')situation.completed(d.sequence,elapsedMs,d.lengthBytes);
    if(o.privateKey||!config.firstCopy.enabled||!host||receiver===host||!d||d.kind!=='media'||!compact(host)||!canTakeFirstCopy())return;
    engine.sendLiveHead?.(host,{capability:RELAY_UPLOAD,epochId:epoch,sequence:d.sequence,infoHash:hash,receiver,elapsedMs});
  }):undefined;
  const stopUploadDemand=situation&&engine.observeLiveUploadDemand?.((receiver,hash)=>{
    const d=known.get(hash);
    if(!pictureActive||d?.kind!=='media')return;
    return situation.requested(receiver,d.sequence,()=>pictureActive&&fresh()&&known.get(hash)===d&&(o.hasMember?.(receiver)??peers.has(receiver)));
  });
  function observeRelay(side:'upload'|'download',d:ObjectDescriptor,supplier:unknown,receiver:unknown,elapsed:unknown){
    const neighbours=links();
    if(typeof supplier!=='string'||typeof receiver!=='string'||supplier===receiver||
       !neighbours.includes(supplier)||!neighbours.includes(receiver)||!compact(supplier)||!compact(receiver)||
       !(o.forwards?.(supplier)??true)||available.get(supplier)?.until===-Infinity)return;
    firstCopies?.observeRelay(side,d.infoHash,supplier,receiver,elapsed,d.durationMs,peers.size-1);
  }
  function noteTransfer(peer:string,m:Record<string,unknown>){
    if(!firstCopies||!config.firstCopy.enabled||!fresh()||m.epochId!==epoch||typeof m.infoHash!=='string')return;
    const d=known.get(m.infoHash),latest=head?.objects.at(-1)?.sequence??0;
    if(!d||d.kind!=='media'||m.sequence!==d.sequence||d.sequence<latest-3)return;
    if(m.capability===RELAY_UPLOAD)observeRelay('upload',d,peer,m.receiver,m.elapsedMs);
    else observeRelay('download',d,m.supplier,peer,m.elapsedMs);
  }
  function noteReadiness(peer:string,m:Record<string,unknown>){
    if(!firstCopies||!config.firstCopy.enabled||!fresh()||!compact(peer)||m.epochId!==epoch)return;
    const previous=available.get(peer);
    if(m.ready===false){
      if(previous?.until!==-Infinity){
        if(previous)previous.until=-Infinity;
        else available.set(peer,{sequence:-1,until:-Infinity});
        firstCopies.forget(peer);
        settleFirstCopies();
      }
      return;
    }
    if(m.ready!==true||typeof m.infoHash!=='string')return;
    const d=known.get(m.infoHash),latest=head?.objects.at(-1)?.sequence??0;
    if(!d||m.sequence!==d.sequence)return;
    if(d.kind==='init'){
      if(d!==init||d.sequence!==0||latest>1||!adverts.has(peer,d.infoHash)||initCreditSeen.has(peer)||initCreditSeen.size>=256)return;
      initCreditSeen.add(peer);
      if(!previous||previous.sequence<0)available.set(peer,{sequence:0,until:clock()+fragmentMs+Math.min(config.firstCopy.waitMs,1000),initCredit:{used:false}});
      return;
    }
    if(d.sequence<latest-3)return;
    if(typeof m.supplier==='string')observeRelay('download',d,m.supplier,peer,m.elapsedMs);
    // Reordered transfer receipts can match independently. Only new progress renews readiness.
    if(d.sequence<=(previous?.sequence??0))return;
    available.set(peer,{sequence:d.sequence,until:clock()+3*fragmentMs+Math.min(config.firstCopy.waitMs,3000)});
  }
  function keepFor(peer:string,d:ObjectDescriptor){
    if(!adverts.offer(peer,d))return false;
    return engine.sendLiveHead?.(peer,{capability:FIRST_COPY,epochId:epoch,sequence:d.sequence,infoHash:d.infoHash})===true;
  }
  /** The sharer's new fragment goes to one neighbour first when there is one worth choosing, and otherwise to everyone. */
  function spread(d:ObjectDescriptor){
    const chosen=d.kind==='media'?firstCopies?.begin(d.infoHash,d.sequence,spreaders(),peers.size-1):undefined;
    if(chosen&&keepFor(chosen,d))return;
    firstCopies?.drop(d.infoHash);announce(d);
  }
  /** First copies that have waited too long go to the next neighbour, and then to everyone. */
  function settleFirstCopies(){
    if(!firstCopies||!fresh())return;
    for(const step of firstCopies.due(spreaders(),peers.size-1,hash=>engine.leadingLiveRelay?.(hash))){
      const d=known.get(step.hash);
      if(d&&step.to&&keepFor(step.to,d))continue;
      if(step.to)firstCopies.drop(step.hash);
      if(d)tellTheRest(d);
    }
  }
  function noteKeptForMe(peer:string,m:Record<string,unknown>){
    if(o.privateKey||!config.firstCopy.enabled||!o.isHost(peer)||typeof m.infoHash!=='string'||!INFO_HASH.test(m.infoHash)||typeof m.epochId!=='string'||!EPOCH_ID.test(m.epochId)||
       !Number.isSafeInteger(m.sequence)||(m.sequence as number)<1)return;
    if(!canTakeFirstCopy()){reportReadiness();return;}
    keptForMe.set(m.infoHash,{sequence:m.sequence as number,epochId:m.epochId,until:Date.now()+config.firstCopy.waitMs});
    while(keptForMe.size>16)keptForMe.delete(keptForMe.keys().next().value!);
    swarm.wake();
  }
  /** The message can arrive before the head that names the fragment, so it is checked when it is used. */
  function isKeptForMe(f:{id:string;sequence:number}){
    const kept=keptForMe.get(f.id);
    return !!kept&&kept.until>Date.now()&&kept.epochId===epoch&&kept.sequence===f.sequence&&known.get(f.id)?.sequence===f.sequence&&canTakeFirstCopy();
  }
  const reconcile=()=>adverts.reconcile({forwarding:o.forward()&&fresh(),ended:!!head?.ended,known:hash=>known.has(hash)});
  function forwardingChanged(){
    reportReadiness();
    if(!o.forward())for(const id of peers)for(const d of known.values())engine.revokeServe?.(id,d.infoHash);
    reconcile();
    if(o.forward())for(const id of links())relay.backfill(id);
  }
  function retain(d:ObjectDescriptor){
    if(known.has(d.infoHash))return;
    known.set(d.infoHash,d);
    if(d.kind==='init'){init=d;return;}
    // A resumed encoder replays its header, then continues its original
    // sequence. The header alone says nothing about that first media number.
    if(!next)next=d.sequence;
    media.set(d.sequence,d);approximateBytes+=d.lengthBytes;sampleBytes=d.lengthBytes;
    while(media.size>retention||approximateBytes>byteLimit){
      const seq=Math.min(...media.keys()),old=media.get(seq)!;
      media.delete(seq);known.delete(old.infoHash);directRepairs.delete(old.infoHash);ready.delete(seq);approximateBytes-=old.lengthBytes;swarm.dropBelow(seq+1,true);
    }
  }
  function restartViewer(){
    const old=sink;sink=undefined;if(old)void old.close().catch(()=>{});
    draining=false;initAppended=false;waitingForHeader=false;pendingProbe=undefined;ready.clear();lastPlayableProgress=clock();changing++;
  }
  function reset(){
    clearSeed();
    available.clear();initCreditSeen.clear();announcedReady=false;unofferedCursor=undefined;cursorUrgency=undefined;
    restartViewer();swarm.close();swarm=makeSwarm();head=undefined;init=undefined;media.clear();known.clear();resume.clear();
    everPresented=false;refillPlayer=undefined;refillFrame=0;refillActive=false;lastAdvanceAt=undefined;
    openingRequests=0;openingVerified=0;openingPromotions=0;
    refillTelemetry={activations:0,resumptions:0,requestedSequences:[],verifiedSequences:[],appendedSequences:[]};
    keptRelaySequences.length=0;verifiedRelaySequences.length=0;
    clearTimeout(repairWake);repairWake=undefined;repairEvidence=undefined;activeDirectRepair=undefined;directRepairs.clear();
    epoch='';next=0;sequence=0;approximateBytes=0;missingSequence=0;missingSince=0;replacement=undefined;relay.reset();urgentClaims.clear();spreadStarted.clear();firstCopies?.reset();keptForMe.clear();failedDecoder=false;localInit=undefined;localLatest=undefined;verifiedInit=undefined;wasAway=false;receivedSizes.length=0;have=createHaveMap();meter=createDeliveryMeter();probeOnly=undefined;network.reset();
  }
  async function drain(){
    if(draining||!sink||!fresh()||failedDecoder)return;
    const player=sink, generation=changing;draining=true;
    try{
      while(current()&&player===sink&&fresh()&&!player.snapshot().away){
        const slot=initAppended?next:0,item=ready.get(slot);if(!item)break;
        if(player.snapshot().bufferedSeconds>=config.delayLadderSeconds[device.maxRung-1]+config.fragmentSeconds)break;
        const bufferedBefore=player.snapshot().bufferedSeconds;
        // The viewer's unmodified transfer meter counts the entire byte
        // array. A resumed fragment is playable but not a full wire sample.
        await player.append(item.d,item.bytes,item.reused?undefined:item);
        if(player!==sink||generation!==changing||!current())return;
        const after=player.snapshot(),grew=after.bufferedSeconds>bufferedBefore;
        if(grew)lastPlayableProgress=clock();
        if(slot>0&&refillActive&&refillTelemetry.requestedSequences.includes(slot))noteRefill(refillTelemetry.appendedSequences,slot);
        if(item.web&&slot>0){appendedWebMediaBytes+=item.bytes.length;addedFragments++;}
        ready.delete(slot);appended++;if(slot===0)initAppended=true;else next++;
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
  function observeProtectedRefill(){
    if(o.privateKey||!sink||!fresh()||failedDecoder){refillActive=false;refillPlayer=undefined;return;}
    const state=sink.snapshot(),frames=state.presentedFrames;
    if(state.presentedPlayback===true)everPresented=true;
    if(refillPlayer!==sink){refillPlayer=sink;refillFrame=typeof frames==='number'?frames:0;}
    if(state.pausedByUser||state.away||state.breakSoundChosen||state.breakMode==='words'){
      refillActive=false;return;
    }
    if(refillActive&&state.playing===true&&typeof frames==='number'&&frames>refillFrame){
      refillActive=false;refillTelemetry.resumptions++;return;
    }
    if(!refillActive&&everPresented&&state.playing===false&&
       (state.stalled===true||missingSequence===next&&next>0)){
      refillActive=true;refillFrame=typeof frames==='number'?frames:0;refillTelemetry.activations++;
    }
  }
  /** Leave normal opening and deliberate breaks on the usual relay schedule. */
  function shortOfReserve(){
    if(o.privateKey||!sink||!fresh()||!initAppended||failedDecoder||replacement||network.state()!=='normal')return false;
    const state=sink.snapshot();
    if(!(everPresented||state.presentedPlayback)||state.pausedByUser||state.away||state.breakSoundChosen||state.breakMode==='words')return false;
    return state.bufferedSeconds<0.5*config.delayLadderSeconds[device.startRung-1];
  }
  function protectedRefill(sequence:number){
    if(!refillActive||!sink||!fresh()||!initAppended||!next||replacement||network.state()!=='normal')return false;
    const state=sink.snapshot();
    if(state.pausedByUser||state.away||state.breakSoundChosen||state.breakMode==='words')return false;
    if(refillPlayer===sink&&state.playing===true&&typeof state.presentedFrames==='number'&&state.presentedFrames>refillFrame)return false;
    const target=state.bufferTargetSeconds;
    if(typeof target!=='number'||!Number.isFinite(target)||target<=0)return false;
    let needed=Math.min(3*config.fragmentSeconds,target)-Math.max(0,state.bufferedSeconds);
    let previousEnd:number|undefined;
    for(let seq=next,count=0;needed>0.05&&count<6;seq++,count++){
      const part=media.get(seq);
      if(!part||known.get(part.infoHash)!==part||!Number.isFinite(part.durationMs)||part.durationMs<=0)break;
      if(previousEnd!==undefined&&Math.abs(part.mediaStartMs-previousEnd)>100)break;
      if(seq===sequence)return !ready.has(seq);
      needed-=part.durationMs/1000;
      previousEnd=part.mediaStartMs+part.durationMs;
    }
    return false;
  }
  /** During a nearly complete opening, one connected relay can fill an advertised gap promptly. */
  function openingCursor(sequence:number){
    if(sequence!==next||o.privateKey||!sink||!fresh()||!initAppended||failedDecoder||everPresented||replacement||
       network.state()!=='normal'||ready.has(sequence)||
       (head?.objects.at(-1)?.sequence??0)<=sequence)return;
    const state=sink.snapshot(),part=media.get(sequence);
    if(!part||known.get(part.infoHash)!==part||state.startupReason||state.playing||state.presentedPlayback||state.stalled||
       state.state!=='filling'||state.pausedByUser||state.away||state.breakSoundChosen||state.breakMode==='words'||
       o.firstCopyVisible?.()===false)return;
    const target=config.delayLadderSeconds[device.startRung-1]*config.ready.bufferFraction;
    const remaining=target-state.bufferedSeconds;
    if(state.bufferTargetSeconds!==target||remaining<=0.05||remaining>target/2+0.05)return;
    // One signed successor is enough when this is the last piece needed.
    // Earlier in the opening, wait for a persistent gap or more lookahead.
    if(remaining>config.fragmentSeconds+0.05&&!ready.has(sequence+1)&&!ready.has(sequence+2)&&
       !(media.has(sequence+1)&&media.has(sequence+2))&&clock()-lastPlayableProgress<fragmentMs)return;
    const offered=have.holders(sequence,links());
    if(!offered.some(id=>o.isHost(id)||o.forwards?.(id)!==false))return;
    if(o.forward()&&offered.some(o.isHost)){
      const willing=[o.selfId,...[...peers].filter(id=>!o.isHost(id)&&o.forwards?.(id)!==false)].sort();
      if(willing[(sequence-1)%willing.length]===o.selfId)return 'prompt' as const;
    }
    // The normal per-viewer turn still expires if the selected relay is paused,
    // no longer connected, or was selected from a different view of the room.
    return 'staggered' as const;
  }
  // The ordinary cursor priority applies once playback has actually begun.
  function priorityCursor():number|null{
    if(o.privateKey||!fresh()||!initAppended||!next||!sink||failedDecoder||ready.has(next)||replacement||
       network.state()!=='normal'||!media.has(next))return null;
    const state=sink.snapshot();
    if(!state.startupReason||state.playing!==false||state.pausedByUser||state.away||
       state.breakSoundChosen||state.breakMode==='words')return null;
    return have.holders(next,links()).length?next:null;
  }
  function relayRequestAtRisk(hash:string,peer:string,neighbours=links()){
    const d=media.get(next),state=sink?.snapshot();
    if(o.privateKey||!fresh()||!initAppended||!everPresented||!state||failedDecoder||replacement||
       !o.isHost(peer)||!o.forward()||network.state()!=='normal'||state.pausedByUser||state.away||
       state.breakSoundChosen||state.breakMode==='words'||d?.infoHash!==hash||known.get(hash)!==d||ready.has(next))return false;
    // Wait for an interruption in verified playback supply, as well as a
    // dwindling reserve. This leaves opening and normal lookahead unchanged.
    if(clock()-lastPlayableProgress<3*fragmentMs||state.bufferedSeconds>5*config.fragmentSeconds)return false;
    const offered=have.holders(next,neighbours);
    return offered.length===1&&offered[0]===peer;
  }
  function keepLiveRelayRequest(hash:string,peer:string){
    if(!relayRequestAtRisk(hash,peer))return false;
    noteRefill(keptRelaySequences,next);
    return true;
  }
  // Promote a request that was issued as lookahead once it becomes the
  // urgent play cursor. Only refresh an existing offered supplier; this
  // sends no fetch and cannot invent a holder or bypass verification.
  function refreshCursorUrgency(){
    const state=sink?.snapshot(),d=media.get(next),opening=openingCursor(next)==='prompt';
    if(o.privateKey||!fresh()||!initAppended||!state||(!state.startupReason&&!opening)||state.pausedByUser||state.away||
       state.breakSoundChosen||state.breakMode==='words'||network.state()!=='normal'||
       !d||known.get(d.infoHash)!==d||ready.has(next)){
      cursorUrgency=undefined;return;
    }
    const neighbours=links(),offered=have.holders(next,neighbours),peer=swarm.activeSupplier(d.infoHash,offered);
    if(!peer||(opening?!o.isHost(peer):!waitingFor(next)&&!relayRequestAtRisk(d.infoHash,peer,neighbours))){cursorUrgency=undefined;return;}
    const at=clock();
    if(cursorUrgency?.epoch===epoch&&cursorUrgency.hash===d.infoHash&&cursorUrgency.peer===peer&&
       at>=cursorUrgency.at&&at-cursorUrgency.at<2500)return;
    const accepted=engine.sendLiveUrgent?.(peer,epoch,d)===true;
    if(opening&&accepted)openingPromotions++;
    cursorUrgency={epoch,hash:d.infoHash,peer,at,accepted};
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
  // A stalled viewer may ask for a HAVE once, after its stagger, without starting an unadvertised fetch.
  // Older senders ignore this hint. The reserving host offers itself to at most one extra viewer per fragment.
  function askForStalledOffer(){
    if(!config.firstCopy.enabled)return;
    const d=repairCursor(),neighbours=links();
    if(!d||have.holders(d.sequence,neighbours).length)return;
    const host=neighbours.find(o.isHost);
    if(!host||!compact(host))return;
    if(unofferedCursor?.hash!==d.infoHash)unofferedCursor={hash:d.infoHash,since:clock(),asked:false};
    if(!unofferedCursor.asked&&clock()-unofferedCursor.since>=repairDelay){
      unofferedCursor.asked=true;
      engine.sendLiveUrgent?.(host,epoch,d);
    }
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
  // A cached object or web copy says nothing about whether a peer can deliver.
  const hasHeaderRepairEvidence=()=>[...ready.values()].some(item=>item.remote&&!item.web&&item.d.kind==='media');
  function repairOwner(hash:string,offered:readonly string[],neighbours:readonly string[]){
    if(offered.length||directRepairs.has(hash))return;
    // A missed header offer must not require a new visit. Allow one ordinary,
    // verified fetch from the signer, only after a later peer fragment arrived.
    if(waitingForHeader&&hash===init?.infoHash&&fresh()&&!sink?.snapshot().pausedByUser&&
       hasHeaderRepairEvidence())return neighbours.find(o.isHost);
    if(repairEvidence?.hash!==hash)return;
    const age=clock()-repairEvidence.at;
    if(age<repairDelay||age>=repairEvidenceMs||repairCursor()?.infoHash!==hash)return;
    // This role comes from current authenticated membership. Requests still
    // use the existing live engine, source cache checks and upload limits.
    return neighbours.find(o.isHost);
  }
  function fragmentSuppliers(f:{id:string;sequence:number}){
    // While the stream cannot be decoded, only seek evidence from peers.
    // Stop asking for media once a peer delivers or we have tried the repair.
    if(waitingForHeader&&f.sequence>0){
      if(!init||directRepairs.has(init.infoHash)||hasHeaderRepairEvidence()||
         sink?.snapshot().pausedByUser||engine.inspectCache?.(f.id))return [];
      return have.holders(f.sequence,links());
    }
    const neighbours=links(),offered=have.holders(f.sequence,neighbours),owner=repairOwner(f.id,offered,neighbours);
    const ordinary=owner?[owner]:offered;
    return grantedSeed(f)?[...ordinary,WEB_SOURCE_PEER]:ordinary;
  }
  function makeSwarm(){return createLiveSwarm<StreamTransfer>({settings:config.swarm,
    holders:f=>pendingProbe||probeOnly&&f.id!==probeOnly?[]:fragmentSuppliers(f),rank:id=>o.isHost(id)?1:0,
    parallel:()=>network.state()==='probing'?1:parallelRequests({deliveryBitsPerSecond:meter.bitsPerSecond(),fragmentBytes:sampleBytes,settings:config.swarm}),
    urgent:f=>f.sequence===0||waitingFor(f.sequence),
    partialAge:(peer,f,signal)=>{
      if(!f.sequence||peer===WEB_SOURCE_PEER||o.isHost(peer)||network.state()!=='normal')return;
      // The initial fill has time in reserve. Once playback has begun keep deadline repair immediate.
      if(waitingFor(f.sequence)&&(everPresented||sink?.snapshot().state!=='filling'))return;
      return engine.partialLivePieceAge?.(peer,f.id,signal);
    },
    cursor:f=>f.sequence===priorityCursor(),
    openingCursor:f=>openingCursor(f.sequence),
    refill:f=>protectedRefill(f.sequence),
    inOrder:shortOfReserve,
    // A lone holder may need one more fragment of lead. Keep this below
    // actual urgency, with ordinary spreading, hedging and upload limits.
    weighted:true,
    catchUp:catchUpWindow(config.delayLadderSeconds[device.startRung-1],config.fragmentSeconds,config.ready.playWhenSlowAtFraction),
    granted:f=>isKeptForMe(f)||grantedSeed(f),
    prefer:f=>preferBufferedCursor(f.sequence)||!!replacement&&f.sequence>=replacement.first&&f.sequence<=replacement.last,
    fetch:(peer,f,signal,flowing)=>{const d=known.get(f.id);if(!d||!fresh()||signal.aborted)return Promise.reject(Error('Stream fragment expired'));
      if(peer===WEB_SOURCE_PEER)return getSeed(d,signal,flowing);
      const neighbours=links(),offered=have.holders(f.sequence,neighbours);
      let direct:{hash:string}|undefined;
      if(!offered.includes(peer)){
        // Re-check after selection. An intervening HAVE takes precedence,
        // and a failed unadvertised request is not repeated for this cursor.
        if(repairOwner(f.id,offered,neighbours)!==peer)return Promise.reject(Error('Stream supplier unavailable'));
        directRepairs.add(f.id);activeDirectRepair=direct={hash:f.id};
      }
      const opening=openingCursor(f.sequence);
      if(opening)openingRequests++;
      if(f.sequence===0||(!opening&&waitingFor(f.sequence))||opening==='prompt'&&o.isHost(peer)){
        const accepted=engine.sendLiveUrgent?.(peer,epoch,d)===true;
        if(f.sequence===next&&offered.includes(peer))cursorUrgency={epoch,hash:d.infoHash,peer,at:clock(),accepted};
      }
      const requestedCursor=next,requestedEpoch=epoch,protectedRequest=protectedRefill(f.sequence);
      const requestedAt=clock(),player=sink,generation=changing;
      if(protectedRequest)noteRefill(refillTelemetry.requestedSequences,f.sequence);
      const staged=!direct&&d.kind==='media'&&d.sequence===next&&network.state()!=='probing'&&!engine.has(d.infoHash)
        ? resume.open({epoch:requestedEpoch,peer,descriptor:d,expiresAtMs:head!.expiresAtMs,permitted:()=>
            fresh()&&epoch===requestedEpoch&&known.get(d.infoHash)===d&&media.get(d.sequence)===d&&
            links().includes(peer)&&have.has(peer,d.sequence)})
        : undefined;
      let remoteBytes=0,progressedBytes=0,reused=false,completed=false;
      let firstPieceAt:number|undefined;
      return engine.fetch(d,[peer],signal,progress=>{
        const freshBytes=progress.remoteVerifiedBytes??0;
        const verified=progress.remoteVerifiedBytes??progress.verifiedBytes;
        if(verified>progressedBytes){progressedBytes=verified;flowing();}
        const newRemote=freshBytes>remoteBytes;
        remoteBytes=freshBytes;
        if(staged&&progress.remoteVerifiedBytes!==undefined&&progress.verifiedBytes>freshBytes)reused=true;
        if(player?.observeRefillProgress&&newRemote&&progress.verifiedBytes===freshBytes&&freshBytes<d.lengthBytes&&
           progress.totalBytes===d.lengthBytes&&d.kind==='media'&&!signal.aborted&&player===sink&&generation===changing&&
           fresh()&&epoch===requestedEpoch&&media.get(next)===d&&network.state()==='normal'&&!replacement){
          const observedAt=clock();
          firstPieceAt??=observedAt;
          player.observeRefillProgress(d,{requestedAt,firstPieceAt,observedAt,bytes:freshBytes});
        }
      },staged?.lease).then(bytes=>{
        completed=true;
        if(protectedRequest&&!signal.aborted&&fresh()&&epoch===requestedEpoch&&known.get(d.infoHash)===d)noteRefill(refillTelemetry.verifiedSequences,f.sequence);
        // A stale signed head or cached hit does not show that the link can
        // deliver anything. Require an entire later fragment verified from a peer.
        const remote=remoteBytes===d.lengthBytes;
        if(opening&&remote&&!signal.aborted&&fresh()&&epoch===requestedEpoch&&known.get(d.infoHash)===d)openingVerified++;
        if(!signal.aborted&&remote)noteRepairEvidence(d,requestedCursor,requestedEpoch);
        return {bytes,remote,reused,remoteBytes};
      }).finally(()=>{staged?.finish(completed);if(direct&&activeDirectRepair===direct)activeDirectRepair=undefined;});},
    wireBytes:(fragment,value)=>value.reused?value.remoteBytes:fragment.bytes,
    deliver:(f,{bytes,remote,reused,remoteBytes,web},id,beganMs,endedMs)=>{const d=known.get(f.id);if(!d||!fresh())return;
      grants.delete(f.id);keptForMe.delete(f.id);
      const transferBytes=reused?remoteBytes:bytes.length;
      const fromSource=o.isHost(id);
      if(fromSource){
        receivedFromHost+=transferBytes;
        if(d.sequence===next&&o.forward()&&remoteBytes>0)noteRefill(verifiedRelaySequences,d.sequence);
      }else if(web)receivedFromWeb+=transferBytes;
      else receivedFromViewers+=transferBytes;
      if(transferBytes>0)meter.add(beganMs,endedMs,transferBytes);
      announce(d);
      if(remote&&(d.kind==='media'||(d===init&&o.isHost(id)))){
        const received=d.kind==='media'&&!o.isHost(id)&&!web?{supplier:id,elapsedMs:Math.max(1,Math.ceil(endedMs-beganMs))}:undefined;
        reportReadiness(d,received);
      }
      if(d.kind==='media'){receivedSizes.push(bytes.length);if(receivedSizes.length>15)receivedSizes.shift();}
      const item={d,bytes,web,remote,reused,remoteBytes,beganMs,endedMs,arrivedAt:clock(),fromSource};
      if(network.state()==='probing'&&d.kind==='media'&&(!probeOnly||probeOnly===d.infoHash)){
        // Decide from the resulting in-order buffer before dropping the supplier.
        const fillingReplacement=probeOnly===d.infoHash&&replacement&&d.sequence>=replacement.first&&d.sequence<=replacement.last;
        if((d.sequence===next||fillingReplacement)&&sink&&!network.fast(transferBytes,endedMs-beganMs,pictureRate()))
          pendingProbe={item,before:sink.snapshot().bufferedSeconds,exact:d.sequence===next};
        else finishProbe(item);
      }
      if(d.kind==='init'){
        verifiedInit=item;
        if(waitingForHeader){waitingForHeader=false;sink?.setWaitingForPicture?.(null);}
      }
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
    if(verifiedInit&&!initAppended)ready.set(0,verifiedInit);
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
    const mode=network.probe(item.reused?item.remoteBytes:item.bytes.length,item.endedMs-item.beganMs,clock(),pictureRate(),!!followUp);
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
    const state=sink?.snapshot();restartViewer();swarm.close();swarm=makeSwarm();next=start??[...media.keys()][0]??0;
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
    let resumedHead=false;
    if(h.epochId===epoch&&head&&h.sequence<=head.sequence){
      if(!missingFromEarlierHead(h))return;
      retain(parts[0]);
      if(!media.has(parts[0].sequence))return;
      relay.remember(h);relay.passOn(h,id);
    }else{
      if(h.issuedAtMs<lastIssued)return;
      if(h.epochId!==epoch){if(lastIssued&&h.issuedAtMs<=lastIssued)return;reset();epoch=h.epochId;}
      if(init&&initial.infoHash!==init.infoHash||head?.ended)return;
      const newest=parts.at(-1)?.sequence??0,before=head?.objects.at(-1)?.sequence??0;
      if(newest>before&&!h.ended){
        const heardAt=clock();
        resumedHead=lastAdvanceAt!==undefined&&heardAt-lastAdvanceAt>=SILENCE_FRAGMENTS*fragmentMs;
        lastAdvanceAt=heardAt;
      }
      head=h;lastIssued=h.issuedAtMs;lastSignature=h.signature;if(!compact(id)||h.objects.length>2)relay.setWhole(h);relay.remember(h);relay.fanout(id);
      if(h.ended){engine.endLiveServing?.();restartViewer();swarm.close();resume.clear();return;}
      for(const d of h.objects)retain(d);
    }
    for(const [peer,claims] of pendingHave){
      for(const [hash,seq] of claims)if(known.get(hash)?.sequence===seq){noteHave(peer,hash,seq);claims.delete(hash);}
    }
    if(resumedHead&&shortOfReserve()){
      // A jump in sequence can be normal on the compact relay. Renew quiet
      // playback requests only when advancing picture heads actually went quiet.
      swarm.restartQuiet(QUIET_REQUEST_MS,f=>f.sequence===next||protectedRefill(f.sequence));
    }
    updateViewer();
  }
  function message(id:string,m:LiveControlMessage){
    if(!current()||!peers.has(id))return;
    if(m.op==='LIVE_HEAD'){
      const h=m.head as Record<string,unknown>;
      if(typeof h?.capability==='string'&&h.capability.startsWith('edge-stream/window-')){if(compact(id))void relay.control(id,h);return;}
      if(h?.capability===SEED_OFF){
        if(!o.privateKey&&o.webSource?.fetch&&fresh()&&o.isHost(id)&&o.hasMember?.(id)!==false&&h.epochId===epoch)retireSeed();
        return;
      }
      if(h?.capability===SEED_READY||h?.capability===SEED_MISS){seedMessage(id,h);return;}
      if(h?.capability===RELAY_UPLOAD||h?.capability===RELAY_DOWNLOAD){noteTransfer(id,h);return;}
      if(h?.capability===FIRST_COPY_READY){noteReadiness(id,h);return;}
      if(h?.capability===FIRST_COPY){noteKeptForMe(id,h);return;}
      void accept(id,m.head);return;
    }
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
      if(links().includes(id)&&firstCopies?.offerUrgent(m.infoHash,id))adverts.announce(id,known.get(m.infoHash)!);
    }
    if(m.op==='DROPPED'){resume.withdraw(id,m.below);have.dropped(id,m.below);const claims=pendingHave.get(id);if(claims)for(const [hash,seq] of claims)if(seq<m.below)claims.delete(hash);swarm.wake();}
    if(m.op==='LIVE_WITHDRAW'){
      // A withdrawal may arrive while the head is still being verified.
      if(pendingHave.get(id)?.get(m.infoHash)===m.sequence)pendingHave.get(id)!.delete(m.infoHash);
      if(m.epochId===epoch&&known.get(m.infoHash)?.sequence===m.sequence){have.remove(id,m.sequence);resume.withdraw(id,0,m.infoHash);}
      swarm.wake();
    }
  }
  function readyPeer(id:string,up:boolean){
    const previous=new Set(links());
    if(!up&&o.isHost(id)&&o.webSource?.fetch)clearOffers();
    if(up)peers.add(id);else{peers.delete(id);resume.withdraw(id,Infinity);have.forget(id);pendingHave.delete(id);relay.forget(id);adverts.forget(id);urgentClaims.delete(id);available.delete(id);firstCopies?.forget(id);}
    if(situation)syncPictureAudience();
    settleFirstCopies();
    for(const peer of links())if(!previous.has(peer)||up&&peer===id){relay.restart(peer);relay.sendCurrent(peer);}
    swarm.wake();
  }
  async function sign(ended:boolean,fence:number,input?:MediaInput){
    if(!o.privateKey||!init||!current()||publication!==fence)return;
    const now=Math.max(Date.now(),lastIssued+1);lastIssued=now;
    const h=await signHead({version:'semk2-pilot/1',roomId:o.roomId,epochId:epoch,sequence:++sequence,
      issuedAtMs:now,expiresAtMs:now+45000,ended,objects:[init,...[...media.values()].slice(-1)]},o.privateKey);
    const {signature: _signature,...unsigned}=h;
    const full=await signHead({...unsigned,objects:[init,...[...media.values()].slice(-windowSize)]},o.privateKey);
    if(fence!==publication||!current()||head&&head.sequence>=h.sequence)return;
    relay.setWhole(full);head=h;relay.remember(h);if(ended){engine.endLiveServing?.();relay.stopSending();}// Decide before relay.fanout can advertise a duplicate host copy.
    const latest=h.objects.at(-1)!;
    const seeded=!ended&&input&&input.kind==='media'&&latest.sequence===input.sequence&&placeSeed(latest,input.bytes);
    relay.fanout();if(!ended){settleFirstCopies();if(!seeded)spread(latest);}
  }
  /** The sharer watches the same picture, at the same delay, in the same pinned player as everyone else. */
  function preview(d:ObjectDescriptor,bytes:Uint8Array){
    if(failedDecoder)return;
    if(!sink){sink=o.openPicture();sink.setStreamAvailable(true);}
    sink.setSuppliers(links().length);
    const at=clock(),item={d,bytes,remote:false,reused:false,remoteBytes:0,beganMs:at,endedMs:at,arrivedAt:at};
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
    if(input.kind==='init'){publication++;reset();epoch=randomKey();pictureActive=true;situation?.reset();pictureForwarded=null;pictureApplied=null;}
    else if(!init||init.codecConfigId!==input.codecConfigId||head?.ended)return;
    const fence=publication,d=await engine.put(input);if(!current()||publication!==fence)return;
    retain(d);published++;if(situation&&d.kind==='media'&&syncPictureAudience())situation.produced(d.sequence,d.durationMs);await sign(false,fence,input);
    if(config.sharerSeesPicture&&current()&&publication===fence&&known.has(d.infoHash))preview(d,input.bytes);
  }
  function stop(){pictureActive=false;clearSeed();const fence=++publication;restartViewer();localInit=undefined;localLatest=undefined;wasAway=false;void sign(true,fence).catch(()=>{});}
  function slowEnoughToPause(){
    const s=sink?.snapshot(),when=config.slowPicture.pauseWhen;
    // An estimated slow rate can coexist with steadily growing playable video.
    // Let the active refill keep going before switching to sparse network probes.
    return !!s&&when!=='never'&&s.qualityAdvice==='lower-quality'&&
      (when==='slow'||s.stalled===true)&&clock()-lastPlayableProgress>=config.slowPicture.probeSeconds*1000;
  }
  function tick(){
    resume.purge();if(!current())return;
    pricePicture();
    reportReadiness();
    askForStalledOffer();
    reconcile();
    adverts.retry();
    relay.refresh();
    settleFirstCopies();
    if(head&&head.expiresAtMs<=Date.now()){if(!o.privateKey&&sink){reset();lastSignature='';}return;}
    relay.sendStale();
    if(sink?.snapshot().away){pauseAway();return;}
    if(wasAway){resumeAway();return;}
    if(o.privateKey){
      // A paused or full local player may fall behind the bounded retained window. Reopen at its oldest retained fragment.
      const oldest=[...media.keys()][0];
      if(sink&&initAppended&&!sink.snapshot().pausedByUser&&!draining&&localInit&&oldest!==undefined&&next>0&&next<oldest){
        const state=sink.snapshot(),initial=localInit,remaining=[...ready.entries()].filter(([seq])=>seq>=oldest);
        restartViewer();next=oldest;for(const [seq,item] of remaining)ready.set(seq,item);
        sink=o.openPicture();if(state.breakMode==='sound'||state.breakMode==='words')sink.restoreBreak?.(state.breakMode,!!state.breakSoundChosen);if(state.pausedByUser)sink.pause?.();sink.setStreamAvailable(true);ready.set(0,initial);
      }
      void drain();
    }else{
      if(sink&&init&&!initAppended&&!verifiedInit&&!failedDecoder&&media.size&&fresh()&&
         clock()-lastPlayableProgress>=config.swarm.strandedAfterSeconds*1000){
        waitingForHeader=true;
        sink.setWaitingForPicture?.('header');
        swarm.wake();
        return;
      }
      // Leave downloads active while a verified local replacement is waiting out the gap grace.
      observeProtectedRefill();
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
      refreshCursorUrgency();
      if(priorityCursor()!==null||refillActive||openingCursor(next))swarm.wake();
      void drain();
    }
  }
  const timer=setInterval(tick,1000);
  // Only the host can use the live copy for a goal. Bind the stream generation,
  // encoder and index objects before handing out a cache-only reader.
  function localGoalSource(clock:LiveGoalClock):LiveGoalSource|undefined {
    if(!o.privateKey||!engine.readCached||!init||init.codecConfigId!==clock.codecConfigId)return;
    const first=init,fence=publication,latest=head?.objects.at(-1)?.sequence??0;
    const active=()=>pictureActive&&fresh()&&publication===fence&&init===first&&clock.current();
    if(!active()||latest<1)return;
    const recent=[...media.values()].filter(d=>d.sequence<=latest).slice(-64);
    const held=(d:ObjectDescriptor)=>known.get(d.infoHash)===d&&(engine.inspectCache?.(d.infoHash)??true);
    if(!held(first))return;
    return {...clock,current:active,parts:[first,...recent.filter(held)],
      read:d=>active()&&held(d)&&d.codecConfigId===first.codecConfigId&&
        (d===first||recent.includes(d))?engine.readCached!(d):undefined};
  }
  return {publish,stop,message,readyPeer,canServe,urgent,defer,tick,forwardingChanged,seedStatus,requestSeedTest,localGoalSource,
    hasLivePicture:()=>fresh(),keepLiveRelayRequest,
    // The source may have no audience for longer than the entire media cache.
    // Keep its single decoder header across idle periods, even after a suspended tab wakes.
    liveInitHash:()=>!closed&&(o.privateKey?pictureActive:fresh())?init?.infoHash:undefined,
    isLiveObject:(hash:string)=>fresh()&&known.has(hash),
    isUrgentLiveObject(hash:string){const d=known.get(hash);return fresh()&&!!d&&(d.kind==='init'||waitingFor(d.sequence));},
    sharingPicture:()=>!!o.privateKey&&fresh()&&head?.objects.some(d=>d.kind==='media')===true,
    /** The sharer only: true while its picture is lowered because it could not send one copy as fast as it was made. */
    shortOfUpload(){return !!situation&&pictureActive&&situation.snapshot().level>0;},
    snapshot(){
      const stats=swarm.stats();
      const receiveProgress=o.privateKey||!sink?null:{
        next,hasNext:media.has(next),nextHolders:have.holders(next,links()).length,inFlight:stats.inFlight,priorityCursor:priorityCursor(),
        openingCursor:openingCursor(next)??null,openingRequests,openingVerified,openingPromotions,
        keptRelaySequences:[...keptRelaySequences],verifiedRelaySequences:[...verifiedRelaySequences],
        protectedRefill:{active:refillActive,...refillTelemetry,eligibleSequences:[...media.keys()].filter(protectedRefill).sort((a,b)=>a-b),requestedSequences:[...refillTelemetry.requestedSequences],verifiedSequences:[...refillTelemetry.verifiedSequences],appendedSequences:[...refillTelemetry.appendedSequences]},
        ready:[...ready.keys()].sort((a,b)=>a-b).slice(0,25),replacement:replacement&&{first:replacement.first,last:replacement.last}
      };
      return {published,receivedFromHost,receivedFromViewers,receivedFromWeb,appendedWebMediaBytes,
        q30:{...ledger.snapshot(),disabled:seedDisabled,offers:readyCount,misses:missCount,readFailures,weighted:true},
        webSource:{upload:o.webSource?.upload?.stats(),fetch:o.webSource?.fetch?.stats()},network:network.snapshot(),headSequence:head?.sequence??0,mediaSequence:head?.objects.at(-1)?.sequence??0,peers:peers.size,wanted:stats.wanted,delivered:appended,firstCopies:firstCopies?.snapshot()??null,controller:situation?{picture:{...situation.snapshot(),requestedTargetBitsPerSecond:situation.snapshot().videoBitsPerSecond,appliedTargetBitsPerSecond:pictureApplied}}:null,player:sink?.snapshot()??null,receiveProgress};
    },
    close(){closed=true;o.webSource?.upload?.close();pictureActive=false;stopUploadReports?.();stopUploadDemand?.();publication++;clearInterval(timer);reset();relay.close();swarm.close();peers.clear();pendingHave.clear();}
  };
}

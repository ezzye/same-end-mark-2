import {randomKey, signHead, verifyHead} from './authority';
import {createSituationPicture} from './situation-picture';
import type {LiveControlMessage, LiveHead, MediaInput, ObjectDescriptor, PeerEngine, PictureRefillProgress} from './contracts';
import {createFirstCopies} from './first-copy';
import {createHaveMap} from './have-map';
import {createHeadRelay} from './stream-head-relay';
import {createStreamAdverts} from './stream-adverts';
import {ringNeighbours} from './stream-links';
import {createLiveSwarm, parallelRequests} from './live-swarm';
import {createWebDemandSource, WEB_JOIN, WEB_GROUP, WEB_WANT, WEB_SENDING, WEB_READY, WEB_CANCEL} from './web-source-demand';
import {WEB_SOURCE_PEER, WEB_SOURCE_DEFAULTS, WEB_PUT_TIMEOUT_MS, type WebSourceFetcher, type WebSourceUploader} from './web-source';
import {createLiveFragmentResume} from './live-fragment-resume';
import {createDeliveryMeter} from './stream-readiness';
import {createStreamNetworkPolicy} from './stream-network-policy';
import type {DeviceClass, StreamingConfig} from './streaming-config';
import type {StreamViewerSnapshot} from './stream-viewer';

export type PictureSink = {
  append(d:ObjectDescriptor, bytes:Uint8Array, timing?:{beganMs:number;endedMs:number;remote?:boolean;fromSource?:boolean}):Promise<void>;
  observeRefillProgress?(d:ObjectDescriptor, progress:PictureRefillProgress):void;
  setWebSourceConfigured?(enabled:boolean):void;
  setStreamAvailable(value:boolean):void;
  setSuppliers(n:number):void;
  setCaughtUp(value:boolean):void;
  snapshot():{bufferedSeconds:number;bufferTargetSeconds?:number;pausedByUser:boolean;state?:string;qualityAdvice?:'hold'|'lower-quality';stalled?:boolean;playing?:boolean;presentedFrames?:number;presentedPlayback?:boolean;hasPlaybackReserve?:boolean;away?:boolean;breakMode?:string;breakSoundChosen?:boolean;startupReason?:'ordinary'|'reserve'|null;openingSignedSpan?:StreamViewerSnapshot['openingSignedSpan']};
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
  /** Whether a neighbour has chosen to pass the stream on. Everyone, unless told. */
  forwards?(id:string):boolean;
  /** A current complete room roster confirms that nobody else can pass on the host's stream. */
  onlyOriginalSupplier?(host:string):boolean;
  /** Room membership survives an interrupted live link. */
  hasAudience?():boolean;
  hasMember?(id:string):boolean;
  /** A hidden viewer may still serve cached objects, but cannot receive fresh reservations. */
  firstCopyVisible?():boolean;
  setPictureBits?(bitsPerSecond:number):boolean;
  /**
   * A store behind a CDN that holds each fragment for a few minutes (web-source.ts). The host gives `upload`;
   * a viewer gives `fetch`. Peers are still asked first.
   */
  webSource?:{upload?:WebSourceUploader;fetch?:WebSourceFetcher;lifetimeSeconds:number};
};
type StreamTransfer={bytes:Uint8Array;remote:boolean;reused:boolean;remoteBytes:number;web?:boolean};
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
  // Reuse the authenticated init receipt for one opening offer. Never enable
  // ongoing reservation, relay scoring reports or retries for this experiment.
  const openingMs=!config.firstCopy.enabled&&!o.webSource&&o.forwards ? config.firstCopy.mixedOpeningMs??0 : 0;
  const copySettings=openingMs?{...config.firstCopy,enabled:true,waitMs:openingMs,tries:1}:config.firstCopy;
  const firstCopies=o.privateKey?createFirstCopies({settings:copySettings,fragmentMs,now:clock}):undefined;
  let openingTimer:ReturnType<typeof setTimeout>|undefined;
  let openingOffer:'waiting'|'holder'|'fallback'|null=null;
  function finishOpeningOffer(outcome:'holder'|'fallback'){
    if(openingOffer!=='waiting')return;
    clearTimeout(openingTimer);openingTimer=undefined;
    openingOffer=outcome;
  }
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
  let lastSignature='', published=0, receivedFromHost=0, receivedFromViewers=0, receivedFromWeb=0, appendedWebMediaBytes=0, appended=0, approximateBytes=0;
  /** When this viewer first wanted each fragment: the store is asked only after the host has had time to upload it. */
  const webWantedAt=new Map<string,number>();
  let webInit:{d:ObjectDescriptor;bytes:Uint8Array}|undefined;
  let webRequest:{d:ObjectDescriptor;host:string;at:number;ahead?:boolean}|undefined;
  let webGroup=false,webGroupHost:string|undefined,webRegistered:string|undefined,webHelloAt=-Infinity,lastPlanned=0;
  let nextWebLookaheadAt=-Infinity;
  const webHoldMs=Math.min(2*fragmentMs,WEB_PUT_TIMEOUT_MS);
  type SharedNotice={host:string;hash:string;sequence:number;until:number};
  let webSending:SharedNotice|undefined;
  const pendingWebReady=new Map<string,SharedNotice>(),seenWebSending=new Set<string>();
  type WebGrant={host:string;until:number;shared:boolean};
  const webAvailable=new Map<string,WebGrant>();
  function revokeWebGrants(match:(grant:WebGrant)=>boolean){
    for(const [hash,grant] of webAvailable)if(match(grant)){
      webAvailable.delete(hash);
      swarm.cancelSupplier(hash,WEB_SOURCE_PEER);
    }
  }
  function leaveWebGroup(){
    webGroup=false;webGroupHost=undefined;webSending=undefined;pendingWebReady.clear();revokeWebGrants(g=>g.shared);
    if(webRequest?.ahead)cancelWebRequest();
  }
  let probedInit:{d:ObjectDescriptor;bytes:Uint8Array}|undefined;
  // Initial discovery retries the init from two seconds. An established programme failure retries its signed
  // media from thirty seconds. Both back off to four minutes and leave the peer download slots available.
  const WEB_CHECK_MS=2000,WEB_MEDIA_CHECK_MS=30_000,WEB_CHECK_MAX_MS=240_000;
  let webReady=false,webCheckAt=-Infinity,webCheckEvery=WEB_CHECK_MS,webChecking:AbortController|undefined;
  let failedWebMedia:{d:ObjectDescriptor;host:string;until:number}|undefined,webMediaCheckEvery=WEB_MEDIA_CHECK_MS;
  function hello(ready:boolean){
    if(!init||!fresh())return;
    const host=webRegistered??links().find(o.isHost);
    if(host&&engine.sendLiveHead?.(host,{capability:WEB_JOIN,epochId:epoch,sequence:0,infoHash:init.infoHash,ready})){
      webHelloAt=clock();webRegistered=ready?host:undefined;
    }
  }
  function eligibleWebLeaf(player=sink?.snapshot()){
    return webReady&&fresh()&&!failedDecoder&&!o.forward()&&!!player&&!player.away&&!player.pausedByUser&&
      !player.breakSoundChosen&&player.breakMode!=='words'&&network.state()==='normal';
  }
  function needsWebUpload(){
    const player=sink?.snapshot();
    return !!player&&eligibleWebLeaf(player)&&(!everPresented&&!player.presentedPlayback||shortOfReserve()||waitingFor(next));
  }
  function useShared(hash:string){
    const grant=webAvailable.get(hash);
    return !!grant?.shared&&grant.until>clock()&&webGroup&&webGroupHost===grant.host&&eligibleWebLeaf();
  }
  function sharedPut(d:ObjectDescriptor){
    return webSending?.hash===d.infoHash&&webSending.sequence===d.sequence&&webSending.host===webGroupHost&&webSending.until>clock();
  }
  function canWaitForSharedPut(d:ObjectDescriptor,player=sink?.snapshot()){
    if(!player||!next||d.sequence<next||replacement||refillActive||player.pausedByUser||player.stalled||player.away||
      player.breakSoundChosen||player.breakMode!==undefined&&player.breakMode!=='picture')return false;
    if(d.sequence>next)return true;
    // 'next' is the append cursor. It can be well ahead of the playback clock while the player builds its initial reserve.
    // Keep enough playable time for the bounded PUT and one more fragment for a peer to deliver if it fails.
    const margin=webHoldMs/1000+config.fragmentSeconds;
    if(!initAppended||!Number.isFinite(player.bufferedSeconds)||player.bufferedSeconds<margin)return false;
    if(player.playing)return player.presentedPlayback===true&&player.hasPlaybackReserve===true;
    if(everPresented||player.presentedPlayback||player.startupReason||player.state!=='filling'||
      typeof player.bufferTargetSeconds!=='number'||!Number.isFinite(player.bufferTargetSeconds))return false;
    // A single hole can conceal enough verified successors to start playback immediately when it arrives.
    let missingSeconds=player.bufferTargetSeconds-player.bufferedSeconds;
    for(let seq=next+1;missingSeconds>=margin&&ready.has(seq);seq++){
      missingSeconds-=ready.get(seq)!.d.durationMs/1000;
    }
    return missingSeconds>=margin;
  }
  function deferForSharedPut(d:ObjectDescriptor){
    if(!webSending||!sharedPut(d)||!eligibleWebLeaf()||!canWaitForSharedPut(d)||
      ready.has(d.sequence)||engine.has(d.infoHash)||have.holders(d.sequence,links()).some(peer=>!o.isHost(peer)))return;
    swarm.deferQueuedSupplier(d.infoHash,webSending.host);
  }
  function reservingLookahead(){
    if(!webRequest?.ahead)return false;
    // Never renew this deadline on another host message or a newer signed head.
    return sharedPut(webRequest.d)||clock()-webRequest.at<fragmentMs;
  }
  function grantWeb(d:ObjectDescriptor,host:string,shared:boolean){
    if(webRequest?.d===d)webRequest=undefined;
    if(webSending?.hash===d.infoHash)webSending=undefined;
    const until=clock()+o.webSource!.lifetimeSeconds*500,existing=webAvailable.get(d.infoHash);
    if(existing?.host===host&&existing.shared===shared)existing.until=until;
    else webAvailable.set(d.infoHash,{host,shared,until});
    swarm.wake();
  }
  function updateWebParticipation(){
    // A recovered reserve can still use a copy the host has already paid to publish.
    const active=eligibleWebLeaf();
    if(active&&(!webRegistered||clock()-webHelloAt>=10_000))hello(true);
    if(!active&&webRegistered){hello(false);leaveWebGroup();}
  }
  function webMissing(){
    if(webRegistered)hello(false);
    leaveWebGroup();revokeWebGrants(()=>true);cancelWebRequest();webReady=false;
    const delay=failedWebMedia?webMediaCheckEvery:webCheckEvery;
    webCheckAt=clock()+delay;
    if(failedWebMedia)webMediaCheckEvery=Math.min(WEB_CHECK_MAX_MS,delay*2);
    else webCheckEvery=Math.min(WEB_CHECK_MAX_MS,delay*2);
    swarm.wake();
  }
  function checkWebSource(){
    const web=o.webSource?.fetch,initial=init;
    const player=sink?.snapshot();
    if(!web||o.privateKey||webReady||webChecking||!initial||!fresh()||clock()<webCheckAt||
      !player||player.away||player.pausedByUser||network.state()!=='normal'||!swarm.stats().wanted)return;
    // The init can work throughout a programme outage. Recheck the failed, already-paid object without
    // occupying a peer slot or asking for an upload. When it expires, normal demand can try again after the backoff.
    const witness=failedWebMedia,checkedEpoch=epoch;
    const checkMedia=witness&&witness.until>clock();
    const sourcePresent=()=>!witness||o.isHost(witness.host)&&peers.has(witness.host)&&o.hasMember?.(witness.host)!==false;
    if(checkMedia&&!sourcePresent())return;
    const part=checkMedia?witness.d:initial;
    const checking=webChecking=new AbortController();
    web.get(part,checking.signal).then(bytes=>{if(webChecking===checking&&epoch===checkedEpoch&&init===initial&&fresh()){
      if(checkMedia){
        if(failedWebMedia!==witness||!sourcePresent())return;
        if(witness.until<=clock()){webMissing();return;}
      }
      if(part===initial&&!initAppended)probedInit={d:initial,bytes};
      if(checkMedia)webMediaCheckEvery=WEB_MEDIA_CHECK_MS;
      failedWebMedia=undefined;
      webReady=true;updateWebParticipation();requestHelper();swarm.wake();}},
      ()=>{if(webChecking===checking)webMissing();}).finally(()=>{if(webChecking===checking)webChecking=undefined;});
  }
  /** A sharer does not know in its first seconds whether it is short of upload. */
  const WEB_HOLD_MS=15_000;
  let webFirstMediaAt:number|undefined;
  let sampleBytes=100_000, changing=0, publication=0, missingSequence=0, missingSince=0;
  let replacement:{first:number;last:number;until:number}|undefined;
  let pendingProbe:PendingProbe|undefined,probeOnly:string|undefined;
  let localInit:Ready|undefined, localLatest:Ready|undefined, verifiedInit:Ready|undefined, lastPlayableProgress=clock();
  let wasAway=false;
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
  const hasLeaf=()=>links().some(id=>!o.isHost(id)&&o.hasMember?.(id)!==false&&o.forwards?.(id)===false);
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
    const chosen=firstCopies?.waitingFor(hash);
    return chosen!==undefined&&chosen!==peer;
  }
  /** Sent after the others in the sharer's queue: a fragment this neighbour can soon get from someone else. */
  function defer(hash:string,peer:string){
    const d=known.get(hash),started=spreadStarted.get(hash);
    if(d&&fresh()&&compact(peer)&&keptFromPeer(hash,peer))return true;
    return !!o.privateKey&&!!d&&fresh()&&compact(peer)&&started!==undefined&&Date.now()-started<config.swarm.sharerSpreadMs&&
      have.holders(d.sequence,links()).some(id=>id!==peer);
  }
  function noteHave(peer:string,hash:string,seq:number){
    have.note(peer,seq);
    if(!o.privateKey)return;
    if(!spreadStarted.has(hash)){spreadStarted.set(hash,Date.now());while(spreadStarted.size>retention+1)spreadStarted.delete(spreadStarted.keys().next().value!);}
    // The first copy has landed: everyone else may now hear that the sharer holds it too.
    const d=known.get(hash);
    if(d&&firstCopies?.held(hash,peer)){
      finishOpeningOffer('holder');
      tellTheRest(d);
    }
  }
  const adverts=createStreamAdverts({engine,epoch:()=>epoch,retention,backfill:peer=>relay.backfill(peer),
    mayRetry:(peer,d)=>canServe(d.infoHash,peer)&&links().includes(peer)&&holds(d)&&!keptFromPeer(d.infoHash,peer)});
  const relay=createHeadRelay({engine,roomId:o.roomId,sourceKey:o.sourceKey,source:!!o.privateKey,retention,windowSize,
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
    const until=(report?.until??-Infinity)+(initCredit?.used?copySettings.waitMs:0);
    const willing=openingMs ? o.forwards?.(id)===true&&o.hasMember?.(id)!==false&&!!initCredit : o.forwards?.(id)??true;
    return {id,spreads:willing&&until>clock(),initCredit,awaitingMedia:willing&&report?.sequence===0&&report.until!==-Infinity};
  });
  function activeReceiver(){
    const state=sink?.snapshot();
    return copySettings.enabled&&fresh()&&(o.firstCopyVisible?.()??true)&&!!state&&
      !failedDecoder&&!state.away&&!state.pausedByUser&&network.state()==='normal';
  }
  const canTakeFirstCopy=()=>o.forward()&&activeReceiver();
  function reportReadiness(d?:ObjectDescriptor,received?:{supplier:string;elapsedMs:number}){
    if(o.privateKey||!copySettings.enabled)return;
    // In opening-only mode send one remote init receipt, plus withdrawal if needed.
    if(openingMs&&(d ? d.kind!=='init'||!o.forward() : !announcedReady))return;
    const active=activeReceiver(),ready=active&&o.forward()&&(!openingMs||hasLeaf());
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
    if(!firstCopies||!copySettings.enabled||!fresh()||!compact(peer)||m.epochId!==epoch)return;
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
    if(openingMs||d.sequence<latest-3)return;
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
    if(openingMs&&(d.sequence!==1||!hasLeaf())){announce(d);return;}
    const chosen=d.kind==='media'?firstCopies?.begin(d.infoHash,d.sequence,spreaders(),peers.size-1):undefined;
    if(chosen&&openingMs)openingOffer='waiting';
    if(chosen&&keepFor(chosen,d)){
      if(openingMs){
        // The one-second room tick alone can overshoot this short deadline.
        const atEpoch=epoch;
        openingTimer=setTimeout(()=>{
          if(epoch!==atEpoch||!fresh()||known.get(d.infoHash)!==d||firstCopies?.waitingFor(d.infoHash)!==chosen)return;
          finishOpeningOffer('fallback');
          firstCopies.drop(d.infoHash);
          tellTheRest(d);
        },openingMs);
      }
      return;
    }
    if(chosen)finishOpeningOffer('fallback');
    firstCopies?.drop(d.infoHash);announce(d);
  }
  /** First copies that have waited too long go to the next neighbour, and then to everyone. */
  function settleFirstCopies(){
    if(!firstCopies||!fresh())return;
    for(const step of firstCopies.due(spreaders(),peers.size-1)){
      const d=known.get(step.hash);
      if(d&&step.to&&keepFor(step.to,d))continue;
      finishOpeningOffer('fallback');
      if(step.to)firstCopies.drop(step.hash);
      if(d)tellTheRest(d);
    }
  }
  function noteKeptForMe(peer:string,m:Record<string,unknown>){
    if(o.privateKey||!copySettings.enabled||(openingMs&&m.sequence!==1)||!o.isHost(peer)||typeof m.infoHash!=='string'||!INFO_HASH.test(m.infoHash)||typeof m.epochId!=='string'||!EPOCH_ID.test(m.epochId)||
       !Number.isSafeInteger(m.sequence)||(m.sequence as number)<1)return;
    if(!canTakeFirstCopy()){reportReadiness();return;}
    keptForMe.set(m.infoHash,{sequence:m.sequence as number,epochId:m.epochId,until:Date.now()+copySettings.waitMs});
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
    media.set(d.sequence,d);approximateBytes+=d.lengthBytes;sampleBytes=d.lengthBytes;
    // The host's helper control can overtake asynchronous verification of the signed head.
    const notice=o.webSource?.fetch&&pendingWebReady.get(d.infoHash);
    if(notice){
      pendingWebReady.delete(d.infoHash);
      if(notice.sequence===d.sequence&&notice.until>clock()&&webGroupHost===notice.host&&eligibleWebLeaf())grantWeb(d,notice.host,true);
    }
    while(media.size>retention||approximateBytes>byteLimit){
      const seq=Math.min(...media.keys()),old=media.get(seq)!;
      media.delete(seq);known.delete(old.infoHash);if(o.webSource?.fetch){webAvailable.delete(old.infoHash);}directRepairs.delete(old.infoHash);ready.delete(seq);approximateBytes-=old.lengthBytes;swarm.dropBelow(seq+1,true);
    }
  }
  // A replacement sink inherits the same room policy before receiving its first fragment.
  function openPicture(){
    const player=o.openPicture();
    player.setWebSourceConfigured?.(!!o.webSource);
    return player;
  }
  function restartViewer(){
    const old=sink;sink=undefined;if(old)void old.close().catch(()=>{});
    draining=false;initAppended=false;pendingProbe=undefined;ready.clear();lastPlayableProgress=clock();changing++;
  }
  function reset(){
    clearTimeout(openingTimer);openingTimer=undefined;openingOffer=null;
    available.clear();initCreditSeen.clear();announcedReady=false;unofferedCursor=undefined;cursorUrgency=undefined;
    webDemand?.reset();webRequest=undefined;webSending=undefined;pendingWebReady.clear();seenWebSending.clear();webAvailable.clear();
    webGroup=false;webGroupHost=undefined;webRegistered=undefined;webHelloAt=-Infinity;lastPlanned=0;nextWebLookaheadAt=-Infinity;
    o.webSource?.upload?.reset();webInit=undefined;probedInit=undefined;webFirstMediaAt=undefined;
    webReady=false;webChecking?.abort();webChecking=undefined;webCheckAt=-Infinity;webCheckEvery=WEB_CHECK_MS;webWantedAt.clear();
    failedWebMedia=undefined;webMediaCheckEvery=WEB_MEDIA_CHECK_MS;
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
        if(item.web&&item.d.kind==='media')appendedWebMediaBytes+=item.bytes.length;
        ready.delete(slot);appended++;if(slot===0){initAppended=true;if(!next)next=1;}else next++;
        if(grew&&after.state==='ready'&&!after.pausedByUser&&network.state()==='cooldown'){
          resumePictureNetwork();updateViewer();
        }
      }
      player.setCaughtUp(initAppended&&next>(head?.objects.at(-1)?.sequence??0));
      if(webReady)requestHelper();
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
  function onlyHostOffers(sequence:number){
    const offered=have.holders(sequence,links());
    return offered.length===1&&o.isHost(offered[0])&&o.hasMember?.(offered[0])!==false&&
      o.onlyOriginalSupplier?.(offered[0])===true;
  }
  // A peer-only room uses the released opening decision throughout its lifetime.
  const openingCursor=o.webSource?.fetch?webOpeningCursor:peerOpeningCursor;
  function webOpeningCursor(sequence:number){
    if(!webReady&&canPromptSoleHost(sequence))return 'prompt' as const;
    return peerOpeningCursor(sequence);
  }
  function canPromptSoleHost(sequence:number){
    if(sequence<next||o.privateKey||everPresented||!sink||!fresh()||!initAppended||failedDecoder||replacement||
       network.state()!=='normal'||ready.has(sequence)||o.forward())return false;
    const latest=head?.objects.at(-1)?.sequence??0;
    if(sequence>latest)return false;
    const state=sink.snapshot();
    if(state.startupReason||state.playing||state.presentedPlayback||state.stalled||state.pausedByUser||state.away||
       state.breakSoundChosen||(state.breakMode&&state.breakMode!=='picture')||o.firstCopyVisible?.()===false)return false;
    const target=config.delayLadderSeconds[device.startRung-1]*config.ready.bufferFraction;
    const part=media.get(sequence);
    if(state.bufferTargetSeconds!==target||!part||known.get(part.infoHash)!==part)return false;
    const allowance=Math.min(0.05,target*0.01);
    if(state.state==='slow'){
      // After an observed helper failure, reserve the sole host for the first missing
      // fragment. Verified fragments still awaiting MSE append already have their bytes.
      if(webCheckAt===-Infinity||latest===sequence||state.bufferedSeconds+allowance<target)return false;
      for(let seq=next;seq<sequence;seq++)if(!ready.has(seq))return false;
      return onlyHostOffers(sequence);
    }
    // When the helper cannot yet supply the final piece needed for first play, the
    // signed prefix and native buffer can identify it even at the live edge.
    if(sequence!==next||state.state!=='filling')return false;
    const remaining=target-state.bufferedSeconds,span=state.openingSignedSpan;
    return remaining>0.05&&remaining<=target/2+0.05&&remaining<=part.durationMs/1000+2*allowance&&
      !!span&&span.sequence===sequence-1&&Math.abs(span.endMs-part.mediaStartMs)<=1&&
      (span.endMs-span.startMs)/1000<target&&(part.mediaStartMs+part.durationMs-span.startMs)/1000+allowance>=target&&
      onlyHostOffers(sequence);
  }
  /** During a nearly complete opening, one connected relay can fill an advertised gap promptly. */
  function peerOpeningCursor(sequence:number){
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
  /**
   * A viewer that needs a fragment can use the store as a fallback. Eligible leaves can also share a
   * completed upload even when playback has recovered. The swarm only asks about fragments it still needs.
   */
  function withWebSource(f:{id:string;sequence:number},peers:readonly string[]):readonly string[]{
    const web=o.webSource?.fetch;
    if(!web||o.privateKey||!fresh()||network.state()!=='normal')return peers;
    const d=known.get(f.id),wantedAt=webWantedAt.get(f.id);
    if(webGroup&&webRegistered&&d?.kind==='media'&&!peers.some(id=>!o.isHost(id))&&eligibleWebLeaf()){
      // Reserve the local host transfer only while the viewer has time to return to it.
      if(useShared(f.id))return [...peers,WEB_SOURCE_PEER];
      const commonPut=sharedPut(d);
      if((commonPut||webRequest?.d===d&&needsWebUpload()&&reservingLookahead())&&
         canWaitForSharedPut(d)&&!swarm.activeSupplier(d.infoHash,peers,commonPut))return [];
    }
    if(!webReady||!d||wantedAt===undefined||clock()-wantedAt<WEB_SOURCE_DEFAULTS.askAfterMs)return peers;
    // Past its lifetime the store has let it go.
    if(clock()-wantedAt>o.webSource!.lifetimeSeconds*1000)return peers;
    if(d.kind==='media'&&(webAvailable.get(d.infoHash)?.until??-Infinity)<=clock())return peers;
    if(!(peers.length===0||d.kind==='init'||waitingFor(f.sequence)||shortOfReserve()))return peers;
    return [...peers,WEB_SOURCE_PEER];
  }
  /**
   * The sharer only. A copy for the store is one more copy to send. With upload to spare it is always worth
   * sending. Short of upload, it is worth it only when two or more people in the room do not pass the stream on:
   * then one copy to the store stands in for several the sharer would send them one by one. For a single such
   * viewer it would only move their copy to the store and cost the others some picture, so the sharer keeps it.
   */
  function webSourceWorthwhile(){
    if(!pictureActive||!fresh()||!peers.size)return false;
    const receiveOnly=[...peers].filter(id=>!o.isHost(id)&&o.forwards?.(id)===false).length;
    if(receiveOnly>=2)return true;
    if(webFirstMediaAt===undefined||clock()-webFirstMediaAt<WEB_HOLD_MS)return false;
    return situation?.snapshot().level===0;
  }
  const webDemand=o.webSource?.upload?createWebDemandSource({
    upload:o.webSource.upload,lifetimeSeconds:o.webSource.lifetimeSeconds,fragmentMs,now:clock,epoch:()=>epoch,
    init:()=>init,receiveOnly:id=>o.forwards?.(id)===false,
    current:d=>fresh()&&known.get(d.infoHash)===d,worthwhile:webSourceWorthwhile,
    short:()=>{const picture=situation?.snapshot();return !!picture&&(picture.level>0||picture.upload.pressed);},
    opening:()=>webFirstMediaAt===undefined||clock()-webFirstMediaAt<WEB_HOLD_MS,
    member:id=>peers.has(id)&&o.hasMember?.(id)!==false&&compact(id),
    read:d=>engine.readCached?.(d),send:(id,h)=>engine.sendLiveHead?.(id,h)===true,
  }):undefined;
  function cancelWebRequest(){
    if(!webRequest)return;
    // A timed-out reservation cannot corroborate a paid upload while its direct host copy resumes.
    // Give peers one fragment interval to catch up before considering another shared lookahead.
    if(webRequest.ahead&&!reservingLookahead())nextWebLookaheadAt=clock()+fragmentMs;
    const {d,host}=webRequest;webRequest=undefined;
    if(fresh()&&peers.has(host))engine.sendLiveHead?.(host,{capability:WEB_CANCEL,epochId:epoch,sequence:d.sequence,infoHash:d.infoHash});
  }
  // Request one missing cursor fragment only after the viewer itself proved CDN access.
  // No swarm download slot is taken while the host decides or while its signed PUT is in flight.
  function requestHelper(){
    const player=sink?.snapshot(),now=clock();
    if(!webReady||!fresh()||!player||player.away||player.pausedByUser||player.breakSoundChosen||player.breakMode==='words'||network.state()!=='normal'){
      cancelWebRequest();return;
    }
    const host=links().find(o.isHost);if(!host)return;
    if(webGroup&&webRegistered){
      const needsUpload=needsWebUpload();
      if(webRequest?.ahead){
        const part=webRequest.d;
        if((sharedPut(part)||needsUpload)&&reservingLookahead()&&known.has(part.infoHash)&&
            !ready.has(part.sequence)&&canWaitForSharedPut(part,player))return;
        cancelWebRequest();
      }
      if(!needsUpload){cancelWebRequest();return;}
      // The newest signed lookahead is common to the leaves. They can share one PUT before four host transfers begin.
      const d=media.get(head!.objects.at(-1)?.sequence??0);
      if(now>=nextWebLookaheadAt&&d&&d.sequence>lastPlanned&&canWaitForSharedPut(d,player)&&
         !seenWebSending.has(d.sequence+' '+d.infoHash)&&!useShared(d.infoHash)&&!ready.has(d.sequence)&&!engine.has(d.infoHash)&&
         !fragmentSuppliers({id:d.infoHash,sequence:d.sequence}).some(id=>!o.isHost(id))&&
         !swarm.activeSupplier(d.infoHash,links())){
        cancelWebRequest();
        if(engine.sendLiveHead?.(host,{capability:WEB_WANT,epochId:epoch,sequence:d.sequence,infoHash:d.infoHash,ahead:true})){
          webRequest={d,host,at:now,ahead:true};lastPlanned=d.sequence;return;
        }
      }
    }
    const d=media.get(next);
    if(!d||ready.has(next)||((webGroup&&!player.stalled||!waitingFor(next))&&fragmentSuppliers({id:d.infoHash,sequence:next}).length>0)){
      if(!webRequest?.ahead)cancelWebRequest();
      return;
    }
    const wantedAt=webWantedAt.get(d.infoHash);
    if(wantedAt===undefined||now-wantedAt<WEB_SOURCE_DEFAULTS.askAfterMs||now-wantedAt>o.webSource!.lifetimeSeconds*1000)return;
    if((webAvailable.get(d.infoHash)?.until??-Infinity)>now)return;
    if(webRequest?.d===d&&now-webRequest.at<10_000)return;
    if(webRequest?.d!==d)cancelWebRequest();
    if(engine.sendLiveHead?.(host,{capability:WEB_WANT,epochId:epoch,sequence:d.sequence,infoHash:d.infoHash,ahead:false}))
      webRequest={d,host,at:now};
  }
  async function fetchFromWeb(d:ObjectDescriptor,signal:AbortSignal,flowing:()=>void):Promise<StreamTransfer>{
    const grant=webAvailable.get(d.infoHash);
    const current=()=>!signal.aborted&&fresh()&&known.get(d.infoHash)===d&&(d.kind==='init'||
      !!grant&&webAvailable.get(d.infoHash)===grant&&grant.until>clock()&&o.isHost(grant.host)&&peers.has(grant.host)&&
      o.hasMember?.(grant.host)!==false&&(!grant.shared||useShared(d.infoHash)));
    if(!current())throw Error('Stream fragment expired');
    let bytes:Uint8Array;
    try{bytes=probedInit?.d===d?probedInit.bytes:await o.webSource!.fetch!.get(d,signal,flowing);}
    catch(error){
      if(current()){
        if(d.kind==='media'&&grant)failedWebMedia={d,host:grant.host,until:grant.until};
        webMissing();
      }
      throw error;
    }
    if(!current())throw Error('Stream fragment expired');
    // Check both signed hashes and the room generation immediately before inserting into the relay cache.
    await engine.put({kind:d.kind,track:d.track,sequence:d.sequence,mediaStartMs:d.mediaStartMs,durationMs:d.durationMs,
      mime:d.mime,codecConfigId:d.codecConfigId,bytes},{infoHash:d.infoHash,sha256:d.sha256,current});
    if(!current())throw Error('Stream fragment expired');
    if(d.kind==='media')webMediaCheckEvery=WEB_MEDIA_CHECK_MS;
    webCheckEvery=WEB_CHECK_MS;
    return {bytes,remote:true,reused:false,remoteBytes:bytes.length,web:true};
  }
  function makeSwarm(){return createLiveSwarm<StreamTransfer>({settings:config.swarm,
    holders:o.webSource?.fetch
      ? f=>pendingProbe||probeOnly&&f.id!==probeOnly?[]:withWebSource(f,fragmentSuppliers(f))
      : f=>pendingProbe||probeOnly&&f.id!==probeOnly?[]:fragmentSuppliers(f),
    rank:o.webSource?.fetch?id=>id===WEB_SOURCE_PEER?2:o.isHost(id)?1:0:id=>o.isHost(id)?1:0,
    fallback:o.webSource?.fetch?id=>id===WEB_SOURCE_PEER:undefined,
    preferred:o.webSource?.fetch?(id,f,over)=>id===WEB_SOURCE_PEER&&(over===undefined||o.isHost(over))&&useShared(f.id)&&
      !have.holders(f.sequence,links()).some(peer=>!o.isHost(peer)):undefined,
    peerBackupMs:o.webSource?.fetch?(id,f)=>id===WEB_SOURCE_PEER&&webAvailable.get(f.id)?.shared===true&&
      (f.sequence===next||protectedRefill(f.sequence))?WEB_SOURCE_DEFAULTS.retryMs:undefined:undefined,
    parallel:()=>network.state()==='probing'?1:parallelRequests({deliveryBitsPerSecond:meter.bitsPerSecond(),fragmentBytes:sampleBytes,settings:config.swarm}),
    urgent:f=>f.sequence===0||waitingFor(f.sequence),
    cursor:f=>f.sequence===priorityCursor(),
    openingCursor:f=>openingCursor(f.sequence),
    refill:f=>protectedRefill(f.sequence),
    inOrder:shortOfReserve,
    // A lone holder may need one more fragment of lead. Keep this below
    // actual urgency, with ordinary spreading, hedging and upload limits.
    granted:o.webSource?.fetch?f=>isKeptForMe(f)||useShared(f.id):isKeptForMe,
    prefer:f=>preferBufferedCursor(f.sequence)||!!replacement&&f.sequence>=replacement.first&&f.sequence<=replacement.last,
    fetch:(peer,f,signal,flowing)=>{const d=known.get(f.id);if(!d||!fresh()||signal.aborted)return Promise.reject(Error('Stream fragment expired'));
      if(peer===WEB_SOURCE_PEER)return fetchFromWeb(d,signal,flowing);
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
      if(webRequest?.d===d)cancelWebRequest();
      if(o.webSource?.fetch){webAvailable.delete(f.id);}
      keptForMe.delete(f.id);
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
      const item={d,bytes,remote,reused,remoteBytes,beganMs,endedMs,arrivedAt:clock(),fromSource,web};
      if(network.state()==='probing'&&d.kind==='media'&&(!probeOnly||probeOnly===d.infoHash)){
        // Decide from the resulting in-order buffer before dropping the supplier.
        const fillingReplacement=probeOnly===d.infoHash&&replacement&&d.sequence>=replacement.first&&d.sequence<=replacement.last;
        if((d.sequence===next||fillingReplacement)&&sink&&!network.fast(transferBytes,endedMs-beganMs,pictureRate()))
          pendingProbe={item,before:sink.snapshot().bufferedSeconds,exact:d.sequence===next};
        else finishProbe(item);
      }
      if(d.kind==='init'){verifiedInit=item;probedInit=undefined;}
      if(d.sequence===0&&!initAppended||d.sequence>=next)ready.set(d.sequence,item);
      void drain();}
  });}
  let swarm=makeSwarm();
  // A viewer whose page is out of sight asks for no more picture: what it would have taken is left for the others.
  function request(d:ObjectDescriptor){if(d.kind==='init'?initAppended:d.sequence<next)return;
    if(sink?.snapshot().away)return;
    if(!ready.has(d.sequence)){if(o.webSource?.fetch&&!webWantedAt.has(d.infoHash)){webWantedAt.set(d.infoHash,clock());if(webWantedAt.size>512)webWantedAt.delete(webWantedAt.keys().next().value as string);}
      swarm.want({id:d.infoHash,sequence:d.sequence,bytes:d.lengthBytes});}}
  function updateViewer(){
    if(failedDecoder||network.state()==='cooldown')return;
    if(!sink){sink=openPicture();sink.setStreamAvailable(true);}
    if(sink.snapshot().away){pauseAway();return;}
    if(wasAway){resumeAway();return;}
    sink.setSuppliers(links().filter(id=>[...known.values()].some(d=>have.has(id,d.sequence))).length);
    sink.setCaughtUp(false);
    if(!next)next=[...media.keys()][0]??1;
    if(webReady)requestHelper();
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
    sink=openPicture();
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
      restartViewer();next=suffix[0][0];sink=openPicture();if(state?.breakMode==='sound'||state?.breakMode==='words')sink.restoreBreak?.(state.breakMode,!!state.breakSoundChosen);if(state?.pausedByUser)sink.pause?.();sink.setStreamAvailable(true);ready.set(0,initial);for(const [seq,item] of suffix)ready.set(seq,item);void drain();
    }else if(head&&fresh()){
      const sequences=[...media.keys()],newest=sequences.length?Math.max(...sequences):undefined;
      resetViewerWindow(newest===undefined?undefined:Math.max(Math.min(...sequences),newest-windowSize+1));updateViewer();
    }
  }
  function resetViewerWindow(start?:number){
    const state=sink?.snapshot();restartViewer();swarm.close();swarm=makeSwarm();next=start??[...media.keys()][0]??1;
    sink=openPicture();if(state?.breakMode==='sound'||state?.breakMode==='words')sink.restoreBreak?.(state.breakMode,!!state.breakSoundChosen);if(state?.pausedByUser)sink.pause?.();sink.setStreamAvailable(true);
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
    if(webSending){const d=known.get(webSending.hash);if(d)deferForSharedPut(d);}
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
      if(h?.capability===WEB_JOIN||h?.capability===WEB_GROUP){
        if(!o.webSource||!init||!fresh()||o.hasMember?.(id)===false||h.epochId!==epoch||h.sequence!==0||h.infoHash!==init.infoHash)return;
        if(h.capability===WEB_JOIN){
          if(typeof h.ready==='boolean'&&o.webSource?.upload?.lastUpload(init.sha256)!==undefined)webDemand?.join(id,h.ready);
        }else if(webReady&&webRegistered===id&&o.isHost(id)&&typeof h.enabled==='boolean'){
          if(h.enabled){if(!eligibleWebLeaf())return;webGroup=true;webGroupHost=id;requestHelper();}
          else leaveWebGroup();
          swarm.wake();
        }
        return;
      }
      if(h?.capability===WEB_WANT||h?.capability===WEB_SENDING||h?.capability===WEB_READY||h?.capability===WEB_CANCEL){
        if(!o.webSource)return;
        const hash=h.infoHash,seq=h.sequence;
        if(!fresh()||h.epochId!==epoch||typeof hash!=='string'||!INFO_HASH.test(hash)||
          typeof seq!=='number'||!Number.isSafeInteger(seq)||seq<1)return;
        const d=known.get(hash);
        if(d&&(seq!==d.sequence||d.kind!=='media'))return;
        if(!d&&seq>(head?.objects.at(-1)?.sequence??0)+windowSize)return;
        const fromGroup=webGroupHost===id&&webGroup&&webRegistered===id&&o.isHost(id)&&o.hasMember?.(id)!==false&&eligibleWebLeaf();
        if(h.capability===WEB_SENDING&&fromGroup){
          // Older hosts address their requester alone. The shared flag covers the rest of the admitted group.
          if(h.shared!==true&&!(d&&webRequest?.d===d&&webRequest.host===id&&webRequest.ahead&&reservingLookahead()))return;
          const key=seq+' '+hash;
          if(seenWebSending.has(key)||seq<next||d&&(ready.has(seq)||engine.has(hash))||useShared(hash))return;
          const now=clock(),remaining=h.remainingMs===undefined?webHoldMs:h.remainingMs;
          if(typeof remaining!=='number'||!Number.isFinite(remaining)||remaining<=0)return;
          const firstSeen=Math.min(webWantedAt.get(hash)??now,webRequest?.d.infoHash===hash?webRequest.at:now);
          seenWebSending.add(key);
          if(seenWebSending.size>64)seenWebSending.delete(seenWebSending.values().next().value!);
          webSending={host:id,hash,sequence:seq,until:Math.min(firstSeen+webHoldMs,now+Math.min(remaining,webHoldMs))};
          if(d)deferForSharedPut(d);
          swarm.wake();return;
        }
        if(h.shared===true&&h.capability===WEB_CANCEL&&fromGroup){
          if(webSending?.hash===hash&&webSending.sequence===seq){
            webSending=undefined;
            if(webRequest?.d.infoHash===hash)cancelWebRequest();
            swarm.wake();
          }
          return;
        }
        if(h.shared===true&&h.capability===WEB_READY&&fromGroup&&!d){
          const now=clock();
          for(const [key,notice] of pendingWebReady)if(notice.until<=now)pendingWebReady.delete(key);
          if(seq>=next&&!pendingWebReady.has(hash)){
            pendingWebReady.set(hash,{host:id,hash,sequence:seq,until:now+webHoldMs});
            if(pendingWebReady.size>4)pendingWebReady.delete(pendingWebReady.keys().next().value!);
          }
          return;
        }
        if(!d)return;
        if(h.capability===WEB_WANT){
          if(init&&o.webSource?.upload?.lastUpload(init.sha256)!==undefined)webDemand?.want(id,d,typeof h.ahead==='boolean'?h.ahead:undefined);
        }
        else if(h.capability===WEB_CANCEL)webDemand?.cancel(id,d.infoHash);
        else if(h.capability===WEB_READY&&webReady&&o.isHost(id)&&o.hasMember?.(id)!==false&&
          (h.shared===true?fromGroup:webRequest?.host===id&&webRequest.d===d))grantWeb(d,id,h.shared===true);
        return;
      }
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
    if(up)peers.add(id);else{peers.delete(id);webDemand?.forget(id);if(o.webSource?.fetch){revokeWebGrants(g=>g.host===id);if(id===webRegistered){webRegistered=undefined;webHelloAt=-Infinity;leaveWebGroup();}}resume.withdraw(id,Infinity);have.forget(id);pendingHave.delete(id);relay.forget(id);adverts.forget(id);urgentClaims.delete(id);available.delete(id);firstCopies?.forget(id);}
    if(situation)syncPictureAudience();
    settleFirstCopies();
    for(const peer of links())if(!previous.has(peer)||up&&peer===id){relay.restart(peer);relay.sendCurrent(peer);}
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
    relay.setWhole(full);head=h;relay.remember(h);if(ended){engine.endLiveServing?.();relay.stopSending();}relay.fanout();if(!ended){settleFirstCopies();spread(h.objects.at(-1)!);}
  }
  /** The sharer watches the same picture, at the same delay, in the same pinned player as everyone else. */
  function preview(d:ObjectDescriptor,bytes:Uint8Array){
    if(failedDecoder)return;
    if(!sink){sink=openPicture();sink.setStreamAvailable(true);}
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
    retain(d);published++;if(situation&&d.kind==='media'&&syncPictureAudience())situation.produced(d.sequence,d.durationMs);await sign(false,fence);
    // After the signed head has gone out: the peers come first, and the store's copy is for whoever falls short.
    const web=o.webSource?.upload;
    if(web&&current()&&publication===fence&&known.has(d.infoHash)){
      if(d.kind==='init')webInit={d,bytes:input.bytes};
      else{
        webFirstMediaAt??=clock();
        const permitted=()=>publication===fence&&webSourceWorthwhile();
        if(permitted()){
          // A late viewer needs the init even after the store's first copy has expired.
          if(webInit&&known.get(webInit.d.infoHash)===webInit.d){
            const last=web.lastUpload(webInit.d.sha256);
            if(last===undefined||clock()-last>=o.webSource!.lifetimeSeconds*1000/3)web.offer(webInit.d,webInit.bytes,true,permitted);
          }
        }
      }
    }
    if(config.sharerSeesPicture&&current()&&publication===fence&&known.has(d.infoHash))preview(d,input.bytes);
  }
  function stop(){pictureActive=false;webDemand?.reset();o.webSource?.upload?.reset();webInit=undefined;const fence=++publication;restartViewer();localInit=undefined;localLatest=undefined;wasAway=false;void sign(true,fence).catch(()=>{});}
  function slowEnoughToPause(){
    const s=sink?.snapshot(),when=config.slowPicture.pauseWhen;
    // An estimated slow rate can coexist with steadily growing playable video.
    // Let the active refill keep going before switching to sparse network probes.
    return !!s&&when!=='never'&&s.qualityAdvice==='lower-quality'&&
      (when==='slow'||s.stalled===true)&&clock()-lastPlayableProgress>=config.slowPicture.probeSeconds*1000;
  }
  function tick(){
    resume.purge();if(!current())return;
    // The store becomes a supplier with the passing of time, not with a message, so look again.
    if(o.webSource?.fetch){
      checkWebSource();
      if(webReady){updateWebParticipation();requestHelper();if(swarm.stats().wanted>0)swarm.wake();}
    }else webDemand?.pump();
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
      if(sink&&!sink.snapshot().pausedByUser&&!draining&&localInit&&oldest!==undefined&&next>0&&next<oldest){
        const state=sink.snapshot(),initial=localInit,remaining=[...ready.entries()].filter(([seq])=>seq>=oldest);
        restartViewer();next=oldest;for(const [seq,item] of remaining)ready.set(seq,item);
        sink=openPicture();if(state.breakMode==='sound'||state.breakMode==='words')sink.restoreBreak?.(state.breakMode,!!state.breakSoundChosen);if(state.pausedByUser)sink.pause?.();sink.setStreamAvailable(true);ready.set(0,initial);
      }
      void drain();
    }else{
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
  return {publish,stop,message,readyPeer,canServe,urgent,defer,tick,forwardingChanged,
    hasLivePicture:()=>fresh(),keepLiveRelayRequest,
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
      return {published,openingOffer,receivedFromHost,receivedFromViewers,receivedFromWeb,appendedWebMediaBytes,webSource:o.webSource?{upload:o.webSource.upload?.stats()??null,fetch:o.webSource.fetch?.stats()??null}:null,network:network.snapshot(),headSequence:head?.sequence??0,mediaSequence:head?.objects.at(-1)?.sequence??0,peers:peers.size,wanted:stats.wanted,delivered:appended,firstCopies:firstCopies?.snapshot()??null,controller:situation?{picture:{...situation.snapshot(),requestedTargetBitsPerSecond:situation.snapshot().videoBitsPerSecond,appliedTargetBitsPerSecond:pictureApplied}}:null,player:sink?.snapshot()??null,receiveProgress};
    },
    close(){closed=true;pictureActive=false;o.webSource?.upload?.close();stopUploadReports?.();stopUploadDemand?.();publication++;clearInterval(timer);reset();relay.close();swarm.close();peers.clear();pendingHave.clear();}
  };
}

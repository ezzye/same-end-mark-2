import {createPlayout} from './playout';
import {createOpeningReserve} from './opening-reserve';
import {createDelayLadder,createStepAdvisor,nextStep} from './delay-ladder';
import {createDeliveryMeter,streamButton} from './stream-readiness';
import {trace} from './pipeline-trace';
import type {DeviceClass,StreamingConfig} from './streaming-config';
import type {ObjectDescriptor,PictureRefillProgress,Playout} from './contracts';
import {createChoiceMemory,createStreamBreak,type BreakChoice,type BreakMode} from './stream-break';
type PictureWaitReason='gap'|'refilling'|null;
type TransferTiming={beganMs:number;endedMs:number;remote?:boolean;fromSource?:boolean};
type RefillReceipt={sequence:number;mediaStartMs:number;durationMs:number;beganMs:number;endedMs:number};
type OpeningSignedSpan={startMs:number;endMs:number;sequence:number};
const FAST_REFILL_MARGIN=1.25;
const SINGLE_FRAGMENT_RATE_MARGIN=2;
const DISTINCT_PIECE_INTERVAL_MS=75;
const APPEND_HEADROOM_MS=500;
export type StreamViewerSnapshot={available:boolean;bufferedSeconds:number;bufferTargetSeconds:number;delaySeconds:number;rung:number;suppliers:number;state:string;pausedByUser:boolean;playing:boolean;presentedFrames:number;presentedPlayback:boolean;hasPlaybackReserve:boolean;muted:boolean;networkPaused:boolean;qualityAdvice:'hold'|'lower-quality';stalled:boolean;failed:boolean;
 /** The contiguous signed window appended during opening, retained at its last value after first play. */
 openingSignedSpan?:OpeningSignedSpan;
 /** What the viewer is doing instead of watching, if anything, and whether the page is out of sight (stream-break.ts). */
 startupReason:'ordinary'|'reserve'|null;startupReserveStarts:number;startupPlayableSeconds:number|null;startupReserveWaitMs:number|null;singleFragmentRefillAttempts:number;breakMode:BreakMode;breakSoundChosen:boolean;away:boolean;stalls:number;surpriseStops:number;warning:boolean};
/** Feed only verified, ordered objects from one signed source epoch. Sound is muted by default. */
export function createStreamViewer(o:{element:HTMLVideoElement;config:StreamingConfig;device:DeviceClass;bitsPerSecond:number;onChange?:(state:StreamViewerSnapshot)=>void;onSoundChange?:(unmuted:boolean)=>void;initialPaused?:boolean;playoutFactory?:typeof createPlayout;now?:()=>number;
 /** Explicit controls selected by this guest for this room, shared across source replacements. */
 guestIntent?:{paused:boolean;muted:boolean};
 /** Whether the page is out of sight. Defaults to the document's own answer. */
 hidden?:()=>boolean;
 /** Where the viewer's usual choice is kept. */
 storage?:{read:()=>string|null;write:(value:string)=>void};
 /** Told when the viewer leaves the picture for sound or words, and when they come back. `chosen` is true for an explicit or remembered choice. */
 onBreakChange?:(mode:BreakMode,chosen:boolean)=>void;
 /** How many posts the room has, to say how many arrived during a break. */
 postCount?:()=>number}){
 const byId=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
 const panel=byId<HTMLElement>('room-live-player'),playButton=byId<HTMLButtonElement>('room-live-play'),pauseButton=byId<HTMLButtonElement>('room-live-pause'),soundButton=byId<HTMLButtonElement>('room-live-sound'),liveButton=byId<HTMLButtonElement>('room-live-go-live'),overlay=byId<HTMLElement>('room-live-overlay'),status=byId<HTMLElement>('room-live-status');
 // The break controls are optional: a page without them simply never offers the choice.
 const maybe=<T extends HTMLElement>(id:string)=>(document.getElementById(id)??null) as T|null;
 const warning=maybe<HTMLElement>('room-live-warning'),card=maybe<HTMLElement>('room-live-break'),cardTitle=maybe<HTMLElement>('room-live-break-title'),cardDetail=maybe<HTMLElement>('room-live-break-detail'),returnRow=maybe<HTMLElement>('room-live-return'),stayButton=maybe<HTMLButtonElement>('room-live-stay'),backButton=maybe<HTMLButtonElement>('room-live-back');
 const choiceButtons:Record<BreakChoice,HTMLButtonElement|null>={sound:maybe<HTMLButtonElement>('room-live-break-sound'),words:maybe<HTMLButtonElement>('room-live-break-words'),wait:maybe<HTMLButtonElement>('room-live-break-wait')};
 const ladder=createDelayLadder({config:o.config,device:o.device,bitsPerSecond:o.bitsPerSecond,now:o.now});
 const meter=createDeliveryMeter({now:o.now}),now=o.now??(()=>performance.now()),advise=createStepAdvisor({config:o.config,now});
 let available=false,suppliers=0,pausedByUser=o.guestIntent?.paused??!!o.initialPaused,closed=false,playing=false,blocked=false,buffering=false,climbed=false,caughtUp=false,soundActive=false,networkPaused=false,failure='',qualityAdvice:'hold'|'lower-quality'='hold',steadySince:number|undefined;
 let waitingForPicture:PictureWaitReason=null,refilling=false;
 const startupBuffer=o.config.delayLadderSeconds[o.config.devices[o.device].startRung-1]*o.config.ready.bufferFraction;
 const opening=createOpeningReserve(o.config.fragmentSeconds);
 const fragmentMs=o.config.fragmentSeconds*1000;
 let firstOpeningMedia:{at:number;sequence:number;position:number}|undefined;
 let openingSpan:OpeningSignedSpan|undefined,webSourceConfigured=false,webSourceReady=false;
 let sourceCrossings=0,lastOpeningReceipt=-Infinity,openingAvailableAt:number|undefined;
 let openingWait:{at:number;until:number}|undefined;
 let openingTimer:ReturnType<typeof setTimeout>|undefined,startupReserveWaitMs:number|null=null;
 let pendingOpeningAppends=0;
 type StartReason='ordinary'|'reserve';
 let startupReason:StartReason|null=null, startupPlayableSeconds:number|null=null;
 let requestedStart:{reason:StartReason;seconds:number}|null=null;
 let presentedFrames=0,lastPresented=-Infinity,presentedPlayback=false;
 const memory=createChoiceMemory({read:()=>o.storage?.read()??null,write:value=>o.storage?.write(value),after:o.config.break.rememberAfter});
 const brk=createStreamBreak({config:o.config,now,offers:!!card&&!!backButton,remembered:memory.remembered,remember:memory.remember});
 const activePlayback=()=>{
  const view=brk.view();
  return available&&!closed&&!failure&&!pausedByUser&&!networkPaused&&!buffering&&
   !o.element.paused&&!o.element.ended&&!o.element.seeking&&!view.holdPicture&&!view.away;
 };
 const pageHidden=o.hidden??(()=>typeof document.visibilityState==='string'&&document.visibilityState==='hidden');
 let breakMode:BreakMode='picture',postsAtBreak=0,arrived='',arrivedUntil=0;
 o.element.muted=o.guestIntent?.muted??true;
 // What the picture really costs, from the fragments that have arrived. The rendition's figure is a ceiling the
 // encoder often stays under, and a viewer keeping up with the real picture is not a slow one.
 const sizes:number[]=[];
 const streamBits=()=>sizes.length<3?o.bitsPerSecond:sizes.reduce((a,b)=>a+b,0)*8/(sizes.length*o.config.fragmentSeconds);
 let stalledAt:number|undefined;
 let lastReducedRefill=-Infinity,singleFragmentRefillAttempts=0;
 let refillReceipts:RefillReceipt[]=[];
 function clearFastRefill(){stalledAt=undefined;refillReceipts=[];}
 function canFastRefill(){
  const view=brk.view();
  return buffering&&stalledAt!==undefined&&!pausedByUser&&!networkPaused&&!refilling&&!pageHidden()&&!view.away&&!view.holdPicture;
 }
 function recordRefill(d:ObjectDescriptor,transfer?:TransferTiming){
  if(stalledAt===undefined)return;
  if(!transfer?.remote||!Number.isFinite(transfer.beganMs)||!Number.isFinite(transfer.endedMs)||
     transfer.endedMs<=stalledAt||transfer.endedMs<=transfer.beganMs||transfer.endedMs>now()){
   refillReceipts=[];return;
  }
  const previous=refillReceipts.at(-1);
  if(!previous||d.sequence!==previous.sequence+1||Math.abs(d.mediaStartMs-previous.mediaStartMs-previous.durationMs)>100)refillReceipts=[];
  refillReceipts.push({sequence:d.sequence,mediaStartMs:d.mediaStartMs,durationMs:d.durationMs,beganMs:transfer.beganMs,endedMs:transfer.endedMs});
  if(refillReceipts.length>2)refillReceipts.shift();
 }
 function arrivingFast(){
  const [first,second]=refillReceipts;
  if(!first||!second||stalledAt===undefined||!canFastRefill())return false;
  const receivedAt=Math.max(first.endedMs,second.endedMs);
  if(now()-receivedAt>o.config.fragmentSeconds*1000)return false;
  const programmeMs=first.durationMs+second.durationMs;
  if(first.beganMs<stalledAt){
   // A request kept through the cut says nothing about the restored rate.
   // Require a complete, fast successor requested after the carried fragment finished.
   // A quick repeat stall must accumulate the ordinary refill reserve.
   const successorMs=second.endedMs-first.endedMs;
   return stalledAt-lastReducedRefill>=startupBuffer*1000&&second.beganMs>=first.endedMs&&
    successorMs*FAST_REFILL_MARGIN<=second.durationMs
    ?'carry-over' as const:false;
  }
  if(second.beganMs<stalledAt)return false;
  // Measure two adjacent, freshly received fragments in wall time, including
  // the gaps between their transfers and any time spent waiting for a supplier.
  const wireMs=receivedAt-Math.min(first.beganMs,second.beganMs);
  return wireMs*FAST_REFILL_MARGIN<=programmeMs?'fresh' as const:false;
 }
 let playout:Playout;
 const buffered=()=>Math.max(0,Number(playout?.stats().bufferedSeconds)||0);
 function observeRefillProgress(d:ObjectDescriptor,progress:PictureRefillProgress){
  const [first,second]=refillReceipts;
  if(!first||second||stalledAt===undefined||!canFastRefill()||stalledAt-lastReducedRefill<startupBuffer*1000||
     d.sequence!==first.sequence+1||Math.abs(d.mediaStartMs-first.mediaStartMs-first.durationMs)>100)return;
  const {requestedAt,firstPieceAt,observedAt,bytes}=progress;
  const at=now();
  if(requestedAt<first.endedMs||firstPieceAt<requestedAt||observedAt-firstPieceAt<DISTINCT_PIECE_INTERVAL_MS||
     observedAt>at||at-observedAt>DISTINCT_PIECE_INTERVAL_MS||bytes<d.lengthBytes/2||bytes>=d.lengthBytes)return;
  // Time from request includes queueing and protocol setup. The verified pieces must
  // predict a quick whole copy and leave time for final verification and MSE append.
  const elapsed=observedAt-requestedAt, estimated=elapsed*d.lengthBytes/bytes;
  const seconds=buffered();
  if(seconds+0.05>=o.config.fragmentSeconds&&estimated*SINGLE_FRAGMENT_RATE_MARGIN<=d.durationMs&&
     (estimated-elapsed)*SINGLE_FRAGMENT_RATE_MARGIN+APPEND_HEADROOM_MS<seconds*1000)
   void maybePlay('successor');
 }
 const bufferTarget=(allowFastRefill=true)=>{
  const target=ladder.delaySeconds()*o.config.ready.bufferFraction;
  // A stall can move the target further behind live. Refill enough to resume
  // without waiting to accumulate that entire delay at the stopped playhead.
  if(buffering)return Math.min(target,(allowFastRefill&&arrivingFast()?2:3)*o.config.fragmentSeconds);
  // The room already selected a verified replacement for a missing segment.
  // Rejoin at the smallest configured delay rather than filling the whole startup buffer again.
  return refilling?o.config.delayLadderSeconds[0]*o.config.ready.bufferFraction:target;
 };
 function secondsForTarget(seconds:number,target:number){
  // Audio and video sample boundaries rarely produce the exact nominal
  // fragment duration in MSE, even when every expected fragment is present.
  const timingAllowance=Math.min(0.05,target*0.01);
  const usual=seconds+timingAllowance;
  if(usual>=target||!webSourceReady||!openingSpan||!observingOpening()||waitingForPicture||
     (openingSpan.endMs-openingSpan.startMs)/1000+timingAllowance<target)return usual;
  // A muxed opening can begin at the later track's first sample. The player has already moved to that
  // sample. Account for its measured offset only at the original playhead of one continuous native range.
  const ranges=o.element.buffered,position=o.element.currentTime;
  if(ranges.length!==1)return usual;
  const start=ranges.start(0),offset=start-openingSpan.startMs/1000;
  if(offset<=0||offset>timingAllowance||position<start||position-start>0.001||
     Math.abs(ranges.end(0)-position-seconds)>0.001)return usual;
  return usual+offset>=target?target:usual;
 }
 const ordinaryReady=(seconds:number,allowFastRefill=true)=>{
  const target=bufferTarget(allowFastRefill);
  return streamButton({config:o.config,hasStream:available,bufferedSeconds:secondsForTarget(seconds,target),
   delaySeconds:target/o.config.ready.bufferFraction,deliveryBitsPerSecond:meter.bitsPerSecond(),
   streamBitsPerSecond:streamBits(),caughtUp,recovering:buffering||refilling});
 };
 function inOpening(){
  return !startupReason&&available&&!closed&&!failure&&!pausedByUser&&!networkPaused&&!blocked&&!refilling&&!buffering&&
   o.element.paused&&!o.element.ended&&!pageHidden()&&brk.view().mode==='picture'&&!brk.view().away;
 }
 const observingOpening=()=>inOpening()&&!o.element.seeking;
 function observeOpening(){
  if(startupReason)return;
  if(observingOpening())opening.observe(now(),o.element.currentTime,buffered());
  else opening.reset();
 }
 function reserveAllowsStart(seconds:number){
  return observingOpening()&&opening.eligible(now(),seconds,Math.max(startupBuffer,bufferTarget()));
 }
 function recordOpeningReceipt(d:ObjectDescriptor,transfer?:TransferTiming){
  // The first successful native append may position the paused element at the
  // exact start of its MSE range. That seek does not discard the verified receipt.
  if(!inOpening())return;
  const at=now();
  firstOpeningMedia??={at,sequence:d.sequence,position:o.element.currentTime};
  if(webSourceConfigured){
   if(d.sequence===1)openingSpan={startMs:d.mediaStartMs,endMs:d.mediaStartMs+d.durationMs,sequence:1};
   else if(openingSpan&&d.sequence===openingSpan.sequence+1&&Math.abs(d.mediaStartMs-openingSpan.endMs)<=1){
    // Descriptor start and duration are rounded independently to the nearest millisecond.
    openingSpan.endMs=d.mediaStartMs+d.durationMs;openingSpan.sequence=d.sequence;
   }else openingSpan=undefined;
  }
  if(!transfer?.remote||!Number.isFinite(transfer.beganMs)||!Number.isFinite(transfer.endedMs)||
     transfer.endedMs<transfer.beganMs||transfer.endedMs>at)return;
  lastOpeningReceipt=at;
  const transferMs=transfer.endedMs-transfer.beganMs;
  if(transfer.fromSource&&transferMs>=0.65*d.durationMs)sourceCrossings++;
  trace('opening-reserve-receipt',{seq:d.sequence,durationMs:d.durationMs,transferMs,fromSource:!!transfer.fromSource,
   seeking:o.element.seeking,sourceCrossings});
 }
 const openingReserveTarget=startupBuffer+o.config.fragmentSeconds;
 // The peer-only player allows a fixed 50 ms at these two reserve boundaries.
 const meetsOpeningReserve=(seconds:number,target:number)=>webSourceReady
  ? secondsForTarget(seconds,target)>=target : seconds+0.05>=target;
 const hasExtraReserve=(seconds:number)=>meetsOpeningReserve(seconds,openingReserveTarget);
 function waitingForOpeningReserve(seconds=buffered()){
  return observingOpening()&&openingWait!==undefined&&now()<openingWait.until&&!hasExtraReserve(seconds);
 }
 function tryOpeningReserve(seconds:number){
  if(!observingOpening()||hasExtraReserve(seconds))return false;
  if(openingWait)return waitingForOpeningReserve(seconds);
  const at=now(),elapsed=at-(firstOpeningMedia?.at??at);
  // Only an opening at the original start, filling close to programme pace, can spend
  // one fragment interval on extra reserve. Catch-up bursts and late/slow starts use the normal target.
  const receiptAgeMs=at-lastOpeningReceipt;
  const until=Math.min(at+fragmentMs,(openingAvailableAt??at)+startupBuffer*1000+2*fragmentMs);
  const outcome=openingAvailableAt===undefined||firstOpeningMedia?.sequence!==1?'source-start':
   Math.abs(o.element.currentTime-firstOpeningMedia.position)>0.05?'position-changed':
   sourceCrossings<2?'source-samples':receiptAgeMs>fragmentMs?'stale-receipt':
   elapsed<startupBuffer*1000-2*fragmentMs||elapsed>startupBuffer*1000+fragmentMs?'fill-pace':
   until<=at?'startup-budget':'hold';
  trace('opening-reserve-decision',{outcome,seq:firstOpeningMedia?.sequence,buffer:seconds,sourceCrossings,
   receiptAgeMs:Number.isFinite(receiptAgeMs)?receiptAgeMs:undefined,fillElapsedMs:elapsed,budgetRemainingMs:until-at});
  if(outcome!=='hold')return false;
  openingWait={at,until};
  openingTimer=setTimeout(()=>{openingTimer=undefined;void maybePlay();},until-at);
  render();
  return true;
 }
 function ready(seconds=buffered()){
  const normal=ordinaryReady(seconds);
  if(waitingForOpeningReserve(seconds))return {...normal,state:'filling' as const,fill:Math.min(1,seconds/openingReserveTarget),label:'Buffering picture.'};
  return normal.state==='slow'&&reserveAllowsStart(seconds)?{...normal,state:'ready' as const,label:'Play stream'}:normal;
 }
 function laterReadyRange(){
  const ranges=o.element.buffered;
  for(let index=ranges.length-1;index>=0;index--){
   const start=ranges.start(index);
   if(start<=o.element.currentTime)break;
   const target=start+0.001;
   if(ordinaryReady(ranges.end(index)-target,false).state==='ready')return target;
  }
  return undefined;
 }
 const snapshot=():StreamViewerSnapshot=>{
  const seconds=buffered(),view=brk.view();
  return {available,bufferedSeconds:seconds,bufferTargetSeconds:bufferTarget(),delaySeconds:ladder.delaySeconds(),rung:ladder.rung(),suppliers,state:ready(seconds).state,
   ...(openingSpan&&{openingSignedSpan:{...openingSpan}}),
   startupReason,startupPlayableSeconds,startupReserveWaitMs,startupReserveStarts:startupReason==='reserve'?1:0,singleFragmentRefillAttempts,pausedByUser,playing:available&&!o.element.paused&&!buffering,presentedFrames,presentedPlayback,hasPlaybackReserve:activePlayback()&&seconds>=startupBuffer&&now()-lastPresented<=o.config.fragmentSeconds*1000,
   muted:o.element.muted,networkPaused,qualityAdvice,stalled:buffering,failed:!!failure,
   breakMode:view.mode,breakSoundChosen:view.soundChosen,away:view.away,stalls:brk.counts().stalls,surpriseStops:brk.counts().surprises,warning:!!view.warning};
 };
 function syncSound(){const next=!closed&&!failure&&!buffering&&!networkPaused&&!pausedByUser&&!brk.view().holdPicture&&!o.element.paused&&!o.element.muted;if(next!==soundActive){soundActive=next;o.onSoundChange?.(next)}}
 const toLive=()=>{clearFastRefill();ladder.goLive();const ranges=o.element.buffered;if(ranges.length){const i=ranges.length-1;const target=Math.max(ranges.start(i),ranges.end(i)-ladder.delaySeconds());if(target>o.element.currentTime)o.element.currentTime=target;}buffering=false;climbed=false;};
 /** Coming back from sound or words: the room has moved on, so rejoin it where it is now. */
 function returned(chosen:boolean){
  clearFastRefill();
  const posts=o.postCount?Math.max(0,o.postCount()-postsAtBreak):0;
  arrived=posts?`${posts} new ${posts===1?'post':'posts'} while you were away from the picture.`:'';arrivedUntil=now()+15_000;
  // They were told the picture was ready on the terms of a restart, so it restarts on those terms.
  const later=laterReadyRange();
  if(later!==undefined)o.element.currentTime=later;else toLive();
  buffering=true;breakMode='picture';o.onBreakChange?.('picture',chosen);
 }
 /** Feed the break rules what is happening now, and act on what they decide. Never calls render: callers do. */
 function clearBreak(){
  brk.back();
  if(breakMode==='sound'||breakMode==='words')o.onBreakChange?.('picture',false);
  breakMode='picture';
 }
 function step(){
  if(closed||!available)return;
  if(failure){clearBreak();return;}
  const speed=meter.bitsPerSecond(),inflow=Math.min(4,Math.max(0.1,speed?speed/streamBits():1));
  const result=brk.update({playing:!pausedByUser&&!o.element.paused&&!buffering,stalled:!pausedByUser&&(buffering||networkPaused),
   bufferedSeconds:buffered(),waitSeconds:Math.max(0,bufferTarget()-buffered())/inflow,ready:!networkPaused&&(ready().state==='ready'||laterReadyRange()!==undefined),hidden:pageHidden()});
  const view=brk.view();
  if(view.away){
   clearFastRefill();
   steadySince=undefined;
   if(!o.element.paused)playout.pause();
  }
  if(result==='returned'&&!view.holdPicture&&!pausedByUser){returned(false);return;}
  if(view.mode===breakMode)return;
  const before=breakMode;
  breakMode=view.mode;
  if(view.mode==='sound'||view.mode==='words'){
   clearFastRefill();
   if(before!=='sound'&&before!=='words')postsAtBreak=o.postCount?.()??0;
   steadySince=undefined;
   if(!o.element.paused)playout.pause();
   o.onBreakChange?.(view.mode,view.soundChosen);
  }
 }
 function choose(choice:BreakChoice){
  brk.choose(choice);
  const view=brk.view();
  if(view.mode===breakMode){render();return;}
  breakMode=view.mode;
  if(view.holdPicture){clearFastRefill();postsAtBreak=o.postCount?.()??0;steadySince=undefined;if(!o.element.paused)playout.pause();}
  o.onBreakChange?.(view.mode,true);render();void maybePlay();
 }
 function render(){
  if(closed)return;
  observeOpening();
  if(!activePlayback())lastPresented=-Infinity;
  const state=ready(),seconds=Math.floor(buffered());panel.hidden=!available;
  const view=brk.view(),aside=!failure&&!pausedByUser&&(view.holdPicture||!!view.card);
  const advancing=!o.element.paused&&!buffering;const focusPlay=advancing&&document.activeElement===playButton,focusPause=pausedByUser&&document.activeElement===pauseButton;playButton.hidden=advancing||aside;pauseButton.hidden=pausedByUser||aside;liveButton.hidden=soundButton.hidden=aside;if(focusPlay)pauseButton.focus();if(focusPause)playButton.focus();
  playButton.dataset.state=state.state;playButton.style.setProperty('--buffer-fill',`${Math.round(state.fill*100)}%`);playButton.textContent=blocked?'Play picture':state.state==='ready'?'Play picture':state.label;
  soundButton.textContent=o.element.muted?'Turn picture sound on':'Mute picture sound';soundButton.setAttribute('aria-pressed',String(!o.element.muted));
  overlay.hidden=!available||aside||(!failure&&(pausedByUser||(!networkPaused&&!buffering&&!blocked&&(!o.element.paused||state.state==='ready'))));
  if(warning){warning.hidden=!available||!!failure||pausedByUser||!view.warning;warning.textContent=view.warning??'';}
  if(card){const focused=card.contains?.(document.activeElement);card.hidden=!available||!!failure||pausedByUser||!view.card;if(view.card){if(cardTitle)cardTitle.textContent=view.card.title;if(cardDetail)cardDetail.textContent=view.card.detail;}else if(focused)status.focus?.();}
  if(returnRow){returnRow.hidden=!available||!!failure||pausedByUser||!view.offerReturn;if(stayButton)stayButton.textContent=view.mode==='words'?'Stay on words':'Stay on sound';}
  let waitMessage='';
  if(!view.away&&refilling){
   if(state.state!=='ready')waitMessage='Refilling the picture buffer from a newer part of the stream. Retrying automatically.';
   else if(!view.holdPicture)waitMessage='The picture buffer is ready. Resuming automatically.';
  }else if(!advancing&&!view.away&&state.state!=='ready'&&waitingForPicture==='gap'){
   waitMessage='The next part of the live picture hasn’t arrived. Retrying automatically.';
  }
  const slowDelivery=!advancing&&qualityAdvice==='lower-quality';
  const message=failure|| (networkPaused?'Picture paused to keep sound steady. Retrying automatically.':blocked?'Press Play picture to allow playback.':waitMessage|| (slowDelivery?'Picture is arriving slowly. You can keep reading and listening while it buffers.':climbed?'Playing a little further behind for a steadier picture.':state.state==='slow'?state.label:'Buffering picture.'));
  const shownTarget=waitingForOpeningReserve()?openingReserveTarget:bufferTarget();
  overlay.textContent=`${message} ${seconds} of ${Math.ceil(shownTarget)} seconds · D${ladder.rung()} · ${suppliers} ${suppliers===1?'peer':'peers'}`;
  const breakStatus=aside&&view.card?`${view.card.title}. ${view.card.detail}`:view.line&&(aside||view.mode==='waiting')?view.line:undefined;
  let notice=overlay.hidden?(o.element.paused?'Picture ready.':'Playing picture.'):overlay.textContent;
  if(arrived&&now()<arrivedUntil)notice=arrived;
  if(networkPaused||blocked||waitMessage||slowDelivery)notice=message;
  if(breakStatus)notice=!networkPaused&&waitMessage?`${breakStatus} ${waitMessage}`:breakStatus;
  if(pausedByUser)notice='Picture paused on this device.';
  if(failure)notice=failure;
  if(status.textContent!==notice)status.textContent=notice;
  syncSound();o.onChange?.(snapshot());
 }
 async function maybePlay(trigger?:'successor'|'manual'){
  if(closed||failure||!available||pausedByUser||networkPaused||blocked||playing||!o.element.paused||o.element.seeking||brk.view().holdPicture)return;
  // MSE reports its larger range through onStats before append() resolves.
  // Choose the initial reserve after adding that same append's receipt.
  if(trigger===undefined&&pendingOpeningAppends>0&&!openingWait&&inOpening())return;
  observeOpening();
  const withSuccessorProgress=trigger==='successor';
  const fastRefill=buffering&&arrivingFast();
  const seconds=buffered();
  const openingAlreadyReady=observingOpening()&&!!openingWait&&meetsOpeningReserve(seconds,startupBuffer);
  const state=withSuccessorProgress||openingAlreadyReady?'ready':ordinaryReady(seconds,!!fastRefill).state;
  if(state==='filling'){
   // Later contiguous media can be ready across a gap in the current range.
   const target=laterReadyRange();if(target!==undefined)o.element.currentTime=target;
   return;
  }
  const reason:StartReason=state==='ready'?'ordinary':'reserve';
  if(reason==='reserve'&&(state!=='slow'||!reserveAllowsStart(seconds)))return;
  if(reason==='ordinary'&&trigger===undefined&&tryOpeningReserve(seconds))return;
  if(openingWait&&!startupReason){
   startupReserveWaitMs??=Math.max(0,Math.min(now(),openingWait.until)-openingWait.at);
   clearTimeout(openingTimer);openingTimer=undefined;
  }
  if(!startupReason)requestedStart={reason,seconds};
  if(withSuccessorProgress)singleFragmentRefillAttempts++;
  if(withSuccessorProgress||fastRefill==='carry-over'&&ordinaryReady(seconds,false).state!=='ready')lastReducedRefill=now();
  playing=true;try{await playout.play();buffering=false;climbed=false}catch{blocked=true;requestedStart=null}finally{playing=false;render()}
 }
 playout=(o.playoutFactory??createPlayout)({element:o.element,maxForwardSeconds:o.config.delayLadderSeconds[ladder.topRung()-1]+o.config.fragmentSeconds*2,onState:(state)=>{
  if(closed)return;
  if(state==='buffering'&&!buffering&&!pausedByUser){
   clearFastRefill();
   if(presentedPlayback&&!networkPaused&&!refilling&&!pageHidden()&&!brk.view().holdPicture)stalledAt=now();
   buffering=true;steadySince=undefined;const speed=caughtUp?streamBits():meter.bitsPerSecond();const step=nextStep({state:'stalled',deliveryBitsPerSecond:speed,streamBitsPerSecond:streamBits(),rung:ladder.rung(),topRung:ladder.topRung()});climbed=(step==='raise-delay'||step==='lower-quality'&&o.config.climb.whenSlow)&&ladder.stall();playout.pause();
  }
  if(state==='playing'){
   clearFastRefill();
   if(!startupReason){
    startupReason=requestedStart?.reason??'ordinary';
    startupPlayableSeconds=requestedStart?.seconds??buffered();
   }
   requestedStart=null;opening.reset();
   if(refilling)waitingForPicture=null;
   buffering=false;climbed=false;refilling=false;steadySince=now();
  }
  if(state==='paused')steadySince=undefined;
  if(state==='play-blocked')blocked=true;
  if(state==='error'){clearBreak();failure='Picture unavailable on this device. Sound and posts can continue.';buffering=false;o.element.muted=true;playout.pause();}
  step();render();
 },onStats:stats=>{
  const frames=Number(stats.presentedFrames);
  if(frames>presentedFrames){presentedFrames=frames;if(activePlayback()){lastPresented=now();presentedPlayback=true;}}
  step();render();void maybePlay();
 }});
 playButton.onclick=()=>{if(o.guestIntent)o.guestIntent.paused=false;pausedByUser=false;blocked=false;render();void maybePlay('manual')};
 pauseButton.onclick=()=>{if(o.guestIntent)o.guestIntent.paused=true;pausedByUser=true;buffering=false;clearFastRefill();clearBreak();playout.pause();render()};
 soundButton.onclick=()=>{o.element.muted=!o.element.muted;if(o.guestIntent)o.guestIntent.muted=o.element.muted;render()};
 liveButton.onclick=()=>{toLive();render();void maybePlay('manual')};
 for(const choice of ['sound','words','wait'] as const){const button=choiceButtons[choice];if(button)button.onclick=()=>choose(choice);}
 if(backButton)backButton.onclick=()=>{brk.back();returned(true);render();void maybePlay()};
 if(stayButton)stayButton.onclick=()=>{brk.stay();render()};
 const seen=()=>{step();render();void maybePlay()};
 document.addEventListener?.('visibilitychange',seen);
 function tick(){
  step();
  if(closed||!available||failure||pausedByUser)return;
  const active=!o.element.paused&&!buffering;
  const speed=caughtUp?streamBits():meter.bitsPerSecond();
  qualityAdvice=advise({state:active?'playing':buffering?'stalled':'filling',deliveryBitsPerSecond:speed,streamBitsPerSecond:streamBits(),rung:ladder.rung(),topRung:ladder.topRung()})==='lower-quality'?'lower-quality':'hold';
  if(active&&steadySince!==undefined&&now()-steadySince>=o.config.descendAfterStableSeconds*1000&&ladder.canDescend()&&ladder.descend()){
   const ranges=o.element.buffered;if(ranges.length){const i=ranges.length-1,target=Math.max(ranges.start(i),ranges.end(i)-ladder.delaySeconds());if(target>o.element.currentTime)o.element.currentTime=target;}steadySince=now();
  }
  render();void maybePlay();
 }
 const timer=setInterval(tick,1000);
 render();
 return {
  tick,
  observeRefillProgress,
  async append(descriptor:ObjectDescriptor,bytes:Uint8Array,transfer?:TransferTiming){
   if(closed)throw Error('Stream viewer closed');
   if(descriptor?.kind==='init'){
    opening.reset();clearFastRefill();clearTimeout(openingTimer);openingTimer=undefined;
    firstOpeningMedia=undefined;openingSpan=undefined;sourceCrossings=0;lastOpeningReceipt=-Infinity;openingWait=undefined;
   }
   const openingAppend=descriptor?.kind==='media'&&!startupReason;
   if(openingAppend)pendingOpeningAppends++;
   try{await playout.append(descriptor,bytes);}finally{if(openingAppend)pendingOpeningAppends--;}
   if(descriptor?.kind==='media'){sizes.push(bytes.length);if(sizes.length>15)sizes.shift();recordRefill(descriptor,transfer);recordOpeningReceipt(descriptor,transfer);}
   if(transfer)meter.add(transfer.beganMs,transfer.endedMs,bytes.length);
   render();void maybePlay();
  },
  setWebSourceConfigured(configured:boolean,ready:boolean){
   // Keep recording the contiguous prefix during discovery so recovery can
   // use it. Until a read succeeds the normal peer reserve applies.
   const wasReady=webSourceReady;
   webSourceConfigured=configured;webSourceReady=configured&&ready;
   if(!configured)openingSpan=undefined;
   if(!wasReady&&webSourceReady&&available&&!startupReason&&openingSpan)void maybePlay();
  },
  setStreamAvailable(value:boolean){if(value&&!available)openingAvailableAt=now();available=value;render();void maybePlay()},
  setNetworkPaused(value:boolean){if(networkPaused===value)return;networkPaused=value;if(value){clearFastRefill();steadySince=undefined;playout.pause()}render();if(!value)void maybePlay()},
  setSuppliers(value:number){suppliers=Math.max(0,Math.floor(value));render()},
  setCaughtUp(value:boolean){caughtUp=value;render();void maybePlay()},
  setWaitingForPicture(reason:PictureWaitReason){
   if(waitingForPicture===reason)return;
   waitingForPicture=reason;
   if(reason==='refilling'){clearFastRefill();refilling=true;}
   render();void maybePlay();
  },
  snapshot,
  mute(){o.element.muted=true;if(o.guestIntent)o.guestIntent.muted=true;render()},
  fail(detail?:string){clearBreak();failure=detail||'Picture unavailable on this device. Sound and posts can continue.';buffering=false;o.element.muted=true;playout.pause();render()},
  play(){pausedByUser=false;blocked=false;render();return maybePlay('manual')},
  pause(){pausedByUser=true;clearFastRefill();clearBreak();playout.pause();render()},
  goLive(){liveButton.click()},
  restoreBreak(mode:'sound'|'words',chosen:boolean){
   clearFastRefill();brk.restore(mode,chosen);breakMode=mode;buffering=true;
   postsAtBreak=o.postCount?.()??0;o.onBreakChange?.(mode,brk.view().soundChosen);render();
  },
  /** Take one of the choices offered when the picture runs short, as the buttons do. */
  choose,
  async close(){if(closed)return;available=false;o.onChange?.(snapshot());closed=true;clearBreak();clearInterval(timer);clearTimeout(openingTimer);panel.hidden=true;playButton.onclick=pauseButton.onclick=soundButton.onclick=liveButton.onclick=null;for(const button of [...Object.values(choiceButtons),backButton,stayButton])if(button)button.onclick=null;document.removeEventListener?.('visibilitychange',seen);syncSound();o.element.muted=true;await playout.close()},
 };
}

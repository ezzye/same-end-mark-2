import {createMediaPositionLifecycle} from './media-position-lifecycle';
import {BlobSource, EncodedPacketSink, Input, MP4} from 'mediabunny';
import type {ClipCard} from './clip-contract';
import type {ClipDownloadOptions,ClipProgress} from './clip-room';
import type {ObjectDescriptor} from './contracts';
import {createClipProgressiveSource} from './clip-progressive-source';
import type {AdaptiveDeliveryPolicy,VideoContinuation} from './adaptive-delivery';
import {markAudioSafetyHold,markClipReconnect,markAutomaticClipTimeout,markManualClipStall} from './audio-safety-cancellation';

export const CLIP_ROOM_WAIT='Reconnecting to the same room…';

type Mode='pictures'|'highlights';
type ReplayCue={id:string;clipId:string;issuedAtMs:number;expiresAtMs:number};
type Request={id:string; action:'get'|'play'|'auto'|'preview'; replay?:ReplayCue; presentation?:ReplayCue; focused?:boolean; resumable?:boolean; continuation?:VideoContinuation;transfer?:ClipCard;fallbackEligible?:boolean;fallbackTried?:boolean;originalFallback?:{signature:string;completeOnly:boolean};adoptedReplay?:boolean;recoveryStage?:1|2;failureReported?:boolean;selectionSignature?:string};
type BookmarkPlay={id:string;timer?:ReturnType<typeof setTimeout>;valid:()=>boolean};
type Context={/** Viewer's own choice of which posts may be prepared without being asked for. Manual Get and Play never consult it. */automatic?:(card:ClipCard)=>boolean;/** True for a clip of one of the programme's most valuable moments: it is prepared ahead of routine clips. */priority?:(card:ClipCard)=>boolean;waitForPosition?:()=>Promise<unknown>|undefined;waitForBookmark?:()=>Promise<unknown>|undefined;progressive?:()=>boolean;onRetainedPausedReconnect?:()=>void;downloadVerifiedLocal?:(postId:string,assetId:string,signal:AbortSignal)=>Promise<Uint8Array[]>;viewingPosition?:(post:string,asset:string,duration:number,expires:number,time?:number|null)=>number|undefined;prepareOnly?:boolean;clickOnly?:boolean;localPlaybackCurrent?:()=>boolean;canContinueLocal?:()=>boolean;canStageAsset?:(id:string)=>boolean;fallbackChild?:(id:string)=>ClipCard|{waitMs:number}|undefined;recoveryChild?:(id:string,failed:ClipCard,localOnly:boolean)=>ClipCard|undefined;canRecoverPlayback?:()=>boolean;canResumeAsset?:(id:string)=>boolean;availableMoment?:(parentId:string)=>number;representation?:(parentId:string,automatic:boolean)=>ClipCard|{waitMs:number}|undefined;bookmarkedLocal?:(parent:ClipCard,sessionBookmark?:string)=>ClipCard|undefined;representationCurrent?:(parentId:string,transfer:ClipCard)=>boolean;localRepresentationByHash?:(parentId:string,hash:string)=>ClipCard|undefined;canResume?:(id:string)=>boolean;discardResume?:(id?:string)=>void;retainResumeFor?:(id:string)=>void;cards:()=>ClipCard[]; has:(id:string)=>boolean; available:(id:string)=>number; download:(id:string,signal:AbortSignal,onProgress?:(progress:ClipProgress)=>void,localOnly?:boolean,options?:ClipDownloadOptions)=>Promise<Uint8Array[]>; delivery?:()=>AdaptiveDeliveryPolicy; bulkClock?:()=> (()=>number)|undefined; current:()=>boolean; busy?:()=>boolean; beforeClear?:()=>void; layoutAutomaticEnd?:(change:()=>void)=>void; beforeAutomaticPlay?:()=>boolean; onAutomaticEnd?:()=>void; onReplayAccepted?:()=>void; onPlaybackStart?:()=>void;playbackFailed?:(clipId:string,reason:'decode'|'transfer'|'unsupported'|'blocked')=>void; programmeSelect?:(id:string,action:'play'|'skip')=>void; programmeReady?:(id:string,origin:'auto'|'manual',proof:ClipReadyProof)=>number|undefined|void; programmeClear?:(token:number)=>void; programmeEnd?:(id:string,reason:'ended'|'error')=>void; programmePause?:()=>boolean; programmeResume?:()=>void; video:HTMLVideoElement; status:(text:string)=>void; transfer:(text:string)=>void; changed:()=>void; now?:()=>number; monotonic?:()=>number};
const MIB=1024*1024;
/** Container evidence only; native decoding and audible output are separate facts. */
export type ClipReadyProof={durationSeconds:number;audioTrack:'supported'|'absent'|'unknown'};
async function inspectReadyAudio(chunks:Uint8Array[]):Promise<ClipReadyProof['audioTrack']>{
 let input:Input|undefined,timer:ReturnType<typeof setTimeout>|undefined;
 try{
  input=new Input({source:new BlobSource(new Blob(chunks as BlobPart[])),formats:[MP4]});
  const selected=input;
  const inspect=async()=>{const tracks=await selected.getAudioTracks();if(!tracks.length)return 'absent' as const;if(tracks.length!==1)return 'unknown' as const;
   const track=tracks[0],codec=await track.getCodec(),config=await track.getDecoderConfig();
   if(codec!=='aac'||config?.codec!=='mp4a.40.2'||!Number.isFinite(config.sampleRate)||config.sampleRate<8000||config.sampleRate>192000||!Number.isInteger(config.numberOfChannels)||config.numberOfChannels<1||config.numberOfChannels>2)return 'unknown' as const;
   for await(const packet of new EncodedPacketSink(track).packets()){if(Number.isFinite(packet.timestamp)&&Number.isFinite(packet.duration)&&packet.duration>0)return 'supported' as const;break}return 'unknown' as const;};
  return await Promise.race([inspect(),new Promise<'unknown'>(resolve=>{timer=setTimeout(()=>resolve('unknown'),500)})]);
 }catch{return 'unknown'}finally{if(timer)clearTimeout(timer);try{input?.dispose()}catch{/* A failed probe remains unknown. */}}
}
// A delayed or failed probe leaves a muted picture, never inferred audio.
// A single bounded extension for a cold video probe with substantial, recent
// peer-verified progress. Partial bytes do not train the delivery estimate.
const MANUAL_STALL_MS=40000;
const VIDEO_PROBE_MAX_MS=60000, PROBE_MIN_BYTES=256*1024, PROBE_RECENT_MS=5000;

/** A single owner for clip retrieval and playback. Downloads return fully verified clips. */
export function createClipViewer(ctx:Context){
 const now=ctx.now||Date.now, mono=ctx.monotonic||(ctx.now?ctx.now:()=>performance.now()), video=ctx.video;
 const clock=()=>({wall:now(),mono:mono()});
 const elapsed=(start:{wall:number;mono:number})=>Math.max(0,now()-start.wall,mono()-start.mono);
 let focusManaged=false,focusKey:string|undefined,lastEndedFocusKey:string|undefined;
 const completedFocus=new Map<string,{clipId:string;replayId?:string}>(),departedFocus=new Set<string>();
 function forgetCompletedFor(id:string){for(const [key,item] of completedFocus)if(item.clipId===id){completedFocus.delete(key);departedFocus.delete(key)}if(lastEndedFocusKey&&!completedFocus.has(lastEndedFocusKey))lastEndedFocusKey=undefined}
 let epoch=0, enabled=false, mode:Mode='pictures', suspended=false, held=false, preservingAudioHold=false, automaticHeld=false, manualHold=false, paused=false, blocked=false, userPaused=false;
 const peerBytes={automatic:0,manual:0};
 let active:{/** Verified share of the transfer so far, 0 to 1. */fraction?:number;/** Restart the no-progress watch after the request changes hands. */rearm?:()=>void;request:Request;abort:AbortController;local:boolean;reservationId?:number;idleTimer?:ReturnType<typeof setTimeout>;totalTimer?:ReturnType<typeof setTimeout>;expiryTimer?:ReturnType<typeof setTimeout>}|undefined, pending:Request|undefined, deferredGet:Request|undefined, scheduled=false;
 let ready:{request:Request;card:ClipCard;signature:string;stamp:number;chunks:Uint8Array[];timer:ReturnType<typeof setTimeout>}|undefined;
 let current:{id:string;signature:string;asset:string;transfer:ClipCard;origin:'auto'|'manual';replay?:ReplayCue;presentation?:ReplayCue;url:string;played:boolean;programmeToken?:number;expires:number;timer:ReturnType<typeof setTimeout>;handlers:Array<[string,EventListener]>;promote:()=>void;canPromote:()=>boolean;deliver?:()=>void;dispose?:()=>void;progressiveReady?:()=>boolean;isGet?:()=>boolean;isPreview?:()=>boolean;savePosition?:()=>void;restorePosition?:()=>void;positionReady?:(retry:()=>void)=>boolean;disposePosition?:()=>void}|undefined;
 let pendingBookmarkPlay:BookmarkPlay|undefined;
 let previewRead:{abort:AbortController;key:string;timer?:ReturnType<typeof setTimeout>;valid?:()=>boolean}|undefined;
 let previewStatus:{postId:string;assetHash:string;state:'busy'|'unavailable'|'reading'|'mounted'|'failed'}|undefined;
 function cancelPreview(){const old=previewRead;previewRead=undefined;previewStatus=undefined;if(old?.timer)clearTimeout(old.timer);old?.abort.abort();if(current?.isPreview?.())clearPlayer()}
 let replayConsumed=new Map<string,number>(), consumed=new Set<string>(), seen=new Set<string>(), failed=new Map<string,number>(), manualFailed=new Set<string>(), reservations:{at:number;bytes:number}[]=[];
 let lastTransfer='',progressTransfer='',newestAutomatic=-Infinity;
 // Keep the selected file identity after the player releases its object URL.
 const lastPlayed=new Map<string,{parentSignature:string;manifest:string}>();
 const positions=new Map<string,{post:string;signature:string;time:number}>(),preparationRetry=new Map<string,number>();
 let preparationRetryTimer:ReturnType<typeof setTimeout>|undefined,lastPreparationDeferralReason:string|undefined;
 function schedulePreparationRetry(){
  if(preparationRetryTimer!==undefined)clearTimeout(preparationRetryTimer);
  preparationRetryTimer=undefined;const time=now();let earliest=Infinity;
  for(const retryAt of preparationRetry.values())if(retryAt>time)earliest=Math.min(earliest,retryAt);
  if(Number.isFinite(earliest))preparationRetryTimer=setTimeout(()=>{preparationRetryTimer=undefined;observe();schedulePreparationRetry()},Math.max(1,earliest-time));
 }
 const deferralWords=(reason:string)=>{
  switch(reason){
   case 'video-size-limit':return 'This video is large. Press Get video to fetch it.';
   case 'transfer-timeout':return 'The video did not arrive in time. You can try again from its post.';
   case 'peer-transfer-failed':return 'Highlight unavailable for now. You can try again from its post.';
   default:return 'Automatic video is waiting for delivery capacity.';
  }
 };
 function deferPreparation(id:string,delay:number,reason:string){say(deferralWords(reason));lastPreparationDeferralReason=reason;preparationRetry.set(id,now()+delay);while(preparationRetry.size>128)preparationRetry.delete(preparationRetry.keys().next().value!);pending=undefined;schedulePreparationRetry();notify();}
 let automaticWait:{clipId:string;reason:string;retryAtMs:number}|undefined;
 const holds={sound:false,picture:false};
 const issued=(c:ClipCard)=>Number.isSafeInteger(c.issuedAtMs)?c.issuedAtMs:0;
 const showTransfer=()=>ctx.transfer([progressTransfer,lastTransfer].filter(Boolean).join(' '));
 let suppressPause=false, playAttempt=0, deferredAuto:Request|undefined, budgetTimer:ReturnType<typeof setTimeout>|undefined;
 const say=(text:string)=>ctx.status(text);
 const notify=()=>ctx.changed();
 const card=(id:string)=>ctx.cards().find(x=>x.clipId===id&&x.expiresAtMs>now());
 const momentAvailability=(id:string)=>ctx.availableMoment?.(id)??ctx.available(id);
 const valid=(stamp:number,id:string,signal?:AbortSignal)=>stamp===epoch&&!suspended&&ctx.current()&&!signal?.aborted&&!!card(id);
 // Retry the exact signed parent once, through the same verified download
 // path. A fallback must never reenter the rendition selector.
 function originalFallback(request:Request,parent:ClipCard,signature:string,localOnly=false,completeOnly=false):Request|undefined{
  const child=request.transfer;
  if(!child||child.clipId===parent.clipId||request.originalFallback||request.fallbackTried||request.recoveryStage===2||request.action==='preview'||JSON.stringify(card(parent.clipId))!==signature)return;
  try{
   if(ctx.representationCurrent&&!ctx.representationCurrent(parent.clipId,parent))return;
   if(ctx.has(parent.clipId)||!localOnly&&ctx.available(parent.clipId)>0){
    return {...request,transfer:parent,originalFallback:{signature,completeOnly},resumable:false,continuation:undefined,fallbackEligible:false,recoveryStage:undefined};
   }
  }catch{/* An unavailable original ends this attempt. */}
 }
 function clearPlayer(){
  playAttempt++;const old=current;if(!old)return;if(old.isPreview?.()&&previewRead){previewRead.abort.abort();if(previewRead.timer)clearTimeout(previewRead.timer);previewRead=undefined;previewStatus=undefined}old.savePosition?.();old.disposePosition?.();current=undefined;if(old.programmeToken!==undefined)ctx.programmeClear?.(old.programmeToken);ctx.beforeClear?.();
  old.dispose?.();clearTimeout(old.timer);for(const [name,handler] of old.handlers)video.removeEventListener(name,handler);
  suppressPause=true;try{video.pause();video.removeAttribute('src');video.load()}catch{}suppressPause=false;
  video.classList.add('hidden');URL.revokeObjectURL(old.url);
 }
 function expireAdoptedReplay(request:Request){if(request.adoptedReplay&&request.replay&&request.replay.expiresAtMs<=now()){request.replay=undefined;request.presentation=undefined;request.adoptedReplay=false}}
 function clearReady(){if(ready)clearTimeout(ready.timer);ready=undefined}
 function invalidate(reconnecting=false){clearPendingBookmarkPlay();cancelPreview();clearReady();epoch++;if(active){if(reconnecting&&!active.abort.signal.aborted)markClipReconnect(active.abort.signal);clearTimeout(active.idleTimer);clearTimeout(active.totalTimer);clearTimeout(active.expiryTimer);active.abort.abort()}progressTransfer='';showTransfer();pending=undefined;deferredGet=undefined;deferredAuto=undefined;automaticWait=undefined;if(budgetTimer)clearTimeout(budgetTimer);budgetTimer=undefined;clearPlayer()}
 function schedule(){if(scheduled)return;scheduled=true;queueMicrotask(()=>{scheduled=false;pump()})}
 function observe(){
  if(pendingBookmarkPlay&&!pendingBookmarkPlay.valid())cancelPendingBookmarkPlay();
  if(previewRead?.valid&&!previewRead.valid()){const stale=previewRead;previewRead=undefined;if(stale.timer)clearTimeout(stale.timer);stale.abort.abort();if(current?.isPreview?.())clearPlayer();if(previewStatus)previewStatus={...previewStatus,state:'unavailable'};}
  const observed=current&&card(current.id);if(current&&(!observed||observed.signature!==current.signature)){if(!current.isPreview?.()){ctx.programmeEnd?.(current.id,'error');consumed.add(current.id)}clearPlayer();say('This clip is no longer available.');notify();}
  // Manual choices remain valid when automatic viewing is off. Room changes
  // also wake a manual request that was waiting for another clip operation.
  if(!enabled||mode!=='highlights'){if((pending&&pending.action!=='auto'||deferredGet)&&!suspended&&ctx.current())schedule();return}
  if(suspended||!ctx.current())return;
  const list=ctx.cards().filter(c=>c.expiresAtMs>now());
  const live=new Set(list.map(c=>c.clipId));for(const id of seen)if(!live.has(id))seen.delete(id);for(const id of consumed)if(!live.has(id))consumed.delete(id);for(const id of manualFailed)if(!live.has(id))manualFailed.delete(id);for(const id of failed.keys())if(!live.has(id))failed.delete(id);
  if(ctx.prepareOnly){
   if(!pending&&!deferredGet&&!active){const ready=[...list].reverse().filter(c=>(ctx.automatic?.(c)??true)&&!consumed.has(c.clipId)&&!ctx.has(c.clipId)&&(preparationRetry.get(c.clipId)??0)<=now()&&momentAvailability(c.clipId)>0&&(!failed.has(c.clipId)||momentAvailability(c.clipId)!==failed.get(c.clipId)));
    // Not all bytes are the same: a clip of a moment the room is watching for is prepared before any routine clip, newest first within each.
    const rank=(c:ClipCard)=>{try{return ctx.priority?.(c)===true?1:0}catch{return 0}};const next=ready.find(c=>rank(c)===1)??ready[0];if(next)pending={id:next.clipId,action:'auto'}}
   schedule();return;
  }
  const fresh=focusManaged?[]:list.filter(c=>!seen.has(c.clipId));for(const c of list)seen.add(c.clipId);
  if(fresh.length){const newest=fresh.reduce((a,b)=>issued(b)>=issued(a)?b:a);if(issued(newest)<newestAutomatic){schedule();return}newestAutomatic=issued(newest);if(fresh.length>1||pending?.action==='auto')say('Showing the latest highlight; older highlights remain in the timeline.');if(pending?.action==='auto'&&pending.resumable&&(ctx.canResume?.(pending.id)??true)&&card(pending.id))deferredAuto={id:newest.clipId,action:'auto'};else if(!pending||pending.action==='auto'&&!pending.replay)pending={id:newest.clipId,action:'auto'};else deferredAuto={id:newest.clipId,action:'auto'}}
  if(!focusManaged&&!pending&&!current&&!active&&!paused&&!blocked){const retry=list.filter(c=>!consumed.has(c.clipId)&&failed.has(c.clipId)&&momentAvailability(c.clipId)!==failed.get(c.clipId)).at(-1);if(retry)pending={id:retry.clipId,action:'auto'}}
  schedule();
 }
 function replay(cue:ReplayCue){
  if(focusManaged)return;
  if(!enabled||mode!=='highlights'||!ctx.current()||!cue||typeof cue.id!=='string'||!cue.id||cue.id.length>256||typeof cue.clipId!=='string'||!cue.clipId||cue.clipId.length>256||!Number.isSafeInteger(cue.issuedAtMs)||!Number.isSafeInteger(cue.expiresAtMs)||cue.issuedAtMs>now()+60000||cue.expiresAtMs<=now()||cue.expiresAtMs<=cue.issuedAtMs||cue.expiresAtMs-cue.issuedAtMs>300000||!card(cue.clipId)||replayConsumed.has(cue.id))return;
  for(const [id,expiry] of replayConsumed)if(expiry<=now())replayConsumed.delete(id);
  // Never evict a still-valid identity: a flood must not make an old cue reusable.
  if(replayConsumed.size>=128)return;
  replayConsumed.set(cue.id,cue.expiresAtMs);
  if(current?.id===cue.clipId)return;
  // Promote the existing ordinary automatic work in place. The request object
  // is shared with the transfer, so its verified bytes and reservation survive.
  const promote=(request:Request)=>{request.replay={...cue};request.presentation={...cue};request.adoptedReplay=true};
  if(active?.request.id===cue.clipId){
   if(active.request.action!=='auto'||active.request.replay||active.abort.signal.aborted)return;
   const adopted=active;promote(adopted.request);clearTimeout(adopted.expiryTimer);
   const armAdoptedExpiry=()=>{
    const expiry=Math.min(card(adopted.request.id)?.expiresAtMs??now(),adopted.request.replay?.expiresAtMs??Infinity);
    adopted.expiryTimer=setTimeout(()=>{if(active!==adopted||adopted.abort.signal.aborted)return;
     expireAdoptedReplay(adopted.request);if(card(adopted.request.id)&&(!adopted.request.replay||adopted.request.replay.expiresAtMs>now())){armAdoptedExpiry();return}
     adopted.abort.abort();progressTransfer='';showTransfer();say('Clip or replay expired before retrieval finished.')
    },Math.max(0,expiry-now()))
   };armAdoptedExpiry();
   ctx.onReplayAccepted?.();schedule();notify();return;
  }
  if(pending?.id===cue.clipId){
   if(pending.action!=='auto'||pending.replay)return;
   promote(pending);ctx.onReplayAccepted?.();schedule();notify();return;
  }
  if(ready?.request.id===cue.clipId){
   if(ready.request.replay)return;
   const adopted=ready;promote(adopted.request);clearTimeout(adopted.timer);
   const armReady=()=>{adopted.timer=setTimeout(()=>{if(ready!==adopted)return;expireAdoptedReplay(adopted.request);if(card(adopted.card.clipId)){armReady();schedule();notify();return}clearReady();schedule();notify()},Math.max(0,Math.min(adopted.card.expiresAtMs,adopted.request.replay?.expiresAtMs??Infinity)-now()))};armReady();
   ctx.onReplayAccepted?.();schedule();notify();return;
  }
  // Later replay announcements wait behind admitted or fully verified work.
  if((active?.request.action==='auto'&&!active.abort.signal.aborted)||ready?.request.action==='auto'){
   const next:Request={id:cue.clipId,action:'auto',replay:{...cue},presentation:{...cue}};
   if(pending&&pending.action!=='auto')deferredAuto=next;else {if(pending&&!pending.replay)deferredAuto=pending;pending=next}
   ctx.onReplayAccepted?.();schedule();notify();return;
  }
  const displaced=ready?.request;clearReady();
  if(displaced&&!deferredAuto)deferredAuto=displaced;
  const next:Request={id:cue.clipId,action:'auto',replay:{...cue},presentation:{...cue}};
  if(active?.request.replay){epoch++;active.abort.abort();progressTransfer='';showTransfer()}
  if(pending&&pending.action!=='auto')deferredAuto=next;else {if(pending&&!pending.replay)deferredAuto=pending;pending=next}
  ctx.onReplayAccepted?.();schedule();notify();
 }
 function bookmarkedLocal(parent:ClipCard){
  if(!ctx.clickOnly||!ctx.bookmarkedLocal||ctx.localPlaybackCurrent?.()===false)return;
  const played=lastPlayed.get(parent.clipId);
  const position=played&&positions.get(JSON.stringify([parent.clipId,played.manifest]));
  const sessionBookmark=played&&played.parentSignature===parent.signature&&position?.signature===parent.signature&&position.time>0?played.manifest:undefined;
  try{
   const asset=ctx.bookmarkedLocal(parent,sessionBookmark);
   if(asset&&asset.expiresAtMs>now()&&ctx.has(asset.clipId)&&(!ctx.representationCurrent||ctx.representationCurrent(parent.clipId,asset)))return asset;
  }catch{/* Unavailable saved state leaves the usual representation choice in place. */}
 }
 function sameAsset(asset:ClipCard,other:ClipCard|undefined){
  return !!other&&asset.clipId===other.clipId&&asset.signature===other.signature&&asset.manifest.sha256===other.manifest.sha256;
 }
 function clearPendingBookmarkPlay(){
  const old=pendingBookmarkPlay;
  if(!old)return false;
  pendingBookmarkPlay=undefined;
  clearTimeout(old.timer);
  return true;
 }
 function cancelPendingBookmarkPlay(){
  if(!clearPendingBookmarkPlay())return false;
  schedule();
  notify();
  return true;
 }
 function waitForBookmark(parent:ClipCard,manualReplayCue?:ReplayCue){
  if(!ctx.clickOnly||!ctx.bookmarkedLocal||!ctx.waitForBookmark)return false;
  const id=parent.clipId;
  if(active?.request.id===id&&active.request.action==='play'&&!active.abort.signal.aborted)return false;
  const online=ctx.current();
  const authorised=()=>ctx.current()===online&&ctx.localPlaybackCurrent?.()!==false&&
   (online?!suspended:!!ctx.localPlaybackCurrent?.()&&!!ctx.downloadVerifiedLocal);
  if(!authorised())return false;
  let hydration:Promise<unknown>|undefined;
  try{hydration=ctx.waitForBookmark()}catch{/* An unavailable store does not delay Play. */}
  if(!hydration)return false;

  const stamp=epoch,signature=JSON.stringify(parent);
  const intent:BookmarkPlay={id,valid:()=>stamp===epoch&&authorised()&&JSON.stringify(card(id))===signature};
  pendingBookmarkPlay=intent;
  // Stop a superseded Play from reaching the player while we wait. Keep Get
  // and automatic retrieval eligible for adoption when the exact file matches.
  if(pending?.action==='play')pending=undefined;
  if(active?.request.action==='play'&&!active.abort.signal.aborted)active.abort.abort();
  if(current&&!current.played&&!current.isGet?.())clearPlayer();
  if(pendingBookmarkPlay!==intent)return true;
  const finish=()=>{
   if(pendingBookmarkPlay!==intent)return;
   const valid=intent.valid();
   clearPendingBookmarkPlay();
   if(valid)requestSelected(id,'play',manualReplayCue,true);
   schedule();
   notify();
  };
  intent.timer=setTimeout(finish,Math.min(1500,Math.max(0,parent.expiresAtMs-now())));
  void Promise.resolve(hydration).then(finish,finish);
  say('Preparing selected clip…');
  notify();
  return true;
 }
 function request(id:string,action:'get'|'play'|'skip',manualReplayCue?:ReplayCue){
  const parent=card(id);
  if(action==='get'&&pendingBookmarkPlay){
   if(parent&&ctx.current()&&id!==pendingBookmarkPlay.id){
    manualFailed.delete(id);
    deferredGet={id,action};
    notify();
   }
   return;
  }
  const cancelled=clearPendingBookmarkPlay();
  cancelPreview();
  if(parent&&!(action==='play'&&waitForBookmark(parent,manualReplayCue)))requestSelected(id,action,manualReplayCue);
  if(cancelled){schedule();notify()}
 }
 function requestSelected(id:string,action:'get'|'play'|'skip',manualReplayCue?:ReplayCue,behindBookmarkWait=false){
  const parent=card(id);
  if(!parent)return;
  if(action!=='skip')manualFailed.delete(id);
  if(action==='get'&&((pending?.id===id&&pending.action==='get')||deferredGet?.id===id||(active?.request.id===id&&active.request.action==='get'&&!active.abort.signal.aborted)))return;
  if(!ctx.current()){
   if(action==='skip'){
    if(active?.request.id===id||current?.id===id||pending?.id===id){ctx.programmeSelect?.(id,'skip');invalidate();paused=userPaused;blocked=false;say('Skipped. The clip remains in the timeline.');notify()}
   }else if(action==='play')playVerifiedLocal(id);
   return;
  }
  if(action==='play'||action==='skip'){forgetCompletedFor(id);ctx.programmeSelect?.(id,action)}
  const presentation=manualReplayCue&&manualReplayCue.clipId===id&&typeof manualReplayCue.id==='string'&&manualReplayCue.id.length>0&&manualReplayCue.id.length<=256&&Number.isSafeInteger(manualReplayCue.issuedAtMs)&&Number.isSafeInteger(manualReplayCue.expiresAtMs)&&manualReplayCue.issuedAtMs<=now()+60000&&manualReplayCue.expiresAtMs>now()&&manualReplayCue.expiresAtMs>manualReplayCue.issuedAtMs&&manualReplayCue.expiresAtMs-manualReplayCue.issuedAtMs<=300000?{...manualReplayCue}:undefined;
  const readyGet=action==='play'&&current?.id===id&&current.isGet?.()&&current.progressiveReady?.()?current:undefined;
  const samePost=active?.request.id===id&&!active.abort.signal.aborted?active:undefined;
  const bookmark=action==='play'&&(readyGet||samePost)?bookmarkedLocal(parent):undefined;
  if(readyGet&&(!bookmark||sameAsset(bookmark,readyGet.transfer))){readyGet.promote();readyGet.deliver?.();notify();return}
  if(action==='skip'){ctx.discardResume?.(id);if(ready?.request.id===id)clearReady();consumed.add(id);if(pending?.id===id)pending=undefined;if(deferredGet?.id===id)deferredGet=undefined;if(deferredAuto?.id===id)deferredAuto=undefined;if(active?.request.id===id){if(!current||current.id===id)epoch++;active.abort.abort();progressTransfer='';showTransfer()}if(current?.id===id){epoch++;clearPlayer();paused=userPaused;blocked=false}say('Skipped. The clip remains in the timeline.');schedule();return}
  // Adopt an in-flight transfer for the same clip; its verified bytes serve
  // the manual choice without aborting an attached peer link.
  if(samePost&&(!bookmark||sameAsset(bookmark,samePost.request.transfer))){
   ctx.retainResumeFor?.(id);if(ready)seen.delete(ready.request.id);clearReady();
   if(samePost.request.action==='auto'){clearTimeout(samePost.idleTimer);clearTimeout(samePost.totalTimer);samePost.idleTimer=samePost.totalTimer=undefined;samePost.request.action=action;samePost.request.presentation=presentation;samePost.request.replay=undefined;samePost.rearm?.();say(action==='get'?'Getting selected clip…':'Preparing selected clip…');notify()}
   else if(action==='play'&&samePost.request.action==='get'){samePost.request.action='play';samePost.request.presentation=presentation;if(current&&current.id!==id)clearPlayer();current?.restorePosition?.();current?.deliver?.();say('Preparing selected clip…');notify()}
   else {samePost.request.presentation=presentation;notify()}
   return;
  }
  // In the post feed Get prepares a copy without taking the player or
  // invalidating a deliberate Play. One later Get can wait behind that Play.
  if(action==='get'&&ctx.clickOnly&&ctx.prepareOnly&&(current||active?.request.action==='play'&&!active.abort.signal.aborted||pending?.action==='play')){
   // A background automatic transfer still yields to a deliberate Get, but
   // aborting it must not invalidate the separate player being protected.
   if(active?.request.action==='auto'&&!active.abort.signal.aborted){active.abort.abort();progressTransfer='';showTransfer()}
   const next:Request={id,action};
   if(pending?.action==='play')deferredGet=next;else {pending=next;deferredGet=undefined}
   say('Getting selected clip…');notify();schedule();return;
  }
  if(!behindBookmarkWait)deferredGet=undefined;
  ctx.retainResumeFor?.(id);if(ready)seen.delete(ready.request.id);clearReady();
  epoch++;active?.abort.abort();progressTransfer='';showTransfer();clearPlayer();blocked=false;if(action==='play')userPaused=false;paused=userPaused;pending={id,action,presentation,...(action==='play'&&ctx.clickOnly?{selectionSignature:JSON.stringify(parent)}:{})};say(action==='get'?'Getting selected clip…':'Preparing selected clip…');notify();schedule();
 }
 // An explicit offline choice may read only an already verified copy for the
 // still-authorised room. It never enters the normal peer-download pump.
 function playVerifiedLocal(id:string){
  if(!ctx.clickOnly||!ctx.localPlaybackCurrent?.()||!ctx.downloadVerifiedLocal||!card(id))return;
  const c=card(id)!;const bookmark=bookmarkedLocal(c);let asset=bookmark??c;
  if(!bookmark){try{const choice=ctx.representation?.(id,false);if(choice&&!('waitMs' in choice)&&ctx.has(choice.clipId))asset=choice}catch{/* Use the original copy if available. */}}
  if(!ctx.has(asset.clipId)||ctx.representationCurrent&&!ctx.representationCurrent(id,asset))return;
  // A prior aborted operation retains its slot until it settles.
  if(active){
   if(active.request.id!==id){const old=active.request.id;ctx.programmeSelect?.(old,'skip');epoch++;active.abort.abort();clearPlayer();pending=undefined;deferredAuto=undefined;say('Cancelling the previous clip. Choose Play again when it finishes.');notify()}
   else say('The saved clip is still preparing.');
   return;
  }
  ctx.programmeSelect?.(id,'play');forgetCompletedFor(id);ctx.retainResumeFor?.(id);clearReady();epoch++;pending=undefined;deferredAuto=undefined;clearPlayer();blocked=false;userPaused=false;paused=false;
  let request:Request={id,action:'play',transfer:asset};
  const abort=new AbortController(),stamp=epoch,signature=JSON.stringify(c);
  const validLocal=()=>active?.abort===abort&&stamp===epoch&&!abort.signal.aborted&&!!ctx.localPlaybackCurrent?.()&&JSON.stringify(card(id))===signature;
  active={request,abort,local:true};active.expiryTimer=setTimeout(()=>abort.abort(),Math.max(0,c.expiresAtMs-now()));say('Preparing the saved clip…');notify();
  const read=()=>ctx.downloadVerifiedLocal!(id,asset.clipId,abort.signal);
  void (async()=>{
   try{
    let chunks:Uint8Array[];
    try{chunks=await read()}catch(error){
     if(!validLocal()||userPaused||blocked||ctx.canRecoverPlayback?.()===false)throw error;
     const fallback=originalFallback(request,c,signature,true,true);
     if(!fallback||!validLocal())throw error;
     request=fallback;asset=c;active!.request=fallback;
     chunks=await read();
    }
    if(validLocal()&&(!ctx.representationCurrent||ctx.representationCurrent(id,asset)))mount(request,c,signature,stamp,chunks,true);
   }catch{if(validLocal()){reportFailure(request,'transfer');say('Saved clip could not be read. Try again when a participant has it.')}}
   finally{if(active?.abort===abort){clearTimeout(active.expiryTimer);active=undefined}notify();schedule()}
  })();
 }
 // Restore is a passive, cancellable local read. It cannot displace a
 // selection or transfer, and a late read cannot claim the player.
 function isPreviewMounted(){return !!current?.isPreview?.()}
 function restorePausedLocal(id:string,hash:string,stillVisible:()=>boolean=()=>true){
  const key=JSON.stringify([id,hash]);
  if(previewRead?.key===key){const existing=previewRead;return ()=>{if(previewRead===existing)cancelPreview()}}
  if(current?.isPreview?.()&&current.id===id&&current.asset===hash){const existing=current;return ()=>{if(current===existing)cancelPreview()}}
  const setStatus=(state:NonNullable<typeof previewStatus>['state'])=>{previewStatus={postId:id,assetHash:hash,state}};
  if(previewRead||current||active||pending||deferredGet||deferredAuto||ready||pendingBookmarkPlay){setStatus('busy');return ()=>{}}
  if(!ctx.clickOnly||!ctx.localPlaybackCurrent?.()||!ctx.downloadVerifiedLocal||!stillVisible()){setStatus('unavailable');return ()=>{}}
  const c=card(id);if(!c){setStatus('unavailable');return ()=>{}}
  let asset:ClipCard|undefined;
  try{if(ctx.localRepresentationByHash)asset=ctx.localRepresentationByHash(id,hash);else{const choice=ctx.representation?.(id,false);asset=choice&&!('waitMs' in choice)&&choice.manifest.sha256===hash?choice:c}}catch{/* Only an exact local copy is eligible. */}
  if(!asset||asset.manifest.sha256!==hash||!ctx.has(asset.clipId)||ctx.representationCurrent&&!ctx.representationCurrent(id,asset)){setStatus('unavailable');return ()=>{}}
  const abort=new AbortController(),signature=JSON.stringify(c),stamp=epoch,operation:{abort:AbortController;key:string;timer?:ReturnType<typeof setTimeout>;valid?:()=>boolean}={abort,key};previewRead=operation;setStatus('reading');
  const validPreview=()=>previewRead===operation&&!abort.signal.aborted&&stamp===epoch&&!!ctx.localPlaybackCurrent?.()&&stillVisible()&&!!card(id)&&JSON.stringify(card(id))===signature&&(!ctx.representationCurrent||ctx.representationCurrent(id,asset));
  operation.valid=validPreview;operation.timer=setTimeout(()=>{if(previewRead!==operation)return;previewRead=undefined;abort.abort();if(current?.isPreview?.())clearPlayer();setStatus('unavailable');notify()},Math.max(0,c.expiresAtMs-now()));
  void (async()=>{try{const chunks=await ctx.downloadVerifiedLocal!(id,asset.clipId,abort.signal);if(validPreview()){if(!current&&!active&&!pending&&!ready){mount({id,action:'preview',transfer:asset},c,signature,stamp,chunks,true,undefined,validPreview);setStatus(isPreviewMounted()?'mounted':'unavailable')}else setStatus('busy')}else if(previewRead===operation)setStatus('unavailable')}catch{if(validPreview())setStatus('failed');else if(previewRead===operation)setStatus('unavailable')}finally{if(previewRead===operation&&!isPreviewMounted()){previewRead=undefined;if(operation.timer)clearTimeout(operation.timer)}notify()}})();
  return ()=>{if(previewRead===operation)cancelPreview()};
 }
 function presentReady(){
  const item=ready;if(!item)return;expireAdoptedReplay(item.request);
  if(!valid(item.stamp,item.card.clipId)||item.request.replay&&item.request.replay.expiresAtMs<=now()||JSON.stringify(card(item.card.clipId))!==item.signature||!enabled||mode!=='highlights'){clearReady();return}
  const itemFocusKey=item.request.presentation?'replay:'+item.request.presentation.id:'clip:'+item.request.id;
  const offscreen=focusManaged&&focusKey!==itemFocusKey;
  if(suspended||held||manualHold||paused||blocked||current)return;
  if(!ctx.programmeReady&&(offscreen||!item.request.replay&&ctx.beforeAutomaticPlay?.()===false))return;
  clearReady();mount(item.request,item.card,item.signature,item.stamp,item.chunks);
 }
 function pump(){
  if(pendingBookmarkPlay)return;
  current?.deliver?.();
  if(ready){presentReady();if(ready)return}
  if(!pending&&deferredGet){pending=deferredGet;deferredGet=undefined}
  if(!pending&&deferredAuto){pending=deferredAuto;deferredAuto=undefined}
  if(active||suspended||held&&!ctx.prepareOnly||!ctx.current()||!pending||ctx.busy?.())return;
  const request=pending;expireAdoptedReplay(request);if(request.action==='auto'&&request.resumable&&!(request.transfer&&ctx.canResumeAsset?ctx.canResumeAsset(request.transfer.clipId):ctx.canResume?.(request.id)??true)){pending=undefined;schedule();return}if(request.action==='auto'&&manualHold&&!ctx.prepareOnly)return;if(request.action==='auto'&&automaticWait?.clipId===request.id&&budgetTimer&&automaticWait.reason!=='representation-preparing')return;if(request.action==='auto'&&(!enabled||mode!=='highlights'||!ctx.prepareOnly&&(paused||blocked||current)))return;
  const c=card(request.id);if(request.replay&&request.replay.expiresAtMs<=now()){pending=undefined;schedule();return}if(!c){pending=undefined;schedule();return}
  if(request.originalFallback&&JSON.stringify(c)!==request.originalFallback.signature||
     request.selectionSignature&&(ctx.localPlaybackCurrent?.()===false||JSON.stringify(c)!==request.selectionSignature)){
   pending=undefined;schedule();return;
  }
  // Eligibility may change while a queued request waits for the transfer slot.
  if (request.action === 'auto' && ctx.prepareOnly && ctx.automatic && !ctx.automatic(c)) {
   pending = undefined;
   schedule();
   return;
  }
  // Only after a held original attempt has settled, consider a separately
  // authenticated child. The room fences outstanding piece digests.
  if(request.action==='auto'&&!request.originalFallback&&request.fallbackEligible&&!request.fallbackTried&&!automaticHeld&&request.transfer?.clipId===c.clipId){
   const candidate=ctx.fallbackChild?.(c.clipId);
   if(candidate&&'waitMs' in candidate){if(!budgetTimer)budgetTimer=setTimeout(()=>{budgetTimer=undefined;schedule()},candidate.waitMs);return}
   if(candidate){request.transfer=candidate;request.resumable=false;request.continuation=undefined;request.fallbackTried=true}
  }
  // Bind one asset before admission. In-progress pieces and continuations retain
  // that exact signed asset even if a smaller version arrives later.
  const pinned=request.resumable||request.continuation||request.fallbackTried||request.recoveryStage?request.transfer:undefined;
  const bookmark=request.action==='play'&&!request.originalFallback&&!pinned?bookmarkedLocal(c):undefined;
  let asset=c;
  try{
   const choice=request.originalFallback?c:pinned??bookmark??ctx.representation?.(c.clipId,request.action==='auto')??c;
   if('waitMs' in choice){
    if(request.action==='auto'&&Number.isFinite(choice.waitMs)&&choice.waitMs>0&&choice.waitMs<=5000){
     const changed=automaticWait?.clipId!==c.clipId||automaticWait.reason!=='representation-preparing';
     automaticWait={clipId:c.clipId,reason:'representation-preparing',retryAtMs:mono()+choice.waitMs};
     if(!budgetTimer)budgetTimer=setTimeout(()=>{budgetTimer=undefined;schedule()},choice.waitMs);
     if(changed)notify();return;
    }
   }else asset=choice;
  }catch{/* An optional representation cannot break the original path. */}
  const representationValid=()=>!ctx.representationCurrent||ctx.representationCurrent(c.clipId,asset);
  if(!representationValid()){pending=undefined;say('This copy is no longer available. Choose the highlight again.');notify();return}
  const policy=request.action==='auto'?ctx.delivery?.():undefined;let reservationId:number|undefined,probeTimeoutMs:number|undefined,probeMaxTimeoutMs:number|undefined,probeDeadlineAtMs:number|undefined,probeMaxDeadlineAtMs:number|undefined;const wasLocal=ctx.has(asset.clipId);
  if(request.action==='auto'&&automaticHeld&&!wasLocal){
   // Rendering observes this viewer again. Emit only a state transition so a
   // held remote clip cannot sustain a changed -> observe -> pump microtask loop.
   if(automaticWait?.clipId!==c.clipId||automaticWait.reason!=='live-audio-critical'){
    automaticWait={clipId:c.clipId,reason:'live-audio-critical',retryAtMs:Infinity};notify();
   }
   return;
  }
  if(request.action==='auto'){
   if(request.fallbackTried&&!wasLocal&&ctx.canStageAsset?.(asset.clipId)===false){automaticWait={clipId:c.clipId,reason:'clip-memory',retryAtMs:mono()+5000};if(!budgetTimer)budgetTimer=setTimeout(()=>{budgetTimer=undefined;schedule()},5000);return}
   if(!request.replay&&consumed.has(c.clipId)){pending=undefined;return}
   if(policy&&asset.totalBytes+asset.manifest.lengthBytes>3*MIB){if(ctx.prepareOnly){deferPreparation(c.clipId,30000,'video-size-limit');return}automaticWait={clipId:c.clipId,reason:'video-size-limit',retryAtMs:mono()+30000};say('This highlight is too large for automatic video.');notify();if(!budgetTimer)budgetTimer=setTimeout(()=>{budgetTimer=undefined;schedule()},30000);return}
   if(!policy&&asset.totalBytes>3*MIB){pending=undefined;consumed.add(c.clipId);say('Highlight is over 3 MiB. Choose it in the timeline to retrieve it.');return}
   if(!ctx.has(asset.clipId)&&!ctx.available(asset.clipId)){if(request.resumable&&deferredAuto&&momentAvailability(deferredAuto.id)){pending=deferredAuto;deferredAuto=undefined;schedule();return}say('Waiting for a participant with the latest highlight.');return}
   if(policy){
    const decision=policy.decide({kind:'video',bytes:asset.totalBytes+asset.manifest.lengthBytes,local:wasLocal,atMs:mono(),continuation:request.continuation,continuationTarget:request.id});
    if(!decision.allowed){if(ctx.prepareOnly){deferPreparation(c.clipId,Number.isFinite(decision.retryAtMs)?Math.min(30000,Math.max(500,decision.retryAtMs-mono())):5000,decision.reason);return}if(request.resumable&&asset.clipId===c.clipId&&!request.fallbackTried)request.fallbackEligible=true;automaticWait={clipId:c.clipId,reason:decision.reason,retryAtMs:decision.retryAtMs};say('Waiting for enough delivery capacity for this highlight.');notify();if(!budgetTimer){const delay=Number.isFinite(decision.retryAtMs)?Math.min(30000,Math.max(250,decision.retryAtMs-mono())):30000;budgetTimer=setTimeout(()=>{budgetTimer=undefined;schedule()},delay)}return}
    reservationId=decision.reservationId;probeTimeoutMs=decision.probeTimeoutMs;probeMaxTimeoutMs=decision.probeMaxTimeoutMs;probeDeadlineAtMs=decision.probeDeadlineAtMs;probeMaxDeadlineAtMs=decision.probeMaxDeadlineAtMs;
   }else{
   reservations=reservations.filter(x=>x.at>now()-300000);
   if(!ctx.has(asset.clipId)&&(reservations.length>=128||reservations.reduce((n,x)=>n+x.bytes,0)+asset.totalBytes>6*MIB)){say('Automatic highlight allowance reached. Pictures and chat continue; choose a clip manually or wait.');if(!budgetTimer){const wait=Math.max(1,reservations[0].at+300001-now());budgetTimer=setTimeout(()=>{budgetTimer=undefined;schedule()},wait)}return}
   if(!ctx.has(asset.clipId))reservations.push({at:now(),bytes:asset.totalBytes});
   }
  }
  automaticWait=undefined;if(budgetTimer){clearTimeout(budgetTimer);budgetTimer=undefined}
  pending=undefined;request.transfer=asset;const abort=new AbortController(),stamp=epoch,start=clock(),signature=JSON.stringify(c);if(probeDeadlineAtMs!==undefined)probeTimeoutMs=Math.max(0,probeDeadlineAtMs-start.mono);if(probeMaxDeadlineAtMs!==undefined)probeMaxTimeoutMs=Math.max(0,probeMaxDeadlineAtMs-start.mono);const parentValid=()=>(expireAdoptedReplay(request),valid(stamp,c.clipId,abort.signal)&&(!request.selectionSignature||ctx.localPlaybackCurrent?.()!==false)&&(!request.replay||request.replay.expiresAtMs>now())&&JSON.stringify(card(c.clipId))===signature);const stillValid=()=>parentValid()&&representationValid();active={request,abort,local:wasLocal,reservationId};if(request.action==='get'&&ctx.clickOnly&&ctx.prepareOnly)ctx.retainResumeFor?.(request.id);notify();
  const bulkNow=wasLocal?undefined:ctx.bulkClock?.();
  const bulkStarted=bulkNow?.()??0;
  let usefulProgressAt=bulkStarted;
  const probeElapsed=()=>bulkNow&&probeDeadlineAtMs===undefined?bulkNow()-bulkStarted:elapsed(start);
  let timeout=false,timeoutReason:'idle'|'total'|'probe'|undefined,lastProgress=clock(),lastPeerProgress:ReturnType<typeof clock>|undefined,peerVerified=0,verified=0,idleGeneration=0,probeDeadlineMs=probeTimeoutMs;
  const queueOriginal=(completeOnly=false)=>{
   if(!parentValid()||pending||request.action==='play'&&(userPaused||blocked||ctx.canRecoverPlayback?.()===false))return false;
   const fallback=originalFallback(request,c,signature,false,completeOnly);
   if(!fallback||!parentValid()||pending)return false;
   pending=fallback;
   return true;
  };
  const timedOut=(reason:'idle'|'total'|'probe')=>{
   if(!parentValid()||request.action!=='auto'||!markAutomaticClipTimeout(abort.signal))return;
   const fallback=queueOriginal();
   timeout=true;timeoutReason=reason;
   if(!fallback&&!policy)failed.set(c.clipId,momentAvailability(c.clipId));
   abort.abort();progressTransfer='';showTransfer();
   say(fallback?'Trying the original video…':reason==='idle'?'Highlight stopped making verified progress for 45 seconds. Pictures and chat continue; try it manually.':reason==='probe'?'Highlight delivery probe timed out. Pictures and chat continue; try it manually.':'Highlight exceeded the five-minute automatic limit. Pictures and chat continue; try it manually.')
  };
  // A chosen video that makes no verified progress is given up on, and the card says so (ADR-072). Before this a
  // deliberate Get had no time limit and could show "Preparing video…" for as long as the room stayed open.
  const manualStalled=()=>{
   if(!parentValid()||request.action==='auto'||active?.abort!==abort||!markManualClipStall(abort.signal))return;
   const fallback=queueOriginal();
   if(!fallback){manualFailed.add(c.clipId);reportFailure(request,'transfer')}
   abort.abort();progressTransfer='';showTransfer();
   say(fallback?'Trying the original video…':'The video stopped arriving. Try again when a participant has a copy.');notify()
  };
  const idleElapsed=()=>bulkNow?bulkNow()-usefulProgressAt:elapsed(lastProgress);
  const armIdle=()=>{
   if(active?.abort!==abort)return;
   clearTimeout(active.idleTimer);
   const timerGeneration=++idleGeneration,limit=request.action==='auto'?45000:MANUAL_STALL_MS;
   const expire=()=>{
    if(timerGeneration!==idleGeneration||active?.abort!==abort)return;
    const remaining=bulkNow?limit-idleElapsed():0;
    if(remaining>0&&!abort.signal.aborted){active.idleTimer=setTimeout(expire,remaining);return;}
    if(request.action==='auto')timedOut('idle');else manualStalled();
   };
   active.idleTimer=setTimeout(expire,limit);
  };
  active.rearm=()=>{lastProgress=clock();if(bulkNow)usefulProgressAt=bulkNow();armIdle()};
  const extendProbe=()=>{
   // A signed smaller copy may be little larger than the original 256 KiB
   // evidence floor. Require its real quarter-progress (and at least one
   // verified piece); retain the existing original-copy rule and deadlines.
   const floor=asset.clipId===c.clipId?PROBE_MIN_BYTES:16384;
   if(probeTimeoutMs===undefined||probeDeadlineMs!==probeTimeoutMs||probeElapsed()>=(probeMaxTimeoutMs??VIDEO_PROBE_MAX_MS)||!lastPeerProgress||elapsed(lastPeerProgress)>PROBE_RECENT_MS||peerVerified<Math.max(floor,Math.ceil(asset.totalBytes/4)))return false;
   probeDeadlineMs=probeMaxTimeoutMs??VIDEO_PROBE_MAX_MS;return true;
  };
  const probeExpired=()=>{
   if(request.action!=='auto'||!parentValid())return;
   if(elapsed(start)>=300000){timedOut('total');return}
   if(probeDeadlineMs!==undefined&&probeElapsed()>=probeDeadlineMs&&!extendProbe()){timedOut('probe');return}
   if(active?.abort===abort)active.totalTimer=setTimeout(probeExpired,Math.max(1,Math.min((probeDeadlineMs??300000)-probeElapsed(),300000-elapsed(start))));
  };
  const deadlineExceeded=()=>{
   if(probeDeadlineMs!==undefined&&probeElapsed()>=probeDeadlineMs&&!extendProbe()){timedOut('probe');return true}
   if(elapsed(start)>=300000){timedOut('total');return true}
   if(idleElapsed()>=45000){timedOut('idle');return true}
   return false;
  };
  if(request.action!=='auto')armIdle();
  if(request.action==='auto'){armIdle();active.totalTimer=probeDeadlineMs!==undefined?setTimeout(probeExpired,probeDeadlineMs):setTimeout(()=>timedOut('total'),300000)}
  const armExpiry=()=>{if(!active||active.abort!==abort)return;active.expiryTimer=setTimeout(()=>{if(active?.abort!==abort||stamp!==epoch||abort.signal.aborted)return;if(c.expiresAtMs>now()&&(!request.replay||request.replay.expiresAtMs>now())){armExpiry();return}abort.abort();progressTransfer='';showTransfer();say('Clip or replay expired before retrieval finished.')},Math.max(0,Math.min(c.expiresAtMs,request.replay?.expiresAtMs??c.expiresAtMs)-now()))};armExpiry();
  const progress=(p:ClipProgress)=>{if(!stillValid()||p.clipId!==asset.clipId||p.totalBytes!==asset.totalBytes||!Number.isSafeInteger(p.verifiedBytes)||p.verifiedBytes<=verified||p.verifiedBytes>asset.totalBytes||(p.source!=='peer'&&p.source!=='local'))return;
   if(request.action==='auto'&&deadlineExceeded())return;
   if(request.action!=='auto'&&idleElapsed()>=MANUAL_STALL_MS){manualStalled();return}
   const earlier=verified;verified=p.verifiedBytes;if(request.action==='auto'&&p.source==='peer')request.resumable=true;lastProgress=clock();if(bulkNow)usefulProgressAt=bulkNow();const remote=p.remoteVerifiedBytes;
   // Count verified peer payload progress. Protocol overhead and rejected bytes are excluded.
   if(p.source==='peer'){const fromPeers=typeof remote==='number'&&Number.isSafeInteger(remote)?(remote>peerVerified&&remote<=verified?remote-peerVerified:0):verified-earlier;if(request.action==='auto')peerBytes.automatic+=fromPeers;else peerBytes.manual+=fromPeers}
   if(p.source==='peer'&&typeof remote==='number'&&Number.isSafeInteger(remote)&&remote>peerVerified&&remote<=verified){peerVerified=remote;lastPeerProgress=lastProgress;}progressTransfer=`${p.source==='local'?'Local clip ready':'Piece hashes checked; whole clip verification pending'}: ${(verified/MIB).toFixed(2)} of ${(asset.totalBytes/MIB).toFixed(2)} MiB.`;showTransfer();if(active?.abort===abort){active.fraction=Math.min(1,verified/asset.totalBytes);if(request.action!=='auto')notify()}armIdle();
  };
  // Keep the slot occupied until the underlying operation settles, even if it ignores abort.
  void (async()=>{let begun=false,progressive:ReturnType<typeof createClipProgressiveSource>,progressiveFailed=false,progressiveMounted=false,completeChunks:Uint8Array[]|undefined;
  const clearFailedProgressive=()=>{
   if(!progressive||current?.url!==progressive.url)return;
   const fallback=pending?.originalFallback?.signature===signature&&pending.action===request.action?pending:undefined;
   const selected=current.programmeToken!==undefined;
   const canPlay=request.action==='play'&&!userPaused&&!blocked&&ctx.canRecoverPlayback?.()!==false;
   clearPlayer();
   if(request.action!=='play')return;
   if(!fallback){ctx.programmeEnd?.(c.clipId,'error');return}
   if(pending!==fallback)return;
   if(selected&&canPlay&&valid(stamp,c.clipId)&&ctx.canRecoverPlayback?.()!==false)ctx.programmeSelect?.(c.clipId,'play');
   else if(selected)pending=undefined;
  };
  try{
   if(!stillValid()){
    if(reservationId!==undefined){policy!.cancel(reservationId);reservationId=undefined}
    if(queueOriginal())say('Trying the original video…');
    return;
   }
   if(request.action!=='auto'&&reservationId!==undefined){policy!.cancel(reservationId);reservationId=undefined}
   if(reservationId!==undefined){if(!policy!.begin(reservationId,mono())){policy!.cancel(reservationId);throw Error('Delivery admission expired')}begun=true;}
   const opening:Uint8Array[]=[];
   const onVerifiedFragment=(part:Uint8Array,index:number,descriptor:ObjectDescriptor)=>{
    if(!stillValid()||progressiveFailed)return;
    if(index===0){
     if(request.action==='get'&&ctx.clickOnly&&ctx.prepareOnly&&current){progressiveFailed=true;return}
     progressive=createClipProgressiveSource(descriptor.mime,asset.durationMs/1000,()=>{
      progressiveFailed=true;
      if(!progressive||current?.url!==progressive.url)return;
      if(queueOriginal(true)){
       if(active?.abort===abort)abort.abort();
       clearFailedProgressive();say('Trying the original video…');notify();schedule();
       return;
      }
      clearFailedProgressive();
      say(completeChunks&&stillValid()?'Clip ready. Press Play in the timeline.':'Preparing the complete video…');notify()
     });
     if(!progressive){progressiveFailed=true;return}
     mount(request,c,signature,stamp,opening,false,progressive);
     if(current?.url!==progressive.url){progressive.close();URL.revokeObjectURL(progressive.url);progressive=undefined;progressiveFailed=true;return}
     progressiveMounted=true;
    }
    if(!progressive)return;
    if(opening.length<2)opening.push(part);progressive.append(part);
   };
   const deliberate=request.action==='get'||request.action==='play';
   const progressiveEnabled=!request.recoveryStage&&(!request.originalFallback||request.action==='play'&&!request.originalFallback.completeOnly)&&ctx.progressive?.()&&!wasLocal&&(request.action==='get'||request.action==='play');
   const downloadOptions=deliberate?(progressiveEnabled?{deliberate,startupFirst:true,onVerifiedFragment}:{deliberate}):undefined;
   const chunks=await ctx.download(asset.clipId,abort.signal,progress,!!bookmark||!!policy&&wasLocal&&request.action==='auto',downloadOptions);
   if(!stillValid()){
    if(queueOriginal()){clearFailedProgressive();say('Trying the original video…')}
    return;
   }
   if(request.action==='auto'&&deadlineExceeded())return;
   const bytes=chunks.reduce((n,x)=>n+x.byteLength,0),ms=Math.max(1,elapsed(start));if(!wasLocal)lastTransfer=`Last completed clip: ${(bytes/MIB).toFixed(2)} MiB of application payload in ${(ms/1000).toFixed(1)} seconds (about ${(bytes*8/ms/1000).toFixed(2)} Mbit/s). May include cached objects; this is not line capacity, total network traffic or a speed test.`;else lastTransfer=`Last completed clip: ${(bytes/MIB).toFixed(2)} MiB read from a local copy in ${(ms/1000).toFixed(1)} seconds. No network throughput measured.`;
   progressTransfer='';showTransfer();
   if(progressive&&!progressiveFailed&&current?.url===progressive.url){completeChunks=chunks;progressive.finish();if(request.action==='get')say('Clip ready. Press Play in the timeline.');return}
   if(request.action==='get'||progressiveFailed&&progressiveMounted||request.action==='auto'&&ctx.prepareOnly){if(request.action==='auto')consumed.add(c.clipId);say('Clip ready. Press Play in the timeline.');return}
   if(request.action==='auto'&&!request.replay&&ctx.beforeAutomaticPlay){
    // Delivery accounting ends at verified retrieval, before any presentation wait.
    if(reservationId!==undefined){if(begun)policy!.settle(reservationId,mono(),asset.totalBytes+asset.manifest.lengthBytes,false);else policy!.cancel(reservationId);reservationId=undefined}
    const timer=setTimeout(()=>{if(ready?.stamp===stamp&&ready.card.clipId===c.clipId){clearReady();schedule();notify()}},Math.max(0,c.expiresAtMs-now()));
    ready={request,card:c,signature,stamp,chunks,timer};
   }else mount(request,c,signature,stamp,chunks);
  }catch{
   const fallback=queueOriginal();
   clearFailedProgressive();
   if(fallback)say('Trying the original video…');
   else if(ctx.prepareOnly&&stillValid()&&request.action==='auto')deferPreparation(c.clipId,5000,'peer-transfer-failed');
   else if(stillValid()){
    if(request.action==='auto'&&request.resumable&&asset.clipId===c.clipId&&!request.fallbackTried&&!request.originalFallback)request.fallbackEligible=true;
    if(policy&&wasLocal&&request.action==='auto'&&!request.originalFallback&&!ctx.has(asset.clipId)){
     pending=request;automaticWait={clipId:c.clipId,reason:'local-copy-unavailable',retryAtMs:mono()+1000};
     if(!budgetTimer)budgetTimer=setTimeout(()=>{budgetTimer=undefined;schedule()},1000);
     say('Local copy unavailable; checking delivery again.')
    }else{
     if(policy&&request.action==='auto'&&!pending&&!request.originalFallback){pending=request;automaticWait={clipId:c.clipId,reason:'peer-transfer-failed',retryAtMs:mono()+5000};if(!budgetTimer)budgetTimer=setTimeout(()=>{budgetTimer=undefined;schedule()},5000)}
     else if(!policy||request.action!=='auto'||request.originalFallback)failed.set(c.clipId,momentAvailability(c.clipId));
     if(request.action!=='auto')manualFailed.add(c.clipId);
     reportFailure(request,'transfer');
     say(request.action==='auto'?'Highlight unavailable. Pictures and chat continue; choose a clip manually to retry.':'Clip could not be retrieved. Try again when a participant has it.')
    }
   }
  }
  finally{if(abort.signal.aborted&&pending?.originalFallback?.signature===signature)clearFailedProgressive();if(timeout&&request.resumable&&asset.clipId===c.clipId&&!request.fallbackTried&&!request.originalFallback)request.fallbackEligible=true;if(ctx.prepareOnly&&timeout&&stamp===epoch&&ctx.current()&&!suspended&&request.action==='auto'&&!pending&&card(c.clipId)){deferPreparation(c.clipId,5000,'transfer-timeout')}else if(policy&&timeout&&!request.originalFallback&&stamp===epoch&&ctx.current()&&!suspended&&request.action==='auto'&&!pending&&card(c.clipId)){pending=request;automaticWait={clipId:c.clipId,reason:timeoutReason==='probe'?'probe-timeout':'peer-transfer-failed',retryAtMs:mono()+5000};if(!budgetTimer)budgetTimer=setTimeout(()=>{budgetTimer=undefined;schedule()},5000)}if(reservationId!==undefined){if(begun)policy!.settle(reservationId,mono(),asset.totalBytes+asset.manifest.lengthBytes,false);else policy!.cancel(reservationId)}if(active?.abort===abort){clearTimeout(active.idleTimer);clearTimeout(active.totalTimer);clearTimeout(active.expiryTimer);active=undefined;progressTransfer='';showTransfer()}if(!pending&&!deferredGet&&deferredAuto){pending=deferredAuto;deferredAuto=undefined}notify();if(ctx.prepareOnly)observe();schedule()}})();
 }
 function reportFailure(request:Request,reason:'decode'|'transfer'|'unsupported'|'blocked'){if(request.action==='play'&&!request.failureReported){request.failureReported=true;ctx.playbackFailed?.(request.id,reason)}}
 function mount(request:Request,c:ClipCard,signature:string,stamp:number,chunks:Uint8Array[],offline=false,progressive?:NonNullable<ReturnType<typeof createClipProgressiveSource>>,previewValid?:()=>boolean){
   const assetIdentity=request.transfer?.manifest.sha256??c.manifest.sha256;
   const url=progressive?.url??URL.createObjectURL(new Blob(chunks as BlobPart[],{type:'video/mp4'}));if(!(offline?stamp===epoch&&!!ctx.localPlaybackCurrent?.()&&!!card(c.clipId):valid(stamp,c.clipId))||JSON.stringify(card(c.clipId))!==signature){URL.revokeObjectURL(url);return}
   if(request.replay&&!request.focused)replayConsumed.set(request.replay.id,request.replay.expiresAtMs);
   clearPlayer();if(video.paused===false){URL.revokeObjectURL(url);return}video.muted=true;const handlers:Array<[string,EventListener]>=[];
   const on=(name:string,fn:EventListener)=>{handlers.push([name,fn]);video.addEventListener(name,fn)};
   const owned=()=>current?.url===url&&(!previewValid||previewValid())&&(ctx.clickOnly?stamp===epoch&&!!ctx.localPlaybackCurrent?.()&&!!card(c.clipId):valid(stamp,c.clipId))&&JSON.stringify(card(c.clipId))===signature;
   // A mounted source may still be waiting for its first decoder or Play.
   // Only an already-started selection may remain paused through reconnect.
   const markPlayed=()=>{
    if(current?.url!==url||!owned()||current.played)return;
    current.played=true;
    lastPlayed.delete(c.clipId);
    lastPlayed.set(c.clipId,{parentSignature:c.signature,manifest:assetIdentity});
    if(lastPlayed.size>128)lastPlayed.delete(lastPlayed.keys().next().value!);
   };
   on('playing',()=>{if(video.currentSrc===url&&!video.paused)markPlayed()});
   on('ended',()=>{
    if(!owned()||!video.ended)return;
    const finish=()=>{
     if(ctx.clickOnly){
      for(const [key,position] of positions)if(position.post===c.clipId&&position.signature===c.signature)positions.delete(key);
      if(current)current.savePosition=undefined;
      ctx.viewingPosition?.(c.clipId,assetIdentity,video.duration,c.expiresAtMs,null);
     }
     ctx.programmeEnd?.(c.clipId,'ended');
     if(request.replay)replayConsumed.set(request.replay.id,request.replay.expiresAtMs);
     else consumed.add(c.clipId);
     if(request.action==='auto'){
      const key=request.presentation?'replay:'+request.presentation.id:'clip:'+c.clipId;
      completedFocus.set(key,{clipId:c.clipId,replayId:request.presentation?.id});
      lastEndedFocusKey=key;
      while(completedFocus.size>128){
       const oldest=completedFocus.keys().next().value!;
       completedFocus.delete(oldest);departedFocus.delete(oldest);
      }
     }
     blocked=false;if(active?.request===request)active.abort.abort();clearPlayer();
     if(request.action==='auto'&&!request.replay&&!(pending?.replay&&pending.replay.expiresAtMs>now())&&!(deferredAuto?.replay&&deferredAuto.replay.expiresAtMs>now()))ctx.onAutomaticEnd?.();
     say('Highlight finished.');observe();notify();schedule();
    };
    // Parking, hiding and their synchronous reflow form one owned layout.
    // The app guard still lets a preceding reader movement cancel following.
    if(request.action==='auto'&&ctx.layoutAutomaticEnd)ctx.layoutAutomaticEnd(finish);
    else finish();
   });
   on('pause',()=>{if(request.action!=='preview'&&owned()&&video.paused&&!suppressPause&&!video.ended){cancelPendingBookmarkPlay();current?.savePosition?.();if(ctx.programmePause?.())return;playAttempt++;paused=true;userPaused=true;say('Playback paused. Press Play this clip to continue.');notify()}});
   on('error',()=>{
    if(!owned()||!video.error)return;
    if(request.action==='preview'){clearPlayer();previewStatus={postId:c.clipId,assetHash:assetIdentity,state:'failed'};notify();return}
    // Only deliberate Play can restart playback after a decoder failure.
    // A progressive Get may try the original without starting the player.
    const wantsPlayback=request.action==='play'&&!userPaused&&!blocked&&ctx.canRecoverPlayback?.()!==false;
    if((wantsPlayback||request.action==='get')&&(video.error.code===3||video.error.code===4)){
     const localOnly=offline&&!ctx.current();
     const canRecover=()=>!pending&&owned()&&(localOnly||valid(stamp,c.clipId))&&(!request.replay||request.replay.expiresAtMs>now());
     const fallback=canRecover()?originalFallback(request,c,signature,localOnly,true):undefined;
     const asset=request.transfer??c;let next:ClipCard|undefined;
     if(fallback)next=c;
     else if(wantsPlayback&&canRecover()&&!request.originalFallback&&video.error.code===3&&!request.recoveryStage)next=asset;
     else if(wantsPlayback&&canRecover()&&!request.originalFallback&&request.recoveryStage!==2){
      try{
       const child=ctx.recoveryChild?.(c.clipId,asset,localOnly);
       if(child&&child.clipId!==asset.clipId&&child.manifest.sha256!==asset.manifest.sha256&&
          child.totalBytes+child.manifest.lengthBytes<asset.totalBytes+asset.manifest.lengthBytes&&
          (ctx.has(child.clipId)||!localOnly&&ctx.available(child.clipId)>0)&&
          (!ctx.representationCurrent||ctx.representationCurrent(c.clipId,child)))next=child;
      }catch{/* An unavailable optional copy ends recovery. */}
     }
     if(next){
      const recovery:Request=fallback??{...request,transfer:next,recoveryStage:next===asset?1:2,resumable:false,continuation:undefined};
      if(active?.request===request)active.abort.abort();
      if(!canRecover())return;
      clearPlayer();
      if(stamp!==epoch||pending)return;
      if(wantsPlayback){ctx.programmeSelect?.(c.clipId,'play');paused=false;blocked=false}
      if(stamp!==epoch||pending)return;
      say(fallback?'Trying the original video…':recovery.recoveryStage===1?'Trying the video again…':'Trying a smaller video copy…');notify();
      if(offline&&!ctx.current()){
       // Offline recovery can only read a fully verified local asset.
       if(!ctx.has(next.clipId)||!ctx.downloadVerifiedLocal){reportFailure(recovery,'decode');ctx.programmeEnd?.(c.clipId,'error');blocked=true;say('Clip could not play. Choose another clip or try again.');notify();return}
       const abort=new AbortController();active={request:recovery,abort,local:true};
       void ctx.downloadVerifiedLocal(c.clipId,next.clipId,abort.signal).then(parts=>{if(active?.abort===abort&&!abort.signal.aborted&&stamp===epoch&&ctx.localPlaybackCurrent?.()&&JSON.stringify(card(c.clipId))===signature&&(!ctx.representationCurrent||ctx.representationCurrent(c.clipId,next)))mount(recovery,c,signature,stamp,parts,true)},()=>{if(active?.abort===abort&&!abort.signal.aborted&&stamp===epoch){reportFailure(recovery,'transfer');ctx.programmeEnd?.(c.clipId,'error');blocked=true;say('Saved clip could not be read.');notify()}}).finally(()=>{if(active?.abort===abort)active=undefined;notify();schedule()});
      }else{pending=recovery;schedule()}
      return;
     }
    }
    if(progressive)progressive.close();
    reportFailure(request,video.error.code===3?'decode':video.error.code===4?'unsupported':'transfer');ctx.programmeEnd?.(c.clipId,'error');blocked=true;say('Clip could not play. Choose another clip or try again.');notify();
   });
   // Cards are presented only after this verified source reaches the native
   // decoder. Announcing or finishing a download does not make it playable.
   on('canplay',()=>{if(owned())notify()});
   const expiry=setTimeout(()=>{if(current?.url!==url||stamp!==epoch)return;if(request.action!=='preview'){ctx.programmeEnd?.(c.clipId,'error');consumed.add(c.clipId)}clearPlayer();say('Clip expired.');observe();notify();schedule()},Math.max(0,c.expiresAtMs-now()));
   current={id:c.clipId,signature:c.signature,asset:assetIdentity,transfer:request.transfer??c,origin:request.action==='auto'?'auto':'manual',replay:request.replay,presentation:request.presentation,url,played:false,expires:c.expiresAtMs,timer:expiry,handlers,promote:()=>{request.action='play';current?.restorePosition?.()},canPromote:owned,dispose:()=>progressive?.close(),isGet:()=>request.action==='get',isPreview:()=>request.action==='preview'};
   if(ctx.programmeReady&&request.action!=='preview'){let canPlay=false,track:ClipReadyProof['audioTrack']|undefined,delivered=false,inspecting=false;
    const deliver=()=>{
     if(delivered||request.action==='get'||!owned()||ctx.clickOnly&&!offline&&!ctx.current()||!canPlay||track===undefined||video.error||video.readyState<3||video.currentSrc!==url||video.getAttribute('src')!==url)return;
     if(request.action==='auto'){
      const key=request.presentation?'replay:'+request.presentation.id:'clip:'+request.id;
      if(!enabled||mode!=='highlights'||suspended||held||automaticHeld||manualHold||paused||blocked||userPaused||focusManaged&&focusKey!==key||request.replay&&request.replay.expiresAtMs<=now()||!request.replay&&ctx.beforeAutomaticPlay?.()===false)return;
     }
     if(request.action==='play'&&current?.positionReady&&!current.positionReady(deliver))return;
     const duration=Math.max(c.durationMs/1000,Number.isFinite(video.duration)&&video.duration>0?video.duration:0);if(!Number.isFinite(duration)||duration<=0||duration>180.25)return;
     delivered=true;ctx.onPlaybackStart?.();if(!owned())return;const token=ctx.programmeReady?.(c.clipId,current!.origin,{durationSeconds:duration,audioTrack:track});if(typeof token==='number'&&owned())current!.programmeToken=token;
    };
    current.deliver=deliver;current.progressiveReady=()=>!!progressive&&canPlay&&track!==undefined&&owned()&&!video.error;on('canplay',()=>{canPlay=true;if(progressive&&track===undefined&&!inspecting){inspecting=true;void inspectReadyAudio(chunks).then(value=>{if(owned()&&!delivered){track=value;deliver();notify()}})}deliver();notify()});if(!progressive)void inspectReadyAudio(chunks).then(value=>{track=value;deliver()});video.preload='auto';}
   if(ctx.clickOnly){
    const positionKey=JSON.stringify([c.clipId,assetIdentity]);
    const position=createMediaPositionLifecycle({
     media:video,on,current:owned,owned:()=>current?.url===url,
     manual:()=>request.action==='play'||request.action==='preview',
     durationMatches:()=>Number.isFinite(video.duration)&&Math.abs(video.duration-(request.transfer?.durationMs??c.durationMs)/1000)<=.25,
     read:()=>{const saved=positions.get(positionKey);return saved&&saved.signature===c.signature?saved.time:ctx.viewingPosition?.(c.clipId,assetIdentity,video.duration,c.expiresAtMs)},
     write:time=>{ctx.viewingPosition?.(c.clipId,assetIdentity,video.duration,c.expiresAtMs,time);positions.set(positionKey,{post:c.clipId,signature:c.signature,time});while(positions.size>128)positions.delete(positions.keys().next().value!)},
     waitForRead:ctx.waitForPosition,
    });
    current.savePosition=position.save;current.restorePosition=position.restore;
    current.positionReady=position.ready;current.disposePosition=position.dispose;
   }
   video.src=url;video.classList.remove('hidden');
   if(request.action==='preview'){current.positionReady?.(()=>{});notify();return}
   if(ctx.programmeReady){notify();return;}
   ctx.onPlaybackStart?.();
   try{const attempt=++playAttempt,playing=video.play();void Promise.resolve(playing).then(()=>{if(owned()&&attempt===playAttempt){markPlayed();paused=false;blocked=false;say('Playing clip.');notify()}},()=>{if(owned()&&attempt===playAttempt){reportFailure(request,'blocked');blocked=true;paused=true;say('Playback needs your permission. Press Play this clip to play this ready clip.');notify()}})}catch{if(owned()){reportFailure(request,'blocked');blocked=true;paused=true;say('Playback needs your permission. Press Play this clip to play this ready clip.')}}
 }
 function resume(){
  if(!ctx.current()&&!(ctx.clickOnly&&current&&ctx.localPlaybackCurrent?.()))return;cancelPendingBookmarkPlay();userPaused=false;if(!current){paused=false;blocked=false;observe();schedule();notify();return}if(!card(current.id))return;
  const owned=current,stamp=epoch,attempt=++playAttempt;paused=false;blocked=false;
  if(ctx.programmeResume){ctx.programmeResume();schedule();notify();return}
  // Called directly by the button handler, before any await or microtask.
  let play:Promise<void>;try{play=video.play()}catch{paused=true;blocked=true;say('Playback needs your permission. Press Play this clip to try again.');notify();return}
  void Promise.resolve(play).then(()=>{if(current===owned&&stamp===epoch&&attempt===playAttempt){say('Playing clip.');notify()}},()=>{if(current===owned&&stamp===epoch&&attempt===playAttempt){paused=true;blocked=true;say('Playback needs your permission. Press Play this clip to try again.');notify()}});
 }
 return {
  /** The viewer's eligibility for automatic preparation changed (a setting, or a new key moment). Queued or running automatic work for a post that is no longer eligible is dropped; a Get or Play the viewer asked for is never touched. */
  recheckAutomatic(){
   if(!ctx.prepareOnly||!ctx.automatic)return;
   const refused=(request:Request|undefined)=>{if(!request||request.action!=='auto')return false;const parent=card(request.id);return !!parent&&!ctx.automatic!(parent)};
   if(refused(pending))pending=undefined;if(refused(deferredAuto))deferredAuto=undefined;
   if(active&&!active.abort.signal.aborted&&refused(active.request)){active.abort.abort();progressTransfer='';showTransfer()}
   if(enabled&&mode==='highlights')observe();
  },
  /** Video bytes received from peers in this page, split by automatic preparation and the viewer's own requests. */
  receivedPeerBytes(){return {...peerBytes}},
  selectedVideoManifest(postId:string){
   if(current?.id===postId)return current.asset;
   const last=lastPlayed.get(postId),parent=card(postId);
   if(last&&parent&&parent.signature===last.parentSignature)return last.manifest;
   if(ready?.card.clipId===postId)return ready.request.transfer?.manifest.sha256??ready.card.manifest.sha256;
  },
  start(selected:Mode){lastPlayed.clear();focusManaged=false;focusKey=undefined;lastEndedFocusKey=undefined;completedFocus.clear();departedFocus.clear();manualHold=false;invalidate();newestAutomatic=-Infinity;enabled=true;mode=selected;suspended=false;paused=false;blocked=false;userPaused=false;seen=new Set();consumed=new Set();replayConsumed.clear();failed.clear();say(ctx.prepareOnly?'Preparing posts automatically. Choose Play to watch.':selected==='highlights'?'Watching the latest highlights automatically.':'Pictures are on; choose clips in the timeline.');observe();notify()},
  stop(){lastPlayed.clear();if(preparationRetryTimer!==undefined)clearTimeout(preparationRetryTimer);preparationRetryTimer=undefined;preparationRetry.clear();lastPreparationDeferralReason=undefined;ctx.discardResume?.();focusManaged=false;focusKey=undefined;lastEndedFocusKey=undefined;completedFocus.clear();departedFocus.clear();manualHold=false;invalidate();enabled=false;suspended=false;held=false;preservingAudioHold=false;paused=false;blocked=false;userPaused=true;seen.clear();consumed.clear();replayConsumed.clear();failed.clear();say('Automatic viewing is off.');notify()},
  suspend(){
   clearPendingBookmarkPlay();
   const pausedPlayback=current?.played&&video.paused&&!video.ended&&!video.error;
   if(ctx.clickOnly&&current?.canPromote()&&(ctx.canContinueLocal?.()||pausedPlayback)){suspended=true;clearReady();if(active){markClipReconnect(active.abort.signal);active.abort.abort()}pending=undefined;deferredGet=undefined;deferredAuto=undefined;if(budgetTimer)clearTimeout(budgetTimer);budgetTimer=undefined;notify();return}
   // Preserve an explicit queued choice ahead of interrupted work. Automatic
   // discovery after reconnect may not replace a person's Play or Get request.
   const manual=[pending,active?.request,ready?.request].find(request=>request&&request.action!=='auto');
   const retained=ctx.clickOnly?undefined:manual?{...manual}:pending?.replay?pending:active?.request.replay?active.request:pending?.resumable?pending:active?.request.resumable?active.request:current?.replay?{id:current.id,action:'auto' as const,replay:current.replay,presentation:current.presentation}:undefined;for(const queued of [pending,deferredAuto])if(queued?.action==='auto'&&!queued.replay)seen.delete(queued.id);const interrupted=current?.id||active?.request.id||ready?.request.id||pending?.id;if(interrupted&&!consumed.has(interrupted))seen.delete(interrupted);const latest=deferredAuto||(pending?.id!==retained?.id&&pending?.action==='auto'?pending:undefined);suspended=true;focusKey=undefined;invalidate(true);if(retained&&card(retained.id)&&(!retained.replay||retained.replay.expiresAtMs>now())){pending=retained;if(latest&&latest.id!==retained.id)deferredAuto=latest;}say(CLIP_ROOM_WAIT);notify()},
  reattach(){const wasSuspended=suspended,retained=current;suspended=false;if(enabled){say(ctx.prepareOnly?'Reconnected. Choose a post to play.':paused?'Reconnected. Playback is paused; choose a clip to resume.':'Reconnected. Watching for highlights.');observe()}if(wasSuspended&&retained&&current===retained&&retained.played&&video.paused&&!video.ended&&!video.error&&retained.canPromote())ctx.onRetainedPausedReconnect?.();if(pending)schedule();notify()},
  setHeld(value:boolean,preserveAutomatic=false){
   if(held===value){
    if(value&&preservingAudioHold&&!preserveAutomatic){
     // An explicit audio choice supersedes an existing automatic interlude.
     // Discard even a partial transfer whose aborted operation has drained.
     const manual=[pending,active?.request].find(request=>request&&request.action!=='auto');
     preservingAudioHold=false;ctx.discardResume?.();for(const item of ctx.cards())if(item.expiresAtMs>now())seen.add(item.clipId);invalidate();if(manual&&card(manual.id))pending=manual;
     say('Automatic video waits while you listen to the selected audio clip.');notify();
    }
    return;
   }
   held=value;preservingAudioHold=value&&preserveAutomatic;
   if(value){
    // An automatic audio interlude must not erase the next automatic video.
    // Explicit audio choices keep the existing cancellation semantics.
    const interruptedAuto=active?.request.action==='auto'?active.request:ready?.request.action==='auto'?ready.request:undefined;
    const retained=preserveAutomatic?(interruptedAuto?.resumable?interruptedAuto:pending?.action==='auto'?pending:interruptedAuto):undefined;
    const later=preserveAutomatic?(deferredAuto||(pending?.action==='auto'&&pending.id!==retained?.id?pending:undefined)):undefined;
    const heldActive=active;if(preserveAutomatic&&heldActive&&heldActive.request===retained&&retained?.resumable&&!heldActive.abort.signal.aborted)markAudioSafetyHold(heldActive.abort.signal);
    for(const queued of [pending,deferredAuto])if(queued?.action==='auto'&&!queued.replay&&queued.id!==retained?.id&&queued.id!==later?.id)seen.delete(queued.id);
    const interrupted=current?.id||active?.request.id||ready?.request.id;if(interrupted&&!consumed.has(interrupted)&&interrupted!==retained?.id&&interrupted!==later?.id)seen.delete(interrupted);
    invalidate();if(retained&&card(retained.id)&&(!retained.replay||retained.replay.expiresAtMs>now())){pending=retained;if(later&&later.id!==retained.id&&card(later.id))deferredAuto=later}
    say('Automatic video waits while you listen to the selected audio clip.');
   }else{observe();schedule()}
   notify();
  },
  /** Two things can make automatic highlights wait: live sound in trouble, and the live picture working. */
  setAutomaticHeld(wait:boolean,reason:'sound'|'picture'='sound'){
   const soundBegan=ctx.prepareOnly&&reason==='sound'&&wait&&!holds.sound;
   holds[reason]=wait;const value=holds.sound||holds.picture;
   if(automaticHeld===value&&!soundBegan)return;automaticHeld=value;
   if(value){
    // Picture pressure stops new preparation. The peer engine paces an
    // admitted preparation and keeps its checked pieces across the wait.
    if((!ctx.prepareOnly||holds.sound)&&active?.request.action==='auto'&&!active.local){
     // One bounded continuation may follow an actual audio-safety interrupt.
     // It stays attached to this exact request and still needs healthy audio,
     // origin settlement, a retained charge and the original probe deadlines.
     const interrupted=active;
     if(interrupted.request.transfer?.clipId===interrupted.request.id&&!interrupted.request.fallbackTried)interrupted.request.fallbackEligible=true;
     const continuation=!interrupted.abort.signal.aborted&&interrupted.reservationId!==undefined?ctx.delivery?.().offerVideoContinuation(interrupted.reservationId,mono(),interrupted.request.id):undefined;
     if(continuation)interrupted.request.continuation=continuation;
     if(interrupted.request.resumable&&(!pending||pending.action==='auto')){if(pending&&pending.id!==interrupted.request.id)deferredAuto=pending;pending=interrupted.request}else if(!pending)pending=interrupted.request;
     if(!interrupted.abort.signal.aborted)markAudioSafetyHold(interrupted.abort.signal);interrupted.abort.abort()
    }
    schedule();
   }else{if(automaticWait?.reason==='live-audio-critical')automaticWait=undefined;observe();schedule()}
   notify();
  },
  focus(id:string|undefined,presentation?:ReplayCue,deliberate=true){
   if(!enabled||mode!=='highlights'||suspended||!ctx.current()||manualHold||userPaused||pendingBookmarkPlay||current?.origin==='manual'||active&&active.request.action!=='auto'||pending&&pending.action!=='auto')return;
   if(presentation&&(!id||presentation.clipId!==id||typeof presentation.id!=='string'||!presentation.id||presentation.id.length>256||!Number.isSafeInteger(presentation.issuedAtMs)||!Number.isSafeInteger(presentation.expiresAtMs)||presentation.issuedAtMs>now()+60000||presentation.expiresAtMs<=now()||presentation.expiresAtMs<=presentation.issuedAtMs||presentation.expiresAtMs-presentation.issuedAtMs>300000))return;
   for(const [replayId,expiry] of replayConsumed)if(expiry<=now())replayConsumed.delete(replayId);
   const key=id?(presentation?'replay:'+presentation.id:'clip:'+id):undefined;
   if(focusManaged&&focusKey===key)return;
   if(deliberate&&focusManaged&&focusKey&&completedFocus.has(focusKey))departedFocus.add(focusKey);
   if(deliberate&&key&&departedFocus.has(key)){
    const item=completedFocus.get(key);
    if(item&&item.clipId===id){if(item.replayId)replayConsumed.delete(item.replayId);else consumed.delete(item.clipId);completedFocus.delete(key);departedFocus.delete(key);if(lastEndedFocusKey===key)lastEndedFocusKey=undefined}
   }
   const matchesCurrent=current?.origin==='auto'&&current.id===id&&current.presentation?.id===presentation?.id;
   const matchesActive=active?.request.action==='auto'&&active.request.id===id&&active.request.presentation?.id===presentation?.id;
   const matchesReady=ready?.request.action==='auto'&&ready.request.id===id&&ready.request.presentation?.id===presentation?.id;
   // A passive layout change may queue a later card, but cannot discard an
   // admitted transfer or verified ready item. Explicit navigation still wins.
   const ongoing=active?.request.action==='auto'&&!active.abort.signal.aborted?active.request:ready?.request.action==='auto'?ready.request:undefined;
   if(!deliberate&&id&&ongoing&&!matchesActive&&!matchesReady){
    focusManaged=true;focusKey=key;
    const candidate=card(id),queued=pending?.action==='auto'&&!pending.replay?card(pending.id):undefined;
    if(candidate&&!presentation&&!consumed.has(id)&&(!pending||pending.action==='auto'&&!pending.replay)&&(!queued||issued(candidate)>=issued(queued)))pending={id,action:'auto'};
    notify();return;
   }
   if(id&&(matchesCurrent||matchesActive||matchesReady)){focusManaged=true;focusKey=key;if(deliberate){if(pending?.action==='auto')pending=undefined;deferredAuto=undefined}if(matchesReady||matchesCurrent)schedule();return}
   // A passive layout observation of the same queued presentation is not a
   // new selection. Preserve its bounded continuation through the audio hold.
   if(!deliberate&&id&&pending?.action==='auto'&&pending.continuation&&pending.id===id&&pending.presentation?.id===presentation?.id){focusManaged=true;focusKey=key;schedule();return}
   // A layout may adopt the just-ended player after its end callback. That
   // observation is not a new choice and must not discard the next clip.
   if(!deliberate&&key&&key===lastEndedFocusKey){focusManaged=true;focusKey=key;return}
   focusManaged=true;focusKey=key;
   // Leaving the visible card is not an instruction to discard useful media.
   // Keep its source, position and any retrieval until another card actually
   // wins focus (or an explicit action ends it). The focus controller still
   // records the departure, so an offscreen ready clip cannot start and a
   // completed clip can be replayed after a deliberate return.
   if(!id){notify();return}
   const previous=current?.origin==='auto'?current.id:undefined;
   if(previous){if(current?.replay)replayConsumed.delete(current.replay.id);ctx.programmeEnd?.(previous,'ended')}
   const continuation=deliberate&&active?.request.action==='auto'&&id!==active.request.id&&!active.abort.signal.aborted&&active.reservationId!==undefined?ctx.delivery?.().offerVideoContinuation(active.reservationId,mono(),id):undefined;
   invalidate();
   if(id&&card(id)&&(!presentation&&!consumed.has(id)||presentation&&presentation.clipId===id&&presentation.expiresAtMs>now()&&replayConsumed.size<128&&!replayConsumed.has(presentation.id))){pending={id,action:'auto',...(continuation?{continuation}:{}),...(presentation?{replay:{...presentation},presentation:{...presentation},focused:true}:{})};say('Preparing the video in view…')}
   schedule();notify();
  },
  // Leaving scroll focus is navigation, not a new playback permission. Keep
  // every existing owner and intent; reoffer only the newest eligible card
  // that was observed while focus was managing selection.
  followLatest(){
   if(!focusManaged){schedule();return}
   if(focusKey&&completedFocus.has(focusKey))departedFocus.add(focusKey);
   focusManaged=false;focusKey=undefined;
   if(enabled&&mode==='highlights'&&!suspended&&ctx.current()){
    const eligible=ctx.cards().filter(c=>c.expiresAtMs>now()&&!consumed.has(c.clipId)&&(!failed.has(c.clipId)||momentAvailability(c.clipId)!==failed.get(c.clipId)));
    const latest=eligible.reduce<ClipCard|undefined>((best,c)=>!best||issued(c)>=issued(best)?c:best,undefined);
    if(latest&&issued(latest)>=newestAutomatic&&![current?.id,active?.request.id,ready?.request.id,pending?.id,deferredAuto?.id].includes(latest.clipId))seen.delete(latest.clipId);
    observe();
   }
   notify();
  },
  get focusManaged(){return focusManaged},
  get lastEndedFocusKey(){return lastEndedFocusKey},
  canTakeManualControl(id:string,url:string){return !!current&&current.id===id&&current.url===url&&video.getAttribute('src')===url&&current.canPromote()},
  restorePosition(){current?.restorePosition?.()},
  takeManualControl(id:string,url:string){if(!current||current.id!==id||current.url!==url||video.getAttribute('src')!==url||!current.canPromote())return false;if(clearPendingBookmarkPlay())schedule();current.origin='manual';current.promote();manualHold=true;return true},
  holdAutomaticForManual(){cancelPendingBookmarkPlay();manualHold=true},
  releaseManualHold(){manualHold=false;observe();schedule()},
  debugSnapshot(){
   const summarize=(r:Request|undefined)=>r?{clipId:r.id,action:r.action,replay:!!r.replay,...(r.transfer?{transferClipId:r.transfer.clipId}: {})}:null;
   return {enabled,mode,suspended,held,automaticHeld,manualHold,paused,blocked,userPaused,manualIntent:manualHold||userPaused||current?.origin==='manual'&&!current.isPreview?.()||!!(active&&active.request.action!=='auto')||!!(pending&&pending.action!=='auto')||!!pendingBookmarkPlay,ownership:current&&!current.isPreview?.()?{origin:current.origin,clipId:current.id,phase:'playing' as const}:active?{origin:active.request.action==='auto'?'auto' as const:'manual' as const,clipId:active.request.id,phase:'fetching' as const}:null,pending:summarize(pending),deferredAuto:summarize(deferredAuto),active:active?{...summarize(active.request)!,local:active.local,aborted:active.abort.signal.aborted}:null,ready:ready?{clipId:ready.request.id,action:ready.request.action}:null,current:current?{clipId:current.id,origin:current.origin}:null,automaticWait:pending?.action==='auto'&&pending.id===automaticWait?.clipId?{clipId:automaticWait.clipId,reason:automaticWait.reason,retryAtMs:Number.isFinite(automaticWait.retryAtMs)?automaticWait.retryAtMs:null}:null,preparationDeferredCount:[...preparationRetry.values()].filter(at=>at>now()).length,lastPreparationDeferralReason,seenCount:seen.size,consumedCount:consumed.size,failedCount:failed.size,scheduled};
  },
  get held(){return held},
  request, cancelPendingBookmarkPlay, restorePausedLocal, replay, resume, observe, wakeAutomatic(){schedule()}, get readyAutomatic(){return !!ready}, clearTransfer(){progressTransfer='';lastTransfer='';showTransfer()},
  cancelGet(){
   const fetching=active?.request.action==='get'&&!active.abort.signal.aborted?active:undefined;
   const queued=pending?.action==='get'?pending:undefined, later=deferredGet;
   if(!fetching&&!queued&&!later&&!clearPendingBookmarkPlay())return false;
   // Cancellation must not immediately rediscover the same post as automatic
   // preparation; a later explicit Get remains available.
   for(const item of [fetching?.request,queued,later])if(item)consumed.add(item.id);
   if(queued)pending=undefined;deferredGet=undefined;
   if(fetching){fetching.abort.abort();if(current?.id===fetching.request.id&&current.isGet?.())clearPlayer();progressTransfer='';showTransfer()}
   say('Download cancelled.');notify();schedule();return true;
  },
  progressiveReady(id:string){return !!current&&current.id===id&&!!current.progressiveReady?.()},
  /** Share of a chosen video verified so far, while it is being prepared. */
  manualGetProgress(id:string){return active?.request.id===id&&active.request.action!=='auto'&&!active.abort.signal.aborted?active.fraction:undefined},
  /** The last deliberate attempt to get this video gave up. Cleared by trying again or by the video arriving. */
  manualGetFailed(id:string){if(manualFailed.has(id)&&ctx.has(id))manualFailed.delete(id);return manualFailed.has(id)},
  manualGetState(id:string){if(pendingBookmarkPlay?.id===id||pending?.id===id&&pending.action!=='auto'||deferredGet?.id===id)return 'queued' as const;if(active?.request.id===id&&active.request.action!=='auto'&&!active.abort.signal.aborted)return 'preparing' as const;return undefined},
  get selection(){const selected=current||active?.request;return selected?{clipId:selected.id,...(selected.presentation?{replayId:selected.presentation.id,replayIssuedAtMs:selected.presentation.issuedAtMs}:{})}:undefined},
  // Preparation is a transfer, not a request to display a player. Keep it
  // in selection for transfer ownership, but only present deliberate playback.
  get playbackSelection(){const selected=(current&&!current.isGet?.()?current:undefined)||((active?.request.action==='play')?active.request:undefined);return selected?{clipId:selected.id,...(selected.presentation?{replayId:selected.presentation.id,replayIssuedAtMs:selected.presentation.issuedAtMs}:{})}:undefined},
  canPresent(id:string){return !!current&&current.id===id&&current.canPromote()&&!video.error&&video.readyState>=3&&video.getAttribute('src')===current.url&&video.currentSrc===current.url&&Number.isFinite(video.duration)&&video.duration>0},
  get automaticWait(){return pending?.action==='auto'&&pending.id===automaticWait?.clipId?automaticWait:undefined},
  get pausedPreviewPost(){return current?.isPreview?.()?current.id:undefined},
  get pausedPreviewStatus(){return previewStatus},
  get ownership(){const selected=current&&!current.isPreview?.()?{origin:current.origin,clipId:current.id,phase:'playing' as const}:active?{origin:active.request.action==='auto'?'auto' as const:'manual' as const,clipId:active.request.id,phase:'fetching' as const}:undefined;return selected},
  get hasManualIntent(){return manualHold||userPaused||current?.origin==='manual'&&!current.isPreview?.()||!!(active&&active.request.action!=='auto')||!!(pending&&pending.action!=='auto')||!!pendingBookmarkPlay},
  get userPaused(){return userPaused},
  get enabled(){return enabled},get mode(){return mode},get busy(){return !!active},get canResume(){return (paused||blocked)&&(!!current||enabled&&!suspended)},get suspended(){return suspended}
 };
}

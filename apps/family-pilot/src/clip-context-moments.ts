import {sameScoreTransition, scoreWatchCall, type ScoreWatchChange, type ScoreWatchCut} from './score-watch';
import {createAdjacentScoreCue} from './adjacent-score-cue';
import {SCORE_HIGHLIGHT_LIFETIME_MS, type ScoreClipOutcome} from './score-highlight-delivery';
import type {PendingClipCaption} from './clip-room';
import {createClipMoments, type MomentTranscript} from './clip-moments';
import {CONTEXT_PADDING_MS, planBaselineWindow, planContextWindow, type CaptureMediaClock} from './clip-window-plan';
import {remuxClipWindow, refusedPacketTime, soundTimingRefused, goalCheckProblem} from './clip-window-source';
import {sourceWindowContains,type SourceInterval} from './clip-window-coverage';
import {planLiveGoal,type LiveCut,type LiveGoalSource} from './live-goal-window';
import {roundElapsed, type RoundClock} from './clip-clock';
import {MOMENT_DRAFT_MS, ROUTINE_PACING, createClipPublicationBudget} from './clip-policy';
import {momentSpeechHint,type SpeechHint,type SpokenLine} from './moment-speech-hint';
import {pictureGoalCaption, matchNoteMarker, clipSceneCaption, clipScoreChangeCaption, SCORE_CHANGE_CAPTION, SCORE_CHANGE_NOTE_MARKER, validClipScoreTransition, type ClipScoreTransition} from './clip-presentation';
import {ownCaptureTracks} from './capture-lifetime';
import type {MediaInput, Publisher} from './contracts';
import type {TranscriptEvent} from './transcript-event-selection';
import type {ExperimentalAudioRemux} from './experimental-audio';
import type {AudioSample} from 'mediabunny';
import {randomKey} from './authority';
import type {SceneObservation} from './drama-scene';

type Base = Parameters<typeof createClipMoments>[0];
type Hint = SpeechHint | 'excitement' | 'scoreboard' | 'detected goal' | 'score watch' | 'scene';
export type CaptureRecording = {recordingId:string; sourceMonoMs:number; originEarliestMonoMs:number; originLatestMonoMs?:number};
export type ClipLocalContext = {pictureOnly?:true; recordingId?:string; cueMediaStartMs:number; cueMediaEndMs:number; sourceStartMs:number; sourceEndMs:number; coverage:'complete'|'partial'; hint?:Hint; eventCurrent?:()=>boolean; event?:TranscriptEvent; captionCommitted?:()=>void; positionCurrent?:()=>boolean; scoreCaption?:()=>PendingClipCaption|undefined};
type ExportResult = Awaited<ReturnType<typeof remuxClipWindow>>;
type CheckedExport = ExportResult & {live?:LiveCut};
type RecordPicture=(stream:MediaStream,options:Parameters<Base['publisher']>[1],selection:AbortSignal,draft?:boolean)=>Promise<Publisher>;
type Dependencies = Omit<Base,'publish'|'choose'|'publisher'> & {
  publisher:RecordPicture;
  choose:(signal:AbortSignal)=>Promise<MediaStream>;
  publish:(caption:string, objects:MediaInput[], duration:number, signal:AbortSignal, context?:ClipLocalContext, stillCurrent?:()=>boolean)=>Promise<unknown>;
  captureAccepted?:(stream:MediaStream)=>void;
  /** What to say while the source is being chosen and when it ends; a shared camera words these differently (ADR-134). */
  captureWords?:()=>{choosing:string;ended:string};
  retainedFragment?:()=>void;
  retainEditorContext?:()=>boolean;
  retainScoreContext?:()=>boolean;
  liveGoalSource?:(selection:AbortSignal)=>LiveGoalSource|undefined;
  fusedGoals?:()=>boolean;
  /** False when words such as "goal" or "penalty" are not cues, as in a film or drama (ADR-080). Sound and the Editor still cut clips. */
  spokenCues?:()=>boolean;
  eventPadding?:(startMonoMs:number,endMonoMs:number)=>{beforeMs:number;afterMs:number}|undefined;
  captureEnded?:(kind:'video'|'error')=>void;
  captureEarliest?:(stream:MediaStream)=>number|undefined;
  recordingStarted?:(recording:CaptureRecording)=>ExperimentalAudioRemux|undefined;
  recordingAudioSample?:(recordingId:string,sample:AudioSample)=>void;
  recordingClock?:(recording:CaptureRecording & {originLatestMonoMs:number})=>void;
  recordingEnded?:(recordingId:string,reason:'ended'|'error')=>void;
  /** Injectable only to make lifecycle and failure behavior independently testable. */
  remux?:typeof remuxClipWindow;
};
type Cue = {interval:SourceInterval; received:RoundClock; deferred?:boolean} & (
  {hint:SpeechHint|'excitement'} |
  {hint:'scene'; scene:SceneObservation; stillEnabled:()=>boolean} |
  {hint:'detected goal';commentaryOnly?:boolean;described?:boolean;followUp?:boolean;watch?:ScoreWatchCut;screen?:{score:ClipScoreTransition;span:SourceInterval}} |
  {hint:'scoreboard'; selection:SourceInterval; evidence:SourceInterval; firstChangedMonoMs:number; stillEnabled:()=>boolean; score?:ClipScoreTransition; outcome?:ScoreClipOutcome;
    tail?:{lastOldMs:number;deadlineMonoMs:number}}
);
type ScoreCue = Extract<Cue,{hint:'scoreboard'}>;
type Job = {objects:readonly MediaInput[]; cue?:Cue; event?:{value:TranscriptEvent;current:()=>boolean;major:boolean}; coverage:'complete'|'partial'; requested:SourceInterval; cueStart:number; cueEnd:number; at:RoundClock};
type Session = {
  exportState?:'verified'|'missed';
  liveInput?:MediaInput[];
  sourceNote:string; abort:AbortController; picture:AbortController; childAbort:AbortController; master?:MediaStream; releaseMaster?:()=>void;
  child?:MediaStream; releaseChild?:()=>void; publisher?:Publisher; publisherOperation?:Promise<void>;
  listeners:Array<()=>void>; captureEarliest?:number; source?:RoundClock; earliest?:number; clock?:CaptureMediaClock;
  ring:MediaInput[]; cues:Cue[]; ids:Map<string,number>; adjacentScore:ReturnType<typeof createAdjacentScoreCue>; lastLine?:SpokenLine; timer?:ReturnType<typeof setTimeout>;
  queue:Job[]; pendingEvent?:{value:TranscriptEvent;current:()=>boolean;major:boolean;key:string;received:RoundClock}; pinned?:Job; output?:MediaInput[]; workOperation?:Promise<void>; baselineDone:boolean; lastSelection:RoundClock;
  recording?:CaptureRecording; audioTap?:ExperimentalAudioRemux; recordingRetired?:boolean; suspended?:boolean; suspendOperation?:Promise<void>;
  shared:Array<{cue?:SourceInterval; source:SourceInterval; scoreboard?:boolean; dismissal?:boolean; goal?:boolean; transition?:ClipScoreTransition; scene?:boolean; editor?:boolean}>;
  fallback?:ReturnType<typeof createClipMoments>; fallbackRestarts:RoundClock[]; fallbackEndTimer?:ReturnType<typeof setTimeout>; fallbackSourceOffsetMs?:number; nativeVideoFallback?:boolean;
  transitioning:boolean; transitionGeneration:number; baselineRefusal?:'budget'|'missing';
};
const LOCAL_LIMIT=6*1024*1024, RING_MS=60000, LONG_RING_MS=90000, FRAGMENTS=64, MAX_CUES=2;
const GOAL_PADDING={beforeMs:14_000,afterMs:11_000};
const GOAL_FOLLOW_UP_PADDING={beforeMs:24_000,afterMs:5_000};
const SCORE_CHANGE_LEAD_MS=12_000, SCORE_CHANGE_MIN_LEAD_MS=5_000;
const SCORE_CHANGE_MAX_UNSEALED_MS=4_000, SCORE_CHANGE_SEAL_WAIT_MS=6_000;
const SCORE_CHANGE_PADDING={beforeMs:0,afterMs:2_000};
// A second of alignment margin lets independently phased two-second
// fragments include the move and still fit below the 39 second input cap.
const SCORE_PLAY_LEAD_MS=29_000, SCORE_PLAY_PADDING={beforeMs:4_000,afterMs:2_000};
const SCENE_PADDING={beforeMs:7_000,afterMs:6_000};
const FALLBACK_RESTART_LIMIT=3, FALLBACK_RESTART_WINDOW_MS=60000, FALLBACK_SETTLE_LIMIT_MS=15000, FALLBACK_COOLDOWN_MS=60000;
function end(o:MediaInput){return o.mediaStartMs+o.durationMs}
function release(stream:MediaStream){for(const track of stream.getTracks())track.stop()}

/** The capture and its settings use the same one-line source-note limit. */
export function validateSourceNote(note:string){
  const trimmed=note.trim();
  if(trimmed.length>71 || /[\r\n]/.test(trimmed))throw Error('Source note must be 71 characters or fewer on one line.');
  return trimmed;
}

/** Encode a sharer note in the existing signed caption without changing the wire schema. */
export function sourceNoteCaption(note:string, automaticCaption:string){
  if(!note)return automaticCaption;
  if(note.length>71 || /[\r\n]/.test(note))throw Error('Invalid source note');
  const match=/^Recorded moment · (?:about )?(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}):\d{2}(?:\.\d{3})?Z.*?( · partial (?:clip|context))?$/.exec(automaticCaption);
  if(!match)throw Error('Automatic caption unavailable');
  const possible=/ · (?:Selected from programme commentary|Audio suggests a possible moment|Possible goal detected|audio hint: )/.test(automaticCaption);
  const marker=matchNoteMarker(automaticCaption);
  const scoreChange=automaticCaption.includes(SCORE_CHANGE_CAPTION);
  const caption=`${match[1]}Z${match[2]?' · partial':''}${marker??(possible?' · possible':'')}${scoreChange?SCORE_CHANGE_NOTE_MARKER:''} · Source: ${note}`;
  if(caption.length>120)throw Error('Source note does not fit');
  return caption;
}

/** Continuous capture and a bounded local, keyframe-aligned context ring. */
export function createClipContextMoments(deps:Dependencies) {
  const now=deps.now || (()=>({mono:performance.now(),wall:Date.now()}));
  const set=deps.setTimer || ((fn,delay)=>setTimeout(fn,delay));
  const clear=deps.clearTimer || (id=>clearTimeout(id));
  const remux=deps.remux || remuxClipWindow;
  let run:Session|undefined, picker=false, publishing=false, exporting=false, closing=0;
  let detachedBytes=0;
  const pacing=deps.pacing??ROUTINE_PACING;
  const adBreak=()=>{try{return pacing.suppressed?.()===true}catch{return false}};
  const blocked=(start:number,end:number)=>{try{return pacing.blocked?.(start,end)===true}catch{return true}};
  const retiredFallbacks:Array<ReturnType<typeof createClipMoments>>=[];

  const say=(message:string)=>{try{deps.changed(message)}catch{/* UI is an observer */}};
  const sourceChoosing=()=>{try{return deps.captureWords?.().choosing??'Choose a tab or screen. Sharing stays active until you stop.'}catch{return 'Choose a tab or screen. Sharing stays active until you stop.'}};
  const sourceEnded=()=>{try{return deps.captureWords?.().ended??'Browser sharing ended. Choose the tab again to resume sharing.'}catch{return 'Browser sharing ended. Choose the tab again to resume sharing.'}};
  const source=(value:Parameters<NonNullable<Base['sourceChanged']>>[0])=>{try{deps.sourceChanged?.(value)}catch{/* observer */}};
  const budget=createClipPublicationBudget(pacing,now);
  const spokenCue=(cue:Cue)=>cue.hint!=='scoreboard'&&cue.hint!=='excitement'&&cue.hint!=='scene';
  const spokenJob=(job:Job)=>!!job.event||!!job.cue&&spokenCue(job.cue);
  const lowJob=(job:Job)=>!job.event&&(!job.cue||job.cue.hint==='excitement'||job.cue.hint==='scene'||
    deps.fusedGoals?.()===true&&job.cue.hint!=='detected goal'&&job.cue.hint!=='scoreboard');
  const watchJob=(job:Job)=>job.cue?.hint==='detected goal'&&!!job.cue.watch;
  const describedJob=(job:Job)=>job.cue?.hint==='detected goal'&&!!job.cue.described;
  const goalJob=(job:Job)=>job.cue?.hint==='detected goal'||pacing.keepRoomForGoals===true&&job.cue?.hint==='goal';
  const recoverableGoal=(job:Job)=>goalJob(job)||job.cue?.hint==='scoreboard'&&!!job.cue.score;
  // Outside football a confirmed title or the Editor's top key moment may use the reserved slot.
  const majorScene=(scene:SceneObservation)=>pacing.keepRoomForGoals===true&&!deps.fusedGoals?.()&&scene.kind==='title';
  const ordinaryJob=(job:Job)=>pacing.keepRoomForGoals===true
    ? !(goalJob(job)||job.cue?.hint==='scoreboard'||job.event?.major||(job.cue?.hint==='scene'&&majorScene(job.cue.scene)))
    : lowJob(job);
  const valid=(r:Session)=>run===r&&!r.abort.signal.aborted&&deps.current();
  // Logical union of retained MediaInput payloads. This is not peak browser,
  // encoder or remuxer allocation, which is accounted for separately.
  const retained=(r:Session,ring=r.ring)=>{
    const unique=new Set<MediaInput>([...ring,...r.queue.flatMap(j=>j.objects),...(r.pinned?.objects||[]),...(r.liveInput||[]),...(r.output||[])]);
    return [...unique].reduce((sum,o)=>sum+o.bytes.byteLength,0);
  };
  function schedule(r:Session,delay=500){
    if(!valid(r))return;
    if(r.timer!==undefined)clear(r.timer);
    r.timer=set(()=>{r.timer=undefined;wake()},Math.max(1,delay));
  }
  const ringDuration=()=>deps.retainScoreContext?.()||deps.retainEditorContext?.()?LONG_RING_MS:RING_MS;
  function evict(r:Session,additional=0){
    const ringMs=ringDuration();
    while(r.ring.length>1 && (retained(r)+additional>LOCAL_LIMIT || r.ring.length>FRAGMENTS+1 || end(r.ring.at(-1)!)-r.ring[1].mediaStartMs>ringMs)) r.ring.splice(1,1);
    return retained(r)+additional<=LOCAL_LIMIT;
  }
  function retireRecording(r:Session,reason:'ended'|'error'){
    if(!r.recording||r.recordingRetired)return;
    r.recordingRetired=true;
    const tap=r.audioTap;r.audioTap=undefined;
    try{tap?.cancel()}catch{/* Tap cleanup must not prevent capture cleanup. */}
    try{deps.recordingEnded?.(r.recording.recordingId,reason)}catch{/* Observer */}
  }
  function stop(message='Automatic moments stopped.'){
    const r=run;if(!r)return;run=undefined;
    if(r.timer!==undefined)clear(r.timer);
    if(r.fallbackEndTimer!==undefined)clear(r.fallbackEndTimer);
    retireRecording(r,'ended');
    r.abort.abort();r.picture.abort();r.childAbort.abort();
    if(r.fallback){r.fallback.stop();retiredFallbacks.push(r.fallback)}
    for(const remove of r.listeners)remove();
    r.releaseChild?.();r.releaseMaster?.();source(undefined);
    detachedBytes=retained(r);r.ring=[];r.cues=[];r.queue=[];r.pendingEvent=undefined;
    if(r.publisher){
      const p=r.publisher;r.publisher=undefined;closing++;
      void p.stop().catch(()=>{}).finally(()=>{closing--;if(!exporting&&!publishing)detachedBytes=0});
    }
    say(message);
  }
  function fallback(r:Session,reason:string){
    if(!valid(r)||r.transitioning||r.fallback)return;
    if(reason==='Video capture fell more than 5 seconds behind.')r.nativeVideoFallback=true;
    r.transitioning=true;const transition=++r.transitionGeneration;retireRecording(r,'error');r.childAbort.abort();r.releaseChild?.();r.ring=[];r.cues=[];r.queue=[];r.pendingEvent=undefined;
    say(`${reason} Switching to another recording method.`);
    closing++;
    void (async()=>{
      try{
        // Allow a synchronous publisher callback to finish installing its operation.
        await Promise.resolve();
        if(r.publisherOperation)await r.publisherOperation;
        const publisher=r.publisher;r.publisher=undefined;
        if(publisher)await publisher.stop().catch(()=>{});
        // A legacy draft ring cannot coexist with a pending export or publish.
        // The export receives childAbort; a publication may ignore cancellation,
        // so keep ownership and wait for its real settlement before allocating.
        if(r.workOperation)await r.workOperation;
        if(!valid(r)||!r.master||r.transitionGeneration!==transition)return;
        const old=createClipMoments({...deps,budget,
          pacing:Object.assign(Object.create(pacing) as typeof pacing,{blocked:(start:number,end:number)=>{const offset=r.fallbackSourceOffsetMs??0;return blocked(start+offset,end+offset)}}),
          publisher:(stream,options)=>deps.publisher(stream,{...options,...(r.nativeVideoFallback?{videoFrameTiming:'native' as const}:{})},r.picture.signal,true),
          onEncoderFailure:detail=>{if(valid(r)&&detail==='Video capture fell more than 5 seconds behind.')r.nativeVideoFallback=true},
          choose:()=>Promise.resolve(r.master!.clone()),
          sourceChanged:value=>{
            if(!valid(r)||r.fallback!==old)return;
            // ASR keeps the original track, signal and epoch across clone swaps.
            // Only cue offsets need adapting to this child's local draft clock.
            if(value)r.fallbackSourceOffsetMs=value.startedAt-(r.source?.mono??value.startedAt);
            else if(!r.transitioning && r.fallback)deferFallbackEnd(r,old);
          },
          publish:async(caption,objects,duration,signal,stillCurrent)=>{
            if(!valid(r)||publishing)throw Error('Automatic clip allowance reached or publication busy');
            publishing=true;try{return await deps.publish(sourceNoteCaption(r.sourceNote,caption),objects,duration,signal,undefined,stillCurrent)}finally{publishing=false}
          }
        });
        r.fallback=old;r.transitioning=false;old.start();
      }finally{closing--;if(valid(r))schedule(r)}
    })();
  }
  // Clone and master ended notifications need not arrive in the same order.
  function deferFallbackEnd(r:Session,old:ReturnType<typeof createClipMoments>){
    r.transitioning=true;const transition=++r.transitionGeneration;
    r.fallbackEndTimer=set(()=>{
      r.fallbackEndTimer=undefined;
      if(!valid(r)||r.transitionGeneration!==transition||r.fallback!==old)return;
      r.transitioning=false;
      if(!r.master?.getVideoTracks().some(t=>t.readyState==='live')){stop(sourceEnded());try{deps.captureEnded?.('video')}catch{/* Observer */}}
      else if(r.master?.getAudioTracks().some(t=>t.readyState!=='live'))recoverSilent(r);
      else recoverFallback(r,old);
    },100);
  }
  // A failed clone/encoder is not revoked browser permission. Keep the original
  // selection, retire old work before allocating, and bound automatic retries.
  function recoverFallback(r:Session,old:ReturnType<typeof createClipMoments>){
    if(!valid(r)||r.fallback!==old||r.transitioning||r.suspended)return;
    const at=now();r.fallbackRestarts=r.fallbackRestarts.filter(t=>roundElapsed(t,at)<FALLBACK_RESTART_WINDOW_MS);
    if(r.fallbackRestarts.length>=FALLBACK_RESTART_LIMIT){
      r.transitioning=true;const transition=++r.transitionGeneration;
      say('Recording paused after repeated failures. The shared tab stays selected; retrying automatically in a minute.');
      r.fallbackEndTimer=set(()=>{r.fallbackEndTimer=undefined;if(!valid(r)||r.suspended||r.transitionGeneration!==transition||r.fallback!==old)return;r.transitioning=false;recoverFallback(r,old)},FALLBACK_COOLDOWN_MS);
      return;
    }
    r.fallbackRestarts.push(at);r.transitioning=true;const transition=++r.transitionGeneration;
    const settled=()=>{
      r.fallbackEndTimer=undefined;
      if(!valid(r)||r.suspended||r.transitionGeneration!==transition||r.fallback!==old)return;
      if(!r.master?.getVideoTracks().some(t=>t.readyState==='live')){stop(sourceEnded());try{deps.captureEnded?.('video')}catch{/* Observer */}return}
      if(r.master.getAudioTracks().some(t=>t.readyState!=='live')){r.transitioning=false;recoverSilent(r);return}
      const stats=old.stats();
      if(stats.publisherPending||stats.publishing){
        if(roundElapsed(at,now())>=FALLBACK_SETTLE_LIMIT_MS){
          say('Recording cleanup is still pending. The shared tab stays selected; checking again in a minute.');
          r.fallbackEndTimer=set(settled,FALLBACK_COOLDOWN_MS);return;
        }
        r.fallbackEndTimer=set(settled,100);return;
      }
      // Discard settled retired owners so repeated recoveries cannot grow a list.
      for(let i=retiredFallbacks.length-1;i>=0;i--){const s=retiredFallbacks[i].stats();if(!s.picker&&!s.publisherPending&&!s.publishing)retiredFallbacks.splice(i,1)}
      r.fallback=undefined;r.transitioning=false;
      fallback(r,'The recording child stopped. Retrying with the selected tab.');
    };
    settled();
  }
  // Audio can end while the captured picture is still live. Retire consumers
  // before restarting a silent recorder; never reacquire permission implicitly.
  function recoverSilent(r:Session){
    if(!valid(r)||!r.master||!r.master.getVideoTracks().some(t=>t.readyState==='live'))return;
    const ended=r.master.getAudioTracks().filter(t=>t.readyState!=='live');
    if(!ended.length)return;
    if(r.fallbackEndTimer!==undefined){clear(r.fallbackEndTimer);r.fallbackEndTimer=undefined}
    for(const track of ended)r.master.removeTrack(track);
    if(r.suspended){say('Shared sound ended. Video will continue silently when sharing resumes.');return}
    r.picture.abort();r.picture=new AbortController();
    const old=r.fallback;r.fallback=undefined;r.transitioning=true;const transition=++r.transitionGeneration;
    if(old){old.stop();retiredFallbacks.push(old)}
    retireRecording(r,'error');r.childAbort.abort();r.releaseChild?.();
    r.ring=[];r.cues=[];r.queue=[];r.pendingEvent=undefined;
    source({track:undefined,startedAt:r.source?.mono??now().mono,signal:r.abort.signal});
    say('Shared sound ended. Continuing with silent video; stop sharing and choose the tab again to restore sound.');
    void (async()=>{
      await Promise.resolve();if(r.publisherOperation)await r.publisherOperation;if(r.workOperation)await r.workOperation;
      while(valid(r)&&old&&(old.stats().publisherPending||old.stats().publishing))await new Promise(resolve=>setTimeout(resolve,100));
      if(!valid(r)||r.transitionGeneration!==transition)return;r.transitioning=false;fallback(r,'Shared sound ended. Continuing with silent video.');
    })();
  }
  function queue(r:Session,job:Job){
    if(r.queue.length>=2)return false;
    if(goalJob(job))r.queue.unshift(job);
    else if(job.event)r.queue.splice(r.queue[0]&&goalJob(r.queue[0])?1:0,0,job);
    else if(job.cue?.hint==='scoreboard'){
      const index=r.queue.findIndex(lowJob);
      r.queue.splice(index<0?r.queue.length:index,0,job);
    }else r.queue.push(job);
    return true;
  }
  const overlap=(a:SourceInterval,b:SourceInterval)=>a.startMs<b.endMs&&b.startMs<a.endMs;
  const eventCue=(v:TranscriptEvent)=>({startMs:v.transcriptStartMs,endMs:v.transcriptEndMs});
  function jobCue(job:Job):SourceInterval|undefined {
    if(job.event)return eventCue(job.event.value);
    return job.cue?.interval;
  }
  const desired=(cue:SourceInterval)=>({startMs:Math.max(0,cue.startMs-CONTEXT_PADDING_MS),endMs:cue.endMs+CONTEXT_PADDING_MS});
  // Only the interior guaranteed by both capture-clock bounds counts as covered.
  function transcriptRange(clock:CaptureMediaClock,media:SourceInterval):SourceInterval {
    return {startMs:media.startMs+clock.originLatestMonoMs-clock.sourceMonoMs,
      endMs:media.endMs+clock.originEarliestMonoMs-clock.sourceMonoMs};
  }
  // Use the outer clock bounds: any source time a packet could cover must be safe.
  function possibleSourceRange(clock:CaptureMediaClock,media:SourceInterval):SourceInterval {
    return {startMs:media.startMs+clock.originEarliestMonoMs-clock.sourceMonoMs,endMs:media.endMs+clock.originLatestMonoMs-clock.sourceMonoMs};
  }
  function safeRing(r:Session){
    if(!r.clock||r.ring.length<2)return [];
    return [r.ring[0],...r.ring.slice(1).filter(item=>{const span=possibleSourceRange(r.clock!,{startMs:item.mediaStartMs,endMs:end(item)});return !blocked(span.startMs,span.endMs)})];
  }
  function queuedRange(clock:CaptureMediaClock,job:Job) {
    return transcriptRange(clock,{startMs:job.objects[1].mediaStartMs,endMs:end(job.objects.at(-1)!)});
  }
  function alreadyShared(r:Session,cue:SourceInterval,semantic=false) {
    const required=desired(cue);
    return r.shared.some(s=>s.cue?overlap(s.cue,cue)&&(!(s.scoreboard||semantic&&s.scene)||sourceWindowContains(s.source,cue)):sourceWindowContains(s.source,required));
  }
  function goalAlreadyShared(r:Session,cue:SourceInterval,padding:typeof GOAL_PADDING,score?:ClipScoreTransition,watch?:ScoreWatchCut,described=false) {
    const context={startMs:Math.max(0,cue.startMs-padding.beforeMs),endMs:cue.endMs+padding.afterMs};
    const anchor=watch&&r.source?(scoreWatchCall(watch)?.callMs??watch.lastOldMs)-r.source.mono:(cue.startMs+cue.endMs)/2;
    const action={startMs:Math.max(0,anchor-4000),endMs:anchor+4000};
    return r.shared.some(shared=>{
      if(score&&shared.transition){
        return sameScoreTransition(score,shared.transition)&&!!shared.cue&&overlap(shared.cue,cue)&&sourceWindowContains(shared.source,action);
      }
      // A coarse attack-and-result segment can run into a celebration beyond
      // the cut. The voted clip already has the move when it includes the
      // build-up and at least two seconds beyond this segment's centre.
      if(described&&shared.goal&&shared.transition&&shared.cue&&overlap(shared.cue,cue)&&
        sourceWindowContains(shared.source,{startMs:Math.max(0,Math.min(cue.startMs,anchor-4000)),endMs:anchor+2000}))return true;
      // A previously filmed goal can cover the new vote even if its export lacks the entire
      // optional pre/post-roll. Bind that clip once so it cannot swallow a later distinct score.
      if((watch||shared.transition)&&shared.goal&&shared.cue&&overlap(shared.cue,cue)&&sourceWindowContains(shared.source,action)){
        if(watch)shared.transition=watch;
        return true;
      }
      return !watch&&sourceWindowContains(shared.source,context);
    });
  }
  function scoreAlreadyCovered(r:Session,selection:SourceInterval) {
    return r.shared.some(s=>sourceWindowContains(s.source,selection));
  }
  function consistentWithScore(job:Job,score:ScoreCue){
    const observed=job.cue?.hint==='detected goal'?(job.cue.watch??job.cue.screen?.score):undefined;
    return !observed||!score.score||sameScoreTransition(observed,score.score);
  }
  function decisionCoversScore(r:Session,job:Job,score:ScoreCue) {
    const cue=jobCue(job);
    return !!r.clock&&spokenJob(job)&&!!cue&&consistentWithScore(job,score)&&overlap(cue,score.interval)&&
      sourceWindowContains(queuedRange(r.clock,job),score.selection)&&eventCurrent(r,job);
  }
  function editingPadding(r:Session,cue:SourceInterval) {
    const origin=r.source?.mono;
    return origin===undefined?undefined:deps.eventPadding?.(origin+cue.startMs,origin+cue.endMs);
  }
  function pinnedCovers(r:Session,cue:SourceInterval) {
    if(!r.pinned||!r.clock)return false;
    const pinnedCue=jobCue(r.pinned);
    return pinnedCue?overlap(pinnedCue,cue):sourceWindowContains(queuedRange(r.clock,r.pinned),desired(cue));
  }
  function queuedCues(r:Session) {
    return [...r.cues.map(c=>c.interval),...r.queue.map(jobCue).filter((cue):cue is SourceInterval=>!!cue),
      ...(r.pendingEvent?[eventCue(r.pendingEvent.value)]:[])];
  }
  function scoreReadingEnabled(stillEnabled:()=>boolean) {
    try{return stillEnabled()}catch{return false}
  }
  function scoreCueCurrent(cue:ScoreCue) {
    return now().mono-cue.firstChangedMonoMs<SCORE_HIGHLIGHT_LIFETIME_MS&&
      scoreReadingEnabled(cue.stillEnabled)&&!blocked(cue.evidence.startMs,cue.evidence.endMs);
  }
  function coveringScoreCaption(r:Session,job:Job,actual:SourceInterval,partial:boolean,clock=r.clock):PendingClipCaption|undefined {
    const spoken=jobCue(job);
    if(!spokenJob(job)||!spoken||!clock)return;
    const span=transcriptRange(clock,actual);
    const waiting=[...r.cues,...r.queue.map(other=>other.cue)];
    const matches=waiting.filter((cue):cue is ScoreCue=>cue?.hint==='scoreboard'&&!!cue.score&&
      consistentWithScore(job,cue)&&overlap(spoken,cue.interval)&&span.startMs<=cue.selection.startMs&&span.endMs>=cue.selection.endMs&&scoreCueCurrent(cue));
    if(matches.length!==1)return;
    const cue=matches[0];
    return {text:clipScoreChangeCaption(cue.score!,partial,r.sourceNote),current:()=>scoreCueCurrent(cue),committed:cue.outcome?.committed};
  }
  function scoreCoreState(safe:readonly MediaInput[],clock:CaptureMediaClock,selection:SourceInterval,lastOldMs:number) {
    if(safe.length<2)return 'unavailable';
    const core=planContextWindow(safe,selection,clock,true,SCORE_CHANGE_PADDING);
    if(core.state==='ready'){
      const span=transcriptRange(clock,{startMs:core.objects[1].mediaStartMs,endMs:end(core.objects.at(-1)!)});
      if(span.startMs<=selection.startMs&&span.endMs>=selection.endMs)return 'ready';
    }else if(core.state!=='unavailable'||core.reason!=='missing')return 'unavailable';
    // The next fragments may finish this cue only when the retained run
    // already contains its original lead-in and the old scoreboard frame.
    const retainedEnd=end(safe.at(-1)!);
    const retainedThrough=retainedEnd+clock.originEarliestMonoMs-clock.sourceMonoMs;
    const missing=selection.endMs-retainedThrough;
    if(retainedThrough<lastOldMs||missing<=0||missing>SCORE_CHANGE_MAX_UNSEALED_MS)return 'unavailable';
    const prefix=planContextWindow(safe,{startMs:selection.startMs,endMs:retainedThrough},clock,true,SCORE_CHANGE_PADDING);
    if(prefix.state!=='ready')return 'unavailable';
    const retained=transcriptRange(clock,{startMs:prefix.objects[1].mediaStartMs,endMs:end(prefix.objects.at(-1)!)});
    return retained.startMs<=selection.startMs&&retained.endMs>=retainedThrough?'sealing':'unavailable';
  }
  function makeRoomForEvent(r:Session,cue:SourceInterval) {
    r.cues=r.cues.filter(x=>x.hint==='scoreboard'||!overlap(cue,x.interval));
    const clock=r.clock;
    r.queue=r.queue.filter(job=>{
      if(job.cue)return job.cue.hint==='scoreboard'||!overlap(cue,job.cue.interval);
      if(job.event||!clock||!sourceWindowContains(queuedRange(clock,job),cue))return true;
      r.baselineDone=false;
      return false;
    });
    if(r.queue.length<2)return;
    const index=r.queue.findIndex(job=>!job.event&&job.cue?.hint!=='scoreboard');
    if(index>=0) {
      const [removed]=r.queue.splice(index,1);
      if(!removed.cue)r.baselineDone=false;
    }
  }
  function plan(r:Session){
    if(!r.clock||r.ring.length<2||r.transitioning||r.fallback)return;
    const clock=now(),safe=safeRing(r);
    if(safe.length<2)return;
    // A delayed cue must not become an old highlight when capacity returns.
    r.cues=r.cues.filter(c=>roundElapsed(c.received,clock)<(c.deferred?60_000:30_000));
    if(r.pendingEvent&&roundElapsed(r.pendingEvent.received,clock)>=30000)r.pendingEvent=undefined;
    r.queue=r.queue.filter(j=>roundElapsed(j.at,clock)<30000);
    // Keep space for a decision or observed score even if speculative work filled the queue.
    const goalWaiting=r.cues.some(c=>c.hint==='detected goal');
    if((r.pendingEvent||r.cues.some(c=>c.hint!=='excitement'))&&r.queue.length>=2){const i=r.queue.findIndex(lowJob);if(i>=0)r.queue.splice(i,1)}
    if(r.cues.some(c=>c.hint==='detected goal'&&c.watch)&&r.queue.length>=2){
      const i=r.queue.findIndex(job=>!watchJob(job)&&job.cue?.hint!=='scoreboard');
      if(i>=0)r.queue.splice(i,1);
    }
    if(goalWaiting&&r.queue.length>=2){const i=r.queue.findIndex(j=>!goalJob(j)&&j.cue?.hint!=='scoreboard');if(i>=0)r.queue.splice(i,1)}
    if(r.pendingEvent&&r.queue.length<(goalWaiting?1:2)){
      const pending=r.pendingEvent;const interval=eventCue(pending.value);let usable=false;try{usable=r.recording?.recordingId===pending.value.recordingId&&!r.recordingRetired&&retainsEvent(pending.value.recordingId,pending.value.startMs-pending.value.uncertaintyMs,pending.value.endMs+pending.value.uncertaintyMs)&&pending.current()}catch{}
      if(alreadyShared(r,interval,true)){r.pendingEvent=undefined}
      else if(pinnedCovers(r,interval)){/* Wait for the in-use export to settle. */}
      else if(!usable){r.pendingEvent=undefined;say('The audio suggestion is no longer available in the retained recording.')}
      else{
        const result=planContextWindow(safe,interval,r.clock,roundElapsed(pending.received,clock)>=15000,editingPadding(r,interval));
        if(result.state==='ready'){
          if(queue(r,{objects:result.objects,event:{value:pending.value,current:pending.current,major:pending.major},coverage:result.coverage,requested:{startMs:result.requestedStartMs,endMs:result.requestedEndMs},cueStart:result.cueMediaStartMs,cueEnd:result.cueMediaEndMs,at:clock})){r.pendingEvent=undefined}
        }else if(result.state==='unavailable'){r.pendingEvent=undefined;say('The audio suggestion is no longer available in the retained recording.')}
      }
    }
    for(let index=0;index<r.cues.length&&r.queue.length<2;){
      const cue=r.cues[index],interval=cue.interval;
      const score=cue.hint==='scoreboard';
      const goal=cue.hint==='detected goal';
      const scene=cue.hint==='scene';
      const goalPadding=goal&&cue.followUp?GOAL_FOLLOW_UP_PADDING:GOAL_PADDING;
      const obsolete=score?(!scoreCueCurrent(cue)||scoreAlreadyCovered(r,cue.selection)):goal?goalAlreadyShared(r,interval,goalPadding,cue.watch??cue.screen?.score,cue.watch,cue.described):alreadyShared(r,interval);
      if(obsolete||scene&&!scoreReadingEnabled(cue.stillEnabled)){r.cues.splice(index,1);continue}
      if(!score&&!goal&&pinnedCovers(r,interval)){index++;continue}
      if(score&&cue.tail){
        const state=clock.mono>=cue.tail.deadlineMonoMs?'unavailable':
          scoreCoreState(safe,r.clock,cue.selection,cue.tail.lastOldMs);
        if(state==='sealing'){index++;continue}
        if(state==='unavailable'){
          r.cues.splice(index,1);say('The retained recording did not cover the scoreboard change.');continue;
        }
        cue.tail=undefined;
      }
      // A save can arrive just before an ordinary slot opens. Keep only
      // its timestamp in the cue list, never the media or a goal slot.
      // Count the normal 30s cue + 30s export allowance from receipt.
      if(cue.hint==='chance'&&pacing.keepRoomForGoals&&!budget.canReserve(true)){
        if(!cue.deferred&&r.cues.some(c=>c.deferred)){r.cues.splice(index,1);continue}
        cue.deferred=true;index++;continue;
      }
      const partial=roundElapsed(cue.received,clock)>=15000;
      let result=planContextWindow(safe,score?cue.selection:interval,r.clock,partial,score?SCORE_CHANGE_PADDING:goal?goalPadding:scene?SCENE_PADDING:undefined);
      if(result.state==='wait'){index++;continue}
      r.cues.splice(index,1);
      // When the numeric reader wins the race against the vote, it can
      // otherwise post just the celebration and cause a second cut of the
      // same play. Keep the evidence interval for confirming the score, but
      // protect a full move on either encoder when the recording permits it.
      let selected=cue;
      if(score&&cue.score&&deps.retainScoreContext?.()&&result.state==='ready'){
        const startMs=Math.max(0,cue.selection.endMs-SCORE_PLAY_LEAD_MS);
        if(startMs<cue.selection.startMs){
          const play=planContextWindow(safe,{startMs,endMs:cue.selection.endMs},r.clock,partial,SCORE_PLAY_PADDING);
          if(play.state==='ready'){
            result=play;
            selected={...cue,interval:{...interval,startMs}};
          }
        }
      }
      if(result.state==='ready')queue(r,{objects:result.objects,cue:selected,coverage:result.coverage,requested:{startMs:result.requestedStartMs,endMs:result.requestedEndMs},cueStart:result.cueMediaStartMs,cueEnd:result.cueMediaEndMs,at:clock});
      else if(result.reason==='clock'||result.reason==='input')fallback(r,'The capture clock or format could not be verified.');
      else say(score?'The retained recording did not cover the scoreboard change.':scene?'The retained recording did not cover the picture change.':'The audio hint could not be covered by the retained recording.');
    }
    if(pacing.routine!==false && budget.canReserve(true) && !r.pendingEvent && !r.cues.length && !r.queue.length && !r.pinned && !adBreak() && (!r.baselineDone ? !!r.source&&roundElapsed(r.source,clock)>=Math.max(pacing.openingHoldMs,pacing.firstBaselineMs??0) : roundElapsed(r.lastSelection,clock)>=pacing.baselineMs)){
      const result=safe.length>=2?planBaselineWindow(safe,!r.baselineDone&&!pacing.blocked):{state:'wait' as const,untilMediaMs:0};
      if(result.state==='ready'){r.baselineRefusal=undefined;queue(r,{objects:result.objects,coverage:result.coverage,requested:{startMs:result.requestedStartMs,endMs:result.requestedEndMs},cueStart:result.cueMediaStartMs,cueEnd:result.cueMediaEndMs,at:clock});}
      else if(result.state==='unavailable' && (result.reason==='budget'||result.reason==='missing') && r.baselineRefusal!==result.reason){
        r.baselineRefusal=result.reason;
        say(result.reason==='budget'?'A 30-second moment exceeds the recording size limit. Still recording and retrying.':'A continuous 30-second moment is not yet available. Still recording and retrying.');
      }
    }
  }
  function eventCurrent(r:Session,job:Job){
    if(job.cue?.hint==='scoreboard'){
      return scoreCueCurrent(job.cue)&&!scoreAlreadyCovered(r,job.cue.selection);
    }
    if(job.cue?.hint==='detected goal'){
      const cue=job.cue;
      if(cue.watch&&deps.retainScoreContext?.()===false)return false;
      return !goalAlreadyShared(r,cue.interval,cue.followUp?GOAL_FOLLOW_UP_PADDING:GOAL_PADDING,cue.watch??cue.screen?.score,cue.watch,cue.described);
    }
    if(job.cue?.deferred)return roundElapsed(job.cue.received,now())<60_000&&
      !blocked(job.cue.interval.startMs,job.cue.interval.endMs)&&!alreadyShared(r,job.cue.interval);
    if(job.cue?.hint==='scene')return scoreReadingEnabled(job.cue.stillEnabled);
    if(!job.event)return true;
    try{return valid(r)&&r.recording?.recordingId===job.event.value.recordingId&&!r.recordingRetired&&job.event.current()&&job.objects.every(o=>r.ring.includes(o))}catch{return false}
  }
  function retainsEvent(recordingId:string,startMs:number,endMs:number){
    const r=run;if(!r||!valid(r)||r.recordingRetired||r.recording?.recordingId!==recordingId||!Number.isFinite(startMs)||!Number.isFinite(endMs)||endMs<=startMs)return false;
    const media=r.ring.slice(1);let cursor=startMs;for(let i=0;i<media.length;i++){const item=media[i];if(end(item)<=cursor)continue;if(item.mediaStartMs>cursor+5)return false;cursor=end(item);if(cursor>=endMs)return true}return false;
  }
  function offerEvent(value:TranscriptEvent,current:()=>boolean,major=false){
    const r=run;if(!value||!Array.isArray(value.evidence)||!value.evidence.length||value.evidence.length>12||!Number.isSafeInteger(value.startMs)||!Number.isSafeInteger(value.endMs)||!Number.isSafeInteger(value.uncertaintyMs)||value.uncertaintyMs<0||value.uncertaintyMs>10000||!retainsEvent(value.recordingId,value.startMs-value.uncertaintyMs,value.endMs+value.uncertaintyMs)||!r||!valid(r)||r.suspended||!r.clock||r.fallback||r.transitioning||r.recordingRetired||r.recording?.recordingId!==value.recordingId||r.pendingEvent||adBreak()||(value.kind==='goal-like'&&deps.fusedGoals?.()))return false;
    try{if(!current())return false}catch{return false}
    const key=value.evidence.map(e=>e.transcriptSignature).join(':');const interval=eventCue(value);
    // A local hint already waiting for this moment owns its selection. Replacing
    // it with an Editor event could lose the hint if that event is later revised,
    // withdrawn or loses evidence while its post-roll is still being gathered.
    if(r.ids.has(key)||alreadyShared(r,interval,true)||r.cues.some(c=>spokenCue(c)&&overlap(c.interval,interval))||r.queue.some(j=>spokenJob(j)&&overlap(jobCue(j)!,interval)))return false;
    const result=planContextWindow(safeRing(r),interval,r.clock,false,editingPadding(r,interval));
    if(result.state==='unavailable'){say('The audio suggestion is no longer available in the retained recording.');return false}
    makeRoomForEvent(r,eventCue(value));
    r.pendingEvent={value:structuredClone(value),current,major,key,received:now()};wake();return true;
  }
  async function verifiedExport(objects:readonly MediaInput[],signal:AbortSignal,soundFailure?:unknown):Promise<ExportResult>{
    const result=await remux(objects,signal,soundFailure);
    if(!!result.pictureOnly!==(soundFailure!==undefined))throw Error('Unexpected clip track choice.');
    const bytes=Array.isArray(result.objects)
      ? result.objects.reduce((sum,o)=>sum+(o?.bytes instanceof Uint8Array?o.bytes.byteLength:Infinity),0)
      : Infinity;
    if(!Number.isSafeInteger(result.durationMs)||result.durationMs<1||result.durationMs>40000||
      !Array.isArray(result.objects)||result.objects.length<2||bytes>3*1024*1024-65536||
      !Number.isFinite(result.sourceStartMs)||!Number.isFinite(result.sourceEndMs)||result.sourceEndMs<=result.sourceStartMs||
      Math.abs(result.sourceEndMs-result.sourceStartMs-result.durationMs)>2){
      throw Error('The exported context exceeds its duration or size limit.');
    }
    return result;
  }
  // A single rejected MP4 window is not proof that the shared tab failed.
  // Retry a goal with the original pinned fragments when the fault can be cut away.
  // Keep the whole cue and at least four seconds on either side when trimming.
  function shorterGoal(job:Job){
    if(!recoverableGoal(job)||job.objects.length<4)return;
    const parts=job.objects;
    // Prefer losing a little celebration. The shot can be at the very
    // beginning when the broadcaster leaves the old score up for a long time.
    if(end(parts.at(-2)!)>=job.cueEnd+4000)return parts.slice(0,-1);
    if(parts[2].mediaStartMs<=job.cueStart-4000)return [parts[0],...parts.slice(2)];
  }
  // A damaged first fragment also spoils a retry that just trims the end.
  // Keep the whole uncertain interval and four seconds of play on each
  // side, or every original fragment on a side already short of context.
  function goalCore(job:Job){
    const parts=job.objects;
    let first=1,last=parts.length-1;
    while(first<last&&parts[first+1].mediaStartMs<=job.cueStart-4000)first++;
    while(last>first&&end(parts[last-1])>=job.cueEnd+4000)last--;
    if(first===1&&last===parts.length-1)return;
    return [parts[0],...parts.slice(first,last+1)];
  }
  // If the packet that failed the timing check is outside the play,
  // trim on that side first. Its timestamp is only a hint about where
  // to cut. The remaining fragments must pass all the usual checks.
  function trimFault(job:Job,time:number|undefined){
    if(time===undefined)return;
    const parts=job.objects;
    let first=1,last=parts.length-1;
    if(time<job.cueStart-4000){
      while(first<last&&parts[first].mediaStartMs<=time+250&&parts[first+1].mediaStartMs<=job.cueStart-4000)first++;
    }else if(time>job.cueEnd+4000){
      while(last>first&&end(parts[last])>=time-250&&end(parts[last-1])>=job.cueEnd+4000)last--;
    }
    if(first===1&&last===parts.length-1)return;
    return [parts[0],...parts.slice(first,last+1)];
  }
  // Use the second encoder only when the first cut failed. Its source is the
  // host's current stream cache. No new recorder, download or network request.
  async function checkLiveGoal(r:Session,job:Job,mayRetry:()=>boolean,attempt:()=>void):Promise<CheckedExport|undefined>{
    if(!r.clock||!job.cue||!deps.liveGoalSource||!mayRetry())return;
    const source=deps.liveGoalSource(r.picture.signal);
    if(!source)return;
    const cue=job.cue.hint==='scoreboard'?{startMs:job.cue.interval.startMs,endMs:job.cue.selection.endMs}:job.cue.interval;
    const plan=planLiveGoal({source,original:r.clock,originalId:job.objects[0].codecConfigId,cue,
      requested:transcriptRange(r.clock,job.requested),available:queuedRange(r.clock,job),
      now:now().mono,historyMs:ringDuration(),blocked});
    // Never discard useful history for a copy that would not fit even if
    // all unpinned parts were released. Other queued cuts keep their claims.
    if(!plan||!mayRetry()||retained(r,r.ring.slice(0,1))+plan.bytes>LOCAL_LIMIT||!evict(r,plan.bytes))return;
    const parts=plan.read();
    if(!parts||!mayRetry())return;
    r.liveInput=parts;
    try{
      attempt();
      const checked=await verifiedExport(parts,r.childAbort.signal);
      const actual={startMs:checked.sourceStartMs,endMs:checked.sourceEndMs};
      if(plan.cut.current()&&sourceWindowContains(actual,plan.cut.protected))return {...checked,live:plan.cut};
    }finally{r.liveInput=undefined}
  }
  async function exportWindow(r:Session,job:Job):Promise<CheckedExport|undefined>{
    const signal=r.childAbort.signal;
    const current=()=>valid(r)&&!signal.aborted&&!r.transitioning&&!adBreak()&&
      roundElapsed(job.at,now())<30000&&eventCurrent(r,job);
    let attempts=1,liveConsidered=false,liveTried=false,liveProblem='';
    const mayRetry=()=>attempts<3&&current()&&roundElapsed(job.at,now())<15000;
    const retryAllowed=(parts:readonly MediaInput[])=>{
      if(!mayRetry()||!r.clock)return false;
      const span=possibleSourceRange(r.clock,{startMs:parts[1].mediaStartMs,endMs:end(parts.at(-1)!)});
      return !blocked(span.startMs,span.endMs);
    };
    const tryLive=async()=>{
      if(liveConsidered)return;
      liveConsidered=true;
      try{return await checkLiveGoal(r,job,mayRetry,()=>{liveTried=true;attempts++})}
      catch(error){
        // Only the fixed explanation may leave the exporter.
        if(liveTried)liveProblem=goalCheckProblem(error);
        return undefined;
      }
    };
    try{
      try{return await verifiedExport(job.objects,signal)}
      catch(original){
        if(!recoverableGoal(job)||!current())throw original;
        // At most two extra complete exports. Try a known bad edge on the
        // original first. If the fault is inside the play, trimming cannot
        // remove it, so prefer the independent live copy with sound.
        const fault=refusedPacketTime(original,job.objects);
        const sound=soundTimingRefused(original,job.objects)&&job.cue?.hint!=='scoreboard';
        const core=goalCore(job);
        const edge=trimFault(job,fault);
        if(fault!==undefined&&!edge){
          const recovered=await tryLive();
          if(recovered)return recovered;
        }
        const first=edge??(sound?core:shorterGoal(job));
        let failure=original,allowSilent=sound;
        if(first&&!liveTried){
          if(!retryAllowed(first))return;
          attempts++;
          try{return await verifiedExport(first,signal)}
          catch(error){failure=error;allowSilent=sound&&soundTimingRefused(error,first)}
        }
        if(allowSilent){
          if(!retryAllowed(job.objects))return;
          return await verifiedExport(job.objects,signal,original);
        }
        if(!liveTried){
          const recovered=await tryLive();
          if(recovered)return recovered;
        }
        if(core&&(!first||liveTried||core.length<first.length)&&attempts<3){
          // A withdrawn suggestion, advert or deadline is not an encoder failure.
          if(!retryAllowed(core))return;
          return await verifiedExport(core,signal);
        }
        throw failure;
      }
    }catch(error){
      if(!current())return;
      const cause=goalCheckProblem(error);
      const backup=!liveTried?'':!liveProblem?' The live copy could not cover the play.':
        liveProblem==='The recorded video could not be checked.'?' The live copy also failed its check.':
        liveProblem===cause?' We found the same problem in the live copy.':' The live copy failed a different check. '+liveProblem;
      const reason=recoverableGoal(job)?cause+backup:undefined;
      if(r.exportState!=='verified')throw reason?Error(reason):error;
      // Preserve a proven recorder and its rolling history for the next cue.
      // Consecutive failed windows still switch to the backup recorder.
      r.exportState='missed';
      if(reason)say('Could not save this possible goal. '+reason+' Recording continues.');
      else say('This clip could not be checked. Recording continues.');
    }
  }
  function pump(r:Session){
    if(!valid(r)||r.transitioning||r.fallback||exporting||publishing||!r.queue.length||!deps.ready()||deps.capacity().busy||adBreak())return;
    r.queue=r.queue.filter(job=>!ordinaryJob(job)||budget.canReserve(true));
    if(!r.queue.length)return;
    const firstCue=r.queue[0].cue;
    const coveringIndex=firstCue?.hint==='scoreboard'?r.queue.findIndex(job=>decisionCoversScore(r,job,firstCue)):-1;
    const available=(job:Job)=>budget.canReserve(ordinaryJob(job),watchJob(job),describedJob(job));
    const index=coveringIndex>=0&&available(r.queue[coveringIndex])?coveringIndex:r.queue.findIndex(available);
    if(index<0){schedule(r,1000);return}
    const [job]=r.queue.splice(index,1);
    const score=job.cue?.hint==='scoreboard';
    const scene=job.cue?.hint==='scene'?job.cue.scene:undefined;
    const unavailable=()=>say(score?'The scoreboard clip was skipped.':scene?'The scene clip was skipped.':'The audio suggestion is no longer available in the retained recording.');
    if(!eventCurrent(r,job)){unavailable();schedule(r,1);return}
    r.pinned=job;exporting=true;
    const operation=(async()=>{
      try{
        const result=await exportWindow(r,job);
        if(!result||!valid(r)||r.transitioning||r.childAbort.signal.aborted||adBreak()||roundElapsed(job.at,now())>=30000)return;
        if(!eventCurrent(r,job)||result.live&&!result.live.current()){unavailable();return}
        const actual={startMs:result.sourceStartMs,endMs:result.sourceEndMs};
        const clock=result.live?.clock??r.clock;
        if(!clock)return;const possible=possibleSourceRange(clock,actual);
        const selected=result.live??job;
        if(blocked(possible.startMs,possible.endMs)){say('A moment overlapping suspected advertising was skipped.');return;}
        const coversCue=score||scene?actual.startMs<=selected.cueStart&&actual.endMs>=selected.cueEnd:
          sourceWindowContains(actual,{startMs:selected.cueStart,endMs:selected.cueEnd});
        if((job.event||job.cue)&&!coversCue){
          say('The exported recording did not cover the suggested moment. Recording continues.');return;
        }
        r.exportState='verified';
        r.output=result.objects;
        if(!evict(r)) {say('A moment was skipped because local memory is full.');return}
        if(!budget.reserve(ordinaryJob(job),watchJob(job),describedJob(job)))return;
        const coverage = job.coverage === 'partial' || !sourceWindowContains(actual,selected.requested) || (!job.cue && result.durationMs < MOMENT_DRAFT_MS - 100) ? 'partial' : 'complete';
        const hint=job.cue?.hint==='detected goal'?(job.cue.watch?'score watch':job.cue.commentaryOnly?'goal':'detected goal'):job.cue?.hint;
        const observation=score?` · ${SCORE_CHANGE_CAPTION}`:hint==='detected goal'||hint==='score watch'?' · Possible goal detected':job.event?' · Selected from programme commentary':hint==='excitement'?' · Audio suggests a possible moment':hint?` · audio hint: ${hint}`:'';
        const suffix=observation+(coverage==='partial'?' · partial context':'');
        // Capture media zero is only known within the measured interval. Use
        // its midpoint and label the wall-clock time as an approximation.
        if(!r.source||!r.clock||!Number.isFinite(result.sourceStartMs))throw Error('Capture clock unavailable.');
        const originMidpoint=(clock.originEarliestMonoMs+clock.originLatestMonoMs)/2;
        const startWall=r.source.wall+(originMidpoint-r.source.mono)+result.sourceStartMs;
        // Keep the edit anchored to speech. A numeric score caption describes
        // the change only when both sampled states fit inside the actual export.
        const screen=job.cue?.hint==='detected goal'?job.cue.screen:undefined;
        const interior=transcriptRange(clock,actual);
        const scoreChange=job.cue?.hint==='scoreboard'?job.cue.score:
          screen && interior.startMs<=screen.span.startMs && interior.endMs>=screen.span.endMs ? screen.score : undefined;
        const caption=result.pictureOnly?pictureGoalCaption(startWall,r.sourceNote):scoreChange?clipScoreChangeCaption(scoreChange,coverage==='partial',r.sourceNote):
          scene?clipSceneCaption(scene,coverage==='partial',r.sourceNote):
          sourceNoteCaption(r.sourceNote,`Recorded moment · about ${new Date(startWall).toISOString().replace('.000Z','Z')}${suffix}`);
        // The stream has its own clock. Do not sign this cut as a position
        // on the original recorder or align it with that recorder's audio.
        const context:ClipLocalContext={...(result.pictureOnly?{pictureOnly:true}:{}),recordingId:result.live?undefined:r.recording?.recordingId,
          cueMediaStartMs:selected.cueStart,cueMediaEndMs:selected.cueEnd,sourceStartMs:result.sourceStartMs,sourceEndMs:result.sourceEndMs,coverage,hint,
          eventCurrent:()=>valid(r)&&(!result.live||roundElapsed(job.at,now())<30000&&result.live.current())&&
            !adBreak()&&!blocked(possible.startMs,possible.endMs)&&eventCurrent(r,job),...(job.event?{event:job.event.value}:{}),
          // A score can be confirmed while this clip is being decode-checked.
          captionCommitted:job.cue?.hint==='scoreboard'?job.cue.outcome?.committed:undefined,
          positionCurrent:score||scene?()=>valid(r)&&!r.recordingRetired&&r.recording?.recordingId===context.recordingId&&
            !adBreak()&&!blocked(possible.startMs,possible.endMs):undefined,
          scoreCaption:result.pictureOnly?undefined:()=>coveringScoreCaption(r,job,actual,coverage==='partial',clock)
        };
        publishing=true;
        try {
          const committed=await deps.publish(caption,result.objects,result.durationMs,r.childAbort.signal,context);
          if(valid(r)&&committed) {
            r.baselineDone=true;r.lastSelection=now();
            if(job.event) {
              const key=job.event.value.evidence.map(e=>e.transcriptSignature).join(':');
              r.ids.set(key,now().mono);
              while(r.ids.size>256)r.ids.delete(r.ids.keys().next().value!);
            }
            const editor=!!job.event&&deps.retainEditorContext?.()===true;
            const transition=job.cue?.hint==='detected goal'?job.cue.watch??screen?.score:scoreChange;
            r.shared.push({cue:jobCue(job),source:interior,dismissal:hint==='red card',goal:goalJob(job)||score,transition,scoreboard:score,scene:!!scene,editor});
            if(r.shared.length>256)r.shared.shift();
            // The signed Editor cut may already include a later sound rise in
            // its context even though the two original cues do not overlap.
            if(editor){
              r.cues=r.cues.filter(cue=>cue.hint!=='excitement'||!sourceWindowContains(interior,cue.interval));
              r.queue=r.queue.filter(job=>job.cue?.hint!=='excitement'||!sourceWindowContains(interior,job.cue.interval));
            }
            say(result.live?(score||hint==='score watch'?'Scoreboard clip shared from the live picture.':'Possible goal shared from the live picture.'):
              result.pictureOnly?'Possible goal shared without sound. The audio timing was uneven.':score?'Scoreboard clip shared.':hint==='score watch'?'Possible goal clip shared from the scoreboard.':scene?'Scene clip shared.':'Recorded moment shared. Audio hints may be wrong.');
          }
        }
        catch{if(valid(r))say('The selected moment could not be shared.')}
        finally{publishing=false}
      }catch(error){
        if(valid(r))fallback(r,error instanceof Error?error.message:'The clip format could not be verified.');
      }finally{
        // The signed score caption settles the outcome at commit. All other
        // terminal exits (including a refused remux or decode) release it for text.
        if(job.cue?.hint==='scoreboard')job.cue.outcome?.unavailable();
        r.pinned=undefined;r.output=undefined;exporting=false;
        if(run!==r)detachedBytes=0;
        if(valid(r)){evict(r);schedule(r,1)}
      }
    })();
    r.workOperation=operation;
    void operation.finally(()=>{if(r.workOperation===operation)r.workOperation=undefined});
  }
  function wake(){
    const r=run;if(!r)return;
    if(!valid(r)){stop('The match room has ended. Automatic moments stopped.');return}
    if(r.suspended||r.transitioning)return;
    if(adBreak()){
      r.cues=[];r.pendingEvent=undefined;r.queue=[];
      if(r.fallback)r.fallback.wake();
      schedule(r);return;
    }
    if(r.fallback){r.fallback.wake();return}
    plan(r);pump(r);schedule(r);
  }
  function startContinuous(r:Session){
    if(!valid(r)||!r.master||!r.source)return;
    const clone=r.master.clone();r.child=clone;r.releaseChild=ownCaptureTracks(clone);
    r.earliest=r.captureEarliest;
    if(!Number.isFinite(r.earliest)){fallback(r,'The capture clock is uncertain.');return}
    r.exportState=undefined;r.recordingRetired=false;r.recording={recordingId:randomKey(),sourceMonoMs:r.source.mono,originEarliestMonoMs:r.earliest!};
    const recordingId=r.recording.recordingId;
    let tap:ExperimentalAudioRemux|undefined,originLatest:number|undefined;
    try{tap=deps.recordingStarted?.({...r.recording})}catch{/* Observer failure must not stop capture. */}
    if(!valid(r)||r.transitioning||r.recordingRetired){try{tap?.cancel()}catch{}return}
    r.audioTap=tap;
    let started:Promise<Publisher>;
    try { started=deps.publisher(clone,{width:640,height:360,frameRate:25,videoBitrate:420000,audioBitrate:96000,fragmentSeconds:2,signal:r.childAbort.signal,experimentalAudio:tap,
      ...(deps.recordingAudioSample ? {onAudioSample:(sample:AudioSample)=>{
        if(valid(r)&&!r.transitioning&&!r.recordingRetired&&r.recording?.recordingId===recordingId)
          try{deps.recordingAudioSample!(recordingId,sample)}catch{/* Optional PCM observation cannot stop capture. */}
      }} : {}),
      // Synced-zero media time starts at the first recorder input callback.
      // The output start bounds that callback on the early side, even when
      // the track was selected long before this recorder was created.
      onMediaOrigin:bound=>{
        if(!valid(r)||r.transitioning||r.recordingRetired||r.recording?.recordingId!==recordingId||r.ring.length)return;
        const at=now().mono;
        if(originLatest!==undefined||!Number.isFinite(at)||at<r.earliest!)return;
        if(bound==='earliest')r.earliest=at;
        else originLatest=at;
      },
      onObject:async object=>{
        if(!valid(r)||r.transitioning||r.recordingRetired||r.recording?.recordingId!==recordingId)throw new DOMException('Moment cancelled','AbortError');
        if(object.kind==='init'){
          if(r.ring.length||object.sequence!==0){fallback(r,'The capture format changed.');return}
          const latest=originLatest??now().mono;r.clock={sourceMonoMs:r.source!.mono,originEarliestMonoMs:r.earliest!,originLatestMonoMs:latest};
          if(!Number.isFinite(latest)||!Number.isFinite(r.earliest)||latest<r.earliest!||latest-r.earliest!>4000){fallback(r,'The capture clock is uncertain.');return}
          if(r.recording&&!r.recordingRetired){
            r.recording={...r.recording,originEarliestMonoMs:r.earliest!,originLatestMonoMs:latest};
            try{deps.recordingClock?.({...r.recording,originLatestMonoMs:latest})}catch{/* Observer */}
          }
          if(!valid(r)||r.transitioning)return;
        }else if(!r.ring.length)return;
        if(!evict(r,object.bytes.byteLength)){say('A recording fragment was skipped because local memory is full.');return}
        r.ring.push(object);evict(r);
        try{deps.retainedFragment?.()}catch{/* A late Editor decision cannot stop capture. */}
        wake();
      },
      onState:(state,detail)=>{if(valid(r)&&!r.transitioning&&!r.recordingRetired&&r.recording?.recordingId===recordingId&&(state==='error'||state==='capture-ended'))fallback(r,detail||'Recording could not continue.')}
    },r.picture.signal); } catch (error) {
      fallback(r,error instanceof Error?error.message:'Recording could not start.');
      return;
    }
    closing++;
    r.publisherOperation=(async()=>{
      try{const publisher=await started;r.publisher=publisher;if(!valid(r)){await publisher.stop().catch(()=>{});r.publisher=undefined}}
      catch(error){if(valid(r))fallback(r,error instanceof Error?error.message:'Recording could not start.')}
      finally{closing--}
    })();
    void r.publisherOperation.finally(()=>{r.publisherOperation=undefined});
  }
  function suspendRecording(){
    const r=run;if(!r||!valid(r)||!r.master)return Promise.resolve(false);
    if(r.suspended)return r.suspendOperation?r.suspendOperation.then(()=>run===r,()=>false):Promise.resolve(true);
    if(r.fallback){
      r.picture.abort();r.suspended=true;r.transitioning=true;++r.transitionGeneration;
      if(r.timer!==undefined){clear(r.timer);r.timer=undefined}
      if(r.fallbackEndTimer!==undefined){clear(r.fallbackEndTimer);r.fallbackEndTimer=undefined}
      r.fallback.stop();return Promise.resolve(true);
    }
    if(r.transitioning)return Promise.resolve(false);
    r.picture.abort();r.suspended=true;r.transitioning=true;if(r.timer!==undefined){clear(r.timer);r.timer=undefined}
    retireRecording(r,'ended');r.childAbort.abort();r.releaseChild?.();r.child=undefined;r.releaseChild=undefined;
    r.ring=[];r.cues=[];r.queue=[];r.pendingEvent=undefined;r.clock=undefined;r.ids.clear();r.shared=[];clearTranscriptContext(r);
    const operation=(async()=>{await Promise.resolve();if(r.publisherOperation)await r.publisherOperation;const publisher=r.publisher;r.publisher=undefined;if(publisher)await publisher.stop().catch(()=>{});if(r.workOperation)await r.workOperation;})();
    r.suspendOperation=operation;return operation.then(()=>{if(run!==r)return false;r.transitioning=false;return true},()=>false);
  }
  async function resumeRecording(stillCurrent:()=>boolean=()=>true){
    const r=run;if(!r||!r.suspended)return false;if(r.suspendOperation)await r.suspendOperation;
    if(run!==r||!valid(r)||!stillCurrent()||!deps.ready()||!r.master||r.master.getTracks().some(t=>t.readyState!=='live'))return false;
    r.picture=new AbortController();
    if(r.fallback){r.suspended=false;r.transitioning=false;recoverFallback(r,r.fallback);return true}
    r.suspendOperation=undefined;r.childAbort=new AbortController();r.source=now();r.lastSelection=r.source;r.baselineDone=false;r.suspended=false;r.transitioning=false;
    source({track:r.master.getAudioTracks()[0],startedAt:r.source.mono,signal:r.abort.signal});startContinuous(r);schedule(r);return true;
  }
  async function restartRecording(){
    const r=run;if(!r||!valid(r)||!r.master||r.transitioning||r.suspended)return false;
    r.picture.abort();r.picture=new AbortController();
    if(r.fallback){
      const old=r.fallback;r.fallback=undefined;r.transitioning=true;const transition=++r.transitionGeneration;
      old.stop();retiredFallbacks.push(old);
      while(valid(r)&&(old.stats().publisherPending||old.stats().publishing))await new Promise(resolve=>setTimeout(resolve,100));
      if(!valid(r)||r.transitionGeneration!==transition||!r.master.getVideoTracks().some(t=>t.readyState==='live'))return false;
      r.transitioning=false;fallback(r,'Reconnected. Resuming recording.');return true;
    }
    r.transitioning=true;retireRecording(r,'error');r.childAbort.abort();r.releaseChild?.();r.child=undefined;r.releaseChild=undefined;
    r.ring=[];r.cues=[];r.queue=[];r.pendingEvent=undefined;r.clock=undefined;r.ids.clear();r.shared=[];clearTranscriptContext(r);
    closing++;
    try{
      // Let any synchronous publisher callback install its tracked operation.
      await Promise.resolve();if(r.publisherOperation)await r.publisherOperation;
      const publisher=r.publisher;r.publisher=undefined;if(publisher)await publisher.stop().catch(()=>{});
      if(r.workOperation)await r.workOperation;
      if(!valid(r)||!r.master||r.master.getTracks().some(t=>t.readyState!=='live'))return false;
      r.childAbort=new AbortController();r.source=now();r.lastSelection=r.source;r.baselineDone=false;r.transitioning=false;
      source({track:r.master.getAudioTracks()[0],startedAt:r.source.mono,signal:r.abort.signal});
      if(!valid(r))return false;
      startContinuous(r);schedule(r);return true;
    }finally{closing--}
  }
  function canStart(){
    if(run||picker||closing||exporting||publishing)return false;
    for(let i=retiredFallbacks.length-1;i>=0;i--){
      const stats=retiredFallbacks[i].stats();
      if(!stats.picker&&!stats.publisherPending&&!stats.publishing)retiredFallbacks.splice(i,1);
    }
    return retiredFallbacks.length===0;
  }
  function start(sourceNote=''){
    sourceNote=validateSourceNote(sourceNote);
    if(!canStart())return;
    const clock=now();const r:Session={sourceNote,abort:new AbortController(),picture:new AbortController(),childAbort:new AbortController(),listeners:[],ring:[],cues:[],ids:new Map(),adjacentScore:createAdjacentScoreCue(),queue:[],shared:[],baselineDone:false,lastSelection:clock,transitioning:false,transitionGeneration:0,fallbackRestarts:[]};run=r;
    picker=true;let selected:Promise<MediaStream>;
    try{selected=deps.choose(r.abort.signal)}catch(error){picker=false;stop(error instanceof Error?error.message:'Could not choose a source.');return}
    say(sourceChoosing());
    void selected.then(stream=>{
      picker=false;if(!valid(r)){release(stream);return}
      try{
        r.master=stream;r.releaseMaster=ownCaptureTracks(stream);
        for(const track of stream.getTracks()){
          if(track.readyState!=='live')throw Error('Sharing ended.');
          const ended=()=>{if(run!==r)return;if(track.kind==='audio'&&r.master?.getVideoTracks().some(t=>t.readyState==='live')){recoverSilent(r);return}stop(sourceEnded());try{deps.captureEnded?.('video')}catch{/* Observer */}};track.addEventListener('ended',ended,{once:true});r.listeners.push(()=>track.removeEventListener('ended',ended));
        }
        r.source=now();r.lastSelection=r.source;
        const earliest=deps.captureEarliest?.(stream);r.captureEarliest=Number.isFinite(earliest)&&earliest!<=r.source.mono?earliest:undefined;
        try{deps.captureAccepted?.(stream)}catch{/* Optional observer */}
        if(!valid(r))return;
        source({track:stream.getAudioTracks()[0],startedAt:r.source.mono,signal:r.abort.signal});
        startContinuous(r);schedule(r);
      }catch(error){stop(error instanceof Error?error.message:'Sharing could not start.')}
    },error=>{picker=false;if(run===r)stop(error instanceof Error?error.message:'Sharing could not start.')});
  }
  function clearTranscriptContext(r:Session){
    r.adjacentScore.reset();
    r.lastLine=undefined;
  }
  function observeTranscript(entry:MomentTranscript){
    const r=run;if(!r||!valid(r)||r.suspended||r.transitioning)return;if(r.fallback){if(!entry)return;const offset=r.fallbackSourceOffsetMs??0;r.fallback.observeTranscript({...entry,startMs:entry.startMs-offset,endMs:entry.endMs-offset});return}
    if(!r.source||!entry||typeof entry.id!=='string'||!entry.id||entry.id.length>128||typeof entry.text!=='string'||entry.text.length>500||!Number.isFinite(entry.startMs)||!Number.isFinite(entry.endMs)||entry.startMs<0||entry.endMs<=entry.startMs||entry.endMs-entry.startMs>30000){clearTranscriptContext(r);return;}
    const offset=Math.max(0,now().mono-r.source.mono);if(entry.endMs>offset+1000||offset-entry.endMs>30000||r.ids.has(entry.id)){clearTranscriptContext(r);return;}
    r.ids.set(entry.id,offset);while(r.ids.size>256)r.ids.delete(r.ids.keys().next().value!);
    if(deps.spokenCues?.()===false){clearTranscriptContext(r);return}
    const chanceCues=deps.chanceCues?.()===true;
    const recentDismissal=chanceCues&&r.shared.some(s=>s.dismissal&&s.cue&&
      entry.startMs>=s.cue.endMs&&entry.startMs-s.cue.endMs<300_000);
    const individual=momentSpeechHint(entry.text,chanceCues,entry,r.lastLine,recentDismissal);
    r.lastLine=chanceCues?{startMs:entry.startMs,endMs:entry.endMs,text:entry.text}:undefined;
    // A penalty, a red card and the final whistle are moments in their own right. On the sparse football page a
    // clear chance is one too (ADR-130); a goal comes from the event detector or the scoreboard.
    const suppressed=r.adjacentScore.suppressIndividual(entry,offset);
    const combined=r.adjacentScore.observe(entry,offset,!!individual);
    if(suppressed&&(!individual||individual==='score'||individual==='goal'))return;
    const hint=individual||(combined?'score':undefined);if(!hint||adBreak()||(deps.fusedGoals?.()&&(hint==='goal'||hint==='score')))return;if(combined)entry=combined;
    const interval={startMs:entry.startMs,endMs:entry.endMs};
    // Keep the scoreboard candidate until a covering clip actually commits.
    const higher=[...r.cues.filter(spokenCue).map(c=>c.interval),...r.queue.filter(spokenJob).map(jobCue).filter((c):c is SourceInterval=>!!c),...(r.pendingEvent?[eventCue(r.pendingEvent.value)]:[])];
    if(alreadyShared(r,interval)||higher.some(c=>overlap(interval,c)))return;
    r.cues=r.cues.filter(c=>c.hint!=='excitement'||!overlap(c.interval,interval));
    r.queue=r.queue.filter(j=>!lowJob(j)||!jobCue(j)||!overlap(jobCue(j)!,interval));
    if(r.cues.length>=MAX_CUES){const i=r.cues.findIndex(c=>c.hint==='excitement'||c.deferred);if(i>=0)r.cues.splice(i,1)}
    if(r.cues.length>=MAX_CUES)return;
    // A pinned export retains ownership: success suppresses the duplicate;
    // failure leaves the spoken cue available for selection.
    r.cues.unshift({interval,hint,received:now()});wake();
  }
  /** The event anchor is on the capture's monotonic clock, even across recorder restarts. */
  function observeGoalCut(monoMs:number,reading?:{score:ClipScoreTransition;lastOldMonoMs:number;firstChangedMonoMs:number},evidence?:SourceInterval,followUp=false,commentaryOnly=false,watch?:ScoreWatchCut,described=false) {
    const r=run;
    if(!r?.source||!valid(r)||r.suspended||r.transitioning||adBreak()||!Number.isFinite(monoMs))return false;
    const center=monoMs-r.source.mono, age=now().mono-monoMs;
    // Leave room for the approach to the goal when the broadcaster updates its score late.
    const oldest=38_000+(ringDuration()-RING_MS);
    if(center<0||age<0||age>oldest)return false;
    const observed=evidence?{startMs:Math.max(0,evidence.startMs-r.source.mono),endMs:evidence.endMs-r.source.mono}:
      {startMs:Math.max(0,center-1_500),endMs:center+2_000};
    if(!Number.isFinite(observed.startMs)||!Number.isFinite(observed.endMs)||observed.startMs>center||observed.endMs<center||
      observed.endMs<=observed.startMs||evidence&&evidence.endMs>now().mono)return false;
    if(blocked(observed.startMs,observed.endMs))return false;
    // Keep the decisive call near the middle. In a long roar the detector can
    // corroborate a finish well into the celebration. Requiring the last loud
    // packet to be in the cut would remove the approach to the shot. The normal
    // post-roll still preserves the first reaction beyond this editorial core.
    const interval={startMs:Math.max(observed.startMs,center-12_000),endMs:Math.min(observed.endMs,center+12_000)};
    if(interval.endMs<=interval.startMs)return false;
    if(age>38_000&&!(r.fallback&&watch)){
      // The draft recorder checks its own retained media against the play.
      // Turning on score reading cannot restore evicted footage. The byte cap, a recorder restart
      // or a gap may also have shortened the ring. Only offer this late cut if its core survives.
      if(r.fallback||!r.clock||planContextWindow(safeRing(r),interval,r.clock,true,followUp?GOAL_FOLLOW_UP_PADDING:GOAL_PADDING).state!=='ready')return false;
    }
    const score=watch??reading?.score;
    if(goalAlreadyShared(r,interval,followUp?GOAL_FOLLOW_UP_PADDING:GOAL_PADDING,score,watch,described))return false;
    if(watch&&!budget.canReserve(false,true))return false;
    if(r.fallback){
      const offset=r.fallbackSourceOffsetMs??0;
      return r.fallback.observeFusedGoal(Math.max(0,interval.startMs-offset),interval.endMs-offset,watch,center-offset);
    }
    const retainedGoal=(c:Cue|undefined)=>{
      if(c?.hint!=='detected goal')return false;
      if(c.watch||watch&&c.screen&&!sameScoreTransition(watch,c.screen.score))return true;
      return !watch&&(commentaryOnly||!c.commentaryOnly);
    };
    const sameGoal=(c:Cue|undefined)=>{
      if(c?.hint!=='detected goal')return false;
      const prior=c.watch??c.screen?.score;
      if(score&&prior)return sameScoreTransition(score,prior)&&overlap(c.interval,interval)&&(!watch||!!c.watch);
      return retainedGoal(c)&&overlap(c.interval,interval);
    };
    if(r.cues.some(sameGoal)||r.queue.some(j=>sameGoal(j.cue))||sameGoal(r.pinned?.cue))return false;
    r.cues=r.cues.filter(c=>c.hint==='scoreboard'||retainedGoal(c)||!overlap(c.interval,interval));
    r.queue=r.queue.filter(j=>retainedGoal(j.cue)||j.cue?.hint==='scoreboard'||!jobCue(j)||!overlap(jobCue(j)!,interval));
    if(r.pendingEvent&&overlap(eventCue(r.pendingEvent.value),interval))r.pendingEvent=undefined;
    if(r.cues.length>=MAX_CUES){
      const low=r.cues.findIndex(c=>c.hint!=='scoreboard'&&(c.hint!=='detected goal'||watch&&!c.watch));
      if(low<0)return false;
      r.cues.splice(low,1);
    }
    const screen=reading && validClipScoreTransition(reading.score) &&
      reading.lastOldMonoMs>=r.source.mono && reading.firstChangedMonoMs>reading.lastOldMonoMs &&
      reading.firstChangedMonoMs<=now().mono ? {score:{...reading.score},
        span:{startMs:reading.lastOldMonoMs-r.source.mono,endMs:reading.firstChangedMonoMs-r.source.mono}} : undefined;
    r.cues.unshift({interval,hint:'detected goal',received:now(),screen,commentaryOnly,followUp,watch,described});wake();return true;
  }
  function observeFusedGoal(monoMs:number,reading?:{score:ClipScoreTransition;lastOldMonoMs:number;firstChangedMonoMs:number},evidence?:SourceInterval,followUp=false) {
    return observeGoalCut(monoMs,reading,evidence,followUp);
  }
  function observeScoreWatch(change:ScoreWatchChange,playMs?:number){
    const watch={...change,playMs};
    const call=scoreWatchCall(watch);
    if(!call||!validClipScoreTransition(change)||!Number.isFinite(change.firstNewMs)||
      change.firstNewMs<=change.lastOldMs||change.firstNewMs>change.settledMs||change.settledMs>now().mono)return false;
    return observeGoalCut(call.callMs,undefined,call,false,false,watch);
  }
  function observeScoringCall(monoMs:number,evidence:SourceInterval,described=false) {
    return observeGoalCut(monoMs,undefined,evidence,false,true,undefined,described);
  }
  /** A rise in the crowd or the commentator's voice, heard locally (ADR-072), asks for a clip of that stretch the way a spoken cue does. */
  function observeExcitement(startMs:number,endMs:number,hint:'chance'|'excitement'='excitement'){
    const r=run;if(!r||!valid(r)||r.suspended||r.transitioning||!r.source||adBreak()||!budget.canReserve(true)||!Number.isFinite(startMs)||!Number.isFinite(endMs)||startMs<0||endMs<=startMs||endMs-startMs>30000)return false;
    const offset=Math.max(0,now().mono-r.source.mono);if(endMs>offset+1000||offset-endMs>30000)return false;
    if(r.fallback){const offset=r.fallbackSourceOffsetMs??0;return r.fallback.observeExcitement(startMs-offset,endMs-offset,hint)}
    const interval={startMs,endMs};
    if(alreadyShared(r,interval)||r.shared.some(cut=>cut.editor&&sourceWindowContains(cut.source,interval))||
      queuedCues(r).some(c=>overlap(interval,c))||r.cues.length>=MAX_CUES)return false;
    r.cues.push({interval,hint,received:now()});wake();return true;
  }
  /** A bounded visual cue leaves slots available for higher-priority semantic moments. */
  function observeScene(scene:SceneObservation,current:()=>boolean) {
    const r=run,received=now();
    if(!r||!valid(r)||r.suspended||r.transitioning||r.fallback||!r.source||!r.clock||r.recordingRetired||
      adBreak()||!budget.canReserve(!majorScene(scene))||!scoreReadingEnabled(current))return false;
    const {startMonoMs,endMonoMs}=scene;
    if(![startMonoMs,endMonoMs].every(Number.isFinite)||startMonoMs<Math.max(r.source.mono,r.clock.originLatestMonoMs)||
      endMonoMs<=startMonoMs||endMonoMs-startMonoMs>15_000||endMonoMs>received.mono||received.mono-endMonoMs>8_000)return false;
    const interval={startMs:startMonoMs-r.source.mono,endMs:endMonoMs-r.source.mono};
    if(blocked(interval.startMs,interval.endMs)||alreadyShared(r,interval)||pinnedCovers(r,interval))return false;
    // A measured title has more explanatory value than a speculative sound or wide change.
    const replaceable=(cue:Cue|undefined)=>!!cue&&overlap(cue.interval,interval)&&
      (cue.hint==='excitement'||scene.kind==='title'&&cue.hint==='scene'&&cue.scene.kind!=='title');
    r.cues=r.cues.filter(cue=>!replaceable(cue));
    r.queue=r.queue.filter(job=>!replaceable(job.cue));
    if(queuedCues(r).some(cue=>overlap(cue,interval))||r.cues.length>=MAX_CUES)return false;
    r.cues.push({interval,hint:'scene',scene:{...scene},stillEnabled:current,received});
    wake();
    return true;
  }

  /** All three timestamps are from captured frames on this page's monotonic clock. */
  function observeScoreChange(lastOldMonoMs:number,firstChangedMonoMs:number,confirmedMonoMs:number,
    stillEnabled:()=>boolean=()=>true,observedScore?:ClipScoreTransition,outcome?:ScoreClipOutcome) {
    const r=run,received=now();
    if(!r||!valid(r)||r.suspended||!r.source||adBreak()||
      ![lastOldMonoMs,firstChangedMonoMs,confirmedMonoMs,received.mono].every(Number.isFinite)||
      lastOldMonoMs<r.source.mono||lastOldMonoMs>=firstChangedMonoMs||firstChangedMonoMs>=confirmedMonoMs||
      confirmedMonoMs>received.mono||received.mono-firstChangedMonoMs>=SCORE_HIGHLIGHT_LIFETIME_MS||
      firstChangedMonoMs-lastOldMonoMs>SCORE_HIGHLIGHT_LIFETIME_MS||!scoreReadingEnabled(stillEnabled))return false;
    const score=observedScore===undefined?undefined:{...observedScore};
    if(score!==undefined&&!validClipScoreTransition(score))return false;
    // Timed drafts cannot guarantee which capture frames belong to this transition.
    if(r.fallback){say('The current recording method could not place the scoreboard change in a clip.');return false}
    if(r.transitioning||!r.clock||r.recordingRetired||!budget.canReserve(false))return false;
    const origin=Math.max(r.source.mono,r.clock.originLatestMonoMs);
    if(lastOldMonoMs<origin||firstChangedMonoMs-origin<SCORE_CHANGE_MIN_LEAD_MS)return false;
    const startMonoMs=Math.max(origin,Math.min(lastOldMonoMs,firstChangedMonoMs-SCORE_CHANGE_LEAD_MS));
    const selection={startMs:startMonoMs-r.source.mono,endMs:firstChangedMonoMs-r.source.mono};
    // Nearby speech or crowd cues can refer to the same play just after the
    // score graphic changes. Keep that overlap test separate from selection.
    const interval={startMs:selection.startMs,endMs:selection.endMs+SCORE_CHANGE_PADDING.afterMs};
    const evidence={startMs:selection.startMs,endMs:confirmedMonoMs-r.source.mono};
    const sameScore=(cue:Cue|undefined)=>cue?.hint==='scoreboard'&&cue.firstChangedMonoMs===firstChangedMonoMs;
    if(blocked(evidence.startMs,evidence.endMs)||scoreAlreadyCovered(r,selection)||r.cues.some(sameScore)||
      r.queue.some(job=>sameScore(job.cue))||sameScore(r.pinned?.cue))return false;
    const safe=safeRing(r);
    const lastOldMs=lastOldMonoMs-r.source.mono;
    const state=scoreCoreState(safe,r.clock,selection,lastOldMs);
    if(state==='unavailable')return false;
    const tail=state==='sealing'?{lastOldMs,deadlineMonoMs:received.mono+SCORE_CHANGE_SEAL_WAIT_MS}:undefined;
    const cues=r.cues.filter(c=>c.hint!=='excitement'||!overlap(c.interval,interval));
    const speculativeIndex=cues.findIndex(c=>c.hint==='excitement'||c.deferred);
    if(cues.length>=MAX_CUES&&speculativeIndex<0)return false;
    cues.splice(speculativeIndex<0?cues.length:speculativeIndex,cues.length>=MAX_CUES?1:0,
      {interval,hint:'scoreboard',received,selection,evidence,firstChangedMonoMs,stillEnabled,score,tail,outcome});
    r.cues=cues;
    r.queue=r.queue.filter(job=>!lowJob(job)||(!!job.cue&&!overlap(job.cue.interval,interval)));
    wake();return true;
  }
  return {start,stop,wake,observeExcitement,observeScene,observeFusedGoal,observeScoringCall,observeScoreWatch,observeScoreChange,restartRecording,suspendRecording,resumeRecording,canRetainCapture:()=>!!run?.master&&!picker&&!run.fallback&&(!run.transitioning||!!run.suspended)&&run.master.getVideoTracks().some(t=>t.readyState==='live')&&run.master.getTracks().every(t=>t.readyState==='live'),observeTranscript,offerEvent,retainsEvent,inspect(){const last=run?.ring.at(-1);return {active:!!run,picker,publishing,publisherPending:!!closing,pending:run?.queue.length??0,latestMs:last&&last.kind==='media'?last.mediaStartMs+last.durationMs:null}},resetTranscriptContext(){if(!run)return;clearTranscriptContext(run);run.fallback?.resetTranscriptContext()},stats(){
    const legacy=run?.fallback?.stats();
    const retiredBytes=retiredFallbacks.reduce((sum,old)=>sum+old.stats().retainedBytes,0);
    return {active:!!run,picker,drafts:(run?.ring.length?1:0)+(legacy?.drafts||0),
      pending:(run?.queue.length||0)+(legacy?.pending||0),
      retainedBytes:(run?retained(run):detachedBytes)+(legacy?.retainedBytes||0)+retiredBytes,
      activeBytes:(run?.ring.reduce((n,o)=>n+o.bytes.byteLength,0)||0)+(legacy?.activeBytes||0),
      publishing:publishing||!!legacy?.publishing,publisherPending:!!closing||!!legacy?.publisherPending,
      publicationReservations:budget.count()};
  },canStart,get active(){return !!run}};
}

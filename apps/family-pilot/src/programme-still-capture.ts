import {isSharerEditorAdvertising} from './editor-ad-policy';
import {
  programmeStillCaption,programmeStillSpeechText,
  type ProgrammeStillContext,type ProgrammeStillSpeech,
} from './programme-still-caption';
import type {ProgrammeStillInput} from './programme-still-contract';
import {
  openProgrammeStillSampler,programmeStillDifference,
  type ProgrammeStillFrame,type ProgrammeStillImage,
} from './programme-still-frame';

export type ProgrammeStillPacing={openingMs:number; intervalMs:number; afterClipMs:number; adHoldMs:number;
  /** False: no picture just because time has passed. One is taken only when noteMoment() says something is happening,
   * and intervalMs is then the shortest gap between two of them (ADR-130). */
  routine?:boolean};
/** The page beside the stream (ADR-130): a picture for a moment, and none between moments. */
export const momentStillPacing=(gapMs:number,routine:boolean,reduced=()=>true):ProgrammeStillPacing=>routine?RICHER_STILL_PACING:Object.freeze({
  ...RICHER_STILL_PACING,
  get intervalMs(){return reduced()?gapMs:RICHER_STILL_PACING.intervalMs},
  get routine(){return !reduced()},
});
/** The original cadence: a picture a minute. Kept as the default for callers that pass no pacing. */
export const PROGRAMME_STILL_PACING:ProgrammeStillPacing=Object.freeze({
  openingMs:22_000,
  intervalMs:60_000,
  afterClipMs:38_000,
  adHoldMs:28_000,
});
/** The room's cadence since ADR-111: a picture every 30 seconds, about 64 KB a minute at the 32 KB target. */
export const RICHER_STILL_PACING:ProgrammeStillPacing=Object.freeze({
  openingMs:15_000,
  intervalMs:30_000,
  afterClipMs:20_000,
  adHoldMs:28_000,
});
const SAMPLE_SPACING_MS=1_300;
const SAMPLE_MAX_AGE_MS=5_000;
const PUBLISH_MAX_AGE_MS=42_000;
const RETRY_MS=18_000;
const AD_MARGIN_MS=4_000;
const MIN_CHANGE=.024;
const RECENT_COUNT=8;

type CaptureSource={startedAt:number; signal:AbortSignal};
type TimedFrame={frame:ProgrammeStillFrame; mono:number; wall:number; context?:ProgrammeStillContext};
type Pending=ProgrammeStillImage & {mono:number; wall:number; context?:ProgrammeStillContext; shown:Uint8Array[]; revision:number};
type Timer=ReturnType<typeof setTimeout>;
type Dependencies={
  reservePicture?:import('./moment-picture-budget').ReserveMomentPicture;
  publish:(input:ProgrammeStillInput,signal:AbortSignal,current:()=>boolean)=>Promise<unknown>;
  current:()=>boolean;
  busy:()=>boolean;
  advertising:()=>boolean;
  overlapsAdvertising:(startMs:number,endMs:number)=>boolean;
  programmeContext?:(frameMonoMs:number,source:CaptureSource)=>ProgrammeStillContext|undefined;
  now?:()=>number;
  wallNow?:()=>number;
  setTimer?:(task:()=>void,delayMs:number)=>Timer;
  clearTimer?:(timer:Timer)=>void;
  pacing?:ProgrammeStillPacing;
};
type Run={
  track:MediaStreamTrack;
  source:CaptureSource;
  sample:NonNullable<ReturnType<typeof openProgrammeStillSampler>>;
  abort:AbortController;
  removeListeners:()=>void;
  timer?:Timer;
  nextAt:number;
  earliestCueAt:number;
  revision:number;
  speechFromMs:number;
  pending?:Pending;
  speech:ProgrammeStillSpeech[];
  adSpeech:Pick<ProgrammeStillSpeech,'startMs'|'endMs'>[];
  recent:Uint8Array[];
};

/** One small candidate per beat. Delay publication so timely local advertising
 * evidence can veto the picture, including evidence received after capture. */
export function createProgrammeStillCapture(deps:Dependencies){
  const pacing=deps.pacing??PROGRAMME_STILL_PACING;
  const now=deps.now??(()=>performance.now());
  const wallNow=deps.wallNow??Date.now;
  const set=deps.setTimer??setTimeout;
  const clear=deps.clearTimer??clearTimeout;
  let run:Run|undefined, working=false;
  const active=(r:Run)=>run===r&&!r.abort.signal.aborted&&!r.source.signal.aborted&&r.track.readyState==='live';
  const permitted=(r:Run)=>active(r)&&r.track.enabled&&!r.track.muted&&deps.current()&&!deps.busy()&&!deps.advertising();
  const allowedNear=(r:Run,mono:number)=>{
    const at=mono-r.source.startedAt;
    const start=Math.max(0,at-AD_MARGIN_MS),end=at+AD_MARGIN_MS;
    return at>=0&&!r.adSpeech.some(cue=>cue.startMs<end&&cue.endMs>start)&&!deps.overlapsAdvertising(start,end);
  };
  // With no routine pictures the next one has no time until a moment sets it.
  const routineGap=()=>pacing.routine===false?Infinity:pacing.intervalMs;
  function schedule(r:Run,at:number){
    if(r.timer!==undefined)clear(r.timer);
    r.timer=undefined;
    if(!active(r)||!Number.isFinite(at))return;
    r.timer=set(()=>{
      r.timer=undefined;
      void tick(r);
    },Math.max(1,at-now()));
  }
  function stop(){
    const r=run;
    if(!r)return;
    run=undefined;
    if(r.timer!==undefined)clear(r.timer);
    r.pending=undefined;
    r.speech.length=0;
    r.adSpeech.length=0;
    r.recent.length=0;
    r.removeListeners();
    r.abort.abort();
  }
  function invalidate(r:Run){
    r.revision++;
    r.pending=undefined;
    schedule(r,r.nextAt);
  }
  function clearSpeech(r:Run){
    r.speech.length=0;
  }
  function frameContext(r:Run,mono:number):ProgrammeStillContext|undefined{
    // Unavailable optional evidence must not suppress the picture.
    try{
      const local=deps.programmeContext?.(mono,r.source);
      if(local)return {...local,teams:local.teams?.slice(),score:local.score?{...local.score}:local.score,
        priorTeams:local.priorTeams?[...local.priorTeams]:local.priorTeams};
    }catch{}
  }
  function delay(r:Run,ms:number){
    return new Promise<void>(resolve=>{
      const signal=r.abort.signal;
      if(signal.aborted){resolve();return}
      const finish=()=>{clear(timer);signal.removeEventListener('abort',finish);resolve()};
      const timer=set(finish,ms);
      signal.addEventListener('abort',finish,{once:true});
    });
  }
  async function take(r:Run,current:()=>boolean):Promise<TimedFrame|undefined>{
    const requested=now(), wallRequested=wallNow();
    const frame=await r.sample(current);
    const mono=now(),wall=wallNow();
    if(!frame||!current()||mono-requested>SAMPLE_MAX_AGE_MS||wall-wallRequested>SAMPLE_MAX_AGE_MS)return;
    return {frame,mono,wall,context:frameContext(r,mono)};
  }
  async function collect(r:Run,revision:number){
    const current=()=>r.revision===revision&&permitted(r);
    const first=await take(r,current);
    if(!first)return;
    await delay(r,SAMPLE_SPACING_MS);
    if(!current()||now()-first.mono>SAMPLE_MAX_AGE_MS)return;
    const second=await take(r,current);
    if(!second||second.mono-first.mono>SAMPLE_MAX_AGE_MS||second.wall-first.wall>SAMPLE_MAX_AGE_MS||
      programmeStillDifference(first.frame.rgb,second.frame.rgb)<MIN_CHANGE)return;
    const ranked=first.frame.detail>second.frame.detail?[first,second]:[second,first];
    const chosen=ranked.find(frame=>allowedNear(r,frame.mono)&&
      !r.recent.some(rgb=>programmeStillDifference(rgb,frame.frame.rgb)<MIN_CHANGE));
    if(!chosen)return;
    const image=await chosen.frame.encode(current);
    if(image&&current()&&now()-chosen.mono<=SAMPLE_MAX_AGE_MS&&wallNow()-chosen.wall<=SAMPLE_MAX_AGE_MS){
      r.pending={...image,mono:chosen.mono,wall:chosen.wall,context:chosen.context,shown:[first.frame.rgb,second.frame.rgb],revision};
      schedule(r,chosen.mono+pacing.adHoldMs);
    }
  }
  async function tick(r:Run){
    if(!active(r))return;
    const candidate=r.pending;
    const at=now();
    if(candidate&&at<candidate.mono+pacing.adHoldMs){
      schedule(r,candidate.mono+pacing.adHoldMs);return;
    }
    if(!candidate&&at<r.nextAt){schedule(r,r.nextAt);return}
    if(working||!permitted(r)){
      r.pending=undefined;
      r.nextAt=Math.max(r.nextAt,at+RETRY_MS);
      schedule(r,r.nextAt);
      return;
    }
    r.pending=undefined;
    working=true;
    try{
      if(candidate){
        const current=()=>{
          const age=now()-candidate.mono,wallAge=wallNow()-candidate.wall;
          return r.revision===candidate.revision&&age>=0&&age<=PUBLISH_MAX_AGE_MS&&
            wallAge>=0&&wallAge<=PUBLISH_MAX_AGE_MS&&permitted(r)&&allowedNear(r,candidate.mono);
        };
        if(!current())return;
        const {bytes,width,height,wall,mono,context,shown}=candidate;
        r.nextAt=Math.max(r.nextAt,at+routineGap()-pacing.adHoldMs);
        const captionAt=()=>{
          const latest=frameContext(r,mono);
          const sameContext=latest&&latest.title===context?.title&&latest.fixtureNote===context?.fixtureNote&&latest.football===context?.football;
          const evidence=sameContext?{
            ...context,
            ...(latest.score!==undefined?{score:latest.score,clock:latest.clock}:{}),
            ...(latest.priorTeams!==undefined?{priorTeams:latest.priorTeams}:{}),
          }:context;
          return programmeStillCaption(r.speech,mono-r.source.startedAt,evidence);
        };
        let superseded=false;
        const publish=()=>{
          const caption=captionAt();
          superseded=false;
          return deps.publish({bytes,width,height,capturedAtMs:wall,caption},r.abort.signal,()=>{
            if(!current()||superseded)return false;
            // Speech and OCR can still correct a shutter-time observation
            // during signing. Unrelated later evidence leaves it valid.
            superseded=captionAt()!==caption;
            return !superseded;
          });
        };
        const finish=deps.reservePicture?.();
        if(deps.reservePicture&&!finish)return;
        let published=false;
        try{
          try{await publish()}
          catch(error){
            if(!superseded||!current())throw error;
            await publish();
          }
          published=true;
        }finally{finish?.(published)}
        if(active(r)){
          r.earliestCueAt=Math.max(r.earliestCueAt,mono+pacing.intervalMs);
          r.recent.push(...shown);
          r.recent=r.recent.slice(-RECENT_COUNT);
        }
      }else{
        r.nextAt=at+routineGap();
        r.earliestCueAt=Math.max(r.earliestCueAt,at+RETRY_MS);
        await collect(r,r.revision);
      }
    }catch{
      // Unsupported capture, encoder failure and a lost route are local misses.
    }finally{
      working=false;
      if(active(r)&&r.timer===undefined)schedule(r,r.nextAt);
    }
  }
  return {
    start(track:MediaStreamTrack|undefined,source:CaptureSource){
      if(run?.track===track&&run?.source===source)return;
      stop();
      if(!track||track.readyState!=='live'||source.signal.aborted||!Number.isFinite(source.startedAt))return;
      let sample:Run['sample']|undefined;
      try{if(track.getSettings().displaySurface==='browser')sample=openProgrammeStillSampler(track)}catch{return}
      if(!sample)return;
      const r:Run={
        track,source,sample,abort:new AbortController(),nextAt:pacing.routine===false?Infinity:now()+pacing.openingMs,
        earliestCueAt:now()+5_000,revision:0,speechFromMs:0,speech:[],adSpeech:[],recent:[],
        removeListeners(){
          track.removeEventListener('ended',end);
          track.removeEventListener('mute',mute);
          source.signal.removeEventListener('abort',end);
        },
      };
      const end=()=>{if(run===r)stop()};
      const mute=()=>{if(run===r)invalidate(r)};
      run=r;
      track.addEventListener('ended',end,{once:true});
      track.addEventListener('mute',mute);
      source.signal.addEventListener('abort',end,{once:true});
      schedule(r,r.nextAt);
    },
    stop,
    // A local scene, score or sound cue can bring forward a sample. It never
    // describes what the image shows or relaxes the interval after a post.
    noteMoment(){
      const r=run,at=now();
      if(!r||working||r.pending||!permitted(r)||at<r.earliestCueAt||at>=r.nextAt)return;
      r.nextAt=at;
      schedule(r,at);
    },
    noteClip(){
      const r=run;
      if(!r)return;
      r.earliestCueAt=Math.max(r.earliestCueAt,now()+pacing.afterClipMs);
      r.nextAt=Math.max(r.nextAt,r.earliestCueAt);
      invalidate(r);
    },
    observeSpeech(segment:ProgrammeStillSpeech){
      const r=run;
      if(!r||!active(r)||!Number.isFinite(segment.startMs)||!Number.isFinite(segment.endMs)||
        segment.startMs<0||segment.endMs<=segment.startMs||segment.endMs>now()-r.source.startedAt+1_000)return;
      const existing=r.speech.findIndex(entry=>entry.startMs===segment.startMs&&entry.endMs===segment.endMs);
      const text=segment.startMs>=r.speechFromMs?programmeStillSpeechText(segment.text):'';
      if(existing>=0){
        if(r.speech[existing].text===text)return;
        r.speech.splice(existing,1);
      }
      if(isSharerEditorAdvertising(segment.text)){
        r.adSpeech.push({startMs:segment.startMs,endMs:segment.endMs});
        if(r.adSpeech.length>24)r.adSpeech.shift();
        return;
      }
      if(!text)return;
      r.speech.push({...segment,text});
      if(r.speech.length>64)r.speech.shift();
    },
    // A later gap does not erase valid, precisely timed words from the picture
    // already held. Reject words overlapping a recognition window under review.
    discardSpeech(start:number,end:number){
      if(run)run.speech=run.speech.filter(segment=>segment.endMs<=start||segment.startMs>=end);
    },
    clearSpeech(){if(run)clearSpeech(run)},
    resetContext(){
      if(!run)return;
      run.speechFromMs=Math.max(0,now()-run.source.startedAt);
      if(pacing.routine===false)run.nextAt=Infinity;
      else if(!Number.isFinite(run.nextAt))run.nextAt=now()+pacing.openingMs;
      clearSpeech(run);
      invalidate(run);
    },
  };
}

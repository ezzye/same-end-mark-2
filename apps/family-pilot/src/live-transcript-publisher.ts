import type {SpeechWindowEvidence} from './local-transcriber';
import type {TranscriptionSegment} from './transcription-segments';

type Counts = {published:number; failed:number; omitted:number; invalid:number; stale:number};
type Context = {
  current: () => boolean;
  publish: (text:string, startMs:number, endMs:number, current:()=>boolean, concern?:'repetitive-speech', window?:SpeechWindowEvidence) => Promise<unknown>;
  status: (message:string, counts:Counts) => void;
  published?: (entry:unknown, window:SpeechWindowEvidence, current:()=>boolean) => void;
};
type Timers = {now?:()=>number; setTimer?:(callback:()=>void, delay:number)=>unknown; clearTimer?:(handle:unknown)=>void};
type Group = TranscriptionSegment & {at:number;concern?:'repetitive-speech';window?:SpeechWindowEvidence; evidenceGeneration:number};

/** One instance owns pacing and the actual in-flight slot across all source changes. */
export function createLiveTranscriptPublisher(options:Timers = {}) {
  const readClock=options.now ?? (()=>performance.now());
  const setTimer=options.setTimer ?? ((fn, delay)=>setTimeout(fn,delay));
  const clearTimer=options.clearTimer ?? (handle=>clearTimeout(handle as ReturnType<typeof setTimeout>));
  let lastClock=0, lastAttempt=-Infinity, generation=0, evidenceGeneration=0, ctx:Context|undefined;
  let batch:Group[]=[], batchChars=0, batchScheduled=false, queue:Group[]=[], queueChars=0;
  let timer:unknown, timerSet=false, stallTimer:unknown, stallTimerSet=false, inFlight=false, activeChars=0;
  const counts:Counts={published:0,failed:0,omitted:0,invalid:0,stale:0};
  const now=()=>{let value:number;try{value=readClock()}catch{value=lastClock} if(!Number.isFinite(value))value=lastClock;return lastClock=Math.max(lastClock,value)};
  const valid=(c:Context, v:number)=>{try{return ctx===c && generation===v && c.current()}catch{return false}};
  const report=(message:string, context=ctx)=>{try{if(context && valid(context,generation))context.status(message,{...counts})}catch{/* Observers never control publication. */}};
  const cancelStall=()=>{if(stallTimerSet){clearTimer(stallTimer);stallTimerSet=false;stallTimer=undefined}};
  const watchStall=()=>{cancelStall();const c=ctx,v=generation;if(!inFlight||!c||!valid(c,v))return;stallTimerSet=true;stallTimer=setTimer(()=>{stallTimerSet=false;stallTimer=undefined;if(inFlight&&valid(c,v))report('A transcription publication is still pending after 30 seconds; further publication is waiting.',c)},Math.max(0,30000-(now()-lastAttempt)))};
  const cancelTimer=()=>{if(timerSet){clearTimer(timer);timerSet=false;timer=undefined}};
  const omit=(n:number, message:string)=>{if(n){evidenceGeneration++;counts.omitted+=n;report(message)}};
  function invalidate(reason='Some queued transcription was omitted when the source changed.') {
    generation++;
    cancelTimer();
    cancelStall();
    const removed=batch.length+queue.length;
    batch=[];batchChars=0;batchScheduled=false;queue=[];queueChars=0;
    omit(removed,reason);
  }
  function pump() {
    cancelTimer();
    const c=ctx, v=generation;
    if(!c || !valid(c,v) || inFlight)return;
    const t=now();
    while(queue.length && t-queue[0].at>=30000){const old=queue.shift()!;queueChars-=old.text.length;counts.stale++;omit(1,'Some transcription was omitted because it became too old.')}
    if(!queue.length)return;
    const delay=Math.max(0,500-(t-lastAttempt));
    if(delay){timerSet=true;timer=setTimer(()=>{timerSet=false;timer=undefined;pump()},delay);return}
    const group=queue.shift()!;queueChars-=group.text.length;activeChars=group.text.length;inFlight=true;lastAttempt=t;watchStall();
    const current=()=>valid(c,v);let invoked=false;
    // Promise.resolve().then catches synchronous throws and keeps ownership until settlement.
    void Promise.resolve().then(()=>{if(!current()){counts.omitted++;return}invoked=true;return c.publish(group.text,group.startMs,group.endMs,current,group.concern,group.window)}).then(entry=>{
      if(invoked&&current()&&entry&&group.window&&group.evidenceGeneration===evidenceGeneration){try{c.published?.(entry,{...group.window},()=>current()&&group.evidenceGeneration===evidenceGeneration)}catch{/* observers cannot undo publication */}}
      if(invoked&&current()){counts.published++;report(counts.omitted?`Transcription published locally. ${counts.omitted} transcription segments or groups omitted.`:'Transcription published locally.',c)}
    },()=>{counts.failed++;counts.omitted++;if(current())report('A transcription segment could not be shared; transcription is continuing.',c)}).finally(()=>{
      cancelStall();inFlight=false;activeChars=0;pump();
    });
  }
  function flush(v:number) {
    if(v!==generation)return;
    batchScheduled=false;
    const incoming=batch;batch=[];batchChars=0;
    if(!ctx || !valid(ctx,v)){omit(incoming.length,'Some transcription was omitted because the source is no longer current.');return;}
    let group:Group|undefined;
    const push=()=>{if(!group)return;const item=group;group=undefined;
      if(queue.length>=64 || queueChars+activeChars+item.text.length>16000){omit(1,'Some transcription was omitted because sharing is behind.');return}
      queue.push(item);queueChars+=item.text.length;
    };
    for(const s of incoming){
      const text=group ? group.text+' '+s.text : s.text;
      const start=group?Math.min(group.startMs,s.startMs):s.startMs;
      const end=group?Math.max(group.endMs,s.endMs):s.endMs;
      if(group && (text.length>500 || end-start>10000 || group.concern!==s.concern || group.window!==s.window)){push()}
      if(group){if(group.evidenceGeneration!==s.evidenceGeneration){group.window=undefined;group.evidenceGeneration=-1}group.text=text;group.startMs=start;group.endMs=end}
      else group={...s};
    }
    push();pump();
  }
  return {
    start(context:Context){invalidate();ctx=context;watchStall()},
    resetContext(){
      invalidate('Some queued transcription was omitted when the programme changed.');
      watchStall();
    },
    enqueue(segment:TranscriptionSegment,evidence?:SpeechWindowEvidence){
      const c=ctx,v=generation;if(!c||!valid(c,v))return false;
      if(!segment||typeof segment.text!=='string'||!segment.text.trim()||segment.text.length>500||!Number.isFinite(segment.startMs)||!Number.isFinite(segment.endMs)||segment.startMs<0||segment.endMs<=segment.startMs||segment.endMs-segment.startMs>10000){counts.invalid++;omit(1,'An invalid transcription segment was omitted.');return false}
      const text=segment.text.trim();
      if(batch.length>=64||batchChars+text.length>32000){omit(1,'Some transcription was omitted because a result was too large.');return false}
      batch.push({text,startMs:segment.startMs,endMs:segment.endMs,at:now(),concern:evidence?.concern,window:evidence,evidenceGeneration});batchChars+=text.length;
      if(!batchScheduled){batchScheduled=true;queueMicrotask(()=>flush(v))}return true;
    },
    invalidateEvidence(){evidenceGeneration++},
    stop(){invalidate();ctx=undefined},
    stats(){return {...counts,queuedGroups:queue.length,pendingChars:queueChars+activeChars,rawSegments:batch.length,inFlight}}
  };
}

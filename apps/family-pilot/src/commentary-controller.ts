import {correctionAfter,isCorrectionCue,MAX_COMMENTARY_WINDOW_MS} from './commentary-window';
import {editorialWindow,repeatsAcceptedResult} from './commentary-editorial';
import type {CommentaryResult} from './commentary-contract';
import {transcriptNeedsReview} from '../speech-concern.mjs';
import {boundedRequest,CommentaryPublicLimitError} from './ai-request';
import {randomKey} from './authority';
import {validateCommentaryInput,validateCommentaryResult} from './commentary-contract';
import type {TranscriptEntry} from './transcript-room';
const MAX_PENDING_FRAMES=48,MAX_PENDING_AGE_MS=10*60*1000;
type Config={available:boolean;url:string;intervalMs:number;maxRequests:number};
type Context={roomId:string;sourceKey:string;token:string;config:Config;current:()=>boolean;active:()=>boolean;transcripts:()=>TranscriptEntry[];publish:(result:ReturnType<typeof validateCommentaryResult>,snapshot:TranscriptEntry[],current:()=>boolean)=>Promise<unknown>;status:(s:string)=>void;request?:(body:unknown,signal:AbortSignal,purpose:'commentary',current?:()=>boolean,options?:{prepare?:()=>unknown})=>Promise<unknown>};
/** One request at a time; only newly seen signed segments enter a bounded batch. */
export function createCommentaryController(){
 let ctx:Context|undefined,enabled=false,generation=0,abort:AbortController|undefined,timer:ReturnType<typeof setTimeout>|undefined,last=0,count=0;const queued=new Map<string,TranscriptEntry>(),queuedAt=new Map<string,number>(),observed=new Map<string,string>();let accepted:TranscriptEntry[]=[],lastResult:CommentaryResult|undefined,omitted=false,phase='Off',correctionFence=-1,correctionEpoch=0;const attempts=new Map<string,number>();let retryJob:{snapshot:TranscriptEntry[];freshIds:Set<string>}|undefined;
 const status=(c:Context,text:string)=>{phase=text;c.status(omitted?`${text} · Some older excerpts did not receive an AI update.`:text)};
 const markOmitted=(c:Context)=>{omitted=true;status(c,phase)};
 const stopTimer=()=>{if(timer)clearTimeout(timer);timer=undefined};
 function invalidate(){generation++;abort?.abort();abort=undefined;last=performance.now();stopTimer()}
 function currentSnapshot(c:Context,snapshot:TranscriptEntry[]){const now=c.transcripts();return snapshot.every(t=>{const n=now.find(x=>x.id===t.id);return !!n&&JSON.stringify(n)===JSON.stringify(t)})}
 function removeQueued(id:string){queued.delete(id);queuedAt.delete(id);attempts.delete(id)}
 function pruneQueued(c:Context){const now=performance.now(),live=new Map(c.transcripts().map(t=>[t.id,JSON.stringify(t)]));let removed=0;for(const [id,t] of queued){const at=queuedAt.get(id);if(at===undefined||now-at>=MAX_PENDING_AGE_MS||live.get(id)!==JSON.stringify(t)){removeQueued(id);removed++}}if(removed)markOmitted(c)}
 function schedule(){const c=ctx;if(!c||!enabled||!c.current()||!c.active()||abort||timer||!queued.size)return;const delay=Math.max(0,last+c.config.intervalMs-performance.now());timer=setTimeout(()=>{timer=undefined;void run()},delay)}
 async function run(){
  const c=ctx;if(!c||!enabled||!c.current()||!c.active()||abort||!queued.size)return;
  pruneQueued(c);if(!queued.size)return;
  if(count>=c.config.maxRequests){status(c,'Unavailable');return}
  const v=generation,a=abort=new AbortController(),requestId=randomKey();count++;
  const availableAccepted=()=>accepted.filter(t=>currentSnapshot(c,[t]));
  let snapshot=editorialWindow(availableAccepted(),[...queued.values()]),freshIds=new Set(queued.keys()),prepared=false,snapshotCorrectionEpoch=correctionEpoch;
  const job:{state:'queued'|'inflight'|'retryable'|'completed'|'superseded'}={state:'queued'};
  const owned=()=>ctx===c&&enabled&&v===generation&&!a.signal.aborted;
  const fenced=()=>snapshotCorrectionEpoch!==correctionEpoch||(correctionFence>=0&&snapshot.length>0&&Math.max(...snapshot.map(t=>t.endMs))<=correctionFence);
  const valid=()=>{try{return owned()&&c.current()&&owned()&&c.active()&&owned()&&(!prepared||(currentSnapshot(c,snapshot)&&!fenced()&&!correctionAfter(snapshot,[...queued.values()])))&&owned()}catch{return false}};
  const prepare=()=>{
   if(!valid())return;
   pruneQueued(c);const captured=[...queued.values()];
   if(retryJob&&(!currentSnapshot(c,retryJob.snapshot)||retryJob.snapshot.some(t=>retryJob!.freshIds.has(t.id)&&queued.get(t.id)!==t)||correctionAfter(retryJob.snapshot,captured)))retryJob=undefined;
   const fresh=retryJob?.snapshot??editorialWindow(availableAccepted(),captured);
   if(!fresh.length)return;
   validateCommentaryInput(fresh,c.roomId,c.sourceKey);
   if(!valid()||!currentSnapshot(c,fresh)||!owned())return;
   snapshot=fresh;snapshotCorrectionEpoch=correctionEpoch;job.state='inflight';const capturedIds=new Set(captured.map(t=>t.id));freshIds=retryJob?new Set(retryJob.freshIds):new Set(fresh.filter(t=>capturedIds.has(t.id)).map(t=>t.id));prepared=true;
   return {roomId:c.roomId,sourceKey:c.sourceKey,requestId,transcripts:snapshot,freshRefs:snapshot.flatMap((t,i)=>freshIds.has(t.id)?[i+1]:[])};
  };
  status(c,'Generating');const timeout=c.request?undefined:setTimeout(()=>a.abort(),12000);
  try{
   validateCommentaryInput(snapshot,c.roomId,c.sourceKey);if(!valid())return;
   const initial={roomId:c.roomId,sourceKey:c.sourceKey,requestId,transcripts:snapshot,freshRefs:snapshot.flatMap((t,i)=>freshIds.has(t.id)?[i+1]:[])};
   const data=await (c.request?c.request(initial,a.signal,'commentary',valid,{prepare}):(()=>{const body=prepare();if(!body)throw Error('Commentary unavailable');return boundedRequest(c.config.url,{method:'POST',headers:{Authorization:'Bearer '+c.token,'Content-Type':'application/json'},body:JSON.stringify(body),credentials:'omit',redirect:'error'},a.signal)})()) as any;
   prepared=true;if(!valid()){if(ctx===c&&enabled&&v===generation)status(c,'Waiting');return;}
   if(!data||Object.keys(data).sort().join(',')!=='requestId,result'||data.requestId!==requestId)throw Error('Invalid response');
   const result=validateCommentaryResult(data.result,snapshot);job.state='completed';retryJob=undefined;if(!result.text){accepted=[];lastResult=undefined}for(const t of snapshot)if(freshIds.has(t.id)&&queued.get(t.id)===t)removeQueued(t.id);if(result.text&&result.evidence.some(e=>freshIds.has(e.id))&&!repeatsAcceptedResult(result,lastResult)){await c.publish(result,snapshot,valid);if(valid()){accepted=snapshot;lastResult=result}else if(ctx===c&&enabled&&v===generation&&c.current()&&c.active())markOmitted(c)}if(ctx===c&&enabled&&v===generation&&c.current()&&c.active())status(c,'Waiting');
  }catch(error){if(ctx===c&&enabled&&v===generation){if(error instanceof CommentaryPublicLimitError){enabled=false;status(c,error.message)}else {
    // Retry the same unmodified selected window once at the ordinary cadence.
    // After two failures release it visibly so later independent windows progress.
    const retryCurrent=()=>{try{return ctx===c&&enabled&&v===generation&&c.current()&&c.active()&&currentSnapshot(c,snapshot)&&!fenced()&&!correctionAfter(snapshot,[...queued.values()])}catch{return false}};
    if(job.state!=='completed'&&retryCurrent()){job.state='retryable';const first=snapshot.find(t=>freshIds.has(t.id)&&queued.get(t.id)===t);if(first){const n=(attempts.get(first.id)??0)+1;attempts.set(first.id,n);if(n<2)retryJob={snapshot:[...snapshot],freshIds:new Set(freshIds)};else{job.state='superseded';retryJob=undefined;accepted=[];lastResult=undefined;for(const t of snapshot)if(freshIds.has(t.id)&&queued.get(t.id)===t)removeQueued(t.id);markOmitted(c)}}}
    if(job.state==='completed')markOmitted(c);status(c,'Error')}}}
  finally{clearTimeout(timeout);if(abort===a)abort=undefined;if(ctx===c&&enabled&&v===generation){last=performance.now();stopTimer();schedule()}}
 }
 return {attach(c:Context){invalidate();ctx=c;enabled=false;omitted=false;count=0;last=0;queued.clear();queuedAt.clear();attempts.clear();retryJob=undefined;correctionFence=-1;correctionEpoch=0;observed.clear();accepted=[];lastResult=undefined;status(c,c.config.available?'Off':'Unavailable')},enable(on:boolean){invalidate();enabled=on;omitted=false;queued.clear();queuedAt.clear();attempts.clear();retryJob=undefined;correctionFence=-1;correctionEpoch=0;observed.clear();accepted=[];lastResult=undefined;last=performance.now();const c=ctx;if(!c)return;if(!on){status(c,'Off');return}if(!c.config.available){enabled=false;status(c,'Unavailable');return}for(const t of c.transcripts())observed.set(t.id,JSON.stringify(t));status(c,'Waiting')},observe(){const c=ctx;if(!c||!enabled)return;for(const t of c.transcripts()){const raw=JSON.stringify(t),old=observed.get(t.id);if(old===raw)continue;observed.set(t.id,raw);
  // A new or revised cue fences old work, even when noisy or overlong. It
  // still must meet ordinary safeguards before entering a model request.
  const cue=c.active()&&isCorrectionCue(t.text);
  // An observed cue fences all earlier dispatches even when signed source
  // offsets overlap or the correction arrives out of order.
  if(cue){correctionEpoch++;retryJob=undefined;if(t.startMs>=correctionFence){correctionFence=t.startMs;let removed=0;for(const [id,prior] of queued)if(id!==t.id&&prior.startMs<=correctionFence){removeQueued(id);removed++}if(removed)markOmitted(c)}accepted=[];lastResult=undefined}
  if(old!==undefined){removeQueued(t.id);accepted=[];lastResult=undefined;invalidate();status(c,'Waiting')}else if(c.active()){
  if(t.startMs<correctionFence||(!cue&&t.startMs===correctionFence)){markOmitted(c);continue}
  if(transcriptNeedsReview(t)||t.endMs-t.startMs>MAX_COMMENTARY_WINDOW_MS)continue;
  if(queued.size>=MAX_PENDING_FRAMES){removeQueued(queued.keys().next().value!);markOmitted(c)}queued.set(t.id,t);queuedAt.set(t.id,performance.now())}}if(observed.size>2000){const keep=new Set(c.transcripts().map(t=>t.id));for(const id of observed.keys())if(!keep.has(id))observed.delete(id)}schedule()},resetSource(){invalidate();omitted=false;queued.clear();queuedAt.clear();attempts.clear();retryJob=undefined;correctionFence=-1;correctionEpoch=0;observed.clear();accepted=[];lastResult=undefined;for(const t of ctx?.transcripts()||[])observed.set(t.id,JSON.stringify(t));last=performance.now();if(ctx)status(ctx,enabled?'Waiting':'Off')},detach(){invalidate();enabled=false;omitted=false;ctx=undefined;queued.clear();queuedAt.clear();attempts.clear();retryJob=undefined;correctionFence=-1;correctionEpoch=0;observed.clear();accepted=[];lastResult=undefined}};
}

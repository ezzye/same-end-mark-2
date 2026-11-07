import {latestCommentaryWindow,commentaryWindowCurrent} from './commentary-window';
import {transcriptNeedsReview} from '../speech-concern.mjs';
import {boundedRequest,CommentaryPublicLimitError} from './ai-request';
import {randomKey} from './authority';
import {validateCommentaryInput,validateCommentaryResult} from './commentary-contract';
import type {TranscriptEntry} from './transcript-room';
type Config={available:boolean;url:string;intervalMs:number;maxRequests:number};
type Context={roomId:string;sourceKey:string;token:string;config:Config;current:()=>boolean;active:()=>boolean;transcripts:()=>TranscriptEntry[];publish:(result:ReturnType<typeof validateCommentaryResult>,snapshot:TranscriptEntry[],current:()=>boolean)=>Promise<unknown>;status:(s:string)=>void;request?:(body:unknown,signal:AbortSignal,purpose:'commentary',current?:()=>boolean,options?:{prepare?:()=>unknown})=>Promise<unknown>};
/** One request at a time; only newly seen signed segments enter a bounded batch. */
export function createCommentaryController(){
 let ctx:Context|undefined,enabled=false,generation=0,abort:AbortController|undefined,timer:ReturnType<typeof setTimeout>|undefined,last=0,count=0;const queued=new Map<string,TranscriptEntry>(),observed=new Map<string,string>();
 const stopTimer=()=>{if(timer)clearTimeout(timer);timer=undefined};
 function invalidate(){generation++;abort?.abort();abort=undefined;last=performance.now();stopTimer()}
 function currentSnapshot(c:Context,snapshot:TranscriptEntry[]){const now=c.transcripts();return snapshot.every(t=>{const n=now.find(x=>x.id===t.id);return !!n&&JSON.stringify(n)===JSON.stringify(t)})}
 function schedule(){const c=ctx;if(!c||!enabled||!c.current()||!c.active()||abort||timer||!queued.size)return;const delay=Math.max(0,last+c.config.intervalMs-performance.now());timer=setTimeout(()=>{timer=undefined;void run()},delay)}
 async function run(){
  const c=ctx;if(!c||!enabled||!c.current()||!c.active()||abort||!queued.size)return;
  if(count>=c.config.maxRequests){c.status('Unavailable');return}
  const v=generation,a=abort=new AbortController(),requestId=randomKey();count++;
  let snapshot=latestCommentaryWindow([...queued.values()]),prepared=false;
  const owned=()=>ctx===c&&enabled&&v===generation&&!a.signal.aborted;
  const valid=()=>{try{return owned()&&c.current()&&owned()&&c.active()&&owned()&&(!prepared||(currentSnapshot(c,snapshot)&&commentaryWindowCurrent(snapshot,[...queued.values()])))&&owned()}catch{return false}};
  const prepare=()=>{
   if(!valid())return;
   const captured=[...queued.values()],fresh=latestCommentaryWindow(captured);
   if(!fresh.length)return;
   validateCommentaryInput(fresh,c.roomId,c.sourceKey);
   if(!valid()||!currentSnapshot(c,fresh)||!owned())return;
   snapshot=fresh;prepared=true;
   for(const t of captured)if(queued.get(t.id)===t)queued.delete(t.id);
   return {roomId:c.roomId,sourceKey:c.sourceKey,requestId,transcripts:snapshot};
  };
  c.status('Generating');const timeout=c.request?undefined:setTimeout(()=>a.abort(),12000);
  try{
   validateCommentaryInput(snapshot,c.roomId,c.sourceKey);if(!valid())return;
   const initial={roomId:c.roomId,sourceKey:c.sourceKey,requestId,transcripts:snapshot};
   const data=await (c.request?c.request(initial,a.signal,'commentary',valid,{prepare}):(()=>{const body=prepare();if(!body)throw Error('Commentary unavailable');return boundedRequest(c.config.url,{method:'POST',headers:{Authorization:'Bearer '+c.token,'Content-Type':'application/json'},body:JSON.stringify(body),credentials:'omit',redirect:'error'},a.signal)})()) as any;
   prepared=true;if(!valid())return;
   // A custom request implementation may not support preparation; consume its exact initial evidence.
   for(const t of snapshot)if(queued.get(t.id)===t)queued.delete(t.id);
   if(!data||Object.keys(data).sort().join(',')!=='requestId,result'||data.requestId!==requestId)throw Error('Invalid response');
   const result=validateCommentaryResult(data.result,snapshot);if(result.text)await c.publish(result,snapshot,valid);if(valid())c.status('Waiting');
  }catch(error){if(ctx===c&&enabled&&v===generation){if(error instanceof CommentaryPublicLimitError){enabled=false;c.status(error.message)}else c.status('Error')}}
  finally{clearTimeout(timeout);if(abort===a)abort=undefined;if(ctx===c&&enabled){last=performance.now();stopTimer();schedule()}}
 }
 return {attach(c:Context){invalidate();ctx=c;enabled=false;count=0;last=0;queued.clear();observed.clear();c.status(c.config.available?'Off':'Unavailable')},enable(on:boolean){invalidate();enabled=on;queued.clear();observed.clear();last=performance.now();const c=ctx;if(!c)return;if(!on){c.status('Off');return}if(!c.config.available){enabled=false;c.status('Unavailable');return}for(const t of c.transcripts())observed.set(t.id,JSON.stringify(t));c.status('Waiting')},observe(){const c=ctx;if(!c||!enabled)return;for(const t of c.transcripts()){const raw=JSON.stringify(t),old=observed.get(t.id);if(old===raw)continue;observed.set(t.id,raw);if(old!==undefined){queued.delete(t.id);invalidate();c.status('Waiting')}else if(c.active()&&!transcriptNeedsReview(t)){if(queued.size>=6)queued.delete(queued.keys().next().value!);queued.set(t.id,t)}}if(observed.size>2000){const keep=new Set(c.transcripts().map(t=>t.id));for(const id of observed.keys())if(!keep.has(id))observed.delete(id)}schedule()},resetSource(){invalidate();queued.clear();observed.clear();for(const t of ctx?.transcripts()||[])observed.set(t.id,JSON.stringify(t));last=performance.now();ctx?.status(enabled?'Waiting':'Off')},detach(){invalidate();enabled=false;ctx=undefined;queued.clear();observed.clear()}};
}

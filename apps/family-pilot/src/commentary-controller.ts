import {randomKey} from './authority';
import {validateCommentaryInput,validateCommentaryResult} from './commentary-contract';
import type {TranscriptEntry} from './transcript-room';
type Config={available:boolean;url:string;intervalMs:number;maxRequests:number};
type Context={roomId:string;sourceKey:string;token:string;config:Config;current:()=>boolean;active:()=>boolean;transcripts:()=>TranscriptEntry[];publish:(result:ReturnType<typeof validateCommentaryResult>,snapshot:TranscriptEntry[],current:()=>boolean)=>Promise<unknown>;status:(s:string)=>void};
const RESPONSE_LIMIT=12*1024;
/** The deadline covers headers and body, including implementations that ignore abort. */
async function boundedRequest(url:string,init:RequestInit,signal:AbortSignal):Promise<unknown>{
 let reader:ReadableStreamDefaultReader<Uint8Array>|undefined;
 const cancel=()=>{try{void reader?.cancel().catch(()=>{})}catch{}};
 let rejectAbort:(e:Error)=>void=()=>{};
 const interrupted=new Promise<never>((_,reject)=>{rejectAbort=reject});
 const onAbort=()=>{cancel();rejectAbort(Error('Request cancelled'))};
 signal.addEventListener('abort',onAbort,{once:true});
 if(signal.aborted)onAbort();
 const work=(async()=>{
  const response=await fetch(url,{...init,signal});
  if(signal.aborted){try{void response.body?.cancel().catch(()=>{})}catch{}throw Error('Request cancelled')}
  if(!response.ok){try{void response.body?.cancel().catch(()=>{})}catch{}throw Error('Request failed')}
  if(!response.body)throw Error('Response body missing');
  reader=response.body.getReader();let size=0;const chunks:Uint8Array[]=[];
  try{while(true){const part=await reader.read();if(signal.aborted)throw Error('Request cancelled');if(part.done)break;size+=part.value.byteLength;if(size>RESPONSE_LIMIT)throw Error('Response too large');chunks.push(part.value)}
   const joined=new Uint8Array(size);let offset=0;for(const chunk of chunks){joined.set(chunk,offset);offset+=chunk.byteLength}return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(joined));
  }catch(e){cancel();throw e}finally{try{reader.releaseLock()}catch{}}
 })();
 try{return await Promise.race([work,interrupted])}finally{signal.removeEventListener('abort',onAbort)}
}
/** One request at a time; only newly seen signed segments enter a bounded batch. */
export function createCommentaryController(){
 let ctx:Context|undefined,enabled=false,generation=0,abort:AbortController|undefined,timer:ReturnType<typeof setTimeout>|undefined,last=0,count=0;const queued=new Map<string,TranscriptEntry>(),observed=new Map<string,string>();
 const stopTimer=()=>{if(timer)clearTimeout(timer);timer=undefined};
 function invalidate(){generation++;abort?.abort();abort=undefined;last=performance.now();stopTimer()}
 function currentSnapshot(c:Context,snapshot:TranscriptEntry[]){const now=c.transcripts();return snapshot.every(t=>{const n=now.find(x=>x.id===t.id);return !!n&&JSON.stringify(n)===JSON.stringify(t)})}
 function schedule(){const c=ctx;if(!c||!enabled||!c.current()||!c.active()||abort||timer||!queued.size)return;const delay=Math.max(0,last+c.config.intervalMs-performance.now());timer=setTimeout(()=>{timer=undefined;void run()},delay)}
 async function run(){const c=ctx;if(!c||!enabled||!c.current()||!c.active()||abort||!queued.size)return;if(count>=c.config.maxRequests){c.status('Unavailable');return}const snapshot=[...queued.values()].slice(0,6);for(const t of snapshot)queued.delete(t.id);const v=generation,a=abort=new AbortController();count++;const valid=()=>ctx===c&&enabled&&v===generation&&!a.signal.aborted&&c.current()&&c.active()&&currentSnapshot(c,snapshot);c.status('Generating');const timeout=setTimeout(()=>a.abort(),12000);try{validateCommentaryInput(snapshot,c.roomId,c.sourceKey);if(!valid())return;const requestId=randomKey();const data=await boundedRequest(c.config.url,{method:'POST',headers:{Authorization:'Bearer '+c.token,'Content-Type':'application/json'},body:JSON.stringify({roomId:c.roomId,sourceKey:c.sourceKey,requestId,transcripts:snapshot}),credentials:'omit',redirect:'error'},a.signal) as any;if(!valid())return;if(!data||Object.keys(data).sort().join(',')!=='requestId,result'||data.requestId!==requestId)throw Error('Invalid response');const result=validateCommentaryResult(data.result,snapshot);if(result.text)await c.publish(result,snapshot,valid);if(valid())c.status('Waiting')}catch{if(ctx===c&&enabled&&v===generation)c.status('Error')}finally{clearTimeout(timeout);if(abort===a)abort=undefined;if(ctx===c&&enabled){last=performance.now();stopTimer();schedule()}}}
 return {attach(c:Context){invalidate();ctx=c;enabled=false;count=0;last=0;queued.clear();observed.clear();c.status(c.config.available?'Off':'Unavailable')},enable(on:boolean){invalidate();enabled=on;queued.clear();observed.clear();last=performance.now();const c=ctx;if(!c)return;if(!on){c.status('Off');return}if(!c.config.available){enabled=false;c.status('Unavailable');return}for(const t of c.transcripts())observed.set(t.id,JSON.stringify(t));c.status('Waiting')},observe(){const c=ctx;if(!c||!enabled)return;for(const t of c.transcripts()){const raw=JSON.stringify(t),old=observed.get(t.id);if(old===raw)continue;observed.set(t.id,raw);if(old!==undefined){queued.delete(t.id);invalidate();c.status('Waiting')}else if(c.active()){if(queued.size>=6)queued.delete(queued.keys().next().value!);queued.set(t.id,t)}}if(observed.size>2000){const keep=new Set(c.transcripts().map(t=>t.id));for(const id of observed.keys())if(!keep.has(id))observed.delete(id)}schedule()},resetSource(){invalidate();queued.clear();observed.clear();for(const t of ctx?.transcripts()||[])observed.set(t.id,JSON.stringify(t));last=performance.now();ctx?.status(enabled?'Waiting':'Off')},detach(){invalidate();enabled=false;ctx=undefined;queued.clear();observed.clear()}};
}

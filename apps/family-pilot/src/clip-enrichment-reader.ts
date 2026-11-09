import type {ClipCard} from './clip-contract';
type Input={card:ClipCard;parts:Uint8Array[];manifestBytes?:Uint8Array};
type Consumer={signal:AbortSignal;resolve:(value:Input)=>void;reject:(reason:unknown)=>void;abort:()=>void;done:boolean};
type Job={id:string;binding:string|undefined;generation:number;controller:AbortController;consumers:Set<Consumer>;settled:boolean};
const cancelled=()=>new DOMException('Clip enrichment cancelled','AbortError');
const MAX_WAITERS=4;
/** One underlying read and two queued distinct clips; each consumer owns its buffers. */
export function createClipEnrichmentReader(read:(id:string,signal:AbortSignal)=>Promise<Input>, binding?:(id:string)=>string|undefined){
 let running:Job|undefined,generation=0;const queue:Job[]=[];
 function finish(consumer:Consumer,error?:unknown,value?:Input){if(consumer.done)return;consumer.done=true;consumer.signal.removeEventListener('abort',consumer.abort);if(error!==undefined)consumer.reject(error);else consumer.resolve(value!)}
 function cancelJob(job:Job){job.controller.abort();const i=queue.indexOf(job);if(i>=0)queue.splice(i,1)}
 function pump(){
  if(running)return;const job=queue.shift();if(!job)return;
  if(job.generation!==generation||!job.consumers.size||job.controller.signal.aborted){for(const c of job.consumers)finish(c,cancelled());job.consumers.clear();pump();return}
  running=job;
  Promise.resolve().then(()=>{if(job.controller.signal.aborted)throw cancelled();return read(job.id,job.controller.signal)}).then(value=>{
   job.settled=true;let bound=true;try{bound=!binding||binding(job.id)===job.binding&&value.card.signature===job.binding}catch{bound=false}const error=job.generation!==generation||job.controller.signal.aborted||!bound?cancelled():undefined;
   const consumers=[...job.consumers];
   if(error){for(const c of consumers)finish(c,error)}else{
    // One recipient owns the source buffers; each other recipient gets bounded
    // independent copies. These active buffers are outside retained-room totals.
    try {
     const values=consumers.map((_,i)=>({card:structuredClone(value.card),parts:i===0?value.parts:value.parts.map(part=>part.slice()),...(value.manifestBytes?{manifestBytes:value.manifestBytes.slice()}: {})}));
     for(let i=0;i<consumers.length;i++)finish(consumers[i],undefined,values[i]);
    } catch(error) { for(const c of consumers)finish(c,error??Error('Clip copy failed')); }
   }job.consumers.clear();
  },error=>{job.settled=true;for(const c of job.consumers)finish(c,error??Error('Clip enrichment read failed'));job.consumers.clear()}).finally(()=>{if(running===job)running=undefined;pump()});
 }
 return {
  /** Each consumer owns its result; matching requests share only the verified read. */
  read(id:string,signal:AbortSignal):Promise<Input>{
   if(signal.aborted)return Promise.reject(cancelled());
   let snapshot:string|undefined;try{snapshot=binding?.(id)}catch{return Promise.reject(Error('Clip unavailable'))}if(binding&&!snapshot)return Promise.reject(Error('Clip unavailable'));
   let job=[running,...queue].find(x=>x&&x.id===id&&x.binding===snapshot&&x.generation===generation&&!x.controller.signal.aborted&&!x.settled);
   if(!job){if(running&&queue.length>=2)return Promise.reject(Error('Clip enrichment queue full'));job={id,binding:snapshot,generation,controller:new AbortController(),consumers:new Set(),settled:false};queue.push(job)}
   if(job.consumers.size>=MAX_WAITERS)return Promise.reject(Error('Clip enrichment waiter limit'));
   const target=job;
   return new Promise((resolve,reject)=>{const c:Consumer={signal,resolve,reject,done:false,abort:()=>{}};c.abort=()=>{target.consumers.delete(c);finish(c,cancelled());if(!target.consumers.size){cancelJob(target);if(!running)pump()}};target.consumers.add(c);signal.addEventListener('abort',c.abort,{once:true});if(signal.aborted)c.abort();else pump()});
  },
  clear(){generation++;if(running){running.controller.abort();for(const c of running.consumers)finish(c,cancelled());running.consumers.clear()}for(const job of queue.splice(0)){job.controller.abort();for(const c of job.consumers)finish(c,cancelled());job.consumers.clear()}},
 };
}

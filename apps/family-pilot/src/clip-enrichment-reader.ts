import type {ClipCard} from './clip-contract';
type Input={card:ClipCard;parts:Uint8Array[]};
type Job={id:string;signal:AbortSignal;controller:AbortController;generation:number;done:boolean;resolve:(value:Input)=>void;reject:(reason:unknown)=>void;abort:()=>void};
const cancelled=()=>new DOMException('Clip enrichment cancelled','AbortError');
/** One actual read at a time, including while a cancelled underlying read is settling. */
export function createClipEnrichmentReader(read:(id:string,signal:AbortSignal)=>Promise<Input>){
 let running:Job|undefined,generation=0;const queue:Job[]=[];
 const finish=(job:Job,error?:unknown,value?:Input)=>{if(job.done)return;job.done=true;job.signal.removeEventListener('abort',job.abort);if(error!==undefined)job.reject(error);else job.resolve(value!)};
 const pump=()=>{if(running)return;const job=queue.shift();if(!job)return;if(job.signal.aborted||job.generation!==generation){finish(job,cancelled());pump();return}running=job;Promise.resolve().then(()=>{if(job.controller.signal.aborted)throw cancelled();return read(job.id,job.controller.signal)}).then(value=>{if(job.generation!==generation||job.controller.signal.aborted)finish(job,cancelled());else finish(job,undefined,value)},error=>finish(job,error??Error('Clip enrichment read failed'))).finally(()=>{if(running===job)running=undefined;pump()})};
 return {
  read(id:string,signal:AbortSignal):Promise<Input>{if(signal.aborted)return Promise.reject(cancelled());if(running&&queue.length>=2)return Promise.reject(Error('Clip enrichment queue full'));return new Promise((resolve,reject)=>{const job:Job={id,signal,controller:new AbortController(),generation,done:false,resolve,reject,abort:()=>{}};job.abort=()=>{job.controller.abort();const index=queue.indexOf(job);if(index>=0)queue.splice(index,1);finish(job,cancelled());if(!running)pump()};signal.addEventListener('abort',job.abort,{once:true});queue.push(job);pump()})},
  clear(){generation++;if(running){running.controller.abort();finish(running,cancelled())}for(const job of queue.splice(0)){job.controller.abort();finish(job,cancelled())}},
 };
}

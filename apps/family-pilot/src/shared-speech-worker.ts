import {ASR_RUNTIME} from '../asr-assets.mjs';

export type SpeechSegment = {text:string; startMs:number; endMs:number};
export type SpeechResult = {segments:SpeechSegment[]; omittedSegments:number; adjustedSegments:number};
export type SpeechLease = {
  ready: Promise<void>;
  submit(pcm:Float32Array, callbacks:{result:(result:SpeechResult)=>void; error:(error:Error)=>void}): void;
  release():void;
};
type Priority = 'live'|'clip';
type Lease = {priority:Priority; active:boolean; onFatal:(error:Error)=>void; signal?:AbortSignal; abort?:()=>void; rejectReady:(error:Error)=>void};
type Job = {id:number; lease:Lease; pcm:Float32Array; duration:number; result:(result:SpeechResult)=>void; error:(error:Error)=>void; cancelled:boolean};
const MAX_HEAP=768*1024*1024, MIN_SAMPLES=16000, MAX_SAMPLES=160000;
const cancelled=()=>new DOMException('Transcription cancelled.','AbortError');
const safely=(fn:()=>void)=>{try{fn()}catch{/* Consumer callbacks do not own the shared worker. */}};

/** One model worker, one running request and at most one pending request per priority. */
export function createSharedSpeechWorker(model:Uint8Array): {readonly closed:boolean; acquire(priority:Priority, options?:{signal?:AbortSignal; onFatal?:(error:Error)=>void}):SpeechLease} {
  let worker:Worker|undefined, ready=false, dead=false, nextId=0;
  let running:Job|undefined, pendingLive:Job|undefined, pendingClip:Job|undefined;
  let timer:ReturnType<typeof setTimeout>|undefined;
  let resolveReady!:()=>void, rejectReady!:(error:Error)=>void;
  let readiness:Promise<void>;
  function resetReadiness(){readiness=new Promise<void>((resolve,reject)=>{resolveReady=resolve;rejectReady=reject});void readiness.catch(()=>{})}
  resetReadiness();
  const leases=new Set<Lease>();
  const clearTimer=()=>{if(timer)clearTimeout(timer);timer=undefined};
  const rejectJob=(job:Job|undefined,error:Error)=>{if(job&&!job.cancelled){job.cancelled=true;safely(()=>job.error(error))}};
  function terminate(){clearTimer();if(worker){worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;worker.terminate();worker=undefined}}
  function fatal(error:Error){
    if(dead)return;dead=true;terminate();rejectReady(error);
    const jobs=[running,pendingLive,pendingClip];running=pendingLive=pendingClip=undefined;
    for(const job of jobs)rejectJob(job,error);
    for(const lease of [...leases]){lease.active=false;lease.signal?.removeEventListener('abort',lease.abort!);lease.rejectReady(error);safely(()=>lease.onFatal(error))}leases.clear();
  }
  function startWorker(){
    if(dead||worker)return;
    try{
      const instance=new Worker(ASR_RUNTIME.worker);worker=instance;
      instance.onerror=e=>{if(worker!==instance)return;e.preventDefault();fatal(Error('Local transcription worker failed.'))};
      instance.onmessageerror=()=>{if(worker===instance)fatal(Error('Local transcription worker message failed.'))};
      instance.onmessage=e=>{if(worker===instance)message(e.data)};
      timer=setTimeout(()=>fatal(Error('Local transcription did not start in time.')),45000);
      const copy=model.slice().buffer;instance.postMessage({type:'init',model:copy},[copy]);
    }catch(error){fatal(error instanceof Error?error:Error('Local transcription worker failed.'))}
  }
  function preemptClip(){
    if(!running||running.lease.priority!=='clip')return;
    const interrupted=running;running=undefined;
    terminate();ready=false;resetReadiness();startWorker();
    rejectJob(interrupted,Error('Clip speech interrupted by live transcription.'));
  }
  function pump(){
    if(dead||!ready||running)return;
    const job=pendingLive||pendingClip;if(!job)return;
    if(job===pendingLive)pendingLive=undefined;else pendingClip=undefined;
    if(!job.lease.active){rejectJob(job,cancelled());pump();return}
    running=job;timer=setTimeout(()=>fatal(Error('Local transcription could not keep up.')),45000);
    try{worker!.postMessage({type:'chunk',id:job.id,pcm:job.pcm.buffer},[job.pcm.buffer])}catch(error){fatal(error instanceof Error?error:Error('Local transcription worker failed.'))}
  }
  function release(lease:Lease){
    if(!lease.active)return;lease.active=false;lease.signal?.removeEventListener('abort',lease.abort!);leases.delete(lease);lease.rejectReady(cancelled());
    if(pendingLive?.lease===lease){rejectJob(pendingLive,cancelled());pendingLive=undefined}
    if(pendingClip?.lease===lease){rejectJob(pendingClip,cancelled());pendingClip=undefined}
    if(running?.lease===lease)rejectJob(running,cancelled());
    if(!leases.size){dead=true;terminate();rejectReady(cancelled());running=undefined;return}
    pump();
  }
  function message(value:any){
    if(dead)return;
    try{
      if(value?.type==='error')throw Error('The local speech engine could not complete this audio window.');
      if(!Number.isSafeInteger(value?.memoryBytes)||value.memoryBytes<0||value.memoryBytes>MAX_HEAP)throw Error('Invalid local speech memory report.');
      if(value.type==='ready'){if(ready)throw Error('Unexpected local speech readiness.');ready=true;clearTimer();resolveReady();pump();return}
      if(value.type!=='result'||!running||value.id!==running.id||!Array.isArray(value.segments)||value.segments.length>64)throw Error('Unexpected local speech result.');
      const omitted=value.omittedSegments??0,adjusted=value.adjustedSegments??0;
      if(![omitted,adjusted].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=64))throw Error('Invalid local speech timing report.');
      const job=running, duration=job.duration;
      const segments:SpeechSegment[]=value.segments.map((s:any)=>{
        if(!s||typeof s.text!=='string'||s.text.length>500||typeof s.startMs!=='number'||typeof s.endMs!=='number'||!Number.isFinite(s.startMs)||!Number.isFinite(s.endMs)||s.startMs<0||s.endMs>duration||s.endMs<=s.startMs)throw Error('Invalid local speech timing.');
        return {text:s.text,startMs:s.startMs,endMs:s.endMs};
      });
      clearTimer();running=undefined;
      if(!job.cancelled&&job.lease.active)safely(()=>job.result({segments,omittedSegments:omitted,adjustedSegments:adjusted}));
      pump();
    }catch(error){fatal(error instanceof Error?error:Error('Local transcription failed.'))}
  }
  return {get closed(){return dead},acquire(priority,options={}){
    if(dead)throw Error('Local speech worker is closed.');
    if(priority!=='live'&&priority!=='clip')throw Error('Invalid speech priority.');
    if(options.signal?.aborted)throw cancelled();
    const lease:Lease={priority,active:true,onFatal:options.onFatal||(()=>{}),signal:options.signal,rejectReady:()=>{}};
    lease.abort=()=>release(lease);leases.add(lease);options.signal?.addEventListener('abort',lease.abort,{once:true});
    if(priority==='live')preemptClip();
    let rejectLeaseReady!:(error:Error)=>void;
    const leaseReady=new Promise<void>((resolve,reject)=>{rejectLeaseReady=reject;readiness.then(resolve,reject)});
    lease.rejectReady=rejectLeaseReady;
    void leaseReady.catch(()=>{});
    if(!lease.active)rejectLeaseReady(cancelled());
    startWorker();
    return {ready:leaseReady,release:()=>release(lease),submit(pcm,callbacks){
      if(!lease.active||dead){safely(()=>callbacks.error(cancelled()));return}
      if(!(pcm instanceof Float32Array)||pcm.length<MIN_SAMPLES||pcm.length>MAX_SAMPLES||pcm.byteOffset!==0||pcm.byteLength!==pcm.buffer.byteLength||pcm.some(sample=>!Number.isFinite(sample)||Math.abs(sample)>1)){safely(()=>callbacks.error(Error('Invalid speech audio window.')));return}
      const job:Job={id:++nextId,lease,pcm,duration:pcm.length/16,result:callbacks.result,error:callbacks.error,cancelled:false};
      if(priority==='live'){if(pendingLive)rejectJob(pendingLive,Error('Speech window superseded.'));pendingLive=job;preemptClip()}
      else {if(pendingClip){rejectJob(job,Error('Clip speech queue is full.'));return}pendingClip=job}
      pump();
    }};
  }};
}

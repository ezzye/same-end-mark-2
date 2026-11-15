// Direct ownership of the pinned tesseract.js 6.0.1 worker protocol avoids the
// library's createWorker startup promise, which cannot expose or cancel its worker
// while language loading or initialization is pending. No global Worker is patched.
const DEFAULT_PARAMETERS:Record<string,string>={tessedit_char_whitelist:'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789:-+ '};
type Paths={worker:string;core:string;lang:string};
type WorkerLike={postMessage(data:unknown):void;terminate():void;onmessage:((event:{data:any})=>void)|null;onerror:((event:any)=>void)|null};
type Options={signal?:AbortSignal;timeoutMs?:number;makeWorker?:(url:string)=>WorkerLike;setTimer?:(fn:()=>void,ms:number)=>unknown;clearTimer?:(timer:unknown)=>void};

/** The bounded startup owns the same-origin worker from construction through close. */
export async function createScreenReadingEngine(paths:Paths,parameters:Record<string,string>=DEFAULT_PARAMETERS,options:Options={}) {
 const started=performance.now(),signal=options.signal;
 const abortError=()=>new DOMException('Screen reading stopped','AbortError');
 if(signal?.aborted)throw abortError();
 if(typeof location!=='undefined')for(const path of Object.values(paths))if(new URL(path,location.href).origin!==location.origin)throw Error('Screen reading assets must be same-origin');
 const worker=(options.makeWorker??(url=>new Worker(url) as unknown as WorkerLike))(paths.worker);
 const set=options.setTimer??((fn,ms)=>setTimeout(fn,ms)),clear=options.clearTimer??(timer=>clearTimeout(timer as ReturnType<typeof setTimeout>));
 let stopped=false,sequence=0;const jobs=new Map<string,{resolve:(data:any)=>void;reject:(error:Error)=>void}>();
 const stop=(error:Error)=>{if(stopped)return;stopped=true;signal?.removeEventListener('abort',abort);worker.onmessage=null;worker.onerror=null;worker.terminate();for(const job of jobs.values())job.reject(error);jobs.clear()};
 const abort=()=>stop(abortError());
 signal?.addEventListener('abort',abort,{once:true});
 worker.onerror=event=>{event?.preventDefault?.();stop(Error('Screen recogniser worker failed'))};
 worker.onmessage=event=>{const {jobId,action,status,data}=event.data??{},key=String(action)+'-'+String(jobId),job=jobs.get(key);if(!job||status==='progress')return;if(status==='resolve'||status==='reject'){jobs.delete(key);if(status==='resolve')job.resolve(data);else job.reject(Error('Screen recogniser job failed'))}};
 const job=(action:string,payload:unknown)=>new Promise<any>((resolve,reject)=>{
  if(stopped){reject(abortError());return}const jobId=String(++sequence),key=action+'-'+jobId;jobs.set(key,{resolve,reject});
  try{worker.postMessage({workerId:'screen-reading',jobId,action,payload})}catch(error){jobs.delete(key);reject(error)}
 });
 const timeout=set(()=>stop(Error('Screen recogniser startup timed out')),options.timeoutMs??45000);
 try{
  await job('load',{options:{lstmOnly:true,corePath:paths.core,logging:false}});
  await job('loadLanguage',{langs:'eng',options:{langPath:paths.lang,gzip:true,lstmOnly:true}});
  await job('initialize',{langs:'eng',oem:1,config:{}});
  await job('setParameters',{params:parameters});
  if(stopped)throw abortError();
  return {
   loadMs:Math.round(performance.now()-started),
   async recognise(image:Blob):Promise<{text:string;confidence:number}>{
    const bytes=new Uint8Array(await image.arrayBuffer());if(stopped)throw abortError();
    const data=await job('recognize',{image:bytes,options:{},output:{text:true}});return {text:data.text,confidence:data.confidence};
   },
   async close(){stop(abortError())}
  };
 }catch(error){stop(error instanceof Error?error:Error('Screen recogniser failed'));throw error}
 finally{clear(timeout)}
}

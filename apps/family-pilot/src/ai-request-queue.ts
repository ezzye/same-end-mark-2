import {boundedRequest,CommentaryRetryableError} from './ai-request';

type Purpose='commentary'|'clip-caption';
type Config={url:string;token:string;intervalMs:number;maxRequests:number;current:()=>boolean;scope?:string};
type Job={body:unknown;purpose:Purpose;signal:AbortSignal;current:()=>boolean;recovery:boolean;resolve:(v:unknown)=>void;reject:(e:Error)=>void;cancel:()=>void};
const cancelled=()=>new DOMException('AI request cancelled.','AbortError');

/** One shared, text-only gateway. Alternate waiting purposes so a dense feed cannot starve commentary. */
export function createAiRequestQueue(){
  let config:Config|undefined,generation=0,last=-Infinity,count=0,budgetScope:string|undefined,lastPurpose:Purpose|undefined,lastCaptionWasRecovery=false;
  let running:Job|undefined,abort:AbortController|undefined,timer:ReturnType<typeof setTimeout>|undefined;
  let pumping=false,repump=false;
  const pending=new Map<Purpose,Job>();
  const valid=(check:()=>boolean)=>{try{return !!check()}catch{return false}};
  const remove=(job:Job)=>job.signal.removeEventListener('abort',job.cancel);
  const stopTimer=()=>{if(timer)clearTimeout(timer);timer=undefined};
  function pump(){
    if(pumping){repump=true;return}
    pumping=true;
    try{pumpOnce()}finally{pumping=false;if(repump){repump=false;pump()}}
  }
  function pumpOnce(){
    const c=config,v=generation;if(!c||running||timer||!pending.size)return;
    if(!valid(c.current)){if(config===c&&generation===v)detach();return}
    if(config!==c||generation!==v||running||timer||!pending.size)return;
    const delay=Math.max(0,last+c.intervalMs-performance.now());
    if(delay){timer=setTimeout(()=>{timer=undefined;pump()},delay);return}
    const other:Purpose=lastPurpose==='clip-caption'?'commentary':'clip-caption';
    const recovery=pending.get('clip-caption');
    // One recovery may follow a regular caption; then a waiting commentary wins.
    const job=(lastPurpose==='clip-caption'&&!lastCaptionWasRecovery&&recovery?.recovery?recovery:undefined)||pending.get(other)||recovery||pending.get('commentary')!;
    pending.delete(job.purpose);
    if(job.signal.aborted){remove(job);job.reject(cancelled());pump();return}
    const jobCurrent=valid(job.current);
    // Guard callbacks can reconfigure the queue synchronously.
    if(!jobCurrent||job.signal.aborted||config!==c||generation!==v){remove(job);job.reject(cancelled());pump();return}
    if(count>=c.maxRequests){remove(job);job.reject(Error('AI request allowance reached.'));pump();return}
    running=job;const a=abort=new AbortController();count++;lastPurpose=job.purpose;lastCaptionWasRecovery=job.purpose==='clip-caption'&&job.recovery;last=performance.now();
    const timeout=setTimeout(()=>a.abort(),12000);
    const stillCurrent=()=>{
      if(v!==generation||config!==c||job.signal.aborted||!valid(c.current))return false;
      if(v!==generation||config!==c||job.signal.aborted||!valid(job.current))return false;
      return v===generation&&config===c&&!job.signal.aborted;
    };
    void boundedRequest(c.url,{method:'POST',headers:{Authorization:'Bearer '+c.token,'Content-Type':'application/json'},body:JSON.stringify(job.body),credentials:'omit',redirect:'error'},a.signal)
      .then(value=>{if(stillCurrent())job.resolve(value);else job.reject(cancelled())},error=>{if(!stillCurrent())job.reject(cancelled());else job.reject(error instanceof CommentaryRetryableError?error:Error('AI request unavailable.'))})
      .finally(()=>{clearTimeout(timeout);remove(job);if(v!==generation)return;running=undefined;abort=undefined;last=performance.now();pump()});
  }
  function detach(){
    generation++;stopTimer();abort?.abort();abort=undefined;
    if(running){remove(running);running.reject(cancelled());running=undefined}
    for(const job of pending.values()){remove(job);job.reject(cancelled())}pending.clear();config=undefined;
  }
  return {attach(c:Config){detach();if(!c.scope||c.scope!==budgetScope){count=0;last=-Infinity;lastPurpose=undefined;lastCaptionWasRecovery=false}budgetScope=c.scope;config={...c}},detach,
    setInterval(ms:number){if(!config||!Number.isFinite(ms)||ms<30000||ms>300000)return;config.intervalMs=ms;stopTimer();pump()},
    request(body:unknown,signal:AbortSignal,purpose:Purpose,current:()=>boolean=()=>true,options:{recovery?:boolean}={}):Promise<unknown>{
      const c=config,v=generation;if(!c||signal.aborted)return Promise.reject(cancelled());
      const currentConfig=valid(c.current);
      if(!currentConfig||signal.aborted||config!==c||generation!==v)return Promise.reject(cancelled());
      return new Promise((resolve,reject)=>{
        const job:Job={body,purpose,signal,current,recovery:purpose==='clip-caption'&&options.recovery===true,resolve,reject,cancel:()=>{
          if(pending.get(purpose)===job){pending.delete(purpose);remove(job);reject(cancelled());if(!pending.size)stopTimer()}
          else if(running===job){abort?.abort();reject(cancelled())}
        }};
        const old=pending.get(purpose);if(old){remove(old);old.reject(Error('AI request superseded.'))}
        pending.set(purpose,job);signal.addEventListener('abort',job.cancel,{once:true});pump();
      });
    }
  };
}

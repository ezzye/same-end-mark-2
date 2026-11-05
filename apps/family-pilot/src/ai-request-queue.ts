import {boundedRequest} from './ai-request';

type Purpose='commentary'|'clip-caption';
type Config={url:string;token:string;intervalMs:number;maxRequests:number;current:()=>boolean;scope?:string};
type Job={body:unknown;purpose:Purpose;signal:AbortSignal;resolve:(v:unknown)=>void;reject:(e:Error)=>void;cancel:()=>void};
const cancelled=()=>new DOMException('AI request cancelled.','AbortError');

/** One shared, text-only gateway. Alternate waiting purposes so a dense feed cannot starve commentary. */
export function createAiRequestQueue(){
  let config:Config|undefined,generation=0,last=-Infinity,count=0,budgetScope:string|undefined,lastPurpose:Purpose|undefined;
  let running:Job|undefined,abort:AbortController|undefined,timer:ReturnType<typeof setTimeout>|undefined;
  const pending=new Map<Purpose,Job>();
  const remove=(job:Job)=>job.signal.removeEventListener('abort',job.cancel);
  const stopTimer=()=>{if(timer)clearTimeout(timer);timer=undefined};
  function pump(){
    const c=config;if(!c||running||timer||!pending.size)return;
    if(!c.current()){detach();return}
    const delay=Math.max(0,last+c.intervalMs-performance.now());
    if(delay){timer=setTimeout(()=>{timer=undefined;pump()},delay);return}
    const other:Purpose=lastPurpose==='clip-caption'?'commentary':'clip-caption';
    const job=pending.get(other)||pending.get('clip-caption')||pending.get('commentary')!;
    pending.delete(job.purpose);
    if(job.signal.aborted){remove(job);job.reject(cancelled());pump();return}
    if(count>=c.maxRequests){remove(job);job.reject(Error('AI request allowance reached.'));pump();return}
    running=job;const v=generation,a=abort=new AbortController();count++;lastPurpose=job.purpose;last=performance.now();
    const timeout=setTimeout(()=>a.abort(),12000);
    void boundedRequest(c.url,{method:'POST',headers:{Authorization:'Bearer '+c.token,'Content-Type':'application/json'},body:JSON.stringify(job.body),credentials:'omit',redirect:'error'},a.signal)
      .then(value=>{if(v===generation&&!job.signal.aborted&&c.current())job.resolve(value);else job.reject(cancelled())},()=>job.reject(Error('AI request unavailable.')))
      .finally(()=>{clearTimeout(timeout);remove(job);if(v!==generation)return;running=undefined;abort=undefined;last=performance.now();pump()});
  }
  function detach(){
    generation++;stopTimer();abort?.abort();abort=undefined;
    if(running){remove(running);running.reject(cancelled());running=undefined}
    for(const job of pending.values()){remove(job);job.reject(cancelled())}pending.clear();config=undefined;
  }
  return {attach(c:Config){detach();if(!c.scope||c.scope!==budgetScope){count=0;last=-Infinity;lastPurpose=undefined}budgetScope=c.scope;config={...c}},detach,
    setInterval(ms:number){if(!config||!Number.isFinite(ms)||ms<30000||ms>300000)return;config.intervalMs=ms;stopTimer();pump()},
    request(body:unknown,signal:AbortSignal,purpose:Purpose):Promise<unknown>{
      if(!config||signal.aborted||!config.current())return Promise.reject(cancelled());
      return new Promise((resolve,reject)=>{
        const job:Job={body,purpose,signal,resolve,reject,cancel:()=>{
          if(pending.get(purpose)===job){pending.delete(purpose);remove(job);reject(cancelled());if(!pending.size)stopTimer()}
          else if(running===job){abort?.abort();reject(cancelled())}
        }};
        const old=pending.get(purpose);if(old){remove(old);old.reject(Error('AI request superseded.'))}
        pending.set(purpose,job);signal.addEventListener('abort',job.cancel,{once:true});pump();
      });
    }
  };
}

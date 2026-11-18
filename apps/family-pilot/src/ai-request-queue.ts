import {boundedRequest,CommentaryRetryableError,CommentaryPublicLimitError,CommentaryRateLimitError,CommentaryRoomDayLimitError,CommentaryUnavailableError} from './ai-request';

type Purpose='commentary'|'clip-caption'|'event-selection';
type Config={url:string;token:string;current:()=>boolean;scope?:string;onPublicLimit?:()=>void};
type Job={body:unknown;purpose:Purpose;signal:AbortSignal;current:()=>boolean;recovery:boolean;onDispatch?:()=>void;prepare?:()=>unknown;resolve:(v:unknown)=>void;reject:(e:Error)=>void;cancel:()=>void};
// Shared by the host and additional sharer queues for this room during this page session.
const unavailableRooms=new Set<string>();
const dailyLimits=new Map<string,number>();
const roomScope=(scope?:string)=>scope?.split(':',1)[0];
const purposeScope=(c:Config,purpose:Purpose)=>roomScope(c.scope)?roomScope(c.scope)+':'+purpose:undefined;
function dailyLimit(c:Config,purpose:Purpose) {
 const key=purposeScope(c,purpose);
 if(!key)return;
 const retryAt=dailyLimits.get(key);
 if(retryAt===undefined)return;
 if(retryAt>Date.now())return new CommentaryRoomDayLimitError(retryAt);
 dailyLimits.delete(key);
}
const cancelled=()=>new DOMException('AI request cancelled.','AbortError');

/** One shared, text-only gateway. Alternate waiting purposes so a dense feed cannot starve commentary. */
export function createAiRequestQueue(){
  let config:Config|undefined,generation=0,budgetScope:string|undefined,lastPurpose:Purpose|undefined,lastCaptionWasRecovery=false,eventAfterRecoveryCommentary=false;
  let running:Job|undefined,abort:AbortController|undefined;
  let pumping=false,repump=false;
  const pending=new Map<Purpose,Job>();
  const valid=(check:()=>boolean)=>{try{return !!check()}catch{return false}};
  const remove=(job:Job)=>job.signal.removeEventListener('abort',job.cancel);
  function pump(){
    if(pumping){repump=true;return}
    pumping=true;
    try{pumpOnce()}finally{pumping=false;if(repump){repump=false;pump()}}
  }
  function pumpOnce(){
    const c=config,v=generation;if(!c||running||!pending.size)return;
    if(roomScope(c.scope)&&unavailableRooms.has(roomScope(c.scope)!)){for(const job of pending.values()){remove(job);job.reject(new CommentaryUnavailableError())}pending.clear();return}
    if(!valid(c.current)){if(config===c&&generation===v)detach();return}
    if(config!==c||generation!==v||running||!pending.size)return;
    const purposes:Purpose[]=['commentary','clip-caption','event-selection'];const index=lastPurpose?purposes.indexOf(lastPurpose):-1;const next=purposes.map((_,i)=>purposes[(index+1+i)%purposes.length]).find(purpose=>pending.has(purpose));
    const recovery=pending.get('clip-caption');
    // One recovery may follow a regular caption; then a waiting commentary wins.
    const forced=lastPurpose==='clip-caption'&&lastCaptionWasRecovery?pending.get('commentary'):undefined;
    const followup=lastPurpose==='commentary'&&eventAfterRecoveryCommentary?pending.get('event-selection'):undefined;
    const job=forced||followup||(lastPurpose==='clip-caption'&&!lastCaptionWasRecovery&&recovery?.recovery?recovery:undefined)||(next?pending.get(next):undefined)!;
    pending.delete(job.purpose);
    if(job.signal.aborted){remove(job);job.reject(cancelled());pump();return}
    const limit=dailyLimit(c,job.purpose);
    if(limit){remove(job);job.reject(limit);pump();return}
    const jobCurrent=valid(job.current);
    // Guard callbacks can reconfigure the queue synchronously.
    if(!jobCurrent||job.signal.aborted||config!==c||generation!==v){remove(job);job.reject(cancelled());pump();return}
    // Preparation runs only when the slot opens, before dispatch.
    let body:string;const queuedBeforePrepare=pending.get(job.purpose);
    try {
      const prepared=job.prepare?job.prepare():job.body;
      if(prepared===undefined)throw cancelled();
      body=JSON.stringify(prepared);
      if(typeof body!=='string')throw cancelled();
    } catch {remove(job);job.reject(cancelled());pump();return}
    if(job.prepare){
      const matches=()=>!job.signal.aborted&&config===c&&generation===v&&!running&&pending.get(job.purpose)===queuedBeforePrepare;
      if(!matches()||!valid(c.current)||!matches()||!valid(job.current)||!matches()){remove(job);job.reject(cancelled());pump();return}
    }
    eventAfterRecoveryCommentary=!!forced;
    running=job;const a=abort=new AbortController();lastPurpose=job.purpose;lastCaptionWasRecovery=job.purpose==='clip-caption'&&job.recovery;
    try{job.onDispatch?.()}catch{/* diagnostic observer cannot undo an admitted request */}
    const timeout=setTimeout(()=>a.abort(),21000);
    const stillCurrent=()=>{
      if(v!==generation||config!==c||job.signal.aborted||!valid(c.current))return false;
      if(v!==generation||config!==c||job.signal.aborted||!valid(job.current))return false;
      return v===generation&&config===c&&!job.signal.aborted;
    };
    void boundedRequest(c.url,{method:'POST',headers:{Authorization:'Bearer '+c.token,'Content-Type':'application/json'},body,credentials:'omit',redirect:'error'},a.signal)
      .then(value=>{
        if(stillCurrent())job.resolve(value);else job.reject(cancelled());
      },error=>{
        if(!stillCurrent()){job.reject(cancelled());return}
        const scope=roomScope(c.scope),key=purposeScope(c,job.purpose);
        if(error instanceof CommentaryUnavailableError&&scope)unavailableRooms.add(scope);
        if(error instanceof CommentaryRoomDayLimitError&&key)dailyLimits.set(key,error.retryAtMs);
        if(error instanceof CommentaryPublicLimitError)try{c.onPublicLimit?.()}catch{}
        const recognised=error instanceof CommentaryRetryableError||error instanceof CommentaryPublicLimitError||
          error instanceof CommentaryRateLimitError||error instanceof CommentaryRoomDayLimitError||error instanceof CommentaryUnavailableError;
        job.reject(recognised?error:Error('AI request unavailable.'));
      })
      .finally(()=>{clearTimeout(timeout);remove(job);if(v!==generation)return;running=undefined;abort=undefined;pump()});
  }
  function detach(){
    generation++;abort?.abort();abort=undefined;
    if(running){remove(running);running.reject(cancelled());running=undefined}
    for(const job of pending.values()){remove(job);job.reject(cancelled())}pending.clear();config=undefined;
  }
  return {attach(c:Config){detach();if(!c.scope||c.scope!==budgetScope){lastPurpose=undefined;lastCaptionWasRecovery=false;eventAfterRecoveryCommentary=false}budgetScope=c.scope;config={...c}},detach,
    request(body:unknown,signal:AbortSignal,purpose:Purpose,current:()=>boolean=()=>true,options:{recovery?:boolean;onDispatch?:()=>void;prepare?:()=>unknown}={}):Promise<unknown>{
      const c=config,v=generation;if(!c||signal.aborted)return Promise.reject(cancelled());
      if(roomScope(c.scope)&&unavailableRooms.has(roomScope(c.scope)!))return Promise.reject(new CommentaryUnavailableError());
      const limit=dailyLimit(c,purpose);
      if(limit)return Promise.reject(limit);
      const currentConfig=valid(c.current);
      if(!currentConfig||signal.aborted||config!==c||generation!==v)return Promise.reject(cancelled());
      return new Promise((resolve,reject)=>{
        const job:Job={body,purpose,signal,current,recovery:purpose==='clip-caption'&&options.recovery===true,onDispatch:options.onDispatch,prepare:options.prepare,resolve,reject,cancel:()=>{
          if(pending.get(purpose)===job){pending.delete(purpose);remove(job);reject(cancelled())}
          else if(running===job){abort?.abort();reject(cancelled())}
        }};
        const old=pending.get(purpose);if(old){remove(old);old.reject(Error('AI request superseded.'))}
        pending.set(purpose,job);signal.addEventListener('abort',job.cancel,{once:true});pump();
      });
    }
  };
}

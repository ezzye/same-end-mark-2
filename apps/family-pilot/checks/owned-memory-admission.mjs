// Admission applies only before programme/pages exist. Runtime guard has no retries.
export async function admitOwnedMemory({sample,system,checkValue,checkChanged,checkSystem,evidence,now=()=>performance.now(),wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),maxMs=5000,maxAttempts=10,intervalMs=150}){
 const start=now(),deadline=start+maxMs,attempts=[];
 const result=(accepted,reason,value=null)=>({accepted,reason,value,attempts,startMonotonicMs:start,endMonotonicMs:now(),unknownInterval:true,scope:'The startup interval before a complete accepted paired census is unqualified; no owned-process peak or budget qualification is claimed for that interval.'});
 async function bounded(fn){const remaining=deadline-now();if(remaining<=0)throw Error('admission deadline');let timer;try{return await Promise.race([Promise.resolve().then(fn),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('admission deadline')),remaining)})])}finally{clearTimeout(timer)}}
 for(let index=0;index<maxAttempts;index++){
  const item={number:index+1,startMonotonicMs:now(),endMonotonicMs:null,outcome:null,evidence:null,systemCheck:null};attempts.push(item);
  let value;try{value=await bounded(sample)}catch(e){item.endMonotonicMs=now();item.outcome='sample_failed';item.reason=String(e?.message||'sample failed').slice(0,160);return result(false,item.reason)}
  item.endMonotonicMs=now();item.censusChanged=value?.available===false&&value.reason==='census changed during sample';try{item.evidence=evidence(value)}catch{item.outcome='evidence_failed';return result(false,'admission evidence unavailable')}
  if(now()>=deadline){item.outcome='deadline';return result(false,'admission deadline')}
  if(item.censusChanged){
   item.outcome='census_changed';
   const changeFailure=checkChanged(value,item.evidence);if(changeFailure){item.outcome='guard_failed_on_changed_census';item.reason=changeFailure;return result(false,changeFailure)}
   let reading;try{reading=await bounded(system)}catch(e){item.systemCheck={available:false,reason:String(e?.message||'system sample failed').slice(0,160)};return result(false,'admission system sample failed or timed out')}
   item.systemCheck=reading;const reason=checkSystem(reading);if(reason)return result(false,reason);
   if(index+1>=maxAttempts)return result(false,'admission attempt limit');
   try{await bounded(()=>wait(Math.min(intervalMs,Math.max(0,deadline-now()))))}catch{return result(false,'admission deadline')}
   continue;
  }
  const reason=checkValue(value,item.evidence);if(reason){item.outcome='guard_failed';item.reason=reason;return result(false,reason)}
  item.outcome='accepted';return result(true,null,value);
 }
 return result(false,'admission attempt limit');
}

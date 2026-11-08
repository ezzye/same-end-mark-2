// Census only, after deliberate disposal. Stability is observed, not guaranteed.
export async function settleFixtureCensus({read,wait,now=()=>performance.now(),maxAttempts=7,delayMs=250,timeoutMs=1500,signal=null,observations=[],uid=null}){
 const start=now();let previous=null,previousStatus=null,previousEntries=null,previousAt=null,previousEligible=false;
 for(let i=0;i<maxAttempts;i++){
  if(signal?.aborted||now()-start>=timeoutMs)break;
  const rows=await read();
  if(signal?.aborted||now()-start>=timeoutMs)throw Object.assign(Error('fixture census did not settle'),{observations});
  if(!Array.isArray(rows)||!rows.length||rows.length>64)throw Object.assign(Error('fixture census unavailable'),{observations});
  const seen=new Set();
  const entries=rows.map(x=>{
   if(!x||!Number.isSafeInteger(x.pid)||x.pid<1||seen.has(x.pid)||!Number.isSafeInteger(x.uid)||x.uid<0||(uid!==null&&x.uid!==uid)||!Number.isSafeInteger(x.startSec)||x.startSec<1||!Number.isSafeInteger(x.startUsec)||x.startUsec<0||x.startUsec>=1000000||!Number.isSafeInteger(x.status)||x.status<1||x.status>5)throw Object.assign(Error('fixture census identity unavailable'),{observations});
   seen.add(x.pid);return {pid:x.pid,uid:x.uid,startSec:x.startSec,startUsec:x.startUsec,status:x.status};
  }).sort((a,b)=>a.pid-b.pid);
  const signature=JSON.stringify(entries.map(({pid,uid,startSec,startUsec})=>({pid,uid,startSec,startUsec}))),statusSignature=JSON.stringify(entries),prior=new Map((previousEntries??[]).map(x=>[x.pid,x])),current=new Map(entries.map(x=>[x.pid,x]));const added=previousEntries===null?[]:entries.filter(x=>!prior.has(x.pid)).map(x=>x.pid),removed=previousEntries===null?[]:previousEntries.filter(x=>!current.has(x.pid)).map(x=>x.pid);const mismatches=entries.filter(x=>{const y=prior.get(x.pid);return y&&(x.uid!==y.uid||x.startSec!==y.startSec||x.startUsec!==y.startUsec)}).map(x=>x.pid);observations.push({atMs:now(),changed:previousStatus===null?null:previousStatus!==statusSignature,identityChanged:previous===null?null:previous!==signature,added,removed,mismatches,zombies:entries.filter(x=>x.status===5).map(x=>x.pid),entries});if(mismatches.length)throw Object.assign(Error('fixture census identity mismatch'),{observations});
  if(signal?.aborted||now()-start>=timeoutMs)break;
  const eligible=!entries.some(x=>x.status===5);if(previousEligible&&eligible&&previous===signature&&now()-previousAt>=delayMs)return observations;
  previous=signature;previousStatus=statusSignature;previousEntries=entries;previousAt=now();previousEligible=eligible;if(i+1<maxAttempts)await wait(delayMs);
 }
 throw Object.assign(Error('fixture census did not settle'),{observations});
}

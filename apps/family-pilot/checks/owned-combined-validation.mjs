// Private design prototype: no I/O, no process inspection, no audit mutation.
// Caller must hold the ownership serialization lock and apply resource policy.
const safe=(n,min=0)=>Number.isSafeInteger(n)&&n>=min;
const identity=['pid','uid','startSec','startUsec'];
const counters=['ledgerChargeBytes','rssBytes','userCpuMachTicks','systemCpuMachTicks','lifetimePeakLedgerBytes'];
const key=x=>identity.map(k=>x[k]).join(':');
const sorted=xs=>[...xs].sort((a,b)=>a.pid-b.pid);
function sameSet(a,b){return a.length===b.length&&a.every((x,i)=>key(x)===key(b[i]));}
function rows(value,expected,uid){
 if(!Array.isArray(value)||value.length!==expected.length)throw Error('process count mismatch');
 const result=sorted(value);for(let i=0;i<result.length;i++){
  const x=result[i];if(!x||x.uid!==uid||key(x)!==key(expected[i])||counters.some(k=>!safe(x[k])))throw Error('process identity or counter invalid');
 }
 const sum=k=>result.reduce((n,x)=>{const v=n+x[k];if(!safe(v))throw Error('counter sum invalid');return v},0);
 return {processes:result,ledgerChargeSumBytes:sum('ledgerChargeBytes'),rssSumBytes:sum('rssBytes')};
}
/** Validate envelope; callbacks are the existing validator/reconciler and system parser.
 * This does not commit ownership or enforce resource limits. No result is accepted until
 * unchanged resource policy and durable audit commit succeed in the serialized caller. */
export function validateEnvelope(envelope,{known,rootPid,uid,exists,validateNativeSnapshot,reconcileNative,parseSystemMemory,allowChanged=false}){
 if(!envelope||envelope.schema!==1||!(known instanceof Map)||!safe(rootPid,1)||!safe(uid)||typeof exists!=='function'||typeof validateNativeSnapshot!=='function'||typeof reconcileNative!=='function'||typeof parseSystemMemory!=='function')throw Error('invalid interface');
 const first=validateNativeSnapshot(envelope.before),last=validateNativeSnapshot(envelope.after);
 if(envelope.before.recordSize!==envelope.after.recordSize||!first.length||!last.length)throw Error('census invalid');
 const before=sorted(first),after=sorted(last);
 const changed=!sameSet(before,after),byPid=new Map(before.map(x=>[x.pid,x]));
 if((changed&&!allowChanged)||after.some(x=>byPid.has(x.pid)&&key(x)!==key(byPid.get(x.pid)))||before.some(x=>x.uid!==uid||x.status===5)||after.some(x=>x.uid!==uid||x.status===5))throw Error('native census changed or invalid');
 // Clone the entire known map before passing it to stateful reconciliation.
 const initial=new Map([...known].map(([pid,item])=>[pid,structuredClone(item)]));
 const aOwner=reconcileNative({known:initial,records:first,rootPid,exists});
 const bOwner=reconcileNative({known:aOwner.known,records:last,rootPid,exists});
 const aPresent=sorted(aOwner.present),bPresent=sorted(bOwner.present);
 if(!sameSet(before,aPresent)||!sameSet(after,bPresent)||!before.some(x=>x.pid===rootPid)||!after.some(x=>x.pid===rootPid))throw Error('ownership incomplete');
 const pair=envelope.memory;if(pair?.schema!==2)throw Error('paired native schema required');
 const a=rows(pair.setA?.processes,before,uid),b=rows(pair.setB?.processes,before,uid);
 const times=[pair.setA?.startMonotonicMs,pair.setA?.endMonotonicMs,pair.setB?.startMonotonicMs,pair.setB?.endMonotonicMs];
 if(times.some((n,i)=>typeof n!=='number'||!Number.isFinite(n)||n<0||(i>0&&n<times[i-1])))throw Error('invalid native windows');
 const w=envelope.window,allTimes=[w?.beforeStart,w?.beforeEnd,...times,w?.afterStart,w?.afterEnd];
 if(w?.clock!=='CLOCK_MONOTONIC milliseconds'||allTimes.some((n,i)=>typeof n!=='number'||!Number.isFinite(n)||n<0||(i>0&&n<allTimes[i-1])))throw Error('native census/resource boundaries invalid');
 const systemMemory=parseSystemMemory(pair.setA.systemMemory),laterSystemMemory=parseSystemMemory(pair.setB.systemMemory);
 if(!systemMemory.available||!laterSystemMemory.available)throw Error('system pressure or swap unavailable');
 const beforeIds=new Set(before.map(x=>x.pid)),afterIds=new Set(after.map(x=>x.pid));
 const difference={added:after.filter(x=>!beforeIds.has(x.pid)),removed:before.filter(x=>!afterIds.has(x.pid))};
 return {changed,difference,known:bOwner.known,zombies:[...aOwner.zombies,...bOwner.zombies],present:bPresent,value:{schema:2,available:true,identityComplete:true,atomic:false,...a,rows:a.processes,laterRows:b.processes,laterLedgerChargeSumBytes:b.ledgerChargeSumBytes,laterRssSumBytes:b.rssSumBytes,systemMemory,laterSystemMemory,ledgerMetricComplete:a.processes.every(x=>x.ledgerChargeBytes>0),laterLedgerMetricComplete:b.processes.every(x=>x.ledgerChargeBytes>0),lifetimePeaksComplete:a.processes.every(x=>x.lifetimePeakLedgerBytes>0&&x.lifetimePeakLedgerBytes>=x.ledgerChargeBytes),pairedPeakComplete:a.processes.every((x,i)=>x.lifetimePeakLedgerBytes>0&&b.processes[i].lifetimePeakLedgerBytes>0&&b.processes[i].lifetimePeakLedgerBytes>=x.ledgerChargeBytes),nativeWindows:{a:{start:times[0],end:times[1]},b:{start:times[2],end:times[3]},clock:'CLOCK_MONOTONIC milliseconds'}}};
}

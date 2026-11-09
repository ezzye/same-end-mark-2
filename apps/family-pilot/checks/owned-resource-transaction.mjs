// Private ownership transaction. Caller holds the runtime queue throughout.
import {validateEnvelope} from './owned-combined-validation.mjs';
const current=signal=>{if(signal?.aborted)throw Error('combined sample aborted')};
export async function commitCombinedTransaction({known,audit,rootPid,uid,exists,validateNativeSnapshot,reconcileNative,parseSystemMemory,readCombined,writeReceipt,commit,signal,token,now=()=>performance.now(),wall=Date.now}){
 current(signal);
 if(typeof token!=='string'||!token||typeof writeReceipt!=='function'||typeof commit!=='function'||typeof readCombined!=='function')throw Error('invalid combined transaction interface');
 const start=now(),seeds=[...new Set([rootPid,...known.keys()])];
 const envelope=await readCombined(seeds);current(signal);
 if(envelope?.before?.recordSize!==audit.backend.recordSize||envelope?.after?.recordSize!==audit.backend.recordSize)throw Error('combined native ABI changed');
 const result=validateEnvelope(envelope,{known,rootPid,uid,exists,validateNativeSnapshot,reconcileNative,parseSystemMemory});
 const at=wall(),snapshots=[...audit.snapshots,
  {label:token+'-before',at,pids:envelope.before.records.map(x=>x.pid),nativeMonotonicMs:envelope.window.beforeEnd},
  {label:token+'-after',at,pids:envelope.after.records.map(x=>x.pid),nativeMonotonicMs:envelope.window.afterEnd}];
 const nextAudit={...audit,passed:false,snapshots,observed:[...result.known.values()],zombies:[...audit.zombies,...result.zombies],measurementCommit:{token,status:'pending',resourceAccepted:false}};
 await writeReceipt(nextAudit,signal);current(signal);
 // No await between the last cancellation check and the caller's state commit.
 commit(result.known,{...nextAudit,measurementCommit:{token,status:'committed-in-memory',resourceAccepted:false}});
 return {...result.value,sampleStartMonotonicMs:start,sampleEndMonotonicMs:now(),censusNativeWindow:envelope.window,measurementProcedure:'combined-native/1',scope:'Complete matching native censuses around sequential A/B reads in one invocation. Not atomic, unique physical RAM or uninterrupted peak enforcement. Changes after native end are outside this sample and remain subject to later lifecycle checks.'};
}

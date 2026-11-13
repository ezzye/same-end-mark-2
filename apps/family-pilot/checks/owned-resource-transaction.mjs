// Private ownership transaction. Caller holds the runtime queue throughout.
import {validateEnvelope} from './owned-combined-validation.mjs';
const current=signal=>{if(signal?.aborted)throw Error('combined sample aborted')};
export async function commitCombinedTransaction({known,audit,rootPid,uid,exists,validateNativeSnapshot,reconcileNative,parseSystemMemory,readCombined,writeReceipt,commit,signal,token,checkChangedObservation,now=()=>performance.now(),wall=Date.now}){
 current(signal);
 if(typeof token!=='string'||!token||typeof writeReceipt!=='function'||typeof commit!=='function'||typeof readCombined!=='function')throw Error('invalid combined transaction interface');
 const attemptStart=now(),seeds=[...new Set([rootPid,...known.keys()])];
 let sampleStart=attemptStart, envelope, reacquisition=null, validationKnown=known;
 try {
  envelope=await readCombined(seeds);
 } catch (error) {
  current(signal);
  const f=error?.nativeFailure, c=error?.censusIdentity, exit=error?.childExit, helperPid=error?.helperPid;
  const previous=c&&known.get(c.pid);
  const priorAttempts=Array.isArray(audit.reacquisitions)?audit.reacquisitions:[];
  const eligible=f?.phase==='measure-a'&&f.detail==='identity-before'&&f.errno===3&&
   f.returned===0&&f.fault==='proc-pidinfo'&&exit?.code===3&&exit.signal===null&&exit.killed===false&&
   c&&Number.isSafeInteger(c.pid)&&c.pid>0&&c.pid!==rootPid&&c.pid===f.pid&&Number.isSafeInteger(c.ppid)&&c.ppid>=0&&c.ppid<=2147483647&&Number.isSafeInteger(helperPid)&&helperPid>0&&helperPid<=2147483647&&previous&&previous.zombie!==true&&
   ['pid','uid','startSec','startUsec','ppid'].every(key=>previous[key]===c[key])&&c.uid===uid&&priorAttempts.length<64;
  if (!eligible || exists(c.pid)!==false || exists(rootPid)!==true) throw error;
  current(signal);
  const observedAtMs=wall();
  if (!Number.isSafeInteger(observedAtMs) || observedAtMs<0 || typeof attemptStart!=='number' || !Number.isFinite(attemptStart) || attemptStart<0) throw error;
  reacquisition={kind:'known-owned-exit',identity:{pid:c.pid,uid:c.uid,startSec:c.startSec,startUsec:c.startUsec,ppid:c.ppid},
   nativeFailure:{phase:'measure-a',pid:c.pid,errno:3,detail:'identity-before',returned:0,fault:'proc-pidinfo'},
   childExit:{code:3,signal:null,killed:false},helperPid,observedAtMs,attemptStartMonotonicMs:attemptStart};
  // Record the failed observation durably before attempting another sample.
  // It is evidence only: no ownership or resource result is committed here.
  const records=[...priorAttempts,reacquisition];
  try { await writeReceipt({...audit,reacquisitions:records,measurementCommit:{token,status:'failed-attempt-recorded',resourceAccepted:false}},signal); }
  catch (writeError) {
   // The caller's failure report can still carry bounded evidence if disk
   // persistence fails; failure remains fatal and no retry is authorized.
   if (writeError && typeof writeError==='object') { writeError.reacquisition=reacquisition; throw writeError; }
   const wrapped=Error('failed-attempt receipt write failed');wrapped.reacquisition=reacquisition;throw wrapped;
  }
  audit.reacquisitions=records;
  current(signal);
  if (exists(c.pid)!==false || exists(rootPid)!==true) throw error;
  current(signal);
  sampleStart=now();
  try { envelope=await readCombined(seeds); }
  catch (retryError) {
   if (retryError && typeof retryError === 'object') { retryError.reacquisition=reacquisition; throw retryError; }
   const wrapped=Error('combined retry failed');wrapped.reacquisition=reacquisition;throw wrapped;
  }
 }
 current(signal);
 if(envelope?.before?.recordSize!==audit.backend.recordSize||envelope?.after?.recordSize!==audit.backend.recordSize)throw Error('combined native ABI changed');
 let result=validateEnvelope(envelope,{known:validationKnown,rootPid,uid,exists,validateNativeSnapshot,reconcileNative,parseSystemMemory,allowChanged:typeof checkChangedObservation==='function'&&!reacquisition});
 if(result.changed){
  // The measured A/B rows cover the before census only. A change leaves an
  // unknown interval, even when all observed values pass the caller's policy.
  if(reacquisition||typeof checkChangedObservation!=='function')throw Error('changed census unavailable');
  const priorAttempts=Array.isArray(audit.reacquisitions)?audit.reacquisitions:[];
  if(priorAttempts.length>=64)throw Error('reacquisition record limit');
  reacquisition={kind:'owned-membership-change',attemptStartMonotonicMs:attemptStart,unknownInterval:true,
   difference:result.difference,observation:result.value,censusNativeWindow:envelope.window};
  const records=[...priorAttempts,reacquisition];
  try{await writeReceipt({...audit,passed:false,reacquisitions:records,measurementCommit:{token,status:'failed-attempt-recorded',resourceAccepted:false}},signal)}
  catch(error){if(error&&typeof error==='object'){error.reacquisition=reacquisition;throw error}const wrapped=Error('failed-attempt receipt write failed');wrapped.reacquisition=reacquisition;throw wrapped}
  audit.reacquisitions=records;current(signal);
  const failure=await checkChangedObservation(result.value);current(signal);
  if(failure){const error=Error('changed census resource guard: '+failure);error.reacquisition=reacquisition;throw error}
  validationKnown=result.known;
  sampleStart=now();
  try{envelope=await readCombined([...new Set([rootPid,...validationKnown.keys()])]);}
  catch(error){if(error&&typeof error==='object')error.reacquisition=reacquisition;throw error}
  current(signal);
  if(envelope?.before?.recordSize!==audit.backend.recordSize||envelope?.after?.recordSize!==audit.backend.recordSize)throw Error('combined native ABI changed');
  try{result=validateEnvelope(envelope,{known:validationKnown,rootPid,uid,exists,validateNativeSnapshot,reconcileNative,parseSystemMemory,allowChanged:true})}
  catch(error){if(error&&typeof error==='object')error.reacquisition=reacquisition;throw error}
  if(result.changed){
   const second={kind:'owned-membership-change',attemptStartMonotonicMs:sampleStart,unknownInterval:true,
    difference:result.difference,observation:result.value,censusNativeWindow:envelope.window};
   reacquisition={...reacquisition,followingObservation:second};
   // Evaluate even though repeated churn is fatal; a measured breach must not
   // disappear just because the census changed a second time.
   let guardFailure;try{guardFailure=await checkChangedObservation(result.value);current(signal)}
   catch(error){if(error&&typeof error==='object')error.reacquisition=reacquisition;throw error}
   const repeatedRecords=[...records,second];
   try{await writeReceipt({...audit,passed:false,reacquisitions:repeatedRecords,measurementCommit:{token,status:'failed-attempt-recorded',resourceAccepted:false}},signal)}
   catch(error){if(error&&typeof error==='object'){error.reacquisition=reacquisition;throw error}const wrapped=Error('failed-attempt receipt write failed');wrapped.reacquisition=reacquisition;throw wrapped}
   audit.reacquisitions=repeatedRecords;current(signal);
   const error=Error(guardFailure?'repeated changed census resource guard: '+guardFailure:'repeated census change');error.reacquisition=reacquisition;throw error;
  }
 }

 const at=wall(),snapshots=[...audit.snapshots,
  {label:token+'-before',at,pids:envelope.before.records.map(x=>x.pid),nativeMonotonicMs:envelope.window.beforeEnd},
  {label:token+'-after',at,pids:envelope.after.records.map(x=>x.pid),nativeMonotonicMs:envelope.window.afterEnd}];
 const nextAudit={...audit,passed:false,snapshots,observed:[...result.known.values()],zombies:[...audit.zombies,...result.zombies],measurementCommit:{token,status:'pending',resourceAccepted:false}};
 await writeReceipt(nextAudit,signal);current(signal);
 // No await between the last cancellation check and the caller's state commit.
 commit(result.known,{...nextAudit,measurementCommit:{token,status:'committed-in-memory',resourceAccepted:false}});
 return {...result.value,sampleStartMonotonicMs:sampleStart,sampleEndMonotonicMs:now(),reacquisition,censusNativeWindow:envelope.window,measurementProcedure:'combined-native/2',scope:'Complete matching native censuses around sequential A/B reads in one accepted invocation; a prior failed attempt may be separately recorded and its interval is unqualified. Not atomic, unique physical RAM or uninterrupted peak enforcement. Changes after native end are outside this sample and remain subject to later lifecycle checks.'};
}

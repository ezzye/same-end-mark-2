// Pre-spawn gate. OS probes are injected for pure tests; production must bind
// the probes to the reviewed native census and loopback listener checks.
import {readSecureReceipt,validateFreshClearance} from './secure-receipt.mjs';
import {inspectProfile,validateRetainedProfile,consumeHandoff} from './profile-handoff.mjs';
const must=(x,m)=>{if(!x)throw Error(m)};
export async function authorizeAdoption({files,base,uid,probe,claimBase,now=Date.now()}){
 must(probe&&typeof probe.census==='function'&&typeof probe.exists==='function'&&typeof probe.listener==='function'&&typeof probe.artifacts==='function','authoritative probes required');
 const read=spec=>readSecureReceipt({...spec,uid});
 const [h,b,c,l]=await Promise.all([read(files.handoff),read(files.barrier),read(files.clearance),read(files.lock)]),handoff=h.value,barrier=b.value,clearance=c.value,lock=l.value;validateRetainedProfile(handoff);
 const hsha=files.handoff.expectedSha256,bsha=files.barrier.expectedSha256,lsha=files.lock.expectedSha256,p=handoff.profile;
 must(barrier?.schema==='r30-profile-barrier/1'&&barrier.approved===true&&barrier.independent===true&&typeof barrier.reviewer==='string'&&barrier.reviewer.trim()&&barrier.rawReviewed===true&&barrier.rootFreshChecked===true&&barrier.firstPidsAbsent===true&&barrier.tempInventoryReviewed===true&&barrier.retainedInventoryReviewed===true&&barrier.runId===handoff.runId&&barrier.handoffId===handoff.handoffId&&barrier.handoffSha256===hsha&&barrier.operatorLockSha256===lsha,'independent barrier invalid');
 must(lock?.runId===handoff.runId&&lock.generation===2&&lock.state==='inspection-locked'&&lock.handoffSha256===hsha,'current lock invalid');
 validateFreshClearance({clearance,runId:handoff.runId,handoffSha256:hsha,barrierSha256:bsha,profile:p.path,controller:handoff.controller,firstSwapBytes:handoff.baseline.swapUsedBytes,lockSha256:lsha,now});
 must(clearance.firstBaselineSha256===handoff.baseline.sha256&&clearance.sidecar!==handoff.firstGeneration.sidecar&&typeof clearance.sidecar==='string'&&clearance.sidecar.startsWith('/'),'baseline or sidecar mismatch');
 const observed=handoff.firstGeneration.observed;must(Array.isArray(observed)&&observed.length>0&&observed.length<=4096&&observed.some(x=>x.pid===handoff.firstGeneration.root.pid),'prior census missing');
 const ids=observed.map(x=>x.pid);must(ids.every(x=>Number.isSafeInteger(x)&&x>0)&&new Set(ids).size===ids.length,'prior census invalid');
 const checkNow=async()=>{
 const profile=await inspectProfile({base,profile:p.path,uid});must(['path','realpath','dev','ino','uid','mode'].every(k=>profile[k]===p[k])&&profile.marker===p.marker,'profile mismatch');
 const records=await probe.census([...ids,handoff.controller.pid]);must(Array.isArray(records),'native census unavailable');for(const pid of ids)must(!records.some(r=>r.pid===pid)&&await probe.exists(pid)===false,'first-generation process not absent');
 const ctrl=records.find(r=>r.pid===handoff.controller.pid);must(ctrl&&['pid','uid','startSec','startUsec'].every(k=>ctrl[k]===handoff.controller[k])&&await probe.listener(ctrl,handoff.controller.origin)===true,'controller identity unavailable');
 const a=await probe.artifacts(p.path);must(a?.chromeLockAbsent===true&&a?.staleEndpointAbsent===true,'profile lock or stale endpoint');
 return profile;};
 await checkNow();
 await consumeHandoff({claimBase,claimPath:claimBase+'/handoff-'+handoff.handoffId+'.claim',handoffSha256:hsha,barrierSha256:bsha,runId:handoff.runId,handoffId:handoff.handoffId});
 const recheck=async()=>{await Promise.all([read(files.lock),read(files.clearance)]);const current=await checkNow();must(Date.now()<clearance.expiresAtMs,'clearance expired during recheck');return current};
 const profile=await recheck();return {profile,recheck,controller:handoff.controller,baseline:handoff.baseline,sidecar:clearance.sidecar,handoffSha256:hsha,barrierSha256:bsha};
}

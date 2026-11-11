// Private, fail-closed handoff primitives. No browser launch, deletion or signalling.
import {open,readFile,lstat,realpath} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {dirname,join,resolve} from 'node:path';
const hex=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x),id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{16,100}$/.test(x),num=x=>Number.isSafeInteger(x)&&x>=0;
const required=(ok,why)=>{if(!ok)throw Error(why)};
export function validateRetainedProfile(v){
 required(v?.schema==='r30-retained-profile/1'&&v.state==='retained-for-handoff'&&id(v.runId)&&id(v.handoffId),'invalid retained state');
 const p=v.profile,c=v.controller,b=v.baseline,g=v.firstGeneration;
 required(p&&typeof p.path==='string'&&p.path.startsWith('/')&&p.path===resolve(p.path)&&p.path===p.realpath&&num(p.dev)&&num(p.ino)&&num(p.uid)&&p.mode===0o700&&id(p.marker),'invalid profile identity');
 required(c&&num(c.pid)&&c.pid>0&&num(c.uid)&&num(c.startSec)&&c.startSec>0&&num(c.startUsec)&&typeof c.origin==='string'&&/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(c.origin),'invalid controller identity');
 required(b&&num(b.swapUsedBytes)&&hex(b.sha256),'invalid first baseline');
 required(g&&g.generation===1&&g.normalExit===true&&g.censusComplete===true&&g.allObservedAbsent===true&&g.operationsDrained===true&&g.samplerDrained===true&&g.root&&num(g.root.pid)&&g.root.pid>0&&num(g.root.uid)&&num(g.root.startSec)&&g.root.startSec>0&&num(g.root.startUsec)&&hex(g.auditSha256)&&hex(g.resourceSha256)&&hex(g.nativeSourceSha256)&&hex(g.nativeBinarySha256)&&hex(g.inputsSha256)&&typeof g.sidecar==='string'&&g.sidecar.startsWith('/'),'first generation incomplete');
 return true;
}
export function validateBarrier({handoff,handoffSha256,barrier,barrierSha256,actualProfile,marker,controller,liveOwners,lockDisposition,endpointDisposition,secondClearance}){
 validateRetainedProfile(handoff);required(hex(handoffSha256)&&hex(barrierSha256),'receipt hash missing');
 required(barrier?.schema==='r30-profile-barrier/1'&&barrier.approved===true&&barrier.independent===true&&typeof barrier.reviewer==='string'&&barrier.reviewer.trim()&&barrier.rootFreshChecked===true&&barrier.rawReviewed===true&&barrier.handoffSha256===handoffSha256&&barrier.runId===handoff.runId&&barrier.handoffId===handoff.handoffId,'barrier invalid');
 const p=handoff.profile;required(actualProfile&&['path','realpath','dev','ino','uid','mode'].every(k=>actualProfile[k]===p[k])&&marker===p.marker,'profile changed');
 required(controller&&['pid','uid','startSec','startUsec','origin'].every(k=>controller[k]===handoff.controller[k]),'controller changed');
 required(Array.isArray(liveOwners)&&liveOwners.length===0&&barrier.firstPidsAbsent===true&&barrier.tempInventoryReviewed===true&&barrier.retainedInventoryReviewed===true,'live or unknown owner');
 required(lockDisposition?.exact===true&&lockDisposition?.resolved===true&&barrier.operatorLockSha256===lockDisposition.sha256&&hex(lockDisposition.sha256),'operator lock unresolved');
 required(endpointDisposition?.safe===true&&endpointDisposition?.liveLockAbsent===true&&endpointDisposition?.oldEndpointCannotBeUsed===true&&barrier.endpointEvidenceSha256===endpointDisposition.sha256&&hex(endpointDisposition.sha256),'browser endpoint uncertain');
 required(secondClearance?.approved===true&&secondClearance.independent===true&&secondClearance.runId===handoff.runId&&secondClearance.handoffSha256===handoffSha256&&secondClearance.barrierSha256===barrierSha256&&secondClearance.firstBaselineSha256===handoff.baseline.sha256&&secondClearance.firstSwapBytes===handoff.baseline.swapUsedBytes&&secondClearance.generation===2&&secondClearance.profile===p.path&&secondClearance.sidecar!==handoff.firstGeneration.sidecar&&typeof secondClearance.sidecar==='string'&&secondClearance.sidecar.startsWith('/'),'second clearance invalid');
 return true;
}
export function checkRunSwap(first,current){return num(first)&&num(current)&&current-first<=256*1024*1024}
export async function inspectProfile({base,profile,uid}){
 required(typeof base==='string'&&base.startsWith('/')&&typeof profile==='string'&&dirname(profile)===base&&/^owned-profile-[A-Za-z0-9_-]+$/.test(profile.slice(base.length+1)),'profile outside owned base');
 const st=await lstat(profile),actual=await realpath(profile);required(actual===profile&&st.isDirectory()&&!st.isSymbolicLink()&&st.uid===uid&&(st.mode&0o777)===0o700,'profile identity unavailable');
 const marker=JSON.parse(await readFile(join(profile,'.owned-test-profile.json'),'utf8'));return {path:profile,realpath:actual,dev:st.dev,ino:st.ino,uid:st.uid,mode:st.mode&0o777,marker:marker.runId};
}
// Exclusive create consumes even if write/sync fails: callers must not retry.
export async function consumeHandoff({claimBase,claimPath,handoffSha256,barrierSha256,runId,handoffId}){
 required(typeof claimBase==='string'&&claimBase.startsWith('/')&&claimPath===join(claimBase,'handoff-'+handoffId+'.claim')&&hex(handoffSha256)&&hex(barrierSha256)&&id(runId)&&id(handoffId),'invalid claim');
 const f=await open(claimPath,'wx',0o600);try{await f.writeFile(JSON.stringify({schema:'r30-handoff-claim/1',runId,handoffId,handoffSha256,barrierSha256})+'\n');await f.sync()}finally{await f.close()}
 return true;
}
export const digestBytes=bytes=>createHash('sha256').update(bytes).digest('hex');
// Adapter contract: caller must supply independently collected, hash-bound receipt
// and live observations. An exclusive claim is consumed before invoking spawn.
// An exception after claim is terminal; this function never retries or removes it.
export async function adoptOnce({inputs,claim,spawn,handoffBytes,barrierBytes}){
 required(Buffer.isBuffer(handoffBytes)&&Buffer.isBuffer(barrierBytes)&&digestBytes(handoffBytes)===inputs?.handoffSha256&&digestBytes(barrierBytes)===inputs?.barrierSha256,'receipt bytes mismatch');
 required(JSON.stringify(JSON.parse(handoffBytes.toString('utf8')))===JSON.stringify(inputs.handoff)&&JSON.stringify(JSON.parse(barrierBytes.toString('utf8')))===JSON.stringify(inputs.barrier),'receipt body mismatch');
 required(typeof spawn==='function','spawn callback missing');validateBarrier(inputs);
 required(claim?.handoffSha256===inputs.handoffSha256&&claim?.barrierSha256===inputs.barrierSha256&&claim?.runId===inputs.handoff.runId&&claim?.handoffId===inputs.handoff.handoffId,'claim binding mismatch');
 await consumeHandoff(claim);return await spawn();
}

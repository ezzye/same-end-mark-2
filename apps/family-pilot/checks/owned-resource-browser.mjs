import {flushRetainedReceipt} from './retained-flush.mjs';
import {readSecureReceipt} from './secure-receipt.mjs';
import {makeOriginalBaseline} from './resource-baseline.mjs';
import {fingerprintOwnedResourceInputs,sameOwnedResourceInputs} from './owned-resource-inputs.mjs';
// Shared resource guard for owned native browser gates. The caller still owns its
// pages and server. A resource stop initiates browser shutdown immediately.
import {open,rename,unlink} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {launchOwnedBrowser} from './owned-browser.mjs';
import {createOwnedMemorySampler} from './owned-process-memory.mjs';
import {admitOwnedMemory} from './owned-memory-admission.mjs';
import {memoryAnomalyEvidence,pairedMemoryFailure,pairedEvidenceComplete,systemMemoryFailure,changedCensusFailure} from './audio-now-memory-diagnostics.mjs';

const policy=Object.freeze({ledgerMaxBytes:3*1024**3,swapGrowthMaxBytes:256*1024**2,pressure:'normal at every observation',intervalMs:2000,maxSamples:500});
const limit=(promise,ms)=>{let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('resource operation timed out')),ms)})]).finally(()=>clearTimeout(timer))};
const reason=e=>String(e?.message||'resource operation failed').split(/[\r\n]/,1)[0].replace(/(?:https?|wss?):\/\/\S+/gi,'[URL]').replace(/[A-Za-z0-9_-]{32,}/g,'[redacted]').slice(0,180);

// Dependencies are injectable solely to test stop/cleanup behavior without Chrome.
export function createResourceBrowserLauncher({launch=launchOwnedBrowser,createSampler=createOwnedMemorySampler,admit=admitOwnedMemory,intervalMs=policy.intervalMs,reportPath=()=>process.env.PILOT_REPORT,limits={},fingerprint=fingerprintOwnedResourceInputs,originalBaseline=null}={}) {
 const runBaseline=makeOriginalBaseline(originalBaseline,systemMemoryFailure,pairedMemoryFailure);
 return async function launchResourceBrowser(options){
  if(options?.profileSession?.mode==='adopt'){const proof=await readSecureReceipt(options.profileSession.files.clearance);if(!runBaseline.value||proof.value?.firstSwapBytes!==runBaseline.value.swapUsedBytes||proof.value?.generation!==2||proof.value?.sidecar!==reportPath()+'.resources.json'||!Number.isSafeInteger(proof.value.expiresAtMs)||proof.value.expiresAtMs<=Date.now())throw Error('adoption original baseline unverified')}
  const report=reportPath();if(!report?.startsWith('/'))throw Error('absolute PILOT_REPORT required for resource evidence');
  const sidecar=report+'.resources.json',file=await open(sidecar,'wx',0o600);
  try{await file.writeFile(JSON.stringify({passed:false,status:'running',policy})+'\n');await file.sync()}finally{await file.close()}
  const resources={passed:false,status:'starting',policy,preflight:null,provenance:null,admission:null,samples:[],stop:null,cleanup:{sampling:false,browser:false,sampler:false},originalCleanup:null,inputIntegrity:{before:null,after:null,unchanged:false}};
  let sampler,owned,ticker,stopping=false,sampling=false,sampleInFlight=Promise.resolve(),nativeInFlight=Promise.resolve(),closePromise,lateSampler,lateBrowser;
  const optionsFor=()=>({ledgerMaxBytes:policy.ledgerMaxBytes,swapGrowthMaxBytes:policy.swapGrowthMaxBytes,preflight:resources.preflight});
  const systemCheck=s=>systemMemoryFailure(s,{baseline:resources.preflight,swapGrowthMaxBytes:policy.swapGrowthMaxBytes})||runBaseline.system(s);
  const pairedCheck=(v)=>pairedMemoryFailure(v,optionsFor())||runBaseline.paired(v,optionsFor());
  const checkChangedObservation=v=>{const raw=memoryAnomalyEvidence(v,{stage:'changed-census',reason:'unaccepted observation before reacquisition',uid:process.getuid()});return !pairedEvidenceComplete(raw)?'paired resource evidence incomplete or exceeds bound':pairedCheck(v)};
  const track=p=>{nativeInFlight=p.then(()=>{},()=>{});return p};
  const persist=async()=>{const temp=sidecar+'.'+randomUUID()+'.tmp';let f;try{f=await open(temp,'wx',0o600);await f.writeFile(JSON.stringify(resources,null,2)+'\n');await f.sync();await f.close();f=undefined;await rename(temp,sidecar)}finally{if(f)await f.close().catch(()=>{});await unlink(temp).catch(()=>{})}};
  function stop(why){if(resources.stop)return;resources.stop={reason:why,atMs:Date.now()};resources.status='stopping';if(ticker)clearInterval(ticker);if(owned)queueMicrotask(()=>{void close().catch(()=>{})})}
  async function sample(value){
   try{
    if(value===undefined)value=await limit(track(sampler.sample(owned,{checkChangedObservation})),7000);
    if(resources.samples.length>=policy.maxSamples){stop('resource sample limit reached');return}
    const raw=memoryAnomalyEvidence(value,{stage:'runtime',reason:'paired observation',uid:process.getuid()});resources.samples.push(raw);
    const why=!pairedEvidenceComplete(raw)?'paired resource evidence incomplete or exceeds bound':pairedCheck(value);if(why)stop(why);
   }catch{stop('owned memory sampling failed or timed out')}
  }
  function schedule(){if(stopping||sampling||resources.stop)return;sampling=true;sampleInFlight=sample().finally(()=>{sampling=false})}
  async function close(){
   if(closePromise)return closePromise;
   stopping=true;if(ticker)clearInterval(ticker);
   closePromise=(async()=>{
    try{await limit(Promise.all([sampleInFlight,nativeInFlight]),10000);resources.cleanup.sampling=true}catch{resources.stop??={reason:'in-flight resource sample did not settle',atMs:Date.now()}}
    if(owned)try{resources.originalCleanup=await limit(owned.close(),55000);resources.cleanup.browser=(resources.originalCleanup?.passed===true||resources.originalCleanup?.intermediateRetained===true)}catch{resources.stop??={reason:'owned browser cleanup failed or timed out',atMs:Date.now()}}
    else if(lateBrowser)try{resources.originalCleanup=await limit(lateBrowser,limits.lateBrowser??55000);resources.cleanup.browser=resources.originalCleanup?.passed===true}catch{resources.stop??={reason:'late browser cleanup failed or timed out',atMs:Date.now()}}
    else resources.cleanup.browser=true;
    if(sampler)try{await limit(sampler.close(),12000);resources.cleanup.sampler=true;resources.provenance=sampler.provenance()}catch{resources.stop??={reason:'memory sampler cleanup failed or timed out',atMs:Date.now()}}finally{resources.provenance=sampler.provenance()}
    else if(lateSampler)try{resources.cleanup.sampler=await limit(lateSampler,limits.lateSampler??30000)}catch{resources.stop??={reason:'late sampler cleanup failed or timed out',atMs:Date.now()}}
    else resources.cleanup.sampler=true;
    try{resources.inputIntegrity.after=await fingerprint();resources.inputIntegrity.unchanged=sameOwnedResourceInputs(resources.inputIntegrity.before,resources.inputIntegrity.after);if(!resources.inputIntegrity.unchanged)resources.stop??={reason:'owned resource inputs changed or unavailable',atMs:Date.now()}}catch{resources.stop??={reason:'owned resource input verification failed',atMs:Date.now()}}
    resources.intermediateRetained=!resources.stop&&resources.samples.length>0&&Object.values(resources.cleanup).every(Boolean)&&resources.originalCleanup?.intermediateRetained===true;
    resources.passed=!resources.stop&&resources.samples.length>0&&Object.values(resources.cleanup).every(Boolean)&&!!resources.originalCleanup?.passed;
    resources.status=resources.intermediateRetained?'retained-for-handoff':'finished';
    try{await persist()}catch{resources.passed=false;resources.intermediateRetained=false;resources.stop??={reason:'resource evidence could not be persisted',atMs:Date.now()}}
    let retainedReceipt=null;if(resources.intermediateRetained)try{retainedReceipt=await flushRetainedReceipt({session:options.profileSession,owned,resource:resources,sidecar})}catch{resources.intermediateRetained=false;resources.stop??={reason:'retained receipt could not be assembled',atMs:Date.now()};try{await persist()}catch{}}
    const original=resources.originalCleanup;
    return {...(original||{}),passed:!!original?.passed&&resources.passed,intermediateRetained:resources.intermediateRetained===true,retainedReceipt,originalCleanup:original,resources};
   })();return closePromise;
  }
  try{
   resources.inputIntegrity.before=await fingerprint();
   const pendingSampler=createSampler();try{sampler=await limit(pendingSampler,limits.sampler??20000)}catch(e){lateSampler=pendingSampler.then(async x=>{try{await x.close();return true}finally{resources.provenance=x.provenance()}}).catch(()=>false);throw e}
   resources.provenance=sampler.provenance();resources.preflight=await limit(sampler.system(),6000);
   const beforeFailure=systemCheck(resources.preflight)||systemCheck(resources.preflight?.laterSample);if(beforeFailure)throw Error(beforeFailure);
   const pendingBrowser=launch({...options,runtimeAsyncCensus:true});try{owned=await limit(pendingBrowser,limits.launch??45000)}catch(e){lateBrowser=pendingBrowser.then(x=>x.close()).catch(()=>null);throw e}
   const pendingAdmission=admit({sample:()=>track(sampler.sample(owned,{checkChangedObservation})),system:()=>track(sampler.system()),evidence:v=>memoryAnomalyEvidence(v,{stage:'admission',reason:'startup admission',uid:process.getuid()}),checkSystem:v=>systemCheck(v)||systemCheck(v?.laterSample),checkChanged:(v,s)=>changedCensusFailure(v,s,optionsFor())||(runBaseline.value&&changedCensusFailure(v,s,{...optionsFor(),preflight:runBaseline.value})),checkValue:(v,s)=>!pairedEvidenceComplete(s)?'paired resource evidence incomplete or exceeds bound':pairedCheck(v)});
   const admission=await limit(pendingAdmission,6000),{value,...evidence}=admission;resources.admission=evidence;if(!admission.accepted)throw Error('startup admission: '+admission.reason);
   await sample(value);if(resources.stop)throw Error(resources.stop.reason);
   resources.status='monitoring';ticker=setInterval(schedule,intervalMs);
   return {...owned,close,resources};
  }catch(e){stop(reason(e));await close();throw Error('owned browser resource guard: '+reason(e))}
 };
}
export const launchResourceBrowser=createResourceBrowserLauncher();

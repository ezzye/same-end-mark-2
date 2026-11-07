// Shared guard for local startup/capability gates. One owned browser, no providers.
import {open} from 'node:fs/promises';
import {createLifecycleFence} from './owned-lifecycle-fence.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';
import {createOwnedMemorySampler} from './owned-process-memory.mjs';
import {admitOwnedMemory} from './owned-memory-admission.mjs';
import {memoryAnomalyEvidence,pairedMemoryFailure,pairedEvidenceComplete,systemMemoryFailure,changedCensusFailure} from './audio-now-memory-diagnostics.mjs';

export async function runOwnedGuidanceGate(label, run) {
 const path=process.env.PILOT_REPORT, executablePath=process.env.PILOT_BROWSER, version=process.env.PILOT_VERSION;
 if(!path?.startsWith('/')||!executablePath?.startsWith('/')||!version)throw Error('PILOT_BROWSER and PILOT_REPORT must be absolute; exact PILOT_VERSION required');
 // Reserve the private destination before starting anything, so a previous report is never overwritten.
 const file=await open(path,'wx',0o600);
 const fence=createLifecycleFence(),checks=[],errors=[],samples=[],started=Date.now(),runLimit=300000,deadline=started+runLimit;
 let sampler,owned,audit,preflight,admission,ticker,sampleInFlight=Promise.resolve(),nativeInFlight=Promise.resolve(),running=Promise.resolve(),lateSampler,lateBrowser,stopReason,failure,stage='preflight',sampling=false;
 const cleanup={sampling:false,contexts:false,workSettled:false,browser:false,sampler:false,registered:false};
 let resolveStop;const stopPromise=new Promise(resolve=>{resolveStop=resolve});
 const stop=reason=>{if(!stopReason){stopReason=reason;resolveStop(reason)}};
 const bounded=(promise,ms,allowStop=true)=>{let timer;const racers=[promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('deadline exceeded')),ms)})];if(allowStop)racers.push(stopPromise.then(reason=>{throw Error('resource stop: '+reason)}));return Promise.race(racers).finally(()=>clearTimeout(timer))};
 const cap=(promise,ms=30000)=>bounded(promise,Math.min(ms,Math.max(1,deadline-Date.now())));
 const cleanCap=(promise,ms=10000)=>bounded(promise,ms,false);
 const options=()=>({ledgerMaxBytes:3*1024**3,swapGrowthMaxBytes:256*1024**2,preflight});
 const systemCheck=x=>systemMemoryFailure(x,{baseline:preflight,swapGrowthMaxBytes:256*1024**2});
 const track=p=>{nativeInFlight=p.then(()=>{},()=>{});return p};
 async function recordSample(value){
  try {
   if(value===undefined)value=await cleanCap(track(sampler.sample(owned)),7000);
   const rawPair=memoryAnomalyEvidence(value,{stage,reason:'paired observation',uid:process.getuid()});
   if(samples.length>=150)throw Error('resource sample limit reached');
   samples.push(rawPair);
   const reason=!pairedEvidenceComplete(rawPair)?'paired resource evidence incomplete or exceeds bound':pairedMemoryFailure(value,options());
   if(reason)stop(reason);
  } catch {stop('owned memory sampling failed or timed out')}
 }
 function schedule(){if(sampling||stopReason)return;sampling=true;sampleInFlight=recordSample().finally(()=>{sampling=false})}
 try {
  const pendingSampler=createOwnedMemorySampler();try{sampler=await cap(pendingSampler,20000)}catch(e){lateSampler=pendingSampler.then(x=>x.close()).then(()=>true,()=>false);throw e}
  preflight=await cap(sampler.system(),6000);const beforeFailure=systemCheck(preflight)||systemCheck(preflight?.laterSample);if(beforeFailure){stop(beforeFailure);throw Error(beforeFailure)}
  stage='browser-launch';const pendingBrowser=launchOwnedBrowser({executablePath,version,label,runtimeAsyncCensus:true});
  try{owned=await cap(pendingBrowser,45000)}catch(e){lateBrowser=pendingBrowser.then(x=>x.close()).then(a=>!!a?.passed,()=>false);throw e}
  stage='admission';const admissionPending=admitOwnedMemory({sample:()=>track(sampler.sample(owned)),system:()=>track(sampler.system()),evidence:v=>memoryAnomalyEvidence(v,{stage,reason:'startup admission',uid:process.getuid()}),checkSystem:v=>systemCheck(v)||systemCheck(v?.laterSample),checkChanged:(v,s)=>changedCensusFailure(v,s,options()),checkValue:(v,s)=>!pairedEvidenceComplete(s)?'paired resource evidence incomplete or exceeds bound':pairedMemoryFailure(v,options())});
  const result=await cap(admissionPending,6000),{value,...evidence}=result;admission=evidence;if(!result.accepted){stop('startup admission: '+result.reason);throw Error(stopReason)}
  await cap(recordSample(value),8000);if(stopReason)throw Error(stopReason);ticker=setInterval(schedule,2000);
  const browser={newContext:async options=>{const context=await fence.acquire(()=>owned.browser.newContext(options),context=>context.close());context.setDefaultTimeout(10000);context.setDefaultNavigationTimeout(15000);return context},newPage:async()=>{const context=await browser.newContext();return context.newPage()}};
  const api={browser,stage:name=>{stage=name},check:name=>{checks.push(name)},addCleanup:fn=>fence.register(fn)};
  stage='checks';running=Promise.resolve().then(()=>run(api));await cap(running,Math.max(1,deadline-Date.now()));
 }catch(error){failure={stage,reason:String(error?.message||'failure').split(/[\r\n]/,1)[0].replace(/(?:https?|wss?):\/\/\S+/gi,'[URL]').replace(/[A-Za-z0-9_-]{32,}/g,'[redacted]').slice(0,180)}}
 finally {
  if(ticker)clearInterval(ticker);
  try{await cleanCap(Promise.all([sampleInFlight,nativeInFlight]));cleanup.sampling=true}catch{errors.push('memory sampling did not settle')}
  let fenceClean=await cleanCap(fence.shutdown(10000),11000).catch(()=>false);
  try{await cleanCap(running.then(()=>{},()=>{}),8000);cleanup.workSettled=true}catch{errors.push('check did not settle')}
  fenceClean=(await cleanCap(fence.shutdown(10000),11000).catch(()=>false))&&fenceClean;
  cleanup.contexts=fenceClean&&cleanup.workSettled;cleanup.registered=fenceClean&&cleanup.workSettled;
  if(!cleanup.contexts)errors.push('context or registered cleanup unverified');

  if(owned)try{audit=await cleanCap(owned.close(),55000);cleanup.browser=!!audit?.passed}catch{}else if(lateBrowser)try{cleanup.browser=await cleanCap(lateBrowser,55000)}catch{}
  if(!owned&&!lateBrowser)cleanup.browser=true;if(!cleanup.browser)errors.push('owned browser cleanup unverified');
  if(sampler)try{await cleanCap(sampler.close(),12000);cleanup.sampler=true}catch{}else if(lateSampler)try{cleanup.sampler=await cleanCap(lateSampler,30000)}catch{}
  if(!sampler&&!lateSampler)cleanup.sampler=true;if(!cleanup.sampler)errors.push('sampler cleanup unverified');

  const report={passed:!failure&&!stopReason&&!errors.length&&Object.values(cleanup).every(Boolean),label,checks,failure,errors,resources:{policy:{ledgerMaxBytes:3*1024**3,swapGrowthMaxBytes:256*1024**2,pressure:'normal at every observation',intervalMs:2000},preflight,admission,samples,stopReason},cleanup,audit,elapsedMs:Date.now()-started,scope:'Synthetic startup and capability faults, one owned Chrome on one Mac. No physical-device or separate-network acceptance.'};
  try{await file.writeFile(JSON.stringify(report,null,2)+'\n');await file.sync();await file.close()}catch{process.exitCode=1;console.error('Private report write or sync failed');return}
  console.log(JSON.stringify({passed:report.passed,label,checks,failure,errors,cleanup}));if(!report.passed)process.exitCode=1;
 }
}

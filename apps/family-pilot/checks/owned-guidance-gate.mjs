// Shared guard for local startup/capability gates. One owned browser, no providers.
import {open} from 'node:fs/promises';
import {createLifecycleFence} from './owned-lifecycle-fence.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';
import {createOwnedMemorySampler} from './owned-process-memory.mjs';
import {admitOwnedMemory} from './owned-memory-admission.mjs';
import {memoryAnomalyEvidence,pairedMemoryFailure,pairedEvidenceComplete,systemMemoryFailure,changedCensusFailure} from './audio-now-memory-diagnostics.mjs';
import {createGuidanceMonitor} from './guidance-monitor.mjs';
import {settleFixtureCensus} from './invite-census-settle.mjs';
import {randomUUID} from 'node:crypto';

export async function runOwnedGuidanceGate(label, run) {
 const path=process.env.PILOT_REPORT, executablePath=process.env.PILOT_BROWSER, version=process.env.PILOT_VERSION;
 if(!path?.startsWith('/')||!executablePath?.startsWith('/')||!version)throw Error('PILOT_BROWSER and PILOT_REPORT must be absolute; exact PILOT_VERSION required');
 // Reserve the private destination before starting anything, so a previous report is never overwritten.
 const file=await open(path,'wx',0o600);
 const fence=createLifecycleFence(),checks=[],errors=[],nativePending=new Set(),started=Date.now(),runLimit=300000,deadline=started+runLimit;
 let sampler,owned,audit,preflight,admission,monitor,running=Promise.resolve(),lateSampler,lateBrowser,stopReason,failure,stage='preflight';
 const cleanup={sampling:false,contexts:false,workSettled:false,browser:false,sampler:false,registered:false};
 let resolveStop;const stopPromise=new Promise(resolve=>{resolveStop=resolve});
 const stop=reason=>{if(!stopReason){stopReason=reason;resolveStop(reason)}};
 const bounded=(promise,ms,allowStop=true)=>{let timer;const racers=[promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('deadline exceeded')),ms)})];if(allowStop)racers.push(stopPromise.then(reason=>{throw Error('resource stop: '+reason)}));return Promise.race(racers).finally(()=>clearTimeout(timer))};
 const cap=(promise,ms=30000)=>bounded(promise,Math.min(ms,Math.max(1,deadline-Date.now())));
 const cleanCap=(promise,ms=10000)=>bounded(promise,ms,false);
 const options=()=>({ledgerMaxBytes:3*1024**3,swapGrowthMaxBytes:256*1024**2,preflight});
 const systemCheck=x=>systemMemoryFailure(x,{baseline:preflight,swapGrowthMaxBytes:256*1024**2});
 const track=p=>{nativePending.add(p);p.then(()=>nativePending.delete(p),()=>nativePending.delete(p));return p};
 try {
  const pendingSampler=createOwnedMemorySampler();try{sampler=await cap(pendingSampler,20000)}catch(e){lateSampler=pendingSampler.then(async x=>{sampler=x;await x.close();return true}).catch(()=>false);throw e}
  preflight=await cap(sampler.system(),6000);const beforeFailure=systemCheck(preflight)||systemCheck(preflight?.laterSample);if(beforeFailure){stop(beforeFailure);throw Error(beforeFailure)}
  stage='browser-launch';const pendingBrowser=launchOwnedBrowser({executablePath,version,label,runtimeAsyncCensus:true});
  try{owned=await cap(pendingBrowser,45000)}catch(e){lateBrowser=pendingBrowser.then(x=>x.close()).then(a=>!!a?.passed,()=>false);throw e}
  stage='admission';const admissionPending=admitOwnedMemory({sample:()=>track(sampler.sample(owned)),system:()=>track(sampler.system()),evidence:v=>memoryAnomalyEvidence(v,{stage,reason:'startup admission',uid:process.getuid()}),checkSystem:v=>systemCheck(v)||systemCheck(v?.laterSample),checkChanged:(v,s)=>changedCensusFailure(v,s,options()),checkValue:(v,s)=>!pairedEvidenceComplete(s)?'paired resource evidence incomplete or exceeds bound':pairedMemoryFailure(v,options())});
  const result=await cap(admissionPending,6000),{value,...evidence}=result;admission=evidence;if(!result.accepted){stop('startup admission: '+result.reason);throw Error(stopReason)}
  let initial=value;
  monitor=createGuidanceMonitor({fail:stop,observe:async()=>{
   const current=initial??await cleanCap(track(sampler.sample(owned)),7000);initial=null;
   const evidence=memoryAnomalyEvidence(current,{stage,reason:'paired observation',uid:process.getuid()});
   const reason=!pairedEvidenceComplete(evidence)?'paired resource evidence incomplete or exceeds bound':pairedMemoryFailure(current,options());
   if(reason)throw Object.assign(Error(reason),{evidence});return evidence;
  },settle:(observations,signal)=>settleFixtureCensus({signal,observations,uid:process.getuid(),wait:ms=>new Promise(resolve=>setTimeout(resolve,ms)),read:async()=>{
   const label='guidance-settle-'+randomUUID();await cleanCap(track(owned.checkpoint(label)),1000);
   const matches=owned.audit.snapshots.filter(x=>x.label===label);if(matches.length!==1||!Array.isArray(matches[0].pids))throw Error('fixture census unavailable');
   const byPid=new Map();for(const x of owned.audit.observed){if(!x||byPid.has(x.pid))throw Error('fixture census unavailable');byPid.set(x.pid,x)}return matches[0].pids.map(pid=>byPid.get(pid));
  }})});
  await cap(monitor.start(),8000);if(stopReason)throw Error(stopReason);
  const browser={newContext:async options=>{const context=await fence.acquire(()=>owned.browser.newContext(options),context=>context.close());context.setDefaultTimeout(10000);context.setDefaultNavigationTimeout(15000);return context},newPage:async()=>{const context=await browser.newContext();return context.newPage()}};
  const api={openCase:(name,configure)=>monitor.openCase(name,guard=>configure({browser,guard})),closeCase:(name,fixture)=>monitor.closeCase(name,fixture),stage:name=>{stage=name},check:name=>{monitor.guard();checks.push(name)},addCleanup:fn=>fence.register(fn)};
  stage='checks';running=Promise.resolve().then(()=>run(api));await cap(running,Math.max(1,deadline-Date.now()));stage='final-observation';await cap(monitor.finish(),8000);
 }catch(error){failure={stage,reason:String(error?.message||'failure').split(/[\r\n]/,1)[0].replace(/(?:https?|wss?):\/\/\S+/gi,'[URL]').replace(/[A-Za-z0-9_-]{32,}/g,'[redacted]').slice(0,180)}}
 finally {
  try{await cleanCap(monitor?.stop()??Promise.resolve());while(nativePending.size)await cleanCap(Promise.allSettled([...nativePending]));cleanup.sampling=true}catch{errors.push('memory sampling did not settle')}
  let fenceClean=await cleanCap(fence.shutdown(10000),11000).catch(()=>false);
  try{await cleanCap(running.then(()=>{},()=>{}),8000);cleanup.workSettled=true}catch{errors.push('check did not settle')}
  fenceClean=(await cleanCap(fence.shutdown(10000),11000).catch(()=>false))&&fenceClean;
  cleanup.contexts=fenceClean&&cleanup.workSettled;cleanup.registered=fenceClean&&cleanup.workSettled;
  if(!cleanup.contexts)errors.push('context or registered cleanup unverified');

  if(owned)try{audit=await cleanCap(owned.close(),55000);cleanup.browser=!!audit?.passed}catch{}else if(lateBrowser)try{cleanup.browser=await cleanCap(lateBrowser,55000)}catch{}
  if(!owned&&!lateBrowser)cleanup.browser=true;if(!cleanup.browser)errors.push('owned browser cleanup unverified');
  if(sampler)try{await cleanCap(sampler.close(),12000);cleanup.sampler=true}catch{}else if(lateSampler)try{cleanup.sampler=await cleanCap(lateSampler,30000)}catch{}
  if(!sampler&&!lateSampler)cleanup.sampler=true;if(!cleanup.sampler)errors.push('sampler cleanup unverified');

  monitor?.seal();
  const monitorReport=monitor?.report()??null;
  const samples=monitorReport?.samples.map(x=>({...x.evidence,monitorSampleRef:x.index,observationAccepted:x.accepted,observationError:x.error}))??[];
  const report={passed:!failure&&!stopReason&&!errors.length&&Object.values(cleanup).every(Boolean),label,checks,failure,errors,resources:{provenance:sampler?.provenance()??null,policy:{ledgerMaxBytes:3*1024**3,swapGrowthMaxBytes:256*1024**2,pressure:'normal at every observation',intervalMs:1500,cadenceRationale:'Scheduling target tightened from 2000 ms to leave jitter margin; actual observed gaps still checked.'},preflight,admission,samples,monitor:monitorReport,stopReason},cleanup,audit,elapsedMs:Date.now()-started,scope:'Synthetic startup and capability faults, one owned Chrome on one Mac. No physical-device or separate-network acceptance.'};
  try{await file.writeFile(JSON.stringify(report,null,2)+'\n');await file.sync();await file.close()}catch{process.exitCode=1;console.error('Private report write or sync failed');return}
  console.log(JSON.stringify({passed:report.passed,label,checks,failure,errors,cleanup}));if(!report.passed)process.exitCode=1;
 }
}

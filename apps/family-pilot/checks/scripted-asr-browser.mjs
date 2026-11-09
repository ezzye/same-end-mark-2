import {OWNED_RESOURCE_INPUTS} from './owned-resource-inputs.mjs';
import {pairedMemoryFailure,memoryAnomalyEvidence} from './audio-now-memory-diagnostics.mjs';
// Test-only, narration-only diagnostic. This bundle is not a production qualification.
import {createHash} from 'node:crypto';
import {readFile,writeFile,lstat} from 'node:fs/promises';
import {resolve,isAbsolute} from 'node:path';
import {createServer} from 'node:http';
import {build,version as esbuildVersion} from 'esbuild';
import {ASR_MODEL,ASR_HTTP_ASSETS,ASR_RUNTIME} from '../asr-assets.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';
import {createOwnedMemorySampler} from './owned-process-memory.mjs';
import {validCoverage,scoreComplete,lexicalChecks} from './scripted-asr-metrics.mjs';

const sha=b=>createHash('sha256').update(b).digest('hex');
const must=(v,m)=>{if(!v)throw Error(m)};
const bounded=async(p,ms,label)=>{let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label+' deadline')),ms)})])}finally{clearTimeout(timer)}};
const env=process.env, manifestPath=env.PILOT_ASR_MANIFEST,expected=env.PILOT_ASR_MANIFEST_SHA256,reportPath=env.PILOT_ASR_REPORT;
for(const [name,value] of Object.entries({PILOT_ASR_MANIFEST:manifestPath,PILOT_ASR_REPORT:reportPath,PILOT_BROWSER:env.PILOT_BROWSER}))must(typeof value==='string'&&isAbsolute(value),name+' must be an absolute path');
must(/^[a-f0-9]{64}$/.test(expected||''),'Expected manifest SHA-256 required');must(env.PILOT_VERSION,'Pinned browser version required');
const report={schema:'scripted-asr-baseline-v1',label:'Agreement with intended generated TTS script; not independently heard ground truth or broadcast accuracy',passed:false,inputs:{},policy:{windowSamples:160000,windows:9,sampleRate:16000,totalDeadlineMs:240000,ledgerHardBytes:3*1024**3,ledgerSoftBytes:2.5*1024**3,rssSoftBytes:1.5*1024**3,pressure:'normal preflight; critical immediate; two warning samples at least 15 seconds apart',swap:'any increase above preflight stops; system-wide cause unknown',sampling:'owned observed process ledger and RSS are non-atomic and can miss short-lived processes'},reference:null,fixture:null,agreement:null,lexical:null,resources:{preflight:null,samples:[],ledgerSoftExceeded:false,rssSoftExceeded:false,stopReason:null},network:{requests:[],blocked:[]},cleanup:{fixture:false,browser:false,sampler:false,server:false},errors:[]};
let owned,sampler,server,context,page,ticker,samplePromise=Promise.resolve(),runPromise,stopResolve,runSettled=false,launchPromise,lateBrowserCleanup,samplerPromise,lateSamplerCleanup;
const stop=new Promise(resolve=>{stopResolve=resolve});const started=performance.now();let warningAt;
// Each awaited setup/observation is limited both individually and by the total execution deadline.
const step=(promise,ms,label)=>bounded(promise,Math.min(ms,Math.max(1,240000-(performance.now()-started))),label);
function guard(system,at){
 if(!system?.available||![system.pressureLevel,system.normalLevel,system.warningLevel,system.criticalLevel,system.swapUsedBytes].every(Number.isFinite))return 'system metrics unavailable';
 if(system.pressureLevel===system.criticalLevel)return 'critical system pressure';
 if(system.swapUsedBytes>report.resources.preflight.swapUsedBytes)return 'system swap increased';
 if(system.pressureLevel===system.warningLevel){if(warningAt===undefined)warningAt=at;else if(at-warningAt>=15000)return 'sustained warning pressure'}else if(system.pressureLevel===system.normalLevel)warningAt=undefined;else return 'unknown system pressure';
 return null;
}
function failStop(reason){if(!report.resources.stopReason){report.resources.stopReason=reason;stopResolve(reason)}}
async function sample(){
 const at=performance.now()-started,s=await step(sampler.sample(owned),4500,'memory sample');
 const rows=Array.isArray(s.rows)?s.rows:null;
 const peakRows=rows?.slice(0,64).map((row,ordinal)=>{
  const charge=Number.isSafeInteger(row.ledgerChargeBytes)&&row.ledgerChargeBytes>=0?row.ledgerChargeBytes:null;
  const peak=Number.isSafeInteger(row.lifetimePeakLedgerBytes)&&row.lifetimePeakLedgerBytes>=0?row.lifetimePeakLedgerBytes:null;
  const classification=charge===null||peak===null?'unknown':peak===0?'zero-peak':peak<charge?'below-current':'valid';
  return {ordinal,chargeBytes:charge,lifetimePeakBytes:peak,classification};
 })??null;
 report.resources.samples.push({rawPair:memoryAnomalyEvidence(s,{stage:'runtime',reason:'paired observation',uid:process.getuid()}),atMs:at,sampleStartMonotonicMs:s.sampleStartMonotonicMs??null,sampleEndMonotonicMs:s.sampleEndMonotonicMs??null,rowCount:rows?.length??null,peakRows,peakRowsTruncated:rows?rows.length>64:null,available:s.available,identityComplete:s.identityComplete,ledgerMetricComplete:s.ledgerMetricComplete,lifetimePeaksComplete:s.lifetimePeaksComplete,ledgerBytes:s.ledgerChargeSumBytes??null,rssBytes:s.rssSumBytes??null,system:s.systemMemory??null});
 const combinedStop=pairedMemoryFailure(s,{ledgerMaxBytes:3*1024**3,swapGrowthMaxBytes:256*1024**2,preflight:report.resources.preflight});if(combinedStop){failStop(combinedStop);return}
 if(!s.available||!s.identityComplete||!s.ledgerMetricComplete||!s.lifetimePeaksComplete||!Number.isFinite(s.ledgerChargeSumBytes)||!Number.isFinite(s.rssSumBytes)){failStop('owned memory telemetry unavailable');return}
 if(s.ledgerChargeSumBytes>=report.policy.ledgerHardBytes)failStop('ledger hard stop');
 if(s.ledgerChargeSumBytes>=report.policy.ledgerSoftBytes)report.resources.ledgerSoftExceeded=true;
 if(s.rssSumBytes>=report.policy.rssSoftBytes)report.resources.rssSoftExceeded=true;
 const reason=guard(s.systemMemory,at);if(reason)failStop(reason);
}
const tracked=['src/shared-speech-worker.ts','src/transcription-worker.ts','asr-assets.mjs','checks/scripted-asr-fixture.ts','checks/scripted-asr-browser.mjs','checks/scripted-asr-metrics.mjs',...OWNED_RESOURCE_INPUTS,'checks/owned-process-memory.mjs'];
try{
 try{await lstat(reportPath);throw Error('Report already exists')}catch(e){if(e.code!=='ENOENT')throw e}
 const manifestBytes=await step(readFile(manifestPath),10000,'manifest read');must(sha(manifestBytes)===expected,'Manifest hash mismatch');const manifest=JSON.parse(manifestBytes);must(manifest.durationSeconds===90&&manifest.generatedNarration===true&&Array.isArray(manifest.narrationSegments)&&manifest.narrationSegments.length===9,'Invalid narration manifest');must(isAbsolute(manifest.narrationPath)&&/^[a-f0-9]{64}$/.test(manifest.narrationSha256),'Invalid narration identity');
 const narration=await step(readFile(manifest.narrationPath),10000,'narration read');must(sha(narration)===manifest.narrationSha256,'Narration hash mismatch');
 const segments=manifest.narrationSegments;must(segments.every((s,i)=>typeof s.text==='string'&&s.text.length>0&&s.text.length<=1000&&Number.isFinite(s.atSeconds)&&Number.isFinite(s.durationSeconds)&&s.atSeconds>=0&&s.durationSeconds>0&&s.atSeconds+s.durationSeconds<=90&&(i===0||s.atSeconds>=segments[i-1].atSeconds)),'Invalid script segments');
 report.reference={segments,text:segments.map(s=>s.text).join(' '),interpretation:'Scene bounds are not word timestamps; no per-window error rates.'};
 report.inputs.manifestSha256=sha(manifestBytes);report.inputs.narrationSha256=sha(narration);report.inputs.sourceHashes={};for(const path of tracked)report.inputs.sourceHashes[path]=sha(await step(readFile(path),10000,'source read'));report.inputs.browserBinarySha256=sha(await step(readFile(env.PILOT_BROWSER),15000,'browser binary read'));report.inputs.browserVersion=env.PILOT_VERSION;report.inputs.packageLockSha256=sha(await step(readFile('package-lock.json'),10000,'lock read'));report.inputs.esbuild={version:esbuildVersion,binarySha256:sha(await step(readFile('node_modules/esbuild/bin/esbuild'),10000,'esbuild read'))};report.inputs.productionQualification='Root-owned frozen input manifest required; diagnostic bundle is distinct.';
 const model=await step(readFile('.local/asr/ggml-tiny.en-q5_1.bin'),15000,'model read');must(model.length===ASR_MODEL.bytes&&sha(model)===ASR_MODEL.sha256,'Model mismatch');report.inputs.modelSha256=sha(model);
 const fixture=await step(build({entryPoints:['checks/scripted-asr-fixture.ts'],bundle:true,write:false,format:'iife',platform:'browser',logLevel:'silent'}),15000,'diagnostic bundle');const bundle=fixture.outputFiles[0].contents;report.inputs.diagnosticBundleSha256=sha(bundle);report.inputs.runtime={};
 const routes=new Map([['/',{body:Buffer.from('<!doctype html><meta charset="utf-8"><title>Local scripted ASR diagnostic</title><script src="/fixture.js"></script>'),type:'text/html'}],['/fixture.js',{body:bundle,type:'text/javascript'}],['/narration',{body:narration,type:'audio/mp4'}],['/model',{body:model,type:'application/octet-stream'}]]);
 for(const path of [ASR_RUNTIME.worker,ASR_RUNTIME.script,ASR_RUNTIME.wasm]){const spec=ASR_HTTP_ASSETS[path],bytes=await step(readFile('dist'+path),10000,'runtime read'),hash=sha(bytes);must(!spec.sha256||hash===spec.sha256,'Runtime hash mismatch');must(!spec.bytes||bytes.length===spec.bytes,'Runtime size mismatch');report.inputs.runtime[path]=hash;routes.set(path,{body:bytes,type:spec.mime})}
 samplerPromise=createOwnedMemorySampler();try{sampler=await step(samplerPromise,20000,'sampler setup')}catch(e){lateSamplerCleanup=samplerPromise.then(async instance=>{try{await instance.close();return {ok:true}}finally{report.inputs.memorySampler=instance.provenance()}}).catch(()=>({ok:false}));throw e}report.inputs.memorySampler=sampler.provenance();const initial=await step(sampler.system(),5000,'preflight');report.resources.preflight=initial;must(initial.available&&initial.pressureLevel===initial.normalLevel,'Normal pressure preflight unavailable');
 let lateServer=false;server=createServer((req,res)=>{const entry=req.method==='GET'&&routes.get(req.url);if(!entry){report.network.blocked.push('unexpected loopback request');res.writeHead(404);res.end();return}report.network.requests.push(req.url);res.writeHead(200,{'content-type':entry.type,'cache-control':'no-store','content-length':entry.body.length});res.end(entry.body)});try{await step(new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',()=>{if(lateServer)server.close();resolve()})),5000,'server listen')}catch(e){lateServer=true;throw e}const origin=`http://127.0.0.1:${server.address().port}`;
 launchPromise=launchOwnedBrowser({executablePath:env.PILOT_BROWSER,version:env.PILOT_VERSION,label:'scripted-asr'});try{owned=await step(launchPromise,45000,'browser launch')}catch(e){lateBrowserCleanup=launchPromise.then(instance=>instance.close()).then(audit=>({audit}),()=>({audit:null}));throw e}context=await step(owned.browser.newContext(),10000,'context creation');await step(context.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin!==origin){report.network.blocked.push('non-loopback request');return route.abort()}return route.continue()}),10000,'route setup');
 await step(context.addInitScript(()=>{navigator.mediaDevices.getUserMedia=async()=>{throw Error('Capture forbidden')};navigator.mediaDevices.getDisplayMedia=async()=>{throw Error('Capture forbidden')};(window).RTCPeerConnection=class{constructor(){throw Error('Peer connections forbidden')}}}),10000,'capture guard');
 page=await step(context.newPage(),10000,'page creation');await step(page.goto(origin,{waitUntil:'load',timeout:15000}),15000,'page load');await sample();must(!report.resources.stopReason,report.resources.stopReason);must(report.resources.samples[0].system.pressureLevel===initial.normalLevel,'Initial pressure is not normal');
 let sampling=false;ticker=setInterval(()=>{if(sampling)return;sampling=true;samplePromise=sample().catch(()=>failStop('resource sampling failed or timed out')).finally(()=>{sampling=false})},5000);
 runPromise=page.evaluate(()=>window.scriptedAsr.run());runPromise.then(()=>{runSettled=true},()=>{runSettled=true});
 const remaining=Math.max(1,240000-(performance.now()-started));const result=await bounded(Promise.race([runPromise,stop.then(reason=>{throw Error(reason)})]),remaining,'overall');report.fixture=result;
 clearInterval(ticker);ticker=null;await step(samplePromise,6000,'sample settlement');await sample();must(!report.resources.stopReason,report.resources.stopReason);
 must(result.stage==='complete'&&result.cleanup&&result.worker.created===1&&result.worker.terminated===1,'Worker did not complete and terminate');
 must(result.windows.length===9&&result.windows.every((w,i)=>w.index===i&&w.startSample===i*160000&&w.endSample===(i+1)*160000),'Window coverage mismatch');
 must(result.worker.events.filter(e=>e.type==='ready').length===1&&result.worker.events.filter(e=>e.type==='result').length===9&&result.worker.events.every(e=>Number.isFinite(e.memoryBytes)&&(e.type!=='result'||Number.isFinite(e.elapsedMs))),'Worker telemetry incomplete');
 const complete=validCoverage(result.decoded,result.windows);report.agreement=scoreComplete(report.reference.text,result.windows,complete);must(report.agreement,'Incomplete narration coverage or results');report.lexical=lexicalChecks(result.windows.flatMap(w=>w.segments.map(s=>s.text)).join(' '));
 for(const path of tracked)must(sha(await step(readFile(path),10000,'source recheck'))===report.inputs.sourceHashes[path],'Tracked source changed');for(const path of [ASR_RUNTIME.worker,ASR_RUNTIME.script,ASR_RUNTIME.wasm])must(sha(await step(readFile('dist'+path),10000,'runtime read'))===report.inputs.runtime[path],'Runtime changed');must(sha(await step(readFile(manifestPath),10000,'manifest recheck'))===expected&&sha(await step(readFile(manifest.narrationPath),10000,'narration read'))===manifest.narrationSha256&&sha(await step(readFile('.local/asr/ggml-tiny.en-q5_1.bin'),15000,'model read'))===ASR_MODEL.sha256,'Fixture or model changed');
 must(!report.network.blocked.length,'Unexpected network request');
}catch(error){report.errors.push(String(error?.message||error).slice(0,400))}
finally{
 if(ticker)clearInterval(ticker);try{await bounded(samplePromise.catch(()=>{}),6000,'sample settlement')}catch{report.errors.push('Memory observation did not settle')}
 if(lateSamplerCleanup){try{const result=await bounded(lateSamplerCleanup,30000,'late sampler cleanup');report.cleanup.sampler=result.ok;if(!result.ok)report.errors.push('Late sampler cleanup unknown')}catch{report.errors.push('Late sampler cleanup unknown')}}
 if(lateBrowserCleanup){try{const result=await bounded(lateBrowserCleanup,75000,'late browser cleanup');report.browserAudit=result.audit;report.cleanup.browser=!!result.audit?.passed;if(!result.audit?.passed)report.errors.push('Late browser cleanup unknown')}catch{report.errors.push('Late browser cleanup unknown')}}
 if(page){try{if(!runSettled)await bounded(page.evaluate(()=>window.scriptedAsr?.stop()),3000,'fixture stop');report.fixture=await bounded(page.evaluate(()=>window.scriptedAsr?.status()),3000,'fixture state');report.cleanup.fixture=!!report.fixture?.cleanup}catch{report.errors.push('Fixture cleanup or state unavailable')}}
 if(runPromise&&!runSettled)try{await bounded(runPromise.catch(()=>{}),5000,'fixture settlement')}catch{report.errors.push('Fixture run did not settle')}
 if(context)try{await bounded(context.close(),5000,'context close')}catch{report.errors.push('Context cleanup failed')}
 if(owned)try{const audit=await bounded(owned.close(),30000,'browser close');report.cleanup.browser=!!audit?.passed;report.browserAudit=audit;if(!audit?.passed)report.errors.push('Browser cleanup audit failed')}catch{report.errors.push('Browser cleanup failed')}
 if(sampler)try{await bounded(sampler.close(),10000,'sampler close');report.cleanup.sampler=true;report.inputs.memorySampler=sampler.provenance()}catch{report.errors.push('Sampler cleanup failed')}finally{report.inputs.memorySampler=sampler.provenance()}
 if(server)try{await bounded(new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve())),5000,'server close');report.cleanup.server=true}catch{report.errors.push('Server cleanup failed')}
 report.elapsedMs=performance.now()-started;report.passed=report.errors.length===0&&!!report.agreement&&Object.values(report.cleanup).every(Boolean)&&!report.network.blocked.length;
 if(!report.passed){report.agreement=null;report.lexical=null}await writeFile(reportPath,JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});
}
if(!report.passed)process.exitCode=1;

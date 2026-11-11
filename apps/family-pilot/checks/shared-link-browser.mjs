// Historical policy scenario: see docs/ready-first-clips.md.
import {requireLegacyAudioPolicy} from './legacy-audio-policy.mjs';
await requireLegacyAudioPolicy();
// Guarded local shared-link acceptance driver; requires an independent review receipt.
// Based on SHA256 43c583f86737b7f8f01829f10aa155a9a943eeaf4f843d299e81110c902623ec
// REVIEW-ONLY driver. Root must pin the built checkout and browser and supply its
// sole-CFT preflight and input freeze. The owned-memory guard below is mandatory. Run once from apps/family-pilot; never runs providers.
// PILOT_BROWSER: absolute Chrome for Testing path; PILOT_VERSION: exact version;
// PILOT_REPORT: fresh absolute private JSON path. This is not family/device acceptance.
import assert from 'node:assert/strict';
import {classifySharedLossEvents,requireSharedLiveResumeProof} from './shared-loss-phases.mjs';
import {randomBytes,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {writeFile} from 'node:fs/promises';
const appRoot=process.cwd(), require=createRequire(resolve(appRoot,'package.json')),{build}=require('esbuild');
const appImport=path=>import(pathToFileURL(resolve(appRoot,path)).href);
const {createControlServer}=await appImport('server.mjs');
const {PAGE_ASSETS}=await appImport('photo-assets.mjs');
const {readBrowserRenditionCode,allowedRenditionCodeRequest}=await appImport('checks/rendition-browser-assets.mjs');
const renditionCode=await readBrowserRenditionCode();
const {launchOwnedBrowser}=await appImport('checks/owned-browser.mjs');
const {OWNED_RESOURCE_INPUTS}=await appImport('checks/owned-resource-inputs.mjs');
const {createLifecycleFence}=await appImport('checks/owned-lifecycle-fence.mjs');
const {createOwnedMemorySampler}=await appImport('checks/owned-process-memory.mjs');
const {admitOwnedMemory}=await appImport('checks/owned-memory-admission.mjs');
const {memoryAnomalyEvidence,pairedMemoryFailure,pairedEvidenceComplete,systemMemoryFailure,changedCensusFailure}=await appImport('checks/audio-now-memory-diagnostics.mjs');
// Require actual received viewer media, not an empty rejoin baseline.
function requireRestoredEpoch(viewerEpoch,sourceEpoch,expectedEpoch){
  assert(typeof viewerEpoch==='string'&&viewerEpoch.length>0,'viewer received recording ID unavailable');
  assert(typeof sourceEpoch==='string'&&sourceEpoch.length>0,'source recording ID unavailable');
  assert.equal(viewerEpoch,sourceEpoch,'viewer and source recording IDs differ');
  if(expectedEpoch!==undefined)assert.equal(viewerEpoch,expectedEpoch,'recording ID changed after restored playback');
  return viewerEpoch;
}
const driverDirectory=new URL('./',import.meta.url);
const sha=data=>createHash('sha256').update(data).digest('hex');
const driverNames=['shared-link-browser.mjs','shared-fifo-shaper.mjs','shared-link-install.mjs','shared-loss-phases.mjs','verified-clip-playback.ts'];
const driverHashes=Object.fromEntries(await Promise.all(driverNames.map(async name=>[name,sha(await readFile(new URL(name,driverDirectory)))])));
const approvalPath=process.env.PILOT_SHARED_LINK_REVIEW_RECEIPT;
if(!approvalPath?.startsWith('/'))throw Error('An independent signed-off local review receipt is required before this driver can run');
const review=JSON.parse(await readFile(approvalPath,'utf8'));
if(review.approved!==true||driverNames.some(name=>review.files?.[name]!==driverHashes[name]))throw Error('Review receipt does not match the current driver hashes');
// Require the root-generated full candidate/runtime manifest, not a hand-picked dependency list.
const sourceRoot=resolve(appRoot,'../..'),freezePath=process.env.PILOT_SHARED_LINK_INPUT_MANIFEST;
if(!freezePath?.startsWith('/'))throw Error('Root-generated frozen input manifest required');
const freezeBytes=await readFile(freezePath);if(freezeBytes.byteLength>50*1024*1024||sha(freezeBytes)!==review.freezeManifestSha256)throw Error('Frozen input manifest does not match review');
const frozenInputs=JSON.parse(freezeBytes.toString('utf8')),inputEntries=Object.entries(frozenInputs);
const mandatoryInputs=[...new Set([...renditionCode.inputPaths,'dist/app.js','index.html','src/clip-contract.ts','src/live-audio-contract.ts','server.mjs','font-assets.mjs','checks/owned-lifecycle-fence.mjs',...OWNED_RESOURCE_INPUTS,'checks/owned-browser-safety.mjs','checks/owned-process-memory.mjs','checks/owned-process-memory.c','checks/owned-process-native.c','checks/owned-runtime-census.mjs','checks/owned-process-native-state.mjs','checks/owned-memory-admission.mjs','checks/audio-now-memory-diagnostics.mjs'])].map(name=>'apps/family-pilot/'+name);
if(inputEntries.length<mandatoryInputs.length||inputEntries.length>100000||mandatoryInputs.some(name=>!Object.hasOwn(frozenInputs,name)))throw Error('Incomplete root-generated candidate/runtime manifest');
async function inputFreezeMatches(){for(const [name,expected] of inputEntries){if(typeof name!=='string'||name.startsWith('/')||name.split('/').some(part=>part==='..')||typeof expected!=='string'||!/^[a-f0-9]{64}$/.test(expected)||sha(await readFile(resolve(sourceRoot,name)))!==expected)return false}return true}
if(!await inputFreezeMatches())throw Error('Frozen input hashes do not match');
const shaperScript=(await readFile(new URL('shared-fifo-shaper.mjs',driverDirectory),'utf8')).replace('export function createSharedFifoShaper','function createSharedFifoShaper');
const installScript=(await readFile(new URL('shared-link-install.mjs',driverDirectory),'utf8')).replace('export function installSharedLink','function installSharedLink');

const executablePath=process.env.PILOT_BROWSER,version=process.env.PILOT_VERSION,reportPath=process.env.PILOT_REPORT;
const fence=createLifecycleFence();
const runMs=450000,deadline=Date.now()+runMs,contexts=[],pages=[],checks={},observations={},errors=[],stages=[];
let control,owned,audit,stage='preflight',host,viewer,source,failure;
let sampler,samplerCreation,launchPromise,lateSamplerCleanup,lateBrowserCleanup,ticker,sampleInFlight=Promise.resolve(),nativeSampleInFlight=Promise.resolve(),resourceStop,resolveStop;
const stageTasks=new Set();
const trackStage=p=>{const settled=p.then(()=>{},()=>{});stageTasks.add(settled);settled.finally(()=>stageTasks.delete(settled));return p};
const waitStages=async()=>{while(stageTasks.size)await Promise.all([...stageTasks])};
const backgroundStopPromise=new Promise(resolve=>{resolveStop=resolve});
const resources={policy:{ledgerMaxBytes:3*1024**3,swapGrowthMaxBytes:256*1024**2,pressure:'normal at every observation',intervalMs:2000,maxRecords:240,accounting:'Two sequential complete identity-checked observed-owned census sums A and B, each guarded separately; not atomic or unique physical RAM. RSS is informational only. A and B lifetime peaks must be nonzero, and measured B peak must cover measured A current.'},preflight:null,provenance:null,samples:[],admission:null,stop:null,firstAnomaly:null,firstRawPeakAnomaly:null};
const cleanup={samplingSettled:false,contexts:false,browser:false,sampler:false,server:false,stageSettled:false};
const failResource=(reason,value=null)=>{if(!resourceStop){resourceStop={stage,reason};resources.stop=resourceStop;try{resources.firstAnomaly=memoryAnomalyEvidence(value,{stage,reason,uid:process.getuid()})}catch{resources.firstAnomaly={unavailable:true,reason:'diagnostic construction failed'}}resolveStop(resourceStop)}};
function systemFailure(system){return systemMemoryFailure(system,{baseline:resources.preflight,swapGrowthMaxBytes:resources.policy.swapGrowthMaxBytes})}
async function sampleOwned(admittedValue){
 try{
  let value=admittedValue;if(value===undefined){const pending=sampler.sample(owned);nativeSampleInFlight=pending.then(()=>{},()=>{});value=await cleanupCap(pending,7000);}
  const summary={stage,atMs:runMs-remaining(),available:value?.available??false,identityComplete:value?.identityComplete??false,ledgerMetricComplete:value?.ledgerMetricComplete??false,lifetimePeaksComplete:value?.lifetimePeaksComplete??false,pairedPeakComplete:value?.pairedPeakComplete??false,ledgerBytes:value?.ledgerChargeSumBytes??null,laterLedgerBytes:value?.laterLedgerChargeSumBytes??null,rssBytes:value?.rssSumBytes??null,laterRssBytes:value?.laterRssSumBytes??null,system:value?.systemMemory??null,laterSystem:value?.laterSystemMemory??null};
  if(resources.samples.length>=resources.policy.maxRecords){failResource('resource sample record limit reached',value);return}
  summary.rawPair=memoryAnomalyEvidence(value,{stage,reason:'paired observation',uid:process.getuid()});resources.samples.push(summary);
  if(value?.schema===2&&!pairedEvidenceComplete(summary.rawPair)){failResource('paired resource evidence incomplete or exceeds bound',value);return}
  if(value?.schema===2&&value.available&&value.identityComplete&&!value.lifetimePeaksComplete&&!resources.firstRawPeakAnomaly){try{resources.firstRawPeakAnomaly=memoryAnomalyEvidence(value,{stage,reason:'first set raw peak incomplete; paired guard evaluated separately',uid:process.getuid()})}catch{resources.firstRawPeakAnomaly={unavailable:true,reason:'diagnostic construction failed'}}}
  const reason=pairedMemoryFailure(value,{ledgerMaxBytes:resources.policy.ledgerMaxBytes,swapGrowthMaxBytes:resources.policy.swapGrowthMaxBytes,preflight:resources.preflight});if(reason)failResource(reason,value);
 }catch{if(resources.samples.length<resources.policy.maxRecords)resources.samples.push({stage,atMs:runMs-remaining(),available:false,identityComplete:false,ledgerMetricComplete:false,lifetimePeaksComplete:false,ledgerBytes:null,rssBytes:null,system:null,reason:'sampling failed or timed out'});failResource('owned memory sampling failed or timed out')}
}
let sampling=false;
function scheduleSample(){if(resourceStop||!sampler||!owned||sampling)return;sampling=true;sampleInFlight=sampleOwned().finally(()=>{sampling=false});}

const title=`Same End Generated Audio ${Date.now()}`,marker=Array.from(randomBytes(8),n=>n%8);
const palette=[[235,40,40],[45,220,45],[45,75,235],[235,220,35],[225,45,220],[35,220,220],[235,130,35],[145,55,225]];
const remaining=()=>Math.max(1,deadline-Date.now());
const cap=(p,ms=remaining())=>{let timer;return Promise.race([p,backgroundStopPromise.then(stop=>{throw Error('resource stop: '+stop.reason)}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('stage deadline')),Math.min(ms,remaining()))})]).finally(()=>clearTimeout(timer))};
const cleanupCap=(p,ms=8000)=>{let timer;return Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('cleanup deadline')),ms)})]).finally(()=>clearTimeout(timer))};
const mark=name=>{stage=name;stages.push({name,atMs:runMs-remaining()});console.log(JSON.stringify({stage:name,elapsedMs:runMs-remaining()}))};
const hostEvidenceMark=async name=>{try{const at=await cleanupCap(host.evaluate(()=>performance.now()),3000);(observations.hostMonotonicMarks??=[]).push({name,at})}catch{(observations.hostMonotonicMarks??=[]).push({name,at:null})}};
const wait=(page,fn,arg=null,ms=30000)=>cap(page.waitForFunction(fn,arg,{timeout:Math.min(ms,remaining()),polling:100}),ms);
const ready=page=>wait(page,()=>document.querySelector('#chat-status')?.textContent.startsWith('1 chat connection')&&!document.querySelector('#chat-send')?.disabled,null,30000);
const waitMs=ms=>cap(new Promise(resolve=>setTimeout(resolve,ms)),ms+1000);
const task=async fn=>cap(trackStage(Promise.resolve().then(fn)));
const check=async(name,fn)=>{mark(name);await task(fn);checks[name]=true};
// Stage checkpoints use the same resource-stop and deadline race as trial work.
// Results are published only after that race succeeds, so late page reads cannot
// write to the report or resume the stage after a stop.
async function restoreCheckpoint(name){
 const readViewer=viewer&&!viewer.isClosed()?viewer.evaluate(()=>{
  let state,story;try{state=window.sameEndPilotTest?.sharedLinkState?.()}catch{}try{story=window.sameEndPilotTest?.storyState?.()}catch{}
  const bounded=value=>{if(value===undefined)return null;try{const raw=JSON.stringify(value);return raw.length<=8192?JSON.parse(raw):{unavailable:'oversize'}}catch{return {unavailable:'invalid'}}};
  const media=id=>{const e=document.getElementById(id);if(!e)return null;const ranges=[];for(let i=0;i<Math.min(e.buffered.length,8);i++)ranges.push([e.buffered.start(i),e.buffered.end(i)]);return {time:e.currentTime,paused:e.paused,muted:e.muted,ended:e.ended,ready:e.readyState,buffered:ranges,bufferRangesTruncated:e.buffered.length>8}};
  const p=state?.programme,w=state?.viewer;return {at:performance.now(),hidden:document.hidden,live:media('programme-live-audio'),video:media('clip-player'),recovery:bounded(story?.liveAudioRecovery),policy:bounded(state?.policy),directorWaiting:state?.directorWaiting??null,programme:p?{intent:p.intent,owner:p.owner,pending:p.pending,blocked:p.blocked,selection:p.selection?{kind:p.selection.kind,origin:p.selection.origin,ready:p.selection.ready,finished:p.selection.finished,finishReason:p.selection.finishReason??null}:null}:null,viewer:w?{enabled:w.enabled,mode:w.mode,held:w.held,automaticHeld:w.automaticHeld,manualIntent:w.manualIntent,ownership:w.ownership?{origin:w.ownership.origin,phase:w.ownership.phase}:null,waitReason:w.automaticWait?.reason??null}:null,delivered:sharedLinkProbe.delivered,metaDropped:sharedLinkProbe.metaDropped,cardDropped:sharedLinkProbe.cardDropped};
 }).catch(()=>({unavailable:true})):Promise.resolve({unavailable:true});
 const readShaper=host&&!host.isClosed()?host.evaluate(()=>{const s=sharedLinkProbe.shaper?.stats();if(!s)return null;const {events,...summary}=s;return {...summary,events:events.slice(-100),eventCount:events.length,eventTraceTruncated:events.length>100}}).catch(()=>({unavailable:true})):Promise.resolve({unavailable:true});
 const [viewerState,shaper]=await cap(Promise.all([readViewer,readShaper]),3000);
 if(resourceStop||Date.now()>=deadline)throw Error('stage stopped before checkpoint');
 observations.restore??={checkpoints:[]};const record={name,elapsedMs:runMs-remaining(),viewer:viewerState,shaper};
 if(observations.restore.checkpoints.length<32)observations.restore.checkpoints.push(record);else observations.restore.checkpointOverflow=true;
}

// Open each actual ancestor disclosure from outside in using its visible
// summary. Never force a hidden button or set the disclosure state from JS.
const openManualAction=async(page,selector,label,timeout)=>{
 const detailsEvidence={label,atMs:runMs-remaining(),ancestors:null,opened:0,ready:false};(observations.manualActionDetails??=[]).push(detailsEvidence);
 const button=page.locator(selector).first();await button.waitFor({state:'attached',timeout:Math.min(timeout,remaining())});
 const ancestors=button.locator('xpath=ancestor::details');const count=await ancestors.count();detailsEvidence.ancestors=count;assert(count>0&&count<=8,'manual action disclosure ancestry unavailable');
 for(let i=0;i<count;i++){
  const details=ancestors.nth(i);if(await details.getAttribute('open')===null){const summary=details.locator(':scope > summary');assert.equal(await summary.count(),1,'disclosure must have one summary');await summary.waitFor({state:'visible',timeout:Math.min(timeout,remaining())});await summary.click({timeout:Math.min(timeout,remaining())});assert.notEqual(await details.getAttribute('open'),null,'disclosure did not open');detailsEvidence.opened++}
 }
 await button.waitFor({state:'visible',timeout:Math.min(timeout,remaining())});detailsEvidence.ready=true;return button;
};
const proveTone=async(page,id)=>{
 const before=await page.locator('#'+id).evaluate(e=>e.currentTime);await wait(page,({id,before})=>{const e=document.getElementById(id);return e&&!e.paused&&!e.muted&&e.currentTime>before+.5},{id,before},12000);await waitMs(800);
 const evidence=await page.evaluate(id=>{const p=audioNowProbe,s=p.samples.slice(-20).filter(x=>{const m=x.media.find(y=>y?.id===id),t=x.tone[id];return m&&!m.paused&&!m.muted&&t&&t.rms>.001&&Math.abs(t.peakHz-440)<25});return {toneSamples:s.length,maxRms:Math.max(0,...s.map(x=>x.tone[id].rms)),context:p.ctx?.state,analyserError:!!p.analyserError}},id);
 assert(evidence.context==='running'&&!evidence.analyserError&&evidence.toneSamples>=3);return evidence;
};
// The same observation window must contain advancing muted picture and advancing
// native live sound with a decoded generated 440 Hz signal. These samples do not
// establish physical audibility or uninterrupted playback between samples.
const proveMutedVideoWithLive=async(page)=>{
 const before=await page.evaluate(()=>{const v=document.querySelector('#clip-player'),a=document.querySelector('#programme-live-audio');return {at:performance.now(),videoTime:v.currentTime,audioTime:a.currentTime,source:v.currentSrc||v.getAttribute('src')}});
 assert(before.source,'native clip source unavailable');
 await wait(page,x=>{const v=document.querySelector('#clip-player'),a=document.querySelector('#programme-live-audio');return v&&!v.paused&&v.muted&&v.readyState>=2&&(v.currentSrc||v.getAttribute('src'))===x.source&&v.currentTime>x.videoTime+.5&&a&&!a.paused&&!a.muted&&a.readyState>=2&&a.currentTime>x.audioTime+.5},before,12000);
 await waitMs(500);
 const evidence=await page.evaluate(x=>{const p=audioNowProbe,v=document.querySelector('#clip-player'),a=document.querySelector('#programme-live-audio'),samples=p.samples.filter(s=>{const video=s.media.find(m=>m?.id==='clip-player'),live=s.media.find(m=>m?.id==='programme-live-audio'),tone=s.tone['programme-live-audio'];return s.at>=x.at&&video&&!video.paused&&video.muted&&live&&!live.paused&&!live.muted&&tone&&tone.rms>.001&&Math.abs(tone.peakHz-440)<25});return {videoMuted:v.muted,videoPlaying:!v.paused,videoAdvanced:v.currentTime>x.videoTime+.5,sameVideoSource:(v.currentSrc||v.getAttribute('src'))===x.source,livePlaying:!a.paused&&!a.muted,liveAdvanced:a.currentTime>x.audioTime+.5,overlapToneSamples:samples.length,maxRms:Math.max(0,...samples.map(s=>s.tone['programme-live-audio'].rms)),analyserRunning:p.ctx?.state==='running'&&!p.analyserError}},before);
 assert(evidence.videoMuted&&evidence.videoPlaying&&evidence.videoAdvanced&&evidence.sameVideoSource&&evidence.livePlaying&&evidence.liveAdvanced&&evidence.overlapToneSamples>=3&&evidence.analyserRunning,'muted moving video and live decoded tone must overlap');return evidence;
};
const provePixels=async(page)=>{
 const evidence=await cap(page.evaluate(async({marker,palette})=>{const v=document.querySelector('#clip-player'),canvas=document.createElement('canvas');canvas.width=160;canvas.height=90;const ctx=canvas.getContext('2d',{willReadFrequently:true});
  function frame(){ctx.drawImage(v,0,0,160,90);return ctx.getImageData(0,0,160,90).data}
  const a=frame();let matched=false;for(let y=5;y<55&&!matched;y++){let count=0,run=0,last=-1;for(let x=0;x<160;x++){const j=(y*160+x)*4;let best=-1,distance=Infinity;for(let k=0;k<palette.length;k++){const c=palette[k],d=(a[j]-c[0])**2+(a[j+1]-c[1])**2+(a[j+2]-c[2])**2;if(d<distance){distance=d;best=k}}if(distance>75**2)best=-1;if(best!==last){if(run>=3&&last===marker[count])count++;run=0;last=best}run++;if(count===marker.length){matched=true;break}}if(run>=3&&last===marker[count])count++;if(count===marker.length)matched=true}
  const t=v.currentTime;await new Promise(r=>setTimeout(r,900));const b=frame();let difference=0;for(let i=0;i<a.length;i+=4)difference+=Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]);return {matched,difference,timeAdvanced:v.currentTime>t+.4,width:v.videoWidth,height:v.videoHeight};},{marker,palette}),5000);
 assert(evidence.matched&&evidence.difference>5000&&evidence.timeAdvanced&&evidence.width>0&&evidence.height>0,'decoded current-run moving fixture marker was not observed');return evidence;
};
const trace=page=>page.evaluate(()=>{
 const p=window.audioNowProbe;const media=id=>{const e=document.getElementById(id),b=[];if(!e)return null;for(let i=0;i<Math.min(e.buffered.length,8);i++)b.push([e.buffered.start(i),e.buffered.end(i)]);return {id,time:e.currentTime,duration:Number.isFinite(e.duration)?e.duration:null,paused:e.paused,muted:e.muted,ended:e.ended,ready:e.readyState,buffered:b,bufferRangesTruncated:e.buffered.length>8}};
 let state,story,shaper;try{state=window.sameEndPilotTest?.sharedLinkState?.()}catch{}try{story=window.sameEndPilotTest?.storyState?.()}catch{}try{const x=window.sharedLinkProbe?.shaper?.stats();if(x){const {events,...summary}=x;shaper={...summary,events:events.slice(-100),eventCount:events.length,eventTraceTruncated:events.length>100}}}catch{}
 const bounded=value=>{if(value===undefined)return null;try{const raw=JSON.stringify(value);return raw.length<=8192?JSON.parse(raw):{unavailable:'oversize'}}catch{return {unavailable:'invalid'}}};const q=state?.programme,v=state?.viewer;
 const diagnostic={recovery:bounded(story?.liveAudioRecovery),policy:bounded(state?.policy),directorWaiting:state?.directorWaiting??null,programme:q?{intent:q.intent,owner:q.owner,pending:q.pending,blocked:q.blocked,selection:q.selection?{kind:q.selection.kind,origin:q.selection.origin,ready:q.selection.ready,finished:q.selection.finished,finishReason:q.selection.finishReason??null}:null}:null,viewer:v?{enabled:v.enabled,mode:v.mode,held:v.held,automaticHeld:v.automaticHeld,manualIntent:v.manualIntent,ownership:v.ownership?{origin:v.ownership.origin,phase:v.ownership.phase}:null,waitReason:v.automaticWait?.reason??null}:null,shaper:shaper??null};
 return {diagnostic,media:['programme-live-audio','clip-player','clip-audio-player'].map(media),status:document.querySelector('#programme-state')?.textContent?.slice(0,120),chatReady:!document.querySelector('#chat-send')?.disabled,headCount:p?.validHeads.length??0,receivedBinary:p?.receivedBinary??0,latestHead:p?.validHeads.at(-1)?{epoch:p.validHeads.at(-1).epochId,state:p.validHeads.at(-1).state,sequence:p.validHeads.at(-1).sequence}:null,verifiedAppendCount:p?.verifiedAppendCount??0,sockets:p?.sockets.map(x=>x.readyState)??[],story:bounded(story),connectionNote:document.querySelector('#moments-connection')?.textContent?.slice(0,180),momentNote:document.querySelector('#moments-status')?.textContent?.slice(0,180),chatNote:document.querySelector('#chat-status')?.textContent?.slice(0,180),connections:p?.pcs.map(x=>({kind:x.kind,state:x.pc.connectionState}))??[],captureCount:p?.captures.length??0,events:p?.events.slice(-30)??[]};
});
try{
 assert(executablePath?.startsWith('/')&&version&&reportPath?.startsWith('/'),'absolute browser and report paths plus exact browser version required');
 assert(/^[a-f0-9]{64}$/.test(review.browserSha256??'')&&sha(await readFile(executablePath))===review.browserSha256,'reviewed browser hash required');
 mark('resource-preflight');
 samplerCreation=createOwnedMemorySampler();try{sampler=await cap(samplerCreation,20000)}catch(error){lateSamplerCleanup=samplerCreation.then(async x=>{try{await x.close();return true}finally{resources.provenance=x.provenance()}}).catch(()=>false);failResource('memory sampler setup unavailable or timed out');throw error}
 resources.provenance=sampler.provenance();try{resources.preflight=await cap(sampler.system(),6000)}catch(error){failResource('system preflight unavailable or timed out');throw error}
 const preflightFailure=systemFailure(resources.preflight)||systemFailure(resources.preflight?.laterSample);if(preflightFailure){failResource(preflightFailure);throw Error('resource stop: '+preflightFailure)}
 mark('prepare');
 const verifier=await build({stdin:{contents:"import {verifyAudioHead} from './src/live-audio-contract';import {validateClipCard,validateClipManifest} from './src/clip-contract';window.__verifyAudioNow=verifyAudioHead;window.__verifyClipNow=validateClipCard;window.__verifyClipManifestNow=validateClipManifest;import {validateClipRenditionCard} from './src/clip-rendition-contract';import {verifyPlayedClip} from './checks/verified-clip-playback';window.__verifyRenditionNow=validateClipRenditionCard;window.__verifyPlayedClip=verifyPlayedClip",resolveDir:process.cwd(),sourcefile:'audio-now-verifier.ts',loader:'ts'},bundle:true,format:'iife',platform:'browser',write:false});
 control=createControlServer({testMode:true,maxPeers:8,iceServers:[]});
 const listening=new Promise((resolve,reject)=>{control.server.once('error',reject);control.server.listen(0,'127.0.0.1',resolve)});trackStage(listening);await cap(listening,15000);
 const base=`http://127.0.0.1:${control.server.address().port}/`,origin=new URL(base).origin;
 launchPromise=launchOwnedBrowser({executablePath,version,label:'audio-now-native',runtimeAsyncCensus:true,autoplayPolicy:'document-user-activation-required',args:[`--auto-select-tab-capture-source-by-title=${title}`,'--disable-background-timer-throttling','--disable-renderer-backgrounding']});
 try{owned=await cap(launchPromise,45000)}catch(error){lateBrowserCleanup=launchPromise.then(x=>x.close()).then(a=>!!a?.passed,()=>false);throw error}
 mark('owned-resource-initial');
 const trackNative=p=>{nativeSampleInFlight=p.then(()=>{},()=>{});return p};
 const admissionPromise=admitOwnedMemory({sample:()=>trackNative(sampler.sample(owned)),system:()=>trackNative(sampler.system()),evidence:value=>memoryAnomalyEvidence(value,{stage,reason:'startup admission attempt',uid:process.getuid()}),checkSystem:reading=>systemFailure(reading)||systemFailure(reading?.laterSample),checkChanged:(value,snapshot)=>changedCensusFailure(value,snapshot,{ledgerMaxBytes:resources.policy.ledgerMaxBytes,swapGrowthMaxBytes:resources.policy.swapGrowthMaxBytes,preflight:resources.preflight}),checkValue:(value,snapshot)=>!pairedEvidenceComplete(snapshot)?'paired resource evidence incomplete or exceeds bound':pairedMemoryFailure(value,{ledgerMaxBytes:resources.policy.ledgerMaxBytes,swapGrowthMaxBytes:resources.policy.swapGrowthMaxBytes,preflight:resources.preflight})});
 trackStage(admissionPromise);const admission=await cap(admissionPromise,6000);const {value:admittedValue,...admissionEvidence}=admission;resources.admission=admissionEvidence;
 if(!admission.accepted){failResource('startup admission: '+admission.reason,admittedValue);throw Error('resource stop: '+resourceStop.reason)}
 sampling=true;sampleInFlight=sampleOwned(admittedValue).finally(()=>{sampling=false});await cap(sampleInFlight,8000);if(resourceStop)throw Error('resource stop: '+resourceStop.reason);
 ticker=setInterval(scheduleSample,2000);
 async function createPage(viewerMode){
  const ctx=await fence.acquire(()=>owned.browser.newContext({viewport:viewerMode?{width:390,height:844}:{width:1200,height:900}}),context=>context.close());contexts.push(ctx);
  await ctx.addInitScript({content:verifier.outputFiles[0].text});
  await ctx.addInitScript(()=>{
   const p=window.audioNowProbe={captures:[],sockets:[],pcs:[],validHeads:[],validHeadEvents:[],validHeadCount:0,invalidHeads:0,receivedBinary:0,verifiedAppends:[],verifiedAppendCount:0,coordinatorBinary:0,coordinatorMediaFrames:0,events:[],samples:[],analysers:{},ctx:null,expected:null};
   const bounded=(arr,x,max=1500)=>{arr.push(x);if(arr.length>max)arr.shift()};
   const display=navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
   navigator.mediaDevices.getDisplayMedia=async options=>{const stream=await display(options);p.captures.push(stream);return stream};
   navigator.mediaDevices.getUserMedia=async()=>{throw Error('Microphone unavailable in generated fixture')};
   const NativeWS=WebSocket,wsSend=NativeWS.prototype.send;NativeWS.prototype.send=function(data){if(typeof data!=='string')p.coordinatorBinary++;else if(/live-audio-head|clip-card|clip-audio-asset-card/.test(data))p.coordinatorMediaFrames++;return Reflect.apply(wsSend,this,[data])};window.WebSocket=new Proxy(NativeWS,{construct(target,args,newTarget){const ws=Reflect.construct(target,args,newTarget);p.sockets.push(ws);return ws}});
   const NativePC=RTCPeerConnection;
   function observe(ch,entry){if(ch.label.startsWith('live-audio-1-'))entry.kind='audio';else if(ch.label==='room-chat-1'||ch.label==='control')entry.kind=entry.kind==='audio'?'audio':'base';
    ch.addEventListener('message',event=>{const d=event.data;if(entry.kind==='audio'&&typeof d!=='string')p.receivedBinary+=d?.byteLength??d?.size??0;if(typeof d!=='string')return;try{const m=JSON.parse(d);if(m.type==='live-audio-head'&&p.expected){try{const h=window.__verifyAudioNow(m,p.expected.room,p.expected.source);if(!p.validHeads.some(x=>x.epochId===h.epochId&&x.sequence===h.sequence)){p.validHeadCount++;bounded(p.validHeads,h,128);bounded(p.validHeadEvents,{epochId:h.epochId,sequence:h.sequence,count:p.validHeadCount,at:performance.now()},256)}}catch{p.invalidHeads++}}}catch{}});
   }
   window.RTCPeerConnection=new Proxy(NativePC,{construct(target,args,newTarget){const pc=Reflect.construct(target,args,newTarget),entry={pc,kind:'unknown'},create=pc.createDataChannel.bind(pc);p.pcs.push(entry);pc.createDataChannel=(...a)=>{const ch=create(...a);observe(ch,entry);return ch};pc.addEventListener('datachannel',e=>observe(e.channel,entry));return pc}});
   // Observe, but do not replace, genuine MSE appends. Match a completed native
   // append's SHA-256 to an independently verified source-signed media descriptor.
   const addBuffer=MediaSource.prototype.addSourceBuffer,append=SourceBuffer.prototype.appendBuffer;
   MediaSource.prototype.addSourceBuffer=function(mime){const sb=Reflect.apply(addBuffer,this,[mime]);if(/^audio\/mp4/i.test(mime))sb.__audioNowObserved=true;return sb};
   SourceBuffer.prototype.appendBuffer=function(input){if(!this.__audioNowObserved)return Reflect.apply(append,this,[input]);
    const bytes=input instanceof ArrayBuffer?new Uint8Array(input.slice(0)):new Uint8Array(input.buffer.slice(input.byteOffset,input.byteOffset+input.byteLength));
    const candidates=p.validHeads.flatMap(h=>h.media.map(d=>({epochId:h.epochId,sequence:d.sequence,sha256:d.sha256})));let ended=false,failed=false;
    const bad=()=>{failed=true},done=()=>{ended=true;this.removeEventListener('error',bad);this.removeEventListener('abort',bad)};
    this.addEventListener('error',bad,{once:true});this.addEventListener('abort',bad,{once:true});this.addEventListener('updateend',done,{once:true});
    try{const result=Reflect.apply(append,this,[input]);void crypto.subtle.digest('SHA-256',bytes).then(async digest=>{for(let i=0;i<200&&!ended;i++)await new Promise(r=>setTimeout(r,25));if(!ended||failed)return;const hex=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join(''),found=candidates.find(x=>x.sha256===hex);if(found){p.verifiedAppendCount++;bounded(p.verifiedAppends,{epochId:found.epochId,sequence:found.sequence,count:p.verifiedAppendCount,at:performance.now()},256)}}).catch(()=>{});return result}catch(error){this.removeEventListener('error',bad);this.removeEventListener('abort',bad);this.removeEventListener('updateend',done);throw error}
   };
   const ids=['programme-live-audio','clip-player','clip-audio-player'];
   const snapshot=()=>ids.map(id=>{const e=document.getElementById(id);return e?{id,paused:e.paused,muted:e.muted,ended:e.ended,time:e.currentTime,ready:e.readyState}:null});
   for(const event of ['play','playing','pause','ended','waiting','canplay'])document.addEventListener(event,e=>{if(ids.includes(e.target?.id))bounded(p.events,{type:event,id:e.target.id,at:performance.now(),media:snapshot()})},true);
   // Observational tap: normal native element remains connected to the audible output.
   document.addEventListener('click',e=>{if(e.target?.id!=='stream-sound'||p.ctx)return;try{p.ctx=new AudioContext();for(const id of ids){const element=document.getElementById(id),node=p.ctx.createMediaElementSource(element),analyser=p.ctx.createAnalyser();analyser.fftSize=4096;node.connect(analyser);analyser.connect(p.ctx.destination);p.analysers[id]=analyser}void p.ctx.resume()}catch{p.analyserError=true}},true);
   setInterval(()=>{if(!p.ctx)return;const list=snapshot();let active=0;for(const x of list)if(x&&!x.paused&&!x.muted&&!x.ended)active++;const tone={};for(const id of ids){const a=p.analysers[id];if(!a)continue;const wave=new Float32Array(a.fftSize),spectrum=new Float32Array(a.frequencyBinCount);a.getFloatTimeDomainData(wave);a.getFloatFrequencyData(spectrum);let sum=0,best=-Infinity,bin=0;for(const x of wave)sum+=x*x;for(let i=1;i<spectrum.length;i++)if(spectrum[i]>best){best=spectrum[i];bin=i}tone[id]={rms:Math.sqrt(sum/wave.length),peakHz:bin*p.ctx.sampleRate/a.fftSize}}bounded(p.samples,{at:performance.now(),active,media:list,tone},1800)},100);
  });
  await ctx.addInitScript({content:shaperScript+'\n'+installScript+'\ninstallSharedLink({shapeHost:'+String(!viewerMode)+'});'});
  await ctx.addInitScript(()=>{
   const p=window.__chosenClipProof={videos:new Map(),videoBytes:0,videoDrops:0,manifests:[],manifestDrops:0,manifestPending:{},envelopes:[],envelopeDrops:0,errors:0};
   const make=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);URL.createObjectURL=blob=>{const url=make(blob);if(blob instanceof Blob&&blob.type==='video/mp4'){if(p.videos.size<16&&blob.size<=3*1024*1024&&p.videoBytes+blob.size<=16*1024*1024){p.videos.set(url,blob);p.videoBytes+=blob.size}else p.videoDrops++}return url};URL.revokeObjectURL=url=>{const b=p.videos.get(url);if(b){p.videos.delete(url);p.videoBytes-=b.size}return revoke(url)};
   p.familyHashes=(id,partial=false)=>{
    if(p.manifestDrops||p.envelopeDrops||p.errors||sharedLinkProbe.metaDropped)throw Error('family evidence incomplete');
    const parent=sharedLinkProbe._signedCards.find(c=>c.clipId===id);if(!parent)throw Error('signed parent missing');
    const cards=[parent,...p.envelopes.filter(e=>e.parentClipId===id).map(e=>e.child)],hashes=new Set(cards.map(c=>c.manifest.infoHash));
    const diagnostic=p.lastFamilyObservation={clipId:id,at:performance.now(),state:'checking',family:[]};let pending=false;
    try{
     for(const c of cards){
      const requests=sharedLinkProbe.metaRequests.filter(r=>r.hash===c.manifest.infoHash);
      const observed=p.manifests.find(m=>m.sha256===c.manifest.sha256),digestPending=p.manifestPending[c.clipId]??0;
      diagnostic.family.push({clipId:c.clipId,manifest:c.manifest.infoHash,sha256:c.manifest.sha256,requestCount:requests.length,lastRequestAt:requests.at(-1)?.at??null,digestPending,observed:!!observed});
      // Dispatch precedes receipt and verification. Signed hashes still prove
      // positive membership; an unclassified request cannot be treated as absent.
      if(digestPending||!observed&&requests.length)pending=true;
      if(!observed)continue;
      const manifest=window.__verifyClipManifestNow(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(observed.bytes)),c);
      for(const object of manifest.objects)hashes.add(object.infoHash);
     }
     diagnostic.state=pending?'pending':'complete';diagnostic.hashCount=hashes.size;
     return pending&&!partial?undefined:hashes;
    }catch(error){diagnostic.state='invalid';throw error}
   };
   p.stop=()=>{p.videos.clear();p.videoBytes=0;p.manifests.length=0};addEventListener('pagehide',p.stop,{once:true});
   const digest=crypto.subtle.digest.bind(crypto.subtle);crypto.subtle.digest=async(algorithm,data)=>{let candidate,candidateId;try{if((typeof algorithm==='string'?algorithm:algorithm?.name)==='SHA-256'&&data.byteLength>1&&data.byteLength<=65536){const bytes=data instanceof ArrayBuffer?new Uint8Array(data):new Uint8Array(data.buffer,data.byteOffset,data.byteLength);if(bytes[0]===123){const parsed=JSON.parse(new TextDecoder().decode(bytes));if(parsed.version==='semk2-clip-manifest/1'&&typeof parsed.clipId==='string'){if(!Object.hasOwn(p.manifestPending,parsed.clipId)&&Object.keys(p.manifestPending).length>=64)p.manifestDrops++;else{candidate=bytes.slice();candidateId=parsed.clipId;p.manifestPending[candidateId]=(p.manifestPending[candidateId]||0)+1}}}}}catch{}try{const result=await digest(algorithm,data);if(candidate){const sha256=[...new Uint8Array(result)].map(x=>x.toString(16).padStart(2,'0')).join('');if(!p.manifests.some(m=>m.sha256===sha256)){if(p.manifests.length<64)p.manifests.push({sha256,bytes:candidate});else p.manifestDrops++}}return result}finally{if(candidate){p.manifestPending[candidateId]--;if(!p.manifestPending[candidateId])delete p.manifestPending[candidateId]}}};
   const Native=window.RTCPeerConnection;window.RTCPeerConnection=new Proxy(Native,{construct(target,args,newTarget){const pc=Reflect.construct(target,args,newTarget),create=pc.createDataChannel.bind(pc),watch=ch=>ch.addEventListener('message',e=>{if(typeof e.data!=='string')return;try{const m=JSON.parse(e.data);if(m.type!=='clip-rendition-card')return;const x=audioNowProbe.expected,parent=sharedLinkProbe._signedCards.find(c=>c.clipId===m.parentClipId);if(!x||!parent)throw Error('parent unavailable');const valid=window.__verifyRenditionNow(m,x.room,x.source,parent);if(p.envelopes.length<64)p.envelopes.push(valid);else p.envelopeDrops++;if(!sharedLinkProbe._signedCards.some(c=>c.clipId===valid.child.clipId))sharedLinkProbe._signedCards.push(valid.child)}catch{p.errors++}});pc.createDataChannel=(...args)=>{const c=create(...args);watch(c);return c};pc.addEventListener('datachannel',e=>watch(e.channel));return pc}});
  });

  const page=await ctx.newPage();pages.push(page);
  page.on('pageerror',()=>errors.push('application page error'));
  const allowedGet=new Set(['/','/app.js','/api/config','/api/directory',...Object.keys(PAGE_ASSETS)]);
  await page.route('**/*',route=>{const request=route.request(),u=new URL(request.url());if(allowedRenditionCodeRequest(renditionCode,origin,request.url(),request.method(),request.postData()))return route.continue();if(['http:','https:'].includes(u.protocol)&&u.origin!==origin){errors.push('external HTTP request blocked');return route.abort()}if(request.method()==='GET'&&u.origin===origin&&!allowedGet.has(u.pathname)){errors.push('unexpected HTTP read blocked');return route.abort()}if(u.pathname==='/api/commentary'){errors.push('provider request blocked');return route.abort()}if(request.method()!=='GET'&&!['/api/rooms','/api/socket-ticket','/api/directory'].includes(u.pathname)){errors.push('unexpected HTTP mutation blocked');return route.abort()}if((request.postData()||'').length>16384){errors.push('oversized HTTP body blocked');return route.abort()}return route.continue()});
  await cap(page.goto(base),15000);await wait(page,()=>!document.querySelector('#start-chat')?.disabled,null,15000);return page;
 }
 host=await task(()=>createPage(false));viewer=await task(()=>createPage(true));
 source=await task(()=>contexts[0].newPage());
 // Intercept one exact same-origin loopback fixture navigation with a generated
 // response, avoiding inherited application CSP. Loopback is a trustworthy local
 // origin but this is HTTP, not an HTTPS transport qualification.
 const fixtureUrl=new URL('/__same_end_shared_generated_fixture',base).href;
 const fixtureHtml=`<!doctype html><title>${title}</title><style>body{margin:0;background:#143b2e}canvas{width:100vw;height:100vh}button{position:fixed;left:1rem;top:1rem}</style><canvas width="640" height="360"></canvas><button>Start generated 440 Hz tone</button><script>const ctx=document.querySelector('canvas').getContext('2d');const started=Date.now(),marker=${JSON.stringify(marker)},palette=${JSON.stringify(palette)};let n=0;function draw(){ctx.fillStyle='#143b2e';ctx.fillRect(0,0,640,360);ctx.fillStyle='#ffd658';ctx.fillRect((n++*9)%560,130,80,80);ctx.fillStyle='white';ctx.font='22px sans-serif';ctx.fillText('GENERATED '+started+' / '+Date.now(),20,50);for(let i=0;i<marker.length;i++){const c=palette[marker[i]];ctx.fillStyle='rgb('+c.join(',')+')';ctx.fillRect(20+i*75,65,50,40)}requestAnimationFrame(draw)}draw();document.querySelector('button').onclick=async e=>{e.currentTarget.hidden=true;window.fixtureAudio=new AudioContext();const oscillator=fixtureAudio.createOscillator(),gain=fixtureAudio.createGain();oscillator.frequency.value=440;gain.gain.value=.16;oscillator.connect(gain).connect(fixtureAudio.destination);oscillator.start();await fixtureAudio.resume()};<\/script>`;
 await source.route(fixtureUrl,route=>route.fulfill({status:200,contentType:'text/html',headers:{'cache-control':'no-store'},body:fixtureHtml}));
 const fixtureResponse=await cap(source.goto(fixtureUrl),15000);assert(fixtureResponse?.status()===200);assert(!(await fixtureResponse.allHeaders())['content-security-policy']);
 assert.equal(await source.title(),title);assert.equal(await source.evaluate(()=>location.href),fixtureUrl);
 await task(()=>source.click('button'));await wait(source,()=>window.fixtureAudio?.state==='running',null,10000);
 await check('room-and-isolation',async()=>{
  await host.click('#start-chat');await wait(host,()=>!!document.querySelector('#invite-output')?.value,null,15000);const invite=await host.locator('#invite-output').inputValue();
  await viewer.fill('#invite-input',invite);await viewer.evaluate(()=>{const value=document.querySelector('#invite-input').value,p=new URLSearchParams(new URL(value).hash.slice(1));window.audioNowProbe.expected={room:p.get('room'),source:p.get('source')}});
  await viewer.click('#join');await Promise.all([ready(host),ready(viewer)]);
  await host.click('#clip-ai-options > summary');for(const id of ['transcript-opt-in','commentary-opt-in','clip-caption-opt-in'])await host.uncheck('#'+id);
  assert(await host.locator('#clip-audio-opt-in').isChecked());for(const id of ['transcript-opt-in','commentary-opt-in','clip-caption-opt-in'])assert.equal(await host.locator('#'+id).isChecked(),false);
  observations.isolation='Local transcription, commentary and AI captions explicitly disabled before capture; defaults are not qualified.';
 });
 await check('real-capture-and-signed-head',async()=>{
  await host.bringToFront();await host.click('#moments-start');await wait(host,()=>audioNowProbe.captures.length===1&&audioNowProbe.captures[0].getVideoTracks().some(t=>t.readyState==='live')&&audioNowProbe.captures[0].getAudioTracks().some(t=>t.readyState==='live'),null,30000);
  await wait(viewer,()=>audioNowProbe.validHeads.length>0&&audioNowProbe.receivedBinary>0,null,45000);
  const proof=await viewer.evaluate(()=>({validHeads:audioNowProbe.validHeads.length,invalidHeads:audioNowProbe.invalidHeads,receivedBinary:audioNowProbe.receivedBinary,hasAudioPC:audioNowProbe.pcs.some(x=>x.kind==='audio'&&x.pc.connectionState==='connected')}));
  observations.signedAudio=proof;assert(proof.validHeads>0,'signed audio head observed');assert(proof.receivedBinary>0,'audio binary received');assert(proof.hasAudioPC,'audio connection established');
 });
 await check('live-decoded-tone',async()=>{
  if(await viewer.locator('#stream-sound').getAttribute('aria-pressed')==='true')await viewer.click('#stream-sound');
  await viewer.click('#stream-sound');await wait(viewer,()=>{const a=document.querySelector('#programme-live-audio');return a&&!a.paused&&!a.muted&&a.readyState>=2&&a.currentTime>0},null,25000);
  const start=await viewer.locator('#programme-live-audio').evaluate(e=>e.currentTime);await wait(viewer,t=>document.querySelector('#programme-live-audio').currentTime>t+.5,start,10000);await waitMs(1200);
  const proof=await proveTone(viewer,'programme-live-audio');const overlap=await viewer.evaluate(()=>audioNowProbe.samples.filter(x=>x.active>1).length);observations.liveTone={...proof,overlap};assert.equal(overlap,0,'live tone has no overlap');
 });
 await check('automatic-video-ready-and-return',async()=>{
  await wait(viewer,()=>{const v=document.querySelector('#clip-player');return v&&v.readyState>=2&&!v.paused&&v.currentTime>.2},null,80000);
  const evidence=await viewer.evaluate(()=>{const play=audioNowProbe.events.findLast(x=>x.id==='clip-player'&&x.type==='playing');return {at:play?.at,ready:play?.media.find(x=>x?.id==='clip-player')?.ready,overlaps:audioNowProbe.samples.filter(x=>x.active>1).length}});
  observations.automatic=evidence;assert(evidence.ready>=2,'video ready at play');assert.equal(evidence.overlaps,0,'at most one unmuted media element');
  // Native play can precede the queued card mount. Require a real in-feed binding
  // to the current signed/verified clip rather than infer it from playback alone.
  await viewer.evaluate(()=>{const v=document.querySelector('#clip-player');window.__sharedFirstVideo={element:v,src:v.currentSrc||v.getAttribute('src')}});
  const bindingHandle=await wait(viewer,()=>{const v=document.querySelector('#clip-player'),initial=window.__sharedFirstVideo,row=v?.closest('li[data-entry-type="clip"],li[data-entry-type="replay"]'),id=row?.dataset.clipId||row?.dataset.parentClipId,s=window.sameEndPilotTest?.sharedLinkState?.(),c=sharedLinkProbe.clipCards.find(c=>c.clipId===id),manifest=sharedLinkProbe.manifests.find(m=>m.clipId===id),rect=v?.getBoundingClientRect(),style=v&&getComputedStyle(v);return !!v&&v===initial.element&&(v.currentSrc||v.getAttribute('src'))===initial.src&&!!row&&document.querySelector('#room-timeline').contains(row)&&row.contains(v)&&!!id&&c&&s?.programme?.selection?.id===id&&s.programme.selection.kind==='video'&&!s.programme.selection.finished&&!v.paused&&v.currentTime>.2&&v.readyState>=2&&!document.querySelector('#clip-playback').hidden&&rect.width>0&&rect.height>0&&style.display!=='none'&&style.visibility!=='hidden'?{clipId:id,entryType:row.dataset.entryType,sourceStable:true,signedCardAndManifest:true,inFeed:true}:false},null,10000);
  evidence.binding=await bindingHandle.jsonValue();evidence.clipId=evidence.binding.clipId;
  evidence.chosen=await viewer.evaluate(async id=>{const p=__chosenClipProof,x=audioNowProbe.expected,v=document.querySelector('#clip-player'),blob=p.videos.get(v.currentSrc),parent=sharedLinkProbe._signedCards.find(c=>c.clipId===id);if(!blob||!x||!parent||p.videoDrops||p.manifestDrops||p.envelopeDrops||p.errors)throw Error('chosen asset evidence unavailable');const result=await __verifyPlayedClip({parent,envelopes:p.envelopes.filter(e=>e.parentClipId===id),room:x.room,source:x.source,bytes:new Uint8Array(await blob.arrayBuffer()),manifests:p.manifests.map(m=>m.bytes),requests:sharedLinkProbe.metaRequests.map(r=>r.hash)});if(sharedLinkProbe.metaDropped||sharedLinkProbe.hashDropped||sharedLinkProbe.cardDropped)throw Error('chosen manifest observation incomplete');return result},evidence.clipId);
  evidence.pixels=await provePixels(viewer);evidence.liveUnderMutedVideo=await proveMutedVideoWithLive(viewer);
  await wait(viewer,t=>audioNowProbe.events.some(x=>x.id==='clip-player'&&x.type==='ended'&&x.at>t)&&!document.querySelector('#programme-live-audio').paused&&!document.querySelector('#programme-live-audio').muted,evidence.at,65000);observations.automatic=evidence;
 });
 await check('critical-audio-cached-and-manual',async()=>{
  // All application sends, including audio, clip control, pieces and chat, share this rate.
  const before=await viewer.evaluate(()=>({at:performance.now(),ids:sharedLinkProbe.clipCards.map(c=>c.clipId),hashes:sharedLinkProbe.clipCards.map(c=>c.hash),meta:sharedLinkProbe.metaRequests.length,epoch:window.sameEndPilotTest?.storyState?.().liveRecordingId}));
  observations.low={before:{at:before.at,cardCount:before.ids.length,hasEpoch:!!before.epoch},note:'A request after card arrival may have been admitted while audio was healthy before a later critical wait; samples do not establish exact request-time policy.'};
  observations.low.prerequisites={hasEpoch:!!before.epoch,hasInitialClip:!!observations.automatic.clipId,hasStateHook:await viewer.evaluate(()=>typeof window.sameEndPilotTest?.sharedLinkState==='function')};assert(observations.low.prerequisites.hasEpoch,'verified initial epoch required');assert(observations.low.prerequisites.hasInitialClip,'first clip required');assert(observations.low.prerequisites.hasStateHook,'read-only test-mode policy/selection hook is required');
  const hostEpoch=await host.evaluate(()=>window.sameEndPilotTest?.storyState?.().captureRecordingId);observations.low.prerequisites.sameEpoch=hostEpoch===before.epoch;assert(observations.low.prerequisites.sameEpoch,'source and viewer epoch match');
  await viewer.evaluate(ids=>{const state={samples:[],dropped:0,candidate:null,timer:null};const sample=()=>{try{const x=window.sameEndPilotTest?.sharedLinkState?.(),a=document.querySelector('#programme-live-audio'),b=a?.buffered,c=sharedLinkProbe.clipCards.find(c=>!ids.includes(c.clipId));if(c&&!state.candidate)state.candidate={clipId:c.clipId,infoHash:c.infoHash,at:c.at};const candidate=state.candidate,requests=candidate?sharedLinkProbe.metaRequests.filter(m=>m.lane==='base'&&m.hash===candidate.infoHash):[];const v=x?.viewer;const row={at:performance.now(),hidden:document.hidden,bufferSeconds:b?.length?Math.max(0,b.end(b.length-1)-a.currentTime):0,policy:x?.policy??null,directorWaiting:x?.directorWaiting??null,viewer:v?{enabled:v.enabled,mode:v.mode,held:v.held,automaticHeld:v.automaticHeld,manualIntent:v.manualIntent,ownership:v.ownership?.origin??null,waitReason:v.automaticWait?.reason??null,waitForCandidate:!!candidate&&v.automaticWait?.clipId===candidate.clipId}:null,audioPlayer:x?.audioPlayer?{ownsPlayback:x.audioPlayer.ownsPlayback,busy:x.audioPlayer.busy,userPaused:x.audioPlayer.userPaused,origin:x.audioPlayer.origin??null}:null,candidateSeen:!!candidate,candidateAt:candidate?.at??null,candidateRequests:requests.length,lastCandidateRequestAt:requests.at(-1)?.at??null,metaDropped:sharedLinkProbe.metaDropped,cardDropped:sharedLinkProbe.cardDropped};if(state.samples.length<240)state.samples.push(row);else state.dropped++}catch{state.dropped++}};window.__sharedLowTrace=state;sample();state.timer=setInterval(sample,1000)},before.ids);
  await hostEvidenceMark('before-low-rate');await host.evaluate(()=>sharedLinkProbe.shaper.setRate(14000));await hostEvidenceMark('low-rate-started');
  // Wait for actual native-buffer depletion. A low configured rate alone is not proof of critical health.
  await wait(viewer,()=>{const a=document.querySelector('#programme-live-audio');return a?.buffered.length&&a.buffered.end(a.buffered.length-1)-a.currentTime<.5},null,100000);
  const critical=await viewer.evaluate(()=>{const a=document.querySelector('#programme-live-audio');return {at:performance.now(),seconds:a.buffered.end(a.buffered.length-1)-a.currentTime,state:document.querySelector('#programme-state')?.textContent,base:sharedLinkProbe.delivered.base}});
  observations.low.critical=critical;
  // Replay the already received clip without a new META_REQ. Host cue uses existing UI.
  const row=host.locator(`li[data-entry-type="clip"][data-clip-id="${observations.automatic.clipId}"]`);await row.locator('details > summary').first().click();
  const replay=row.locator('[data-action="replay"]');await replay.waitFor({state:'visible',timeout:Math.min(15000,remaining())});
  const prior=await viewer.evaluate(hashes=>({meta:sharedLinkProbe.metaRequests.length,events:audioNowProbe.events.length,hashes}),observations.automatic.chosen.hashes);await replay.click();
  await wait(viewer,id=>{const v=document.querySelector('#clip-player'),r=v?.closest('li');return !!v&&!v.paused&&v.currentTime>.2&&(r?.dataset.clipId===id||r?.dataset.parentClipId===id)},observations.automatic.clipId,45000);
  const cached=await viewer.evaluate(({prior,id})=>{const c=sharedLinkProbe.clipCards.find(x=>x.clipId===id);return {id,manifest:c?.hash,newMeta:sharedLinkProbe.metaRequests.slice(prior.meta).filter(m=>m.lane==='base'&&prior.hashes.includes(m.hash)).length,checkedHashes:prior.hashes.length,events:audioNowProbe.events.length}},{prior,id:observations.automatic.clipId});const replayAsset=await viewer.evaluate(async({id,expected})=>{const p=__chosenClipProof,x=audioNowProbe.expected,v=document.querySelector('#clip-player'),blob=p.videos.get(v.currentSrc),parent=sharedLinkProbe._signedCards.find(c=>c.clipId===id);if(!blob||!x||!parent||p.videoDrops||p.manifestDrops||p.envelopeDrops||p.errors)throw Error('replay evidence unavailable');const r=await __verifyPlayedClip({parent,envelopes:p.envelopes.filter(e=>e.parentClipId===id),room:x.room,source:x.source,bytes:new Uint8Array(await blob.arrayBuffer()),manifests:p.manifests.map(m=>m.bytes),requests:sharedLinkProbe.metaRequests.map(m=>m.hash)});if(r.assetId!==expected)throw Error('cached representation changed');return r},{id:observations.automatic.clipId,expected:observations.automatic.chosen.assetId});cached.verified=replayAsset;observations.low.cached=cached;assert(cached.checkedHashes>1,'cached manifest has media objects');assert.equal(cached.newMeta,0,'cached replay unexpectedly requested a manifest or media object');
  const playingAt=await viewer.evaluate(()=>performance.now());await wait(viewer,t=>audioNowProbe.events.some(x=>x.id==='clip-player'&&x.type==='ended'&&x.at>t),playingAt,65000);
  // Let legitimate automatic video/audio ownership and director interludes finish. Select
  // a fresh card only when it actually reaches the policy's critical wait; retain defaults.
  // Earlier requests may have been admitted while healthy, so do not classify them by
  // card-arrival time. A sampled interval cannot prove cancellation of an earlier queue.
  await viewer.evaluate(()=>{window.__sharedHoldWindow=null;window.__sharedHoldProgress={resets:0,longestMs:0,requestsDuringInterruptedWindow:0,interruptedRequests:[],interruptedOverflow:0}});
  const windowHandle=await wait(viewer,ids=>{
   const x=window.sameEndPilotTest?.sharedLinkState?.(),v=x?.viewer,w=v?.automaticWait;
   const c=sharedLinkProbe.clipCards.find(c=>c.clipId===w?.clipId&&!ids.includes(c.clipId));
   const eligible=!!(c&&x?.policy?.critical===true&&w.reason==='live-audio-critical'&&!x.directorWaiting&&v.enabled&&!v.held&&!v.manualIntent&&!v.ownership&&document.querySelector('#stream-video-auto')?.checked);
   let t=window.__sharedHoldWindow;
   const finishInterrupted=priorWindow=>{
    // One closed window remains owned until its family evidence settles. Later
    // requests cannot extend that window, and a late child is included on resolution.
    if(priorWindow.endRequests===undefined){priorWindow.endRequests=sharedLinkProbe.metaRequests.length;priorWindow.endedAt=performance.now()}
    const hashes=__chosenClipProof.familyHashes(priorWindow.clipId,true);
    const requests=sharedLinkProbe.metaRequests.slice(priorWindow.startRequests,priorWindow.endRequests).filter(m=>m.lane==='base');
    const healthy=m=>Number.isFinite(m.snapshot?.snapshotAt)&&m.snapshot.snapshotAt>=m.at&&m.snapshot.critical===false&&m.snapshot.reason==='live-audio-healthy';
    // Unknown requests cannot be excluded by the absence of a child envelope.
    // A healthy unknown is a conservative upper bound: even if later attributed
    // to this family, it was healthy at dispatch. Other unknowns stay unresolved.
    if(requests.some(m=>!hashes.has(m.hash)&&!healthy(m)))return false;
    const progress=window.__sharedHoldProgress;progress.resets++;progress.longestMs=Math.max(progress.longestMs,priorWindow.endedAt-priorWindow.startedAt);
    const found=requests;
    progress.requestsDuringInterruptedWindow+=found.length;
    for(const m of found){const snap=m.snapshot,validSnapshot=Number.isFinite(snap?.snapshotAt)&&snap.snapshotAt>=m.at,classification=validSnapshot&&snap.critical===false&&snap.reason==='live-audio-healthy'?'healthy-at-attempt':validSnapshot&&snap.critical===true?'critical-at-attempt-unresolved':'unknown';const evidence={requestAt:m.at,snapshotAt:snap?.snapshotAt??null,classification,reason:snap?.reason??null,attribution:hashes.has(m.hash)?'verified-family':'healthy-base-upper-bound'};if(progress.interruptedRequests.length<64)progress.interruptedRequests.push(evidence);else progress.interruptedOverflow++}
    return true;
   };
   if(t&&(t.endRequests!==undefined||!eligible||t.clipId!==c.clipId)){
    if(!finishInterrupted(t))return false;
    window.__sharedHoldWindow=null;t=null;
   }
   if(!eligible)return false;
   const at=performance.now();
   if(!t){t=window.__sharedHoldWindow={clipId:c.clipId,infoHash:c.infoHash,startedAt:at,startRequests:sharedLinkProbe.metaRequests.length,metaDropped:sharedLinkProbe.metaDropped,cardDropped:sharedLinkProbe.cardDropped,hashDropped:sharedLinkProbe.hashDropped,envelopeDropped:__chosenClipProof.envelopeDrops,manifestDropped:__chosenClipProof.manifestDrops,observerErrors:__chosenClipProof.errors}}
   const hashes=__chosenClipProof.familyHashes(c.clipId,true),requests=sharedLinkProbe.metaRequests.slice(t.startRequests).filter(m=>m.lane==='base');
   if(requests.some(m=>!hashes.has(m.hash)))return false;
   const result={candidate:c,startedAt:t.startedAt,observedAt:at,startRequests:t.startRequests,requestsDuring:requests.length,metaDropped:sharedLinkProbe.metaDropped,cardDropped:sharedLinkProbe.cardDropped,traceComplete:t.metaDropped===0&&t.cardDropped===0&&t.hashDropped===0&&t.envelopeDropped===0&&t.manifestDropped===0&&t.observerErrors===0&&sharedLinkProbe.metaDropped===0&&sharedLinkProbe.cardDropped===0&&sharedLinkProbe.hashDropped===0&&__chosenClipProof.envelopeDrops===0&&__chosenClipProof.manifestDrops===0&&__chosenClipProof.errors===0,policy:x};
   if(result.requestsDuring>0||at-t.startedAt>=3000)return result;return false;
  },before.ids,100000);
  const held=await windowHandle.jsonValue(),candidate=held.candidate;
  observations.low.candidate={at:candidate.at,isNew:!before.hashes.includes(candidate.hash)};
  observations.low.holdProgress=await viewer.evaluate(()=>window.__sharedHoldProgress);
  observations.low.held={...held,candidate:{at:candidate.at,isNew:!before.hashes.includes(candidate.hash)}};
  const predicates={freshManifest:!before.hashes.includes(candidate.hash),critical:!!held.policy.policy.critical,waitingForCandidate:held.policy.viewer.automaticWait?.clipId===candidate.clipId,waitReason:held.policy.viewer.automaticWait?.reason==='live-audio-critical',directorReady:!held.policy.directorWaiting,viewerNotHeld:!held.policy.viewer.held,noManualIntent:!held.policy.viewer.manualIntent,noOwner:!held.policy.viewer.ownership,threeSeconds:held.observedAt-held.startedAt>=3000,interruptedAttemptsWereHealthyOrAbsent:observations.low.holdProgress.interruptedOverflow===0&&observations.low.holdProgress.interruptedRequests.every(r=>r.classification==='healthy-at-attempt'),noRequestsDuringEligibleHold:held.requestsDuring===0,requestAndCardTraceComplete:held.traceComplete};
  observations.low.predicates=predicates;for(const [name,passed] of Object.entries(predicates))assert(passed,`critical policy hold: ${name}`);
  const button=await openManualAction(viewer,`li[data-entry-type="clip"][data-clip-id="${candidate.clipId}"] [data-action="play"]`,'critical-manual-video',15000);
  const beforeManual=await viewer.evaluate(id=>{const s=window.sameEndPilotTest?.sharedLinkState?.(),card=s?.clipRoom?.cards?.find(c=>c.clipId===id);return {manifestObserved:sharedLinkProbe.manifests.some(m=>m.clipId===id),memoryComplete:card?.memory?.complete??null,diskIndexed:card?.disk?.indexed??null}},candidate.clipId);observations.low.manualPrecondition=beforeManual;
  await button.evaluate(el=>{window.__sharedManualClick=null;el.addEventListener('click',e=>{if(e.isTrusted&&e.currentTarget===el)window.__sharedManualClick=performance.now()},{capture:true,once:true})});await button.click();
  const manual=await viewer.evaluate(id=>{const s=window.sameEndPilotTest?.sharedLinkState?.();return {clickedAt:window.__sharedManualClick,viewerManual:s?.viewer?.manualIntent??null,programmeManual:s?.programme?.selection?.id===id&&s?.programme?.selection?.origin==='manual'}},candidate.clipId);observations.low.manual=manual;assert(Number.isFinite(manual.clickedAt),'trusted manual click captured');assert(manual.viewerManual||manual.programmeManual,'manual selection registered');
  const manualRequestHandle=await wait(viewer,x=>{const hashes=__chosenClipProof.familyHashes(x.id,true);const request=sharedLinkProbe.metaRequests.find(m=>m.lane==='base'&&hashes.has(m.hash)&&m.at>=x.at);return request?{at:request.at,kind:request.hash===x.hash?'parent-manifest':'family-manifest-or-object'}:false},{id:candidate.clipId,hash:candidate.infoHash,at:manual.clickedAt},25000);observations.low.manualRequest=await manualRequestHandle.jsonValue();
  observations.low.manualRemoteRequest=true;
  observations.low.trace=await viewer.evaluate(()=>{const t=window.__sharedLowTrace;clearInterval(t.timer);return {samples:t.samples,dropped:t.dropped}});
 });
 await check('restored-new-remote-video',async()=>{
  // Restore capacity first and let the manually requested transfer finish. Never
  // cancel an outstanding base transfer and then waive its resulting dropped bytes.
  await restoreCheckpoint('before-capacity-restored');
  await hostEvidenceMark('low-rate-end');await host.evaluate(()=>sharedLinkProbe.shaper.setRate(180000));await hostEvidenceMark('restored-rate-start');
  await restoreCheckpoint('capacity-restored-before-manual-native-start');
  await wait(viewer,()=>{const v=document.querySelector('#clip-player'),s=window.sameEndPilotTest?.sharedLinkState?.();return !!v&&!v.paused&&v.readyState>=2&&!s?.viewer?.active},null,90000);
  await restoreCheckpoint('manual-ready-unpaused-before-queue-drain');
  await wait(host,()=>{const s=sharedLinkProbe.shaper.stats();return s.queuedBytes===0&&s.nativeBufferedBytes===0},null,45000);
  await restoreCheckpoint('source-queue-empty-before-back');
  observations.low.manualSettledBeforeBack=true;
  await viewer.click('#programme-back-live');
  await restoreCheckpoint('back-clicked-before-visual-resumption');
  // Returning to live sound does not itself resume the visual following mode.
  // Explicitly use the real Go to latest control after the prior manual choice;
  // the fresh-card no-gesture baseline is captured only after this user action.
  const followingBefore=await viewer.evaluate(()=>{const f=window.sameEndPilotTest?.sharedLinkState?.().following;return f?{available:f.available,reading:f.reading,focusManaged:f.focusManaged,directorArmed:f.directorArmed,dropped:f.dropped,errorCount:f.errorCount}:null});
  observations.restore.visualResumption={before:followingBefore,after:null,trustedClick:false};
  assert(followingBefore?.available===true&&followingBefore.dropped===0&&followingBefore.errorCount===0,'visual following evidence unavailable');
  const latest=viewer.locator('#timeline-latest');await latest.waitFor({state:'visible',timeout:Math.min(15000,remaining())});
  await latest.evaluate(el=>{window.__restoreLatestClicks=[];const record=e=>window.__restoreLatestClicks.push({trusted:e.isTrusted,at:performance.now()});el.addEventListener('click',record,true);window.__restoreLatestCleanup=()=>el.removeEventListener('click',record,true)});
  await latest.click();
  await wait(viewer,()=>{const f=window.sameEndPilotTest?.sharedLinkState?.().following;return f?.available===true&&f.reading===false&&f.focusManaged===false&&f.directorArmed===true},null,15000);
  const followingAfter=await viewer.evaluate(()=>{const f=window.sameEndPilotTest?.sharedLinkState?.().following,clicks=window.__restoreLatestClicks;window.__restoreLatestCleanup?.();return {available:f?.available,reading:f?.reading,focusManaged:f?.focusManaged,directorArmed:f?.directorArmed,dropped:f?.dropped,errorCount:f?.errorCount,clickCount:clicks?.length,trustedClick:clicks?.length===1&&clicks[0].trusted===true}});
  observations.restore.visualResumption.after=followingAfter;observations.restore.visualResumption.trustedClick=followingAfter.trustedClick;
  assert(followingAfter.available===true&&followingAfter.reading===false&&followingAfter.focusManaged===false&&followingAfter.directorArmed===true&&followingAfter.dropped===followingBefore.dropped&&followingAfter.errorCount===0&&followingAfter.trustedClick,'trusted visual following resumption not established');
  await restoreCheckpoint('visual-following-resumed-before-evidence-baseline');
  const at=await viewer.evaluate(()=>({mono:performance.now(),wall:Date.now(),ids:sharedLinkProbe.clipCards.map(c=>c.clipId),hashes:sharedLinkProbe.hashed.map(h=>h.sha256),hashDropped:sharedLinkProbe.hashDropped,metaDropped:sharedLinkProbe.metaDropped,gestures:sharedLinkProbe.gestureCount,base:sharedLinkProbe.delivered.base}));
  await restoreCheckpoint('baseline-captured-before-trace-assertions');
  assert.equal(at.hashDropped,0,'prior digest trace incomplete');assert.equal(at.metaDropped,0,'prior request trace incomplete');
  await restoreCheckpoint('trace-assertions-passed-before-live-start');
  await wait(viewer,()=>{const a=document.querySelector('#programme-live-audio');return !a.paused&&!a.muted},null,30000);
  await restoreCheckpoint('live-started-before-tone');observations.restoredTone=await proveTone(viewer,'programme-live-audio');
  await restoreCheckpoint('live-tone-proved-before-fresh-card');
  const restoredViewerEpoch=await viewer.evaluate(()=>window.sameEndPilotTest?.storyState?.().liveRecordingId??null);
  const restoredSourceEpoch=await host.evaluate(()=>window.sameEndPilotTest?.storyState?.().captureRecordingId??null);
  observations.restore.restoredEpoch={viewer:restoredViewerEpoch,source:restoredSourceEpoch};
  const acceptedRestoredEpoch=requireRestoredEpoch(restoredViewerEpoch,restoredSourceEpoch);
  // The source's own capture-time caption must begin after restore, not merely be published after it.
  await wait(viewer,x=>sharedLinkProbe.clipCards.some(c=>{const m=c.caption.match(/Recorded moment · about ([^ ·]+)/),start=m?Date.parse(m[1]):NaN;return !x.ids.includes(c.clipId)&&!x.hashes.includes(c.hash)&&c.issuedAtMs>x.wall&&Number.isFinite(start)&&start>x.wall+2000}),at,115000);
  const fresh=await viewer.evaluate(x=>sharedLinkProbe.clipCards.find(c=>{const m=c.caption.match(/Recorded moment · about ([^ ·]+)/),start=m?Date.parse(m[1]):NaN;return !x.ids.includes(c.clipId)&&!x.hashes.includes(c.hash)&&c.issuedAtMs>x.wall&&Number.isFinite(start)&&start>x.wall+2000}),at);
  observations.restore.freshCard={observedAt:fresh.at,issuedAtMs:fresh.issuedAtMs,notInBaseline:!at.ids.includes(fresh.clipId),newManifest:!at.hashes.includes(fresh.hash)};
  await restoreCheckpoint('fresh-card-observed-before-epoch-assertion');
  const sourceEpoch=await host.evaluate(()=>window.sameEndPilotTest?.storyState?.().captureRecordingId??null);const viewerEpoch=await viewer.evaluate(()=>window.sameEndPilotTest?.storyState?.().liveRecordingId??null);observations.restore.laterEpoch={viewer:viewerEpoch,source:sourceEpoch,expected:acceptedRestoredEpoch};observations.restore.sourceEpochMatches=sourceEpoch===acceptedRestoredEpoch;requireRestoredEpoch(viewerEpoch,sourceEpoch,acceptedRestoredEpoch);
  await restoreCheckpoint('epoch-matched-before-healthy-policy');
  await wait(viewer,()=>{const s=window.sameEndPilotTest?.sharedLinkState?.();return s?.policy?.required===true&&s.policy.critical===false&&s.viewer.enabled&&!s.viewer.held&&!s.viewer.manualIntent&&!s.directorWaiting},null,30000);
  await restoreCheckpoint('healthy-policy-before-request-and-bytes');
  // Diagnostic only: retain booleans and counts, never card IDs or raw trace.
  // It does not change following, request or playback state.
  const inspectFresh=async()=>cleanupCap(viewer.evaluate(x=>{
   const p=window.sharedLinkProbe,s=window.sameEndPilotTest?.sharedLinkState?.(),f=s?.following;
   const row=[...document.querySelectorAll('li[data-entry-type="clip"]')].find(e=>e.dataset.clipId===x.clipId),rect=row?.getBoundingClientRect(),latest=document.querySelector('#timeline-latest');
   return {at:performance.now(),hashed:!!p?.hashed.some(h=>h.sha256===x.hash&&h.at>x.at),requested:!!p?.metaRequests.some(m=>m.lane==='base'&&m.hash===x.infoHash&&m.at>x.at),baseBytesAdvanced:(p?.delivered?.base??0)>x.base,hashDropped:p?.hashDropped??null,metaDropped:p?.metaDropped??null,cardDropped:p?.cardDropped??null,cardInFeed:!!row,cardInViewport:!!rect&&rect.width>0&&rect.height>0&&rect.bottom>0&&rect.top<innerHeight,latestVisible:!!latest&&!!latest.getClientRects().length&&!latest.hidden,following:f?{available:f.available,reading:f.reading,focusManaged:f.focusManaged,focused:f.focused,directorArmed:f.directorArmed,directorWaiting:f.directorWaiting,callbackPhase:f.callbackPhase,dropped:f.dropped,errorCount:f.errorCount}:null};
  },{...fresh,at:at.mono,base:at.base}),3000);
  try{observations.restore.freshBeforeWait=await inspectFresh()}catch{observations.restore.freshBeforeWait={unavailable:true}}
  try{await wait(viewer,x=>sharedLinkProbe.hashed.some(h=>h.sha256===x.hash&&h.at>x.at)&&sharedLinkProbe.metaRequests.some(m=>m.lane==='base'&&m.hash===x.infoHash&&m.at>x.at)&&sharedLinkProbe.delivered.base>x.base&&sharedLinkProbe.hashDropped===0&&sharedLinkProbe.metaDropped===0,{...fresh,at:at.mono,base:at.base},45000)}catch(error){try{observations.restore.freshDeliveryAtFailure=await inspectFresh()}catch{observations.restore.freshDeliveryAtFailure={unavailable:true}}throw error}

  observations.restore.freshDelivery=await viewer.evaluate(x=>({at:performance.now(),hashed:sharedLinkProbe.hashed.some(h=>h.sha256===x.hash&&h.at>x.at),requested:sharedLinkProbe.metaRequests.some(m=>m.lane==='base'&&m.hash===x.infoHash&&m.at>x.at),baseBytes:sharedLinkProbe.delivered.base,baselineBaseBytes:x.base,hashDropped:sharedLinkProbe.hashDropped,metaDropped:sharedLinkProbe.metaDropped}),{...fresh,at:at.mono,base:at.base});
  await restoreCheckpoint('fresh-request-and-bytes-before-video');
  await wait(viewer,id=>{const v=document.querySelector('#clip-player'),row=v?.closest('li');return !v.paused&&v.readyState>=2&&v.currentTime>.2&&row?.dataset.clipId===id},fresh.clipId,45000);
  await restoreCheckpoint('fresh-video-started-before-gesture-and-pixels');
  assert.equal(await viewer.evaluate(x=>sharedLinkProbe.gestureCount-x.gestures,at),0,'fresh clip was not automatic');const pixels=await provePixels(viewer);observations.restore.freshPixels=pixels;await restoreCheckpoint('fresh-pixels-proved-before-live-tone');const liveUnderMutedVideo=await proveMutedVideoWithLive(viewer);await restoreCheckpoint('fresh-live-tone-proved');await hostEvidenceMark('restored-fresh-pcm-proved');observations.fresh={automaticRecovery:true,epoch:acceptedRestoredEpoch,id:fresh.clipId,manifest:fresh.hash,sourceStartAfterRestore:true,viewerHashedManifest:true,viewerRequestedManifest:true,viewerBaseBytesAdvanced:true,pixels,liveUnderMutedVideo};
 });
 await check('audio-recovery-with-bounded-stress',async()=>{
  // Back is used only to establish live intent before the deliberate fault.
  await viewer.click('#programme-back-live');await wait(viewer,()=>{const a=document.querySelector('#programme-live-audio');return !a.paused&&!a.muted},null,30000);await proveTone(viewer,'programme-live-audio');
  const fault=await host.evaluate(()=>{sharedLinkProbe.expectedFaultAt=performance.now();return sharedLinkProbe.expectedFaultAt});(observations.hostMonotonicMarks??=[]).push({name:'recovery-fault-start',at:fault});
  const before=await viewer.evaluate(()=>{const p=audioNowProbe,a=p.pcs.filter(x=>x.kind==='audio'&&x.pc.connectionState==='connected'),last=p.verifiedAppends.at(-1);if(a.length!==1||!last)throw Error('audio fault preconditions unavailable');const x={pcs:p.pcs.length,binary:p.receivedBinary,verified:p.verifiedAppendCount,sequence:last.sequence,epoch:last.epochId,at:performance.now(),gestures:sharedLinkProbe.gestureCount,gestureDropped:sharedLinkProbe.gestureDropped};a[0].pc.close();return x});
  await host.fill('#chat-text','Generated recovery message');await host.click('#chat-send');await viewer.locator('li[data-entry-type="text"]').filter({hasText:'Generated recovery message'}).waitFor({timeout:Math.min(20000,remaining())});
  await wait(viewer,x=>audioNowProbe.pcs.length>x.pcs&&audioNowProbe.pcs.some(y=>y.kind==='audio'&&y.pc.connectionState==='connected')&&audioNowProbe.receivedBinary>x.binary&&audioNowProbe.verifiedAppends.some(a=>a.count>x.verified&&a.at>x.at&&a.epochId===x.epoch&&a.sequence>x.sequence),before,45000);
  await wait(viewer,()=>{const a=document.querySelector('#programme-live-audio');return !a.paused&&!a.muted&&a.currentTime>0},null,30000);
  const proof=await viewer.evaluate(x=>({newViewerGestures:sharedLinkProbe.gestureCount-x.gestures,gestureDropped:sharedLinkProbe.gestureDropped-x.gestureDropped,appendCount:audioNowProbe.verifiedAppendCount,epoch:window.sameEndPilotTest?.storyState?.().liveRecordingId,overlaps:audioNowProbe.samples.filter(s=>s.active>1).length}),before);
  assert.equal(proof.newViewerGestures,0,'recovery used a viewer gesture');assert.equal(proof.gestureDropped,0,'viewer gesture evidence overflow');assert.equal(proof.epoch,before.epoch);assert.equal(proof.overlaps,0);proof.tone=await proveTone(viewer,'programme-live-audio');await hostEvidenceMark('recovery-fault-end');
  const shaped=await host.evaluate(()=>({stats:sharedLinkProbe.shaper.stats(),errors:sharedLinkProbe.errors,expectedFaultAt:sharedLinkProbe.expectedFaultAt}));
  assert.equal(shaped.errors.length,0);assert.equal(shaped.stats.overflows,0);assert.equal(shaped.stats.sendFailures,0);assert.equal(shaped.stats.closedEnqueues,0);assert.equal(shaped.stats.otherFailures,0);
  assert.equal(shaped.stats.lossEvidenceVersion,'same-end-shared-loss/2');assert.equal(shaped.stats.lossEventsDropped,0,'loss-event ledger overflow');const drops=shaped.stats.lossEvents.filter(x=>x.type==='drop'),closed=shaped.stats.lossEvents.filter(x=>x.type==='closed');assert.equal(drops.length,shaped.stats.closedDrops,'bounded trace lost drop evidence');assert.equal(closed.reduce((n,x)=>n+x.nativeUnconfirmedBytes,0),shaped.stats.nativeUnconfirmedBytes,'bounded trace lost unconfirmed-native evidence');
  assert(shaped.stats.lanes.audio.released>0&&shaped.stats.lanes.base.released>0);const delivered=await viewer.evaluate(()=>sharedLinkProbe.delivered);assert(delivered.audio>0&&delivered.base>0);proof.delivered=delivered;observations.boundedRecoveryLoss=classifySharedLossEvents(shaped.stats.lossEvents,observations.hostMonotonicMarks,{ledgerOverflow:shaped.stats.lossEventsDropped});
  observations.recovery={noViewerGesture:true,newConnection:true,newVerifiedAudio:true,proof,shaper:shaped.stats};
 });


 await check('audio-pc-fault-preserves-pause-and-manual',async()=>{
  await viewer.click('#watch-stop');await wait(viewer,()=>document.querySelector('#programme-live-audio')?.paused,null,10000);
  await hostEvidenceMark('paused-fault-start');const paused=await viewer.evaluate(()=>{const p=audioNowProbe,a=p.pcs.filter(x=>x.kind==='audio'&&x.pc.connectionState==='connected');if(a.length!==1)throw Error('pause fault has no unique audio peer');const x={pcs:p.pcs.length,gestures:sharedLinkProbe.gestureCount};a[0].pc.close();return x});
  await wait(viewer,x=>audioNowProbe.pcs.length>x.pcs&&audioNowProbe.pcs.some(y=>y.kind==='audio'&&y.pc.connectionState==='connected'),paused,45000);await waitMs(1500);
  assert(await viewer.locator('#programme-live-audio').evaluate(a=>a.paused));assert.equal(await viewer.evaluate(x=>sharedLinkProbe.gestureCount-x.gestures,paused),0,'viewer gesture during paused recovery');
  await hostEvidenceMark('paused-fault-end');
  // Explicit return-to-live can discard an expired paused position and replace
  // its peer connection. Record this action separately from either injected fault.
  await hostEvidenceMark('live-resume-start');
  const resumeBefore=await viewer.evaluate(()=>{const p=audioNowProbe,pcs=p.pcs.filter(x=>x.kind==='audio'),connected=pcs.map((x,i)=>({x,i})).filter(({x})=>x.pc.connectionState==='connected'),last=p.verifiedAppends.at(-1),button=document.querySelector('#programme-back-live');if(connected.length!==1||!last||!button)throw Error('live resume baseline unavailable');const live=document.querySelector('#programme-live-audio');window.__sharedLiveResume={pcs,previous:connected[0].x.pc,clicks:[],initialTime:live.currentTime};const listener=e=>window.__sharedLiveResume.clicks.push({trusted:e.isTrusted});button.addEventListener('click',listener,true);window.__sharedLiveResume.remove=()=>button.removeEventListener('click',listener,true);return {at:performance.now(),wall:Date.now(),count:pcs.length,index:connected[0].i,verified:p.verifiedAppendCount,sequence:last.sequence,epoch:last.epochId,gestures:sharedLinkProbe.gestureCount,recovery:window.sameEndPilotTest.storyState().liveAudioRecovery}});
  await viewer.click('#programme-back-live');
  await wait(viewer,x=>{const p=audioNowProbe,a=document.querySelector('#programme-live-audio');return a&&!a.paused&&!a.muted&&a.readyState>=2&&p.verifiedAppends.some(v=>v.at>x.at&&v.count>x.verified&&v.sequence>x.sequence&&v.epochId===x.epoch)},resumeBefore,20000);
  const resumeToneAt=await viewer.evaluate(()=>({at:performance.now(),time:document.querySelector('#programme-live-audio').currentTime}));
  await wait(viewer,x=>{const p=audioNowProbe,a=document.querySelector('#programme-live-audio'),tones=p.samples.filter(s=>{const m=s.media.find(m=>m?.id==='programme-live-audio'),t=s.tone['programme-live-audio'];return s.at>=x.at&&m&&!m.paused&&!m.muted&&t&&t.rms>.001&&Math.abs(t.peakHz-440)<25});return a&&!a.paused&&!a.muted&&a.currentTime>x.time+.5&&tones.length>=3},resumeToneAt,10000);
  const resumeProof=await viewer.evaluate(({before,toneAt})=>{const p=audioNowProbe,pcs=p.pcs.filter(x=>x.kind==='audio'),connected=pcs.map((x,i)=>({x,i})).filter(({x})=>x.pc.connectionState==='connected'),last=p.verifiedAppends.at(-1),capture=window.__sharedLiveResume;capture.remove();const tones=p.samples.filter(s=>{const m=s.media.find(m=>m?.id==='programme-live-audio'),t=s.tone['programme-live-audio'];return s.at>=toneAt.at&&m&&!m.paused&&!m.muted&&t&&t.rms>.001&&Math.abs(t.peakHz-440)<25});return {startedAt:before.at,finishedAt:performance.now(),trustedClicks:capture.clicks.length===1&&capture.clicks[0].trusted?1:0,gestures:sharedLinkProbe.gestureCount-before.gestures,gestureEvents:sharedLinkProbe.gestures.slice(before.gestures).map(e=>({type:e.type,at:e.at})),gestureDropped:sharedLinkProbe.gestureDropped,beforeCount:before.count,afterCount:pcs.length,beforeIndex:before.index,afterIndex:connected.length===1?connected[0].i:null,previousState:capture.previous.connectionState,beforeVerified:before.verified,afterVerified:p.verifiedAppendCount,beforeSequence:before.sequence,afterSequence:last?.sequence??null,sameEpoch:last?.epochId===before.epoch,nativeAdvance:document.querySelector('#programme-live-audio').currentTime-toneAt.time,toneSamples:tones.length,maxRms:Math.max(0,...tones.map(s=>s.tone['programme-live-audio'].rms)),analyserRunning:p.ctx?.state==='running'&&!p.analyserError,beforeRecovery:before.recovery,afterRecovery:window.sameEndPilotTest.storyState().liveAudioRecovery}},{before:resumeBefore,toneAt:resumeToneAt});
  observations.liveResume={...resumeProof,observedMode:requireSharedLiveResumeProof(resumeProof)};
  await hostEvidenceMark('live-resume-end');
  const manualButton=await openManualAction(viewer,'li[data-entry-type="clip"] [data-action="play"]','recovery-manual-video',15000);await manualButton.click();
  await wait(viewer,()=>{const v=document.querySelector('#clip-player'),a=document.querySelector('#programme-live-audio');return !v.paused&&v.muted&&v.readyState>=2&&!a.paused&&!a.muted},null,35000);
  const manualBefore=await proveMutedVideoWithLive(viewer);
  await hostEvidenceMark('manual-fault-start');const manual=await viewer.evaluate(()=>{const p=audioNowProbe,a=p.pcs.filter(x=>x.kind==='audio'&&x.pc.connectionState==='connected'),last=p.verifiedAppends.at(-1),selection=window.sameEndPilotTest?.sharedLinkState?.().programme?.selection;if(a.length!==1||!last||selection?.kind!=='video'||selection.origin!=='manual')throw Error('manual fault preconditions unavailable');const x={pcs:p.pcs.length,gestures:sharedLinkProbe.gestureCount,at:performance.now(),binary:p.receivedBinary,verified:p.verifiedAppendCount,epoch:last.epochId,sequence:last.sequence,clipId:selection.id};a[0].pc.close();return x});
  await wait(viewer,x=>audioNowProbe.pcs.length>x.pcs&&audioNowProbe.pcs.some(y=>y.kind==='audio'&&y.pc.connectionState==='connected')&&audioNowProbe.receivedBinary>x.binary&&audioNowProbe.verifiedAppends.some(a=>a.count>x.verified&&a.at>x.at&&a.epochId===x.epoch&&a.sequence>x.sequence),manual,45000);
  await wait(viewer,()=>{const a=document.querySelector('#programme-live-audio');return !a.paused&&!a.muted&&a.currentTime>0},null,30000);
  assert.equal(await viewer.evaluate(x=>sharedLinkProbe.gestureCount-x.gestures,manual),0,'viewer gesture during manual recovery');
  const manualToneAfter=await proveTone(viewer,'programme-live-audio');
  const v=await viewer.locator('#clip-player').evaluate(e=>({paused:e.paused,ended:e.ended,muted:e.muted}));assert(!v.paused||v.ended,'manual clip was unexpectedly paused');if(!v.ended){assert(v.muted,'manual video must remain muted');assert(await viewer.evaluate(id=>{const s=window.sameEndPilotTest?.sharedLinkState?.().programme?.selection;return s?.id===id&&s.origin==='manual'},manual.clipId),'manual selection changed during recovery')}
  await hostEvidenceMark('manual-fault-end');observations.manualRecoveryMedia={before:manualBefore,liveToneAfter:manualToneAfter,clip:v};
  const final=await host.evaluate(()=>({stats:sharedLinkProbe.shaper.stats(),errors:sharedLinkProbe.errors,expectedFaultAt:sharedLinkProbe.expectedFaultAt}));assert.equal(final.stats.lossEvidenceVersion,'same-end-shared-loss/2');assert.equal(final.stats.lossEventsDropped,0,'loss-event ledger overflow');const drops=final.stats.lossEvents.filter(x=>x.type==='drop'),closes=final.stats.lossEvents.filter(x=>x.type==='closed');
  assert.equal(final.errors.length,0);assert.equal(final.stats.overflows,0);assert.equal(final.stats.sendFailures,0);assert.equal(final.stats.closedEnqueues,0);assert.equal(final.stats.otherFailures,0);assert.equal(drops.length,final.stats.closedDrops);assert.equal(closes.reduce((n,x)=>n+x.nativeUnconfirmedBytes,0),final.stats.nativeUnconfirmedBytes);observations.boundedRecoveryLossFinal=classifySharedLossEvents(final.stats.lossEvents,observations.hostMonotonicMarks,{complete:true,ledgerOverflow:final.stats.lossEventsDropped});
  observations.preserved={pausedRecovery:true,manualRecovery:true,noViewerGestureAfterFault:true,finalShaper:final.stats};
 });

}catch(error){if(ticker){clearInterval(ticker);ticker=undefined}if(stage==='automatic-video-ready-and-return'&&viewer&&!viewer.isClosed())try{observations.automaticBindingAtFailure=await cleanupCap(viewer.evaluate(()=>{const v=document.querySelector('#clip-player'),row=v?.closest('li'),s=window.sameEndPilotTest?.sharedLinkState?.(),rect=v?.getBoundingClientRect();return {parentId:v?.parentElement?.id??null,playbackParentId:document.querySelector('#clip-playback')?.parentElement?.id??null,rowType:row?.dataset.entryType??null,rowClip:row?.dataset.clipId??null,rowParentClip:row?.dataset.parentClipId??null,parked:!!document.querySelector('#clip-player-parking')?.contains(v),playbackHidden:document.querySelector('#clip-playback')?.hidden??null,inTimeline:!!document.querySelector('#room-timeline')?.contains(v),video:v?{paused:v.paused,ready:v.readyState,time:v.currentTime,width:rect.width,height:rect.height}:null,viewer:s?.viewer??null,programme:s?.programme??null,verifiedCards:sharedLinkProbe.clipCards.length,verifiedManifests:sharedLinkProbe.manifests.length}}),3000)}catch{observations.automaticBindingAtFailure={unavailable:true}}if(stage==='critical-audio-cached-and-manual'){observations.low??={};if(viewer&&!viewer.isClosed())try{observations.low.failureState=await cleanupCap(viewer.evaluate(()=>{const t=window.__sharedLowTrace;if(t)clearInterval(t.timer);const x=window.sameEndPilotTest?.sharedLinkState?.(),a=document.querySelector('#programme-live-audio'),b=a?.buffered,v=x?.viewer;return {at:performance.now(),hidden:document.hidden,bufferSeconds:b?.length?Math.max(0,b.end(b.length-1)-a.currentTime):0,policy:x?.policy??null,directorWaiting:x?.directorWaiting??null,viewer:v?{enabled:v.enabled,mode:v.mode,suspended:v.suspended,held:v.held,automaticHeld:v.automaticHeld,manualHold:v.manualHold,userPaused:v.userPaused,manualIntent:v.manualIntent,ownership:v.ownership?.origin??null,waitReason:v.automaticWait?.reason??null}:null,holdProgress:window.__sharedHoldProgress??null,holdWindow:window.__sharedHoldWindow??null,familyObservation:window.__chosenClipProof?.lastFamilyObservation??null,audioPlayer:x?.audioPlayer?{ownsPlayback:x.audioPlayer.ownsPlayback,busy:x.audioPlayer.busy,userPaused:x.audioPlayer.userPaused,origin:x.audioPlayer.origin??null}:null,programme:x?.programme?{intent:x.programme.intent,owner:x.programme.owner,pending:!!x.programme.pending,selectionKind:x.programme.selection?.kind??null}:null,clipRoomCounts:{cards:x?.clipRoom?.cards?.length??null},delivered:sharedLinkProbe.delivered,trace:t?{samples:t.samples,dropped:t.dropped}:null}}),3000)}catch{observations.low.failureState={unavailable:true}}if(host&&!host.isClosed())try{observations.low.failureShaper=await cleanupCap(host.evaluate(()=>{const s=sharedLinkProbe.shaper.stats();const {events,...summary}=s;return summary}),3000)}catch{observations.low.failureShaper={unavailable:true}}}failure={stage:resourceStop?.stage??stage,reason:String(error?.message||'failure').split(/[\r\n]/,1)[0].replace(/(?:https?|wss?):\/\/\S+/gi,'[URL]').replace(/[A-Za-z0-9_-]{32,}/g,'[redacted]').slice(0,180)};for(const [name,page] of [['host',host],['viewer',viewer]])if(page&&!page.isClosed())try{observations[`${name}AtFailure`]=await cleanupCap(trace(page),3000)}catch{observations[`${name}AtFailure`]={unavailable:true}}}
finally{
 if(ticker){clearInterval(ticker);ticker=undefined}
 for(const page of pages)if(!page.isClosed())try{const drops=await cleanupCap(page.evaluate(async()=>{window.sharedLinkProbe?.stop();const p=window.__chosenClipProof;if(!p)return 1;const until=performance.now()+1000;while(Object.keys(p.manifestPending).length&&performance.now()<until)await new Promise(r=>setTimeout(r,10));const n=p.videoDrops+p.manifestDrops+p.envelopeDrops+p.errors+Object.keys(p.manifestPending).length;p.stop();return n}),2000);if(drops)errors.push('chosen asset evidence incomplete')}catch{errors.push('shared shaper cleanup failed')}
 try{await cleanupCap(Promise.all([sampleInFlight,nativeSampleInFlight]),10000);cleanup.samplingSettled=true}catch{errors.push('in-flight memory sample did not settle')}
 for(const page of pages)if(!page.isClosed())try{const p=await cleanupCap(page.evaluate(()=>({binary:audioNowProbe.coordinatorBinary,mediaFrames:audioNowProbe.coordinatorMediaFrames})),2000);if(p.binary||p.mediaFrames)errors.push('programme media or card metadata reached coordinator')}catch{}
 for(const page of pages)if(!page.isClosed())try{await cleanupCap(page.locator('#leave').click({timeout:2000}),3000)}catch{}
 let fenceClean=await cleanupCap(fence.shutdown(10000),11000).catch(()=>false);
 try{await cleanupCap(waitStages(),8000);cleanup.stageSettled=true}catch{errors.push('in-flight stage did not settle')}
 fenceClean=(await cleanupCap(fence.shutdown(10000),11000).catch(()=>false))&&fenceClean;
 cleanup.contexts=fenceClean&&cleanup.stageSettled;if(!cleanup.contexts)errors.push('context cleanup unverified');

 if(owned)try{audit=await cleanupCap(owned.close(),55000);cleanup.browser=!!audit?.passed;if(!audit?.passed)errors.push('owned browser cleanup unverified')}catch{errors.push('owned browser cleanup failed')}
 else if(lateBrowserCleanup)try{cleanup.browser=await cleanupCap(lateBrowserCleanup,55000);if(!cleanup.browser)errors.push('late browser cleanup unverified')}catch{errors.push('late browser cleanup unverified')}
 if(sampler)try{await cleanupCap(sampler.close(),12000);cleanup.sampler=true;resources.provenance=sampler.provenance()}catch{errors.push('memory sampler cleanup failed')}finally{resources.provenance=sampler.provenance()}
 else if(lateSamplerCleanup)try{cleanup.sampler=await cleanupCap(lateSamplerCleanup,30000);if(!cleanup.sampler)errors.push('late sampler cleanup unverified')}catch{errors.push('late sampler cleanup unverified')}
 if(control)try{await cleanupCap(control.close());cleanup.server=cleanup.stageSettled;if(!cleanup.server){void waitStages().then(()=>control.close()).catch(()=>{});errors.push('server cleanup unverified after unsettled work')}}catch{void waitStages().then(()=>control.close()).catch(()=>{});errors.push('local server cleanup failed')}
 try{checks.inputFreeze=await inputFreezeMatches();if(!checks.inputFreeze)errors.push('frozen inputs changed during the run')}catch{checks.inputFreeze=false;errors.push('frozen input verification unavailable')}
 const required=['inputFreeze','room-and-isolation','real-capture-and-signed-head','live-decoded-tone','automatic-video-ready-and-return','critical-audio-cached-and-manual','restored-new-remote-video','audio-recovery-with-bounded-stress','audio-pc-fault-preserves-pause-and-manual'];
 const report={lossEvidenceVersion:'same-end-shared-loss/2',scenario:'audio-recovery-with-bounded-stress',passed:!failure&&!resourceStop&&!errors.length&&required.every(k=>checks[k])&&!!audit?.passed&&Object.values(cleanup).every(Boolean),scope:'Separate bounded scarcity/recovery scenario; historical native samples may predate a fault window and are reported as historical upper-bound observations, with no claim of freshness, cause or actual loss. Audio close/drop evidence within the measured scarcity-to-restored-PCM or individually bounded explicit fault windows is classified, not claimed delivered. This is not equivalent to the strict no-pre-fault-unconfirmed shared-link gate. One shared application-egress FIFO/token bucket across all source-to-viewer RTC data channels. Counts application bytes released to SCTP, not wire overhead, reverse-path traffic, ISP or device bandwidth. Generated current-run moving pixels and 440 Hz oscillator; real browser tab capture, local private room, strict user activation, native media and RTC. Local ASR and AI options explicitly disabled before capture. Same-origin local loopback fixture uses HTTP, not HTTPS. Muted picture and decoded 440 Hz live sound are observed concurrently in native media and 100 ms samples. Visual following is explicitly resumed with Go to latest after the prior manual interaction; automatic recovery is tested after that action. One Mac, no physical listening or separate-network acceptance; samples do not cover every instant.',checks,resources,cleanup,notRun:required.filter(k=>!checks[k]&&k!==failure?.stage),stages,observations,failure,errors,cleanupVerified:Object.values(cleanup).every(Boolean)&&!!audit?.passed,physicalListening:false,separateNetworks:false};
 if(reportPath?.startsWith('/'))try{await writeFile(reportPath,JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'})}catch{console.error('Private report could not be written');process.exitCode=1}
 console.log(JSON.stringify({passed:report.passed,checks,failure,errors,cleanupVerified:report.cleanupVerified}));if(!report.passed)process.exitCode=1;
}

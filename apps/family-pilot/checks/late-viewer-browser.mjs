import {readBrowserRenditionCode,allowedRenditionCodeRequest} from './rendition-browser-assets.mjs';
// REVIEW-ONLY driver. Root must pin the built checkout and browser and supply its
// sole-CFT preflight and input freeze. The owned-memory guard below is mandatory. Run once from apps/family-pilot; never runs providers.
// PILOT_BROWSER: absolute Chrome for Testing path; PILOT_VERSION: exact version;
// PILOT_REPORT: fresh absolute private JSON path. This is not family/device acceptance.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {createControlServer} from '../server.mjs';
import {PAGE_ASSETS} from '../photo-assets.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';
import {createLifecycleFence} from './owned-lifecycle-fence.mjs';
import {createOwnedMemorySampler} from './owned-process-memory.mjs';
import {admitOwnedMemory} from './owned-memory-admission.mjs';
import {memoryAnomalyEvidence,pairedMemoryFailure,pairedEvidenceComplete,systemMemoryFailure,changedCensusFailure} from './audio-now-memory-diagnostics.mjs';

const renditionCode=await readBrowserRenditionCode();
const executablePath=process.env.PILOT_BROWSER,version=process.env.PILOT_VERSION,reportPath=process.env.PILOT_REPORT;
const fence=createLifecycleFence();
const stageTasks=new Set();
const trackStage=p=>{const settled=p.then(()=>{},()=>{});stageTasks.add(settled);settled.finally(()=>stageTasks.delete(settled));return p};
const waitStages=async()=>{while(stageTasks.size)await Promise.all([...stageTasks])};
const runMs=450000,deadline=Date.now()+runMs,contexts=[],pages=[],checks={},observations={},errors=[],stages=[];
let control,owned,audit,stage='preflight',host,viewer,source,failure,invite;
let sampler,samplerCreation,launchPromise,lateSamplerCleanup,lateBrowserCleanup,ticker,sampleInFlight=Promise.resolve(),nativeSampleInFlight=Promise.resolve(),resourceStop,resolveStop;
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
const wait=(page,fn,arg=null,ms=30000)=>cap(page.waitForFunction(fn,arg,{timeout:Math.min(ms,remaining())}),ms);
const ready=page=>wait(page,()=>document.querySelector('#chat-status')?.textContent.startsWith('1 chat connection')&&!document.querySelector('#chat-send')?.disabled,null,30000);
const waitMs=ms=>cap(new Promise(resolve=>setTimeout(resolve,ms)),ms+1000);
const task=async fn=>cap(trackStage(Promise.resolve().then(fn)));
const acquireContext=options=>fence.acquire(()=>owned.browser.newContext(options),context=>context.close());
const check=async(name,fn)=>{mark(name);await task(fn);checks[name]=true};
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
 const p=window.audioNowProbe;const media=id=>{const e=document.getElementById(id),b=[];if(!e)return null;for(let i=0;i<e.buffered.length;i++)b.push([e.buffered.start(i),e.buffered.end(i)]);return {id,time:e.currentTime,duration:Number.isFinite(e.duration)?e.duration:null,paused:e.paused,muted:e.muted,ended:e.ended,ready:e.readyState,buffered:b}};
 return {media:['programme-live-audio','clip-player','clip-audio-player'].map(media),soundControl:document.querySelector('#stream-sound')?.getAttribute('aria-pressed')??null,analyserState:p?.ctx?.state??null,analyserError:p?.analyserError??false,sampleDropped:p?.sampleDropped??null,eventDropped:p?.eventDropped??null,status:document.querySelector('#programme-state')?.textContent?.slice(0,120),chatReady:!document.querySelector('#chat-send')?.disabled,headCount:p?.validHeads.length??0,receivedBinary:p?.receivedBinary??0,latestHead:p?.validHeads.at(-1)?{epoch:p.validHeads.at(-1).epochId,state:p.validHeads.at(-1).state,sequence:p.validHeads.at(-1).sequence}:null,verifiedAppendCount:p?.verifiedAppendCount??0,sockets:p?.sockets.map(x=>x.readyState)??[],story:window.sameEndPilotTest?.storyState?.()??null,connectionNote:document.querySelector('#moments-connection')?.textContent?.slice(0,180),momentNote:document.querySelector('#moments-status')?.textContent?.slice(0,180),chatNote:document.querySelector('#chat-status')?.textContent?.slice(0,180),connections:p?.pcs.map(x=>({kind:x.kind,state:x.pc.connectionState}))??[],captureCount:p?.captures.length??0,policySamples:p?.policySamples??[],policyTraceError:p?.policyTraceError??false,chatFrames:p?.chatFrames??[],chatCloses:p?.chatCloses??[],chatCloseRequests:p?.chatCloseRequests??[],events:p?.events.slice(-30)??[]};
});
try{
 assert(executablePath?.startsWith('/')&&version&&reportPath?.startsWith('/'),'absolute browser and report paths plus exact browser version required');
 mark('resource-preflight');
 samplerCreation=createOwnedMemorySampler();try{sampler=await cap(samplerCreation,20000)}catch(error){lateSamplerCleanup=samplerCreation.then(async x=>{try{await x.close();return true}finally{resources.provenance=x.provenance()}}).catch(()=>false);failResource('memory sampler setup unavailable or timed out');throw error}
 resources.provenance=sampler.provenance();try{resources.preflight=await cap(sampler.system(),6000)}catch(error){failResource('system preflight unavailable or timed out');throw error}
 const preflightFailure=systemFailure(resources.preflight)||systemFailure(resources.preflight?.laterSample);if(preflightFailure){failResource(preflightFailure);throw Error('resource stop: '+preflightFailure)}
 mark('prepare');
 const verifier=await build({stdin:{contents:"import {verifyAudioHead} from './src/live-audio-contract';window.__verifyAudioNow=verifyAudioHead",resolveDir:process.cwd(),sourcefile:'audio-now-verifier.ts',loader:'ts'},bundle:true,format:'iife',platform:'browser',write:false});
 control=createControlServer({testMode:true,maxPeers:8,iceServers:[]});
 await cap(new Promise((resolve,reject)=>{control.server.once('error',reject);control.server.listen(0,'127.0.0.1',resolve)}),15000);
 const base=`http://127.0.0.1:${control.server.address().port}/`,origin=new URL(base).origin;
 launchPromise=launchOwnedBrowser({executablePath,version,label:'audio-now-native',runtimeAsyncCensus:true,autoplayPolicy:'document-user-activation-required',args:[`--auto-select-tab-capture-source-by-title=${title}`,'--disable-background-timer-throttling','--disable-renderer-backgrounding']});
 try{owned=await cap(launchPromise,45000)}catch(error){lateBrowserCleanup=launchPromise.then(x=>x.close()).then(a=>!!a?.passed,()=>false);throw error}
 mark('owned-resource-initial');
 const trackNative=p=>{nativeSampleInFlight=p.then(()=>{},()=>{});return p};
 const admissionPromise=admitOwnedMemory({sample:()=>trackNative(sampler.sample(owned)),system:()=>trackNative(sampler.system()),evidence:value=>memoryAnomalyEvidence(value,{stage,reason:'startup admission attempt',uid:process.getuid()}),checkSystem:reading=>systemFailure(reading)||systemFailure(reading?.laterSample),checkChanged:(value,snapshot)=>changedCensusFailure(value,snapshot,{ledgerMaxBytes:resources.policy.ledgerMaxBytes,swapGrowthMaxBytes:resources.policy.swapGrowthMaxBytes,preflight:resources.preflight}),checkValue:(value,snapshot)=>!pairedEvidenceComplete(snapshot)?'paired resource evidence incomplete or exceeds bound':pairedMemoryFailure(value,{ledgerMaxBytes:resources.policy.ledgerMaxBytes,swapGrowthMaxBytes:resources.policy.swapGrowthMaxBytes,preflight:resources.preflight})});
 const admission=await cap(trackStage(admissionPromise),6000);const {value:admittedValue,...admissionEvidence}=admission;resources.admission=admissionEvidence;
 if(!admission.accepted){failResource('startup admission: '+admission.reason,admittedValue);throw Error('resource stop: '+resourceStop.reason)}
 sampling=true;sampleInFlight=sampleOwned(admittedValue).finally(()=>{sampling=false});await cap(sampleInFlight,8000);if(resourceStop)throw Error('resource stop: '+resourceStop.reason);
 ticker=setInterval(scheduleSample,2000);
 async function createPage(viewerMode){
  const ctx=await acquireContext({viewport:viewerMode?{width:390,height:844}:{width:1200,height:900}});contexts.push(ctx);
  await ctx.addInitScript({content:verifier.outputFiles[0].text});
  await ctx.addInitScript(()=>{
   const p=window.audioNowProbe={captures:[],sockets:[],pcs:[],validHeads:[],validHeadEvents:[],validHeadCount:0,invalidHeads:0,receivedBinary:0,verifiedAppends:[],verifiedAppendCount:0,coordinatorBinary:0,coordinatorMediaFrames:0,events:[],samples:[],eventDropped:0,sampleDropped:0,policySamples:[],nextPolicySample:0,chatFrames:[],chatCloses:[],chatCloseRequests:[],nextChannel:0,analysers:{},ctx:null,expected:null};
   const bounded=(arr,x,max=1500)=>{arr.push(x);if(arr.length>max){if(arr===p.events)p.eventDropped++;if(arr===p.samples)p.sampleDropped++;arr.shift()}};
   const display=navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
   navigator.mediaDevices.getDisplayMedia=async options=>{const stream=await display(options);p.captures.push(stream);return stream};
   navigator.mediaDevices.getUserMedia=async()=>{throw Error('Microphone unavailable in generated fixture')};
   const NativeWS=WebSocket,wsSend=NativeWS.prototype.send;NativeWS.prototype.send=function(data){if(typeof data!=='string')p.coordinatorBinary++;else if(/live-audio-head|clip-card|clip-audio-asset-card/.test(data))p.coordinatorMediaFrames++;return Reflect.apply(wsSend,this,[data])};window.WebSocket=new Proxy(NativeWS,{construct(target,args,newTarget){const ws=Reflect.construct(target,args,newTarget);p.sockets.push(ws);return ws}});
   const NativePC=RTCPeerConnection;
   function observe(ch,entry){
    if(ch.label==='room-chat-1'){
     const channel=++p.nextChannel;let windowAt=0,windowCount=0;const recent=[],chatTypes=new Set(['text','ack','live-audio-hello','live-audio-head','live-audio-signal','live-audio-reset','live-audio-reset-request','programme-position','clip-hello','clip-card','clip-have','clip-withdraw','clip-audio-asset-hello','clip-audio-asset-card','clip-audio-asset-have','clip-audio-asset-withdraw','clip-still-hello','clip-still-card','clip-still-have','clip-still-v2-hello','clip-still-v2-card','clip-still-v2-have','match-hello','match-update','automatic-transcript','ai-commentary','commentary-hello','ai-clip-caption','clip-caption-hello','clip-caption-want','clip-replay','clip-replay-hello','clip-replay-revoke']);
     ch.addEventListener('message',event=>{const wall=Date.now(),at=performance.now();if(wall-windowAt>=1000){windowAt=wall;windowCount=0}windowCount++;let type='non-json';try{const m=JSON.parse(event.data);type=chatTypes.has(m.type)?m.type:'other'}catch{}const frame={channel,at,type,wireType:typeof event.data,bytes:typeof event.data==='string'?new TextEncoder().encode(event.data).length:null,windowCount};bounded(recent,frame,48);bounded(p.chatFrames,frame,512)});
     const details=()=>({channel,at:performance.now(),windowCount,observedWindowAgeMs:Date.now()-windowAt,last:recent.slice(-32)});
     const close=ch.close.bind(ch);ch.close=function(...args){try{let callsite=null;const match=/app\.js:(\d+):(\d+)/.exec(new Error().stack||'');if(match)callsite={line:Number(match[1]),column:Number(match[2])};bounded(p.chatCloseRequests,{...details(),callsite},32)}catch{}return Reflect.apply(close,ch,args)};
     ch.addEventListener('close',()=>bounded(p.chatCloses,details(),32));
    }
    if(ch.label.startsWith('live-audio-1-'))entry.kind='audio';else if(ch.label==='room-chat-1'||ch.label==='control')entry.kind=entry.kind==='audio'?'audio':'base';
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
   const snapshot=()=>ids.map(id=>{const e=document.getElementById(id);return e?{id,paused:e.paused,muted:e.muted,ended:e.ended,time:e.currentTime,ready:e.readyState,src:e.currentSrc||e.getAttribute('src')}:null});
   for(const event of ['play','playing','pause','ended','waiting','canplay','seeking','emptied','loadstart','volumechange'])document.addEventListener(event,e=>{if(ids.includes(e.target?.id))bounded(p.events,{type:event,id:e.target.id,at:performance.now(),media:snapshot()})},true);
   // Observational tap: normal native element remains connected to the audible output.
   document.addEventListener('click',e=>{if(!e.isTrusted||!['join','stream-sound'].includes(e.target?.id)||p.ctx)return;try{p.ctx=new AudioContext();for(const id of ids){const element=document.getElementById(id),node=p.ctx.createMediaElementSource(element),analyser=p.ctx.createAnalyser();analyser.fftSize=4096;node.connect(analyser);analyser.connect(p.ctx.destination);p.analysers[id]=analyser}void p.ctx.resume()}catch{p.analyserError=true}},true);
   setInterval(()=>{if(!p.ctx)return;
    if(performance.now()>=p.nextPolicySample){p.nextPolicySample=performance.now()+1000;try{const h=window.sameEndPilotTest?.sharedLinkState?.(),a=document.getElementById('programme-live-audio');if(h){const last=a?.buffered.length?a.buffered.end(a.buffered.length-1):null;bounded(p.policySamples,{at:performance.now(),hidden:h.hidden,policy:h.policy,directorWaiting:h.directorWaiting,viewer:h.viewer,programme:{intent:h.programme.intent,owner:h.programme.owner,pending:h.programme.pending,blocked:h.programme.blocked,positionExpired:h.programme.live.positionExpired},audio:{paused:a?.paused,time:a?.currentTime,bufferSeconds:last===null?null:Math.max(0,last-a.currentTime)},cards:h.clipRoom.cards.slice(-3).map(c=>({clipId:c.clipId,validNow:c.validNow,memoryComplete:c.memory?.complete??false,diskIndexed:c.disk?.indexed??false,freshAvailabilityClaims:c.freshAvailabilityClaims}))},240)}}catch{p.policyTraceError=true}}
    const list=snapshot();let active=0;for(const x of list)if(x&&!x.paused&&!x.muted&&!x.ended)active++;const tone={};for(const id of ids){const a=p.analysers[id];if(!a)continue;const wave=new Float32Array(a.fftSize),spectrum=new Float32Array(a.frequencyBinCount);a.getFloatTimeDomainData(wave);a.getFloatFrequencyData(spectrum);let sum=0,best=-Infinity,bin=0;for(const x of wave)sum+=x*x;for(let i=1;i<spectrum.length;i++)if(spectrum[i]>best){best=spectrum[i];bin=i}tone[id]={rms:Math.sqrt(sum/wave.length),peakHz:bin*p.ctx.sampleRate/a.fftSize}}bounded(p.samples,{at:performance.now(),active,media:list,tone},1800)},100);
  });
  const page=await ctx.newPage();pages.push(page);
  page.on('pageerror',()=>errors.push('application page error'));
  const allowedGet=new Set(['/','/app.js','/api/config','/api/directory',...Object.keys(PAGE_ASSETS)]);
  await page.route('**/*',route=>{const request=route.request(),u=new URL(request.url());if(allowedRenditionCodeRequest(renditionCode,origin,request.url(),request.method(),request.postData()))return route.continue();if(['http:','https:'].includes(u.protocol)&&u.origin!==origin){errors.push('external HTTP request blocked');return route.abort()}if(request.method()==='GET'&&u.origin===origin&&!allowedGet.has(u.pathname)){errors.push('unexpected HTTP read blocked');return route.abort()}if(u.pathname==='/api/commentary'){errors.push('provider request blocked');return route.abort()}if(request.method()!=='GET'&&!['/api/rooms','/api/socket-ticket','/api/directory'].includes(u.pathname)){errors.push('unexpected HTTP mutation blocked');return route.abort()}if((request.postData()||'').length>16384){errors.push('oversized HTTP body blocked');return route.abort()}return route.continue()});
  await cap(page.goto(base),15000);await wait(page,()=>!document.querySelector('#start-chat')?.disabled,null,15000);return page;
 }
 host=await task(()=>createPage(false));viewer=await task(()=>createPage(true));
 source=await task(()=>contexts[0].newPage());
 // A single generated same-origin response avoids inheriting application CSP.
 // This is loopback HTTP, not an HTTPS or remote-network qualification.
 const fixtureUrl=new URL('/__same_end_audio_now_generated_fixture',base).href;
 const fixtureHtml=`<!doctype html><title>${title}</title><style>body{margin:0;background:#143b2e}canvas{width:100vw;height:100vh}button{position:fixed;left:1rem;top:1rem}</style><canvas width="640" height="360"></canvas><button>Start generated 440 Hz tone</button><script>const ctx=document.querySelector('canvas').getContext('2d');const started=Date.now(),marker=${JSON.stringify(marker)},palette=${JSON.stringify(palette)};let n=0;function draw(){ctx.fillStyle='#143b2e';ctx.fillRect(0,0,640,360);ctx.fillStyle='#ffd658';ctx.fillRect((n++*9)%560,130,80,80);ctx.fillStyle='white';ctx.font='22px sans-serif';ctx.fillText('GENERATED '+started+' / '+Date.now(),20,50);for(let i=0;i<marker.length;i++){const c=palette[marker[i]];ctx.fillStyle='rgb('+c.join(',')+')';ctx.fillRect(20+i*75,65,50,40)}requestAnimationFrame(draw)}draw();document.querySelector('button').onclick=async e=>{e.currentTarget.hidden=true;window.fixtureAudio=new AudioContext();const oscillator=fixtureAudio.createOscillator(),gain=fixtureAudio.createGain();oscillator.frequency.value=440;gain.gain.value=.16;oscillator.connect(gain).connect(fixtureAudio.destination);oscillator.start();await fixtureAudio.resume()};<\/script>`;
 await task(()=>source.route(fixtureUrl,route=>route.fulfill({status:200,contentType:'text/html',headers:{'cache-control':'no-store'},body:fixtureHtml})));
 const fixtureResponse=await task(()=>source.goto(fixtureUrl));assert(fixtureResponse?.status()===200);assert(!(await fixtureResponse.allHeaders())['content-security-policy']);assert.equal(await source.title(),title);assert.equal(await source.evaluate(()=>location.href),fixtureUrl);
 await task(()=>source.click('button'));await wait(source,()=>window.fixtureAudio?.state==='running',null,10000);
 await check('room-and-isolation',async()=>{
  await host.click('#start-chat');await wait(host,()=>!!document.querySelector('#invite-output')?.value,null,15000);invite=await host.locator('#invite-output').inputValue();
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
  assert(proof.validHeads>0&&proof.receivedBinary>0&&proof.hasAudioPC);observations.signedAudio=proof;
 });
 await check('live-decoded-tone',async()=>{
  const soundState=await viewer.locator('#stream-sound').getAttribute('aria-pressed');assert(['true','false'].includes(soundState),'sound control state unavailable');if(soundState==='true'){await viewer.click('#stream-sound');assert.equal(await viewer.locator('#stream-sound').getAttribute('aria-pressed'),'false','explicit mute did not register')}await viewer.click('#stream-sound');assert.equal(await viewer.locator('#stream-sound').getAttribute('aria-pressed'),'true','explicit enable did not register');await wait(viewer,()=>{const a=document.querySelector('#programme-live-audio');return a&&!a.paused&&!a.muted&&a.readyState>=2&&a.currentTime>0},null,25000);
  const start=await viewer.locator('#programme-live-audio').evaluate(e=>e.currentTime);await wait(viewer,t=>document.querySelector('#programme-live-audio').currentTime>t+.5,start,10000);await waitMs(1200);
  const proof=await proveTone(viewer,'programme-live-audio');const overlap=await viewer.evaluate(()=>audioNowProbe.samples.filter(x=>x.active>1).length);assert.equal(overlap,0);observations.liveTone=proof;
 });
 // Standalone late-viewer qualification; the original full audio-now driver
 // remains a separate required gate and is not replaced by this driver.
 await check('late-viewer-newest-then-older',async()=>{
  const evidence=observations.lateViewer={scope:'Fresh late viewer; no scripted Get, Play, rejoin, reset or focus movement before newest playback. Generated local source, not separate network or physical listening.',phase:'host-two-cached-clips',wheel:[],samples:[]};
  await wait(host,()=>{const c=window.sameEndPilotTest?.sharedLinkState?.().clipRoom?.cards??[];return c.filter(x=>x.validNow&&x.memory?.complete).length>=2},null,110000);
  const pair=await host.evaluate(()=>{const c=window.sameEndPilotTest.sharedLinkState().clipRoom.cards.filter(x=>x.validNow&&x.memory?.complete).sort((a,b)=>a.issuedAtMs-b.issuedAtMs);return {older:c.at(-2).clipId,newest:c.at(-1).clipId,newestIssuedAt:c.at(-1).issuedAtMs}});assert(pair.older&&pair.newest&&pair.older!==pair.newest,'two distinct host-cached clips required');
  const late=await createPage(true);assert(await late.locator('#join-video-auto').isChecked(),'fresh default automatic video must be on');
  await late.evaluate(()=>{const wheel=[];let forbidden=0,dropped=0;const onWheel=e=>{if(e.isTrusted){if(wheel.length<20)wheel.push({at:performance.now(),trusted:true});else dropped++}};const onClick=e=>{if(e.isTrusted&&e.target?.closest?.('[data-action="get"],[data-action="play"],#rejoin,#watch-start'))forbidden++};window.addEventListener('wheel',onWheel,{passive:true});document.addEventListener('click',onClick,true);window.__lateIntent={wheel,get dropped(){return dropped},get forbidden(){return forbidden},stop(){window.removeEventListener('wheel',onWheel);document.removeEventListener('click',onClick,true);return {wheel,dropped,forbidden}}}});
  await late.fill('#invite-input',invite);await late.evaluate(()=>{const p=new URLSearchParams(new URL(document.querySelector('#invite-input').value).hash.slice(1));audioNowProbe.expected={room:p.get('room'),source:p.get('source')}});
  evidence.phase='join';const started=Date.now();await late.click('#join');
  await wait(late,()=>/^[1-9][0-9]* chat connections?/.test(document.querySelector('#chat-status')?.textContent||'')&&!document.querySelector('#chat-send')?.disabled,null,30000);
  await wait(late,()=>audioNowProbe.validHeadCount>0&&audioNowProbe.receivedBinary>0,null,45000);
  const sound=await late.locator('#stream-sound').getAttribute('aria-pressed');assert(['true','false'].includes(sound));if(sound==='false')await late.click('#stream-sound');assert.equal(await late.locator('#stream-sound').getAttribute('aria-pressed'),'true');
  await wait(late,()=>{const a=document.querySelector('#programme-live-audio');return a&&!a.paused&&!a.muted&&a.readyState>=2&&a.currentTime>0},null,20000);
  evidence.phase='newest-auto';const newestBudget=90000-(Date.now()-started);assert(newestBudget>0,'90 second newest startup deadline exhausted');
  await wait(late,pair=>{const v=document.querySelector('#clip-player'),r=v?.closest('li[data-entry-type="clip"]'),id=r?.dataset.clipId,c=window.sameEndPilotTest?.sharedLinkState?.().clipRoom?.cards?.find(x=>x.clipId===id);return !!id&&!!c&&c.validNow===true&&c.freshAvailabilityClaims>0&&(id===pair.newest||c.issuedAtMs>pair.newestIssuedAt)&&v.currentSrc?.startsWith('blob:')&&!v.paused&&v.muted&&v.readyState>=2&&v.currentTime>.5&&v.getVideoPlaybackQuality().totalVideoFrames>5},pair,newestBudget);
  const played=await late.evaluate(()=>{const v=document.querySelector('#clip-player'),id=v.closest('li[data-entry-type="clip"]')?.dataset.clipId,c=window.sameEndPilotTest?.sharedLinkState?.().clipRoom?.cards?.find(x=>x.clipId===id);return {id,src:v.currentSrc,issuedAtMs:c?.issuedAtMs,manifest:c?.manifest}});
  const hostCard=await host.evaluate(id=>window.sameEndPilotTest?.sharedLinkState?.().clipRoom?.cards?.find(x=>x.clipId===id)??null,played.id);assert(hostCard?.validNow&&hostCard.memory?.complete&&hostCard.issuedAtMs===played.issuedAtMs&&hostCard.manifest?.sha256===played.manifest?.sha256&&hostCard.manifest?.infoHash===played.manifest?.infoHash&&(played.id===pair.newest||played.issuedAtMs>pair.newestIssuedAt),'played clip was not the captured newest or a newer authenticated available host clip');
  const intentBefore=await late.evaluate(()=>({wheel:window.__lateIntent.wheel.length,dropped:window.__lateIntent.dropped,forbidden:window.__lateIntent.forbidden,auto:document.querySelector('#stream-video-auto')?.checked===true}));assert.deepEqual(intentBefore,{wheel:0,dropped:0,forbidden:0,auto:true},'newest must start automatically before any wheel or manual action');
  evidence.newestPixels=await provePixels(late);evidence.newestVideoLive=await proveMutedVideoWithLive(late);assert(await late.evaluate(x=>{const v=document.querySelector('#clip-player');return v?.currentSrc===x.src&&v.closest('li[data-entry-type="clip"]')?.dataset.clipId===x.id},played),'newest source changed during decoded proof');evidence.newestSelection=played.id===pair.newest?'captured-newest':'newer-authenticated';evidence.newestAtMs=Date.now()-started;
  // This diagnostic deliberately does not guess nested-scroll geometry.
  const geometry=()=>late.evaluate(id=>{const timeline=document.querySelector('#room-timeline'),row=[...(timeline?.querySelectorAll('li[data-entry-type="clip"]')??[])].find(x=>x.dataset.clipId===id),figure=row?.querySelector('figure[data-video-placeholder]');if(!timeline||!figure)return {available:false};for(let e=figure;e&&e!==document.body&&e!==document.documentElement;e=e.parentElement){const s=getComputedStyle(e);if(['auto','scroll','overlay'].includes(s.overflowY)&&e.scrollHeight>e.clientHeight+1)return {available:false,nested:true}}const r=figure.getBoundingClientRect(),score=document.querySelector('#scoreboard'),sr=score?.getBoundingClientRect(),top=score&&getComputedStyle(score).position==='sticky'&&sr.height>0&&Math.abs(sr.top)<=1?Math.max(0,sr.bottom):0,bottom=innerHeight,latest=document.querySelector('#timeline-latest'),lr=latest?.getBoundingClientRect(),ls=latest?getComputedStyle(latest):null,visible=Math.max(0,Math.min(r.bottom,bottom)-Math.max(r.top,top))*Math.max(0,Math.min(r.right,innerWidth)-Math.max(r.left,0)),overlap=latest?.dataset.floating==='true'&&ls.position==='fixed'&&ls.display!=='none'&&ls.visibility!=='hidden'&&ls.opacity!=='0'?Math.max(0,Math.min(r.bottom,lr.bottom,bottom)-Math.max(r.top,lr.top,top))*Math.max(0,Math.min(r.right,lr.right,innerWidth)-Math.max(r.left,lr.left,0)):0,den=Math.min(r.height,bottom-top)*Math.min(r.width,innerWidth);return {available:den>0,at:performance.now(),top:r.top,bottom:r.bottom,viewTop:top,viewBottom:bottom,fraction:den>0?Math.max(0,Math.min(1,(visible-overlap)/den)):0}},pair.older);
  evidence.phase='older-trusted-wheel';await late.bringToFront();await late.mouse.move(195,650);let stable=false,wheelSteps=0;evidence.focus=[];
  for(let i=0;i<20;i++){const before=await geometry();assert(before.available&&Number.isFinite(before.top)&&Number.isFinite(before.bottom),'older readable geometry unavailable');let delta=(before.top+before.bottom-before.viewTop-before.viewBottom)/2;if(Math.abs(delta)<1)delta=1;await late.mouse.wheel(0,Math.max(-550,Math.min(550,delta)));wheelSteps++;await waitMs(175);const first=await geometry();await waitMs(175);const second=await geometry();await waitMs(175);const third=await geometry();evidence.focus.push({first,second,third});if([first,second,third].every(g=>g.available&&g.fraction>=.55)&&third.at-first.at>=300){stable=true;break}}
  assert(stable,'older figure was not readably focused for 300ms within 20 wheel steps');const intent=await late.evaluate(()=>({wheel:window.__lateIntent.wheel,dropped:window.__lateIntent.dropped,forbidden:window.__lateIntent.forbidden}));assert(intent.wheel.length===wheelSteps&&wheelSteps>=1&&wheelSteps<=20&&intent.dropped===0,'trusted wheel history incomplete');assert(intent.wheel.every(x=>x.trusted)&&intent.forbidden===0,'unexpected manual media action');
  evidence.phase='older-auto';await wait(late,id=>{const v=document.querySelector('#clip-player'),r=v?.closest('li[data-entry-type="clip"]');return r?.dataset.clipId===id&&v.currentSrc?.startsWith('blob:')&&!v.paused&&v.muted&&v.readyState>=2&&v.currentTime>.5&&v.getVideoPlaybackQuality().totalVideoFrames>5},pair.older,90000);
  evidence.olderPixels=await provePixels(late);evidence.olderVideoLive=await proveMutedVideoWithLive(late);evidence.intent=await late.evaluate(()=>window.__lateIntent.stop());assert.equal(evidence.intent.forbidden,0);assert.equal(evidence.intent.wheel.length,wheelSteps);assert.equal(evidence.intent.dropped,0);evidence.phase='passed';await late.context().close();await Promise.all([ready(host),ready(viewer)]);
 });

}catch(error){if(ticker){clearInterval(ticker);ticker=undefined}failure={stage:resourceStop?.stage??stage,reason:String(error?.message||'failure').split(/[\r\n]/,1)[0].replace(/(?:https?|wss?):\/\/\S+/gi,'[URL]').replace(/[A-Za-z0-9_-]{32,}/g,'[redacted]').slice(0,180)};for(const [name,page] of [['host',host],['viewer',viewer]])if(page&&!page.isClosed())try{observations[`${name}AtFailure`]=await cleanupCap(trace(page),3000)}catch{observations[`${name}AtFailure`]={unavailable:true}}}
finally{
 if(ticker){clearInterval(ticker);ticker=undefined}
 try{await cleanupCap(Promise.all([sampleInFlight,nativeSampleInFlight]),10000);cleanup.samplingSettled=true}catch{errors.push('in-flight memory sample did not settle')}
 for(const page of pages)if(!page.isClosed())try{const p=await cleanupCap(page.evaluate(()=>({binary:audioNowProbe.coordinatorBinary,mediaFrames:audioNowProbe.coordinatorMediaFrames})),2000);if(p.binary||p.mediaFrames)errors.push('programme media or card metadata reached coordinator')}catch{}
 for(const page of pages)if(!page.isClosed())try{await cleanupCap(page.locator('#leave').click({timeout:2000}),3000)}catch{}
 let fenceClean=await cleanupCap(fence.shutdown(10000),11000).catch(()=>false);
 try{await cleanupCap(waitStages(),8000);cleanup.stageSettled=true}catch{errors.push('in-flight stage did not settle')}
 fenceClean=(await cleanupCap(fence.shutdown(10000),11000).catch(()=>false))&&fenceClean;cleanup.contexts=fenceClean&&cleanup.stageSettled;if(!cleanup.contexts)errors.push('context cleanup unverified');
 if(owned)try{audit=await cleanupCap(owned.close(),55000);cleanup.browser=!!audit?.passed;if(!audit?.passed)errors.push('owned browser cleanup unverified')}catch{errors.push('owned browser cleanup failed')}
 else if(lateBrowserCleanup)try{cleanup.browser=await cleanupCap(lateBrowserCleanup,55000);if(!cleanup.browser)errors.push('late browser cleanup unverified')}catch{errors.push('late browser cleanup unverified')}
 if(sampler)try{await cleanupCap(sampler.close(),12000);cleanup.sampler=true;resources.provenance=sampler.provenance()}catch{errors.push('memory sampler cleanup failed')}finally{resources.provenance=sampler.provenance()}
 else if(lateSamplerCleanup)try{cleanup.sampler=await cleanupCap(lateSamplerCleanup,30000);if(!cleanup.sampler)errors.push('late sampler cleanup unverified')}catch{errors.push('late sampler cleanup unverified')}
 if(control)try{await cleanupCap(control.close());cleanup.server=cleanup.stageSettled;if(!cleanup.server){void waitStages().then(()=>control.close()).catch(()=>{});errors.push('server cleanup unverified after unsettled work')}}catch{void waitStages().then(()=>control.close()).catch(()=>{});errors.push('local server cleanup failed')}
 const required=['room-and-isolation','real-capture-and-signed-head','live-decoded-tone','late-viewer-newest-then-older'];
 const report={passed:!failure&&!resourceStop&&!errors.length&&required.every(k=>checks[k])&&!!audit?.passed&&Object.values(cleanup).every(Boolean),scope:'Separate late-viewer gate; original ten-check audio-now gate remains independently required. Generated current-run moving pixels and 440 Hz oscillator; real browser tab capture, local private room, strict user activation, native media and RTC. Local ASR and AI options explicitly disabled before capture. Same-origin local loopback fixture uses HTTP, not HTTPS. New and earlier videos are muted while sampled live sound continues. One Mac, no physical listening or separate-network acceptance. Overlap checks observe native events and 100 ms samples, not every instant.',checks,resources,cleanup,notRun:required.filter(k=>!checks[k]&&k!==failure?.stage),stages,observations,failure,errors,cleanupVerified:Object.values(cleanup).every(Boolean)&&!!audit?.passed,physicalListening:false,separateNetworks:false};
 if(reportPath?.startsWith('/'))try{await writeFile(reportPath,JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'})}catch{console.error('Private report could not be written');process.exitCode=1}
 console.log(JSON.stringify({passed:report.passed,checks,failure,errors,cleanupVerified:report.cleanupVerified}));if(!report.passed)process.exitCode=1;
}

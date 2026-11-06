// Full-app acceptance for the default private stream, using only generated fixtures.
// Root runs this against a frozen, already-built checkout; this script launches one owned browser.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
import {readFile,writeFile,readdir} from 'node:fs/promises';
import {createControlServer} from '../server.mjs';
import {ASR_HTTP_ASSETS} from '../asr-assets.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';
import {checkAiCaption} from './caption-presentation-assertions.mjs';
import {inspectFixtureWave} from './fixture-wave.mjs';
import {validateCommentaryInput} from '../commentary-contract.mjs';
import {validateClipCaptionInput} from '../clip-caption-contract.mjs';

const executablePath=process.env.PILOT_BROWSER,version=process.env.PILOT_VERSION,reportPath=process.env.PILOT_REPORT,shaped=process.env.PILOT_SHAPED==='1',directorMode=process.env.PILOT_DIRECTOR==='1',requireGesture=process.env.PILOT_REQUIRE_GESTURE==='1',captionQa=process.env.PILOT_CAPTION_QA==='1';
const captionRetryQa=process.env.PILOT_CAPTION_RETRY_QA==='1';
const speechReviewQa=process.env.PILOT_SPEECH_REVIEW_QA==='1';
assert(!speechReviewQa||!process.env.PILOT_PUBLIC,'speech review QA is local only');
assert(!speechReviewQa||(!shaped&&directorMode&&requireGesture&&captionQa&&!captionRetryQa),'speech review QA requires strict director and caption mode without retry fault');
assert(!captionRetryQa||!process.env.PILOT_PUBLIC,'caption retry QA is local only');
assert(!captionRetryQa||(!shaped&&directorMode&&requireGesture),'caption retry QA requires strict director mode');
const autoplayPolicy=requireGesture?'document-user-activation-required':'no-user-gesture-required';
assert(!(directorMode&&shaped),'director observation uses the normal generated source path');
assert(executablePath?.startsWith('/')&&version&&reportPath?.startsWith('/'),'PILOT_BROWSER, exact PILOT_VERSION and absolute PILOT_REPORT are required');
const hash=b=>createHash('sha256').update(b).digest('hex');
const walk=async dir=>(await readdir(dir,{recursive:true,withFileTypes:true})).filter(x=>x.isFile()).map(x=>(x.parentPath||x.path)+'/'+x.name);
const files=[...new Set([...await walk('src'),...await walk('dist'),...await walk('infra'),...(await readdir('.')).filter(n=>n.endsWith('.mjs')),'index.html','checks/automatic-stream-browser.mjs','checks/caption-presentation-assertions.mjs','checks/director-dwell-boundary.mjs','checks/director-dwell-boundary.test.mjs','checks/owned-browser.mjs','checks/owned-browser-safety.mjs','checks/owned-process-native.c','checks/owned-process-native-state.mjs','checks/fixture-wave.mjs','checks/fixtures/fictional-football-72s.wav',executablePath,process.execPath])];
const hashes=async()=>Object.fromEntries(await Promise.all(files.map(async f=>[f,hash(await readFile(f))])));
let before;const checks={}, observations={}, errors=[], contexts=[], pages=[], requests=[],retryResponses=[],retryResponseTasks=[],retryCompletions=[];
let owner,server,audit,failure,stage='preflight',source,providerCalls=0,sampleTimer,sampling=false,reviewGuard;
const provider={initialized:false,attempts:0,results:0,errors:0,requestPurposes:{commentary:0,'clip-caption':0},requestRejected:0};
const providerSnapshot=()=>provider.initialized?{...provider,requestPurposes:{...provider.requestPurposes}}:{initialized:false,attempts:null,results:null,errors:null,requestPurposes:null,requestRejected:null};
const runLimit=shaped?230000:235000,deadline=Date.now()+runLimit;
const remaining=()=>Math.max(1,deadline-Date.now());
const enter=s=>{stage=s;console.log(JSON.stringify({stage:s,elapsedMs:runLimit-remaining()}))};
async function bounded(p,ms=remaining()){let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('deadline')),Math.min(ms,remaining()))})])}finally{clearTimeout(timer)}}
// Diagnostics and cleanup have their own budget, including after the run deadline.
async function independent(p,ms=3000){let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('diagnostic deadline')),ms)})])}finally{clearTimeout(timer)}}
async function samplePage(p){return independent(p.evaluate(()=>{
 const p=autoProbe,media=id=>{const e=document.querySelector(id);return {ready:e?.readyState??0,paused:e?.paused??true,ended:e?.ended??false,time:Math.round((e?.currentTime||0)*10)/10,hasSource:!!e?.getAttribute('src')}};
 const statuses=['#moments-status','#transcript-status','#commentary-status','#watch-status','#audio-status','#clip-picture-status'].map(id=>{const s=document.querySelector(id)?.textContent||'';return {id,waiting:/wait|prepar|loading/i.test(s),playing:/playing/i.test(s),probeTimeout:/probe timed out/i.test(s),failed:/unavailable|could not|failed|error|stopped/i.test(s)}});
 const timeline=document.querySelector('#room-timeline'),types=['clip','image','audio','transcript','commentary'],domCounts=timeline?Object.fromEntries(types.map(type=>[type,timeline.querySelectorAll(`li[data-entry-type="${type}"]`).length])):null;
 const imgs=timeline?[...timeline.querySelectorAll('li[data-entry-type="image"] img')]:null,images=imgs?{count:imgs.length,items:imgs.slice(0,8).map(e=>({naturalWidth:e.naturalWidth,complete:e.complete,hasSource:!!e.getAttribute('src')})),overflow:Math.max(0,imgs.length-8)}:null;
 const asrText=document.querySelector('#transcript-status')?.textContent||'';
 const asrState=!asrText?'unavailable':/fell behind/i.test(asrText)?'behind':/could not start|stopped after an error/i.test(asrText)?'error':/some speech could not be timed/i.test(asrText)?'incomplete':/some word times were trimmed/i.test(asrText)?'timing-adjusted':/transcribing shared audio locally/i.test(asrText)?'listening':/stopped/i.test(asrText)?'stopped':/prepar|loading|waiting/i.test(asrText)?'waiting-or-preparing':'other';
 const cards=p.received.filter(x=>x.type==='clip-card'||x.type==='clip-audio-asset-card'||x.type==='clip-still-card').slice(-20).map(x=>({type:x.type,bytes:x.type==='clip-card'?x.totalBytes:x.type==='clip-audio-asset-card'?x.audioDescriptor?.lengthBytes:x.imageDescriptor?.lengthBytes,manifestBytes:x.type==='clip-card'?x.manifest?.lengthBytes:undefined,durationMs:x.durationMs}));
 const currentBoundCandidate=timeline?[...timeline.querySelectorAll('li[data-entry-type="image"]')].some(row=>{const img=row.querySelector('img.clip-picture'),card=p.imageEvidence?.incoming.find(c=>['clip-still-card','clip-still-v2-card'].includes(c.type)&&c.clipId===row.dataset.parentClipId&&c.version===row.dataset.stillVersion);return !!img?.complete&&img.naturalWidth>0&&!!img.getAttribute('src')&&!!card&&p.imageEvidence.incoming.some(parent=>parent.type==='clip-card'&&parent.clipId===card.clipId&&parent.manifest?.sha256===card.manifestSha256)&&p.imageEvidence.requests.some(r=>r.hash===card.imageDescriptor?.infoHash)}):null;
 return {imageProofCounters:p.imageProof??null,currentBoundCandidate,atMs:Math.round(performance.now()),video:media('#clip-player'),audio:media('#clip-audio-player'),statuses,cards,timelinePresent:!!timeline,domCounts,images,asrState,messageCounts:p.messageCounts??null,peerStates:p.pcs.map(pc=>pc.connectionState)};
 }),3000)}
async function sampleAll(){if(sampling||observations.samples?.length>=60)return;sampling=true;try{const data=await Promise.all(pages.map(p=>samplePage(p).catch(()=>({unavailable:true}))));(observations.samples??=[]).push({stage,peers:data,provider:providerSnapshot()})}finally{sampling=false}}
const expected=['defaults','noEarlyModel','capture','model','peerCards','videoPixels','aiEvidence','privacy','stopped',...(shaped?['audioWaveform','autoAudioFallback','automaticVideoAfterRateChange','singlePlaybackOwner','samePeer','shaperCleanup']:[ 'initialVisible','laterVisible','videoAudio','longerBaseline']),...(directorMode?['directorDwell','directorReadyOverlap','directorReaderIntent','directorMute']:[]),...(captionQa?['captionAi']:[]),...(captionRetryQa?['captionRetry']:[]),...(speechReviewQa?['speechReview']:[])];
try{
 before=await hashes();
 const inspector=await build({stdin:{contents:"import {validateClipCard} from './src/clip-contract';import {validateClipStillCard,stillId} from './src/clip-still-contract';import {verifyObjectBytes} from './src/object-integrity';import {validateClipCaptionEntry} from './src/clip-caption-room';import {validateTranscript} from './src/transcript-room';import {deriveDirectorDwell,directorDwellPasses} from './checks/director-dwell-boundary.mjs';globalThis.autoImageValidators={validateClipCard,validateClipStillCard,stillId,verifyObjectBytes,validateClipCaptionEntry,validateTranscript,deriveDirectorDwell,directorDwellPasses}",resolveDir:process.cwd(),sourcefile:'automatic-image-verifier.ts',loader:'ts'},bundle:true,platform:'browser',format:'iife',write:false});
 const inspectorSource=inspector.outputFiles[0].text;
 for(const [path,asset] of Object.entries(ASR_HTTP_ASSETS)){
  const data=await readFile('dist'+path);
  if(asset.bytes!==undefined)assert.equal(data.length,asset.bytes,`ASR asset length ${path}`);
  if(asset.sha256)assert.equal(hash(data),asset.sha256,`ASR asset hash ${path}`);
 }
 const wave=await readFile('checks/fixtures/fictional-football-72s.wav');observations.fixtureAudio=inspectFixtureWave(wave);
 const control=createControlServer({testMode:true,maxPeers:8,iceServers:[],commentaryGenerate:async({transcripts,purpose})=>{
  providerCalls++;provider.attempts++;try{const t=transcripts[0];assert(t?.id&&t.text);if(captionRetryQa&&purpose==='clip-caption'&&!provider.retryFaultInjected){provider.retryFaultInjected=true;throw Error('local generated caption fault')}provider.results++;
  return {text:'The sampled speech describes the fictional match.',model:'deepseek-flash',evidence:[{id:t.id,revision:t.revision,quote:t.text.slice(0,Math.min(100,t.text.length))}]};}catch(error){provider.errors++;throw error}
 }});server=control;
 await bounded(new Promise((resolve,reject)=>{control.server.once('error',reject);control.server.listen(0,'127.0.0.1',resolve)}));provider.initialized=true;
 const base=`http://127.0.0.1:${control.server.address().port}/`;
 const config=await (await bounded(fetch(base+'api/config'))).json(), aiUrl=new URL(config.commentary.url,base).href;
 assert.equal(new URL(aiUrl).origin,new URL(base).origin);assert(config.commentary.available);
 const title='Same End Generated Automatic Stream';
 owner=await launchOwnedBrowser({executablePath,version,label:'automatic-stream',autoplayPolicy,args:[`--auto-select-tab-capture-source-by-title=${title}`,'--disable-background-timer-throttling','--disable-renderer-backgrounding']});
 async function page(host){
  const context=await owner.browser.newContext({viewport:{width:1280,height:720}});contexts.push(context);
  if(speechReviewQa&&host)await context.addInitScript(()=>{
   // Replace one normalized result only after the real worker has completed inference,
   // and only before any clip exists, to target the first live window rather than clip ASR.
   const words=['the very same goal.','The score remains equid or one.','Katarno, no new goal has beat the score.','The score remains equid or one.','Katarno, no new goal has beat the score.','The score remains equid or one.','Katarno, no new goal has beat the score.','Katarno, no new goal has beat the score.','Katarno, no new goal has beat the score.','Katarno, no new goal has beat the score.'];
   const state=window.__speechReviewReplacement={injected:0,realResults:0,beforeAnyClip:false,expected:words.join(' ')};
   const Native=window.Worker,descriptor=Object.getOwnPropertyDescriptor(Native.prototype,'onmessage');
   window.Worker=new Proxy(Native,{construct(target,args,newTarget){const worker=Reflect.construct(target,args,newTarget);if(!String(args[0]).includes('transcription-worker-v1.js')||!descriptor?.set)return worker;const sizes=new Map(),post=worker.postMessage.bind(worker);worker.postMessage=(data,...rest)=>{if(data?.type==='chunk'&&data.pcm instanceof ArrayBuffer){sizes.set(data.id,data.pcm.byteLength);if(sizes.size>64)sizes.delete(sizes.keys().next().value)}return post(data,...rest)};Object.defineProperty(worker,'onmessage',{configurable:true,get(){return descriptor.get.call(worker)},set(callback){descriptor.set.call(worker,typeof callback!=='function'?callback:function(event){const value=event.data;if(value?.type==='result'){state.realResults++;const size=sizes.get(value.id);sizes.delete(value.id);if(!state.injected&&size===640000&&!document.querySelector('li[data-entry-type=clip]')){state.injected++;state.beforeAnyClip=true;const segments=words.map((text,i)=>({text,startMs:i*1000,endMs:(i+1)*1000}));return callback.call(this,new MessageEvent('message',{data:{...value,segments,omittedSegments:0,adjustedSegments:0}}))}}return callback.call(this,event)})}});return worker}});
  });
  if(shaped&&host)await context.addInitScript(()=>{
   // Test-only shaper: a single FIFO for all host WebRTC data channels. It
   // shapes application sends only, not HTTP, browser capacity or ISP traffic.
   const proto=RTCDataChannel.prototype,original=proto.send,queue=[];
   const limit=8*1024*1024, burst=64*1024;let rate=4096,tokens=0,last=performance.now(),timer,queued=0,closed=false;
   const stats={enqueuedBytes:0,sentBytes:0,sentBinaryBytes:0,droppedBytes:0,peakQueuedBytes:0,rateChanges:0};
   function refill(){const at=performance.now();tokens=Math.min(burst,tokens+Math.max(0,at-last)*rate/1000);last=at}
   function pump(){
    if(closed)return;refill();
    while(queue.length&&tokens>=queue[0].bytes){const item=queue.shift();queued-=item.bytes;tokens-=item.bytes;
     try{if(item.channel.readyState!=='open')throw Error('closed');Reflect.apply(original,item.channel,[item.data]);stats.sentBytes+=item.bytes;if(typeof item.data!=='string')stats.sentBinaryBytes+=item.bytes}catch{stats.droppedBytes+=item.bytes}}
    if(queue.length){const need=Math.max(0,queue[0].bytes-tokens);timer=setTimeout(pump,Math.max(1,Math.min(250,Math.ceil(need/rate*1000))))}
    else timer=undefined;
   }
   proto.send=function(data){
    if(closed||this.readyState!=='open')throw new DOMException('Data channel is not open','InvalidStateError');
    let copy,bytes;if(typeof data==='string'){copy=data;bytes=new TextEncoder().encode(data).byteLength}
    else if(data instanceof ArrayBuffer){copy=data.slice(0);bytes=copy.byteLength}
    else if(ArrayBuffer.isView(data)){copy=new Uint8Array(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength));bytes=copy.byteLength}
    else throw Error('unsupported shaped frame');
    if(bytes>burst||queued+bytes>limit||queue.length>=8192){stats.droppedBytes+=bytes;throw new DOMException('shaper queue full','OperationError')}
    queue.push({channel:this,data:copy,bytes});queued+=bytes;stats.enqueuedBytes+=bytes;stats.peakQueuedBytes=Math.max(stats.peakQueuedBytes,queued);if(!timer)pump();
   };
   window.__channelShaper={snapshot:()=>({...stats,queuedBytes:queued,rate,closed}),setRate:value=>{if(value!==2*1024*1024)throw Error('invalid rate');refill();rate=value;stats.rateChanges++;if(timer){clearTimeout(timer);timer=undefined}pump()},
    restore:()=>{closed=true;if(timer)clearTimeout(timer);stats.droppedBytes+=queued;queue.length=0;queued=0;proto.send=original;return {...stats,queuedBytes:queued,rate,closed,restored:proto.send===original}}};
  });
  await context.addInitScript({content:inspectorSource});
  await context.addInitScript(({retryQa,reviewQa})=>{
   const probe=window.autoProbe={captures:[],received:[],reviewSent:[],reviewReceived:[],ai:[],audio:null,context:null,microphone:0,pcs:[],overlap:false,audioEnds:0,statuses:[],verifiedProgress:[],messageCounts:{incoming:{},outgoingAccepted:{}},imageEvidence:{incoming:[],outgoing:[],requests:[],blobs:new Map()}};
   const display=navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
   navigator.mediaDevices.getDisplayMedia=async options=>{const stream=await display(options);probe.captures.push(stream);return stream};
   navigator.mediaDevices.getUserMedia=async()=>{probe.microphone++;throw Error('microphone disabled in generated fixture')};
   const objectURL=URL.createObjectURL.bind(URL),revokeURL=URL.revokeObjectURL.bind(URL);
   URL.createObjectURL=value=>{const url=objectURL(value);if(value instanceof Blob&&value.type==='image/jpeg'&&value.size<=49152){const blobs=probe.imageEvidence.blobs;blobs.set(url,value);while(blobs.size>16)blobs.delete(blobs.keys().next().value)}return url};
   URL.revokeObjectURL=url=>{probe.imageEvidence.blobs.delete(url);return revokeURL(url)};
   const PC=RTCPeerConnection;
   // Fixed keys and saturating counters avoid retaining message contents or IDs.
   const names=new Set(['automatic-transcript','ai-commentary','clip-card','clip-still-card','clip-still-v2-card','clip-audio-asset-card','clip-still-have','clip-still-v2-have','clip-audio-asset-have','ai-clip-caption']);
   const count=(direction,data)=>{if(typeof data!=='string')return;try{const message=JSON.parse(data),type=message?.type,key=names.has(type)?type:'other';const counts=probe.messageCounts[direction];counts[key]=Math.min(1000000,(counts[key]||0)+1);
    if(reviewQa&&type==='automatic-transcript'){const messages=direction==='incoming'?probe.reviewReceived:probe.reviewSent;if(messages.length<128)messages.push(message)}
    const history=direction==='incoming'?probe.imageEvidence.incoming:probe.imageEvidence.outgoing;
    if(['clip-card','clip-still-card','clip-still-v2-card'].includes(type)&&typeof message.signature==='string'&&!history.some(x=>x.signature===message.signature)){history.push(message);if(history.length>64)history.shift()}
    if(direction==='outgoingAccepted'&&['META_REQ','OPEN'].includes(message.op)&&typeof message.hash==='string'&&/^[a-f0-9]{40}$/.test(message.hash)){const requests=probe.imageEvidence.requests;requests.push({op:message.op,hash:message.hash});if(requests.length>256)requests.shift()}
   }catch{}};
   const attach=channel=>{const original=channel.send;channel.send=function(data){const result=Reflect.apply(original,this,[data]);count('outgoingAccepted',data);return result};channel.addEventListener('message',e=>{count('incoming',e.data);if(typeof e.data==='string')try{const m=JSON.parse(e.data);if(m.type?.startsWith('clip-')||m.type==='ai-commentary')probe.received.push(m);else if(retryQa&&m.type==='ai-clip-caption'&&probe.received.filter(x=>x.type==='ai-clip-caption').length<256)probe.received.push(m)}catch{}})};
   window.RTCPeerConnection=new Proxy(PC,{construct(target,args,newTarget){const pc=Reflect.construct(target,args,newTarget),create=pc.createDataChannel.bind(pc);probe.pcs.push(pc);pc.createDataChannel=(...args)=>{const c=create(...args);attach(c);return c};pc.addEventListener('datachannel',e=>attach(e.channel));return pc}});
   document.addEventListener('click',e=>{if(e.target?.id!=='stream-sound'||probe.audio)return;try{const ctx=new AudioContext(),analyser=ctx.createAnalyser();for(const id of ['clip-player','clip-audio-player'])ctx.createMediaElementSource(document.getElementById(id)).connect(analyser);analyser.connect(ctx.destination);probe.context=ctx;probe.audio=analyser;void ctx.resume()}catch{}},true);
   document.addEventListener('DOMContentLoaded',()=>{const status=document.querySelector('#watch-status');new MutationObserver(()=>{if(probe.statuses.length<128)probe.statuses.push({at:performance.now(),text:status.textContent})}).observe(status,{childList:true,subtree:true,characterData:true});const transfer=document.querySelector('#watch-transfer');new MutationObserver(()=>{const m=/Piece hashes checked; whole clip verification pending:\s*([0-9.]+) of ([0-9.]+) MiB/.exec(transfer.textContent||'');if(m&&probe.verifiedProgress.length<128)probe.verifiedProgress.push({atMs:Math.round(performance.now()),verifiedMiB:Number(m[1]),totalMiB:Number(m[2])})}).observe(transfer,{childList:true,subtree:true,characterData:true});const v=document.querySelector('#clip-player'),a=document.querySelector('#clip-audio-player');const check=()=>{if(!v.paused&&!v.ended&&!a.paused&&!a.ended)probe.overlap=true};for(const el of [v,a])for(const event of ['play','playing','pause','ended'])el.addEventListener(event,check);a.addEventListener('ended',()=>probe.audioEnds++);setInterval(check,100)});
  },{retryQa:captionRetryQa,reviewQa:speechReviewQa});
  if(directorMode&&!host)await context.addInitScript(()=>{
   const trace=window.directorTrace={events:[],ends:[],plays:[],mediaEvents:[],playingObservations:[],local:[],inputs:[],active:null,firstId:null,firstSource:null,laterId:null,laterSource:null};const native=Element.prototype.scrollIntoView;
   const eligible=new Set(['image','transcript','commentary','match','text']);const geometry=e=>{const r=e.getBoundingClientRect();return {top:r.top,bottom:r.bottom,width:r.width,height:r.height,viewport:innerHeight}};
   Element.prototype.scrollIntoView=function(...args){const result=Reflect.apply(native,this,args);if(this.matches?.('li[data-entry-type]')&&eligible.has(this.dataset.entryType)){const at=performance.now();if(trace.active)trace.active.end=at;const row=this,kind=row.dataset.entryType,body=kind==='transcript'?[...row.querySelectorAll('[data-transcript-id] > p')].map(p=>p.textContent||'').join(' '):(kind==='text'?row.querySelector('.card-body span'):row.querySelector('.card-body'))?.textContent||'',heading=kind==='match'?row.querySelector(':scope > strong')?.textContent||'':'',content=(heading+' '+body).trim(),words=content?content.split(/\s+/).length:0,img=row.querySelector('img.clip-picture');const entry={kind,at,end:null,words,decoded:kind!=='image'||!!img?.complete&&img.naturalWidth>0,row,visible:[],playingSamples:0};trace.events.push(entry);if(trace.events.length>30)trace.events.shift();trace.active=entry}return result};
   for(const type of ['wheel','focusin','click'])document.addEventListener(type,e=>{if(type==='wheel'||type==='focusin'&&e.target?.id==='chat-text'||type==='click'&&e.target?.id==='stream-sound')trace.inputs.push({type,trusted:e.isTrusted})},true);
   for(const type of ['play','playing','pause'])document.addEventListener(type,e=>{if(e.target?.id!=='clip-player')return;const v=e.target;trace.mediaEvents.push({type,at:performance.now(),trusted:e.isTrusted,source:v.currentSrc||null,time:v.currentTime,paused:v.paused,ended:v.ended,readyState:v.readyState,frames:v.getVideoPlaybackQuality().totalVideoFrames});if(trace.mediaEvents.length>100)trace.mediaEvents.shift()},true);
   for(const type of ['ended','playing'])document.addEventListener(type,e=>{if(e.target?.id!=='clip-player')return;const v=e.target,at=performance.now(),id=v.closest('li[data-entry-type=clip]')?.dataset.clipId||null;const item={at,id,source:v.currentSrc||null,phase:e.eventPhase,trusted:e.isTrusted,time:Number.isFinite(v.currentTime)?v.currentTime:null,duration:Number.isFinite(v.duration)?v.duration:null};if(type==='ended'){trace.ends.push(item);if(trace.ends.length>12)trace.ends.shift()}else{trace.plays.push(item);if(trace.plays.length>20)trace.plays.shift();if(trace.active){trace.active.end=at;trace.active=null}}},true);
   setInterval(()=>{const at=performance.now(),v=document.querySelector('#clip-player');if(trace.active){const r=geometry(trace.active.row),visible=trace.active.row.isConnected&&r.width>0&&r.height>0&&r.top>=-1&&r.bottom<=r.viewport+1;trace.active.visible.push({at,visible});if(trace.active.visible.length>180)trace.active.visible.shift();if(v&&!v.paused&&!v.ended){trace.active.playingSamples++;trace.playingObservations.push({at,kind:trace.active.kind,source:v.currentSrc||null,time:v.currentTime,paused:v.paused,ended:v.ended,readyState:v.readyState,frames:v.getVideoPlaybackQuality().totalVideoFrames});if(trace.playingObservations.length>180)trace.playingObservations.shift()}}for(const row of document.querySelectorAll('li[data-entry-type=clip][data-local=true]'))if(row.dataset.clipId&&row.dataset.clipId!==trace.firstId&&!trace.local.some(x=>x.id===row.dataset.clipId)){trace.local.push({at,id:row.dataset.clipId});if(trace.local.length>16)trace.local.shift()}},200);
  });
  if(captionRetryQa&&!host)await context.addInitScript(()=>{window.__retryPlayback=[];addEventListener('DOMContentLoaded',()=>setInterval(()=>{const v=document.querySelector('#clip-player');if(v&&!v.paused&&!v.ended&&v.currentSrc){const a=window.__retryPlayback;a.push({at:Date.now(),src:v.currentSrc,time:v.currentTime,frames:v.getVideoPlaybackQuality().totalVideoFrames});if(a.length>1300)a.shift()}},200))});
  const p=await context.newPage();pages.push(p);p.on('pageerror',e=>errors.push('pageerror:'+e.name));
  if(captionRetryQa&&host)p.on('response',response=>{if(response.url()!==aiUrl||response.request().method()!=='POST')return;if(retryResponseTasks.length>=256){errors.push('caption-response-observation-limit');return}const task=(async()=>{try{const body=JSON.parse(response.request().postData()||''),purpose=body.purpose||'commentary';const completionError=await response.finished();if(completionError)throw completionError;const completedAt=Date.now();retryCompletions.push({purpose,status:response.status(),at:completedAt});if(purpose!=='clip-caption')return;const value=await response.json();retryResponses.push({requestId:body.requestId,status:response.status(),contentType:response.headers()['content-type']||'',body:value,at:completedAt})}catch{errors.push('caption-response-inspection')}})();retryResponseTasks.push(task)});
  const allowedGet=new Set(['/','/app.js','/api/config',...Object.keys(ASR_HTTP_ASSETS)]), allowedPost=new Set(['/api/rooms','/api/socket-ticket','/api/commentary']);
  p.on('request',r=>{
   const u=new URL(r.url());if(u.pathname.startsWith('/asr/'))observations.modelRequests[host?'host':'viewer']++;
   if(['http:','https:'].includes(u.protocol)){
    const method=r.method();if(u.origin!==new URL(base).origin||u.search||u.hash||!(method==='GET'&&allowedGet.has(u.pathname)||method==='POST'&&allowedPost.has(u.pathname)||method==='OPTIONS'&&u.href===aiUrl))errors.push('unexpected-http');
   }
   if((r.postData()||'').includes('auto-private-marker'))errors.push('private-marker-in-http');
  });
  p.on('websocket',socket=>{
   const url=new URL(socket.url());if(url.host!==new URL(base).host||url.pathname!=='/signal'||url.search)errors.push('unexpected-websocket');
   for(const direction of ['framesent','framereceived'])socket.on(direction,frame=>{
    const value=frame.payload;if(typeof value!=='string'){errors.push('binary-websocket-frame');return}
    if(/auto-private-marker|GENERATED FOOTBALL|data:(?:audio|video|image)\//i.test(value)){errors.push('private-content-on-websocket');return}
    try{const message=JSON.parse(value);const forbidden=new Set(['pcm','samples','mediaBytes','audioBytes','videoBytes','imageBytes','blob','chat','text']);
     const visit=x=>{if(!x||typeof x!=='object')return;for(const [key,v] of Object.entries(x)){if(forbidden.has(key))errors.push('content-field-on-websocket');visit(v)}};visit(message);
    }catch{errors.push('invalid-websocket-frame')}
   });
  });
  await p.route(u=>u.href===aiUrl,async route=>{
   if(route.request().method()==='OPTIONS')return route.continue();
   try{
    assert(host&&route.request().method()==='POST');const body=JSON.parse(route.request().postData()||'');
    assert(['requestId,roomId,sourceKey,transcripts','purpose,requestId,roomId,sourceKey,transcripts'].includes(Object.keys(body).sort().join(',')));
    assert(['commentary','clip-caption'].includes(body.purpose||'commentary'));
    const validated=(body.purpose==='clip-caption'?validateClipCaptionInput:validateCommentaryInput)(body.transcripts,body.roomId,body.sourceKey);
    assert(validated.every(t=>typeof t.text==='string'&&!t.text.includes('auto-private-marker')));
    assert(validated.reduce((n,t)=>n+t.text.trim().split(/\s+/).length,0)<=500);
    assert(!/audio\/(?:wav|mp4)|video\/|image\/|base64/i.test(JSON.stringify(body)));
    if((captionRetryQa||speechReviewQa)&&requests.length>=256)throw Error('request observation limit');provider.requestPurposes[body.purpose||'commentary']++;requests.push(captionRetryQa&&body.purpose==='clip-caption'?{purpose:body.purpose,requestId:body.requestId,clipId:body.transcripts[0].clipId,proofBytes:JSON.stringify(body.transcripts),at:Date.now()}:{purpose:body.purpose||'commentary',...(captionRetryQa||speechReviewQa?{at:Date.now()}:{}),transcripts:body.transcripts.map(t=>({id:t.id,revision:t.revision,text:t.text}))});
   }catch{provider.requestRejected++;errors.push('ai-request-shape');return route.abort()}
   return route.continue();
  });
  await bounded(p.goto(base));await p.waitForFunction(()=>!document.querySelector('#start-chat').disabled,null,{timeout:remaining()});return p;
 }
 observations.modelRequests={host:0,viewer:0};
 const host=await page(true),viewer=await page(false);
 enter('defaults');
 for(const id of ['stream-video-auto','clip-pictures-auto','transcript-opt-in','commentary-opt-in','clip-caption-opt-in','clip-still-opt-in','clip-audio-opt-in'])assert(await host.locator('#'+id).isChecked(),id);
 assert(!(await host.locator('#clip-storage-opt-in').isChecked()));checks.defaults=true;
 await host.click('#start-chat');await host.waitForFunction(()=>!!document.querySelector('#invite-output').value,null,{timeout:remaining()});
 await viewer.fill('#invite-input',await host.locator('#invite-output').inputValue());await viewer.click('#join');
 for(const p of [host,viewer])await p.waitForFunction(()=>document.querySelector('#chat-status')?.textContent.startsWith('1 chat connection')&&!document.querySelector('#chat-send').disabled,null,{timeout:remaining()});
 assert.deepEqual(observations.modelRequests,{host:0,viewer:0});checks.noEarlyModel=true;
 void sampleAll();sampleTimer=setInterval(()=>void sampleAll(),5000);
 if(shaped){assert(await viewer.locator('#stream-sound').isEnabled());await viewer.click('#stream-sound');}
 await host.fill('#chat-text','auto-private-marker');await host.click('#chat-send');
 source=await contexts[0].newPage();
 const texture=shaped?`const n=document.createElement('canvas');n.width=160;n.height=90;const nx=n.getContext('2d'),pixels=nx.createImageData(160,90);let seed=123456789,lastNoise=-1;function noise(t){const frame=Math.floor(t*8);if(frame!==lastNoise){lastNoise=frame;for(let i=0;i<pixels.data.length;i+=4){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;const z=seed>>>0;pixels.data[i]=z&255;pixels.data[i+1]=(z>>>8)&255;pixels.data[i+2]=(z>>>16)&255;pixels.data[i+3]=255}nx.putImageData(pixels,0,0)}c.drawImage(n,320,200,640,360)}`:`function noise(){}`;
 await source.setContent(`<!doctype html><title>${title}</title><style>html,body{margin:0}canvas{width:100vw;height:100vh}</style><canvas width="1280" height="720"></canvas><audio src="data:audio/wav;base64,${wave.toString('base64')}"></audio><button id="play">Play generated narration</button><script>const a=document.querySelector('audio'),c=document.querySelector('canvas').getContext('2d');document.querySelector('#play').onclick=()=>a.play();${texture}function draw(){c.fillStyle='#173b31';c.fillRect(0,0,1280,720);c.fillStyle='white';c.font='48px sans-serif';c.fillText('GENERATED FOOTBALL',80,100);noise(a.currentTime);c.fillStyle='#ffdc56';c.beginPath();c.arc(120+(a.currentTime*55)%1000,350,30,0,7);c.fill();requestAnimationFrame(draw)}draw()<\/script>`);
 enter('capture');await source.bringToFront();await source.click('#play');await host.bringToFront();await host.click('#moments-start');
 await host.waitForFunction(()=>autoProbe.captures.length===1&&autoProbe.captures[0].getVideoTracks().some(t=>t.readyState==='live')&&autoProbe.captures[0].getAudioTracks().some(t=>t.readyState==='live'),null,{timeout:remaining()});checks.capture=true;
 enter('local-model');await bounded((async()=>{while(observations.modelRequests.host===0&&Date.now()<deadline)await new Promise(r=>setTimeout(r,100));if(!observations.modelRequests.host)throw Error('model request deadline')})());
 assert(observations.modelRequests.host>0);assert.equal(observations.modelRequests.viewer,0);checks.model=true;
 const visibility=()=>viewer.evaluate(()=>{const v=document.querySelector('#clip-player'),r=v.getBoundingClientRect(),style=getComputedStyle(v),card=v.closest('li[data-entry-type="clip"]');const area=r.width*r.height,intersection=Math.max(0,Math.min(r.right,innerWidth)-Math.max(r.left,0))*Math.max(0,Math.min(r.bottom,innerHeight)-Math.max(r.top,0)),visibleFraction=area>0?intersection/area:0;return {clipId:card?.dataset.clipId,visible:style.display!=='none'&&style.visibility!=='hidden'&&visibleFraction>=0.8,visibleFraction,rect:{top:r.top,bottom:r.bottom,left:r.left,right:r.right},viewport:{width:innerWidth,height:innerHeight}}});
 const cardPredicates=()=>independent(viewer.evaluate(()=>{const timeline=document.querySelector('#room-timeline');if(!timeline)return {timelinePresent:false,counts:null,allTypes:null,imageDecoded:null,firstImage:null};const types=['clip','image','audio','transcript','commentary'],counts=Object.fromEntries(types.map(type=>[type,timeline.querySelectorAll(`li[data-entry-type="${type}"]`).length])),image=timeline.querySelector('li[data-entry-type="image"] img');return {atMs:Math.round(performance.now()),timelinePresent:true,counts,allTypes:types.every(type=>counts[type]>0),imageDecoded:[...timeline.querySelectorAll('li[data-entry-type="image"]')].some(row=>{const img=row.querySelector('img.clip-picture'),card=autoProbe.imageEvidence.incoming.find(c=>['clip-still-card','clip-still-v2-card'].includes(c.type)&&c.clipId===row.dataset.parentClipId&&c.version===row.dataset.stillVersion);return !!img?.complete&&img.naturalWidth>0&&!!img.getAttribute('src')&&!!card&&autoProbe.imageEvidence.incoming.some(parent=>parent.type==='clip-card'&&parent.clipId===card.clipId&&parent.manifest?.sha256===card.manifestSha256)&&autoProbe.imageEvidence.requests.some(r=>r.hash===card.imageDescriptor?.infoHash)}),firstImage:image?{naturalWidth:image.naturalWidth,complete:image.complete,hasSource:!!image.getAttribute('src')}:null}}),500).catch(()=>null);
 const proveCurrentImage=async()=>{
  while(Date.now()<deadline){
   const published=await bounded(host.evaluate(()=>autoProbe.imageEvidence.outgoing));
   const proof=await bounded(viewer.evaluate(async published=>{
   const evidence=autoProbe.imageEvidence,validators=globalThis.autoImageValidators;
   // Fixed keys and saturating values preserve the reason for rejection without
   // retaining card IDs, URLs, bytes, exception messages or arbitrary error names.
   const stats=autoProbe.imageProof??={polls:0,rows:0,decoded:0,blob:0,metadata:0,host:0,request:0,signatures:0,dimensions:0,read:0,hash:0,current:0,accepted:0,rejectDecoded:0,rejectBlob:0,rejectMetadata:0,rejectHost:0,rejectRequest:0,rejectDimensions:0,rejectBytes:0,rejectHash:0,rejectCurrent:0,errors:{TypeError:0,SecurityError:0,AbortError:0,DataError:0,InvalidStateError:0,NotSupportedError:0,Error:0,other:0},errorStages:{metadata:0,host:0,request:0,signatures:0,dimensions:0,read:0,hash:0,current:0,other:0}};
   const inc=key=>{stats[key]=Math.min(1000000,stats[key]+1)},recordError=(error,stage)=>{const name=error?.name,key=Object.hasOwn(stats.errors,name)?name:'other',where=Object.hasOwn(stats.errorStages,stage)?stage:'other';stats.errors[key]=Math.min(1000000,stats.errors[key]+1);stats.errorStages[where]=Math.min(1000000,stats.errorStages[where]+1)};
   inc('polls');
   for(const row of document.querySelectorAll('li[data-entry-type="image"]')){
    const img=row.querySelector('img.clip-picture'),url=img?.getAttribute('src');
    inc('rows');if(!img?.complete||!img.naturalWidth||!img.naturalHeight||!url?.startsWith('blob:')){inc('rejectDecoded');continue}inc('decoded');
    const blob=evidence.blobs.get(url);if(!blob||blob.size<1||blob.size>49152){inc('rejectBlob');continue}inc('blob');
    const candidates=evidence.incoming.filter(x=>['clip-still-card','clip-still-v2-card'].includes(x.type)&&x.clipId===row.dataset.parentClipId&&x.version===row.dataset.stillVersion);
    if(!candidates.length)inc('rejectMetadata');
    for(const card of candidates){inc('metadata');let proofStage='metadata';try{
     proofStage='host';const parent=evidence.incoming.find(x=>x.type==='clip-card'&&x.clipId===card.clipId&&x.manifest?.sha256===card.manifestSha256);
     if(!parent||!published.some(x=>x.type==='clip-card'&&x.signature===parent.signature)||!published.some(x=>x.type===card.type&&x.signature===card.signature)){inc('rejectHost');continue}inc('host');
     proofStage='request';const request=evidence.requests.find(x=>x.hash===card.imageDescriptor?.infoHash&&['META_REQ','OPEN'].includes(x.op));if(!request){inc('rejectRequest');continue}inc('request');
     proofStage='signatures';validators.validateClipCard(parent,parent.roomId,parent.sourceKey);validators.validateClipStillCard(card,parent.roomId,parent.sourceKey,parent);inc('signatures');
     proofStage='dimensions';if(img.naturalWidth!==card.width||img.naturalHeight!==card.height||blob.size!==card.imageDescriptor.lengthBytes){inc('rejectDimensions');continue}inc('dimensions');
     proofStage='read';const data=new Uint8Array(await blob.arrayBuffer());inc('read');if(data.length!==blob.size||data.length>49152){inc('rejectBytes');continue}proofStage='hash';if(!await validators.verifyObjectBytes(data,card.imageDescriptor)){inc('rejectHash');continue}inc('hash');
     proofStage='current';if(img.getAttribute('src')!==url||!img.isConnected||!row.isConnected||row.dataset.parentClipId!==card.clipId||row.dataset.stillVersion!==card.version||!img.complete||img.naturalWidth!==card.width||img.naturalHeight!==card.height){inc('rejectCurrent');continue}inc('current');inc('accepted');
     return {proofCounters:JSON.parse(JSON.stringify(stats)),version:card.version,imageId:validators.stillId(card),atMs:card.atMs,width:img.naturalWidth,height:img.naturalHeight,sha256:card.imageDescriptor.sha256,infoHash:card.imageDescriptor.infoHash,bytes:data.length,signatureAndParentValid:true,objectBytesValid:true,p2pRequest:request.op,hostPublished:true};
    }catch(error){recordError(error,proofStage)}}
   }
   return false;
   },published));
   if(proof)return proof;
   if(Date.now()<deadline)await bounded(new Promise(resolve=>setTimeout(resolve,Math.min(200,remaining()))));
  }
  observations.imageProofCounters=await independent(viewer.evaluate(()=>autoProbe.imageProof??null),1000).catch(()=>null);
  throw Error('No current decoded signed peer picture before deadline');
 };
 if(shaped){
 enter('fixture-bandwidth-separation');
 await viewer.waitForFunction(()=>{const v=autoProbe.received.find(x=>x.type==='clip-card');return v&&autoProbe.received.some(x=>x.type==='clip-audio-asset-card'&&x.clipId===v.clipId)},null,{timeout:remaining()});
 const sizes=await viewer.evaluate(()=>{const v=autoProbe.received.find(x=>x.type==='clip-card'),a=autoProbe.received.find(x=>x.type==='clip-audio-asset-card'&&x.clipId===v.clipId);return {videoBytes:v.totalBytes,manifestBytes:v.manifest?.lengthBytes,audioBytes:a?.audioDescriptor?.lengthBytes}});
 observations.fixtureSizes=sizes;
 assert(Number.isSafeInteger(sizes.videoBytes)&&Number.isSafeInteger(sizes.manifestBytes)&&sizes.videoBytes+sizes.manifestBytes>160*1024&&sizes.videoBytes+sizes.manifestBytes<=3*1024*1024&&Number.isSafeInteger(sizes.audioBytes)&&sizes.audioBytes>0&&sizes.audioBytes<sizes.videoBytes&&sizes.audioBytes<=4096*180,'fixture bandwidth separation not established');
 enter('automatic-audio-fallback');
 await viewer.waitForFunction(()=>{const a=document.querySelector('#clip-audio-player'),v=document.querySelector('#clip-player');return !!a?.getAttribute('src')&&a.readyState>=2&&!a.paused&&a.currentTime>0.1&&(v.paused||v.ended||!v.getAttribute('src'))},null,{timeout:remaining()});
 const audioFirst=await viewer.evaluate(async()=>{
  const a=document.querySelector('#clip-audio-player'),v=document.querySelector('#clip-player'),parentId=a.closest('li[data-entry-type="audio"]')?.dataset.parentClipId;
  const asset=autoProbe.received.find(x=>x.type==='clip-audio-asset-card'&&x.clipId===parentId),parent=autoProbe.received.find(x=>x.type==='clip-card'&&x.clipId===parentId&&x.manifest?.sha256===asset?.manifestSha256);
  const source=a.getAttribute('src'),start=a.currentTime,started=performance.now(),samples=[];
  const descriptor=asset?.audioDescriptor?{...asset.audioDescriptor}:undefined,signature=asset?.signature,manifestSha256=asset?.manifestSha256,durationMs=asset?.durationMs,descriptorMatches=()=>{const current=autoProbe.received.find(x=>x.type==='clip-audio-asset-card'&&x.clipId===parentId);return !!(current&&descriptor&&current.signature===signature&&current.manifestSha256===manifestSha256&&current.durationMs===durationMs&&current.audioDescriptor?.sha256===descriptor.sha256&&current.audioDescriptor?.infoHash===descriptor.infoHash&&current.audioDescriptor?.lengthBytes===descriptor.lengthBytes)};
  let sameCurrentAsset=!!(parentId&&source&&asset?.signature&&parent?.signature&&asset.manifestSha256===parent.manifest?.sha256&&descriptorMatches()),fallbackOwnership=true,peak=0;
  for(let i=0;i<90;i++){
   const data=new Float32Array(autoProbe.audio?.fftSize||2048);let sum=0;
   if(autoProbe.audio)autoProbe.audio.getFloatTimeDomainData(data);
   for(const x of data)sum+=x*x;
   const rms=Math.sqrt(sum/data.length);peak=Math.max(peak,rms);
   sameCurrentAsset&&=a.getAttribute('src')===source&&a.closest('li[data-entry-type="audio"]')?.dataset.parentClipId===parentId&&descriptorMatches();
   const audioPaused=a.paused,audioEnded=a.ended,audioMuted=a.muted,videoPaused=v.paused,videoEnded=v.ended,videoSourcePresent=!!v.getAttribute('src'),context=autoProbe.context?.state??null;
   fallbackOwnership&&=!audioPaused&&!audioEnded&&!audioMuted&&context==='running'&&(videoPaused||videoEnded||!videoSourcePresent);
   samples.push({atMs:Math.round(performance.now()-started),time:a.currentTime,rms,audioPaused,audioEnded,audioMuted,videoPaused,videoEnded,videoSourcePresent,context});
   const wait=Math.max(0,Math.min(100,9000-(performance.now()-started)));if(wait>0)await new Promise(r=>setTimeout(r,wait));
   if(performance.now()-started>=9000)break;
  }
  sameCurrentAsset&&=a.getAttribute('src')===source&&a.closest('li[data-entry-type="audio"]')?.dataset.parentClipId===parentId&&descriptorMatches();
  fallbackOwnership&&=!a.paused&&!a.ended&&!a.muted&&autoProbe.context?.state==='running'&&(v.paused||v.ended||!v.getAttribute('src'));
  return {start,end:a.currentTime,rms:peak,peak,samples,windowLimitMs:9000,intervalMs:100,elapsedMs:Math.round(performance.now()-started),muted:a.muted,videoMuted:v.muted,audioEnds:autoProbe.audioEnds,context:autoProbe.context?.state,sameCurrentAsset,fallbackOwnership,asset:{clipId:typeof parentId==='string'?parentId.slice(0,256):null,manifestSha256:typeof asset?.manifestSha256==='string'?asset.manifestSha256.slice(0,128):null,parentManifestSha256:typeof parent?.manifest?.sha256==='string'?parent.manifest.sha256.slice(0,128):null,audioSha256:typeof asset?.audioDescriptor?.sha256==='string'?asset.audioDescriptor.sha256.slice(0,128):null,audioBytes:asset?.audioDescriptor?.lengthBytes??null,audioDurationMs:asset?.durationMs??null,parentDurationMs:parent?.durationMs??null,signedAssetPresent:!!asset?.signature,signedParentPresent:!!parent?.signature}};
 });
 observations.automaticAudio=audioFirst;
 assert(audioFirst.end>audioFirst.start&&audioFirst.rms>0.001&&!audioFirst.muted&&!audioFirst.videoMuted&&audioFirst.context==='running'&&audioFirst.sameCurrentAsset&&audioFirst.fallbackOwnership);checks.autoAudioFallback=true;checks.audioWaveform=true;
 const statusHistory=await viewer.evaluate(()=>autoProbe.statuses);assert(statusHistory.some(s=>/delivery probe timed out/i.test(s.text)),'the slow automatic video probe timeout was not observed');observations.videoProbeStatuses=statusHistory.filter(s=>/probe|highlight/i.test(s.text)).slice(-12);const verified=await viewer.evaluate(()=>autoProbe.verifiedProgress);assert(verified.some(p=>p.verifiedMiB>0),'first cold video had no observed verified peer progress');observations.firstVideoVerifiedProgress=verified;
 const peersBefore=await Promise.all([host,viewer].map(p=>p.evaluate(()=>autoProbe.pcs.map(pc=>pc.connectionState))));
 assert(peersBefore.every(states=>states.length===1&&states[0]==='connected'),'expected one connected peer before rate change');
 observations.shaperBefore=await host.evaluate(()=>__channelShaper.snapshot());assert.equal(observations.shaperBefore.rate,4096);
 // This is the only action between observing automatic audio and video recovery.
 await host.evaluate(()=>__channelShaper.setRate(2*1024*1024));
 enter('automatic-video-recovery');
 await viewer.waitForFunction(ends=>autoProbe.audioEnds>ends&&document.querySelector('#clip-player')?.readyState>=2&&!document.querySelector('#clip-player').paused, audioFirst.audioEnds,{timeout:remaining()});
 const recovered=await visibility();assert(recovered.clipId&&recovered.visible,'recovered automatic video is not visible');
 const visual=await viewer.evaluate(async()=>{const v=document.querySelector('#clip-player'),c=document.createElement('canvas');c.width=64;c.height=36;const x=c.getContext('2d');x.drawImage(v,0,0,64,36);const first=x.getImageData(0,0,64,36).data,a=v.currentTime;await new Promise(r=>setTimeout(r,1200));x.drawImage(v,0,0,64,36);const second=x.getImageData(0,0,64,36).data;let diff=0;for(let i=0;i<first.length;i+=4)diff+=Math.abs(first[i]-second[i])+Math.abs(first[i+1]-second[i+1])+Math.abs(first[i+2]-second[i+2]);return {a,b:v.currentTime,diff,width:v.videoWidth,height:v.videoHeight,overlap:autoProbe.overlap,audioEnded:autoProbe.audioEnds}});
 assert(visual.width>0&&visual.height>0&&visual.b>visual.a&&visual.diff>100);assert(!visual.overlap&&visual.audioEnded>audioFirst.audioEnds);observations.recoveredVideo={...recovered,...visual};checks.videoPixels=checks.automaticVideoAfterRateChange=checks.singlePlaybackOwner=true;
 const peersAfter=await Promise.all([host,viewer].map(p=>p.evaluate(()=>autoProbe.pcs.map(pc=>pc.connectionState))));assert.deepEqual(peersAfter,peersBefore);checks.samePeer=true;
 observations.shaperAfterRecovery=await host.evaluate(()=>__channelShaper.snapshot());assert.equal(observations.shaperAfterRecovery.rateChanges,1);
 enter('peer-card-types');observations.peerCardPredicatesBefore=await cardPredicates();await viewer.waitForFunction(()=>['clip','image','audio','transcript','commentary'].every(type=>document.querySelector(`li[data-entry-type="${type}"]`)),null,{timeout:remaining()});enter('peer-image-decode');observations.peerImagePredicatesBefore=await cardPredicates();observations.selectedImage=await proveCurrentImage();observations.imageProofCounters=observations.selectedImage.proofCounters;checks.peerCards=true;

 }else{
 enter('initial-auto-video');
 await viewer.waitForFunction(()=>document.querySelector('#clip-player')?.readyState>=2&&!document.querySelector('#clip-player').paused,null,{timeout:remaining()});
 const initial=await visibility();assert(initial.clipId&&initial.visible,'first automatic clip is not in the viewport');observations.initialVideo=initial;checks.initialVisible=true;
 enter('decode');
 const visual=await viewer.evaluate(async()=>{const v=document.querySelector('#clip-player'),c=document.createElement('canvas');c.width=64;c.height=36;const x=c.getContext('2d');x.drawImage(v,0,0,64,36);const first=x.getImageData(0,0,64,36).data,a=v.currentTime;await new Promise(r=>setTimeout(r,1200));x.drawImage(v,0,0,64,36);const second=x.getImageData(0,0,64,36).data;let diff=0,range=0;for(let i=0;i<first.length;i+=4){diff+=Math.abs(first[i]-second[i])+Math.abs(first[i+1]-second[i+1])+Math.abs(first[i+2]-second[i+2]);range=Math.max(range,first[i],first[i+1],first[i+2])}return {a,b:v.currentTime,diff,range,width:v.videoWidth,height:v.videoHeight}});
 assert(visual.width>0&&visual.height>0&&visual.b>visual.a&&visual.diff>100&&visual.range>30);observations.video=visual;checks.videoPixels=true;
 enter('sound');assert(await viewer.locator('#stream-sound').isEnabled());await viewer.click('#stream-sound');
 const sound=await viewer.evaluate(async()=>{const p=autoProbe,a=p.audio;if(!a)return {rms:0,state:p.context?.state};const values=new Float32Array(a.fftSize);let max=0;for(let k=0;k<30;k++){a.getFloatTimeDomainData(values);let sum=0;for(const x of values)sum+=x*x;max=Math.max(max,Math.sqrt(sum/values.length));await new Promise(r=>setTimeout(r,100))}return {rms:max,state:p.context.state,muted:document.querySelector('#clip-player').muted}});
 assert.equal(sound.muted,false);assert.equal(sound.state,'running');assert(sound.rms>0.001);observations.sound=sound;checks.videoAudio=true;
 enter('longer-baseline');
 await viewer.waitForFunction(()=>{
  const v=document.querySelector('#clip-player'),id=v?.closest('li[data-entry-type="clip"]')?.dataset.clipId;
  const card=autoProbe.received.find(c=>c.type==='clip-card'&&c.clipId===id);
  return card&&card.durationMs>=29900&&card.durationMs<=36000&&!/audio hint:|partial/i.test(card.caption)&&v.readyState>=2&&!v.paused&&v.currentTime>=0.25;
 },null,{timeout:remaining()});
 const longer=await viewer.evaluate(()=>{
  const v=document.querySelector('#clip-player'),clipId=v.closest('li[data-entry-type="clip"]').dataset.clipId;
  const card=autoProbe.received.find(c=>c.type==='clip-card'&&c.clipId===clipId);
  return {clipId,manifestSha256:card.manifest.sha256,declaredDurationMs:card.durationMs,decodedDurationSeconds:v.duration,startSeconds:v.currentTime,width:v.videoWidth,height:v.videoHeight};
 });
 if(directorMode)await viewer.evaluate(id=>{const v=document.querySelector('#clip-player'),mounted=v?.closest('li[data-entry-type=clip]')?.dataset.clipId;directorTrace.firstId=id;directorTrace.firstSource=mounted===id&&v.currentSrc?v.currentSrc:null;directorTrace.local=directorTrace.local.filter(x=>x.id!==id)},longer.clipId);
 assert(longer.decodedDurationSeconds>=29.9&&longer.decodedDurationSeconds<=37);
 assert(longer.width===640&&longer.height===360);
 await viewer.waitForFunction(parent=>autoProbe.received.some(c=>c.type==='clip-audio-asset-card'&&c.clipId===parent.clipId&&c.manifestSha256===parent.manifestSha256&&Math.abs(c.durationMs-parent.declaredDurationMs)<=250&&Math.abs(c.durationMs-parent.decodedDurationSeconds*1000)<=250),longer,{timeout:remaining()});
 const audioDurationMs=await viewer.evaluate(parent=>autoProbe.received.find(c=>c.type==='clip-audio-asset-card'&&c.clipId===parent.clipId&&c.manifestSha256===parent.manifestSha256&&Math.abs(c.durationMs-parent.declaredDurationMs)<=250&&Math.abs(c.durationMs-parent.decodedDurationSeconds*1000)<=250).durationMs,longer);
 await viewer.waitForFunction(id=>{
  const v=document.querySelector('#clip-player');
  return v?.closest('li[data-entry-type="clip"]')?.dataset.clipId===id&&!v.paused&&v.currentTime>=24;
 },longer.clipId,{timeout:remaining()});
 const continued=await visibility();assert(continued.clipId===longer.clipId&&continued.visible);
 const tail=await viewer.evaluate(async()=>{
  const v=document.querySelector('#clip-player'),a=v.currentTime,c=document.createElement('canvas');c.width=64;c.height=36;
  const x=c.getContext('2d');x.drawImage(v,0,0,64,36);const first=x.getImageData(0,0,64,36).data;
  await new Promise(r=>setTimeout(r,500));
  x.drawImage(v,0,0,64,36);const second=x.getImageData(0,0,64,36).data;let diff=0;
  for(let i=0;i<first.length;i+=4)diff+=Math.abs(first[i]-second[i])+Math.abs(first[i+1]-second[i+1])+Math.abs(first[i+2]-second[i+2]);
  return {a,b:v.currentTime,diff,paused:v.paused,muted:v.muted};
 });
 assert(tail.b>tail.a&&tail.diff>100&&!tail.paused&&!tail.muted);
 observations.longerBaseline={...longer,audioDurationMs,durationToleranceMs:250,tail,visible:true};checks.longerBaseline=true;
 enter('peer-card-types');observations.peerCardPredicatesBefore=await cardPredicates();
 await viewer.waitForFunction(()=>['clip','image','audio','transcript','commentary'].every(type=>document.querySelector(`li[data-entry-type="${type}"]`)),null,{timeout:remaining()});
 enter('peer-image-decode');observations.peerImagePredicatesBefore=await cardPredicates();observations.selectedImage=await proveCurrentImage();observations.imageProofCounters=observations.selectedImage.proofCounters;checks.peerCards=true;
 enter('later-auto-video');
 await viewer.waitForFunction(first=>{const v=document.querySelector('#clip-player'),id=v?.closest('li[data-entry-type="clip"]')?.dataset.clipId;return v?.readyState>=2&&!v.paused&&id&&id!==first},longer.clipId,{timeout:remaining()});
 const later=await visibility();assert(later.clipId!==longer.clipId&&later.visible,'later automatic clip is not in the viewport');observations.laterVideo=later;checks.laterVisible=true;
 if(directorMode)await viewer.evaluate(id=>{const v=document.querySelector('#clip-player'),mounted=v?.closest('li[data-entry-type=clip]')?.dataset.clipId;directorTrace.laterId=id;directorTrace.laterSource=mounted===id&&v.currentSrc?v.currentSrc:null},later.clipId);
 if(directorMode){
  enter('director-real-dwell');
  const trace=await viewer.evaluate(first=>{const t=directorTrace,bound=!!t.firstSource&&!!t.laterSource&&t.firstId===first&&!!t.laterId&&t.laterId!==first&&t.firstSource!==t.laterSource;const end=bound&&t.ends.find(e=>e.source===t.firstSource&&e.trusted&&Number.isFinite(e.time)&&Number.isFinite(e.duration)&&e.time>=e.duration-.1),next=end&&t.plays.find(e=>e.at>end.at&&e.source===t.laterSource&&e.trusted);const relations=(type,items)=>items.map(e=>({type,phase:e.phase,trusted:e.trusted,time:e.time,duration:e.duration,matchesFirstId:!!e.id&&e.id===t.firstId,matchesFirstSource:!!e.source&&e.source===t.firstSource,matchesLaterId:!!e.id&&e.id===t.laterId,matchesLaterSource:!!e.source&&e.source===t.laterSource,afterMatchedEnd:end?e.at-end.at:null}));const eventRelations=[...relations('ended',t.ends),...relations('playing',t.plays)].sort((a,b)=>(a.afterMatchedEnd??0)-(b.afterMatchedEnd??0));if(!end||!next)return {baselineSourceBound:!!t.firstSource,laterSourceBound:!!t.laterSource,distinctSources:bound,naturalEnd:false,eventRelations,intervals:[],overlap:[]};const rawIntervals=t.events.filter(e=>e.at>=end.at&&e.at<=next.at&&e.end!==null).map(e=>({kind:e.kind,startMs:e.at-end.at,dwellMs:e.end-e.at,words:e.words,decoded:e.decoded,visibleSamples:e.visible.filter(s=>s.visible).length,totalSamples:e.visible.length,allVisibleAfterFirst:e.visible.slice(1).every(s=>s.visible),visibleSpanMs:e.visible.length>1?e.visible.at(-1).at-e.visible[0].at:0,playingSamples:e.playingSamples}));const derived=autoImageValidators.deriveDirectorDwell({naturalEnd:end.at,laterSource:t.laterSource,mediaEvents:t.mediaEvents,events:t.events,playingObservations:t.playingObservations}),intervals=derived.intervals;const overlap=t.local.filter(x=>x.id!==first&&x.at>=end.at&&intervals.some(e=>x.at>=end.at+e.startMs&&x.at<=end.at+e.startMs+e.dwellMs)).map(x=>{const card=autoProbe.received.find(c=>c.type==='clip-card'&&c.clipId===x.id);let signed=false;try{if(card){autoImageValidators.validateClipCard(card,card.roomId,card.sourceKey);signed=true}}catch{}return {atMs:x.at-end.at,signed,p2pRequested:!!card&&autoProbe.imageEvidence.requests.some(r=>r.hash===card.manifest?.infoHash)}});const diagnostic=x=>({type:x.type,kind:x.kind,afterMatchedEnd:x.at-end.at,matchesFirstSource:!!x.source&&x.source===t.firstSource,matchesLaterSource:!!x.source&&x.source===t.laterSource,time:x.time,paused:x.paused,ended:x.ended,readyState:x.readyState,frames:x.frames,...('trusted' in x?{trusted:x.trusted}:{})});return {baselineSourceBound:!!t.firstSource,laterSourceBound:!!t.laterSource,distinctSources:bound,naturalEnd:true,eventRelations,rawIntervals,intervals,boundaryPolicy:derived.policy,boundaryValid:derived.boundaryValid,boundaryMs:derived.boundaryMs,dwellPolicyPassed:autoImageValidators.directorDwellPasses(derived),overlap,playingObservations:t.playingObservations.map(diagnostic),mediaEvents:t.mediaEvents.map(diagnostic),reviewOnlyTranscriptTargets:t.events.filter(e=>e.kind==='transcript'&&e.row.querySelector('details[data-speech-review]:not([hidden])')&&![...e.row.querySelectorAll('[data-transcript-id] > p')].some(p=>p.textContent.trim())).length}},longer.clipId);
  if(speechReviewQa)assert.equal(trace.reviewOnlyTranscriptTargets,0,'director selected a review-only transcript');observations.directorApp={...trace,accounting:'data-local indicates verified local availability; internal reservation settlement, viewer busy and goodput are not observable here'};assert(trace.naturalEnd,'first automatic video did not naturally end');assert(trace.boundaryValid&&trace.dwellPolicyPassed,'trusted next-source boundary or dwell failed');assert.equal(trace.intervals.length,2,'expected two presented kinds during the first interlude');assert.notEqual(trace.intervals[0].kind,trace.intervals[1].kind,'director repeated a kind');assert(trace.intervals[1].startMs+trace.intervals[1].dwellMs-trace.intervals[0].startMs<=32000,'director interlude exceeded 32 seconds');assert(trace.intervals.some(e=>e.kind==='image'&&e.decoded&&e.dwellMs>=8000&&e.visibleSpanMs>=7500&&e.allVisibleAfterFirst&&e.playingSamples===0),'decoded image dwell missing');assert(trace.intervals.some(e=>e.kind!=='image'&&e.words>0&&e.dwellMs>=Math.max(12000,Math.ceil(e.words*60000/180))&&e.visibleSpanMs>=11500&&e.allVisibleAfterFirst&&e.playingSamples===0),'readable text dwell missing');checks.directorDwell=true;assert(trace.overlap.some(x=>x.signed&&x.p2pRequested),'no distinct signed P2P-requested clip became local during director dwell');checks.directorReadyOverlap=true;
  enter('director-reader-typing');await viewer.locator('#chat-text').focus();await viewer.locator('#chat-text').fill('Generated reader draft');const inputBefore=await viewer.locator('#chat-text').evaluate(e=>{const r=e.getBoundingClientRect(),v=document.querySelector('#clip-player');return {top:r.top,bottom:r.bottom,height:innerHeight,focused:document.activeElement===e,paused:v.paused,time:v.currentTime,frames:v.getVideoPlaybackQuality().totalVideoFrames,src:v.currentSrc}});await host.fill('#chat-text','auto-private-marker director update one');await host.click('#chat-send');await viewer.locator('li[data-entry-type=text]').filter({hasText:'auto-private-marker director update one'}).waitFor({timeout:remaining()});await viewer.waitForFunction(x=>{const v=document.querySelector('#clip-player');return v.currentSrc===x.src&&!v.paused&&v.currentTime>x.time+.1&&v.getVideoPlaybackQuality().totalVideoFrames>x.frames},inputBefore,{timeout:remaining()});const inputAfter=await viewer.locator('#chat-text').evaluate(e=>{const r=e.getBoundingClientRect(),v=document.querySelector('#clip-player');return {top:r.top,bottom:r.bottom,height:innerHeight,focused:document.activeElement===e,paused:v.paused,time:v.currentTime,frames:v.getVideoPlaybackQuality().totalVideoFrames,src:v.currentSrc}});observations.directorTyping={before:{...inputBefore,src:undefined},after:{...inputAfter,src:undefined},samePlayer:inputBefore.src===inputAfter.src};assert(await viewer.evaluate(()=>directorTrace.inputs.some(e=>e.type==='focusin'&&e.trusted)),'no trusted focus event');assert(inputBefore.focused&&inputAfter.focused&&inputBefore.top>=0&&inputBefore.bottom<=inputBefore.height&&inputAfter.top>=0&&inputAfter.bottom<=inputAfter.height&&Math.abs(inputAfter.top-inputBefore.top)<8,'typing focus/position moved');assert(!inputAfter.paused&&inputAfter.src===inputBefore.src&&inputAfter.time>=inputBefore.time,'automatic video did not continue while typing');
  const marker=viewer.locator('li[data-entry-type=text]').filter({hasText:'auto-private-marker director update one'});await marker.scrollIntoViewIfNeeded();await viewer.mouse.move(30,300);const delta=await marker.evaluate(e=>e.getBoundingClientRect().top<30?-15:15);await viewer.mouse.wheel(0,delta);await viewer.waitForTimeout(150);const readerBefore=await marker.evaluate(e=>{const r=e.getBoundingClientRect(),v=document.querySelector('#clip-player');return {top:r.top,bottom:r.bottom,height:innerHeight,paused:v.paused,time:v.currentTime,frames:v.getVideoPlaybackQuality().totalVideoFrames,src:v.currentSrc}});await host.fill('#chat-text','auto-private-marker director update two');await host.click('#chat-send');await viewer.locator('li[data-entry-type=text]').filter({hasText:'auto-private-marker director update two'}).waitFor({timeout:remaining()});await viewer.waitForFunction(x=>{const v=document.querySelector('#clip-player');return v.currentSrc===x.src&&!v.paused&&v.currentTime>x.time+.1&&v.getVideoPlaybackQuality().totalVideoFrames>x.frames},readerBefore,{timeout:remaining()});const readerAfter=await marker.evaluate(e=>{const r=e.getBoundingClientRect(),v=document.querySelector('#clip-player');return {top:r.top,bottom:r.bottom,height:innerHeight,paused:v.paused,time:v.currentTime,src:v.currentSrc}});observations.directorReader={before:{...readerBefore,src:undefined},after:{...readerAfter,src:undefined},samePlayer:readerBefore.src===readerAfter.src};assert(await viewer.evaluate(()=>directorTrace.inputs.some(e=>e.type==='wheel'&&e.trusted)),'no trusted wheel event');assert(readerBefore.top>=0&&readerBefore.bottom<=readerBefore.height&&readerAfter.top>=0&&readerAfter.bottom<=readerAfter.height&&Math.abs(readerAfter.top-readerBefore.top)<8,'reader anchor moved');assert(!readerAfter.paused&&readerAfter.src===readerBefore.src&&readerAfter.time>=readerBefore.time,'video stopped while reading');checks.directorReaderIntent=true;
  enter('director-mute');const muteBefore=await viewer.evaluate(()=>{const v=document.querySelector('#clip-player'),marker=[...document.querySelectorAll('li[data-entry-type=text]')].find(e=>e.textContent.includes('auto-private-marker director update one')),r=marker?.getBoundingClientRect();return {src:v.currentSrc,time:v.currentTime,frames:v.getVideoPlaybackQuality().totalVideoFrames,paused:v.paused,muted:v.muted,readerTop:r?.top??null,readerBottom:r?.bottom??null,height:innerHeight,soundClicks:directorTrace.inputs.filter(e=>e.type==='click').length}});await viewer.locator('#stream-sound').evaluate(e=>e.focus({preventScroll:true}));await viewer.keyboard.press('Enter');await viewer.waitForFunction(x=>{const v=document.querySelector('#clip-player');return v.currentSrc===x.src&&v.muted&&!v.paused&&v.currentTime>x.time+.1&&v.getVideoPlaybackQuality().totalVideoFrames>x.frames},muteBefore,{timeout:remaining()});const muteAfter=await viewer.evaluate(()=>{const v=document.querySelector('#clip-player'),marker=[...document.querySelectorAll('li[data-entry-type=text]')].find(e=>e.textContent.includes('auto-private-marker director update one')),r=marker?.getBoundingClientRect();return {src:v.currentSrc,time:v.currentTime,frames:v.getVideoPlaybackQuality().totalVideoFrames,paused:v.paused,muted:v.muted,readerTop:r?.top??null,readerBottom:r?.bottom??null,height:innerHeight}});observations.directorMute={before:{...muteBefore,src:undefined},after:{...muteAfter,src:undefined},samePlayer:muteBefore.src===muteAfter.src};assert(await viewer.evaluate(n=>directorTrace.inputs.filter(e=>e.type==='click').slice(n).some(e=>e.trusted),muteBefore.soundClicks),'mute activation was not trusted');assert(!muteBefore.muted&&!muteBefore.paused&&muteAfter.muted&&!muteAfter.paused&&muteAfter.src===muteBefore.src);assert(muteBefore.readerTop!==null&&muteAfter.readerTop!==null&&muteBefore.readerTop>=0&&muteBefore.readerBottom<=muteBefore.height&&muteAfter.readerTop>=0&&muteAfter.readerBottom<=muteAfter.height&&Math.abs(muteAfter.readerTop-muteBefore.readerTop)<8,'mute moved reader');checks.directorMute=true;
 }




 }
 if(speechReviewQa){
  enter('speech-review');
  const injected=await host.evaluate(()=>window.__speechReviewReplacement);assert(injected?.injected===1&&injected.realResults>=1&&injected.beforeAnyClip,'one post-inference live replacement required');
  await viewer.waitForFunction(()=>autoProbe.reviewReceived.some(x=>x.version==='semk2-transcript/2'&&x.concern==='repetitive-speech'&&x.text.includes('Katarno')),null,{timeout:remaining()});
  const peer=await viewer.evaluate(expected=>{const received=autoProbe.reviewReceived.filter(x=>x.version==='semk2-transcript/2'&&x.concern==='repetitive-speech'&&expected.includes(x.text));for(const e of received)autoImageValidators.validateTranscript(e,e.roomId,e.sourceKey);const unique=[...new Map(received.map(x=>[x.id,x])).values()].sort((a,b)=>a.startMs-b.startMs);return {entries:unique,joined:unique.map(x=>x.text).join(' ')}},injected.expected);
  assert(peer.entries.length>0&&peer.joined===injected.expected,'all original synthetic words must be preserved with review markers');assert(peer.entries.every(e=>e.revision===0));
  const original=peer.entries[0];const sent=await host.evaluate(id=>autoProbe.reviewSent.filter(e=>e.id===id),original.id);assert(sent.some(e=>e.signature===original.signature),'signed original must be peer-delivered');
  const excerpt=viewer.locator(`[data-transcript-id="${original.id}"]`),disclosure=excerpt.locator('details[data-speech-review]');await disclosure.waitFor({timeout:remaining()});assert.equal(await disclosure.evaluate(e=>e.open),false);assert.match(await disclosure.locator('summary').textContent(),/repetitive.*may be inaccurate/i);assert.equal(await disclosure.locator('p').textContent(),original.text);assert.equal(await disclosure.locator('p').isVisible(),false);
  await disclosure.locator('summary').focus();await viewer.keyboard.press('Enter');assert.equal(await disclosure.evaluate(e=>e.open),true);assert.equal(await disclosure.locator('p').isVisible(),true);assert(await disclosure.locator('summary').evaluate(e=>document.activeElement===e));await viewer.keyboard.press('Enter');assert.equal(await disclosure.evaluate(e=>e.open),false);
  const target=host.locator(`[data-transcript-id="${original.id}"]`),button=target.locator('[data-action=correct-transcript]');assert.equal(await button.textContent(),'Edit or confirm words');assert.equal(await button.evaluate(e=>!!e.closest('details')),false);
  const reviewPosition=()=>viewer.evaluate(id=>{const member=document.querySelector(`[data-transcript-id="${CSS.escape(id)}"]`),summary=member?.querySelector('details[data-speech-review] > summary'),time=member?.querySelector(':scope > strong'),composer=document.querySelector('#chat-text'),rect=composer?.getBoundingClientRect(),timeline=document.querySelector('#room-timeline');return {summaryFocused:document.activeElement===summary,timeFocused:document.activeElement===time,timeTabIndex:time?.getAttribute('tabindex'),windowY:scrollY,timelineTop:timeline?.scrollTop??null,composerTop:rect?.top??null,composerBottom:rect?.bottom??null}},original.id);
  const focusBefore=await reviewPosition();assert(focusBefore.summaryFocused,'closed review summary must hold focus before confirmation');
  const confirmationAt=Date.now();reviewGuard={confirmationAt,id:original.id};let promptMatched=false;host.once('dialog',async dialog=>{promptMatched=dialog.defaultValue()===original.text;await dialog.accept(original.text)});await button.focus();await host.keyboard.press('Enter');
  await viewer.waitForFunction(id=>autoProbe.reviewReceived.some(e=>e.id===id&&e.version==='semk2-transcript/1'&&e.revision===1),original.id,{timeout:remaining()});const corrected=await viewer.evaluate(id=>{const e=autoProbe.reviewReceived.find(x=>x.id===id&&x.version==='semk2-transcript/1'&&x.revision===1);autoImageValidators.validateTranscript(e,e.roomId,e.sourceKey);return e},original.id);assert(promptMatched&&corrected.text===original.text&&corrected.startMs===original.startMs&&corrected.endMs===original.endMs&&!Object.hasOwn(corrected,'concern'));
  await viewer.waitForFunction(id=>{const e=document.querySelector(`[data-transcript-id="${CSS.escape(id)}"]`);return !!e&&e.querySelector('details[data-speech-review]')?.hidden&&e.querySelector(':scope > p')?.textContent},original.id,{timeout:remaining()});
  const focusAfter=await reviewPosition();assert(focusAfter.timeFocused&&focusAfter.timeTabIndex==='-1','focus must move to the same excerpt timestamp');for(const key of ['windowY','timelineTop','composerTop','composerBottom'])assert(Number.isFinite(focusBefore[key])&&Number.isFinite(focusAfter[key])&&Math.abs(focusAfter[key]-focusBefore[key])<=8,`${key} moved on confirmation`);
  const prior=requests.filter(r=>r.at<confirmationAt);assert(prior.every(r=>r.transcripts?.every(t=>!t.text.includes('Katarno'))),'unreviewed synthetic speech reached an AI request');
  assert(await viewer.evaluate(()=>autoProbe.reviewReceived.some(e=>e.version==='semk2-transcript/1'&&e.revision===0&&!e.text.includes('Katarno'))),'later ordinary transcript missing');
  observations.speechReview={syntheticResultReplacement:true,realWorkerResultObserved:true,beforeAnyClip:true,signedPeerOriginal:true,originalGroups:peer.entries.length,originalWordsPreserved:true,closedWarning:true,keyboardDisclosure:true,hostConfirmation:true,signedPeerRevision:true,sameIdentityTimeAndWords:true,confirmationFocusAndPosition:{before:focusBefore,after:focusAfter},unreviewedWordsAbsentFromAiBeforeConfirmation:true,laterOrdinaryTranscript:true,scope:'One recorded repetitive normalized result substituted after real worker inference; not a model-accuracy test. Clip ASR and cue suppression are separately verified by component tests.'};checks.speechReview=true;
 }
 if(captionRetryQa){
  enter('caption-retry');await bounded((async()=>{while(Date.now()<deadline){await Promise.all(retryResponseTasks);const first=requests.find(r=>r.purpose==='clip-caption');const attempts=first&&requests.filter(r=>r.purpose==='clip-caption'&&r.clipId===first.clipId);if(attempts?.length>=2&&retryResponses.some(r=>r.requestId===attempts[1].requestId&&r.status===200))return;await new Promise(r=>setTimeout(r,250))}throw Error('caption retry deadline')})());
  const first=requests.find(r=>r.purpose==='clip-caption'),attempts=requests.filter(r=>r.purpose==='clip-caption'&&r.clipId===first.clipId);assert.equal(attempts.length,2,'same clip must have exactly two attempts');assert.notEqual(attempts[0].requestId,attempts[1].requestId);assert.equal(attempts[0].proofBytes,attempts[1].proofBytes);const failed=retryResponses.find(r=>r.requestId===attempts[0].requestId),success=retryResponses.find(r=>r.requestId===attempts[1].requestId);assert(failed&&failed.status===503&&/application\/json/i.test(failed.contentType)&&JSON.stringify(failed.body)==='{"code":"COMMENTARY_FAILED"}'&&success?.status===200);assert(provider.retryFaultInjected);
  await viewer.waitForFunction(id=>{const row=document.querySelector(`li[data-entry-type=clip][data-clip-id="${CSS.escape(id)}"]`);return !!row&&/Heard in sampled clip audio/.test(row.querySelector('.card-body > p')?.textContent||'')},first.clipId,{timeout:remaining()});
  const proof=await viewer.evaluate(({id,proofBytes,from,to})=>{const entry=autoProbe.received.find(x=>x.type==='ai-clip-caption'&&x.clipId===id),card=autoProbe.received.find(x=>x.type==='clip-card'&&x.clipId===id),row=document.querySelector(`li[data-entry-type=clip][data-clip-id="${CSS.escape(id)}"]`);let valid=false,sourceProofsMatch=false;try{autoImageValidators.validateClipCaptionEntry(entry,entry.roomId,entry.sourceKey,card);valid=true;const sent=JSON.parse(proofBytes);sourceProofsMatch=entry.evidence.every(e=>sent.some(p=>JSON.stringify(p)===JSON.stringify(e.transcript)))}catch{}const desc=row?.querySelector('.card-body > p')?.textContent||'',original=[...(row?.querySelectorAll('details p')||[])].some(p=>p.textContent.startsWith('Sharer’s original caption: '));const samples=window.__retryPlayback.filter(x=>x.at>=from&&x.at<=to);const advancing=samples.some((a,i)=>samples.slice(i+1).some(b=>a.src===b.src&&b.time>a.time+.1&&b.frames>a.frames));return {valid,sourceProofsMatch,peerDelivered:!!entry,uncertainty:/AI description; speech recognition and AI can be wrong/.test(desc),original,advancing,sampleCount:samples.length}}, {id:first.clipId,proofBytes:first.proofBytes,from:failed.at,to:success.at});assert(Object.entries(proof).filter(([k])=>k!=='sampleCount').every(([,v])=>v),'retry peer validation, presentation or playback failed');observations.captionRetry={injectedFailures:1,attempts:attempts.length,newRequestId:true,identicalSignedProofs:true,firstStatus:503,firstCode:'COMMENTARY_FAILED',secondStatus:200,...proof};checks.captionRetry=true;
 }
 if(captionQa){enter('caption-ai');observations.captionAi=await checkAiCaption(viewer);checks.captionAi=true;}
 enter('ai-evidence');
 const evidence=await viewer.evaluate(()=>{const row=document.querySelector('li[data-entry-type="commentary"]');return {text:row?.textContent||'',received:autoProbe.received.filter(x=>x.type==='ai-commentary').map(x=>({text:x.text,evidence:x.evidence}))}});
 assert(/AI commentary/i.test(evidence.text)&&/AI can be wrong/i.test(evidence.text));assert(evidence.received.some(x=>Array.isArray(x.evidence)&&x.evidence.some(e=>typeof e.quote==='string'&&e.quote.length>0)));assert(providerCalls>0&&requests.length>0);checks.aiEvidence=true;
 assert.equal(observations.modelRequests.viewer,0);assert.equal(await host.evaluate(()=>autoProbe.microphone),0);assert.equal(await viewer.evaluate(()=>autoProbe.microphone),0);assert(!errors.length);checks.privacy=true;
 enter('stop');await host.click('#moments-stop-global');await host.waitForFunction(()=>autoProbe.captures.every(s=>s.getTracks().every(t=>t.readyState==='ended')),null,{timeout:remaining()});checks.stopped=true;
 observations.providerCalls=providerCalls;observations.aiPurposes=requests.map(r=>r.purpose);
}catch(e){failure={stage,name:e?.name||'Error',reason:String(e?.message||e).slice(0,400)};
 if(directorMode&&pages[1])try{observations.directorFailure=await independent(pages[1].evaluate(()=>{const t=window.directorTrace;return t?{ends:t.ends.length,plays:t.plays.length,local:t.local.length,events:t.events.map(e=>({kind:e.kind,dwellMs:e.end===null?null:e.end-e.at,decoded:e.decoded,visibleSamples:e.visible.filter(x=>x.visible).length,totalSamples:e.visible.length,playingSamples:e.playingSamples})),trustedWheel:t.inputs.some(e=>e.type==='wheel'&&e.trusted),trustedFocus:t.inputs.some(e=>e.type==='focusin'&&e.trusted)}:null}),500)}catch{observations.directorFailure=null}observations.providerCounts=providerSnapshot();observations.diagnostics=await Promise.all(pages.map(p=>samplePage(p).catch(()=>({unavailable:true}))));observations.imageProofCounters??=observations.diagnostics[1]?.imageProofCounters??null;
 const viewerState=observations.diagnostics[1];observations.peerCardPredicatesAtFailure=viewerState?.domCounts?{timelinePresent:true,counts:viewerState.domCounts,allTypes:['clip','image','audio','transcript','commentary'].every(type=>viewerState.domCounts[type]>0),imageDecoded:viewerState.currentBoundCandidate??null,firstImage:viewerState.images?.items?.[0]??null}:viewerState?.timelinePresent===false?{timelinePresent:false,counts:null,allTypes:null,imageDecoded:null,firstImage:null}:null;
}
finally{
 observations.providerCounts=providerSnapshot();
 if(sampleTimer)clearInterval(sampleTimer);
 // Independent timeouts keep cleanup observable even after the acceptance deadline.
 const cleanup=async(name,work,ms)=>{let timer;try{return await Promise.race([Promise.resolve().then(work),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout; operation may still be in flight')),ms)})])}catch(e){errors.push(name+': '+String(e?.message||e));return undefined}finally{clearTimeout(timer)}};
 if(shaped&&pages[0]&&!pages[0].isClosed()){const result=await cleanup('shaper-cleanup',()=>pages[0].evaluate(()=>{const beforeRestore=__channelShaper?.snapshot();const afterRestore=__channelShaper?.restore();return {beforeRestore,afterRestore}}),3000);observations.shaperBeforeRestore=result?.beforeRestore;observations.shaperFinal=result?.afterRestore;checks.shaperCleanup=!!result?.afterRestore?.closed&&!!result?.afterRestore?.restored&&result.afterRestore.queuedBytes===0&&result.afterRestore.rateChanges<=1&&result.afterRestore.peakQueuedBytes<=8*1024*1024;}
 for(const p of pages)if(!p.isClosed())await cleanup('room-cleanup',()=>p.evaluate(()=>document.querySelector('#leave')?.click()),3000);
 for(const c of contexts)await cleanup('context-cleanup',()=>c.close(),5000);
 if(owner)audit=await cleanup('browser-cleanup',()=>owner.close(),15000);
 if(server)await cleanup('server-cleanup',()=>server.close(),5000);
 if(speechReviewQa){const leaked=!reviewGuard||requests.some(r=>r.transcripts?.some(t=>t.text.includes('Katarno')&&!(r.at>=reviewGuard.confirmationAt&&t.id===reviewGuard.id&&t.revision===1)));if(leaked){checks.speechReview=false;errors.push('unreviewed-synthetic-speech-in-ai-or-review-unknown')}if(observations.speechReview)observations.speechReview.finalAiObservationSettled=!leaked;}
 if(captionRetryQa){
  const settled=await cleanup('caption-response-settlement',async()=>{await Promise.all(retryResponseTasks);return true},5000);
  const times=requests.filter(r=>Number.isFinite(r.at)),origin=times[0]?.at;observations.retryRequestTiming={basis:'POST start-to-start; completion is browser-observed response finished',purposes:times.map(r=>r.purpose),startOffsetsMs:times.map(r=>r.at-origin),startSpacingMs:times.slice(1).map((r,i)=>r.at-times[i].at),completions:retryCompletions.map(r=>({purpose:r.purpose,status:r.status,offsetMs:origin===undefined?null:r.at-origin})),total:times.length};
  const first=requests.find(r=>r.purpose==='clip-caption');const count=first?requests.filter(r=>r.purpose==='clip-caption'&&r.clipId===first.clipId).length:null;
  if(observations.captionRetry)Object.assign(observations.captionRetry,{finalAttempts:count,responseObservationSettled:settled===true});
  if(settled!==true||count!==2){checks.captionRetry=false;errors.push('caption-final-attempt-audit-failed')}
 }
}
let after,unchanged=false;try{after=await hashes();unchanged=!!before&&JSON.stringify(before)===JSON.stringify(after)}catch{errors.push('input-hash-failed')}
if(directorMode)for(const key of ['initialVideo','longerBaseline','laterVideo','selectedImage']){const item=observations[key];if(item&&typeof item==='object')for(const field of ['clipId','manifestSha256','imageId','sha256','infoHash'])delete item[field]}
const report={shaped,directorMode,requireGesture,autoplayPolicy,captionQa,captionRetryQa,speechReviewQa,runLimitMs:runLimit,passed:!failure&&expected.every(k=>checks[k]===true)&&errors.length===0&&audit?.passed===true&&unchanged,checks,observations,failure,errors,inputsUnchanged:unchanged,before,after,audit,scope:shaped?'Generated fictional audio and canvas; one browser and one connected peer. Bounded test-only application-channel shaping, not an ISP capacity test. The recovered video is not independently attributed to fresh remote bytes after the rate change; post-restore empty queue reflects discard and cleanup, not loss-free draining. Separate remote-object testing covers delivery behavior. No real programme, live DeepSeek, separate network, long-session, or physical device.':'Generated fictional audio and canvas, one owned browser on one Mac; local model and deterministic local text-only commentary. Default full-app flow only; not a slow/fast shaping, long-session, real programme, live DeepSeek, separate network, or physical-device test. Opt-out and source cancellation are covered by separate tests.'+(directorMode?' Director observations do not expose internal reservation, busy or goodput accounting.':'')+(captionRetryQa?' One local caption generation was intentionally failed; no external AI provider was contacted.':'')+(speechReviewQa?' One synthetic repetitive result replaced a real post-inference worker result; model accuracy was not tested.':'')};
await writeFile(reportPath,JSON.stringify(report,null,2)+'\n',{mode:0o600});console.log(JSON.stringify({passed:report.passed,checks,failure,errors,inputsUnchanged:unchanged,normalCleanup:audit?.passed}));if(!report.passed)process.exitCode=1;

import {freshInvitation} from './fresh-invitation-browser.mjs';
import {openRoomSettings} from './room-settings-browser-controls.mjs';
import {OCR_RUNTIME} from '../ocr-assets.mjs';
import {readBrowserRenditionCode,allowedRenditionCodeRequest} from './rendition-browser-assets.mjs';
import {randomUUID} from 'node:crypto';
// REVIEW-ONLY driver. Root must pin the built checkout and browser and supply its
// sole-CFT preflight and input freeze. The owned-memory guard below is mandatory. Run once from apps/family-pilot; never runs providers.
// PILOT_BROWSER: absolute Chrome for Testing path; PILOT_VERSION: exact version;
// PILOT_REPORT: fresh absolute private JSON path. This is not family/device acceptance.
import assert from 'node:assert/strict';
import {getAndPlayVideo,openFeedPost} from './feed-page-browser-helpers.mjs';
import {randomBytes} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {createControlServer} from '../server.mjs';
import {PAGE_ASSETS} from '../photo-assets.mjs';
import {createLifecycleFence} from './owned-lifecycle-fence.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';
import {createOwnedMemorySampler} from './owned-process-memory.mjs';
import {createInviteResourceFence} from './invite-resource-fence.mjs';
import {settleFixtureCensus} from './invite-census-settle.mjs';
import {admitOwnedMemory} from './owned-memory-admission.mjs';
import {memoryAnomalyEvidence,pairedMemoryFailure,pairedEvidenceComplete,systemMemoryFailure,changedCensusFailure} from './audio-now-memory-diagnostics.mjs';

const renditionCode=await readBrowserRenditionCode();
const executablePath=process.env.PILOT_BROWSER,version=process.env.PILOT_VERSION,reportPath=process.env.PILOT_REPORT;
const legacyOnly=process.env.PILOT_LEGACY_ONLY==='1';
const fence=createLifecycleFence();
const runMs=450000,deadline=Date.now()+runMs,contexts=[],pages=[],checks={},observations={},errors=[],stages=[],screenshots=[];
let control,owned,audit,stage='preflight',host,viewer,source,lastCase,failure;
const sourceMessages=[],applicationPageErrors=[];
const safeSourceText=value=>String(value||'').replace(/(?:https?|wss?):\/\/[^\s)]+/gi,'[URL]').replace(/[A-Za-z0-9_-]{32,}/g,'[redacted]').replace(/[\r\n\t]+/g,' ').slice(0,300);
const sourceMessage=(kind,value)=>{if(sourceMessages.length<20)sourceMessages.push({kind,text:safeSourceText(value)})};
let sampler,samplerCreation,launchPromise,lateSamplerCleanup,lateBrowserCleanup,ticker,sampleInFlight=Promise.resolve(),nativeSampleInFlight=Promise.resolve(),resourceStop,resolveStop;
const stageTasks=new Set();
const trackStage=p=>{const settled=p.then(()=>{},()=>{});stageTasks.add(settled);settled.finally(()=>stageTasks.delete(settled));return p};
const waitStages=async()=>{while(stageTasks.size)await Promise.all([...stageTasks])};
const backgroundStopPromise=new Promise(resolve=>{resolveStop=resolve});
const resources={policy:{ledgerMaxBytes:3*1024**3,swapGrowthMaxBytes:256*1024**2,pressure:'normal at every observation',intervalMs:2000,maxRecords:240,accounting:'Two sequential complete identity-checked observed-owned census sums A and B, each guarded separately; not atomic or unique physical RAM. RSS is informational only. A and B lifetime peaks must be nonzero, and measured B peak must cover measured A current.'},preflight:null,provenance:null,samples:[],admission:null,stop:null,firstAnomaly:null,firstRawPeakAnomaly:null,fixtureTransitions:[]};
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
function scheduleSample(){if(resourceStop||!sampler||!owned||sampling||!fixtureFence.canTick())return;sampling=true;sampleInFlight=sampleOwned().finally(()=>{sampling=false});}
const fixtureFence=createInviteResourceFence({
 drain:()=>cleanupCap(Promise.all([sampleInFlight,nativeSampleInFlight]),10000),
 observe:async()=>{sampling=true;sampleInFlight=sampleOwned().finally(()=>{sampling=false});await cleanupCap(sampleInFlight,8000)},
 dispose:page=>cap(page.context().close(),10000),
 settle:({signal,observations})=>settleFixtureCensus({signal,observations,uid:process.getuid(),wait:ms=>new Promise(resolve=>setTimeout(resolve,ms)),read:async()=>{const label='fixture-settle-'+randomUUID();await cleanupCap(trackStage(owned.checkpoint(label)),1000);const matches=owned.audit.snapshots.filter(x=>x.label===label);if(matches.length!==1||!Array.isArray(matches[0].pids))throw Error('fixture census unavailable');const byPid=new Map();for(const x of owned.audit.observed){if(!x||byPid.has(x.pid))throw Error('fixture census unavailable');byPid.set(x.pid,x)}return matches[0].pids.map(pid=>byPid.get(pid))}}),
 failed:()=>!!resourceStop,
 record:transition=>{if(resources.fixtureTransitions.length<100)resources.fixtureTransitions.push(transition);else failResource('fixture transition record limit reached')},
 now:()=>performance.now()
});

const title=`Same End Generated Audio ${Date.now()}`;
const remaining=()=>Math.max(1,deadline-Date.now());
const cap=(p,ms=remaining())=>{let timer;return Promise.race([p,backgroundStopPromise.then(stop=>{throw Error('resource stop: '+stop.reason)}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('stage deadline')),Math.min(ms,remaining()))})]).finally(()=>clearTimeout(timer))};
const cleanupCap=(p,ms=8000)=>{let timer;return Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('cleanup deadline')),ms)})]).finally(()=>clearTimeout(timer))};
const mark=name=>{stage=name;stages.push({name,atMs:runMs-remaining()});console.log(JSON.stringify({stage:name,elapsedMs:runMs-remaining()}))};
const wait=(page,fn,arg=null,ms=30000)=>cap(page.waitForFunction(fn,arg,{timeout:Math.min(ms,remaining()),polling:100}),ms);
const ready=(page,count=1)=>wait(page,n=>document.querySelector('#chat-status')?.textContent.startsWith(n+' chat connection')&&!document.querySelector('#chat-send')?.disabled,count,30000);
const waitMs=ms=>cap(new Promise(resolve=>setTimeout(resolve,ms)),ms+1000);
const task=async fn=>cap(trackStage(Promise.resolve().then(fn)));
const check=async(name,fn)=>{mark(name);await task(fn);checks[name]=true};
const screenshot=async(page,selector,name)=>{
 const target=page.locator(selector);assert(await target.isVisible());
 const fields=target.locator('#invite-input,#invite-output,#room-link-manual');
 for(let i=0;i<await fields.count();i++)assert.equal(await fields.nth(i).isVisible(),false,'invitation fields must be hidden before capture');
 const bytes=await cap(target.screenshot({type:'png',animations:'disabled',mask:[fields],maskColor:'#222',timeout:10000}),12000);
 const path=reportPath+'.'+name+'.png';await cap(writeFile(path,bytes,{mode:0o600,flag:'wx'}),5000);screenshots.push({name,path});
};
const viewportScreenshot=async(page,name)=>{
 const previous=await page.evaluate(()=>({x:scrollX,y:scrollY}));
 try{
  await page.evaluate(()=>window.scrollTo({top:0,left:0,behavior:'instant'}));
  await wait(page,()=>scrollY===0,null,5000);assert.equal(page.viewportSize()?.width,390,'phone viewport required');
  const fields=page.locator('#invite-input,#invite-output,#room-link-manual');
  for(let i=0;i<await fields.count();i++)assert.equal(await fields.nth(i).isVisible(),false,'invitation field must not be visible in viewport capture');
  const bytes=await cap(page.screenshot({type:'png',animations:'disabled',mask:[fields],maskColor:'#222',timeout:10000}),12000);
  const path=reportPath+'.'+name+'.png';await cap(writeFile(path,bytes,{mode:0o600,flag:'wx'}),5000);screenshots.push({name,path});
 }finally{await page.evaluate(({x,y})=>window.scrollTo({left:x,top:y,behavior:'instant'}),previous)}
};
const proveTone=async(page,id)=>{
 const before=await page.locator('#'+id).evaluate(e=>e.currentTime);await wait(page,({id,before})=>{const e=document.getElementById(id);return e&&!e.paused&&!e.muted&&e.currentTime>before+.5},{id,before},12000);await waitMs(800);
 const evidence=await page.evaluate(id=>{const p=audioNowProbe,s=p.samples.slice(-20).filter(x=>{const m=x.media.find(y=>y?.id===id),t=x.tone[id];return m&&!m.paused&&!m.muted&&t&&t.rms>.001&&Math.abs(t.peakHz-440)<25});return {toneSamples:s.length,maxRms:Math.max(0,...s.map(x=>x.tone[id].rms)),context:p.ctx?.state,analyserError:!!p.analyserError}},id);
 assert(evidence.context==='running'&&!evidence.analyserError&&evidence.toneSamples>=3);return evidence;
};
// Current rooms expose live picture sound on the visible picture player. A click
// on its own sound control supplies the gesture for the observational analyser.
const enableLiveSound=async page=>{
 await cap(page.locator('#room-live-player').waitFor({state:'visible',timeout:65000}),65000);
 const sound=page.locator('#room-live-sound');await cap(sound.waitFor({state:'visible',timeout:15000}),15000);
 if(await sound.getAttribute('aria-pressed')!=='true')await cap(sound.click(),15000);
 const play=page.locator('#room-live-play');if(await play.isVisible())await cap(play.click(),15000);
 await wait(page,()=>{const v=document.querySelector('#room-live-video');return v&&!v.paused&&!v.muted&&v.readyState>=2&&v.currentTime>0&&v.videoWidth>0&&v.getVideoPlaybackQuality().totalVideoFrames>2},null,65000);
 return proveTone(page,'room-live-video');
};
const clipControlEvidence=(page,id)=>page.evaluate(id=>{
 const row=[...document.querySelectorAll('#room-timeline > li[data-entry-type=clip]')].find(e=>e.dataset.clipId===id);
 const state=action=>{const e=row?.querySelector(`[data-action="${action}"]`);return e?{hidden:e.hidden,disabled:e.getAttribute('aria-disabled'),visible:!!e.getClientRects().length,text:e.textContent?.slice(0,80)}:null};
 return row?{postFormat:row.dataset.postFormat??null,readiness:row.dataset.readiness??null,local:row.dataset.local??null,cardHidden:row.hidden,get:state('get'),play:state('play')}:null;
},id);
const trace=page=>page.evaluate(()=>{
 const p=window.audioNowProbe;const media=id=>{const e=document.getElementById(id),b=[];if(!e)return null;for(let i=0;i<e.buffered.length;i++)b.push([e.buffered.start(i),e.buffered.end(i)]);return {id,time:e.currentTime,duration:Number.isFinite(e.duration)?e.duration:null,paused:e.paused,muted:e.muted,ended:e.ended,ready:e.readyState,buffered:b}};
 return {media:['programme-live-audio','clip-player','clip-audio-player'].map(media),status:document.querySelector('#programme-state')?.textContent?.slice(0,120),chatReady:!document.querySelector('#chat-send')?.disabled,headCount:p?.validHeads.length??0,receivedBinary:p?.receivedBinary??0,latestHead:p?.validHeads.at(-1)?{epoch:p.validHeads.at(-1).epochId,state:p.validHeads.at(-1).state,sequence:p.validHeads.at(-1).sequence}:null,verifiedAppendCount:p?.verifiedAppendCount??0,sockets:p?.sockets.map(x=>x.readyState)??[],story:window.sameEndPilotTest?.storyState?.()??null,connectionNote:document.querySelector('#moments-connection')?.textContent?.slice(0,180),momentNote:document.querySelector('#moments-status')?.textContent?.slice(0,180),chatNote:document.querySelector('#chat-status')?.textContent?.slice(0,180),connections:p?.pcs.map(x=>({kind:x.kind,state:x.pc.connectionState}))??[],captureCount:p?.captures.length??0,policySamples:p?.policySamples??[],policyTraceError:p?.policyTraceError??false,chatFrames:p?.chatFrames??[],chatCloses:p?.chatCloses??[],chatCloseRequests:p?.chatCloseRequests??[],events:p?.events.slice(-30)??[]};
});
try{
 assert(executablePath?.startsWith('/')&&version&&reportPath?.startsWith('/'),'absolute browser and report paths plus exact browser version required');
 mark('resource-preflight');
 samplerCreation=createOwnedMemorySampler();try{sampler=await cap(samplerCreation,20000)}catch(error){lateSamplerCleanup=samplerCreation.then(async x=>{try{await x.close();return true}finally{resources.provenance=x.provenance()}}).catch(()=>false);failResource('memory sampler setup unavailable or timed out');throw error}
 resources.provenance=sampler.provenance();try{resources.preflight=await cap(sampler.system(),6000)}catch(error){failResource('system preflight unavailable or timed out');throw error}
 const preflightFailure=systemFailure(resources.preflight)||systemFailure(resources.preflight?.laterSample);if(preflightFailure){failResource(preflightFailure);throw Error('resource stop: '+preflightFailure)}
 mark('prepare');
 const verifier=await build({stdin:{contents:"import {verifyAudioHead} from './src/live-audio-contract';window.__verifyAudioNow=verifyAudioHead",resolveDir:process.cwd(),sourcefile:'audio-now-verifier.ts',loader:'ts'},bundle:true,format:'iife',platform:'browser',write:false});
 // Keep the generated fixture in memory even if the operator has a state-file setting.
 delete process.env.PILOT_STATE_FILE;
 control=createControlServer({testMode:true,maxPeers:8,iceServers:[]});
 const listening=new Promise((resolve,reject)=>{control.server.once('error',reject);control.server.listen(0,'127.0.0.1',resolve)});trackStage(listening);await cap(listening,15000);
 const base=`http://127.0.0.1:${control.server.address().port}/`,origin=new URL(base).origin;
 launchPromise=launchOwnedBrowser({executablePath,version,label:'invite-entry-native',runtimeAsyncCensus:true,autoplayPolicy:'document-user-activation-required',args:[`--auto-select-tab-capture-source-by-title=${title}`,'--disable-background-timer-throttling','--disable-renderer-backgrounding']});
 try{owned=await cap(launchPromise,45000)}catch(error){lateBrowserCleanup=launchPromise.then(x=>x.close()).then(a=>!!a?.passed,()=>false);throw error}
 mark('owned-resource-initial');
 const trackNative=p=>{nativeSampleInFlight=p.then(()=>{},()=>{});return p};
 const admissionPromise=admitOwnedMemory({sample:()=>trackNative(sampler.sample(owned)),system:()=>trackNative(sampler.system()),evidence:value=>memoryAnomalyEvidence(value,{stage,reason:'startup admission attempt',uid:process.getuid()}),checkSystem:reading=>systemFailure(reading)||systemFailure(reading?.laterSample),checkChanged:(value,snapshot)=>changedCensusFailure(value,snapshot,{ledgerMaxBytes:resources.policy.ledgerMaxBytes,swapGrowthMaxBytes:resources.policy.swapGrowthMaxBytes,preflight:resources.preflight}),checkValue:(value,snapshot)=>!pairedEvidenceComplete(snapshot)?'paired resource evidence incomplete or exceeds bound':pairedMemoryFailure(value,{ledgerMaxBytes:resources.policy.ledgerMaxBytes,swapGrowthMaxBytes:resources.policy.swapGrowthMaxBytes,preflight:resources.preflight})});
 trackStage(admissionPromise);const admission=await cap(admissionPromise,6000);const {value:admittedValue,...admissionEvidence}=admission;resources.admission=admissionEvidence;
 if(!admission.accepted){failResource('startup admission: '+admission.reason,admittedValue);throw Error('resource stop: '+resourceStop.reason)}
 sampling=true;sampleInFlight=sampleOwned(admittedValue).finally(()=>{sampling=false});await cap(sampleInFlight,8000);if(resourceStop)throw Error('resource stop: '+resourceStop.reason);
 ticker=setInterval(scheduleSample,2000);
 async function createPage(viewerMode, url=base, holdAuth=false, faultAuth=false, observeFirstClip=false){
  const ctx=await fence.acquire(()=>owned.browser.newContext({viewport:viewerMode?{width:390,height:844}:{width:1200,height:900}}),context=>context.close());contexts.push(ctx);
  if(observeFirstClip)await ctx.addInitScript(()=>{
   const p=window.firstClipProbe={cardAt:null,firstId:null,ready:null,firstPlayingAt:null,playRequestedAt:null,playingEvents:0,earlyFrames:0,hiddenAtCard:null,hiddenAtReady:null,focusAtReady:null,trustedActions:[],actionOverflow:0};
   for(const type of ['pointerdown','click','keydown','wheel'])document.addEventListener(type,e=>{if(!e.isTrusted)return;const entry={type,target:e.target?.closest?.('#room-live-sound')?'live-sound':e.target?.closest?.('button[data-action=play]')?'play-video':'other'};if(type==='click'&&entry.target==='play-video')p.playRequestedAt=performance.now();if(p.trustedActions.length<40)p.trustedActions.push(entry);else p.actionOverflow++},{capture:true,passive:true});
   document.addEventListener('DOMContentLoaded',()=>{
    const scan=()=>{const row=document.querySelector('#room-timeline > li[data-entry-type="clip"]');if(row&&p.cardAt===null){p.cardAt=performance.now();p.firstId=row.dataset.clipId||null;p.hiddenAtCard=document.hidden}
     const v=document.querySelector('#clip-player'),owner=v?.closest('li[data-entry-type="clip"]'),rect=v?.getBoundingClientRect();if(v&&!v.paused&&v.currentTime>0){p.earlyFrames=Math.max(p.earlyFrames,v.getVideoPlaybackQuality().totalVideoFrames)}
     if(!p.ready&&!document.hidden&&document.hasFocus()&&p.cardAt!==null&&p.firstId&&owner?.dataset.clipId===p.firstId&&!v.paused&&v.currentTime>.5&&v.getVideoPlaybackQuality().totalVideoFrames>=5&&rect&&rect.width>0&&rect.height>0&&rect.top>=0&&rect.bottom<=innerHeight){p.ready={at:performance.now(),time:v.currentTime,muted:v.muted,frames:v.getVideoPlaybackQuality().totalVideoFrames,rect:{top:rect.top,bottom:rect.bottom,width:rect.width,height:rect.height},viewportHeight:innerHeight};p.hiddenAtReady=document.hidden;p.focusAtReady=document.hasFocus()}}
    const observer=new MutationObserver(scan);observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['class','hidden']});setInterval(scan,100);scan();
    document.addEventListener('playing',event=>{if(event.target?.id==='clip-player'){p.playingEvents++;if(p.firstPlayingAt===null)p.firstPlayingAt=performance.now()}},true);
   },{once:true});
  });
  await ctx.addInitScript({content:verifier.outputFiles[0].text});
  await ctx.addInitScript(({holdAuth,faultAuth})=>{
   const p=window.audioNowProbe={captures:[],sockets:[],pcs:[],validHeads:[],validHeadEvents:[],validHeadCount:0,invalidHeads:0,receivedBinary:0,verifiedAppends:[],verifiedAppendCount:0,coordinatorBinary:0,coordinatorMediaFrames:0,events:[],samples:[],policySamples:[],nextPolicySample:0,chatFrames:[],chatCloses:[],chatCloseRequests:[],nextChannel:0,analysers:{},ctx:null,expected:null};
   const bounded=(arr,x,max=1500)=>{arr.push(x);if(arr.length>max)arr.shift()};
   const display=navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
   navigator.mediaDevices.getDisplayMedia=async options=>{const stream=await display(options);p.captures.push(stream);return stream};
   navigator.mediaDevices.getUserMedia=async()=>{throw Error('Microphone unavailable in generated fixture')};
   const NativeWS=WebSocket,wsSend=NativeWS.prototype.send;const auth=p.auth={attempts:0,sent:0,held:false,dropped:0,injectedClose:0,serverErrors:0};let pendingAuth;
   p.releaseAuth=()=>{if(!pendingAuth)return;const {socket,data}=pendingAuth;pendingAuth=null;auth.held=false;if(socket.readyState===NativeWS.OPEN){auth.sent++;Reflect.apply(wsSend,socket,[data])}else auth.dropped++};
   NativeWS.prototype.send=function(data){
    if(typeof data!=='string')p.coordinatorBinary++;else if(/live-audio-head|clip-card|clip-audio-asset-card/.test(data))p.coordinatorMediaFrames++;
    let isAuth=false;if(typeof data==='string')try{isAuth=JSON.parse(data)?.type==='auth'}catch{}
    if(isAuth){auth.attempts++;if(holdAuth&&auth.attempts===1){auth.held=true;pendingAuth={socket:this,data};return}if(faultAuth&&auth.attempts===1){auth.injectedClose++;this.close(4001,'Generated transport fault');return}auth.sent++}
    return Reflect.apply(wsSend,this,[data]);
   };
   window.WebSocket=new Proxy(NativeWS,{construct(target,args,newTarget){const ws=Reflect.construct(target,args,newTarget);p.sockets.push(ws);ws.addEventListener('message',event=>{if(typeof event.data==='string')try{if(JSON.parse(event.data)?.type==='error')auth.serverErrors++}catch{}});return ws}});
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
   const ids=['room-live-video','programme-live-audio','clip-player','clip-audio-player'];
   const snapshot=()=>ids.map(id=>{const e=document.getElementById(id);return e?{id,paused:e.paused,muted:e.muted,ended:e.ended,time:e.currentTime,ready:e.readyState}:null});
   for(const event of ['play','playing','pause','ended','waiting','canplay'])document.addEventListener(event,e=>{if(ids.includes(e.target?.id))bounded(p.events,{type:event,id:e.target.id,at:performance.now(),media:snapshot()})},true);
   // Observational tap: normal native element remains connected to the audible output.
   document.addEventListener('click',e=>{if(e.target?.id!=='room-live-sound'||p.ctx)return;try{p.ctx=new AudioContext();for(const id of ['room-live-video']){const element=document.getElementById(id),node=p.ctx.createMediaElementSource(element),analyser=p.ctx.createAnalyser();analyser.fftSize=4096;node.connect(analyser);analyser.connect(p.ctx.destination);p.analysers[id]=analyser}void p.ctx.resume()}catch{p.analyserError=true}},true);
   setInterval(()=>{if(!p.ctx)return;
    if(performance.now()>=p.nextPolicySample){p.nextPolicySample=performance.now()+1000;try{const h=window.sameEndPilotTest?.sharedLinkState?.(),a=document.getElementById('programme-live-audio');if(h){const last=a?.buffered.length?a.buffered.end(a.buffered.length-1):null;bounded(p.policySamples,{at:performance.now(),hidden:h.hidden,policy:h.policy,directorWaiting:h.directorWaiting,viewer:h.viewer,programme:{intent:h.programme.intent,owner:h.programme.owner,pending:h.programme.pending,blocked:h.programme.blocked,positionExpired:h.programme.live.positionExpired},audio:{paused:a?.paused,time:a?.currentTime,bufferSeconds:last===null?null:Math.max(0,last-a.currentTime)},cards:h.clipRoom.cards.slice(-3).map(c=>({clipId:c.clipId,validNow:c.validNow,memoryComplete:c.memory?.complete??false,diskIndexed:c.disk?.indexed??false,freshAvailabilityClaims:c.freshAvailabilityClaims}))},240)}}catch{p.policyTraceError=true}}
    const list=snapshot();let active=0;for(const x of list)if(x&&!x.paused&&!x.muted&&!x.ended)active++;const tone={};for(const id of ids){const a=p.analysers[id];if(!a)continue;const wave=new Float32Array(a.fftSize),spectrum=new Float32Array(a.frequencyBinCount);a.getFloatTimeDomainData(wave);a.getFloatFrequencyData(spectrum);let sum=0,best=-Infinity,bin=0;for(const x of wave)sum+=x*x;for(let i=1;i<spectrum.length;i++)if(spectrum[i]>best){best=spectrum[i];bin=i}tone[id]={rms:Math.sqrt(sum/wave.length),peakHz:bin*p.ctx.sampleRate/a.fftSize}}bounded(p.samples,{at:performance.now(),active,media:list,tone},1800)},100);
  },{holdAuth,faultAuth});
  const page=await ctx.newPage();pages.push(page);lastCase=page;
  page.on('pageerror',error=>{errors.push('application page error');if(applicationPageErrors.length<10)applicationPageErrors.push({stage,name:error?.name||'Error',message:safeSourceText(error?.message),stack:safeSourceText(error?.stack)})});
  // Short page links do not contain the signing source. Observe it from the real page coordinator response.
  page.on('response',async response=>{try{const req=response.request();if(new URL(response.url()).pathname!=='/api/page'||req.method()!=='POST'||!['open','viewer'].includes(req.postDataJSON()?.action)||!response.ok())return;const data=await response.json();if(typeof data.roomId==='string'&&typeof data.sourceKey==='string')await page.evaluate(({room,source})=>{audioNowProbe.expected={room,source}},{room:data.roomId,source:data.sourceKey})}catch{}});
  const allowedGet=new Set(['/','/app.js','/api/config','/api/directory',...Object.keys(PAGE_ASSETS)]);
  await page.route('**/*',async route=>{const request=route.request(),u=new URL(request.url());if(allowedRenditionCodeRequest(renditionCode,origin,request.url(),request.method(),request.postData()))return route.continue();if(['http:','https:'].includes(u.protocol)&&u.origin!==origin){errors.push('external HTTP request blocked');return route.abort()}if(request.method()==='GET'&&u.origin===origin&&!allowedGet.has(u.pathname)&&!(u.pathname===OCR_RUNTIME.engine&&!u.search&&!u.hash)){errors.push('unexpected HTTP read blocked: '+u.pathname);return route.abort()}if(u.pathname==='/api/commentary'){errors.push('provider request blocked');return route.abort()}if(request.method()!=='GET'&&!['/api/rooms','/api/socket-ticket','/api/directory'].includes(u.pathname)){let pageAction='';try{pageAction=JSON.parse(request.postData()||'{}').action}catch{}if(u.pathname!=='/api/page'||!['challenge','open','publish','viewer','head'].includes(pageAction)){errors.push('unexpected HTTP mutation blocked: '+u.pathname);return route.abort()}}if((request.postData()||'').length>16384){errors.push('oversized HTTP body blocked');return route.abort()}return route.continue()});
  await cap(page.goto(url),15000);return page;
 }
 async function closeCase(page){
  if(!page.isClosed())await cap(page.evaluate(()=>audioNowProbe.releaseAuth()),3000);
  if(!page.isClosed()){
   const evidence=await cap(page.evaluate(()=>({binary:audioNowProbe.coordinatorBinary,mediaFrames:audioNowProbe.coordinatorMediaFrames})),3000);
   if(evidence.binary||evidence.mediaFrames)errors.push('programme media or card metadata reached coordinator');
  }
  try{await fixtureFence.close(page)}catch(error){failResource('fixture resource fence failed');throw error}
 }
 if(!legacyOnly){
 mark('host-setup');host=await task(()=>createPage(false));await wait(host,()=>!document.querySelector('#start-chat')?.disabled,null,15000);
 await host.getByText('Hosting settings',{exact:true}).click();for(const id of ['entry-transcript','entry-commentary','entry-captions','entry-score','entry-cloud'])await host.uncheck('#'+id);
 await host.click('#start-chat');await wait(host,()=>!!document.querySelector('#invite-output')?.value,null,15000);
 let invite=await host.locator('#invite-output').inputValue();mark('host-created');
 await openRoomSettings(host);await host.click('#clip-ai-options > summary');for(const id of ['transcript-opt-in','commentary-opt-in','clip-caption-opt-in'])await host.uncheck('#'+id);
 assert(await host.evaluate(()=>['transcript-opt-in','commentary-opt-in','clip-caption-opt-in'].every(id=>!document.getElementById(id).checked)));mark('ai-options-disabled');
 // Serve only this generated fixture from an exact intercepted same-origin URL.
 // A new document receives these response headers, not the app document's CSP.
 const fixturePath='/__same_end_generated_capture_fixture',fixtureUrl=new URL(fixturePath,base).href;
 const fixtureHtml=`<!doctype html><title>${title}</title><canvas width="640" height="360"></canvas><button>Start generated tone</button><script>const c=document.querySelector('canvas').getContext('2d');let n=0;function draw(){c.fillStyle='#143b2e';c.fillRect(0,0,640,360);c.fillStyle='#ffd658';c.fillRect((n++*9)%560,130,80,80);requestAnimationFrame(draw)}draw();document.querySelector('button').onclick=async e=>{window.fixtureClickTrusted=e.isTrusted;window.fixtureAudio=new AudioContext();const o=fixtureAudio.createOscillator(),g=fixtureAudio.createGain();o.frequency.value=440;g.gain.value=.16;o.connect(g).connect(fixtureAudio.destination);o.start();await fixtureAudio.resume()};<\/script>`;
 mark('source-navigating');source=await task(()=>contexts[0].newPage());
 source.on('console',message=>{if(['warning','error'].includes(message.type()))sourceMessage('console-'+message.type(),message.text())});
 source.on('pageerror',error=>sourceMessage('pageerror',error.message));
 await source.route(fixtureUrl,route=>route.fulfill({status:200,contentType:'text/html',headers:{'cache-control':'no-store'},body:fixtureHtml}));
 const response=await cap(source.goto(fixtureUrl),15000);assert(response&&response.status()===200,'fixture navigation failed');
 const headers=await response.allHeaders();assert(!headers['content-security-policy'],'generated fixture must not inherit the application CSP');
 const fixture=await source.evaluate(()=>({sourceUrl:location.origin+location.pathname,title:document.title,button:!!document.querySelector('button'),handler:typeof document.querySelector('button')?.onclick}));
 assert.equal(fixture.sourceUrl,fixtureUrl);assert.equal(fixture.title,title);assert(fixture.button&&fixture.handler==='function');
 observations.sourceSetup={sourceUrl:'[local-origin]'+fixturePath,title:fixture.title,responseStatus:response.status(),contentSecurityPolicy:headers['content-security-policy']??null};mark('source-navigated');
 mark('source-starting');await source.click('button');await wait(source,()=>window.fixtureAudio?.state==='running',null,10000);
 const sound=await source.evaluate(()=>({audioRunning:window.fixtureAudio?.state==='running',trustedClick:window.fixtureClickTrusted===true}));assert(sound.audioRunning&&sound.trustedClick);Object.assign(observations.sourceSetup,sound);mark('source-sound-ready');
 mark('capture-entry');await host.bringToFront();await host.click('#moments-start');await wait(host,()=>audioNowProbe.captures.length===1&&audioNowProbe.captures[0].getVideoTracks().some(t=>t.readyState==='live')&&audioNowProbe.captures[0].getAudioTracks().some(t=>t.readyState==='live'),null,30000);const captureResolvedWall=Date.now();mark('capture-resolved');
 async function heldPage(){
  invite=await task(()=>freshInvitation(host));
  const page=await task(()=>createPage(true,invite,true));
  await wait(page,()=>document.querySelector('#tune-in')?.dataset.state==='joining'&&document.body.classList.contains('tuning-in'),null,10000);
  await wait(page,()=>audioNowProbe.auth.attempts===1&&audioNowProbe.auth.held&&audioNowProbe.auth.sent===0,null,5000);
  assert(await page.locator('#tune-in').isVisible());
  const accessibility=await page.evaluate(()=>({focus:document.activeElement?.id,modal:document.querySelector('#tune-in').getAttribute('aria-modal'),others:[...document.body.children].filter(n=>n instanceof HTMLElement&&n.id!=='tune-in').every(n=>n.inert)}));
  assert.deepEqual(accessibility,{focus:'tune-in-title',modal:'true',others:true});return page;
 }
 await check('cancel-and-escape',async()=>{
  for(const kind of ['button','escape']){
   const page=await heldPage();
   if(kind==='button'){await screenshot(page,'#tune-in','tuning-phone');await page.setViewportSize({width:1280,height:900});await screenshot(page,'#tune-in','tuning-desktop');await page.setViewportSize({width:390,height:844});}
   if(kind==='button')await page.click('#tune-in-cancel');else await page.keyboard.press('Escape');
   await wait(page,()=>!document.body.classList.contains('tuning-in')&&document.querySelector('#tune-in').classList.contains('hidden'),null,10000);
   await wait(page,()=>document.activeElement===document.querySelector('#join')&&!document.querySelector('#join').disabled&&[...document.body.children].filter(n=>n instanceof HTMLElement&&n.id!=='tune-in').every(n=>!n.inert),null,10000);
   const after=await page.evaluate(()=>({focus:document.activeElement?.id,joinEnabled:!document.querySelector('#join').disabled,others:[...document.body.children].filter(n=>n instanceof HTMLElement&&n.id!=='tune-in').every(n=>!n.inert)}));
   assert(after.focus==='join'&&after.joinEnabled&&after.others,'cancel must restore enabled Join focus and underlying controls');
   await page.evaluate(()=>audioNowProbe.releaseAuth());await waitMs(1000);assert.equal(await page.locator('#tune-in').isVisible(),false);assert.deepEqual(await page.evaluate(()=>({attempts:audioNowProbe.auth.attempts,sent:audioNowProbe.auth.sent})),{attempts:1,sent:0});await closeCase(page);
  }
  observations.cancellation={button:true,escape:true,focusAndInertRestored:true};
 });
 // Run before the first capture completes: two real phone contexts share the
 // same real source. Each viewer chooses its own feed video with the visible Play control.
 await check('first-video-and-reader-intent',async()=>{
  invite=await task(()=>freshInvitation(host));
  viewer=await task(()=>createPage(true,invite,false,false,true));await ready(viewer);
  assert.equal(await viewer.evaluate(()=>audioNowProbe.auth.sent),1);
  const reader=await task(()=>createPage(true,base,true,false,true));await wait(reader,()=>!document.querySelector('#join')?.disabled,null,15000);
  invite=await task(()=>freshInvitation(host));
  await reader.fill('#invite-input',invite);await reader.click('#join');
  await wait(reader,()=>document.querySelector('#tune-in')?.dataset.state==='joining'&&audioNowProbe.auth.held&&audioNowProbe.auth.sent===0,null,5000);
  assert(await reader.locator('#tune-in').isVisible(),'pasted invitation must visibly tune in while real auth is held');
  assert.equal(await reader.evaluate(()=>location.hash),'');await reader.evaluate(()=>audioNowProbe.releaseAuth());
  await Promise.all([ready(host,2),ready(viewer,2),ready(reader,2)]);
  assert.equal(await reader.evaluate(()=>location.hash),'');assert.equal(await reader.locator('#tune-in').isVisible(),false);
  const baseline=await reader.evaluate(()=>({cardAlreadyPresent:firstClipProbe.cardAt!==null,elapsedMs:Date.now()}));
  const hostHasClip=await host.evaluate(()=>!!document.querySelector('li[data-entry-type="clip"]'));observations.firstVideoReaderDiagnostic={baseline,hostHasClip,captureElapsedMs:Date.now()-captureResolvedWall};
  assert(!hostHasClip&&!baseline.cardAlreadyPresent&&Date.now()-captureResolvedWall<28000,'reader setup missed first-clip baseline');
  await reader.bringToFront();await wait(reader,()=>document.visibilityState==='visible'&&document.hasFocus(),null,5000);
  observations.firstVideoReaderDiagnostic.intentCase='typing-last; trusted wheel first, then composer click and typing; does not assess wheel-last centre reading';
  await reader.evaluate(()=>{window.readerInputEvidence={wheel:0,focus:0};addEventListener('wheel',e=>{if(e.isTrusted)readerInputEvidence.wheel++},{capture:true,passive:true});document.addEventListener('focusin',e=>{if(e.isTrusted&&e.target?.id==='chat-text')readerInputEvidence.focus++},true)});
  // Establish a real reading scroll first. No programmatic scroll or synthetic
  // input: the later trusted composer edit intentionally becomes the last intent.
  const y=await reader.evaluate(()=>scrollY);observations.firstVideoReaderDiagnostic.wheelStart={scrollY:y};assert(Math.abs(y)<2,'wheel-first case must start at the top');
  await reader.mouse.move(180,200);await reader.mouse.wheel(0,240);
  await wait(reader,prior=>readerInputEvidence.wheel>0&&scrollY>prior+1,y,5000);
  observations.firstVideoReaderDiagnostic.wheelAfter=await reader.evaluate(()=>({scrollY,wheel:readerInputEvidence.wheel,hidden:document.hidden,hasFocus:document.hasFocus()}));
  const wheelSettlement=[];let wheelStable=0;
  for(let i=0;i<26;i++){
   const x=await reader.evaluate(()=>({at:performance.now(),scrollY,wheel:readerInputEvidence.wheel,cardAt:firstClipProbe.cardAt}));wheelSettlement.push(x);
   const previous=wheelSettlement.at(-2);wheelStable=previous&&Math.abs(x.scrollY-previous.scrollY)<1?wheelStable+1:0;
   observations.firstVideoReaderDiagnostic.wheelSettlement={samples:[...wheelSettlement],stableIntervals:wheelStable};
   if(wheelStable>=3||x.cardAt!==null)break;await waitMs(110);
  }
  assert(wheelStable>=3&&wheelSettlement.length>=4&&wheelSettlement.at(-1).at-wheelSettlement.at(-4).at>=300&&wheelSettlement.at(-1).cardAt===null,'trusted wheel scroll did not settle before typing');
  await reader.locator('#chat-text').click();await reader.locator('#chat-text').fill('Reading this private room');await reader.keyboard.press('End');
  // Wait for three consecutive 100ms intervals with stable native composer
  // geometry, window position, caret and focus. Retain every bounded sample.
  const settled=[];let stable=0;
  for(let i=0;i<26;i++){
   const x=await reader.evaluate(()=>{const e=document.querySelector('#chat-text'),r=e.getBoundingClientRect();return {at:performance.now(),focused:document.activeElement===e,selectionStart:e.selectionStart,selectionEnd:e.selectionEnd,top:r.top,bottom:r.bottom,scrollY,hidden:document.hidden,visibility:document.visibilityState,hasFocus:document.hasFocus(),wheel:readerInputEvidence.wheel,focus:readerInputEvidence.focus,playing:firstClipProbe.playingEvents,cardAt:firstClipProbe.cardAt}});
   settled.push(x);observations.firstVideoReaderDiagnostic.typingSettlement={samples:[...settled],stableIntervals:stable};
   const previous=settled.at(-2);stable=previous&&x.focused&&previous.focused&&x.selectionStart===previous.selectionStart&&x.selectionEnd===previous.selectionEnd&&Math.abs(x.top-previous.top)<1&&Math.abs(x.bottom-previous.bottom)<1&&Math.abs(x.scrollY-previous.scrollY)<1?stable+1:0;
   observations.firstVideoReaderDiagnostic.typingSettlement.stableIntervals=stable;
   if(stable>=3||x.cardAt!==null)break;await waitMs(110);
  }
  const before=settled.at(-1);observations.firstVideoReaderDiagnostic.before=before;observations.firstVideoReaderDiagnostic.captureElapsedAtBaselineMs=Date.now()-captureResolvedWall;
  assert(stable>=3&&settled.length>=4&&before.at-settled.at(-4).at>=300,'composer did not settle for three 100ms intervals');
  assert(Date.now()-captureResolvedWall<28000,'typing-last baseline missed the pre-card setup window');
  assert(before.visibility==='visible'&&!before.hidden&&before.hasFocus&&before.focused&&before.focus>0&&before.wheel>0&&before.cardAt===null&&before.playing===0,'foreground typing-last intent must precede the first card');
  // Reader remains foreground continuously through the real first card and the
  // two-second observation; do not switch away or inject further user input.
  await wait(reader,()=>firstClipProbe.cardAt!==null,null,65000);
  const readerState=()=>{const e=document.querySelector('#chat-text'),r=e.getBoundingClientRect(),v=document.querySelector('#clip-player'),p=firstClipProbe;return {at:performance.now(),focused:document.activeElement===e,selectionStart:e.selectionStart,selectionEnd:e.selectionEnd,top:r.top,bottom:r.bottom,scrollY,hidden:document.hidden,visibility:document.visibilityState,hasFocus:document.hasFocus(),playingEvents:p.playingEvents,firstPlayingAt:p.firstPlayingAt,videoPaused:v.paused,firstCardObserved:p.cardAt!==null}};
  const foregroundBefore=await reader.evaluate(readerState);observations.firstVideoReaderDiagnostic.foregroundBefore=foregroundBefore;
  assert(foregroundBefore.visibility==='visible'&&!foregroundBefore.hidden&&foregroundBefore.hasFocus&&foregroundBefore.focused&&foregroundBefore.firstCardObserved&&foregroundBefore.playingEvents===0&&foregroundBefore.videoPaused,'reader must remain visible and focused without autoplay before the observation');
  assert(foregroundBefore.selectionStart===before.selectionStart&&foregroundBefore.selectionEnd===before.selectionEnd&&Math.abs(foregroundBefore.top-before.top)<8,'reader caret or position moved before foreground observation');
  await waitMs(2100);const after=await reader.evaluate(readerState);observations.firstVideoReaderDiagnostic.after=after;
  assert(after.at-foregroundBefore.at>=2000,'foreground observation was shorter than two seconds');
  assert(after.visibility==='visible'&&!after.hidden&&after.hasFocus&&after.focused&&after.selectionStart===foregroundBefore.selectionStart&&after.selectionEnd===foregroundBefore.selectionEnd&&Math.abs(after.top-foregroundBefore.top)<8,'foreground reader caret or anchor changed');
  assert.equal(after.playingEvents,0,'reader-intent viewer played before a Play action');assert(after.videoPaused);
  // Now foreground the untouched primary; a tab switch is not an app gesture.
  await viewer.bringToFront();await wait(viewer,()=>document.visibilityState==='visible'&&document.hasFocus(),null,5000);await wait(viewer,()=>firstClipProbe.cardAt!==null,null,65000);
  const primaryId=await viewer.evaluate(()=>firstClipProbe.firstId);
  const primaryCard=viewer.locator(`li[data-entry-type="clip"][data-clip-id="${primaryId}"]`);
  await openFeedPost(viewer,primaryCard,45000);
  observations.firstVideoReaderDiagnostic.primaryControlsBefore=await clipControlEvidence(viewer,primaryId);
  const beforePlay=await viewer.evaluate(()=>({playing:firstClipProbe.playingEvents,paused:document.querySelector('#clip-player').paused}));
  assert.deepEqual(beforePlay,{playing:0,paused:true},'preparation started the untouched viewer');
  try{await getAndPlayVideo(viewer,primaryCard,65000)}catch(error){observations.firstVideoReaderDiagnostic.primaryControlsAtFailure=await clipControlEvidence(viewer,primaryId);throw error}
  observations.firstVideoReaderDiagnostic.primaryControlsAfter=await clipControlEvidence(viewer,primaryId);
  await wait(viewer,()=>!!firstClipProbe.ready,null,15000);
  const first=await viewer.evaluate(()=>{const p=firstClipProbe;return {cardAt:p.cardAt,ready:p.ready,playRequestedAt:p.playRequestedAt,hiddenAtCard:p.hiddenAtCard,hiddenAtReady:p.hiddenAtReady,focusAtReady:p.focusAtReady,playingEvents:p.playingEvents,trustedActions:p.trustedActions,actionOverflow:p.actionOverflow}});observations.firstVideoReaderDiagnostic.primary=first;
  assert(first.actionOverflow===0&&first.trustedActions.filter(e=>e.type==='click'&&e.target==='play-video').length===1,'primary must use one trusted Play');
  assert(first.playRequestedAt!==null&&first.ready.at-first.playRequestedAt<=15000,'first full-frame video did not start within 15 seconds of the trusted Play action');assert(!first.hiddenAtReady&&first.focusAtReady===true,'primary video was not visible and focused when it qualified');
  const frame=await viewer.evaluate(()=>{const v=document.querySelector('#clip-player');return {time:v.currentTime,frames:v.getVideoPlaybackQuality().totalVideoFrames,src:v.currentSrc}});observations.firstVideoReaderDiagnostic.primaryFrame={time:frame.time,frames:frame.frames,sourcePresent:!!frame.src};
  await wait(viewer,x=>{const v=document.querySelector('#clip-player');const live=document.querySelector('#room-live-video');const liveAudible=live&&!live.paused&&!live.muted&&live.volume>0;return v.currentSrc===x.src&&(!liveAudible||v.muted)&&!v.paused&&v.currentTime>x.time+.2&&v.getVideoPlaybackQuality().totalVideoFrames>=x.frames+5},frame,5000);
  await reader.bringToFront();await wait(reader,()=>document.visibilityState==='visible'&&document.hasFocus(),null,5000);
  const returnToReader=await reader.evaluate(readerState);observations.firstVideoReaderDiagnostic.returnToReader=returnToReader;
  assert(returnToReader.visibility==='visible'&&!returnToReader.hidden&&returnToReader.hasFocus&&returnToReader.focused&&returnToReader.selectionStart===after.selectionStart&&returnToReader.selectionEnd===after.selectionEnd&&Math.abs(returnToReader.top-after.top)<8&&returnToReader.playingEvents===0&&returnToReader.videoPaused,'reader changed before choosing Play video');
  const readerId=await reader.evaluate(()=>firstClipProbe.firstId);
  const readerCard=reader.locator(`li[data-entry-type="clip"][data-clip-id="${readerId}"]`);
  await openFeedPost(reader,readerCard,45000);observations.firstVideoReaderDiagnostic.readerControlsBefore=await clipControlEvidence(reader,readerId);
  try{await getAndPlayVideo(reader,readerCard,65000)}catch(error){observations.firstVideoReaderDiagnostic.readerControlsAtFailure=await clipControlEvidence(reader,readerId);throw error}
  await wait(reader,()=>{const v=document.querySelector('#clip-player'),row=v?.closest('li[data-entry-type="clip"]');const live=document.querySelector('#room-live-video'),liveAudible=live&&!live.paused&&!live.muted&&live.volume>0;return row?.dataset.clipId===firstClipProbe.firstId&&(!liveAudible||v.muted)&&!v.paused&&v.currentTime>.5&&v.getVideoPlaybackQuality().totalVideoFrames>=5},null,45000);
  const afterPlay=await reader.evaluate(()=>{const p=firstClipProbe,v=document.querySelector('#clip-player');return {playingEvents:p.playingEvents,muted:v.muted,time:v.currentTime,frames:v.getVideoPlaybackQuality().totalVideoFrames,hidden:document.hidden}});observations.firstVideoReaderDiagnostic.afterPlay=afterPlay;assert(afterPlay.playingEvents>0&&afterPlay.frames>=5);
  observations.firstVideoTwoPhones={primary:{...first,autoJoin:true,trustedPlay:true,noPlaybackBeforePlay:true},reader:{before,foregroundBefore,after,returnToReader,afterPlay,pastedJoin:true,intent:'typing-last; wheel-first is not a wheel-last centre-reading test'},visibilityNote:'Foreground was switched between isolated tabs; this does not establish simultaneous visibility on physical phones.'};
  await closeCase(reader);await closeCase(viewer);viewer=undefined;
 });
 await check('pasted-retry-preserves-sound-and-options',async()=>{
  invite=await task(()=>freshInvitation(host));
  const page=await task(()=>createPage(true,base,false,true));await wait(page,()=>!document.querySelector('#join')?.disabled,null,15000);
  await page.getByText('Viewing and data settings',{exact:true}).first().click();await page.uncheck('#join-video-auto');await page.uncheck('#join-pictures-auto');
  await page.fill('#invite-input',invite);await page.click('#join');await wait(page,()=>document.querySelector('#tune-in')?.dataset.state==='failed'&&!document.querySelector('#tune-in-retry-actions')?.hidden,null,20000);
  assert.equal(await page.evaluate(()=>location.hash),'');assert.deepEqual(await page.evaluate(()=>({attempts:audioNowProbe.auth.attempts,sent:audioNowProbe.auth.sent,injectedClose:audioNowProbe.auth.injectedClose})),{attempts:1,sent:0,injectedClose:1});
  await page.click('#tune-in-retry');await ready(page);assert.equal(await page.evaluate(()=>location.hash),'');assert(await page.evaluate(()=>audioNowProbe.auth.attempts>=2&&audioNowProbe.auth.sent>=1));
  assert.equal(await page.locator('#stream-video-auto').isChecked(),false);assert.equal(await page.locator('#clip-pictures-auto').isChecked(),false);
  const liveTone=await enableLiveSound(page);
  observations.pastedRetry={urlRemainedRoot:true,realAuthRetry:true,videoAuto:false,picturesAuto:false,visiblePictureSoundEnabled:true,liveTone};await closeCase(page);
 });
 await check('pasted-cancel-no-hidden-retry',async()=>{
  invite=await task(()=>freshInvitation(host));
  const page=await task(()=>createPage(true,base,true));await wait(page,()=>!document.querySelector('#join')?.disabled,null,15000);await page.fill('#invite-input',invite);await page.click('#join');
  await wait(page,()=>document.querySelector('#tune-in')?.dataset.state==='joining'&&audioNowProbe.auth.held&&audioNowProbe.auth.sent===0,null,5000);
  await page.click('#tune-in-cancel');await wait(page,()=>document.querySelector('#tune-in').classList.contains('hidden')&&document.activeElement===document.querySelector('#join')&&!document.querySelector('#join').disabled,null,10000);
  assert.equal(await page.evaluate(()=>location.hash),'');await page.evaluate(()=>{audioNowProbe.releaseAuth();document.querySelector('#tune-in-retry').click()});await waitMs(2500);
  const result=await page.evaluate(()=>({attempts:audioNowProbe.auth.attempts,sent:audioNowProbe.auth.sent,hidden:document.querySelector('#tune-in').classList.contains('hidden'),hashEmpty:location.hash===''}));assert.deepEqual(result,{attempts:1,sent:0,hidden:true,hashEmpty:true});observations.pastedCancel={...result,hiddenRetryInvokedWithoutRejoin:true};await closeCase(page);
 });
 await check('pasted-foreign-malformed-and-host-fallback',async()=>{
  invite=await task(()=>freshInvitation(host));
  const foreign=new URL(invite);foreign.protocol='https:';foreign.host='example.invalid';const page=await task(()=>createPage(true,base));await wait(page,()=>!document.querySelector('#join')?.disabled,null,15000);
  await page.fill('#invite-input',foreign.href);await page.click('#join');await wait(page,()=>document.querySelector('#tune-in')?.dataset.state==='failed'&&!document.querySelector('#tune-in-retry-actions')?.hidden,null,20000);
  assert.match(await page.locator('#message').innerText(),/original website/i);assert.equal(await page.evaluate(()=>audioNowProbe.auth.attempts),0);assert.equal(await page.evaluate(()=>location.hash),'');
  const foreignHash=new URLSearchParams(foreign.hash.slice(1));const token=foreignHash.get('join')||foreignHash.get('go')?.split('.')[1];assert(token);assert.equal(await page.evaluate(value=>document.body.innerText.includes(value),token),false,'foreign invitation token echoed');await closeCase(page);
  for(const kind of ['malformed','host-only']){
   const other=await task(()=>createPage(true,base));await wait(other,()=>!document.querySelector('#join')?.disabled,null,15000);const marker='private-fixture-'+randomBytes(12).toString('hex');
   const input=kind==='host-only'?base+'#host='+marker:base+'#room='+marker+'&join=short&source=short';await other.fill('#invite-input',input);await other.click('#join');
   await wait(other,()=>!!document.querySelector('#message')?.textContent?.trim()&&!document.querySelector('#join').disabled,null,10000);
   assert(await other.locator('#tune-in').isHidden(),'incomplete and host-only links must use existing validation');assert.equal(await other.evaluate(()=>audioNowProbe.auth.attempts),0);assert.equal(await other.evaluate(value=>document.body.innerText.includes(value),marker),false,'invalid input echoed');assert.equal(await other.evaluate(()=>location.hash),'');await closeCase(other);
  }
  observations.pastedValidation={foreignRejectedBeforeAuth:true,malformedFallback:true,hostOnlyFallback:true,noInputEcho:true,urlRemainedRoot:true};
 });
 await check('automatic-join-and-tuning',async()=>{
  viewer=await heldPage();assert.match(await viewer.locator('#tune-in-status-text').innerText(),/tuning in/i);
  await viewer.evaluate(()=>audioNowProbe.releaseAuth());await Promise.all([ready(host),ready(viewer)]);assert.equal(await viewer.locator('#tune-in').isVisible(),false);
  assert(await viewer.locator('#session-panel').isVisible());
  assert(await viewer.evaluate(()=>[...document.body.children].filter(n=>n instanceof HTMLElement&&n.id!=='tune-in').every(n=>!n.inert)));
  observations.autoJoin={phoneViewport:true,joiningVisibleDuringHeldRealWebSocketAuth:true,chatConnectedWithoutViewerClick:true,underlyingControlsRestored:true};
 });
 await check('leave-does-not-rejoin',async()=>{
  const prior=await viewer.evaluate(()=>audioNowProbe.auth.attempts);await viewer.click('#leave');await wait(viewer,()=>!document.body.classList.contains('room-story'),null,15000);await waitMs(2500);assert.equal(await viewer.evaluate(()=>audioNowProbe.auth.attempts),prior);assert.equal(await viewer.locator('#tune-in').isVisible(),false);await closeCase(viewer);viewer=undefined;
 });
 await check('unknown-room-and-manual-join',async()=>{
  invite=await task(()=>freshInvitation(host));
  const bad=new URL(invite),hash=new URLSearchParams(bad.hash.slice(1));const compact=hash.get('go');if(compact)hash.set('go',randomBytes(16).toString('base64url')+'.'+compact.split('.')[1]);else hash.set('room',randomBytes(16).toString('base64url'));bad.hash=hash.toString();
  const failed=await task(()=>createPage(true,bad.href));await wait(failed,()=>document.querySelector('#tune-in')?.dataset.state==='failed'&&!document.querySelector('#tune-in-retry-actions')?.hidden,null,20000);
  // A compact invitation is checked by the page coordinator before socket auth.
  // A failed entry must remain readable and retry must repeat that real request.
  const card=await failed.locator('#tune-in-status-text').innerText();
  assert.match(card,/try again|new invitation/i);assert(await failed.locator('#tune-in').isVisible());
  await screenshot(failed,'#tune-in','failed-phone');
  const retry=failed.waitForResponse(response=>{const req=response.request();return new URL(response.url()).pathname==='/api/page'&&req.method()==='POST'&&req.postDataJSON()?.action==='viewer'},{timeout:20000});
  await failed.click('#tune-in-retry');const response=await cap(retry,20000);
  assert(!response.ok(),'unknown room retry must be rejected by the coordinator');
  await wait(failed,()=>document.querySelector('#tune-in')?.dataset.state==='failed'&&!document.querySelector('#tune-in-retry-actions')?.hidden,null,20000);
  await failed.fill('#invite-input',invite);await failed.click('#join');await ready(failed);
  await wait(failed,()=>!document.body.classList.contains('invite-failed')&&document.querySelector('#tune-in').classList.contains('hidden'),null,10000);
  observations.unknownRoom={errorShown:true,retryReachedPageCoordinatorAndWasRejected:true,manualValidFormJoinClearedFailure:true};await closeCase(failed);
 });
 await check('transient-failure-retry-with-sound',async()=>{
  invite=await task(()=>freshInvitation(host));
  viewer=await task(()=>createPage(true,invite,false,true));await wait(viewer,()=>document.querySelector('#tune-in')?.dataset.state==='failed'&&!document.querySelector('#tune-in-retry-actions')?.hidden,null,20000);
  assert.deepEqual(await viewer.evaluate(()=>({attempts:audioNowProbe.auth.attempts,sent:audioNowProbe.auth.sent,injectedClose:audioNowProbe.auth.injectedClose})),{attempts:1,sent:0,injectedClose:1});
  await viewer.click('#tune-in-retry');await ready(viewer);assert(await viewer.evaluate(()=>audioNowProbe.auth.attempts>=2&&audioNowProbe.auth.sent>=1),'retry must send real WebSocket authentication to the coordinator');
  const retryTone=await enableLiveSound(viewer);observations.validRetry={oneInjectedTransportCloseBeforeAuth:true,realRetryConnected:true,visiblePictureAndSoundAdvanced:true,generated440Hz:retryTone};await closeCase(viewer);viewer=undefined;
 });
 await check('native-live-picture-and-sound',async()=>{
  invite=await task(()=>freshInvitation(host));
  viewer=await task(()=>createPage(true,invite));await ready(viewer);
  await cap(viewer.locator('#room-live-player').waitFor({state:'visible',timeout:65000}),65000);
  assert.equal(await viewer.locator('#room-live-sound').getAttribute('aria-pressed'),'false','picture sound starts muted');
  const tone=await enableLiveSound(viewer);observations.liveSound={generated440Hz:tone,actualPictureAndSoundAdvanced:true};
  const settings=viewer.locator('#room-controls');if(await settings.getAttribute('open')!==null)await settings.locator(':scope > summary').click();
  await screenshot(viewer,'#room-main','joined-phone-onair-feed');
  await viewportScreenshot(viewer,'joined-phone-top-viewport');
  await viewer.click('#room-live-sound');await wait(viewer,()=>document.querySelector('#room-live-video').muted&&document.querySelector('#room-live-sound').getAttribute('aria-pressed')==='false',null,10000);observations.muted=true;
  await viewer.click('#room-live-sound');await wait(viewer,()=>!document.querySelector('#room-live-video').muted&&document.querySelector('#room-live-sound').getAttribute('aria-pressed')==='true',null,10000);
  await viewer.click('#room-live-pause');await wait(viewer,()=>document.querySelector('#room-live-video').paused,null,10000);observations.paused=true;await closeCase(viewer);viewer=undefined;
 });
 }
 await check('legacy-invite-focus',async()=>{
  // Focus-only legacy fixture: the local test hook creates a synthetic publisher;
  // the primary chat-room checks above already prove real native tab capture.
  const legacyHost=await task(()=>createPage(false));await wait(legacyHost,()=>typeof window.sameEndPilotTest?.createAndPublish==='function',null,15000);
  await legacyHost.getByText('Viewing and data settings',{exact:true}).first().click();
  const {inviteUrl:legacyInvite}=await cap(legacyHost.evaluate(()=>window.sameEndPilotTest.createAndPublish()),30000);
  const params=new URLSearchParams(new URL(legacyInvite).hash.slice(1));assert(!params.has('mode'),'legacy fixture must use the legacy profile');
  const legacyViewer=await task(()=>createPage(true,legacyInvite));await wait(legacyViewer,()=>!document.querySelector('#viewer-panel').classList.contains('hidden')&&document.activeElement===document.querySelector('#play'),null,30000);
  assert(await legacyViewer.locator('#play').isVisible());assert(await legacyViewer.locator('#play').isEnabled());observations.legacyFocus={automaticJoin:true,visibleEnabledPlay:true,publisher:'synthetic local test-mode fixture; focus only'};await closeCase(legacyViewer);await closeCase(legacyHost);
 });

}catch(error){if(ticker){clearInterval(ticker);ticker=undefined}if(stage==='first-video-and-reader-intent'&&viewer&&!viewer.isClosed())try{observations.firstVideoPrimaryAtFailure=await cleanupCap(viewer.evaluate(()=>{const p=window.firstClipProbe,v=document.querySelector('#clip-player'),r=v?.getBoundingClientRect();return p?{cardObserved:p.cardAt!==null,cardAt:p.cardAt,ready:p.ready,hiddenAtCard:p.hiddenAtCard,hiddenAtReady:p.hiddenAtReady,focusAtReady:p.focusAtReady,playingEvents:p.playingEvents,trustedActions:p.trustedActions,actionOverflow:p.actionOverflow,visibility:document.visibilityState,hasFocus:document.hasFocus(),scrollY,video:v?{paused:v.paused,muted:v.muted,time:v.currentTime,ready:v.readyState,frames:v.getVideoPlaybackQuality().totalVideoFrames,rect:r?{top:r.top,bottom:r.bottom,width:r.width,height:r.height}:null}:null}:null}),3000)}catch{observations.firstVideoPrimaryAtFailure={unavailable:true}}if(source&&!source.isClosed())try{observations.sourceAtFailure=await cleanupCap(source.evaluate(()=>({path:location.pathname,title:document.title,readyState:document.readyState,buttonPresent:!!document.querySelector('button'),handlerType:typeof document.querySelector('button')?.onclick,audioState:window.fixtureAudio?.state??null,trustedClick:window.fixtureClickTrusted??null})),3000)}catch{observations.sourceAtFailure={unavailable:true}}if(lastCase&&!lastCase.isClosed())try{observations.lastCaseAtFailure=await cleanupCap(lastCase.evaluate(()=>({title:document.title,bodyClasses:[...document.body.classList],tuneInState:document.querySelector('#tune-in')?.dataset.state??null,tuneInVisible:!!document.querySelector('#tune-in')&&!document.querySelector('#tune-in').classList.contains('hidden'),focus:document.activeElement?.id??null,visibility:document.visibilityState,hasFocus:document.hasFocus(),scrollY,readerInput:window.readerInputEvidence?{wheel:window.readerInputEvidence.wheel,focus:window.readerInputEvidence.focus}:null,welcomeStatus:document.querySelector('#message')?.textContent?.slice(0,180)??null,auth:window.audioNowProbe?.auth?{...window.audioNowProbe.auth}:null,firstClip:window.firstClipProbe?{cardObserved:window.firstClipProbe.cardAt!==null,cardAt:window.firstClipProbe.cardAt,ready:window.firstClipProbe.ready,hiddenAtCard:window.firstClipProbe.hiddenAtCard,hiddenAtReady:window.firstClipProbe.hiddenAtReady,focusAtReady:window.firstClipProbe.focusAtReady,playingEvents:window.firstClipProbe.playingEvents}:null})),3000);observations.lastCaseAtFailure.title=safeSourceText(observations.lastCaseAtFailure.title);observations.lastCaseAtFailure.welcomeStatus=safeSourceText(observations.lastCaseAtFailure.welcomeStatus)}catch{observations.lastCaseAtFailure={unavailable:true}}failure={stage:resourceStop?.stage??stage,reason:String(error?.message||'failure').split(/[\r\n]/,1)[0].replace(/(?:https?|wss?):\/\/\S+/gi,'[URL]').replace(/[A-Za-z0-9_-]{32,}/g,'[redacted]').slice(0,180)};for(const [name,page] of [['host',host],['viewer',viewer]])if(page&&!page.isClosed())try{observations[`${name}AtFailure`]=await cleanupCap(trace(page),3000)}catch{observations[`${name}AtFailure`]={unavailable:true}}}
finally{
 if(ticker){clearInterval(ticker);ticker=undefined}
 // Closing contexts below discards any unsent held authentication.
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
 const required=legacyOnly?['legacy-invite-focus']:['cancel-and-escape','first-video-and-reader-intent','pasted-retry-preserves-sound-and-options','pasted-cancel-no-hidden-retry','pasted-foreign-malformed-and-host-fallback','automatic-join-and-tuning','leave-does-not-rejoin','unknown-room-and-manual-join','transient-failure-retry-with-sound','native-live-picture-and-sound','legacy-invite-focus'];
 const report={passed:!failure&&!resourceStop&&!errors.length&&required.every(k=>checks[k])&&!!audit?.passed&&Object.values(cleanup).every(Boolean),scope:legacyOnly?'Local legacy synthetic-publisher focus check only; no tab capture, physical device or listening acceptance.':'Generated moving canvas and 440 Hz oscillator, real tab capture, local private room, native media and RTC on one Mac. Transcription, commentary and AI captions explicitly disabled before capture. No physical listening, separate-network or physical-device acceptance. The reader case measures typing-last intent after an earlier real wheel scroll; it does not assess wheel-last centre reading. The two phone-sized viewers are foregrounded in turn, not simultaneously observed physical devices. The legacy-focus publisher is synthetic. Media state checks are observations, not continuous proof of every instant.',checks,resources,cleanup,screenshots,sourceMessages,applicationPageErrors,notRun:required.filter(k=>!checks[k]&&k!==failure?.stage),stages,observations,failure,errors,cleanupVerified:Object.values(cleanup).every(Boolean)&&!!audit?.passed,physicalListening:false,separateNetworks:false};
 if(reportPath?.startsWith('/'))try{await writeFile(reportPath,JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'})}catch{console.error('Private report could not be written');process.exitCode=1}
 console.log(JSON.stringify({passed:report.passed,checks,failure,errors,cleanupVerified:report.cleanupVerified}));if(!report.passed)process.exitCode=1;
}

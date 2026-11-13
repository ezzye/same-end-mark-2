// Private transport-only regression. No provider, microphone or HTTP media.
// Requires a separately reviewed frozen build. The owned helper bounds launch and
// cleanup internally; do not abandon a late successful launch with another race.
// Work ends by 300 s (360 s for the two-clip recovery profile); concurrent context close + owned helper + server close
// allow a further 100 s cleanup, with actual resource cleanup evidence required.
// Optional PILOT_METADATA_FAULT_TYPE selects a declared 12.5 s metadata fault.
// PILOT_BROWSER=/absolute/chrome PILOT_VERSION=x.y.z.w PILOT_REPORT=/absolute/private/run/report.json node checks/archive-ordinary-two-peer-browser.mjs
import assert from 'node:assert/strict';
import {installMetadataSendFault} from './metadata-send-fault.mjs';
import {installConstrainedHostLink} from './constrained-host-link.mjs';
import {writeFile,readFile,unlink,lstat,realpath} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {dirname,resolve} from 'node:path';
import {launchResourceBrowser} from './owned-resource-browser.mjs';
import {PAGE_ASSETS} from '../photo-assets.mjs';
import {readBrowserRenditionCode,allowedRenditionCodeRequest} from './rendition-browser-assets.mjs';

const executablePath=process.env.PILOT_BROWSER,version=process.env.PILOT_VERSION,report=process.env.PILOT_REPORT;
assert(executablePath?.startsWith('/')&&/^\d+(?:\.\d+){3}$/.test(version||'')&&report?.startsWith('/')&&resolve(report)===report);
const faultType=process.env.PILOT_METADATA_FAULT_TYPE;
assert(faultType===undefined||['live-audio-hello','live-audio-rendition-subscribe','clip-rendition-hello','clip-rendition-ack'].includes(faultType));
const peerOrder=process.env.PILOT_AUDIO_PEER_ORDER??'host-initiator';
assert(['host-initiator','viewer-initiator'].includes(peerOrder),'invalid audio peer order');
const recoveryExpectation=process.env.PILOT_RECOVERY_EXPECTATION;
assert(!faultType||['before','after'].includes(recoveryExpectation));
const archiveMode=process.env.PILOT_ARCHIVE_QUALIFY==='1';
assert(process.env.PILOT_ARCHIVE_QUALIFY===undefined||archiveMode,'invalid archive profile');
const sourceEndMode=process.env.PILOT_ARCHIVE_SOURCE_END==='1';
assert(process.env.PILOT_ARCHIVE_SOURCE_END===undefined||sourceEndMode&&archiveMode,'invalid source-end profile');
const fullTailMode=process.env.PILOT_ARCHIVE_FULL_TAIL==='1';
assert(process.env.PILOT_ARCHIVE_FULL_TAIL===undefined||fullTailMode&&archiveMode&&sourceEndMode,'invalid full-tail profile');
const constrained=process.env.PILOT_CONSTRAINED==='1';
assert(process.env.PILOT_CONSTRAINED===undefined||constrained&&archiveMode&&!faultType&&!fullTailMode,'invalid constrained profile');
const constrainedProfile=constrained?{rateBytesPerSecond:65000,burstBytes:32768,scope:'shared host data-channel application egress, both audio and base; no RTT/loss emulation; queued sends may outlive application cancellation; queued and native-unconfirmed bytes are reported separately',minimumCompletedClips:2,maximumStartGapMs:150000,offerToStartDeadlineMs:120000,maximumWorkMs:360000,auditSegmentMaxSeconds:170,clipDurationSeconds:30,window:1,qualification:'bounded hypothesis, not a measured WAN or full-event envelope'}:null;
const repetitions=faultType||archiveMode?2:1;
const dir=dirname(report),ds=await lstat(dir);assert(ds.isDirectory()&&!ds.isSymbolicLink()&&ds.uid===process.getuid()&&(ds.mode&0o777)===0o700&&await realpath(dir)===dir);assert.equal(await lstat(report).catch(e=>e.code==='ENOENT'?null:Promise.reject(e)),null);
const result={schema:'same-end-archive-ordinary-two-peer/1',profile:'generated canvas and tone; normal share-create; transcript, commentary, clip captions and stills disabled; default temporary storage on; no provider',passed:false,stages:[],clipAttempts:[],failure:null,cleanup:null,limits:'Native media/ledger progress only; no human hearing, WAN or physical-device claim.'};
let owned,server,contexts=[],pages=[],stage='setup',timer,expired=false,coordinatorFixture,hostPage,viewerPage,errors=0;result.diagnostics=[];
function diagnostic(value){errors++;if(result.diagnostics.length<24)result.diagnostics.push(value)}const begin=Date.now(),deadline=begin+(faultType||archiveMode?360000:300000);
result.archiveQualification=archiveMode?{defaultStorage:true,twoClips:true,closeAndRejoin:true,postRejoinPlaybackSeconds:8,sourceEndsBeforeDiskAudit:true,sourceEndsBeforeRejoin:sourceEndMode,sourceEndsAfterRejoin:!sourceEndMode,wholeObservedAudioCoverage:true,fullSavedTailAndCompletedRejoin:fullTailMode,additionalAutomaticClips:fullTailMode?2:null,tailGraceSeconds:fullTailMode?20:null,terminalEvidence:'exact signed group terminal and verified final object; before or after rejoin as declared',maximumWorkMs:360000}:null;
if(fullTailMode)result.limits+=' Full-tail proof covers this saved source only; no full-event, WAN, physical-device, or separate archive-transport error-counter claim.';
result.constrainedProfile=constrainedProfile;result.peerOrder=peerOrder;result.dashboardForcedOpen=false;result.secondStageHistory=[];result.faultProfile=faultType?{viewer: faultType, expectedBuild:recoveryExpectation, startupHoldMs:12500, sourceHeadHoldDuringFirstClipMs:12500, repeatedAutomaticClips:repetitions, maximumWorkMs:360000}:null;
const timeout=(p,ms)=>{let t;return Promise.race([p,new Promise((_,reject)=>{t=setTimeout(()=>reject(Error('bounded timeout')),ms)})]).finally(()=>clearTimeout(t))};
const remaining=()=>Math.max(1,deadline-Date.now());
// Only synchronous DOM predicates belong here. Await store probes explicitly below.
const wait=(page,fn,arg,ms=30000)=>{assert(fn.constructor.name!=='AsyncFunction','browser wait requires a synchronous predicate');return page.waitForFunction(fn,arg,{timeout:Math.min(ms,remaining()),polling:200})};
const sample=page=>page.evaluate(()=>{const test=window.sameEndPilotTest?.retainedQualificationSnapshot?.(),shared=window.sameEndPilotTest?.sharedLinkState?.(),audio=document.querySelector('#programme-live-audio'),alt=document.querySelector('#programme-live-audio-alternate'),video=document.querySelector('#clip-player');const active=[audio,alt].find(x=>x&&!x.muted&&!x.paused),r=video?.getBoundingClientRect(),clipId=video?.closest('li[data-entry-type="clip"]')?.dataset.clipId,ordinals=window.sameEndRecoveryClipOrdinals??=new Map();if(clipId&&!ordinals.has(clipId))ordinals.set(clipId,ordinals.size+1);const recording=test?.identity?.recordingId,recordings=window.sameEndRecoveryRecordingOrdinals??=new Map();if(recording&&!recordings.has(recording))recordings.set(recording,recordings.size+1);const finite=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
const inspectSource=element=>{
 if(!element)return null;
 const currentTime=finite(element.currentTime);
 let containing=null,next=null,lastEnd=null,rangeCount=0,rangeReadFailed=false;
 try{
  const ranges=element.buffered;rangeCount=ranges.length;
  for(let n=0;n<Math.min(rangeCount,128);n++){
   const a=ranges.start(n),b=ranges.end(n);
   if(currentTime!==null&&a<=currentTime&&currentTime<=b)containing=[a,b];
   if(currentTime!==null&&a>currentTime&&!next)next=[a,b];
  }
  if(rangeCount)lastEnd=finite(ranges.end(rangeCount-1));
 }catch{rangeReadFailed=true}
 const label=element.id==='programme-live-audio'?'primary':'alternate';
 const events=window.sameEndPacingMediaEvents?.[label];
 const bufferedAhead=rangeReadFailed||currentTime===null||rangeCount>128&&!containing?null:
  containing?Math.max(0,containing[1]-currentTime):0;
 return {label,active:element.id===test?.activeElementId,currentTime,paused:element.paused,muted:element.muted,
  volume:finite(element.volume),rate:finite(element.playbackRate),
  readyState:element.readyState,networkState:element.networkState,
  seeking:element.seeking,ended:element.ended,rangeCount,rangeReadFailed,
  rangesTruncated:rangeCount>128,containingRange:containing,nextRange:next,
  lastBufferedEnd:lastEnd,bufferedAhead,
  events:events?{playing:events.playing,waiting:events.waiting,stalled:events.stalled,
   canplay:events.canplay,pause:events.pause,ended:events.ended,seeking:events.seeking,
   lastEvent:events.lastEvent,lastAtMs:finite(events.lastAtMs)}:null};
};
const receiveDiagnostics=test?.receiveDiagnostics?Object.fromEntries(
 ['historyRequest','remoteFetch','historyFetch','localRead','localConfirm'].map(name=>{
  const value=test.receiveDiagnostics[name];
  return [name,value?Object.fromEntries(
   ['started','succeeded','empty','failed','lastDurationMs'].map(field=>[field,finite(value[field])])):null];
 })):null;
return {atMs:Date.now(),clipState:shared?{matchedOfferIssuedAtMs:(()=>{const parent=shared.clipRoom?.renditions?.find(x=>x.clipId===clipId)?.parentId??clipId;return shared.clipRoom?.cards?.find(x=>x.clipId===parent)?.issuedAtMs??null})(),policy:shared.policy,viewer:{ownershipOrigin:shared.viewer?.ownership?.origin??null,active:!!shared.viewer?.active,ready:!!shared.viewer?.ready,waitReason:shared.viewer?.automaticWait?.reason??null},cards:shared.clipRoom?.cards?.map(c=>({issuedAtMs:c.issuedAtMs,totalBytes:c.totalBytes,objectCount:c.objectCount,local:!!(c.memory?.complete||c.disk?.complete)})),renditions:shared.clipRoom?.renditions?.map(c=>({totalBytes:c.totalBytes,objectCount:c.objectCount,local:c.local,freshAvailabilityClaims:c.freshAvailabilityClaims}))}:null,sourceDom:[inspectSource(audio),inspectSource(alt)],receiveDiagnostics,diagnosticScope:'receiver-lifetime attempt outcomes; no-return includes hidden store errors; not admission or hearing',archiveState:window.sameEndPilotTest?.archiveQualificationSnapshot?.()??null,archiveDemand:window.sameEndPilotTest?.archiveDemandSnapshot?.()??null,metadataFault:window.sameEndMetadataFault?.snapshot()??null,mediaRecovery:window.sameEndPilotTest?.mediaRecoverySnapshot?.()??null,recoveryObservation:window.sameEndRecoveryObservation??null,archive:(document.querySelector('#programme-source-choice-note')?.textContent||'').slice(0,220),archiveChoiceVisible:!document.querySelector('#programme-source-choice')?.classList.contains('hidden'),archiveStorage:(document.querySelector('#clip-storage-status')?.textContent||'').slice(0,240),storageChecked:!!document.querySelector('#clip-storage-opt-in')?.checked,transferDashboard:(document.querySelector('#transfer-dashboard-values')?.textContent||'').slice(0,3500),roomConnected:(document.querySelector('#chat-status')?.textContent||'').includes('connection'),cards:document.querySelectorAll('li[data-entry-type="clip"]').length,programme:test?{recordingOrdinal:recordings.get(recording)??null,owner:test.programme?.owner??null,intent:test.programme?.intent??null,selectionOrigin:test.programme?.selection?.origin??null,blocked:test.programme?.blocked??null,cursor:test.cursorSeconds??null,edge:test.receivedEdgeSeconds??null,profile:['legacy','aac96','aac48mono'].includes(test.identity?.profile)?test.identity.profile:null,receivePhase:test.receivePhase??null,activeLedgerEdge:test.activeLedgerEdgeSeconds??null,sourceTime:test.sourceCurrentTime??null,phase:test.playbackPhase??null,failure:test.failureDiagnostic??null,serviceTiming:test.serviceTiming??null,native:test.native?.state??null}:null,held:shared?.viewer?.held??null,audio:active?{playing:true,currentTime:active.currentTime,muted:active.muted,playbackRate:active.playbackRate,decodedAudioBytes:active.webkitAudioDecodedByteCount??null}:null,video:video?{ordinal:ordinals.get(clipId)??null,playing:!video.paused&&!video.ended,muted:video.muted,currentTime:video.currentTime,duration:Number.isFinite(video.duration)?video.duration:null,frames:video.getVideoPlaybackQuality?.().totalVideoFrames??0,decodedAudioBytes:video.webkitAudioDecodedByteCount??null,visible:!!video.closest('li[data-entry-type="clip"]')&&r.width>=200&&r.height>=100&&r.top>=-1&&r.bottom<=innerHeight+1&&r.left>=-1&&r.right<=innerWidth+1,box:{top:r.top,bottom:r.bottom,left:r.left,right:r.right}} : null}});
// No room identifiers, source IDs or invitation contents are recorded.
const screenshot=async(page,name)=>{const bytes=await timeout(page.screenshot({fullPage:false,mask:[page.locator('#invite-input'),page.locator('#invite-output')],maskColor:'#222'}),10000);assert(bytes.length<=5*1024*1024);await writeFile(`${report}.${name}.png`,bytes,{flag:'wx',mode:0o600})};
async function join(page,base,invite){await page.goto(base,{waitUntil:'load',timeout:Math.min(30000,remaining())});await wait(page,()=>!document.querySelector('#join')?.disabled,undefined);await page.fill('#invite-input',invite);await page.click('#join');await wait(page,()=>document.querySelector('#chat-status')?.textContent.startsWith('1 chat connection'),undefined,30000)}
function observePage(p,base,renditionCode){p.on('pageerror',e=>diagnostic({type:'pageerror',name:['Error','TypeError','ReferenceError','RangeError','DOMException'].includes(e?.name)?e.name:'Other'}));p.on('request',r=>{try{if(allowedRenditionCodeRequest(renditionCode,new URL(base).origin,r.url(),r.method(),r.postData()))return;const u=new URL(r.url());if(!['http:','https:'].includes(u.protocol))return;const directory=u.pathname==='/api/directory'&&['GET','POST'].includes(r.method());if(u.origin!==new URL(base).origin||u.search||(!directory&&!['/','/app.js','/api/config','/api/rooms','/api/socket-ticket',...Object.keys(PAGE_ASSETS),'/__archive_fixture'].includes(u.pathname)))diagnostic({type:'http',pathClass:u.origin!==new URL(base).origin?'external':u.pathname==='/api/directory'?'directory':u.pathname.startsWith('/api/')?'other-api':u.pathname.startsWith('/asr/')?'asr':'other',queryPresent:!!u.search,method:['GET','POST'].includes(r.method())?r.method():'other'})}catch{diagnostic({type:'http-parse'})}});}
// Presentation-only fixture: real shipped CSS and recovery markup, no claimed recovery action.
async function recoveryControlPresentation(context,base){
 const html=await readFile('index.html','utf8'),style=html.match(/<style>([\s\S]*?)<\/style>/)?.[1];
 const start=html.indexOf('<div id="programme-orientation"'),end=html.indexOf('<details class="stream-help">',start);
 assert(style&&start>=0&&end>start);
 const page=await context.newPage();pages.push(page);const observations=[];result.recoveryControlPresentation={scope:'CSS and markup fixture only; no sound recovery, physical-device or screen-reader acceptance',observations};
 try{
  for(const [width,height] of [[320,640],[390,844],[1280,900]]){
   await page.setViewportSize({width,height});
   await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><base href="${base}"><style>${style}</style><body class="room-story"><main>${html.slice(start,end)}</main></body>`);
   await page.evaluate(()=>{document.querySelector('#programme-source-choice').classList.remove('hidden');document.querySelector('#programme-source-choice-note').textContent='Saved audio could not be checked. Retry temporary storage, or choose current shared sound.'});
   await page.evaluate(()=>document.fonts.ready);
   const observation=await page.evaluate(()=>{
    const button=document.querySelector('#programme-source-switch'),warning=document.querySelector('#programme-source-switch-warning'),r=button.getBoundingClientRect(),w=warning.getBoundingClientRect(),s=getComputedStyle(button);
    const lum=color=>{const [r,g,b]=color.match(/[\d.]+/g).slice(0,3).map(n=>{const v=Number(n)/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4});return .2126*r+.7152*g+.0722*b};
    const a=lum(s.color),b=lum(s.backgroundColor);
    return {width:innerWidth,height:innerHeight,button:{left:r.left,right:r.right,top:r.top,bottom:r.bottom,height:r.height,width:r.width},warningAbove:w.bottom<=r.top,contrast:(Math.max(a,b)+.05)/(Math.min(a,b)+.05),describedBy:button.getAttribute('aria-describedby')};
   });
   observations.push(observation);
   await screenshot(page,`recovery-control-${width}`);
   assert(observation.warningAbove&&observation.button.height>=48&&observation.button.top>=0&&observation.button.bottom<=height&&observation.button.left>=0&&observation.button.right<=width&&observation.contrast>=7,'recovery control must be visible with readable contrast and its skip warning');
  }
 }finally{await page.close()}
 return {scope:'CSS and markup fixture only; no sound recovery, physical-device or screen-reader acceptance',observations};
}
async function waitSound(page){await wait(page,()=>{const s=window.sameEndPilotTest?.retainedQualificationSnapshot?.(),a=[document.querySelector('#programme-live-audio'),document.querySelector('#programme-live-audio-alternate')];return s?.programme?.owner==='live'&&Number.isFinite(s.sourceCurrentTime)&&Number.isFinite(s.receivedEdgeSeconds)&&a.some(x=>x&&!x.paused&&!x.muted)},undefined,65000);const first=await sample(page);await wait(page,b=>{const s=window.sameEndPilotTest?.retainedQualificationSnapshot?.();return s?.programme?.owner==='live'&&s.sourceCurrentTime>b+.5},first.programme.sourceTime,12000);return sample(page)}
function summarizeConstrainedObservation(observation){
 const samples=observation?.samples??[],offers=new Set(),selected=new Set(),transfers=new Set(),ready=new Set(),playing=new Set();
 for(const sample of samples){for(const card of sample.cards)offers.add(card.id);for(const [key,set] of [['active',selected],['transfer',transfers],['ready',ready],['playing',playing]]){const id=sample.selection[key];if(id!==null)set.add(id)}}
 return {offeredSampled:offers.size,selectedSampled:selected.size,transferVariantsSampled:transfers.size,readySampled:ready.size,playingSampled:playing.size,admitted:null,reason:'500 ms sampling can miss transitions; current test hook does not expose admission events or verified per-piece progress'};
}
async function waitSoundingClipAndReturn(page,iteration=0,beforeHold) {
 await wait(page,()=>{
  const s=window.sameEndPilotTest?.retainedQualificationSnapshot?.(),v=document.querySelector('#clip-player'),r=v?.getBoundingClientRect();
  return s?.programme?.owner==='video'&&s.programme.selection?.origin==='auto'&&v&&!v.paused&&!v.muted&&v.currentTime>0.5&&v.getVideoPlaybackQuality().totalVideoFrames>=5&&v.webkitAudioDecodedByteCount>0&&Number.isFinite(s.sourceCurrentTime)&&r.width>=200&&r.height>=100&&r.top>=-1&&r.bottom<=innerHeight+1&&r.left>=-1&&r.right<=innerWidth+1;
 },undefined,120000);
 const a=await sample(page),attempt={iteration,startedAtMs:Date.now(),clip:a,held:null,returned:null,completed:false,coverageMetric:'same-recording contiguous verified encoded frontier; not native reserve'};result.clipAttempts.push(attempt);await screenshot(page,`phone-clip-${iteration}-a`);
 assert(Number.isFinite(a.video.duration)&&a.video.duration>=28&&a.video.duration<=32,'ordinary automatic clip must contain roughly thirty seconds');
 const endedBefore=await page.evaluate(()=>window.sameEndClipEndEvents.count);
 await beforeHold?.(a);
 await wait(page,x=>{const s=window.sameEndPilotTest?.retainedQualificationSnapshot?.(),v=document.querySelector('#clip-player');return s?.programme?.owner==='video'&&!v.paused&&!v.muted&&v.currentTime>x+.5},a.video.currentTime,10000);
 const b=await sample(page);attempt.held=b;await screenshot(page,`phone-clip-${iteration}-b`);
 assert(a.video.ordinal!==null&&b.video.ordinal===a.video.ordinal&&b.video.visible&&b.video.frames>a.video.frames,'the same automatic clip must remain in view with advancing frames');
 assert(Number.isFinite(a.programme.sourceTime)&&Number.isFinite(b.programme.sourceTime)&&Math.abs(b.programme.sourceTime-a.programme.sourceTime)<.15,'saved source advanced during sounding clip');
 // Observe the rest of the clip, rather than inferring a complete hold from
 // the two early samples. Native completion is recorded before app callbacks.
 attempt.holdSamples=[];
 const returnDeadline=Math.min(deadline,Date.now()+50000);
 while(Date.now()<returnDeadline){
  const observed=await timeout(sample(page),Math.min(3000,remaining()));
  assert(attempt.holdSamples.length<110,'ordinary clip hold sample bound');
  attempt.holdSamples.push({atMs:Date.now()-begin,owner:observed.programme?.owner,sourceTime:observed.programme?.sourceTime,sourcePaused:observed.sourceDom.map(x=>x?.paused??null),sourceActive:observed.sourceDom.map(x=>x?.active??null),videoTime:observed.video?.currentTime,videoFrames:observed.video?.frames});
  if(observed.programme?.owner==='live')break;
  assert(observed.programme?.owner==='video'&&observed.video?.ordinal===a.video.ordinal,'ordinary clip must keep its audible ownership until return');
  const activeSource=observed.sourceDom.filter(x=>x?.active);
  assert(Number.isFinite(observed.programme.sourceTime)&&Math.abs(observed.programme.sourceTime-a.programme.sourceTime)<.15&&activeSource.length===1&&activeSource[0].paused===true&&observed.sourceDom.every(x=>x&&(x.paused||x.muted||x.volume===0)),'source sound must stay paused at sampled clip checkpoints');
  await page.waitForTimeout(Math.min(500,remaining()));
 }
 attempt.nativeEnd=await page.evaluate(()=>({...window.sameEndClipEndEvents}));
 assert(attempt.nativeEnd.count===endedBefore+1&&attempt.nativeEnd.trusted===true&&Math.abs(attempt.nativeEnd.duration-a.video.duration)<.15&&attempt.nativeEnd.time>=a.video.duration-.15,'ordinary automatic clip must reach its native ending');
 await wait(page,x=>{const s=window.sameEndPilotTest?.retainedQualificationSnapshot?.();return s?.programme?.owner==='live'&&Number.isFinite(s.sourceCurrentTime)&&s.sourceCurrentTime>=x-.15&&s.sourceCurrentTime<=x+2},b.programme.sourceTime,Math.max(1,returnDeadline-Date.now()));
 const returned=await sample(page);attempt.returned=returned;
 assert.equal(returned.audio?.playbackRate,1,'source return must use normal speed');
 assert(returned.audio.decodedAudioBytes>0,'source audio must decode');
 assert(b.video.decodedAudioBytes>a.video.decodedAudioBytes,'clip audio must continue decoding');
 // Adaptation may stop extending the audible rendition while an overlapping,
 // verified rendition retains newer sound. Measure the programme frontier,
 // keeping the actual audible hold/return and the recording identity separate.
 assert(a.programme.recordingOrdinal!==null&&returned.programme.recordingOrdinal===a.programme.recordingOrdinal,'source recording must stay the same across a clip');
 assert(Number.isFinite(a.programme.edge)&&Number.isFinite(returned.programme.edge)&&returned.programme.edge>=a.programme.edge+15,'incoming source coverage must recover while a clip plays');
 attempt.completed=true;
 return {clip:a,held:b,returned};
}

async function archiveRoundTrip(host,page,context,base,invite,renditionCode){
 stage='archive-saved-window';
 const attempt=result.archiveAttempt={before:{host:await sample(host),viewer:await sample(page)},paused:null,storedRanges:[],probe:null,reopened:null,sameRecording:null};
 await page.click('#watch-stop');
 await wait(page,()=>window.sameEndPilotTest?.retainedQualificationSnapshot?.().programme?.intent==='paused',undefined,10000);
 attempt.paused=await sample(page);
 await wait(page,()=>window.sameEndPilotTest?.archiveQualificationSnapshot?.().position==='saved',undefined,10000);
 if(sourceEndMode)attempt.sourceEndedBeforeAudit=await stopSourceForAudit(host,page,attempt);

 // Verify the original clip-time received-edge intervals after source ending.
 // Ordinary recovery may fill bytes before this audit; it does not establish
 // first-arrival durability. A saved cursor window alone misses middle gaps.
 if(sourceEndMode)await auditStoredClipRanges(page,attempt);
 if(sourceEndMode)await auditObservedSourceRange(page,attempt,attempt.sourceEndedBeforeAudit.terminal);

 // restoreSaved authenticates bytes using the real store API; this probe does
 // not flush live queues, import a player or change the audible cursor.
 attempt.probe=await timeout(page.evaluate(()=>window.sameEndPilotTest.archiveRestoreSnapshot()),15000);
 assert(attempt.probe?.status==='ready'&&Number.isFinite(attempt.probe.sourceSeconds)&&attempt.probe.mediaObjects>0&&attempt.probe.totalBytes>0,'saved audio window must contain verified playable objects');
 assert(Number.isFinite(attempt.paused.programme.sourceTime)&&Math.abs(attempt.probe.sourceSeconds-attempt.paused.programme.sourceTime)<2,'saved cursor must match the paused source position');
 const expected=await page.evaluate(()=>{const s=window.sameEndPilotTest.retainedQualificationSnapshot();return {recordingId:s.identity?.recordingId,epochId:s.identity?.epochId,profile:s.identity?.profile}});
 assert(expected.recordingId&&expected.epochId,'saved source identity required');
 if(!sourceEndMode)attempt.captureBeforeRejoin=await captureProgress(host,true);
 stage='archive-close-and-rejoin';
 // A new page removes the old receiver's JavaScript/media state while retaining
 // only this browser context's real disk data. Capture continues in live mode;
 // the declared ended-tail mode keeps the room open after capture stops.
 await timeout(page.close(),10000);
 const fresh=await context.newPage();pages.push(fresh);viewerPage=fresh;observePage(fresh,base,renditionCode);
 await fresh.bringToFront();await join(fresh,base,invite);
 await wait(fresh,()=>window.sameEndPilotTest?.archiveQualificationSnapshot?.().readiness==='ready',undefined,30000);
 const pressed=await fresh.locator('#stream-sound').getAttribute('aria-pressed');
 if(pressed==='false')await fresh.click('#stream-sound');
 const resumed=await waitSound(fresh);attempt.reopened=resumed;
 attempt.sameRecording=await fresh.evaluate(e=>{const id=window.sameEndPilotTest.retainedQualificationSnapshot().identity;return id?.recordingId===e.recordingId&&id?.epochId===e.epochId&&id?.profile===e.profile},expected);
 assert(attempt.sameRecording,'reopened sound must use the saved source identity');
 assert(resumed.audio?.playbackRate===1&&resumed.audio.decodedAudioBytes>0,'reopened sound must decode at normal speed');
 assert(Number.isFinite(resumed.programme.sourceTime)&&resumed.programme.sourceTime>=attempt.probe.sourceSeconds-.15&&resumed.programme.sourceTime<=attempt.probe.sourceSeconds+3,'reopened sound must resume the saved listening position');
 await screenshot(fresh,'phone-restored');
 // Continue beyond the initial eight-object (roughly four-second) imported
 // window, so the changed local-tail fetch path has to sustain native playback.
 await wait(fresh,x=>{const s=window.sameEndPilotTest?.retainedQualificationSnapshot?.();return s?.programme?.owner==='live'&&s.sourceCurrentTime>=x+8},resumed.programme.sourceTime,20000);
 attempt.reopenedAfterTail=await sample(fresh);
 assert(attempt.reopenedAfterTail.audio?.playbackRate===1&&attempt.reopenedAfterTail.audio.decodedAudioBytes>resumed.audio.decodedAudioBytes,'reopened saved tail must sustain normal-speed sound beyond its imported window');
 await screenshot(fresh,'phone-restored-tail');
 if(!sourceEndMode){
  attempt.captureAfterRejoin=await captureProgress(host,false);
  const before=attempt.captureBeforeRejoin,after=attempt.captureAfterRejoin;
  assert(before.audioLive&&before.videoLive&&after.audioLive&&after.videoLive&&after.sameRecording&&Number.isFinite(before.edge)&&Number.isFinite(after.edge)&&after.edge>=before.edge+8,'capture must continue producing sound across viewer page rejoin');
  // Complete the live-source rejoin before stopping capture for a stable audit.
  // This verifies range presence now, not durability before the page closed.
  attempt.sourceEndedAfterRejoin=await stopSourceForAudit(host,fresh,attempt);
  attempt.sameRecordingAtAudit=await fresh.evaluate(e=>{const id=window.sameEndPilotTest.retainedQualificationSnapshot().identity;return id?.recordingId===e.recordingId&&id?.epochId===e.epochId&&id?.profile===e.profile},expected);
  assert(attempt.sameRecordingAtAudit,'post-rejoin audit must use the original recording');
  await auditStoredClipRanges(fresh,attempt);
  await auditObservedSourceRange(fresh,attempt,attempt.sourceEndedAfterRejoin.terminal);
  attempt.postStopObservations={host:await sample(host),viewer:await sample(fresh)};
 }
 if(fullTailMode)await qualifyFullSavedTail(fresh,context,base,invite,renditionCode,expected,attempt);

 result.stages.push({stage,observation:{probe:attempt.probe,resumed,sameRecording:attempt.sameRecording}});
 const end={host:await sample(host),viewer:await sample(viewerPage)};attempt.final=end;
 assert(end.host.archiveState?.gap===false&&end.viewer.archiveState?.gap===false&&attempt.before.viewer.archiveState?.gap===false,'ordinary source and receiver must not report an archive gap');
}

async function auditObservedSourceRange(page,attempt,terminal){
  const fromSeconds=result.stages.find(entry=>entry.stage==='ordinary-homepage')?.observation?.programme?.sourceTime,toSeconds=terminal.sourceEndSeconds;
  assert(Number.isFinite(fromSeconds)&&fromSeconds>=0&&Number.isFinite(toSeconds)&&toSeconds>fromSeconds&&(constrained||toSeconds-fromSeconds<=180),'observed source-audio interval must fit the declared bounded audit');
  if(constrained){attempt.wholeObservedRange={fromSeconds,toSeconds,segments:[]};for(let start=fromSeconds;start<toSeconds;){const end=Math.min(start+constrainedProfile.auditSegmentMaxSeconds,toSeconds);const verified=await timeout(page.evaluate(r=>window.sameEndPilotTest.archiveRangeSnapshot(r.fromSeconds,r.toSeconds),{fromSeconds:start,toSeconds:end}),20000);attempt.wholeObservedRange.segments.push({fromSeconds:start,toSeconds:end,result:verified});assert(verified?.status==='complete'&&verified.covered===true&&verified.contiguousThrough>=end-.000001,'all observed source audio through the signed ending must be verified on disk');start=end}}
  else{const verified=await timeout(page.evaluate(r=>window.sameEndPilotTest.archiveRangeSnapshot(r.fromSeconds,r.toSeconds),{fromSeconds,toSeconds}),20000);attempt.wholeObservedRange={fromSeconds,toSeconds,result:verified};assert(verified?.status==='complete'&&verified.covered===true&&verified.contiguousThrough>=toSeconds-.000001,'all observed source audio through the signed ending must be verified on disk');}
}

async function stopSourceForAudit(host,page,attempt){
  stage=sourceEndMode?'archive-source-ended-tail':'archive-source-ended-after-rejoin';
  await host.click('#moments-stop-global');
  await wait(host,()=>document.querySelector('#story-capture-bar')?.classList.contains('hidden'),undefined,15000);
  await wait(page,()=>window.sameEndPilotTest?.retainedQualificationSnapshot?.().receivePhase==='ended',undefined,30000);
  const terminalDeadline=Math.min(deadline,Date.now()+30000);let terminal;attempt.savedTerminalObservations=[];
  do {
   terminal=await timeout(page.evaluate(()=>window.sameEndPilotTest.archiveTerminalSnapshot()),Math.max(1,Math.min(10000,terminalDeadline-Date.now())));
   attempt.savedTerminalObservation=terminal;if(attempt.savedTerminalObservations.length<120)attempt.savedTerminalObservations.push(terminal);
   if(terminal?.status==='ready'||Date.now()>=terminalDeadline)break;
   await page.waitForTimeout(Math.max(1,Math.min(250,terminalDeadline-Date.now())));
  }while(Date.now()<terminalDeadline);
  assert(terminal?.status==='ready'&&Number.isFinite(terminal.sourceEndSeconds)&&terminal.sourceEndSeconds>attempt.paused.programme.sourceTime&&Number.isSafeInteger(terminal.finalSequence)&&terminal.finalSequence>0&&terminal.verifiedFinalBytes>0,'source terminal and final audio bytes must be verified independently of the saved cursor');
  return {captureStopped:true,receiverPhase:'ended',savedTerminalVerified:true,terminal};
}

async function auditStoredClipRanges(page,attempt){
 for(const clip of result.clipAttempts){
  const range={fromSeconds:clip.clip.programme.edge,toSeconds:clip.returned.programme.edge};
  const stored=await timeout(page.evaluate(r=>window.sameEndPilotTest.archiveRangeSnapshot(r.fromSeconds,r.toSeconds),range),20000);
  attempt.storedRanges.push({iteration:clip.iteration,...range,result:stored});
  assert(stored?.status==='complete'&&stored.covered===true&&Number.isFinite(stored.contiguousThrough)&&stored.contiguousThrough>=range.toSeconds-.000001,'original clip audio ranges must be authenticated and complete at audit');
 }
}

async function captureProgress(page,remember){return page.evaluate(remember=>{
 const stream=window.__ordinaryCaptureStream,id=window.sameEndPilotTest?.storyState?.().captureRecordingId;
 if(remember)window.__ordinaryCaptureRecording=id;
 return {audioLive:!!stream?.getAudioTracks().some(t=>t.readyState==='live'),videoLive:!!stream?.getVideoTracks().some(t=>t.readyState==='live'),sameRecording:!!id&&id===window.__ordinaryCaptureRecording,edge:window.sameEndPilotTest?.retainedQualificationSnapshot?.().receivedEdgeSeconds??null};
},remember)}

// Exact signed end and actual post-rejoin cursor define this bounded trial.
async function qualifyFullSavedTail(page,context,base,invite,renditionCode,expected,attempt){
 stage='archive-full-saved-tail';
 const terminal=attempt.sourceEndedBeforeAudit?.terminal,start=await sample(page),startCursor=start.programme?.cursor;
 assert(Number.isFinite(terminal?.sourceEndSeconds)&&Number.isFinite(startCursor)&&terminal.sourceEndSeconds>startCursor,'full tail requires a later signed end');
 const allowanceSeconds=terminal.sourceEndSeconds-startCursor+2*30+20;
 const started=performance.now(),tailDeadline=Math.min(deadline,Date.now()+Math.ceil(allowanceSeconds*1000));
 const evidence=attempt.fullSavedTail={declared:{startCursor,sourceEndSeconds:terminal.sourceEndSeconds,maximumAdditionalAutomaticClips:2,additionalClipSeconds:30,graceSeconds:20,allowanceSeconds,overallLimitMs:360000},samples:[],overflow:false,automaticClipHolds:0,completed:null,finalRestore:null,completedRejoin:null};
 let previous,wasVideo=false,heldCursor=null;
 while(Date.now()<tailDeadline){
  const observed=await sample(page),now=performance.now(),p=observed.programme;
  const same=await page.evaluate(e=>{const id=window.sameEndPilotTest?.retainedQualificationSnapshot?.().identity;return id?.recordingId===e.recordingId&&id?.epochId===e.epochId&&id?.profile===e.profile},expected);
  const item={sourceDom:observed.sourceDom,receiveDiagnostics:observed.receiveDiagnostics,wallSeconds:(now-started)/1000,cursor:p?.cursor??null,sourceTime:p?.sourceTime??null,activeEdge:p?.activeLedgerEdge??null,owner:p?.owner??null,intent:p?.intent??null,playbackPhase:p?.phase??null,nativeState:p?.native??null,receiverPhase:p?.receivePhase??null,rate:observed.audio?.playbackRate??null,video:observed.video?{playing:observed.video.playing,duration:observed.video.duration,ordinal:observed.video.ordinal}:null,selectionOrigin:p?.selectionOrigin??null,archiveGap:observed.archiveState?.gap??null,roomConnected:observed.roomConnected,failure:p?.failure??null,sameRecording:same};
  if(evidence.samples.length<360)evidence.samples.push(item);else evidence.overflow=true;
  assert(same&&observed.roomConnected&&observed.archiveState?.readiness==='ready'&&observed.archiveState.gap===false&&!p?.failure,'full saved tail must keep its source and archive healthy');
  assert(!(observed.mediaRecovery?.audio?.connections||[]).some(connection=>connection.state==='failed'),'full saved tail peer must not report failure');
  assert(Number.isFinite(item.cursor)&&item.cursor>=startCursor&&item.cursor<=terminal.sourceEndSeconds,'full saved tail cursor must remain in the signed interval');
  if(previous){const delta=item.cursor-previous.cursor,elapsed=item.wallSeconds-previous.wallSeconds;assert(delta>=-0.000001&&delta<=elapsed+0.25,'full saved tail must not jump or rewind');if(previous.owner==='video'&&item.owner==='video')assert(Math.abs(delta)<0.000001,'saved sound must stay held during an automatic clip')}
  const video=item.owner==='video';
  if(video&&!wasVideo){evidence.automaticClipHolds++;assert(evidence.automaticClipHolds<=2&&item.selectionOrigin==='auto'&&item.video?.playing&&Number.isFinite(item.video.duration)&&item.video.duration>=29.9&&item.video.duration<=30.5,'full saved tail allows at most two automatic 30 second clips');heldCursor=item.cursor}
  if(!video&&wasVideo&&heldCursor!==null){assert(item.cursor>=heldCursor-0.000001&&item.cursor<=heldCursor+(item.wallSeconds-previous.wallSeconds)+0.15,'automatic clip must return to its held source position');heldCursor=null}
  if(item.owner==='live'&&observed.audio?.playing)assert.equal(observed.audio.playbackRate,1,'full saved tail must use normal playback speed');
  const consumed=item.receiverPhase==='ended'&&item.playbackPhase==='ended'&&item.nativeState==='ended'&&item.cursor===item.activeEdge&&item.cursor===terminal.sourceEndSeconds;
  if(consumed){evidence.completed=item;break}
  assert(item.intent==='live','full saved tail must preserve live playback intent');
  previous=item;wasVideo=video;await page.waitForTimeout(Math.min(1000,Math.max(1,tailDeadline-Date.now())));
 }
 assert(evidence.completed&&!evidence.overflow,'full saved tail must reach its signed end within the declared budget');
 const saveDeadline=Math.min(deadline,tailDeadline,Date.now()+20000);do{
  evidence.finalRestore=await timeout(page.evaluate(()=>window.sameEndPilotTest.archiveRestoreSnapshot()),Math.max(1,Math.min(10000,saveDeadline-Date.now())));
  if(evidence.finalRestore?.status==='ready'&&evidence.finalRestore.ended===true)break;
  await page.waitForTimeout(Math.min(250,Math.max(1,saveDeadline-Date.now())));
 }while(Date.now()<saveDeadline);
 assert(evidence.finalRestore?.status==='ready'&&evidence.finalRestore.ended===true&&evidence.finalRestore.sourceSeconds===terminal.sourceEndSeconds&&evidence.finalRestore.profile===terminal.profile,'the completed cursor must be saved at the signed end');
 stage='archive-completed-cursor-rejoin';
 const tailRemaining=()=>Math.max(1,Math.min(remaining(),tailDeadline-Date.now()));
 await timeout(page.close(),Math.min(10000,tailRemaining()));const fresh=await timeout(context.newPage(),tailRemaining());pages.push(fresh);viewerPage=fresh;observePage(fresh,base,renditionCode);await fresh.bringToFront();await timeout(join(fresh,base,invite),tailRemaining());
 await wait(fresh,()=>window.sameEndPilotTest?.archiveQualificationSnapshot?.().readiness==='ready',undefined,Math.min(30000,tailRemaining()));
 const pressed=await fresh.locator('#stream-sound').getAttribute('aria-pressed');assert(['true','false'].includes(pressed),'sound state unavailable');if(pressed==='false')await fresh.click('#stream-sound');
 await wait(fresh,e=>{const s=window.sameEndPilotTest?.retainedQualificationSnapshot?.(),id=s?.identity;return id?.recordingId===e.recordingId&&id?.epochId===e.epochId&&id?.profile===e.profile&&s.receivePhase==='ended'&&s.cursorSeconds===s.activeLedgerEdgeSeconds},expected,Math.min(30000,tailRemaining()));
 const saved=await timeout(fresh.evaluate(()=>window.sameEndPilotTest.archiveRestoreSnapshot()),Math.min(15000,tailRemaining()));
 assert(saved?.status==='ready'&&saved.ended===true&&saved.sourceSeconds===terminal.sourceEndSeconds&&saved.profile===terminal.profile,'completed rejoin must retain the authoritative finished cursor');
 const observations=[];for(let n=0;n<6;n++){
  const state=await sample(fresh),nativeQuiet=await fresh.evaluate(()=>['programme-live-audio','programme-live-audio-alternate'].every(id=>{const el=document.getElementById(id);return !!el&&(el.paused||el.ended)}));observations.push({wallSeconds:n,cursor:state.programme?.cursor??null,owner:state.programme?.owner??null,phase:state.programme?.phase??null,receiverPhase:state.programme?.receivePhase??null,nativeQuiet,archiveGap:state.archiveState?.gap??null,roomConnected:state.roomConnected});
  assert(Date.now()<tailDeadline&&state.roomConnected&&state.archiveState?.gap===false&&!state.programme?.failure&&state.programme?.cursor===terminal.sourceEndSeconds&&state.programme?.owner!=='live'&&nativeQuiet,'completed source must not restart after rejoin');
  if(n<5)await fresh.waitForTimeout(Math.min(1000,tailRemaining()));
 }
 evidence.completedRejoin={saved,observations};await screenshot(fresh,'phone-completed');
}

// Bounded, privacy-safe history: never copy identities, URLs or message bodies.
async function startSecondStageHistory(page){await page.evaluate(()=>{
 const state=window.__secondStageHistory={samples:[],overflow:false,trustedInputs:0,started:performance.now()};
 const input=e=>{if(e.isTrusted)state.trustedInputs=Math.min(1000000,state.trustedInputs+1)};for(const t of ['pointerdown','touchstart','click','keydown','wheel'])document.addEventListener(t,input,true);
 const trace=x=>x?{at:x.at??null,reason:typeof x.reason==='string'?x.reason.slice(0,60):null,reading:x.reading??null,focusManaged:x.focusManaged??null,directorArmed:x.directorArmed??null,directorWaiting:x.directorWaiting??null,windowDelta:x.windowDelta??null,timelineDelta:x.timelineDelta??null,windowOwned:x.windowOwned??null,timelineOwned:x.timelineOwned??null}:null;
 const take=()=>{if(state.samples.length>=180){state.overflow=true;return}const shared=window.sameEndPilotTest?.sharedLinkState?.(),f=shared?.following,w=shared?.viewer,p=shared?.programme,v=document.querySelector('#clip-player'),r=v?.getBoundingClientRect();state.samples.push({atMs:performance.now()-state.started,trustedInputs:state.trustedInputs,hidden:document.hidden,dashboardOpen:!!document.querySelector('#transfer-dashboard')?.open,scrollY,following:f?{reading:f.reading??null,focusManaged:f.focusManaged??null,focused:f.focused??null,directorArmed:f.directorArmed??null,directorWaiting:f.directorWaiting??null,lastReason:f.lastReason??null,directorLastReason:f.directorLastReason??null,firstUnownedScroll:trace(f.firstUnownedScroll),firstReadingEnter:trace(f.firstReadingEnter),recentTransitions:Array.isArray(f.transitions)?f.transitions.slice(-16).map(trace):[]}:null,viewer:w?{held:w.held??null,automaticHeld:w.automaticHeld??null,manualIntent:w.manualIntent??null,userPaused:w.userPaused??null,waitReason:w.automaticWait?.reason??null,hasPending:!!w.pending,hasActive:!!w.active,hasReady:!!w.ready,ownershipOrigin:w.ownership?.origin??null}:null,programme:p?{owner:p.owner??null,intent:p.intent??null,selectionOrigin:p.selection?.origin??null,blocked:p.blocked??null}:null,video:v?{playing:!v.paused&&!v.ended,muted:v.muted,time:v.currentTime,frames:v.getVideoPlaybackQuality?.().totalVideoFrames??null,decodedAudioBytes:v.webkitAudioDecodedByteCount??null,box:r?{top:r.top,bottom:r.bottom,left:r.left,right:r.right}:null}:null})};
 take();state.timer=setInterval(take,2000);state.stop=()=>{clearInterval(state.timer);for(const t of ['pointerdown','touchstart','click','keydown','wheel'])document.removeEventListener(t,input,true)};
})}
async function readSecondStageHistory(page){return page.evaluate(()=>{const state=window.__secondStageHistory;if(!state)return [];state.stop();return {samples:state.samples,overflow:state.overflow}})}

try{
 // Private fixture changes only local server's ID generator; not AWS qualification.
 const original=await readFile('server.mjs','utf8'),needle='const roomId=encode(16),hostToken=';assert.equal(original.split(needle).length,2);const serverUrl=pathToFileURL(resolve('server.mjs')).href;
 const memberNeedle='member={id:encode(12),role,';assert.equal(original.split(memberNeedle).length,2);const hostId=peerOrder==='host-initiator'?'A'.repeat(16):'Z'.repeat(16),viewerId=peerOrder==='host-initiator'?'Z'.repeat(16):'A'.repeat(16);
 let coordinator=original.replace(needle,"const roomId='0-'+encode(16),hostToken=").replace(memberNeedle,"member={id:role==='host'?"+JSON.stringify(hostId)+":"+JSON.stringify(viewerId)+",role,").replaceAll('import.meta.url',JSON.stringify(serverUrl));
 coordinator=coordinator.replace(/(from\s*['"])(\.\/[^'"]+)(['"])/g,(_m,a,p,b)=>a+pathToFileURL(resolve(p)).href+b);coordinator=coordinator.replace("from 'ws'","from '"+import.meta.resolve('ws')+"'");
 coordinatorFixture=resolve(dir,'coordinator-fixture.mjs');await writeFile(coordinatorFixture,coordinator,{flag:'wx',mode:0o600});result.coordinator={kind:'local coordinator with AWS-shaped ID only',sourceSha256:createHash('sha256').update(original).digest('hex')};
 const {createControlServer}=await import(pathToFileURL(coordinatorFixture).href);server=createControlServer({testMode:true,maxPeers:8,iceServers:[],commentaryGenerate:async()=>{throw Error('provider disabled')}});await timeout(new Promise((ok,no)=>{server.server.once('error',no);server.server.listen(0,'127.0.0.1',ok)}),10000);const base=`http://127.0.0.1:${server.server.address().port}/`,title='Same End archive generated fixture';
 owned=await launchResourceBrowser({executablePath,version,label:'archive-ordinary-two-peer',autoplayPolicy:'document-user-activation-required',args:['--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns',`--auto-select-tab-capture-source-by-title=${title}`]});
 timer=setTimeout(()=>{expired=true;void owned.close().catch(()=>{})},remaining());
 async function context(viewer){const c=await owned.browser.newContext(viewer?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:{viewport:{width:1280,height:900}});contexts.push(c);
 if(faultType){
  await c.addInitScript(installMetadataSendFault,{types:viewer?[faultType]:['live-audio-head','live-audio-rendition-head'],holdMs:12500,armed:viewer});
  await c.addInitScript(()=>{
   const observation=window.sameEndRecoveryObservation={samples:0,openChannelSamples:0,chatReadySamples:0,sawQueueExpiry:false,sawChatReady:false,lostChatReady:false,queueExpiryEvidence:'unavailable'};
   setInterval(()=>{const f=window.sameEndMetadataFault?.snapshot();if(!f||f.firstAt===null)return;
    observation.samples=Math.min(1000000,observation.samples+1);
    if(f.channelState==='open')observation.openChannelSamples=Math.min(1000000,observation.openChannelSamples+1);
    const ready=/^1 chat connection ready/.test(document.querySelector('#chat-status')?.textContent||'');
    if(ready){observation.sawChatReady=true;observation.chatReadySamples=Math.min(1000000,observation.chatReadySamples+1)}else if(observation.sawChatReady)observation.lostChatReady=true;
    const typed=window.sameEndPilotTest?.mediaRecoverySnapshot?.()?.validExpiredByType;
    if(typed){observation.queueExpiryEvidence='typed-current-frames';if(Object.values(typed).some(value=>value>0))observation.sawQueueExpiry=true}
   },500);
  });
 }
 if(constrained&&!viewer){const shaper=(await readFile('checks/shared-fifo-shaper.mjs','utf8')).replace('export function createSharedFifoShaper','function createSharedFifoShaper');await c.addInitScript({content:shaper+'\n('+installConstrainedHostLink.toString()+')('+JSON.stringify({rate:constrainedProfile.rateBytesPerSecond})+')'});}
 if(constrained&&viewer)await c.addInitScript(()=>{
  const ids=new Map(),alias=id=>{if(!id)return null;if(!ids.has(id))ids.set(id,ids.size+1);return ids.get(id)};
  const log=window.sameEndConstrainedObservation={samples:[],overflow:false};let traceStarted=false;
  setInterval(()=>{const test=window.sameEndPilotTest;if(!test)return;if(!traceStarted){test.enableTrace();traceStarted=true}const s=test.sharedLinkState(),v=s?.viewer,r=s?.clipRoom,player=document.querySelector('#clip-player'),clipId=player?.closest('li[data-entry-type="clip"]')?.dataset.clipId;
   if(log.samples.length>=720){log.overflow=true;return}
   log.samples.push({atMs:Date.now(),cards:(r?.cards??[]).map(c=>({id:alias(c.clipId),issuedAtMs:c.issuedAtMs,totalBytes:c.totalBytes,objectCount:c.objectCount,local:!!c.memory?.complete})),renditions:(r?.renditions??[]).map(c=>({id:alias(c.clipId),parent:alias(c.parentId),totalBytes:c.totalBytes,objectCount:c.objectCount,local:c.local,available:c.freshAvailabilityClaims})),selection:{active:alias(v?.active?.clipId),transfer:alias(v?.active?.transferClipId),origin:v?.ownership?.origin??null,wait:v?.automaticWait?.reason??null,ready:alias(v?.ready?.clipId),playing:!player?.paused?alias(clipId):null}});
  },500);
 });
 await c.addInitScript(()=>{window.sameEndClipEndEvents={count:0,time:null,duration:null,trusted:null};document.addEventListener('ended',event=>{if(event.target?.id!=='clip-player')return;const state=window.sameEndClipEndEvents;state.count=Math.min(1000000,state.count+1);state.time=event.target.currentTime;state.duration=event.target.duration;state.trusted=event.isTrusted},true)});
 await c.addInitScript(()=>{const make=()=>({playing:0,waiting:0,stalled:0,canplay:0,pause:0,ended:0,seeking:0,lastEvent:null,lastAtMs:null});window.sameEndPacingMediaEvents={primary:make(),alternate:make()};for(const type of ['playing','waiting','stalled','canplay','pause','ended','seeking'])document.addEventListener(type,event=>{const id=event.target?.id,label=id==='programme-live-audio'?'primary':id==='programme-live-audio-alternate'?'alternate':null;if(!label)return;const value=window.sameEndPacingMediaEvents[label];value[type]=Math.min(1000000,value[type]+1);value.lastEvent=type;value.lastAtMs=performance.now()},true)});
 await c.addInitScript(({viewer})=>{if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=async()=>{throw Error('microphone forbidden')};if(!viewer){const select=navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getDisplayMedia=async options=>{const stream=await select(options);window.__ordinaryCaptureStream=stream;window.__captureSummary={audio:stream.getAudioTracks().length,video:stream.getVideoTracks().length,suppression:options?.audio?.suppressLocalAudioPlayback===true};return stream};document.addEventListener('DOMContentLoaded',()=>{for(const id of ['transcript-opt-in','commentary-opt-in','clip-caption-opt-in','clip-still-opt-in']){const el=document.getElementById(id);if(el)el.checked=false}},{once:true})}},{viewer});const p=await c.newPage();pages.push(p);observePage(p,base,renditionCode);return {c,p}}
 const renditionCode=await readBrowserRenditionCode();
 const h=await context(false),v=await context(true);hostPage=h.p;viewerPage=v.p;stage='recovery-control-presentation';result.recoveryControlPresentation=await recoveryControlPresentation(v.c,base);await h.p.goto(base);await wait(h.p,()=>!document.querySelector('#share-create')?.disabled,undefined);const fixture=await h.c.newPage();pages.push(fixture);await fixture.route(new URL('/__archive_fixture',base).href,r=>r.fulfill({status:200,contentType:'text/html',body:`<!doctype html><title>${title}</title><style>body{margin:0}canvas{width:100vw;height:100vh}button{position:absolute}</style><button>Start</button><canvas width="640" height="360"></canvas><script>let n=0,c=document.querySelector('canvas').getContext('2d');setInterval(()=>{c.fillStyle='#123';c.fillRect(0,0,640,360);c.fillStyle='#fe5';c.fillRect((n++*9)%550,80,90,90)},50);document.querySelector('button').onclick=async()=>{window.audio=new AudioContext();const o=audio.createOscillator(),g=audio.createGain();g.gain.value=.1;o.frequency.value=440;o.connect(g).connect(audio.destination);o.start();await audio.resume()}</script>`}));await fixture.goto(new URL('/__archive_fixture',base).href);await fixture.click('button');await wait(fixture,()=>window.audio?.state==='running',undefined);await h.p.bringToFront();stage='ordinary-homepage';await h.p.click('#share-create');await wait(h.p,()=>!!document.querySelector('#invite-output')?.value,undefined,30000);const invite=await h.p.locator('#invite-output').inputValue();assert(/^0-[A-Za-z0-9_-]{22}$/.test(new URLSearchParams(new URL(invite).hash.slice(1)).get('room')||''),'AWS-shaped room required');result.coordinator.roomShape='0- plus 22 characters';const capture=await h.p.evaluate(()=>window.__captureSummary??null);assert(capture?.audio>0&&capture?.video>0&&capture.suppression===true,'normal tab capture requires audio and video');result.capture=capture;await v.p.bringToFront();await join(v.p,base,invite);assert.equal(await v.p.locator('#transfer-dashboard').evaluate(e=>e.open),false,'diagnostic dashboard must remain closed');assert.equal(await v.p.locator('#clip-storage-opt-in').isChecked(),true);await wait(v.p,()=>/Programme audio storage is ready/.test(document.querySelector('#clip-storage-status')?.textContent||''),undefined,30000);const pressed=await v.p.locator('#stream-sound').getAttribute('aria-pressed');assert(['true','false'].includes(pressed),'sound state unavailable');if(pressed==='false')await v.p.click('#stream-sound');const ordinary=await waitSound(v.p);if(constrained)result.constrainedWindowStartMs=Date.now();const connection=(ordinary.mediaRecovery?.audio?.connections||[]).filter(x=>x.state==='connected');assert.equal(connection.length,1,'one connected programme audio link required');assert.equal(connection[0].initiator,peerOrder==='viewer-initiator','programme audio initiator mismatch');result.observedViewerInitiator=connection[0].initiator;result.stages.push({stage,observation:ordinary});await screenshot(h.p,'desktop');await screenshot(v.p,'phone');stage='ordinary-automatic-sounding-clip';
 for(let index=0;index<repetitions;index++){
  if(index===1)await startSecondStageHistory(v.p);
  const beforeHold=faultType&&index===0?async()=>{await h.p.evaluate(()=>window.sameEndMetadataFault.arm())}:undefined;
  result.stages.push({stage,iteration:index,observation:await waitSoundingClipAndReturn(v.p,index,beforeHold)});
  if(index===1)result.secondStageHistory=await readSecondStageHistory(v.p);
 }
 assert.equal(new Set(result.clipAttempts.map(x=>x.clip.video.ordinal)).size,repetitions,'automatic clips must be distinct moments');
 if(faultType){
  result.finalFaults={host:await sample(h.p),viewer:await sample(v.p)};
  const start=result.finalFaults.viewer.metadataFault,observed=result.finalFaults.viewer.recoveryObservation,heads=result.finalFaults.host.metadataFault;
  assert(start.rejected>0&&start.lastRejectedAt-start.firstAt>=9000,'startup fault must exercise sustained actual send refusal');
  assert(start.sent>0&&start.firstSentAt>=start.until&&start.channelState==='open'&&start.roomChatChannel,'startup metadata must send after recovery on the room channel');
  assert((recoveryExpectation==='before'||observed.sawQueueExpiry)&&observed.sawChatReady&&!observed.lostChatReady&&observed.samples>0&&observed.openChannelSamples===observed.samples,'queue expiry must coincide with sampled open room and chat-ready state');
  const typed=result.finalFaults.viewer.mediaRecovery?.validExpiredByType;
  if(recoveryExpectation==='after')assert(typed&&typed[faultType]>0,'the candidate must prove selected current metadata expiry');
  else assert.equal(typed,undefined,'the baseline has no typed expiry API');
  assert(heads.rejected>0&&heads.sent>0&&heads.firstSentAt>=heads.until,'source metadata must resume after the clip-time outage');
  // Per-type counters report what normal negotiation actually used. An obsolete
  // profile need not be resent; received coverage and the return prove recovery.
 }

 if(constrained){
  result.constrainedEvidence={hostLink:await h.p.evaluate(()=>window.sameEndConstrainedLink.stats()),observation:await v.p.evaluate(()=>({ ...window.sameEndConstrainedObservation,trace:window.sameEndPilotTest.traceSnapshot().filter(x=>x.event==='fetch-start'||x.event==='fetch-end')})),clipStarts:result.clipAttempts.map(a=>a.startedAtMs),objectFirstPieceMs:null,objectVerifiedService:null,measurementLimit:'Existing trace exposes fetch start/end but not first verified piece or reliable clip object correlation; no RTP capacity inference.'};
  result.constrainedWindowEndMs=Date.now();result.constrainedEvidence.counts={...summarizeConstrainedObservation(result.constrainedEvidence.observation),completed:result.clipAttempts.filter(a=>a.completed).length};const link=result.constrainedEvidence.hostLink;
  assert.equal(link.errors+link.overflows+link.sendFailures+link.closedDrops+link.closedEnqueues+link.otherFailures+link.lossEventsDropped,0,'constrained shaper recorded errors or drops');
  assert(result.clipAttempts.filter(a=>a.completed).length>=constrainedProfile.minimumCompletedClips,'constrained minimum completed clips');
  const boundaries=[result.constrainedWindowStartMs,...result.clipAttempts.map(a=>a.startedAtMs),result.constrainedWindowEndMs];result.constrainedEvidence.maximumObservedGapMs=Math.max(...boundaries.slice(1).map((v,i)=>v-boundaries[i]));assert(result.constrainedEvidence.maximumObservedGapMs<=constrainedProfile.maximumStartGapMs,'constrained maximum clip gap');
  assert(!result.constrainedEvidence.observation.overflow,'constrained observation bound');
  for(const a of result.clipAttempts){const issued=a.clip.clipState?.matchedOfferIssuedAtMs;a.offerDeadlineEvidence={offerIssuedAtMs:issued,startMs:a.startedAtMs};assert(Number.isFinite(issued)&&a.startedAtMs>=issued&&a.startedAtMs-issued<=constrainedProfile.offerToStartDeadlineMs,'constrained offer deadline');}
 }
 if(archiveMode)await archiveRoundTrip(h.p,v.p,v.c,base,invite,renditionCode);
 if(constrained){const link=await h.p.evaluate(()=>window.sameEndConstrainedLink.stats());result.constrainedEvidence.hostLinkAfterAudit=link;assert.equal(link.errors+link.overflows+link.sendFailures+link.closedDrops+link.closedEnqueues+link.otherFailures+link.lossEventsDropped,0,'constrained shaper recorded errors or drops');}

 assert.equal(errors,0,'unexpected HTTP or page error');assert(!expired);result.passed=true;
}catch(e){if(constrained){result.constrainedFailureEvidence={};if(hostPage&&!hostPage.isClosed())try{result.constrainedFailureEvidence.hostLink=await timeout(hostPage.evaluate(()=>window.sameEndConstrainedLink?.stats()??null),2000)}catch{}if(viewerPage&&!viewerPage.isClosed())try{result.constrainedFailureEvidence.observation=await timeout(viewerPage.evaluate(()=>({ ...window.sameEndConstrainedObservation,trace:window.sameEndPilotTest?.traceSnapshot?.().filter(x=>x.event==='fetch-start'||x.event==='fetch-end')})),2000)}catch{}if(result.constrainedFailureEvidence.observation)result.constrainedFailureEvidence.counts={...summarizeConstrainedObservation(result.constrainedFailureEvidence.observation),completed:result.clipAttempts.filter(a=>a.completed).length}}if(viewerPage&&!viewerPage.isClosed())try{result.secondStageHistory=await timeout(readSecondStageHistory(viewerPage),2000)}catch{}const allowed=['post-rejoin audit must use the original recording','ordinary automatic clip must contain roughly thirty seconds','ordinary clip hold sample bound','ordinary clip must keep its audible ownership until return','source sound must stay paused at sampled clip checkpoints','ordinary automatic clip must reach its native ending','capture must continue producing sound across viewer page rejoin','full tail requires a later signed end','full saved tail must keep its source and archive healthy','full saved tail peer must not report failure','full saved tail cursor must remain in the signed interval','full saved tail must not jump or rewind','saved sound must stay held during an automatic clip','full saved tail allows at most two automatic 30 second clips','automatic clip must return to its held source position','full saved tail must use normal playback speed','full saved tail must preserve live playback intent','full saved tail must reach its signed end within the declared budget','the completed cursor must be saved at the signed end','completed rejoin must retain the authoritative finished cursor','completed source must not restart after rejoin','invalid full-tail profile','observed source-audio interval must fit the declared bounded audit','all observed source audio through the signed ending must be verified on disk','source terminal and final audio bytes must be verified independently of the saved cursor','browser wait requires a synchronous predicate','reopened saved tail must sustain normal-speed sound beyond its imported window','recovery control must be visible with readable contrast and its skip warning','original clip audio ranges must be authenticated and complete at audit','saved audio window must contain verified playable objects','saved cursor must match the paused source position','saved source identity required','reopened sound must use the saved source identity','reopened sound must decode at normal speed','reopened sound must resume the saved listening position','ordinary source and receiver must not report an archive gap','invalid archive profile','invalid source-end profile','source recording must stay the same across a clip','normal tab capture requires audio and video','AWS-shaped room required','sound state unavailable','saved source advanced during sounding clip','unexpected HTTP or page error','source return must use normal speed','source audio must decode','clip audio must continue decoding','incoming source coverage must recover while a clip plays','startup fault must exercise sustained actual send refusal','startup metadata must send after recovery on the room channel','actual queue expiry must occur while the room stays chat-ready','source metadata must resume after the clip-time outage','automatic clips must be distinct moments','the same automatic clip must remain in view with advancing frames','queue expiry must coincide with sampled open room and chat-ready state','the candidate must prove selected current metadata expiry','the baseline has no typed expiry API','one connected programme audio link required','programme audio initiator mismatch','diagnostic dashboard must remain closed','constrained shaper recorded errors or drops','constrained minimum completed clips','constrained maximum clip gap','constrained observation bound','constrained offer deadline'];result.failure={stage,reason:e instanceof assert.AssertionError?'assertion-failed':expired?'deadline':'operation-failed',name:['AssertionError','Error','TimeoutError','TypeError','AbortError','SyntaxError'].includes(e?.name)?e.name:'Other',assertion:allowed.includes(e?.message)?e.message:null};result.failureSamples={};for(const [label,page] of [['host',hostPage],['viewer',viewerPage]])if(page&&!page.isClosed())try{result.failureSamples[label]=await timeout(sample(page),2000)}catch{result.failureSamples[label]=null}if(faultType)result.finalFaults={host:result.failureSamples.host?.metadataFault??null,viewer:result.failureSamples.viewer?.metadataFault??null};process.exitCode=1}
finally{if(timer)clearTimeout(timer);const contextResults=await Promise.allSettled(contexts.map(c=>timeout(c.close(),10000)));if(contextResults.some(x=>x.status==='rejected'))result.passed=false;if(owned)try{const closed=await owned.close();result.cleanup={passed:closed?.passed===true};if(!result.cleanup.passed)result.passed=false}catch{result.passed=false}if(server)try{await timeout(new Promise((ok,no)=>server.server.close(e=>e?no(e):ok())),10000)}catch{result.passed=false}if(coordinatorFixture)try{await unlink(coordinatorFixture)}catch{result.passed=false}result.durationMs=Date.now()-begin;if(expired||!result.cleanup?.passed)result.passed=false;await writeFile(report,JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});if(!result.passed)process.exitCode=1}

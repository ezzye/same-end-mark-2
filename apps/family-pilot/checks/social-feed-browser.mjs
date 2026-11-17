import {runAvailableDuringRepair} from './available-during-repair-case.mjs';
import {installClipResumeWireObserver} from './clip-resume-wire-observer.mjs';
import {recognitionNetworkDecision,recordRecognitionNetwork} from './recognition-network-policy.mjs';
import {runRecognitionCaptureCase,installTrackerControlProbe,assertTrackerControlOnly} from './recognition-capture-case.mjs';
import {inspectFixtureWave} from './fixture-wave.mjs';
import {readArchiveFootballFixture} from './archive-football-fixture.mjs';
import {ASR_HTTP_ASSETS} from '../asr-assets.mjs';
import {runDurableAudioCase} from './durable-audio-case.mjs';
import {runReturnedAudioCase} from './returned-audio-case.mjs';
import {runReturnedImagesCase} from './returned-images-case.mjs';
import {runSourceReturnedAudioCase} from './source-returned-audio-case.mjs';
import {runSavedAudioOutageCase,installAudioStartProbe} from './saved-audio-outage-case.mjs';
import {randomBytes} from 'node:crypto';
import {installObservedPreviewBlobs} from './observed-preview-blobs.mjs';
import {readApplicationNotices} from '../dependency-notices.mjs';
// Run ONLY from apps/family-pilot, after rebuilding dist/app.js from frozen source.
// PILOT_BROWSER=/absolute/chrome PILOT_VERSION=x.y.z.w PILOT_REPORT=/private/new/report.json
// PILOT_FFMPEG=/absolute/ffmpeg PILOT_FFPROBE=/absolute/ffprobe node checks/social-feed-browser.mjs
// This is one local publisher and one viewer, never release qualification.
import assert from 'node:assert/strict';
import {runSocialFeedRecovery, installRecoveryOutage} from './social-feed-recovery-case.mjs';
import {makeFixtureCoordinatorSource} from './social-feed-coordinator-fixture.mjs';
import {runFeedRepliesCase} from './feed-replies-case.mjs';
import {runSelectedExportCase} from './selected-export-case.mjs';
import {runOneMomentCase,runUnselectedAudioUpgradeCase} from './one-moment-case.mjs';
import {runSignedTranscriptPeerCase} from './signed-transcript-peer-case.mjs';
import {runDurableViewingCase} from './durable-viewing-case.mjs';
import {runPublicRoomLandingCase,allowedPublicLandingRequest} from './public-room-landing-case.mjs';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,writeFile,readdir,lstat,realpath,unlink} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {launchResourceBrowser} from './owned-resource-browser.mjs';
import {OWNED_RESOURCE_INPUTS} from './owned-resource-inputs.mjs';
import {readBrowserRenditionCode,allowedRenditionCodeRequest} from './rendition-browser-assets.mjs';
import {PAGE_ASSETS} from '../photo-assets.mjs';
import {installSocialFeedObserver,observation,passiveCheckpoint,requirePost,playPost,openImage,decodedAudioEvidence,assertPlayAttribution,assertNoPlaySinceNavigation} from './social-feed-journey-observer.mjs';

const archiveFootball=process.env.PILOT_ARCHIVE_FOOTBALL === '1';
const recognitionNative = process.env.PILOT_RECOGNITION_NATIVE === '1'||archiveFootball;
const durableAudio = process.env.PILOT_DURABLE_AUDIO === '1';
const returnedAudio = process.env.PILOT_RETURNED_AUDIO === '1';
const returnedImages=process.env.PILOT_RETURNED_IMAGES==='1';
const sourceReturnedAudio = process.env.PILOT_SOURCE_RETURNED_AUDIO === '1';
const savedAudioOutage = process.env.PILOT_SAVED_AUDIO_OUTAGE === '1';
const signedTranscript = process.env.PILOT_SIGNED_TRANSCRIPT === '1';
const oneMoment = process.env.PILOT_ONE_MOMENT === '1';
const unselectedAudioUpgrade = process.env.PILOT_UNSELECTED_AUDIO_UPGRADE === '1';
const selectedAudioUpgrade = process.env.PILOT_SELECTED_AUDIO_UPGRADE === '1';
const availableDuringRepair=process.env.PILOT_AVAILABLE_DURING_REPAIR==='1';
const recovery = process.env.PILOT_SOCIAL_RECOVERY === '1'||availableDuringRepair;
assert(!(availableDuringRepair&&process.env.PILOT_SOCIAL_RECOVERY==='1'),'choose one recovery variant');
const durableViewing = process.env.PILOT_DURABLE_VIEWING === '1';
const expandedViewing=durableViewing&&process.env.PILOT_EXPANDED_VIEWING==='1';
const feedReplies = process.env.PILOT_FEED_REPLIES === '1';
const selectedExport = process.env.PILOT_SELECTED_EXPORT === '1';
const publicLanding = process.env.PILOT_PUBLIC_ROOM_LANDING === '1';
assert([recognitionNative,durableAudio,returnedAudio,sourceReturnedAudio,returnedImages,savedAudioOutage,signedTranscript,oneMoment,unselectedAudioUpgrade,selectedAudioUpgrade,recovery,durableViewing,publicLanding,feedReplies,selectedExport].filter(Boolean).length<=1,'choose one case');
let declaredPublicLandingUrl;
const {PILOT_BROWSER:chrome,PILOT_VERSION:version,PILOT_REPORT:report,PILOT_FFMPEG:ffmpeg,PILOT_FFPROBE:ffprobe}=process.env;
if(archiveFootball)assert(process.env.PILOT_ARCHIVE_MANIFEST?.startsWith('/'),'absolute archive manifest required');
assert(chrome?.startsWith('/')&&/^\d+(?:\.\d+){3}$/.test(version||'')&&report?.startsWith('/')&&resolve(report)===report&&ffmpeg?.startsWith('/')&&ffprobe?.startsWith('/'),'absolute browser, report, ffmpeg, ffprobe and exact version required');
const dir=dirname(report),st=await lstat(dir);
assert(st.isDirectory()&&!st.isSymbolicLink()&&st.uid===process.getuid()&&(st.mode&0o777)===0o700&&await realpath(dir)===dir,'report directory must be owned, real and mode 0700');
assert.equal(await lstat(report).catch(e=>e.code==='ENOENT'?null:Promise.reject(e)),null,'report already exists');
const hash=b=>createHash('sha256').update(b).digest('hex'),run=promisify(execFile);
const fixturePaths=['.source.mp4','.source.m4a','.source.jpg',...(availableDuringRepair?['.long.mp4','.long.m4a']:[]),...(returnedImages?['.extra.jpg']:[])].map(x=>report+x);
const screenshotPaths=Object.fromEntries(['text','image','audio','video','draft',...(publicLanding?['chat','desktop']:[]),...(feedReplies?['replies','reply-draft','missing-reply','evicted-draft']:[]),...(selectedExport?['export-preview','export-audio','export-image','export-own-text']:[]),...(signedTranscript?['signed-transcript-mobile','signed-transcript-desktop']:[])].map(name=>[name,report+'.viewer-'+name+'.png']));
const recognitionArtifacts=recognitionNative?['.captured.mp4','.post.png','.share-preview.png',...(archiveFootball?['.captured-audio.m4a','.archive-picture.png','.share-prepared.png']:[])].map(s=>report+s):[];
for(const p of [...fixturePaths,...Object.values(screenshotPaths),...recognitionArtifacts])assert.equal(await lstat(p).catch(e=>e.code==='ENOENT'?null:Promise.reject(e)),null,'fixture path already exists');
const profile={durationSeconds:30,video:'ffmpeg testsrc2 320x180 15fps, H.264 and 440Hz AAC',audio:'440Hz AAC audio-only',image:'JPEG extracted from source at 2 seconds',stagedPosts:5,network:'one Mac, loopback only, two contexts',elapsedLimitMs:recognitionNative?480000:recovery?300000:360000,storage:'application temporary storage default',audibility:'native decoded bytes; no human hearing claim',representations:'real signed parent, audio and still; receiver video preparation and host supplementary generation disabled only for deterministic staging; default finite capture generation restored in separate case'};
const result={schema:recovery?'same-end-social-feed-recovery/1':'same-end-social-feed-two-peer/1',profile,passed:false,checks:{},evidence:{},diagnostics:[],failure:null,cleanup:null,limits:['one publisher only; two authorised simultaneous sharers not tested','no physical device, separate network, WAN, TURN or full-event claim','generated fixture captions supplied by test; ASR, AI and actual football editorial quality not assessed','same-context close/rejoin does not establish durable partial transfer or general draft persistence','no deterministic held in-flight completion or preemption negative','mixed-format default automatic preparation is not separately qualified']};
if(recognitionNative){result.evidence.recognitionNetwork={entries:[],overflow:false};result.schema='same-end-recognition-native/1';result.profile.stagedPosts=1;result.profile.video='actual browser capture of generated moving canvas';result.profile.audio='vetted fictional spoken WAV played into the captured tab';result.profile.representations='Actual automatic capture of vetted synthetic spoken WAV and moving canvas; opted-in local ASR; AI provider unavailable';result.limits=['One local host and viewer, one Mac, no separate network or physical device','Generated fictional speech only; no human listening or editorial acceptance','Primary publisher only; no additional publisher recovery qualification','Completion checks cannot establish ASR accuracy or picture correspondence'];}
if(archiveFootball){result.schema='same-end-archive-football-recognition/1';result.profile.video='CC BY historical Qatar/Ecuador archive, repeated';result.profile.audio='original stadium sound mixed with generated English narration';result.profile.image='still derived from actual captured archive clip';result.profile.representations='Actual local archive capture and peer transfer; receiver manually stages audio then video; local speech recognition; no provider';result.limits=['One host and viewer on one Mac; no separate network or physical device','Historical archive repeats one goal; narration is generated','Recognition may be wrong and editor review remains open','No human listening or owner acceptance claim'];}
if(returnedImages){result.schema='same-end-returned-images/1';result.profile.stagedPosts=2;result.profile.network='one Mac, loopback, four independent contexts';result.profile.representations='owner and UI-authorised second publisher, signed primary and extra JPEG, returning saved holder, fresh newcomer';result.limits=['Generated fixture, no tab capture, phone, WAN, human editorial acceptance or actual expiry claim'];}
if(sourceReturnedAudio){result.schema='same-end-source-returned-audio/1';result.profile.stagedPosts=1;result.profile.network='one Mac, loopback only, four independent contexts';result.profile.representations='UI-authorised additional publisher, generated signed AAC, committed holder, absent publisher and owner, returning holder and fresh newcomer';result.limits=['No screen capture, physical hearing, separate device, WAN or owner acceptance claim','Generated fixture publication; no actual room expiry or invalid admission claim'];}
if(returnedAudio){result.schema='same-end-returned-audio/1';result.profile.stagedPosts=1;result.profile.network='one Mac, loopback only, three independent contexts';result.profile.representations='Source-signed generated AAC, committed holder, absent original, returning holder and fresh newcomer';result.limits.push('current room and source admission required; no actual expiry, invalid admission, physical hearing or WAN claim');}
if(durableAudio){result.schema='same-end-durable-audio/1';result.profile.stagedPosts=1;result.profile.representations='Source-signed generated AAC over peer; ordinary automatic preparation, page reopen and sole source departure';result.limits.push('signed room expiry checked future; actual expiry and wrong-room negatives require separate tests');}
if(savedAudioOutage){result.schema='same-end-saved-audio-outage/1';result.profile.stagedPosts=1;result.profile.representations='One source-signed AAC post received before local coordinator loss';}
if(signedTranscript){result.schema='same-end-signed-transcript-peer/1';result.profile.stagedPosts=2;result.profile.representations='Two generated source-signed clips and a controlled source-signed transcript and positions, delivered via local peer link';result.limits.push('controlled text and fixture positions are not ASR or semantic editorial evidence');}
if(oneMoment){result.schema='same-end-one-moment-trial/1';result.profile.stagedPosts=1;result.profile.representations='One signed parent and peer-delivered image, audio and video, staged with automatic video preparation disabled';}
if(unselectedAudioUpgrade){result.schema='same-end-unselected-audio-upgrade/1';result.profile.stagedPosts=1;result.profile.representations='One signed parent and peer-delivered audio and video, staged with automatic video preparation disabled';}
if(selectedAudioUpgrade){result.schema='same-end-selected-audio-upgrade/1';result.profile.stagedPosts=1;result.profile.representations='One signed parent; audio remains selected during manual video preparation, then the same post is explicitly played as video';}
if(publicLanding)result.limits.push('later reopen tests use the original private host invitation; persistence of the approved requester invitation is not tested');
if(feedReplies){result.schema='same-end-feed-replies-trial/1';result.profile.stagedPosts=1;result.profile.representations='One signed finite video and ordinary two-way chat/replies; real viewer page reopen exposes an unavailable parent';}
if(selectedExport){result.schema='same-end-selected-export-trial/1';result.profile.stagedPosts=1;result.profile.representations='One signed parent with video, audio and image; distinct source-author grants, actual downloads, native-file stubs and own text with safe public link';result.limits.push('native sharing and clipboard use browser stubs; no real external target or social post');}
if(durableViewing){result.schema='same-end-durable-viewing-trial/1';result.profile.stagedPosts=expandedViewing?3:2;result.profile.representations='Two signed posts and real page close; explicit video and audio play before and after restore';result.limits=['one publisher and viewer on one Mac','no WAN, physical device, human hearing or full-event claim','other durable feed and multi-sharer acceptance remains open'];}
if(recovery){result.profile.stagedPosts=availableDuringRepair?2:1;result.profile.representations='One signed finite video post, real peer pieces and receiver page close; all holders temporarily disconnected; explicit native playback after repair';result.limits=['one publisher; no multipublisher acceptance','same Mac and local coordinator; no separate network or physical-device acceptance','candidate pieces committed in IndexedDB are revalidated against peer metadata; no unperformed perceptual listening claim','five-minute candidate reuse eligibility (physical cleanup is lazy) and 64 metadata posts are not a full-event retention qualification','does not establish durable reading anchors, drafts, per-post positions, transcript-only records or all supplementary asset bytes'];}
if(availableDuringRepair){result.schema='same-end-available-during-repair/1';result.profile.representations='Two separately signed generated posts: 30-second missing video and 90-second retained sound; explicit pause and resume, then sound continues during peer repair';}
let server,owned,coordinatorFixture,contexts=[],pages=[],timer,expired=false,stage='setup',host,viewer,inputsBefore,inputsAfter,paths=[];
const begin=Date.now(),deadline=begin+profile.elapsedLimitMs;
const remaining=()=>Math.max(1,deadline-Date.now());
const bounded=(p,ms=30000)=>{let t;return Promise.race([p,new Promise((_,reject)=>{t=setTimeout(()=>reject(Error('bounded timeout')),Math.min(ms,remaining()))})]).finally(()=>clearTimeout(t))};
const cleanupBounded=(p,ms)=>{let t;return Promise.race([p,new Promise((_,reject)=>{t=setTimeout(()=>reject(Error('cleanup timeout')),ms)})]).finally(()=>clearTimeout(t))};
const wait=(p,fn,arg,ms=30000)=>{assert(fn.constructor.name!=='AsyncFunction');return p.waitForFunction(fn,arg,{timeout:Math.min(ms,remaining()),polling:200})};
const ready=p=>wait(p,()=>document.querySelector('#chat-status')?.textContent.startsWith('1 chat connection')&&!document.querySelector('#chat-send')?.disabled,undefined,40000);
const walk=async dir=>(await readdir(dir,{recursive:true,withFileTypes:true})).filter(e=>e.isFile()).map(e=>resolve(e.parentPath||e.path,e.name));
const inputs=async()=>Object.fromEntries(await Promise.all(paths.map(async p=>[p,hash(await readFile(p))])));
const mark=(key,value=true)=>{result.checks[key]=value};
const limited=(list,value)=>{if(list.length<50)list.push(value);else if(!list.some(x=>x.type==='overflow'))list.push({type:'overflow'})};
function observeRequests(p,base,renditionCode){
 p.on('pageerror',e=>limited(result.diagnostics,{type:'pageerror',name:['Error','TypeError','ReferenceError','RangeError','DOMException'].includes(e?.name)?e.name:'Other'}));
 p.on('request',r=>{try{if(allowedRenditionCodeRequest(renditionCode,new URL(base).origin,r.url(),r.method(),r.postData()) || allowedPublicLandingRequest(r,declaredPublicLandingUrl))return;const u=new URL(r.url());if(!['http:','https:'].includes(u.protocol))return;const directory=u.pathname==='/api/directory'&&['GET','POST'].includes(r.method());if(u.origin!==new URL(base).origin||u.search||(!directory&&!['/','/app.js','/api/config','/api/rooms','/api/socket-ticket',...Object.keys(PAGE_ASSETS),...(recognitionNative?Object.keys(ASR_HTTP_ASSETS):[])].includes(u.pathname)))limited(result.diagnostics,{type:'http',category:u.origin!==new URL(base).origin?'external':u.pathname.startsWith('/api/')?'other-api':'other',query:!!u.search})}catch{limited(result.diagnostics,{type:'http-parse'})}});
}
const captions={text:'Generated test pattern: this is the complete text-only fallback for a synthetic moment.',image:'Generated test pattern: a still frame from the moving synthetic picture.',audio:'Generated test pattern: a 440 Hz tone accompanies the moving picture.',video:'Generated test pattern: moving colours and a 440 Hz tone play together.',switchAudio:'Generated test pattern: another tone post checks switching and listening position.'};
const privateReceipt=card=>({clipId:card.clipId,caption:card.caption,manifestSha256:card.manifest.sha256,manifestInfoHash:card.manifest.infoHash,objectCount:card.objectCount,totalBytes:card.totalBytes,durationMs:card.durationMs,issuedAtMs:card.issuedAtMs});
async function screenshot(page,name,id){
 const path=screenshotPaths[name];assert(path,'undeclared screenshot');
 if(id){const rows=page.locator('li[data-entry-type="clip"]');let target;for(let i=0;i<await rows.count();i++)if(await rows.nth(i).getAttribute('data-clip-id')===id){assert(!target,'duplicate screenshot parent');target=rows.nth(i)}assert(target,'screenshot parent unavailable');await target.scrollIntoViewIfNeeded()}
 const bytes=await bounded(page.screenshot({fullPage:false,mask:[page.locator('#invite-input'),page.locator('#invite-output')],maskColor:'#222'}),10000);
 assert(bytes.length>0&&bytes.length<=5*1024*1024,'screenshot size bound');await writeFile(path,bytes,{flag:'wx',mode:0o600});
 (result.evidence.screenshots??=[]).push({name,path,bytes:bytes.length,sha256:hash(bytes)});
}
async function actualPost(host,viewer,objects,caption,durationMs=30000){
 const card=await host.evaluate(async({objects,caption,durationMs})=>{
  const t=window.sameEndPilotTest;
  if(typeof t?.publishFixtureClip!=='function'||typeof t?.publishFixtureAsset!=='function')throw Error('MISSING_SIGNED_FIXTURE_API');
  return t.publishFixtureClip(objects.map(o=>({...o,bytes:Uint8Array.from(o.bytes)})),durationMs,caption);
 },{objects,caption,durationMs});
 assert(card?.clipId&&card?.signature&&card?.manifest?.sha256,'signed parent receipt required');
 (result.evidence.receipts??=[]).push(privateReceipt(card));
 await wait(viewer,id=>window.__socialWire?.cards.some(c=>c.type==='clip-card'&&c.clipId===id),card.clipId,45000);
 return card;
}
async function asset(host,viewer,card,kind,bytes,durationMs=30000,isExtra=false){
 const value=await host.evaluate(async({id,kind,bytes,durationMs,isExtra})=>window.sameEndPilotTest.publishFixtureAsset(id,kind,kind==='audio'?{bytes:Uint8Array.from(bytes),durationMs}:{bytes:Uint8Array.from(bytes),width:320,height:180,atMs:isExtra?9000:2000,extra:isExtra}),{id:card.clipId,kind,bytes:[...bytes],durationMs,isExtra});
 assert(value?.signature&&value?.clipId===card.clipId&&value?.manifestSha256===card.manifest.sha256,'signed asset and exact parent required');
 const descriptor=kind==='audio'?value.audioDescriptor:value.imageDescriptor;(result.evidence.assetReceipts??=[]).push({kind,clipId:value.clipId,sha256:descriptor.sha256,infoHash:descriptor.infoHash,bytes:descriptor.lengthBytes});
 await wait(viewer,({id,kind,isExtra})=>window.__socialWire?.cards.some(c=>c.clipId===id&&c.type===(kind==='audio'?'clip-audio-asset-card':isExtra?'clip-still-v2-card':'clip-still-card')),{id:card.clipId,kind,isExtra},45000);
 return value;
}
async function prepareVideo(page,id){
 const rows=page.locator('li[data-entry-type="clip"]');let row;
 for(let i=0;i<await rows.count();i++)if(await rows.nth(i).getAttribute('data-clip-id')===id)row=rows.nth(i);
 assert(row,'parent missing for video preparation');await row.locator('details > summary').click();
 const get=row.locator('[data-action="get"]');await get.waitFor({state:'visible'});await wait(page,id=>{const r=[...document.querySelectorAll('li[data-entry-type="clip"]')].find(x=>x.dataset.clipId===id);return r?.querySelector('[data-action="get"]')?.getAttribute('aria-disabled')==='false'},id,30000);
 await get.click();
}
async function inspectPlayingBlob(page,kind){
 return page.evaluate(async kind=>{
  const id=kind==='video'?'clip-player':'clip-audio-player',e=document.getElementById(id);
  return window.__socialInspect(window.__observedPreviewBlobs.get(e?.src));
 },kind);
}
async function pause(page,kind){
 const media=kind==='video'?'clip-player':'clip-audio-player',button=kind==='video'?'watch-pause-current':'audio-pause-current';
 await page.locator('#'+button).click();await wait(page,id=>document.getElementById(id)?.paused,media,10000);
 const first=await observation(page);await page.waitForTimeout(700);const second=await observation(page);
 const a=first.media.find(x=>x.id===media),b=second.media.find(x=>x.id===media);assert(Math.abs(b.time-a.time)<.15,'paused position advanced');return {first,second};
}
async function resume(page,kind,id){
 const media=kind==='video'?'clip-player':'clip-audio-player',button=kind==='video'?'watch-resume':'audio-resume',before=await observation(page),prior=before.media.find(x=>x.id===media)?.time;
 await page.locator('#'+button).click();await wait(page,({media,id,prior})=>{const e=document.getElementById(media);return e&&!e.paused&&e.currentTime>=prior&&e.closest('li[data-clip-id]')?.dataset.clipId===id},{media,id,prior},20000);
 const after=await observation(page);assert(after.observer.clicks.slice(before.observer.clicks.length).some(x=>x.id===button&&x.post===id),'trusted resume belongs to selected post');const nativeCall=assertPlayAttribution(before,after,id,media);return {before,after,nativeCall};
}
try{
 stage='freeze-inputs';
 const archive=archiveFootball?await readArchiveFootballFixture(process.env.PILOT_ARCHIVE_MANIFEST):undefined;
 const renditionCode=await readBrowserRenditionCode();
 paths=[...new Set([...(await Promise.all(['src','dist','infra','assets','node_modules'].map(walk))).flat(),...(await readdir('.')).filter(x=>/\.(mjs|mts|json)$/.test(x)).map(x=>resolve(x)),...OWNED_RESOURCE_INPUTS.map(x=>resolve(x)),...renditionCode.inputPaths.map(x=>resolve(x)),resolve('index.html'),resolve('../../docs/verification/available-during-repair-20261114.md'),resolve('checks/available-during-repair-case.mjs'),resolve('checks/available-during-repair-case.test.mjs'),resolve('checks/observed-preview-blobs.mjs'),resolve('checks/observed-preview-blobs.test.mjs'),resolve('checks/social-feed-browser.mjs'),...(recognitionNative?[resolve('checks/recognition-capture-case.mjs'),...(archiveFootball?[resolve('checks/archive-football-fixture.mjs'),resolve(process.env.PILOT_ARCHIVE_MANIFEST),archive.manifest.htmlPath,archive.manifest.videoPath,archive.manifest.narrationPath]:[]),resolve('checks/recognition-network-policy.mjs'),resolve('checks/recognition-network-policy.test.mjs'),resolve('checks/recognition-capture-case.test.mjs'),resolve('checks/fixture-wave.mjs'),resolve('checks/fixtures/fictional-football-72s.wav'),resolve('checks/fixtures/fictional-football-72s.json')]:[]),resolve('checks/durable-audio-case.mjs'),resolve('checks/returned-audio-case.mjs'),resolve('checks/source-returned-audio-case.mjs'),resolve('checks/returned-images-case.mjs'),resolve('checks/durable-audio-case.test.mjs'),resolve('checks/saved-audio-outage-case.mjs'),resolve('checks/saved-audio-outage-case.test.mjs'),resolve('checks/social-feed-journey-observer.mjs'),resolve('checks/social-feed-recovery-case.mjs'),resolve('checks/social-feed-coordinator-fixture.mjs'),resolve('checks/durable-viewing-case.mjs'),resolve('checks/feed-replies-case.mjs'),resolve('checks/selected-export-case.mjs'),resolve('checks/one-moment-case.mjs'),resolve('checks/signed-transcript-peer-case.mjs'),resolve('checks/public-room-landing-case.mjs'),resolve('checks/clip-resume-wire-observer.mjs'),resolve('checks/rendition-browser-assets.mjs'),await realpath(chrome),await realpath(ffmpeg),await realpath(ffprobe),await realpath(process.execPath)])].sort();
 inputsBefore=await bounded(inputs(),30000);result.inputCount=paths.length;
 const notices = await readApplicationNotices();
 const rebuilt=await build({entryPoints:['src/app.ts'],bundle:true,platform:'browser',format:'iife',write:false,target:['chrome120','safari17'],sourcemap:false,banner:{js:notices.join('\n')}});
 assert.equal(hash(rebuilt.outputFiles[0].contents),hash(await readFile('dist/app.js')),'served application bundle must match frozen source');mark('servedBundleMatchesSource');
 stage='generate-fixture';
 const [movie,audio,image]=fixturePaths;
 await bounded(run(ffmpeg,['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=320x180:rate=15','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','30','-c:v','libx264','-profile:v','baseline','-level:v','3.0','-pix_fmt','yuv420p','-g','30','-keyint_min','30','-sc_threshold','0','-bf','0',...(recovery?['-b:v',availableDuringRepair?'360k':'600k','-minrate',availableDuringRepair?'360k':'600k','-maxrate',availableDuringRepair?'360k':'600k','-bufsize',availableDuringRepair?'720k':'1200k']:[]),'-c:a','aac','-b:a','64k','-movflags','empty_moov+default_base_moof+frag_keyframe','-n',movie],{timeout:45000,maxBuffer:1024*1024}),50000);
 await bounded(run(ffmpeg,['-hide_banner','-loglevel','error','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','30','-c:a','aac','-b:a','64k','-movflags','+faststart','-n',audio],{timeout:45000,maxBuffer:1024*1024}),50000);
 await bounded(run(ffmpeg,['-hide_banner','-loglevel','error','-ss','2','-i',movie,'-frames:v','1','-q:v','4','-n',image],{timeout:30000,maxBuffer:1024*1024}),35000);
 if(availableDuringRepair){const [, , ,longMovie,longAudio]=fixturePaths;await bounded(run(ffmpeg,['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=320x180:rate=15','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','90','-c:v','libx264','-profile:v','baseline','-level:v','3.0','-pix_fmt','yuv420p','-g','30','-keyint_min','30','-sc_threshold','0','-bf','0','-b:v','180k','-c:a','aac','-b:a','64k','-movflags','empty_moov+default_base_moof+frag_keyframe','-n',longMovie],{timeout:60000,maxBuffer:1024*1024}),65000);await bounded(run(ffmpeg,['-hide_banner','-loglevel','error','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','90','-c:a','aac','-b:a','64k','-movflags','+faststart','-n',longAudio],{timeout:45000,maxBuffer:1024*1024}),50000)}
 if(returnedImages)await bounded(run(ffmpeg,['-hide_banner','-loglevel','error','-ss','9','-i',movie,'-frames:v','1','-q:v','4','-n',fixturePaths[3]],{timeout:30000,maxBuffer:1024*1024}),35000);
 const [movieBytes,audioBytes,imageBytes,extraImageBytes]=await Promise.all(fixturePaths.map(p=>readFile(p)));
 if(savedAudioOutage||durableAudio||returnedAudio||sourceReturnedAudio){const analysis=await bounded(run(ffmpeg,['-hide_banner','-i',audio,'-af','volumedetect','-f','null','-'],{timeout:15000,maxBuffer:1024*1024}),20000);const m=analysis.stderr.match(/mean_volume:\s*(-?[\d.]+) dB/);assert(m&&Number(m[1]) > -60,'fixture must decode to non-silent audio');result.evidence.offlineAudioAnalysis={meanDb:Number(m[1]),method:'ffmpeg volumedetect of generated AAC fixture',humanListening:false};}
 const probe=async p=>JSON.parse((await run(ffprobe,['-v','error','-show_entries','stream=codec_name,codec_type,width,height,sample_rate,channels:format=duration','-of','json',p],{timeout:10000,maxBuffer:1024*1024})).stdout);
 const [videoInfo,audioInfo,imageInfo]=await Promise.all(fixturePaths.map(probe));
 assert(videoInfo.streams.some(s=>s.codec_type==='video'&&s.codec_name==='h264'&&s.width===320&&s.height===180)&&videoInfo.streams.some(s=>s.codec_type==='audio'&&s.codec_name==='aac'),'source H.264 and AAC required');
 assert(audioInfo.streams.length===1&&audioInfo.streams[0].codec_name==='aac'&&imageInfo.streams.some(s=>s.codec_name==='mjpeg'&&s.width===320&&s.height===180),'AAC-only and JPEG fixture required');
 assert(imageBytes.length<=48*1024&&audioBytes.length<=1024*1024&&movieBytes.length<=4*1024*1024,'fixture exceeds declared bounds');
 const boxes=[];for(let at=0;at<movieBytes.length;){const size=movieBytes.readUInt32BE(at),type=movieBytes.toString('ascii',at+4,at+8);assert(size>=8&&at+size<=movieBytes.length,'invalid MP4 box');boxes.push({type,bytes:movieBytes.subarray(at,at+size)});at+=size}
 const heads=boxes.filter(x=>x.type==='ftyp'||x.type==='moov'),frags=[];for(let i=0;i<boxes.length;i++)if(boxes[i].type==='moof'){assert.equal(boxes[i+1]?.type,'mdat');frags.push(Buffer.concat([boxes[i].bytes,boxes[++i].bytes]))}
 assert.equal(heads.length,2);assert.equal(frags.length,15,'fifteen two-second media objects expected');
 const init=Buffer.concat(heads.map(x=>x.bytes)),avcc=init.indexOf(Buffer.from('avcC'));assert(avcc>0&&init[avcc+4]===1,'H.264 configuration missing');
 const avc=init.subarray(avcc+5,avcc+8).toString('hex'),mime=`video/mp4; codecs="avc1.${avc}, mp4a.40.2"`,sourcePlayable=Buffer.concat([init,...frags]);
 const inputObjects=[{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime,codecConfigId:'r72-generated',bytes:[...init]},...frags.map((b,i)=>({kind:'media',track:'muxed',sequence:i+1,mediaStartMs:i*2000,durationMs:2000,mime,codecConfigId:'r72-generated',bytes:[...b]}))];
 // Qualify generated transport metadata before starting a browser. A long
 // playable post consists of finite media objects within the protocol bounds.
 let longInputObjects,longAudioBytes;
 if(availableDuringRepair){const longMovieBytes=await readFile(fixturePaths[3]);longAudioBytes=await readFile(fixturePaths[4]);assert(longMovieBytes.length<=4*1024*1024&&longAudioBytes.length<=1024*1024,'long fixture bounds');const longInfo=await probe(fixturePaths[4]);assert(longInfo.streams.length===1&&longInfo.streams[0].codec_name==='aac'&&Math.abs(Number(longInfo.format.duration)-90)<.25,'long AAC must be 90 seconds');const longBoxes=[];for(let at=0;at<longMovieBytes.length;){const size=longMovieBytes.readUInt32BE(at),type=longMovieBytes.toString('ascii',at+4,at+8);assert(size>=8&&at+size<=longMovieBytes.length);longBoxes.push({type,bytes:longMovieBytes.subarray(at,at+size)});at+=size}const h=longBoxes.filter(x=>x.type==='ftyp'||x.type==='moov'),f=[];for(let i=0;i<longBoxes.length;i++)if(longBoxes[i].type==='moof'){assert.equal(longBoxes[i+1]?.type,'mdat');f.push(Buffer.concat([longBoxes[i].bytes,longBoxes[++i].bytes]))}assert.equal(h.length,2);assert.equal(f.length,45);const longInit=Buffer.concat(h.map(x=>x.bytes)),longAvcc=longInit.indexOf(Buffer.from('avcC'));assert(longAvcc>0&&longInit[longAvcc+4]===1);const longMime=`video/mp4; codecs="avc1.${longInit.subarray(longAvcc+5,longAvcc+8).toString('hex')}, mp4a.40.2"`;longInputObjects=[{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:longMime,codecConfigId:'r125-long-generated',bytes:[...longInit]},...f.map((b,i)=>({kind:'media',track:'muxed',sequence:i+1,mediaStartMs:i*2000,durationMs:2000,mime:longMime,codecConfigId:'r125-long-generated',bytes:[...b]}))];result.evidence.longFixture={durationMs:90000,audioSha256:hash(longAudioBytes),audioBytes:longAudioBytes.length,videoBytes:longMovieBytes.length}}
 const metadata=await build({stdin:{contents:"export {validateDescriptor} from './src/authority'; export {buildObjectInfo} from './src/object-integrity';",resolveDir:process.cwd(),loader:'ts'},bundle:true,write:false,platform:'node',format:'esm'});
 const {validateDescriptor,buildObjectInfo}=await import('data:text/javascript;base64,'+Buffer.from(metadata.outputFiles[0].contents).toString('base64'));
 for(const object of [...inputObjects,...(longInputObjects??[])]){const {bytes,...fields}=object,data=Uint8Array.from(bytes),{info}=await buildObjectInfo(data);validateDescriptor({...fields,lengthBytes:data.length,infoHash:createHash('sha1').update(info).digest('hex'),sha256:hash(data)})}
 result.evidence.fixtureObjectMetadataValidated=inputObjects.length+(longInputObjects?.length??0);
 result.evidence.sourceAssets={movie:{sha256:hash(movieBytes),playableSha256:hash(sourcePlayable),bytes:movieBytes.length,streams:videoInfo.streams,duration:videoInfo.format.duration,mime},audio:{sha256:hash(audioBytes),bytes:audioBytes.length,streams:audioInfo.streams,duration:audioInfo.format.duration},image:{sha256:hash(imageBytes),bytes:imageBytes.length,streams:imageInfo.streams,sourceTimeSeconds:2},captions};
 if(recognitionNative){result.evidence.unusedHarnessFixture=result.evidence.sourceAssets;delete result.evidence.sourceAssets;}
 stage='prepare-inspector';
 const inspector=await build({stdin:{contents:`
import {Input,BlobSource,MP4} from 'mediabunny';
import {installClipResumeWireObserver} from './checks/clip-resume-wire-observer.mjs';
if(${recovery})window.__recoveryWire=installClipResumeWireObserver();
import {validateClipCard,validateClipManifest} from './src/clip-contract';
import {validateClipRecognition} from './src/clip-caption-room';
window.__socialValidateRecognition=(card,proof)=>validateClipRecognition(proof,card.roomId,card.sourceKey,card);
import {validateClipAudioAssetCard} from './src/clip-audio-asset-contract';
import {AUDIO_FRAGMENT_SIZE,AUDIO_FRAGMENT_CONFIG,validateAudioFragmentCard,validateAudioFragmentManifest} from './src/clip-audio-fragment-contract';
import {buildObjectInfo} from './src/object-integrity';
window.__socialExpectedAudioParts=async raw=>{
 const bytes=new Uint8Array(raw),out=[];
 for(let offset=0;offset<bytes.length;offset+=AUDIO_FRAGMENT_SIZE){
  const {info}=await buildObjectInfo(bytes.subarray(offset,offset+AUDIO_FRAGMENT_SIZE));
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-1',info));
  out.push(Array.from(digest,x=>x.toString(16).padStart(2,'0')).join(''));
 }
 return out;
};
import {validateClipStillCard} from './src/clip-still-contract';
import {validateTranscript} from './src/transcript-room';
import {validateProgrammePosition} from './src/programme-position';
window.__validateTranscriptFixture=(clip,entry,positions)=>{validateClipCard(clip,clip.roomId,clip.sourceKey);validateTranscript(entry,clip.roomId,clip.sourceKey);for(const p of positions){const subject=p.subject.kind==='clip'?{signature:clip.signature,expiresAtMs:clip.expiresAtMs,durationMs:clip.durationMs}:{signature:entry.signature};validateProgrammePosition(p,clip.roomId,clip.sourceKey,subject)}return true};
import {verifyObjectBytes} from './src/object-integrity';
window.__socialInspect=async blob=>{const input=new Input({source:new BlobSource(blob),formats:[MP4]});try{const video=await input.getVideoTracks(),audio=await input.getAudioTracks();const data=await blob.arrayBuffer();return {videoCount:video.length,audioCount:audio.length,videoCodec:video.length===1?await video[0].getCodecParameterString():null,audioCodec:audio.length===1?await audio[0].getCodecParameterString():null,bytes:blob.size,sha256:[...new Uint8Array(await crypto.subtle.digest('SHA-256',data))].map(x=>x.toString(16).padStart(2,'0')).join('')}}finally{input.dispose()}};
window.__socialValidateCards=(parent,audio,image)=>{validateClipCard(parent,parent.roomId,parent.sourceKey);if(audio)validateClipAudioAssetCard(audio,parent.roomId,parent.sourceKey,parent);if(image)validateClipStillCard(image,parent.roomId,parent.sourceKey,parent);return true};
window.__socialValidateAudioFragment=(fragment,audio,parent)=>validateAudioFragmentCard(fragment,audio,parent);
window.__socialFragmentProof=async (fragment,audio,parent)=>{
 validateAudioFragmentCard(fragment,audio,parent);
 const bytes=new Uint8Array(await window.__socialAudioProofBlob.arrayBuffer());
 if(!await verifyObjectBytes(bytes,audio.audioDescriptor))throw Error('Played audio integrity failed');
 const hex=bytes=>Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join(''),objects=[];
 for(let offset=0;offset<bytes.length;offset+=AUDIO_FRAGMENT_SIZE){
  const part=bytes.slice(offset,offset+AUDIO_FRAGMENT_SIZE),{info}=await buildObjectInfo(part);
  objects.push({kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'application/octet-stream',codecConfigId:AUDIO_FRAGMENT_CONFIG,lengthBytes:part.length,infoHash:hex(new Uint8Array(await crypto.subtle.digest('SHA-1',info))),sha256:hex(new Uint8Array(await crypto.subtle.digest('SHA-256',part)))});
 }
 const manifest=new TextEncoder().encode(JSON.stringify({version:'semk2-audio-fragments/1',audioSha256:audio.audioDescriptor.sha256,objects}));
 if(!await verifyObjectBytes(manifest,fragment.manifest))throw Error('Reconstructed signed fragment manifest differs');
 return validateAudioFragmentManifest(JSON.parse(new TextDecoder().decode(manifest)),audio).map(d=>d.infoHash);
};
window.__socialDiskProof=async parent=>{
 const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('same-end-temporary-clips-v1');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)}),ns=JSON.stringify([parent.roomId,parent.sourceKey]);
 const request=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)}),done=tx=>new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=tx.onabort=()=>reject(tx.error)});
 try{const tx=db.transaction(['clips-v2','parts-v2'],'readonly'),complete=done(tx),headerP=request(tx.objectStore('clips-v2').get([ns,parent.clipId])),partP=request(tx.objectStore('parts-v2').get([ns,parent.clipId,0]));const [header,part]=await Promise.all([headerP,partP]);await complete;if(!header||!part||header.card.signature!==parent.signature||JSON.stringify(part.descriptor)!==JSON.stringify(parent.manifest))throw Error('Verified disk manifest absent');validateClipCard(header.card,parent.roomId,parent.sourceKey);const bytes=new Uint8Array(await part.data.arrayBuffer());if(!await verifyObjectBytes(bytes,parent.manifest))throw Error('Manifest integrity failed');const m=validateClipManifest(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),parent);const t=db.transaction(['clips-v2','parts-v2'],'readonly'),finished=done(t),jobs=m.objects.map((_,i)=>request(t.objectStore('parts-v2').get([ns,parent.clipId,i+1]))),rows=await Promise.all(jobs);await finished;for(let i=0;i<rows.length;i++){const row=rows[i],d=m.objects[i];if(!row||JSON.stringify(row.descriptor)!==JSON.stringify(d)||!await verifyObjectBytes(new Uint8Array(await row.data.arrayBuffer()),d))throw Error('Part integrity failed')}return {valid:true,mime:m.objects[0].mime,objects:m.objects.length,hashes:m.objects.map(x=>x.infoHash)}}finally{db.close()}
};`,resolveDir:process.cwd(),sourcefile:'social-feed-inspector.ts',loader:'ts'},bundle:true,platform:'browser',format:'iife',write:false});
 const inspectorScript=Buffer.from(inspector.outputFiles[0].contents).toString();result.evidence.inspectorSha256=hash(inspectorScript);
 stage='local-coordinator';
 const original=await readFile('server.mjs','utf8');
 let coordinator=makeFixtureCoordinatorSource(original,{localRoomId:savedAudioOutage||recognitionNative}).replaceAll('import.meta.url',JSON.stringify(pathToFileURL(resolve('server.mjs')).href));
 if(archiveFootball){
  // Only the fixture coordinator permits this DNS-mapped loopback origin.
  const hosts='for(const origin of allowedOrigins){try{validHosts.add(new URL(origin).host)}catch{}}';
  const originCheck='return allowedOrigins.has(origin)||((host===';
  assert(coordinator.includes(hosts)&&coordinator.includes(originCheck),'fixture origin guards changed');
  coordinator=coordinator.replace(hosts,hosts+'validHosts.add(`archive.sameend.com:${port}`);').replace(originCheck,'return (host===`archive.sameend.com:${port}`&&origin===`http://${host}`)||allowedOrigins.has(origin)||((host===');
 }
 coordinator=coordinator.replace(/(from\s*['"])(\.\/[^'"]+)(['"])/g,(_m,a,p,b)=>a+pathToFileURL(resolve(p)).href+b).replace("from 'ws'","from '"+import.meta.resolve('ws')+"'");
 const coordinatorPath=report+'.coordinator.mjs';await writeFile(coordinatorPath,coordinator,{flag:'wx',mode:0o600});coordinatorFixture=coordinatorPath;
 const {createControlServer}=await import(pathToFileURL(coordinatorFixture).href);
 const stateFile=report+'.state.json', coordinatorSecret=randomBytes(32).toString('base64url');
 const coordinatorOptions={testMode:true,maxPeers:8,iceServers:[],...(!recognitionNative?{commentaryGenerate:async()=>{throw Error('provider disabled')}}:{}),...(savedAudioOutage?{stateFile,createSecret:coordinatorSecret}:{})};
 server=createControlServer(coordinatorOptions);
 await bounded(new Promise((ok,no)=>{server.server.once('error',no);server.server.listen(0,'127.0.0.1',ok)}));const loopbackBase=`http://127.0.0.1:${server.server.address().port}/`;const base=archiveFootball?`http://archive.sameend.com:${server.server.address().port}/`:loopbackBase;
 if(recognitionNative){const config=await (await fetch(new URL('/api/config',loopbackBase))).json();assert(!config.commentary?.available,'provider must be unavailable');result.evidence.provider={available:false,requests:0};}
 result.evidence.coordinator={kind:recognitionNative?'local coordinator with native room id':savedAudioOutage?'restartable local coordinator with native room id':'local test coordinator with AWS-shaped room id and deterministic test peer order',sourceSha256:hash(original)};
 stage='launch';owned=await launchResourceBrowser({executablePath:chrome,version,label:'social-feed-two-peer',autoplayPolicy:'document-user-activation-required',args:[...(archiveFootball?['--host-resolver-rules=MAP archive.sameend.com 127.0.0.1','--no-proxy-server',`--unsafely-treat-insecure-origin-as-secure=${new URL(base).origin}`]:[]),'--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns',`--auto-select-tab-capture-source-by-title=${archiveFootball?'Same End Archived Football Test':'Same End R72 generated canvas and tone'}`]});
 timer=setTimeout(()=>{expired=true;void owned.close().catch(()=>{})},remaining());
 async function context(isViewer){
  const c=await owned.browser.newContext(isViewer?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:{viewport:{width:1280,height:900}});contexts.push(c);
  if(recovery&&!isViewer){await c.addInitScript(installRecoveryOutage);if(availableDuringRepair)await c.addInitScript({content:`window.__r125HostWire=(${installClipResumeWireObserver.toString()})();`})}
  if(recognitionNative){
   await c.addInitScript(installTrackerControlProbe);
   await c.route('**/*',route=>{const r=route.request(),decision=recognitionNetworkDecision({url:r.url(),method:r.method(),body:r.postData(),origin:new URL(base).origin,pagePaths:Object.keys(PAGE_ASSETS),asrPaths:Object.keys(ASR_HTTP_ASSETS),allowDirectCreate:archiveFootball,renditionAllowed:allowedRenditionCodeRequest(renditionCode,new URL(base).origin,r.url(),r.method(),r.postData())});
    if(!decision.allow){recordRecognitionNetwork(result.evidence.recognitionNetwork,decision,'blocked');if(decision.category==='provider')result.evidence.provider.requests++;limited(result.diagnostics,{type:'blocked-request',...decision,status:'blocked'});return route.abort()}
    return route.continue();
   });
  }
  if(isViewer){if(returnedAudio||sourceReturnedAudio||returnedImages)await c.addInitScript({content:`window.__returnedAudioWire=(${installClipResumeWireObserver.toString()})(); window.__returnedAudioWire.setPhase("newcomer");`});await installSocialFeedObserver(c);if(savedAudioOutage||durableAudio||returnedAudio||sourceReturnedAudio||returnedImages||recognitionNative||availableDuringRepair)await c.addInitScript(installAudioStartProbe);await c.addInitScript(installObservedPreviewBlobs);await c.addInitScript({content:inspectorScript});await c.addInitScript(()=>{
   const wire=window.__socialWire={cards:[],envelopes:[],requests:[],sockets:[],overflow:false};
   const add=(a,x)=>{if(a.length<512)a.push(x);else wire.overflow=true};
   const pc=RTCPeerConnection,send=RTCDataChannel.prototype.send;
   const attach=ch=>ch.addEventListener('message',event=>{if(typeof event.data!=='string')return;try{const envelope=JSON.parse(event.data);const m=['source-clip/1','source-retained/1','source-asset/1','source-retained-audio/1','source-retained-still/1'].includes(envelope.type)?envelope.payload:envelope;if(m!==envelope&&m?.type&&['clip-card','clip-audio-asset-card','clip-audio-fragment-card','clip-still-card','clip-still-v2-card'].includes(m.type))add(wire.envelopes,{type:envelope.type,source:envelope.source,payload:m});if(['clip-card','clip-audio-asset-card','clip-audio-fragment-card','clip-still-card','clip-still-v2-card','export-permission-grant','export-permission-revoke','automatic-transcript','programme-position','clip-audio-transcript'].includes(m.type))add(wire.cards,m)}catch{}});
   RTCDataChannel.prototype.send=function(data){if(typeof data==='string')try{const m=JSON.parse(data);if((m.op==='META_REQ'||m.op==='OPEN')&&m.hash)add(wire.requests,{op:m.op,hash:m.hash})}catch{}return Reflect.apply(send,this,[data])};
   window.RTCPeerConnection=new Proxy(pc,{construct(target,args,newTarget){const x=Reflect.construct(target,args,newTarget),create=x.createDataChannel.bind(x);x.createDataChannel=(...args)=>{const ch=create(...args);attach(ch);return ch};x.addEventListener('datachannel',e=>attach(e.channel));return x}});
   const ws=WebSocket;window.WebSocket=new Proxy(ws,{construct(target,args,newTarget){const x=Reflect.construct(target,args,newTarget);add(wire.sockets,x);return x}});
  });}
  await c.addInitScript(({isViewer,isReturnedAudio})=>{
   if(!navigator.mediaDevices)return;
   navigator.mediaDevices.getUserMedia=async()=>{throw Error('microphone disabled for generated fixture')};
   if(isReturnedAudio)navigator.mediaDevices.getDisplayMedia=async()=>{throw Error('capture disabled for returned audio')};
   else if(!isViewer){const native=navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getDisplayMedia=async options=>{const stream=await native(options);window.__socialCapture={video:stream.getVideoTracks().length,audio:stream.getAudioTracks().length,suppression:options?.audio?.suppressLocalAudioPlayback===true};return stream}}
  },{isViewer,isReturnedAudio:returnedAudio||sourceReturnedAudio||returnedImages});
  const p=await c.newPage();pages.push(p);observeRequests(p,base,renditionCode);
  if(recognitionNative)p.on('response',response=>{const r=response.request(),decision=recognitionNetworkDecision({url:r.url(),method:r.method(),body:r.postData(),origin:new URL(base).origin,pagePaths:Object.keys(PAGE_ASSETS),asrPaths:Object.keys(ASR_HTTP_ASSETS),allowDirectCreate:archiveFootball,renditionAllowed:allowedRenditionCodeRequest(renditionCode,new URL(base).origin,r.url(),r.method(),r.postData())});recordRecognitionNetwork(result.evidence.recognitionNetwork,decision,response.status());if(response.status()>=400)limited(result.diagnostics,{type:'http-status',...decision,status:response.status()})});
  return {c,p};
 }
 const hc=await context(false),vc=await context(true);host=hc.p;viewer=vc.p;
 stage='room';await host.goto(base,{waitUntil:'load'});await wait(host,()=>!document.querySelector('#start-chat')?.disabled);await host.click('#start-chat');await wait(host,()=>!!document.querySelector('#invite-output')?.value,undefined,30000);const invite=await host.locator('#invite-output').inputValue();
 const invitedId=new URLSearchParams(new URL(invite).hash.slice(1)).get('room')||'';
 assert((savedAudioOutage||recognitionNative?/^[A-Za-z0-9_-]{22}$/:/^0-[A-Za-z0-9_-]{22}$/).test(invitedId),'unexpected room identifier for this coordinator');
 let joinEvidence;
 if(publicLanding){
  const linkBundle=await build({entryPoints:['src/public-room-link.ts'],bundle:true,platform:'node',format:'esm',write:false});
  const {publicRoomLink}=await import('data:text/javascript;base64,'+Buffer.from(linkBundle.outputFiles[0].contents).toString('base64'));
  joinEvidence=await runPublicRoomLandingCase({host,viewer,invite,base,publicRoomLink,declareLanding:url=>{declaredPublicLandingUrl=url},ready,wait,passiveCheckpoint,assertNoPlaySinceNavigation,result});
 }else{
  await viewer.goto(base,{waitUntil:'load'});await assertNoPlaySinceNavigation(viewer);await wait(viewer,()=>!document.querySelector('#join')?.disabled);
  // This is an input preference, before join; it does not fake post or media readiness.
  if(!recognitionNative||archiveFootball)await viewer.evaluate(()=>{document.querySelector('#join-video-auto').checked=false});await viewer.fill('#invite-input',invite);
  joinEvidence=await passiveCheckpoint(viewer,'join',async()=>{await viewer.click('#join');await Promise.all([ready(host),ready(viewer)])},1200);
 }
 mark('joinNoAutoplay');
 assert.equal(await viewer.locator('#stream-video-auto').isChecked(),recognitionNative&&!archiveFootball,'video preparation preference');
 assert.equal(await viewer.locator('#clip-pictures-auto').isChecked(),true,'picture preparation required');
 assert(await host.evaluate(()=>typeof window.sameEndPilotTest?.publishFixtureClip==='function'&&typeof window.sameEndPilotTest?.publishFixtureAsset==='function'),'MISSING_SIGNED_FIXTURE_API');
 // Deterministic representation fixtures use explicit signed assets. Suppress
 // supplementary host jobs here so they cannot race the fixture publication.
 if(!recognitionNative)await host.evaluate(()=>{for(const id of ['clip-still-opt-in','clip-audio-opt-in','transcript-opt-in','commentary-opt-in','clip-caption-opt-in']){const e=document.getElementById(id);e.checked=false;e.dispatchEvent(new Event('change',{bubbles:true}))}});
 // Controllers are normally enabled by screen capture. The fixture publishes source assets directly and never starts capture or an external provider.
 mark('normalRoomWithTwoPeers');result.evidence.join={calls:joinEvidence.after.observer.calls.length};
 if(publicLanding){
  stage='public-room-member-chat';
  await passiveCheckpoint(viewer,'two-way member chat',async()=>{
   for(const [sender,recipient,name,text] of [[host,viewer,'Synthetic host','Synthetic host hello'],[viewer,host,'Synthetic visitor','Synthetic visitor reply']]){
    await sender.fill('#chat-name',name);await sender.fill('#chat-text',text);await sender.click('#chat-send');
    for(const page of [sender,recipient])await wait(page,text=>[...document.querySelectorAll('#room-timeline > li[data-entry-type="text"]')].some(e=>e.textContent.includes(text)),text,20000);
   }
  },1000);
  mark('publicRoomTwoWayChatNoAutoplay');
  await passiveCheckpoint(viewer,'public room chat screenshot',()=>screenshot(viewer,'chat'),200);
 }

 if(recognitionNative){
  stage='recognition-native';const wave=archiveFootball?undefined:await readFile('checks/fixtures/fictional-football-72s.wav');if(wave)result.evidence.recognitionFixture=inspectFixtureWave(wave);const sourceManifest=archiveFootball?undefined:JSON.parse(await readFile('checks/fixtures/fictional-football-72s.json','utf8'));
  await runRecognitionCaptureCase({host,viewer,hostContext:hc.c,wave,sourceManifest,archive,report,wait,hash,inspectPlayingBlob,result});
  const tracker=await Promise.all([host,viewer].map(p=>p.evaluate(()=>({...window.__recognitionTracker}))));assertTrackerControlOnly(tracker);assert.equal(result.evidence.recognitionNetwork.overflow,false,'network evidence overflow');result.evidence.tracker={binaryFrames:0,nonJsonFrames:0,mediaShapedFields:0,scope:'observed browser WebSocket frames and strict local HTTP allowlist; no network-process packet audit',states:tracker};result.checks.recognitionTrackerNoMedia=true;
 }else if(durableAudio){
  stage='durable-audio';
  viewer=await runDurableAudioCase({host,hostContext:hc.c,viewerContext:vc.c,viewer,invite,base,inputObjects,audioBytes,actualPost,asset,wait,hash,inspectPlayingBlob,observePage:p=>{pages.push(p);observeRequests(p,base,renditionCode)},setViewer:p=>{viewer=p},result});
 }else if(returnedImages){
  viewer=await runReturnedImagesCase({host,hostContext:hc.c,holder:viewer,holderContext:vc.c,makePublisher:()=>context(true),makeNewcomer:()=>context(true),invite,base,inputObjects,imageBytes,extraImageBytes,actualPost,asset,wait,hash,screenshot,observePage:p=>{pages.push(p);observeRequests(p,base,renditionCode)},result});
 }else if(sourceReturnedAudio){
  stage='source-returned-audio';
  viewer=await runSourceReturnedAudioCase({host,hostContext:hc.c,holder:viewer,holderContext:vc.c,makePublisher:()=>context(true),makeNewcomer:()=>context(true),invite,base,inputObjects,audioBytes,actualPost,asset,wait,hash,inspectPlayingBlob,observePage:p=>{pages.push(p);observeRequests(p,base,renditionCode)},result});
 }else if(returnedAudio){
  stage='returned-audio';
  viewer=await runReturnedAudioCase({host,hostContext:hc.c,holder:viewer,holderContext:vc.c,makeNewcomer:()=>context(true),invite,base,inputObjects,audioBytes,actualPost,asset,wait,hash,inspectPlayingBlob,observePage:p=>{pages.push(p);observeRequests(p,base,renditionCode)},result});
 }else if(savedAudioOutage){
  stage='saved-audio-outage';
  const port=server.server.address().port;
  await runSavedAudioOutageCase({host,viewer,base,inputObjects,audioBytes,actualPost,asset,requirePost,inspectPlayingBlob,pause,ready,wait,hash,result,
   stopCoordinator:async()=>{await bounded(server.close(),10000);server=undefined},
   restartCoordinator:async()=>{server=createControlServer(coordinatorOptions);await bounded(new Promise((ok,no)=>{server.server.once('error',no);server.server.listen(port,'127.0.0.1',ok)}),10000)} });
 }else if(recovery){
  stage='durable-recovery';
  viewer=await (availableDuringRepair?runAvailableDuringRepair:runSocialFeedRecovery)({host,hostContext:hc.c,viewerContext:vc.c,viewer,invite,base,inputObjects,audioBytes,longInputObjects,longAudioBytes,actualPost,asset,prepareVideo,pause,resume,ready,wait,observePage:p=>{pages.push(p);observeRequests(p,base,renditionCode)},setViewer:p=>{viewer=p},hash,sourcePlayable,inspectPlayingBlob,screenshot,result});
 }else if(signedTranscript){
  stage='signed-transcript-peer';
  await runSignedTranscriptPeerCase({host,viewer,inputObjects,actualPost,requirePost,prepareVideo,wait,screenshot,result});
 }else if(unselectedAudioUpgrade){
  stage='unselected-audio-upgrade';
  await runUnselectedAudioUpgradeCase({host,viewer,inputObjects,audioBytes,sourcePlayable,mime,actualPost,asset,requirePost,prepareVideo,inspectPlayingBlob,wait,hash,result});
 }else if(selectedAudioUpgrade){
  stage='selected-audio-upgrade';
  const caption=captions.audio,parent=await actualPost(host,viewer,inputObjects,caption);await requirePost(viewer,parent.clipId,'text',caption);
  const audio=await asset(host,viewer,parent,'audio',audioBytes);await requirePost(viewer,parent.clipId,'audio',caption);
  await viewer.evaluate(({parent,audio})=>window.__socialValidateCards(parent,audio,null),{parent,audio});
  await assertNoPlaySinceNavigation(viewer);const playing=await playPost(viewer,parent.clipId,'audio'),audioDecode=decodedAudioEvidence(playing.before,playing.after,'clip-audio-player');assert(audioDecode.qualified);
  const audioBlob=await inspectPlayingBlob(viewer,'audio');assert.equal(audioBlob.sha256,hash(audioBytes));assert.equal(audioBlob.videoCount,0);assert.equal(audioBlob.audioCount,1);
  const muteBefore=await observation(viewer);await viewer.click('#audio-sound');const muteAfter=await observation(viewer);assert.notEqual(muteBefore.media.find(x=>x.id==='clip-audio-player').muted,muteAfter.media.find(x=>x.id==='clip-audio-player').muted);await viewer.click('#audio-sound');assert.equal((await observation(viewer)).media.find(x=>x.id==='clip-audio-player').muted,muteBefore.media.find(x=>x.id==='clip-audio-player').muted);
  await pause(viewer,'audio');await resume(viewer,'audio',parent.clipId);
  const upgrade=await passiveCheckpoint(viewer,'video arrival while audio selected',async()=>{await prepareVideo(viewer,parent.clipId);await wait(viewer,id=>window.sameEndPilotTest?.sharedLinkState()?.clipRoom?.cards?.some(c=>c.clipId===id&&(c.memory?.complete||c.disk?.indexed)),parent.clipId,60000)},800);
  assert(upgrade.after.media.some(x=>x.id==='clip-audio-player'&&x.post===parent.clipId&&!x.paused));assert.equal(upgrade.after.posts.filter(x=>x.id===parent.clipId).length,1);assert.equal(upgrade.after.posts.find(x=>x.id===parent.clipId)?.format,'audio');
  assert(upgrade.after.media.find(x=>x.id==='clip-audio-player').time>upgrade.before.media.find(x=>x.id==='clip-audio-player').time+.3,'selected audio must advance during upgrade');
  const video=await playPost(viewer,parent.clipId,'video'),videoDecode=decodedAudioEvidence(video.before,video.after,'clip-player');assert(videoDecode.qualified);assert(video.after.media.find(x=>x.id==='clip-audio-player').paused);
  const videoBlob=await inspectPlayingBlob(viewer,'video');assert.equal(videoBlob.sha256,hash(sourcePlayable));assert.equal(videoBlob.videoCount,1);assert.equal(videoBlob.audioCount,1);
  await pause(viewer,'video');await resume(viewer,'video',parent.clipId);
  result.evidence.selectedAudioUpgrade={parent:parent.clipId,audio:audioBlob,video:videoBlob,audioDecode,videoDecode};mark('selectedAudioUpgrade');
 }else if(oneMoment){
  stage='one-moment';
  await runOneMomentCase({host,viewer,inputObjects,audioBytes,imageBytes,sourcePlayable,mime,actualPost,asset,requirePost,prepareVideo,inspectPlayingBlob,wait,hash,screenshot,result});
 }else if(selectedExport){
  stage='selected-export';
  await runSelectedExportCase({host,viewer,invite,inputObjects,sourcePlayable,audioBytes,imageBytes,actualPost,asset,requirePost,prepareVideo,pause,wait,screenshot,hash,result});
 }else if(feedReplies){
  stage='feed-replies';
  viewer=await runFeedRepliesCase({host,viewerContext:vc.c,viewer,invite,base,inputObjects,actualPost,prepareVideo,pause,ready,wait,observePage:p=>{pages.push(p);observeRequests(p,base,renditionCode)},setViewer:p=>{viewer=p},screenshot,result});
 }else if(durableViewing){
  stage='durable-viewing';
  viewer=await runDurableViewingCase({expanded:expandedViewing,host,viewerContext:vc.c,viewer,invite,base,inputObjects,audioBytes,actualPost,asset,prepareVideo,pause,ready,wait,observePage:p=>{pages.push(p);observeRequests(p,base,renditionCode)},setViewer:p=>{viewer=p},screenshot,result});
 }else{
 stage='text-fallback';let textCard;
 await passiveCheckpoint(viewer,'text arrival',async()=>{textCard=await actualPost(host,viewer,inputObjects,captions.text);await requirePost(viewer,textCard.clipId,'text',captions.text)},1000);mark('textFallbackAndNoArrivalPlay');await passiveCheckpoint(viewer,'text screenshot',()=>screenshot(viewer,'text',textCard.clipId),200);
 stage='image-post';let imageCard,imageAsset;
 await passiveCheckpoint(viewer,'image arrival',async()=>{imageCard=await actualPost(host,viewer,inputObjects,captions.image);await requirePost(viewer,imageCard.clipId,'text',captions.image);imageAsset=await asset(host,viewer,imageCard,'image',imageBytes);await requirePost(viewer,imageCard.clipId,'image',captions.image);await wait(viewer,id=>{const r=[...document.querySelectorAll('li[data-entry-type="clip"]')].find(e=>e.dataset.clipId===id),img=r?.querySelector('img');return img?.complete&&img.naturalWidth>0},imageCard.clipId,45000)},1000);
 await openImage(viewer,imageCard.clipId);
 const imageProof=await viewer.evaluate(async id=>{const row=[...document.querySelectorAll('li[data-entry-type=clip]')].find(e=>e.dataset.clipId===id),url=row?.querySelector('img')?.src;return (await window.__observedPreviewBlobs.inspect(url)).sha256},imageCard.clipId);assert.equal(imageProof,imageAsset.imageDescriptor.sha256);assert.equal(imageProof,hash(imageBytes));mark('imageWithTextOpenAndNoAutoplay');await passiveCheckpoint(viewer,'image screenshot',()=>screenshot(viewer,'image',imageCard.clipId),200);
 stage='audio-post';let audioCard,audioAsset;
 await passiveCheckpoint(viewer,'audio arrival',async()=>{audioCard=await actualPost(host,viewer,inputObjects,captions.audio);await requirePost(viewer,audioCard.clipId,'text',captions.audio);audioAsset=await asset(host,viewer,audioCard,'audio',audioBytes);await requirePost(viewer,audioCard.clipId,'audio',captions.audio)},1000);mark('audioWithTextAndNoArrivalPlay');
 await viewer.evaluate(({parent,audio,image})=>{window.__socialValidateCards(parent,audio,null);window.__socialValidateCards(image.parent,null,image.asset)}, {parent:audioCard,audio:audioAsset,image:{parent:imageCard,asset:imageAsset}});
 const audioPlay=await playPost(viewer,audioCard.clipId,'audio');await passiveCheckpoint(viewer,'audio screenshot',()=>screenshot(viewer,'audio',audioCard.clipId),200);
 const audioDecode=decodedAudioEvidence(audioPlay.before,audioPlay.after,'clip-audio-player');assert(audioDecode.qualified,'AAC native decoded-byte counter unavailable');
 const audioBlob=await inspectPlayingBlob(viewer,'audio');assert.equal(audioBlob.audioCount,1);assert.equal(audioBlob.videoCount,0);assert.match(audioBlob.audioCodec,/^mp4a\.40\.2/);assert.equal(audioBlob.sha256,hash(audioBytes),'played audio must match signed fixture bytes');
 await viewer.evaluate(()=>{window.__socialAudioProofBlob=window.__observedPreviewBlobs.get(document.getElementById('clip-audio-player').src);if(!window.__socialAudioProofBlob)throw Error('played audio blob unavailable')});
 assert.equal(audioAsset.audioDescriptor.sha256,audioBlob.sha256);mark('trustedAudioWithValidatedAacAndNativeDecode');
 result.evidence.audio={receipt:{clipId:audioCard.clipId,sha256:audioAsset.audioDescriptor.sha256,infoHash:audioAsset.audioDescriptor.infoHash},blob:audioBlob,decode:audioDecode};
 stage='mute-pause-resume';
 const beforeMute=await observation(viewer);await viewer.click('#audio-sound');const muted=await observation(viewer);assert.notEqual(muted.media.find(x=>x.id==='clip-audio-player').muted,beforeMute.media.find(x=>x.id==='clip-audio-player').muted,'trusted mute must change selected audio');await viewer.click('#audio-sound');const unmuted=await observation(viewer);assert.equal(unmuted.media.find(x=>x.id==='clip-audio-player').muted,beforeMute.media.find(x=>x.id==='clip-audio-player').muted,'trusted unmute must restore');
 const audioPause=await pause(viewer,'audio');await resume(viewer,'audio',audioCard.clipId);mark('audioPauseMuteAndResume');
 stage='upgrade-selected-audio';
 const upgrade=await passiveCheckpoint(viewer,'richer video arrival while audio selected',async()=>{await prepareVideo(viewer,audioCard.clipId);await wait(viewer,id=>window.sameEndPilotTest?.sharedLinkState()?.clipRoom?.cards?.some(c=>c.clipId===id&&(c.memory?.complete||c.disk?.indexed)),audioCard.clipId,60000)},800);
 const selectedAfter=upgrade.after.media.find(x=>x.id==='clip-audio-player');assert(selectedAfter?.post===audioCard.clipId&&!selectedAfter.paused,'selected audio must survive richer video arrival');assert.equal(upgrade.after.posts.filter(x=>x.id===audioCard.clipId).length,1,'upgrade must remain one post');assert.equal(upgrade.after.posts.find(x=>x.id===audioCard.clipId)?.format,'audio','selected lower representation must remain displayed');mark('upgradePreservesSelectedAudio');
 stage='second-audio-for-switching';let switchCard,switchAsset;
 await passiveCheckpoint(viewer,'second audio arrival',async()=>{switchCard=await actualPost(host,viewer,inputObjects,captions.switchAudio);switchAsset=await asset(host,viewer,switchCard,'audio',audioBytes);await requirePost(viewer,switchCard.clipId,'audio',captions.switchAudio)},700);
 await viewer.evaluate(({parent,audio})=>window.__socialValidateCards(parent,audio,null),{parent:switchCard,audio:switchAsset});
 await playPost(viewer,switchCard.clipId,'audio');
 stage='reader-draft-and-video-arrival';
 await viewer.fill('#chat-text','Draft kept while another post arrives');
 await viewer.locator('li[data-entry-type="clip"]').last().scrollIntoViewIfNeeded();await viewer.mouse.wheel(0,-250);await viewer.waitForTimeout(250);
 const anchorBefore=await viewer.evaluate(id=>{const e=[...document.querySelectorAll('li[data-entry-type="clip"]')].find(x=>x.dataset.clipId===id);return e?.getBoundingClientRect().top},textCard.clipId);
 let videoCard;const arrival=await passiveCheckpoint(viewer,'video parent arrival while reading',async()=>{videoCard=await actualPost(host,viewer,inputObjects,captions.video);await requirePost(viewer,videoCard.clipId,'text',captions.video)},800);
 assert.equal(arrival.after.draft,'Draft kept while another post arrives');await passiveCheckpoint(viewer,'draft screenshot',()=>screenshot(viewer,'draft'),200);
 const anchorAfter=await viewer.evaluate(id=>{const e=[...document.querySelectorAll('li[data-entry-type="clip"]')].find(x=>x.dataset.clipId===id);return e?.getBoundingClientRect().top},textCard.clipId);
 result.evidence.readingAnchor={before:anchorBefore,after:anchorAfter,delta:anchorAfter-anchorBefore};
 assert(Number.isFinite(anchorBefore)&&Number.isFinite(anchorAfter)&&Math.abs(anchorAfter-anchorBefore)<=24,'new post must preserve reading anchor');
 assert(await viewer.locator('#timeline-latest').isVisible(),'new posts control must be visible while reading earlier items');
 const latest=await passiveCheckpoint(viewer,'back to latest',async()=>{await viewer.click('#timeline-latest')},700);assert.equal(latest.after.draft,'Draft kept while another post arrives','draft must survive back to latest');assert(latest.after.scrollY<latest.before.scrollY,'back to latest must move toward newer posts');mark('draftAnchorAndNewPostsControl');
 const savedImage=arrival.after.posts.find(x=>x.id===imageCard.clipId);assert(savedImage?.imageLoaded&&savedImage.expanded,'loaded open image retained across arrival');mark('loadedImageRetained');
 await passiveCheckpoint(viewer,'prepare video',async()=>{await prepareVideo(viewer,videoCard.clipId);await requirePost(viewer,videoCard.clipId,'video',captions.video,60000)},800);mark('videoWithTextAndNoPreparationPlay');
 // Get is a preparation gesture, not permission to play. Only this post's Play grants intent.
 stage='video-switch';const audioPosition=(await observation(viewer)).media.find(x=>x.id==='clip-audio-player').time;
 const videoPlay=await playPost(viewer,videoCard.clipId,'video');await passiveCheckpoint(viewer,'video screenshot',()=>screenshot(viewer,'video',videoCard.clipId),200);const videoDecode=decodedAudioEvidence(videoPlay.before,videoPlay.after,'clip-player');assert(videoDecode.qualified,'video native decoded-audio counter unavailable');
 const videoBlob=await inspectPlayingBlob(viewer,'video');assert.equal(videoBlob.videoCount,1);assert.equal(videoBlob.audioCount,1);assert.match(videoBlob.videoCodec,/^avc1\./);assert.match(videoBlob.audioCodec,/^mp4a\.40\.2/);assert.equal(videoBlob.sha256,hash(sourcePlayable),'played video must match source objects');
 const videoProof=await viewer.evaluate(parent=>window.__socialDiskProof(parent),videoCard);assert(videoProof.valid&&videoProof.mime===mime&&videoProof.mime.includes('mp4a.40.2'),'validated received manifest must advertise AAC');
 const videoWire=await viewer.evaluate(()=>({requests:window.__socialWire.requests,cards:window.__socialWire.cards.filter(c=>c.type==='clip-audio-fragment-card'),overflow:window.__socialWire.overflow}));assert(!videoWire.overflow);assert(videoWire.requests.some(r=>r.op==='OPEN'&&r.hash===videoCard.manifest.infoHash),'video manifest must be fetched over peer channel');assert(videoProof.hashes.every(h=>videoWire.requests.some(r=>r.op==='OPEN'&&r.hash===h)),'all validated video objects must be fetched over peer channel');
 const audioFragment=videoWire.cards.find(c=>c.clipId===audioCard.clipId);let fragmentHashes=[];
 if(audioFragment)fragmentHashes=await viewer.evaluate(({fragment,audio,parent})=>window.__socialFragmentProof(fragment,audio,parent),{fragment:audioFragment,audio:audioAsset,parent:audioCard});
 const audioWholeOpen=videoWire.requests.some(r=>r.op==='OPEN'&&r.hash===audioAsset.audioDescriptor.infoHash),audioFragmentOpen=!!audioFragment&&videoWire.requests.some(r=>r.op==='OPEN'&&r.hash===audioFragment.manifest.infoHash);
 const audioPartsOpened=fragmentHashes.map(h=>videoWire.requests.some(r=>r.op==='OPEN'&&r.hash===h));
 result.evidence.audio.peerDelivery={wholeOpen:audioWholeOpen,fragmentManifestOpen:audioFragmentOpen,fragmentHashes,audioPartsOpened};
 assert(audioWholeOpen||(audioFragmentOpen&&fragmentHashes.length>0&&audioPartsOpened.every(Boolean)),'audio whole object or validated manifest and every fragment must be opened over peer channel');
 assert(videoPlay.after.media.find(x=>x.id==='clip-audio-player').paused,'switching posts must pause audio');mark('trustedVideoWithSignedManifestNativeFramesAndAac');
 result.evidence.video={receipt:privateReceipt(videoCard),blob:videoBlob,manifest:videoProof,decode:videoDecode};
 const videoMuteBefore=await observation(viewer);await viewer.click('#video-sound');const videoMuteAfter=await observation(viewer);assert.notEqual(videoMuteBefore.media.find(x=>x.id==='clip-player').muted,videoMuteAfter.media.find(x=>x.id==='clip-player').muted,'video mute must change selected player');await viewer.click('#video-sound');
 const videoPause=await pause(viewer,'video');await resume(viewer,'video',videoCard.clipId);mark('videoPauseMuteAndResume');
 stage='responsive-video';
 if(publicLanding){
  const checkLayout=async()=>viewer.evaluate(()=>{const measure=id=>{const e=document.querySelector(id),r=e.getBoundingClientRect(),s=getComputedStyle(e);return {left:r.left,right:r.right,width:r.width,top:r.top,bottom:r.bottom,visible:s.display!=='none'&&s.visibility!=='hidden'}};return {viewport:innerWidth,height:innerHeight,scroll:document.documentElement.scrollWidth,stream:measure('#room-stream'),chat:measure('#room-composer'),hiddenImages:[...document.querySelectorAll('#room-timeline img[hidden]')].filter(e=>getComputedStyle(e).display!=='none').length}});
  const mobile=await checkLayout();assert(mobile.scroll<=mobile.viewport+1,'phone layout must not scroll horizontally');assert.equal(mobile.hiddenImages,0,'hidden image must not appear');
  await passiveCheckpoint(viewer,'desktop resize and screenshot',async()=>{await viewer.setViewportSize({width:1280,height:900});await screenshot(viewer,'desktop',videoCard.clipId)},300);
  const desktop=await checkLayout();assert(desktop.scroll<=desktop.viewport+1,'desktop layout must not scroll horizontally');assert(desktop.stream.visible&&desktop.chat.visible&&desktop.stream.width>0&&desktop.chat.width>0&&desktop.stream.left>=0&&desktop.stream.right<=desktop.chat.left&&desktop.chat.right<=desktop.viewport&&desktop.chat.bottom>0&&desktop.chat.top<desktop.height&&desktop.stream.bottom>0&&desktop.stream.top<desktop.height,'desktop stream and chat must be visible side by side without overlap');assert.equal(desktop.hiddenImages,0);
  await passiveCheckpoint(viewer,'return to phone viewport',async()=>{await viewer.setViewportSize({width:390,height:844})},300);
  result.evidence.responsiveLayout={mobile,desktop};mark('responsiveSideBySideLayout');
 }
 stage='local-video-outage';
 const outage=await passiveCheckpoint(viewer,'playing local video through socket outage',async()=>{
  const before=await observation(viewer),start=before.media.find(x=>x.id==='clip-player');assert(start?.post===videoCard.clipId&&!start.paused&&!start.ended,'playing local video required');
  await vc.c.setOffline(true);
  try{
   const count=await viewer.evaluate(()=>{const sockets=window.__socialWire.sockets.filter(s=>s.readyState===WebSocket.OPEN);sockets.forEach(s=>s.close());return sockets.length});assert(count>0,'open socket required');
   await wait(viewer,()=>window.sameEndPilotTest?.storyState()?.roomConnected===false,undefined,10000);
   await wait(viewer,({id,time})=>{const e=document.querySelector('#clip-player'),ended=window.__socialFeedObserver?.snapshot().ends.some(x=>x.id==='clip-player'&&x.post===id&&x.trusted);return window.sameEndPilotTest?.storyState()?.roomConnected===false&&(!!ended||!!e&&!e.paused&&e.closest('li[data-clip-id]')?.dataset.clipId===id&&e.currentTime>time+.5)},{id:videoCard.clipId,time:start.time},10000);
   const during=await observation(viewer);result.evidence.localPlaybackOutage={before:start,during:during.media.find(x=>x.id==='clip-player'),ended:during.observer.ends.some(x=>x.id==='clip-player'&&x.post===videoCard.clipId&&x.trusted)};
  }finally{await vc.c.setOffline(false)}
  await ready(viewer);
 },1000);assert(outage.after.observer.maxAudible<=1);mark('localVideoContinuesDuringOutageWithoutPlay');
 stage='switch-back';const resumeAudio=await playPost(viewer,switchCard.clipId,'audio');const resumedAudio=resumeAudio.after.media.find(x=>x.id==='clip-audio-player');assert(resumedAudio.time>=audioPosition-.25,'switching back must retain audio position');assert(resumeAudio.after.media.find(x=>x.id==='clip-player').paused,'switching back must pause video');mark('switchAndPerPostPosition');
 // Explicitly let the selected audio end; passive completion cannot start another post.
 stage='end-of-post';await passiveCheckpoint(viewer,'other post end',async()=>{await wait(viewer,id=>window.__socialFeedObserver?.snapshot().ends.some(e=>e.id==='clip-audio-player'&&e.post===id&&e.trusted),switchCard.clipId,40000)},1000);mark('noPlayAtPostEnd');
 stage='automatic-capture';
 // A separate real capture case: source media is an owned synthetic tab, and
 // the automatically generated parent is received over the ordinary peer link.
 await viewer.close();viewer=await vc.c.newPage();pages.push(viewer);observeRequests(viewer,base,renditionCode);await viewer.goto(base,{waitUntil:'load'});await assertNoPlaySinceNavigation(viewer);await wait(viewer,()=>!document.querySelector('#join')?.disabled);assert.equal(await viewer.locator('#join-video-auto').isChecked(),true,'default automatic video preparation required');await viewer.fill('#invite-input',invite);await passiveCheckpoint(viewer,'reopen with default automatic preparation',async()=>{await viewer.click('#join');await ready(viewer);await wait(viewer,ids=>ids.every(id=>[...document.querySelectorAll('li[data-entry-type=clip]')].some(e=>e.dataset.clipId===id)),[textCard.clipId,imageCard.clipId,audioCard.clipId,switchCard.clipId,videoCard.clipId],60000)},1200);mark('defaultRejoinNoAutoplay');
 const source=await hc.c.newPage();pages.push(source);await source.setContent(`<!doctype html><title>Same End R72 generated canvas and tone</title><button>Start generated source</button><canvas width="640" height="360"></canvas><script>const c=document.querySelector('canvas').getContext('2d');let n=0;setInterval(()=>{c.fillStyle='#183';c.fillRect(0,0,640,360);c.fillStyle='#fe4';c.fillRect((n++*8)%550,90,90,90)},50);document.querySelector('button').onclick=async e=>{e.currentTarget.hidden=true;window.sound=new AudioContext();const o=sound.createOscillator(),g=sound.createGain();o.frequency.value=440;g.gain.value=.1;o.connect(g).connect(sound.destination);o.start();await sound.resume()}</script>`);
 await source.click('button');await wait(source,()=>window.sound?.state==='running');
 await host.evaluate(()=>{for(const id of ['clip-still-opt-in','clip-audio-opt-in']){const e=document.getElementById(id);e.checked=true;e.dispatchEvent(new Event('change',{bubbles:true}))}});
 await host.evaluate(()=>{for(const id of ['transcript-opt-in','commentary-opt-in','clip-caption-opt-in']){const e=document.getElementById(id);e.checked=false;e.dispatchEvent(new Event('change',{bubbles:true}))}});
 // Restored cards can already be on screen before their peer announcements
 // arrive on this new page. Do not mistake a delayed old announcement for a
 // newly captured post.
 const known=await viewer.evaluate(ids=>[...new Set([...ids,...window.__socialWire.cards.filter(c=>c.type==='clip-card').map(c=>c.clipId),...[...document.querySelectorAll('li[data-entry-type=clip]')].map(e=>e.dataset.clipId).filter(Boolean)])],[textCard.clipId,imageCard.clipId,audioCard.clipId,switchCard.clipId,videoCard.clipId]);
 await host.bringToFront();let captured;
 await passiveCheckpoint(viewer,'automatic captured post arrival',async()=>{await host.click('#moments-start');await wait(host,()=>window.__socialCapture?.audio>0&&window.__socialCapture?.video>0,undefined,30000);await wait(viewer,known=>window.__socialWire.cards.some(c=>c.type==='clip-card'&&!known.includes(c.clipId)),known,85000);captured=await viewer.evaluate(known=>window.__socialWire.cards.find(c=>c.type==='clip-card'&&!known.includes(c.clipId)),known);await wait(viewer,card=>[...document.querySelectorAll('li[data-entry-type=clip]')].some(e=>e.dataset.clipId===card.clipId&&e.textContent.includes(card.caption)),{clipId:captured.clipId,caption:captured.caption},30000)},800);
 await viewer.evaluate(card=>window.__socialValidateCards(card,null,null),captured);
 await passiveCheckpoint(viewer,'automatically prepare captured video',async()=>{await wait(viewer,id=>[...document.querySelectorAll('li[data-entry-type=clip]')].some(e=>e.dataset.clipId===id&&e.dataset.postFormat==='video'),captured.clipId,85000)},800);
 const autoManifest=await viewer.evaluate(card=>window.__socialDiskProof(card),captured),autoWire=await viewer.evaluate(()=>({requests:window.__socialWire.requests,overflow:window.__socialWire.overflow}));
 const autoPeer={manifestOpen:autoWire.requests.some(r=>r.op==='OPEN'&&r.hash===captured.manifest.infoHash),objectOpens:autoManifest.hashes.map(h=>autoWire.requests.some(r=>r.op==='OPEN'&&r.hash===h)),overflow:autoWire.overflow};
 result.evidence.automaticCapture={source:'owned generated canvas and 440 Hz tab; no real football',capture:await host.evaluate(()=>window.__socialCapture),parent:privateReceipt(captured),manifest:autoManifest,peer: autoPeer,asr:'disabled',ai:'disabled'};
 assert(!known.includes(captured.clipId)&&autoManifest.valid&&!autoPeer.overflow&&autoPeer.manifestOpen&&autoPeer.objectOpens.every(Boolean),'automatic capture media must be verified and fetched from the peer');
 await host.click('#moments-stop');mark('automaticCapturedPostDeliveredOverP2P');
 stage='replay';
 await passiveCheckpoint(viewer,'replay arrival',async()=>{const rows=host.locator('li[data-entry-type="clip"]');let row;for(let i=0;i<await rows.count();i++)if(await rows.nth(i).getAttribute('data-clip-id')===videoCard.clipId)row=rows.nth(i);assert(row);await row.locator('details > summary').click();await row.locator('[data-action="replay"]').click();await wait(viewer,id=>[...document.querySelectorAll('li[data-entry-type="replay"]')].some(x=>x.dataset.parentClipId===id),videoCard.clipId,30000)},1000);mark('replayArrivalNoPlay');
 stage='scroll';await passiveCheckpoint(viewer,'scroll',async()=>{await viewer.mouse.wheel(0,600);await viewer.mouse.wheel(0,-350)},1000);mark('scrollNoPlay');
 stage='reconnect';await viewer.fill('#chat-text','Draft kept while another post arrives');await passiveCheckpoint(viewer,'socket interruption and recovery',async()=>{const n=await viewer.evaluate(()=>{const sockets=window.__socialWire.sockets.filter(s=>s.readyState===WebSocket.OPEN);sockets.forEach(s=>s.close());return sockets.length});assert(n>0,'open viewer socket required');await wait(viewer,()=>window.sameEndPilotTest?.storyState()?.roomConnected===false,undefined,10000);await ready(viewer)},1200);mark('reconnectNoPlay');
 assert.equal((await observation(viewer)).draft,'Draft kept while another post arrives','draft must survive reconnect');
 stage='same-context-close-rejoin';await viewer.close();viewer=await vc.c.newPage();pages.push(viewer);observeRequests(viewer,base,renditionCode);await viewer.goto(base,{waitUntil:'load'});await assertNoPlaySinceNavigation(viewer);await wait(viewer,()=>!document.querySelector('#join')?.disabled);await viewer.evaluate(()=>{document.querySelector('#join-video-auto').checked=false});await viewer.fill('#invite-input',invite);
 await passiveCheckpoint(viewer,'same-context reopen and join',async()=>{await viewer.click('#join');await ready(viewer);await wait(viewer,id=>[...document.querySelectorAll('li[data-entry-type="clip"]')].some(x=>x.dataset.clipId===id),videoCard.clipId,60000)},1200);mark('reopenNoPlay');
 result.evidence.receipts=[textCard,imageCard,audioCard,switchCard,videoCard].map(privateReceipt);result.evidence.image={parent:imageCard.clipId,sha256:imageAsset.imageDescriptor.sha256,infoHash:imageAsset.imageDescriptor.infoHash};
 result.evidence.positions={audioBeforeSwitch:audioPosition,audioAfterSwitch:resumedAudio.time,audioPause:audioPause.second.media.find(x=>x.id==='clip-audio-player').time,videoPause:videoPause.second.media.find(x=>x.id==='clip-player').time};
 }
 assert.equal(result.diagnostics.length,0,'unexpected HTTP request or page error');
}catch(e){if(viewer&&!viewer.isClosed())try{result.failureObservation=await cleanupBounded(observation(viewer),3000)}catch{}result.failure={stage,name:['AssertionError','Error','TimeoutError','TypeError','AbortError'].includes(e?.name)?e.name:'Other',message:String(e?.message||'failure').split(/[\r\n]/,1)[0].replace(/(?:https?|wss?):\/\/\S+/g,'[URL]').replace(/[A-Za-z0-9_-]{43,}/g,'[redacted]').slice(0,200)};
 try{if(viewer&&!viewer.isClosed()){
  if(recovery&&host&&!host.isClosed())result.evidence.recoveryHostFailureState=await cleanupBounded(host.evaluate(()=>({online:navigator.onLine,snapshot:window.sameEndPilotTest?.snapshot(),story:window.sameEndPilotTest?.storyState(),chat:document.querySelector('#chat-status')?.textContent,error:document.querySelector('#error')?.textContent})),3000);
  if(recovery)result.evidence.recoveryFailureState=await cleanupBounded(viewer.evaluate(()=>({snapshot:window.sameEndPilotTest?.snapshot(),storage:document.querySelector('#clip-storage-status')?.textContent,errors:document.querySelector('#error')?.textContent,story:window.sameEndPilotTest?.storyState()})),3000);
  result.evidence.failureViewer=await bounded(observation(viewer),5000);
  result.evidence.failureImages=await bounded(viewer.evaluate(()=>[...document.querySelectorAll('li[data-entry-type=clip]')].slice(0,64).map(row=>{const image=row.querySelector('img'),src=image?.getAttribute('src')||'';return {post:row.dataset.clipId,format:row.dataset.postFormat,sourceKind:src.startsWith('blob:')?'blob':src.startsWith('data:')?'data':src?'other':'none',loading:image?.loading,complete:image?.complete,width:image?.naturalWidth,figureHidden:row.querySelector('figure')?.hidden}})),5000);
 }}catch{}
 process.exitCode=1}
finally{
 if(timer)clearTimeout(timer);
 const closed=await Promise.allSettled(contexts.map(c=>cleanupBounded(c.close(),12000)));const contextsClosed=closed.every(x=>x.status==='fulfilled');
 let browserCleanup=null;if(owned)try{browserCleanup=await cleanupBounded(owned.close(),60000)}catch{}
 let serverClosed=!server;if(server)try{await cleanupBounded(new Promise((ok,no)=>server.server.close(e=>e?no(e):ok())),10000);serverClosed=true}catch{}
 let temporaryRemoved=true;for(const p of [...fixturePaths,...(coordinatorFixture?[coordinatorFixture]:[]),...(savedAudioOutage?[report+'.state.json']:[])])try{await unlink(p)}catch(e){if(e.code!=='ENOENT')temporaryRemoved=false}
 let unchanged=false;try{if(inputsBefore){inputsAfter=await cleanupBounded(inputs(),30000);unchanged=JSON.stringify(inputsBefore)===JSON.stringify(inputsAfter)}}catch{}
 result.cleanup={contextsClosed,browserPassed:browserCleanup?.passed===true,serverClosed,temporaryRemoved,resourceSidecar:browserCleanup?.resources?.passed===true};
 // A monitor stop may coincide with a page closure, but this alone does not
 // establish which occurred first. Preserve both observations without a pass.
 if(result.failure&&browserCleanup?.resources?.stop&&/Target page, context or browser has been closed/.test(result.failure.message))result.failure.classification='page-closed-with-resource-stop-cause-unconfirmed';
 result.inputs={before:inputsBefore??null,after:inputsAfter??null,unchanged};result.durationMs=Date.now()-begin;
 const required=recognitionNative?['servedBundleMatchesSource','joinNoAutoplay','normalRoomWithTwoPeers','recognitionAutomaticCapturedPost','recognitionSignedPeerPassage','recognitionExplicitNativePlay','recognitionSharePreview','recognitionTrackerNoMedia']:returnedImages?['servedBundleMatchesSource','joinNoAutoplay','normalRoomWithTwoPeers','sourcePublisherAuthorised','holderCommittedFourImages','allCopiesOffline','holderRestoredImages','returnedHolderSentImages','openImagePreservesDraftAndSilence','imageRecoverySettles']:sourceReturnedAudio?['servedBundleMatchesSource','joinNoAutoplay','normalRoomWithTwoPeers','sourcePublisherAuthorised','holderCommittedAudio','allCopiesOffline','holderRestoredSavedAudio','returnedHolderSentAudio','returnedAudioExplicitPlay']:returnedAudio?['servedBundleMatchesSource','joinNoAutoplay','normalRoomWithTwoPeers','holderCommittedAudio','allCopiesOffline','holderRestoredSavedAudio','returnedHolderSentAudio','returnedAudioExplicitPlay']:durableAudio?['servedBundleMatchesSource','joinNoAutoplay','normalRoomWithTwoPeers','audioPersistedFromPeer','sameRoomRestoreWithNoSharer','restoredAudioExplicitNativePlay','optOutDeletesAndDoesNotRestore']:savedAudioOutage?['servedBundleMatchesSource','joinNoAutoplay','normalRoomWithTwoPeers','savedAudioPeerReceipt','savedAudioCoordinatorDown','savedAudioOfflineDecoded','savedAudioNoAutoOnRejoin','savedAudioExplicitResumeAtPosition','savedAudioPausedAgain','savedAudioOutage']:signedTranscript?['servedBundleMatchesSource','joinNoAutoplay','normalRoomWithTwoPeers','signedTranscriptBinding','signedTranscriptMismatch','signedTranscriptAmbiguity','signedTranscriptRestored','signedTranscriptPresentation','signedTranscriptFocusedCorrection']:unselectedAudioUpgrade?['servedBundleMatchesSource','joinNoAutoplay','normalRoomWithTwoPeers','unselectedAudioUpgrade']:selectedAudioUpgrade?['servedBundleMatchesSource','joinNoAutoplay','normalRoomWithTwoPeers','selectedAudioUpgrade']:oneMoment?['servedBundleMatchesSource','joinNoAutoplay','normalRoomWithTwoPeers','oneMomentJourney']:selectedExport?['servedBundleMatchesSource','joinNoAutoplay','normalRoomWithTwoPeers','exportRequiresSourcePermission','verifiedSelectedDownloadAndCaption','nativeFileHandoffAndCancel','audioAndImageExactExport','representationSpecificGrants','representationExpiry','displayedFormatDefaults','revocationBlocksPreparedExport','ownTextOnlyExport','exportPreservesPlayback','exportPreviewExplicitOnly','exportRoomUnlisted']:feedReplies?['servedBundleMatchesSource','joinNoAutoplay','normalRoomWithTwoPeers','peerRepliesBeforePlay','replyDraftAndPlaybackPreserved','unavailableParentReplyVisible','evictedReplyDraftPreservesFocus']:durableViewing?['servedBundleMatchesSource','joinNoAutoplay','normalRoomWithTwoPeers',...(expandedViewing?['durableExplicitPlayPositions']:[]),'durableViewingCloseReopen']:recovery?['servedBundleMatchesSource','joinNoAutoplay','normalRoomWithTwoPeers','durableContextWithoutHolder','durablePartialReusedAcrossPageClose','returningHolderRepairsSamePostSilently','recoveredPostExplicitPlayback']:['servedBundleMatchesSource','joinNoAutoplay','normalRoomWithTwoPeers','textFallbackAndNoArrivalPlay','imageWithTextOpenAndNoAutoplay','audioWithTextAndNoArrivalPlay','trustedAudioWithValidatedAacAndNativeDecode','audioPauseMuteAndResume','upgradePreservesSelectedAudio','draftAnchorAndNewPostsControl','loadedImageRetained','videoWithTextAndNoPreparationPlay','trustedVideoWithSignedManifestNativeFramesAndAac','videoPauseMuteAndResume','localVideoContinuesDuringOutageWithoutPlay','switchAndPerPostPosition','noPlayAtPostEnd','defaultRejoinNoAutoplay','automaticCapturedPostDeliveredOverP2P','replayArrivalNoPlay','scrollNoPlay','reconnectNoPlay','reopenNoPlay'];
 if(archiveFootball)required.push('archiveSourceMixedPlayback','archiveSignedPicture','archiveExplicitAudioPlayback','archiveSourceAndRecognition','archiveShareNoteAndEdit');
 if(availableDuringRepair)required.push('noAutoplayBeforeReceiverClose','otherPostPlaysAndPausesWithNoHolder','otherPostAndDraftSurviveRepair','repairedPlayPausesPriorAudio');
 if(publicLanding)required.push('publicRoomLanding','approvalOnlyPublicRouteObserved','publicRoomTwoWayChatNoAutoplay','responsiveSideBySideLayout');
 result.passed=!result.failure&&!expired&&required.every(k=>result.checks[k]===true)&&result.diagnostics.length===0&&Object.values(result.cleanup).every(Boolean)&&unchanged;
 await writeFile(report,JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});
 if(!result.passed)process.exitCode=1;
}

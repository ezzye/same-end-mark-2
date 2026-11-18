import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {mkdtemp, readFile, rm, writeFile, stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname, isAbsolute, join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {
 generatedFixture, row, state, completeVideo, itemDescriptors, ready,
 chooseManualVideo, joinRoom, getClip, diskSnapshot, movingPlayback,
} from './clip-piece-browser-helpers.mjs';

const app = process.env.PILOT_APP ?? process.cwd();
const {PILOT_BROWSER: executablePath, PILOT_VERSION: version, PILOT_REPORT: reportPath} = process.env;
assert(isAbsolute(app) && executablePath && isAbsolute(executablePath) && reportPath && isAbsolute(reportPath) && version);
process.umask(0o077);
const reportDir = await stat(dirname(reportPath));
assert(reportDir.isDirectory() && reportDir.uid === process.getuid() && !(reportDir.mode & 0o077), 'Use a private report directory');

process.chdir(app);
const dep = path => import(pathToFileURL(join(app, path)).href);
const [
 {createControlServer}, {launchResourceBrowser}, {installClipResumeWireObserver},
 {installRecoveryOutage}, {installSocialFeedObserver, assertNoPlaySinceNavigation, playPost},
 {installObservedPreviewBlobs}, {acquireOwned, settleCleanup, ownedRegularContext},
] = await Promise.all([
 dep('server.mjs'), dep('checks/owned-resource-browser.mjs'), dep('checks/clip-resume-wire-observer.mjs'),
 dep('checks/social-feed-recovery-case.mjs'), dep('checks/social-feed-journey-observer.mjs'),
 dep('checks/observed-preview-blobs.mjs'), dep('checks/editorial-owned-acquire.mjs'),
]);
const {build} = createRequire(join(app, 'package.json'))('esbuild');
const sha = (bytes, algo = 'sha256') => createHash(algo).update(bytes).digest('hex');
const now = () => new Date().toISOString();
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const stage = (evidence, name) => {evidence.stage = name; console.log(JSON.stringify({case:evidence.scenario, stage:name, at:now()}));};
const clean = e => String(e?.message || e).split('\n')[0].replace(/(?:https?|wss?):\/\/\S+/g,'[URL]').replace(/[A-Za-z0-9_-]{26,}/g,'[id]').slice(0,240);
const report = {startedAt:now(), version, scenarios:[], cleanup:[], errors:[], scope:'Three normal room participants on one Mac with loopback signaling and genuine WebRTC. Generated H.264/AAC entered through the application signing fixture. Receiver closes the regular-profile page and reopens in the same profile and origin. Initial supplier sends a capped amount of bulk data, then leaves after a second participant independently obtains the same complete clip. No separate network or physical device.'};
const deadline = Date.now()+190000;
const contexts = [], late = [];
let control, browser, fixture, currentPage;
const owned = (promise, ms, dispose) => acquireOwned(promise, Math.min(ms, Math.max(1, deadline-Date.now())), dispose, p => late.push(p.then(() => true, () => false)));
async function bounded(promise, limit=12000) {
 let timer;
 try {
  return await Promise.race([promise, new Promise((_, reject) => {
   timer = setTimeout(() => reject(Error('Operation deadline')), Math.max(1, Math.min(limit, deadline-Date.now())));
  })]);
 } finally {clearTimeout(timer);}
}
async function until(read, accept, label, timeout=18000) {
 const end = Math.min(deadline, Date.now()+timeout);
 while (Date.now()<end) {
  if (browser?.resources?.stop) throw Error('Browser resource guard stopped');
  const value = await bounded(read());
  if (accept(value)) return value;
  await pause(90);
 }
 throw Error('Timed out waiting for '+label);
}

async function configure(context, receiver) {
 context.setDefaultTimeout(10000);
 await context.route('**/*', route => {
  const url = new URL(route.request().url());
  if(url.origin !== report.origin || /\.(mp4|m4a|m4v|webm|wav)$/i.test(url.pathname)) {
   report.errors.push({type:'blocked-http', pathname:url.pathname.slice(0,100)});
   return route.abort();
  }
  return route.continue();
 });
 await context.routeWebSocket('**/*', route => {
  const url = new URL(route.url());
  if(url.origin.replace(/^ws/,'http') !== report.origin || url.pathname !== '/signal') {
   report.errors.push({type:'blocked-websocket', pathname:url.pathname.slice(0,100)});
   return route.close();
  }
  route.connectToServer();
 });
 if(receiver){
  await installSocialFeedObserver(context);
  await context.addInitScript(installObservedPreviewBlobs);
 }
 await context.addInitScript({content:'window.__wire=('+installClipResumeWireObserver.toString()+')();'});
}

async function pageAt(context, label) {
 const page = await owned(context.newPage(),15000,p=>p.close());
 page.on('pageerror', e => report.errors.push({type:'pageerror', label, name:e.name}));
 await page.goto(report.origin,{waitUntil:'load',timeout:16000});
 await page.waitForFunction(()=>!document.querySelector('#start-chat')?.disabled && !!window.sameEndPilotTest);
 return page;
}
const key = piece => piece.hash+':'+piece.index;
const publicPieces = pieces => pieces.map(x=>({hash:x.hash,index:x.index,bytes:x.bytes.length,sha256:sha(Buffer.from(x.bytes)),sequence:JSON.parse(x.descriptor).sequence}));
const wire = page => page.evaluate(()=>window.__wire.snapshot());

async function runScenario(scenario, receiverContext, media, contracts) {
 const result={scenario, checks:{}, stage:'setup'};
 report.scenarios.push(result);
 const opened = [];
 let receiver, source, alternate, card;
 try {
  stage(result,'room-and-signed-fixture');
  const sourceContext=await owned(browser.browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block'}),15000,c=>c.close());
  contexts.push(sourceContext);await configure(sourceContext,false);await sourceContext.addInitScript(installRecoveryOutage);
  source=await pageAt(sourceContext,'initial supplier');opened.push(source);
  receiver=await pageAt(receiverContext,'first receiver');opened.push(receiver);
  currentPage=receiver;
  await source.click('#start-chat');
  await source.waitForFunction(()=>!!document.querySelector('#invite-output')?.value);
  const invite=await source.locator('#invite-output').inputValue(), roomId=new URLSearchParams(new URL(invite).hash.slice(1)).get('room');
  const room=control.rooms.get(roomId);assert(room,'Real control-room state not found');
  await chooseManualVideo(receiver);
  await joinRoom(receiver,invite,1);await ready(source,1);
  await source.evaluate(()=>{for(const id of ['clip-still-opt-in','clip-audio-opt-in','transcript-opt-in','commentary-opt-in','clip-caption-opt-in']){const e=document.getElementById(id);e.checked=false;e.dispatchEvent(new Event('change',{bubbles:true}));}});
  const sourcePeer=[...room.members.values()].find(p=>p.role==='host')?.id;
  assert(sourcePeer);
  card=await source.evaluate(({objects,caption})=>window.sameEndPilotTest.publishFixtureClip(objects.map(({data,...x})=>({...x,bytes:Uint8Array.from(atob(data),c=>c.charCodeAt(0))})),6000,caption),
   {objects:media.objects,caption:'Generated test pattern and tone for the '+scenario+' return control.'});
  contracts.validateClipCard(card,roomId,room.sourceKey);
  assert.equal(card.totalBytes,media.bytes);
  result.card={id:card.clipId,manifestSha256:card.manifest.sha256,sourceKey:card.sourceKey,totalBytes:card.totalBytes};
  await row(receiver,card.clipId).waitFor();
  await until(()=>state(receiver,card.clipId),x=>x.card?.freshAvailabilityClaims===1,'initial sole supplier advertisement');
  await until(()=>diskSnapshot(receiver,card),x=>x.stored?.signature===card.signature,'initial signed post commit');
  await source.evaluate(()=>Object.assign(window.__recoveryOutage,{enabled:true,allowance:130000,sent:0,dropped:0}));
  await receiver.evaluate(()=>window.__wire.setPhase('first-supplier'));
  stage(result,'prepare-partial-and-verify-bytes');
  await getClip(receiver,card.clipId);
  const outage=await until(()=>source.evaluate(()=>{const {sent,dropped}=window.__recoveryOutage;return {sent,dropped};}),x=>x.dropped>0,'actual controlled data drop');
  const isMedia=x=>JSON.parse(x.descriptor).kind==='media';
  const before=await until(()=>diskSnapshot(receiver,card),x=>x.pieces.filter(p=>p.bytes.length===16384&&isMedia(p)).length>=2,'at least two verified committed media pieces');
  const manifestRows=before.pieces.filter(x=>x.hash===card.manifest.infoHash).sort((a,b)=>a.index-b.index);
  const manifestBytes=Buffer.concat(manifestRows.map(p=>Buffer.from(p.bytes)));
  assert.equal(sha(manifestBytes),card.manifest.sha256,'Committed manifest must match source signature');
  const manifest=contracts.validateClipManifest(JSON.parse(manifestBytes.toString()),card);
  for(const piece of before.pieces){
   const descriptor=JSON.parse(piece.descriptor), original=piece.hash===card.manifest.infoHash?manifestBytes:media.parts[descriptor.sequence];
   assert.equal(piece.hash,descriptor.infoHash);
   assert.deepEqual(descriptor,piece.hash===card.manifest.infoHash?card.manifest:manifest.objects[descriptor.sequence]);
   assert.equal(sha(original),descriptor.sha256);
   assert.deepEqual(Buffer.from(piece.bytes),original.subarray(piece.index*16384,(piece.index+1)*16384));
  }
  const incomplete=manifest.objects.find(d=>d.kind==='media'&&before.pieces.filter(x=>x.hash===d.infoHash).length>=2&&before.pieces.filter(x=>x.hash===d.infoHash).reduce((n,x)=>n+x.bytes.length,0)<d.lengthBytes);
  assert(incomplete, 'Need at least two durable pieces of one genuinely incomplete media object');
  const firstWire=await wire(receiver);
  assert.deepEqual(firstWire.errors,[]);
  const firstRequests=firstWire.events.filter(e=>e.type==='request'&&e.hash===incomplete.infoHash);
  assert(firstRequests.length>0,'Receiver requested actual piece ranges from first peer');
  await assertNoPlaySinceNavigation(receiver);
  const statusBefore=await state(receiver,card.clipId);
  assert(!statusBefore.card.memory?.complete&&!statusBefore.card.disk?.indexed,'No complete copy at page closure');
  result.before={outage,pieces:publicPieces(before.pieces),mediaObject:incomplete,requests:firstRequests};
  result.checks.signatureInitialAndPartialVerified=true;
  stage(result,'really-close-receiver-page');
  await receiver.close();
  assert(receiver.isClosed()&&!receiverContext.pages().includes(receiver));
  await until(async()=>room.members.size,x=>x===1,'closed receiver to disappear from signaling');
  currentPage=undefined;
  result.checks.actualPageClose=true;
  await source.evaluate(()=>{window.__recoveryOutage.enabled=false;});
  stage(result,'alternate-obtains-complete-same-copy');
  const alternateContext=await owned(browser.browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block'}),15000,c=>c.close());
  contexts.push(alternateContext);await configure(alternateContext,false);
  alternate=await pageAt(alternateContext,'alternate');opened.push(alternate);currentPage=alternate;
  await chooseManualVideo(alternate);
  await joinRoom(alternate,invite,1);
  await getClip(alternate,card.clipId);
  const completeB=await until(()=>state(alternate,card.clipId),completeVideo,'alternate verified complete video');
  assert.equal(completeB.card.manifest.sha256,card.manifest.sha256);
  assert.deepEqual(itemDescriptors(completeB).map(x=>x.sha256),[card.manifest.sha256,...manifest.objects.map(x=>x.sha256)]);
  const alternatePeer=[...room.members.values()].find(p=>p.role==='viewer')?.id;
  assert(alternatePeer && alternatePeer!==sourcePeer);
  result.alternate={manifestSha256:completeB.card.manifest.sha256,objectHashes:itemDescriptors(completeB).map(x=>x.sha256)};
  result.checks.alternateSameCompleteRepresentation=true;
  stage(result,'initial-supplier-departs');
  await source.close();
  assert(source.isClosed());
  await until(async()=>[...room.members.keys()],x=>x.length===1&&x[0]===alternatePeer&&!x.includes(sourcePeer),'initial supplier removed from room');
  result.checks.initialSupplierGone=true;
  await alternate.evaluate(()=>window.__wire.setPhase('alternate-serving-return'));
  stage(result,'reopen-same-profile-and-check-indexeddb');
  const reopened=await pageAt(receiverContext,'returned receiver');opened.push(reopened);currentPage=reopened;
  await assertNoPlaySinceNavigation(reopened);
  const originalInDb=await diskSnapshot(reopened,card);
  assert.deepEqual(originalInDb.stored,card,'Reopened durable card differs from signed original');
  for(const piece of before.pieces){
   const restored=originalInDb.pieces.find(x=>key(x)===key(piece));
   assert.deepEqual(restored,piece,'A committed candidate did not survive the page close');
  }
  const targetPiece=before.pieces.find(x=>x.hash===incomplete.infoHash);
  const damaged=scenario==='corrupt'?{hash:targetPiece.hash,index:targetPiece.index}:null;
  if(damaged) await diskSnapshot(reopened,card,damaged);
  const effective=await diskSnapshot(reopened,card);
  const good = effective.pieces.filter(x=>x.hash===incomplete.infoHash&&(!damaged||key(x)!==key(damaged)));
  assert(good.length>0,'There must be at least one still-good saved piece of this same object');
  for(const p of effective.pieces) {
   const previous=originalInDb.pieces.find(x=>key(x)===key(p));
   assert(previous);
   if(damaged&&key(p)===key(damaged)){
    assert.equal(p.bytes.length,previous.bytes.length);
    assert.notEqual(sha(Buffer.from(p.bytes)),sha(Buffer.from(previous.bytes)));
    assert.deepEqual(p.bytes.slice(1),previous.bytes.slice(1));
   } else assert.deepEqual(p,previous);
  }
  const missing=Array.from({length:Math.ceil(incomplete.lengthBytes/16384)},(_,i)=>i).filter(i=>!originalInDb.pieces.some(p=>p.hash===incomplete.infoHash&&p.index===i));
  assert(missing.length>0,'At least one naturally absent piece is required');
  result.reopened={sameDocumentReopened:false, sameBrowserContext:reopened.context()===receiverContext, pieces:publicPieces(effective.pieces),goodIndexes:good.map(x=>x.index),damagedIndex:damaged?.index??null,absentIndexes:missing};
  assert(result.reopened.sameBrowserContext);
  result.checks.committedBytesAfterRealReopen=true;

  stage(result,'one-get-from-alternate');
  await reopened.evaluate(()=>window.__wire.setPhase('returning-receiver'));
  await joinRoom(reopened,invite,1);
  result.checks.manualPreferenceRestored=true;
  assert(room.members.has(alternatePeer)&&!room.members.has(sourcePeer));
  await until(()=>state(reopened,card.clipId),x=>x.card?.freshAvailabilityClaims===1,'alternate holder advertised same signed card');
  await assertNoPlaySinceNavigation(reopened);
  await getClip(reopened,card.clipId);
  const returned=await until(()=>state(reopened,card.clipId),x=>completeVideo(x) ||
   x.viewer?.failedCount>0 || (!x.viewer?.active&&x.status?.includes('could not be retrieved')),'returning Get settles',30000);
  const noPlay=await assertNoPlaySinceNavigation(reopened);
  const finalWire=await wire(reopened), sourceWire=await wire(alternate);
  assert.deepEqual(finalWire.errors,[]);
  assert.deepEqual(sourceWire.errors,[]);
  const requests=finalWire.events.filter(e=>e.type==='request'&&e.openPhase==='returning-receiver'&&e.hash===incomplete.infoHash);
  const sent=sourceWire.events.filter(e=>e.type==='piece'&&e.openPhase==='alternate-serving-return'&&e.hash===incomplete.infoHash);
  const repeatedGood=good.map(x=>x.index).filter(i=>requests.some(r=>r.index===i));
  result.transfer={requests,servingAlternate:sent,receiverEvents:finalWire.events,alternateEvents:sourceWire.events.filter(e=>e.openPhase==='alternate-serving-return'),repeatGoodIndexes:repeatedGood,finalState:returned,getClicks:noPlay.observer.clicks.filter(x=>x.action==='get'&&x.post===card.clipId).length,playAttempts:noPlay.observer.calls.length};
  assert.equal(result.transfer.getClicks,1,'Exactly one trusted Get');
  result.checks.noAutoplay=true;
  assert(completeVideo(returned),'One Get did not complete a verified playable copy from the alternate');
  assert.equal(returned.card.manifest.sha256,card.manifest.sha256);
  assert.deepEqual(itemDescriptors(returned).map(x=>x.sha256),[card.manifest.sha256,...manifest.objects.map(x=>x.sha256)]);
  assert(requests.length&&sent.length,'Missing observed alternate WebRTC piece traffic');
  for(const request of requests) assert(request.index<Math.ceil(incomplete.lengthBytes/16384)&&request.offset===0&&request.length===Math.min(16384,incomplete.lengthBytes-request.index*16384),'Invalid observed piece range');
  for(const index of [...missing,...(damaged?[damaged.index]:[])]) {
   assert(requests.some(x=>x.index===index),'An absent or damaged candidate was not requested');
   assert(sent.some(x=>x.index===index),'An absent or damaged candidate was not served by the alternate');
  }
  assert.deepEqual(repeatedGood,[],'Verified persisted indexes were requested again');
  result.checks.oneGetReusedIntactAndRepairedMissing=true;
  stage(result,'trusted-play-signed-clip');
  const playback=await playPost(reopened,card.clipId,'video',12000);
  const played=await movingPlayback(reopened);
  assert(played.width===640&&played.height===360&&played.changedPixels>=12&&played.elapsed>.1,'Moving decoded pixels not established');
  assert.equal(played.blob.sha256,media.sha256,'Played bytes differ from the complete signed clip fixture');
  assert.equal(played.blob.bytes,card.totalBytes);
  result.playback={...played,click:playback.click,call:playback.nativeCall,active:playback.active};
  const image=await reopened.locator('#clip-player').screenshot({timeout:5000});
  await writeFile(reportPath+'.'+scenario+'.video.png',image,{flag:'wx',mode:0o600});
  result.playback.screenshotSha256=sha(image);
  result.checks.signedClipPlaysOnlyAfterTrustedPlay=true;
  stage(result,'finish-repaired-clip');
  const end = await until(async () => {
   const snapshot = await reopened.evaluate(() => window.__socialFeedObserver.snapshot());
   assert(!snapshot.overflow);
   return snapshot.ends.find(event => event.id === 'clip-player' && event.post === card.clipId && event.trusted);
  }, Boolean, 'selected repaired clip to finish', card.durationMs+10000);
  const seconds = card.durationMs/1000;
  assert(Math.abs(end.duration-seconds)<0.25 && Math.abs(end.position-end.duration)<0.1, 'Wrong duration at native end');
  assert(end.ranges===1 && end.from<=0.15 && end.to>=end.duration-0.15, 'Clip did not play continuously from the start');
  assert(end.at-playback.click.at >= (seconds-0.25)*1000 && end.frames>playback.active.frames, 'Playback did not advance through the clip');
  await pause(3000);
  const after = await reopened.evaluate(() => ({
   ...window.__socialFeedObserver.snapshot(),
   running:[...document.querySelectorAll('audio,video')].some(element => !element.paused && !element.ended),
  }));
  assert(!after.overflow && !after.running);
  assert.equal(after.calls.length,1,'Unexpected additional playback request');
  assert(after.starts.length>0 && after.starts.every(event => event.id==='clip-player' && event.post===card.clipId && event.at<=end.at),
   'Another media item started or the clip restarted');
  assert.equal(after.ends.length,1,'Unexpected additional end event');
  result.playback.completion={...end,wallTimeFromPlayMs:end.at-playback.click.at,quietMs:3000};
  result.checks.repairedClipFinishedAndStayedStopped=true;
  result.passed=true;stage(result,'complete');
 } catch(error) {
  result.failure={stage:result.stage,error:clean(error)};
  if(currentPage&&!currentPage.isClosed()&&card) {
   try{
    result.failureState=await bounded(state(currentPage,card.clipId),1500);
    result.failureWire=await bounded(wire(currentPage),1500);
    if(alternate&&!alternate.isClosed()) result.failureAlternateWire=await bounded(wire(alternate),1500);
   }catch{}
  }
  console.log(JSON.stringify({case:scenario,...result.failure}));
 } finally {
  for(const page of opened) if(!page.isClosed()) {
   const done=await settleCleanup(()=>page.close(),5000);
   if(done.status!=='closed') report.errors.push({type:'page-cleanup',case:scenario,status:done.status});
  }
  currentPage=undefined;
 }
}

try {
 delete process.env.PILOT_STATE_FILE;
 delete process.env.DEEPSEEK_API_KEY;
 delete process.env.OPENAI_API_KEY;
 fixture=await mkdtemp(join(tmpdir(),'semk2-post-reopen-'));
 const fixtureMedia=await generatedFixture(fixture);
 const out=await build({entryPoints:['src/clip-contract.ts'],bundle:true,platform:'node',format:'esm',write:false});
 const contracts=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));
 report.source={sha256:fixtureMedia.sha256,bytes:fixtureMedia.bytes,objects:fixtureMedia.parts.map(x=>({length:x.length,sha256:sha(x)}))};
 const tracked=['checks/post-reopen-piece-repair-browser.mjs','checks/clip-piece-browser-helpers.mjs',
  'checks/social-feed-journey-observer.mjs','dist/app.js','src/app.ts','src/clip-room.ts','src/peer-engine.ts','src/social-feed-disk.ts','server.mjs'];
 const provenance=async()=>Object.fromEntries(await Promise.all(tracked.map(async x=>[x,sha(await readFile(x))])));
 report.inputHashesBefore=await provenance();
 const head=spawnSync('git',['rev-parse','HEAD'],{encoding:'utf8'});
 report.head=head.stdout.trim();
 control=createControlServer({testMode:true,maxPeers:4,iceServers:[],allowedOrigins:[]});
 await bounded(new Promise((resolve,reject)=>{control.server.once('error',reject);control.server.listen(0,'127.0.0.1',resolve);}));
 report.origin='http://127.0.0.1:'+control.server.address().port;
 const config=await (await fetch(report.origin+'/api/config')).json();
 assert(!config.commentary?.available,'Paid commentary must be disabled in this fixture');
 browser=await owned(launchResourceBrowser({executablePath,version,label:'post-reopen-alternate-resume',autoplayPolicy:'document-user-activation-required',args:['--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns','--disable-background-timer-throttling','--disable-renderer-backgrounding']}),55000,b=>b.close());
 const receiverContext=ownedRegularContext(browser.browser);
 for(const page of receiverContext.pages()) await page.close();
 await configure(receiverContext,true);
 for(const name of (process.env.PILOT_CASE?.split(',')??['intact','corrupt'])) {
  assert(['intact','corrupt'].includes(name));
  await runScenario(name,receiverContext,fixtureMedia,contracts);
 }
 report.inputHashesAfter=await provenance();
 assert.deepEqual(report.inputHashesBefore,report.inputHashesAfter,'Function inputs changed during run');
} catch(error) {
 report.failure=clean(error);
 console.log(JSON.stringify({setupError:report.failure}));
} finally {
 async function cleanup(name,operation,ms=8000) {
  const status=await settleCleanup(operation,ms);
  report.cleanup.push({name,status:status.status});
  if(status.status!=='closed')report.errors.push({type:'cleanup',name,status:status.status});
  return status.value;
 }
 for(const [index,c] of contexts.entries()) await cleanup('context-'+index,()=>c.close());
 if(browser) report.resourceAudit=(await cleanup('owned-Chromium',()=>browser.close(),55000))?.passed===true;
 if(control?.server.listening) await cleanup('control-server',()=>control.close());
 if(late.length){
  const values=await cleanup('late-acquisitions',()=>Promise.all(late),55000);
  if(values?.some(x=>!x))report.errors.push({type:'late-acquisition-cleanup'});
 }
 if(fixture)await cleanup('private-temp-media',()=>rm(fixture,{recursive:true,force:true}));
 delete report.origin;
 report.finishedAt=now();
 report.passed=!report.failure&&!report.errors.length&&report.resourceAudit===true&&report.scenarios.length>0&&report.scenarios.every(x=>x.passed);
 await writeFile(reportPath,JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});
 console.log(JSON.stringify({passed:report.passed,cases:report.scenarios.map(x=>({name:x.scenario,passed:!!x.passed,failure:x.failure})),resourceAudit:report.resourceAudit,errors:report.errors}));
 if(!report.passed)process.exitCode=1;
}

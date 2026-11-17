// Local recording qualification. Raw inputs enter the host through the owned
// browser control channel. The viewer gets media and words only from its peer.
import assert from 'node:assert/strict';
import {createHash, randomBytes} from 'node:crypto';
import {lstat, open, readFile, readdir, realpath, writeFile} from 'node:fs/promises';
import {dirname, isAbsolute, resolve, sep} from 'node:path';
import {build} from 'esbuild';
import {ASR_HTTP_ASSETS} from '../asr-assets.mjs';
import {PAGE_ASSETS} from '../photo-assets.mjs';
import {readApplicationNotices} from '../dependency-notices.mjs';
import {createControlServer} from '../server.mjs';
import {launchResourceBrowser} from './owned-resource-browser.mjs';
import {OWNED_RESOURCE_INPUTS} from './owned-resource-inputs.mjs';
import {installObservedPreviewBlobs} from './observed-preview-blobs.mjs';
import {assertNoPlaySinceNavigation, decodedAudioEvidence, installSocialFeedObserver, playPost, requirePost} from './social-feed-journey-observer.mjs';
import {recognitionNetworkDecision, recordRecognitionNetwork} from './recognition-network-policy.mjs';
import {allowedRenditionCodeRequest,readBrowserRenditionCode} from './rendition-browser-assets.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const hashPattern = /^[0-9a-f]{64}$/;
const caption = 'Recorded football excerpt';
const readyMode=process.env.PILOT_VIDEO_READY==='1';
const durationMs = Number(process.env.PILOT_FOOTBALL_DURATION_MS);
const {PILOT_FOOTBALL_WAV:wavPath, PILOT_FOOTBALL_MP4:mp4Path, PILOT_FOOTBALL_WAV_SHA256:wavSha, PILOT_FOOTBALL_MP4_SHA256:mp4Sha,
  PILOT_REPORT:reportPath, PILOT_BROWSER:executablePath, PILOT_VERSION:version} = process.env;
assert([wavPath,mp4Path,reportPath,executablePath].every(path => path && isAbsolute(path)), 'Use absolute input, report and browser paths.');
assert(hashPattern.test(wavSha) && hashPattern.test(mp4Sha), 'Expected fixture SHA-256 digests are required.');
assert(version && durationMs >= 60000 && durationMs <= 90000 && durationMs % 2000 === 0, 'Pin browser version and an even 60–90 second duration.');
assert(reportPath.endsWith('.json') && resolve(reportPath) === reportPath, 'Use a canonical absolute JSON report path.');
const outputDir = dirname(reportPath), outputStat = await lstat(outputDir);
assert(outputStat.isDirectory() && outputStat.uid === process.getuid() && (outputStat.mode & 0o777) === 0o700 && await realpath(outputDir) === outputDir,
  'The report needs a private owner-only directory.');
const sourceRoot = await realpath(resolve('../..'));
assert(outputDir !== sourceRoot && !outputDir.startsWith(sourceRoot + sep), 'Keep recorded material and reports outside the checkout.');
const destination = await open(reportPath,'wx',0o600);
const started = performance.now();
const report = {schema:'same-end-real-recorded-football-v1', passed:false, durationMs,
  scope:readyMode?'Private recorded fixture; separate production sender decode qualification and test-only signed publication, followed by ordinary receiver Get and explicit Play. One Mac, separate browser contexts; no capture, provider, physical-device or human-listening evidence.': 'Pre-cut PCM through production local speech model and worker, with test-only publication into normal signed room paths and production transcript publication pacing. Clip-relative audio clock. One Mac and browser process, separate contexts. Live capture, audio worklet, live ASR scheduling, sampled-clip captioner, provider calls, semantic accuracy and physical-device acceptance were outside this run. Browser output muted; no human listening.',
  checks:{}, events:[], network:{entries:[], blocked:0, deniedSocket:0}, inputFreeze:null, speech:null, signed:null, playback:null, cleanup:{}};
let stage, paths, before, owner, control, timer, host, viewer;
const stageReached = name => {
  stage = name;
  report.events.push({stage:name, elapsedMs:Math.round(performance.now()-started)});
  process.stdout.write(JSON.stringify(report.events.at(-1))+'\n');
};
const timeout = async (promise, ms) => {
  let token;
  try { return await Promise.race([promise, new Promise((_,reject) => {token=setTimeout(() => reject(Error('Operation timed out.')),ms)})]); }
  finally { clearTimeout(token); }
};
const wait = (page, predicate, arg, ms = 30000) => page.waitForFunction(predicate,arg,{timeout:ms,polling:200});
const ready = page => wait(page, () => document.querySelector('#chat-status')?.textContent.startsWith('1 chat connection') && !document.querySelector('#chat-send')?.disabled);
const walk = async dir => (await readdir(dir,{recursive:true,withFileTypes:true})).filter(e => e.isFile()).map(e => resolve(e.parentPath,e.name));
const fingerprint = async () => {
  const result = {};
  for (const file of paths) result[file] = sha(await readFile(file));
  return result;
};
async function privateInput(path, expected, limit) {
  const stat = await lstat(path);
  assert(stat.isFile() && stat.size > 0 && stat.size <= limit && stat.uid === process.getuid() && (stat.mode & 0o077) === 0 && await realpath(path) === path,
    'Recording input must be a bounded owner-only file.');
  assert(!path.startsWith(sourceRoot + sep), 'Keep recorded inputs outside the checkout.');
  const data = await readFile(path);
  assert.equal(sha(data),expected,'Input bytes differ from the pinned digest.');
  return data;
}
function recordedPcm(wave) {
  assert(wave.length >= 44 && wave.toString('ascii',0,4) === 'RIFF' && wave.toString('ascii',8,12) === 'WAVE' && wave.readUInt32LE(4) === wave.length-8,
    'Expected a finite WAV file.');
  let format, pcm;
  for (let at=12; at<wave.length;) {
    assert(at+8 <= wave.length,'Truncated WAV chunk.');
    const name = wave.toString('ascii',at,at+4), size = wave.readUInt32LE(at+4), end=at+8+size;
    assert(end+size%2 <= wave.length,'Invalid WAV chunk size.');
    if (name === 'fmt ') { assert(!format && size === 16,'Expected PCM WAV format.'); format=wave.subarray(at+8,end); }
    if (name === 'data') { assert(!pcm,'Expected one WAV payload.'); pcm=wave.subarray(at+8,end); }
    at=end+size%2;
  }
  assert(format && pcm && format.readUInt16LE(0) === 1 && format.readUInt16LE(2) === 1 && format.readUInt32LE(4) === 16000 &&
    format.readUInt32LE(8) === 32000 && format.readUInt16LE(12) === 2 && format.readUInt16LE(14) === 16 && pcm.length === durationMs * 32,
    'Expected 16 kHz mono PCM16 for the exact selected interval.');
  return pcm;
}
function recordedMp4(video) {
  const parts = [];
  let position = 0;
  function next(expected) {
    assert(position + 8 <= video.length,'MP4 box header is truncated.');
    const size=video.readUInt32BE(position), kind=video.toString('ascii',position+4,position+8);
    assert(kind === expected && size >= 8 && position + size <= video.length,'Unexpected fragmented MP4 structure.');
    position += size;
  }
  next('ftyp');next('moov');parts.push(video.subarray(0,position));
  for (let i=0;i<durationMs/2000;i++) {
    const start = position;
    next('moof');next('mdat');parts.push(video.subarray(start,position));
  }
  const playable = video.subarray(0,position);
  if (position < video.length) next('mfra');
  assert.equal(position,video.length,'Unexpected MP4 trailing bytes.');
  return {parts, playable};
}

// Capture permissions are blocked mechanically. The wire observer only keeps
// room records for validation and never changes outgoing or incoming messages.
function installWireObserver() {
  const records = [], captures = {display:0,microphone:0}, outgoing={};
  const recordTypes=['clip-card','automatic-transcript','programme-position'];
  let overflow = false;
  navigator.mediaDevices.getDisplayMedia = async () => { captures.display++; throw Error('Fixture is capture-free.'); };
  navigator.mediaDevices.getUserMedia = async () => { captures.microphone++; throw Error('Fixture is capture-free.'); };
  const attach = channel => channel.addEventListener('message', ({data}) => {
    if (typeof data !== 'string') return;
    try {
      const item = JSON.parse(data);
      if (!recordTypes.includes(item.type)) return;
      if (records.length < 256) records.push(item); else overflow=true;
    } catch { /* Non-room protocol payload. */ }
  });
  const send=RTCDataChannel.prototype.send;
  RTCDataChannel.prototype.send=function (data) {
    const result=Reflect.apply(send,this,[data]);
    if (typeof data==='string') try {
      const {type}=JSON.parse(data);
      if (recordTypes.includes(type)) outgoing[type]=(outgoing[type]??0)+1;
    } catch { /* Non-room protocol payload. */ }
    return result;
  };
  window.RTCPeerConnection = new Proxy(window.RTCPeerConnection, {construct(target,args,receiver) {
    const connection = Reflect.construct(target,args,receiver);
    const create = connection.createDataChannel.bind(connection);
    connection.createDataChannel = (...options) => { const channel=create(...options); attach(channel); return channel; };
    connection.addEventListener('datachannel',event => attach(event.channel));
    return connection;
  }});
  window.__recordedWire = {records, captures, outgoing, get overflow(){return overflow}};
}

try {
  stageReached('freeze-inputs');
  const video = await privateInput(mp4Path,mp4Sha,8*1024*1024);
  const wave = await privateInput(wavPath,wavSha,3*1024*1024);
  const pcm = recordedPcm(wave), {parts,playable} = recordedMp4(video);
  const rendition = await readBrowserRenditionCode();
  const staticPaths = [...Object.keys(PAGE_ASSETS),...Object.keys(ASR_HTTP_ASSETS)];
  const fixture = await build({entryPoints:['checks/real-football-fixture.ts'],bundle:true,write:false,format:'iife',platform:'browser',target:'chrome120',metafile:true});
  const script = fixture.outputFiles[0].text;
  paths = [...new Set([...await walk('src'),...await walk('infra'),...Object.keys(fixture.metafile.inputs).filter(path=>!path.startsWith("(disabled):")),
    ...(await readdir('.')).filter(name => /\.(mjs|mts|json)$/.test(name)),...staticPaths.map(path => 'dist'+path),...OWNED_RESOURCE_INPUTS,...rendition.inputPaths,
    'index.html','dist/app.js','checks/real-football-browser.mjs','checks/observed-preview-blobs.mjs','checks/social-feed-journey-observer.mjs',
    'checks/recognition-network-policy.mjs','node_modules/esbuild/bin/esbuild',wavPath,mp4Path,await realpath(executablePath),await realpath(process.execPath)].map(path => resolve(path)))].sort();
  before = await fingerprint();
  assert.equal(before[mp4Path],mp4Sha); assert.equal(before[wavPath],wavSha);
  const rebuilt = await build({entryPoints:['src/app.ts'],bundle:true,platform:'browser',format:'iife',write:false,target:['chrome120','safari17'],sourcemap:false,
    banner:{js:(await readApplicationNotices()).join('\n')}});
  assert.equal(sha(rebuilt.outputFiles[0].contents),before[resolve('dist/app.js')],'Served app differs from source.');
  assert.deepEqual(await fingerprint(),before,'Inputs changed during preflight.');
  report.inputFreeze = {count:paths.length, sourceFingerprint:sha(JSON.stringify(Object.entries(before).filter(([path])=>path.startsWith(sourceRoot+sep)).map(([path,digest])=>[path.slice(sourceRoot.length+1),digest]))),
    appSha256:before[resolve('dist/app.js')], fixtureSha256:sha(script), videoSha256:mp4Sha, waveSha256:wavSha, playableSha256:sha(playable), browserSha256:before[await realpath(executablePath)], browserVersion:version};
  report.checks.frozenPreflight=true;

  stageReached('launch');
  control=createControlServer({testMode:true, maxRooms:1, maxPeers:2, iceServers:[], allowedOrigins:[], holderLookup:false, stateFile:''});
  await timeout(new Promise((done,fail) => {control.server.once('error',fail);control.server.listen(0,'127.0.0.1',done)}),10000);
  const base = `http://127.0.0.1:${control.server.address().port}`, socketUrl = `${base.replace('http:','ws:')}/signal`;
  owner = await launchResourceBrowser({executablePath,version,label:'real-recorded-football',autoplayPolicy:'document-user-activation-required',
    args:['--allow-loopback-in-peer-connection','--disable-background-networking','--no-proxy-server','--mute-audio']});
  timer = setTimeout(() => { report.deadlineReached=true;void owner.close().catch(()=>{}); },260000);
  async function makePage(isViewer) {
    const context = await owner.browser.newContext({serviceWorkers:'block', viewport:isViewer?{width:390,height:844}:{width:1280,height:900}});
    await context.route('**/*', async route => {
      const request=route.request();
      // Blob and inline data are process-local; disallow HTTP except the fixed app/control allowlist.
      if (/^(blob|data):/.test(request.url())) return route.continue();
      const decision=recognitionNetworkDecision({url:request.url(),method:request.method(),body:request.postData(),origin:base,
        pagePaths:Object.keys(PAGE_ASSETS),asrPaths:Object.keys(ASR_HTTP_ASSETS),renditionAllowed:allowedRenditionCodeRequest(rendition,base,request.url(),request.method(),request.postData())});
      recordRecognitionNetwork(report.network,decision,decision.allow?'allowed':'blocked');
      if (decision.allow) return route.continue();
      report.network.blocked++;
      return route.abort();
    });
    await context.routeWebSocket('**/*', route => {
      if (route.url() === socketUrl) route.connectToServer();
      else { report.network.deniedSocket++;void route.close(); }
    });
    await context.addInitScript({content:script});
    await context.addInitScript(installWireObserver);
    if (isViewer) { await context.addInitScript(installObservedPreviewBlobs); await installSocialFeedObserver(context); }
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    await page.goto(base,{waitUntil:'load'});
    return page;
  }

  stageReached('recognize-recorded-audio');
  host = await makePage(false);
  if(!readyMode){report.speech = await timeout(host.evaluate(encoded => window.__realFootball.recognize(encoded),pcm.toString('base64')),115000);
  assert(report.speech.released && report.speech.windows.some(w => w.segments.some(s => s.text.trim())), 'The model produced no recognizable words.');
  report.checks.recordedAudioRecognized=true;}
  else {await timeout(host.evaluate(({parts,durationMs})=>window.__realFootball.qualify(parts,durationMs),{parts:parts.map(part=>part.toString('base64')),durationMs}),20000);report.checks.senderDecodeQualification=true;}

  stageReached('join-room');
  viewer=await makePage(true);
  await wait(host,() => document.querySelector('#start-chat')?.disabled === false);
  await host.click('#start-chat');
  await wait(host,() => !!document.querySelector('#invite-output')?.value);
  const invite=await host.locator('#invite-output').inputValue();
  const invitation=new URL(invite), params=new URLSearchParams(invitation.hash.slice(1));
  const expected={roomId:params.get('room'),sourceKey:params.get('source')};
  assert(invitation.origin===base && /^[\w-]{22}$/.test(expected.roomId) && /^[\w-]{43}$/.test(expected.sourceKey),'Invalid same-origin invitation.');
  await viewer.evaluate(() => {document.querySelector('#join-video-auto').checked=false;});
  await viewer.fill('#invite-input',invite);
  await viewer.click('#join');
  await Promise.all([ready(host),ready(viewer)]);
  await assertNoPlaySinceNavigation(viewer);

  stageReached('signed-recorded-post');
  const card=await timeout(host.evaluate(({parts,durationMs,caption}) => window.sameEndPilotTest.publishFixtureClip(window.__realFootball.clipObjects(parts,durationMs),durationMs,caption),
    {parts:parts.map(part=>part.toString('base64')),durationMs,caption}),30000);
  assert(card && /^[\w-]{43}$/.test(card.clipId) && card.totalBytes===playable.length,'Room did not sign the recorded post.');
  await wait(viewer, sig => window.__recordedWire.records.some(item=>item.signature===sig),card.signature);
  assert(await viewer.evaluate(({card,expected}) => {
    const value=window.__recordedWire.records.find(item=>item.signature===card.signature);
    return value && JSON.stringify(value)===JSON.stringify(card) && window.__realFootball.verify(value,expected);
  },{card,expected}),'Viewer did not validate the received signed card.');
  await requirePost(viewer,card.clipId,'text',caption);
  report.checks.signedPostReceived=true;

  const row=viewer.locator(`li[data-entry-type="clip"][data-clip-id="${card.clipId}"]`);
  const details=row.locator('details').first();
  const openDetails=async () => {
    if (!await details.evaluate(element=>element.open)) await details.locator('summary').click();
  };
  if(!readyMode) try {
    stageReached('sign-recognized-words');
    const signed=await timeout(host.evaluate(async ({windows,card,recording}) => {
      const fixture=window.sameEndPilotTest;
      const position=await fixture.publishFixturePosition('clip',card.clipId,recording,0,card.durationMs);
      const publication=await window.__realFootball.publishRecognizedWindows(windows,async (text,startMs,endMs)=>{
        const entry=await fixture.publishFixtureTranscript(text,startMs,endMs);
        const placement=await fixture.publishFixturePosition('transcript',entry.id,recording,startMs,endMs);
        if (!placement) throw Error('Recognized words were not bound to the recording.');
        return {entry,position:placement};
      });
      return {position,publication};
    },{windows:report.speech.windows,card,recording:randomBytes(32).toString('base64url')}),25000);
    const {eligibleSegments,records,stats}=signed.publication;
    const entries=records.map(({text,startMs,endMs})=>({text,startMs,endMs}));
    report.signed={segments:entries,eligibleSegments,publisherStats:stats,manifestSha256:card.manifest.sha256,signedCardAndPositionsVerifiedOnViewer:false};
    assert(signed.position && entries.length>0 && stats.published===entries.length && stats.failed===0 && stats.omitted===0 &&
      records.every(({text,startMs,endMs,result:{entry}})=>text===entry.text&&startMs===entry.startMs&&endMs===entry.endMs),'Paced source publication failed.');
    const signatures=[signed.position.signature,...records.flatMap(({result:{entry,position}})=>[entry.signature,position.signature])];
    report.signed.expectedWireReceipts=signatures.length;
    stageReached('receive-recognized-words');
    await wait(viewer, signatures => signatures.every(signature=>window.__recordedWire.records.some(record=>record.signature===signature)),signatures);
    assert(await viewer.evaluate(({card,signatures,expected}) => {
      const wire=window.__recordedWire;
      const records=signatures.map(signature=>wire.records.find(item=>item.signature===signature));
      const entries=records.slice(1).filter((_,i)=>i%2===0).map((entry,i)=>({entry,position:records[2+2*i]}));
      return !wire.overflow && window.__realFootball.verify(card,expected,records[0],entries);
    },{card,signatures,expected}),'Viewer did not validate transcript and position signatures.');
    report.signed.signedCardAndPositionsVerifiedOnViewer=true;
    stageReached('open-recognized-word-disclosure');
    await openDetails();
    stageReached('render-recognized-words');
    const prose='li[data-entry-type="transcript"] > .card-body > p';
    const excerpt=`li[data-clip-id="${card.clipId}"] [data-transcript-fragments] p`;
    await viewer.locator(`${prose}:visible, ${excerpt}:visible`).first().waitFor({state:'visible',timeout:15000});
    const rendered=await viewer.evaluate(({prose,excerpt,signed})=>{
      const textById=new Map(signed);
      const visible = element => element.getClientRects().length>0 && getComputedStyle(element).visibility==='visible' && !element.closest('[hidden]');
      const reading=[];
      for (const paragraph of document.querySelectorAll(`${prose}, ${excerpt}`)) {
        const text=paragraph.innerText.trim();
        if (!text || !visible(paragraph)) continue;
        const isPassage=paragraph.matches(prose);
        const ids=isPassage?[...paragraph.closest('li').querySelectorAll('[data-transcript-id]')].map(el=>el.dataset.transcriptId):
          [JSON.parse(paragraph.parentElement.querySelector('[data-fragment-key]')?.dataset.fragmentKey??'[]')[2]];
        const source=ids.map(id=>textById.get(id));
        const verified=source.length>0&&source.every(Boolean)&&source.join(' ').startsWith(text);
        reading.push({kind:isPassage?'transcript-card':'clip-excerpt',text,verified});
      }
      return reading;
    },{prose,excerpt,signed:records.map(({result:{entry}})=>[entry.id,entry.text])});
    assert(rendered.length>0 && rendered.every(item=>item.verified),'Visible transcript words differ from the signed entries.');
    report.signed.rendered=rendered;
    try {
      const screenshot=await viewer.screenshot({fullPage:true,timeout:10000,
        mask:[viewer.locator('#invite-input,#invite-output,textarea,a[href*="#room="]')],maskColor:'#222'});
      assert(screenshot.length>0&&screenshot.length<=4*1024*1024,'Viewer screenshot exceeds its bounds.');
      await writeFile(reportPath+'.viewer.png',screenshot,{flag:'wx',mode:0o600});
      report.screenshot={sha256:sha(screenshot),bytes:screenshot.length};
    } catch (error) { report.screenshotFailure=error?.name||'Error'; }
    report.checks.recognizedWordsOnViewer=true;
  } catch (error) {
    report.signedFailure={stage,error:error?.name||'Error',
      hostWire:await timeout(host.evaluate(()=>window.__recordedWire.outgoing),2000).catch(()=>null),
      viewerState:await timeout(viewer.evaluate(id=>{
        const wire=window.__recordedWire;
        const row=[...document.querySelectorAll('li[data-entry-type="clip"]')].find(el=>el.dataset.clipId===id);
        const fragment=row?.querySelector('[data-transcript-fragments]');
        const received={};
        for(const item of wire.records) received[item.type]=(received[item.type]??0)+1;
        return {received,overflow:wire.overflow,detailsOpen:row?.querySelector('details')?.open??null,linkedParagraphs:fragment?.querySelectorAll('p').length??null,
          linkedHidden:fragment?.hidden??null,pendingParagraphs:document.querySelectorAll('#transcript-pending-content p').length,
          timelineTranscriptRows:document.querySelectorAll('li[data-entry-type="transcript"]').length};
      },card.clipId),2000).catch(()=>null)};
  }

  if(readyMode){
    stageReached('announced-only');
    await wait(viewer, id => {const r=[...document.querySelectorAll('li[data-entry-type="clip"]')].find(x=>x.dataset.clipId===id);return r?.querySelector('[data-action="get"]')?.getAttribute('aria-disabled')==='false'},card.clipId);
    const announced=await row.evaluate(r=>({playHidden:r.querySelector('[data-action="play"]').hidden,getHidden:r.querySelector('[data-action="get"]').hidden,caption:r.innerText.includes('Recorded football excerpt')}));
    assert(announced.playHidden&&!announced.getHidden&&announced.caption,'Announced-only row must retain words and Get without offering Play');
    await assertNoPlaySinceNavigation(viewer);report.checks.announcedOnlyNoPlay=true;
    const shot=await viewer.screenshot({fullPage:true,mask:[viewer.locator('#invite-input,#invite-output,textarea,a[href*="#room="]')],maskColor:'#222'});
    await writeFile(reportPath+'.announced.png',shot,{flag:'wx',mode:0o600});
  }
  stageReached('peer-video-and-playback');
  await openDetails();
  const get=row.locator('[data-action="get"]');
  await wait(viewer, id => {
    const row=[...document.querySelectorAll('li[data-entry-type="clip"]')].find(el=>el.dataset.clipId===id);
    return row?.querySelector('[data-action="get"]')?.getAttribute('aria-disabled')==='false';
  },card.clipId);
  await get.click();
  if(readyMode){await timeout(new Promise(resolve=>setTimeout(resolve,8000)),9000);report.afterGet=await viewer.evaluate(id=>{const row=[...document.querySelectorAll('li[data-entry-type="clip"]')].find(r=>r.dataset.clipId===id),get=row?.querySelector('[data-action="get"]'),play=row?.querySelector('[data-action="play"]');return {format:row?.dataset.postFormat,getText:get?.textContent,getDisabled:get?.getAttribute('aria-disabled'),playHidden:play?.hidden,transfer:document.querySelector('#watch-transfer')?.textContent,status:document.querySelector('#stream-status')?.textContent}},card.clipId);}
  await requirePost(viewer,card.clipId,'video',caption,60000);
  await assertNoPlaySinceNavigation(viewer);
  report.checks.noPlaybackBeforeExplicitPlay=true;
  await viewer.bringToFront();
  const playing=await playPost(viewer,card.clipId,'video');
  const blob=await viewer.evaluate(() => window.__observedPreviewBlobs.inspect(document.querySelector('#clip-player').currentSrc));
  assert.equal(blob.sha256,sha(playable),'Played media bytes differ from frozen source parts.');
  assert.equal(blob.bytes,playable.length);
  report.playback={bytes:blob.bytes,sha256:blob.sha256,playedAfterTrustedClick:playing.nativeCall.outcome==='resolved',
    frames:playing.active.frames,timeSeconds:playing.active.time,aacDecoder:decodedAudioEvidence(playing.before,playing.after,'clip-player')};
  assert(report.playback.playedAfterTrustedClick && report.playback.aacDecoder.qualified,'Native playing video and decoded audio evidence are required.');
  if(!readyMode){stageReached('play-whole-recorded-post');
  report.playback.wholeClip=await timeout(viewer.evaluate(() => new Promise((resolve,reject) => {
    const video=document.querySelector('#clip-player');let maxPosition=video.currentTime,done=false;
    const stop=()=>{clearInterval(sample);clearTimeout(deadline);video.removeEventListener('ended',ended)};
    const ended=()=>{if(done)return;done=true;maxPosition=Math.max(maxPosition,video.currentTime);stop();resolve({ended:true,maxPosition,frames:video.getVideoPlaybackQuality().totalVideoFrames})};
    const sample=setInterval(()=>{maxPosition=Math.max(maxPosition,video.currentTime)},500);
    const deadline=setTimeout(()=>{if(done)return;done=true;stop();reject(Error('Recorded post did not reach its end.'))},100000);
    video.addEventListener('ended',ended,{once:true});if(video.ended)ended();
  })),105000);
  assert(report.playback.wholeClip.ended && report.playback.wholeClip.maxPosition>=durationMs/1000-2,'The whole recorded post must play through.');
  }
  if(readyMode){
    stageReached('viewer-dashboard');
    const playingShot=await viewer.screenshot({fullPage:true,mask:[viewer.locator('#invite-input,#invite-output,textarea,a[href*="#room="]')],maskColor:'#222'});await writeFile(reportPath+'.playing.png',playingShot,{flag:'wx',mode:0o600});report.screenshot={bytes:playingShot.length,sha256:sha(playingShot)};
    await viewer.bringToFront();await viewer.evaluate(()=>{let node=document.querySelector('#transfer-dashboard')?.parentElement;for(;node;node=node.parentElement)if(node instanceof HTMLDetailsElement)node.open=true});await viewer.locator('#transfer-dashboard > summary').click();
    await wait(viewer,()=>/[1-9]\d* showed moving picture/.test(document.querySelector('#transfer-dashboard-values')?.innerText||''),null,15000);
    report.viewerDashboard=await viewer.locator('#transfer-dashboard-values').innerText();
    stageReached('host-dashboard');
    await host.bringToFront();await host.evaluate(()=>{let node=document.querySelector('#transfer-dashboard')?.parentElement;for(;node;node=node.parentElement)if(node instanceof HTMLDetailsElement)node.open=true});await host.locator('#transfer-dashboard > summary').click();
    await wait(host,()=>/[1-9]\d* showed moving picture/.test(document.querySelector('#transfer-dashboard-values')?.innerText||''),null,15000);
    report.hostDashboard=await host.locator('#transfer-dashboard-values').innerText();
  }
  report.checks.recordedVideoPlayedFromPeer=true;
  const counters=await Promise.all([host,viewer].map(page=>page.evaluate(()=>window.__recordedWire.captures)));
  assert(counters.every(c=>!c.display&&!c.microphone), 'A capture request was attempted.');
  report.checks.noCaptureOrMediaHttp=true;
} catch (error) {
  // Browser errors can contain URLs, room credentials or words. Keep only a
  // fixed stage and error name. Assertions identify the checkpoint in source.
  report.failure={stage,error:error?.name||'Error',...(stage==='freeze-inputs'?{missing:error?.path?.split('/').slice(-2).join('/'),detail:String(error?.message||'').replace(/\/Users\/[^ ]+/g,'[local path]').slice(0,240)}:{})};
  if(readyMode&&stage.endsWith('dashboard')){const page=stage==='viewer-dashboard'?viewer:host;report.dashboardFailure=await timeout(page.evaluate(()=>({panelOpen:document.querySelector('#transfer-dashboard')?.open,text:document.querySelector('#transfer-dashboard-values')?.innerText,player:window.sameEndPilotTest?.sharedLinkState?.().viewer})),2000).catch(()=>null)}
  if (stage==='recognize-recorded-audio' && host && !host.isClosed()) report.speech=await timeout(host.evaluate(()=>window.__realFootball.speechState()),2000).catch(()=>null);
} finally {
  clearTimeout(timer);
  if (owner) {
    const audit=await timeout(owner.close(),110000).catch(()=>null);
    report.cleanup.browser=!!audit?.passed;
  }
  if (control) report.cleanup.server=await timeout(control.close(),10000).then(()=>true,()=>false);
  if (before) report.cleanup.inputsUnchanged=await fingerprint().then(after=>JSON.stringify(after)===JSON.stringify(before),()=>false);
  report.passed=Object.keys(report.checks).length===(readyMode?7:7) && !report.failure && !report.signedFailure && !report.deadlineReached && report.cleanup.browser && report.cleanup.server && report.cleanup.inputsUnchanged &&
    !report.network.blocked && !report.network.deniedSocket && !report.network.overflow;
  try { await destination.writeFile(JSON.stringify(report,null,2)+'\n');await destination.sync(); } finally { await destination.close(); }
  process.stdout.write(JSON.stringify({passed:report.passed,checks:report.checks,cleanup:report.cleanup,failure:report.failure,signedFailure:report.signedFailure})+'\n');
  if (!report.passed) process.exitCode=1;
}

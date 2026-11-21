// Run from apps/family-pilot after npm run build. Set PILOT_BROWSER (absolute pinned
// Chromium), PILOT_VERSION, PILOT_REPORT (fresh absolute path inside a 0700 directory),
// and PILOT_APP_SHA256 (expected build hash). Pass --unchanged for the no-change control.
// Public runs additionally require --public, PILOT_DEPLOYMENT_FILE, and PILOT_PAGES_DIR
// (absolute paths to the operator-confirmed deployment outputs and prepared Pages assets).
// For a local recorded excerpt, pass --recorded-excerpt and set PILOT_EXCERPT,
// PILOT_EXCERPT_SHA256, PILOT_SCORE_BEFORE, and PILOT_SCORE_AFTER. The two scores
// use the screen-reader format, e.g. HAL 0–0 MAR. This mode cannot run publicly.
// PILOT_EXCERPT_START_SECONDS optionally seeks within the pinned file before capture.
// --trace-score-clip uses local Chromium logpoints on the pinned build for diagnosis.
// --speech-overlap privately feeds a controlled score bracket and recognised speech
// at the app's cue boundaries. Its host-only adapter holds readiness for both jobs.
// Run the regular change case separately to exercise OCR on the original app.
import assert from 'node:assert/strict';
import {createHash, randomBytes} from 'node:crypto';
import {open, readFile, stat, writeFile} from 'node:fs/promises';
import {dirname, isAbsolute, resolve} from 'node:path';
import {build} from 'esbuild';
import {OCR_RUNTIME} from '../ocr-assets.mjs';
import {createControlServer} from '../server.mjs';
import {installClipResumeWireObserver} from './clip-resume-wire-observer.mjs';
import {launchResourceBrowser} from './owned-resource-browser.mjs';
import {allowedPublicRequest, cleanAppHash, publicAppAssets} from './public-app-assets.mjs';
import {postProgramme} from './programme-chat-browser-controls.mjs';
import {buildScoreOverlapHost} from './score-highlight-overlap-adapter.mjs';

const args = process.argv.slice(2);
assert(new Set(args).size === args.length && args.every(arg => ['--public', '--unchanged', '--recorded-excerpt', '--trace-score-clip', '--speech-overlap'].includes(arg)));
const published = args.includes('--public'), unchanged = args.includes('--unchanged'), recorded = args.includes('--recorded-excerpt');
assert(!recorded || (!published && !unchanged), 'Recorded excerpts are confined to the local change check');
const traceScore = args.includes('--trace-score-clip');
assert(!traceScore || (!published && !unchanged), 'Score logpoints require a local score-change run');
const speechOverlap = args.includes('--speech-overlap');
assert(!speechOverlap || args.length === 1, 'The overlap adapter is confined to the local synthetic scenario');
const {PILOT_BROWSER: executablePath, PILOT_VERSION: version, PILOT_REPORT: reportPath,
  PILOT_APP_SHA256: expectedDigest, PILOT_DEPLOYMENT_FILE: deploymentFile, PILOT_PAGES_DIR: pagesDir,
  PILOT_EXCERPT: excerpt, PILOT_EXCERPT_SHA256: excerptDigest,
  PILOT_SCORE_BEFORE: excerptBefore, PILOT_SCORE_AFTER: excerptAfter, PILOT_EXCERPT_START_SECONDS} = process.env;
const excerptOffset = Number(PILOT_EXCERPT_START_SECONDS ?? 0);
assert([executablePath, reportPath, ...(published ? [deploymentFile, pagesDir] : [])].every(path => path && isAbsolute(path)));
assert(version && /^[a-f0-9]{64}$/.test(expectedDigest), 'Pin Chromium version and the application SHA-256');
if (recorded) {
  assert(excerpt && isAbsolute(excerpt) && /^[a-f0-9]{64}$/.test(excerptDigest));
  assert(Number.isFinite(excerptOffset) && excerptOffset >= 0 && excerptOffset <= 15);
  const score = /^[A-Z]{2,12} \d{1,2}–\d{1,2} [A-Z]{2,12}$/u;
  assert(score.test(excerptBefore ?? '') && score.test(excerptAfter ?? '') && excerptBefore !== excerptAfter);
}
process.umask(0o077);
const directory = await stat(dirname(reportPath));
assert(directory.isDirectory() && directory.uid === process.getuid() && !(directory.mode & 0o077), 'Use an owned private report directory');
const receipt = await open(reportPath, 'wx', 0o600);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const compact = error => String(error?.message ?? error).split(/\r?\n/, 1)[0]
  .replace(/(?:https?|wss?):\/\/\S+/gi, '[URL]').replace(/[A-Za-z0-9_-]{28,}/g, '[id]').slice(0, 300);
const changeAtMs = 36_000;
const expectedBefore = recorded ? excerptBefore : 'HAL 0–0 MAR';
const expectedAfter = recorded ? excerptAfter : unchanged ? expectedBefore : 'HAL 1–0 MAR';
const [home, beforeTotals, away] = expectedBefore.split(' ');
const [afterHome, afterTotals, afterAway] = expectedAfter.split(' ');
assert(home === afterHome && away === afterAway);
const expectedWireCaption = `Score: ${home} ${away} ${beforeTotals.replace('–', '-')}>${afterTotals.replace('–', '-')}`;
// Read the expected result from the fixture's scores independently of application code.
const expectedViewerCaption = `The scoreboard showed ${expectedAfter}.`;
const scope = published ? 'released Pages and coordinator' : 'loopback app and real local coordinator with testMode disabled';
const report = {scope, scenario: speechOverlap ? 'controlled-speech-overlap' : recorded ? 'local-recorded-excerpt' : unchanged ? 'unchanged' : 'changed', startedAt: new Date().toISOString(), appSha256: expectedDigest,
  fixture: {before: expectedBefore, after: expectedAfter, changeAtMs: recorded || unchanged ? null : changeAtMs,
    ...(recorded ? {source: 'Local file-backed video captured with its audio; browser file data stays local', excerptSha256: excerptDigest} :
      {source: 'Native canvas capture stream supplied in place of the screen picker', audioTracks: 0}),
    ...(speechOverlap ? {cueInputs: 'Four timed synthetic board frames and controlled recognised speech at the host controller boundary'} : {})},
  checks: {}, assets: [], controlResponses: [], errors: [], blocked: [], passed: false};
let owner, control, host, viewer, watchdog, stage = 'setup', spec, overlapHostBundle;
const localPeerFlags = ['--allow-loopback-in-peer-connection', '--disable-features=WebRtcHideLocalIpsWithMdns'];
function mark(name) {
  report.stage = stage = name;
  console.log(JSON.stringify({scenario: report.scenario, stage, at: new Date().toISOString()}));
}

async function setupRelease() {
  const deployment = await readFile(deploymentFile), outputs = JSON.parse(deployment);
  const output = key => Array.isArray(outputs) ? outputs.find(value => value.OutputKey === key)?.OutputValue : outputs[key];
  const assets = await publicAppAssets({base: output('FrontendUrl'), pagesDir});
  assert(assets.staticMode && assets.frontendOrigin === 'https://www.sameend.com');
  const signal = new URL(output('SignalUrl'));
  assert(signal.protocol === 'wss:' && !signal.username && !signal.password && !signal.search && !signal.hash);
  const manifest = await readFile(resolve(pagesDir, 'manifest.json'));
  report.release = {deploymentSha256: sha(deployment), manifestSha256: sha(manifest)};
  return {...assets, signalUrl: signal.href, pins: new Map(JSON.parse(manifest).assets.map(asset => [asset.path, asset]))};
}

async function setupLocal() {
  const key = randomBytes(24).toString('hex');
  control = createControlServer({testMode: false, createSecret: key, stateFile: '', iceServers: [], maxRooms: 1,
    programmeLookup: async () => ({status: 'empty', results: []})});
  await new Promise((resolveListen, reject) => control.server.once('error', reject).listen(0, '127.0.0.1', resolveListen));
  const base = `http://127.0.0.1:${control.server.address().port}/`;
  return {...await publicAppAssets({base}), hostUrl: `${base}#host=${key}`, signalUrl: new URL('/signal', base).href.replace(/^http:/, 'ws:')};
}

async function expectedAsset(path) {
  const file = path === '/' ? spec.index : spec.pins?.get(path) ?? await readFile(resolve('dist', '.' + path));
  return Buffer.isBuffer(file) ? {bytes: file.length, sha256: sha(file)} : file;
}

async function verifyAsset(path, bytes, phase) {
  const expected = await expectedAsset(path);
  const digest = sha(bytes);
  assert(expected && bytes.length === expected.bytes && digest === expected.sha256, 'Static asset changed');
  if (!report.assets.some(asset => asset.path === path && asset.phase === phase)) {
    report.assets.push({path, bytes: bytes.length, sha256: digest, phase});
  }
}

// The ordinary scenarios supply the picker result only. The overlap scenario
// additionally records the controlled canvas frames for the private adapter.
function instrument({source, signalUrl, unchanged, changeAtMs, recorded, speechOverlap}) {
  const probe = window.__scoreHighlight = {connections: [], rooms: [], cards: [], captureRequests: 0,
    draws: 0, grabs: [], readings: [], microphoneRequests: 0, playAttempts: 0, playEvents: 0, binaryBytes: 0, actions: [],
    standaloneScoreMessages: 0};
  const seenCards = new Set();
  function watch(channel) {
    channel.addEventListener('message', event => {
      if (typeof event.data !== 'string') {
        probe.binaryBytes += event.data.byteLength ?? event.data.size ?? 0;
        return;
      }
      try {
        const message = JSON.parse(event.data);
        if (message.type === 'match-update' && message.kind === 'screen-score') probe.standaloneScoreMessages++;
        if (message.type === 'clip-card' && !seenCards.has(message.clipId) && probe.cards.length < 64) {
          seenCards.add(message.clipId);
          probe.cards.push(message);
        }
      } catch { /* Only decoded JSON control messages are relevant. */ }
    });
  }
  window.RTCPeerConnection = new Proxy(window.RTCPeerConnection, {construct(target, args, newTarget) {
    const peer = Reflect.construct(target, args, newTarget);
    peer.addEventListener('connectionstatechange', () => probe.connections.push(peer.connectionState));
    peer.addEventListener('datachannel', event => watch(event.channel));
    const create = peer.createDataChannel;
    peer.createDataChannel = function (...params) {
      const channel = Reflect.apply(create, this, params);
      watch(channel);
      return channel;
    };
    return peer;
  }});
  window.WebSocket = new Proxy(window.WebSocket, {construct(target, args, newTarget) {
    if (new URL(args[0], location.href).href !== signalUrl) {
      probe.unexpectedSocket = true;
      throw Error('Unexpected signaling socket');
    }
    const socket = Reflect.construct(target, args, newTarget);
    socket.addEventListener('message', event => {
      try {
        const room = JSON.parse(event.data);
        if (room.type === 'welcome' && probe.rooms.length < 8) {
          const {roomId, sourceKey, role, expiresAtMs} = room;
          probe.rooms.push({roomId, sourceKey, role, expiresAtMs});
        }
      } catch { /* Only the coordinator's welcome is needed. */ }
    });
    return socket;
  }});
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...args) {
    if (this.id === 'clip-player') probe.playAttempts++;
    return Reflect.apply(play, this, args);
  };
  document.addEventListener('playing', event => {
    if (event.target.id === 'clip-player') probe.playEvents++;
  }, true);
  document.addEventListener('click', event => {
    const button = event.target.closest?.('button');
    if (button && probe.actions.length < 50) {
      probe.actions.push({id: button.id, action: button.dataset.action, trusted: event.isTrusted,
        clipId: button.closest('[data-clip-id]')?.dataset.clipId});
    }
  }, true);
  document.addEventListener('DOMContentLoaded', () => {
    const text = document.querySelector('#screen-reading-text');
    new MutationObserver(() => {
      const value = text.textContent;
      if (value && value !== probe.readings.at(-1)?.text && probe.readings.length < 24) {
        probe.readings.push({text: value, atMs: Math.round(performance.now() - probe.startedMono)});
      }
    }).observe(text, {childList: true, subtree: true, characterData: true});
  }, {once: true});
  if (window.ImageCapture) {
    const grab = ImageCapture.prototype.grabFrame;
    ImageCapture.prototype.grabFrame = function (...args) {
      const sample = {atMs: Math.round(performance.now() - probe.startedMono), track: this.track.id};
      if (recorded) sample.sourceSeconds = probe.fileSource?.currentTime;
      if (probe.grabs.length < 32) probe.grabs.push(sample);
      const operation = Reflect.apply(grab, this, args);
      if (recorded) void operation.then(() => {
        sample.returnedAtMs = Math.round(performance.now() - probe.startedMono);
        sample.sourceReturnedSeconds = probe.fileSource?.currentTime;
      }, () => {});
      return operation;
    };
  }
  navigator.mediaDevices.getUserMedia = async () => {
    probe.microphoneRequests++;
    throw Error('Microphone is disabled in the fixture');
  };
  navigator.mediaDevices.getDisplayMedia = async () => {
    probe.captureRequests++;
    if (!source || probe.captureRequests !== 1) throw Error('Unexpected screen picker call');
    if (recorded) {
      const video = probe.fileSource;
      if (!video || video.readyState < 2) throw Error('Recorded fixture is not ready');
      probe.startedMono = performance.now();
      probe.stream = video.captureStream();
      await video.play();
      const countFrame = () => {
        probe.draws++;
        if (!video.ended) video.requestVideoFrameCallback(countFrame);
      };
      video.requestVideoFrameCallback(countFrame);
      return probe.stream;
    }
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const context = canvas.getContext('2d');
    probe.startedMono = performance.now();
    probe.startedAt = Date.now();
    const sampleOffsetsMs = [-6500, -3000, 400, 3400];
    if (speechOverlap) probe.fixtureFrames = [];
    function draw() {
      const monoMs = performance.now();
      const elapsed = monoMs - probe.startedMono;
      const changed = !unchanged && elapsed >= changeAtMs;
      if (changed && probe.actualChangeAtMs === undefined) {
        probe.actualChangeAtMs = Math.round(elapsed);
        probe.actualChangeMonoMs = monoMs;
      }
      const clock = 34 * 60 + Math.floor(elapsed / 1000);
      const timeText = `${Math.floor(clock / 60)}:${String(clock % 60).padStart(2, '0')}`;
      for (let index = 0; index < 12; index++) {
        context.fillStyle = index % 2 ? '#2a7335' : '#348a41';
        context.fillRect(index * 110, 0, 110, 720);
      }
      context.fillStyle = '#101820';
      context.fillRect(40, 36, 470, 48);
      context.fillStyle = '#ffffff';
      context.font = 'bold 30px Arial, Helvetica, sans-serif';
      context.textBaseline = 'top';
      context.fillText(`HAL ${changed ? 1 : 0} - 0 MAR`, 54, 45);
      context.fillText(timeText, 380, 45);
      // This patch changes in the same draw as the scoreboard and sits outside OCR strips.
      context.fillStyle = changed ? '#2377f5' : '#ef3a50';
      context.fillRect(1088, 316, 128, 88);
      context.fillStyle = '#ffdb41';
      context.fillRect(50 + (elapsed / 7) % 900, 270, 54, 54);
      if (speechOverlap && elapsed >= changeAtMs + sampleOffsetsMs[probe.fixtureFrames.length]) {
        const expectedChanged = probe.fixtureFrames.length >= 2;
        if (changed !== expectedChanged) throw Error('Canvas timing missed a controlled board observation');
        probe.fixtureFrames.push({monoMs, changed});
      }
      probe.draws++;
    }
    draw();
    probe.drawTimer = setInterval(draw, 1000 / 15);
    probe.stream = canvas.captureStream(15);
    return probe.stream;
  };
}

async function routeRequest(route, source) {
  const request = route.request(), url = new URL(request.url());
  const {pathname: path} = url, method = request.method();
  const block = type => {
    report.blocked.push({type, method, path: compact(path)});
    return route.abort();
  };
  if (url.origin === spec.aiOrigin || path === '/api/commentary') return block('provider');
  if (path.startsWith('/asr/')) return block('transcription');
  if (!allowedPublicRequest(spec, url.href, method, request.headers())) return block('out-of-scope');
  if (method === 'POST' && path === '/api/directory') {
    let body;
    try { body = JSON.parse(request.postData()); } catch { return block('directory'); }
    const hostRead = source && ['review', 'direct-status'].includes(body?.action) &&
      Object.keys(body).sort().join(',') === 'action,hostToken,roomId';
    if (!hostRead && !['direct-create', 'direct-resolve'].includes(body?.action)) return block('directory');
  }
  if (speechOverlap && source && url.origin === spec.frontendOrigin && path === spec.appPath) {
    return route.fulfill({contentType: 'text/javascript; charset=utf-8', body: overlapHostBundle});
  }
  if (!published) return route.continue();
  try {
    const response = await route.fetch({maxRedirects: 0, timeout: 15_000});
    assert(response.status() < 300 || response.status() >= 400, 'Redirect blocked');
    if (url.origin === spec.frontendOrigin && method === 'GET' && spec.assetPaths.includes(path)) {
      assert(response.ok(), 'Static request failed');
      await verifyAsset(path, await response.body(), source ? 'host' : 'viewer');
    }
    await route.fulfill({response});
  } catch (error) {
    report.errors.push({stage: 'request', path: compact(path), error: compact(error)});
    await route.abort().catch(() => {});
  }
}

// Chromium conditional logpoints observe app decisions without pausing execution
// or replacing functions. Install them only for an explicitly local diagnostic.
async function installScoreLogpoints(context, page) {
  const debuggerSession = await context.newCDPSession(page);
  const lines = spec.app.toString('utf8').split('\n');
  const unique = (pattern, start = 0, end = lines.length) => {
    const matches = [];
    for (let index = start; index < end; index++) if (pattern.test(lines[index])) matches.push(index);
    assert.equal(matches.length, 1, `Cannot locate score-clip logpoint ${pattern} in the pinned build`);
    return matches[0];
  };
  const offer = unique(/function observeScoreChange\(lastOldMonoMs,/);
  const endOffer = unique(/^    }$/, offer + 1, lines.findIndex((line, index) => index > offer && line.includes('return { start, stop, wake, observeExcitement,')));
  const event = unique(/function selectScoreHighlight\(lastOld, firstChanged, confirmed, score, observation\)/);
  const plan = unique(/const result = planContextWindow\(safe, score \? cue\.selection/);
  const exportJob = unique(/const scoreChange = job\.cue\?\.hint === "scoreboard"/);
  const reading = unique(/const \{ reading: parsed, round, edge, roundEdge: sampleRoundEdge, layout, hint \} = decision;/);
  const points = [
    [reading + 1, 'ocr-reading', '{sampleMs:grabbed-window.__scoreHighlight.startedMono,score:parsed?.score,clock:parsed?.clock,edge,layout,scoreLayout:decision.scoreCueLayout}'],
    [event + 1, 'ocr-transition', '{lastOld,firstChanged,confirmed,score}'],
    [offer + 2, 'offer-entered', '{lastOldMonoMs,firstChangedMonoMs,confirmedMonoMs,now:received.mono,source:r?.source?.mono,clock:r?.clock,ring:r?.ring?.length,transitioning:!!r?.transitioning,fallback:!!r?.fallback}'],
    [unique(/const origin = Math\.max\(r\.source\.mono, r\.clock\.originLatestMonoMs\)/, offer, endOffer), 'capture-eligible', '{}'],
    [unique(/const safe = safeRing\(r\)/, offer, endOffer) + 1, 'retained-window-considered', '{selection,evidence,objects:safe.length,first:safe[1]?.mediaStartMs,last:safe.at(-1)?.mediaStartMs}'],
    [unique(/r\.cues = cues;|r\.cues\.push\(\{ interval, hint: "scoreboard"/, offer, endOffer), 'queued-for-selection', '{selection,evidence}'],
    [plan + 1, 'selection-result', '{selection:cue.selection,state:result.state,reason:result.reason,coverage:result.coverage,requestedStartMs:result.requestedStartMs,requestedEndMs:result.requestedEndMs}', 'score'],
    [exportJob + 1, 'export-remuxed', '{selection:job.cue.selection,start:result.sourceStartMs,end:result.sourceEndMs,coverage}', 'scoreChange'],
  ];
  const installed = {debuggerLogpoints: points.length, resolved: 0};
  report.traceScoreClip = installed;
  const resolved = new Set();
  debuggerSession.on('Debugger.breakpointResolved', event => {
    resolved.add(event.breakpointId);
    installed.resolved = resolved.size;
  });
  await debuggerSession.send('Debugger.enable');
  for (const [lineNumber, phase, data, when = 'true'] of points) {
    const condition = `(() => {try {if (${when}) {const p=window.__scoreHighlight; const t=p.cueTrace??=[]; if(t.length<48)t.push({phase:${JSON.stringify(phase)},atMs:Math.round(performance.now()-p.startedMono),...${data}});}}catch{} return false;})()`;
    await debuggerSession.send('Debugger.setBreakpointByUrl', {url: new URL(spec.appPath, spec.base).href, lineNumber, condition});
  }
}

async function newPage(source) {
  const context = await owner.browser.newContext({viewport: source ? {width: 1280, height: 900} : {width: 390, height: 844}, serviceWorkers: 'block'});
  const scriptOptions = JSON.stringify({source, signalUrl: spec.signalUrl, unchanged, changeAtMs, recorded, speechOverlap});
  await context.addInitScript({content: `window.__scoreWire = (${installClipResumeWireObserver.toString()})();\n(${instrument.toString()})(${scriptOptions});`});
  await context.route('**/*', route => routeRequest(route, source));
  const page = await context.newPage();
  if (source && traceScore) await installScoreLogpoints(context, page);
  page.setDefaultTimeout(12_000);
  const label = source ? 'host' : 'viewer';
  page.on('pageerror', error => report.errors.push({stage: label, error: compact(error)}));
  page.on('response', response => {
    const url = new URL(response.url());
    if (url.origin === spec.controlOrigin && url.pathname.startsWith('/api/') && report.controlResponses.length < 60) {
      report.controlResponses.push({page: label, path: url.pathname, method: response.request().method(), status: response.status()});
    }
    if (!published && url.origin === spec.frontendOrigin && spec.assetPaths.includes(url.pathname)) {
      void response.body().then(bytes => {
        if (speechOverlap && source && url.pathname === spec.appPath) {
          assert(bytes.equals(overlapHostBundle), 'Host received different private adapter bytes');
          report.assets.push({path: url.pathname, bytes: bytes.length, sha256: sha(bytes), phase: 'host-adapter'});
          return;
        }
        return verifyAsset(url.pathname, bytes, label);
      })
        .catch(error => report.errors.push({stage: label, path: url.pathname, error: compact(error)}));
    }
  });
  await page.goto((source && spec.hostUrl) || spec.base);
  await page.waitForFunction(id => document.getElementById(id)?.disabled === false, source ? 'start-chat' : 'join');
  assert.equal(await page.evaluate(() => !!window.sameEndPilotTest), false, 'Production app test hooks are forbidden');
  assert.equal(await page.evaluate(() => !!window.__scoreOverlapHost), speechOverlap && source);
  return page;
}

async function expose(page, selector) {
  const control = page.locator(selector);
  await control.evaluate(element => {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      if (parent instanceof HTMLDetailsElement) parent.open = true;
    }
  });
  return control;
}

async function waitForReading(score, timeout) {
  const reading = await host.waitForFunction(({score, recorded}) => {
    const p = window.__scoreHighlight;
    const result = document.querySelector('#screen-reading-result');
    const text = document.querySelector('#screen-reading-text')?.textContent ?? '';
    const scoreWithClock = text.startsWith(`On screen: ${score} · clock `);
    return !result?.hidden && (scoreWithClock || (recorded && text === `On screen: ${score}.`)) &&
      {text, atMs: Math.round(performance.now() - p.startedMono), grabs: p.grabs.length, scoreWithClock};
  }, {score, recorded}, {timeout});
  return reading.jsonValue();
}

// Sample pixels only from decoded frames of the video mounted in the selected card.
async function loadRecordedExcerpt() {
  const file = await readFile(excerpt);
  assert(file.length > 1000 && file.length < 64 * 1024 ** 2, 'Expected one local excerpt below 64 MiB');
  assert.equal(sha(file), excerptDigest, 'Local excerpt hash mismatch');
  report.fixture.bytes = file.length;
  report.fixture.startSeconds = excerptOffset;
  await host.evaluate(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.id = 'score-operator-recording';
    input.hidden = true;
    document.body.append(input);
  });
  await host.locator('#score-operator-recording').setInputFiles(excerpt);
  const fixture = await host.evaluate(async offset => {
    const file = document.querySelector('#score-operator-recording').files[0];
    const digestBytes = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    const sha256 = Array.from(new Uint8Array(digestBytes), byte => byte.toString(16).padStart(2, '0')).join('');
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.hidden = true;
    document.body.append(video);
    await new Promise((resolve, reject) => {
      video.addEventListener('loadeddata', resolve, {once: true});
      video.addEventListener('error', () => reject(Error('Could not decode local excerpt')), {once: true});
      video.src = URL.createObjectURL(file);
    });
    if (offset) await new Promise((resolve, reject) => {
      video.addEventListener('seeked', resolve, {once: true});
      video.addEventListener('error', () => reject(Error('Could not seek within local excerpt')), {once: true});
      video.currentTime = offset;
    });
    window.__scoreHighlight.fileSource = video;
    return {sha256, duration: video.duration, dimensions: [video.videoWidth, video.videoHeight]};
  }, excerptOffset);
  assert.equal(fixture.sha256, excerptDigest);
  assert(fixture.duration >= 55 && fixture.duration <= 110 && fixture.dimensions.every(value => value > 0));
  Object.assign(report.fixture, fixture);
}

async function observePresentedFrames(id) {
  await viewer.evaluate(({id, recorded}) => {
    const probe = window.__scoreHighlight;
    const video = document.querySelector('#clip-player');
    if (recorded) {
      const snapshot = document.createElement('canvas');
      const pixels = snapshot.getContext('2d');
      probe.decoded = {frames: 0, samples: [], maxSeconds: 0, audioBytes: 0};
      probe.framePng = [];
      function observe(_now, metadata) {
        const current = probe.decoded;
        const card = video.closest('li[data-clip-id]');
        const rect = video.getBoundingClientRect();
        if (!video.paused && video.videoWidth && video.videoHeight && rect.width > 0 && rect.height > 0 && card?.dataset.clipId === id) {
          current.frames++;
          current.maxSeconds = Math.max(current.maxSeconds, metadata.mediaTime);
          current.audioBytes = Math.max(current.audioBytes, video.webkitAudioDecodedByteCount ?? 0);
          const last = current.samples.at(-1);
          if ((!last || metadata.mediaTime - last.seconds >= 2) && current.samples.length < 22) {
            snapshot.width = video.videoWidth;
            snapshot.height = video.videoHeight;
            pixels.drawImage(video, 0, 0);
            current.samples.push({seconds: metadata.mediaTime, presentedFrames: metadata.presentedFrames,
              dimensions: [video.videoWidth, video.videoHeight]});
            probe.framePng.push(snapshot.toDataURL('image/png').split(',')[1]);
          }
        }
        video.requestVideoFrameCallback(observe);
      }
      video.requestVideoFrameCallback(observe);
      return;
    }
    const sample = document.createElement('canvas');
    sample.width = 4;
    sample.height = 4;
    const context = sample.getContext('2d', {willReadFrequently: true});
    const source = document.createElement('canvas');
    source.width = 1280;
    source.height = 720;
    const reference = source.getContext('2d');
    const crop = document.createElement('canvas');
    crop.width = 21;
    crop.height = 40;
    const glyph = crop.getContext('2d', {willReadFrequently: true});
    const readGlyph = frame => {
      reference.font = 'bold 30px Arial, Helvetica, sans-serif';
      const x = Math.floor(54 + reference.measureText('HAL ').width) - 1;
      glyph.drawImage(frame, x * frame.width / 1280, 42 * frame.height / 720,
        crop.width * frame.width / 1280, crop.height * frame.height / 720, 0, 0, crop.width, crop.height);
      return glyph.getImageData(0, 0, crop.width, crop.height).data;
    };
    const lowered = document.createElement('canvas');
    const downsample = lowered.getContext('2d');
    let templates;
    probe.decoded = {before: null, after: null, frames: 0};
    probe.framePng = {};
    const displayedNumber = (video, [width, height]) => {
      if (!templates) {
        lowered.width = width;
        lowered.height = height;
        templates = [0, 1].map(score => {
          reference.fillStyle = '#101820';
          reference.fillRect(0, 0, 1280, 720);
          reference.fillStyle = '#ffffff';
          reference.textBaseline = 'top';
          reference.font = 'bold 30px Arial, Helvetica, sans-serif';
          reference.fillText(`HAL ${score} - 0 MAR`, 54, 45);
          downsample.drawImage(source, 0, 0, width, height);
          return readGlyph(lowered);
        });
      }
      downsample.drawImage(video, 0, 0, width, height);
      const pixels = readGlyph(lowered);
      const distance = templates.map(template => {
        let error = 0;
        for (let i = 0; i < pixels.length; i += 4) error += Math.abs(pixels[i] - template[i]);
        return Math.round(100 * error / (crop.width * crop.height)) / 100;
      });
      return {homeGoals: distance[0] < distance[1] ? 0 : 1, templateDistance: distance};
    };
    const observe = (_now, metadata) => {
      const dimensions = [video.videoWidth, video.videoHeight];
      const rect = video.getBoundingClientRect();
      const card = video.closest('li[data-clip-id]');
      if (!video.paused && dimensions.every(n => n > 0) && rect.width > 0 && rect.height > 0 && card?.dataset.clipId === id) {
        probe.decoded.frames++;
        context.drawImage(video, dimensions[0] * 1136 / 1280, dimensions[1] * 344 / 720, 4, 4, 0, 0, 4, 4);
        const [r, g, b] = context.getImageData(2, 2, 1, 1).data;
        const state = r > 160 && r > b + 60 && r > g + 60 ? 'before' : b > 160 && b > r + 70 && b > g + 70 ? 'after' : null;
        if (state && !probe.decoded[state]) {
          const number = displayedNumber(video, dimensions);
          probe.decoded[state] = {seconds: metadata.mediaTime, rgb: [r, g, b], dimensions,
            presentedFrames: metadata.presentedFrames, ...number};
          probe.framePng[state] = lowered.toDataURL('image/png').split(',')[1];
        }
      }
      if (!probe.decoded.before || !probe.decoded.after) video.requestVideoFrameCallback(observe);
    };
    video.requestVideoFrameCallback(observe);
  }, {id, recorded});
}

const rowSelector = id => `#room-timeline > li[data-entry-type="clip"][data-clip-id="${id}"]`;
const beforePlay = () => viewer.evaluate(() => {
  const p = window.__scoreHighlight, video = document.querySelector('#clip-player');
  return {attempts: p.playAttempts, playingEvents: p.playEvents, seconds: video.currentTime, paused: video.paused};
});

async function capturePhoneBeforePlay(row, play) {
  await row.evaluate(element => element.scrollIntoView({block: 'center', inline: 'nearest', behavior: 'instant'}));
  const view = await viewer.evaluate(() => {
    const {roomId, sourceKey} = window.__scoreHighlight.rooms.at(-1);
    const invite = document.querySelector('#invite-input')?.value ?? '';
    const credentials = [roomId, sourceKey, invite];
    if (invite) {
      const fragment = new URLSearchParams(new URL(invite).hash.slice(1));
      credentials.push(fragment.get('join'), fragment.get('share'));
    }
    const visibleText = document.body.innerText;
    return {width: innerWidth, height: innerHeight, privateTextVisible:
      credentials.some(value => value && visibleText.includes(value)) ||
      /#(?:host|room|join|share|source)=/iu.test(visibleText)};
  });
  assert.deepEqual(view, {width: 390, height: 844, privateTextVisible: false});
  for (const target of [row.getByText(expectedViewerCaption, {exact: true}), play]) {
    const bounds = await target.boundingBox();
    assert(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= view.width &&
      bounds.y + bounds.height <= view.height, 'The actual viewer caption and Play must fit in the phone viewport');
  }
  // Browser screenshots exclude the address bar. Mask form values as well,
  // because innerText does not contain the private invitation input's value.
  const image = await viewer.screenshot({
    fullPage: false,
    mask: [viewer.locator('input:not([type="checkbox"]):not([type="range"]), textarea')],
    maskColor: '#161616',
    timeout: 5_000,
  });
  await writeFile(reportPath + '.viewer-before-play.png', image, {flag: 'wx'});
  report.phoneBeforePlay = {viewport: [view.width, view.height], screenshotSha256: sha(image)};
}

try {
  mark('source-and-release-pins');
  assert.equal(sha(await readFile('dist/app.js')), expectedDigest, 'Unexpected built application hash');
  assert.equal(await cleanAppHash(), expectedDigest, 'Application differs from a clean source build');
  spec = await (published ? setupRelease() : setupLocal());
  if (speechOverlap) {
    overlapHostBundle = await buildScoreOverlapHost();
    report.overlapHostAppSha256 = sha(overlapHostBundle);
    assert.notEqual(report.overlapHostAppSha256, expectedDigest);
  }
  for (const path of ['/', spec.appPath, OCR_RUNTIME.engine]) {
    const response = await fetch(new URL(path, spec.base), {redirect: 'error', signal: AbortSignal.timeout(10_000)});
    assert(response.ok);
    await verifyAsset(path, Buffer.from(await response.arrayBuffer()), 'preflight');
  }
  const configUrl = new URL('/api/config', spec.controlOrigin);
  const response = await fetch(configUrl, {headers: {Origin: spec.frontendOrigin}, redirect: 'error', signal: AbortSignal.timeout(10_000)});
  assert(response.ok);
  const config = await response.json();
  assert(!config.testMode);
  assert.equal(config.signalUrl ?? new URL(config.signalPath, spec.base).href.replace(/^http:/, 'ws:'), spec.signalUrl);
  if (published) assert.equal(response.headers.get('access-control-allow-origin'), spec.frontendOrigin);
  report.checks.pinnedAppAndNonTestConfig = true;

  mark('owned-browser-and-room');
  owner = await launchResourceBrowser({executablePath, version, label: 'fictional-score-highlight-room', headless: false,
    autoplayPolicy: 'document-user-activation-required', args: published ? [] : localPeerFlags});
  if (!published) report.localPeerFlags = localPeerFlags;
  report.browserVersion = owner.browser.version();
  watchdog = setTimeout(() => {
    report.deadlineExceeded = true;
    void owner.close().catch(() => {});
  }, 125_000);
  host = await newPage(true);
  viewer = await newPage(false);
  mark('ordinary-create-and-join');
  await host.bringToFront();
  await host.click('#start-chat');
  await host.waitForFunction(() => !!document.querySelector('#invite-output')?.value, null, {timeout: 22_000});
  mark('viewer-joins');
  await viewer.bringToFront();
  await viewer.fill('#invite-input', await host.locator('#invite-output').inputValue());
  await viewer.click('#join');
  for (const page of [host, viewer]) {
    await page.waitForFunction(() => document.querySelector('#chat-status')?.textContent.startsWith('1 chat connection') &&
      window.__scoreHighlight.connections.includes('connected'), null, {timeout: 25_000});
  }
  assert.equal(await host.locator('#directory-listing input[name=listed]').isChecked(), false);
  report.checks.twoOrdinaryPeersInUnlistedRoom = true;

  mark('opt-in-and-stable-score');
  const screen = await expose(host, '#screen-reading-opt-in');
  await screen.uncheck();
  const programmeTitle = `${home} v ${away}`;
  await postProgramme(host, `We’re watching ${programmeTitle}`, programmeTitle);
  assert.match(await host.locator('#screen-reading-label').textContent(), /scoreboard/);
  for (const id of ['transcript-opt-in', 'commentary-opt-in', 'clip-caption-opt-in', 'clip-still-opt-in', 'clip-audio-opt-in']) {
    await (await expose(host, '#' + id)).uncheck();
  }
  await host.bringToFront();
  if (recorded) await loadRecordedExcerpt();
  await (await expose(host, '#moments-start')).click();
  await host.waitForFunction(() => window.__scoreHighlight.draws >= 10);
  const before = await host.evaluate(() => ({grabs: window.__scoreHighlight.grabs.length,
    hidden: document.querySelector('#screen-reading-result').hidden, checked: document.querySelector('#screen-reading-opt-in').checked}));
  assert.deepEqual(before, {grabs: 0, hidden: true, checked: false});
  assert(!report.assets.some(asset => asset.phase === 'host' && asset.path.startsWith('/ocr/')));
  report.checks.optInAndNoEarlyOcr = true;
  if (speechOverlap) {
    mark('covering-speech-and-score-admissions');
    await host.waitForFunction(() => window.__scoreHighlight.fixtureFrames.length === 4 &&
      window.__scoreOverlapHost.retainedThrough() >= 54_000, null, {timeout: 70_000});
    await screen.check();
    report.overlap = await host.evaluate(() => {
      const {fixtureFrames, actualChangeMonoMs} = window.__scoreHighlight;
      const offered = window.__scoreOverlapHost.offer(fixtureFrames, actualChangeMonoMs);
      return {...offered, samples: fixtureFrames.map(frame =>
        ({relativeMs: Math.round(frame.monoMs - actualChangeMonoMs), changed: frame.changed}))};
    });
    assert.equal(report.overlap.scoreOffered, true, 'The controlled score bracket must be accepted');
    assert.equal(report.overlap.pending, 2, 'Both prepared jobs must be present before releasing the publication gate');
    report.checks.bothJobsPendingBeforeArbitration = true;
  } else {
    await screen.check();
    report.firstReading = await waitForReading(expectedBefore, 33_000);
    assert((recorded || report.firstReading.atMs < changeAtMs) && report.firstReading.grabs >= 2);
    assert(report.assets.some(asset => asset.phase === 'host' && asset.path === OCR_RUNTIME.engine));
    report.checks.stableStartingScoreRead = true;
  }

  mark(unchanged ? 'no-change-control' : 'changed-score-and-signed-clip');
  if (unchanged) {
    await host.waitForFunction(() => performance.now() - window.__scoreHighlight.startedMono >= 82_000, null, {timeout: 86_000});
    report.laterReading = await waitForReading(expectedBefore, 12_000);
    assert(report.laterReading.grabs > report.firstReading.grabs && report.laterReading.text !== report.firstReading.text);
    assert.equal((await viewer.evaluate(() => window.__scoreHighlight.cards)).length, 0, 'An unchanged score produced a clip');
    assert.equal(await host.locator('#room-timeline > li[data-entry-type="clip"]').count(), 0);
    assert.equal(await viewer.locator('#room-timeline > li[data-entry-type="clip"]').count(), 0);
    assert.deepEqual(await beforePlay(), {attempts: 0, playingEvents: 0, seconds: 0, paused: true});
    report.checks.unchangedScoreProducedNoClip = true;
  } else {
    if (!speechOverlap) {
      report.laterReading = await waitForReading(expectedAfter, 60_000);
      assert((recorded || report.laterReading.atMs >= changeAtMs) && report.laterReading.grabs > report.firstReading.grabs);
    }
    mark('awaiting-automatic-signed-clip');
    if (traceScore) {
      const observed = await host.evaluate(() => window.__scoreHighlight.cueTrace ?? []);
      await writeFile(reportPath + '.confirmation-trace.json', JSON.stringify({logpoints: report.traceScoreClip, observed}, null, 2) + '\n', {flag: 'wx'});
    }
    await viewer.waitForFunction(caption => window.__scoreHighlight.cards.some(card =>
      card.caption === caption || card.caption === caption + ' · partial'), expectedWireCaption, {timeout: 43_000});
    const received = await viewer.evaluate(() => ({cards: window.__scoreHighlight.cards, room: window.__scoreHighlight.rooms.at(-1)}));
    if (!recorded) assert.equal(received.cards.length, 1, 'Expected one visual-score event clip within the capture window');
    const scoreCards = received.cards.filter(card => card.caption === expectedWireCaption || card.caption === expectedWireCaption + ' · partial');
    assert.equal(scoreCards.length, 1, 'Expected one automatic score-change clip');
    const [card] = scoreCards;
    const room = received.room;
    assert.equal(room?.role, 'viewer');
    assert.equal(card.expiresAtMs, room.expiresAtMs);
    const hostRoom = await host.evaluate(() => window.__scoreHighlight.rooms.at(-1));
    assert.equal(hostRoom?.role, 'host');
    assert.equal(hostRoom.roomId, room.roomId);
    assert.equal(hostRoom.sourceKey, room.sourceKey);
    const verifier = await build({entryPoints: ['src/clip-contract.ts'], bundle: true, platform: 'node', format: 'esm', write: false});
    const {validateClipCard} = await import('data:text/javascript;base64,' + Buffer.from(verifier.outputFiles[0].contents).toString('base64'));
    validateClipCard(card, room.roomId, room.sourceKey);
    assert.throws(() => validateClipCard({...card, caption: 'Changed test caption'}, room.roomId, room.sourceKey), /signature rejected/i);
    assert.doesNotMatch(card.caption, /\b(?:goal|scored)\b/i);
    assert.match(card.clipId, /^[A-Za-z0-9_-]+$/);
    const id = card.clipId;
    await host.locator(rowSelector(id)).waitFor();
    const row = viewer.locator(rowSelector(id));
    await row.waitFor();
    const visibleCaption = await row.innerText();
    assert(visibleCaption.includes(expectedViewerCaption), 'Viewer must see the latest observed score');
    const scoreProof = row.locator('details p').filter({hasText: 'Score reported with this clip'});
    assert((await scoreProof.textContent()).includes(`${expectedBefore} → ${expectedAfter}`), 'Details must retain both observed scores in order');
    assert.doesNotMatch(visibleCaption, /\b(?:goal|scored)\b/i);
    report.viewerCaption = expectedViewerCaption;
    report.checks.latestTotalVisibleAndBeforeAfterRetained = true;
    report.clip = {caption: card.caption, durationMs: card.durationMs, totalBytes: card.totalBytes,
      manifestSha256: card.manifest.sha256, objectCount: card.objectCount};
    report.checks.signedPeerCardMatchedViewerRow = true;
    if (speechOverlap) {
      const commits = await host.evaluate(() => window.__scoreOverlapHost.commits());
      assert.equal(commits.length, 1, 'Expected exactly one committed job');
      const [{id: committedId, ...winner}] = commits;
      assert.equal(committedId, id, 'The browser received a different job from the one the host committed');
      assert.equal(winner.hint, 'goal', 'Expected the spoken job to supply the publication');
      assert.equal(winner.signedEvent, false);
      assert(winner.sourceStartMs < report.overlap.changeInRecording.earliestMs &&
        winner.sourceEndMs > report.overlap.changeInRecording.latestMs, 'The winning export must span the actual change');
      report.overlap.winner = winner;
      report.checks.speechJobPublishedScoreEvidence = true;
    }

    mark('viewer-object-and-deliberate-play');
    await viewer.bringToFront();
    const get = row.locator('[data-action="get"]'), play = row.locator('[data-action="play"]');
    await viewer.waitForFunction(id => ['get', 'play'].some(action => {
      const button = document.querySelector(`li[data-clip-id="${id}"] [data-action="${action}"]`);
      return button && !button.hidden && button.getAttribute('aria-disabled') === 'false';
    }), id);
    if (await get.isVisible() && await get.getAttribute('aria-disabled') === 'false') await get.click();
    await viewer.waitForFunction(id => {
      const button = document.querySelector(`li[data-clip-id="${id}"] [data-action="play"]`);
      return button && !button.hidden && button.getAttribute('aria-disabled') === 'false';
    }, id, {timeout: 25_000});
    report.beforePlay = await beforePlay();
    assert.deepEqual(report.beforePlay, {attempts: 0, playingEvents: 0, seconds: 0, paused: true});
    if (speechOverlap) {
      await capturePhoneBeforePlay(row, play);
      assert.deepEqual(await beforePlay(), report.beforePlay);
      report.checks.phoneViewportShowsCaptionAndPlay = true;
    }
    await observePresentedFrames(id);
    await play.click();
    await viewer.waitForFunction(({recorded, duration}) => {
      const {decoded, playEvents} = window.__scoreHighlight;
      if (!decoded || !playEvents || decoded.frames <= 3) return false;
      return recorded ? decoded.samples.length >= 2 && decoded.maxSeconds >= duration - .5 : decoded.before && decoded.after;
    }, {recorded, duration: card.durationMs / 1000}, {timeout: 42_000});
    const playback = await viewer.evaluate(() => {
      const p = window.__scoreHighlight;
      return {decoded: p.decoded, framePng: p.framePng, bytes: p.binaryBytes, playEvents: p.playEvents, playAttempts: p.playAttempts,
        selected: p.actions.filter(action => action.action === 'play'), wire: window.__scoreWire.snapshot()};
    });
    assert.deepEqual(playback.selected, [{id: '', action: 'play', trusted: true, clipId: id}]);
    assert(playback.bytes > 0);
    if (recorded) {
      const audioTracks = await host.evaluate(() => window.__scoreHighlight.stream.getAudioTracks().length);
      assert(audioTracks > 0 && playback.decoded.audioBytes > 0, 'Expected decoded audio from the local excerpt');
      for (const [index, png] of playback.framePng.entries()) {
        await writeFile(`${reportPath}.frame-${String(index).padStart(2, '0')}.png`, Buffer.from(png, 'base64'), {flag: 'wx'});
      }
      report.checks.noAutoplayAndDecodedRecordedClip = true;
    } else {
      assert(playback.decoded.before.seconds < playback.decoded.after.seconds);
      for (const [state, goals] of [['before', 0], ['after', 1]]) {
        const frame = playback.decoded[state];
        await writeFile(`${reportPath}.${state}.png`, Buffer.from(playback.framePng[state], 'base64'), {flag: 'wx'});
        assert.equal(frame.homeGoals, goals, 'Decoded home-score glyph does not match the marker state');
        assert(frame.templateDistance[1 - goals] - frame.templateDistance[goals] > 2, 'Decoded home-score glyph is ambiguous');
      }
      report.checks.noAutoplayAndDecodedAcrossScoreChange = true;
    }
    const hostWire = await host.evaluate(() => window.__scoreWire.snapshot());
    assert.deepEqual([...playback.wire.errors, ...hostWire.errors], []);
    const requestedManifest = playback.wire.events.find(event => event.type === 'request' && event.hash === card.manifest.infoHash);
    const servedManifest = hostWire.events.find(event => event.type === 'piece' && event.hash === card.manifest.infoHash);
    assert(requestedManifest && servedManifest && requestedManifest.length === servedManifest.length);
    report.playback = {decoded: playback.decoded, bytes: playback.bytes, playEvents: playback.playEvents,
      playAttempts: playback.playAttempts, manifestRequestedBytes: requestedManifest.length, manifestServedBytes: servedManifest.length};
    report.checks.selectedManifestFetchedFromSharer = true;
    if (!recorded) await viewer.locator('#clip-player').screenshot({path: reportPath + '.video.png', timeout: 5_000});
    if (!recorded && !speechOverlap) {
      mark('confirm-no-standalone-score-after-video');
      // Wait past the fallback deadline measured from the confirmed newer board.
      await host.waitForFunction(until => performance.now() - window.__scoreHighlight.startedMono >= until,
        report.laterReading.atMs + 31_000, {timeout: 35_000});
      assert.equal(await viewer.evaluate(() => window.__scoreHighlight.standaloneScoreMessages), 0);
      assert.equal(await viewer.locator('#room-timeline > li[data-match-kind="screen-score"]').count(), 0);
      assert.equal((await viewer.evaluate(() => window.__scoreHighlight.cards)).length, 1);
      report.checks.noStandaloneScoreAfterVideo = true;
    }
    if (speechOverlap) {
      assert.equal((await host.evaluate(() => window.__scoreOverlapHost.commits())).length, 1);
      assert.equal((await viewer.evaluate(() => window.__scoreHighlight.cards)).length, 1);
      for (const page of [host, viewer]) {
        assert.equal(await page.locator('#room-timeline > li[data-entry-type="clip"]').count(), 1);
      }
      report.checks.oneSignedClipAfterPlayback = true;
    }
  }

  mark('input-and-capture-integrity');
  const hostCapture = await host.evaluate(() => {
    const p = window.__scoreHighlight;
    return {captureRequests: p.captureRequests, microphoneRequests: p.microphoneRequests, draws: p.draws,
      grabTimesMs: p.grabs.map(grab => grab.atMs),
      ...(p.fileSource ? {recordedGrabWindows: p.grabs.map(({track, ...grab}) => grab)} : {}), cueTrace: p.cueTrace, oneGrabTrack: new Set(p.grabs.map(grab => grab.track)).size === 1,
      audioTracks: p.stream.getAudioTracks().length, videoTracks: p.stream.getVideoTracks().length,
      changeAtMs: p.actualChangeAtMs, elapsedMs: Math.round(performance.now() - p.startedMono),
      unexpectedSocket: !!p.unexpectedSocket, actions: p.actions.map(action => action.id)};
  });
  report.capture = hostCapture;
  assert((speechOverlap || hostCapture.oneGrabTrack) && hostCapture.draws > 300 && hostCapture.videoTracks === 1 && !hostCapture.unexpectedSocket);
  assert.equal(hostCapture.captureRequests, 1);
  assert.equal(hostCapture.microphoneRequests, 0);
  assert.equal(hostCapture.audioTracks, recorded ? 1 : 0);
  assert.deepEqual(hostCapture.actions.filter(id => id.startsWith('moments-') || id.startsWith('clip-') || id === 'chat-send' || id === 'screen-reading-use'), ['moments-start']);
  assert.deepEqual(await viewer.evaluate(() => {
    const p = window.__scoreHighlight;
    return [p.captureRequests, p.microphoneRequests, !!p.unexpectedSocket];
  }), [0, 0, false]);
  assert.equal(sha(await readFile('dist/app.js')), expectedDigest, 'Built application changed during the browser run');
  assert.equal(await cleanAppHash(), expectedDigest, 'Application source changed during the browser run');
  if (speechOverlap) {
    assert(report.assets.some(asset => asset.phase === 'host-adapter' && asset.sha256 === report.overlapHostAppSha256));
    assert(report.assets.some(asset => asset.phase === 'viewer' && asset.path === spec.appPath && asset.sha256 === expectedDigest));
    report.checks.adapterRestrictedToHost = true;
  }
  if (published) {
    assert.equal(sha(await readFile(deploymentFile)), report.release.deploymentSha256);
    assert.equal(sha(await readFile(resolve(pagesDir, 'manifest.json'))), report.release.manifestSha256);
  }
  assert.deepEqual(report.blocked, []);
  assert.deepEqual(report.errors, []);
  report.checks.oneSourceNoMicOrManualPublication = true;
  if (recorded) assert.equal(sha(await readFile(excerpt)), excerptDigest, 'Local excerpt changed during the run');
  report.checks.noProviderAsrOrUnapprovedNetworkRequests = true;
  report.passed = true;
} catch (error) {
  report.failure = {stage, error: compact(error)};
  for (const [name, page] of [['host', host], ['viewer', viewer]]) {
    if (!page || page.isClosed()) continue;
    const diagnostic = await page.evaluate(() => {
      const p = window.__scoreHighlight;
      const displayed = (...ids) => Object.fromEntries(ids.map(id => [id, document.getElementById(id)?.textContent?.slice(0, 170)]));
      return {displayed: displayed('chat-status', 'screen-reading-status', 'screen-reading-text', 'moments-status', 'watch-status', 'watch-transfer', 'message', 'tune-in-status-text'),
        rooms: p?.rooms.map(room => room.role), connectedStates: p?.connections,
        unexpectedSocket: !!p?.unexpectedSocket, actions: p?.actions.map(action => action.id),
        draws: p?.draws, grabTimesMs: p?.grabs.map(grab => grab.atMs), changeAtMs: p?.actualChangeAtMs,
        readings: p?.readings,
        ...(p?.fileSource ? {recordedGrabWindows: p.grabs.map(({track, ...grab}) => grab)} : {}), cueTrace: p?.cueTrace,
        activeVideoTracks: p?.stream?.getVideoTracks().filter(track => track.readyState === 'live').length,
        audioTracks: p?.stream?.getAudioTracks().length, excerptPlayhead: p?.fileSource?.currentTime,
        cardCaptions: p?.cards.map(card => card.caption), playAttempts: p?.playAttempts, decoded: p?.decoded,
        ...(window.__scoreOverlapHost ? {overlapCommits: window.__scoreOverlapHost.commits().map(({id, ...info}) => info),
          retainedThroughMs: window.__scoreOverlapHost.retainedThrough()} : {}),
        cards: document.querySelectorAll('#room-timeline > li[data-entry-type="clip"]').length};
    }).catch(() => null);
    if (diagnostic) {
      diagnostic.displayed = Object.fromEntries(Object.entries(diagnostic.displayed).map(([id, value]) => [id, compact(value ?? '')]));
      report[name + 'Failure'] = diagnostic;
    }
  }
} finally {
  if (watchdog) clearTimeout(watchdog);
  // Stop resource sampling before Chromium closes its owned contexts and capture.
  if (owner) report.resourcePassed = (await owner.close().catch(() => null))?.passed === true;
  await control?.close().catch(() => { report.passed = false; });
  report.finishedAt = new Date().toISOString();
  report.passed &&= !!report.resourcePassed && !report.deadlineExceeded && !report.errors.length && !report.blocked.length;
  await receipt.writeFile(JSON.stringify(report, null, 2) + '\n');
  await receipt.close();
  console.log(JSON.stringify({passed: report.passed, stage, checks: report.checks, failure: report.failure, resources: report.resourcePassed}));
  if (!report.passed) process.exitCode = 1;
}

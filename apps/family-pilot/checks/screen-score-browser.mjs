// Run from apps/family-pilot after npm run build. Pin PILOT_BROWSER, PILOT_VERSION,
// PILOT_APP_SHA256 and set PILOT_REPORT to a fresh absolute path in an owned 0700 directory.
// --baseline compares the previous app. --recorded-excerpt uses local PILOT_EXCERPT,
// pinned by PILOT_EXCERPT_SHA256, with unmodified OCR. --recorded-omission
// deliberately blanks part of the excerpt's picture, using the same stock OCR.
// --published runs only the synthetic scenario against pinned Pages plus coordinator.
// --export-failure, --export-failure-baseline and --published-export-failure
// run the same four-reading transition with a host-only remux input failure.
// Set PILOT_DEPLOYMENT_FILE and PILOT_PAGES_DIR to the release's local readback inputs.
import assert from 'node:assert/strict';
import {createHash, randomBytes} from 'node:crypto';
import {open, readFile, stat} from 'node:fs/promises';
import {dirname, isAbsolute} from 'node:path';
import canonicalize from 'canonicalize';
import {createControlServer} from '../server.mjs';
import {verifySourceSignature} from '../source-signature.mjs';
import {OCR_RUNTIME} from '../ocr-assets.mjs';
import {launchResourceBrowser} from './owned-resource-browser.mjs';
import {allowedPublicRequest, publicAppAssets} from './public-app-assets.mjs';
import {postProgramme} from './programme-chat-browser-controls.mjs';

const args = process.argv.slice(2);
assert(args.length <= 1 && args.every(arg => ['--baseline', '--recorded-excerpt', '--recorded-omission', '--published',
  '--export-failure', '--export-failure-baseline', '--published-export-failure'].includes(arg)));
const exportFailure = args[0]?.includes('export-failure') ?? false;
const baseline = args[0]?.endsWith('baseline') ?? false, omitted = args.includes('--recorded-omission');
const recorded = omitted || args.includes('--recorded-excerpt'), published = args[0]?.startsWith('--published') ?? false;
const omission = omitted ? {startSeconds: 34, endSeconds: 51} : undefined;
const {PILOT_BROWSER: executablePath, PILOT_VERSION: version, PILOT_REPORT: reportPath,
  PILOT_APP_SHA256: appHash, PILOT_EXCERPT: excerpt, PILOT_EXCERPT_SHA256: excerptHash,
  PILOT_DEPLOYMENT_FILE: deploymentFile, PILOT_PAGES_DIR: pagesDir} = process.env;
assert([reportPath, executablePath, ...(recorded ? [excerpt] : []), ...(published ? [deploymentFile, pagesDir] : [])]
  .every(path => path && isAbsolute(path)));
assert(version && /^[a-f0-9]{64}$/.test(appHash));
assert(!recorded || /^[a-f0-9]{64}$/.test(excerptHash));
const sha = data => createHash('sha256').update(data).digest('hex');
const compact = error => String(error?.message ?? error).split(/\r?\n/, 1)[0]
  .replace(/(?:https?|wss?|file):\/\/\S+/gi, '[URL]').replace(/[A-Za-z0-9_-]{26,}/g, '[id]').slice(0, 180);
const before = 'ESP 0–0 ENG', after = 'ESP 0–1 ENG';
const scoreWireCaption = 'Score: ESP ENG 0-0>0-1';
const scenario = exportFailure ? (published ? 'published-export-failure' : baseline ? 'export-failure-baseline' : 'export-failure') :
  published ? 'published-controlled-omission' : baseline ? 'baseline' :
  omitted ? 'private-excerpt-with-omission' : recorded ? 'private-excerpt' : 'controlled-omission';
const report = {scenario,
  appHash, startedAt: new Date().toISOString(), checks: {}, errors: [], blocked: [], observations: {}, passed: false};
const directory = await stat(dirname(reportPath));
assert(directory.isDirectory() && directory.uid === process.getuid() && !(directory.mode & 0o077));
process.umask(0o077);
const file = await open(reportPath, 'wx', 0o600);
let stage, control, owner, host, viewer, late, watchdog, spec;
async function saveReport() {
  const bytes = Buffer.from(JSON.stringify(report, null, 2) + '\n');
  assert.equal((await file.write(bytes, 0, bytes.length, 0)).bytesWritten, bytes.length);
  await file.truncate(bytes.length);
  await file.sync();
}
function mark(value) {
  report.stage = stage = value;
  console.log(JSON.stringify({scenario: report.scenario, stage}));
}

// Observe real room traffic. The only source substitution is the picker result.
// Controlled runs substitute the OCR runtime. The export failure run also
// denies the remuxer's multi-part raw MP4 Blob at the host's browser boundary.
function probePage({source, recorded, omission, signal, exportFailure}) {
  const probe = window.__screenScoreBrowser = {connected: false, matches: [], clips: [], reads: [],
    captured: [], captureRequests: 0, playCalls: 0, playingEvents: 0, microphoneRequests: 0};
  if (exportFailure) probe.firstScoreReceiptAtMs = null;
  if (source && exportFailure) {
    probe.exportFaults = [];
    const box = part => part instanceof ArrayBuffer && part.byteLength >= 8
      ? String.fromCharCode(...new Uint8Array(part, 4, 4)) : '';
    window.Blob = new Proxy(window.Blob, {construct(target, args, newTarget) {
      const [parts, options] = args;
      if (probe.captured[3]?.fixtureDecision === 'changed score' && !options &&
          Array.isArray(parts) && parts.length >= 2 && parts.every(part => part instanceof ArrayBuffer) &&
          box(parts[0]) === 'ftyp' && box(parts[1]) === 'moof') {
        probe.exportFaults.push({atMs: Math.round(performance.now() - probe.started), wallMs: Date.now(), parts: parts.length});
        throw new DOMException('Controlled clip-window input refused', 'QuotaExceededError');
      }
      return Reflect.construct(target, args, newTarget);
    }});
  }
  function watch(channel) {
    channel.addEventListener('message', ({data}) => {
      if (typeof data !== 'string') return;
      try {
        const entry = JSON.parse(data);
        if (entry.type === 'match-update' && probe.matches.length < 32) {
          probe.matches.push(entry);
          if (exportFailure && entry.kind === 'screen-score') probe.firstScoreReceiptAtMs ??= Date.now();
        }
        if (entry.type === 'clip-card' && probe.clips.length < 32 && !probe.clips.includes(entry.caption)) probe.clips.push(entry.caption);
      } catch {}
    });
  }
  window.RTCPeerConnection = new Proxy(window.RTCPeerConnection, {construct(target, args, newTarget) {
    const peer = Reflect.construct(target, args, newTarget);
    peer.addEventListener('connectionstatechange', () => { probe.connected ||= peer.connectionState === 'connected'; });
    peer.addEventListener('datachannel', event => watch(event.channel));
    const create = peer.createDataChannel;
    peer.createDataChannel = function (...options) {
      const channel = Reflect.apply(create, this, options);
      watch(channel);
      return channel;
    };
    return peer;
  }});
  window.WebSocket = new Proxy(window.WebSocket, {construct(target, args, newTarget) {
    if (new URL(args[0], location.href).href !== signal) throw Error('Unexpected signaling socket');
    const socket = Reflect.construct(target, args, newTarget);
    socket.addEventListener('message', ({data}) => {
      try {
        const entry = JSON.parse(data);
        if (entry.type === 'welcome') probe.authority = {roomId: entry.roomId, sourceKey: entry.sourceKey};
      } catch {}
    });
    return socket;
  }});
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...args) {
    if (this !== probe.sourceVideo) probe.playCalls++;
    return Reflect.apply(play, this, args);
  };
  document.addEventListener('playing', event => {
    if (event.target !== probe.sourceVideo) probe.playingEvents++;
  }, true);
  document.addEventListener('DOMContentLoaded', () => {
    const text = document.querySelector('#screen-reading-text');
    new MutationObserver(() => {
      const value = text.textContent;
      if (value && probe.reads.at(-1)?.text !== value && probe.reads.length < 32)
        probe.reads.push({text: value, grab: probe.captured.length, atMs: Math.round(performance.now() - probe.started)});
    }).observe(text, {childList: true, characterData: true, subtree: true});
  }, {once: true});
  const grab = ImageCapture.prototype.grabFrame;
  ImageCapture.prototype.grabFrame = function (...args) {
    const sample = {atMs: Math.round(performance.now() - probe.started)};
    if (recorded) sample.sourceSeconds = probe.sourceVideo?.currentTime;
    if (probe.captured.length < 40) probe.captured.push(sample);
    return Reflect.apply(grab, this, args);
  };
  navigator.mediaDevices.getUserMedia = async () => {
    probe.microphoneRequests++;
    throw Error('Unexpected microphone request');
  };
  navigator.mediaDevices.getDisplayMedia = async () => {
    if (!source || ++probe.captureRequests !== 1) throw Error('Unexpected screen picker call');
    probe.started = performance.now();
    if (recorded) {
      const video = probe.sourceVideo;
      const stream = video.captureStream();
      if (!omission) {
        await video.play();
        return stream;
      }
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d', {alpha: false});
      function draw() {
        const at = video.currentTime;
        if (at >= omission.startSeconds && at < omission.endSeconds) {
          ctx.fillStyle = '#656b65';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        } else ctx.drawImage(video, 0, 0);
      }
      draw();
      const picture = canvas.captureStream(15);
      for (const track of stream.getAudioTracks()) picture.addTrack(track);
      setInterval(draw, 1000 / 15);
      await video.play();
      probe.omittedPictureWithAudioTracks = picture.getAudioTracks().length;
      return picture;
    }
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');
    function draw() {
      ctx.fillStyle = '#398147';
      ctx.fillRect(0, 0, 1280, 720);
      ctx.fillStyle = '#e8eaaa';
      ctx.fillRect(50 + performance.now() / 5 % 900, 300, 16, 16);
    }
    draw();
    setInterval(draw, 1000 / 15);
    return canvas.captureStream(15);
  };
}

const ocrFixture = `
export async function createScreenReadingEngine() {
 let lastFrame;
 return {loadMs: 0, close: async () => {}, async recognise() {
  const probe = window.__screenScoreBrowser;
  const frame = probe.captured.at(-1);
  const number = probe.captured.length;
  const isTop = lastFrame !== frame;
  lastFrame = frame;
  if (!isTop) return {text: '', confidence: 0};
  if (${!exportFailure} && number === 3) {
   frame.fixtureDecision = 'blank';
   return {text: '', confidence: 0};
  }
  const seconds = 44 * 60 + Math.floor(frame.atMs / 1000);
  const clock = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  const goals = Number(number >= ${exportFailure ? 3 : 4});
  frame.fixtureDecision = goals ? 'changed score' : 'old score';
  frame.fixtureClock = clock;
  return {text: 'ESP 0-' + goals + ' ENG ' + clock, confidence: 98};
 }};
}
`;

// The recorded run observes parsed fields in the delivered bundle without changing its bytes.
async function traceRecordedReads(context, page) {
  const lines = spec.app.toString('utf8').split('\n');
  const declarations = lines.flatMap((line, index) => /const \{ reading: parsed, round, edge,/.test(line) ? [index] : []);
  assert.equal(declarations.length, 1, 'Locate the reader decision before tracing');
  const debuggerSession = await context.newCDPSession(page);
  await debuggerSession.send('Debugger.enable');
  await debuggerSession.send('Debugger.setBreakpointByUrl', {
    url: new URL(spec.appPath, spec.base).href,
    lineNumber: declarations[0] + 1,
    condition: `(() => {try {
      const sample = window.__screenScoreBrowser.captured.at(-1);
      if (sample) sample.decision = {score:parsed?.score, clock:parsed?.clock, edge, layout,
        cueLayout:decision.scoreCueLayout, blank:decision.blankScoreFrame};
    } catch {} return false;})()`,
  });
}

async function addPeer(label, source, createKey) {
  const context = await owner.browser.newContext({viewport: source ? {width: 1280, height: 900} : {width: 390, height: 844}, serviceWorkers: 'block'});
  await context.addInitScript(probePage, {source, recorded, omission, signal: spec.signal, exportFailure});
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    const path = url.pathname, method = request.method();
    const allowed = allowedPublicRequest(spec, url.href, method, request.headers()) &&
      !path.startsWith('/asr/') && path !== '/api/commentary' &&
      (path !== '/api/directory' || method !== 'POST' ||
        (source && ['review', 'direct-status'].includes(request.postDataJSON()?.action)));
    if (!allowed) {
      report.blocked.push({label, path: compact(path), method});
      return route.abort();
    }
    if (source && !recorded && path === OCR_RUNTIME.engine)
      return route.fulfill({contentType: 'text/javascript', body: ocrFixture});
    return route.continue();
  });
  const page = await context.newPage();
  if (source && recorded) await traceRecordedReads(context, page);
  page.setDefaultTimeout(12_000);
  page.on('pageerror', error => report.errors.push({label, error: compact(error)}));
  const [script, navigation] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === spec.appPath),
    page.goto(source && createKey ? spec.base + '#host=' + createKey : spec.base),
  ]);
  if (published) assert((await navigation.body()).equals(spec.index), label + ' delivered Pages document');
  assert.equal(sha(await script.body()), appHash, label + ' delivered application hash');
  assert.equal(await page.evaluate(() => !!window.sameEndPilotTest), false);
  await page.waitForFunction(id => document.getElementById(id)?.disabled === false, source ? 'start-chat' : 'join');
  return page;
}
async function expose(page, id) {
  const node = page.locator('#' + id);
  await node.evaluate(control => {
    for (let parent = control.parentElement; parent; parent = parent.parentElement)
      if (parent instanceof HTMLDetailsElement) parent.open = true;
  });
  return node;
}
async function join(page, invite) {
  await page.fill('#invite-input', invite);
  await page.click('#join');
  await page.waitForFunction(() => window.__screenScoreBrowser.connected &&
    document.querySelector('#chat-status')?.textContent.startsWith('1 chat connection'), null, {timeout: 24_000});
}
async function loadExcerpt() {
  const metadata = await stat(excerpt);
  assert(metadata.isFile() && metadata.size > 1000 && metadata.size < 64 * 1024 ** 2);
  assert.equal(sha(await readFile(excerpt)), excerptHash);
  await host.evaluate(() => {
    const input = document.createElement('input');
    input.id = 'score-browser-fixture';
    input.type = 'file';
    input.hidden = true;
    document.body.append(input);
  });
  await host.locator('#score-browser-fixture').setInputFiles(excerpt);
  report.excerpt = await host.evaluate(async () => {
    const file = document.querySelector('#score-browser-fixture').files[0];
    const video = document.createElement('video');
    video.hidden = true;
    video.muted = true;
    video.playsInline = true;
    document.body.append(video);
    window.__screenScoreBrowser.sourceVideo = video;
    await new Promise((resolve, reject) => {
      video.addEventListener('loadeddata', resolve, {once: true});
      video.addEventListener('error', () => reject(Error('Could not decode the excerpt')), {once: true});
      video.src = URL.createObjectURL(file);
    });
    return {duration: video.duration, width: video.videoWidth, height: video.videoHeight};
  });
  report.excerpt.sha256 = excerptHash;
  if (omission) report.excerpt.pictureOmission = omission;
}
async function observations(page) {
  return page.evaluate(() => {
    const {captured, reads, matches, clips, playCalls, playingEvents, microphoneRequests, exportFaults,
      firstScoreReceiptAtMs, omittedPictureWithAudioTracks} = window.__screenScoreBrowser;
    return {captured, reads, clips, screenScores: new Set(matches.filter(e => e.kind === 'screen-score').map(e => e.id)).size,
      playCalls, playingEvents, microphoneRequests, exportFaults, firstScoreReceiptAtMs, omittedPictureWithAudioTracks,
      ...(exportFaults ? {captureStatus: document.querySelector('#moments-status')?.textContent} : {})};
  });
}
async function verifiedScore(page) {
  const wire = await page.evaluate(() => {
    const {matches, authority} = window.__screenScoreBrowser;
    return {authority, entries: [...new Map(matches.filter(e => e.kind === 'screen-score').map(e => [e.signature, e])).values()]};
  });
  assert.equal(wire.entries.length, 1);
  const {signature, ...entry} = wire.entries[0];
  assert.equal(entry.roomId, wire.authority.roomId);
  assert.equal(entry.sourceKey, wire.authority.sourceKey);
  const payload = value => new TextEncoder().encode(canonicalize({domain: 'same-end.match-update.v1', entry: value}));
  assert(verifySourceSignature(signature, payload(entry), wire.authority.sourceKey));
  const second = entry.score.second;
  assert(Number.isInteger(second) && second >= 0 && second < 60);
  const tampered = {...entry, score: {...entry.score, second: (second + 1) % 60}};
  assert.equal(verifySourceSignature(signature, payload(tampered), wire.authority.sourceKey), false);
  assert.deepEqual([entry.score.home, entry.score.away, entry.score.homeGoals, entry.score.awayGoals], ['ESP', 'ENG', 0, 1]);
  assert.equal(entry.score.minute, 44);
  return {signature, issuedAtMs: entry.issuedAtMs, clock: '44:' + String(second).padStart(2, '0')};
}
async function renderedScore(page, clock, imagePath) {
  const card = page.locator('#room-timeline > li').filter({hasText: 'The shared scoreboard showed ESP 0–1 ENG'});
  await card.waitFor();
  assert.equal(await card.count(), 1);
  assert.equal(await card.locator('audio, video, [data-action="play"], [data-action="get"]').count(), 0);
  const text = await card.innerText();
  assert(text.includes('The shared scoreboard showed ESP 0–1 ENG at ' + clock + ' on the match clock.'));
  if (imagePath) await card.locator('.card-body').screenshot({path: imagePath});
  return text;
}
async function openRoomEnvironment() {
  if (published) {
    const outputs = JSON.parse(await readFile(deploymentFile, 'utf8'));
    const output = key => Array.isArray(outputs) ? outputs.find(entry => entry.OutputKey === key)?.OutputValue : outputs[key];
    const assets = await publicAppAssets({base: output('FrontendUrl'), pagesDir});
    const signal = new URL(output('SignalUrl'));
    assert(assets.staticMode && assets.frontendOrigin === 'https://www.sameend.com');
    assert(signal.protocol === 'wss:' && !signal.username && !signal.password && !signal.search && !signal.hash);
    spec = {...assets, signal: signal.href};
    report.appPath = spec.appPath;
    return;
  }
  const key = randomBytes(24).toString('hex');
  control = createControlServer({testMode: false, createSecret: key, stateFile: '', iceServers: [], maxRooms: 1,
    programmeLookup: async () => ({status: 'empty', results: []})});
  await new Promise((resolve, reject) => control.server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + control.server.address().port + '/';
  spec = {...await publicAppAssets({base}), signal: new URL('/signal', base).href.replace(/^http:/, 'ws:')};
  return key;
}

try {
  mark(published ? 'verify-public-release' : 'verify-local-build');
  const key = await openRoomEnvironment();
  assert.equal(sha(spec.app), appHash);
  const response = await fetch(new URL('/api/config', spec.controlOrigin), {
    headers: {Origin: spec.frontendOrigin}, redirect: 'error', signal: AbortSignal.timeout(12_000),
  });
  assert(response.ok);
  const config = await response.json();
  assert.equal(config.testMode, false);
  assert.equal(config.signalUrl ?? new URL(config.signalPath, spec.controlOrigin).href.replace(/^http:/, 'ws:'), spec.signal);
  if (published) assert.equal(response.headers.get('access-control-allow-origin'), spec.frontendOrigin);
  report.checks.stockApplicationBytes = true;

  mark('private-room');
  owner = await launchResourceBrowser({executablePath, version, label: 'screen-score-browser', headless: false,
    autoplayPolicy: 'document-user-activation-required',
    args: published ? [] : ['--allow-loopback-in-peer-connection', '--disable-features=WebRtcHideLocalIpsWithMdns']});
  watchdog = setTimeout(() => { void owner.close().catch(() => {}); }, 130_000);
  host = await addPeer('host', true, key);
  await host.click('#start-chat');
  await host.waitForFunction(() => !!document.querySelector('#invite-output')?.value);
  const invite = await host.locator('#invite-output').inputValue();
  viewer = await addPeer('viewer', false);
  await viewer.bringToFront();
  await join(viewer, invite);
  assert.equal(await host.locator('#directory-listing input[name=listed]').isChecked(), false);
  report.checks.unlistedRoom = true;

  mark('capture-and-read');
  const screen = await expose(host, 'screen-reading-opt-in');
  await screen.uncheck();
  await postProgramme(host, 'We’re watching Spain v England', 'Spain v England');
  assert.match(await host.locator('#screen-reading-label').textContent(), /scoreboard/);
  for (const id of ['transcript-opt-in', 'commentary-opt-in', 'clip-caption-opt-in', 'clip-still-opt-in', 'clip-audio-opt-in'])
    await (await expose(host, id)).uncheck();
  if (recorded) await loadExcerpt();
  await host.bringToFront();
  await (await expose(host, 'moments-start')).click();
  assert.equal((await observations(host)).captured.length, 0);
  if (exportFailure) await host.waitForFunction(() => performance.now() - window.__screenScoreBrowser.started >= 8_000);
  await screen.check();
  await host.waitForFunction(({before, after}) => [before, after].every(score =>
    window.__screenScoreBrowser.reads.some(item => item.text.startsWith('On screen: ' + score))), {before, after}, {timeout: 75_000});
  if (exportFailure) {
    mark('prove-export-failure');
    await host.waitForFunction(() => window.__screenScoreBrowser.exportFaults.length > 0, null, {timeout: 24_000});
    await host.waitForFunction(() => window.__screenScoreBrowser.captured[6]?.fixtureDecision, null, {timeout: 18_000});
    const {captured, exportFaults} = await observations(host);
    const four = captured.slice(0, 4);
    assert.deepEqual(four.map(sample => sample.fixtureDecision), ['old score', 'old score', 'changed score', 'changed score']);
    assert(four.every((sample, i) => i === 0 || sample.atMs > four[i - 1].atMs && sample.fixtureClock > four[i - 1].fixtureClock));
    assert.equal(exportFaults.length, 1);
    assert(exportFaults[0].atMs >= four[3].atMs);
    report.checks.fourConsecutiveGoodOcrFrames = true;
    report.checks.remuxInputFailed = true;
    report.observations.confirmationClock = four[3].fixtureClock;
    report.observations.exportFailedAtMs = exportFaults[0].wallMs;
  } else if (!recorded) {
    await host.waitForFunction(() => window.__screenScoreBrowser.captured[6]?.fixtureDecision, null, {timeout: 18_000});
    assert.deepEqual((await observations(host)).captured.slice(0, 5).map(sample => sample.fixtureDecision),
      ['old score', 'old score', 'blank', 'changed score', 'changed score']);
  }
  report.checks.bothScoresDisplay = true;

  mark('viewer-score-result');
  if (baseline) {
    const seen = await observations(viewer);
    assert.deepEqual([seen.screenScores, seen.clips.length], [0, 0]);
    report.checks.expectedBaselineGap = true;
    if (exportFailure) {
      late = await addPeer('late-viewer', false);
      await join(late, invite);
      // A catch-up request rides the data channels; wait for another real OCR
      // reading after the peer connects before asserting the absence again.
      const captured = (await observations(host)).captured.length;
      await host.waitForFunction(count => window.__screenScoreBrowser.captured.length > count, captured);
      const lateSeen = await observations(late);
      assert.deepEqual([lateSeen.screenScores, lateSeen.clips.length], [0, 0]);
      report.checks.expectedBaselineLateViewerGap = true;
    }
  } else {
    await viewer.waitForFunction(({recorded, caption}) => {
      const probe = window.__screenScoreBrowser;
      return probe.matches.some(e => e.kind === 'screen-score') ||
        (recorded && probe.clips.some(clip => clip === caption || clip === caption + ' · partial'));
    }, {recorded: recorded && !omitted, caption: scoreWireCaption}, {timeout: recorded ? 24_000 : 12_000});
    const seen = await observations(viewer);
    if (seen.screenScores) {
      const verified = await verifiedScore(viewer);
      const hostReads = (await observations(host)).reads.filter(read => read.text.startsWith('On screen: ' + after));
      const observedText = 'On screen: ' + after + ' · clock ' + verified.clock + '.';
      if (recorded) assert(hostReads.some(read => read.text === observedText));
      else assert.equal(hostReads[0].text, observedText);
      if (exportFailure) {
        assert.equal(verified.clock, report.observations.confirmationClock);
        assert(Number.isSafeInteger(verified.issuedAtMs) && verified.issuedAtMs >= report.observations.exportFailedAtMs);
        assert(Number.isSafeInteger(seen.firstScoreReceiptAtMs) && seen.firstScoreReceiptAtMs >= verified.issuedAtMs);
        report.observations.scoreIssuedAtMs = verified.issuedAtMs;
        report.checks.signedConfirmationClock = true;
        report.checks.scoreArrivedAfterExportFailure = true;
      }
      report.observations.viewerText = await renderedScore(viewer, verified.clock, reportPath + '.score-card.png');
      report.checks.signedReadableScore = true;
      if (!recorded) {
        assert.equal(seen.clips.length, 0);
        report.checks.noAutomaticClip = true;
      }
      if (omission) {
        const {captured, omittedPictureWithAudioTracks} = await observations(host);
        assert.equal(omittedPictureWithAudioTracks, 1);
        const isScore = (sample, goals) => sample.decision?.score?.awayGoals === goals && sample.decision?.cueLayout;
        const firstBlank = captured.findIndex(sample => sample.decision?.blank && sample.sourceSeconds >= omission.startSeconds &&
          sample.sourceSeconds < omission.endSeconds);
        assert(firstBlank >= 2);
        assert(captured.slice(0, firstBlank).filter(sample => isScore(sample, 0)).length >= 2);
        assert(captured.slice(firstBlank + 1).filter(sample => isScore(sample, 1)).length >= 2);
        assert(!seen.clips.some(caption => caption.startsWith(scoreWireCaption)));
        report.checks.stockOcrConfirmedScoresAcrossBlank = true;
        report.checks.noScoreClipAcrossBlank = true;
      }
      report.observations.host = await observations(host);
      report.observations.viewer = seen;
      await saveReport();
      if (recorded) {
        await (await expose(host, 'moments-stop-global')).click();
        report.checks.stoppedSourceBeforeLateJoin = true;
      }
      await viewer.context().close();
      mark('late-viewer-catches-up');
      late = await addPeer('late-viewer', false);
      await join(late, invite);
      await late.waitForFunction(() => window.__screenScoreBrowser.matches.some(e => e.kind === 'screen-score'));
      assert.deepEqual(await verifiedScore(late), verified);
      await renderedScore(late, verified.clock);
      if (exportFailure) {
        assert.equal((await observations(late)).clips.length, 0);
        report.checks.lateViewerReceivedNoClip = true;
      }
      report.checks.lateViewerReceivedSameScore = true;
    } else {
      assert(recorded);
      report.checks.realExcerptProducedScoreClip = true;
    }
  }
  for (const page of [viewer, late]) {
    const seen = page && !page.isClosed() ? await observations(page) : report.observations.viewer;
    if (seen) assert.deepEqual([seen.playCalls, seen.playingEvents], [0, 0]);
  }
  report.checks.noPlayback = true;
  report.passed = true;
} catch (error) {
  report.failure = {stage, error: compact(error)};
} finally {
  if (watchdog) clearTimeout(watchdog);
  for (const [label, page] of [['host', host], ['viewer', viewer], ['late', late]])
    if (page && !page.isClosed()) report.observations[label] = await observations(page).catch(() => null);
  if (published && host && !host.isClosed()) {
    try {
      const leave = await expose(host, 'leave');
      await leave.click({timeout: 5_000});
      await host.waitForFunction(() => !document.querySelector('#invite-output')?.value, null, {timeout: 5_000});
      report.checks.hostLeftRoom = true;
    } catch (error) {
      report.errors.push({label: 'cleanup', error: compact(error)});
    }
  }
  report.resourcePassed = (await owner?.close().catch(() => null))?.passed === true;
  await control?.close().catch(() => { report.passed = false; });
  report.passed &&= report.resourcePassed && !report.errors.length && !report.blocked.length;
  report.finishedAt = new Date().toISOString();
  await saveReport();
  await file.close();
  console.log(JSON.stringify({passed: report.passed, stage, checks: report.checks, failure: report.failure, resources: report.resourcePassed}));
  if (!report.passed) process.exitCode = 1;
}

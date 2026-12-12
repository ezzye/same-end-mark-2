import {observeViewerSound, installToneProbe, programmeToneWorkletPath, serveProgrammeToneWorklet} from './stream-lab-tone.mjs';
import { freshInvitation } from './fresh-invitation-browser.mjs';
import { createPairing, loadPairedServer, measurePairingClock } from './stream-lab-pairing.mjs';
import { observeFirstMotion, firstMotionResult } from './stream-lab-first-motion.mjs';
import { observeFragmentGets } from './stream-lab-http-fanout.mjs';
// A bench for the room's live picture (ADR-126). It runs the built app in real Chrome pages on this computer: one
// sharer with a generated moving tab, and viewers who join by invitation. Each page's upload can be capped, and
// cut for a while, by slowing what its data channels send. Once a second it records what every viewer's player is
// doing, and at the end writes the figures as JSON and as a page.
//
//   npm run build
//   PILOT_BROWSER=/path/to/chrome node checks/stream-lab.mjs --name weak-sharer --viewers 3 --seconds 120 \
//        --sharer-kbit 1500 --viewer-kbit 5000 --late 1@60 --cut sharer@70-95 --out ../../docs/evidence/stream-lab
//
// It is one computer. The cap is applied where a page hands bytes to the browser, so it limits how fast each
// person can send; it does not add delay, loss, or a limit on receiving, and it is not a mobile network.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { writeFile, mkdir, rename } from 'node:fs/promises';
import { join as path, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, devices } from 'playwright';
import { webSourceSettings } from '../infra/web-source.mjs';
import { verifyPageManifest } from '../page-manifest.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  return i < 0 ? fallback : process.argv[i + 1];
};
// Drive the reference and candidate through the same participant, impairment and measurement code.
const appDir = process.argv.includes('--app-dir')
  ? pathToFileURL(resolve(arg('app-dir')) + '/')
  : new URL('../', import.meta.url);
const name = arg('name', 'run'),
  viewerCount = Number(arg('viewers', '3')),
  seconds = Number(arg('seconds', '120')),
  out = arg('out', '.');
const sharerKbit = Number(arg('sharer-kbit', '0')),
  viewerKbit = arg('viewer-kbit', '0').split(',').map(Number);
// --late 2@60: the last two viewers join 60 seconds after the picture starts. --cut sharer@70-95 or viewer-1@70-95: no upload in that window.
const late = (arg('late', '') || '').match(/^(\d+)@(\d+)$/),
  cut = (arg('cut', '') || '').match(/^(sharer|viewer-\d+)@(\d+)-(\d+)$/);
const leave = (arg('leave', '') || '').match(/^(viewer-\d+)@(\d+)$/);
// --hide viewer-1@60-90 puts that person's page out of sight for those seconds, as another tab in front would.
const hide = (arg('hide', '') || '').match(/^(sharer|viewer-\d+)@(\d+)-(\d+)$/);
// --press viewer-1=words presses that choice whenever the card is offered (sound, words or wait).
const press = Object.fromEntries((arg('press', '') || '').split(',').filter(Boolean).map((x) => x.split('=')));
// --clips off | video-off | pictures-off: viewers join with those automatic choices for posts switched off.
const clipsMode = arg('clips', 'on'),
  clipsOff = clipsMode !== 'on';
const clipBoxes =
  clipsMode === 'video-off'
    ? ['join-video-auto']
    : clipsMode === 'pictures-off'
      ? ['join-pictures-auto']
      : ['join-video-auto', 'join-pictures-auto'];
const mac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const executablePath = process.env.PILOT_BROWSER ?? (existsSync(mac) ? mac : undefined);
assert(executablePath, 'Set PILOT_BROWSER to a Chrome that can encode H.264');
const title = 'Same End Stream Lab Fixture';
const withSound = process.env.LAB_KEEP_SOUND === '1';
const cpuRate = Number(arg('viewer-cpu', '1'));
const checkRetention = process.argv.includes('--check-retention');
const checkSound = process.argv.includes('--check-sound');
if (checkSound) assert(withSound, 'Sound check requires LAB_KEEP_SOUND=1');
const stopDuringTransfer = process.argv.includes('--stop-during-transfer');
const receiveOnly = process.argv.includes('--receive-only');
// --receive-only-last N: only the last N viewers keep what they get to themselves, as phones on mobile data do.
const receiveOnlyLast = Number(arg('receive-only-last', '0'));
// A stand-in on this computer for the store behind a CDN (src/web-source.ts). The sharer's uploads to it draw on
// the same limited uplink as its sends to peers; --web-source-lag is how long after an upload a fetch first finds it.
const webSourceOn = process.argv.includes('--web-source');
const realWebSource = process.argv.includes('--web-source-real');
const refusePull = process.argv.includes('--refuse-pull');
const cachedMisses = process.argv.includes('--cache-pull-misses');
const primePullMisses = process.argv.includes('--prime-pull-misses');
const phoneLast = Number(arg('phone-last', '0'));
assert(!(webSourceOn && realWebSource), 'Choose the local store or the real provider');
assert([refusePull, cachedMisses, primePullMisses].filter(Boolean).length <= 1 &&
  (!(cachedMisses || primePullMisses) || realWebSource),
  'Choose one pull fault; cached-error tests require the real provider');
for (const n of [receiveOnlyLast, phoneLast]) assert(Number.isInteger(n) && n >= 0 && n <= viewerCount, 'Invalid viewer count');
const provider = realWebSource ? webSourceSettings(process.env) : null;
assert(!realWebSource || provider, '--web-source-real requires the room service provider settings');
if (primePullMisses) assert(process.env.WEB_SOURCE_BUCKET === 'sameend-test-london' &&
  /^ws-lab-[0-9a-f]{12}$/.test(provider.prefix) && /^https:\/\/[a-z0-9-]+\.b-cdn\.net$/.test(provider.pullBase),
  'Real negative-cache priming requires the isolated London qualification prefix');
const webSourceLagMs = Number(arg('web-source-lag', '150'));
const storageGb = Number(arg('storage-gb', '0'));
assert(
  storageGb === 0 || (storageGb >= 0.001 && storageGb <= 1),
  'Test storage limit must be between 0.001 and 1 GB',
);
assert(Number.isInteger(viewerCount) && viewerCount >= 1 && viewerCount <= 7, 'Use 1 to 7 viewers');
assert(Number.isInteger(seconds) && seconds >= 5 && seconds <= 600, 'Use 5 to 600 seconds');
assert(Number.isFinite(cpuRate) && cpuRate >= 1 && cpuRate <= 12, 'Use a CPU slowdown between 1 and 12');
assert(
  /^[a-zA-Z0-9_-]+$/.test(name) && [sharerKbit, ...viewerKbit].every((n) => Number.isFinite(n) && n >= 0),
  'Invalid fixture name or upload rate',
);

// The paired coordinator expects the same forwarding setting the viewer uses when joining.
const viewerForwards = number => !receiveOnly && number <= viewerCount - receiveOnlyLast;
const paired = process.argv.includes('--pair-seed');
if (paired) {
  const fourLeaves = viewerCount === 4 && receiveOnly;
  const forwardingRoom = viewerCount === 3 && !receiveOnly &&
    ((receiveOnlyLast === 0 && cut?.[0] === 'sharer@25-45') || (receiveOnlyLast === 1 && !cut));
  const mixedTwo = viewerCount === 4 && !receiveOnly && receiveOnlyLast === 2 &&
    sharerKbit === 450 && !cut && phoneLast === 0;
  assert((fourLeaves || forwardingRoom || mixedTwo) && !leave && !late && !realWebSource && !webSourceOn,
    'Matched rooms require a supported peer-only receive, early-cut, mixed-one or mixed-two profile');
}
const pairing = paired ? createPairing(arg('pair-seed'), Array.from({length:viewerCount}, (_, i) => viewerForwards(i + 1))) : null;
const traceViewerOpening = id => (receiveOnly || paired || (receiveOnlyLast > 0 && receiveOnlyLast < viewerCount)) && id !== 'sharer';
const serverUrl = new URL('server.mjs', appDir);
const { createControlServer } = pairing ? await loadPairedServer(serverUrl) : await import(serverUrl);

/** Runs in every page before the app. Caps what this page's data channels send, by a token bucket. */
function shape(stopDuringTransfer) {
  const liveHashes = new Set();
  const state = (window.__uplink = { kbit: 0, queued: 0, sent: 0, byLabel: {}, channels: new Set() });
  const nativeSend = RTCDataChannel.prototype.send,
    native = Object.getOwnPropertyDescriptor(RTCDataChannel.prototype, 'bufferedAmount').get;
  const encoder = new TextEncoder();
  const size = (data) => typeof data === 'string' ? encoder.encode(data).byteLength : data.byteLength ?? data.size ?? 0;
  const sliceBytes = 16384; // At least one service slice always fits the token bucket.
  let tokens = 0, last = performance.now(), timer, virtualTime = 0;
  const queues = new Map();
  function enqueue(channel, data) {
    let flow = queues.get(channel);
    if (!flow) {
      flow = { frames: [], amount: 0, paid: 0, finish: virtualTime };
      queues.set(channel, flow);
    }
    const bytes = size(data);
    flow.frames.push({ data, bytes });
    flow.amount += bytes;
    state.queued += bytes;
    if (timer === undefined) timer = setTimeout(pump, 0);
  }
  function drop(channel, flow) {
    state.queued -= flow.amount;
    queues.delete(channel);
  }
  function pump() {
    const now = performance.now(), rate = state.kbit * 125;
    tokens = Math.min(Math.max(sliceBytes, rate / 4), tokens + (now - last) * rate / 1000);
    last = now;
    // One shared bottleneck for all peer channels and HTTP. Schedule by bytes served to each
    // backlogged flow, retaining FIFO within it. Waiting for the earliest finish lets a large
    // frame collect tokens even while another channel keeps sending smaller messages.
    while (queues.size) {
      let next;
      for (const [channel, flow] of queues) {
        if (channel.readyState !== 'open') {
          drop(channel, flow);
          continue;
        }
        const charge = Math.min(sliceBytes, flow.frames[0].bytes - flow.paid);
        const finish = flow.finish + charge;
        if (!next || finish < next.finish) next = { channel, flow, charge, finish };
      }
      if (!next || (state.kbit && next.charge > tokens)) break;
      const { channel, flow, charge, finish } = next;
      if (state.kbit) tokens -= charge;
      virtualTime = flow.finish = finish;
      flow.paid += charge;
      const { data, bytes } = flow.frames[0];
      // Charge larger legal RTC messages in slices, then send the original message once.
      if (flow.paid < bytes) continue;
      flow.paid = 0;
      flow.frames.shift();
      flow.amount -= bytes;
      state.queued -= bytes;
      if (!flow.frames.length) queues.delete(channel);
      if (channel.webUpload) {
        data.done?.();
      } else {
        try { nativeSend.call(channel, data); }
        catch { drop(channel, flow); continue; }
      }
      state.sent += bytes;
      const label = String(channel.label).replace(/[0-9a-f]{8,}|\d+/gi, '#');
      state.byLabel[label] = (state.byLabel[label] ?? 0) + bytes;
      if (!channel.webUpload && !flow.frames.length && native.call(channel) <= channel.bufferedAmountLowThreshold)
        channel.dispatchEvent(new Event('bufferedamountlow'));
    }
    timer = queues.size ? setTimeout(pump, 20) : undefined;
  }
  RTCDataChannel.prototype.send = function (data) {
    if (stopDuringTransfer && typeof data === 'string' && this.label === 'control') {
      const message = JSON.parse(data);
      if (message.op === 'LIVE_HEAD' && Array.isArray(message.head?.objects)) {
        for (const object of message.head.objects) if (object.kind === 'media') liveHashes.add(object.infoHash);
        while (liveHashes.size > 32) liveHashes.delete(liveHashes.values().next().value);
      }
      if (message.op === 'OPEN_ACK' && liveHashes.has(message.hash)) window.__stopDuringTransfer?.();
    }
    if (!state.kbit && !queues.has(this)) {
      state.sent += size(data);
      return nativeSend.call(this, data);
    }
    enqueue(this, data);
  };
  Object.defineProperty(RTCDataChannel.prototype, 'bufferedAmount', {
    get() {
      return native.call(this) + (queues.get(this)?.amount ?? 0);
    },
  });
  // An HTTP upload takes its turn with the data channels, a piece at a time, and goes once all of it has had room.
  const webChannel = { webUpload: true, readyState: 'open', label: 'web-source', bufferedAmountLowThreshold: 0 };
  window.__uplinkHttp = (bytes) =>
    new Promise((done) => {
      if (!bytes || (!state.kbit && !queues.has(webChannel))) {
        state.sent += bytes;
        state.byLabel['web-source'] = (state.byLabel['web-source'] ?? 0) + bytes;
        return done();
      }
      for (let left = bytes; left > 0; left -= sliceBytes)
        enqueue(webChannel, { byteLength: Math.min(sliceBytes, left), done: left <= sliceBytes ? done : undefined });
    });
  const nativeFetch = window.fetch;
  window.fetch = async function (input, init) {
    if (init?.method === 'PUT' && init.body?.byteLength) await window.__uplinkHttp(init.body.byteLength);
    return nativeFetch.call(this, input, init);
  };
  window.__setUplink = (kbit) => {
    state.kbit = kbit;
    last = performance.now();
    if (timer === undefined && queues.size) timer = setTimeout(pump, 0);
  };
}
const sample = async ({ captureOpening, traceOpening, captureFirstMotion, lastSample, pictureBeganMs }) => {
  const v = document.querySelector('#room-live-video'),
    hook = window.sameEndPilotTest?.edgeStream?.() ?? null,
    player = hook?.player ?? null;
  // Take these in the same browser turn as the player's aggregate fetch counter.
  const verifiedBatch = window.__sameEndLabFragmentReads?.drain();
  const buffered = v && v.buffered.length ? v.buffered.end(v.buffered.length - 1) - v.currentTime : 0;
  // Record the native and signed timelines together. The matrix still scores observed moving frames.
  const opening = captureOpening && player?.available && v ? {
    rangeCount: v.buffered.length,
    firstRangeStartSeconds: v.buffered.length ? v.buffered.start(0) : null,
    firstRangeEndSeconds: v.buffered.length ? v.buffered.end(0) : null,
    playheadSeconds: v.currentTime,
    playableSeconds: player.bufferedSeconds,
    targetSeconds: player.bufferTargetSeconds,
    signedSpan: player.openingSignedSpan ?? null,
    startReason: player.startupReason,
    playableSecondsAtStart: player.startupPlayableSeconds,
  } : undefined;
  if (opening && traceOpening && hook.receiveProgress) {
    const progress = hook.receiveProgress;
    opening.nextSequence = progress.next;
    opening.nextHolders = progress.nextHolders;
    opening.cursorPriority = progress.openingCursor;
    opening.verifiedAhead = progress.ready;
  }
  // Copy only sequence numbers and relative timings once, at first play or the end of the run.
  const openingTransfers = traceOpening && captureOpening && (opening?.startReason || lastSample)
    ? window.sameEndPilotTest?.traceSnapshot?.()
        .filter(({ seq, event }) => Number.isInteger(seq) && seq > 0 &&
          ['fetch-start', 'fetch-end', 'append-start', 'append-end'].includes(event))
        .map(({ seq, event, at }) => ({ seq, event, msAfterPictureStart: Math.round(at - pictureBeganMs) }))
    : undefined;
  const storage = await navigator.storage.estimate();
  const quality = v?.getVideoPlaybackQuality();
  return {
    opening,
    openingTransfers,
    verifiedBatch,
    firstMotion: captureFirstMotion ? window.__sameEndLabFirstMotion?.() : undefined,
    t: performance.now(),
    time: v?.currentTime ?? 0,
    paused: v ? v.paused : true,
    muted: v?.muted ?? null,
    frames: quality?.totalVideoFrames ?? 0,
    droppedFrames: quality?.droppedVideoFrames ?? 0,
    decodedAudio: v?.webkitAudioDecodedByteCount ?? null,
    storageBytes: storage.usage ?? null,
    storageQuota: storage.quota ?? null,
    width: v?.videoWidth ?? 0,
    ahead: buffered,
    state: document.querySelector('#room-live-play')?.dataset.state ?? null,
    overlay: document.querySelector('#room-live-overlay')?.hidden === false,
    overlayText: document.querySelector('#room-live-overlay')?.textContent ?? '',
    rung: player?.rung ?? null,
    suppliers: player?.suppliers ?? null,
    advice: player?.qualityAdvice ?? null,
    networkPaused: player?.networkPaused ?? null,
    breakMode: player?.breakMode ?? null,
    away: player?.away ?? null,
    warned: player?.warning ?? null,
    surpriseStops: player?.surpriseStops ?? null,
    card: document.querySelector('#room-live-break')?.hidden === false ? document.querySelector('#room-live-break-title')?.textContent : '',
    returnOffered: document.querySelector('#room-live-return')?.hidden === false,
    statusText: document.querySelector('#room-live-status')?.textContent ?? '',
    fromHost: hook?.receivedFromHost ?? 0,
    fromViewers: hook?.receivedFromViewers ?? 0,
    fromWeb: hook?.receivedFromWeb ?? 0,
    appendedWebMediaBytes: hook?.appendedWebMediaBytes ?? 0,
    webSource: hook?.webSource ?? null,
    posts: [...document.querySelectorAll('[data-entry-type]')].reduce(
      (a, e) => ((a[e.dataset.entryType] = (a[e.dataset.entryType] ?? 0) + 1), a),
      {},
    ),
    // The host reports only whether the opening offer was used. No viewer identifiers.
    openingOffer: hook?.openingOffer ?? null,
    published: hook?.published ?? 0,
    mediaSequence: hook?.mediaSequence ?? 0,
    delivered: hook?.delivered ?? 0,
    picture: hook?.controller?.picture ?? null,
    uplinkSent: window.__uplink?.sent ?? 0,
    panel: (() => {
      const e = document.getElementById('room-live-player');
      if (!e) return null;
      const r = e.getBoundingClientRect();
      return {
        hidden: e.hidden,
        shown: !!e.offsetParent,
        top: Math.round(r.top),
        width: Math.round(r.width),
        height: Math.round(r.height),
        window: [innerWidth, innerHeight],
      };
    })(),
    uplinkByLabel: { ...(window.__uplink?.byLabel ?? {}) },
    uplinkQueued: window.__uplink?.queued ?? 0,
  };
};

const bundleSha256 = createHash('sha256')
  .update(await readFile(new URL('dist/app.js', appDir)))
  .digest('hex');
const result = {
  name,
  bundleSha256,
  cpuRate,
  storageGb,
  withSound,
  started: new Date().toISOString(),
  settings: {
    viewers: viewerCount,
    seconds,
    sharerKbit,
    viewerKbit,
    late: late?.[0] ?? null,
    cut: cut?.[0] ?? null,
    leave: leave?.[0] ?? null,
    automaticClips: clipsMode,
    receiveOnly, receiveOnlyLast, phoneLast, stopDuringTransfer,
    webSource: realWebSource ? 'provider' : webSourceOn ? 'local' : 'off',
    refusedPull: refusePull, injectedCachedMisses: cachedMisses, primedRealCachedMisses: primePullMisses,
  },
  limits: [
    'One computer; pages in one Chrome',
    'Upload capped in the page; no added delay, loss or limit on receiving',
    withSound ? 'Generated moving picture and synthetic tone' : 'Generated moving picture with no sound',
  ],
  people: {},
  errors: [],
};
let webStore;
if (webSourceOn) {
  const held = new Map(),
    cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS', 'Access-Control-Allow-Headers': 'content-type,x-amz-checksum-sha256' };
  const stats = (webStore = { puts: 0, putBytes: 0, gets: 0, getBytes: 0, misses: 0 });
  webStore.server = createServer(async (request, response) => {
    const name = /^\/live\/([0-9a-f]{64})\.m4s$/.exec(request.url ?? '')?.[1];
    if (request.method === 'OPTIONS') return response.writeHead(204, cors).end();
    if (!name) return response.writeHead(404, cors).end();
    if (request.method === 'PUT') {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const bytes = Buffer.concat(chunks);
      const supplied = request.headers['x-amz-checksum-sha256'];
      const checksum = createHash('sha256').update(bytes).digest('base64');
      if (supplied !== checksum || Buffer.from(checksum, 'base64').toString('hex') !== name) {
        return response.writeHead(400, cors).end();
      }
      stats.puts++;
      stats.putBytes += bytes.length;
      setTimeout(() => held.set(name, bytes), webSourceLagMs);
      return response.writeHead(201, cors).end();
    }
    const bytes = held.get(name);
    if (!bytes) {
      stats.misses++;
      return response.writeHead(404, cors).end();
    }
    stats.gets++;
    stats.getBytes += bytes.length;
    response.writeHead(200, { ...cors, 'Content-Type': 'application/octet-stream', 'Content-Length': bytes.length }).end(bytes);
  });
  await new Promise((ok) => webStore.server.listen(0, '127.0.0.1', ok));
  const origin = `http://127.0.0.1:${webStore.server.address().port}`;
  webStore.settings = { pullBase: origin, uploadOrigin: origin, prefix: 'live', lifetimeSeconds: 180, maxBytes: 4 * 1024 * 1024, sign: (sha256) => `${origin}/live/${sha256}.m4s` };
}
const labSource = provider ?? webStore?.settings ?? null;
const fragmentGets = labSource && observeFragmentGets({
  pullBase: labSource.pullBase, uploadOrigin: labSource.uploadOrigin, prefix: labSource.prefix,
  bucket: realWebSource ? process.env.WEB_SOURCE_BUCKET : null, viewerCount,
});
let pictureBeganMs, lastSampleMs;
const server = createControlServer({ testMode: true, maxPeers: viewerCount + 2, iceServers: [], webSource: labSource,
  ...(pairing ? { pairedMemberId: pairing.admit } : {}),
});
if (checkSound) serveProgrammeToneWorklet(server.server);
await new Promise((ok, no) => {
  server.server.once('error', no);
  server.server.listen(0, '127.0.0.1', ok);
});
const base = `http://127.0.0.1:${server.server.address().port}/`;
let browserServer, browser, processSession;
const resource = [];
async function closeBrowser() {
  if (!browserServer) return;
  const child = browserServer.process();
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((resolve) => child.once('exit', resolve));
  const fallback = setTimeout(() => {
    void browserServer.kill().catch(() => {});
  }, 10000);
  try {
    void browserServer.close().catch(() => {});
    await exited;
    result.browserClosed = true;
  } finally {
    clearTimeout(fallback);
  }
}
async function processes(second) {
  if (!processSession) return;
  const { processInfo } = await processSession.send('SystemInfo.getProcessInfo');
  const byType = {};
  for (const process of processInfo) {
    const d = (byType[process.type] ??= { count: 0, cpuSeconds: 0 });
    d.count++;
    d.cpuSeconds += process.cpuTime;
  }
  const ids = processInfo.map((p) => p.id).filter((id) => Number.isSafeInteger(id) && id > 0);
  const rss = ids.length
    ? execFileSync('/bin/ps', ['-o', 'rss=', '-p', ids.join(',')], { encoding: 'utf8', timeout: 4000 })
    : '';
  const residentBytes = rss
    .trim()
    .split(/\s+/)
    .map(Number)
    .reduce((sum, kib) => sum + kib * 1024, 0);
  resource.push({ second, byType, residentBytes });
}
const contexts = [],
  pages = {},
  joinedAt = {},
  pageSessions = {};
const timingProblems = [];
async function capturePairingClocks(publicationMs) {
  result.pairingClocks = {};
  await Promise.all(Object.entries(pages).filter(([role]) => role !== 'sharer').map(async ([role, page]) => {
    const {probes, error} = await measurePairingClock(page, publicationMs);
    result.pairingClocks[role] = probes;
    if (error) timingProblems.push(role + ': ' + error);
  }));
}
async function open(id, kbit) {
  const phone = id.startsWith('phone') || (id.startsWith('viewer-') && Number(id.slice(7)) > viewerCount - phoneLast);
  const context = await browser.newContext(phone ? devices['Pixel 7'] : {});
  if (id === 'sharer' && primePullMisses) {
    const attempted = new Set();
    result.realCachePriming = { attempts: 0, early404: 0 };
    await context.route(provider.uploadOrigin + '/**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const start = '/sameend-test-london/' + provider.prefix + '/';
      const name = path.startsWith(start) ? path.slice(start.length) : '';
      const witnessed = Object.values(result.providerHttp ?? {}).some(row => row.get.cached404 > 0);
      if (request.method() === 'PUT' && /^[a-f0-9]{64}\.m4s$/.test(name) &&
          !witnessed && attempted.size < 16 && !attempted.has(name)) {
        attempted.add(name);
        result.realCachePriming.attempts++;
        try {
          const response = await fetch(provider.pullBase + '/' + provider.prefix + '/' + name,
            { redirect:'error', signal:AbortSignal.timeout(2000) });
          if (response.status === 404) result.realCachePriming.early404++;
          await response.body?.cancel();
        } catch { /* The viewer's actual CDN responses determine whether the fault was observed. */ }
      }
      await route.continue();
    });
  }
  if (id !== 'sharer' && (refusePull || cachedMisses)) {
    const expires = new Map();
    // Install interception on both refused comparison arms. The helper-off app has no web source.
    const pullOrigin = labSource?.pullBase ?? 'https://sameend-test-london.b-cdn.net';
    await context.route(pullOrigin + '/**', async (route) => {
      if (refusePull) return route.abort('connectionrefused');
      // Reproduce a viewer's early 404 remaining at the edge for the window measured in London.
      const url = route.request().url();
      if (!expires.has(url)) expires.set(url, Date.now() + 12_000);
      if (Date.now() >= expires.get(url)) return route.continue();
      return route.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } });
    });
  }
  contexts.push(context);
  await context.addInitScript(shape, stopDuringTransfer && id === 'sharer');
  if (fragmentGets && id !== 'sharer') await context.addInitScript(() => {
    let reads = [], omitted = 0;
    window.__sameEndLabFragmentReads = {
      record(hash) {
        if (reads.length < 128) reads.push({hash, at: performance.timeOrigin + performance.now()});
        else omitted++;
      },
      drain() {
        const batch = { reads, omitted };
        reads = []; omitted = 0;
        return batch;
      },
    };
  });
  // Every page in the bench counts as in sight unless --hide says otherwise: a headless page may report itself hidden.
  await context.addInitScript(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (window.__labHidden ? 'hidden' : 'visible') });
    window.__setHidden = (value) => {
      window.__labHidden = value;
      document.dispatchEvent(new Event('visibilitychange'));
    };
  });
  // Chrome on Linux encodes H.264 in software at Baseline profile only, and the app asks for High and checks that
  // it got it. LAB_BASELINE=1 relabels what the encoder returns so the bench can run there. The Mac needs neither shim.
  if (id === 'sharer' && process.env.LAB_BASELINE === '1')
    await context.addInitScript(() => {
      const Native = window.VideoEncoder;
      if (!Native) return;
      window.VideoEncoder = class extends Native {
        constructor(init) {
          let codec = '';
          super({
            error: init.error,
            output: (chunk, metadata) => {
              const d = metadata?.decoderConfig;
              if (d && /^avc1\.[0-9a-f]{6}$/i.test(codec) && d.description) {
                const bytes = new Uint8Array(
                  d.description instanceof ArrayBuffer
                    ? d.description.slice(0)
                    : d.description.buffer.slice(
                        d.description.byteOffset,
                        d.description.byteOffset + d.description.byteLength,
                      ),
                );
                for (let i = 0; i < 3; i++) bytes[1 + i] = parseInt(codec.slice(5 + i * 2, 7 + i * 2), 16);
                metadata = { ...metadata, decoderConfig: { ...d, codec, description: bytes } };
              }
              init.output(chunk, metadata);
            },
          });
          this.__codec = (c) => {
            codec = c;
          };
        }
        configure(config) {
          this.__codec(config.codec);
          return super.configure(config);
        }
      };
      window.VideoEncoder.isConfigSupported = Native.isConfigSupported.bind(Native);
    });
  // Chrome for Testing on Linux has no AAC encoder, so the sharer here shares the picture without its sound.
  if (id === 'sharer' && !withSound)
    await context.addInitScript(() => {
      const native = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getDisplayMedia = async (options) => {
        const stream = await native({ ...options, audio: false });
        for (const track of stream.getAudioTracks()) {
          track.stop();
          stream.removeTrack(track);
        }
        return stream;
      };
    });
  const page = await context.newPage();
  if (checkSound) await page.addInitScript(installToneProbe, {capture: id === 'sharer', path: programmeToneWorkletPath});
  fragmentGets?.attach(page, id);
  if (realWebSource) {
    const traffic = { get: {}, put: {} };
    (result.providerHttp ??= {})[id] = traffic;
    const observe = (request, outcome) => {
      const origin = new URL(request.url()).origin;
      const counters = request.method() === 'GET' && origin === provider.pullBase ? traffic.get
        : request.method() === 'PUT' && origin === provider.uploadOrigin ? traffic.put : null;
      if (counters) counters[outcome] = (counters[outcome] ?? 0) + 1;
    };
    page.on('response', (response) => {
      observe(response.request(), String(response.status()));
      if (response.status() === 404 && response.headers()['cdn-cache']?.toUpperCase() === 'HIT') {
        observe(response.request(), 'cached404');
      }
    });
    page.on('requestfailed', (request) => observe(request, 'failed'));
  }
  pages[id] = page;
  const cdp = await context.newCDPSession(page);
  pageSessions[id] = cdp;
  if (id !== 'sharer' && cpuRate > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuRate });
  if (process.env.LAB_DEBUG && !realWebSource)
    page.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning')
        (result.console ??= []).push(`${id}: ${m.text().slice(0, 200)}`);
    });
  page.on('pageerror', (e) => result.errors.push(`${id}: ${realWebSource ? e.name : String(e.message).slice(0, 200)}`));
  if (pairing) {
    await pairing.attach(page, id, base);
    if (id !== 'sharer') await page.addInitScript(observeFirstMotion);
    const [asset] = await Promise.all([
      page.waitForResponse(response => response.url() === base + 'app.js'),
      page.goto(base),
    ]);
    assert(asset.ok() && createHash('sha256').update(await asset.body()).digest('hex') === bundleSha256,
      'Participant must run the selected player bundle');
  } else {
    await page.goto(base);
  }
  await page.waitForFunction(() => !document.querySelector('#start-chat').disabled, null, { timeout: 30000 });
  await page.evaluate((k) => window.__setUplink(k), kbit);
  if (traceViewerOpening(id)) await page.evaluate(() => window.sameEndPilotTest?.enableTrace?.());
  result.people[id] = { uplinkKbit: kbit || null, samples: [] };
  return page;
}
// This reads only storage created by the disposable browser context. It
// verifies actual bytes because a card arriving is independent of its media.
async function archiveBudget(page) {
  return page.evaluate(async () => {
    const open = indexedDB.open('same-end-kept-pages');
    const db = await new Promise((resolve, reject) => {
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      const get = db.transaction('settings').objectStore('settings').get(1);
      return await new Promise((resolve, reject) => {
        get.onsuccess = () => resolve(get.result);
        get.onerror = () => reject(get.error);
      });
    } finally {
      db.close();
    }
  });
}

async function retainedAssets(page, verify = false, expected = []) {
  return page.evaluate(
    async ({ verify, expected }) => {
      if (!(await indexedDB.databases()).some((db) => db.name === 'same-end-kept-pages')) return [];
      const request = (req) =>
        new Promise((resolve, reject) => {
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
      const db = await request(indexedDB.open('same-end-kept-pages'));
      try {
        const rooms = await request(db.transaction('rooms').objectStore('rooms').getAll());
        const active = rooms.find((room) => room.page && room.page.entries.some((e) => e.kind === 'clip'));
        if (!active) return [];
        const { roomId, entries } = active.page;
        const hashes = expected.length ? expected : [...new Set(entries.flatMap((e) => e.assets ?? []))];
        const objects = await Promise.all(
          hashes.map((hash) => request(db.transaction('bytes').objectStore('bytes').get([roomId, hash]))),
        );
        return Promise.all(
          hashes.map(async (hash, i) => {
            const bytes = objects[i];
            const actual =
              verify && bytes
                ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
                    b.toString(16).padStart(2, '0'),
                  ).join('')
                : null;
            return { hash, bytes: bytes?.byteLength ?? 0, valid: actual === hash };
          }),
        );
      } finally {
        db.close();
      }
    },
    { verify, expected },
  );
}
// Read the actual signed page, without putting its identifiers or hashes in the report.
async function signedPage(page) {
  const room = await page.evaluate(async () => {
    if (!(await indexedDB.databases()).some((db) => db.name === 'same-end-kept-pages')) return null;
    const request = (r) => new Promise((resolve, reject) => {
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const db = await request(indexedDB.open('same-end-kept-pages'));
    try {
      const rooms = await request(db.transaction('rooms').objectStore('rooms').getAll());
      return rooms.find((r) => r.page?.entries.some((e) => e.kind === 'clip')) ?? null;
    } finally { db.close(); }
  });
  if (!room) return null;
  assert(await verifyPageManifest(room.page, room.source), 'Stored page signature must verify');
  return { source: room.source, roomId: room.page.roomId,
    hashes: [...new Set(room.page.entries.flatMap((entry) => entry.assets ?? []))] };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function join(host, id, kbit) {
  const page = await open(id, kbit);
  if (clipsOff)
    await page.evaluate((ids) => {
      for (const id of ids) {
        const e = document.getElementById(id);
        if (e && e.checked) {
          e.checked = false;
          e.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
    }, clipBoxes);
  if (!viewerForwards(Number(id.slice(7)))) {
    await page.locator('#forwarding').evaluate((box) => { box.checked = false; box.dispatchEvent(new Event('change')); });
  }
  await page.fill('#invite-input', await freshInvitation(host));
  await page.click('#join');
  await page.waitForFunction(() => !document.querySelector('#chat-send').disabled, null, { timeout: 30000 });
  if (storageGb) {
    const storage = page.locator('#kept-page-controls');
    await storage.getByText('Storage on this device', { exact: true }).click();
    await storage.getByRole('spinbutton', { name: 'Limit in GB' }).fill(String(storageGb));
    await storage.getByRole('button', { name: 'Save limit', exact: true }).click();
    const deadline = Date.now() + 10000;
    const expected = Math.round(storageGb * 1e9);
    let budget;
    do {
      budget = await archiveBudget(page);
      if (budget?.budget === expected) break;
      await wait(500);
    } while (Date.now() < deadline);
    assert.equal(budget?.budget, expected, 'Kept-page budget was saved');
  }
  joinedAt[id] = Date.now();
}
try {
  browserServer = await chromium.launchServer({
    // Headless Chromium otherwise captures a near-silent track that still decodes as AAC.
    ...(withSound ? {ignoreDefaultArgs: ['--mute-audio']} : {}),
    host: '127.0.0.1',
    env: Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(WEB_SOURCE_|BUNNY_)/.test(key))),
    executablePath,
    headless: process.env.LAB_HEADFUL !== '1',
    args: [
      `--auto-select-tab-capture-source-by-title=${title}`,
      '--use-mock-keychain',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      '--allow-loopback-in-peer-connection',
      '--disable-features=WebRtcHideLocalIpsWithMdns',
    ],
  });
  browser = await chromium.connect(browserServer.wsEndpoint());
  result.browser = browser.version();
  processSession = await browser.newBrowserCDPSession();
  const host = await open('sharer', sharerKbit);
  if (viewerCount > 3) await host.locator('#entry-undertaking').check();
  await host.click('#start-chat');
  await host.waitForFunction(() => !!document.querySelector('#invite-output').value);
  const lateCount = late ? Number(late[1]) : 0,
    ids = Array.from({ length: viewerCount }, (_, i) => 'viewer-' + (i + 1));
  const kbitFor = (i) => viewerKbit[Math.min(i, viewerKbit.length - 1)] || 0;
  for (const [i, id] of ids.entries()) if (i < viewerCount - lateCount) await join(host, id, kbitFor(i));
  // The writing, captions and stills are switched off: this bench is about the picture.
  await host.evaluate(() => {
    for (const id of [
      'transcript-opt-in',
      'commentary-opt-in',
      'clip-caption-opt-in',
      'clip-still-opt-in',
      'clip-audio-opt-in',
    ]) {
      const e = document.getElementById(id);
      if (e) {
        e.checked = false;
        e.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
  });
  const source = await contexts[0].newPage();
  await source.setContent(
    `<!doctype html><title>${title}</title><canvas width="640" height="360"></canvas><button>Start tone</button><script>document.querySelector('button').onclick=async()=>{const a=new AudioContext(),o=a.createOscillator(),g=a.createGain();g.gain.value=.02;o.connect(g).connect(a.destination);o.start();await a.resume();window.tone=a};let n=0,c=document.querySelector('canvas').getContext('2d');setInterval(()=>{c.fillStyle='#194737';c.fillRect(0,0,640,360);for(let i=0;i<40;i++){c.fillStyle='hsl('+((n*3+i*31)%360)+',80%,55%)';c.fillRect((n*7+i*53)%640,(n*3+i*29)%360,60,40)}c.fillStyle='#fff';c.font='48px sans-serif';c.fillText(String(n++),20,60)},33)</script>`,
  );
  await source.bringToFront();
  if (withSound) {
    await source.click('button');
    await source.waitForFunction(() => window.tone?.state === 'running');
  }
  await host.bringToFront();
  if (pairing) {
    // A failed click or missing first publication counts as a playback attempt when the matrix resumes.
    await mkdir(out, { recursive: true });
    await writeFile(path(out, `programme-start-attempted-${name}.json`),
      JSON.stringify({ name, seed: arg('pair-seed') }) + '\n', { flag: 'wx' });
  }
  await host.click('#moments-start');
  await host.waitForFunction(() => window.sameEndPilotTest?.edgeStream?.()?.published > 0, null, {
    timeout: 90000,
  });
  const publicationMs = pairing ? performance.now() : undefined;
  const began = Date.now();
  pictureBeganMs = began;
  // Same host epoch used by the original transfer trace: the first observed publication from the sharer.
  if (pairing) {
    result.pictureBeganEpochMs = pictureBeganMs;
    result.pairingTimingProblems = timingProblems;
    await capturePairingClocks(publicationMs);
  }
  result.pictureBeganAfterJoinMs = Object.fromEntries(
    Object.entries(joinedAt).map(([id, at]) => [id, began - at]),
  );
  for (const id of Object.keys(joinedAt)) joinedAt[id] = began; // viewers already in the room count from when the picture began
  let soundProbe;
  let lateDone = !late,
    cutOn = false,
    hideOn = false,
    left = false;
  for (let second = 0; second < seconds; second++) {
    const tick = began + (second + 1) * 1000;
    if (checkSound && !soundProbe) {
      const proof = await host.evaluate(() => window.__labProgrammeTone);
      assert(proof && !proof.error, 'Shared tab sound probe failed. ' + (proof?.error ?? 'Probe missing'));
      if (proof.windows.length === 4) {
        result.sound = {programmeTone: {version: 1, frequencyHz: 440, capture: proof.windows, viewers: {}}};
        soundProbe = observeViewerSound(result.sound);
      } else assert(second < 5, 'Shared tab lacks four consecutive 100 ms windows of 440 Hz programme tone');
    }
    if (!lateDone && second >= Number(late[2])) {
      lateDone = true;
      for (const [i, id] of ids.entries()) if (i >= viewerCount - lateCount) await join(host, id, kbitFor(i));
    }
    if (cut) {
      const inside = second >= Number(cut[2]) && second < Number(cut[3]);
      if (inside !== cutOn) {
        cutOn = inside;
        const usual = cut[1] === 'sharer' ? sharerKbit : kbitFor(ids.indexOf(cut[1]));
        await pages[cut[1]]?.evaluate((k) => window.__setUplink(k), inside ? 1 : usual);
      }
    }
    if (hide) {
      const inside = second >= Number(hide[2]) && second < Number(hide[3]);
      if (inside !== hideOn) {
        hideOn = inside;
        await pages[hide[1]]?.evaluate((v) => window.__setHidden(v), inside);
      }
    }
    for (const [id, choice] of Object.entries(press))
      await pages[id]?.evaluate((c) => {
        const card = document.getElementById('room-live-break');
        if (card && !card.hidden) document.getElementById('room-live-break-' + c)?.click();
      }, choice);
    if (leave && !left && second >= Number(leave[2])) {
      left = true;
      await pages[leave[1]]?.context().close();
      delete pages[leave[1]];
    }
    if (second % 5 === 0) await processes(second);
    await Promise.all(
      Object.entries(pages).map(async ([id, page]) => {
        try {
          const person = result.people[id];
          const { verifiedBatch, openingTransfers, firstMotion, ...s } = await page.evaluate(sample, {
            captureFirstMotion: paired && id !== 'sharer' && !person.firstMotion,
            captureOpening: !person.startup, traceOpening: traceViewerOpening(id),
            lastSample: second === seconds - 1, pictureBeganMs,
          });
          if (firstMotion) person.firstMotion = firstMotion;
          if (openingTransfers) person.openingTransfers = openingTransfers;
          if (verifiedBatch) fragmentGets?.verified(id, verifiedBatch);
          if (s.opening?.startReason) person.startup = { second, ...s.opening };
          if (second % 5 === 0) {
            const heap = await pageSessions[id].send('Runtime.getHeapUsage');
            s.jsHeapBytes = heap.usedSize;
            s.embedderHeapBytes = heap.embedderHeapUsedSize;
          }
          person.samples.push({ second, ...s });
        } catch (error) {
          result.errors.push(id + ' sample ' + second + ' ' + error.name);
        }
      }),
    );
    lastSampleMs = Date.now();
    // Provider events after the timed capture cannot supply evidence for a fault.
    if (second === seconds - 1 && result.providerHttp) result.providerHttp = structuredClone(result.providerHttp);
    soundProbe?.sample(second, pages, result.people);
    await wait(Math.max(0, tick - Date.now()));
  }
  result.resource = resource;
  if (pairing) {
    try { result.pairing = await pairing.receipt(); }
    catch (error) { timingProblems.push('Room identity: ' + error.message); }
    await Promise.all(Object.entries(pages).filter(([role]) => role !== 'sharer').map(async ([role, page]) => {
      try {
        result.people[role].firstMotion ??= await page.evaluate(firstMotionResult);
      } catch (error) {
        timingProblems.push(role + ' first moving-picture measurement failed: ' + error.message);
      }
    }));
  }
  const viewer = pages['viewer-1'];
  const activeViewers = ids.filter((id) => pages[id]);
  if (checkSound) {
    assert(viewer && soundProbe, 'Missing viewer or shared tab audio evidence');
    await soundProbe.finish(activeViewers);
  }
  let beforeSource, beforeViewer, connectionsAtStop;
  async function connections() {
    return Object.fromEntries(await Promise.all(Object.entries(pages).map(async ([id, page]) => {
      const stats = await page.evaluate(() => window.sameEndPilotTest.snapshot().peerStats);
      return [id, {created: stats.pcCreated, active: stats.activePC}];
    })));
  }
  if (checkRetention) {
    assert(viewer, 'Retention check requires viewer-1 to remain present until stop');
    beforeSource = await signedPage(host);
    beforeViewer = await signedPage(viewer);
    assert(beforeSource?.hashes.length, 'The source must have signed media references before stop');
    assert(beforeViewer && beforeViewer.source === beforeSource.source && beforeViewer.roomId === beforeSource.roomId,
      'Viewer 1 must have the source signed page before stop');
    const sourceRefs = new Set(beforeSource.hashes);
    const shared = beforeViewer.hashes.filter((hash) => sourceRefs.has(hash));
    assert(shared.length, 'Viewer 1 must have source-signed media references before stop');
    const during = await retainedAssets(viewer, true, shared);
    beforeViewer = { count: shared.length, missing: during.filter((part) => !part.bytes).length };
    assert(beforeViewer.missing > 0, 'At least one source-signed asset must be missing on viewer 1 before stop');
    connectionsAtStop = await connections();
  }
  if (stopDuringTransfer) {
    await host.evaluate(() => new Promise((resolve, reject) => {
      const timer = setTimeout(() => { delete window.__stopDuringTransfer; reject(Error('No live object opened at stop')); }, 12000);
      window.__stopDuringTransfer = () => {
        delete window.__stopDuringTransfer;
        clearTimeout(timer);
        setTimeout(() => { document.querySelector('#moments-stop-global').click(); resolve(); }, 0);
      };
    }));
    result.stoppedDuringTransfer = true;
  } else await host.locator('#moments-stop-global').click();
  await Promise.all(
    Object.values(pages).map((p) =>
      p.locator('#room-live-player').waitFor({ state: 'hidden', timeout: 25000 }),
    ),
  );
  result.playerRetired = true;
  if (storageGb) {
    const available = await retainedAssets(host);
    const sourceBytes = available.reduce((sum, part) => sum + part.bytes, 0);
    const budget = Math.round(storageGb * 1e9);
    assert(sourceBytes > budget, 'The sharer must offer more signed media than the viewer can retain');
    let peakUsed = 0;
    for (let i = 0; i < 12; i++) {
      const settings = await archiveBudget(viewer);
      assert.equal(settings.budget, budget);
      assert(settings.used <= budget, 'Automatic kept-page copies must fit the saved budget');
      peakUsed = Math.max(peakUsed, settings.used);
      await wait(1000);
    }
    result.retentionBudget = { budget, sourceBytes, peakUsed };
  }
  if (checkRetention) {
    const started = Date.now();
    const source = await signedPage(host);
    assert(source?.hashes.length, 'The source must retain signed media references after stop');
    assert(beforeSource.hashes.every((hash) => source.hashes.includes(hash)),
      'The source signed page must still reference the pre-stop assets');
    const sourceAssets = await retainedAssets(host, true, source.hashes);
    assert(sourceAssets.length === source.hashes.length && sourceAssets.every((part) => part.valid),
      'The source must hold bytes matching every signed asset reference');
    result.retention = { expected: source.hashes.length, missingBeforeStop: beforeViewer.missing,
      preStopReferences: beforeViewer.count, viewers: {} };
    const deadline = Date.now() + 90000;
    let pending = activeViewers;
    do {
      await Promise.all(pending.map(async (id) => {
        const page = await signedPage(pages[id]);
        const refs = new Set(page?.hashes ?? []);
        const matchingPage = page?.source === source.source && page?.roomId === source.roomId;
        const referenced = matchingPage ? source.hashes.filter((hash) => refs.has(hash)).length : 0;
        const assets = matchingPage ? await retainedAssets(pages[id], true, source.hashes) : [];
        const valid = assets.filter((part) => part.valid);
        result.retention.viewers[id] = { referenced, verified: valid.length,
          bytes: valid.reduce((sum, part) => sum + part.bytes, 0), elapsedMs: Date.now() - started };
      }));
      pending = activeViewers.filter((id) => {
        const v = result.retention.viewers[id];
        return v.referenced !== source.hashes.length || v.verified !== source.hashes.length;
      });
      if (pending.length && Date.now() < deadline) await wait(2000);
    } while (pending.length && Date.now() < deadline);
    result.retention.elapsedMs = Date.now() - started;
    assert(!pending.length, `Retention timed out after ${result.retention.elapsedMs} ms: ${pending.map((id) => {
      const v = result.retention.viewers[id];
      return `${id} references ${v.referenced}/${source.hashes.length}, verified ${v.verified}/${source.hashes.length}`;
    }).join('; ')}`);

    result.retention.connectionsAtStop = connectionsAtStop;
    result.retention.connectionsAfterCopy = await connections();
    if (stopDuringTransfer) assert.deepEqual(result.retention.connectionsAfterCopy, connectionsAtStop,
      'Ending a live transfer must preserve established room connections');

    // Observe the host disappear from each still-connected viewer before using a new same-origin
    // page in that viewer's context. This tests durable storage, not a live page's in-memory copy.
    const peersBefore = Object.fromEntries(await Promise.all(activeViewers.map(async (id) =>
      [id, await pages[id].evaluate(() => window.sameEndPilotTest.snapshot().peers)])));
    assert(activeViewers.every((id) => peersBefore[id] > 0), 'Each viewer must observe the host before departure');
    await host.locator('#leave').click();
    await host.locator('#session-panel').waitFor({ state: 'hidden' });
    await Promise.all(activeViewers.map(async (id) => {
      await pages[id].waitForFunction((before) => window.sameEndPilotTest?.snapshot().peers < before,
        peersBefore[id], { timeout: 25000 });
      const reader = await pages[id].context().newPage();
      try {
        await reader.goto(base);
        const page = await signedPage(reader);
        const refs = new Set(page?.hashes ?? []);
        const matchingPage = page?.source === source.source && page?.roomId === source.roomId;
        const referenced = matchingPage ? source.hashes.filter((hash) => refs.has(hash)).length : 0;
        const assets = matchingPage ? await retainedAssets(reader, true, source.hashes) : [];
        const verified = assets.filter((part) => part.valid).length;
        Object.assign(result.retention.viewers[id], { referencedAfterDeparture: referenced,
          verifiedAfterDeparture: verified, departureElapsedMs: Date.now() - started });
        assert(referenced === source.hashes.length && verified === source.hashes.length,
          `${id} after departure: references ${referenced}/${source.hashes.length}, verified ${verified}/${source.hashes.length}`);
      } finally { await reader.close(); }
    }));
    const primary = result.retention.viewers['viewer-1'];
    Object.assign(result.retention, { verified: primary.verified, bytes: primary.bytes,
      verifiedAfterDeparture: primary.verifiedAfterDeparture, departureElapsedMs: Date.now() - started });
  }
  if (timingProblems.length) throw new Error(timingProblems.join(' '));
} catch (e) {
  result.failure = String(e?.message ?? e)
    .split('\n')[0]
    .slice(0, 300);
  process.exitCode = 1;
  if (process.env.LAB_DEBUG)
    console.error(
      await pages.sharer
        ?.evaluate(() =>
          [...document.querySelectorAll('[role=status],[aria-live],.small')]
            .map((e) => e.textContent.trim())
            .filter(Boolean)
            .slice(0, 30)
            .join(' | '),
        )
        .catch(() => ''),
      result.console?.slice(-15),
    );
} finally {
  try {
    await closeBrowser();
  } finally {
    if (webStore) {
      webStore.server.close();
      webStore.server.closeAllConnections();
    }
    const stopped = new Promise((ok) => server.server.close(ok));
    server.server.closeAllConnections();
    await stopped;
  }
}

// What each viewer saw, from the samples.
const summary = {};
for (const [id, person] of Object.entries(result.people)) {
  if (id === 'sharer' || !person.samples.length) continue;
  const s = person.samples,
    first = s.findIndex((x) => !x.paused && x.frames > 0),
    joinSecond = s[0].second;
  let stalls = 0,
    stalled = 0,
    inStall = false;
  for (let i = Math.max(0, first); i < s.length; i++) {
    const x = s[i],
      prior = s[i - 1];
    const stuck = !!prior && x.frames === prior.frames && x.time <= prior.time + 0.05;
    if (stuck) {
      stalled++;
      if (!inStall) stalls++;
    }
    inStall = stuck;
  }
  const lastSample = s[s.length - 1],
    total = lastSample.fromHost + lastSample.fromViewers + lastSample.fromWeb;
  summary[id] = {
    joinedAtSecond: joinSecond,
    secondsToPicture: first < 0 ? null : s[first].second - joinSecond,
    stalls: first < 0 ? null : stalls,
    secondsStalled: first < 0 ? null : stalled,
    highestRung: Math.max(...s.map((x) => x.rung ?? 0)),
    finalRung: lastSample.rung,
    fromSharerPercent: total ? Math.round((100 * lastSample.fromHost) / total) : null,
    megabytes: +(total / 1e6).toFixed(2),
    peakStorageBytes: Math.max(...s.map((x) => x.storageBytes ?? 0)),
    peakJsHeapBytes: Math.max(...s.map((x) => x.jsHeapBytes ?? 0)),
    framesDropped: lastSample.droppedFrames,
    decodedAudioBytes: lastSample.decodedAudio,
    buttonStates: [...new Set(s.map((x) => x.state))],
    toldSlow: s.some((x) => x.advice === 'lower-quality'),
    // What the viewer was offered: seconds with the choice on screen, seconds on sound or words, seconds out of sight,
    // stops that came without a warning, and seconds with the picture stopped and nothing on screen to say why.
    secondsChoosing: s.filter((x) => x.card).length,
    secondsOnBreak: s.filter((x) => (x.breakMode === 'sound' || x.breakMode === 'words') && !x.away).length,
    secondsAway: s.filter((x) => x.away).length,
    secondsReturnOffered: s.filter((x) => x.returnOffered).length,
    secondsWarned: s.filter((x) => x.warned).length,
    surpriseStops: lastSample.surpriseStops,
    cards: [...new Set(s.map((x) => x.card).filter(Boolean))],
    networkPaused: s.some((x) => x.networkPaused),
    framesDecoded: lastSample.frames,
  };
}
const sharer = result.people.sharer?.samples ?? [];
result.summary = summary;
result.sharer = {
  fragments: sharer.at(-1)?.published ?? 0,
  megabytesSent: +((sharer.at(-1)?.uplinkSent ?? 0) / 1e6).toFixed(2),
  secondsToPicture: sharer.find((x) => !x.paused && x.frames > 0)?.second ?? null,
  decodedFrames: sharer.at(-1)?.frames ?? 0,
  playerInViewport: sharer.some((x) => x.panel?.shown && x.panel.top >= 0 && x.panel.top < x.panel.window[1]),
};
await mkdir(out, { recursive: true });
if (webStore) result.webStore = { puts: webStore.puts, putBytes: webStore.putBytes, gets: webStore.gets, getBytes: webStore.getBytes, misses: webStore.misses, lagMs: webSourceLagMs };
if (fragmentGets && lastSampleMs !== undefined) result.fragmentHttp = fragmentGets.summary(pictureBeganMs, lastSampleMs, result.people);
const resultPath = path(out, `stream-lab-${name}.json`);
const writePath = pairing ? resultPath + '.part-' + process.pid : resultPath;
await writeFile(writePath, JSON.stringify(result) + '\n');
if (pairing) await rename(writePath, resultPath);

const esc = (s) =>
  String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const colour = { none: '#c9ced6', filling: '#d39a2c', slow: '#c0582b', ready: '#2f8a4e' };
function strip(id, person) {
  const s = person.samples,
    w = 760,
    h = 120,
    pad = 36,
    x = (sec) => pad + ((w - pad - 8) * sec) / Math.max(1, seconds),
    maxAhead = Math.max(20, ...s.map((v) => v.ahead)),
    y = (v) => h - 22 - ((h - 34) * v) / maxAhead;
  const bars = s
    .map(
      (v) =>
        `<rect x="${x(v.second).toFixed(1)}" y="${h - 20}" width="${((w - pad - 8) / seconds + 0.5).toFixed(1)}" height="8" fill="${v.paused && v.overlay ? '#b3261e' : (colour[v.state] ?? '#c9ced6')}"/>`,
    )
    .join('');
  const line = `<polyline fill="none" stroke="#1f6feb" stroke-width="2" points="${s.map((v) => x(v.second).toFixed(1) + ',' + y(v.ahead).toFixed(1)).join(' ')}"/>`;
  const rungs = s
    .filter((v, i) => i && v.rung !== s[i - 1].rung && v.rung)
    .map(
      (v) =>
        `<line x1="${x(v.second)}" x2="${x(v.second)}" y1="10" y2="${h - 22}" stroke="#7a3db8" stroke-dasharray="3 3"/><text x="${x(v.second) + 3}" y="20" font-size="10" fill="#7a3db8">D${v.rung}</text>`,
    )
    .join('');
  return `<svg viewBox="0 0 ${w} ${h}" width="${w}" role="img" aria-label="${esc(id)}: seconds buffered over time"><line x1="${pad}" y1="${h - 22}" x2="${w - 8}" y2="${h - 22}" stroke="#333"/>
    <text x="${pad - 4}" y="${y(maxAhead) + 4}" text-anchor="end" font-size="10">${Math.round(maxAhead)}s</text><text x="${pad - 4}" y="${h - 22}" text-anchor="end" font-size="10">0</text>
    ${[0, 0.25, 0.5, 0.75, 1].map((f) => `<text x="${x(seconds * f)}" y="${h - 1}" text-anchor="middle" font-size="10">${Math.round(seconds * f)}s</text>`).join('')}${line}${rungs}${bars}</svg>`;
}
const html = `<!doctype html><html lang="en-GB"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Stream lab: ${esc(name)}</title>
<style>body{font:15px/1.45 system-ui,sans-serif;margin:24px auto;max-width:820px;padding:0 16px;color:#1b1f24}h1{font-size:21px}h2{font-size:16px;margin:22px 0 4px}table{border-collapse:collapse;width:100%}
th,td{text-align:left;padding:5px 8px;border-bottom:1px solid #dde2e8;font-size:13px}.note{background:#f4f6f9;padding:10px 14px;border-left:4px solid #1f6feb}.key span{display:inline-block;width:12px;height:12px;margin:0 4px 0 12px;vertical-align:-1px}</style>
<h1>Stream lab: ${esc(name)}</h1>
<p class="note">Real Chrome pages running the built app on one computer (${esc(result.browser)}). ${result.limits.map(esc).join('. ')}.</p>
<p>${viewerCount} viewers, ${seconds} seconds. Viewer CPU slowdown ${cpuRate}×. Sharer upload ${sharerKbit ? sharerKbit + ' kbit/s' : 'not capped'}; viewer upload ${viewerKbit.some(Boolean) ? viewerKbit.join(', ') + ' kbit/s' : 'not capped'}${late ? `; ${late[1]} joined at ${late[2]} s` : ''}${cut ? `; ${cut[1]} upload cut from ${cut[2]} to ${cut[3]} s` : ''}${leave ? `; ${leave[1]} left at ${leave[2]} s` : ''}${clipsOff ? `; viewers joined with automatic posts set to ${clipsMode}` : ''}.
Sharer made ${result.sharer.fragments} fragments and sent ${result.sharer.megabytesSent} MB in all.</p>
${result.fragmentHttp ? `<p>${result.fragmentHttp.verifiedCoverageComplete ? `For the first ${Math.min(result.fragmentHttp.mediaObjects, 10)} identified programme fragments, the numbers of viewers that downloaded and verified the bytes were as follows. ${result.fragmentHttp.firstTenMediaByVerifiedViewers.map((count, viewers) => `${count} with ${viewers} distinct viewer${viewers === 1 ? '' : 's'}`).join(' · ')}.` : 'The captured uploads and verified downloads could not be fully reconciled per fragment.'} ${result.fragmentHttp.unclassifiedObjects ? `${result.fragmentHttp.unclassifiedObjects} uploads had an unknown fragment type.` : ''}</p>` : ''}
${result.failure ? `<p><b>The run did not finish:</b> ${esc(result.failure)}</p>` : ''}
<table><tr><th>Viewer</th><th>Seconds to picture</th><th>Stalls</th><th>Seconds stalled</th><th>Highest rung</th><th>From the sharer</th><th>Received</th><th>Told picture is slow</th></tr>
${Object.entries(summary)
  .map(
    ([id, v]) =>
      `<tr><td>${esc(id)}${v.joinedAtSecond ? ` (joined at ${v.joinedAtSecond} s)` : ''}</td><td>${v.secondsToPicture ?? 'never'}</td><td>${v.stalls ?? '–'}</td><td>${v.secondsStalled ?? '–'}</td><td>D${v.highestRung}</td><td>${v.fromSharerPercent ?? '–'}%</td><td>${v.megabytes} MB</td><td>${v.toldSlow ? 'yes' : 'no'}</td></tr>`,
  )
  .join('')}</table>
<h2>Each viewer, second by second</h2>
<p class="key">Line: seconds buffered ahead. Bar: play button <span style="background:${colour.none}"></span>none <span style="background:${colour.filling}"></span>filling <span style="background:${colour.slow}"></span>slow <span style="background:${colour.ready}"></span>ready <span style="background:#b3261e"></span>paused with the pop-up showing. Dashed line: change of delay rung.</p>
${Object.entries(result.people)
  .filter(([id]) => id !== 'sharer')
  .map(([id, p]) => `<h2>${esc(id)}</h2>${p.samples.length ? strip(id, p) : '<p>No samples.</p>'}`)
  .join('')}
${result.errors.length ? `<h2>Page errors</h2><pre>${esc(result.errors.join('\n'))}</pre>` : ''}</html>`;
await writeFile(path(out, `stream-lab-${name}.html`), html);
console.log(
  JSON.stringify({ name, failure: result.failure ?? null, sharer: result.sharer, summary,
    ...(result.fragmentHttp && { firstTenMediaByVerifiedViewers: result.fragmentHttp.firstTenMediaByVerifiedViewers,
      verifiedCoverageComplete: result.fragmentHttp.verifiedCoverageComplete,
      fragmentHttpCounterComparison: result.fragmentHttp.counterComparison,
      unclassifiedFragmentObjects: result.fragmentHttp.unclassifiedObjects,
      omittedFragmentHttpCompletions: result.fragmentHttp.omittedCompletions }) }, null, 1),
);

// Browser and HTTP server have exited. Do not keep Playwright's client transport alive.
process.exit(process.exitCode ?? 0);

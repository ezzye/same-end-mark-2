// Run on a disposable test node. Supply one JSON line on stdin containing
// {inviteUrl, durationSeconds}; the invitation is never written to output.
import {createInterface} from 'node:readline';
import {chromium} from 'playwright-core';

const input = createInterface({input: process.stdin, crlfDelay: Infinity});
let line;
for await (const item of input) {
  line = item;
  break;
}
let config;
try {
  config = JSON.parse(line);
} catch {
  throw new Error('Expected a private configuration line on stdin.');
}
const duration = Number(config.durationSeconds ?? 60);
if (
  typeof config.inviteUrl !== 'string' ||
  !Number.isFinite(duration) ||
  duration < 10 ||
  duration > 1800
)
  throw new Error('Invalid test configuration.');
const siteUrl = config.siteUrl || 'http://127.0.0.1:4180/';
const site = new URL(siteUrl);
if (
  site.protocol !== 'https:' &&
  !(site.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(site.hostname))
)
  throw new Error('Test site must use HTTPS or loopback.');
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome-stable',
  headless: true,
  args: [
    '--autoplay-policy=no-user-gesture-required',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
  ],
});
const report = {
  joined: false,
  framesFirst: null,
  framesLast: null,
  frameAdvanceSamples: 0,
  audioSignalPeak: 0,
  audioPositiveSamples: 0,
  audioToneDb: null,
  receivedObjects: 0,
  objectsServed: 0,
  bytesSent: 0,
  bytesReceived: 0,
  routeTypes: [],
  routePairs: [],
  errorCount: 0,
  samples: 0,
  stableSamples: 0,
  stableFrameAdvanceSamples: 0,
  stableAudioSamples: 0,
  maxMissingVideoSamples: 0,
  maxMissingAudioSamples: 0,
  cacheBytesMax: 0,
  jsHeapBytesMax: 0,
  unexpectedHttpRequests: 0,
  rejoined: false,
  postRejoinFrameAdvanceSamples: 0,
  postRejoinAudioPositiveSamples: 0,
  middleFrameAdvanceSamples: 0,
  middleAudioPositiveSamples: 0,
};
let missingVideo = 0,
  missingAudio = 0;
report.browserVersion = browser.version();
report.intervals = [];
report.waitingEvents = 0;
report.startupSeconds = null;
report.rejoinRecoverySeconds = null;
let phase = 'opening';
try {
  const page = await browser.newPage({viewport: {width: 1280, height: 800}});
  page.on('request', (request) => {
    try {
      const u = new URL(request.url());
      if (
        ['http:', 'https:'].includes(u.protocol) &&
        (u.origin !== site.origin ||
          !['/', '/app.js', '/api/config', '/api/rooms', '/api/socket-ticket'].includes(u.pathname))
      )
        report.unexpectedHttpRequests++;
    } catch {
      report.unexpectedHttpRequests++;
    }
  });
  await page.goto(siteUrl, {waitUntil: 'domcontentloaded', timeout: 30000});
  phase = 'joining';
  const joinStarted = Date.now();
  if (config.publicUi) {
    await page.locator('#invite-input').fill(config.inviteUrl);
    await page.locator('#join').click();
    await page.waitForSelector('#viewer-panel:not(.hidden)', {timeout: 30000});
    await page.locator('#play').click();
    await page.evaluate(async () => {
      window.__pilotAttachAudio = async () => {
        const player = document.querySelector('#player');
        if (window.__pilotAudioProbe?.player !== player) {
          if (window.__pilotAudioProbe) await window.__pilotAudioProbe.audio.close();
          const audio = new AudioContext();
          const analyser = audio.createAnalyser();
          analyser.fftSize = 2048;
          analyser.smoothingTimeConstant = 0;
          const src = audio.createMediaElementSource(player);
          src.connect(analyser);
          analyser.connect(audio.destination);
          window.__pilotAudioProbe = {audio, analyser, player};
          window.__pilotWaitingEvents ??= 0;
          player.addEventListener('waiting', () => window.__pilotWaitingEvents++);
        }
        await window.__pilotAudioProbe.audio.resume();
      };
      await window.__pilotAttachAudio();
    });
  } else {
    await page.waitForFunction(() => Boolean(window.sameEndPilotTest), null, {timeout: 30000});
    await page.evaluate(
      (invite) => window.sameEndPilotTest.join(invite, {forwarding: true}),
      config.inviteUrl,
    );
  }
  phase = 'sampling';
  const started = Date.now();
  let deadline = null,
    nextProgress = started + 60000,
    previous = null,
    rejoinStarted = null;
  while (true) {
    if (
      config.publicUi &&
      config.rejoin &&
      !report.rejoined &&
      Date.now() - started >= duration * 500
    ) {
      phase = 'rejoining';
      rejoinStarted = Date.now();
      previous = null;
      await page.locator('#leave').click();
      await page.locator('#invite-input').fill(config.inviteUrl);
      await page.locator('#join').click();
      await page.waitForSelector('#viewer-panel:not(.hidden)', {timeout: 30000});
      await page.locator('#play').click();
      await page.evaluate(() => window.__pilotAttachAudio());
      report.rejoined = true;
      report.framesLast = null;
      phase = 'sampling';
    }
    const s = await page.evaluate((publicUi) => {
      if (!publicUi) return window.sameEndPilotTest.snapshot();
      const s = JSON.parse(document.querySelector('#diagnostics').textContent),
        player = document.querySelector('#player'),
        probe = window.__pilotAudioProbe;
      const data = new Float32Array(probe.analyser.fftSize);
      probe.analyser.getFloatTimeDomainData(data);
      s.audioSignalPeak = Math.max(...data.map(Math.abs));
      const bins = new Float32Array(probe.analyser.frequencyBinCount);
      probe.analyser.getFloatFrequencyData(bins);
      s.audioToneDb = bins[Math.round((440 * probe.analyser.fftSize) / probe.audio.sampleRate)];
      s.presentedFrames = player.getVideoPlaybackQuality().totalVideoFrames;
      s.playhead = player.currentTime;
      s.waitingEvents = window.__pilotWaitingEvents;
      s.jsHeapBytes = performance.memory?.usedJSHeapSize;
      return s;
    }, Boolean(config.publicUi));
    const now = Date.now();
    deadline ??= now + duration * 1000;
    if (config.publicUi) {
      const dt = previous ? (now - previous.time) / 1000 : null;
      const video = Boolean(
        previous &&
          Number.isFinite(s.presentedFrames) &&
          s.presentedFrames - previous.frames >= 5 * dt &&
          Number.isFinite(s.playhead) &&
          s.playhead - previous.playhead >= 0.7 * dt,
      );
      const audio =
        Number.isFinite(s.audioSignalPeak) &&
        s.audioSignalPeak > 0.001 &&
        Number.isFinite(s.audioToneDb) &&
        s.audioToneDb > -60;
      const healthy = video && audio;
      const transition =
        report.rejoined && rejoinStarted !== null && report.rejoinRecoverySeconds === null;
      if (healthy && report.startupSeconds === null)
        report.startupSeconds = (now - joinStarted) / 1000;
      if (healthy && transition) report.rejoinRecoverySeconds = (now - rejoinStarted) / 1000;
      report.intervals.push({
        elapsedSeconds: (now - started) / 1000,
        durationSeconds: dt,
        phase: transition
          ? 'rejoin-transition'
          : report.startupSeconds === null
            ? 'startup'
            : 'steady',
        frames: Number.isFinite(s.presentedFrames) ? s.presentedFrames : null,
        playhead: Number.isFinite(s.playhead) ? s.playhead : null,
        audioPeak: Number.isFinite(s.audioSignalPeak) ? s.audioSignalPeak : null,
        toneDb: Number.isFinite(s.audioToneDb) ? s.audioToneDb : null,
        video,
        audio,
        healthy,
        waitingEvents: s.waitingEvents,
      });
      report.waitingEvents = s.waitingEvents;
      previous = {time: now, frames: s.presentedFrames, playhead: s.playhead};
    }
    report.joined ||= Boolean(s.joined);
    report.samples++;
    const middle = Date.now() - started >= duration * 400 && Date.now() - started <= duration * 700;
    const advancing =
      Number.isFinite(s.presentedFrames) &&
      report.framesLast !== null &&
      s.presentedFrames > report.framesLast;
    if (Date.now() - started >= 30000) {
      report.stableSamples++;
      if (advancing) {
        report.stableFrameAdvanceSamples++;
        missingVideo = 0;
      } else {
        missingVideo++;
        report.maxMissingVideoSamples = Math.max(report.maxMissingVideoSamples, missingVideo);
      }
      if (s.audioSignalPeak > 0) {
        report.stableAudioSamples++;
        missingAudio = 0;
      } else {
        missingAudio++;
        report.maxMissingAudioSamples = Math.max(report.maxMissingAudioSamples, missingAudio);
      }
    }
    if (Number.isFinite(s.presentedFrames)) {
      report.framesFirst ??= s.presentedFrames;
      if (report.framesLast !== null && s.presentedFrames > report.framesLast) {
        report.frameAdvanceSamples++;
        if (report.rejoined) report.postRejoinFrameAdvanceSamples++;
        if (middle) report.middleFrameAdvanceSamples++;
      }
      report.framesLast = s.presentedFrames;
    }
    if (Number.isFinite(s.audioSignalPeak)) {
      report.audioSignalPeak = Math.max(report.audioSignalPeak, s.audioSignalPeak);
      if (s.audioSignalPeak > 0) {
        report.audioPositiveSamples++;
        if (report.rejoined) report.postRejoinAudioPositiveSamples++;
        if (middle) report.middleAudioPositiveSamples++;
      }
    }
    if (Number.isFinite(s.audioToneDb))
      report.audioToneDb =
        report.audioToneDb === null ? s.audioToneDb : Math.max(report.audioToneDb, s.audioToneDb);
    if (Number.isFinite(s.receivedObjects))
      report.receivedObjects = Math.max(report.receivedObjects, s.receivedObjects);
    if (Number.isFinite(s.peerStats?.objectsServed))
      report.objectsServed = Math.max(report.objectsServed, s.peerStats.objectsServed);
    if (Number.isFinite(s.peerStats?.cacheBytes))
      report.cacheBytesMax = Math.max(report.cacheBytesMax, s.peerStats.cacheBytes);
    if (Number.isFinite(s.peerStats?.bytesSent))
      report.bytesSent = Math.max(report.bytesSent, s.peerStats.bytesSent);
    if (Number.isFinite(s.peerStats?.bytesReceived))
      report.bytesReceived = Math.max(report.bytesReceived, s.peerStats.bytesReceived);
    if (Number.isFinite(s.jsHeapBytes))
      report.jsHeapBytesMax = Math.max(report.jsHeapBytesMax, s.jsHeapBytes);
    report.errorCount = Math.max(report.errorCount, Array.isArray(s.errors) ? s.errors.length : 0);
    if (Array.isArray(s.peerEvents))
      report.peerEvents = s.peerEvents
        .filter(
          (x) =>
            typeof x === 'string' &&
            /^(new|connecting|connected|disconnected|failed|closed|other)(:(closed|duplicate control|control closed|control error|failed|offer failed|signalling failed|transfer failed|slot unavailable|unexpected ack|unexpected generation|bad frame|slot closed|object unavailable|peer timeout|other))?$/.test(
              x,
            ),
        )
        .slice(-32);
    if (s.lastControlError === 'Control request rejected')
      report.lastControlError = s.lastControlError;
    const knownErrors = [
      'Signal from an unknown participant',
      'The room connection closed',
      'No peer currently has the required video. Rejoin live if the source is running.',
      'The source session changed. Rejoin with a new invitation.',
      'Live source metadata expired. Waiting for a fresh source.',
      'Media Source Extensions are unavailable.',
      'Source signature rejected',
      'peer timeout',
      'peer closed',
      'invalid signal',
      'invalid candidate',
    ];
    report.errorKinds = (Array.isArray(s.errors) ? s.errors : []).map((e) =>
      knownErrors.includes(e) ? e : 'other',
    );
    for (const route of Array.isArray(s.routes) ? s.routes : [])
      for (const kind of ['host', 'srflx', 'relay'])
        if (
          typeof route === 'string' &&
          route.toLowerCase().split('/').includes(kind) &&
          !report.routeTypes.includes(kind)
        )
          report.routeTypes.push(kind);
    for (const route of Array.isArray(s.routes) ? s.routes : [])
      if (
        typeof route === 'string' &&
        /^(host|srflx|prflx|relay)\/(host|srflx|prflx|relay)$/i.test(route) &&
        !report.routePairs.includes(route.toLowerCase())
      )
        report.routePairs.push(route.toLowerCase());
    if (duration >= 1800 && Date.now() >= nextProgress) {
      console.log(
        'PROGRESS ' +
          JSON.stringify({
            elapsedSeconds: Math.floor((Date.now() - started) / 1000),
            stableSamples: report.stableSamples,
            stableFrameAdvanceSamples: report.stableFrameAdvanceSamples,
            stableAudioSamples: report.stableAudioSamples,
            maxMissingVideoSamples: report.maxMissingVideoSamples,
            maxMissingAudioSamples: report.maxMissingAudioSamples,
            cacheBytesMax: report.cacheBytesMax,
            objectsServed: report.objectsServed,
            errorCount: report.errorCount,
          }),
      );
      nextProgress += 60000;
    }
    if (Date.now() >= deadline) break;
    await new Promise((resolve) =>
      setTimeout(resolve, Math.min(2000, Math.max(1, deadline - Date.now()))),
    );
  }
  phase = 'leaving';
  if (config.publicUi) await page.locator('#leave').click();
  else await page.evaluate(() => window.sameEndPilotTest.leave());
  console.log(JSON.stringify(report));
} catch (error) {
  // Exceptions can contain invite URLs, addresses or SDP. Keep reports clean.
  console.log(
    JSON.stringify({
      ...report,
      failed: true,
      phase,
      errorType: ['TimeoutError', 'TypeError', 'Error'].includes(error?.name)
        ? error.name
        : 'other',
    }),
  );
  process.exitCode = 1;
} finally {
  await browser.close();
}

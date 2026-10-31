// Cancellation and failure of the real blank-frame encoder preparation.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import http from 'node:http';
import assert from 'node:assert/strict';
const bundle = await build({
  entryPoints: ['src/media-source.ts'],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  globalName: 'PublisherProbe',
  write: false,
});
const server = http.createServer((req, res) => {
  res.setHeader('Content-Type', req.url === '/bundle.js' ? 'text/javascript' : 'text/html');
  res.end(
    req.url === '/bundle.js' ? bundle.outputFiles[0].text : '<script src="/bundle.js"></script>',
  );
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
let browser, chrome;
const contexts = [];
const bounded = (p, label, ms = 10000) => {
  let timer;
  return Promise.race([
    p,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error(label + ' timed out')), ms);
    }),
  ]).finally(() => clearTimeout(timer));
};
try {
  chrome = await chromium.launchServer({channel: 'chrome', headless: true});
  browser = await chromium.connect(chrome.wsEndpoint());
  for (const mode of process.env.PREP_CASE
    ? process.env.PREP_CASE === 'unsupported'
      ? []
      : [process.env.PREP_CASE]
    : ['abort', 'timeout', 'failure']) {
    const context = await browser.newContext();
    contexts.push(context);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const result = await page.evaluate(async (mode) => {
      const originalFlush = VideoEncoder.prototype.flush,
        originalClose = VideoEncoder.prototype.close,
        NativeProcessor = window.MediaStreamTrackProcessor;
      let held = 0,
        closed = 0,
        processors = 0,
        release,
        unhandled = 0,
        delivered = 0,
        states = [];
      window.addEventListener('unhandledrejection', () => unhandled++);
      if (NativeProcessor)
        window.MediaStreamTrackProcessor = class extends NativeProcessor {
          constructor(...args) {
            processors++;
            super(...args);
          }
        };
      VideoEncoder.prototype.close = function () {
        closed++;
        return originalClose.call(this);
      };
      VideoEncoder.prototype.flush = function () {
        held++;
        if (mode === 'failure') return Promise.reject(Error('injected encoder flush failure'));
        const encoder = this;
        return new Promise((resolve, reject) => {
          release = () => {
            try {
              originalFlush.call(encoder).then(resolve, reject);
            } catch (error) {
              reject(error);
            }
          };
        });
      };
      const canvas = document.createElement('canvas');
      const stream = canvas.captureStream();
      const audioContext = new AudioContext(),
        destination = audioContext.createMediaStreamDestination();
      stream.addTrack(destination.stream.getAudioTracks()[0]);
      const abort = new AbortController();
      const pending = PublisherProbe.startPublisher(stream, {
        signal: abort.signal,
        width: 320,
        height: 180,
        frameRate: 20,
        videoBitrate: 300000,
        audioBitrate: 64000,
        onObject: async () => {
          delivered++;
        },
        onState: (state, detail) => states.push({state, detail}),
      }).then(
        () => ({outcome: 'resolved'}),
        (e) => ({outcome: e.name, message: e.message}),
      );
      for (let i = 0; i < 1500 && !held; i++) await new Promise((r) => setTimeout(r, 10));
      if (!held) throw Error('encoder flush not reached');
      if (mode === 'abort') abort.abort();
      const settled = await Promise.race([
        pending,
        new Promise((r) => setTimeout(() => r({outcome: 'pending'}), 18000)),
      ]);
      await new Promise((r) => setTimeout(r, 100));
      const before = {
        delivered,
        processors,
        closed,
        tracks: stream.getTracks().map((t) => t.readyState),
      };
      release?.();
      for (let i = 0; i < 300 && closed === 0; i++) await new Promise((r) => setTimeout(r, 10));
      await new Promise((r) => setTimeout(r, 100));
      const after = {
        delivered,
        processors,
        closed,
        unhandled,
        tracks: stream.getTracks().map((t) => t.readyState),
      };
      stream.getTracks().forEach((t) => t.stop());
      await audioContext.close();
      return {...settled, held, before, after, states};
    }, mode);
    assert.equal(result.held, 1, mode + ' missed intended flush');
    assert.equal(result.outcome, mode === 'abort' ? 'AbortError' : 'Error');
    if (mode === 'timeout') assert.match(result.message, /timed out/);
    if (mode === 'failure') assert.match(result.message, /injected encoder flush failure/);
    assert.equal(result.before.delivered, 0);
    assert.equal(result.after.delivered, 0);
    assert(result.before.closed > 0, 'preparation encoder remains open while flush is held');
    assert.equal(result.before.processors, 0);
    assert.equal(result.after.processors, 0);
    assert(result.before.tracks.every((s) => s === 'live'));
    assert(result.after.tracks.every((s) => s === 'live'));
    assert(result.after.closed > 0, 'preparation encoder not closed after late release');
    assert.equal(result.after.unhandled, 0);
    assert(!result.states.some((s) => s.state === 'encoding'));
    assert.deepEqual(errors, []);
    console.log(
      mode,
      JSON.stringify({
        outcome: result.outcome,
        flushHeld: result.held,
        objects: result.after.delivered,
        trackProcessors: result.after.processors,
        closedWhileHeld: result.before.closed > 0,
        encoderClosedAfterRelease: result.after.closed > 0,
        callerTracksLive: true,
      }),
    );
    await bounded(context.close(), 'context cleanup');
  }
  if (!process.env.PREP_CASE || process.env.PREP_CASE === 'unsupported') {
    const context = await browser.newContext();
    contexts.push(context);
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const result = await page.evaluate(async () => {
      let preparing = false,
        constructed = 0,
        delivered = 0;
      const Native = window.VideoEncoder,
        check = Native.isConfigSupported.bind(Native);
      window.VideoEncoder = class extends Native {
        constructor(init) {
          super(init);
          constructed++;
        }
        static isConfigSupported(config) {
          return preparing ? Promise.resolve({supported: false, config}) : check(config);
        }
      };
      const stream = document.createElement('canvas').captureStream(),
        audio = new AudioContext(),
        destination = audio.createMediaStreamDestination();
      stream.addTrack(destination.stream.getAudioTracks()[0]);
      const outcome = await PublisherProbe.startPublisher(stream, {
        signal: new AbortController().signal,
        width: 320,
        height: 180,
        frameRate: 20,
        videoBitrate: 300000,
        onObject: async () => {
          delivered++;
        },
        onState: (state, detail) => {
          if (state === 'starting' && detail === 'Preparing the live video encoder')
            preparing = true;
        },
      }).then(
        () => ({name: 'resolved'}),
        (e) => ({name: e.name, message: e.message}),
      );
      const tracks = stream.getTracks().map((t) => t.readyState);
      stream.getTracks().forEach((t) => t.stop());
      await audio.close();
      return {...outcome, constructed, delivered, tracks};
    });
    assert.equal(result.name, 'Error');
    assert.match(result.message, /cannot prepare the pilot H.264 encoder/i);
    assert.equal(result.constructed, 0);
    assert.equal(result.delivered, 0);
    assert(result.tracks.every((s) => s === 'live'));
    console.log(
      'unsupported',
      JSON.stringify({
        outcome: result.name,
        clearMessage: true,
        encoderConstructed: false,
        callerTracksLive: true,
      }),
    );
    await bounded(context.close(), 'context cleanup');
  }
} finally {
  try {
    await bounded(Promise.all(contexts.map((c) => c.close())), 'context cleanup');
  } finally {
    try {
      if (browser) await bounded(browser.close(), 'browser cleanup');
    } finally {
      try {
        if (chrome)
          await bounded(chrome.close(), 'Chrome cleanup').catch(async (e) => {
            await chrome.kill();
            throw e;
          });
      } finally {
        await new Promise((r) => server.close(r));
      }
    }
  }
}

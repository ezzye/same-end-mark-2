// Delayed live (not preparation) video/audio capability after cancellation.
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
let chrome, browser;
const contexts = [];
const bounded = (p, label, ms = 10000) => {
  let timer;
  return Promise.race([
    p,
    new Promise((_, reject) => (timer = setTimeout(() => reject(Error(label + ' timed out')), ms))),
  ]).finally(() => clearTimeout(timer));
};
try {
  chrome = await chromium.launchServer({
    channel: 'chrome',
    headless: true,
    args: ['--autoplay-policy=no-user-gesture-required'],
  });
  browser = await chromium.connect(chrome.wsEndpoint());
  for (const mode of process.env.LIVE_CASE ? [process.env.LIVE_CASE] : ['video', 'audio']) {
    const context = await browser.newContext();
    contexts.push(context);
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const result = await page.evaluate(async (mode) => {
      let live = false,
        held = 0,
        release,
        delivered = 0,
        unhandled = 0;
      const counts = {video: {created: 0, closed: 0}, audio: {created: 0, closed: 0}};
      window.addEventListener('unhandledrejection', () => unhandled++);
      function wrap(Native, kind) {
        const check = Native.isConfigSupported.bind(Native);
        return class extends Native {
          constructor(init) {
            super(init);
            counts[kind].created++;
          }
          close() {
            counts[kind].closed++;
            return super.close();
          }
          static isConfigSupported(config) {
            if (kind === mode && live && !held) {
              held++;
              return new Promise((resolve, reject) => {
                release = () => check(config).then(resolve, reject);
              });
            }
            return check(config);
          }
        };
      }
      window.VideoEncoder = wrap(window.VideoEncoder, 'video');
      window.AudioEncoder = wrap(window.AudioEncoder, 'audio');
      const canvas = document.createElement('canvas'),
        ctx = canvas.getContext('2d');
      let n = 0;
      const timer = setInterval(() => {
        ctx.fillStyle = `rgb(${n++ % 255},0,0)`;
        ctx.fillRect(0, 0, 320, 180);
      }, 30);
      const stream = canvas.captureStream(20);
      const audio = new AudioContext(),
        dest = audio.createMediaStreamDestination(),
        osc = audio.createOscillator();
      osc.connect(dest);
      osc.start();
      await audio.resume();
      stream.addTrack(dest.stream.getAudioTracks()[0]);
      const controller = new AbortController();
      const pending = PublisherProbe.startPublisher(stream, {
        signal: controller.signal,
        width: 320,
        height: 180,
        frameRate: 20,
        videoBitrate: 300000,
        audioBitrate: 64000,
        onObject: async () => {
          delivered++;
        },
        onState: (s, d) => {
          if (s === 'starting' && d === 'Checking captured audio and video') live = true;
        },
      }).then(
        () => ({outcome: 'resolved'}),
        (e) => ({outcome: e.name, message: e.message}),
      );
      for (let i = 0; i < 1500 && !held; i++) await new Promise((r) => setTimeout(r, 10));
      if (!held) throw Error('live ' + mode + ' capability not reached');
      controller.abort();
      const settled = await Promise.race([
        pending,
        new Promise((r) => setTimeout(() => r({outcome: 'pending'}), 1500)),
      ]);
      await new Promise((r) => setTimeout(r, 200));
      const before = {...counts[mode], delivered};
      release();
      await new Promise((r) => setTimeout(r, 2000));
      const after = {
        ...counts[mode],
        delivered,
        unhandled,
        tracks: stream.getTracks().map((t) => t.readyState),
      };
      clearInterval(timer);
      osc.stop();
      stream.getTracks().forEach((t) => t.stop());
      await audio.close();
      return {...settled, held, before, after};
    }, mode);
    console.log(mode, JSON.stringify(result));
    assert.equal(result.outcome, 'AbortError');
    assert.equal(
      result.after.created,
      result.before.created,
      'live ' + mode + ' encoder constructed after cancellation',
    );
    assert.equal(
      result.after.created - result.after.closed,
      0,
      'live ' + mode + ' encoder remains open',
    );
    assert.equal(result.after.delivered, 0);
    assert.equal(result.after.unhandled, 0);
    assert(result.after.tracks.every((x) => x === 'live'));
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

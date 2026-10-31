// Synthetic synchronous AAC priming decoder-construction failure.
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
let chrome, browser, context;
const bound = (p, label, ms = 12000) => {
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
  context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const result = await bound(
    page.evaluate(async () => {
      const Native = window.AudioEncoder;
      let created = 0,
        closed = 0,
        delivered = 0,
        decoderAttempts = 0,
        unhandled = 0;
      const states = [];
      window.addEventListener('unhandledrejection', () => unhandled++);
      window.AudioEncoder = class extends Native {
        constructor(init) {
          super(init);
          created++;
        }
        close() {
          closed++;
          return super.close();
        }
      };
      window.AudioDecoder = class {
        constructor() {
          decoderAttempts++;
          throw Error('synthetic decoder construction failure');
        }
      };
      const canvas = document.createElement('canvas'),
        ctx = canvas.getContext('2d');
      let n = 0;
      const draw = setInterval(() => {
        ctx.fillStyle = `rgb(${n++ % 255},0,0)`;
        ctx.fillRect(0, 0, 320, 180);
      }, 30);
      const stream = canvas.captureStream(20),
        audio = new AudioContext(),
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
        onState: (s, d) => states.push({s, d}),
      });
      const outcome = await pending.then(
        () => ({name: 'resolved'}),
        (e) => ({name: e.name, message: e.message}),
      );
      await new Promise((r) => setTimeout(r, 250));
      const result = {
        ...outcome,
        created,
        closed,
        decoderAttempts,
        delivered,
        unhandled,
        tracks: stream.getTracks().map((t) => t.readyState),
        states,
      };
      clearInterval(draw);
      osc.stop();
      stream.getTracks().forEach((t) => t.stop());
      await audio.close();
      return result;
    }),
    'fault execution',
    20000,
  );
  console.log(JSON.stringify(result));
  assert.equal(result.name, 'Error');
  assert.match(result.message, /synthetic decoder construction failure/);
  assert.equal(result.decoderAttempts, 1);
  assert.equal(result.created, 1);
  assert.equal(result.closed, 1, 'priming encoder must close when decoder constructor throws');
  assert.equal(result.delivered, 0);
  assert.equal(result.unhandled, 0);
  assert(result.tracks.every((x) => x === 'live'));
  assert(!result.states.some((x) => x.s === 'encoding'));
} finally {
  try {
    if (context) await bound(context.close(), 'context cleanup');
  } finally {
    try {
      if (browser) await bound(browser.close(), 'browser cleanup');
    } finally {
      try {
        if (chrome)
          await bound(chrome.close(), 'Chrome cleanup').catch(async (e) => {
            await chrome.kill();
            throw e;
          });
      } finally {
        await new Promise((r) => server.close(r));
      }
    }
  }
}

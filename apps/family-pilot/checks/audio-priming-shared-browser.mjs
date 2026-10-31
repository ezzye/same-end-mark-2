// Two synthetic publishers share an AAC priming probe; cancelling one must not cancel the other.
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
const bound = (p, label, ms = 10000) => {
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
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const result = await page.evaluate(async () => {
    const Native = window.AudioEncoder,
      check = Native.isConfigSupported.bind(Native);
    let held = 0,
      release,
      checks = 0,
      closed = 0,
      unhandled = 0;
    window.addEventListener('unhandledrejection', () => unhandled++);
    window.AudioEncoder = class extends Native {
      static isConfigSupported(config) {
        checks++;
        return check(config);
      }
      close() {
        closed++;
        return super.close();
      }
      flush() {
        if (!held) {
          held++;
          return new Promise((resolve, reject) => {
            release = () => {
              try {
                super.flush().then(resolve, reject);
              } catch (e) {
                reject(e);
              }
            };
          });
        }
        return super.flush();
      }
    };
    const canvas = document.createElement('canvas'),
      ctx = canvas.getContext('2d');
    let n = 0;
    const timer = setInterval(() => {
      ctx.fillStyle = `rgb(${n++ % 255},0,0)`;
      ctx.fillRect(0, 0, 320, 180);
    }, 30);
    const audio = new AudioContext(),
      osc = audio.createOscillator();
    osc.start();
    await audio.resume();
    const streams = [],
      controllers = [],
      objects = [0, 0];
    const start = (i) => {
      const dest = audio.createMediaStreamDestination();
      osc.connect(dest);
      const stream = canvas.captureStream(20);
      stream.addTrack(dest.stream.getAudioTracks()[0]);
      streams.push(stream);
      const controller = new AbortController();
      controllers.push(controller);
      return PublisherProbe.startPublisher(stream, {
        signal: controller.signal,
        width: 320,
        height: 180,
        frameRate: 20,
        videoBitrate: 300000,
        audioBitrate: 64000,
        onObject: async () => {
          objects[i]++;
        },
        onState: () => {},
      }).then(
        (p) => ({publisher: p}),
        (e) => ({error: e.name}),
      );
    };
    const first = start(0);
    for (let i = 0; i < 1500 && !held; i++) await new Promise((r) => setTimeout(r, 10));
    if (!held) throw Error('priming flush not reached');
    const second = start(1);
    for (let i = 0; i < 500 && checks < 2; i++) await new Promise((r) => setTimeout(r, 10));
    if (checks < 2) throw Error('second audio capability not reached');
    controllers[0].abort();
    const one = await Promise.race([
      first,
      new Promise((r) => setTimeout(() => r({error: 'pending'}), 1200)),
    ]);
    const closedBeforeRelease = closed;
    release();
    const two = await Promise.race([
      second,
      new Promise((r) => setTimeout(() => r({error: 'pending'}), 12000)),
    ]);
    if (two.publisher) await two.publisher.stop();
    await new Promise((r) => setTimeout(r, 100));
    const result = {
      first: one.error,
      second: two.publisher ? 'started' : two.error,
      checks,
      held,
      closedBeforeRelease,
      objects,
      unhandled,
    };
    clearInterval(timer);
    osc.stop();
    for (const stream of streams) stream.getTracks().forEach((t) => t.stop());
    await audio.close();
    return result;
  });
  console.log(JSON.stringify(result));
  assert.equal(result.first, 'AbortError');
  assert.equal(result.second, 'started');
  assert.equal(result.held, 1);
  assert.equal(
    result.closedBeforeRelease,
    0,
    'shared probe was closed when only one publisher cancelled',
  );
  assert.equal(result.objects[0], 0);
  assert(result.objects[1] > 0);
  assert.equal(result.unhandled, 0);
  assert.deepEqual(errors, []);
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

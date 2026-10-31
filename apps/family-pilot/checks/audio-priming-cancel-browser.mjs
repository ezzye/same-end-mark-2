// Bounded AAC priming cleanup when its temporary native flush stalls.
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
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const result = await page.evaluate(async (mode) => {
    const NativeEncoder = window.AudioEncoder,
      NativeDecoder = window.AudioDecoder;
    let held = 0,
      release,
      delivered = 0,
      unhandled = 0;
    const counts = {encoder: {created: 0, closed: 0}, decoder: {created: 0, closed: 0}};
    window.addEventListener('unhandledrejection', () => unhandled++);
    window.AudioEncoder = class extends NativeEncoder {
      constructor(init) {
        super(init);
        counts.encoder.created++;
      }
      close() {
        counts.encoder.closed++;
        return super.close();
      }
      flush() {
        if (mode === 'encoder' && !held) {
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
    window.AudioDecoder = class extends NativeDecoder {
      constructor(init) {
        super(init);
        counts.decoder.created++;
      }
      close() {
        counts.decoder.closed++;
        return super.close();
      }
      flush() {
        if (mode === 'decoder' && !held) {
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
      onState: () => {},
    }).then(
      () => ({outcome: 'resolved'}),
      (e) => ({outcome: e.name, message: e.message}),
    );
    for (let i = 0; i < 1500 && !held; i++) await new Promise((r) => setTimeout(r, 10));
    if (!held) throw Error('priming flush not reached');
    controller.abort();
    const settled = await Promise.race([
      pending,
      new Promise((r) => setTimeout(() => r({outcome: 'pending'}), 1500)),
    ]);
    await new Promise((r) => setTimeout(r, 11000));
    const whileHeld = {
      encoder: {...counts.encoder},
      decoder: {...counts.decoder},
      delivered,
      unhandled,
    };
    release();
    await new Promise((r) => setTimeout(r, 300));
    let retry = 'not-run';
    if (
      whileHeld.encoder.created === whileHeld.encoder.closed &&
      whileHeld.decoder.created === whileHeld.decoder.closed
    ) {
      const retryController = new AbortController(),
        retryDest = audio.createMediaStreamDestination(),
        retryStream = canvas.captureStream(20);
      osc.connect(retryDest);
      retryStream.addTrack(retryDest.stream.getAudioTracks()[0]);
      let retryObjects = 0;
      const next = PublisherProbe.startPublisher(retryStream, {
        signal: retryController.signal,
        width: 320,
        height: 180,
        frameRate: 20,
        videoBitrate: 300000,
        audioBitrate: 64000,
        onObject: async () => {
          retryObjects++;
        },
        onState: () => {},
      });
      const outcome = await Promise.race([
        next.then(
          (p) => ({publisher: p}),
          (e) => ({error: e.message}),
        ),
        new Promise((r) => setTimeout(() => r({error: 'retry timeout'}), 12000)),
      ]);
      if (outcome.publisher) {
        retry = retryObjects > 0 ? 'started' : 'no-init';
        await outcome.publisher.stop();
      } else {
        retryController.abort();
        retry = outcome.error;
      }
      retryStream.getTracks().forEach((t) => t.stop());
    }
    clearInterval(timer);
    osc.stop();
    stream.getTracks().forEach((t) => t.stop());
    await audio.close();
    return {...settled, held, whileHeld, retry};
  }, process.env.PRIMING_CASE || 'encoder');
  console.log(JSON.stringify(result));
  assert.equal(result.outcome, 'AbortError');
  assert.equal(result.held, 1);
  assert.equal(
    result.whileHeld.encoder.created,
    result.whileHeld.encoder.closed,
    'priming encoder remains open after 10s',
  );
  assert.equal(
    result.whileHeld.decoder.created,
    result.whileHeld.decoder.closed,
    'priming decoder remains open after 10s',
  );
  assert.equal(result.whileHeld.delivered, 0);
  assert.equal(result.whileHeld.unhandled, 0);
  assert.equal(result.retry, 'started', 'priming failure must not poison a later retry');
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

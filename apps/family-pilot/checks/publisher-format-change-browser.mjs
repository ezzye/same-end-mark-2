// Synthetic audio format-change fault on an isolated local app session.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';
import assert from 'node:assert/strict';
const bundle = (
  await build({
    entryPoints: ['src/app.ts'],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    write: false,
  })
).outputFiles[0].text;
const control = createControlServer({testMode: true, iceServers: []});
const original = control.server.listeners('request')[0];
control.server.removeAllListeners('request');
control.server.on('request', (req, res) => {
  if (req.url === '/app.js') {
    res.writeHead(200, {'Content-Type': 'text/javascript'});
    res.end(bundle);
  } else original(req, res);
});
await new Promise((r) => control.server.listen(0, '127.0.0.1', r));
let browser, context;
try {
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--autoplay-policy=no-user-gesture-required'],
  });
  context = await browser.newContext();
  const page = await context.newPage(),
    pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await page.addInitScript(() => {
    const Native = window.MediaStreamTrackProcessor;
    window.__change = false;
    window.__heads = [];
    const oldSend = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
      try {
        const x = JSON.parse(data);
        if (x.type === 'head') window.__heads.push(x.head);
      } catch {}
      return oldSend.call(this, data);
    };
    window.MediaStreamTrackProcessor = class {
      constructor({track}) {
        if (track.kind !== 'audio') return new Native({track});
        let timer,
          tick = 0;
        this.readable = new ReadableStream({
          start(controller) {
            timer = setInterval(() => {
              const rate = window.__change ? 44100 : 48000,
                frames = rate / 50,
                data = new Float32Array(frames);
              const sample = new AudioData({
                format: 'f32-planar',
                sampleRate: rate,
                numberOfFrames: frames,
                numberOfChannels: 1,
                timestamp: tick++ * 20000,
                data,
              });
              try {
                controller.enqueue(sample);
              } catch {
                sample.close();
                clearInterval(timer);
              }
            }, 20);
          },
          cancel() {
            clearInterval(timer);
          },
        });
      }
    };
  });
  await page.goto(`http://127.0.0.1:${control.server.address().port}/`);
  await page.waitForFunction(() => !!window.sameEndPilotTest);
  await page.evaluate(async () => {
    await window.sameEndPilotTest.createAndPublish();
    window.__tracks = document.querySelector('#preview').srcObject.getTracks();
    window.__change = true;
  });
  await page.waitForFunction(
    () =>
      document
        .querySelector('#message')
        .textContent.includes('Audio parameters must remain constant'),
    null,
    {timeout: 15000},
  );
  const r = await page.evaluate(() => ({
    tracks: window.__tracks.map((t) => t.readyState),
    error: document.querySelector('#message').textContent,
    initCounts: window.__heads.map((h) => h.objects.filter((o) => o.kind === 'init').length),
    configCount: new Set(window.__heads.flatMap((h) => h.objects.map((o) => o.codecConfigId))).size,
    headCount: window.__heads.length,
  }));
  assert(r.tracks.length === 2 && r.tracks.every((t) => t === 'ended'), 'capture tracks stopped');
  assert.match(r.error, /Audio parameters must remain constant/);
  assert(r.headCount > 0);
  assert(r.initCounts.every((n) => n <= 1));
  assert.equal(r.configCount, 1, 'must not mix codec identities in same session');
  assert.deepEqual(pageErrors, []);
  console.log(
    JSON.stringify({
      tracks: r.tracks,
      visibleError: true,
      heads: r.headCount,
      maxInitPerHead: Math.max(...r.initCounts),
      configCount: r.configCount,
    }),
  );
  await page.evaluate(() => window.sameEndPilotTest.leave());
} finally {
  try {
    await context?.close();
  } finally {
    try {
      await browser?.close();
    } finally {
      await control.close();
    }
  }
}

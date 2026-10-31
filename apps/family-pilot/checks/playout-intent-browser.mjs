// Local browser exercise of genuine media-element play/pause events.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import http from 'node:http';
import assert from 'node:assert/strict';
const bundle = await build({
  entryPoints: ['src/playout.ts'],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  globalName: 'PlayoutProbe',
  write: false,
});
const server = http.createServer((req, res) => {
  res.setHeader('Content-Type', req.url === '/bundle.js' ? 'text/javascript' : 'text/html');
  res.end(
    req.url === '/bundle.js' ? bundle.outputFiles[0].text : '<script src="/bundle.js"></script>',
  );
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
let browser, context;
try {
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--autoplay-policy=no-user-gesture-required'],
  });
  context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.name));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const result = await page.evaluate(async () => {
    const canvas = document.createElement('canvas'),
      drawing = canvas.getContext('2d');
    let n = 0;
    const timer = setInterval(() => {
      drawing.fillStyle = `rgb(${n++ % 255},0,0)`;
      drawing.fillRect(0, 0, 300, 150);
    }, 30);
    const video = document.createElement('video');
    video.muted = true;
    document.body.append(video);
    const stream = canvas.captureStream(25);
    video.srcObject = stream;
    const states = [];
    const p = PlayoutProbe.createPlayout({element: video, onState: (s) => states.push(s)});
    await p.play();
    await new Promise((r) => setTimeout(r, 100));
    p.pause();
    await video.play();
    await new Promise((r) => setTimeout(r, 100));
    const resumed = {paused: video.paused, states: [...states]};
    clearInterval(timer);
    stream.getTracks().forEach((t) => t.stop());
    await p.close();
    video.remove();
    const empty = document.createElement('video');
    document.body.append(empty);
    const pendingStates = [];
    const q = PlayoutProbe.createPlayout({element: empty, onState: (s) => pendingStates.push(s)});
    const pending = q.play().catch((e) => e.name);
    await new Promise((r) => setTimeout(r, 50));
    q.pause();
    const rejection = await Promise.race([
      pending,
      new Promise((r) => setTimeout(() => r('pending'), 500)),
    ]);
    const paused = {paused: empty.paused, rejection, states: [...pendingStates]};
    await q.close();
    empty.remove();
    return {resumed, paused};
  });
  assert.equal(result.resumed.paused, false);
  assert.equal(
    result.resumed.states.at(-1),
    'playing',
    'native play must report playing after app pause',
  );
  assert.equal(result.paused.paused, true);
  assert.notEqual(result.paused.rejection, 'pending', 'cancelled play must settle');
  assert.equal(
    result.paused.states.at(-1),
    'paused',
    'pause must not be replaced by a stale play failure',
  );
  assert.deepEqual(errors, []);
  console.log(JSON.stringify(result));
} finally {
  try {
    await context?.close();
  } finally {
    try {
      await browser?.close();
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  }
}

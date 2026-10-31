// A delayed encoder capability result must not resurrect a cancelled preparation.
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
let browser, context;
try {
  browser = await chromium.launch({channel: 'chrome', headless: true});
  context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const result = await page.evaluate(async () => {
    const Native = window.VideoEncoder,
      check = Native.isConfigSupported.bind(Native);
    let preparing = false,
      held = 0,
      created = 0,
      closed = 0,
      delivered = 0,
      release,
      unhandled = 0;
    window.addEventListener('unhandledrejection', () => unhandled++);
    window.VideoEncoder = class extends Native {
      constructor(init) {
        super(init);
        created++;
      }
      close() {
        closed++;
        return super.close();
      }
      static isConfigSupported(config) {
        if (!preparing) return check(config);
        held++;
        return new Promise((resolve, reject) => {
          release = () => {
            check(config).then(resolve, reject);
          };
        });
      }
    };
    const stream = document.createElement('canvas').captureStream(),
      audio = new AudioContext(),
      destination = audio.createMediaStreamDestination();
    stream.addTrack(destination.stream.getAudioTracks()[0]);
    const controller = new AbortController();
    const pending = PublisherProbe.startPublisher(stream, {
      signal: controller.signal,
      width: 320,
      height: 180,
      frameRate: 20,
      videoBitrate: 300000,
      onObject: async () => {
        delivered++;
      },
      onState: (s, d) => {
        if (s === 'starting' && d === 'Preparing the live video encoder') preparing = true;
      },
    }).then(
      () => ({outcome: 'resolved'}),
      (e) => ({outcome: e.name, message: e.message}),
    );
    for (let i = 0; i < 1500 && !held; i++) await new Promise((r) => setTimeout(r, 10));
    if (!held) throw Error('held capability not reached');
    controller.abort();
    const settled = await Promise.race([
      pending,
      new Promise((r) => setTimeout(() => r({outcome: 'pending'}), 1200)),
    ]);
    const before = {
      created,
      closed,
      delivered,
      tracks: stream.getTracks().map((t) => t.readyState),
    };
    release();
    await new Promise((r) => setTimeout(r, 1500));
    const after = {
      created,
      closed,
      delivered,
      unhandled,
      tracks: stream.getTracks().map((t) => t.readyState),
    };
    stream.getTracks().forEach((t) => t.stop());
    await audio.close();
    return {...settled, held, before, after};
  });
  console.log(JSON.stringify(result));
  assert.equal(result.outcome, 'AbortError');
  assert.equal(result.before.created, 0);
  assert.equal(result.after.created, 0, 'encoder constructed after cancellation');
  assert.equal(result.after.delivered, 0);
  assert.equal(result.after.unhandled, 0);
  assert(result.after.tracks.every((x) => x === 'live'));
} finally {
  try {
    await context?.close();
  } finally {
    try {
      await browser?.close();
    } finally {
      await new Promise((r) => server.close(r));
    }
  }
}

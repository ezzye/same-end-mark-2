// Run from apps/family-pilot with Chrome and ffmpeg installed.
// node checks/auto-fragment-load-browser.mjs <output-dir> [1,4,7] [original,swarm] [repetitions]
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const out = resolve(process.argv[2] || '.local/auto-fragment-load'),
  counts = (process.argv[3] || '1,4,7').split(',').map(Number),
  modes = (process.argv[4] || 'original,swarm').split(','),
  repeat = Number(process.argv[5] || 2);
const types = ['video', 'audio'];
assert(
  counts.every((n) => Number.isInteger(n) && n >= 1 && n <= 7) &&
    modes.every((m) => ['original', 'swarm'].includes(m)) &&
    Number.isInteger(repeat) &&
    repeat > 0,
);
const hostRate = 64000,
  helperRate = Number(process.env.HELPER_RATE || 64000);
mkdirSync(out, { recursive: true });
const ff = (...args) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args]);
const video = join(out, 'pattern.mp4'),
  audio = join(out, 'tone.m4a');
ff(
  '-f',
  'lavfi',
  '-i',
  'testsrc2=size=256x144:rate=20',
  '-f',
  'lavfi',
  '-i',
  'sine=frequency=440:sample_rate=48000',
  '-t',
  '4',
  '-c:v',
  'libx264',
  '-profile:v',
  'baseline',
  '-pix_fmt',
  'yuv420p',
  '-g',
  '20',
  '-keyint_min',
  '20',
  '-sc_threshold',
  '0',
  '-b:v',
  '256k',
  '-c:a',
  'aac',
  '-b:a',
  '192k',
  '-movflags',
  'empty_moov+default_base_moof+frag_keyframe',
  video,
);
ff(
  '-f',
  'lavfi',
  '-i',
  'anoisesrc=color=pink:seed=43:sample_rate=48000',
  '-ac',
  '2',
  '-t',
  '4',
  '-c:a',
  'aac',
  '-b:a',
  '320k',
  '-movflags',
  '+faststart',
  audio,
);
const b = readFileSync(video),
  s = readFileSync(audio),
  offsets = [0];
for (let i = 0; i < b.length;) {
  const n = b.readUInt32BE(i);
  assert(n >= 8 && i + n <= b.length);
  if (b.toString('ascii', i + 4, i + 8) === 'moof') offsets.push(i);
  i += n;
}
assert.equal(offsets.length, 5);
const parts = offsets.map((x, i) => b.subarray(x, offsets[i + 1] ?? b.length).toString('base64'));
const digest = (b) => createHash('sha256').update(b).digest('hex'),
  hashes = { video: digest(b), audio: digest(s) };
const bundle = (
  await build({
    entryPoints: ['checks/auto-fragment-load-fixture.ts'],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    write: false,
  })
).outputFiles[0].text;
const server = createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end('<!doctype html><title>Local scaling test</title>');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: [
    '--autoplay-policy=no-user-gesture-required',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
  ],
});
const result = {
  bundleSha256: digest(bundle),
  types,
  revision: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  browser: browser.version(),
  hostRate,
  helperRate,
  bytes: { video: b.length, audio: s.length },
  hashes,
  rows: [],
  errors: [],
};
const dump = () => writeFileSync(join(out, 'results.json'), JSON.stringify(result, null, 2));
async function trial(n, mode, rep) {
  const ids = ['host', ...Array.from({ length: n }, (_, i) => 'p' + (i + 1))],
    contexts = [],
    pages = {},
    errors = [];
  try {
    for (const id of ids) {
      const ctx = await browser.newContext();
      contexts.push(ctx);
      const p = await ctx.newPage();
      pages[id] = p;
      p.on('pageerror', (e) => errors.push(String(e)));
      await p.exposeFunction('signalOut', async (to, data) => {
        if (!pages[to]?.isClosed())
          await pages[to]
            .evaluate(([from, data]) => bench.engine.handleSignal(from, data), [id, data])
            .catch((e) => {
              if (!pages[to].isClosed()) errors.push(String(e));
            });
      });
      await p.goto('http://127.0.0.1:' + server.address().port);
      await p.addScriptTag({ content: bundle });
    }
    const key = await pages.host.evaluate(() => makeKey());
    for (const id of ids)
      await pages[id].evaluate((o) => initBench(o), {
        id,
        ids: ids.filter((p) => p !== id),
        key,
        rate: id === 'host' ? hostRate : helperRate,
        swarm: mode === 'swarm',
        forward: true,
      });
    await Promise.all(
      ids.flatMap((id, i) =>
        ids
          .slice(i + 1)
          .map((other) => pages[id].evaluate((peer) => bench.engine.connect(peer, true), other)),
      ),
    );
    await Promise.all(
      ids.map((id) => pages[id].waitForFunction((n) => bench.ready.size === n, n, { timeout: 20000 })),
    );
    const clip = await pages.host.evaluate(([p, s]) => bench.publish(p, s), [parts, s.toString('base64')]);
    const viewers = ids.slice(1);
    const stats = async () =>
      Object.fromEntries(
        await Promise.all(ids.map(async (id) => [id, await pages[id].evaluate(() => bench.stats())])),
      );
    for (const type of types) {
      const waitForOffers = (peers, num) =>
        Promise.all(
          peers.map((p) =>
            pages[p].waitForFunction(
              ([id, num, type]) => (type === 'video' ? bench.clips : bench.audio).available(id) >= num,
              [clip, num, type],
              { timeout: 8000 },
            ),
          ),
        );
      const get = (p) => pages[p].evaluate(([t, id]) => bench.get(t, id), [type, clip]);
      await waitForOffers(viewers, 1);
      const before = await stats(),
        t0 = performance.now(),
        data = await Promise.all(
          viewers.map(async (p) => {
            const v = await get(p);
            return { peer: p, ...v, wallMs: performance.now() - t0 };
          }),
        );
      const after = await stats(),
        checks = await Promise.all(viewers.map((p) => pages[p].evaluate((t) => bench.play(t), type)));
      const gross = (rows, p) => rows[p].reduce((n, x) => n + x.sent, 0);
      const tx = Object.fromEntries(ids.map((p) => [p, gross(after, p) - gross(before, p)]));
      for (const v of data) assert.equal(v.sum, hashes[type]);
      for (const x of checks) {
        assert(x.time >= 0.22);
        if (type === 'video') assert(x.frames > 0);
        else assert(x.audioDecodedBytes > 0);
      }
      result.rows.push({
        n,
        mode,
        rep,
        type,
        wireSent: tx,
        linksBefore: before,
        linksAfter: after,
        data,
        checks,
      });
      dump();
      console.log(
        [
          mode,
          rep,
          n,
          type,
          'ms',
          Math.round(Math.max(...data.map((x) => x.wallMs))),
          'host wire',
          tx.host,
        ].join(' '),
      );
    }
    assert.deepEqual(errors, []);
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
  }
}
try {
  for (let rep = 1; rep <= repeat; rep++)
    for (const n of rep % 2 ? counts : counts.slice().reverse())
      for (const mode of rep % 2 ? modes : modes.slice().reverse()) {
        try {
          await trial(n, mode, rep);
        } catch (e) {
          result.errors.push({ n, mode, rep, error: e.stack });
          dump();
          throw e;
        }
      }
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
}

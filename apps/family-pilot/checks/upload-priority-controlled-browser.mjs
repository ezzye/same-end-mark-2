import { build } from 'esbuild';
import { launchOwnedBrowser } from './owned-browser.mjs';
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
const noHint = process.env.TRIAL_NO_HINT === '1';
const baseline = process.env.BASELINE_SOURCE,
  out = process.env.TRIAL_REPORT,
  chrome = process.env.TRIAL_CHROME,
  version = process.env.TRIAL_CHROME_VERSION;
if (!baseline || !out || !chrome || !version)
  throw Error('Missing trial paths or browser version');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const source =
  "export {createObjectPeerEngine} from './src/peer-engine';export {createSharedSendArbiter} from './src/shared-send-arbiter';";
const bundles = {};
for (const [name, dir] of [
  ['baseline', baseline],
  ['candidate', process.cwd()],
]) {
  const b = await build({
    stdin: { contents: source, resolveDir: dir, loader: 'ts' },
    bundle: true,
    platform: 'browser',
    format: 'iife',
    globalName: 'Engine',
    write: false,
    metafile: true,
  });
  bundles[name] = {
    text: b.outputFiles[0].text,
    sha256: sha(b.outputFiles[0].contents),
    inputs: Object.keys(b.metafile.inputs),
  };
}
const browserHash = sha(await readFile(chrome));
let server, owned, context, audit;
const trials = [],
  errors = [];
try {
  server = createServer((req, res) => {
    if (req.url === '/') {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<!doctype html><title>Local peer trial</title>');
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  owned = await launchOwnedBrowser({
    executablePath: chrome,
    version,
    label: 'upload-priority',
  });
  context = await owned.browser.newContext();
  for (const order of ['routine-first', 'preferred-first'])
    for (const name of ['baseline', 'candidate']) {
      const page = await context.newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`http://127.0.0.1:${server.address().port}/`);
      await page.addScriptTag({ content: bundles[name].text });
      const result = await page.evaluate(
        async ({ order, noHint }) => {
          const wait = (ms) => new Promise((r) => setTimeout(r, ms));
          const until = async (fn, ms = 10000) => {
            const end = performance.now() + ms;
            while (!fn()) {
              if (performance.now() > end) throw Error('condition timeout');
              await wait(10);
            }
          };
          let backlog = 0,
            last = performance.now(),
            anchor;
          const pending = { b: 0, c: 0 },
            events = { overlaps: 0, preferredHints: 0, optionalBytes: 0 };
          const rate = 32768;
          const drain = () => {
            const now = performance.now();
            backlog = Math.max(0, backlog - ((now - last) * rate) / 1000);
            last = now;
          };
          const arb = Engine.createSharedSendArbiter();
          const wrapped = {
            register(ch, peer, kind) {
              if (kind === 'optional' && !anchor) anchor = ch;
              const proxy = {
                get readyState() {
                  return ch.readyState;
                },
                get bufferedAmount() {
                  drain();
                  return ch.bufferedAmount + (ch === anchor ? backlog : 0);
                },
                send(data) {
                  if (kind === 'optional') {
                    drain();
                    backlog +=
                      typeof data === 'string'
                        ? new TextEncoder().encode(data).length
                        : data.byteLength;
                    events.optionalBytes +=
                      typeof data === 'string'
                        ? new TextEncoder().encode(data).length
                        : data.byteLength;
                  }
                  ch.send(data);
                },
              };
              const h = arb.register(proxy, peer, kind);
              return {
                close: () => h.close(),
                trySend: (...x) => h.trySend(...x),
                send(data, current, preferred) {
                  if (kind === 'optional') {
                    pending[peer]++;
                    if (pending.b && pending.c) events.overlaps++;
                    if (preferred) events.preferredHints++;
                  }
                  const p = h.send(data, current, preferred);
                  return p.finally(() => {
                    if (kind === 'optional') pending[peer]--;
                  });
                },
              };
            },
            close: () => arb.close(),
          };
          const engines = {},
            ready = {},
            chat = [];
          const opts = (id) => ({
            selfId: id,
            roomId: 'trial',
            iceServers: [],
            sendSignal: (to, data) => void engines[to].handleSignal(id, data),
            onState() {},
            onDataReady: (peer, v) => {
              if (v) ready[id + peer] = true;
            },
            chatAllowed: () => true,
            onChatMessage: (peer, raw) =>
              chat.push({ id, peer, raw, at: performance.now() }),
            ...(id === 'a'
              ? {
                  sharedSender: wrapped,
                  preferUploadObject: (hash, peer) =>
                    !noHint && peer === 'b' && hash === window.preferredHash,
                }
              : {}),
          });
          try {
            for (const id of ['a', 'b', 'c'])
              engines[id] = Engine.createObjectPeerEngine(
                opts(id),
                'muxed',
                'trial-',
              );
            for (const id of order === 'routine-first'
              ? ['c', 'b']
              : ['b', 'c'])
              await engines.a.connect(id, true);
            await until(() => ready.ab && ready.ac && ready.ba && ready.ca);
            const make = (seed) =>
              Uint8Array.from(
                { length: 65536 },
                (_, i) => (i * 17 + seed * 29) % 251,
              );
            const put = async (seed) =>
              engines.a.put({
                kind: 'media',
                track: 'muxed',
                sequence: seed,
                mediaStartMs: seed * 1000,
                durationMs: 1000,
                mime: 'video/mp4',
                codecConfigId: 'trial',
                bytes: make(seed),
              });
            const pref = await put(1),
              routine = await put(2);
            window.preferredHash = pref.infoHash;
            const start = performance.now();
            const finishes = {};
            const fetch = (id) =>
              engines[id]
                .fetch(id === 'b' ? pref : routine, ['a'])
                .then((bytes) => {
                  const expected = make(id === 'b' ? 1 : 2);
                  let equal = bytes.length === expected.length;
                  for (let i = 0; equal && i < bytes.length; i++)
                    equal = bytes[i] === expected[i];
                  finishes[id] = {
                    elapsedMs: performance.now() - start,
                    bytes: bytes.length,
                    equal,
                    hash: id === 'b' ? pref.sha256 : routine.sha256,
                  };
                });
            const first = order === 'routine-first' ? 'c' : 'b',
              second = first === 'b' ? 'c' : 'b';
            const f1 = fetch(first),
              f2 = fetch(second);
            await until(() => events.overlaps > 0, 8000);
            const chatStart = performance.now();
            const sent = engines.a.sendChat('b', 'controlled-chat');
            await until(
              () => chat.some((x) => x.raw === 'controlled-chat'),
              3000,
            );
            const chatMs =
              chat.find((x) => x.raw === 'controlled-chat').at - chatStart;
            await Promise.all([f1, f2]);
            return {
              order,
              finishes,
              chatSent: sent,
              chatMs,
              events,
              rate,
              descriptors: { preferred: pref.sha256, routine: routine.sha256 },
            };
          } finally {
            for (const e of Object.values(engines)) e.close();
            wrapped.close();
          }
        },
        { order, noHint },
      );
      trials.push({ name, ...result });
      await page.close();
    }
} catch (e) {
  errors.push(e.stack || String(e));
} finally {
  if (context)
    await context.close().catch((e) => errors.push('context ' + e.message));
  if (owned)
    try {
      audit = await owned.close();
      if (!audit.passed) errors.push('browser audit failed');
    } catch (e) {
      errors.push('browser ' + e.message);
    }
  if (server) {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}
const gates = {
  count: trials.length === 4,
  integrity:
    trials.length === 4 &&
    trials.every((t) => t.finishes.b.equal && t.finishes.c.equal),
  completion:
    trials.length === 4 &&
    trials.every(
      (t) => t.finishes.b.elapsedMs < 12000 && t.finishes.c.elapsedMs < 12000,
    ),
  chat:
    trials.length === 4 && trials.every((t) => t.chatSent && t.chatMs < 1000),
  contention: trials.length === 4 && trials.every((t) => t.events.overlaps > 0),
  matching:
    trials.length === 4 &&
    ['routine-first', 'preferred-first'].every((o) => {
      const [a, b] = trials.filter((t) => t.order === o);
      return JSON.stringify(a.descriptors) === JSON.stringify(b.descriptors);
    }),
  candidateHints: trials
    .filter((t) => t.name === 'candidate')
    .every((t) =>
      noHint ? t.events.preferredHints === 0 : t.events.preferredHints > 0,
    ),
  cleanup: !!audit?.passed,
};
const comparisons = ['routine-first', 'preferred-first'].map((order) => {
  const a = trials.find((t) => t.order === order && t.name === 'baseline'),
    b = trials.find((t) => t.order === order && t.name === 'candidate');
  return {
    order,
    improvement:
      a && b ? 1 - b.finishes.b.elapsedMs / a.finishes.b.elapsedMs : null,
  };
});
gates.benefit = comparisons.every(
  (c) =>
    c.improvement !== null &&
    (noHint ? Math.abs(c.improvement) <= 0.25 : c.improvement >= 0.15),
);
const report = {
  noHint,
  scope:
    'Controlled application-side virtual backlog before real RTCDataChannel.send on loopback; no ISP, physical devices, real-world fairness, playback or end-to-end app claim.',
  baselineCommit: execFileSync('git', ['rev-parse', 'HEAD'], {
    encoding: 'utf8',
  }).trim(),
  chrome,
  version,
  browserHash,
  bundles: {
    baseline: bundles.baseline.sha256,
    candidate: bundles.candidate.sha256,
  },
  trials,
  gates,
  comparisons,
  errors,
  audit,
};
await writeFile(out, JSON.stringify(report, null, 2) + '\n', {
  mode: 0o600,
  flag: 'wx',
});
console.log(JSON.stringify({ out, gates, comparisons, errors }));
if (
  errors.length ||
  !Object.entries(gates)
    .filter(([k]) => k !== 'benefit')
    .every(([, v]) => v)
)
  process.exitCode = 1;

// Exercise the room's production scheduler and peer engine. Payloads are deterministic test bytes, not encoded video.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const fragments = 30,
  bytesPerFragment = 80_000,
  leaveAt = 12,
  lateAt = 18;
const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const executablePath = process.env.PILOT_BROWSER ?? (existsSync(macChrome) ? macChrome : undefined);
const peers = new Map(),
  errors = [];
const legacy = process.env.PILOT_STREAM_LEGACY_DIR;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function runtime(directory) {
  const code = `export {createPeerEngine} from './src/peer-engine';
    export {createEdgeStreamRoom} from './src/edge-stream-room';
    export {readStreamingConfig} from './src/streaming-config';
    export {createSourceIdentity} from './src/authority';`;
  const result = await build({
    stdin: { contents: code, resolveDir: directory, loader: 'ts' },
    bundle: true,
    platform: 'browser',
    format: 'iife',
    globalName: 'Stream',
    write: false,
  });
  return result.outputFiles[0].text;
}
const current = await runtime(process.cwd()),
  previous = legacy ? await runtime(resolve(legacy)) : undefined;
const server = createServer((req, res) => {
  if (req.url === '/current.js' || (req.url === '/previous.js' && previous)) {
    res.setHeader('Content-Type', 'text/javascript');
    res.end(req.url === '/current.js' ? current : previous);
    return;
  }
  res.setHeader('Content-Type', 'text/html');
  res.end('<!doctype html><title>Stream transport check</title>');
});
await new Promise((done, fail) => server.once('error', fail).listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;
let browser, browserServer;
async function open(id, publicKey) {
  const context = await browser.newContext(),
    page = await context.newPage();
  peers.set(id, { context, page });
  page.on('pageerror', (e) => errors.push({ id, error: e.name }));
  await page.exposeFunction('signalOut', async (to, data) => {
    const other = peers.get(to);
    if (!other) return;
    try {
      await other.page.evaluate(({ from, data }) => window.engine.handleSignal(from, data), {
        from: id,
        data,
      });
    } catch (error) {
      if (peers.has(to) && peers.has(id)) throw error;
    }
  });
  await page.goto(origin);
  await page.addScriptTag({
    url:
      origin +
      (legacy && id === (process.env.PILOT_STREAM_LEGACY_ROLE ?? 'b') ? '/previous.js' : '/current.js'),
  });
  return page.evaluate(
    async ({ id, publicKey }) => {
      const source = id === 'host' ? await Stream.createSourceIdentity() : undefined,
        forward = () => id !== 'receiver';
      const got = [],
        supplied = [],
        wire = {};
      // Capture only message types and sizes. Data and room keys stay inside the browser.
      const nativeSend = RTCDataChannel.prototype.send;
      RTCDataChannel.prototype.send = function (data) {
        if (typeof data === 'string') {
          try {
            const m = JSON.parse(data),
              key = m.op ?? m.type;
            if (typeof key === 'string') {
              const type = m.head?.capability ?? key;
              const stat = (wire[type] ??= { count: 0, maxBytes: 0, totalBytes: 0 });
              const bytes = new TextEncoder().encode(data).length;
              stat.count++;
              stat.maxBytes = Math.max(stat.maxBytes, bytes);
              stat.totalBytes += bytes;
            }
          } catch {
            /* binary and unrelated chat data */
          }
        }
        return nativeSend.call(this, data);
      };
      let room;
      const config = Stream.readStreamingConfig();
      const engine = Stream.createPeerEngine({
        roomId: 'stream-transport',
        selfId: id,
        iceServers: [],
        chatAllowed: () => true,
        sendSignal: (peer, data) => void window.signalOut(peer, data),
        onState() {},
        canServe: forward,
        canServeHash: (hash, peer) => room.canServe(hash, peer),
        authorizeObject: async (hash, peer) => room.canServe(hash, peer),
        liveControl: {
          allowed: () => true,
          isStreamHash: (hash) => room.canServe(hash),
          maxServing: config.swarm.serveAtOnce,
          preferredReceiver: (peer) => peer !== 'receiver',
          urgent: (hash, peer) => room.urgent?.(hash, peer) === true,
          defer: (hash, peer) => room.defer?.(hash, peer) === true,
          onReady: (peer, up) => room.readyPeer(peer, up),
          onMessage: (peer, m) => room.message(peer, m),
        },
      });
      const transport = {
        ...engine,
        async fetch(d, holders, ...args) {
          const cached = engine.has(d.infoHash);
          const bytes = await engine.fetch(d, holders, ...args);
          if (!cached) supplied.push({ seq: d.sequence, peer: holders[0] });
          return bytes;
        },
      };
      room = Stream.createEdgeStreamRoom({
        roomId: 'stream-transport',
        sourceKey: source?.publicKey ?? publicKey,
        privateKey: source?.privateKey,
        selfId: id,
        engine: transport,
        config,
        device: id === 'receiver' ? 'phone' : 'laptop',
        current: () => true,
        isHost: (peer) => peer === 'host',
        forward,
        openPicture: () => ({
          async append(d, b) {
            const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)), (x) =>
              x.toString(16).padStart(2, '0'),
            ).join('');
            got.push({
              seq: d.sequence,
              hash: digest,
              valid: digest === d.sha256 && b.length === d.lengthBytes,
            });
          },
          setStreamAvailable() {},
          setSuppliers() {},
          setCaughtUp() {},
          snapshot: () => ({ bufferedSeconds: 12, pausedByUser: false }),
          async close() {},
        }),
      });
      Object.assign(window, {
        engine,
        room,
        got,
        supplied,
        wire,
        async publish(seq, bytes) {
          const b = new Uint8Array(bytes);
          for (let i = 0; i < b.length; i++) b[i] = (i * 17 + (i >> 8) + seq * 11) & 255;
          const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)), (x) =>
            x.toString(16).padStart(2, '0'),
          ).join('');
          await room.publish({
            kind: seq ? 'media' : 'init',
            track: 'muxed',
            sequence: seq,
            mediaStartMs: seq ? (seq - 1) * 2000 : 0,
            durationMs: seq ? 2000 : 0,
            mime: 'video/mp4; codecs="avc1.42E01E"',
            codecConfigId: 'test-capture',
            bytes: b,
          });
          return digest;
        },
      });
      return source?.publicKey;
    },
    { id, publicKey },
  );
}
async function connect(first, second) {
  const [left, right] = [first, second].sort();
  const a = peers.get(left).page,
    b = peers.get(right).page;
  await b.evaluate((id) => engine.connect(id, false), left);
  await a.evaluate((id) => engine.connect(id, true), right);
  await Promise.all(
    [
      [a, right],
      [b, left],
    ].map(([p, id]) =>
      p.waitForFunction((id) => engine.livePeers().includes(id), id, { timeout: 20000 }),
    ),
  );
}
async function close(id) {
  const p = peers.get(id);
  peers.delete(id);
  await p.page.evaluate(() => {
    room.close();
    engine.close();
  });
  await p.context.close();
  await Promise.all(
    [...peers.values()].map(({ page }) => page.evaluate((id) => engine.closePeer(id), id)),
  );
}
const evidence = {
  mode: legacy ? 'mixed release' : 'current release',
  legacyRole: legacy ? (process.env.PILOT_STREAM_LEGACY_ROLE ?? 'b') : undefined,
  checks: {},
};
try {
  browserServer = await chromium.launchServer({
    executablePath,
    headless: true,
    args: [
      '--use-mock-keychain',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
    ],
  });
  browser = await chromium.connect(browserServer.wsEndpoint());
  evidence.browser = browser.version();
  const key = await open('host', '');
  for (const id of ['a', 'b', 'leaving', 'receiver']) {
    const others = [...peers.keys()];
    await open(id, key);
    for (const other of others) await connect(other, id);
  }
  const host = peers.get('host').page,
    hashes = [];
  for (let seq = 0; seq <= fragments; seq++) {
    hashes.push(await host.evaluate(([s, n]) => publish(s, n), [seq, seq ? bytesPerFragment : 2048]));
    if (seq === leaveAt) {
      const departing = peers.get('leaving').page;
      await departing.waitForFunction(() => got.some((g) => g.seq >= 6));
      const prefix = await departing.evaluate(() =>
        got.map((g) => ({ sequence: g.seq, hash: g.hash, valid: g.valid })),
      );
      assert(
        prefix.every((g, i) => g.sequence === i && g.valid && g.hash === hashes[i]),
        'departing viewer verified a consecutive prefix',
      );
      evidence.departingVerified = prefix.length - 1;
      await close('leaving');
    }
    if (seq === lateAt) {
      await open('late', key);
      await connect('a', 'late');
      await connect('b', 'late');
    }
    await wait(1000);
  }
  const viewers = ['a', 'b', 'receiver', 'late'];
  await Promise.all(
    viewers.map((id) =>
      peers
        .get(id)
        .page.waitForFunction((end) => got.some((g) => g.seq === end), fragments, { timeout: 45000 }),
    ),
  );
  let hostFetches = 0,
    viewerFetches = 0;
  for (const id of viewers) {
    const v = await peers
      .get(id)
      .page.evaluate(() => ({ got, supplied, wire, rejected: engine.stats().integrityRejected ?? 0 }));
    const media = v.got.filter((g) => g.seq > 0);
    const first = id === 'late' ? media[0]?.seq : 1;
    assert(
      first >= 1 && first <= (id === 'late' ? lateAt : 1),
      `${id} received backlog before the late join point`,
    );
    assert.deepEqual(
      media.map((g) => g.seq),
      Array.from({ length: fragments - first + 1 }, (_, n) => first + n),
      `${id} consecutive release-ordered playout`,
    );
    assert(
      v.got[0].seq === 0 && v.got.every((g) => g.valid && g.hash === hashes[g.seq]),
      `${id} matches original publisher bytes`,
    );
    assert.equal(v.rejected, 0);
    assert(
      v.supplied.every((s) => s.peer !== 'receiver'),
      'receive-only peer supplied no objects',
    );
    const fromHost = v.supplied.filter((s) => s.seq && s.peer === 'host').length,
      fromViewers = v.supplied.filter((s) => s.seq && s.peer !== 'host').length;
    if (id === 'late') {
      assert.equal(fromHost, 0);
      assert(fromViewers >= media.length);
    } else {
      hostFetches += fromHost;
      viewerFetches += fromViewers;
    }
    evidence.checks[id] = { first, verified: media.length, fromHost, fromViewers };
  }
  evidence.hostShare = hostFetches / (hostFetches + viewerFetches);
  assert(viewerFetches > 0, 'viewers forward to original room peers');
  if (!legacy)
    assert(
      evidence.hostShare <= 0.65,
      'at least 35% of continuing viewers’ requests must be supplied by other viewers',
    );
  evidence.hostWire = await host.evaluate(() => wire);
  if (!legacy) {
    assert(evidence.hostWire.LIVE_HEAD?.count > 0);
    assert.equal(evidence.hostWire['edge-stream/window-response']?.count ?? 0, 0, 'upgraded peers need no legacy windows');
    assert(evidence.hostWire.LIVE_HEAD.maxBytes <= 4096, 'steady signed heads fit in 4 KiB');
  }
  assert.deepEqual(errors, []);
} catch (error) {
  const states = {};
  for (const [id, { page }] of peers) {
    states[id] = await page
      .evaluate(() => ({
        connected: engine.livePeers(),
        received: got.map((g) => g.seq),
        fetched: supplied.length,
        wire,
      }))
      .catch(() => ({ closed: true }));
  }
  console.error(JSON.stringify({ errors, states }, null, 2));
  throw error;
} finally {
  try {
    if (browserServer) {
      const child = browserServer.process();
      // This process belongs to the isolated fixture. Reap it if Chrome stalls
      // while draining WebRTC handles during graceful shutdown.
      const exited = new Promise((done, fail) => {
        if (child.exitCode !== null || child.signalCode !== null) return done();
        child.once('exit', done);
        child.once('error', fail);
      });
      const reap = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) void browserServer.kill();
      }, 10000);
      try {
        void browserServer.close().catch(() => {});
        await exited;
        evidence.browserClosed = true;
      } finally {
        clearTimeout(reap);
      }
    }
  } finally {
    const stopped = new Promise((done) => server.close(done));
    server.closeAllConnections();
    await stopped;
  }
}
evidence.passed = true;
console.log(JSON.stringify(evidence, null, 2));
if (process.env.PILOT_REPORT) {
  await writeFile(process.env.PILOT_REPORT, JSON.stringify(evidence, null, 2) + '\n', { mode: 0o600 });
}
// Playwright's remote transport can outlive a reaped Chrome process. Both owned servers are closed.
process.exit(0);

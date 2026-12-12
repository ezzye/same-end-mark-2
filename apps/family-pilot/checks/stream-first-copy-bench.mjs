// Does the room play better when the sharer sends each fragment once? (ADR-126, "The sharer sends each fragment once")
//
// Runs the room's own scheduler and peer engine in real Chrome pages, linked by real WebRTC, in rooms of mixed
// people: laptops and phones, with different uploads, some who only receive, a slow processor, someone leaving
// and someone arriving late. Each room is run once per arm, and the arms are compared:
//
//   off       this code with first copies switched off (the sharer tells everyone at once)
//   on        this code as configured
//   previous  another checkout of the app, such as the released one, when --previous DIR is given
//
//   PILOT_BROWSER=/path/to/chrome node checks/stream-first-copy-bench.mjs --out ../../docs/evidence/first-copy
//   ... --rooms family,weak-sharer --arms off,on --repeat 3 --previous ../../../release/apps/family-pilot
//   ... --set '{"tryOthersEvery":0}' tries other firstCopy settings in the on arm; say so with any figures from it.
//
// What it is not. The fragments are test bytes of a picture's size, not encoded video, and a small model stands
// in for the player. Upload is capped where a page hands bytes to the browser: there is no added delay, loss or
// download limit. It is one computer, so many pages share its processor. It shows whether the scheduling is
// better; stream-lab.mjs and real devices show whether a picture is.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  return i < 0 ? fallback : process.argv[i + 1];
};
const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const executablePath = process.env.PILOT_BROWSER ?? (existsSync(macChrome) ? macChrome : undefined);
const FRAGMENT_MS = 2000,
  FRAGMENT_BYTES = 100_000, // two seconds of the 400 kbit/s picture
  START_SECONDS = 6; // what the player needs in hand to start, and to restart after a stall

// kbit is upload; 0 is no cap. A phone that passes the stream on does so with a slower processor.
const laptop = (kbit) => ({ device: 'laptop', kbit, forward: true, cpu: 1 });
const phone = (kbit, forward = true) => ({ device: 'phone', kbit, forward, cpu: 4 });
export const rooms = {
  // A family room with upload to spare. The new rule must not make this worse.
  family: { sharer: 1500, viewers: [laptop(5000), laptop(2000), phone(1000), phone(1000, false)] },
  // The sharer can send little more than one copy. Viewers have plenty.
  'weak-sharer': { sharer: 600, viewers: [laptop(3000), laptop(3000), laptop(3000)] },
  // The same sharer with unequal viewers: one strong, one weak, a phone that shares, a phone that does not.
  'weak-sharer-mixed': { sharer: 600, viewers: [laptop(4000), laptop(800), phone(500), phone(1000, false)] },
  // One strong spreader among phones that can pass on less than they take.
  'one-strong': { sharer: 700, viewers: [laptop(6000), phone(300), phone(300), phone(300)] },
  // Nobody passes the stream on: the sharer must send every copy, as before.
  'receive-only': { sharer: 2500, viewers: [phone(1000, false), phone(1000, false), phone(1000, false)] },
  // The strongest spreader leaves a third of the way in, and someone joins two thirds of the way in.
  churn: { sharer: 700, viewers: [laptop(5000), laptop(2000), laptop(2000)], leave: 'viewer-1', late: laptop(2000) },
  // Six viewers on a sharer who can send two copies.
  six: { sharer: 900, viewers: [laptop(4000), laptop(4000), laptop(1000), laptop(1000), phone(500), phone(1000, false)] },
};

/** Runs in every page before anything else. Caps what this page's data channels send, by a token bucket. */
function shape(kbit) {
  const state = (window.__uplink = { kbit, sent: 0 });
  const nativeSend = RTCDataChannel.prototype.send,
    native = Object.getOwnPropertyDescriptor(RTCDataChannel.prototype, 'bufferedAmount').get;
  const size = (d) => (typeof d === 'string' ? d.length : (d.byteLength ?? d.size ?? 0));
  const queues = new Map();
  let tokens = 0,
    last = performance.now(),
    timer;
  const drop = (channel) => queues.delete(channel);
  function pump() {
    timer = undefined;
    const now = performance.now(),
      rate = state.kbit * 125;
    tokens = Math.min(Math.max(16384, rate / 4), tokens + ((now - last) * rate) / 1000);
    last = now;
    for (let moved = true; moved; ) {
      moved = false;
      for (const [channel, queue] of queues) {
        if (!queue.length || channel.readyState !== 'open') {
          drop(channel);
          continue;
        }
        const bytes = size(queue[0]);
        if (bytes > tokens) continue;
        tokens -= bytes;
        state.sent += bytes;
        try {
          nativeSend.call(channel, queue.shift());
        } catch {
          drop(channel);
          continue;
        }
        moved = true;
        if (!queue.length && native.call(channel) <= channel.bufferedAmountLowThreshold)
          channel.dispatchEvent(new Event('bufferedamountlow'));
      }
    }
    if (queues.size) timer = setTimeout(pump, 20);
  }
  RTCDataChannel.prototype.send = function (data) {
    if (!state.kbit) {
      state.sent += size(data);
      return nativeSend.call(this, data);
    }
    const queue = queues.get(this) ?? [];
    queue.push(data);
    queues.set(this, queue);
    if (!timer) timer = setTimeout(pump, 0);
  };
  Object.defineProperty(RTCDataChannel.prototype, 'bufferedAmount', {
    get() {
      return native.call(this) + (queues.get(this) ?? []).reduce((a, d) => a + size(d), 0);
    },
  });
}

/** Runs in every page: the room, its engine, and a model of the player that counts what a viewer would see. */
async function start({ id, publicKey, person, firstCopy, trial, startSeconds }) {
  const host = id === 'sharer',
    source = host ? await Stream.createSourceIdentity() : undefined;
  const forward = () => host || person.forward;
  const config = Stream.readStreamingConfig();
  if (firstCopy === false && config.firstCopy) Object.assign(config.firstCopy, { enabled: false, mixedOpeningMs: 0 });
  if (firstCopy === true && config.firstCopy) Object.assign(config.firstCopy, trial);
  const arrived = [],
    supplied = [];
  // The player: it starts with enough in hand, plays in real time, and stalls when it runs out.
  const player = { buffered: 0, playing: false, stalled: false, firstPlayAt: null, stalledMs: 0, stalls: 0, reopened: -1, last: performance.now(), frozen: false };
  function advance() {
    const now = performance.now(),
      elapsed = (now - player.last) / 1000;
    player.last = now;
    if (player.frozen) return;
    if (player.playing) {
      player.buffered -= elapsed;
      if (player.buffered <= 0) {
        player.stalledMs += -player.buffered * 1000;
        Object.assign(player, { buffered: 0, playing: false, stalled: true, stalls: player.stalls + 1 });
      }
    } else if (player.stalled) player.stalledMs += elapsed * 1000;
    if (!player.playing && player.buffered >= startSeconds) {
      Object.assign(player, { playing: true, stalled: false });
      player.firstPlayAt ??= Date.now();
    }
  }
  setInterval(advance, 100);
  let room;
  const engine = Stream.createPeerEngine({
    roomId: 'first-copy-bench',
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
      preferredReceiver: (peer) => window.people[peer]?.forward === true,
      urgent: (hash, peer) => room.urgent?.(hash, peer) === true,
      defer: (hash, peer) => room.defer?.(hash, peer) === true,
      onReady: (peer, up) => room.readyPeer(peer, up),
      onMessage: (peer, m) => room.message(peer, m),
    },
  });
  const transport = {
    ...engine,
    async fetch(d, holders, ...rest) {
      const cached = engine.has(d.infoHash);
      const bytes = await engine.fetch(d, holders, ...rest);
      if (!cached) supplied.push({ seq: d.sequence, peer: holders[0] });
      return bytes;
    },
  };
  room = Stream.createEdgeStreamRoom({
    roomId: 'first-copy-bench',
    sourceKey: source?.publicKey ?? publicKey,
    privateKey: source?.privateKey,
    selfId: id,
    engine: transport,
    config: { ...config, sharerSeesPicture: false },
    device: person.device,
    current: () => true,
    isHost: (peer) => peer === 'sharer',
    forward,
    forwards: (peer) => window.people[peer]?.forward === true,
    openPicture() {
      advance();
      Object.assign(player, { buffered: 0, playing: false, stalled: player.firstPlayAt !== null, reopened: player.reopened + 1 });
      return {
        async append(d) {
          advance();
          if (d.kind !== 'media') return;
          player.buffered += d.durationMs / 1000;
          arrived.push({ seq: d.sequence, at: Date.now() });
        },
        setStreamAvailable() {},
        setSuppliers() {},
        setCaughtUp() {},
        snapshot() {
          advance();
          return { bufferedSeconds: player.buffered, pausedByUser: false, stalled: player.stalled, playing: player.playing, state: player.playing ? 'ready' : 'filling' };
        },
        async close() {},
      };
    },
  });
  Object.assign(window, {
    engine,
    room,
    async publish(seq, bytes) {
      const b = new Uint8Array(bytes);
      for (let i = 0; i < b.length; i++) b[i] = (i * 17 + (i >> 8) + seq * 11) & 255;
      await room.publish({ kind: seq ? 'media' : 'init', track: 'muxed', sequence: seq, mediaStartMs: seq ? (seq - 1) * 2000 : 0, durationMs: seq ? 2000 : 0, mime: 'video/mp4; codecs="avc1.42E01E"', codecConfigId: 'bench', bytes: b });
      return Date.now();
    },
    finish() {
      advance();
      player.frozen = true;
      return { player, arrived, supplied, sent: window.__uplink.sent, configuredFirstCopy: config.firstCopy?.enabled ?? false, mixedOpeningMs: config.firstCopy?.mixedOpeningMs ?? 0, firstCopies: room.snapshot().firstCopies ?? null, rejected: engine.stats().integrityRejected ?? 0 };
    },
  });
  return source?.publicKey;
}

async function bundle(directory) {
  const result = await build({
    stdin: {
      contents: `export {createPeerEngine} from './src/peer-engine';export {createEdgeStreamRoom} from './src/edge-stream-room';
        export {readStreamingConfig} from './src/streaming-config';export {createSourceIdentity} from './src/authority';`,
      resolveDir: directory,
      loader: 'ts',
    },
    bundle: true,
    platform: 'browser',
    format: 'iife',
    globalName: 'Stream',
    write: false,
  });
  return result.outputFiles[0].text;
}

const percentile = (values, p) => (values.length ? [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * p))] : null);

/** One room, one arm. Returns the figures for every viewer and for the sharer. */
export async function runRoom({ name, room, arm, origin, script, seconds, trial = {} }) {
  const fragments = Math.round((seconds * 1000) / FRAGMENT_MS),
    pages = new Map(),
    errors = [];
  const people = { sharer: { device: 'laptop', kbit: room.sharer, forward: true, cpu: 1 } };
  room.viewers.forEach((v, i) => (people['viewer-' + (i + 1)] = v));
  if (room.late) people.late = room.late;
  const browserServer = await chromium.launchServer({
    executablePath,
    headless: true,
    args: ['--use-mock-keychain', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
  });
  const browser = await chromium.connect(browserServer.wsEndpoint());
  let key;
  async function open(id) {
    const person = people[id],
      context = await browser.newContext(),
      page = await context.newPage();
    pages.set(id, { context, page });
    page.on('pageerror', (e) => errors.push({ id, error: String(e).slice(0, 200) }));
    await page.exposeFunction('signalOut', async (to, data) => {
      const other = pages.get(to);
      if (!other) return;
      try {
        await other.page.evaluate(({ from, data }) => window.engine.handleSignal(from, data), { from: id, data });
      } catch (error) {
        if (pages.has(to) && pages.has(id)) throw error;
      }
    });
    await page.addInitScript(shape, person.kbit);
    await page.addInitScript((people) => (window.people = people), people);
    await page.goto(origin);
    await page.addScriptTag({ url: origin + script });
    if (person.cpu > 1) await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: person.cpu });
    const others = [...pages.keys()].filter((other) => other !== id);
    const made = await page.evaluate(start, { id, publicKey: key, person, firstCopy: arm === 'previous' ? undefined : arm === 'on', trial, startSeconds: START_SECONDS });
    for (const other of others) await connect(other, id);
    return made;
  }
  async function connect(first, second) {
    const [left, right] = [first, second].sort();
    const a = pages.get(left).page,
      b = pages.get(right).page;
    await b.evaluate((id) => engine.connect(id, false), left);
    await a.evaluate((id) => engine.connect(id, true), right);
    await Promise.all([[a, right], [b, left]].map(([p, id]) => p.waitForFunction((id) => engine.livePeers().includes(id), id, { timeout: 30000 })));
  }
  async function close(id) {
    const p = pages.get(id);
    pages.delete(id);
    const figures = await p.page.evaluate(() => {
      const f = finish();
      room.close();
      engine.close();
      return f;
    });
    await p.context.close();
    await Promise.all([...pages.values()].map(({ page }) => page.evaluate((id) => engine.closePeer(id), id)));
    return figures;
  }
  const result = { room: name, arm, seconds, trial, people, viewers: {}, errors };
  try {
    key = await open('sharer');
    for (const id of Object.keys(people)) if (id.startsWith('viewer-')) await open(id);
    const host = pages.get('sharer').page,
      publishedAt = [],
      gone = {};
    const began = Date.now();
    for (let seq = 0; seq <= fragments; seq++) {
      publishedAt[seq] = await host.evaluate(([s, n]) => publish(s, n), [seq, seq ? FRAGMENT_BYTES : 2048]);
      if (room.leave && seq === Math.round(fragments / 3)) gone[room.leave] = await close(room.leave);
      if (room.late && seq === Math.round((2 * fragments) / 3)) {
        people.late.joinedAt = Date.now();
        await open('late');
      }
      await new Promise((done) => setTimeout(done, Math.max(0, began + (seq + 1) * FRAGMENT_MS - Date.now())));
    }
    // One more fragment's time for the last to arrive, then everyone stops counting together.
    await new Promise((done) => setTimeout(done, FRAGMENT_MS));
    const figures = { ...gone };
    for (const [id, { page }] of pages) figures[id] = await page.evaluate(() => finish());
    const copies = {};
    for (const [id, f] of Object.entries(figures)) {
      if (id === 'sharer') continue;
      for (const s of f.supplied) if (s.seq && s.peer === 'sharer') copies[s.seq] = (copies[s.seq] ?? 0) + 1;
      const joined = people[id].joinedAt ?? began,
        lags = f.arrived.map((a) => a.at - publishedAt[a.seq]);
      result.viewers[id] = {
        left: id in gone,
        played: f.player.firstPlayAt !== null,
        startSeconds: f.player.firstPlayAt === null ? null : (f.player.firstPlayAt - joined) / 1000,
        stalledSeconds: f.player.stalledMs / 1000,
        stalls: f.player.stalls,
        reopened: Math.max(0, f.player.reopened),
        fragments: f.arrived.length,
        lagMedianMs: percentile(lags, 0.5),
        lagP95Ms: percentile(lags, 0.95),
        fromSharer: f.supplied.filter((s) => s.seq && s.peer === 'sharer').length,
        fromViewers: f.supplied.filter((s) => s.seq && s.peer !== 'sharer').length,
        megabytesSent: f.sent / 1e6,
        rejected: f.rejected,
      };
    }
    const sent = Object.values(copies);
    result.sharer = {
      megabytesSent: figures.sharer.sent / 1e6,
      // Successful uncached fetches attributed to this source, divided by all published media fragments.
      copiesPerFragment: sent.reduce((a, b) => a + b, 0) / fragments,
      fragmentsWithCompletedHostFetch: sent.length,
      fragmentsPublished: fragments,
      configuredFirstCopy: figures.sharer.configuredFirstCopy,
      mixedOpeningMs: figures.sharer.mixedOpeningMs,
      firstCopies: figures.sharer.firstCopies,
    };
  } catch (error) {
    result.failure = String(error?.message ?? error).slice(0, 300);
  } finally {
    await Promise.race([browserServer.close().catch(() => {}), new Promise((done) => setTimeout(done, 10000))]);
    if (browserServer.process().exitCode === null) await browserServer.kill().catch(() => {});
  }
  return summarise(result);
}

function summarise(result) {
  const stayed = Object.values(result.viewers).filter((v) => !v.left);
  const worst = (pick) => (stayed.length ? Math.max(...stayed.map(pick)) : null);
  result.summary = result.failure || result.errors.length || !stayed.length || Object.values(result.viewers).some(v => v.rejected > 0)
    ? { failed: true }
    : {
        everyonePlayed: stayed.every((v) => v.played),
        // Clean, as in the sweep: everyone got a picture and nobody stalled for a second in all.
        clean: stayed.every((v) => v.played && v.stalledSeconds < 1),
        worstStartSeconds: stayed.every((v) => v.played) ? worst((v) => v.startSeconds) : null,
        stalledSeconds: stayed.reduce((a, v) => a + v.stalledSeconds, 0),
        worstStalledSeconds: worst((v) => v.stalledSeconds),
        lagMedianMs: percentile(stayed.map((v) => v.lagMedianMs).filter((x) => x !== null), 0.5),
        worstLagP95Ms: worst((v) => v.lagP95Ms ?? 0),
        copiesPerFragment: result.sharer.copiesPerFragment,
        sharerMegabytes: result.sharer.megabytesSent,
      };
  return result;
}

const round = (n, places = 1) => (n === null || n === undefined ? '–' : Number(n).toFixed(places));
/** A table of every run, and for each room which arm did better. */
export function report(results, arms) {
  const lines = ['| Room | Arm | Runs | Clean | Everyone played | Worst start (s) | Stalled, all viewers (s) | Median lag (s) | Worst p95 lag (s) | Copies from sharer per fragment | Sharer sent (MB) |', '|---|---|---|---|---|---|---|---|---|---|---|'];
  const mean = (runs, pick) => {
    const values = runs.map(pick).filter((x) => x !== null && x !== undefined);
    return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
  };
  const verdicts = [];
  for (const room of [...new Set(results.map((r) => r.room))]) {
    const rows = {};
    for (const arm of arms) {
      const runs = results.filter((r) => r.room === room && r.arm === arm && !r.summary.failed);
      const failed = results.filter((r) => r.room === room && r.arm === arm && r.summary.failed).length;
      if (!runs.length) {
        lines.push(`| ${room} | ${arm} | 0${failed ? ` (${failed} failed)` : ''} | | | | | | | | |`);
        continue;
      }
      const s = (rows[arm] = {
        runs: runs.length,
        clean: runs.filter((r) => r.summary.clean).length,
        played: runs.filter((r) => r.summary.everyonePlayed).length,
        start: mean(runs, (r) => r.summary.worstStartSeconds),
        stalled: mean(runs, (r) => r.summary.stalledSeconds),
        lag: mean(runs, (r) => r.summary.lagMedianMs),
        p95: mean(runs, (r) => r.summary.worstLagP95Ms),
        copies: mean(runs, (r) => r.summary.copiesPerFragment),
        megabytes: mean(runs, (r) => r.summary.sharerMegabytes),
      });
      lines.push(`| ${room} | ${arm} | ${s.runs}${failed ? ` (+${failed} failed)` : ''} | ${s.clean} | ${s.played} | ${round(s.start)} | ${round(s.stalled)} | ${round(s.lag / 1000)} | ${round(s.p95 / 1000)} | ${round(s.copies, 2)} | ${round(s.megabytes)} |`);
    }
    const on = rows.on;
    for (const base of arms.filter((a) => a !== 'on')) {
      const b = rows[base];
      if (!arms.includes('on')) continue;
      if (!on || !b || results.some(r => r.room === room && [base, 'on'].includes(r.arm) && r.summary.failed)) {
        verdicts.push({ room, against: base, verdict: 'inconclusive' });
        continue;
      }
      // Worse means a viewer loses picture they had: fewer clean runs, or over two seconds more stalled.
      const worse = on.clean / on.runs < b.clean / b.runs || on.stalled > b.stalled + 2 || on.played / on.runs < b.played / b.runs;
      const better = !worse && (on.clean / on.runs > b.clean / b.runs || on.stalled < b.stalled - 2 || on.copies < b.copies - 0.15);
      verdicts.push({ room, against: base, verdict: worse ? 'worse' : better ? 'better' : 'same' });
    }
  }
  return { table: lines.join('\n'), verdicts };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  assert(executablePath, 'Set PILOT_BROWSER to a Chrome');
  const previousDir = arg('previous', ''),
    out = arg('out', ''),
    repeat = Number(arg('repeat', '1')),
    seconds = Number(arg('seconds', '90')),
    trial = JSON.parse(arg('set', '{}'));
  const chosen = arg('rooms', Object.keys(rooms).join(',')).split(','),
    arms = arg('arms', previousDir ? 'previous,off,on' : 'off,on').split(',');
  assert(chosen.every((name) => rooms[name]), 'Rooms: ' + Object.keys(rooms).join(', '));
  assert(arms.every((a) => ['off', 'on', 'previous'].includes(a)) && (!arms.includes('previous') || previousDir), 'Arms are off, on and previous (which needs --previous DIR)');
  assert(Number.isInteger(repeat) && repeat >= 1 && repeat <= 10 && seconds >= 30 && seconds <= 600, 'Use --repeat 1 to 10 and --seconds 30 to 600');
  const scripts = { '/current.js': await bundle(process.cwd()) };
  if (previousDir) scripts['/previous.js'] = await bundle(resolve(previousDir));
  const server = createServer((req, res) => {
    if (scripts[req.url]) {
      res.setHeader('Content-Type', 'text/javascript');
      res.end(scripts[req.url]);
    } else {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><title>First copy bench</title>');
    }
  });
  await new Promise((done, fail) => server.once('error', fail).listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${server.address().port}`,
    results = [];
  for (let n = 0; n < repeat; n++)
    for (const name of chosen)
      for (const arm of [...arms.slice(n % arms.length), ...arms.slice(0, n % arms.length)]) {
        const r = await runRoom({ name, room: structuredClone(rooms[name]), arm, origin, script: arm === 'previous' ? '/previous.js' : '/current.js', seconds, trial });
        r.repeat = n + 1;
        results.push(r);
        console.error(`${name} ${arm} run ${n + 1}: ${JSON.stringify(r.summary)}${r.failure ? ' ' + r.failure : ''}`);
        if (out) {
          await mkdir(out, { recursive: true });
          await writeFile(join(out, 'first-copy-bench.json'), JSON.stringify({ seconds, repeat, arms, trial, results }, null, 1) + '\n');
        }
      }
  server.closeAllConnections();
  server.close();
  const { table, verdicts } = report(results, arms);
  console.log(table + '\n\n' + verdicts.map((v) => `${v.room}: on is ${v.verdict} than ${v.against}`.replace('same than', 'the same as')).join('\n'));
  if (out) await writeFile(join(out, 'first-copy-bench.md'), table + '\n\n' + verdicts.map((v) => `- ${v.room}: on against ${v.against}: ${v.verdict}`).join('\n') + '\n');
  // Worse than the arm it replaces anywhere is a failure. Playwright's remote transport can outlive Chrome.
  const incomplete = results.length !== chosen.length * arms.length * repeat ||
    results.some(r => r.summary.failed || !r.summary.everyonePlayed);
  process.exit(incomplete || verdicts.some(v => v.verdict === 'worse') ? 1 : 0);
}

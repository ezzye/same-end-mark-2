import { createControlServer } from '../server.mjs';
import { chromium } from 'playwright';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';
// npm run build; TRIAL_FAULT=slow PILOT_BROWSER=/path/to/chrome PILOT_REPORT=/tmp/fragment-report.json node checks/auto-fragment-room-browser.mjs
// TRIAL_FAULT=leave exercises departure, silent withholds data and FIN; omit for verified partial transfer. Chrome and ffmpeg are local dependencies.
const report = {
    stage: 'fixture',
    scope: 'Three isolated local UI contexts, generated MP4, loopback only',
    errors: [],
  },
  save = () =>
    process.env.PILOT_REPORT
      ? writeFile(process.env.PILOT_REPORT, JSON.stringify(report, null, 2) + '\n')
      : Promise.resolve();
const fixtureDir = await mkdtemp(join(tmpdir(), 'same-end-fragment-ui-')),
  fixturePath = join(fixtureDir, 'fixture.mp4');
try {
  await promisify(execFile)(
    process.env.FFMPEG || 'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=320x180:rate=24',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:sample_rate=48000',
      '-t',
      '30',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-g',
      '48',
      '-keyint_min',
      '48',
      '-sc_threshold',
      '0',
      '-c:a',
      'aac',
      '-b:a',
      '48k',
      '-movflags',
      '+frag_keyframe+empty_moov+default_base_moof',
      '-y',
      fixturePath,
    ],
    { timeout: 90000, maxBuffer: 1024 * 1024 },
  );
} catch (e) {
  await rm(fixtureDir, { recursive: true, force: true });
  throw e;
}
const b = await readFile(fixturePath),
  boxes = [];
for (let i = 0; i < b.length;) {
  let n = b.readUInt32BE(i);
  assert(n >= 8 && i + n <= b.length);
  boxes.push({ t: b.toString('ascii', i + 4, i + 8), b: b.subarray(i, i + n) });
  i += n;
}
const init = Buffer.concat(boxes.filter((x) => ['ftyp', 'moov'].includes(x.t)).map((x) => x.b)),
  frags = [];
for (let i = 0; i < boxes.length; i++)
  if (boxes[i].t === 'moof') frags.push(Buffer.concat([boxes[i].b, boxes[++i].b]));
let k = init.indexOf(Buffer.from('avcC'));
const mime = `video/mp4; codecs="avc1.${init.subarray(k + 5, k + 8).toString('hex')}, mp4a.40.2"`,
  objects = [
    {
      kind: 'init',
      track: 'muxed',
      sequence: 0,
      mediaStartMs: 0,
      durationMs: 0,
      mime,
      codecConfigId: 'bench',
      bytes: [...init],
    },
    ...frags.map((b, i) => ({
      kind: 'media',
      track: 'muxed',
      sequence: i + 1,
      mediaStartMs: i * 2000,
      durationMs: 2000,
      mime,
      codecConfigId: 'bench',
      bytes: [...b],
    })),
  ];
report.fixture = { bytes: b.length, objects: objects.length };
const server = createControlServer({ testMode: true, maxPeers: 8, iceServers: [] });
let browser,
  contexts = [],
  host,
  helper,
  viewer;
const wait = (p, fn, arg, timeout = 30000) => p.waitForFunction(fn, arg, { timeout, polling: 50 });
try {
  await new Promise((r) => server.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.server.address().port}/`;
  report.stage = 'launch';
  browser = await chromium.launch({
    executablePath: process.env.PILOT_BROWSER || undefined,
    headless: true,
    args: ['--allow-loopback-in-peer-connection', '--disable-features=WebRtcHideLocalIpsWithMdns'],
  });
  async function app(role) {
    const c = await browser.newContext();
    contexts.push(c);
    await c.addInitScript((role) => {
      const q = (window.probe = { role, events: [], slow: false, slowPC: null, delay: 250 });
      const PC = RTCPeerConnection,
        channelPC = new WeakMap();
      function attach(ch, pc) {
        channelPC.set(ch, pc);
        ch.addEventListener('message', (e) => {
          if (typeof e.data !== 'string') return;
          try {
            const x = JSON.parse(e.data),
              m = x.type === 'source-clip/1' ? x.payload : x;
            if (role === 'helper' && q.block && m.op === 'META_REQ') {
              q.fetchPC = pc;
              q.events.push({ type: 'meta-request', at: Date.now(), hash: m.hash });
            }
            if (m.type === 'clip-fragments') {
              q.events.push({ type: 'claim', at: Date.now(), indices: m.indices });
              if (role === 'host' && !q.slowPC) {
                q.slowPC = pc;
                q.slow = true;
              }
            }
          } catch {}
        });
      }
      window.RTCPeerConnection = new Proxy(PC, {
        construct(t, a, n) {
          const pc = Reflect.construct(t, a, n),
            create = pc.createDataChannel.bind(pc);
          pc.createDataChannel = (...a) => {
            const ch = create(...a);
            attach(ch, pc);
            return ch;
          };
          pc.addEventListener('datachannel', (e) => attach(e.channel, pc));
          return pc;
        },
      });
      const send = RTCDataChannel.prototype.send,
        tail = new WeakMap();
      RTCDataChannel.prototype.send = function (data) {
        const pc = channelPC.get(this);
        if (
          role === 'helper' &&
          q.block &&
          q.fetchPC === pc &&
          typeof data !== 'string' &&
          (q.silent ||
            new Uint8Array(
              data instanceof ArrayBuffer ? data : data.buffer,
              data.byteOffset || 0,
              data.byteLength,
            )[4] === 0)
        ) {
          q.events.push({ type: 'blocked-binary', at: Date.now(), bytes: data.byteLength || data.size || 0 });
          return;
        }
        if (role === 'host' && q.slow && pc === q.slowPC && typeof data !== 'string') {
          const at = Math.max(Date.now(), tail.get(this) || 0) + q.delay;
          tail.set(this, at);
          const ch = this;
          setTimeout(() => {
            try {
              if (ch.readyState === 'open') Reflect.apply(send, ch, [data]);
            } catch {}
          }, at - Date.now());
          return;
        }
        return Reflect.apply(send, this, [data]);
      };
    }, role);
    const p = await c.newPage();
    p.on('pageerror', (e) => report.errors.push(role + ': ' + e.message.slice(0, 150)));
    await p.goto(base);
    return { p, c };
  }
  host = await app('host');
  helper = await app('helper');
  viewer = await app('viewer');
  report.stage = 'join';
  await wait(host.p, () => !document.querySelector('#start-chat')?.disabled);
  await host.p.click('#start-chat');
  await wait(host.p, () => !!document.querySelector('#invite-output')?.value);
  const invite = await host.p.locator('#invite-output').inputValue();
  for (const x of [helper, viewer]) {
    await wait(x.p, () => !document.querySelector('#join')?.disabled);
    await x.p.evaluate(() => {
      document.querySelector('#join-video-auto').checked = false;
      document.querySelector('#forwarding').checked = true;
    });
    await x.p.fill('#invite-input', invite);
    await x.p.click('#join');
  }
  await Promise.all(
    [host, helper, viewer].map((x) =>
      wait(x.p, () => document.querySelector('#chat-status')?.textContent.startsWith('2 chat connection')),
    ),
  );
  report.stage = 'publish';
  const card = await host.p.evaluate(
    async (objects) =>
      sameEndPilotTest.publishFixtureClip(
        objects.map((x) => ({ ...x, bytes: Uint8Array.from(x.bytes) })),
        30000,
        'Synthetic fragment trial',
      ),
    objects,
  );
  report.clip = { objectCount: card.objectCount, bytes: card.totalBytes };
  const row = (x) => x.p.locator(`li[data-entry-type="clip"][data-clip-id="${card.clipId}"]`);
  async function get(x) {
    await wait(
      x.p,
      (id) =>
        document
          .querySelector(`li[data-entry-type="clip"][data-clip-id="${id}"] [data-action="get"]`)
          ?.getAttribute('aria-disabled') === 'false',
      card.clipId,
      45000,
    );
    await row(x).locator('details > summary').click();
    await row(x).locator('[data-action=get]').click();
  }
  report.stage = 'helper-get';
  await get(helper);
  await wait(host.p, () => probe.events.some((x) => x.type === 'claim'), null, 30000);
  report.helperClaim = await host.p.evaluate(() => probe.events.find((x) => x.type === 'claim'));
  report.helperAtClaim = await row(helper).getAttribute('data-local');
  assert.notEqual(report.helperAtClaim, 'true');
  report.stage = 'recipient-get';
  if (['leave', 'slow', 'silent'].includes(process.env.TRIAL_FAULT))
    await helper.p.evaluate((silent) => {
      probe.block = true;
      probe.silent = silent;
    }, process.env.TRIAL_FAULT === 'silent');
  await get(viewer);
  if (['leave', 'slow', 'silent'].includes(process.env.TRIAL_FAULT)) {
    await wait(helper.p, () => probe.events.some((e) => e.type === 'blocked-binary'), null, 60000);
    report.helperBlocked = await helper.p.evaluate(() =>
      probe.events.filter((e) => e.type === 'meta-request' || e.type === 'blocked-binary'),
    );
    assert(report.helperBlocked.some((e) => e.type === 'meta-request'));
    report.helperBeforeLeave = await row(helper).getAttribute('data-local');
    const baseline = await viewer.p.evaluate(
        () => sameEndPilotTest.sharedLinkState().clipRoom.fragmentTransfer.fallbackObjects,
      ),
      blockedAt = report.helperBlocked.find((e) => e.type === 'blocked-binary').at;
    if (process.env.TRIAL_FAULT === 'leave') await helper.p.click('#leave');
    report.stage = 'recipient-fallback';
    await wait(
      viewer.p,
      (n) => sameEndPilotTest.sharedLinkState().clipRoom.fragmentTransfer.fallbackObjects > n,
      baseline,
      60000,
    );
    report.fallback = await viewer.p.evaluate(
      () => sameEndPilotTest.sharedLinkState().clipRoom.fragmentTransfer,
    );
    report.fallbackElapsedMs = Date.now() - blockedAt;
    if (process.env.TRIAL_FAULT === 'silent') {
      assert(report.fallbackElapsedMs >= 20000);
      await helper.p.evaluate(() => {
        probe.block = false;
      });
      report.faultRestored = true;
    }
    if (process.env.TRIAL_FAULT === 'slow') {
      report.helperStillJoined = await helper.p.evaluate(() => ({
        status: document.querySelector('#chat-status')?.textContent,
        peers: sameEndPilotTest.snapshot().peers,
      }));
      assert.equal(report.helperStillJoined.peers, 2);
      assert(report.fallbackElapsedMs >= 10000);
      await helper.p.evaluate(() => {
        probe.block = false;
      });
      report.faultRestored = true;
    }
  } else {
    await wait(
      viewer.p,
      () => sameEndPilotTest.sharedLinkState().clipRoom.fragmentTransfer.partialObjects > 0,
      null,
      60000,
    );
    report.partial = await viewer.p.evaluate(
      () => sameEndPilotTest.sharedLinkState().clipRoom.fragmentTransfer,
    );
    report.helperWhilePartial = await row(helper).getAttribute('data-local');
    assert.notEqual(report.helperWhilePartial, 'true');
  }
  report.stage = 'play';
  await wait(
    viewer.p,
    (id) =>
      document.querySelector(`li[data-entry-type="clip"][data-clip-id="${id}"]`)?.dataset.local === 'true',
    card.clipId,
    60000,
  );
  await wait(
    viewer.p,
    (id) => {
      const e = document.querySelector(`li[data-entry-type="clip"][data-clip-id="${id}"] [data-action=play]`);
      return e && !e.hidden && e.getAttribute('aria-disabled') === 'false';
    },
    card.clipId,
  );
  await row(viewer).locator('[data-action=play]').click();
  await wait(
    viewer.p,
    (id) => {
      const v = document.querySelector('#clip-player');
      return (
        v &&
        !v.paused &&
        v.currentTime > 0.25 &&
        v.getVideoPlaybackQuality().totalVideoFrames > 5 &&
        v.closest('li')?.dataset.clipId === id
      );
    },
    card.clipId,
  );
  report.playback = await viewer.p.evaluate(() => {
    const v = document.querySelector('#clip-player');
    return { time: v.currentTime, frames: v.getVideoPlaybackQuality().totalVideoFrames };
  });
  report.stage = 'passed';
} catch (e) {
  report.failure = String(e?.message || e).slice(0, 500);
  report.failureState = [];
  for (const x of [host, helper, viewer])
    if (x)
      try {
        report.failureState.push(
          await x.p.evaluate(() => ({
            status: document.querySelector('#chat-status')?.textContent,
            clipStatus: document.querySelector('#clip-status')?.textContent,
            rows: [...document.querySelectorAll('li[data-entry-type=clip]')].map((r) => ({
              local: r.dataset.local,
              readiness: r.dataset.readiness,
              text: r.innerText.slice(0, 500),
            })),
            state: window.sameEndPilotTest?.sharedLinkState?.(),
            probe: window.probe?.events?.slice(-20),
          })),
        );
      } catch {}
} finally {
  for (const c of contexts) await c.close().catch(() => {});
  if (browser)
    report.cleanup = await browser
      .close()
      .then(() => ({ passed: !browser.isConnected() }))
      .catch((e) => ({ passed: false, error: String(e) }));
  await server.close().catch(() => {});
  await rm(fixtureDir, { recursive: true, force: true });
  await save();
  console.log(
    JSON.stringify({
      stage: report.stage,
      failure: report.failure,
      partial: report.partial,
      cleanup: report.cleanup,
      errors: report.errors,
    }),
  );
  if (report.failure) process.exitCode = 1;
}

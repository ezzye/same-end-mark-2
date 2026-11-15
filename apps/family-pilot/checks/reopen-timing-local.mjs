import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { createControlServer } from '../server.mjs';
import { launchResourceBrowser } from './owned-resource-browser.mjs';
const executablePath = process.env.PILOT_BROWSER,
  version = process.env.PILOT_VERSION,
  reportPath = process.env.PILOT_REPORT;
assert(executablePath?.startsWith('/') && version && reportPath?.startsWith('/'));
const hash = (b) => createHash('sha256').update(b).digest('hex');
const files = [
  'checks/reopen-timing-local.mjs',
  'src/app.ts',
  'src/social-feed-disk.ts',
  'src/clip-room.ts',
  'src/timeline-view.ts',
  'src/programme-position.ts',
  'dist/app.js',
  'index.html',
];
const hashes = async () =>
  Object.fromEntries(await Promise.all(files.map(async (f) => [f, hash(await readFile(f))])));
const before = await hashes(),
  started = Date.now(),
  deadline = started + 300000,
  control = createControlServer({ testMode: true, maxPeers: 8, iceServers: [] }),
  contexts = [],
  pages = [],
  errors = [],
  checks = {},
  evidence = {};
let owned,
  audit,
  stage = 'setup',
  failure,
  viewer;
const remaining = () => Math.max(1, deadline - Date.now());
async function bounded(p, ms = 30000) {
  let timer;
  try {
    return await Promise.race([
      p,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('trial deadline')), Math.min(ms, remaining()));
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
const watchdog = setTimeout(() => {
  if (owned) void owned.close().catch(() => {});
}, 300000);
const clean = (x) =>
  String(x || '')
    .split(/[\r\n]/, 1)[0]
    .replace(/(?:https?|wss?):\/\/[^\s)]+/gi, '[URL]')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[redacted]')
    .slice(0, 200);
const ready = (p, n) =>
  p.waitForFunction(
    (n) =>
      document.querySelector('#chat-status')?.textContent.startsWith(n + ' chat connection') &&
      !document.querySelector('#chat-send')?.disabled,
    n,
    { timeout: Math.min(30000, remaining()) },
  );
try {
  await bounded(
    new Promise((resolve, reject) => {
      control.server.once('error', reject);
      control.server.listen(0, '127.0.0.1', resolve);
    }),
  );
  const base = `http://127.0.0.1:${control.server.address().port}/`,
    title = 'Same End Reopen Generated Capture';
  const launch = launchResourceBrowser({
    executablePath,
    version,
    label: 'reopen-timing',
    autoplayPolicy: 'document-user-activation-required',
    args: [
      '--allow-loopback-in-peer-connection',
      '--disable-features=WebRtcHideLocalIpsWithMdns',
      `--auto-select-tab-capture-source-by-title=${title}`,
    ],
  });
  try {
    owned = await bounded(launch, 60000);
  } catch (error) {
    await launch.then((x) => x.close()).catch(() => {});
    throw error;
  }
  async function context() {
    const c = await owned.browser.newContext({ viewport: { width: 1200, height: 900 } });
    contexts.push(c);
    await c.addInitScript(() => {
      const probe = (window.reopenProbe = { cards: [], positions: [], plays: [], captures: [] });
      const native = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getDisplayMedia = async (opts) => {
        const s = await native(opts);
        probe.captures.push(s);
        return s;
      };
      const PC = RTCPeerConnection,
        attach = (ch) =>
          ch.addEventListener('message', (event) => {
            if (typeof event.data !== 'string') return;
            try {
              const m = JSON.parse(event.data);
              if (m.type === 'clip-card') probe.cards.push({ at: Date.now(), card: m });
              if (m.type === 'programme-position') probe.positions.push({ at: Date.now(), position: m });
            } catch {}
          });
      window.RTCPeerConnection = new Proxy(PC, {
        construct(target, args, newTarget) {
          const pc = Reflect.construct(target, args, newTarget),
            create = pc.createDataChannel.bind(pc);
          pc.createDataChannel = (...args) => {
            const ch = create(...args);
            attach(ch);
            return ch;
          };
          pc.addEventListener('datachannel', (e) => attach(e.channel));
          return pc;
        },
      });
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        if (this.id === 'clip-player') probe.plays.push(Date.now());
        return Reflect.apply(play, this, []);
      };
    });
    return c;
  }
  async function page(c) {
    const p = await c.newPage();
    pages.push(p);
    p.on('pageerror', (e) => errors.push(clean(e.message)));
    p.on('request', (r) => {
      const u = new URL(r.url());
      if (['http:', 'https:'].includes(u.protocol) && u.origin !== new URL(base).origin)
        errors.push('unexpected external request');
    });
    await p.goto(base);
    await p.waitForFunction(() => !document.querySelector('#start-chat')?.disabled, null, {
      timeout: Math.min(30000, remaining()),
    });
    return p;
  }
  const hc = await context(),
    vc = await context(),
    host = await page(hc);
  viewer = await page(vc);
  const tab = await hc.newPage();
  await tab.setContent(
    `<!doctype html><title>${title}</title><button>Start tone</button><canvas width="640" height="360"></canvas><script>const c=document.querySelector('canvas').getContext('2d');let n=0;setInterval(()=>{c.fillStyle='#253854';c.fillRect(0,0,640,360);c.fillStyle='#fff';c.fillRect((n++*9)%550,90,70,70)},50);document.querySelector('button').onclick=async()=>{window.audio=new AudioContext();let o=audio.createOscillator(),g=audio.createGain();o.frequency.value=440;g.gain.value=.12;o.connect(g).connect(audio.destination);o.start();await audio.resume()}</script>`,
  );
  await tab.click('button');
  stage = 'join';
  await host.click('#start-chat');
  await host.waitForFunction(() => !!document.querySelector('#invite-output').value);
  const invite = await host.locator('#invite-output').inputValue();
  await viewer.fill('#invite-input', invite);
  await viewer.click('#join');
  await Promise.all([ready(host, 1), ready(viewer, 1)]);
  await host.click('#clip-ai-options > summary');
  for (const id of ['commentary-opt-in', 'clip-caption-opt-in', 'transcript-opt-in'])
    await host.uncheck('#' + id);
  stage = 'capture';
  await owned.checkpoint('before-native-picker');
  await host.bringToFront();
  await host.click('#moments-start');
  await host.waitForFunction(
    () =>
      reopenProbe.captures.some(
        (s) =>
          s.getVideoTracks().some((t) => t.readyState === 'live') &&
          s.getAudioTracks().some((t) => t.readyState === 'live'),
      ),
    null,
    { timeout: Math.min(30000, remaining()) },
  );
  stage = 'commit';
  await viewer.waitForFunction(() => reopenProbe.cards.length > 0, null, {
    timeout: Math.min(100000, remaining()),
  });
  const card = await viewer.evaluate(() => reopenProbe.cards[0]);
  const id = card.card.clipId;
  const row = viewer.locator(`li[data-entry-type="clip"][data-clip-id="${id}"]`);
  await row.waitFor();
  async function saved(p) {
    return p.evaluate(async (id) => {
      const req = (r) =>
        new Promise((a, b) => {
          r.onsuccess = () => a(r.result);
          r.onerror = () => b(r.error);
        });
      if (!(await indexedDB.databases()).some((x) => x.name === 'same-end-social-feed-v1')) return null;
      const db = await req(indexedDB.open('same-end-social-feed-v1'));
      try {
        const tx = db.transaction(['posts', 'state']),
          rows = await req(tx.objectStore('posts').getAll()),
          row = rows.find((x) => x.id === id);
        if (!row) return null;
        const state = await req(tx.objectStore('state').get(row.ns));
        return { ...row.record, position: state?.positions?.[id], legacyRecord: row.record };
      } finally {
        db.close();
      }
    }, id);
  }
  let savedBefore;
  const until = Date.now() + 50000;
  while (Date.now() < until) {
    savedBefore = await saved(viewer);
    if (savedBefore?.position && savedBefore.receivedAtMs) break;
    await new Promise((r) => setTimeout(r, 300));
  }
  evidence.savedBefore = savedBefore;
  assert(savedBefore?.position && savedBefore.receivedAtMs, 'signed position and arrival must be saved');
  assert.equal(savedBefore.parent.signature, card.card.signature);
  checks.originalCommitted = true;
  await row.locator('details > summary').first().click();
  const detailBefore = (await row.locator('details p').allTextContents()).find((x) =>
    x.startsWith('Shared '),
  );
  assert(detailBefore?.includes('Arrived '));
  evidence.before = {
    observedCardAt: card.at,
    issuedAtMs: card.card.issuedAtMs,
    receivedAtMs: savedBefore.receivedAtMs,
    position: savedBefore.position,
    details: detailBefore,
    plays: await viewer.evaluate(() => reopenProbe.plays.length),
  };
  assert.equal(evidence.before.plays, 0);
  stage = 'prepare-and-play';
  await viewer.waitForFunction(
    (id) => {
      const row = [...document.querySelectorAll('li[data-entry-type=clip]')].find(
          (e) => e.dataset.clipId === id,
        ),
        play = row?.querySelector('[data-action=play]');
      return (
        row?.dataset.local === 'true' &&
        row.dataset.readiness?.startsWith('verified-copy') &&
        play &&
        !play.hidden &&
        play.getAttribute('aria-disabled') === 'false'
      );
    },
    id,
    { timeout: Math.min(60000, remaining()) },
  );
  await row.locator('[data-action=play]').click();
  await viewer.waitForFunction(
    (id) => {
      const v = document.querySelector('#clip-player');
      return v?.closest('li')?.dataset.clipId === id && !v.paused && v.currentTime > 0.2;
    },
    id,
    { timeout: Math.min(45000, remaining()) },
  );
  checks.originalExplicitPlay = true;
  stage = 'sole-publisher-departure';
  await host.click('#moments-stop-global');
  await hc.close();
  await viewer.waitForFunction(() => window.sameEndPilotTest?.snapshot()?.peers === 0, null, {
    timeout: Math.min(30000, remaining()),
  });
  await viewer.close();
  stage = 'minute-boundary';
  const target = Math.floor(savedBefore.receivedAtMs / 60000);
  while (Math.floor(Date.now() / 60000) <= target)
    await bounded(new Promise((resolve) => setTimeout(resolve, 1000)), 2000);
  stage = 'reopen';
  viewer = await page(vc);
  assert.equal(await viewer.evaluate(() => reopenProbe.plays.length), 0);
  await viewer.fill('#invite-input', invite);
  await viewer.click('#join');
  await viewer.waitForFunction(
    () =>
      window.sameEndPilotTest?.storyState()?.roomConnected === true &&
      window.sameEndPilotTest?.snapshot()?.peers === 0,
    null,
    { timeout: Math.min(45000, remaining()) },
  );
  const restored = viewer.locator(`li[data-entry-type="clip"][data-clip-id="${id}"]`);
  await restored.waitFor({ timeout: Math.min(60000, remaining()) });
  await restored.locator('details > summary').first().click();
  const detailAfter = (await restored.locator('details p').allTextContents()).find((x) =>
    x.startsWith('Shared '),
  );
  const savedAfter = await saved(viewer),
    snapshot = await viewer.evaluate(
      (id) => window.sameEndPilotTest?.retainedQualificationSnapshot()?.clips?.find((c) => c.id === id),
      id,
    );
  evidence.after = {
    at: Date.now(),
    receivedAtMs: savedAfter?.receivedAtMs,
    position: snapshot?.position ?? null,
    details: detailAfter,
    plays: await viewer.evaluate(() => reopenProbe.plays.length),
    peers: await viewer.evaluate(() => window.sameEndPilotTest?.snapshot()?.peers),
  };
  evidence.savedAfter = savedAfter;
  assert.deepEqual(savedAfter?.legacyRecord?.parent, savedBefore.legacyRecord.parent);
  assert.equal(savedAfter?.parent.signature, savedBefore.parent.signature);
  assert.equal(savedAfter.receivedAtMs, savedBefore.receivedAtMs);
  assert.deepEqual(snapshot?.position, savedBefore.position);
  assert.deepEqual(detailAfter, detailBefore);
  assert.equal(evidence.after.plays, 0);
  checks.zeroPeerCrossMinuteRestore = true;
  stage = 'reopened-explicit-play';
  await viewer.waitForFunction(
    (id) => {
      const row = [...document.querySelectorAll('li[data-entry-type=clip]')].find(
          (e) => e.dataset.clipId === id,
        ),
        play = row?.querySelector('[data-action=play]');
      return (
        row?.dataset.local === 'true' &&
        play &&
        !play.hidden &&
        play.getAttribute('aria-disabled') === 'false'
      );
    },
    id,
    { timeout: Math.min(45000, remaining()) },
  );
  await restored.locator('[data-action=play]').click();
  await viewer.waitForFunction(
    (id) => {
      const v = document.querySelector('#clip-player');
      return v?.closest('li')?.dataset.clipId === id && !v.paused && v.currentTime > 0.2;
    },
    id,
    { timeout: Math.min(45000, remaining()) },
  );
  checks.savedExplicitPlay = true;
  await viewer.waitForFunction(
    () => document.querySelector('#video-programme-position')?.textContent?.includes('into the sharer'),
    null,
    { timeout: Math.min(10000, remaining()) },
  );
  evidence.after.playerPosition = await viewer.locator('#video-programme-position').innerText();
  assert.equal(evidence.after.playerPosition, detailAfter.split(' · ').at(-1));
  assert.equal(await restored.locator('details .programme-time').innerText(),
    'Time behind the latest shared sound is unknown.');
  checks.playerMatchesDetails = true;
  await viewer.screenshot({ path: reportPath + '.viewer.png', fullPage: true });
  checks.noUnexpectedExternalRequests = errors.length === 0;
} catch (e) {
  failure = { stage, name: e?.name || 'Error', reason: clean(e?.message || 'trial failed') };
  if (viewer && !viewer.isClosed())
    try {
      evidence.failureUi = await viewer.evaluate(() => ({
        cardsSeen: window.reopenProbe.cards.length,
        positionsSeen: window.reopenProbe.positions.length,
        plays: window.reopenProbe.plays.length,
        storage: document.querySelector('#clip-storage-status')?.textContent,
        connected: window.sameEndPilotTest?.storyState()?.roomConnected,
      }));
    } catch {}
  process.exitCode = 1;
} finally {
  clearTimeout(watchdog);
  for (const c of contexts) await bounded(c.close(), 5000).catch(() => errors.push('context-cleanup'));
  if (owned) audit = await owned.close().catch(() => undefined);
  await control.close().catch(() => errors.push('server-cleanup'));
}
const after = await hashes(),
  unchanged = JSON.stringify(before) === JSON.stringify(after),
  passed =
    !failure &&
    checks.originalCommitted &&
    checks.originalExplicitPlay &&
    checks.zeroPeerCrossMinuteRestore &&
    checks.savedExplicitPlay &&
    checks.playerMatchesDetails &&
    checks.noUnexpectedExternalRequests &&
    audit?.passed &&
    unchanged;
await writeFile(
  reportPath,
  JSON.stringify(
    {
      passed,
      checks,
      failure,
      errors,
      evidence,
      inputsUnchanged: unchanged,
      audit,
      startedAt: new Date(started).toISOString(),
      elapsedMs: Date.now() - started,
      before,
      after,
      scope:
        'Single local browser, native generated capture, zero-peer same-profile page reopen; no remote timing proof possible after sole publisher context closes.',
    },
    null,
    2,
  ) + '\n',
  { mode: 0o600, flag: 'wx' },
);
console.log(JSON.stringify({ passed, checks, failure, errors, unchanged, cleanup: audit?.passed }));
if (!passed) process.exitCode = 1;

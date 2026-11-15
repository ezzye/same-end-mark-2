// Fresh-launch regression using an isolated owned Chrome profile and real IndexedDB.
// Run after npm run build, from apps/family-pilot:
// PILOT_BROWSER=/absolute/path/to/Chrome PILOT_VERSION='156.0.8078.82' PILOT_REPORT=/absolute/new-report.json node checks/expired-clip-cleanup-browser.mjs
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { createControlServer } from '../server.mjs';
import { launchOwnedBrowser } from './owned-browser.mjs';

const executablePath = process.env.PILOT_BROWSER,
  version = process.env.PILOT_VERSION,
  reportPath = process.env.PILOT_REPORT;
assert(
  executablePath?.startsWith('/') && version && reportPath?.startsWith('/'),
  'Set PILOT_BROWSER, PILOT_VERSION and a fresh absolute PILOT_REPORT',
);
const fixture = await build({
  entryPoints: ['checks/fixtures/expired-clip-fixture.ts'],
  bundle: true,
  platform: 'browser',
  format: 'iife',
  write: false,
  target: ['chrome120'],
});
const control = createControlServer({ testMode: true, maxPeers: 8, iceServers: [] });
const handlers = control.server.listeners('request');
control.server.removeAllListeners('request');
control.server.on('request', (req, res) => {
  if (req.url === '/expiry-fixture.html' || req.url === '/expiry-fixture.js') {
    res.writeHead(200, {
      'Content-Type': req.url.endsWith('.html') ? 'text/html' : 'text/javascript',
      'Cache-Control': 'no-store',
    });
    res.end(
      req.url.endsWith('.html')
        ? '<!doctype html><title>Generated expiry fixture</title><script src="/expiry-fixture.js"></script>'
        : fixture.outputFiles[0].contents,
    );
    return;
  }
  for (const handler of handlers) handler.call(control.server, req, res);
});
let owned,
  context,
  audit,
  failure,
  stage = 'setup';
const checks = {},
  errors = [];
const bounded = async (p, ms = 20000) => {
  let timer;
  try {
    return await Promise.race([
      p,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('deadline exceeded')), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};
try {
  await bounded(
    new Promise((resolve, reject) => {
      control.server.once('error', reject);
      control.server.listen(0, '127.0.0.1', resolve);
    }),
  );
  const base = `http://127.0.0.1:${control.server.address().port}`;
  owned = await launchOwnedBrowser({ executablePath, version, label: 'expired-clip-cleanup' });
  context = await owned.browser.newContext();
  let page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base + '/expiry-fixture.html');
  await page.waitForFunction(() => !!window.expiryFixture);
  stage = 'seed';
  const data = await page.evaluate(() => window.expiryFixture.seed());
  // Raw key count does not call the storage API, which itself can purge on access.
  const countRows = async (page, id) =>
    page.evaluate(async (id) => {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open('same-end-temporary-clips-v1');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction(['clips-v2', 'parts-v2']),
            requests = ['clips-v2', 'parts-v2'].map((n) => tx.objectStore(n).getAllKeys());
          tx.oncomplete = () => resolve(requests.map((r) => r.result.filter((key) => key[1] === id).length));
          tx.onabort = () => reject(tx.error);
        });
      } finally {
        db.close();
      }
    }, id);
  assert.deepEqual(await countRows(page, data.expired.card.clipId), [1, 3]);
  assert.deepEqual(await countRows(page, data.live.card.clipId), [1, 3]);
  assert.deepEqual(await page.evaluate((data) => window.expiryFixture.verify(data, true), data), {
    liveParts: 3,
    archiveCoverage: 1,
    archiveBytes: 200,
    cursorSeconds: 0.25,
  });
  checks.seededCompleteClips = true;
  await page.close();
  // Advance wall time only on the new page; the valid clip and archive remain unexpired.
  await context.addInitScript((advanceTo) => {
    window.expiryClockDelta = advanceTo - Date.now();
    const now = Date.now;
    Date.now = () => now() + window.expiryClockDelta;
    window.expirySockets = [];
    const Native = window.WebSocket;
    window.WebSocket = new Proxy(Native, {
      construct(target, args, newTarget) {
        window.expirySockets.push(String(args[0]));
        return Reflect.construct(target, args, newTarget);
      },
    });
  }, data.advanceTo);
  page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  stage = 'fresh-app-launch';
  await page.goto(base + '/');
  await page.waitForFunction(
    () => !!document.querySelector('#start-chat') && !document.querySelector('#start-chat').disabled,
    null,
    { timeout: 30000 },
  );
  // No join, room URL, storage API or synthetic cleanup trigger is invoked here.
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const counts = await countRows(page, data.expired.card.clipId);
    if (counts[0] === 0 && counts[1] === 0) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert.deepEqual(await countRows(page, data.expired.card.clipId), [0, 0]);
  assert.deepEqual(await countRows(page, data.live.card.clipId), [1, 3]);
  assert.equal(await page.evaluate(() => location.hash), '');
  assert.equal(
    await page.evaluate(() => window.expirySockets.length),
    0,
    'app unexpectedly connected to a room',
  );
  checks.launchPurgesOldRoomWithoutJoining = true;
  checks.validHeaderAndPartsRemain = true;
  stage = 'restore';
  await page.addScriptTag({ url: base + '/expiry-fixture.js' });
  const restored = await page.evaluate((data) => window.expiryFixture.verify(data), data);
  assert.deepEqual(restored, { liveParts: 3, archiveCoverage: 1, archiveBytes: 200, cursorSeconds: 0.25 });
  checks.clipBytesAndArchiveRestore = true;
  stage = 'visibility-resume';
  const later = await page.evaluate(() => window.expiryFixture.seed());
  assert.deepEqual(await countRows(page, later.expired.card.clipId), [1, 3]);
  // Headless owned-browser flags do not produce a real hidden transition on tab switch.
  // This explicitly tests the visible-event handler, not an OS background/resume.
  await page.evaluate(() => {
    window.expiryClockDelta += 120000;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const resumeDeadline = Date.now() + 30000;
  while (Date.now() < resumeDeadline) {
    const counts = await countRows(page, later.expired.card.clipId);
    if (counts[0] === 0 && counts[1] === 0) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert.deepEqual(await countRows(page, later.expired.card.clipId), [0, 0]);
  assert.deepEqual(await countRows(page, later.live.card.clipId), [1, 3]);
  assert.deepEqual(await page.evaluate((data) => window.expiryFixture.verify(data), later), {
    liveParts: 3,
    archiveCoverage: 1,
    archiveBytes: 200,
    cursorSeconds: 0.25,
  });
  assert.equal(await page.evaluate(() => window.expirySockets.length), 0);
  checks.syntheticVisibleEventPurgesAndPreserves = true;
  assert.deepEqual(errors, []);
} catch (e) {
  failure = { stage, name: e.name, message: e.message };
  process.exitCode = 1;
} finally {
  if (context) await bounded(context.close()).catch((e) => errors.push('context cleanup: ' + e.message));
  if (owned)
    audit = await owned.close().catch((e) => {
      errors.push('browser cleanup: ' + e.message);
    });
  await bounded(control.close()).catch((e) => errors.push('server cleanup: ' + e.message));
}
const report = {
  passed: !failure && errors.length === 0 && audit?.passed === true,
  checks,
  failure,
  errors,
  browserCleanup: audit?.passed,
  scope:
    'One isolated Chrome profile on one Mac, generated signed objects, real IndexedDB; clock advanced on ordinary fresh launch and synthetic visible event; no old room joined. This does not test a physical device, actual disk pressure or audible playback.',
};
await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
console.log(JSON.stringify(report));
if (!report.passed) process.exitCode = 1;

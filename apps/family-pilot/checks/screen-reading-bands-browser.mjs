// Generated-frame comparison. Run from apps/family-pilot with pinned PILOT_BROWSER,
// PILOT_VERSION and a fresh absolute PILOT_REPORT in a private directory.
// No broadcast, provider or external network. A top-only comparator
// is compared with the production dual-band decision on the same generated frame.
import assert from 'node:assert/strict';
import { writeFile, lstat } from 'node:fs/promises';
import { dirname, isAbsolute } from 'node:path';
import { build } from 'esbuild';
import { createControlServer } from '../server.mjs';
import { OCR_RUNTIME, OCR_HTTP_ASSETS } from '../ocr-assets.mjs';
import { launchOwnedBrowser } from './owned-browser.mjs';
const {
  PILOT_BROWSER: executablePath,
  PILOT_VERSION: version,
  PILOT_REPORT: report,
} = process.env;
assert(
  isAbsolute(executablePath || '') && version && isAbsolute(report || ''),
  'Pinned browser, version and absolute report required',
);
const dir = await lstat(dirname(report));
assert(
  dir.isDirectory() && dir.uid === process.getuid() && (dir.mode & 0o077) === 0,
  'private report directory required',
);
try {
  await lstat(report);
  throw Error('report must be fresh');
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
}
const cases = [
  {
    id: 'upper-dark',
    top: 'HAL 1 - 0 MAR 34:12',
    expected: 'HAL 1-0 MAR 34:12',
  },
  {
    id: 'upper-light',
    top: 'RVR 0 - 3 UTD 7:05',
    expected: 'RVR 0-3 UTD 7:05',
    light: true,
  },
  {
    id: 'lower-dark',
    bottom: 'KES 4 - 1 DUN 61:48',
    expected: 'KES 4-1 DUN 61:48',
  },
  {
    id: 'lower-light',
    bottom: 'NOR 1 - 1 SOU 45:00',
    expected: 'NOR 1-1 SOU 45:00',
    light: true,
  },
  { id: 'dark-stat-caption', top: 'HAL 1 - 0 MAR 34:36', qualifier: 'CORNERS', expected: null },
  { id: 'dark-replay-caption', top: 'HAL 1 - 0 MAR 34:36', qualifier: 'REPLAY', expected: null },
  { id: 'dark-repeat', top: 'HAL 1 - 0 MAR 34:36', qualifier: 'HAL 1 - 0 MAR 34:36', expected: null },
  { id: 'adjacent-stat-caption', top: 'NOR 1 - 1 SOU', qualifier: 'CORNERS', light: true, expected: null },
  { id: 'adjacent-replay-caption', top: 'NOR 1 - 1 SOU', qualifier: 'REPLAY', light: true, expected: null },
  { id: 'lower-round-4', bottom: 'ROUND 4', expected: 'ROUND 4' },
  { id: 'lower-round-9', bottom: 'ROUND 9', expected: 'ROUND 9', light: true },
  {
    id: 'upper-with-ticker',
    top: 'HAL 1 - 0 MAR 34:12',
    bottom: 'LATEST MATCH NEWS AND SCORES',
    expected: 'HAL 1-0 MAR 34:12',
  },
  {
    id: 'conflict',
    top: 'HAL 1 - 0 MAR 34:12',
    bottom: 'KES 4 - 1 DUN 61:48',
    expected: null,
  },
  {
    id: 'ticker',
    bottom: 'LATEST HAL 1 - 0 MAR 34:12 MORE NEWS',
    expected: null,
  },
  {
    id: 'subtitle',
    bottom: 'THE SCORE IS HAL 1 - 0 MAR 34:12 TODAY',
    expected: null,
  },
  {
    id: 'upper-ticker',
    top: 'LATEST HAL 1 - 0 MAR 34:12 MORE NEWS',
    expected: null,
  },
  {
    id: 'upper-subtitle',
    top: 'THE SCORE IS HAL 1 - 0 MAR 34:12 TODAY',
    expected: null,
  },
  {
    id: 'mixed-sports',
    top: 'ROUND 4',
    bottom: 'KES 4 - 1 DUN 61:48',
    expected: null,
  },
  { id: 'absence', expected: null },
];
const log = {
  scope:
    'Generated 1280x720 fictional graphics, one Mac, one owned browser, local OCR. No real broadcasts or physical-device claim.',
  cases,
  checks: {},
  passed: false,
};
let owned, control, context;
try {
  const bundled = await build({
    entryPoints: ['src/screen-reading.ts'],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    write: false,
  });
  control = createControlServer({ testMode: true, iceServers: [] });
  await new Promise((r) => control.server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + control.server.address().port;
  owned = await launchOwnedBrowser({
    executablePath,
    version,
    label: 'screen-bands',
  });
  context = await owned.browser.newContext();
  const requests = [];
  await context.route('**/*', (route) => {
    const u = route.request().url();
    requests.push(u);
    if (u === base + '/trial-module.js')
      return route.fulfill({
        status: 200,
        contentType: 'text/javascript',
        body: Buffer.from(bundled.outputFiles[0].contents),
      });
    if (u.startsWith(base + '/')) return route.continue();
    return route.abort();
  });
  const page = await context.newPage();
  page.on('console', (m) => console.log('browser:', m.text()));
  await page.goto(base + '/', {
    waitUntil: 'domcontentloaded',
    timeout: 15000,
  });
  const cdp = await owned.browser.newBrowserCDPSession();
  const cpuBefore = (await cdp.send('SystemInfo.getProcessInfo')).processInfo;
  const started = performance.now();
  const result = await Promise.race([
    page.evaluate(
      async ({ runtime, cases }) => {
        console.log('loading modules');
        const api = await import('/trial-module.js'),
          url = (p) => new URL(p, location.origin).href,
          mod = await import(url(runtime.engine)),
          engine = await mod.createScreenReadingEngine({
            worker: url(runtime.worker),
            core: url(runtime.core),
            lang: url(runtime.lang),
          });
        console.log('engine ready');
        const result = [];
        for (const test of cases) {
          console.log('case ' + test.id);
          const frame = document.createElement('canvas');
          frame.width = 1280;
          frame.height = 720;
          const c = frame.getContext('2d');
          c.fillStyle = '#2d783a';
          c.fillRect(0, 0, 1280, 720);
          for (let i = 0; i < 12; i++) {
            c.fillStyle = i % 2 ? '#2a7335' : '#348a41';
            c.fillRect(i * 110, 0, 110, 720);
          }
          const draw = (s, y) => {
            if (!s) return;
            c.font = 'bold 30px Arial, Helvetica, sans-serif';
            c.textBaseline = 'top';
            const w = Math.ceil(c.measureText(s).width) + 28;
            c.fillStyle = test.light ? '#f4f4f4' : '#101820';
            c.fillRect(40, y, w, 48);
            c.fillStyle = test.light ? '#101820' : '#fff';
            c.fillText(s, 54, y + 9);
          };
          draw(test.top, 36);
          draw(test.bottom, 620);
          if (test.qualifier) {
            // Keep the entire secondary label visible to the full-band OCR pass.
            c.fillStyle='#18232a';
            c.fillRect(40,84,Math.max(210, Math.ceil(c.measureText(test.qualifier).width) + 28),41);
            c.fillStyle='white';
            c.fillText(test.qualifier,54,88);
          }
          const bitmap = await createImageBitmap(frame),
            grabStart = performance.now(),
            crops = await api.cropScreenReadingFrame(bitmap),
            grabMs = performance.now() - grabStart;
          bitmap.close();
          if (!crops) throw Error('production crop failed');
          // Measure the production reader once. Keep its band observations
          // for comparison with the earlier top-only scorer.
          const observed = new Map();
          const start = performance.now();
          const decision = await api.readScreenReadingFrame(crops, {
            async recognise(blob, parameters) {
              const began = performance.now();
              const reading = await engine.recognise(blob, parameters);
              if (blob === crops.top || blob === crops.bottom) {
                observed.set(blob, {...reading, ms: performance.now() - began});
              }
              return reading;
            },
          });
          const readMs = performance.now() - start;
          const top = observed.get(crops.top) ?? {text: '', ms: 0};
          const bottom = observed.get(crops.bottom) ?? {text: '', ms: 0};
          const old = api.parseScreenReading(top.text),
            round = /(?:^|\n)\s*ROUND\s+(1[0-2]|[1-9])\s*(?:\n|$)/iu.exec(
              top.text,
            );
          result.push({
            id: test.id,
            topText: top.text.trim().replace(/\s+/g, ' '),
            bottomText: bottom.text.trim().replace(/\s+/g, ' '),
            old: { reading: old, round: round ? Number(round[1]) : undefined },
            decision,
            grabMs: Math.round(grabMs),
            topMs: Math.round(top.ms),
            bottomMs: Math.round(bottom.ms),
            readMs: Math.round(readMs),
            frame: frame.toDataURL('image/png'),
          });
        }
        await engine.close();
        return { loadMs: engine.loadMs, result };
      },
      { runtime: OCR_RUNTIME, cases },
    ),
    new Promise((_, reject) => {
      const timer = setTimeout(() => reject(Error('corpus deadline')), 90000);
      timer.unref();
    }),
  ]);
  const cpuAfter = (await cdp.send('SystemInfo.getProcessInfo')).processInfo;
  const before = new Map(cpuBefore.map((x) => [x.id, x.cpuTime]));
  const cpuSeconds = cpuAfter.reduce(
    (n, x) => n + Math.max(0, x.cpuTime - (before.get(x.id) ?? x.cpuTime)),
    0,
  );
  log.cpu = {
    seconds: cpuSeconds,
    perCase: cpuSeconds / cases.length,
    elapsedMs: Math.round(performance.now() - started),
    scope:
      'CDP process cumulative CPU delta for processes present in both snapshots; excludes newly spawned and exited processes; includes startup and page overhead. Single owned browser.',
  };
  log.loadMs = result.loadMs;
  log.requests = [...new Set(requests.filter((u) => u.includes('/ocr/')))].map(
    (u) => u.replace(base, ''),
  );
  assert(
    log.requests.every((p) =>
      Object.hasOwn(OCR_HTTP_ASSETS, new URL(p, base).pathname),
    ),
    'unapproved OCR asset',
  );
  log.checks.localAssets = true;
  const format = (x) => {
    const s = x?.reading?.score;
    return s
      ? `${s.home} ${s.homeGoals}-${s.awayGoals} ${s.away} ${x.reading.clock}`
      : x?.round
        ? `ROUND ${x.round}`
        : null;
  };
  log.samples = [];
  for (const item of result.result) {
    const fixture = cases.find((x) => x.id === item.id),
      framePath = report + '.' + item.id + '.png';
    await writeFile(
      framePath,
      Buffer.from(item.frame.split(',')[1], 'base64'),
      { mode: 0o600, flag: 'wx' },
    );
    delete item.frame;
    item.expected = fixture.expected;
    item.oldValue = format(item.old);
    item.newValue = format(item.decision);
    item.oldPass = item.oldValue === item.expected;
    item.newPass = item.newValue === item.expected;
    log.samples.push(item);
  }
  log.summary = {
    cases: cases.length,
    oldPass: log.samples.filter((x) => x.oldPass).length,
    newPass: log.samples.filter((x) => x.newPass).length,
    oldTotalMs: log.samples.reduce((n, x) => n + x.topMs, 0),
    newTotalMs: log.samples.reduce(
      (n, x) => n + x.grabMs + x.readMs,
      0,
    ),
    grabTotalMs: log.samples.reduce((n, x) => n + x.grabMs, 0),
    positivePass: log.samples.filter((x) => x.expected && x.newPass).length,
    negativePass: log.samples.filter((x) => !x.expected && x.newPass).length,
  };
  assert.equal(
    log.summary.negativePass,
    cases.filter((c) => c.expected === null).length,
    'all conflict and negative cases must be suppressed',
  );
  assert(
    log.summary.positivePass >= 5,
    'at least five of seven positive samples must be read',
  );
  assert(
    ['upper-dark', 'upper-light', 'upper-with-ticker'].some(
      (id) => log.samples.find((x) => x.id === id).newPass,
    ),
    'upper scoreboard required',
  );
  assert(
    ['lower-dark', 'lower-light'].some(
      (id) => log.samples.find((x) => x.id === id).newPass,
    ),
    'lower football required',
  );
  assert(
    ['lower-round-4', 'lower-round-9'].some(
      (id) => log.samples.find((x) => x.id === id).newPass,
    ),
    'lower boxing required',
  );
  assert(
    log.cpu.perCase < 1,
    'less than one observed CPU core-second per generated sample',
  );
  log.checks.fixedGates = true;
} catch (e) {
  log.error = String(e?.message || e).slice(0, 400);
} finally {
  await context?.close().catch(() => {});
  if (owned)
    log.cleanup = await owned
      .close()
      .catch((e) => ({ passed: false, error: String(e.message) }));
  if (control) await new Promise((r) => control.server.close(r));
  log.passed = !!log.checks.fixedGates && !!log.cleanup?.passed;
  await writeFile(report, JSON.stringify(log, null, 2) + '\n', {
    mode: 0o600,
    flag: 'wx',
  });
  console.log(
    JSON.stringify({
      passed: log.passed,
      summary: log.summary,
      checks: log.checks,
      cleanup: log.cleanup?.passed,
      error: log.error,
    }),
  );
  process.exitCode = log.passed ? 0 : 1;
}

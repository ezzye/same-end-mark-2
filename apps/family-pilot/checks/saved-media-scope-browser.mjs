// Run from apps/family-pilot. Set PILOT_BROWSER, PILOT_VERSION and a fresh
// absolute PILOT_REPORT. Optional PILOT_BASELINE_APP uses an older checkout
// to write and read the very same records before the current checkout reads.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {isAbsolute, join} from 'node:path';
import {build} from 'esbuild';
import {launchOwnedBrowser} from './owned-browser.mjs';

const {PILOT_BROWSER: executablePath, PILOT_VERSION: version,
  PILOT_REPORT: reportPath, PILOT_BASELINE_APP: baseline} = process.env;
assert(executablePath && version && reportPath && isAbsolute(reportPath));
assert(!baseline || isAbsolute(baseline));
const fixture = await readFile(new URL('./fixtures/saved-media-scope.mjs', import.meta.url), 'utf8');
const hash = data => createHash('sha256').update(data).digest('hex');

async function compile(appDir) {
  const built = await build({stdin: {contents: fixture, resolveDir: join(appDir, 'checks/fixtures'), sourcefile: 'saved-media-scope.mjs'},
    bundle: true, write: false, format: 'iife', globalName: 'savedMediaFixture', platform: 'browser'});
  const code = built.outputFiles[0].text;
  const source = await readFile(appDir + '/src/social-feed-disk.ts');
  return {code, bundleSha256: hash(code), storageSourceSha256: hash(source)};
}

const current = await compile(process.cwd());
const previous = baseline ? await compile(baseline) : null;
const server = createServer((request, response) => {
  const arm = request.url === '/current.js' ? current : request.url === '/previous.js' ? previous : null;
  response.setHeader('Cache-Control', 'no-store');
  if (arm) {
    response.setHeader('Content-Type', 'application/javascript');
    response.end(arm.code);
  } else {
    response.setHeader('Content-Type', 'text/html');
    response.end('<!doctype html><title>Generated saved media scope check</title>');
  }
});

let owned, context, cleanup, stage = 'setup';
const report = {schema: 'same-end-saved-media-read-scope/1', browser: version,
  measurement: 'Number of records and media payload bytes returned by value reads from the native IndexedDB audio store. Each recorded row is classified first by namespace and then by family.',
  limits: 'Generated signed storage payloads on one desktop Chrome version. Audio bytes are generated test data. No measurement of physical disk I/O, timing, private media, playback, or phones.',
  runs: {}};
const bounded = async (promise, ms) => {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(Error('Check deadline reached')), ms);
  })]); } finally { clearTimeout(timer); }
};

try {
  await bounded(new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  }), 5000);
  owned = await launchOwnedBrowser({executablePath, version, label: 'saved-media-scope'});
  context = await owned.browser.newContext();
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.name));
  const base = 'http://127.0.0.1:' + server.address().port;
  async function load(arm) {
    await page.goto(base, {timeout: 5000});
    await page.addScriptTag({url: base + '/' + arm + '.js'});
  }

  stage = 'seed';
  await load(previous ? 'previous' : 'current');
  const seeded = await bounded(page.evaluate(() => savedMediaFixture.seedSavedMedia()), 40000);
  report.inventory = seeded.inventory;

  async function observe(name, {bundleSha256, storageSourceSha256}) {
    stage = name + '-read';
    const reads = await bounded(page.evaluate(seed => savedMediaFixture.readSavedMedia(seed), seeded), 20000);
    report.runs[name] = {storageSourceSha256, bundleSha256, verifiedSavedOutput: true, reads};
    return reads;
  }

  if (previous) {
    const reads = await observe('previous', previous);
    const {activeAudio, activeStills, otherAudio, otherStills} = seeded.inventory;
    const otherNamespace = {records: otherAudio.records + otherStills.records, bytes: otherAudio.bytes + otherStills.bytes};
    assert.deepEqual(reads, {
      audio: {returned: activeAudio.records, matching: activeAudio, otherNamespace, otherFamily: activeStills},
      stills: {returned: activeStills.records, matching: activeStills, otherNamespace, otherFamily: activeAudio},
    });
  }

  await load('current');
  const scoped = await observe('current', current);
  const expected = await page.evaluate(inventory => savedMediaFixture.expectedScopedReads(inventory), seeded.inventory);
  assert.deepEqual(scoped, expected);
  assert.deepEqual(pageErrors, []);
} catch (error) {
  report.failure = {stage, name: error.name};
  // Fixture identifiers and generated raw records are not part of the receipt.
  if (error.name === 'AssertionError' || error.message.startsWith('page.evaluate:')) {
    console.error(error.message.split('\n')[0]);
  }
} finally {
  const cleanupErrors = [];
  if (context) await bounded(context.close(), 10000).catch(() => cleanupErrors.push('context'));
  if (owned) cleanup = await owned.close().catch(() => cleanupErrors.push('browser'));
  server.closeAllConnections();
  if (server.listening) await bounded(new Promise(resolve => server.close(resolve)), 5000)
    .catch(() => cleanupErrors.push('server'));
  report.cleanup = {passed: cleanup?.passed === true && cleanupErrors.length === 0, errors: cleanupErrors};
}

report.passed = !report.failure && report.cleanup.passed;
await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n', {mode: 0o600, flag: 'wx'});
console.log(JSON.stringify(report));
if (!report.passed) process.exitCode = 1;

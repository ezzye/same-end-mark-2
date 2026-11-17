// Run from apps/family-pilot after npm run build. The fixture and report stay private.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { open, readFile, stat } from 'node:fs/promises';
import { dirname, extname, isAbsolute, resolve } from 'node:path';
import { build } from 'esbuild';
import { OCR_HTTP_ASSETS, OCR_RUNTIME } from '../ocr-assets.mjs';
import { createControlServer } from '../server.mjs';
import { launchResourceBrowser } from './owned-resource-browser.mjs';

const { PILOT_BROWSER, PILOT_VERSION, PILOT_SCORE_FIXTURE, PILOT_REPORT } = process.env;
assert([PILOT_BROWSER, PILOT_SCORE_FIXTURE, PILOT_REPORT].every(p => p && isAbsolute(p)) && PILOT_VERSION,
  'Set the pinned browser, version, absolute private fixture and fresh report paths.');
const dir = await stat(dirname(PILOT_REPORT));
assert(dir.isDirectory() && dir.uid === process.getuid() && !(dir.mode & 0o077), 'Use a private report directory.');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const bytes = await readFile(PILOT_SCORE_FIXTURE);
const { samples } = JSON.parse(bytes);
assert(Array.isArray(samples) && samples.length > 0 && samples.length <= 32, 'Provide 1–32 labelled sample positions.');
const ids = new Set();
for (const sample of samples) {
  assert(typeof sample.id === 'string' && /^[\w-]{1,64}$/.test(sample.id) && !ids.has(sample.id), 'Use unique sample IDs.');
  ids.add(sample.id);
  assert(typeof sample.file === 'string' && /^(?:\.mp4|\.mov|\.mkv|\.webm)$/i.test(extname(sample.file))
    && Number.isFinite(sample.seconds) && sample.seconds >= 0, 'A local recording and a nonnegative offset are required.');
  sample.file = resolve(dirname(PILOT_SCORE_FIXTURE), sample.file);
  assert((await stat(sample.file)).isFile(), 'Recording must be a local file.');
  if (sample.expected != null) {
    const e = sample.expected;
    assert(typeof e.home === 'string' && typeof e.away === 'string' &&
      [e.homeGoals,e.awayGoals].every(n => Number.isSafeInteger(n) && n >= 0), 'Invalid expected score.');
  }
}

const report = { fixtureSha256: sha(bytes), browser: PILOT_VERSION, samples: [], unexpectedRequests: 0 };
const receipt = await open(PILOT_REPORT, 'wx', 0o600);
let server, owner, context;
try {
  const module = await build({ entryPoints: ['src/screen-reading.ts'], bundle: true, format: 'esm', write: false });
  server = createControlServer({ testMode: true, iceServers: [] });
  await new Promise((ok, fail) => {server.server.once('error', fail);server.server.listen(0, '127.0.0.1', ok);});
  const origin = 'http://127.0.0.1:' + server.server.address().port;
  owner = await launchResourceBrowser({ executablePath: PILOT_BROWSER, version: PILOT_VERSION, label: 'recorded-scoreboard', headless: false });
  context = await owner.browser.newContext({ serviceWorkers: 'block' });
  let frame;
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) {
      if (url.pathname === '/trial') return route.fulfill({contentType:'text/html', body:'<!doctype html><title>Local scoreboard check</title>'});
      if (url.pathname === '/module.js') return route.fulfill({contentType:'text/javascript', body:Buffer.from(module.outputFiles[0].contents)});
      if (url.pathname === '/frame.png' && frame) return route.fulfill({contentType:'image/png', headers:{'Cache-Control':'no-store'}, body:frame});
      if (Object.hasOwn(OCR_HTTP_ASSETS, url.pathname)) return route.continue();
    }
    report.unexpectedRequests++;
    return route.abort();
  });
  const page = await context.newPage();
  await page.goto(origin+'/trial');
  await page.evaluate(async runtime => {
    const url = path => new URL(path, location.origin).href;
    window.api = await import('/module.js');
    const {createScreenReadingEngine} = await import(url(runtime.engine));
    window.reader = await createScreenReadingEngine({ worker:url(runtime.worker), core:url(runtime.core), lang:url(runtime.lang) });
  }, OCR_RUNTIME);
  let previous;
  for (const sample of samples) {
    assert(!owner.resources.stop, 'Browser resource guard stopped the trial.');
    frame = execFileSync('ffmpeg', ['-nostdin','-v','error','-protocol_whitelist','file,pipe','-ss',String(sample.seconds),
      '-i',sample.file,'-frames:v','1','-f','image2pipe','-vcodec','png','pipe:1'], {maxBuffer:24*1024*1024,timeout:20000});
    assert(frame.length, 'No video frame at this offset.');
    const continuous=previous?.file===sample.file && sample.seconds>previous.seconds && sample.seconds-previous.seconds<=25;
    previous=sample;
    const {score,ms} = await page.evaluate(async continuous => {
      const bitmap = await createImageBitmap(await (await fetch('/frame.png',{cache:'no-store'})).blob());
      const start = performance.now();
      let crops;
      try {crops = await window.api.cropScreenReadingFrame(bitmap,continuous?window.priorRegion:undefined);} finally {bitmap.close();}
      if (!crops) throw Error('Frame could not be sampled');
      const decision = await window.api.readScreenReadingFrame(crops,window.reader);
      window.priorRegion=decision.hint;
      return {score:decision.reading?.score ?? null, ms:Math.round(performance.now()-start)};
    },continuous);
    const e = sample.expected;
    let outcome = 'unlabelled';
    if (Object.hasOwn(sample,'expected')) {
      if (!score) outcome = e ? 'missed' : 'correctly-withheld';
      else outcome = e && ['home','homeGoals','away','awayGoals'].every(k => score[k] === e[k]) ? 'correct' : 'wrong';
    }
    report.samples.push({id:sample.id, seconds:sample.seconds, frameSha256:sha(frame), score, outcome, ms});
    frame = undefined;
  }
  await page.evaluate(() => window.reader.close());
  assert.equal(report.unexpectedRequests,0,'Unexpected network request.');
  report.completed = true;
} catch (error) {
  report.failure = String(error.message).slice(0,400);
  process.exitCode = 1;
} finally {
  try {
    await context?.close();
  } finally {
    try {if (owner) report.cleanup = (await owner.close()).passed;}
    finally {
      if (server) await new Promise(done => server.server.close(done));
      const counts = {correct:0, 'correctly-withheld':0, missed:0, wrong:0, unlabelled:0};
      for (const sample of report.samples) counts[sample.outcome]++;
      report.counts = counts;
      const labelled = report.samples.length - counts.unlabelled;
      if (!report.completed || !report.cleanup) report.verdict = 'incomplete';
      else if (!labelled) report.verdict = 'observations-only';
      else if (counts.wrong || counts.missed) report.verdict = 'failed';
      else report.verdict = 'passed-labelled-samples';
      await receipt.writeFile(JSON.stringify(report,null,2)+'\n');
      await receipt.close();
    }
  }
}
if (report.verdict !== 'passed-labelled-samples') process.exitCode = report.verdict === 'observations-only' ? 2 : 1;

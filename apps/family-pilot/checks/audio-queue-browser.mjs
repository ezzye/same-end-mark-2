// Isolate the audio queue with Web Audio and Opus. The native AVC/AAC tab trial is recorded separately in ADR-079.
// AUDIO_QUEUE_REPORT=/absolute/private/result.json node checks/audio-queue-browser.mjs
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile, writeFile} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
import {execFileSync} from 'node:child_process';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const reportPath = process.env.AUDIO_QUEUE_REPORT ?? '';
assert(isAbsolute(reportPath), 'Set AUDIO_QUEUE_REPORT to a private absolute output path');
async function captureBundle(queue) {
  let verified = false;
  const plugin = {name: 'compare-audio-queue', setup(builder) {
    builder.onLoad({filter: /mediabunny[\\/]dist[\\/]modules[\\/]src[\\/]media-source\.js$/}, async ({path}) => {
      const code = await readFile(path, 'utf8');
      assert.equal(code.split('maxBufferSize: 3000').length, 2, 'Pinned sound queue missing or ambiguous');
      verified = true;
      return {contents: code.replace('maxBufferSize: 3000', 'maxBufferSize: ' + queue), loader: 'js'};
    });
  }};
  const result = await build({entryPoints: ['checks/audio-queue-browser-fixture.ts'], bundle: true,
    format: 'iife', write: false, plugins: [plugin]});
  assert(verified);
  return result.outputFiles[0].text;
}

// This fixture has identical channels and continuous tone, including before and after the hold.
function measure(encoded) {
  const rate = 48000;
  const pcm = execFileSync('ffmpeg', ['-v','error','-i','pipe:0','-ac','1','-ar',String(rate),'-f','s16le','pipe:1'],
    {input: Buffer.from(encoded,'base64'), maxBuffer: 16 * 1024 * 1024});
  const frames = pcm.length / 2;
  let run = 0, longest = 0, quiet = 0, audibleBefore = 0, audibleAfter = 0;
  for (let i = 0; i < frames; i++) {
    const amplitude = Math.abs(pcm.readInt16LE(i * 2));
    if (i < rate && amplitude > 1000) audibleBefore++;
    if (i >= frames - rate && amplitude > 1000) audibleAfter++;
    if (amplitude <= 40) { run++; continue; }
    // Ignore codec lead-in and tail. Count interior near-silence of at least 5 ms.
    if (i - run > 0 && run >= rate / 200) { quiet += run; longest = Math.max(longest, run); }
    run = 0;
  }
  assert(audibleBefore > rate / 2 && audibleAfter > rate / 2, 'Decoded tone required in first and last second');
  return {seconds: frames / rate, quietSeconds: quiet / rate, longestGap: longest / rate};
}

const report = {passed: false, runs: []};
let browser, server;
try {
  const bundles = new Map();
  for (const size of [256, 3000]) bundles.set('/' + size + '.js', await captureBundle(size));
  server = createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost');
    if (bundles.has(url.pathname)) {
      response.setHeader('content-type', 'text/javascript'); response.end(bundles.get(url.pathname));
    } else {
      const queue = url.searchParams.get('queue') === '256' ? 256 : 3000;
      response.setHeader('content-type', 'text/html');
      response.end(`<!doctype html><title>Audio queue</title><script src="/${queue}.js"></script>`);
    }
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({args:['--autoplay-policy=no-user-gesture-required'],
    ...(process.env.PILOT_BROWSER ? {executablePath: process.env.PILOT_BROWSER} : {})});
  report.browser = browser.version();
  for (const holdMs of [0, 6000, 12000]) {
    const pair = [];
    for (const queue of [256, 3000]) {
      const page = await browser.newPage();
      try {
        await page.goto(base + '/?queue=' + queue);
        const audio = await page.evaluate(ms => window.runCapture(ms), holdMs);
        const observation = {queue, holdMs, ...measure(audio)};
        pair.push(observation);
        report.runs.push(observation);
      } finally { await page.close(); }
    }
    const [old, current] = pair;
    const minimumSeconds = 3 + holdMs * 2 / 1000;
    for (const result of pair) assert(result.seconds >= minimumSeconds, 'Recording truncated');
    assert(Math.abs(old.seconds - current.seconds) < 1, 'Different capture windows');
    if (holdMs) assert(old.longestGap >= holdMs / 1000 - 3, 'Old queue must reproduce an internal hole');
    else assert.equal(old.quietSeconds, 0);
    assert.equal(current.quietSeconds, 0, 'The tone should continue during and after the hold');
  }
  report.passed = true;
} catch (error) {
  report.error = String(error?.message ?? error).slice(0,600);
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (server) await new Promise(resolve => server.close(resolve));
  await writeFile(reportPath, JSON.stringify(report, null, 2), {mode: 0o600});
  console.log(JSON.stringify(report));
}

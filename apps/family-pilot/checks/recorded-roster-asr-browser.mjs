// Private recorded-audio experiment with the built production worker, model,
// silence rule and roster builder. Does not open a room or make a provider call.
import assert from 'node:assert/strict';
import {createHash, randomBytes} from 'node:crypto';
import {readFile, realpath, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {dirname, isAbsolute, join, relative, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {ASR_MODEL, ASR_RUNTIME, ASR_HTTP_ASSETS} from '../asr-assets.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';
import {validateEditorContext} from '../editor-contract.mjs';

const [manifestPath, expected, rubricPath, rubricSha256, target] = process.argv.slice(2);
const {PILOT_BROWSER:executablePath, PILOT_VERSION:version} = process.env;
assert(process.argv.length === 7 && [manifestPath, rubricPath, target, executablePath].every(isAbsolute) && version,
  'Supply ABS_AUDIO_MANIFEST SHA256 ABS_RUBRIC SHA256 ABS_NEW_TRANSCRIPTS with PILOT_BROWSER and PILOT_VERSION.');
const repo = await realpath(fileURLToPath(new URL('../../../', import.meta.url)));
for (const path of [manifestPath, rubricPath, dirname(target)]) {
  const rel = relative(repo, await realpath(path));
  assert(rel === '..' || rel.startsWith('..' + sep), 'Keep user audio, rubrics and outputs outside this repository.');
}
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const privateWrite = (path, value) => writeFile(path, JSON.stringify(value, null, 2) + '\n', {flag:'wx', mode:0o600});

const manifestBytes = await readFile(manifestPath);
assert.equal(sha(manifestBytes), expected);
const manifest = JSON.parse(manifestBytes);
assert.equal(manifest.schema, 'matched-asr-roster-audio-v1');
assert.equal(manifest.sampleRate, 16000);
assert(Array.isArray(manifest.cases) && manifest.cases.length === 5);
validateEditorContext({...manifest.context, listing:manifest.listing});
const rubricBytes = await readFile(rubricPath);
assert.equal(sha(rubricBytes), rubricSha256);
const rubric = JSON.parse(rubricBytes);
assert.equal(rubric.audioManifestSha256, expected, 'Rubric was not frozen for this audio.');
assert.deepEqual(rubric.cases.map(entry => entry.id), manifest.cases.map(entry => entry.id));

const fixture = await build({entryPoints:['checks/recorded-roster-asr-fixture.ts'], bundle:true, write:false,
  format:'iife', platform:'browser', logLevel:'silent'});
const model = await readFile('.local/asr/ggml-tiny.en-q5_1.bin');
assert.equal(sha(model), ASR_MODEL.sha256);
const routes = new Map();
function route(path, body, type) { routes.set(path, {body, type}); }
route('/', Buffer.from('<!doctype html><meta charset="utf-8"><title>Saved-footage ASR check</title><script src="/fixture.js"></script>'), 'text/html');
route('/fixture.js', fixture.outputFiles[0].contents, 'text/javascript');
route('/model', model, 'application/octet-stream');
const runtime = {};
for (const path of [ASR_RUNTIME.worker, ASR_RUNTIME.script, ASR_RUNTIME.wasm]) {
  const asset = ASR_HTTP_ASSETS[path];
  const bytes = await readFile('dist' + path);
  runtime[path] = sha(bytes);
  if (asset.sha256) assert.equal(runtime[path], asset.sha256);
  if (asset.bytes) assert.equal(bytes.length, asset.bytes);
  route(path, bytes, asset.mime);
}
for (const passage of manifest.cases) {
  assert(/^[a-z-]+$/.test(passage.id) && passage.pcmFile === passage.id + '.f32le');
  const bytes = await readFile(join(dirname(manifestPath), passage.pcmFile));
  assert.equal(sha(bytes), passage.pcmSha256);
  assert.equal(bytes.length, (passage.endMs - passage.startMs) * 64);
  let prior = 0;
  for (const chunk of passage.chunks) {
    assert.equal(prior, chunk.startSample);
    assert(chunk.endSample - chunk.startSample >= 16000 && chunk.endSample - chunk.startSample <= 160000);
    assert.equal(sha(bytes.subarray(chunk.startSample * 4, chunk.endSample * 4)), chunk.sha256);
    prior = chunk.endSample;
  }
  assert.equal(prior * 4, bytes.length);
  route('/pcm/' + passage.id, bytes, 'application/octet-stream');
}

const requests = [];
const blocked = [];
let owned, context;
const server = createServer((request, response) => {
  const entry = request.method === 'GET' && routes.get(request.url);
  if (!entry) {
    response.writeHead(404).end();
    return;
  }
  requests.push(request.url);
  response.writeHead(200, {'content-type':entry.type, 'content-length':entry.body.length, 'cache-control':'no-store',
    'content-security-policy':"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self'"});
  response.end(entry.body);
});
const order = randomBytes(1)[0] % 2 ? ['baseline','hinted'] : ['hinted','baseline'];
let actual, failure;
try {
  await new Promise((resolve, reject) => server.once('error', reject).listen(0,'127.0.0.1',resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  owned = await launchOwnedBrowser({executablePath, version, label:'recorded-roster-asr',
    args:['--disable-background-networking', '--disable-component-update', '--disable-sync']});
  context = await owned.browser.newContext({serviceWorkers:'block'});
  await context.route('**/*', request => {
    const parsed = new URL(request.request().url());
    if (parsed.origin !== origin) {
      blocked.push(parsed.origin);
      return request.abort();
    }
    return request.continue();
  });
  const page = await context.newPage();
  await page.goto(origin, {timeout:15000});
  let timer;
  try {
    actual = await Promise.race([
      page.evaluate(({manifest, order}) => globalThis.recordedRosterAsr.run(manifest, order), {manifest, order}),
      new Promise((_, reject) => { timer = setTimeout(() => reject(Error('ASR check exceeded six minutes.')), 360000); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
} catch (error) {
  failure = error;
} finally {
  await context?.close();
  const audit = await owned?.close();
  await new Promise(resolve => server.close(resolve));
  if (!failure && !audit?.passed) failure = Error('Owned browser cleanup was not confirmed.');
}
if (failure) throw failure;
assert.equal(blocked.length, 0, 'Unexpected browser request.');
assert.equal(actual.workers.length, 2);
assert(actual.workers.every(worker => worker.terminated));
const byArm = Object.fromEntries(actual.results.map(result => [result.arm, result.cases]));
let applied = 0;
const cases = manifest.cases.map(({id, startMs, endMs}, index) => {
  const {baseline, hinted} = Object.fromEntries(Object.entries(byArm).map(([arm, observed]) => {
    assert.equal(observed[index].id, id);
    return [arm, observed[index].chunks];
  }));
  for (let chunk = 0; chunk < baseline.length; chunk++) {
    const a = baseline[chunk], b = hinted[chunk];
    assert(a.sha256 === b.sha256 && a.silent === b.silent);
    assert.equal(a.hintTokens, 0);
    if (!b.silent) {
      assert(b.hintTokens > 0, 'A hinted window did not report applied hints.');
      applied++;
    }
  }
  const flatten = chunks => chunks.flatMap(chunk => chunk.segments);
  return {id, startMs, endMs, baseline:flatten(baseline), hinted:flatten(hinted), chunks:{baseline, hinted}};
});
await privateWrite(target, {
  provenance:{audioManifestSha256:expected, rubricSha256, runtime, browserVersion:version,
    browserSha256:sha(await readFile(executablePath)), modelSha256:ASR_MODEL.sha256,
    fixtureSha256:sha(fixture.outputFiles[0].contents), matching:'Identical SHA-256 at each worker message',
    order, applied, requests, workerLifecycle:actual.workers},
  context:manifest.context,
  listing:manifest.listing,
  hints:actual.hints,
  cases,
});
console.log(JSON.stringify({cases:cases.length, applied, workers:actual.workers.length, exactPcm:true}));

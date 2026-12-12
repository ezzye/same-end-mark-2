// A real-provider test for the dedicated London test zone. Run web-source-london.zsh.
import {createServer} from 'node:http';
import {createHash, randomBytes, randomUUID} from 'node:crypto';
import {open} from 'node:fs/promises';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {build} from 'esbuild';
import {bunnyStorage, makeWebSourceHandler, publicWebSource, sweepWebSource, webSourceSettings} from '../infra/web-source.mjs';

const zone = 'sameend-test-london';
const pullBase = 'https://' + zone + '.b-cdn.net';
// Use the actual live path so a path-specific CDN rule applies to the proof as well.
const prefix = 'live';
const roomId = randomUUID(), hostToken = randomUUID();
const stop = new AbortController();
const report = {zone, prefix, startedAt:new Date().toISOString(), browsers:{}, pass:false};
function fragment(label) {
  const body = randomBytes(120000);
  const hash = createHash('sha256').update(body).digest('hex');
  return {label, body, hash, key:hash + '.m4s', readUrl:pullBase + '/' + prefix + '/' + hash + '.m4s'};
}
const objects = ['Chrome', 'Safari', 'fresh'].map(fragment);
const validationControls = ['short body','damaged body'].map(fragment);
const ownedKeys = new Set([...objects, ...validationControls].map(object => object.key));

function probeStore(store, keys) {
  // The test may share the live folder with other runs. Every stage, including recovery, is confined to
  // the random content hashes generated in this process. Never run the periodic sweep over the whole folder.
  function assertOwned(key) {
    check(keys.has(key), 'Refusing to touch a fragment outside this test');
  }
  return {
    list: async () => (await store.list()).filter(item => keys.has(item.key)),
    async remove(key) { assertOwned(key); return store.remove(key); },
    async removeExpired(items) {
      for (const item of items) assertOwned(item.key);
      return store.removeExpired(items);
    },
  };
}

class CheckError extends Error {}
function check(condition, message) {
  if (!condition) throw new CheckError(message);
}
const pause = ms => sleep(ms, undefined, {signal:stop.signal});
const signal = () => AbortSignal.any([stop.signal, AbortSignal.timeout(10000)]);
const cdnGet = object => fetch(object.readUrl, {redirect:'error', signal:signal()});
function cacheHeaders(response) {
  const headers = {};
  const age = response.headers.get('age'), marker = response.headers.get('cdn-cache');
  if (/^\d{1,10}$/.test(age)) headers.age = age;
  if (['HIT','MISS','EXPIRED','STALE','BYPASS','REVALIDATED','DYNAMIC'].includes(marker)) headers['cdn-cache'] = marker;
  for (const name of ['date','expires']) {
    const ms = Date.parse(response.headers.get(name));
    if (Number.isFinite(ms)) headers[name] = new Date(ms).toUTCString();
  }
  const control = response.headers.get('cache-control');
  if (control != null) {
    headers['cache-control'] = control.split(',').slice(0,32).map(v => v.trim().toLowerCase()).map(v => {
      if (/^(no-store|no-cache|must-revalidate|private|public|immutable)$/.test(v)) return v;
      const ttl = /^(max-age|s-maxage|stale-if-error|stale-while-revalidate)=(.*)$/.exec(v);
      if (ttl) return ttl[1] + '=' + (/^"?\d{1,10}"?$/.test(ttl[2]) ? ttl[2] : 'invalid');
      return '';
    }).filter(Boolean).join(', ');
  }
  return headers;
}
function shortClientCache(headers) {
  const directives = (headers['cache-control'] ?? '').toLowerCase().split(',').map(text => text.trim());
  if (directives.includes('no-store') || directives.includes('no-cache')) return true;
  if (directives.some(text => /^(stale-if-error|stale-while-revalidate)=(?!0$)/.test(text))) return false;
  const ages = directives.filter(text => text.startsWith('max-age='));
  if (ages.length) return ages.length === 1 && /^max-age="?\d+"?$/.test(ages[0]) && Number(ages[0].slice(8).replaceAll('"','')) <= 30;
  const lifetime = Date.parse(headers.expires) - Date.parse(headers.date);
  return Number.isFinite(lifetime) && lifetime <= 30000;
}
async function warmRead(object, row) {
  let status = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await cdnGet(object);
    const bytes = await response.arrayBuffer();
    check(response.ok && createHash('sha256').update(Buffer.from(bytes)).digest('hex') === object.hash, 'Unexpected bytes on CDN repeat read');
    status = response.headers.get('cdn-cache');
    if (status === 'HIT') {
      row.warmHeaders = cacheHeaders(response);
      row.shortBrowserCache = shortClientCache(row.warmHeaders);
      return status;
    }
    await pause(200);
  }
  throw new CheckError('The CDN did not report HIT on a repeat read');
}
function openBrowser(name, url) {
  // The child only receives a loopback address and no stdin or process secrets.
  return new Promise((resolve, reject) => {
    const child = spawn('/usr/bin/open', ['-a', name === 'Chrome' ? 'Google Chrome' : 'Safari', url], {stdio:'ignore', env:{PATH:'/usr/bin:/bin'}});
    child.on('error', reject);
    child.on('exit', code => code === 0 ? resolve() : reject(new CheckError('Could not open ' + name)));
  });
}
export function browserJob(object, row) {
  const done = Promise.withResolvers();
  return {
    object, row, done:done.promise, started:false, finishing:false, received:false, drainUntil:0,
    finish(error) {
      if (row.verdict) return;
      row.verdict = error ? 'failed' : 'passed';
      if (error) row.reason = error instanceof CheckError ? error.message : object.label + ' browser check interrupted';
      done.resolve();
    },
  };
}

export async function waitForBrowsers(jobs, launch, until) {
  const stopPending = () => {
    for (const job of jobs.values()) job.finish(new CheckError('Browser result timed out or interrupted'));
  };
  until.addEventListener('abort', stopPending, {once:true});
  try {
    if (until.aborted) stopPending();
    else for (const [id, job] of jobs) launch(job.object.label, id).catch(error => job.finish(error));
    await Promise.all([...jobs.values()].map(job => job.done));
    for (const {row} of jobs.values()) if (row.verdict === 'failed') throw new CheckError(row.reason);
  } finally {
    until.removeEventListener('abort', stopPending);
  }
}

const integer = (n, min, max) => Number.isSafeInteger(n) && n >= min && n <= max ? n : null;
export function browserResult(object, row, data) {
  row.put = integer(data.put,100,599);
  row.get = integer(data.get,100,599);
  row.bytes = integer(data.bytes,0,2*1024*1024);
  row.verifiedAfterPutMs = integer(data.verifiedAfterPutMs,0,120000);
  row.browserRequestCacheMode = data.browserRequestCacheMode === 'no-store' ? 'no-store' : null;
  row.attempts = (Array.isArray(data.attempts) ? data.attempts : []).slice(0,12)
    .filter(a => a && ['PUT','GET'].includes(a.method)).map(a => ({
      method:a.method, startMs:integer(a.startMs,0,120000), endMs:integer(a.endMs,0,120000),
      status:integer(a.status,100,599), ageSeconds:integer(a.ageSeconds,0,9999999999),
      cdnCache:['HIT','MISS','EXPIRED','STALE','BYPASS','REVALIDATED','DYNAMIC'].includes(a.cdnCache) ? a.cdnCache : null,
      cacheControl:Array.isArray(a.cacheControl) ? a.cacheControl.slice(0,8).filter(v => typeof v === 'string' &&
        /^(no-store|no-cache|must-revalidate|private|public|immutable|(?:s-maxage|max-age)=\d{1,10})$/.test(v)) : null,
    }));
  row.verified = data.verified === true;
  check(row.verified && row.bytes === object.body.length && row.put >= 200 && row.put < 300 && row.get === 200, object.label + ' browser PUT or verified GET failed');
  check(row.verifiedAfterPutMs !== null && row.verifiedAfterPutMs <= 2000, object.label + ' missed the two-second GET deadline');
}

async function runBrowsers(signer, settings) {
  const bundle = await build({entryPoints:[fileURLToPath(new URL('./web-source-london-browser.mjs', import.meta.url))],
    bundle:true, write:false, platform:'browser', target:'es2022', logLevel:'silent'});
  const jobs = new Map(objects.slice(0,2).map(object => [randomUUID(), browserJob(object, report.browsers[object.label] = {})]));
  report.browserAttemptClock = 'Monotonic milliseconds from receipt of the signed fixture to fetch start and response headers or network failure.';
  report.browserBundleSha256 = createHash('sha256').update(bundle.outputFiles[0].contents).digest('hex');
  const page = '<!doctype html><meta name="referrer" content="no-referrer"><title>Same End London cache test</title>' +
    '<h1>London cache test</h1><p>Checking one synthetic fragment. This tab will update when finished.</p><script src="/probe.js"></script>';
  const handlers = new Set();
  let origin;
  const server = createServer((req, res) => {
    let job;
    async function handle() {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; connect-src 'self' " + settings.pullBase + ' ' + settings.uploadOrigin);
      if (req.headers.host !== new URL(origin).host) return res.writeHead(403).end();
      if (req.method === 'GET' && req.url === '/probe.js') return res.writeHead(200, {'Content-Type':'text/javascript'}).end(bundle.outputFiles[0].contents);
      const [, path, action] = req.url.split('/');
      job = jobs.get(path);
      if (!job || job.row.verdict || req.url !== '/' + path + (action ? '/' + action : '')) return res.writeHead(404).end();
      const {object, row} = job;
      if (!action && req.method === 'GET') return res.writeHead(200, {'Content-Type':'text/html;charset=utf-8'}).end(page);
      if (req.method !== 'POST' || req.headers.origin !== origin) return res.writeHead(403).end();
      if (action === 'begin' && !job.started) {
        job.started = true;
        const ua = req.headers['user-agent'] || '';
        const version = object.label === 'Chrome' ? ua.match(/Chrome\/(\d+)/) : !/Chrome\//.test(ua) && ua.match(/Version\/([\d.]+).*Safari\//);
        check(version, 'Unexpected browser for the ' + object.label + ' check');
        row.version = version[1].slice(0,32);
        const early = await cdnGet(object);
        row.earlyGet = early.status;
        await early.body?.cancel();
        check(early.status === 404, 'Missing fragment did not return 404 before PUT');
        const signed = await signer(object);
        if (job.row.verdict || res.destroyed) return res.end();
        const expirySeconds = Number(new URL(signed.url).searchParams.get('X-Amz-Expires'));
        // A tab can disappear after receiving a grant. Hold cleanup past its validity and the uploader's in-flight timeout.
        job.drainUntil = performance.now() + expirySeconds*1000 + 10000;
        return res.writeHead(200, {'Content-Type':'application/json'}).end(JSON.stringify({
          body:object.body.toString('base64'), sha256:object.hash, place:publicWebSource(settings).webSource, signed
        }));
      }
      if (action === 'finish' && job.started && !job.finishing) {
        job.finishing = true;
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          check(body.length <= 8192,'Browser result exceeded its size bound');
        }
        if (job.row.verdict) return res.end();
        const data = JSON.parse(body);
        check(data !== null && typeof data === 'object' && !Array.isArray(data), 'Invalid browser result');
        job.received = true;
        browserResult(object, row, data);
        row.repeatRead = await warmRead(object, row);
        job.finish();
        return res.writeHead(200).end();
      }
      res.writeHead(404).end();
    }
    const running = handle().catch(error => {
      job?.finish(error);
      if (!res.headersSent && !res.destroyed) res.writeHead(500);
      res.end();
    }).finally(() => handlers.delete(running));
    handlers.add(running);
  });
  try {
    await new Promise((ok, no) => {server.once('error', no); server.listen(0, '127.0.0.1', ok);});
    origin = 'http://127.0.0.1:' + server.address().port;
    await waitForBrowsers(jobs, (label,id) => openBrowser(label,origin + '/' + id),
      AbortSignal.any([stop.signal, AbortSignal.timeout(120000)]));
  } finally {
    server.close();
    server.closeAllConnections();
    await Promise.allSettled([...handlers]);
    const cutoff = Math.max(0,...[...jobs.values()].filter(job => !job.received).map(job => job.drainUntil));
    if (cutoff > performance.now()) await sleep(cutoff - performance.now());
  }
}
async function qualify(settings, store) {
  const handler = makeWebSourceHandler(async (id, token) => id === roomId && token === hostToken, settings);
  const sign = async object => {
    const result = await handler({roomId, hostToken, sha256:object.hash, bytes:object.body.length});
    check(result.status === 200, 'Room signer refused the synthetic fragment');
    return result.data;
  };
  check((await store.list()).length === 0, 'Unexpected collision with this run’s synthetic hashes');
  report.ownedObjectsAbsentBeforeRun = true;
  report.stage = 'Signed length and checksum validation on synthetic fragments';
  report.invalidUpload = {};
  for (const control of validationControls) {
    const signed = await sign(control);
    const body = control.label === 'short body' ? control.body.subarray(0, control.body.length - 1) : Buffer.from(control.body);
    if (control.label === 'damaged body') body[0] ^= 1;
    const response = await fetch(signed.url, {method:'PUT', body, redirect:'error', signal:signal(),
      headers:{'Content-Type':signed.contentType, 'x-amz-checksum-sha256':signed.checksumSha256}});
    await response.body?.cancel();
    report.invalidUpload[control.label] = response.status;
    check(response.status >= 400 && response.status < 500 && response.status !== 429,
      'Provider did not reject a synthetic upload with a ' + control.label);
  }
  check((await store.list()).length === 0, 'Invalid upload validation left a synthetic object');
  report.stage = 'Chrome and Safari signed PUT, cold GET and warm GET';
  await runBrowsers(sign, settings);
  const old = await store.list();
  check(old.length === 2 && objects.slice(0,2).every(object => old.some(row => row.key === object.key)), 'Storage did not list both browser uploads');
  for (const row of old) check(Number.isFinite(row.changedAtMs) && row.changedAtMs >= Date.parse(report.startedAt) - 5000 &&
    row.changedAtMs <= Date.now() + 5000, 'Provider timestamp inconsistent with recorded UTC upload window');
  console.log('Both browsers passed. Waiting for the two uploads to age before adding the fresh control.');
  await pause(Math.max(0, Math.max(...old.map(row => row.changedAtMs)) + 65000 - Date.now()));
  const fresh = objects[2];
  async function putFresh() {
    const signed = await sign(fresh);
    const headers = {'Content-Type':signed.contentType, 'x-amz-checksum-sha256':signed.checksumSha256};
    const response = await fetch(signed.url, {method:'PUT', headers, body:fresh.body, redirect:'error', signal:signal()});
    await response.body?.cancel();
    check(response.ok, 'PUT of fresh control failed');
  }
  report.stage = 'Concurrent refresh of an init fragment during a sweep';
  await putFresh();
  const staleSnapshot = (await store.list()).find(row => row.key === fresh.key);
  check(Number.isFinite(staleSnapshot?.changedAtMs), 'Storage did not list fresh control');
  await pause(1300);
  await putFresh();
  const refreshed = (await store.list()).find(row => row.key === fresh.key);
  check(refreshed?.changedAtMs > staleSnapshot.changedAtMs, 'Storage did not advance LastModified after refresh');
  const refused = await store.removeExpired([staleSnapshot]);
  check(refused.includes(fresh.key) && (await store.list()).some(row => row.key === fresh.key),
    'Provider did not preserve the refreshed control during a stale conditional delete');
  report.refreshedControlPreserved = true;
  report.stage = 'Sixty-second sweep with two old fragments and a fresh control';
  const before = await store.list(), now = Date.now();
  check(before.length === objects.length, 'Could not find exactly the three synthetic fragments');
  report.listing = before.map(row => {
    const object = objects.find(o => o.key === row.key);
    check(object && Number.isFinite(row.changedAtMs), 'Unexpected key or timestamp in the test prefix');
    return {label:object.label, modifiedUtc:new Date(row.changedAtMs).toISOString(), ageSeconds:(now-row.changedAtMs)/1000};
  });
  check(report.listing.every(row => row.label === 'fresh' ? row.ageSeconds >= -5 && row.ageSeconds <= 10 : row.ageSeconds > 60),
    'Fresh and expired UTC timestamps did not straddle the sweep cutoff');
  const swept = await sweepWebSource({...store, lifetimeSeconds:60, now});
  report.sweep = {seen:swept.seen, old:swept.old, removed:swept.removed, failed:swept.failed.length};
  const after = await store.list();
  check(swept.removed === 2 && !swept.failed.length && after.length === 1 && after[0].key === fresh.key, 'Sweep did not preserve only the fresh control');
  report.stage = 'Edge expiry after deletion from origin';
  const firstDeletion = performance.now();
  // The third object has never been read. Fill its edge cache immediately before
  // a second actual sweep to exercise a late miss, even when the first two edge
  // copies have already expired by the time their objects leave storage.
  const lateFill = async () => {
    await pause(Math.max(0, after[0].changedAtMs + 65000 - Date.now()));
    report.lateFill = {};
    report.lateFill.repeatRead = await warmRead(fresh, report.lateFill);
    const lastSweep = await sweepWebSource({...store, lifetimeSeconds:60});
    check(lastSweep.removed === 1 && !lastSweep.failed.length && (await store.list()).length === 0,
      'Second sweep did not remove the aged control');
    await measureExpiry(new Map([[fresh, report.lateFill]]), performance.now());
  };
  const firstReads = new Map(objects.slice(0,2).map(object => [object, report.browsers[object.label]]));
  // Run both controls to completion so an early failure never hides the late, cold edge measurement.
  const measured = await Promise.allSettled([measureExpiry(firstReads, firstDeletion), lateFill()]);
  for (const result of measured) if (result.status === 'rejected') throw result.reason;
  check(Object.values(report.browsers).every(row => row.browserRequestCacheMode === 'no-store'), 'Browser used local HTTP caching for a helper read');
  check([...Object.values(report.browsers), report.lateFill].every(row => row.shortBrowserCache), 'Observed browser cache policy exceeds 30 seconds or could not be determined');
}
async function measureExpiry(rows, removedAt) {
  const pending = new Set(rows.keys());
  while (pending.size) {
    await Promise.all([...pending].map(async object => {
      const response = await cdnGet(object);
      await response.body?.cancel();
      check([200,404].includes(response.status), 'Unexpected CDN response while checking expiry');
      const elapsedMs = Math.round(performance.now() - removedAt);
      const row = rows.get(object);
      const upload = report.listing.find(item => item.label === object.label);
      const ageSeconds = (Date.now() - Date.parse(upload.modifiedUtc)) / 1000;
      if (response.status === 404) {
        row.first404Headers = cacheHeaders(response);
        row.first404AfterSweepMs = elapsedMs;
        row.ageAtFirst404Seconds = ageSeconds;

        pending.delete(object);
      } else {
        row.last200Headers = cacheHeaders(response);
        row.last200AfterSweepMs = elapsedMs;
        row.ageAtLast200Seconds = ageSeconds;
        // After the gate has failed, keep observing each object once per sample up to 90s for diagnostics.
        if (elapsedMs >= 90000 || ageSeconds >= 300) pending.delete(object);
      }
    }));
    if (pending.size) await pause(1000);
  }
  for (const row of rows.values()) {
    check(Number.isFinite(row.first404AfterSweepMs) && row.first404AfterSweepMs <= 30000 &&
      (row.last200AfterSweepMs ?? 0) < 30000 && (row.ageAtLast200Seconds ?? 0) < 300,
      'The observed CDN expiry missed the 30-second deadline after storage deletion');
  }
}
async function main() {
  const output = process.argv[2];
  if (!output || process.stdin.isTTY) throw new CheckError('Run web-source-london.zsh with a new result file path.');
  const receipt = await open(output, 'wx', 0o600);
  let store;
  try {
    let password = '';
    for await (const chunk of process.stdin) {
      password += chunk;
      check(password.length <= 4096, 'Invalid password input');
    }
    check(password.length > 0, 'No storage-zone password supplied');
    const settings = webSourceSettings({WEB_SOURCE_PULL_BASE:pullBase, WEB_SOURCE_S3_ENDPOINT:'https://uk-s3.storage.bunnycdn.com',
      WEB_SOURCE_BUCKET:zone, WEB_SOURCE_REGION:'uk', WEB_SOURCE_ACCESS_KEY_ID:zone, WEB_SOURCE_SECRET:password, WEB_SOURCE_PREFIX:prefix});
    store = probeStore(bunnyStorage({host:'uk.storage.bunnycdn.com', zone, password, prefix}), ownedKeys);
    report.stage = 'Check synthetic hashes in the London live-fragment folder';
    await qualify(settings, store);
    report.pass = true;
  } catch (error) {
    report.reason = error instanceof CheckError ? error.message : 'Could not complete this stage. Check network access, zone credentials and browser availability.';
  } finally {
    stop.abort();
    if (store && report.ownedObjectsAbsentBeforeRun) {
      const deletions = await Promise.allSettled([...objects,...validationControls].map(object => store.remove(object.key)));
      report.cleanup = {acknowledged:deletions.filter(result => result.status === 'fulfilled').length};
      try { report.cleanup.remaining = (await store.list()).length; } catch { report.cleanup.remaining = null; }
      if (report.cleanup.remaining !== 0) report.pass = false;
    }
    report.finishedAt = new Date().toISOString();
    await receipt.writeFile(JSON.stringify(report, null, 2) + '\n');
    await receipt.close();
  }
  console.log((report.pass ? 'Passed' : 'Incomplete') + ' · ' + report.stage);
  if (report.reason) console.error(report.reason);
  if (!report.pass) process.exitCode = 1;
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  process.once('SIGINT', () => stop.abort());
  process.once('SIGTERM', () => stop.abort());
  main().catch(error => {console.error(error instanceof CheckError ? error.message : 'Could not create or finish the result file.'); process.exitCode = 1;});
}

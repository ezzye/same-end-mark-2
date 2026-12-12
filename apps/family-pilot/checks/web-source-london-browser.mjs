// This file is bundled and served only on loopback by web-source-london.mjs.
import {createWebSourceFetcher,createWebSourceUploader} from '../src/web-source.ts';

export async function probeFragment({body, sha256, place, signed}, fetchImpl = fetch) {
  const report = {put:null, get:null, bytes:0, verified:false, attempts:[]};
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  // Record header arrival, not body completion. Missing CORS exposure leaves a null.
  const observe = method => async (url, options) => {
    const attempt = {method, startMs:elapsed(), status:null};
    if (report.attempts.length < 12) report.attempts.push(attempt);
    if (method === 'GET') report.browserRequestCacheMode = options.cache;
    try {
      const response = await fetchImpl(url, options);
      attempt.status = report[method.toLowerCase()] = response.status;
      const marker = response.headers.get('cdn-cache')?.trim().toUpperCase();
      attempt.cdnCache = /^(HIT|MISS|EXPIRED|STALE|BYPASS|REVALIDATED|DYNAMIC)$/.test(marker) ? marker : null;
      const age = response.headers.get('age');
      attempt.ageSeconds = /^\d{1,10}$/.test(age) ? Number(age) : null;
      const control = response.headers.get('cache-control');
      attempt.cacheControl = control === null ? null : control.slice(0,512).toLowerCase().split(',')
        .map(x => x.trim()).filter(x => /^(no-store|no-cache|must-revalidate|private|public|immutable|(?:s-maxage|max-age)=\d{1,10})$/.test(x)).slice(0,8);
      return response;
    } finally {
      attempt.endMs = elapsed();
    }
  };
  let uploader;
  try {
    const bytes = Uint8Array.from(atob(body), character => character.charCodeAt(0));
    const descriptor = {kind:'media', sequence:1, lengthBytes:bytes.length, sha256};
    const deadline = performance.now() + 25000;
    uploader = createWebSourceUploader({sign:async () => signed, fetchImpl:observe('PUT')});
    uploader.offer(descriptor, bytes);
    while (!uploader.stats().uploaded && !uploader.stats().failed && performance.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    if (!uploader.stats().uploaded) return report;
    const began = performance.now();
    const reader = createWebSourceFetcher({place, fetchImpl:observe('GET')});
    const verified = await reader.get(descriptor, AbortSignal.timeout(12000));
    report.bytes = verified.byteLength;
    report.verified = verified.length === bytes.length && verified.every((byte, i) => bytes[i] === byte);
    report.verifiedAfterPutMs = Math.round(performance.now() - began);
  } catch {
    // A browser or network exception can contain a signed URL. Only observations leave this page.
  } finally {
    uploader?.close();
  }
  return report;
}

async function run() {
  const begin = await fetch(location.pathname + '/begin', {method:'POST'});
  if (!begin.ok) throw Error();
  const report = await probeFragment(await begin.json());
  const result = await fetch(location.pathname + '/finish', {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(report)
  });
  document.querySelector('p').textContent = result.ok && report.verified ? 'Browser check passed. You can close this tab.' :
    'Browser check incomplete. See the result in your terminal.';
}
if (typeof document !== 'undefined') {
  run().catch(() => { document.querySelector('p').textContent = 'Test interrupted. Check your terminal.'; });
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {probeFragment} from './web-source-london-browser.mjs';
import {browserJob, browserResult, waitForBrowsers} from './web-source-london.mjs';

const body = Buffer.from('browser readback fixture');
const sha256 = createHash('sha256').update(body).digest('hex');
const fixture = {body:body.toString('base64'),sha256,place:{pullBase:'https://example.invalid',prefix:'live',lifetimeSeconds:180},
  signed:{url:'https://example.invalid/upload?signature=secret-value',contentType:'application/octet-stream',
    checksumSha256:Buffer.from(sha256,'hex').toString('base64')}};
const object = label => ({label,body});

test('real reader records repeated 404s and CORS-visible headers without extending its wait', async () => {
  let reads = 0;
  const result = await probeFragment(fixture,async (url,options) => {
    if (options.method === 'PUT') return new Response(null,{status:200});
    assert.equal(options.cache,'no-store');
    reads++;
    return new Response(null,{status:404,headers:reads === 1 ? {} : {
      'CDN-Cache':'HIT','Age':'2','Cache-Control':'no-store, signed-url=secret-value','X-Trace':'secret-value'}});
  });
  assert.equal(result.verified,false);
  assert.equal(result.put,200);
  assert.equal(result.get,404);
  assert.ok(reads >= 2 && reads <= 4);
  const row = {};
  assert.throws(() => browserResult(object('Chrome'),row,result), /Chrome browser PUT or verified GET failed/);
  assert.equal(row.attempts.length,reads + 1);
  assert.equal(row.attempts[1].cdnCache,null);
  assert.equal(row.attempts[1].cacheControl,null);
  assert.equal(row.attempts[2].cdnCache,'HIT');
  assert.equal(row.attempts[2].ageSeconds,2);
  assert.deepEqual(row.attempts[2].cacheControl,['no-store']);
  assert.ok(row.attempts.every(a => Number.isSafeInteger(a.startMs) && a.endMs >= a.startMs));
  assert.ok(row.attempts[2].startMs - row.attempts[1].endMs >= 380);
  assert.doesNotMatch(JSON.stringify(row),/https?:|secret-value|X-Trace|[0-9a-f]{64}/);
});

test('exact bytes pass with the real reader and the two-second admission limit remains strict', async () => {
  const result = await probeFragment(fixture,async (url,options) => options.method === 'PUT' ?
    new Response(null) : new Response(body));
  const row = {};
  browserResult(object('Safari'),row,result);
  assert.equal(row.verified,true);
  assert.deepEqual(row.attempts.map(a => a.method),['PUT','GET']);
  assert.throws(() => browserResult(object('Safari'),row,{...result, verifiedAfterPutMs:2001}), /two-second GET deadline/);
});

test('one failed browser cannot close the other, and a crash settles only pending browser jobs', async () => {
  const chrome = browserJob(object('Chrome'),{}), safari = browserJob(object('Safari'),{});
  const jobs = new Map([['chrome',chrome],['safari',safari]]);
  const until = new AbortController();
  let finished = false;
  const wait = waitForBrowsers(jobs,async () => {},until.signal).catch(e => e.message).finally(() => {finished=true;});
  try { browserResult(chrome.object,chrome.row,{put:200,get:404,bytes:0}); }
  catch (error) { chrome.finish(error); }
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(finished,false);
  safari.finish();
  assert.equal(await wait,'Chrome browser PUT or verified GET failed');
  assert.equal(safari.row.verdict,'passed');
  assert.equal(chrome.row.verdict,'failed');
  chrome.finish();
  assert.equal(chrome.row.verdict,'failed');

  const first = browserJob(object('Chrome'),{}), crashed = browserJob(object('Safari'),{});
  const waiting = waitForBrowsers(new Map([['chrome',first],['safari',crashed]]),async () => {},until.signal);
  first.finish();
  until.abort();
  await assert.rejects(waiting,/timed out or interrupted/);
  assert.equal(first.row.verdict,'passed');
  assert.equal(crashed.row.verdict,'failed');
});

test('server ignores injected header values, URLs, excess attempts and fields', () => {
  const attempt = {method:'GET',startMs:0,endMs:-1,status:404,url:'secret-value',ageSeconds:1e20,
    cdnCache:'secret-value',cacheControl:['max-age=30','no-cache','x=secret-value']};
  const row = {};
  assert.throws(() => browserResult(object('Chrome'),row,{put:200,get:404,attempts:Array(13).fill(attempt)}));
  assert.equal(row.attempts.length,12);
  assert.deepEqual(row.attempts[0],{method:'GET',startMs:0,endMs:null,status:404,ageSeconds:null,cdnCache:null,
    cacheControl:['max-age=30','no-cache']});
  assert.ok(!JSON.stringify(row).includes('secret-value'));
});

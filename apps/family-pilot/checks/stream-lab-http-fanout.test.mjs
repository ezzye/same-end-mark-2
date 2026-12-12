import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { observeFragmentGets } from './stream-lab-http-fanout.mjs';

const media = Buffer.from('000000086d6f6f66000000086d646174', 'hex');
const init = Buffer.from('0000000866747970000000086d6f6f76', 'hex');
const hash = n => n.toString(16).padStart(64, '0');

function event(page, method, url, at, { status = 200, body, failed = false } = {}) {
  // at is the HTTP 2xx acknowledgement for PUT and the completed response body for GET.
  const request = { method: () => method, url: () => url, timing: () => ({
    startTime: at - 5, responseStart: method === 'PUT' ? 5 : 1, responseEnd: method === 'PUT' ? 20 : 5,
  }), postDataBuffer: () => body };
  page.emit('response', { request: () => request, status: () => status });
  page.emit(failed ? 'requestfailed' : 'requestfinished', request);
}

test('counts completed viewer responses from the measured prefix after the first successful PUT', () => {
  const pullBase = 'https://pull.example', uploadOrigin = 'https://storage.example';
  const prefix = 'private-prefix', bucket = 'private-bucket';
  const fanout = observeFragmentGets({ pullBase, uploadOrigin, prefix, bucket, viewerCount: 4 });
  const host = new EventEmitter(), a = new EventEmitter(), b = new EventEmitter();
  fanout.attach(host, 'sharer'); fanout.attach(a, 'viewer-1'); fanout.attach(b, 'viewer-4');
  const upload = n => uploadOrigin + '/' + bucket + '/' + prefix + '/' + hash(n) + '.m4s?signed-only-in-memory';
  const pull = n => pullBase + '/' + prefix + '/' + hash(n) + '.m4s';

  event(host, 'PUT', upload(1), 995, { body: init });
  event(a, 'GET', pull(2), 1024); // delivered to the observer before the corresponding PUT completion event
  event(host, 'PUT', upload(2), 1010, { body: media, status: 201, failed: true }); // player cancels acknowledged PUT response body
  event(host, 'PUT', upload(2), 1070, { body: media });
  event(host, 'PUT', upload(3), 1020, { body: media });
  event(host, 'PUT', upload(4), 1025, { body: Buffer.alloc(7) });
  event(host, 'PUT', upload(5), 1025, { body: media, status: 403 });
  event(a, 'GET', pull(2), 1005); // successful before first PUT
  event(b, 'GET', pull(2), 1050);
  event(a, 'GET', pull(2), 1060);
  event(a, 'GET', pull(3), 1060, { status: 404 });
  event(a, 'GET', pull(3), 1061, { failed: true });
  event(a, 'GET', pull(3), 1101); // after final sample
  event(a, 'GET', pull(5), 1060);
  event(a, 'GET', pull(3).replace(prefix, 'other'), 1070);
  event(a, 'GET', pull(3).replace(pullBase, uploadOrigin), 1070);
  event(host, 'GET', pull(3), 1070);
  event(b, 'PUT', upload(6), 1070, { body: media });

  const report = fanout.summary(1000, 1100, {
    sharer: { samples: [{ webSource: { upload: { uploaded: 5 } } }] },
    'viewer-1': { samples: [{ webSource: { fetch: { fetched: 3 } } }] },
    'viewer-4': { samples: [{ webSource: { fetch: { fetched: 1 } } }] },
  });
  assert.deepEqual(report.objects.map(o => [o.kind, o.putAckMsAfterPictureStart]), [['init',-5],['media',10],['media',20],['unknown',25]]);
  assert.deepEqual(report.objects[1], { ordinal: 2, kind: 'media', acknowledgedPuts: 2, putAckMsAfterPictureStart: 10, completedHttpGets: 3,
    distinctHttpViewers: 2, firstHttpGetMsAfterPutAckByViewer: { 1: 14, 4: 40 }, verifiedGets: 0, distinctVerifiedViewers: 0,
    firstVerifiedMsAfterPutAckByViewer: {} });
  assert.deepEqual(report.firstTenMediaByHttpViewers, [1,0,1,0,0]);
  assert.equal(report.mediaObjects, 2);
  assert.equal(report.unclassifiedObjects, 1);
  assert.equal(report.unmatchedGets, 2);
  assert.deepEqual(report.counterComparison, { sharer: { acknowledgedPuts: 5, applicationUploads: 5 },
    'viewer-1': { completedHttpGets: 4, recordedVerifiedGets: 0, applicationVerifiedGets: 3 },
    'viewer-4': { completedHttpGets: 1, recordedVerifiedGets: 0, applicationVerifiedGets: 1 } });
  assert.equal(report.objects[2].distinctHttpViewers, 0);
  for (const privateValue of [hash(1), hash(2), prefix, bucket, pullBase, uploadOrigin, 'signed-only-in-memory']) {
    assert.equal(JSON.stringify(report).includes(privateValue), false);
  }
});

test('maps verified application reads to anonymous upload ordinals independently of browser completion events', () => {
  const origin = 'http://127.0.0.1:9820';
  const fanout = observeFragmentGets({ pullBase: origin, uploadOrigin: origin, prefix: 'live', viewerCount: 2 });
  const host = new EventEmitter(), viewer = new EventEmitter();
  fanout.attach(host, 'sharer'); fanout.attach(viewer, 'viewer-1');
  const url = n => origin + '/live/' + hash(n) + '.m4s';
  event(host,'PUT',url(1),1000,{ body: init, failed: true });
  event(host,'PUT',url(2),1010,{ body: media, failed: true });
  event(host,'PUT',url(3),1020,{ body: media });
  event(viewer,'GET',url(2),1025,{ failed: true });
  fanout.verified('viewer-1',{ reads:[{ hash:hash(2), at:1031 },{ hash:hash(2), at:1026 },{ hash:hash(3), at:1200 }], omitted:0 });
  fanout.verified('viewer-2',{ reads:[{ hash:hash(2), at:1030 }], omitted:0 });
  const people = {
    sharer:{ samples:[{ webSource:{ upload:{ uploaded:3 } } }] },
    'viewer-1':{ samples:[{ webSource:{ fetch:{ fetched:2 } } }] },
    'viewer-2':{ samples:[{ webSource:{ fetch:{ fetched:1 } } }] },
  };
  const summary = () => fanout.summary(990,1100,people);
  const report = summary();
  assert.equal(report.verifiedCoverageComplete,true);
  assert.deepEqual(report.firstTenMediaByVerifiedViewers,[1,0,1]);
  assert.deepEqual(report.firstTenMediaByHttpViewers,[2,0,0]);
  assert.equal(report.objects[1].verifiedGets,3);
  assert.deepEqual(report.objects[1].firstVerifiedMsAfterPutAckByViewer,{'1':16,'2':20});
  assert.equal(JSON.stringify(report).includes(hash(2)),false);
  people['viewer-1'].samples[0].webSource.fetch.fetched = 3;
  assert.equal(summary().firstTenMediaByVerifiedViewers,null);
  fanout.verified('viewer-1',{ reads:[{ hash:hash(4), at:1040 }], omitted:0 });
  assert.equal(summary().unmatchedVerified,1);
  assert.equal(summary().verifiedCoverageComplete,false);
});

test('local store separates the first ten media uploads and flags truncation', () => {
  const origin = 'http://127.0.0.1:9810', prefix = 'live';
  const fanout = observeFragmentGets({ pullBase: origin, uploadOrigin: origin, prefix, viewerCount: 1 });
  const host = new EventEmitter(), viewer = new EventEmitter();
  fanout.attach(host, 'sharer'); fanout.attach(viewer, 'viewer-1');
  const url = n => origin + '/' + prefix + '/' + hash(n) + '.m4s';
  for (let n = 1; n <= 11; n++) event(host, 'PUT', url(n), 1000 + n, { body: media });
  event(viewer, 'GET', url(11), 1090);
  const report = fanout.summary(1000, 1100);
  assert.deepEqual(report.firstTenMediaByHttpViewers, [10, 0]);
  assert.deepEqual(report.allMediaByHttpViewers, [10, 1]);
  assert.equal(report.omittedCompletions, 0);
  for (let i = 0; i < 8200; i++) event(viewer, 'GET', url(11), 1090);
  assert.ok(fanout.summary(1000, 1100).omittedCompletions > 0);
});

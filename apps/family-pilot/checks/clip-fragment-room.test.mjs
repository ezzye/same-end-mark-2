import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { build } from 'esbuild';
Object.defineProperty(globalThis, 'crypto', { configurable: true, value: webcrypto });
const built = await build({
  stdin: {
    contents: `export {createClipRoom} from './src/clip-room';export {createSourceIdentity} from './src/authority';export {buildObjectInfo} from './src/object-integrity';export {PeerFetchUnavailable,PartialSupplierUnresponsive} from './src/peer-fetch-errors';`,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const { createClipRoom, createSourceIdentity, buildObjectInfo, PeerFetchUnavailable, PartialSupplierUnresponsive } = await import(
  'data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].contents).toString('base64')
);
const digest = (name, b) => createHash(name).update(b).digest('hex');
function engine(sources = {}) {
  const cache = new Map(),
    calls = [];
  return {
    cache,
    calls,
    async put(input) {
      const { bytes, ...rest } = input,
        copy = bytes.slice(),
        info = await buildObjectInfo(copy),
        d = {
          ...rest,
          lengthBytes: copy.length,
          infoHash: digest('sha1', info.info),
          sha256: digest('sha256', copy),
        };
      cache.set(d.infoHash, copy);
      return d;
    },
    has: (id) => cache.has(id),
    drop: (id) => cache.delete(id),
    async fetch(d, peers, signal, progress, lease) {
      calls.push({ d, peers: [...peers] });
      for (const peer of peers) {
        const source = sources[peer];
        if (source?.cache.has(d.infoHash)) {
          const bytes = source.cache.get(d.infoHash).slice();
          cache.set(d.infoHash, bytes);
          return bytes;
        }
      }
      throw new PeerFetchUnavailable('missing');
    },
  };
}
const item = (kind, sequence, value, length = 100 + sequence) => ({
  kind,
  track: 'muxed',
  sequence,
  mediaStartMs: sequence ? 1000 * (sequence - 1) : 0,
  durationMs: sequence ? 1000 : 0,
  mime: 'video/mp4; codecs="avc1.42E01E"',
  codecConfigId: 'test',
  bytes: new Uint8Array(length).fill(value),
});
async function setup(mediaBytes) {
  const identity = await createSourceIdentity(),
    host = createClipRoom(),
    he = engine();
  host.attach({
    roomId: 'room',
    sourceKey: identity.publicKey,
    privateKey: identity.privateKey,
    engine: he,
    current: () => true,
    peers: () => [],
    send: () => true,
    canForward: () => true,
    changed() {},
  });
  const inputs = [item('init', 0, 1), item('media', 1, 2, mediaBytes), item('media', 2, 3)];
  const card = await host.publish('Moment', inputs, 2000, new AbortController().signal);
  return { identity, host, he, card, inputs };
}
test('verified partial object is served before completion; ordered result and cancellation are preserved', async (t) => {
  const f = await setup(),
    helper = createClipRoom(),
    receiver = createClipRoom(),
    helperE = engine({ host: f.he }),
    recvE = engine({ host: f.he, helper: helperE }),
    messages = [];
  let release,
    held = false,
    forward = true;
  const gate = new Promise((r) => (release = r)),
    base = helperE.fetch;
  helperE.fetch = async (d, ...args) => {
    if (
      d.infoHash !== f.card.manifest.infoHash &&
      helperE.calls.filter((x) => x.d.infoHash !== f.card.manifest.infoHash).length === 1 &&
      !held
    ) {
      held = true;
      await gate;
    }
    return base(d, ...args);
  };
  t.after(() => {
    release();
    helper.clear();
    receiver.clear();
    f.host.clear();
  });
  const attach = (room, e, peers, send, canForward = () => true) =>
    room.attach({
      roomId: 'room',
      sourceKey: f.identity.publicKey,
      engine: e,
      current: () => true,
      peers: () => peers,
      send,
      canForward,
      changed() {},
    });
  attach(receiver, recvE, ['host', 'helper'], () => true);
  attach(
    helper,
    helperE,
    ['host', 'receiver'],
    (peer, raw) => {
      const m = JSON.parse(raw);
      if (m.type === 'clip-fragments') {
        messages.push(m);
        receiver.receive('helper', raw);
      }
      return true;
    },
    () => forward,
  );
  for (const room of [helper, receiver]) {
    room.receive('host', JSON.stringify(f.card));
    room.receive('host', JSON.stringify({ type: 'clip-have', clipIds: [f.card.clipId] }));
  }
  const abort = new AbortController(),
    help = helper.download(f.card.clipId, abort.signal);
  help.catch(() => {});
  while (!held) await new Promise((r) => setImmediate(r));
  assert(messages.length >= 1);
  const first = helperE.calls.find((x) => x.d.infoHash !== f.card.manifest.infoHash).d;
  assert(helper.canServeHash(first.infoHash));
  assert.deepEqual(helper.clipAssociations(first.infoHash).map(card=>card.clipId),[f.card.clipId]);
  assert(await helper.authorizeObject(first.infoHash));
  forward = false;
  assert.equal(helper.canServeHash(first.infoHash), false);
  assert.equal(helper.clipAssociations(first.infoHash).length,0);
  assert.equal(await helper.authorizeObject(first.infoHash), false);
  forward = true;
  const result = await receiver.download(f.card.clipId, new AbortController().signal);
  assert.deepEqual(
    result,
    f.inputs.map((x) => x.bytes),
  );
  assert(recvE.calls.some((x) => x.d.infoHash === first.infoHash && x.peers.includes('helper')));
  abort.abort();
  release();
  await assert.rejects(help);
  assert.equal(helper.canServeHash(first.infoHash), false);
});
test('stable member ranks choose different initial media objects', async (t) => {
  const f = await setup(),
    rooms = [],
    first = [];
  t.after(() => {
    for (const r of rooms) r.clear();
    f.host.clear();
  });
  for (const id of ['alice', 'bob']) {
    const room = createClipRoom(),
      e = engine({ host: f.he }),
      abort = new AbortController(),
      base = e.fetch;
    rooms.push(room);
    e.fetch = async (d, ...args) => {
      if (d.infoHash !== f.card.manifest.infoHash) {
        first.push(d.infoHash);
        abort.abort();
        throw new DOMException('cancelled', 'AbortError');
      }
      return base(d, ...args);
    };
    room.attach({
      selfId: id,
      roomId: 'room',
      sourceKey: f.identity.publicKey,
      engine: e,
      current: () => true,
      peers: () => ['host', id === 'alice' ? 'bob' : 'alice'],
      send: () => true,
      canForward: () => true,
      changed() {},
    });
    room.receive('host', JSON.stringify(f.card));
    room.receive('host', JSON.stringify({ type: 'clip-have', clipIds: [f.card.clipId] }));
    await assert.rejects(room.download(f.card.clipId, abort.signal));
  }
  assert.notEqual(first[0], first[1]);
});

test('failed partial supplier cools down across objects and verified progress survives fallback', async (t) => {
  const f = await setup(),
    receiver = createClipRoom(),
    e = engine({ host: f.he }),
    calls = [],
    reports = [];
  t.after(() => {
    receiver.clear();
    f.host.clear();
  });
  const base = e.fetch.bind(e);
  let seeded = false;
  e.fetch = async (d, peers, signal, progress, lease) => {
    calls.push({ hash: d.infoHash, peer: peers[0] });
    if (peers[0] === 'helper') {
      const bytes = f.he.cache.get(d.infoHash);
      assert(bytes);
      assert(lease.put(0, bytes));
      seeded = true;
      progress?.({
        verifiedBytes: bytes.length,
        totalBytes: bytes.length,
        remoteVerifiedBytes: bytes.length,
      });
      throw new PeerFetchUnavailable('helper left');
    }
    if (seeded && d.infoHash !== f.card.manifest.infoHash) {
      assert(lease.get(0));
      seeded = false;
    }
    const bytes = await base(d, peers, signal, progress, lease);
    progress?.({ verifiedBytes: bytes.length, totalBytes: bytes.length, remoteVerifiedBytes: bytes.length });
    return bytes;
  };
  receiver.attach({
    roomId: 'room',
    sourceKey: f.identity.publicKey,
    engine: e,
    current: () => true,
    peers: () => ['host', 'helper'],
    send: () => true,
    canForward: () => true,
    changed() {},
  });
  receiver.receive('host', JSON.stringify(f.card));
  receiver.receive('host', JSON.stringify({ type: 'clip-have', clipIds: [f.card.clipId] }));
  receiver.receive(
    'helper',
    JSON.stringify({
      type: 'clip-fragments',
      clipId: f.card.clipId,
      manifestSha256: f.card.manifest.sha256,
      indices: [0, 1, 2],
    }),
  );
  const result = await receiver.download(f.card.clipId, new AbortController().signal, (p) =>
    reports.push(p.verifiedBytes),
  );
  assert.deepEqual(
    result,
    f.inputs.map((x) => x.bytes),
  );
  assert.equal(calls.filter((x) => x.peer === 'helper').length, 1);
  assert.equal(calls.filter((x) => x.peer === 'host' && x.hash !== f.card.manifest.infoHash).length, 3);
  assert(reports.length > 0);
  assert(reports.every((n, i) => i === 0 || n > reports[i - 1]));
});

test('unresponsive partial discards its current pieces before the complete holder retry', async t => {
  const f=await setup(), receiver=createClipRoom(), e=engine({host:f.he});
  t.after(()=>{receiver.clear();f.host.clear()});
  const fetch=e.fetch.bind(e);let failedHash;
  e.fetch=async(d,peers,signal,progress,lease)=>{
    if(peers[0]==='helper'){failedHash=d.infoHash;assert(lease.put(0,f.he.cache.get(d.infoHash)));throw new PartialSupplierUnresponsive()}
    if(d.infoHash===failedHash){assert.equal(lease.get(0),undefined);failedHash=undefined}
    return fetch(d,peers,signal,progress,lease);
  };
  receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>['host','helper'],send:()=>true,canForward:()=>true,changed(){}});
  receiver.receive('host',JSON.stringify(f.card));receiver.receive('host',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}));
  receiver.receive('helper',JSON.stringify({type:'clip-fragments',clipId:f.card.clipId,manifestSha256:f.card.manifest.sha256,indices:[0,1,2]}));
  assert.deepEqual(await receiver.download(f.card.clipId,new AbortController().signal),f.inputs.map(x=>x.bytes));assert.equal(failedHash,undefined);
});

test('startup download delivers verified objects in playback order and isolates observers', async t => {
  const f=await setup(), receiver=createClipRoom(), e=engine({host:f.he}), delivered=[];
  t.after(()=>{receiver.clear();f.host.clear()});
  receiver.attach({selfId:'alice',roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>['host'],send:()=>true,canForward:()=>true,changed(){}});
  receiver.receive('host',JSON.stringify(f.card));receiver.receive('host',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}));
  const result=await receiver.download(f.card.clipId,new AbortController().signal,undefined,false,{startupFirst:true,onVerifiedFragment:(bytes,index,descriptor)=>{
    assert.deepEqual(bytes,f.inputs[index].bytes);assert.equal(descriptor.sequence,index);delivered.push(index);bytes.fill(0);if(index===0)throw Error('observer failed');
  }});
  assert.deepEqual(delivered,[0,1,2]);assert.deepEqual(result,f.inputs.map(x=>x.bytes));
  assert.deepEqual(e.calls.slice(1).map(x=>x.d.sequence),[0,1,2]);
  const local=[];await receiver.download(f.card.clipId,new AbortController().signal,undefined,false,{startupFirst:true,onVerifiedFragment:(bytes,index)=>local.push(index)});assert.deepEqual(local,[0,1,2]);
});

test('startup download never delivers a corrupt fragment', async t => {
  const f=await setup(),receiver=createClipRoom(),e=engine({host:f.he}),delivered=[];
  t.after(()=>{receiver.clear();f.host.clear()});
  const fetch=e.fetch.bind(e);e.fetch=async(d,...args)=>{const bytes=await fetch(d,...args);if(d.kind==='media'&&d.sequence===1)bytes[0]^=1;return bytes};
  receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>['host'],send:()=>true,canForward:()=>true,changed(){}});
  receiver.receive('host',JSON.stringify(f.card));receiver.receive('host',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}));
  await assert.rejects(receiver.download(f.card.clipId,new AbortController().signal,undefined,false,{startupFirst:true,onVerifiedFragment:(_bytes,index)=>delivered.push(index)}),/integrity/);
  assert.deepEqual(delivered,[0]);assert.equal(receiver.has(f.card.clipId),false);
});

test('a late matching fragment-only supplier rescues the selected object without losing verified progress', async t => {
  const f = await setup(), receiver = createClipRoom(), e = engine({host: f.he, helper: f.he});
  const abort = new AbortController(), calls = [], reports = [];
  let failCurrent, failed = new Promise(resolve => { failCurrent = resolve; });
  const base = e.fetch.bind(e);
  e.fetch = async (d, peers, signal, progress, lease) => {
    calls.push({sequence: d.sequence, hash: d.infoHash, peers: [...peers]});
    if (d.infoHash !== f.card.manifest.infoHash && d.sequence === 0 && peers.includes('host')) {
      const bytes = f.he.cache.get(d.infoHash);
      assert(lease.put(0, bytes));
      progress?.({verifiedBytes: bytes.length, totalBytes: bytes.length, remoteVerifiedBytes: bytes.length});
      failCurrent();
      throw new PeerFetchUnavailable('host left during object');
    }
    if (d.infoHash !== f.card.manifest.infoHash && d.sequence === 0 && peers.includes('helper')) {
      assert.deepEqual(lease.get(0), f.inputs[0].bytes);
    }
    return base(d, peers, signal, progress, lease);
  };
  t.after(() => { abort.abort(); receiver.clear(); f.host.clear(); });
  receiver.attach({roomId:'room', sourceKey:f.identity.publicKey, engine:e, current:()=>true,
    peers:()=>['host','helper'], send:()=>true, canForward:()=>true, changed() {}});
  receiver.receive('host', JSON.stringify(f.card));
  receiver.receive('host', JSON.stringify({type:'clip-have', clipIds:[f.card.clipId]}));
  const download = receiver.download(f.card.clipId, abort.signal, p => reports.push(p.verifiedBytes), false, {startupFirst:true});
  download.catch(() => {});
  await failed;
  const claim = (indices, manifestSha256 = f.card.manifest.sha256) => receiver.receive('helper', JSON.stringify({
    type:'clip-fragments', clipId:f.card.clipId, manifestSha256, indices,
  }));
  claim([0], '0'.repeat(64)); // A claim for a different manifest must not qualify.
  claim([1]); // A valid claim for a different object must not trigger this retry.
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(calls.filter(c => c.sequence === 0 && c.hash !== f.card.manifest.infoHash).length, 1);
  claim([0]);
  const timeout = setTimeout(() => abort.abort(), 500);
  let result;
  try { result = await download; } finally { clearTimeout(timeout); }
  assert.deepEqual(result, f.inputs.map(x => x.bytes));
  assert(calls.some(c => c.sequence === 0 && c.hash !== f.card.manifest.infoHash && c.peers.includes('helper')));
  assert(reports.length && reports.every((n, i) => i === 0 || n > reports[i-1]));
});

test('a rejoined fragment supplier can retry under the same member id without losing progress', async t => {
  const f = await setup(), receiver = createClipRoom(), e = engine({host: f.he, helper: f.he});
  const abort = new AbortController(), calls = [];
  let failedHost;
  const hostFailed = new Promise(resolve => { failedHost = resolve; });
  const base = e.fetch.bind(e);
  let rejoined = false;
  e.fetch = async (d, peers, signal, progress, lease) => {
    if (d.infoHash !== f.card.manifest.infoHash && d.sequence === 0) {
      calls.push([...peers]);
      if (peers.includes('helper')) {
        if (!rejoined) {
          const bytes = f.he.cache.get(d.infoHash);
          assert(lease.put(0, bytes));
          progress?.({verifiedBytes: bytes.length, totalBytes: bytes.length, remoteVerifiedBytes: bytes.length});
          throw new PeerFetchUnavailable('helper disconnected');
        }
        assert.deepEqual(lease.get(0), f.inputs[0].bytes);
      } else if (peers.includes('host')) {
        failedHost();
        throw new PeerFetchUnavailable('host disconnected');
      }
    }
    return base(d, peers, signal, progress, lease);
  };
  t.after(() => { abort.abort(); receiver.clear(); f.host.clear(); });
  receiver.attach({roomId:'room', sourceKey:f.identity.publicKey, engine:e, current:()=>true,
    peers:()=>['host','helper'], send:()=>true, canForward:()=>true, changed() {}});
  receiver.receive('host', JSON.stringify(f.card));
  receiver.receive('host', JSON.stringify({type:'clip-have', clipIds:[f.card.clipId]}));
  const claim = () => receiver.receive('helper', JSON.stringify({type:'clip-fragments', clipId:f.card.clipId,
    manifestSha256:f.card.manifest.sha256, indices:[0]}));
  claim();
  const download = receiver.download(f.card.clipId, abort.signal, undefined, false, {startupFirst:true});
  download.catch(() => {});
  await hostFailed;
  await new Promise(resolve => setImmediate(resolve));
  const attemptsBeforeDuplicate = calls.length;
  assert(calls.some(peers => peers.includes('helper')));
  assert(calls.some(peers => peers.includes('host')));
  claim();
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(calls.length, attemptsBeforeDuplicate, 'duplicate claim must not retry a failed supplier');
  receiver.forgetPeer('helper');
  rejoined = true;
  claim();
  const timeout = setTimeout(() => abort.abort(), 500);
  let result;
  try { result = await download; } finally { clearTimeout(timeout); }
  assert.deepEqual(result, f.inputs.map(x => x.bytes));
  assert.equal(calls.filter(peers => peers.includes('helper')).length, 2);
});

async function handoverFixture(t, {deliberate = true, staleInventory = false, secondFails = false} = {}) {
  const pieceLength = 16384;
  const f = await setup(2 * pieceLength + 113), receiver = createClipRoom();
  const e = engine({host: f.he, first: f.he, second: f.he, third: f.he});
  const abort = new AbortController(), reads = [], reports = [], delivered = [], attempts = [];
  const peers = ['host', 'first', 'second', 'third'];
  const fetch = e.fetch.bind(e);
  let firstLeft, secondLeft;
  const firstDeparture = new Promise(resolve => { firstLeft = resolve; });
  const secondDeparture = new Promise(resolve => { secondLeft = resolve; });
  t.after(() => { abort.abort(); receiver.clear(); f.host.clear(); });
  e.fetch = async (d, candidates, signal, progress, lease) => {
    if (d.kind !== 'media' || d.sequence !== 1) return fetch(d, candidates, signal, progress, lease);
    const [peer] = candidates;
    assert(candidates.length === 1 && peers.includes(peer));
    attempts.push(peer);
    const received = new Uint8Array(d.lengthBytes);
    let verifiedBytes = 0, remoteVerifiedBytes = 0;
    // Model the engine's resume contract: seeded pieces are local and only
    // missing pieces contribute to this supplier's verified remote payload.
    for (let index = 0, offset = 0; offset < d.lengthBytes; index++, offset += pieceLength) {
      let piece = lease.get(index);
      if (!piece) {
        piece = f.he.cache.get(d.infoHash).slice(offset, offset + pieceLength);
        assert(lease.put(index, piece));
        reads.push([peer, index]);
        remoteVerifiedBytes += piece.length;
      }
      received.set(piece, offset);
      verifiedBytes += piece.length;
      progress?.({verifiedBytes, totalBytes: d.lengthBytes, remoteVerifiedBytes});
      if ((peer === 'host' || peer === 'first' || peer === 'second' && secondFails) && remoteVerifiedBytes) {
        if (!staleInventory) {
          peers.splice(peers.indexOf(peer), 1);
          receiver.forgetPeer(peer);
        }
        if (peer === 'host') firstLeft();
        else if (peer === 'first') secondLeft();
        else claim('third');
        throw new PeerFetchUnavailable(`${peer} left during object`);
      }
    }
    e.cache.set(d.infoHash, received);
    return received;
  };
  receiver.attach({roomId:'room', sourceKey:f.identity.publicKey, engine:e, current:()=>true,
    peers:()=>peers, send:()=>true, canForward:()=>true, changed() {}});
  const claim = peer => receiver.receive(peer, JSON.stringify({type:'clip-have', clipIds:[f.card.clipId]}));
  receiver.receive('host', JSON.stringify(f.card));
  claim('host');
  const download = receiver.download(f.card.clipId, abort.signal, p => reports.push(p), false, {
    deliberate, startupFirst: true, onVerifiedFragment: (_bytes, index) => delivered.push(index),
  });
  // Race failure against each stage so a regression fails with the transfer's own error.
  await Promise.race([firstDeparture, download]);
  if (staleInventory) {
    claim('host');
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(attempts, ['host']);
  }
  claim('first');
  await Promise.race([secondDeparture, download]);
  return {f, receiver, abort, claim, download, attempts, reads, reports, delivered};
}

test('one Get keeps verified pieces through two departures during the same object', {timeout: 1500}, async t => {
  const {f, receiver, claim, download, attempts, reads, reports, delivered} = await handoverFixture(t);
  claim('second');
  const result = await download;
  assert.deepEqual(result, f.inputs.map(x => x.bytes));
  assert.deepEqual(attempts, ['host', 'first', 'second']);
  assert.deepEqual(reads, [['host', 0], ['first', 1], ['second', 2]]);
  assert.deepEqual(delivered, [0, 1, 2]);
  assert(reports.every((p, i) => !i || p.verifiedBytes > reports[i - 1].verifiedBytes));
  assert.equal(reports.at(-1).verifiedBytes, f.card.totalBytes);
  assert.equal(reports.at(-1).remoteVerifiedBytes, f.inputs[1].bytes.length);
  assert.equal(receiver.reservedBytes, 0);
  assert.equal(receiver.has(f.card.clipId), true);
});

test('repeated failed holders cannot spend either handover and cancellation clears the wait', {timeout: 1500}, async t => {
  const {f, receiver, abort, claim, download, attempts, reads, delivered} = await handoverFixture(t, {staleInventory:true});
  for (let i = 0; i < 3; i++) {
    claim('first');
    claim('host');
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.deepEqual(attempts, ['host', 'first']);
  assert.deepEqual(reads, [['host', 0], ['first', 1]]);
  abort.abort();
  await assert.rejects(download, {name:'AbortError'});
  assert.equal(receiver.reservedBytes, 0);
  assert.equal(receiver.has(f.card.clipId), false);
  assert.equal(receiver.busy, false);
  assert.deepEqual(delivered, [0]);
  claim('second');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(attempts, ['host', 'first']);
});

test('background preparation still ends after one handover', {timeout: 1500}, async t => {
  const {f, receiver, claim, download, attempts} = await handoverFixture(t, {deliberate:false});
  claim('second');
  await assert.rejects(download, {name:'PeerFetchUnavailable', message:'first left during object'});
  assert.deepEqual(attempts, ['host', 'first']);
  assert(receiver.reservationFor(f.card.clipId) > 0, 'verified pieces remain resumable');
  assert.equal(receiver.has(f.card.clipId), false);
});

test('a deliberate download releases its slot when the second supplier wait expires', {timeout: 1500}, async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const {f, receiver, claim, download, attempts} = await handoverFixture(t);
  const failed = assert.rejects(download, {name:'PeerFetchUnavailable', message:'first left during object'});
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(15000);
  await failed;
  claim('second');
  assert.deepEqual(attempts, ['host', 'first']);
  assert(receiver.reservationFor(f.card.clipId) > 0, 'verified pieces remain resumable');
  assert.equal(receiver.busy, false);
});

test('a deliberate download ends after two handovers even when another supplier offers', {timeout: 1500}, async t => {
  const {f, receiver, claim, download, attempts} = await handoverFixture(t, {secondFails:true});
  claim('second');
  await assert.rejects(download, {name:'PeerFetchUnavailable', message:'second left during object'});
  assert.deepEqual(attempts, ['host', 'first', 'second']);
  assert.equal(receiver.available(f.card.clipId), 1, 'another supplier still offers');
  assert(receiver.reservationFor(f.card.clipId) > 0, 'verified pieces remain resumable');
  assert.equal(receiver.busy, false);
});

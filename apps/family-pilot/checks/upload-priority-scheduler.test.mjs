import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
const built = await build({
  entryPoints: ['src/shared-send-arbiter.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  write: false,
});
const mod = { exports: {} };
new Function('module', 'exports', built.outputFiles[0].text)(mod, mod.exports);
const { createSharedSendArbiter } = mod.exports;
const tick = () => new Promise((r) => setTimeout(r, 30));
function fixture() {
  const arb = createSharedSendArbiter(),
    sent = [];
  let blocked = true;
  const handles = [];
  function add(peer, name, kind = 'optional') {
    const ch = {
      readyState: 'open',
      get bufferedAmount() {
        return blocked ? 65536 : 0;
      },
      send(x) {
        sent.push([name, new TextDecoder().decode(x)]);
      },
    };
    const h = arb.register(ch, peer, kind);
    handles.push(h);
    return h;
  }
  return {
    arb,
    sent,
    add,
    release() {
      blocked = false;
    },
    close() {
      arb.close();
    },
  };
}
const data = (s) => new TextEncoder().encode(s);
test('a live wire chunk retains its turn between frames and releases a queued copy immediately', async () => {
  const arbiter = createSharedSendArbiter(), sent = [];
  const slot = peer => arbiter.register({
    readyState:'open', bufferedAmount:0, send(bytes) { sent.push(new TextDecoder().decode(bytes)); },
  }, peer, 'optional');
  const picture = slot('viewer'), copy = slot('keeper');
  try {
    const release = picture.beginLiveWrite();
    const pending = copy.send(data('object'), () => true);
    await picture.send(data('frame 1'), () => true, 'realtime');
    assert.deepEqual(sent, ['frame 1']);
    await picture.send(data('frame 2'), () => true, 'realtime');
    release();
    release();
    await pending;
    assert.deepEqual(sent, ['frame 1', 'frame 2', 'object']);
  } finally { arbiter.close(); }
});
test('live frames preempt an active copy and saved sound repair, then both resume in order', async () => {
  const arbiter = createSharedSendArbiter();
  const sent = [];
  let occupied = 0;
  const drain = new EventTarget();
  Object.assign(drain, {readyState:'open', send() {}});
  Object.defineProperty(drain, 'bufferedAmount', {get: () => occupied});
  arbiter.register(drain, 'control', 'essential');
  const add = (peer, kind) => arbiter.register({
    readyState: 'open', bufferedAmount: 0,
    send(bytes) { sent.push(peer); occupied += bytes.length; },
  }, peer, kind);
  const clip = add('clip', 'optional'), repair = add('saved sound', 'playback-repair');
  const first = add('viewer A', 'optional'), second = add('viewer B', 'optional');
  const sound = add('live sound', 'essential');
  const roomFor = n => {
    occupied = 2048 - n;
    drain.dispatchEvent(new Event('bufferedamountlow'));
  };
  const frame = new Uint8Array(1024), permitted = () => true;
  try {
    await clip.send(frame, permitted);
    occupied = 65536;
    const jobs = [
      clip.send(new Uint8Array(12), permitted, true),
      repair.send(frame, permitted),
      first.send(frame, permitted, 'realtime'),
      first.send(frame, permitted, 'realtime'),
      second.send(frame, permitted, 'realtime'),
      sound.send(new Uint8Array(20), permitted),
    ];
    roomFor(64);
    assert.deepEqual(sent, ['clip', 'live sound'], 'reserve room for the waiting live picture');
    for (let i = 0; i < 5; i++) roomFor(1024);
    await Promise.all(jobs);
    assert.deepEqual(sent, ['clip','live sound','viewer A','viewer B','viewer A','saved sound','clip']);
  } finally { arbiter.close(); }
});
test('preferred turns alternate with fair rounds across three peers and same-peer channels', async () => {
  const f = fixture(),
    a = f.add('a', 'a1'),
    a2 = f.add('a', 'a2'),
    b = f.add('b', 'b'),
    c = f.add('c', 'c');
  let jobs = [];
  for (let i = 0; i < 12; i++) {
    jobs.push(
      a.send(data('a' + i), () => true, true),
      a2.send(data('x' + i), () => true, true),
      b.send(data('b' + i), () => true),
      c.send(data('c' + i), () => true),
    );
  }
  f.release();
  await tick();
  await Promise.all(jobs);
  const first = f.sent.slice(0, 24).map((x) => x[0]);
  assert.deepEqual(
    first.filter((_, i) => i % 2 === 0),
    Array.from({ length: 12 }, (_, i) => (i % 2 ? 'a2' : 'a1')),
  );
  assert.deepEqual(
    first.filter((_, i) => i % 2 === 1),
    ['a1', 'b', 'c', 'a2', 'b', 'c', 'a1', 'b', 'c', 'a2', 'b', 'c'],
  );
  for (const name of ['a1', 'a2', 'b', 'c']) {
    const seq = f.sent
      .filter((x) => x[0] === name)
      .map((x) => Number(x[1].slice(1)));
    assert.deepEqual(
      seq,
      Array.from({ length: 12 }, (_, i) => i),
    );
  }
  f.close();
});
test('essential wins; stale generation and cancellation cannot hand off or retain preference', async () => {
  const f = fixture(),
    a = f.add('a', 'a'),
    b = f.add('b', 'b'),
    e = f.add('e', 'essential', 'essential');
  let generation = 1;
  const stale = a
      .send(data('old'), () => generation === 1, true)
      .catch((x) => x.message),
    routine = b.send(data('routine'), () => true),
    essential = e.send(data('chat'), () => true);
  generation = 2;
  f.release();
  await tick();
  await Promise.all([routine, essential]);
  assert.match(await stale, /current/);
  assert.deepEqual(
    f.sent.map((x) => x[0]),
    ['essential', 'b'],
  );
  f.close();
});

test('preferred work cannot overtake a routine head and unhinted peers rotate fairly', async () => {
  const f = fixture(),
    a = f.add('a', 'a'),
    b = f.add('b', 'b'),
    c = f.add('c', 'c');
  const jobs = [];
  jobs.push(
    a.send(data('a0'), () => true),
    a.send(data('a1'), () => true, true),
  );
  for (let i = 0; i < 3; i++)
    jobs.push(
      b.send(data('b' + i), () => true),
      c.send(data('c' + i), () => true),
    );
  f.release();
  await tick();
  await Promise.all(jobs);
  assert(
    f.sent.findIndex((x) => x[1] === 'a0') <
      f.sent.findIndex((x) => x[1] === 'a1'),
  );
  f.close();
  const g = fixture(),
    p = g.add('a', 'a'),
    q = g.add('b', 'b'),
    r = g.add('c', 'c'),
    work = [];
  for (let i = 0; i < 6; i++)
    work.push(
      p.send(data('a' + i), () => true),
      q.send(data('b' + i), () => true),
      r.send(data('c' + i), () => true),
    );
  g.release();
  await tick();
  await Promise.all(work);
  assert.deepEqual(
    g.sent.map((x) => x[0]),
    Array.from({ length: 18 }, (_, i) => ['a', 'b', 'c'][i % 3]),
  );
  g.close();
});

test('registered peer and channel cursors survive alternating empty queues', async () => {
  for (const samePeer of [false, true]) {
    const arb = createSharedSendArbiter(), sent = [];
    let blocked = true;
    const handles = ['a', 'b', 'c'].map((name) => arb.register({
      readyState: 'open',
      get bufferedAmount() { return blocked ? 65536 : 0; },
      send() { sent.push(name); blocked = true; },
    }, samePeer ? 'one-peer' : name, 'optional'));
    const pending = [];
    const queue = (i) => {
      const job = handles[i].send(data('x'), () => true);
      job.catch(() => {});
      pending.push(job);
    };
    const turn = async () => { blocked = false; await tick(); };
    try {
      queue(0); queue(2); await turn();
      queue(1); await turn();
      queue(0); await turn();
      assert.deepEqual(sent, ['a', 'b', 'c'], samePeer ? 'channel rotation' : 'peer rotation');
      await turn(); await Promise.all(pending);
    } finally { arb.close(); }
  }
});

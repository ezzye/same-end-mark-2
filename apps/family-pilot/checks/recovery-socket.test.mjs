import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = await build({ entryPoints: ['src/recovery-socket.ts'], bundle: true, platform: 'node', format: 'esm', write: false });
const { awaitOpenRecoverySocket, awaitRecoveryWelcome, awaitRoomSwitchWelcome, RoomAdmissionError, STARTUP_CONTROL_LIMITS } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
class Socket extends EventTarget {
  readyState = 0;
  listeners = new Map();
  onmessage = null;
  closes = 0;
  addEventListener(type, fn, options) {
    super.addEventListener(type, fn, options);
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }
  removeEventListener(type, fn, options) {
    super.removeEventListener(type, fn, options);
    this.listeners.get(type)?.delete(fn);
  }
  close() { this.closes++; this.readyState = 3; }
  event(type, state) { if (state !== undefined) this.readyState = state; this.dispatchEvent(new Event(type)); }
  frame(data) {
    const event = new MessageEvent('message', { data });
    this.dispatchEvent(event);
    this.onmessage?.(event);
  }
  message(value) { this.frame(JSON.stringify(value)); }
  disconnect(code, reason = '') {
    this.readyState = 3;
    const event = new Event('close');
    Object.defineProperties(event, { code: { value: code }, reason: { value: reason } });
    this.dispatchEvent(event);
  }
  clean() { assert.ok([...this.listeners.values()].every(callbacks => callbacks.size === 0)); }
}
const controller = () => new AbortController();
test('already open resolves and removes listeners', async () => {
  const s = new Socket(); s.readyState = 1;
  await awaitOpenRecoverySocket(s, controller().signal); s.clean(); assert.equal(s.closes, 0);
});
test('open resolves and ignores later stale events and abort', async () => {
  const s = new Socket(), c = controller(); const pending = awaitOpenRecoverySocket(s, c.signal);
  s.event('open', 1); await pending; s.event('error'); c.abort(); s.clean(); assert.equal(s.closes, 0);
});
test('initially closed and early close or error reject and clean up', async () => {
  for (const kind of ['initial', 'close', 'error', 'stale-open']) {
    const s = new Socket(); if (kind === 'initial') s.readyState = 3;
    const pending = awaitOpenRecoverySocket(s, controller().signal);
    if (kind === 'close' || kind === 'error') s.event(kind, 3);
    if (kind === 'stale-open') s.event('open', 3);
    await assert.rejects(pending); s.clean(); assert.equal(s.closes, 1);
  }
});
test('deadline rejects and closes', async () => {
  const s = new Socket(); await assert.rejects(awaitOpenRecoverySocket(s, controller().signal, 5), /timed out/); s.clean(); assert.equal(s.closes, 1);
});
test('abort wins before open and already aborted closes even an open socket', async () => {
  for (const already of [false, true]) {
    const s = new Socket(), c = controller(); if (already) { s.readyState = 1; c.abort(); }
    const pending = awaitOpenRecoverySocket(s, c.signal);
    if (!already) { c.abort(); s.event('open', 1); }
    await assert.rejects(pending, /aborted/); s.clean(); assert.equal(s.closes, 1);
  }
});

const room = { roomId: 'recovery-room', sourceKey: 'source-key', profile: 'story' };
const peer = 'p'.repeat(16);
const selfId = 's'.repeat(16);
const welcome = (changes = {}) => ({
  type: 'welcome', ...room, role: 'viewer', selfId, head: null,
  expiresAtMs: Date.now() + 60_000, revision: 5, peers: [], iceServers: [], ...changes
});

function candidate(timeoutMs = 1_000) {
  const socket = new Socket(), abort = controller(), departed = [], rejections = [];
  socket.readyState = 1;
  let authentications = 0;
  const pending = awaitRecoveryWelcome(socket, abort.signal, room, 'viewer',
    () => { authentications++; }, status => rejections.push(status), (id, revision) => departed.push({ id, revision }), timeoutMs);
  return { socket, abort, pending, departed, rejections, authentications: () => authentications };
}

test('welcome authenticates once and hands buffered frames over in arrival order', async () => {
  const { socket, abort, pending, authentications } = candidate();
  const received = [];
  let resume;
  const paused = new Promise(resolve => { resume = resolve; });
  let ready = false;
  void pending.then(() => { ready = true; });
  socket.message({ type: 'signal', marker: 'before welcome' });
  await Promise.resolve();
  assert.equal(ready, false);
  assert.equal(authentications(), 1);
  socket.message(welcome());
  const handoff = await pending;
  abort.abort();
  const adopted = handoff.adopt(async event => {
    const message = JSON.parse(event.data);
    received.push(message.marker || message.type);
    if (received.length === 1) await paused;
  });
  await assert.rejects(handoff.adopt(async () => assert.fail('duplicate adoption received a frame')));
  socket.message({ type: 'signal', marker: 'while draining' });
  assert.deepEqual(received, ['before welcome']);
  resume();
  await adopted;
  socket.message({ type: 'signal', marker: 'after adoption' });
  assert.deepEqual(received, ['before welcome', 'welcome', 'while draining', 'after adoption']);
  assert.equal(authentications(), 1);
  assert.equal(socket.closes, 0);
  socket.clean();
});

test('welcome rejects malformed, oversized, and overflowing startup traffic', async () => {
  const invalid = [
    ['non-string', socket => socket.frame(Uint8Array.of(1))],
    ['malformed JSON', socket => socket.frame('{')],
    ['unexpected startup message', socket => socket.message({ type: 'unknown' })],
    ['oversized text', socket => socket.frame('x'.repeat(STARTUP_CONTROL_LIMITS.frame + 1))],
    ['oversized UTF-8', socket => socket.message({ type: 'signal', text: '🌍'.repeat(STARTUP_CONTROL_LIMITS.frame / 3) })],
    ['frame count', socket => {
      for (let count = 0; count <= STARTUP_CONTROL_LIMITS.count; count++) socket.message({ type: 'signal' });
    }],
    ['total bytes', socket => {
      const text = 'x'.repeat(STARTUP_CONTROL_LIMITS.frame - 128);
      for (let count = 0; count <= STARTUP_CONTROL_LIMITS.bytes / text.length + 1; count++) {
        socket.message({ type: 'signal', text });
      }
    }]
  ];
  for (const [label, deliver] of invalid) {
    const { socket, pending, rejections } = candidate();
    deliver(socket);
    await assert.rejects(pending, label);
    assert.deepEqual(rejections, [], label);
    assert.equal(socket.closes, 1, label);
    socket.clean();
  }
});

test('welcome distinguishes transient failures from explicit access denial', async () => {
  for (const [label, deliver, expected] of [
    ['deadline', () => {}, []],
    ['transport error', socket => socket.event('error'), []],
    ['ordinary close', socket => socket.disconnect(1006), []],
    ['generic policy close', socket => socket.disconnect(1008, 'Request rejected'), ['unconfirmed']],
    ['generic policy message', socket => socket.message({ type: 'error', message: 'Control request rejected' }), ['unconfirmed']],
    ['similar close reason', socket => socket.disconnect(1008, 'Room expired.'), ['unconfirmed']],
    ['known expiry close', socket => socket.disconnect(1008, 'Room expired'), ['denied']],
    ['auth rejection', socket => socket.message({ type: 'error', code: 'unauthorized' }), ['denied']],
    ['room full', socket => {
      socket.message({ type: 'error', code: 'room-full' });
      socket.disconnect(1008, 'Request rejected');
    }, []]
  ]) {
    const { socket, pending, rejections } = candidate(label === 'deadline' ? 5 : undefined);
    deliver(socket);
    await assert.rejects(pending, label);
    assert.deepEqual(rejections, expected, label);
    assert.equal(socket.closes, 1, label);
    socket.clean();
  }
});

test('a room switch reports a spent invitation before committing to the new room', async () => {
  const socket = new Socket();socket.readyState=1;
  const pending = awaitRoomSwitchWelcome(socket, controller().signal, room, () => {});
  socket.message({type:'error',code:'invitation-used',message:'This invitation has been used.'});
  await assert.rejects(pending,error=>error instanceof RoomAdmissionError&&error.code==='invitation-used');
  assert.equal(socket.closes,1);
  socket.clean();
});

test('an approved lasting-page switch can proceed while another authenticated peer is keeping it',async()=>{
  for(const [allowKeepingPeer,peers,allowed] of [
    [false,[{id:peer,role:'viewer',forwarding:true}],false],
    [true,[{id:peer,role:'viewer',forwarding:true}],true],
    [true,[],false]
  ]){
    const socket=new Socket();socket.readyState=1;
    const pending=awaitRoomSwitchWelcome(socket,controller().signal,{...room,allowKeepingPeer},()=>{});
    socket.message(welcome({peers}));
    if(!allowed){
      await assert.rejects(pending,error=>error instanceof RoomAdmissionError&&error.code==='room-unavailable');
      socket.clean();continue;
    }
    const prepared=await pending;
    prepared.assertReady();
    socket.message({type:'peer-left',id:peer,revision:6});
    assert.throws(()=>prepared.assertReady(),error=>error instanceof RoomAdmissionError&&error.code==='room-unavailable');
    prepared.dispose();socket.clean();
  }
});

test('welcome abort and explicit disposal prevent subsequent adoption', async () => {
  const aborted = candidate();
  aborted.abort.abort();
  aborted.socket.message(welcome());
  await assert.rejects(aborted.pending, /cancelled/);
  assert.equal(aborted.socket.closes, 1);
  aborted.socket.clean();

  const accepted = candidate();
  accepted.socket.message(welcome());
  const handoff = await accepted.pending;
  handoff.dispose();
  handoff.dispose();
  await assert.rejects(handoff.adopt(async () => assert.fail('disposed frame delivered')));
  accepted.socket.clean();
  assert.equal(accepted.socket.onmessage, null);
});

test('welcome requires the requested live room, source, role, and profile', async () => {
  for (const changes of [
    { roomId: 'other-room' },
    { sourceKey: 'other-key' },
    { profile: undefined },
    { profile: 'other-profile' },
    { role: 'host' },
    { expiresAtMs: Date.now() - 1 },
    { head: {} },
    { peers: [{ id: selfId, forwarding: true, role: 'host' }] }
  ]) {
    const { socket, pending, rejections } = candidate();
    socket.message(welcome(changes));
    await assert.rejects(pending, /welcome/);
    assert.deepEqual(rejections, []);
    assert.equal(socket.closes, 1);
    socket.clean();
  }
});

test('a prewelcome departure reaches the old room immediately and fences a stale snapshot', async () => {
  const valid = candidate();
  valid.socket.message({ type: 'peer-left', id: peer, revision: 5 });
  assert.deepEqual(valid.departed, [{ id: peer, revision: 5 }]);
  valid.socket.message(welcome());
  const handoff = await valid.pending;
  handoff.dispose();
  valid.socket.clean();

  const stale = candidate();
  stale.socket.message({ type: 'peer-left', id: peer, revision: 6 });
  stale.socket.message(welcome());
  await assert.rejects(stale.pending, /welcome/);

  const invalid = candidate();
  invalid.socket.message({ type: 'peer-left', id: peer, revision: -1 });
  assert.deepEqual(invalid.departed, []);
  await assert.rejects(invalid.pending, /membership/);
  invalid.socket.clean();
});

test('the membership floor and per-peer revision fence stale departures throughout adoption', async () => {
  const { socket, pending, departed } = candidate();
  const another = 'q'.repeat(16);
  const join = (id, revision) => ({ type: 'peer-joined', peer: { id, role: 'viewer', forwarding: true }, revision });
  const leave = (id, revision) => ({ type: 'peer-left', id, revision });
  socket.message(join(peer, 5));
  socket.message(leave(peer, 4));
  assert.deepEqual(departed, []);

  socket.message(welcome());
  const handoff = await pending;
  socket.message(leave(another, 5));
  socket.message(join(peer, 8));
  socket.message(leave(peer, 7));
  assert.deepEqual(departed, []);

  let resume;
  const paused = new Promise(resolve => { resume = resolve; });
  const received = [];
  const adopted = handoff.adopt(async event => {
    const message = JSON.parse(event.data);
    received.push([message.type, message.peer?.id ?? message.id, message.revision]);
    if (received.length === 1) await paused;
  });
  socket.message(leave(another, 6));
  socket.message(leave(peer, 9));
  socket.message(join(peer, 8));
  socket.message(leave(peer, 9));
  assert.deepEqual(departed, [{ id: another, revision: 6 }, { id: peer, revision: 9 }]);

  resume();
  await adopted;
  assert.deepEqual(received, [
    ['peer-joined', peer, 5], ['welcome', undefined, 5], ['peer-joined', peer, 8],
    ['peer-left', another, 6], ['peer-left', peer, 9]
  ]);
  socket.clean();
});

test('welcome with invalid ICE configuration cannot qualify for handover', async () => {
  for (const changes of [
    { iceServers: [{ urls: 'https://invalid.example' }] },
    { iceServers: [{ urls: 'turn:example', credential: 42 }] },
    { iceRefresh: false },
    { iceRefresh: true, iceStaticCount: 1 },
    { iceRefresh: true, iceStaticCount: 0, iceServers: [{ urls: 'turn:example' }] },
    { iceRefresh: true, iceStaticCount: 0, iceExpiresAtMs: 'yesterday' },
    { iceExpiresAtMs: Date.now() + 60_000 }
  ]) {
    const { socket, pending, rejections } = candidate();
    socket.message(welcome(changes));
    await assert.rejects(pending, /Invalid room recovery message/);
    assert.equal(socket.closes, 1);
    assert.deepEqual(rejections, []);
    socket.clean();
  }
});

test('recovery waits for all announced roster pages and hands them off with interleaved changes', async () => {
  const {socket, pending} = candidate();
  let ready = false;
  void pending.then(() => {ready = true;});
  const guest = {id:peer, role:'viewer', forwarding:true};
  const host = {id:'h'.repeat(16), role:'host', forwarding:true};
  socket.message(welcome({participants:3, membershipPages:2}));
  socket.message({type:'membership-page', revision:5, page:2, peers:[guest]});
  socket.message({type:'peer-left', revision:6, id:guest.id});
  await Promise.resolve();
  assert.equal(ready,false);
  socket.message({type:'membership-page', revision:5, page:1, peers:[host]});
  const handoff = await pending;
  const frames = [];
  await handoff.adopt(async event => {frames.push(JSON.parse(event.data).type);});
  assert.deepEqual(frames,['welcome','membership-page','peer-left','membership-page']);
  socket.clean();
});

test('recovery rejects repeated pages and an inaccurate membership count', async () => {
  for (const repeat of [true,false]) {
    const {socket,pending} = candidate();
    socket.message(welcome({participants:4,membershipPages:2}));
    socket.message({type:'membership-page',revision:5,page:1,peers:[{id:peer,role:'viewer',forwarding:true}]});
    socket.message({type:'membership-page',revision:5,page:repeat?1:2,peers:[{id:'h'.repeat(16),role:'host',forwarding:true}]});
    await assert.rejects(pending);
    socket.clean();
  }
});

test('prepared host welcome retains typed denial and leaves owner-active retryable', async () => {
  for (const [code,expected,rejected] of [
    ['owner-active', undefined, []], ['room-expired', 'room-expired', ['denied']], ['access-denied', 'access-denied', ['denied']],
  ]) {
    const socket = new Socket(), states = [];
    socket.readyState = 1;
    const pending = awaitRecoveryWelcome(socket, controller().signal, room, 'host', () => {},
      status => states.push(status), () => {});
    socket.message({ type: 'error', code });
    await assert.rejects(pending, error => error.code === expected);
    assert.deepEqual(states, rejected);
    socket.clean();
  }
});
test('prepared host welcome cannot extend the original monotonic deadline', async () => {
  const socket = new Socket();
  const expiresAtMs = Date.now() + 60_000;
  socket.readyState = 1;
  const pending = awaitRecoveryWelcome(socket, controller().signal,
    { ...room, expectedExpiresAt: expiresAtMs, expectedDeadlineMono: performance.now() - 1 },
    'host', () => {}, () => {}, () => {});
  socket.message(welcome({ role: 'host', expiresAtMs }));
  await assert.rejects(pending, error => error.code === 'room-expired');
  socket.clean();
});

import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createContext, runInContext } from 'node:vm';
import test from 'node:test';
import { WebSocket } from 'ws';
import { bindLabMembers, createPairing, installRoomRandom, loadPairedServer, measurePairingClock } from './stream-lab-pairing.mjs';

const seed = '0123456789abcdef';
const roles = ['sharer', 'viewer-1', 'viewer-2', 'viewer-3', 'viewer-4'];
function localPage(origin) {
  const vm = createContext({ location: { origin } });
  runInContext('window=globalThis; window.top=window', vm);
  const page = new EventEmitter();
  const frame = {};
  page.mainFrame = () => frame;
  page.addInitScript = (fn, arg) => runInContext('(' + fn + ')(' + JSON.stringify(arg) + ')', vm);
  page.evaluate = (fn) => runInContext('(' + fn + ')()', vm);
  page.navigate = () => page.emit('request', { isNavigationRequest: () => true, frame: () => frame });
  return page;
}

test('fixture requires a single recognised coordinator member binding and an explicit seed', async () => {
  const source = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  const originalLines = source.split('\n');
  const changed = bindLabMembers(source).split('\n').filter((line, i) => line !== originalLines[i]);
  assert.equal(changed.length, 1);
  assert.match(changed[0], /testMode&&options.testMode===true&&isLoopback\(req\)/);
  for (const text of ['', source + source]) assert.throws(() => bindLabMembers(text), /one coordinator/);
  for (const invalid of [undefined, '', '123', '0'.repeat(16), 'A'.repeat(16)]) assert.throws(() => createPairing(invalid, []), /pair seed/);
});

test('role RNG repeats its stream only in the assigned local main document', () => {
  const origin = 'http://127.0.0.1:57000';
  function draws(randomSeed, options = {}) {
    const page = localPage(origin);
    page.evaluate(() => { window.initialRandom = Math.random; window.crypto = { getRandomValues: () => 43 }; });
    if (options.child) page.evaluate(() => { window.top = {}; });
    page.addInitScript(installRoomRandom, { origin: options.origin ?? origin, randomSeed });
    assert.equal(page.evaluate(() => crypto.getRandomValues()), 43);
    if (options.child || options.origin) {
      assert(page.evaluate(() => Math.random === initialRandom));
      return;
    }
    const values = [page.evaluate(() => Math.random()), page.evaluate(() => Math.random())];
    assert.equal(page.evaluate(() => window.__labRoomRandom().draws), 2);
    assert(page.evaluate(() => window.__labRoomRandom().intact));
    page.evaluate(() => { Math.random = initialRandom; });
    assert.equal(page.evaluate(() => window.__labRoomRandom().intact), false);
    return values;
  }
  assert.deepEqual(draws('a57ccd01'), draws('a57ccd01'));
  assert.notDeepEqual(draws('a57ccd01'), draws('a57ccd02'));
  draws('12345678', { child: true });
  draws('12345678', { origin: 'http://example.invalid' });
});

test('actual coordinator authenticates all five slots and sends the reproducible public roster', async t => {
  const { createControlServer } = await loadPairedServer(new URL('../server.mjs', import.meta.url));
  async function run(roomSeed) {
    const fixture = createPairing(roomSeed, [false, false, false, false]);
    const coord = createControlServer({ testMode: true, maxPeers: 6, iceServers: [], pairedMemberId: fixture.admit });
    const listening = once(coord.server, 'listening');
    coord.server.listen(0, '127.0.0.1');
    await listening;
    t.after(() => coord.close());
    const origin = 'http://127.0.0.1:' + coord.server.address().port;
    const signal = origin.replace('http:', 'ws:') + '/signal';
    const sourceKey = 'A'.repeat(43);
    const resp = await fetch(origin + '/api/rooms', { method: 'POST', body: JSON.stringify({ sourceKey }) });
    assert.equal(resp.status, 201);
    const room = await resp.json();
    async function inviteToken() {
      const res = await fetch(origin + '/api/directory', { method: 'POST',
        body: JSON.stringify({ action: 'invite-create', roomId: room.roomId, hostToken: room.hostToken }) });
      assert.equal(res.status, 200);
      return (await res.json()).token;
    }
    const pages = [];
    for (const [index, role] of roles.entries()) {
      const page = localPage(origin);
      pages.push(page);
      await fixture.attach(page, role, origin + '/');
      page.navigate();
      page.evaluate(() => Math.random());
      const socket = new WebSocket(signal);
      const observed = new EventEmitter();
      observed.url = () => signal;
      page.emit('websocket', observed);
      await once(socket, 'open');
      const response = once(socket, 'message');
      socket.send(JSON.stringify({ type: 'auth', roomId: room.roomId, sourceKey, forwarding: index === 0,
        token: index === 0 ? room.hostToken : await inviteToken() }));
      const [payload] = await response;
      assert.equal(JSON.parse(payload).type, 'welcome');
      observed.emit('framereceived', { payload });
      if (index === 0) await assert.rejects(fixture.receipt(), /Incomplete/);
    }
    const receipt = await fixture.receipt();
    assert.deepEqual(receipt.roles.map(r => r.role), roles);
    assert.deepEqual(receipt.roles.map(r => r.forwarding), [true, false, false, false, false]);
    assert(receipt.roles.every(r => /^[0-9a-f]{8}$/.test(r.randomSeed) && /^[A-Za-z0-9_-]{16}$/.test(r.memberId) && r.draws === 1));
    pages[2].navigate();
    await assert.rejects(fixture.receipt(), /viewer-2/);
    return { receipt, roomId: room.roomId };
  }
  const first = await run(seed);
  const second = await run(seed);
  const alternate = await run('0123456789abcdee');
  assert.deepEqual(first.receipt, second.receipt);
  assert.notEqual(first.roomId, second.roomId);
  for (const [i, row] of first.receipt.roles.entries()) {
    assert.notEqual(row.memberId, alternate.receipt.roles[i].memberId);
    assert.notEqual(row.randomSeed, alternate.receipt.roles[i].randomSeed);
  }
});

test('mismatched welcomes, reconnects and unexpected admissions invalidate a pairing', async () => {
  const origin = 'http://127.0.0.1:58700';
  for (const fault of ['bad-id', 'new-socket', 'extra-admission', 'wrong-role', 'no-rng']) {
    const fixture = createPairing(seed, []);
    const page = localPage(origin);
    await fixture.attach(page, 'sharer', origin);
    page.navigate();
    if (fault !== 'no-rng') page.evaluate(() => Math.random());
    const socket = new EventEmitter();
    socket.url = () => origin.replace('http:', 'ws:') + '/signal';
    page.emit('websocket', socket);
    const memberId = fixture.admit('host', true);
    socket.emit('framereceived', { payload: JSON.stringify({ type: 'welcome', selfId: fault === 'bad-id' ? 'unpaired' : memberId,
      role: fault === 'wrong-role' ? 'viewer' : 'host', participants: 1, peers: [] }) });
    if (fault === 'new-socket') page.emit('websocket', socket);
    if (fault === 'extra-admission') assert.throws(() => fixture.admit('viewer', false), /Unexpected/);
    await assert.rejects(fixture.receipt());
  }
});

test('bracketed renderer timing uses the shortest trip and rejects poor clock agreement', async () => {
  async function measure(pairs, stamps) {
    const page = { evaluate: async () => stamps.shift() };
    return measurePairingClock('viewer-1', page, () => pairs.shift());
  }
  const pairs = () => [100, 110, 120, 123, 130, 141];
  assert.deepEqual(await measure(pairs(), [105, 122, 139]), { sentEpochMs:120, rendererEpochMs:122, receivedEpochMs:123 });
  await assert.rejects(measure(pairs(), [105, 126, 139]), /viewer-1 renderer and host clocks/);
  await assert.rejects(measure([10,120,130,260,270,400], [60,180,330]), /within 100 ms/);
  await assert.rejects(measure([120,110], [115]), /monotonic clock/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash, generateKeyPairSync, sign} from 'node:crypto';
import {mkdtempSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {WebSocket} from 'ws';
import {createControlServer} from '../server.mjs';
import {publisherPayload} from '../publisher-contract.mjs';
import {publisherPostPayload, publisherCaptionPayload} from '../publisher-post-contract.mjs';

const secret = 'stable-test-secret-123456';
const sourceKey = 'A'.repeat(43);
const profile = 'semk2-room/1';
const nonce = 'A'.repeat(43);
const digest = value => createHash('sha256').update(value).digest('hex');

function keyPair() {
 const {publicKey, privateKey} = generateKeyPairSync('ed25519');
 return {publicKey: publicKey.export({format: 'der', type: 'spki'}).subarray(-32).toString('base64url'), privateKey};
}
function signed(record, payload, privateKey) {
 return {...record, signature: sign(null, payload(record), privateKey).toString('base64url')};
}
function receive(ws, type) {
 return new Promise((resolve, reject) => {
  const timer = setTimeout(() => { ws.off('message', onMessage); reject(Error(`Timed out waiting for ${type}`)); }, 2000);
  function onMessage(raw) {
   const message = JSON.parse(raw);
   if (message.type !== type) return;
   clearTimeout(timer);
   ws.off('message', onMessage);
   resolve(message);
  }
  ws.on('message', onMessage);
 });
}
async function exchange(ws, request, responseType) {
 const response = receive(ws, responseType);
 ws.send(JSON.stringify(request));
 return response;
}
function temporaryState() {
 const dir = mkdtempSync(join(tmpdir(), 'same-end-state-'));
 return {dir, path: join(dir, 'rooms.json'), remove: () => rmSync(dir, {recursive: true, force: true})};
}
async function start(path) {
 const control = createControlServer({testMode: true, createSecret: secret, stateFile: path, iceServers: []});
 await new Promise(resolve => control.server.listen(0, '127.0.0.1', resolve));
 const base = `http://127.0.0.1:${control.server.address().port}`;
 return {
  control, base,
  async post(path, body) {
   const response = await fetch(base + path, {method: 'POST', body: JSON.stringify(body)});
   return [response.status, await response.json()];
  },
  async join(room, token, session, roomSource = sourceKey) {
   const ws = new WebSocket(base.replace('http', 'ws') + '/signal');
   await once(ws, 'open');
   const welcome = await exchange(ws, {
    type: 'auth', roomId: room.roomId, token, sourceKey: roomSource, profile,
    forwarding: true, roomChatVersion: 1, ...(session ? {viewerSessionKey: session} : {})
   }, 'welcome');
   return [ws, welcome];
  }
 };
}
async function cleanup(fixture, state) {
 if (fixture?.control.server.listening) await fixture.control.close();
 state.remove();
}

test('local social room survives restart with link and membership; revocation persists', async () => {
 const state = temporaryState();
 let f;
 try {
  f = await start(state.path);
  const [status, room] = await f.post('/api/rooms', {sourceKey, profile});
  assert.equal(status, 201);
  await f.join(room, room.hostToken);
  const [code, link] = await f.post('/api/directory', {action: 'direct-create', roomId: room.roomId, hostToken: room.hostToken});
  assert.equal(code, 200);
  const [viewer] = await f.join(room, link.token, 'B'.repeat(43));
  const binding = await exchange(viewer, {type: 'member-bind', key: 'C'.repeat(42) + 'A'}, 'member-bindings');
  assert.equal(binding.records.length, 1);
  const saved = readFileSync(state.path, 'utf8');
  for (const token of [link.token, room.hostToken, room.viewerToken]) assert(!saved.includes(token));
  assert.equal(statSync(state.path).mode & 0o777, 0o600);

  await f.control.close();
  f = await start(state.path);
  assert.equal((await f.post('/api/directory', {action: 'direct-resolve', roomId: room.roomId, token: link.token}))[0], 200);
  const [returned, welcome] = await f.join(room, link.token, 'B'.repeat(43));
  assert.equal(welcome.role, 'viewer');
  assert.deepEqual(welcome.peers, []);
  assert.equal((await exchange(returned, {type: 'member-bindings-sync'}, 'member-bindings')).records.length, 1);
  assert.equal((await f.post('/api/directory', {action: 'direct-revoke', roomId: room.roomId, hostToken: room.hostToken}))[0], 200);

  await f.control.close();
  f = await start(state.path);
  assert.equal((await f.post('/api/directory', {action: 'direct-resolve', roomId: room.roomId, token: link.token}))[0], 400);
  assert.equal((await f.post('/api/directory', {action: 'direct-resolve', roomId: room.roomId, token: link.token, viewerSessionKey: 'B'.repeat(43)}))[0], 200);
  assert.throws(() => createControlServer({testMode: true, createSecret: 'wrong-secret-123456', stateFile: state.path, iceServers: []}), /snapshot/);
 } finally { await cleanup(f, state); }
});

test('invalid or inaccessible snapshot fails closed', () => {
 const state = temporaryState();
 try {
  assert.throws(() => createControlServer({testMode: true, stateFile: state.path}), /SECRET/);
  writeFileSync(state.path, 'broken');
  assert.throws(() => createControlServer({testMode: true, createSecret: secret, stateFile: state.path}));
  assert.throws(() => createControlServer({testMode: true, createSecret: secret, stateFile: 'relative'}), /absolute/);
 } finally { state.remove(); }
});

test('local expiry keeps only temporary proof that the old direct link ended', async t => {
 const state = temporaryState();
 const startTime = Date.now();
 const clock = t.mock.method(Date, 'now', () => startTime);
 let f;
 try {
  f = await start(state.path);
  const [status, room] = await f.post('/api/rooms', {sourceKey, profile});
  assert.equal(status, 201);
  await f.join(room, room.hostToken);
  const [created, link] = await f.post('/api/directory', {
   action: 'direct-create', roomId: room.roomId, hostToken: room.hostToken
  });
  assert.equal(created, 200);
  const resolve = (token = link.token) => f.post('/api/directory', {action: 'direct-resolve', roomId: room.roomId, token});

  assert.equal((await resolve())[0], 200);
  clock.mock.mockImplementation(() => room.expiresAtMs);
  const directory = await fetch(f.base + '/api/directory');
  assert.deepEqual(await directory.json(), {rooms: []});
  assert.deepEqual(await resolve(), [410, {code: 'room-expired', error: 'This room has ended.'}]);
  assert.equal((await resolve('Z'.repeat(43)))[0], 400);
  assert.deepEqual(JSON.parse(JSON.parse(readFileSync(state.path, 'utf8')).payload), []);

  await f.control.close();
  f = await start(state.path);
  assert.equal((await resolve())[0], 400);
 } finally {
  clock.mock.restore();
  await cleanup(f, state);
 }
});

test('write failure rejects creation and leaves coordinator unavailable until restart', async () => {
 const state = temporaryState();
 const f = await start(state.path);
 try {
  state.remove();
  assert.equal((await f.post('/api/rooms', {sourceKey, profile}))[0], 400);
  assert.equal((await f.post('/api/rooms', {sourceKey, profile}))[0], 503);
 } finally {
  await assert.rejects(f.control.close(), /storage unavailable/);
  state.remove();
 }
});

test('snapshot authentication rejects modifications and its room limit is enforced', async () => {
 const state = temporaryState();
 let f;
 try {
  f = await start(state.path);
  assert.equal((await f.post('/api/rooms', {sourceKey, profile}))[0], 201);
  await f.control.close();
  const original = readFileSync(state.path, 'utf8');
  const doc = JSON.parse(original);
  doc.payload = doc.payload.replace(sourceKey, 'B'.repeat(43));
  writeFileSync(state.path, JSON.stringify(doc));
  assert.throws(() => createControlServer({testMode: true, createSecret: secret, stateFile: state.path}), /authentication/);
  writeFileSync(state.path, original);
  assert.throws(() => createControlServer({testMode: true, createSecret: secret, stateFile: state.path, maxRooms: 0}), /snapshot/);
  writeFileSync(state.path, Buffer.alloc(16 * 1024 * 1024 + 1));
  assert.throws(() => createControlServer({testMode: true, createSecret: secret, stateFile: state.path}), /too large/);
 } finally { await cleanup(f, state); }
});

test('closing the last legacy socket removes the room durably before shutdown returns', async () => {
 const state = temporaryState();
 let f;
 try {
  f = await start(state.path);
  const [code, room] = await f.post('/api/rooms', {sourceKey});
  assert.equal(code, 201);
  const ws = new WebSocket(f.base.replace('http', 'ws') + '/signal');
  await once(ws, 'open');
  const welcome = await exchange(ws, {type: 'auth', roomId: room.roomId, token: room.hostToken, sourceKey, forwarding: true}, 'welcome');
  assert.equal(welcome.role, 'host');
  await f.control.close();
  f = await start(state.path);
  assert.equal(f.control.rooms.has(room.roomId), false);
 } finally { await cleanup(f, state); }
});

test('signed publisher catalogue and original expiry survive restart without duplicate replay', async () => {
 const state = temporaryState();
 const owner = keyPair(), publisher = keyPair();
 const authorSession = 'a'.repeat(43), unrelatedSession = 'b'.repeat(43);
 let f;
 try {
  f = await start(state.path);
  const [status, room] = await f.post('/api/rooms', {sourceKey: owner.publicKey, profile});
  assert.equal(status, 201);
  const [host] = await f.join(room, room.hostToken, undefined, owner.publicKey);
  let [author] = await f.join(room, room.viewerToken, authorSession, owner.publicKey);
  await exchange(host, {type: 'publisher-sync'}, 'publisher-snapshot');
  const now = Date.now();
  const grant = signed({
   version: 'semk2-publisher/1', roomId: room.roomId, member: digest(authorSession),
   sourceKey: publisher.publicKey, generation: 1, action: 'grant',
   issuedAtMs: now, expiresAtMs: Math.min(now + 120000, room.expiresAtMs)
  }, publisherPayload, owner.privateKey);
  const granted = await exchange(host, {type: 'publisher-authority', record: grant}, 'publisher-snapshot');
  assert.equal(granted.revision, 1);
  assert.deepEqual(granted.records, [grant]);

  const unsignedPost = {
   version: 'semk2-source-post/1', roomId: room.roomId, member: digest(authorSession),
   sourceKey: publisher.publicKey, generation: 1, clipId: 'A'.repeat(43),
   cardSha256: '1'.repeat(64), expiresAtMs: now + 120000
  };
  const post = signed(unsignedPost, publisherPostPayload, publisher.privateKey);
  const committed = await exchange(author, {type: 'publisher-post-commit', nonce, proof: post}, 'publisher-post-committed');
  assert.equal(committed.revision, 1);

  // A reconnect creates a new authenticated socket, avoiding the per-socket commit rate limit.
  [author] = await f.join(room, room.viewerToken, authorSession, owner.publicKey);
  const {version: _postVersion, ...common} = unsignedPost;
  const unsignedCaption = {...common, version: 'semk2-source-caption/1', captionSha256: '2'.repeat(64)};
  const caption = signed(unsignedCaption, publisherCaptionPayload, publisher.privateKey);
  const captionCommitted = await exchange(author, {type: 'publisher-caption-commit', nonce, proof: caption}, 'publisher-post-committed');
  assert.equal(captionCommitted.revision, 2);

  await f.control.close();
  f = await start(state.path);
  const [stranger, welcome] = await f.join(room, room.viewerToken, unrelatedSession, owner.publicKey);
  assert.equal(welcome.expiresAtMs, room.expiresAtMs);
  const denied = await exchange(stranger, {type: 'publisher-post-commit', nonce, proof: post}, 'publisher-post-error');
  assert.equal(denied.nonce, nonce);
  const snapshot = await exchange(stranger, {type: 'publisher-post-sync', nonce, maxPerSource: 32, includeCaptions: 1}, 'publisher-post-snapshot');
  assert.equal(snapshot.revision, 2);
  assert.equal(snapshot.roomExpiresAtMs, room.expiresAtMs);
  assert.equal(snapshot.entries.length, 1);
  assert.equal(snapshot.entries[0].cardSha256, unsignedPost.cardSha256);
  assert.equal(snapshot.entries[0].expiresAtMs, unsignedPost.expiresAtMs);
  assert.deepEqual(snapshot.captions, [{clipId: unsignedPost.clipId, captionSha256: unsignedCaption.captionSha256}]);
  const registry = await exchange(stranger, {type: 'publisher-sync'}, 'publisher-snapshot');
  assert.deepEqual(registry.records, [grant]);

  [author] = await f.join(room, room.viewerToken, authorSession, owner.publicKey);
  const replay = await exchange(author, {type: 'publisher-post-commit', nonce, proof: post}, 'publisher-post-committed');
  assert.equal(replay.revision, 2);
  [author] = await f.join(room, room.viewerToken, authorSession, owner.publicKey);
  const captionReplay = await exchange(author, {type: 'publisher-caption-commit', nonce, proof: caption}, 'publisher-post-committed');
  assert.equal(captionReplay.revision, 2);
  const afterReplay = await exchange(author, {type: 'publisher-post-sync', nonce, maxPerSource: 32, includeCaptions: 1}, 'publisher-post-snapshot');
  assert.equal(afterReplay.revision, 2);
  assert.equal(afterReplay.entries.length, 1);
  assert.deepEqual(afterReplay.captions, snapshot.captions);
 } finally { await cleanup(f, state); }
});

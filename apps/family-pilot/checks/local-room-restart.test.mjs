// These checks predate ADR-127 and exercise listing, links and large memberships with every room unlocked.
// checks/private-rooms.test.mjs covers private rooms and the undertakings as deployed.
import {roomPolicyForChecks} from '../infra/room-directory.mjs';
roomPolicyForChecks({required:false,slots:{private:1000,unlocked:1000}});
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
import {publisherPostPayload} from '../publisher-post-contract.mjs';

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
async function start(path, options = {}) {
 const control = createControlServer({testMode: true, createSecret: secret, stateFile: path, iceServers: [], ...options});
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

test('local moderation and its report queue persist across a restart', async () => {
 const state = temporaryState(), ownerKey = 'Y'.repeat(43);
 let f;
 try {
  f = await start(state.path, {ownerKey});
  const creation = await fetch(f.base + '/api/rooms', {method:'POST', headers:{'x-create-key':secret}, body:JSON.stringify({sourceKey, profile})});
  const room = await creation.json();
  assert.equal(creation.status, 201);
  const [host] = await f.join(room, room.hostToken);
  const directory = body => f.post('/api/directory', {roomId:room.roomId, ...body});
  assert.deepEqual(await directory({action:'report', kind:'room', reason:'other'}), [200, {sent:true}]);
  assert.equal((await directory({action:'owner-room', ownerKey, off:true, closed:true}))[0], 200);
  assert.equal((await exchange(host, {type:'ping'}, 'pong')).type, 'pong');
  await f.control.close();
  f = await start(state.path, {ownerKey});
  const [status, owner] = await directory({action:'owner-reports', ownerKey});
  assert.equal(status, 200);
  assert.equal(owner.reports[0].roomId, room.roomId);
  assert.equal(owner.rooms[0].closed, true);
  const guest = new WebSocket(f.base.replace('http', 'ws') + '/signal');
  await once(guest, 'open');
  const denied = await exchange(guest, {
   type:'auth',roomId:room.roomId,token:room.viewerToken,sourceKey,profile,forwarding:true,roomChatVersion:1
  }, 'error');
  assert.match(denied.message, /closed by the site owner/);
  assert.equal((await directory({action:'owner-room', ownerKey, off:false}))[0], 200);
  const [, welcome] = await f.join(room, room.viewerToken);
  assert.equal(welcome.role, 'viewer');
 } finally {
  await cleanup(f, state);
 }
});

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
  assert.deepEqual(await directory.json(), {rooms: [], plans: [], followers: 1, report: 1});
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

test('a restored local room ignores prior guest authority and keeps its expiry and owner', async () => {
 const state = temporaryState();
 const owner = keyPair(), guest = keyPair(), session = 'a'.repeat(43);
 let f;
 try {
  f = await start(state.path);
  const [status, room] = await f.post('/api/rooms', {sourceKey: owner.publicKey, profile});
  assert.equal(status, 201);
  await f.join(room, room.hostToken, undefined, owner.publicKey);
  const now = Date.now(), member = digest(session);
  const grant = signed({
   version: 'semk2-publisher/1', roomId: room.roomId, member,
   sourceKey: guest.publicKey, generation: 1, action: 'grant',
   issuedAtMs: now, expiresAtMs: now + 120000
  }, publisherPayload, owner.privateKey);
  const entry = {
   member, sourceKey: guest.publicKey, generation: 1, clipId: nonce,
   cardSha256: '1'.repeat(64), expiresAtMs: now + 120000
  };
  const stored = f.control.rooms.get(room.roomId);
  stored.publisherRegistry = {revision: 1, records: {[member]: grant}};
  stored.publisherPostIndex = {revision: 2, observedAtMs: now, entries: [{...entry, committedAtMs: now}]};
  await f.post('/api/directory', {action: 'direct-create', roomId: room.roomId, hostToken: room.hostToken});

  await f.control.close();
  f = await start(state.path);
  const [viewer, welcome] = await f.join(room, room.viewerToken, session, owner.publicKey);
  assert.equal(welcome.expiresAtMs, room.expiresAtMs);
  assert.equal(welcome.role, 'viewer');
  const registry = await exchange(viewer, {type: 'publisher-sync', nonce}, 'publisher-snapshot');
  assert.equal(registry.syncNonce, nonce);
  assert.equal(registry.revision, 2);
  assert.deepEqual(registry.records, []);
  assert.deepEqual(registry.active, []);

  const proof = signed({version: 'semk2-source-post/1', roomId: room.roomId, ...entry},
   publisherPostPayload, guest.privateKey);
  const denied = await exchange(viewer, {type: 'publisher-post-commit', nonce, proof}, 'publisher-post-error');
  assert.equal(denied.nonce, nonce);
  const snapshot = await exchange(viewer, {
   type: 'publisher-post-sync', nonce, maxPerSource: 32, includeCaptions: 1
  }, 'publisher-post-snapshot');
  assert.equal(snapshot.revision, 3);
  assert.deepEqual(snapshot.entries, []);
  assert.deepEqual(snapshot.captions, []);
  await exchange(viewer, {type: 'ping'}, 'pong');

  const [, returned] = await f.join(room, room.hostToken, undefined, owner.publicKey);
  assert.equal(returned.role, 'host');
  assert.equal(returned.sourceKey, owner.publicKey);
  assert.equal(returned.peers[0].id, welcome.selfId);
 } finally { await cleanup(f, state); }
});

test('local links work before capture, after a stop and on host return',async()=>{
 const state=temporaryState();
 const session='g'.repeat(43);
 let f;
 try{
  f=await start(state.path);
  const [,room]=await f.post('/api/rooms',{sourceKey,profile});
  const [host]=await f.join(room,room.hostToken);
  const [guest]=await f.join(room,room.viewerToken,session);
  const [,direct]=await f.post('/api/directory',{action:'direct-create',roomId:room.roomId,hostToken:room.hostToken});
  const fresh=(token=direct.token)=>f.post('/api/directory',{
   action:'direct-resolve',roomId:room.roomId,token,viewerSessionKey:session,resume:false
  });
  const share=(ws,state,sequence)=>exchange(ws,{type:'room-sharing',state,sequence},'room-sharing');
  const rooms=async(includeAway=true)=>(await (await fetch(f.base+'/api/directory'+(includeAway?'?includeAway=1':''))).json()).rooms;
  const [saved]=await f.post('/api/directory',{
   action:'listing',roomId:room.roomId,hostToken:room.hostToken,listed:true,title:'Fixture',
   description:'With a shared tab',host:'Host',openDirect:true
  });
  assert.equal(saved,200);
  const listed=(await rooms())[0].share;
  assert.ok(listed);
  const joinFresh=async()=>{
   for(const token of [direct.token,listed]){
    assert.equal((await fresh(token))[0],200);
    const [ws,welcome]=await f.join(room,token);
    assert.equal(welcome.role,'viewer');
    ws.close();
    await once(ws,'close');
   }
  };
  await joinFresh();
  assert.equal((await share(host,'active',1)).state,'active');
  assert.equal((await share(host,'stopped',2)).state,'stopped');
  assert.equal((await share(host,'active',1)).state,'stopped');
  assert.equal((await rooms())[0].share,listed);
  await joinFresh();
  const [newGuest]=await f.join(room,room.viewerToken);
  newGuest.close();
  await once(newGuest,'close');
  await exchange(guest,{type:'ping'},'pong');

  const departure=receive(guest,'peer-left');
  host.close();
  await departure;
  for(const token of [direct.token,listed])assert.equal((await fresh(token))[1].code,'room-host-away');
  assert.equal((await rooms())[0].availability,'host-away');
  assert.deepEqual(await rooms(false),[]);

  const auth={
   type:'auth',roomId:room.roomId,token:room.viewerToken,sourceKey,profile,
   forwarding:true,roomChatVersion:1,viewerSessionKey:session
  };
  const socket=()=>new WebSocket(f.base.replace('http','ws')+'/signal');
  const deliberate=socket();
  await once(deliberate,'open');
  const declined=await exchange(deliberate,{...auth,resume:false},'error');
  assert.equal(declined.code,'room-host-away');
  const resumed=socket();
  await once(resumed,'open');
  assert.equal((await exchange(resumed,{...auth,resume:true},'welcome')).role,'viewer');

  await f.control.close();
  f=await start(state.path);
  assert.equal((await fresh())[1].code,'room-host-away');
  assert.equal((await rooms())[0].participants,0);
  await f.join(room,room.hostToken);
  assert.equal((await rooms())[0].availability,undefined);
  assert.equal((await rooms())[0].share,listed);
  await joinFresh();
 }finally{await cleanup(f,state)}
});

test('a full local invitation confirms expiry with retained viewer proof and otherwise reports unavailable',async t=>{
 const state=temporaryState(),initial=Date.now();
 const clock=t.mock.method(Date,'now',()=>initial);
 let f;
 try{
  f=await start(state.path);
  const [,room]=await f.post('/api/rooms',{sourceKey,profile});
  await f.join(room,room.hostToken);
  const [,unstarted]=await f.post('/api/rooms',{sourceKey,profile});
  const invitation={type:'auth',roomId:room.roomId,token:room.viewerToken,sourceKey,
   profile,forwarding:true,roomChatVersion:1,resume:false};
  async function check(extra={}){
   const socket=new WebSocket(f.base.replace('http','ws')+'/signal');
   await once(socket,'open');
   const message=await exchange(socket,{...invitation,...extra},'error');
   socket.terminate();
   return message.code;
  }
  clock.mock.mockImplementation(()=>room.expiresAtMs);
  assert.equal(await check(),'room-expired');
  assert.equal(await check({token:'x'.repeat(43)}),'room-unavailable');
  assert.equal(await check({sourceKey:'x'.repeat(43)}),'room-unavailable');
  assert.equal(await check({roomId:unstarted.roomId,token:unstarted.viewerToken}),'room-unavailable');
  await f.control.close();
  f=await start(state.path);
  assert.equal(await check(),'room-unavailable');
 }finally{
  clock.mock.restore();
  await cleanup(f,state);
 }
});

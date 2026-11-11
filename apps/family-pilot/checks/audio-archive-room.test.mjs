import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import Module from 'node:module';
globalThis.crypto ??= webcrypto;
const built = await build({ stdin: { contents: "export * from './src/audio-archive-room';export * from './src/audio-archive-session';export * from './src/audio-archive-contract'", resolveDir: process.cwd(), loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', write: false });
const mod = new Module(process.cwd() + '/archive-room.cjs'); mod.filename = process.cwd() + '/archive-room.cjs'; mod.paths = Module._nodeModulePaths(process.cwd()); mod._compile(built.outputFiles[0].text, mod.filename); const a = mod.exports;
const keys = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);
const sourceKey = Buffer.from(await crypto.subtle.exportKey('raw', keys.publicKey)).toString('base64url');
const roomId = 'r'.repeat(22), selfId = 'a'.repeat(16), peer = 'b'.repeat(16);
const group = { recordingId: 'R'.repeat(43), epochId: 'R'.repeat(43), profile: 'aac96' };
const map = { timescale: 48000, movieTimescale: 1000, editMediaTimeTicks: 0, firstPtsTicks: 0, firstCommonTicks: 0, commonTimescale: 48000 };
const body = { type: 'same-end-audio-archive', version: 1, roomId, sourceKey, group, map, policy: { roomExpiresAtMs: 110000, forward: 'members-until-expiry' }, init: [200, 'a'.repeat(40), 'b'.repeat(64)], media: [[1, 0, 48000, 200, 'c'.repeat(40), 'd'.repeat(64)]] };
const record = await a.signArchiveRecord(body, keys.privateKey), digest = await a.archiveRecordDigest(record);
const descriptor = a.archiveRecordDescriptors(record).media;
function setup(extra = {}, roomExtra = {}) {
  let now = 100000, forwarding = true, mutualCalls = 0;
  const welcome = { roomId, sourceKey, selfId, role: 'viewer', profile: 'semk2-room/1', expiresAtMs: 110000, revision: 1, peers: [{ id: peer, role: 'host', forwarding: true, roomChatVersion: 1 }] };
  const session = a.createAudioArchiveSession(welcome, { roomId, sourceKey, role: 'viewer', generation: 1, current: () => true, canForward: () => forwarding, now: () => now, clock: () => now });
  const chat = session.bindChat(peer); chat.ready(true);
  const store = { getVerifiedRecord: async () => record, loadVerified: async () => ({ record, object: { descriptor, bytes: new Uint8Array(200) } }), ...extra };
  const room = a.createAudioArchiveRoom({ session, store, deletionGeneration: 0, sendChat: (_, __, current) => current(), onMutualCapability: () => mutualCalls++, ...roomExtra });
  return { session, room, setTime: n => now = n, setForward: value => { forwarding = value; session.forwardingChanged(); }, calls: () => mutualCalls };
}
const capability = JSON.stringify({ type: 'live-audio-archive-cap', version: 1, supported: true });
function bootstrap(s) { assert.equal(s.room.announce(peer), true); assert.equal(s.room.acceptCapability(peer, capability), true); }
function lane(s) { const channel = s.session.bindArchive(peer); assert.ok(channel); channel.ready(true); return channel; }
test('capability bootstrap uses chat before archive lane and rejects extra fields', () => {
  const s = setup(); bootstrap(s); assert.equal(s.calls(), 1); assert.equal(s.session.peer(peer).archiveLaneReady, false);
  assert.equal(s.room.acceptCapability(peer, JSON.stringify({ ...JSON.parse(capability), extra: true })), false);
});
test('exact verified proof and descriptor grant expires and is replaced safely', async () => {
  const s = setup(); bootstrap(s); lane(s);
  const p = await s.room.prepareServe(peer, 'N'.repeat(43), digest, 'media'); assert.ok(p);
  assert.equal(s.room.captureServe(peer, descriptor.infoHash), p); assert.equal(p.accepts({ ...descriptor, sequence: 2 }), false);
  assert.equal(await s.room.prepareServe(peer, 'O'.repeat(43), digest, 'media'), null);
  s.setTime(110000); assert.equal(p.current(), false); assert.equal(s.room.captureServe(peer, descriptor.infoHash), null);
});
test('off then on and lane replacement revoke old captured permit', async () => {
  const s = setup(); bootstrap(s); lane(s);
  const p = await s.room.prepareServe(peer, 'N'.repeat(43), digest, 'media'); assert.ok(p);
  s.setForward(false); s.setForward(true); assert.equal(p.current(), false);
  const next = await s.room.prepareServe(peer, 'O'.repeat(43), digest, 'media'); assert.ok(next);
  lane(s); assert.equal(next.current(), false);
});
test('wrong proof digest and corrupt store descriptor fail closed', async () => {
  const s = setup(); bootstrap(s); lane(s);
  assert.equal(await s.room.prepareServe(peer, 'N'.repeat(43), '0'.repeat(64), 'media'), null);
  const corrupt = setup({ loadVerified: async () => ({ record, object: { descriptor: { ...descriptor, sha256: '0'.repeat(64) }, bytes: new Uint8Array(200) } }) });
  bootstrap(corrupt); lane(corrupt); assert.equal(await corrupt.room.prepareServe(peer, 'N'.repeat(43), digest, 'media'), null);
});
test('offer nonce cannot be reused after release', async () => {
  const s = setup(); bootstrap(s); lane(s);
  const p = await s.room.prepareServe(peer, 'N'.repeat(43), digest, 'media'); assert.ok(p);
  s.room.release(peer, p);
  assert.equal(await s.room.prepareServe(peer, 'N'.repeat(43), digest, 'media'), null);
  assert.ok(await s.room.prepareServe(peer, 'O'.repeat(43), digest, 'media'));
});
test('one object offer admits only one OPEN while metadata stays permitted', async () => {
  const s=setup(); bootstrap(s); lane(s);
  const p=await s.room.prepareServe(peer,'N'.repeat(43),digest,'media'); assert.ok(p);
  assert.equal(s.room.captureServe(peer,descriptor.infoHash,'metadata'),p);
  assert.equal(s.room.captureServe(peer,descriptor.infoHash,'open'),p);
  assert.equal(s.room.captureServe(peer,descriptor.infoHash,'open'),null);
});
test('ignored storage abort settles caller while retaining admission until real completion', async () => {
  let release, entered, calls=0; const gate=new Promise(r=>release=r), started=new Promise(r=>entered=r);
  const s=setup({getVerifiedRecord:async()=>{calls++; if(calls===1){entered();await gate;} return record;}}); bootstrap(s); lane(s);
  const first=s.room.prepareServe(peer,'N'.repeat(43),digest,'media'); await started;
  const result=await Promise.race([first,new Promise((_,reject)=>setTimeout(()=>reject(Error('caller did not settle')),5500))]);
  assert.equal(result,null); assert.equal(await s.room.prepareServe(peer,'O'.repeat(43),digest,'media'),null); assert.equal(calls,1);
  release(); await new Promise(r=>setTimeout(r,10));
  assert.ok(await s.room.prepareServe(peer,'P'.repeat(43),digest,'media')); s.room.close();
});
test('room close settles blocked prepare without waiting for uncooperative storage', async () => {
  let entered; const started=new Promise(r=>entered=r);
  const s=setup({getVerifiedRecord:()=>{entered();return new Promise(()=>{});}}); bootstrap(s); lane(s);
  const first=s.room.prepareServe(peer,'N'.repeat(43),digest,'media'); await started; s.room.close();
  assert.equal(await Promise.race([first,new Promise((_,reject)=>setTimeout(()=>reject(Error('close did not settle')),200))]),null);
});
test('one quarantined supplier load does not block a different peer', async () => {
  let release,entered,calls=0; const gate=new Promise(r=>release=r), started=new Promise(r=>entered=r);
  const s=setup({getVerifiedRecord:async()=>{if(++calls===1){entered();await gate;}return record;}}); bootstrap(s); lane(s);
  const other='c'.repeat(16); s.session.acceptPeer({id:other,role:'viewer',forwarding:true,roomChatVersion:1});
  s.session.bindChat(other).ready(true); s.room.announce(other); s.room.acceptCapability(other,capability); s.session.bindArchive(other).ready(true);
  const first=s.room.prepareServe(peer,'N'.repeat(43),digest,'media'); await started;
  const second=await s.room.prepareServe(other,'O'.repeat(43),digest,'media'); assert.ok(second);
  s.room.release(other,second); assert.equal(await first,null); assert.equal(calls,2);
  release(); await new Promise(r=>setTimeout(r,10)); s.room.close();
});

test('expired permit remains charged while an active serving wire is held', async () => {
  const retired=[];const s=setup({}, {onPermitRetired:(peer,hash)=>retired.push([peer,hash])}); bootstrap(s); lane(s);
  const p=await s.room.prepareServe(peer,'N'.repeat(43),digest,'media');const done=s.room.acquireServing(p);assert.ok(done);
  assert.equal(s.room.workingUsage().activeServing,1);s.setTime(110000);await new Promise(r=>setTimeout(r,130));
  assert.deepEqual(retired,[[peer,descriptor.infoHash]]);assert.equal(s.room.workingUsage().objectBytes,600);
  done();done();assert.equal(s.room.workingUsage().activeServing,0);assert.equal(s.room.workingUsage().objectBytes,0);s.room.close();
});
test('released but unsettled wire still counts toward the two active supplier limit', async () => {
  const s=setup();bootstrap(s);lane(s);
  for(const other of ['c'.repeat(16),'d'.repeat(16)]) { s.session.acceptPeer({id:other,role:'viewer',forwarding:true,roomChatVersion:1}); s.session.bindChat(other).ready(true);s.room.announce(other);s.room.acceptCapability(other,capability);s.session.bindArchive(other).ready(true); }
  const c='c'.repeat(16),d='d'.repeat(16),p1=await s.room.prepareServe(peer,'N'.repeat(43),digest,'media'),p2=await s.room.prepareServe(c,'O'.repeat(43),digest,'media');
  const done1=s.room.acquireServing(p1),done2=s.room.acquireServing(p2);assert.ok(done1&&done2);
  s.room.release(peer,p1);const p3=await s.room.prepareServe(d,'P'.repeat(43),digest,'media');assert.ok(p3);
  assert.equal(s.room.acquireServing(p3),null);assert.equal(s.room.workingUsage().activeServing,2);assert.equal(s.room.workingUsage().objectBytes,1800);
  done1();const done3=s.room.acquireServing(p3);assert.ok(done3);done2();done3();s.room.release(c,p2);s.room.release(d,p3);assert.equal(s.room.workingUsage().objectBytes,0);s.room.close();
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import Module from 'node:module';
import { webcrypto } from 'node:crypto';
globalThis.crypto ??= webcrypto;
const wire = `export default class Wire {constructor(){globalThis.__archiveWire=this;this.events={}}on(k,f){this.events[k]=f;return this}handshake(){}destroy(){}}`;
const built = await build({ stdin: { contents: "export * from './src/peer-engine'; export * from './src/shared-send-arbiter'", resolveDir: process.cwd(), loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', write: false, plugins: [{ name: 'fake-wire', setup(b) { b.onResolve({ filter: /^bittorrent-protocol$/ }, () => ({ path: 'wire', namespace: 'test' })); b.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: wire, loader: 'js' })); } }] });
const mod = new Module(process.cwd() + '/archive-peer.cjs'); mod.filename = process.cwd() + '/archive-peer.cjs'; mod.paths = Module._nodeModulePaths(process.cwd()); mod._compile(built.outputFiles[0].text, mod.filename);
const { createObjectPeerEngine, createSharedSendArbiter } = mod.exports;
const tick = () => new Promise(r => setTimeout(r, 0));
function fixture() {
  let pc, allowed = true; const registrations = [], queued = [], sent = [];
  globalThis.RTCPeerConnection = class { constructor() { pc = this; this.signalingState = 'stable'; this.channels = []; this.sctp = { maxMessageSize: 16384 }; } createDataChannel(label) { const ch = { label, readyState: 'open', bufferedAmount: 0, send: p => sent.push(p), close() {} }; this.channels.push(ch); return ch; } async createOffer() { return { type: 'offer', sdp: 'x' }; } async setLocalDescription(d) { this.localDescription = { ...d, toJSON: () => d }; } close() {} };
  const sharedSender = { register(ch, peer, kind) { registrations.push([ch.label, kind]); return { trySend(payload, current) { if (!current()) return false; sent.push(payload); return true; }, send(payload, current) { return new Promise((resolve, reject) => queued.push({ payload, current, resolve, reject })); }, close() {} }; } };
  const engine = createObjectPeerEngine({ selfId: 'a', roomId: 'r', iceServers: [], sharedSender, dataSendClass: 'optional', sendSignal() {}, onState() {}, captureServe: () => { const token = () => allowed; return { current: token, accepts: () => true }; } }, 'audio', 'archive-');
  return { engine, registrations, queued, sent, get pc() { return pc; }, revoke: () => allowed = false };
}
test('archive slots register optional and queued piece checks captured permission', async () => {
  const s = fixture(); const d = await s.engine.put({ kind: 'media', track: 'audio', sequence: 1, mediaStartMs: 0, durationMs: 1, mime: 'audio/mp4', codecConfigId: 'x', bytes: new Uint8Array([1, 2, 3]) });
  await s.engine.connect('b', true); assert.deepEqual(s.registrations, [['archive-control', 'essential'], ['archive-slot-0', 'optional'], ['archive-slot-1', 'optional']]);
  s.pc.channels[0].onmessage({ data: JSON.stringify({ op: 'OPEN', slot: 1, g: 1, hash: d.infoHash }) }); await tick();
  globalThis.__archiveWire.events.data(new Uint8Array(3000)); await tick(); assert.equal(s.queued.length, 1); assert.ok(s.queued[0].payload.length <= 1024);
  s.revoke(); assert.equal(s.queued[0].current(), false); s.queued[0].reject(Error('revoked')); await tick(); s.engine.close();
});
test('default audio slots remain essential', async () => {
  const s = fixture(); s.engine.close();
  const regs = []; const sender = { register(ch, peer, kind) { regs.push(kind); return { send: async () => {}, trySend: () => true, close() {} }; } };
  const e = createObjectPeerEngine({ selfId: 'a', roomId: 'r', iceServers: [], sharedSender: sender, sendSignal() {}, onState() {} }, 'audio');
  await e.connect('b', true); assert.deepEqual(regs, ['essential', 'essential', 'essential']); e.close();
});

test('real shared arbiter sends bounded optional audio frames', async () => {
  const seed = fixture(); seed.engine.close();
  const sent = [], channels = [];
  globalThis.RTCPeerConnection = class { constructor() { this.signalingState = 'stable'; this.sctp = { maxMessageSize: 16384 }; } createDataChannel(label) { const ch = { label, readyState: 'open', bufferedAmount: 0, send(payload) { sent.push({ label, payload }); }, close() {} }; channels.push(ch); return ch; } async createOffer() { return { type: 'offer', sdp: 'x' }; } async setLocalDescription(d) { this.localDescription = { ...d, toJSON: () => d }; } close() {} };
  const arbiter = createSharedSendArbiter();
  const e = createObjectPeerEngine({ selfId: 'a', roomId: 'r', iceServers: [], sharedSender: arbiter, dataSendClass: 'optional', sendSignal() {}, onState() {}, captureServe: () => ({ current: () => true, accepts: () => true }) }, 'audio', 'archive-');
  const d = await e.put({ kind: 'media', track: 'audio', sequence: 1, mediaStartMs: 0, durationMs: 1, mime: 'audio/mp4', codecConfigId: 'x', bytes: new Uint8Array([1, 2, 3]) });
  await e.connect('b', true); channels[0].onmessage({ data: JSON.stringify({ op: 'OPEN', slot: 1, g: 1, hash: d.infoHash }) }); await tick();
  globalThis.__archiveWire.events.data(new Uint8Array(3000)); await new Promise(r => setTimeout(r, 70));
  const frames = sent.filter(x => x.label === 'archive-slot-1'); assert.equal(frames.length, 3); assert.ok(frames.every(x => x.payload.length <= 1024));
  e.close(); arbiter.close();
});
test('control queued before replacement cannot acquire a newer grant', async () => {
  const seed = fixture(); seed.engine.close();
  let release, entered; const wait = new Promise(r => release = r), started = new Promise(r => entered = r);
  let pc, oldValid = true, currentGrant = { current: () => oldValid, accepts: () => true }, calls = 0;
  globalThis.RTCPeerConnection = class { constructor() { pc = this; this.channels = []; this.signalingState = 'stable'; this.sctp = { maxMessageSize: 16384 }; } createDataChannel(label) { const ch = { label, readyState: 'open', bufferedAmount: 0, sent: [], send(p) { this.sent.push(p); }, close() {} }; this.channels.push(ch); return ch; } async createOffer() { return { type: 'offer', sdp: 'x' }; } async setLocalDescription(d) { this.localDescription = { ...d, toJSON: () => d }; } close() {} };
  const e = createObjectPeerEngine({ selfId: 'a', roomId: 'r', iceServers: [], sendSignal() {}, onState() {}, captureServe: () => currentGrant,
    authorizeObject: async () => { if (++calls === 1) { entered(); await wait; } return true; } }, 'audio', 'archive-');
  const d = await e.put({ kind: 'media', track: 'audio', sequence: 1, mediaStartMs: 0, durationMs: 1, mime: 'audio/mp4', codecConfigId: 'x', bytes: new Uint8Array([1, 2, 3]) });
  await e.connect('b', true); const control = pc.channels[0];
  control.onmessage({ data: JSON.stringify({ op: 'META_REQ', req: 'one', hash: d.infoHash }) }); await started;
  control.onmessage({ data: JSON.stringify({ op: 'OPEN', slot: 1, g: 1, hash: d.infoHash }) });
  oldValid = false; currentGrant = { current: () => true, accepts: () => true }; release(); await tick(); await tick();
  assert.equal(control.sent.some(s => JSON.parse(s).op === 'OPEN_ACK'), false); e.close();
});

test('a local clip read copies bytes without extending stream expiry or changing eviction order',async()=>{
  const start=Date.now;let now=start();
  Date.now=()=>now;
  const engine=createObjectPeerEngine({selfId:'a',roomId:'r',iceServers:[],sendSignal(){},onState(){},
    cacheTtlMs:1000,maxCacheBytes:200,cacheEviction:'lru'},'muxed');
  const add=n=>engine.put({kind:'media',track:'muxed',sequence:n,mediaStartMs:(n-1)*2000,durationMs:2000,
    mime:'video/mp4',codecConfigId:'test',bytes:new Uint8Array(100).fill(n)});
  try{
    const first=await add(1);const second=await add(2);
    now+=400;
    const copy=engine.readCached(first);copy.fill(99);
    assert.equal(engine.readCached(first)[0],1);
    assert.equal(engine.readCached({...first,sha256:'a'.repeat(64)}),undefined);
    await add(3);
    assert.equal(engine.readCached(first),undefined,'discard oldest, even after reading a copy');
    assert.equal(engine.readCached(second)[0],2);
    now+=700;
    assert.equal(engine.readCached(second),undefined,'expired without an intervening purge');
  }finally{Date.now=start;engine.close()}
});

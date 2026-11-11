import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import Module from 'node:module';
globalThis.crypto ??= webcrypto;
const built = await build({ stdin: { contents: "export * from './src/audio-archive-room';export * from './src/audio-archive-session';export * from './src/audio-archive-contract';export * from './src/object-integrity';export * from './src/shared-send-arbiter'", resolveDir: process.cwd(), loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', write: false });
const mod = new Module(process.cwd() + '/archive-transport.cjs'); mod.filename = process.cwd() + '/archive-transport.cjs'; mod.paths = Module._nodeModulePaths(process.cwd()); mod._compile(built.outputFiles[0].text, mod.filename); const a = mod.exports;
const keys = await crypto.subtle.generateKey('Ed25519', true, ['sign','verify']);
const sourceKey = Buffer.from(await crypto.subtle.exportKey('raw', keys.publicKey)).toString('base64url');
const roomId = 'r'.repeat(22), alice = 'a'.repeat(16), bob = 'b'.repeat(16), group = { recordingId:'R'.repeat(43), epochId:'R'.repeat(43), profile:'aac96' };
const map = { timescale:48000, movieTimescale:1000, editMediaTimeTicks:0, firstPtsTicks:0, firstCommonTicks:0, commonTimescale:48000 };
const hex = b => Buffer.from(b).toString('hex');
async function tuple(bytes) { const {info} = await a.buildObjectInfo(bytes); return [bytes.length, hex(await crypto.subtle.digest('SHA-1', info)), hex(await crypto.subtle.digest('SHA-256', bytes))]; }
const initBytes = new Uint8Array(200).fill(1), mediaBytes = new Uint8Array(300).fill(2), init = await tuple(initBytes), m = await tuple(mediaBytes);
const expiresAtMs = Date.now() + 60000;
const record = await a.signArchiveRecord({type:'same-end-audio-archive',version:1,roomId,sourceKey,group,policy:{roomExpiresAtMs:expiresAtMs,forward:'members-until-expiry'},map,init,media:[[1,0,48000,...m]]}, keys.privateKey);
const digest = await a.archiveRecordDigest(record), descriptors = a.archiveRecordDescriptors(record);
const defaults={record,digest,descriptors,initBytes,mediaBytes};
function fakeStore(supplier, data=defaults) {
  const {record,digest,descriptors,initBytes,mediaBytes}=data;
  const commits = [];
  return { commits,
    discoverPage: async () => ({ groups: supplier ? [{ group, firstSequence:1,lastSequence:1 }] : [], next:null, inventoryRevision:1 }),
    coverage: async () => ({ items: supplier ? [{ kind:'media',sequence:1,proofDigest:digest }] : [], nextSequence:null, inventoryRevision:1 }),
    getVerifiedRecord: async (_, d) => supplier && d === digest ? record : undefined,
    loadVerified: async (_, __, seq) => supplier ? { record, object: seq === 0 ? { descriptor:descriptors.init,bytes:initBytes } : { descriptor:descriptors.media,bytes:mediaBytes } } : undefined,
    commitVerifiedRecordAndRefs: async (_, r, objects) => { assert.equal(await a.archiveRecordDigest(r), digest); assert.equal(await a.verifyObjectBytes(objects[0].bytes, objects[0].descriptor), true); commits.push(objects[0]); return 'committed'; }
  };
}
function pair({ forwardA = true, forwardB = true, actualEngine = false, onProofHint = undefined, data = defaults } = {}) {
  const transports = new Map(), engines = new Map(), stores = new Map(), sessions = new Map(), signals = [];
  for (const [self,other,forwarding] of [[alice,bob,forwardA],[bob,alice,forwardB]]) {
    const welcome = {roomId,sourceKey,selfId:self,role:'viewer',profile:'semk2-room/1',expiresAtMs,revision:1,peers:[{id:other,role:'viewer',forwarding:other === alice ? forwardA : forwardB,roomChatVersion:1}]};
    const session = a.createAudioArchiveSession(welcome, {roomId,sourceKey,role:'viewer',generation:1,current:()=>true,canForward:()=>forwarding});
    const chat = session.bindChat(other); chat.ready(true); sessions.set(self,session);
    const store = fakeStore(self === bob,data); stores.set(self,store);
    const engineFactory = (options, namespace) => {
      assert.equal(namespace, 'live-audio-archive-1-');
      const e = { options, tokens:[], closes:0, holdReady:false, async connect(peer) { const token={}; e.tokens.push(token); options.onLinkCreated(peer,token); if (!e.holdReady) queueMicrotask(() => options.onDataReady(peer,true,token)); }, async handleSignal(peer, data) { signals.push([self,peer,data]); },
        async fetch(descriptor, peers, signal) { const supplier = engines.get(peers[0]); const p = supplier.options.captureServe(descriptor.infoHash,self); if (!p?.current() || !p.accepts(descriptor)) throw Error('unauthorized'); const loaded = await supplier.options.loadObject(descriptor.infoHash,self); try { if (signal?.aborted || !p.current() || !loaded || !await a.verifyObjectBytes(loaded.bytes,descriptor)) throw Error('stale or corrupt'); return loaded.bytes.slice(); } finally { loaded?.release?.(); } },
        closePeer(){e.closes++;}, close(){}, sendChat(){return false}, async put(){throw Error('unused')}, whenDigestsSettled:async()=>{}, has:()=>false,peek:()=>false,drop(){},stats:()=>({}) };
      engines.set(self,e); return e;
    };
    const t = a.createAudioArchiveTransport({session,store,deletionGeneration:0,onProofHint:self===alice?onProofHint:undefined,sharedSender:actualEngine ? a.createSharedSendArbiter() : {},iceServers:[],...(actualEngine ? {} : {engineFactory}),
      sendChat:(target,raw,current)=>{ queueMicrotask(()=>{if(current()) transports.get(target)?.receiveChat(self,raw)}); return true; }});
    transports.set(self,t);
  }
  return { transports, engines, stores, sessions, signals };
}
const tick = () => new Promise(r=>setTimeout(r,10));
async function ready(p) { p.transports.get(alice).announce(bob); p.transports.get(bob).announce(alice); await tick(); }
test('known group survives source absence: discovery, coverage, proof and exact media retrieval', async () => {
  const p = pair({forwardA:false}); await ready(p); const viewer=p.transports.get(alice);
  const groups = await viewer.discover(bob); assert.deepEqual(groups.items[0].group,group);
  const coverage = await viewer.coverage(bob,group,1); assert.equal(coverage.items[0].proofDigest,digest);
  assert.equal((await viewer.getProof(bob,digest)).media[0][0],1);
  const fetched = await viewer.fetchObject(bob,digest,'media'); assert.equal(fetched.result,'committed');
  assert.deepEqual(fetched.object.bytes,mediaBytes); assert.equal(p.stores.get(alice).commits.length,1);
  for(const t of p.transports.values()) t.close();
});
test('upload opt-out blocks serving but does not prevent receiving', async () => {
  const p=pair({forwardA:false}); await ready(p); assert.equal((await p.transports.get(alice).fetchObject(bob,digest,'init')).result,'committed');
  await assert.rejects(p.transports.get(bob).getProof(alice,digest)); for(const t of p.transports.values()) t.close();
});
test('wrong digest returns unavailable and close cancels pending work', async () => {
  const p=pair(); await ready(p); await assert.rejects(p.transports.get(alice).getProof(bob,'0'.repeat(64)));
  p.transports.get(alice).close(); await assert.rejects(p.transports.get(alice).coverage(bob,group,1)); p.transports.get(bob).close();
});
test('large authenticated signals are split and reassembled within message bounds', async () => {
  const p=pair(); await ready(p); p.engines.get(alice).options.sendSignal(bob,{description:{type:'offer',sdp:'x'.repeat(7000)}},()=>true); await tick();
  assert.equal(p.signals.length,1); assert.equal(p.signals[0][2].description.sdp.length,7000); for(const t of p.transports.values()) t.close();
});

function installFakeRtc() {
  const pcs = new Map(); globalThis.__archivePcs=pcs; globalThis.__archiveFrames=[]; let count = 0;
  globalThis.RTCPeerConnection = class {
    constructor() { this.id = String(++count); pcs.set(this.id,this); this.channels = []; this.signalingState = 'stable'; this.connectionState = 'connected'; this.remoteChannels=[]; this.sctp = { maxMessageSize: 16384 }; }
    createDataChannel(label) { const ch = { label, readyState:'connecting', bufferedAmount:0, ordered:true, maxRetransmits:null, maxPacketLifeTime:null, close() { this.readyState='closed'; }, send(payload) { if(typeof payload!=='string')globalThis.__archiveFrames.push(payload.byteLength); const target=this.target; const owned=typeof payload==='string' ? payload : new Uint8Array(payload).slice().buffer; queueMicrotask(()=>{ if(target?.readyState==='open') target.onmessage?.({data:owned}); }); } }; this.channels.push(ch); return ch; }
    async createOffer() { return {type:'offer',sdp:'fake-'+this.id}; }
    async createAnswer() { return {type:'answer',sdp:'answer'}; }
    async setLocalDescription(d) { this.localDescription={...d,toJSON:()=>d}; }
    async setRemoteDescription(d) { this.remoteDescription=d; if(d.type!=='offer') return; const other=pcs.get(d.sdp.slice(5)); const pairs=[]; for(const source of other.channels) { const target={ label:source.label, readyState:'connecting',bufferedAmount:0,ordered:true,maxRetransmits:null,maxPacketLifeTime:null,close(){this.readyState='closed';},send(payload){if(typeof payload!=='string')globalThis.__archiveFrames.push(payload.byteLength);const owned=typeof payload==='string'?payload:new Uint8Array(payload).slice().buffer;queueMicrotask(()=>{if(source.readyState==='open')source.onmessage?.({data:owned});});} }; source.target=target; this.remoteChannels.push(target); this.ondatachannel?.({channel:target}); pairs.push([source,target]); } queueMicrotask(()=>{for(const [left,right] of pairs){left.readyState='open';right.readyState='open';left.onopen?.();right.onopen?.();}}); }
    async addIceCandidate() {} close() {this.closed=true;}
  };
}
test('actual archive object engines exchange a verified object over controlled RTC channels', async () => {
  installFakeRtc(); const p=pair({actualEngine:true}); await ready(p);
  const result=await p.transports.get(alice).fetchObject(bob,digest,'media');
  assert.deepEqual(result.object.bytes,mediaBytes); assert.equal(p.stores.get(alice).commits.length,1);
  for(const t of p.transports.values()) t.close();
});
test('corrupt bytes cannot complete a transfer through the real object engines', async () => {
  installFakeRtc(); const p=pair({actualEngine:true});
  const original=p.stores.get(bob).loadVerified;
  p.stores.get(bob).loadVerified=async (...args)=>{const value=await original(...args); return {...value, object:{...value.object,bytes:new Uint8Array(value.object.bytes.length)}};};
  await ready(p); await assert.rejects(p.transports.get(alice).fetchObject(bob,digest,'media'));
  assert.equal(p.stores.get(alice).commits.length,0); for(const t of p.transports.values()) t.close();
});
test('membership removal cancels an awaiting RPC without accepting a late proof', async () => {
  const p=pair(); await ready(p); let release, entered;
  const gate=new Promise(r=>release=r), started=new Promise(r=>entered=r);
  p.stores.get(bob).getVerifiedRecord=async()=>{entered(); await gate; return record;};
  const pending=p.transports.get(alice).getProof(bob,digest); await started;
  p.sessions.get(alice).forgetPeer(bob); release();
  await assert.rejects(pending, /stale|unavailable/); assert.equal(p.stores.get(alice).commits.length,0);
  for(const t of p.transports.values()) t.close();
});
test('a silent supplier is bounded by the five second RPC deadline', async () => {
  const p=pair(); await ready(p); p.stores.get(bob).getVerifiedRecord=()=>new Promise(()=>{});
  const started=Date.now(); await assert.rejects(p.transports.get(alice).getProof(bob,digest), /timed out|stale/);
  assert.ok(Date.now()-started < 6000); for(const t of p.transports.values()) t.close();
});
test('one receiver transfer is admitted while another is active', async () => {
  const p=pair(); await ready(p); let release, entered; const gate=new Promise(r=>release=r), started=new Promise(r=>entered=r);
  const e=p.engines.get(alice), fetch=e.fetch; e.fetch=async(...args)=>{entered(); await gate; return fetch(...args);};
  const first=p.transports.get(alice).fetchObject(bob,digest,'media'); await started;
  await assert.rejects(p.transports.get(alice).fetchObject(bob,digest,'init'), /busy/);
  release(); assert.equal((await first).result,'committed'); for(const t of p.transports.values()) t.close();
});

async function proofAt(n) {
  const r = await a.signArchiveRecord({type:'same-end-audio-archive',version:1,roomId,sourceKey,group,policy:{roomExpiresAtMs:expiresAtMs,forward:'members-until-expiry'},map,init,media:[[n,(n-1)*48000,48000,...m]]}, keys.privateKey);
  return {record:r,digest:await a.archiveRecordDigest(r)};
}
test('proof hints are committed, rate-limited, and replace older pending group hints', async () => {
  const received=[], p=pair({onProofHint:(peer,hint)=>received.push({peer,hint,at:Date.now()})}); await ready(p);
  const one={record,digest}, two=await proofAt(2), three=await proofAt(3), values=new Map([one,two,three].map(x=>[x.digest,x.record]));
  p.stores.get(bob).getVerifiedRecord=async(_,key)=>values.get(key); const source=p.transports.get(bob);
  assert.equal(await source.announceProof(one.record,one.digest),true); await tick();
  assert.equal(await source.announceProof(two.record,two.digest),true); assert.equal(await source.announceProof(three.record,three.digest),true);
  await new Promise(r=>setTimeout(r,300));
  assert.deepEqual(received.map(x=>x.hint.sequence),[1,3]); assert.ok(received[1].at-received[0].at>=240);
  assert.equal(await source.announceProof(record,'0'.repeat(64)),false);
  p.stores.get(bob).getVerifiedRecord=async()=>undefined; assert.equal(await source.announceProof(record,digest),false);
  for(const t of p.transports.values())t.close();
});
test('hint receiver rejects forged schema and throttles replay', async () => {
  const received=[], p=pair({onProofHint:(peer,hint)=>received.push(hint)}); await ready(p);
  const t=p.transports.get(alice), hint={type:'audio-archive-proof-available',version:1,group,sequence:1,proofDigest:digest};
  assert.equal(t.receiveChat(bob,JSON.stringify({...hint,evil:true})),false);
  assert.equal(t.receiveChat(bob,JSON.stringify({...hint,sequence:0})),false);
  for(let i=0;i<20;i++)assert.equal(t.receiveChat(bob,JSON.stringify(hint)),true);
  assert.equal(received.length,1); for(const x of p.transports.values())x.close();
});
test('pending hints are discarded after chat replacement or close', async () => {
  for(const mode of ['replacement','forget','close']) {
    const received=[], p=pair({onProofHint:(peer,hint)=>received.push(hint)}); await ready(p);
    const source=p.transports.get(bob), second=await proofAt(2);
    p.stores.get(bob).getVerifiedRecord=async(_,key)=>key===digest?record:key===second.digest?second.record:undefined;
    assert.equal(await source.announceProof(record,digest),true); await tick();
    assert.equal(await source.announceProof(second.record,second.digest),true);
    if(mode==='close') source.close(); else if(mode==='forget') source.forgetPeer(alice); else p.sessions.get(bob).bindChat(alice);
    await new Promise(r=>setTimeout(r,300)); assert.deepEqual(received.map(x=>x.sequence),[1]);
    for(const x of p.transports.values())x.close();
  }
});

test('late readiness and close from a replaced lane cannot affect its replacement', async () => {
  const p=pair(); await ready(p); const t=p.transports.get(alice), session=p.sessions.get(alice), e=p.engines.get(alice);
  const old=e.tokens.at(-1); assert.equal(session.peer(bob).archiveLaneReady,true);
  const chat=session.bindChat(bob); chat.ready(true); e.holdReady=true; t.announce(bob);
  t.receiveChat(bob,JSON.stringify({type:'live-audio-archive-cap',version:1,supported:true}));
  const fresh=e.tokens.at(-1); assert.notEqual(fresh,old); assert.ok(e.closes>=1);
  assert.equal(session.peer(bob).archiveLaneReady,false);
  e.options.onDataReady(bob,true,old); e.options.onLinkClosed(bob,old);
  assert.equal(session.peer(bob).archiveLaneReady,false);
  e.options.onDataReady(bob,true,fresh); assert.equal(session.peer(bob).archiveLaneReady,true);
  e.options.onLinkClosed(bob,old); assert.equal(session.peer(bob).archiveLaneReady,true);
  for(const x of p.transports.values())x.close();
});

test('real archive engines replace already-open lanes and ignore old channel events', async () => {
  installFakeRtc(); const p=pair({actualEngine:true}); await ready(p);
  assert.equal(p.sessions.get(alice).peer(bob).archiveLaneReady,true);
  const old=[...globalThis.__archivePcs.values()];
  for(const [self,peer] of [[alice,bob],[bob,alice]]) { const chat=p.sessions.get(self).bindChat(peer); chat.ready(true); }
  p.transports.get(alice).announce(bob); p.transports.get(bob).announce(alice); await new Promise(r=>setTimeout(r,40));
  assert.ok(globalThis.__archivePcs.size>old.length);
  assert.equal(p.sessions.get(alice).peer(bob).archiveLaneReady,true);
  for(const pc of old)for(const channel of pc.channels){channel.onopen?.();channel.onclose?.();}
  assert.equal(p.sessions.get(alice).peer(bob).archiveLaneReady,true);
  for(const t of p.transports.values())t.close();
});
test('close settles a fetch while an uncooperative commit stays quarantined', async () => {
  const p=pair(); await ready(p); let release,entered;
  const gate=new Promise(r=>release=r), started=new Promise(r=>entered=r);
  p.stores.get(alice).commitVerifiedRecordAndRefs=async()=>{entered();await gate;return 'committed';};
  const pending=p.transports.get(alice).fetchObject(bob,digest,'media'); await started;
  p.transports.get(alice).close();
  await assert.rejects(Promise.race([pending,new Promise((_,reject)=>setTimeout(()=>reject(Error('close did not settle')),200))]), /aborted|stale/);
  assert.ok(p.transports.get(alice).workingUsage().objectBytes>0);
  release(); await tick(); assert.equal(p.transports.get(alice).workingUsage().objectBytes,0); p.transports.get(bob).close();
});
test('close settles a proof hint check despite stalled storage', async () => {
  const p=pair(); await ready(p); let entered;
  const started=new Promise(r=>entered=r); p.stores.get(bob).getVerifiedRecord=()=>{entered();return new Promise(()=>{});};
  const pending=p.transports.get(bob).announceProof(record,digest); await started; p.transports.get(bob).close();
  assert.equal(await Promise.race([pending,new Promise((_,reject)=>setTimeout(()=>reject(Error('close did not settle')),200))]),false);
  p.transports.get(alice).close();
});
test('stalled engine storage load returns by deadline and stays quarantined until settled', async () => {
  const p=pair(); await ready(p); let release, entered, calls=0;
  const gate=new Promise(r=>release=r), started=new Promise(r=>entered=r), store=p.stores.get(bob), original=store.loadVerified;
  store.loadVerified=async(...args)=>{calls++;if(calls===2){entered();await gate;}return original(...args);};
  const first=p.transports.get(alice).fetchObject(bob,digest,'media'); await started;
  await assert.rejects(Promise.race([first,new Promise((_,reject)=>setTimeout(()=>reject(Error('load did not settle')),5500))]));
  assert.equal(calls,2);
  assert.ok(p.transports.get(bob).workingUsage().objectBytes>0,'stalled load retains its reservation');
  await assert.rejects(p.transports.get(alice).fetchObject(bob,digest,'media'));
  assert.equal(calls,3,'new preparation may run, but a replacement load must not enter storage');
  release(); await tick();
  assert.equal(p.transports.get(bob).workingUsage().objectBytes,0);
  assert.equal((await p.transports.get(alice).fetchObject(bob,digest,'media')).result,'committed');
  for(const t of p.transports.values())t.close();
});

async function largeData(length) {
  const initBytes=new Uint8Array(256*1024).fill(71),mediaBytes=new Uint8Array(length).fill(83);
  const init=await tuple(initBytes), mt=await tuple(mediaBytes);
  const record=await a.signArchiveRecord({type:'same-end-audio-archive',version:1,roomId,sourceKey,group,policy:{roomExpiresAtMs:expiresAtMs,forward:'members-until-expiry'},map,init,media:[[1,0,16*48000,...mt]]},keys.privateKey);
  return {record,digest:await a.archiveRecordDigest(record),descriptors:a.archiveRecordDescriptors(record),initBytes,mediaBytes};
}
for(const length of [128*1024,512*1024])test(`full audio archive ${length} byte media and 256 KiB init via actual engines`,async()=>{
  const data=await largeData(length);installFakeRtc();const p=pair({actualEngine:true,data});await ready(p);
  const groups=await p.transports.get(alice).discover(bob);assert.deepEqual(groups.items[0].group,group);
  const c=await p.transports.get(alice).coverage(bob,group,1);assert.equal(c.items[0].proofDigest,data.digest);
  const init=await p.transports.get(alice).fetchObject(bob,data.digest,'init');assert.deepEqual(init.object.bytes,data.initBytes);
  const media=await p.transports.get(alice).fetchObject(bob,data.digest,'media');assert.deepEqual(media.object.bytes,data.mediaBytes);
  assert.ok(globalThis.__archiveFrames.length>=Math.ceil((length+256*1024)/1024));
  assert.ok(globalThis.__archiveFrames.every(n=>n<=1024));
  assert.equal(p.transports.get(alice).workingUsage().objectBytes,0);
  assert.equal(globalThis.__archivePcs.size,2,'completed transfers reuse the existing peer connections');
  for(const t of p.transports.values())t.close();
});
test('separate logical working budget refuses excess and retains unsettled holds',()=>{
  const b=a.createArchiveWorkBudget(),tickets=Array.from({length:4},()=>b.reserve(512*1024));
  assert.ok(tickets.every(Boolean));assert.equal(b.usage().objectBytes,6*1024*1024);assert.equal(b.reserve(1),null);
  const releaseHold=tickets[0].retain();tickets[0].release();assert.equal(b.reserve(1),null);releaseHold();
  const small=b.reserve(1);assert.ok(small);small.release();for(const t of tickets)t.release();assert.equal(b.usage().objectBytes,0);assert.equal(b.usage().totalLimit,8*1024*1024);
});

test('wrong 512 KiB object hash cannot commit through actual archive engines',async()=>{
  const data=await largeData(512*1024);installFakeRtc();const p=pair({actualEngine:true,data});
  const store=p.stores.get(bob),original=store.loadVerified;
  store.loadVerified=async(...args)=>{const value=await original(...args);if(args[2]!==0){const bytes=value.object.bytes.slice();bytes[100]^=1;return {...value,object:{...value.object,bytes}};}return value;};
  await ready(p);await assert.rejects(p.transports.get(alice).fetchObject(bob,data.digest,'media'));
  assert.equal(p.stores.get(alice).commits.length,0);await tick();assert.equal(p.transports.get(bob).workingUsage().objectBytes,0);for(const t of p.transports.values())t.close();
});
test('real sender prioritizes essential work and revokes queued optional archive frames',async()=>{
  const sender=a.createSharedSendArbiter(),out=[];
  const channel=label=>({readyState:'open',bufferedAmount:0,send:payload=>out.push([label,payload.byteLength])});
  const blocked=channel('blocked');blocked.bufferedAmount=65536;const held=sender.register(blocked,'b','essential');
  const optional=sender.register(channel('archive'),'b','optional'),essential=sender.register(channel('live'),'b','essential');
  let current=true;const stale=optional.send(new Uint8Array(1024),()=>current);const sound=essential.send(new Uint8Array([9]),()=>true);
  current=false;blocked.bufferedAmount=0;await sound;await assert.rejects(stale,/current/);assert.deepEqual(out,[['live',1]]);
  held.close();sender.close();
});

test('RELEASE of an idle OPEN retires its serving RTC and frees charge only after stop',async()=>{
  const data=await largeData(512*1024);installFakeRtc();const p=pair({actualEngine:true,data});await ready(p);
  const nonce='N'.repeat(43),supplier=p.transports.get(bob);
  assert.equal(supplier.receiveChat(alice,JSON.stringify({type:'live-audio-archive-object-request',version:1,nonce,requester:alice,supplier:bob,proofDigest:data.digest,kind:'media'})),true);
  for(let i=0;i<50&&!supplier.workingUsage().objectBytes;i++)await tick();
  assert.equal(supplier.workingUsage().objectBytes,3*512*1024); await new Promise(r=>setTimeout(r,50));
  const client=[...globalThis.__archivePcs.values()].find(x=>x.channels.length), server=[...globalThis.__archivePcs.values()].find(x=>x.remoteChannels.length);
  const control=client.channels.find(x=>x.label==='live-audio-archive-1-control');
  control.send(JSON.stringify({op:'OPEN',slot:0,g:1,hash:data.descriptors.media.infoHash}));
  for(let i=0;i<50&&!supplier.workingUsage().activeServing;i++)await tick();
  assert.equal(supplier.workingUsage().activeServing,1);
  assert.equal(supplier.receiveChat(alice,JSON.stringify({type:'live-audio-archive-release',version:1,nonce,requester:alice,supplier:bob})),true);
  await tick();assert.equal(server.closed,true);assert.equal(supplier.workingUsage().activeServing,0);assert.equal(supplier.workingUsage().objectBytes,0);
  assert.equal(supplier.receiveChat(alice,JSON.stringify({type:'live-audio-archive-release',version:1,nonce,requester:alice,supplier:bob})),true);assert.equal(supplier.workingUsage().objectBytes,0);
  for(const t of p.transports.values())t.close();
});

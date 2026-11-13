import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import Module from 'node:module';
globalThis.crypto ??= webcrypto;
const built = await build({ stdin: { contents: "export * from './src/audio-archive-room';export * from './src/audio-archive-session';export * from './src/audio-archive-contract';export * from './src/object-integrity';export * from './src/shared-send-arbiter';export * from './src/app-audio-archive-lifecycle';export * from './src/room-audio-archive';export * from './src/archive-proof-demand'", resolveDir: process.cwd(), loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', write: false });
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
function fakeStore(supplier) {
  const commits = [];
  return { commits,
    discoverPage: async () => ({ groups: supplier ? [{ group, firstSequence:1,lastSequence:1 }] : [], next:null, inventoryRevision:1 }),
    coverage: async () => ({ items: supplier ? [{ kind:'media',sequence:1,proofDigest:digest }] : [], nextSequence:null, inventoryRevision:1 }),
    getVerifiedRecord: async (_, d) => supplier && d === digest ? record : undefined,
    loadVerified: async (_, __, seq) => supplier ? { record, object: seq === 0 ? { descriptor:descriptors.init,bytes:initBytes } : { descriptor:descriptors.media,bytes:mediaBytes } } : undefined,
    commitVerifiedRecordAndRefs: async (_, r, objects) => { assert.equal(await a.archiveRecordDigest(r), digest); assert.equal(await a.verifyObjectBytes(objects[0].bytes, objects[0].descriptor), true); commits.push(objects[0]); return 'committed'; }
  };
}
function pair({ forwardA = true, forwardB = true, actualEngine = false, onProofHint = undefined, early = undefined } = {}) {
  const transports = new Map(), engines = new Map(), stores = new Map(), sessions = new Map(), signals = [];
  for (const [self,other,forwarding] of [[alice,bob,forwardA],[bob,alice,forwardB]]) {
    const welcome = {roomId,sourceKey,selfId:self,role:'viewer',profile:'semk2-room/1',expiresAtMs,revision:1,peers:[{id:other,role:'viewer',forwarding:other === alice ? forwardA : forwardB,roomChatVersion:1}]};
    const session = a.createAudioArchiveSession(welcome, {roomId,sourceKey,role:'viewer',generation:1,current:()=>true,canForward:()=>forwarding});
    const chat = session.bindChat(other); chat.ready(true); sessions.set(self,session);
    const store = fakeStore(self === bob); stores.set(self,store);
    const engineFactory = (options, namespace) => {
      assert.equal(namespace, 'live-audio-archive-1-'); assert.equal(options.dataSendClass, 'essential');
      const e = { options, tokens:[], closes:0, holdReady:false, async connect(peer) { const token={}; e.tokens.push(token); options.onLinkCreated(peer,token); if (!e.holdReady) queueMicrotask(() => options.onDataReady(peer,true,token)); }, async handleSignal(peer, data) { signals.push([self,peer,data]); },
        async fetch(descriptor, peers, signal) { const supplier = engines.get(peers[0]); const p = supplier.options.captureServe(descriptor.infoHash,self); if (!p?.current() || !p.accepts(descriptor)) throw Error('unauthorized'); const loaded = await supplier.options.loadObject(descriptor.infoHash,self); if (signal?.aborted || !p.current() || !loaded || !await a.verifyObjectBytes(loaded.bytes,descriptor)) throw Error('stale or corrupt'); return loaded.bytes.slice(); },
        closePeer(){e.closes++;}, close(){}, sendChat(){return false}, async put(){throw Error('unused')}, whenDigestsSettled:async()=>{}, has:()=>false,peek:()=>false,drop(){},stats:()=>({}) };
      engines.set(self,e); return e;
    };
    const t = a.createAudioArchiveTransport({session,store,deletionGeneration:0,onProofHint:self===alice?onProofHint:undefined,sharedSender:actualEngine ? a.createSharedSendArbiter() : {},iceServers:[],...(actualEngine ? {} : {engineFactory}),
      sendChat:(target,raw,current)=>{ queueMicrotask(()=>{if(current()){const delay=early&&self===bob&&target===alice&&JSON.parse(raw).type==='live-audio-archive-cap'&&!early.replayed;a.dispatchArchiveChat(raw,{account:()=>{},hasTransport:()=>!delay&&!!transports.get(target),receive:r=>transports.get(target)?.receiveChat(self,r),bufferCapability:r=>{if(delay)early.cap=r}})}}); return true; }});
    transports.set(self,t);
  }
  return { transports, engines, stores, sessions, signals };
}
const tick = () => new Promise(r=>setTimeout(r,10));
async function ready(p) { p.transports.get(alice).announce(bob); p.transports.get(bob).announce(alice); await tick(); }
test('actual chat dispatch delivers proof and verified objects become a later supplier',async()=>{
 let p;let accept;const proofReady=new Promise(r=>accept=r);p=pair({onProofHint:async(peer,hint)=>{const proof=await p.transports.get(alice).getProof(peer,hint.proofDigest);controller.acceptProof(proof);accept()}});
 const receiver=p.stores.get(alice),saved=new Map();receiver.currentGeneration=async()=>0;receiver.close=async()=>{};
 receiver.commitVerifiedRecordAndRefs=async(_scope,r,objects)=>{for(const object of objects)saved.set(object.descriptor.sequence,{record:r,object});return 'committed'};
 const controller=a.createRoomAudioArchive({scope:{roomId,sourceKey},expiresAtMs,current:()=>true,onStatus:()=>{},onProof:()=>{},storeFactory:async()=>receiver});
 assert.equal(await controller.ready(),'ready');await ready(p);
 assert.equal(controller.acceptVerifiedObject({group,map,descriptor:descriptors.init,copyBytes:()=>initBytes.slice()}),'queued');
 assert.equal(controller.acceptVerifiedObject({group,map,descriptor:descriptors.media,copyBytes:()=>mediaBytes.slice()}),'queued');
 assert.equal(await p.transports.get(bob).announceProof(record,digest),true);await proofReady;
 for(let i=0;i<100&&saved.size<2;i++)await tick();assert.equal(saved.size,2);
 receiver.getVerifiedRecord=async(_,d)=>d===digest?record:undefined;receiver.discoverPage=async()=>({groups:[{group,firstSequence:1,lastSequence:1}],next:null,inventoryRevision:1});receiver.coverage=async()=>({items:[{kind:'media',sequence:1,proofDigest:digest}],nextSequence:null,inventoryRevision:1});receiver.loadVerified=async(_,__,seq)=>saved.get(seq);
 assert.equal((await p.transports.get(bob).discover(alice)).items.length,1);
 const fetched=await p.transports.get(bob).fetchObject(alice,digest,'media');assert.deepEqual(fetched.object.bytes,mediaBytes);
 await controller.close();for(const t of p.transports.values())t.close();
});

test('valid early capability is buffered until the shared store and transport are ready',async()=>{const early={replayed:false},p=pair({early});p.transports.get(bob).announce(alice);await tick();assert.ok(early.cap);p.transports.get(alice).announce(bob);early.replayed=true;p.transports.get(alice).receiveChat(bob,early.cap);await tick();assert.equal((await p.transports.get(alice).discover(bob)).items.length,1);for(const t of p.transports.values())t.close()});


test('receiver objects queued before transport binds recover together from one signed proof',async()=>{
 const p=pair(),receiver=p.stores.get(alice),saved=[];receiver.currentGeneration=async()=>0;receiver.close=async()=>{};receiver.commitVerifiedRecordAndRefs=async(_,proof,objects)=>{assert.equal(await a.archiveRecordDigest(proof),digest);saved.push(...objects);return 'committed'};
 const statuses=[],controller=a.createRoomAudioArchive({scope:{roomId,sourceKey},expiresAtMs,current:()=>true,onStatus:x=>statuses.push(x),onProof:()=>{},storeFactory:async()=>receiver});
 let alive=true,bound=false,coverageCalls=0,proofCalls=0;const actual=p.transports.get(alice),tracked={coverage:(...args)=>{coverageCalls++;return actual.coverage(...args)},getProof:(...args)=>{proofCalls++;return actual.getProof(...args)}};const demand=a.createArchiveProofDemand({current:()=>alive,transport:()=>bound?tracked:undefined,peers:()=>[bob],accept:proof=>controller.acceptProof(proof)});
 try{await controller.ready();await ready(p);
  for(const object of [{descriptor:descriptors.init,bytes:initBytes},{descriptor:descriptors.media,bytes:mediaBytes}]){
   assert.equal(controller.acceptVerifiedObject({group,map,descriptor:object.descriptor,copyBytes:()=>object.bytes.slice()}),'queued');demand.request(group,object.descriptor.sequence);
  }
  await new Promise(r=>setTimeout(r,300));assert.equal(saved.length,0);bound=true;
  for(let n=0;n<200&&saved.length<2;n++)await new Promise(r=>setTimeout(r,20));
  assert.equal(saved.length,2);await new Promise(r=>setTimeout(r,300));assert.equal(coverageCalls,1);assert.equal(proofCalls,1);assert.equal(statuses.some(s=>s.gap),false);
 }finally{alive=false;demand.close();await controller.close();for(const t of p.transports.values())t.close()}
});

test('proof demand snapshot exposes bounded phase and timing without peer or group identifiers',async()=>{
 let release;const gate=new Promise(r=>{release=r});let alive=true;
 const demand=a.createArchiveProofDemand({current:()=>alive,transport:()=>({coverage:async()=>{await gate;return {items:[]}},getProof:async()=>record}),peers:()=>[bob],accept:()=>{}});
 try{
  demand.request(group,1);for(let n=0;n<30&&demand.snapshot().jobs[0]?.phase!=='coverage';n++)await tick();
  const snap=demand.snapshot();assert.equal(snap.jobs.length,1);assert.equal(snap.jobs[0].phase,'coverage');assert.equal(snap.jobs[0].profile,'aac96');assert.equal(snap.jobs[0].sequence,1);assert(snap.jobs[0].remainingMs<=4500);assert(!JSON.stringify(snap).includes(group.recordingId));assert(!JSON.stringify(snap).includes(bob));
 }finally{alive=false;release();demand.close()}
});

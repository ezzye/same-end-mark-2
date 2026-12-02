import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import Module from 'node:module';
globalThis.crypto ??= webcrypto;
const built = await build({ stdin: { contents: "export * from './src/audio-archive-room';export * from './src/audio-archive-session';export * from './src/audio-archive-contract';export * from './src/object-integrity';export * from './src/shared-send-arbiter';export * from './src/app-audio-archive-lifecycle';export * from './src/room-audio-archive';export * from './src/archive-proof-demand'", resolveDir: process.cwd(), loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', write: false, plugins:[{name:'count-real-archive-verification',setup(b){b.onLoad({filter:/audio-archive-contract\.ts$/},async args=>{const source=await readFile(args.path,'utf8');const needle='export function verifyArchiveRecord(\n  raw: unknown,\n  scope: ArchiveScope,\n): ArchiveRecord {';assert(source.includes(needle));return {contents:source.replace(needle,needle+'\n  (globalThis as any).__r59VerifyCount=((globalThis as any).__r59VerifyCount||0)+1;'),loader:'ts'}})}}] });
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
function pair({ forwardA = true, forwardB = true, actualEngine = false, onProofHint = undefined, onProofPush = undefined, early = undefined } = {}) {
  const transports = new Map(), engines = new Map(), stores = new Map(), sessions = new Map(), signals = [];
  for (const [self,other,forwarding] of [[alice,bob,forwardA],[bob,alice,forwardB]]) {
    const welcome = {roomId,sourceKey,selfId:self,role:'viewer',profile:'semk2-room/1',expiresAtMs,revision:1,peers:[{id:other,role:'viewer',forwarding:other === alice ? forwardA : forwardB,roomChatVersion:1}]};
    const session = a.createAudioArchiveSession(welcome, {roomId,sourceKey,role:'viewer',generation:1,current:()=>true,canForward:()=>forwarding});
    const chat = session.bindChat(other); chat.ready(true); sessions.set(self,session);
    const store = fakeStore(self === bob); stores.set(self,store);
    const engineFactory = (options, namespace) => {
      assert.equal(namespace, 'live-audio-archive-1-'); assert.equal(options.dataSendClass, 'playback-repair');
      const e = { options, tokens:[], closes:0, holdReady:false, async connect(peer) { const token={}; e.tokens.push(token); options.onLinkCreated(peer,token); if (!e.holdReady) queueMicrotask(() => options.onDataReady(peer,true,token)); }, async handleSignal(peer, data) { signals.push([self,peer,data]); },
        async fetch(descriptor, peers, signal) { const supplier = engines.get(peers[0]); const p = supplier.options.captureServe(descriptor.infoHash,self); if (!p?.current() || !p.accepts(descriptor)) throw Error('unauthorized'); const loaded = await supplier.options.loadObject(descriptor.infoHash,self); if (signal?.aborted || !p.current() || !loaded || !await a.verifyObjectBytes(loaded.bytes,descriptor)) throw Error('stale or corrupt'); return loaded.bytes.slice(); },
        closePeer(){e.closes++;}, close(){}, sendChat(){return false}, async put(){throw Error('unused')}, whenDigestsSettled:async()=>{}, has:()=>false,peek:()=>false,drop(){},stats:()=>({}) };
      engines.set(self,e); return e;
    };
    const t = a.createAudioArchiveTransport({session,store,deletionGeneration:0,onProofHint:self===alice?onProofHint:undefined,onProofPush:self===alice?onProofPush:undefined,sharedSender:actualEngine ? a.createSharedSendArbiter() : {},iceServers:[],...(actualEngine ? {} : {engineFactory}),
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
 let alive=true,bound=false,coverageCalls=0,proofCalls=0;const actual=p.transports.get(alice),tracked={coverage:(...args)=>{coverageCalls++;return actual.coverage(...args)},getProof:(...args)=>{proofCalls++;return actual.getProof(...args)}};const demand=a.createArchiveProofDemand({current:()=>alive,transport:()=>bound?tracked:undefined,peers:()=>[bob],accept:proof=>controller.acceptProof(proof)==='accepted'});
 try{await controller.ready();await ready(p);
  for(const object of [{descriptor:descriptors.init,bytes:initBytes},{descriptor:descriptors.media,bytes:mediaBytes}]){
   assert.equal(controller.acceptVerifiedObject({group,map,descriptor:object.descriptor,copyBytes:()=>object.bytes.slice()}),'queued');demand.request(group,object.descriptor.sequence,map,object.descriptor);
  }
  await new Promise(r=>setTimeout(r,300));assert.equal(saved.length,0);bound=true;
  for(let n=0;n<200&&saved.length<2;n++)await new Promise(r=>setTimeout(r,20));
  assert.equal(saved.length,2);await new Promise(r=>setTimeout(r,300));assert.equal(coverageCalls,1);assert.equal(proofCalls,1);assert.equal(statuses.some(s=>s.gap),false);
 }finally{alive=false;demand.close();await controller.close();for(const t of p.transports.values())t.close()}
});

test('proof demand snapshot exposes bounded phase and timing without peer or group identifiers',async()=>{
 let release;const gate=new Promise(r=>{release=r});let alive=true;
 const demand=a.createArchiveProofDemand({current:()=>alive,transport:()=>({coverage:async()=>{await gate;return {items:[]}},getProof:async()=>record}),peers:()=>[bob],accept:()=>true});
 try{
  demand.request(group,1,map,descriptors.media);for(let n=0;n<30&&demand.snapshot().jobs[0]?.phase!=='coverage';n++)await tick();
  const snap=demand.snapshot();assert.equal(snap.jobs.length,1);assert.equal(snap.jobs[0].phase,'coverage');assert.equal(snap.jobs[0].profile,'aac96');assert.equal(snap.jobs[0].sequence,1);assert(snap.jobs[0].remainingMs<=4500);assert(!JSON.stringify(snap).includes(group.recordingId));assert(!JSON.stringify(snap).includes(bob));
 }finally{alive=false;release();demand.close()}
});

test('accepted out-of-order proofs retire stale demand so newer verified media gets its slots',async()=>{
 const p=pair(),receiver=p.stores.get(alice),saved=[];receiver.currentGeneration=async()=>0;receiver.close=async()=>{};receiver.commitVerifiedRecordAndRefs=async(_,proof,objects)=>{assert.equal(a.verifyArchiveRecord(proof,{roomId,sourceKey}).signature,proof.signature);saved.push(...objects);return 'committed'};
 const controller=a.createRoomAudioArchive({scope:{roomId,sourceKey},expiresAtMs,current:()=>true,onStatus:()=>{},onProof:()=>{},storeFactory:async()=>receiver});
 let release;const blocked=new Promise(r=>{release=r});let alive=true,calls=0,acceptCalls=0;
 const actual=p.transports.get(alice),demand=a.createArchiveProofDemand({current:()=>alive,transport:()=>({coverage:async(...args)=>{if(++calls===1)await blocked;return actual.coverage(...args)},getProof:(...args)=>actual.getProof(...args)}),peers:()=>[bob],accept:proof=>{acceptCalls++;return controller.acceptProof(proof)==='accepted'}});
 const receive=object=>{assert.equal(controller.acceptVerifiedObject({group,map,descriptor:object.descriptor,copyBytes:()=>object.bytes.slice()}),'queued');demand.request(group,object.descriptor.sequence,map,object.descriptor)};
 try{
  await controller.ready();await ready(p);
  receive({descriptor:descriptors.init,bytes:initBytes});receive({descriptor:descriptors.media,bytes:mediaBytes});
  for(let n=0;n<50&&demand.snapshot().jobs[0]?.phase!=='coverage';n++)await tick();
  assert.equal(controller.acceptProof(record),'accepted');demand.satisfy(record);
  for(let n=0;n<100&&saved.length<2;n++)await tick();assert.equal(saved.length,2);
  const objects=[];
  for(const n of [2,3]){const bytes=new Uint8Array(300).fill(n+3),t=await tuple(bytes);const signed=await a.signArchiveRecord({...record,media:[[n,(n-1)*48000,48000,...t]]},keys.privateKey);objects.push({descriptor:a.archiveRecordDescriptors(signed).media,bytes})}
  for(const object of objects)receive(object);
  assert.deepEqual(demand.snapshot().jobs.map(x=>x.sequence).sort(),[2,3]);
  for(let n=0;n<100&&calls<2;n++)await tick();assert(calls>=2,'retired blocked operation must not hold the logical worker');
  // An already accepted proof does not use a slot again.
  demand.request(group,1,map,descriptors.media);assert.deepEqual(demand.snapshot().jobs.map(x=>x.sequence).sort(),[2,3]);
  release();await new Promise(r=>setTimeout(r,150));assert.equal(acceptCalls,0,'late retired response cannot accept an obsolete proof');
 }finally{alive=false;release();demand.close();await controller.close();for(const t of p.transports.values())t.close()}
});


test('proof reconciliation requires exact signed mapping and descriptor',async()=>{
 let alive=true;const demand=a.createArchiveProofDemand({current:()=>alive,transport:()=>undefined,peers:()=>[],accept:()=>true});
 try{
  demand.request(group,1,map,descriptors.media);
  const wrongMap={...map,firstCommonTicks:1},different=await a.signArchiveRecord({...record,map:wrongMap},keys.privateKey);
  demand.satisfy(different);assert.equal(demand.snapshot().jobs.length,1);
  const bytes=new Uint8Array(300).fill(17),t=await tuple(bytes),wrongBytes=await a.signArchiveRecord({...record,media:[[1,0,48000,...t]]},keys.privateKey);
  demand.satisfy(wrongBytes);assert.equal(demand.snapshot().jobs.length,1);
  demand.satisfy(record);assert.equal(demand.snapshot().jobs.length,0);
  demand.request(group,1,{...map,firstCommonTicks:2},descriptors.media);assert.equal(demand.snapshot().jobs.length,1);
 }finally{alive=false;demand.close()}
});

test('accepted-proof identity memory expires oldest at the controller limit',async()=>{
 let alive=true;const demand=a.createArchiveProofDemand({current:()=>alive,transport:()=>undefined,peers:()=>[],accept:()=>true});
 try{
  for(let n=1;n<=17;n++){
   const bytes=new Uint8Array(300).fill(n),t=await tuple(bytes),proof=await a.signArchiveRecord({...record,media:[[n,(n-1)*48000,48000,...t]]},keys.privateKey);
   demand.satisfy(proof);if(n===1){const d=a.archiveRecordDescriptors(proof).media;demand.request(group,1,map,d);assert.equal(demand.snapshot().jobs.length,0)}
  }
  const bytes=new Uint8Array(300).fill(1),t=await tuple(bytes),old=await a.signArchiveRecord({...record,media:[[1,0,48000,...t]]},keys.privateKey);
  demand.request(group,1,map,a.archiveRecordDescriptors(old).media);assert.equal(demand.snapshot().jobs.length,1);
 }finally{alive=false;demand.close()}
});


test('mutual peers push a stored signed proof directly and persist verified audio without proof RPC',async()=>{
 let pushed=0,p,controller;const statuses=[],saved=[];
 p=pair({onProofPush:(_peer,proof)=>{pushed++;assert.equal(controller.acceptProof(proof),'accepted')}});
 const receiver=p.stores.get(alice);receiver.currentGeneration=async()=>0;receiver.close=async()=>{};receiver.commitVerifiedRecordAndRefs=async(_,proof,objects)=>{assert.equal(await a.archiveRecordDigest(proof),digest);saved.push(...objects);return 'committed'};
 controller=a.createRoomAudioArchive({scope:{roomId,sourceKey},expiresAtMs,current:()=>true,onStatus:x=>statuses.push(x),onProof:()=>{},storeFactory:async()=>receiver});
 try{
  await controller.ready();await ready(p);
  for(const object of [{descriptor:descriptors.init,bytes:initBytes},{descriptor:descriptors.media,bytes:mediaBytes}])assert.equal(controller.acceptVerifiedObject({group,map,descriptor:object.descriptor,copyBytes:()=>object.bytes.slice()}),'queued');
  assert.equal(await p.transports.get(bob).announceProof(record,digest),true);
  for(let n=0;n<150&&saved.length<2;n++)await tick();
  assert.equal(pushed,1);assert.equal(saved.length,2);assert.equal(statuses.some(x=>x.gap),false);
 }finally{await controller.close();for(const t of p.transports.values())t.close()}
});

test('proof push rejects forged signature, mismatched digest, expired policy and nonmember',async()=>{
 const received=[],p=pair({onProofPush:(_peer,proof)=>received.push(proof)});try{
  await ready(p);const transport=p.transports.get(alice),message={type:'live-audio-archive-proof-push',version:1,group,sequence:1,proofDigest:digest,record};
  assert.equal(transport.receiveChat('x'.repeat(16),JSON.stringify(message)),false);
  assert.equal(transport.receiveChat(bob,JSON.stringify({...message,record:{...record,signature:'A'.repeat(86)}})),false);
  await new Promise(r=>setTimeout(r,275));
  const wrongPolicy=await a.signArchiveRecord({...record,policy:{...record.policy,roomExpiresAtMs:expiresAtMs+1}},keys.privateKey);
  assert.equal(transport.receiveChat(bob,JSON.stringify({...message,record:wrongPolicy})),false);
  await new Promise(r=>setTimeout(r,275));
  assert.equal(transport.receiveChat(bob,JSON.stringify({...message,proofDigest:'0'.repeat(64)})),true);
  await new Promise(r=>setTimeout(r,300));assert.equal(received.length,0);
  assert.equal(transport.receiveChat(bob,JSON.stringify(message)),true);
  for(let n=0;n<100&&!received.length;n++)await tick();assert.equal(received.length,1);
 }finally{for(const t of p.transports.values())t.close()}
});

test('bounded push queue retains short consecutive same-profile proof bursts',async()=>{
 const received=[],p=pair({onProofPush:(_peer,proof)=>received.push(proof.media[0][0])}),supplier=p.stores.get(bob),records=new Map();
 try{
  await ready(p);for(let n=1;n<=4;n++){
   const bytes=new Uint8Array(300).fill(n),t=await tuple(bytes),proof=await a.signArchiveRecord({...record,media:[[n,(n-1)*48000,48000,...t]]},keys.privateKey);records.set(await a.archiveRecordDigest(proof),proof);
  }
  supplier.getVerifiedRecord=async(_,d)=>records.get(d);
  const results=await Promise.all([...records].map(([id,proof])=>p.transports.get(bob).announceProof(proof,id)));
  assert(results.every(Boolean));for(let n=0;n<200&&received.length<4;n++)await tick();assert.deepEqual(received,[1,2,3,4]);
 }finally{for(const t of p.transports.values())t.close()}
});

test('sender cannot push a proof missing from its verified store',async()=>{
 const received=[],p=pair({onProofPush:(_peer,proof)=>received.push(proof)});
 try{await ready(p);p.stores.get(bob).getVerifiedRecord=async()=>undefined;assert.equal(await p.transports.get(bob).announceProof(record,digest),false);await new Promise(r=>setTimeout(r,300));assert.equal(received.length,0)}
 finally{for(const t of p.transports.values())t.close()}
});


test('mutual-peer invalid proof burst is bounded to six then four per second',async()=>{
 const p=pair({onProofPush:()=>{throw Error('forged proof accepted')}});try{
  await ready(p);const transport=p.transports.get(alice),message={type:'live-audio-archive-proof-push',version:1,group,sequence:1,proofDigest:digest,record:{...record,signature:'A'.repeat(86)}};
  const before=globalThis.__r59VerifyCount||0;
  for(let n=0;n<50;n++)transport.receiveChat(bob,JSON.stringify(message));
  assert.equal(globalThis.__r59VerifyCount-before,6);
  await new Promise(r=>setTimeout(r,275));transport.receiveChat(bob,JSON.stringify(message));assert.equal(globalThis.__r59VerifyCount-before,7);
 }finally{for(const t of p.transports.values())t.close()}
});

test('proof interest keeps both warmed viewer profiles and suppresses unselected legacy pushes',async()=>{
 const received=[],p=pair({onProofPush:(_peer,proof)=>received.push(proof.group.profile)}),supplier=p.stores.get(bob),records=new Map();
 try{
  await ready(p);const receiver=p.transports.get(alice);
  const low={...group,profile:'aac48mono',epochId:'S'.repeat(43)},legacy={...group,profile:'legacy'};
  receiver.setProofInterest(group);receiver.setProofInterest(low);receiver.setProofInterest(group);receiver.setProofInterest(low);
  await tick();
  for(const g of [legacy,group,low]){const proof=await a.signArchiveRecord({...record,group:g},keys.privateKey);records.set(await a.archiveRecordDigest(proof),proof)}
  supplier.getVerifiedRecord=async(_,id)=>records.get(id);
  const results=await Promise.all([...records].map(([id,proof])=>p.transports.get(bob).announceProof(proof,id)));
  assert(results.every(Boolean));for(let n=0;n<150&&received.length<2;n++)await tick();
  assert.deepEqual(received.sort(),['aac48mono','aac96']);
 }finally{for(const t of p.transports.values())t.close()}
});


test('signed proofs arriving in a short network burst survive the token bucket',async()=>{
 const received=[],p=pair({onProofPush:(_peer,proof)=>received.push(proof.media[0][0])});
 try{
  await ready(p);const transport=p.transports.get(alice);
  for(let n=1;n<=4;n++){
   const bytes=new Uint8Array(300).fill(n),t=await tuple(bytes),proof=await a.signArchiveRecord({...record,media:[[n,(n-1)*48000,48000,...t]]},keys.privateKey),proofDigest=await a.archiveRecordDigest(proof);
   assert.equal(transport.receiveChat(bob,JSON.stringify({type:'live-audio-archive-proof-push',version:1,group,sequence:n,proofDigest,record:proof})),true);
  }
  for(let n=0;n<100&&received.length<4;n++)await tick();assert.deepEqual(received.sort(),[1,2,3,4]);
 }finally{for(const t of p.transports.values())t.close()}
});

test('proof-interest messages are membership fenced and limited to two groups in one recording',async()=>{
 const p=pair({onProofPush:()=>{}});try{
  await ready(p);const source=p.transports.get(bob),type='live-audio-archive-proof-interest',low={...group,profile:'aac48mono',epochId:'S'.repeat(43)},foreign={...group,recordingId:'T'.repeat(43),epochId:'T'.repeat(43)};
  const message=groups=>JSON.stringify({type,version:1,groups});
  assert.equal(source.receiveChat('x'.repeat(16),message([group])),false);
  assert.equal(source.receiveChat(alice,message([group,group])),false);
  assert.equal(source.receiveChat(alice,message([group,low,group])),false);
  assert.equal(source.receiveChat(alice,message([group,foreign])),false);
  assert.equal(source.receiveChat(alice,message([group,low])),true);
 }finally{for(const t of p.transports.values())t.close()}
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import Module from 'node:module';
import {webcrypto} from 'node:crypto';
import 'fake-indexeddb/auto';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const out=await build({stdin:{contents:"export {createObjectPeerEngine} from './src/peer-engine'; export {createLiveFragmentResume} from './src/live-fragment-resume'; export {openSocialFeedDisk,deleteSocialFeedDisk} from './src/social-feed-disk'; export {markAutomaticClipTimeout,isAutomaticClipTimeout,isClipResumableError} from './src/audio-safety-cancellation';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/peer-cancel-bundle.cjs');mod.filename=process.cwd()+'/peer-cancel-bundle.cjs';mod.paths=Module._nodeModulePaths(process.cwd());mod._compile(out.outputFiles[0].text,mod.filename);
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let i=0;i<200;i++){if(fn())return;await pause(5)}throw Error('fixture timeout')}
async function fixture(pieceWindow=1,liveUpload=false,liveReceive=false){
 const pcs=[],received=[];let heldAck,onRequest,mutate,mutateControl,reentrant;
 class Channel{constructor(label){this.label=label;this.readyState='open';this.bufferedAmount=0;this.ordered=true;this.maxRetransmits=null;this.maxPacketLifeTime=null;this.sent=[]}
  send(data){if(mutateControl && !this.requester && this.label==='control' && typeof data==='string')data=mutateControl(data);if(mutate && !this.requester && this.label==='slot-0' && data instanceof Uint8Array)data=mutate(data);this.sent.push(data);if(this.label==='slot-0' && this.requester && data instanceof Uint8Array && data[4]===0 && data[9]===6)onRequest?.();if(typeof data==='string'&&this.label==='control'&&JSON.parse(data).op==='OPEN_ACK'&&!heldAck){heldAck=()=>this.peer.onmessage?.({data});return}queueMicrotask(()=>this.peer.onmessage?.({data:typeof data==='string'?data:data.slice().buffer}))}
  close(){this.readyState='closed'} }
 class PC{constructor(){this.channels=[];this.signalingState='stable';this.sctp={maxMessageSize:16384};this.closed=false;pcs.push(this)}createDataChannel(label){const c=new Channel(label);this.channels.push(c);return c}async createOffer(){return {type:'offer',sdp:'x'}}async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}close(){this.closed=true}}
 globalThis.RTCPeerConnection=PC;
 const opts=id=>({selfId:id,roomId:'room',iceServers:[],sendSignal(){},onState(){},chatAllowed:()=>true,onChatMessage:(_id,m)=>received.push(m),onChatState:(_id,ready)=>{if(!ready&&reentrant){const fn=reentrant;reentrant=undefined;fn()}}});
 const reader=mod.exports.createObjectPeerEngine({...opts('a'),pieceWindow,...(liveReceive?{isLiveReceiveHash:()=>true}:{})},'muxed'),writer=mod.exports.createObjectPeerEngine({...opts('b'),pieceWindow,...(liveUpload?{liveControl:{isStreamHash:()=>true,allowed:()=>true,onReady(){},onMessage(){}}}:{})},'muxed');
 await writer.connect('a',false);await reader.connect('b',true);
 for(const c of pcs[1].channels){c.requester=true;const remote=new Channel(c.label);c.peer=remote;remote.peer=c;pcs[0].channels.push(remote);pcs[0].ondatachannel({channel:remote})}
 const bytes=new Uint8Array(50000).map((_,i)=>i%251);
 const d=await writer.put({kind:'media',track:'muxed',sequence:1,mediaStartMs:0,durationMs:1,mime:'video/mp4',codecConfigId:'x',bytes});
 let second;
 return {reader,writer,pcs,d,bytes,received,ack:()=>heldAck?.(),hasAck:()=>!!heldAck,onRequest:fn=>{onRequest=fn},mutate:fn=>{mutate=fn},mutateControl:fn=>{mutateControl=fn},onClose:fn=>{reentrant=fn},async addSecond(){second=mod.exports.createObjectPeerEngine({...opts('c'),pieceWindow},'muxed');await second.connect('a',false);await reader.connect('c',true);for(const c of pcs[3].channels){c.requester=true;const remote=new Channel(c.label);c.peer=remote;remote.peer=c;pcs[2].channels.push(remote);pcs[2].ondatachannel({channel:remote})}await second.put({kind:'media',track:'muxed',sequence:1,mediaStartMs:0,durationMs:1,mime:'video/mp4',codecConfigId:'x',bytes})},dropSecond(){second?.drop(d.infoHash)},close(){reader.close();writer.close();second?.close()}};
}
test('authenticated pieces report partial progress before final object verification; observer errors are isolated',async()=>{
 const f=await fixture();try{const seen=[];const pending=f.reader.fetch(f.d,['b'],undefined,p=>{seen.push({...p,cached:f.reader.has(f.d.infoHash)});if(seen.length===1)throw Error('observer')});await until(f.hasAck);f.ack();assert.deepEqual(await pending,f.bytes);assert.deepEqual(seen.map(p=>p.verifiedBytes),[16384,32768,49152,50000]);assert(seen.every(p=>p.totalBytes===50000&&!p.cached));assert.equal(f.reader.has(f.d.infoHash),true)}finally{f.close()}
});
test('corrupt piece emits no progress for that piece and never caches',async()=>{
 const f=await fixture();try{let corrupted=false,body=false;f.mutate(data=>{if(!corrupted&&body&&data[4]===0&&data.length>5){data=data.slice();data[5]^=255;corrupted=true}if(data[4]===0&&data[9]===7)body=true;return data});const seen=[];const pending=f.reader.fetch(f.d,['b'],undefined,p=>seen.push(p));pending.catch(()=>{});await until(f.hasAck);f.ack();await assert.rejects(pending,/piece hash mismatch/);assert(corrupted);assert.deepEqual(seen,[]);assert.equal(f.reader.has(f.d.infoHash),false)}finally{f.close()}
});
test('final SHA-256 still gates storage and return even after all piece progress',async()=>{
 const f=await fixture();try{const seen=[],wrong={...f.d,sha256:'0'.repeat(64)};const pending=f.reader.fetch(wrong,['b'],undefined,p=>seen.push(p));pending.catch(()=>{});await until(f.hasAck);f.ack();await assert.rejects(pending,/object hash mismatch/);assert.equal(seen.at(-1).verifiedBytes,50000);assert.equal(f.reader.has(f.d.infoHash),false)}finally{f.close()}
});
test('late piece digest after cancellation cannot report progress or cache bytes',async()=>{
 const f=await fixture(),nativeCrypto=globalThis.crypto;let release,started=false;const gate=new Promise(r=>{release=r});Object.defineProperty(globalThis,'crypto',{configurable:true,value:{randomUUID:()=>nativeCrypto.randomUUID(),getRandomValues:a=>nativeCrypto.getRandomValues(a),subtle:{digest:async(algorithm,bytes)=>{if(algorithm==='SHA-1'&&bytes.byteLength===16384){started=true;await gate}return nativeCrypto.subtle.digest(algorithm,bytes)}}}});try{const ac=new AbortController(),seen=[];const pending=f.reader.fetch(f.d,['b'],ac.signal,p=>seen.push(p));pending.catch(()=>{});await until(f.hasAck);f.ack();await until(()=>started);ac.abort();await assert.rejects(pending,e=>e.name==='AbortError');release();await pause(50);assert.deepEqual(seen,[]);assert.equal(f.reader.has(f.d.infoHash),false)}finally{release();Object.defineProperty(globalThis,'crypto',{configurable:true,value:nativeCrypto});f.close()}
});
test('late digest from a cancelled generation cannot report into a replacement transfer',async()=>{
 const f=await fixture(),nativeCrypto=globalThis.crypto;let release,started=false,hold=true;const gate=new Promise(r=>{release=r});Object.defineProperty(globalThis,'crypto',{configurable:true,value:{randomUUID:()=>nativeCrypto.randomUUID(),getRandomValues:a=>nativeCrypto.getRandomValues(a),subtle:{digest:async(algorithm,bytes)=>{if(hold&&algorithm==='SHA-1'&&bytes.byteLength===16384){started=true;await gate}return nativeCrypto.subtle.digest(algorithm,bytes)}}}});try{const ac=new AbortController(),old=[],fresh=[];const first=f.reader.fetch(f.d,['b'],ac.signal,p=>old.push(p));first.catch(()=>{});await until(f.hasAck);f.ack();await until(()=>started);ac.abort();await assert.rejects(first,e=>e.name==='AbortError');hold=false;const replacement=f.reader.fetch(f.d,['b'],undefined,p=>fresh.push(p));await pause(50);assert.deepEqual(fresh,[],'held digest retains its permit');release();assert.deepEqual(await replacement,f.bytes);await pause(40);assert.deepEqual(old,[]);assert.equal(fresh.at(-1).verifiedBytes,50000);assert.equal(fresh.length,4)}finally{release();Object.defineProperty(globalThis,'crypto',{configurable:true,value:nativeCrypto});f.close()}
});
test('late digest after engine close cannot report or store',async()=>{
 const f=await fixture(),nativeCrypto=globalThis.crypto;let release,started=false;const gate=new Promise(r=>{release=r});Object.defineProperty(globalThis,'crypto',{configurable:true,value:{randomUUID:()=>nativeCrypto.randomUUID(),getRandomValues:a=>nativeCrypto.getRandomValues(a),subtle:{digest:async(algorithm,bytes)=>{if(algorithm==='SHA-1'&&bytes.byteLength===16384){started=true;await gate}return nativeCrypto.subtle.digest(algorithm,bytes)}}}});try{const seen=[];const pending=f.reader.fetch(f.d,['b'],undefined,p=>seen.push(p));pending.catch(()=>{});await until(f.hasAck);f.ack();await until(()=>started);f.reader.close();await assert.rejects(pending);release();await pause(40);assert.deepEqual(seen,[]);assert.equal(f.reader.has(f.d.infoHash),false)}finally{release();Object.defineProperty(globalThis,'crypto',{configurable:true,value:nativeCrypto});f.close()}
});
test('repeated cancelled transfers cannot exceed the engine digest limit',async()=>{
 const f=await fixture(4),nativeCrypto=globalThis.crypto;let release,calls=0;const gate=new Promise(r=>{release=r});Object.defineProperty(globalThis,'crypto',{configurable:true,value:{randomUUID:()=>nativeCrypto.randomUUID(),getRandomValues:a=>nativeCrypto.getRandomValues(a),subtle:{digest:async(algorithm,bytes)=>{if(algorithm==='SHA-1'&&(bytes.byteLength===16384||bytes.byteLength===848)){calls++;await gate}return nativeCrypto.subtle.digest(algorithm,bytes)}}}});try{for(let i=0;i<3;i++){const ac=new AbortController(),seen=[];const pending=f.reader.fetch(f.d,['b'],ac.signal,p=>seen.push(p));pending.catch(()=>{});if(i===0){await until(f.hasAck);f.ack();await until(()=>calls===4)}else await pause(70);ac.abort();await assert.rejects(pending,e=>e.name==='AbortError');assert.deepEqual(seen,[]);assert.equal(calls,4)}release();await pause(40);assert.equal(calls,4);assert.deepEqual(await f.reader.fetch(f.d,['b'],undefined,()=>{}),f.bytes)}finally{release();Object.defineProperty(globalThis,'crypto',{configurable:true,value:nativeCrypto});f.close()}
});
test('simultaneous peers compete atomically for the same digest permit',async()=>{
 const f=await fixture(1);await f.addSecond();const nativeCrypto=globalThis.crypto;let releaseFirst,releaseRest,calls=0,active=0,max=0;const firstGate=new Promise(r=>{releaseFirst=r}),restGate=new Promise(r=>{releaseRest=r});Object.defineProperty(globalThis,'crypto',{configurable:true,value:{randomUUID:()=>nativeCrypto.randomUUID(),getRandomValues:a=>nativeCrypto.getRandomValues(a),subtle:{digest:async(algorithm,bytes)=>{if(algorithm==='SHA-1'&&bytes.byteLength===16384){calls++;active++;max=Math.max(max,active);try{await(calls===1?firstGate:restGate)}finally{active--}}return nativeCrypto.subtle.digest(algorithm,bytes)}}}});try{const ac=new AbortController(),first=f.reader.fetch(f.d,['b'],ac.signal,()=>{});first.catch(()=>{});await until(f.hasAck);f.ack();await until(()=>calls===1);ac.abort();await assert.rejects(first,e=>e.name==='AbortError');const b=f.reader.fetch(f.d,['b'],undefined,()=>{}),c=f.reader.fetch(f.d,['c'],undefined,()=>{});b.catch(()=>{});c.catch(()=>{});await pause(90);assert.equal(calls,1);releaseFirst();await until(()=>calls===2);await pause(50);assert.equal(calls,2);assert.equal(max,1);releaseRest();assert.deepEqual(await b,f.bytes);assert.deepEqual(await c,f.bytes);assert.equal(max,1)}finally{releaseFirst();releaseRest();Object.defineProperty(globalThis,'crypto',{configurable:true,value:nativeCrypto});f.close()}
});


test('an earlier corrupted supplier is not masked by a later unavailable supplier',async()=>{
 const f=await fixture();try{await f.addSecond();f.dropSecond();let corrupted=false,body=false;f.mutate(data=>{if(!corrupted&&body&&data[4]===0&&data.length>5){data=data.slice();data[5]^=255;corrupted=true}if(data[4]===0&&data[9]===7)body=true;return data});const pending=f.reader.fetch(f.d,['b','c'],undefined,()=>{});pending.catch(()=>{});await until(f.hasAck);f.ack();await assert.rejects(pending,/piece hash mismatch/);assert(corrupted);assert.equal(f.reader.has(f.d.infoHash),false)}finally{f.close()}
});


test('malformed META close remains fatal for active and queued fetches even with later unavailable supplier',async()=>{
 const f=await fixture();try{await f.addSecond();f.dropSecond();f.onClose(()=>f.reader.closePeer('b'));let malformed=0;f.mutateControl(raw=>{const m=JSON.parse(raw);if(m.op==='META'&&m.info!==null&&!malformed++){m.hash='malformed';return JSON.stringify(m)}return raw});const one=f.reader.fetch(f.d,['b','c']),two=f.reader.fetch(f.d,['b','c']);one.catch(()=>{});two.catch(()=>{});const failures=await Promise.allSettled([one,two]);for(const result of failures){assert.equal(result.status,'rejected');assert.match(result.reason.message,/invalid metadata response/);assert.notEqual(result.reason.name,'PeerFetchUnavailable')}assert.equal(malformed,1);assert.equal(f.reader.has(f.d.infoHash),false)}finally{f.close()}
});

test('malformed slot frame remains fatal for active and queued fetches despite later unavailable supplier',async()=>{
 const f=await fixture();try{await f.addSecond();f.dropSecond();f.onClose(()=>f.reader.closePeer('b'));const one=f.reader.fetch(f.d,['b','c']),two=f.reader.fetch(f.d,['b','c']);one.catch(()=>{});two.catch(()=>{});await until(f.hasAck);const slot=f.pcs[1].channels.find(c=>c.label==='slot-0');slot.onmessage({data:new ArrayBuffer(2)});const failures=await Promise.allSettled([one,two]);for(const result of failures){assert.equal(result.status,'rejected');assert.match(result.reason.message,/bad frame/);assert.notEqual(result.reason.name,'PeerFetchUnavailable')}assert.equal(f.reader.has(f.d.infoHash),false)}finally{f.close()}
});

test('actual slot close is an availability failure for active and queued fetches',async()=>{
 const f=await fixture();try{const one=f.reader.fetch(f.d,['b']),two=f.reader.fetch(f.d,['b']);one.catch(()=>{});two.catch(()=>{});await until(f.hasAck);const slot=f.pcs[1].channels.find(c=>c.label==='slot-0');slot.onclose();const failures=await Promise.allSettled([one,two]);for(const result of failures){assert.equal(result.status,'rejected');assert.equal(result.reason.name,'PeerFetchUnavailable')}assert.equal(f.reader.has(f.d.infoHash),false)}finally{f.close()}
});


test('automatic timeout brand cannot classify a prior user abort',()=>{const ac=new AbortController();ac.abort();assert.equal(mod.exports.markAutomaticClipTimeout(ac.signal),false);assert.equal(mod.exports.isAutomaticClipTimeout(ac.signal),false);const next=new AbortController();assert.equal(mod.exports.markAutomaticClipTimeout(next.signal),true);next.abort();assert.equal(mod.exports.isAutomaticClipTimeout(next.signal),true)});

for(const kind of ['mismatch','reject']) test(`late ${kind} after automatic timeout poisons only its original lease without stale progress`,async()=>{
 const f=await fixture(),nativeCrypto=globalThis.crypto;let release,started=false,invalidations=0,current='old',oldProgress=[];const gate=new Promise(r=>{release=r});Object.defineProperty(globalThis,'crypto',{configurable:true,value:{randomUUID:()=>nativeCrypto.randomUUID(),getRandomValues:a=>nativeCrypto.getRandomValues(a),subtle:{digest:async(algorithm,bytes)=>{if(algorithm==='SHA-1'&&bytes.byteLength===16384){started=true;await gate;if(kind==='reject')throw Error('digest failed');return new Uint8Array(20).buffer}return nativeCrypto.subtle.digest(algorithm,bytes)}}}});
 try{const ac=new AbortController(),lease={alive:()=>current==='old',get:()=>undefined,put:()=>true,invalidate:()=>{if(current==='old')invalidations++}};const pending=f.reader.fetch(f.d,['b'],ac.signal,p=>oldProgress.push(p),lease);pending.catch(()=>{});await until(f.hasAck);f.ack();await until(()=>started);assert(mod.exports.markAutomaticClipTimeout(ac.signal));ac.abort();await assert.rejects(pending,e=>e.name==='AbortError'&&mod.exports.isClipResumableError(e));let drained=false;const draining=f.reader.whenDigestsSettled().then(()=>{drained=true});await pause(20);assert.equal(drained,false);release();await draining;assert.equal(invalidations,1);assert.deepEqual(oldProgress,[]);assert.equal(f.reader.has(f.d.infoHash),false)}finally{release();Object.defineProperty(globalThis,'crypto',{configurable:true,value:nativeCrypto});f.close()}
});

test('late mismatching digest cannot poison a replacement identity',async()=>{
 const f=await fixture(),nativeCrypto=globalThis.crypto;let release,started=false,current='old',guardCalls=0;const gate=new Promise(r=>{release=r});Object.defineProperty(globalThis,'crypto',{configurable:true,value:{randomUUID:()=>nativeCrypto.randomUUID(),getRandomValues:a=>nativeCrypto.getRandomValues(a),subtle:{digest:async(algorithm,bytes)=>{if(algorithm==='SHA-1'&&bytes.byteLength===16384){started=true;await gate;return new Uint8Array(20).buffer}return nativeCrypto.subtle.digest(algorithm,bytes)}}}});try{const ac=new AbortController(),lease={alive:()=>current==='old',get:()=>undefined,put:()=>true,invalidate:()=>{guardCalls++;if(current==='old')current='invalid'}};const pending=f.reader.fetch(f.d,['b'],ac.signal,()=>{},lease);pending.catch(()=>{});await until(f.hasAck);f.ack();await until(()=>started);mod.exports.markAutomaticClipTimeout(ac.signal);ac.abort();await assert.rejects(pending);current='new';release();await f.reader.whenDigestsSettled();assert.equal(current,'new');assert.equal(guardCalls,1)}finally{release();Object.defineProperty(globalThis,'crypto',{configurable:true,value:nativeCrypto});f.close()}
});
test('read-only per-peer counters match actual object traffic and inspection does not purge expired cache',async()=>{
 const f=await fixture();try{const before=f.reader.peekPeers();assert.equal(before.length,1);assert.equal(before[0].id,'b');const task=f.reader.fetch(f.d,['b']);await until(f.hasAck);f.ack();assert.deepEqual(await task,f.bytes);const peers=f.reader.peekPeers(),aggregate=f.reader.peekStats(),served=f.writer.peekPeers();assert(peers[0].bytesReceived>0);assert.equal(peers[0].bytesReceived,aggregate.bytesReceived);assert(served[0].bytesSent>0);assert.equal(served[0].bytesSent,f.writer.peekStats().bytesSent);assert(f.reader.inspectCache(f.d.infoHash));const old=Date.now;try{Date.now=()=>old()+300000;assert.equal(f.reader.inspectCache(f.d.infoHash),false);assert.equal(f.reader.peekStats().cacheBytes,aggregate.cacheBytes,'inspection must not purge')}finally{Date.now=old}}finally{f.close()}
});

test('one Get repairs a damaged saved piece while keeping other verified pieces', async () => {
 const f = await fixture();
 const room = 'progress-test', key = 'key', id = crypto.randomUUID(), identity = 'exact signed identity';
 const store = await mod.exports.openSocialFeedDisk(room, key);
 const size = 16384, expiry = Date.now() + 30000;
 try {
  await store.savePiece(id, identity, f.d, 0, new Uint8Array(size).fill(99), expiry);
  await store.savePiece(id, identity, f.d, 1, f.bytes.slice(size, 2 * size), expiry);
  const rows = await store.pieces(id, identity);
  const writes = [], progress = [];
  const lease = {
   alive: () => true,
   get: index => rows.find(row => row.index === index)?.bytes,
   put(index, bytes) {
    writes.push({index, saved: store.savePiece(id, identity, f.d, index, bytes, expiry)});
    return true;
   }
  };
  const pending = f.reader.fetch(f.d, ['b'], undefined, p => progress.push(p), lease);
  const result = await Promise.race([pending.then(() => 'complete'), until(f.hasAck).then(() => 'open')]);
  assert.equal(result, 'open');
  f.ack();
  assert.deepEqual(await pending, f.bytes);
  assert.deepEqual(progress[0], {verifiedBytes: size, totalBytes: f.bytes.length, remoteVerifiedBytes: 0});
  assert.equal(progress.at(-1).remoteVerifiedBytes, f.bytes.length - size);
  assert.deepEqual(writes.map(w => w.index), [0, 2, 3]);
  await Promise.all(writes.map(w => w.saved));
  const repaired = await store.pieces(id, identity);
  assert.deepEqual(repaired.find(row => row.index === 0)?.bytes, f.bytes.slice(0, size));
 } finally {
  store.close();
  await mod.exports.deleteSocialFeedDisk(room, key);
  f.close();
 }
});

for (const lateResult of ['mismatch', 'error']) {
 test(`cancelled saved piece check drains without clearing new progress after a late ${lateResult}`, async () => {
  const f = await fixture(1);
  await f.addSecond();
  const native = globalThis.crypto;
  let release, held = false, calls = 0;
  const gate = new Promise(resolve => { release = resolve; });
  Object.defineProperty(globalThis, 'crypto', {configurable: true, value: {
   randomUUID: () => native.randomUUID(),
   getRandomValues: a => native.getRandomValues(a),
   subtle: {async digest(algorithm, bytes) {
    if (algorithm === 'SHA-1' && bytes.byteLength === 16384) {
     calls++;
     if (!held) {
      held = true;
      await gate;
      if (lateResult === 'error') throw Error('saved piece digest failed');
      return new Uint8Array(20).buffer;
     }
    }
    return native.subtle.digest(algorithm, bytes);
   }}
  }});
  let invalidations = 0;
  const lease = {alive: () => true, get: index => index === 0 ? f.bytes.slice(0, 16384) : undefined,
   put: () => true, invalidate: () => { invalidations++; }};
  try {
   const controller = new AbortController(), oldProgress = [];
   const old = f.reader.fetch(f.d, ['b'], controller.signal, p => oldProgress.push(p), lease);
   const oldStopped = assert.rejects(old, e => e.name === 'AbortError');
   await until(() => held);
   controller.abort();
   let drained = false;
   const draining = f.reader.whenDigestsSettled().then(() => { drained = true; });
   const fresh = f.reader.fetch(f.d, ['c'], undefined, undefined, lease);
   await pause(50);
   assert.equal(calls, 1, 'the second peer shares the permit held by the cancelled check');
   assert.equal(drained, false);
   release();
   await oldStopped;
   await until(f.hasAck);
   f.ack();
   assert.deepEqual(await fresh, f.bytes);
   await draining;
   assert.equal(invalidations, 0);
   assert.deepEqual(oldProgress, []);
  } finally {
   release();
   Object.defineProperty(globalThis, 'crypto', {configurable: true, value: native});
   f.close();
  }
 });
}

test('opaque signed-audio fragment metadata works through real peer engine transfer',async()=>{
 const f=await fixture();try{const bytes=new Uint8Array(65536).map((_,i)=>(i*17+(i>>9))%251),d=await f.writer.put({kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'application/octet-stream',codecConfigId:'audio-fragments/1',bytes});const task=f.reader.fetch(d,['b']);await until(f.hasAck);f.ack();assert.deepEqual(await task,bytes);assert(f.reader.has(d.infoHash));assert(Number(f.reader.peekStats().bytesReceived)>=bytes.length)}finally{f.close()}
});

test('the live upload observer reports one full object after close, a cached repeat adds nothing',async()=>{
 const f=await fixture(1,true);try{
  const uploads=[];
  const remove=f.writer.observeLiveUploads((peer,hash,ms)=>uploads.push({peer,hash,ms}));
  const pending=f.reader.fetch(f.d,['b']);
  await until(f.hasAck);assert.deepEqual(uploads,[]);f.ack();
  assert.deepEqual(await pending,f.bytes);
  await until(()=>uploads.length===1);
  assert.deepEqual(uploads.map(({peer,hash})=>[peer,hash]),[['a',f.d.infoHash]]);
  assert(Number.isSafeInteger(uploads[0].ms)&&uploads[0].ms>0);
  assert.deepEqual(await f.reader.fetch(f.d,['b']),f.bytes);
  assert.equal(uploads.length,1);
  remove();f.reader.drop(f.d.infoHash);
  assert.deepEqual(await f.reader.fetch(f.d,['b']),f.bytes);
  assert.equal(uploads.length,1);
 }finally{f.close()}
});

for(const mode of ['cancel','partial resume'])test('the live upload observer excludes '+mode,async()=>{
 const f=await fixture(1,true);try{
  const uploads=[],progress=[];
  f.writer.observeLiveUploads((...args)=>uploads.push(args));
  const controller=new AbortController();
  const lease=mode==='partial resume'?{alive:()=>true,get:i=>i===0?f.bytes.slice(0,16384):undefined,put:()=>true}:undefined;
  const pending=f.reader.fetch(f.d,['b'],controller.signal,p=>{
   progress.push(p.remoteVerifiedBytes);
   if(mode==='cancel'&&p.remoteVerifiedBytes===16384)controller.abort();
  },lease);
  pending.catch(()=>{});
  await until(f.hasAck);f.ack();
  if(mode==='cancel'){
   await assert.rejects(pending,e=>e.name==='AbortError');
   assert.deepEqual(progress,[16384]);
  }else{
   assert.deepEqual(await pending,f.bytes);
   assert.equal(progress.at(-1),f.bytes.length-16384);
  }
  await until(()=>f.writer.stats().objectsServed>=1);
  assert.deepEqual(uploads,[]);
 }finally{f.close()}
});


test('an interrupted live fetch without a lease downloads the verified first piece again',async()=>{
 const f=await fixture(1,true,true);
 try{
  const first=new AbortController();
  const interrupted=[];
  const start=f.reader.fetch(f.d,['b'],first.signal,progress=>{
   interrupted.push(progress);
   first.abort();
  });
  start.catch(()=>{});
  await until(f.hasAck);f.ack();
  await assert.rejects(start,{name:'AbortError'});
  assert.equal(interrupted.length,1);
  assert.equal(interrupted[0].remoteVerifiedBytes,16384);
  assert.equal(f.reader.has(f.d.infoHash),false,'incomplete fragments are not cache objects');
  const reopened=[];
  const bytes=await f.reader.fetch(f.d,['b'],undefined,progress=>reopened.push(progress));
  assert.deepEqual(bytes,f.bytes);
  assert.deepEqual(reopened.map(item=>item.remoteVerifiedBytes),[16384,32768,49152,50000]);
 }finally{f.close()}
});


test('a scoped live lease reuses an authenticated piece and keeps its bytes out of remote progress',async()=>{
 const f=await fixture(1,true,true);
 try{
  const pool=mod.exports.createLiveFragmentResume(100000);
  const scope={epoch:'epoch',peer:'b',descriptor:f.d,expiresAtMs:Date.now()+15000,permitted:()=>true};
  const first=pool.open(scope),stop=new AbortController();
  const broken=f.reader.fetch(f.d,['b'],stop.signal,p=>{
   assert.equal(p.remoteVerifiedBytes,16384);
   stop.abort();
  },first.lease);
  broken.catch(()=>{});
  await until(f.hasAck);f.ack();
  await assert.rejects(broken,{name:'AbortError'});
  first.finish(false);
  assert.equal(f.reader.has(f.d.infoHash),false);
  const current=pool.open(scope),progress=[];
  first.lease.invalidate();
  assert.equal(current.lease.alive(),true,'late invalidation cannot affect the reopened attempt');
  assert.deepEqual(await f.reader.fetch(f.d,['b'],undefined,p=>progress.push(p),current.lease),f.bytes);
  assert.deepEqual(progress.map(p=>p.remoteVerifiedBytes),[0,16384,32768,33616]);
  assert.equal(progress.at(-1).verifiedBytes,50000);
  assert.equal(f.reader.has(f.d.infoHash),true,'full SHA-256 still gates caching');
  current.finish(true);
  assert.equal(pool.open(scope).lease.get(0),undefined);
 }finally{f.close()}
});

test('live leases isolate competitors, descriptor identity, epoch, permissions and expiry',async()=>{
 const f=await fixture(1,true,true);
 try{
  let now=1000,epoch='first';
  const pool=mod.exports.createLiveFragmentResume(200000,()=>now,()=>now);
  const scope=(peer,descriptor=f.d)=>{const recording=epoch;return {epoch,peer,descriptor,expiresAtMs:2000,permitted:()=>recording===epoch}};
  const piece=f.bytes.slice(0,16384);
  const b=pool.open(scope('b')), c=pool.open(scope('c'));
  assert.equal(b.lease.put(0,piece),true);
  assert.equal(c.lease.get(0),undefined);
  assert.equal(c.lease.put(0,piece),true);
  b.lease.invalidate();b.finish(false);
  assert.deepEqual(c.lease.get(0),piece);
  c.finish(false);

  const changed=pool.open(scope('c',{...f.d,sha256:'f'.repeat(64)}));
  assert.equal(changed.lease.get(0),undefined);
  changed.finish(true);
  pool.withdraw('c',0,f.d.infoHash);
  const authorisedAgain=pool.open(scope('c'));
  assert.equal(authorisedAgain.lease.get(0),undefined);
  authorisedAgain.lease.put(0,piece);authorisedAgain.finish(false);

  epoch='second';
  const next=pool.open(scope('c'));
  assert.equal(next.lease.get(0),undefined);
  next.lease.put(0,piece);
  now=2000;
  assert.equal(next.lease.get(0),undefined,'expired bytes are never reused');
  assert.equal(next.lease.put(1,piece),true,'temporary storage expiry does not interrupt an otherwise authorised transfer');
  next.finish(false);
  assert.equal(pool.open(scope('c')),undefined);
 }finally{f.close()}
});

test('a live resume with every piece verified still fails on an incorrect complete SHA-256',async()=>{
 const f=await fixture(1,true,true);
 try{
  const pool=mod.exports.createLiveFragmentResume(100000);
  const descriptor={...f.d,sha256:'0'.repeat(64)};
  const scope={epoch:'epoch',peer:'b',descriptor,expiresAtMs:Date.now()+15000,permitted:()=>true};
  const staged=pool.open(scope);
  assert.equal(staged.lease.put(0,f.bytes.slice(0,16384)),true);
  const progress=[];
  const fetched=f.reader.fetch(descriptor,['b'],undefined,p=>progress.push(p),staged.lease);
  fetched.catch(()=>{});
  await until(f.hasAck);f.ack();
  await assert.rejects(fetched,/clip resume invalidated/);
  assert.equal(f.reader.stats().integrityRejected,1);
  assert.equal(progress.at(-1).verifiedBytes,50000);
  assert.equal(progress.at(-1).remoteVerifiedBytes,33616);
  assert.equal(staged.lease.alive(),false);
  assert.equal(f.reader.has(f.d.infoHash),false);
 }finally{f.close()}
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import Module from 'node:module';
import {webcrypto} from 'node:crypto';
import {pageContentHash,pageRoomId,signPageManifest,verifyPageManifest} from '../page-manifest.mjs';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const out=await build({stdin:{contents:"export * from './src/peer-engine';export {markClipReconnect,isClipResumableError,markAudioSafetyHold} from './src/audio-safety-cancellation';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/peer-cancel-bundle.cjs');mod.filename=process.cwd()+'/peer-cancel-bundle.cjs';mod.paths=Module._nodeModulePaths(process.cwd());mod._compile(out.outputFiles[0].text,mod.filename);
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let i=0;i<200;i++){if(fn())return;await pause(5)}throw Error('fixture timeout')}
async function fixture(onDelivery, rejectFirstOpen=false,isLiveReceiveHash,isUrgentLiveReceiveHash,captureReceive){
 const pcs=[],received=[],heldBlocks=new Map();let heldAck,heldRejection,onRequest,onFin,onMeta,denyOpen=false;
 class Channel{constructor(label){this.label=label;this.readyState='open';this.bufferedAmount=0;this.ordered=true;this.maxRetransmits=null;this.maxPacketLifeTime=null;this.sent=[]}
  send(data){this.sent.push(data);
   if(onMeta&&!this.requester&&typeof data==='string'&&this.label==='control'){
    const response=JSON.parse(data);if(response.op==='META'&&onMeta(response,()=>queueMicrotask(()=>this.peer.onmessage?.({data})))===false)return;
   }
   if(rejectFirstOpen&&typeof data==='string'&&this.label==='control'){
    const {op}=JSON.parse(data);
    if(this.requester&&op==='OPEN'&&!heldRejection)denyOpen=true;
    if(!this.requester&&op==='OPEN_FAIL'){
     heldRejection=()=>{denyOpen=false;this.peer.onmessage?.({data});};
     return;
    }
   }
   const held=heldBlocks.get(this.supplier);
   if(held&&!this.requester&&this.label==='slot-0'&&data instanceof Uint8Array&&(held.length||data[4]===0&&data[9]===7)){
    held.push(()=>queueMicrotask(()=>this.peer.onmessage?.({data:data.slice().buffer})));return;
   }
   if(this.label==='slot-0'&&this.requester&&data instanceof Uint8Array&&data[4]===1)onFin?.();if(this.label==='slot-0' && this.requester && data instanceof Uint8Array && data[4]===0 && data[9]===6)onRequest?.();if(typeof data==='string'&&this.label==='control'&&JSON.parse(data).op==='OPEN_ACK'&&!heldAck){heldAck=()=>this.peer.onmessage?.({data});return}queueMicrotask(()=>this.peer.onmessage?.({data:typeof data==='string'?data:data.slice().buffer}))}
  close(){this.readyState='closed'} }
 class PC{constructor(){this.channels=[];this.signalingState='stable';this.sctp={maxMessageSize:16384};this.closed=false;pcs.push(this)}createDataChannel(label){const c=new Channel(label);this.channels.push(c);return c}async createOffer(){return {type:'offer',sdp:'x'}}async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}close(){this.closed=true}}
 globalThis.RTCPeerConnection=PC;
 const opts=id=>({selfId:id,roomId:'room',iceServers:[],...(id==='a'&&onDelivery?{onDelivery}:{}),...(id==='a'&&isLiveReceiveHash?{isLiveReceiveHash}:{}),...(id==='a'&&isUrgentLiveReceiveHash?{isUrgentLiveReceiveHash}:{}),...(id==='a'&&captureReceive?{captureReceive}:{}),...(id==='b'&&rejectFirstOpen?{canServeHash:()=>!denyOpen}:{}),pieceWindow:isLiveReceiveHash?1:4,sendSignal(){},onState(){},chatAllowed:()=>true,onChatMessage:(_id,m)=>received.push(m)});
 const reader=mod.exports.createPeerEngine(opts('a')),providers=[];
 async function connectSupplier(id){
  const supplier=mod.exports.createPeerEngine(opts(id)),start=pcs.length;
  providers.push(supplier);
  await supplier.connect('a',false);await reader.connect(id,true);
  const [remotePC,localPC]=pcs.slice(start);
  for(const c of localPC.channels){c.requester=true;const remote=new Channel(c.label);remote.supplier=id;c.peer=remote;remote.peer=c;remotePC.channels.push(remote);remotePC.ondatachannel({channel:remote})}
  return {supplier,localPC};
 }
 const {supplier:writer}=await connectSupplier('b');
 const bytes=new Uint8Array(50000).map((_,i)=>i%251);
 const d=await writer.put({kind:'media',track:'muxed',sequence:1,mediaStartMs:0,durationMs:1,mime:'video/mp4',codecConfigId:'x',bytes});
 return {reader,writer,pcs,d,bytes,received,connectSupplier,ack:()=>heldAck?.(),hasAck:()=>!!heldAck,hasRejection:()=>!!heldRejection,rejectOpen:()=>heldRejection?.(),onRequest:fn=>{onRequest=fn},onFin:fn=>{onFin=fn},onMeta:fn=>{onMeta=fn},holdBlock:(peer='b')=>{if(!heldBlocks.has(peer))heldBlocks.set(peer,[]);},
  hasBlock:(peer='b')=>(heldBlocks.get(peer)?.length??0)>0,
  releaseBlock:(peer='b')=>{const held=heldBlocks.get(peer);heldBlocks.delete(peer);for(const deliver of held??[])deliver();},
  close(){reader.close();for(const provider of providers)provider.close()}};
}

test('a single-piece signed index may use an idle relay while its own link and other objects wait behind live',async()=>{
 const live=new Set();
 const f=await fixture(undefined,false,hash=>live.has(hash));
 try {
  const {supplier:relay,localPC}=await f.connectSupplier('c');
  const identity=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
  const source=Buffer.from(await crypto.subtle.exportKey('raw',identity.publicKey)).toString('base64url');
  const roomId=await pageRoomId(source),story=await pageContentHash(Uint8Array.of(7)),asset=await pageContentHash(Uint8Array.of(8));
  const manifest=await signPageManifest({roomId,revision:1,previousHash:null,
    entries:[{id:'photo',kind:'photo',hash:story,kept:false,sessionId:null,assets:[asset]}]},identity.privateKey);
  const pageBytes=new TextEncoder().encode(JSON.stringify(manifest));
  assert(pageBytes.length<1024,'Only the signed manifest is fetched in this diagnostic');
  const kept=(bytes)=>({...f.d,sequence:0,kind:'init',mime:'application/octet-stream',codecConfigId:'kept/1',bytes});
  const index=await relay.put(kept(pageBytes));
  const updated=await signPageManifest({roomId,revision:2,previousHash:manifest.hash,entries:manifest.entries},identity.privateKey);
  const updateBytes=new TextEncoder().encode(JSON.stringify(updated));
  const onLiveLink=await f.writer.put(kept(updateBytes));
  const oversizedBytes=new Uint8Array(4097).fill(248),ordinaryBytes=Uint8Array.of(10,9,8);
  const oversized=await relay.put(kept(oversizedBytes)),ordinary=await relay.put(kept(ordinaryBytes));
  const first=await f.writer.put({...f.d,sequence:2,bytes:new Uint8Array(9000).fill(252)});
  const second=await f.writer.put({...f.d,sequence:3,bytes:new Uint8Array(9000).fill(253)});
  live.add(first.infoHash);live.add(second.infoHash);

  f.holdBlock();
  const picture=f.reader.fetch(first,['b']);picture.catch(()=>{});
  await until(f.hasAck);f.ack();await until(f.hasBlock);
  const morePicture=f.reader.fetch(second,['b']);morePicture.catch(()=>{});
  const expected=(d,id)=>f.reader.fetch(d,[id],undefined,undefined,undefined,undefined,{expectedManifest:true});
  const page=expected(index,'c');page.catch(()=>{});
  const same=expected(onLiveLink,'b'),large=expected(oversized,'c'),photo=f.reader.fetch(ordinary,['c']);
  for(const pending of [same,large,photo])pending.catch(()=>{});
  assert(f.reader.sendChat('c','independent retained-page control stays available'));
  await until(()=>f.received.includes('independent retained-page control stays available'));
  const requests=(peer,d)=>peer.channels.find(c=>c.label==='control').sent.map(JSON.parse).filter(m=>m.hash===d.infoHash);
  const received=await page;
  assert.deepEqual(received,pageBytes);
  assert(await verifyPageManifest(JSON.parse(new TextDecoder().decode(received)),source));
  assert(requests(localPC,index).some(m=>m.op==='OPEN'));
  assert.deepEqual(requests(f.pcs[1],onLiveLink),[],'the same link stays behind its live request');
  assert.deepEqual(requests(localPC,oversized),[],'an index over the explicit 4 KiB cap keeps the general hold');
  assert.deepEqual(requests(localPC,ordinary),[],'an ordinary photo keeps the general hold');

  f.onFin(f.holdBlock);
  f.releaseBlock();await picture;await until(f.hasBlock);
  assert.deepEqual(requests(f.pcs[1],onLiveLink),[],'the queued second live job also goes first');
  f.onFin(undefined);f.releaseBlock();await morePicture;
  assert.deepEqual(await same,updateBytes);
  assert.deepEqual(await large,oversizedBytes);
  assert.deepEqual(await photo,ordinaryBytes);
 }finally{f.close()}
});

test('a signed picture job arriving during manifest META opens first and the same grant reuses validated META',async()=>{
 let live;
 const f=await fixture(undefined,false,hash=>hash===live);
 try {
  const keys=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
  const source=Buffer.from(await crypto.subtle.exportKey('raw',keys.publicKey)).toString('base64url');
  const roomId=await pageRoomId(source);
  const manifest=await signPageManifest({roomId,revision:1,previousHash:null,entries:[]},keys.privateKey);
  const bytes=new TextEncoder().encode(JSON.stringify(manifest));
  const index=await f.writer.put({...f.d,sequence:0,kind:'init',mime:'application/octet-stream',codecConfigId:'kept/1',bytes});
  const video=await f.writer.put({...f.d,sequence:2,bytes:new Uint8Array(9000).fill(253)});
  live=video.infoHash;
  let picture;
  f.onMeta(reply=>{
   if(reply.hash!==index.infoHash||picture)return;
   // Queue actual signed video ahead before the original META response is delivered.
   picture=f.reader.fetch(video,['b']);picture.catch(()=>{});
  });
  const request=f.reader.fetch(index,['b'],undefined,undefined,undefined,undefined,{expectedManifest:true});request.catch(()=>{});
  await until(f.hasAck);
  const frames=()=>f.pcs[1].channels.find(c=>c.label==='control').sent.map(JSON.parse);
  const opens=()=>frames().filter(m=>m.op==='OPEN').map(m=>m.hash);
  assert.deepEqual(opens(),[video.infoHash],'new live work still opens first on the same path');
  f.ack();await picture;
  const stored=await request;
  assert(await verifyPageManifest(JSON.parse(new TextDecoder().decode(stored)),source));
  assert.deepEqual(opens(),[video.infoHash,index.infoHash]);
  assert.equal(frames().filter(m=>m.op==='META_REQ'&&m.hash===index.infoHash).length,1,'the adopted revision did not restart META');
 }finally{f.close()}
});
for(const withClipLease of [false,true])test(`live picture pauses the same-link ${withClipLease?'selected clip':'kept object'} and it resumes from saved pieces during the cast`,async()=>{
 let liveHash;
 const observations=[];
 const f=await fixture(event=>observations.push(event),false,hash=>hash===liveHash);
 try{
  const liveBytes=new Uint8Array(9000).fill(251);
  const liveDescriptor=await f.writer.put({...f.d,sequence:2,bytes:liveBytes});
  liveHash=liveDescriptor.infoHash;
  const saved=new Map(),progress=[];
  const lease=withClipLease?{alive:()=>true,get:i=>saved.get(i),put:(i,bytes)=>{saved.set(i,bytes);return true;}}:undefined;
  let picture,finishedBulk=false;
  const bulk=f.reader.fetch(f.d,['b'],undefined,result=>{
   progress.push(result.remoteVerifiedBytes);
   if(!picture){
    f.holdBlock();
    picture=f.reader.fetch(liveDescriptor,['b']);
    picture.catch(()=>{});
   }
  },lease).then(bytes=>{finishedBulk=true;return bytes;});
  bulk.catch(()=>{});
  await until(f.hasAck);f.ack();
  await until(f.hasBlock);
  const [control,slot]=['control','slot-0'].map(label=>f.pcs[1].channels.find(c=>c.label===label));
  const opens=()=>control.sent.filter(frame=>typeof frame==='string').map(JSON.parse).filter(m=>m.op==='OPEN');
  const requests=hash=>{
   const generations=new Set(opens().filter(m=>m.hash===hash).map(m=>m.g));
   return slot.sent.filter(frame=>frame instanceof Uint8Array&&frame[4]===0&&frame[9]===6).map(frame=>{
    const view=new DataView(frame.buffer,frame.byteOffset,frame.byteLength);
    return {generation:view.getUint32(0),index:view.getUint32(10)};
   }).filter(request=>generations.has(request.generation)).map(request=>request.index);
  };
  assert.deepEqual(opens().map(m=>m.hash),[f.d.infoHash,liveHash]);
  await pause(40);
  assert.equal(finishedBulk,false);
  assert.deepEqual(requests(f.d.infoHash),[0]);
  assert(f.reader.sendChat('b','room control still runs'));
  await until(()=>f.received.includes('room control still runs'));
  f.releaseBlock();
  assert.deepEqual(await picture,liveBytes);
  assert.deepEqual(await bulk,f.bytes);
  assert.deepEqual(opens().map(m=>m.hash),[f.d.infoHash,liveHash,f.d.infoHash]);
  assert.deepEqual(requests(f.d.infoHash),[0,1,2,3],'the stored verified first piece was reused');
  assert.equal(progress.at(-1),f.bytes.length);
  assert.equal(observations.filter(e=>e.expectedBytes===f.bytes.length).at(-1)?.kind,'cancelled','paused bulk cannot bias delivery rate');
  assert.equal(observations.filter(e=>e.expectedBytes===liveBytes.length).at(-1)?.kind,'complete');
  assert.equal(f.pcs[1].closed,false);
 }finally{f.close();}
});

test('live demand takes the slot from a bulk operation still waiting for its channels to open',async()=>{
 let liveHash;
 const f=await fixture(undefined,false,hash=>hash===liveHash);
 try{
  const liveBytes=new Uint8Array(9000).fill(252);
  const liveDescriptor=await f.writer.put({...f.d,sequence:2,bytes:liveBytes});
  liveHash=liveDescriptor.infoHash;
  const [control,slot]=['control','slot-0'].map(label=>f.pcs[1].channels.find(c=>c.label===label));
  control.readyState=slot.readyState='connecting';
  const bulk=f.reader.fetch(f.d,['b']);bulk.catch(()=>{});
  await pause(20);
  const picture=f.reader.fetch(liveDescriptor,['b']);picture.catch(()=>{});
  await pause(20);
  control.readyState=slot.readyState='open';
  await until(f.hasAck);
  const openHashes=()=>control.sent.filter(frame=>typeof frame==='string').map(JSON.parse).filter(m=>m.op==='OPEN').map(m=>m.hash);
  assert.deepEqual(openHashes(),[liveHash]);
  f.ack();
  assert.deepEqual(await picture,liveBytes);
  assert.deepEqual(await bulk,f.bytes);
  assert.deepEqual(openHashes(),[liveHash,f.d.infoHash]);
  assert.equal(f.pcs[1].closed,false);
 }finally{f.close();}
});

test('cancel before OPEN_ACK drains FIN, preserves chat, and permits a verified next generation',async()=>{
 const f=await fixture();try{const ac=new AbortController(),pending=f.reader.fetch(f.d,['b'],ac.signal);pending.catch(()=>{});await until(f.hasAck);ac.abort();await pause(30);const slot=f.pcs[1].channels.find(c=>c.label==='slot-0');assert.equal(slot.sent.length,0,'FIN must wait for OPEN_ACK');f.ack();await assert.rejects(pending,e=>e.name==='AbortError');assert.equal(f.reader.has(f.d.infoHash),false);assert.equal(f.pcs[1].closed,false);assert.equal(f.reader.sendChat('b','still here'),true);await until(()=>f.received.includes('still here'));const fetched=await f.reader.fetch(f.d,['b']);assert.deepEqual(fetched,f.bytes);assert.equal(f.reader.stats().objectsVerified,1)}finally{f.close()}
});
test('cancel cleanup deadline closes an unresponsive peer',async()=>{
 const f=await fixture(),native=setTimeout;globalThis.setTimeout=(fn,ms,...args)=>native(fn,ms===12000?30:ms,...args);try{const ac=new AbortController(),pending=f.reader.fetch(f.d,['b'],ac.signal);pending.catch(()=>{});await until(f.hasAck);ac.abort();await assert.rejects(pending,e=>e.name==='AbortError');assert.equal(f.pcs[1].closed,true);assert.equal(f.reader.has(f.d.infoHash),false)}finally{globalThis.setTimeout=native;f.close()}
});

for(const delayedFailure of [false,true]){
 test(`OPEN_FAIL ${delayedFailure?'during cleanup':'before cleanup runs'} retires a canceled generation without closing its peer`,async()=>{
  const f=await fixture(undefined,true),ac=new AbortController();
  try{
   const canceled=assert.rejects(f.reader.fetch(f.d,['b'],ac.signal),{name:'AbortError'});
   await until(f.hasRejection);
   ac.abort();
   if(delayedFailure)await pause(50);
   f.rejectOpen();
   await canceled;
   const slot=f.pcs[1].channels.find(channel=>channel.label==='slot-0');
   assert.equal(slot.sent.length,0,'a remote refusal owns no slot that needs FIN');
   assert.equal(f.pcs[1].closed,false);
   assert.equal(f.reader.has(f.d.infoHash),false);
   assert(f.reader.sendChat('b','after refusal'));
   await until(()=>f.received.includes('after refusal'));

   const next=f.reader.fetch(f.d,['b']);
   await until(f.hasAck);
   f.ack();
   assert.deepEqual(await next,f.bytes);
  }finally{f.close();}
 });
}

test('cancel with a piece request in flight drains it and leaves chat usable',async()=>{
 const f=await fixture();try{const ac=new AbortController();let requested=false;f.onRequest(()=>{requested=true;ac.abort()});const pending=f.reader.fetch(f.d,['b'],ac.signal);pending.catch(()=>{});await until(f.hasAck);f.ack();await assert.rejects(pending,e=>e.name==='AbortError');assert.equal(requested,true);assert.equal(f.reader.has(f.d.infoHash),false);assert.equal(f.pcs[1].closed,false);assert.equal(f.reader.sendChat('b','after piece'),true);await until(()=>f.received.includes('after piece'))}finally{f.close()}
});


test('all-seeded transfer cannot cache bytes when revoked during final digest',async()=>{
 const f=await fixture(),original=globalThis.crypto;let release,entered=false,alive=true;
 const lease={alive:()=>alive,get:index=>f.bytes.slice(index*16384,Math.min(f.bytes.length,(index+1)*16384)),put:()=>{throw Error('unexpected request')}};
 Object.defineProperty(globalThis,'crypto',{configurable:true,value:{randomUUID:original.randomUUID.bind(original),getRandomValues:original.getRandomValues.bind(original),subtle:{digest:async(algorithm,bytes)=>{if(algorithm==='SHA-256'){entered=true;await new Promise(resolve=>{release=resolve})}return original.subtle.digest(algorithm,bytes)}}}});
 try{const pending=f.reader.fetch(f.d,['b'],undefined,undefined,lease);pending.catch(()=>{});await until(f.hasAck);f.ack();await until(()=>entered);alive=false;release();await assert.rejects(pending,/invalidated/);assert.equal(f.reader.has(f.d.infoHash),false)}finally{Object.defineProperty(globalThis,'crypto',{configurable:true,value:original});f.close()}
});

test('all-seeded transfer cannot cache bytes when revoked during FIN',async()=>{
 const f=await fixture();let alive=true,sawFin=false;const lease={alive:()=>alive,get:index=>f.bytes.slice(index*16384,Math.min(f.bytes.length,(index+1)*16384)),put:()=>{throw Error('unexpected request')}};
 f.onFin(()=>{sawFin=true;alive=false});try{const pending=f.reader.fetch(f.d,['b'],undefined,undefined,lease);pending.catch(()=>{});await until(f.hasAck);f.ack();await assert.rejects(pending,/invalidated/);assert.equal(sawFin,true);assert.equal(f.reader.has(f.d.infoHash),false)}finally{f.close()}
});


test('marked reconnect and immediate engine shutdown preserve clean verified progress',async()=>{
 const f=await fixture();let alive=true,count=0;const pieces=new Map();const lease={alive:()=>alive,get:i=>pieces.get(i)?.slice(),put:(i,b)=>{pieces.set(i,b.slice());return true}};
 const ac=new AbortController();try{
  const pending=f.reader.fetch(f.d,['b'],ac.signal,()=>{if(++count===1){mod.exports.markClipReconnect(ac.signal);ac.abort();f.reader.close('reconnect')}},lease);pending.catch(()=>{});await until(f.hasAck);f.ack();
  await assert.rejects(pending,e=>e.name==='AbortError'&&mod.exports.isClipResumableError(e));assert.ok(pieces.size>0);
 }finally{alive=false;f.close()}
});

test('a reconnect marker cannot waive an ordinary engine close',async()=>{
 const f=await fixture(),ac=new AbortController(),pieces=new Map(),lease={alive:()=>true,get:i=>pieces.get(i),put:(i,b)=>{pieces.set(i,b.slice());return true}};
 try{const pending=f.reader.fetch(f.d,['b'],ac.signal,()=>{mod.exports.markClipReconnect(ac.signal);ac.abort();f.reader.close()},lease);pending.catch(()=>{});await until(f.hasAck);f.ack();await assert.rejects(pending,e=>!mod.exports.isClipResumableError(e))}finally{f.close()}
});

test('reconnect rechecks saved pieces and repairs a damaged piece before admitting the object',async()=>{
 const f=await fixture(),original=globalThis.crypto,ac=new AbortController();let entered=false,release;
 const lease={alive:()=>true,get:i=>{const b=f.bytes.slice(i*16384,Math.min(f.bytes.length,(i+1)*16384));if(i===0)b[0]^=1;return b},put:()=>true};
 Object.defineProperty(globalThis,'crypto',{configurable:true,value:{randomUUID:original.randomUUID.bind(original),getRandomValues:original.getRandomValues.bind(original),subtle:{digest:async(algorithm,bytes)=>{if(algorithm==='SHA-1'&&bytes.byteLength===16384&&!entered){entered=true;await new Promise(resolve=>{release=resolve})}return original.subtle.digest(algorithm,bytes)}}}});
 try{const pending=f.reader.fetch(f.d,['b'],ac.signal,undefined,lease);pending.catch(()=>{});await until(()=>entered);mod.exports.markClipReconnect(ac.signal);ac.abort();f.reader.close('reconnect');release();
  await assert.rejects(pending,e=>e.name==='AbortError' && mod.exports.isClipResumableError(e));
  assert.equal(f.reader.has(f.d.infoHash),false);
 } finally { Object.defineProperty(globalThis,'crypto',{configurable:true,value:original}); f.close(); }

 const next=await fixture(), progress=[];
 try {
  const recovered=next.reader.fetch(next.d,['b'],undefined,p=>progress.push(p),lease);
  await until(next.hasAck); next.ack();
  assert.deepEqual(await recovered,next.bytes);
  assert.equal(progress.at(-1).remoteVerifiedBytes,16384,'only the damaged saved piece is fetched again');
  assert.equal(next.reader.has(next.d.infoHash),true);
 } finally { next.close(); }
});

test('reverified staged bytes advance clip progress but are excluded from remote delivery',async()=>{
 const f=await fixture(),reports=[],pieces=new Map([[0,f.bytes.slice(0,16384)]]),lease={alive:()=>true,get:i=>pieces.get(i)?.slice(),put:(i,b)=>{pieces.set(i,b.slice());return true}};
 try{const pending=f.reader.fetch(f.d,['b'],undefined,p=>reports.push(p),lease);pending.catch(()=>{});await until(f.hasAck);f.ack();assert.deepEqual(await pending,f.bytes);assert.equal(reports[0].verifiedBytes,16384);assert.equal(reports[0].remoteVerifiedBytes,0);assert.equal(reports.at(-1).verifiedBytes,f.bytes.length);assert.equal(reports.at(-1).remoteVerifiedBytes,f.bytes.length-16384)}finally{f.close()}
});


test('piece hash failure stays fatal when reconnect shutdown races its callback',async()=>{
 const observations=[],f=await fixture(e=>observations.push(e)),original=globalThis.crypto,ac=new AbortController();let invalidated=false,corrupted=false;
 const lease={alive:()=>!invalidated,get:()=>undefined,put:()=>true,invalidate:()=>{if(invalidated)return;invalidated=true;mod.exports.markClipReconnect(ac.signal);ac.abort();f.reader.close('reconnect')}};
 Object.defineProperty(globalThis,'crypto',{configurable:true,value:{randomUUID:original.randomUUID.bind(original),getRandomValues:original.getRandomValues.bind(original),subtle:{digest:async(algorithm,bytes)=>{const digest=await original.subtle.digest(algorithm,bytes);if(algorithm==='SHA-1'&&bytes.byteLength===16384&&!corrupted){corrupted=true;const bad=new Uint8Array(digest);bad[0]^=1;return bad.buffer}return digest}}}});
 try{const pending=f.reader.fetch(f.d,['b'],ac.signal,()=>{},lease);pending.catch(()=>{});await until(f.hasAck);f.ack();await assert.rejects(pending,e=>!mod.exports.isClipResumableError(e));assert.equal(invalidated,true);assert.equal(f.reader.stats().integrityRejected,1);assert.equal(observations.at(-1)?.kind,'failed');assert.equal(f.reader.has(f.d.infoHash),false)}finally{Object.defineProperty(globalThis,'crypto',{configurable:true,value:original});f.close()}
});


test('ordinary path loss retains verified pieces and replacement omits their requests',async()=>{
 const f=await fixture(),pieces=new Map();let invalidated=false,closed=false;const lease={alive:()=>!invalidated,get:i=>pieces.get(i)?.slice(),put:(i,b)=>{pieces.set(i,b.slice());return true},invalidate:()=>{invalidated=true}};
 try{const pending=f.reader.fetch(f.d,['b'],undefined,()=>{if(!closed){closed=true;f.reader.closePeer('b')}},lease);pending.catch(()=>{});await until(f.hasAck);f.ack();await assert.rejects(pending,/peer closed/);assert.equal(invalidated,false);assert.ok(pieces.size>0);
  const saved=new Set(pieces.keys()),next=await fixture(),requests=[];try{next.onRequest(()=>{});const slot=next.pcs[1].channels.find(c=>c.label==='slot-0'),send=slot.send.bind(slot);slot.send=data=>{if(data instanceof Uint8Array&&data[4]===0&&data[9]===6&&data.length>=14)requests.push(new DataView(data.buffer,data.byteOffset,data.byteLength).getUint32(10));return send(data)};const result=next.reader.fetch(next.d,['b'],undefined,()=>{},lease);result.catch(()=>{});await until(next.hasAck);next.ack();assert.deepEqual(await result,next.bytes);assert.ok(requests.length>0);assert(requests.every(index=>!saved.has(index)))}finally{next.close()}
 }finally{f.close()}
});

test('engine digest drain waits for WebCrypto after the fetch has cancelled',async()=>{
 const f=await fixture(),original=globalThis.crypto,ac=new AbortController();let entered=false,release,drained=false;
 Object.defineProperty(globalThis,'crypto',{configurable:true,value:{randomUUID:original.randomUUID.bind(original),getRandomValues:original.getRandomValues.bind(original),subtle:{digest:async(algorithm,bytes)=>{if(algorithm==='SHA-1'&&bytes.byteLength===16384&&!entered){entered=true;await new Promise(resolve=>{release=resolve})}return original.subtle.digest(algorithm,bytes)}}}});
 try{const pending=f.reader.fetch(f.d,['b'],ac.signal,()=>{});pending.catch(()=>{});await until(f.hasAck);f.ack();await until(()=>entered);ac.abort();await assert.rejects(pending,e=>e.name==='AbortError');const drain=f.reader.whenDigestsSettled().then(()=>{drained=true});await pause(20);assert.equal(drained,false);release();await drain;assert.equal(drained,true)}finally{release?.();Object.defineProperty(globalThis,'crypto',{configurable:true,value:original});f.close()}
});


test('digest rejection after an audio-hold abort remains a failed delivery',async()=>{
 const events=[],f=await fixture(e=>events.push(e)),original=globalThis.crypto,ac=new AbortController();let entered=false,release;
 Object.defineProperty(globalThis,'crypto',{configurable:true,value:{randomUUID:original.randomUUID.bind(original),getRandomValues:original.getRandomValues.bind(original),subtle:{digest:async(algorithm,bytes)=>{if(algorithm==='SHA-1'&&bytes.byteLength===16384&&!entered){entered=true;await new Promise(resolve=>{release=resolve});throw Error('digest failed')}return original.subtle.digest(algorithm,bytes)}}}});
 try{const pending=f.reader.fetch(f.d,['b'],ac.signal,()=>{});pending.catch(()=>{});await until(f.hasAck);f.ack();await until(()=>entered);mod.exports.markAudioSafetyHold(ac.signal);ac.abort();await assert.rejects(pending,e=>e.name==='AbortError');assert.equal(events.some(e=>e.kind==='cancelled'||e.kind==='failed'),false);release();await f.reader.whenDigestsSettled();await until(()=>events.some(e=>e.kind==='failed'));assert.equal(events.some(e=>e.kind==='cancelled'),false)}finally{release?.();Object.defineProperty(globalThis,'crypto',{configurable:true,value:original});f.close()}
});


test('late wire data after cancellation cannot start a digest after the drain',async()=>{
 const f=await fixture(),original=globalThis.crypto,ac=new AbortController();let pieceDigests=0;
 Object.defineProperty(globalThis,'crypto',{configurable:true,value:{randomUUID:original.randomUUID.bind(original),getRandomValues:original.getRandomValues.bind(original),subtle:{digest:async(algorithm,bytes)=>{if(algorithm==='SHA-1'&&bytes.byteLength===16384)pieceDigests++;return original.subtle.digest(algorithm,bytes)}}}});
 try{f.holdBlock();const pending=f.reader.fetch(f.d,['b'],ac.signal,()=>{});pending.catch(()=>{});await until(f.hasAck);f.ack();await until(f.hasBlock);ac.abort();await assert.rejects(pending,e=>e.name==='AbortError');await f.reader.whenDigestsSettled();const before=pieceDigests;f.releaseBlock();await pause(30);assert.equal(pieceDigests,before)}finally{Object.defineProperty(globalThis,'crypto',{configurable:true,value:original});f.close()}
});

const slotControl=pc=>pc.channels.find(c=>c.label==='control').sent.filter(frame=>typeof frame==='string').map(JSON.parse);
function objectPieces(pc,descriptor){
 const generations=new Set(slotControl(pc).filter(m=>m.op==='OPEN'&&m.hash===descriptor.infoHash).map(m=>m.g));
 return pc.channels.find(c=>c.label==='slot-0').sent
  .filter(frame=>frame instanceof Uint8Array&&frame[4]===0&&frame[9]===6)
  .map(frame=>new DataView(frame.buffer,frame.byteOffset,frame.byteLength))
  .filter(view=>generations.has(view.getUint32(0)))
  .map(view=>view.getUint32(10));
}

test('one already open signed index finishes its sole piece before newly queued same-link video',async()=>{
 let liveHash;
 const f=await fixture(undefined,false,hash=>hash===liveHash);
 try{
  const pair=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
  const source=Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url');
  const roomId=await pageRoomId(source);
  const first=await signPageManifest({roomId,revision:1,previousHash:null,entries:[]},pair.privateKey);
  const second=await signPageManifest({roomId,revision:2,previousHash:first.hash,entries:[]},pair.privateKey);
  const encoded=[first,second].map(page=>new TextEncoder().encode(JSON.stringify(page)));
  const [index,nextIndex]=await Promise.all(encoded.map(bytes=>f.writer.put({
   ...f.d,kind:'init',sequence:0,mime:'application/octet-stream',codecConfigId:'kept/1',bytes
  })));
  const pictureBytes=new Uint8Array(9000).fill(245);
  const video=await f.writer.put({...f.d,sequence:2,bytes:pictureBytes});
  liveHash=video.infoHash;
  const pc=f.pcs[1],opens=()=>slotControl(pc).filter(m=>m.op==='OPEN').map(m=>m.hash);
  const fetchIndex=d=>f.reader.fetch(d,['b'],undefined,undefined,undefined,undefined,{expectedManifest:true});
  f.reader.setLiveObjectCapacity('spare');
  let received;
  const initial=fetchIndex(index).then(bytes=>{received=bytes;});initial.catch(()=>{});
  await until(f.hasAck);
  assert.deepEqual(opens(),[index.infoHash]);
  assert.deepEqual(objectPieces(pc,index),[],'OPEN is admitted but its acknowledgement has not reached the requester');
  const picture=f.reader.fetch(video,['b']);picture.catch(()=>{});
  const queued=fetchIndex(nextIndex);queued.catch(()=>{});
  // Stop the next payload, once the initial index has finished its ordered piece.
  f.onFin(f.holdBlock);
  f.ack();
  await until(()=>received!==undefined);
  assert.deepEqual(received,encoded[0]);
  assert(await verifyPageManifest(JSON.parse(new TextDecoder().decode(received)),source));
  await until(f.hasBlock);
  assert.deepEqual(opens(),[index.infoHash,video.infoHash]);
  assert.deepEqual(objectPieces(pc,index),[0]);
  assert.deepEqual(objectPieces(pc,nextIndex),[],'a second signed index cannot borrow the live slot');
  f.onFin(undefined);f.releaseBlock();
  assert.deepEqual(await picture,pictureBytes);
  assert.deepEqual(await queued,encoded[1]);
  assert.deepEqual(objectPieces(pc,nextIndex),[0]);
  assert.equal(pc.closed,false);
 }finally{f.close();}
});

test('ordinary bulk on a second path drains its current piece and resumes when live headroom returns',async()=>{
 let liveHash;
 const f=await fixture(undefined,false,hash=>hash===liveHash);
 try{
  const {supplier:relay,localPC}=await f.connectSupplier('c');
  const bulkBytes=new Uint8Array(50000).map((_,i)=>i%239);
  const retained=await relay.put({...f.d,sequence:0,kind:'init',mime:'application/octet-stream',codecConfigId:'kept/1',bytes:bulkBytes});
  const pictureBytes=new Uint8Array(9000).fill(246);
  const video=await f.writer.put({...f.d,sequence:2,bytes:pictureBytes});
  liveHash=video.infoHash;
  f.reader.setLiveObjectCapacity('reserved');
  f.holdBlock('b');
  let pictureDone=false;
  const picture=f.reader.fetch(video,['b']).then(bytes=>{pictureDone=true;return bytes;});picture.catch(()=>{});
  await until(f.hasAck);f.ack();await until(f.hasBlock);
  const progress=[];
  const bulk=f.reader.fetch(retained,['c'],undefined,data=>progress.push(data.verifiedBytes));bulk.catch(()=>{});
  await pause(40);
  assert.deepEqual(slotControl(localPC).filter(m=>m.hash===retained.infoHash),[],'no ordinary object META or OPEN at startup with live priority');
  assert.deepEqual(objectPieces(localPC,retained),[]);

  f.holdBlock('c');
  f.reader.setLiveObjectCapacity('spare');
  await until(()=>f.hasBlock('c'));
  assert.deepEqual(objectPieces(localPC,retained),[0]);
  assert.equal(pictureDone,false,'headroom did not end live demand');

  f.reader.setLiveObjectCapacity('reserved');
  f.releaseBlock('c');
  await until(()=>progress.includes(16384));
  await pause(40);
  assert.deepEqual(objectPieces(localPC,retained),[0],'the already issued piece drains but the next piece waits');
  assert.equal(pictureDone,false);

  f.reader.setLiveObjectCapacity('spare');
  assert.deepEqual(await bulk,bulkBytes);
  assert.deepEqual(objectPieces(localPC,retained),[0,1,2,3],'resuming during the cast reuses the verified first piece');
  assert.equal(pictureDone,false);
  f.releaseBlock('b');
  assert.deepEqual(await picture,pictureBytes);
  assert.equal(localPC.closed,false);
 }finally{f.close();}
});

test('a healthy same-link ordinary object can send only its first already admitted piece before live',async()=>{
 let liveHash;
 const f=await fixture(undefined,false,hash=>hash===liveHash);
 try{
  const pictureBytes=new Uint8Array(9000).fill(247);
  const video=await f.writer.put({...f.d,sequence:2,bytes:pictureBytes});
  liveHash=video.infoHash;
  f.reader.setLiveObjectCapacity('spare');
  const pc=f.pcs[1],opens=()=>slotControl(pc).filter(m=>m.op==='OPEN').map(m=>m.hash);
  let bulkDone=false;
  const bulk=f.reader.fetch(f.d,['b']).then(bytes=>{bulkDone=true;return bytes;});bulk.catch(()=>{});
  await until(f.hasAck);
  assert.deepEqual(opens(),[f.d.infoHash]);
  assert.deepEqual(objectPieces(pc,f.d),[]);
  const picture=f.reader.fetch(video,['b']);picture.catch(()=>{});
  f.onFin(f.holdBlock);
  f.ack();
  await until(f.hasBlock);
  assert.deepEqual(opens(),[f.d.infoHash,video.infoHash]);
  assert.deepEqual(objectPieces(pc,f.d),[0]);
  assert.equal(bulkDone,false);
  f.onFin(undefined);f.releaseBlock();
  assert.deepEqual(await picture,pictureBytes);
  assert.deepEqual(await bulk,f.bytes);
  assert.deepEqual(objectPieces(pc,f.d),[0,1,2,3]);
  assert.equal(pc.closed,false);
 }finally{f.close();}
});

test('a player reservation holds new kept copies between live requests and releases them on spare or cast end',async()=>{
 let liveHash;
 const f=await fixture(undefined,false,hash=>hash===liveHash);
 try{
  const {supplier:relay,localPC}=await f.connectSupplier('c');
  const videoBytes=new Uint8Array(9000).fill(232);
  const video=await f.writer.put({...f.d,sequence:2,bytes:videoBytes});liveHash=video.infoHash;
  const kept=async n=>relay.put({...f.d,sequence:n,kind:'init',mime:'application/octet-stream',codecConfigId:'kept/1',bytes:new Uint8Array(9000).fill(n)});
  const first=await kept(41),second=await kept(42);
  const requests=d=>slotControl(localPC).filter(m=>(m.op==='META_REQ'||m.op==='OPEN')&&m.hash===d.infoHash);
  f.reader.setLiveObjectCapacity('reserved');
  const picture=f.reader.fetch(video,['b']);picture.catch(()=>{});
  await until(f.hasAck);f.ack();assert.deepEqual(await picture,videoBytes);
  const copy=f.reader.fetch(first,['c']);copy.catch(()=>{});
  await pause(60);
  assert.deepEqual(requests(first),[],'ending a live request does not release the player reservation');
  f.reader.setLiveObjectCapacity('spare');
  assert.deepEqual(await copy,new Uint8Array(9000).fill(41));
  assert(requests(first).some(m=>m.op==='OPEN'),'spare capacity automatically admits the held copy');
  f.reader.setLiveObjectCapacity('reserved');
  const after=f.reader.fetch(second,['c']);after.catch(()=>{});
  await pause(60);
  assert.deepEqual(requests(second),[],'the next copy remains held while the player reserves upload');
  f.reader.setLiveObjectCapacity('idle');
  assert.deepEqual(await after,new Uint8Array(9000).fill(42),'ending the cast automatically releases the held copy');
  assert(requests(second).some(m=>m.op==='OPEN'));
 }finally{f.close()}
});


for(const situation of ['healthy lookahead','lookahead arrives during metadata','startup reserve','urgent queued fragment','reserve shrinks during metadata','reserve shrinks without a metadata reply']){
 test('a waiting object only gets one piece after a verified same-link live turn ('+situation+')',async()=>{
  const live=new Set(),urgent=new Set(),progress=[];
  const lostMetadata=situation==='reserve shrinks without a metadata reply';
  let ordinaryHash,grant=1,renewals=0,lateReply;
  const capture=hash=>{
   const captured=grant;
   return ()=>hash!==ordinaryHash||captured>0&&captured===grant;
  };
  const f=await fixture(undefined,false,hash=>live.has(hash),hash=>urgent.has(hash),capture);
  try{
   const clips=await Promise.all([251,252,253].map((n,i)=>f.writer.put({...f.d,sequence:20+i,bytes:new Uint8Array(9000).fill(n)})));
   const [first,second,third]=clips;
   for(const clip of clips)live.add(clip.infoHash);
   if(situation==='urgent queued fragment')urgent.add(second.infoHash);
   f.reader.setLiveObjectCapacity(situation==='startup reserve'?'reserved':'deep');
   const pc=f.pcs[1],frames=()=>slotControl(pc);
   const opens=()=>frames().filter(m=>m.op==='OPEN').map(m=>m.hash);
   f.holdBlock();
   const begin=d=>{const pending=f.reader.fetch(d,['b']);pending.catch(()=>{});return pending;};
   const firstLive=begin(first);
   await until(f.hasAck);f.ack();await until(f.hasBlock);
   ordinaryHash=f.d.infoHash;
   const keep=lostMetadata?{renewAfterWait:async()=>{renewals++;grant=2;}}:undefined;
   const bulk=f.reader.fetch(f.d,['b'],undefined,p=>progress.push(p.remoteVerifiedBytes),undefined,undefined,keep);
   bulk.catch(()=>{});
   let secondLive,thirdLive;
   const enqueueLookahead=()=>{secondLive=begin(second);thirdLive=begin(third);};
   if(lostMetadata){
    f.onMeta((reply,deliver)=>{
     if(reply.hash!==ordinaryHash)return;
     lateReply=deliver;
     grant=0;
     urgent.add(second.infoHash);
     enqueueLookahead();
     f.reader.setLiveObjectCapacity('reserved');
     f.onMeta(undefined);
     return false;
    });
   }else if(situation==='lookahead arrives during metadata'){
    f.onMeta(reply=>{if(reply.hash===ordinaryHash&&!secondLive)enqueueLookahead();});
   }else enqueueLookahead();
   assert.deepEqual(opens(),[first.infoHash],'first live job still gets its turn');
   const shrinking=situation.startsWith('reserve shrinks');
   if(shrinking&&!lostMetadata){
    f.onMeta(reply=>{if(reply.hash===ordinaryHash)f.reader.setLiveObjectCapacity('reserved');});
   }
   f.onFin(f.holdBlock);f.releaseBlock();
   await firstLive;await until(f.hasBlock);
   const fair=situation==='healthy lookahead'||situation==='lookahead arrives during metadata';
   assert.deepEqual(opens(),[first.infoHash,fair?f.d.infoHash:second.infoHash]);
   assert.deepEqual(objectPieces(pc,f.d),fair?[0]:[]);
   if(situation==='startup reserve')assert(!frames().some(frame=>frame.hash===f.d.infoHash),'startup admits no bulk control');
   const metaRequests=()=>frames().filter(frame=>frame.op==='META_REQ'&&frame.hash===ordinaryHash);
   if(shrinking)assert(metaRequests().length>0);
   if(lostMetadata){
    assert.equal(renewals,0);
    assert.equal(grant,0);
    assert.equal(metaRequests().length,1);
    lateReply();
    await pause(25);
    assert.deepEqual(opens(),[first.infoHash,second.infoHash],'the abandoned reply cannot open an object under a revoked grant');
   }
   if(fair){
    f.releaseBlock();await until(f.hasBlock);
    assert.equal(opens().at(-1),second.infoHash,'one bulk piece then the next queued live fragment');
    assert.deepEqual(objectPieces(pc,f.d),[0]);
    assert(progress.includes(16384),'the turn carries and verifies a piece');
   }
   f.reader.setLiveObjectCapacity('spare');
   f.onFin(undefined);f.releaseBlock();
   await Promise.all([secondLive,thirdLive]);
   assert.deepEqual(await bulk,f.bytes);
   if(lostMetadata){
    assert.equal(renewals,1);
    const [abandoned,current]=metaRequests();
    assert.equal(metaRequests().length,2);
    assert.notEqual(abandoned.req,current.req,'resumption reads fresh metadata under the renewed grant');
   }
   assert.deepEqual(objectPieces(pc,f.d),[0,1,2,3],'the next turn reuses the already verified piece');
   assert.equal(pc.closed,false);
  }finally{f.close();}
 });
}

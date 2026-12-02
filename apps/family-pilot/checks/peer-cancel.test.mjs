import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import Module from 'node:module';
import {webcrypto} from 'node:crypto';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const out=await build({stdin:{contents:"export * from './src/peer-engine';export {markClipReconnect,isClipResumableError,markAudioSafetyHold} from './src/audio-safety-cancellation';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/peer-cancel-bundle.cjs');mod.filename=process.cwd()+'/peer-cancel-bundle.cjs';mod.paths=Module._nodeModulePaths(process.cwd());mod._compile(out.outputFiles[0].text,mod.filename);
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let i=0;i<200;i++){if(fn())return;await pause(5)}throw Error('fixture timeout')}
async function fixture(onDelivery, rejectFirstOpen=false, isLiveReceiveHash){
 const pcs=[],received=[];let heldAck,heldRejection,onRequest,onFin,holdBlock=false,heldBlock=[],denyOpen=false;
 class Channel{constructor(label){this.label=label;this.readyState='open';this.bufferedAmount=0;this.ordered=true;this.maxRetransmits=null;this.maxPacketLifeTime=null;this.sent=[]}
  send(data){this.sent.push(data);
   if(rejectFirstOpen&&typeof data==='string'&&this.label==='control'){
    const {op}=JSON.parse(data);
    if(this.requester&&op==='OPEN'&&!heldRejection)denyOpen=true;
    if(!this.requester&&op==='OPEN_FAIL'){
     heldRejection=()=>{denyOpen=false;this.peer.onmessage?.({data});};
     return;
    }
   }
   if(holdBlock&&!this.requester&&this.label==='slot-0'&&data instanceof Uint8Array&&(heldBlock.length||data[4]===0&&data[9]===7)){heldBlock.push(()=>queueMicrotask(()=>this.peer.onmessage?.({data:data.slice().buffer})));return}if(this.label==='slot-0'&&this.requester&&data instanceof Uint8Array&&data[4]===1)onFin?.();if(this.label==='slot-0' && this.requester && data instanceof Uint8Array && data[4]===0 && data[9]===6)onRequest?.();if(typeof data==='string'&&this.label==='control'&&JSON.parse(data).op==='OPEN_ACK'&&!heldAck){heldAck=()=>this.peer.onmessage?.({data});return}queueMicrotask(()=>this.peer.onmessage?.({data:typeof data==='string'?data:data.slice().buffer}))}
  close(){this.readyState='closed'} }
 class PC{constructor(){this.channels=[];this.signalingState='stable';this.sctp={maxMessageSize:16384};this.closed=false;pcs.push(this)}createDataChannel(label){const c=new Channel(label);this.channels.push(c);return c}async createOffer(){return {type:'offer',sdp:'x'}}async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}close(){this.closed=true}}
 globalThis.RTCPeerConnection=PC;
 const opts=id=>({selfId:id,roomId:'room',iceServers:[],...(id==='a'&&onDelivery?{onDelivery}:{}),...(id==='a'&&isLiveReceiveHash?{isLiveReceiveHash}:{}),...(id==='b'&&rejectFirstOpen?{canServeHash:()=>!denyOpen}:{}),pieceWindow:isLiveReceiveHash?1:4,sendSignal(){},onState(){},chatAllowed:()=>true,onChatMessage:(_id,m)=>received.push(m)});
 const reader=mod.exports.createPeerEngine(opts('a')),writer=mod.exports.createPeerEngine(opts('b'));
 await writer.connect('a',false);await reader.connect('b',true);
 for(const c of pcs[1].channels){c.requester=true;const remote=new Channel(c.label);c.peer=remote;remote.peer=c;pcs[0].channels.push(remote);pcs[0].ondatachannel({channel:remote})}
 const bytes=new Uint8Array(50000).map((_,i)=>i%251);
 const d=await writer.put({kind:'media',track:'muxed',sequence:1,mediaStartMs:0,durationMs:1,mime:'video/mp4',codecConfigId:'x',bytes});
 return {reader,writer,pcs,d,bytes,received,ack:()=>heldAck?.(),hasAck:()=>!!heldAck,hasRejection:()=>!!heldRejection,rejectOpen:()=>heldRejection?.(),onRequest:fn=>{onRequest=fn},onFin:fn=>{onFin=fn},holdBlock:()=>{holdBlock=true},hasBlock:()=>heldBlock.length>0,releaseBlock:()=>{holdBlock=false;for(const deliver of heldBlock.splice(0))deliver();},close(){reader.close();writer.close()}};
}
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

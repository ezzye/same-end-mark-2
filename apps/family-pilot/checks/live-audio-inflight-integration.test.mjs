import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import Module from 'node:module';
import {webcrypto} from 'node:crypto';

// Bundle the actual room, peer engine, cryptographic code and bittorrent-protocol.
// Only the RTC transport below is simulated; no engine or wire is replaced.
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const built=await build({entryPoints:['src/live-audio-room.ts'],bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/live-audio-inflight-integration-bundle.cjs');
mod.filename=process.cwd()+'/live-audio-inflight-integration-bundle.cjs';
mod.paths=Module._nodeModulePaths(process.cwd());
mod._compile(built.outputFiles[0].text,mod.filename);
const {createLiveAudioRoom}=mod.exports;
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(predicate){for(let i=0;i<300;i++){if(predicate())return;await pause(5)}throw Error('fake RTC fixture timed out')}
const mapping={timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000};
const bytesFor=sequence=>Uint8Array.from({length:20000},(_,i)=>(i*17+sequence*31)%251);
const object=(kind,sequence)=>({kind,sequence,bytes:kind==='init'?Uint8Array.of(99,1,7):bytesFor(sequence),mapping,...(kind==='media'?{fragment:{startTicks:(sequence-1)*24000,durationTicks:24000}}:{})});

async function fixture({corrupt=false,onComplete,manualTimer=false,holdOpenAck=false}={}){
 const savedPC=globalThis.RTCPeerConnection,pcs=[],timers=new Map();let now=100000,body=false,corrupted=false,completed=0,nextTimer=1,heldAck,ackIntercepted=false;
 const timerOptions=manualTimer?{setTimer:fn=>{const id=nextTimer++;timers.set(id,fn);return id},clearTimer:id=>timers.delete(id)}:{};
 class Channel{
  constructor(label,fromSource){this.label=label;this.fromSource=fromSource;this.readyState='open';this.bufferedAmount=0;this.ordered=true;this.maxRetransmits=null;this.maxPacketLifeTime=null}
  send(value){let data=value;
   // Real bittorrent-protocol emits the PIECE header followed by block data.
   // Corrupt one body byte, leaving metadata and its signed hashes untouched.
   if(corrupt&&this.fromSource&&this.label.endsWith('slot-1')&&data instanceof Uint8Array){
    if(!corrupted&&body&&data[4]===0&&data.length>5){data=data.slice();data[5]^=0xff;corrupted=true}
    if(data[4]===0&&data[9]===7)body=true;
   }
   if(holdOpenAck&&!ackIntercepted&&this.fromSource&&this.label.endsWith('control')&&typeof data==='string'&&JSON.parse(data).op==='OPEN_ACK'){
    ackIntercepted=true;heldAck=()=>queueMicrotask(()=>this.peer?.onmessage?.({data}));return;
   }
   queueMicrotask(()=>this.peer?.onmessage?.({data:typeof data==='string'?data:data.slice().buffer}));
  }
  close(){this.readyState='closed'}
 }
 class PC{
  constructor(){this.channels=[];this.signalingState='stable';this.sctp={maxMessageSize:16384};pcs.push(this)}
  createDataChannel(label){const c=new Channel(label,true);this.channels.push(c);return c}
  async createOffer(){return {type:'offer',sdp:'x'}}
  async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}
  close(){this.closed=true}
 }
 globalThis.RTCPeerConnection=PC;
 let source,reader,shadow;
 try{
  const pair=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
  const sourceKey=Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url');
  const common={roomId:'integration-room',sourceKey,iceServers:[],current:()=>true,canForward:()=>false,now:()=>now};
  // Sign a real seventh head in a separate publisher so the serving publisher
  // still retains object 1 until it has actually been verified and delivered.
  shadow=createLiveAudioRoom({...common,selfId:'shadow',privateKey:pair.privateKey,send:()=>true});
  shadow.beginCapture('A'.repeat(43));await shadow.publish(object('init',0));
  for(let i=1;i<=7;i++)await shadow.publish(object('media',i));
  const laterHead=shadow.currentHead();assert.equal(laterHead.media[0].sequence,2);
  const send=(from,to)=>(_id,raw)=>{const m=JSON.parse(raw);if(m.type!=='live-audio-signal')queueMicrotask(()=>to()?.receive(from,raw));return true};
  source=createLiveAudioRoom({...common,selfId:'a',privateKey:pair.privateKey,send:send('a',()=>reader)});
  reader=createLiveAudioRoom({...common,...timerOptions,selfId:'b',send:send('b',()=>source),onDelivery:event=>{if(event.kind==='complete'){completed++;onComplete?.({reader,laterHead,setNow:value=>{now=value}})}}});
  source.beginCapture('A'.repeat(43));await source.publish(object('init',0));
  for(let i=1;i<=6;i++)await source.publish(object('media',i));
  source.attach('b');reader.attach('a');
  await until(()=>pcs.length===2&&pcs.some(pc=>pc.channels.length===3));
  const initiator=pcs.find(pc=>pc.channels.length===3),receiver=pcs.find(pc=>pc!==initiator);
  for(const c of initiator.channels){const remote=new Channel(c.label,false);c.peer=remote;remote.peer=c;receiver.channels.push(remote);receiver.ondatachannel({channel:remote})}
  for(const c of [...initiator.channels,...receiver.channels])c.onopen?.();
  await until(()=>reader.currentHead()?.media.length===6);
  const descriptor=reader.currentHead().media[0];assert.equal(descriptor.sequence,1);
  return {reader,source,descriptor,laterHead,get completed(){return completed},get corrupted(){return corrupted},get timerCount(){return timers.size},get ackHeld(){return !!heldAck},releaseAck(){const fn=heldAck;heldAck=undefined;fn?.()},expire(){assert.equal(timers.size,1);[...timers.values()][0]()},setNow:value=>{now=value},close(){reader.close();source.close();shadow.close();globalThis.RTCPeerConnection=savedPC}};
 }catch(error){reader?.close();source?.close();shadow?.close();globalThis.RTCPeerConnection=savedPC;throw error}
}

test('verified in-flight audio survives signed-window rollover but a new stale fetch is denied',async()=>{
 let delivered=false;
 const f=await fixture({onComplete:({reader,laterHead})=>{reader.receive('a',JSON.stringify(laterHead));delivered=true}});
 try{
  const received=await f.reader.fetch(f.descriptor);
  assert.equal(delivered,true,'rollover must occur synchronously after actual engine verification');
  assert.equal(f.completed,1);assert.equal(f.reader.currentHead().media[0].sequence,2);
  assert.deepEqual(received,bytesFor(1));
  await assert.rejects(f.reader.fetch(f.descriptor),/Audio object no longer available/);
 }finally{f.close()}
});

test('corruption on the real wire is rejected and cannot deliver audio bytes',async()=>{
 const f=await fixture({corrupt:true});
 try{await assert.rejects(f.reader.fetch(f.descriptor),/piece hash mismatch|object hash mismatch/);assert.equal(f.corrupted,true);assert.equal(f.completed,0)}finally{f.close()}
});

test('an already-aborted caller cannot receive an audio object',async()=>{
 const f=await fixture();try{const abort=new AbortController();abort.abort();await assert.rejects(f.reader.fetch(f.descriptor,abort.signal),e=>e?.name==='AbortError');assert.equal(f.completed,0)}finally{f.close()}
});

test('a head that expires during a verified fetch is still rejected',async()=>{
 const f=await fixture({onComplete:({laterHead,setNow})=>setNow(laterHead.expiresAtMs+1)});
 try{await assert.rejects(f.reader.fetch(f.descriptor),/Audio object expired/);assert.equal(f.completed,1)}finally{f.close()}
});


test('real engine clean deadline cancellation is retryable and the same peer can fetch again',async()=>{
 const f=await fixture({manualTimer:true,holdOpenAck:true});
 try{
  const pending=f.reader.fetch(f.descriptor);pending.catch(()=>{});
  await until(()=>f.ackHeld&&f.timerCount===1);
  f.expire();f.releaseAck();
  await assert.rejects(pending,e=>e?.name==='PeerFetchUnavailable'&&e.message==='Audio fetch timed out');
  assert.equal(f.timerCount,0,'deadline timer cleared after cancellation and FIN cleanup');
  assert.equal(f.completed,0);
  assert.deepEqual(await f.reader.fetch(f.descriptor),bytesFor(1));
  assert.equal(f.completed,1);assert.equal(f.timerCount,0,'successful retry clears its timer');
 }finally{f.releaseAck();f.close()}
});

test('deadline does not mask an independent digest failure already in flight',async()=>{
 const f=await fixture({manualTimer:true});const nativeCrypto=globalThis.crypto;let releaseDigest,started=false;
 const gate=new Promise(resolve=>{releaseDigest=resolve});
 // Fault injection wraps the actual WebCrypto digest. The first real piece's
 // result is deliberately corrupted after the deadline while its digest remains
 // in flight; normal fixture/test traffic uses unmodified native crypto.
 Object.defineProperty(globalThis,'crypto',{configurable:true,value:{randomUUID:()=>nativeCrypto.randomUUID(),getRandomValues:a=>nativeCrypto.getRandomValues(a),subtle:{digest:async(algorithm,bytes)=>{
  if(algorithm==='SHA-1'&&bytes.byteLength===16384&&!started){started=true;const result=await nativeCrypto.subtle.digest(algorithm,bytes);await gate;const damaged=new Uint8Array(result.slice(0));damaged[0]^=0xff;return damaged.buffer}
  return nativeCrypto.subtle.digest(algorithm,bytes);
 }}}});
 try{
  const pending=f.reader.fetch(f.descriptor);pending.catch(()=>{});
  await until(()=>started&&f.timerCount===1);f.expire();
  await assert.rejects(pending,e=>e?.name==='AbortError'&&e?.name!=='PeerFetchUnavailable');
  assert.equal(f.timerCount,0);assert.equal(f.completed,0);
  releaseDigest();await until(()=>Number(f.reader.stats().integrityRejected)>=1);
  assert.equal(f.completed,0,'late corrupt digest must not complete the fetch');
 }finally{releaseDigest();Object.defineProperty(globalThis,'crypto',{configurable:true,value:nativeCrypto});f.close()}
});

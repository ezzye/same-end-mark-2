import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import Module from 'node:module';
import {webcrypto} from 'node:crypto';
import {pageRoomId,signPageManifest} from '../page-manifest.mjs';

// Real engines, real bittorrent-protocol and WebCrypto. Fake RTC models only
// ordered channel delivery and controlled native bufferedAmount; it does not
// simulate SCTP, actual bandwidth, congestion, or network QoS.
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const built=await build({stdin:{contents:"export {createObjectPeerEngine} from './src/peer-engine';export {createSharedSendArbiter} from './src/shared-send-arbiter';export {createKeptPageReplica} from './src/kept-page-replica';export {createMemoryKeptPageStore} from './src/kept-page-store';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/peer-outbound-integration-bundle.cjs');mod.filename=process.cwd()+'/peer-outbound-integration-bundle.cjs';mod.paths=Module._nodeModulePaths(process.cwd());mod._compile(built.outputFiles[0].text,mod.filename);
const {createObjectPeerEngine,createSharedSendArbiter,createKeptPageReplica,createMemoryKeptPageStore}=mod.exports;
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function bounded(promise,ms=5000){let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('bounded fixture timeout')),ms)})])}finally{clearTimeout(timer)}}
async function until(fn){for(let n=0;n<1000;n++){if(fn())return;await pause(5)}throw Error('shared outbound integration fixture timed out')}
const payload=(length,seed)=>Uint8Array.from({length},(_,i)=>(i*17+seed*29)%251);
async function fixture({pressureAudio=false,chat=false,roomId='r',serveOptions={},sharedReaders=false,onReaderFrame}={}){
 const oldPC=globalThis.RTCPeerConnection,pcs=[],events=[],channels=[],chats=[],closes=[],readerFrames=[];let blocked=true,clock=0,armed=false,forcedNative=0,largePending=0;
 class Channel{
  constructor(label,source,peer){this.label=label;this.source=source;this.peerId=peer;this.readyState='open';this.ordered=true;this.maxRetransmits=null;this.maxPacketLifeTime=null;this.nativeBytes=0;channels.push(this)}
  get bufferedAmount(){return this.nativeBytes+(blocked&&this.source&&this.label.startsWith('base-')&&this.label.endsWith('slot-1')?8192:0)+(this.source&&this.peerId==='b'&&this.label==='audio-slot-1'?forcedNative:0)}
  send(data){const size=typeof data==='string'?Buffer.byteLength(data):data.byteLength;const nativeBefore=channels.filter(c=>c.source&&c.readyState==='open').reduce((total,c)=>total+c.bufferedAmount,0);this.nativeBytes+=size;let type='data',generation=null;if(data instanceof Uint8Array&&data.length>=5){type=data[4]===1?'FIN':'data';generation=new DataView(data.buffer,data.byteOffset,data.byteLength).getUint32(0)}else if(typeof data==='string'){try{type=JSON.parse(data).op??'chat'}catch{type='chat'}}
   if(this.source)events.push({clock:++clock,peer:this.peerId,label:this.label,size,type,generation,nativeBefore});
   else if(generation!==null){
    const frame={peer:this.peerId,label:this.label,type,generation};
    readerFrames.push(frame);onReaderFrame?.(frame);
   }
   if(armed&&this.source&&this.peerId==='b'&&this.label==='audio-slot-1'&&data instanceof Uint8Array&&data[4]===0&&data[9]===7){armed=false;forcedNative=65024;events.push({clock:++clock,type:'synthetic-pressure'})}
   // Each channel delivers in send order. The fake native queue drains only at
   // this explicit scheduled delivery; the optional gate can remain closed.
   const copy=typeof data==='string'?data:data.slice().buffer;queueMicrotask(()=>{this.nativeBytes-=size;this.peer?.onmessage?.({data:copy})});
  }
  close(){if(this.readyState==='closed')return;this.readyState='closed';const peer=this.peer;if(peer&&peer.readyState!=='closed'){peer.readyState='closed';queueMicrotask(()=>peer.onclose?.())}}
 }
 class PC{
  constructor(){this.channels=[];this.signalingState='stable';this.sctp={maxMessageSize:16384};pcs.push(this)}
  createDataChannel(label){const ch=new Channel(label,true,this.peerId);this.channels.push(ch);return ch}
  async createOffer(){return {type:'offer',sdp:'x'}}async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}close(){this.closed=true}
 }
 globalThis.RTCPeerConnection=PC;const shared=createSharedSendArbiter(),engines=[],readerSenders=[];
 // Transparent observer: all handoffs, queueing and decisions remain in the
 // real shared sender; it only counts outstanding large essential promises.
 const observedShared=pressureAudio?{register(channel,peer,kind){const h=shared.register(channel,peer,kind);return {close:()=>h.close(),trySend:(...args)=>h.trySend(...args),send(data,current){const tracked=kind==='essential'&&channel.label==='audio-slot-1'&&peer==='b'&&data instanceof Uint8Array&&data.byteLength>512;const result=h.send(data,current);if(tracked){largePending++;result.then(()=>largePending--,()=>largePending--)}return result}}},close:()=>shared.close()}:shared;
 const opts=(id,sharedSender)=>({selfId:id,roomId,...(id==='a'?serveOptions:{}),iceServers:[],sendSignal(){},onState(peer,state,reason){if(state==='closed')closes.push({id,peer,reason})},...(chat?{chatAllowed:()=>true,onChatMessage:(peer,raw)=>chats.push({id,peer,raw})}:{}),...(sharedSender?{sharedSender}:{})});
 const writer=track=>{const e=createObjectPeerEngine(opts('a',observedShared),track,track==='audio'?'audio-':'base-');engines.push(e);return e};
 const sourceBase=writer('muxed'),sourceAudio=writer('audio');
 async function connect(source,track,id){
  const readerSender=sharedReaders?createSharedSendArbiter():undefined;
  if(readerSender)readerSenders.push(readerSender);
  const reader=createObjectPeerEngine(opts(id,readerSender),track,track==='audio'?'audio-':'base-');engines.push(reader);await reader.connect('a',false);const remotePC=pcs.at(-1);await source.connect(id,true);const sourcePC=pcs.at(-1);sourcePC.peerId=id;
  for(const c of sourcePC.channels){c.peerId=id;const remote=new Channel(c.label,false,id);c.peer=remote;remote.peer=c;remotePC.channels.push(remote);remotePC.ondatachannel({channel:remote})}
  return reader;
 }
 try{
  const baseB=await connect(sourceBase,'muxed','b'),baseC=await connect(sourceBase,'muxed','c'),audioB=await connect(sourceAudio,'audio','b'),audioC=pressureAudio?await connect(sourceAudio,'audio','c'):null;
  const video=payload(100000,1),sound1=payload(4500,2),sound2=payload(4600,3),tiny=payload(96,4);
  const put=(engine,track,sequence,bytes)=>engine.put({kind:'media',track,sequence,mediaStartMs:sequence*500,durationMs:500,mime:track==='audio'?'audio/mp4':'video/mp4',codecConfigId:'test',bytes});
  const clip=await put(sourceBase,'muxed',1,video),a1=await put(sourceAudio,'audio',1,sound1),a2=await put(sourceAudio,'audio',2,sound2),small=pressureAudio?await put(sourceAudio,'audio',3,tiny):null;
  return {sourceBase,sourceAudio,baseB,baseC,audioB,audioC,clip,a1,a2,small,video,sound1,sound2,tiny,events,channels,chats,closes,readerFrames,get largePending(){return largePending},get pressured(){return forcedNative>0},armPressure(){armed=true},drainPressure(){forcedNative=0;clock++},release(){blocked=false;clock++},close(){for(const e of engines)e.close();for(const sender of readerSenders)sender.close();shared.close();globalThis.RTCPeerConnection=oldPC}};
 }catch(error){for(const e of engines)e.close();for(const sender of readerSenders)sender.close();shared.close();globalThis.RTCPeerConnection=oldPC;throw error}
}

function assertFrameOrder(events){
 const groups=new Map();for(const e of events){
  // Fixture markers are not channel records. Every actual channel record,
  // including chat, must carry its label; malformed slot frames fail closed.
  if(e.type==='synthetic-pressure'){assert.equal(e.label,undefined);assert(Number.isFinite(e.clock));continue}
  assert.equal(typeof e.label,'string','channel trace requires a label');
  if(!e.label.includes('slot-')){assert.equal(e.generation,null,'control/chat records are not binary slot frames');continue}
  assert(Number.isInteger(e.generation)&&e.generation>0,'slot frame requires a valid generation');
  assert(['data','FIN'].includes(e.type),'slot frame has invalid kind');
  const key=e.peer+':'+e.label+':'+e.generation;const list=groups.get(key)||[];list.push(e.type);groups.set(key,list);
 }
 for(const types of groups.values()){const end=types.indexOf('FIN');if(end>=0){assert(end>0,'FIN must follow actual wire data');assert.equal(types.lastIndexOf('FIN'),end);assert.equal(types.slice(end+1).includes('data'),false,'no data may follow same-generation FIN')}}
}

test('audio and control use the shared sender while blocked clip traffic waits; two peers then complete',async()=>{
 const f=await fixture();try{
  const progressB=[],progressC=[];
  let firstCompletion;const b=f.baseB.fetch(f.clip,['a'],undefined,p=>progressB.push(p.verifiedBytes)).then(value=>{firstCompletion??={peer:'b',otherProgress:progressC.length};return value});const c=f.baseC.fetch(f.clip,['a'],undefined,p=>progressC.push(p.verifiedBytes)).then(value=>{firstCompletion??={peer:'c',otherProgress:progressB.length};return value});b.catch(()=>{});c.catch(()=>{});
  await until(()=>f.events.some(e=>e.label.startsWith('base-')&&e.type==='OPEN_ACK'));
  const first=await f.audioB.fetch(f.a1,['a']);const second=await f.audioB.fetch(f.a2,['a']);
  assert.deepEqual(first,f.sound1);assert.deepEqual(second,f.sound2);
  assert(f.events.some(e=>e.label.startsWith('audio-')&&e.type==='data'));
  assert(f.events.some(e=>e.label.startsWith('base-')&&e.type==='OPEN_ACK'),'essential base control was handed off');
  assert.equal(f.events.filter(e=>e.label.startsWith('base-')&&e.label.includes('slot-')&&e.type==='data').length,0,'optional slot handoff must wait while native budget is occupied');
  f.release();const [gotB,gotC]=await Promise.all([b,c]);assert.deepEqual(gotB,f.video);assert.deepEqual(gotC,f.video);
  assert(progressB.length&&progressC.length,'both peers must make verified progress');assert(firstCompletion?.otherProgress>0,'both competing peers must advance before either finishes');
  const optional=f.events.filter(e=>e.label.startsWith('base-')&&e.label.includes('slot-')&&e.type==='data');assert(optional.length>4);assert(optional.every(e=>e.size<=1024),'actual optional RTC handoff must be at most 1024 bytes');assert(optional.every(e=>e.nativeBefore+e.size<=2048),'optional handoff must respect aggregate native buffer ceiling');
  assert(optional.some(e=>e.peer==='b')&&optional.some(e=>e.peer==='c'),'both destinations must receive optional frames');
  assertFrameOrder(f.events);
 }finally{f.release();f.close()}
});

test('closing a source with blocked optional sends rejects work and does not prevent audio completion',async()=>{
 const f=await fixture();try{
  const pending=f.baseB.fetch(f.clip,['a']);pending.catch(()=>{});await until(()=>f.events.some(e=>e.label.startsWith('base-')&&e.type==='OPEN_ACK'));
  f.sourceBase.close();await assert.rejects(pending);
  assert.deepEqual(await f.audioB.fetch(f.a1,['a']),f.sound1);
 }finally{f.release();f.close()}
});


test('an aborted queued optional transfer is cleaned up without poisoning the next fetch',async()=>{
 const f=await fixture();try{
  const abort=new AbortController(),progress=[];let settled=false;const pending=f.baseB.fetch(f.clip,['a'],abort.signal,p=>progress.push(p.verifiedBytes));pending.then(()=>{settled=true},()=>{settled=true});
  await until(()=>f.events.some(e=>e.label.startsWith('base-')&&e.type==='OPEN_ACK'));abort.abort();await pause(50);assert.equal(settled,false,'the blocked wire still owns ordered cancellation work');f.release();
  await assert.rejects(bounded(pending),e=>e?.name==='AbortError');assert.deepEqual(progress,[]);
  assert(f.events.some(e=>e.label==='base-slot-1'&&e.peer==='b'&&e.type==='FIN'),'aborted generation must finish its ordered wire cleanup');
  assert.deepEqual(await f.baseB.fetch(f.clip,['a']),f.video);assertFrameOrder(f.events);
 }finally{f.release();f.close()}
});


test('queued large audio does not prevent other-peer control, chat and small audio FIN',async()=>{
 const f=await fixture({pressureAudio:true,chat:true});try{
  f.release();f.armPressure();const large=f.audioB.fetch(f.a1,['a']);large.catch(()=>{});
  await until(()=>f.pressured&&f.largePending>0);
  const marker=f.events.length,raw='integration-chat';
  assert.equal(f.sourceBase.sendChat('c',raw),true,'chat true must mean a native handoff actually happened');
  assert(f.events.slice(marker).some(e=>e.peer==='c'&&e.label==='base-room-chat-1'&&e.type==='chat'));
  await until(()=>f.chats.some(e=>e.id==='c'&&e.raw===raw));
  const small=await bounded(f.audioC.fetch(f.small,['a']));assert.deepEqual(small,f.tiny);
  const whileQueued=f.events.slice(marker);
  assert(whileQueued.some(e=>e.peer==='c'&&e.label==='audio-control'&&e.type==='META'));
  assert(whileQueued.some(e=>e.peer==='c'&&e.label==='audio-control'&&e.type==='OPEN_ACK'));
  assert(whileQueued.some(e=>e.peer==='c'&&e.label==='audio-slot-1'&&e.type==='FIN'));
  assert(f.largePending>0,'the first audio payload must still be waiting while the other transfer finishes');
  f.drainPressure();assert.deepEqual(await large,f.sound1);assertFrameOrder(f.events);
 }finally{f.drainPressure();f.release();f.close()}
});


test('replacing a signed page cancels its queued object bytes and drains FIN on the same room link',async()=>{
 const keys=await crypto.subtle.generateKey('Ed25519',false,['sign','verify']);
 const sourceKey=Buffer.from(await crypto.subtle.exportKey('raw',keys.publicKey)).toString('base64url');
 const roomId=await pageRoomId(sourceKey);
 const first=await signPageManifest({roomId,revision:1,previousHash:null,entries:[]},keys.privateKey);
 const next=await signPageManifest({roomId,revision:2,previousHash:first.hash,entries:[]},keys.privateKey);
 const store=createMemoryKeptPageStore(),messages=[];
 let page=first,replica,grant,checkedQueued=false,withdrawn=false;
 const f=await fixture({roomId,serveOptions:{canServeHash(hash,peer){
  if(hash!==grant?.infoHash)return true;
  const allowed=replica.canServeHash(hash,peer);
  if(f.events.some(e=>e.type==='OPEN_ACK')){if(allowed)checkedQueued=true;else withdrawn=true;}
  return allowed;
 }}});
 try{
  await store.commitPage(sourceKey,first,[]);
  replica=createKeptPageReplica({roomId,sourceKey,store,engine:f.sourceBase,current:()=>true,
   canServe:()=>true,canReceive:()=>false,readHead:async()=>({roomId,sourceKey,hash:page.hash,revision:page.revision}),
   send(_peer,raw){messages.push(JSON.parse(raw));return true;},changed(){}});
  replica.ready('b');
  const receive=msg=>replica.receive('b',JSON.stringify({type:'kept-page/1',...msg}));
  receive({op:'hello'});
  receive({op:'get',id:1,head:first.hash,t:{kind:'manifest',key:''},i:0});
  await until(()=>messages.some(m=>m.op==='object'));
  grant=messages.find(m=>m.op==='object').d;
  const abort=new AbortController(),reading=f.baseB.fetch(grant,['a'],abort.signal);
  reading.catch(()=>{});
  await until(()=>checkedQueued);
  await store.commitPage(sourceKey,next,[]);page=next;
  await replica.refresh();
  await until(()=>withdrawn);
  abort.abort();f.release();
  await assert.rejects(bounded(reading),e=>e?.name==='AbortError');
  assert.deepEqual(f.closes,[],'an ordinary withdrawal must preserve both connections');
  assert.deepEqual(f.events.filter(e=>e.label==='base-slot-1').map(e=>e.type),['FIN'],
   'the withdrawn generation must send only terminal FIN, with zero payload bytes');
  assert.equal(f.sourceBase.stats().objectsServed||0,0);
  const connection=f.sourceBase.peekPeers().find(p=>p.id==='b');
  assert.ok(connection,'the original room link remains available after cancellation');
  assert.deepEqual(await f.baseB.fetch(f.clip,['a']),f.video);
  assert.equal(f.sourceBase.peekPeers().find(p=>p.id==='b')?.identity,connection.identity);
  assert.equal(f.sourceBase.stats().objectsServed,1);
 }finally{replica?.close();f.release();f.close()}
});

test('abort after sending a handshake suppresses the automatic wire reply to a handshake received after FIN', async () => {
 const f = await fixture({sharedReaders:true});
 try {
  const abort = new AbortController();
  const reading = f.baseB.fetch(f.clip, ['a'], abort.signal);
  reading.catch(() => {});
  const readerTransfer = () => f.readerFrames.filter(frame =>
   frame.peer === 'b' && frame.label === 'base-slot-1' && frame.generation === 1);
  await until(() => readerTransfer().some(frame => frame.type === 'data'));
  assert(!f.events.some(frame => frame.peer === 'b' && frame.label === 'base-slot-1' && frame.type === 'data'),
   'the serving handshake is still behind native backpressure');
  abort.abort();
  await until(() => readerTransfer().some(frame => frame.type === 'FIN'));
  const identity = f.sourceBase.peekPeers().find(peer => peer.id === 'b')?.identity;
  assert(identity);
  f.release();
  await assert.rejects(bounded(reading), error => error?.name === 'AbortError');
  await until(() => f.closes.length ||
   f.events.some(frame => frame.peer === 'b' && frame.label === 'base-slot-1' && frame.type === 'FIN'));
  assert.deepEqual(f.closes, []);
  assert.deepEqual(readerTransfer().map(frame => frame.type), ['data', 'FIN']);
  assert.deepEqual(await bounded(f.baseB.fetch(f.clip, ['a'])), f.video);
  assert.equal(f.sourceBase.peekPeers().find(peer => peer.id === 'b')?.identity, identity);
 } finally {
  f.release();
  f.close();
 }
});

test('a peer-supplied payload after the ordered FIN is still rejected', async () => {
 const f = await fixture({sharedReaders:true});
 try {
  const abort = new AbortController();
  const reading = f.baseB.fetch(f.clip, ['a'], abort.signal);
  reading.catch(() => {});
  const frames = () => f.readerFrames.filter(frame =>
   frame.peer === 'b' && frame.label === 'base-slot-1' && frame.generation === 1);
  await until(() => frames().some(frame => frame.type === 'data'));
  abort.abort();
  await until(() => frames().some(frame => frame.type === 'FIN'));
  const slot = f.channels.find(channel => !channel.source && channel.peerId === 'b' && channel.label === 'base-slot-1');
  assert(slot);
  const bad = new Uint8Array(6);
  new DataView(bad.buffer).setUint32(0, 1);
  bad[5] = 1;
  slot.send(bad);
  await until(() => f.closes.some(event => event.id === 'a' && event.peer === 'b'));
  assert(f.closes.some(event => event.id === 'a' && event.peer === 'b' && event.reason === 'bad frame'));
  await assert.rejects(bounded(reading), error => error?.name === 'AbortError');
 } finally {
  f.release();
  f.close();
 }
});

test('abort during normal FIN handoff joins the same cancellation cleanup', async () => {
 const abort = new AbortController();
 const f = await fixture({sharedReaders:true,onReaderFrame(frame){
  if(frame.peer==='b'&&frame.label==='base-slot-1'&&frame.generation===1&&frame.type==='FIN')abort.abort();
 }});
 try {
  f.release();
  const identity = f.sourceBase.peekPeers().find(peer => peer.id === 'b')?.identity;
  assert(identity);
  await assert.rejects(bounded(f.baseB.fetch(f.clip, ['a'], abort.signal)), error => error?.name === 'AbortError');
  assert.equal(f.readerFrames.filter(frame => frame.peer === 'b' && frame.label === 'base-slot-1' &&
    frame.generation === 1 && frame.type === 'FIN').length, 1);
  assert.deepEqual(f.closes, []);
  assert.deepEqual(await bounded(f.baseB.fetch(f.clip, ['a'])), f.video);
  assert.equal(f.sourceBase.peekPeers().find(peer => peer.id === 'b')?.identity, identity);
 } finally {
  f.close();
 }
});

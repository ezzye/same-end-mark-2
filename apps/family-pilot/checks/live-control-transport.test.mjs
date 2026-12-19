import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import Module from 'node:module';
import {webcrypto} from 'node:crypto';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const built=await build({stdin:{contents:"export {createObjectPeerEngine} from './src/peer-engine'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/live-control-test.cjs');mod.filename=process.cwd()+'/live-control-test.cjs';mod.paths=Module._nodeModulePaths(process.cwd());mod._compile(built.outputFiles[0].text,mod.filename);
const {createObjectPeerEngine}=mod.exports;
const wait=()=>new Promise(r=>setTimeout(r,10));
test('negotiated control sends only verified authorized availability and carries heads',async()=>{
 const previous=globalThis.RTCPeerConnection,pcs=[],received=[],ready=[];let allowed=true;
 class Channel {constructor(label){this.label=label;this.readyState='connecting';this.ordered=true;this.maxRetransmits=null;this.maxPacketLifeTime=null;this.bufferedAmount=0}send(data){queueMicrotask(()=>this.peer.onmessage?.({data}))}close(){this.readyState='closed'}}
 class PC {constructor(){this.channels=[];this.sctp={maxMessageSize:16384};pcs.push(this)}createDataChannel(label){const c=new Channel(label);this.channels.push(c);return c}async createOffer(){return {type:'offer',sdp:'x'}}async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}close(){}}
 globalThis.RTCPeerConnection=PC;
 const opts=id=>({selfId:id,roomId:'r',iceServers:[],sendSignal(){},onState(){},chatAllowed:()=>true,canServeHash:()=>allowed,liveControl:{allowed:()=>true,onReady:(peer,on)=>ready.push([id,peer,on]),onMessage:(peer,m)=>received.push([id,peer,m])}});
 const a=createObjectPeerEngine(opts('a'),'muxed'),b=createObjectPeerEngine(opts('b'),'muxed');
 try{
  await b.connect('a',false);const bp=pcs.at(-1);await a.connect('b',true);const ap=pcs.at(-1);
  for(const c of ap.channels){const remote=new Channel(c.label);c.peer=remote;remote.peer=c;bp.ondatachannel({channel:remote});c.readyState=remote.readyState='open';remote.onopen?.();c.onopen?.()}
  for(let i=0;i<50&&ready.filter(x=>x[2]).length<2;i++)await wait();
  assert.deepEqual(a.livePeers(),['b']);assert.deepEqual(b.livePeers(),['a']);
  const descriptor=await a.put({kind:'media',track:'muxed',sequence:7,mediaStartMs:0,durationMs:1000,mime:'video/mp4',codecConfigId:'x',bytes:new Uint8Array([1,2,3])});
  assert.equal(a.announceLiveHave('b',{...descriptor,sequence:8}),false);
  allowed=false;assert.equal(a.announceLiveHave('b',descriptor),false);allowed=true;
  const init=await a.put({kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'video/mp4',codecConfigId:'x',bytes:new Uint8Array([4,5,6])});assert.equal(a.announceLiveHave('b',init),true);
  assert.equal(a.announceLiveHave('b',descriptor),true);assert.equal(a.sendLiveHead('b',{sequence:7}),true);
  await wait();const epoch='a'.repeat(43);assert.equal(a.sendLiveWithdraw('b',epoch,descriptor),true);assert.equal(a.sendLiveUrgent('b',epoch,descriptor),true);await wait();assert(received.some(([id,,m])=>id==='b'&&m.op==='LIVE_URGENT'&&m.epochId===epoch&&m.infoHash===descriptor.infoHash));assert(received.some(([id,,m])=>id==='b'&&m.op==='LIVE_WITHDRAW'&&m.epochId===epoch&&m.infoHash===descriptor.infoHash));assert(received.some(([id,,m])=>id==='b'&&m.op==='HAVE'&&m.infoHash===init.infoHash));assert(received.some(([id,,m])=>id==='b'&&m.op==='HAVE'&&m.infoHash===descriptor.infoHash));assert(received.some(([id,,m])=>id==='b'&&m.op==='LIVE_HEAD'&&m.head.sequence===7));
  a.closePeer('b');assert(ready.some(([id,,on])=>id==='a'&&!on));assert.deepEqual(a.livePeers(),[]);
 }finally{a.close();b.close();globalThis.RTCPeerConnection=previous}
});
test('the live hello is queued before room history on a newly opened chat channel',async()=>{
 const previous=globalThis.RTCPeerConnection,channels=[],sent=[];
 globalThis.RTCPeerConnection=class {
  createDataChannel(label){
   const channel={label,ordered:true,maxRetransmits:null,maxPacketLifeTime:null,readyState:'connecting',bufferedAmount:0,
    send:data=>sent.push(data),close(){}};
   channels.push(channel);return channel;
  }
  async createOffer(){return {type:'offer',sdp:'x'}}
  async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}
  close(){}
 };
 const engine=createObjectPeerEngine({selfId:'a',roomId:'r',iceServers:[],sendSignal(){},onState(){},chatAllowed:()=>true,
  onChatState:(peer,up)=>{if(up)engine.sendChat(peer,'history')},
  liveControl:{allowed:()=>true,onReady(){},onMessage(){}}},'muxed');
 try{
  await engine.connect('b',true);
  const chat=channels.find(c=>c.label.endsWith('room-chat-1'));
  chat.readyState='open';chat.onopen();
  assert.deepEqual(sent,['{"type":"edge-stream/1"}','history']);
 }finally{engine.close();globalThis.RTCPeerConnection=previous}
});

for(const blockedSide of ['a','b'])test(`live negotiation recovers when ${blockedSide} hello and reply hit chat backpressure`,async()=>{
 const previous=globalThis.RTCPeerConnection,pcs=[],ready=[],received=[],hellos=[];
 class Channel {
  constructor(label,side){this.label=label;this.side=side;this.readyState='connecting';this.ordered=true;this.maxRetransmits=null;this.maxPacketLifeTime=null;this.bufferedAmount=0}
  send(data){if(data==='{"type":"edge-stream/1"}')hellos.push(this.side);queueMicrotask(()=>{this.peer.onmessage?.({data});if(this.peer.side===blockedSide&&data==='{"type":"edge-stream/1"}')setTimeout(()=>{this.peer.bufferedAmount=0},20)})}
  close(){this.readyState='closed'}
 }
 class PC {constructor(){this.channels=[];this.sctp={maxMessageSize:16384};pcs.push(this)}createDataChannel(label){const c=new Channel(label,'a');this.channels.push(c);return c}async createOffer(){return {type:'offer',sdp:'x'}}async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}close(){}}
 globalThis.RTCPeerConnection=PC;
 const opts=id=>({selfId:id,roomId:'r',iceServers:[],sendSignal(){},onState(){},chatAllowed:()=>true,liveControl:{allowed:()=>true,onReady:(peer,on)=>ready.push([id,peer,on]),onMessage:(peer,m)=>received.push([id,peer,m])}});
 const a=createObjectPeerEngine(opts('a'),'muxed'),b=createObjectPeerEngine(opts('b'),'muxed');let chat;
 try{
  await b.connect('a',false);const bp=pcs.at(-1);await a.connect('b',true);const ap=pcs.at(-1);
  for(const c of ap.channels){const remote=new Channel(c.label,'b');c.peer=remote;remote.peer=c;bp.ondatachannel({channel:remote});c.readyState=remote.readyState='open';if(c.label.endsWith('room-chat-1')){chat=c;(blockedSide==='a'?c:remote).bufferedAmount=16384}remote.onopen?.();c.onopen?.()}
  for(let i=0;i<300&&ready.filter(x=>x[2]).length<2;i++)await wait();
  assert.deepEqual(a.livePeers(),['b']);assert.deepEqual(b.livePeers(),['a']);
  const headA={sequence:1,signature:'signed-a'},headB={sequence:2,signature:'signed-b'};
  assert.equal(a.sendLiveHead('b',headA),true);assert.equal(b.sendLiveHead('a',headB),true);await wait();
  assert(received.some(([id,,m])=>id==='b'&&m.op==='LIVE_HEAD'&&m.head.signature==='signed-a'));
  assert(received.some(([id,,m])=>id==='a'&&m.op==='LIVE_HEAD'&&m.head.signature==='signed-b'));
  const before=hellos.length;chat.send('{"type":"edge-stream/1"}');await new Promise(r=>setTimeout(r,100));assert.equal(hellos.length,before+1,'duplicate hello must not start a reply loop');
 }finally{a.close();b.close();globalThis.RTCPeerConnection=previous}
});
test('live probes count successful writes and stop after close or permission loss',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const previous=globalThis.RTCPeerConnection,pcs=[],sent=[];let permitted=true;
 class Channel {constructor(label){this.label=label;this.readyState='connecting';this.ordered=true;this.maxRetransmits=null;this.maxPacketLifeTime=null;this.bufferedAmount=0}send(data){if(data==='{"type":"edge-stream/1"}')sent.push(data)}close(){this.readyState='closed';this.onclose?.()}}
 class PC {constructor(){this.channels=[];this.sctp={maxMessageSize:16384};pcs.push(this)}createDataChannel(label){const c=new Channel(label);this.channels.push(c);return c}async createOffer(){return {type:'offer',sdp:'x'}}async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}close(){}}
 globalThis.RTCPeerConnection=PC;
 const opts={selfId:'a',roomId:'r',iceServers:[],sendSignal(){},onState(){},chatAllowed:()=>true,liveControl:{allowed:()=>permitted,onReady(){},onMessage(){}}};
 const engine=createObjectPeerEngine(opts,'muxed');
 try{
  await engine.connect('b',true);const channels=pcs.at(-1).channels;const chat=channels.find(c=>c.label.endsWith('room-chat-1'));
  for(const c of channels){c.readyState='open';if(c===chat)c.bufferedAmount=16384;c.onopen?.()}
  for(let i=0;i<2;i++)t.mock.timers.tick(1000);assert.equal(sent.length,0,'blocked writes must not count as successful probes');
  chat.bufferedAmount=0;for(let i=0;i<5;i++)t.mock.timers.tick(1000);assert.equal(sent.length,5,'legacy peer receives five successful probes');
  t.mock.timers.tick(5000);assert.equal(sent.length,5,'legacy probes stop at five');
  engine.closePeer('b');
  await engine.connect('d',true);const closing=pcs.at(-1).channels;const closingChat=closing.find(c=>c.label.endsWith('room-chat-1'));
  for(const c of closing){c.readyState='open';if(c===closingChat)c.bufferedAmount=16384;c.onopen?.()}
  engine.closePeer('d');closingChat.bufferedAmount=0;t.mock.timers.tick(5000);assert.equal(sent.length,5,'pending retry sends nothing after close');
  await engine.connect('c',true);const next=pcs.at(-1).channels;const nextChat=next.find(c=>c.label.endsWith('room-chat-1'));
  for(const c of next){c.readyState='open';if(c===nextChat)c.bufferedAmount=16384;c.onopen?.()}
  permitted=false;nextChat.bufferedAmount=0;t.mock.timers.tick(5000);assert.equal(sent.length,5,'revoked live permission prevents pending probes');
 }finally{engine.close();globalThis.RTCPeerConnection=previous;t.mock.timers.reset()}
});
test('one stream upload permit bounds actual concurrent wire transfers across links',async()=>{
 const previous=globalThis.RTCPeerConnection,pcs=[],events=[],blocked=[];let hold=true;
 class Channel {constructor(label,tag){this.label=label;this.tag=tag;this.readyState='connecting';this.ordered=true;this.maxRetransmits=null;this.maxPacketLifeTime=null;this.bufferedAmount=0}send(data){let message;if(typeof data==='string'){try{message=JSON.parse(data)}catch{}}if(message?.op==='OPEN_ACK')events.push(this.tag);const copy=typeof data==='string'?data:data.slice().buffer;const deliver=()=>this.peer.onmessage?.({data:copy});if(hold&&this.tag==='b'&&this.label.startsWith('slot-')&&data instanceof Uint8Array){blocked.push(deliver);return}queueMicrotask(deliver)}close(){this.readyState='closed'}}
 class PC {constructor(){this.channels=[];this.sctp={maxMessageSize:16384};pcs.push(this)}createDataChannel(label){const c=new Channel(label,'');this.channels.push(c);return c}async createOffer(){return {type:'offer',sdp:'x'}}async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}close(){}}
 globalThis.RTCPeerConnection=PC;let streamHash='';
 const opts=id=>({selfId:id,roomId:'r',iceServers:[],sendSignal(){},onState(){},liveControl:{allowed:()=>true,onReady(){},onMessage(){},maxServing:1,isStreamHash:hash=>hash===streamHash}});
 const a=createObjectPeerEngine(opts('a'),'muxed'),b=createObjectPeerEngine(opts('b'),'muxed'),c=createObjectPeerEngine(opts('c'),'muxed');
 async function link(reader,id){await reader.connect('a',false);const remotePc=pcs.at(-1);await a.connect(id,true);const sourcePc=pcs.at(-1);for(const ch of sourcePc.channels){ch.tag=id;const remote=new Channel(ch.label,'remote');ch.peer=remote;remote.peer=ch;remotePc.ondatachannel({channel:remote});ch.readyState=remote.readyState='open';remote.onopen?.();ch.onopen?.()}}
 try{await link(b,'b');await link(c,'c');const d=await a.put({kind:'media',track:'muxed',sequence:1,mediaStartMs:0,durationMs:1000,mime:'video/mp4',codecConfigId:'x',bytes:new Uint8Array(50000).fill(42)});streamHash=d.infoHash;
  const first=b.fetch(d,['a']);for(let i=0;i<100&&!blocked.length;i++)await wait();assert(blocked.length,'first upload reaches its wire');
  const second=c.fetch(d,['a']);await new Promise(r=>setTimeout(r,150));assert.deepEqual(events,['b']);
  hold=false;for(const send of blocked.splice(0))send();assert.equal((await first).length,50000);assert.equal((await second).length,50000);assert.deepEqual(events,['b','c']);
 }finally{hold=false;for(const send of blocked.splice(0))send();a.close();b.close();c.close();globalThis.RTCPeerConnection=previous}
});
test('legacy peer receives only recognized controls when it does not advertise withdrawal support',async()=>{
 const previous=globalThis.RTCPeerConnection,pcs=[],sent=[];
 class Channel {constructor(label,legacy=false){this.label=label;this.legacy=legacy;this.readyState='connecting';this.ordered=true;this.maxRetransmits=null;this.maxPacketLifeTime=null;this.bufferedAmount=0}send(data){let m;try{m=JSON.parse(data)}catch{}if(this.legacy&&m?.op==='LIVE_HEAD'&&m.head?.capability)return;if(!this.legacy&&m?.op)sent.push(m.op);queueMicrotask(()=>this.peer.onmessage?.({data}))}close(){this.readyState='closed'}}
 class PC {constructor(){this.channels=[];this.sctp={maxMessageSize:16384};pcs.push(this)}createDataChannel(label){const c=new Channel(label);this.channels.push(c);return c}async createOffer(){return {type:'offer',sdp:'x'}}async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}close(){}}
 globalThis.RTCPeerConnection=PC;
 const opts=id=>({selfId:id,roomId:'r',iceServers:[],sendSignal(){},onState(){},chatAllowed:()=>true,liveControl:{allowed:()=>true,onReady(){},onMessage(){}}});
 const a=createObjectPeerEngine(opts('a'),'muxed'),legacy=createObjectPeerEngine(opts('b'),'muxed');
 try{await legacy.connect('a',false);const bp=pcs.at(-1);await a.connect('b',true);const ap=pcs.at(-1);
  for(const c of ap.channels){const other=new Channel(c.label,true);c.peer=other;other.peer=c;bp.ondatachannel({channel:other});c.readyState=other.readyState='open';other.onopen?.();c.onopen?.()}
  await new Promise(r=>setTimeout(r,40));const d=await a.put({kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'video/mp4',codecConfigId:'x',bytes:new Uint8Array([1])});
  assert.equal(a.sendLiveWithdraw('b','a'.repeat(43),d),false);assert.equal(a.sendLiveUrgent('b','a'.repeat(43),d),false);await wait();assert(!sent.includes('LIVE_WITHDRAW'));assert(!sent.includes('LIVE_URGENT'));
 }finally{a.close();legacy.close();globalThis.RTCPeerConnection=previous}
});

for (const silentSide of ['a','b']) test('late live receiver '+silentSide+' can repeat a missed hello without a reply loop',async t=>{
 const previous=globalThis.RTCPeerConnection,pcs=[],hellos=[],ready=[],received=[];
 let enabled=true,skip=true,now=100;
 t.mock.method(Date,'now',()=>now);
 class Channel {
  constructor(label,side){Object.assign(this,{label,side,readyState:'connecting',ordered:true,maxRetransmits:null,maxPacketLifeTime:null,bufferedAmount:0})}
  send(data){
   const hello=data==='{"type":"edge-stream/1"}';
   if(hello)hellos.push(this.side);
   // The live handler at one end was not accepting these messages yet.
   if(hello&&this.peer.side===silentSide&&skip)return;
   queueMicrotask(()=>this.peer.onmessage?.({data}));
  }
  close(){this.readyState='closed'}
 }
 class PC {
  channels=[];sctp={maxMessageSize:16384};
  constructor(){pcs.push(this)}
  createDataChannel(label){const c=new Channel(label,'a');this.channels.push(c);return c}
  async createOffer(){return {type:'offer',sdp:'x'}}
  async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}
  close(){}
 }
 globalThis.RTCPeerConnection=PC;
 const opts=id=>({selfId:id,roomId:'r',iceServers:[],sendSignal(){},onState(){},chatAllowed:()=>true,
  liveControl:{allowed:()=>enabled,onReady:(p,on)=>ready.push([id,p,on]),onMessage:(p,m)=>received.push([id,p,m])}});
 const a=createObjectPeerEngine(opts('a'),'muxed'),b=createObjectPeerEngine(opts('b'),'muxed');
 try{
  await b.connect('a',false);const bp=pcs.at(-1);
  await a.connect('b',true);const ap=pcs.at(-1);
  for(const c of ap.channels){
   const other=new Channel(c.label,'b');c.peer=other;other.peer=c;bp.ondatachannel({channel:other});
   c.readyState=other.readyState='open';other.onopen?.();c.onopen?.();
  }
  await wait();
  const chat=ap.channels.find(c=>c.label.endsWith('room-chat-1')),probe=silentSide==='a'?chat:chat.peer;
  const pending=silentSide==='a'?a:b,leader=pending===a?b:a;
  assert.deepEqual(pending.livePeers(),[]);
  assert.deepEqual(leader.livePeers(),[silentSide]);
  const count=hellos.length;
  enabled=false;now+=1100;probe.send('{"type":"edge-stream/1"}');await wait();assert.equal(hellos.length,count+1);
  enabled=true;skip=false;now+=1100;
  probe.send('{"type":"edge-stream/1"}');await wait();
  assert.deepEqual(a.livePeers(),['b']);assert.deepEqual(b.livePeers(),['a']);
  assert.ok(a.liveCompact('b')&&b.liveCompact('a'));
  const n=hellos.length;assert.equal(n,count+4,'probe, answer and final acknowledgement after the disabled probe');
  now+=1100;probe.send('{"type":"edge-stream/1"}');await wait();
  assert.equal(hellos.length,n+1,'no more answers after full negotiation');
  const obj=await a.put({kind:'media',track:'muxed',sequence:1,mediaStartMs:0,durationMs:2000,mime:'video/mp4',codecConfigId:'x',bytes:Uint8Array.of(1,2,3)});
  assert.ok(a.announceLiveHave('b',obj));await wait();
  assert(received.some(([id,,m])=>id==='b'&&m.op==='HAVE'&&m.infoHash===obj.infoHash));
 }finally{a.close();b.close();globalThis.RTCPeerConnection=previous}
});
test('unconfirmed chat probes share one bounded reply budget and retain authorization',async t=>{
 const previous=globalThis.RTCPeerConnection,pcs=[],sent=[];let now=100,allowed=true;
 t.mock.method(Date,'now',()=>now);
 class Channel {
  constructor(label){Object.assign(this,{label,readyState:'open',ordered:true,maxRetransmits:null,maxPacketLifeTime:null,bufferedAmount:0})}
  send(s){if(s==='{"type":"edge-stream/1"}')sent.push(s)}
  close(){this.readyState='closed'}
 }
 class PC {
  channels=[];sctp={maxMessageSize:16384};
  constructor(){pcs.push(this)}
  createDataChannel(label){const c=new Channel(label);this.channels.push(c);return c}
  async createOffer(){return {type:'offer',sdp:'x'}}
  async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}
  close(){}
 }
 globalThis.RTCPeerConnection=PC;
 const a=createObjectPeerEngine({selfId:'a',roomId:'r',iceServers:[],sendSignal(){},onState(){},chatAllowed:()=>true,
  liveControl:{allowed:()=>allowed,onReady(){},onMessage(){}}},'muxed');
 try{
  await a.connect('b',true);
  const channels=pcs.at(-1).channels;for(const c of channels)c.onopen?.();
  const chat=channels.find(c=>c.label.endsWith('room-chat-1'));
  const probe=async()=>{chat.onmessage({data:'{"type":"edge-stream/1"}'});await wait()};
  await probe();await probe();assert.equal(sent.length,2);
  now+=1200;allowed=false;await probe();assert.equal(sent.length,2);
  now+=1200;allowed=true;
  for(let i=0;i<9;i++){await probe();now+=1200}
  assert.equal(sent.length,5);
  a.close();await probe();assert.equal(sent.length,5);
 }finally{a.close();globalThis.RTCPeerConnection=previous}
});

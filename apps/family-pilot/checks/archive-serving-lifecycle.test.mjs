import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { build } from 'esbuild';
import Module from 'node:module';
globalThis.crypto ??= webcrypto;
const fakeWire=`export default class Wire {constructor(){this.events={};this.destroyed=false;globalThis.__servingWires.push(this)}on(k,f){this.events[k]=f;return this}handshake(){}destroy(){this.destroyed=true}}`;
const built=await build({stdin:{contents:"export * from './src/peer-engine';export * from './src/audio-archive-room';export * from './src/shared-send-arbiter'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'wire',setup(b){b.onResolve({filter:/^bittorrent-protocol$/},()=>({path:'wire',namespace:'fake'}));b.onLoad({filter:/.*/,namespace:'fake'},()=>({contents:fakeWire,loader:'js'}));}}]});
const mod=new Module(process.cwd()+'/archive-serving.cjs');mod.filename=process.cwd()+'/archive-serving.cjs';mod.paths=Module._nodeModulePaths(process.cwd());mod._compile(built.outputFiles[0].text,mod.filename);
const {createObjectPeerEngine,createArchiveWorkBudget}=mod.exports;
const tick=()=>new Promise(r=>setTimeout(r,0));
test('evicted idle serving wires remain charged until queued work settles; active limit stays two',async()=>{
  globalThis.__servingWires=[];const pcs=[],controls=[],budget=createArchiveWorkBudget();let active=0,releasePending;const gate=new Promise(r=>releasePending=r);const grants=new Map();
  globalThis.RTCPeerConnection=class {constructor(){this.signalingState='stable';this.channels=[];this.sctp={maxMessageSize:16384};pcs.push(this)}createDataChannel(label){const ch={label,readyState:'open',bufferedAmount:0,send(){},close(){this.readyState='closed'}};this.channels.push(ch);return ch}async createOffer(){return {type:'offer',sdp:'x'}}async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}close(){}};
  const sharedSender={register(ch,peer){return {trySend(raw,current){if(!current())return false;controls.push({peer,raw});return true},send(data,current){return peer==='b'?gate:Promise.resolve()},close(){}}}};
  const engine=createObjectPeerEngine({selfId:'a',roomId:'r',iceServers:[],sharedSender,dataSendClass:'optional',maxObjectBytes:512*1024,maxCacheBytes:1024*1024,sendSignal(){},onState(){},captureServe:(hash,peer)=>grants.get(peer)},'audio','archive-');
  async function open(peer,d,g=1){const pc=pcs[['b','c','d'].indexOf(peer)];pc.channels.find(x=>x.label==='archive-control').onmessage({data:JSON.stringify({op:'OPEN',slot:1,g,hash:d.infoHash})});await tick();await tick();}
  function grant(peer){const ticket=budget.reserve(512*1024);let allowed=true;const value={current:()=>allowed,accepts:()=>true,acquire:()=>{if(!allowed||active>=2)return null;const hold=ticket.retain();if(!hold)return null;active++;let live=true;return ()=>{if(live){live=false;active--;hold()}}}};grants.set(peer,value);return {ticket,revoke(){allowed=false}};}
  try{
    for(const peer of ['b','c','d'])await engine.connect(peer,true);
    const put=n=>engine.put({kind:'media',track:'audio',sequence:n,mediaStartMs:n,durationMs:1,mime:'audio/mp4',codecConfigId:'x',bytes:new Uint8Array(512*1024).fill(n)});
    const one=await put(1),g1=grant('b');await open('b',one);const w1=globalThis.__servingWires[0];assert.ok(w1&&!w1.destroyed);
    w1.events.data(new Uint8Array(1000));await tick();engine.drop(one.infoHash);assert.equal(engine.peek(one.infoHash),false);
    const two=await put(2),g2=grant('c');await open('c',two);assert.equal(active,2);
    g1.revoke();engine.revokeServe('b',one.infoHash);g1.ticket.release();assert.equal(w1.destroyed,true);assert.equal(active,2);assert.equal(budget.usage().objectBytes,3*1024*1024);
    let callback;w1.events.request(0,0,1,(err,bytes)=>callback={err,bytes});assert.match(callback.err.message,/revoked/);
    const three=await put(3),g3=grant('d');await open('d',three);assert.equal(globalThis.__servingWires.length,2);assert.ok(controls.some(x=>x.peer==='d'&&JSON.parse(x.raw).op==='OPEN_FAIL'));
    releasePending();await tick();assert.equal(active,1);assert.equal(budget.usage().objectBytes,3*1024*1024);
    await open('d',three,2);assert.equal(globalThis.__servingWires.length,3);assert.equal(active,2);
    engine.revokeServe('c',two.infoHash);g2.ticket.release();engine.revokeServe('d',three.infoHash);g3.ticket.release();await tick();
    assert.equal(active,0);assert.equal(budget.usage().objectBytes,0);
  }finally{releasePending();engine.close()}
});
test('release after both FINs preserves the link while a final acknowledgment is in flight',async()=>{
  globalThis.__servingWires=[];let pc;
  globalThis.RTCPeerConnection=class{constructor(){pc=this;this.channels=[];this.signalingState='stable';this.sctp={maxMessageSize:16384}}createDataChannel(label){const c={label,readyState:'open',bufferedAmount:0,send(){},close(){this.readyState='closed'}};this.channels.push(c);return c}async createOffer(){return {type:'offer',sdp:'x'}}async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}close(){this.closed=true}};
  const e=createObjectPeerEngine({selfId:'a',roomId:'r',iceServers:[],sendSignal(){},onState(){},captureServe:()=>({current:()=>true,accepts:()=>true,acquire:()=>()=>{}})},'audio','archive-');
  try{await e.connect('b',true);const d=await e.put({kind:'media',track:'audio',sequence:1,mediaStartMs:0,durationMs:1,mime:'audio/mp4',codecConfigId:'x',bytes:new Uint8Array([1,2,3])});
   const control=pc.channels.find(x=>x.label==='archive-control'),slot=pc.channels.find(x=>x.label==='archive-slot-1');
   control.onmessage({data:JSON.stringify({op:'OPEN',slot:1,g:1,hash:d.infoHash})});await tick();await tick();
   const fin=new Uint8Array(5);new DataView(fin.buffer).setUint32(0,1);fin[4]=1;slot.onmessage({data:fin.buffer});await tick();await tick();
   e.revokeServe('b',d.infoHash);assert.equal(pc.closed,undefined);assert.equal(globalThis.__servingWires[0].destroyed,true);
   control.onmessage({data:JSON.stringify({op:'CLOSE_ACK',slot:1,g:1})});await tick();assert.equal(pc.closed,undefined);
   control.onmessage({data:JSON.stringify({op:'OPEN',slot:1,g:2,hash:d.infoHash})});await tick();await tick();assert.equal(globalThis.__servingWires.length,2);assert.equal(pc.closed,undefined);
  }finally{e.close()}
});
test('revocation removes a real arbiter queued frame while essential work proceeds',async()=>{
  globalThis.__servingWires=[];let pc;const out=[],budget=createArchiveWorkBudget(),sender=mod.exports.createSharedSendArbiter?.();
  assert.ok(sender);const blocker={readyState:'open',bufferedAmount:0,send(){}};
  const held=sender.register(blocker,'b','essential'),live=sender.register({readyState:'open',bufferedAmount:0,send(){out.push('live')}},'b','essential');
  globalThis.RTCPeerConnection=class{constructor(){pc=this;this.channels=[];this.signalingState='stable';this.sctp={maxMessageSize:16384}}createDataChannel(label){const c={label,readyState:'open',bufferedAmount:0,send(payload){if(typeof payload!=='string')out.push('archive')},close(){this.readyState='closed'}};this.channels.push(c);return c}async createOffer(){return {type:'offer',sdp:'x'}}async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}close(){}};
  const ticket=budget.reserve(512*1024);let valid=true,active=0;
  const e=createObjectPeerEngine({selfId:'a',roomId:'r',iceServers:[],sharedSender:sender,dataSendClass:'essential',maxObjectBytes:512*1024,sendSignal(){},onState(){},captureServe:()=>({current:()=>valid,accepts:()=>true,acquire:()=>{const hold=ticket.retain();active++;return()=>{active--;hold()}}})},'audio','archive-');
  try{await e.connect('b',true);const d=await e.put({kind:'media',track:'audio',sequence:1,mediaStartMs:0,durationMs:1,mime:'audio/mp4',codecConfigId:'x',bytes:new Uint8Array(512*1024)});
   pc.channels[0].onmessage({data:JSON.stringify({op:'OPEN',slot:1,g:1,hash:d.infoHash})});await tick();await tick();
   assert.equal(globalThis.__servingWires.length,1);assert.equal(active,1);
   blocker.bufferedAmount=65536;globalThis.__servingWires[0].events.data(new Uint8Array(1024));await tick();
   const sound=live.send(new Uint8Array([9]),()=>true);valid=false;e.revokeServe('b',d.infoHash);ticket.release();
   await tick();assert.equal(active,0);assert.equal(budget.usage().objectBytes,0);
   blocker.bufferedAmount=0;await sound;assert.deepEqual(out,['live']);
  }finally{ticket.release();held.close();live.close();e.close();sender.close()}
});
test('saved-position sound repair receives service ahead of queued post video',async()=>{
 globalThis.__servingWires=[];let pc;const out=[],sender=mod.exports.createSharedSendArbiter(),block={readyState:'open',bufferedAmount:0,send(){}};
 const held=sender.register(block,'b','essential'),video=sender.register({readyState:'open',bufferedAmount:0,send(){out.push(['video',1])}},'b','optional'),live=sender.register({readyState:'open',bufferedAmount:0,send(){out.push(['live',1])}},'b','essential');
 globalThis.RTCPeerConnection=class{constructor(){pc=this;this.channels=[];this.signalingState='stable';this.sctp={maxMessageSize:16384}}createDataChannel(label){const c={label,readyState:'open',bufferedAmount:0,send(payload){if(typeof payload!=='string')out.push(['archive',payload.length])},close(){this.readyState='closed'}};this.channels.push(c);return c}async createOffer(){return {type:'offer',sdp:'x'}}async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}close(){}};
 let valid=true;const e=createObjectPeerEngine({selfId:'a',roomId:'r',iceServers:[],sharedSender:sender,dataSendClass:'playback-repair',maxObjectBytes:512*1024,sendSignal(){},onState(){},captureServe:()=>({current:()=>valid,accepts:()=>true,acquire:()=>()=>{}})},'audio','archive-');
 try{await e.connect('b',true);const d=await e.put({kind:'media',track:'audio',sequence:1,mediaStartMs:0,durationMs:1,mime:'audio/mp4',codecConfigId:'x',bytes:new Uint8Array(2000)});pc.channels.find(c=>c.label==='archive-control').onmessage({data:JSON.stringify({op:'OPEN',slot:1,g:1,hash:d.infoHash})});await tick();await tick();assert.equal(globalThis.__servingWires.length,1);
 block.bufferedAmount=65536;const picture=video.send(new Uint8Array([1]),()=>true);globalThis.__servingWires[0].events.data(new Uint8Array(2000));await tick();const sound=live.send(new Uint8Array([1]),()=>true);block.bufferedAmount=0;await Promise.all([picture,sound]);await new Promise(r=>setTimeout(r,50));assert.ok(out.findIndex(x=>x[0]==='archive')>=0);assert.ok(out.findIndex(x=>x[0]==='archive')<out.findIndex(x=>x[0]==='video'));assert.ok(out.findIndex(x=>x[0]==='live')<out.findIndex(x=>x[0]==='video'));assert.ok(out.filter(x=>x[0]==='archive').every(x=>x[1]<=1024));
 }finally{valid=false;held.close();video.close();live.close();e.close();sender.close()}
});

test('ending live service discards a queued piece and reuses its slot for a kept object', async () => {
  const original = globalThis.RTCPeerConnection;
  globalThis.__servingWires = [];
  const channels = new Map(), controls = [], sent = [], priorities = [];
  let retrySend, liveHash, ended = false, closed = false;
  globalThis.RTCPeerConnection = class {
    signalingState = 'stable';
    createDataChannel(label) {
      const channel = {label, readyState: 'open', bufferedAmount: 0, close() {this.readyState='closed';}};
      channels.set(label, channel);
      return channel;
    }
    async createOffer() { return {type:'offer',sdp:'x'}; }
    async setLocalDescription(d) { this.localDescription = {...d,toJSON:()=>d}; }
    close() { closed = true; }
  };
  const sender = {register() { return {
    trySend(raw, current) { if (!current()) return false; controls.push(JSON.parse(raw)); return true; },
    send(data, current, priority) {
      priorities.push(priority);
      if (data[4] !== 0) { assert(current()); sent.push(data[4]); return Promise.resolve(); }
      return new Promise((resolve,reject) => { retrySend = () => {
        if (current()) { sent.push(0); resolve(); } else reject(new mod.exports.SenderWriteStale());
      }; });
    }, close() {}
  }; }};
  const engine = createObjectPeerEngine({selfId:'a', roomId:'room', iceServers:[], sharedSender:sender,
    preferUploadObject:()=>true, canServeHash:hash=>hash!==liveHash||!ended, liveControl:{allowed:()=>true, isStreamHash:hash=>hash===liveHash&&!ended,
      onReady(){}, onMessage(){}}, sendSignal(){}, onState(){}}, 'muxed');
  const control = (message) => channels.get('control').onmessage({data:JSON.stringify(message)});
  const put = (n) => engine.put({kind:'media',track:'muxed',sequence:n,mediaStartMs:n,durationMs:1,
    mime:'video/mp4',codecConfigId:'x',bytes:new Uint8Array(2000).fill(n)});
  try {
    await engine.connect('b',true);
    liveHash = (await put(1)).infoHash;
    const kept = await put(2);
    control({op:'OPEN',slot:1,g:1,hash:liveHash});
    await tick(); await tick();
    const wire = globalThis.__servingWires[0];
    assert(controls.some(m=>m.op==='OPEN_ACK'&&m.g===1));
    wire.events.data(new Uint8Array(900));
    await tick(); assert.equal(typeof retrySend,'function');
    assert.deepEqual(priorities,['realtime'],'the admitted live object uses the live slot priority');
    ended = true; engine.endLiveServing?.();
    retrySend();
    const fin = Uint8Array.of(0,0,0,1,1);
    channels.get('slot-1').onmessage({data:fin.buffer});
    await tick(); await tick();
    assert.deepEqual(sent,[1],'the revoked payload was discarded and the FIN was sent');
    control({op:'CLOSE_ACK',slot:1,g:1});
    await tick();
    assert.equal(wire.destroyed,true);
    assert.equal(closed,false);
    control({op:'OPEN',slot:1,g:2,hash:kept.infoHash}); await tick(); await tick();
    assert(controls.some(m=>m.op==='OPEN_ACK'&&m.g===2));
    globalThis.__servingWires[1].events.data(new Uint8Array(900));
    await tick(); retrySend(); await tick();
    assert.deepEqual(priorities,['realtime','realtime',true],'FIN drains promptly and the preferred post uses ordinary object bandwidth');
    assert.equal(closed,false);
  } finally { engine.close(); globalThis.RTCPeerConnection=original; delete globalThis.__servingWires; }
});

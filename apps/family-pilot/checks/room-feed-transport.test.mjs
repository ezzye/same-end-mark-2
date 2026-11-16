import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import Module from 'node:module';
import {webcrypto} from 'node:crypto';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const {outputFiles}=await build({stdin:{contents:"export {createPeerEngine} from './src/peer-engine';export {createPeerEngineV2} from './src/peer-engine-v2';",resolveDir:process.cwd(),sourcefile:'entry.ts',loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/feed-transport.cjs');mod.filename=process.cwd()+'/feed-transport.cjs';mod.paths=Module._nodeModulePaths(process.cwd());mod._compile(outputFiles[0].text,mod.filename);
for(const version of ['v1','v2'])test(`${version} chat isolation, flood, backpressure and replacement`,async()=>{
 const pcs=[],states=[],messages=[];
 class PC {constructor(){this.signalingState='stable';this.connectionState='new';this.channels=[];pcs.push(this)} createDataChannel(label){const c={label,ordered:true,maxRetransmits:null,maxPacketLifeTime:null,readyState:'open',bufferedAmount:0,send(){},close(){this.readyState='closed';this.onclose?.()}};this.channels.push(c);return c}async createOffer(){return {type:'offer',sdp:'x'}}async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}close(){this.closed=true}}
 globalThis.RTCPeerConnection=PC;const options={selfId:'a',roomId:'r',iceServers:[],sendSignal(){},onState(){},chatAllowed:()=>true,onChatState:(...x)=>states.push(x),onChatMessage:(...x)=>messages.push(x)};
 const e=version==='v1'?mod.exports.createPeerEngine(options):mod.exports.createPeerEngineV2(options);await e.connect('b',true);
 const media={kind:'media',track:'muxed',sequence:1,mediaStartMs:0,durationMs:1,mime:'video/mp4',codecConfigId:'x',bytes:new Uint8Array([1,2,3]),...(version==='v2'?{startTicks:0,durationTicks:1}:{})};const descriptor=await e.put(media);
 const pc=pcs[0],chat=pc.channels.find(c=>c.label.endsWith('room-chat-1'));assert(chat);assert.equal(pcs.length,version==='v1'?1:2);if(version==='v2')assert(!pcs[1].channels.some(c=>c.label.endsWith('room-chat-1')));
 chat.onopen();const Encoder=globalThis.TextEncoder;globalThis.TextEncoder=class{encode(){throw Error('unexpected allocation')}};try{assert.equal(e.sendChat('b','x'.repeat(4097)),false)}finally{globalThis.TextEncoder=Encoder}assert.equal(e.sendChat('b','hello'),true);chat.bufferedAmount=20000;assert.equal(e.sendChat('b','hello'),false);chat.bufferedAmount=16384;assert.equal(e.sendChat('b','x'),false);chat.bufferedAmount=16380;assert.equal(e.sendChat('b','hello'),false);assert.equal(e.sendChat('b','1234'),true);chat.bufferedAmount=16380;assert.equal(e.sendChat('b','😀'),true);assert.equal(e.sendChat('b','😀x'),false);chat.bufferedAmount=0;
 const oldPerformance=globalThis.performance;
 globalThis.performance={now:()=>0};
 try {
  chat.onmessage({data:'hello'});
  assert.equal(messages.length,1);
  for(let i=1;i<32;i++)chat.onmessage({data:'x'});
  assert.equal(messages.length,32);
  // A delayed batch can fill the bounded backlog without closing its media path.
  for(let i=0;i<128;i++)chat.onmessage({data:'x'});
  assert.equal(messages.length,32);
  assert.equal(chat.readyState,'open');
  chat.onmessage({data:'x'});
  assert.equal(chat.readyState,'closed');
 } finally {globalThis.performance=oldPerformance}
 assert.equal(pc.closed,undefined);assert.deepEqual(await e.fetch(descriptor,[]),new Uint8Array([1,2,3]));
 e.closePeer('b');await e.connect('b',true);const replacement=pcs[version==='v1'?1:2];chat.onerror?.();assert.equal(replacement.closed,undefined);e.close();
});
test('unsolicited chat is closed without closing media',async()=>{
 const pcs=[];class PC{constructor(){this.signalingState='stable';this.channels=[];pcs.push(this)}createDataChannel(label){const c={label,close(){}};this.channels.push(c);return c}async createOffer(){return {type:'offer',sdp:'x'}}async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}close(){this.closed=true}}
 globalThis.RTCPeerConnection=PC;const e=mod.exports.createPeerEngine({selfId:'a',roomId:'r',iceServers:[],sendSignal(){},onState(){}});await e.connect('b',true);let closed=false;pcs[0].ondatachannel({channel:{label:'room-chat-1',ordered:true,maxRetransmits:null,maxPacketLifeTime:null,close(){closed=true}}});assert(closed);assert.equal(pcs[0].closed,undefined);e.close();
});

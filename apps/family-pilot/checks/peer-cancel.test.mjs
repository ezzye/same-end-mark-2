import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import Module from 'node:module';
import {webcrypto} from 'node:crypto';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const out=await build({entryPoints:['src/peer-engine.ts'],bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/peer-cancel-bundle.cjs');mod.filename=process.cwd()+'/peer-cancel-bundle.cjs';mod.paths=Module._nodeModulePaths(process.cwd());mod._compile(out.outputFiles[0].text,mod.filename);
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let i=0;i<200;i++){if(fn())return;await pause(5)}throw Error('fixture timeout')}
async function fixture(){
 const pcs=[],received=[];let heldAck,onRequest;
 class Channel{constructor(label){this.label=label;this.readyState='open';this.bufferedAmount=0;this.ordered=true;this.maxRetransmits=null;this.maxPacketLifeTime=null;this.sent=[]}
  send(data){this.sent.push(data);if(this.label==='slot-0' && this.requester && data instanceof Uint8Array && data[4]===0 && data[9]===6)onRequest?.();if(typeof data==='string'&&this.label==='control'&&JSON.parse(data).op==='OPEN_ACK'&&!heldAck){heldAck=()=>this.peer.onmessage?.({data});return}queueMicrotask(()=>this.peer.onmessage?.({data:typeof data==='string'?data:data.slice().buffer}))}
  close(){this.readyState='closed'} }
 class PC{constructor(){this.channels=[];this.signalingState='stable';this.sctp={maxMessageSize:16384};this.closed=false;pcs.push(this)}createDataChannel(label){const c=new Channel(label);this.channels.push(c);return c}async createOffer(){return {type:'offer',sdp:'x'}}async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}close(){this.closed=true}}
 globalThis.RTCPeerConnection=PC;
 const opts=id=>({selfId:id,roomId:'room',iceServers:[],sendSignal(){},onState(){},chatAllowed:()=>true,onChatMessage:(_id,m)=>received.push(m)});
 const reader=mod.exports.createPeerEngine(opts('a')),writer=mod.exports.createPeerEngine(opts('b'));
 await writer.connect('a',false);await reader.connect('b',true);
 for(const c of pcs[1].channels){c.requester=true;const remote=new Channel(c.label);c.peer=remote;remote.peer=c;pcs[0].channels.push(remote);pcs[0].ondatachannel({channel:remote})}
 const bytes=new Uint8Array(50000).map((_,i)=>i%251);
 const d=await writer.put({kind:'media',track:'muxed',sequence:1,mediaStartMs:0,durationMs:1,mime:'video/mp4',codecConfigId:'x',bytes});
 return {reader,writer,pcs,d,bytes,received,ack:()=>heldAck?.(),hasAck:()=>!!heldAck,onRequest:fn=>{onRequest=fn},close(){reader.close();writer.close()}};
}
test('cancel before OPEN_ACK drains FIN, preserves chat, and permits a verified next generation',async()=>{
 const f=await fixture();try{const ac=new AbortController(),pending=f.reader.fetch(f.d,['b'],ac.signal);pending.catch(()=>{});await until(f.hasAck);ac.abort();await pause(30);const slot=f.pcs[1].channels.find(c=>c.label==='slot-0');assert.equal(slot.sent.length,0,'FIN must wait for OPEN_ACK');f.ack();await assert.rejects(pending,e=>e.name==='AbortError');assert.equal(f.reader.has(f.d.infoHash),false);assert.equal(f.pcs[1].closed,false);assert.equal(f.reader.sendChat('b','still here'),true);await until(()=>f.received.includes('still here'));const fetched=await f.reader.fetch(f.d,['b']);assert.deepEqual(fetched,f.bytes);assert.equal(f.reader.stats().objectsVerified,1)}finally{f.close()}
});
test('cancel cleanup deadline closes an unresponsive peer',async()=>{
 const f=await fixture(),native=setTimeout;globalThis.setTimeout=(fn,ms,...args)=>native(fn,ms===12000?30:ms,...args);try{const ac=new AbortController(),pending=f.reader.fetch(f.d,['b'],ac.signal);pending.catch(()=>{});await until(f.hasAck);ac.abort();await assert.rejects(pending,e=>e.name==='AbortError');assert.equal(f.pcs[1].closed,true);assert.equal(f.reader.has(f.d.infoHash),false)}finally{globalThis.setTimeout=native;f.close()}
});

test('cancel with a piece request in flight drains it and leaves chat usable',async()=>{
 const f=await fixture();try{const ac=new AbortController();let requested=false;f.onRequest(()=>{requested=true;ac.abort()});const pending=f.reader.fetch(f.d,['b'],ac.signal);pending.catch(()=>{});await until(f.hasAck);f.ack();await assert.rejects(pending,e=>e.name==='AbortError');assert.equal(requested,true);assert.equal(f.reader.has(f.d.infoHash),false);assert.equal(f.pcs[1].closed,false);assert.equal(f.reader.sendChat('b','after piece'),true);await until(()=>f.received.includes('after piece'))}finally{f.close()}
});

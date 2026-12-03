import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';import Module from 'node:module';
const fakeWire=`export default class Wire {constructor(){globalThis.__serveWire=this;this.events={}}on(name,fn){this.events[name]=fn;return this}handshake(){}destroy(){} }`;
const built=await build({entryPoints:['src/peer-engine.ts'],bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'wire',setup(b){b.onResolve({filter:/^bittorrent-protocol$/},()=>({path:'wire',namespace:'fake'}));b.onLoad({filter:/.*/,namespace:'fake'},()=>({contents:fakeWire,loader:'js'}))}}]});const mod=new Module(process.cwd()+'/serve-revocation.cjs');mod.filename=process.cwd()+'/serve-revocation.cjs';mod.paths=Module._nodeModulePaths(process.cwd());mod._compile(built.outputFiles[0].text,mod.filename);const {createObjectPeerEngine}=mod.exports;
test('an opened transfer checks both serving permissions on each piece request',async()=>{let allowed=true,hashAllowed=true,pc;globalThis.RTCPeerConnection=class{constructor(){pc=this;this.signalingState='stable';this.channels=[];this.sctp={maxMessageSize:16384}}createDataChannel(label){const ch={label,readyState:'open',bufferedAmount:0,send(){},close(){}};this.channels.push(ch);return ch}async createOffer(){return {type:'offer',sdp:'x'}}async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}close(){this.closed=true}};const e=createObjectPeerEngine({selfId:'a',roomId:'r',iceServers:[],sendSignal(){},onState(){},canServe:()=>allowed,canServeHash:()=>hashAllowed},'audio');const d=await e.put({kind:'media',track:'audio',sequence:1,mediaStartMs:0,durationMs:1,mime:'audio/mp4',codecConfigId:'x',bytes:new Uint8Array([1,2,3])});await e.connect('b',true);pc.channels.find(c=>c.label==='control').onmessage({data:JSON.stringify({op:'OPEN',slot:1,g:1,hash:d.infoHash})});const request=globalThis.__serveWire.events.request;assert.ok(request);let result;request(0,0,3,(err,bytes)=>result={err,bytes});assert.deepEqual([...result.bytes],[1,2,3]);hashAllowed=false;request(0,0,3,(err,bytes)=>result={err,bytes});assert.match(result.err.message,/revoked/);assert.equal(result.bytes,undefined);hashAllowed=true;allowed=false;request(0,0,3,(err,bytes)=>result={err,bytes});assert.match(result.err.message,/revoked/);assert.equal(result.bytes,undefined);assert.equal(pc.closed,undefined);e.close()});

test('valid sub-piece reads and a clean close do not produce a full live upload observation',async()=>{
 let pc;
 globalThis.RTCPeerConnection=class{
  constructor(){pc=this;this.signalingState='stable';this.channels=[];this.sctp={maxMessageSize:16384}}
  createDataChannel(label){const ch={label,readyState:'open',bufferedAmount:0,sent:[],send(data){this.sent.push(data)},close(){}};this.channels.push(ch);return ch}
  async createOffer(){return {type:'offer',sdp:'x'}}
  async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}
  close(){}
 };
 const e=createObjectPeerEngine({selfId:'a',roomId:'r',iceServers:[],sendSignal(){},onState(){},
  liveControl:{isStreamHash:()=>true,allowed:()=>true,onReady(){},onMessage(){}}},'muxed');
 async function until(f){for(let i=0;i<100;i++){if(f())return;await new Promise(r=>setTimeout(r,2))}assert.fail('transfer did not finish')}
 try{
  const reports=[],bytes=new Uint8Array(256).map((_,i)=>i);
  e.observeLiveUploads((...args)=>reports.push(args));
  const d=await e.put({kind:'media',track:'muxed',sequence:1,mediaStartMs:0,durationMs:1000,mime:'video/mp4',codecConfigId:'x',bytes});
  await e.connect('b',true);
  const control=pc.channels.find(c=>c.label==='control'),slot=pc.channels.find(c=>c.label==='slot-1');
  const message=m=>control.onmessage({data:JSON.stringify(m)});
  message({op:'OPEN',slot:1,g:1,hash:d.infoHash});
  await until(()=>control.sent.some(x=>typeof x==='string'&&JSON.parse(x).op==='OPEN_ACK'));
  const request=globalThis.__serveWire.events.request;
  for(const offset of [0,128])request(0,offset,128,(err,data)=>{assert.equal(err,null);assert.deepEqual(data,bytes.slice(offset,offset+128));});
  const fin=new Uint8Array(5);new DataView(fin.buffer).setUint32(0,1);fin[4]=1;
  slot.onmessage({data:fin.buffer});await until(()=>slot.sent.some(x=>x[4]===1));
  message({op:'CLOSE_ACK',slot:1,g:1});await until(()=>e.stats().objectsServed===1);
  assert.deepEqual(reports,[]);
 }finally{e.close()}
});

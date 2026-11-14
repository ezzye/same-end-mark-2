import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import Module from 'node:module';
const {outputFiles}=await build({stdin:{contents:"export * from './src/ice-config'; export {createPeerEngine} from './src/peer-engine'; export {createPeerEngineV2} from './src/peer-engine-v2';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/ice-config-test.cjs');mod.filename=process.cwd()+'/ice-config-test.cjs';mod._compile(outputFiles[0].text,mod.filename);
const {createRoomIceConfig,registerIcePeer,unregisterIcePeer,currentIceServers}=mod.exports;
const stun={urls:'stun:example.org'}, old={urls:'turn:example.org',username:'old',credential:'secret'}, fresh={urls:'turn:example.org',username:'new',credential:'secret'};
test('renews room pool for existing and newly created peers without interrupting them',()=>{
 let now=1000,requests=0;const ice=createRoomIceConfig({iceServers:[stun,old],iceRefresh:true,iceStaticCount:1,iceExpiresAtMs:301000},()=>requests++,()=>now);
 const configs=[],pc={getConfiguration:()=>({iceTransportPolicy:'all'}),setConfiguration:c=>configs.push({...c,iceServers:[...c.iceServers]})};registerIcePeer(ice.pool,pc);
 assert.deepEqual(currentIceServers(ice.pool),[stun,old]);
 assert.equal(ice.receive({type:'ice-config',iceServers:[fresh],expiresAtMs:400000}),true);
 assert.deepEqual(configs[0],{iceTransportPolicy:'all',iceServers:[stun,fresh]});assert.deepEqual(currentIceServers(ice.pool),[stun,fresh]);
 assert.equal(ice.receive({type:'ice-config',iceServers:[old],expiresAtMs:350000}),true);assert.deepEqual(ice.pool,[stun,fresh]);
 now=401000;assert.deepEqual(currentIceServers(ice.pool),[stun]);assert.deepEqual(configs.at(-1).iceServers,[stun]);
 unregisterIcePeer(ice.pool,pc);const n=configs.length;ice.close();assert.equal(configs.length,n);assert.equal(requests,0);
});
test('unavailability retains unexpired relay, invalid messages rejected, legacy stays static',()=>{
 let now=1;const ice=createRoomIceConfig({iceServers:[stun,old],iceRefresh:true,iceStaticCount:1,iceExpiresAtMs:10000},()=>{},()=>now);
 assert(ice.receive({type:'ice-config',iceServers:[]}));assert.deepEqual(ice.pool,[stun,old]);
 assert.equal(ice.receive({type:'ice-config',iceServers:[fresh],expiresAtMs:0}),false);
 assert.equal(ice.receive({type:'ice-config',iceServers:[],extra:true}),false);
 now=10001;assert(ice.receive({type:'ice-config',iceServers:[]}));assert.deepEqual(ice.pool,[stun]);ice.close();
 const legacy=createRoomIceConfig({iceServers:[stun]},()=>{throw Error('should not request')});assert.equal(legacy.receive({type:'ice-config',iceServers:[]}),false);legacy.close();
 assert.throws(()=>createRoomIceConfig({iceServers:[stun,old],iceRefresh:true,iceStaticCount:1},()=>{}));
});
test('expired welcome preserves direct access and strips old credentials on first use',()=>{
 const ice=createRoomIceConfig({iceServers:[stun,old],iceRefresh:true,iceStaticCount:1,iceExpiresAtMs:100},()=>{},()=>200);
 assert.deepEqual(currentIceServers(ice.pool),[stun]);ice.close();
});

test('all engine lanes receive refreshed config and new peers use it',async()=>{
 const prior=globalThis.RTCPeerConnection, pcs=[];
 class PC { constructor(config){this.config={...config,iceServers:[...config.iceServers]};this.signalingState='stable';pcs.push(this)} getConfiguration(){return this.config} setConfiguration(c){this.config={...c,iceServers:[...c.iceServers]}} createDataChannel(label){return {label,close(){},readyState:'connecting'}} async createOffer(){return {type:'offer',sdp:'v=0'}} async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}} close(){} }
 globalThis.RTCPeerConnection=PC;const ice=createRoomIceConfig({iceServers:[stun,old],iceRefresh:true,iceStaticCount:1,iceExpiresAtMs:Date.now()+300000},()=>{});
 const opts={selfId:'a',roomId:'r',iceServers:ice.pool,sendSignal(){},onState(){}};const engines=[mod.exports.createPeerEngine(opts),mod.exports.createPeerEngineV2(opts)];
 try {for(const e of engines)await e.connect('b',true);assert.equal(pcs.length,3);assert(pcs.every(pc=>pc.config.iceServers[1].username==='old'));
  assert(ice.receive({type:'ice-config',iceServers:[fresh],expiresAtMs:Date.now()+400000}));assert(pcs.every(pc=>pc.config.iceServers[1].username==='new'));await engines[0].connect('c',true);assert.equal(pcs.at(-1).config.iceServers[1].username,'new');
 } finally {for(const e of engines)e.close();ice.close();globalThis.RTCPeerConnection=prior}
});
test('expired lease refreshes before gathering, and peer removal fences delayed work',async()=>{
 let now=1000,requests=0;const previous=globalThis.RTCPeerConnection,pcs=[];
 class PC { constructor(config){this.config=config;this.signalingState='stable';pcs.push(this)} createDataChannel(label){return {label,close(){},readyState:'connecting'}} async createOffer(){return {type:'offer',sdp:'v=0'}} async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}} close(){} }
 globalThis.RTCPeerConnection=PC;
 const ice=createRoomIceConfig({iceServers:[stun,old],iceRefresh:true,iceStaticCount:1,iceExpiresAtMs:2000},()=>requests++,()=>now);
 const engine=mod.exports.createPeerEngine({selfId:'a',roomId:'r',iceServers:ice.pool,sendSignal(){},onState(){}});
 try {now=3000;const dropped=engine.connect('b',true);assert.equal(requests,1);assert.equal(pcs.length,0);engine.closePeer('b');
  const freshConnect=engine.connect('c',true);assert(ice.receive({type:'ice-config',iceServers:[fresh],expiresAtMs:100000}));await Promise.all([dropped,freshConnect]);assert.equal(pcs.length,1);assert.equal(pcs[0].config.iceServers[1].username,'new');
 }finally{engine.close();ice.close();globalThis.RTCPeerConnection=previous}
});

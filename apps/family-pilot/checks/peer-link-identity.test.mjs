import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import Module from 'node:module';
import {webcrypto} from 'node:crypto';
const {outputFiles}=await build({stdin:{contents:"export {createPeerEngine} from './src/peer-engine'; export {createPeerEngineV2} from './src/peer-engine-v2';",resolveDir:process.cwd(),sourcefile:'peer-link-test-entry.ts',loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/peer-link-test-bundle.cjs');mod.filename=process.cwd()+'/peer-link-test-bundle.cjs';mod.paths=Module._nodeModulePaths(process.cwd());mod._compile(outputFiles[0].text,mod.filename);const {createPeerEngine,createPeerEngineV2}=mod.exports;
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const defer=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
for(const version of ['v1','v2'])test(`${version}: old offer and channel callbacks cannot close replacement`,async()=>{
 const pcs=[],signals=[],states=[];
 class FakePC{constructor(){this.number=pcs.length;this.signalingState='stable';this.connectionState='new';this.closed=false;this.channels=[];this.offer=defer();pcs.push(this)}createDataChannel(label){const ch={label,readyState:'open',bufferedAmount:0,send(){},close(){this.readyState='closed'}};this.channels.push(ch);return ch}createOffer(){return this.offer.promise}async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}close(){this.closed=true}}
 globalThis.RTCPeerConnection=FakePC;
 const options={selfId:'a',roomId:'room',iceServers:[],sendSignal:(...x)=>signals.push(x),onState:(...x)=>states.push(x)},engine=version==='v1'?createPeerEngine(options):createPeerEngineV2(options),per=version==='v1'?1:2;
 const input={kind:'media',track:'muxed',sequence:1,mediaStartMs:0,durationMs:1,mime:'video/mp4',codecConfigId:'c',bytes:new Uint8Array([1,2,3]),...(version==='v2'?{startTicks:0,durationTicks:1}:{})};
 const descriptor=await engine.put(input);const first=engine.connect('b',true);first.catch(()=>{});assert.equal(pcs.length,per);engine.closePeer('b');const second=engine.connect('b',true);assert.equal(pcs.length,2*per);for(const pc of pcs.slice(per))pc.offer.resolve({type:'offer',sdp:'replacement'});await second;
 const stateCount=states.length,signalCount=signals.length;for(const pc of pcs.slice(0,per)){pc.offer.reject(Error('old offer rejected'));const [control,slot]=pc.channels;control.onopen?.();control.onmessage?.({data:'invalid JSON'});control.onerror?.();control.onclose?.();slot.onmessage?.({data:new ArrayBuffer(1)});slot.onerror?.();slot.onclose?.();pc.ondatachannel?.({channel:{label:'bad',close(){}}});pc.connectionState='failed';pc.onconnectionstatechange?.();pc.onicecandidate?.({candidate:{toJSON:()=>({candidate:'late'})}});}
 await assert.rejects(first,/old offer rejected/);await new Promise(r=>setTimeout(r,0));assert(pcs.slice(per).every(pc=>!pc.closed));assert.equal(states.length,stateCount);assert.equal(signals.length,signalCount);assert.equal(engine.stats().activePC,per);assert(engine.has(descriptor.infoHash,...(version==='v2'?['muxed']:[])));assert.deepEqual(await engine.fetch(descriptor,[]),new Uint8Array([1,2,3]));
 pcs[per].channels[0].onerror();assert.equal(pcs[per].closed,true,'current-link failure must close current link');assert.equal(engine.stats().activePC,per-1);engine.closePeer('b');assert.equal(engine.stats().activePC,0);engine.close();assert.equal(engine.stats().cacheBytes,0);
});
for(const version of ['v1','v2'])test(`${version}: delayed signalling rejection preserves replacement`,async()=>{
 const pcs=[],remote=defer();class FakePC{constructor(){this.signalingState='stable';this.closed=false;this.channels=[];pcs.push(this)}createDataChannel(label){const ch={label,readyState:'open',bufferedAmount:0,close(){}};this.channels.push(ch);return ch}setRemoteDescription(){return remote.promise}async createOffer(){return {type:'offer',sdp:'replacement'}}async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}close(){this.closed=true}}
 globalThis.RTCPeerConnection=FakePC;const opts={selfId:'a',roomId:'room',iceServers:[],sendSignal(){},onState(){}},engine=version==='v1'?createPeerEngine(opts):createPeerEngineV2(opts),per=version==='v1'?1:2;
 const signal={description:{type:'offer',sdp:'old'}},old=engine.handleSignal('b',version==='v1'?signal:{track:'audio',signal});old.catch(()=>{});await new Promise(r=>setImmediate(r));assert.equal(pcs.length,1);engine.closePeer('b');await engine.connect('b',true);assert.equal(pcs.length,1+per);remote.reject(Error('late signal rejection'));await assert.rejects(old,/late signal rejection/);assert(pcs.slice(1).every(pc=>!pc.closed));assert.equal(engine.stats().activePC,per);engine.close();
});

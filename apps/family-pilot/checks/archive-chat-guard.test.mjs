import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import Module from 'node:module';
const built = await build({ stdin: { contents: "export {createPeerEngine} from './src/peer-engine';export {createPeerEngineV2} from './src/peer-engine-v2'", resolveDir: process.cwd(), loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', write: false });
const mod = new Module(process.cwd() + '/archive-chat-guard.cjs'); mod.filename = process.cwd() + '/archive-chat-guard.cjs'; mod.paths = Module._nodeModulePaths(process.cwd()); mod._compile(built.outputFiles[0].text, mod.filename);
function fixture(version, queued) {
  const pcs = [], sends = [], jobs = [];
  globalThis.RTCPeerConnection = class {
    constructor() { this.signalingState = 'stable'; this.channels = []; pcs.push(this); }
    createDataChannel(label) { const ch = { label, ordered:true, maxRetransmits:null, maxPacketLifeTime:null, readyState:'open', bufferedAmount:0, send: raw => sends.push(raw), close() { this.readyState='closed'; } }; this.channels.push(ch); return ch; }
    async createOffer() { return { type:'offer', sdp:'x' }; }
    async setLocalDescription(d) { this.localDescription={...d,toJSON:()=>d}; }
    close() {}
  };
  const sharedSender = queued ? { register(ch) { return { trySend(raw, current) { jobs.push({ch,raw,current}); return true; }, send:async()=>{}, close() {} }; } } : undefined;
  const options = { selfId:'a',roomId:'r',iceServers:[],sendSignal(){},onState(){},chatAllowed:()=>true,...(sharedSender?{sharedSender}:{}) };
  const engine = version==='v1' ? mod.exports.createPeerEngine(options) : mod.exports.createPeerEngineV2(options);
  return { engine, pcs, sends, jobs };
}
for (const version of ['v1','v2']) {
  test(`${version} queued guard is evaluated again at actual chat dispatch`, async () => {
    const f=fixture(version,true); await f.engine.connect('b',true); let allowed=true;
    assert.equal(f.engine.sendChat('b','archive',()=>allowed),true); assert.equal(f.jobs.length,1);
    allowed=false; const job=f.jobs[0]; if(job.current()) job.ch.send(job.raw);
    assert.deepEqual(f.sends,[]); assert.equal(f.pcs[0].channels.find(x=>x.label.endsWith('room-chat-1')).readyState,'open'); f.engine.close();
  });
  test(`${version} guard rejects errors, reentrant close and replacement`, async () => {
    for(const action of ['throw','close','replace']) {
      const f=fixture(version,false); await f.engine.connect('b',true); let acted=false;
      const current=()=>{ if(!acted){acted=true;if(action==='throw') throw Error('guard');if(action==='close') f.engine.close();if(action==='replace'){f.engine.closePeer('b');void f.engine.connect('b',true).catch(()=>{});}} return true; };
      assert.equal(f.engine.sendChat('b','archive',current),false); assert.deepEqual(f.sends,[]); f.engine.close();
    }
  });
  test(`${version} queued guard fails closed if it throws or replaces the link at dispatch`, async () => {
    for (const action of ['throw','close','replace']) {
      const f=fixture(version,true); await f.engine.connect('b',true); let calls=0;
      const current=()=>{ if(++calls>1){if(action==='throw')throw Error('guard');if(action==='close')f.engine.close();if(action==='replace'){f.engine.closePeer('b');void f.engine.connect('b',true).catch(()=>{});}} return true; };
      assert.equal(f.engine.sendChat('b','archive',current),true); const job=f.jobs[0];
      try { if(job.current())job.ch.send(job.raw); } catch { /* Same fail-closed behavior as the shared sender. */ }
      assert.deepEqual(f.sends,[]); f.engine.close();
    }
  });
  test(`${version} legacy two-argument send continues to work`, async () => {
    const f=fixture(version,false); await f.engine.connect('b',true); assert.equal(f.engine.sendChat('b','hello'),true); assert.deepEqual(f.sends,['hello']); f.engine.close();
  });
}

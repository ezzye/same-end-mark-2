import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const bundle = await build({entryPoints:['src/peer-engine-v2.ts','src/peer-engine.ts','src/signal-queue.ts'],bundle:true,write:false,format:'esm',platform:'node',outdir:'/tmp/ownership-bundle',plugins:[{name:'wire-stubs',setup(build){build.onResolve({filter:/^(bittorrent-protocol|bencode)$/},args=>({path:args.path,namespace:'stub'}));build.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:'export default class Stub {}',loader:'js'}));}}]});
async function moduleEnding(name) {
  const file = bundle.outputFiles.find(output => output.path.endsWith(`/${name}.js`));
  return import(`data:text/javascript;base64,${Buffer.from(file.contents).toString('base64')}`);
}
const {createPeerEngine} = await moduleEnding('peer-engine');
const {createPeerEngineV2} = await moduleEnding('peer-engine-v2');
const {createSignalQueue} = await moduleEnding('signal-queue');

class FakePC {
  static instances = [];
  constructor() { this.signalingState='stable'; this.connectionState='new'; this.candidates=[]; this.nextUfrag='first'; FakePC.instances.push(this); }
  createDataChannel(label) { return {label,readyState:'open',close(){},send(){}}; }
  async createOffer() { if(this.offerOverride)return this.offerOverride(); return {type:'offer',sdp:`v=0\r\na=ice-ufrag:${this.nextUfrag}\r\n`}; }
  async createAnswer() { return {type:'answer',sdp:`v=0\r\na=ice-ufrag:${this.nextUfrag}\r\n`}; }
  async setLocalDescription(value) {
    this.signalingState = value.type === 'offer' ? 'have-local-offer' : 'stable';
    this.localDescription = {...value, toJSON:()=>value};
  }
  async setRemoteDescription(value) { this.remoteDescription=value; this.signalingState='stable'; }
  async addIceCandidate(value) { this.candidates.push(value); }
  close() { this.closed=true; }
  ice(name,ufrag) { this.onicecandidate?.({candidate:{usernameFragment:ufrag,toJSON:()=>({candidate:name,usernameFragment:ufrag})}}); }
  fail() { this.connectionState='failed'; this.onconnectionstatechange?.(); }
}
globalThis.RTCPeerConnection = FakePC;

function harness(factory=createPeerEngine, selfId='a') {
  FakePC.instances=[];
  let time=0, nextId=0;
  const timers=new Map(), sent=[], errors=[];
  const controller=new AbortController();
  const queue=createSignalQueue({
    signal:controller.signal,current:()=>true,send:wire=>sent.push(JSON.parse(wire)),error:error=>errors.push(error),now:()=>time,
    schedule:(fn,ms)=>{const id=++nextId;timers.set(id,{fn,at:time+ms});return id;},cancel:id=>timers.delete(id),
  });
  const engine=factory({selfId,roomId:'room',iceServers:[],canServe:true,onState(){},
    onSignalError:()=>errors.push('ownership failure'),
    sendSignal:(id,data,current)=>queue.enqueue(id,data,()=>current?.() ?? true)});
  return {engine,queue,sent,errors,advance(ms){
    const end=time+ms;
    while(true){const next=[...timers.entries()].sort((a,b)=>a[1].at-b[1].at)[0];if(!next||next[1].at>end)break;timers.delete(next[0]);time=next[1].at;next[1].fn();}
    time=end;
  }};
}

test('old link queued offer and ICE are dropped after same-id replacement',async()=>{
  const h=harness();
  h.queue.enqueue('dummy',{},()=>true);
  await h.engine.connect('b',true);
  const old=FakePC.instances[0];old.ice('old-candidate');
  h.engine.closePeer('b');
  await h.engine.connect('b',true);
  const replacement=FakePC.instances[1];replacement.ice('new-candidate');
  old.ice('late-old');
  h.advance(2000);
  assert.equal(h.sent.length,3);
  assert.equal(h.sent[1].data.description.type,'offer');
  assert.equal(h.sent[2].data.candidate.candidate,'new-candidate');
  h.engine.close();h.queue.dispose();
});

test('v2 one lane failure invalidates only that lane queued signals',async()=>{
  const h=harness(createPeerEngineV2);
  h.queue.enqueue('dummy',{},()=>true);
  await h.engine.connect('b',true);
  const [audio,muxed]=FakePC.instances;
  muxed.ice('old-muxed');audio.ice('audio');muxed.fail();
  h.advance(3000);
  const signals=h.sent.slice(1).map(m=>m.data);
  assert.equal(signals.length,2);
  assert.ok(signals.every(signal=>signal.track==='audio'));
  assert.equal(signals[1].signal.candidate.candidate,'audio');
  h.engine.close();h.queue.dispose();
});

test('remote offer supersedes queued local offer and candidates on rollback',async()=>{
  const h=harness(createPeerEngine,'z');
  h.queue.enqueue('dummy',{},()=>true);
  await h.engine.handleSignal('a',{candidate:{candidate:'early'}});
  const pc=FakePC.instances[0];
  await h.engine.handleSignal('a',{description:{type:'offer',sdp:'first'}});
  assert.deepEqual(pc.candidates,[{candidate:'early'}]);
  pc.signalingState='have-local-offer';pc.ice('obsolete');
  pc.nextUfrag='second';
  await h.engine.handleSignal('a',{description:{type:'offer',sdp:'remote'}});
  pc.ice('late-old','first');
  assert.equal(h.engine.stats().staleIceCandidates,1);
  pc.ice('current','second');h.advance(2000);
  assert.equal(h.sent[1].data.description.type,'answer');
  assert.equal(h.sent[2].data.candidate.candidate,'current');
  assert.equal(h.sent.some(m=>m.data.candidate?.candidate==='obsolete'),false);
  h.engine.close();h.queue.dispose();
});

async function supersededHarness(second='second') {
  const h=harness(createPeerEngine,'z');
  h.queue.enqueue('dummy',{},()=>true);
  await h.engine.handleSignal('a',{description:{type:'offer',sdp:'remote'}});
  const pc=FakePC.instances[0];
  pc.nextUfrag=second;
  await h.engine.handleSignal('a',{description:{type:'offer',sdp:'remote2'}});
  return {h,pc};
}

test('missing credential after changed ICE credentials fails explicitly',async()=>{
  for(const missing of [null,undefined]){
    const {h,pc}=await supersededHarness();
    pc.ice('unidentifiable',missing);
    h.advance(2000);
    assert.equal(pc.closed,true);
    assert.deepEqual(h.errors,['ownership failure']);
    assert.equal(h.sent.length,1);
    h.engine.close();h.queue.dispose();
  }
});

test('a reused ICE credential is accepted after supersession',async()=>{
  const {h,pc}=await supersededHarness('first');
  pc.ice('valid-reused','first');h.advance(2000);
  assert.equal(pc.closed,undefined);
  assert.equal(h.sent.at(-1).data.candidate.candidate,'valid-reused');
  assert.deepEqual(h.errors,[]);
  h.engine.close();h.queue.dispose();
});

test('first negotiation permits candidate before local description',async()=>{
  const h=harness(createPeerEngine,'z');
  await h.engine.handleSignal('a',{candidate:{candidate:'early-remote'}});
  const pc=FakePC.instances[0];
  pc.ice('early-local',undefined);
  assert.equal(h.sent[0].data.candidate.candidate,'early-local');
  await h.engine.handleSignal('a',{description:{type:'offer',sdp:'remote'}});
  assert.deepEqual(pc.candidates,[{candidate:'early-remote'}]);
  assert.deepEqual(h.errors,[]);
  h.engine.close();h.queue.dispose();
});

test('candidate while superseding answer is pending fails closed',async()=>{
  const h=harness(createPeerEngine,'z');
  await h.engine.handleSignal('a',{description:{type:'offer',sdp:'remote'}});
  const pc=FakePC.instances[0];
  let release;
  pc.createAnswer=()=>new Promise(resolve=>{release=resolve});
  const operation=h.engine.handleSignal('a',{description:{type:'offer',sdp:'remote2'}});
  await new Promise(resolve=>setImmediate(resolve));
  pc.ice('ambiguous','first');
  assert.deepEqual(h.errors,['ownership failure']);
  assert.equal(pc.closed,true);
  release({type:'answer',sdp:'v=0\r\na=ice-ufrag:second\r\n'});
  await assert.rejects(operation,/peer closed/);
  h.engine.close();h.queue.dispose();
});

test('old offer rejection reaches caller while queued ICE expires from its replaced link',async()=>{
  const h=harness();
  h.queue.enqueue('dummy',{},()=>true);
  let rejectOld;
  const original=FakePC.prototype.createOffer;
  FakePC.prototype.createOffer=function(){
    FakePC.prototype.createOffer=original;
    return new Promise((_,reject)=>{rejectOld=reject});
  };
  const oldOffer=h.engine.connect('b',true);
  const old=FakePC.instances[0];old.ice('old');
  h.engine.closePeer('b');
  await h.engine.connect('b',true);
  const replacement=FakePC.instances[1];replacement.ice('new');
  rejectOld(Error('old offer rejected'));
  await assert.rejects(oldOffer,/old offer rejected/);
  h.advance(2000);
  assert.equal(replacement.closed,undefined);
  assert.equal(h.sent.some(m=>m.data.candidate?.candidate==='old'),false);
  assert.equal(h.sent.at(-1).data.candidate.candidate,'new');
  h.engine.close();h.queue.dispose();
});

for (const [name, factory] of [['v1',createPeerEngine],['v2',createPeerEngineV2]]) {
  for (const method of ['createOffer','setLocalDescription','setRemoteDescription','createAnswer']) {
    test(`${name} late successful ${method} rejects after link replacement`,async()=>{
      const h=harness(factory);
      h.queue.enqueue('dummy',{},()=>true);
      const original=FakePC.prototype[method];
      let release, entered;
      const ready=new Promise(resolve=>{entered=resolve});
      FakePC.prototype[method]=function(...args){
        FakePC.prototype[method]=original;
        return new Promise((resolve,reject)=>{
          release=()=>Promise.resolve(original.apply(this,args)).then(resolve,reject);
          entered();
        });
      };
      const pending=(method==='setRemoteDescription'||method==='createAnswer')
        ? h.engine.handleSignal('b',name==='v2'?{track:'muxed',signal:{description:{type:'offer',sdp:'remote'}}}:{description:{type:'offer',sdp:'remote'}})
        : h.engine.connect('b',true);
      void pending.catch(()=>{});
      await ready;
      for(const pc of FakePC.instances)pc.nextUfrag='old';
      h.engine.closePeer('b');
      await h.engine.connect('b',true);
      const replacement=FakePC.instances.at(-1);
      release();
      await assert.rejects(pending,/peer closed/);
      h.advance(3000);
      assert.equal(replacement.closed,undefined);
      assert.equal(h.sent.some(message=>JSON.stringify(message.data).includes('ice-ufrag:old')),false);
      h.engine.close();h.queue.dispose();
    });
  }
}

for (const [name, factory] of [['v1',createPeerEngine],['v2',createPeerEngineV2]]) {
  test(`${name} late successful direct candidate remains a no-op on replacement`,async()=>{
    const h=harness(factory);
    h.queue.enqueue('dummy',{},()=>true);
    const wrap=signal=>name==='v2'?{track:'muxed',signal}:signal;
    await h.engine.handleSignal('b',wrap({description:{type:'offer',sdp:'remote'}}));
    const old=FakePC.instances.at(-1);
    old.ice('old-pending');
    let release, entered;
    const ready=new Promise(resolve=>{entered=resolve});
    old.addIceCandidate=()=>new Promise(resolve=>{release=resolve;entered();});
    const pending=h.engine.handleSignal('b',wrap({candidate:{candidate:'held'}}));
    await ready;
    h.engine.closePeer('b');
    await h.engine.connect('b',true);
    const replacement=FakePC.instances.at(-1);
    const before=h.engine.stats();
    replacement.ice('replacement');
    release();
    await pending;
    h.advance(3000);
    const after=h.engine.stats();
    assert.equal(replacement.closed,undefined);
    assert.equal(after.activePC,before.activePC);
    assert.equal(after.cacheBytes,before.cacheBytes);
    assert.equal(h.sent.some(m=>JSON.stringify(m.data).includes('old-pending')),false);
    assert.equal(h.sent.some(m=>JSON.stringify(m.data).includes('replacement')),true);
    h.engine.close();h.queue.dispose();
  });
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const stub=`export function isCleanPeerFetchAbort(error){return error?.cleanEngineAbort===true}export function createObjectPeerEngine(options){globalThis.__audioOptions=options;return {async connect(){},async handleSignal(){},async put(x){return {...Object.fromEntries(Object.entries(x).filter(([k])=>k!=='bytes')),lengthBytes:x.bytes.length,infoHash:x.kind==='init'?'a'.repeat(40):x.sequence.toString(16).padStart(40,'0'),sha256:(x.kind==='init'?'c':'d').repeat(64)}},async fetch(d,suppliers,signal){return globalThis.__audioFetch?globalThis.__audioFetch(d,suppliers,signal):new Uint8Array(d.lengthBytes)},drop(hash){globalThis.__audioDrop?.(hash)},closePeer(){},stats(){return {}},close(){}}}`;
const built=await build({entryPoints:['src/live-audio-room.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'peer-fake',setup(b){b.onResolve({filter:/\.\/peer-engine$/},()=>({path:'fake',namespace:'fake'}));b.onLoad({filter:/.*/,namespace:'fake'},()=>({contents:stub,loader:'js'}));}}]});
const {createLiveAudioRoom}=await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString('base64')}`);
const pair=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
const key=Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url');
const map={timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000};
const object=(kind,seq)=>({kind,sequence:seq,bytes:new Uint8Array([1,2]),mapping:map,...kind==='media'?{fragment:{startTicks:(seq-1)*48000,durationTicks:48000}}:{}});
function room(extra={}){let t=100000;const sent=[];const r=createLiveAudioRoom({selfId:'a',roomId:'r',sourceKey:key,iceServers:[],privateKey:pair.privateKey,send:(id,raw)=>(sent.push({id,raw}),true),current:()=>true,canForward:()=>false,now:()=>t,...extra});return {r,sent,time:n=>t=n}}
test('hello gates signal, source signs bounded windows, terminal ends growth',async()=>{const {r,sent}=room();r.ready('b');assert.deepEqual(JSON.parse(sent[0].raw),{type:'live-audio-hello',version:1});assert.equal(r.canSend('b',JSON.stringify({type:'live-audio-signal',version:1,round:0,signal:{}})),false);r.receive('b',JSON.stringify({type:'live-audio-hello',version:1}));assert.equal(r.canSend('b',JSON.stringify({type:'live-audio-signal',version:1,round:0,signal:{}})),true);r.beginCapture('A'.repeat(43));await r.publish(object('init',0));for(let i=1;i<=8;i++)await r.publish(object('media',i));const h=r.currentHead();assert.equal(h.media.length,6);assert.equal(h.media[0].sequence,3);assert.equal(r.stats().commonEdgeMs,8000);assert.ok(new TextEncoder().encode(JSON.stringify(h)).length<=4096);await r.finish();assert.equal(r.currentHead().state,'ended');await assert.rejects(()=>r.publish(object('media',9)));r.close()});
test('bounded source clock steps keep signed receiver heads valid and retain wall-based expiry',async()=>{
 const source=room(),viewer=room({privateKey:undefined,canForward:()=>true});
 try{
  for(const f of [source,viewer]){f.r.ready('b');f.r.receive('b',JSON.stringify({type:'live-audio-hello',version:1}))}
  source.r.beginCapture('A'.repeat(43));await source.r.publish(object('init',0));await source.r.publish(object('media',1));
  await source.r.publish(object('media',2));assert.equal(source.r.currentHead().issuedAtMs,100000,'same wall time remains valid');
  source.time(100002);await source.r.publish(object('media',3));assert.equal(source.r.currentHead().issuedAtMs,100002);
  source.time(100001);viewer.time(100001);await source.r.publish(object('media',4));let head=source.r.currentHead();assert.equal(head.issuedAtMs,100002);assert.equal(head.expiresAtMs,115001,'expiry is based on actual wall time');viewer.r.receive('b',JSON.stringify(head));assert.deepEqual(viewer.r.currentHead(),head,'receiver verifies and accepts signed head');
  source.time(99002);viewer.time(99002);await source.r.publish(object('media',5));head=source.r.currentHead();assert.equal(head.issuedAtMs,100002,'exact 1000ms lead is accepted');assert.equal(head.expiresAtMs,114002);viewer.r.receive('b',JSON.stringify(head));assert.deepEqual(viewer.r.currentHead(),head);
  viewer.time(114001);assert.ok(viewer.r.currentHead());viewer.time(114002);assert.equal(viewer.r.currentHead(),undefined,'receiver expires at actual-wall deadline');
 }finally{source.r.close();viewer.r.close()}
});

test('source refuses a clock step beyond the bound without replacing or broadcasting a head',async()=>{
 const f=room();f.r.ready('b');f.r.receive('b',JSON.stringify({type:'live-audio-hello',version:1}));
 try{f.r.beginCapture('A'.repeat(43));await f.r.publish(object('init',0));await f.r.publish(object('media',1));const accepted=f.r.currentHead(),count=f.sent.length;f.time(98999);
  await assert.rejects(f.r.publish(object('media',2)),/Audio source clock is outside its supported range/);assert.deepEqual(f.r.currentHead(),accepted);assert.equal(f.sent.length,count,'rejected candidate is not broadcast');
 }finally{f.r.close()}
});

test('new capture at the same wall time has a strictly newer signed issue time',async()=>{
 const source=room(),viewer=room({privateKey:undefined,canForward:()=>true});
 try{for(const f of [source,viewer]){f.r.ready('b');f.r.receive('b',JSON.stringify({type:'live-audio-hello',version:1}))}
  source.r.beginCapture('A'.repeat(43));await source.r.publish(object('init',0));await source.r.publish(object('media',1));const first=source.r.currentHead();viewer.r.receive('b',JSON.stringify(first));
  source.r.beginCapture('B'.repeat(43));await source.r.publish(object('init',0));await source.r.publish(object('media',1));const second=source.r.currentHead();assert.equal(second.issuedAtMs,first.issuedAtMs+1);assert.equal(second.expiresAtMs,115000);viewer.r.receive('b',JSON.stringify(second));assert.deepEqual(viewer.r.currentHead(),second);
 }finally{source.r.close();viewer.r.close()}
});

test('invalid and overflowing wall clocks cannot publish or replace an accepted head',async()=>{
 for(const wall of [NaN,Infinity,-1,100000.5,Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER-14999]){
  const f=room();f.r.ready('b');f.r.receive('b',JSON.stringify({type:'live-audio-hello',version:1}));
  try{
   f.r.beginCapture('A'.repeat(43));await f.r.publish(object('init',0));await f.r.publish(object('media',1));const accepted=f.r.currentHead(),count=f.sent.length;
   f.time(wall);await assert.rejects(f.r.publish(object('media',2)),/Audio source clock is outside its supported range/);
   f.time(100000);assert.deepEqual(f.r.currentHead(),accepted);assert.equal(f.sent.length,count);
  }finally{f.r.close()}
 }
});

test('new epochs respect the correction bound and recover only when strictly ordered time fits',async()=>{
 const source=room(),viewer=room({privateKey:undefined,canForward:()=>true});
 try{
  for(const f of [source,viewer]){f.r.ready('b');f.r.receive('b',JSON.stringify({type:'live-audio-hello',version:1}))}
  source.r.beginCapture('A'.repeat(43));await source.r.publish(object('init',0));await source.r.publish(object('media',1));
  source.time(99001);viewer.time(99001);source.r.beginCapture('B'.repeat(43));await source.r.publish(object('init',0));await source.r.publish(object('media',1));
  const accepted=source.r.currentHead();assert.equal(accepted.issuedAtMs,100001);viewer.r.receive('b',JSON.stringify(accepted));assert.deepEqual(viewer.r.currentHead(),accepted);
  source.r.beginCapture('C'.repeat(43));await source.r.publish(object('init',0));const count=source.sent.length;
  await assert.rejects(source.r.publish(object('media',1)),/Audio source clock is outside its supported range/);assert.equal(source.r.currentHead(),undefined);assert.equal(source.sent.length,count);assert.deepEqual(viewer.r.currentHead(),accepted);
  source.time(99002);viewer.time(99002);await source.r.publish(object('media',2));const recovered=source.r.currentHead();assert.equal(recovered.issuedAtMs,100002);assert.equal(recovered.expiresAtMs,114002);viewer.r.receive('b',JSON.stringify(recovered));assert.deepEqual(viewer.r.currentHead(),recovered);
 }finally{source.r.close();viewer.r.close()}
});

test('a replaced capture cannot advance the source issue high-water mark after signing',async()=>{
 const f=room(),subtle=crypto.subtle,prior=Object.getOwnPropertyDescriptor(subtle,'sign'),native=subtle.sign;let signal,release;const started=new Promise(r=>signal=r),held=new Promise(r=>release=r);
 try{f.r.beginCapture('A'.repeat(43));await f.r.publish(object('init',0));await f.r.publish(object('media',1));
  Object.defineProperty(subtle,'sign',{configurable:true,value:function(...args){const signed=Reflect.apply(native,this,args);signal();return held.then(()=>signed)}});
  f.time(100001);const pending=f.r.publish(object('media',2));await started;f.r.beginCapture('B'.repeat(43));f.time(100000);release();await assert.rejects(pending,/Audio capture replaced/);
  if(prior)Object.defineProperty(subtle,'sign',prior);else delete subtle.sign;
  await f.r.publish(object('init',0));await f.r.publish(object('media',1));assert.equal(f.r.currentHead().issuedAtMs,100001,'abandoned candidate must not affect the new epoch');
 }finally{release?.();if(prior)Object.defineProperty(subtle,'sign',prior);else delete subtle.sign;f.r.close()}
});
test('expired head loses serving rights and cannot be revived by a retired epoch',async()=>{const a=room();a.r.ready('b');a.r.receive('b',JSON.stringify({type:'live-audio-hello',version:1}));a.r.beginCapture('A'.repeat(43));await a.r.publish(object('init',0));await a.r.publish(object('media',1));const old=a.r.currentHead();a.time(116000);a.r.tick();assert.equal(a.r.currentHead(),undefined);assert.equal(globalThis.__audioOptions.canServeHash(old.init.infoHash),false);a.r.beginCapture('B'.repeat(43));a.r.receive('b',JSON.stringify(old));assert.equal(a.r.currentHead(),undefined);a.r.close()});
test('reset handshake fences queued signals and uses a bounded retry schedule',async()=>{let now=100000;const sent=[];const r=createLiveAudioRoom({selfId:'a',roomId:'r',sourceKey:key,iceServers:[],send:(id,raw)=>(sent.push(JSON.parse(raw)),true),current:()=>true,canForward:()=>false,now:()=>now});r.ready('b');r.receive('b',JSON.stringify({type:'live-audio-hello',version:1}));globalThis.__audioOptions.onState('b','failed');now+=3000;r.tick();assert.equal(sent.at(-1).type,'live-audio-reset');assert.equal(sent.at(-1).round,1);assert.equal(r.canSend('b',JSON.stringify({type:'live-audio-signal',version:1,round:0,signal:{}})),false);assert.equal(r.canSend('b',JSON.stringify({type:'live-audio-signal',version:1,round:1,signal:{}})),true);now+=3000;r.tick();now+=3000;r.tick();now+=3000;r.tick();assert.equal(sent.filter(x=>x.type==='live-audio-reset').length,3);assert.equal(r.recover('b'),false);assert.equal(r.newPath('b'),true);assert.equal(r.newPath('b'),false);assert.equal(sent.filter(x=>x.type==='live-audio-reset').length,4);r.close()});
test('source ignores relayed old signed heads before and during its new capture, while viewers still accept relays',async()=>{
 const previous=room(),source=room(),viewer=room({privateKey:undefined,canForward:()=>true});
 try{
  previous.r.beginCapture('A'.repeat(43));await previous.r.publish(object('init',0));await previous.r.publish(object('media',1));const old=JSON.stringify(previous.r.currentHead());
  source.time(100001);viewer.time(100001);for(const x of [source,viewer]){x.r.ready('b');x.r.receive('b',JSON.stringify({type:'live-audio-hello',version:1}))}
  source.r.beginCapture('B'.repeat(43));source.r.receive('b',old);assert.equal(source.r.currentHead(),undefined,'source must not adopt peer head before its own first publication');
  await source.r.publish(object('init',0));const pending=source.r.publish(object('media',1));source.r.receive('b',old);await pending;assert.equal(source.r.currentHead()?.epochId,'B'.repeat(43));
  source.r.receive('b',old);await source.r.publish(object('media',2));assert.equal(source.r.currentHead()?.media.at(-1).sequence,2);
  viewer.r.receive('b',old);assert.equal(viewer.r.currentHead()?.epochId,'A'.repeat(43),'a viewer must still accept a verified relay');viewer.r.receive('b',JSON.stringify(source.r.currentHead()));assert.equal(viewer.r.currentHead()?.epochId,'B'.repeat(43));
 }finally{previous.r.close();source.r.close();viewer.r.close()}
});

async function windowFixture(extra={}){const f=room(extra);f.r.beginCapture('A'.repeat(43));await f.r.publish(object('init',0));for(let i=1;i<=6;i++)await f.r.publish(object('media',i));return f}
function holdFetch(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});globalThis.__audioFetch=()=>promise;return {promise,resolve,reject}}

test('an authorized verified fetch survives same-epoch signed-head rollover only',async()=>{
 const f=await windowFixture(),hold=holdFetch();try{
  const first=f.r.currentHead().media[0],pending=f.r.fetch(first);
  await f.r.publish(object('media',7));assert.equal(f.r.currentHead().media[0].sequence,2);
  await assert.rejects(()=>f.r.fetch(first),/no longer available/,'a retired object cannot start a new fetch');
  hold.resolve(new Uint8Array([1,2]));assert.deepEqual(await pending,new Uint8Array([1,2]));
 }finally{delete globalThis.__audioFetch;f.r.close()}
});

for(const revoke of ['deadline','forget','terminal','epoch']){
 test(`paced audio serves an older offered window only to its peer until ${revoke}`,async()=>{
  let at=100000;
  const dropped=[];
  globalThis.__audioDrop=hash=>dropped.push(hash);
  const f=room({
   clock:()=>at,legacyHeadIntervalMs:()=>2000,
   setTimer:()=>0,clearTimer(){},
   send:(id,raw)=>id!=='c'||JSON.parse(raw).type!=='live-audio-head',
  });
  const advance=time=>{at=time;f.time(time);};
  const {canServeHash,authorizeObject}=globalThis.__audioOptions;
  try{
   for (const id of ['b','c']) {
    f.r.ready(id);
    f.r.receive(id,JSON.stringify({type:'live-audio-hello',version:1}));
   }
   f.r.beginCapture('A'.repeat(43));
   await f.r.publish(object('init',0));
   let first;
   for(let sequence=1;sequence<=7;sequence++){
    advance(100000+(sequence-1)*500);
    const media=object('media',sequence);
    await f.r.publish({...media,fragment:{startTicks:(sequence-1)*24000,durationTicks:24000}});
    if(sequence===1)first=f.r.currentHead().media[0];
   }
   assert.equal(f.r.currentHead().media[0].sequence,2);
   assert(canServeHash(first.infoHash,'b'));
   assert(await authorizeObject(first.infoHash,'b'));
   assert.equal(canServeHash(first.infoHash,'c'),false,'rejected queue admission grants no window');
   assert.equal(await authorizeObject(first.infoHash,'unknown'),false);
   assert.equal(dropped.includes(first.infoHash),false);
   await assert.rejects(f.r.fetch(first),/no longer available/,'the extra window is for that serving route only');

   if(revoke==='deadline'){
    advance(105999);
    assert(canServeHash(first.infoHash,'b'));
    advance(106000);
    assert.equal(canServeHash(first.infoHash,'b'),false,'expires before the next maintenance tick');
    f.r.tick();
   }else if(revoke==='forget'){
    f.r.forgetPeer('b');
    f.r.ready('b');
    f.r.receive('b',JSON.stringify({type:'live-audio-hello',version:1}));
   }else if(revoke==='terminal'){
    await f.r.finish();
    assert.equal(f.r.currentHead().state,'ended');
    assert(canServeHash(f.r.currentHead().media[0].infoHash,'b'),'terminal current window still serves');
   }else{
    f.r.beginCapture('B'.repeat(43));
   }
   assert.equal(canServeHash(first.infoHash,'b'),false);
   assert.equal(await authorizeObject(first.infoHash,'b'),false);
   assert(dropped.includes(first.infoHash),'unused offered bytes are evicted');
  }finally{
   f.r.close();
   delete globalThis.__audioDrop;
  }
 });
}

test('authorized legacy audio demand gets a prompt head then one-second updates until it expires', async () => {
 let at = 100000;
 const sent = [];
 const f = room({
  clock: () => at, legacyHeadIntervalMs: () => 2000,
  setTimer: () => 0, clearTimer() {},
  send(id, raw) {
   const head = JSON.parse(raw);
   if (head.type === 'live-audio-head') sent.push({id, head});
   return true;
  },
 });
 const {canServeHash, authorizeObject} = globalThis.__audioOptions;
 const sequences = id => sent.filter(row => row.id === id).map(row => row.head.sequence);
 const publish = async (sequence, time = 100000 + (sequence - 1) * 500) => {
  at = time;
  f.time(at);
  await f.r.publish({
   ...object('media', sequence),
   fragment: {startTicks: (sequence - 1) * 24000, durationTicks: 24000},
  });
 };
 try {
  for (const id of ['b', 'c']) {
   f.r.ready(id);
   f.r.receive(id, JSON.stringify({type:'live-audio-hello', version:1}));
  }
  f.r.beginCapture('A'.repeat(43));
  await f.r.publish(object('init', 0));
  await publish(1);
  const init = f.r.currentHead().init.infoHash;
  await publish(2);
  assert.deepEqual(sequences('b'), [1]);
  assert(canServeHash(init, 'c'), 'availability checks do not indicate demand');
  assert.equal(await authorizeObject('unknown-audio', 'c'), false);

  assert(await authorizeObject(init, 'b'));
  assert.deepEqual(sequences('b'), [1, 2], 'actual demand sends the newest pending head immediately');
  assert(await authorizeObject(init, 'b'));
  assert.deepEqual(sequences('b'), [1, 2], 'duplicate requests do not resend the same head');
  await publish(3);
  await publish(4);
  assert(await authorizeObject(f.r.currentHead().media.at(-1).infoHash, 'b'));
  assert.deepEqual(sequences('b'), [1, 2, 4]);
  assert.deepEqual(sequences('c'), [1]);

  for (let sequence = 5; sequence <= 19; sequence++) await publish(sequence);
  assert.deepEqual(sequences('b'), [1, 2, 4, 6, 8, 10, 12, 14, 16, 18], 'new signed object request keeps one-second updates');
  assert.deepEqual(sequences('c'), [1, 5, 9, 13, 17]);
  const earlierOffer = sent.filter(row => row.id === 'b').at(-1).head.media[0].infoHash;
  await publish(20);
  assert.equal(sequences('b').at(-1), 18, 'after eight seconds the peer returns to two-second updates');
  assert(!f.r.currentHead().media.some(d => d.infoHash === earlierOffer));
  assert(await authorizeObject(earlierOffer, 'b'));
  assert.equal(sequences('b').at(-1), 20, 'new demand can restart immediate delivery');

  f.r.beginCapture('B'.repeat(43));
  await f.r.publish(object('init', 0));
  await publish(1, at + 500);
  const epoch = f.r.currentHead().epochId;
  await publish(2, at + 500);
  assert.deepEqual(sent.filter(row => row.id === 'b' && row.head.epochId === epoch).map(row => row.head.sequence), [1]);
 } finally { f.r.close(); }
});

test('fetch authorization remains bounded and releases capacity on success and failure',async()=>{
 const f=await windowFixture(),hold=holdFetch();try{
  const d=f.r.currentHead().media[0],one=f.r.fetch(d),two=f.r.fetch(d);
  await assert.rejects(()=>f.r.fetch(d),/capacity/);
  hold.resolve(new Uint8Array([1,2]));await Promise.all([one,two]);
  const bad=holdFetch(),third=f.r.fetch(d);bad.reject(Error('integrity failure'));await assert.rejects(third,/integrity failure/);
  delete globalThis.__audioFetch;assert.deepEqual(await f.r.fetch(d),new Uint8Array([0,0]));
 }finally{delete globalThis.__audioFetch;f.r.close()}
});

for(const reason of ['epoch','closed','inactive','deadline','abort','head-expired'])test(`in-flight fetch is rejected after ${reason}`,async()=>{
 let active=true;const f=await windowFixture({current:()=>active}),hold=holdFetch(),controller=new AbortController();try{
  const d=f.r.currentHead().media[0],pending=f.r.fetch(d,controller.signal);
  if(reason==='epoch')f.r.beginCapture('B'.repeat(43));
  if(reason==='closed')f.r.close();
  if(reason==='inactive')active=false;
  if(reason==='deadline')f.time(112000);
  if(reason==='head-expired'){f.time(116000);f.r.tick()}
  if(reason==='abort')controller.abort();
  hold.resolve(new Uint8Array([1,2]));await assert.rejects(pending);
 }finally{delete globalThis.__audioFetch;f.r.close()}
});

test('unknown and modified descriptors never acquire an in-flight authorization',async()=>{
 const f=await windowFixture();try{
  const d=f.r.currentHead().media[0];await assert.rejects(()=>f.r.fetch({...d,sha256:'e'.repeat(64)}),/no longer available/);
  await assert.rejects(()=>f.r.fetch({...d,sequence:99}),/no longer available/);
 }finally{f.r.close()}
});

test('verified cached completion remains authorized if a supplier leaves',async()=>{
 const f=await windowFixture();f.r.ready('b');f.r.receive('b',JSON.stringify({type:'live-audio-hello',version:1}));globalThis.__audioOptions.onState('b','connected');
 const hold=holdFetch();try{const pending=f.r.fetch(f.r.currentHead().media[0]);f.r.forgetPeer('b');hold.resolve(new Uint8Array([1,2]));assert.deepEqual(await pending,new Uint8Array([1,2]))}finally{delete globalThis.__audioFetch;f.r.close()}
});

test('mutating a caller descriptor cannot change the already authorized engine request',async()=>{
 const f=await windowFixture(),hold=holdFetch();let requested;globalThis.__audioFetch=d=>(requested=d,hold.promise);try{
  const d=f.r.currentHead().media[0],pending=f.r.fetch(d);const signedSequence=d.sequence;d.sequence=999;
  assert.equal(requested.sequence,signedSequence);hold.resolve(new Uint8Array([1,2]));assert.deepEqual(await pending,new Uint8Array([1,2]));
 }finally{delete globalThis.__audioFetch;f.r.close()}
});

test('deadline abort reaches engine but accounting remains reserved until it settles',async()=>{
 const callbacks=[];const cleared=[];const f=await windowFixture({setTimer:(fn,ms)=>(callbacks.push({fn,ms}),callbacks.length),clearTimer:id=>cleared.push(id)});const work=[];
 globalThis.__audioFetch=(_d,_suppliers,signal)=>{let reject;const promise=new Promise((_,no)=>{reject=no});work.push({signal,reject});return promise};
 try{
  const d=f.r.currentHead().media[0],one=f.r.fetch(d),two=f.r.fetch(d);assert.equal(callbacks[0].ms,12000);
  callbacks[0].fn();assert.equal(work[0].signal.aborted,true);
  await assert.rejects(()=>f.r.fetch(d),/capacity/,'abort must not release the outstanding engine operation');
  const stopped=new DOMException('Aborted','AbortError');stopped.cleanEngineAbort=true;work[0].reject(stopped);await assert.rejects(one,{name:'PeerFetchUnavailable',message:'Audio fetch timed out'});
  const three=f.r.fetch(d);assert.equal(work.length,3);
  work[1].reject(Error('engine failure'));work[2].reject(Error('engine failure'));
  await assert.rejects(two,/engine failure/);await assert.rejects(three,/engine failure/);assert.deepEqual(cleared.sort(),[1,2,3]);
 }finally{delete globalThis.__audioFetch;f.r.close()}
});

for(const reason of ['caller','close','expiry','epoch'])test(`${reason} aborts the engine signal`,async()=>{
 const f=await windowFixture(),caller=new AbortController();let observed;globalThis.__audioFetch=(_d,_suppliers,signal)=>new Promise((_,reject)=>{observed=signal;signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true})});
 try{const pending=f.r.fetch(f.r.currentHead().media[0],caller.signal);
  if(reason==='caller')caller.abort();if(reason==='close')f.r.close();if(reason==='expiry'){f.time(116000);f.r.tick()}if(reason==='epoch')f.r.beginCapture('B'.repeat(43));
  assert.equal(observed.aborted,true);await assert.rejects(pending,{name:'AbortError'});
 }finally{delete globalThis.__audioFetch;f.r.close()}
});

test('two valid 512 KiB media objects reach the exact 1 MiB lease ceiling and release it',async()=>{
 const f=room();f.r.beginCapture('A'.repeat(43));await f.r.publish(object('init',0));await f.r.publish({...object('media',1),bytes:new Uint8Array(512*1024),fragment:{startTicks:0,durationTicks:16*48000}});
 const d=f.r.currentHead().media[0],pending=[];globalThis.__audioFetch=()=>new Promise((resolve,reject)=>pending.push({resolve,reject}));
 try{
  const one=f.r.fetch(d),two=f.r.fetch(d);await assert.rejects(()=>f.r.fetch(d),/capacity/);
  pending[0].reject(Error('transport failed'));await assert.rejects(one,/transport failed/);
  const three=f.r.fetch(d);assert.equal(pending.length,3);
  pending[1].resolve(new Uint8Array(d.lengthBytes));pending[2].resolve(new Uint8Array(d.lengthBytes));await Promise.all([two,three]);
 }finally{delete globalThis.__audioFetch;f.r.close()}
});

test('deadline converts only a confirmed clean engine abort to retryable availability',async()=>{
 const timers=[];const f=await windowFixture({setTimer:fn=>(timers.push(fn),timers.length),clearTimer:()=>{}});
 try{
  const d=f.r.currentHead().media[0];let reject;
  globalThis.__audioFetch=()=>new Promise((_,no)=>{reject=no});const pending=f.r.fetch(d);timers.at(-1)();
  const clean=new DOMException('Aborted','AbortError');clean.cleanEngineAbort=true;reject(clean);
  await assert.rejects(pending,{name:'PeerFetchUnavailable',message:'Audio fetch timed out'});
  globalThis.__audioFetch=()=>new Promise((_,no)=>{reject=no});const integrity=f.r.fetch(d);timers.at(-1)();
  const failure=Error('integrity mismatch');reject(failure);await assert.rejects(integrity,e=>e===failure);
  globalThis.__audioFetch=()=>new Promise((_,no)=>{reject=no});const foreign=f.r.fetch(d);timers.at(-1)();
  const other=new DOMException('foreign','AbortError');reject(other);await assert.rejects(foreign,e=>e===other);
 }finally{delete globalThis.__audioFetch;f.r.close()}
});

test('caller cancellation is not converted to retryable timeout',async()=>{
 const f=await windowFixture(),caller=new AbortController();let reject;
 globalThis.__audioFetch=()=>new Promise((_,no)=>{reject=no});
 try{const pending=f.r.fetch(f.r.currentHead().media[0],caller.signal);caller.abort();const clean=new DOMException('Aborted','AbortError');clean.cleanEngineAbort=true;reject(clean);await assert.rejects(pending,e=>e===clean)}finally{delete globalThis.__audioFetch;f.r.close()}
});

test('observed head expiry maps a clean engine abort to availability',async()=>{
 const f=await windowFixture();let reject;globalThis.__audioFetch=()=>new Promise((_,no)=>{reject=no});
 try{const pending=f.r.fetch(f.r.currentHead().media[0]);f.time(116000);f.r.tick();const clean=new DOMException('Aborted','AbortError');clean.cleanEngineAbort=true;reject(clean);await assert.rejects(pending,{name:'PeerFetchUnavailable'})}finally{delete globalThis.__audioFetch;f.r.close()}
});

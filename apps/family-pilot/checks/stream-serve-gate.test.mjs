import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import Module from 'node:module';
const built=await build({stdin:{contents:"export {createStreamServeGate} from './src/stream-serve-gate'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/gate-test.cjs');mod._compile(built.outputFiles[0].text,mod.id);const {createStreamServeGate}=mod.exports;
test('stream admission bounds uploads and fairly hands a freed slot to another waiting peer',async()=>{
 const gate=createStreamServeGate(1,500);try{
  const a=await gate.acquire('a',()=>true);let granted=false;
  const a2=gate.acquire('a',()=>true).then(x=>(granted=true,x));const b=gate.acquire('b',()=>true);
  await Promise.resolve();assert.equal(granted,false);a();const rb=await b;assert.equal(granted,false);rb();const ra=await a2;assert.equal(granted,true);ra();ra();
 }finally{gate.close()}
});
test('closed or revoked queued requests never acquire a slot',async()=>{
 const gate=createStreamServeGate(1,500);const a=await gate.acquire('a',()=>true);let current=true;
 const pending=gate.acquire('b',()=>current);current=false;a();assert.equal(await pending,null);
 const held=await gate.acquire('c',()=>true),closing=gate.acquire('d',()=>true);gate.close();assert.equal(await closing,null);held();
});
test('relay preference is bounded and an older receive-only request gets a turn',async()=>{
 const gate=createStreamServeGate(1,3000);try{
  const first=await gate.acquire('first',()=>true);
  const phone=gate.acquire('phone',()=>true,false), relay=gate.acquire('relay',()=>true,true);
  first();const r=await relay;let phoneGranted=false;phone.then(()=>{phoneGranted=true});await Promise.resolve();assert.equal(phoneGranted,false);r();(await phone)();
  const hold=await gate.acquire('hold',()=>true);const old=gate.acquire('old',()=>true,false);await new Promise(r=>setTimeout(r,1050));
  const newer=gate.acquire('new',()=>true,true);hold();const o=await old;let newerGranted=false;newer.then(()=>{newerGranted=true});await Promise.resolve();assert.equal(newerGranted,false);o();(await newer)();
 }finally{gate.close()}
});
test('waiting is capped at three seconds even when configured longer',async()=>{
 const gate=createStreamServeGate(1,9000);try{const held=await gate.acquire('a',()=>true);const started=Date.now();assert.equal(await gate.acquire('b',()=>true),null);assert.ok(Date.now()-started<3300);held()}finally{gate.close()}
});
test('source deferral yields to urgent work and expires even if the relay is stuck',async()=>{
 const gate=createStreamServeGate(1,3000);try{
  let alternate=true,urgent=false,started=Date.now(),done=false;
  const delayed=gate.acquire('viewer',()=>true,false,()=>urgent,()=>alternate).then(x=>{done=true;return x});
  await new Promise(r=>setTimeout(r,150));assert.equal(done,false);
  urgent=true;const release=await delayed;assert.ok(Date.now()-started<1000);release();
  urgent=false;started=Date.now();const fallback=await gate.acquire('viewer',()=>true,false,()=>false,()=>alternate);assert.ok(Date.now()-started>=1400&&Date.now()-started<2200);fallback();
  started=Date.now();const leaving=gate.acquire('viewer',()=>true,false,()=>false,()=>alternate);setTimeout(()=>{alternate=false},120);(await leaving)();assert.ok(Date.now()-started<800);
 }finally{gate.close()}
});
test('an urgent flood cannot overtake a request aged one second',async()=>{
 const gate=createStreamServeGate(1,3000);try{
  const held=await gate.acquire('first',()=>true);const old=gate.acquire('old',()=>true);await new Promise(r=>setTimeout(r,1050));
  let granted=false;const urgent=gate.acquire('new',()=>true,false,()=>true).then(x=>{granted=true;return x});held();const a=await old;await Promise.resolve();assert.equal(granted,false);a();(await urgent)();
 }finally{gate.close()}
});
test('short of upload, the gate sends one fragment at a time and the earliest waiting one next',async()=>{
 let short=true;const gate=createStreamServeGate(2,500,()=>short);try{
  const order=[];const ask=(peer,seq)=>gate.acquire(peer,()=>true,false,()=>false,()=>false,undefined,seq).then(r=>(order.push(seq),r));
  const first=await ask('a',14);const later=ask('b',16),sooner=ask('c',15);
  await new Promise(r=>setTimeout(r,20));assert.deepEqual(order,[14]);
  first();const r15=await sooner;assert.deepEqual(order,[14,15]);r15();const r16=await later;assert.deepEqual(order,[14,15,16]);
  // With upload to spare the configured limit applies again.
  short=false;const other=await ask('d',17);assert.deepEqual(order,[14,15,16,17]);r16();other();
 }finally{gate.close()}
});
test('with upload to spare the gate keeps its ordinary order and limit',async()=>{
 const gate=createStreamServeGate(2,500,()=>false);try{
  const a=await gate.acquire('a',()=>true,false,()=>false,()=>false,undefined,20);const b=await gate.acquire('b',()=>true,false,()=>false,()=>false,undefined,19);a();b();
 }finally{gate.close()}
});
test('serial serving gives an aged peer its turn before newly queued earlier media',async()=>{
 const gate=createStreamServeGate(2,3000,()=>true);
 try {
  const ask=(id,seq,urgent=false)=>gate.acquire(id,()=>true,false,()=>urgent,undefined,undefined,seq);
  const held=await ask('relay',4);
  const receiveOnly=ask('receive-only',20);
  await new Promise(r=>setTimeout(r,1050));
  let earlyGranted=false;
  const early=ask('other relay',5,true).then(release=>{earlyGranted=true;return release;});
  held();const leaf=await receiveOnly;
  assert.equal(earlyGranted,false);
  leaf();(await early)();
 } finally {gate.close();}
});

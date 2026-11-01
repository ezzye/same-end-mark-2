import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createErrorLedger, assertDrainHealth, inspectDrain } from './fixtures/independent-proof-errors.mjs';
test('retains first errors and counts repeats without consuming capacity', () => {
  const log=createErrorLedger(2); log.record('clock anchor limit',10); log.record('clock anchor limit',20); log.record('source failed',30);
  assert.deepEqual(log.snapshot(),{errors:[{at:10,lastAt:20,message:'clock anchor limit',count:2},{at:30,lastAt:30,message:'source failed',count:1}],overflow:false});
  const snapshot=log.snapshot(); snapshot.errors[0].message='modified'; assert.equal(log.snapshot().errors[0].message,'clock anchor limit');
  log.record('third',40); assert.equal(log.snapshot().overflow,true); assert.equal(log.snapshot().errors.length,2);
});
test('drain fails on source, viewer, overflow or unavailable evidence', () => {
  const goodSource={errors:[],overflow:false},goodViewer={errors:[],overflow:false};
  assert.doesNotThrow(()=>assertDrainHealth(goodSource,goodViewer));
  assert.throws(()=>assertDrainHealth({errors:[{at:1,message:'first source error'}],overflow:false},goodViewer),/first source error/);
  assert.throws(()=>assertDrainHealth(goodSource,{errors:[{at:1,message:'clock anchor limit'}],overflow:false}),/clock anchor limit/);
  assert.throws(()=>assertDrainHealth({errors:[],overflow:true},goodViewer),/overflow/);
  assert.throws(()=>assertDrainHealth(goodSource,{errors:[],overflow:true}),/overflow/);
  assert.throws(()=>assertDrainHealth(null,goodViewer),/unavailable/);
  assert.throws(()=>assertDrainHealth({errors:[{at:20,message:'later'}],overflow:false},{errors:[{at:10,message:'earlier'}],overflow:false}),/viewer health: earlier/);
});

test('second snapshot finds a source error earlier than a mixed-time viewer error', async () => {
  let sourceReads=0, viewerReads=0;
  const result=await inspectDrain({pump:async()=>{},state:async()=>({}),sourceHealth:async()=>({errors:++sourceReads===1?[]:[{at:100,message:'source first'}],overflow:false}),viewerHealth:async()=>({errors:++viewerReads===1?[{at:110,message:'viewer later'}]:[{at:110,message:'viewer later'}],overflow:false})});
  assert.match(result.failure,/source health: source first/); assert.equal(result.rounds.length,2);
});
test('pump failure cannot hide an already recorded earlier source failure', async () => {
  const result=await inspectDrain({now:()=>200,pump:async()=>{throw Error('pump failed')},state:async()=>({}),sourceHealth:async()=>({errors:[{at:100,message:'source first'}],overflow:false}),viewerHealth:async()=>({errors:[],overflow:false})});
  assert.match(result.failure,/source health: source first/); assert.equal(result.rpcErrors[0].message,'pump failed'); assert.equal(result.rounds.length,2);
  const unavailable=await inspectDrain({now:()=>200,pump:async()=>{},state:async()=>({}),sourceHealth:async()=>{throw Error('unavailable')},viewerHealth:async()=>({errors:[],overflow:false})});
  assert.match(unavailable.failure,/source health: unavailable/); assert.equal(unavailable.rpcErrors.length,2);
});
test('never-settling pump returns and preserves an earlier source failure', async () => {
  const began=Date.now();
  const result=await inspectDrain({deadline:began+250,callLimitMs:10,pump:()=>new Promise(()=>{}),state:async()=>({}),sourceHealth:async()=>({errors:[{at:began-10,message:'source first'}],overflow:false}),viewerHealth:async()=>({errors:[],overflow:false})});
  assert.match(result.failure,/source health: source first/); assert.match(result.rpcErrors[0].message,/pump timeout/); assert.equal(result.rounds.length,2); assert(Date.now()-began<250);
});
test('never-settling health is bounded and remains a failure', async () => {
  const began=Date.now();
  const result=await inspectDrain({deadline:began+250,callLimitMs:10,pump:async()=>{},state:async()=>({}),sourceHealth:()=>new Promise(()=>{}),viewerHealth:async()=>({errors:[],overflow:false})});
  assert.match(result.failure,/source health.*timeout/); assert.equal(result.rounds.length,2); assert.equal(result.rpcErrors.length,2); assert(Date.now()-began<250);
});

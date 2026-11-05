import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createStudyGuard, STUDY_LIMITS} from './ledger-study-policy.mjs';
import {waitForStartupReadiness} from './startup-readiness.mjs';
const sys = (level=1, swap=10) => ({available:true,pressureLevel:level,normalLevel:1,warningLevel:2,criticalLevel:3,swapUsedBytes:swap});
const complete = (charge=100, systemMemory=sys()) => ({available:true,identityComplete:true,ledgerMetricComplete:true,lifetimePeaksComplete:true,ledgerChargeSumBytes:charge,systemMemory});
function setup(sample, system=()=>sys(), preflight=sys()) {
  let time=0; const guard=createStudyGuard(preflight);
  return {guard, run:()=>waitForStartupReadiness({sample,system,observeSystem:(s,t)=>guard.observeSystem(s,t),now:()=>time,pause:async ms=>{time+=ms}})};
}
test('retries incomplete census and returns the first complete object', async()=>{
  const good=complete(); let calls=0, systems=0;
  const {run}=setup(()=>++calls===1?{available:false,identityComplete:false,reason:'census spawning',systemMemory:{available:false,reason:'process sample unavailable'}}:good,()=>{systems++;return sys()});
  const result=await run(); assert.equal(result.sample,good); assert.equal(result.ready,true); assert.equal(systems,3); assert.equal(result.attempts[0].sample.reason,'census spawning'); assert.equal(result.attempts[1].at,250);
});
test('missing metrics stop at the bounded deadline',async()=>{
  let systems=0; const {run}=setup(()=>({available:false,identityComplete:false,systemMemory:{available:false,reason:'process sample unavailable'}}),()=>{systems++;return sys()});
  const result=await run(); assert.equal(result.reason,'startup deadline'); assert.equal(result.endedAt,10000); assert.equal(result.attempts.length,40); assert.equal(systems,80);
});
test('hard ledger and system failures stop without retry',async()=>{
  let calls=0; const hard=setup(()=>{calls++;return complete(STUDY_LIMITS.ledgerHardBytes)}); assert.equal((await hard.run()).reason,'ledger hard stop'); assert.equal(calls,1);
  for(const pressure of [sys(3), {available:false}, sys(1,10+STUDY_LIMITS.swapGrowthBytes)]) {let samples=0;const x=setup(()=>{samples++;return complete()},()=>pressure);assert.equal((await x.run()).ready,false);assert.equal(samples,0);}
});
test('guard keeps preflight baseline and warning history across startup and study',async()=>{
  const x=setup(()=>complete(100,sys(2,100)),()=>sys(2,100),sys(1,10)); const result=await x.run();
  assert.equal(x.guard.swapBaseline,10); assert.equal(x.guard.observe(result.sample,0),null);
  assert.equal(x.guard.observe(complete(100,sys(2,100)),15000),'two warning pressure observations at least 15 seconds apart');
  const y=setup(()=>complete(),()=>sys(1,500),sys(1,10));await y.run();assert.equal(y.guard.observeSystem(sys(1,10+STUDY_LIMITS.swapGrowthBytes),1),'swap growth hard stop');
});
test('clock rollback and missing metrics remain fatal after startup',async()=>{
  const x=setup(()=>complete());const r=await x.run();assert.equal(x.guard.observe(r.sample,-1),'invalid or rolled-back observation clock');
  const y=setup(()=>complete());await y.run();assert.equal(y.guard.observe({available:false},1),'missing or incomplete resource metrics');
});
test('a stalled sample is bounded',async()=>{
  const start=Date.now(); let clock=0; const guard=createStudyGuard(sys());
  const result=await waitForStartupReadiness({sample:()=>new Promise(()=>{}),system:()=>sys(),observeSystem:(s,t)=>guard.observeSystem(s,t),now:()=>clock,pause:async()=>{}});
  assert.equal(result.reason,'startup deadline'); assert.ok(Date.now()-start<11000);
});

test('sample system readings stop immediately even when process census is incomplete',async()=>{
  for(const state of [{available:false},sys(3),sys(1,10+STUDY_LIMITS.swapGrowthBytes)]) {
    let samples=0;const x=setup(()=>{samples++;return {available:false,identityComplete:false,systemMemory:state}},()=>sys());
    const r=await x.run();assert.equal(r.ready,false);assert.equal(samples,1);
  }
  const x=setup(()=>({...complete(),systemMemory:{available:false}}));
  assert.equal((await x.run()).reason,'missing or incomplete resource metrics');
});
test('census sentinel requires a fresh valid independent system reading before retry',async()=>{
  const sentinel={available:false,identityComplete:false,reason:'census unavailable',systemMemory:{available:false,reason:'process sample unavailable'}};
  let calls=0;const x=setup(()=>sentinel,()=>++calls===1?sys():{available:false});
  const r=await x.run();assert.equal(r.reason,'missing or incomplete resource metrics');assert.equal(calls,2);assert.equal(r.attempts.length,1);assert.equal(r.attempts[0].sample.reason,'census unavailable');
});

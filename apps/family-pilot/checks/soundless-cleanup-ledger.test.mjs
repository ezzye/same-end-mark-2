import test from 'node:test';
import assert from 'node:assert/strict';
import {recordCleanupFailure, closeSoundlessBrowser} from './soundless-cleanup-ledger.mjs';

test('first cleanup failure and primary failure survive later failures',()=>{
  const result={passed:true,failure:{stage:'media',message:'original'}};
  recordCleanupFailure(result,'page',Error('page timed out'));
  recordCleanupFailure(result,'browser',Error('browser timed out'));
  assert.equal(result.cleanupError,'page timed out');
  assert.deepEqual(result.failure,{stage:'media',message:'original'});
  assert.deepEqual(result.cleanupFailures.map(x=>x.phase),['page','browser']);
  assert.equal(result.passed,false);
});
test('cleanup ledger stays bounded and makes overflow explicit',()=>{
  const result={};for(let i=0;i<20;i++)recordCleanupFailure(result,'context',Error('failure '+i));
  assert.equal(result.cleanupFailures.length,16);assert.equal(result.cleanupFailuresOverflow,true);assert.equal(result.cleanupError,'failure 0');
});

test('15-second failure remains a failure even when owned close later succeeds',async()=>{
  const audit={passed:true},result={passed:true};let calls=0;
  const bounded=async(p,label,ms)=>{calls++;if(calls===1){assert.equal(label,'browser cleanup');assert.equal(ms,undefined);throw Error('browser cleanup timed out');}assert.equal(label,'owned cleanup drain');assert.equal(ms,60000);return p;};
  assert.equal(await closeSoundlessBrowser(result,{close:()=>Promise.resolve(audit)},bounded),false);
  assert.equal(result.cleanupError,'browser cleanup timed out');assert.equal(result.browserAudit,audit);assert.equal(result.passed,false);
});
test('missing owner preserves launch audit and synchronous close failure is recorded',async()=>{
  const audit={passed:false},result={browserAudit:audit,passed:false};
  assert.equal(await closeSoundlessBrowser(result,undefined,()=>{}),false);assert.equal(result.browserAudit,audit);
  const other={};assert.equal(await closeSoundlessBrowser(other,{close(){throw Error('sync close failed')}},()=>{}),false);assert.equal(other.cleanupError,'sync close failed');
});

test('missing owned audit cannot pass',async()=>{const result={passed:true};assert.equal(await closeSoundlessBrowser(result,{close:async()=>undefined},p=>p),false);assert.equal(result.cleanupError,'owned browser audit unavailable');});

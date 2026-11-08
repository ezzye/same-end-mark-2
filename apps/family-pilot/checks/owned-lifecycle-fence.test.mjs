import test from 'node:test';
import assert from 'node:assert/strict';
import {createLifecycleFence} from './owned-lifecycle-fence.mjs';
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}};
test('a context acquired after shutdown is closed and cannot be used',async()=>{
 const fence=createLifecycleFence(),d=deferred();let closed=0;
 const context=fence.acquire(()=>d.promise,async()=>{closed++});
 assert.equal(await fence.shutdown(5),false);d.resolve({});await assert.rejects(context,/after shutdown/);
 assert.equal(await fence.shutdown(100),true);assert.equal(closed,1);
});
test('a cleaner registered after shutdown still runs and is tracked',async()=>{
 const fence=createLifecycleFence(),d=deferred();await fence.shutdown();let done=false;
 fence.register(async()=>{await d.promise;done=true});assert.equal(await fence.shutdown(5),false);d.resolve();assert.equal(await fence.shutdown(100),true);assert(done);
});
test('cleanup failure is never reported as clean',async()=>{
 const fence=createLifecycleFence();fence.register(async()=>{throw Error('failed')});assert.equal(await fence.shutdown(100),false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createAdditionalAiBudget} from './additional-ai-provider-budget.mjs';
test('synchronous reservations bound overlapping work and closing rejects later calls',async()=>{
 const gate=createAdditionalAiBudget();let release;const pause=new Promise(r=>release=r);
 const work=async()=>{if(!gate.reserve())return false;await pause;return gate.open};
 const first=work(),second=work(),third=work();assert.equal(await third,false);assert.equal(gate.reserved,2);gate.close();release();assert.deepEqual(await Promise.all([first,second]),[false,false]);assert.equal(gate.reserve(),false);
});
test('rejects a limit outside the two-call case',()=>{for(const n of [0,3,1.5])assert.throws(()=>createAdditionalAiBudget(n))});

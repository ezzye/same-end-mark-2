import test from 'node:test';
import assert from 'node:assert/strict';
import {reserveAiCredit} from '../infra/ai-credit-budget.mjs';
const grant={id:'verified-grant-1',startMs:1000,endMs:5000,budgetMicroUsd:100};
function memoryStore(rows=new Map()){
 return {rows,async get(key){const row=rows.get(key);return row?structuredClone(row):null},async transact([op]){
  const current=rows.get(op.key);if(current?.version!==op.expected) return false;
  rows.set(op.key,{version:(op.expected??0)+1,data:structuredClone(op.data),expiresAtMs:op.expiresAtMs});return true;
 }};
}
const reserve=(store,options={})=>reserveAiCredit({store,grant,maxMicroUsd:10,nowMs:2000,...options});
test('requires valid grant and active time',async()=>{
 const store=memoryStore();
 for(const bad of [undefined,{}, {...grant,id:''},{...grant,budgetMicroUsd:190_000_001},{...grant,startMs:5000},{...grant,endMs:Infinity}]) assert.equal((await reserve(store,{grant:bad})).reason,'invalid_config');
 for(const n of [0,-1,1.5,Infinity]) assert.equal((await reserve(store,{maxMicroUsd:n})).reason,'invalid_config');
 for(const nowMs of [999,5000,6000]) assert.equal((await reserve(store,{nowMs})).reason,'grant_inactive');
 assert.equal(store.rows.size,0);
});
test('persists reservations and rejects changed configuration',async()=>{
 const store=memoryStore();assert.deepEqual(await reserve(store,{maxMicroUsd:70}),{ok:true,reservedMicroUsd:70,remainingMicroUsd:30});
 const restarted=memoryStore(store.rows);
 assert.equal((await reserve(restarted,{maxMicroUsd:31})).reason,'budget_exhausted');
 assert.equal((await reserve(restarted,{grant:{...grant,budgetMicroUsd:101}})).reason,'grant_mismatch');
 assert.equal((await reserve(restarted,{grant:{...grant,endMs:6000}})).reason,'grant_mismatch');
 assert.equal((await reserve(restarted,{maxMicroUsd:30})).remainingMicroUsd,0);
 assert.equal((await reserve(restarted)).reason,'budget_exhausted');
 assert.ok([...store.rows.values()][0].expiresAtMs>grant.endMs+365*24*60*60*1000);
});
test('atomic concurrent reservations cannot exceed ceiling',async()=>{
 const store=memoryStore();const results=await Promise.all(Array.from({length:40},()=>reserve(store)));
 assert.equal(results.filter(r=>r.ok).length,10);assert.equal(results.filter(r=>r.reason==='budget_exhausted').length,30);
 assert.equal([...store.rows.values()][0].data.reservedMicroUsd,100);
});
test('rejects malformed ledger, errors and persistent contention',async()=>{
 for(const row of [{version:0,data:{}},{version:1,data:null},{version:1,data:{schema:1,grant,reservedMicroUsd:101}},{version:1,data:{schema:1,grant,reservedMicroUsd:1.5}}]){
  const store=memoryStore();await reserve(store);store.rows.set([...store.rows.keys()][0],row);assert.equal((await reserve(store)).reason,'corrupt_ledger');
 }
 assert.equal((await reserve({get:async()=>{throw Error('down')},transact:async()=>true})).reason,'store_unavailable');
 assert.equal((await reserve({get:async()=>null,transact:async()=>{throw Error('down')}})).reason,'store_unavailable');
 assert.equal((await reserve({get:async()=>null,transact:async()=>false})).reason,'store_contention');
});

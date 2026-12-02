import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
const {outputFiles}=await build({entryPoints:['src/follower-removal-sync.ts'],bundle:true,format:'esm',write:false});
const {createFollowerRemovalSync}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const roomA='a'.repeat(22),roomB='b'.repeat(22);
function memory(){const data=new Map();return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)}}
const turn=()=>new Promise(resolve=>setImmediate(resolve));
test('removal reports pending immediately, retries after offline owner returns, and clears only after acknowledgement',async()=>{
 const storage=memory(),states=[];let room=roomA,calls=0,answer=false;
 const options={storage:()=>storage,room:()=>room,publish:async()=>{calls++;return answer},changed:pending=>states.push(pending),now:()=>100};
 const first=createFollowerRemovalSync(options);first.removed();assert.equal(states.at(-1),true);await turn();assert.equal(calls,1);assert.equal(states.at(-1),true);
 first.close();room=undefined;const afterRestart=createFollowerRemovalSync(options);assert.equal(states.at(-1),true);await afterRestart.flush();assert.equal(calls,1);
 room=roomA;answer=true;await afterRestart.flush();assert.equal(calls,2);assert.equal(states.at(-1),false);afterRestart.close();
});
test('a slow old acknowledgement cannot clear a newer removal or another room',async()=>{
 const storage=memory(),states=[],pending=[];let room=roomA;
 const sync=createFollowerRemovalSync({storage:()=>storage,room:()=>room,publish:()=>new Promise(resolve=>pending.push(resolve)),changed:x=>states.push(x),now:()=>100});
 sync.removed();assert.equal(states.at(-1),true);assert.equal(pending.length,1);
 room=roomB;sync.removed();pending.shift()(true);await turn();assert.equal(states.at(-1),true);assert.equal(pending.length,1);
 pending.shift()(true);await turn();assert.equal(states.at(-1),true,'room A remains unacknowledged');
 room=roomA;const retry=sync.flush();assert.equal(pending.length,1);pending.shift()(true);await retry;assert.equal(states.at(-1),false);sync.close();
});
test('removal while no owner room is open stays visibly pending through reload and expires only after old handles can expire',async()=>{
 const storage=memory(),states=[];let time=100;
 const options={storage:()=>storage,room:()=>undefined,publish:async()=>true,changed:x=>states.push(x),now:()=>time};
 const sync=createFollowerRemovalSync(options);sync.removed();assert.equal(states.at(-1),true);sync.close();
 const restored=createFollowerRemovalSync(options);assert.equal(states.at(-1),true);time+=2*86400000;await restored.flush();assert.equal(states.at(-1),false);restored.close();
});

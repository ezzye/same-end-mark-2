import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({entryPoints:['src/piece-window.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {fetchPieceWindow}=await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString('base64')}`);
const tick=()=>new Promise(resolve=>setTimeout(resolve,1));
function rig({length=35,size=8,window=4}={}){
  const calls=[],controller=new AbortController();let closed=false;
  const check=()=>{if(controller.signal.aborted)throw Error('aborted');if(closed)throw Error('closed');};
  const waitFor=async predicate=>{while(!predicate()){check();await tick();}};
  const result=fetchPieceWindow(length,size,window,(index,n,callback)=>calls.push({index,n,callback}),waitFor,check);
  return {calls,result,abort:()=>controller.abort(),close:()=>{closed=true;}};
}
test('four outstanding requests assemble out of order and request only the final short length',async()=>{
  const {calls,result}=rig();assert.equal(calls.length,4);assert.deepEqual(calls.map(x=>x.index),[0,1,2,3]);
  calls[2].callback(null,new Uint8Array(8).fill(3));calls[0].callback(null,new Uint8Array(8).fill(1));await tick();assert.equal(calls.length,5);assert.equal(calls[4].n,3);
  calls[4].callback(null,new Uint8Array(3).fill(5));calls[3].callback(null,new Uint8Array(8).fill(4));calls[1].callback(null,new Uint8Array(8).fill(2));
  assert.deepEqual([...await result],[...new Uint8Array(8).fill(1),...new Uint8Array(8).fill(2),...new Uint8Array(8).fill(3),...new Uint8Array(8).fill(4),5,5,5]);
});
test('window 1 preserves serial requests',async()=>{const {calls,result}=rig({length:17,window:1});assert.equal(calls.length,1);for(let i=0;i<3;i++){calls[i].callback(null,new Uint8Array(calls[i].n).fill(i));await tick();assert.ok(calls.length<=i+2);}assert.equal((await result).length,17);});
test('failed or short piece stops scheduling and late callbacks are ignored',async()=>{for(const mode of ['error','short']){const {calls,result}=rig();calls[0].callback(mode==='error'?Error('piece failed'):null,mode==='short'?new Uint8Array(1):undefined);await assert.rejects(result,mode==='error'?/piece failed/:/short piece/);for(const c of calls.slice(1))c.callback(null,new Uint8Array(c.n));await tick();assert.equal(calls.length,4);}});
for(const action of ['abort','close'])test(`${action} stops new requests and consumes late callbacks`,async()=>{const r=rig();r[action]();await assert.rejects(r.result,new RegExp(action==='abort'?'aborted':'closed'));for(const c of r.calls)c.callback(null,new Uint8Array(c.n));await tick();assert.equal(r.calls.length,4);});
test('window limit is enforced',async()=>{for(const window of [0,5,1.5])await assert.rejects(fetchPieceWindow(10,8,window,()=>{},async()=>{},()=>{}),/invalid piece window/);});
test('synchronous request error does not start later pieces',async()=>{let calls=0;await assert.rejects(fetchPieceWindow(32,8,4,(_i,_n,cb)=>{calls++;cb(Error('failed'));},async()=>{},()=>{}),/failed/);assert.equal(calls,1);});
test('the outstanding request count never exceeds the configured window',async()=>{
  const {calls,result}=rig({length:123,size:8,window:4});let delivered=0,max=0;
  while(delivered<16){max=Math.max(max,calls.length-delivered);assert.ok(calls.length-delivered<=4);const request=calls[delivered++];assert.ok(request);request.callback(null,new Uint8Array(request.n));await tick();}
  assert.equal((await result).length,123);assert.equal(max,4);
});
test('reverified initial pieces are skipped and the final short piece is requested',async()=>{
 const calls=[];const initial=new Map([[0,new Uint8Array(8).fill(1)],[2,new Uint8Array(8).fill(3)]]);
 const result=fetchPieceWindow(27,8,4,(index,n,cb)=>calls.push({index,n,cb}),async predicate=>{while(!predicate())await tick()},()=>{},initial);
 assert.deepEqual(calls.map(x=>[x.index,x.n]),[[1,8],[3,3]]);
 for(const call of calls)call.cb(null,new Uint8Array(call.n).fill(call.index+1));
 assert.deepEqual([...await result],[...new Uint8Array(8).fill(1),...new Uint8Array(8).fill(2),...new Uint8Array(8).fill(3),4,4,4]);
});

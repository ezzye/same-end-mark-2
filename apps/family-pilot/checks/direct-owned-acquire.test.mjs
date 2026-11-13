import test from 'node:test';import assert from 'node:assert/strict';import {acquireOwned} from './direct-owned-acquire.mjs';
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
test('successful acquisition is owned by the caller',async()=>{let closed=0;const value={id:1},late=[];assert.equal(await acquireOwned(Promise.resolve(value),100,()=>closed++,p=>late.push(p)),value);assert.equal(closed,0);assert.equal(late.length,0)});
test('late launch, context and listening socket each close when they eventually appear',async()=>{for(const kind of ['browser','context','listener']){const d=deferred(),late=[],closed=[];await assert.rejects(acquireOwned(d.promise,5,v=>closed.push(v),p=>late.push(p)),/deadline/);assert.equal(late.length,1);d.resolve(kind);await late[0];assert.deepEqual(closed,[kind])}});
test('late cleanup failure remains observable and acquisition failure does not leak',async()=>{const d=deferred(),late=[];await assert.rejects(acquireOwned(d.promise,5,()=>{throw Error('close failure')},p=>late.push(p)),/deadline/);d.resolve('late');await assert.rejects(late[0],/close failure/);await assert.rejects(acquireOwned(Promise.reject(Error('launch failure')),100,()=>{},()=>{}),/launch failure/)});

test('cleanup watchdog records success, failure and unresolved state without stopping late cleanup',async()=>{
 const {settleCleanup}=await import('./direct-owned-acquire.mjs');assert.equal((await settleCleanup(async()=>42,100)).status,'closed');assert.equal((await settleCleanup(async()=>{throw Error('failed')},100)).status,'failed');
 const d=deferred();let closed=false;const result=await settleCleanup(async()=>{await d.promise;closed=true},5);assert.equal(result.status,'unknown');assert.equal(closed,false);d.resolve();await new Promise(resolve=>setImmediate(resolve));assert.equal(closed,true);
});
test('resource resolving after shutdown but before acquisition timeout is disposed and tracked until settlement',async()=>{
 const acquired=deferred(),disposed=deferred(),late=[];let closing=false,adopted=false,closeCalls=0;
 const pending=acquireOwned(acquired.promise,1000,()=>{closeCalls++;return disposed.promise},p=>late.push(p),{isClosing:()=>closing,adopt:()=>{adopted=true}});
 closing=true;acquired.resolve('browser');await assert.rejects(pending,/shutdown/);assert.equal(adopted,false);assert.equal(closeCalls,1);assert.equal(late.length,1);
 let settled=false;late[0].then(()=>settled=true);await new Promise(resolve=>setImmediate(resolve));assert.equal(settled,false);disposed.resolve();await late[0];assert.equal(settled,true);
});
test('adoption happens synchronously before acquired ownership is returned',async()=>{let adopted;const result=await acquireOwned(Promise.resolve('context'),100,()=>{},()=>{},{isClosing:()=>false,adopt:v=>{adopted=v}});assert.equal(result,'context');assert.equal(adopted,'context')});

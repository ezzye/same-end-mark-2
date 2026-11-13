import test from 'node:test';import assert from 'node:assert/strict';import {acquireOwned} from './editorial-owned-acquire.mjs';
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
test('successful acquisition is owned by the caller',async()=>{let closed=0;const value={id:1},late=[];assert.equal(await acquireOwned(Promise.resolve(value),100,()=>closed++,p=>late.push(p)),value);assert.equal(closed,0);assert.equal(late.length,0)});
test('late launch, context and listening socket each close when they eventually appear',async()=>{for(const kind of ['browser','context','listener']){const d=deferred(),late=[],closed=[];await assert.rejects(acquireOwned(d.promise,5,v=>closed.push(v),p=>late.push(p)),/deadline/);assert.equal(late.length,1);d.resolve(kind);await late[0];assert.deepEqual(closed,[kind])}});
test('late cleanup failure remains observable and acquisition failure does not leak',async()=>{const d=deferred(),late=[];await assert.rejects(acquireOwned(d.promise,5,()=>{throw Error('close failure')},p=>late.push(p)),/deadline/);d.resolve('late');await assert.rejects(late[0],/close failure/);await assert.rejects(acquireOwned(Promise.reject(Error('launch failure')),100,()=>{},()=>{}),/launch failure/)});

test('cleanup watchdog records success, failure and unresolved state without stopping late cleanup',async()=>{
 const {settleCleanup}=await import('./editorial-owned-acquire.mjs');assert.equal((await settleCleanup(async()=>42,100)).status,'closed');assert.equal((await settleCleanup(async()=>{throw Error('failed')},100)).status,'failed');
 const d=deferred();let closed=false;const result=await settleCleanup(async()=>{await d.promise;closed=true},5);assert.equal(result.status,'unknown');assert.equal(closed,false);d.resolve();await new Promise(resolve=>setImmediate(resolve));assert.equal(closed,true);
});

test('capture host uses exactly the owned profile regular context',async()=>{
 const {ownedRegularContext}=await import('./editorial-owned-acquire.mjs'),regular={name:'owned-profile'};
 assert.equal(ownedRegularContext({contexts:()=>[regular]}),regular);
 for(const entries of [[],[regular,{}]])assert.throws(()=>ownedRegularContext({contexts:()=>entries}),/exactly one/);
});

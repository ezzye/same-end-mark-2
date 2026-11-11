import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const b=await build({entryPoints:['src/clip-resume-pool.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createClipResumePool}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
const d=(infoHash,lengthBytes)=>({infoHash,lengthBytes});
test('snapshot counts unique pieces including manifest and short final piece, then expires',()=>{
 let t=0;const p=createClipResumePool(100,100,()=>t,()=>t),h=p.begin('p','original',1000,30,0),m=h.object(d('manifest',5),4),v=h.object(d('media',9),4);
 assert(m.put(0,new Uint8Array(4)));assert(m.put(1,new Uint8Array(1)));assert(v.put(2,new Uint8Array(1)));assert(v.put(2,new Uint8Array(1)));assert.deepEqual(h.snapshot(),{reserved:30,presentBytes:6});
 t=100;assert.equal(h.snapshot(),undefined);assert.equal(p.reserved,0);
});
test('same family shares aggregate budget; stale handles cannot clear or mutate replacements',()=>{
 const p=createClipResumePool(100,1000,()=>0,()=>0),old=p.begin('p','o',5000,30,20),lease=old.object(d('a',4),4);
 const child=p.begin('p','c',5000,40,20);assert.equal(p.reserved,70);assert.throws(()=>p.begin('q','x',5000,1,0));assert.throws(()=>p.begin('p','x',5000,1,0));
 old.clear();const next=p.begin('p','o',5000,30,20);old.clear();assert.equal(lease.put(0,new Uint8Array(4)),false);assert(next.alive());assert(child.alive());assert.equal(p.reserved,70);
 assert.throws(()=>p.begin('p','c',5000,41,0));
});
test('admission refuses quota without changing existing reservations',()=>{
 const p=createClipResumePool(100,1000,()=>0,()=>0),h=p.begin('p','o',5000,50,20);assert.throws(()=>p.begin('p','c',5000,31,20));assert(h.alive());assert.equal(p.reserved,50);
});
test('atomic replacement refuses an expired owner without subtracting another reservation',()=>{
 let t=0;const p=createClipResumePool(100,1000,()=>t,()=>t),old=p.begin('p','o',50,30,0),child=p.begin('p','c',500,40,0);
 assert.equal(p.reservedExcluding(old),40);t=50;assert.throws(()=>p.reservedExcluding(old),/expired/);assert.equal(p.reserved,40);assert(child.alive());
});

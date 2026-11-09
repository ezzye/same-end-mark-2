import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({entryPoints:['src/clip-resume.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createClipResume}=await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString('base64')}`);
const descriptor=(hash='a',length=7)=>({kind:'media',track:'muxed',sequence:1,mediaStartMs:0,durationMs:1,mime:'video/mp4',codecConfigId:'x',lengthBytes:length,infoHash:hash,sha256:'sha'});

test('copies pieces, enforces reservation and fences stale leases',()=>{
 let now=0;const store=createClipResume(12,100,()=>now);store.begin('signed card',1000,10);
 const lease=store.object(descriptor(),4);const input=Uint8Array.of(1,2,3,4);assert.equal(lease.put(0,input),true);input[0]=9;
 const copy=lease.get(0);assert.deepEqual([...copy],[1,2,3,4]);copy[0]=8;assert.equal(lease.get(0)[0],1);
 assert.equal(lease.put(1,Uint8Array.of(5,6,7)),true);assert.deepEqual([...lease.get(1)],[5,6,7]);
 assert.throws(()=>store.object(descriptor('b',4),4),/reservation/);assert.equal(lease.put(0,input),false);assert.equal(store.reserved,0);
});

test('identity, expiry, TTL, and descriptor changes invalidate old leases',()=>{
 let now=1;const store=createClipResume(20,10,()=>now);store.begin('card one',100,10);const old=store.object(descriptor(),4);old.put(0,Uint8Array.of(1,2,3,4));
 store.begin('card two',100,10);assert.equal(old.get(0),undefined);assert.equal(old.put(0,Uint8Array.of(1,2,3,4)),false);
 const next=store.object(descriptor(),4);assert.throws(()=>store.object({...descriptor(),sha256:'other'},4),/descriptor/);assert.equal(next.alive(),false);
 store.begin('card two',100,10);const timed=store.object(descriptor(),4);now=11;assert.equal(timed.alive(),false);assert.equal(store.reserved,0);
 store.begin('card two',12,10);const expired=store.object(descriptor(),4);now=12;assert.equal(expired.alive(),false);
});

test('limits, index, final piece and piece size are checked',()=>{
 const store=createClipResume(10,10,()=>0);assert.throws(()=>store.begin('x',20,11),/reservation/);store.begin('x',20,7);
 const lease=store.object(descriptor(),4);assert.throws(()=>lease.put(1,Uint8Array.of(1)),/length/);assert.throws(()=>lease.put(2,new Uint8Array(4)),/piece/);
 assert.throws(()=>store.object(descriptor(),2),/descriptor/);assert.equal(lease.alive(),false);
});

test('wall clock rollback cannot extend the original lifetime and forward jumps expire it',()=>{
 let wall=1000,mono=50;const store=createClipResume(20,100,()=>wall,()=>mono);
 store.begin('card',5000,7);const lease=store.object(descriptor(),4);lease.put(0,Uint8Array.of(1,2,3,4));
 wall=900;mono=149;store.begin('card',5000,7);assert.equal(lease.alive(),true);
 mono=150;assert.equal(lease.alive(),false);assert.equal(store.reserved,0);
 wall=1000;mono=200;store.begin('card',5000,7);const jumped=store.object(descriptor(),4);wall=1100;assert.equal(jumped.alive(),false);
 wall=1200;mono=300;store.begin('card',1210,7);const expiry=store.object(descriptor(),4);wall=1210;assert.equal(expiry.alive(),false);
});

test('an invalidated all-seeded window cannot return its assembled bytes',async()=>{
 const built=await build({entryPoints:['src/piece-window.ts'],bundle:true,platform:'node',format:'esm',write:false});
 const {fetchPieceWindow}=await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString('base64')}`);
 let requests=0;await assert.rejects(fetchPieceWindow(3,4,1,()=>requests++,async()=>{},()=>{throw Error('revoked')},new Map([[0,Uint8Array.of(1,2,3)]])),/revoked/);assert.equal(requests,0);
});

test('same-identity retries cannot renew the original five-minute lease',()=>{
 let now=1000;const store=createClipResume(20,300000,()=>now,()=>now);
 store.begin('signed card',1000000,7);const lease=store.object(descriptor(),4);lease.put(0,Uint8Array.of(1,2,3,4));
 now=121000;store.begin('signed card',1000000,7);assert.equal(lease.alive(),true);
 now=300999;store.begin('signed card',1000000,7);assert.equal(lease.alive(),true);
 now=301000;assert.equal(lease.alive(),false);assert.equal(store.reserved,0);
});

import test from 'node:test';import assert from 'node:assert/strict';import {webcrypto,randomBytes} from 'node:crypto';import {createPublisherPostRegistry} from '../publisher-post-client.mjs';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});const key=()=>randomBytes(32).toString('base64url');
function setup(){let wall=1000000,mono=0;const expires=wall+600000,entry={member:'a'.repeat(64),sourceKey:key(),generation:1,clipId:key(),cardSha256:'b'.repeat(64),committedAtMs:wall,expiresAtMs:wall+120000},r=createPublisherPostRegistry({roomExpiresAtMs:expires,now:()=>wall,monotonic:()=>mono});return {r,entry,expires,advance:n=>{wall+=n;mono+=n},rollback:n=>{wall-=n},snapshot(nonce,extra={}){return {type:'publisher-post-snapshot',nonce,revision:1,asOfMs:wall,roomExpiresAtMs:expires,entries:[entry],...extra}}}}
test('only a fresh nonce-correlated index authorises exact metadata; expiry and clock rollback fail closed',()=>{const f=setup(),a=f.r.beginSync();assert.throws(()=>f.r.reconcile(f.snapshot(key())),/snapshot/);f.r.reconcile(f.snapshot(a.nonce));assert.equal(f.r.find(f.entry.clipId).entry.cardSha256,f.entry.cardSha256);f.advance(30000);assert.equal(f.r.find(f.entry.clipId),undefined);const b=f.r.beginSync();f.r.reconcile(f.snapshot(b.nonce));assert(f.r.find(f.entry.clipId));f.rollback(1);assert.equal(f.r.find(f.entry.clipId),undefined);assert.throws(()=>f.r.beginSync(),/rollback/)});
test('rejects lower revisions, malformed entries and conflicting same-revision snapshots',()=>{const f=setup(),a=f.r.beginSync();f.r.reconcile(f.snapshot(a.nonce));let b=f.r.beginSync();assert.throws(()=>f.r.reconcile(f.snapshot(b.nonce,{revision:0})),/Stale/);b=f.r.beginSync();assert.throws(()=>f.r.reconcile(f.snapshot(b.nonce,{entries:[{...f.entry,cardSha256:'c'.repeat(64)}]})),/Conflicting/);b=f.r.beginSync();assert.throws(()=>f.r.reconcile(f.snapshot(b.nonce,{entries:[{...f.entry,sourceKey:'bad'}]})),/entry/)});
test('time spent on the index request is charged against its freshness lease',()=>{const f=setup(),a=f.r.beginSync();f.advance(29999);f.r.reconcile(f.snapshot(a.nonce));assert(f.r.find(f.entry.clipId));f.advance(1);assert.equal(f.r.find(f.entry.clipId),undefined);const b=f.r.beginSync();f.advance(30000);assert.throws(()=>f.r.reconcile(f.snapshot(b.nonce)),/timed out/)});


test('expanded snapshots require explicit client capability and retain legacy validation',()=>{
 const f=setup(),entries=Array.from({length:9},(_,i)=>({...f.entry,clipId:key(),cardSha256:String(i).repeat(64)})),legacy=f.r,old=legacy.beginSync();assert.throws(()=>legacy.reconcile(f.snapshot(old.nonce,{entries})),/capacity/);const expanded=createPublisherPostRegistry({roomExpiresAtMs:f.expires,now:()=>1000000,monotonic:()=>0,maxPerSource:32}),request=expanded.beginSync();assert.equal(expanded.reconcile(f.snapshot(request.nonce,{entries})),true);assert.equal(expanded.entries().length,9);
});

test('caption index is negotiated, parent-scoped, revision-fenced and expires with freshness',()=>{
 let wall=1000000,mono=0;const expires=wall+600000,entry={member:'a'.repeat(64),sourceKey:key(),generation:1,clipId:key(),cardSha256:'b'.repeat(64),committedAtMs:wall,expiresAtMs:wall+120000},r=createPublisherPostRegistry({roomExpiresAtMs:expires,now:()=>wall,monotonic:()=>mono,maxPerSource:32,includeCaptions:true});
 const snapshot=(nonce,extra={})=>({type:'publisher-post-snapshot',nonce,revision:1,asOfMs:wall,roomExpiresAtMs:expires,entries:[entry],captions:[{clipId:entry.clipId,captionSha256:'c'.repeat(64)}],...extra});
 let req=r.beginSync();assert.throws(()=>r.reconcile(snapshot(req.nonce,{captions:[{clipId:key(),captionSha256:'c'.repeat(64)}]})),/caption/);req=r.beginSync();assert.throws(()=>r.reconcile(snapshot(req.nonce,{captions:[{clipId:entry.clipId,captionSha256:'c'.repeat(64),extra:true}]})),/caption/);
 req=r.beginSync();r.reconcile(snapshot(req.nonce));assert.equal(r.caption(entry.clipId).captionSha256,'c'.repeat(64));req=r.beginSync();assert.throws(()=>r.reconcile(snapshot(req.nonce,{captions:[{clipId:entry.clipId,captionSha256:'d'.repeat(64)}]})),/Conflicting/);wall+=30000;mono+=30000;assert.equal(r.caption(entry.clipId),undefined);
});

test('accepts a room-bound post beyond thirty minutes while rejecting beyond-room expiry',()=>{
 const f=setup(),r=createPublisherPostRegistry({roomExpiresAtMs:1000000+7200000,now:()=>1000000,monotonic:()=>0});
 const roomExpiresAtMs=1000000+7200000,entry={...f.entry,expiresAtMs:roomExpiresAtMs};let req=r.beginSync();
 assert.throws(()=>r.reconcile(f.snapshot(req.nonce,{roomExpiresAtMs,entries:[{...entry,expiresAtMs:roomExpiresAtMs+1}]})),/entry/);
 req=r.beginSync();assert(r.reconcile(f.snapshot(req.nonce,{roomExpiresAtMs,entries:[entry]})));assert.equal(r.find(entry.clipId).entry.expiresAtMs,roomExpiresAtMs);
});

test('rendition index is negotiated, parent-scoped, revision-fenced and expires with freshness',()=>{
 let wall=1000000,mono=0;const expires=wall+600000,entry={member:'a'.repeat(64),sourceKey:key(),generation:1,clipId:key(),cardSha256:'b'.repeat(64),committedAtMs:wall,expiresAtMs:wall+120000},r=createPublisherPostRegistry({roomExpiresAtMs:expires,now:()=>wall,monotonic:()=>mono,maxPerSource:32,includeRenditions:true});
 const snapshot=(nonce,extra={})=>({type:'publisher-post-snapshot',nonce,revision:1,asOfMs:wall,roomExpiresAtMs:expires,entries:[entry],renditions:[{clipId:entry.clipId,renditionSha256:'c'.repeat(64)}],...extra});
 let req=r.beginSync();assert.throws(()=>r.reconcile(snapshot(req.nonce,{renditions:[{clipId:key(),renditionSha256:'c'.repeat(64)}]})),/rendition/);req=r.beginSync();assert.throws(()=>r.reconcile(snapshot(req.nonce,{renditions:[{clipId:entry.clipId,renditionSha256:'c'.repeat(64),extra:true}]})),/rendition/);
 req=r.beginSync();r.reconcile(snapshot(req.nonce));assert.equal(r.rendition(entry.clipId).renditionSha256,'c'.repeat(64));req=r.beginSync();assert.throws(()=>r.reconcile(snapshot(req.nonce,{renditions:[{clipId:entry.clipId,renditionSha256:'d'.repeat(64)}]})),/Conflicting/);wall+=30000;mono+=30000;assert.equal(r.rendition(entry.clipId),undefined);
});

test('suspended rendition proof fails closed while preserving revision conflict fence',()=>{
 const f=setup(),r=createPublisherPostRegistry({roomExpiresAtMs:f.expires,now:()=>1000000,monotonic:()=>0,maxPerSource:32,includeRenditions:true});
 let req=r.beginSync();r.reconcile(f.snapshot(req.nonce,{renditions:[{clipId:f.entry.clipId,renditionSha256:'c'.repeat(64)}]}));assert(r.rendition(f.entry.clipId));r.suspend();assert.equal(r.rendition(f.entry.clipId),undefined);
 req=r.beginSync();assert.throws(()=>r.reconcile(f.snapshot(req.nonce,{renditions:[{clipId:f.entry.clipId,renditionSha256:'d'.repeat(64)}]})),/Conflicting/);assert.equal(r.rendition(f.entry.clipId),undefined);
 req=r.beginSync();r.reconcile(f.snapshot(req.nonce,{renditions:[{clipId:f.entry.clipId,renditionSha256:'c'.repeat(64)}]}));assert(r.rendition(f.entry.clipId));
});

test('audio index is negotiated, parent-scoped, revision-fenced and expires with freshness',()=>{
 let wall=1000000,mono=0;const expires=wall+600000,entry={member:'a'.repeat(64),sourceKey:key(),generation:1,clipId:key(),cardSha256:'b'.repeat(64),committedAtMs:wall,expiresAtMs:wall+120000},r=createPublisherPostRegistry({roomExpiresAtMs:expires,now:()=>wall,monotonic:()=>mono,maxPerSource:32,includeAudio:true});
 const snapshot=(nonce,extra={})=>({type:'publisher-post-snapshot',nonce,revision:1,asOfMs:wall,roomExpiresAtMs:expires,entries:[entry],audio:[{clipId:entry.clipId,audioSha256:'c'.repeat(64)}],...extra});
 let req=r.beginSync();assert.throws(()=>r.reconcile(snapshot(req.nonce,{audio:[{clipId:key(),audioSha256:'c'.repeat(64)}]})),/audio/);req=r.beginSync();assert.throws(()=>r.reconcile(snapshot(req.nonce,{audio:[{clipId:entry.clipId,audioSha256:'c'.repeat(64),extra:true}]})),/audio/);
 req=r.beginSync();r.reconcile(snapshot(req.nonce));assert.equal(r.audio(entry.clipId).audioSha256,'c'.repeat(64));req=r.beginSync();assert.throws(()=>r.reconcile(snapshot(req.nonce,{audio:[{clipId:entry.clipId,audioSha256:'d'.repeat(64)}]})),/Conflicting/);wall+=30000;mono+=30000;assert.equal(r.audio(entry.clipId),undefined);
});

test('suspended audio proof fails closed while preserving revision conflict fence',()=>{
 const f=setup(),r=createPublisherPostRegistry({roomExpiresAtMs:f.expires,now:()=>1000000,monotonic:()=>0,maxPerSource:32,includeAudio:true});
 let req=r.beginSync();r.reconcile(f.snapshot(req.nonce,{audio:[{clipId:f.entry.clipId,audioSha256:'c'.repeat(64)}]}));assert(r.audio(f.entry.clipId));r.suspend();assert.equal(r.audio(f.entry.clipId),undefined);
 req=r.beginSync();assert.throws(()=>r.reconcile(f.snapshot(req.nonce,{audio:[{clipId:f.entry.clipId,audioSha256:'d'.repeat(64)}]})),/Conflicting/);assert.equal(r.audio(f.entry.clipId),undefined);
 req=r.beginSync();r.reconcile(f.snapshot(req.nonce,{audio:[{clipId:f.entry.clipId,audioSha256:'c'.repeat(64)}]}));assert(r.audio(f.entry.clipId));
});

test('still index is negotiated, parent-scoped, revision-fenced and expires with freshness',()=>{
 let wall=1000000,mono=0;const expires=wall+600000,entry={member:'a'.repeat(64),sourceKey:key(),generation:1,clipId:key(),cardSha256:'b'.repeat(64),committedAtMs:wall,expiresAtMs:wall+120000},r=createPublisherPostRegistry({roomExpiresAtMs:expires,now:()=>wall,monotonic:()=>mono,maxPerSource:32,includeStills:'primary'});
 const snapshot=(nonce,extra={})=>({type:'publisher-post-snapshot',nonce,revision:1,asOfMs:wall,roomExpiresAtMs:expires,entries:[entry],stills:[{clipId:entry.clipId,stillSha256:'c'.repeat(64)}],...extra});
 let req=r.beginSync();assert.throws(()=>r.reconcile(snapshot(req.nonce,{stills:[{clipId:key(),stillSha256:'c'.repeat(64)}]})),/still/);req=r.beginSync();assert.throws(()=>r.reconcile(snapshot(req.nonce,{stills:[{clipId:entry.clipId,stillSha256:'c'.repeat(64),extra:true}]})),/still/);
 req=r.beginSync();r.reconcile(snapshot(req.nonce));assert.equal(r.still(entry.clipId).stillSha256,'c'.repeat(64));req=r.beginSync();assert.throws(()=>r.reconcile(snapshot(req.nonce,{stills:[{clipId:entry.clipId,stillSha256:'d'.repeat(64)}]})),/Conflicting/);wall+=30000;mono+=30000;assert.equal(r.still(entry.clipId),undefined);
});

test('suspended still proof fails closed while preserving revision conflict fence',()=>{
 const f=setup(),r=createPublisherPostRegistry({roomExpiresAtMs:f.expires,now:()=>1000000,monotonic:()=>0,maxPerSource:32,includeStills:'primary'});
 let req=r.beginSync();r.reconcile(f.snapshot(req.nonce,{stills:[{clipId:f.entry.clipId,stillSha256:'c'.repeat(64)}]}));assert(r.still(f.entry.clipId));r.suspend();assert.equal(r.still(f.entry.clipId),undefined);
 req=r.beginSync();assert.throws(()=>r.reconcile(f.snapshot(req.nonce,{stills:[{clipId:f.entry.clipId,stillSha256:'d'.repeat(64)}]})),/Conflicting/);assert.equal(r.still(f.entry.clipId),undefined);
 req=r.beginSync();r.reconcile(f.snapshot(req.nonce,{stills:[{clipId:f.entry.clipId,stillSha256:'c'.repeat(64)}]}));assert(r.still(f.entry.clipId));
});
test('still proof expires during a timed-out refresh',()=>{
 let wall=1000000,mono=0;const expires=wall+120000,entry={member:'a'.repeat(64),sourceKey:key(),generation:1,clipId:key(),cardSha256:'b'.repeat(64),committedAtMs:wall,expiresAtMs:wall+60000},r=createPublisherPostRegistry({roomExpiresAtMs:expires,now:()=>wall,monotonic:()=>mono,maxPerSource:32,includeStills:'extra'});
 let req=r.beginSync();const snap=n=>({type:'publisher-post-snapshot',nonce:n,revision:1,asOfMs:1000000,roomExpiresAtMs:expires,entries:[entry],stills:[{clipId:entry.clipId,stillSha256:'c'.repeat(64)}]});r.reconcile(snap(req.nonce));req=r.beginSync();wall+=30000;mono+=30000;assert.throws(()=>r.reconcile(snap(req.nonce)),/timed out/);assert.equal(r.still(entry.clipId),undefined);
});

test('v2 rung snapshot is separately negotiated, parent-scoped and revision-fenced',()=>{
 const f=setup(),r=createPublisherPostRegistry({roomExpiresAtMs:f.expires,now:()=>1000000,monotonic:()=>0,maxPerSource:32,includeRenditions:'tiny'});
 let req=r.beginSync();assert.throws(()=>r.reconcile(f.snapshot(req.nonce,{renditionsV2:[{clipId:key(),renditionSha256:'c'.repeat(64)}]})),/rendition/);
 req=r.beginSync();r.reconcile(f.snapshot(req.nonce,{renditionsV2:[{clipId:f.entry.clipId,renditionSha256:'c'.repeat(64)}]}));assert.equal(r.rendition(f.entry.clipId).renditionSha256,'c'.repeat(64));
 req=r.beginSync();assert.throws(()=>r.reconcile(f.snapshot(req.nonce,{renditionsV2:[{clipId:f.entry.clipId,renditionSha256:'d'.repeat(64)}]})),/Conflicting/);
});

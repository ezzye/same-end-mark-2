import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const built=await build({entryPoints:['src/clip-storage.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {openClipStorage,fitsClipDiskQuota,planDiskEvictions}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
test('unsupported storage rejects instead of claiming persistence',async()=>{const previous=Object.getOwnPropertyDescriptor(globalThis,'indexedDB');try{delete globalThis.indexedDB;await assert.rejects(openClipStorage('room','key'),/unavailable/i)}finally{if(previous)Object.defineProperty(globalThis,'indexedDB',previous)}});
test('a stalled request times out, aborts and cannot write after a late callback',async()=>{const previous=Object.getOwnPropertyDescriptor(globalThis,'indexedDB'),native=globalThis.setTimeout;let outstanding,aborted=0,writes=0,closed=0;const store={get(){outstanding={};return outstanding},put(){writes++}},tx={objectStore:()=>store,abort(){aborted++}},db={objectStoreNames:Object.assign(['namespaces-v2','clips-v2','parts-v2'],{contains(n){return this.includes(n)}}),transaction:()=>tx,close(){closed++}};globalThis.indexedDB={open(){const r={result:db};queueMicrotask(()=>r.onsuccess());return r}};globalThis.setTimeout=(fn,ms,...args)=>native(fn,ms>=5000?15:ms,...args);try{await assert.rejects(openClipStorage('room','key'),/timed out/i);assert(aborted>0);assert(closed>0);outstanding.result=undefined;outstanding.onsuccess();await new Promise(r=>native(r,5));assert.equal(writes,0)}finally{globalThis.setTimeout=native;if(previous)Object.defineProperty(globalThis,'indexedDB',previous);else delete globalThis.indexedDB}});
test('a blocked deletion times out and aborts a later upgrade without deleting',async()=>{const previous=Object.getOwnPropertyDescriptor(globalThis,'indexedDB'),native=globalThis.setTimeout;let upgrade,aborted=0,writes=0;const tx={abort(){aborted++},objectStore(){writes++;throw Error('must not write')}};const db={version:1,objectStoreNames:Object.assign(['namespaces-v2','clips-v2','parts-v2'],{contains(n){return this.includes(n)}}),close(){}};globalThis.indexedDB={open(name,version){const r={result:db};if(version===undefined)queueMicrotask(()=>r.onsuccess());else upgrade=r;return r}};globalThis.setTimeout=(fn,ms,...args)=>native(fn,ms>=5000?15:ms,...args);try{const {deleteClipStorage}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));await assert.rejects(deleteClipStorage('room','key'),/blocked/i);upgrade.transaction=tx;upgrade.onupgradeneeded();assert.equal(aborted,1);assert.equal(writes,0)}finally{globalThis.setTimeout=native;if(previous)Object.defineProperty(globalThis,'indexedDB',previous);else delete globalThis.indexedDB}});

test('metadata-only quota policy bounds total bytes and room count',()=>{const mib=1024*1024;assert.equal(fitsClipDiskQuota(96*mib,11,32*mib),true);assert.equal(fitsClipDiskQuota(96*mib+1,11,32*mib),false);assert.equal(fitsClipDiskQuota(1,64,1),false);for(const n of [-1,NaN,Infinity,Number.MAX_SAFE_INTEGER])assert.equal(fitsClipDiskQuota(n,0,1),false)});
test('a same-version open without upgrade retries with a freshly discovered version',async()=>{const previous=Object.getOwnPropertyDescriptor(globalThis,'indexedDB'),oldRange=globalThis.IDBKeyRange;let currentVersion=1,discovery=0,upgrade=0,writes=0;globalThis.IDBKeyRange={bound:()=>({})};const db=()=>({version:currentVersion,objectStoreNames:Object.assign(['namespaces-v2','clips-v2','parts-v2'],{contains(n){return this.includes(n)}}),close(){}});const makeRequest=value=>{const r={result:value};queueMicrotask(()=>r.onsuccess());return r};const names={get:()=>makeRequest(undefined),put:()=>writes++},empty={openCursor:()=>makeRequest(null),openKeyCursor:()=>makeRequest(null),delete(){}},tx={objectStore:name=>name==='namespaces-v2'?names:empty,abort(){}};empty.transaction=tx;globalThis.indexedDB={open(name,version){if(version===undefined){discovery++;const r={result:db()};queueMicrotask(()=>r.onsuccess());return r}upgrade++;if(upgrade===1){currentVersion=version;const r={result:db()};queueMicrotask(()=>r.onsuccess());return r}const r={result:db(),transaction:tx};queueMicrotask(()=>{r.onupgradeneeded();setTimeout(()=>{tx.oncomplete();r.onsuccess()},0)});return r}};try{const {deleteClipStorage}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));await deleteClipStorage('room','key');assert.equal(discovery,2);assert.equal(upgrade,2);assert.equal(writes,1)}finally{globalThis.IDBKeyRange=oldRange;if(previous)Object.defineProperty(globalThis,'indexedDB',previous);else delete globalThis.indexedDB}});
test('repeated superseded upgrades stop after the bounded retry limit',async()=>{const previous=Object.getOwnPropertyDescriptor(globalThis,'indexedDB');let current=1,opens=0;globalThis.indexedDB={open(name,version){const r={result:{version:current,objectStoreNames:Object.assign(['namespaces-v2','clips-v2','parts-v2'],{contains(n){return this.includes(n)}}),close(){}}};if(version!==undefined){opens++;current=version;r.result.version=current}queueMicrotask(()=>r.onsuccess());return r}};try{const {deleteClipStorage}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));await assert.rejects(deleteClipStorage('room','key'),/changed the database version/);assert.equal(opens,3)}finally{if(previous)Object.defineProperty(globalThis,'indexedDB',previous);else delete globalThis.indexedDB}});

test('rolling quota chooses oldest unprotected records from this room only',()=>{const m=1024*1024;const candidates=[{id:'old',bytes:10*m,issuedAtMs:1},{id:'pinned',bytes:10*m,issuedAtMs:2},{id:'newer',bytes:10*m,issuedAtMs:3}];assert.deepEqual(planDiskEvictions(candidates,30*m,12*m,['pinned']),['old']);assert.deepEqual(planDiskEvictions(candidates,30*m,12*m,['old','pinned']),['newer']);assert.throws(()=>planDiskEvictions(candidates,127*m,2*m,['old','pinned','newer']),/full/);assert.deepEqual(candidates.map(x=>x.id),['old','pinned','newer'])});
test('rolling quota enforces 64-card bound and cannot free unrelated namespaces',()=>{const rows=Array.from({length:64},(_,i)=>({id:String(i),bytes:1,issuedAtMs:i}));assert.deepEqual(planDiskEvictions(rows,64,1),['0']);assert.throws(()=>planDiskEvictions([{id:'room',bytes:1,issuedAtMs:1}],128*1024*1024,3),/full/);assert.throws(()=>planDiskEvictions([{id:'room',bytes:10*1024*1024,issuedAtMs:1}],127*1024*1024,2*1024*1024),/full/);assert.throws(()=>planDiskEvictions(rows,64,1,rows.map(x=>x.id)),/full/)});

test('synchronous policy failure opening migration upgrade rejects promptly',async()=>{
 const previous=Object.getOwnPropertyDescriptor(globalThis,'indexedDB');let calls=0,closed=0;
 const db={version:7,objectStoreNames:Object.assign(['namespaces','clips','parts'],{contains(n){return this.includes(n)}}),close(){closed++}};
 globalThis.indexedDB={open(){if(++calls===2)throw Error('policy changed');const r={result:db};queueMicrotask(()=>r.onsuccess());return r}};
 try{await assert.rejects(openClipStorage('room','key'),/policy changed/);assert.equal(calls,2);assert.equal(closed,1)}finally{if(previous)Object.defineProperty(globalThis,'indexedDB',previous);else delete globalThis.indexedDB}
});
test('synchronous failure during migration reinspection rejects promptly',async()=>{
 const previous=Object.getOwnPropertyDescriptor(globalThis,'indexedDB');let calls=0,closed=0;
 const db={version:7,objectStoreNames:Object.assign(['namespaces','clips','parts'],{contains(n){return this.includes(n)}}),close(){closed++}};
 globalThis.indexedDB={open(){calls++;if(calls===3)throw Error('policy changed on retry');const r={result:db};if(calls===1)queueMicrotask(()=>r.onsuccess());else {r.error={name:'VersionError'};queueMicrotask(()=>r.onerror())}return r}};
 try{await assert.rejects(openClipStorage('room','key'),/policy changed on retry/);assert.equal(calls,3);assert.equal(closed,1)}finally{if(previous)Object.defineProperty(globalThis,'indexedDB',previous);else delete globalThis.indexedDB}
});

test('timeout during migration copy aborts the active upgrade and late cursors cannot alter legacy data',async()=>{
 const previous=Object.getOwnPropertyDescriptor(globalThis,'indexedDB'),native=globalThis.setTimeout;let calls=0,aborted=0,puts=0,deletes=0;const cursors=[];
 const legacy=['namespaces','clips','parts'],names=Object.assign([...legacy],{contains(n){return this.includes(n)}}),oldRows=[{id:'preserved'}];
 const db={version:3,objectStoreNames:names,close(){},createObjectStore(name){names.push(name)},deleteObjectStore(){deletes++}};
 const tx={abort(){aborted++;names.splice(0,names.length,...legacy)},objectStore(name){return legacy.includes(name)?{openCursor(){const r={result:{value:oldRows[0],continue(){}}};cursors.push(r);return r}}:{put(){puts++}}}};
 globalThis.indexedDB={open(){const r={result:db};if(++calls===1)queueMicrotask(()=>r.onsuccess());else{r.transaction=tx;queueMicrotask(()=>r.onupgradeneeded())}return r}};
 globalThis.setTimeout=(fn,ms,...args)=>native(fn,ms>=5000?15:ms,...args);
 try{await assert.rejects(openClipStorage('room','key'),/could not be opened/);assert.equal(aborted,1);assert.deepEqual([...names],legacy);assert.deepEqual(oldRows,[{id:'preserved'}]);for(const cursor of cursors)cursor.onsuccess();assert.equal(puts,0);assert.equal(deletes,0);assert.deepEqual([...names],legacy)}finally{globalThis.setTimeout=native;if(previous)Object.defineProperty(globalThis,'indexedDB',previous);else delete globalThis.indexedDB}
});

test('synchronous migration cursor write failure aborts and rejects within the settlement bound',async()=>{
 const previous=Object.getOwnPropertyDescriptor(globalThis,'indexedDB');let calls=0,aborted=0,deletes=0;const legacy=['namespaces','clips','parts'],names=Object.assign([...legacy],{contains(n){return this.includes(n)}});
 const db={version:3,objectStoreNames:names,close(){},createObjectStore(name){names.push(name)},deleteObjectStore(){deletes++}};
 const tx={abort(){aborted++;names.splice(0,names.length,...legacy)},objectStore(name){return legacy.includes(name)?{openCursor(){const r={result:{value:{id:'preserved'},continue(){}}};queueMicrotask(()=>r.onsuccess());return r}}:{put(){throw Error('copy failed')}}}};
 globalThis.indexedDB={open(){const r={result:db};if(++calls===1)queueMicrotask(()=>r.onsuccess());else{r.transaction=tx;queueMicrotask(()=>r.onupgradeneeded())}return r}};
 try{await assert.rejects(openClipStorage('room','key'),/copy failed/);assert(aborted>=1);assert.equal(deletes,0);assert.deepEqual([...names],legacy)}finally{if(previous)Object.defineProperty(globalThis,'indexedDB',previous);else delete globalThis.indexedDB}
});

test('failed migration releases its connection so a queued legacy open can make progress',async()=>{
 const previous=Object.getOwnPropertyDescriptor(globalThis,'indexedDB');
 const legacy=['namespaces','clips','parts'],names=Object.assign([...legacy],{contains(n){return this.includes(n)}}),rows=[{id:'preserved'}];
 let discovery=0,closed=false,abortDelivered=false,aborted=false,pending,unrelatedClosed=false;const unrelated={close(){unrelatedClosed=true}};
 const release=()=>{if(closed&&abortDelivered&&pending){const request=pending;pending=undefined;queueMicrotask(()=>request.onsuccess())}};
 const oldDb={version:2,objectStoreNames:names,close(){}};
 const upgradeDb={version:3,objectStoreNames:names,createObjectStore(n){names.push(n)},deleteObjectStore(){throw Error('must not delete')},close(){closed=true;release()}};
 let upgradeRequest;
 const tx={abort(){aborted=true;names.splice(0,names.length,...legacy);setTimeout(()=>{abortDelivered=true;upgradeRequest.error=new DOMException('aborted','AbortError');upgradeRequest.onerror();release()},0)},objectStore(n){return legacy.includes(n)?{openCursor(){const r={result:{value:rows[0],continue(){}}};queueMicrotask(()=>r.onsuccess());return r}}:{put(){throw new DOMException('quota','QuotaExceededError')}}}};
 globalThis.indexedDB={open(name,version){if(version!==undefined){const r=upgradeRequest={result:upgradeDb,transaction:tx};queueMicrotask(()=>r.onupgradeneeded());return r}const r={result:oldDb};if(discovery++===0)queueMicrotask(()=>r.onsuccess());else{pending=r;release()}return r}};
 try{
  await assert.rejects(openClipStorage('room','key'),/quota/i);
  const subsequent=await Promise.race([new Promise((resolve,reject)=>{const r=indexedDB.open('same-end-temporary-clips-v1');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)}),new Promise((_,reject)=>setTimeout(()=>reject(Error('subsequent open stalled')),100))]);
  assert.equal(subsequent,oldDb);assert(aborted);assert.deepEqual([...names],legacy);assert.deepEqual(rows,[{id:'preserved'}]);assert.equal(unrelatedClosed,false);subsequent.close();
 }finally{unrelated.close();if(previous)Object.defineProperty(globalThis,'indexedDB',previous);else delete globalThis.indexedDB}
});

test('a successful newly created database remains usable until its owner closes it',async()=>{
 const previous=Object.getOwnPropertyDescriptor(globalThis,'indexedDB');let closed=false;
 const names=Object.assign([],{contains(n){return this.includes(n)}});
 const tx={objectStore(){return {get(){const r={};queueMicrotask(()=>{r.result=undefined;r.onsuccess()});return r},put(){setTimeout(()=>tx.oncomplete(),0)}}},abort(){}};
 const db={version:1,objectStoreNames:names,createObjectStore(n){names.push(n)},transaction(){if(closed)throw Error('connection prematurely closed');return tx},close(){closed=true}};
 globalThis.indexedDB={open(){const r={result:db,transaction:{abort(){}}};queueMicrotask(()=>{r.onupgradeneeded();r.onsuccess()});return r}};
 try{const handle=await openClipStorage('room','key');assert.equal(closed,false);assert.equal(typeof handle.save,'function');handle.close();assert.equal(closed,true)}finally{if(previous)Object.defineProperty(globalThis,'indexedDB',previous);else delete globalThis.indexedDB}
});

for(const mode of ['quota','deadline'])test(`failed ${mode} upgrade reports the original error only after native termination`,async()=>{
 const previous=Object.getOwnPropertyDescriptor(globalThis,'indexedDB'),native=globalThis.setTimeout;
 let req,cursor,aborted=false,closed=false,terminal=false,settled=false;let enterAbort;const abortedSignal=new Promise(r=>enterAbort=r);
 const legacy=['namespaces','clips','parts'],names=Object.assign([...legacy],{contains(n){return this.includes(n)}}),rows=[{id:'preserved'}];
 const db={version:2,objectStoreNames:names,close(){},createObjectStore(n){names.push(n)},deleteObjectStore(){throw Error('unexpected deletion')}};
 const upgrading={...db,version:3,close(){closed=true}};
 const tx={abort(){aborted=true;names.splice(0,names.length,...legacy);enterAbort()},objectStore(n){return legacy.includes(n)?{openCursor(){const r={result:{value:rows[0],continue(){}}};if(!cursor)cursor=r;return r}}:{put(){throw new DOMException('injected quota','QuotaExceededError')}}}};
 let count=0;globalThis.indexedDB={open(name,version){const r={result:version===undefined?db:upgrading,transaction:tx};if(++count===1)queueMicrotask(()=>r.onsuccess());else{req=r;queueMicrotask(()=>{r.onupgradeneeded();if(mode==='quota')cursor.onsuccess()})}return r}};
 globalThis.setTimeout=(fn,ms,...args)=>native(fn,ms===5000?15:ms,...args);
 try{
  const opening=openClipStorage('room','key').then(()=>{settled=true;throw Error('unexpected success')},e=>{settled=true;throw e});void opening.catch(()=>{});
  await abortedSignal;await new Promise(r=>native(r,10));assert(aborted&&closed);assert.equal(settled,false,'caller must not retry before native terminal event');assert.deepEqual([...names],legacy);assert.deepEqual(rows,[{id:'preserved'}]);
  terminal=true;req.error=new DOMException('native abort','AbortError');req.onerror();
  await assert.rejects(opening,mode==='quota'?/injected quota/:/could not be opened/);assert(terminal&&settled);
 }finally{globalThis.setTimeout=native;if(previous)Object.defineProperty(globalThis,'indexedDB',previous);else delete globalThis.indexedDB}
});

test('missing native terminal event rejects after bounded settlement grace and suppresses late work',async()=>{
 const previous=Object.getOwnPropertyDescriptor(globalThis,'indexedDB'),native=globalThis.setTimeout;let req,cursor,aborted=false,closed=false,puts=0,deleteCount=0;const delays=[];
 const legacy=['namespaces','clips','parts'],names=Object.assign([...legacy],{contains(n){return this.includes(n)}});const db={version:2,objectStoreNames:names,close(){},createObjectStore(n){names.push(n)},deleteObjectStore(){deleteCount++}},upgrading={...db,close(){closed=true}};
 const tx={abort(){aborted=true;names.splice(0,names.length,...legacy)},objectStore(n){return legacy.includes(n)?{openCursor(){const r={result:{value:{id:'preserved'},continue(){}}};cursor??=r;return r}}:{put(){puts++}}}};
 let count=0;globalThis.indexedDB={open(name,version){const r={result:version===undefined?db:upgrading,transaction:tx};if(++count===1)queueMicrotask(()=>r.onsuccess());else{req=r;queueMicrotask(()=>r.onupgradeneeded())}return r}};
 globalThis.setTimeout=(fn,ms,...args)=>{delays.push(ms);return native(fn,ms===5000?10:ms===1000?20:ms,...args)};
 try{await assert.rejects(openClipStorage('room','key'),/could not be opened/);assert(aborted&&closed);assert(delays.includes(1000));cursor.onsuccess();assert.equal(puts,0);assert.equal(deleteCount,0);assert.deepEqual([...names],legacy);req.error=new DOMException('late abort','AbortError');req.onerror()}
 finally{globalThis.setTimeout=native;if(previous)Object.defineProperty(globalThis,'indexedDB',previous);else delete globalThis.indexedDB}
});
test('same-owner source namespaces share the original room byte and count ceilings',()=>{const m=1024*1024;assert.deepEqual(planDiskEvictions([{id:'own',bytes:8*m,issuedAtMs:1}],30*m,10*m,[],22*m,1),['own']);assert.throws(()=>planDiskEvictions([],32*m,1,[],32*m,1),/full/);assert.throws(()=>planDiskEvictions([],64,1,[],64,64),/full/)});

test('preferred copies are soft priorities behind hard protections with deterministic turnover',()=>{
 const m=1024*1024, rows=[{id:'preferred-old',bytes:10*m,issuedAtMs:1},{id:'ordinary-new',bytes:10*m,issuedAtMs:4},{id:'protected',bytes:10*m,issuedAtMs:0}];
 assert.deepEqual(planDiskEvictions(rows,30*m,12*m,['protected'],0,0,['preferred-old']),['ordinary-new']);
 assert.deepEqual(planDiskEvictions(rows,30*m,12*m,['protected'],0,0,rows.map(x=>x.id)),['preferred-old']);
 assert.throws(()=>planDiskEvictions(rows,30*m,12*m,rows.map(x=>x.id),0,0,rows.map(x=>x.id)),/full/);
 const ties=[{id:'b',bytes:16*m,issuedAtMs:1},{id:'a',bytes:16*m,issuedAtMs:1}];
 assert.deepEqual(planDiskEvictions(ties,32*m,1,[],0,0,['a','b']),['a']);
 assert.throws(()=>planDiskEvictions([{id:'own',bytes:1,issuedAtMs:1}],128*m,3,[],0,0,['own']),/full/);
});

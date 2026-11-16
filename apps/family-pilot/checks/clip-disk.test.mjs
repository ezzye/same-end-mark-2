import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';import {webcrypto} from 'node:crypto';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const built=await build({stdin:{contents:"export * from './src/clip-room';export * from './src/clip-disk';export * from './src/object-integrity';export {createSourceIdentity} from './src/authority';export {createSourceClipHub} from './src/source-clip-hub';export {publisherPostCardDigest} from './src/publisher-post-card';",resolveDir:process.cwd(),sourcefile:'disk-test.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'storage-boundary',setup(b){b.onResolve({filter:/^\.\/clip-storage$/},()=>({path:'storage',namespace:'stub'}));b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:`export const openClipStorage=(...x)=>globalThis.__diskFixture.open(...x);export const deleteClipStorage=(...x)=>globalThis.__diskFixture.removeRoom(...x);`,loader:'js'}))}}]});
const {createClipRoom,createClipDisk,createSourceIdentity,buildObjectInfo,createSourceClipHub,publisherPostCardDigest}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const hex=b=>Buffer.from(b).toString('hex'),hash=async(algorithm,b)=>hex(await crypto.subtle.digest(algorithm,b)),defer=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
function makeEngine(){const cache=new Map();return {cache,async put(input){const b=new Uint8Array(input.bytes),{info}=await buildObjectInfo(b),d={kind:input.kind,track:'muxed',sequence:input.sequence,mediaStartMs:input.mediaStartMs,durationMs:input.durationMs,mime:input.mime,codecConfigId:input.codecConfigId,lengthBytes:b.length,infoHash:await hash('SHA-1',info),sha256:await hash('SHA-256',b)};cache.set(d.infoHash,b);return d},has:key=>cache.has(key),drop:key=>cache.delete(key)}}
function backing(){const rows=new Map();let epoch=0,openGate,saveGate,readGate,removeGate,validGate,corrupt=false,failRead=false,failSave=false,lastProtected=[],lastPreferred=[],readCount=0,openCount=0;const listeners=new Set();const makeHandle=(invalidated)=>{const owned=epoch;if(invalidated)listeners.add(invalidated);return {async headers(){return [...rows.values()].map(x=>x.header)},async save(card,items,signal,protectedIds=[],family,receivedAtMs,preferredIds=[]){lastProtected=[...protectedIds];lastPreferred=preferredIds;if(protectedIds.includes(card.clipId)&&rows.has(card.clipId))throw Error('in use');if(failSave)throw Error('full');if(saveGate)await saveGate.promise;if(signal?.aborted)throw Error('cancelled');if(owned!==epoch)throw Error('stale');const writeId=crypto.randomUUID(),header={ns:JSON.stringify([card.roomId,card.sourceKey]),id:card.clipId,card,...(family?{family}:{}),count:items.length,bytes:items.reduce((n,x)=>n+x.bytes.length,0),expiresAtMs:card.expiresAtMs,writeId};rows.set(card.clipId,{header,items:items.map(x=>({descriptor:x.descriptor,bytes:x.bytes.slice()}))});return header},async read(id,index,descriptor,expectedWriteId){readCount++;if(failRead)throw Error('Temporary storage read timed out');if(readGate)await readGate.promise;if(owned!==epoch)throw Error('stale');const r=rows.get(id),item=r?.items[index];if(expectedWriteId&&r?.header.writeId!==expectedWriteId)throw Error('changed');if(!item||JSON.stringify(item.descriptor)!==JSON.stringify(descriptor))throw Error('missing');const bytes=item.bytes.slice();if(corrupt&&index===1)bytes[0]^=1;return {header:r.header,descriptor,bytes}},async valid(){if(validGate)await validGate.promise;if(owned!==epoch)throw Error('stale')},async validClip(id,writeId){if(owned!==epoch||rows.get(id)?.header.writeId!==writeId)throw Error('changed')},async remove(id,writeId){if(removeGate)await removeGate.promise;if(rows.get(id)?.header.writeId===writeId)rows.delete(id)},async clear(){epoch++;rows.clear()},close(){if(invalidated)listeners.delete(invalidated)}}};return {rows,open:async(room,key,invalidated)=>{openCount++;if(openGate)await openGate.promise;return makeHandle(invalidated)},removeRoom:async()=>{epoch++;rows.clear();for(const f of [...listeners])f()},invalidate(){epoch++;for(const f of [...listeners])f()},setOpenGate(g){openGate=g},setSaveGate(g){saveGate=g},setReadGate(g){readGate=g},setRemoveGate(g){removeGate=g},setValidGate(g){validGate=g},setCorrupt(v){corrupt=v},setFailRead(v){failRead=v},setFailSave(v){failSave=v},getProtected(){return lastProtected},getPreferred(){return lastPreferred},getReadCount(){return readCount},getOpenCount(){return openCount}}}
const input=(kind,sequence,bytes)=>({kind,track:'muxed',sequence,mediaStartMs:0,durationMs:kind==='init'?0:2000,mime:'video/mp4; codecs="avc1.42E01E"',codecConfigId:'test',bytes:new Uint8Array(bytes)});
async function setup(){const store=backing();globalThis.__diskFixture=store;const identity=await createSourceIdentity(),engine=makeEngine(),room=createClipRoom(),status=[];const context={roomId:'room',sourceKey:identity.publicKey,engine,privateKey:identity.privateKey,current:()=>true,peers:()=>[],send:()=>true,canForward:()=>true,changed(){},storageStatus:x=>status.push(x)};room.attach(context);return {store,identity,engine,room,context,status}}
test('opt-in persists complete clips, offloads RAM and restores only after fresh enable',async()=>{const f=await setup();assert.equal(f.store.rows.size,0);await f.room.enableStorage();const card=await f.room.publish('test',[input('init',0,[1,2]),input('media',1,[3,4])],2000,new AbortController().signal);assert.equal(f.room.used,0);assert(f.room.diskBytes>0);assert.equal(f.engine.cache.size,0);assert.equal(f.room.has(card.clipId),true);const loaded=await f.room.loadObject(card.manifest.infoHash);assert(loaded);f.room.clear();const reopened=createClipRoom(),newEngine=makeEngine();reopened.attach({...f.context,engine:newEngine});assert.equal(reopened.list().length,0);await reopened.enableStorage();assert.equal(reopened.has(card.clipId),true);assert.equal(reopened.used,0);assert.deepEqual((await reopened.download(card.clipId,new AbortController().signal)).map(x=>[...x]),[[1,2],[3,4]])});
test('tampered disk object is discarded before it can be used or served',async()=>{const f=await setup();await f.room.enableStorage();const card=await f.room.publish('test',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal);f.room.clear();f.store.setCorrupt(true);const next=createClipRoom();next.attach({...f.context,engine:makeEngine()});await next.enableStorage();assert.equal(next.has(card.clipId),false);assert.equal(next.canServeHash(card.manifest.infoHash),false);assert.equal(f.store.rows.size,0)});
test('cross-tab epoch change denies later disk serving and invalidates availability',async()=>{const f=await setup();await f.room.enableStorage();const card=await f.room.publish('test',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal);f.store.invalidate();assert.equal(await f.room.authorizeObject(card.manifest.infoHash),false);assert.equal(f.room.has(card.clipId),false);assert.equal(await f.room.loadObject(card.manifest.infoHash),undefined)});
test('a late enable after close never exposes or restores a clip',async()=>{const f=await setup(),gate=defer();f.store.setOpenGate(gate);const pending=f.room.enableStorage();f.room.clear();gate.resolve();await assert.rejects(pending);assert.equal(f.room.list().length,0);assert.equal(f.room.storageEnabled(),false)});
test('cancel during a held save does not publish a card or retain disk data',async()=>{const f=await setup();await f.room.enableStorage();const gate=defer();f.store.setSaveGate(gate);const signal=new AbortController(),pending=f.room.publish('test',[input('init',0,[1]),input('media',1,[2])],2000,signal.signal);await new Promise(r=>setTimeout(r,10));signal.abort();gate.resolve();await assert.rejects(pending);assert.equal(f.room.list().length,0);assert.equal(f.store.rows.size,0);assert.equal(f.engine.cache.size,0)});

test('full disk falls back to a usable memory copy',async()=>{const f=await setup();await f.room.enableStorage();f.store.setFailSave(true);const card=await f.room.publish('test',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal);assert(f.room.used>0);assert.equal(f.room.diskBytes,0);assert.equal(f.room.has(card.clipId),true);assert.equal(await f.room.authorizeObject(card.manifest.infoHash),true);assert(f.status.some(x=>/memory/i.test(x)))});
test('active-session expiry removes the disk record and denies serving',async()=>{const f=await setup();await f.room.enableStorage();const card=await f.room.publish('test',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal);const original=Date.now;try{Date.now=()=>card.expiresAtMs+1;assert.equal(f.room.has(card.clipId),false);assert.equal(f.room.canServeHash(card.manifest.infoHash),false);await new Promise(r=>setTimeout(r,0));assert.equal(f.store.rows.size,0)}finally{Date.now=original}});

test('cross-tab versionchange invalidates a rejoined storage handle immediately',async()=>{const f=await setup();await f.room.enableStorage();const card=await f.room.publish('test',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal);f.room.detach();f.room.attach({...f.context,engine:makeEngine()});f.store.invalidate();assert.equal(f.room.storageEnabled(),false);assert.equal(f.room.has(card.clipId),false);assert(f.status.some(x=>/changed in another page/i.test(x)));assert.equal(f.store.rows.size,1)});
test('manifest tampering after enable prevents disk serving and removes the damaged record',async()=>{const f=await setup();await f.room.enableStorage();const card=await f.room.publish('test',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal);f.store.rows.get(card.clipId).items[0].bytes[0]^=1;assert.equal(await f.room.loadObject(card.manifest.infoHash),undefined);await new Promise(r=>setTimeout(r,0));assert.equal(f.room.has(card.clipId),false);assert.equal(f.store.rows.size,0)});
test('media tampering after enable prevents selected playback',async()=>{const f=await setup();await f.room.enableStorage();const card=await f.room.publish('test',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal);f.store.rows.get(card.clipId).items[2].bytes[0]^=1;await assert.rejects(f.room.download(card.clipId,new AbortController().signal),/integrity/i);assert.equal(f.room.has(card.clipId),false)});

test('expiry during an in-flight serve denies bytes and removes the expired record',async()=>{const f=await setup();await f.room.enableStorage();const card=await f.room.publish('test',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal),gate=defer(),original=Date.now;f.store.setReadGate(gate);try{const pending=f.room.loadObject(card.manifest.infoHash);await new Promise(r=>setTimeout(r,0));Date.now=()=>card.expiresAtMs+1;gate.resolve();assert.equal(await pending,undefined);await new Promise(r=>setTimeout(r,0));assert.equal(f.store.rows.size,0)}finally{Date.now=original}});
test('restored disk cards emit local insertion once at restore, not on rejoin',async()=>{const f=await setup();await f.room.enableStorage();const card=await f.room.publish('test',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal);f.room.clear();const events=[],next=createClipRoom(c=>events.push(c.clipId)),context={...f.context,engine:makeEngine()};next.attach(context);assert.deepEqual(events,[]);await next.enableStorage();assert.deepEqual(events,[card.clipId]);next.detach();next.attach({...context,engine:makeEngine()});await next.restore();assert.deepEqual(events,[card.clipId])});

test('active read protects its clip and caller-provided pins reach the save transaction',async()=>{const f=await setup();await f.room.enableStorage();const card=await f.room.publish('pin',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal);const disk=createClipDisk(),ctx={...f.context,status(){}};await disk.enable(ctx);const row=f.store.rows.get(card.clipId),gate=defer();f.store.setReadGate(gate);const pending=disk.readClip(card.clipId,new AbortController().signal);await new Promise(r=>setTimeout(r,0));assert.equal(await disk.save(card,row.items,undefined,['caller-pin']),false);assert(f.store.getProtected().includes(card.clipId));assert(f.store.getProtected().includes('caller-pin'));gate.resolve();await pending;disk.close()});
test('a newer write during an in-flight read is not mixed or deleted by old cleanup',async()=>{const f=await setup();await f.room.enableStorage();const card=await f.room.publish('versions',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal);const disk=createClipDisk(),removed=[],ctx={...f.context,status(){},removed:ids=>removed.push(...ids)};await disk.enable(ctx);const gate=defer();f.store.setReadGate(gate);const pending=disk.readClip(card.clipId,new AbortController().signal);await new Promise(r=>setTimeout(r,0));const row=f.store.rows.get(card.clipId),newId=crypto.randomUUID();row.header={...row.header,writeId:newId};gate.resolve();await assert.rejects(pending,/changed/);assert.equal(f.store.rows.get(card.clipId).header.writeId,newId);assert.deepEqual(removed,[card.clipId]);disk.close()});

test('discard reports removal only after the storage operation commits',async()=>{const f=await setup();await f.room.enableStorage();const card=await f.room.publish('discard',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal);const disk=createClipDisk(),removed=[],released=[],ctx={...f.context,status(){},removed:ids=>removed.push(...ids),released:ids=>released.push(...ids)};await disk.enable(ctx);const gate=defer();f.store.setRemoveGate(gate);const pending=disk.discardById(card.clipId);await new Promise(r=>setTimeout(r,0));assert.equal(disk.has(card.clipId),true);assert.deepEqual(removed,[]);assert.deepEqual(released,[]);gate.resolve();await pending;assert.equal(disk.has(card.clipId),false);assert.deepEqual(removed,[card.clipId]);assert(released.length>0);disk.close()});

test('a commit that becomes stale during rebind is removed by its exact writeId',async()=>{const f=await setup();await f.room.enableStorage();const card=await f.room.publish('late',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal),row=f.store.rows.get(card.clipId);f.store.rows.delete(card.clipId);const disk=createClipDisk(),ctx={...f.context,status(){}};await disk.enable(ctx);const gate=defer();f.store.setValidGate(gate);const pending=disk.save(card,row.items);while(!f.store.rows.has(card.clipId))await new Promise(r=>setTimeout(r,0));disk.rebind({...ctx});gate.resolve();assert.equal(await pending,false);assert.equal(f.store.rows.has(card.clipId),false);disk.close()});
test('late save cleanup cannot remove a newer write after rebind',async()=>{const f=await setup();await f.room.enableStorage();const card=await f.room.publish('late-newer',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal),row=f.store.rows.get(card.clipId);f.store.rows.delete(card.clipId);const disk=createClipDisk(),ctx={...f.context,status(){}};await disk.enable(ctx);const gate=defer();f.store.setValidGate(gate);const pending=disk.save(card,row.items);while(!f.store.rows.has(card.clipId))await new Promise(r=>setTimeout(r,0));const newer=crypto.randomUUID(),newRow=f.store.rows.get(card.clipId);newRow.header={...newRow.header,writeId:newer};disk.rebind({...ctx});gate.resolve();assert.equal(await pending,false);assert.equal(f.store.rows.get(card.clipId).header.writeId,newer);disk.close()});

test('diagnostic snapshots keep expired metadata and do not load or remove disk payloads',async()=>{
 const f=await setup();await f.room.enableStorage();const card=await f.room.publish('snapshot',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal);
 let notifications=0;f.room.attach({...f.context,changed:()=>notifications++});await new Promise(r=>setImmediate(r));notifications=0;const beforeReads=f.store.getReadCount(),beforeRows=f.store.rows.size,original=Date.now;
 try{Date.now=()=>card.expiresAtMs+1;const one=f.room.debugSnapshot(),two=f.room.debugSnapshot();assert.equal(one.totalCards,1);assert.equal(two.totalCards,1);assert.equal(one.cards[0].validNow,false);assert.equal(one.cards[0].disk.indexed,true);assert.equal(one.cards[0].disk.validNow,false);assert.equal(f.store.getReadCount(),beforeReads);assert.equal(f.store.rows.size,beforeRows);assert.equal(notifications,0);await new Promise(r=>setImmediate(r));assert.equal(f.store.getReadCount(),beforeReads);assert.equal(f.store.rows.size,beforeRows);assert.equal(notifications,0)}finally{Date.now=original;f.room.clear()}
});

test('peer staging commits to disk without disturbing an existing browser copy',async()=>{
 const f=await setup(),source=createClipRoom(),sourceEngine=makeEngine();try{
  await f.room.enableStorage();const existing=await f.room.publish('existing',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal);
  source.attach({...f.context,engine:sourceEngine});const incoming=await source.publish('incoming',[input('init',0,[3]),input('media',1,[4])],2000,new AbortController().signal);
  f.context.peers=()=>['peer'];f.engine.fetch=async(d,_peers,_signal,_progress,lease)=>{const bytes=sourceEngine.cache.get(d.infoHash).slice();lease.put(0,bytes);f.engine.cache.set(d.infoHash,bytes);return bytes};
  f.room.receive('peer',JSON.stringify(incoming));f.room.receive('peer',JSON.stringify({type:'clip-have',clipIds:[incoming.clipId]}));
  await f.room.download(incoming.clipId,new AbortController().signal);assert.equal(f.room.used,0);assert.equal(f.room.has(existing.clipId),true);assert.equal(f.room.has(incoming.clipId),true);assert.equal(f.store.rows.size,2);
 }finally{source.clear();f.room.clear()}
});

test('smaller child survives reload alone, under one parent and serves its verified bytes',async()=>{
 const f=await setup();try{
  await f.room.enableStorage();
  const parent=await f.room.publish('Moment',[input('init',0,[1]),input('media',1,new Uint8Array(10000).fill(3))],2000,new AbortController().signal);
  const envelope=await f.room.publishRendition(parent,[input('init',0,[1]),input('media',1,new Uint8Array(200).fill(4))],2000,new AbortController().signal),child=envelope.child;
  assert(f.store.rows.has(parent.clipId));assert(f.store.rows.has(child.clipId));
  assert.equal(f.room.localRepresentation(parent.clipId,parent.clipId),parent);assert.equal(f.room.localRepresentation(parent.clipId,child.clipId).clipId,child.clipId);assert.equal(f.room.localRepresentation(parent.clipId,'unknown'),undefined);
  f.store.rows.delete(parent.clipId);f.room.clear();
  const events=[],next=createClipRoom(c=>events.push(c.clipId));next.attach({...f.context,engine:makeEngine()});await next.enableStorage();
  assert.deepEqual(next.list().map(c=>c.clipId),[parent.clipId]);assert.deepEqual(events,[parent.clipId]);assert.equal(next.representation(parent.clipId,true).clipId,child.clipId);assert(next.hasPlayable(parent.clipId));
  assert(next.canServeHash(child.manifest.infoHash));assert(await next.loadObject(child.manifest.infoHash));assert.deepEqual((await next.download(child.clipId,new AbortController().signal)).map(x=>x.length),[1,200]);next.detach();assert.deepEqual((await next.readLocal(child.clipId,new AbortController().signal,()=>true)).map(x=>x.length),[1,200]);next.clear();
 }finally{f.room.clear()}
});

test('delayed child save cannot broadcast into a switched room',async()=>{
 const f=await setup();try{
  await f.room.enableStorage();const parent=await f.room.publish('Moment',[input('init',0,[1]),input('media',1,new Uint8Array(10000).fill(3))],2000,new AbortController().signal);
  const gate=defer();f.store.setSaveGate(gate);const pending=f.room.publishRendition(parent,[input('init',0,[1]),input('media',1,new Uint8Array(200).fill(4))],2000,new AbortController().signal);
  await new Promise(r=>setTimeout(r,10));const sent=[];f.room.attach({...f.context,roomId:'another-room',engine:makeEngine(),peers:()=>['peer'],send:(_id,raw)=>{sent.push(raw);return true}});gate.resolve();await assert.rejects(pending,/cancelled/i);assert.deepEqual(sent,[]);
 }finally{f.room.clear()}
});

test('expiry removes family metadata even during a pinned child read',async()=>{
 const f=await setup(),original=Date.now;try{
  await f.room.enableStorage();const parent=await f.room.publish('Moment',[input('init',0,[1]),input('media',1,new Uint8Array(10000).fill(3))],2000,new AbortController().signal);
  const envelope=await f.room.publishRendition(parent,[input('init',0,[1]),input('media',1,new Uint8Array(200).fill(4))],2000,new AbortController().signal),gate=defer();f.store.setReadGate(gate);
  const pending=f.room.loadObject(envelope.child.manifest.infoHash);await new Promise(r=>setTimeout(r,0));Date.now=()=>parent.expiresAtMs+1;
  assert.deepEqual(f.room.list(),[]);assert.equal(f.room.debugSnapshot().renditionCount,0);gate.resolve();assert.equal(await pending,undefined);
 }finally{Date.now=original;f.room.clear()}
});

test('transient read failure during restore preserves the disk record',async()=>{
 const f=await setup();try{await f.room.enableStorage();const card=await f.room.publish('retained',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal);f.room.clear();f.store.setFailRead(true);const next=createClipRoom();next.attach({...f.context,engine:makeEngine()});await assert.rejects(next.enableStorage(),/timed out/);assert(f.store.rows.has(card.clipId));f.store.setFailRead(false);await next.enableStorage();assert(next.has(card.clipId));next.clear()}finally{f.room.clear()}
});

test('crypto digest failure during restore preserves the disk record',async()=>{
 const f=await setup(),original=crypto.subtle.digest;try{
  await f.room.enableStorage();const card=await f.room.publish('retained',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal);f.room.clear();
  Object.defineProperty(crypto.subtle,'digest',{configurable:true,value:async()=>{throw Error('crypto unavailable')}});
  const next=createClipRoom();next.attach({...f.context,engine:makeEngine()});await assert.rejects(next.enableStorage(),/crypto unavailable/);assert(f.store.rows.has(card.clipId));
  Object.defineProperty(crypto.subtle,'digest',{configurable:true,value:original});await next.enableStorage();assert(next.has(card.clipId));next.clear();
 }finally{Object.defineProperty(crypto.subtle,'digest',{configurable:true,value:original});f.room.clear()}
});

test('verified local playback survives disconnection for memory and disk copies',async()=>{
 for(const diskCopy of [false,true]){
  const f=await setup();
  try{
   if(diskCopy)await f.room.enableStorage();
   const card=await f.room.publish('offline',[input('init',0,[1,2]),input('media',1,[3,4])],2000,new AbortController().signal);
   f.room.detach();
   const bytes=await f.room.readLocal(card.clipId,new AbortController().signal,()=>true);
   assert.deepEqual(bytes.map(x=>[...x]),[[1,2],[3,4]]);
   bytes[0][0]=99;
   assert.deepEqual((await f.room.readLocal(card.clipId,new AbortController().signal,()=>true)).map(x=>[...x]),[[1,2],[3,4]]);
   await assert.rejects(f.room.readLocal(card.clipId,new AbortController().signal,()=>false),/cancelled/);
  }finally{f.room.clear()}
 }
});

test('offline disk read is fenced by abort, room change, deletion, authority and expiry',async()=>{
 for(const action of ['abort','room','delete','authority','expiry']){
  const f=await setup();let gate;const oldNow=Date.now;
  try{
   await f.room.enableStorage();
   const card=await f.room.publish('offline',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal);
   f.room.detach();gate=defer();f.store.setReadGate(gate);
   const controller=new AbortController();let authorised=true;
   const pending=f.room.readLocal(card.clipId,controller.signal,()=>authorised);
   await new Promise(r=>setTimeout(r,0));
   if(action==='abort')controller.abort();
   if(action==='authority')authorised=false;
   if(action==='room')f.room.attach({...f.context,roomId:'another-room'});
   if(action==='delete')f.room.closeStorage();
   if(action==='expiry')Date.now=()=>card.expiresAtMs+1;
   gate.resolve();await assert.rejects(pending,undefined,action);
  }finally{Date.now=oldNow;gate?.resolve();f.room.clear()}
 }
});

test('offline reads reject damaged disk bytes and never fetch absent copies',async()=>{
 const f=await setup();
 try{
  await f.room.enableStorage();
  const card=await f.room.publish('offline',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal);
  f.room.detach();f.store.rows.get(card.clipId).items[2].bytes[0]^=1;
  await assert.rejects(f.room.readLocal(card.clipId,new AbortController().signal,()=>true),/integrity/i);
  await assert.rejects(f.room.readLocal('missing',new AbortController().signal,()=>true),/unavailable/);
 }finally{f.room.clear()}
});

test('disk local read works after socket loss before detach without revoking storage',async()=>{
 const f=await setup();let connected=true;
 try{
  f.room.attach({...f.context,current:()=>connected});
  await f.room.enableStorage();
  const card=await f.room.publish('pre-detach',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal);
  connected=false;
  assert.deepEqual((await f.room.readLocal(card.clipId,new AbortController().signal,()=>true)).map(x=>[...x]),[[1],[2]]);
  assert.equal(f.room.storageEnabled(),true);
  assert.equal(f.room.has(card.clipId),true);
  // The local-only override must not re-enable serving to peers.
  assert.equal(await f.room.authorizeObject(card.manifest.infoHash),false);
  assert.equal(f.room.storageEnabled(),true);f.room.detach();
  assert.deepEqual((await f.room.readLocal(card.clipId,new AbortController().signal,()=>true)).map(x=>[...x]),[[1],[2]]);
 }finally{f.room.clear()}
});

test('repeated detach preserves a valid offline disk binding',async()=>{
 const f=await setup();
 try{
  await f.room.enableStorage();
  const card=await f.room.publish('repeat detach',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal);
  f.room.detach();f.room.detach();
  assert.deepEqual((await f.room.readLocal(card.clipId,new AbortController().signal,()=>true)).map(x=>[...x]),[[1],[2]]);
  assert.equal(f.room.storageEnabled(),true);
 }finally{f.room.clear()}
});

test('additional source disk child needs an independent live admission; original remains recoverable',async()=>{
 for(const lifecycle of ['detach','rebind','clear']){
 const f=await setup(),signal=new AbortController().signal,source={member:'a'.repeat(64),sourceKey:f.identity.publicKey,generation:1},expiresAtMs=Date.now()+120000,wire=[];let allowed=true,receipt;
 f.room.clear();const options=engine=>({roomId:'room',ownerKey:source.sourceKey,expiresAtMs,engine,current:()=>true,peers:()=>['publisher'],send:(to,raw)=>{wire.push(raw);return true},canForward:()=>true,mayPublish:(_s,peer,local)=>allowed&&(local||peer==='publisher'),changed(){},added(){},committed:id=>id===receipt?.entry.clipId?receipt:undefined});
 const publisher=createSourceClipHub(options(f.engine));publisher.register(source,f.identity.privateKey);
 let viewer;
 try{
  await publisher.enableStorage();const parent=await publisher.publish(source,'Saved original',[input('init',0,[1]),input('media',1,[2,3,4,5])],2000,signal);const now=Date.now();receipt={now,entry:{...source,clipId:parent.clipId,cardSha256:await publisherPostCardDigest(parent),expiresAtMs:parent.expiresAtMs,committedAtMs:now}};
  const child=await publisher.publishRendition(source,parent,[input('init',0,[6]),input('media',1,[7])],2000,signal,()=>true);assert.equal(f.store.rows.size,2);publisher.clear();
  // A valid disk family header alone cannot establish when this child was authorised.
  const childRow=f.store.rows.get(child.child.clipId);f.store.rows.delete(child.child.clipId);const parentRow=f.store.rows.get(parent.clipId);f.store.rows.delete(parent.clipId);f.store.rows.set(child.child.clipId,childRow);f.store.rows.set(parent.clipId,parentRow);
  viewer=createSourceClipHub(options(makeEngine()));viewer.register(source);allowed=false;await viewer.enableStorage();assert.equal(viewer.has(parent.clipId),true);assert.equal(viewer.parentForAsset(child.child.clipId),undefined);assert.equal(viewer.has(child.child.clipId),false);assert.equal(viewer.canServeHash(child.child.manifest.infoHash),false);assert.equal(f.store.rows.has(child.child.clipId),true);
  const wrap=payload=>JSON.stringify({type:'source-clip/1',source,payload});viewer.ready('publisher');viewer.receive('publisher',wrap({type:'clip-rendition-hello'}));viewer.receive('publisher',wrap({type:'clip-rendition-ack'}));viewer.receive('publisher',wrap(child));assert.equal(viewer.parentForAsset(child.child.clipId),undefined);
  const restoreGate=defer(),beforeOpens=f.store.getOpenCount();f.store.setOpenGate(restoreGate);
  allowed=true;viewer.receive('publisher',wrap(child));assert.equal(viewer.parentForAsset(child.child.clipId),parent.clipId);
  const abort=new AbortController(),cancelled=viewer.download(child.child.clipId,abort.signal);abort.abort();
  let settled=false;const download=viewer.download(child.child.clipId,signal).finally(()=>{settled=true});await assert.rejects(cancelled,{name:'AbortError'});
  viewer.discover([receipt.entry]); // A second rescan is queued while the first is blocked.
  await new Promise(r=>setImmediate(r));assert.equal(settled,false,'selection should wait while the source restore owns the room');
  restoreGate.resolve();assert.deepEqual((await download).map(x=>[...x]),[[6],[7]]);assert.equal(viewer.has(child.child.clipId),true);assert(f.store.getOpenCount()>=beforeOpens+2,'both rescans completed before download');
  const revokedGate=defer();f.store.setOpenGate(revokedGate);viewer.discover([]);viewer.discover([receipt.entry]);
  const revoked=viewer.download(child.child.clipId,signal);let rebinding;if(lifecycle==='rebind')rebinding=viewer.rebind(options(makeEngine()));else viewer[lifecycle]();await assert.rejects(revoked,{name:'AbortError'});revokedGate.resolve();await rebinding;
 }finally{publisher.clear();viewer?.clear()}
 }
});

test('save snapshots advisory family preferences before an asynchronous write',async()=>{
 const f=await setup();await f.room.enableStorage();const card=await f.room.publish('snapshot',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal);
 const row=f.store.rows.get(card.clipId),disk=createClipDisk(),preferred=['parent','child'],ctx={...f.context,status(){},preferredClipIds:()=>preferred};await disk.enable(ctx);
 const gate=defer();f.store.setSaveGate(gate);const pending=disk.save(card,row.items,undefined,['hard']);preferred.splice(0,2,'changed');
 assert.deepEqual(f.store.getPreferred(),['parent','child']);assert.deepEqual(f.store.getProtected(),['hard']);gate.resolve();assert(await pending);disk.close();
});

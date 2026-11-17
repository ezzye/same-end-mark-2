import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';import {webcrypto} from 'node:crypto';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const built=await build({stdin:{contents:"export * from './src/clip-room';export {createSourceClipHub} from './src/source-clip-hub';export {preferUploadObject} from './src/upload-object-priority';export * from './src/clip-storage-default';export * from './src/clip-disk';export * from './src/object-integrity';export {createSourceIdentity} from './src/authority';",resolveDir:process.cwd(),sourcefile:'disk-test.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'storage-boundary',setup(b){b.onResolve({filter:/^\.\/social-feed-disk$/},()=>({path:'social',namespace:'social-stub'}));b.onLoad({filter:/.*/,namespace:'social-stub'},()=>({contents:`export const openSocialFeedDisk=async()=>{if(globalThis.__socialOpenGate)await globalThis.__socialOpenGate.promise;return {posts:async()=>[],savePost:async()=>{},pieces:async()=>{if(globalThis.__socialGate)await globalThis.__socialGate.promise;return []},savePiece:async()=>{},removePieces:async()=>{},close(){globalThis.__socialClosed=(globalThis.__socialClosed||0)+1}}};export const deleteSocialFeedDisk=async()=>{};`,loader:'js'}));b.onResolve({filter:/^\.\/clip-storage$/},()=>({path:'storage',namespace:'stub'}));b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:`export const openClipStorage=(...x)=>globalThis.__diskFixture.open(...x);export const deleteClipStorage=(...x)=>globalThis.__diskFixture.removeRoom(...x);`,loader:'js'}))}}]});
const {createClipRoom,createSourceClipHub,preferUploadObject,createClipDisk,createSourceIdentity,buildObjectInfo,createClipStorageDefault,createClipStoragePreference}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const hex=b=>Buffer.from(b).toString('hex'),hash=async(algorithm,b)=>hex(await crypto.subtle.digest(algorithm,b)),defer=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
function makeEngine(){const cache=new Map();return {cache,async put(input){const b=new Uint8Array(input.bytes),{info}=await buildObjectInfo(b),d={kind:input.kind,track:'muxed',sequence:input.sequence,mediaStartMs:input.mediaStartMs,durationMs:input.durationMs,mime:input.mime,codecConfigId:input.codecConfigId,lengthBytes:b.length,infoHash:await hash('SHA-1',info),sha256:await hash('SHA-256',b)};cache.set(d.infoHash,b);return d},has:key=>cache.has(key),drop:key=>cache.delete(key)}}
function backing(){const rows=new Map();let epoch=0,openGate,saveGate,readGate,removeGate,validGate,corrupt=false,failSave=false,lastProtected=[],readCount=0;const listeners=new Set();const makeHandle=(invalidated)=>{const owned=epoch;if(invalidated)listeners.add(invalidated);return {async headers(){return [...rows.values()].map(x=>x.header)},async save(card,items,signal,protectedIds=[]){lastProtected=[...protectedIds];if(protectedIds.includes(card.clipId)&&rows.has(card.clipId))throw Error('in use');if(failSave)throw Error('full');if(saveGate)await saveGate.promise;if(signal?.aborted)throw Error('cancelled');if(owned!==epoch)throw Error('stale');const writeId=crypto.randomUUID(),header={ns:JSON.stringify([card.roomId,card.sourceKey]),id:card.clipId,card,count:items.length,bytes:items.reduce((n,x)=>n+x.bytes.length,0),expiresAtMs:card.expiresAtMs,writeId};rows.set(card.clipId,{header,items:items.map(x=>({descriptor:x.descriptor,bytes:x.bytes.slice()}))});return header},async read(id,index,descriptor,expectedWriteId){readCount++;if(readGate)await readGate.promise;if(owned!==epoch)throw Error('stale');const r=rows.get(id),item=r?.items[index];if(expectedWriteId&&r?.header.writeId!==expectedWriteId)throw Error('changed');if(!item||JSON.stringify(item.descriptor)!==JSON.stringify(descriptor))throw Error('missing');const bytes=item.bytes.slice();if(corrupt&&index===1)bytes[0]^=1;return {header:r.header,descriptor,bytes}},async valid(){if(validGate)await validGate.promise;if(owned!==epoch)throw Error('stale')},async validClip(id,writeId){if(owned!==epoch||rows.get(id)?.header.writeId!==writeId)throw Error('changed')},async remove(id,writeId){if(removeGate)await removeGate.promise;if(rows.get(id)?.header.writeId===writeId)rows.delete(id)},async clear(){epoch++;rows.clear()},close(){if(invalidated)listeners.delete(invalidated)}}};return {rows,open:async(room,key,invalidated)=>{if(openGate)await openGate.promise;return makeHandle(invalidated)},removeRoom:async()=>{epoch++;rows.clear();for(const f of [...listeners])f()},invalidate(){epoch++;for(const f of [...listeners])f()},setOpenGate(g){openGate=g},setSaveGate(g){saveGate=g},setReadGate(g){readGate=g},setRemoveGate(g){removeGate=g},setValidGate(g){validGate=g},setCorrupt(v){corrupt=v},setFailSave(v){failSave=v},getProtected(){return lastProtected},getReadCount(){return readCount}}}
const input=(kind,sequence,bytes)=>({kind,track:'muxed',sequence,mediaStartMs:0,durationMs:kind==='init'?0:2000,mime:'video/mp4; codecs="avc1.42E01E"',codecConfigId:'test',bytes:new Uint8Array(bytes)});
async function setup(){const store=backing();globalThis.__diskFixture=store;const identity=await createSourceIdentity(),engine=makeEngine(),room=createClipRoom(),status=[];const context={roomId:'room',sourceKey:identity.publicKey,engine,privateKey:identity.privateKey,current:()=>true,peers:()=>[],send:()=>true,canForward:()=>true,changed(){},storageStatus:x=>status.push(x)};room.attach(context);return {store,identity,engine,room,context,status}}
test('off during a real room delayed open fences the old handle and deletes saved originals',async()=>{
 const f=await setup();await f.room.enableStorage();await f.room.publish('saved',[input('init',0,[1,2]),input('media',1,[3,4])],2000,new AbortController().signal);assert.equal(f.store.rows.size,1);f.room.closeStorage();
 const gate=defer(),views=[];f.store.setOpenGate(gate);const pref=createClipStoragePreference(()=>undefined),controller=createClipStorageDefault({enabled:()=>f.room.storageEnabled(),busy:()=>f.room.busy,enable:()=>f.room.enableStorage(),remove:(id,key)=>f.room.deleteStorage(id,key),beforeRemove(){},show:v=>views.push(v)},pref);
 controller.attach({roomId:'room',sourceKey:f.identity.publicKey,current:()=>true});assert.equal(f.room.busy,true);controller.choose(false);await new Promise(r=>setImmediate(r));assert.equal(f.store.rows.size,0);gate.resolve();await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));assert.equal(f.room.storageEnabled(),false);assert.equal(f.store.rows.size,0);assert.equal(views.at(-1).checked,false);assert.match(views.at(-1).message,/deleted/i);controller.detach();f.room.clear();
});
test('a cross-tab invalidation retries without deleting the persisted original',async()=>{
 const f=await setup(),views=[];const pref=createClipStoragePreference(()=>undefined),controller=createClipStorageDefault({enabled:()=>f.room.storageEnabled(),busy:()=>f.room.busy,enable:()=>f.room.enableStorage(),remove:(id,key)=>f.room.deleteStorage(id,key),beforeRemove(){throw Error('Retry must not delete')},show:v=>views.push(v)},pref);f.context.storageStatus=message=>controller.external(message);
 controller.attach({roomId:'room',sourceKey:f.identity.publicKey,current:()=>true});await new Promise(r=>setImmediate(r));await f.room.publish('saved',[input('init',0,[1,2]),input('media',1,[3,4])],2000,new AbortController().signal);assert.equal(f.store.rows.size,1);f.store.invalidate();assert.equal(f.room.storageEnabled(),false);assert.equal(views.at(-1).retry,true);controller.retry();await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));assert.equal(f.room.storageEnabled(),true);assert.equal(f.store.rows.size,1);assert.equal(views.at(-1).retry,false);controller.detach();f.room.clear();
});

test('cancelling while saved progress is read releases the room operation',async()=>{const f=await setup(),receiver=createClipRoom();try{const card=await f.room.publish('saved',[input('init',0,[1,2]),input('media',1,[3,4])],2000,new AbortController().signal);const engine=makeEngine();receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine,current:()=>true,peers:()=>['host'],send:()=>true,canForward:()=>false,changed(){}});await receiver.enableStorage();receiver.receive('host',JSON.stringify(card));receiver.receive('host',JSON.stringify({type:'clip-have',clipIds:[card.clipId]}));const gate=defer();globalThis.__socialGate=gate;const aborter=new AbortController(),pending=receiver.download(card.clipId,aborter.signal);assert.equal(receiver.busy,true);aborter.abort();gate.resolve();await assert.rejects(pending);assert.equal(receiver.busy,false);await receiver.enableStorage();}finally{delete globalThis.__socialGate;receiver.clear();f.room.clear()}});

test('turning storage off during social database open closes the stale handle',async()=>{const f=await setup(),gate=defer();globalThis.__socialOpenGate=gate;globalThis.__socialClosed=0;try{const pending=f.room.enableStorage();await new Promise(r=>setImmediate(r));f.room.closeStorage();await f.room.deleteStorage('room',f.identity.publicKey);gate.resolve();await assert.rejects(pending);assert.equal(globalThis.__socialClosed,1);assert.equal(f.room.storageEnabled(),false)}finally{delete globalThis.__socialOpenGate;delete globalThis.__socialClosed;f.room.clear()}});

test('upload hint resolves only known retained clip descriptors after cold storage restore',async()=>{
 const f=await setup();let restored;
 try{
  await f.room.enableStorage();const card=await f.room.publish('saved',[input('init',0,[1,2]),input('media',1,[3,4])],2000,new AbortController().signal);
  const descriptors=f.store.rows.get(card.clipId).items.map(x=>x.descriptor);const ids=new Set([card.clipId]);
  for(const d of descriptors)assert.equal(f.room.clipAssociations(d.infoHash).some(c=>ids.has(c.clipId)),true);
  assert.equal(f.room.clipAssociations(descriptors[1].infoHash).some(c=>c.clipId==='other'),false);
  f.room.closeStorage();f.room.clear();restored=createClipRoom();restored.attach({...f.context,engine:makeEngine()});await restored.enableStorage();
  for(const d of descriptors)assert.equal(restored.clipAssociations(d.infoHash).some(c=>ids.has(c.clipId)),true);
  assert.equal(restored.clipAssociations('0'.repeat(40)).length,0);restored.clear();
  assert.equal(restored.clipAssociations(descriptors[1].infoHash).length,0);
 }finally{restored?.clear();f.room.clear()}
});

test('cold restore during an existing announcement offers every restored card to the newcomer',async()=>{
 const f=await setup();let holder,viewer;
 try{
  await f.room.enableStorage();
  const first=await f.room.publish('Already known',[input('init',0,[1,2]),input('media',1,[3,4])],2000,new AbortController().signal);
  const restored=await f.room.publish('Restored during hello',[input('init',0,[5,6]),input('media',1,[7,8])],2000,new AbortController().signal);
  f.room.clear();
  holder=createClipRoom();viewer=createClipRoom();const sent=[];
  viewer.attach({...f.context,engine:makeEngine(),peers:()=>['holder'],send:()=>true});
  holder.attach({...f.context,engine:makeEngine(),privateKey:undefined,peers:()=>['viewer'],send:(_id,raw)=>{sent.push(JSON.parse(raw));viewer.receive('holder',raw);return true}});
  holder.receive('viewer',JSON.stringify(first));
  holder.receive('viewer',JSON.stringify({type:'clip-hello'}));
  holder.tick(); // Starts the 45-second periodic metadata clock while hello is in flight.
  await holder.enableStorage();
  await new Promise(r=>setTimeout(r,900));
  assert(holder.has(restored.clipId),'returning holder restored its complete disk copy');
  assert(viewer.list().some(card=>card.clipId===restored.clipId),'newcomer receives the restored post without waiting for periodic refresh');
  assert.equal(viewer.available(restored.clipId),1,'newcomer sees the returning holder');
  assert.equal(sent.filter(m=>m.type==='clip-card'&&m.clipId===first.clipId).length,1,'follow-up does not replay the existing catalogue');
  assert.equal(sent.filter(m=>m.type==='clip-card'&&m.clipId===restored.clipId).length,1,'restored post is sent once');
  const count=sent.length;await holder.enableStorage();await new Promise(r=>setTimeout(r,350));
  assert.equal(sent.length,count,'an unchanged storage rescan emits no duplicate announcement');
 }finally{viewer?.clear();holder?.clear();f.room.clear()}
});

test('restore follow-up respects forwarding choice and does not outlive its peer',async()=>{
 const f=await setup();let holder;
 try{
  await f.room.enableStorage();
  const first=await f.room.publish('Known',[input('init',0,[1,2]),input('media',1,[3,4])],2000,new AbortController().signal);
  const restored=await f.room.publish('Saved',[input('init',0,[5,6]),input('media',1,[7,8])],2000,new AbortController().signal);
  f.room.clear();let peers=['viewer'];const sent=[];
  holder=createClipRoom();holder.attach({...f.context,engine:makeEngine(),privateKey:undefined,peers:()=>peers,canForward:()=>false,send:(_id,raw)=>{sent.push(JSON.parse(raw));return true}});
  holder.receive('viewer',JSON.stringify(first));holder.receive('viewer',JSON.stringify({type:'clip-hello'}));
  await holder.enableStorage();peers=[];holder.forgetPeer('viewer');
  await new Promise(r=>setTimeout(r,600));
  assert.equal(sent.some(m=>m.type==='clip-have'||m.type==='clip-rendition-have'),false,'disabled forwarding never claims media availability');
  assert.equal(sent.some(m=>m.type==='clip-card'&&m.clipId===restored.clipId),false,'queued restore is dropped when peer leaves');
 }finally{holder?.clear();f.room.clear()}
});

test('rejoining the same peer id does not inherit the prior restore follow-up',async()=>{
 const f=await setup();let holder;
 try{
  await f.room.enableStorage();const first=await f.room.publish('Known',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal);const saved=await f.room.publish('Saved',[input('init',0,[3]),input('media',1,[4])],2000,new AbortController().signal);f.room.clear();
  let peers=['viewer'];const sent=[];holder=createClipRoom();holder.attach({...f.context,engine:makeEngine(),privateKey:undefined,peers:()=>peers,send:(_id,raw)=>(sent.push(JSON.parse(raw)),true)});
  holder.receive('viewer',JSON.stringify(first));holder.receive('viewer',JSON.stringify({type:'clip-hello'}));await holder.enableStorage();peers=[];holder.forgetPeer('viewer');sent.length=0;peers=['viewer'];holder.receive('viewer',JSON.stringify({type:'clip-hello'}));
  await new Promise(r=>setTimeout(r,850));
  assert.equal(sent.filter(m=>m.type==='clip-card'&&m.clipId===first.clipId).length,1);
  assert.equal(sent.filter(m=>m.type==='clip-card'&&m.clipId===saved.clipId).length,1);
 }finally{holder?.clear();f.room.clear()}
});

test('forwarding disabled during disk authorization prevents availability advertisement',async()=>{
 const f=await setup();let holder;
 try{
  await f.room.enableStorage();const card=await f.room.publish('Saved',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal);f.room.clear();
  let forward=true;const sent=[];holder=createClipRoom();holder.attach({...f.context,engine:makeEngine(),privateKey:undefined,peers:()=>[],canForward:()=>forward,send:(_id,raw)=>(sent.push(JSON.parse(raw)),true)});await holder.enableStorage();
  const gate=defer();f.store.setValidGate(gate);holder.attach({...f.context,engine:makeEngine(),privateKey:undefined,peers:()=>['viewer'],canForward:()=>forward,send:(_id,raw)=>(sent.push(JSON.parse(raw)),true)});
  holder.receive('viewer',JSON.stringify({type:'clip-hello'}));await new Promise(r=>setTimeout(r,300));forward=false;gate.resolve();await new Promise(r=>setTimeout(r,50));
  assert(sent.some(m=>m.type==='clip-card'&&m.clipId===card.clipId));assert.equal(sent.some(m=>m.type==='clip-have'||m.type==='clip-rendition-have'),false);
 }finally{holder?.clear();f.room.clear()}
});

test('shared init and media across primary and additional sources remain routine; sole cold key clip is preferred',async()=>{
 const f=await setup(),identity=await createSourceIdentity(),source={member:'a'.repeat(64),sourceKey:identity.publicKey,generation:1};let hub,restored;
 try{
  await f.room.enableStorage();const objects=[input('init',0,[1,2]),input('media',1,[3,4])];
  const key=await f.room.publish('key',objects,2000,new AbortController().signal);
  const descriptors=f.store.rows.get(key.clipId).items.map(x=>x.descriptor);
  hub=createSourceClipHub({roomId:'room',expiresAtMs:Date.now()+120000,engine:f.engine,current:()=>true,peers:()=>[],send:()=>true,canForward:()=>true,mayPublish:()=>true,changed(){},added(){}});
  hub.register(source,identity.privateKey);const routine=await hub.publish(source,'routine',objects,2000,new AbortController().signal);
  const transcript={id:'t',roomId:'room',sourceKey:key.sourceKey,signature:'ts',revision:0,text:'Goal',startMs:1000,endMs:1500};
  const entry={version:'semk2-commentary/2',kind:'key-moment',significance:3,edited:false,withdrawn:false,evidence:[{transcript,quote:'Goal'}]};
  const position=(kind,id)=>kind==='transcript'?{roomId:'room',sourceKey:key.sourceKey,subject:{kind,id,signature:'ts'},recordingId:'r',startMs:1000,endMs:1500,uncertaintyMs:0}:id===key.clipId?{roomId:'room',sourceKey:key.sourceKey,subject:{kind,id,signature:key.signature},recordingId:'r',startMs:0,endMs:2000,uncertaintyMs:0}:undefined;
  const priority=(hash,primary=f.room,additional=hub)=>preferUploadObject({entries:[entry],proofState:()=> 'current',clips:[key,routine],position,associations:[...primary.clipAssociations(hash),...(additional?.clipAssociations(hash)??[])],otherServable:false});
  for(const d of descriptors.slice(1)){
   assert.deepEqual(new Set([...f.room.clipAssociations(d.infoHash),...hub.clipAssociations(d.infoHash)].map(c=>c.clipId)),new Set([key.clipId,routine.clipId]));
   assert.equal(priority(d.infoHash),false);
  }
  assert.equal(priority(descriptors[0].infoHash),true,'unshared manifest is preferred');
  const sole={entries:[entry],proofState:()=> 'current',clips:[key,routine],position,associations:[key],otherServable:false};
  assert.equal(preferUploadObject({...sole,otherServable:true}),false);
  assert.equal(preferUploadObject({...sole,proofState:()=> 'unknown'}),false);
  assert.equal(preferUploadObject({...sole,entries:[{...entry,edited:true}]}),false);
  assert.equal(preferUploadObject({...sole,associations:[{...key,sourceKey:routine.sourceKey}]}),false);
  f.room.closeStorage();f.room.clear();restored=createClipRoom();restored.attach({...f.context,engine:makeEngine()});await restored.enableStorage();
  assert.equal(priority(descriptors[1].infoHash,restored,null),true,'sole unambiguous restored key clip');
  assert.equal(priority(descriptors[1].infoHash,restored,hub),false,'cold key still conflicts with additional routine source');
 }finally{hub?.clear();restored?.clear();f.room.clear()}
});

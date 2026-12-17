import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import 'fake-indexeddb/auto';
import {IDBFactory} from 'fake-indexeddb';
import {build} from 'esbuild';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const built=await build({stdin:{contents:`export * from './src/social-feed-disk'; export * from './checks/fixtures/saved-media-scope.mjs';export {createSourceIdentity,randomKey} from './src/authority';export {signClipCard} from './src/clip-contract';export {signClipRenditionCard} from './src/clip-rendition-contract';export {signClipStillCard} from './src/clip-still-contract';export {signClipAudioAssetCard} from './src/clip-audio-asset-contract';export {createClipRoom} from './src/clip-room';export {signClipAudioProof} from './src/clip-caption-room';export {createProgrammePositions,formatProgrammeAge} from './src/programme-position';`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {seedSavedMedia,readSavedMedia,expectedScopedReads,openSocialFeedDisk,deleteSocialFeedDisk,validateSocialPost,createSourceIdentity,randomKey,signClipCard,signClipRenditionCard,signClipStillCard,signClipAudioAssetCard,createClipRoom,signClipAudioProof,createProgrammePositions,formatProgrammeAge}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
async function fixture(){const identity=await createSourceIdentity(),room=randomKey(),now=Date.now();const manifest={kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'application/vnd.same-end.clip+json',codecConfigId:'clip-manifest/1',lengthBytes:120,infoHash:'a'.repeat(40),sha256:'b'.repeat(64)};const parent=await signClipCard({type:'clip-card',version:'semk2-clip/1',roomId:room,sourceKey:identity.publicKey,clipId:randomKey(),caption:'A useful moment',issuedAtMs:now,expiresAtMs:now+30000,durationMs:20000,totalBytes:20000,objectCount:2,manifest},identity.privateKey);return {identity,room,parent,record:{version:'same-end-local-post/1',parent,stills:[],captureSession:null,sourceOrder:null,eventTime:null,receivedAtMs:now}}}
const open=async(f)=>openSocialFeedDisk(f.room,f.identity.publicKey);
const desc={kind:'media',track:'muxed',sequence:1,mediaStartMs:0,durationMs:1000,mime:'video/mp4',codecConfigId:'test',lengthBytes:20000,infoHash:'c'.repeat(40),sha256:'d'.repeat(64)};
test('signed post survives closing and restores into the actual clip room without claiming a holder',async()=>{const f=await fixture(),store=await open(f);await store.savePost(f.record);store.close();const found=await open(f);const restored=(await found.posts())[0];assert.equal(restored.parent.clipId,f.parent.clipId);await found.savePost({...restored,receivedAtMs:f.record.receivedAtMs});assert.equal((await found.posts())[0].receivedAtMs,f.record.receivedAtMs);found.close();const room=createClipRoom(),added=[];room.attach({roomId:f.room,sourceKey:f.identity.publicKey,engine:{drop(){},has(){return false}},current:()=>true,peers:()=>[],send:()=>false,canForward:()=>false,changed(){},restoreProofs:r=>added.push(r)});await room.enableStorage();assert.equal(room.list().length,1);assert.equal(room.list()[0].caption,'A useful moment');assert.equal(room.available(f.parent.clipId),0);assert.equal(room.has(f.parent.clipId),false);assert.equal(added.length,1);room.clear();await deleteSocialFeedDisk(f.room,f.identity.publicKey)});
test('restored posts retain receipt order even when compound IDs sort oppositely',async()=>{
 const f=await fixture(),store=await open(f),{signature,...base}=f.parent;
 let ids=[randomKey(),randomKey()].sort();while(ids[0]===ids[1])ids=[randomKey(),randomKey()].sort();const older=await signClipCard({...base,clipId:ids[1],caption:'Older post'},f.identity.privateKey),newer=await signClipCard({...base,clipId:ids[0],caption:'Newer post'},f.identity.privateKey);
 await store.savePost({...f.record,parent:older,receivedAtMs:f.record.receivedAtMs});await store.savePost({...f.record,parent:newer,receivedAtMs:f.record.receivedAtMs+1});store.close();
 const reopened=await open(f);assert.deepEqual((await reopened.posts()).map(x=>x.parent.caption),['Older post','Newer post']);reopened.close();
 const room=createClipRoom();room.attach({roomId:f.room,sourceKey:f.identity.publicKey,engine:{drop(){},has(){return false}},current:()=>true,peers:()=>[],send:()=>false,canForward:()=>false,changed(){}});await room.enableStorage();assert.deepEqual(room.list().map(x=>x.caption),['Older post','Newer post']);room.clear();const tie=await open(f);await tie.savePost({...f.record,parent:newer,receivedAtMs:f.record.receivedAtMs});assert.deepEqual((await tie.posts()).map(x=>x.parent.caption),['Newer post','Older post'],'equal timestamps use a deterministic clip-ID tie break');tie.close();await deleteSocialFeedDisk(f.room,f.identity.publicKey);
});
test('namespace, signature, expiry, and corrupted records are checked on restore',async()=>{const f=await fixture(),other=await fixture(),a=await open(f),b=await open(other);await a.savePost(f.record);assert.deepEqual(await b.posts(),[]);assert.throws(()=>validateSocialPost({...f.record,parent:{...f.parent,caption:'tampered'}},f.room,f.identity.publicKey));assert.throws(()=>validateSocialPost(f.record,f.room,f.identity.publicKey,f.parent.expiresAtMs));const db=await new Promise((res,rej)=>{const r=indexedDB.open('same-end-social-feed-v1');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});await new Promise((res,rej)=>{const tx=db.transaction('posts','readwrite');tx.objectStore('posts').put({ns:JSON.stringify([f.room,f.identity.publicKey]),id:f.parent.clipId,record:{...f.record,parent:{...f.parent,caption:'tampered'}}});tx.oncomplete=res;tx.onerror=()=>rej(tx.error)});assert.deepEqual(await a.posts(),[]);db.close();a.close();b.close();await deleteSocialFeedDisk(f.room,f.identity.publicKey);await deleteSocialFeedDisk(other.room,other.identity.publicKey)});
test('committed pieces persist separately, are scoped to exact identity, expire and are fenced by deletion',async()=>{const f=await fixture(),a=await open(f),identity=JSON.stringify(f.parent),bytes=new Uint8Array(16384).fill(7);await a.savePiece(f.parent.clipId,identity,desc,0,bytes,Date.now()+30000);bytes[0]=9;const rows=await a.pieces(f.parent.clipId,identity);assert.equal(rows.length,1);assert.equal(rows[0].bytes[0],7);assert.deepEqual(await a.pieces(f.parent.clipId,'other'),[]);await assert.rejects(a.savePiece(f.parent.clipId,identity,desc,1,new Uint8Array(2),Date.now()+10000));await deleteSocialFeedDisk(f.room,f.identity.publicKey);await assert.rejects(a.savePiece(f.parent.clipId,identity,desc,0,bytes,Date.now()+30000),/changed/);a.close();const b=await open(f);assert.deepEqual(await b.pieces(f.parent.clipId,identity),[]);b.close()});

test('reopen estimates discard malformed rows, ignore stale identities and expire each piece separately',async t=>{
 const f=await fixture(),store=await open(f),identity=JSON.stringify(f.parent),start=Date.now();
 const media={...desc,mime:'video/mp4; codecs="avc1.42E01E"'};
 let now=start;t.mock.method(Date,'now',()=>now);
 let db;
 try{
  await store.savePiece(f.parent.clipId,identity,media,0,new Uint8Array(16384),start+1000);
  await store.savePiece(f.parent.clipId,identity,media,1,new Uint8Array(3616),start+20000);
  await store.savePiece(f.parent.clipId,'earlier identity',{...media,infoHash:'1'.repeat(40)},0,new Uint8Array(16384),start+30000);
  db=await new Promise((resolve,reject)=>{const request=indexedDB.open('same-end-social-feed-v1');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)});
  await new Promise((resolve,reject)=>{
   const tx=db.transaction('pieces','readwrite');
   tx.objectStore('pieces').put({ns:JSON.stringify([f.room,f.identity.publicKey]),id:f.parent.clipId,hash:'2'.repeat(40),index:0,identity,descriptor:'invalid',bytes:new Uint8Array(16384),until:start+30000});
   tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);
  });
  await store.restorePieceEstimates([f.record]);
  assert.equal(store.estimatedSavedBytes(f.parent.clipId,identity),20000);
  assert.equal(store.estimatedSavedBytes(f.parent.clipId,'earlier identity'),0);
  now=start+1000;
  assert.equal(store.estimatedSavedBytes(f.parent.clipId,identity),3616);
  await store.removePieces(f.parent.clipId);
  assert.equal(store.estimatedSavedBytes(f.parent.clipId,identity),0);
 }finally{db?.close();store.close();await deleteSocialFeedDisk(f.room,f.identity.publicKey)}
});

test('an estimate cursor failure leaves the reopened post and draft usable',async t=>{
 const f=await fixture(),store=await open(f),receiver=createClipRoom();
 await store.savePost(f.record);await store.saveViewing({draft:'Keep this thought'});
 store.close();
 const native=IDBObjectStore.prototype.openCursor;
 t.mock.method(IDBObjectStore.prototype,'openCursor',function(...args){
  if(this.name==='pieces')throw Error('Estimate cursor unavailable');
  return native.apply(this,args);
 });
 try{
  receiver.attach({roomId:f.room,sourceKey:f.identity.publicKey,engine:{drop(){},has(){return false}},current:()=>true,peers:()=>[],send:()=>false,canForward:()=>false,changed(){}});
  await receiver.enableStorage();
  assert.equal(receiver.list()[0]?.clipId,f.parent.clipId);
  assert.equal(receiver.postStorageEnabled(),true);
  assert.equal((await receiver.viewingStore().viewing()).draft,'Keep this thought');
 }finally{receiver.clear();await deleteSocialFeedDisk(f.room,f.identity.publicKey)}
});

test('invalid optional proof is discarded without losing valid parent text',async()=>{const f=await fixture(),a=await open(f);await a.savePost(f.record);const db=await new Promise((res,rej)=>{const r=indexedDB.open('same-end-social-feed-v1');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});await new Promise((res,rej)=>{const tx=db.transaction('posts','readwrite');tx.objectStore('posts').put({ns:JSON.stringify([f.room,f.identity.publicKey]),id:f.parent.clipId,record:{...f.record,stills:[{signature:'bad'}]}});tx.oncomplete=res;tx.onerror=()=>rej(tx.error)});const result=await a.posts();assert.equal(result.length,1);assert.equal(result[0].parent.caption,'A useful moment');assert.deepEqual(result[0].stills,[]);assert.deepEqual((await a.posts())[0].stills,[]);db.close();a.close();await deleteSocialFeedDisk(f.room,f.identity.publicKey)});

test('concurrent tab snapshots merge signed representations and keep original arrival',async()=>{const f=await fixture(),a=await open(f),b=await open(f),at=f.parent.issuedAtMs,common={roomId:f.room,sourceKey:f.identity.publicKey,clipId:f.parent.clipId,manifestSha256:f.parent.manifest.sha256,issuedAtMs:at,expiresAtMs:f.parent.expiresAtMs};const still=await signClipStillCard({type:'clip-still-card',version:'semk2-clip-still/1',...common,atMs:0,width:2,height:2,imageDescriptor:{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'image/jpeg',codecConfigId:'semk2-still/1',lengthBytes:10,infoHash:'1'.repeat(40),sha256:'2'.repeat(64)}},f.identity.privateKey);const audio=await signClipAudioAssetCard({type:'clip-audio-asset-card',version:'semk2-audio-asset/1',...common,durationMs:1000,audioDescriptor:{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'audio/mp4; codecs="mp4a.40.2"',codecConfigId:'semk2-audio-asset/1',lengthBytes:10,infoHash:'3'.repeat(40),sha256:'4'.repeat(64)}},f.identity.privateKey);await Promise.all([a.savePost({...f.record,stills:[still]}),b.savePost({...f.record,receivedAtMs:at+1,audio})]);const [result]=await a.posts();assert.equal(result.receivedAtMs,f.record.receivedAtMs);assert.equal(result.stills[0].signature,still.signature);assert.equal(result.audio.signature,audio.signature);a.close();b.close();await deleteSocialFeedDisk(f.room,f.identity.publicKey)});

test('global piece count is bounded and expired rows can be reclaimed',async()=>{const f=await fixture(),store=await open(f),db=await new Promise((res,rej)=>{const r=indexedDB.open('same-end-social-feed-v1');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)}),ns=JSON.stringify([f.room,f.identity.publicKey]);await new Promise((res,rej)=>{const tx=db.transaction('pieces','readwrite'),pieces=tx.objectStore('pieces');for(let index=0;index<1024;index++)pieces.put({ns,id:'full',hash:'h',index,until:Date.now()+30000,bytes:Uint8Array.of(1)});tx.oncomplete=res;tx.onerror=()=>rej(tx.error)});await assert.rejects(store.savePiece(f.parent.clipId,'id',desc,0,new Uint8Array(16384),Date.now()+30000),/full/);await new Promise((res,rej)=>{const tx=db.transaction('pieces','readwrite');tx.objectStore('pieces').put({ns,id:'full',hash:'h',index:0,until:1,bytes:Uint8Array.of(1)});tx.oncomplete=res;tx.onerror=()=>rej(tx.error)});await store.savePiece(f.parent.clipId,'id',desc,0,new Uint8Array(16384),Date.now()+30000);assert.equal((await store.pieces(f.parent.clipId,'id')).length,1);db.close();store.close();await deleteSocialFeedDisk(f.room,f.identity.publicKey)});

test('complete audio is atomic, scoped by room and parent, expires and is fenced by deletion',async()=>{
 const f=await fixture(),other=await fixture(),a=await open(f),b=await open(other),at=f.parent.issuedAtMs;
 const makeAudio=parent=>signClipAudioAssetCard({type:'clip-audio-asset-card',version:'semk2-audio-asset/1',roomId:f.room,sourceKey:f.identity.publicKey,clipId:parent.clipId,manifestSha256:parent.manifest.sha256,issuedAtMs:at,expiresAtMs:parent.expiresAtMs,durationMs:1000,audioDescriptor:{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'audio/mp4; codecs="mp4a.40.2"',codecConfigId:'semk2-audio-asset/1',lengthBytes:3,infoHash:'3'.repeat(40),sha256:'4'.repeat(64)}},f.identity.privateKey);
 const {signature,...base}=f.parent,parent2=await signClipCard({...base,clipId:randomKey()},f.identity.privateKey),audio=await makeAudio(f.parent),audio2=await makeAudio(parent2),bytes=Uint8Array.of(1,2,3);
 await a.saveAudio(f.parent,audio,bytes);await a.saveAudio(parent2,audio2,bytes);bytes[0]=8;
 const delivered=[],get=IDBObjectStore.prototype.get,all=IDBObjectStore.prototype.getAll;
 try{
  IDBObjectStore.prototype.get=function(key){if(this.name==='audio')delivered.push(key[1]);return get.apply(this,arguments)};
  IDBObjectStore.prototype.getAll=function(){assert.notEqual(this.name,'audio','selective reads must not clone all audio rows');return all.apply(this,arguments)};
  assert.deepEqual(await a.savedAudio(()=>false),[]);assert.deepEqual(delivered,[]);
  assert.deepEqual((await a.savedAudio((id,key)=>key===f.identity.publicKey&&id===parent2.clipId)).map(x=>x.parent.clipId),[parent2.clipId]);
  assert.deepEqual(delivered,[parent2.clipId]);
 }finally{IDBObjectStore.prototype.get=get;IDBObjectStore.prototype.getAll=all}
 assert.equal((await a.savedAudio()).length,2);assert.deepEqual(await b.savedAudio(),[]);a.close();const reopened=await open(f);assert.equal((await reopened.savedAudio())[0].bytes[0],1);
 await assert.rejects(reopened.saveAudio(f.parent,audio,Uint8Array.of(1,2)),/Invalid/);assert.equal((await reopened.savedAudio()).length,2);
 const put=IDBObjectStore.prototype.put;try{IDBObjectStore.prototype.put=function(...args){const request=put.apply(this,args);if(this.name==='audio')this.transaction.abort();return request};await assert.rejects(reopened.saveAudio(f.parent,audio,Uint8Array.of(9,9,9)))}finally{IDBObjectStore.prototype.put=put}assert.deepEqual([...(await reopened.savedAudio()).find(x=>x.parent.clipId===f.parent.clipId).bytes],[1,2,3]);
 await reopened.discardCorruptAudio(f.parent,audio,Uint8Array.of(9,2,3));
 assert.equal((await reopened.savedAudio()).length,2,'a concurrent repair at the same signed key survives');
 await reopened.discardCorruptAudio(f.parent,audio,Uint8Array.of(1,2,3));
 assert.deepEqual((await reopened.savedAudio()).map(row=>row.parent.clipId),[parent2.clipId]);
 const now=Date.now;try{Date.now=()=>f.parent.expiresAtMs;assert.deepEqual(await reopened.savedAudio(()=>false),[]);Date.now=now;assert.deepEqual(await reopened.savedAudio(),[])}finally{Date.now=now}
 await reopened.saveAudio(f.parent,audio,Uint8Array.of(1,2,3));await deleteSocialFeedDisk(f.room,f.identity.publicKey);await assert.rejects(reopened.savedAudio(),/changed/);await assert.rejects(reopened.saveAudio(f.parent,audio,Uint8Array.of(1,2,3)),/changed/);reopened.close();b.close();const clean=await open(f);assert.deepEqual(await clean.savedAudio(),[]);clean.close();await deleteSocialFeedDisk(f.room,f.identity.publicKey);await deleteSocialFeedDisk(other.room,other.identity.publicKey);
});


test('recognition survives post storage only for an exact signed parent binding',async()=>{
 const f=await fixture(),store=await open(f),card=f.parent,proof=await signClipAudioProof({type:'clip-audio-transcript',version:'semk2-clip-audio/1',roomId:f.room,sourceKey:f.identity.publicKey,clipId:card.clipId,manifestSha256:card.manifest.sha256,durationMs:card.durationMs,sampleStartMs:0,sampleEndMs:10000,id:randomKey(),revision:0,text:'The crowd is watching the game.'},f.identity.privateKey,card);
 await store.savePost({...f.record,recognition:proof});store.close();const reopened=await open(f),rows=await reopened.posts();assert.equal(rows[0].recognition.signature,proof.signature);assert.equal(rows[0].recognition.text,proof.text);assert.throws(()=>validateSocialPost({...f.record,recognition:{...proof,clipId:randomKey()}},f.room,f.identity.publicKey));assert.throws(()=>validateSocialPost({...f.record,recognition:{...proof,text:'A different complete looking sentence.'}},f.room,f.identity.publicKey));reopened.close();await deleteSocialFeedDisk(f.room,f.identity.publicKey);
});

test('adjacent signed samples survive a subsequent primary-only save and a reopen, with a legacy-readable post', async () => {
 const f=await fixture(), store=await open(f), card=f.parent;
 const sample=(start,text)=>signClipAudioProof({type:'clip-audio-transcript',version:'semk2-clip-audio/1',roomId:f.room,sourceKey:f.identity.publicKey,clipId:card.clipId,manifestSha256:card.manifest.sha256,durationMs:card.durationMs,sampleStartMs:start,sampleEndMs:start+10000,id:randomKey(),revision:0,text},f.identity.privateKey,card);
 const primary=await sample(0,'Green United pass into the box.');
 const secondary=await sample(10000,'the goalkeeper makes a save.');
 const passages={type:'clip-audio-passages/1',primary,secondary};
 await store.savePost({...f.record,recognition:primary,passages});
 await store.savePost({...f.record,recognition:primary});
 store.close();
 const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('same-end-social-feed-v1');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
 const row=await new Promise((resolve,reject)=>{const r=db.transaction('posts').objectStore('posts').get([JSON.stringify([f.room,f.identity.publicKey]),card.clipId]);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});db.close();
 assert.equal('passages' in row.record,false);
 assert.equal(row.record.recognition.signature,primary.signature);
 const reopened=await open(f);const [saved]=await reopened.posts();assert.deepEqual(saved.passages,passages);
 const altered={...passages,secondary:{...secondary,text:'Another outcome.'}};
 assert.throws(()=>validateSocialPost({...saved,passages:altered},f.room,f.identity.publicKey));
 const repaired=validateSocialPost({...saved,passages:altered},f.room,f.identity.publicKey,Date.now(),true);
 assert.equal(repaired.passages,undefined);assert.equal(repaired.recognition.signature,primary.signature);
 reopened.close();await deleteSocialFeedDisk(f.room,f.identity.publicKey);
});

test('a later signed correction replaces saved opening words and survives older snapshots and reopen',async()=>{
 const f=await fixture(),card=f.parent,store=await open(f);
 const sample=(start,text)=>signClipAudioProof({type:'clip-audio-transcript',version:'semk2-clip-audio/1',roomId:f.room,sourceKey:f.identity.publicKey,clipId:card.clipId,manifestSha256:card.manifest.sha256,durationMs:card.durationMs,sampleStartMs:start,sampleEndMs:start+10000,id:randomKey(),revision:0,text},f.identity.privateKey,card);
 const opening=await sample(0,'The commentator says it was a goal.');
 const correction=await sample(10000,'The referee has ruled the goal out.');
 for(const recognition of [opening,correction,opening])await store.savePost({...f.record,recognition});
 store.close();
 const reopened=await open(f),[post]=await reopened.posts();
 assert.equal(post.recognition.signature,correction.signature);
 assert.equal(post.parent.signature,card.signature);
 reopened.close();await deleteSocialFeedDisk(f.room,f.identity.publicKey);
});


test('signed position persists through clip room bindings and cannot roll back a newer live proof',async()=>{
 const f=await fixture(), source=createProgrammePositions(), subject=()=>({signature:f.parent.signature,expiresAtMs:f.parent.expiresAtMs,durationMs:f.parent.durationMs});
 const base={roomId:f.room,sourceKey:f.identity.publicKey,current:()=>true,peers:()=>['peer'],send:()=>true,subject,changed:()=>{}};
 source.attach({...base,privateKey:f.identity.privateKey});
 const input={recordingId:randomKey(),startMs:1000,endMs:21000,precision:'exact',uncertaintyMs:0};
 const old=await source.publish('clip',f.parent.clipId,input), newer=await source.publish('clip',f.parent.clipId,{...input,startMs:2000,endMs:22000});
 const store=await open(f);await store.savePost({...f.record,position:old});store.close();
 assert.throws(()=>validateSocialPost({...f.record,position:{...old,endMs:old.endMs+1}},f.room,f.identity.publicKey));
 assert.equal(validateSocialPost({...f.record,position:{...old,endMs:old.endMs+1}},f.room,f.identity.publicKey,Date.now(),true).position,undefined);
 assert.equal(validateSocialPost(f.record,f.room,f.identity.publicKey).position,undefined);
 const positions=createProgrammePositions(),room=createClipRoom();
 positions.attach({...base,privateKey:undefined,subject:(_kind,id)=>room.list().find(c=>c.clipId===id)?subject():undefined,changed:p=>{if(p?.subject.kind==='clip')room.persistPost(p.subject.id)}});
 room.attach({roomId:f.room,sourceKey:f.identity.publicKey,engine:{drop(){},has(){return false}},current:()=>true,peers:()=>['peer'],send:()=>false,canForward:()=>false,changed(){},proofs:id=>({stills:[],position:positions.get('clip',id)}),restoreProofs:r=>{if(r.position)positions.restore(r.position)}});
 await room.enableStorage();assert.deepEqual(positions.get('clip',f.parent.clipId),old);
 assert.equal(formatProgrammeAge(positions.get('clip',f.parent.clipId),{recordingId:input.recordingId,edgeMs:31000}),'≈ 10s behind latest received sound');
 positions.receive('peer',JSON.stringify(newer));assert.deepEqual(positions.get('clip',f.parent.clipId),newer);
 assert.equal(positions.restore(old),false);assert.equal(positions.restore({...newer,startMs:3000}),false);
 await new Promise(r=>setTimeout(r,30));room.clear();positions.clear();
 const reopened=await open(f);assert.deepEqual((await reopened.posts())[0].position,newer);await reopened.savePost({...f.record,position:old});assert.deepEqual((await reopened.posts())[0].position,newer);reopened.close();source.clear();await deleteSocialFeedDisk(f.room,f.identity.publicKey);
});

test('live signed position arriving before storage opens wins over the older saved position',async()=>{
 const f=await fixture(),subject={signature:f.parent.signature,expiresAtMs:f.parent.expiresAtMs,durationMs:f.parent.durationMs};
 const common={roomId:f.room,sourceKey:f.identity.publicKey,current:()=>true,peers:()=>['peer'],send:()=>true,changed:()=>{}};
 const source=createProgrammePositions();source.attach({...common,privateKey:f.identity.privateKey,subject:()=>subject});
 const input={recordingId:randomKey(),startMs:0,endMs:20000,precision:'exact',uncertaintyMs:0},old=await source.publish('clip',f.parent.clipId,input),latest=await source.publish('clip',f.parent.clipId,{...input,startMs:1000,endMs:21000});
 const store=await open(f);await store.savePost({...f.record,position:old});store.close();
 const room=createClipRoom(),positions=createProgrammePositions();positions.attach({...common,subject:(_kind,id)=>room.list().some(c=>c.clipId===id)?subject:undefined,changed:p=>{if(p?.subject.kind==='clip')room.persistPost(p.subject.id)}});
 room.attach({...common,engine:{drop(){},has(){return false}},canForward:()=>false,proofs:id=>({stills:[],position:positions.get('clip',id)}),restoreProofs:r=>{if(r.position)positions.restore(r.position)}});
 room.receive('peer',JSON.stringify(f.parent));positions.receive('peer',JSON.stringify(latest));await room.enableStorage();assert.deepEqual(positions.get('clip',f.parent.clipId),latest);
 await new Promise(r=>setTimeout(r,30));room.clear();positions.clear();const reopened=await open(f);assert.deepEqual((await reopened.posts())[0].position,latest);reopened.close();source.clear();await deleteSocialFeedDisk(f.room,f.identity.publicKey);
});

test('legacy saved media may lack an original arrival and a later save keeps the earliest known receipt',async()=>{
 const f=await fixture(),store=await open(f);
 try{
  await store.savePost({...f.record,receivedAtMs:null});
  assert.equal((await store.posts())[0].receivedAtMs,null);
  const first=Date.now()-120000;
  for(const time of [first,first+60000,null])await store.savePost({...f.record,receivedAtMs:time});
  assert.equal((await store.posts())[0].receivedAtMs,first);
 }finally{store.close()}
});

test('previous production release can read and rewrite a post while preserving the private position index',async t=>{
 const {execFileSync}=await import('node:child_process');
 const base='418d74d2d62ea20e3464203a687ee63aa29487eb:apps/family-pilot/src/social-feed-disk.ts';
 let legacySource;
 try { legacySource=execFileSync('git',['show',base],{encoding:'utf8',stdio:['ignore','pipe','pipe']}); }
 catch { return t.skip('Full Git history is required to execute the previous production client'); }
 const legacyBundle=await build({stdin:{contents:legacySource,resolveDir:process.cwd()+'/src',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
 const legacy=await import('data:text/javascript;base64,'+Buffer.from(legacyBundle.outputFiles[0].contents).toString('base64'));
 const f=await fixture(),positions=createProgrammePositions();positions.attach({roomId:f.room,sourceKey:f.identity.publicKey,privateKey:f.identity.privateKey,current:()=>true,peers:()=>[],send:()=>true,changed:()=>{},subject:()=>({signature:f.parent.signature,expiresAtMs:f.parent.expiresAtMs,durationMs:f.parent.durationMs})});
 const proof=await positions.publish('clip',f.parent.clipId,{recordingId:randomKey(),startMs:0,endMs:20000,precision:'exact',uncertaintyMs:0});
 const current=await open(f);await current.savePost({...f.record,receivedAtMs:null,position:proof});const prior=await legacy.openSocialFeedDisk(f.room,f.identity.publicKey);
 const oldRows=await prior.posts();assert.equal(oldRows.length,1);assert.equal(oldRows[0].receivedAtMs,0);assert.equal(oldRows[0].position,undefined);
 await Promise.all([prior.savePost(oldRows[0]),current.savePost({...f.record,receivedAtMs:null,position:proof}),prior.saveViewing({draft:'preserved by old client'})]);
 const [saved]=await current.posts();assert.equal(saved.receivedAtMs,null);assert.deepEqual(saved.position,proof);assert.equal((await current.viewing()).draft,'preserved by old client');
 prior.close();current.close();positions.clear();await deleteSocialFeedDisk(f.room,f.identity.publicKey);
});

test('damaged or orphaned private positions are removed without losing the post',async()=>{
 const f=await fixture(),store=await open(f);await store.savePost(f.record);
 const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('same-end-social-feed-v1');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)}),ns=JSON.stringify([f.room,f.identity.publicKey]);
 await new Promise((resolve,reject)=>{const tx=db.transaction('state','readwrite'),os=tx.objectStore('state'),get=os.get(ns);get.onsuccess=()=>os.put({...get.result,positions:{[f.parent.clipId]:{signature:'forged'},[randomKey()]:{signature:'orphan'}}});tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)});
 const [post]=await store.posts();assert.equal(post.parent.clipId,f.parent.clipId);assert.equal(post.position,undefined);
 const row=await new Promise((resolve,reject)=>{const tx=db.transaction('state','readonly'),get=tx.objectStore('state').get(ns);get.onsuccess=()=>resolve(get.result);get.onerror=()=>reject(get.error)});assert.equal(row.positions,undefined);
 db.close();store.close();await deleteSocialFeedDisk(f.room,f.identity.publicKey);
});


test('expired videos in past rooms cannot block a new goal, but live posts still have their global limit',async t=>{
 const original=globalThis.indexedDB;
 globalThis.indexedDB=new IDBFactory();
 t.after(()=>{globalThis.indexedDB=original});
 const start=Date.now();
 let now=start;
 t.mock.method(Date,'now',()=>now);
 const past=await fixture(),current=await fixture(),live=await fixture();
 const store=await open(current),other=await open(live);
 t.after(()=>{store.close();other.close()});
 const db=await new Promise((resolve,reject)=>{
  const r=indexedDB.open('same-end-social-feed-v1');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
 });
 t.after(()=>db.close());
 const ns=f=>JSON.stringify([f.room,f.identity.publicKey]);
 const count=()=>new Promise((resolve,reject)=>{
  const r=db.transaction('posts').objectStore('posts').count();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
 });
 // Four previous rooms containing 64 valid, independently signed cards each.
 const rows=[];
 for(let i=0;i<4;i++){
  const f=i===0?past:await fixture();
  const {signature,...base}=f.parent;
  for(let j=0;j<64;j++){
   const parent=await signClipCard({...base,clipId:randomKey(),expiresAtMs:start+(i===0&&j===0?1:30_000)},f.identity.privateKey);
   rows.push({ns:ns(f),id:parent.clipId,record:{...f.record,parent}});
  }
 }
 await new Promise((resolve,reject)=>{
  const tx=db.transaction('posts','readwrite');
  for(const row of rows)tx.objectStore('posts').put(row);
  tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
 });
 await assert.rejects(store.savePost(current.record),/Saved post limit reached/);
 assert.equal(await count(),256);
 now=start+1;
 await store.savePost(current.record);
 assert.equal(await count(),256);
 assert.deepEqual((await store.posts()).map(r=>r.parent.clipId),[current.parent.clipId]);
 await assert.rejects(other.savePost(live.record),/Saved post limit reached/);
 const old=await open(past);
 try{assert.deepEqual((await old.posts()).map(r=>r.parent.clipId).sort(),rows.slice(1,64).map(r=>r.id).sort())}
 finally{old.close()}
});

test('replacement removes exact signed displaced post and position atomically, preserving unrelated data',async()=>{
 const f=await fixture(),other=await fixture(),store=await open(f),otherStore=await open(other),positions=createProgrammePositions();
 positions.attach({roomId:f.room,sourceKey:f.identity.publicKey,privateKey:f.identity.privateKey,current:()=>true,peers:()=>[],send:()=>true,changed:()=>{},subject:()=>({signature:f.parent.signature,expiresAtMs:f.parent.expiresAtMs,durationMs:f.parent.durationMs})});
 const proof=await positions.publish('clip',f.parent.clipId,{recordingId:randomKey(),startMs:0,endMs:20000,precision:'exact',uncertaintyMs:0});
 await store.savePost({...f.record,position:proof});await otherStore.savePost(other.record);await store.saveViewing({draft:'keep'});
 const identity=JSON.stringify(f.parent);await store.savePiece(f.parent.clipId,identity,desc,0,new Uint8Array(16384),Date.now()+20000);
 const {signature,...base}=f.parent,conflict=await signClipCard({...base,caption:'A different signed post'},f.identity.privateKey),next=await signClipCard({...base,clipId:randomKey()},f.identity.privateKey),record={...f.record,parent:next};
 await store.savePost(record,[conflict]);assert.equal((await store.posts()).length,2,'different signed identity cannot remove the old record');
 await assert.rejects(store.savePost(record,[{...f.parent,caption:'forged'}]),/signature/i);
 await store.savePost(record,[f.parent,next]);assert.deepEqual((await store.posts()).map(x=>x.parent.clipId),[next.clipId]);assert.equal((await store.viewing()).draft,'keep');assert.equal((await store.pieces(f.parent.clipId,identity)).length,1);assert.equal((await otherStore.posts()).length,1);
 const db=await new Promise((resolve,reject)=>{const req=indexedDB.open('same-end-social-feed-v1');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});
 const row=await new Promise((resolve,reject)=>{const tx=db.transaction('state','readonly'),req=tx.objectStore('state').get(JSON.stringify([f.room,f.identity.publicKey]));req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});assert.equal(row.positions,undefined);db.close();
 await deleteSocialFeedDisk(f.room,f.identity.publicKey);await assert.rejects(store.savePost(record,[f.parent]),/changed/);store.close();otherStore.close();positions.clear();await deleteSocialFeedDisk(other.room,other.identity.publicKey);
});

test('failed replacement rolls back displaced post and its position',async t=>{
 const f=await fixture(),store=await open(f),positions=createProgrammePositions();
 positions.attach({roomId:f.room,sourceKey:f.identity.publicKey,privateKey:f.identity.privateKey,current:()=>true,peers:()=>[],send:()=>true,changed:()=>{},subject:()=>({signature:f.parent.signature,expiresAtMs:f.parent.expiresAtMs,durationMs:f.parent.durationMs})});
 const proof=await positions.publish('clip',f.parent.clipId,{recordingId:randomKey(),startMs:0,endMs:20000,precision:'exact',uncertaintyMs:0});await store.savePost({...f.record,position:proof});
 const {signature,...base}=f.parent,next=await signClipCard({...base,clipId:randomKey()},f.identity.privateKey),native=IDBObjectStore.prototype.put;
 const mock=t.mock.method(IDBObjectStore.prototype,'put',function(value,...args){if(this.name==='posts'&&value.id===next.clipId)throw Error('injected failure');return native.call(this,value,...args)});
 await assert.rejects(store.savePost({...f.record,parent:next},[f.parent]),/injected failure/);mock.mock.restore();
 const rows=await store.posts();assert.equal(rows.length,1);assert.deepEqual(rows[0].parent,f.parent);assert.deepEqual(rows[0].position,proof);
 store.close();positions.clear();await deleteSocialFeedDisk(f.room,f.identity.publicKey);
});


test('saved ladder appends independent signed rungs and refuses a conflicting replacement',async()=>{
 const f=await fixture(),store=await open(f),{signature,...base}=f.parent;
 const make=async(name,bytes)=>{
  const child=await signClipCard({...base,clipId:randomKey(),totalBytes:bytes},f.identity.privateKey);
  const profile={name,width:name==='tiny'?320:960,height:name==='tiny'?180:540,frameRate:name==='tiny'?15:30,codec:'avc1'};
  return signClipRenditionCard({type:'clip-rendition-card',version:'semk2-clip-rendition/2',roomId:f.room,sourceKey:f.identity.publicKey,parentClipId:f.parent.clipId,parentSignature:f.parent.signature,parentManifestSha256:f.parent.manifest.sha256,rendition:'video-ladder/2',issuedAtMs:Date.now(),expiresAtMs:f.parent.expiresAtMs,profile,child},f.identity.privateKey,f.parent);
 };
 const tiny=await make('tiny',100),medium=await make('medium',200),replacement=await make('tiny',300);
 await store.savePost({...f.record,renditions:[tiny]});await store.savePost({...f.record,renditions:[medium]});
 await assert.rejects(store.savePost({...f.record,renditions:[replacement]}),/conflict/);store.close();
 const reopened=await open(f);
 const records=await reopened.posts();
 assert.deepEqual(records[0].renditions.map(x=>x.profile.name),['tiny','medium']);
 for(const envelope of [tiny,medium]){
  const child=envelope.child,identity=JSON.stringify([envelope.parentSignature,child]);
  const descriptor={...desc,mime:'video/mp4; codecs="avc1.42E01E"',lengthBytes:child.totalBytes};
  await reopened.savePiece(child.clipId,identity,descriptor,0,new Uint8Array(child.totalBytes),child.expiresAtMs);
 }
 reopened.close();
 const next=await open(f);await next.restorePieceEstimates(await next.posts());
 for(const envelope of [tiny,medium]){
  const child=envelope.child;
  assert.equal(next.estimatedSavedBytes(child.clipId,JSON.stringify([envelope.parentSignature,child])),child.totalBytes);
  assert.equal(next.estimatedSavedBytes(child.clipId,JSON.stringify([replacement.signature,child])),0);
 }
 next.close();await deleteSocialFeedDisk(f.room,f.identity.publicKey);
});

test('saved media reads return only active namespace and requested family payloads', async () => {
 const seeded = await seedSavedMedia();
 assert.deepEqual(await readSavedMedia(seeded), expectedScopedReads(seeded.inventory));
});

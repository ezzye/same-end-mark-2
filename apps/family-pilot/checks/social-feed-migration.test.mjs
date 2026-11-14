import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import 'fake-indexeddb/auto';
import {build} from 'esbuild';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const built=await build({stdin:{contents:`export * from './src/social-feed-disk';export {createSourceIdentity,randomKey} from './src/authority';export {signClipCard} from './src/clip-contract';export {createClipRoom} from './src/clip-room'`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {openSocialFeedDisk,deleteSocialFeedDisk,createSourceIdentity,randomKey,signClipCard,createClipRoom}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const request=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
const completion=tx=>new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error)});

test('v1 upgrade waits for a blocker, fails visibly, retries and preserves existing records',async()=>{
 const identity=await createSourceIdentity(),room=randomKey(),now=Date.now(),ns=JSON.stringify([room,identity.publicKey]);
 const parent=await signClipCard({type:'clip-card',version:'semk2-clip/1',roomId:room,sourceKey:identity.publicKey,clipId:randomKey(),caption:'Saved before upgrade',issuedAtMs:now,expiresAtMs:now+60000,durationMs:20000,totalBytes:20000,objectCount:2,manifest:{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'application/vnd.same-end.clip+json',codecConfigId:'clip-manifest/1',lengthBytes:120,infoHash:'a'.repeat(40),sha256:'b'.repeat(64)}},identity.privateKey);
 const record={version:'same-end-local-post/1',parent,stills:[],captureSession:null,sourceOrder:null,eventTime:null,receivedAtMs:now};
 const open=indexedDB.open('same-end-social-feed-v1',1);open.onupgradeneeded=()=>{open.result.createObjectStore('state',{keyPath:'ns'});open.result.createObjectStore('posts',{keyPath:['ns','id']});open.result.createObjectStore('pieces',{keyPath:['ns','id','hash','index']})};
 const old=await request(open),tx=old.transaction(['state','posts','pieces'],'readwrite'),end=completion(tx);tx.objectStore('state').put({ns,epoch:0,viewing:{draft:'kept'}});tx.objectStore('posts').put({ns,id:parent.clipId,record});tx.objectStore('pieces').put({ns,id:parent.clipId,hash:'c'.repeat(40),index:0,identity:'original',descriptor:'{}',bytes:Uint8Array.of(7),until:now+60000});await end;
 let versionChange=false;old.onversionchange=()=>{versionChange=true};
 const warnings=[],clipRoom=createClipRoom();clipRoom.attach({roomId:room,sourceKey:identity.publicKey,engine:{drop(){},has(){return false}},current:()=>true,peers:()=>[],send:()=>false,canForward:()=>false,changed(){},storageStatus:message=>warnings.push(message)});
 await clipRoom.enableStorage();assert(versionChange);assert.equal(clipRoom.storageEnabled(),true);assert.equal(clipRoom.postStorageEnabled(),false);assert.equal(clipRoom.postStorageFailure(),'blocked');assert.match(warnings.at(-1),/Close other Same End tabs/);
 // A repeated open queues behind the still-blocked upgrade. Keep it bounded
 // and retain the blocker guidance until the old connection is released.
 const nativeSetTimeout=globalThis.setTimeout;try{globalThis.setTimeout=(fn,delay,...args)=>nativeSetTimeout(fn,delay===5000?20:delay,...args);await clipRoom.enableStorage()}finally{globalThis.setTimeout=nativeSetTimeout}
 assert.equal(clipRoom.postStorageFailure(),'blocked');assert.match(warnings.at(-1),/Close other Same End tabs/);old.close();
 await clipRoom.enableStorage();assert.equal(clipRoom.postStorageFailure(),undefined);assert.equal(clipRoom.postStorageEnabled(),true);assert.equal(clipRoom.list()[0].signature,parent.signature);clipRoom.clear();
 const fresh=await openSocialFeedDisk(room,identity.publicKey);assert.equal((await fresh.posts())[0].parent.signature,parent.signature);assert.deepEqual(await fresh.viewing(),{draft:'kept'});assert.deepEqual([...(await fresh.pieces(parent.clipId,'original'))[0].bytes],[7]);assert.deepEqual(await fresh.savedAudio(),[]);
 // A cooperative open client releases its connection for a future upgrade.
 const upgrade=indexedDB.open('same-end-social-feed-v1',3);upgrade.onupgradeneeded=()=>{};const next=await request(upgrade);await assert.rejects(fresh.posts(),/closed/);next.close();fresh.close();await deleteSocialFeedDisk(room,identity.publicKey).catch(()=>{});
});

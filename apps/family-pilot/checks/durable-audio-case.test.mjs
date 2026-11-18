import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertMutedAudioResume,assertSavedAudio,openStorageControls,committedAudio} from './durable-audio-case.mjs';
test('durable receipt rejects wrong source, signature, bytes, digest, expiry and duplicates',()=>{
 const until=Date.now()+60000,parent={clipId:'p',sourceKey:'s',signature:'parent',expiresAtMs:until},audio={signature:'audio',audioDescriptor:{lengthBytes:12}},row={id:'p',sourceKey:'s',parentSignature:'parent',audioSignature:'audio',sha256:'digest',bytes:12,until};
 assertSavedAudio([row],parent,audio,'digest');for(const field of ['id','sourceKey','parentSignature','audioSignature','sha256','bytes','until'])assert.throws(()=>assertSavedAudio([{...row,[field]:field==='until'?Date.now()-1:'wrong'}],parent,audio,'digest'));assert.throws(()=>assertSavedAudio([row,row],parent,audio,'digest'));
});

test('saved position and mute must be verified at the native start and during playback',()=>{
 const nativeStart={trusted:true,id:'clip-audio-player',post:'saved',muted:true,position:3};
 const active={post:'saved',muted:true,paused:false,time:3.5};
 const result={before:{observer:{calls:[],starts:[]}},after:{observer:{starts:[nativeStart]}},active};
 assert.deepEqual(assertMutedAudioResume(result,'saved',3),nativeStart);
 for(const change of [{trusted:false},{post:'another'},{muted:false},{position:0}]){
  assert.throws(()=>assertMutedAudioResume({...result,after:{observer:{starts:[{...nativeStart,...change}]}}},'saved',3));
 }
 for(const change of [{muted:false},{paused:true},{time:3}]){
  assert.throws(()=>assertMutedAudioResume({...result,active:{...active,...change}},'saved',3));
 }
 assert.throws(()=>assertMutedAudioResume({...result,before:{observer:{calls:[{}],starts:[]}}},'saved',3));
 assert.throws(()=>assertMutedAudioResume({...result,before:{observer:{calls:[],starts:[nativeStart]}}},'saved',3));
});


test('storage journey opens each closed disclosure without closing an open one',async()=>{
 const names=['#room-controls','#viewing-options >> xpath=..','#viewing-options','#clip-storage'],state=new Map(names.map((name,i)=>[name,i===1])),clicks=[],steps=[];
 const page={locator:name=>({getAttribute:async attr=>{assert.equal(attr,'open');return state.get(name)?'':null},locator:selector=>{assert.equal(selector,':scope > summary');return {click:async()=>{clicks.push(name);state.set(name,true)}}}})};
 await openStorageControls(page,name=>steps.push(name));assert.deepEqual(clicks,[names[0],names[2],names[3]]);assert.deepEqual(steps,['opt-out-open-room','opt-out-open-connection','opt-out-open-viewing','opt-out-open-storage']);
});

// Additional publishers share the room owner's viewing store, not their own namespace.
test('audio receipt reads the exact room owner namespace for an additional source',async()=>{
 const {IDBFactory,IDBKeyRange}=await import('fake-indexeddb');const previous=globalThis.indexedDB,previousRange=globalThis.IDBKeyRange;globalThis.indexedDB=new IDBFactory();globalThis.IDBKeyRange=IDBKeyRange;
 try{
  const db=await new Promise((ok,no)=>{const r=indexedDB.open('same-end-social-feed-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('audio',{keyPath:['ns','id','sourceKey']});r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
  const parent={roomId:'room',sourceKey:'publisher',clipId:'clip',signature:'parent'},row={ns:JSON.stringify(['room','owner']),id:'clip',sourceKey:'publisher',parent,audio:{signature:'audio'},bytes:new Uint8Array([1,2,3]),until:Date.now()+60000};
  await new Promise((ok,no)=>{const tx=db.transaction('audio','readwrite');tx.objectStore('audio').put(row);tx.oncomplete=ok;tx.onerror=()=>no(tx.error)});db.close();
  const page={evaluate:(fn,arg)=>fn(arg)};assert.deepEqual(await committedAudio(page,parent),[]);assert.equal((await committedAudio(page,parent,'owner')).length,1);assert.deepEqual(await committedAudio(page,{...parent,roomId:'other'},'owner'),[]);
 }finally{globalThis.indexedDB=previous;if(previousRange===undefined)delete globalThis.IDBKeyRange;else globalThis.IDBKeyRange=previousRange}
});

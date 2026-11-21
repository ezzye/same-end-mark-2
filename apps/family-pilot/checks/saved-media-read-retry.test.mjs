import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture, tick} from './clip-app-fixture.mjs';

for (const family of ['audio', 'pictures', 'programme pictures']) {
 test(`Retry reads saved ${family} again after a temporary failure with no peers`, async () => {
  const f = await fixture();
  let attempts = 0;
  let unavailable = true;
  const read = async () => {
   attempts++;
   if (unavailable) throw Error('Temporary read failure');
   return [];
  };
  const store = {
   savedAudio: family === 'audio' ? read : async () => [],
   savedStills: family === 'pictures' ? read : async () => [],
   savedProgrammeStills: family === 'programme pictures' ? read : async () => [],
  };
  globalThis.__clip.stills.localSnapshot = () => [];
  f.room.viewingStore = () => store;
  f.api.authenticatePlayback();
  f.api.attachStorage();
  await tick();
  await tick();
  const first = attempts;
  assert(first > 0, 'opening room storage reads saved media');
  assert.match(f.elements('clip-storage-status').textContent, /could not read|could not be read/i);
  f.elements('clip-storage-retry').onclick();
  await tick();
  await tick();
  assert(attempts > first, 'retry must issue another disk read even with an open database');
  const repeatedFailure = attempts;
  unavailable = false;
  f.elements('clip-storage-retry').onclick();
  await tick();
  await tick();
  assert(attempts > repeatedFailure);
  assert.doesNotMatch(f.elements('clip-storage-status').textContent, /could not read|could not be read/i);
 });
}

test('a recovered media read leaves an outstanding audio write failure visible', async () => {
 const f = await fixture();
 let blocked = true, audioReads = 0, pictureReads = 0;
 const store = {
  saveAudio: async () => { throw Error('Cannot write this clip'); },
  savedAudio: async () => { audioReads++; if (blocked) throw Error('Audio unavailable'); return []; },
  savedStills: async () => { pictureReads++; if (blocked) throw Error('Pictures unavailable'); return []; },
  savedProgrammeStills: async () => [],
 };
 globalThis.__clip.stills.localSnapshot = () => [];
 globalThis.__clip.assets.localSnapshot = () => [{parent:{}, card:{}, bytes:new Uint8Array(1)}];
 f.room.viewingStore = () => store;
 f.api.authenticatePlayback();
 f.api.attachStorage();
 await tick(); await tick();
 assert.match(f.elements('clip-storage-status').textContent, /saved audio and pictures/);
 blocked = false;
 f.elements('clip-storage-retry').onclick();
 await tick(); await tick();
 assert(audioReads >= 2 && pictureReads >= 2);
 assert.match(f.elements('clip-storage-status').textContent, /Some audio could not be saved/);
});

for (const failed of ['clip pictures','programme pictures']) {
 test(`hydrates the available picture family while ${failed} remain retryable`,async()=>{
  const f=await fixture(),sourceKey='A'.repeat(43),now=Date.now();
  const parent={clipId:'test-clip',sourceKey,durationMs:1000,caption:'Fixture',issuedAtMs:now,
   expiresAtMs:now+30000,manifest:{sha256:'a'.repeat(64)}};
  const clipPicture={clipId:parent.clipId,version:'semk2-clip-still/1',imageDescriptor:{infoHash:'b'.repeat(40)}};
  const programmePicture={stillId:'p'.repeat(43)}, bytes=Uint8Array.of(2);
  let blocked=true,seen=new Set();
  const store={
   savedAudio:async()=>[],
   async savedStills(){
    if(blocked&&failed==='clip pictures')throw Error('Clip picture read failed');
    return [{parent,card:clipPicture,bytes}];
   },
   async savedProgrammeStills(){
    if(blocked&&failed==='programme pictures')throw Error('Programme picture read failed');
    return [{card:programmePicture,bytes}];
   }
  };
  f.room.list=()=>[parent];
  f.room.viewingStore=()=>store;
  globalThis.__clip.stills.objectAssociations=()=>[];
  globalThis.__clip.stills.restoreLocal=async(card,data,current)=>{
   assert(current());assert.equal(card,clipPicture);assert.equal(data,bytes);
   seen.add('clip pictures');
  };
  f.api.programmeStills.restoreLocal=async(copies,current)=>{
   assert(current());assert.deepEqual(copies,[{card:programmePicture,bytes}]);
   seen.add('programme pictures');
  };
  f.api.authenticatePlayback();
  f.api.attachStorage();
  await tick();await tick();
  assert.deepEqual([...seen],failed==='clip pictures'?['programme pictures']:['clip pictures']);
  assert.match(f.elements('clip-storage-status').textContent,/could not read its saved pictures/);
  blocked=false;
  f.elements('clip-storage-retry').onclick();
  await tick();await tick();
  assert.deepEqual([...seen].sort(),['clip pictures','programme pictures']);
  assert.doesNotMatch(f.elements('clip-storage-status').textContent,/could not read/i);
 });
}

test('a read from a replaced room store cannot report a failure on the new store', async () => {
 const f = await fixture(), read = Promise.withResolvers();
 const old = {savedAudio: () => read.promise, savedStills: async () => [],savedProgrammeStills: async () => []};
 const current = {savedAudio: async () => [], savedStills: async () => [],savedProgrammeStills: async () => []};
 globalThis.__clip.stills.localSnapshot = () => [];
 f.room.viewingStore = () => old;
 f.api.authenticatePlayback();
 f.api.attachStorage();
 await tick();
 f.room.viewingStore = () => current;
 read.reject(Error('Previous store closed'));
 await tick(); await tick();
 assert.doesNotMatch(f.elements('clip-storage-status').textContent, /could not read its saved/i);
});

test('saved audio restores missing owner items in one render and leaves an unchanged refresh idle', async () => {
 const f=await fixture(), key='A'.repeat(43), verified=new Map(), reads=[], restores=[];
 const rows=['first','second','late'].map(clipId=>({
  parent:{clipId,sourceKey:key,signature:clipId},audio:{clipId},bytes:Uint8Array.of(1,2,3)
 }));
 let late=false,entered,release;
 const gate=new Promise(resolve=>{release=resolve});
 const started=new Promise(resolve=>{entered=resolve});
 f.room.card=id=>rows.find(row=>row.parent.clipId===id&&(id!=='late'||late))?.parent;
 const store={savedAudio:async needed=>rows.filter(row=>{
  if(!needed(row.parent.clipId,key))return false;
  reads.push(row.parent.clipId);return true;
 })};
 f.room.viewingStore=()=>store;
 const assets=globalThis.__clip.assets;
 assets.retainedCopy=id=>verified.get(id);
 assets.restoreLocal=async(card,bytes,valid,update)=>{
  assert(valid());restores.push([card.clipId,!!bytes]);
  update(()=>f.api.renderClips());
  if(card.clipId==='first'&&restores.length===1){entered();await gate}
  verified.set(card.clipId,{card,parent:f.room.card(card.clipId),seeded:true});
  update(()=>f.api.renderClips());
 };
 let renders=0;
 const status=f.elements('clip-storage-status');
 Object.defineProperty(status,'textContent',{configurable:true,set(){renders++},get:()=>''});
 f.api.authenticatePlayback();
 const first=f.api.hydrateSavedAudio();await started;
 assert.equal(renders,0);
 f.api.renderClips();assert.equal(renders,1,'input can render while restoration awaits media');
 const overlapping=f.api.hydrateSavedAudio();assert.equal(first,overlapping);
 release();await overlapping;
 assert.equal(renders,2,'two restored items produce one additional render');
 assert.deepEqual(reads,['first','second']);
 await f.api.hydrateSavedAudio();assert.deepEqual(reads,['first','second']);assert.equal(renders,2);
 late=true;verified.delete('second');verified.get('first').seeded=false;
 await f.api.hydrateSavedAudio();
 assert.deepEqual(reads,['first','second','second','late']);
 assert.deepEqual(restores,[['first',true],['second',true],['second',true],['late',true],['first',false]]);
 assert.equal(renders,3);
});

test('a replaced room store can finish warming while the previous store is waiting', async()=>{
 const f=await fixture(),pending=Promise.withResolvers(),entered=Promise.withResolvers();
 f.api.authenticatePlayback();
 f.room.viewingStore=()=>old;
 const old={savedAudio:()=>{entered.resolve();return pending.promise}};
 const previous=f.api.hydrateSavedAudio();await entered.promise;
 let reads=0;
 const current={savedAudio:async()=>{reads++;return []}};
 f.room.viewingStore=()=>current;
 await f.api.hydrateSavedAudio();assert.equal(reads,1);
 pending.reject(Error('closed'));await previous;
 assert.doesNotMatch(f.elements('clip-storage-status').textContent,/could not read its saved/i);
});

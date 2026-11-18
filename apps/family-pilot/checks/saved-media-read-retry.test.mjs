import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture, tick} from './clip-app-fixture.mjs';

for (const family of ['audio', 'pictures']) {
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

test('a read from a replaced room store cannot report a failure on the new store', async () => {
 const f = await fixture(), read = Promise.withResolvers();
 const old = {savedAudio: () => read.promise, savedStills: async () => []};
 const current = {savedAudio: async () => [], savedStills: async () => []};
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

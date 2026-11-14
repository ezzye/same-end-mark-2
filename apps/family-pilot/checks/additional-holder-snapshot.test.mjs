import test from 'node:test';
import assert from 'node:assert/strict';
import {committedDiskSnapshot, waitForCommittedDiskEvidence} from './additional-holder-snapshot.mjs';

const descriptor = kind => ({kind, infoHash:'a'.repeat(40), sha256:'b'.repeat(64)});
const ready = () => ({committed:true, copy:{manifest:descriptor('manifest'), disk:{indexed:true, descriptors:[descriptor('media')]}}});

test('the synchronous predicate waits for a committed complete disk snapshot with media', () => {
 const previous = globalThis.window;
 try {
  globalThis.window = {};
  assert.equal(committedDiskSnapshot('post'), false);
  const complete = ready();
  const disk = complete.copy.disk;
  const incomplete = [
   {committed:false, copy:complete.copy},
   {committed:true, copy:{disk}},
   ...[
    {...disk, descriptors:[]},
    {...disk, indexed:false},
    {...disk, truncated:true},
    {...disk, descriptors:Array(98).fill(descriptor('media'))},
   ].map(partial => ({committed:true, copy:{...complete.copy, disk:partial}})),
  ];
  for (const snapshot of incomplete) {
   window.sameEndPilotTest = {additionalClipStorage:()=>snapshot};
   assert.equal(committedDiskSnapshot('post'), false);
  }
  const snapshot = ready();
  window.sameEndPilotTest = {additionalClipStorage:id => id === 'post' && snapshot};
  assert.equal(committedDiskSnapshot('post'), snapshot);
  assert.equal(committedDiskSnapshot('other'), false);
 } finally { globalThis.window = previous; }
});

test('wait uses the polled snapshot, validates descriptors and always disposes the handle', async () => {
 for (const invalid of [false, true]) {
  const snapshot = ready();
  if (invalid) snapshot.copy.disk.descriptors[0].sha256 = 'invalid';
  let disposed = 0;
  const page = {async waitForFunction(predicate, id, options) {
   assert.equal(predicate, committedDiskSnapshot);
   assert.equal(id, 'post');
   assert.deepEqual(options, {timeout:1234});
   return {jsonValue:async()=>snapshot, dispose:async()=>{disposed++}};
  }};
  if (invalid) await assert.rejects(waitForCommittedDiskEvidence(page, 'post', 1234), /Invalid descriptor/);
  else assert.deepEqual(await waitForCommittedDiskEvidence(page, 'post', 1234), {
   manifest:{infoHash:'a'.repeat(40), sha256:'b'.repeat(64)},
   descriptors:[descriptor('media')], complete:true
  });
  assert.equal(disposed, 1);
 }
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {mobileLeafTransform} from './mobile-leaf-transform.mjs';

test('leaf bridge is private, read-only, and refuses unexpected source shapes', async () => {
  const source=await readFile('src/app.ts','utf8');
  const transformed=mobileLeafTransform(source);
  assert(transformed.startsWith(source));
  assert.match(transformed,/mobileLeafProbe/);
  assert.match(transformed,/\.has\(descriptor\.infoHash/);
  assert.throws(()=>mobileLeafTransform('wrong source'));
  assert.throws(()=>mobileLeafTransform(transformed));
});

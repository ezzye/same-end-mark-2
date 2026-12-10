import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanupLabPrefix } from './web-source-matrix-cleanup.mjs';

const settings = {WEB_SOURCE_BUCKET: 'sameend-test-london', WEB_SOURCE_PREFIX: 'ws-lab-1234567890ab', WEB_SOURCE_STORAGE_PASSWORD: 'fixture'};

test('interrupted lab cleanup rejects unrelated zones and prefixes before opening storage', async () => {
  for (const override of [{WEB_SOURCE_BUCKET: 'other-zone'}, {WEB_SOURCE_PREFIX: 'live'}, {WEB_SOURCE_PREFIX: '../live'}, {WEB_SOURCE_STORAGE_PASSWORD: ''}]) {
    await assert.rejects(cleanupLabPrefix({...settings, ...override}, () => assert.fail('unrelated store opened')), /unique London/);
  }
});

test('interrupted lab cleanup checks the isolated prefix again after removing its test objects', async () => {
  const held = new Set(['a'.repeat(64) + '.m4s', 'b'.repeat(64) + '.m4s']);
  const result = await cleanupLabPrefix(settings, (config) => {
    assert.equal(config.prefix, settings.WEB_SOURCE_PREFIX);
    assert.equal(config.zone, settings.WEB_SOURCE_BUCKET);
    return { list: async () => [...held].map(key => ({key})), remove: async key => held.delete(key) };
  });
  assert.deepEqual(result, {listed: 2, remaining: 0});
});

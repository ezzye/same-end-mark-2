import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
import 'fake-indexeddb/auto';
import {IDBFactory} from 'fake-indexeddb';

const bundle = await build({
  stdin: {
    contents: `export * from './src/clip-storage';
      export {signClipCard, CLIP_MANIFEST_MIME} from './src/clip-contract';
      export {createSourceIdentity, randomKey} from './src/authority';`,
    resolveDir: process.cwd(),
  },
  bundle: true, platform: 'node', format: 'esm', write: false,
});
const {collectExpiredClips, CLIP_DB_NAME, CLIP_MANIFEST_MIME, signClipCard, createSourceIdentity, randomKey} =
  await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

function result(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function committed(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
}

test('cleanup leaves a fresh profile without a clip database', async () => {
  globalThis.indexedDB = new IDBFactory();
  assert.equal(await collectExpiredClips(), 0);
  assert.deepEqual(await indexedDB.databases(), []);
});

for (const suffix of ['', '-v2']) {
  test('cleanup verifies expiry across batches in ' + (suffix ? 'current' : 'legacy') + ' storage', async () => {
    globalThis.indexedDB = new IDBFactory();
    const open = indexedDB.open(CLIP_DB_NAME);
    const clips = 'clips' + suffix, parts = 'parts' + suffix;
    open.onupgradeneeded = () => {
      open.result.createObjectStore('namespaces' + suffix, {keyPath: 'ns'});
      open.result.createObjectStore(clips, {keyPath: ['ns', 'id']});
      open.result.createObjectStore(parts, {keyPath: ['ns', 'id', 'index']});
    };
    const db = await result(open);
    try {
      const identity = await createSourceIdentity(), key = identity.publicKey, room = 'old-room';
      const ns = JSON.stringify([room, 'storage-owner', key]);
      const now = Date.now();
      async function header(expiresAtMs) {
        const card = await signClipCard({
          type: 'clip-card', version: 'semk2-clip/1', roomId: room, sourceKey: key, clipId: randomKey(),
          caption: 'Fixture', issuedAtMs: now - 60_000, expiresAtMs, durationMs: 2000, objectCount: 2, totalBytes: 100,
          manifest: {kind: 'init', track: 'muxed', sequence: 0, mediaStartMs: 0, durationMs: 0,
            mime: CLIP_MANIFEST_MIME, codecConfigId: 'clip-manifest/1', lengthBytes: 120,
            infoHash: 'a'.repeat(40), sha256: 'b'.repeat(64)},
        }, identity.privateKey);
        return {ns, id: card.clipId, card, count: 3, bytes: 220, expiresAtMs, writeId: crypto.randomUUID()};
      }
      const expired = await Promise.all(Array.from({length: 20}, () => header(now - 1)));
      const preserved = [
        await header(now + 60_000),
        {...await header(now + 60_000), expiresAtMs: now - 1}, // unsigned header deadline disagrees
        {...await header(now - 1), format: 'future-format'},
        {...await header(now - 1), family: {kind: 'future-rendition'}},
      ];
      const tx = db.transaction([clips, parts], 'readwrite'), saved = committed(tx);
      for (const h of [...expired, ...preserved]) {
        tx.objectStore(clips).put(h);
        for (let index = 0; index < h.count; index++)
          tx.objectStore(parts).put({ns, id: h.id, index, data: new Blob(['test'])});
      }
      await saved;

      const sweep = collectExpiredClips();
      assert.equal(collectExpiredClips(), sweep);
      assert.equal(await sweep, expired.length);
      assert.equal(await collectExpiredClips(), 0);
      const read = db.transaction([clips, parts]);
      const [headers, keys] = await Promise.all([result(read.objectStore(clips).getAll()), result(read.objectStore(parts).getAllKeys())]);
      const ids = preserved.map(h => h.id).sort();
      assert.deepEqual(headers.map(h => h.id).sort(), ids);
      assert.deepEqual(keys.map(k => k[1]).sort(), ids.flatMap(id => [id, id, id]));
      assert.equal(db.version, 1);
    } finally { db.close(); }
  });
}

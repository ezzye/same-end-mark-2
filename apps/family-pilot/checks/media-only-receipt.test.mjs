import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto, createHash } from 'node:crypto';
import 'fake-indexeddb/auto';
import { build } from 'esbuild';
Object.defineProperty(globalThis, 'crypto', { configurable: true, value: webcrypto });
const bundle = await build({
  stdin: {
    contents:
      "export {createClipRoom} from './src/clip-room';export {openClipStorage,deleteClipStorage} from './src/clip-storage';export {createSourceIdentity} from './src/authority';export {buildObjectInfo} from './src/object-integrity';",
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const { createClipRoom, openClipStorage, deleteClipStorage, createSourceIdentity, buildObjectInfo } =
  await import(
    'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
  );
const hash = (algorithm, bytes) => createHash(algorithm).update(bytes).digest('hex');
function engine() {
  const cache = new Map();
  return {
    has: (id) => cache.has(id),
    drop: (id) => cache.delete(id),
    async put(input) {
      const { bytes, ...base } = input,
        { info } = await buildObjectInfo(bytes),
        descriptor = {
          ...base,
          lengthBytes: bytes.length,
          infoHash: hash('sha1', info),
          sha256: hash('sha256', bytes),
        };
      cache.set(descriptor.infoHash, bytes.slice());
      return descriptor;
    },
  };
}
const input = (kind, sequence, bytes) => ({
  kind,
  track: 'muxed',
  sequence,
  mediaStartMs: 0,
  durationMs: sequence ? 2000 : 0,
  mime: 'video/mp4; codecs="avc1.42E01E"',
  codecConfigId: 'test',
  bytes: Uint8Array.from(bytes),
});
const openDb = () =>
  new Promise((resolve, reject) => {
    const r = indexedDB.open('same-end-temporary-clips-v1');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
const request = (r) =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

test('media-only second publisher keeps the earliest receipt in its header through cold restore, including legacy headers', async () => {
  const owner = await createSourceIdentity(),
    source = await createSourceIdentity(),
    roomId = 'media-only-receipt',
    rooms = [];
  const makeRoom = () => {
    const room = createClipRoom();
    rooms.push(room);
    room.attach({
      roomId,
      sourceKey: source.publicKey,
      storageOwnerKey: owner.publicKey,
      mediaOnlyStorage: true,
      engine: engine(),
      privateKey: source.privateKey,
      current: () => true,
      peers: () => [],
      send: () => true,
      canForward: () => true,
      changed() {},
    });
    return room;
  };
  let a, b, db;
  try {
    const publisher = makeRoom();
    await publisher.enableStorage();
    const card = await publisher.publish(
      'second publisher',
      [input('init', 0, [1, 2]), input('media', 1, [3, 4])],
      2000,
      new AbortController().signal,
    );
    const first = publisher.firstReceivedAt(card.clipId);
    assert.equal(first, card.issuedAtMs);
    publisher.clear();
    a = await openClipStorage(roomId, source.publicKey, undefined, owner.publicKey);
    b = await openClipStorage(roomId, source.publicKey, undefined, owner.publicKey);
    const [header] = await a.headers();
    assert.equal(header.receivedAtMs, first);
    db = await openDb();
    const tx = db.transaction('parts-v2', 'readonly'),
      rows = await request(tx.objectStore('parts-v2').getAll());
    const parts = await Promise.all(
      rows
        .filter((r) => r.id === card.clipId)
        .sort((x, y) => x.index - y.index)
        .map(async (r) => ({ descriptor: r.descriptor, bytes: new Uint8Array(await r.data.arrayBuffer()) })),
    );
    const earlier = first - 1000;
    await Promise.all([
      a.save(card, parts, undefined, [], undefined, earlier),
      b.save(card, parts, undefined, [], undefined, first + 1000),
    ]);
    assert.equal((await a.headers())[0].receivedAtMs, earlier);
    a.close();
    b.close();
    a = b = undefined;
    const restored = makeRoom();
    await restored.enableStorage();
    assert.equal(restored.firstReceivedAt(card.clipId), earlier);
    assert.equal(restored.list()[0].clipId, card.clipId);
    restored.clear();
    await new Promise((resolve, reject) => {
      const write = db.transaction('clips-v2', 'readwrite'),
        store = write.objectStore('clips-v2'),
        get = store.get([header.ns, card.clipId]);
      get.onsuccess = () => {
        const row = get.result;
        delete row.receivedAtMs;
        store.put(row);
      };
      write.oncomplete = resolve;
      write.onerror = () => reject(write.error);
    });
    const legacy = makeRoom();
    await legacy.enableStorage();
    assert.equal(legacy.list()[0].clipId, card.clipId);
    assert.equal(legacy.firstReceivedAt(card.clipId), undefined);
  } finally {
    for (const room of rooms) room.clear();
    a?.close();
    b?.close();
    db?.close();
    await deleteClipStorage(roomId, source.publicKey, owner.publicKey);
  }
});

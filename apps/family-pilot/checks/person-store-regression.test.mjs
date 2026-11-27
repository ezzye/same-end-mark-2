import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {build} from 'esbuild';
import {IDBFactory, IDBObjectStore} from 'fake-indexeddb';

const {outputFiles} = await build({
  entryPoints:[fileURLToPath(new URL('../src/person-store.ts', import.meta.url))],
  bundle:true, format:'esm', write:false,
});
const {cleanNickname, createPersonStore, ownsKey} = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));

test('nicknames fit the existing message limit without splitting an emoji', () => {
  assert.equal(cleanNickname('x'.repeat(39) + '😀'), 'x'.repeat(39));
  assert.equal(cleanNickname('😀'.repeat(30)), '😀'.repeat(20));
  assert.equal(cleanNickname('Ada\uD800Dan'), 'Ada Dan');
});

test('a nickname persists when Ed25519 generation is unavailable', async t => {
  t.mock.method(crypto.subtle, 'generateKey', async () => {
    throw new DOMException('Ed25519 is unavailable', 'NotSupportedError');
  });
  const factory = new IDBFactory();
  const first = await createPersonStore({factory}).rename('Ada');
  assert.equal(first.publicKey, undefined);
  assert.equal((await createPersonStore({factory}).load()).nickname, 'Ada');
});

test('a browser that cannot clone a CryptoKey keeps its nickname and can later add one key', async t => {
  const put = IDBObjectStore.prototype.put;
  const mock = t.mock.method(IDBObjectStore.prototype, 'put', function(value, key) {
    if (key === 'me' && value.privateKey) throw new DOMException('Cannot clone CryptoKey', 'DataCloneError');
    return put.call(this, value, key);
  });
  const factory = new IDBFactory();
  const first = await createPersonStore({factory}).rename('Kit');
  assert.equal(first.publicKey, undefined);
  assert.equal((await createPersonStore({factory}).load()).nickname, 'Kit');
  mock.mock.restore();

  const [left, right] = await Promise.all([
    createPersonStore({factory}).load(),
    createPersonStore({factory}).load(),
  ]);
  assert.equal(left.nickname, 'Kit');
  assert.equal(right.nickname, 'Kit');
  assert.equal(left.publicKey, right.publicKey);
  assert.equal(await ownsKey(left), true);
  assert.equal(left.privateKey.extractable, false);
});

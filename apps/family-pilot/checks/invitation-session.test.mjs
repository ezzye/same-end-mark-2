import assert from 'node:assert/strict';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const {outputFiles} = await build({entryPoints: [fileURLToPath(new URL('../src/invitation-session.ts', import.meta.url))], bundle: true, format: 'esm', write: false});
const {invitationSessionKey, invitationWithToken} = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));
const PREFIX = 'same-end-invitation-session-v1:';
function storage() {
  const rows = new Map();
  return {rows, get length() { return rows.size; }, key: index => [...rows.keys()][index] ?? null,
    getItem: name => rows.get(name) ?? null, setItem: (name, value) => { rows.set(name, String(value)); }, removeItem: name => { rows.delete(name); }};
}
let made = 0;
const random = () => String.fromCharCode(65 + made++ % 26).repeat(43);
const day = 86_400_000;

test('a browser keeps one key per room, so the invitation it used lets it back in', () => {
  const store = storage(), now = 1_000_000;
  const first = invitationSessionKey(store, 'room-a', random, now);
  assert.match(first, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(invitationSessionKey(store, 'room-a', random, now + day), first, 'the same room on a later day');
  const other = invitationSessionKey(store, 'room-b', random, now);
  assert.notEqual(other, first, 'rooms cannot be linked by the key');
  assert.equal(invitationSessionKey(store, 'room-a', random, now + 2 * day), first);
  // After thirty days the room has long ended and the key is replaced.
  assert.notEqual(invitationSessionKey(store, 'room-a', random, now + 31 * day), first);
});

test('damaged, foreign and surplus entries never break joining', () => {
  const store = storage(), now = 5_000_000;
  store.setItem(PREFIX + 'room-a', '{not json');
  store.setItem(PREFIX + 'room-old', JSON.stringify({key: 'B'.repeat(43), until: now - 1}));
  store.setItem(PREFIX + 'room-far', JSON.stringify({key: 'C'.repeat(43), until: now + 400 * day}));
  store.setItem('someone-elses-setting', 'kept');
  const key = invitationSessionKey(store, 'room-a', random, now);
  assert.match(key, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(store.getItem(PREFIX + 'room-old'), null);
  assert.equal(store.getItem(PREFIX + 'room-far'), null, 'an entry claiming a longer life than is ever written is not trusted');
  assert.equal(store.getItem('someone-elses-setting'), 'kept');
  for (let n = 0; n < 60; n++) invitationSessionKey(store, 'busy-' + n, random, now + n);
  assert.ok([...store.rows.keys()].filter(name => name.startsWith(PREFIX)).length <= 32);
  assert.equal(invitationSessionKey(store, 'busy-59', random, now + 100), invitationSessionKey(store, 'busy-59', random, now + 101));
  // No storage, or storage that throws, gives a key for this page only.
  assert.match(invitationSessionKey(undefined, 'room-a', random, now), /^[A-Za-z0-9_-]{43}$/);
  const broken = {get length() { throw Error('denied'); }, key() { throw Error('denied'); }, getItem() { throw Error('denied'); }, setItem() { throw Error('denied'); }, removeItem() {}};
  assert.match(invitationSessionKey(broken, 'room-a', random, now), /^[A-Za-z0-9_-]{43}$/);
});

test('a lasting page keeps its browser key beyond thirty days and after many other rooms', () => {
  const store=storage(), now=5_000_000;
  const previous=invitationSessionKey(store,'lasting-room',random,now);
  assert.equal(invitationSessionKey(store,'lasting-room',random,now+day,true),previous,'upgrades the existing key');
  for(let n=0;n<60;n++)invitationSessionKey(store,'day-'+n,random,now+31*day+n);
  assert.equal(invitationSessionKey(store,'lasting-room',random,now+100*day,true),previous);
});

test('the next invitation is the same link with only its token changed', () => {
  const next = 'N'.repeat(43), room = 'https://www.sameend.com/#room=R1&join=' + 'O'.repeat(43) + '&source=' + 'S'.repeat(43) + '&mode=semk2-room%2F1';
  const changed = new URL(invitationWithToken(room, next)), before = new URLSearchParams(new URL(room).hash.slice(1)), after = new URLSearchParams(changed.hash.slice(1));
  assert.equal(after.get('join'), next);
  for (const name of ['room', 'source', 'mode']) assert.equal(after.get(name), before.get(name));
  assert.deepEqual([...after.keys()], [...before.keys()]);
  const page = 'https://www.sameend.com/#page=1&room=R1&source=' + 'S'.repeat(43) + '&join=' + 'O'.repeat(43) + '&mode=semk2-room%2F1';
  assert.equal(new URLSearchParams(new URL(invitationWithToken(page, next)).hash.slice(1)).get('page'), '1');
  assert.equal(invitationWithToken('https://www.sameend.com/#room=R1&share=' + 'O'.repeat(43), next), '', 'a member link is not an invitation');
  assert.equal(invitationWithToken(room, 'short'), '');
  assert.equal(invitationWithToken('not a link', next), '');
});

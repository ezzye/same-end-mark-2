import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {build} from 'esbuild';
import {IDBFactory, IDBObjectStore} from 'fake-indexeddb';

async function load(file) {
  const {outputFiles} = await build({entryPoints:[fileURLToPath(new URL('../src/' + file, import.meta.url))], bundle:true, format:'esm', write:false});
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
}
const {createPersonStore, isPersonKey, isSealKey, ownsKey} = await load('person-store.ts');
const {createFollowStore} = await load('follow-store.ts');
const {cleanNickname, NICKNAME_LIMIT} = await load('nickname.ts');
const {createPersonView, personCopy} = await load('person-view.ts');
const {whoIsHere, hereCopy} = await load('room-presence.ts');

test('a nickname is one ordinary line of at most forty characters', () => {
  assert.equal(cleanNickname('  Kit9  '), 'Kit9');
  assert.equal(cleanNickname('Kit\n\t 9​'), 'Kit 9');
  assert.equal(cleanNickname(42), '');
  assert.equal([...cleanNickname('é'.repeat(60))].length, NICKNAME_LIMIT);
  assert.equal(cleanNickname('x'.repeat(39) + ' y'), 'x'.repeat(39));
});

test('nicknames fit the existing message limit without splitting an emoji', () => {
  assert.equal(cleanNickname('x'.repeat(39) + '😀'), 'x'.repeat(39));
  assert.equal(cleanNickname('😀'.repeat(30)), '😀'.repeat(20));
  assert.equal(cleanNickname('Ada\uD800Dan'), 'Ada Dan');
});

test('the browser keeps one person: the same key and nickname on the next visit', async () => {
  const factory = new IDBFactory();
  const first = await createPersonStore({factory}).load();
  assert.match(first.publicKey, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(first.nickname, '');
  assert.equal(first.privateKey.extractable, false);
  assert.equal(await ownsKey(first), true);
  assert.match(first.sealPublic, /^[A-Za-z0-9_-]{87}$/);
  assert.deepEqual([first.sealPrivate.type, first.sealPrivate.extractable], ['private', false]);
  await createPersonStore({factory}).rename('  Kit9 ');
  const again = await createPersonStore({factory}).load();
  assert.equal(again.nickname, 'Kit9');
  assert.equal(again.publicKey, first.publicKey);
  assert.equal(again.sealPublic, first.sealPublic);
  assert.equal(await ownsKey(again), true);
});

test('two tabs opened together agree on one key', async () => {
  const factory = new IDBFactory();
  const [a, b] = await Promise.all([createPersonStore({factory}).load(), createPersonStore({factory}).load()]);
  assert.equal(a.publicKey, b.publicKey);
});

test('a nickname can be cleared, and a damaged record starts a new person', async () => {
  const factory = new IDBFactory();
  const store = createPersonStore({factory});
  const first = await store.rename('Ada');
  assert.equal((await store.rename('   ')).nickname, '');
  assert.equal((await createPersonStore({factory}).load()).publicKey, first.publicKey);
  await new Promise((resolve, reject) => {
    const open = factory.open('same-end-person', 1);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('person', 'readwrite');
      tx.objectStore('person').put({nickname:'Mallory', publicKey:'short'}, 'me');
      tx.oncomplete = () => { open.result.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  });
  const replaced = await createPersonStore({factory}).load();
  assert.equal(replaced.nickname, '');
  assert.notEqual(replaced.publicKey, first.publicKey);
});

test('without storage a person lasts for the visit', async () => {
  const store = createPersonStore({factory:null});
  const person = await store.rename('Ben');
  assert.equal(person.nickname, 'Ben');
  assert.equal((await store.load()).nickname, 'Ben');
  assert.equal((await createPersonStore({factory:null}).load()).nickname, '');
});

function view(saved = '', initialLookup = null) {
  const element = () => {
    const attributes = new Map();
    return {value:'', hidden:false, textContent:'', focused:0, focus() { this.focused++; },
      setAttribute:(key, value) => attributes.set(key, value), removeAttribute:key => attributes.delete(key), getAttribute:key => attributes.get(key) ?? null};
  };
  const parts = {composerInput:element(), composerField:element(), line:element(), renameButton:element(), form:element(), input:element()};
  let nickname = saved;
  const renames = [];
  const store = {
    load:initialLookup ?? (async () => ({nickname})),
    rename:async value => { nickname = cleanNickname(value); renames.push(nickname); return {nickname}; },
  };
  return {...parts, renames, person:createPersonView({store, ...parts}), settle:() => new Promise(resolve => setTimeout(resolve))};
}

test('the composer asks for a nickname until one goes out with a post, then never again', async () => {
  const page = view();
  await page.settle();
  assert.equal(page.composerField.hidden, false);
  assert.equal(page.line.textContent, personCopy.unnamed);
  assert.equal(page.renameButton.textContent, personCopy.pick);
  assert.equal(page.person.postingAs(), '', 'there is no name to post under until one is typed');
  page.composerField.hidden = true;
  page.person.ask();
  assert.equal(page.composerField.hidden, false);
  assert.equal(page.composerInput.getAttribute('aria-invalid'), 'true');
  assert.equal(page.composerInput.focused, 1);
  page.composerInput.value = 'Typed, never posted';
  page.person.used('Someone else');
  await page.settle();
  assert.deepEqual(page.renames, [], 'only a name that went out with a post is saved');
  page.composerInput.value = ' Kit9 ';
  assert.equal(page.person.postingAs(), 'Kit9');
  page.person.used(page.person.postingAs());
  await page.settle();
  assert.deepEqual(page.renames, ['Kit9']);
  assert.equal(page.composerField.hidden, true);
  assert.equal(page.composerInput.value, 'Kit9', 'later posts still go out under the nickname');
  assert.equal(page.line.textContent, personCopy.named('Kit9'));
  assert.equal(page.composerInput.getAttribute('aria-invalid'), null);
  page.person.chose('Someone else');
  await page.settle();
  assert.deepEqual(page.renames, ['Kit9'], 'a saved nickname is not replaced by a name given in a form');
});

test('a returning person is not asked, and changes the nickname under People', async () => {
  const page = view('Ada');
  await page.settle();
  assert.equal(page.composerField.hidden, true);
  assert.equal(page.person.nickname(), 'Ada');
  page.renameButton.onclick();
  assert.equal(page.form.hidden, false);
  assert.equal(page.input.value, 'Ada');
  assert.equal(page.input.focused, 1);
  page.input.value = 'Ada L';
  page.form.onsubmit({preventDefault() {}});
  await page.settle();
  assert.equal(page.form.hidden, true);
  assert.equal(page.person.nickname(), 'Ada L');
  page.composerInput.value = 'typed and abandoned';
  page.person.reset();
  assert.equal(page.composerInput.value, 'Ada L');
  page.renameButton.onclick();
  page.input.value = '';
  page.form.onsubmit({preventDefault() {}});
  await page.settle();
  assert.equal(page.composerField.hidden, false, 'clearing the nickname brings the question back');
});

test('who is here: named by their latest post, the owner marked, the silent counted', () => {
  const people = [{id:'a', owner:true}, {id:'b', owner:false}, {id:'c', owner:false}, {id:'d', owner:false}];
  const posts = [
    {author:'a', name:'Kit9', own:false}, {author:'b', name:'Ada', own:false}, {author:'b', name:'Ada L', own:false},
    {author:'c', name:'  ', own:false}, {author:'me', name:'Me', own:true}, {author:'gone', name:'Left', own:false},
  ];
  assert.deepEqual(whoIsHere(people, posts), {named:[hereCopy.owner('Kit9'), 'Ada L'], quiet:2});
  assert.equal(hereCopy.quiet(1), '1 person has not said anything yet.');
});

test('a name given when asking to join becomes the nickname', async () => {
  const page = view();
  await page.settle();
  page.person.chose('  Dee ');
  await page.settle();
  assert.deepEqual(page.renames, ['Dee']);
  assert.equal(page.composerField.hidden, true);
});

test('a slow lookup does not erase an unsaved nickname already typed', async () => {
  let finish;
  const page = view('', () => new Promise(resolve => { finish = resolve; }));
  page.composerInput.value = 'Kit9';
  finish({nickname:''});
  await page.settle();
  assert.equal(page.person.postingAs(), 'Kit9');
  assert.equal(page.composerField.hidden, false);
});

test('a replayed older post or a room question does not rename the owner in People', () => {
  const people = [{id:'host', owner:true}];
  const posts = [
    {author:'host', name:'Ada', issuedAtMs:30, own:false},
    {author:'host', name:'Old name', issuedAtMs:10, arrivedAtMs:35, own:false},
    {author:'host', name:'Room', issuedAtMs:40, editor:'question', own:false},
  ];
  assert.deepEqual(whoIsHere(people, posts), {named:[hereCopy.owner('Ada')], quiet:0});
});

const {createRoomFeed} = await load('room-feed.ts');
test('once a name is required, this page sends nothing without one', () => {
  const sent = [];
  const feed = createRoomFeed((peer, raw) => { sent.push(raw); return true; }, () => {});
  assert.equal(feed.send('', 'No name yet', ['peer-a'], 'viewer'), true, 'unchanged until required');
  feed.requireName();
  const before = sent.length;
  assert.equal(feed.send('  ', 'Still no name', ['peer-a'], 'viewer'), false);
  assert.equal(sent.length, before);
  assert.equal(feed.send('Kit9', 'Named now', ['peer-a'], 'viewer'), true);
  feed.receive('peer-a', 'viewer', JSON.stringify({type:'text', id:crypto.randomUUID(), name:'', text:'From an older page'}));
  assert.equal(feed.entries.at(-1).text, 'From an older page', 'what others send without a name is still shown');
});

test('a person made on the earlier release gains a sealing key and keeps everything else', async () => {
  const factory = new IDBFactory();
  const first = await createPersonStore({factory}).rename('Kit9');
  await new Promise((resolve, reject) => {
    const open = factory.open('same-end-person', 1);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('person', 'readwrite');
      const {sealPublic, sealPrivate, ...earlier} = first;
      tx.objectStore('person').put(earlier, 'me');
      tx.oncomplete = () => { open.result.close(); resolve(); };
    };
  });
  const [a, b] = await Promise.all([createPersonStore({factory}).load(), createPersonStore({factory}).load()]);
  assert.equal(a.publicKey, first.publicKey);
  assert.equal(a.nickname, 'Kit9');
  assert.match(a.sealPublic, /^[A-Za-z0-9_-]{87}$/);
  assert.notEqual(a.sealPublic, first.sealPublic);
  assert.equal(b.sealPublic, a.sealPublic, 'two tabs agree on the new key');
});

test('an unsupported seal is never published, while the existing signed nickname still works', async t => {
  const factory = new IDBFactory();
  const put = IDBObjectStore.prototype.put;
  const rejectSeals = t.mock.method(IDBObjectStore.prototype, 'put', function (value, key) {
    if (key === 'me' && value.sealPrivate) throw new DOMException('Unsupported ECDH key', 'DataCloneError');
    return put.call(this,value,key);
  });
  const person = await createPersonStore({factory}).rename('Kit9');
  assert.equal(person.nickname, 'Kit9');
  assert.equal(await ownsKey(person), true);
  assert.equal(person.sealPublic, undefined);
  const oldBrowser = await createPersonStore({factory}).load();
  assert.equal(oldBrowser.publicKey, person.publicKey);
  assert.equal(oldBrowser.sealPublic, undefined);
  rejectSeals.mock.restore();
  const upgrade = await createPersonStore({factory}).load();
  assert.equal(upgrade.publicKey, person.publicKey);
  assert.equal(isSealKey(upgrade.sealPublic), true);
});

test('nickname persists when this browser cannot clone either private key', async t => {
  const factory = new IDBFactory();
  const put = IDBObjectStore.prototype.put;
  t.mock.method(IDBObjectStore.prototype, 'put', function (value,key) {
    if (key === 'me' && value.privateKey) throw new DOMException('Unsupported CryptoKey','DataCloneError');
    return put.call(this,value,key);
  });
  for (const person of [await createPersonStore({factory}).rename('Kit9'), await createPersonStore({factory}).load()]) {
    assert.equal(person.nickname, 'Kit9');
    assert.equal(person.publicKey, undefined);
    assert.equal(person.sealPublic, undefined);
  }
});

test('encoded keys must have the exact length, raw EC prefix and canonical base64url ending', () => {
  assert.equal(isPersonKey('A'.repeat(43)), true);
  assert.equal(isPersonKey('A'.repeat(42) + 'B'), false);
  assert.equal(isPersonKey('A'.repeat(43) + '='), false);
  assert.equal(isSealKey('B' + 'A'.repeat(86)), true);
  assert.equal(isSealKey('C' + 'A'.repeat(86)), false);
  assert.equal(isSealKey('BQ' + 'A'.repeat(85)), false);
  assert.equal(isSealKey('B' + 'A'.repeat(85) + 'B'), false);
});

test('follow writes use a fresh durable snapshot and blocking wins over stale follower actions', async () => {
  const factory = new IDBFactory();
  const first = createFollowStore({factory}), second = createFollowStore({factory});
  const key = 'A'.repeat(43);
  assert.equal(await first.add('followers',key,'Ada'), true);
  assert.equal(await second.load(), true);
  assert.equal(second.has('followers',key), true);
  assert.equal(await first.remove('followers',key), true);
  assert.equal(await second.load(), true);
  assert.equal(second.has('followers',key), false);
  assert.equal(await first.add('blocked',key,'Ada'), true);
  assert.equal(await second.add('followers',key,'Ada'), false);
  assert.equal(second.has('blocked',key), true);
  assert.equal(second.has('followers',key), false);
  const unblocked = second.remove('blocked',key);
  const followed = second.add('followers',key,'Ada');
  assert.deepEqual(await Promise.all([unblocked,followed]), [true,true]);
  assert.equal(await first.load(), true);
  assert.equal(first.has('followers',key), true);
  assert.equal(first.has('blocked',key), false);
});

test('rechecking an approved receipt cannot reverse an Unfollow after reload', async () => {
  const factory = new IDBFactory();
  let time = 100;
  const open = () => createFollowStore({factory,now:()=>time});
  const key = 'A'.repeat(43), id = 'a'.repeat(16);
  const first = open();
  assert.equal(await first.rememberFollowing(key,'Ada',id,200), true);
  assert.equal(first.has('following',key), true);
  const reloaded = open();
  assert.equal(await reloaded.rememberFollowing(key,'Ada',id,200), true);
  assert.equal(await first.remove('following',key), true);
  assert.equal(await reloaded.rememberFollowing(key,'Ada',id,200), false);
  assert.equal(reloaded.has('following',key), false);
  time = 200;
  assert.equal(await open().rememberFollowing(key,'Ada',id,200), false);
  assert.equal(await open().rememberFollowing(key,'Ada','b'.repeat(16),300), true);
});

test('memory-only follow state cannot be mistaken for durable approval', async () => {
  const store = createFollowStore({factory:null, now:()=>100});
  const key = 'A'.repeat(43);
  assert.equal(await store.load(), false);
  assert.equal(await store.add('followers',key,'Ada'), false);
  assert.equal(store.has('followers',key), true);
  assert.equal(await store.rememberFollowing(key,'Ada','a'.repeat(16),200), false);
  assert.equal(store.has('following',key), false);
});

test('a failed follow removal leaves the last durable row available for retry', async t => {
  const store = createFollowStore({factory:new IDBFactory()});
  const key = 'A'.repeat(43);
  assert.equal(await store.add('following',key,'Ada'), true);
  const fail = t.mock.method(IDBObjectStore.prototype, 'delete', () => { throw Error('Storage temporarily unavailable'); });
  assert.equal(await store.remove('following',key), false);
  assert.equal(store.has('following',key), true);
  fail.mock.restore();
  assert.equal(await store.remove('following',key), true);
  assert.equal(store.has('following',key), false);
});

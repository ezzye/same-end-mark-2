// Keeping for longer (ADR-125): a reader's own Keep and Remove, the limit on a reader's device, the Android app's
// two messages, the screen kept on, and how the apps are offered.
import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
import {IDBFactory} from 'fake-indexeddb';
import {pageContentHash,pageRoomId,signPageManifest} from '../page-manifest.mjs';

async function load(file) {
  const {outputFiles} = await build({entryPoints:['src/' + file], bundle:true, platform:'node', format:'esm', write:false});
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));
}
const {createLocalKeep} = await load('local-keep.ts');
const {androidShell, androidShellVersion, olderVersion, createShellKeeping} = await load('keeper-shell.ts');
const {createScreenAwake} = await load('screen-awake.ts');
const {openKeptPageStore, readerVictims} = await load('kept-page-replica-store.ts');
const {validKeeperRelease, showKeeperRelease, sourceUrl} = await load('keeper-release.ts');

const memory = () => {
  const map=new Map();
  return {getItem:key=>map.get(key)??null,setItem:(key,value)=>{map.set(key,String(value));},
    removeItem:key=>map.delete(key),key:i=>[...map.keys()][i]??null,get length(){return map.size;},map};
};
const roomA = 'A'.repeat(22), roomB = 'B'.repeat(22);

test('a reader keeps and removes posts on their own device, and the choice outlasts the page', () => {
  const store = memory(), keep = createLocalKeep(() => store);
  keep.keep(roomA,'text:1',true); keep.keep(roomA,'clip:2',true); keep.hide(roomA,'clip:2'); keep.keep(roomB,'text:1',true);
  assert.equal(keep.kept(roomA,'text:1'),true);
  assert.equal(keep.kept(roomA,'clip:2'),false,'a post taken off this device is no longer kept here');
  assert.equal(keep.hidden(roomA,'clip:2'),true);
  assert.equal(keep.hidden(roomB,'clip:2'),false,'one room\'s choices say nothing about another');
  const again = createLocalKeep(() => store);
  assert.deepEqual([...again.keptIds(roomA)],['text:1']);
  assert.equal(again.hiddenCount(roomA),1);
  again.restore(roomA);
  assert.equal(again.hiddenCount(roomA),0);
  again.keep(roomA,'text:1',false);
  assert.equal(createLocalKeep(() => store).kept(roomA,'text:1'),false);
});

test('a post the owner removed needs no note on a reader\'s device', () => {
  const store = memory(), keep = createLocalKeep(() => store);
  let changes = 0; keep.onChange(() => changes++);
  keep.keep(roomA,'a',true); keep.keep(roomA,'b',true); keep.hide(roomA,'c');
  changes = 0;
  keep.prune(roomA,new Set(['a','c']));
  assert.deepEqual([...keep.keptIds(roomA)],['a']);
  assert.equal(keep.hiddenCount(roomA),1);
  assert.equal(changes,1);
  keep.prune(roomA,new Set(['a','c']));
  assert.equal(changes,1,'nothing is written when nothing changed');
  keep.prune(roomA,new Set());
  assert.equal(store.map.size,0,'a room with no choices left is not named');
});

test('new choices retain earlier pins and removals and report a real storage failure', () => {
  const damaged=memory();
  damaged.setItem('same-end.local-keep.v1','{"rooms":{"x":{"k":"no","h":[1,"ok"]}}}');
  const read=createLocalKeep(()=>damaged);
  assert.deepEqual([...read.keptIds('x')],[]);
  assert.equal(read.hidden('x','ok'),true);
  const none=createLocalKeep(()=>undefined);
  assert.throws(()=>none.keep(roomA,'a',true),/could not save/);
  assert.equal(none.kept(roomA,'a'),false);
  const full=memory(),many=createLocalKeep(()=>full);
  for(let i=0;i<450;i++)many.keep(roomA,'p'+i,true);
  for(let i=0;i<450;i++)many.hide(roomA,'h'+i);
  for(let i=0;i<45;i++)many.keep('room-'+i,'other',true);
  assert.equal(many.keptIds(roomA).length,450);
  assert.equal(many.hiddenCount(roomA),450);
  assert.equal(many.kept(roomA,'p0'),true);
  assert.equal(many.hidden(roomA,'h0'),true);
  assert.equal(many.kept('room-0','other'),true);
  full.setItem=()=>{throw Error('QuotaExceededError');};
  assert.throws(()=>many.hide(roomA,'new'),/could not save/);
  assert.equal(many.hidden(roomA,'new'),false);
  assert.equal(many.kept(roomA,'p0'),true);
});

test('same-origin tabs keep independent writes and update choices from the latest storage event', t => {
  const events=new EventTarget(),store=memory(),legacy='same-end.local-keep.v1';
  store.setItem(legacy,JSON.stringify({rooms:{[roomA]:{k:['older-pin'],h:['older-remove']}}}));
  const originalAdd=globalThis.addEventListener,originalRemove=globalThis.removeEventListener;
  globalThis.addEventListener=events.addEventListener.bind(events);globalThis.removeEventListener=events.removeEventListener.bind(events);
  t.after(()=>{
    if(originalAdd)globalThis.addEventListener=originalAdd;else delete globalThis.addEventListener;
    if(originalRemove)globalThis.removeEventListener=originalRemove;else delete globalThis.removeEventListener;
  });
  const first=createLocalKeep(()=>store),second=createLocalKeep(()=>store);
  assert.equal(first.kept(roomA,'older-pin'),true);
  assert.equal(first.hidden(roomA,'older-remove'),true);
  const changed=[],stop=first.onChange((external,room)=>{if(external)changed.push(room);});
  t.after(stop);
  first.keep(roomA,'first',true);
  second.hide(roomA,'second');
  const key='same-end.local-keep.v2:'+JSON.stringify([roomA,'second']);
  events.dispatchEvent(Object.assign(new Event('storage'),{key,storageArea:store,newValue:'k'}));
  assert.equal(first.hidden(roomA,'second'),true,'the event payload can be stale');
  assert.equal(first.kept(roomA,'first'),true);
  assert.deepEqual(changed,[roomA]);
  second.keep(roomA,'older-pin',false);
  second.restore(roomA);
  const third=createLocalKeep(()=>store);
  assert.equal(third.kept(roomA,'first'),true,'the stale first tab write survives other tab changes');
  assert.equal(third.kept(roomA,'older-pin'),false,'an old-format pin can be cleared');
  assert.equal(third.hidden(roomA,'older-remove'),false,'an old-format remove can be restored');
  assert.equal(third.hidden(roomA,'second'),false);
});

async function readerPage(entriesFor) {
  const keys = await crypto.subtle.generateKey('Ed25519',false,['sign','verify']);
  const sourceKey = Buffer.from(await crypto.subtle.exportKey('raw',keys.publicKey)).toString('base64url');
  const roomId = await pageRoomId(sourceKey);
  const bytes = {}; const hash = {};
  for (const [name,size] of Object.entries({w1:1,w2:1,w3:1,f1:10,f2:10,f3:10})) {
    bytes[name] = new Uint8Array(size).fill(name.charCodeAt(1) + (name[0] === 'f' ? 100 : 0));
    hash[name] = await pageContentHash(bytes[name]);
  }
  const page = await signPageManifest({roomId,revision:1,previousHash:null,entries:entriesFor(hash)},keys.privateKey);
  return {sourceKey,roomId,page,bytes,hash};
}
const three = hash => [
  {id:'photo:1',kind:'photo',hash:hash.w1,assets:[hash.f1],kept:false,sessionId:null},
  {id:'photo:2',kind:'photo',hash:hash.w2,assets:[hash.f2],kept:true,sessionId:null},
  {id:'photo:3',kind:'photo',hash:hash.w3,assets:[hash.f3],kept:false,sessionId:null},
];

test('a reader\'s device gives up the oldest files nobody kept: owner-kept after the rest, words last, never one kept here', async () => {
  const {page,hash} = await readerPage(three);
  const sizes = Object.fromEntries(Object.values(hash).map(h => [h,1]));
  assert.deepEqual(readerVictims(page,sizes,new Set()),[hash.f1,hash.f3,hash.f2,hash.w1,hash.w2,hash.w3]);
  assert.deepEqual(readerVictims(page,sizes,new Set([hash.f1,hash.w1])),[hash.f3,hash.f2,hash.w2,hash.w3]);
  assert.deepEqual(readerVictims(page,{[hash.f3]:1},new Set()),[hash.f3],'only what this device holds can be given up');
  const shared={...page,entries:page.entries.map((entry,i)=>i===0?{...entry,assets:[hash.f2,hash.w3,hash.f1]}:entry)};
  assert.deepEqual(readerVictims(shared,sizes,new Set()),[hash.f1,hash.f3,hash.f2,hash.w1,hash.w2,hash.w3],
    'a shared asset keeps the strongest signed retention priority');
});

test('something a reader asks for makes room for itself; a background copy never does; a kept file is never taken', async t => {
  globalThis.indexedDB = new IDBFactory(); t.after(() => { delete globalThis.indexedDB; });
  const {sourceKey,roomId,page,bytes,hash} = await readerPage(three);
  const store = await openKeptPageStore();
  await store.setBudget(23);
  await store.prepareReplica(sourceKey,page,page);
  for (const name of ['w1','w2','w3','f1','f2']) await store.putReplicaContent(roomId,page.hash,hash[name],bytes[name],true);
  await assert.rejects(store.putReplicaContent(roomId,page.hash,hash.f3,bytes.f3),/budget is full/,'an owner\'s or keeper\'s copy is never thinned this way');
  store.protect(roomId,[hash.w1,hash.f1]);
  await assert.rejects(store.putReplicaContent(roomId,page.hash,hash.f3,bytes.f3,true),/budget is full/);
  await store.putReplicaContent(roomId,page.hash,hash.f3,bytes.f3);
  assert.deepEqual(await store.heldContent(roomId),new Set([hash.w1,hash.w2,hash.w3,hash.f1,hash.f3]),'the owner-kept file went, because the other was kept here');
  assert.equal((await store.status()).usedBytes,23);
  store.protect(roomId,[hash.w1,hash.f1,hash.w3,hash.f3]);
  await assert.rejects(store.putReplicaContent(roomId,page.hash,hash.f2,bytes.f2),/budget is full/,'when everything held was kept here, nothing is taken');
  assert.equal((await store.heldContent(roomId)).has(hash.f3),true);
});

test('Remove takes a post\'s files off this device, and a lowered limit is met by the oldest unkept files', async t => {
  globalThis.indexedDB = new IDBFactory(); t.after(() => { delete globalThis.indexedDB; });
  const {sourceKey,roomId,page,bytes,hash} = await readerPage(three);
  const store = await openKeptPageStore();
  // The device's limit and its count of bytes cover every room, so this room is measured from where it starts.
  await store.setBudget(1e9);
  const base = (await store.status()).usedBytes, used = async () => (await store.status()).usedBytes - base;
  await store.prepareReplica(sourceKey,page,page);
  for (const name of Object.keys(hash)) await store.putReplicaContent(roomId,page.hash,hash[name],bytes[name],true);
  assert.equal(await used(),33);
  await store.dropContent(roomId,[hash.w3,hash.f3]);
  assert.equal(await used(),33,'an owner or keeper cannot remove local content through the reader path');
  await store.setBudget(base + 15);
  await store.fit(roomId);
  assert.equal(await used(),33,'a device that never set its own choices is left alone');
  store.protect(roomId,[hash.f1],[hash.w3,hash.f3]);
  await store.dropContent(roomId,[hash.w3,hash.f3,'f'.repeat(64)]);
  assert.equal(await used(),22);
  assert.equal(await store.readAsset(roomId,hash.f3),null);
  assert.deepEqual(await store.readPage(roomId),page,'the page itself is untouched');
  await assert.rejects(store.putReplicaContent(roomId,page.hash,hash.f3,bytes.f3,true),/reader no longer wants/);
  await assert.rejects(store.putReplicaContent(roomId,page.hash,hash.f3,bytes.f3),/reader no longer wants/);
  await assert.rejects(store.putReplicaContent(roomId,page.hash,hash.f2,bytes.f2,false,true),/reader no longer wants/,
    'an unpinned request cannot reclaim storage after the choice changed');
  await store.fit(roomId);
  assert.deepEqual(await store.heldContent(roomId),new Set([hash.w1,hash.w2,hash.f1]));
  await assert.rejects(store.dropContent('not a room',[hash.f1]),/Invalid room/);
  store.protect(roomId,[hash.f1],[],()=>false);
  await assert.rejects(store.putReplicaContent(roomId,page.hash,hash.f3,bytes.f3),/reader no longer wants/,
    'a superseded browser reader cannot reclaim storage');
});

test('the Android app is recognised only by its own port, and its version by the name it adds', () => {
  const port = {postMessage() {}};
  assert.equal(androidShell({}),undefined);
  assert.equal(androidShell({sameEndAndroid:{}}),undefined);
  assert.equal(androidShell({sameEndAndroid:port}),port);
  const agent = 'Mozilla/5.0 (Linux; Android 15) Chrome/140 Mobile Safari/537.36 SameEndAndroid/0.1.0';
  assert.equal(androidShellVersion({sameEndAndroid:port,navigator:{userAgent:agent}}),'0.1.0');
  assert.equal(androidShellVersion({navigator:{userAgent:agent}}),undefined,'a browser that only claims the name is not the app');
  assert.equal(androidShellVersion({sameEndAndroid:port,navigator:{userAgent:'Chrome SameEndAndroid/latest'}}),undefined);
  assert.equal(olderVersion('0.1.0','0.1.1'),true);
  assert.equal(olderVersion('0.9.0','0.10.0'),true);
  assert.equal(olderVersion('1.0.0','0.9.9'),false);
  assert.equal(olderVersion('0.1.0','0.1.0'),false);
  assert.equal(olderVersion(undefined,'0.1.0'),false);
  assert.equal(olderVersion('0.1','0.1.0'),false);
});

test('the page tells the Android app two things only: keep, with a one-line name, and stop', () => {
  const said = [], keeping = createShellKeeping(() => ({postMessage:message => said.push(message)}));
  keeping.tell(true,'  Friday\nfilm   night ');
  keeping.tell(true,'Friday film night');
  keeping.tell(true,'x'.repeat(200));
  keeping.tell(false,'ignored');
  keeping.tell(false);
  assert.deepEqual(said,['keep:Friday film night','keep:' + 'x'.repeat(80),'stop']);
  createShellKeeping(() => undefined).tell(true,'no app here');
  let attempts = 0; const failing = createShellKeeping(() => ({postMessage() { attempts++; throw Error('closed'); }}));
  failing.tell(true,'a'); failing.tell(true,'a');
  assert.equal(attempts,2,'a message that did not go is tried again');
});

function awakeParts({locks,inRoom = true,stored} = {}) {
  const box = {checked:false}, row = {hidden:false}, status = {textContent:''}, store = memory();
  if (stored) store.setItem('same-end.stay-awake.v1',stored);
  const state = {inRoom,visible:true,requests:0,released:0};
  const made = locks === null ? undefined : locks ?? {async request() {
    state.requests++;
    const listeners = [];
    return {async release() { state.released++; for (const listener of listeners) listener(); }, addEventListener:(_type,listener) => listeners.push(listener)};
  }};
  const awake = createScreenAwake({box,row,status,inRoom:() => state.inRoom,locks:made,visible:() => state.visible,store:() => store});
  return {box,row,status,store,state,awake};
}

test('the screen is kept on only when asked, in a room, with Same End showing', async () => {
  const {box,row,status,store,state,awake} = awakeParts();
  assert.equal(row.hidden,false); assert.equal(box.checked,false);
  await awake.sync();
  assert.equal(state.requests,0,'nothing is asked of the phone until the person chooses it');
  box.checked = true; box.onchange(); await new Promise(setImmediate);
  assert.equal(store.map.get('same-end.stay-awake.v1'),'on');
  assert.equal(awake.holding(),true);assert.equal(awake.failed(),false);
  assert.match(status.textContent,/screen is staying on/);
  await awake.sync();
  assert.equal(state.requests,1,'one hold, however often it is checked');
  state.visible = false; await awake.sync();
  assert.equal(awake.holding(),false); assert.equal(awake.failed(),false); assert.equal(state.released,1);
  state.visible = true; await awake.sync();
  assert.equal(state.requests,2,'the hold is taken again when Same End is showing again');
  state.inRoom = false; await awake.sync();
  assert.equal(awake.holding(),false);
  box.checked = false; box.onchange(); await new Promise(setImmediate);
  assert.equal(store.map.get('same-end.stay-awake.v1'),'off');
  assert.equal(status.textContent,'');
});

test('a released or late wake lock never leaves a reader seeing a false active status', async () => {
  let answer, lost, releases = 0;
  const locks = {request:() => new Promise(resolve => { answer = resolve; })};
  const {box,status,awake} = awakeParts({locks,stored:'on'});
  const sentinel = {async release() { releases++; },addEventListener(_type, callback) { lost = callback; }};
  const first = awake.sync();
  answer(sentinel); await first;
  lost();
  assert.equal(awake.holding(),false);assert.equal(awake.failed(),true);
  assert.match(status.textContent,/released/);
  const second = awake.sync();assert.equal(awake.failed(),false);
  box.checked = false; box.onchange();
  answer(sentinel); await second;
  assert.equal(releases,1);
  assert.equal(status.textContent,'');
});

test('the choice is remembered, hidden where the browser cannot do it, and a refusal is said plainly', async () => {
  const remembered = awakeParts({stored:'on'});
  assert.equal(remembered.box.checked,true);
  await remembered.awake.sync();
  assert.equal(remembered.awake.holding(),true);
  const without = awakeParts({locks:null,stored:'on'});
  assert.equal(without.row.hidden,true); assert.equal(without.box.checked,false);
  const refused = awakeParts({locks:{async request() { throw Error('NotAllowedError'); }},stored:'on'});
  await refused.awake.sync();
  assert.equal(refused.awake.holding(),false);assert.equal(refused.awake.failed(),true);
  assert.match(refused.status.textContent,/would not keep the screen on/);
  const box = {checked:false}, row = {hidden:false}, status = {textContent:''};
  createScreenAwake({box,row,status,inRoom:() => true,offered:false,locks:{async request() { assert.fail('not asked inside the app'); }},store:() => memory()});
  assert.equal(row.hidden,true);
});

class Element {
  constructor(tag) { this.tagName = tag; this.children = []; this.textContent = ''; this.hidden = false; }
  append(...nodes) { this.children.push(...nodes.map(node => typeof node === 'string' ? Object.assign(new Element('#text'),{textContent:node}) : node)); }
  replaceChildren(...nodes) { this.children = nodes; }
  get text() { return [this.textContent,...this.children.map(child => child.text)].join(' '); }
  all(tag) { return [...(this.tagName === tag ? [this] : []),...this.children.flatMap(child => child.all(tag))]; }
}
const sum = 'a'.repeat(64), downloads = 'https://same-end-keeper-dist-20261124.s3.eu-west-2.amazonaws.com/keeper/';
const release = {
  mac:{version:'0.1.2',url:downloads + 'Same-End-Room-Keeper-0.1.2-mac-arm64.dmg',sha256:sum,signing:'ad-hoc'},
  android:{version:'0.1.1',url:downloads + 'Same-End-Room-Keeper-0.1.1-android.apk',sha256:sum,signing:'own-key'}};

test('the Android app is offered only as its exact, owner-signed file', () => {
  assert.equal(validKeeperRelease(release),true);
  assert.equal(validKeeperRelease({android:release.android}),true);
  for (const broken of [
    {android:{...release.android,signing:'debug'}},
    {android:{...release.android,url:release.android.url.replace('android.apk','android-debug.apk')}},
    {android:{...release.android,url:release.android.url.replace('amazonaws.com','unrelated.invalid')}},
    {android:{...release.android,version:'0.1.2'}},
    {android:{...release.android,sha256:'short'}}]) assert.equal(validKeeperRelease(broken),false);
});

test('an unsigned Mac build comes with the steps to open it, for someone who trusts it', t => {
  globalThis.document = {createElement:tag => new Element(tag)}; t.after(() => { delete globalThis.document; });
  const area = new Element('div'); showKeeperRelease(area,release,{source:null});
  assert.equal(area.hidden,false);
  assert.match(area.text,/not signed with an Apple developer certificate/);
  assert.match(area.text,/Go on only if you trust it and downloaded it from this page/);
  assert.match(area.text,/shasum -a 256/);
  assert.match(area.text,/Choose Done; do not move it to the Bin/);
  assert.match(area.text,/Privacy & Security and scroll down to Security.*Open Anyway/);
  assert.match(area.text,/Apple has not checked the app, not that anything was found/);
  assert.match(area.text,/Download for Android, version 0\.1\.1/);
  assert.match(area.text,/not from Google Play/);
  assert.match(area.text,/only while that notification shows/);
  assert.deepEqual(area.all('a').map(a => a.href),[release.mac.url,release.android.url]);
  const signed = new Element('div'); showKeeperRelease(signed,{mac:{...release.mac,signing:'developer-id-notarised'}},false);
  assert.doesNotMatch(signed.text,/not signed|Open Anyway|shasum/);
});

test('the pages say open source only once there is public code to point to', t => {
  globalThis.document = {createElement:tag => new Element(tag)}; t.after(() => { delete globalThis.document; });
  assert.equal(sourceUrl,'https://github.com/ezzye/same-end-source');
  const quiet = new Element('div'); showKeeperRelease(quiet,release,{source:null});
  assert.doesNotMatch(quiet.text,/open source/i);
  const open = new Element('div'); showKeeperRelease(open,release,{});
  assert.match(open.text,/Same End is open source\. Anyone can read the code and build these apps for themselves/);
  assert.equal(open.all('a')[0].href,sourceUrl);
  for (const bad of ['http://github.com/example/same-end','https://example.org/code','javascript:alert(1)','https://github.com/example']) {
    const area = new Element('div'); showKeeperRelease(area,release,{source:bad});
    assert.doesNotMatch(area.text,/open source/i);
  }
});

test('inside an app nothing is offered, except a newer Android app to someone using an older one', t => {
  globalThis.document = {createElement:tag => new Element(tag)}; t.after(() => { delete globalThis.document; });
  const desktop = new Element('div'); showKeeperRelease(desktop,release,{desktop:true});
  assert.equal(desktop.hidden,true);
  const current = new Element('div'); showKeeperRelease(current,release,{android:'0.1.1'});
  assert.equal(current.hidden,true);
  const old = new Element('div'); showKeeperRelease(old,release,{android:'0.1.0'});
  assert.equal(old.hidden,false);
  assert.match(old.text,/Download version 0\.1\.1 for Android/);
  assert.doesNotMatch(old.text,/Mac/);
  const none = new Element('div'); showKeeperRelease(none,{mac:release.mac},{android:'0.1.0'});
  assert.equal(none.hidden,true);
});

import assert from 'node:assert/strict';
import {createECDH, randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {build} from 'esbuild';
import {IDBFactory} from 'fake-indexeddb';

async function load(file) {
  const {outputFiles} = await build({entryPoints:[fileURLToPath(new URL('../src/' + file, import.meta.url))], bundle:true, format:'esm', write:false});
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
}
const {createPersonStore} = await load('person-store.ts');
const {createFollowStore} = await load('follow-store.ts');
const {createTellFollowers, createTellMe} = await load('tell-me.ts');
const person = async () => createPersonStore({factory:new IDBFactory()}).load();
function address() {
  const key = createECDH('prime256v1');
  key.generateKeys();
  return {endpoint:'https://fcm.googleapis.com/fcm/send/' + randomBytes(8).toString('hex'),
    p256dh:key.getPublicKey().toString('base64url'), auth:randomBytes(16).toString('base64url')};
}
function storage() {
  const rows = new Map();
  return {rows, getItem:key => rows.get(key) ?? null, setItem:(key,value) => rows.set(key,value)};
}

test('revocation survives reload and rejects an older address', async () => {
  const factory = new IDBFactory(), follower = await person(), push = address();
  const follows = createFollowStore({factory});
  await follows.add('followers', follower.publicKey, 'A');
  await follows.setPush(follower.publicKey, 10, push);
  await follows.setPush(follower.publicKey, 20);
  const reloaded = createFollowStore({factory});
  await reloaded.load();
  assert.equal(await reloaded.setPush(follower.publicKey, 10, push), false);
  assert.equal(reloaded.list('followers')[0].push, undefined);
});

test('partial failures retry only unsent followers; handover and time limit stop sends', async () => {
  const owner = await person(), a = await person(), b = await person();
  const follows = createFollowStore({factory:new IDBFactory()});
  for (const [follower,name] of [[a,'A'],[b,'B']]) {
    await follows.add('followers', follower.publicKey, name);
    await follows.setPush(follower.publicKey, 1, address());
  }
  const calls = [], saved = storage();
  let fail = true, active = true, time = 100_000;
  const tell = createTellFollowers({person:async () => owner, follows, title:() => 'Room', storage:saved, now:() => time,
    request:async body => { calls.push(body.endpoint); if (fail && calls.length === 1) throw Error('network'); return {sent:true}; }});
  const host = {roomId:'x'.repeat(22), hostToken:'t'};
  await tell.announce(host, () => active);
  assert.equal(calls.length, 2);
  fail = false;
  time += 60_000;
  await tell.announce(host, () => active);
  assert.equal(calls.length, 3);
  time += 13 * 3600_000;
  await tell.announce(host, () => active);
  assert.equal(calls.length, 3);
  active = false;
  await tell.announce({...host, roomId:'y'.repeat(22)}, () => active);
  assert.equal(calls.length, 3);
  assert.equal([...saved.rows.values()].some(row => row.includes(follows.list('followers')[0].push.auth)), false);
});

test('a subscriber after one hundred non-subscribers is eligible', async () => {
  const owner = await person(), subscriber = await person(), push = address();
  const list = Array.from({length:100}, (_,i) => ({key:String(i), nickname:'A', since:0}));
  list.push({key:subscriber.publicKey, nickname:'Z', since:0, push:{...push, at:1}});
  const calls = [];
  const tell = createTellFollowers({person:async () => owner, follows:{list:() => list, setPush:async () => true},
    title:() => 'Room', storage:storage(), request:async body => {calls.push(body); return {sent:true};}});
  await tell.announce({roomId:'q'.repeat(22), hostToken:'t'});
  assert.equal(calls.length, 1);
  assert.equal(calls[0].endpoint, push.endpoint);
});

test('failed unsubscribe restores the on state and reports failure', async () => {
  const saved = storage();
  saved.setItem('same-end-tell', JSON.stringify({on:true, told:{}}));
  const button = {hidden:false, disabled:false, textContent:'', setAttribute() {}};
  const status = {textContent:''};
  createTellMe({key:() => 'key', person:async () => ({}), request:async () => ({}), following:() => true,
    section:{hidden:false}, button, status, storage:saved,
    push:{supported:() => true, needsInstall:() => false, permission:() => 'granted', current:async () => address(),
      subscribe:async () => address(), unsubscribe:async () => {throw Error('failed');}}});
  await button.onclick();
  assert.equal(JSON.parse(saved.getItem('same-end-tell')).on, true);
  assert.match(status.textContent, /Could not change/);
});

test('only a new host session after twelve hours reopens the notification window', async () => {
  const owner = await person(), subscriber = await person(), push = address(), saved = storage();
  const list = [{key:subscriber.publicKey, nickname:'A', since:0, push:{...push, at:1}}];
  let time = 1_000_000, sent = 0;
  const options = {person:async () => owner, follows:{list:() => list, setPush:async () => true},
    title:() => 'Room', storage:saved, now:() => time, request:async () => {sent++; return {sent:true};}};
  const host = {roomId:'z'.repeat(22), hostToken:'one'};
  const first = createTellFollowers(options);
  await first.announce(host);
  time += 13 * 3600_000;
  const before = saved.getItem('same-end-tell-room-state-v2');
  await first.announce(host);
  assert.equal(sent, 1, 'continuous hosting does not announce again');
  assert.equal(saved.getItem('same-end-tell-room-state-v2'), before, 'closed-window polls do not write');
  await createTellFollowers(options).announce(host);
  assert.equal(sent, 2, 'a new controller session can announce the room after twelve hours');
});

test('retrying a window never attempts more than one hundred distinct recipients', async () => {
  const owner = await person(), list = [];
  for (let i = 0; i < 105; i++) {
    list.push({key:'follower-' + i, nickname:'A', since:0, push:{...address(), at:1}});
  }
  let time = 1_000_000;
  const endpoints = new Set();
  const tell = createTellFollowers({person:async () => owner, follows:{list:() => list, setPush:async () => true},
    title:() => 'Room', storage:storage(), now:() => time,
    request:async body => {endpoints.add(body.endpoint); throw Error('temporary failure');}});
  const host = {roomId:'v'.repeat(22), hostToken:'one'};
  await tell.announce(host);
  time += 60_000;
  await tell.announce(host);
  assert.equal(endpoints.size, 100);
});

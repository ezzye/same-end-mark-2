import assert from 'node:assert/strict';
import {createECDH, createPublicKey, hkdfSync, createDecipheriv, verify as verifySignature, webcrypto} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import vm from 'node:vm';
import {build} from 'esbuild';
import {IDBFactory} from 'fake-indexeddb';
import {makePushRelay, pushEndpoint, PUSH_LIMITS} from '../infra/push-relay.mjs';

async function load(file) {
  const {outputFiles} = await build({entryPoints:[fileURLToPath(new URL('../src/' + file, import.meta.url))], bundle:true, format:'esm', write:false});
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
}
const {createPersonStore} = await load('person-store.ts');
const {createFollowStore} = await load('follow-store.ts');
const {sealPush, isPushAddress} = await load('push-seal.ts');
const {sealTell, openTell, roomStarted} = await load('tell-note.ts');
const {createTellMe, createTellFollowers, tellCopy} = await load('tell-me.ts');
const workerSource = await readFile(new URL('../assets/notify/sw.js', import.meta.url), 'utf8');

const b = value => Buffer.from(value, 'base64url');
const person = async name => { const store = createPersonStore({factory:new IDBFactory()}); await store.load(); return name ? store.rename(name) : store.load(); };
const roomA = 'a'.repeat(22);

/** A browser's side of a push subscription: the keys it would hold, and how it opens what arrives (RFC 8291). */
function subscriber(endpoint = 'https://fcm.googleapis.com/fcm/send/abc123') {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = webcrypto.getRandomValues(Buffer.alloc(16));
  return {address:{endpoint, p256dh:ecdh.getPublicKey().toString('base64url'), auth:auth.toString('base64url')},
    open(body) {
      const bytes = b(body), salt = bytes.subarray(0, 16), keyLength = bytes[20], sender = bytes.subarray(21, 21 + keyLength);
      assert.equal(bytes.readUInt32BE(16), 4096);
      const input = Buffer.from(hkdfSync('sha256', ecdh.computeSecret(sender), auth, Buffer.concat([Buffer.from('WebPush: info\0'), ecdh.getPublicKey(), sender]), 32));
      const key = Buffer.from(hkdfSync('sha256', input, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
      const nonce = Buffer.from(hkdfSync('sha256', input, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
      const sealed = bytes.subarray(21 + keyLength), open = createDecipheriv('aes-128-gcm', key, nonce);
      open.setAuthTag(sealed.subarray(-16));
      const plain = Buffer.concat([open.update(sealed.subarray(0, -16)), open.final()]);
      assert.equal(plain.at(-1), 2, 'the last record is marked');
      return plain.subarray(0, -1);
    }};
}

/** Runs the real notification worker with the follow lists a page would have saved. */
async function worker(factory = new IDBFactory(), now = Date.now()) {
  const handlers = {}, shown = [];
  const self = {addEventListener:(name, handler) => { handlers[name] = handler; }, registration:{showNotification:async (title, options) => { shown.push({title, ...options}); }},
    clients:{matchAll:async () => [], openWindow:async url => url}, location:{origin:'https://www.sameend.com'}};
  vm.runInNewContext(workerSource, {self, indexedDB:factory, crypto:webcrypto, atob, TextEncoder, URL, Uint8Array, Promise, JSON, Number, Math,
    Date:class extends Date { static now() { return now; } }});
  return {handlers, shown, async push(bytes) {
    let done;
    handlers.push({data:{json:() => JSON.parse(Buffer.from(bytes).toString())}, waitUntil:work => { done = work; }});
    await done;
    return shown.at(-1);
  }};
}

test('a message is sealed exactly as the Web Push standard\'s own example', async () => {
  const privateValue = 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', publicPoint = b('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
  const curve = {name:'ECDH', namedCurve:'P-256'};
  const once = {
    privateKey:await webcrypto.subtle.importKey('jwk', {kty:'EC', crv:'P-256', d:privateValue, x:publicPoint.subarray(1, 33).toString('base64url'), y:publicPoint.subarray(33).toString('base64url')}, curve, false, ['deriveBits']),
    publicKey:await webcrypto.subtle.importKey('raw', publicPoint, curve, true, []),
  };
  const address = {endpoint:'https://push.example.net/push/JzLQ3raZJfFBR0aqvOMsLrt54w4rJUsV', p256dh:'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth:'BTBZMqHH6r4Tts7J_aSIgg'};
  const sealed = await sealPush(address, new TextEncoder().encode('When I grow up, I want to be a watermelon'), {once, salt:b('DGv6ra1nlYgDCS1FRnbzlw')});
  assert.equal(sealed, 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('only the subscribed browser can open a sealed message, and each sealing is different', async () => {
  const kit = subscriber(), other = subscriber();
  const message = new TextEncoder().encode('{"t":"Film night"}');
  const first = await sealPush(kit.address, message), second = await sealPush(kit.address, message);
  assert.notEqual(first, second);
  assert.equal(kit.open(first).toString(), '{"t":"Film night"}');
  assert.throws(() => other.open(first));
  assert.equal(await sealPush({...kit.address, auth:'short'}, message), undefined);
  assert.equal(await sealPush(kit.address, new Uint8Array(601)), undefined, 'a message is short');
  assert.equal(isPushAddress({...kit.address, endpoint:'javascript:alert(1)'}), false);
});

test('a follower\'s address is sealed to one owner and signed by the follower', async () => {
  const ada = await person('Ada'), kit = await person('Kit'), eve = await person('Eve');
  const {address} = subscriber();
  const note = await sealTell(kit, {key:ada.publicKey, seal:ada.sealPublic}, 1000, address);
  assert.match(note.sealed, /^[A-Za-z0-9_-]{60,1500}$/);
  assert.equal(JSON.stringify(note).includes('fcm'), false, 'the address is not readable in the note');
  assert.deepEqual(await openTell(ada, note), {person:kit.publicKey, at:1000, address});
  assert.equal(await openTell(eve, note), undefined, 'nobody but the owner opens it');
  assert.equal(await openTell(ada, {...note, sealed:note.sealed.slice(0, -4) + 'AAAA'}), undefined);
  // A note made for one owner is no use to another, even one who could decrypt a copy.
  const forEve = await sealTell(kit, {key:eve.publicKey, seal:ada.sealPublic}, 1000, address);
  assert.equal(await openTell(ada, forEve), undefined);
  const stop = await sealTell(kit, {key:ada.publicKey, seal:ada.sealPublic}, 2000);
  assert.deepEqual(await openTell(ada, stop), {person:kit.publicKey, at:2000}, 'no address means stop telling me');
  assert.equal(await sealTell(kit, {key:ada.publicKey}, 1000, address), undefined, 'an owner without a sealing key cannot be told');
  const wns = {...address, endpoint:'https://wns2-db5p.notify.windows.com/w/?token=' + 'A'.repeat(600)};
  assert((await sealTell(kit, {key:ada.publicKey, seal:ada.sealPublic}, 1000, wns)).sealed.length <= 1500, 'the longest address still fits the coordinator\'s limit');
});

test('an owner keeps the newest address a follower gave, and only for a follower', async () => {
  const factory = new IDBFactory(), lists = createFollowStore({factory});
  const kit = 'k'.repeat(42) + 'A', stranger = 's'.repeat(42) + 'A', {address} = subscriber(), later = subscriber('https://updates.push.services.mozilla.com/wpush/v2/xyz').address;
  await lists.add('followers', kit, 'Kit');
  assert.equal(await lists.setPush(stranger, 10, address), false, 'a stranger\'s address is not kept');
  assert.equal(await lists.setPush(kit, 10, address), true);
  assert.equal(await lists.setPush(kit, 10, later), false, 'an old or repeated note changes nothing');
  assert.equal(await lists.setPush(kit, 5), false, 'an old stop does not undo a newer address');
  assert.equal(await lists.setPush(kit, 20, later), true);
  await lists.add('followers', kit, 'Kit Two');
  const again = createFollowStore({factory});
  await again.load();
  assert.deepEqual(again.list('followers'), [{key:kit, nickname:'Kit Two', since:again.list('followers')[0].since, push:{...later, at:20}}], 'it survives a new nickname and a reload');
  assert.equal(await again.setPush(kit, 30), true);
  assert.equal(again.list('followers')[0].push, undefined);
  await again.setPush(kit, 40, address);
  await again.add('blocked', kit, 'Kit');
  await again.add('following', kit, 'Kit');
  assert.equal(again.list('following')[0].push, undefined);
  assert.equal(again.list('followers').length, 0, 'blocking a follower forgets their address with them');
});

test('the notification worker names the room only when someone followed really sent it', async () => {
  const ada = await person('Ada'), eve = await person('Eve'), factory = new IDBFactory(), now = 1_800_000_000_000;
  const lists = createFollowStore({factory});
  await lists.add('following', ada.publicKey, 'Ada');
  const plain = {title:'Same End', body:'A room has started.', tag:'same-end-room'};
  const page = await worker(factory, now);
  const said = async bytes => { const {title, body, tag} = await page.push(bytes); return {title, body, tag}; };
  const real = await roomStarted(ada, roomA, '  Film\nnight ', now);
  assert.deepEqual(await said(real), {title:'Ada started a room', body:'Film night', tag:'same-end-' + roomA});
  assert.equal(page.shown.at(-1).data.url, '/');
  const sent = JSON.parse(Buffer.from(real).toString());
  const edit = change => Buffer.from(JSON.stringify({...sent, ...change}));
  assert.deepEqual(await said(edit({t:'Something else'})), plain, 'a changed title fails the signature');
  assert.deepEqual(await said(edit({r:'b'.repeat(22)})), plain);
  assert.deepEqual(await said(await roomStarted(eve, roomA, 'Film night', now)), plain, 'someone not followed gets no name');
  assert.deepEqual(await said(edit({o:eve.publicKey})), plain);
  assert.deepEqual(await said(await roomStarted(ada, roomA, 'Film night', now - 3 * 3600_000)), plain, 'an old message is not replayed as new');
  assert.deepEqual(await said(Buffer.from('not json')), plain, 'every push shows something');
  assert.equal(page.shown.length, 7);
  assert.equal(await roomStarted({...ada, privateKey:undefined}, roomA, 'x', now), undefined);
  assert.deepEqual(Object.keys(page.handlers).sort(), ['notificationclick', 'push'], 'it handles notifications and nothing else');
  assert.deepEqual(await said(real), {title:'Ada started a room', body:'Film night', tag:'same-end-' + roomA});
  assert.deepEqual((await (await worker(new IDBFactory(), now)).push(real)).title, 'Same End', 'a browser with no follow lists shows the plain words');
});

test('notification clicks focus a same-origin window or open Home', async () => {
  const source = workerSource;
  for (const hasPage of [true, false]) {
    const handlers = {}, actions = [];
    const self = {
      addEventListener:(name, handler) => { handlers[name] = handler; },
      location:{origin:'https://www.sameend.com'},
      clients:{matchAll:async options => {
        assert.equal(options.type, 'window'); assert.equal(options.includeUncontrolled, true);
        return [{url:'https://elsewhere.example/', focus:async () => actions.push('wrong')},
          ...(hasPage ? [{url:'https://www.sameend.com/', focus:async () => actions.push('focus')}] : [])];
      }, openWindow:async url => actions.push('open ' + url)},
    };
    vm.runInNewContext(source, {self, URL});
    let done;
    handlers.notificationclick({notification:{close:() => actions.push('close')}, waitUntil:work => { done = work; }});
    await done;
    assert.deepEqual(actions, ['close', hasPage ? 'focus' : 'open /']);
  }
});

test('the relay signs for the push service, forwards the bytes and keeps to known push services', async () => {
  const signer = createECDH('prime256v1');
  signer.generateKeys();
  const calls = [];
  let status = 201;
  const relay = makePushRelay({privateKey:signer.getPrivateKey().toString('base64url').padStart(43, 'A'), subject:'mailto:hello@sameend.test',
    now:() => 1_800_000_000_000, fetch:async (url, options) => { calls.push({url, ...options}); return {status, arrayBuffer:async () => new ArrayBuffer(0)}; }});
  assert.equal(relay.publicKey, signer.getPublicKey().toString('base64url'), 'the public key browsers subscribe with comes from the one secret');
  const kit = subscriber(), message = await sealPush(kit.address, Buffer.from('hello'));
  assert.deepEqual(await relay.send(kit.address.endpoint, message), {sent:true, gone:false});
  const [call] = calls;
  assert.equal(call.url, kit.address.endpoint);
  assert.equal(call.method, 'POST');
  assert.equal(call.redirect, 'manual');
  assert.equal(kit.open(Buffer.from(call.body).toString('base64url')).toString(), 'hello', 'the bytes arrive unchanged');
  assert.deepEqual([call.headers['Content-Encoding'], call.headers.TTL, call.headers['Content-Type']], ['aes128gcm', String(PUSH_LIMITS.ttlSeconds), 'application/octet-stream']);
  const [, token, key] = /^vapid t=([^,]+), k=(.+)$/.exec(call.headers.Authorization);
  assert.equal(key, relay.publicKey);
  const [header, claims, signature] = token.split('.');
  assert.deepEqual(JSON.parse(b(header)), {typ:'JWT', alg:'ES256'});
  assert.deepEqual(JSON.parse(b(claims)), {aud:'https://fcm.googleapis.com', exp:1_800_000_000 + 43_200, sub:'mailto:hello@sameend.test'});
  const point = b(key), publicKey = createPublicKey({format:'jwk', key:{kty:'EC', crv:'P-256', x:point.subarray(1, 33).toString('base64url'), y:point.subarray(33).toString('base64url')}});
  assert.equal(verifySignature('sha256', Buffer.from(header + '.' + claims), {key:publicKey, dsaEncoding:'ieee-p1363'}, b(signature)), true);
  status = 302;
  assert.deepEqual(await relay.send(kit.address.endpoint, message), {sent:false, gone:false}, 'redirects are not followed');
  status = 410;
  assert.deepEqual(await relay.send(kit.address.endpoint, message), {sent:false, gone:true});
  status = 500;
  assert.deepEqual(await relay.send(kit.address.endpoint, message), {sent:false, gone:false});
  const failing = makePushRelay({privateKey:signer.getPrivateKey().toString('base64url').padStart(43, 'A'), subject:'mailto:hello@sameend.test', fetch:async () => { throw Error('offline'); }});
  assert.deepEqual(await failing.send(kit.address.endpoint, message), {sent:false, gone:false});
  for (const good of ['https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/x', 'https://wns2-db5p.notify.windows.com/w/?token=x'])
    assert.ok(pushEndpoint(good), good);
  for (const bad of ['http://fcm.googleapis.com/fcm/send/x', 'https://fcm.googleapis.com.evil.test/x', 'https://evil.test/fcm.googleapis.com', 'https://169.254.169.254/latest', 'https://fcm.googleapis.com:8443/x',
    'https://user@fcm.googleapis.com/x', 'https://localhost/x', 'https://fcm.googleapis.com/x#y', 'https://fcm.googleapis.com/' + 'x'.repeat(700), 'not a url', 5]) {
    assert.equal(pushEndpoint(bad), undefined, String(bad));
    await assert.rejects(relay.send(bad, message), /Invalid notification/);
  }
  await assert.rejects(relay.send(kit.address.endpoint, 'not base64!'), /Invalid notification/);
  assert.equal(calls.length, 4, 'nothing is sent to a refused address');
  let cancelled = false;
  const bounded = makePushRelay({privateKey:signer.getPrivateKey().toString('base64url').padStart(43, 'A'), subject:'mailto:hello@sameend.test',
    fetch:async () => ({status:201, body:{cancel:async () => {cancelled = true;}}, arrayBuffer:async () => {throw Error('must not buffer');}})});
  assert.deepEqual(await bounded.send(kit.address.endpoint, message), {sent:true, gone:false});
  assert.equal(cancelled, true, 'the unused response body is cancelled rather than buffered');
  assert.equal(makePushRelay({}), undefined, 'without the secret, notifications are off');
  assert.equal(makePushRelay({privateKey:'A'.repeat(43), subject:'someone'}), undefined, 'a contact is required');
  assert.ok(pushEndpoint('http://127.0.0.1:9/push/x', ['http://127.0.0.1:9']), 'a check may stand in for a push service');
});

class Node {
  constructor() { this.attributes = {}; this.hidden = false; this.textContent = ''; this.disabled = false; }
  setAttribute(name, value) { this.attributes[name] = value; }
}
function fakeBrowser(permission = 'default') {
  const state = {permission, subscribed:undefined, made:0, asked:0, supported:true, install:false};
  return {state, supported:() => state.supported, needsInstall:() => state.install, permission:() => state.permission,
    current:async () => state.subscribed?.address,
    subscribe:async () => { state.asked++; if (state.permission === 'denied') return; state.permission = 'granted'; state.subscribed = subscriber('https://fcm.googleapis.com/fcm/send/n' + ++state.made); return state.subscribed.address; },
    unsubscribe:async () => { state.subscribed = undefined; }};
}
function memory() { const rows = new Map(); return {getItem:key => rows.get(key) ?? null, setItem:(key, value) => rows.set(key, value), rows}; }

test('turning Tell me on gives the address to each followed owner once, and unfollowing replaces it', async () => {
  const ada = await person('Ada'), bo = await person('Bo'), kit = await person('Kit');
  const push = fakeBrowser(), storage = memory(), sent = [], followed = new Set([ada.publicKey, bo.publicKey]);
  const parts = {section:new Node(), button:new Node(), status:new Node()};
  let key, now = 1000;
  const tell = createTellMe({...parts, key:() => key, person:async () => kit, request:async body => { sent.push(body); return {saved:true}; },
    following:owner => followed.has(owner), push, storage, now:() => now});
  assert.equal(parts.section.hidden, true, 'hidden until the coordinator says it passes notifications on');
  key = 'K'.repeat(87);
  tell.redraw();
  assert.equal(parts.section.hidden, false);
  assert.equal(parts.button.textContent, tellCopy.turnOn);
  assert.equal(parts.status.textContent, tellCopy.off);
  const rooms = [{key:ada.publicKey, seal:ada.sealPublic, roomId:roomA}, {key:bo.publicKey, seal:bo.sealPublic, roomId:'b'.repeat(22), handle:'h'.repeat(11)}];
  await tell.seen(rooms);
  assert.deepEqual(sent, [], 'nothing is sent before it is turned on');
  await parts.button.onclick();
  assert.equal(parts.button.textContent, tellCopy.turnOff);
  assert.equal(parts.button.attributes['aria-pressed'], 'true');
  assert.equal(parts.status.textContent, tellCopy.on);
  await tell.seen(rooms);
  assert.deepEqual(sent.map(body => [body.action, body.roomId, body.handle]), [['tell', roomA, undefined], ['tell', 'b'.repeat(22), 'h'.repeat(11)]]);
  assert.equal(JSON.stringify(sent).includes('fcm.googleapis.com'), false, 'the coordinator is handed only sealed notes');
  assert.deepEqual((await openTell(ada, sent[0])).address, push.state.subscribed.address);
  assert.equal(await openTell(ada, sent[1]), undefined, 'each note opens for its own owner only');
  await tell.seen(rooms);
  assert.equal(sent.length, 2, 'an owner who has the address is not told again');
  // Unfollowing Bo: the address Bo holds stops working, and Ada is given the new one.
  followed.delete(bo.publicKey);
  now += 120_000;
  const before = push.state.subscribed.address.endpoint;
  await tell.seen(rooms);
  assert.notEqual(push.state.subscribed.address.endpoint, before);
  assert.equal(sent.length, 3);
  assert.equal(sent[2].roomId, roomA);
  assert.deepEqual((await openTell(ada, sent[2])).address, push.state.subscribed.address);
  // A second view of the same switch, as after a reload, knows it is on.
  const reloaded = {section:new Node(), button:new Node(), status:new Node()};
  createTellMe({...reloaded, key:() => key, person:async () => kit, request:async () => ({}), following:() => true, push, storage});
  assert.equal(reloaded.button.textContent, tellCopy.turnOff);
  await parts.button.onclick();
  assert.equal(parts.button.textContent, tellCopy.turnOn);
  assert.equal(push.state.subscribed, undefined);
  await tell.seen(rooms);
  assert.equal(sent.length, 3);
});

test('the switch says plainly when the browser cannot or may not notify', async () => {
  const view = (push, key = 'K'.repeat(87)) => { const parts = {section:new Node(), button:new Node(), status:new Node()};
    createTellMe({...parts, key:() => key, person:async () => ({}), request:async () => ({}), following:() => true, push, storage:memory()}); return parts; };
  const none = fakeBrowser(); none.state.supported = false;
  assert.deepEqual([view(none).button.hidden, view(none).status.textContent], [true, tellCopy.unsupported]);
  none.state.install = true;
  assert.equal(view(none).status.textContent, tellCopy.install);
  const denied = fakeBrowser('denied'), parts = view(denied);
  assert.equal(parts.status.textContent, tellCopy.blocked);
  await parts.button.onclick();
  assert.equal(parts.button.textContent, tellCopy.turnOn, 'it stays off when the browser refuses');
  assert.equal(parts.status.textContent, tellCopy.blocked);
});

test('an owner collects followers\' addresses and tells them once when a room starts', async () => {
  const ada = await person('Ada'), kit = await person('Kit'), cy = await person('Cy'), eve = await person('Eve');
  const factory = new IDBFactory(), follows = createFollowStore({factory});
  await follows.add('followers', kit.publicKey, 'Kit');
  await follows.add('followers', cy.publicKey, 'Cy');
  await follows.add('following', ada.publicKey, 'Ada');
  const kitBrowser = subscriber('https://fcm.googleapis.com/fcm/send/kit'), cyBrowser = subscriber('https://web.push.apple.com/cy'), eveBrowser = subscriber();
  const owner = {key:ada.publicKey, seal:ada.sealPublic};
  let now = 1_800_000_000_000, waiting = [await sealTell(kit, owner, now, kitBrowser.address), await sealTell(cy, owner, now, cyBrowser.address),
    await sealTell(eve, owner, now, eveBrowser.address), {sealed:'x'.repeat(80), sealKey:'B' + 'A'.repeat(86)}];
  const sent = [], gone = new Set(), storage = memory(), host = {roomId:roomA, hostToken:'t'};
  const tell = createTellFollowers({person:async () => ada, follows, title:() => 'Film night', storage, now:() => now, request:async body => {
    sent.push(body);
    if (body.action === 'tells') { const tells = waiting; waiting = []; return {tells}; }
    return gone.has(body.endpoint) ? {sent:false, gone:true} : {sent:true, gone:false};
  }});
  await tell.announce(host);
  assert.deepEqual(sent, [], 'with no addresses there is nobody to tell');
  await tell.collect(host);
  assert.deepEqual(follows.list('followers').map(row => [row.nickname, row.push?.endpoint]), [['Cy', cyBrowser.address.endpoint], ['Kit', kitBrowser.address.endpoint]],
    'a note from someone who is not a follower is dropped');
  sent.length = 0;
  await tell.announce(host);
  assert.deepEqual(sent, [], 'the room they were looking at when they asked is not announced to them as news');
  gone.add(cyBrowser.address.endpoint);
  const next = 'n'.repeat(22);
  host.roomId = next;
  await tell.announce(host);
  assert.deepEqual(sent.map(body => [body.action, body.roomId, body.hostToken, body.endpoint]),
    [['notify', next, 't', cyBrowser.address.endpoint], ['notify', next, 't', kitBrowser.address.endpoint]]);
  // What Kit's browser receives opens with Kit's keys only, and the real worker shows it.
  const message = sent[1].message;
  assert.match(message, /^[A-Za-z0-9_-]{1,1200}$/);
  assert.throws(() => cyBrowser.open(message));
  const page = await worker(factory, now);
  assert.deepEqual(await page.push(kitBrowser.open(message)).then(({title, body}) => ({title, body})), {title:'Ada started a room', body:'Film night'});
  assert.equal(follows.list('followers').find(row => row.nickname === 'Cy').push, undefined, 'an address the push service calls finished is forgotten');
  sent.length = 0;
  await tell.announce(host);
  now += 60_000;
  await createTellFollowers({person:async () => ada, follows, title:() => 'Film night', storage, now:() => now, request:async body => { sent.push(body); return {}; }}).announce(host);
  assert.deepEqual(sent, [], 'the same room is not announced again, even after a reload');
  now += 13 * 3600_000;
  await tell.announce(host);
  assert.equal(sent.length, 0, 'a continuously live room is not announced again the next day');
  await tell.announce({roomId:'c'.repeat(22), hostToken:'t'});
  assert.equal(sent.length, 1, 'a new room is announced');
});

// Client state can change while the directory request is in flight, including from another host tab.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {setImmediate as tick} from 'node:timers/promises';
import {IDBFactory} from 'fake-indexeddb';
import {build} from 'esbuild';

async function load(file) {
  const output = await build({entryPoints:[fileURLToPath(new URL('../src/' + file, import.meta.url))], bundle:true, format:'esm', write:false});
  return import('data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].contents).toString('base64'));
}
const {createPersonStore} = await load('person-store.ts');
const {signPlan} = await load('room-plan.ts');
const {createPlanGuests} = await load('plan-guests.ts');
const {createInvitationPage, invitationCopy} = await load('invitation-page.ts');
const {invitationLink, newTicket, signGuest} = await load('plan-invite.ts');
const person = () => createPersonStore({factory:new IDBFactory()}).rename('Ada');
const origin = 'https://www.sameend.com';
const gate = () => Promise.withResolvers();
const me = await person();
const at = Date.now() + 4 * 60_000;

function hostTabs() {
  const stored = new Map(), changes = [];
  const state = {receipt:undefined, submitted:undefined, host:undefined, revision:0, linked:[], rejectBinding:false};
  const request = async body => {
    if (body.action === 'guest') {
      const wait = state.receipt;
      state.receipt = undefined;
      if (body.revision <= state.revision) throw Object.assign(Error('Updated list'), {code:'guest-list-changed'});
      state.revision = body.revision;
      changes.push(body);
      state.submitted?.resolve(); state.submitted = undefined;
      if (wait) await wait.promise;
    } else if (body.action === 'guest-replies') {
      return {revision:state.revision, replies:[], roomId:state.linked.at(-1)?.roomId};
    } else if (body.action === 'plan-room') {
      if (state.rejectBinding) throw Error('offline');
      state.linked.push({id:body.id, roomId:body.roomId});
    }
    return {saved:true};
  };
  const open = () => createPlanGuests({person:async () => me, request, origin, hostRoom:() => state.host,
    storage:{getItem:key => stored.get(key) ?? null, setItem:(key, text) => stored.set(key, text)}});
  return {open, state, changes};
}

test('a host refresh or another tab cannot drop a pending guest, restore a withdrawal or erase a share status', async () => {
  const {open, state} = hostTabs();
  const host = open(), other = open(), plan = await signPlan(me, 'Family lunch', at, true);
  host.planned(plan);
  const pause = gate(), submitted = gate();
  state.receipt = pause; state.submitted = submitted;
  const adding = host.add(plan, 'Mum');
  await submitted.promise;
  host.own(me.publicKey);
  const dad = await other.add(plan, 'Dad');
  pause.resolve();
  const mum = await adding;
  assert.deepEqual(open().guests(plan).map(row => row.name).sort(), ['Dad', 'Mum']);
  await other.withdraw(plan, dad.ticket);
  host.sent(plan, mum);
  assert.deepEqual(open().guests(plan), [{...mum, prepared:true}]);
  host.sent(plan, mum, true);
  assert.equal(open().guests(plan)[0].sent, true);
});

test('retrying after a lost acknowledgement or reload reuses the same registered guest ticket', async () => {
  const {open, state, changes} = hostTabs();
  const host = open(), plan = await signPlan(me, 'Family lunch', at, true);
  host.planned(plan);
  const pending = gate(), submitted = gate();
  state.receipt = pending; state.submitted = submitted;
  const add = host.add(plan, 'Mum');
  await submitted.promise;
  pending.reject(Error('Connection lost'));
  await assert.rejects(add, /Connection lost/);
  await open().add(plan, 'Mum');
  assert.equal(open().guests(plan).length, 1);
  assert.equal(changes.length, 2);
  assert.equal(changes[0].add, changes[1].add);
});

test('a different room stays private and overlapping candidate plans require the host to choose', async () => {
  const {open, state} = hostTabs();
  const host = open(), first = await signPlan(me, 'Family lunch', at, true), second = await signPlan(me, 'Family lunch', at + 1000, true);
  host.planned(first);
  await host.add(first, 'Mum');
  state.host = {roomId:'first', hostToken:'private', title:'Separate party'};
  assert.equal(await host.due(), undefined);
  state.host.title = ' FAMILY  LUNCH ';
  host.planned(second);
  await host.add(second, 'Dad');
  assert.equal(await host.due(), undefined);
  assert.deepEqual(state.linked, []);
  await host.letIn(first);
  assert.equal(await host.due(), undefined);
  state.host = {roomId:'other', hostToken:'private', title:'Different room'};
  assert.equal(await host.due(), undefined);
  assert.deepEqual(state.linked, [{id:first.id, roomId:'first'}]);
});

test('failed live-room update is retried on the heartbeat, including after removing the last guest', async () => {
  const {open, state} = hostTabs();
  const host = open(), plan = await signPlan(me, 'Family lunch', at, true);
  host.planned(plan);
  const guest = await host.add(plan, 'Mum');
  state.host = {roomId:'first', hostToken:'private', title:' family  LUNCH '};
  assert.deepEqual(await host.due(), plan);
  state.rejectBinding = true;
  await host.withdraw(plan, guest.ticket);
  state.rejectBinding = false;
  assert.deepEqual(await open().due(), plan);
  assert.equal(await host.due(), undefined);
  assert.equal(state.linked.length, 2);
});

async function invitationFixture(t, read) {
  const plan = await signPlan(me, 'Family lunch', Date.now() + 7 * 86_400_000, true);
  const ticket = newTicket(), {seal, sealProof} = await signGuest(me, plan.id, 1, {add:'0'.repeat(64)});
  const doc = new EventTarget();
  t.mock.method(globalThis, 'setInterval', () => 1);
  const oldDocument = globalThis.document;
  globalThis.document = doc;
  t.after(() => { if (oldDocument) globalThis.document = oldDocument; else delete globalThis.document; });
  const dialog = Object.assign(new EventTarget(), {open:false, showModal() { this.open = true; }, close() { this.open = false; this.dispatchEvent(new Event('close')); }});
  const parts = Object.fromEntries(['title','when','state','enter','calendar','google','form','name','yes','no','status','close']
    .map(key => [key, {removeAttribute(name) { delete this[name]; }}]));
  const joined = [];
  const page = createInvitationPage({...parts, dialog, origin, zone:() => 'Europe/London', nickname:() => 'Mum', download:() => {},
    join:(...args) => joined.push(args), request:async () => ({plan, seal, sealProof, roomId:await read()})});
  async function until(check) {
    for (let n = 0; n < 5000 && !check(); n++) await tick();
    assert.ok(check());
  }
  const open = () => page.open(new URL(invitationLink(origin, plan.id, ticket)).hash);
  return {open, parts, dialog, doc, until, plan, ticket, joined};
}

test('an invitation retries offline, discovers manual early admission and hides a withdrawn room while open', async t => {
  let roomId, gone = false, online = false;
  const {open, parts, doc, until, plan, dialog} = await invitationFixture(t, () => {
    if (!online) throw Error('Offline');
    if (gone) throw Object.assign(Error('Withdrawn'), {code:'invitation-gone'});
    return roomId;
  });
  open();
  await until(() => parts.state.textContent === invitationCopy.unreachable);
  online = true; doc.dispatchEvent(new Event('visibilitychange'));
  await until(() => parts.title.textContent === plan.title);
  assert.equal(parts.enter.hidden, true);
  roomId = 'early'; doc.dispatchEvent(new Event('visibilitychange'));
  await until(() => parts.enter.hidden === false);
  gone = true; doc.dispatchEvent(new Event('visibilitychange'));
  await until(() => parts.state.textContent === invitationCopy.gone);
  assert.equal(parts.enter.hidden, true);
  assert.equal(parts.enter.onclick, null);
  assert.equal(parts.google.href, undefined);
  dialog.close();
});


test('Come in confirms the current door before joining, even with an older poll outstanding', async t => {
  const old = gate(), started = gate();
  let look = () => 'room';
  const {open, parts, doc, until, dialog, ticket, joined} = await invitationFixture(t, () => look());
  open();
  await until(() => parts.enter.hidden === false);
  look = () => { started.resolve(); return old.promise; };
  doc.dispatchEvent(new Event('visibilitychange'));
  await started.promise;

  look = () => { throw Object.assign(Error('Withdrawn'), {code:'invitation-gone'}); };
  parts.enter.onclick();
  await until(() => parts.state.textContent === invitationCopy.gone);
  old.resolve('room');
  await tick();
  assert.deepEqual(joined, []);
  assert.equal(dialog.open, true);
  assert.equal(parts.enter.hidden, true);

  dialog.close();
  look = () => 'another';
  open();
  await until(() => parts.enter.hidden === false);
  const confirmed = gate();
  look = () => confirmed.promise;
  parts.enter.onclick();
  assert.deepEqual(joined, []);
  confirmed.resolve('another');
  await until(() => joined.length === 1);
  assert.deepEqual(joined, [['another', ticket]]);
  assert.equal(dialog.open, false);
});

import assert from 'node:assert/strict';
import {generateKeyPairSync, sign} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {build} from 'esbuild';
import {IDBFactory} from 'fake-indexeddb';
import {makeRoomDirectory, planWords, unplanWords, PLAN_LIMITS} from '../infra/room-directory.mjs';

async function load(file) {
  const {outputFiles} = await build({entryPoints:[fileURLToPath(new URL('../src/' + file, import.meta.url))], bundle:true, format:'esm', write:false});
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
}
const {instantOf, fieldTime, sayWhen, isTimeZone, timeZones} = await load('local-time.ts');
const {createPersonStore} = await load('person-store.ts');
const {signPlan, provedPlan, signUnplan, cleanPlanTitle} = await load('room-plan.ts');
const {createHomePlans, plansCopy} = await load('home-plans.ts');
const {createTimeZoneView, timeZoneCopy} = await load('time-zone-view.ts');

const HOUR = 3_600_000, DAY = 24 * HOUR;
function coordinator(start = Date.UTC(2026, 10, 28, 12)) {
  const rows = new Map();
  const planNotes = {get:async key => rows.get(key) ?? null, transact:async operations => {
    if (operations.some(op => rows.get(op.key)?.version !== op.expected)) return false;
    for (const {key, expected, check, data, expiresAtMs} of operations) {
      if (!check) rows.set(key, {version:(expected ?? 0) + 1, data:structuredClone(data), expiresAtMs});
    }
    return true;
  }};
  const clock = {now:start};
  const directory = makeRoomDirectory({planNotes, list:async () => [], read:async () => null, mutate:async () => {}, directSecret:'s'.repeat(32), now:() => clock.now});
  return {directory, clock, rows, plans:async () => (await directory('GET')).data.plans};
}
function nodePerson() {
  const {publicKey, privateKey} = generateKeyPairSync('ed25519');
  const person = publicKey.export({format:'der', type:'spki'}).subarray(12).toString('base64url');
  return {person, plan(id, atMs, title = 'Film night', host = 'Ada') {
    const plan = {id:id.repeat(16), person, host, title, atMs};
    return {...plan, proof:sign(null, Buffer.from(planWords(plan)), privateKey).toString('base64url')};
  }, unplan(id) {
    const body = {action:'unplan', id:id.repeat(16), person};
    return {...body, proof:sign(null, Buffer.from(unplanWords(body)), privateKey).toString('base64url')};
  }};
}

test('a time typed in one zone is the same instant for a reader in another', () => {
  const at = instantOf('2026-12-05T19:30', 'Europe/London');
  assert.equal(new Date(at).toISOString(), '2026-12-05T19:30:00.000Z');
  assert.equal(new Date(instantOf('2026-07-01T19:30', 'Europe/London')).toISOString(), '2026-07-01T18:30:00.000Z', 'summer time is allowed for');
  assert.equal(fieldTime(at, 'Asia/Tokyo'), '2026-12-06T04:30');
  assert.equal(sayWhen(at, 'America/New_York', 'en-GB'), 'Sat 5 Dec, 14:30 GMT-5');
  assert.equal(sayWhen(at, 'Asia/Kolkata', 'en-GB'), 'Sun 6 Dec, 01:00 GMT+5:30');
  assert.equal(instantOf(fieldTime(at, 'Pacific/Kiritimati'), 'Pacific/Kiritimati'), at);
});

test('clock changes and impossible dates are handled plainly', () => {
  assert.equal(instantOf('2027-03-28T01:30', 'Europe/London'), undefined, 'the clocks skip this time');
  assert.equal(new Date(instantOf('2026-10-25T01:30', 'Europe/London')).toISOString(), '2026-10-25T00:30:00.000Z', 'a time that happens twice is the first of the two');
  assert.equal(instantOf('2026-02-30T10:00', 'UTC'), undefined);
  assert.equal(instantOf('tomorrow', 'UTC'), undefined);
  assert.equal(instantOf('2026-12-05T19:30', 'Mars/Olympus'), undefined);
  assert.equal(isTimeZone('Europe/London'), true);
  assert.equal(isTimeZone(''), false);
  assert(timeZones().includes('UTC') && timeZones().includes('Asia/Tokyo'));
});

test('the time zone is part of the person and outlives a new nickname', async () => {
  const factory = new IDBFactory();
  const store = createPersonStore({factory});
  const first = await store.load();
  assert.equal(first.timeZone, undefined, 'until chosen, times follow the device');
  assert.equal((await store.setTimeZone('Asia/Kolkata')).timeZone, 'Asia/Kolkata');
  assert.equal((await store.rename('Ada')).timeZone, 'Asia/Kolkata');
  const again = await createPersonStore({factory}).load();
  assert.equal(again.timeZone, 'Asia/Kolkata');
  assert.equal(again.publicKey, first.publicKey, 'the key is untouched');
  assert.equal(again.nickname, 'Ada');
  assert.equal((await store.setTimeZone('Nowhere/Much')).timeZone, undefined, 'an unknown zone goes back to the device');
  assert.equal((await createPersonStore({factory}).load()).timeZone, undefined);
  assert.equal((await createPersonStore({factory:null}).setTimeZone('Asia/Tokyo')).timeZone, 'Asia/Tokyo', 'without storage it lasts for the visit');
});

test('under People the zone starts as the device and a choice is saved', async () => {
  const options = [];
  globalThis.document = {createElement:() => ({})};
  const select = {value:'', replaceChildren(...nodes) { options.push(...nodes); }};
  const saved = [];
  let changes = 0;
  const store = {load:async () => ({nickname:'Ada'}), setTimeZone:async zone => { saved.push(zone); return {nickname:'Ada', ...(zone ? {timeZone:zone} : {})}; }};
  const view = createTimeZoneView({store, select, changed:() => changes++});
  await new Promise(resolve => setImmediate(resolve));
  const device = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  assert.equal(view.zone(), device);
  assert.equal(options[0].value, '');
  assert.equal(options[0].textContent, timeZoneCopy.device(device));
  assert(options.some(option => option.value === 'America/New_York' && option.textContent === 'America/New York'));
  select.value = 'America/New_York';
  select.onchange();
  assert.equal(view.zone(), 'America/New_York', 'times change at once');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(saved, ['America/New_York']);
  select.value = '';
  select.onchange();
  assert.equal(view.zone(), device);
  assert(changes >= 3);
  delete globalThis.document;
});

test('a plan is signed by its person and nobody can alter or borrow it', async () => {
  const store = createPersonStore({factory:new IDBFactory()});
  await store.load();
  const ada = await store.rename('Ada');
  const at = Date.UTC(2026, 11, 5, 19, 30);
  const plan = await signPlan(ada, '  Film   night ', at);
  assert.equal(plan.title, 'Film night');
  assert.equal(plan.host, 'Ada');
  assert.equal(plan.person, ada.publicKey);
  assert.equal(await provedPlan(plan), true);
  for (const change of [{title:'Other'}, {host:'Bo'}, {atMs:at + 60_000}, {id:'x'.repeat(16)}])
    assert.equal(await provedPlan({...plan, ...change}), false, 'changed ' + Object.keys(change));
  const bo = await createPersonStore({factory:new IDBFactory()}).rename('Bo');
  assert.equal(await provedPlan({...plan, person:bo.publicKey}), false);
  assert.equal(await signPlan({...ada, nickname:''}, 'Film night', at), undefined, 'a nickname is needed');
  assert.equal(await signPlan(ada, 'see https://example.com', at), undefined, 'no links');
  assert.equal(cleanPlanTitle('a'.repeat(200)).length, 80);
  // The coordinator accepts exactly what the browser signed.
  const home = coordinator();
  assert.deepEqual((await home.directory('POST', {action:'plan', plan})).data, {saved:true});
  assert.deepEqual(await home.plans(), [plan]);
  assert.deepEqual((await home.directory('POST', {action:'unplan', ...await signUnplan(ada, plan.id)})).data, {saved:true});
  assert.deepEqual(await home.plans(), []);
  assert.equal((await home.directory('POST', {action:'plan', plan:{...plan, title:'Other'}})).status, 400);
});

test('the coordinator keeps three plans a person, drops them a day after their time and takes nothing unsigned', async () => {
  const home = coordinator(), ada = nodePerson(), bo = nodePerson(), soon = home.clock.now + HOUR;
  const post = plan => home.directory('POST', {action:'plan', plan});
  for (const id of 'abc') assert.equal((await post(ada.plan(id, soon + id.charCodeAt(0)))).status, 200);
  assert.match((await post(ada.plan('d', soon))).data.error, /three rooms/);
  assert.equal((await post(ada.plan('a', soon + DAY, 'Moved'))).status, 200, 'the same plan can be changed');
  assert.equal((await post(bo.plan('a', soon))).status, 200, 'another person has their own three');
  assert.deepEqual((await home.plans()).map(plan => plan.title), ['Film night', 'Film night', 'Film night', 'Moved'], 'soonest first');
  assert.match((await post({...bo.plan('e', soon), person:ada.person})).data.error, /Invalid plan/, 'a plan cannot be put under someone else');
  assert.match((await post(bo.plan('f', home.clock.now - 2 * HOUR))).data.error, /sixty days/);
  assert.match((await post(bo.plan('g', home.clock.now + PLAN_LIMITS.aheadMs + HOUR))).data.error, /sixty days/);
  assert.equal((await post(bo.plan('h', soon, 'join at www.example.com'))).status, 400);
  assert.equal((await post({...bo.plan('i', soon), extra:'kept?'})).status, 200);
  assert.equal(Object.hasOwn((await home.plans()).find(plan => plan.id === 'i'.repeat(16)), 'extra'), false, 'only the signed fields are published');
  assert.equal((await home.directory('POST', {...bo.unplan('a'), person:ada.person})).status, 400, 'only its person takes a plan down');
  assert.equal((await home.directory('POST', bo.unplan('a'))).status, 200);
  assert.equal((await home.plans()).filter(plan => plan.person === bo.person).length, 1);
  home.clock.now = soon + DAY + HOUR;
  assert.deepEqual((await home.plans()).map(plan => plan.title), ['Moved'], 'a plan goes a day after its time');
  home.clock.now += 2 * DAY;
  assert.deepEqual(await home.plans(), []);
  const none = makeRoomDirectory({list:async () => [], read:async () => null, mutate:async () => {}, directSecret:'s'.repeat(32)});
  assert.equal(Object.hasOwn((await none('GET')).data, 'plans'), false, 'a coordinator that keeps no plans says nothing of them');
  assert.equal((await none('POST', {action:'plan', plan:ada.plan('a', soon)})).status, 400);
});

test('a withdrawal remains effective through the last accepted time for earlier signed submissions', async () => {
  const home = coordinator(), ada = nodePerson(), bo = nodePerson();
  const soon = home.clock.now + HOUR;
  const original = ada.plan('a', home.clock.now + PLAN_LIMITS.aheadMs, 'Far ahead');
  const moved = ada.plan('a', soon, 'Moved earlier');
  const post = plan => home.directory('POST', {action:'plan', plan});
  assert.equal((await post(original)).status, 200);
  const version = home.rows.get('PLANS').version;
  assert.equal((await post(original)).status, 200);
  assert.equal(home.rows.get('PLANS').version, version, 'a duplicate plan needs no write');
  assert.equal((await post(moved)).status, 200);
  const cancel = () => home.directory('POST', ada.unplan('a'));
  const [withdrawn] = await Promise.all([cancel(), post(ada.plan('a', soon + HOUR, 'Moved again'))]);
  assert.equal(withdrawn.status, 200);
  assert.deepEqual(await home.plans(), []);
  const cancelled = home.rows.get('PLANS');
  const [[, marker]] = [...home.rows].filter(([key]) => key.startsWith('PLAN-WITHDRAWN#'));
  assert.equal(marker.expiresAtMs, original.atMs + DAY);
  assert.equal(marker.data.untilMs, marker.expiresAtMs);
  assert.deepEqual(cancelled.data, {plans:[]}, 'withdrawals never occupy the public record');
  assert.equal((await cancel()).status, 200);
  assert.equal(home.rows.get('PLANS').version, cancelled.version, 'taking a plan down twice needs one write');
  assert.match((await post(moved)).data.error, /taken down/);
  home.clock.now += 2 * DAY;
  assert.match((await post(original)).data.error, /taken down/, 'moving a plan earlier did not shorten withdrawal of the old version');
  assert.equal((await post(bo.plan('a', home.clock.now + HOUR))).status, 200, 'the same ID from someone else is independent');
  assert.deepEqual((await home.plans()).map(plan => [plan.person, plan.id]), [[bo.person, original.id]]);
  home.clock.now = marker.expiresAtMs;
  assert.match((await post(original)).data.error, /sixty days/, 'the signed time independently disallows the retry after expiry');
});

test('prior withdrawals do not use the active plan quota', async () => {
  const home = coordinator(), ada = nodePerson();
  const at = home.clock.now + HOUR;
  for (let index = 0; index < PLAN_LIMITS.all * 5; index++) {
    home.rows.set('PLAN-WITHDRAWN#'+index, {version:1, data:{untilMs:at}, expiresAtMs:at});
  }
  const plan = ada.plan('a', at);
  assert.equal((await home.directory('POST', {action:'plan', plan})).status, 200);
  assert.deepEqual(await home.plans(), [plan]);
});

class Node {
  constructor(tag = 'div') { this.tagName = tag; this.children = []; this.attributes = {}; this.textContent = ''; this.hidden = false; this.value = ''; }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener() {}
}
async function home(zone, extra = {}) {
  globalThis.document = {createElement:tag => new Node(tag)};
  const store = createPersonStore({factory:new IDBFactory()});
  await store.load();
  const me = await store.rename(extra.nickname ?? 'Me');
  const saved = new Map(), sent = [];
  const parts = Object.fromEntries(['section', 'list', 'planner', 'form', 'title', 'when', 'zoneNote', 'status'].map(name => [name, new Node()]));
  if (extra.invites) Object.assign(parts, {onHome:Object.assign(new Node('input'), {checked:true}), note:new Node('p'), submit:new Node('button')});
  const clock = {now:Date.UTC(2026, 10, 28, 12)};
  let refreshed = 0;
  const plans = createHomePlans({...parts, request:async body => { sent.push(body); if (extra.wait) await extra.wait; if (extra.fail) throw Error(extra.fail); return {saved:true}; },
    person:() => store.load(), zone:() => zone.name, follows:extra.follows, invites:extra.invites, now:() => clock.now, refresh:() => refreshed++,
    storage:extra.storage ?? {getItem:key => saved.get(key) ?? null, setItem:(key, value) => saved.set(key, value)}});
  return {plans, parts, me, sent, saved, clock, refreshed:() => refreshed};
}

test('Home shows planned rooms in the reader\'s own time and a reminder kept in this browser', async () => {
  const zone = {name:'America/New_York'};
  const ada = await createPersonStore({factory:new IDBFactory()}).rename('Ada');
  const eve = await createPersonStore({factory:new IDBFactory()}).rename('Eve');
  const view = await home(zone, {follows:{has:(list, key) => list === 'blocked' && key === eve.publicKey}});
  const at = Date.UTC(2026, 11, 5, 19, 30);
  const plan = await signPlan(ada, 'Film night', at), forged = {...await signPlan(ada, 'Real', at), title:'Forged'};
  await view.plans.show(undefined);
  assert.equal(view.parts.planner.hidden, true, 'planning stays out of sight until the coordinator keeps plans');
  await view.plans.show([plan, forged, await signPlan(eve, 'Blocked person', at), {junk:true}]);
  assert.equal(view.parts.planner.hidden, false);
  assert.equal(view.parts.section.hidden, false);
  assert.equal(view.parts.list.children.length, 1, 'forged plans and plans from blocked people are left out');
  const card = () => view.parts.list.children[0];
  const [title, badge, when, button, note] = card().children;
  assert.equal(title.textContent, 'Film night');
  assert.equal(badge.textContent, 'Planned');
  assert.equal(when.textContent, 'Hosted by Ada · ' + sayWhen(at, 'America/New_York'));
  assert.match(when.textContent, /14:30|2:30/);
  assert.equal(button.textContent, plansCopy.remind);
  assert.equal(button.attributes['aria-pressed'], 'false');
  assert.equal(note.textContent, '');
  assert.equal(view.plans.reminded(ada.publicKey, 'Film night'), false);
  button.onclick();
  assert.equal(card().children[3].textContent, plansCopy.reminding);
  assert.equal(card().children[3].attributes['aria-pressed'], 'true');
  assert.equal(card().children[4].textContent, plansCopy.remindHow);
  assert.equal(view.refreshed(), 1);
  assert.equal(view.plans.reminded(ada.publicKey, 'Film night'), false, 'not before its time');
  view.clock.now = at - 20 * 60_000;
  assert.equal(view.plans.reminded(ada.publicKey, 'Film night'), true, 'from half an hour before');
  assert.equal(view.plans.reminded(eve.publicKey, 'Film night'), false);
  view.clock.now = at + DAY + 1;
  assert.equal(view.plans.reminded(ada.publicKey, 'Film night'), false);
  assert.match(view.saved.get('same-end-reminders'), new RegExp(plan.id), 'the reminder is in this browser only');
  assert.deepEqual(view.sent, [], 'nothing about a reminder is sent');
  zone.name = 'Asia/Kolkata';
  view.plans.redraw();
  assert.match(card().children[2].textContent, /01:00|1:00/, 'a new time zone redraws the times');
  card().children[3].onclick();
  assert.equal(card().children[3].textContent, plansCopy.remind);
  delete globalThis.document;
});

test('an unchecked Home choice stays private across a coordinator change', async () => {
  const view = await home({name:'Europe/London'}, {invites:{own:() => []}});
  const stranger = await createPersonStore({factory:new IDBFactory()}).rename('Guest');
  const privatePlan = await signPlan(stranger, 'Family party', view.clock.now + HOUR, true);
  await view.plans.show([privatePlan], true);
  assert.equal(view.parts.list.children.length, 0, 'an invited-only card must never appear from the public list');

  view.parts.onHome.checked = false;
  view.parts.title.value = 'Family party';
  view.parts.when.value = '2026-11-28T19:00';
  await view.plans.show([], false);
  await view.parts.form.onsubmit({});
  assert.deepEqual(view.sent, []);
  assert.equal(view.parts.status.textContent, plansCopy.invitesUnavailable);

  view.parts.onHome.checked = true;
  await view.parts.form.onsubmit({});
  assert.equal(view.sent.length, 1);
  assert.equal(view.sent[0].plan.invited, undefined, 'only an explicit switch publishes the plan');
  delete globalThis.document;
});

test('planning a room uses the planner\'s time zone and their own plan can be taken down', async () => {
  const zone = {name:'Europe/London'};
  const view = await home(zone);
  await view.plans.show([]);
  assert.equal(view.parts.zoneNote.textContent, plansCopy.zone('Europe/London'));
  const submit = () => view.parts.form.onsubmit({preventDefault() {}});
  view.parts.title.value = '';
  await submit();
  assert.equal(view.parts.status.textContent, plansCopy.title);
  view.parts.title.value = 'Quiz';
  await submit();
  assert.equal(view.parts.status.textContent, plansCopy.when);
  view.parts.when.value = '2026-11-27T10:00';
  await submit();
  assert.equal(view.parts.status.textContent, plansCopy.past);
  view.parts.when.value = '2027-03-28T01:30';
  await submit();
  assert.equal(view.parts.status.textContent, plansCopy.skipped);
  view.parts.when.value = '2027-06-01T10:00';
  await submit();
  assert.equal(view.parts.status.textContent, plansCopy.far);
  view.parts.when.value = '2026-12-05T19:30';
  await submit();
  assert.equal(view.parts.status.textContent, plansCopy.saved);
  assert.equal(view.sent.length, 1);
  const {plan} = view.sent[0];
  assert.equal(view.sent[0].action, 'plan');
  assert.equal(plan.atMs, Date.UTC(2026, 11, 5, 19, 30));
  assert.equal(plan.host, 'Me');
  assert.equal(await provedPlan(plan), true);
  assert.equal(view.parts.title.value, '');
  await view.plans.show([plan]);
  const [, , when, button] = view.parts.list.children[0].children;
  assert.match(when.textContent, /^Your room · /);
  assert.equal(button.textContent, plansCopy.takeDown);
  button.onclick();
  for (let waited = 0; view.sent.length < 2 && waited < 200; waited++) await new Promise(resolve => setTimeout(resolve, 5));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(view.sent[1].action, 'unplan');
  assert.equal(view.sent[1].id, plan.id);
  assert.equal(view.parts.list.children.length, 0);
  assert.equal(view.parts.status.textContent, plansCopy.removed);
  delete globalThis.document;
});

test('someone without a nickname is asked for one before planning', async () => {
  const view = await home({name:'UTC'}, {nickname:''});
  await view.plans.show([]);
  view.parts.title.value = 'Quiz';
  view.parts.when.value = '2026-12-05T19:30';
  await view.parts.form.onsubmit({preventDefault() {}});
  assert.equal(view.parts.status.textContent, plansCopy.nickname);
  assert.deepEqual(view.sent, []);
  delete globalThis.document;
});

test('a previously verified proof cannot authenticate changed plan fields', async () => {
  const view = await home({name:'UTC'});
  const ada = await createPersonStore({factory:new IDBFactory()}).rename('Ada');
  const plan = await signPlan(ada, 'Real', Date.UTC(2026, 11, 5));
  await view.plans.show([plan]);
  assert.equal(view.parts.list.children.length, 1);
  await view.plans.show([{...plan, title:'Forged'}]);
  assert.equal(view.parts.list.children.length, 0);
  delete globalThis.document;
});

test('concurrent plan requests respect the per-person limit', async () => {
  const home = coordinator(), ada = nodePerson(), at = home.clock.now + HOUR;
  const replies = await Promise.all([..."abcd"].map(id => home.directory('POST', {action:'plan', plan:ada.plan(id, at)})));
  assert.equal(replies.filter(reply => reply.status === 200).length, 3);
  assert.equal((await home.plans()).length, 3);
});

test('a late initial zone load and rapid changes cannot override the latest selection', async () => {
  globalThis.document = {createElement:() => ({})};
  let resolveLoad, releaseFirst;
  const load = new Promise(resolve => { resolveLoad = resolve; });
  const first = new Promise(resolve => { releaseFirst = resolve; });
  const saved = [];
  const select = {value:'', replaceChildren() {}};
  const view = createTimeZoneView({select, store:{load:() => load, setTimeZone:async zone => {
    saved.push(zone);
    if (saved.length === 1) await first;
    return {nickname:'Ada', timeZone:zone};
  }}});
  select.value = 'Europe/London'; select.onchange();
  select.value = 'Asia/Tokyo'; select.onchange();
  resolveLoad({nickname:'Ada', timeZone:'America/New_York'});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(view.zone(), 'Asia/Tokyo');
  releaseFirst();
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(saved, ['Europe/London', 'Asia/Tokyo']);
  assert.equal(view.zone(), 'Asia/Tokyo');
  assert.equal(select.value, 'Asia/Tokyo');
  delete globalThis.document;
});


test('reminders remain usable for this visit when browser storage fails', async () => {
  const storage = {getItem:() => null, setItem:() => { throw Error('unavailable'); }};
  const view = await home({name:'UTC'}, {storage});
  const ada = await createPersonStore({factory:new IDBFactory()}).rename('Ada');
  const plan = await signPlan(ada, 'Film', view.clock.now + 10 * 60_000);
  await view.plans.show([plan]);
  view.parts.list.children[0].children[3].onclick();
  assert.equal(view.plans.reminded(ada.publicKey, 'Film'), true);
  await view.plans.show([plan]);
  assert.equal(view.parts.list.children[0].children[3].textContent, plansCopy.reminding);
  view.parts.list.children[0].children[3].onclick();
  assert.equal(view.plans.reminded(ada.publicKey, 'Film'), false);
  delete globalThis.document;
});

test('repeated submission while saving creates only one plan', async () => {
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  const view = await home({name:'UTC'}, {wait});
  await view.plans.show([]);
  view.parts.title.value = 'Quiz';
  view.parts.when.value = '2026-12-05T19:30';
  const event = {preventDefault() {}};
  const first = view.parts.form.onsubmit(event);
  view.parts.form.onsubmit(event);
  while (!view.sent.length) await new Promise(resolve => setImmediate(resolve));
  assert.equal(view.sent.length, 1);
  release();
  await first;
  delete globalThis.document;
});


test('a reminder matches the verified plan title and stops when the plan disappears', async () => {
  const view = await home({name:'UTC'});
  const ada = await createPersonStore({factory:new IDBFactory()}).rename('Ada');
  const plan = await signPlan(ada, 'Film night', view.clock.now + 10 * 60_000);
  await view.plans.show([plan]);
  view.parts.list.children[0].children[3].onclick();
  assert.equal(view.plans.reminded(ada.publicKey, '  FILM   night '), true);
  assert.equal(view.plans.reminded(ada.publicKey, 'Other room'), false);
  assert.equal(view.plans.reminded('other owner', 'Film night'), false);
  await view.plans.show([]);
  assert.equal(view.plans.reminded(ada.publicKey, 'Film night'), false);
  delete globalThis.document;
});

// The listing checks here predate ADR-127 and run with every room unlocked. checks/private-rooms.test.mjs covers the undertakings.
import {roomPolicyForChecks} from '../infra/room-directory.mjs';
roomPolicyForChecks({required:false});
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {build} from 'esbuild';
import {makeSiteSafety, REPORT_LIMITS} from '../infra/site-safety.mjs';
import {makeReportAlert, reportEmail, siteCompany, siteContact} from '../infra/report-alert.mjs';
import {makeRoomDirectory} from '../infra/room-directory.mjs';

async function load(file) {
  const {outputFiles} = await build({entryPoints:[fileURLToPath(new URL('../src/' + file, import.meta.url))], bundle:true, format:'esm', write:false});
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
}
const {createReporter, postReference, reportCopy, REPORT_REASONS} = await load('report.ts');
const {createOwnerPage, ownerCopy} = await load('owner-page.ts');
const {companyLine} = await load('site-pages.ts');

const ownerKey = 'O'.repeat(43), roomA = 'room-aaaaaaaaaaaaaaaaaa', person = 'p'.repeat(42) + 'A';
function site(options = {}) {
  const rows = new Map(), clock = {now:1_800_000_000_000}, alerts = [];
  const notes = {get:async key => rows.get(key) ?? null, transact:async operations => {
    if (options.rejectTransaction?.(operations) || operations.some(op => rows.get(op.key)?.version !== op.expected)) return false;
    for (const op of operations) {
      if (op.remove) rows.delete(op.key);
      else if (!op.check) rows.set(op.key, {version:(op.expected ?? 0) + 1, data:structuredClone(op.data), until:op.expiresAtMs});
    }
    return true;
  }};
  const rooms = new Map([[roomA, {roomId:roomA, listing:{listed:true, title:'Film night', host:'Ada', person}}]]);
  const safety = makeSiteSafety({notes, now:() => clock.now, ownerKey, read:async id => rooms.get(id) ?? null,
    alert:options.alert === false ? undefined : async detail => { alerts.push(detail); if (options.alertFails) throw Error('SES down'); }});
  return {safety, rows, clock, alerts, rooms, notes};
}
const asOwner = (safety, action, fields = {}) => safety.owner({action, ownerKey, ...fields}).then(reply => reply.data);

test('a report records the room, the person and the reason, and never who sent it', async () => {
  const {safety, rows, alerts} = site();
  assert.deepEqual((await safety.report({action:'report', kind:'person', reason:'threat', roomId:roomA, person, name:' Eve ', note:' Kept shouting at people ', reporter:'unrequested reporter metadata', content:'unrequested content', post:'unrequested-reference'})).data, {sent:true});
  const [entry] = rows.get('REPORTS').data.reports;
  const {data:kept, until} = rows.get('REPORT#' + entry.id);
  assert.equal(until, kept.at + REPORT_LIMITS.keptMs);
  assert.deepEqual(Object.keys(entry).sort(), ['at', 'group', 'id', 'roomless']);
  assert.deepEqual({...kept, id:'', at:0}, {id:'', at:0, kind:'person', reason:'threat', roomId:roomA, title:'Film night', host:'Ada', owner:person, person, name:'Eve', note:'Kept shouting at people'});
  assert.deepEqual(alerts, [{reason:'threat'}], 'the alert carries the reason and nothing else');
  await safety.report({action:'report', kind:'post', reason:'sexual', roomId:roomA, post:'text.20:14'});
  assert.equal(alerts.length, 1, 'a second report within ten minutes sends no second email');
  await safety.report({action:'report', kind:'person', reason:'other', person}), 'a person can be reported with no room to name';
  assert.equal(rows.get('REPORTS').data.reports.length, 3);
  for (let more = 1; more < REPORT_LIMITS.roomless; more++) await safety.report({action:'report', kind:'person', reason:'other', person:String(more).padStart(2, '0') + 'x'.repeat(41)});
  await assert.rejects(safety.report({action:'report', kind:'person', reason:'other', person:'z'.repeat(43)}), /already with the site owner/, 'reports that name no room are few');
});

test('a report that is malformed, or for a room that is not there, is refused', async () => {
  const {safety} = site();
  const bad = [{kind:'room', reason:'spite', roomId:roomA}, {kind:'thing', reason:'other', roomId:roomA}, {kind:'room', reason:'other'},
    {kind:'room', reason:'other', roomId:roomA, note:'x'.repeat(301)}, {kind:'room', reason:'other', roomId:roomA, note:'line\nbreak'},
    {kind:'post', reason:'other', roomId:roomA}, {kind:'post', reason:'other', roomId:roomA, post:'<script>'}, {kind:'person', reason:'other', roomId:roomA},
    {kind:'person', reason:'other', roomId:roomA, person:'short'}, {kind:'room', reason:'other', roomId:'../etc'}];
  bad.push({kind:'person', reason:'other', name:'  '});
  for (const body of bad) await assert.rejects(safety.report({action:'report', ...body}), /Choose a reason/, JSON.stringify(body).slice(0, 60));
  await assert.rejects(safety.report({action:'report', kind:'room', reason:'other', roomId:'room-zzzzzzzzzzzzzzzzzz'}), /no longer here/);
});

test('reports are bounded for each room, lapse after thirty days, and a failed email loses nothing', async () => {
  const {safety, rows, clock, alerts} = site({alertFails:true});
  for (let sent = 0; sent < REPORT_LIMITS.perRoom; sent++) await safety.report({action:'report', kind:'room', reason:'other', roomId:roomA});
  await assert.rejects(safety.report({action:'report', kind:'room', reason:'other', roomId:roomA}), /already with the site owner/);
  assert.equal(alerts.length, 1);
  assert.equal(rows.get('REPORTS').data.reports.length, REPORT_LIMITS.perRoom, 'the email failing does not lose a report');
  const oldExpiry = rows.get('REPORT#' + rows.get('REPORTS').data.reports[0].id).until;
  clock.now += 100;
  await safety.report({action:'report', kind:'person', reason:'other', person});
  const recent = rows.get('REPORTS').data.reports.at(-1);
  assert.equal(rows.get('REPORT#' + recent.id).until, oldExpiry + 100, 'a later submission has its own TTL');
  clock.now = oldExpiry;
  assert.deepEqual((await asOwner(safety, 'owner-reports')).reports.map(row => row.id), [recent.id]);
  clock.now += REPORT_LIMITS.alertEveryMs + 1;
  clock.now += REPORT_LIMITS.keptMs;
  assert.deepEqual((await asOwner(safety, 'owner-reports')).reports, [], 'after thirty days they are no longer shown');
  await safety.report({action:'report', kind:'room', reason:'child', roomId:roomA});
  assert.equal(rows.get('REPORTS').data.reports.length, 1, 'expired entries are dropped from the capacity index');
  assert.deepEqual(alerts.at(-1), {reason:'child'});
});

test('only a committed cooldown reservation can send an alert', async () => {
  const rejected = site({rejectTransaction:ops => ops.some(op => op.key === 'REPORT-ALERT')});
  await rejected.safety.report({kind:'room', reason:'child', roomId:roomA});
  assert.equal(rejected.alerts.length, 0);
  assert.equal((await asOwner(rejected.safety, 'owner-reports')).reports.length, 1);
  const {safety, notes, rooms, alerts} = site();
  const other = makeSiteSafety({notes, read:async id => rooms.get(id), alert:async detail => alerts.push(detail), now:() => 1_800_000_000_000});
  await Promise.all([safety, other].map(coordinator => coordinator.report({kind:'room', reason:'other', roomId:roomA})));
  assert.deepEqual(alerts, [{reason:'other'}]);
  assert.equal((await asOwner(safety, 'owner-reports')).reports.length, 2);
});

test('a delayed switch read cannot roll back a completed owner change', async () => {
  const {safety, notes, clock} = site();
  const get = notes.get;
  let finish;
  notes.get = async key => {
    const value = await get(key);
    if (key === 'SITE' && !finish) await new Promise(resolve => { finish = resolve; });
    return value;
  };
  const pending = safety.state();
  await new Promise(resolve => setImmediate(resolve));
  await asOwner(safety, 'owner-room', {roomId:roomA, off:true, closed:true});
  finish();
  assert.equal(safety.roomClosed(await pending, roomA), true);
  assert.equal(safety.roomClosed(await safety.state(), roomA), true);
  notes.get = async () => { throw Error('store unavailable'); };
  clock.now += 15_001;
  await assert.rejects(safety.state(), /store unavailable/);
  await assert.rejects(safety.closed(roomA), /store unavailable/);
});

test('only the site owner\'s key opens the switch', async () => {
  const {safety} = site();
  for (const key of ['', 'O'.repeat(42), 'P'.repeat(43), undefined, 5]) await assert.rejects(safety.owner({action:'owner-reports', ownerKey:key}), /not the site owner/);
  assert.equal(makeSiteSafety({notes:{}, ownerKey:'short'}).hasOwner, false, 'a short key turns the owner page off');
  await assert.rejects(makeSiteSafety({notes:{get:async () => null, put:async () => true}}).owner({action:'owner-reports', ownerKey}), /not the site owner/);
  assert.equal(makeSiteSafety({}), undefined, 'with nowhere to keep reports there is no reporting');
  assert.deepEqual(await asOwner(safety, 'owner-reports'), {reports:[], rooms:[], keys:[]});
  await assert.rejects(asOwner(safety, 'owner-anything'), /Invalid owner request/);
});

test('the switch holds a room off Home, closes it, refuses a key, and undoes each', async () => {
  const {safety, clock} = site();
  await safety.report({action:'report', kind:'room', reason:'illegal', roomId:roomA});
  const [report] = (await asOwner(safety, 'owner-reports')).reports;
  let state = await asOwner(safety, 'owner-room', {roomId:roomA, off:true, title:'Film night'});
  assert.deepEqual(state.rooms, [{roomId:roomA, at:clock.now, title:'Film night'}]);
  assert.equal(await safety.closed(roomA), false, 'off Home is not closed');
  state = await asOwner(safety, 'owner-room', {roomId:roomA, off:true, closed:true});
  assert.deepEqual(state.rooms, [{roomId:roomA, at:clock.now, closed:true, title:'Film night'}]);
  assert.equal(await safety.closed(roomA), true);
  state = await asOwner(safety, 'owner-key', {person, refused:true, name:'Eve'});
  assert.deepEqual(state.keys, [{person, at:clock.now, name:'Eve'}]);
  const now = await safety.state();
  assert.deepEqual([safety.roomOff(now, roomA), safety.roomClosed(now, roomA), safety.refused(now, person), safety.refused(now, 'q'.repeat(43))], [true, true, true, false]);
  state = await asOwner(safety, 'owner-dismiss', {id:report.id});
  assert.deepEqual(state.reports, []);
  state = await asOwner(safety, 'owner-room', {roomId:roomA, off:false});
  state = await asOwner(safety, 'owner-key', {person, refused:false});
  assert.deepEqual([state.rooms, state.keys], [[], []]);
  assert.equal(await safety.closed(roomA), false);
  for (const bad of [{action:'owner-room', roomId:'x', off:true}, {action:'owner-room', roomId:roomA}, {action:'owner-key', person:'short', refused:true}, {action:'owner-key', person}])
    await assert.rejects(safety.owner({ownerKey, ...bad}), /Invalid owner request/);
});

test('the directory obeys the switch: nothing held off or refused reaches Home, and a closed room does nothing', async () => {
  const {safety, rooms, notes} = site();
  const live = {roomId:roomA, started:true, expiresAtMs:Infinity, members:{h:{role:'host', ready:true}}, listing:{listed:true, title:'Film night', description:'', host:'Ada', person}};
  rooms.set(roomA, live);
  const directory = makeRoomDirectory({safety, notes, planNotes:undefined, list:async () => [live], read:async id => rooms.get(id) ?? null,
    mutate:async (id, apply) => apply(rooms.get(id)), hostAuthorised:(room, token) => token === 'host', viewerAuthorised:() => false, directSecret:'s'.repeat(32), now:() => 1_800_000_000_000});
  const titles = async () => (await directory('GET')).data.rooms.map(room => room.title);
  assert.equal((await directory('GET')).data.report, 1, 'the coordinator says it takes reports');
  assert.deepEqual(await titles(), ['Film night']);
  assert.deepEqual((await directory('POST', {action:'report', kind:'room', reason:'other', roomId:roomA})).data, {sent:true});
  assert.equal((await directory('POST', {action:'owner-reports', ownerKey:'wrong'})).status, 400);
  assert.equal((await directory('POST', {action:'owner-reports', ownerKey})).data.reports.length, 1);
  await directory('POST', {action:'owner-room', ownerKey, roomId:roomA, off:true});
  assert.deepEqual(await titles(), [], 'off Home at once for this coordinator');
  assert.match((await directory('POST', {action:'listing', roomId:roomA, hostToken:'host', listed:true, title:'Film night', description:'', host:'Ada', openDirect:true})).data.error, /cannot be shown on Home/);
  assert.equal((await directory('POST', {action:'review', roomId:roomA, hostToken:'host'})).status, 200, 'a room off Home still runs for the people in it');
  await directory('POST', {action:'owner-room', ownerKey, roomId:roomA, off:true, closed:true});
  assert.equal(await directory.closed(roomA), true);
  for (const action of ['review', 'request', 'tell'])
    assert.match((await directory('POST', {action, roomId:roomA, hostToken:'host', name:'Kit', message:''})).data.error, /closed by the site owner/, action);
  await directory('POST', {action:'owner-room', ownerKey, roomId:roomA, off:false});
  assert.deepEqual(await titles(), ['Film night']);
  await directory('POST', {action:'owner-key', ownerKey, person, refused:true});
  assert.deepEqual(await titles(), [], 'a refused key shows no rooms');
  const bare = makeRoomDirectory({list:async () => [live], read:async () => live, mutate:async () => {}, directSecret:'s'.repeat(32)});
  assert.equal(Object.hasOwn((await bare('GET')).data, 'report'), false);
  assert.match((await bare('POST', {action:'report', kind:'room', reason:'other', roomId:roomA})).data.error, /not available/);
  assert.equal(await bare.closed(roomA), false);
});

test('the alert email says a report is waiting and gives no detail', async () => {
  const sent = [];
  const alert = makeReportAlert({to:'owner@example.org', from:'alerts@example.org', site:'https://www.sameend.com/', send:async mail => sent.push(mail)});
  await alert({reason:'threat', note:'private words', person});
  assert.deepEqual(sent.map(({to, from, subject}) => [to, from, subject]), [['owner@example.org', 'alerts@example.org', 'Same End: a report is waiting']]);
  assert.match(sent[0].text, /threats, harassment or bullying/);
  assert.equal(/private words|pppp/.test(sent[0].text), false);
  assert.match(reportEmail('child', 'https://www.sameend.com/').subject, /urgent/);
  assert.match(reportEmail('child', 'https://www.sameend.com/').text, /do not save it/);
  assert.match(reportEmail('made-up', 'x').text, /something else/);
  assert.equal(makeReportAlert({to:'owner@example.org'}), undefined, 'without both addresses no email is sent');
  assert.equal(makeReportAlert({to:'not an address', from:'a@b.co'}), undefined);
  assert.equal(siteContact('hello@example.org'), 'hello@example.org');
  assert.equal(siteContact('<script>@x.y'), undefined);
});

class Node {
  constructor(tag = 'div') { this.tagName = tag; this.children = []; this.attributes = {}; this.textContent = ''; this.hidden = false; this.value = ''; this.open = false; this.dataset = {}; }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute(name, value) { this.attributes[name] = value; }
  showModal() { this.open = true; }
  close() { this.open = false; }
  focus() {}
  reset() {}
}
test('the report form sends the room, person and reason, and says so plainly', async () => {
  globalThis.document = {createElement:tag => new Node(tag), activeElement:null};
  const parts = Object.fromEntries(['dialog', 'heading', 'form', 'reasons', 'note', 'send', 'close', 'status'].map(name => [name, new Node()]));
  const sent = [];
  let picked, fail;
  parts.form.querySelector = () => picked ? {value:picked} : null;
  const reporter = createReporter({...parts, request:async body => { if (fail) throw Error(fail); sent.push(body); return {sent:true}; }});
  assert.deepEqual(parts.reasons.children.map(label => label.children[0].value), REPORT_REASONS.map(([value]) => value));
  reporter.open({kind:'room', roomId:roomA, title:'Film night', person, name:'Ada'});
  assert.equal(parts.dialog.open, true);
  assert.equal(parts.heading.textContent, 'Report Film night');
  await parts.form.onsubmit({preventDefault() {}});
  assert.equal(parts.status.textContent, reportCopy.choose);
  assert.deepEqual(sent, []);
  picked = 'threat';
  parts.note.value = '  Shouting\nat people  ';
  await parts.form.onsubmit({preventDefault() {}});
  assert.deepEqual(sent, [{action:'report', kind:'room', reason:'threat', roomId:roomA, person, name:'Ada', note:'Shouting at people'}]);
  assert.equal(parts.status.textContent, reportCopy.sent);
  assert.equal(parts.form.hidden, true);
  reporter.open({kind:'post', roomId:roomA, title:'Film night', post:'text.20:14'});
  assert.equal(parts.heading.textContent, 'Report a post in Film night');
  assert.equal(parts.form.hidden, false);
  picked = 'child';
  await parts.form.onsubmit({preventDefault() {}});
  assert.deepEqual(sent[1], {action:'report', kind:'post', reason:'child', roomId:roomA, post:'text.20:14'});
  assert.match(parts.status.textContent, /call 999/);
  reporter.open({kind:'person', person, name:'Eve'});
  assert.equal(parts.heading.textContent, 'Report Eve');
  fail = 'That room is no longer here.';
  await parts.form.onsubmit({preventDefault() {}});
  assert.equal(parts.status.textContent, fail);
  assert.equal(parts.form.hidden, false, 'a failed report can be sent again');
  parts.close.onclick();
  assert.equal(parts.dialog.open, false);
  delete globalThis.document;
});

test('a post is named by its kind and time, never by what it says', () => {
  const card = (dataset, kind) => ({dataset, querySelector:() => kind ? {textContent:kind} : null});
  assert.equal(postReference(card({entryType:'text', sharedAt:'20:14'})), 'text.20:14');
  assert.equal(postReference(card({sharedAt:'Sat 20:14'}, 'Chat')), 'Chat.Sat-20:14');
  assert.equal(postReference(card({})), 'post');
  assert.match(postReference(card({entryType:'x'.repeat(200), sharedAt:'<b>'})), /^[A-Za-z0-9_.:-]{1,80}$/);
});

test('the owner page opens with the key, lists reports and acts on them', async () => {
  globalThis.document = {createElement:tag => new Node(tag)};
  const parts = Object.fromEntries(['dialog', 'form', 'key', 'status', 'body', 'reports', 'rooms', 'keys', 'close'].map(name => [name, new Node()]));
  const {safety} = site(), asked = [];
  await safety.report({action:'report', kind:'person', reason:'threat', roomId:roomA, person:'q'.repeat(43), name:'Eve', note:'Shouting'});
  const page = createOwnerPage({...parts, when:() => 'today',
    request:async body => { asked.push(body.action); return (await safety.owner(body)).data; }});
  page.open();
  assert.equal(parts.dialog.open, true);
  assert.equal(parts.body.hidden, true);
  parts.key.value = 'wrong';
  await parts.form.onsubmit({preventDefault() {}});
  assert.equal(parts.status.textContent, ownerCopy.wrong);
  parts.key.value = ownerKey;
  await parts.form.onsubmit({preventDefault() {}});
  assert.equal(parts.body.hidden, false);
  assert.equal(parts.key.value, '', 'the key is cleared from the field');
  const [card] = parts.reports.children, texts = card.children.map(node => node.textContent);
  assert.equal(texts[0], 'Threats, harassment or bullying');
  assert(texts.some(line => line.includes('Film night') && line.includes('owner Ada')) && texts.some(line => line.includes('Eve')) && texts.includes('Note: Shouting'));
  const buttons = () => parts.reports.children[0]?.children.at(-1).children ?? [];
  assert.deepEqual(buttons().map(node => node.textContent), ['Take room off Home', 'Close room', "Refuse the reported person's key", "Refuse the room owner's key", 'Dismiss']);
  await buttons()[1].onclick();
  assert.equal(await safety.closed(roomA), true);
  assert.deepEqual(buttons().map(node => node.textContent), ["Refuse the reported person's key", "Refuse the room owner's key", 'Dismiss']);
  await buttons()[0].onclick();
  assert.equal(parts.keys.children.length, 1);
  await parts.rooms.children[0].children[0].onclick();
  assert.equal(await safety.closed(roomA), false, 'Allow again reopens the room');
  await buttons().at(-1).onclick();
  assert.equal(parts.reports.children.length, 0);
  assert.equal(parts.status.textContent, ownerCopy.none);
  assert.deepEqual(asked, ['owner-reports', 'owner-reports', 'owner-room', 'owner-key', 'owner-room', 'owner-dismiss']);
  delete globalThis.document;
});

test('a report of a person outside a room has no room actions', async () => {
  globalThis.document = {createElement:tag => new Node(tag)};
  const parts = Object.fromEntries(['dialog', 'form', 'key', 'status', 'body', 'reports', 'rooms', 'keys', 'close'].map(name => [name, new Node()]));
  const page = createOwnerPage({...parts, when:() => 'today', request:async () => ({reports:[{id:'r',at:1,kind:'person',reason:'other',roomId:'',person:'q'.repeat(43),name:'Eve'}],rooms:[],keys:[]})});
  page.open(); parts.key.value = ownerKey; await parts.form.onsubmit({preventDefault() {}});
  const card = parts.reports.children[0];
  assert(!card.children.some(node => node.textContent.startsWith('Room:')));
  assert.deepEqual(card.children.at(-1).children.map(node => node.textContent), ["Refuse the reported person's key", 'Dismiss']);
  delete globalThis.document;
});

test('company details appear on About only when set, and only in the form the law names', () => {
  const full = {number:'01234567', place:'England and Wales', office:'Suite 1, 2 Example Street, Exampleton EX1 2MP'};
  assert.deepEqual(siteCompany(full), full);
  assert.equal(siteCompany({}), undefined, 'nothing set, nothing shown');
  assert.equal(siteCompany({number:'', place:'', office:''}), undefined);
  assert.deepEqual(siteCompany({number:'123', place:'Narnia', office:full.office}), {office:full.office}, 'a malformed value is left out');
  assert.equal(siteCompany({office:'<b>12 Street</b>'}), undefined);
  assert.equal(companyLine(full), 'Unsigned Media Ltd is a company registered in England and Wales, number 01234567. Registered office: Suite 1, 2 Example Street, Exampleton EX1 2MP.');
  assert.equal(companyLine({number:'SC123456'}), 'Unsigned Media Ltd is a company registered, number SC123456.');
  assert.equal(companyLine(undefined), '');
  assert.equal(companyLine({office:{}}), '');
});

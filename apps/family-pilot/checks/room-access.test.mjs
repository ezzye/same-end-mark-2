import assert from 'node:assert/strict';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const {outputFiles} = await build({
  entryPoints: [fileURLToPath(new URL('../src/room-access.ts', import.meta.url))],
  bundle: true, format: 'esm', write: false
});
const {mountHostRoomAccess} = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));
const roomId = 'A'.repeat(22);
const host = {roomId, hostToken: 'host-capability'};
const details = {title: 'Live room', description: 'Join the conversation.', host: 'Host'};
const share = 'S'.repeat(43);
const tick = () => new Promise(setImmediate);
const deferred = () => {
  let resolve;
  const promise = new Promise(accept => { resolve = accept; });
  return {promise, resolve};
};
const room = (data = {}, id = roomId) => ({roomId: id, ...details, ...data});

function fixture(request, options={}) {
  const nodes = new Map();
  const stored = (id) => {
    if (!nodes.has(id)) nodes.set(id, {textContent: '', checked: false, replaceChildren() {}});
    return nodes.get(id);
  };
  const form = stored('directory-listing');
  form.elements = {namedItem: name => stored(name)};
  form.querySelector = selector => {
    if (selector === 'input[name="join"][value="open"]') return stored('open-choice');
    if (selector === 'input[name="join"][value="ask"]') return stored('ask-choice');
  };
  stored('open-choice').checked = true;
  const document = {getElementById: stored};
  const calls = [], titles = [];
  let closed = 0;
  const access = mountHostRoomAccess({
    document, origin: 'https://sameend.example', ...options,
    request: body => {
      calls.push(body);
      return request(body);
    },
    onTitle: title => titles.push(title),
    closeSharePanels: () => { closed++; }
  });
  return {access, stored, calls, titles, get closed() { return closed; },
    state: () => stored('room-visibility').textContent};
}

test('a new room set to stay off the homepage sends no listing write and no directory scan', async () => {
  const f = fixture(async () => ({enabled: true}));
  await f.access.connect(host, false);
  assert.equal(f.state(), 'Off the homepage');
  assert.equal(f.stored('listed').checked, false);
  assert.deepEqual(f.calls, [{...host, action: 'direct-status'}]);
});

test('a new room is listed only after matching homepage readback', async () => {
  const read = deferred();
  const f = fixture(async body => !body ? read.promise :
    body.action === 'direct-status' ? {enabled: true} : {saved: true, direct: true});
  const listing = f.access.connect(host, true);
  await tick();
  assert.equal(f.calls[0].action, 'listing');
  assert.equal(f.calls[0].openDirect, true);
  assert.equal(f.state(), 'Checking homepage visibility…');
  assert.deepEqual(f.titles, []);
  read.resolve({rooms: [room({share})]});
  await listing;
  assert.equal(f.state(), 'Listed on the homepage');
  assert.equal(f.stored('listed').checked, true);
  assert.deepEqual(f.titles, ['Live room']);
});

test('a write acknowledgement with stale or unavailable directory data remains unknown', async () => {
  for (const response of [null, {rooms: []}, {rooms: [room({title: 'Old title', share})]}, {rooms: [room({share: 'invalid'})]}]) {
    const f = fixture(async body => !body ? response :
      body.action === 'direct-status' ? {enabled: true} : {saved: true, direct: true});
    await f.access.connect(host, true);
    assert.equal(f.state(), 'Homepage visibility unknown');
    assert.match(f.stored('directory-host-status').textContent, /Could not confirm homepage visibility/);
  }
});

test('hiding waits for confirmation and prevents crossing a pending listing mutation', async () => {
  const hide = deferred(), readback = deferred();
  let active = true;
  const f = fixture(async body => !body ? (active ? {rooms: [room({share})]} : readback.promise) :
    body.action === 'direct-status' ? {enabled: true} : hide.promise);
  await f.access.connect(host);
  active = false;
  f.stored('directory-unlist').onclick();
  assert.equal(f.stored('directory-save').disabled, true);
  f.stored('directory-listing').onsubmit({preventDefault() {}});
  f.stored('direct-links-revoke').onclick();
  assert.equal(f.calls.filter(body => body?.action === 'listing').length, 1);
  assert.equal(f.calls.some(body => body?.action === 'direct-revoke'), false);
  hide.resolve({saved: true, direct: false});
  await tick();
  assert.equal(f.state(), 'Checking homepage visibility…');
  readback.resolve({rooms: [room({share})]});
  await tick();
  assert.equal(f.state(), 'Homepage visibility unknown');
  assert.equal(f.stored('directory-save').disabled, false);
});

test('revoking switches a confirmed direct listing to approval and re-enabling checks again', async () => {
  let enabled = true;
  const f = fixture(async body => {
    if (!body) return {rooms: [room(enabled ? {share} : {})]};
    if (body.action === 'direct-status') return {enabled};
    enabled = body.action === 'direct-enable';
    return enabled ? {enabled} : {revoked: true};
  });
  await f.access.connect(host);
  assert.equal(f.state(), 'Listed on the homepage');
  f.stored('direct-links-revoke').onclick();
  assert.equal(f.access.linkWriting(roomId), true);
  assert.equal(f.closed, 1);
  await tick();
  assert.equal(f.access.linkWriting(roomId), false);
  assert.equal(f.state(), 'Listed · people ask to follow');
  assert.match(f.stored('directory-host-status').textContent, /until you accept them/);
  f.stored('direct-links-enable').onclick();
  await tick();
  assert.equal(f.state(), 'Listed on the homepage');
  assert.match(f.stored('direct-links-status').textContent, /Previously revoked links stay closed/);
});

test('a late listing and request status cannot cross a reset into a new room', async () => {
  const old = deferred();
  const next = {...host, roomId: 'B'.repeat(22)};
  const f = fixture(async body => !body ? old.promise : {enabled: true});
  const connection = f.access.connect(host);
  f.stored('title').value = 'Draft title';
  f.stored('directory-request-status').textContent = 'Old request';
  f.access.disconnect(true);
  assert.equal(f.stored('room-visibility').hidden, true);
  assert.equal(f.stored('title').value, '');
  assert.equal(f.stored('directory-request-status').textContent, '');
  await f.access.connect(next, false);
  old.resolve({rooms: [room({share})]});
  await connection;
  assert.equal(f.state(), 'Off the homepage');
  assert.deepEqual(f.titles, []);
  f.access.disconnect();
  assert.equal(f.state(), 'Homepage visibility unknown');
});

test('a restored owner sees that the listing is waiting for screen sharing', async () => {
  let availability = 'waiting-for-share';
  const f = fixture(async body => body ? {enabled:true} : {rooms:[room(availability ? {availability} : {share})]});
  await f.access.connect(host);
  assert.equal(f.state(),'Listed · waiting for screen sharing');
  assert.equal(f.stored('listed').checked,true);
  availability = undefined;
  await f.access.refreshAvailability();
  assert.equal(f.state(),'Listed on the homepage');
});

test('Leave waits for a listing already being saved and withdraws using the exact host session', async () => {
  const write = deferred(), withdrawal = deferred();
  const f = fixture(async body => {
    if(!body) return {rooms:[room({share})]};
    if(body.action==='direct-status') return {enabled:true};
    return body.listed ? write.promise : withdrawal.promise;
  });
  const connect = f.access.connect(host,true);
  const leave = f.access.withdrawOnLeave(host,'current-member');
  await tick();
  assert.equal(f.calls.filter(body=>body?.action==='listing').length,1);
  write.resolve({saved:true,direct:true});
  await tick();
  assert.deepEqual(f.calls.find(body=>body?.action==='listing'&&!body.listed),{...host,action:'listing',listed:false,leavingHostId:'current-member'});
  assert.equal(f.stored('directory-save').disabled,true);
  withdrawal.resolve({});
  await assert.rejects(leave,/Could not confirm/);
  await connect;
  assert.equal(f.stored('directory-save').disabled,false);
});

test('Leave can withdraw a room even while the unsent listing is waiting for a signature', async () => {
  const proof = deferred();
  const f = fixture(async body => {
    if (!body) return {rooms:[]};
    if (body.action === 'direct-status') return {enabled:true};
    return {saved:true,direct:false};
  }, {ownerProof:() => proof.promise});
  const connect = f.access.connect(host,true);
  assert.equal(f.stored('directory-save').disabled,true);
  const leave = f.access.withdrawOnLeave(host,'current-member');
  await tick();
  assert.deepEqual(f.calls.filter(body => body?.action === 'listing'), [
    {...host,action:'listing',listed:false,leavingHostId:'current-member'}
  ]);
  await leave;
  proof.resolve({person:'owner-key',personSeal:'owner-seal',personProof:'owner-signature'});
  await connect;
  assert.equal(f.calls.some(body => body?.action === 'listing' && body.listed), false);
});

test('a late signed listing cannot override a newer private setting for the same room', async () => {
  const proof = deferred();
  const f = fixture(async body => body ? {enabled:true} : {rooms:[]}, {ownerProof:() => proof.promise});
  const stale = f.access.connect(host,true);
  await f.access.connect(host,false);
  assert.equal(f.state(),'Off the homepage');
  proof.resolve({person:'owner-key',personSeal:'owner-seal',personProof:'owner-signature'});
  await stale;
  await tick();
  assert.equal(f.calls.some(body => body?.action === 'listing'), false);
  assert.equal(f.state(),'Off the homepage');
});

test('only the choice shown at new-room entry grants a public cover; returning to a legacy room grants nothing', async () => {
  const states=[];
  let enabled=false;
  const f=fixture(async body=>{
    if (!body) return {rooms:[room({share})]};
    if (body.action==='cover-status') return {enabled,generation:3};
    if (body.action==='direct-status') return {enabled:true};
    if (body.action==='listing') {
      enabled=body.coverEnabled===true;
      return {saved:true,direct:true,cover:{enabled,generation:3}};
    }
  },{coverSupported:()=>true,onCover:(host,state)=>states.push({host,state})});
  f.stored('entry-cover').checked=true;
  await f.access.connect(host);
  assert.equal(f.calls.some(body=>body?.action==='listing'),false);
  assert.equal(f.stored('cover').checked,false);
  await f.access.connect(host,true,undefined,false,true);
  assert.equal(f.calls.find(body=>body?.action==='listing').coverEnabled,true);
  assert.equal(f.stored('cover').checked,true);
  assert.deepEqual(states.at(-1).host,host);
  f.stored('cover').checked=false;
  f.stored('directory-listing').onsubmit({preventDefault(){}});
  await tick();
  assert.equal(f.calls.filter(body=>body?.action==='listing').at(-1).coverEnabled,false);
  assert.equal(states.at(-1).state.enabled,false);
});

test('a new room started with people asking first is listed without open entry', async () => {
  const f = fixture(async body => !body ? {rooms: [room()]} :
    body.action === 'direct-status' ? {enabled: true} : {saved: true, direct: false});
  await f.access.connect(host, true, undefined, true);
  assert.equal(f.calls[0].action, 'listing');
  assert.equal(f.calls[0].listed, true);
  assert.equal(f.calls[0].openDirect, false);
  assert.equal(f.stored('ask-choice').checked, true);
  assert.equal(f.state(), 'Listed · people ask to follow');
  assert.match(f.stored('directory-host-status').textContent, /until you accept them/);
});

test('refreshing actual visibility leaves a draft join policy alone until Save listing', async () => {
  let openDirect = true;
  const f = fixture(async body => {
    if (!body) return {rooms: [room(openDirect ? {share} : {})]};
    if (body.action === 'direct-status') return {enabled: true, openDirect};
    if (body.action === 'listing') {
      openDirect = body.openDirect;
      return {saved: true, direct: openDirect};
    }
  });
  await f.access.connect(host);
  assert.equal(f.stored('open-choice').checked, true);
  f.stored('open-choice').checked = false;
  f.stored('ask-choice').checked = true;
  await f.access.refreshAvailability();
  assert.equal(f.stored('ask-choice').checked, true);
  assert.equal(f.state(), 'Listed on the homepage');
  f.stored('directory-listing').onsubmit({preventDefault() {}});
  await tick();
  assert.equal(openDirect, false);
  assert.equal(f.state(), 'Listed · people ask to follow');
  assert.equal(f.calls.some(body => body?.action === 'direct-revoke'), false);
});

test('a returning owner sees the stored Home choice while shared links are disabled', async () => {
  for (const openDirect of [true, false]) {
    const f = fixture(async body => body ? {enabled: false, openDirect} :
      {rooms: [room({availability: 'host-away'})]});
    await f.access.connect(host);
    assert.equal(f.stored('open-choice').checked, openDirect);
    assert.equal(f.stored('ask-choice').checked, !openDirect);
    assert.equal(f.state(), 'Listed · host away');
  }
});

test('an old coordinator cannot silently turn an inconclusive listing into open access', async () => {
  const f = fixture(async body => body ? {enabled: false} : {rooms: [room()]});
  await f.access.connect(host);
  assert.equal(f.stored('open-choice').required, true);
  assert.equal(f.stored('open-choice').checked, false);
  assert.equal(f.stored('ask-choice').checked, false);
});


test('a named listing uses its own explicit cover choice for each creation surface', async()=>{
 for(const consent of [true,false]){
  const f=fixture(async body=>!body?{rooms:[room({title:'Evening film',share})]}:
    body.action==='direct-status'?{enabled:true}:{saved:true,direct:true,cover:{enabled:consent,generation:1}}, {coverSupported:()=>true});
  f.stored('entry-cover').checked=!consent;
  await f.access.connect(host,true,'Evening film',false,consent);
  assert.equal(f.calls.find(body=>body?.action==='listing').coverEnabled,consent);
 }
});

test('an old name can retry without publishing the draft listing or changing its access and cover choices', async()=>{
 let succeed=false;
 const f=fixture(async body=>{
  if(!body)return {rooms:[]};
  if(body.action==='direct-status')return {enabled:true};
  if(succeed)return {saved:true,title:body.title};
  throw Error('transport unavailable');
 });
 await f.access.connect(host);
 f.stored('listed').checked=true;
 f.stored('ask-choice').checked=true;
 f.stored('cover').checked=true;
 const title='Wednesday together';
 f.stored('title').value='Draft listing';
 await assert.rejects(f.access.rename(roomId,title));
 assert.equal(f.stored('title').value,'Draft listing');
 succeed=true;
 await f.access.rename(roomId,title);
 assert.equal(f.stored('title').value,title);
 assert.deepEqual(f.calls.filter(body=>body?.action==='room-title'),Array.from({length:2},()=>({...host,action:'room-title',title})));
 assert.equal(f.calls.some(body=>body?.action==='listing'),false);
 assert.equal(f.stored('cover').checked,true);
});

// Private by default (ADR-127).
const undertakingOptions = levels => ({undertakingsSupported: () => true, onAccess: (id, unlocked) => levels.push([id, unlocked])});

test('a new room without the undertaking stays private: nothing is listed and listing is locked', async () => {
  const levels = [];
  const f = fixture(async body => body?.action === 'direct-status' ? {enabled: false, unlocked: false, slots: 4} : {rooms: []}, undertakingOptions(levels));
  // Even when the page asked for a listing, an owner who gave no undertaking gets none.
  await f.access.connect(host, true);
  assert.deepEqual(f.calls.map(call => call?.action), ['direct-status']);
  assert.equal(f.access.unlocked(roomId), false);
  assert.equal(f.access.linksDisabled(roomId), true);
  assert.equal(levels.at(-1)[1], false);
  assert.equal(f.state(), 'Off the homepage');
  assert.equal(f.stored('room-undertakings').hidden, false);
  for (const id of ['listed', 'directory-save', 'direct-links-enable']) assert.equal(f.stored(id).disabled, true, id);
  assert.match(f.stored('direct-links-status').textContent, /private room/);
  assert.match(f.stored('room-undertaking-status').textContent, /four devices/);
});

test('the undertaking is recorded before a new room is listed', async () => {
  const levels = [];
  const f = fixture(async body => !body ? {rooms: [room({share})]} :
    body.action === 'undertakings' ? {saved: true, unlocked: true, slots: 8} :
    body.action === 'direct-status' ? {enabled: true, unlocked: true, slots: 8} : {saved: true, direct: true}, undertakingOptions(levels));
  await f.access.connect(host, true, undefined, false, false, true);
  assert.deepEqual(f.calls[0], {...host, action: 'undertakings', ownContent: true});
  assert.equal(f.calls[1].action, 'listing');
  assert.equal(f.access.unlocked(roomId), true);
  assert.deepEqual(levels[0], [roomId, true]);
  assert.equal(f.state(), 'Listed on the homepage');
  assert.equal(f.stored('room-undertakings').hidden, true);
});

test('an undertaking the coordinator did not confirm leaves the room private and unlisted', async () => {
  for (const answer of [{saved: true}, {saved: true, unlocked: false}, null]) {
    const levels = [];
    const f = fixture(async body => {
      if (body?.action === 'undertakings') { if (answer === null) throw Error('offline'); return answer; }
      return body?.action === 'direct-status' ? {enabled: false, unlocked: false, slots: 4} : {rooms: []};
    }, undertakingOptions(levels));
    await f.access.connect(host, true, undefined, false, false, true);
    assert.deepEqual(f.calls.map(call => call?.action), ['undertakings', 'direct-status']);
    assert.equal(f.access.unlocked(roomId), false);
    assert.equal(levels.at(-1)[1], false);
    assert.match(f.stored('room-undertaking-status').textContent, /Could not confirm/);
  }
});

test('an owner unlocks a private room from its settings by ticking the undertaking', async () => {
  const levels = [];
  let given = false;
  const f = fixture(async body => {
    if (body?.action === 'undertakings') { given = true; return {saved: true, unlocked: true, slots: 8}; }
    return body?.action === 'direct-status' ? {enabled: given, unlocked: given, slots: given ? 8 : 4} : {rooms: []};
  }, undertakingOptions(levels));
  await f.access.connect(host);
  assert.equal(f.access.unlocked(roomId), false);
  assert.equal(f.stored('room-undertaking-save').disabled, true);
  // The button does nothing until the box is ticked.
  f.stored('room-undertaking-save').onclick();
  await tick();
  assert.equal(given, false);
  f.stored('room-undertaking').checked = true;
  f.stored('room-undertaking').onchange();
  assert.equal(f.stored('room-undertaking-save').disabled, false);
  f.stored('room-undertaking-save').onclick();
  for (let n = 0; n < 6; n++) await tick();
  assert.equal(given, true);
  assert.equal(f.access.unlocked(roomId), true);
  assert.equal(f.access.linksDisabled(roomId), false);
  assert.equal(levels.at(-1)[1], true);
  assert.equal(f.stored('room-undertakings').hidden, true);
  assert.equal(f.stored('listed').disabled, false);
});

test('a coordinator with undertakings must explicitly confirm an unlocked room', async () => {
  const levels = [];
  const f = fixture(async body => body?.action === 'direct-status' ? {enabled: true} : {rooms: []}, undertakingOptions(levels));
  await f.access.connect(host);
  assert.equal(f.access.unlocked(roomId), false);
  assert.equal(f.access.linksDisabled(roomId), true);
  assert.equal(f.stored('listed').disabled, true);
  assert.equal(f.stored('direct-links-enable').disabled, true);
  assert.deepEqual(levels, [[roomId, false]]);
});

test('a coordinator from before the undertakings leaves rooms as they were', async () => {
  const levels = [];
  const f = fixture(async body => body?.action === 'direct-status' ? {enabled: true} : {rooms: []},
    {onAccess: (id, unlocked) => levels.push([id, unlocked])});
  await f.access.connect(host, false, undefined, false, false, true);
  assert.deepEqual(f.calls.map(call => call?.action), ['direct-status']);
  assert.equal(f.access.unlocked(roomId), true);
  assert.deepEqual(levels, [[roomId, true]]);
});

test('a saved question reaches new private, listed and reopened rooms before new listing writes',async()=>{
 for(const listed of [false,true,undefined]){
  const question='How do we know each other?';
  const f=fixture(async body=>!body?{rooms:[room()]}:body.action==='follow-question'?{saved:true,question}:body.action==='direct-status'?{enabled:true}:{saved:true,direct:true},{followQuestion:()=>question});
  await f.access.connect(host,listed);
  const actions=f.calls.map(b=>b?.action);
  assert.equal(actions[0],'follow-question');
  assert.deepEqual(f.calls[0],{...host,action:'follow-question',question});
  if(listed)assert.ok(actions.indexOf('listing')>0);
 }
});

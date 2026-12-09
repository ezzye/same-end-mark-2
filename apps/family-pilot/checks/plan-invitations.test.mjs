// Invitations to a planned room (ADR-138): the calendar entry, each guest's own link and sealed reply, plans kept off
// Home, and the guests' links becoming one-use invitations to the room, on the coordinator as deployed.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {build} from 'esbuild';
import {IDBFactory} from 'fake-indexeddb';
import {pageRoomId,pageProof,signPageManifest,pageChallengeBytes,signPageBytes} from '../page-manifest.mjs';
import {makeAdapter} from '../infra/aws-control.mjs';
import {GUEST_LIMITS} from '../infra/plan-invitations.mjs';

async function load(file) {
  const {outputFiles} = await build({entryPoints:[fileURLToPath(new URL('../src/' + file, import.meta.url))], bundle:true, format:'esm', write:false});
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
}
const {createPersonStore} = await load('person-store.ts');
const {signPlan, provedPlan, signUnplan} = await load('room-plan.ts');
const {calendarFile, calendarFileName, googleCalendarLink, invitationMessage, EVENT_LENGTH_MS} = await load('plan-calendar.ts');
const {invitationLink, parseInvitationLink, newTicket, ticketHash, sealReply, openReply, signGuest, signGuestReplies, signPlanRoom, provedGuestSeal} = await load('plan-invite.ts');
const {createPlanGuests, guestsCopy, GUESTS_MOST} = await load('plan-guests.ts');
const {createHomePlans, plansCopy} = await load('home-plans.ts');
const {createGuestPanels} = await load('plan-guests-view.ts');

const person = name => createPersonStore({factory:new IDBFactory()}).rename(name);
const START = Date.UTC(2026, 11, 8, 12), AT = Date.UTC(2026, 11, 12, 19, 30), DAY = 86_400_000;
const sourceKey = 'A'.repeat(43), origin = 'https://example.lambda-url.eu-west-2.on.aws', secret = 'S'.repeat(43);
const key = () => randomBytes(32).toString('base64url');

function coordinator({beforeCommit}={}) {
  const clock = {now:START}, db = new Map(), sizes = [], messages=[];
  const store = {
    async *listedRoomKeys() { yield [...db.entries()].filter(([, row]) => row.listedDirectory).map(([key]) => key); },
    async get(key) { return structuredClone(db.get(key) || null); },
    async transact(ops) {
      assert.equal(new Set(ops.map(op => op.key)).size,ops.length,'DynamoDB requires distinct items in a transaction');
      if(beforeCommit)await beforeCommit(ops);
      if (ops.some(op => db.get(op.key)?.version !== op.expected)) return false;
      for (const op of ops) if (op.check) continue; else if (op.remove) db.delete(op.key);
        else db.set(op.key, {version:(op.expected ?? 0) + 1, data:structuredClone(op.data), listedDirectory:op.listedDirectory, expiresAtMs:op.expiresAtMs});
      return true;
    }};
  const run = makeAdapter({store, secret, signalUrl:'wss://example.execute-api.eu-west-2.amazonaws.com/pilot', post:async(id,frame)=>{messages.push({id,frame:JSON.parse(frame)});}, disconnect:async () => {},
    readAsset:async () => '<html></html>', now:() => clock.now});
  const http = async (path, body, extra = {}) => {
    const sent = body && JSON.stringify(body);
    if (sent) sizes.push(Buffer.byteLength(sent));
    const reply = await run({rawPath:path, requestContext:{domainName:new URL(origin).host, http:{method:body ? 'POST' : 'GET'}}, headers:{origin, ...extra}, ...(sent ? {body:sent} : {})});
    return {status:reply.statusCode, data:JSON.parse(reply.body)};
  };
  const directory = body => http('/api/directory', body);
  /** What a browser's request does: the answer, or an error carrying the coordinator's words and code. */
  const request = async body => {
    const {status, data} = await directory(body);
    if (status !== 200) throw Object.assign(Error(data.error), {status, code:data.code});
    return data;
  };
  const create = async () => (await http('/api/rooms', {sourceKey}, {'x-create-key':secret})).data;
  const join = async (id, room, token, viewerSessionKey, beforeAuth) => {
    const credentials = {roomId:room.roomId, token, sourceKey:room.sourceKey ?? sourceKey, forwarding:true, ...(room.profile ? {profile:room.profile,roomChatVersion:1} : {})};
    const answer = await http('/api/socket-ticket', {...credentials, ...(viewerSessionKey ? {viewerSessionKey} : {})});
    if (answer.status !== 200) return answer.status;
    const opened = await run({requestContext:{routeKey:'$connect', connectionId:id}, headers:{origin, 'sec-websocket-protocol':`semk2, ${answer.data.ticket}`}});
    if (opened.statusCode !== 200) return opened.statusCode;
    if(beforeAuth)await beforeAuth();
    return (await run({requestContext:{routeKey:'$default', connectionId:id}, body:JSON.stringify({type:'auth', ...credentials})})).statusCode;
  };
  return {clock, sizes, http, messages, directory, request, create, join, leave:id=>run({requestContext:{routeKey:'$disconnect',connectionId:id}}), plans:async () => (await directory()).data.plans};
}

test('the calendar entry is one any calendar reads: the instant, the title and the guest\'s own link', async () => {
  const ada = await person('Ada');
  const plan = await signPlan(ada, 'Cup final; extra time, penalties', AT, true);
  const link = invitationLink('https://www.sameend.com', plan.id, newTicket());
  const file = calendarFile(plan, link, START);
  const lines = file.split('\r\n');
  assert.equal(file.includes('\n') && !/[^\r]\n/.test(file), true, 'lines end the way the calendar format says');
  assert.ok(lines.every(line => Buffer.byteLength(line) <= 75), 'no line is longer than a calendar allows');
  const whole = file.replace(/\r\n /g, '');
  assert.match(whole, /^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\n/);
  assert.match(whole, /DTSTART:20261212T193000Z\r\nDTEND:20261212T213000Z/);
  assert.match(whole, /DTSTAMP:20261208T120000Z/);
  assert.equal(lines.find(line => line.startsWith('SUMMARY:')), String.raw`SUMMARY:Cup final\; extra time\, penalties`, 'punctuation a calendar treats specially is escaped');
  assert.ok(whole.includes('URL:' + link) && whole.includes('DESCRIPTION:Ada is opening a room on Same End.\\nYour invitation and your way in: ' + link));
  assert.ok(whole.includes(`UID:${plan.id}@sameend.com`) && whole.includes('TRIGGER:-PT15M') && whole.endsWith('END:VCALENDAR\r\n'));
  assert.equal(calendarFileName({...plan, title:'Mum & Dad\'s "do" / quiz'}), 'Same End Mum Dad s do quiz.ics');
  const google = new URL(googleCalendarLink(plan, link));
  assert.equal(google.origin + google.pathname, 'https://calendar.google.com/calendar/render');
  assert.equal(google.searchParams.get('dates'), '20261212T193000Z/20261212T213000Z');
  assert.equal(google.searchParams.get('text'), plan.title);
  assert.equal(EVENT_LENGTH_MS, 2 * 3_600_000);
  const message = invitationMessage(plan, link, 'Europe/London', 'en-GB');
  assert.equal(message.subject, 'Cup final; extra time, penalties, Sat 12 Dec, 19:30 GMT');
  assert.ok(message.text.startsWith('Ada invites you to “Cup final; extra time, penalties” on Same End, Sat 12 Dec, 19:30 GMT.') && message.text.endsWith('\n' + link));
});

test('a guest\'s link carries their ticket where the site is not sent it, and a reply is for the planner alone', async () => {
  const ada = await person('Ada'), eve = await person('Eve');
  const plan = await signPlan(ada, 'Film night', AT, true), ticket = newTicket();
  const link = new URL(invitationLink('https://www.sameend.com', plan.id, ticket));
  assert.equal(link.search, '');
  assert.deepEqual(parseInvitationLink(link.hash), {id:plan.id, ticket});
  for (const bad of ['', '#invite=' + plan.id, `#invite=${plan.id}.${ticket}x`, `#invite=${plan.id}.${ticket}&join=1`, `#go=${plan.id}.${ticket}`])
    assert.equal(parseInvitationLink(bad), undefined, bad);
  assert.match(await ticketHash(ticket), /^[a-f0-9]{64}$/);
  const yes = await sealReply(ada.sealPublic, plan.id, {going:true, name:'Mum'});
  const no = await sealReply(ada.sealPublic, plan.id, {going:false, name:'A much longer name than Mum has'});
  assert.equal(yes.length, no.length, 'the size of a reply says nothing about it');
  assert.ok(yes.length <= GUEST_LIMITS.reply);
  assert.deepEqual(await openReply(ada, plan.id, yes), {going:true, name:'Mum'});
  assert.deepEqual(await openReply(ada, plan.id, no), {going:false, name:'A much longer name than Mum has'});
  assert.equal(await openReply(eve, plan.id, yes), undefined, 'nobody else can read it');
  assert.equal(await openReply(ada, 'another-plan-id0', yes), undefined, 'and it belongs to this plan');
  assert.equal(await sealReply(ada.sealPublic, plan.id, {going:true, name:'  '}), undefined);
  const signed = await signGuest(ada, plan.id, 1, {add:await ticketHash(ticket)});
  assert.equal(await provedGuestSeal(plan, signed.seal, signed.sealProof), true);
  assert.equal(await provedGuestSeal(plan, eve.sealPublic, signed.sealProof), false, 'a key the planner did not sign is not sealed to');
});

test('a plan for invited people is signed as such and is not on Home', async () => {
  const home = coordinator(), ada = await person('Ada');
  const open = await signPlan(ada, 'Open house', AT), invited = await signPlan(ada, 'Family quiz', AT, true);
  assert.equal(invited.invited, true);
  assert.equal(await provedPlan(invited), true);
  const {invited:_, ...moved} = invited;
  assert.equal(await provedPlan(moved), false, 'nobody can put it on Home');
  assert.equal(await provedPlan({...open, invited:true}), false, 'or take one off it');
  for (const plan of [open, invited]) assert.equal((await home.directory({action:'plan', plan})).status, 200);
  assert.equal((await home.directory({action:'plan', plan:moved})).status, 400);
  assert.deepEqual((await home.plans()).map(plan => plan.title), ['Open house']);
  assert.equal((await home.directory()).data.guests, 1, 'the coordinator says it keeps guests');
  const third = await signPlan(ada, 'Third', AT, true), fourth = await signPlan(ada, 'Fourth', AT);
  assert.equal((await home.directory({action:'plan', plan:third})).status, 200);
  assert.equal((await home.directory({action:'plan', plan:fourth})).status, 400, 'a plan kept off Home still counts towards three');
});

test('the coordinator keeps a ticket\'s hash and a sealed reply, and takes changes only from the planner in order', async () => {
  const home = coordinator(), ada = await person('Ada'), eve = await person('Eve');
  const plan = await signPlan(ada, 'Family quiz', AT, true);
  await home.request({action:'plan', plan});
  const mum = newTicket(), dad = newTicket(), mumHash = await ticketHash(mum), dadHash = await ticketHash(dad);
  const add = await signGuest(ada, plan.id, 1, {add:mumHash});
  assert.equal((await home.directory({...add, add:dadHash})).status, 400, 'a change the planner did not sign');
  assert.equal((await home.directory(await signGuest(eve, plan.id, 1, {add:mumHash}))).status, 404, 'someone else has no such plan');
  assert.equal((await home.directory({action:'invitation', id:plan.id, ticket:mum})).status, 404, 'a ticket is nothing until its planner adds it');
  await home.request(add);
  const replay = await home.directory(add);
  assert.deepEqual([replay.status, replay.data.code], [409, 'guest-list-changed'], 'an earlier change cannot be sent again');
  await home.request(await signGuest(ada, plan.id, 2, {add:dadHash}));
  const seen = await home.request({action:'invitation', id:plan.id, ticket:mum});
  assert.deepEqual(seen.plan, plan);
  assert.equal(await provedGuestSeal(seen.plan, seen.seal, seen.sealProof), true);
  assert.deepEqual([seen.replied, seen.roomId], [false, undefined]);
  assert.equal((await home.directory({action:'invitation', id:plan.id, ticket:newTicket()})).status, 404);
  assert.equal((await home.directory({action:'invitation', id:plan.id, ticket:mum, more:1})).status, 404);
  const reply = await sealReply(seen.seal, plan.id, {going:true, name:'Shirl'});
  assert.equal((await home.directory({action:'invitation-reply', id:plan.id, ticket:newTicket(), reply})).status, 404);
  assert.equal((await home.directory({action:'invitation-reply', id:plan.id, ticket:mum, reply:'Going, love Mum'})).status, 400, 'only a sealed reply is kept');
  await home.request({action:'invitation-reply', id:plan.id, ticket:mum, reply});
  assert.equal((await home.request({action:'invitation', id:plan.id, ticket:mum})).replied, true);
  assert.equal((await home.directory(await signGuestReplies(eve, plan.id, START))).status, 404);
  assert.equal((await home.directory(await signGuestReplies(ada, plan.id, START - 10 * 60_000))).status, 400, 'an old request to read the list is refused');
  const list = await home.request(await signGuestReplies(ada, plan.id, START));
  assert.deepEqual([list.revision, list.replies.length, list.replies[0].hash], [2, 1, mumHash]);
  assert.deepEqual(await openReply(ada, plan.id, list.replies[0].reply), {going:true, name:'Shirl'});
  assert.equal(JSON.stringify(list).includes('Shirl') || JSON.stringify(list).includes(mum), false, 'the coordinator holds no name and no ticket');
  // Withdrawing a guest ends their invitation and drops their reply.
  await home.request(await signGuest(ada, plan.id, 3, {withdraw:mumHash}));
  assert.equal((await home.directory({action:'invitation', id:plan.id, ticket:mum})).status, 404);
  assert.equal((await home.request(await signGuestReplies(ada, plan.id, START))).replies.length, 0);
  for (let count = 1; count < GUEST_LIMITS.perPlan; count++) await home.request(await signGuest(ada, plan.id, 3 + count, {add:await ticketHash(newTicket())}));
  const full = await home.directory(await signGuest(ada, plan.id, 99, {add:await ticketHash(newTicket())}));
  assert.deepEqual([full.status, full.data.error], [400, 'A planned room can have 24 invitations.']);
  assert.ok(Math.max(...home.sizes) < 2048, 'every request fits the coordinator\'s limit');
  // Taking the plan down ends every invitation to it.
  await home.request({action:'unplan', ...await signUnplan(ada, plan.id)});
  assert.equal((await home.directory({action:'invitation', id:plan.id, ticket:dad})).status, 404);
  // A day after its time a plan is gone, and so are its invitations.
  const later = await signPlan(ada, 'Later', AT, true), guest = newTicket();
  await home.request({action:'plan', plan:later});
  await home.request(await signGuest(ada, later.id, 1, {add:await ticketHash(guest)}));
  home.clock.now = AT + DAY + 1;
  assert.equal((await home.directory({action:'invitation', id:later.id, ticket:guest})).status, 404);
});

test('when the host opens the room for the plan, each guest\'s link lets one browser in', async () => {
  const home = coordinator(), ada = await person('Ada'), eve = await person('Eve');
  const plan = await signPlan(ada, 'Family quiz', AT, true);
  await home.request({action:'plan', plan});
  const mum = newTicket(), dad = newTicket(), late = newTicket();
  await home.request(await signGuest(ada, plan.id, 1, {add:await ticketHash(mum)}));
  await home.request(await signGuest(ada, plan.id, 2, {add:await ticketHash(dad)}));
  const room = await home.create(), other = await home.create();
  assert.equal(await home.join('host', room, room.hostToken), 200);
  assert.equal(await home.join('mum', room, mum, key()), 403, 'before the host says so, a ticket opens nothing');
  assert.equal((await home.directory(await signPlanRoom(ada, plan.id, room.roomId, other.hostToken))).status, 400, 'only the room\'s host can bring guests into it');
  assert.equal((await home.directory(await signPlanRoom(eve, plan.id, room.roomId, room.hostToken))).status, 404, 'and only the planner can send their guests anywhere');
  assert.equal((await home.directory({...await signPlanRoom(ada, plan.id, room.roomId, room.hostToken), roomId:other.roomId, hostToken:other.hostToken})).status, 400);
  assert.equal((await home.request({action:'invitation', id:plan.id, ticket:mum})).roomId, undefined);
  assert.deepEqual(await home.request(await signPlanRoom(ada, plan.id, room.roomId, room.hostToken)), {saved:true, guests:2});
  assert.equal((await home.request({action:'invitation', id:plan.id, ticket:mum})).roomId, room.roomId, 'the guest is told where to come');
  const mumBrowser = key();
  assert.equal(await home.join('mum', room, mum, mumBrowser), 200);
  assert.equal(await home.join('stranger', room, mum, key()), 403, 'the same link in another browser stays out');
  assert.equal(await home.join('mum-again', room, mum, mumBrowser), 200, 'the guest\'s own browser can come back');
  // The existing room binding admits a late guest even if the host closed their browser after saving the guest.
  await home.request(await signGuest(ada, plan.id, 3, {add:await ticketHash(late)}));
  assert.equal((await home.request({action:'invitation', id:plan.id, ticket:late})).roomId, room.roomId);
  // Dad is withdrawn before he comes: his link no longer opens the room. Mum, already in, is not put out.
  await home.request(await signGuest(ada, plan.id, 4, {withdraw:await ticketHash(dad)}));
  await home.request(await signPlanRoom(ada, plan.id, room.roomId, room.hostToken));
  assert.equal(await home.join('dad', room, dad, key()), 403);
  assert.equal(await home.join('late', room, late, key()), 200);
  assert.equal(await home.join('mum-third', room, mum, mumBrowser), 200);
});

async function lastingRoom(home){
  const keys=await crypto.subtle.generateKey('Ed25519',false,['sign','verify']);
  const sourceKey=Buffer.from(await crypto.subtle.exportKey('raw',keys.publicKey)).toString('base64url');
  const roomId=await pageRoomId(sourceKey);
  const proof=pageProof(await signPageManifest({roomId,revision:1,previousHash:null,entries:[]},keys.privateKey));
  const createKey={'x-create-key':secret};
  const {challenge}=(await home.http('/api/page',{action:'challenge',roomId},createKey)).data;
  const signature=await signPageBytes(keys.privateKey,pageChallengeBytes(challenge,proof));
  const opened=await home.http('/api/page',{action:'open',roomId,sourceKey,challenge,proof,signature},createKey);
  assert.equal(opened.status,200);
  return opened.data;
}

test('taking down a plan while a guest is claiming a lasting page keeps the unused link out', async () => {
  let withdrawOnClaim, unavailableRoomWrite=false;
  const home = coordinator({beforeCommit:async ops=>{
    if(unavailableRoomWrite&&ops.some(op=>op.key.startsWith('ROOM#')))throw Error('Transient room write failure');
    if(withdrawOnClaim && ops.some(op=>op.key.startsWith('NOTE#PLAN-WITHDRAWN#') && op.data?.tickets?.some(guest=>guest.session))){
      const withdraw=withdrawOnClaim;
      withdrawOnClaim=undefined;
      unavailableRoomWrite=true;
      try{await withdraw();}finally{unavailableRoomWrite=false;}
    }
  }});
  const ada=await person('Ada'), plan=await signPlan(ada,'Family room',AT,true), ticket=newTicket();
  await home.request({action:'plan',plan});
  await home.request(await signGuest(ada,plan.id,1,{add:await ticketHash(ticket)}));
  const room=await lastingRoom(home), {roomId}=room;
  assert.equal(await home.join('host',room,room.hostToken),200);
  await home.request(await signPlanRoom(ada,plan.id,roomId,room.hostToken));
  const viewerSessionKey=key(), readPage=()=>home.http('/api/page',{action:'viewer',roomId,viewerToken:ticket,viewerSessionKey});
  assert.equal((await readPage()).status,200,'receiving page coordinates does not spend the ticket');
  withdrawOnClaim=async()=>home.request({action:'unplan',...await signUnplan(ada,plan.id)});
  assert.equal(await home.join('guest',room,ticket,viewerSessionKey),403,'the plan withdrawal wins before membership commits');
  assert.equal(withdrawOnClaim,undefined);
  assert.equal((await readPage()).data.code,'invitation-gone','the cached lasting-page link cannot reopen the page');
  assert.equal((await home.directory({action:'direct-resolve',roomId,token:ticket,viewerSessionKey})).data.code,'invitation-gone');
});

test('a withdrawn or cancelled late invitation is visibly refused at every lasting-page door',async()=>{
  for(const change of ['withdraw','unplan']){
    const home=coordinator(),ada=await person('Ada'),plan=await signPlan(ada,'Family room',AT,true);
    await home.request({action:'plan',plan});
    const room=await lastingRoom(home), {roomId,sourceKey,profile}=room;
    assert.equal(await home.join('host',room,room.hostToken),200);
    await home.request(await signPlanRoom(ada,plan.id,roomId,room.hostToken));
    const ticket=newTicket(),session=key(),hash=await ticketHash(ticket);
    await home.request(await signGuest(ada,plan.id,1,{add:hash}));
    const invitation={action:'invitation',id:plan.id,ticket};
    assert.equal((await home.request(invitation)).roomId,roomId,'the late guest has the open door');
    const page=viewerToken=>home.http('/api/page',{action:'viewer',roomId,viewerToken,viewerSessionKey:session});
    assert.equal((await page(ticket)).status,200,'page credentials alone do not admit a visitor');
    const closeDoor=async()=>{
      if(change==='withdraw')await home.request(await signGuest(ada,plan.id,2,{withdraw:hash}));
      else await home.request({action:'unplan',...await signUnplan(ada,plan.id)});
    };
    assert.equal(await home.join('late',room,ticket,session,closeDoor),403,'closure between page lookup and final socket auth takes effect');
    assert.deepEqual(home.messages.filter(({id,frame})=>id==='late' && frame.type==='error').map(({frame})=>frame.code),['link-unavailable']);
    assert.ok(!home.messages.some(({id,frame})=>id==='late' && frame.type==='welcome'));
    assert.equal((await home.directory(invitation)).data.code,'invitation-gone','fresh visit');
    const cachedPage=await page(ticket);
    assert.equal(cachedPage.status,403);
    assert.equal(cachedPage.data.code,'link-unavailable','the clicked door has a typed denial after successful room cleanup');
    assert.deepEqual(cachedPage,await page(newTicket()),'the response does not disclose previous guest membership');
    const unknownPage=await home.http('/api/page',{action:'viewer',roomId:'Z'.repeat(21)+'A',viewerToken:newTicket(),viewerSessionKey:session});
    assert.deepEqual(unknownPage,cachedPage,'the refusal for a session does not reveal whether the page exists');
    for(const id of [roomId,'Z'.repeat(21)+'A']){
      const withoutSession=await home.http('/api/page',{action:'viewer',roomId:id,viewerToken:newTicket()});
      assert.deepEqual(withoutSession,{status:403,data:{error:'Page credentials required'}},'older callers keep the same opaque refusal');
    }
    assert.equal((await home.directory({action:'direct-resolve',roomId,token:ticket,viewerSessionKey:session})).status,400);
    const socket=await home.http('/api/socket-ticket',{roomId,sourceKey,profile,token:ticket,roomChatVersion:1,viewerSessionKey:session,forwarding:true});
    assert.equal(socket.status,403);
    assert.equal(socket.data.code,'link-unavailable');
  }
});

test('one browser claims a planned invitation across rooms and a full room leaves a ticket unused',async()=>{
  const home=coordinator(), ada=await person('Ada'), plan=await signPlan(ada,'Family room',AT,true);
  const tickets=Array.from({length:5},()=>newTicket());
  await home.request({action:'plan',plan});
  for(const [index,ticket] of tickets.entries())await home.request(await signGuest(ada,plan.id,index+1,{add:await ticketHash(ticket)}));
  const first=await home.create(),second=await home.create();
  for(const [index,r] of [first,second].entries())assert.equal(await home.join('host'+index,r,r.hostToken),200);
  const letIn=async r=>home.request(await signPlanRoom(ada,plan.id,r.roomId,r.hostToken));
  await letIn(first);
  const sessions=[key(),key()];
  const race=await Promise.all(sessions.map((session,i)=>home.join('racer'+i,first,tickets[0],session)));
  assert.deepEqual([...race].sort(),[200,403]);
  const winner=sessions[race.indexOf(200)];
  for(let i=1;i<3;i++)assert.equal(await home.join('member'+i,first,tickets[i],key()),200);
  assert.equal(await home.join('full',first,tickets[3],key()),403);
  await home.leave('member1');
  assert.equal(await home.join('new-browser',first,tickets[3],key()),200,'a full room did not spend the ticket');
  await letIn(second);
  assert.equal(await home.join('wrong-room',first,tickets[4],key()),403,'an unused ticket follows the new room');
  assert.equal(await home.join('wrong-browser',second,tickets[0],key()),403);
  assert.equal(await home.join('right-browser',second,tickets[0],winner),200);
  await home.request(await signGuest(ada,plan.id,6,{withdraw:await ticketHash(tickets[4])}));
  assert.equal(await home.join('withdrawn',second,tickets[4],key()),403,'no separate host synchronisation is needed');
});

test('the planner\'s browser keeps the names and the links, and lets the guests in when the room is open', async () => {
  const home = coordinator(), ada = await person('Ada');
  const saved = new Map(), storage = {getItem:name => saved.get(name) ?? null, setItem:(name, value) => saved.set(name, value)};
  let hosting;
  const make = () => createPlanGuests({request:home.request, person:async () => ada, origin:'https://www.sameend.com', hostRoom:() => hosting, storage, now:() => home.clock.now});
  const guests = make();
  const plan = await signPlan(ada, 'Family quiz', AT, true);
  await home.request({action:'plan', plan});
  guests.planned(plan);
  assert.deepEqual(guests.own(ada.publicKey), [plan]);
  assert.deepEqual(guests.own('someone-else'), []);
  await assert.rejects(guests.add(plan, '   '), {message:guestsCopy.name});
  const mum = await guests.add(plan, ' Mum ');
  assert.equal(mum.name, 'Mum');
  await assert.rejects(guests.add(plan, 'mum'), {message:guestsCopy.twice});
  const dad = await guests.add(plan, 'Dad');
  const link = guests.link(plan, mum);
  assert.deepEqual(parseInvitationLink(new URL(link).hash), {id:plan.id, ticket:mum.ticket});
  // Another tab of the same browser has moved the list on: the next change takes the coordinator's count and goes through.
  const tab = make();
  await tab.add(plan, 'Jo');
  const sam = await guests.add(plan, 'Sam');
  assert.deepEqual(make().guests(plan).map(guest => guest.name).sort(), ['Dad', 'Jo', 'Mum', 'Sam']);
  // Mum replies; only the planner's browser reads it.
  const seen = await home.request({action:'invitation', id:plan.id, ticket:mum.ticket});
  await home.request({action:'invitation-reply', id:plan.id, ticket:mum.ticket, reply:await sealReply(seen.seal, plan.id, {going:false, name:'Shirl'})});
  assert.deepEqual([...await guests.replies(plan)], [[mum.ticket, {going:false, name:'Shirl'}]]);
  assert.equal(JSON.stringify([...saved.values()]).includes('Shirl'), false);
  // Not hosting: nobody is let in. Hosting too early: nobody. From half an hour before: the room takes the guests.
  assert.equal(await guests.due(), undefined);
  await assert.rejects(guests.letIn(plan), {message:guestsCopy.noRoom});
  home.clock.now = AT - 40 * 60_000;
  const room = await home.create();
  await home.join('host', room, room.hostToken);
  hosting = {roomId:room.roomId, hostToken:room.hostToken, title:plan.title};
  assert.equal(await guests.due(), undefined);
  assert.equal(guests.inRoom(plan), false);
  home.clock.now = AT - 20 * 60_000;
  assert.deepEqual(await guests.due(), plan);
  assert.equal(guests.inRoom(plan), true);
  assert.equal(await guests.due(), undefined, 'once is enough');
  assert.equal(await home.join('dad', room, dad.ticket, key()), 200);
  // A guest added or withdrawn while the room is open is let in or kept out without another press.
  const nan = await guests.add(plan, 'Nan');
  assert.equal(await home.join('nan', room, nan.ticket, key()), 200);
  await guests.withdraw(plan, sam.ticket);
  assert.equal(await home.join('sam', room, sam.ticket, key()), 403);
  assert.equal(guests.guests(plan).some(guest => guest.name === 'Sam'), false);
  // The plan is taken down elsewhere: the browser forgets it and its guests.
  await home.request({action:'unplan', ...await signUnplan(ada, plan.id)});
  assert.equal(await guests.replies(plan), 'gone');
  assert.deepEqual(guests.own(ada.publicKey), []);
  assert.equal(GUESTS_MOST, GUEST_LIMITS.perPlan);
});

class Node {
  constructor(tag = 'div') { this.tagName = tag; this.children = []; this.attributes = {}; this.textContent = ''; this.hidden = false; this.value = ''; this.checked = true; }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener() {}
}

test('Share hands the guest link to the device on the click; Calendar file downloads that guest’s event separately', async t => {
  const oldDocument = globalThis.document;
  globalThis.document = {createElement:tag => new Node(tag)};
  t.after(() => { if (oldDocument) globalThis.document = oldDocument; else delete globalThis.document; });
  const plan = await signPlan(await person('Ada'), 'Family quiz', AT, true);
  const guest = {name:'Mum', ticket:newTicket()}, link = invitationLink(origin, plan.id, guest.ticket);
  const calls = [], files = [], sent = [];
  const guests = {guests:() => [guest], link:() => link, inRoom:() => false, hosting:() => false,
    sent:(_plan, _guest, shared) => sent.push(shared)};
  const panel = createGuestPanels(guests, {zone:() => 'Europe/London',
    // Some devices report support for sharing files, then reject text/calendar before opening the chooser.
    canShare:() => true, share:async payload => { calls.push(payload); }, download:file => files.push(file)}).panel(plan);
  const controls = () => {
    const nodes = [panel], buttons = new Map();
    for (const node of nodes) {
      nodes.push(...node.children);
      if (node.tagName === 'button') buttons.set(node.textContent, node);
    }
    return buttons;
  };
  controls().get('Send').onclick();
  controls().get('Share…').onclick();
  const message = invitationMessage(plan, link, 'Europe/London');
  assert.deepEqual(calls, [{title:message.subject, text:message.body, url:link}]);
  assert.equal(message.body.includes(link), false);
  assert.deepEqual(files, []);
  await Promise.resolve();
  assert.deepEqual(sent, [true]);
  controls().get('Calendar file').onclick();
  assert.equal(calls.length, 1);
  assert.equal(files[0].type, 'text/calendar');
  assert.ok((await files[0].text()).replace(/\r\n /g, '').includes('URL:' + link + '\r\n'));
});

test('planning with Show it on Home unticked makes a plan only its planner and guests see', async () => {
  globalThis.document = {createElement:tag => new Node(tag)};
  const ada = await person('Ada'), sent = [], kept = [];
  const parts = Object.fromEntries(['section', 'list', 'planner', 'form', 'title', 'when', 'zoneNote', 'status', 'onHome', 'submit', 'note'].map(name => [name, new Node()]));
  const panel = new Node('details');
  const plans = createHomePlans({...parts, request:async body => { sent.push(body); return {saved:true}; }, person:async () => ada, zone:() => 'Europe/London',
    now:() => START, refresh() {}, storage:null,
    invites:{own:me => kept.filter(plan => plan.person === me), planned:plan => kept.push(plan), forget:plan => kept.splice(kept.indexOf(plan), 1), panel:() => panel}});
  await plans.show([]);
  assert.equal(parts.onHome.hidden, true, 'a coordinator that keeps no guests is not offered the choice');
  await plans.show([], true);
  assert.equal(parts.onHome.hidden, false);
  assert.deepEqual([parts.submit.textContent, parts.note.textContent], [plansCopy.submit, plansCopy.open]);
  parts.onHome.checked = false;
  plans.redraw();
  assert.deepEqual([parts.submit.textContent, parts.note.textContent], [plansCopy.submitInvited, plansCopy.invitedOnly]);
  parts.title.value = 'Family quiz';
  parts.when.value = '2026-12-12T19:30';
  await parts.form.onsubmit({});
  assert.equal(sent[0].plan.invited, true);
  assert.equal(await provedPlan(sent[0].plan), true);
  assert.equal(parts.status.textContent, plansCopy.savedInvited);
  // Home's public list does not carry it; the planner's browser shows it from its own record, with the guest list.
  await plans.show([], true);
  const [card] = parts.list.children;
  assert.equal(card.children[0].textContent, 'Family quiz');
  assert.equal(card.children[1].textContent, plansCopy.invitedBadge);
  assert.equal(card.children[3].textContent, plansCopy.takeDown);
  assert.equal(card.children[5], panel);
  card.children[3].onclick();
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(sent[1].action, 'unplan');
  assert.deepEqual([parts.list.children.length, kept.length], [0, 0]);
  // A public plan of one's own carries the guest list too; someone else's does not.
  const eve = await person('Eve');
  await plans.show([await signPlan(ada, 'Open house', AT), await signPlan(eve, 'Eve\'s do', AT)], true);
  assert.deepEqual(parts.list.children.map(card => [card.children[0].textContent, card.children.length]).sort(), [['Eve\'s do', 5], ['Open house', 6]]);
  delete globalThis.document;
});

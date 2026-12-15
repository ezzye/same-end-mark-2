import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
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
const {proveOwner, provedOwner, sealFollow, openFollow, signFollowAcceptance, verifyFollowAcceptance} = await load('follow-proof.ts');
const {createPeopleLists, peopleListsCopy} = await load('people-lists.ts');
const {joinRequestCards, followRequestCopy, joinRequestCopy} = await load('join-requests.ts');

const roomA = 'a'.repeat(22), roomB = 'b'.repeat(22);
const person = () => createPersonStore({factory:new IDBFactory()}).load();
const key = letter => letter.repeat(42) + 'A';
const tokenHash = token => createHash('sha256').update(token).digest('hex');

test('an owner signs a room as theirs, and nobody else can claim it', async () => {
  const kit = await person(), ada = await person();
  const owned = {roomId:roomA, ...await proveOwner(kit, roomA)};
  assert.equal(await provedOwner(owned), true);
  assert.equal(await provedOwner({...owned, roomId:roomB}), false, 'the signature names the room');
  assert.equal(await provedOwner({...owned, person:ada.publicKey}), false, 'a room cannot borrow another owner\'s key');
  assert.equal(await provedOwner({roomId:roomA}), false);
  assert.match(owned.personSeal, /^[A-Za-z0-9_-]{87}$/);
  assert.equal(await provedOwner({...owned, personSeal:ada.sealPublic}), false, 'nobody can swap in a sealing key of their own');
  assert.equal(await verifyFollowAcceptance(owned.person, roomA, key('t'), owned.personProof), false,
    'publishing a room does not accept a follow request');
  assert.equal(await proveOwner({...kit, sealPublic:undefined}, roomA), undefined, 'without a sealing key a room publishes no owner');
});

test('a sealed follow request is valid only for its owner, room, receipt and display text', async () => {
  const kit = await person(), ada = await person(), eve = await person();
  const room = {roomId:roomA, ...await proveOwner(ada, roomA)};
  const name = 'Kit9', message = 'From the five-a-side 🥅';
  const wire = await sealFollow(kit, room, name, message);
  const {requestToken, ...envelope} = wire;
  const review = {...envelope, tokenHash:tokenHash(requestToken), name, message};
  assert.match(requestToken, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(Buffer.from(requestToken, 'base64url').toString('base64url'), requestToken);
  assert.match(envelope.sealKey, /^[A-Za-z0-9_-]{87}$/);
  assert.match(envelope.sealed, /^[A-Za-z0-9_-]{60,800}$/);
  assert.equal(JSON.stringify(wire).includes(kit.publicKey), false);
  assert.equal(Buffer.from(envelope.sealed, 'base64url').includes(Buffer.from(kit.publicKey)), false);
  assert.equal(await openFollow(ada, review, roomA), kit.publicKey);
  assert.equal(await openFollow(eve, review, roomA), undefined);
  assert.equal(await openFollow(ada, review, roomB), undefined);

  const again = await sealFollow(kit, room, name, message);
  assert.notEqual(again.requestToken, requestToken);
  assert.notEqual(again.sealKey, envelope.sealKey);
  assert.notEqual(again.sealed, envelope.sealed);
  assert.equal(await openFollow(ada, {...review, tokenHash:tokenHash(again.requestToken)}, roomA), undefined);
  assert.equal(await openFollow(ada, {...review, name:'Kit'}, roomA), undefined);
  assert.equal(await openFollow(ada, {...review, message:''}, roomA), undefined);
  assert.equal(await openFollow(ada, envelope, roomA), undefined);
  assert.equal(await sealFollow(kit, {roomId:roomA}, name, message), undefined);
  assert.equal(await sealFollow({nickname:'No key'}, room, name, message), undefined);
});

test('a follow acceptance matches the requested owner, room and saved receipt', async () => {
  const kit = await person(), ada = await person();
  const room = {roomId:roomA, ...await proveOwner(ada, roomA)};
  const {requestToken} = await sealFollow(kit, room, 'Kit9', '');
  const later = await sealFollow(kit, room, 'Kit9', '');
  const signature = await signFollowAcceptance(ada, roomA, tokenHash(requestToken));
  assert.equal(await verifyFollowAcceptance(ada.publicKey, roomA, requestToken, signature), true);
  assert.equal(await verifyFollowAcceptance(kit.publicKey, roomA, requestToken, signature), false);
  assert.equal(await verifyFollowAcceptance(ada.publicKey, roomB, requestToken, signature), false);
  assert.equal(await verifyFollowAcceptance(ada.publicKey, roomA, later.requestToken, signature), false);
  assert.equal(await verifyFollowAcceptance(ada.publicKey, roomA, requestToken, undefined), false);
  assert.equal(await signFollowAcceptance(ada, roomA, 'missing token hash'), undefined);
});

test('the lists live in this browser and are there on the next visit', async () => {
  const factory = new IDBFactory();
  await createPersonStore({factory}).rename('Kit9');
  let changes = 0;
  const store = createFollowStore({factory, now:() => 5, changed:() => changes++});
  await store.load();
  assert.equal(await store.add('followers', key('A'), '  Ada '), true);
  await store.add('followers', key('B'), 'Ben');
  await store.add('following', key('A'), 'Ada');
  assert.equal(await store.add('followers', 'not a key', 'Mallory'), false);
  assert.equal(store.has('followers', key('A')), true);
  assert.equal(store.has('followers', undefined), false);
  assert.deepEqual(store.list('followers'), [{key:key('A'), nickname:'Ada', since:5}, {key:key('B'), nickname:'Ben', since:5}]);
  assert.ok(changes >= 4);
  const again = createFollowStore({factory});
  assert.equal(again.has('followers', key('A')), false, 'nothing is known until the lists are read');
  await again.load();
  assert.deepEqual(again.list('followers').map(known => known.nickname), ['Ada', 'Ben']);
  assert.deepEqual(again.list('following').map(known => known.nickname), ['Ada']);
  assert.equal((await createPersonStore({factory}).load()).nickname, 'Kit9', 'the person kept beside the lists is untouched');
});

test('blocking someone stops them following; removing and unblocking put things back', async () => {
  const factory = new IDBFactory();
  const store = createFollowStore({factory});
  await store.add('followers', key('A'), 'Ada');
  await store.add('blocked', key('A'), 'Ada');
  assert.equal(store.has('followers', key('A')), false);
  assert.equal(store.has('blocked', key('A')), true);
  await store.remove('blocked', key('A'));
  await store.remove('blocked', key('A'));
  const again = createFollowStore({factory});
  await again.load();
  assert.deepEqual([again.list('followers'), again.list('blocked')], [[], []]);
});

test('a browser that already holds a person from the earlier release keeps them when the lists arrive', async () => {
  const factory = new IDBFactory();
  const before = await new Promise((resolve, reject) => {
    const open = factory.open('same-end-person', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('person');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => { open.result.close(); resolve(createPersonStore({factory}).rename('Kit9')); };
  });
  const store = createFollowStore({factory});
  await store.load();
  await store.add('following', key('A'), 'Ada');
  const after = await createPersonStore({factory}).load();
  assert.equal(after.publicKey, before.publicKey);
  assert.equal(after.nickname, 'Kit9');
});

test('without storage the lists last for the visit', async () => {
  const store = createFollowStore({factory:null});
  await store.load();
  await store.add('followers', key('A'), 'Ada');
  assert.equal(store.has('followers', key('A')), true);
});

class Element {
  constructor(tag) { this.tag = tag; this.children = []; this.dataset = {}; this.textContent = ''; this.hidden = false; this.attributes = new Map(); }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute(name, value) { this.attributes.set(name, value); }
}
test('People shows each list with the one thing you can do about a person', async () => {
  globalThis.document = {createElement:tag => new Element(tag)};
  const store = createFollowStore({factory:new IDBFactory()});
  const section = () => ({section:new Element('section'), list:new Element('ul')});
  const sections = {followers:section(), following:section(), blocked:section()};
  const lists = createPeopleLists(store, sections);
  assert.deepEqual(Object.values(sections).map(part => part.section.hidden), [true, true, true]);
  await store.add('followers', key('A'), 'Ada');
  await store.add('following', key('B'), '');
  lists.render();
  assert.deepEqual(Object.values(sections).map(part => part.section.hidden), [false, false, true]);
  const [name, remove] = sections.followers.list.children[0].children;
  assert.equal(name.textContent, 'Ada');
  assert.equal(remove.textContent, 'Remove');
  assert.equal(remove.attributes.get('aria-label'), 'Remove Ada');
  assert.equal(sections.following.list.children[0].children[0].textContent, peopleListsCopy.unnamed);
  assert.equal(sections.following.list.children[0].children[1].textContent, 'Unfollow');
  await remove.onclick();
  assert.equal(store.has('followers', key('A')), false);
  assert.equal(sections.followers.section.hidden, true);
});

test('only a successfully removed follower schedules a room publication', async () => {
  globalThis.document={createElement:tag=>new Element(tag)};
  const section=()=>({section:new Element('section'),list:new Element('ul')});
  const sections={followers:section(),following:section(),blocked:section()};
  let attempts=0,success=false,updates=0;
  const store={list:list=>list==='followers'?[{key:key('A'),nickname:'Ada',since:1}]:[],remove:async()=>{attempts++;return success}};
  createPeopleLists(store,sections,undefined,()=>true,()=>updates++);
  const button=sections.followers.list.children[0].children[1];
  await button.onclick();assert.equal(attempts,1);assert.equal(updates,0);
  success=true;await button.onclick();assert.equal(attempts,2);assert.equal(updates,1);
});

test('a proved request is a request to follow: Accept, Ignore or Block', async () => {
  globalThis.document = {createElement:tag => new Element(tag)};
  const requests = [
    {id:'1', name:'Kit9', message:'From the match', status:'pending', sealed:'s'.repeat(80), sealKey:'k'.repeat(87)},
    {id:'2', name:'Old page', status:'pending'},
    {id:'3', name:'Unopened', status:'pending', sealed:'t'.repeat(80), sealKey:'k'.repeat(87)},
  ];
  const decided = [], followDecisions = [], said = [];
  const cards = joinRequestCards(requests, {
    decide:async (id, decision) => { decided.push([id, decision]); }, invitation:() => '', say:words => said.push(words),
    follow:{proved:request => request.id === '1', decide:async (id, decision) => { followDecisions.push([id, decision]); }},
  });
  const labels = card => card.children.filter(node => node.tag === 'button').map(node => node.textContent);
  assert.equal(cards[0].children[2].textContent, followRequestCopy.wants);
  assert.deepEqual(labels(cards[0]).slice(0, 3), ['Accept', 'Ignore', 'Block']);
  assert.deepEqual(labels(cards[1]).slice(0, 2), [joinRequestCopy.letIn, joinRequestCopy.decline], 'a request without a key is answered as before');
  assert.deepEqual(labels(cards[2]).slice(0, 2), [joinRequestCopy.letIn, joinRequestCopy.decline], 'a request that did not open earns no follow');
  const press = label => cards[0].children.find(node => node.textContent === label).onclick();
  await press('Accept');
  assert.deepEqual([decided, followDecisions], [[], [['1', 'approved']]]);
  assert.equal(said.at(-1), followRequestCopy.accepted('Kit9'));
  await cards[1].children.find(node => node.textContent === joinRequestCopy.letIn).onclick();
  assert.deepEqual(decided, [['2', 'approved']]);
  const again = joinRequestCards(requests, {
    decide:async (id, decision) => { decided.push([id, decision]); }, invitation:() => '', say:words => said.push(words),
    follow:{proved:request => request.id === '1', decide:async (id, decision) => { followDecisions.push([id, decision]); }},
  });
  await again[0].children.find(node => node.textContent === 'Block').onclick();
  assert.deepEqual(followDecisions.at(-1), ['1', 'blocked']);
  const failing = joinRequestCards(requests, {decide:async () => { throw Error('offline'); }, invitation:() => '', say:words => said.push(words),
    follow:{proved:() => true, decide:async () => { throw Error('offline'); }}});
  const accept = failing[0].children.find(node => node.textContent === 'Accept');
  await accept.onclick();
  assert.equal(accept.disabled, false);
  assert.equal(said.at(-1), joinRequestCopy.failed);
});

const {createFollowerRooms} = await load('follower-rooms.ts');
const {openFollowRequest} = await load('follow-proof.ts');

test('a request carries the requester\'s sealing key to the owner alone, and the lists keep it', async () => {
  const owner = await person(), asker = await person();
  const sealed = await sealFollow(asker, {roomId:roomA, personSeal:owner.sealPublic}, 'Bo', '');
  const request = {sealed:sealed.sealed, sealKey:sealed.sealKey, tokenHash:tokenHash(sealed.requestToken), name:'Bo', message:''};
  assert.deepEqual(await openFollowRequest(owner, request, roomA), {person:asker.publicKey, seal:asker.sealPublic});
  assert.equal(await openFollow(owner, request, roomA), asker.publicKey, 'the earlier reading still works');
  assert.equal(await openFollowRequest(await person(), request, roomA), undefined);
  const oldClient = await sealFollow({...asker, sealPublic:undefined}, {roomId:roomA, personSeal:owner.sealPublic}, 'Bo', '');
  const oldRequest = {...request, sealed:oldClient.sealed, sealKey:oldClient.sealKey, tokenHash:tokenHash(oldClient.requestToken)};
  assert.deepEqual(await openFollowRequest(owner, oldRequest, roomA), {person:asker.publicKey},
    'earlier clients still prove identity without publishing a sealing key');

  const factory = new IDBFactory(), lists = createFollowStore({factory});
  await lists.add('followers', asker.publicKey, 'Bo', asker.sealPublic);
  await lists.add('followers', key('c'), 'Cy');
  assert.equal(await lists.setSeal('followers', key('c'), 'not a key'), false);
  assert.equal(await lists.setSeal('followers', key('z'), owner.sealPublic), false, 'a sealing key never adds anyone');
  assert.equal(await lists.setSeal('followers', key('c'), owner.sealPublic), true);
  await lists.add('followers', asker.publicKey, 'Bo again');
  const again = createFollowStore({factory});
  await again.load();
  assert.deepEqual(again.list('followers').map(({nickname, seal}) => [nickname, seal]), [['Bo again', asker.sealPublic], ['Cy', owner.sealPublic]],
    'a new nickname keeps the sealing key');
});

test('an owner and a follower work out the same daily handle, and nobody else can', async () => {
  const DAY = 86_400_000;
  const ada = {...await person(), nickname:'Ada'}, bo = await person(), cy = await person(), eve = await person();
  let now = 20_000 * DAY + 1000;
  const rooms = (me, lists) => createFollowerRooms({person:async () => me, follows:{list:list => lists[list] ?? []}, now:() => now});
  const known = (who, since = 1) => ({key:who.publicKey, nickname:'x', since, seal:who.sealPublic});
  const owner = rooms(ada, {followers:[known(bo), known(cy, 2), {key:key('n'), nickname:'old browser', since:3}]});
  const publication = await owner.publication(roomA);
  assert.equal(publication.host, 'Ada');
  assert.equal(publication.day, 20_000);
  assert.equal(await provedOwner({roomId:roomA, ...publication}), true);
  assert.equal(publication.handles.length, 2, 'a follower whose sealing key is not known yet has no handle');
  assert(publication.handles.every(handle => /^[A-Za-z0-9_-]{11}$/.test(handle)));
  const asks = async (me, owners) => rooms(me, {following:owners}).lookups();
  const [fromBo] = await asks(bo, [known(ada)]);
  assert.equal(fromBo.person, ada.publicKey);
  assert.equal(fromBo.handles.length, 2);
  assert(publication.handles.includes(fromBo.handles[0]), 'the follower\'s handle for today is one the owner published');
  const [fromCy] = await asks(cy, [known(ada)]);
  assert(publication.handles.includes(fromCy.handles[0]));
  assert.notEqual(fromBo.handles[0], fromCy.handles[0], 'each follower has their own');
  const [fromEve] = await asks(eve, [known(ada)]);
  assert.equal(publication.handles.includes(fromEve.handles[0]), false, 'someone the owner did not accept has no handle that works');
  const [wrongOwner] = await asks(bo, [{...known(ada), key:cy.publicKey}]);
  assert.equal(publication.handles.includes(wrongOwner.handles[0]), false, 'a handle is tied to the owner\'s own key');
  now += DAY;
  const tomorrow = await owner.publication(roomA);
  assert.equal(tomorrow.handles.some(handle => publication.handles.includes(handle)), false, 'handles change every day');
  const [later] = await asks(bo, [known(ada)]);
  assert(tomorrow.handles.includes(later.handles[0]));
  assert.equal(later.handles[1], fromBo.handles[0], 'yesterday\'s handle is offered too, for an owner who has been away');
  assert.deepEqual(await rooms({...ada, nickname:''}, {followers:[known(bo)]}).publication(roomA), {handles:[]}, 'a clear needs no person fields');
  const unnamed = await rooms({...ada,nickname:''},{followers:[]}).publication(roomA,'The sharer');
  assert.equal(unnamed.host,'The sharer');
  assert.deepEqual(unnamed.handles,[]);
  assert.equal(await provedOwner({roomId:roomA,...unnamed}),true,'a first follower can verify an unnamed owner');
  assert.deepEqual(await asks(bo, [{key:ada.publicKey, nickname:'Ada', since:1}]), [], 'no sealing key, nothing to ask with');
  const currentCard=rooms(bo,{following:[{key:ada.publicKey,nickname:'Ada',since:1}]});
  assert.deepEqual(await currentCard.handlesFor(known(ada)),later.handles,'a verified card can provide the key before saved discovery catches up');
  assert.deepEqual(await currentCard.handlesFor({...known(ada),seal:undefined}),[]);
  assert.equal((await asks(bo, Array.from({length:20}, (_, index) => known(ada, index)))).length, 16);
});

test('an invited proof cannot become a different invitation or an ordinary follow and vice versa',async()=>{
 const host=await person(),guest=await person(),invitationHash=tokenHash('private invitation');
 const owner=await proveOwner(host,roomA);
 const sign=async hash=>{
  const request=await sealFollow(guest,{roomId:roomA,...owner,invitationHash:hash},'May','');
  return {...request,name:'May',message:'',tokenHash:tokenHash(request.requestToken),invitationHash:hash};
 };
 const invited=await sign(invitationHash);
 assert.equal(await openFollow(host,invited,roomA),guest.publicKey);
 assert.equal(await openFollow(host,{...invited,invitationHash:tokenHash('other')},roomA),undefined);
 assert.equal(await openFollow(host,{...invited,invitationHash:undefined},roomA),undefined);
 assert.equal(await openFollow(host,{...await sign(),invitationHash},roomA),undefined);
});
test('a local invitation records just one verified person and retry cannot undo removal or a block',async()=>{
 const factory=new IDBFactory(),address=createFollowStore({factory}),hash=tokenHash('ticket'),claim=tokenHash('receipt');
 const may=key('A'),other=key('B');
 const accept=(who=may,id=claim,room=roomA)=>address.acceptInvited(room,hash,id,who,'may123');
 assert.equal(await accept(),'declined');
 assert.ok(await address.registerInvitation(roomA,hash,'Aunt May'));
 assert.equal(await accept(may,claim,roomB),'declined');
 assert.deepEqual(await Promise.all([accept(),accept(other,tokenHash('second'))]),['approved','declined']);
 assert.equal(address.list('followers')[0].nickname,'Aunt May (may123)');
 assert.equal(address.list('followers').length,1);
 assert.equal(await accept(),'approved');
 assert.ok(await address.remove('followers',may));
 assert.ok(await address.registerInvitation(roomA,hash,'Reissued'));
 assert.equal(await accept(),'declined');
 assert.ok(await address.add('blocked',may,'May'));
 assert.ok(await address.registerInvitation(roomB,hash,'Aunt May'));
 assert.equal(await accept(may,claim,roomB),'declined');
 assert.ok(await address.remove('blocked',may));
 assert.equal(await accept(may,claim,roomB),'declined');
 assert.equal(address.list('followers').length,0);
});

import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {build} from 'esbuild';
import 'fake-indexeddb/auto';

const compiled = await build({
  stdin:{contents:`export * from './src/programme-still-room'; export {openSocialFeedDisk,deleteSocialFeedDisk,collectExpiredProgrammeStills} from './src/social-feed-disk'; export * from './src/programme-still-contract'; export {createSourceIdentity,randomKey} from './src/authority'; export {buildObjectInfo} from './src/object-integrity';`,resolveDir:process.cwd()},
  bundle:true,platform:'node',format:'esm',write:false,
});
const {createProgrammeStillRoom, createSourceIdentity, randomKey, buildObjectInfo, signProgrammeStillCard,
  validateProgrammeStillCard, PROGRAMME_STILL_LIMIT, openSocialFeedDisk, deleteSocialFeedDisk, collectExpiredProgrammeStills} = await import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].contents).toString('base64')}`);

const digest = (algorithm,bytes) => createHash(algorithm).update(bytes).digest('hex');
async function put(input) {
  const {bytes,...meta} = input;
  const {info} = await buildObjectInfo(bytes);
  return {...meta,lengthBytes:bytes.length,infoHash:digest('sha1',info),sha256:digest('sha256',bytes)};
}

// Synthetic JPEG container. Tests cover the transport contract and integrity, without pixel decoding.
function jpeg(value) {
  const segment = (marker,data) => [255,marker,0,data.length+2,...data];
  const table = [0,1,...Array(15).fill(0),0];
  return Uint8Array.from([255,216,...segment(0xdb,[0,...Array(64).fill(1)]),...segment(0xc4,[...table,16,...table.slice(1)]),
    ...segment(0xc0,[8,0,18,0,32,1,1,17,0]),...segment(0xda,[1,1,0,0,63,0]),value,1,255,217]);
}
const caption = 'A burst of activity in the shared programme.';
function capture(value,capturedAtMs = Date.now()) {
  return {bytes:jpeg(value),width:32,height:18,capturedAtMs,caption};
}
const signal = () => new AbortController().signal;

async function fixture(t,{now,drop} = {}) {
  const identity = await createSourceIdentity();
  const scope = {roomId:randomKey().slice(0,22),sourceKey:identity.publicKey,roomExpiresAtMs:Date.now()+60_000};
  const people = new Map();
  const chat = [], transfers = [];
  function member(id,options = {}) {
    const arrivals = [];
    const room = createProgrammeStillRoom(card => arrivals.push(card),now);
    const peers = new Set();
    const engine = {put,async fetch(descriptor,suppliers,abort) {
      transfers.push({id,suppliers,hash:descriptor.infoHash});
      if (options.fetch) return options.fetch(descriptor,suppliers,abort);
      for (const peer of suppliers) {
        const object = await people.get(peer).room.loadObject(descriptor.infoHash);
        if (object) return object.bytes;
      }
      throw Error('No authorised supplier');
    }};
    const state = {room,peers,arrivals,forward:options.host || false,current:true};
    const context = {...scope,engine,privateKey:options.host ? identity.privateKey : undefined,selected:options.selected,retained:options.retained,canOfferPost:options.canOfferPost,
      current:() => state.current,canForward:() => state.forward,changed() {},peers:() => [...peers],
      send(peer,raw) {
        const message = {peer,from:id,frame:JSON.parse(raw)};
        chat.push(message);
        if (!drop?.(message)) people.get(peer)?.room.receive(id,raw);
        return true;
      }};
    people.set(id,state);
    room.attach(context);
    t.after(() => room.clear());
    return {...state,state,context,id};
  }
  function connect(a,b) {
    a.peers.add(b.id); b.peers.add(a.id);
    a.room.ready(b.id); b.room.ready(a.id);
  }
  function disconnect(a,b) {
    a.peers.delete(b.id); b.peers.delete(a.id);
    a.room.forgetPeer(b.id); b.room.forgetPeer(a.id);
  }
  return {identity,scope,member,connect,disconnect,chat,transfers};
}

test('a signed standalone caption arrives without a clip or image transfer; a late viewer asks for the exact linked card first',async t => {
  const f = await fixture(t);
  const host = f.member('host',{host:true}), viewer = f.member('viewer');
  f.connect(host,viewer);
  const card = await host.room.publish(capture(1),signal());
  const newer = await host.room.publish(capture(2),signal());
  assert.equal(viewer.arrivals.length,2);
  assert.deepEqual(viewer.room.object(card.stillId),card);
  assert.equal(card.caption,caption);
  assert.equal(viewer.room.available(card.stillId),1);
  assert.equal(viewer.room.has(card.stillId),false);
  assert.equal(f.transfers.length,0);
  assert(f.chat.every(({frame}) => !Object.hasOwn(frame,'bytes') && !Object.hasOwn(frame,'clipId')));

  const newcomer = f.member('newcomer',{selected:() => card.stillId});
  f.connect(newcomer,host);
  assert.equal(newcomer.arrivals[0].stillId,card.stillId);
  assert.deepEqual(newcomer.room.object(newer.stillId),newer);
  const data = await newcomer.room.download(card.stillId,signal());
  assert.deepEqual(data,jpeg(1));
  assert.deepEqual(f.transfers,[{id:'newcomer',suppliers:['host'],hash:card.imageDescriptor.infoHash}]);
  data.fill(0);
  assert.deepEqual(await newcomer.room.download(card.stillId,signal(),true),jpeg(1));
  assert.equal(await newcomer.room.loadObject(card.imageDescriptor.infoHash),undefined);
});

test('a retained peer can supply verified bytes after the source leaves; a room change clears the local authority',async t => {
  const f = await fixture(t);
  const host = f.member('host',{host:true}), forward = f.member('forward');
  forward.state.forward = true;
  f.connect(host,forward);
  const card = await host.room.publish(capture(3),signal());
  const {infoHash} = card.imageDescriptor;
  await forward.room.download(card.stillId,signal());
  f.disconnect(host,forward);
  const late = f.member('late');
  f.connect(late,forward);
  assert.deepEqual(await late.room.download(card.stillId,signal()),jpeg(3));
  assert.deepEqual(f.transfers.at(-1).suppliers,['forward']);

  forward.room.detach();
  assert.equal(forward.room.has(card.stillId),true);
  assert.equal(forward.room.canServeHash(infoHash),false);
  forward.room.attach({...forward.context,engine:{put}});
  assert.equal(forward.room.canServeHash(infoHash),true);
  assert.deepEqual((await forward.room.loadObject(infoHash)).bytes,jpeg(3));
  forward.state.forward = false;
  assert.equal(await forward.room.authorizeObject(infoHash),false);
  forward.room.attach({...forward.context,roomId:'X'.repeat(22)});
  assert.equal(forward.room.has(card.stillId),false);
});

test('a room photo removed from the page is excluded from legacy offers and transfers',async t=>{
  const f=await fixture(t),removed=new Set();
  const host=f.member('host',{host:true,canOfferPost:id=>!removed.has(id)}),viewer=f.member('viewer');
  f.connect(host,viewer);
  const card=await host.room.publish(capture(3),signal()),hash=card.imageDescriptor.infoHash;
  assert.equal(host.room.canSend(viewer.id,JSON.stringify(card)),true);
  assert.equal(await host.room.authorizeObject(hash),true);
  removed.add(card.stillId);
  assert.equal(host.room.canSend(viewer.id,JSON.stringify(card)),false);
  assert.equal(await host.room.authorizeObject(hash),false);
  assert.equal(await host.room.loadObject(hash),undefined);
  const newcomer=f.member('newcomer',{selected:()=>card.stillId});
  f.connect(host,newcomer);
  assert.deepEqual(newcomer.arrivals,[]);
});

test('signature and scope reject tampered descriptions, other sources and malformed descriptors',async t => {
  const f = await fixture(t);
  const host = f.member('host',{host:true}), viewer = f.member('viewer');
  const card = await host.room.publish(capture(4),signal());
  const {signature,...unsigned} = card;
  const attacker = await createSourceIdentity();
  const fake = await signProgrammeStillCard({...unsigned,caption:'Wrong caption.'},attacker.privateKey);
  viewer.peers.add(host.id);
  viewer.room.receive(host.id,JSON.stringify({type:'programme-still-hello'}));
  for (const invalid of [fake,{...card,caption:'Different words.'},{...card,sourceKey:attacker.publicKey},
    {...card,roomId:'X'.repeat(22)},{...card,bytes:[1]},{...card,expiresAtMs:Date.now()-1},{...card,width:641},
    {...card,imageDescriptor:{...card.imageDescriptor,lengthBytes:48*1024+1}}, {...card,signature:''}]) {
    assert.throws(() => validateProgrammeStillCard(invalid,f.scope));
    assert(viewer.room.receive(host.id,JSON.stringify(invalid)));
  }
  assert.deepEqual(viewer.room.list(),[]);
  viewer.room.receive(host.id,JSON.stringify(card));
  assert.deepEqual(viewer.room.list(),[card]);
  viewer.room.receive(host.id,JSON.stringify(card));
  assert.equal(viewer.arrivals.length,1);
});

test('a valid JPEG envelope with the wrong digest is never retained or offered',async t => {
  const f = await fixture(t);
  const host = f.member('host',{host:true}), viewer = f.member('viewer',{fetch:async () => jpeg(9)});
  viewer.state.forward = true;
  f.connect(host,viewer);
  const card = await host.room.publish(capture(6),signal());
  await assert.rejects(viewer.room.download(card.stillId,signal()),/integrity/);
  assert.equal(viewer.room.has(card.stillId),false);
  assert.equal(viewer.room.canServeHash(card.imageDescriptor.infoHash),false);
  assert(!f.chat.some(x => x.from === viewer.id && x.frame.type === 'programme-still-card'));
});

test('disconnect cancels a transfer before a late result can enter a renewed room attachment',async t => {
  const f = await fixture(t);
  const host = f.member('host',{host:true});
  let complete, fetchSignal;
  const viewer = f.member('viewer',{fetch:(_descriptor,_suppliers,abort) => {
    fetchSignal = abort;
    return new Promise(resolve => { complete = resolve; });
  }});
  f.connect(host,viewer);
  const card = await host.room.publish(capture(7),signal());
  const pending = viewer.room.download(card.stillId,signal());
  viewer.room.detach();
  assert(fetchSignal.aborted);
  viewer.room.attach({...viewer.context});
  complete(jpeg(7));
  await assert.rejects(pending,{name:'AbortError'});
  assert.equal(viewer.room.has(card.stillId),false);
});

test('retained cards stay bounded, exact replays stay deduplicated and stale captions do not displace newer cards',async t => {
  const f = await fixture(t);
  const host = f.member('host',{host:true});
  const firstTime = Date.now()-PROGRAMME_STILL_LIMIT-5;
  const first = await host.room.publish(capture(1,firstTime),signal());
  await assert.rejects(host.room.publish(capture(1),signal()),/duplicate/);
  for (let i=1;i<=PROGRAMME_STILL_LIMIT;i++) await host.room.publish(capture(i+1,firstTime+i),signal());
  assert.equal(host.room.list().length,PROGRAMME_STILL_LIMIT);
  assert.equal(host.room.object(first.stillId),undefined);
  assert.equal(host.room.canServeHash(first.imageDescriptor.infoHash),false);
  const peer = f.member('peer');
  f.connect(host,peer);
  host.room.receive(peer.id,JSON.stringify(first));
  assert.equal(host.room.object(first.stillId),undefined);
  assert.equal(host.arrivals.length,PROGRAMME_STILL_LIMIT+1);
});

test('repair resends only unacknowledged metadata; a three-minute warm sweep is quiet',async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  let at = 0, dropFirst = true;
  const f = await fixture(t,{now:() => at,drop:message => {
    if (message.peer !== 'missed' || message.frame.type !== 'programme-still-card' || !dropFirst) return false;
    dropFirst = false;
    return true;
  }});
  const host = f.member('host',{host:true}), warm = f.member('warm'), missed = f.member('missed');
  f.connect(host,warm);
  f.connect(host,missed);
  host.room.tick();
  const card = await host.room.publish(capture(8),signal());
  assert(warm.room.object(card.stillId));
  assert.equal(missed.room.object(card.stillId),undefined);
  assert.equal(host.room.available(card.stillId),0,'a receipt is not a supplier');
  const fullOffers = () => f.chat.filter(message => message.frame.type === 'programme-still-card').map(message => message.peer);
  assert.deepEqual(fullOffers(),['warm','missed']);

  at = 45_000;
  host.room.tick();
  t.mock.timers.tick(500);
  assert.deepEqual(missed.room.object(card.stillId),card);
  assert.deepEqual(fullOffers(),['warm','missed','missed']);

  for (let sweep = 0; sweep<4; sweep++) {
    at += 45_000;
    host.room.tick();
    t.mock.timers.tick(500);
  }
  assert.deepEqual(fullOffers(),['warm','missed','missed']);
  assert.equal(f.transfers.length,0);

  f.disconnect(host,missed);
  assert.equal(missed.room.available(card.stillId),0);
  f.connect(host,missed);
  assert.equal(missed.room.available(card.stillId),1);
  assert.deepEqual(fullOffers(),['warm','missed','missed','missed']);
});

test('signed photos and verified JPEGs survive closing and a returned owner can supply them to a late guest',async t=>{
  const f=await fixture(t),{roomId,sourceKey,roomExpiresAtMs}=f.scope;
  const open=()=>openSocialFeedDisk(roomId,sourceKey);
  let disk=await open();
  t.after(async()=>{disk.close();await deleteSocialFeedDisk(roomId,sourceKey)});
  const writes=[];
  const host=f.member('host',{host:true,retained:copy=>writes.push(disk.saveProgrammeStill(copy,roomExpiresAtMs))});
  const older=await host.room.publish(capture(1,Date.now()-1000),signal());
  const newer=await host.room.publish(capture(2),signal());
  await Promise.all(writes);
  // Late metadata must not replace an already verified JPEG.
  await disk.saveProgrammeStill({card:older},roomExpiresAtMs);
  assert.deepEqual(await disk.savedStills(),[]);
  assert.deepEqual(await disk.savedAudio(),[]);
  host.room.clear();
  disk.close();

  disk=await open();
  const copies=await disk.savedProgrammeStills(roomExpiresAtMs);
  assert.deepEqual(copies.map(({card})=>card.caption),[caption,caption]);
  assert.deepEqual(copies.map(({card})=>card.stillId),[older.stillId,newer.stillId]);
  const returned=f.member('returned',{host:true}), guest=f.member('guest');
  f.connect(returned,guest);
  await returned.room.restoreLocal(copies,()=>true);
  await returned.room.restoreLocal(copies,()=>true);
  assert.deepEqual(returned.arrivals,[older,newer],'restored photos retain their original IDs and are added once');
  assert.deepEqual(await returned.room.download(older.stillId,signal(),true),jpeg(1));
  assert.equal(guest.room.available(older.stillId),1,'a verified restored copy is advertised over the existing peer lane');
  assert.deepEqual(await guest.room.download(older.stillId,signal()),jpeg(1));
  assert.deepEqual(f.transfers.at(-1).suppliers,['returned']);
  await deleteSocialFeedDisk(roomId,sourceKey);
  await assert.rejects(disk.saveProgrammeStill({card:older,bytes:jpeg(1)},roomExpiresAtMs),/changed/);
  await assert.rejects(disk.savedProgrammeStills(roomExpiresAtMs),/changed/);
  disk.close();
  disk=await open();
  assert.deepEqual(await disk.savedProgrammeStills(roomExpiresAtMs),[]);
});

test('saved captions survive damaged JPEGs but cannot advertise unverified bytes or cross room expiry',async t=>{
  const f=await fixture(t),{roomId,sourceKey,roomExpiresAtMs}=f.scope;
  const host=f.member('host',{host:true}), card=await host.room.publish(capture(3),signal());
  const disk=await openSocialFeedDisk(roomId,sourceKey);
  t.after(async()=>{disk.close();await deleteSocialFeedDisk(roomId,sourceKey)});
  const other=await openSocialFeedDisk('X'.repeat(22),sourceKey);
  t.after(async()=>{other.close();await deleteSocialFeedDisk('X'.repeat(22),sourceKey)});
  assert.deepEqual(await other.savedProgrammeStills(roomExpiresAtMs),[]);
  await assert.rejects(other.saveProgrammeStill({card,bytes:jpeg(3)},roomExpiresAtMs),/Invalid programme still/);
  await assert.rejects(disk.saveProgrammeStill({card,bytes:jpeg(4)},roomExpiresAtMs),/integrity/);
  await disk.saveProgrammeStill({card,bytes:jpeg(3)},roomExpiresAtMs);
  const db=await new Promise((resolve,reject)=>{
    const request=indexedDB.open('same-end-social-feed-v1');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
  await new Promise((resolve,reject)=>{
    const tx=db.transaction('audio','readwrite');
    tx.objectStore('audio').put({ns:JSON.stringify([roomId,sourceKey]),id:'still:programme:'+card.stillId,
      sourceKey,until:card.expiresAtMs,card,bytes:jpeg(4)});
    tx.oncomplete=resolve;
    tx.onerror=()=>reject(tx.error);
  });
  db.close();
  const copies=await disk.savedProgrammeStills(roomExpiresAtMs);
  assert.deepEqual(copies,[{card,bytes:undefined}]);
  const returned=f.member('returned',{host:true}), guest=f.member('guest');
  f.connect(returned,guest);
  await returned.room.restoreLocal(copies,()=>false);
  assert.deepEqual(returned.room.list(),[]);
  await returned.room.restoreLocal(copies,()=>true);
  assert.deepEqual(returned.room.list(),[card]);
  assert.equal(returned.room.canServeHash(card.imageDescriptor.infoHash),false);
  assert.equal(guest.room.object(card.stillId),undefined);
  assert.deepEqual(await disk.savedProgrammeStills(roomExpiresAtMs-1),[]);
  t.mock.method(Date,'now',()=>roomExpiresAtMs);
  assert.deepEqual(await disk.savedProgrammeStills(roomExpiresAtMs),[]);
});

test('a guest saves signed photo words first and upgrades its own copy only after a verified peer download',async t=>{
  const f=await fixture(t),{roomId,sourceKey,roomExpiresAtMs}=f.scope;
  const disk=await openSocialFeedDisk(roomId,sourceKey);
  t.after(async()=>{disk.close();await deleteSocialFeedDisk(roomId,sourceKey)});
  const writes=[];
  const host=f.member('host',{host:true});
  const guest=f.member('guest',{retained:copy=>writes.push(disk.saveProgrammeStill(copy,roomExpiresAtMs))});
  f.connect(host,guest);
  const card=await host.room.publish(capture(5),signal());
  await Promise.all(writes);
  assert.deepEqual(await disk.savedProgrammeStills(roomExpiresAtMs),[{card,bytes:undefined}]);
  assert.deepEqual(f.transfers,[]);
  await guest.room.download(card.stillId,signal());
  await Promise.all(writes);
  assert.deepEqual(await disk.savedProgrammeStills(roomExpiresAtMs),[{card,bytes:jpeg(5)}]);
});

test('the startup cleanup erases expired programme JPEGs and leaves live photos and other assets alone',async t=>{
  const f=await fixture(t),{roomId,sourceKey,roomExpiresAtMs}=f.scope;
  const host=f.member('host',{host:true});
  const expired=await host.room.publish(capture(6),signal());
  const {signature,...fields}=await host.room.publish(capture(7),signal());
  const live=await signProgrammeStillCard({...fields,expiresAtMs:roomExpiresAtMs+5000},f.identity.privateKey);
  const disk=await openSocialFeedDisk(roomId,sourceKey);
  t.after(async()=>{disk.close();await deleteSocialFeedDisk(roomId,sourceKey)});
  await disk.saveProgrammeStill({card:expired,bytes:jpeg(6)},live.expiresAtMs);
  await disk.saveProgrammeStill({card:live,bytes:jpeg(7)},live.expiresAtMs);
  const db=await new Promise((resolve,reject)=>{
    const request=indexedDB.open('same-end-social-feed-v1');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
  t.after(()=>db.close());
  const ns=JSON.stringify([roomId,sourceKey]),legacyId='still:other';
  await new Promise((resolve,reject)=>{
    const tx=db.transaction('audio','readwrite');
    tx.objectStore('audio').put({ns,id:legacyId,sourceKey,until:expired.expiresAtMs});
    tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);
  });
  t.mock.method(Date,'now',()=>roomExpiresAtMs);
  await collectExpiredProgrammeStills();
  const ids=await new Promise((resolve,reject)=>{
    const request=db.transaction('audio','readonly').objectStore('audio').getAllKeys();
    request.onsuccess=()=>resolve(request.result.filter(key=>key[0]===ns).map(key=>key[1]));
    request.onerror=()=>reject(request.error);
  });
  assert.deepEqual(ids.sort(),[legacyId,'still:programme:'+live.stillId].sort());
});

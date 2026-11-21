import {roomStorageKey} from '../room-storage-key.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {publisherPayload} from '../publisher-contract.mjs';import {createPublisherRegistry} from '../publisher-client-registry.mjs';import {makeAdapter} from '../infra/aws-control.mjs';
const pair=()=>{const {publicKey,privateKey}=generateKeyPairSync('ed25519');return {publicKey:publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('base64url'),privateKey}};
const digest=s=>createHash('sha256').update(s).digest('hex');
const sync=(client,snapshot)=>{const {nonce}=client.beginSync();return client.reconcile({...snapshot,syncNonce:nonce})};
function setup(){let time=1700000000000;const db=new Map(),sent=[];const store={async get(k){return structuredClone(db.get(k)||null)},async transact(ops){if(ops.some(o=>db.get(o.key)?.version!==o.expected))return false;for(const o of ops)if(!o.check){if(o.remove)db.delete(o.key);else db.set(o.key,{version:(o.expected??0)+1,data:structuredClone(o.data)})}return true}};const origin='https://example.test',owner=pair(),secret='s'.repeat(43);const make=()=>makeAdapter({store,secret,signalUrl:'wss://example.test/x',now:()=>time,post:async(id,msg)=>sent.push([id,JSON.parse(msg)]),disconnect:async()=>{},readAsset:async()=>''});let run=make();const http=async(path,body,extra={})=>run({rawPath:path,headers:{origin,...extra},body:JSON.stringify(body),requestContext:{domainName:'example.test',http:{method:'POST'}}});const socket=(id,m)=>run({requestContext:{routeKey:'$default',connectionId:id},body:JSON.stringify(m)});const close=id=>run({requestContext:{routeKey:'$disconnect',connectionId:id}});const last=(id,type)=>sent.filter(([x,m])=>x===id&&m.type===type).at(-1)?.[1];return {db,sent,store,owner,http,socket,close,last,now:()=>time,advance:ms=>time+=ms,restart:()=>run=make(),async create(){return JSON.parse((await http('/api/rooms',{sourceKey:owner.publicKey,profile:'semk2-room/1'},{'x-create-key':secret})).body)},async join(room,id,token,session){const base={roomId:room.roomId,token,sourceKey:owner.publicKey,forwarding:true,profile:room.profile,roomChatVersion:1};const t=JSON.parse((await http('/api/socket-ticket',{...base,...(session?{viewerSessionKey:session}:{})})).body).ticket;assert.ok(t);assert.equal((await run({requestContext:{routeKey:'$connect',connectionId:id},headers:{origin,'sec-websocket-protocol':`semk2, ${t}`}})).statusCode,200);assert.equal((await socket(id,{type:'auth',...base})).statusCode,200);return last(id,'welcome').selfId},record(room,member,sourceKey,generation,action='grant'){const body={version:'semk2-publisher/1',roomId:room.roomId,member:digest(member),sourceKey,generation,action,issuedAtMs:time,expiresAtMs:Math.min(time+120000,room.expiresAtMs)};return {...body,signature:sign(null,publisherPayload(body),owner.privateKey).toString('base64url')}}};}
test('signed registry rejects replay, forged signatures, source theft, excessive slots and absent members',async()=>{
 const {applyPublisherRecord,publisherSnapshot}=await import('../infra/publisher-registry.mjs');const f=setup(),owner=f.owner,now=f.now(),r={roomId:'room',sourceKey:owner.publicKey,expiresAtMs:now+300000,members:{},membershipRevision:0};const sessions=Array.from({length:9},(_,i)=>String(i).repeat(43));const keys=sessions.map(()=>pair());sessions.forEach((s,i)=>r.members[i]={id:`peer${i}`,role:'viewer',ready:true,sessionHash:digest(s)});const room={roomId:r.roomId,expiresAtMs:r.expiresAtMs};const grant=i=>f.record(room,sessions[i],keys[i].publicKey,1);const first=grant(0);applyPublisherRecord(r,first,now);assert.throws(()=>applyPublisherRecord(r,first,now),/generation/);const forgery={...grant(1),sourceKey:keys[0].publicKey};assert.throws(()=>applyPublisherRecord(r,forgery,now),/signature/);const theft=f.record(room,sessions[1],keys[0].publicKey,1);assert.throws(()=>applyPublisherRecord(r,theft,now),/bound/);delete r.members[1];assert.throws(()=>applyPublisherRecord(r,grant(1),now),/unavailable/);r.members[1]={id:'peer1',role:'viewer',ready:true,sessionHash:digest(sessions[1])};for(let i=1;i<8;i++)applyPublisherRecord(r,grant(i),now);assert.throws(()=>applyPublisherRecord(r,grant(8),now),/full/);const changed=f.record(room,sessions[0],keys[8].publicKey,2);assert.throws(()=>applyPublisherRecord(r,changed,now),/rotation/);assert.equal(publisherSnapshot(r,now).records.length,8);
});

test('client fences old snapshots, peer spoofing, expired tracker freshness and conflicting records',async()=>{
 const {applyPublisherRecord,publisherSnapshot}=await import('../infra/publisher-registry.mjs');const f=setup(),now=f.now(),session='x'.repeat(43),p=pair(),r={roomId:'room',sourceKey:f.owner.publicKey,expiresAtMs:now+300000,members:{x:{id:'peer',role:'viewer',ready:true,sessionHash:digest(session)}},membershipRevision:1};applyPublisherRecord(r,f.record(r,session,p.publicKey,1),now);const c=createPublisherRegistry({roomId:r.roomId,ownerKey:r.sourceKey,roomExpiresAtMs:r.expiresAtMs,now:f.now,monotonic:f.now,isPeerCurrent:()=>true});const s=publisherSnapshot(r,now),q={member:digest(session),sourceKey:p.publicKey,generation:1,peerId:'peer',peerGeneration:1};sync(c,s);assert.equal(c.mayPublish(q),true);assert.equal(c.mayPublish({...q,peerId:'other'}),false);assert.equal(c.mayPublish({...q,generation:2}),false);const bad=structuredClone(s);bad.active[0].peerId='other';assert.throws(()=>c.reconcile(bad),/Conflicting/);r.membershipRevision=2;const next=publisherSnapshot(r,now);c.reconcile(next);assert.equal(c.reconcile(s),false);c.peerLeft('peer',3);assert.equal(c.mayPublish(q),false);f.advance(30001);assert.equal(c.mayPublish(q),false);assert.equal(c.mayPublish(q),false);
});
test('leave revision fences delayed snapshots and current peer generation',()=>{
 const f=setup(),now=f.now(),session='y'.repeat(43),p=pair(),member=digest(session),r={roomId:'room',sourceKey:f.owner.publicKey,expiresAtMs:now+300000,members:{x:{id:'peer',role:'viewer',ready:true,sessionHash:member}},membershipRevision:1};let liveGeneration=1;
 return import('../infra/publisher-registry.mjs').then(({applyPublisherRecord,publisherSnapshot})=>{applyPublisherRecord(r,f.record(r,session,p.publicKey,1),now);const c=createPublisherRegistry({roomId:r.roomId,ownerKey:r.sourceKey,roomExpiresAtMs:r.expiresAtMs,now:f.now,monotonic:f.now,isPeerCurrent:(id,m,g)=>id==='peer'&&m===member&&g===liveGeneration});const q={member,sourceKey:p.publicKey,generation:1,peerId:'peer',peerGeneration:1};const first=publisherSnapshot(r,now);sync(c,first);assert.equal(c.mayPublish(q),true);c.peerLeft('peer',3);r.membershipRevision=2;const delayed=publisherSnapshot(r,now+1);assert.equal(c.reconcile(delayed),false);assert.equal(c.mayPublish(q),false);r.membershipRevision=3;assert.throws(()=>c.reconcile(publisherSnapshot(r,now+2)),/Departed/);liveGeneration=2;assert.equal(c.mayPublish(q),false);delete r.members.x;r.membershipRevision=4;c.reconcile(publisherSnapshot(r,now+3));assert.equal(c.mayPublish({...q,peerGeneration:2}),false)});
});

test('clock skew, rollback, paused monotonic clock and duplicate snapshots cannot extend a grant',async()=>{
 const {applyPublisherRecord,publisherSnapshot}=await import('../infra/publisher-registry.mjs');const f=setup(),t=f.now(),session='z'.repeat(43),p=pair(),member=digest(session),r={roomId:'room',sourceKey:f.owner.publicKey,expiresAtMs:t+300000,members:{x:{id:'peer',role:'viewer',ready:true,sessionHash:member}},membershipRevision:1};applyPublisherRecord(r,f.record(r,session,p.publicKey,1),t);const s=publisherSnapshot(r,t),q={member,sourceKey:p.publicKey,generation:1,peerId:'peer',peerGeneration:1};
 for(const skew of [-600000,600000]){let wall=t+skew,mono=0;const c=createPublisherRegistry({roomId:r.roomId,ownerKey:r.sourceKey,roomExpiresAtMs:r.expiresAtMs,now:()=>wall,monotonic:()=>mono,isPeerCurrent:()=>true});sync(c,s);assert.equal(c.mayPublish(q),true);wall+=30000;assert.equal(c.mayPublish(q),false);c.reconcile(s);assert.equal(c.mayPublish(q),false);wall-=29999;assert.equal(c.mayPublish(q),false);c.clear();assert.throws(()=>c.reconcile(s),/rollback/)}
 let wall=t,mono=0;const c=createPublisherRegistry({roomId:r.roomId,ownerKey:r.sourceKey,roomExpiresAtMs:r.expiresAtMs,now:()=>wall,monotonic:()=>mono,isPeerCurrent:()=>true,maxAgeMs:30000});sync(c,s);wall+=120001;mono+=120001;assert.equal(c.mayPublish(q),false);wall=t+1;mono+=1;assert.equal(c.mayPublish(q),false);assert.throws(()=>c.reconcile(s),/rollback/);
});
test('sync challenge rejects replay and charges the complete request delay to freshness',async()=>{
 const {applyPublisherRecord,publisherSnapshot}=await import('../infra/publisher-registry.mjs');const f=setup(),t=f.now(),session='v'.repeat(43),source=pair(),member=digest(session),r={roomId:'room',sourceKey:f.owner.publicKey,expiresAtMs:t+300000,members:{x:{id:'peer',role:'viewer',ready:true,sessionHash:member}},membershipRevision:1};applyPublisherRecord(r,f.record(r,session,source.publicKey,1),t);const s=publisherSnapshot(r,t),q={member,sourceKey:source.publicKey,generation:1,peerId:'peer',peerGeneration:1};let wall=t,mono=0;const c=createPublisherRegistry({roomId:r.roomId,ownerKey:r.sourceKey,roomExpiresAtMs:r.expiresAtMs,now:()=>wall,monotonic:()=>mono,isPeerCurrent:()=>true});assert.throws(()=>c.reconcile(s),/sync required/);const {nonce}=c.beginSync();wall+=29000;mono+=29000;c.reconcile({...s,syncNonce:nonce});assert.equal(c.mayPublish(q),true);assert.throws(()=>c.reconcile({...s,syncNonce:nonce}),/Unmatched/);wall+=1001;mono+=1001;assert.equal(c.mayPublish(q),false);const next=c.beginSync();wall+=30000;mono+=30000;assert.throws(()=>c.reconcile({...s,asOfMs:t+59001,syncNonce:next.nonce}),/timed out/);
});
test('owner grants and revokes with coordinator time despite independent clock skew',async()=>{
 const {applyPublisherRecord,publisherSnapshot}=await import('../infra/publisher-registry.mjs');
 for(const skew of [-600000,600000]){const f=setup(),t=f.now(),session='w'.repeat(43),source=pair(),member=digest(session),room={roomId:'room',sourceKey:f.owner.publicKey,expiresAtMs:t+300000,members:{p:{id:'peer',role:'viewer',ready:true,sessionHash:member}},membershipRevision:1};let wall=t+skew,mono=100,server=t,ownerLive=true,peerLive=true,submitted=[];const c=createPublisherRegistry({roomId:room.roomId,ownerKey:room.sourceKey,roomExpiresAtMs:room.expiresAtMs,now:()=>wall,monotonic:()=>mono,isPeerCurrent:(p,m,g)=>peerLive&&p==='peer'&&m===member&&g===7,isSelfCurrent:(p,m,g)=>p==='peer'&&m===member&&g===3});sync(c,publisherSnapshot(room,server));
 const args={member,sourceKey:source.publicKey,action:'grant',durationMs:120000,ownerGeneration:2,isOwnerCurrent:g=>ownerLive&&g===2,targetPeerId:'peer',targetPeerGeneration:7,sign:async bytes=>sign(null,bytes,f.owner.privateKey).toString('base64url'),submit:message=>{server+=1000;applyPublisherRecord(room,message.record,server);submitted.push(message.record);return 'submitted'}};
 assert.equal(await c.submitOwnerRecord(args),'submitted');assert.equal(submitted[0].issuedAtMs,t);assert.equal(submitted[0].generation,1);c.reconcile(publisherSnapshot(room,server));assert.equal(c.mayPublishSelf({member,sourceKey:source.publicKey,generation:1,peerId:'peer',sessionGeneration:3}),true);assert.equal(c.mayPublishSelf({member,sourceKey:source.publicKey,generation:1,peerId:'peer',sessionGeneration:4}),false);assert.equal(await c.submitOwnerRecord({...args,action:'revoke'}),'submitted');assert.equal(submitted[1].generation,2);c.reconcile(publisherSnapshot(room,server));assert.equal(c.mayPublishSelf({member,sourceKey:source.publicKey,generation:1,peerId:'peer',sessionGeneration:3}),false);
 }
});

test('owner signing aborts if membership, owner, peer or sync changes during asynchronous signing',async()=>{
 const {publisherSnapshot}=await import('../infra/publisher-registry.mjs');
 for(const changed of ['member','owner','peer','sync','expiry']){const f=setup(),t=f.now(),member=digest('r'.repeat(43)),source=pair(),room={roomId:'room',sourceKey:f.owner.publicKey,expiresAtMs:t+300000,members:{p:{id:'peer',role:'viewer',ready:true,sessionHash:member}},membershipRevision:1};let wall=t,mono=0,owner=true,peer=true,release,submitted=0;const c=createPublisherRegistry({roomId:room.roomId,ownerKey:room.sourceKey,roomExpiresAtMs:room.expiresAtMs,now:()=>wall,monotonic:()=>mono,isPeerCurrent:()=>peer});sync(c,publisherSnapshot(room,t));const waiting=new Promise(r=>release=r);const operation=c.submitOwnerRecord({member,sourceKey:source.publicKey,action:'grant',durationMs:120000,ownerGeneration:1,isOwnerCurrent:()=>owner,targetPeerId:'peer',targetPeerGeneration:1,sign:async data=>{await waiting;return sign(null,data,f.owner.privateKey).toString('base64url')},submit:()=>submitted++});if(changed==='member')c.membershipChanged(2);if(changed==='owner')owner=false;if(changed==='peer')peer=false;if(changed==='sync'){wall++;mono++;sync(c,publisherSnapshot(room,t+1))}if(changed==='expiry'){wall+=25000;mono+=25000}release();await assert.rejects(operation,/changed while signing/,changed);assert.equal(submitted,0,changed)}
});

test('an admitted reading follows its original grant across disconnect, revocation and rejoin', async () => {
  const {applyPublisherRecord, publisherSnapshot} = await import('../infra/publisher-registry.mjs');
  const fixture = setup(), now = fixture.now(), publisher = pair();
  const session = 'k'.repeat(43), member = digest(session);
  const room = {
    roomId: 'room', sourceKey: fixture.owner.publicKey, expiresAtMs: now + 300000,
    members: {x: {id: 'peer', role: 'viewer', ready: true, sessionHash: member}}, membershipRevision: 1
  };
  const registry = createPublisherRegistry({
    roomId: room.roomId, ownerKey: room.sourceKey, roomExpiresAtMs: room.expiresAtMs,
    now: fixture.now, monotonic: fixture.now, isPeerCurrent: () => true
  });
  const source = {member, sourceKey: publisher.publicKey, generation: 1};
  applyPublisherRecord(room, fixture.record(room, session, publisher.publicKey, 1), now);
  sync(registry, publisherSnapshot(room, now));
  assert(registry.mayDisplayAccepted(source));

  registry.peerLeft('peer', 2);
  assert(!registry.mayDisplayAccepted(source), 'wait for the updated membership snapshot');
  delete room.members.x;
  room.membershipRevision = 2;
  registry.reconcile(publisherSnapshot(room, now + 1));
  assert(registry.mayDisplayAccepted(source));
  assert(!registry.mayPublish({...source, peerId: 'peer', peerGeneration: 1}));

  applyPublisherRecord(room, fixture.record(room, session, publisher.publicKey, 2, 'revoke'), now);
  registry.reconcile(publisherSnapshot(room, now + 2));
  assert(!registry.mayDisplayAccepted(source));

  room.members.x = {id: 'new-peer', role: 'viewer', ready: true, sessionHash: member};
  room.membershipRevision = 3;
  const renewed = {...source, generation: 3};
  applyPublisherRecord(room, fixture.record(room, session, publisher.publicKey, 3), now);
  registry.reconcile(publisherSnapshot(room, now + 3));
  assert(!registry.mayDisplayAccepted(source), 'a later grant does not revive the earlier reading');
  assert(registry.mayDisplayAccepted(renewed));
  fixture.advance(30001);
  assert(!registry.mayDisplayAccepted(renewed), 'coordinator confirmation has expired');
});


test('an already-open viewer loses its signed guest grant on the first upgraded tracker sync',async()=>{
 const f=setup(),room=await f.create(),guest=pair(),session='a'.repeat(43),member=digest(session);
 await f.join(room,'host',room.hostToken);
 const peerId=await f.join(room,'guest',room.viewerToken,session);
 const source={member,sourceKey:guest.publicKey,generation:1};
 const grant=f.record(room,session,guest.publicKey,1);
 const row=f.db.get(roomStorageKey(room.roomId));
 row.data.publisherRegistry={revision:1,records:{[member]:grant}};
 const registry=createPublisherRegistry({roomId:room.roomId,ownerKey:room.sourceKey,
  roomExpiresAtMs:room.expiresAtMs,now:f.now,monotonic:f.now,isPeerCurrent:()=>true});
 const check=()=>registry.mayPublish({...source,peerId,peerGeneration:1});
 sync(registry,{type:'publisher-snapshot',revision:1,membershipRevision:row.data.membershipRevision,
  asOfMs:f.now(),records:[grant],active:[{member,peerId}],roomExpiresAtMs:room.expiresAtMs});
 assert.equal(check(),true);
 assert.equal(registry.mayDisplayAccepted(source),true);

 f.advance(1000);
 assert.equal((await f.socket('guest',registry.beginSync())).statusCode,200);
 assert.equal(registry.reconcile(f.last('guest','publisher-snapshot')),true);
 assert.equal(check(),false);
 assert.equal(registry.mayDisplayAccepted(source),false);
 assert.equal(f.db.get(roomStorageKey(room.roomId)).version,row.version);
 assert.equal((await f.socket('guest',{type:'ping'})).statusCode,200);
});

test('legacy guest commits and reads keep their response shapes without granting or revealing an entry',async()=>{
 const f=setup(),room=await f.create(),nonce='A'.repeat(43),guest=pair(),session='a'.repeat(43);
 await f.join(room,'host',room.hostToken);
 await f.join(room,'guest',room.viewerToken,session);
 const row=f.db.get(roomStorageKey(room.roomId));
 const record=f.record(room,session,guest.publicKey,1);
 const source={member:digest(session),sourceKey:guest.publicKey,generation:1};
 row.data.publisherRegistry={revision:1,records:{[source.member]:record}};
 row.data.publisherPostIndex={revision:2,entries:[{...source,clipId:nonce,cardSha256:digest('old')}]};
 const kinds=[
  ['publisher-post-commit',{}],['publisher-caption-commit',{includeCaptions:1}],
  ['publisher-rendition-commit',{includeRenditions:1}],['publisher-rendition-commit',{includeRenditions:'ladder-tiny/2'}],
  ['publisher-audio-commit',{includeAudio:1}],['publisher-still-commit',{includeStills:'primary'}]
 ];
 const responseFields=[null,'captions','renditions','renditionsV2','audio','stills'];
 for(const [index,[type,options]] of kinds.entries()){
  const rejected=await f.socket('guest',{type,nonce,proof:row.data.publisherPostIndex.entries[0]});
  assert.equal(rejected.statusCode,200);
  assert.deepEqual(f.last('guest','publisher-post-error'),{type:'publisher-post-error',nonce});
  await f.socket('guest',{type:'publisher-post-sync',nonce,maxPerSource:32,...options});
  const snapshot=f.last('guest','publisher-post-snapshot');
  assert.equal(snapshot.nonce,nonce);
  assert.equal(snapshot.revision,3);
  assert.deepEqual(snapshot.entries,[]);
  if(responseFields[index])assert.deepEqual(snapshot[responseFields[index]],[]);
 }
 assert.equal(f.db.get(roomStorageKey(room.roomId)).version,row.version);
 assert.equal((await f.socket('guest',{type:'publisher-authority',record})).statusCode,403);
 assert.equal(f.db.get(roomStorageKey(room.roomId)).data.publisherRegistry.revision,1);
});

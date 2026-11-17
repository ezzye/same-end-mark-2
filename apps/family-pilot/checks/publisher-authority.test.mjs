import {roomStorageKey} from '../room-storage-key.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {publisherPayload} from '../publisher-contract.mjs';import {createPublisherRegistry} from '../publisher-client-registry.mjs';import {makeAdapter} from '../infra/aws-control.mjs';
const pair=()=>{const {publicKey,privateKey}=generateKeyPairSync('ed25519');return {publicKey:publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('base64url'),privateKey}};
const digest=s=>createHash('sha256').update(s).digest('hex');
const sync=(client,snapshot)=>{const {nonce}=client.beginSync();return client.reconcile({...snapshot,syncNonce:nonce})};
function setup(){let time=1700000000000;const db=new Map(),sent=[];const store={async get(k){return structuredClone(db.get(k)||null)},async transact(ops){if(ops.some(o=>db.get(o.key)?.version!==o.expected))return false;for(const o of ops)if(!o.check){if(o.remove)db.delete(o.key);else db.set(o.key,{version:(o.expected??0)+1,data:structuredClone(o.data)})}return true}};const origin='https://example.test',owner=pair(),secret='s'.repeat(43);const make=()=>makeAdapter({store,secret,signalUrl:'wss://example.test/x',now:()=>time,post:async(id,msg)=>sent.push([id,JSON.parse(msg)]),disconnect:async()=>{},readAsset:async()=>''});let run=make();const http=async(path,body,extra={})=>run({rawPath:path,headers:{origin,...extra},body:JSON.stringify(body),requestContext:{domainName:'example.test',http:{method:'POST'}}});const socket=(id,m)=>run({requestContext:{routeKey:'$default',connectionId:id},body:JSON.stringify(m)});const close=id=>run({requestContext:{routeKey:'$disconnect',connectionId:id}});const last=(id,type)=>sent.filter(([x,m])=>x===id&&m.type===type).at(-1)?.[1];return {db,sent,store,owner,http,socket,close,last,now:()=>time,advance:ms=>time+=ms,restart:()=>run=make(),async create(){return JSON.parse((await http('/api/rooms',{sourceKey:owner.publicKey,profile:'semk2-room/1'},{'x-create-key':secret})).body)},async join(room,id,token,session){const base={roomId:room.roomId,token,sourceKey:owner.publicKey,forwarding:true,profile:room.profile,roomChatVersion:1};const t=JSON.parse((await http('/api/socket-ticket',{...base,...(session?{viewerSessionKey:session}:{})})).body).ticket;assert.ok(t);assert.equal((await run({requestContext:{routeKey:'$connect',connectionId:id},headers:{origin,'sec-websocket-protocol':`semk2, ${t}`}})).statusCode,200);assert.equal((await socket(id,{type:'auth',...base})).statusCode,200);return last(id,'welcome').selfId},record(room,member,sourceKey,generation,action='grant'){const body={version:'semk2-publisher/1',roomId:room.roomId,member:digest(member),sourceKey,generation,action,issuedAtMs:time,expiresAtMs:Math.min(time+120000,room.expiresAtMs)};return {...body,signature:sign(null,publisherPayload(body),owner.privateKey).toString('base64url')}}};}
test('independent signed grants, reconnect, restart, departure and revocation remain scoped',async()=>{
 const f=setup(),r=await f.create(),a='a'.repeat(43),b='b'.repeat(43),ka=pair(),kb=pair();await f.join(r,'host',r.hostToken);const aid=await f.join(r,'a',r.viewerToken,a),bid=await f.join(r,'b',r.viewerToken,b);await f.socket('host',{type:'publisher-sync'});await f.socket('a',{type:'publisher-sync'});await f.socket('b',{type:'publisher-sync'});
 assert.equal((await f.socket('a',{type:'publisher-request',sourceKey:ka.publicKey})).statusCode,200);assert.deepEqual(f.last('host','publisher-request'),{type:'publisher-request',member:digest(a),sourceKey:ka.publicKey,peerId:aid});
 const ga=f.record(r,a,ka.publicKey,1),gb=f.record(r,b,kb.publicKey,1);assert.equal((await f.socket('host',{type:'publisher-authority',record:ga})).statusCode,200);assert.equal((await f.socket('host',{type:'publisher-authority',record:gb})).statusCode,200);
 const client=createPublisherRegistry({roomId:r.roomId,ownerKey:f.owner.publicKey,roomExpiresAtMs:r.expiresAtMs,now:f.now,monotonic:f.now,isPeerCurrent:()=>true});assert.equal(sync(client,f.last('a','publisher-snapshot')),true);const can=(session,key,generation,peerId)=>client.mayPublish({member:digest(session),sourceKey:key.publicKey,generation,peerId,peerGeneration:1});assert.equal(can(a,ka,1,aid),true);assert.equal(can(b,kb,1,bid),true);assert.equal(can(a,ka,1,bid),false);
 await f.close('a');client.peerLeft(aid,4);assert.equal(can(a,ka,1,aid),false);assert.equal(can(b,kb,1,bid),true);const anew=await f.join(r,'a2',r.viewerToken,a);f.restart();f.advance(1001);await f.socket('a2',{type:'publisher-sync'});client.reconcile(f.last('a2','publisher-snapshot'));assert.equal(can(a,ka,1,anew),true);assert.equal(can(a,ka,1,aid),false);assert.equal(can(b,kb,1,bid),true);
 const revoke=f.record(r,a,ka.publicKey,2,'revoke');assert.equal((await f.socket('host',{type:'publisher-authority',record:revoke})).statusCode,200);client.reconcile(f.last('a2','publisher-snapshot'));assert.equal(can(a,ka,1,anew),false);assert.equal(can(b,kb,1,bid),true);await f.close('host');f.advance(1001);await f.socket('b',{type:'publisher-sync'});client.reconcile(f.last('b','publisher-snapshot'));assert.equal(can(b,kb,1,bid),true);assert.equal(JSON.stringify([...f.db.values()]).includes(a),false);
 f.advance(120001);assert.equal(can(b,kb,1,bid),false);
});

test('signed registry rejects replay, forged signatures, source theft, excessive slots and absent members',async()=>{
 const {applyPublisherRecord,publisherSnapshot}=await import('../infra/publisher-registry.mjs');const f=setup(),owner=f.owner,now=f.now(),r={roomId:'room',sourceKey:owner.publicKey,expiresAtMs:now+300000,members:{},membershipRevision:0};const sessions=Array.from({length:9},(_,i)=>String(i).repeat(43));const keys=sessions.map(()=>pair());sessions.forEach((s,i)=>r.members[i]={id:`peer${i}`,role:'viewer',ready:true,sessionHash:digest(s)});const room={roomId:r.roomId,expiresAtMs:r.expiresAtMs};const grant=i=>f.record(room,sessions[i],keys[i].publicKey,1);const first=grant(0);applyPublisherRecord(r,first,now);assert.throws(()=>applyPublisherRecord(r,first,now),/generation/);const forgery={...grant(1),sourceKey:keys[0].publicKey};assert.throws(()=>applyPublisherRecord(r,forgery,now),/signature/);const theft=f.record(room,sessions[1],keys[0].publicKey,1);assert.throws(()=>applyPublisherRecord(r,theft,now),/bound/);delete r.members[1];assert.throws(()=>applyPublisherRecord(r,grant(1),now),/unavailable/);r.members[1]={id:'peer1',role:'viewer',ready:true,sessionHash:digest(sessions[1])};for(let i=1;i<8;i++)applyPublisherRecord(r,grant(i),now);assert.throws(()=>applyPublisherRecord(r,grant(8),now),/full/);const changed=f.record(room,sessions[0],keys[8].publicKey,2);assert.throws(()=>applyPublisherRecord(r,changed,now),/rotation/);assert.equal(publisherSnapshot(r,now).records.length,8);
});

test('client fences old snapshots, peer spoofing, expired tracker freshness and conflicting records',async()=>{
 const {applyPublisherRecord,publisherSnapshot}=await import('../infra/publisher-registry.mjs');const f=setup(),now=f.now(),session='x'.repeat(43),p=pair(),r={roomId:'room',sourceKey:f.owner.publicKey,expiresAtMs:now+300000,members:{x:{id:'peer',role:'viewer',ready:true,sessionHash:digest(session)}},membershipRevision:1};applyPublisherRecord(r,f.record(r,session,p.publicKey,1),now);const c=createPublisherRegistry({roomId:r.roomId,ownerKey:r.sourceKey,roomExpiresAtMs:r.expiresAtMs,now:f.now,monotonic:f.now,isPeerCurrent:()=>true});const s=publisherSnapshot(r,now),q={member:digest(session),sourceKey:p.publicKey,generation:1,peerId:'peer',peerGeneration:1};sync(c,s);assert.equal(c.mayPublish(q),true);assert.equal(c.mayPublish({...q,peerId:'other'}),false);assert.equal(c.mayPublish({...q,generation:2}),false);const bad=structuredClone(s);bad.active[0].peerId='other';assert.throws(()=>c.reconcile(bad),/Conflicting/);r.membershipRevision=2;const next=publisherSnapshot(r,now);c.reconcile(next);assert.equal(c.reconcile(s),false);c.peerLeft('peer',3);assert.equal(c.mayPublish(q),false);f.advance(30001);assert.equal(c.mayPublish(q),false);assert.equal(c.mayPublish(q),false);
});
test('concurrent owner grants reconcile through room CAS without dropping either',async()=>{
 const f=setup(),r=await f.create(),a='p'.repeat(43),b='q'.repeat(43),ka=pair(),kb=pair();await f.join(r,'host',r.hostToken);await f.join(r,'a',r.viewerToken,a);await f.join(r,'b',r.viewerToken,b);await f.socket('host',{type:'publisher-sync'});const ga=f.record(r,a,ka.publicKey,1),gb=f.record(r,b,kb.publicKey,1);const results=await Promise.all([f.socket('host',{type:'publisher-authority',record:ga}),f.socket('host',{type:'publisher-authority',record:gb})]);assert.deepEqual(results.map(x=>x.statusCode),[200,200]);const registry=f.db.get(roomStorageKey(r.roomId)).data.publisherRegistry;assert.equal(registry.revision,2);assert.deepEqual(new Set(Object.keys(registry.records)),new Set([digest(a),digest(b)]));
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

test('a valid stale owner decision returns the current snapshot without disconnecting',async()=>{
 const f=setup(),r=await f.create(),session='s'.repeat(43),source=pair();
 await f.join(r,'host',r.hostToken);await f.join(r,'viewer',r.viewerToken,session);
 await f.socket('host',{type:'publisher-sync'});
 const grant=f.record(r,session,source.publicKey,1);
 assert.equal((await f.socket('host',{type:'publisher-authority',record:grant})).statusCode,200);
 assert.equal((await f.socket('host',{type:'publisher-authority',record:grant})).statusCode,200);
 const stale=f.last('host','publisher-stale');assert.equal(stale.snapshot.records[0].generation,1);
 assert.equal((await f.socket('host',{type:'ping'})).statusCode,200);
 const renew=f.record(r,session,source.publicKey,2);await f.close('viewer');
 assert.equal((await f.socket('host',{type:'publisher-authority',record:renew})).statusCode,200);
 assert.equal(f.last('host','publisher-stale').snapshot.active.length,0);
 assert.equal((await f.socket('host',{type:'ping'})).statusCode,200);
 const forged={...grant,signature:pair().publicKey};
 assert.equal((await f.socket('host',{type:'publisher-authority',record:forged})).statusCode,403);
});

test('direct-link viewer needs an owner grant and departure leaves the link and other publisher intact',async()=>{
 const f=setup(),r=await f.create(),a='m'.repeat(43),b='n'.repeat(43),ka=pair(),kb=pair();
 await f.join(r,'host',r.hostToken);await f.socket('host',{type:'publisher-sync'});
 const create=await f.http('/api/directory',{action:'direct-create',roomId:r.roomId,hostToken:r.hostToken});assert.equal(create.statusCode,200);const token=JSON.parse(create.body).token;
 const resolve=await f.http('/api/directory',{action:'direct-resolve',roomId:r.roomId,token});assert.equal(resolve.statusCode,200);
 const aid=await f.join(r,'a',token,a),bid=await f.join(r,'b',token,b);assert.equal(f.last('a','welcome').role,'viewer');await f.socket('a',{type:'publisher-sync'});await f.socket('b',{type:'publisher-sync'});
 const client=createPublisherRegistry({roomId:r.roomId,ownerKey:f.owner.publicKey,roomExpiresAtMs:r.expiresAtMs,now:f.now,monotonic:f.now,isPeerCurrent:()=>true});sync(client,f.last('a','publisher-snapshot'));
 const can=(session,key,peerId)=>client.mayPublish({member:digest(session),sourceKey:key.publicKey,generation:1,peerId,peerGeneration:1});assert.equal(can(a,ka,aid),false);
 assert.equal((await f.socket('a',{type:'publisher-request',sourceKey:ka.publicKey})).statusCode,200);assert.equal(f.last('host','publisher-request').member,digest(a));
 assert.equal((await f.socket('host',{type:'publisher-authority',record:f.record(r,a,ka.publicKey,1)})).statusCode,200);assert.equal((await f.socket('host',{type:'publisher-authority',record:f.record(r,b,kb.publicKey,1)})).statusCode,200);
 client.reconcile(f.last('a','publisher-snapshot'));assert.equal(can(a,ka,aid),true);assert.equal(can(b,kb,bid),true);
 await f.close('a');f.advance(1001);await f.socket('b',{type:'publisher-sync'});client.reconcile(f.last('b','publisher-snapshot'));assert.equal(can(a,ka,aid),false);assert.equal(can(b,kb,bid),true);
 assert.equal((await f.http('/api/directory',{action:'direct-resolve',roomId:r.roomId,token})).statusCode,200);
 const denied=await f.http('/api/directory',{action:'direct-revoke',roomId:r.roomId,hostToken:token});assert.notEqual(denied.statusCode,200);
});

test('authenticated durable post index survives departure and revocation but rejects new or forged commitments',async()=>{
 const {publisherPostPayload}=await import('../publisher-post-contract.mjs');const f=setup(),r=await f.create(),session='a'.repeat(43),source=pair(),nonce='A'.repeat(43);
 await f.join(r,'host',r.hostToken);await f.join(r,'publisher',r.viewerToken,session);await f.socket('host',{type:'publisher-sync'});await f.socket('publisher',{type:'publisher-sync'});
 assert.equal((await f.socket('host',{type:'publisher-authority',record:f.record(r,session,source.publicKey,1)})).statusCode,200);
 const u={version:'semk2-source-post/1',roomId:r.roomId,member:digest(session),sourceKey:source.publicKey,generation:1,clipId:'A'.repeat(43),cardSha256:'1'.repeat(64),expiresAtMs:f.now()+120000};const proof={...u,signature:sign(null,publisherPostPayload(u),source.privateKey).toString('base64url')};
 assert.equal((await f.socket('publisher',{type:'publisher-post-commit',nonce,proof})).statusCode,200);assert.equal(f.last('publisher','publisher-post-committed').revision,1);
 const forged={...proof,cardSha256:'2'.repeat(64)};f.advance(1001);assert.equal((await f.socket('publisher',{type:'publisher-post-commit',nonce,proof:forged})).statusCode,200);assert(f.last('publisher','publisher-post-error'));
 await f.close('publisher');assert.equal((await f.socket('host',{type:'publisher-authority',record:f.record(r,session,source.publicKey,2,'revoke')})).statusCode,200);f.restart();
 await f.socket('host',{type:'publisher-post-sync',nonce});let index=f.last('host','publisher-post-snapshot');assert.equal(index.nonce,nonce);assert.equal(index.entries.length,1);assert.equal(index.entries[0].cardSha256,u.cardSha256);
 f.advance(120001);await f.socket('host',{type:'publisher-post-sync',nonce});index=f.last('host','publisher-post-snapshot');assert.deepEqual(index.entries,[]);assert(index.revision>=2);
});

test('AWS room CAS rechecks grant when revocation wins an in-flight post commitment',async()=>{
 const {publisherPostPayload}=await import('../publisher-post-contract.mjs');const f=setup(),r=await f.create(),session='c'.repeat(43),source=pair(),nonce='A'.repeat(43);await f.join(r,'host',r.hostToken);await f.join(r,'publisher',r.viewerToken,session);await f.socket('host',{type:'publisher-sync'});await f.socket('host',{type:'publisher-authority',record:f.record(r,session,source.publicKey,1)});
 const unsigned={version:'semk2-source-post/1',roomId:r.roomId,member:digest(session),sourceKey:source.publicKey,generation:1,clipId:'A'.repeat(43),cardSha256:'f'.repeat(64),expiresAtMs:f.now()+120000},proof={...unsigned,signature:sign(null,publisherPostPayload(unsigned),source.privateKey).toString('base64url')};let release,entered;const gate=new Promise(resolve=>release=resolve),seen=new Promise(resolve=>entered=resolve),original=f.store.transact.bind(f.store);let hold=true;
 f.store.transact=async ops=>{if(hold&&ops.some(x=>x.data?.publisherPostIndex?.entries?.length)){hold=false;entered();await gate}return original(ops)};
 const pending=f.socket('publisher',{type:'publisher-post-commit',nonce,proof});await seen;await f.socket('host',{type:'publisher-authority',record:f.record(r,session,source.publicKey,2,'revoke')});release();await pending;assert(f.last('publisher','publisher-post-error'));assert.equal(f.db.get(roomStorageKey(r.roomId)).data.publisherPostIndex?.entries?.length??0,0);
});


test('AWS charges rejected and forged commitments before validation, including concurrent retries',async()=>{
 const {publisherPostPayload}=await import('../publisher-post-contract.mjs');const f=setup(),r=await f.create(),session='d'.repeat(43),source=pair(),id=await f.join(r,'publisher',r.viewerToken,session);
 const body={version:'semk2-source-post/1',roomId:r.roomId,member:digest(session),sourceKey:source.publicKey,generation:1,clipId:'A'.repeat(43),cardSha256:'a'.repeat(64),expiresAtMs:f.now()+60000},proof={...body,signature:sign(null,publisherPostPayload(body),source.privateKey).toString('base64url')};
 await Promise.all(Array.from({length:5},()=>f.socket('publisher',{type:'publisher-post-commit',nonce:'A'.repeat(43),proof})));const row=f.db.get(roomStorageKey(r.roomId));assert.equal(row.data.members.publisher.postCommitAt,f.now());assert.equal(row.data.publisherPostIndex,undefined);assert.equal(f.sent.filter(([peer,m])=>peer==='publisher'&&m.type==='publisher-post-error').length,5);
 const version=row.version;await f.socket('publisher',{type:'publisher-post-commit',nonce:'A'.repeat(43),proof:{...proof,signature:'A'.repeat(86)}});assert.equal(f.db.get(roomStorageKey(r.roomId)).version,version);f.advance(1001);await f.socket('publisher',{type:'publisher-post-commit',nonce:'A'.repeat(43),proof:{...proof,signature:'A'.repeat(86)}});assert.equal(f.db.get(roomStorageKey(r.roomId)).data.members.publisher.postCommitAt,f.now());assert(id);
});

test('AWS post index negotiates expanded snapshots while legacy sessions remain bounded',async()=>{
 const {publisherPostPayload}=await import('../publisher-post-contract.mjs');const f=setup(),r=await f.create(),session='m'.repeat(43),source=pair(),nonce='A'.repeat(43);await f.join(r,'host',r.hostToken);await f.join(r,'publisher',r.viewerToken,session);await f.socket('host',{type:'publisher-authority',record:f.record(r,session,source.publicKey,1)});
 for(let i=0;i<10;i++){const unsigned={version:'semk2-source-post/1',roomId:r.roomId,member:digest(session),sourceKey:source.publicKey,generation:1,clipId:Buffer.alloc(32,i+1).toString('base64url'),cardSha256:digest('card '+i),expiresAtMs:f.now()+120000},proof={...unsigned,signature:sign(null,publisherPostPayload(unsigned),source.privateKey).toString('base64url')};await f.socket('publisher',{type:'publisher-post-commit',nonce,proof});assert(f.last('publisher','publisher-post-committed'));f.advance(1001)}
 await f.socket('host',{type:'publisher-post-sync',nonce});const legacy=f.last('host','publisher-post-snapshot');assert.equal(legacy.entries.length,8);f.advance(1001);await f.socket('host',{type:'publisher-post-sync',nonce,maxPerSource:32});const modern=f.last('host','publisher-post-snapshot');assert.equal(modern.entries.length,10);assert.deepEqual(legacy.entries,modern.entries.slice(-8));assert.equal(legacy.revision,modern.revision);
});

test('AWS negotiates retained caption hashes and rejects a holder committing them',async()=>{
 const {publisherPostPayload,publisherCaptionPayload}=await import('../publisher-post-contract.mjs'),f=setup(),r=await f.create(),session='n'.repeat(43),source=pair(),nonce='A'.repeat(43);await f.join(r,'host',r.hostToken);await f.join(r,'publisher',r.viewerToken,session);await f.join(r,'holder',r.viewerToken,'h'.repeat(43));await f.socket('host',{type:'publisher-authority',record:f.record(r,session,source.publicKey,1)});
 const post={version:'semk2-source-post/1',roomId:r.roomId,member:digest(session),sourceKey:source.publicKey,generation:1,clipId:Buffer.alloc(32,9).toString('base64url'),cardSha256:digest('exact card'),expiresAtMs:f.now()+120000};await f.socket('publisher',{type:'publisher-post-commit',nonce,proof:{...post,signature:sign(null,publisherPostPayload(post),source.privateKey).toString('base64url')}});assert(f.last('publisher','publisher-post-committed'));f.advance(1001);
 const {version,...rest}=post,caption={...rest,version:'semk2-source-caption/1',captionSha256:digest('signed caption')},proof={...caption,signature:sign(null,publisherCaptionPayload(caption),source.privateKey).toString('base64url')};await f.socket('holder',{type:'publisher-caption-commit',nonce,proof});assert(f.last('holder','publisher-post-error'));await f.socket('publisher',{type:'publisher-caption-commit',nonce,proof});assert.equal(f.last('publisher','publisher-post-committed').revision,2);
 await f.close('publisher');await f.socket('holder',{type:'publisher-post-sync',nonce,maxPerSource:32,includeCaptions:1});assert.deepEqual(f.last('holder','publisher-post-snapshot').captions,[{clipId:post.clipId,captionSha256:caption.captionSha256}]);await f.socket('host',{type:'publisher-post-sync',nonce});assert.equal('captions'in f.last('host','publisher-post-snapshot'),false);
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

test('AWS negotiates retained rendition hashes and rejects a holder committing them',async()=>{
 const {publisherPostPayload,publisherRenditionPayload}=await import('../publisher-post-contract.mjs'),f=setup(),r=await f.create(),session='n'.repeat(43),source=pair(),nonce='A'.repeat(43);await f.join(r,'host',r.hostToken);await f.join(r,'publisher',r.viewerToken,session);await f.join(r,'holder',r.viewerToken,'h'.repeat(43));await f.socket('host',{type:'publisher-authority',record:f.record(r,session,source.publicKey,1)});
 const post={version:'semk2-source-post/1',roomId:r.roomId,member:digest(session),sourceKey:source.publicKey,generation:1,clipId:Buffer.alloc(32,9).toString('base64url'),cardSha256:digest('exact card'),expiresAtMs:f.now()+120000};await f.socket('publisher',{type:'publisher-post-commit',nonce,proof:{...post,signature:sign(null,publisherPostPayload(post),source.privateKey).toString('base64url')}});assert(f.last('publisher','publisher-post-committed'));f.advance(1001);
 const {version,...rest}=post,rendition={...rest,version:'semk2-source-rendition/1',renditionSha256:digest('signed rendition')},proof={...rendition,signature:sign(null,publisherRenditionPayload(rendition),source.privateKey).toString('base64url')};await f.socket('holder',{type:'publisher-rendition-commit',nonce,proof});assert(f.last('holder','publisher-post-error'));await f.socket('publisher',{type:'publisher-rendition-commit',nonce,proof});assert.equal(f.last('publisher','publisher-post-committed').revision,2);
 await f.close('publisher');await f.socket('holder',{type:'publisher-post-sync',nonce,maxPerSource:32,includeRenditions:1});assert.deepEqual(f.last('holder','publisher-post-snapshot').renditions,[{clipId:post.clipId,renditionSha256:rendition.renditionSha256}]);await f.socket('host',{type:'publisher-post-sync',nonce});assert.equal('renditions'in f.last('host','publisher-post-snapshot'),false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {publisherPayload} from '../publisher-contract.mjs';
import {publisherPostPayload,publisherCaptionPayload,publisherRenditionPayload,publisherAudioPayload,publisherStillPayload,validatePublisherPostCommit} from '../publisher-post-contract.mjs';
import {applyPublisherRecord} from '../infra/publisher-registry.mjs';
import {commitPublisherPost,commitPublisherCaption,commitPublisherRendition,commitPublisherAudio,commitPublisherStill,readPublisherPostIndex,PUBLISHER_POST_LIMIT,PUBLISHER_POST_MEMBER_LIMIT,PUBLISHER_POST_MAX_RETAIN_MS,publisherPostSnapshotFor} from '../infra/publisher-post-index.mjs';

const pair=()=>{const {publicKey,privateKey}=generateKeyPairSync('ed25519');return {publicKey:publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('base64url'),privateKey}};
const key=()=>randomBytes(32).toString('base64url');
const hash=s=>createHash('sha256').update(s).digest('hex');
function setup(){
 const now=1700000000000,owner=pair(),publisher=pair(),member=hash('private session secret');
 const room={roomId:key(),sourceKey:owner.publicKey,expiresAtMs:now+7200000,membershipRevision:1,members:{owner:{id:'owner',role:'host',ready:true},publisher:{id:'publisher',role:'viewer',ready:true,sessionHash:member},holder:{id:'holder',role:'viewer',ready:true,sessionHash:hash('other viewer')}}};
 const record=(generation=1,action='grant')=>{const unsigned={version:'semk2-publisher/1',roomId:room.roomId,member,sourceKey:publisher.publicKey,generation,action,issuedAtMs:now,expiresAtMs:now+3600000};return {...unsigned,signature:sign(null,publisherPayload(unsigned),owner.privateKey).toString('base64url')}};
 applyPublisherRecord(room,record(),now);
 const proof=(extra={})=>{const unsigned={version:'semk2-source-post/1',roomId:room.roomId,member,sourceKey:publisher.publicKey,generation:1,clipId:key(),cardSha256:hash('exact signed descriptor'),expiresAtMs:now+120000,...extra};return {...unsigned,signature:sign(null,publisherPostPayload(unsigned),publisher.privateKey).toString('base64url')}};
 return {now,room,owner,publisher,member,record,proof};
}

test('admitted publisher commits metadata and a different admitted viewer reads it after departure and revoke',()=>{
 const f=setup(),p=f.proof(),r=commitPublisherPost(f.room,'publisher',p,f.now);assert.equal(r.inserted,true);assert.equal(r.revision,1);assert.equal(r.entry.cardSha256,p.cardSha256);assert(!JSON.stringify(r).includes('exact signed descriptor'));
 delete f.room.members.publisher;applyPublisherRecord(f.room,f.record(2,'revoke'),f.now+1);
 const index=readPublisherPostIndex(f.room,'holder',f.now+2);assert.equal(index.entries.length,1);assert.equal(index.entries[0].clipId,p.clipId);assert.equal(index.entries[0].generation,1);
 assert.throws(()=>commitPublisherPost(f.room,'holder',p,f.now+2),/authority/);assert.throws(()=>commitPublisherPost(f.room,'publisher',f.proof(),f.now+2),/authority/);
 delete f.room.members.holder;assert.throws(()=>readPublisherPostIndex(f.room,'holder',f.now+2),/membership/);assert.throws(()=>readPublisherPostIndex(f.room,'owner',f.room.expiresAtMs),/expired/);
});

test('forgery, wrong room, source, generation, session, expiry and missing grant cannot mutate the index',()=>{
 const f=setup(),good=f.proof(),before=JSON.stringify(f.room);
 const forged=[{...good,cardSha256:hash('different')},{...good,clipId:key()},{...good,signature:'A'.repeat(86)},f.proof({roomId:key()}),f.proof({generation:2}),f.proof({member:hash('different member')}),f.proof({expiresAtMs:f.now}),f.proof({expiresAtMs:f.now+PUBLISHER_POST_MAX_RETAIN_MS+1})];
 for(const p of forged)assert.throws(()=>commitPublisherPost(f.room,'publisher',p,f.now));
 assert.throws(()=>commitPublisherPost(f.room,'holder',good,f.now),/authority/);assert.throws(()=>commitPublisherPost(f.room,'missing',good,f.now),/authority/);assert.equal(JSON.stringify(f.room),before);
 f.room.members.publisher.ready=false;assert.throws(()=>commitPublisherPost(f.room,'publisher',good,f.now),/authority/);
});

test('exact retry is idempotent; a conflicting descriptor or generation cannot replace an accepted identity',()=>{
 const f=setup(),p=f.proof(),first=commitPublisherPost(f.room,'publisher',p,f.now);const retry=commitPublisherPost(f.room,'publisher',p,f.now+1);assert.equal(retry.inserted,false);assert.equal(retry.revision,1);assert.deepEqual(retry.entry,first.entry);
 const clash=f.proof({clipId:p.clipId,cardSha256:hash('replacement')});assert.throws(()=>commitPublisherPost(f.room,'publisher',clash,f.now+2),/conflict/);assert.equal(f.room.publisherPostIndex.revision,1);
 applyPublisherRecord(f.room,f.record(2,'grant'),f.now+3);assert.throws(()=>commitPublisherPost(f.room,'publisher',p,f.now+4),/authority/);const newer=f.proof({generation:2,clipId:p.clipId});assert.throws(()=>commitPublisherPost(f.room,'publisher',newer,f.now+4),/conflict/);
});

test('retention is bounded, expires by room time, and never returns aliases to stored metadata',()=>{
 const f=setup(),proofs=[];for(let i=0;i<PUBLISHER_POST_MEMBER_LIMIT;i++){const p=f.proof({expiresAtMs:f.now+1000});proofs.push(p);commitPublisherPost(f.room,'publisher',p,f.now)}
 assert.throws(()=>commitPublisherPost(f.room,'publisher',f.proof(),f.now),/full/);const snapshot=readPublisherPostIndex(f.room,'holder',f.now);assert.equal(snapshot.entries.length,PUBLISHER_POST_MEMBER_LIMIT);snapshot.entries[0].cardSha256='0'.repeat(64);assert.notEqual(f.room.publisherPostIndex.entries[0].cardSha256,'0'.repeat(64));
 assert.equal(readPublisherPostIndex(f.room,'holder',f.now+1000).entries.length,0);const next=commitPublisherPost(f.room,'publisher',f.proof({expiresAtMs:f.now+2000}),f.now+1000);assert.equal(next.inserted,true);assert.equal(f.room.publisherPostIndex.entries.length,1);assert.equal(f.room.publisherPostIndex.revision,PUBLISHER_POST_MEMBER_LIMIT+2);
});

test('corrupt index fails closed, and signature validation rejects extra or noncanonical fields',()=>{
 const f=setup(),p=f.proof();validatePublisherPostCommit(p,f.room.roomId,f.room.expiresAtMs);assert.throws(()=>validatePublisherPostCommit({...p,extra:true},f.room.roomId,f.room.expiresAtMs));assert.throws(()=>validatePublisherPostCommit({...p,cardSha256:['a'.repeat(64)]},f.room.roomId,f.room.expiresAtMs));
 commitPublisherPost(f.room,'publisher',p,f.now);f.room.publisherPostIndex.entries[0].cardSha256='bad';assert.throws(()=>readPublisherPostIndex(f.room,'holder',f.now),/unavailable/);assert.throws(()=>commitPublisherPost(f.room,'publisher',f.proof(),f.now),/unavailable/);
});

test('the room CAS caller must reject a stale write and re-evaluate the current revocation',()=>{
 const f=setup(),stale=structuredClone(f.room),candidate=f.proof();commitPublisherPost(stale,'publisher',candidate,f.now);
 applyPublisherRecord(f.room,f.record(2,'revoke'),f.now+1); // A competing successful room-version write.
 assert.throws(()=>commitPublisherPost(f.room,'publisher',candidate,f.now+2),/authority/);assert.equal(readPublisherPostIndex(f.room,'holder',f.now+2).entries.length,0);
 // The detached, stale candidate is never merged back without the room CAS.
 assert.equal(stale.publisherPostIndex.entries.length,1);
});

test('versioned store CAS prevents commit racing with revocation and preserves earlier committed entries',async()=>{
 const f=setup();let row={version:1,data:structuredClone(f.room)};
 const store={async get(){return structuredClone(row)},async cas(expected,data){if(row.version!==expected)return false;row={version:expected+1,data:structuredClone(data)};return true}};
 const accepted=f.proof(),one=await store.get();commitPublisherPost(one.data,'publisher',accepted,f.now);assert.equal(await store.cas(one.version,one.data),true);
 const stale=await store.get(),racing=f.proof();commitPublisherPost(stale.data,'publisher',racing,f.now+1);
 const revoke=await store.get();applyPublisherRecord(revoke.data,f.record(2,'revoke'),f.now+2);assert.equal(await store.cas(revoke.version,revoke.data),true);
 assert.equal(await store.cas(stale.version,stale.data),false);const latest=await store.get();assert.throws(()=>commitPublisherPost(latest.data,'publisher',racing,f.now+3),/authority/);assert.deepEqual(readPublisherPostIndex(latest.data,'holder',f.now+3).entries.map(x=>x.clipId),[accepted.clipId]);
});

test('index fails closed if the coordinator clock is earlier than a recorded commit',()=>{
 const f=setup();commitPublisherPost(f.room,'publisher',f.proof(),f.now+10);
 assert.throws(()=>readPublisherPostIndex(f.room,'holder',f.now+9),/clock rollback/);
 assert.throws(()=>commitPublisherPost(f.room,'publisher',f.proof(),f.now+9),/clock rollback/);
});

test('one publisher cannot exhaust another publisher reservation and expiry releases its slots',()=>{
 const f=setup();for(let i=0;i<PUBLISHER_POST_MEMBER_LIMIT;i++)commitPublisherPost(f.room,'publisher',f.proof({expiresAtMs:f.now+1000}),f.now);
 assert.throws(()=>commitPublisherPost(f.room,'publisher',f.proof(),f.now),/full/);
 const other=pair(),member=hash('independent viewer'),grant={version:'semk2-publisher/1',roomId:f.room.roomId,member,sourceKey:other.publicKey,generation:1,action:'grant',issuedAtMs:f.now,expiresAtMs:f.now+3600000};f.room.members.other={id:'other',role:'viewer',ready:true,sessionHash:member};applyPublisherRecord(f.room,{...grant,signature:sign(null,publisherPayload(grant),f.owner.privateKey).toString('base64url')},f.now);
 const body={version:'semk2-source-post/1',roomId:f.room.roomId,member,sourceKey:other.publicKey,generation:1,clipId:key(),cardSha256:hash('other source'),expiresAtMs:f.now+120000};const otherProof={...body,signature:sign(null,publisherPostPayload(body),other.privateKey).toString('base64url')};commitPublisherPost(f.room,'other',otherProof,f.now);
 const afterExpiry=readPublisherPostIndex(f.room,'holder',f.now+1000);assert.deepEqual(afterExpiry.entries.map(x=>x.clipId),[body.clipId]);const replacement=commitPublisherPost(f.room,'publisher',f.proof(),f.now+1000);assert.equal(replacement.inserted,true);assert(readPublisherPostIndex(f.room,'holder',f.now+1000).entries.some(x=>x.clipId===body.clipId));
});

test('expired entries stay expired after durable high-water update and clock rollback',()=>{
 const f=setup(),p=f.proof({expiresAtMs:f.now+1000});commitPublisherPost(f.room,'publisher',p,f.now);assert.equal(readPublisherPostIndex(f.room,'holder',f.now+1000).entries.length,0);const restored=structuredClone(f.room);assert.equal(restored.publisherPostIndex.entries.length,0);assert.throws(()=>readPublisherPostIndex(restored,'holder',f.now+999),/clock rollback/);assert.throws(()=>commitPublisherPost(restored,'publisher',f.proof(),f.now+999),/clock rollback/);
});

test('one-minute source cadence retains the full thirty-minute window over forty minutes',()=>{
 const f=setup(),accepted=[],refused=[];
 for(let minute=0;minute<40;minute++){
  const at=f.now+minute*60000,proof=f.proof({expiresAtMs:at+30*60*1000});
  try{commitPublisherPost(f.room,'publisher',proof,at);accepted.push(minute)}catch(error){assert.match(error.message,/full/);refused.push(minute)}
  const index=readPublisherPostIndex(f.room,'holder',at);assert(index.entries.length<=PUBLISHER_POST_MEMBER_LIMIT);assert(index.entries.every(e=>e.expiresAtMs>at));
 }
 assert.deepEqual(accepted,Array.from({length:40},(_,i)=>i));assert.deepEqual(refused,[]);
});


test('a full index fits a bounded snapshot and legacy readers receive the latest eight per source',()=>{
 const f=setup(),other=pair(),member=hash('second viewer'),grant={version:'semk2-publisher/1',roomId:f.room.roomId,member,sourceKey:other.publicKey,generation:1,action:'grant',issuedAtMs:f.now,expiresAtMs:f.now+3600000};f.room.members.other={id:'other',role:'viewer',ready:true,sessionHash:member};applyPublisherRecord(f.room,{...grant,signature:sign(null,publisherPayload(grant),f.owner.privateKey).toString('base64url')},f.now);
 for(let i=0;i<32;i++){commitPublisherPost(f.room,'publisher',f.proof(),f.now+i);const body={version:'semk2-source-post/1',roomId:f.room.roomId,member,sourceKey:other.publicKey,generation:1,clipId:key(),cardSha256:hash('other '+i),expiresAtMs:f.now+120000};commitPublisherPost(f.room,'other',{...body,signature:sign(null,publisherPostPayload(body),other.privateKey).toString('base64url')},f.now+i)}
 const full=readPublisherPostIndex(f.room,'holder',f.now+32),legacy=publisherPostSnapshotFor(full,undefined);assert.equal(full.entries.length,64);assert.equal(legacy.entries.length,16);for(const who of [f.member,member])assert.deepEqual(legacy.entries.filter(e=>e.member===who),full.entries.filter(e=>e.member===who).slice(-8));assert.equal(legacy.revision,full.revision);assert(Buffer.byteLength(JSON.stringify({type:'publisher-post-snapshot',nonce:key(),...full}))<32768);assert.equal(publisherPostSnapshotFor(full,32).entries.length,64);const withCaptions={...full,captions:full.entries.map(e=>({clipId:e.clipId,captionSha256:'f'.repeat(64)}))};assert(Buffer.byteLength(JSON.stringify({type:'publisher-post-snapshot',nonce:key(),...withCaptions}))<32768);const withRenditions={...full,renditions:full.entries.map(e=>({clipId:e.clipId,renditionSha256:'f'.repeat(64)}))};assert(Buffer.byteLength(JSON.stringify({type:'publisher-post-snapshot',nonce:key(),...withRenditions}))<32768);
});


test('a current source commits exactly one caption hash for its committed parent, retained for members only',()=>{
 const f=setup(),parent=f.proof();commitPublisherPost(f.room,'publisher',parent,f.now);
 const body={version:'semk2-source-caption/1',roomId:f.room.roomId,member:f.member,sourceKey:f.publisher.publicKey,generation:1,clipId:parent.clipId,cardSha256:parent.cardSha256,captionSha256:hash('signed caption'),expiresAtMs:parent.expiresAtMs};
 const signed=body=>({...body,signature:sign(null,publisherCaptionPayload(body),f.publisher.privateKey).toString('base64url')}),proof=signed(body);
 assert.throws(()=>commitPublisherCaption(f.room,'holder',proof,f.now),/authority/);
 for(const bad of [{...proof,captionSha256:hash('tamper')},signed({...body,cardSha256:hash('wrong')}),signed({...body,clipId:key()}),signed({...body,generation:2}),signed({...body,roomId:key()}),{...proof,extra:true}])assert.throws(()=>commitPublisherCaption(f.room,'publisher',bad,f.now));
 assert.equal(commitPublisherCaption(f.room,'publisher',proof,f.now).inserted,true);assert.equal(commitPublisherCaption(f.room,'publisher',proof,f.now).inserted,false);assert.throws(()=>commitPublisherCaption(f.room,'publisher',signed({...body,captionSha256:hash('replacement')}),f.now),/conflict/);
 const old=readPublisherPostIndex(f.room,'holder',f.now);assert.equal('captions'in old,false);delete f.room.members.publisher;applyPublisherRecord(f.room,f.record(2,'revoke'),f.now+1);const snapshot=readPublisherPostIndex(f.room,'holder',f.now+2,true);assert.deepEqual(snapshot.captions,[{clipId:parent.clipId,captionSha256:body.captionSha256}]);assert.throws(()=>commitPublisherCaption(f.room,'holder',proof,f.now+2),/authority/);
 assert.equal(readPublisherPostIndex(f.room,'holder',parent.expiresAtMs,true).captions.length,0);
});

test('caption metadata remains bounded alongside minute-cadence parent expiry',()=>{
 const f=setup();for(let minute=0;minute<40;minute++){const now=f.now+minute*60000,parent=f.proof({expiresAtMs:now+30*60*1000});commitPublisherPost(f.room,'publisher',parent,now);const body={version:'semk2-source-caption/1',roomId:f.room.roomId,member:f.member,sourceKey:f.publisher.publicKey,generation:1,clipId:parent.clipId,cardSha256:parent.cardSha256,captionSha256:hash('caption '+minute),expiresAtMs:parent.expiresAtMs},proof={...body,signature:sign(null,publisherCaptionPayload(body),f.publisher.privateKey).toString('base64url')};commitPublisherCaption(f.room,'publisher',proof,now);const index=readPublisherPostIndex(f.room,'holder',now,true);assert(index.entries.length<=32);assert.equal(index.captions.length,index.entries.length)}
 const state=readPublisherPostIndex(f.room,'holder',f.now+39*60000,true);assert.equal(state.entries.length,30);assert.equal(state.captions.length,30);
});

test('room-bound posts survive grant expiry, exact retries remain authorised, and over-room deadlines fail',()=>{
 const f=setup(),long=f.proof({expiresAtMs:f.room.expiresAtMs});
 assert.equal(commitPublisherPost(f.room,'publisher',long,f.now).inserted,true);
 assert.equal(commitPublisherPost(f.room,'publisher',long,f.now+1).inserted,false);
 assert.throws(()=>commitPublisherPost(f.room,'publisher',f.proof({expiresAtMs:f.room.expiresAtMs+1}),f.now+2));
 assert.equal(readPublisherPostIndex(f.room,'holder',f.now+3600001).entries[0].expiresAtMs,f.room.expiresAtMs);
 assert.throws(()=>commitPublisherPost(f.room,'publisher',long,f.now+3600001),/authority/);
 assert.throws(()=>readPublisherPostIndex(f.room,'holder',f.room.expiresAtMs),/expired/);
});


test('rendition commitment is immutable, parent-bound, negotiated and survives departure but not revocation of new writes',()=>{
 const f=setup(),parent=f.proof();commitPublisherPost(f.room,'publisher',parent,f.now);
 const proof=(extra={})=>{const unsigned={version:'semk2-source-rendition/1',roomId:f.room.roomId,member:f.member,sourceKey:f.publisher.publicKey,generation:1,clipId:parent.clipId,cardSha256:parent.cardSha256,renditionSha256:hash('signed envelope'),expiresAtMs:parent.expiresAtMs,...extra};return {...unsigned,signature:sign(null,publisherRenditionPayload(unsigned),f.publisher.privateKey).toString('base64url')}};
 assert.throws(()=>commitPublisherRendition(f.room,'publisher',proof({cardSha256:hash('other')}),f.now),/parent/);
 assert.throws(()=>commitPublisherRendition(f.room,'holder',proof(),f.now),/authority/);
 assert.throws(()=>commitPublisherRendition(f.room,'publisher',{...proof(),renditionSha256:hash('tamper')},f.now),/signature/);
 assert.equal(commitPublisherRendition(f.room,'publisher',proof(),f.now).inserted,true);
 assert.equal(commitPublisherRendition(f.room,'publisher',proof(),f.now+1).inserted,false);
 assert.throws(()=>commitPublisherRendition(f.room,'publisher',proof({renditionSha256:hash('other')}),f.now+2),/conflict/);
 const legacy=readPublisherPostIndex(f.room,'holder',f.now+3,true);assert.equal(legacy.renditions,undefined);
 const snapshot=readPublisherPostIndex(f.room,'holder',f.now+4,true,true);assert.deepEqual(snapshot.renditions,[{clipId:parent.clipId,renditionSha256:hash('signed envelope')}]);
 applyPublisherRecord(f.room,f.record(2,'revoke'),f.now+5);delete f.room.members.publisher;
 assert.throws(()=>commitPublisherRendition(f.room,'publisher',proof(),f.now+6),/authority/);
 assert.deepEqual(readPublisherPostIndex(f.room,'holder',f.now+6,true,true).renditions,snapshot.renditions);
 assert.equal(readPublisherPostIndex(f.room,'holder',parent.expiresAtMs,true,true).renditions.length,0);
});

test('maximum negotiated snapshots fit a 32 KiB frame independently',()=>{
 const max=Number.MAX_SAFE_INTEGER,entries=Array.from({length:64},(_,i)=>({member:'f'.repeat(64),sourceKey:key(),generation:1000000,clipId:key(),cardSha256:'f'.repeat(64),expiresAtMs:max,committedAtMs:max-1}));
 const base={type:'publisher-post-snapshot',nonce:key(),revision:max,roomExpiresAtMs:max,asOfMs:max-1,entries};
 const captions=entries.map(e=>({clipId:e.clipId,captionSha256:'f'.repeat(64)}));const renditions=entries.map(e=>({clipId:e.clipId,renditionSha256:'f'.repeat(64)}));
 const renditionsV2=entries.map(e=>({clipId:e.clipId,renditionSha256:'f'.repeat(64)}));
 for(const extra of [{captions},{renditions},{renditionsV2}])assert(Buffer.byteLength(JSON.stringify({...base,...extra}),'utf8')<32768);
 assert(Buffer.byteLength(JSON.stringify({...base,captions,renditions}),'utf8')>32768);
});


test('audio commitment is signed, parent-bound, grant-bound, durable and bounded',()=>{
 const f=setup(),parent=f.proof();commitPublisherPost(f.room,'publisher',parent,f.now);
 const body={version:'semk2-source-audio/1',roomId:f.room.roomId,member:f.member,sourceKey:f.publisher.publicKey,generation:1,clipId:parent.clipId,cardSha256:parent.cardSha256,audioSha256:hash('exact signed audio'),expiresAtMs:parent.expiresAtMs};
 const signed=(extra={})=>{const b={...body,...extra};return {...b,signature:sign(null,publisherAudioPayload(b),f.publisher.privateKey).toString('base64url')}};
 for(const bad of [signed({roomId:key()}),signed({clipId:key()}),signed({cardSha256:hash('wrong')}),signed({generation:2}),signed({member:hash('wrong grant')}),signed({expiresAtMs:f.now}),{...signed(),audioSha256:hash('tampered')},{...signed(),extra:true}])assert.throws(()=>commitPublisherAudio(f.room,'publisher',bad,f.now));
 assert.throws(()=>commitPublisherAudio(f.room,'holder',signed(),f.now));
 assert.equal(commitPublisherAudio(f.room,'publisher',signed(),f.now).inserted,true);assert.equal(commitPublisherAudio(f.room,'publisher',signed(),f.now+1).inserted,false);assert.throws(()=>commitPublisherAudio(f.room,'publisher',signed({audioSha256:hash('different')}),f.now+2),/conflict/);
 assert.equal(readPublisherPostIndex(f.room,'holder',f.now+3).audio,undefined);
 const restored=JSON.parse(JSON.stringify(f.room));applyPublisherRecord(restored,f.record(2,'revoke'),f.now+4);delete restored.members.publisher;
 const snapshot=readPublisherPostIndex(restored,'holder',f.now+5,false,false,true);assert.deepEqual(snapshot.audio,[{clipId:parent.clipId,audioSha256:body.audioSha256}]);assert.throws(()=>commitPublisherAudio(restored,'publisher',signed(),f.now+5),/authority/);
 assert.equal(readPublisherPostIndex(restored,'holder',parent.expiresAtMs,false,false,true).audio.length,0);
});

test('audio index rejects orphan, duplicate and excessive metadata and fits bounded frame',()=>{
 const f=setup(),parent=f.proof();commitPublisherPost(f.room,'publisher',parent,f.now);
 for(const audio of [[{clipId:key(),audioSha256:hash('x')}],[{clipId:parent.clipId,audioSha256:hash('x')},{clipId:parent.clipId,audioSha256:hash('y')}],[{clipId:parent.clipId,audioSha256:'wrong'}]]){const room=structuredClone(f.room);room.publisherPostIndex.audio=audio;assert.throws(()=>readPublisherPostIndex(room,'holder',f.now,false,false,true),/unavailable/)}
 const max=Number.MAX_SAFE_INTEGER,entries=Array.from({length:64},()=>({member:'f'.repeat(64),sourceKey:key(),generation:1000000,clipId:key(),cardSha256:'f'.repeat(64),expiresAtMs:max,committedAtMs:max-1}));const audio=entries.map(e=>({clipId:e.clipId,audioSha256:'f'.repeat(64)}));assert(Buffer.byteLength(JSON.stringify({type:'publisher-post-snapshot',nonce:key(),revision:max,roomExpiresAtMs:max,asOfMs:max-1,entries,audio}))<32768);
});

test('still commitment is signed, parent-bound, grant-bound, durable and bounded',()=>{
 const f=setup(),parent=f.proof();commitPublisherPost(f.room,'publisher',parent,f.now);
 const body={version:'semk2-source-still/1',roomId:f.room.roomId,member:f.member,sourceKey:f.publisher.publicKey,generation:1,clipId:parent.clipId,cardSha256:parent.cardSha256,variant:'primary',stillSha256:hash('exact signed still'),expiresAtMs:parent.expiresAtMs};
 const signed=(extra={})=>{const b={...body,...extra};return {...b,signature:sign(null,publisherStillPayload(b),f.publisher.privateKey).toString('base64url')}};
 for(const bad of [signed({roomId:key()}),signed({clipId:key()}),signed({cardSha256:hash('wrong')}),signed({generation:2}),signed({member:hash('wrong grant')}),signed({expiresAtMs:f.now}),{...signed(),stillSha256:hash('tampered')},{...signed(),extra:true}])assert.throws(()=>commitPublisherStill(f.room,'publisher',bad,f.now));
 assert.throws(()=>commitPublisherStill(f.room,'holder',signed(),f.now));
 assert.equal(commitPublisherStill(f.room,'publisher',signed(),f.now).inserted,true);assert.equal(commitPublisherStill(f.room,'publisher',signed(),f.now+1).inserted,false);assert.throws(()=>commitPublisherStill(f.room,'publisher',signed({stillSha256:hash('different')}),f.now+2),/conflict/);
 assert.equal(readPublisherPostIndex(f.room,'holder',f.now+3).stills,undefined);
 assert.throws(()=>commitPublisherStill(f.room,'publisher',signed({variant:'extra'}),f.now+3),/variant conflict/);
 assert.equal(commitPublisherStill(f.room,'publisher',signed({variant:'extra',stillSha256:hash('extra')}),f.now+3).inserted,true);
 assert.deepEqual(readPublisherPostIndex(f.room,'holder',f.now+3,false,false,false,'extra').stills,[{clipId:parent.clipId,stillSha256:hash('extra')}]);
 const restored=JSON.parse(JSON.stringify(f.room));applyPublisherRecord(restored,f.record(2,'revoke'),f.now+4);delete restored.members.publisher;
 const snapshot=readPublisherPostIndex(restored,'holder',f.now+5,false,false,false,'primary');assert.deepEqual(snapshot.stills,[{clipId:parent.clipId,stillSha256:body.stillSha256}]);assert.throws(()=>commitPublisherStill(restored,'publisher',signed(),f.now+5),/authority/);
 assert.equal(readPublisherPostIndex(restored,'holder',parent.expiresAtMs,false,false,false,'primary').stills.length,0);
});

test('still index rejects orphan, duplicate and excessive metadata and fits bounded frame',()=>{
 const f=setup(),parent=f.proof();commitPublisherPost(f.room,'publisher',parent,f.now);
 for(const still of [[{clipId:key(),stillSha256:hash('x')}],[{clipId:parent.clipId,stillSha256:hash('x')},{clipId:parent.clipId,stillSha256:hash('y')}],[{clipId:parent.clipId,stillSha256:'wrong'}]]){const room=structuredClone(f.room);room.publisherPostIndex.stillsPrimary=still;assert.throws(()=>readPublisherPostIndex(room,'holder',f.now,false,false,false,'primary'),/unavailable/)}
 const max=Number.MAX_SAFE_INTEGER,entries=Array.from({length:64},()=>({member:'f'.repeat(64),sourceKey:key(),generation:1000000,clipId:key(),cardSha256:'f'.repeat(64),expiresAtMs:max,committedAtMs:max-1}));const stills=entries.map(e=>({clipId:e.clipId,stillSha256:'f'.repeat(64)}));assert(Buffer.byteLength(JSON.stringify({type:'publisher-post-snapshot',nonce:key(),revision:max,roomExpiresAtMs:max,asOfMs:max-1,entries,stills}))<32768);
});

test('v2 rendition slots append independently without changing the v1 commitment',()=>{
 const f=setup(),parent=f.proof();commitPublisherPost(f.room,'publisher',parent,f.now);
 const proof=(version,profile,digest)=>{const unsigned={version,roomId:f.room.roomId,member:f.member,sourceKey:f.publisher.publicKey,generation:1,clipId:parent.clipId,cardSha256:parent.cardSha256,renditionSha256:hash(digest),expiresAtMs:parent.expiresAtMs,...(profile?{profile}:{})};return {...unsigned,signature:sign(null,publisherRenditionPayload(unsigned),f.publisher.privateKey).toString('base64url')}};
 const v1=proof('semk2-source-rendition/1',null,'legacy'),tiny=proof('semk2-source-rendition/2','tiny','tiny'),medium=proof('semk2-source-rendition/2','medium','medium');
 for(const p of [v1,tiny,medium])assert.equal(commitPublisherRendition(f.room,'publisher',p,f.now).inserted,true);
 assert.equal(commitPublisherRendition(f.room,'publisher',tiny,f.now).inserted,false);
 assert.throws(()=>commitPublisherRendition(f.room,'publisher',proof('semk2-source-rendition/2','tiny','other'),f.now),/conflict/);
 assert.throws(()=>commitPublisherRendition(f.room,'publisher',proof('semk2-source-rendition/2','small','small'),f.now),/conflict/);
 const legacy=readPublisherPostIndex(f.room,'holder',f.now,false,true);assert.equal(legacy.renditionsV2,undefined);assert.equal(legacy.renditions[0].renditionSha256,hash('legacy'));
 const extended=readPublisherPostIndex(f.room,'holder',f.now,false,'ladder-tiny/2');assert.deepEqual(extended.renditionsV2.map(x=>x.renditionSha256),[hash('tiny')]);assert.equal(extended.renditions,undefined);assert.equal(readPublisherPostIndex(f.room,'holder',f.now,false,'ladder-medium/2').renditionsV2.length,1);
 assert.equal(readPublisherPostIndex(f.room,'holder',parent.expiresAtMs,false,'ladder-tiny/2').renditionsV2.length,0);
});

import test from 'node:test';import assert from 'node:assert/strict';import {generateKeyPairSync,sign,createHash} from 'node:crypto';import canonicalize from 'canonicalize';
import {publisherPayload} from '../publisher-contract.mjs';
import {makeMediaLadderAuthority,validMediaLadderRequest} from '../infra/media-ladder-authority.mjs';import {createMediaLadderService} from '../infra/media-ladder-service.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
function fixture(){const keys=generateKeyPairSync('ed25519'),sourceKey=keys.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('base64url'),clipId=Buffer.alloc(32,1).toString('base64url'),now=100000,parts=[Buffer.alloc(100,1),Buffer.alloc(200,2)],bytes=Buffer.concat(parts);const parsed={version:'semk2-clip-manifest/1',roomId:'room',sourceKey,clipId,objects:parts.map((p,i)=>({kind:i?'media':'init',sequence:i,lengthBytes:p.length,sha256:hash(p)}))},manifest=canonicalize(parsed);const unsigned={type:'clip-card',version:'semk2-clip/1',roomId:'room',sourceKey,clipId,caption:'Private test',issuedAtMs:now,expiresAtMs:now+172800000,durationMs:4000,totalBytes:bytes.length,objectCount:2,manifest:{lengthBytes:Buffer.byteLength(manifest),sha256:hash(manifest)}};const card={...unsigned,signature:sign(null,Buffer.from(canonicalize({domain:'same-end.clip-card.v1',card:unsigned})),keys.privateKey).toString('base64url')};const room={roomId:'room',sourceKey,profile:'semk2-room/1',expiresAtMs:card.expiresAtMs,members:new Map([['host',{id:'host',role:'host'}]])},context={roomId:'room',peerId:'host',sourceKey};const authority=makeMediaLadderAuthority({getRoom:async()=>room,clock:()=>now});return {authority,room,context,card,manifest,signingKey:keys.privateKey,now,inputSha256:hash(bytes),inputBytes:bytes.length}}
test('current source and exact signed manifest produce ordered worker verification',async()=>{const f=fixture(),p=await f.authority.verifySignedParent({publisherContext:f.context,signedParent:f.card,manifest:f.manifest,inputSha256:f.inputSha256,inputBytes:f.inputBytes});assert.equal(p.inputObjects.length,2);assert.equal(p.inputObjects.reduce((n,x)=>n+x.lengthBytes,0),300);assert.equal(p.expiresAtMs,f.card.expiresAtMs);assert.equal(await f.authority.authorizePublisher({publisherContext:f.context,roomId:'room',publisherId:f.card.sourceKey}),true);await assert.rejects(f.authority.verifySignedParent({publisherContext:f.context,signedParent:f.card,manifest:f.manifest+' ',inputSha256:f.inputSha256,inputBytes:f.inputBytes}),/manifest integrity/)});
test('forged parent, foreign source, expired/replaced membership deny processing',async()=>{const f=fixture(),req={publisherContext:f.context,signedParent:f.card,manifest:f.manifest,inputSha256:f.inputSha256,inputBytes:f.inputBytes};await assert.rejects(f.authority.verifySignedParent({...req,signedParent:{...f.card,caption:'Forged'}}),/signature/);await assert.rejects(f.authority.verifySignedParent({...req,publisherContext:{...f.context,sourceKey:'foreign'}}),/unavailable/);f.room.members.clear();await assert.rejects(f.authority.verifySignedParent(req),/unavailable/)});
test('bounded metadata transport and optional service fail closed',()=>{const f=fixture(),m={type:'media-ladder-request',requestId:'11111111-1111-1111-1111-111111111111',sourceKey:f.card.sourceKey,operation:'create',body:{}};assert.equal(validMediaLadderRequest(m),true);assert.equal(validMediaLadderRequest({...m,body:{manifest:'x'.repeat(30*1024)}}),false);assert.equal(createMediaLadderService(),undefined);assert.throws(()=>createMediaLadderService({configuration:{enabled:true,storageOrigin:'https://foreign.example'},getRoom:async()=>f.room}),/storage origin/)});

test('a forwarding guest with a stored grant cannot start programme video preparation',async()=>{
 const {authority,room,context,signingKey,now}=fixture();
 const guestId='guest',guestKey=generateKeyPairSync('ed25519').publicKey
  .export({format:'der',type:'spki'}).subarray(-32).toString('base64url');
 const member='a'.repeat(64),grant={version:'semk2-publisher/1',roomId:room.roomId,member,
  sourceKey:guestKey,generation:1,action:'grant',issuedAtMs:now,expiresAtMs:now+60000};
 room.members.set(guestId,{id:guestId,role:'viewer',forwarding:true,sessionHash:member});
 room.publisherRegistry={revision:1,records:{[member]:{...grant,
  signature:sign(null,publisherPayload(grant),signingKey).toString('base64url')}}};
 for(const sourceKey of [guestKey,context.sourceKey]){
  const publisherContext={...context,peerId:guestId,sourceKey};
  assert.equal(await authority.authorizePublisher({publisherContext,roomId:room.roomId,publisherId:sourceKey}),false);
 }
 assert.equal(await authority.authorizePublisher({
  publisherContext:context,roomId:room.roomId,publisherId:context.sourceKey
 }),true);
});

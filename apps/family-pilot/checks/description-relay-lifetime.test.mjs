import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import canonicalize from 'canonicalize';
import {validDescription} from '../infra/description-relay.mjs';
import {ROOM_LIFETIME_MS} from '../room-lifetime.mjs';

test('signed descriptions accept both older short and room-bound lifetimes, but never exceed the room',()=>{
 const now=1700000000000,{publicKey,privateKey}=generateKeyPairSync('ed25519'),sourceKey=publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('base64url'),room={roomId:'room',sourceKey,expiresAtMs:now+ROOM_LIFETIME_MS};
 const card=expiresAtMs=>{const c={type:'clip-card',version:'semk2-clip/1',roomId:room.roomId,sourceKey,clipId:randomBytes(32).toString('base64url'),caption:'A moment',issuedAtMs:now,expiresAtMs,durationMs:1000,totalBytes:10,objectCount:2,manifest:{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'application/vnd.same-end.clip+json',codecConfigId:'clip-manifest/1',lengthBytes:100,infoHash:'a'.repeat(40),sha256:'b'.repeat(64)}};return {...c,signature:sign(null,Buffer.from(canonicalize({domain:'same-end.clip-card.v1',card:c})),privateKey).toString('base64url')}};
 const legacy=card(now+1800000),long=card(room.expiresAtMs);
 assert(validDescription(legacy,room,now));assert(validDescription(long,room,now));assert(validDescription(long,room,now+1800001));
 assert(!validDescription(card(room.expiresAtMs+1),room,now));assert(!validDescription({...long,caption:'tampered'},room,now));assert(!validDescription(long,room,room.expiresAtMs));
});

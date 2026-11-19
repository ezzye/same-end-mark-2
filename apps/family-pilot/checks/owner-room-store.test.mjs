import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {build} from 'esbuild';
import {IDBFactory} from 'fake-indexeddb';
import {ROOM_LIFETIME_MS} from '../room-lifetime.mjs';

const bundled = await build({entryPoints:['src/owner-room-store.ts'],bundle:true,format:'esm',platform:'node',write:false});
const {createOwnerRoomStore,matchesOwnerSigningKey,validOwnerRoom} = await import('data:text/javascript;base64,'+
 Buffer.from(bundled.outputFiles[0].contents).toString('base64'));
const keys = await webcrypto.subtle.generateKey('Ed25519', false, ['sign','verify']);
const source = Buffer.from(await webcrypto.subtle.exportKey('raw',keys.publicKey)).toString('base64url');
const origin = 'https://www.sameend.com';
const token = 't'.repeat(43);
const start = 1_000_000;
const room = (roomId='A'.repeat(22), extra={}) => ({
 roomId, sourceKey:source, privateKey:keys.privateKey, token, expiresAt:start+ROOM_LIFETIME_MS,
 invitation:origin+'/#'+new URLSearchParams({room:roomId,join:'v'.repeat(43),source,mode:'semk2-room/1'}),
 ...extra
});

test('the owner keeps a non-extractable signing key through IndexedDB and the day expires at its boundary',async()=>{
 let now=start;
 const factory=new IDBFactory(), store=createOwnerRoomStore({factory,origin,now:()=>now});
 assert.equal(await store.load(),undefined);
 assert.equal(await store.save(room()),true);
 const reloaded=createOwnerRoomStore({factory,origin,now:()=>now});
 const saved=await reloaded.load();
 assert.equal(saved.roomId,room().roomId);
 assert.equal(saved.savedAt,start);
 assert.equal(saved.privateKey.extractable,false);
 assert.equal(await matchesOwnerSigningKey(saved),true);
 assert.equal(await matchesOwnerSigningKey({...saved,sourceKey:'A'.repeat(43)}),false);
 now=start+4*3600000+1;
 assert.equal((await reloaded.load()).token,token);
 now=start+ROOM_LIFETIME_MS;
 assert.equal(await reloaded.load(),undefined);
 now=start;
 assert.equal(await reloaded.load(),undefined,'the expired record was purged');
});

test('concurrent tabs keep separate rooms and forget only the named room',async()=>{
 const factory=new IDBFactory(), a=createOwnerRoomStore({factory,origin,now:()=>start}), b=createOwnerRoomStore({factory,origin,now:()=>start});
 const old=room('A'.repeat(22)), next=room('B'.repeat(22));
 await a.save(old);
 await Promise.all([a.clear(old.roomId),b.save(next)]);
 assert.equal(await b.load(old.roomId),undefined);
 assert.equal((await a.load()).roomId,next.roomId);
 await a.save(old);
 assert.equal((await b.load()).roomId,old.roomId);
 await a.clear(old.roomId);
 assert.equal((await b.load()).roomId,next.roomId);
 assert.equal(await b.load(old.roomId),undefined);
});

test('a malformed record, owner-token link, foreign origin and overlong life are refused',async()=>{
 const store=createOwnerRoomStore({factory:new IDBFactory(),origin,now:()=>start});
 for(const invalid of [{roomId:''},{token:''},{expiresAt:start-1},{expiresAt:start+ROOM_LIFETIME_MS+60_001},
   {privateKey:keys.publicKey},{privateKey:undefined},{invitation:'x'.repeat(3000)},{sourceKey:'k'.repeat(80)},
   {invitation:room().invitation.replace(origin,'https://elsewhere.invalid')},
   {invitation:room().invitation.replace('v'.repeat(43),token)}])
   assert.equal(await store.save(room(undefined,invalid)),false,JSON.stringify(Object.keys(invalid)));
 assert.equal(validOwnerRoom(null,start,origin),false);
 assert.equal(validOwnerRoom({...room(),savedAt:start+60_001},start,origin),false);
});

test('missing or inaccessible IndexedDB lets the browser continue without a return record',async()=>{
 for(const factory of [null,{open(){throw new DOMException('Blocked','SecurityError')}}]){
  const store=createOwnerRoomStore({factory,origin,now:()=>start});
  assert.equal(await store.load(),undefined);
  assert.equal(await store.save(room()),false);
  await store.clear(room().roomId);
 }
});

import test from 'node:test';import assert from 'node:assert/strict';import {webcrypto} from 'node:crypto';import {build} from 'esbuild';
const b=await build({entryPoints:['src/owner-room-store.ts'],bundle:true,format:'esm',platform:'node',write:false});const {createOwnerRoomStore,validOwnerRoom}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
const keys=await webcrypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify']);
const memory=()=>{let value;return {get:async()=>value,set:async v=>{value=v},clear:async()=>{value=undefined},peek:()=>value,poke:v=>{value=v}}};
const room=(extra={})=>({roomId:'room-1',sourceKey:'k'.repeat(43),privateKey:keys.privateKey,token:'t'.repeat(43),invitation:'https://www.sameend.com/#room=room-1',expiresAt:2_000_000,...extra});

test('the owner\'s room is kept for its life and no longer',async()=>{
 let now=1_000_000;const backing=memory(),store=createOwnerRoomStore({backing,now:()=>now});
 assert.equal(await store.load(),undefined);assert.equal(await store.save(room()),true);
 const back=await store.load();assert.equal(back.roomId,'room-1');assert.equal(back.privateKey,keys.privateKey);assert.equal(back.savedAt,1_000_000);
 now=1_999_999;assert.equal((await store.load()).token,'t'.repeat(43),'still there a moment before the room ends');
 now=2_000_000;assert.equal(await store.load(),undefined,'gone when the room has ended');assert.equal(backing.peek(),undefined,'and removed from storage');
});
test('leaving clears it; clearing another room leaves it; bad records are refused and removed',async()=>{
 const backing=memory(),store=createOwnerRoomStore({backing,now:()=>1_000_000});
 await store.save(room());await store.clear('some-other-room');assert.equal((await store.load()).roomId,'room-1');await store.clear('room-1');assert.equal(await store.load(),undefined);
 await store.save(room());await store.clear();assert.equal(await store.load(),undefined);
 for(const bad of [{roomId:''},{token:''},{expiresAt:999_999},{expiresAt:1.5},{privateKey:keys.publicKey},{privateKey:undefined},{invitation:'x'.repeat(3000)},{sourceKey:'k'.repeat(80)}])assert.equal(await store.save(room(bad)),false,JSON.stringify(Object.keys(bad)));
 backing.poke({roomId:'x'});assert.equal(await store.load(),undefined);assert.equal(backing.peek(),undefined,'a damaged record is removed');
 assert.equal(validOwnerRoom(null,0),false);assert.equal(validOwnerRoom({...room(),savedAt:5_000_000},1_000_000),false,'a record from the future is not trusted');
});
test('a browser without storage, or storage that fails, means no way back and no error',async()=>{
 const none=createOwnerRoomStore({backing:undefined,now:()=>1});assert.equal(await none.load(),undefined);assert.equal(await none.save(room()),false);await none.clear();
 const broken=createOwnerRoomStore({backing:{get:async()=>{throw Error('x')},set:async()=>{throw Error('x')},clear:async()=>{throw Error('x')}},now:()=>1_000_000});
 assert.equal(await broken.save(room()),false);assert.equal(await broken.load(),undefined);await broken.clear();await broken.clear('room-1');
});

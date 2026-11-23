import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
import {pageContentHash,pageRoomId,signPageManifest} from '../page-manifest.mjs';

const source=await build({entryPoints:['src/kept-page-replica-store.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createMemoryKeptPageStore,openKeptPageStore}=await import('data:text/javascript;base64,'+Buffer.from(source.outputFiles[0].text).toString('base64'));

test('automatic writes preserve earlier copies when a competing receipt fills memory',async()=>{
  const keys=await crypto.subtle.generateKey('Ed25519',false,['sign','verify']);
  const sourceKey=Buffer.from(await crypto.subtle.exportKey('raw',keys.publicKey)).toString('base64url');
  const roomId=await pageRoomId(sourceKey),store=createMemoryKeptPageStore();
  const bytes=[Uint8Array.of(1),Uint8Array.of(2,2),Uint8Array.of(3,3)];
  const [post,photo,film]=await Promise.all(bytes.map(pageContentHash));
  const page=await signPageManifest({roomId,revision:1,previousHash:null,entries:[
    {id:'photo:1',kind:'photo',hash:post,assets:[photo,film],kept:false,sessionId:null},
  ]},keys.privateKey);
  await store.setBudget(3);
  await store.prepareReplica(sourceKey,page,page);
  await store.putReplicaContent(roomId,page.hash,post,bytes[0],true);
  const results=await Promise.allSettled([
    store.putReplicaContent(roomId,page.hash,photo,bytes[1],true),
    store.putReplicaContent(roomId,page.hash,film,bytes[2],true),
  ]);
  assert.equal(results.filter(result=>result.status==='fulfilled').length,1);
  assert.match(results.find(result=>result.status==='rejected').reason.message,/budget/);
  const held=await store.heldContent(roomId);
  assert.equal(held.size,2);
  assert.equal(held.has(post),true);
  assert.equal(held.has(photo)!==held.has(film),true);
  const requested=held.has(photo)?film:photo;
  await store.putReplicaContent(roomId,page.hash,requested,bytes[requested===film?2:1]);
  assert.deepEqual(await store.heldContent(roomId),new Set([post,requested]));
  assert.equal((await store.status()).usedBytes,3);
});

test('installed keeper bridges report held files using indexes, including older releases',async t=>{
  const room='A'.repeat(22),held='a'.repeat(64),missing='b'.repeat(64);
  const queries=[];
  t.after(()=>{delete globalThis.sameEndKeeper;});
  globalThis.sameEndKeeper={
    async readPage(){return {entries:[{hash:held,assets:[missing]}]};},
    async hasContent(id,hash){assert.equal(id,room);queries.push(hash);return hash===held;},
    async readAsset(){assert.fail('readiness must use the content index');},
  };
  const old=await openKeptPageStore();
  assert.deepEqual(await old.heldContent(room),new Set([held]));
  assert.deepEqual(queries,[held,missing]);
  assert.deepEqual(await old.heldContent(room,[missing,missing]),new Set());
  assert.deepEqual(queries,[held,missing,missing]);
  globalThis.sameEndKeeper.heldContent=async(id,hashes)=>{
    assert.equal(id,room);assert.deepEqual(hashes,[held,missing]);
    return [held];
  };
  const current=await openKeptPageStore();
  assert.deepEqual(await current.heldContent(room,[held,missing]),new Set([held]));
  assert.deepEqual(queries,[held,missing,missing]);
});

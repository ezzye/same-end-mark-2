import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {indexedDB,IDBKeyRange} from 'fake-indexeddb';
import {pageDeleteBytes,verifyPageBytes,pageContentHash,signPageManifest} from '../page-manifest.mjs';

globalThis.indexedDB=indexedDB;globalThis.IDBKeyRange=IDBKeyRange;
const built=await build({stdin:{contents:"export * from './src/persistent-page-entry';export {openKeptPageStore} from './src/kept-page-store';",resolveDir:process.cwd()},
  bundle:true,platform:'node',format:'esm',write:false});
const {createPageOwner,deleteOwnerPage,listOwnerPages,rememberKeeperAttachment,keeperAttachment,openOwnerPage,openKeptPageStore}=
  await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));

/** A coordinator that holds one page and forgets it only for a valid signature from its key. */
function coordinator(sourceKeyOf){
  const asked=[];let held=true,deleted=false;
  const answer=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
  return {asked,held:()=>held,forget(){held=false;},
    fetch:async(_url,init)=>{
      const body=JSON.parse(init.body);asked.push(body.action);
      if(deleted)return answer(410,{error:'This room has been deleted.',code:'page-deleted'});
      if(body.action==='head')return held?answer(200,{roomId:body.roomId,revision:1,hash:'0'.repeat(64)}):answer(404,{error:'Page unavailable'});
      if(!held)return answer(403,{error:'Page credentials required'});
      if(body.action==='challenge')return answer(200,{challenge:'c-'+body.roomId});
      if(body.action==='delete'){
        if(!await verifyPageBytes(await sourceKeyOf(body.roomId),pageDeleteBytes(body.challenge,body.roomId),body.signature))return answer(403,{error:'Page credentials required'});
        held=false;deleted=true;return answer(200,{deleted:true});
      }
      return answer(400,{error:'Invalid page request'});
    }};
}
async function ownedPage(name){
  const roomId=await createPageOwner(name),store=await openKeptPageStore();
  const db=await new Promise((ok,no)=>{const open=indexedDB.open('same-end-lasting-pages',1);open.onsuccess=()=>ok(open.result);open.onerror=()=>no(open.error);});
  const owner=await new Promise(ok=>{const get=db.transaction('owners').objectStore('owners').get(roomId);get.onsuccess=()=>ok(get.result);});db.close();
  const words=new TextEncoder().encode('a post'),entries=[{id:'text:1',kind:'text',hash:await pageContentHash(words),kept:false,sessionId:null}];
  const page=await signPageManifest({roomId,revision:2,previousHash:owner.manifest.hash,entries},owner.privateKey);
  await store.commitPage(owner.sourceKey,page,[{id:'text:1',bytes:words}]);
  return {roomId,owner,store};
}
test('deleting a page I own removes it from the coordinator, then its posts and key from this device',async()=>{
  const mine=await ownedPage('Film nights'),other=await ownedPage('Match days');
  await rememberKeeperAttachment({role:'owner',roomId:mine.roomId});
  const c=coordinator(async id=>id===mine.roomId?mine.owner.sourceKey:other.owner.sourceKey);
  assert.ok(await mine.store.readPost(mine.roomId,'text:1'));
  await deleteOwnerPage(mine.roomId,{fetch:c.fetch});
  assert.deepEqual(c.asked,['challenge','delete']);
  assert.equal(c.held(),false);
  assert.deepEqual((await listOwnerPages()).map(p=>p.name),['Match days']);
  assert.equal(await mine.store.readPage(mine.roomId),null);
  assert.equal(await mine.store.readPost(mine.roomId,'text:1'),null);
  await assert.rejects(mine.store.commitPage(mine.owner.sourceKey,mine.owner.manifest),/has been deleted/);
  assert.ok(await other.store.readPost(other.roomId,'text:1'),'another page keeps its posts');
  assert.equal(await keeperAttachment(),undefined,'the keeper no longer reopens the deleted page');
  await assert.rejects(deleteOwnerPage(mine.roomId,{fetch:c.fetch}),/does not hold the owner key/);
});

test('a lost response and an older keeper leave a way to finish cleanup without retaining the owner key',async()=>{
  const mine=await ownedPage('Pending cleanup'),c=coordinator(async()=>mine.owner.sourceKey);
  await rememberKeeperAttachment({role:'owner',roomId:mine.roomId});
  const loseResponse=async(...args)=>{
    const response=await c.fetch(...args);
    if(!c.held())throw Error('Connection interrupted');
    return response;
  };
  await assert.rejects(deleteOwnerPage(mine.roomId,{fetch:loseResponse}),/Connection interrupted/);
  assert.equal(c.held(),false);
  assert.ok(await mine.store.readPost(mine.roomId,'text:1'));
  globalThis.sameEndKeeper={};
  try{
    await assert.rejects(deleteOwnerPage(mine.roomId,{fetch:c.fetch}),/Update the Same End app/);
    assert.equal(await keeperAttachment(),undefined);
    assert.equal((await listOwnerPages()).find(p=>p.roomId===mine.roomId).cleanupPending,true);
    await assert.rejects(openOwnerPage(mine.roomId,{fetch:c.fetch}),/does not hold the owner key/);
  }finally{delete globalThis.sameEndKeeper;}
  let calls=0;
  const unreachable=async()=>{calls++;throw Error('Coordinator unavailable');};
  await deleteOwnerPage(mine.roomId,{fetch:unreachable});
  assert.equal(calls,0);
  assert.equal(await mine.store.readPost(mine.roomId,'text:1'),null);
  assert.equal((await listOwnerPages()).some(p=>p.roomId===mine.roomId),false);
});
test('a page the coordinator has already lost is still cleared from this device; a refusal for a live page deletes nothing',async()=>{
  const gone=await ownedPage('Old page'),c=coordinator(async()=>gone.owner.sourceKey);c.forget();
  await deleteOwnerPage(gone.roomId,{fetch:c.fetch});
  assert.equal((await listOwnerPages()).some(p=>p.roomId===gone.roomId),false);
  const kept=await ownedPage('Keep me'),wrong=await ownedPage('Other key');
  const refuse=coordinator(async()=>wrong.owner.sourceKey);
  await assert.rejects(deleteOwnerPage(kept.roomId,{fetch:refuse.fetch}),error=>error.status===403);
  assert.equal(refuse.held(),true);
  assert.ok((await listOwnerPages()).some(p=>p.roomId===kept.roomId),'the key stays when the coordinator did not delete');
  assert.ok(await kept.store.readPost(kept.roomId,'text:1'));
});

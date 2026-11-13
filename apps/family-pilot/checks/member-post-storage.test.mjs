import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import 'fake-indexeddb/auto';
import {build} from 'esbuild';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const built=await build({stdin:{contents:`export * from './src/social-feed-disk';export * from './src/room-feed';`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {openSocialFeedDisk,deleteSocialFeedDisk,createRoomFeed}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const author='abcdefghijklmnop',room='member-room',key='member-key',until=Date.now()+60000;
const entry=(text='hello')=>({id:crypto.randomUUID(),author,name:'Sam',text,role:'viewer',own:true,recipients:['peer'],queued:['peer'],accepted:['peer'],arrivedAtMs:Date.now()});
test('room-scoped posts and replies survive reopening without granting export or inventing receipts',async()=>{
 const a=await openSocialFeedDisk(room,key),first=entry(),reply={...entry('reply'),parent:{kind:'text',id:first.id,author}};
 await a.saveMember(first,until);await a.saveMember(reply,until);await a.saveViewing({draft:'draft'});a.close();
 const b=await openSocialFeedDisk(room,key),other=await openSocialFeedDisk('other',key),restored=await b.memberPosts(until);
 assert.equal(restored.length,2);assert.deepEqual(restored[1].parent,reply.parent);assert.equal(restored[0].own,false);assert.deepEqual(restored[0].accepted,[]);assert.deepEqual(await other.memberPosts(until),[]);assert.deepEqual(await b.viewing(),{draft:'draft'});
 assert.deepEqual(await b.memberPosts(Date.now()-1),[]);b.close();other.close();await deleteSocialFeedDisk(room,key);await deleteSocialFeedDisk('other',key);
});
test('restoration merges arrivals without a saved entry overriding authenticated live data',()=>{
 const f=createRoomFeed(()=>true,()=>{}),a=entry('live'),wire=JSON.stringify({type:'text',id:a.id,name:a.name,text:a.text});
 f.receive(author,'viewer',wire);f.restore([{...a,text:'stale'}]);assert.equal(f.entries.length,1);assert.equal(f.entries[0].text,'live');
 f.clear();f.restore([{...a,text:'stale'}]);f.receive(author,'viewer',wire);assert.equal(f.entries.length,1);assert.equal(f.entries[0].text,'live');
});
test('deletion fences old writers; malformed and oversized records are rejected',async()=>{
 const a=await openSocialFeedDisk(room,key),item=entry();await assert.rejects(a.saveMember({...item,text:'x'.repeat(1001)},until));await a.saveMember(item,until);await deleteSocialFeedDisk(room,key);await assert.rejects(a.saveMember(item,until),/changed/);a.close();const b=await openSocialFeedDisk(room,key);assert.deepEqual(await b.memberPosts(until),[]);b.close();await deleteSocialFeedDisk(room,key);
});

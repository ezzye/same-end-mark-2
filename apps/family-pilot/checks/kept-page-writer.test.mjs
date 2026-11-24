import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import 'fake-indexeddb/auto';
import {pageRoomId,signPageManifest,PAGE_ENTRY_LIMIT} from '../page-manifest.mjs';

const {outputFiles}=await build({stdin:{contents:`export * from './src/kept-page-writer';export * from './src/kept-page-store';export * from './src/kept-page-pruning';export * from './src/kept-page-membership';`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false});
const {trimPageIndex,createPageWriter,openKeptPageStore,openPruningJournal,pageMembership}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'));
async function fixture(){
 const pair=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']),sourceKey=Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url');
 const roomId=await pageRoomId(sourceKey),store=await openKeptPageStore();
 const initial=await signPageManifest({roomId,revision:1,previousHash:null,entries:[]},pair.privateKey);
 await store.commitPage(sourceKey,initial);let head=initial,feedback=[],remembered=[];
 let publish=async m=>{head=m;return m;};
 async function reopen(){
   const groom=await openPruningJournal(roomId);
   return createPageWriter({roomId,sourceKey,privateKey:pair.privateKey,signal:new AbortController().signal,
     store,readHead:async()=>head,publish:m=>publish(m),remember:async m=>remembered.push(m.hash),published:()=>{},groom,mediaFailed:t=>feedback.push(t)});
 }
 const observe=(id,text,at=1,session='first')=>({post:{id,kind:'text',revision:text,at,story:{text,title:'',by:'Host'}},sessionId:session,sessionName:session});
 return {roomId,store,observe,reopen,get head(){return head},set publish(fn){publish=fn},accept(m){head=m;return m;},setBudget:n=>store.setBudget(n),feedback,remembered};
}
test('owner order, repeated capture, pinning and session removal survive writer restart',async()=>{
 const f=await fixture(),w=await f.reopen(),x=f.observe('a','First'),y=f.observe('b','Second',2,'second');
 await w.append([y,x]);assert.deepEqual(f.head.entries.map(e=>e.id),['a','b']);
 await w.change({kind:'keep',id:'a'});assert.equal(f.head.entries[0].kept,true);
 const before=f.head.revision;await w.change({kind:'session',id:'b'});assert.equal(f.head.revision,before+1);
 const restored=await f.reopen();await restored.append([x,y]);
 assert.deepEqual(f.head.entries.map(e=>[e.id,e.kept]),[['a',true]]);
});
test('provider outage leaves a signed successor on disk for retry; mismatched provider response is not accepted',async()=>{
 const f=await fixture(),w=await f.reopen();f.publish=async()=>{throw Error('offline')};
 await assert.rejects(w.append([f.observe('c','Offline')]),/offline/);
 assert.equal(f.head.revision,1);assert.equal((await f.store.readPage(f.roomId)).revision,2);
 f.publish=async m=>({...m,hash:'0'.repeat(64)});await assert.rejects(w.sync(),/did not confirm/);
 assert.equal(f.remembered.includes((await f.store.readPage(f.roomId)).hash),false);
 f.publish=async m=>f.accept(m);await (await f.reopen()).sync();assert.equal(f.head.revision,2);
});
test('bytes from an unplayed clip are split, verified, recoverable and evicted before text; a pin survives',async()=>{
 const f=await fixture(),w=await f.reopen();
 const bytes=new Uint8Array(310000).fill(43);let read=0;
 const video=f.observe('clip:a','A goal',2);video.post.kind='clip';video.post.media={mime:'video/mp4',read:async()=>{read++;return [bytes];}};
 await w.append([f.observe('note','First'),video]);assert.equal(read,1);assert.equal(f.head.entries[1].assets.length,2);
 const saved=await Promise.all(f.head.entries[1].assets.map(h=>f.store.readAsset(f.roomId,h)));
 assert.deepEqual(Buffer.concat(saved),Buffer.from(bytes));
 await w.change({kind:'keep',id:'note'});
 const status=await f.store.status();await f.setBudget(status.usedBytes-300000);
 await w.enforceBudget();assert.deepEqual(f.head.entries.map(e=>e.id),['note']);
 await (await f.reopen()).append([video]);assert.equal(read,1);
 // The IndexedDB instance is shared by test rooms. Restore its device preference.
 await f.setBudget(5e9);
});

test('an intervening missing head or fork cannot turn a pruned own or recent chat into a new post',()=>{
 const m=pageMembership();m.update({revision:1,hash:'1',entries:[{id:'a'},{id:'b'}]});m.update(null);
 assert.equal(m.includes('b'),false);assert.equal(m.newChat('b'),false);
 m.update({revision:2,hash:'2',entries:[{id:'a'}]});assert.equal(m.newChat('b'),false);assert.equal(m.newChat('fresh'),true);
 assert.equal(m.update({revision:1,entries:[{id:'b'}]}),false);assert.equal(m.includes('b'),false);
 assert.equal(m.update({revision:2,hash:'other',entries:[{id:'b'}]}),false);assert.equal(m.includes('b'),false);
});

test('an at-capacity text index retires the oldest unkept item before it is signed',()=>{
 const entries=Array.from({length:PAGE_ENTRY_LIMIT+1},(_,i)=>({id:'text-'+i,kind:'text',hash:'4'.repeat(64),sessionId:null,kept:i===0}));
 assert.deepEqual([...trimPageIndex(entries)],['text-1']);
 assert.throws(()=>trimPageIndex(entries.map((e,i)=>({...e,kept:i<PAGE_ENTRY_LIMIT}))),/Unkeep/);
});

test('an attachment receipt waits for coordinator confirmation and can recover the same post',async()=>{
 const f=await fixture(),w=await f.reopen(),id='post:receipt';
 const attachment=f.observe(id,'Attached',2);attachment.post.kind='photo';
 const bytes=new Uint8Array(30).fill(5);let read=0;
 attachment.post.media={mime:'image/jpeg',read:async()=>{read++;return [bytes];}};
 f.publish=async()=>{throw Error('offline')};
 await assert.rejects(w.append([attachment],id),/offline/);
 assert.equal(f.head.entries.length,0);
 f.publish=async m=>f.accept(m);
 assert.equal(await w.append([attachment],id),true);
 assert.equal(read,1);
 assert.deepEqual(f.head.entries.map(e=>e.id),[id]);
 assert.deepEqual(await f.store.readAsset(f.roomId,f.head.entries[0].assets[0]),bytes);
 const rev=f.head.revision;
 assert.equal(await w.append([attachment],id),true);
 assert.equal(f.head.revision,rev);
});

test('a failed attachment stage cannot produce a publication receipt',async()=>{
 const f=await fixture(),w=await f.reopen(),id='post:bad';
 const attachment=f.observe(id,'Maybe attached',2);attachment.post.kind='photo';
 attachment.post.media={mime:'image/jpeg',read:async()=>{throw Error('unreadable');}};
 assert.equal(await w.append([attachment],id),false);
 assert.deepEqual(f.head.entries,[]);
});

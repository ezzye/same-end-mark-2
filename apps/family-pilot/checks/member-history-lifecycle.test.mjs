import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import Module from 'node:module';
import {webcrypto} from 'node:crypto';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const {outputFiles}=await build({stdin:{contents:"export * from './src/room-feed';export * from './src/member-history-lifecycle';export * from './src/member-history-restore';export * from './src/member-history';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/member-lifecycle-test.cjs');mod.filename=process.cwd()+'/member-lifecycle-test.cjs';mod._compile(outputFiles[0].text,mod.filename);const {createRoomFeed,suspendMemberHistory,restoreSignedMemberSnapshot,createMemberHistory}=mod.exports;
const source=await readFile('src/app.ts','utf8');
test('disconnected solo host cannot submit an unsigned post and keeps its draft',()=>{
 const self='abcdefghijklmnop',sent=[],f=createRoomFeed((p,r)=>{sent.push(r);return true},()=>{});let draft='Keep my words';f.setSigner(()=>'{"type":"member-post/1"}',()=>{},true);
 suspendMemberHistory(f,true);
 if(f.send('Host',draft,[],'host',undefined,self))draft='';
 assert.equal(draft,'Keep my words');assert.equal(f.entries.length,0);assert.deepEqual(sent,[]);
 assert.match(source,/activeSocket\.onclose=.*?suspendMemberHistory\(feed,config\.memberHistory===1&&roomProfile===CHAT_ROOM_PROFILE\)/s);
 assert.match(source,/roomProfile=info\.profile;feed\.setSigner\(undefined,undefined,config\.memberHistory===1&&roomProfile===CHAT_ROOM_PROFILE\)/);
});
test('late storage reads cannot restore after opt-out, opt-out then re-enable, or room authority loss',async()=>{
 for(const change of ['off','delete-and-reenable','expired']){
  let resolvePosts,resolvePins,desired=true,epoch=0,authority=true;const observed=[];
  const pending=restoreSignedMemberSnapshot({current:()=>desired&&epoch===0&&authority,readPosts:()=>new Promise(r=>resolvePosts=r),readPins:()=>new Promise(r=>resolvePins=r),restore:r=>observed.push(r),pin:r=>observed.push(r),notify:()=>observed.push('ready')});
  resolvePosts(['private']);resolvePins(['selected']);if(change==='off')desired=false;else if(change==='delete-and-reenable'){desired=false;epoch++;desired=true}else authority=false;
  assert.equal(await pending,false,change);assert.deepEqual(observed,[],change);
 }
 assert.match(source,/beforeRemove:\(\)=>\{memberStorageEpoch\+\+/);
 assert.match(source,/restoreSignedMemberSnapshot\(\{current,readPosts:/);
});
test('restoration rechecks during callbacks and delayed readiness after an opt-out',async()=>{
 let current=true,guard,restored=[];const result=await restoreSignedMemberSnapshot({current:()=>current,readPosts:async()=>['one','two'],readPins:async()=>['pin'],restore:r=>{restored.push(r);current=false},pin:r=>restored.push(r),notify:g=>{guard=g}});assert.equal(result,false);assert.deepEqual(restored,['one']);assert.equal(guard,undefined);
 let timer,wires=[];const old=globalThis.setTimeout;globalThis.setTimeout=fn=>{timer=fn;return 1};try{const h=createMemberHistory({roomId:'r',selfId:'AAAAAAAAAAAAAAAA',role:'host',expiresAtMs:Date.now()+10000,current:()=>true,send:(p,r)=>{wires.push(r);return true},peers:()=>['BBBBBBBBBBBBBBBB'],selected:()=>undefined,canRelay:()=>true,deliver:()=>true,persist:()=>{},persistPin:()=>{},sync:()=>{}});current=true;h.notifyRestored(()=>current);current=false;timer();assert.deepEqual(wires,[]);h.close()}finally{globalThis.setTimeout=old}
});

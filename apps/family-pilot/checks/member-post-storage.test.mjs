import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import 'fake-indexeddb/auto';
import {build} from 'esbuild';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const built=await build({stdin:{contents:`export * from './src/social-feed-disk';export * from './src/room-feed';export * from './src/room-timeline';export * from './src/member-post-writes';export * from './src/clip-storage-default';`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {openSocialFeedDisk,deleteSocialFeedDisk,createRoomFeed,createRoomTimeline,createMemberPostWrites,createClipStorageDefault}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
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

test('restored feed entries become timeline cards in arrival order and live replacements update the existing card',()=>{
 const timeline=createRoomTimeline(),f=createRoomFeed(()=>true,()=>{},()=>Date.now(),e=>{if(!e.parent)timeline.addText(e)}),a=entry('saved older'),b=entry('saved newer');a.arrivedAtMs=1000;b.arrivedAtMs=2000;
 const live=entry('live later');f.receive(author,'viewer',JSON.stringify({type:'text',id:live.id,name:live.name,text:live.text}));
 f.restore([b,a],entries=>entries.filter(e=>!e.parent).sort((x,y)=>x.arrivedAtMs-y.arrivedAtMs).forEach(e=>timeline.restoreText(e)));
 let rows=timeline.reconcile(f.entries.filter(e=>!e.parent),[]);assert.deepEqual(rows.map(x=>x.value.text),['saved older','saved newer','live later']);const key=rows[0].key;
 f.receive(author,'viewer',JSON.stringify({type:'text',id:a.id,name:a.name,text:'authenticated new text'}));rows=timeline.reconcile(f.entries.filter(e=>!e.parent),[]);
 assert.equal(rows.length,3);assert.equal(rows[0].key,key);assert.equal(rows[0].value.text,'authenticated new text');assert.equal(rows.some(x=>x.value.text==='saved older'),false);
});
test('failed IndexedDB write stays pending and explicit retry persists it; reset fences late completions',async()=>{
 const db=await openSocialFeedDisk(room,key),item=entry(),warnings=[];let fail=true,current=true;
 const store={saveMember:async(e,u)=>{if(fail){fail=false;throw Error('injected IndexedDB failure')}return db.saveMember(e,u)}};
 const writes=createMemberPostWrites(()=>warnings.push('failed'));writes.add(item);await writes.flush(store,until,()=>current);assert.equal(writes.failed,true);assert.equal(warnings.length,1);assert.deepEqual(await db.memberPosts(until),[]);
 await writes.flush(store,until,()=>current);assert.equal(writes.failed,false);assert.equal((await db.memberPosts(until))[0].text,item.text);
 let finish;const slow={saveMember:()=>new Promise(resolve=>{finish=resolve})};writes.add(entry('old room'));const pending=writes.flush(slow,until,()=>current);writes.reset();current=false;finish();await pending;assert.equal(writes.failed,false);db.close();await deleteSocialFeedDisk(room,key);
});

test('storage retry control replays a failed member write against an already enabled store',async()=>{
 const db=await openSocialFeedDisk(room,key),item=entry();let fails=true,view,armed=false,finished;const retried=new Promise(resolve=>{finished=resolve});const writes=createMemberPostWrites(()=>controller.external('Member save failed',true));
 const store={saveMember:async(e,u)=>{if(fails){fails=false;throw Error('injected IDB failure')}await db.saveMember(e,u)}};
 const preference={desired:true,persistent:true,set(value){this.desired=value}};
 const controller=createClipStorageDefault({enabled:()=>true,busy:()=>false,needsRetry:()=>writes.failed,enable:()=>writes.flush(store,until,()=>true),remove:async()=>{},beforeRemove(){},show:value=>{view=value;if(armed&&!value.retry&&value.message.includes('are on'))finished()}},preference);
 controller.attach({roomId:room,sourceKey:key,current:()=>true});writes.add(item);await writes.flush(store,until,()=>true);assert.equal(view.retry,true);armed=true;controller.retry();await retried;assert.equal(writes.failed,false);assert.equal(view.retry,false);assert.equal((await db.memberPosts(until))[0].text,item.text);controller.detach();db.close();await deleteSocialFeedDisk(room,key);
});

test('a new store drains pending entries after an older room binding finishes',async()=>{
 let finish,oldCurrent=true;const writes=createMemberPostWrites(()=>{}),old={saveMember:()=>new Promise(resolve=>{finish=resolve})},saved=[],fresh={saveMember:async e=>{saved.push(e.text)}};
 writes.add(entry('first'));const oldFlush=writes.flush(old,until,()=>oldCurrent);oldCurrent=false;writes.add(entry('arrived during rebind'));const newFlush=writes.flush(fresh,until,()=>true);finish();await Promise.all([oldFlush,newFlush]);assert.deepEqual(saved,['first','arrived during rebind']);assert.equal(writes.failed,false);
});
test('signed envelopes and selected pins survive reopening under bounds; deletion fences stale writers',async()=>{
 const db=await openSocialFeedDisk(room,key),firstId=crypto.randomUUID(),first=JSON.stringify({author,id:firstId,text:'original'}),ref=`text:${author}:${firstId}`;
 await db.saveSignedMember(first,until);await db.pinSignedMember(ref,until);
 for(let i=0;i<45;i++)await db.saveSignedMember(JSON.stringify({author,id:crypto.randomUUID(),text:String(i)}),until);
 db.close();const reopened=await openSocialFeedDisk(room,key),rows=await reopened.signedMembers(until);assert.equal(rows.length,33);assert(rows.includes(first));assert.deepEqual(await reopened.signedMemberPins(until),[ref]);
 await deleteSocialFeedDisk(room,key);await assert.rejects(reopened.saveSignedMember(first,until),/changed/);reopened.close();const cleared=await openSocialFeedDisk(room,key);assert.deepEqual(await cleared.signedMembers(until),[]);assert.deepEqual(await cleared.signedMemberPins(until),[]);cleared.close();await deleteSocialFeedDisk(room,key);
});

test('a pinned reply keeps its text parent within the existing 32 other disk records after reopen',async()=>{
 const namespace='member-thread-room';
 const db=await openSocialFeedDisk(namespace,key);
 const question=entry('Which side won the corner?');
 const reply={...entry('The team in red.'),author:'bbbbbbbbbbbbbbbb',parent:{kind:'text',author:question.author,id:question.id}};
 const original=JSON.stringify(question), answer=JSON.stringify(reply);
 const ref=`text:${reply.author}:${reply.id}`;
 // The reply and its pin can reach a holder before the parent.
 await db.saveSignedMember(answer,until);
 await db.pinSignedMember(ref,until);
 await db.saveSignedMember(original,until);
 const later=[];
 for(let i=0;i<45;i++){
  const raw=JSON.stringify(entry(`Later post ${i}`));
  await db.saveSignedMember(raw,until);
  later.push(raw);
 }
 db.close();
 const reopened=await openSocialFeedDisk(namespace,key);
 try{
  assert.deepEqual(await reopened.signedMemberPins(until),[ref]);
  assert.deepEqual(await reopened.signedMembers(until),[answer,original,...later.slice(-31)]);
 }finally{
  reopened.close();
  await deleteSocialFeedDisk(namespace,key);
 }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createHash} from 'node:crypto';
import {indexedDB,IDBKeyRange} from 'fake-indexeddb';
import * as auth from '../page-manifest.mjs';
const bundled=await build({stdin:{contents:"export * from './src/kept-page-store';export * from './src/kept-page-replica';export * from './src/current-engine';",resolveDir:process.cwd()},
 bundle:true,platform:'node',format:'esm',write:false});
const {currentEngine,openKeptPageStore,createMemoryKeptPageStore,createKeptPageReplica,recoverKeptPageHead,purgeKeptGuestCopy}=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));
const text=s=>new TextEncoder().encode(s);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(read,ms=4000){const end=Date.now()+ms;while(Date.now()<end){if(await read())return;await sleep(12);}assert.fail('condition timed out');}
async function owner(){
  const pair=await crypto.subtle.generateKey('Ed25519',false,['sign','verify']);
  const source=Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url'),roomId=await auth.pageRoomId(source);
  const sign=(entries,old)=>auth.signPageManifest({entries,roomId,revision:(old?.revision??0)+1,previousHash:old?.hash??null},pair.privateKey);
  return {source,roomId,sign};
}
const hash=(bytes,algo)=>createHash(algo).update(bytes).digest('hex');
globalThis.indexedDB=indexedDB;globalThis.IDBKeyRange=IDBKeyRange;
test('willing IDB replica resumes sparse bytes, hides removals before next copy, and CAS recovery confirms exact successor',async()=>{
  const {source,roomId,sign}=await owner(),store=await openKeptPageStore();
  const a=text('retained'),b=text('removed'),ha=await auth.pageContentHash(a),hb=await auth.pageContentHash(b);
  const e=(id,h)=>({id,kind:'text',hash:h,kept:false,sessionId:null});
  const first=await sign([e('a',ha),e('b',hb)]), second=await sign([e('a',ha)],first);
  await store.prepareReplica(source,first,first);
  assert.equal(await store.readPost(roomId,'a'),null);
  await store.putReplicaContent(roomId,first.hash,ha,a);await store.putReplicaContent(roomId,first.hash,hb,b);
  const reopened=await openKeptPageStore();assert.deepEqual(await reopened.readPost(roomId,'b'),b);
  await reopened.prepareReplica(source,second,second);
  assert.deepEqual(await reopened.readPost(roomId,'a'),a);assert.equal(await reopened.readPost(roomId,'b'),null);
  assert.equal(await reopened.hasContent(roomId,hb),false);
  let published=0;
  await recoverKeptPageHead(store,roomId,source,async()=>first,async p=>{published++;return p;});assert.equal(published,1);
  await purgeKeptGuestCopy(roomId);assert.equal(await reopened.readPage(roomId),null);assert.equal((await reopened.status()).usedBytes,0);
});
test('a guest can resume after opting back in without reviving an owner-deleted copy',async()=>{
  const {source,roomId,sign}=await owner();
  const normal=await openKeptPageStore();
  let consent=true;
  const reader=await openKeptPageStore(()=>consent);
  const bytes=text('a post to keep'),hash=await auth.pageContentHash(bytes);
  const page=await sign([{id:'post:1',kind:'text',hash,kept:false,sessionId:null}]);
  await reader.prepareReplica(source,page,page);
  await reader.putReplicaContent(roomId,page.hash,hash,bytes);
  await purgeKeptGuestCopy(roomId);
  assert.equal(await reader.readPost(roomId,'post:1'),null);
  await assert.rejects(normal.prepareReplica(source,page,page),/room has been deleted/);
  consent=false;
  await assert.rejects(reader.prepareReplica(source,page,page),/room has been deleted/);
  consent=true;
  await reader.prepareReplica(source,page,page);
  await reader.putReplicaContent(roomId,page.hash,hash,bytes);
  assert.deepEqual(await reader.readPost(roomId,'post:1'),bytes);
  await normal.purgeRoom(roomId);
  await assert.rejects(reader.prepareReplica(source,page,page),/room has been deleted/);
});
test('two peers show newer text before video, reuse photos across heads, load selected assets, and stop serving on consent change',async t=>{
  const {source,roomId,sign}=await owner(),a=createMemoryKeptPageStore(),b=createMemoryKeptPageStore();
  const descriptor=(id,kind,bytes,assets)=>({id,kind,hash:hash(bytes,'sha256'),kept:false,sessionId:null,...(assets?{assets}: {})});
  const photo=text('shared photo'),photoHash=hash(photo,'sha256'),film=new Uint8Array(700000).fill(3),filmHash=hash(film,'sha256');
  const p=text('photo caption'),v=text('long film'),c=text('a new note'),post=descriptor('new','text',c);
  const entries=[descriptor('film','clip',v,[filmHash]),descriptor('photo','photo',p,[photoHash])];
  let published=await sign(entries),canShare=true,bFull=false;
  await a.putAsset(roomId,photoHash,photo);await a.putAsset(roomId,filmHash,film);
  await a.commitPage(source,published,[{id:'film',bytes:v},{id:'photo',bytes:p}]);
  const jobs=new Set(), cache=new Map(), replicas={},calls={a:0,b:0};let requests=0,holdFilm=false,activeFilm=false,cancelledFilm=false;
  const later=fn=>{const timer=setTimeout(()=>{jobs.delete(timer);fn();},0);jobs.add(timer);};
  function engine(id){
    const other=id==='a'?'b':'a';
    return {async put(input){const {bytes,...rest}=input,h=hash(bytes,'sha1'),d={...rest,infoHash:h,sha256:hash(bytes,'sha256'),lengthBytes:bytes.length};
      cache.set(id+h,{descriptor:d,bytes});return d;},
      async fetch(d,_suppliers,signal){requests++;
        const sending=cache.get(other+d.infoHash)?.bytes;
        const header=new TextDecoder().decode(sending?.slice(0,250)).split('\n')[1]??'';
        if(holdFilm&&header.includes(filmHash)){
          activeFilm=true;await new Promise((_,reject)=>signal.addEventListener('abort',()=>{cancelledFilm=true;reject(Error('Superseded'));},{once:true}));
        }
        assert.equal(replicas[other].canServeHash(d.infoHash,id),true);
        assert.equal(await replicas[other].authorizeObject(d.infoHash,id),true);
        const reloaded=await replicas[other].loadObject(d.infoHash,id);
        assert.equal(reloaded.descriptor.sha256,d.sha256);return reloaded.bytes;}};
  }
  for(const [id,other,store] of [['a','b',a],['b','a',b]])replicas[id]=createKeptPageReplica({
    roomId,sourceKey:source,store,engine:engine(id),current:()=>true,canReceive:()=>true,canServe:()=>id==='a'&&canShare,
    fullReplica:()=>id==='b'&&bFull,automaticAsset:entry=>entry.kind!=='clip',readHead:async()=>{calls[id]++;return {roomId,sourceKey:source,hash:published.hash,revision:published.revision};},
    send(peer,raw){later(()=>replicas[peer].receive(id,raw));return true;},changed(){}});
  t.after(()=>{for(const r of Object.values(replicas))r.close();for(const job of jobs)clearTimeout(job);});
  replicas.a.ready('b');replicas.b.ready('a');
  await until(()=>b.hasContent(roomId,photoHash));assert.equal(await b.hasContent(roomId,filmHash),false);
  // Keep the old movie transfer outstanding while the writer creates another revision.
  holdFilm=true;bFull=true;void replicas.b.refresh();await until(()=>activeFilm);
  bFull=false;
  const before=requests;
  const second=await sign([...entries,post],published);
  await a.commitPage(source,second,[{id:'new',bytes:c}]);published=second;await replicas.a.refresh();
  await until(()=>b.hasContent(roomId,post.hash));assert.deepEqual(await b.readPost(roomId,'new'),c);
  assert(cancelledFilm,'new confirmed text superseded the unfinished old movie');
  holdFilm=false;assert(requests-before<=3,'the common photo and old metadata did not transfer again');
  assert.equal(await b.hasContent(roomId,filmHash),false);
  assert.deepEqual(await replicas.b.requestAsset(filmHash),film);
  const openGrant=[...cache.keys()].filter(k=>k[0]==='a').map(k=>k.slice(1)).find(h=>replicas.a.canServeHash(h,'b'));
  assert.ok(openGrant,'the holder has an active object transfer for the prior revision');
  assert.equal(replicas.a.canServeHash(openGrant,'unrelated-peer'),false);
  const third=await sign([entries[0],post],published);await a.commitPage(source,third);published=third;
  await replicas.a.refresh();
  assert.equal(replicas.a.canServeHash(openGrant,'b'),false,'queued old-revision pieces stop on the next coordinator head');
  await until(async()=>(await b.readPage(roomId))?.hash===third.hash);
  assert.equal(await b.readAsset(roomId,photoHash),null);
  assert(calls.a<requests*2,'tracker queries are shared across chunk authorizations');
  const key=[...cache.keys()].at(-1).slice(1);
  canShare=false;assert.equal(await replicas.a.authorizeObject(key,'b'),false);
});

// A reader's page while the owner keeps writing: recorded live on 23 November as a feed that emptied on every new post.
async function readerAndOwner(t,options={}){
  const {source,roomId,sign}=await owner(),a=createMemoryKeptPageStore(),b=createMemoryKeptPageStore();
  const note=(id,words)=>({entry:{id,kind:'text',hash:hash(text(words),'sha256'),kept:false,sessionId:null},bytes:text(words)});
  const cache=new Map(),replicas={},jobs=new Set(),shown=[];
  const headFor=page=>({roomId,sourceKey:source,hash:page.hash,revision:page.revision});
  let published,readerHead=()=>headFor(published),reachable=true;
  const later=fn=>{const timer=setTimeout(()=>{jobs.delete(timer);fn();},0);jobs.add(timer);};
  const engine=id=>({
    async put(input){const {bytes,...rest}=input,h=hash(bytes,'sha1'),d={...rest,infoHash:h,sha256:hash(bytes,'sha256'),lengthBytes:bytes.length};cache.set(id+h,{descriptor:d,bytes});return d;},
    async fetch(d){if(!reachable)throw Error('No peer');return (await replicas[id==='a'?'b':'a'].loadObject(d.infoHash,id)).bytes;}});
  async function publish(notes,old){
    const next=await sign(notes.map(n=>n.entry),old);
    await a.commitPage(source,next,notes.map(n=>({id:n.entry.id,bytes:n.bytes})));published=next;
    if(replicas.a)await replicas.a.refresh();
    return next;
  }
  const first=await publish(options.first.map(([id,words])=>note(id,words)));
  const connect=(id,other,store)=>createKeptPageReplica({
    roomId,sourceKey:source,store,engine:engine(id),current:()=>true,canReceive:()=>true,canServe:()=>id==='a',holdMs:options.holdMs,
    readHead:async()=>id==='b'?readerHead():headFor(published),
    unavailable:kind=>{if(id==='b')options.onUnavailable?.(kind);},
    send(_peer,raw){if(reachable)later(()=>replicas[other].receive(id,raw));return true;},
    changed(page){if(id==='b'){const last=shown.at(-1),now=page?page.revision:null;if(last!==now&&(shown.length||now!==null))shown.push(now);}}});
  replicas.a=connect('a','b',a);
  replicas.b=connect('b','a',b);
  t.after(()=>{for(const r of Object.values(replicas))r.close();for(const job of jobs)clearTimeout(job);});
  replicas.a.ready('b');replicas.b.ready('a');
  await until(()=>shown.at(-1)===first.revision);
  return {
    note,publish,headFor,first,shown,reader:replicas.b,store:b,roomId,
    restartReader(store){
      replicas.b.close();
      replicas.b=connect('b','a',store);
      replicas.b.ready('a');
    },
    cut(){reachable=false;},restore(){reachable=true;},
    setHead(head){readerHead=()=>head;},
    failHead(error){readerHead=()=>{throw error;};},
  };
}
test('a reader changing storage can get the signed page again over the existing connection',async t=>{
  const f=await readerAndOwner(t,{first:[['post','a post to keep']]});
  const newStore=createMemoryKeptPageStore();
  f.restartReader(newStore);
  await until(async()=>!!await newStore.readPost(f.roomId,'post'));
  assert.deepEqual(await newStore.readPost(f.roomId,'post'),text('a post to keep'));
});
test('authority loss reports waiting before the old display deadline and definitive loss reports gone',async t=>{
  const events=[];
  const f=await readerAndOwner(t,{first:[['a','last good text']],holdMs:800,onUnavailable:kind=>events.push(kind)});
  f.failHead(Error('control temporarily unreachable'));
  await assert.rejects(f.reader.refresh(),/unreachable/);
  assert.deepEqual(events,['waiting']);
  assert.deepEqual(f.shown,[1],'the separate authority event does not clear the legacy display');
  assert.equal(f.reader.isCurrentHead(f.first),false);
  f.setHead(f.headFor(f.first));
  await f.reader.refresh();
  assert.equal(f.reader.isCurrentHead(f.first),true);
  f.setHead(null);
  await f.reader.refresh();
  assert.deepEqual(events,['waiting','gone']);
  assert.equal(f.shown.at(-1),null);
});

test('a reader keeps the page on screen while the owner adds posts',async t=>{
  const f=await readerAndOwner(t,{first:[['a','first words'],['b','second words']]});
  let page=f.first;const notes=[f.note('a','first words'),f.note('b','second words')];
  for(const id of ['c','d','e']){
    notes.push(f.note(id,'words '+id));page=await f.publish(notes,page);
    await until(()=>f.shown.at(-1)===page.revision);
  }
  assert.deepEqual(f.shown,[1,2,3,4],'each revision replaced the last with nothing shown as empty in between');
});
test('a removed post leaves the reader when the next signed list arrives, with no empty page first',async t=>{
  const f=await readerAndOwner(t,{first:[['a','kept words'],['b','removed words']]});
  const second=await f.publish([f.note('a','kept words')],f.first);
  await until(()=>f.shown.at(-1)===second.revision);
  assert.deepEqual(f.shown,[1,2]);
  assert.equal(await f.store.readPost(f.roomId,'b'),null,'the removed words are gone from the reader');
});
test('a superseded page is hidden once its replacement cannot be fetched in time',async t=>{
  const f=await readerAndOwner(t,{first:[['a','old words']],holdMs:60});
  f.cut();
  await f.publish([f.note('a','old words'),f.note('b','new words')],f.first);
  void f.reader.refresh().catch(()=>{});
  await sleep(20);assert.deepEqual(f.shown,[1],'still on screen inside the wait');
  await until(()=>f.shown.at(-1)===null,1000);
  assert.deepEqual(f.shown,[1,null]);
});

test('successive coordinator heads and failed checks share the first display deadline',async t=>{
  const f=await readerAndOwner(t,{first:[['a','old words']],holdMs:700});
  f.cut();
  const notes=[f.note('a','old words')];
  const second=await f.publish(notes,f.first);
  const third=await f.publish(notes,second);
  const fourth=await f.publish(notes,third);
  f.setHead(f.headFor(second));
  await f.reader.refresh();
  assert.deepEqual(f.shown,[1]);
  await sleep(400);
  for(const page of [third,fourth]){
    f.setHead(f.headFor(page));
    await f.reader.refresh();
  }
  f.failHead(Object.assign(Error('Coordinator unavailable'),{status:503}));
  await Promise.allSettled([f.reader.refresh()]);
  await until(()=>f.shown.at(-1)===null,500);
  assert.deepEqual(f.shown,[1,null]);
});

test('a retained page displays without authorizing old post reads',async t=>{
  const f=await readerAndOwner(t,{first:[['a','removed words']]});
  await until(()=>f.store.readPost(f.roomId,'a'));
  assert.equal(f.reader.isCurrentHead(f.first),true);
  assert.deepEqual(await f.reader.requestPost('a'),text('removed words'));
  f.cut();
  const second=await f.publish([f.note('b','replacement')],f.first);
  await f.reader.refresh();
  assert.deepEqual(f.shown,[1]);
  assert.equal(f.reader.isCurrentHead(f.first),false);
  assert.equal(await f.reader.requestPost('a'),null);
  f.restore();
  await f.reader.refresh();
  await until(()=>f.shown.at(-1)===2);
  assert.equal(f.reader.isCurrentHead(f.first),false);
  assert.equal(f.reader.isCurrentHead(second),true);
  assert.equal(await f.reader.requestPost('a'),null);
  await until(()=>f.store.readPost(f.roomId,'b'));
  assert.deepEqual(await f.reader.requestPost('b'),text('replacement'));
  f.cut();
  f.setHead(f.headFor(f.first));
  await Promise.allSettled([f.reader.refresh()]);
  assert.deepEqual(f.shown,[1,2,null]);
  assert.equal(f.reader.isCurrentHead(second),false);
});

test('network and 5xx failures leave a previously verified page visible',async t=>{
  const f=await readerAndOwner(t,{first:[['a','old words']]});
  f.cut();
  for(const error of [new TypeError('Fetch failed'),Object.assign(Error('Upstream unavailable'),{status:503})]){
    f.failHead(error);
    await Promise.allSettled([f.reader.refresh()]);
    assert.deepEqual(f.shown,[1]);
  }
});

test('denied, missing and invalid coordinator heads hide the displayed page',async t=>{
  for(const [label,observe] of [
    ['denied',f=>f.failHead(Object.assign(Error('Access denied'),{status:403}))],
    ['missing',f=>f.setHead(null)],
    ['malformed hash',f=>f.setHead({...f.headFor(f.first),revision:2,hash:'invalid'})],
    ['wrong room',f=>f.setHead({...f.headFor(f.first),hash:'2'.repeat(64),roomId:'B'.repeat(21)+'A',revision:2})],
    ['wrong source',f=>f.setHead({...f.headFor(f.first),hash:'2'.repeat(64),sourceKey:'B'.repeat(42)+'A',revision:2})],
    ['conflicting revision at the same hash',f=>f.setHead({...f.headFor(f.first),revision:2})],
    ['conflicting hash at the same revision',f=>f.setHead({...f.headFor(f.first),hash:'1'.repeat(64)})],
  ])await t.test(label,async t=>{
    const f=await readerAndOwner(t,{first:[['a','old words']]});
    f.cut();
    observe(f);
    await Promise.allSettled([f.reader.refresh()]);
    assert.deepEqual(f.shown,[1,null]);
    assert.equal(f.reader.isCurrentHead(f.first),false);
    assert.equal(await f.reader.requestPost('a'),null);
  });
});

test('a refresh waiting on old local storage cannot resurrect a missing page',async t=>{
  const f=await readerAndOwner(t,{first:[['a','old words']]});
  await until(()=>f.store.readPost(f.roomId,'a'));
  f.cut();
  const entered=Promise.withResolvers(),release=Promise.withResolvers();
  const readPage=f.store.readPage;
  let paused=false;
  f.store.readPage=async room=>{
    const page=await readPage(room);
    if(!paused){
      paused=true;
      entered.resolve();
      await release.promise;
    }
    return page;
  };
  const older=f.reader.refresh().catch(()=>{});
  t.after(()=>release.resolve());
  await entered.promise;
  f.setHead(null);
  await Promise.allSettled([f.reader.refresh()]);
  assert.deepEqual(f.shown,[1,null]);
  release.resolve();
  await older;
  assert.deepEqual(f.shown,[1,null]);
  assert.equal(f.reader.isCurrentHead(f.first),false);
});

test('an in-flight local post read loses authority when the coordinator accepts a replacement',async t=>{
  const f=await readerAndOwner(t,{first:[['a','removed words']]});
  await until(()=>f.store.readPost(f.roomId,'a'));
  f.cut();
  const entered=Promise.withResolvers(),release=Promise.withResolvers();
  const readPost=f.store.readPost;
  f.store.readPost=async (room,id)=>{
    const bytes=await readPost(room,id);
    entered.resolve();
    await release.promise;
    return bytes;
  };
  const pending=f.reader.requestPost('a');
  t.after(()=>release.resolve());
  await entered.promise;
  await f.publish([f.note('b','replacement')],f.first);
  await f.reader.refresh();
  assert.deepEqual(f.shown,[1]);
  release.resolve();
  assert.equal(await pending,null);
});

// A page with a picture, a sound file and a video, held by its owner and opened by a reader on another computer.
async function mediaPage(t,{wire=(read=>read()),budget,missing=()=>false,backup=false,automaticAsset,holdBackgroundMedia,holdBackgroundVideo,fullReplica,readerStore,keepEntry,skipEntry,recognizeOwner=false,ownerAnnouncement='normal',negotiateOwner=true,savedPage=false,olderText,route=(_id,_message,deliver)=>deliver()}={}){
  const {source,roomId,sign}=await owner(),a=createMemoryKeptPageStore(),b=readerStore??createMemoryKeptPageStore();
  if(budget)await b.setBudget(budget);
  const file=(fill,size)=>{const bytes=new Uint8Array(size).fill(fill);return {bytes,hash:hash(bytes,'sha256')};};
  const files={photo:[file(1,90_000)],audio:[file(2,200_000),file(3,60_000)],clip:[file(4,256*1024),file(5,256*1024),file(6,120_000)]};
  const entries=[],posts=[];
  if(olderText){
    const bytes=text(olderText);
    entries.push({id:'text:1',kind:'text',hash:hash(bytes,'sha256'),kept:false,sessionId:null});
    posts.push({id:'text:1',bytes});
  }
  for(const [kind,parts] of Object.entries(files)){
    const words=text('about the '+kind);
    entries.push({id:kind+':1',kind,hash:hash(words,'sha256'),kept:false,sessionId:null,assets:parts.map(p=>p.hash)});
    posts.push({id:kind+':1',bytes:words});
    for(const part of parts)await a.putAsset(roomId,part.hash,part.bytes);
  }
  const page=await sign(entries);await a.commitPage(source,page,posts);
  if(savedPage)await b.prepareReplica(source,page,page);
  const relay=createMemoryKeptPageStore();
  if(backup){
    await relay.prepareReplica(source,page,page);
    for(const part of Object.values(files).flat())if(missing(part.hash,files))await relay.putReplicaContent(roomId,page.hash,part.hash,part.bytes);
  }
  const ownerRead=a.readAsset;
  a.readAsset=(room,hash)=>missing(hash,files)?Promise.resolve(null):ownerRead(room,hash);
  const cache=new Map(),replicas={},jobs=new Set(),engines={},assetRequests=[];
  const later=fn=>{const timer=setTimeout(()=>{jobs.delete(timer);fn();},0);jobs.add(timer);};
  const engine=id=>{const state={closed:false};return Object.assign(state,{
    async put(input){if(state.closed)throw Error('engine closed');const {bytes,...rest}=input,h=hash(bytes,'sha1'),d={...rest,infoHash:h,sha256:hash(bytes,'sha256'),lengthBytes:bytes.length};cache.set(id+h,d);return d;},
    async fetch(d,[other]){if(state.closed)throw Error('engine closed');
      if(engines[other].closed||!replicas[other].canServeHash(d.infoHash,id)||!await replicas[other].authorizeObject(d.infoHash,id))throw Error('No supplier');
      return (await replicas[other].loadObject(d.infoHash,id)).bytes;}});};
  for(const [id,store] of [['a',a],['b',b],...(backup?[['c',relay]]:[])]){
    engines[id]=engine(id);
    replicas[id]=createKeptPageReplica({roomId,sourceKey:source,store,engine:wire(()=>engines[id]),current:()=>true,canReceive:()=>id==='b',canServe:()=>id!=='b',isOwnerPeer:recognizeOwner&&id==='b'?peer=>peer==='a':undefined,automaticAsset,holdBackgroundMedia,holdBackgroundVideo,fullReplica,keepEntry:id==='b'?keepEntry:undefined,skipEntry:id==='b'?skipEntry:undefined,
      readHead:async()=>({roomId,sourceKey:source,hash:page.hash,revision:page.revision}),
      send(peer,raw){
        const m=JSON.parse(raw);
        if(id==='b'&&m.op==='get'&&m.t.kind==='asset')assetRequests.push({peer,hash:m.t.key});
        if(id==='a'&&peer==='b'){
          if(!negotiateOwner)return true;
          if(m.op==='offer'){
            if(ownerAnnouncement==='missing')return true;
            if(ownerAnnouncement==='stale')raw=JSON.stringify({...m,head:'0'.repeat(64)});
          }
        }
        route(id,m,()=>later(()=>replicas[peer].receive(id,raw)));return true;
      },changed(){}});
  }
  t.after(()=>{for(const r of Object.values(replicas))r.close();for(const job of jobs)clearTimeout(job);});
  replicas.a.ready('b');replicas.b.ready('a');
  if(backup){replicas.c.ready('b');replicas.b.ready('c');}
  const every=Object.values(files).flat().map(f=>f.hash);
  return {files,every,page,reader:replicas.b,store:b,roomId,assetRequests,
    disconnectPeers(){replicas.b.forget('a');replicas.a.forget('b');},
    reconnectPeers(){replicas.a.ready('b');replicas.b.ready('a');},
    reconnectOwner(){engines.a.closed=true;engines.a=engine('a');}};
}
test('everything on the page reaches a reader in the end: pictures, then sound, then video, without being asked for',async t=>{
  const f=await mediaPage(t);
  await until(async()=>{const held=await f.store.heldContent(f.roomId);return f.every.every(h=>held.has(h));});
  assert.equal(f.reader.reachable(),true);
  assert.deepEqual(await f.store.readAsset(f.roomId,f.files.clip[2].hash),f.files.clip[2].bytes);
});

test('ordinary text and a signed photo arrive before an unrelated slow clip post',async t=>{
  let releaseClip;
  const f=await mediaPage(t,{olderText:'a room note',fullReplica:()=>true,route(id,m,deliver){
    if(id==='b'&&m.op==='get'&&m.t.kind==='post'&&m.t.key==='clip:1'&&!releaseClip){releaseClip=deliver;return;}
    deliver();
  }});
  await until(()=>releaseClip);
  assert.deepEqual(await f.store.readPost(f.roomId,'text:1'),text('a room note'));
  assert.deepEqual(await f.store.readPost(f.roomId,'photo:1'),text('about the photo'));
  const [photo]=f.files.photo;
  assert.deepEqual(await f.store.readAsset(f.roomId,photo.hash),photo.bytes);
  assert.equal(await f.store.readPost(f.roomId,'clip:1'),null);
  releaseClip();
  await until(()=>f.store.readPost(f.roomId,'clip:1'));
  assert.deepEqual(await f.store.readPost(f.roomId,'clip:1'),text('about the clip'));
  assert.equal(f.assetRequests.filter(r=>r.hash===photo.hash).length,1);
});

for(const ownerAnnouncement of ['missing','stale'])test(`current signed assets wait for normal suppliers before falling back to an owner with a ${ownerAnnouncement} offer`,async t=>{
  const f=await mediaPage(t,{backup:true,recognizeOwner:true,ownerAnnouncement,automaticAsset:()=>false,
    holdBackgroundVideo:()=>true,fullReplica:()=>true,missing:(hash,files)=>hash===files.audio[0].hash});
  const {photo,audio,clip}=f.files;
  await until(()=>f.store.hasContent(f.roomId,audio[1].hash));
  assert.deepEqual(await f.store.readAsset(f.roomId,photo[0].hash),photo[0].bytes);
  assert.deepEqual(f.assetRequests.filter(r=>r.hash===photo[0].hash).map(r=>r.peer),['c','a']);
  assert.deepEqual(f.assetRequests.filter(r=>r.hash===audio[0].hash).map(r=>r.peer),['c']);
  assert(!f.assetRequests.some(r=>clip.some(part=>part.hash===r.hash)),'ordinary video stays held');
  assert.deepEqual(await f.reader.requestAsset(clip[0].hash),clip[0].bytes,'an explicit read can use the same authorized fallback');
});

test('a ready owner without a replica handshake is not queried for an asset',async t=>{
  const f=await mediaPage(t,{backup:true,recognizeOwner:true,negotiateOwner:false,automaticAsset:()=>false});
  await until(()=>f.reader.reachable());
  assert.equal(await f.reader.requestAsset(f.files.photo[0].hash),null);
  assert(!f.assetRequests.some(r=>r.peer==='a'));
});

test('a negotiated owner fills the missing asset of an already verified local page without offers',async t=>{
  const f=await mediaPage(t,{savedPage:true,recognizeOwner:true,ownerAnnouncement:'missing',
    automaticAsset:entry=>entry.kind==='photo'});
  await until(()=>f.store.hasContent(f.roomId,f.files.photo[0].hash));
  assert.deepEqual(await f.store.readAsset(f.roomId,f.files.photo[0].hash),f.files.photo[0].bytes);
  assert.deepEqual(f.assetRequests.map(r=>r.peer),['a']);
});

test('a negotiated owner without an offer supplies a missing post from the verified current page',async t=>{
  const f=await mediaPage(t,{savedPage:true,recognizeOwner:true,ownerAnnouncement:'missing',automaticAsset:()=>false});
  await until(()=>f.store.readPost(f.roomId,'photo:1'));
  assert.deepEqual(await f.store.readPost(f.roomId,'photo:1'),text('about the photo'));
  assert.deepEqual(await f.reader.requestPost('photo:1'),text('about the photo'));
});

test('an owner without a replica handshake cannot supply a post without an offer',async t=>{
  const f=await mediaPage(t,{savedPage:true,recognizeOwner:true,ownerAnnouncement:'missing',negotiateOwner:false,automaticAsset:()=>false});
  await sleep(50);
  assert.equal(await f.reader.requestPost('photo:1'),null);
  assert.equal(await f.store.readPost(f.roomId,'photo:1'),null);
});

test('a current owner tried through its normal offer is not asked for the same missing part again in that pass',async t=>{
  const f=await mediaPage(t,{recognizeOwner:true,automaticAsset:entry=>entry.kind==='photo',
    missing:(hash,files)=>hash===files.photo[0].hash});
  await until(()=>f.assetRequests.some(r=>r.hash===f.files.photo[0].hash));
  await sleep(100);
  assert.deepEqual(f.assetRequests.filter(r=>r.hash===f.files.photo[0].hash).map(r=>r.peer),['a']);
});
test('a reader short of room keeps its pictures and leaves sound and video until they are asked for',async t=>{
  const f=await mediaPage(t,{budget:400_000});
  await until(async()=>(await f.store.heldContent(f.roomId)).has(f.files.photo[0].hash));
  await sleep(150);
  const held=await f.store.heldContent(f.roomId);
  assert.equal(held.has(f.files.photo[0].hash),true);
  assert.equal(f.files.clip.some(part=>held.has(part.hash)),false,'video was not fetched into a store with no room for it');
});
test('files still reach a reader after the owner’s room has reconnected with a new peer engine',async t=>{
  const part=f=>f.files.clip[0];
  const released=await mediaPage(t,{wire:read=>read(),budget:300_000});
  await until(async()=>(await released.store.heldContent(released.roomId)).has(released.files.photo[0].hash));
  released.reconnectOwner();
  assert.equal(await released.reader.requestAsset(part(released).hash),null,'released wiring: the owner kept its first, closed engine and can supply nothing');
  const fixed=await mediaPage(t,{wire:currentEngine,budget:300_000});
  await until(async()=>(await fixed.store.heldContent(fixed.roomId)).has(fixed.files.photo[0].hash));
  fixed.reconnectOwner();
  assert.deepEqual(await fixed.reader.requestAsset(part(fixed).hash),part(fixed).bytes);
});

test('a late reader automatically receives entries older than the first 160',async t=>{
  const first=Array.from({length:165},(_,n)=>['line-'+n,'Words from post '+n]);
  const f=await readerAndOwner(t,{first});
  await until(()=>f.store.hasContent(f.roomId,f.first.entries[0].hash),15_000);
  assert.equal((await f.store.heldContent(f.roomId)).size,165);
});

test('one absent photo does not strand later audio and video',async t=>{
  const f=await mediaPage(t,{missing:(hash,files)=>hash===files.photo[0].hash});
  await until(()=>f.store.hasContent(f.roomId,f.files.clip.at(-1).hash));
  assert.equal(await f.store.hasContent(f.roomId,f.files.photo[0].hash),false);
  assert.deepEqual(await f.store.readAsset(f.roomId,f.files.audio[0].hash),f.files.audio[0].bytes);
});

test('two sparse suppliers together complete a reader without manual Get',async t=>{
  const f=await mediaPage(t,{missing:(hash,files)=>hash===files.audio[0].hash,backup:true});
  await until(async()=>{const held=await f.store.heldContent(f.roomId);return f.every.every(h=>held.has(h));});
});

test('an oversized audio part is skipped while a smaller one that fits still arrives',async t=>{
  const f=await mediaPage(t,{budget:160_000});
  await until(()=>f.store.hasContent(f.roomId,f.files.audio[1].hash));
  assert.equal(await f.store.hasContent(f.roomId,f.files.photo[0].hash),true);
  assert.equal(await f.store.hasContent(f.roomId,f.files.audio[0].hash),false);
  assert.deepEqual(await f.reader.requestAsset(f.files.clip[0].hash),f.files.clip[0].bytes);
});

test('a saved Keep copies pinned media when a supplier returns to a full reader, and local Remove blocks retries',async t=>{
  const store=await openKeptPageStore();
  let pinned=false,removed=false;
  const f=await mediaPage(t,{readerStore:store,automaticAsset:e=>e.kind==='audio',
    keepEntry:e=>pinned&&e.kind==='photo',skipEntry:e=>removed&&e.kind==='photo'});
  const {roomId,files,reader,page}=f, [largeAudio,smallAudio]=files.audio, photo=files.photo[0];
  const photoEntry=page.entries.find(e=>e.kind==='photo');
  t.after(()=>store.purgeRoom(roomId));
  await until(async()=>await store.hasContent(roomId,largeAudio.hash)&&await store.hasContent(roomId,smallAudio.hash));
  assert.equal(await store.hasContent(roomId,photo.hash),false);
  await store.setBudget((await store.status()).usedBytes);
  assert.equal((await store.status()).freeBytes,0);
  f.disconnectPeers();
  pinned=true;
  const hashes=[photoEntry.hash,photo.hash];
  store.protect(roomId,hashes);
  reader.choicesChanged();
  assert.equal(await store.hasContent(roomId,photo.hash),false);
  f.reconnectPeers();
  await until(()=>store.hasContent(roomId,photo.hash));
  assert.deepEqual(await store.readAsset(roomId,photo.hash),photo.bytes);
  assert.equal(await store.hasContent(roomId,largeAudio.hash),false,'the pin took priority over cached unkept media');
  pinned=false;removed=true;
  store.protect(roomId,[],hashes);
  reader.choicesChanged();
  await store.dropContent(roomId,hashes);
  await reader.refresh();
  assert.equal(await reader.requestAsset(photo.hash),null);
  assert.equal(await reader.requestPost(photoEntry.id),null);
  assert.equal(await store.hasContent(roomId,photo.hash),false);
  assert.equal(await store.hasContent(roomId,photoEntry.hash),false);
  removed=false;
  store.protect(roomId,[]);
  reader.choicesChanged();
  await until(()=>store.hasContent(roomId,photoEntry.hash));
  assert.deepEqual(await reader.requestAsset(photo.hash),photo.bytes);
});

test('turning off automatic video keeps it on demand while other media arrives',async t=>{
  const f=await mediaPage(t,{automaticAsset:e=>e.kind!=='clip'});
  await until(()=>f.store.hasContent(f.roomId,f.files.audio[1].hash));
  await f.reader.refresh();
  assert.equal(await f.store.hasContent(f.roomId,f.files.clip[0].hash),false);
  assert.deepEqual(await f.reader.requestAsset(f.files.clip[0].hash),f.files.clip[0].bytes);
});

test('picture priority holds automatic media, permits a requested asset, and resumes copying on release',async t=>{
  let pictureWorking=true;
  const f=await mediaPage(t,{automaticAsset:()=>!pictureWorking});
  await until(()=>f.store.hasContent(f.roomId,f.page.entries[0].hash));
  await sleep(150);
  assert.equal((await f.store.heldContent(f.roomId)).has(f.files.photo[0].hash),false);
  assert.deepEqual(await f.reader.requestAsset(f.files.clip[0].hash),f.files.clip[0].bytes,'explicit request bypasses the automatic hold');
  pictureWorking=false;
  f.reader.choicesChanged();
  await until(async()=>{const held=await f.store.heldContent(f.roomId);return f.every.every(h=>held.has(h));});
});

function holdFirstKeptFetch(matches){
  let signal,release;
  let count=0;
  return {
    get signal(){return signal;},
    get count(){return count;},
    release(){release();},
    wire:read=>({
      put:(...args)=>read().put(...args),
      async fetch(descriptor,peers,attempt,...rest){
        if(matches(descriptor)){
          count++;
          if(!signal){
            signal=attempt;
            await new Promise((resolve,reject)=>{
              const abort=()=>reject(Error('Page transfer stopped'));
              release=()=>{attempt.removeEventListener('abort',abort);resolve();};
              attempt.addEventListener('abort',abort,{once:true});
            });
          }
        }
        return read().fetch(descriptor,peers,attempt,...rest);
      },
    }),
  };
}

test('live picture pressure crossings leave the original signed post transfer intact',async t=>{
  let pressure=true;
  const fetch=holdFirstKeptFetch(d=>d.lengthBytes<200);
  const f=await mediaPage(t,{savedPage:true,wire:fetch.wire,holdBackgroundMedia:()=>pressure});
  await until(()=>fetch.signal);
  for(const state of [false,true,false,true]){
    pressure=state;
    f.reader.deliveryChanged();
    assert.equal(fetch.signal.aborted,false);
  }
  fetch.release();
  await until(()=>f.store.readPost(f.roomId,'clip:1'));
  assert.deepEqual(await f.store.readPost(f.roomId,'clip:1'),text('about the clip'));
  assert.equal(await f.store.hasContent(f.roomId,f.files.photo[0].hash),false);
});

test('a real reader removal still cancels that admitted signed post',async t=>{
  let removed=false;
  const fetch=holdFirstKeptFetch(d=>d.lengthBytes<200);
  const f=await mediaPage(t,{savedPage:true,wire:fetch.wire,holdBackgroundMedia:()=>true,skipEntry:e=>removed&&e.id==='clip:1'});
  await until(()=>fetch.signal);
  removed=true;
  f.reader.choicesChanged();
  assert.equal(fetch.signal.aborted,true);
  await until(()=>f.store.readPost(f.roomId,'audio:1'));
  assert.equal(await f.store.readPost(f.roomId,'clip:1'),null);
});

test('picture pressure retains an admitted clip part, defers its siblings, and resumes from the stored part',async t=>{
  let pressure=false;
  const fetch=holdFirstKeptFetch(d=>d.lengthBytes>256*1024);
  const f=await mediaPage(t,{wire:fetch.wire,holdBackgroundVideo:()=>pressure});
  await until(()=>fetch.signal);
  const [first,...later]=f.files.clip;
  pressure=true;
  f.reader.deliveryChanged();
  assert.equal(fetch.signal.aborted,false);
  fetch.release();
  await until(()=>f.store.hasContent(f.roomId,first.hash));
  assert.deepEqual(await f.store.readAsset(f.roomId,first.hash),first.bytes);
  assert.equal(f.assetRequests.some(r=>later.some(part=>part.hash===r.hash)),false);
  pressure=false;
  f.reader.deliveryChanged();
  await until(async()=>{const held=await f.store.heldContent(f.roomId);return f.files.clip.every(p=>held.has(p.hash));});
  assert.equal(f.assetRequests.filter(r=>r.hash===first.hash).length,1);
  assert.equal(fetch.count,2);
});

test('a full replica holds background video for the live picture, then resumes the remaining copies',async t=>{
  let streaming=true;
  const f=await mediaPage(t,{automaticAsset:()=>false,fullReplica:()=>true,holdBackgroundVideo:()=>streaming});
  await until(()=>f.store.hasContent(f.roomId,f.files.audio[1].hash));
  await f.reader.refresh();
  assert.equal(await f.store.hasContent(f.roomId,f.files.photo[0].hash),true,'full replica still receives lighter media');
  assert.equal(await f.store.hasContent(f.roomId,f.files.clip[0].hash),false);
  assert.deepEqual(await f.reader.requestAsset(f.files.clip[0].hash),f.files.clip[0].bytes,'explicit playback can request a held video');
  await f.reader.refresh();
  assert.equal(await f.store.hasContent(f.roomId,f.files.clip[1].hash),false);
  streaming=false;
  f.reader.choicesChanged();
  await until(async()=>{const held=await f.store.heldContent(f.roomId);return f.every.every(h=>held.has(h));});
});

test('an explicit Keep takes priority while a full replica holds its background video',async t=>{
  let keep=false;
  const store=await openKeptPageStore();
  const f=await mediaPage(t,{readerStore:store,fullReplica:()=>true,holdBackgroundVideo:()=>true,keepEntry:e=>keep&&e.kind==='clip'});
  t.after(()=>store.purgeRoom(f.roomId));
  await until(()=>f.store.hasContent(f.roomId,f.files.audio[1].hash));
  await f.reader.refresh();
  assert.equal(await f.store.hasContent(f.roomId,f.files.clip[2].hash),false);
  keep=true;
  const clip=f.page.entries.find(e=>e.kind==='clip');
  store.protect(f.roomId,[clip.hash,...clip.assets]);
  f.reader.choicesChanged();
  await until(()=>f.store.hasContent(f.roomId,f.files.clip[2].hash));
});

test('release cannot invent a missing copy, but a returning supplier completes it',async t=>{
  let pictureWorking=true;
  const f=await mediaPage(t,{automaticAsset:()=>!pictureWorking});
  await until(()=>f.store.hasContent(f.roomId,f.page.entries[0].hash));
  f.disconnectPeers();
  pictureWorking=false;
  f.reader.choicesChanged();
  await sleep(200);
  assert.equal(await f.store.hasContent(f.roomId,f.files.photo[0].hash),false);
  f.reconnectPeers();
  await until(async()=>{const held=await f.store.heldContent(f.roomId);return f.every.every(h=>held.has(h));});
});

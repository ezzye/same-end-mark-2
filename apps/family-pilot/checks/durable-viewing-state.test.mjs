import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {build} from 'esbuild';
const built=await build({stdin:{contents:`export * from './src/durable-viewing-state';export * from './src/social-feed-disk'`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createDurableViewing,cleanViewing,openSocialFeedDisk,deleteSocialFeedDisk}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const now=1000,until=9000,base={version:1,until,draft:'old',muted:true,selected:null,anchor:null,positions:[]};
test('late hydrate preserves independent user edits and cannot write before reading',async()=>{let resolve, writes=[];const store={viewing:()=>new Promise(r=>resolve=r),saveViewing:async v=>writes.push(v)};const c=createDurableViewing(store,until,{now:()=>now,delay:1});const loading=c.hydrate();c.update('draft','new');c.update('muted',false);await new Promise(r=>setTimeout(r,5));assert.equal(writes.length,0);resolve(base);await loading;await c.flush();assert.equal(c.snapshot().draft,'new');assert.equal(c.snapshot().muted,false);assert.equal(writes.at(-1).draft,'new');c.close()});
test('serialized writes cannot resurrect a sent draft',async()=>{let finish;const writes=[],store={viewing:async()=>base,saveViewing:v=>new Promise(r=>{writes.push(v);if(writes.length===1)finish=r;else r()})};const c=createDurableViewing(store,until,{now:()=>now});await c.hydrate();c.update('draft','unsent');const flushing=c.flush();c.update('draft','');const again=c.flush();finish();await Promise.all([flushing,again]);assert.deepEqual(writes.map(v=>v.draft),['unsent','']);c.close()});
test('expires and rejects incompatible or malformed positions without playback intent',()=>{const p={post:'post',asset:'hash',kind:'video',seconds:2,duration:10,expires:8000};const saved={...base,positions:[p,{...p,kind:'audio',seconds:12},{...p,expires:1000}],playing:true};const clean=cleanViewing(saved,until,now);assert.deepEqual(clean.positions,[p]);assert.equal('playing' in clean,false);assert.deepEqual(cleanViewing(saved,until,until).positions,[]);assert.equal(cleanViewing(saved,until+1,now).draft,'')});
test('viewing state shares R73 generation fence and room namespace',async()=>{const room='durable-room',key='public-a',a=await openSocialFeedDisk(room,key),b=await openSocialFeedDisk(room,'public-b');await a.saveViewing(base);assert.equal((await a.viewing()).draft,'old');assert.equal(await b.viewing(),undefined);await deleteSocialFeedDisk(room,key);await assert.rejects(a.saveViewing(base),/changed/);await assert.rejects(a.viewing(),/changed/);const fresh=await openSocialFeedDisk(room,key);assert.equal(await fresh.viewing(),undefined);a.close();b.close();fresh.close();await deleteSocialFeedDisk(room,'public-b')});
test('a newer position for A preserves hydrated B and an ended A stays deleted',async()=>{const a={post:'a',asset:'a-hash',kind:'video',seconds:3,duration:10,expires:8000},b={...a,post:'b',asset:'b-hash'};let resolve;const store={viewing:()=>new Promise(r=>resolve=r),saveViewing:async()=>{}};const c=createDurableViewing(store,until,{now:()=>now});const loading=c.hydrate();c.setPosition({...a,seconds:4});resolve({...base,positions:[a,b]});await loading;assert.deepEqual(c.snapshot().positions.map(x=>[x.post,x.seconds]),[['b',3],['a',4]]);c.close();let resolve2;const d=createDurableViewing({...store,viewing:()=>new Promise(r=>resolve2=r)},until,{now:()=>now});const loading2=d.hydrate();d.setPosition(a);d.removePosition(a.kind,a.post,a.asset);resolve2({...base,positions:[a,b]});await loading2;assert.deepEqual(d.snapshot().positions.map(x=>x.post),['b']);d.close()});

test('a failed write reports failure and can be retried without losing the draft',async()=>{let failures=0, attempts=0,written;const c=createDurableViewing({viewing:async()=>base,saveViewing:async value=>{if(++attempts===1)throw Error('quota');written=value} },until,{now:()=>now,failed:()=>failures++});await c.hydrate();c.update('draft','keep');assert.equal(await c.flush(),false);assert.equal(failures,1);assert.equal(await c.flush(),true);assert.equal(written.draft,'keep');c.close()});

test('reply drafts merge per parent during late hydration, including explicit clearing',async()=>{
 const a={kind:'text',id:'same',author:'AAAAAAAAAAAAAAAA'},b={...a,author:'BBBBBBBBBBBBBBBB'},c={kind:'clip',id:'clip'};
 let resolve; const writes=[]; const viewing=createDurableViewing({viewing:()=>new Promise(r=>resolve=r),saveViewing:async v=>writes.push(v)},until,{now:()=>now});
 const loading=viewing.hydrate(); viewing.setReplyDraft(a,'source-a',8000,'new A'); viewing.setReplyDraft(c,'source-c',8000,'');
 resolve({...base,replyDrafts:[{parent:a,binding:'source-a',expires:8000,text:'old A'},{parent:b,binding:'source-b',expires:8000,text:'saved B'},{parent:c,binding:'source-c',expires:8000,text:'old C'},{parent:a,binding:'other-source',expires:8000,text:'other'}]}); await loading; await viewing.flush();
 assert.deepEqual(viewing.snapshot().replyDrafts,[{parent:b,binding:'source-b',expires:8000,text:'saved B'},{parent:a,binding:'other-source',expires:8000,text:'other'},{parent:a,binding:'source-a',expires:8000,text:'new A'}]);
 assert.deepEqual(writes.at(-1).replyDrafts,viewing.snapshot().replyDrafts); viewing.close();
});
test('reply drafts retain v1 compatibility, validate identity and bounds, and expire with room',()=>{
 const parent=i=>({kind:'clip',id:`clip-${i}`});
 assert.deepEqual(cleanViewing(base,until,now).replyDrafts,[]);
 const entries=Array.from({length:25},(_,i)=>({parent:parent(i),binding:'source',expires:8000,text:'x'.repeat(1000)}));
 const cleaned=cleanViewing({...base,replyDrafts:[{parent:{kind:'text',id:'x'},binding:'source',expires:8000,text:'bad'},{parent:parent(0),binding:'source',expires:8000,text:'x'.repeat(1001)},...entries]},until,now);
 assert.equal(cleaned.replyDrafts.length,22);
 assert.deepEqual(cleanViewing({...base,replyDrafts:entries},until,until).replyDrafts,[]);
 const c=createDurableViewing({viewing:async()=>base,saveViewing:async()=>{}},until,{now:()=>now});
 assert.equal(c.setReplyDraft(parent(0),'source',8000,'x'.repeat(1001)),false);
 for(let i=0;i<24;i++) assert.equal(c.setReplyDraft(parent(i),'source',8000,'x'),true);
 assert.equal(c.setReplyDraft(parent(24),'source',8000,'x'),false);
 assert.equal(c.snapshot().replyDrafts.length,24); assert.equal(c.snapshot().replyDrafts[0].parent.id,'clip-0'); c.close();
});
test('full size unicode reply drafts fit the room-scoped storage record',async()=>{
 const room='durable-replies',key='public',disk=await openSocialFeedDisk(room,key);
 const roomUntil=Date.now()+60000; const replyDrafts=Array.from({length:24},(_,i)=>({parent:{kind:'clip',id:`clip-${i}`},binding:'source',expires:roomUntil,text:'😀'.repeat(500)}));
 await disk.saveViewing({...base,until:roomUntil,replyDrafts},replyDrafts); assert.deepEqual((await disk.viewing()).replyDrafts,replyDrafts);
 disk.close(); await deleteSocialFeedDisk(room,key);
});

test('late hydration keeps saved drafts at capacity and reports unsaved new edits',async()=>{
 const parent=i=>({kind:'clip',id:`p-${i}`}), entry=i=>({parent:parent(i),binding:'source',expires:8000,text:`saved ${i}`});
 let resolve, rejected; const writes=[];
 const c=createDurableViewing({viewing:()=>new Promise(r=>resolve=r),saveViewing:async v=>writes.push(v)},until,{now:()=>now,replyDraftsRejected:d=>rejected=d});
 const loading=c.hydrate();
 assert.equal(c.setReplyDraft(parent(0),'source',8000,'edited'),true);
 assert.equal(c.setReplyDraft(parent(24),'source',8000,'page only'),true);
 resolve({...base,replyDrafts:Array.from({length:24},(_,i)=>entry(i))}); await loading; await c.flush();
 assert.deepEqual(rejected,[{parent:parent(24),binding:'source',expires:8000,text:'page only'}]);
 assert.equal(c.snapshot().replyDrafts.length,24);
 assert.equal(c.snapshot().replyDrafts.find(d=>d.parent.id==='p-0').text,'edited');
 assert.equal(c.snapshot().replyDrafts.find(d=>d.parent.id==='p-23').text,'saved 23');
 assert.equal(c.setReplyDraft(parent(24),'source',8000,'page only'),false);
 assert.equal(c.setReplyDraft(parent(1),'source',8000,''),true);
 assert.equal(c.setReplyDraft(parent(24),'source',8000,'page only'),true);
 assert.equal(writes[0].replyDrafts.length,24); c.close();
});

test('two owners merge distinct draft edits and stale playback cannot resurrect a cleared draft',async()=>{
 const room='reply-cross-tab',key='public',diskA=await openSocialFeedDisk(room,key),diskB=await openSocialFeedDisk(room,key),roomUntil=Date.now()+60000;
 const make=disk=>createDurableViewing({viewing:()=>disk.viewing(),saveViewing:(...args)=>disk.saveViewing(...args)},roomUntil);
 const a=make(diskA),b=make(diskB),pa={kind:'clip',id:'a'},pb={kind:'clip',id:'b'}; await Promise.all([a.hydrate(),b.hydrate()]);
 a.setReplyDraft(pa,'sig',roomUntil,'A'); await a.flush(); b.setReplyDraft(pb,'sig',roomUntil,'B'); await b.flush();
 assert.deepEqual((await diskA.viewing()).replyDrafts.map(d=>d.text).sort(),['A','B']);
 a.setReplyDraft(pa,'sig',roomUntil,''); await a.flush(); b.update('muted',true); await b.flush();
 assert.deepEqual((await diskA.viewing()).replyDrafts.map(d=>d.text),['B']);
 a.close();b.close();diskA.close();diskB.close();await deleteSocialFeedDisk(room,key);
});
test('cross-owner capacity rejection reports the unsaved draft and keeps all saved drafts',async()=>{
 const room='reply-cross-cap',key='public',diskA=await openSocialFeedDisk(room,key),diskB=await openSocialFeedDisk(room,key),roomUntil=Date.now()+60000;let rejected;
 const make=(disk,options={})=>createDurableViewing({viewing:()=>disk.viewing(),saveViewing:(...args)=>disk.saveViewing(...args)},roomUntil,options);
 const a=make(diskA),b=make(diskB,{replyDraftsRejected:d=>rejected=d});await Promise.all([a.hydrate(),b.hydrate()]);
 for(let i=0;i<24;i++)a.setReplyDraft({kind:'clip',id:`p-${i}`},'sig',roomUntil,`draft ${i}`);await a.flush();
 const parent={kind:'clip',id:'overflow'};assert.equal(b.setReplyDraft(parent,'sig',roomUntil,'keep visible'),true);await b.flush();
 assert.equal(rejected[0].text,'keep visible');assert.equal((await diskA.viewing()).replyDrafts.length,24);assert.equal(b.snapshot().replyDrafts.length,0);
 a.close();b.close();diskA.close();diskB.close();await deleteSocialFeedDisk(room,key);
});
test('a draft changed during a pending save is written again with its newer value',async()=>{
 let resolve;const writes=[];const c=createDurableViewing({viewing:async()=>base,saveViewing:(_v,p)=>{writes.push(p);return writes.length===1?new Promise(r=>resolve=r):Promise.resolve()}},until,{now:()=>now});await c.hydrate();
 const p={kind:'clip',id:'a'};c.setReplyDraft(p,'sig',8000,'before');const flushing=c.flush();c.setReplyDraft(p,'sig',8000,'after');resolve();await flushing;
 assert.deepEqual(writes.map(x=>x[0].text),['before','after']);c.close();
});
test('failed draft deletion reports its tombstone and retries it',async()=>{
 let attempts=0,failed;const writes=[],parent={kind:'clip',id:'a'};
 const c=createDurableViewing({viewing:async()=>({...base,replyDrafts:[{parent,binding:'sig',expires:8000,text:'saved'}]}),saveViewing:async(_v,p)=>{writes.push(p);if(++attempts===1)throw Error('quota')}},until,{now:()=>now,replyDraftWritesFailed:p=>failed=p});
 await c.hydrate();c.setReplyDraft(parent,'sig',8000,'');assert.equal(await c.flush(),false);
 assert.deepEqual(failed,[{parent,binding:'sig',expires:8000,text:''}]);assert.equal(await c.flush(),true);assert.deepEqual(writes[1],failed);c.close();
});

test('reading presentation is optional, finite and scoped to the retained anchor',()=>{
 const anchor={post:'post',asset:'signed-manifest',offset:-406.3,expires:8000};
 const clean=a=>cleanViewing({...base,anchor:a},until,now).anchor;
 assert.deepEqual(clean(anchor),anchor);
 const expanded={...anchor,detailsOpen:true,pausedVideo:'f'.repeat(64)};
 assert.deepEqual(clean(expanded),expanded);
 assert.deepEqual(clean({...anchor,detailsOpen:'true',pausedVideo:[]}),anchor);
 assert.deepEqual(clean({...anchor,pausedVideo:'x'.repeat(257)}),anchor);
 assert.equal(clean({...expanded,expires:now}),null);
});

test('independent viewing edits survive saves by another hydrated page', async () => {
 const room = 'viewing-cross-tab', key = 'public', roomUntil = Date.now() + 60000;
 const diskA = await openSocialFeedDisk(room, key), diskB = await openSocialFeedDisk(room, key);
 const a = createDurableViewing(diskA, roomUntil), b = createDurableViewing(diskB, roomUntil);
 const positionA = {post:'a', asset:'a-hash', kind:'video', seconds:3, duration:10, expires:roomUntil};
 const positionB = {...positionA, post:'b', asset:'b-hash', kind:'audio'};
 const selected = {post:positionA.post, asset:positionA.asset, expires:roomUntil};
 const anchor = {post:positionB.post, asset:positionB.asset, expires:roomUntil, offset:-134};
 try {
  await Promise.all([a.hydrate(), b.hydrate()]);
  a.update('draft', 'Type here');
  a.update('muted', true);
  a.update('selected', selected);
  a.setPosition(positionA);
  assert.equal(await a.flush(), true);
  b.update('anchor', anchor);
  b.setPosition(positionB);
  assert.equal(await b.flush(), true);

  const saved = await diskA.viewing();
  assert.equal(saved.draft, 'Type here');
  assert.equal(saved.muted, true);
  assert.deepEqual(saved.selected, selected);
  assert.deepEqual(saved.anchor, anchor);
  assert.deepEqual(saved.positions, [positionA, positionB]);
 } finally {
  a.close(); b.close(); diskA.close(); diskB.close();
  await deleteSocialFeedDisk(room, key);
 }
});

test('stale page cannot resurrect cleared viewing fields or an ended asset', async () => {
 const room = 'viewing-cross-tab-clear', key = 'public', roomUntil = Date.now() + 60000;
 const diskA = await openSocialFeedDisk(room, key), diskB = await openSocialFeedDisk(room, key);
 const a = createDurableViewing(diskA, roomUntil), b = createDurableViewing(diskB, roomUntil);
 const ended = {post:'ended', asset:'ended-hash', kind:'video', seconds:3, duration:10, expires:roomUntil};
 const paused = {...ended, post:'paused', asset:'paused-hash'};
 const selected = {post:ended.post, asset:ended.asset, expires:roomUntil};
 try {
  await diskA.saveViewing({...base, until:roomUntil, selected, anchor:{...selected, offset:25}, positions:[ended]});
  await Promise.all([a.hydrate(), b.hydrate()]);
  a.update('draft', '');
  a.update('muted', false);
  a.update('selected', null);
  a.update('anchor', null);
  a.removePosition(ended.kind, ended.post, ended.asset);
  assert.equal(await a.flush(), true);
  b.setPosition(paused);
  assert.equal(await b.flush(), true);

  const saved = await diskA.viewing();
  assert.equal(saved.draft, '');
  assert.equal(saved.muted, false);
  assert.equal(saved.selected, null);
  assert.equal(saved.anchor, null);
  assert.deepEqual(saved.positions, [paused]);
 } finally {
  a.close(); b.close(); diskA.close(); diskB.close();
  await deleteSocialFeedDisk(room, key);
 }
});

test('position cap evicts the oldest saved asset when another page adds a bookmark', async () => {
 const room = 'viewing-cross-tab-cap', key = 'public', roomUntil = Date.now() + 60000;
 const diskA = await openSocialFeedDisk(room, key), diskB = await openSocialFeedDisk(room, key);
 const a = createDurableViewing(diskA, roomUntil), b = createDurableViewing(diskB, roomUntil);
 const position = i => ({post:`post-${i}`, asset:`hash-${i}`, kind:'video', seconds:3, duration:10, expires:roomUntil});
 const original = Array.from({length:64}, (_, i) => position(i));
 const renewed = {...original[0], seconds:5};
 try {
  await diskA.saveViewing({...base, until:roomUntil, positions:original});
  await Promise.all([a.hydrate(), b.hydrate()]);
  a.setPosition(renewed);
  assert.equal(await a.flush(), true);
  b.setPosition(position(64));
  assert.equal(await b.flush(), true);

  assert.equal(b.snapshot().positions.length, 64);
  assert.deepEqual((await diskA.viewing()).positions, [...original.slice(2), renewed, position(64)]);
 } finally {
  a.close(); b.close(); diskA.close(); diskB.close();
  await deleteSocialFeedDisk(room, key);
 }
});

test('a queued edit retries after a pending save fails and a flush already joined it', async t => {
 t.mock.timers.enable({apis:['setTimeout']});
 const p = {post:'a', asset:'hash', kind:'video', seconds:3, duration:10, expires:8000};
 let reject, resolveRetry;
 const calls = [], retry = new Promise(resolve => { resolveRetry = resolve; });
 const c = createDurableViewing({
  viewing: async () => base,
  saveViewing: async (_value, _replies, changes) => {
   calls.push(changes.positions);
   if (calls.length === 1) return new Promise((_, fail) => { reject = fail; });
   resolveRetry();
  },
 }, until, {now:() => now});
 try {
  await c.hydrate();
  c.setPosition(p);
  const first = c.flush();
  c.removePosition(p.kind, p.post, p.asset);
  const joined = c.flush();
  reject(Error('quota'));
  assert.deepEqual(await Promise.all([first, joined]), [false, false]);

  t.mock.timers.runAll();
  assert.equal(calls.length, 2);
  await retry;
  assert.deepEqual(calls, [[p], [{kind:p.kind, post:p.post, asset:p.asset, remove:true}]]);
 } finally {
  c.close();
 }
});

for (const beforeHydration of [true, false]) {
 test(`pending position edits stay bounded ${beforeHydration ? 'before hydration' : 'after repeated write failures'}`, async () => {
  const room = `pending-position-cap-${beforeHydration}`, key = 'public', roomUntil = Date.now() + 60000;
  const disk = await openSocialFeedDisk(room, key), writes = [], failures = [];
  const position = i => ({post:`post-${i}`, asset:`hash-${i}`, kind:'video', seconds:3, duration:10, expires:roomUntil});
  const ended = position('ended'), extra = position('extra');
  let fail = !beforeHydration;
  const controller = createDurableViewing({
   viewing: () => disk.viewing(),
   saveViewing: (state, replies, changes) => {
    writes.push(changes.positions);
    if (fail) throw Error('Storage unavailable');
    return disk.saveViewing(state, replies, changes);
   },
  }, roomUntil, {failed: reason => failures.push(reason)});
  try {
   await disk.saveViewing({...base, until:roomUntil, positions:[ended]});
   if (!beforeHydration) await controller.hydrate();
   assert.equal(controller.removePosition(ended.kind, ended.post, ended.asset), true);
   for (let i = 0; i < 127; i++) assert.equal(controller.setPosition(position(i)), true);
   if (!beforeHydration) {
    assert.equal(await controller.flush(), false);
    assert.equal(await controller.flush(), false);
   }
   for (let i = 0; i < 10; i++) {
    assert.equal(controller.setPosition(extra), false);
    assert.equal(controller.removePosition('audio', extra.post, extra.asset), false);
   }
   assert.equal(failures.filter(reason => reason === 'position-capacity').length, 1);
   if (beforeHydration) {
    assert.equal(writes.length, 0);
    await controller.hydrate();
   }
   assert.equal(controller.setPosition({...position(0), seconds:5}), true);
   fail = false;
   assert.equal(await controller.flush(), true);
   const last = writes.at(-1);
   assert.ok(writes.every(batch => batch.length === 128));
   assert.deepEqual(last[0], {kind:ended.kind, post:ended.post, asset:ended.asset, remove:true});
   assert.deepEqual(last.at(-1), {...position(0), seconds:5});
   const saved = (await disk.viewing()).positions;
   assert.equal(saved.length, 64);
   assert.ok(saved.every(p => p.post !== ended.post && p.post !== extra.post));

   assert.equal(controller.setPosition(extra), true);
   assert.equal(await controller.flush(), true);
   assert.deepEqual((await disk.viewing()).positions.at(-1), extra);
  } finally {
   controller.close(); disk.close();
   await deleteSocialFeedDisk(room, key);
  }
 });
}

test('an incomplete or malformed position update never deletes a saved bookmark', async () => {
 const room = 'malformed-position-update', key = 'public', roomUntil = Date.now() + 60000;
 const disk = await openSocialFeedDisk(room, key);
 const position = {post:'post', asset:'asset', kind:'video', seconds:3, duration:10, expires:roomUntil};
 const initial = {...base, until:roomUntil, positions:[position]};
 try {
  await disk.saveViewing(initial);
  await disk.saveViewing(initial, [], {fields:[], positions:[
   null, {kind:'video', post:'post', asset:'asset'}, {...position, seconds:NaN}, {...position, remove:false},
  ]});
  assert.deepEqual((await disk.viewing()).positions, [position]);
 } finally {
  disk.close();
  await deleteSocialFeedDisk(room, key);
 }
});

test('resuming a post uses its recent matching video bookmark and finishing it clears only that video post',async()=>{
 const pos=(post,asset,kind='video',seconds=2)=>({post,asset,kind,seconds,duration:10,expires:8000});
 const values=[pos('one','small'),pos('two','original'),pos('one','sound','audio'),pos('one','original')];
 const viewing=createDurableViewing({viewing:async()=>({...base,positions:values}),saveViewing:async()=>{}},until,{now:()=>now});
 try{
  await viewing.hydrate();
  assert.equal(viewing.pausedVideoAsset('one',8000,10),'original');
  assert.equal(viewing.pausedVideoAsset('one',7999,10),undefined);
  assert.equal(viewing.pausedVideoAsset('one',8000,9.5),undefined);
  viewing.setPosition(pos('one','small','video',4));
  assert.equal(viewing.pausedVideoAsset('one',8000,10),'small');
  viewing.finishVideo('one','small',8000);
  assert.equal(viewing.pausedVideoAsset('one',8000,10),undefined);
  assert.deepEqual(viewing.snapshot().positions,[values[1],values[2]]);
 }finally{viewing.close()}
});

for (const tabUpdatesFirst of [true, false]) {
 test(`finishing a video preserves a companion bookmark changed ${tabUpdatesFirst ? 'before' : 'after'} completion in another tab`, async () => {
  const room = `viewing-cross-tab-finish-${tabUpdatesFirst}`, key = 'public', roomUntil = Date.now() + 60000;
  const diskA = await openSocialFeedDisk(room, key), diskB = await openSocialFeedDisk(room, key);
  const a = createDurableViewing(diskA, roomUntil, {delay:60000});
  const b = createDurableViewing(diskB, roomUntil, {delay:60000});
  const position = asset => ({post:'post', asset, kind:'video', seconds:3, duration:10, expires:roomUntil});
  const ended = position('small'), companion = position('original'), unchanged = position('medium');
  const unrelated = {...position('other'), post:'another-post'};
  const advanced = {...companion, seconds:7};
  const updateOtherTab = async () => {
   b.setPosition(advanced);
   b.setPosition({...ended, seconds:6});
   b.update('draft', 'Typing from another tab');
   assert.equal(await b.flush(), true);
  };
  try {
   await diskA.saveViewing({...base, until:roomUntil, positions:[ended, companion, unchanged, unrelated]});
   await Promise.all([a.hydrate(), b.hydrate()]);
   a.setPosition({...unchanged, seconds:5});
   if (tabUpdatesFirst) await updateOtherTab();
   assert.equal(a.finishVideo(ended.post, ended.asset, ended.expires), true);
   assert.deepEqual(a.snapshot().positions, [unrelated]);
   if (!tabUpdatesFirst) await updateOtherTab();
   assert.equal(await a.flush(), true);

   const saved = await diskB.viewing();
   assert.deepEqual(saved.positions, [unrelated, advanced]);
   assert.equal(saved.draft, 'Typing from another tab');
  } finally {
   a.close(); b.close(); diskA.close(); diskB.close();
   await deleteSocialFeedDisk(room, key);
  }
 });
}

test('completion can also clear a companion bookmark already being saved by the same tab', async () => {
 const room = 'viewing-finish-during-save', key = 'public', roomUntil = Date.now() + 60000;
 const disk = await openSocialFeedDisk(room, key);
 const position = {post:'post', asset:'original', kind:'video', seconds:3, duration:10, expires:roomUntil};
 const {promise:saved, resolve:markSaved} = Promise.withResolvers();
 const {promise:release, resolve:releaseSave} = Promise.withResolvers();
 const viewing = createDurableViewing({
  viewing: disk.viewing,
  saveViewing: async (...args) => {
   const result = await disk.saveViewing(...args);
   markSaved();
   await release;
   return result;
  },
 }, roomUntil, {delay:60000});
 try {
  await disk.saveViewing({...base, until:roomUntil, positions:[position]});
  await viewing.hydrate();
  viewing.setPosition({...position, seconds:6});
  const flushing = viewing.flush();
  await saved;
  assert.equal(viewing.finishVideo(position.post, 'small', position.expires), true);
  releaseSave();
  assert.equal(await flushing, true);
  assert.deepEqual((await disk.viewing()).positions, []);
 } finally {
  releaseSave();
  viewing.close(); disk.close();
  await deleteSocialFeedDisk(room, key);
 }
});

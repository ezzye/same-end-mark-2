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
test('a newer position for A preserves hydrated B and an ended A stays deleted',async()=>{const a={post:'a',asset:'a-hash',kind:'video',seconds:3,duration:10,expires:8000},b={...a,post:'b',asset:'b-hash'};let resolve;const store={viewing:()=>new Promise(r=>resolve=r),saveViewing:async()=>{}};const c=createDurableViewing(store,until,{now:()=>now});const loading=c.hydrate();c.update('positions',[{...a,seconds:4}]);resolve({...base,positions:[a,b]});await loading;assert.deepEqual(c.snapshot().positions.map(x=>[x.post,x.seconds]),[['b',3],['a',4]]);c.close();let resolve2;const d=createDurableViewing({...store,viewing:()=>new Promise(r=>resolve2=r)},until,{now:()=>now});const loading2=d.hydrate();d.update('positions',[a]);d.update('positions',[]);resolve2({...base,positions:[a,b]});await loading2;assert.deepEqual(d.snapshot().positions.map(x=>x.post),['b']);d.close()});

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
 const make=disk=>createDurableViewing({viewing:()=>disk.viewing(),saveViewing:(v,p)=>disk.saveViewing(v,p)},roomUntil);
 const a=make(diskA),b=make(diskB),pa={kind:'clip',id:'a'},pb={kind:'clip',id:'b'}; await Promise.all([a.hydrate(),b.hydrate()]);
 a.setReplyDraft(pa,'sig',roomUntil,'A'); await a.flush(); b.setReplyDraft(pb,'sig',roomUntil,'B'); await b.flush();
 assert.deepEqual((await diskA.viewing()).replyDrafts.map(d=>d.text).sort(),['A','B']);
 a.setReplyDraft(pa,'sig',roomUntil,''); await a.flush(); b.update('muted',true); await b.flush();
 assert.deepEqual((await diskA.viewing()).replyDrafts.map(d=>d.text),['B']);
 a.close();b.close();diskA.close();diskB.close();await deleteSocialFeedDisk(room,key);
});
test('cross-owner capacity rejection reports the unsaved draft and keeps all saved drafts',async()=>{
 const room='reply-cross-cap',key='public',diskA=await openSocialFeedDisk(room,key),diskB=await openSocialFeedDisk(room,key),roomUntil=Date.now()+60000;let rejected;
 const make=(disk,options={})=>createDurableViewing({viewing:()=>disk.viewing(),saveViewing:(v,p)=>disk.saveViewing(v,p)},roomUntil,options);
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

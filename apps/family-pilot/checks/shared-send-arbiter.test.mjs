import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const result=await build({entryPoints:['src/shared-send-arbiter.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createSharedSendArbiter}=await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`);
const delay=()=>new Promise(r=>setTimeout(r,35));
function channel(label,events){return {readyState:'open',bufferedAmount:0,send(value){events.push([label,typeof value==='string'?value:value[0]])}}}
test('a native drain wakes both send classes immediately and preserves priority',async()=>{
 const out=[],arbiter=createSharedSendArbiter();
 const blocker=Object.assign(new EventTarget(),channel('blocker',out),{bufferedAmount:65536});
 const other=Object.assign(new EventTarget(),channel('other',out),{bufferedAmount:2048});
 const hold=arbiter.register(blocker,'other','essential');
 arbiter.register(other,'other','optional');
 const optional=arbiter.register(channel('video',out),'video','optional');
 const essential=arbiter.register(channel('audio',out),'audio','essential');
 try{
  const waiting=optional.send(new Uint8Array(1024),()=>true);
  const audio=essential.send('frame',()=>true);
  blocker.bufferedAmount=0;
  blocker.dispatchEvent(new Event('bufferedamountlow'));
  assert.deepEqual(out,[['audio','frame']],'audio can resume while the optional budget is still full');
  other.bufferedAmount=0;
  other.dispatchEvent(new Event('bufferedamountlow'));
  assert.deepEqual(out,[['audio','frame'],['video',0]],'video resumes in the event without a timer tick');
  await Promise.all([audio,waiting]);
 }finally{hold.close();arbiter.close()}
});
test('native drain checks permissions again and releases both registrations on close',async()=>{
 const out=[],arbiter=createSharedSendArbiter();
 const subscribed=new Set();
 class ObservedChannel extends EventTarget {
  addEventListener(type,fn){subscribed.add(fn);super.addEventListener(type,fn)}
  removeEventListener(type,fn){subscribed.delete(fn);super.removeEventListener(type,fn)}
 }
 const blocker=Object.assign(new ObservedChannel(),channel('blocker',out),{bufferedAmount:2048});
 const clip=Object.assign(new ObservedChannel(),channel('clip',out));
 const hold=arbiter.register(blocker,'other','essential'),work=arbiter.register(clip,'peer','optional');
 let permitted=true;
 try{
  const waiting=work.send(new Uint8Array(1024),()=>permitted);
  permitted=false;
  blocker.bufferedAmount=0;
  blocker.dispatchEvent(new Event('bufferedamountlow'));
  await assert.rejects(waiting,/current/);
  assert.deepEqual(out,[]);
  assert.equal(subscribed.size,2);
  hold.close();
  assert.equal(subscribed.size,1);
 }finally{arbiter.close()}
 assert.equal(subscribed.size,0);
});
test('essential precedes waiting optional while each channel preserves data then FIN',async()=>{
 const out=[],arbiter=createSharedSendArbiter(),base=channel('base',out),audio=channel('audio',out),block=channel('block',out);block.bufferedAmount=65536;
 const b=arbiter.register(base,'peer','optional'),a=arbiter.register(audio,'peer','essential'),held=arbiter.register(block,'peer','essential');
 try{const data=b.send(new Uint8Array([1]),()=>true),fin=b.send(new Uint8Array([2]),()=>true),sound=a.send(new Uint8Array([3]),()=>true);assert.deepEqual(out,[]);block.bufferedAmount=0;await delay();await Promise.all([data,fin,sound]);assert.deepEqual(out,[['audio',3],['base',1],['base',2]])}finally{held.close();arbiter.close()}
});
test('bounded optional handoff and synchronous chat report native send only',async()=>{
 const out=[],arbiter=createSharedSendArbiter(),native=channel('audio',out),clip=channel('clip',out),chat=channel('chat',out);native.bufferedAmount=2048;
 const a=arbiter.register(native,'p','essential'),b=arbiter.register(clip,'p','optional'),c=arbiter.register(chat,'p','essential');
 try{await assert.rejects(b.send(new Uint8Array(1025),()=>true),/unavailable/);const waiting=b.send(new Uint8Array([5]),()=>true);assert.deepEqual(out,[]);assert.equal(c.trySend('head',()=>true),true);assert.deepEqual(out,[['chat','head']]);native.bufferedAmount=0;await delay();await waiting;assert.deepEqual(out,[['chat','head'],['clip',5]]);chat.readyState='closed';assert.equal(c.trySend('late',()=>true),false)}finally{a.close();arbiter.close()}
});
test('peer fairness, stale jobs and session close release pending promises',async()=>{
 const out=[],arbiter=createSharedSendArbiter(),block=channel('block',out),p1=channel('p1',out),p2=channel('p2',out);block.bufferedAmount=65536;
 const hold=arbiter.register(block,'p1','essential'),one=arbiter.register(p1,'p1','essential'),two=arbiter.register(p2,'p2','essential');
 try{const first=one.send('a',()=>true),again=one.send('b',()=>true),second=two.send('c',()=>true);block.bufferedAmount=0;await delay();await Promise.all([first,again,second]);assert.deepEqual(out,[['p1','a'],['p2','c'],['p1','b']]);block.bufferedAmount=65536;const stale=one.send('stale',()=>false);await assert.rejects(stale,/current/);const pending=one.send('pending',()=>true);arbiter.close();await assert.rejects(pending,/closed/)}finally{hold.close();arbiter.close()}
});
test('each peer gets independent channel registration and shares the session byte budget',()=>{
 const arbiter=createSharedSendArbiter(),out=[];
 try {
  for(let i=0;i<70;i++)assert(arbiter.register(channel(String(i),out),'p'+i,'essential').trySend('hello',()=>true));
  assert.equal(out.length,70);
  for(let i=1;i<9;i++)arbiter.register(channel(String(i),out),'p0','essential');
  assert.throws(()=>arbiter.register(channel('extra',out),'p0','essential'),/registration/);
 }finally{arbiter.close()}
});
test('queue admission, deadline and channel retirement remain bounded',async()=>{
 const events=[],arbiter=createSharedSendArbiter(),block=channel('block',events),ch=channel('work',events);block.bufferedAmount=65536;const held=arbiter.register(block,'p','essential'),work=arbiter.register(ch,'p','optional');
 try{const jobs=Array.from({length:128},()=>work.send(new Uint8Array([1]),()=>true));const settled=Promise.allSettled(jobs);await assert.rejects(work.send(new Uint8Array([2]),()=>true),/queue unavailable/);work.close();for(const j of await settled){assert.equal(j.status,'rejected');assert.match(j.reason.message,/closed/)};assert.deepEqual(events,[])}finally{held.close();arbiter.close()}
});
test('blocked queued write times out without native handoff',async()=>{
 const events=[],arbiter=createSharedSendArbiter(),block=channel('block',events),ch=channel('work',events);block.bufferedAmount=65536;const held=arbiter.register(block,'p','essential'),work=arbiter.register(ch,'p','optional'),original=Date.now;let now=1000;Date.now=()=>now;
 try{const pending=work.send(new Uint8Array([1]),()=>true);now+=12000;await assert.rejects(pending,/timed out/);assert.deepEqual(events,[])}finally{Date.now=original;held.close();arbiter.close()}
});
test('three continuously backlogged peers rotate without starving the third',async()=>{
 const out=[],arbiter=createSharedSendArbiter(),block=channel('block',out);block.bufferedAmount=65536;
 const held=arbiter.register(block,'A','essential');const handles=['A','B','C'].map(id=>arbiter.register(channel(id,out),id,'essential'));
 try{const jobs=handles.flatMap((handle,i)=>[handle.send('one',()=>true),handle.send('two',()=>true)]);block.bufferedAmount=0;await delay();await Promise.all(jobs);assert.deepEqual(out.map(x=>x[0]),['A','B','C','A','B','C'])}finally{held.close();arbiter.close()}
});
test('unobservable native backlog fails closed and pending work is released on close',async()=>{
 const out=[],arbiter=createSharedSendArbiter(),ch=channel('work',out),bad=channel('bad',out);bad.bufferedAmount=65536;
 const blocker=arbiter.register(bad,'p','essential'),work=arbiter.register(ch,'p','essential');
 try{const job=work.send('queued',()=>true);Object.defineProperty(bad,'bufferedAmount',{get(){throw Error('native getter failure')}});assert.equal(work.trySend('direct',()=>true),false);await assert.rejects(work.send('new',()=>true),/unavailable/);await delay();assert.deepEqual(out,[]);arbiter.close();await assert.rejects(job,/closed/)}finally{blocker.close();arbiter.close()}
});
test('queued binary bytes are captured before the caller mutates them',async()=>{
 const out=[],arbiter=createSharedSendArbiter(),block=channel('block',out),ch=channel('work',out);block.bufferedAmount=65536;
 const blocker=arbiter.register(block,'p','essential'),work=arbiter.register(ch,'p','optional');
 try{const value=new Uint8Array([7]),job=work.send(value,()=>true);value[0]=99;block.bufferedAmount=0;await delay();await job;assert.deepEqual(out,[['work',7]])}finally{blocker.close();arbiter.close()}
});
test('essential control can use available headroom despite another peer queued',async()=>{
 const out=[],arbiter=createSharedSendArbiter(),block=channel('block',out),large=channel('large',out),chat=channel('chat',out);block.bufferedAmount=65500;
 const blocker=arbiter.register(block,'A','essential'),waiting=arbiter.register(large,'A','essential'),control=arbiter.register(chat,'B','essential');
 try{const job=waiting.send(new Uint8Array(100),()=>true);assert.equal(control.trySend('ok',()=>true),true);assert.deepEqual(out,[['chat','ok']]);arbiter.close();await assert.rejects(job,/closed/)}finally{blocker.close();arbiter.close()}
});
test('signed heads use a small shared native allowance while essential transfer control still fits',()=>{
 const out=[],arbiter=createSharedSendArbiter();
 const channelWithBacklog=(label)=>({readyState:'open',bufferedAmount:0,send(value){
  this.bufferedAmount+=Buffer.byteLength(value);out.push(label);
 }});
 const first=channelWithBacklog('first'),second=channelWithBacklog('second');
 const a=arbiter.register(first,'A','essential'),b=arbiter.register(second,'B','essential');
 const head='h'.repeat(1024),legacy='w'.repeat(8192);
 try {
  for(let i=0;i<4;i++)assert.equal(a.trySend(head,()=>true,'live-head'),true);
  assert.equal(b.trySend(head,()=>true,'live-head'),false,'all peers share the head allowance');
  assert.equal(b.trySend('OPEN_ACK',()=>true),true,'transfer acknowledgements still have headroom');
  first.bufferedAmount=1024;
  assert.equal(b.trySend(head,()=>false,'live-head'),false,'native admission still checks the grant');
  assert.equal(b.trySend(head,()=>true,'live-head'),true,'retry can send when there is measured room');
  assert.equal(a.trySend(legacy,()=>true,'live-head'),false);
  first.bufferedAmount=second.bufferedAmount=0;
  assert.equal(a.trySend(legacy,()=>true,'live-head'),true,'an older peer can receive a full window once native drains');
  assert.deepEqual(out,['first','first','first','first','second','second','first']);
 } finally {arbiter.close();}
});
test('small essential queued frame progresses when another essential head cannot fit',async()=>{
 const out=[],arbiter=createSharedSendArbiter(),block=channel('block',out),large=channel('large',out),small=channel('small',out);block.bufferedAmount=65536;
 const blocker=arbiter.register(block,'A','essential'),one=arbiter.register(large,'A','essential'),two=arbiter.register(small,'B','essential');
 try{const largeJob=one.send(new Uint8Array(100),()=>true),smallJob=two.send(new Uint8Array([9]),()=>true);block.bufferedAmount=65530;await delay();await smallJob;assert.deepEqual(out,[['small',9]]);arbiter.close();await assert.rejects(largeJob,/closed/)}finally{blocker.close();arbiter.close()}
});
test('reconnection can send while bounded unconfirmed retired debt persists across churn',async()=>{
 const out=[],arbiter=createSharedSendArbiter(),old=channel('old',out),next=channel('next',out);old.bufferedAmount=65536;
 const oldHandle=arbiter.register(old,'A','essential');oldHandle.close();const replacement=arbiter.register(next,'A','essential');
 try{assert.equal(replacement.trySend('control',()=>true),true);for(let i=0;i<3;i++){const c=channel('retired',out);c.bufferedAmount=65536;arbiter.register(c,'A','essential').close()}assert.throws(()=>arbiter.register(channel('more',out),'A','essential'),/registration/)}finally{arbiter.close()}
});
test('combined pending plus native bytes cannot exceed explicit total cap',async()=>{
 const out=[],arbiter=createSharedSendArbiter(),block=channel('block',out),ch=channel('work',out);block.bufferedAmount=65536+256*1024+1024;
 const held=arbiter.register(block,'A','essential'),work=arbiter.register(ch,'A','essential');
 try{const jobs=Array.from({length:3},()=>work.send(new Uint8Array(65536),()=>true)),settled=Promise.allSettled(jobs);await assert.rejects(work.send(new Uint8Array(65536),()=>true),/unavailable/);arbiter.close();assert.ok((await settled).every(x=>x.status==='rejected'));assert.deepEqual(out,[])}finally{held.close();arbiter.close()}
});

function liveCopyFixture() {
 const out = [];
 const arbiter = createSharedSendArbiter();
 const blocker = Object.assign(new EventTarget(), channel('blocker', out), {bufferedAmount: 2048});
 arbiter.register(blocker, 'budget', 'essential');
 const peers = ['A', 'B', 'older-device'].map(id => arbiter.register(channel(id, out), id, 'optional'));
 const release = () => {
  blocker.bufferedAmount = 0;
  blocker.dispatchEvent(new Event('bufferedamountlow'));
 };
 const send = (index, count, metadata, current = () => true) =>
  Array.from({length: count}, (_, i) =>
   peers[index].send(new Uint8Array(1024).fill(i), current, 'realtime', metadata));
 return {arbiter, out, peers, release, send};
}

test('oldest duplicate live fragment gets bounded first-copy priority, then restores realtime peer rotation', async () => {
 const f = liveCopyFixture();
 const later = {hash: 'later', sequence: 14};
 const earlier = {hash: 'earlier', sequence: 12};
 try {
  const jobs = [...f.send(0, 4, later), ...f.send(1, 69, earlier), ...f.send(2, 36, earlier)];
  f.release();
  await Promise.all(jobs);
  assert.deepEqual(f.out.slice(0, 16).map(([id]) => id), Array(16).fill('B'));
  assert.equal(f.out[16][0], 'A', 'the later live object receives its normal turn between bursts');
  assert(f.out.findIndex(([id]) => id === 'older-device') < 51, 'normal turns still rotate onto the sibling');
  const after64 = f.out.findIndex(([id, frame]) => id === 'B' && frame === 63);
  assert(after64 > 63);
  assert(f.out.slice(after64 + 1).some(([id]) => id === 'older-device'), 'the sibling keeps progressing after the lead budget');
 } finally { f.arbiter.close(); }
});

test('a first-copy recipient which loses authorization leaves other recipients eligible immediately', async () => {
 const f = liveCopyFixture();
 const fragment = {hash: 'duplicate', sequence: 12};
 let current = true;
 const leader = f.peers[0].send(new Uint8Array(1024), () => {
  const stillCurrent = current;
  if (f.out.length) current = false;
  return stillCurrent;
 }, 'realtime', fragment);
 try {
  const results = Promise.allSettled([leader, ...f.send(0, 22, fragment, () => {
   if (f.out.length >= 4) current = false;
   return current;
  }), ...f.send(1, 20, fragment), ...f.send(2, 2)]);
  f.release();
  const outcomes = await results;
  assert(outcomes.slice(1, 23).some(result => result.status === 'rejected'));
  assert.equal(f.out.filter(([id]) => id === 'B').length, 20);
  assert.equal(f.out.filter(([id]) => id === 'older-device').length, 2);
 } finally { f.arbiter.close(); }
});

test('an older device without the live copy scheduling hint retains ordinary realtime service', async () => {
 const f = liveCopyFixture();
 const fragment = {hash: 'no-metadata-from-old-device', sequence: 12};
 try {
  const jobs = [...f.send(0, 3, fragment), ...f.send(1, 3, fragment), ...f.send(2, 3)];
  f.release();
  await Promise.all(jobs);
  assert.deepEqual(f.out.filter(([id]) => id === 'older-device').map(([, value]) => value), [0, 1, 2]);
  assert.deepEqual(f.out.map(([id]) => id), ['A', 'A', 'A', 'B', 'older-device', 'B', 'older-device', 'B', 'older-device']);
 } finally { f.arbiter.close(); }
});

test('independent non-duplicate live objects and old peers keep baseline rotation', async () => {
 const f = liveCopyFixture();
 try {
  const jobs = [...f.send(0, 2, {hash: 'distinct1', sequence: 1}),
   ...f.send(1, 2, {hash: 'distinct2', sequence: 2}), ...f.send(2, 2)];
  f.release();
  await Promise.all(jobs);
  assert.deepEqual(f.out.map(([id]) => id), ['A', 'B', 'older-device', 'A', 'B', 'older-device']);
 } finally { f.arbiter.close(); }
});

test('an expired first-copy turn immediately falls back to normal realtime ordering', async t => {
 let now = 1000;
 t.mock.method(Date, 'now', () => now);
 const out = [];
 const arbiter = createSharedSendArbiter();
 const backlog = Object.assign(new EventTarget(), channel('backlog', out), { bufferedAmount: 2048 });
 arbiter.register(backlog, 'budget', 'essential');
 const first = channel('first', out);
 const originalSend = first.send.bind(first);
 first.send = bytes => {
  originalSend(bytes);
  now += 600;
 };
 const leader = arbiter.register(first, 'A', 'optional');
 const sibling = arbiter.register(channel('sibling', out), 'B', 'optional');
 const fragment = {hash: 'oldest', sequence: 12};
 try {
  const jobs = Array.from({length: 7}, (_, i) =>
   leader.send(new Uint8Array([i]), () => true, 'realtime', fragment));
  jobs.push(sibling.send(new Uint8Array([9]), () => true, 'realtime', fragment));
  backlog.bufferedAmount = 0;
  backlog.dispatchEvent(new Event('bufferedamountlow'));
  await Promise.all(jobs);
  assert.deepEqual(out.slice(0, 5).map(([id]) => id), ['first','first','first','first','sibling']);
 } finally { arbiter.close(); }
});

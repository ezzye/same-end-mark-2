import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const built=await build({stdin:{contents:"export {createScoreWatch} from './src/score-watch';export {createClipContextMoments} from './src/clip-context-moments';export {createClipMoments} from './src/clip-moments';export {createClipPublicationBudget} from './src/clip-policy';export {planBaselineWindow} from './src/clip-window-plan';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});const {createScoreWatch,createClipContextMoments,createClipMoments,createClipPublicationBudget,planBaselineWindow}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
class Track extends EventTarget{constructor(kind){super();this.kind=kind;this.readyState='live'}stop(){this.readyState='ended'}}class Stream extends EventTarget{constructor(tracks=[new Track('video'),new Track('audio')]){super();this.tracks=tracks}getTracks(){return this.tracks}getVideoTracks(){return this.tracks.filter(x=>x.kind==='video')}getAudioTracks(){return this.tracks.filter(x=>x.kind==='audio')}clone(){return new Stream()}}globalThis.MediaStream=Stream;
const tick=async()=>{for(let i=0;i<16;i++)await Promise.resolve()},base={track:'muxed',mime:'video/mp4; codecs="avc1.42001e, mp4a.40.2"',codecConfigId:'synthetic'};const obj=(n,size=128)=>({...base,kind:n?'media':'init',sequence:n,mediaStartMs:n?(n-1)*2000:0,durationMs:n?2000:0,bytes:new Uint8Array(size)});
function harness(mode,extra={}){let time=0,options,busy=false,current=true;const publications=[],statuses=[],master=new Stream();const deps={captureEarliest:()=>time,choose:async()=>master,publisher:async(_stream,o)=>{options=o;await o.onObject(obj(0));return {stop:async()=>{if(mode==='legacy')for(let i=1;i<=15;i++)await o.onObject(obj(i))}}},publish:async(...x)=>publications.push(x),capacity:()=>({used:0,count:0,busy}),current:()=>current,ready:()=>true,changed:s=>statuses.push(s),now:()=>({mono:time,wall:1700000000000+time}),setTimer:()=>1,clearTimer:()=>{},remux:async os=>({objects:os,durationMs:os.at(-1).mediaStartMs+os.at(-1).durationMs-os[1].mediaStartMs,sourceStartMs:os[1].mediaStartMs,sourceEndMs:os.at(-1).mediaStartMs+os.at(-1).durationMs}),...extra};const controller=mode==='legacy'?createClipMoments(deps):createClipContextMoments(deps);return {controller,master,publications,statuses,get options(){return options},setTime:t=>time=t,setBusy:v=>busy=v,setCurrent:v=>current=v,async fragments(a,b,size=128){for(let i=a;i<=b;i++){time=i*2000;await options.onObject(obj(i,size));await tick()}}}}

test('production continuous selector waits for contiguous 30 seconds and later keeps 60s cadence',async()=>{const h=harness('context');h.controller.start();await tick();await h.fragments(1,14);assert.equal(h.publications.length,0);await h.fragments(15,15);assert.equal(h.publications.length,1);assert.equal(h.publications[0][2],30000);assert.equal(h.publications[0][4].coverage,'complete');await h.fragments(16,44);assert.equal(h.publications.length,1);await h.fragments(45,45);assert.equal(h.publications.length,2);assert.equal(h.publications[1][2],30000);h.controller.stop()});
test('production selector never bridges a gap or bypasses high bitrate budget',()=>{const init=obj(0),media=Array.from({length:20},(_,i)=>obj(i+1));assert.deepEqual(planBaselineWindow([init,...media.filter(x=>x.sequence!==10)],true),{state:'unavailable',reason:'missing'});const oversized=[init,...Array.from({length:15},(_,i)=>obj(i+1,220000))];assert.deepEqual(planBaselineWindow(oversized,true),{state:'unavailable',reason:'budget'})});
test('production context independently rejects overlong or oversized actual remux output',async()=>{for(const mode of ['duration','size']){const h=harness('context',{remux:async os=>({objects:mode==='size'?[os[0],{...os[1],bytes:new Uint8Array(3*1024*1024)}]:os,durationMs:mode==='duration'?40001:30000,sourceStartMs:0,sourceEndMs:30000})});h.controller.start();await tick();await h.fragments(1,15);assert.equal(h.publications.length,0,mode);h.controller.stop()}});
test('production fallback waits 30 seconds, preserves bytes and does not publish while busy',async()=>{const h=harness('legacy');h.setBusy(true);h.controller.start();await tick();h.setTime(29999);h.controller.wake();await tick();assert.equal(h.publications.length,0);h.setTime(30000);h.controller.wake();await tick();assert.equal(h.publications.length,0);assert(h.controller.stats().pending===1);h.setBusy(false);h.controller.wake();await tick();assert.equal(h.publications.length,1);const [caption,parts,duration]=h.publications[0];assert.equal(duration,30000);assert.equal(parts.length,16);assert(!caption.includes('partial'));assert(parts.every(x=>x.bytes instanceof Uint8Array));h.controller.stop()});
test('production fallback partial source is labelled and high-bitrate draft is refused',async()=>{let option;const h=harness('legacy',{publisher:async(_s,o)=>{option=o;await o.onObject(obj(0));return {stop:async()=>{await o.onObject(obj(1))}}}});h.controller.start();await tick();h.setTime(30000);h.controller.wake();await tick();assert.equal(h.publications[0][2],2000);assert.match(h.publications[0][0],/partial clip/);h.controller.stop();const g=harness('legacy');g.controller.start();await tick();await assert.rejects(g.options.onObject(obj(1,3*1024*1024)),/memory limit/);assert.equal(g.controller.active,false);assert.equal(g.publications.length,0);assert.equal(option.signal.aborted,true)});
test('production fallback rejects overrun and cancellation prevents late publication',async()=>{const h=harness('legacy');h.controller.start();await tick();h.setTime(32000);h.controller.wake();assert.equal(h.controller.active,false);assert.equal(h.publications.length,0);const g=harness('context');g.controller.start();await tick();await g.fragments(1,14);g.controller.stop();await assert.rejects(g.options.onObject(obj(15)),{name:'AbortError'});assert.equal(g.publications.length,0)});

test('production baseline labels a short actual remux partial',async()=>{const h=harness('context',{remux:async os=>({objects:os,durationMs:20000,sourceStartMs:0,sourceEndMs:20000})});h.controller.start();await tick();await h.fragments(1,15);assert.equal(h.publications[0][2],20000);assert.equal(h.publications[0][4].coverage,'partial');assert.match(h.publications[0][0],/partial context/);h.controller.stop()});
test('production budget refusal is reported once and a later affordable window retries',async()=>{const h=harness('context',{remux:async os=>({objects:os.map(o=>({...o,bytes:new Uint8Array(128)})),durationMs:30000,sourceStartMs:os[1].mediaStartMs,sourceEndMs:os[1].mediaStartMs+30000})});h.controller.start();await tick();await h.fragments(1,14,220000);assert(!h.statuses.some(s=>s.includes('size limit')));await h.fragments(15,17,220000);assert.equal(h.statuses.filter(s=>s.includes('size limit')).length,1);assert.equal(h.publications.length,0);await h.fragments(18,32,128);assert.equal(h.publications.length,1,JSON.stringify({statuses:h.statuses,stats:h.controller.stats()}));assert.equal(h.publications[0][2],30000);h.controller.stop()});
test('production 30-second held publication prevents fallback ring overlap and retains bounded ownership',async()=>{let finish,calls=0,opts;const gate=new Promise(resolve=>finish=resolve);const h=harness('context',{publisher:async(_stream,o)=>{opts=o;calls++;await o.onObject(obj(0));return {stop:async()=>{}}},publish:()=>gate});h.controller.start();await tick();for(let i=1;i<=15;i++){h.setTime(i*2000);await opts.onObject(obj(i,150000));await tick()}assert(h.controller.stats().publishing);assert(h.controller.stats().retainedBytes<=6*1024*1024);opts.onState('error','Capture failed');await tick();assert.equal(calls,1);assert(h.controller.stats().retainedBytes>0);assert(h.controller.stats().retainedBytes<=6*1024*1024);finish();await tick();await tick();assert.equal(calls,2);assert(h.controller.stats().retainedBytes<=6*1024*1024);h.controller.stop()});

test('a flickering scoreboard keeps the approach, finish and reaction for short and late updates',async()=>{
 for(const delay of [3000,12000,25000]){
  const h=harness('context',{retainScoreContext:()=>true,pacing:{routine:false,openingHoldMs:0,baselineMs:60000,limit:3,windowMs:900000}});
  const accepted=[];
  const watch=createScoreWatch({onChange:change=>accepted.push(h.controller.observeScoreWatch(change))});
  h.controller.start();
  try{
   await tick();
   const shot=80_000,first=shot+delay;
   let fragment=0;
   for(const [offset,homeGoals] of [[-24,0],[-16,0],[-8,0],[0,1],[4,0],[8,1],[12,0],[16,1],[20,1],[24,1]]){
    const at=first+offset*1000;
    const next=Math.floor(at/2000);
    await h.fragments(fragment+1,next);fragment=next;
    h.setTime(at);
    watch.observe(at,[{home:'HAL',away:'MAR',homeGoals,awayGoals:0}]);
   }
   await h.fragments(fragment+1,fragment+9);
   assert.deepEqual(accepted,[true]);
   assert.equal(h.publications.length,1);
   const context=h.publications[0][4];
   assert.equal(context.hint,'score watch');
   assert.ok(context.sourceStartMs<=shot-4000&&context.sourceEndMs>=shot+3000,
    JSON.stringify({delay,from:context.sourceStartMs,until:context.sourceEndMs}));
  }finally{h.controller.stop()}
 }
});

test('the football score watch publishes a late goal with the ball-in interval even without the Editor', async () => {
  let watch = true;
  const h = harness('context', {
    retainScoreContext: () => watch,
    retainEditorContext: () => false,
    pacing: {routine:false, openingHoldMs:0, baselineMs:60000, limit:3, windowMs:900000},
  });
  h.controller.start();
  try {
    await tick();
    await h.fragments(1, 61, 90_000);
    const call = 62_000;
    assert.equal(h.controller.observeScoreWatch(scoreChange(0,call-2000,122_000)), true);
    await tick();
    assert.equal(h.publications.length, 1);
    const context = h.publications[0][4];
    assert.equal(context.hint, 'score watch');
    assert.ok(context.sourceStartMs <= call-10_000 && context.sourceEndMs >= call+12_000);
    assert.ok(h.controller.stats().retainedBytes <= 6*1024*1024);

    watch = false;
    await h.fragments(62, 110, 90_000);
    watch = true;
    // The setting changed just now. A 65-second-old call refers to footage already evicted.
    assert.equal(h.controller.observeScoreWatch(scoreChange(1,153_000,220_000)), false);
    assert.equal(h.publications.length, 1);
  } finally {
    h.controller.stop();
  }
});

const footballPacing={routine:false,openingHoldMs:0,baselineMs:60000,limit:3,lowPriorityLimit:2,windowMs:900000,keepRoomForGoals:true};
function scoreChange(fromHome,lastOldMs,settledMs){
  return {home:'CHE',away:'LIV',fromHome,fromAway:0,toHome:fromHome+1,toAway:0,lastOldMs,firstNewMs:lastOldMs+4000,settledMs};
}

test('a settled score still publishes real action after three spoken clips, once per transition and at most three times',async()=>{
  const h=harness('context',{pacing:footballPacing,retainScoreContext:()=>true});
  h.controller.start();
  let fragment=0;
  async function feedTo(ms){await h.fragments(fragment+1,ms/2000);fragment=ms/2000}
  try{
    await tick();
    for(const anchor of [40000,80000,120000]){
      await feedTo(anchor+20000);
      assert.equal(h.controller.observeScoringCall(anchor,{startMs:anchor-2000,endMs:anchor+2000}),true);
      await tick();
    }
    assert.deepEqual(h.publications.map(p=>p[4].hint),['goal','goal','goal']);
    // The latest spoken goal was already published with its action in the actual export.
    assert.equal(h.controller.observeScoreWatch(scoreChange(0,118000,140000)),false);
    for(const [i,lastOld] of [160000,176000,218000].entries()){
      const settle=lastOld+28000;
      await feedTo(settle);
      // The last call restores the very same numeric score after a withdrawal.
      const change=scoreChange(i===2?1:i+1,lastOld,settle);
      assert.equal(h.controller.observeScoreWatch(change),true);
      await tick();
      const [caption,,,,context]=h.publications.at(-1);
      assert.equal(context.hint,'score watch');
      assert.ok(context.sourceStartMs<=lastOld-6000&&context.sourceEndMs>=lastOld+8000);
      assert.match(caption,/Possible goal detected/);
      assert.doesNotMatch(caption,/audio hint|CHE|LIV/);
      assert.equal(h.controller.observeScoreWatch({...change,lastOldMs:lastOld+4000,firstNewMs:lastOld+8000}),false);
    }
    await feedTo(288000);
    assert.equal(h.controller.observeScoreWatch(scoreChange(4,264000,288000)),false);
    assert.equal(h.publications.length,6);
    assert.equal(h.controller.stats().publicationReservations,6);
  }finally{h.controller.stop()}
});

test('score-watch cuts take a standard slot first and cannot reopen standard speech capacity',()=>{
  let t=0;const b=createClipPublicationBudget(footballPacing,()=>({mono:t,wall:t}));
  assert.equal(b.reserve(false,true),true);
  assert.equal(b.reserve(true),true);
  assert.equal(b.reserve(true),true);
  assert.equal(b.reserve(false),false);
  assert.equal(b.reserve(false,true),true);
  assert.equal(b.reserve(false,true),true);
  assert.equal(b.reserve(false,true),false);
  assert.equal(b.count(),5);
  t+=footballPacing.windowMs;
  assert.equal(b.count(),0);
  assert.equal(b.reserve(false),true);
  const other=createClipPublicationBudget({...footballPacing,keepRoomForGoals:false},()=>({mono:t,wall:t}));
  for(let i=0;i<3;i++)assert.equal(other.reserve(false),true);
  assert.equal(other.reserve(false,true),false);
});

test('fallback publishes a scoreboard goal with its own caption after speech has spent standard slots', async()=>{
  const budget=createClipPublicationBudget(footballPacing,()=>({mono:0,wall:0}));
  for(let i=0;i<3;i++)assert.equal(budget.reserve(false),true);
  const h=harness('legacy',{pacing:footballPacing,budget});
  h.controller.start();
  try{
    await tick();
    h.setTime(24000);
    const change=scoreChange(0,10000,24000);
    assert.equal(h.controller.observeFusedGoal(2000,22000,change),true);
    h.setTime(30000);h.controller.wake();await tick();await tick();
    assert.equal(h.publications.length,1);
    assert.match(h.publications[0][0],/Possible goal detected/);
    assert.equal(h.controller.observeFusedGoal(2000,22000,change),false);
    assert.equal(budget.count(),4);
  }finally{h.controller.stop()}
});

// Synthetic marked frames exercise publication, including the actual selected
// objects. A request to the detector or an ideal interval is not a saved clip.
test('late board changes save the lead-in, finish and reaction within the existing media limits',async()=>{
 for(const [delay,recognised] of [[2,false],[8,false],[15,false],[24,false],[35,true],[42,true]]){
  const h=harness('context',{pacing:footballPacing,retainScoreContext:()=>true});
  h.controller.start();
  try{
   await tick();
   const goal=90_000,firstNewMs=goal+delay*1000,settledMs=firstNewMs+14_000;
   const change={...scoreChange(0,firstNewMs-6_000,settledMs),firstNewMs};
   await h.fragments(1,Math.ceil(settledMs/2000),90_000);
   assert.ok(h.controller.observeScoreWatch(change,recognised?goal+1000:undefined),'accepted '+delay);
   await h.fragments(Math.ceil(settledMs/2000)+1,Math.ceil(settledMs/2000)+8,90_000);
   assert.equal(h.publications.length,1,'one real publication at delay '+delay);
   const [caption,parts,duration,,context]=h.publications[0];
   assert.match(caption,/Possible goal detected/);
   assert.ok(duration<=40_000);
   for(const at of [goal-4_000,goal,goal+4_000]){
    assert.ok(parts.some(o=>o.kind==='media'&&o.mediaStartMs<=at&&o.mediaStartMs+o.durationMs>at),'no frame at '+at+' for delay '+delay);
   }
   assert.ok(context.sourceStartMs<=goal-4_000&&context.sourceEndMs>=goal+4_000);
   assert.ok(h.controller.stats().retainedBytes<=6*1024*1024);
  }finally{h.controller.stop()}
 }
});

test('a second, late confirmation reuses a spoken clip of the same finish',async()=>{
 const h=harness('context',{pacing:footballPacing,retainScoreContext:()=>true});
 h.controller.start();
 try{
  await tick();await h.fragments(1,53);
  assert.ok(h.controller.observeScoringCall(88_000,{startMs:87_000,endMs:90_000}));
  await tick();await h.fragments(54,70);
  assert.equal(h.publications.length,1);
  assert.equal(h.controller.observeScoreWatch(scoreChange(0,124_000,140_000),88_000),false);
  assert.equal(h.controller.stats().publicationReservations,1);
 }finally{h.controller.stop()}
});

test('one separately described finish can share the extra allowance and leaves two reserved for votes',()=>{
  let t=0;const b=createClipPublicationBudget(footballPacing,()=>({mono:t,wall:t}));
  for(let i=0;i<3;i++)assert.equal(b.reserve(false),true);
  assert.equal(b.canReserve(false),false);
  assert.equal(b.reserve(true,false,true),false);
  assert.equal(b.canReserve(false,false,true),true);
  assert.equal(b.reserve(false,false,true),true);
  assert.equal(b.reserve(false,false,true),false);
  assert.equal(b.reserve(false,true),true);
  assert.equal(b.reserve(false,true),true);
  assert.equal(b.reserve(false,true),false);
  assert.equal(b.count(),6);
  t+=footballPacing.windowMs;assert.equal(b.count(),0);
  for(const override of [{keepRoomForGoals:false},{limit:1}]){
    const pacing={...footballPacing,...override};
    const budget=createClipPublicationBudget(pacing,()=>({mono:t,wall:t}));
    for(let i=0;i<pacing.limit;i++)assert.equal(budget.reserve(false),true);
    assert.equal(budget.reserve(false,false,true),false);
  }
});

test('a reacted shot publishes a chance with the action in it and leaves the goal reserve alone',async()=>{
 const h=harness('context',{pacing:footballPacing,retainScoreContext:()=>true});
 h.controller.start();
 try{
  await tick();await h.fragments(1,19,90_000);
  assert.equal(h.controller.observeExcitement(21_000,26_000,'chance'),true);
  await h.fragments(20,28,90_000);
  assert.equal(h.publications.length,1);
  const [caption,parts,,,context]=h.publications[0];
  assert.match(caption,/audio hint: chance/);
  assert.doesNotMatch(caption,/goal/i);
  assert.equal(context.hint,'chance');
  assert.ok(parts.some(p=>p.kind==='media'&&p.mediaStartMs<=23_000&&p.mediaStartMs+p.durationMs>23_000));
 }finally{h.controller.stop()}
});

test('a long celebration across two drafts keeps the shorter overlap with the shot',async()=>{
  const h=harness('legacy',{pacing:footballPacing});h.controller.start();
  try{
    await tick();h.setTime(30000);h.controller.wake();await tick();
    h.setTime(44000);
    assert.ok(h.controller.observeFusedGoal(27000,42000,undefined,28000));
    await tick();
    assert.equal(h.publications.length,1);
    assert.match(h.publications[0][0],/22:13:20Z.*audio hint: goal/);
    h.setTime(60000);h.controller.wake();await tick();
    assert.equal(h.publications.length,1);
  }finally{h.controller.stop()}
});

test('an overlapping celebration cannot replace footage lost before switching recorders',async()=>{
  const h=harness('context',{pacing:footballPacing});h.controller.start();
  try{
    await tick();await h.fragments(1,15);h.options.onState('error','simulated switch');
    await tick();await tick();h.setTime(39000);
    assert.equal(h.controller.observeScoringCall(28000,{startMs:26000,endMs:37000}),false);
    assert.equal(h.controller.observeScoreWatch(scoreChange(0,29000,39000),28000),false);
    assert.equal(h.publications.length,0);
  }finally{h.controller.stop()}
});

test('an early recording end suppresses a goal outside the actual saved frames before any reservation',async()=>{
  const h=harness('legacy',{pacing:footballPacing,publisher:async(_s,o)=>{
    await o.onObject(obj(0));return {stop:async()=>{for(let i=1;i<=8;i++)await o.onObject(obj(i))}};
  }});
  h.controller.start();
  try{
    await tick();h.setTime(25000);
    assert.ok(h.controller.observeFusedGoal(20000,24000,undefined,22000));
    h.setTime(30000);h.controller.wake();await tick();
    assert.equal(h.publications.length,0);
    assert.ok(h.statuses.some(s=>s.includes('ended before')));
  }finally{h.controller.stop()}
});

function cutOf(parts){
  const start=parts[1].mediaStartMs,last=parts.at(-1),end=last.mediaStartMs+last.durationMs;
  return {objects:parts,sourceStartMs:start,sourceEndMs:end,durationMs:end-start};
}
test('one failed goal export retries only the earlier pinned play and spends one slot',async()=>{
  const attempts=[];
  const h=harness('context',{pacing:footballPacing,remux:async parts=>{
    attempts.push(parts);if(attempts.length===1)throw Error('bad outer fragment');
    return cutOf(parts);
  }});
  h.controller.start();
  try{
    await tick();await h.fragments(1,30);
    assert.ok(h.controller.observeScoringCall(42_000,{startMs:39_000,endMs:46_000}));
    await tick();await tick();
    assert.equal(attempts.length,2);
    assert.equal(h.publications.length,1);
    assert.ok(attempts[1].length<attempts[0].length);
    assert.ok(attempts[1].every(o=>attempts[0].includes(o)));
    assert.equal(attempts[1][1],attempts[0][1],'keep the earliest action');
    const [caption,parts,,,context]=h.publications[0];
    assert.equal(context.coverage,'partial');
    assert.match(caption,/partial context/);
    assert.ok(context.sourceStartMs<=35_000&&context.sourceEndMs>=50_000);
    assert.ok(parts.some(o=>o.mediaStartMs===42000));
    assert.equal(h.controller.stats().publicationReservations,1);
  }finally{h.controller.stop()}
});

test('one bad window after success keeps the same recording and the next play',async()=>{
  let corrupt=false,tries=0;
  const h=harness('context',{pacing:footballPacing,remux:async parts=>{
    tries++;if(corrupt)throw Error('private encoder detail');return cutOf(parts);
  }});
  h.controller.start();
  try{
    await tick();await h.fragments(1,30);const original=h.options;
    const cut=async t=>{assert.ok(h.controller.observeScoringCall(t,{startMs:t-2000,endMs:t+3000}));await tick();await tick()};
    await cut(40000);assert.equal(h.publications.length,1);
    corrupt=true;await h.fragments(31,53);await cut(86000);
    assert.equal(tries,4,'one successful window, then at most three checks for a bad one');assert.equal(h.options,original);
    assert.ok(h.statuses.some(s=>s.includes('could not be checked')));
    assert.doesNotMatch(h.statuses.join(' '),/private encoder detail/);
    assert.equal(original.signal.aborted,false);
    assert.equal(h.controller.stats().publicationReservations,1);
    corrupt=false;await h.fragments(54,76);await cut(132000);
    assert.equal(h.publications.length,2);assert.equal(h.options,original);
    assert.ok(h.publications[1][1].some(o=>o.mediaStartMs===132000));
  }finally{h.controller.stop()}
});

test('consecutive failed windows still retire the recorder without publishing invalid bytes',async()=>{
  let n=0;
  const h=harness('context',{pacing:footballPacing,remux:async parts=>{
    if(++n===1)return cutOf(parts);return {...cutOf(parts),durationMs:40001};
  }});
  h.controller.start();
  try{
    await tick();const original=h.options;
    let next=1;
    for(const t of [40000,90000,140000]){
      await h.fragments(next,t/2000+10);next=t/2000+11;
      assert.ok(h.controller.observeScoringCall(t,{startMs:t-2000,endMs:t+3000}));
      await tick();await tick();
    }
    assert.equal(h.publications.length,1);
    assert.equal(original.signal.aborted,true);
    assert.equal(n,7,'one success and two failures of three attempts each');
    assert.equal(h.controller.stats().publicationReservations,1);
  }finally{h.controller.stop()}
});

test('cancelling a rejected export never starts a second attempt or publishes it',async()=>{
  let n=0,fail;
  const h=harness('context',{pacing:footballPacing,remux:()=>{n++;return new Promise((_,reject)=>{fail=reject})}});
  h.controller.start();await tick();await h.fragments(1,30);
  h.controller.observeScoringCall(41000,{startMs:39000,endMs:43000});await tick();
  h.controller.stop();fail(Error('bad window'));await tick();await tick();
  assert.equal(n,1);assert.equal(h.publications.length,0);
});

test('a late vote can still select the exact retained backup draft instead of a later celebration',async()=>{
  for(const keep of [true,false]){
    const h=harness('context',{captureEarliest:()=>NaN,pacing:footballPacing,retainScoreContext:()=>keep,
      publisher:async(_s,o)=>{
        await o.onObject(obj(0));return {stop:async()=>{for(let i=1;i<=15;i++)await o.onObject(obj(i))}};
      }});
    h.controller.start();
    try{
      await tick();await tick();
      for(const ms of [30000,60000]){h.setTime(ms);h.controller.wake();await tick();await tick()}
      h.setTime(75000);
      assert.equal(h.controller.observeScoreWatch(scoreChange(0,38000,75000),18000),keep);
      await tick();
      assert.equal(h.publications.length,keep?1:0);
      if(keep)assert.match(h.publications[0][0],/22:13:20Z.*Possible goal detected/);
      assert.equal(h.controller.observeScoreWatch(scoreChange(1,39000,75000),2000),false);
    }finally{h.controller.stop()}
  }
});

test('a later description does not spend a second goal slot on the same filmed play',async()=>{
  const h=harness('context',{retainScoreContext:()=>true,pacing:footballPacing});
  h.controller.start();
  try {
    await tick();
    await h.fragments(1,51);
    const change={...scoreChange(0,76_000,96_000),firstNewMs:88_000};
    assert.equal(h.controller.observeScoreWatch(change),true);
    await tick();
    assert.equal(h.publications.length,1);
    const end=h.publications[0][4].sourceEndMs;
    // A coarse segment includes the start of the celebration beyond the cut.
    // Its estimated play is already in the voted video.
    const call=at=>h.controller.observeScoringCall(at,{startMs:at-5000,endMs:at+5000},true);
    assert.equal(call(end-3000),false);
    assert.equal(call(end-1000),true,'a move at the edge could still be cut off');
    assert.equal(h.controller.observeScoreWatch({...scoreChange(1,88_000,102_000),firstNewMs:96_000}),true,
      'retain a distinct scoreboard transition even when it overlaps');
  }finally{h.controller.stop()}
});

test('a save can wait for an ordinary place without pinning video or using a goal reservation',async()=>{
 for(const [delay,expected] of [[46_000,2],[66_000,1]]){
  const h=harness('context',{retainScoreContext:()=>true,chanceCues:()=>true,fusedGoals:()=>true,
    pacing:{...footballPacing,lowPriorityLimit:1,windowMs:60_000+delay}});
  const save=(id,startMs)=>h.controller.observeTranscript({id,startMs,endMs:startMs+10_000,text:'A fine save!'});
  h.controller.start();
  try{
   await tick();await h.fragments(1,15);
   save('one',20_000);await h.fragments(16,25);
   assert.equal(h.publications.length,1);
   await h.fragments(26,50);
   save('two',90_000);await h.fragments(51,65);
   assert.equal(h.publications.length,1);
   assert.equal(h.controller.stats().publicationReservations,1);
   assert.equal(h.controller.stats().pending,0);
   await h.fragments(66,88);
   assert.equal(h.publications.length,expected);
   if(expected===2){
    const ctx=h.publications[1][4];
    assert.equal(ctx.hint,'chance');
    assert.ok(ctx.sourceStartMs<=90_000&&ctx.sourceEndMs>=100_000);
   }
   assert.ok(h.controller.stats().retainedBytes<=6*1024*1024);
  }finally{h.controller.stop()}
 }
});

test('a head count following a filmed dismissal leaves the next place for the actual save',async()=>{
 const h=harness('context',{retainScoreContext:()=>true,chanceCues:()=>true,fusedGoals:()=>true,pacing:footballPacing});
 const say=(id,startMs,text)=>h.controller.observeTranscript({id,startMs,endMs:startMs+10_000,text});
 h.controller.start();
 try{
  await tick();await h.fragments(1,15);
  say('red',20_000,'A straight red card for Hall.');
  await h.fragments(16,45);
  say('count',80_000,'The visitors down to ten.');
  await h.fragments(46,50);
  say('save',90_000,'A fine save by the goalkeeper!');
  await h.fragments(51,65);
  assert.deepEqual(h.publications.map(p=>p[4].hint),['red card','chance']);
 }finally{h.controller.stop()}
});

test('a defective opening fragment still leaves a continuous goal with the pass and reaction',async()=>{
 const attempts=[];
 const h=harness('context',{pacing:footballPacing,retainScoreContext:()=>true,remux:async parts=>{
   attempts.push(parts);
   if(parts.includes(attempts[0][1]))throw Error('Invalid first packet');
   return cutOf(parts);
 }});
 h.controller.start();
 try{
  await tick();await h.fragments(1,32);
  assert.ok(h.controller.observeScoreWatch(scoreChange(0,43_000,60_000),40_000));
  await tick();await tick();
  assert.equal(h.publications.length,1);
  const [,parts,duration,,ctx]=h.publications[0];
  assert.ok(attempts.length<=3&&parts.every(p=>attempts[0].includes(p)));
  assert.ok(parts.slice(2).every((p,i)=>p.sequence===parts[i+1].sequence+1));
  assert.ok(ctx.sourceStartMs<=24_000&&ctx.sourceEndMs>=56_000);
  assert.ok(duration<=40_000&&ctx.coverage==='partial');
  assert.equal(h.controller.stats().publicationReservations,1);
 }finally{h.controller.stop()}
});

test('a late exclusion or deadline during a retry leaves the recorder and goal allowance intact',async()=>{
 for(const reason of ['ad','expired','paused','stopped']){
  let attempts=0,blocked=false,paused=false;
  const h=harness('context',{
   pacing:{...footballPacing,blocked:()=>blocked,suppressed:()=>paused},
   remux:async()=>{
    if(++attempts===2){
     if(reason==='ad')blocked=true;
     if(reason==='expired')h.setTime(75000);
     if(reason==='paused')paused=true;
     if(reason==='stopped')h.controller.stop();
    }
    throw Error('Rejected clip');
   }
  });
  h.controller.start();
  try{
   await tick();await h.fragments(1,30);const original=h.options;
   assert.ok(h.controller.observeScoringCall(41000,{startMs:39000,endMs:43000}));
   await tick();await tick();
   assert.equal(attempts,2,reason);
   assert.equal(h.publications.length,0,reason);
   assert.equal(h.controller.stats().publicationReservations,0,reason);
   if(reason!=='stopped')assert.equal(original.signal.aborted,false,reason);
  }finally{h.controller.stop()}
 }
});

test('a late advert overlapping the recovered goal stops signing it',async()=>{
 let attempts=0,blocked=false;
 const h=harness('context',{pacing:{...footballPacing,blocked:()=>blocked},remux:async parts=>{
  if(++attempts<3)throw Error('bad edge');
  blocked=true;
  return cutOf(parts);
 }});
 h.controller.start();
 try{
  await tick();await h.fragments(1,30);const original=h.options;
  assert.ok(h.controller.observeScoringCall(41000,{startMs:39000,endMs:43000}));
  await tick();await tick();
  assert.equal(attempts,3);
  assert.equal(h.publications.length,0);
  assert.equal(h.controller.stats().publicationReservations,0);
  assert.equal(original.signal.aborted,false);
 }finally{h.controller.stop()}
});

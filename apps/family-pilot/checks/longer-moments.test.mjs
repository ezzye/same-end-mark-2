import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const built=await build({stdin:{contents:"export {createClipContextMoments} from './src/clip-context-moments';export {createClipMoments} from './src/clip-moments';export {createClipPublicationBudget} from './src/clip-policy';export {planBaselineWindow} from './src/clip-window-plan';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});const {createClipContextMoments,createClipMoments,createClipPublicationBudget,planBaselineWindow}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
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

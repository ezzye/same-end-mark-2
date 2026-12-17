import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({entryPoints:['src/clip-context-moments.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createClipContextMoments}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
class Track extends EventTarget {readyState='live';stop(){this.readyState='ended'}}
class Stream extends EventTarget {
  video=new Track(); audio=new Track();
  getVideoTracks(){return [this.video]} getAudioTracks(){return [this.audio]}
  getTracks(){return [this.video,this.audio]} clone(){return new Stream()}
}
globalThis.MediaStream=Stream;
const score={home:'HOM',away:'VIS',fromHome:2,fromAway:0,toHome:2,toAway:1};
const bytesFor=n=>new Uint8Array(n).fill(9);
const make=(sequence,id)=>({kind:sequence?'media':'init',track:'muxed',sequence,
  codecConfigId:id,mime:'video/mp4; codecs="avc1.42001e, mp4a.40.2"',
  mediaStartMs:sequence?(sequence-1)*2000:0,durationMs:sequence?2000:0});

async function recording(opts={}){
  const t0=99_000,elapsed=4_080_000;
  let time=t0,writer,selection,live=true,suppressed=false,forbid,release,valid=true,reading=true;
  const attempts=[],notices=[],posts=[],reads=[];
  const parts=[0,...Array.from({length:45},(_,i)=>elapsed/2000-44+i)].map(n=>({
    ...make(n,'live'),lengthBytes:n?118000:250,infoHash:String(n),sha256:String(n)
  }));
  const index={originEarliestMonoMs:t0+260,originLatestMonoMs:t0+490,
    codecConfigId:'live',parts,current:()=>live,
    read:d=>{reads.push(d.sequence);return bytesFor(d.lengthBytes)}};
  opts.change?.(index);
  const change={...score,lastOldMs:t0+elapsed-21000,firstNewMs:t0+elapsed-17700,settledMs:t0+elapsed-500};
  const ctl=createClipContextMoments({
    choose:async()=>new Stream(),now:()=>({mono:time,wall:time+1700000000000}),captureEarliest:()=>time,
    current:()=>valid,ready:()=>true,capacity:()=>({busy:false,used:0,count:0}),
    changed:t=>notices.push(t),setTimer:()=>1,clearTimer:()=>{},fusedGoals:()=>true,retainScoreContext:()=>reading,
    publisher:async(_,o,s)=>{writer=o;selection=s;o.onMediaOrigin('earliest');time+=65;o.onMediaOrigin('latest');
      await o.onObject({...make(0,'nominal'),bytes:bytesFor(250)});return {stop:async()=>{}}},
    pacing:{limit:3,lowPriorityLimit:2,windowMs:900000,openingHoldMs:0,baselineMs:60000,routine:false,keepRoomForGoals:true,
      suppressed:()=>suppressed,blocked:(a,b)=>!!forbid&&a<forbid[1]&&b>forbid[0]},
    liveGoalSource:s=>{assert.equal(s,selection);return index},
    remux:async objects=>{
      const id=objects[0].codecConfigId;attempts.push(id);
      if(id==='nominal'&&!opts.goodFirst){opts.onFault?.({setTime:n=>time+=n,block:(a,b)=>forbid=[a,b]});throw Error('private detail must stay private')}
      if(opts.hold)await new Promise(done=>release=done);
      if(opts.bothBad)throw Error('private packet details');
      const start=objects[1].mediaStartMs+(opts.lostLead??0),end=objects.at(-1).mediaStartMs+2000;
      return {objects:[{...make(0,id),bytes:bytesFor(100)},{...make(1,id),bytes:bytesFor(100)}],
        durationMs:end-start,sourceStartMs:start,sourceEndMs:end};
    },
    publish:async(...args)=>{posts.push(args);return true},
  });
  ctl.start();await tick();
  for(const d of parts.slice(1)){
    time=t0+d.mediaStartMs+d.durationMs+130;
    await writer.onObject({...make(d.sequence,'nominal'),bytes:bytesFor(118000)});
  }
  const fire=()=>opts.justScore?ctl.observeScoreChange(change.lastOldMs,change.firstNewMs,change.settledMs,()=>live,score):
    ctl.observeScoreWatch(change,change.firstNewMs-6000);
  assert.equal(fire(),true);
  await tick();
  return {ctl,posts,attempts,notices,change,reads,elapsed,fire,
    laterVote:()=>ctl.observeScoreWatch(change,change.firstNewMs-25_000),
    invalidate:async cause=>{if(cause==='stop')ctl.stop();if(cause==='replace')live=false;
      if(cause==='abort')valid=false;if(cause==='break')suppressed=true;if(cause==='timeout')time+=30001;
      if(cause==='opt-out')reading=false;if(cause==='overlap')forbid=[elapsed-22100,elapsed-21100];
      release?.();await tick()}};
}

test('after 68 minutes recover a voted goal only from the selected live encoder, without a second post or a false position',async()=>{
  const r=await recording();
  try{
    assert.equal(r.posts.length,1);
    assert.equal(r.attempts[0],'nominal');
    assert.equal(r.attempts.at(-1),'live');
    assert.ok(r.attempts.length<=3);
    const [caption,media,duration,,ctx]=r.posts[0];
    assert.ok(media.every(d=>d.codecConfigId==='live'));
    assert.match(caption,/Possible goal/);
    assert.equal(ctx.hint,'score watch');
    assert.equal(ctx.recordingId,undefined,'an independent clock cannot be signed as the first recording');
    assert.equal(ctx.cueMediaStartMs,r.elapsed-23700-12000-490);
    assert.equal(ctx.cueMediaEndMs,r.elapsed-23700+12000-260);
    assert.ok(ctx.sourceStartMs<=ctx.cueMediaStartMs-4000&&ctx.sourceEndMs>=ctx.cueMediaEndMs+4000);
    assert.ok(duration<=40000);
    assert.equal(r.ctl.stats().publicationReservations,1);
    assert.ok(r.ctl.stats().retainedBytes<=6*1024*1024);
    assert.equal(r.fire(),false,'same score does not publish twice');
    assert.match(r.notices.at(-1),/live picture/i);
  }finally{r.ctl.stop()}
});

test('a confirmed one-goal score reading can also use the second picture and must cover the screen evidence',async()=>{
  const r=await recording({justScore:true});
  try{
    assert.equal(r.posts.length,1);assert.equal(r.posts[0][4].hint,'scoreboard');
    assert.match(r.posts[0][0],/HOM VIS 2-0>2-1/);
    assert.ok(r.posts[0][4].sourceStartMs+490<=r.elapsed-29700);
    assert.ok(r.posts[0][4].sourceEndMs+260>=r.elapsed-17700);
  }finally{r.ctl.stop()}
});

test('a late scoreboard reading includes the approach, and a later vote about that finish is not a second clip',async()=>{
  for(const goodFirst of [true,false]){
    const r=await recording({justScore:true,goodFirst});
    try{
      const ctx=r.posts[0][4],offset=goodFirst?65:490;
      const graphic=r.elapsed-17700;
      assert.ok(ctx.sourceStartMs+offset<=graphic-33000,'at least eight seconds of approach before a 25s lag');
      assert.ok(ctx.sourceEndMs>=graphic+1500,'through the changed graphic');
      assert.equal(r.laterVote(),false,'another vote locates the same finish');
      await tick();
      assert.equal(r.posts.length,1);assert.equal(r.ctl.stats().publicationReservations,1);
    }finally{r.ctl.stop()}
  }
});

test('a good first recording never reads the local streaming cache',async()=>{
  const r=await recording({goodFirst:true});
  try{assert.deepEqual(r.attempts,['nominal']);assert.equal(r.posts.length,1);
    assert.deepEqual(r.reads,[]);assert.ok(r.posts[0][4].recordingId)}finally{r.ctl.stop()}
});

test('never bridge missing media, stale selection, bad clocks, budget or an advertising gap',async()=>{
  for(const [name,change] of Object.entries({
    unrelated:i=>i.codecConfigId='other',same:i=>{i.codecConfigId='nominal';for(const o of i.parts)o.codecConfigId='nominal'},
    replaced:i=>i.current=()=>false,uncertain:i=>i.originLatestMonoMs+=5000,
    inverted:i=>i.originLatestMonoMs-=500,invalid:i=>i.originEarliestMonoMs=NaN,
    hole:i=>i.parts.splice(-11,1),missing:i=>i.read=()=>undefined,
    mixed:i=>i.parts.at(-8).codecConfigId='new',oversized:i=>i.parts.at(-8).lengthBytes=4*1024*1024,
    thrown:i=>i.read=()=>{throw Error('private cache exception')},truncated:i=>i.read=()=>bytesFor(1),
  })){
    const r=await recording({change});
    try{assert.equal(r.posts.length,0,name);assert.ok(!r.attempts.includes('live'),name);
      assert.equal(r.ctl.stats().publicationReservations,0,name)}finally{r.ctl.stop()}
  }
  for(const opts of [{bothBad:true},{lostLead:10000},{onFault:h=>h.setTime(15001)},
      {onFault:h=>h.block(4057000,4058000)}]){
    const r=await recording(opts);
    try{assert.equal(r.posts.length,0);assert.ok(r.notices.every(note=>!note.includes('private')));assert.equal(r.ctl.stats().publicationReservations,0);
        assert.ok(r.attempts.length<=3)}finally{r.ctl.stop()}
  }
});

test('the alternative input is bounded and a change while checking it cannot leak a saved post',async()=>{
  for(const cause of ['stop','replace','abort','break','overlap','timeout','opt-out']){
    const r=await recording({hold:true});
    try{
      assert.equal(r.attempts.at(-1),'live',cause);assert.equal(r.posts.length,0);
      assert.ok(r.ctl.stats().retainedBytes<=6*1024*1024);
      await r.invalidate(cause);assert.equal(r.posts.length,0,cause);
      assert.equal(r.ctl.stats().publicationReservations,0);
    }finally{r.ctl.stop()}
  }
});

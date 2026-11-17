// Compatibility regressions retain the former short round; production-duration tests live in longer-moments.test.mjs.
import {readFile} from 'node:fs/promises';
const shortRound={name:'short-round-regressions',setup(b){b.onLoad({filter:/\/clip-policy\.ts$/},async args=>({contents:(await readFile(args.path,'utf8')).replace('MOMENT_DRAFT_MS = 30_000','MOMENT_DRAFT_MS = 10_000'),loader:'ts'}))}};
import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const bundle=await build({entryPoints:['src/clip-moments.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[shortRound]});const {createClipMoments}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const tick=()=>new Promise(r=>setImmediate(r));const defer=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
class Track extends EventTarget{constructor(kind){super();this.kind=kind;this.readyState='live'}stop(){this.readyState='ended'}}
class Stream extends EventTarget{constructor(tracks){super();this.tracks=tracks||[new Track('video'),new Track('audio')]}getTracks(){return this.tracks}getVideoTracks(){return this.tracks.filter(x=>x.kind==='video')}getAudioTracks(){return this.tracks.filter(x=>x.kind==='audio')}clone(){return new Stream()}}
globalThis.MediaStream=Stream;
const object=(kind,bytes=8)=>({kind,track:'muxed',sequence:kind==='init'?0:1,mediaStartMs:0,durationMs:kind==='init'?0:10000,mime:'video/mp4',codecConfigId:'test',bytes:new Uint8Array(bytes)});
function setup(extra={}){let time=1000000,ready=true,current=true,busy=false,used=0,count=0,timerId=0;const timers=new Map(),reports=[],published=[],sources=[],rounds=[],stream=new Stream();let publish=async(c,o,d,s)=>{published.push({caption:c,objects:o,duration:d,signal:s,at:time})};let create=async(_stream,options)=>{rounds.push(options);await options.onObject(object('init'));return {stop:async()=>{if(!options.signal.aborted)await options.onObject(object('media'))}}};
 const moments=createClipMoments({choose:async()=>stream.getTracks().every(t=>t.readyState==='live') ? stream : new Stream(),publisher:(s,o)=>create(s,o),publish:(...args)=>publish(...args),capacity:()=>({used,count,busy}),current:()=>current,ready:()=>ready,changed:s=>reports.push(s),sourceChanged:s=>sources.push(s),now:()=>({mono:time,wall:time}),setTimer:(fn,ms)=>{const id=++timerId;timers.set(id,{fn,at:time+ms});return id},clearTimer:id=>timers.delete(id),...extra});
 return {moments,stream,rounds,reports,published,sources,get time(){return time},set time(v){time=v},set ready(v){ready=v},set current(v){current=v},set busy(v){busy=v},set used(v){used=v},set count(v){count=v},set publish(v){publish=v},set create(v){create=v},async start(){moments.start();await tick();await tick()},async round(){time+=10000;moments.wake();await tick();await tick()},cue(id,text='Goal for Green United',offset=1000){const base=sources[0].startedAt;moments.observeTranscript({id,startMs:time-base-offset,endMs:time-base,text})},close(){moments.stop()}};
}
test('first video at ten seconds, then a short baseline each minute beyond twelve cards', async () => {
 const h=setup();try{
  h.used=32*1024*1024;h.count=64;await h.start();
  for(let i=0;i<720;i++){await h.round();assert(h.moments.stats().retainedBytes<=6*1024*1024);assert(h.moments.stats().publicationReservations<=6)}
  assert.equal(h.published.length,120);assert.equal(h.published[0].at,1010000);
  assert(h.published.every(x=>x.duration===10000));for(let i=1;i<h.published.length;i++)assert.equal(h.published[i].at-h.published[i-1].at,60000);
 }finally{h.close()}
});
test('a local audio cue selects an overlapping draft with honest bounded label',async()=>{const h=setup();try{await h.start();h.time+=5000;h.cue('one','Goal for Green United');h.time+=5000;h.moments.wake();await tick();await tick();assert.equal(h.published.length,1);assert.match(h.published[0].caption,/audio hint: goal/);assert(!h.published[0].caption.includes('Goal for Green United'));assert(h.published[0].caption.length<=120)}finally{h.close()}});
test('selected draft waits for reconnection and publishing stays single flight',async()=>{const h=setup();try{h.ready=false;await h.start();h.time+=5000;h.cue('one','penalty');h.time+=5000;h.moments.wake();await tick();await tick();assert.equal(h.published.length,0);h.ready=true;h.moments.wake();await tick();assert.equal(h.published.length,1);assert.match(h.published[0].caption,/audio hint: penalty/)}finally{h.close()}});
test('old, duplicate, future or unrelated transcript cannot select a draft', async () => {
  const h = setup();
  try {
    await h.start();
    await h.round();
    h.time += 5000;
    h.cue('same', 'unrelated');
    h.cue('same', 'Goal for Green United');
    h.moments.observeTranscript({id:'future', startMs:1, endMs:50000, text:'Goal for Green United'});
    h.moments.observeTranscript({id:'bad', startMs:10, endMs:9, text:'Goal for Green United'});
    h.time += 5000; h.moments.wake(); await tick(); await tick();
    assert.equal(h.published.length, 1);
    assert(!h.published[0].caption.includes('audio hint'));
  } finally { h.close(); }
});
test('Stop releases original and clone, and late capture permission is released',async()=>{const h=setup();const gate=defer(),old=new Stream();let clone;h.create=async(s,o)=>{clone=s;return {stop:async()=>{}}};try{await h.start();h.close();assert(h.stream.getTracks().every(t=>t.readyState==='ended'));assert(clone.getTracks().every(t=>t.readyState==='ended'))}finally{h.close()}const m=createClipMoments({choose:()=>gate.promise,publisher:async()=>({stop:async()=>{}}),publish:async()=>{},capacity:()=>({used:0,count:0,busy:false}),current:()=>true,ready:()=>true,changed(){}});m.start();m.stop();gate.resolve(old);await tick();assert(old.getTracks().every(t=>t.readyState==='ended'))});
test('uncooperative late publisher is stopped and restart waits for its settlement',async()=>{const h=setup(),gate=defer();let stopped=0;h.create=()=>gate.promise;h.moments.start();await tick();h.close();h.moments.start();assert.equal(h.moments.active,false);gate.resolve({stop:async()=>{stopped++}});await tick();await tick();assert.equal(stopped,1)});
test('frozen recording overrun releases capture and cannot publish',async()=>{const h=setup();try{await h.start();h.time+=12000;h.moments.wake();await tick();assert.equal(h.moments.active,false);assert.equal(h.published.length,0);assert(h.stream.getTracks().every(t=>t.readyState==='ended'))}finally{h.close()}});
test('aggregate local bytes cannot exceed six MiB and no oversized draft is published',async()=>{const h=setup();try{await h.start();await assert.rejects(h.rounds[0].onObject(object('media',6*1024*1024)),/memory/i);assert.equal(h.moments.active,false);assert.equal(h.published.length,0)}finally{h.close()}});
test('pending selections are capped at two while disconnected; no unselected drafts are sent',async()=>{const h=setup();try{h.ready=false;await h.start();for(let n=0;n<3;n++){h.time+=5000;h.cue('cue'+n,'red card');h.time+=5000;h.moments.wake();await tick();await tick();for(let i=0;i<5;i++)await h.round()}const s=h.moments.stats();assert.equal(s.pending,2);assert(s.drafts<=3);assert(s.retainedBytes<=6*1024*1024);assert.equal(h.published.length,0);h.ready=true;h.moments.wake();await tick();await tick();assert.equal(h.published.length,2);assert(h.published.every(x=>x.caption.includes('audio hint: red card')))}finally{h.close()}});
test('event clips replace periodic beats and cannot starve the long-run cadence',async()=>{
 const h=setup();try{await h.start();for(let n=0;n<360;n++){h.time+=5000;h.cue('cue'+n);h.time+=5000;h.moments.wake();await tick();await tick();assert(h.moments.stats().publicationReservations<=6)}
 assert(h.published.length>=60);assert(h.published.length<=62);for(let i=1;i<h.published.length;i++)assert(h.published[i].at-h.published[i-1].at<=70000);assert(h.moments.stats().pending<=2);
 }finally{h.close()}
});
test('a held publication occupies the single slot and Stop aborts it without starting another',async()=>{const h=setup(),gate=defer();try{let signal,calls=0;h.publish=(_c,_o,_d,s)=>{calls++;signal=s;return gate.promise};await h.start();h.time+=5000;h.cue('one');h.time+=5000;h.moments.wake();await tick();assert.equal(calls,1);assert(h.moments.stats().publishing);h.close();assert(signal.aborted);assert(h.moments.stats().retainedBytes>0);h.moments.start();assert.equal(h.moments.active,false);gate.resolve();await tick();assert.equal(h.moments.stats().retainedBytes,0)}finally{h.close()}});
test('transcript hints overlapping an earlier retained round work without repeating selection', async () => {
  const h = setup();
  try {
    await h.start(); await h.round(); await h.round();
    h.moments.observeTranscript({id:'late', startMs:18000, endMs:19000, text:'final whistle'});
    await tick();
    assert.equal(h.published.length, 2);
    assert(h.published[1].caption.includes('audio hint: final whistle'));
    h.moments.observeTranscript({id:'late', startMs:18000, endMs:19000, text:'Goal for Green United'});
    await tick(); assert.equal(h.published.length, 2);
  } finally { h.close(); }
});
test('only one unresolved capture picker is allowed and a late selection is released',async()=>{const gate=defer(),stream=new Stream();let chooses=0;const m=createClipMoments({choose:()=>{chooses++;return gate.promise},publisher:async()=>({stop:async()=>{}}),publish:async()=>{},capacity:()=>({used:0,count:0,busy:false}),current:()=>true,ready:()=>true,changed(){}});m.start();m.stop();m.start();assert.equal(chooses,1);assert(m.stats().picker);gate.resolve(stream);await tick();assert(stream.getTracks().every(x=>x.readyState==='ended'));assert.equal(m.stats().picker,false)});
test('hung finalization times out, stops capture and blocks new encoders until old stop settles',async()=>{const h=setup(),gate=defer();try{h.create=async(_s,o)=>{h.rounds.push(o);await o.onObject(object('init'));return {stop:()=>gate.promise}};await h.start();h.time+=10000;h.moments.wake();await tick();assert(h.moments.stats().publisherPending);h.time+=15000;h.moments.wake();assert.equal(h.moments.active,false);assert(h.stream.getTracks().every(x=>x.readyState==='ended'));h.moments.start();assert.equal(h.moments.active,false);gate.resolve();await tick();assert.equal(h.moments.stats().publisherPending,false)}finally{h.close()}});
test('cooldown drops a second early audio cue without falsely publishing it',async()=>{const h=setup();try{await h.start();h.time+=5000;h.cue('a','Goal for Green United');h.time+=5000;h.moments.wake();await tick();await tick();h.time+=5000;h.cue('b','penalty');h.time+=5000;h.moments.wake();await tick();await tick();assert.equal(h.published.length,1);assert.equal(h.moments.stats().pending,0)}finally{h.close()}});
test('expired owner is stopped immediately by an encoder callback without a timer wake',async()=>{const h=setup();try{let clone;h.create=async(s,o)=>{clone=s;h.rounds.push(o);await o.onObject(object('init'));return {stop:async()=>{}}};await h.start();h.current=false;await assert.rejects(h.rounds[0].onObject(object('media')),/cancelled/i);assert.equal(h.moments.active,false);assert(h.stream.getTracks().every(t=>t.readyState==='ended'));assert(clone.getTracks().every(t=>t.readyState==='ended'));assert.equal(h.published.length,0)}finally{h.close()}});
test('expired owner is stopped when held publisher creation resolves without a wake',async()=>{const h=setup(),gate=defer();let clone,stopped=0;try{h.create=s=>{clone=s;return gate.promise};h.moments.start();await tick();h.current=false;gate.resolve({stop:async()=>{stopped++}});await tick();await tick();assert.equal(h.moments.active,false);assert(h.stream.getTracks().every(t=>t.readyState==='ended'));assert(clone.getTracks().every(t=>t.readyState==='ended'));assert.equal(stopped,1);assert.equal(h.published.length,0)}finally{h.close()}});
test('late callback belonging to an old run cannot stop a replacement run',async()=>{let current=true,options=[],streams=[];const m=createClipMoments({choose:async()=>{const s=new Stream();streams.push(s);return s},publisher:async(_s,o)=>{options.push(o);return {stop:async()=>{}}},publish:async()=>{},capacity:()=>({used:0,count:0,busy:false}),current:()=>current,ready:()=>true,changed(){}});try{m.start();await tick();m.stop();await tick();m.start();await tick();assert.equal(m.active,true);current=false;await assert.rejects(options[0].onObject(object('media')),/cancelled/i);assert.equal(m.active,true);assert(streams[1].getTracks().every(t=>t.readyState==='live'));await assert.rejects(options[1].onObject(object('media')),/cancelled/i);assert.equal(m.active,false);assert(streams[1].getTracks().every(t=>t.readyState==='ended'))}finally{m.stop()}});
test('expired owner is released on late publication settlement without a timer wake',async()=>{const h=setup(),gate=defer();try{let calls=0;h.publish=()=>{calls++;return gate.promise};await h.start();h.time+=5000;h.cue('one');h.time+=5000;h.moments.wake();await tick();assert.equal(calls,1);h.current=false;gate.resolve();await tick();await tick();assert.equal(h.moments.active,false);assert(h.stream.getTracks().every(t=>t.readyState==='ended'));assert.equal(calls,1)}finally{h.close()}});
test('cue selects the prior draft when its overlap dominates the new active round', async () => {
  const h = setup();
  try {
    await h.start(); await h.round(); await h.round(); h.time += 1000;
    h.moments.observeTranscript({id:'boundary',startMs:11000,endMs:20300,text:'Goal for Green United'});
    await tick(); assert.equal(h.published.length,2);
    assert(h.published[1].caption.includes(new Date(h.sources[0].startedAt+10000).toISOString().replace('.000Z','Z')));
    assert(h.published[1].caption.includes('audio hint: goal'));
  } finally { h.close(); }
});
test('a cue that only touches a recording boundary does not select either round', async () => {
  const h=setup(); try { await h.start(); await h.round(); await h.round();
    h.moments.observeTranscript({id:'touch',startMs:20000,endMs:20001,text:'Goal for Green United'});
    await h.round(); assert.equal(h.published.length,1);
  } finally { h.close(); }
});
test('equal overlap selects the newest recording', async () => {
  const h=setup(); try { await h.start(); await h.round(); await h.round(); h.time+=1000;
    h.moments.observeTranscript({id:'tie',startMs:19500,endMs:20500,text:'Goal for Green United'});
    await tick(); assert.equal(h.published.length,1);
    h.time+=9000; h.moments.wake(); await tick(); await tick();
    assert.equal(h.published.length,2);
    assert(h.published[1].caption.includes(new Date(h.sources[0].startedAt+20000).toISOString().replace('.000Z','Z')));
  } finally { h.close(); }
});
test('cue overlapping a finishing round is retained while publisher stop is held',async()=>{const h=setup(),gate=defer();try{h.create=async(_s,o)=>{h.rounds.push(o);await o.onObject(object('init'));return {stop:async()=>{await gate.promise;if(!o.signal.aborted)await o.onObject(object('media'))}}};await h.start();h.time+=10000;h.moments.wake();await tick();h.time+=1000;h.moments.observeTranscript({id:'held',startMs:8500,endMs:9500,text:'penalty'});gate.resolve();await tick();await tick();assert.equal(h.published.length,1);assert(h.published[0].caption.includes('audio hint: penalty'))}finally{h.close()}});

test('recap allows intro baseline and leaves event cooldown free for the later goal', async () => {
  const h=setup(); try {
    await h.start(); h.time+=9000;
    const recap='Green United and Blue City are level at one goal each';
    assert(/\bgoal\b/i.test(recap), 'the old broad goal regex would classify this recap');
    h.moments.observeTranscript({id:'recap',startMs:0,endMs:9000,text:recap});
    h.time+=1000; h.moments.wake(); await tick(); await tick();
    assert.equal(h.published.length,1); assert(!h.published[0].caption.includes('audio hint'));
    await h.round(); h.time+=6000;
    h.moments.observeTranscript({id:'event',startMs:24000,endMs:26000,text:'Goal for Green United!'});
    h.time+=4000; h.moments.wake(); await tick(); await tick();
    assert.equal(h.published.length,2); assert.match(h.published[1].caption,/audio hint: goal/);
    assert(h.published[1].caption.includes(new Date(h.sources[0].startedAt+20000).toISOString().replace('.000Z','Z')));
    assert.equal(h.moments.stats().publicationReservations,2);
  } finally { h.close(); }
});

test('native score announcement selects its overlapping draft after recap without claiming a goal', async () => {
  const h=setup(); try { await h.start(); h.time+=5500;
    h.moments.observeTranscript({id:'recap',startMs:300,endMs:5500,text:'Green United and Blue City are level at one goal each'});
    h.time+=4500; h.moments.wake(); await tick(); await tick();
    assert.equal(h.moments.stats().publicationReservations,1); await h.round(); h.time+=8900;
    h.moments.observeTranscript({id:'score',startMs:20300,endMs:28900,text:'Gulfo Green United, Green United now let Blue City by two goals to one.'});
    h.time+=1100; h.moments.wake(); await tick(); await tick();
    assert.equal(h.published.length,2); assert.match(h.published[1].caption,/audio hint: score/);
    assert(h.published[1].caption.includes(new Date(h.sources[0].startedAt+20000).toISOString().replace('.000Z','Z')));
  } finally { h.close(); }
});

test('goal and final whistle hints take priority over a score report',async()=>{for(const [text,label] of [['Goal for Green! Green now lead Blue by 2 goals to 1','goal'],['Final whistle. Green now lead Blue by 2 goals to 1','final whistle']]){const h=setup();try{await h.start();h.time+=5000;h.cue('priority',text);h.time+=5000;h.moments.wake();await tick();await tick();assert.equal(h.published.length,1);assert(h.published[0].caption.includes('audio hint: '+label))}finally{h.close()}}});


test('first baseline waits through disconnect and is published once on reconnect', async () => {
  const h = setup();
  try {
    h.ready = false;
    await h.start(); await h.round();
    assert.equal(h.published.length, 0);
    assert.equal(h.moments.stats().pending, 1);
    await h.round();
    h.ready = true; h.moments.wake(); await tick(); await tick();
    assert.equal(h.published.length, 1);
    assert(!h.published[0].caption.includes('audio hint'));
  } finally { h.close(); }
});

test('six publication reservations persist across stop and restart',async()=>{
 const h=setup();try{for(let i=0;i<7;i++){await h.start();await h.round();if(i<6){h.close();await tick()}}
 assert.equal(h.published.length,6);assert.equal(h.moments.stats().pending,1);assert.equal(h.moments.stats().publicationReservations,6);assert(h.moments.stats().retainedBytes<=6*1024*1024);
 }finally{h.close()}
});
test('cancelling capture before the first draft cannot publish', async () => {
  const h = setup();
  await h.start(); h.time += 5000; h.close();
  h.time += 10000; h.moments.wake(); await tick();
  assert.equal(h.published.length, 0);
  assert(h.stream.getTracks().every(track => track.readyState === 'ended'));
});
test('split score report selects a legacy draft with a fallible score label',async()=>{const h=setup();try{await h.start();await h.round();await h.round();h.time+=8000;h.moments.observeTranscript({id:'split-a',startMs:17200,endMs:27200,text:'Gulfo Green United. Green United now led blue.'});h.time+=2000;h.moments.wake();await tick();await tick();h.time+=8000;h.moments.observeTranscript({id:'split-b',startMs:27200,endMs:37100,text:'city by two goals to one. The referee has stopped'});h.time+=2000;h.moments.wake();await tick();await tick();assert.equal(h.published.filter(p=>p.caption.includes('audio hint: score')).length,1)}finally{h.close()}});
test('transcript reset prevents pairing across transcription generations',async()=>{const h=setup();try{await h.start();h.time+=2000;h.moments.observeTranscript({id:'a',startMs:0,endMs:1000,text:'Green now led blue.'});h.moments.resetTranscriptContext();h.moments.observeTranscript({id:'b',startMs:1000,endMs:2000,text:'city by two goals to one.'});h.time+=8000;h.moments.wake();await tick();await tick();assert(!h.published.some(p=>p.caption.includes('audio hint: score')))}finally{h.close()}});
test('historical ASR qualifier split cannot select a legacy score cue',async()=>{const h=setup();try{await h.start();for(let i=0;i<5;i++)await h.round();h.time+=1000;h.moments.observeTranscript({id:'history-a',startMs:48176,endMs:50176,text:'earlier, the commentator said, "Go'});h.time+=4000;h.moments.observeTranscript({id:'history-b',startMs:50176,endMs:54096,text:'Also Green United, Green United now led by two goals to one.'});h.time+=5000;h.moments.wake();await tick();await tick();assert(!h.published.some(p=>p.caption.includes('audio hint: score')))}finally{h.close()}});
test('three adjacent historical fragments cannot manufacture legacy score hint',async()=>{const h=setup();try{await h.start();for(let i=0;i<5;i++)await h.round();h.time+=1000;h.moments.observeTranscript({id:'a',startMs:48176,endMs:50176,text:'earlier, the commentator said, "Go'});h.moments.observeTranscript({id:'b',startMs:50176,endMs:51000,text:'the commentator continued'});h.time+=4000;h.moments.observeTranscript({id:'c',startMs:51000,endMs:54096,text:'Green United now led by two goals to one.'});h.time+=5000;h.moments.wake();await tick();await tick();assert(!h.published.some(p=>p.caption.includes('audio hint: score')))}finally{h.close()}});
test('hypothetical qualifier blocks legacy replay-shaped goal hint',async()=>{const h=setup();try{await h.start();h.time+=2000;h.moments.observeTranscript({id:'if',startMs:0,endMs:1000,text:'If'});h.moments.observeTranscript({id:'replay',startMs:1000,endMs:2000,text:'Goal for United in this replay'});h.time+=8000;h.moments.wake();await tick();await tick();assert(!h.published.some(p=>p.caption.includes('audio hint: goal')))}finally{h.close()}});
test('fallback sound surge selects its overlapping draft and rejects stale or invalid times',async()=>{
 const h=setup();try{await h.start();await h.round();const base=h.sources[0].startedAt;h.time+=5000;assert.equal(h.moments.observeExcitement(h.time-base-3000,h.time-base-1000),true);h.time+=5000;h.moments.wake();await tick();await tick();assert(h.published.some(p=>p.caption.includes('audio hint: excitement')));h.time+=40000;assert.equal(h.moments.observeExcitement(0,1000),false);assert.equal(h.moments.observeExcitement(NaN,10),false)}finally{h.close()}
});

test('sequential capture skips an ad-crossing draft and resumes on a clean draft',async()=>{
 const h=setup({pacing:{baselineMs:600000,openingHoldMs:0,firstBaselineMs:0,limit:4,windowMs:600000,blocked:(a,b)=>a<10000&&b>0}});try{await h.start();await h.round();assert.equal(h.published.length,0);await h.round();assert.equal(h.published.length,1)}finally{h.close()}
});
test('sequential draft publication currentness changes if late ad evidence overlaps it',async()=>{
 let blocked=false,current;const h=setup({pacing:{baselineMs:600000,openingHoldMs:0,firstBaselineMs:0,limit:4,windowMs:600000,blocked:(a,b)=>blocked&&a<10000&&b>0},publish:async(_caption,_objects,_duration,_signal,valid)=>{current=valid}});try{await h.start();await h.round();assert(current());blocked=true;assert.equal(current(),false)}finally{h.close()}
});

test('fallback drafts do not treat locations or goal kicks as scores; a later goal and a penalty award remain eligible',async()=>{
 for(const phrase of ['The ball travels into the penalty area.','The striker enters the penalty box.','The pass reaches the penalty spot.','The player stands at the penalty spot.','A goal kick for United.','A shot on goal is saved.']){
  const h=setup({pacing:{baselineMs:600000,openingHoldMs:120000,firstBaselineMs:600000,windowMs:600000,limit:4}});try{await h.start();h.time+=5000;h.cue('ordinary',phrase);h.time+=5000;h.moments.wake();await tick();await tick();assert.equal(h.published.length,0,phrase);h.time+=5000;h.cue('goal','Goal! The home team has scored.');h.time+=5000;h.moments.wake();await tick();await tick();assert.equal(h.published.length,1,phrase);assert.match(h.published[0].caption,/audio hint: goal/)}finally{h.close()}
 }
 const h=setup({pacing:{baselineMs:600000,openingHoldMs:120000,firstBaselineMs:600000,windowMs:600000,limit:4}});try{await h.start();h.time+=5000;h.cue('decision','The referee points to the spot.');h.time+=5000;h.moments.wake();await tick();await tick();assert.equal(h.published.length,1);assert.match(h.published[0].caption,/audio hint: penalty/)}finally{h.close()}
});

test('highlight fallback permits distinct penalty and goal while keeping low-priority reserve',async()=>{
 const pacing={baselineMs:600000,openingHoldMs:120000,firstBaselineMs:600000,windowMs:600000,limit:4,lowPriorityLimit:2},h=setup({pacing});try{
  await h.start();h.time+=5000;h.cue('penalty','Penalty awarded.');h.time+=5000;h.moments.wake();await tick();await tick();assert.equal(h.published.length,1);
  h.time+=5000;h.cue('goal','Goal! The home team has scored.');h.time+=5000;h.moments.wake();await tick();await tick();assert.equal(h.published.length,2,'a goal is not blocked by the old sixty-second event cooldown');assert.match(h.published[1].caption,/audio hint: goal/);
  assert.equal(h.moments.observeExcitement(19000,20000),false,'the reserved portion is no longer available to sound-only work');
 }finally{h.close()}
});

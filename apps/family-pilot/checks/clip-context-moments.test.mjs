// Compatibility regressions retain the former short round; production-duration tests live in longer-moments.test.mjs.
import {readFile} from 'node:fs/promises';
const shortRound={name:'short-round-regressions',setup(b){b.onLoad({filter:/\/clip-policy\.ts$/},async args=>({contents:(await readFile(args.path,'utf8')).replace('MOMENT_DRAFT_MS = 30_000','MOMENT_DRAFT_MS = 10_000'),loader:'ts'}))}};
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({stdin:{contents:"export * from './src/clip-context-moments'; export * from './src/clip-presentation'; export {requestProgrammeSpeech} from './src/programme-transcription'; export {HIGHLIGHT_PACING,RICHER_PACING,highlightPacing,createClipPublicationBudget} from './src/clip-policy'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,plugins:[shortRound]});
const {HIGHLIGHT_PACING,RICHER_PACING,highlightPacing,createClipPublicationBudget,createClipContextMoments,requestProgrammeSpeech,clipPresentation,clipSourceNote,clipContextNote,displayClipCaption,sourceNoteCaption}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
class Track extends EventTarget { constructor(kind){super();this.kind=kind;this.readyState='live'} stop(){this.readyState='ended'} }
class Stream extends EventTarget {
  constructor(tracks=[new Track('video'),new Track('audio')]){super();this.tracks=tracks;this.clones=[]}
  getTracks(){return this.tracks} getVideoTracks(){return this.tracks.filter(t=>t.kind==='video')}
  getAudioTracks(){return this.tracks.filter(t=>t.kind==='audio')} removeTrack(t){this.tracks=this.tracks.filter(x=>x!==t)}
  clone(){const child=new Stream(this.tracks.map(t=>new Track(t.kind)));this.clones.push(child);return child}
}
globalThis.MediaStream=Stream;
const tick=async()=>{for(let i=0;i<12;i++)await Promise.resolve()};
function harness(extra={}){
  let time=0, options, chooseCount=0;let master=new Stream();const publications=[],calls=[],sources=[];
  const base={track:'muxed',mime:'video/mp4; codecs="avc1.42001e, mp4a.40.2"',codecConfigId:'a'};
  const object=(sequence,size=32)=>({...base,kind:sequence?'media':'init',sequence,mediaStartMs:sequence?(sequence-1)*2000:0,durationMs:sequence?2000:0,bytes:new Uint8Array(size)});
  const deps={choose:()=>{chooseCount++;if(master.getTracks().some(t=>t.readyState!=='live'))master=new Stream();return Promise.resolve(master)},publisher:async(stream,o)=>{calls.push(stream);options=o;time+=extra.initDelay||0;await o.onObject(object(0));return {stop:async()=>{if(extra.fallbackMedia && calls.length>1)await o.onObject({...object(1),durationMs:10000})}}},
    publish:async(...args)=>{publications.push(args);return true},capacity:()=>({used:0,count:0,busy:false}),current:()=>true,ready:()=>true,sourceChanged:x=>sources.push(x),changed:()=>{},
    captureEarliest:()=>time,now:()=>({mono:time,wall:1_700_000_000_000+time}),setTimer:()=>1,clearTimer:()=>{},
    remux:async objects=>({objects:[...objects],durationMs:objects.at(-1).mediaStartMs+objects.at(-1).durationMs-objects[1].mediaStartMs,sourceStartMs:objects[1].mediaStartMs,sourceEndMs:objects.at(-1).mediaStartMs+objects.at(-1).durationMs}),...extra};
  const controller=createClipContextMoments(deps);
  return {controller,master,publications,calls,sources,object,get options(){return options},get chooseCount(){return chooseCount},setTime:n=>{time=n},
    async fragments(first,last,size=32){for(let i=first;i<=last;i++){time=i*2000;await options.onObject(object(i,size));await tick()}}};
}

// Real outer + legacy controllers and track events; only clocks and the encoder
// boundary are controlled. This exercises the production fallback stop cascade.
function fallbackHarness(){
 let mono=0,next=0,stopGate,failStop=false,ready=true,rejectPublish=false;const timers=new Map(),rounds=[],reports=[];
 const h=harness({captureEarliest:()=>undefined,now:()=>({mono,wall:1700000000000+mono}),changed:s=>reports.push(s),ready:()=>ready,
  setTimer:(fn,delay)=>{const id=++next;timers.set(id,{fn,at:mono+delay});return id},clearTimer:id=>timers.delete(id),
  publish:async(...args)=>{if(rejectPublish)throw Error('No receiver is ready');h.publications.push(args);return true},
  publisher:async(stream,o)=>{rounds.push({stream,options:o});await o.onObject(h.object(0));return {stop:async()=>{if(stopGate)await stopGate;if(failStop)throw Error('Transient finalization failure');if(!o.signal.aborted){await o.onObject({...h.object(1),durationMs:10000});o.onState('capture-ended','Expected round stop');o.onState('error','Late expected stop')}}}}
 });
 return {...h,rounds,reports,get chooseCount(){return h.chooseCount},setReady:v=>ready=v,setRejectPublish:v=>rejectPublish=v,setStopFailure:v=>failStop=v,holdStop:gate=>stopGate=gate,
  async start(){h.controller.start();await tick();await tick();assert.equal(rounds.length,1)},
  jump:ms=>{mono+=ms},
  async advance(ms){await tick();await tick();const target=mono+ms;let steps=0;for(;;){const due=[...timers].filter(([,t])=>t.at<=target).sort((a,b)=>a[1].at-b[1].at)[0];if(!due)break;assert(++steps<2000,'timer loop');mono=Math.max(mono,due[1].at);timers.delete(due[0]);due[1].fn();await tick();await tick()}mono=target;await tick();await tick()},
  fault(state='error'){rounds.at(-1).options.onState(state,'Transient child failure')},timerCount:()=>timers.size};
}

test('one gesture and one continuous publisher; first baseline after ten seconds',async()=>{
  const h=harness();h.controller.start();assert.equal(h.chooseCount,1);await tick();await h.fragments(1,4);assert.equal(h.publications.length,0);
  await h.fragments(5,5);await tick();assert.equal(h.publications.length,1);assert.equal(h.calls.length,1);assert.equal(h.publications[0][4].sourceStartMs,0);h.controller.stop();assert(h.master.getTracks().every(t=>t.readyState==='ended'));
});
test('cue waits for post-context and spans fragment boundaries',async()=>{
  const h=harness();h.controller.start();await tick();await h.fragments(1,13);h.setTime(26000);h.controller.observeTranscript({id:'a',startMs:23800,endMs:24200,text:'Goal for United!'});await tick();assert.equal(h.publications.length,1);
  await h.fragments(14,19);assert.equal(h.publications.length,1);await h.fragments(20,20);await tick();assert.equal(h.publications.length,2);const ctx=h.publications[1][4];assert.equal(ctx.hint,'goal');assert.equal(ctx.coverage,'complete');assert(ctx.sourceStartMs<=8800&&ctx.sourceEndMs>=39200);h.controller.stop();
});
test('native goal announcement selects a bounded clip from its source recording',async()=>{
  let recording;const h=harness({recordingStarted:r=>recording=r.recordingId});h.controller.start();await tick();await h.fragments(1,13);
  h.controller.observeTranscript({id:'native-goal',startMs:23800,endMs:24200,text:'Goal, the red team scored again. After the owner left, the red team scored a fresh goal, the ball is in the net.'});
  await h.fragments(14,20);await tick();const selected=h.publications.filter(p=>p[4]?.hint==='goal');assert.equal(selected.length,1);
  const context=selected[0][4];assert.equal(context.recordingId,recording);assert.equal(context.cueMediaStartMs,23800);assert.equal(context.cueMediaEndMs,24200);assert(context.sourceStartMs<=23800&&context.sourceEndMs>=24200);assert(selected[0][2]<=40000);h.controller.stop();
});
test('missing context is not joined and partial post wait eventually resolves',async()=>{
  const h=harness();h.controller.start();await tick();await h.fragments(1,7);h.controller.observeTranscript({id:'a',startMs:12000,endMs:13000,text:'Goal for United!'});await h.fragments(8,9);h.setTime(30000);h.controller.wake();await tick();assert.equal(h.publications.at(-1)[4].coverage,'partial');h.controller.stop();
  const g=harness();g.controller.start();await tick();await g.fragments(1,4);await g.fragments(6,8);g.controller.observeTranscript({id:'b',startMs:7000,endMs:11000,text:'Goal for United!'});g.setTime(31000);g.controller.wake();await tick();assert(!g.publications.some(p=>p[4]?.hint==='goal'));g.controller.stop();
});
test('stop blocks late export publication and restart until export settles',async()=>{
  let finish;const h=harness({remux:()=>new Promise(resolve=>{finish=resolve})});h.controller.start();await tick();await h.fragments(1,5);assert(finish);h.controller.stop();h.controller.start();assert.equal(h.chooseCount,1);
  finish({objects:[h.object(0),h.object(1)],durationMs:2000,sourceStartMs:0,sourceEndMs:2000});await tick();assert.equal(h.publications.length,0);h.controller.start();assert.equal(h.chooseCount,2);await tick();h.controller.stop();
});

test('pressure evicts old fragments without stopping capture',async()=>{
  const h=harness();h.controller.start();await tick();await h.fragments(1,9,900000);
  assert(h.controller.active);assert(h.controller.stats().retainedBytes<=6*1024*1024);h.controller.stop();
});

test('fallback uses the same master and rebinds without an undefined transition',async()=>{
  let rejectExport;const h=harness({remux:()=>new Promise((_,reject)=>{rejectExport=reject})});
  h.controller.start();await tick();await h.fragments(1,5);rejectExport(Error('unsupported format'));await tick();await tick();
  assert.equal(h.chooseCount,1);assert.equal(h.calls.length,2);assert.notEqual(h.calls[0],h.calls[1]);
  assert(h.master.getTracks().every(t=>t.readyState==='live'));
  assert(h.sources.every(Boolean));h.controller.stop();assert.equal(h.sources.at(-1),undefined);
});

test('attempt cap covers distinct cues and survives a restart',async()=>{
  const h=harness();h.controller.start();await tick();await h.fragments(1,15);
  for(let i=0;i<6;i++){
    if(i)await h.fragments(16+(i-1)*2,17+(i-1)*2);
    const current=30000+i*4000;
    h.setTime(current);h.controller.observeTranscript({id:`goal-${i}`,startMs:current-15000,endMs:current-14000,text:'Goal for United!'});await tick();
  }
  assert.equal(h.publications.length,6);assert.equal(h.controller.stats().publicationReservations,6);
  h.controller.stop();await tick();h.controller.start();await tick();await h.fragments(1,5);await tick();
  assert.equal(h.publications.length,6);assert.equal(h.controller.stats().publicationReservations,6);h.controller.stop();
});

test('backward clocks never release the rolling attempt reservation early',async()=>{
  const h=harness();h.controller.start();await tick();await h.fragments(1,5);assert.equal(h.controller.stats().publicationReservations,1);
  h.setTime(-1000);assert.equal(h.controller.stats().publicationReservations,1);h.controller.stop();
});

test('stop blocks restart until an uncooperative publication settles',async()=>{
  let finish;const h=harness({publish:()=>new Promise(resolve=>{finish=resolve})});
  h.controller.start();await tick();await h.fragments(1,5);assert(finish);h.controller.stop();
  h.controller.start();assert.equal(h.chooseCount,1);finish();await tick();h.controller.start();assert.equal(h.chooseCount,2);await tick();h.controller.stop();
});

test('fallback child failure recovers without releasing the selected original',async()=>{
 const h=fallbackHarness();await h.start();h.fault();await h.advance(100);
 assert.equal(h.rounds.length,2);assert.equal(h.chooseCount,1);assert(h.controller.active);assert(h.master.getTracks().every(t=>t.readyState==='live'));assert(h.sources.every(Boolean));h.controller.stop();assert(h.master.getTracks().every(t=>t.readyState==='ended'));
});

test('a real fallback clone-ended event recovers while original audio and picture remain live',async()=>{
 const h=fallbackHarness();await h.start();const clone=h.master.clones.at(-1).getAudioTracks()[0];clone.stop();clone.dispatchEvent(new Event('ended'));await h.advance(100);
 assert.equal(h.rounds.length,2);assert.equal(h.chooseCount,1);assert(h.master.getTracks().every(t=>t.readyState==='live'));h.controller.stop();
});
test('normal round stopping ignores expected and late encoder end callbacks, even with no ready peers',async()=>{
 const h=fallbackHarness();h.setReady(false);await h.start();const old=h.rounds[0].options;await h.advance(10000);
 assert.equal(h.rounds.length,2);assert(h.controller.active);assert.equal(h.controller.stats().pending,1);assert(h.master.getTracks().every(t=>t.readyState==='live'));
 old.onState('capture-ended','late old round');old.onState('error','late old round');await h.advance(100);assert.equal(h.rounds.length,2);h.controller.stop();
});
test('publication failure only reports failure and does not stop or replace live capture',async()=>{
 const h=fallbackHarness();h.setRejectPublish(true);await h.start();await h.advance(10000);
 assert(h.reports.includes('The selected moment could not be shared.'));assert.equal(h.rounds.length,2);assert(h.master.getTracks().every(t=>t.readyState==='live'));assert(h.controller.active);h.controller.stop();
});
test('finalization rejection and recording overrun both recover the fallback from the original selection',async()=>{
 const failed=fallbackHarness();await failed.start();failed.setStopFailure(true);await failed.advance(10000);failed.setStopFailure(false);await failed.advance(100);assert.equal(failed.rounds.length,2);assert(failed.master.getTracks().every(t=>t.readyState==='live'));failed.controller.stop();
 const overrun=fallbackHarness();await overrun.start();overrun.jump(12000);overrun.controller.wake();await overrun.advance(100);assert.equal(overrun.rounds.length,2);assert(overrun.master.getTracks().every(t=>t.readyState==='live'));overrun.controller.stop();
});
test('automatic fallback recovery is capped, retains originals and resumes once after the cooldown',async()=>{
 const h=fallbackHarness();await h.start();for(let i=0;i<4;i++){h.fault();await h.advance(100)}
 assert.equal(h.rounds.length,4,'at most three automatic replacements');assert(h.reports.some(s=>s.includes('paused after repeated failures')));assert(h.controller.active);assert(h.master.getTracks().every(t=>t.readyState==='live'));
 await h.advance(59999);assert.equal(h.rounds.length,4,'no fast retry loop during cooldown');await h.advance(1);assert.equal(h.rounds.length,5,'a new child starts after cooldown');assert.equal(h.sources.length,1,'ASR is not restarted');h.controller.stop();assert(h.master.getTracks().every(t=>t.readyState==='ended'));assert.equal(h.timerCount(),0);assert.equal(h.sources.filter(s=>!s).length,1);
});
test('held child cleanup polls slowly, then resumes after late settlement without overlapping encoders',async()=>{
 let finish;const h=fallbackHarness();await h.start();h.holdStop(new Promise(resolve=>finish=resolve));h.fault();await h.advance(15100);
 assert.equal(h.rounds.length,1);assert(h.reports.some(s=>s.includes('cleanup is still pending')));assert(h.master.getTracks().every(t=>t.readyState==='live'));await h.advance(60000);assert.equal(h.rounds.length,1);assert.equal(h.timerCount(),1,'only the slow cleanup poll remains');finish();await tick();await h.advance(59999);assert.equal(h.rounds.length,1);await h.advance(1);assert.equal(h.rounds.length,2);assert.equal(h.sources.length,1);h.controller.stop();
});
test('suspension cancels a fallback cooldown and only authorised resume can restart recording',async()=>{
 const h=fallbackHarness();await h.start();for(let i=0;i<4;i++){h.fault();await h.advance(100)}
 assert.equal(await h.controller.suspendRecording(),true);await h.advance(120000);assert.equal(h.rounds.length,4);assert.equal(h.timerCount(),0);assert(h.master.getTracks().every(t=>t.readyState==='live'));assert.equal(await h.controller.resumeRecording(()=>false),false);assert.equal(h.rounds.length,4);assert.equal(await h.controller.resumeRecording(()=>true),true);await tick();await tick();assert.equal(h.rounds.length,5);assert.equal(h.sources.length,1);h.controller.stop();
});
test('fallback replacements retain original ASR track, signal and epoch while cue times rebase to the new child',async()=>{
 const h=fallbackHarness();await h.start();const original=h.sources[0];assert.equal(original.track,h.master.getAudioTracks()[0]);h.jump(50000);h.fault();await h.advance(100);assert.equal(h.rounds.length,2);assert.equal(h.sources.length,1);assert.equal(original.signal.aborted,false);
 h.jump(2000);h.controller.observeTranscript({id:'after-recovery',startMs:51100,endMs:52100,text:'A penalty is awarded.'});await h.advance(8000);assert(h.publications.some(p=>p[0].includes('audio hint: penalty')),'original-epoch cue selects the current child round');assert.equal(h.sources.length,1);assert.equal(original.startedAt,0);h.controller.stop();assert.equal(original.signal.aborted,true);assert.equal(h.sources.filter(s=>!s).length,1);
});
test('explicit Stop cancels delayed recovery and late callbacks cannot affect a replacement selection',async()=>{
 const h=fallbackHarness();await h.start();const old=h.rounds[0].options;h.fault();h.controller.stop();await h.advance(1000);assert.equal(h.rounds.length,1);assert(h.master.getTracks().every(t=>t.readyState==='ended'));assert.equal(h.timerCount(),0);
 h.controller.start();await tick();await tick();assert.equal(h.rounds.length,2);old.onState('capture-ended','late old child');await h.advance(100);assert(h.controller.active);assert.equal(h.rounds.length,2);h.controller.stop();
});
test('native original picture end wins over a pending fallback recovery',async()=>{
 const h=fallbackHarness();await h.start();h.fault();const video=h.master.getVideoTracks()[0];video.stop();video.dispatchEvent(new Event('ended'));await h.advance(1000);assert.equal(h.controller.active,false);assert.equal(h.rounds.length,1);assert(h.master.getTracks().every(t=>t.readyState==='ended'));assert.equal(h.sources.at(-1),undefined);assert.equal(h.timerCount(),0);
});

test('fallback waits for cancelled export to settle, preserving retained accounting',async()=>{
  let finish,exportSignal;const h=harness({remux:(_objects,signal)=>{exportSignal=signal;return new Promise(resolve=>{finish=resolve})}});
  h.controller.start();await tick();await h.fragments(1,5);assert(finish);
  const continuous=h.options;continuous.onState('error','Capture failed');await tick();
  assert.equal(exportSignal.aborted,true);assert.equal(h.calls.length,1);assert(h.controller.stats().retainedBytes>0);
  finish({objects:[h.object(0),h.object(1)],durationMs:2000,sourceStartMs:0,sourceEndMs:2000});
  await tick();await tick();assert.equal(h.publications.length,0);assert.equal(h.calls.length,2);
  h.controller.stop();
});

test('stopping during delayed fallback retains work and prevents late restart',async()=>{
  let finish;const h=harness({remux:()=>new Promise(resolve=>{finish=resolve})});
  h.controller.start();await tick();await h.fragments(1,5);h.options.onState('error','Capture failed');await tick();
  h.controller.stop();assert(h.controller.stats().retainedBytes>0);h.controller.start();assert.equal(h.chooseCount,1);
  finish({objects:[h.object(0),h.object(1)],durationMs:2000,sourceStartMs:0,sourceEndMs:2000});await tick();await tick();
  assert.equal(h.calls.length,1);assert.equal(h.publications.length,0);assert.equal(h.controller.stats().retainedBytes,0);
  h.controller.start();assert.equal(h.chooseCount,2);await tick();h.controller.stop();
});

test('fallback waits for a publication already in flight',async()=>{
  let finish;const h=harness({publish:()=>new Promise(resolve=>{finish=resolve})});
  h.controller.start();await tick();await h.fragments(1,5);assert(finish);
  h.options.onState('error','Capture failed');await tick();assert.equal(h.calls.length,1);
  finish();await tick();await tick();assert.equal(h.calls.length,2);h.controller.stop();
});

test('legacy retained bytes remain visible while its stopped publication settles',async()=>{
  let finish;const h=harness({remux:async()=>{throw Error('unsupported')},publish:()=>new Promise(resolve=>{finish=resolve})});
  h.controller.start();await tick();await h.fragments(1,5);await tick();await tick();assert.equal(h.calls.length,2);
  for(let i=1;i<=5;i++)await h.options.onObject(h.object(i));
  h.setTime(20000);h.controller.wake();await tick();assert(finish);assert(h.controller.stats().retainedBytes>0);
  h.controller.stop();assert(h.controller.stats().retainedBytes>0);h.controller.start();assert.equal(h.chooseCount,1);
  finish();await tick();assert.equal(h.controller.stats().retainedBytes,0);h.controller.start();assert.equal(h.chooseCount,2);await tick();h.controller.stop();
});

test('rejects remuxed duration beyond forty seconds even when selected metadata is shorter',async()=>{
  const h=harness({remux:async objects=>({objects:[...objects],durationMs:40001,sourceStartMs:0,sourceEndMs:40001})});
  h.controller.start();await tick();await h.fragments(1,5);await tick();await tick();
  assert.equal(h.publications.length,0);assert.equal(h.calls.length,2);h.controller.stop();
});

test('rejects remuxed output over the context payload limit',async()=>{
  const h=harness({remux:async objects=>({objects:[objects[0],{...objects[1],bytes:new Uint8Array(3*1024*1024)}],durationMs:10000,sourceStartMs:0,sourceEndMs:10000})});
  h.controller.start();await tick();await h.fragments(1,5);await tick();await tick();
  assert.equal(h.publications.length,0);assert.equal(h.calls.length,2);h.controller.stop();
});

test('partial context is clearly labelled in the shared caption',async()=>{
  const h=harness();h.controller.start();await tick();await h.fragments(1,7);
  h.controller.observeTranscript({id:'partial',startMs:12000,endMs:13000,text:'Goal for United!'});
  await h.fragments(8,9);h.setTime(30000);h.controller.wake();await tick();
  assert.equal(h.publications.at(-1)[4].coverage,'partial');assert.match(h.publications.at(-1)[0],/partial context/);
  h.controller.stop();
});


test('caption approximates the selected source start, not the later queue time',async()=>{
  const h=harness({initDelay:2000});h.controller.start();await tick();await h.fragments(1,20);
  h.setTime(40000);h.controller.observeTranscript({id:'delayed',startMs:28000,endMs:29000,text:'Goal for United!'});await h.fragments(21,23);await tick();
  const publication=h.publications.find(p=>p[4]?.hint==='goal'),context=publication[4];assert(context.sourceStartMs>0);
  const expected=new Date(1_700_000_000_000+1000+context.sourceStartMs).toISOString().replace('.000Z','Z');
  assert(publication[0].includes(`about ${expected}`));
  assert(!publication[0].includes(new Date(1_700_000_000_000+46000).toISOString().replace('.000Z','Z')));
  h.controller.stop();
});
test('adjacent split score hint covers both source intervals once',async()=>{
 const h=harness();h.controller.start();await tick();await h.fragments(1,14);h.setTime(28000);
 h.controller.observeTranscript({id:'split-a',startMs:17200,endMs:27200,text:'Gulfo Green United. Green United now led blue.'});
 await h.fragments(15,19);h.setTime(38000);h.controller.observeTranscript({id:'split-b',startMs:27200,endMs:37100,text:'city by two goals to one. The referee has stopped'});
 await h.fragments(20,27);await tick();const scores=h.publications.filter(p=>p[4]?.hint==='score');assert.equal(scores.length,1);assert.equal(scores[0][4].cueMediaStartMs,17200);assert.equal(scores[0][4].cueMediaEndMs,37100);
 h.controller.observeTranscript({id:'split-b',startMs:27200,endMs:37100,text:'city by two goals to one. The referee has stopped'});await tick();assert.equal(h.publications.filter(p=>p[4]?.hint==='score').length,1);h.controller.stop();
});
test('transcript reset clears the previous entry in continuous and active fallback modes',async()=>{
 for(const fallback of [false,true]){
  let rejectExport;const h=harness(fallback?{remux:()=>new Promise((_,reject)=>{rejectExport=reject}),fallbackMedia:true}:{});
  h.controller.start();await tick();await h.fragments(1,5);if(fallback){rejectExport(Error('unsupported'));await tick();await tick()}
  const origin=fallback?10000:0;h.setTime(origin+2000);h.controller.observeTranscript({id:'a',startMs:0,endMs:1000,text:'Green now led blue.'});h.controller.resetTranscriptContext();h.controller.observeTranscript({id:'b',startMs:1000,endMs:2000,text:'city by two goals to one.'});
  if(fallback){h.setTime(origin+10000);h.controller.wake();await tick();await tick()}else{await h.fragments(6,13)}
  assert(!h.publications.some(p=>p[4]?.hint==='score'||String(p[0]).includes('audio hint: score')),String(fallback));h.controller.stop();
 }
});
test('a save can pair with a shot only before a transcript reset, in either recording mode', async()=>{
  for(const fallback of [false,true]){
    for(const reset of [false,true]){
      let rejectExport;
      const h=harness({
        chanceCues:()=>true,
        ...(fallback?{remux:()=>new Promise((_,reject)=>{rejectExport=reject}),fallbackMedia:true}:{}),
      });
      try{
        h.controller.start();
        await tick();
        await h.fragments(1,5);
        if(fallback){
          rejectExport(Error('unsupported'));
          await tick();
          await tick();
          assert.equal(h.calls.length,2,'a fallback publisher is active');
        }else{
          await h.fragments(6,7);
        }
        h.setTime(14_000);
        h.controller.observeTranscript({id:'shot',startMs:11_000,endMs:12_000,text:'Marwick lines up the shot from distance'});
        if(reset)h.controller.resetTranscriptContext();
        h.controller.observeTranscript({id:'save',startMs:12_500,endMs:14_000,text:'gathers it comfortably.'});
        if(fallback){
          h.setTime(20_000);
          h.controller.wake();
          await tick();
          await tick();
        }else{
          await h.fragments(8,16);
        }
        assert.equal(h.publications.some(p=>p[4]?.hint==='chance'||p[0].includes('audio hint: chance')), !reset,
          (fallback?'fallback recording':'continuous recording')+(reset?' after a reset':' in the same transcript'));
      }finally{h.controller.stop()}
    }
  }
});
for (const text of [
  'The keeper parries the shot.',
  'Ainsley looking to get there, and Clarke and the goalkeeper combining well.',
  'She is still going, across the box, and Rathbone can’t quite turn it home.',
]) test(`hosted words can select a chance clip from their audio window: ${text}`,async()=>{
  const h=harness({chanceCues:()=>true});
  const endpoint={available:true,url:'https://ai.example.org/api/transcription',maxDurationMs:15000};
  const recognise=requestProgrammeSpeech(endpoint,{roomId:'room',sourceKey:'source',token:'host'},()=>'fixture',
    async()=>Response.json({requestId:'fixture',text,model:'gpt-transcribe'}));
  const abort=new AbortController();
  try{
    h.controller.start();await tick();await h.fragments(1,8);
    const result=await recognise(new Float32Array(64_000),abort.signal);
    assert.equal(result.timing,'window');
    const segment=result.segments[0],startMs=12_000;
    h.controller.observeTranscript({id:'hosted-save',text:segment.text,startMs:startMs+segment.startMs,endMs:startMs+segment.endMs});
    await h.fragments(9,20);
    const clips=h.publications.filter(p=>p[4]?.hint==='chance');
    assert.equal(clips.length,1);
    assert.equal(clips[0][4].cueMediaStartMs,12_000);
    assert.equal(clips[0][4].cueMediaEndMs,16_000);
  }finally{abort.abort();h.controller.stop()}
});
test('two adjacent hosted-size windows can select a keeper intervention in the sparse football feed',async()=>{
  const h=harness({chanceCues:()=>true,fusedGoals:()=>true,pacing:{...HIGHLIGHT_PACING,routine:false,keepRoomForGoals:true}});
  try{
    h.controller.start();await tick();await h.fragments(1,10);
    h.controller.observeTranscript({id:'pursuit',text:'Ainsley looking.',startMs:10000,endMs:20000});
    await h.fragments(11,15);
    h.controller.observeTranscript({id:'keeper',text:'to get there, and Clarke and the goalkeeper combining well.',startMs:20000,endMs:30000});
    await h.fragments(16,24);await tick();
    const [clip,...rest]=h.publications;
    assert.equal(rest.length,0);
    assert.equal(clip[4].hint,'chance');
    assert(clip[4].sourceStartMs<=20000&&clip[4].sourceEndMs>=30000);
  }finally{h.controller.stop()}
});
test('historical ASR qualifier split cannot select an individual score cue',async()=>{const h=harness();h.controller.start();await tick();await h.fragments(1,25);h.setTime(51000);h.controller.observeTranscript({id:'history-a',startMs:48176,endMs:50176,text:'earlier, the commentator said, "Go'});await h.fragments(26,27);h.setTime(55000);h.controller.observeTranscript({id:'history-b',startMs:50176,endMs:54096,text:'Also Green United, Green United now led by two goals to one.'});await h.fragments(28,36);await tick();assert(!h.publications.some(p=>p[4]?.hint==='score'));h.controller.stop()});
test('three adjacent historical fragments cannot manufacture a score hint',async()=>{const h=harness();h.controller.start();await tick();await h.fragments(1,25);h.setTime(51000);h.controller.observeTranscript({id:'a',startMs:48176,endMs:50176,text:'earlier, the commentator said, "Go'});h.controller.observeTranscript({id:'b',startMs:50176,endMs:51176,text:'the commentator continued'});await h.fragments(26,27);h.setTime(55000);h.controller.observeTranscript({id:'c',startMs:51176,endMs:54096,text:'Green United now led by two goals to one.'});await h.fragments(28,36);await tick();assert(!h.publications.some(p=>p[4]?.hint==='score'));h.controller.stop()});
test('explicit replay remains an eligible goal hint after unfinished history context',async()=>{const h=harness();h.controller.start();await tick();await h.fragments(1,8);h.controller.observeTranscript({id:'history',startMs:12000,endMs:13000,text:'Earlier the commentator said "Go'});h.controller.observeTranscript({id:'replay',startMs:13000,endMs:14000,text:'Replay of the goal for Green!'});await h.fragments(9,15);await tick();assert(h.publications.some(p=>p[4]?.hint==='goal'));h.controller.stop()});
test('preceding no blocks a replay-shaped goal hint',async()=>{const h=harness();h.controller.start();await tick();await h.fragments(1,8);h.controller.observeTranscript({id:'negation',startMs:12000,endMs:13000,text:'No'});h.controller.observeTranscript({id:'replay',startMs:13000,endMs:14000,text:'Goal for United in this replay'});await h.fragments(9,15);await tick();assert(!h.publications.some(p=>p[4]?.hint==='goal'));h.controller.stop()});
test('standalone explicit replay still selects a goal hint',async()=>{const h=harness();h.controller.start();await tick();await h.fragments(1,8);h.controller.observeTranscript({id:'replay',startMs:13000,endMs:14000,text:'Goal for United in this replay'});await h.fragments(9,15);await tick();assert(h.publications.some(p=>p[4]?.hint==='goal'));h.controller.stop()});
test('hypothetical qualifier blocks replay-shaped goal hint',async()=>{const h=harness();h.controller.start();await tick();await h.fragments(1,8);h.controller.observeTranscript({id:'if',startMs:12000,endMs:13000,text:'If'});h.controller.observeTranscript({id:'replay',startMs:13000,endMs:14000,text:'Goal for United in this replay'});await h.fragments(9,15);await tick();assert(!h.publications.some(p=>p[4]?.hint==='goal'));h.controller.stop()});

test('recording identity and measured clock bind the published clip; restart gets a fresh identity',async()=>{
 const starts=[],clocks=[],ended=[],taps=[];
 const h=harness({recordingStarted:r=>{starts.push(r);const tap={cancelled:0,cancel(){this.cancelled++}};taps.push(tap);return tap},recordingClock:r=>clocks.push(r),recordingEnded:(id,reason)=>ended.push([id,reason]),initDelay:500});
 h.controller.start();await tick();assert.equal(starts.length,1);assert.match(starts[0].recordingId,/^[A-Za-z0-9_-]{43}$/);assert.equal(starts[0].originLatestMonoMs,undefined);
 assert.equal(h.options.experimentalAudio,taps[0]);assert.equal(clocks.length,1);assert.equal(clocks[0].originEarliestMonoMs,0);assert.equal(clocks[0].originLatestMonoMs,500);
 await h.fragments(1,5);assert.equal(h.publications[0][4].recordingId,starts[0].recordingId);
 h.controller.stop();assert.deepEqual(ended,[[starts[0].recordingId,'ended']]);assert.equal(taps[0].cancelled,1);await tick();
 h.controller.start();await tick();assert.notEqual(starts[0].recordingId,starts[1].recordingId);h.controller.stop();assert.equal(ended.length,2);
});
test('uncertain clock and publisher error retire the tap once before legacy fallback',async()=>{
 for(const mode of ['clock','sync-error','callback-error']){
  const events=[],taps=[];let count=0;
  const h=harness({initDelay:mode==='clock'?4001:0,recordingStarted:r=>{events.push(['start',r.recordingId]);const tap={cancel(){events.push(['cancel',r.recordingId])}};taps.push(tap);return tap},recordingClock:r=>events.push(['clock',r.recordingId]),recordingEnded:(id,why)=>events.push(['end',id,why]),
   ...(mode==='sync-error'?{publisher:()=>{if(++count===1)throw Error('failed');return Promise.resolve({stop:async()=>{}})}}:{})});
  h.controller.start();await tick();if(mode==='callback-error')h.options.onState('error','encoder failed');await tick();await tick();
  const id=events[0][1];assert.deepEqual(events.filter(x=>x[0]==='end'),[['end',id,'error']]);assert(events.findIndex(x=>x[0]==='cancel')<events.findIndex(x=>x[0]==='end'));
  if(mode==='clock')assert.equal(events.some(x=>x[0]==='clock'),false);
  h.controller.stop();await tick();assert.equal(events.filter(x=>x[0]==='end').length,1);
 }
});
test('late publisher callbacks and throwing observers cannot leak or relabel a stopped recording',async()=>{
 let resolve,oldOptions;const ended=[];let cancel=0;const tap={cancel(){cancel++}};
 const h=harness({recordingStarted:()=>tap,recordingClock:()=>{throw Error('UI failed')},recordingEnded:(id,reason)=>{ended.push([id,reason]);throw Error('UI failed')},publisher:(_stream,o)=>{oldOptions=o;return new Promise(r=>{resolve=r})}});
 h.controller.start();await tick();const old=oldOptions;h.controller.stop();assert.equal(cancel,1);assert.equal(ended.length,1);assert(h.master.getTracks().every(t=>t.readyState==='ended'));
 await assert.rejects(old.onObject(h.object(0)));resolve({stop:async()=>{}});await tick();assert.equal(h.publications.length,0);assert.equal(ended.length,1);
});
test('reentrant stop during recordingStarted cancels the returned tap and skips publisher',async()=>{
 let h,cancel=0,ends=0;h=harness({recordingStarted:()=>{h.controller.stop();return {cancel(){cancel++}}},recordingEnded:()=>{ends++}});
 h.controller.start();await tick();assert.equal(h.calls.length,0);assert.equal(cancel,1);assert.equal(ends,1);assert(h.master.getTracks().every(t=>t.readyState==='ended'));
});
test('reentrant stop during measured clock notification cannot retain the init',async()=>{
 let h,ends=0;h=harness({recordingClock:()=>h.controller.stop(),recordingEnded:()=>{ends++}});
 h.controller.start();await tick();assert.equal(h.controller.active,false);assert.equal(ends,1);assert.equal(h.publications.length,0);assert.equal(h.controller.stats().retainedBytes,0);
});

test('room renewal with an old capture falls back and fences old callbacks',async()=>{
 const starts=[],ends=[],clocks=[];let cancelled=0;
 const h=harness({recordingStarted:r=>{starts.push(r);return {cancel(){cancelled++}}},recordingEnded:(id,why)=>ends.push([id,why]),recordingClock:r=>clocks.push(r)});
 h.controller.start();await tick();const old=h.options,master=h.master;await h.fragments(1,5);h.setTime(20000);
 assert.equal(await h.controller.restartRecording(),true);await tick();assert.equal(h.chooseCount,1);assert.equal(h.calls.length,3);assert(master.getTracks().every(t=>t.readyState==='live'));
 assert.notEqual(starts[0].recordingId,starts[1].recordingId);assert.deepEqual(ends,[[starts[0].recordingId,'error'],[starts[1].recordingId,'error']]);assert.equal(cancelled,2);assert.equal(clocks.length,1,'old track cannot establish a new four-second bound');
 await assert.rejects(old.onObject(h.object(1)));old.onState('error','old failure');assert.equal(h.controller.active,true);h.controller.stop();assert.equal(ends.length,2);
});
test('stop while restart waits for old export prevents new encoder',async()=>{
 let finish;const starts=[],ends=[];const h=harness({recordingStarted:r=>{starts.push(r)},recordingEnded:(id,why)=>ends.push([id,why]),remux:()=>new Promise(resolve=>{finish=resolve})});
 h.controller.start();await tick();await h.fragments(1,5);assert(finish);const renewal=h.controller.restartRecording();await tick();h.controller.stop();
 finish({objects:[h.object(0),h.object(1)],durationMs:2000,sourceStartMs:0,sourceEndMs:2000});assert.equal(await renewal,false);await tick();assert.equal(h.calls.length,1);assert.equal(starts.length,1);assert.equal(ends.length,1);assert(h.master.getTracks().every(t=>t.readyState==='ended'));
});


test('recording PCM observer uses the recording identity and fences samples after retirement',async()=>{
 const starts=[],samples=[];const h=harness({recordingStarted:r=>{starts.push(r.recordingId)},recordingAudioSample:(id,sample)=>{samples.push({id,sample});throw Error('optional failure')}});
 h.controller.start();await tick();const options=h.options,sample={timestamp:1.25};assert.doesNotThrow(()=>options.onAudioSample(sample));assert.equal(samples.length,1);assert.equal(samples[0].id,starts[0]);assert.equal(samples[0].sample,sample);
 h.controller.stop();options.onAudioSample(sample);assert.equal(samples.length,1);
});

test('source note belongs to its capture and is not reused on the next capture',async()=>{
  const h=harness();h.controller.start('Archive: Qatar v Ecuador, 2022. Same penalty replayed.');await tick();await h.fragments(1,5);await tick();
  assert.match(h.publications[0][0],/ · Source: Archive: Qatar v Ecuador, 2022\. Same penalty replayed\.$/);
  h.controller.stop();await tick();h.controller.start();await tick();await h.fragments(1,5);await tick();
  assert.match(h.publications.at(-1)[0],/^Recorded moment · /);h.controller.stop();
});

test('a retained live capture waits for renewed publication authority without another picker',async()=>{
 let ready=false,current=true;const h=harness({ready:()=>ready,current:()=>current});
 h.controller.start();await tick();assert.equal(h.controller.canRetainCapture(),true);await h.fragments(1,8);
 assert.equal(h.publications.length,0);assert.equal(h.chooseCount,1);assert(h.controller.stats().retainedBytes<=6*1024*1024);
 ready=true;h.controller.wake();await tick();assert.equal(h.publications.length,1);assert.equal(h.chooseCount,1);
 current=false;h.controller.wake();assert.equal(h.controller.active,false);assert(h.master.getTracks().every(t=>t.readyState==='ended'));
});
test('a pending picker is never a retainable active capture',async()=>{
 let resolve;const h=harness({choose:()=>new Promise(r=>resolve=r)});h.controller.start();assert.equal(h.controller.canRetainCapture(),false);h.controller.stop();resolve(h.master);await tick();assert(h.master.getTracks().every(t=>t.readyState==='ended'));
});

test('disconnect stops recorder and discards its ring until the same capture is reauthorised',async()=>{
 let ready=true;const h=harness({ready:()=>ready});h.controller.start();await tick();await h.fragments(1,4);const old=h.options;ready=false;assert.equal(await h.controller.suspendRecording(),true);assert.equal(h.controller.stats().retainedBytes,0);assert.equal(h.chooseCount,1);assert.equal(h.master.getVideoTracks()[0].readyState,'live');
 await assert.rejects(()=>old.onObject(h.object(5)));assert.equal(await h.controller.resumeRecording(),false);assert.equal(h.calls.length,1);ready=true;assert.equal(await h.controller.resumeRecording(),true);await tick();assert.equal(h.chooseCount,1);assert.equal(h.calls.length,3,'old capture falls back after clock uncertainty');assert.equal(h.publications.length,0);h.controller.stop();assert(h.master.getTracks().every(t=>t.readyState==='ended'));
});

test('late authorisation cannot restart a suspended recorder after its session changes',async()=>{
 let finish;const h=harness({publisher:async(stream,o)=>{await o.onObject({track:'muxed',mime:'video/mp4; codecs="avc1.42001e, mp4a.40.2"',codecConfigId:'a',kind:'init',sequence:0,mediaStartMs:0,durationMs:0,bytes:new Uint8Array(1)});return {stop:()=>new Promise(r=>finish=r)}}});h.controller.start();await tick();const pausing=h.controller.suspendRecording();await tick();let current=true;const resuming=h.controller.resumeRecording(()=>current);current=false;finish();assert.equal(await pausing,true);assert.equal(await resuming,false);assert.equal(h.controller.active,true);h.controller.stop();
});

test('suspension is idempotent while stopping and can stop a just-restarted encoder',async()=>{
 let finish;const h=harness({publisher:async(stream,o)=>{await o.onObject({track:'muxed',mime:'video/mp4; codecs="avc1.42001e, mp4a.40.2"',codecConfigId:'a',kind:'init',sequence:0,mediaStartMs:0,durationMs:0,bytes:new Uint8Array(1)});return {stop:()=>new Promise(r=>finish=r)}}});
 h.controller.start();await tick();const first=h.controller.suspendRecording(),duplicate=h.controller.suspendRecording();await tick();finish();assert.equal(await first,true);assert.equal(await duplicate,true);assert.equal(await h.controller.resumeRecording(),true);await tick();const again=h.controller.suspendRecording();await tick();finish();assert.equal(await again,true);assert.equal(h.chooseCount,1);h.controller.stop();
});

test('recorder startup excludes picker delay while a late first packet stays uncertain',async()=>{
 const run=async({earliest=0,prep=2100,first=310,fragment=2200,hooks=true})=>{
  const clocks=[],ended=[];let h;
  h=harness({captureEarliest:()=>earliest,recordingClock:r=>clocks.push(r),recordingEnded:(id,reason)=>ended.push(reason),publisher:async(_stream,o)=>{
   h.setTime(prep);if(hooks)o.onMediaOrigin('earliest');h.setTime(prep+first);if(hooks)o.onMediaOrigin('latest');
   h.setTime(prep+first+fragment);await o.onObject(h.object(0));return {stop:async()=>{}}}});
  h.controller.start();await tick();await tick();const result={clocks,ended};h.controller.stop();await tick();return result;
 };
 const slow=await run({earliest:-30_000});assert.equal(slow.clocks.length,1);assert.equal(slow.clocks[0].originEarliestMonoMs,2100);assert.equal(slow.clocks[0].originLatestMonoMs,2410);
 assert.equal((await run({hooks:false})).clocks.length,0,'unobserved packet uses the conservative fragment bound');
 assert.equal((await run({first:4300})).clocks.length,0,'late packet remains uncertain');
 assert.equal((await run({earliest:NaN})).clocks.length,0,'unknown provenance falls back');
});

 test('accepted capture callback is fenced against cancelled or ended picker results',async()=>{
  let finish;const accepted=[];const stream=new Stream();const h=harness({choose:()=>new Promise(r=>finish=r),captureAccepted:s=>accepted.push(s)});h.controller.start();h.controller.stop();finish(stream);await tick();assert.equal(accepted.length,0);assert(stream.getTracks().every(t=>t.readyState==='ended'));
  const good=harness({captureAccepted:s=>accepted.push(s)});good.controller.start();await tick();assert.equal(accepted.at(-1),good.master);good.controller.stop();
  const dead=new Stream();dead.getVideoTracks()[0].stop();const bad=harness({choose:async()=>dead,captureAccepted:s=>accepted.push(s)});bad.controller.start();await tick();assert.equal(accepted.length,1);assert(dead.getTracks().every(t=>t.readyState==='ended'));
 });

test('audio loss keeps the master picture and switches to a silent recorder',async()=>{
 const h=harness();h.controller.start();await tick();const video=h.master.getVideoTracks()[0],audio=h.master.getAudioTracks()[0];audio.stop();audio.dispatchEvent(new Event('ended'));await tick();await tick();
 assert.equal(video.readyState,'live');assert.equal(h.controller.active,true);assert.equal(h.chooseCount,1);assert(h.calls.length>=2);assert.equal(h.calls.at(-1).getAudioTracks().length,0);assert(h.sources.at(-1));assert.equal(h.sources.at(-1).track,undefined);h.controller.stop();assert.equal(video.readyState,'ended');
});
test('audio loss in fallback keeps picture and restarts silently',async()=>{
 const h=harness({remux:async()=>{throw Error('unsupported')}});h.controller.start();await tick();await h.fragments(1,5);await tick();await tick();assert.equal(h.calls.length,2);const video=h.master.getVideoTracks()[0],audio=h.master.getAudioTracks()[0];audio.stop();audio.dispatchEvent(new Event('ended'));await new Promise(r=>setTimeout(r,150));await tick();assert.equal(video.readyState,'live');assert.equal(h.controller.active,true);assert(h.calls.length>=3);assert.equal(h.calls.at(-1).getAudioTracks().length,0);h.controller.stop();
});
test('video end reports reselect once, while intentional stop does not',async()=>{
 const events=[];const h=harness({captureEnded:k=>events.push(k)});h.controller.start();await tick();const video=h.master.getVideoTracks()[0];video.stop();video.dispatchEvent(new Event('ended'));await tick();assert.deepEqual(events,['video']);assert.equal(h.controller.active,false);
 const x=harness({captureEnded:k=>events.push(k)});x.controller.start();await tick();x.controller.stop();assert.deepEqual(events,['video']);
});

test('audio end during suspension does not restart before authorised resume',async()=>{
 const h=harness();h.controller.start();await tick();await h.controller.suspendRecording();const audio=h.master.getAudioTracks()[0],video=h.master.getVideoTracks()[0];audio.stop();audio.dispatchEvent(new Event('ended'));await tick();assert.equal(h.calls.length,1);assert.equal(video.readyState,'live');assert.equal(await h.controller.resumeRecording(()=>false),false);assert.equal(h.calls.length,1);assert.equal(await h.controller.resumeRecording(()=>true),true);await tick();assert.equal(h.calls.length,2);assert.equal(h.calls.at(-1).getAudioTracks().length,0);h.controller.stop();
});
test('audio end fences a fallback still waiting for publication',async()=>{
 let finish;const h=harness({publish:()=>new Promise(r=>{finish=r})});h.controller.start();await tick();await h.fragments(1,5);assert(finish);h.options.onState('error','fallback requested');await tick();const audio=h.master.getAudioTracks()[0];audio.stop();audio.dispatchEvent(new Event('ended'));await tick();finish();await tick();await tick();assert.equal(h.calls.length,2);assert.equal(h.calls.at(-1).getAudioTracks().length,0);h.controller.stop();
});

test('clone ending before master audio notification does not end picture',async()=>{
 const h=harness({remux:async()=>{throw Error('unsupported')}});h.controller.start();await tick();await h.fragments(1,5);await tick();await tick();h.options.onState('capture-ended','clone ended');const audio=h.master.getAudioTracks()[0],video=h.master.getVideoTracks()[0];audio.stop();audio.dispatchEvent(new Event('ended'));await new Promise(r=>setTimeout(r,150));await tick();assert.equal(video.readyState,'live');assert.equal(h.controller.active,true);assert.equal(h.calls.at(-1).getAudioTracks().length,0);h.controller.stop();
});

test('reconnect restarts fallback without releasing master picture',async()=>{
 const h=harness({remux:async()=>{throw Error('unsupported')}});h.controller.start();await tick();await h.fragments(1,5);await tick();await tick();assert.equal(h.calls.length,2);const video=h.master.getVideoTracks()[0];assert.equal(await h.controller.restartRecording(),true);await new Promise(r=>setTimeout(r,150));await tick();assert.equal(video.readyState,'live');assert.equal(h.chooseCount,1);assert(h.calls.length>=3);h.controller.stop();
});

test('fallback without recorder origin callbacks publishes without inventing a bounded source position',async()=>{
 const clocks=[];const h=harness({captureEarliest:()=>-5000,recordingClock:r=>clocks.push(r)});
 h.controller.start();await tick();await tick();assert.equal(h.calls.length,2,'uncertain clock enters fallback');assert.equal(clocks.length,0);
 for(let i=1;i<=5;i++)await h.options.onObject(h.object(i));h.setTime(10000);h.controller.wake();await tick();
 assert.equal(h.publications.length,1);assert.equal(h.publications[0][4],undefined,'no signed temporal association without a measured common origin');
 h.controller.stop();
});

test('scheduler backlog chooses native frame timing for fallback and retains it after child retry',async()=>{
 const h=harness();h.controller.start();await tick();assert.equal(h.options.videoFrameTiming,undefined);
 h.options.onState('error','Video capture fell more than 5 seconds behind.');await tick();await tick();
 assert.equal(h.calls.length,2);assert.equal(h.options.videoFrameTiming,'native');assert.equal(h.chooseCount,1);assert(h.master.getTracks().every(t=>t.readyState==='live'));
 h.controller.stop();assert(h.master.getTracks().every(t=>t.readyState==='ended'));
});

test('fallback backlog switches subsequent child retries to native timing',async()=>{
 const h=fallbackHarness();await h.start();assert.equal(h.rounds[0].options.videoFrameTiming,undefined);
 h.rounds[0].options.onState('error','Video capture fell more than 5 seconds behind.');await h.advance(100);
 assert.equal(h.rounds[1].options.videoFrameTiming,'native');h.fault();await h.advance(100);assert.equal(h.rounds[2].options.videoFrameTiming,'native');
 assert.equal(h.chooseCount,1);h.controller.stop();assert(h.master.getTracks().every(t=>t.readyState==='ended'));
});

test('unsupported native processor fails closed and remains subject to recovery cooldown and Stop',async()=>{
 const h=fallbackHarness();await h.start();h.rounds[0].options.onState('error','Video capture fell more than 5 seconds behind.');await h.advance(100);
 for(let i=0;i<3;i++){const child=h.rounds.at(-1);assert.equal(child.options.videoFrameTiming,'native');child.options.onState('error','When no explicit frame rate is set, MediaStreamTrackProcessor is required');await h.advance(100)}
 assert(h.reports.some(s=>s.includes('paused after repeated failures')));assert.equal(h.chooseCount,1);assert(h.master.getTracks().every(t=>t.readyState==='live'));const n=h.rounds.length;await h.advance(1000);assert.equal(h.rounds.length,n);h.controller.stop();assert(h.master.getTracks().every(t=>t.readyState==='ended'));assert.equal(h.timerCount(),0);
});

// ADR-072: clips are highlights that follow the words.
const HIGHLIGHTS={baselineMs:600000,openingHoldMs:120000,limit:4,windowMs:600000,firstBaselineMs:600000};
test('production highlight pacing publishes quiet coverage at two, seven and twelve minutes',async()=>{
  const h=harness({pacing:HIGHLIGHT_PACING});h.controller.start();await tick();
  try {
    let first=1;
    for(const [fragment,expected] of [[59,0],[60,1],[209,1],[210,2],[359,2],[360,3]]){
      await h.fragments(first,fragment);first=fragment+1;
      assert.equal(h.publications.length,expected,`quiet programme at ${fragment*2} seconds`);
    }
    for(const publication of h.publications){assert.equal(publication[4].hint,undefined);assert(publication[2]>0)}
  } finally {h.controller.stop()}
});
test('highlight pacing: a spoken cue or a rise in the sound cuts a clip at once, inside the opening hold',async()=>{
  const h=harness({pacing:HIGHLIGHTS});h.controller.start();await tick();await h.fragments(1,13);h.setTime(26000);
  h.controller.observeTranscript({id:'a',startMs:23800,endMs:24200,text:'Goal for United!'});await h.fragments(14,20);await tick();
  assert.equal(h.publications.length,1);assert.equal(h.publications[0][4].hint,'goal');
  await h.fragments(21,40);h.setTime(80000);assert.equal(h.controller.observeExcitement(74000,79000),true);await h.fragments(41,48);await tick();
  assert.equal(h.publications.length,2);assert.equal(h.publications[1][4].hint,'excitement');assert.match(h.publications[1][0],/ · Audio suggests a possible moment/);
  const c=h.publications[1][4];assert(c.cueMediaStartMs<=74000&&c.cueMediaEndMs>=79000,'the clip covers the surge');
  assert.equal(h.controller.observeExcitement(74500,78000),false,'the same stretch is not cut twice');
  for(const bad of [[NaN,1],[5,5],[-1,10],[0,40000],[500000,501000]])assert.equal(h.controller.observeExcitement(...bad),false);h.controller.stop();
});
test('highlight pacing: nothing is cut during an advertising break, and at most four clips in ten minutes',async()=>{
  let ads=true;const h=harness({pacing:{...HIGHLIGHTS,openingHoldMs:0,firstBaselineMs:0,suppressed:()=>ads}});h.controller.start();await tick();await h.fragments(1,13);h.setTime(26000);
  h.controller.observeTranscript({id:'a',startMs:23800,endMs:24200,text:'Goal, the red team scored again. After the owner left, the red team scored a fresh goal, the ball is in the net.'});assert.equal(h.controller.observeExcitement(20000,25000),false);await h.fragments(14,30);await tick();
  assert.equal(h.publications.length,0,'no routine clip, no cue clip and no surge clip from a break');
  ads=false;await h.fragments(31,32);await tick();assert.equal(h.publications.length,1,'clips resume when the programme does');
  const capped=harness({pacing:{...HIGHLIGHTS,openingHoldMs:0,firstBaselineMs:0}});capped.controller.start();await tick();await capped.fragments(1,5);await tick();
  for(let i=0;i<6;i++){const at=60000+i*70000,last=Math.floor(at/2000)+12;await capped.fragments(capped.next??6,last);capped.next=last+1;capped.setTime(at);capped.controller.observeTranscript({id:'g'+i,startMs:at-2200,endMs:at-1800,text:'Goal for United!'});await capped.fragments(capped.next,capped.next+9);capped.next+=10;await tick()}
  assert.equal(capped.publications.length,4,'four in ten minutes, however many cues');capped.controller.stop();h.controller.stop();
});

test('queued highlight expires and advertising discards queued work',async()=>{
 let ready=false,ads=false;const h=harness({ready:()=>ready,pacing:{...HIGHLIGHTS,suppressed:()=>ads}});h.controller.start();await tick();await h.fragments(1,13);h.setTime(26000);h.controller.observeTranscript({id:'goal',startMs:23800,endMs:24200,text:'Goal for United!'});await h.fragments(14,20);await tick();
 ads=true;h.controller.wake();ads=false;ready=true;h.controller.wake();await tick();assert.equal(h.publications.length,0,'queued cue is discarded during break');
 ready=false;h.controller.observeTranscript({id:'later',startMs:38000,endMs:39000,text:'Goal for United!'});await h.fragments(21,27);h.setTime(100000);ready=true;h.controller.wake();await tick();assert.equal(h.publications.length,0,'old cues never publish when capacity returns');h.controller.stop();
});
test('known ad fragments are excluded from post-break cue padding and late ad cues',async()=>{
 const blocked=(a,b)=>a<20000&&b>10000;const h=harness({pacing:{...HIGHLIGHTS,blocked}});h.controller.start();await tick();await h.fragments(1,18);h.setTime(36000);
 h.controller.observeTranscript({id:'late-ad',startMs:12000,endMs:13000,text:'Goal for United!'});await h.fragments(19,21);assert.equal(h.publications.length,0,'a cue within the known ad is not published');
 h.setTime(42000);h.controller.observeTranscript({id:'programme',startMs:30000,endMs:31000,text:'Goal for United!'});await h.fragments(22,29);await tick();assert.equal(h.publications.length,1);const c=h.publications[0][4];assert(c.sourceStartMs>=20000,'safe post-break fragments only');assert.equal(c.coverage,'partial');h.controller.stop();
});
test('new ad evidence arriving during remux rejects the overlapping exported range',async()=>{
 let finish,ads=false;const h=harness({pacing:{...HIGHLIGHTS,firstBaselineMs:0,openingHoldMs:0,blocked:(a,b)=>ads&&a<8000&&b>4000},remux:objects=>new Promise(resolve=>{finish=()=>resolve({objects:[...objects],durationMs:objects.at(-1).mediaStartMs+objects.at(-1).durationMs-objects[1].mediaStartMs,sourceStartMs:objects[1].mediaStartMs,sourceEndMs:objects.at(-1).mediaStartMs+objects.at(-1).durationMs})})});h.controller.start();await tick();await h.fragments(1,5);assert(finish);ads=true;finish();await tick();assert.equal(h.publications.length,0);h.controller.stop();
});

test('ordinary penalty-area and goal-kick language does not cut a clip; later goals and penalty awards still do',async()=>{
 for(const phrase of ['The home team attacks down the right, across comes into the penalty area.','The ball travels into the penalty box.','The pass reaches the penalty spot.','The forward stands near the penalty spot.','A goal kick for United.','A shot on goal is saved.']){
  const h=harness({pacing:{baselineMs:600000,openingHoldMs:120000,firstBaselineMs:600000,windowMs:600000,limit:4}});h.controller.start();await tick();await h.fragments(1,15);
  h.controller.observeTranscript({id:'ordinary',startMs:24000,endMs:29000,text:phrase});await h.fragments(16,23);assert.equal(h.publications.length,0,phrase);
  h.controller.observeTranscript({id:'goal',startMs:40000,endMs:45000,text:'Goal! The home team has scored.'});await h.fragments(24,31);await tick();assert.equal(h.publications.length,1,phrase);assert.equal(h.publications[0][4].hint,'goal');h.controller.stop();
 }
 const h=harness({pacing:{baselineMs:600000,openingHoldMs:120000,firstBaselineMs:600000,windowMs:600000,limit:4}});h.controller.start();await tick();await h.fragments(1,15);h.controller.observeTranscript({id:'decision',startMs:24000,endMs:29000,text:'Inside the penalty area, the referee points to the penalty spot.'});await h.fragments(16,23);await tick();assert.equal(h.publications.length,1);assert.equal(h.publications[0][4].hint,'penalty');h.controller.stop();
});

test('a real decision and repeated sound surges leave room for the later goal',async()=>{
 const pacing={...HIGHLIGHTS,lowPriorityLimit:2};const h=harness({pacing});h.controller.start();await tick();await h.fragments(1,21);
 h.controller.observeTranscript({id:'penalty',startMs:40000,endMs:41000,text:'Penalty awarded to the home team.'});await h.fragments(22,27);
 h.controller.observeExcitement(50000,52000);await h.fragments(28,65);
 h.controller.observeExcitement(114000,116000);await h.fragments(66,114);
 h.controller.observeExcitement(225000,227000);await h.fragments(115,116);
 h.controller.observeTranscript({id:'goal',startMs:230000,endMs:231000,text:'Goal! The home team has scored.'});await h.fragments(117,126);await tick();
 const hints=h.publications.map(p=>p[4]?.hint);assert(hints.includes('penalty'));assert(hints.includes('goal'));assert(hints.filter(x=>x==='excitement').length<=1,'only low-priority slots before the reserve threshold may be used');assert(h.publications.length<=4);h.controller.stop();
});

test('the shared rolling allowance keeps the final two slots for spoken decisions across mixed ordering',async()=>{
 const b=await build({stdin:{contents:"export {createClipPublicationBudget,HIGHLIGHT_PACING} from './src/clip-policy'",resolveDir:process.cwd(),loader:'ts'},bundle:true,format:'esm',platform:'node',write:false});const {createClipPublicationBudget,HIGHLIGHT_PACING}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
 for(const sequence of [[false,true],[true,false]]){let time=0;const budget=createClipPublicationBudget(HIGHLIGHT_PACING,()=>({mono:time,wall:time}));for(const low of sequence)assert(budget.reserve(low));assert.equal(budget.reserve(true),false);assert(budget.reserve(false));assert(budget.reserve(false));assert.equal(budget.reserve(false),false);time=600000;assert(budget.reserve(true),'rolling window releases expired reservations')}
});

test('continuous capture and its fallback share reservations after switching recorders',async()=>{
 const h=harness({pacing:{...HIGHLIGHTS,lowPriorityLimit:2},fallbackMedia:true});h.controller.start();await tick();await h.fragments(1,15);
 h.controller.observeTranscript({id:'one',startMs:12000,endMs:13000,text:'Penalty awarded.'});await h.fragments(16,17);await tick();assert.equal(h.controller.stats().publicationReservations,1);
 h.controller.observeTranscript({id:'two',startMs:30000,endMs:31000,text:'Goal! The home team has scored.'});await h.fragments(18,25);await tick();assert.equal(h.controller.stats().publicationReservations,2);
 h.options.onState('error','controlled encoder failure');await tick();await tick();assert(h.calls.length>=2,'fallback starts using the original capture');assert.equal(h.controller.stats().publicationReservations,2,'fallback did not reset or double-charge the allowance');
 assert.equal(h.controller.observeExcitement(48000,49000),false,'fallback cannot use the reserved decision slots');h.controller.stop();
});

test('queued sound-only clips cannot occupy both slots needed by a spoken decision',async()=>{
 let ready=false;const h=harness({pacing:{...HIGHLIGHTS,lowPriorityLimit:2},ready:()=>ready});h.controller.start();await tick();await h.fragments(1,11);assert(h.controller.observeExcitement(20000,21000));await h.fragments(12,21);assert(h.controller.observeExcitement(40000,41000));await h.fragments(22,30);
 h.controller.observeTranscript({id:'goal-behind-queue',startMs:58000,endMs:59000,text:'Goal! United have scored.'});await h.fragments(31,38);ready=true;h.controller.wake();await tick();h.controller.wake();await tick();
 assert(h.publications.some(p=>p[4]?.hint==='goal'),'low-priority queued work did not prevent the goal');assert(h.publications.length<=2);h.controller.stop();
});

test('spoken goal replaces a queued sound cue while a separate low export consumes the second slot',async()=>{
 let release,hold=false;const h=harness({pacing:{...HIGHLIGHTS,lowPriorityLimit:2},remux:async objects=>{if(hold){hold=false;await new Promise(resolve=>release=resolve)}return {objects:[...objects],durationMs:objects.at(-1).mediaStartMs+objects.at(-1).durationMs-objects[1].mediaStartMs,sourceStartMs:objects[1].mediaStartMs,sourceEndMs:objects.at(-1).mediaStartMs+objects.at(-1).durationMs}}});
 h.controller.start();await tick();await h.fragments(1,15);h.controller.observeTranscript({id:'first',startMs:12000,endMs:13000,text:'Penalty awarded.'});await h.fragments(16,17);assert.equal(h.controller.stats().publicationReservations,1);
 hold=true;assert(h.controller.observeExcitement(30000,32000));await h.fragments(18,24);assert(release,'a separate low export is held');assert(h.controller.observeExcitement(46000,47000));await h.fragments(25,31);
 h.controller.observeTranscript({id:'later-goal',startMs:46000,endMs:47000,text:'Goal! The home team has scored.'});release();await tick();h.controller.wake();await tick();
 const hints=h.publications.map(p=>p[4]?.hint);assert.deepEqual(hints,['penalty','excitement','goal']);assert.equal(h.controller.stats().publicationReservations,3);h.controller.stop();
});

test('an overlapping spoken goal waits for pinned sound and survives only when it fails',async()=>{
 for(const fail of [false,true]){let release,held=false;const h=harness({pacing:{...HIGHLIGHTS,lowPriorityLimit:2},publish:async(...args)=>{if(args[4]?.hint==='excitement'&&!held){held=true;await new Promise(resolve=>release=resolve);if(fail)throw Error('controlled failure')}h.publications.push(args);return true}});
  h.controller.start();await tick();await h.fragments(1,15);assert(h.controller.observeExcitement(28000,29000));await h.fragments(16,23);assert(release);
  h.controller.observeTranscript({id:'spoken',startMs:28000,endMs:29000,text:'Goal! United have scored.'});release();await tick();h.controller.wake();await tick();
  assert.equal(h.publications.filter(p=>p[4]?.hint==='goal').length,fail?1:0);assert.equal(h.publications.filter(p=>p[4]?.hint==='excitement').length,fail?0:1);h.controller.stop();
 }
});

const SCORE_PACING={...HIGHLIGHTS,lowPriorityLimit:2};
const SCORE_OBSERVATION='The score on screen changed.';

test('scoreboard clip uses the retained lead-in and the first changed frame on the capture clock',async()=>{
 const note='x'.repeat(71);
 const h=harness({pacing:SCORE_PACING,initDelay:500});
 h.setTime(1000);h.controller.start(note);await tick();await h.fragments(1,22);
 assert(h.controller.observeScoreChange(19000,28000,39000));
 await tick();
 assert.equal(h.publications.length,1);
 const [caption,,,,context]=h.publications[0];
 assert.equal(context.hint,'scoreboard');
 assert.equal(context.event,undefined);
 assert.equal(context.cueMediaStartMs,14500);
 assert.equal(context.cueMediaEndMs,27000);
 assert(context.sourceStartMs<=14500&&context.sourceEndMs>=27000&&context.sourceEndMs<33000);
 assert(caption.length<=120,'the complete sharer note fits the signed caption');
 assert.equal(clipSourceNote({caption}),note);
 assert.equal(displayClipCaption(caption),SCORE_OBSERVATION);
 assert.equal(clipPresentation({caption,issuedAtMs:Date.now()},'Sampled words.').caption,SCORE_OBSERVATION+'\n\nSampled words.');
 const captionWithoutNote='Recorded moment · about 2026-11-18T00:30:00Z · The score changed on the shared screen. · partial context';
 assert.equal(displayClipCaption(captionWithoutNote),SCORE_OBSERVATION);
 const partialWithNote=sourceNoteCaption(note,captionWithoutNote);
 assert.equal(clipContextNote({caption:partialWithNote}),'This clip may start late or end early.');
 assert.equal(clipSourceNote({caption:partialWithNote}),note);
 assert.equal(h.controller.observeScoreChange(19000,28000,41000),false,'another confirmation does not select the clip twice');
 h.controller.stop();
});

test('structured scoreboard observations preserve the full note and partial marker at the signed caption limit',async()=>{
 const note='x'.repeat(71),score={home:'ABCD',away:'EFGH',fromHome:98,fromAway:99,toHome:99,toAway:99};
 const h=harness({pacing:SCORE_PACING});h.controller.start(note);await tick();await h.fragments(1,15);
 h.setTime(40000);assert(h.controller.observeScoreChange(23400,29400,39500,undefined,score));
 score.toHome=2;
 h.setTime(55000);h.controller.wake();await tick();
 assert.equal(h.publications.length,1);
 const [caption,,,,context]=h.publications[0];
 assert.equal(caption.length,120);
 assert.equal(context.coverage,'partial');
 assert.equal(clipContextNote({caption}),'This clip may start late or end early.');
 assert.equal(clipSourceNote({caption}),note);
 assert.equal(displayClipCaption(caption),'The scoreboard showed ABCD 99–99 EFGH.');
 h.controller.stop();
});

test('the director and caption reader require short team codes and exactly one bounded increment',async()=>{
 const h=harness({pacing:SCORE_PACING});h.controller.start();await tick();await h.fragments(1,20);
 const score={home:'ESP',away:'ENG',fromHome:0,fromAway:0,toHome:0,toAway:1};
 for(const invalid of [null,{}, {...score,home:'Esp'}, {...score,home:'ABCDE'}, {...score,home:'ES\n'},
   {...score,home:'1SP'}, {...score,away:'ESP'}, {...score,toAway:0}, {...score,toAway:2},
   {...score,toHome:1}, {...score,fromHome:-1}, {...score,toAway:0.25}, {...score,fromAway:99,toAway:100}]){
  assert.equal(h.controller.observeScoreChange(23000,27000,37000,undefined,invalid),false);
 }
 assert.equal(h.controller.stats().publicationReservations,0);
 assert(h.controller.observeScoreChange(23000,27000,37000,undefined,score));await tick();
 const [caption]=h.publications[0];
 const observed='The scoreboard showed ESP 0–1 ENG.';
 assert.equal(displayClipCaption(caption),observed);
 assert.equal(clipPresentation({caption,issuedAtMs:Date.now()}).original,caption);
 const invalidSignedCaption='Score: ESP ENG 0-0>0-2 · partial · Source: Not a validated note';
 assert.equal(clipSourceNote({caption:invalidSignedCaption}),undefined);
 assert.equal(clipContextNote({caption:invalidSignedCaption}),'');
 h.controller.stop();
});

test('scoreboard admission refuses stale, future, missing and previous-recording footage',async()=>{
 const h=harness({pacing:SCORE_PACING});h.controller.start();await tick();
 await h.fragments(1,9);await h.fragments(11,20);
 assert.equal(h.controller.observeScoreChange(18000,24000,34000),false,'a gap through the original action is not joined');
 for(const stamps of [[NaN,32000,39000],[30000,31000,41000],[31000,31000,39000],[4000,10000,28000]]){
   assert.equal(h.controller.observeScoreChange(...stamps),false);
 }
 assert(await h.controller.restartRecording());
 h.setTime(42000);assert.equal(h.controller.observeScoreChange(35000,39000,42000),false);
 assert.equal(h.publications.length,0);assert.equal(h.controller.stats().publicationReservations,0);
 h.controller.stop();
});

test('fast score confirmation waits for the same original bracket to seal',async()=>{
 const h=harness({pacing:SCORE_PACING});h.controller.start();await tick();await h.fragments(1,19);
 h.setTime(40900);
 assert(h.controller.observeScoreChange(35000,38823,40363),'the lead-in through the old frame is resident');
 assert.equal(h.publications.length,0);
 await h.options.onObject(h.object(20));await tick();
 assert.equal(h.publications.length,0,'the optional follow-through has yet to seal');
 h.setTime(42500);await h.options.onObject(h.object(21));await tick();
 const [,,,,context]=h.publications[0];
 assert.equal(context.cueMediaEndMs,38823);
 assert(context.sourceStartMs<=26823&&context.sourceEndMs>=38823);
 h.controller.stop();
});

test('an unsealed score bracket expires or declines if its retained path is missing',async()=>{
 for(const failure of ['late','gap','advert','retired']){
  let ads=false;
  const h=harness({pacing:{...SCORE_PACING,blocked:(start,end)=>ads&&start<39500&&end>38900}});
  h.controller.start();await tick();await h.fragments(1,19);
  h.setTime(40900);
  assert.equal(h.controller.observeScoreChange(38200,38823,40363),false,'the old sample is not yet resident');
  h.setTime(46500);
  assert.equal(h.controller.observeScoreChange(35000,44000,46000),false,'the amount of unsealed material is excessive');
  assert(h.controller.observeScoreChange(35000,38823,40363));
  h.setTime(failure==='late'?52501:47000);
  if(failure==='advert')ads=true;
  if(failure==='retired'){assert(await h.controller.suspendRecording());h.controller.wake();}
  else {
   if(failure!=='gap')await h.options.onObject(h.object(20));
   await h.options.onObject(h.object(21));
   h.setTime(55500);await h.options.onObject(h.object(22));await tick();
  }
  assert.equal(h.publications.length,0,failure);assert.equal(h.controller.stats().publicationReservations,0);
  h.controller.stop();
 }
});

test('the remuxed score clip must cover the exact original changed frame',async()=>{
 const h=harness({pacing:SCORE_PACING,remux:async objects=>{
  const sourceStartMs=objects[1].mediaStartMs,sourceEndMs=38822;
  return {objects:[...objects],sourceStartMs,sourceEndMs,durationMs:sourceEndMs-sourceStartMs};
 }});
 h.controller.start();await tick();await h.fragments(1,21);
 assert(h.controller.observeScoreChange(35000,38823,40363));await tick();
 assert.equal(h.publications.length,0);assert.equal(h.controller.stats().publicationReservations,0);
 h.controller.stop();
});

test('scoreboard cue drops known advertising and rechecks ad evidence during export',async()=>{
 let breakNow=false,blockedInterval,finish;
 const h=harness({pacing:{...SCORE_PACING,suppressed:()=>breakNow,blocked:(a,b)=>blockedInterval&&a<blockedInterval[1]&&b>blockedInterval[0]},
   remux:objects=>new Promise(resolve=>{finish=()=>resolve({objects:[...objects],durationMs:objects.at(-1).mediaStartMs+objects.at(-1).durationMs-objects[1].mediaStartMs,sourceStartMs:objects[1].mediaStartMs,sourceEndMs:objects.at(-1).mediaStartMs+objects.at(-1).durationMs})})
 });
 h.controller.start();await tick();await h.fragments(1,20);
 breakNow=true;assert.equal(h.controller.observeScoreChange(23000,26000,37000),false);breakNow=false;
 blockedInterval=[16000,19000];assert.equal(h.controller.observeScoreChange(23000,26000,37000),false);
 blockedInterval=undefined;assert(h.controller.observeScoreChange(23000,26000,37000));assert(finish);
 blockedInterval=[32000,34000];finish();await tick();
 assert.equal(h.publications.length,0,'late ad evidence covers the corroborating frames');
 assert.equal(h.controller.stats().publicationReservations,0);h.controller.stop();
});

test('scoreboard clip and later footage never publish after the reading generation is revoked',async()=>{
 let ready=false,readingGeneration=1;
 const h=harness({pacing:SCORE_PACING,ready:()=>ready});h.controller.start();await tick();await h.fragments(1,20);
 const offeredGeneration=readingGeneration;
 assert(h.controller.observeScoreChange(24000,27000,37000,()=>readingGeneration===offeredGeneration));
 readingGeneration=2;ready=true;h.controller.wake();await tick();
 assert.equal(h.publications.length,0);assert.equal(h.controller.stats().publicationReservations,0);
 assert.equal(h.controller.observeScoreChange(24000,27000,37000,()=>{throw Error('reading unavailable')}),false);
 h.controller.stop();
});

test('scoreboard publication guard still checks the reading generation after export',async()=>{
 let enabled=true,release;
 const h=harness({pacing:SCORE_PACING,publish:async(...args)=>{
   const context=args[4];
   assert(context.eventCurrent());
   await new Promise(resolve=>{release=resolve});
   if(!context.eventCurrent())return false;
   h.publications.push(args);return true;
 }});
 h.controller.start();await tick();await h.fragments(1,20);
 assert(h.controller.observeScoreChange(24000,27000,37000,()=>enabled));await tick();assert(release);
 enabled=false;release();await tick();
 assert.equal(h.publications.length,0);h.controller.stop();
});

test('a covering spoken or signed clip wins while a scoreboard cue replaces overlapping queued excitement',async()=>{
 for(const kind of ['spoken','signed','excitement']){
  let ready=false,recording,scoreCaption;
  const h=harness({pacing:SCORE_PACING,ready:()=>ready,publish:async(...args)=>{scoreCaption=args[4]?.scoreCaption?.();h.publications.push(args);return true},recordingStarted:r=>{recording=r.recordingId}});
  h.controller.start();await tick();await h.fragments(1,21);
  let readingEnabled=true;
  const score=()=>h.controller.observeScoreChange(23000,27000,37000,()=>readingEnabled,
   {home:'ESP',away:'ENG',fromHome:0,fromAway:0,toHome:0,toAway:1});
  if(kind==='excitement'){
   assert(h.controller.observeExcitement(24000,26000));assert(score());
  }else{
   assert(score());
   if(kind==='spoken')h.controller.observeTranscript({id:'spoken',startMs:27600,endMs:28200,text:'Goal for United!'});
   else assert(h.controller.offerEvent({recordingId:recording,startMs:24000,endMs:25000,uncertaintyMs:0,transcriptStartMs:24000,transcriptEndMs:25000,evidence:[{transcriptSignature:'signed'}]},()=>true));
  }
  ready=true;await h.fragments(22,25);
  assert.equal(h.publications.length,1,kind);
  assert.equal(h.publications[0][4].hint,kind==='excitement'?'scoreboard':kind==='spoken'?'goal':undefined);
  const [caption,,,,context]=h.publications[0];
  assert.equal(displayClipCaption(scoreCaption?.text??caption),'The scoreboard showed ESP 0–1 ENG.');
  if(kind!=='excitement'){
   assert.equal(scoreCaption.current(),true);
   readingEnabled=false;
   assert.equal(scoreCaption.current(),false);
   assert.equal(context.eventCurrent(),true,'losing the score leaves the spoken selection valid');
   readingEnabled=true;
  }
  if(kind==='signed')assert(h.publications[0][4].event);
  assert.equal(score(),false,'an already shared clip covers the change');
  assert.equal(h.controller.stats().publicationReservations,1);h.controller.stop();
 }
});

test('a score arriving during decode qualification can still accompany the spoken clip when signing begins',async()=>{
 let startSigning,scoreCaption;
 const h=harness({pacing:SCORE_PACING,publish:async(...args)=>{
  await new Promise(resolve=>{startSigning=resolve});
  scoreCaption=args[4].scoreCaption();h.publications.push(args);return true;
 }});
 h.controller.start();await tick();await h.fragments(1,22);
 h.controller.observeTranscript({id:'spoken-first',startMs:27600,endMs:28200,text:'Goal for United!'});
 await h.fragments(23,25);assert(startSigning);
 assert(h.controller.observeScoreChange(23000,27000,37000,undefined,
  {home:'ESP',away:'ENG',fromHome:0,fromAway:0,toHome:0,toAway:1}));
 startSigning();await tick();h.controller.wake();await tick();
 assert.equal(h.publications.length,1);
 assert.equal(h.publications[0][4].hint,'goal');
 assert.equal(displayClipCaption(scoreCaption.text),'The scoreboard showed ESP 0–1 ENG.');
 h.controller.stop();
});

test('confirmed score changes publish after routine and excitement exhaust the speculative allowance',async()=>{
 const h=harness({pacing:{...SCORE_PACING,openingHoldMs:0,firstBaselineMs:0}});h.controller.start();await tick();
 await h.fragments(1,18);
 assert(h.controller.observeExcitement(30000,31000));await h.fragments(19,25);
 assert.deepEqual(h.publications.map(p=>p[4]?.hint),[undefined,'excitement']);
 await h.fragments(26,41);
 assert.equal(h.controller.observeExcitement(62000,66000),false,'speculative allowance is exhausted');
 assert(h.controller.observeScoreChange(62000,66000,76000));await tick();
 const [,objects,duration,,covered]=h.publications[2];
 assert.equal(covered.hint,'scoreboard');
 assert(covered.sourceStartMs<=54000&&covered.sourceEndMs>=66000&&duration>0);
 assert.equal(objects[0].kind,'init');assert(objects.slice(1).every(object=>object.kind==='media'));
 await h.fragments(42,59);
 h.controller.observeTranscript({id:'reserve',startMs:100000,endMs:101000,text:'Penalty awarded.'});
 await h.fragments(60,66);
 assert.deepEqual(h.publications.map(p=>p[4]?.hint),[undefined,'excitement','scoreboard','penalty']);
 assert.equal(h.controller.observeScoreChange(120000,123000,131000),false,'the room-wide limit still applies');
 h.controller.stop();
});

test('an overlapping spoken export that drops the start of the score window leaves the scoreboard clip available',async()=>{
 let ready=false,exports=0;const scoreCaptions=[];
 const h=harness({pacing:SCORE_PACING,ready:()=>ready,publish:async(...args)=>{scoreCaptions.push(args[4]?.scoreCaption?.());h.publications.push(args);return true},remux:async objects=>{
  const sourceStartMs=++exports===1?16000:objects[1].mediaStartMs;
  const sourceEndMs=objects.at(-1).mediaStartMs+objects.at(-1).durationMs;
  return {objects:[...objects],sourceStartMs,sourceEndMs,durationMs:sourceEndMs-sourceStartMs};
 }});
 h.controller.start();await tick();await h.fragments(1,22);
 assert(h.controller.observeScoreChange(23000,27000,37000,undefined,
  {home:'ESP',away:'ENG',fromHome:0,fromAway:0,toHome:0,toAway:1}));
 h.controller.observeTranscript({id:'trimmed-goal',startMs:27500,endMs:28000,text:'Goal for United!'});
 ready=true;h.controller.wake();await tick();h.controller.wake();await tick();
 assert.deepEqual(h.publications.map(p=>p[4]?.hint),['goal','scoreboard']);
 assert.equal(scoreCaptions[0],undefined);
 const context=h.publications[1][4];
 assert(context.sourceStartMs<=15000&&context.sourceEndMs>=27000);
 h.controller.stop();
});

test('unqualified timed fallback explicitly declines the scoreboard cue and keeps recording',async()=>{
 const h=fallbackHarness();await h.start();await h.advance(27000);
 const before=h.controller.stats().publicationReservations;
 assert.equal(h.controller.observeScoreChange(14000,17000,26000),false);
 assert(h.reports.some(s=>s.includes('could not place the scoreboard change')));
 await h.advance(15000);
 assert(!h.publications.some(([caption])=>displayClipCaption(caption)===SCORE_OBSERVATION));
 assert.equal(h.controller.stats().publicationReservations,before);
 assert.equal(h.controller.active,true);h.controller.stop();
});

test('confirmed scoreboard samples annotate an audio clip only inside its exported endpoints',async()=>{
 const score={home:'HAL',away:'MAR',fromHome:0,fromAway:0,toHome:1,toAway:0};
 const boundaries=[];
 for(const [lastOldMonoMs,firstChangedMonoMs,covered] of [[22000,28000,true],[1500,28000,false]]){
  const h=harness({pacing:SCORE_PACING});h.controller.start();await tick();await h.fragments(1,24);
  h.setTime(48000);assert(h.controller.observeFusedGoal(26000,{score,lastOldMonoMs,firstChangedMonoMs}));
  await tick();
  const published=h.publications.find(pub=>pub[4]?.hint==='detected goal');
  assert.ok(published);assert.equal(published[0].startsWith('Score: '),covered);
  boundaries.push([published[4].sourceStartMs,published[4].sourceEndMs]);
  h.controller.stop();
 }
 assert.deepEqual(boundaries[0],boundaries[1]);
});

test('a fused goal keeps the buildup and long reaction even after an overlapping early highlight',async()=>{
 const h=harness({pacing:HIGHLIGHT_PACING,fusedGoals:()=>true});
 h.controller.start();await tick();await h.fragments(1,16);
 h.controller.observeTranscript({id:'early',startMs:14_000,endMs:16_000,text:'He took the penalty.'});
 await tick();assert.deepEqual(h.publications.map(p=>p[4]?.hint),['penalty']);
 // The spoken result arrives late and overlaps the previous highlight, but
 // its full reaction is still open and must not be clipped at the old edge.
 await h.fragments(17,20);
 assert(h.controller.observeFusedGoal(33_000,undefined,{startMs:21_000,endMs:39_000}));
 await h.fragments(21,24);assert.equal(h.publications.length,1);
 await h.fragments(25,25);
 const goal=h.publications.find(p=>p[4]?.hint==='detected goal');
 assert.ok(goal);assert.equal(goal[4].cueMediaStartMs,21_000);assert.equal(goal[4].cueMediaEndMs,39_000);
 assert(goal[4].sourceStartMs<=12_000&&goal[4].sourceEndMs>=48_000);
 assert(goal[2]<=40_000);
 h.controller.stop();
});

test('a commentary-only scoring call uses the highlight window and keeps an audio-hint caption',async()=>{
 const h=harness({pacing:HIGHLIGHT_PACING,fusedGoals:()=>true});
 h.controller.start();await tick();await h.fragments(1,18);
 assert(h.controller.observeScoringCall(31_000,{startMs:27_000,endMs:35_000}));
 await h.fragments(19,23);
 const [caption,,,,context]=h.publications[0];
 assert.match(caption,/audio hint: goal/);
 assert.equal(context.hint,'goal');
 assert(context.sourceStartMs<=13_000&&context.sourceEndMs>=46_000);
 h.controller.stop();
});

test('a corroborating delayed call prefers the buildup and supersedes a queued commentary-only cut',async()=>{
 let ready=false;
 const h=harness({pacing:HIGHLIGHT_PACING,fusedGoals:()=>true,ready:()=>ready});
 h.controller.start();await tick();await h.fragments(1,32);
 const evidence={startMs:45_000,endMs:52_000};
 assert(h.controller.observeScoringCall(49_000,evidence));
 assert.equal(h.controller.stats().pending,1);
 assert(h.controller.observeFusedGoal(49_000,undefined,evidence,true));
 ready=true;await h.fragments(33,33);
 assert.equal(h.publications.length,1);
 const [caption,,,,context]=h.publications[0];
 assert.match(caption,/Possible goal detected/);
 assert.equal(context.hint,'detected goal');
 assert(context.sourceStartMs<=21_000&&context.sourceEndMs>=57_000);
 h.controller.stop();
});

test('a sustained roar after the scoring call leaves enough room to see the run-up',async()=>{
 const h=harness({pacing:HIGHLIGHT_PACING,fusedGoals:()=>true});
 h.controller.start();await tick();await h.fragments(1,31);
 assert(h.controller.observeFusedGoal(38_000,undefined,{startMs:38_000,endMs:62_000}));
 await tick();
 const goal=h.publications.find(p=>p[4]?.hint==='detected goal');
 assert.ok(goal);
 assert(goal[4].sourceStartMs<=24_000,'keeps at least fourteen seconds before the result call');
 assert(goal[4].sourceEndMs>=60_000,'keeps the first twenty-two seconds of celebration');
 assert(goal[2]<=40_000);
 h.controller.stop();
});

test('beside the stream no routine clip is cut, and a goal still gets its clip (ADR-130)',async()=>{
  const settings={routineClips:false,clipsPerWindow:3,ordinaryClipsPerWindow:2,windowMs:900_000};
  const pacing=highlightPacing(settings);
  assert.equal(pacing.routine,false);assert.equal(pacing.limit,3);assert.equal(pacing.lowPriorityLimit,2);assert.equal(pacing.windowMs,900_000);assert.equal(pacing.keepRoomForGoals,true);
  const h=harness({pacing});h.controller.start();await tick();
  // Five quiet minutes of fragments: the fuller page would have cut several clips by now.
  await h.fragments(1,150);await tick();
  assert.equal(h.publications.length,0,'nothing is cut because time has passed');
  h.setTime(300000);h.controller.observeTranscript({id:'g',startMs:297800,endMs:298200,text:'Goal for United!'});await tick();
  await h.fragments(151,160);await tick();
  assert.equal(h.publications.length,1,'the goal is cut');
  assert.equal(h.publications[0][4].hint,'goal');
  await h.fragments(161,260);await tick();
  assert.equal(h.publications.length,1,'and no routine clip follows it');
  h.controller.stop();
  // The fuller page is unchanged: the same quiet passage is cut on its timer.
  const full=harness({pacing:RICHER_PACING});full.controller.start();await tick();await full.fragments(1,150);await tick();
  assert.ok(full.publications.length>=1,'the fuller cadence still cuts routine clips');full.controller.stop();
});
test('the allowance beside the stream keeps a slot that only a goal can use (ADR-130)',()=>{
  let mono=0;const pacing=highlightPacing({routineClips:false,clipsPerWindow:3,ordinaryClipsPerWindow:2,windowMs:900_000});
  const budget=createClipPublicationBudget(pacing,()=>({mono,wall:mono}));
  assert.equal(budget.reserve(true),true);assert.equal(budget.reserve(true),true);
  assert.equal(budget.reserve(true),false,'a third near thing waits');
  assert.equal(budget.reserve(false),true,'a goal still fits');
  assert.equal(budget.reserve(false),false,'three in fifteen minutes is the most');
  mono=900_001;assert.equal(budget.reserve(true),true,'the window moves on');
});

// The Pixel retest of 4 December: the recogniser heard "Gulfo Green United" for "Goal for Green United", the event
// detector reported nothing, and the sparse page sent the phone no clip of the goal.
const SPARSE=()=>highlightPacing({routineClips:false,clipsPerWindow:3,ordinaryClipsPerWindow:2,windowMs:900_000});
const sparseFootball=(extra={})=>harness({pacing:SPARSE(),fusedGoals:()=>true,chanceCues:()=>true,initDelay:500,...extra});
test('a goal the recogniser mishears is still cut once from the confirmed scoreboard change (ADR-130)',async()=>{
  const h=sparseFootball();
  h.setTime(1000);h.controller.start();await tick();await h.fragments(1,22);
  h.controller.observeTranscript({id:'misheard',startMs:24000,endMs:29000,text:'Gulfo Green United, Green United now let Blue City by two goals to one.'});await tick();
  assert.equal(h.publications.length,0,'the misheard call selects nothing, as on the phone');
  const score={home:'GRN',away:'BLU',fromHome:1,fromAway:1,toHome:2,toAway:1};
  assert.equal(h.controller.observeScoreChange(19000,28000,39000,undefined,score),true,'the scoreboard change is accepted with speech present');
  await tick();
  assert.equal(h.publications.length,1);
  const context=h.publications[0][4];
  assert.equal(context.hint,'scoreboard');
  assert.ok(context.sourceStartMs<=14500&&context.sourceEndMs>=27000,'the lead-in to the goal and the change are in the clip');
  assert.equal(h.controller.observeScoreChange(19000,28000,41000,undefined,score),false,'a second confirmation is not a second clip');
  // Later cues about the same play do not cut it again.
  h.controller.observeTranscript({id:'late',startMs:26000,endMs:30000,text:'The referee points to the penalty spot.'});await tick();
  await h.fragments(23,40);await tick();
  assert.equal(h.publications.length,1,'the goal is in the feed once');
  await h.fragments(41,200);await tick();
  assert.equal(h.publications.length,1,'and five quiet minutes add nothing');
  h.controller.stop();
});
test('the speech fallback and confirmed frames share one goal clip with the fuller speech span',async()=>{
  let scoreCaption;
  const h=sparseFootball({publish:async(...args)=>{
    scoreCaption=args[4].scoreCaption();
    scoreCaption?.committed?.();
    h.publications.push(args);
    return true;
  }});
  h.setTime(1000);h.controller.start();await tick();await h.fragments(1,22);
  assert(h.controller.observeScoringCall(25000,{startMs:25000,endMs:30000}));
  const score={home:'GRN',away:'BLU',fromHome:1,fromAway:1,toHome:2,toAway:1};
  assert(h.controller.observeScoreChange(14000,26500,27900,()=>true,score));
  await h.fragments(23,34);await tick();
  assert.equal(h.publications.length,1,'both cues share the same play');
  assert.equal(h.publications[0][4].hint,'goal');
  assert.equal(scoreCaption?.text,'Score: GRN BLU 1-1>2-1');
  assert.ok(h.publications[0][4].sourceEndMs>30000,'the complete spoken call remains in the clip');
  h.controller.stop();
});
test('on the sparse football page a penalty, a sending-off, the final whistle and a clear chance are each cut; pressure and replays are not',async()=>{
  for(const [text,hint] of [['The referee points to the penalty spot.','penalty'],['That is a red card for Okafor.','red card'],['There goes the final whistle.','final whistle'],['Rossi is through on goal and the shot is saved!','chance']]){
    const h=sparseFootball();
    h.setTime(1000);h.controller.start();await tick();await h.fragments(1,13);
    h.setTime(26000);h.controller.observeTranscript({id:'cue',startMs:23800,endMs:24200,text});await tick();
    await h.fragments(14,22);await tick();
    assert.deepEqual(h.publications.map(p=>p[4].hint),[hint],text);
    h.controller.stop();
  }
  for(const text of ['United are keeping the ball well in midfield.','Let us see that chance again on the replay, the shot was saved.','If he scores here it would be some story.','After the final whistle, the earlier passing move showed how Green United made space in midfield.','The home crowd wants a penalty.',
    'When the final whistle goes we can look at the standings.','At the other ground there goes the final whistle.',
    'There goes the final whistle?','They will keep pressing right to the final whistle.']){
    const h=sparseFootball();
    h.setTime(1000);h.controller.start();await tick();await h.fragments(1,13);
    h.setTime(26000);h.controller.observeTranscript({id:'quiet',startMs:23800,endMs:24200,text});await tick();
    await h.fragments(14,40);await tick();
    assert.equal(h.publications.length,0,text);
    h.controller.stop();
  }
});
test('outside football the sparse page cuts a sound surge once, keeps to two ordinary clips in fifteen minutes, and cuts nothing in a quiet programme',async()=>{
  // A music show or a talk: no football cues, no routine clips.
  const h=harness({pacing:SPARSE(),initDelay:500});
  h.setTime(1000);h.controller.start();await tick();await h.fragments(1,150);await tick();
  assert.equal(h.publications.length,0,'five quiet minutes cut nothing');
  // A new song starts: the sound rises. Two cues for the same swell are one clip.
  h.setTime(300_000);
  assert.equal(h.controller.observeExcitement(294_000,298_000),true);
  assert.equal(h.controller.observeExcitement(295_000,299_000),false,'a second cue for the same moment is not a second clip');
  await h.fragments(151,160);await tick();
  assert.deepEqual(h.publications.map(p=>p[4].hint),['excitement']);
  // A second moment a minute later uses the second ordinary slot; a third within the window is refused.
  await h.fragments(161,190);h.setTime(380_000);assert.equal(h.controller.observeExcitement(374_000,378_000),true);
  await h.fragments(191,200);await tick();
  assert.equal(h.publications.length,2);
  await h.fragments(201,230);h.setTime(460_000);assert.equal(h.controller.observeExcitement(454_000,458_000),false,'the third ordinary moment in fifteen minutes is not cut');
  await h.fragments(231,260);await tick();
  assert.equal(h.publications.length,2);
  h.setTime(520_000);
  assert.equal(h.controller.observeScene({kind:'title',title:'First Light',startMonoMs:516_000,endMonoMs:519_000},()=>true),true,
    'a confirmed programme title can still use the reserved slot');
  await h.fragments(261,270);await tick();
  assert.equal(h.publications.length,3);
  h.controller.stop();
});

test('sparse Editor capture can still cut the recorded vote at the measured publication time',async()=>{
 for(const longer of [false,true]){
  let recording;
  const h=harness({retainEditorContext:()=>longer,recordingStarted:r=>recording=r.recordingId,
   pacing:{baselineMs:600000,openingHoldMs:600000,firstBaselineMs:600000,limit:3,windowMs:900000}});
  h.controller.start();await tick();await h.fragments(1,47,80000);h.setTime(94254);
  const vote={kind:'other',recordingId:recording,continuity:7,startMs:25750,endMs:30490,
   transcriptStartMs:25750,transcriptEndMs:30490,precision:'estimated',uncertaintyMs:1000,
   evidence:[{transcriptSignature:'vote-proof'}]};
  assert.equal(h.controller.retainsEvent(recording,24750,31490),longer);
  assert.equal(h.controller.offerEvent(vote,()=>true),longer);
  await tick();
  assert.equal(h.publications.length,longer?1:0);
  if(longer){
   const context=h.publications[0][4];
   assert.ok(context.sourceStartMs<=25750&&context.sourceEndMs>=30490);
   assert.ok(context.sourceEndMs<66750,'the agenda change stays outside the vote cut');
  }
  h.controller.stop();
 }
});

test('a signed civic clip suppresses queued sound from its retained context only',async()=>{
 let recording,release,started=false;
 const h=harness({retainEditorContext:()=>true,pacing:SPARSE(),recordingStarted:r=>recording=r.recordingId,
  publish:async(...args)=>{
   if(args[4]?.event){started=true;await new Promise(resolve=>{release=resolve})}
   h.publications.push(args);return true;
  }});
 try{
  h.controller.start();await tick();await h.fragments(1,24);
  const vote={kind:'other',recordingId:recording,continuity:7,startMs:25689,endMs:30449,
   transcriptStartMs:25689,transcriptEndMs:30449,precision:'estimated',uncertaintyMs:1000,
   evidence:[{transcriptSignature:'vote-evidence'}]};
  assert.equal(h.controller.offerEvent(vote,()=>true,true),true);
  await tick();assert.equal(started,true);
  assert.equal(h.controller.observeExcitement(36689,40929),true);
  await h.fragments(25,30);
  release();await tick();h.controller.wake();await tick();
  assert.equal(h.publications.length,1,'the sound cue was already covered by the verified vote clip');
  assert.ok(h.publications[0][4].sourceEndMs>=40929);
  assert.equal(h.controller.observeExcitement(36800,40700),false,'a later copy of the sound cue is covered too');
  await h.fragments(31,36);
  assert.equal(h.controller.observeExcitement(66689,70449),true);
  await h.fragments(37,45);
  assert.equal(h.publications.length,2,'a later sound cue outside the clip still gets a selection');
 }finally{release?.();h.controller.stop()}
});

test('a scoring call settled late is cut for as long as the footage is held: 38 seconds, or 68 with Editor context',async()=>{
 const call=async(options,callMs)=>{
  const h=harness({pacing:HIGHLIGHT_PACING,fusedGoals:()=>true,...options});
  h.controller.start();await tick();await h.fragments(1,40);h.setTime(80_000);
  const asked=h.controller.observeScoringCall(callMs,{startMs:callMs-10_000,endMs:callMs+12_000});
  h.controller.stop();
  return asked;
 };
 assert.equal(await call({},45_000),true,'35 seconds old');
 assert.equal(await call({},36_000),false,'44 seconds old: the ordinary minute no longer holds the approach');
 assert.equal(await call({retainEditorContext:()=>true},36_000),true,'44 seconds old, with the longer footage kept for the Editor');
 assert.equal(await call({retainEditorContext:()=>true},10_000),false,'70 seconds old');
});

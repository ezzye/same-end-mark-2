// Compatibility regressions retain the former short round; production-duration tests live in longer-moments.test.mjs.
import {readFile} from 'node:fs/promises';
const shortRound={name:'short-round-regressions',setup(b){b.onLoad({filter:/\/clip-policy\.ts$/},async args=>({contents:(await readFile(args.path,'utf8')).replace('MOMENT_DRAFT_MS = 30_000','MOMENT_DRAFT_MS = 10_000'),loader:'ts'}))}};
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({entryPoints:['src/clip-context-moments.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[shortRound]});
const {createClipContextMoments}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
class Track extends EventTarget { constructor(kind){super();this.kind=kind;this.readyState='live'} stop(){this.readyState='ended'} }
class Stream extends EventTarget {
  constructor(tracks=[new Track('video'),new Track('audio')]){super();this.tracks=tracks}
  getTracks(){return this.tracks} getVideoTracks(){return this.tracks.filter(t=>t.kind==='video')}
  getAudioTracks(){return this.tracks.filter(t=>t.kind==='audio')}
  clone(){return new Stream(this.tracks.map(t=>new Track(t.kind)))}
}
globalThis.MediaStream=Stream;
const tick=async()=>{for(let i=0;i<12;i++)await Promise.resolve()};
function harness(extra={}){
  let time=0, options, chooseCount=0;let master=new Stream();const publications=[],calls=[],sources=[];
  const base={track:'muxed',mime:'video/mp4; codecs="avc1.42001e, mp4a.40.2"',codecConfigId:'a'};
  const object=(sequence,size=32)=>({...base,kind:sequence?'media':'init',sequence,mediaStartMs:sequence?(sequence-1)*2000:0,durationMs:sequence?2000:0,bytes:new Uint8Array(size)});
  const deps={captureEarliest:()=>time,choose:()=>{chooseCount++;if(master.getTracks().some(t=>t.readyState!=='live'))master=new Stream();return Promise.resolve(master)},publisher:async(stream,o)=>{calls.push(stream);options=o;time+=extra.initDelay||0;await o.onObject(object(0));return {stop:async()=>{if(extra.fallbackMedia && calls.length>1)await o.onObject({...object(1),durationMs:10000})}}},
    publish:async(...args)=>{publications.push(args);return true},capacity:()=>({used:0,count:0,busy:false}),current:()=>true,ready:()=>true,sourceChanged:x=>sources.push(x),changed:()=>{},
    now:()=>({mono:time,wall:1_700_000_000_000+time}),setTimer:()=>1,clearTimer:()=>{},
    remux:async objects=>({objects:[...objects],durationMs:objects.at(-1).mediaStartMs+objects.at(-1).durationMs-objects[1].mediaStartMs,sourceStartMs:objects[1].mediaStartMs,sourceEndMs:objects.at(-1).mediaStartMs+objects.at(-1).durationMs}),...extra};
  const controller=createClipContextMoments(deps);
  return {controller,master,publications,calls,sources,object,get options(){return options},get chooseCount(){return chooseCount},setTime:n=>{time=n},
    async fragments(first,last,size=32){for(let i=first;i<=last;i++){time=i*2000;await options.onObject(object(i,size));await tick()}}};
}

test('event admission uses retained recording and declines stale evidence without stopping baseline',async()=>{let recording;const h=harness({recordingStarted:r=>{recording=r.recordingId}});h.controller.start();await tick();await h.fragments(1,15);const baseline=h.publications.length;let valid=true;const event={recordingId:recording,startMs:12000,endMs:13000,uncertaintyMs:0,transcriptStartMs:12000,transcriptEndMs:13000,evidence:[{transcriptSignature:'a'}]};assert(h.controller.retainsEvent(recording,12000,13000));assert(h.controller.offerEvent(event,()=>valid));await tick();assert.equal(h.publications.length,baseline+1);assert.match(h.publications.at(-1)[0],/Selected from programme commentary/);assert.equal(h.controller.offerEvent(event,()=>true),false);assert.equal(h.controller.offerEvent({...event,recordingId:'different'},()=>true),false);h.controller.stop()});

test('event revision change during remux prevents publication',async()=>{let recording,finish,defer=false,valid=true;const h=harness({recordingStarted:r=>{recording=r.recordingId},remux:async objects=>{if(defer)return await new Promise(resolve=>finish=()=>resolve({objects:[...objects],durationMs:objects.at(-1).mediaStartMs+objects.at(-1).durationMs-objects[1].mediaStartMs,sourceStartMs:objects[1].mediaStartMs,sourceEndMs:objects.at(-1).mediaStartMs+objects.at(-1).durationMs}));return {objects:[...objects],durationMs:objects.at(-1).mediaStartMs+objects.at(-1).durationMs-objects[1].mediaStartMs,sourceStartMs:objects[1].mediaStartMs,sourceEndMs:objects.at(-1).mediaStartMs+objects.at(-1).durationMs}}});h.controller.start();await tick();await h.fragments(1,15);const baseline=h.publications.length;defer=true;const event={recordingId:recording,startMs:12000,endMs:13000,uncertaintyMs:0,transcriptStartMs:12000,transcriptEndMs:13000,evidence:[{transcriptSignature:'a'}]};assert(h.controller.offerEvent(event,()=>valid));assert(finish);valid=false;finish();await tick();assert.equal(h.publications.length,baseline);assert(h.controller.active);h.controller.stop()});

test('waiting suggestion wakes on new retained fragments and stale waiting suggestion is discarded',async()=>{
 for(const stale of [false,true]){let recording,valid=true;const h=harness({recordingStarted:r=>{recording=r.recordingId}});h.controller.start();await tick();await h.fragments(1,10);const n=h.publications.length;
 const event={recordingId:recording,startMs:17000,endMs:18000,uncertaintyMs:0,transcriptStartMs:17000,transcriptEndMs:18000,evidence:[{transcriptSignature:'wait-'+stale}]};
 assert(h.controller.offerEvent(event,()=>valid));await tick();assert.equal(h.publications.length,n);valid=!stale;await h.fragments(11,17);await tick();
 assert.equal(h.publications.length,n+(stale?0:1));if(!stale)assert.match(h.publications.at(-1)[0],/Selected from programme commentary/);h.controller.stop();}
});

test('post deadline is from receipt and publishes only actually retained partial context',async()=>{
 let recording;const h=harness({recordingStarted:r=>{recording=r.recordingId}});h.controller.start();await tick();await h.fragments(1,10);
 const event={recordingId:recording,startMs:17000,endMs:19500,uncertaintyMs:0,transcriptStartMs:17000,transcriptEndMs:19500,evidence:[{transcriptSignature:'early-delivery'}]};
 const selected=()=>h.publications.filter(p=>p[4]?.event);assert(h.controller.offerEvent(event,()=>true));
 h.setTime(34999);h.controller.wake();await tick();assert.equal(selected().length,0);
 h.setTime(35000);h.controller.wake();await tick();assert.equal(selected().length,1);const context=selected()[0][4];assert.equal(context.coverage,'partial');assert(context.sourceStartMs<=17000&&context.sourceEndMs>=19500&&context.sourceEndMs<=20000);
 // Delayed fragments arrive without rewinding the capture clock.
 for(let i=11;i<=17;i++){await h.options.onObject(h.object(i));await tick()}
 h.setTime(36000);await h.options.onObject(h.object(18));await tick();assert.equal(selected().length,1,'a later fragment cannot silently replace the already published partial clip');h.controller.stop();
});

test('delayed selection cannot recover an evicted cue and regular recording continues',async()=>{
 let recording;const h=harness({recordingStarted:r=>{recording=r.recordingId}});h.controller.start();await tick();await h.fragments(1,40);
 const event={recordingId:recording,startMs:12000,endMs:16000,uncertaintyMs:0,transcriptStartMs:12000,transcriptEndMs:16000,evidence:[{transcriptSignature:'late-provider'}]};
 assert.equal(h.controller.retainsEvent(recording,12000,16000),false);assert.equal(h.controller.offerEvent(event,()=>true),false);assert(h.publications.length>0);assert(h.controller.active);h.controller.stop();
});

test('an exported packet range missing the selected cue cannot publish an event or provenance',async()=>{
 for(const edge of ['start','end']){
  let recording,trim=false;const h=harness({recordingStarted:r=>{recording=r.recordingId},remux:async objects=>{
   const sourceStartMs=trim&&edge==='start'?12006:objects[1].mediaStartMs,sourceEndMs=trim&&edge==='end'?12994:objects.at(-1).mediaStartMs+objects.at(-1).durationMs;
   return {objects:[...objects],durationMs:sourceEndMs-sourceStartMs,sourceStartMs,sourceEndMs};
  }});h.controller.start();await tick();await h.fragments(1,15);trim=true;
  const event={recordingId:recording,startMs:12000,endMs:13000,uncertaintyMs:0,transcriptStartMs:12000,transcriptEndMs:13000,evidence:[{transcriptSignature:'trim-'+edge}]};
  assert(h.controller.offerEvent(event,()=>true));await tick();assert.equal(h.publications.filter(p=>p[4]?.event).length,0);assert(h.controller.active);h.controller.stop();
 }
});

test('a valid exported cue within rounding allowance remains eligible',async()=>{
 for(const edge of ['start','end']){
  let recording,trim=false;const h=harness({recordingStarted:r=>{recording=r.recordingId},remux:async objects=>{
   const sourceStartMs=trim&&edge==='start'?12005:objects[1].mediaStartMs,sourceEndMs=trim&&edge==='end'?12995:objects.at(-1).mediaStartMs+objects.at(-1).durationMs;
   return {objects:[...objects],durationMs:sourceEndMs-sourceStartMs,sourceStartMs,sourceEndMs};
  }});h.controller.start();await tick();await h.fragments(1,15);trim=true;
  const event={recordingId:recording,startMs:12000,endMs:13000,uncertaintyMs:0,transcriptStartMs:12000,transcriptEndMs:13000,evidence:[{transcriptSignature:'rounding-'+edge}]};
  assert(h.controller.offerEvent(event,()=>true));await tick();assert.equal(h.publications.filter(p=>p[4]?.event).length,1);h.controller.stop();
 }
});

test('exported follow-through trimmed beyond rounding is labelled partial while keeping the cue',async()=>{
 let recording,trim=false;const h=harness({recordingStarted:r=>{recording=r.recordingId},remux:async objects=>{
  const sourceStartMs=trim?6000:objects[1].mediaStartMs,sourceEndMs=trim?40000:objects.at(-1).mediaStartMs+objects.at(-1).durationMs;
  return {objects:[...objects],durationMs:sourceEndMs-sourceStartMs,sourceStartMs,sourceEndMs};
 }});h.controller.start();await tick();await h.fragments(1,25);trim=true;
 const event={recordingId:recording,startMs:20000,endMs:26000,uncertaintyMs:0,transcriptStartMs:20000,transcriptEndMs:26000,evidence:[{transcriptSignature:'trimmed-context'}]};
 assert(h.controller.offerEvent(event,()=>true));await tick();const selected=h.publications.filter(p=>p[4]?.event);assert.equal(selected.length,1);assert.equal(selected[0][4].coverage,'partial');assert.match(selected[0][0],/partial context/);assert(selected[0][4].sourceStartMs<=20000&&selected[0][4].sourceEndMs>=26000);h.controller.stop();
});

test('event and local hint arbitrate the same interval in either order, but retain close separate incidents',async()=>{
 for(const eventFirst of [false,true]){let recording,ready=false;const h=harness({recordingStarted:r=>recording=r.recordingId,ready:()=>ready});h.controller.start();await tick();await h.fragments(1,15);
 const event={recordingId:recording,startMs:12000,endMs:13000,uncertaintyMs:0,transcriptStartMs:12000,transcriptEndMs:13000,evidence:[{transcriptSignature:'shared'}]};
 const hint=()=>h.controller.observeTranscript({id:'hint',startMs:12000,endMs:13000,text:'A penalty is awarded'});
 if(eventFirst){assert(h.controller.offerEvent(event,()=>true));hint()}else{hint();assert.equal(h.controller.offerEvent(event,()=>true),false,'a pending local hint cannot be displaced by later Editor evidence')}
 ready=true;h.controller.wake();await tick();h.controller.wake();await tick();assert.equal(h.publications.filter(p=>p[4]?.event||p[4]?.hint).length,1);h.controller.stop();}
});

test('a baseline that covers the cue but not its desired context does not suppress it',async()=>{
 let recording;const h=harness({recordingStarted:r=>recording=r.recordingId});h.controller.start();await tick();await h.fragments(1,15);
 const event={recordingId:recording,startMs:2000,endMs:3000,uncertaintyMs:0,transcriptStartMs:2000,transcriptEndMs:3000,evidence:[{transcriptSignature:'covered'}]};
 assert(h.controller.offerEvent(event,()=>true));h.setTime(45000);h.controller.wake();await tick();assert.equal(h.publications.filter(p=>p[4]?.event).length,1);h.controller.stop();
});

test('an overlapping event waits for a pinned hint and survives its failed publication',async()=>{
 for(const fail of [false,true]){let recording,release,held=false;const h=harness({recordingStarted:r=>recording=r.recordingId,publish:async(...args)=>{if(args[4]?.hint&&!held){held=true;await new Promise(resolve=>release=resolve);if(fail)throw Error('failed')}h.publications.push(args);return true}});
 h.controller.start();await tick();await h.fragments(1,15);h.controller.observeTranscript({id:'held',startMs:12000,endMs:13000,text:'penalty'});await tick();assert(release);
 const e={recordingId:recording,startMs:12000,endMs:13000,uncertaintyMs:0,transcriptStartMs:12000,transcriptEndMs:13000,evidence:[{transcriptSignature:'held-event'}]};assert(h.controller.offerEvent(e,()=>true));release();await tick();h.controller.wake();await tick();assert.equal(h.publications.filter(p=>p[4]?.event).length,fail?1:0);h.controller.stop();}
});

test('a no-op publication does not suppress a retry of the same event',async()=>{
 let recording,noOp=true;const h=harness({recordingStarted:r=>recording=r.recordingId,publish:async(...args)=>{if(args[4]?.event&&noOp){noOp=false;return undefined}h.publications.push(args);return true}});
 h.controller.start();await tick();await h.fragments(1,15);const e={recordingId:recording,startMs:12000,endMs:13000,uncertaintyMs:0,transcriptStartMs:12000,transcriptEndMs:13000,evidence:[{transcriptSignature:'retry'}]};
 assert(h.controller.offerEvent(e,()=>true));await tick();assert.equal(h.publications.filter(p=>p[4]?.event).length,0);assert(h.controller.offerEvent(e,()=>true));await tick();assert.equal(h.publications.filter(p=>p[4]?.event).length,1);h.controller.stop();
});

test('separate nearby transcript intervals can each select a moment',async()=>{
 let recording;const h=harness({recordingStarted:r=>recording=r.recordingId});h.controller.start();await tick();await h.fragments(1,20);
 const event=(start,end,id)=>({recordingId:recording,startMs:start,endMs:end,uncertaintyMs:0,transcriptStartMs:start,transcriptEndMs:end,evidence:[{transcriptSignature:id}]});
 assert(h.controller.offerEvent(event(12000,13000,'first'),()=>true));await tick();assert(h.controller.offerEvent(event(14000,15000,'second'),()=>true));await tick();assert.equal(h.publications.filter(p=>p[4]?.event).length,2);h.controller.stop();
});

test('an invalidated Editor offer cannot steal a separately selected local cue',async()=>{
 let recording,ready=false,valid=true;const h=harness({recordingStarted:r=>recording=r.recordingId,ready:()=>ready});h.controller.start();await tick();await h.fragments(1,10);
 h.controller.observeTranscript({id:'independent',startMs:17000,endMs:18000,text:'Goal for United!'});
 const event={recordingId:recording,startMs:17000,endMs:18000,uncertaintyMs:0,transcriptStartMs:17000,transcriptEndMs:18000,evidence:[{transcriptSignature:'candidate'}]};
 assert.equal(h.controller.offerEvent(event,()=>valid),false);valid=false;ready=true;await h.fragments(11,17);await tick();
 const selected=h.publications.filter(p=>p[4]?.hint||p[4]?.event);assert.equal(selected.length,1);assert.equal(selected[0][4].hint,'goal');assert.equal(selected[0][4].event,undefined);h.controller.stop();
});

test('signed decision replaces an overlapping sound-only cue while preserving other signed decisions',async()=>{
 let recording,ready=false;const h=harness({recordingStarted:r=>recording=r.recordingId,ready:()=>ready,pacing:{baselineMs:600000,openingHoldMs:120000,firstBaselineMs:600000,windowMs:600000,limit:4,lowPriorityLimit:2}});h.controller.start();await tick();await h.fragments(1,15);
 assert(h.controller.observeExcitement(28000,29000));const event={recordingId:recording,startMs:28000,endMs:29000,uncertaintyMs:0,transcriptStartMs:28000,transcriptEndMs:29000,evidence:[{transcriptSignature:'signed-goal'}]};
 assert(h.controller.offerEvent(event,()=>true),'signed evidence supersedes a waiting sound-only candidate');assert.equal(h.controller.offerEvent({...event,evidence:[{transcriptSignature:'duplicate'}]},()=>true),false,'a pending signed event cannot be displaced');
 await h.fragments(16,23);ready=true;h.controller.wake();await tick();assert.equal(h.publications.filter(p=>p[4]?.event).length,1);assert.equal(h.publications.filter(p=>p[4]?.hint==='excitement').length,0);h.controller.stop();
});

test('a verified dialogue decision replaces a quiet picture cue and uses the sampled cut for post-roll',async()=>{
 let recording,ready=false;
 const h=harness({
  recordingStarted:r=>recording=r.recordingId,ready:()=>ready,spokenCues:()=>false,
  eventPadding:(start,end)=>{assert.deepEqual([start,end],[24000,27000]);return {beforeMs:6000,afterMs:4500}},
  pacing:{baselineMs:600000,openingHoldMs:120000,firstBaselineMs:600000,windowMs:600000,limit:4,lowPriorityLimit:2},
 });
 h.controller.start();await tick();await h.fragments(1,16);
 assert(h.controller.observeScene({kind:'cut',startMonoMs:24000,endMonoMs:30000},()=>true));
 h.controller.observeTranscript({id:'fictional-confession',startMs:24000,endMs:27000,text:'I burned the letter, Nora. I did not want him to read it.'});
 const event={kind:'other',recordingId:recording,startMs:24000,endMs:27000,uncertaintyMs:0,transcriptStartMs:24000,transcriptEndMs:27000,evidence:[{transcriptSignature:'signed-fictional-confession'}]};
 assert(h.controller.offerEvent(event,()=>true));
 await h.fragments(17,20);ready=true;h.controller.wake();await tick();
 assert.equal(h.publications.length,1);
 const published=h.publications[0][4];
 assert.equal(published.event.evidence[0].transcriptSignature,'signed-fictional-confession');
 assert.equal(published.sourceStartMs,18000);
 assert.equal(published.sourceEndMs,32000);
 h.controller.stop();
});

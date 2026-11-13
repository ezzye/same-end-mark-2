import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {build} from 'esbuild';
globalThis.crypto ??= webcrypto;
const built=await build({stdin:{contents:"export {createAdaptiveRetainedAudio} from './src/adaptive-retained-audio';export {createProgrammePlayback} from './src/programme-playback';export {signAudioRenditionHead} from './src/live-audio-rendition-contract';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createAdaptiveRetainedAudio,createProgrammePlayback,signAudioRenditionHead}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const pair=await crypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify']);
const key=Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url');
const map={timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000};
async function head(profile,epoch){return signAudioRenditionHead({type:'live-audio-rendition-head',version:2,roomId:'room',sourceKey:key,recordingId:'R'.repeat(43),epochId:epoch.repeat(43),profile,sequence:1,issuedAtMs:100000,expiresAtMs:115000,state:'running',map,init:[100,'1'.repeat(40),'2'.repeat(64)],media:[[1,0,48000,100,'3'.repeat(40),'4'.repeat(64)]]},pair.privateKey)}
function fixture(diagnostics=false){
 const slots=[],events=[];let grant=true,grantSource=()=>grant,statusReads=0,ownerReads=0,grantReads=0;
 const element=()=>({muted:true,paused:true});
 function makeBridge(o){
  const candidate=o.startAtSourceSeconds!==undefined;
  const state={closed:false,suspended:false,receiveFenced:false,failed:null,begun:true,identity:{recordingId:'R'.repeat(43),epochId:(candidate?'B':'A').repeat(43),profile:o.profile},receiver:{ledger:{cursor:candidate?o.startAtSourceSeconds:0,receivedEdge:6,hasReservation:false}},playback:{phase:'ready',positioned:true,sourceCurrentTime:candidate?o.startAtSourceSeconds:0,native:{buffered:[[0,10]]},completion:null,localDrain:null}};
  const b={status:()=>{statusReads++;return state},updateHead:()=>{},tick(){},async fenceReception(){state.receiveFenced=true;return {sequence:6}},beginLocalDrain(){events.push('drain');state.playback.localDrain={endSignalled:false}},pause(){o.element.paused=true;state.playback.phase='paused'},pauseCommitted:()=>o.element.paused,
   setMuted(v){if(!v&&!o.canConsume())throw Error('grant');events.push(v?'mute':'unmute');o.element.muted=v},async play(){if(!o.canConsume()||o.element.muted)throw Error('grant');events.push('play');if(b.playGate)await b.playGate;if(!o.canConsume()||o.element.muted)throw Error('grant');o.element.paused=false;state.playback.phase='playing'},
   previewReservation:()=>({ok:true,reservedBytes:100}),reserve:()=>({ok:true,lease:{release:()=>true}}),async close(){if(b.closeGate)await b.closeGate;state.closed=true},async whenSettled(){return {verified:true}},resumeReception(){state.receiveFenced=false},async suspendTransport(){state.suspended=true;o.element.paused=true},rebindTransport(){state.suspended=false;state.receiveFenced=false},async restartReceptionAfterDrain(){state.suspended=false;state.receiveFenced=false;o.element.muted=true},async quiesceReception(){state.receiveFenced=true;return {verified:true,tail:{sequence:6},operationalError:null}}};
  slots.push({o,state,b});return b;
 }
 const primary=element(),alternate=element();const c=createAdaptiveRetainedAudio({diagnostics:diagnostics?{elements:[{element:primary,id:'primary'},{element:alternate,id:'alternate'}]}:undefined,roomId:'room',sourceKey:key,initialProfile:'aac96',primaryElement:primary,alternateElement:()=>alternate,makeBridge,ownerCurrent:()=>{ownerReads++;return true},canConsumeProgramme:()=>{grantReads++;return grantSource()},now:()=>100001,sourceEnvelope:{maxBytesPerSecond:100,burstBytes:0,minFragmentSeconds:1},transport:{current:()=>true,requester:'viewer',fetch:async()=>new Uint8Array(),request:async()=>{},fetchHistory:async()=>new Uint8Array()},onReservationExhausted(){}});
 return {c,slots,events,reads:()=>({status:statusReads,owner:ownerReads,grant:grantReads}),grant:v=>grant=v,grantSource:fn=>grantSource=fn};
}
const turn=()=>new Promise(r=>setImmediate(r));
test('prepared candidate waits for old local E then Programme play transfers sole grant',async()=>{
 const f=fixture(),a=await head('aac96','A'),b=await head('aac48mono','B');
 try{f.c.updateHead('aac96',a);f.c.updateHead('aac48mono',b);f.c.setMuted(false);await f.c.play();
  assert.equal(f.c.requestProfile('aac48mono'),true);await turn();f.c.tick();assert.equal(f.c.qualityStatus().stage,'draining');
  assert.equal(f.slots[0].o.element.muted,false);assert.equal(f.slots[1].o.element.muted,true);
  f.slots[0].state.receiver.ledger.cursor=6;f.slots[0].state.playback.phase='ended';f.slots[0].state.playback.completion='local-drain';f.slots[0].o.element.paused=true;
  assert.equal(f.c.programmeAvailability().startReady,true);await f.c.play();assert.equal(f.c.qualityStatus().profile,'aac48mono');
  assert.equal(f.slots[0].o.element.muted,true);assert.equal(f.slots[1].o.element.muted,false);assert.equal(f.slots[0].state.closed,true);
 }finally{await f.c.close()}
});
test('clip lease belongs to paused candidate while old cursor remains committed',async()=>{
 const f=fixture();try{f.c.updateHead('aac96',await head('aac96','A'));f.c.updateHead('aac48mono',await head('aac48mono','B'));f.c.setMuted(false);await f.c.play();
  assert(f.c.requestProfile('aac48mono'));await turn();f.c.tick();f.c.pause();assert(f.c.pauseCommitted());
  const lease=f.c.reserve({clipSeconds:2,recoverySeconds:1,maxBytesPerSecond:100,maxFragments:3});assert(lease.ok);assert(lease.lease.release());
 }finally{await f.c.close()}
});

test('real Programme live grant remains valid while a prepared mock candidate replaces old local E',async()=>{
 const f=fixture(),silent={mute(){},pause(){},play:async()=>{}};let programme;
 programme=createProgrammePlayback({ports:{live:{mute:v=>f.c.setMuted(v),pause:()=>f.c.pause(),play:()=>f.c.play()},video:silent,audio:silent},preservedLive:{pauseCommitted:()=>f.c.pauseCommitted(),previewReservation:e=>f.c.previewReservation(e),reserve:e=>f.c.reserve(e)}});
 try{f.grantSource(()=>programme.canConsumeLive);f.c.updateHead('aac96',await head('aac96','A'));f.c.updateHead('aac48mono',await head('aac48mono','B'));
  programme.setLive(f.c.programmeAvailability());programme.backToLive();await turn();assert.equal(programme.state.owner,'live');
  assert(f.c.requestProfile('aac48mono'));await turn();f.c.tick();assert.equal(f.c.qualityStatus().stage,'draining');
  f.slots[0].state.receiver.ledger.cursor=6;f.slots[0].state.playback.phase='ended';f.slots[0].state.playback.completion='local-drain';f.slots[0].o.element.paused=true;
  f.c.tick();await f.c.whenSettled();assert.equal(f.c.qualityStatus().profile,'aac48mono');assert.equal(programme.state.owner,'live');
  assert.equal(f.slots[0].o.element.muted,true);assert.equal(f.slots[1].o.element.muted,false);
 }finally{await f.c.close()}
});

test('failed candidate is parked and only retired after old confirmed cursor exceeds its edge',async()=>{
 const f=fixture();try{f.c.updateHead('aac96',await head('aac96','A'));f.c.updateHead('aac48mono',await head('aac48mono','B'));f.c.setMuted(false);await f.c.play();
  assert(f.c.requestProfile('aac48mono'));await turn();f.c.tick();
  f.slots[0].b.pause();f.slots[0].o.element.muted=true;f.slots[1].state.failed='decode';f.c.tick();await f.c.whenSettled();
  assert.equal(f.c.qualityStatus().stage,'parked');assert.equal(f.slots[1].state.closed,false);
  f.c.tick();await f.c.whenSettled();assert.equal(f.slots[0].o.element.muted,false,'old output resumes under existing grant');
  f.slots[0].state.receiver.ledger.cursor=6;f.c.tick();await f.c.whenSettled();assert.equal(f.slots[1].state.closed,false);
  f.slots[0].state.receiver.ledger.cursor=6.01;f.c.tick();await f.c.whenSettled();assert.equal(f.slots[1].state.closed,true);assert.equal(f.c.qualityStatus().stage,'idle');
 }finally{await f.c.close()}
});
test('rebind parks candidate and keeps old cursor and user pause across transport replacement',async()=>{
 const f=fixture();try{f.c.updateHead('aac96',await head('aac96','A'));f.c.updateHead('aac48mono',await head('aac48mono','B'));f.c.setMuted(false);await f.c.play();
  assert(f.c.requestProfile('aac48mono'));await turn();f.c.tick();f.c.pause();f.c.setMuted(true);
  await f.c.rebindTransport({current:()=>true,requester:'viewer2',fetch:async()=>new Uint8Array(),request:async()=>{},fetchHistory:async()=>new Uint8Array()});
  assert.equal(f.c.qualityStatus().stage,'parked');assert.equal(f.slots[1].state.closed,false);assert.equal(f.slots[0].state.receiver.ledger.cursor,0);
  f.c.tick();await f.c.whenSettled();assert.equal(f.slots[0].o.element.muted,true);assert.equal(f.slots[0].o.element.paused,true);
 }finally{await f.c.close()}
});
test('rebind fences an in-flight candidate play and never leaves two sounding slots',async()=>{
 let release;const f=fixture();try{f.c.updateHead('aac96',await head('aac96','A'));f.c.updateHead('aac48mono',await head('aac48mono','B'));f.c.setMuted(false);await f.c.play();
  assert(f.c.requestProfile('aac48mono'));await turn();f.c.tick();f.slots[0].state.receiver.ledger.cursor=6;f.slots[0].state.playback.phase='ended';f.slots[0].state.playback.completion='local-drain';f.slots[0].o.element.paused=true;
  f.slots[1].b.playGate=new Promise(r=>release=r);f.c.tick();await Promise.resolve();
  const reconnect=f.c.rebindTransport({current:()=>true,requester:'viewer2',fetch:async()=>new Uint8Array(),request:async()=>{},fetchHistory:async()=>new Uint8Array()});
  await Promise.resolve();release();await reconnect;await f.c.whenSettled();
  assert.equal(f.c.qualityStatus().stage,'parked');assert.equal(f.slots[1].o.element.muted,true);assert.equal(f.slots[1].state.closed,false);
  assert.equal(f.slots.filter(x=>!x.o.element.muted&&!x.o.element.paused).length<=1,true);
 }finally{release?.();await f.c.close()}
});
test('rebind after local EOS explicitly rebuilds old playback at the unchanged cursor',async()=>{
 const f=fixture();try{f.c.updateHead('aac96',await head('aac96','A'));f.c.updateHead('aac48mono',await head('aac48mono','B'));f.c.setMuted(false);await f.c.play();
  assert(f.c.requestProfile('aac48mono'));await turn();f.c.tick();const old=f.slots[0];old.state.receiver.ledger.cursor=6;old.state.playback.localDrain={endSignalled:true};old.state.playback.phase='ended';old.o.element.paused=true;let restarts=0;
  old.b.restartReceptionAfterDrain=async()=>{restarts++;old.state.suspended=false;old.state.receiveFenced=false;old.o.element.muted=true};
  await f.c.rebindTransport({current:()=>true,requester:'viewer2',fetch:async()=>new Uint8Array(),request:async()=>{},fetchHistory:async()=>new Uint8Array()});
  assert.equal(restarts,1);assert.equal(old.state.receiver.ledger.cursor,6);assert.equal(f.c.qualityStatus().stage,'parked');assert.equal(f.slots[1].state.closed,false);
 }finally{await f.c.close()}
});
test('unverified candidate settlement blocks old intake and keeps the candidate retained',async()=>{
 const f=fixture();try{f.c.updateHead('aac96',await head('aac96','A'));f.c.updateHead('aac48mono',await head('aac48mono','B'));f.c.setMuted(false);await f.c.play();
  assert(f.c.requestProfile('aac48mono'));await turn();f.c.tick();f.slots[1].b.whenSettled=async()=>({verified:false});f.slots[1].state.failed='decode';
  f.c.tick();await f.c.whenSettled();assert.equal(f.c.qualityStatus().stage,'rolling-back');assert.equal(f.slots[0].state.receiveFenced,true);assert.equal(f.slots[1].state.closed,false);
 }finally{await f.c.close()}
});
test('explicit suspension and later rebind preserve parked data and exact old cursor',async()=>{
 const f=fixture();try{f.c.updateHead('aac96',await head('aac96','A'));f.c.updateHead('aac48mono',await head('aac48mono','B'));f.c.setMuted(false);await f.c.play();
  assert(f.c.requestProfile('aac48mono'));await turn();f.c.tick();f.c.setMuted(true);
  await f.c.suspendTransport();assert.equal(f.c.qualityStatus().stage,'suspended');assert.equal(f.c.status().suspended,true);assert.equal(f.slots[1].state.closed,false);
  await f.c.rebindTransport({current:()=>true,requester:'viewer2',fetch:async()=>new Uint8Array(),request:async()=>{},fetchHistory:async()=>new Uint8Array()});
  assert.equal(f.c.qualityStatus().stage,'parked');assert.equal(f.c.status().receiver.ledger.cursor,0);assert.equal(f.slots[0].o.element.muted,true);
 }finally{await f.c.close()}
});
test('failed old source starts target at saved C and retains old unheard data',async()=>{
 const f=fixture();try{f.c.updateHead('aac96',await head('aac96','A'));f.c.updateHead('aac48mono',await head('aac48mono','B'));f.c.setMuted(false);await f.c.play();
  f.slots[0].state.failed='decoder';f.slots[0].state.playback.phase='closed';f.slots[0].o.element.paused=true;
  assert(f.c.requestProfile('aac48mono'));await turn();assert.equal(f.slots[1].o.startAtSourceSeconds,0);
  f.c.tick();await f.c.whenSettled();assert.equal(f.c.programmeAvailability().startReady,true);
  assert.equal(f.c.qualityStatus().profile,'aac48mono');assert.equal(f.c.qualityStatus().parked,'aac96');assert.equal(f.c.qualityStatus().parkedEdge,6);
  assert.equal(f.slots[0].state.closed,false);assert.equal(f.slots[1].state.receiver.ledger.cursor,0);
  f.slots[1].state.receiver.ledger.cursor=6;f.c.tick();await f.c.whenSettled();assert.equal(f.slots[0].state.closed,false);
  f.slots[1].state.receiver.ledger.cursor=6.01;f.c.tick();await f.c.whenSettled();assert.equal(f.slots[0].state.closed,true);
 }finally{await f.c.close()}
});
test('user mute prevents failed-old recovery from making the target audible',async()=>{
 const f=fixture();try{f.c.updateHead('aac96',await head('aac96','A'));f.c.updateHead('aac48mono',await head('aac48mono','B'));f.c.setMuted(false);await f.c.play();
  f.slots[0].state.failed='decoder';f.slots[0].state.playback.phase='closed';f.slots[0].o.element.paused=true;
  assert(f.c.requestProfile('aac48mono'));await turn();f.c.setMuted(true);f.c.tick();await f.c.whenSettled();
  assert.equal(f.c.qualityStatus().stage,'recovering');assert.equal(f.slots[1].o.element.muted,true);assert.equal(f.slots[0].state.closed,false);
  f.c.setMuted(false);await f.c.play();assert.equal(f.c.qualityStatus().parked,'aac96');assert.equal(f.slots[1].o.element.muted,false);
 }finally{await f.c.close()}
});
test('unverified old cleanup blocks another quality operation without dropping its handle',async()=>{
 const f=fixture();try{f.c.updateHead('aac96',await head('aac96','A'));f.c.updateHead('aac48mono',await head('aac48mono','B'));f.c.setMuted(false);await f.c.play();
  assert(f.c.requestProfile('aac48mono'));await turn();f.c.tick();f.slots[0].state.receiver.ledger.cursor=6;f.slots[0].state.playback.phase='ended';f.slots[0].state.playback.completion='local-drain';f.slots[0].o.element.paused=true;
  f.slots[0].b.whenSettled=async()=>({verified:false});await f.c.play();assert.equal(f.c.qualityStatus().stage,'cleanup-wait');
  assert.equal(f.c.qualityStatus().profile,'aac48mono');assert.equal(f.c.requestProfile('aac96'),false);assert.equal((await f.c.whenSettled()).verified,false);
 }finally{await f.c.close()}
});
test('candidate with no verified media is closed only after settled cleanup',async()=>{
 const f=fixture();try{f.c.updateHead('aac96',await head('aac96','A'));f.c.updateHead('aac48mono',await head('aac48mono','B'));f.c.setMuted(false);await f.c.play();
  assert(f.c.requestProfile('aac48mono'));await turn();f.c.tick();f.slots[1].state.receiver.ledger.receivedEdge=null;f.slots[1].state.failed='decode';
  f.c.tick();await f.c.whenSettled();assert.equal(f.slots[1].state.closed,true);assert.equal(f.c.qualityStatus().parked,null);assert.equal(f.c.qualityStatus().stage,'idle');
 }finally{await f.c.close()}
});
test('close while failed-old quiescence waits cannot create a stale target',async()=>{
 let release,started;const gate=new Promise(r=>release=r),begun=new Promise(r=>started=r),f=fixture();
 try{f.c.updateHead('aac96',await head('aac96','A'));f.c.updateHead('aac48mono',await head('aac48mono','B'));f.c.setMuted(false);await f.c.play();
  f.slots[0].state.failed='decoder';f.slots[0].state.playback.phase='closed';f.slots[0].o.element.paused=true;
  f.slots[0].b.quiesceReception=async()=>{started();await gate;return {verified:true,tail:{sequence:6},operationalError:'decoder'}};
  assert(f.c.requestProfile('aac48mono'));await begun;const closing=f.c.close();release();await closing;await f.c.whenSettled();
  assert.equal(f.slots.length,1);assert.equal(f.c.qualityStatus().stage,'closed');
 }finally{release?.();await f.c.close()}
});
test('empty candidate with unverified close is retained and blocks replacement',async()=>{
 const f=fixture();try{f.c.updateHead('aac96',await head('aac96','A'));f.c.updateHead('aac48mono',await head('aac48mono','B'));f.c.setMuted(false);await f.c.play();
  assert(f.c.requestProfile('aac48mono'));await turn();f.c.tick();const target=f.slots[1];target.state.receiver.ledger.receivedEdge=null;target.state.failed='decode';
  target.b.whenSettled=async()=>({verified:!target.state.closed});f.c.tick();await f.c.whenSettled();
  assert.equal(f.c.qualityStatus().stage,'rolling-back');assert.equal(f.c.qualityStatus().candidate,'aac48mono');assert.equal(f.c.requestProfile('aac48mono'),false);
 }finally{await f.c.close()}
});
test('source edge joins only proven overlapping same-recording retained coverage',async()=>{
 const f=fixture();try{f.c.updateHead('aac96',await head('aac96','A'));f.c.updateHead('aac48mono',await head('aac48mono','B'));f.c.setMuted(false);await f.c.play();
  assert(f.c.requestProfile('aac48mono'));await turn();f.c.tick();const old=f.slots[0],target=f.slots[1];
  target.state.receiver.ledger.receivedEdge=10;assert.equal(f.c.programmeReceivedEdge(),10);
  assert.equal(f.c.status().receiver.ledger.cursor,0);assert.equal(f.c.status().receiver.ledger.receivedEdge,6);
  target.state.receiver.ledger.cursor=7;assert.equal(f.c.programmeReceivedEdge(),6,'gap cannot extend frontier');
  target.state.receiver.ledger.cursor=6;target.state.identity.recordingId='Q'.repeat(43);assert.equal(f.c.programmeReceivedEdge(),6,'foreign recording cannot extend frontier');
 }finally{await f.c.close()}
});

test('close during old-player cleanup cannot restore an idle coordinator',async()=>{
 let release;const f=fixture();try{f.c.updateHead('aac96',await head('aac96','A'));f.c.updateHead('aac48mono',await head('aac48mono','B'));f.c.setMuted(false);await f.c.play();
  assert(f.c.requestProfile('aac48mono'));await turn();f.c.tick();f.slots[0].state.receiver.ledger.cursor=6;f.slots[0].state.playback.phase='ended';f.slots[0].state.playback.completion='local-drain';f.slots[0].o.element.paused=true;
  f.slots[0].b.closeGate=new Promise(r=>release=r);const handoff=f.c.play();await Promise.resolve();await Promise.resolve();
  const closing=f.c.close();release();await handoff;await closing;assert.equal(f.c.qualityStatus().stage,'closed');
 }finally{release?.();await f.c.close()}
});
test('old failure with an empty candidate permits a fresh attempt at saved cursor',async()=>{
 const f=fixture();try{f.c.updateHead('aac96',await head('aac96','A'));f.c.updateHead('aac48mono',await head('aac48mono','B'));f.c.setMuted(false);await f.c.play();
  assert(f.c.requestProfile('aac48mono'));await turn();f.c.tick();f.slots[0].state.failed='decoder';f.slots[1].state.receiver.ledger.receivedEdge=null;f.slots[1].state.failed='decode';
  f.c.tick();await f.c.whenSettled();assert.equal(f.c.qualityStatus().stage,'idle');assert.equal(f.slots[1].state.closed,true);
  assert.equal(f.c.requestProfile('aac48mono'),true);await turn();assert.equal(f.slots[2].o.startAtSourceSeconds,0);
 }finally{await f.c.close()}
});

 test('diagnostic witness reuses readiness snapshots and never changes handoff calls',async()=>{
 async function run(enabled){
  const f=fixture(enabled);try{
   f.c.updateHead('aac96',await head('aac96','A'));f.c.updateHead('aac48mono',await head('aac48mono','B'));f.c.setMuted(false);await f.c.play();
   assert(f.c.requestProfile('aac48mono'));await turn();f.c.tick();
   f.slots[0].state.receiver.ledger.cursor=6;f.slots[0].state.playback.phase='ended';f.slots[0].state.playback.completion='local-drain';f.slots[0].state.playback.native.state='ended';f.slots[0].state.playback.sourceCurrentTime=6;f.slots[0].o.element.paused=true;
   let release;f.slots[1].b.playGate=new Promise(r=>release=r);const before=f.reads(), pending=f.c.play();await turn();
   const pre=f.c.qualityStatus().lastHandover;release();await pending;const after=f.c.qualityStatus().lastHandover;
   const end=f.reads();return {pre,after,reads:Object.fromEntries(Object.keys(end).map(k=>[k,end[k]-before[k]])),events:[...f.events],profile:f.c.qualityStatus().profile};
  } finally{await f.c.close()}
 }
 const off=await run(false),on=await run(true);assert.equal(off.pre,null);assert.equal(off.after,null);assert.equal(on.pre.acknowledged,false);assert.equal(on.after.acknowledged,true);
 assert.equal(on.pre.kind,'local-drain');assert.equal(on.pre.cursor,6);assert.equal(on.pre.boundary,6);assert.equal(on.pre.completion,'local-drain');assert.equal(on.pre.nativeState,'ended');assert.equal(on.pre.fromElementId,'primary');assert.equal(on.pre.toElementId,'alternate');assert.equal(on.pre.grantCheckPassed,true);
 assert.deepEqual(on.reads,off.reads);assert.deepEqual(on.events,off.events);assert.equal(on.profile,off.profile);
});

test('adaptive programme availability never advertises active seeking as start-ready',async()=>{const f=fixture();try{f.slots[0].o.element.seeking=true;assert.equal(f.c.programmeAvailability().startReady,false);f.slots[0].o.element.seeking=false;assert.equal(f.c.programmeAvailability().startReady,true)}finally{await f.c.close()}});

test('a candidate still seeking cannot authorize adaptive handover at the boundary',async()=>{
 const f=fixture();try{f.c.updateHead('aac96',await head('aac96','A'));f.c.updateHead('aac48mono',await head('aac48mono','B'));f.c.setMuted(false);await f.c.play();assert(f.c.requestProfile('aac48mono'));await turn();f.c.tick();f.slots[0].state.receiver.ledger.cursor=6;f.slots[0].state.playback.phase='ended';f.slots[0].state.playback.completion='local-drain';f.slots[0].o.element.paused=true;f.slots[1].o.element.seeking=true;assert.equal(f.c.programmeAvailability().startReady,false);f.slots[1].o.element.seeking=false;assert.equal(f.c.programmeAvailability().startReady,true)}finally{await f.c.close()}
});
test('adaptive readiness withholds a cold restored decoder until its reserve is qualified',async()=>{
 const f=fixture();try{f.slots[0].state.restoreReservePending=true;assert.equal(f.c.programmeAvailability().startReady,false);f.slots[0].state.restoreReservePending=false;assert.equal(f.c.programmeAvailability().startReady,true)}finally{await f.c.close()}
});

test('old native failure during a warmed transition parks target without advancing cursor',async()=>{
 const f=fixture();try{
  f.c.updateHead('aac96',await head('aac96','A'));f.c.updateHead('aac48mono',await head('aac48mono','B'));f.c.setMuted(false);await f.c.play();
  assert(f.c.requestProfile('aac48mono'));await turn();f.c.tick();assert.equal(f.c.qualityStatus().stage,'draining');
  const old=f.slots[0],target=f.slots[1];old.state.receiver.ledger.cursor=5.98;old.state.failed='Native audio ended before verified source completion';old.state.playback.phase='closed';old.o.element.paused=true;
  target.state.receiver.ledger.receivedEdge=127;f.c.tick();await f.c.whenSettled();
  assert.equal(f.c.qualityStatus().stage,'parked');assert.equal(old.state.receiver.ledger.cursor,5.98);assert.equal(target.state.closed,false);assert.equal(target.o.element.muted,true);
 }finally{await f.c.close()}
});

test('old failure while warming preserves user mute, saved cursor and target data',async()=>{
 const f=fixture();try{
  f.c.updateHead('aac96',await head('aac96','A'));f.c.updateHead('aac48mono',await head('aac48mono','B'));f.c.setMuted(false);await f.c.play();
  assert(f.c.requestProfile('aac48mono'));await turn();const old=f.slots[0],target=f.slots[1];
  target.state.playback.positioned=false;target.state.receiver.ledger.receivedEdge=12;
  f.c.pause();f.c.setMuted(true);old.state.receiver.ledger.cursor=3;old.state.failed='decoder';old.state.playback.phase='closed';
  f.c.tick();await f.c.whenSettled();assert.equal(f.c.qualityStatus().stage,'parked');
  assert.equal(old.state.receiver.ledger.cursor,3);assert.equal(target.state.closed,false);assert.equal(target.o.element.muted,true);assert.equal(target.o.element.paused,true);
  assert.equal(f.slots.filter(slot=>!slot.o.element.muted&&!slot.o.element.paused).length,0);
 }finally{await f.c.close()}
});

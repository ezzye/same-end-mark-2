// Actual signed ledger and receiver; native playback and MP4 parsing are faked.
import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {build} from 'esbuild';
globalThis.crypto ??= webcrypto;
const timing=`export class AudioMp4Timing {inspect(b){return {mapping:(globalThis.__retainedFake.mapping??{timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000}),fragment:{startTicks:(b[0]-1)*48000,durationTicks:48000}}}}`;
const native=`export function createExperimentalNativeAudio(el,mime,onState,rolling){const ctl=globalThis.__retainedFake;const src='fake:'+ ++ctl.created;let playing=false,closed=false;const seq=[];const jobs=new Set();const track=p=>{jobs.add(p);void p.then(()=>jobs.delete(p),()=>jobs.delete(p));return p};const snap=()=>({state:ctl.nativeState??(closed?'closed':ctl.nativeError?'error':el.ended?'ended':playing?'playing':ctl.ending?'ending':'ready'),intent:playing,currentTime:el.currentTime,buffered:seq.length?[[Math.max(0,seq[0]-1-(ctl.mapping?.editMediaTimeTicks??0)/48000),seq.at(-1)-(ctl.mapping?.editMediaTimeTicks??0)/48000+(ctl.endRangeOffset??0)]]:[],queuedBytes:0});return {append(kind,n){return track((async()=>{if(kind==='init')el.src=src;else{ctl.attempted.push(n);if(ctl.holdAppend===n)await ctl.appendGate;if(closed||el.src!==src)throw Error('closed');seq.push(n);ctl.appended.push(n);if(seq.length===1&&el.currentTime<seq[0]-1)el.currentTime=seq[0]-1}onState(snap())})())},play(){ctl.plays++;return track((async()=>{if(ctl.playGate)await ctl.playGate;if(!closed&&el.src===src){playing=true;el.paused=false;onState(snap())}})())},pause(){if(el.src===src){if(playing&&ctl.pauseAdvance)el.currentTime+=ctl.pauseAdvance;playing=false;el.paused=true;onState(snap())}},end(){ctl.endRequests=(ctl.endRequests??0)+1;ctl.ending=true;onState(snap());if(ctl.endFails)queueMicrotask(()=>{ctl.nativeError=true;playing=false;el.paused=true;onState(snap())})},async close(){closed=true;if(ctl.closeGate)await ctl.closeGate;if(el.src===src){el.paused=true;el.src=''}},async whenSettled(){while(jobs.size)await Promise.allSettled([...jobs]);return {verified:!ctl.closeFails}},snapshot:snap,ownsElement:()=>!closed&&el.src===src}}`;
const bundle=await build({stdin:{contents:`export {createRetainedAudioPlayback} from './src/retained-audio-playback';export {retainedNativeHealth} from './src/app-retained-health';export {createProgrammePlayback} from './src/programme-playback';export {createRetainedAudioReceiver} from './src/retained-audio-receiver';export {signAudioRenditionHead} from './src/live-audio-rendition-contract';`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'renderer-boundaries',setup(b){b.onResolve({filter:/\.\/(audio-mp4-timing|experimental-native-audio)$/},a=>({path:a.path,namespace:'fake'}));b.onLoad({filter:/.*/,namespace:'fake'},a=>({contents:a.path.includes('timing')?timing:native,loader:'js'}))}}]});
const {createRetainedAudioPlayback,createRetainedAudioReceiver,signAudioRenditionHead,retainedNativeHealth,createProgrammePlayback}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const pair=await crypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify']);
const key=Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url');
const map={timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000};
const bytes=n=>new Uint8Array(100).fill(n%256),hash=n=>n.toString(16).padStart(40,'0');
const digest=async b=>Buffer.from(await crypto.subtle.digest('SHA-256',b)).toString('hex');
async function head(first,last,sequence,state='running'){const media=[];for(let n=first;n<=last;n++)media.push([n,(n-1)*48000,48000,100,hash(n+1),await digest(bytes(n))]);return signAudioRenditionHead({type:'live-audio-rendition-head',version:2,roomId:'room',sourceKey:key,recordingId:'R'.repeat(43),epochId:'E'.repeat(43),profile:'aac48mono',sequence,issuedAtMs:100000,expiresAtMs:115000,state,map,init:[100,hash(1),await digest(bytes(0))],media},pair.privateKey)}
function setup(config={}){let time=100000,audioNow=0,current,fetches=0,path=true;const receiver=createRetainedAudioReceiver({ledger:{roomId:'room',sourceKey:key,maxBytes:4*1024*1024,maxEntries:256,maxDurationSeconds:180,sourceEnvelope:{maxBytesPerSecond:100,burstBytes:0,minFragmentSeconds:1},now:()=>time},monotonicNow:()=>audioNow,fetch:async(d,_signal,proof)=>{fetches++;assert(d.sequence===0||current.media.some(x=>x[0]===d.sequence),'current head only');if(config.remote&&d.kind==='media'){audioNow+=20;proof?.(()=>path)}return bytes(d.sequence)}});const element={currentTime:0,paused:true,ended:false,seeking:false,muted:false,volume:1,playbackRate:1,src:''};globalThis.__retainedFake={created:0,appended:[],attempted:[],plays:0};return {receiver,element,get fetches(){return fetches},setTime(v){time=v},dropPath(){path=false},audioNow:()=>audioNow,advanceAudio(ms){audioNow+=ms},async receiveRange(first,last,seq){const h=await head(first,last,seq);receiver.updateHead(h);current=h;receiver.tick();await receiver.whenSettled()},async receive(n){const h=await head(Math.max(1,n-15),n,n);receiver.updateHead(h);current=h;receiver.tick();await receiver.whenSettled()},async finishHead(n){const h=await head(Math.max(1,n-15),n,n+1000,'ended');receiver.updateHead(h);current=h;receiver.tick();await receiver.whenSettled()},async close(){receiver.close();await receiver.whenSettled();delete globalThis.__retainedFake}}}
async function start(f,extra={}){await f.receive(2);f.receiver.begin(.25);const playback=createRetainedAudioPlayback({receiver:f.receiver,element:f.element,canConsume:()=>true,now:f.audioNow,...extra});playback.tick();await playback.whenSettled();return playback}
async function fill(playback){playback.tick();await playback.whenSettled()}

test('saved-position callback follows audible committed progress and the final pause',async()=>{
 const f=setup(),positions=[];let p;
 try{
  p=await start(f,{onAudiblePositionCommitted:position=>{
   assert.equal(f.receiver.status().ledger.cursor,position.sourceSeconds);
   assert.equal(Object.isFrozen(position),true);positions.push(position);
  }});
  assert.deepEqual(positions,[],'receiving and positioning are not heard sound');
  await p.play();f.advanceAudio(500);f.element.currentTime=.75;await fill(p);
  assert.deepEqual(positions,[{recordingId:'R'.repeat(43),epochId:'E'.repeat(43),profile:'aac48mono',sourceSeconds:.75}]);
  globalThis.__retainedFake.pauseAdvance=.1;f.advanceAudio(100);p.pause();
  assert.equal(positions.at(-1).sourceSeconds,.85);assert.equal(f.receiver.status().ledger.cursor,.85);
 }finally{if(p)await p.close();await f.close()}
});
test('saving observer failure does not undo heard progress; silent or unapproved movement emits nothing',async()=>{
 const f=setup();let p,grant=true,calls=0;
 try{
  p=await start(f,{canConsume:()=>grant,onAudiblePositionCommitted:()=>{calls++;throw Error('storage denied')}});
  await p.play();f.advanceAudio(500);f.element.currentTime=.75;await fill(p);
  assert.equal(calls,1);assert.equal(f.receiver.status().ledger.cursor,.75);assert.equal(p.status().phase,'playing');
  grant=false;f.advanceAudio(500);f.element.currentTime=1.25;await fill(p);
  assert.equal(calls,1);assert.equal(f.receiver.status().ledger.cursor,.75);
 }finally{if(p)await p.close();await f.close()}
});

test('two silent interludes preserve normal-speed cursor while more than a minute remains unread',async()=>{
 const f=setup();let p;
 try {
  p=await start(f);await p.play();f.advanceAudio(1000);f.element.currentTime=1.25;await fill(p);p.pause();
  for(let n=3;n<=30;n++)await f.receive(n);
  assert.equal(f.receiver.status().ledger.cursor,1.25);const firstLag=30-1.25;
  let lease=f.receiver.reserve({clipSeconds:18,recoverySeconds:2,maxBytesPerSecond:100,maxFragments:20});assert.equal(lease.ok,true);
  for(let n=31;n<=50;n++)await f.receive(n);assert.equal(f.receiver.status().ledger.cursor,1.25);assert.equal(f.receiver.release(lease.lease),true);
  await fill(p);await p.play();assert.equal(f.element.currentTime,1.25);assert.equal(f.element.playbackRate,1);
  f.advanceAudio(1000);f.element.currentTime=2.25;await fill(p);p.pause();await f.receive(51);
  lease=f.receiver.reserve({clipSeconds:18,recoverySeconds:2,maxBytesPerSecond:100,maxFragments:20});assert.equal(lease.ok,true);
  for(let n=52;n<=71;n++)await f.receive(n);assert.equal(f.receiver.release(lease.lease),true);
  assert.equal(f.receiver.status().ledger.cursor,2.25);assert.equal(71-2.25,firstLag+40);
  assert(f.receiver.read(2));assert(f.receiver.read(71));assert(f.element.currentTime<30,'native decode-ahead never jumps to the received edge');
  await p.play();assert.equal(f.element.currentTime,2.25);assert.equal(f.element.playbackRate,1);
 } finally {if(p)await p.close();await f.close()}
});

test('expired head leaves verified local replay playable without a remote fetch',async()=>{
 const f=setup();let p;
 try{p=await start(f);const before=f.fetches;f.setTime(115000);await fill(p);await p.play();assert.equal(f.element.currentTime,.25);assert.equal(f.fetches,before)}finally{if(p)await p.close();await f.close()}
});

test('exact fragment boundary retains one verified pre-roll for renderer rebuild',async()=>{
 const f=setup();let first,second;
 try{first=await start(f);await f.receive(3);await fill(first);await first.play();f.advanceAudio(1750);f.element.currentTime=2;await fill(first);assert.equal(f.receiver.status().ledger.cursor,2);assert.equal(f.receiver.read(1),undefined);assert(f.receiver.read(2));assert.equal(f.receiver.replayPlan().firstSequence,2);await first.close();const before=globalThis.__retainedFake.appended.length;second=createRetainedAudioPlayback({receiver:f.receiver,element:f.element,canConsume:()=>true,now:f.audioNow});await fill(second);assert.equal(globalThis.__retainedFake.appended[before],2);assert.equal(f.element.currentTime,2);assert.equal(f.receiver.status().ledger.cursor,2)}finally{if(first)await first.close();if(second)await second.close();await f.close()}
});

test('late play cannot revive an external replacement or close the receiver',async()=>{
 const f=setup();let p,release;
 try{p=await start(f);globalThis.__retainedFake.playGate=new Promise(r=>release=r);const play=p.play();await Promise.resolve();p.pause();f.element.src='external-owner';f.element.paused=false;release();await play;assert.equal(f.element.src,'external-owner');assert.equal(f.element.paused,false);await p.close();assert(f.receiver.read(1),'renderer close leaves receiver backlog intact')}finally{release?.();if(p)await p.close();await f.close()}
});

test('held native append and failed cleanup remain joined and are reported',async()=>{
 const f=setup();let p,release;
 try{await f.receive(2);f.receiver.begin(.25);globalThis.__retainedFake.holdAppend=1;globalThis.__retainedFake.appendGate=new Promise(r=>release=r);p=createRetainedAudioPlayback({receiver:f.receiver,element:f.element});p.tick();await new Promise(r=>setImmediate(r));globalThis.__retainedFake.closeFails=true;const closing=p.close();let settled=false;const joined=p.whenSettled().then(v=>{settled=true;return v});await new Promise(r=>setImmediate(r));assert.equal(settled,false);release();await closing;const result=await joined;assert.equal(result.verified,false);assert(f.receiver.read(1))}finally{release?.();if(p)await p.close();await f.close()}
});

test('late join cannot save an undecodable first fragment without retained pre-roll',async()=>{
 const f=setup();
 try {
  await f.receiveRange(115,115,1);
  assert.throws(()=>f.receiver.begin(114.25),/preroll|pre-roll|cursor|unavailable/i);
  assert.equal(f.receiver.status().ledger.cursor,null);
  assert.equal(f.receiver.availableJoinPoint(),undefined);
  await f.receiveRange(115,116,2);
  assert.equal(f.receiver.availableJoinPoint(),115);
  f.receiver.begin(115.25);
  assert.equal(f.receiver.replayPlan().firstSequence,115);
  assert.equal(f.receiver.status().ledger.cursor,115.25);
 } finally {await f.close()}
});

test('muted, zero-volume or ungranted playback cannot consume unheard fragments',async()=>{
 for(const condition of ['graph','muted','volume','no-grant']) {
  const f=setup();let p,grant=true;
  try {
   p=await start(f,{canConsume:()=>grant});await p.play();
   if(condition==='graph'||condition==='no-grant')grant=false;
   if(condition==='muted')f.element.muted=true;
   if(condition==='volume')f.element.volume=0;
   f.advanceAudio(1000);f.element.currentTime=1.25;await fill(p);
   assert.equal(f.receiver.status().ledger.cursor,.25,condition);
   assert(f.receiver.read(1),condition+' must preserve unheard bytes');
  } finally {if(p)await p.close();await f.close()}
 }
});

test('ownership changes during audibility callback and unapproved seeking cannot consume',async()=>{
 for(const condition of ['reentry','seeking']) {
  const f=setup();let p,armed=false;
  try {
   p=await start(f,{canConsume:()=>{if(armed&&condition==='reentry')f.element.src='other-owner';return true}});
   await p.play();armed=true;f.advanceAudio(1000);f.element.currentTime=1.25;
   if(condition==='seeking')f.element.seeking=true;
   await fill(p);
   assert.equal(f.receiver.status().ledger.cursor,.25,condition);
   assert(f.receiver.read(1));
  } finally {if(p)await p.close();await f.close()}
 }
});

test('closing immediately after tick prevents deferred native creation and replacement clobber',async()=>{
 const f=setup();let p;
 try {
  await f.receive(2);f.receiver.begin(.25);
  p=createRetainedAudioPlayback({receiver:f.receiver,element:f.element,canConsume:()=>true});
  p.tick();const closing=p.close();f.element.src='external-owner';
  await closing;const result=await p.whenSettled();
  assert.equal(result.verified,true);assert.equal(globalThis.__retainedFake.created,0);
  assert.equal(f.element.src,'external-owner');assert(f.receiver.read(1));
 } finally {if(p)await p.close();await f.close()}
});

test('replacement during native init callback is not mistaken for renderer ownership',async()=>{
 const f=setup();let p;
 try {
  await f.receive(2);f.receiver.begin(.25);
  p=createRetainedAudioPlayback({receiver:f.receiver,element:f.element,canConsume:()=>true,
   changed:()=>{if(f.element.src.startsWith('fake:'))f.element.src='external-owner'}});
  await fill(p);
  assert.equal(f.element.src,'external-owner');
  assert.deepEqual(globalThis.__retainedFake.attempted,[],'no media append to superseded native owner');
  await assert.rejects(p.play());assert.equal(f.element.src,'external-owner');
 } finally {if(p)await p.close();await f.close()}
});

test('restoring an owner grant after unsampled silent movement cannot consume it',async()=>{
 const f=setup();let p,grant=true,continuous=true;
 try {
  p=await start(f,{canConsume:()=>grant&&continuous});await p.play();
  grant=false;continuous=false;f.advanceAudio(1000);f.element.currentTime=1.25;grant=true;
  await fill(p);assert.equal(f.receiver.status().ledger.cursor,.25);assert(f.receiver.read(1));
 } finally {if(p)await p.close();await f.close()}
});

test('forward movement faster than monotonic elapsed time does not consume audio',async()=>{
 const f=setup();let p;
 try {
  p=await start(f);await p.play();f.advanceAudio(10);f.element.currentTime=1.25;
  await fill(p);assert.equal(f.receiver.status().ledger.cursor,.25);assert(f.receiver.read(1));
 } finally {if(p)await p.close();await f.close()}
});

test('absent or denied owner grant cannot start an unmuted native player',async()=>{
 for(const canConsume of [undefined,()=>false]) {
  const f=setup();let p;
  try {
   p=await start(f,{canConsume});
   await assert.rejects(p.play(),/grant|author|sound|owner/i);
   assert.equal(globalThis.__retainedFake.plays,0);
   assert.equal(f.element.paused,true);
   assert.equal(f.receiver.status().ledger.cursor,.25);
  } finally {if(p)await p.close();await f.close()}
 }
});

test('grant revocation while native play is held cannot leave an audible owner',async()=>{
 for(const replacement of [false,true]) {
  const f=setup();let p,grant=true,release;
  try {
   p=await start(f,{canConsume:()=>grant});
   globalThis.__retainedFake.playGate=new Promise(resolve=>{release=resolve});
   const attempt=p.play().catch(()=>{});await Promise.resolve();
   grant=false;
   if(replacement){f.element.src='external-owner';f.element.paused=false}
   release();await attempt;
   assert.notEqual(p.status().phase,'playing');
   if(replacement){assert.equal(f.element.src,'external-owner');assert.equal(f.element.paused,false)}
   else assert.equal(f.element.paused,true);
   assert.equal(f.receiver.status().ledger.cursor,.25);
  } finally {release?.();if(p)await p.close();await f.close()}
 }
});

test('a reentrant grant callback replacing the native owner prevents native play',async()=>{
 const f=setup();let p,armed=false;
 try {
  p=await start(f,{canConsume:()=>{if(armed)f.element.src='external-owner';return true}});
  armed=true;await assert.rejects(p.play(),/supersed|owner/i);
  assert.equal(globalThis.__retainedFake.plays,0);
  assert.equal(f.element.src,'external-owner');
 } finally {if(p)await p.close();await f.close()}
});

test('normal pause captures the final native advance before resuming from the same cursor',async()=>{
 const f=setup();let p;
 try {
  p=await start(f);await p.play();f.advanceAudio(1000);
  globalThis.__retainedFake.pauseAdvance=.01;p.pause();
  assert(Math.abs(f.receiver.status().ledger.cursor-.26)<1e-9);
  assert(Math.abs(f.element.currentTime-.26)<1e-9);
  globalThis.__retainedFake.pauseAdvance=0;await p.play();
  assert(Math.abs(f.element.currentTime-.26)<1e-9);
  assert.equal(f.receiver.status().ledger.cursor,f.element.currentTime);
 } finally {if(p)await p.close();await f.close()}
});

test('continuous granted progress during a held native start is timed from the request', async () => {
    const f = setup();
    let playback, release;
    try {
        playback = await start(f);
        globalThis.__retainedFake.playGate = new Promise(resolve => { release = resolve; });
        const starting = playback.play();
        await Promise.resolve();
        // A native start can advance before its acknowledgement reaches JS.
        f.advanceAudio(200);
        f.element.currentTime = .45;
        f.element.paused = false;
        release();
        await starting;
        await fill(playback);
        assert.notEqual(playback.status().phase, 'error');
        assert.equal(f.receiver.status().ledger.cursor, .45);
    } finally {
        release?.();
        if (playback) await playback.close();
        await f.close();
    }
});


test('a stalled clock at the decoded tail remains recoverable when the next fragment arrives', async () => {
 const f=setup();let p;
 try { p=await start(f);await p.play();f.advanceAudio(1750);f.element.currentTime=2;await fill(p);
  assert.equal(p.status().phase,'playing','an ordinary buffer endpoint must not be treated as a seek');
  assert.equal(f.receiver.status().ledger.cursor,2);
  await f.receive(3);await fill(p);assert.equal(p.status().phase,'playing');
  assert.equal(p.status().native.buffered.at(-1)[1],3);assert.equal(f.element.currentTime,2);
 } finally {if(p)await p.close();await f.close()}
});

test('a verified ended source signals native EOS only after all locally retained fragments are queued', async () => {
 const f=setup();let p;
 try { p=await start(f);for(let n=3;n<=40;n++)await f.receive(n);await f.finishHead(40);
  await fill(p);await fill(p);await fill(p);await fill(p);
  assert.equal(globalThis.__retainedFake.endRequests??0,0,'the native forward window does not cover the whole backlog yet');
  await p.play();f.advanceAudio(20000);f.element.currentTime=20;await fill(p);await fill(p);await fill(p);
  assert.equal(globalThis.__retainedFake.endRequests,1);await fill(p);assert.equal(globalThis.__retainedFake.endRequests,1);
  assert.equal(f.receiver.status().ledger.cursor,20,'receiving end does not consume the unheard tail');
 } finally {if(p)await p.close();await f.close()}
});

test('normal audible completion commits the final endpoint and cannot replay the source tail', async () => {
 const f=setup();let p;
 try { p=await start(f);await f.finishHead(2);await fill(p);assert.equal(globalThis.__retainedFake.endRequests,1);
  assert.equal(f.receiver.status().ledger.cursor,.25);await p.play();f.advanceAudio(1750);
  f.element.currentTime=2;f.element.ended=true;f.element.paused=true;await fill(p);
  assert.equal(p.status().phase,'ended');assert.equal(f.receiver.status().ledger.cursor,2);
  p.pause();assert.equal(p.status().phase,'ended');await assert.rejects(p.play());
 } finally {if(p)await p.close();await f.close()}
});

test('a native ended event without authenticated source completion cannot discard the remaining source', async () => {
 const f=setup();let p;
 try { p=await start(f);await p.play();f.advanceAudio(1750);f.element.currentTime=2;f.element.ended=true;f.element.paused=true;await fill(p);
  assert.equal(p.status().phase,'error');assert.equal(f.receiver.status().ledger.cursor,.25);assert(f.receiver.read(1));
 } finally {if(p)await p.close();await f.close()}
});

for (const condition of ['muted','owner']) test(`native completion with ${condition} output cannot consume unheard audio`, async () => {
 const f=setup();let p,grant=true;
 try {p=await start(f,{canConsume:()=>grant});await f.finishHead(2);await fill(p);await p.play();
  f.advanceAudio(1750);f.element.currentTime=2;f.element.ended=true;f.element.paused=true;
  if(condition==='muted')f.element.muted=true;else grant=false;await fill(p);
  assert.equal(p.status().phase,'error');assert.equal(f.receiver.status().ledger.cursor,.25);assert(f.receiver.read(1));
 } finally {if(p)await p.close();await f.close()}
});


test('asynchronous native EOS failure becomes a retained playback error without discarding unread source', async () => {
 const f=setup();let p;
 try {p=await start(f);await p.play();f.advanceAudio(500);f.element.currentTime=.5;await f.finishHead(2);
  globalThis.__retainedFake.endFails=true;await fill(p);await fill(p);
  assert.equal(p.status().native.state,'error');assert.equal(p.status().phase,'error');
  assert.equal(f.receiver.status().ledger.cursor,.5);assert(f.receiver.read(1));
 } finally {if(p)await p.close();await f.close()}
});

test('pause between native ended and the next tick commits the final audible interval before mute', async () => {
 const f=setup();let p;
 try {p=await start(f);await f.finishHead(2);await fill(p);await p.play();f.advanceAudio(1750);
  f.element.currentTime=2;f.element.ended=true;f.element.paused=true;
  p.pause();assert.equal(f.receiver.status().ledger.cursor,2,'the preceding owner still owns this final pause');
  f.element.muted=true;await fill(p);assert.equal(p.status().phase,'ended');
 } finally {if(p)await p.close();await f.close()}
});

test('a paused player cannot claim an unexpected jump to the terminal endpoint', async () => {
 const f=setup();let p;
 try {p=await start(f);await f.finishHead(2);await fill(p);await p.play();p.pause();
  f.advanceAudio(1750);f.element.currentTime=2;f.element.ended=true;f.element.paused=true;await fill(p);
  assert.equal(p.status().phase,'error');assert.equal(f.receiver.status().ledger.cursor,.25);assert(f.receiver.read(1));
 } finally {if(p)await p.close();await f.close()}
});


test('nonzero edit and common offsets complete without a floating-point endpoint error', async () => {
 const original={...map},f=setup();let p;
 try {Object.assign(map,{editMediaTimeTicks:1,firstCommonTicks:1,commonTimescale:1000000});globalThis.__retainedFake.mapping={...map};
  p=await start(f);await f.finishHead(2);await fill(p);await p.play();f.advanceAudio(1751);
  f.element.currentTime=(96000-1)/48000;f.element.ended=true;f.element.paused=true;await fill(p);
  assert.equal(p.status().phase,'ended');assert.equal(f.receiver.status().ledger.cursor,2.000001);
 } finally {Object.assign(map,original);if(p)await p.close();await f.close()}
});

for (const supported of [true,false]) test(`native terminal clock ${supported?'within':'beyond'} authenticated tick precision ${supported?'canonicalises the verified endpoint':'keeps the unread source'}`, async () => {
 const f=setup();let p;
 try {p=await start(f);await f.finishHead(2);await fill(p);await p.play();f.advanceAudio(1750);
  const offset=(supported?-.5:-2)/48000;globalThis.__retainedFake.endRangeOffset=offset;
  f.element.currentTime=2+offset;f.element.ended=true;f.element.paused=true;await fill(p);
  assert.equal(p.status().phase,supported?'ended':'error');
  assert.equal(f.receiver.status().ledger.cursor,supported?2:.25);
  if(!supported)assert(f.receiver.read(1));
 } finally {if(p)await p.close();await f.close()}
});
test('causal duplicate play before first acknowledgement',async()=>{
 const f=setup();let p,release;try{p=await start(f);p.pause();globalThis.__retainedFake.playGate=new Promise(r=>release=r);const first=p.play();await Promise.resolve();f.element.paused=false;f.element.currentTime=.28;f.advanceAudio(30);await assert.rejects(p.play(),/position changed while paused/);release();await first;assert.equal(p.status().phase,'playing');assert.equal(p.status().native.state,'playing');await fill(p);assert.equal(f.receiver.status().ledger.cursor,.28);}finally{release?.();if(p)await p.close();await f.close()}
});

test('failed retry does not cancel explicit pause or grant unheard advancement',async()=>{
 const f=setup();let p;try{p=await start(f);await p.play();p.pause();f.element.currentTime=.28;f.advanceAudio(30);await assert.rejects(p.play(),/position changed while paused/);assert.equal(p.status().phase,'paused');await fill(p);assert.equal(f.receiver.status().ledger.cursor,.25)}finally{if(p)await p.close();await f.close()}
});
test('reentrant pause during preflight supersedes play and prevents native start',async()=>{
 const f=setup();let p,armed=false;try{p=await start(f,{canConsume:()=>{if(armed){armed=false;p.pause()}return true}});p.pause();const before=globalThis.__retainedFake.plays;armed=true;await assert.rejects(p.play(),/superseded/);assert.equal(globalThis.__retainedFake.plays,before);assert.equal(p.status().phase,'paused')}finally{if(p)await p.close();await f.close()}
});
test('a newer reentrant valid play supersedes its outer preflight',async()=>{
 const f=setup();let p,armed=false,nested;try{p=await start(f,{canConsume:()=>{if(armed){armed=false;nested=p.play()}return true}});p.pause();armed=true;await assert.rejects(p.play(),/superseded/);await nested;assert.equal(p.status().phase,'playing');assert.equal(globalThis.__retainedFake.plays,1)}finally{if(p)await p.close();await f.close()}
});

test('programme waits through asynchronous positioning and automatically starts once after seeked',async()=>{
 const f=setup();let p,programme,notifications=0,time=0;const el=Object.assign(new EventTarget(),f.element);f.element=el;
 Object.defineProperty(el,'currentTime',{configurable:true,get(){return time},set(value){time=value;if(value===.25)this.seeking=true}});
 const silent={mute(){},pause(){},play:async()=>{}};
 const sync=()=>{if(!p||!programme)return;notifications++;const q=p.status(),h=retainedNativeHealth({begun:true,positioned:q.positioned,phase:q.phase,native:q.native,paused:el.paused,seeking:el.seeking});programme.setLive({sourceId:'R',available:!!q.native?.buffered.length,connected:true,decodable:!!q.native,startReady:h.ready})};
 programme=createProgrammePlayback({ports:{live:{mute:v=>el.muted=v,pause:()=>p?.pause(),play:()=>p.play()},video:silent,audio:silent},preservedLive:{pauseCommitted:()=>true,previewReservation:()=>({ok:false}),reserve:()=>({ok:false})}});
 try{await f.receive(2);f.receiver.begin(.25);p=createRetainedAudioPlayback({receiver:f.receiver,element:el,canConsume:()=>programme.canConsumeLive,now:f.audioNow,changed:()=>queueMicrotask(sync)});programme.backToLive();p.tick();await p.whenSettled();await new Promise(r=>setImmediate(r));
  assert.equal(el.seeking,true);assert.equal(globalThis.__retainedFake.plays,0);assert.equal(programme.canConsumeLive,false);assert.equal(programme.state.blocked,null);assert.equal(f.receiver.status().ledger.cursor,.25);
  el.seeking=false;el.dispatchEvent(new Event('seeked'));await new Promise(r=>setImmediate(r));assert.equal(globalThis.__retainedFake.plays,1);assert.equal(programme.state.owner,'live');assert.equal(programme.state.blocked,null);assert.equal(f.receiver.status().ledger.cursor,.25);const before=notifications;el.dispatchEvent(new Event('seeked'));await new Promise(r=>setImmediate(r));assert.equal(globalThis.__retainedFake.plays,1);assert.equal(notifications,before);programme.pause();await new Promise(r=>setImmediate(r));el.seeking=true;el.dispatchEvent(new Event('seeking'));el.seeking=false;el.dispatchEvent(new Event('seeked'));await new Promise(r=>setImmediate(r));assert.equal(globalThis.__retainedFake.plays,1);assert.equal(programme.state.intent,'paused');assert.equal(programme.canConsumeLive,false);
 }finally{programme.pause();await p?.close();await f.close()}
});

test('seek completion is fenced after owner replacement and close; heartbeat detects a missed event',async()=>{
 for(const mode of ['owner','replacement','closed','heartbeat']){const f=setup();let p,changed=0,owned=true,time=0;const el=Object.assign(new EventTarget(),f.element);f.element=el;Object.defineProperty(el,'currentTime',{configurable:true,get(){return time},set(value){time=value;if(value===.25)this.seeking=true}});
 try{await f.receive(2);f.receiver.begin(.25);p=createRetainedAudioPlayback({receiver:f.receiver,element:el,ownerCurrent:()=>owned,canConsume:()=>true,now:f.audioNow,changed:()=>changed++});await fill(p);assert.equal(el.seeking,true);if(mode==='owner')owned=false;if(mode==='replacement')el.src='replacement';if(mode==='closed')await p.close();const before=changed;el.seeking=false;if(mode==='heartbeat'){p.tick();await p.whenSettled();assert.ok(changed>before)}else{el.dispatchEvent(new Event('seeked'));assert.equal(changed,before)}assert.equal(f.receiver.status().ledger.cursor,.25);assert.equal(globalThis.__retainedFake.plays,0)}finally{await p?.close();await f.close()}}
});
test('coherent deadline observes between commits without advancing the saved cursor', async () => {
 const f = setup(); let playback;
 try {
  playback = await start(f); await playback.play();
  assert.equal(f.receiver.status().ledger.cursor, .25);
  f.advanceAudio(200); f.element.currentTime = .45;
  const evidence = playback.deadlineEvidence();
  assert.equal(evidence.state, 'playing'); assert.ok(evidence.deadlineAtMs > f.audioNow());
  assert.equal(f.receiver.status().ledger.cursor, .25);
  f.element.seeking = true; assert.equal(playback.deadlineEvidence().state, 'unknown');
  f.element.seeking = false; f.element.muted = true;
  assert.equal(playback.deadlineEvidence().state, 'unknown');
  f.element.muted = false; f.element.currentTime = .25; playback.pause();
  assert.equal(playback.deadlineEvidence().state, 'held');
  assert.equal(playback.deadlineEvidence().deadlineAtMs, null);
 } finally { if (playback) await playback.close(); await f.close(); }
});
test('reentrant owner change cannot yield a playback deadline', async () => {
 const f = setup(); let playback, allowed = true;
 try {
  playback = await start(f, {canConsume: () => { if (!allowed) f.element.src = 'replacement'; return true; }});
  await playback.play(); allowed = false;
  assert.equal(playback.deadlineEvidence().reason, 'fence');
  assert.equal(f.receiver.status().ledger.cursor, .25);
 } finally { if (playback) await playback.close(); await f.close(); }
});
test('real retained receiver and playback pair verified fetch through owned native append', async () => {
 const f = setup({remote: true}); let playback;
 try {
  playback = await start(f); await playback.play(); await f.receive(3); await fill(playback);
  const timing = f.receiver.serviceTiming(); assert.ok(timing); assert.ok(timing.durationMs >= 20);
  f.advanceAudio(200); f.element.currentTime = .45;
  assert.equal(playback.deadlineEvidence().state, 'playing');
  assert.equal(f.receiver.status().ledger.cursor, .25);
  f.dropPath(); assert.equal(timing.current(), false); assert.equal(f.receiver.serviceTiming(), null);
 } finally { if (playback) await playback.close(); await f.close(); }
});
test('reentrant seek without a seeking event cannot yield a stale deadline', async () => {
 const f = setup(); let playback, move = false;
 try {
  playback = await start(f, {canConsume: () => { if (move) f.element.currentTime += .5; return true; }});
  await playback.play(); move = true;
  assert.equal(playback.deadlineEvidence().state, 'unknown');
  assert.equal(f.receiver.status().ledger.cursor, .25);
 } finally { if (playback) await playback.close(); await f.close(); }
});
test('intentional clip hold cannot inflate service time and fresh playback recovers', async () => {
 const f = setup({remote: true}); let playback;
 try {
  playback = await start(f); await playback.play(); await f.receive(3); await fill(playback);
  const old = f.receiver.serviceTiming(); assert.ok(old);
  playback.pause(); assert.equal(f.receiver.serviceTiming(), null);
  f.advanceAudio(500000); await f.receive(4); await fill(playback);
  assert.equal(f.receiver.serviceTiming(), null, 'held reception is not a service sample');
  await playback.play(); await f.receive(5); await fill(playback);
  const fresh = f.receiver.serviceTiming(); assert.ok(fresh);
  assert.ok(fresh.durationMs < 1000, 'fresh work excludes the intentional hold');
  assert.equal(old.current(), false);
  f.advanceAudio(180000); assert.equal(f.receiver.serviceTiming(), null, 'stale evidence expires');
 } finally { if (playback) await playback.close(); await f.close(); }
});
test('a naturally advancing native clock can yield a coherent between-commit deadline', async () => {
 const f = setup(); let playback;
 try {
  playback = await start(f); await playback.play(); f.advanceAudio(200);
  let position = .45;
  Object.defineProperty(f.element, 'currentTime', {configurable: true,
   get() { position += .001; return position; }, set(value) { position = value; }});
  const evidence = playback.deadlineEvidence();
  assert.equal(evidence.state, 'playing');
  assert.ok(evidence.deadlineAtMs > f.audioNow());
  assert.equal(f.receiver.status().ledger.cursor, .25);
 } finally { if (playback) await playback.close(); await f.close(); }
});
test('ordinary read-ahead waiting is excluded from the next service estimate', async () => {
 const f = setup({remote: true}); let playback;
 try {
  playback = await start(f); await playback.play();
  await f.receive(3); f.advanceAudio(25000); await fill(playback);
  const timing = f.receiver.serviceTiming(); assert.ok(timing);
  assert.ok(timing.durationMs < 1000, 'scheduler wait is not network or append service');
  assert.equal(f.receiver.status().ledger.cursor, .25);
 } finally { if (playback) await playback.close(); await f.close(); }
});
test('native read-ahead cap waiting does not inflate paired service and playback recovers', async () => {
 const f = setup({remote: true}); let playback;
 try {
  playback = await start(f); await playback.play();
  for (let sequence = 3; sequence <= 32; sequence++) {
   await f.receive(sequence); await fill(playback);
  }
  assert.ok(!globalThis.__retainedFake.appended.includes(30), 'native 29.5-second cap holds later fragments');
  f.advanceAudio(5000); f.element.currentTime = 5.25; await fill(playback);
  assert.ok(globalThis.__retainedFake.appended.includes(30), 'playback progress reopens native room');
  const timing = f.receiver.serviceTiming(); assert.ok(timing);
  assert.ok(timing.durationMs < 1000, 'intentional read-ahead wait is excluded');
  assert.equal(f.receiver.status().ledger.cursor, 5.25);
 } finally { if (playback) await playback.close(); await f.close(); }
});


test('deadline accepts buffered ending playback and diagnoses unsafe state and ownership', async () => {
 const f = setup(); let playback, granted = true;
 try {
  playback = await start(f, {canConsume: () => granted}); await playback.play();
  f.advanceAudio(200); f.element.currentTime = .45;
  const fake = globalThis.__retainedFake;
  fake.nativeState = 'ending';
  assert.equal(playback.deadlineEvidence().state, 'playing');
  for (const state of ['ended', 'error', 'ready', 'malformed']) {
   fake.nativeState = state;
   assert.equal(playback.deadlineEvidence().reason, 'native-state');
  }
  fake.nativeState = 'ending'; granted = false;
  assert.equal(playback.deadlineEvidence().reason, 'grant');
  granted = true; f.element.seeking = true;
  assert.equal(playback.deadlineEvidence().reason, 'position');
  f.element.seeking = false; f.element.currentTime = 2;
  assert.equal(playback.deadlineEvidence().reason, 'buffer');
  f.element.currentTime = .45; f.element.src = 'other-owner';
  assert.equal(playback.deadlineEvidence().reason, 'fence');
 } finally { if (playback) await playback.close(); await f.close(); }
});


test('deadline unknown reasons identify missing source and invalid clock without moving cursor', async () => {
 const f = setup(); let playback, time = 0;
 try {
  playback = createRetainedAudioPlayback({receiver: f.receiver, element: f.element, now: () => time, canConsume: () => true});
  assert.equal(playback.deadlineEvidence().reason, 'source');
  await f.receive(2); f.receiver.begin(.25); await fill(playback); await playback.play();
  time = NaN;
  assert.equal(playback.deadlineEvidence().reason, 'clock');
  assert.equal(f.receiver.status().ledger.cursor, .25);
 } finally { if (playback) await playback.close(); await f.close(); }
});

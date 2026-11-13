// Real signed ledger and receiver; only native rendering and MP4 inspection are faked.
import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {build} from 'esbuild';
globalThis.crypto ??= webcrypto;
const timing=`export class AudioMp4Timing {inspect(b){return {mapping:{timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000},fragment:{startTicks:(b[0]-1)*48000,durationTicks:48000}}}}`;
const native=`export function createExperimentalNativeAudio(el,mime,onState,rolling){const ctl=globalThis.__retainedFake;const src='fake:'+ ++ctl.created;let playing=false,closed=false;const seq=[];const jobs=new Set();const track=p=>{jobs.add(p);void p.then(()=>jobs.delete(p),()=>jobs.delete(p));return p};const snap=()=>({state:closed?'closed':ctl.nativeState??(el.ended?'ended':playing?'playing':'ready'),intent:playing,currentTime:el.currentTime,buffered:seq.length?[[seq[0]-1,ctl.bufferEnd??seq.at(-1)]]:[],queuedBytes:0});ctl.dispatchNativeEnded=()=>{ctl.nativeState='ended';playing=false;onState(snap())};return {append(kind,n){return track((async()=>{if(kind==='init'){el.src=src;el.ended=false}else{ctl.attempted.push(n);if(ctl.holdAppend===n)await ctl.appendGate;if(closed||el.src!==src)throw Error('closed');seq.push(n);ctl.appended.push(n);if(seq.length===1&&el.currentTime<seq[0]-1)el.currentTime=seq[0]-1}onState(snap())})())},play(){ctl.plays++;return track((async()=>{if(ctl.immediateStart){el.paused=false;el.currentTime+=ctl.immediateAdvance||0}if(ctl.playGate)await ctl.playGate;if(!closed&&el.src===src){playing=true;el.paused=false;onState(snap())}})())},pause(){if(el.src===src){if(playing&&ctl.pauseAdvance)el.currentTime+=ctl.pauseAdvance;playing=false;el.paused=true;onState(snap())}},end(){ctl.endRequests=(ctl.endRequests??0)+1},async close(){closed=true;if(ctl.closeGate)await ctl.closeGate;if(el.src===src){el.paused=true;el.src=''}},async whenSettled(){while(jobs.size)await Promise.allSettled([...jobs]);ctl.settleCalls=(ctl.settleCalls??0)+1;if(ctl.holdSettleCall===ctl.settleCalls){ctl.settleStarted?.();await ctl.settleGate}return {verified:!ctl.closeFails}},snapshot:snap,ownsElement:()=>!closed&&el.src===src}}`;
const bundle=await build({stdin:{contents:`export {createProgrammePlayback} from './src/programme-playback';export {createSharedRetainedBudget} from './src/shared-retained-budget';export {signArchiveRecord,archiveRecordDescriptors} from './src/audio-archive-contract';export {signHistoryGrant} from './src/live-audio-history-contract';export {buildObjectInfo} from './src/object-integrity';export {createRetainedProgrammeAudioBridge} from './src/retained-programme-audio-bridge';export {signAudioRenditionHead} from './src/live-audio-rendition-contract';`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'renderer-boundaries',setup(b){b.onResolve({filter:/\.\/(audio-mp4-timing|experimental-native-audio)$/},a=>({path:a.path,namespace:'fake'}));b.onLoad({filter:/.*/,namespace:'fake'},a=>({contents:a.path.includes('timing')?timing:native,loader:'js'}))}}]});
const {createProgrammePlayback,createSharedRetainedBudget,createRetainedProgrammeAudioBridge,signAudioRenditionHead,signArchiveRecord,archiveRecordDescriptors,buildObjectInfo,signHistoryGrant}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const pair=await crypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify']);
const key=Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url');
const map={timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000};
const bytes=n=>new Uint8Array(100).fill(n%256),hash=n=>n.toString(16).padStart(40,'0');
const digest=async b=>Buffer.from(await crypto.subtle.digest('SHA-256',b)).toString('hex');
async function archiveWindow({cursor=.25,ended=false,last=6,terminalState='ended'}={}){
 const group={recordingId:'R'.repeat(43),epochId:'E'.repeat(43),profile:'aac48mono'};
 const content=await Promise.all(Array.from({length:last+1},async(_,n)=>{
  const data=bytes(n),{info}=await buildObjectInfo(data);
  return {bytes:data,hash:Buffer.from(await crypto.subtle.digest('SHA-1',info)).toString('hex'),sha:await digest(data)};
 }));
 const init=[100,content[0].hash,content[0].sha],records=[],objects=[];
 const common={version:1,roomId:'room',sourceKey:key,group,policy:{roomExpiresAtMs:200000,forward:'members-until-expiry'},map,init};
 for(let n=1;n<=last;n++){
  const record=await signArchiveRecord({...common,type:'same-end-audio-archive',media:[[n,(n-1)*48000,48000,100,content[n].hash,content[n].sha]]},pair.privateKey);
  records.push(record);const d=archiveRecordDescriptors(record);
  if(n===1)objects.push({descriptor:d.init,bytes:content[0].bytes});
  objects.push({descriptor:d.media,bytes:content[n].bytes});
 }
 if(ended)records.push(await signArchiveRecord({...common,type:'same-end-audio-archive-terminal',final:records.at(-1).media[0],state:terminalState},pair.privateKey));
 return {records,objects,cursor,localOwnerCurrent:()=>true};
}
async function head(first,last,sequence,{profile='aac48mono',epoch='E'.repeat(43),state='running'}={}){const media=[];for(let n=first;n<=last;n++)media.push([n,(n-1)*48000,48000,100,hash(n+1),await digest(bytes(n))]);return signAudioRenditionHead({type:'live-audio-rendition-head',version:2,roomId:'room',sourceKey:key,recordingId:'R'.repeat(43),epochId:epoch,profile,sequence,issuedAtMs:100000,expiresAtMs:115000,state,map,init:[100,hash(1),await digest(bytes(0))],media},pair.privateKey)}
function setup(extra={}){
 let mono=0,grant=true,current=true,heartbeat,cleared=0,fetches=0;const element={currentTime:0,paused:true,seeking:false,muted:true,volume:1,playbackRate:1,src:''};globalThis.__retainedFake={created:0,appended:[],attempted:[],plays:0};
 const bridge=createRetainedProgrammeAudioBridge({roomId:'room',sourceKey:key,profile:'aac48mono',element,fetch:async d=>{fetches++;return bytes(d.sequence)},current:()=>current,canConsume:()=>grant,maxBytes:4*1024*1024,maxEntries:256,maxDurationSeconds:180,sourceEnvelope:{maxBytesPerSecond:100,burstBytes:0,minFragmentSeconds:1},now:()=>100000,monotonicNow:()=>mono,setHeartbeat:(fn,ms)=>{assert.equal(ms,200);heartbeat=fn;return 1},clearHeartbeat:()=>cleared++,...extra});
 return {bridge,element,tick:()=>heartbeat(),setMono:n=>mono=n,grant:v=>grant=v,stale:()=>current=false,get fetches(){return fetches},get cleared(){return cleared},async drain(){await bridge.whenSettled();bridge.tick();await bridge.whenSettled();},async close(){await bridge.close();await bridge.whenSettled();delete globalThis.__retainedFake}};
}
async function ready(f){f.bridge.updateHead(await head(1,6,1));f.bridge.tick();await f.drain();f.bridge.tick();await f.drain();assert.equal(f.bridge.status().begun,true);assert.equal(f.bridge.status().playback.phase,'ready');}
const env={clipSeconds:2,recoverySeconds:1,maxBytesPerSecond:100,maxFragments:3};

test('a second reservation after thirty seconds of retained audio preserves the exact cursor',async()=>{
 const f=setup({profile:'aac96',diagnostics:true,allowReservations:true,onReservationExhausted:()=>{}}),long={clipSeconds:30,recoverySeconds:10,maxBytesPerSecond:100,maxFragments:40};
 try{f.bridge.updateHead(await head(1,6,1,{profile:'aac96'}));f.bridge.tick();await f.drain();f.bridge.tick();await f.drain();assert.equal(f.bridge.status().playback.phase,'ready');f.bridge.setMuted(false);await f.bridge.play();f.bridge.pause();const first=f.bridge.reserve(long);assert(first.ok);const saved=f.bridge.status().receiver.ledger.cursor;
  for(let n=7;n<=36;n++){f.setMono((n-6)*1000);f.bridge.updateHead(await head(Math.max(1,n-15),n,n-5,{profile:'aac96'}));await f.drain()}
  assert.equal(f.bridge.status().receiver.ledger.cursor,saved);assert.equal(f.bridge.status().receiver.ledger.receivedEdge,36);assert(first.lease.release());f.bridge.setMuted(false);await f.bridge.play();f.setMono(30500);f.element.currentTime=saved+.5;f.bridge.pause();assert.equal(f.bridge.status().receiver.ledger.cursor,saved+.5);const second=f.bridge.reserve(long);assert(second.ok);assert.equal(f.bridge.status().failed,null);assert.equal(f.bridge.status().failureDiagnostic,null);assert(second.lease.release());
 }finally{await f.close()}
});

test('test-mode bridge failure diagnostics use fixed origin and recognized code without private detail',async()=>{
 const f=setup({diagnostics:true,monotonicNow:()=>NaN});try{f.bridge.tick();const s=f.bridge.status();assert(s.failed);assert.deepEqual(s.failureDiagnostic,{origin:'tick',code:'monotonic-clock',exceptionName:'Error'});assert(!JSON.stringify(s.failureDiagnostic).includes(s.failed))}finally{await f.close()}
});

test('unrecognized and inherited-property error text is never exported in diagnostics',async()=>{
 for(const text of ['private token or URL','constructor']){const f=setup({diagnostics:true,monotonicNow:()=>{throw Error(text)}});try{f.bridge.tick();const d=f.bridge.status().failureDiagnostic;assert.deepEqual(d,{origin:'tick',code:'unknown',exceptionName:'Error'});assert(!JSON.stringify(d).includes(text))}finally{await f.close()}}
 const f=setup({monotonicNow:()=>NaN});try{f.bridge.tick();assert.equal(f.bridge.status().failureDiagnostic,null)}finally{await f.close()}
});

test('real receiver retains newly received signed audio while paused, then resumes saved cursor',async()=>{
 const f=setup();try{await ready(f);f.bridge.setMuted(false);await f.bridge.play();f.setMono(500);f.element.currentTime=.5;f.bridge.pause();assert.equal(f.bridge.pauseCommitted(),true);f.bridge.setMuted(true);const saved=f.bridge.status().receiver.ledger.cursor;assert.equal(saved,.5);
  f.bridge.updateHead(await head(1,7,2));f.bridge.tick();await f.drain();assert.equal(f.bridge.status().receiver.ledger.receivedEdge,7);assert.equal(f.bridge.status().receiver.ledger.cursor,saved);f.bridge.setMuted(false);await f.bridge.play();assert.equal(f.element.currentTime,saved);assert.equal(f.element.playbackRate,1);
 }finally{await f.close()}
});
test('grant gates play and pausing commits before muting',async()=>{
 const f=setup();try{await ready(f);f.grant(false);assert.throws(()=>f.bridge.setMuted(false),/grant/);await assert.rejects(f.bridge.play(),/grant/);f.grant(true);f.bridge.setMuted(false);await f.bridge.play();f.setMono(500);f.element.currentTime=.5;f.bridge.setMuted(true);assert.equal(f.element.muted,true);assert.equal(f.bridge.pauseCommitted(),true);assert.equal(f.bridge.status().receiver.ledger.cursor,.5)}finally{await f.close()}
});
test('signed wrong profile and changed source never clear verified unheard audio',async()=>{
 const f=setup();try{await ready(f);const before=f.bridge.status().receiver.ledger;const wrong=await head(1,6,2,{profile:'aac96'});assert.throws(()=>f.bridge.updateHead(wrong),/profile/i);assert.equal(f.bridge.status().receiver.ledger.entries,before.entries);assert.equal(f.bridge.status().failed,null);
  const other=await head(1,6,2,{epoch:'F'.repeat(43)});assert.throws(()=>f.bridge.updateHead(other),/identity/i);const after=f.bridge.status();assert.equal(after.closed,false);assert(after.failed);assert.equal(after.receiver.ledger.cursor,before.cursor);assert.equal(after.receiver.ledger.entries,before.entries);assert.equal(after.receiver.ledger.bytesUsed,before.bytesUsed);const settled=await f.bridge.whenSettled();assert.equal(settled.verified,true);assert(settled.operationalError);
 }finally{await f.close()}
});
test('finished short source joins when all of its signed audio has arrived',async()=>{
 const f=setup();try{f.bridge.updateHead(await head(1,2,1,{state:'ended'}));f.bridge.tick();await f.drain();f.bridge.tick();await f.drain();assert.equal(f.bridge.status().receiver.phase,'ended');assert.equal(f.bridge.status().begun,true);assert.equal(f.bridge.status().playback.phase,'ready')}finally{await f.close()}
});
test('real reservation pressure releases through owner and retries authenticated head',async()=>{
 let lease,asked=0;const f=setup({allowReservations:true,onReservationExhausted:()=>{asked++;assert.equal(lease.release(),true)}});try{await ready(f);f.bridge.setMuted(false);await f.bridge.play();f.bridge.pause();const result=f.bridge.reserve(env);assert.equal(result.ok,true);lease=result.lease;f.bridge.updateHead(await head(1,10,2));assert.equal(asked,1);assert.equal(f.bridge.status().receiver.ledger.hasReservation,false);f.bridge.tick();await f.drain();assert.equal(f.bridge.status().receiver.ledger.receivedEdge,10)}finally{await f.close()}
});
test('deadline blocks head until owner releases; stale lease cannot cancel next deadline',async()=>{
 let oldLease,newLease,permit=false,calls=0;const f=setup({allowReservations:true,onReservationExhausted:()=>{calls++;if(permit)newLease.release()}});try{await ready(f);f.bridge.setMuted(false);await f.bridge.play();f.bridge.pause();oldLease=f.bridge.reserve(env).lease;assert.equal(oldLease.release(),true);newLease=f.bridge.reserve(env).lease;assert.equal(oldLease.release(),false);f.setMono(3000);const next=await head(1,7,2);assert.throws(()=>f.bridge.updateHead(next),/pressure/);assert.equal(f.bridge.status().receiver.ledger.receivedEdge,6);assert.equal(calls,1);permit=true;f.bridge.updateHead(next);assert.equal(calls,2);f.bridge.tick();await f.drain();assert.equal(f.bridge.status().receiver.ledger.receivedEdge,7)}finally{await f.close()}
});
test('heartbeat expiry asks owner before attempting another receive',async()=>{
 let lease,calls=0;const f=setup({allowReservations:true,onReservationExhausted:()=>{calls++;lease.release()}});try{await ready(f);f.bridge.setMuted(false);await f.bridge.play();f.bridge.pause();lease=f.bridge.reserve(env).lease;f.setMono(3000);f.tick();assert.equal(calls,1);assert.equal(f.bridge.status().receiver.ledger.hasReservation,false)}finally{await f.close()}
});
test('stale session closes timer and joins owned cleanup',async()=>{const f=setup();await ready(f);f.stale();f.tick();assert.equal(f.cleared,1);assert.equal(f.bridge.status().closed,true);await f.close()});

test('archive import restores the saved position with no fabricated head or network fetch',async()=>{
 const f=setup();try{
  const before=f.fetches;await f.bridge.importArchiveWindow(await archiveWindow());
  f.tick();await f.drain();assert.equal(f.bridge.status().receiver.ledger.cursor,.25);
  assert.equal(f.bridge.status().identity.profile,'aac48mono');assert.equal(f.element.currentTime,.25);
  assert.equal(f.fetches,before);f.bridge.setMuted(false);await f.bridge.play();
  assert.equal(f.element.currentTime,.25);assert.equal(f.element.playbackRate,1);
 }finally{await f.close()}
});

test('cold restored running cursor waits for contiguous reserve through delayed archive refill',async()=>{
 const f=setup();try{
  const initial=await archiveWindow({cursor:5.5,last:6});await f.bridge.importArchiveWindow(initial);f.tick();await f.drain();
  assert.equal(f.bridge.status().receiver.ledger.cursor,5.5);assert.equal(f.bridge.status().restoreReservePending,true);
  f.bridge.setMuted(false);await assert.rejects(f.bridge.play(),/not ready/);assert.equal(globalThis.__retainedFake.plays,0);
  const next=await archiveWindow({cursor:5.5,last:11});
  await f.bridge.importArchiveWindow({records:next.records.slice(6),objects:next.objects.slice(7),localOwnerCurrent:()=>true});
  f.tick();await f.drain();assert.equal(f.bridge.status().receiver.ledger.cursor,5.5);assert.equal(f.bridge.status().restoreReservePending,false);
  await f.bridge.play();assert.equal(globalThis.__retainedFake.plays,1);assert.equal(f.element.currentTime,5.5);assert.equal(f.element.playbackRate,1);
 }finally{await f.close()}
});

test('restored half second waits through delayed signed history repair before normal play',async()=>{
 let release,started;const pending=new Promise(r=>release=r),requestStarted=new Promise(r=>started=r);const all=await archiveWindow({cursor:5.5,last:13});
 const f=setup({history:{requester:'viewer',request:async q=>{started();await pending;return signHistoryGrant({type:'live-audio-history-grant',version:1,roomId:'room',sourceKey:key,requester:'viewer',nonce:'N'.repeat(43),query:q,issuedAtMs:100000,expiresAtMs:115000,map,init:all.records[0].init,media:all.records.slice(6,11).map(r=>r.media[0])},pair.privateKey)},fetch:async(_g,d)=>bytes(d.sequence)}});
 try{
  await f.bridge.importArchiveWindow({records:all.records.slice(0,6),objects:all.objects.slice(0,7),cursor:5.5,localOwnerCurrent:()=>true});
  const latest=await signAudioRenditionHead({type:'live-audio-rendition-head',version:2,roomId:'room',sourceKey:key,recordingId:'R'.repeat(43),epochId:'E'.repeat(43),profile:'aac48mono',sequence:1,issuedAtMs:100000,expiresAtMs:115000,state:'running',map,init:all.records[0].init,media:all.records.slice(11,13).map(r=>r.media[0])},pair.privateKey);
  f.bridge.updateHead(latest);f.tick();await requestStarted;f.bridge.setMuted(false);await assert.rejects(f.bridge.play(),/not ready/);
  assert.equal(f.bridge.status().receiver.ledger.cursor,5.5);assert.equal(globalThis.__retainedFake.plays,0);
  release();for(let i=0;i<16;i++){f.tick();await f.bridge.whenSettled()}
  assert(f.bridge.status().receiver.ledger.receivedEdge>=11);assert.equal(f.bridge.status().receiver.ledger.cursor,5.5);assert.equal(f.bridge.status().restoreReservePending,false);
  await f.bridge.play();assert.equal(f.element.currentTime,5.5);assert.equal(f.element.playbackRate,1);assert.equal(globalThis.__retainedFake.plays,1);
 }finally{release();await f.close()}
});
for(const suspended of [false,true]) test(`cold restored complete short tail may play without the running reserve ${suspended?'while suspended':'while connected'}`,async()=>{
 const f=setup({ownerCurrent:()=>true,allowLocalReplayWhileDisconnected:true});try{if(suspended){await f.bridge.suspendTransport();f.stale()}await f.bridge.importArchiveWindow(await archiveWindow({cursor:5.5,ended:true}));f.tick();await f.drain();
  assert.equal(f.bridge.status().receiver.phase,'ended');assert.equal(f.bridge.status().restoreReservePending,false);
  f.bridge.setMuted(false);await f.bridge.play();assert.equal(f.element.currentTime,5.5);assert.equal(globalThis.__retainedFake.plays,1);
 }finally{await f.close()}
});
test('signed error terminal preserves the cursor and bytes but never grants the normal short-tail exception',async()=>{
 const f=setup();try{
  const result=await f.bridge.importArchiveWindow(await archiveWindow({cursor:5.5,ended:true,terminalState:'error'}));
  assert.equal(result.completed,false);assert.equal(result.terminalError,true);
  let state=f.bridge.status();assert.equal(state.receiver.phase,'error');assert.match(state.receiver.detail,/error/);
  assert.equal(state.receiver.ledger.cursor,5.5);assert.equal(state.receiver.ledger.receivedEdge,6);assert(state.receiver.ledger.bytesUsed>0);
  f.tick();await f.drain();state=f.bridge.status();assert(state.failed);assert.equal(state.restoreReservePending,true);
  assert.equal(state.receiver.ledger.cursor,5.5);assert(state.receiver.ledger.bytesUsed>0);await assert.rejects(f.bridge.play());assert.equal(globalThis.__retainedFake.plays,0);
 }finally{await f.close()}
});
for(const suspended of [false,true]) test(`signed error with a full running reserve never plays ${suspended?'while suspended':'while connected'}`,async()=>{
 const f=setup({ownerCurrent:()=>true,allowLocalReplayWhileDisconnected:true});try{
  if(suspended){await f.bridge.suspendTransport();f.stale()}
  const result=await f.bridge.importArchiveWindow(await archiveWindow({cursor:.25,ended:true,terminalState:'error'}));
  assert.equal(result.terminalError,true);let state=f.bridge.status();assert(state.failed);assert.equal(state.receiver.phase,'error');
  assert.equal(state.receiver.ledger.cursor,.25);assert.equal(state.receiver.ledger.receivedEdge,6);assert(state.receiver.ledger.bytesUsed>0);
  f.tick();await f.drain();state=f.bridge.status();assert.equal(state.restoreReservePending,true);assert.equal(state.receiver.ledger.cursor,.25);assert(state.receiver.ledger.bytesUsed>0);
  assert.throws(()=>f.bridge.setMuted(false));await assert.rejects(f.bridge.play());
  if(suspended)assert.throws(()=>f.bridge.rebindTransport({roomId:'room',sourceKey:key,current:()=>true,fetch:async d=>bytes(d.sequence)}));
  assert.equal(globalThis.__retainedFake.plays,0);
 }finally{await f.close()}
});
test('a saved terminal end stays explicit and creates no native playback claim',async()=>{
 const f=setup();try{
  await f.bridge.importArchiveWindow(await archiveWindow({cursor:6,ended:true}));f.tick();await f.drain();
  const state=f.bridge.status();assert.equal(state.restoredTerminal,true);assert.equal(state.receiver.phase,'ended');
  assert.equal(state.receiver.ledger.cursor,6);assert.equal(state.receiver.ledger.receivedEdge,6);
  assert.equal(globalThis.__retainedFake.created,0);assert.equal(state.playback.native,null);
  await assert.rejects(f.bridge.play());
 }finally{await f.close()}
});
test('opted-in local playback keeps its owner while network intake is suspended',async()=>{
 let owner=true;const f=setup({ownerCurrent:()=>owner,allowLocalReplayWhileDisconnected:true});
 try{
  await ready(f);f.bridge.setMuted(false);await f.bridge.play();f.stale();f.tick();await f.drain();
  assert.equal(f.bridge.status().suspended,true);assert.equal(f.element.paused,false);
  f.setMono(500);f.element.currentTime=.5;f.tick();await f.drain();assert.equal(f.bridge.status().receiver.ledger.cursor,.5);
  f.bridge.pause();assert.equal(f.bridge.pauseCommitted(),true);await f.bridge.play();
  assert.equal(f.element.currentTime,.5);owner=false;f.tick();await f.drain();assert.equal(f.bridge.status().closed,true);
 }finally{await f.close()}
});
test('settled network suspension does not revoke separately authorised local import',async()=>{
 const f=setup({ownerCurrent:()=>true,allowLocalReplayWhileDisconnected:true});try{
  await f.bridge.suspendTransport();f.stale();await f.bridge.importArchiveWindow(await archiveWindow());
  f.tick();await f.drain();assert.equal(f.element.currentTime,.25);assert.equal(f.bridge.status().suspended,true);
  f.bridge.setMuted(false);await f.bridge.play();assert.equal(f.element.currentTime,.25);
 }finally{await f.close()}
});
test('recovery can settle network intake while the stable local audio owner keeps playing',async()=>{
 const f=setup({ownerCurrent:()=>true,allowLocalReplayWhileDisconnected:true});try{
  await ready(f);f.bridge.setMuted(false);await f.bridge.play();await f.bridge.suspendNetwork();
  assert.equal(f.element.paused,false);f.setMono(500);f.element.currentTime=.5;f.tick();await f.drain();
  assert.equal(f.bridge.status().receiver.ledger.cursor,.5);assert.equal(f.bridge.status().suspended,true);
 }finally{await f.close()}
});
test('owner loss silences an active player even while an archive digest is stalled',async()=>{
 let owner=true,release,started;const gate=new Promise(r=>release=r),began=new Promise(r=>started=r);
 const f=setup({ownerCurrent:()=>owner});const subtle=crypto.subtle,nativeDigest=subtle.digest,original=Object.getOwnPropertyDescriptor(subtle,'digest');
 let importing;
 try{
  await f.bridge.importArchiveWindow(await archiveWindow());f.tick();await f.drain();f.bridge.setMuted(false);await f.bridge.play();
  const next=await archiveWindow({last:7});
  Object.defineProperty(subtle,'digest',{configurable:true,value:function(algorithm,data){
   const actual=Reflect.apply(nativeDigest,this,[algorithm,data]);
   if(new Uint8Array(data).length===100&&new Uint8Array(data)[0]===7){started();return gate.then(()=>actual)}return actual;
  }});
  importing=f.bridge.importArchiveWindow({records:[next.records[6]],objects:[next.objects[7]],localOwnerCurrent:()=>owner});
  const rejected=assert.rejects(importing,/closed|owner|superseded/i);await began;owner=false;f.tick();await new Promise(r=>setImmediate(r));
  assert.equal(f.element.paused,true);assert.equal(f.bridge.status().closed,true);
  release();await rejected;
 }finally{
  release?.();if(original)Object.defineProperty(subtle,'digest',original);else delete subtle.digest;
  if(importing)await importing.catch(()=>{});await f.close();
 }
});
test('a later terminal seal preserves the existing decoder until its real end',async()=>{
 const f=setup();try{
  const initial=await archiveWindow({cursor:.25});await f.bridge.importArchiveWindow(initial);f.tick();await f.drain();
  f.bridge.setMuted(false);await f.bridge.play();f.setMono(5750);f.element.currentTime=6;f.tick();await f.drain();
  assert.equal(f.bridge.status().receiver.ledger.cursor,6);
  const final=await archiveWindow({cursor:6,ended:true});
  await f.bridge.importArchiveWindow({records:[final.records[5],final.records[6]],objects:[],localOwnerCurrent:()=>true});
  f.tick();await f.drain();const state=f.bridge.status();
  assert.equal(state.restoredTerminal,false,'a running decoder does not become a cold restored terminal');
  assert.equal(state.begun,true);assert.equal(state.receiver.phase,'ended');assert.equal(globalThis.__retainedFake.endRequests,1);
  assert.notEqual(state.playback.phase,'ended','native EOS remains a separate future observation');
 }finally{await f.close()}
});

test('identity failure commits the final heard position before revoking its grant',async()=>{
 const f=setup();try{await ready(f);f.bridge.setMuted(false);await f.bridge.play();f.setMono(500);f.element.currentTime=.5;const other=await head(1,6,2,{epoch:'F'.repeat(43)});assert.throws(()=>f.bridge.updateHead(other),/identity/i);const status=f.bridge.status();assert(status.failed);assert.equal(status.receiver.ledger.cursor,.5);assert.equal(status.receiver.ledger.receivedEdge,6);assert(status.receiver.ledger.bytesUsed>0);assert.equal(status.closed,false);assert.equal((await f.bridge.whenSettled()).verified,true)}finally{await f.close()}
});
for(const releaseImmediately of [true,false]) test(`a fetch held across expiry ${releaseImmediately?'commits after owner release':'waits without discarding backlog'}`,async()=>{
 let started,resolveFetch,lease,calls=0;const begun=new Promise(r=>started=r),gate=new Promise(r=>resolveFetch=r);const f=setup({allowReservations:true,onReservationExhausted:()=>{calls++;if(releaseImmediately)lease.release()},fetch:async d=>{if(d.sequence===7){started();return gate}return bytes(d.sequence)}});
 try{await ready(f);f.bridge.setMuted(false);await f.bridge.play();f.bridge.pause();lease=f.bridge.reserve(env).lease;f.bridge.updateHead(await head(1,7,2));f.bridge.tick();await begun;f.setMono(3000);resolveFetch(bytes(7));await f.bridge.whenSettled();const status=f.bridge.status();assert.equal(calls,1);
  if(releaseImmediately){assert.equal(status.receiver.ledger.receivedEdge,7);assert.equal(status.receiver.ledger.hasReservation,false)}
  else{assert.equal(status.receiver.phase,'owner-wait');assert.equal(status.receiver.ledger.receivedEdge,6);assert.equal(status.receiver.ledger.hasReservation,true);assert.equal(lease.release(),true);f.bridge.tick();await f.drain();assert.equal(f.bridge.status().receiver.ledger.receivedEdge,7)}
 }finally{resolveFetch?.(bytes(7));await f.close()}
});
test('expiry reached during digest is checked again before verified bytes commit',async()=>{
 let lease,releaseDigest,started;const begun=new Promise(r=>started=r),gate=new Promise(r=>releaseDigest=r),subtle=crypto.subtle,original=Object.getOwnPropertyDescriptor(subtle,'digest'),native=subtle.digest;const f=setup({allowReservations:true,onReservationExhausted:()=>{}});
 try{await ready(f);f.bridge.setMuted(false);await f.bridge.play();f.bridge.pause();lease=f.bridge.reserve(env).lease;const next=await head(1,7,2);Object.defineProperty(subtle,'digest',{configurable:true,value:function(algorithm,data){const actual=Reflect.apply(native,this,[algorithm,data]);if(new Uint8Array(data)[0]===7){started();return gate.then(()=>actual)}return actual}});f.bridge.updateHead(next);f.bridge.tick();await begun;f.setMono(3000);releaseDigest();await f.bridge.whenSettled();assert.equal(f.bridge.status().receiver.phase,'owner-wait');assert.equal(f.bridge.status().receiver.ledger.receivedEdge,6);assert.equal(lease.release(),true);if(original)Object.defineProperty(subtle,'digest',original);else delete subtle.digest;f.bridge.tick();await f.drain();assert.equal(f.bridge.status().receiver.ledger.receivedEdge,7)
 }finally{releaseDigest?.();if(original)Object.defineProperty(subtle,'digest',original);else delete subtle.digest;await f.close()}
});

test('final-pause callbacks cannot reenter discovery or start reception while failure is being committed', async () => {
    let probing = false, attempted = false, accepted = false, valid;
    const f = setup({canConsume: () => {
        if (probing && !attempted) {
            attempted = true;
            try { f.bridge.updateHead(valid); accepted = true; } catch { /* New work must be rejected. */ }
            f.bridge.tick();
        }
        return true;
    }});
    try {
        await ready(f); f.bridge.setMuted(false); await f.bridge.play();
        const before = f.bridge.status().receiver.ledger;
        valid = await head(1, 7, 2);
        const replacement = await head(1, 6, 2, {epoch: 'F'.repeat(43)});
        f.setMono(500); f.element.currentTime = .5; probing = true;
        assert.throws(() => f.bridge.updateHead(replacement), /identity/i);
        assert.equal(attempted, true, 'exercise a synchronous callback during final pause');
        assert.equal(accepted, false, 'reentrant discovery cannot add or replace source metadata');
        const after = f.bridge.status().receiver.ledger;
        assert.equal(after.entries, before.entries);
        assert.equal(after.receivedEdge, before.receivedEdge);
        assert.equal(after.cursor, .5, 'the preceding audible grant still commits the final heard position');
        assert.equal((await f.bridge.whenSettled()).verified, true);
    } finally { await f.close(); }
});

// These tests keep the signed ledger and receiver real and model native output.
test('receive-only fence settles a delayed fetch without pausing granted playback',async()=>{
 let started,release;const begun=new Promise(r=>started=r),gate=new Promise(r=>release=r);
 const f=setup({fetch:async d=>{if(d.sequence===7){started();await gate}return bytes(d.sequence)}});
 try{
  await ready(f);f.bridge.setMuted(false);await f.bridge.play();
  f.bridge.updateHead(await head(1,7,2));f.bridge.tick();await begun;
  const before=f.bridge.status().receiver.ledger;let settled=false;
  const fence=f.bridge.fenceReception().then(value=>{settled=true;return value});
  await Promise.resolve();assert.equal(settled,false);assert.equal(f.element.paused,false);
  release();const tail=await fence;assert.equal(tail.sequence,6);assert.equal(tail.endTicks,288000);
  assert.equal(BigInt(tail.sourceNumerator),6n*BigInt(tail.sourceDenominator));
  assert.equal(f.bridge.status().receiver.ledger.receivedEdge,before.receivedEdge);
  assert.equal(f.bridge.status().receiver.ledger.cursor,before.cursor);assert.equal(f.element.paused,false);
  f.setMono(500);f.element.currentTime=.5;f.bridge.tick();await f.drain();
  assert.equal(f.bridge.status().receiver.ledger.cursor,.5);assert.equal(f.element.paused,false);
  assert.throws(()=>f.bridge.updateHead({}),/suspended/);
  f.bridge.resumeReception();f.bridge.tick();await f.drain();assert.equal(f.bridge.status().receiver.ledger.receivedEdge,7);
 }finally{release?.();await f.close()}
});
test('receive fence keeps the exact clip lease and its deadline active',async()=>{
 let lease,calls=0;const f=setup({allowReservations:true,onReservationExhausted:()=>{calls++;lease.release()}});
 try{await ready(f);f.bridge.setMuted(false);await f.bridge.play();f.bridge.pause();
  lease=f.bridge.reserve(env).lease;const tail=await f.bridge.fenceReception();
  assert.equal(tail.sequence,6);assert.equal(f.bridge.status().receiver.ledger.hasReservation,true);
  f.setMono(3000);f.tick();assert.equal(calls,1);assert.equal(f.bridge.status().receiver.ledger.hasReservation,false);
 }finally{await f.close()}
});
test('close supersedes a pending fence and cannot return a stale tail',async()=>{
 let started,release;const begun=new Promise(r=>started=r),gate=new Promise(r=>release=r);
 const f=setup({fetch:async d=>{if(d.sequence===7){started();await gate}return bytes(d.sequence)}});
 try{await ready(f);f.bridge.updateHead(await head(1,7,2));f.bridge.tick();await begun;
  const pending=f.bridge.fenceReception(),rejected=assert.rejects(pending,/superseded|unavailable/);
  const close=f.bridge.close();release();await rejected;await close;
 }finally{release?.();await f.close()}
});

test('fence waits for digest and rejects its post-fence commit',async()=>{
 let started,release;const begun=new Promise(r=>started=r),gate=new Promise(r=>release=r);
 const subtle=crypto.subtle,original=Object.getOwnPropertyDescriptor(subtle,'digest'),native=subtle.digest;
 const f=setup();try{
  await ready(f);const next=await head(1,7,2);
  Object.defineProperty(subtle,'digest',{configurable:true,value:function(algorithm,data){const result=Reflect.apply(native,this,[algorithm,data]);if(new Uint8Array(data)[0]===7){started();return gate.then(()=>result)}return result}});
  f.bridge.updateHead(next);f.bridge.tick();await begun;let done=false;
  const pending=f.bridge.fenceReception().then(x=>{done=true;return x});await Promise.resolve();assert.equal(done,false);
  release();const tail=await pending;assert.equal(tail.sequence,6);assert.equal(f.bridge.status().receiver.ledger.receivedEdge,6);
 }finally{release?.();if(original)Object.defineProperty(subtle,'digest',original);else delete subtle.digest;await f.close()}
});
test('empty receiver refuses a fabricated tail and can resume reception',async()=>{
 const f=setup();try{await assert.rejects(f.bridge.fenceReception(),/tail unavailable/);
  f.bridge.resumeReception();await ready(f);assert.equal(f.bridge.status().receiver.ledger.receivedEdge,6);
 }finally{await f.close()}
});
test('transport rebind supersedes a receive fence and ignores the old late fetch',async()=>{
 let started,release;const begun=new Promise(r=>started=r),gate=new Promise(r=>release=r);
 const f=setup({fetch:async d=>{if(d.sequence===7){started();await gate}return bytes(d.sequence)}});
 try{
  await ready(f);f.bridge.updateHead(await head(1,7,2));f.bridge.tick();await begun;
  const pending=f.bridge.fenceReception(),rejected=assert.rejects(pending,/superseded/);
  const suspension=f.bridge.suspendTransport();release();await suspension;await rejected;
  assert.equal(f.bridge.status().receiver.ledger.receivedEdge,6);
  f.bridge.rebindTransport({roomId:'room',sourceKey:key,current:()=>true,fetch:async d=>bytes(d.sequence)});
  f.bridge.tick();await f.drain();assert.equal(f.bridge.status().receiver.ledger.receivedEdge,7);
 }finally{release?.();await f.close()}
});
test('bridge failure aborts a pending fetch after receive-only resume',async()=>{
 let started,aborted=false;const begun=new Promise(r=>started=r);
 const f=setup({fetch:async(d,signal)=>{
  if(d.sequence!==7)return bytes(d.sequence);
  started();return new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>{aborted=true;reject(Error('aborted'))},{once:true}));
 }});
 try{
  await ready(f);await f.bridge.fenceReception();f.bridge.resumeReception();
  f.bridge.updateHead(await head(1,7,2));f.bridge.tick();await begun;
  const replacement=await head(1,6,3,{epoch:'F'.repeat(43)});
  assert.throws(()=>f.bridge.updateHead(replacement),/identity/i);
  await f.bridge.whenSettled();assert.equal(aborted,true);assert.equal(f.bridge.status().receiver.ledger.receivedEdge,6);
 }finally{await f.close()}
});
test('fence settles pending history request and rejects its late result',async()=>{
 let started,release;const begun=new Promise(r=>started=r),gate=new Promise(r=>release=r);
 const f=setup({history:{requester:'viewer',request:async()=>{started();await gate;return null},fetch:async(_grant,d)=>bytes(d.sequence)}});
 try{
  await ready(f);f.bridge.updateHead(await head(9,10,2));f.bridge.tick();await begun;
  let done=false;const pending=f.bridge.fenceReception().then(x=>{done=true;return x});
  await Promise.resolve();assert.equal(done,false);release();const tail=await pending;
  assert.equal(tail.sequence,6);assert.equal(f.bridge.status().receiver.ledger.receivedEdge,6);
 }finally{release?.();await f.close()}
});

test('local drain completes only after granted native endpoint, without source EOS',async()=>{
 const f=setup();try{
  await ready(f);f.bridge.setMuted(false);await f.bridge.play();const tail=await f.bridge.fenceReception();
  f.bridge.beginLocalDrain();f.bridge.tick();await f.drain();assert.equal(globalThis.__retainedFake.endRequests,1);
  assert.equal(f.bridge.status().receiver.phase,'awaiting-media');assert.equal(f.bridge.status().playback.completion,null);
  f.setMono(6000);f.element.currentTime=6;f.element.ended=true;f.element.paused=true;f.bridge.tick();await f.drain();
  const result=f.bridge.status();assert.equal(result.receiver.ledger.cursor,6);assert.equal(result.playback.completion,'local-drain');
  assert.notEqual(result.receiver.phase,'ended');assert.equal(tail.sequence,6);
  f.bridge.setMuted(true);assert.equal(f.bridge.pauseCommitted(),true);
  assert.equal(f.bridge.status().failed,null);assert.equal(f.bridge.status().receiver.ledger.cursor,6);
  assert.throws(()=>f.bridge.resumeReception(),/new native player/);
 }finally{await f.close()}
});
test('cancel before native end resumes the original receive transport',async()=>{
 const f=setup();try{await ready(f);await f.bridge.fenceReception();f.bridge.beginLocalDrain();
  f.bridge.resumeReception();assert.equal(globalThis.__retainedFake.endRequests??0,0);
  f.bridge.updateHead(await head(1,7,2));f.bridge.tick();await f.drain();assert.equal(f.bridge.status().receiver.ledger.receivedEdge,7);
 }finally{await f.close()}
});
for(const missing of ['grant','mute','clock'])test(`local native end cannot commit without ${missing}`,async()=>{
 const f=setup();try{await ready(f);f.bridge.setMuted(false);await f.bridge.play();await f.bridge.fenceReception();f.bridge.beginLocalDrain();f.bridge.tick();await f.drain();
  if(missing==='grant')f.grant(false);if(missing==='mute')f.element.muted=true;
  f.setMono(missing==='clock'?0:6000);f.element.currentTime=6;f.element.ended=true;f.element.paused=true;
  f.bridge.tick();await f.drain();const state=f.bridge.status();assert.notEqual(state.playback.completion,'local-drain');
  assert.equal(state.receiver.ledger.cursor,0);assert(state.failed);
 }finally{await f.close()}
});
test('actual playback failure is attributed without exposing its raw detail',async()=>{
 const f=setup({diagnostics:true});try{await ready(f);f.bridge.setMuted(false);await f.bridge.play();await f.bridge.fenceReception();f.bridge.beginLocalDrain();f.bridge.tick();await f.drain();f.grant(false);f.setMono(6000);f.element.currentTime=6;f.element.ended=true;f.element.paused=true;f.bridge.tick();await f.drain();const s=f.bridge.status();assert(s.failed);assert.equal(s.failureDiagnostic?.origin,'playback');assert.equal(typeof s.failureDiagnostic?.code,'string');assert(!JSON.stringify(s.failureDiagnostic).includes(s.failed))}finally{await f.close()}
});
test('local drain keeps a paused clip lease and never consumes behind the clip',async()=>{
 let lease;const f=setup({allowReservations:true,onReservationExhausted:()=>lease.release()});
 try{
  await ready(f);f.bridge.setMuted(false);await f.bridge.play();f.bridge.pause();lease=f.bridge.reserve(env).lease;
  await f.bridge.fenceReception();f.bridge.beginLocalDrain();f.bridge.tick();await f.drain();
  assert.equal(f.bridge.status().receiver.ledger.hasReservation,true);assert.equal(f.bridge.status().receiver.ledger.cursor,0);
  assert.equal(f.element.paused,true);assert.equal(f.bridge.status().playback.completion,null);
  lease.release();await f.bridge.play();f.setMono(6000);f.element.currentTime=6;f.element.ended=true;f.element.paused=true;
  f.bridge.tick();await f.drain();assert.equal(f.bridge.status().playback.completion,'local-drain');
 }finally{await f.close()}
});
test('retired owner cannot complete or retain a local drain',async()=>{
 let owner=true;const f=setup({ownerCurrent:()=>owner});try{
  await ready(f);f.bridge.setMuted(false);await f.bridge.play();await f.bridge.fenceReception();f.bridge.beginLocalDrain();
  owner=false;f.bridge.tick();await f.bridge.whenSettled();assert.equal(f.bridge.status().closed,true);
  assert.notEqual(f.bridge.status().playback.completion,'local-drain');
 }finally{await f.close()}
});
test('transport loss at native endpoint commits under the stable owner before invalidating the fence',async()=>{
 const f=setup({ownerCurrent:()=>true});try{
  await ready(f);f.bridge.setMuted(false);await f.bridge.play();await f.bridge.fenceReception();f.bridge.beginLocalDrain();f.bridge.tick();await f.drain();
  f.setMono(6000);f.element.currentTime=6;f.element.ended=true;f.element.paused=true;f.stale();
  await f.bridge.suspendTransport();assert.equal(f.bridge.status().receiver.ledger.cursor,6);assert.equal(f.bridge.status().failed,null);
  assert.throws(()=>f.bridge.rebindTransport({roomId:'room',sourceKey:key,current:()=>true,fetch:async d=>bytes(d.sequence)}),/new native player/);
 }finally{await f.close()}
});
test('invalid transport rebind cannot cancel an active local drain',async()=>{
 const f=setup();try{await ready(f);await f.bridge.fenceReception();f.bridge.beginLocalDrain();
  assert.throws(()=>f.bridge.rebindTransport({roomId:'wrong',sourceKey:key,current:()=>true,fetch:async d=>bytes(d.sequence)}),/Invalid retained transport/);
  f.bridge.tick();await f.drain();assert.equal(globalThis.__retainedFake.endRequests,1);assert.equal(f.bridge.status().playback.localDrain.endSignalled,true);
 }finally{await f.close()}
});

async function completedLocalDrain(f){
 await ready(f);f.bridge.setMuted(false);await f.bridge.play();await f.bridge.fenceReception();f.bridge.beginLocalDrain();f.bridge.tick();await f.drain();
 f.setMono(6000);f.element.currentTime=6;f.element.ended=true;f.element.paused=true;f.bridge.tick();await f.drain();
 assert.equal(f.bridge.status().playback.completion,'local-drain');
}
test('restart after local EOS retains cursor and waits for verified next fragment and preroll',async()=>{
 const f=setup();try{await completedLocalDrain(f);const plays=globalThis.__retainedFake.plays;
  await f.bridge.restartReceptionAfterDrain();assert.equal(f.element.muted,true);assert.equal(f.element.paused,true);
  f.bridge.tick();await f.drain();assert.equal(globalThis.__retainedFake.created,1);assert.equal(f.bridge.status().receiver.ledger.cursor,6);
  f.bridge.updateHead(await head(5,7,2));f.bridge.tick();await f.drain();f.bridge.tick();await f.drain();
  assert.equal(globalThis.__retainedFake.created,2);assert.equal(f.bridge.status().receiver.ledger.cursor,6);
  assert.equal(f.bridge.status().playback.sourceCurrentTime,6);assert.equal(globalThis.__retainedFake.plays,plays);assert.equal(f.element.muted,true);
 }finally{await f.close()}
});
test('restart waits for native close and never unmutes after a user pause',async()=>{
 let release;const f=setup();try{await completedLocalDrain(f);globalThis.__retainedFake.closeGate=new Promise(r=>release=r);
  let done=false;const pending=f.bridge.restartReceptionAfterDrain().then(()=>done=true);await Promise.resolve();
  f.bridge.pause();assert.equal(done,false);assert.equal(globalThis.__retainedFake.created,1);assert.equal(f.element.muted,true);
  release();await pending;assert.equal(f.element.muted,true);assert.equal(f.element.paused,true);assert.equal(f.bridge.status().receiver.ledger.cursor,6);
 }finally{release?.();await f.close()}
});
test('unverified native cleanup refuses rebuild without discarding retained data',async()=>{
 const f=setup();try{await completedLocalDrain(f);globalThis.__retainedFake.closeFails=true;
  await assert.rejects(f.bridge.restartReceptionAfterDrain(),/cleanup unverified/);
  assert.equal(f.bridge.status().receiver.ledger.cursor,6);assert.equal(globalThis.__retainedFake.created,1);assert(f.bridge.status().failed);
 }finally{globalThis.__retainedFake.closeFails=false;await f.close()}
});
test('owner retirement during deferred close cannot construct or unmute a player',async()=>{
 let owner=true,release;const f=setup({ownerCurrent:()=>owner});try{await completedLocalDrain(f);globalThis.__retainedFake.closeGate=new Promise(r=>release=r);
  const pending=f.bridge.restartReceptionAfterDrain(),rejected=assert.rejects(pending,/superseded/);await Promise.resolve();owner=false;release();await rejected;
  assert.equal(globalThis.__retainedFake.created,1);assert.equal(f.element.muted,true);assert.equal(f.bridge.status().receiver.ledger.cursor,6);
 }finally{release?.();await f.close()}
});
test('transport interruption fences deferred restart and permits a later explicit rebind at saved cursor',async()=>{
 let release;const f=setup({ownerCurrent:()=>true});try{await completedLocalDrain(f);globalThis.__retainedFake.closeGate=new Promise(r=>release=r);
  const pending=f.bridge.restartReceptionAfterDrain(),rejected=assert.rejects(pending,/superseded/);await Promise.resolve();
  await f.bridge.suspendTransport();assert.equal(f.bridge.status().suspended,true);
  assert.throws(()=>f.bridge.rebindTransport({roomId:'room',sourceKey:key,current:()=>true,fetch:async d=>bytes(d.sequence)}));
  release();await rejected;await f.bridge.restartReceptionAfterDrain({roomId:'room',sourceKey:key,current:()=>true,fetch:async d=>bytes(d.sequence)});
  assert.equal(f.bridge.status().receiver.ledger.cursor,6);assert.equal(f.element.muted,true);assert.equal(f.element.paused,true);
  f.bridge.updateHead(await head(5,7,2));f.bridge.tick();await f.drain();f.bridge.tick();await f.drain();
  assert.equal(f.bridge.status().playback.sourceCurrentTime,6);assert.equal(globalThis.__retainedFake.created,2);
 }finally{release?.();await f.close()}
});
test('restart defers while a preserved clip lease is held',async()=>{
 let lease;const f=setup({allowReservations:true,onReservationExhausted:()=>lease.release()});try{
  await completedLocalDrain(f);lease=f.bridge.reserve(env).lease;assert(lease);
  await assert.rejects(f.bridge.restartReceptionAfterDrain(),/unavailable/);
  assert.equal(f.bridge.status().receiver.ledger.hasReservation,true);assert.equal(f.bridge.status().receiver.ledger.cursor,6);
  assert.equal(globalThis.__retainedFake.created,1);lease.release();await f.bridge.restartReceptionAfterDrain();
  assert.equal(f.element.muted,true);assert.equal(f.bridge.status().receiver.ledger.cursor,6);
 }finally{await f.close()}
});
test('reconstruction waits for a stale native play and never revives its sound',async()=>{
 let release;const f=setup();try{
  await ready(f);globalThis.__retainedFake.playGate=new Promise(r=>release=r);f.bridge.setMuted(false);
  const oldPlay=f.bridge.play();await Promise.resolve();await f.bridge.fenceReception();f.bridge.beginLocalDrain();
  f.bridge.tick();await Promise.resolve();assert.equal(globalThis.__retainedFake.endRequests,1);
  const restart=f.bridge.restartReceptionAfterDrain();await Promise.resolve();assert.equal(f.element.muted,true);
  release();await oldPlay;await restart;assert.equal(f.element.paused,true);assert.equal(f.element.muted,true);
  assert.equal(f.bridge.status().receiver.ledger.cursor,0);
 }finally{release?.();await f.close()}
});
test('restart before local endpoint uses the committed partial cursor and retained media',async()=>{
 const f=setup();try{await ready(f);f.bridge.setMuted(false);await f.bridge.play();await f.bridge.fenceReception();
  f.bridge.beginLocalDrain();f.bridge.tick();await f.drain();f.setMono(500);f.element.currentTime=.5;
  await f.bridge.restartReceptionAfterDrain();assert.equal(f.bridge.status().receiver.ledger.cursor,.5);
  f.bridge.tick();await f.drain();assert.equal(f.bridge.status().playback.sourceCurrentTime,.5);assert.equal(f.element.muted,true);
 }finally{await f.close()}
});
test('bridge close during deferred reconstruction prevents stale player ownership',async()=>{
 let release;const f=setup();try{await completedLocalDrain(f);globalThis.__retainedFake.closeGate=new Promise(r=>release=r);
  const pending=f.bridge.restartReceptionAfterDrain(),rejected=assert.rejects(pending,/superseded/);await Promise.resolve();
  const closing=f.bridge.close();release();await closing;await rejected;
  assert.equal(globalThis.__retainedFake.created,1);assert.equal(f.bridge.status().closed,true);assert.equal(f.element.muted,true);
 }finally{release?.();await f.close()}
});
test('transport vanishing during native close permits explicit later rebind without resetting cursor',async()=>{
 let release,connected=true;const f=setup({current:()=>connected,ownerCurrent:()=>true});try{
  await completedLocalDrain(f);globalThis.__retainedFake.closeGate=new Promise(r=>release=r);
  const pending=f.bridge.restartReceptionAfterDrain(),rejected=assert.rejects(pending,/superseded/);await Promise.resolve();
  connected=false;release();await rejected;assert.equal(f.bridge.status().suspended,true);assert.equal(f.bridge.status().failed,null);
  assert.equal(f.bridge.status().receiver.ledger.cursor,6);connected=true;
  await f.bridge.restartReceptionAfterDrain({roomId:'room',sourceKey:key,current:()=>true,fetch:async d=>bytes(d.sequence)});
  assert.equal(f.bridge.status().receiver.ledger.cursor,6);assert.equal(f.element.muted,true);
 }finally{release?.();await f.close()}
});
test('whenSettled waits for deferred reconstruction and the installed current player',async()=>{
 let release,started;const f=setup();try{
  await completedLocalDrain(f);const fake=globalThis.__retainedFake;
  fake.settleCalls=0;fake.holdSettleCall=2;fake.settleGate=new Promise(r=>release=r);
  const begun=new Promise(r=>started=r);fake.settleStarted=started;
  const restart=f.bridge.restartReceptionAfterDrain();void restart.catch(()=>{});await begun;let done=false;
  const settled=f.bridge.whenSettled().then(result=>{done=true;return result});
  await new Promise(r=>setImmediate(r));assert.equal(done,false,'restart may still install another player');
  release();await restart;const result=await settled;assert.equal(result.verified,true);
  assert.equal(f.bridge.status().restarting,false);assert.equal(f.bridge.status().receiver.ledger.cursor,6);
  await Promise.resolve();assert.equal(globalThis.__retainedFake.created,1);assert.equal(f.element.muted,true);
 }finally{release?.();await f.close()}
});
test('reentrant transport callback cannot install a player after owner retirement',async()=>{
 let owner=true,calls=0;const f=setup({ownerCurrent:()=>owner});try{
  await completedLocalDrain(f);await f.bridge.suspendTransport();
  const current=()=>{calls++;if(calls===2)owner=false;return true};
  await assert.rejects(f.bridge.restartReceptionAfterDrain({roomId:'room',sourceKey:key,current,fetch:async d=>bytes(d.sequence)}),/superseded/);
  assert.equal(calls,2);assert.equal(globalThis.__retainedFake.created,1);assert.equal(f.element.muted,true);
  assert.equal(f.bridge.status().receiver.ledger.cursor,6);
 }finally{await f.close()}
});
test('reentrant owner callback cannot claim a nested restart or hide its settlement',async()=>{
 let armed=false,nested;let f;
 f=setup({ownerCurrent:()=>{
  if(armed){armed=false;nested=f.bridge.restartReceptionAfterDrain();void nested.catch(()=>{});}
  return true;
 }});
 try{
  await completedLocalDrain(f);armed=true;
  const outer=f.bridge.restartReceptionAfterDrain();
  await outer;assert(nested,'exercise synchronous nested callback');
  await assert.rejects(nested,/restart unavailable/);
  const settled=await f.bridge.whenSettled();assert.equal(settled.verified,true);
  assert.equal(f.bridge.status().receiver.ledger.cursor,6);assert.equal(f.element.muted,true);
  assert.equal(globalThis.__retainedFake.created,1);
 }finally{await f.close()}
});

test('shared budget refusal precedes fetch and resumes without poisoning bridge',async()=>{
 const pool=createSharedRetainedBudget(),f=setup({sharedBudget:pool});let blocker;
 try{f.bridge.updateHead(await head(1,6,1));blocker=pool.account();pool.replace([{account:blocker,bytes:64*1024*1024-pool.status().bytes,entries:0}]);f.bridge.tick();await f.bridge.whenSettled();assert.equal(f.fetches,0);assert.equal(f.bridge.status().receiver.phase,'capacity-wait');assert.notEqual(f.bridge.status().playback.phase,'error');pool.close(blocker);blocker=null;await f.drain();await f.drain();assert(f.fetches>0);assert.notEqual(f.bridge.status().receiver.phase,'error')}
 finally{if(blocker)pool.close(blocker);await f.close()}assert.equal(pool.status().bytes,0);
});
test('shared fetch and held native media append can overlap and settle on close',async()=>{
 const pool=createSharedRetainedBudget();let releaseFetch,fetchStarted;const started=new Promise(r=>fetchStarted=r),gate=new Promise(r=>releaseFetch=r);
 const f=setup({sharedBudget:pool,fetch:async d=>{if(d.sequence===7){fetchStarted();await gate}return bytes(d.sequence)}});let releaseAppend;
 try{globalThis.__retainedFake.holdAppend=1;globalThis.__retainedFake.appendGate=new Promise(r=>releaseAppend=r);f.bridge.updateHead(await head(1,7,1));f.bridge.tick();await started;f.bridge.tick();for(let i=0;i<30&&!globalThis.__retainedFake.attempted.includes(1);i++)await new Promise(r=>setTimeout(r,0));assert(globalThis.__retainedFake.attempted.includes(1),JSON.stringify(f.bridge.status()));assert(pool.status().bytes>0);const closing=f.bridge.close();releaseFetch();releaseAppend();await closing;await f.bridge.whenSettled();assert.equal(pool.status().bytes,0)}finally{releaseFetch?.();releaseAppend?.();await f.close()}
});
test('optional intake gate pauses new fetches while existing live owner plays',async()=>{
 let receive=true;const f=setup({canReceive:()=>receive});try{await ready(f);f.bridge.setMuted(false);await f.bridge.play();assert.equal(f.bridge.status().playback.phase,'playing');const prior=f.fetches;receive=false;f.bridge.updateHead(await head(1,7,2));f.bridge.tick();await f.bridge.whenSettled();assert.equal(f.fetches,prior);assert.equal(f.bridge.status().playback.phase,'playing');receive=true;await f.drain();assert(f.fetches>prior)}finally{await f.close()}
});
test('closing during an outstanding shared fetch retains its token until settlement',async()=>{
 const pool=createSharedRetainedBudget();let release,started;const gate=new Promise(r=>release=r),begun=new Promise(r=>started=r);
 const f=setup({sharedBudget:pool,fetch:async d=>{started();await gate;return bytes(d.sequence)}});
 try{f.bridge.updateHead(await head(1,6,1));f.bridge.tick();await begun;const closing=f.bridge.close();await closing;assert(pool.status().bytes>200);release();await f.bridge.whenSettled();assert.equal(pool.status().bytes,0)}finally{release?.();await f.close()}
});
test('failed slot quiesces outstanding history and reports its verified historical tail',async()=>{
 let started,aborted=false;const begun=new Promise(r=>started=r);
 const f=setup({history:{requester:'viewer',request:async(_query,signal)=>{started();return new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>{aborted=true;reject(Error('aborted'))},{once:true}))},fetch:async(_grant,d)=>bytes(d.sequence)}});
 try{
  await ready(f);f.bridge.updateHead(await head(9,10,2));f.bridge.tick();await begun;
  const replacement=await head(1,6,3,{epoch:'F'.repeat(43)});assert.throws(()=>f.bridge.updateHead(replacement),/identity/i);
  const result=await f.bridge.quiesceReception();assert.equal(aborted,true);assert.equal(result.verified,true);
  assert.equal(result.tail.sequence,6);assert(result.operationalError);assert.equal(f.bridge.status().receiver.ledger.receivedEdge,6);
  assert(f.bridge.status().receiver.ledger.entries>0);assert.throws(()=>f.bridge.updateHead(replacement));
 }finally{await f.close()}
});
test('failure synchronously requests release of its exact held clip lease',async()=>{
 let lease,calls=0;const f=setup({allowReservations:true,onReservationExhausted:()=>{calls++;lease.release()}});
 try{await ready(f);f.bridge.setMuted(false);await f.bridge.play();f.bridge.pause();lease=f.bridge.reserve(env).lease;
  const replacement=await head(1,6,2,{epoch:'F'.repeat(43)});assert.throws(()=>f.bridge.updateHead(replacement),/identity/i);
  assert.equal(calls,1);assert.equal(f.bridge.status().receiver.ledger.hasReservation,false);assert.equal(lease.release(),false);
 }finally{await f.close()}
});
test('failed slot keeps deadline active until the held lease releases, then stops it',async()=>{
 let lease,calls=0,release=false;const f=setup({allowReservations:true,onReservationExhausted:()=>{calls++;if(release)lease.release()}});
 try{await ready(f);f.bridge.setMuted(false);await f.bridge.play();f.bridge.pause();lease=f.bridge.reserve(env).lease;
  const replacement=await head(1,6,2,{epoch:'F'.repeat(43)});assert.throws(()=>f.bridge.updateHead(replacement),/identity/i);
  assert.equal(calls,1);assert.equal(f.bridge.status().receiver.ledger.hasReservation,true);f.setMono(2999);f.tick();assert.equal(calls,1);
  release=true;f.setMono(3000);f.tick();assert.equal(calls,2);assert.equal(f.bridge.status().receiver.ledger.hasReservation,false);
  await f.bridge.close();f.tick();assert.equal(calls,2);
 }finally{await f.close()}
});
test('close supersedes a failed quiesce waiting on a digest',async()=>{
 let started,release;const begun=new Promise(r=>started=r),gate=new Promise(r=>release=r),subtle=crypto.subtle;
 const original=Object.getOwnPropertyDescriptor(subtle,'digest'),native=subtle.digest,f=setup();
 try{await ready(f);const next=await head(1,7,2),replacement=await head(1,6,3,{epoch:'F'.repeat(43)});
  Object.defineProperty(subtle,'digest',{configurable:true,value:function(algorithm,data){const result=Reflect.apply(native,this,[algorithm,data]);if(new Uint8Array(data)[0]===7){started();return gate.then(()=>result)}return result}});
  f.bridge.updateHead(next);f.bridge.tick();await begun;assert.throws(()=>f.bridge.updateHead(replacement),/identity/i);
  const pending=f.bridge.quiesceReception(),rejected=assert.rejects(pending,/superseded/);const closing=f.bridge.close();release();await rejected;await closing;
 }finally{release?.();if(original)Object.defineProperty(subtle,'digest',original);else delete subtle.digest;await f.close()}
});
test('uncooperative failed history request keeps quiesce pending and retained bytes owned',async()=>{
 let started,release;const begun=new Promise(r=>started=r),gate=new Promise(r=>release=r);
 const f=setup({history:{requester:'viewer',request:async()=>{started();await gate;return null},fetch:async(_g,d)=>bytes(d.sequence)}});
 try{await ready(f);f.bridge.updateHead(await head(9,10,2));f.bridge.tick();await begun;
  const replacement=await head(1,6,3,{epoch:'F'.repeat(43)});assert.throws(()=>f.bridge.updateHead(replacement),/identity/i);
  let done=false;const pending=f.bridge.quiesceReception().then(value=>{done=true;return value});await new Promise(r=>setImmediate(r));
  assert.equal(done,false);assert(f.bridge.status().receiver.ledger.bytesUsed>0);release();
  const result=await pending;assert.equal(result.verified,true);assert.equal(result.tail.sequence,6);
 }finally{release?.();await f.close()}
});
test('failed held lease cannot trigger its callback after bridge close',async()=>{
 let calls=0;const f=setup({allowReservations:true,onReservationExhausted:()=>{calls++}});
 try{await ready(f);f.bridge.setMuted(false);await f.bridge.play();f.bridge.pause();assert(f.bridge.reserve(env).ok);
  const replacement=await head(1,6,2,{epoch:'F'.repeat(43)});assert.throws(()=>f.bridge.updateHead(replacement),/identity/i);
  assert.equal(calls,1);await f.bridge.close();f.setMono(3000);f.tick();assert.equal(calls,1);
 }finally{await f.close()}
});
for(const retire of ['close','owner'])test(`failed deadline ignores reentrant ${retire} from clock`,async()=>{
 let calls=0,armed=false,owner=true,at=0,f;
 f=setup({ownerCurrent:()=>owner,allowReservations:true,onReservationExhausted:()=>{calls++},monotonicNow:()=>{
  if(armed){armed=false;if(retire==='close')void f.bridge.close();else owner=false;}return at;
 }});
 try{await ready(f);f.bridge.setMuted(false);await f.bridge.play();f.bridge.pause();assert(f.bridge.reserve(env).ok);
  const replacement=await head(1,6,2,{epoch:'F'.repeat(43)});assert.throws(()=>f.bridge.updateHead(replacement),/identity/i);
  assert.equal(calls,1);at=3000;armed=true;f.tick();assert.equal(calls,1);
 }finally{await f.close()}
});


test('reentrant programme owner preserves confirmed cursor through local EOS reconstruction',async()=>{
 let programme,release;const f=setup({canConsume:()=>programme?.canConsumeLive===true});
 const silent={mute(){},pause(){},play:async()=>{}};
 try{
  await ready(f);programme=createProgrammePlayback({ports:{live:{mute:v=>f.bridge.setMuted(v),pause:()=>f.bridge.pause(),play:()=>f.bridge.play()},audio:silent,video:silent},preservedLive:{pauseCommitted:()=>f.bridge.pauseCommitted(),previewReservation:()=>({ok:false}),reserve:()=>({ok:false})}});
  const availability=(available)=>({sourceId:'same-recording',available,connected:true,decodable:true,startReady:available});
  programme.setLive(availability(true));programme.backToLive();await new Promise(r=>setImmediate(r));assert.equal(programme.state.owner,'live');
  await f.bridge.fenceReception();f.bridge.beginLocalDrain();f.bridge.tick();await f.drain();f.setMono(6000);f.element.currentTime=6;f.element.ended=true;f.element.paused=true;f.bridge.tick();await f.drain();
  assert.equal(f.bridge.status().receiver.ledger.cursor,6);assert.equal(f.bridge.pauseCommitted(),true);
  globalThis.__retainedFake.closeGate=new Promise(r=>release=r);const restarting=f.bridge.restartReceptionAfterDrain();await Promise.resolve();
  assert.equal(f.bridge.status().restarting,true);assert.equal(f.bridge.pauseCommitted(),true);
  f.element.seeking=true;assert.equal(f.bridge.pauseCommitted(),false);f.element.seeking=false;
  f.element.muted=false;assert.equal(f.bridge.pauseCommitted(),false);f.element.muted=true;
  programme.setLive(availability(false));
  assert.equal(programme.state.soundError,null);assert.equal(f.element.muted,true);assert.equal(f.bridge.status().receiver.ledger.cursor,6);
  release();await restarting;assert.equal(f.bridge.status().receiver.ledger.cursor,6);
  f.bridge.updateHead(await head(5,7,2));f.bridge.tick();await f.drain();f.bridge.tick();await f.drain();
  assert.equal(f.bridge.status().playback.sourceCurrentTime,6);programme.setLive(availability(true));await new Promise(r=>setImmediate(r));
  assert.equal(programme.state.owner,'live');assert.equal(programme.state.soundError,null);assert.equal(f.bridge.status().receiver.ledger.cursor,6);assert.equal(f.element.muted,false);
 }finally{release?.();await f.close()}
});

test('restart pause proof fails closed on retired owner and reentrant unmute',async()=>{
 let owner=true,armed=false,release,f;
 f=setup({ownerCurrent:()=>{if(armed){armed=false;f.element.muted=false}return owner}});
 try{
  await completedLocalDrain(f);globalThis.__retainedFake.closeGate=new Promise(r=>release=r);
  const restarting=f.bridge.restartReceptionAfterDrain();await Promise.resolve();assert.equal(f.bridge.pauseCommitted(),true);
  owner=false;assert.equal(f.bridge.pauseCommitted(),false);owner=true;
  armed=true;assert.equal(f.bridge.pauseCommitted(),false);f.element.muted=true;
  release();await restarting;assert.equal(f.bridge.status().receiver.ledger.cursor,6);
 }finally{release?.();await f.close()}
});


test('restart pause proof rejects owner retired by second receiver status clock',async()=>{
 let owner=true,armed=false,calls=0,release,mono=0;const f=setup({ownerCurrent:()=>owner,monotonicNow:()=>{if(armed&&++calls===2)owner=false;return mono}});f.setMono=n=>mono=n;
 try{await completedLocalDrain(f);globalThis.__retainedFake.closeGate=new Promise(r=>release=r);const restarting=f.bridge.restartReceptionAfterDrain();await Promise.resolve();armed=true;const result=f.bridge.pauseCommitted();armed=false;assert.equal(calls,2);assert.equal(owner,false);assert.equal(result,false);owner=true;release();await restarting}finally{release?.();await f.close()}
});

test('restart pause proof rechecks mute after final owner callback',async()=>{
 let armed=false,calls=0,mutate=false,release,mono=0,f;
 f=setup({ownerCurrent:()=>{if(mutate){mutate=false;f.element.muted=false}return true},monotonicNow:()=>{if(armed&&++calls===2)mutate=true;return mono}});f.setMono=n=>mono=n;
 try{await completedLocalDrain(f);globalThis.__retainedFake.closeGate=new Promise(r=>release=r);const restarting=f.bridge.restartReceptionAfterDrain();await Promise.resolve();armed=true;assert.equal(f.bridge.pauseCommitted(),false);armed=false;assert.equal(f.element.muted,false);f.element.muted=true;release();await restarting}finally{release?.();await f.close()}
});


test('early video stop does not cancel a pending saved-source return',async()=>{
 let programme,release;const f=setup({diagnostics:true,allowReservations:true,onReservationExhausted:()=>{},canConsume:()=>programme?.canConsumeLive===true});const silent={mute(){},pause(){},play:async()=>{}};
 try{await ready(f);programme=createProgrammePlayback({ports:{live:{mute:v=>f.bridge.setMuted(v),pause:()=>f.bridge.pause(),play:()=>f.bridge.play()},audio:silent,video:silent},preservedLive:{pauseCommitted:()=>f.bridge.pauseCommitted(),previewReservation:e=>f.bridge.previewReservation(e),reserve:e=>f.bridge.reserve(e)}});programme.setLive({sourceId:'recording',available:true,connected:true,decodable:true,startReady:true});programme.backToLive();await new Promise(r=>setImmediate(r));assert.equal(programme.state.owner,'live');
 const token=programme.selectClip('video','clip','auto',{sound:'recorded',hasVerifiedAudio:true});programme.clipReady(token,env);await new Promise(r=>setImmediate(r));assert.equal(programme.state.owner,'video');const saved=f.bridge.status().receiver.ledger.cursor;
 globalThis.__retainedFake.playGate=new Promise(r=>release=r);globalThis.__retainedFake.immediateStart=true;globalThis.__retainedFake.immediateAdvance=.01;programme.skipClip(token);assert.equal(programme.state.pending,'live');programme.backToLive();assert.equal(f.bridge.status().failed,null,'duplicate return must not destroy retained audio');assert.equal(f.bridge.status().receiver.ledger.cursor,saved);release();globalThis.__retainedFake.immediateStart=false;await new Promise(r=>setImmediate(r));assert.equal(programme.state.owner,'live');
 }finally{release?.();await f.close()}
});

test('a later explicit pause still wins over a pending saved-source return',async()=>{
 let programme,release;const f=setup({allowReservations:true,onReservationExhausted:()=>{},canConsume:()=>programme?.canConsumeLive===true});const silent={mute(){},pause(){},play:async()=>{}};
 try{await ready(f);programme=createProgrammePlayback({ports:{live:{mute:v=>f.bridge.setMuted(v),pause:()=>f.bridge.pause(),play:()=>f.bridge.play()},audio:silent,video:silent},preservedLive:{pauseCommitted:()=>f.bridge.pauseCommitted(),previewReservation:e=>f.bridge.previewReservation(e),reserve:e=>f.bridge.reserve(e)}});programme.setLive({sourceId:'recording',available:true,connected:true,decodable:true,startReady:true});programme.backToLive();await new Promise(r=>setImmediate(r));const token=programme.selectClip('video','clip','auto',{sound:'recorded',hasVerifiedAudio:true});programme.clipReady(token,env);await new Promise(r=>setImmediate(r));assert.equal(programme.state.owner,'video');
 globalThis.__retainedFake.playGate=new Promise(r=>release=r);programme.skipClip(token);assert.equal(programme.state.pending,'live');programme.backToLive();programme.pause();assert.equal(programme.state.intent,'paused');assert.equal(f.element.muted,true);release();await new Promise(r=>setImmediate(r));assert.equal(programme.state.intent,'paused');assert.equal(programme.state.owner,null);assert.equal(f.element.muted,true);
 }finally{release?.();await f.close()}
});

test('unexpected native end before a verified source end fails closed rather than claiming the tail',async()=>{
 const f=setup({diagnostics:true});try{
  await ready(f);f.bridge.setMuted(false);await f.bridge.play();f.setMono(5980);f.element.currentTime=5.98;f.element.ended=true;f.element.paused=true;
  f.bridge.tick();await f.drain();const state=f.bridge.status();
  assert.equal(state.failureDiagnostic?.code,'premature-native-end');assert.notEqual(state.playback.completion,'local-drain');assert.notEqual(state.receiver.phase,'ended');assert.notEqual(state.receiver.ledger.cursor,6);
 }finally{await f.close()}
});

test('premature end diagnostic captures exact controlled-drain guard without changing behavior',async()=>{
 async function run(diagnostics){const f=setup({diagnostics});try{
  await ready(f);f.element.duration=6;f.bridge.setMuted(false);await f.bridge.play();await f.bridge.fenceReception();f.bridge.beginLocalDrain();f.bridge.tick();await f.drain();
  f.setMono(5980);f.element.currentTime=5.98;f.element.ended=true;f.element.paused=true;f.bridge.tick();await f.drain();
  const s=f.bridge.status();return {diagnostic:s.playback.prematureEndDiagnostic,nested:s.failureDiagnostic?.prematureEnd,failed:s.failed,cursor:s.receiver.ledger.cursor,completion:s.playback.completion};
 }finally{await f.close()}}
 const off=await run(false),on=await run(true);
 assert.equal(on.failed,off.failed);assert.equal(on.cursor,off.cursor);assert.equal(on.completion,off.completion);assert.equal(off.diagnostic,undefined);
 assert(on.diagnostic);const d=on.diagnostic;assert.deepEqual(on.nested,d);assert.equal(d.reason,'source-position-mismatch');
 assert.equal(d.endSignalled,true);assert.equal(d.localDrainPresent,true);assert.equal(d.localDrainCurrent,true);assert.equal(d.localDrainEdgeMatches,true);
 assert.equal(d.elementEnded,true);assert.equal(d.guardElementEnded,true);assert.equal(d.nativeState,'ended');assert.equal(d.sourcePositionChecked,true);assert.equal(d.checkedSourceTime,5.98);
 assert.equal(d.nativeTime,5.98);assert.equal(d.nativeDuration,6);assert.equal(d.nativeBufferedEnd,6);assert.equal(d.receivedEdge,6);assert.equal(d.localDrainEdge,6);
 assert.equal(d.mappedSourceTime,5.98);assert(!JSON.stringify(d).includes('R'.repeat(43)));
});

test('unsignalled native end records the untested position guard without exposing details',async()=>{
 const f=setup({diagnostics:true});try{
  await ready(f);f.bridge.setMuted(false);await f.bridge.play();f.setMono(5980);f.element.currentTime=5.98;f.element.ended=true;f.element.paused=true;f.bridge.tick();await f.drain();
  const s=f.bridge.status(),d=s.playback.prematureEndDiagnostic;assert.equal(s.failureDiagnostic?.code,'premature-native-end');
  assert.equal(d.reason,'end-not-signalled');assert.equal(d.endSignalled,false);assert.equal(d.localDrainPresent,false);assert.equal(d.localDrainCurrent,null);assert.equal(d.localDrainEdgeMatches,null);assert.equal(d.guardElementEnded,null);assert.equal(d.sourcePositionChecked,false);assert.equal(d.checkedSourceTime,null);assert.equal(d.mappedSourceTime,5.98);
  s.failureDiagnostic.prematureEnd.reason='source-position-mismatch';assert.equal(f.bridge.status().failureDiagnostic.prematureEnd.reason,'end-not-signalled');
 }finally{await f.close()}
});

async function endingOrderFixture(){
 let owner=true;const f=setup({diagnostics:true,ownerCurrent:()=>owner});f.retire=()=>owner=false;await ready(f);f.bridge.setMuted(false);await f.bridge.play();
 f.bridge.updateHead(await head(1,6,2,{state:'ended'}));await f.drain();assert.equal(globalThis.__retainedFake.endRequests,1);
 f.setMono(6000);f.element.currentTime=6-1/1000000;f.element.ended=true;f.element.paused=true;globalThis.__retainedFake.nativeState='ending';globalThis.__retainedFake.bufferEnd=f.element.currentTime;
 return f;
}
test('element ended before native ended waits without committing, then reconciles the authenticated tail',async()=>{
 const f=await endingOrderFixture();try{const before=f.bridge.status().receiver.ledger.cursor;f.bridge.tick();await f.drain();assert.equal(f.bridge.status().receiver.ledger.cursor,before);assert.equal(f.bridge.status().failed,null);
 globalThis.__retainedFake.dispatchNativeEnded();f.bridge.tick();await f.drain();assert.equal(f.bridge.status().receiver.ledger.cursor,6);assert.equal(f.bridge.status().playback.completion,'source-ended');
 }finally{await f.close()}
});
for(const mode of ['bad-buffer','beyond-grid','grant','mute','pause','owner'])test(`delayed native ended rejects ${mode}`,async()=>{
 const f=await endingOrderFixture();try{f.bridge.tick();await f.drain();const before=f.bridge.status().receiver.ledger.cursor;
 if(mode==='bad-buffer')globalThis.__retainedFake.bufferEnd=5.9;
 if(mode==='beyond-grid')f.element.currentTime=5.99;
 if(mode==='grant')f.grant(false);
 if(mode==='mute')f.element.muted=true;
 if(mode==='pause')f.bridge.pause();
 if(mode==='owner')f.retire();
 globalThis.__retainedFake.nativeState='ended';f.bridge.tick();await f.drain();assert.notEqual(f.bridge.status().playback.completion,'source-ended');assert.equal(f.bridge.status().receiver.ledger.cursor,before);
 }finally{await f.close()}
});
for(const exact of [false,true])test(`missing native ended event fails within the bounded wait (exact endpoint: ${exact})`,async()=>{
 const f=await endingOrderFixture();try{if(exact){f.element.currentTime=6;globalThis.__retainedFake.bufferEnd=6}f.bridge.tick();await f.drain();const before=f.bridge.status().receiver.ledger.cursor;await new Promise(r=>setTimeout(r,1150));await f.drain();assert(f.bridge.status().failed);assert.equal(f.bridge.status().receiver.ledger.cursor,before);
 }finally{await f.close()}
});

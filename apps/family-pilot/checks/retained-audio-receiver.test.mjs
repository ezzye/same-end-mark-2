import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {build} from 'esbuild';
globalThis.crypto ??= webcrypto;
const bundle = await build({stdin:{contents:`
 export {createRetainedAudioReceiver} from './src/retained-audio-receiver';
 export {signAudioRenditionHead} from './src/live-audio-rendition-contract';
 export {createRoomAudioArchive} from './src/room-audio-archive';
 export {signArchiveRecord} from './src/audio-archive-contract';
 export {createSharedRetainedBudget} from './src/shared-retained-budget';
 export {PeerFetchUnavailable} from './src/peer-fetch-errors';`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createRetainedAudioReceiver,signAudioRenditionHead,createRoomAudioArchive,signArchiveRecord,createSharedRetainedBudget,PeerFetchUnavailable} = await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const pair = await crypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify']);
const key = Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url');
const map = {timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000};
const bytes = n => new Uint8Array(100).fill(n % 256);
const hash = n => n.toString(16).padStart(40,'0');
const digest = async value => Buffer.from(await crypto.subtle.digest('SHA-256',value)).toString('hex');
test('archive snapshot is the committed verified copy, independent of mutation during hashing',async()=>{
 const raw=bytes(1),captured=[];let release,started,savedCopy;
 const gate=new Promise(r=>release=r),began=new Promise(r=>started=r);
 const signed=await head(1,1,1),subtle=crypto.subtle,native=subtle.digest,original=Object.getOwnPropertyDescriptor(subtle,'digest');
 const receiver=createRetainedAudioReceiver({ledger:{roomId:'room',sourceKey:key,maxBytes:65536,maxEntries:64,maxDurationSeconds:60,now:()=>100000},
  fetch:async d=>d.sequence===1?raw:bytes(0),onVerifiedObject:object=>{
   if(object.descriptor.sequence!==1)return;
   savedCopy=object.copyBytes;const owned=object.copyBytes();captured.push(owned[0]);
   assert.throws(()=>object.copyBytes(),/unavailable/);owned[0]=77;
  }});
 try{
  Object.defineProperty(subtle,'digest',{configurable:true,value:function(algorithm,data){
   const actual=Reflect.apply(native,this,[algorithm,data]);
   if(algorithm==='SHA-256'&&new Uint8Array(data).length===100&&new Uint8Array(data)[0]===1){started();return gate.then(()=>actual)}return actual;
  }});
  receiver.updateHead(signed);receiver.tick();await began;raw.fill(99);release();await receiver.whenSettled();
  assert.deepEqual(captured,[1]);assert.equal(receiver.read(1).bytes[0],1);assert.equal(raw[0],99);
  assert.throws(()=>savedCopy(),/unavailable/);
 }finally{release?.();if(original)Object.defineProperty(subtle,'digest',original);else delete subtle.digest;receiver.close();await receiver.whenSettled()}
});
test('archive settlement paces the next fetch after current verified audio becomes available',async()=>{
 let release,entered,copy;
 const gate=new Promise(r=>release=r),started=new Promise(r=>entered=r);
 const f=setup({onVerified:object=>{if(object.descriptor.sequence===1){copy=object.copyBytes;entered();return gate}}});
 try{
  f.update(await head(1,3,1));f.receiver.tick();await started;
  assert.equal(f.receiver.read(1).bytes[0],1);
  assert.throws(()=>copy(),/unavailable/);
  assert.equal(f.fetches,2);
  release();await f.receiver.whenSettled();assert.equal(f.receiver.read(3).bytes[0],3);
 }finally{release();await f.close()}
});
test('receiver close cancels an unsettled archive wait',async()=>{
 let entered;const started=new Promise(r=>entered=r);
 const f=setup({onVerified:object=>{if(object.descriptor.sequence===1){entered();return new Promise(()=>{})}}});
 f.update(await head(1,2,1));f.receiver.tick();await started;
 await f.close();assert.equal(f.fetches,2);
});
test('tight shared budget permits playback read while archive proof is pending',async()=>{
 const pool=createSharedRetainedBudget(), held=pool.account();let release,entered,f;
 const gate=new Promise(r=>release=r),started=new Promise(r=>entered=r);
 f=setup({sharedBudget:pool,onVerified:event=>{
  if(event.descriptor.sequence!==1)return;
  assert.equal(event.copyBytes()[0],1);
  const before=pool.status().bytes,probe=f.receiver.claimRead(1),cost=pool.status().bytes-before;
  assert(f.receiver.finishRead(probe));
  pool.replace([{account:held,bytes:pool.status().maxBytes-pool.status().bytes-(cost-1),entries:0}]);
  entered();return gate;
 }});
 try{
  f.update(await head(1,2,1));f.receiver.tick();await started;
  // The observer has returned but the proof has not settled. This is the
  // same read claim used by native playback, with only tight shared headroom.
  await new Promise(r=>setTimeout(r,0));
  const claim=f.receiver.claimRead(1);assert.equal(f.receiver.read(1,claim).bytes[0],1);
  assert(f.receiver.finishRead(claim));
  await f.receiver.suspend();
  pool.close(held);const before=pool.status().bytes;release();await new Promise(r=>setTimeout(r,0));
  assert.equal(pool.status().bytes,before,'retired settlement must not release a later generation claim');
 }finally{release();pool.close(held);await f.close()}
 assert.equal(pool.status().bytes,0);
});
test('real receiver and archive pace a burst until delayed signed proofs commit',async()=>{
 const signed=await head(1,3,1), records=[];
 const group={recordingId:signed.recordingId,epochId:signed.epochId,profile:signed.profile};
 for(const media of signed.media) records.push(await signArchiveRecord({type:'same-end-audio-archive',version:1,roomId:'room',sourceKey:key,group,policy:{roomExpiresAtMs:115000,forward:'members-until-expiry'},map,init:signed.init,media:[media]},pair.privateKey));
 const commits=[],statuses=[],pending=[];
 const store={currentGeneration:async()=>0,commitVerifiedRecordAndRefs:async(_scope,_record,objects)=>{commits.push(objects[0].descriptor.sequence);return 'committed'},close:async()=>{}};
 const archive=createRoomAudioArchive({scope:{roomId:'room',sourceKey:key},expiresAtMs:115000,current:()=>true,onStatus:s=>statuses.push(s),onProof:()=>{},storeFactory:async()=>store});
 await archive.ready();
 const f=setup({onVerified:(event,signal,remainingMediaMs)=>{
  assert.equal(archive.acceptVerifiedObject(event),'queued');
  const record=records[event.descriptor.sequence===0?0:event.descriptor.sequence-1];
  pending.push(setTimeout(()=>archive.acceptProof(record),20));
  return archive.waitForReceiverSettlement(event,signal,remainingMediaMs);
 }});
 try{
  f.update(signed);f.receiver.tick();await f.receiver.whenSettled();await archive.flush();
  assert.deepEqual(commits,[0,1,2,3]);assert.equal(f.receiver.read(3).bytes[0],3);
  assert.equal(statuses.some(status=>status.gap),false);
 }finally{for(const timer of pending)clearTimeout(timer);await f.close();await archive.close()}
});
test('after first archive expiry missing and late proofs do not repeatedly stall reception',async()=>{
 const signed=await head(1,3,1), group={recordingId:signed.recordingId,epochId:signed.epochId,profile:signed.profile};
 const late=await signArchiveRecord({type:'same-end-audio-archive',version:1,roomId:'room',sourceKey:key,group,policy:{roomExpiresAtMs:115000,forward:'members-until-expiry'},map,init:signed.init,media:[signed.media[2]]},pair.privateKey);
 const statuses=[],store={currentGeneration:async()=>0,commitVerifiedRecordAndRefs:async()=> 'committed',close:async()=>{}};
 const archive=createRoomAudioArchive({scope:{roomId:'room',sourceKey:key},expiresAtMs:115000,current:()=>true,onStatus:s=>statuses.push(s),onProof:()=>{},storeFactory:async()=>store});
 await archive.ready();const realNow=Date.now;let now=realNow(),timer;
 const f=setup({onVerified:(event,signal,remainingMediaMs)=>{
  const result=archive.acceptVerifiedObject(event);
  if(event.descriptor.sequence===0)timer=setTimeout(()=>{now+=5001;archive.acceptProof(late)},10);
  if(result==='queued')return archive.waitForReceiverSettlement(event,signal,remainingMediaMs);
 }});
 try{
  Date.now=()=>now;f.update(signed);f.receiver.tick();await f.receiver.whenSettled();
  assert.equal(statuses.find(s=>s.firstGap)?.firstGap?.cause,'receiver-expired');
  assert.equal(f.receiver.read(3).bytes[0],3);assert.equal(f.fetches,4);
  assert.equal(f.receiver.status().ledger.receivedEdge,3);
 }finally{clearTimeout(timer);Date.now=realNow;await f.close();await archive.close()}
});
test('slow non-expired proof service cannot repeatedly hold each fragment beyond its source duration',async()=>{
 const signed=await head(1,4,1),group={recordingId:signed.recordingId,epochId:signed.epochId,profile:signed.profile};
 const records=[];for(const media of signed.media)records.push(await signArchiveRecord({type:'same-end-audio-archive',version:1,roomId:'room',sourceKey:key,group,policy:{roomExpiresAtMs:115000,forward:'members-until-expiry'},map,init:signed.init,media:[media]},pair.privateKey));
 const statuses=[],timers=[],store={currentGeneration:async()=>0,commitVerifiedRecordAndRefs:async()=> 'committed',close:async()=>{}};
 const archive=createRoomAudioArchive({scope:{roomId:'room',sourceKey:key},expiresAtMs:115000,current:()=>true,onStatus:s=>statuses.push(s),onProof:()=>{},storeFactory:async()=>store});await archive.ready();
 const f=setup({onVerified:(event,signal,remainingMediaMs)=>{
  const result=archive.acceptVerifiedObject(event),seq=event.descriptor.sequence;
  if(seq===0)archive.acceptProof(records[0]);
  else timers.push(setTimeout(()=>archive.acceptProof(records[seq-1]),3000));
  if(result==='queued')return archive.waitForReceiverSettlement(event,signal,remainingMediaMs);
 }});
 const started=performance.now();
 try{
  f.update(signed);f.receiver.tick();await f.receiver.whenSettled();
  assert.equal(f.receiver.read(4).bytes[0],4);assert.equal(f.receiver.status().ledger.receivedEdge,4);
  assert.equal(statuses.find(s=>s.firstGap)?.firstGap?.cause,'receiver-capacity');
  assert(performance.now()-started<4000,'audio reception must not wait for each slow proof');
 }finally{for(const timer of timers)clearTimeout(timer);await f.close();await archive.close()}
});
async function head(first,last,sequence,extra={}) {
 const media=[];
 for(let n=first;n<=last;n++) media.push([n,(n-1)*48000,48000,100,hash(n+1),await digest(bytes(n))]);
 return signAudioRenditionHead({type:'live-audio-rendition-head',version:2,roomId:'room',sourceKey:key,
  recordingId:extra.recordingId??'R'.repeat(43),epochId:extra.epochId??'E'.repeat(43),profile:'aac48mono',sequence,
  issuedAtMs:extra.issuedAtMs??100000,expiresAtMs:extra.expiresAtMs??115000,state:'running',map,
  init:[100,hash(1),await digest(bytes(0))],media},pair.privateKey);
}
function setup(config={}) {
 let time=100000,current,heldRelease,heldStarted,fetches=0,concurrent=0,peak=0,receiver,clockHook,hold=config.hold;
 const started=new Promise(resolve=>{heldStarted=resolve});
 const ledger={roomId:'room',sourceKey:key,maxBytes:4*1024*1024,maxEntries:256,maxDurationSeconds:180,
  sourceEnvelope:{maxBytesPerSecond:100,burstBytes:0,minFragmentSeconds:1},now:()=>{clockHook?.();return time},...(config.sharedBudget?{sharedBudget:config.sharedBudget}:{})};
 const fetch=async(descriptor,signal)=>{
  fetches++;concurrent++;peak=Math.max(peak,concurrent);
  try {
   const allowed=descriptor.sequence===0?current?.init:current?.media.find(item=>item[0]===descriptor.sequence);
   assert(allowed,'room independently permits only current signed descriptors');
   if(hold===descriptor.sequence){heldStarted();await new Promise(resolve=>{heldRelease=resolve})}
   if(config.unavailable)throw new PeerFetchUnavailable('offline');
   if(config.badHash&&descriptor.sequence===1)return bytes(99);
   return (config.bytesFor ?? bytes)(descriptor.sequence);
  } finally {concurrent--}
 };
 receiver=createRetainedAudioReceiver({ledger,fetch,diagnostics:config.diagnostics,loadVerifiedArchive:config.local,onVerifiedObject:config.onVerified,changed:()=>config.changed?.(receiver),monotonicNow:config.monotonicNow});
 return {receiver,started,release:()=>heldRelease?.(),get fetches(){return fetches},get peak(){return peak},
  setTime(value){time=value},setClockHook(value){clockHook=value},clearHold(){hold=undefined},update(h){const result=receiver.updateHead(h);current=h;return result},
  async step(){receiver.tick();await receiver.whenSettled()},
  async close(){receiver.close();heldRelease?.();await receiver.whenSettled()}};
}

test('held source cursor survives more than 60 seconds of verified rolling reception',async()=>{
 const f=setup();
 try {
  f.update(await head(1,2,1));
  await f.step();await f.step();await f.step();
  f.receiver.begin(.25);
  for(let n=3;n<=70;n++) {
   if(n===3||n===23)assert.equal(f.receiver.reserve({clipSeconds:18,recoverySeconds:2,maxBytesPerSecond:100,maxFragments:20}).ok,true);
   f.update(await head(Math.max(1,n-15),n,n-1));
   await f.step();
   if(n===22||n===42)assert.equal(f.receiver.release(n===22?1:2),true);
  }
  const state=f.receiver.status();
  assert.equal(state.ledger.cursor,.25);
  assert.equal(state.ledger.receivedEdge,70);
  assert.equal(f.receiver.read(1).bytes[0],1);
  assert.equal(f.receiver.read(70).bytes[0],70);
  assert.equal(f.peak,1);
 } finally {await f.close()}
});

test('expired head stops network requests while verified local replay remains available',async()=>{
 const f=setup();
 try{f.update(await head(1,2,1));await f.step();await f.step();const count=f.fetches;f.setTime(115000);await f.step();assert.equal(f.fetches,count);assert.equal(f.receiver.status().phase,'awaiting-head');assert.equal(f.receiver.read(1).bytes[0],1)}finally{await f.close()}
});

test('consistent head advance during a held fetch keeps a still-current descriptor eligible',async()=>{
 const f=setup({hold:1});
 try{f.update(await head(1,2,1));f.receiver.tick();await f.started;f.update(await head(1,3,2));f.release();await f.receiver.whenSettled();assert.equal(f.receiver.read(1).bytes[0],1);assert.equal(f.peak,1)}finally{await f.close()}
});

test('a removed in-flight descriptor is discarded and the resulting gap is explicit',async()=>{
 const f=setup({hold:1});
 try{f.update(await head(1,2,1));f.receiver.tick();await f.started;f.update(await head(2,3,2));f.release();await f.receiver.whenSettled();assert.equal(f.receiver.read(1),undefined);await f.step();assert.equal(f.receiver.status().phase,'error');assert.match(f.receiver.status().detail,/gap/i)}finally{await f.close()}
});

test('close aborts and joins an uncooperative held fetch without late storage',async()=>{
 const f=setup({hold:1});let settled=false;
 try{f.update(await head(1,2,1));f.receiver.tick();await f.started;f.receiver.close();const joined=f.receiver.whenSettled().then(()=>{settled=true});await new Promise(r=>setImmediate(r));assert.equal(settled,false);f.release();await joined;assert.equal(settled,true);assert.equal(f.receiver.status().phase,'closed');assert.throws(()=>f.receiver.read(1),/closed/)}finally{await f.close()}
});

test('bad signatures, source changes, head gaps and bad bytes fail without losing prior unread media',async()=>{
 for(const mode of ['signature','source','gap','hash']) {
  const f=setup({badHash:mode==='hash'});
  try {
   f.update(await head(1,2,1));await f.step();await f.step();
   if(mode==='hash'){assert.equal(f.receiver.status().phase,'error');continue}
   const next=mode==='source'?await head(2,3,2,{recordingId:'Q'.repeat(43)}):mode==='gap'?await head(4,5,2):await head(2,3,2);
   if(mode==='signature')next.signature='A'.repeat(86);
   assert.throws(()=>f.update(next));
   assert.equal(f.receiver.status().phase,mode==='signature'?'awaiting-media':'error');
   assert.equal(f.receiver.read(1).bytes[0],1);
  } finally {await f.close()}
 }
});

test('temporary unavailable fetch uses finite tick-driven backoff and never overlaps',async()=>{
 const f=setup({unavailable:true});
 try{f.update(await head(1,2,1));await f.step();assert.equal(f.receiver.status().phase,'retry-wait');const count=f.fetches;await f.step();assert.equal(f.fetches,count);f.setTime(102000);await f.step();assert.equal(f.receiver.status().phase,'retry-wait');f.setTime(106000);await f.step();assert.equal(f.receiver.status().phase,'error');assert.equal(f.peak,1)}finally{await f.close()}
});

test('reentrant close during a fetching notification prevents the fetch from starting',async()=>{
 let armed=false;const f=setup({changed:r=>{if(armed&&r.status().phase==='fetching')r.close()}});
 try{f.update(await head(1,2,1));armed=true;f.receiver.tick();await f.receiver.whenSettled();assert.equal(f.fetches,0);assert.equal(f.receiver.status().phase,'closed')}finally{await f.close()}
});

test('available fragments drain serially without a separate periodic tick per object',async()=>{
 const f=setup();
 try{f.update(await head(1,8,1));await f.step();assert.equal(f.receiver.status().ledger.receivedEdge,8);assert.equal(f.fetches,9);assert.equal(f.peak,1)}finally{await f.close()}
});

test('consistent head advance during the digest preserves current authorization',async()=>{
 const f=setup();let release;
 const newer=await head(1,3,2),latest=await head(1,4,3);
 try {
  f.update(await head(1,2,1));await f.step();
  const original=crypto.subtle.digest.bind(crypto.subtle);let entered;
  const started=new Promise(r=>entered=r),gate=new Promise(r=>release=r);
  Object.defineProperty(crypto.subtle,'digest',{configurable:true,value:async(...args)=>{entered();await gate;return original(...args)}});
  try{f.update(newer);f.receiver.tick();await started;f.update(latest);release();await f.receiver.whenSettled();assert.equal(f.receiver.read(3).bytes[0],3);assert.equal(f.receiver.read(4).bytes[0],4)}finally{release?.();delete crypto.subtle.digest}
 } finally {await f.close()}
});

test('replayed and invalid heads do not poison the last verified discovery state',async()=>{
 const f=setup();
 try{const first=await head(1,2,1);f.update(first);assert.throws(()=>f.update(first));const bad=await head(1,3,2);bad.signature='A'.repeat(86);assert.throws(()=>f.update(bad));await f.step();assert.equal(f.receiver.status().ledger.receivedEdge,2);assert.equal(f.receiver.status().phase,'awaiting-media')}finally{await f.close()}
});

test('post-hash authorization rejects a descriptor removed by a reentrant clock callback',async()=>{
 const f=setup();let release;
 const withThird=await head(1,3,2),withoutThird=await head(4,4,3);
 try {
  f.update(await head(1,2,1));await f.step();
  const original=crypto.subtle.digest.bind(crypto.subtle);let entered;
  const started=new Promise(resolve=>{entered=resolve}),gate=new Promise(resolve=>{release=resolve});
  Object.defineProperty(crypto.subtle,'digest',{configurable:true,value:async(...args)=>{entered();await gate;return original(...args)}});
  try {
   f.update(withThird);f.receiver.tick();await started;
   let calls=0;
   f.setClockHook(()=>{if(++calls===2){f.setClockHook(undefined);f.update(withoutThird)}});
   release();await f.receiver.whenSettled();
   assert.equal(f.receiver.read(3),undefined,'new current head no longer authorizes the just-hashed fragment');
   assert.equal(f.receiver.read(1).bytes[0],1);
   assert.equal(f.receiver.status().ledger.receivedEdge,2);
   assert.equal(f.receiver.status().inFlight,false);
  } finally {f.setClockHook(undefined);release?.();delete crypto.subtle.digest}
 } finally {await f.close()}
});

test('an expired head cannot become fresh again after clock rollback',async()=>{
 const f=setup({hold:2});
 try {
  f.update(await head(1,3,1));f.receiver.tick();await f.started;
  f.setTime(115000);f.release();await f.receiver.whenSettled();
  assert.equal(f.receiver.read(1).bytes[0],1);
  assert.equal(f.receiver.read(2),undefined);
  const before=f.fetches;f.clearHold();f.setTime(100001);await f.step();
  assert.equal(f.fetches,before,'clock rollback must not reauthorize expired peer fetches');
  assert.equal(f.receiver.read(1).bytes[0],1);
 } finally {await f.close()}
});

test('a throwing clock during a held fetch still joins and clears the flight',async()=>{
 const f=setup({hold:1});
 try {
  f.update(await head(1,2,1));f.receiver.tick();await f.started;
  f.setClockHook(()=>{throw Error('clock unavailable')});f.release();await f.receiver.whenSettled();
  assert.equal(f.receiver.status().inFlight,false);
  assert.equal(f.receiver.status().phase,'error');
 } finally {f.setClockHook(undefined);await f.close()}
});

test('ordinary consumed-cursor progress during a held ingest hash keeps the receiver healthy', async () => {
 const f=setup();let release,pending;
 const nextHead=await head(1,3,2);
 const subtle=crypto.subtle,original=subtle.digest.bind(subtle);
 let entered;const started=new Promise(resolve=>{entered=resolve});
 const gate=new Promise(resolve=>{release=resolve});
 try {
  f.update(await head(1,2,1));await f.step();f.receiver.begin(.25);
  f.update(nextHead);
  Object.defineProperty(subtle,'digest',{configurable:true,value:async(...args)=>{entered();await gate;return original(...args)}});
  f.receiver.tick();pending=f.receiver.whenSettled();await started;
  f.receiver.advance(1.5);release();await pending;
  assert.equal(f.receiver.status().phase,'awaiting-media');
  assert.equal(f.receiver.status().ledger.cursor,1.5);
  assert.equal(f.receiver.status().ledger.receivedEdge,3);
  assert.equal(f.receiver.read(3).bytes[0],3);
  assert(f.receiver.read(1),'the immediately preceding decoder pre-roll remains retained');
 } finally {
  release?.();if(pending)await Promise.allSettled([pending]);delete subtle.digest;await f.close();
 }
});


test('verified reception cost survives pruning and uses actual media durations', async () => {
 let at = 500;
 const f = setup({monotonicNow: () => at});
 try {
  f.update(await head(1, 8, 1)); await f.step();
  let state = f.receiver.status();
  assert.equal(state.verifiedMediaObjects, 8);
  assert.equal(state.verifiedPayloadBytesPerSecond, 100);
  assert.equal(state.lastVerifiedMonoMs, 500);
  f.receiver.begin(.25); f.receiver.advance(7.5);
  assert.equal(f.receiver.read(1), undefined);
  assert.equal(f.receiver.status().verifiedMediaObjects, 8);
  at = 750; f.update(await head(3, 10, 2)); await f.step();
  state = f.receiver.status();
  assert.equal(state.verifiedMediaObjects, 10);
  assert.equal(state.verifiedPayloadBytesPerSecond, 100);
  assert.equal(state.lastVerifiedMonoMs, 750);
 } finally { await f.close(); }
});

test('pending or hash-rejected bytes never become verified cost evidence', async () => {
 const f = setup({hold: 1, monotonicNow: () => 500});
 try {
  f.update(await head(1, 2, 1)); f.receiver.tick(); await f.started;
  assert.equal(f.receiver.status().verifiedMediaObjects, 0);
  assert.equal(f.receiver.status().verifiedPayloadBytesPerSecond, null);
  assert.equal(f.receiver.status().lastVerifiedMonoMs, null);
  f.release(); await f.receiver.whenSettled();
  assert.equal(f.receiver.status().verifiedMediaObjects, 2);
 } finally { await f.close(); }
 const bad = setup({badHash: true, monotonicNow: () => 500});
 try {
  bad.update(await head(1, 2, 1)); await bad.step();
  assert.equal(bad.receiver.status().phase, 'error');
  assert.equal(bad.receiver.status().verifiedMediaObjects, 0);
  assert.equal(bad.receiver.status().lastVerifiedMonoMs, null);
 } finally { await bad.close(); }
});

test('unavailable or regressed metrics clock does not interrupt verified reception', async () => {
 let at = NaN;
 const f = setup({monotonicNow: () => at});
 try {
  f.update(await head(1, 2, 1)); await f.step();
  assert.equal(f.receiver.status().ledger.receivedEdge, 2);
  assert.equal(f.receiver.status().lastVerifiedMonoMs, null);
  at = 500; f.update(await head(1, 3, 2)); await f.step();
  assert.equal(f.receiver.status().lastVerifiedMonoMs, 500);
  at = 400; f.update(await head(1, 4, 3)); await f.step();
  assert.equal(f.receiver.status().ledger.receivedEdge, 4);
  assert.equal(f.receiver.status().verifiedMediaObjects, 4);
  assert.equal(f.receiver.status().lastVerifiedMonoMs, null);
  assert.equal(f.receiver.status().phase, 'awaiting-media');
 } finally { await f.close(); }
});


test('a metrics callback cannot publish evidence for a retired receiver', async () => {
 const f = setup({monotonicNow: () => { f.receiver.close(); return 500; }});
 try {
  f.update(await head(1, 2, 1)); await f.step();
  assert.equal(f.receiver.status().phase, 'closed');
  assert.equal(f.receiver.status().verifiedMediaObjects, 0);
  assert.equal(f.receiver.status().lastVerifiedMonoMs, null);
 } finally { await f.close(); }
});


test('verified cost weights unequal fragments and discards the oldest eight-sample excess', async () => {
 const data = sequence => new Uint8Array(sequence === 1 ? 200 : 100).fill(sequence);
 const media = []; let startTicks = 0;
 for (let sequence = 1; sequence <= 10; sequence++) {
  const durationTicks = sequence === 1 ? 192000 : 48000;
  media.push([sequence, startTicks, durationTicks, data(sequence).length, hash(sequence + 1), await digest(data(sequence))]);
  startTicks += durationTicks;
 }
 const makeHead = async (first, last, sequence) => signAudioRenditionHead({
  type: 'live-audio-rendition-head', version: 2, roomId: 'room', sourceKey: key,
  recordingId: 'R'.repeat(43), epochId: 'E'.repeat(43), profile: 'aac48mono',
  sequence, issuedAtMs: 100000, expiresAtMs: 115000, state: 'running', map,
  init: [100, hash(1), await digest(data(0))], media: media.slice(first - 1, last),
 }, pair.privateKey);
 const f = setup({bytesFor: data, monotonicNow: () => 500});
 try {
  f.update(await makeHead(1, 8, 1)); await f.step();
  assert.equal(f.receiver.status().verifiedPayloadBytesPerSecond, 900 / 11);
  f.update(await makeHead(3, 10, 2)); await f.step();
  assert.equal(f.receiver.status().verifiedMediaObjects, 10);
  assert.equal(f.receiver.status().verifiedPayloadBytesPerSecond, 100);
 } finally { await f.close(); }
});
test('verified remote and exact native append timing are paired and path fenced', async () => {
 let at = 0, pathCurrent = true;
 const receiver = createRetainedAudioReceiver({
  ledger: {roomId: 'room', sourceKey: key, maxBytes: 65536, maxEntries: 64, maxDurationSeconds: 60, now: () => 100000},
  monotonicNow: () => at,
  fetch: async (descriptor, _signal, proof) => {
   at += 20; if (descriptor.kind === 'media') proof?.(() => pathCurrent);
   return bytes(descriptor.sequence);
  },
 });
 try {
  receiver.setServiceTimingEnabled(true); receiver.updateHead(await head(1, 1, 1));
  receiver.tick(); await receiver.whenSettled();
  const descriptor = receiver.read(1).descriptor;
  assert.equal(receiver.serviceTiming(), null);
  at += 7; receiver.completePreparation(1, descriptor.infoHash, 7);
  assert.equal(receiver.serviceTiming().durationMs, 27);
  assert.equal(receiver.serviceTiming().fetchMs, 20);
  assert.equal(receiver.serviceTiming().appendMs, 7);
  pathCurrent = false; assert.equal(receiver.serviceTiming(), null);
 } finally { receiver.close(); await receiver.whenSettled(); }
});
test('unproven, corrupt or mismatched data never creates paired service evidence', async () => {
 for (const kind of ['cache', 'bad', 'hash']) {
  let at = 0;
  const receiver = createRetainedAudioReceiver({
   ledger: {roomId: 'room', sourceKey: key, maxBytes: 65536, maxEntries: 64, maxDurationSeconds: 60, now: () => 100000},
   monotonicNow: () => at,
   fetch: async (descriptor, _signal, proof) => {
    at += 10; if (kind !== 'cache' && descriptor.kind === 'media') proof?.(() => true);
    return kind === 'bad' && descriptor.sequence === 1 ? bytes(99) : bytes(descriptor.sequence);
   },
  });
  try {
   receiver.setServiceTimingEnabled(true); receiver.updateHead(await head(1, 1, 1));
   receiver.tick(); await receiver.whenSettled();
   receiver.completePreparation(1, kind === 'hash' ? '0'.repeat(40) : hash(2), 5);
   assert.equal(receiver.serviceTiming(), null, kind);
  } finally { receiver.close(); await receiver.whenSettled(); }
 }
});
test('clock reversal permanently invalidates a handed-out timing capability', async () => {
 let at = 100;
 const receiver = createRetainedAudioReceiver({
  ledger: {roomId: 'room', sourceKey: key, maxBytes: 65536, maxEntries: 64, maxDurationSeconds: 60, now: () => 100000},
  monotonicNow: () => at,
  fetch: async (descriptor, _signal, proof) => {
   at += 10; if (descriptor.kind === 'media') proof?.(() => true); return bytes(descriptor.sequence);
  },
 });
 try {
  receiver.setServiceTimingEnabled(true); receiver.updateHead(await head(1, 1, 1));
  receiver.tick(); await receiver.whenSettled();
  const descriptor = receiver.read(1).descriptor; at += 5;
  receiver.completePreparation(1, descriptor.infoHash, 5);
  const old = receiver.serviceTiming(); assert.equal(old.current(), true);
  at = 1; assert.equal(receiver.serviceTiming(), null);
  at = 1000; assert.equal(old.current(), false); assert.equal(receiver.serviceTiming(), null);
 } finally { receiver.close(); await receiver.whenSettled(); }
});
test('a delayed append cannot make an old network observation fresh again', async () => {
 let at = 100;
 const receiver = createRetainedAudioReceiver({
  ledger: {roomId: 'room', sourceKey: key, maxBytes: 65536, maxEntries: 64, maxDurationSeconds: 60, now: () => 100000},
  monotonicNow: () => at,
  fetch: async (descriptor, _signal, proof) => {
   at += 10; if (descriptor.kind === 'media') proof?.(() => true); return bytes(descriptor.sequence);
  },
 });
 try {
  receiver.setServiceTimingEnabled(true); receiver.updateHead(await head(1, 1, 1));
  receiver.tick(); await receiver.whenSettled();
  const descriptor = receiver.read(1).descriptor;
  at = 110 + 179000; receiver.completePreparation(1, descriptor.infoHash, 5);
  const timing = receiver.serviceTiming(); assert.ok(timing);
  assert.equal(timing.atMs, 110, 'freshness starts at the queued request, not the later append');
  at = 110 + 180000; assert.equal(receiver.serviceTiming(), null);
 } finally { receiver.close(); await receiver.whenSettled(); }
});
test('reentrant path proof cannot publish or revive retired timing evidence', async () => {
 for (const stage of ['pairing', 'issued']) {
  let at = 0, reenter = false, receiver;
  receiver = createRetainedAudioReceiver({
   ledger: {roomId: 'room', sourceKey: key, maxBytes: 65536, maxEntries: 64, maxDurationSeconds: 60, now: () => 100000},
   monotonicNow: () => at,
   fetch: async (descriptor, _signal, proof) => {
    at += 10;
    if (descriptor.kind === 'media') proof?.(() => {
     if (reenter) receiver.setServiceTimingEnabled(false);
     return true;
    });
    return bytes(descriptor.sequence);
   },
  });
  try {
   receiver.setServiceTimingEnabled(true); receiver.updateHead(await head(1, 1, 1));
   receiver.tick(); await receiver.whenSettled(); const descriptor = receiver.read(1).descriptor;
   if (stage === 'pairing') reenter = true;
   at += 5; receiver.completePreparation(1, descriptor.infoHash, 5);
   if (stage === 'pairing') assert.equal(receiver.serviceTiming(), null);
   else {
    const timing = receiver.serviceTiming(); assert.ok(timing); reenter = true;
    assert.equal(timing.current(), false); assert.equal(receiver.serviceTiming(), null);
   }
  } finally { receiver.close(); await receiver.whenSettled(); }
 }
});


test('current verified local objects bypass P2P and duplicate archive admission; missing and stale results use P2P',async()=>{
 const admitted=[],lookups=[];let confirms=0;const f=setup({local:async(_group,_map,d)=>{lookups.push(d.sequence);return d.sequence<=3?{bytes:bytes(d.sequence),current:()=>true,confirm:async()=>d.sequence===3?++confirms===1:true}:d.sequence===4?{bytes:bytes(99),current:()=>false,confirm:async()=>false}:undefined},onVerified:object=>admitted.push(object.descriptor.sequence)});
 try{
  f.update(await head(1,4,1));for(let n=0;n<5;n++)await f.step();
  assert.deepEqual(lookups,[0,1,2,3,4]);assert.equal(f.fetches,1);assert.deepEqual(admitted,[3,4]);
  for(let n=1;n<=4;n++)assert.equal(f.receiver.read(n).bytes[0],n);
 }finally{await f.close()}
});


test('test-only receive diagnostics preserve playback outcomes and expose bounded private aggregates',async()=>{
 const results=[];
 for(const enabled of [false,true]){
  let reads=0, confirms=0, mono=0;
  const f=setup({diagnostics:enabled,monotonicNow:()=>{mono+=200000;return mono},local:async(_g,_m,d)=>{
   reads++;
   if(d.sequence===0)return undefined;
   return {bytes:bytes(d.sequence),current:()=>true,confirm:async()=>{confirms++;return true}};
  }});
  try{
   f.update(await head(1,2,1));await f.step();
   const state=f.receiver.status();results.push({phase:state.phase,edge:state.ledger.receivedEdge,fetches:f.fetches,reads,confirms,mono});
   if(!enabled)assert.equal(state.diagnostics,null);
   else {
    const d=state.diagnostics;
    assert.deepEqual(Object.keys(d).sort(),['historyFetch','historyRequest','localConfirm','localRead','remoteFetch']);
    assert.equal(d.localRead.started,3);assert.equal(d.localRead.succeeded,2);assert.equal(d.localRead.empty,1);assert.equal(d.localRead.failed,0);assert(d.localRead.lastDurationMs>=0 && d.localRead.lastDurationMs<=180000);
    assert.equal(d.localConfirm.succeeded,4);assert.equal(d.remoteFetch.succeeded,1);
    const serialized=JSON.stringify(d);assert(!serialized.includes(key));assert(!serialized.includes('sequence'));assert(serialized.length<1000);
    d.localRead.started=0;assert.equal(f.receiver.status().diagnostics.localRead.started,3);
   }
  }finally{await f.close()}
 }
 assert.deepEqual(results[0],results[1]);
});

test('diagnostics distinguish failed history request from local cache and peer fetch',async()=>{
 let calls=0;const receiver=createRetainedAudioReceiver({diagnostics:true,
  ledger:{roomId:'room',sourceKey:key,maxBytes:65536,maxEntries:64,maxDurationSeconds:60,now:()=>100000},
  startAtSourceSeconds:0,history:{requester:'P'.repeat(43),request:async()=>{calls++;throw Error('private reason')},fetch:async()=>{throw Error('unexpected')}},
  fetch:async()=>{throw Error('unexpected')}});
 try{
  receiver.updateHead(await head(1,1,1));receiver.tick();await receiver.whenSettled();
  const state=receiver.status();assert.equal(state.phase,'retry-wait');assert.equal(calls,1);
  assert.equal(state.diagnostics.historyRequest.failed,1);assert.equal(state.diagnostics.localRead.started,0);
  assert(!JSON.stringify(state.diagnostics).includes('private reason'));
 }finally{receiver.close();await receiver.whenSettled()}
});

test('diagnostic counters remain bounded receiver-lifetime observations across a retired fetch',async()=>{
 const f=setup({diagnostics:true,hold:1});
 try{
  f.update(await head(1,1,1));f.receiver.tick();await f.started;
  const closing=f.receiver.suspend();f.release();await closing;
  const state=f.receiver.status();
  assert.equal(state.ledger.receivedEdge,null);
  assert.equal(state.diagnostics.remoteFetch.started,2);
  assert.equal(state.diagnostics.remoteFetch.succeeded,2);
  assert.equal(state.diagnostics.remoteFetch.failed,0);
  assert.equal(f.receiver.read(1),undefined);
 }finally{await f.close()}
});

test('diagnostics distinguish a thrown local read from an empty local result',async()=>{
 const f=setup({diagnostics:true,local:async()=>{throw Error('private local failure')}});
 try{
  f.update(await head(1,1,1));await f.step();
  const d=f.receiver.status().diagnostics;
  assert.equal(d.localRead.failed,2);assert.equal(d.localRead.empty,0);
  assert.equal(d.remoteFetch.succeeded,2);assert(!JSON.stringify(d).includes('private local failure'));
 }finally{await f.close()}
});

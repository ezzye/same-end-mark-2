import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';import {webcrypto} from 'node:crypto';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const built=await build({stdin:{contents:"export * from './src/clip-contract';export * from './src/clip-room';export {createSourceIdentity} from './src/authority';export {buildObjectInfo} from './src/object-integrity';export {createRoomFeed} from './src/room-feed';",resolveDir:process.cwd(),sourcefile:'clip-test.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {buildObjectInfo,createClipRoom,createSourceIdentity,validateClipCard,validateClipManifest,createRoomFeed}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const hex=b=>Buffer.from(b).toString('hex'),hash=async(alg,b)=>hex(await crypto.subtle.digest(alg,b));
function engine(remote){const cache=new Map();let fetches=0;return {cache,get fetches(){return fetches},async put(input){const b=new Uint8Array(input.bytes),descriptor={kind:input.kind,track:'muxed',sequence:input.sequence,mediaStartMs:input.mediaStartMs,durationMs:input.durationMs,mime:input.mime,codecConfigId:input.codecConfigId,lengthBytes:b.length,infoHash:await hash('SHA-1',(await buildObjectInfo(b)).info),sha256:await hash('SHA-256',b)};cache.set(descriptor.infoHash,b);return descriptor},async fetch(d){fetches++;const b=remote?.cache.get(d.infoHash);if(!b||await hash('SHA-256',b)!==d.sha256)throw Error('integrity');cache.set(d.infoHash,b.slice());return b.slice()},has:id=>cache.has(id),drop:id=>cache.delete(id)}}
const input=(kind,sequence,bytes)=>({kind,track:'muxed',sequence,mediaStartMs:0,durationMs:kind==='init'?0:2000,mime:'video/mp4; codecs="avc1.42E01E"',codecConfigId:'test',bytes:new Uint8Array(bytes)});
async function setup(){const identity=await createSourceIdentity(),src=engine(),viewer=engine(src),host=createClipRoom(),guest=createClipRoom(),wires=[];const base={roomId:'room',sourceKey:identity.publicKey,current:()=>true,changed(){},canForward:()=>true};host.attach({...base,engine:src,privateKey:identity.privateKey,peers:()=>['viewer'],send:(id,raw)=>{wires.push(JSON.parse(raw));return true}});guest.attach({...base,engine:viewer,peers:()=>['host'],send:()=>true});const card=await host.publish('A caption',[input('init',0,[1,2]),input('media',1,[3,4,5])],2000,new AbortController().signal);return {identity,src,viewer,host,guest,wires,card}}
test('signed card and manifest are validated before selected retrieval; old chat ignores them',async()=>{const f=await setup(),wire=JSON.stringify(f.card);assert.equal(f.guest.receive('host',wire),true);assert.equal(f.viewer.fetches,0);const feed=createRoomFeed(()=>true,()=>{});feed.receive('host','host',wire);assert.equal(feed.entries.length,0);f.guest.receive('host',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}));const pieces=await f.guest.download(f.card.clipId,new AbortController().signal);assert.equal(f.viewer.fetches,3);assert.deepEqual(pieces.map(x=>[...x]),[[1,2],[3,4,5]]);assert.equal(f.guest.has(f.card.clipId),true);assert.equal(f.guest.canServeHash(f.card.manifest.infoHash),true)});
test('tampered, expired, foreign and oversized cards reject before any fetch',async()=>{const f=await setup();for(const bad of [{...f.card,caption:'altered'},{...f.card,roomId:'other'},{...f.card,objectCount:97},{...f.card,totalBytes:33*1024*1024},{...f.card,expiresAtMs:0},{...f.card,extra:1}])assert.throws(()=>validateClipCard(bad,'room',f.identity.publicKey));assert.equal(f.viewer.fetches,0);assert.throws(()=>validateClipCard(f.card,'room',f.identity.publicKey,f.card.expiresAtMs));});
test('manifest rejects foreign, reordered, duplicate, changed sizes and malformed data',async()=>{const f=await setup(),manifest=JSON.parse(new TextDecoder().decode(f.src.cache.get(f.card.manifest.infoHash)));validateClipManifest(manifest,f.card);for(const bad of [{...manifest,roomId:'other'},{...manifest,objects:[...manifest.objects].reverse()},{...manifest,objects:[manifest.objects[0],manifest.objects[0]]},{...manifest,objects:manifest.objects.map((x,i)=>i?{...x,lengthBytes:x.lengthBytes+1}:x)},{...manifest,extra:1}])assert.throws(()=>validateClipManifest(bad,f.card))});
test('partial download is dropped and never marked available',async()=>{const f=await setup();f.guest.receive('host',JSON.stringify(f.card));f.guest.receive('host',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}));f.src.cache.delete(f.wires.find(x=>x.type==='clip-card').manifest.infoHash);await assert.rejects(f.guest.download(f.card.clipId,new AbortController().signal));assert.equal(f.guest.has(f.card.clipId),false);assert.equal(f.guest.canServeHash(f.card.manifest.infoHash),false)});
test('room detach preserves selected bytes, clear removes them',async()=>{const f=await setup();f.guest.receive('host',JSON.stringify(f.card));f.guest.receive('host',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}));await f.guest.download(f.card.clipId,new AbortController().signal);f.guest.detach();assert.equal(f.guest.has(f.card.clipId),true);f.guest.clear();assert.equal(f.guest.list().length,0);assert.equal(f.guest.used,0)});
test('cancellation during publication drops partial objects and never announces a card',async()=>{const identity=await createSourceIdentity(),e=engine(),room=createClipRoom(),wire=[];let release,entered;const gate=new Promise(r=>release=r),seen=new Promise(r=>entered=r),put=e.put.bind(e);e.put=async input=>{const out=await put(input);entered();await gate;return out};room.attach({roomId:'room',sourceKey:identity.publicKey,engine:e,privateKey:identity.privateKey,current:()=>true,peers:()=>['v'],send:(id,raw)=>{wire.push(raw);return true},changed(){},canForward:()=>true});const abort=new AbortController(),task=room.publish('test',[input('init',0,[1]),input('media',1,[2])],2000,abort.signal);await seen;abort.abort();release();await assert.rejects(task);assert.equal(e.cache.size,0);assert.equal(room.list().length,0);assert.equal(wire.length,0)});
test('cancellation after a verified manifest drops it and does not fetch fragments',async()=>{const f=await setup();f.guest.receive('host',JSON.stringify(f.card));f.guest.receive('host',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}));const abort=new AbortController(),fetch=f.viewer.fetch.bind(f.viewer);f.viewer.fetch=async d=>{const bytes=await fetch(d);abort.abort();return bytes};await assert.rejects(f.guest.download(f.card.clipId,abort.signal));assert.equal(f.viewer.fetches,1);assert.equal(f.viewer.cache.size,0);assert.equal(f.guest.has(f.card.clipId),false)});
test('expiry removes retained media and denies serving even after reads',async()=>{const f=await setup(),now=Date.now;try{Date.now=()=>f.card.expiresAtMs+1;assert.equal(f.host.canServeHash(f.card.manifest.infoHash),false);assert.equal(f.host.used,0);assert.equal(f.src.cache.size,0);assert.equal(f.host.list().length,0)}finally{Date.now=now}});
test('quota rejects a clip before putting oversized payload',async()=>{const identity=await createSourceIdentity(),e=engine(),room=createClipRoom();room.attach({roomId:'room',sourceKey:identity.publicKey,engine:e,privateKey:identity.privateKey,current:()=>true,peers:()=>[],send:()=>true,changed(){},canForward:()=>true});const oversized=input('media',1,new Uint8Array(32*1024*1024));await assert.rejects(room.publish('large',[input('init',0,[1]),oversized],2000,new AbortController().signal),/memory/);assert.equal(e.cache.size,0);assert.equal(room.list().length,0)});
test('rejoin during paced inventory starts a fresh sync and does not duplicate it',async()=>{const f=await setup(),sent=[],context={roomId:'room',sourceKey:f.identity.publicKey,engine:f.src,privateKey:f.identity.privateKey,current:()=>true,peers:()=>['viewer'],send:(id,raw)=>{sent.push(JSON.parse(raw));return true},changed(){},canForward:()=>true};f.host.receive('viewer',JSON.stringify({type:'clip-hello'}));await new Promise(r=>setTimeout(r,100));f.host.detach();f.host.attach(context);f.host.receive('viewer',JSON.stringify({type:'clip-hello'}));assert.equal(sent.filter(x=>x.type==='clip-card').length,1);await new Promise(r=>setTimeout(r,180));f.host.receive('viewer',JSON.stringify({type:'clip-hello'}));assert.equal(sent.filter(x=>x.type==='clip-card').length,1);await new Promise(r=>setTimeout(r,100));f.host.receive('viewer',JSON.stringify({type:'clip-hello'}));assert.equal(sent.filter(x=>x.type==='clip-card').length,2)});
test('full twelve-card inventory is paced below chat rate limit',async()=>{const f=await setup();for(let i=1;i<12;i++)await f.host.publish('clip '+i,[input('init',0,[1,2]),input('media',1,[3,4,5])],2000,new AbortController().signal);const sent=[],start=Date.now();f.host.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:f.src,privateKey:f.identity.privateKey,current:()=>true,peers:()=>['viewer'],send:(id,raw)=>{sent.push({at:Date.now()-start,value:JSON.parse(raw)});return true},changed(){},canForward:()=>true});f.host.receive('viewer',JSON.stringify({type:'clip-hello'}));await new Promise(r=>setTimeout(r,3150));assert.equal(sent.filter(x=>x.value.type==='clip-card').length,12);assert.equal(sent.filter(x=>x.value.type==='clip-have').length,1);for(const time of sent.map(x=>x.at))assert(sent.filter(x=>x.at>=time&&x.at<time+1000).length<=5)});

test('a negotiated newcomer can fetch the first held original while the history stays paced',async()=>{
 const f=await setup(),sent=[],timers=[];
 const originalTimer=globalThis.setTimeout;
 let time=0;
 try{
  for(let i=1;i<12;i++)await f.host.publish('clip '+i,[input('init',0,[1,2]),input('media',1,[3,i])],2000,
   new AbortController().signal);
  f.host.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:f.src,privateKey:f.identity.privateKey,
   current:()=>true,peers:()=>['viewer'],send:(_id,raw)=>{sent.push({time,frame:JSON.parse(raw)});return true},
   changed(){},canForward:()=>true});
  f.host.ready('viewer');
  sent.length=0;
  globalThis.setTimeout=(fn,ms)=>{timers.push({fn,ms});return timers.length};
  f.host.receive('viewer',JSON.stringify({type:'clip-rendition-ack'}));
  assert.deepEqual(sent.map(({frame})=>frame.type),['clip-card','clip-have']);
  assert.deepEqual(sent[1].frame.clipIds,[sent[0].frame.clipId]);
  while(timers.length){
   const {fn,ms}=timers.shift();
   time+=ms;fn();await Promise.resolve();
  }
  await Promise.resolve();
  const offers=sent.filter(({frame})=>frame.type==='clip-have').map(({frame})=>frame.clipIds);
  assert.deepEqual(offers.map(ids=>ids.length),[1,11]);
  const lastCard=sent.filter(({frame})=>frame.type==='clip-card').at(-1);
  assert.equal(sent.at(-1).time,lastCard.time,'the final offer accompanies the final description');
  assert.deepEqual(offers.flat().sort(),f.host.list().map(card=>card.clipId).sort());
  assert(sent.every(({time:start})=>sent.filter(({time})=>time>=start&&time<start+1000).length<=5));
 }finally{globalThis.setTimeout=originalTimer;f.host.clear();f.guest.clear()}
});

test('a card is not reported available until a connected peer reports a copy',async()=>{const f=await setup();let changes=0;f.guest.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:f.viewer,current:()=>true,peers:()=>['host'],send:()=>true,changed:()=>changes++,canForward:()=>true});f.guest.receive('host',JSON.stringify(f.card));assert.equal(f.guest.available(f.card.clipId),0);const before=changes;f.guest.receive('host',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}));assert.equal(f.guest.available(f.card.clipId),1);assert(changes>before);f.guest.forgetPeer('host');assert.equal(f.guest.available(f.card.clipId),0)});

test('observer exceptions cannot roll back an accepted verified clip',async()=>{const identity=await createSourceIdentity(),src=engine(),room=createClipRoom(()=>{throw Error('observer')});room.attach({roomId:'room',sourceKey:identity.publicKey,engine:src,privateKey:identity.privateKey,current:()=>true,peers:()=>[],send:()=>true,changed(){throw Error('observer')},canForward:()=>true});const card=await room.publish('safe',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal);assert.equal(room.has(card.clipId),true);assert.equal(room.list().length,1)});
test('clip insertion observer fires once only after an accepted card is retained',async()=>{const identity=await createSourceIdentity(),src=engine(),events=[],room=createClipRoom(card=>events.push(card.clipId));room.attach({roomId:'room',sourceKey:identity.publicKey,engine:src,privateKey:identity.privateKey,current:()=>true,peers:()=>[],send:()=>true,changed(){},canForward:()=>true});const card=await room.publish('safe',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal);assert.deepEqual(events,[card.clipId]);room.receive('peer',JSON.stringify(card));assert.deepEqual(events,[card.clipId]);assert.equal(room.has(card.clipId),true)});
test('verified media object progress is monotone, excludes manifest, and local reads report completion',async()=>{const f=await setup(),events=[];f.guest.receive('host',JSON.stringify(f.card));f.guest.receive('host',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}));await f.guest.download(f.card.clipId,new AbortController().signal,p=>{events.push(p);throw Error('observer')});assert.deepEqual(events.map(p=>[p.verifiedBytes,p.totalBytes,p.source]),[[2,5,'peer'],[5,5,'peer']]);assert(events.every(p=>p.clipId===f.card.clipId));const local=[];await f.guest.download(f.card.clipId,new AbortController().signal,p=>local.push(p));assert.deepEqual(local.map(p=>[p.verifiedBytes,p.totalBytes,p.source]),[[5,5,'local']]);assert(f.guest.has(f.card.clipId))});
test('abort or detach after a verified fetch prevents stale progress and final acceptance',async()=>{for(const reason of ['abort','detach']){const f=await setup(),events=[],abort=new AbortController();f.guest.receive('host',JSON.stringify(f.card));f.guest.receive('host',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}));const original=f.viewer.fetch.bind(f.viewer);let count=0;f.viewer.fetch=async d=>{const out=await original(d);if(++count===2){if(reason==='abort')abort.abort();else f.guest.detach()}return out};await assert.rejects(f.guest.download(f.card.clipId,abort.signal,p=>events.push(p)));assert.deepEqual(events,[]);assert.equal(f.guest.has(f.card.clipId),false)}});
test('piece progress within a media object maps to bounded monotone clip bytes before full object completion',async()=>{const f=await setup(),events=[];f.guest.receive('host',JSON.stringify(f.card));f.guest.receive('host',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}));const original=f.viewer.fetch.bind(f.viewer);let release,entered,old;const gate=new Promise(r=>release=r),ready=new Promise(r=>entered=r);f.viewer.fetch=async(d,peers,signal,progress)=>{if(d.sequence===0&&d.mime!==f.card.manifest.mime){old=progress;progress({verifiedBytes:1,totalBytes:2});return original(d,peers,signal)}if(d.sequence===1){progress({verifiedBytes:1,totalBytes:3});progress({verifiedBytes:1,totalBytes:3});progress({verifiedBytes:4,totalBytes:3});progress({verifiedBytes:2,totalBytes:4});old({verifiedBytes:2,totalBytes:2});entered();await gate}return original(d,peers,signal)};const pending=f.guest.download(f.card.clipId,new AbortController().signal,p=>events.push(p.verifiedBytes));await ready;assert.deepEqual(events,[1,2,3]);assert.equal(f.guest.has(f.card.clipId),false);release();await pending;assert.deepEqual(events,[1,2,3,5]);assert(f.guest.has(f.card.clipId))});

test('source owner expiry during a held publication drops media and never announces a card',async()=>{const identity=await createSourceIdentity(),e=engine(),room=createClipRoom(),wires=[];let release,entered,current=true;const gate=new Promise(r=>release=r),seen=new Promise(r=>entered=r),put=e.put.bind(e);e.put=async input=>{const out=await put(input);entered();await gate;return out};room.attach({roomId:'room',sourceKey:identity.publicKey,engine:e,privateKey:identity.privateKey,current:()=>true,peers:()=>['v'],send:(id,raw)=>{wires.push(raw);return true},changed(){},canForward:()=>true});const task=room.publish('expired source',[input('init',0,[1]),input('media',1,[2])],2000,new AbortController().signal,()=>current);await seen;current=false;release();await assert.rejects(task,{name:'AbortError'});assert.equal(e.cache.size,0);assert.equal(room.list().length,0);assert.equal(wires.length,0)});

test('room rolls metadata at 64 and preserves an explicitly protected oldest card', async () => {
  const identity=await createSourceIdentity(), e=engine(), room=createClipRoom();
  let protectedIds=[];
  room.attach({roomId:'room',sourceKey:identity.publicKey,engine:e,privateKey:identity.privateKey,
    current:()=>true,peers:()=>[],send:()=>true,changed(){},canForward:()=>true,
    protectedClipIds:()=>protectedIds});
  const cards=[];
  for(let i=0;i<65;i++){
    cards.push(await room.publish('clip '+i,[input('init',0,[1]),input('media',1,[2,i])],2000,new AbortController().signal));
    if(i===0)protectedIds=[cards[0].clipId];
  }
  assert.equal(room.list().length,64);
  assert(room.list().some(card=>card.clipId===cards[0].clipId));
  assert(room.list().some(card=>card.clipId===cards[64].clipId));
});

test('RAM pressure evicts oldest unprotected media while preserving its signed card', async () => {
  const identity=await createSourceIdentity(), e=engine(), room=createClipRoom(), wires=[];
  room.attach({roomId:'room',sourceKey:identity.publicKey,engine:e,privateKey:identity.privateKey,
    current:()=>true,peers:()=>['v'],send:(_id,raw)=>{wires.push(JSON.parse(raw));return true},changed(){},canForward:()=>true});
  const parts=(seed)=>[input('init',0,[1]),...Array.from({length:3},(_,i)=>{
    const bytes=new Uint8Array(6*1024*1024);bytes[0]=seed+i;
    return {...input('media',i+1,bytes),mediaStartMs:i*2000};
  })];
  const first=await room.publish('first',parts(3),6000,new AbortController().signal);
  const second=await room.publish('second',parts(8),6000,new AbortController().signal);
  assert(room.list().some(card=>card.clipId===first.clipId));
  assert.equal(room.has(first.clipId),false); assert.equal(room.has(second.clipId),true);
  const secondManifest=JSON.parse(new TextDecoder().decode(e.cache.get(second.manifest.infoHash)));
  assert(e.cache.has(secondManifest.objects[0].infoHash),'shared init needed by the replacement remains cached');
  assert(room.used<=32*1024*1024);
  const withdrawal=wires.find(m=>m.type==='clip-withdraw'&&m.clipIds.includes(first.clipId));
  assert(withdrawal);assert(room.canSend('v',JSON.stringify(withdrawal)));
  assert(!room.canSend('v',JSON.stringify({type:'clip-have',clipIds:[first.clipId]})));
});

test('availability claims expire and withdrawals or unknown IDs do not create suppliers', async () => {
  const f=await setup(), original=Date.now;let time=original();
  try {
    Date.now=()=>time;
    f.guest.receive('host',JSON.stringify(f.card));
    f.guest.receive('host',JSON.stringify({type:'clip-have',clipIds:['unknown',f.card.clipId]}));
    assert.equal(f.guest.available(f.card.clipId),1);
    time+=30000;f.guest.tick();assert.equal(f.guest.available(f.card.clipId),0);
    f.guest.receive('host',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}));
    f.guest.receive('host',JSON.stringify({type:'clip-withdraw',clipIds:[f.card.clipId]}));
    assert.equal(f.guest.available(f.card.clipId),0);
  } finally {Date.now=original;f.host.clear();f.guest.clear()}
});

test('queued availability frames are revalidated against current local ownership', async () => {
  const f=await setup(), have=JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}),
    withdraw=JSON.stringify({type:'clip-withdraw',clipIds:[f.card.clipId]});
  assert.equal(f.host.canSend('viewer',have),true);
  assert.equal(f.host.canSend('viewer',withdraw),false);
  f.host.clear();
  assert.equal(f.host.canSend('viewer',have),false);
});

test('pinned retained media cannot be evicted to admit a new clip', async () => {
  const identity=await createSourceIdentity(), e=engine(), room=createClipRoom();let protectedIds=[];
  room.attach({roomId:'room',sourceKey:identity.publicKey,engine:e,privateKey:identity.privateKey,
    current:()=>true,peers:()=>[],send:()=>true,changed(){},canForward:()=>true,protectedClipIds:()=>protectedIds});
  const parts=(seed)=>[input('init',0,[1]),...Array.from({length:3},(_,i)=>{
    const bytes=new Uint8Array(6*1024*1024);bytes[0]=seed+i;
    return {...input('media',i+1,bytes),mediaStartMs:i*2000};
  })];
  const card=await room.publish('pinned',parts(1),6000,new AbortController().signal);
  protectedIds=[card.clipId];
  await assert.rejects(room.publish('blocked',parts(8),6000,new AbortController().signal),/memory/i);
  assert(room.has(card.clipId));assert.equal(room.list().length,1);assert(room.used<=32*1024*1024);
});

test('periodic inventory renews in twelve-ID chunks with current-send checks', async () => {
  const f=await setup();
  for(let i=1;i<15;i++)await f.host.publish('clip '+i,[input('init',0,[1,2]),input('media',1,[3,i])],2000,new AbortController().signal);
  f.wires.length=0;f.host.tick();await new Promise(resolve=>setImmediate(resolve));
  const frames=f.wires.filter(m=>m.type==='clip-have');
  assert.deepEqual(frames.map(m=>m.clipIds.length),[12,3]);
  assert(frames.every(m=>f.host.canSend('viewer',JSON.stringify(m))));
  assert(frames.every(m=>new TextEncoder().encode(JSON.stringify(m)).length<=4096));
});

test('64-card inventories retry after backpressure for eight peers with bounded pacing', async () => {
  const identity=await createSourceIdentity(), e=engine(), room=createClipRoom();
  const peers=Array.from({length:8},(_,i)=>'p'+i), deliveries=[], queued=[];
  let blocked=true, time=Date.now();
  room.attach({roomId:'room',sourceKey:identity.publicKey,engine:e,privateKey:identity.privateKey,
    current:()=>true,peers:()=>peers,send:(peer,raw)=>{
      const value=JSON.parse(raw);if(value.type==='clip-card'&&!blocked)deliveries.push({peer,id:value.clipId});return !blocked;
    },changed(){},canForward:()=>true});
  const cards=[];
  for(let i=0;i<64;i++){
    cards.push(await room.publish('clip '+i,[input('init',0,[1]),input('media',1,[2,i])],2000,new AbortController().signal));
  }
  const originalTimer=globalThis.setTimeout, originalNow=Date.now;
  try {
    Date.now=()=>time;
    globalThis.setTimeout=(fn,ms)=>{queued.push({fn,ms});return queued.length};
    const drain=async()=>{for(let i=0;i<70;i++){await Promise.resolve();const batch=queued.splice(0);for(const task of batch){assert.equal(task.ms,250);task.fn()}time+=250}await Promise.resolve()};
    room.tick();await drain();assert.equal(deliveries.length,0);
    blocked=false;time+=45001;room.tick();await drain();
    for(const peer of peers){const received=deliveries.filter(x=>x.peer===peer);assert.equal(received.length,64);assert.deepEqual(new Set(received.map(x=>x.id)).size,64)}
  } finally {globalThis.setTimeout=originalTimer;Date.now=originalNow;room.clear()}
});

test('availability expiry uses elapsed wall time even when monotonic clock is unchanged', async () => {
  const f=await setup(), originalNow=Date.now;let time=originalNow();
  try {
    Date.now=()=>time;f.guest.receive('host',JSON.stringify(f.card));
    f.guest.receive('host',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}));
    time-=10000;assert.equal(f.guest.available(f.card.clipId),1);
    time+=40000;assert.equal(f.guest.available(f.card.clipId),0);
  } finally {Date.now=originalNow;f.host.clear();f.guest.clear()}
});

test('availability expires on monotonic progress even if wall clock moves backwards', async () => {
  const f=await setup(), originalNow=Date.now, originalPerformance=Object.getOwnPropertyDescriptor(globalThis,'performance');
  let wall=Date.now(), mono=1000;
  try {
    Date.now=()=>wall;
    Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>mono}});
    f.guest.receive('host',JSON.stringify(f.card));
    f.guest.receive('host',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}));
    wall-=10000;mono+=30000;
    assert.equal(f.guest.available(f.card.clipId),0);
  } finally {
    Date.now=originalNow;if(originalPerformance)Object.defineProperty(globalThis,'performance',originalPerformance);
    f.host.clear();f.guest.clear();
  }
});

test('dropping expired clip objects preserves a hash owned by another component', async () => {
  const identity=await createSourceIdentity(), e=engine(), room=createClipRoom();let retained='';
  room.attach({roomId:'room',sourceKey:identity.publicKey,engine:e,privateKey:identity.privateKey,
    current:()=>true,peers:()=>[],send:()=>true,changed(){},canForward:()=>true,keepObject:hash=>hash===retained});
  const card=await room.publish('shared',[input('init',0,[1,2]),input('media',1,[3,4])],2000,new AbortController().signal);
  const manifest=JSON.parse(new TextDecoder().decode(e.cache.get(card.manifest.infoHash)));
  retained=manifest.objects[0].infoHash;
  const original=Date.now;
  try {Date.now=()=>card.expiresAtMs+1;assert.equal(room.list().length,0);assert(e.cache.has(retained));assert(!e.cache.has(card.manifest.infoHash))}
  finally {Date.now=original;room.clear()}
});

test('a delayed have after withdrawal remains a last-known claim only until expiry', async () => {
  const f=await setup(), original=Date.now;let time=Date.now();
  try {
    Date.now=()=>time;f.guest.receive('host',JSON.stringify(f.card));
    const have=JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]});
    f.guest.receive('host',have);f.guest.receive('host',JSON.stringify({type:'clip-withdraw',clipIds:[f.card.clipId]}));
    assert.equal(f.guest.available(f.card.clipId),0);
    f.guest.receive('host',have);assert.equal(f.guest.available(f.card.clipId),1);
    time+=30000;assert.equal(f.guest.available(f.card.clipId),0);
  } finally {Date.now=original;f.host.clear();f.guest.clear()}
});

test('late publication cleanup cannot drop the replacement engine object', async () => {
  const identity=await createSourceIdentity(), oldEngine=engine(), replacement=engine(), room=createClipRoom();
  let enter,release;const entered=new Promise(r=>enter=r),gate=new Promise(r=>release=r),put=oldEngine.put.bind(oldEngine);
  let staged;
  oldEngine.put=async object=>{staged=await put(object);enter();await gate;return staged};
  const context=engine=>({roomId:'room',sourceKey:identity.publicKey,engine,privateKey:identity.privateKey,
    current:()=>true,peers:()=>[],send:()=>true,changed(){},canForward:()=>true});
  room.attach(context(oldEngine));
  const task=room.publish('old',[input('init',0,[1,2]),input('media',1,[3])],2000,new AbortController().signal);
  await entered;room.detach();room.attach(context(replacement));
  replacement.cache.set(staged.infoHash,Uint8Array.of(1,2));release();
  await assert.rejects(task,{name:'AbortError'});
  assert(replacement.cache.has(staged.infoHash));room.clear();
});

test('late fetch cleanup cannot drop the replacement engine object', async () => {
  const f=await setup(), replacement=engine(), fetch=f.viewer.fetch.bind(f.viewer);
  let enter,release;const entered=new Promise(r=>enter=r),gate=new Promise(r=>release=r);
  f.viewer.fetch=async descriptor=>{const bytes=await fetch(descriptor);enter();await gate;return bytes};
  f.guest.receive('host',JSON.stringify(f.card));
  f.guest.receive('host',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}));
  const task=f.guest.download(f.card.clipId,new AbortController().signal);
  await entered;f.guest.detach();
  f.guest.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:replacement,current:()=>true,
    peers:()=>['host'],send:()=>true,changed(){},canForward:()=>true});
  replacement.cache.set(f.card.manifest.infoHash,Uint8Array.of(7));release();
  await assert.rejects(task,{name:'AbortError'});
  assert(replacement.cache.has(f.card.manifest.infoHash));f.host.clear();f.guest.clear();
});

const diskStubBundle=await build({entryPoints:['src/clip-room.ts'],bundle:true,platform:'node',format:'esm',write:false,
  plugins:[{name:'controlled-disk',setup(b){
    b.onResolve({filter:/^\.\/clip-disk$/},()=>({path:'disk',namespace:'test-disk'}));
    b.onLoad({filter:/.*/,namespace:'test-disk'},()=>({contents:'export const createClipDisk=()=>globalThis.__controlledClipDisk;',loader:'js'}));
  }}]});
const {createClipRoom:roomWithControlledDisk}=await import('data:text/javascript;base64,'+Buffer.from(diskStubBundle.outputFiles[0].text).toString('base64'));
function controlledDisk(){
  let context, enabled=false, save=async()=>false, restored=[], present=new Set(), refuseDiscard=false;
  return {present,set restored(value){restored=value},set refuseDiscard(value){refuseDiscard=value},get enabled(){return enabled},set enabled(value){enabled=value},set saveImpl(fn){save=fn},
    get context(){return context},rebind(c){context=c},enable:async c=>{context=c;return restored},
    save:(...args)=>save(...args),authorize:async()=>true,has:id=>present.has(id),hasHash:()=>false,hashes:()=>[],
    pinnedIds:()=>[],forget:id=>{present.delete(id);return true},expire(){},close(){},discard:async()=>{},discardById:async id=>{if(refuseDiscard)throw Error('busy');present.delete(id)},clear:async()=>{},get bytes(){return 0}};
}

test('aborted replacement at 64 cards leaves old metadata and local copies intact', async () => {
  const disk=controlledDisk();globalThis.__controlledClipDisk=disk;
  const identity=await createSourceIdentity(), e=engine(), room=roomWithControlledDisk(), wires=[];
  let protectedIds=[];
  room.attach({roomId:'room',sourceKey:identity.publicKey,engine:e,privateKey:identity.privateKey,
    current:()=>true,peers:()=>['v'],send:(_id,raw)=>{wires.push(JSON.parse(raw));return true},changed(){},
    canForward:()=>true,protectedClipIds:()=>protectedIds});
  const cards=[];
  for(let i=0;i<64;i++)cards.push(await room.publish('clip '+i,[input('init',0,[1]),input('media',1,[2,i])],2000,new AbortController().signal));
  protectedIds=[cards[0].clipId];const before=room.list().map(x=>x.clipId), used=room.used;
  disk.enabled=true;let enter,release;const entered=new Promise(r=>enter=r),gate=new Promise(r=>release=r);
  disk.saveImpl=async()=>{enter();await gate;return false};wires.length=0;
  const abort=new AbortController();const task=room.publish('cancelled',[input('init',0,[1]),input('media',1,[8])],2000,abort.signal);
  await entered;abort.abort();release();await assert.rejects(task,{name:'AbortError'});
  assert.deepEqual(room.list().map(x=>x.clipId),before);assert.equal(room.used,used);
  assert(cards.every(card=>room.has(card.clipId)));
  assert(!wires.some(message=>message.type==='clip-withdraw'));room.clear();
});

test('old disk callbacks are fenced when the same context object is reattached', async () => {
  const disk=controlledDisk();globalThis.__controlledClipDisk=disk;
  const identity=await createSourceIdentity(), e=engine(), room=roomWithControlledDisk(), wires=[];
  const context={roomId:'room',sourceKey:identity.publicKey,engine:e,privateKey:identity.privateKey,
    current:()=>true,peers:()=>['v'],send:(_id,raw)=>{wires.push(JSON.parse(raw));return true},changed(){},canForward:()=>true};
  room.attach(context);const stale=disk.context;room.detach();room.attach(context);
  wires.length=0;stale.removed(['old']);stale.released(['some-hash']);
  assert.equal(wires.length,0);room.clear();
});


test('aborted publication under RAM pressure leaves previous media available', async () => {
  const disk=controlledDisk();globalThis.__controlledClipDisk=disk;
  const identity=await createSourceIdentity(), e=engine(), room=roomWithControlledDisk(), wires=[];
  room.attach({roomId:'room',sourceKey:identity.publicKey,engine:e,privateKey:identity.privateKey,
    current:()=>true,peers:()=>['v'],send:(_id,raw)=>{wires.push(JSON.parse(raw));return true},changed(){},canForward:()=>true});
  const parts=seed=>[input('init',0,[1]),...Array.from({length:3},(_,i)=>{
    const bytes=new Uint8Array(6*1024*1024);bytes[0]=seed+i;
    return {...input('media',i+1,bytes),mediaStartMs:i*2000};
  })];
  const previous=await room.publish('retained',parts(3),6000,new AbortController().signal), used=room.used;
  disk.enabled=true;let enter,release;const entered=new Promise(r=>enter=r),gate=new Promise(r=>release=r);
  disk.saveImpl=async()=>{enter();await gate;return false};wires.length=0;
  const abort=new AbortController(), task=room.publish('cancelled',parts(8),6000,abort.signal);
  await entered;abort.abort();release();await assert.rejects(task,{name:'AbortError'});
  assert(room.has(previous.clipId));assert.equal(room.used,used);assert.equal(room.list().length,1);
  assert(!wires.some(m=>m.type==='clip-withdraw'));room.clear();
});


test('an evicted disk card with failed deletion cannot reappear on storage restore', async () => {
  const disk=controlledDisk();globalThis.__controlledClipDisk=disk;
  const identity=await createSourceIdentity(), e=engine(), room=roomWithControlledDisk(), notices=[];
  let protectedIds=[];
  room.attach({roomId:'room',sourceKey:identity.publicKey,engine:e,privateKey:identity.privateKey,
    current:()=>true,peers:()=>[],send:()=>true,changed(){},canForward:()=>true,
    protectedClipIds:()=>protectedIds,storageStatus:message=>notices.push(message)});
  const cards=[];
  for(let i=0;i<64;i++)cards.push(await room.publish('clip '+i,[input('init',0,[1]),input('media',1,[2,i])],2000,new AbortController().signal));
  const old=cards[0];protectedIds=cards.slice(1).map(card=>card.clipId);
  disk.present.add(old.clipId);disk.refuseDiscard=true;disk.restored=[{card:old}];disk.enabled=true;
  await room.publish('replacement',[input('init',0,[1]),input('media',1,[9])],2000,new AbortController().signal);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(room.has(old.clipId),false);assert(notices.some(message=>message.includes('could not be removed')));
  await room.enableStorage();assert(!room.list().some(card=>card.clipId===old.clipId));
  assert.equal(room.has(old.clipId),false);room.clear();
});

test('metadata-only protection retains the listening parent while its video bytes can roll out',async()=>{
 const identity=await createSourceIdentity(), e=engine(), room=createClipRoom();let metadataProtected=[];
 room.attach({roomId:'room',sourceKey:identity.publicKey,engine:e,privateKey:identity.privateKey,current:()=>true,
  peers:()=>[],send:()=>true,changed(){},canForward:()=>true,protectedMetadataClipIds:()=>metadataProtected});
 const parts=seed=>[input('init',0,[1]),...Array.from({length:3},(_,i)=>{
  const bytes=new Uint8Array(6*1024*1024);bytes[0]=seed+i;return {...input('media',i+1,bytes),mediaStartMs:i*2000};
 })];
 const parent=await room.publish('listening',parts(1),6000,new AbortController().signal);metadataProtected=[parent.clipId];
 for(let i=1;i<64;i++)await room.publish('small '+i,[input('init',0,[1]),input('media',1,[2,i])],2000,new AbortController().signal);
 await room.publish('replacement',parts(8),6000,new AbortController().signal);
 assert.equal(room.list().length,64);assert(room.list().some(card=>card.clipId===parent.clipId));
 assert.equal(room.has(parent.clipId),false);assert(room.used<=32*1024*1024);room.clear();
});

test('memory pressure retains a preferred signed clip until its preference is withdrawn', async () => {
  const identity = await createSourceIdentity();
  const room = createClipRoom();
  const preferred = new Set();
  const sent = [];
  room.attach({
    roomId: 'room', sourceKey: identity.publicKey, privateKey: identity.privateKey,
    engine: engine(), current: () => true, peers: () => ['viewer'],
    changed() {}, canForward: () => true, preferredClipIds: () => [...preferred],
    send(_peer, raw) { sent.push(JSON.parse(raw)); return true; },
  });
  const publish = seed => {
    const piece = new Uint8Array(6 * 1024 * 1024);
    piece[0] = seed;
    const second = piece.slice();
    second[0]++;
    return room.publish('moment', [
      input('init', 0, [1]),
      input('media', 1, piece),
      {...input('media', 2, second), mediaStartMs: 2000},
    ], 4000, new AbortController().signal);
  };
  try {
    const important = await publish(2);
    preferred.add(important.clipId);
    const routine = await publish(4);
    const next = await publish(6);
    assert(room.has(important.clipId));
    assert(!room.has(routine.clipId));
    assert(room.has(next.clipId));
    assert(sent.some(m => m.type === 'clip-withdraw' && m.clipIds.includes(routine.clipId)));
    preferred.clear();
    await publish(8);
    assert(!room.has(important.clipId));
    assert(room.used <= 32 * 1024 * 1024);
  } finally { room.clear(); }
});

test('hard metadata protection wins when all eligible sender cards are preferred', async t => {
  // The oldest eligible card must be unambiguous even on a fast machine.
  // When two cards share a millisecond the room uses clip ID as a tie-breaker.
  let now = Date.now();
  t.mock.method(Date,'now',()=>now);
  const identity = await createSourceIdentity();
  const room = createClipRoom();
  const preferred = [], pinned = [];
  room.attach({
    roomId: 'room', sourceKey: identity.publicKey, privateKey: identity.privateKey,
    engine: engine(), current: () => true, peers: () => [], send: () => true,
    changed() {}, canForward: () => true, preferredClipIds: () => preferred,
    protectedMetadataClipIds: () => pinned,
  });
  try {
    for (let i = 0; i < 65; i++) {
      now++;
      const card = await room.publish('moment', [input('init',0,[1]),input('media',1,[2,i])],
        2000, new AbortController().signal);
      preferred.push(card.clipId);
      if (i === 0) pinned.push(card.clipId);
    }
    assert.equal(room.list().length,64);
    assert(room.card(preferred[0]));
    assert.equal(room.card(preferred[1]),undefined);
    assert(room.card(preferred[64]));
  } finally { room.clear(); }
});

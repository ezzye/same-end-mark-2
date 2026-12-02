import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto,createHash} from 'node:crypto';
import {build} from 'esbuild';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const built=await build({stdin:{contents:"export {createClipRoom} from './src/clip-room';export {createClipViewer} from './src/clip-viewer';export {AdaptiveDeliveryPolicy} from './src/adaptive-delivery';export {createSourceIdentity} from './src/authority';export {buildObjectInfo} from './src/object-integrity';export {markClipResumableError,markClipReconnect,markAutomaticClipTimeout,markManualClipStall} from './src/audio-safety-cancellation';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createClipRoom,createClipViewer,AdaptiveDeliveryPolicy,createSourceIdentity,buildObjectInfo,markClipResumableError,markClipReconnect,markAutomaticClipTimeout,markManualClipStall}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const hash=(algorithm,bytes)=>createHash(algorithm).update(bytes).digest('hex');
async function fixture(){
 const identity=await createSourceIdentity(),cache=new Map();let gate;
 const engine={async put(input){const bytes=input.bytes,descriptor={...input,lengthBytes:bytes.length,infoHash:hash('sha1',(await buildObjectInfo(bytes)).info),sha256:hash('sha256',bytes)};delete descriptor.bytes;cache.set(descriptor.infoHash,{descriptor,bytes});if(gate)await gate();return descriptor},has:id=>cache.has(id),drop:id=>cache.delete(id)};
 const room=createClipRoom();room.attach({roomId:'room',sourceKey:identity.publicKey,privateKey:identity.privateKey,engine,current:()=>true,peers:()=>[],send:()=>true,canForward:()=>true,changed(){}});
 const part=(kind,sequence,bytes)=>({kind,track:'muxed',sequence,mediaStartMs:0,durationMs:sequence?2000:0,mime:'video/mp4; codecs="avc1.42E01E, mp4a.40.2"',codecConfigId:'test',bytes:Uint8Array.from(bytes)});
 const card=await room.publish('Manual caption',[part('init',0,[1,2]),part('media',1,[3,4,5])],2000,new AbortController().signal);
 return {room,cache,card,identity};
}
test('audio input revalidates the exact manifest and all retained bytes before local decode',async()=>{
 const f=await fixture(),input=await f.room.audioInput(f.card.clipId,new AbortController().signal);
 assert.equal(input.card.signature,f.card.signature);assert.deepEqual(input.parts.map(b=>[...b]),[[1,2],[3,4,5]]);
 input.parts[1][0]^=1;
 await assert.rejects(f.room.audioInput(f.card.clipId,new AbortController().signal),/integrity/);
 assert.equal(f.room.list()[0].caption,'Manual caption');
});
test('changed manifest, cancelled session and expired clip cannot provide caption audio',async()=>{
 const changed=await fixture();changed.cache.get(changed.card.manifest.infoHash).bytes[0]^=1;
 await assert.rejects(changed.room.audioInput(changed.card.clipId,new AbortController().signal),/integrity/);
 const cancelled=await fixture(),abort=new AbortController();abort.abort();
 await assert.rejects(cancelled.room.audioInput(cancelled.card.clipId,abort.signal));
 const detached=await fixture();detached.room.detach();await assert.rejects(detached.room.audioInput(detached.card.clipId,new AbortController().signal));
 const expired=await fixture(),now=Date.now;try{Date.now=()=>expired.card.expiresAtMs;await assert.rejects(expired.room.audioInput(expired.card.clipId,new AbortController().signal))}finally{Date.now=now}
});

test('local-only clip retrieval never falls back to a peer after the copy is absent',async()=>{
 const source=await fixture();let fetches=0;const receiver=createClipRoom();receiver.attach({roomId:'room',sourceKey:source.card.sourceKey,engine:{fetch:async()=>{fetches++;throw Error('peer fetch')}},current:()=>true,peers:()=>['peer'],send:()=>true,canForward:()=>false,changed(){}});
 assert(receiver.receive('peer',JSON.stringify(source.card)));receiver.receive('peer',JSON.stringify({type:'clip-have',clipIds:[source.card.clipId]}));
 await assert.rejects(receiver.download(source.card.clipId,new AbortController().signal,undefined,true),/Local clip copy unavailable/);assert.equal(fetches,0);
 const bytes=await source.room.download(source.card.clipId,new AbortController().signal,undefined,true);assert.deepEqual(bytes.map(b=>[...b]),[[1,2],[3,4,5]]);receiver.clear();source.room.clear();
});
test('remote progress counts only new peer-verified pieces, never cached object completion',async()=>{
 const f=await fixture(),reports=[],receiver=createClipRoom();let mediaIndex=0,late;
 const engine={has:()=>true,drop(){},async fetch(d,_suppliers,_signal,onProgress){const item=f.cache.get(d.infoHash);assert(item);if(d.mime.startsWith('video/')){mediaIndex++;if(mediaIndex===2){onProgress({verifiedBytes:1,totalBytes:d.lengthBytes});onProgress({verifiedBytes:1,totalBytes:d.lengthBytes});onProgress({verifiedBytes:2,totalBytes:d.lengthBytes});late=onProgress}}return item.bytes.slice()}};
 receiver.attach({roomId:'room',sourceKey:f.card.sourceKey,engine,current:()=>true,peers:()=>['peer'],send:()=>true,canForward:()=>false,changed(){}});receiver.receive('peer',JSON.stringify(f.card));receiver.receive('peer',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}));await receiver.download(f.card.clipId,new AbortController().signal,p=>reports.push(p));
 assert.deepEqual(reports.map(p=>[p.verifiedBytes,p.remoteVerifiedBytes]),[[2,0],[3,1],[4,2],[5,2]]);late({verifiedBytes:3,totalBytes:3});assert.equal(reports.length,4);receiver.clear();f.room.clear();
});


test('authenticated staged pieces survive a classified hold and never become serving inventory early',async()=>{
 const f=await fixture(),receiver=createClipRoom(),requests=[];let fail=true;
 const engine={has:()=>true,drop(){},async fetch(d,_peers,_signal,_progress,lease){
  const original=f.cache.get(d.infoHash).bytes;let bytes=lease.get(0);
  if(!bytes){requests.push(d.infoHash);bytes=original.slice();assert(lease.put(0,bytes));}
  if(d.kind==='media'&&fail){fail=false;const error=Error('clean hold');markClipResumableError(error);throw error}
  return bytes.slice();
 }};
 receiver.attach({roomId:'room',sourceKey:f.card.sourceKey,engine,current:()=>true,peers:()=>['peer'],send:()=>true,canForward:()=>true,changed(){}});
 receiver.receive('peer',JSON.stringify(f.card));receiver.receive('peer',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}));
 await assert.rejects(receiver.download(f.card.clipId,new AbortController().signal),/clean hold/);
 assert.equal(receiver.has(f.card.clipId),false);assert.equal(receiver.canServeHash(f.card.manifest.infoHash),false);
 const initialRequests=requests.slice();const parts=await receiver.download(f.card.clipId,new AbortController().signal);
 assert.deepEqual(parts.map(b=>[...b]),[[1,2],[3,4,5]]);assert.deepEqual(requests,initialRequests);
 receiver.clear();f.room.clear();
});

test('unclassified failures and ordinary aborts discard staged pieces',async()=>{
 for(const aborted of [false,true]){
  const f=await fixture(),receiver=createClipRoom(),requests=[];let fail=true;const controller=new AbortController();
  const engine={has:()=>true,drop(){},async fetch(d,_peers,_signal,_progress,lease){
   const original=f.cache.get(d.infoHash).bytes;let bytes=lease.get(0);if(!bytes){requests.push(d.infoHash);bytes=original.slice();lease.put(0,bytes)}
   if(d.kind==='media'&&fail){fail=false;if(aborted)controller.abort();throw Error('failure')};return bytes.slice();
  }};
  receiver.attach({roomId:'room',sourceKey:f.card.sourceKey,engine,current:()=>true,peers:()=>['peer'],send:()=>true,canForward:()=>false,changed(){}});
  receiver.receive('peer',JSON.stringify(f.card));receiver.receive('peer',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}));
  await assert.rejects(receiver.download(f.card.clipId,controller.signal),/failure/);const count=requests.length;
  await receiver.download(f.card.clipId,new AbortController().signal);assert.ok(requests.length>count);
  receiver.clear();f.room.clear();
 }
});


test('stuck old transfer cannot accumulate arenas across repeated reconnects',async()=>{
 const f=await fixture(),receiver=createClipRoom(),nativeTimer=globalThis.setTimeout;let release,started=false,calls=0;
 const oldEngine={has:()=>true,drop(){},async fetch(d,_peers,_signal,_progress,lease){calls++;started=true;const bytes=f.cache.get(d.infoHash).bytes;lease.put(0,bytes);await new Promise(resolve=>{release=resolve});return bytes.slice()}};
 const nextEngine={has:()=>true,drop(){},async fetch(d){calls++;return f.cache.get(d.infoHash).bytes.slice()}};
 const attach=engine=>{receiver.attach({roomId:'room',sourceKey:f.card.sourceKey,engine,current:()=>true,peers:()=>['peer'],send:()=>true,canForward:()=>false,changed(){}});receiver.receive('peer',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}))};
 try{
  attach(oldEngine);receiver.receive('peer',JSON.stringify(f.card));receiver.receive('peer',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}));const ac=new AbortController(),old=receiver.download(f.card.clipId,ac.signal);old.catch(()=>{});while(!started)await new Promise(r=>nativeTimer(r,1));
  markClipReconnect(ac.signal);ac.abort();receiver.detach();attach(nextEngine);
  globalThis.setTimeout=(fn,ms,...args)=>nativeTimer(fn,ms===12000?5:ms,...args);
  await assert.rejects(receiver.download(f.card.clipId,new AbortController().signal),/not settled/);
  for(let i=0;i<3;i++){receiver.detach();attach(nextEngine);await assert.rejects(receiver.download(f.card.clipId,new AbortController().signal),/not settled/)}assert.equal(calls,1);
  release();await assert.rejects(old);const parts=await receiver.download(f.card.clipId,new AbortController().signal);assert.deepEqual(parts.map(b=>[...b]),[[1,2],[3,4,5]]);assert.ok(calls>1);
 }finally{globalThis.setTimeout=nativeTimer;release?.();receiver.clear();f.room.clear()}
});

test('a room or source identity change clears prior clip state even without an explicit leave',async()=>{
 const f=await fixture(),identity=await createSourceIdentity();
 f.room.attach({roomId:'different-room',sourceKey:identity.publicKey,engine:{has:()=>false,drop(){}},current:()=>true,peers:()=>[],send:()=>true,canForward:()=>false,changed(){}});
 assert.deepEqual(f.room.list(),[]);assert.equal(f.room.has(f.card.clipId),false);assert.equal(f.room.canServeHash(f.card.manifest.infoHash),false);f.room.clear();
});

test('replacement engine waits for the old reconnect result before reusing staging',async()=>{
 const f=await fixture(),receiver=createClipRoom(),ac=new AbortController();let release,started=false,newCalls=0,reused=false;
 const oldEngine={has:()=>true,drop(){},async fetch(d,_peers,_signal,_progress,lease){const bytes=f.cache.get(d.infoHash).bytes;lease.put(0,bytes);started=true;await new Promise(resolve=>{release=resolve});const e=Error('clean reconnect');markClipResumableError(e);throw e}};
 const newEngine={has:()=>true,drop(){},async fetch(d,_peers,_signal,_progress,lease){newCalls++;let bytes=lease.get(0);if(d.infoHash===f.card.manifest.infoHash)reused=!!bytes;if(!bytes){bytes=f.cache.get(d.infoHash).bytes.slice();lease.put(0,bytes)}return bytes.slice()}};
 const attach=engine=>receiver.attach({roomId:'room',sourceKey:f.card.sourceKey,engine,current:()=>true,peers:()=>['peer'],send:()=>true,canForward:()=>false,changed(){}});
 try{attach(oldEngine);receiver.receive('peer',JSON.stringify(f.card));receiver.receive('peer',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}));const old=receiver.download(f.card.clipId,ac.signal);old.catch(()=>{});while(!started)await new Promise(r=>setTimeout(r,1));
  markClipReconnect(ac.signal);ac.abort();receiver.detach();attach(newEngine);receiver.receive('peer',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}));const next=receiver.download(f.card.clipId,new AbortController().signal);await new Promise(r=>setTimeout(r,5));assert.equal(newCalls,0);release();await assert.rejects(old,/clean reconnect/);await next;assert.equal(reused,true);
 }finally{release?.();receiver.clear();f.room.clear()}
});


test('reservation evicts the oldest unprotected memory copy only after a supplier exists, even if fetch fails',async()=>{
 const source=await fixture(),receiver=createClipRoom(),cache=new Map(),realNow=Date.now;let time=realNow(),peers=[],protectedIds=[];
 const engine={async put(input){const bytes=input.bytes,descriptor={...input,lengthBytes:bytes.length,infoHash:hash('sha1',(await buildObjectInfo(bytes)).info),sha256:hash('sha256',bytes)};delete descriptor.bytes;cache.set(descriptor.infoHash,{descriptor,bytes});return descriptor},has:id=>cache.has(id),drop:id=>cache.delete(id),async fetch(){throw Error('intentional fetch failure')}};
 const part=(kind,sequence,bytes)=>({kind,track:'muxed',sequence,mediaStartMs:0,durationMs:sequence?2000:0,mime:'video/mp4; codecs="avc1.42E01E, mp4a.40.2"',codecConfigId:'test',bytes});
 const makeParts=n=>{const data=new Uint8Array(8*1024*1024-100);data[0]=n;return [part('init',0,Uint8Array.of(n)),part('media',1,data)]};
 try{Date.now=()=>time;receiver.attach({roomId:'room',sourceKey:source.identity.publicKey,privateKey:source.identity.privateKey,engine,current:()=>true,peers:()=>peers,send:()=>true,canForward:()=>true,changed(){},protectedClipIds:()=>protectedIds});
  const old=[];for(let i=0;i<3;i++){time++;old.push(await receiver.publish('retained',makeParts(i+1),2000,new AbortController().signal))}protectedIds=[old[0].clipId];time++;
  const incoming=await source.room.publish('incoming',makeParts(9),2000,new AbortController().signal);peers=['peer'];receiver.receive('peer',JSON.stringify(incoming));peers=[];
  await assert.rejects(receiver.download(incoming.clipId,new AbortController().signal),/not currently available/);assert(old.every(card=>receiver.has(card.clipId)));
  peers=['peer'];receiver.receive('peer',JSON.stringify({type:'clip-have',clipIds:[incoming.clipId]}));await assert.rejects(receiver.download(incoming.clipId,new AbortController().signal),/intentional fetch failure/);
  assert.equal(receiver.has(old[0].clipId),true);assert.equal(receiver.has(old[1].clipId),false);assert.equal(receiver.has(old[2].clipId),true);assert.equal(receiver.has(incoming.clipId),false);
 }finally{Date.now=realNow;receiver.clear();source.room.clear()}
});

test('settled fetch with hung digest blocks repeated retries until digest work actually drains',async()=>{
 const f=await fixture(),receiver=createClipRoom(),nativeTimer=globalThis.setTimeout;let releaseDrain,calls=0;const drain=new Promise(resolve=>{releaseDrain=resolve});
 const oldEngine={has:()=>true,drop(){},whenDigestsSettled:()=>drain,async fetch(d,_p,_s,_cb,lease){calls++;lease.put(0,f.cache.get(d.infoHash).bytes);const e=Error('clean hold');markClipResumableError(e);throw e}};
 const nextEngine={has:()=>true,drop(){},async fetch(d){calls++;return f.cache.get(d.infoHash).bytes.slice()}};
 const attach=engine=>{receiver.attach({roomId:'room',sourceKey:f.card.sourceKey,engine,current:()=>true,peers:()=>['peer'],send:()=>true,canForward:()=>false,changed(){}});receiver.receive('peer',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}))};
 try{attach(oldEngine);receiver.receive('peer',JSON.stringify(f.card));receiver.receive('peer',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}));await assert.rejects(receiver.download(f.card.clipId,new AbortController().signal),/clean hold/);receiver.detach();attach(nextEngine);
  globalThis.setTimeout=(fn,ms,...args)=>nativeTimer(fn,ms===12000?5:ms,...args);await assert.rejects(receiver.download(f.card.clipId,new AbortController().signal),/not settled/);
  for(let i=0;i<3;i++){receiver.detach();attach(nextEngine);await assert.rejects(receiver.download(f.card.clipId,new AbortController().signal),/not settled/)}assert.equal(calls,1);
  releaseDrain();await new Promise(resolve=>nativeTimer(resolve,0));await receiver.download(f.card.clipId,new AbortController().signal);assert.ok(calls>1);
 }finally{globalThis.setTimeout=nativeTimer;releaseDrain();receiver.clear();f.room.clear()}
});


test('automatic viewer does not admit during timed-out drain and wakes on settlement',async()=>{
 const f=await fixture(),receiver=createClipRoom(),nativeTimer=globalThis.setTimeout,originalURL=globalThis.URL;let releaseDrain,calls=0,admissions=0,begins=0,viewer;const drain=new Promise(resolve=>{releaseDrain=resolve});
 const oldEngine={has:()=>true,drop(){},whenDigestsSettled:()=>drain,async fetch(d,_p,_s,_cb,lease){calls++;lease.put(0,f.cache.get(d.infoHash).bytes);const e=Error('clean hold');markClipResumableError(e);throw e}};
 const nextEngine={has:()=>true,drop(){},async fetch(d){calls++;return f.cache.get(d.infoHash).bytes.slice()}};
 const attach=engine=>{receiver.attach({roomId:'room',sourceKey:f.card.sourceKey,engine,current:()=>true,peers:()=>['peer'],send:()=>true,canForward:()=>false,changed:()=>viewer?.observe()});receiver.receive('peer',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}))};
 class Video extends EventTarget{classList={add(){},remove(){}};src='';play(){return Promise.resolve()}pause(){}load(){}getAttribute(){return this.src||null}removeAttribute(){this.src=''}}
 const video=new Video(),policy={decide(){admissions++;return {allowed:true,reservationId:admissions}},begin(){begins++;return true},settle(){},cancel(){}};
 try{attach(oldEngine);receiver.receive('peer',JSON.stringify(f.card));receiver.receive('peer',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}));await assert.rejects(receiver.download(f.card.clipId,new AbortController().signal),/clean hold/);assert.equal(receiver.busy,true);receiver.detach();attach(nextEngine);
  globalThis.URL={createObjectURL:()=> 'blob:test',revokeObjectURL(){}};viewer=createClipViewer({cards:()=>receiver.list(),has:id=>receiver.has(id),available:id=>receiver.available(id),busy:()=>receiver.busy,current:()=>true,delivery:()=>policy,download:(...args)=>receiver.download(...args),video,status(){},transfer(){},changed(){}});viewer.start('highlights');
  globalThis.setTimeout=(fn,ms,...args)=>nativeTimer(fn,ms===12000?5:ms,...args);await assert.rejects(receiver.download(f.card.clipId,new AbortController().signal),/not settled/);
  for(let i=0;i<5;i++){assert.equal(receiver.busy,true);viewer.observe();await new Promise(resolve=>setImmediate(resolve))}assert.equal(admissions,0);assert.equal(begins,0);assert.equal(calls,1);
  releaseDrain();for(let i=0;i<20&&begins===0;i++)await new Promise(resolve=>nativeTimer(resolve,1));assert.equal(begins,1);assert.equal(admissions,1);assert.ok(calls>1);
 }finally{viewer?.stop();globalThis.URL=originalURL;globalThis.setTimeout=nativeTimer;releaseDrain();receiver.clear();f.room.clear()}
});

test('focused fresh clip waits for corrupt displaced transfer and digest drain, keeping both charges',async()=>{
 const f=await fixture(),receiver=createClipRoom();let t=1000,releaseOld,releaseDigest,oldEntered=false,oldLease,oldError,newCalls=0;const oldGate=new Promise(r=>releaseOld=r),digestGate=new Promise(r=>releaseDigest=r);
 const part=(kind,sequence,bytes)=>({kind,track:'muxed',sequence,mediaStartMs:0,durationMs:sequence?2000:0,mime:'video/mp4; codecs="avc1.42E01E, mp4a.40.2"',codecConfigId:'test',bytes:Uint8Array.from(bytes)});
 await new Promise(r=>setTimeout(r,2));const old=await f.room.publish('later',[part('init',0,[7,8]),part('media',1,[9,10,11])],2000,new AbortController().signal),fresh=f.card;
 const retained=new Set();const engine={has:id=>retained.has(id),drop:id=>retained.delete(id),whenDigestsSettled:()=>digestGate,async fetch(d,_peers,_signal,_progress,lease){const bytes=f.cache.get(d.infoHash)?.bytes;if(d.infoHash===old.manifest.infoHash){oldLease=lease;assert(lease.put(0,bytes));oldEntered=true;await oldGate;oldError=Error('piece hash mismatch');throw oldError}newCalls++;assert(bytes);assert.equal(hash('sha256',bytes),d.sha256);assert.equal(lease.get(0),undefined);retained.add(d.infoHash);return bytes.slice()}};
 let viewer;receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine,current:()=>true,peers:()=>['peer'],send:()=>true,canForward:()=>false,changed:()=>viewer?.observe()});for(const card of [fresh,old]){receiver.receive('peer',JSON.stringify(card));receiver.receive('peer',JSON.stringify({type:'clip-have',clipIds:[card.clipId]}))}
 const policy=new AdaptiveDeliveryPolicy();policy.setLiveAudio({required:true,atMs:t,bufferSeconds:3,stalled:false});class V extends EventTarget{classList={add(){},remove(){}};pause(){}load(){}getAttribute(){return null}removeAttribute(){}};const calls=[],statuses=[];
 viewer=createClipViewer({cards:()=>receiver.list(),has:id=>receiver.has(id),available:id=>receiver.available(id),busy:()=>receiver.busy,download:(id,s,p)=>{calls.push(id);return receiver.download(id,s,p)},current:()=>true,delivery:()=>policy,now:()=>Date.now(),monotonic:()=>t,video:new V(),status:x=>statuses.push(x),transfer:()=>{},changed:()=>{},beforeAutomaticPlay:()=>false});
 try{viewer.start('highlights');while(!oldEntered)await new Promise(r=>setTimeout(r,1));assert.deepEqual(calls,[old.clipId]);t=2000;policy.setLiveAudio({required:true,atMs:t,bufferSeconds:3,stalled:false});viewer.focus(fresh.clipId,undefined,true);assert.equal(oldLease.get(0),undefined,'old partial lease is fenced');releaseOld();await new Promise(r=>setTimeout(r,10));assert(oldError);assert.equal(newCalls,0,'digest owner must drain before new arena');assert.equal(receiver.has(old.clipId),false);assert.equal(statuses.includes('Playing clip.'),false);releaseDigest();for(let i=0;i<100&&!receiver.has(fresh.clipId);i++)await new Promise(r=>setTimeout(r,1));assert(receiver.has(fresh.clipId));assert.deepEqual(calls,[old.clipId,fresh.clipId]);assert.equal(receiver.has(old.clipId),false);assert.equal(oldLease.get(0),undefined);assert.equal(policy.snapshot(t).usedBytes,old.totalBytes+old.manifest.lengthBytes+fresh.totalBytes+fresh.manifest.lengthBytes)}finally{releaseOld();releaseDigest();viewer.stop();receiver.clear();f.room.clear()}
});


test('automatic timeout and manual stall retain verified pieces only when the engine classifies cancellation',async()=>{
 for(const [markTimeout,classified] of [[markAutomaticClipTimeout,true],[markAutomaticClipTimeout,false],[markManualClipStall,true],[markManualClipStall,false]]){const f=await fixture(),receiver=createClipRoom(),requested=[];let interrupted=false;const ac=new AbortController();
  const engine={has:()=>true,drop(){},async fetch(d,_peers,signal,_progress,lease){const original=f.cache.get(d.infoHash).bytes;let bytes=lease.get(0);if(!bytes){requested.push(d.infoHash);bytes=original.slice();assert(lease.put(0,bytes))}if(d.kind==='media'&&!interrupted){interrupted=true;assert(markTimeout(signal));ac.abort();const e=new DOMException('timeout','AbortError');if(classified)markClipResumableError(e);throw e}return bytes.slice()}};
  receiver.attach({roomId:'room',sourceKey:f.card.sourceKey,engine,current:()=>true,peers:()=>['peer'],send:()=>true,canForward:()=>true,changed(){}});receiver.receive('peer',JSON.stringify(f.card));receiver.receive('peer',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}));
  try{await assert.rejects(receiver.download(f.card.clipId,ac.signal));assert.equal(receiver.canResume(f.card.clipId),classified);assert.equal(receiver.canServeHash(f.card.manifest.infoHash),false);const before=requested.length;const result=await receiver.download(f.card.clipId,new AbortController().signal);assert.deepEqual(result.map(x=>[...x]),[[1,2],[3,4,5]]);assert.equal(requested.length===before,classified)}finally{receiver.clear();f.room.clear()}
 }
});

test('timeout retry waits for late integrity failure and old lease cannot clear a later clip',async()=>{
 const f=await fixture(),receiver=createClipRoom();let releaseDrain,oldLease,calls=0;const drain=new Promise(resolve=>{releaseDrain=resolve});
 const part=(kind,sequence,bytes)=>({kind,track:'muxed',sequence,mediaStartMs:0,durationMs:sequence?2000:0,mime:'video/mp4; codecs="avc1.42E01E, mp4a.40.2"',codecConfigId:'test',bytes:Uint8Array.from(bytes)});
 const next=await f.room.publish('next',[part('init',0,[7,8]),part('media',1,[9,10,11])],2000,new AbortController().signal),ac=new AbortController();
 const engine={has:()=>true,drop(){},whenDigestsSettled:()=>drain,async fetch(d,_p,signal,_cb,lease){calls++;const bytes=f.cache.get(d.infoHash).bytes;if(!oldLease){oldLease=lease;assert(lease.put(0,bytes));assert(markAutomaticClipTimeout(signal));ac.abort();const error=new DOMException('timeout','AbortError');markClipResumableError(error);throw error}return bytes.slice()}};
 receiver.attach({roomId:'room',sourceKey:f.card.sourceKey,engine,current:()=>true,peers:()=>['peer'],send:()=>true,canForward:()=>false,changed(){}});for(const card of [f.card,next]){receiver.receive('peer',JSON.stringify(card));receiver.receive('peer',JSON.stringify({type:'clip-have',clipIds:[card.clipId]}))}
 try{await assert.rejects(receiver.download(f.card.clipId,ac.signal));assert(receiver.canResume(f.card.clipId));const retry=receiver.download(next.clipId,new AbortController().signal);await new Promise(r=>setTimeout(r,10));assert.equal(calls,1,'replacement must wait for digest drain');oldLease.invalidate();assert.equal(receiver.canResume(f.card.clipId),false);releaseDrain();const output=await retry;assert.deepEqual(output.map(x=>[...x]),[[7,8],[9,10,11]]);assert(receiver.has(next.clipId));oldLease.invalidate();assert(receiver.has(next.clipId),'old lease cannot invalidate later committed clip');}finally{releaseDrain();receiver.clear();f.room.clear()}
});

async function preparationAtPictureHold(t){
 const f=await fixture(),receiver=createClipRoom(),requested=[];
 const label=d=>d.infoHash===f.card.manifest.infoHash?'manifest':d.kind;
 const held=Promise.withResolvers(),headroom=Promise.withResolvers(),settled=Promise.withResolvers();
 const starts=[],signals=[];
 let viewer,operation,pressure=false,automatic=true;
 const engine={has:()=>true,drop(){},async fetch(d,_peers,signal,_progress,lease){
  let bytes=lease.get(0);
  if(!bytes){
   if(d.kind==='media'){await headroom.promise;signal.throwIfAborted();}
   requested.push(label(d));
   bytes=f.cache.get(d.infoHash).bytes.slice();
   assert(lease.put(0,bytes));
  }
  return bytes;
 }};
 receiver.attach({roomId:'room',sourceKey:f.card.sourceKey,engine,current:()=>true,peers:()=>['peer'],
  send:()=>true,canForward:()=>false,changed:()=>viewer?.observe()});
 receiver.receive('peer',JSON.stringify(f.card));
 receiver.receive('peer',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}));
 viewer=createClipViewer({cards:()=>receiver.list(),has:id=>receiver.has(id),available:id=>receiver.available(id),
  canResume:id=>receiver.canResume(id),busy:()=>receiver.busy,current:()=>true,prepareOnly:true,automatic:()=>automatic,
  video:new EventTarget(),status:message=>{if(message==='Clip ready. Press Play in the timeline.')settled.resolve();},changed(){},
  transfer(message){
   if(pressure||!message.startsWith('Piece hashes checked'))return;
   pressure=true;
   viewer.setAutomaticHeld(true,'picture');
   held.resolve();
  },
  download(id,signal,progress){
   starts.push(id);signals.push(signal);
   return operation=receiver.download(id,signal,progress);
  }});
 t.after(()=>{viewer.stop();headroom.resolve();receiver.clear();f.room.clear();});
 viewer.start('highlights');
 await held.promise;
 await new Promise(resolve=>setImmediate(resolve));
 return {f,receiver,viewer,requested,starts,signals,settled,headroom,operation,disableAutomatic(){automatic=false;viewer.recheckAutomatic();}};
}

test('automatic clip preparation keeps verified bytes when picture pressure starts between objects',{timeout:3000},async t=>{
 const {f,receiver,viewer,requested,starts,signals,settled,headroom}=await preparationAtPictureHold(t);
 assert(receiver.canResume(f.card.clipId),'verified index and init remain leased');
 assert.equal(receiver.has(f.card.clipId),false);
 assert.deepEqual(requested,['manifest','init']);
 assert.equal(signals[0].aborted,false);
 viewer.setAutomaticHeld(false,'picture');
 headroom.resolve();
 await settled.promise;
 assert(receiver.has(f.card.clipId));
 assert.deepEqual(starts,[f.card.clipId]);
 assert.deepEqual(requested,['manifest','init','media']);
});

for(const [name,cancel] of [
 ['actual live sound pressure',f=>f.viewer.setAutomaticHeld(true,'sound')],
 ['a reader changing automatic preference',f=>f.disableAutomatic()],
 ['an explicit stop',f=>f.viewer.stop()],
]){
 test(name+' still cancels admitted clip preparation during a picture hold',{timeout:3000},async t=>{
  const f=await preparationAtPictureHold(t);
  assert.equal(f.signals[0].aborted,false);
  cancel(f);
  assert.equal(f.signals[0].aborted,true);
  f.headroom.resolve();
  await assert.rejects(f.operation);
  assert.equal(f.receiver.has(f.f.card.clipId),false);
 });
}

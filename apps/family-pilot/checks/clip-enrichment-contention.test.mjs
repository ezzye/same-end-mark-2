import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {build} from 'esbuild';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const built=await build({stdin:{contents:"export {createClipRoom} from './src/clip-room';export {createClipEnrichmentReader} from './src/clip-enrichment-reader';export {createSourceIdentity} from './src/authority';export {buildObjectInfo} from './src/object-integrity';",resolveDir:process.cwd(),sourcefile:'contention-test.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'controlled-disk',setup(b){
 b.onResolve({filter:/^\.\/clip-disk$/},()=>({path:'disk',namespace:'test-disk'}));
 b.onLoad({filter:/.*/,namespace:'test-disk'},()=>({contents:'export const createClipDisk=()=>globalThis.__contentionDisk',loader:'js'}));
}}]});
const {createClipRoom,createClipEnrichmentReader,createSourceIdentity,buildObjectInfo}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
const hex=b=>Buffer.from(b).toString('hex'),hash=async(alg,b)=>hex(await crypto.subtle.digest(alg,b));
function engine(){const cache=new Map();return {cache,async put(input){const bytes=input.bytes.slice(),{info}=await buildObjectInfo(bytes);const d={kind:input.kind,track:input.track,sequence:input.sequence,mediaStartMs:input.mediaStartMs,durationMs:input.durationMs,mime:input.mime,codecConfigId:input.codecConfigId,lengthBytes:bytes.length,infoHash:await hash('SHA-1',info),sha256:await hash('SHA-256',bytes)};cache.set(d.infoHash,bytes);return d},has:id=>cache.has(id),drop:id=>cache.delete(id)}}
const input=(kind,sequence,bytes)=>({kind,track:'muxed',sequence,mediaStartMs:0,durationMs:kind==='init'?0:2000,mime:'video/mp4; codecs="avc1.42E01E"',codecConfigId:'test',bytes:Uint8Array.from(bytes)});
async function setup(){
 const gate=deferred(),entered=deferred(),items=new Map();let held=true,reads=0,activeReads=0,maxReads=0,corrupt=false,onChanged=()=>{};const queuedReads=[];
 const disk={enabled:false,pinnedIds:()=>[],forget:()=>true,expire(){},rebind(){},async enable(){this.enabled=true;return []},async save(card,parts){items.set(card.clipId,parts);return 'write'},async authorize(){return true},has:id=>items.has(id),hasHash:hash=>[...items.values()].some(parts=>parts.some(p=>p.descriptor.infoHash===hash)),hashes:()=>[],get bytes(){return 0},close(){},async clear(){items.clear()},async discard(){},async discardById(){},
  async readClip(id){reads++;activeReads++;maxReads=Math.max(maxReads,activeReads);try{if(held){held=false;entered.resolve();await gate.promise}else if(queuedReads.length)await queuedReads.shift().promise;return items.get(id).slice(1).map(p=>p.bytes.slice())}finally{activeReads--}},
  async load(hash){for(const parts of items.values()){const item=parts.find(p=>p.descriptor.infoHash===hash);if(item)return {...item,bytes:corrupt?Uint8Array.of(9):item.bytes.slice()}}}};
 globalThis.__contentionDisk=disk;const identity=await createSourceIdentity(),e=engine(),room=createClipRoom();
 const context={roomId:'room',sourceKey:identity.publicKey,engine:e,privateKey:identity.privateKey,current:()=>true,peers:()=>[],send:()=>true,changed(){onChanged()},canForward:()=>true};
 room.attach(context);await room.enableStorage();const card=await room.publish('clip',[input('init',0,[1,2]),input('media',1,[3,4,5])],2000,new AbortController().signal);
 return {room,card,context,gate,entered,get reads(){return reads},get maxReads(){return maxReads},set corrupt(value){corrupt=value},set onChanged(fn){onChanged=fn},queueRead(gate){queuedReads.push(gate)}};
}

test('playback disk read and coalesced enrichment serialize, then verified audio input succeeds',async()=>{
 const h=await setup(),controller=new AbortController(),playback=h.room.download(h.card.clipId,controller.signal);await h.entered.promise;
 const reader=createClipEnrichmentReader((id,signal)=>h.room.audioInput(id,signal),()=>h.card.signature);
 const first=reader.read(h.card.clipId,new AbortController().signal),second=reader.read(h.card.clipId,new AbortController().signal);
 await tick();assert.equal(h.reads,1);assert(h.room.busy);h.gate.resolve();
 const [video,a,b]=await Promise.all([playback,first,second]);assert.deepEqual(video.map(x=>[...x]),[[1,2],[3,4,5]]);
 assert.deepEqual(a.parts.map(x=>[...x]),[[1,2],[3,4,5]]);assert.deepEqual(b.parts.map(x=>[...x]),[[1,2],[3,4,5]]);
 assert.equal(h.reads,2);assert.equal(h.maxReads,1);assert.equal(h.room.busy,false);reader.clear();h.room.clear();
});

test('waiting enrichment aborts promptly without cancelling the active playback read',async()=>{
 const h=await setup(),playback=h.room.download(h.card.clipId,new AbortController().signal);await h.entered.promise;
 const abort=new AbortController(),waiting=h.room.audioInput(h.card.clipId,abort.signal);abort.abort();await assert.rejects(waiting,{name:'AbortError'});
 assert(h.room.busy);assert.equal(h.reads,1);h.gate.resolve();await playback;assert.equal(h.room.busy,false);h.room.clear();
});

test('room detach rejects a waiting enrichment and a late old read cannot own a replacement',async()=>{
 const h=await setup(),playback=h.room.download(h.card.clipId,new AbortController().signal);await h.entered.promise;
 const waiting=h.room.audioInput(h.card.clipId,new AbortController().signal);h.room.detach();await assert.rejects(waiting,{name:'AbortError'});
 h.room.attach(h.context);h.gate.resolve();await assert.rejects(playback,{name:'AbortError'});assert.equal(h.room.busy,false);h.room.clear();
});

test('waiting is limited to one request and thirty seconds without hiding corrupt manifests',async()=>{
 const h=await setup(),playback=h.room.download(h.card.clipId,new AbortController().signal);await h.entered.promise;
 const realSet=globalThis.setTimeout,realClear=globalThis.clearTimeout;let expire;
 try{
  globalThis.setTimeout=(fn,ms,...args)=>{if(ms>29000&&ms<=30000){expire=fn;return 987654}return realSet(fn,ms,...args)};
  globalThis.clearTimeout=id=>{if(id!==987654)realClear(id)};
  const waiting=h.room.audioInput(h.card.clipId,new AbortController().signal);
  await assert.rejects(h.room.audioInput(h.card.clipId,new AbortController().signal),/waiter limit/);
  assert.equal(typeof expire,'function');expire();await assert.rejects(waiting,/timed out/);
 }finally{globalThis.setTimeout=realSet;globalThis.clearTimeout=realClear}
 h.gate.resolve();await playback;h.corrupt=true;await assert.rejects(h.room.audioInput(h.card.clipId,new AbortController().signal),/integrity/);
 assert.equal(h.room.busy,false);h.room.clear();
});


test('repeated synchronous preemption cannot reset the total thirty-second wait',async()=>{
 const h=await setup(),first=h.room.download(h.card.clipId,new AbortController().signal);await h.entered.promise;
 const secondGate=deferred(),thirdGate=deferred();h.queueRead(secondGate);h.queueRead(thirdGate);
 const originalNow=Date.now,originalPerformance=Object.getOwnPropertyDescriptor(globalThis,'performance'),realSet=globalThis.setTimeout,realClear=globalThis.clearTimeout;
 let wall=originalNow(),mono=1000,serial=0,preemptions=0;const timers=new Map(),operations=[];
 try{
  Date.now=()=>wall;Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>mono}});
  globalThis.setTimeout=(fn,ms)=>{const id=++serial;timers.set(id,{fn,ms});return id};globalThis.clearTimeout=id=>timers.delete(id);
  h.onChanged=()=>{if(!h.room.busy&&preemptions<2){preemptions++;operations.push(h.room.download(h.card.clipId,new AbortController().signal))}};
  const waiting=h.room.audioInput(h.card.clipId,new AbortController().signal);
  assert.equal([...timers.values()][0].ms,30000);
  wall+=10000;mono+=10000;h.gate.resolve();await first;await tick();assert.equal(preemptions,1);assert.equal([...timers.values()][0].ms,20000);
  wall-=5000;mono+=10000;secondGate.resolve();await operations[0];await tick();assert.equal(preemptions,2);assert.equal([...timers.values()][0].ms,10000);
  mono+=10000;const expiry=[...timers.values()][0];expiry.fn();await assert.rejects(waiting,/timed out/);
  h.onChanged=()=>{};thirdGate.resolve();await operations[1];assert.equal(h.room.busy,false);
 }finally{
  h.onChanged=()=>{};thirdGate.resolve();Date.now=originalNow;if(originalPerformance)Object.defineProperty(globalThis,'performance',originalPerformance);
  globalThis.setTimeout=realSet;globalThis.clearTimeout=realClear;h.room.clear();
 }
});

test('synchronous playback preemption owns the room while the preceding digest drain settles',async()=>{
 const h=await setup(),digest=deferred(),secondGate=deferred();let draining=true,preemptions=0,second;
 h.context.engine.whenDigestsSettled=()=>draining?digest.promise:Promise.resolve();h.queueRead(secondGate);
 try{
  const first=h.room.download(h.card.clipId,new AbortController().signal);await h.entered.promise;
  const waiting=h.room.audioInput(h.card.clipId,new AbortController().signal);
  h.onChanged=()=>{if(!h.room.busy&&!preemptions){preemptions++;second=h.room.download(h.card.clipId,new AbortController().signal);second.catch(()=>{})}};
  h.gate.resolve();await first;await tick();assert.equal(preemptions,0);assert.equal(h.room.busy,true);assert.equal(h.reads,1);
  draining=false;digest.resolve();await tick();assert.equal(preemptions,1);assert.equal(h.reads,2);assert.equal(h.maxReads,1);secondGate.resolve();await second;
  const audio=await waiting;assert.deepEqual(audio.parts.map(x=>[...x]),[[1,2],[3,4,5]]);assert.equal(h.maxReads,1);assert.equal(h.room.busy,false);
 }finally{h.onChanged=()=>{};digest.resolve();secondGate.resolve();h.room.clear()}
});

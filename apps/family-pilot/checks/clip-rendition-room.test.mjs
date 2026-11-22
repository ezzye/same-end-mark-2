import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,webcrypto} from 'node:crypto';
import {build} from 'esbuild';
import 'fake-indexeddb/auto';
import {fixture as appFixture,defer,tick} from './clip-app-fixture.mjs';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const built=await build({stdin:{contents:`export {createClipRoom} from './src/clip-room';export {openClipStorage,collectExpiredClips} from './src/clip-storage';export {openSocialFeedDisk} from './src/social-feed-disk';export {createSourceIdentity} from './src/authority';export {buildObjectInfo} from './src/object-integrity';export {markClipResumableError} from './src/audio-safety-cancellation';export {validateClipCard} from './src/clip-contract';`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createClipRoom,openClipStorage,collectExpiredClips,openSocialFeedDisk,createSourceIdentity,buildObjectInfo,markClipResumableError,validateClipCard}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const digest=(name,b)=>createHash(name).update(b).digest('hex');
function engine(source){const cache=new Map();return {cache,async put(input){const {bytes,...rest}=input,copy=bytes.slice(),info=await buildObjectInfo(copy),d={...rest,lengthBytes:copy.length,infoHash:digest('sha1',info.info),sha256:digest('sha256',copy)};cache.set(d.infoHash,copy);return d},has:id=>cache.has(id),drop:id=>cache.delete(id),async fetch(d,_peers,_signal,_progress,lease){const bytes=source?.cache.get(d.infoHash);if(!bytes)throw Error('missing source');lease?.put(0,bytes);cache.set(d.infoHash,bytes.slice());return bytes.slice()}}}
const item=(kind,sequence,bytes)=>({kind,track:'muxed',sequence,mediaStartMs:0,durationMs:sequence?2000:0,mime:'video/mp4; codecs="avc1.42E01E"',codecConfigId:'test',bytes});
const items=n=>[item('init',0,Uint8Array.of(1,2)),item('media',1,new Uint8Array(n).fill(3))];
async function fixture(maxExpiresAtMs,originalMediaBytes=10000){
 const identity=await createSourceIdentity(),host=createClipRoom(),hostEngine=engine(),sent=[];let peers=['old','new'],protectedIds=[],preferredIds=[];
 host.attach({roomId:'room',maxExpiresAtMs,sourceKey:identity.publicKey,privateKey:identity.privateKey,engine:hostEngine,current:()=>true,peers:()=>peers,send:(id,raw)=>{sent.push([id,JSON.parse(raw)]);return true},canForward:()=>true,protectedClipIds:()=>protectedIds,preferredClipIds:()=>preferredIds,changed(){}});
 const parent=await host.publish('Moment',items(originalMediaBytes),2000,new AbortController().signal);
 return {identity,host,hostEngine,parent,sent,setPeers(value){peers=value},protect(value){protectedIds=value},prefer(value){preferredIds=value}};
}
const hello=(room,id)=>{room.ready(id);room.receive(id,JSON.stringify({type:'clip-rendition-hello'}));room.receive(id,JSON.stringify({type:'clip-rendition-ack'}))};

test('withdrawing a page video fences its queued offers, directory and objects while preserving common bytes',async()=>{
 const identity=await createSourceIdentity(),host=createClipRoom(),hostEngine=engine(),removed=new Set();
 const signal=new AbortController().signal;
 host.attach({roomId:'room',sourceKey:identity.publicKey,privateKey:identity.privateKey,engine:hostEngine,
  current:()=>true,peers:()=>['viewer'],send:()=>true,canForward:()=>true,changed(){},canOfferPost:id=>!removed.has(id)});
 try{
  const first=await host.publish('First',items(2048),2000,signal),second=await host.publish('Second',items(2048),2000,signal);
  const common=host.debugSnapshot().cards.find(row=>row.clipId===first.clipId).memory.descriptors[1].infoHash;
  const inventory=JSON.stringify({type:'clip-have',clipIds:[first.clipId]});
  assert.equal(host.canSend('viewer',inventory),true);
  assert.equal(await host.authorizeObject(first.manifest.infoHash),true);
  removed.add(first.clipId);
  assert.equal(host.canSend('viewer',JSON.stringify(first)),false);
  assert.equal(host.canSend('viewer',inventory),false);
  assert.deepEqual(host.directoryEntries().map(entry=>entry.card.clipId),[second.clipId]);
  assert.equal(host.canServeHash(first.manifest.infoHash),false);
  assert.equal(await host.authorizeObject(first.manifest.infoHash),false);
  assert.equal(await host.loadObject(first.manifest.infoHash),undefined);
  assert.equal(await host.authorizeObject(common),true);
  removed.add(second.clipId);
  assert.equal(await host.authorizeObject(common),false);
 }finally{host.clear();}
});

test('hidden signed child shares storage and sends only to capability peers',async()=>{
 const f=await fixture();try{
  f.host.ready('old');f.host.ready('old');assert.equal(f.sent.filter(([id,m])=>id==='old'&&m.type==='clip-rendition-hello').length,1);
  hello(f.host,'new');const before=f.host.used,child=await f.host.publishRendition(f.parent,items(200),2000,new AbortController().signal);
  assert.deepEqual(f.host.list().map(c=>c.clipId),[f.parent.clipId]);assert(f.host.used>before);assert.equal(f.host.has(child.child.clipId),true);
  assert.deepEqual(f.host.clipAssociations(child.child.manifest.infoHash).map(c=>c.clipId),[f.parent.clipId]);
  assert.equal(f.host.representation(f.parent.clipId,true).clipId,f.parent.clipId,'local original is free');
  assert(f.host.representationCurrent(f.parent.clipId,child.child));assert(!f.host.representationCurrent(f.parent.clipId,{...child.child,caption:'other'}));
  assert.equal(f.sent.some(([id,m])=>id==='old'&&m.type==='clip-rendition-card'),false);assert(f.sent.some(([id,m])=>id==='new'&&m.type==='clip-rendition-card'));
  assert.equal(f.sent.some(([,m])=>m.type==='clip-card'&&m.clipId===child.child.clipId),false);
  const actual=await f.host.audioInput(f.parent.clipId,new AbortController().signal),original=actual.manifestBytes.slice();actual.manifestBytes[0]^=1;const again=await f.host.audioInput(f.parent.clipId,new AbortController().signal);assert.deepEqual(again.manifestBytes,original);
  await assert.rejects(f.host.publishRendition(f.parent,items(201),2000,new AbortController().signal));
 }finally{f.host.clear()}
});

test('receiver validates parent-bound envelope and retrieves exact child without exposing a second card',async()=>{
 const f=await fixture(),receiver=createClipRoom(),e=engine(f.hostEngine);try{
  hello(f.host,'new');const envelope=await f.host.publishRendition(f.parent,items(200),2000,new AbortController().signal);
  receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>['host'],send:()=>true,canForward:()=>true,changed(){}});hello(receiver,'host');
  receiver.receive('host',JSON.stringify(envelope));assert.equal(receiver.representation(f.parent.clipId,true),undefined,'orphan dropped');
  receiver.receive('host',JSON.stringify(f.parent));receiver.receive('host',JSON.stringify({...envelope,parentSignature:'A'.repeat(86)}));
  receiver.receive('host',JSON.stringify({type:'clip-rendition-have',clipIds:[envelope.child.clipId]}));assert.equal(receiver.available(envelope.child.clipId),0);
  receiver.receive('host',JSON.stringify(envelope));receiver.receive('host',JSON.stringify({type:'clip-rendition-have',clipIds:[envelope.child.clipId]}));
  assert.equal(receiver.representation(f.parent.clipId,true).clipId,envelope.child.clipId);assert.equal(receiver.available(envelope.child.clipId),1);
  const parts=await receiver.download(envelope.child.clipId,new AbortController().signal);assert.equal(parts[1].length,200);assert.equal(receiver.list().length,1);assert.equal(receiver.has(envelope.child.clipId),true);
  assert.equal(receiver.has(f.parent.clipId),false);assert.equal(receiver.hasPlayable(f.parent.clipId),true);const view=receiver.debugSnapshot();assert.equal(view.totalCards,1);assert.equal(view.renditionCount,1);assert.equal(view.totalAssets,2);assert.equal(view.renditions[0].clipId,envelope.child.clipId);assert.equal(view.renditions[0].local,true);assert(view.storedBytes<=32*1024*1024);assert.equal('signature' in view.renditions[0],false);
  parts[1][0]^=1;assert.equal((await receiver.download(envelope.child.clipId,new AbortController().signal))[1][0],3,'returned child is a copy');
 }finally{receiver.clear();f.host.clear()}
});

test('original resumable progress remains selected after the smaller child appears',async()=>{
 const f=await fixture(),receiver=createClipRoom(),e=engine(f.hostEngine);let fail=true;
 try{
  hello(f.host,'new');const envelope=await f.host.publishRendition(f.parent,items(200),2000,new AbortController().signal);
  const fetch=e.fetch;e.fetch=async(d,peers,signal,progress,lease)=>{const data=await fetch(d,peers,signal,progress,lease);if(d.kind==='media'&&fail){fail=false;const error=Error('hold');markClipResumableError(error);throw error}return data};
  receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>['host'],send:()=>true,canForward:()=>true,changed(){}});hello(receiver,'host');
  receiver.receive('host',JSON.stringify(f.parent));receiver.receive('host',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));await assert.rejects(receiver.download(f.parent.clipId,new AbortController().signal));assert(receiver.canResume(f.parent.clipId));
  receiver.receive('host',JSON.stringify(envelope));receiver.receive('host',JSON.stringify({type:'clip-rendition-have',clipIds:[envelope.child.clipId]}));
  assert.equal(receiver.representation(f.parent.clipId,true).clipId,f.parent.clipId);receiver.retainResumeFor(envelope.child.clipId);assert(receiver.canResume(f.parent.clipId));
  await receiver.download(f.parent.clipId,new AbortController().signal);assert.equal(receiver.has(f.parent.clipId),true);
 }finally{receiver.clear();f.host.clear()}
});

test('a departed partial holder does not hide a reachable alternate and can resume on reconnect',async()=>{
 for(const partialIsParent of [true,false]){
  const f=await fixture(),receiver=createClipRoom(),e=engine(f.hostEngine);let peers=['partial','alternate'],fail=true,resumedPiece=false;
  try{
   const envelope=await f.host.publishRendition(f.parent,items(200),2000,new AbortController().signal);
   const partial=partialIsParent?f.parent:envelope.child,alternate=partialIsParent?envelope.child:f.parent;
   const fetch=e.fetch;e.fetch=async(d,ids,signal,progress,lease)=>{if(d.kind==='media'&&!fail&&lease?.get(0))resumedPiece=true;const data=await fetch(d,ids,signal,progress,lease);if(d.kind==='media'&&fail){fail=false;const error=Error('hold');markClipResumableError(error);throw error}return data};
   receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>peers,send:()=>true,canForward:()=>true,changed(){}});
   hello(receiver,'partial');hello(receiver,'alternate');receiver.receive('partial',JSON.stringify(f.parent));receiver.receive('partial',JSON.stringify(envelope));
   const have=(peer,card)=>receiver.receive(peer,JSON.stringify({type:card===f.parent?'clip-have':'clip-rendition-have',clipIds:[card.clipId]}));
   have('partial',partial);await assert.rejects(receiver.download(partial.clipId,new AbortController().signal));assert(receiver.canResumeAsset(partial.clipId));
   have('alternate',alternate);assert.equal(receiver.representation(f.parent.clipId,false).clipId,partial.clipId,'healthy partial keeps its preference');
   peers=['alternate'];receiver.forgetPeer('partial');assert.equal(receiver.available(partial.clipId),0);
   assert.equal(receiver.representation(f.parent.clipId,false).clipId,alternate.clipId,'reachable alternate wins after holder leaves');
   assert(receiver.canResumeAsset(partial.clipId),'selection preserves resumable bytes');
   peers=[];receiver.forgetPeer('alternate');assert.equal(receiver.representation(f.parent.clipId,false).clipId,partial.clipId,'retain partial when neither is offered');
   peers=['partial'];hello(receiver,'partial');assert.equal(receiver.available(partial.clipId),0,'reconnect requires a fresh offer');have('partial',partial);
   assert.equal(receiver.representation(f.parent.clipId,false).clipId,partial.clipId);await receiver.download(partial.clipId,new AbortController().signal);
   assert(receiver.has(partial.clipId));assert(resumedPiece,'reconnected transfer reused retained media bytes');
  }finally{receiver.clear();f.host.clear()}
 }
});

test('a complete local alternate is selected over an unavailable partial',async()=>{
 for(const partialIsParent of [true,false]){
  const f=await fixture(),receiver=createClipRoom(),e=engine(f.hostEngine);let peers=['host'],fail=false;
  try{
   const envelope=await f.host.publishRendition(f.parent,items(200),2000,new AbortController().signal);
   const partial=partialIsParent?f.parent:envelope.child,local=partialIsParent?envelope.child:f.parent;
   const fetch=e.fetch;e.fetch=async(d,ids,signal,progress,lease)=>{const data=await fetch(d,ids,signal,progress,lease);if(d.kind==='media'&&fail){fail=false;const error=Error('hold');markClipResumableError(error);throw error}return data};
   receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>peers,send:()=>true,canForward:()=>true,changed(){}});hello(receiver,'host');
   receiver.receive('host',JSON.stringify(f.parent));receiver.receive('host',JSON.stringify(envelope));
   for(const card of [partial,local])receiver.receive('host',JSON.stringify({type:card===f.parent?'clip-have':'clip-rendition-have',clipIds:[card.clipId]}));
   await receiver.download(local.clipId,new AbortController().signal);fail=true;await assert.rejects(receiver.download(partial.clipId,new AbortController().signal));
   peers=[];receiver.forgetPeer('host');assert(receiver.canResumeAsset(partial.clipId));assert(receiver.has(local.clipId));
   assert.equal(receiver.representation(f.parent.clipId,false).clipId,local.clipId);assert(receiver.canResumeAsset(partial.clipId));
   assert.equal((await receiver.download(local.clipId,new AbortController().signal,undefined,true))[1].length,local.totalBytes-2);
  }finally{receiver.clear();f.host.clear()}
 }
});

test('reachable alternate completes after a partial holder leaves',async()=>{
 for(const partialIsParent of [true,false]){
  const f=await fixture(),receiver=createClipRoom(),e=engine(f.hostEngine);let peers=['old','new'],fail=true;
  try{
   const envelope=await f.host.publishRendition(f.parent,items(200),2000,new AbortController().signal),partial=partialIsParent?f.parent:envelope.child,alternate=partialIsParent?envelope.child:f.parent;
   const fetch=e.fetch;e.fetch=async(d,ids,signal,progress,lease)=>{const data=await fetch(d,ids,signal,progress,lease);if(d.kind==='media'&&fail){fail=false;const error=Error('hold');markClipResumableError(error);throw error}return data};
   receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>peers,send:()=>true,canForward:()=>true,changed(){}});hello(receiver,'old');hello(receiver,'new');
   receiver.receive('old',JSON.stringify(f.parent));receiver.receive('old',JSON.stringify(envelope));
   for(const [peer,card] of [['old',partial],['new',alternate]])receiver.receive(peer,JSON.stringify({type:card===f.parent?'clip-have':'clip-rendition-have',clipIds:[card.clipId]}));
   await assert.rejects(receiver.download(partial.clipId,new AbortController().signal));peers=['new'];receiver.forgetPeer('old');
   const selected=receiver.representation(f.parent.clipId,false);assert.equal(selected.clipId,alternate.clipId);assert(receiver.canResumeAsset(partial.clipId));
   const bytes=await receiver.download(selected.clipId,new AbortController().signal);assert.equal(bytes[1].length,alternate.totalBytes-2);assert(receiver.has(alternate.clipId));
  }finally{receiver.clear();f.host.clear()}
 }
});

test('selection changes do not take ownership from an in-flight transfer',async()=>{
 const f=await fixture(),receiver=createClipRoom(),e=engine(f.hostEngine);let peers=['partial','alternate'],release,started;
 const gate=new Promise(r=>{release=r}),seen=new Promise(r=>{started=r});
 try{
  const envelope=await f.host.publishRendition(f.parent,items(200),2000,new AbortController().signal);
  const fetch=e.fetch;e.fetch=async(d,ids,signal,progress,lease)=>{const data=await fetch(d,ids,signal,progress,lease);if(d.kind==='media'){started();await gate}return data};
  receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>peers,send:()=>true,canForward:()=>true,changed(){}});hello(receiver,'partial');hello(receiver,'alternate');
  receiver.receive('partial',JSON.stringify(f.parent));receiver.receive('partial',JSON.stringify(envelope));
  receiver.receive('partial',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));receiver.receive('alternate',JSON.stringify({type:'clip-rendition-have',clipIds:[envelope.child.clipId]}));
  const operation=receiver.download(f.parent.clipId,new AbortController().signal);await seen;
  peers=['alternate'];receiver.forgetPeer('partial');assert.equal(receiver.representation(f.parent.clipId,false).clipId,envelope.child.clipId);
  assert.equal(receiver.busy,true);assert(receiver.canResumeAsset(f.parent.clipId));release();
  const result=await operation;assert.equal(result[1].length,10000);assert(receiver.has(f.parent.clipId));assert.equal(receiver.busy,false);
 }finally{release();receiver.clear();f.host.clear()}
});

test('exact local representation lookup requires the requested complete signed copy',async()=>{
 const f=await fixture(),receiver=createClipRoom(),e=engine(f.hostEngine);
 try{
  const envelope=await f.host.publishRendition(f.parent,items(200),2000,new AbortController().signal),child=envelope.child;
  receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>['host'],send:()=>true,canForward:()=>true,changed(){}});hello(receiver,'host');
  receiver.receive('host',JSON.stringify(f.parent));receiver.receive('host',JSON.stringify(envelope));
  for(const card of [f.parent,child])receiver.receive('host',JSON.stringify({type:card===f.parent?'clip-have':'clip-rendition-have',clipIds:[card.clipId]}));
  await receiver.download(f.parent.clipId,new AbortController().signal);
  assert.equal(receiver.localRepresentationByHash(f.parent.clipId,child.manifest.sha256),undefined,'another complete copy cannot satisfy this hash');
  await receiver.download(child.clipId,new AbortController().signal);
  assert.equal(receiver.localRepresentationByHash(f.parent.clipId,f.parent.manifest.sha256)?.clipId,f.parent.clipId);
  assert.equal(receiver.localRepresentationByHash(f.parent.clipId,child.manifest.sha256)?.clipId,child.clipId);
  assert.equal(receiver.localRepresentationByHash(f.parent.clipId,'missing'),undefined);
  receiver.detach();assert.equal(receiver.localRepresentationByHash(f.parent.clipId,child.manifest.sha256)?.clipId,child.clipId,'local lookup also works offline');
 }finally{receiver.clear();f.host.clear()}
});

test('reopening chooses the offered video with less left to download when the original is nearly saved',async()=>{
 const f=await fixture(), receiver=createClipRoom();
 const envelope=await f.host.publishRendition(f.parent,items(200),2000,new AbortController().signal),child=envelope.child;
 const store=await openSocialFeedDisk('room',f.identity.publicKey);
 try{
  await store.savePost({version:'same-end-local-post/1',parent:f.parent,rendition:envelope,stills:[],captureSession:null,sourceOrder:null,eventTime:null,receivedAtMs:Date.now()});
  const manifestBytes=f.hostEngine.cache.get(f.parent.manifest.infoHash);
  const manifest=JSON.parse(new TextDecoder().decode(manifestBytes));
  // The manifest and media were committed before the first page closed. Only init is missing.
  for(const descriptor of [f.parent.manifest,manifest.objects[1]]){
   await store.savePiece(f.parent.clipId,JSON.stringify(f.parent),descriptor,0,f.hostEngine.cache.get(descriptor.infoHash),f.parent.expiresAtMs);
  }
  store.close();
  receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:engine(f.hostEngine),current:()=>true,peers:()=>['host'],send:()=>true,canForward:()=>false,changed(){}});
  await receiver.enableStorage();hello(receiver,'host');
  receiver.receive('host',JSON.stringify({type:'clip-rendition-have',clipIds:[child.clipId]}));
  assert.equal(receiver.representation(f.parent.clipId,true)?.clipId,child.clipId,'only the smaller version is offered');
  receiver.receive('host',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));
  assert.equal(receiver.representation(f.parent.clipId,true)?.clipId,f.parent.clipId,'two bytes of init cost less than a new smaller video');
  assert.equal(receiver.hasPlayable(f.parent.clipId),false,'partial copies are never announced as playable');
 }finally{store.close();await receiver.deleteStorage('room',f.identity.publicKey);receiver.clear();f.host.clear()}
});

test('optional child is evicted before a visible parent and expires with its parent',async()=>{
 const f=await fixture();try{
  const envelope=await f.host.publishRendition(f.parent,items(200),2000,new AbortController().signal);
  for(let i=0;i<63;i++)await f.host.publish('Moment '+i,items(10+i),2000,new AbortController().signal);
  assert.equal(f.host.list().length,64);assert.equal(f.host.has(envelope.child.clipId),false);assert(f.host.list().some(x=>x.clipId===f.parent.clipId));
 }finally{f.host.clear()}
 const g=await fixture(),clock=Date.now;try{const envelope=await g.host.publishRendition(g.parent,items(200),2000,new AbortController().signal);Date.now=()=>g.parent.expiresAtMs;assert.equal(g.host.has(envelope.child.clipId),false);assert.equal(g.host.list().length,0)}finally{Date.now=clock;g.host.clear()}
});

test('at the metadata cap a routine family is evicted before a preferred parent’s small rendition',async()=>{
 const f=await fixture();try{
  const child=await f.host.publishRendition(f.parent,items(200),2000,new AbortController().signal);f.prefer([f.parent.clipId]);
  const routine=[];for(let i=0;i<62;i++)routine.push(await f.host.publish('Routine '+i,items(50+i),2000,new AbortController().signal));
  assert.equal(f.host.list().length,63);assert.equal(f.host.debugSnapshot().totalAssets,64);assert(f.host.has(child.child.clipId));
  const incoming=await f.host.publish('New moment',items(150),2000,new AbortController().signal);
  const ids=f.host.list().map(card=>card.clipId);
  assert.equal(ids.length,63);assert(ids.includes(f.parent.clipId));assert(ids.includes(incoming.clipId));assert(!ids.includes(routine[0].clipId));
  assert(f.host.has(child.child.clipId));assert.equal(f.host.debugSnapshot().totalAssets,64);
 }finally{f.host.clear()}
});

test('cancelled generation cannot commit late rendition objects',async()=>{
 const f=await fixture();try{
  let release,started;const gate=new Promise(r=>{release=r}),seen=new Promise(r=>{started=r}),put=f.hostEngine.put;let held=false;
  f.hostEngine.put=async item=>{const result=await put(item);if(!held){held=true;started();await gate}return result};
  const controller=new AbortController(),pending=f.host.publishRendition(f.parent,items(200),2000,controller.signal);await seen;controller.abort();release();
  await assert.rejects(pending);assert.deepEqual(f.host.list().map(c=>c.clipId),[f.parent.clipId]);assert.equal(f.host.representation(f.parent.clipId,true).clipId,f.parent.clipId);
 }finally{f.host.clear()}
});


test('active parent protects its hidden child from optional capacity eviction',async()=>{
 const f=await fixture();try{
  const envelope=await f.host.publishRendition(f.parent,items(200),2000,new AbortController().signal);f.protect([f.parent.clipId]);
  for(let i=0;i<63;i++)await f.host.publish('Other '+i,items(50+i),2000,new AbortController().signal);
  assert.equal(f.host.has(envelope.child.clipId),true);assert(f.host.list().some(x=>x.clipId===f.parent.clipId));assert.equal(f.host.list().length,63);
 }finally{f.host.clear()}
});

test('oversized optional asset is refused without changing its parent or retained ledger',async()=>{
 const f=await fixture();try{
  const before=f.host.used;await assert.rejects(f.host.publishRendition(f.parent,items(2*1024*1024),2000,new AbortController().signal));
  assert.equal(f.host.used,before);assert.equal(f.host.list().length,1);assert.equal(f.host.has(f.parent.clipId),true);
 }finally{f.host.clear()}
});

// Drive only the paced announcement timers; no wall-clock sleep is needed.
async function withAnnouncementTimers(run){
 const original=globalThis.setTimeout,queue=[];
 globalThis.setTimeout=(fn)=>{queue.push(fn);return queue.length};
 const step=async()=>{const fn=queue.shift();if(fn)fn();await Promise.resolve();await Promise.resolve()};
 try{return await run({queue,step})}finally{globalThis.setTimeout=original}
}

test('newest parent and its child are advertised together before older parents in a full room',async()=>{
 const f=await fixture(),realNow=Date.now;let time=realNow();f.setPeers([]);
 try{
  let newest=f.parent;for(let i=0;i<62;i++){time++;Date.now=()=>time;newest=await f.host.publish('Later '+i,items(10000+i),2000,new AbortController().signal)}
  time++;Date.now=()=>time;const child=await f.host.publishRendition(newest,items(200),2000,new AbortController().signal);Date.now=realNow;
  assert.equal(f.host.list().length,63);f.setPeers(['new','old']);f.sent.length=0;
  await withAnnouncementTimers(async({queue,step})=>{
   f.host.ready('old');f.host.ready('new');f.host.receive('new',JSON.stringify({type:'clip-hello'}));
   // Advance 19 existing 250 ms history steps: the ack arrives at virtual 4750 ms.
   let elapsedMs=0;for(let i=0;i<19;i++){assert(queue.length);await step();elapsedMs+=250}
   assert(elapsedMs<5000,'ack is still inside the five-second grace');
   assert.equal(f.sent.some(([id,m])=>id==='new'&&m.type==='clip-rendition-have'),false);
   const beforeAck=f.sent.length;f.host.receive('new',JSON.stringify({type:'clip-rendition-ack'}));
   const immediate=f.sent.slice(beforeAck).filter(([id,m])=>id==='new'&&['clip-card','clip-rendition-card','clip-rendition-have'].includes(m.type)).map(([,m])=>m);
   assert.deepEqual(immediate.map(m=>m.type),['clip-card','clip-rendition-card','clip-rendition-have']);assert(elapsedMs<5000,'child-have is sent before the grace expires');
   assert.equal(immediate[0].clipId,newest.clipId);assert.equal(immediate[1].child.clipId,child.child.clipId);assert.deepEqual(immediate[2].clipIds,[child.child.clipId]);
   const originalHave=f.sent.slice(beforeAck).find(([id,m])=>id==='new'&&m.type==='clip-have');
   assert.deepEqual(originalHave?.[1].clipIds,[newest.clipId],'the held original is offered before the first pacing step too');
   assert.equal(f.sent.some(([id,m])=>id==='old'&&m.type==='clip-rendition-card'),false);
   assert.equal(f.sent.filter(([id,m])=>id==='old'&&m.type==='clip-rendition-hello').length,1);
   f.host.clear();
  });
 }finally{Date.now=realNow;f.host.clear()}
});

test('a returning viewer offers a saved H.264 rendition during catch-up with the host absent',async()=>{
 const f=await fixture(),returning=createClipRoom(),holder=createClipRoom(),fresh=createClipRoom();
 const signal=new AbortController().signal;
 const context={roomId:'room',sourceKey:f.identity.publicKey,current:()=>true,canForward:()=>true,changed(){}};
 const sent=[];
 try{
  const older=f.parent;
  const parent=await f.host.publish('Latest moment',items(4000),2000,signal);
  assert(parent.issuedAtMs>=older.issuedAtMs);
  const envelope=await f.host.publishRendition(parent,items(200),2000,signal,()=>true,
   {name:'tiny',width:320,height:180,frameRate:15,codec:'avc1'});
  const child=envelope.child;
  returning.attach({...context,engine:engine(f.hostEngine),peers:()=>['host'],send:()=>true});
  await returning.enableStorage();
  hello(returning,'host');returning.receive('host',JSON.stringify({type:'clip-ladder-hello/2'}));
  returning.receive('host',JSON.stringify(parent));
  returning.receive('host',JSON.stringify(envelope));
  returning.receive('host',JSON.stringify({type:'clip-rendition-have',clipIds:[child.clipId]}));
  await returning.download(child.clipId,signal);
  returning.clear();f.host.clear();

  const fetchEngine=engine();
  fetchEngine.fetch=async (descriptor,peers)=>{
   assert.deepEqual(peers,['holder'],'only the surviving browser is a supplier');
   assert(await holder.authorizeObject(descriptor.infoHash));
   const item=await holder.loadObject(descriptor.infoHash);
   assert(item);
   fetchEngine.cache.set(descriptor.infoHash,item.bytes);
   return item.bytes;
  };
  fresh.attach({...context,engine:fetchEngine,peers:()=>['holder'],send:()=>true,canForward:()=>false});
  let peers=[];
  holder.attach({...context,engine:engine(),peers:()=>peers,send:(_id,raw)=>{
   assert(holder.canSend('fresh',raw),'every replay frame passes the current peer wire gate');
   sent.push(JSON.parse(raw));fresh.receive('holder',raw);return true;
  }});
  await holder.enableStorage();
  holder.restoreMetadata(older,()=>true);
  assert(holder.has(child.clipId));assert.equal(holder.used,0,'the returning viewer only has the saved disk copy');
  assert.equal(holder.has(parent.clipId),false);
  // Finish the storage-open inventory check before any guest connects.
  assert(await holder.authorizeObject(child.manifest.infoHash));
  await new Promise(resolve=>setImmediate(resolve));
  peers=['fresh'];
  await withAnnouncementTimers(async ({queue,step})=>{
   hello(fresh,'holder');fresh.receive('holder',JSON.stringify({type:'clip-ladder-hello/2'}));
   holder.ready('fresh');holder.receive('fresh',JSON.stringify({type:'clip-ladder-hello/2'}));
   holder.receive('fresh',JSON.stringify({type:'clip-rendition-ack'}));
   for(let i=0;i<20;i++)await new Promise(resolve=>setImmediate(resolve));
   assert(queue.length>0,'no history pacing step has been taken');
   const offers=sent.filter(frame=>frame.type==='clip-rendition-have'&&frame.clipIds.includes(child.clipId));
   assert.equal(offers.length,1,`the disk-only offer travels with its signed family (sent ${sent.map(frame=>frame.type).join(', ')})`);
   assert.equal(fresh.availablePlayable(parent.clipId),1);
   assert.equal(fresh.hasPlayable(parent.clipId),false,'an offer is not a verified local copy');
   assert.equal(fresh.available(parent.clipId),0,'there is no original to offer');
   const chunks=await fresh.download(child.clipId,signal);
   assert.deepEqual(chunks[1],items(200)[1].bytes);
   assert(fresh.hasPlayable(parent.clipId));
   while(queue.length)await step();
   assert.equal(sent.filter(frame=>frame.type==='clip-rendition-have'&&frame.clipIds.includes(child.clipId)).length,1,
    'no duplicate end-of-pass announcement');
  });
 }finally{
  returning.clear();fresh.clear();await holder.deleteStorage('room',f.identity.publicKey);holder.clear();f.host.clear();
 }
});

for(const outcome of ['rejected','expired']){
 test(`${outcome} rendition announcement repairs the signed family under queue pressure`,async()=>{
  const f=await fixture(),fresh=createClipRoom(),originalPerformance=globalThis.performance;
  const signal=new AbortController().signal;
  let time=0,blocked=true;
  try{
   const envelope=await f.host.publishRendition(f.parent,items(200),2000,signal);
   const child=envelope.child;
   const common={roomId:'room',sourceKey:f.identity.publicKey,current:()=>true,changed(){}};
   const parentOffers=[];
   fresh.attach({...common,engine:engine(f.hostEngine),peers:()=>['holder'],send:()=>true,canForward:()=>false});
   f.host.attach({...common,engine:f.hostEngine,peers:()=>['fresh'],canForward:()=>true,send:(_id,raw)=>{
    assert(f.host.canSend('fresh',raw));
    const frame=JSON.parse(raw);
    if(frame.type==='clip-card')parentOffers.push(frame.clipId);
    if(blocked&&frame.type==='clip-rendition-card')return outcome==='expired';
    fresh.receive('holder',raw);return true;
   }});
   Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>time}});
   await withAnnouncementTimers(async()=>{
    hello(fresh,'holder');
    f.host.ready('fresh');f.host.receive('fresh',JSON.stringify({type:'clip-rendition-ack'}));
    assert.equal(fresh.available(child.clipId),0);
    assert.equal(parentOffers.length,1);
    blocked=false;
    if(outcome==='expired'){
     f.host.queueExpired('fresh',JSON.stringify({...envelope,parentSignature:'forged'}));
     time+=3100;f.host.tick();
     assert.equal(parentOffers.length,1,'forged expiry cannot trigger a repair');
     f.host.queueExpired('fresh',JSON.stringify(envelope));
     f.host.queueExpired('fresh',JSON.stringify(envelope));
    }
    time+=3100;f.host.tick();
    assert.equal(parentOffers.length,2,'the same signed family needs one bounded repair');
    assert.equal(fresh.available(child.clipId),1);
    assert.equal(fresh.hasPlayable(f.parent.clipId),false);
   });
  }finally{
   Object.defineProperty(globalThis,'performance',{configurable:true,value:originalPerformance});
   fresh.clear();f.host.clear();
  }
 });
}

test('acknowledgement immediately restarts once with the missed newest child',async()=>{
 const f=await fixture(),realNow=Date.now;f.setPeers([]);let newest,child;
 try{Date.now=()=>realNow()+1000;newest=await f.host.publish('Latest',items(12000),2000,new AbortController().signal);child=await f.host.publishRendition(newest,items(200),2000,new AbortController().signal);Date.now=realNow;f.setPeers(['new']);await withAnnouncementTimers(async({queue,step})=>{
  f.sent.length=0;f.host.ready('new');f.host.receive('new',JSON.stringify({type:'clip-hello'}));
  f.host.receive('new',JSON.stringify({type:'clip-rendition-ack'}));f.host.receive('new',JSON.stringify({type:'clip-rendition-ack'}));
  for(let i=0;i<12;i++){if(queue.length)await step();else await Promise.resolve()}
  const children=f.sent.filter(([id,m])=>id==='new'&&m.type==='clip-rendition-card');assert.equal(children.length,1);assert.equal(children[0][1].child.clipId,child.child.clipId);
  const parents=f.sent.filter(([id,m])=>id==='new'&&m.type==='clip-card');assert.equal(parents.length,3,'one interrupted parent and one complete two-parent pass');assert.equal(queue.length,0);
  f.host.clear();
 })}finally{Date.now=realNow;f.host.clear()}
});

test('forgotten peer and detached generation cannot resume old paced sends',async()=>{
 const f=await fixture();f.setPeers(['new']);try{await withAnnouncementTimers(async({queue,step})=>{
  f.host.ready('new');f.host.receive('new',JSON.stringify({type:'clip-hello'}));assert(queue.length);
  f.host.forgetPeer('new');f.host.ready('new');f.host.receive('new',JSON.stringify({type:'clip-rendition-ack'}));const count=f.sent.length;
  await step();assert.equal(f.sent.length,count,'stale pass cannot send into the rejoined peer');
  f.host.detach();while(queue.length)await step();assert.equal(f.sent.length,count,'detached pass cannot send');
 })}finally{f.host.clear()}
});

test('automatic smaller choice handles a local original above the existing size cap',async()=>{
 const f=await fixture();try{
  const parent=await f.host.publish('Large original',items(3*1024*1024),2000,new AbortController().signal);
  const child=await f.host.publishRendition(parent,items(200),2000,new AbortController().signal);
  assert(f.host.has(parent.clipId));assert(f.host.has(child.child.clipId));
  assert.equal(f.host.representation(parent.clipId,false).clipId,parent.clipId);
  assert.equal(f.host.representation(parent.clipId,true).clipId,child.child.clipId);
  assert(f.host.representationCurrent(parent.clipId,child.child));assert(f.host.used<=32*1024*1024);
 }finally{f.host.clear()}
});


test('playable supplier count is a unique fresh union of parent and child peers',async()=>{
 const f=await fixture(),receiver=createClipRoom(),e=engine(f.hostEngine),clock=Date.now;try{
  hello(f.host,'new');const envelope=await f.host.publishRendition(f.parent,items(200),2000,new AbortController().signal);
  receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>['host','other'],send:()=>true,canForward:()=>true,changed(){}});hello(receiver,'host');hello(receiver,'other');
  receiver.receive('host',JSON.stringify(f.parent));receiver.receive('host',JSON.stringify(envelope));
  receiver.receive('host',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));receiver.receive('host',JSON.stringify({type:'clip-rendition-have',clipIds:[envelope.child.clipId]}));
  receiver.receive('other',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));
  assert.equal(receiver.available(f.parent.clipId),2);assert.equal(receiver.available(envelope.child.clipId),1);assert.equal(receiver.availablePlayable(f.parent.clipId),2);assert.equal(receiver.hasPlayable(f.parent.clipId),false);
  const before=receiver.debugSnapshot();Date.now=()=>clock()+31000;const stale=receiver.debugSnapshot();assert.equal(stale.renditionCount,before.renditionCount);assert.equal(stale.renditions[0].freshAvailabilityClaims,0);
  assert.equal(receiver.availablePlayable(f.parent.clipId),0);receiver.receive('other',JSON.stringify({type:'clip-rendition-have',clipIds:[envelope.child.clipId]}));assert.equal(receiver.availablePlayable(f.parent.clipId),1);
  receiver.forgetPeer('other');assert.equal(receiver.availablePlayable(f.parent.clipId),0);
 }finally{Date.now=clock;receiver.clear();f.host.clear()}
});


test('clips and smaller copies share the fixed room deadline, including when published late', async () => {
 const realNow = Date.now, start = realNow(), minute = 60000, deadline = start + 240 * minute;
 let now = start + 12 * minute, f, viewer, reader;
 Date.now = () => now;
 try {
  f = await fixture(deadline);
  const child = await f.host.publishRendition(f.parent, items(200), 2000, new AbortController().signal);
  assert.equal(f.parent.expiresAtMs, deadline);
  assert.equal(child.child.expiresAtMs, deadline);

  await f.host.enableStorage();
  reader = await openClipStorage('room', f.identity.publicKey);
  const longHeaders = await reader.headers();
  assert.deepEqual(longHeaders.map(h=>h.id).sort(), [f.parent.clipId,child.child.clipId].sort());
  assert(longHeaders.every(h=>h.format === 'clip-room-deadline/1'), 'older tabs must leave long-lived records untouched');
  now += 31 * minute;
  assert.equal(await collectExpiredClips(), 0);
  assert.equal((await reader.headers()).length, 2);
  viewer = createClipRoom();
  const context = {roomId:'room', sourceKey:f.identity.publicKey, engine:engine(f.hostEngine),
   current:()=>true, peers:()=>['host'], send:()=>true, canForward:()=>true, changed(){}};
  viewer.attach({...context, maxExpiresAtMs:deadline - 1});
  assert.equal(viewer.ingestDescription(f.parent), false, 'a signed card cannot outlive the receiving room');
  viewer.attach({...context, maxExpiresAtMs:deadline});
  assert.equal(viewer.ingestDescription(f.parent), true);

  now = deadline - minute;
  const late = await f.host.publish('Late moment', items(3000), 2000, new AbortController().signal);
  assert.equal(late.expiresAtMs, deadline);
  now = deadline;
  assert.equal(await collectExpiredClips(), 3);
  assert.equal((await reader.headers()).length, 0);
  assert.equal(viewer.list().length, 0);
  assert.equal(f.host.has(child.child.clipId), false);
  await assert.rejects(f.host.publish('Too late', items(3000), 2000, new AbortController().signal));
 } finally { Date.now = realNow; reader?.close(); viewer?.clear(); f?.host.clear(); }
});

test('negotiated ladder retains and retrieves independently signed children and reloads their media',async()=>{
 const f=await fixture(),receiver=createClipRoom(),e=engine(f.hostEngine);try{
  hello(f.host,'old');hello(f.host,'new');f.host.receive('new',JSON.stringify({type:'clip-ladder-hello/2'}));
  const profiles=[{name:'tiny',width:320,height:180,frameRate:15,codec:'avc1'},{name:'small',width:640,height:360,frameRate:30,codec:'avc1'},{name:'medium',width:960,height:540,frameRate:30,codec:'avc1'}];
  const envelopes=[];for(let i=0;i<profiles.length;i++)envelopes.push(await f.host.publishRendition(f.parent,items(100+i*100),2000,new AbortController().signal,()=>true,profiles[i]));
  assert.deepEqual(f.host.representationCandidates(f.parent.clipId).map(c=>c.card.clipId),[f.parent.clipId,...envelopes.map(x=>x.child.clipId)]);
  await assert.rejects(f.host.publishRendition(f.parent,items(300),2000,new AbortController().signal,()=>true,profiles[0]));
  assert.equal(f.sent.filter(([id,m])=>id==='old'&&m.version==='semk2-clip-rendition/2').length,0);
  receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>['host'],send:()=>true,canForward:()=>true,changed(){}});hello(receiver,'host');receiver.receive('host',JSON.stringify(f.parent));
  receiver.receive('host',JSON.stringify(envelopes[0]));assert.equal(receiver.renditions(f.parent.clipId).length,0,'v2 requires negotiation');
  receiver.receive('host',JSON.stringify({type:'clip-ladder-hello/2'}));
  await receiver.enableStorage();
  for(const envelope of envelopes){receiver.receive('host',JSON.stringify(envelope));receiver.receive('host',JSON.stringify({type:'clip-rendition-have',clipIds:[envelope.child.clipId]}));const bytes=await receiver.download(envelope.child.clipId,new AbortController().signal);assert.equal(bytes[1].length,envelope.child.totalBytes-2)}
  assert.equal(receiver.renditions(f.parent.clipId).length,3);receiver.closeStorage();await receiver.enableStorage();
  for(const envelope of envelopes){assert(receiver.has(envelope.child.clipId));assert(receiver.representationCurrent(f.parent.clipId,envelope.child));assert.equal((await receiver.download(envelope.child.clipId,new AbortController().signal))[1].length,envelope.child.totalBytes-2)}
 }finally{receiver.clear();f.host.clear()}
});

test('decoder recovery considers each signed copy and prefers one already saved',async()=>{
 const f=await fixture(),receiver=createClipRoom();
 try{
  const parent=f.parent, signal=new AbortController().signal;
  const make=(name,width,height,size)=>f.host.publishRendition(parent,items(size),2000,signal,()=>true,{name,width,height,frameRate:15,codec:'avc1'});
  const tiny=await make('tiny',320,180,100), medium=await make('medium',960,540,600);
  receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:engine(f.hostEngine),current:()=>true,peers:()=>['host'],send:()=>true,canForward:()=>true,changed(){}});
  hello(receiver,'host');receiver.receive('host',JSON.stringify(parent));
  receiver.receive('host',JSON.stringify({type:'clip-ladder-hello/2'}));
  for(const envelope of [tiny,medium]){
   receiver.receive('host',JSON.stringify(envelope));
   receiver.receive('host',JSON.stringify({type:'clip-rendition-have',clipIds:[envelope.child.clipId]}));
  }
  const choose=(failed=parent,localOnly=false,eligible=()=>true)=>receiver.recoveryChild(parent.clipId,{failed,localOnly,eligible})?.clipId;
  assert.equal(choose(),tiny.child.clipId);
  assert.equal(choose(parent,true),undefined);
  assert.equal(choose(parent,false,(_child,profile)=>profile?.name==='medium'),medium.child.clipId);
  await receiver.download(medium.child.clipId,signal);
  assert.equal(choose(),medium.child.clipId);
  assert.equal(choose(parent,true),medium.child.clipId);
  assert.equal(choose(medium.child),tiny.child.clipId);
  assert.equal(choose(medium.child,true),undefined);
  assert.equal(choose(tiny.child),undefined);
 }finally{receiver.clear();f.host.clear()}
});

test('v1-only peers exchange legacy small video and never receive a v2 envelope',async()=>{
 const f=await fixture(),old=createClipRoom(),e=engine(f.hostEngine);try{
  old.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>['host'],send:()=>true,canForward:()=>true,changed(){}});
  // Simulate the original client by exchanging only its v1 hello/ack messages.
  hello(f.host,'old');hello(old,'host');old.receive('host',JSON.stringify(f.parent));
  const legacy=await f.host.publishRendition(f.parent,items(100),2000,new AbortController().signal);
  old.receive('host',JSON.stringify(legacy));old.receive('host',JSON.stringify({type:'clip-rendition-have',clipIds:[legacy.child.clipId]}));
  assert.equal((await old.download(legacy.child.clipId,new AbortController().signal))[1].length,100);
  const tiny=await f.host.publishRendition(f.parent,items(80),2000,new AbortController().signal,()=>true,{name:'tiny',width:320,height:180,frameRate:15,codec:'avc1'});
  assert.equal(f.sent.some(([peer,m])=>peer==='old'&&m.signature===tiny.signature),false);
  old.receive('host',JSON.stringify(tiny));assert.equal(old.parentForAsset(tiny.child.clipId),undefined);
 }finally{old.clear();f.host.clear()}
});

test('optional score caption commits one signed card, or a single plain card when the reading expires',async()=>{
 for(const expiry of ['never','before','during']){
  const f=await fixture();let fresh=expiry!=='before',calls=0;const put=f.hostEngine.put;
  try{
   f.sent.length=0;
   f.hostEngine.put=async input=>{const result=await put(input);if(++calls===2&&expiry==='during')fresh=false;return result};
   const committed=[];
   const card=await f.host.publish('Plain moment',items(1234),2000,new AbortController().signal,()=>true,
    {text:'Scoreboard reading',current:()=>fresh,committed:()=>committed.push('score')},()=>committed.push('plain'));
   assert.deepEqual(committed,[expiry==='never'?'score':'plain']);
   assert.equal(card.caption,expiry==='never'?'Scoreboard reading':'Plain moment');
   assert.doesNotThrow(()=>validateClipCard(card,'room',f.identity.publicKey));
   assert.equal(f.host.list().length,2);assert.equal(f.host.list().filter(x=>x.clipId===card.clipId).length,1);
   assert.equal(f.sent.filter(([,m])=>m.type==='clip-card').length,2,'one card sent to each peer');
   assert(f.sent.filter(([,m])=>m.type==='clip-card').every(([,m])=>m.clipId===card.clipId));
   assert.deepEqual(f.host.clipAssociations(card.manifest.infoHash).map(c=>c.clipId),[card.clipId]);
   assert.equal(f.host.debugSnapshot().totalCards,2);
  }finally{f.host.clear()}
 }
});

test('score caption expiry does not retry after owner, ad or room authority loss or a staging failure',async()=>{
 for(const failure of ['owner','ad','room','arbitrary']){
  const f=await fixture();let fresh=true,owner=true,adAllowed=true,calls=0;const put=f.hostEngine.put;
  try{
   f.sent.length=0;
   f.hostEngine.put=async input=>{
    const result=await put(input);if(++calls===2){fresh=false;
     if(failure==='owner')owner=false;
     if(failure==='ad')adAllowed=false;
     if(failure==='room')f.host.attach({roomId:'room',sourceKey:f.identity.publicKey,privateKey:f.identity.privateKey,engine:f.hostEngine,current:()=>true,peers:()=>['old','new'],send:(id,raw)=>{f.sent.push([id,JSON.parse(raw)]);return true},canForward:()=>true,changed(){}});
     if(failure==='arbitrary')throw Error('staging failed');
    }return result;
   };
   await assert.rejects(f.host.publish('Plain moment',items(1235),2000,new AbortController().signal,()=>owner&&adAllowed,{text:'Scoreboard reading',current:()=>fresh}));
   assert.equal(calls,2,'no second publication attempt');
   assert.equal(f.host.list().length,1);assert.equal(f.sent.filter(([,m])=>m.type==='clip-card').length,0);
  }finally{f.host.clear()}
 }
});

for (const preference of ['auto', 'less-data']) {
 test(`app Get finishes the exact partly saved rendition after reopening with ${preference}`,{timeout:5000},async t=>{
  const pieceSize=16*1024;
  const f=await fixture(undefined,4*pieceSize);
  const receiver=createClipRoom(),remoteRanges=[];
  const receivingEngine=engine(f.hostEngine),signal=new AbortController().signal;
  receivingEngine.fetch=async (descriptor,_peers,_signal,_progress,lease)=>{
   const source=f.hostEngine.cache.get(descriptor.infoHash);
   assert(source);
   const parts=[];
   for(let offset=0,index=0;offset<source.length;offset+=pieceSize,index++){
    const expected=source.slice(offset,offset+pieceSize);
    const saved=lease?.get(index);
    if(saved){assert.deepEqual(saved,expected);parts.push(saved)}
    else{
     remoteRanges.push([descriptor.infoHash,index,expected.length]);
     lease?.put(index,expected);
     parts.push(expected);
    }
   }
   const bytes=Uint8Array.from(Buffer.concat(parts));
   receivingEngine.cache.set(descriptor.infoHash,bytes);
   return bytes;
  };
  const publish=(name,width,height,size)=>f.host.publishRendition(f.parent,items(size),2000,signal,()=>true,{name,width,height,frameRate:15,codec:'avc1'});
  const tiny=await publish('tiny',320,180,250);
  const small=await publish('small',640,360,2*pieceSize+1);
  const child=small.child,manifestBytes=f.hostEngine.cache.get(child.manifest.infoHash);
  const [init,media]=JSON.parse(new TextDecoder().decode(manifestBytes)).objects;
  const store=await openSocialFeedDisk('room',f.identity.publicKey);
  try{
   await store.savePost({version:'same-end-local-post/1',parent:f.parent,renditions:[tiny,small],stills:[],captureSession:null,sourceOrder:null,eventTime:null,receivedAtMs:Date.now()});
   const identity=JSON.stringify([small.parentSignature,child]);
   for(const [descriptor,count] of [[child.manifest,1],[init,1],[media,2]]){
    const bytes=f.hostEngine.cache.get(descriptor.infoHash);
    for(let index=0;index<count;index++){
     await store.savePiece(child.clipId,identity,descriptor,index,bytes.slice(index*pieceSize,(index+1)*pieceSize),child.expiresAtMs);
    }
   }
   store.close();

   const app=await appFixture({clipRoom:receiver});
   const screen=app.elements('clip-player');
   screen.clientWidth=320;
   globalThis.devicePixelRatio=1;
   t.after(()=>{delete globalThis.devicePixelRatio});
   app.elements('media-quality').value=preference;
   app.api.connect();
   receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:receivingEngine,current:()=>true,peers:()=>['holder'],send:()=>true,canForward:()=>false,changed(){}});
   await receiver.enableStorage();
   hello(receiver,'holder');
   receiver.receive('holder',JSON.stringify({type:'clip-ladder-hello/2'}));
   receiver.receive('holder',JSON.stringify({type:'clip-rendition-have',clipIds:[tiny.child.clipId,child.clipId]}));
   assert.equal(receiver.available(tiny.child.clipId),1);
   assert.equal(receiver.available(child.clipId),1);
   assert.equal(receiver.hasPlayable(f.parent.clipId),false);
   const finished=defer(),download=receiver.download;
   t.mock.method(receiver,'download',async (...args)=>{
    try{
     const bytes=await download(...args);
     finished.resolve({id:args[0],bytes});
     return bytes;
    }catch(error){finished.resolve({error});throw error}
   });

   app.api.request(f.parent.clipId,'get');
   const {id,bytes,error}=await finished.promise;
   assert.ifError(error);
   const profile=[tiny,small].find(envelope=>envelope.child.clipId===id)?.profile.name;
   assert.equal(profile,'small',`Get fetched ${remoteRanges.reduce((total,[,,length])=>total+length,0)} new bytes. The small copy had one byte left.`);
   assert.deepEqual(remoteRanges,[[media.infoHash,2,1]]);
   assert.deepEqual(bytes[1],f.hostEngine.cache.get(media.infoHash));
   await tick();
   assert.equal(receiver.has(child.clipId),true,'Get finishes verification before marking the copy ready');
   assert.equal(app.elements('clip-player').paused,true,'Get does not start playback');
  }finally{store.close();await receiver.deleteStorage('room',f.identity.publicKey);receiver.clear();f.host.clear()}
 });
}

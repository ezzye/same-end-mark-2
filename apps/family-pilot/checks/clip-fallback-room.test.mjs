import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,webcrypto} from 'node:crypto';
import {build} from 'esbuild';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const built=await build({stdin:{contents:`export {createClipRoom} from './src/clip-room';export {createSourceIdentity} from './src/authority';export {buildObjectInfo} from './src/object-integrity';export {markClipResumableError} from './src/audio-safety-cancellation';export {PeerFetchUnavailable,PeerFetchTimeout} from './src/peer-fetch-errors';export {createClipOwnerBinding} from './src/clip-owner-binding';`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createClipRoom,createSourceIdentity,buildObjectInfo,markClipResumableError,PeerFetchUnavailable,PeerFetchTimeout,createClipOwnerBinding}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const digest=(name,b)=>createHash(name).update(b).digest('hex');
function engine(source){const cache=new Map();return {cache,async put(input){const {bytes,...rest}=input,copy=bytes.slice(),info=await buildObjectInfo(copy),d={...rest,lengthBytes:copy.length,infoHash:digest('sha1',info.info),sha256:digest('sha256',copy)};cache.set(d.infoHash,copy);return d},has:id=>cache.has(id),drop:id=>cache.delete(id),async fetch(d,_peers,_signal,_progress,lease){const bytes=source?.cache.get(d.infoHash);if(!bytes)throw Error('missing source');if(lease)for(let i=0;i<bytes.length;i+=16384)lease.put(i/16384,bytes.slice(i,i+16384));cache.set(d.infoHash,bytes.slice());return bytes.slice()}}}
const item=(kind,sequence,bytes)=>({kind,track:'muxed',sequence,mediaStartMs:0,durationMs:sequence?2000:0,mime:'video/mp4; codecs="avc1.42E01E"',codecConfigId:'test',bytes});
const items=n=>[item('init',0,Uint8Array.of(1,2)),item('media',1,new Uint8Array(n).fill(3))];
async function fixture(n=10000){
 const identity=await createSourceIdentity(),host=createClipRoom(),hostEngine=engine(),sent=[];let peers=['old','new'],protectedIds=[];
 host.attach({roomId:'room',sourceKey:identity.publicKey,privateKey:identity.privateKey,engine:hostEngine,current:()=>true,peers:()=>peers,send:(id,raw)=>{sent.push([id,JSON.parse(raw)]);return true},canForward:()=>true,protectedClipIds:()=>protectedIds,changed(){}});
 const parent=await host.publish('Moment',items(n),2000,new AbortController().signal);
 return {identity,host,hostEngine,parent,sent,setPeers(value){peers=value},protect(value){protectedIds=value}};
}
const hello=(room,id)=>{room.ready(id);room.receive(id,JSON.stringify({type:'clip-rendition-hello'}));room.receive(id,JSON.stringify({type:'clip-rendition-ack'}))};
test('retains original through child failure and clears it only after child commit',async()=>{
 const f=await fixture(),receiver=createClipRoom(),e=engine(f.hostEngine);let originalFail=true,childFail=true;
 try{
  hello(f.host,'new');const envelope=await f.host.publishRendition(f.parent,items(200),2000,new AbortController().signal);
  const fetch=e.fetch;e.fetch=async(d,peers,signal,progress,lease)=>{if(d.kind==='media'&&d.lengthBytes===10000&&originalFail){originalFail=false;const error=Error('held');markClipResumableError(error);throw error}if(d.kind==='media'&&d.lengthBytes===200&&childFail){childFail=false;const error=Error('resumable child failure');markClipResumableError(error);throw error}return fetch(d,peers,signal,progress,lease)};
  receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>['host'],send:()=>true,canForward:()=>true,changed(){}});hello(receiver,'host');
  receiver.receive('host',JSON.stringify(f.parent));receiver.receive('host',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));await assert.rejects(receiver.download(f.parent.clipId,new AbortController().signal));
  receiver.receive('host',JSON.stringify(envelope));receiver.receive('host',JSON.stringify({type:'clip-rendition-have',clipIds:[envelope.child.clipId]}));assert.equal(receiver.fallbackChild(f.parent.clipId).clipId,envelope.child.clipId);
  await assert.rejects(receiver.download(envelope.child.clipId,new AbortController().signal));assert(receiver.canResumeAsset(f.parent.clipId));assert(receiver.canResumeAsset(envelope.child.clipId));
  await receiver.download(envelope.child.clipId,new AbortController().signal);assert(receiver.has(envelope.child.clipId));assert.equal(receiver.canResumeAsset(f.parent.clipId),false);
 }finally{receiver.clear();f.host.clear()}
});
test('candidate waits for the prior digest owner before comparing retained pieces',async()=>{
 const f=await fixture(),receiver=createClipRoom(),e=engine(f.hostEngine);let release;const drain=new Promise(r=>{release=r});let originalFail=true;
 try{hello(f.host,'new');const envelope=await f.host.publishRendition(f.parent,items(200),2000,new AbortController().signal);const fetch=e.fetch;e.fetch=async(d,...rest)=>{if(d.kind==='media'&&originalFail){originalFail=false;const error=Error('hold');markClipResumableError(error);throw error}return fetch(d,...rest)};e.whenDigestsSettled=()=>drain;
  receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>['host'],send:()=>true,canForward:()=>true,changed(){}});hello(receiver,'host');receiver.receive('host',JSON.stringify(f.parent));receiver.receive('host',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));await assert.rejects(receiver.download(f.parent.clipId,new AbortController().signal));receiver.receive('host',JSON.stringify(envelope));receiver.receive('host',JSON.stringify({type:'clip-rendition-have',clipIds:[envelope.child.clipId]}));assert.deepEqual(receiver.fallbackChild(f.parent.clipId),{waitMs:250});release();await new Promise(r=>setImmediate(r));assert.equal(receiver.fallbackChild(f.parent.clipId).clipId,envelope.child.clipId);
 }finally{release?.();receiver.clear();f.host.clear()}
});
test('digest drain timeout blocks reuse without discarding original retained progress',async()=>{
 const f=await fixture(),receiver=createClipRoom(),e=engine(f.hostEngine);let release;const drain=new Promise(r=>{release=r});let originalFail=true;const nativeSet=globalThis.setTimeout;
 try{hello(f.host,'new');const envelope=await f.host.publishRendition(f.parent,items(200),2000,new AbortController().signal);const fetch=e.fetch;e.fetch=async(d,...rest)=>{if(d.kind==='media'&&originalFail){originalFail=false;const error=Error('hold');markClipResumableError(error);throw error}return fetch(d,...rest)};e.whenDigestsSettled=()=>drain;
  receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>['host'],send:()=>true,canForward:()=>true,changed(){}});hello(receiver,'host');receiver.receive('host',JSON.stringify(f.parent));receiver.receive('host',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));await assert.rejects(receiver.download(f.parent.clipId,new AbortController().signal));receiver.receive('host',JSON.stringify(envelope));receiver.receive('host',JSON.stringify({type:'clip-rendition-have',clipIds:[envelope.child.clipId]}));
  globalThis.setTimeout=(fn,ms,...args)=>nativeSet(fn,ms===12000?0:ms,...args);await assert.rejects(receiver.download(envelope.child.clipId,new AbortController().signal),/not settled/);assert(receiver.canResumeAsset(f.parent.clipId));assert.equal(receiver.fallbackChild(f.parent.clipId),undefined);release();await new Promise(r=>setImmediate(r));assert.equal(receiver.fallbackChild(f.parent.clipId).clipId,envelope.child.clipId);
 }finally{globalThis.setTimeout=nativeSet;release?.();receiver.clear();f.host.clear()}
});
test('child integrity poison discards only child progress and retains the original',async()=>{
 const f=await fixture(),receiver=createClipRoom(),e=engine(f.hostEngine);let originalFail=true;
 try{hello(f.host,'new');const envelope=await f.host.publishRendition(f.parent,items(200),2000,new AbortController().signal);const fetch=e.fetch;e.fetch=async(d,peers,signal,progress,lease)=>{if(d.kind==='media'&&d.lengthBytes===10000&&originalFail){originalFail=false;const error=Error('hold');markClipResumableError(error);throw error}if(d.kind==='media'&&d.lengthBytes===200){lease.invalidate();throw Error('integrity failure')}return fetch(d,peers,signal,progress,lease)};
  receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>['host'],send:()=>true,canForward:()=>true,changed(){}});hello(receiver,'host');receiver.receive('host',JSON.stringify(f.parent));receiver.receive('host',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));await assert.rejects(receiver.download(f.parent.clipId,new AbortController().signal));receiver.receive('host',JSON.stringify(envelope));receiver.receive('host',JSON.stringify({type:'clip-rendition-have',clipIds:[envelope.child.clipId]}));await assert.rejects(receiver.download(envelope.child.clipId,new AbortController().signal));assert(receiver.canResumeAsset(f.parent.clipId));assert.equal(receiver.canResumeAsset(envelope.child.clipId),false);
 }finally{receiver.clear();f.host.clear()}
});
test('expired child reservation fails room commit rather than undercounting retained memory',async()=>{
 const performanceDescriptor=Object.getOwnPropertyDescriptor(globalThis,'performance');let mono=0;Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>mono}});
 const f=await fixture(),receiver=createClipRoom(),e=engine(f.hostEngine);let originalFail=true;
 try{hello(f.host,'new');const envelope=await f.host.publishRendition(f.parent,items(200),2000,new AbortController().signal);const fetch=e.fetch;e.fetch=async(d,peers,signal,progress,lease)=>{if(d.kind==='media'&&d.lengthBytes===10000&&originalFail){originalFail=false;const error=Error('hold');markClipResumableError(error);throw error}const result=await fetch(d,peers,signal,progress,lease);if(d.kind==='media'&&d.lengthBytes===200)mono=300001;return result};
  receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>['host'],send:()=>true,canForward:()=>true,changed(){}});hello(receiver,'host');receiver.receive('host',JSON.stringify(f.parent));receiver.receive('host',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));await assert.rejects(receiver.download(f.parent.clipId,new AbortController().signal));receiver.receive('host',JSON.stringify(envelope));receiver.receive('host',JSON.stringify({type:'clip-rendition-have',clipIds:[envelope.child.clipId]}));await assert.rejects(receiver.download(envelope.child.clipId,new AbortController().signal),/expired before commit/);assert.equal(receiver.has(envelope.child.clipId),false);assert.equal(receiver.used,0);
 }finally{receiver.clear();f.host.clear();if(performanceDescriptor)Object.defineProperty(globalThis,'performance',performanceDescriptor);else delete globalThis.performance}
});
test('child pre-store cache loss preserves an unexpired original resume',async()=>{
 const f=await fixture(),receiver=createClipRoom(),e=engine(f.hostEngine);let originalFail=true,missingChildHash;
 try{hello(f.host,'new');const envelope=await f.host.publishRendition(f.parent,items(200),2000,new AbortController().signal);const fetch=e.fetch,has=e.has;e.fetch=async(d,peers,signal,progress,lease)=>{if(d.kind==='media'&&d.lengthBytes===10000&&originalFail){originalFail=false;const error=Error('hold');markClipResumableError(error);throw error}const result=await fetch(d,peers,signal,progress,lease);if(d.kind==='media'&&d.lengthBytes===200)missingChildHash=d.infoHash;return result};e.has=hash=>hash===missingChildHash?false:has(hash);
  receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>['host'],send:()=>true,canForward:()=>true,changed(){}});hello(receiver,'host');receiver.receive('host',JSON.stringify(f.parent));receiver.receive('host',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));await assert.rejects(receiver.download(f.parent.clipId,new AbortController().signal));receiver.receive('host',JSON.stringify(envelope));receiver.receive('host',JSON.stringify({type:'clip-rendition-have',clipIds:[envelope.child.clipId]}));assert(receiver.canResumeAsset(f.parent.clipId));await assert.rejects(receiver.download(envelope.child.clipId,new AbortController().signal),/could not be retained/);assert(receiver.canResumeAsset(f.parent.clipId));assert.equal(receiver.has(envelope.child.clipId),false);assert.equal(receiver.used,0);
 }finally{receiver.clear();f.host.clear()}
});
test('room preflight protects stored originals and existing reservation when child cannot fit',async()=>{
 const f=await fixture(200000),receiver=createClipRoom(),e=engine(f.hostEngine);let originalFail=true,peers=['host','alternate'];
 try{hello(f.host,'new');const envelope=await f.host.publishRendition(f.parent,items(100000),2000,new AbortController().signal);const fetch=e.fetch;e.fetch=async(d,peers,signal,progress,lease)=>{if(d.kind==='media'&&d.lengthBytes===200000&&originalFail){originalFail=false;const error=Error('hold');markClipResumableError(error);throw error}return fetch(d,peers,signal,progress,lease)};
  receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,privateKey:f.identity.privateKey,engine:e,current:()=>true,peers:()=>peers,send:()=>true,canForward:()=>true,changed(){}});hello(receiver,'host');hello(receiver,'alternate');
  const max=32*1024*1024,chunk=8*1024*1024,last=max-200000-70000-3*chunk-2;const filler=[item('init',0,Uint8Array.of(4,5)),...Array.from({length:4},(_,i)=>({...item('media',i+1,new Uint8Array(i===3?last:chunk).fill(i+10)),mediaStartMs:i*500,durationMs:500}))];
  const stored=await receiver.publish('Retained',filler,2000,new AbortController().signal);assert(receiver.has(stored.clipId));receiver.receive('host',JSON.stringify(f.parent));receiver.receive('host',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));await assert.rejects(receiver.download(f.parent.clipId,new AbortController().signal));assert(receiver.canResumeAsset(f.parent.clipId));
  receiver.receive('host',JSON.stringify(envelope));receiver.receive('alternate',JSON.stringify({type:'clip-rendition-have',clipIds:[envelope.child.clipId]}));peers=['alternate'];receiver.forgetPeer('host');assert.equal(receiver.representation(f.parent.clipId,false).clipId,f.parent.clipId,'unavailable partial remains selected when alternate cannot fit');assert.equal(receiver.hasPlayable(f.parent.clipId),false);assert.equal(receiver.canStageAsset(envelope.child.clipId),false);assert.equal(receiver.fallbackChild(f.parent.clipId),undefined);await assert.rejects(receiver.download(envelope.child.clipId,new AbortController().signal),/Not enough room/);assert(receiver.canResumeAsset(f.parent.clipId));assert(receiver.has(stored.clipId));assert(receiver.used<max);
 }finally{receiver.clear();f.host.clear()}
});


test('new holder repairs a failed manifest or media object with the same verified-piece lease',async()=>{
 for(const target of ['manifest','media']){
  const f=await fixture(20000),receiver=createClipRoom(),e=engine(f.hostEngine),calls=[];let failed=false,retained;
  try{
   receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>['old','new'],send:()=>true,canForward:()=>true,changed(){}});
   receiver.receive('old',JSON.stringify(f.parent));receiver.receive('old',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));
   const fetch=e.fetch;e.fetch=async(d,peers,signal,progress,lease)=>{const selected=target==='manifest'?d.infoHash===f.parent.manifest.infoHash:d.kind==='media';if(!selected)return fetch(d,peers,signal,progress,lease);calls.push([...peers]);if(!failed){failed=true;const bytes=f.hostEngine.cache.get(d.infoHash);const size=Math.min(16384,bytes.length);retained=bytes.slice(0,size);assert(lease.put(0,retained));receiver.receive('new',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));throw new PeerFetchUnavailable('lost holder')}assert.deepEqual(lease.get(0),retained);return fetch(d,peers,signal,progress,lease)};
   const result=await receiver.download(f.parent.clipId,new AbortController().signal);assert.deepEqual(calls,[['old'],['new']]);assert.equal(result[1].length,20000);assert(receiver.has(f.parent.clipId));
  }finally{receiver.clear();f.host.clear()}
 }
});

for (const returning of ['another member', 'the same member']) {
 test(`an interrupted Get reuses its piece when ${returning} makes a fresh offer later`, async t => {
  const f = await fixture(32768), receiver = createClipRoom(), e = engine(f.hostEngine);
  const replacement = returning === 'the same member' ? 'old' : 'new';
  const peers = new Set(['old']), calls = [], lost = Promise.withResolvers();
  const claim = peer => receiver.receive(peer, JSON.stringify({type:'clip-have', clipIds:[f.parent.clipId]}));
  const fetch = e.fetch;
  t.after(() => {receiver.clear(); f.host.clear()});
  receiver.attach({roomId:'room', sourceKey:f.identity.publicKey, engine:e, current:()=>true,
   peers:()=>[...peers], send:()=>true, canForward:()=>true, changed(){}});
  receiver.receive('old', JSON.stringify(f.parent)); claim('old');
  e.fetch = async (d, ids, signal, progress, lease) => {
   if (d.kind !== 'media') return fetch(d, ids, signal, progress, lease);
   calls.push(ids);
   const data = f.hostEngine.cache.get(d.infoHash);
   if (calls.length === 1) {
    assert(lease.put(0, data.slice(0, 16384)));
    progress({verifiedBytes:16384, remoteVerifiedBytes:16384, totalBytes:d.lengthBytes});
    peers.delete('old'); receiver.forgetPeer('old'); lost.resolve();
    throw new PeerFetchUnavailable('supplier left');
   }
   assert.deepEqual(lease.get(0), data.slice(0, 16384));
   return fetch(d, ids, signal, progress, lease);
  };
  const result = receiver.download(f.parent.clipId, new AbortController().signal);
  result.catch(()=>{}); // Observe a possible rejection before the future offer.
  await lost.promise;
  await new Promise(resolve=>setImmediate(resolve));
  peers.add('passing');
  claim('passing');
  receiver.receive('passing', JSON.stringify({type:'clip-withdraw', clipIds:[f.parent.clipId]}));
  await new Promise(resolve=>setImmediate(resolve));
  peers.add(replacement);
  receiver.receive(replacement, JSON.stringify({type:'clip-have', clipIds:['another-clip']}));
  assert.deepEqual(calls, [['old']]);
  claim(replacement);
  const parts = await result;
  assert.deepEqual(calls, [['old'], [replacement]]);
  assert.equal(parts[1].length, 32768);
  assert(receiver.has(f.parent.clipId));
 });
}

for (const ending of ['timeout','cancel','detach']) {
 test(`a pending supplier handover releases its slot on ${ending}`, async t => {
  const f = await fixture(32768), receiver = createClipRoom(), e = engine(f.hostEngine);
  const abort = new AbortController(), lost = Promise.withResolvers(), fetch = e.fetch;
  let attempts = 0;
  t.after(() => {receiver.clear(); f.host.clear()});
  receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,
   peers:()=>['old','new'],send:()=>true,canForward:()=>true,changed(){}});
  receiver.receive('old',JSON.stringify(f.parent));
  receiver.receive('old',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));
  e.fetch = async (d, ids, signal, progress, lease) => {
   if(d.kind!=='media')return fetch(d,ids,signal,progress,lease);
   attempts++;
   assert(lease.put(0,f.hostEngine.cache.get(d.infoHash).slice(0,16384)));
   progress({verifiedBytes:16384,totalBytes:d.lengthBytes,remoteVerifiedBytes:16384});
   lost.resolve();throw new PeerFetchUnavailable('supplier left');
  };
  t.mock.timers.enable({apis:['setTimeout']});
  const result=receiver.download(f.parent.clipId,abort.signal);
  const rejection=assert.rejects(result, ending==='timeout'?PeerFetchUnavailable:{name:'AbortError'});
  await lost.promise;await new Promise(resolve=>setImmediate(resolve));
  if(ending==='timeout')t.mock.timers.tick(15000);
  else if(ending==='cancel')abort.abort();
  else receiver.detach();
  await rejection;
  receiver.receive('new',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));
  assert.equal(attempts,1);
  assert.equal(receiver.busy,false);
 });
}

test('alternate refresh excludes withdrawn, absent, cancelled, invalid and unchanged holders',async()=>{
 for(const mode of ['withdrawn','absent','cancelled','invalid','unchanged','integrity','revoked']){
  const f=await fixture(),receiver=createClipRoom(),e=engine(f.hostEngine),abort=new AbortController();let current=true,calls=0;
  try{
   receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>current,peers:()=>mode==='absent'?['old']:['old','new'],send:()=>true,canForward:()=>true,changed(){}});receiver.receive('old',JSON.stringify(f.parent));receiver.receive('old',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));
   e.fetch=async(_d,_peers,_signal,_progress,lease)=>{calls++;if(mode!=='unchanged')receiver.receive('new',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));if(mode==='withdrawn')receiver.receive('new',JSON.stringify({type:'clip-withdraw',clipIds:[f.parent.clipId]}));if(mode==='cancelled')abort.abort();if(mode==='invalid')lease.invalidate();if(mode==='revoked')current=false;if(mode==='integrity')throw Error('integrity rejected');throw new PeerFetchUnavailable('unavailable')};
   await assert.rejects(receiver.download(f.parent.clipId,abort.signal));assert.equal(calls,1,mode);
  }finally{receiver.clear();f.host.clear()}
 }
});

test('zero initial holders and a second unavailable fetch never trigger an extra retry',async()=>{
 const f=await fixture(),receiver=createClipRoom(),e=engine(f.hostEngine);let calls=0;
 try{receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>['old','new','third'],send:()=>true,canForward:()=>true,changed(){}});receiver.receive('old',JSON.stringify(f.parent));e.fetch=async()=>{calls++;receiver.receive(calls===1?'new':'third',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));throw new PeerFetchUnavailable('lost')};await assert.rejects(receiver.download(f.parent.clipId,new AbortController().signal));assert.equal(calls,0);receiver.receive('old',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));await assert.rejects(receiver.download(f.parent.clipId,new AbortController().signal));assert.equal(calls,2)}finally{receiver.clear();f.host.clear()}
});

test('expired availability and clip expiry fence late holder retries',async()=>{
 for(const mode of ['stale','expired']){
  const f=await fixture(),receiver=createClipRoom(),e=engine(f.hostEngine),now=Date.now;let offset=0,calls=0;
  try{Date.now=()=>now()+offset;receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>['old','new'],send:()=>true,canForward:()=>true,changed(){}});receiver.receive('old',JSON.stringify(f.parent));receiver.receive('old',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));e.fetch=async()=>{calls++;receiver.receive('new',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));offset=mode==='stale'?31000:f.parent.expiresAtMs-now()+1;throw new PeerFetchUnavailable('lost')};await assert.rejects(receiver.download(f.parent.clipId,new AbortController().signal));assert.equal(calls,1,mode)}finally{Date.now=now;receiver.clear();f.host.clear()}
 }
});

test('remote progress remains cumulative across a new holder without recounting seeded pieces',async()=>{
 for(const locallySeeded of [false,true]){
  const f=await fixture(49152),receiver=createClipRoom(),e=engine(f.hostEngine),reports=[];let attempts=0;
  try{
   receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>['old','new'],send:()=>true,canForward:()=>true,changed(){}});receiver.receive('old',JSON.stringify(f.parent));receiver.receive('old',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));
   const fetch=e.fetch;e.fetch=async(d,peers,signal,progress,lease)=>{if(d.kind!=='media')return fetch(d,peers,signal,progress,lease);attempts++;const data=f.hostEngine.cache.get(d.infoHash),seed=locallySeeded?16384:0;
    if(attempts===1){if(seed){lease.put(0,data.slice(0,seed));progress({verifiedBytes:seed,totalBytes:d.lengthBytes,remoteVerifiedBytes:0})}lease.put(seed/16384,data.slice(seed,seed+16384));progress({verifiedBytes:seed+16384,totalBytes:d.lengthBytes,remoteVerifiedBytes:16384});receiver.receive('new',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));throw new PeerFetchUnavailable('lost')}
    assert.deepEqual(peers,['new']);assert(lease.get(seed/16384));progress({verifiedBytes:seed+16384,totalBytes:d.lengthBytes,remoteVerifiedBytes:0});progress({verifiedBytes:data.length,totalBytes:d.lengthBytes,remoteVerifiedBytes:data.length-seed-16384});return fetch(d,peers,signal,progress,lease)
   };
   await receiver.download(f.parent.clipId,new AbortController().signal,p=>reports.push(p));const final=reports.at(-1);assert.equal(final.verifiedBytes,f.parent.totalBytes);assert.equal(final.remoteVerifiedBytes,49152-(locallySeeded?16384:0));assert(reports.every((r,i)=>!i||r.verifiedBytes>=reports[i-1].verifiedBytes&&r.remoteVerifiedBytes>=reports[i-1].remoteVerifiedBytes));assert.equal(attempts,2);
  }finally{receiver.clear();f.host.clear()}
 }
});

test('invalidated resume cannot commit an in-memory completed clip',async()=>{
 const f=await fixture(),receiver=createClipRoom(),e=engine(f.hostEngine);
 try{receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>['old'],send:()=>true,canForward:()=>true,changed(){}});receiver.receive('old',JSON.stringify(f.parent));receiver.receive('old',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));const fetch=e.fetch;e.fetch=async(d,...args)=>{const value=await fetch(d,...args);if(d.kind==='media')args[3].invalidate();return value};await assert.rejects(receiver.download(f.parent.clipId,new AbortController().signal),/resume expired before commit/);assert.equal(receiver.has(f.parent.clipId),false);assert.equal(receiver.used,0)}finally{receiver.clear();f.host.clear()}
});


test('primary signed child routes through its admitted parent for remote, resume and local operations',async()=>{
 const f=await fixture(),receiver=createClipRoom(),e=engine(f.hostEngine);let extra=[],fail=true;
 try{hello(f.host,'new');const envelope=await f.host.publishRendition(f.parent,items(200),2000,new AbortController().signal),child=envelope.child;
  receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>['host'],send:()=>true,canForward:()=>true,changed(){}});hello(receiver,'host');receiver.receive('host',JSON.stringify(f.parent));receiver.receive('host',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));receiver.receive('host',JSON.stringify(envelope));receiver.receive('host',JSON.stringify({type:'clip-rendition-have',clipIds:[child.clipId]}));
  const binding=createClipOwnerBinding(()=>receiver.list(),()=>extra,()=>({sourceKey:'other'})),owner=id=>binding.resolveAsset(id,id=>receiver.parentForAsset(id));
  assert.equal(owner(child.clipId).card.clipId,f.parent.clipId);assert.equal(receiver.available(child.clipId),1);assert(receiver.canStageAsset(child.clipId));const fetch=e.fetch;e.fetch=async(d,...args)=>{if(d.kind==='media'&&fail){fail=false;const error=Error('held');markClipResumableError(error);throw error}return fetch(d,...args)};
  await assert.rejects(receiver.download(child.clipId,new AbortController().signal));assert(receiver.canResumeAsset(child.clipId));assert.equal(owner(child.clipId).kind,'primary');await receiver.download(child.clipId,new AbortController().signal);assert(receiver.has(child.clipId));assert.equal(owner(child.clipId).card.clipId,f.parent.clipId);
  extra=[{...f.parent,sourceKey:'other',signature:'different'}];assert.equal(owner(child.clipId),undefined);extra=[];assert.equal(owner(child.clipId),undefined);
 }finally{receiver.clear();f.host.clear()}
});

test('all holders leaving preserves signed captions and local copies; a returning holder restores fetch', async () => {
 const f = await fixture();
 const receiver = createClipRoom();
 const e = engine(f.hostEngine);
 let peers = ['old', 'new'];
 let fetches = 0;
 try {
  const saved = await f.host.publish('Already downloaded', items(500), 2000, new AbortController().signal);
  receiver.attach({roomId:'room', sourceKey:f.identity.publicKey, engine:e, current:()=>true,
   peers:()=>peers, send:()=>true, canForward:()=>true, changed(){}});
  for (const card of [f.parent, saved]) receiver.receive('old', JSON.stringify(card));
  for (const peer of peers) receiver.receive(peer, JSON.stringify({type:'clip-have', clipIds:[f.parent.clipId, saved.clipId]}));
  await receiver.download(saved.clipId, new AbortController().signal);
  const fetch = e.fetch;
  e.fetch = async (...args) => { fetches++; return fetch(...args); };

  peers = [];
  receiver.forgetPeer('old');
  receiver.forgetPeer('new');
  assert.equal(receiver.available(f.parent.clipId), 0);
  assert.equal(receiver.has(f.parent.clipId), false);
  assert.deepEqual(receiver.list().find(c => c.clipId === f.parent.clipId), f.parent);
  assert(f.parent.signature);
  assert.equal(f.parent.caption, 'Moment');
  await assert.rejects(receiver.download(f.parent.clipId, new AbortController().signal), PeerFetchUnavailable);
  assert.equal(fetches, 0);
  assert(receiver.has(saved.clipId));
  assert.deepEqual((await receiver.download(saved.clipId, new AbortController().signal))[1], new Uint8Array(500).fill(3));
  assert.equal(fetches, 0);

  peers = ['old'];
  assert.equal(receiver.available(f.parent.clipId), 0, 'a reconnected peer needs a fresh inventory claim');
  receiver.receive('old', JSON.stringify({type:'clip-have', clipIds:[f.parent.clipId]}));
  assert.equal(receiver.available(f.parent.clipId), 1);
  assert.deepEqual((await receiver.download(f.parent.clipId, new AbortController().signal))[1], new Uint8Array(10000).fill(3));
  assert(receiver.has(f.parent.clipId));
  assert(fetches > 0);
 } finally {
  receiver.clear();
  f.host.clear();
 }
});

test('manifest timeout permits one retry after the same connected holder directly reoffers the same clip',async t=>{
 const f=await fixture(20000),receiver=createClipRoom(),e=engine(f.hostEngine),calls=[],failed=Promise.withResolvers();
 t.after(()=>{receiver.clear();f.host.clear()});
 receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>['old'],send:()=>true,canForward:()=>true,changed(){}});
 receiver.receive('old',JSON.stringify(f.parent));const claim=()=>receiver.receive('old',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));claim();
 const fetch=e.fetch;e.fetch=async(d,peers,signal,progress,lease)=>{if(d.infoHash!==f.parent.manifest.infoHash)return fetch(d,peers,signal,progress,lease);calls.push([...peers]);if(calls.length===1){failed.resolve();throw new PeerFetchTimeout('metadata')}return fetch(d,peers,signal,progress,lease)};
 const result=receiver.download(f.parent.clipId,new AbortController().signal);await failed.promise;await new Promise(resolve=>setImmediate(resolve));
 receiver.confirmHolder('old',f.parent.clipId,f.parent.manifest.sha256);await new Promise(resolve=>setImmediate(resolve));assert.equal(calls.length,1,'tracker confirmation is not a fresh direct offer');
 claim();const parts=await result;assert.deepEqual(calls,[['old'],['old']]);assert.equal(parts[1].length,20000);assert(receiver.has(f.parent.clipId));
});

test('a repeated direct offer does not cause more than one timeout retry',async t=>{
 const f=await fixture(20000),receiver=createClipRoom(),e=engine(f.hostEngine);let calls=0;t.after(()=>{receiver.clear();f.host.clear()});
 receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>['old'],send:()=>true,canForward:()=>true,changed(){}});receiver.receive('old',JSON.stringify(f.parent));const claim=()=>receiver.receive('old',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));claim();
 e.fetch=async()=>{calls++;claim();throw new PeerFetchTimeout('metadata')};await assert.rejects(receiver.download(f.parent.clipId,new AbortController().signal),PeerFetchUnavailable);assert.equal(calls,2);
});

test('deliberate recovery waits for the returning member to offer on its replacement link', {timeout:1500}, async t => {
 const f=await fixture(20000), receiver=createClipRoom(), e=engine(f.hostEngine), lost=Promise.withResolvers();
 const abort=new AbortController(), fetch=e.fetch;
 let identity={}, attempts=0;
 t.after(()=>{abort.abort();receiver.clear();f.host.clear()});
 e.peekPeers=()=>identity?[{id:'old',identity}]:[];
 e.fetch=async(d,peers,signal,progress,lease)=>{
  if(d.infoHash===f.parent.manifest.infoHash&&++attempts===1){lost.resolve();throw new PeerFetchTimeout('metadata')}
  return fetch(d,peers,signal,progress,lease);
 };
 receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>['old'],send:()=>true,canForward:()=>true,changed(){}});
 receiver.receive('old',JSON.stringify(f.parent));
 const claim=()=>receiver.receive('old',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));
 claim();
 const result=receiver.download(f.parent.clipId,abort.signal,undefined,false,{deliberate:true});
 await Promise.race([lost.promise,result]);
 receiver.forgetPeer('old');
 claim();
 identity=undefined;
 receiver.confirmHolder('old',f.parent.clipId,f.parent.manifest.sha256);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(attempts,1,'a recreated inventory needs a live link');
 identity={};
 receiver.confirmHolder('old',f.parent.clipId,f.parent.manifest.sha256);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(attempts,1,'an old direct offer plus a new link does not qualify');
 claim();
 assert.deepEqual(await result,items(20000).map(x=>x.bytes));
 assert.equal(attempts,2);
});

test('deliberate recovery accepts a tracker-confirmed holder with a usable untried link', {timeout:1500}, async t => {
 const f=await fixture(20000), receiver=createClipRoom(), e=engine(f.hostEngine), attempts=[];
 const abort=new AbortController(), fetch=e.fetch, old={};
 let replacement={};
 t.after(()=>{abort.abort();receiver.clear();f.host.clear()});
 e.peekPeers=()=>[{id:'old',identity:old},{id:'new',identity:replacement}];
 e.fetch=async(d,peers,signal,progress,lease)=>{
  if(d.infoHash===f.parent.manifest.infoHash){
   attempts.push([...peers]);
   if(attempts.length===1){
    receiver.receive('new',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));
    replacement={};
    receiver.confirmHolder('new',f.parent.clipId,f.parent.manifest.sha256);
    throw new PeerFetchUnavailable('old left during manifest');
   }
  }
  return fetch(d,peers,signal,progress,lease);
 };
 receiver.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:e,current:()=>true,peers:()=>['old','new'],send:()=>true,canForward:()=>true,changed(){}});
 receiver.receive('old',JSON.stringify(f.parent));
 receiver.receive('old',JSON.stringify({type:'clip-have',clipIds:[f.parent.clipId]}));
 assert.deepEqual(await receiver.download(f.parent.clipId,abort.signal,undefined,false,{deliberate:true}),items(20000).map(x=>x.bytes));
 assert.deepEqual(attempts,[['old'],['new']]);
});

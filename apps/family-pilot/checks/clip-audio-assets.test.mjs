import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {build} from 'esbuild';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const built=await build({stdin:{contents:"export {PartialSupplierUnresponsive} from './src/peer-fetch-errors';export * from './src/clip-audio-asset-contract';export * from './src/clip-audio-assets';export * from './src/clip-contract';export {createSourceIdentity,randomKey} from './src/authority';export {buildObjectInfo} from './src/object-integrity';",resolveDir:process.cwd(),sourcefile:'audio-test.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,
  plugins:[{name:'inspection-boundary',setup(b){b.onResolve({filter:/^\.\/clip-audio-asset-source$/},()=>({path:'inspector',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:'export const inspectClipAudioAsset=(...args)=>globalThis.__inspectAudio(...args)',loader:'js'}))}}]});
const {PartialSupplierUnresponsive,createClipAudioAssets,signClipAudioAssetCard,validateClipAudioAssetCard,signClipCard,createSourceIdentity,randomKey,buildObjectInfo}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const hex=b=>Buffer.from(b).toString('hex');
const hash=async(alg,b)=>hex(await crypto.subtle.digest(alg,b));
function engine(remote){
  const cache=new Map();let fetches=0;
  return {cache,get fetches(){return fetches},peek:id=>cache.has(id),inspectCache:id=>cache.has(id),drop:id=>cache.delete(id),
    async put(input){const bytes=input.bytes.slice(),{info}=await buildObjectInfo(bytes);const descriptor={kind:input.kind,track:input.track,sequence:input.sequence,mediaStartMs:input.mediaStartMs,durationMs:input.durationMs,mime:input.mime,codecConfigId:input.codecConfigId,lengthBytes:bytes.length,infoHash:await hash('SHA-1',info),sha256:await hash('SHA-256',bytes)};cache.set(descriptor.infoHash,bytes);return descriptor},
    async fetch(d){fetches++;const bytes=cache.get(d.infoHash)||remote?.cache.get(d.infoHash);if(!bytes)throw Error('missing');cache.set(d.infoHash,bytes.slice());return bytes.slice()}};
}
async function setup(canOfferPost){
  globalThis.__inspectAudio=async bytes=>{if(bytes[0]===99)throw Error('invalid audio');return {durationMs:9000}};
  const identity=await createSourceIdentity(),now=Date.now(),parent=await signClipCard({type:'clip-card',version:'semk2-clip/1',roomId:'room',sourceKey:identity.publicKey,clipId:randomKey(),caption:'parent',issuedAtMs:now,expiresAtMs:now+120000,durationMs:10000,totalBytes:5,objectCount:2,manifest:{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'application/vnd.same-end.clip+json',codecConfigId:'clip-manifest/1',lengthBytes:100,infoHash:'a'.repeat(40),sha256:'b'.repeat(64)}},identity.privateKey);
  const hostEngine=engine(),guestEngine=engine(hostEngine),host=createClipAudioAssets(),guest=createClipAudioAssets(),wires=[];
  let parentLive=true,forward=true;
  const common={roomId:'room',sourceKey:identity.publicKey,current:()=>true,card:id=>parentLive&&id===parent.clipId?parent:undefined,changed(){},canForward:()=>forward,canOfferPost};
  host.attach({...common,engine:hostEngine,privateKey:identity.privateKey,peers:()=>['guest'],send:(_p,raw)=>{wires.push(JSON.parse(raw));return true}});
  guest.attach({...common,engine:guestEngine,peers:()=>['host'],send:()=>true});
  return {identity,parent,hostEngine,guestEngine,host,guest,wires,set parentLive(v){parentLive=v},set forward(v){forward=v}};
}
const publish=f=>f.host.publish(f.parent,{bytes:Uint8Array.of(1,2,3),durationMs:9000},new AbortController().signal);

test('signed asset is parent bound and rejects forgery, wrong schema, codec and expiry',async()=>{
 const f=await setup(),card=await publish(f);validateClipAudioAssetCard(card,'room',f.identity.publicKey,f.parent);
 for(const bad of [{...card,manifestSha256:'c'.repeat(64)},{...card,durationMs:1},{...card,signature:'A'.repeat(86)},
   {...card,audioDescriptor:{...card.audioDescriptor,mime:'video/mp4'}},{...card,audioDescriptor:{...card.audioDescriptor,lengthBytes:3*1024*1024+1}},{...card,extra:1}])
   assert.throws(()=>validateClipAudioAssetCard(bad,'room',f.identity.publicKey,f.parent));
 assert.throws(()=>validateClipAudioAssetCard(card,'room',f.identity.publicKey,f.parent,card.expiresAtMs));
 const other=await createSourceIdentity();assert.throws(()=>validateClipAudioAssetCard(card,'room',other.publicKey,f.parent));
 f.host.clear();f.guest.clear();
});

test('asset metadata does not download video; explicit audio fetch verifies before forwarding',async()=>{
 const f=await setup(),card=await publish(f);f.guest.receive('host',JSON.stringify(card));assert.equal(f.guestEngine.fetches,0);
 f.guest.receive('host',JSON.stringify({type:'clip-audio-asset-have',clipIds:[card.clipId]}));
 assert.deepEqual([...await f.guest.download(card.clipId,new AbortController().signal)],[1,2,3]);
 assert.equal(f.guestEngine.fetches,1);assert(f.guest.has(card.clipId));assert(f.guest.canServeHash(card.audioDescriptor.infoHash));
 f.forward=false;assert.equal(f.guest.canServeHash(card.audioDescriptor.infoHash),false);assert.equal(await f.guest.authorizeObject(card.audioDescriptor.infoHash),false);
 f.host.clear();f.guest.clear();
});

test('cache eviction withdraws and remote availability expires without touching cache',async()=>{
 const f=await setup(),card=await publish(f);f.guest.receive('host',JSON.stringify(card));f.guest.receive('host',JSON.stringify({type:'clip-audio-asset-have',clipIds:[card.clipId]}));
 assert.equal(f.guest.available(card.clipId),1);f.wires.length=0;f.hostEngine.cache.delete(card.audioDescriptor.infoHash);f.host.tick();
 assert.equal(f.host.has(card.clipId),false);assert(f.wires.some(m=>m.type==='clip-audio-asset-withdraw'&&m.clipIds.includes(card.clipId)));
 const now=Date.now;try{const before=now();Date.now=()=>before+30001;assert.equal(f.guest.available(card.clipId),0)}finally{Date.now=now;f.host.clear();f.guest.clear()}
});

test('invalid audio and duration mismatch cannot be signed or advertised',async()=>{
 const f=await setup();await assert.rejects(f.host.publish(f.parent,{bytes:Uint8Array.of(99),durationMs:9000},new AbortController().signal),/invalid audio/);
 await assert.rejects(f.host.publish(f.parent,{bytes:Uint8Array.of(1),durationMs:8000},new AbortController().signal),/duration/);
 assert.equal(f.host.list().length,0);assert.equal(f.wires.length,0);f.host.clear();f.guest.clear();
});

test('parent removal revokes local audio and rejects stale queued claims',async()=>{
 const f=await setup(),card=await publish(f),have=JSON.stringify({type:'clip-audio-asset-have',clipIds:[card.clipId]});
 assert(f.host.canSend('guest',have));f.parentLive=false;assert.equal(f.host.has(card.clipId),false);
 assert.equal(f.host.canSend('guest',have),false);assert.equal(f.host.canServeHash(card.audioDescriptor.infoHash),false);
 f.host.clear();f.guest.clear();
});

test('a page can revoke audio offers and objects independently of the retained video parent',async()=>{
 let offer=true;
 const f=await setup(()=>offer),card=await publish(f),hash=card.audioDescriptor.infoHash;
 const inventory=JSON.stringify({type:'clip-audio-asset-have',clipIds:[card.clipId]});
 assert.equal(f.host.canSend('guest',inventory),true);
 assert.equal(f.host.canServeHash(hash),true);
 offer=false;
 assert.equal(f.host.canSend('guest',JSON.stringify(card)),false);
 assert.equal(f.host.canSend('guest',inventory),false);
 assert.equal(f.host.canServeHash(hash),false);
 assert.equal(await f.host.authorizeObject(hash),false);
 f.host.clear();f.guest.clear();
});

test('old generation cannot drop a replacement engine object after a delayed put',async()=>{
 const f=await setup(),old=f.hostEngine,put=old.put.bind(old);let enter,release,descriptor;
 const entered=new Promise(r=>enter=r),gate=new Promise(r=>release=r);old.put=async data=>{descriptor=await put(data);enter();await gate;return descriptor};
 const task=publish(f);await entered;f.host.detach();const replacement=engine();
 f.host.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:replacement,privateKey:f.identity.privateKey,current:()=>true,
  card:id=>id===f.parent.clipId?f.parent:undefined,peers:()=>['guest'],send:()=>true,changed(){},canForward:()=>true});
 replacement.cache.set(descriptor.infoHash,Uint8Array.of(1,2,3));release();await assert.rejects(task,{name:'AbortError'});
 assert(replacement.cache.has(descriptor.infoHash));f.host.clear();f.guest.clear();
});

test('shared engine object survives parent expiry when another owner retains it',async()=>{
 const f=await setup(),card=await publish(f),hash=card.audioDescriptor.infoHash;
 f.host.detach();f.host.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:f.hostEngine,privateKey:f.identity.privateKey,current:()=>true,
  card:id=>f.parentLive&&id===f.parent.clipId?f.parent:undefined,peers:()=>[],send:()=>true,changed(){},canForward:()=>true,keepObject:h=>h===hash});
 f.parentLive=false;f.host.list();assert(f.hostEngine.cache.has(hash));f.host.clear();f.guest.clear();
});

test('rejected asset inspection never turns fetched bytes into an advertised copy',async()=>{
 const f=await setup(),now=Date.now();const d=await f.hostEngine.put({kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'audio/mp4; codecs="mp4a.40.2"',codecConfigId:'semk2-audio-asset/1',bytes:Uint8Array.of(99)});
 const card=await signClipAudioAssetCard({type:'clip-audio-asset-card',version:'semk2-audio-asset/1',roomId:'room',sourceKey:f.identity.publicKey,clipId:f.parent.clipId,manifestSha256:f.parent.manifest.sha256,issuedAtMs:now,expiresAtMs:f.parent.expiresAtMs,durationMs:9000,audioDescriptor:d},f.identity.privateKey);
 f.guest.receive('host',JSON.stringify(card));f.guest.receive('host',JSON.stringify({type:'clip-audio-asset-have',clipIds:[card.clipId]}));
 await assert.rejects(f.guest.download(card.clipId,new AbortController().signal),/invalid audio/);
 assert.equal(f.guest.has(card.clipId),false);assert.equal(f.guestEngine.cache.has(d.infoHash),false);f.host.clear();f.guest.clear();
});

test('asset metadata is limited to 64 valid parents and admits a new card after parent removal',async()=>{
 const f=await setup(),first=await publish(f),parents=new Map([[f.parent.clipId,f.parent]]),cards=[first];
 const {signature:unused,...base}=f.parent;const {signature:assetSignature,...assetBase}=first;
 for(let i=1;i<65;i++){
  const parent=await signClipCard({...base,clipId:randomKey()},f.identity.privateKey);parents.set(parent.clipId,parent);
  cards.push(await signClipAudioAssetCard({...assetBase,clipId:parent.clipId,manifestSha256:parent.manifest.sha256},f.identity.privateKey));
 }
 const guest=createClipAudioAssets();guest.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:f.guestEngine,current:()=>true,
  card:id=>parents.get(id),peers:()=>['host'],send:()=>true,changed(){},canForward:()=>true});
 // Each peer's receive rate is bounded; simulate subsequent ten-second windows.
 const realNow=Date.now;let now=realNow();try{Date.now=()=>now;
  for(let i=0;i<cards.length;i++){if(i===35)now+=10000;guest.receive('host',JSON.stringify(cards[i]))}
  assert.equal(guest.list().length,64);assert.equal(guest.get(cards[64].clipId),undefined);
  parents.delete(cards[0].clipId);guest.receive('host',JSON.stringify(cards[64]));assert.equal(guest.list().length,64);
  assert(guest.get(cards[64].clipId));
 }finally{Date.now=realNow;guest.clear();f.host.clear();f.guest.clear()}
});

test('control frames enforce UTF-8 size and stale withdrawal cannot override a live copy',async()=>{
 const f=await setup(),card=await publish(f),id=card.clipId;
 assert.equal(f.host.canSend('guest',JSON.stringify({type:'clip-audio-asset-withdraw',clipIds:[id]})),false);
 assert.equal(f.host.canSend('guest',JSON.stringify({type:'clip-audio-asset-have',clipIds:[id]})),true);
 assert.equal(f.guest.receive('host',JSON.stringify({type:'clip-audio-asset-have',clipIds:['🎧'.repeat(2000)]})),false);
 f.host.clear();f.guest.clear();
});

test('a changed signed duplicate never replaces the accepted asset for its parent',async()=>{
 const f=await setup(),card=await publish(f);f.guest.receive('host',JSON.stringify(card));
 const {signature,...unsigned}=card;
 const changed=await signClipAudioAssetCard({...unsigned,durationMs:8999},f.identity.privateKey);
 f.guest.receive('host',JSON.stringify(changed));assert.equal(f.guest.get(card.clipId).durationMs,card.durationMs);
 assert.equal(f.guest.list().length,1);f.host.clear();f.guest.clear();
});

test('a delayed download from an old room cannot remove a same-hash object in a replacement engine',async()=>{
 const f=await setup(),card=await publish(f),original=f.guestEngine.fetch.bind(f.guestEngine);
 f.guest.receive('host',JSON.stringify(card));f.guest.receive('host',JSON.stringify({type:'clip-audio-asset-have',clipIds:[card.clipId]}));
 let enter,release;const entered=new Promise(r=>enter=r),gate=new Promise(r=>release=r);
 f.guestEngine.fetch=async(...args)=>{const bytes=await original(...args);enter();await gate;return bytes};
 const task=f.guest.download(card.clipId,new AbortController().signal);await entered;f.guest.detach();const next=engine();
 f.guest.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:next,current:()=>true,card:id=>id===f.parent.clipId?f.parent:undefined,
  peers:()=>['host'],send:()=>true,changed(){},canForward:()=>true});
 next.cache.set(card.audioDescriptor.infoHash,Uint8Array.of(1,2,3));release();await assert.rejects(task,{name:'AbortError'});
 assert(next.cache.has(card.audioDescriptor.infoHash));f.host.clear();f.guest.clear();
});

test('local-only audio rejects a missing cache even with a connected supplier',async()=>{
 const f=await setup(),card=await publish(f);try{
  f.guest.receive('host',JSON.stringify(card));f.guest.receive('host',JSON.stringify({type:'clip-audio-asset-have',clipIds:[card.clipId]}));
  await assert.rejects(f.guest.download(card.clipId,new AbortController().signal,true),/no longer local/);assert.equal(f.guestEngine.fetches,0);
  await f.guest.download(card.clipId,new AbortController().signal);assert(f.guest.has(card.clipId));
  f.guestEngine.cache.delete(card.audioDescriptor.infoHash);
  await assert.rejects(f.guest.download(card.clipId,new AbortController().signal,true),/no longer local/);assert.equal(f.guestEngine.fetches,1);
 }finally{f.host.clear();f.guest.clear()}
});

test('local audio inspection counts admitted cached assets without fetching or evicting',async()=>{const f=await setup();try{assert.deepEqual(f.host.inspectLocal(),{count:0,bytes:0});const card=await publish(f);assert.deepEqual(f.host.inspectLocal(),{count:1,bytes:3});assert.equal(f.hostEngine.fetches,0);f.hostEngine.cache.delete(card.audioDescriptor.infoHash);assert.deepEqual(f.host.inspectLocal(),{count:0,bytes:0})}finally{f.host.clear();f.guest.clear()}});


test('verified local audio survives detach but respects parent, authority and deletion',async()=>{
 const f=await setup(),card=await publish(f),signal=new AbortController().signal;let authorised=true;
 f.host.detach();f.hostEngine.cache.clear();assert.equal(f.host.hasLocal(card.clipId),true);
 assert.deepEqual([...await f.host.readLocal(card.clipId,signal,()=>authorised)],[1,2,3]);assert.equal(f.hostEngine.fetches,0);
 authorised=false;await assert.rejects(f.host.readLocal(card.clipId,signal,()=>authorised),{name:'AbortError'});
 authorised=true;f.host.clearLocal();assert.equal(f.host.hasLocal(card.clipId),false);await assert.rejects(f.host.readLocal(card.clipId,signal,()=>authorised));
 f.host.clear();f.guest.clear();
});

test('restored bytes require exact signed card, integrity and current authority',async()=>{
 const f=await setup(),card=await publish(f),bytes=Uint8Array.of(1,2,3);let allowed=true;
 f.guest.restore(card);await assert.rejects(f.guest.restoreLocal(card,Uint8Array.of(2,2,3),()=>allowed));assert.equal(f.guest.hasLocal(card.clipId),false);
 await f.guest.restoreLocal(card,bytes,()=>allowed);assert.deepEqual([...await f.guest.readLocal(card.clipId,new AbortController().signal,()=>allowed)],[1,2,3]);f.guest.clearLocal();allowed=false;
 await assert.rejects(f.guest.restoreLocal(card,bytes,()=>allowed));assert.equal(f.guest.hasLocal(card.clipId),false);f.host.clear();f.guest.clear();
});

test('large signed audio forwards verified fragments during download and verifies full audio before playback',async()=>{
 const f=await setup(),bytes=new Uint8Array(150000);for(let i=0;i<bytes.length;i++)bytes[i]=(i*31+(i>>11))%251+1;
 const card=await f.host.publish(f.parent,{bytes,durationMs:9000},new AbortController().signal);
 const frag=f.wires.find(x=>x.type==='clip-audio-fragment-card'),have=f.wires.find(x=>x.type==='clip-audio-fragment-have');assert(frag&&have);assert.deepEqual(have.indices,[0,1,2]);
 f.guest.receive('host',JSON.stringify(card));f.guest.receive('host',JSON.stringify({...frag,audioSha256:'f'.repeat(64)}));f.guest.receive('host',JSON.stringify(frag));f.guest.receive('host',JSON.stringify(have));
 const sent=[],fetch=f.guestEngine.fetch.bind(f.guestEngine);let release,entered;const gate=new Promise(r=>release=r),ready=new Promise(r=>entered=r);let calls=0;
 f.guest.detach();f.guest.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:f.guestEngine,current:()=>true,card:id=>id===f.parent.clipId?f.parent:undefined,changed(){},canForward:()=>true,peers:()=>['host'],send:(_p,raw)=>{sent.push(JSON.parse(raw));return true}});
 f.guest.receive('host',JSON.stringify(frag));f.guest.receive('host',JSON.stringify(have));
 f.guestEngine.fetch=async(...args)=>{calls++;if(calls===3){entered();await gate}return fetch(...args)};
 const task=f.guest.download(card.clipId,new AbortController().signal);await ready;
 const partial=sent.find(x=>x.type==='clip-audio-fragment-have'&&x.indices.length===1);assert.deepEqual(partial?.indices,[0]);assert.equal(f.guest.has(card.clipId),false);
 release();assert.deepEqual(await task,bytes);assert(f.guest.has(card.clipId));assert(sent.some(x=>x.type==='clip-audio-fragment-have'&&x.indices.length===3));
 f.guest.detach();assert.equal(f.guest.canServeHash(frag.manifest.infoHash),false);f.host.clear();f.guest.clear();
});

test('cancelled audio fragment transfer withdraws forwarding authority',async()=>{
 const f=await setup(),bytes=new Uint8Array(70000).map((_,i)=>i%251+1);const card=await f.host.publish(f.parent,{bytes,durationMs:9000},new AbortController().signal);
 const frag=f.wires.find(x=>x.type==='clip-audio-fragment-card'),have=f.wires.find(x=>x.type==='clip-audio-fragment-have');for(const m of [card,frag,have])f.guest.receive('host',JSON.stringify(m));
 const fetch=f.guestEngine.fetch.bind(f.guestEngine);let enter,release,calls=0;const entered=new Promise(r=>enter=r),gate=new Promise(r=>release=r);f.guestEngine.fetch=async(...args)=>{if(++calls===3){enter();await gate}return fetch(...args)};
 const abort=new AbortController(),task=f.guest.download(card.clipId,abort.signal);await entered;abort.abort();release();await assert.rejects(task,{name:'AbortError'});assert.equal(f.guest.canServeHash(frag.manifest.infoHash),false);f.host.clear();f.guest.clear();
});

test('a second viewer prefers an independently verified fragment from an incomplete viewer',async()=>{
 const f=await setup(),bytes=new Uint8Array(150000).map((_,i)=>(i*31+(i>>11))%251+1),card=await f.host.publish(f.parent,{bytes,durationMs:9000},new AbortController().signal);
 const frag=f.wires.find(x=>x.type==='clip-audio-fragment-card'),hostHave=f.wires.find(x=>x.type==='clip-audio-fragment-have');for(const m of [card,frag,hostHave])f.guest.receive('host',JSON.stringify(m));
 const partial=[],fetch=f.guestEngine.fetch.bind(f.guestEngine);let entered,release,calls=0;const ready=new Promise(r=>entered=r),gate=new Promise(r=>release=r);
 f.guest.detach();f.guest.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:f.guestEngine,selfId:'',current:()=>true,card:id=>id===f.parent.clipId?f.parent:undefined,changed(){},canForward:()=>true,peers:()=>['host'],send:(_p,raw)=>{partial.push(JSON.parse(raw));return true}});
 f.guest.receive('host',JSON.stringify(frag));f.guest.receive('host',JSON.stringify(hostHave));f.guestEngine.fetch=async(...args)=>{if(++calls===3){entered();await gate}return fetch(...args)};
 const first=f.guest.download(card.clipId,new AbortController().signal);await ready;const claim=partial.find(x=>x.type==='clip-audio-fragment-have'&&x.indices.length===1);assert.deepEqual(claim.indices,[0]);
 const thirdEngine=engine(),third=createClipAudioAssets(),routes=[];thirdEngine.fetch=async(d,ids)=>{const peer=ids[0],source=peer==='guest'?f.guestEngine:f.hostEngine;routes.push({peer,hash:d.infoHash});const data=source.cache.get(d.infoHash);if(!data)throw Error('missing');thirdEngine.cache.set(d.infoHash,data.slice());return data.slice()};
 third.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:thirdEngine,selfId:'',current:()=>true,card:id=>id===f.parent.clipId?f.parent:undefined,changed(){},canForward:()=>true,peers:()=>['host','guest'],send:()=>true});
 for(const m of [card,frag,hostHave])third.receive('host',JSON.stringify(m));third.receive('guest',JSON.stringify(frag));third.receive('guest',JSON.stringify(claim));
 assert.deepEqual(await third.download(card.clipId,new AbortController().signal),bytes);assert.equal(third.fragmentStats().partialObjects,1);assert.equal(third.fragmentStats().partialBytes,65536);assert(routes.some(x=>x.peer==='guest'));assert.equal(f.guest.has(card.clipId),false);
 release();await first;third.clear();f.guest.clear();f.host.clear();
});

test('missing fragment sources fall back to the legacy complete signed audio',async()=>{
 const f=await setup(),bytes=new Uint8Array(70000).map((_,i)=>i%251+1),card=await f.host.publish(f.parent,{bytes,durationMs:9000},new AbortController().signal),frag=f.wires.find(x=>x.type==='clip-audio-fragment-card');
 for(const m of [card,frag,{type:'clip-audio-fragment-have',clipId:card.clipId,audioSha256:card.audioDescriptor.sha256,indices:[]},{type:'clip-audio-asset-have',clipIds:[card.clipId]}])f.guest.receive('host',JSON.stringify(m));
 assert.deepEqual(await f.guest.download(card.clipId,new AbortController().signal),bytes);assert(f.guest.has(card.clipId));assert.equal(f.guest.fragmentStats().partialObjects,0);assert.equal(f.guest.canServeHash(frag.manifest.infoHash),false);f.guest.clear();f.host.clear();
});

test('an unresponsive partial audio supplier starts the next attempt with a fresh object lease',async t=>{
 const f=await setup();t.after(()=>{f.guest.clear();f.host.clear()});
 const bytes=Uint8Array.from({length:150000},(_,i)=>i%251);
 const card=await f.host.publish(f.parent,{bytes,durationMs:9000},new AbortController().signal);
 f.guest.detach();f.guest.attach({selfId:'',roomId:'room',sourceKey:f.identity.publicKey,
   engine:f.guestEngine,current:()=>true,card:()=>f.parent,changed(){},canForward:()=>true,peers:()=>['host','helper'],send:()=>true});
 for(const m of f.wires)f.guest.receive('host',JSON.stringify(m));
 const offer=f.wires.find(m=>m.type==='clip-audio-fragment-have');
 f.guest.receive('helper',JSON.stringify({...offer,indices:[0]}));
 const fetch=f.guestEngine.fetch.bind(f.guestEngine);let stalledHash,cleanRetry=false;
 f.guestEngine.fetch=async(d,peers,signal,progress,lease)=>{
   if(peers[0]==='helper'){stalledHash=d.infoHash;assert(lease.put(0,Uint8Array.of(12)));throw new PartialSupplierUnresponsive()}
   if(stalledHash===d.infoHash){assert.equal(lease.get(0),undefined);cleanRetry=true}
   return fetch(d,peers,signal,progress,lease);
 };
 assert.deepEqual(await f.guest.download(card.clipId,new AbortController().signal),bytes);
 assert(cleanRetry);
});

test('keyed audio reads validate only their own parent and keep revocation and claim expiry live',async()=>{
 const f=await setup(),first=await publish(f),parents=new Map([[f.parent.clipId,f.parent]]),cards=[first];
 const {signature:_p,...parentBase}=f.parent,{signature:_a,...assetBase}=first;
 for(let i=1;i<30;i++){const parent=await signClipCard({...parentBase,clipId:randomKey()},f.identity.privateKey);parents.set(parent.clipId,parent);cards.push(await signClipAudioAssetCard({...assetBase,clipId:parent.clipId,manifestSha256:parent.manifest.sha256},f.identity.privateKey))}
 let lookups=0,changed=0;const guest=createClipAudioAssets();guest.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:f.guestEngine,current:()=>true,card:id=>{lookups++;return parents.get(id)},peers:()=>['host'],send:()=>true,changed(){changed++},canForward:()=>true});
 try{
  for(const card of cards)guest.receive('host',JSON.stringify(card));for(let i=0;i<cards.length;i+=8)guest.receive('host',JSON.stringify({type:'clip-audio-asset-have',clipIds:cards.slice(i,i+8).map(c=>c.clipId)}));
  lookups=0;for(const card of cards){assert.equal(guest.get(card.clipId)?.signature,card.signature);assert.equal(guest.available(card.clipId),1);assert.equal(guest.has(card.clipId),false)}
  assert.equal(lookups,90,'each of 90 reads validates one parent rather than all 30');
  lookups=0;assert.equal(guest.has('missing'),false);assert.equal(lookups,0,'a missing key does not scan other parents');
  const victim=cards[5];parents.delete(victim.clipId);assert.equal(guest.get(victim.clipId),undefined);assert.equal(guest.available(victim.clipId),0);assert.equal(guest.canServeHash(victim.audioDescriptor.infoHash),false);
  const forged=cards[6],oldParent=parents.get(forged.clipId);parents.set(forged.clipId,{...oldParent,caption:'altered without re-signing'});assert.equal(guest.get(forged.clipId),undefined,'mutated parent is revalidated on its next read');
  const unexpired=cards[7];assert.equal(guest.available(unexpired.clipId),1);const clock=Date.now;try{const t=clock();Date.now=()=>t+30001;const before=changed;assert.equal(guest.available(unexpired.clipId),0,'availability expires on the keyed read');assert(changed>before)}finally{Date.now=clock}
  assert(Object.isFrozen(guest.get(cards[8].clipId)));assert(Object.isFrozen(guest.get(cards[8].clipId).audioDescriptor));
 }finally{guest.clear();f.host.clear();f.guest.clear()}
});

test('keyed read immediately withdraws an evicted local copy',async()=>{
 const f=await setup(),card=await publish(f);try{f.wires.length=0;f.hostEngine.cache.delete(card.audioDescriptor.infoHash);assert.equal(f.host.has(card.clipId),false);assert(f.wires.some(m=>m.type==='clip-audio-asset-withdraw'&&m.clipIds.includes(card.clipId)));assert.equal(f.host.canServeHash(card.audioDescriptor.infoHash),false)}finally{f.host.clear();f.guest.clear()}
});

test('verified restored audio is reseeded for connected peers',async()=>{
 const f=await setup(),card=await publish(f),bytes=Uint8Array.of(1,2,3),sent=[];
 try{
  f.guest.detach();f.guest.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:f.guestEngine,current:()=>true,card:()=>f.parent,changed(){},canForward:()=>true,peers:()=>['host'],send:(_p,raw)=>{sent.push(JSON.parse(raw));return true}});
  await f.guest.restoreLocal(card,bytes,()=>true);
  assert(f.guest.has(card.clipId));assert(f.guest.canServeHash(card.audioDescriptor.infoHash));
  assert(sent.some(m=>m.type==='clip-audio-asset-have'&&m.clipIds.includes(card.clipId)));
 }finally{f.guest.clear();f.host.clear()}
});

test('restore keeps verified local playback when peer cache cannot retain audio',async()=>{
 const f=await setup(),card=await publish(f),sent=[];
 try{
  f.guest.detach();f.guest.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:f.guestEngine,current:()=>true,card:()=>f.parent,changed(){},canForward:()=>true,peers:()=>['host'],send:(_p,raw)=>{sent.push(JSON.parse(raw));return true}});
  f.guestEngine.put=async()=>{throw Error('cache full')};
  await f.guest.restoreLocal(card,Uint8Array.of(1,2,3),()=>true);
  assert.deepEqual([...await f.guest.readLocal(card.clipId,new AbortController().signal,()=>true)],[1,2,3]);
  assert.equal(f.guest.has(card.clipId),false);assert.equal(f.guest.canServeHash(card.audioDescriptor.infoHash),false);assert(!sent.some(m=>m.type==='clip-audio-asset-have'));
 }finally{f.guest.clear();f.host.clear()}
});

test('restored audio is advertised only when forwarding is permitted',async()=>{
 const f=await setup(),card=await publish(f);try{
  f.forward=false;await f.guest.restoreLocal(card,Uint8Array.of(1,2,3),()=>true);
  assert(f.guest.has(card.clipId));assert.equal(f.guest.canServeHash(card.audioDescriptor.infoHash),false);
  assert.equal(f.guest.canSend('host',JSON.stringify({type:'clip-audio-asset-have',clipIds:[card.clipId]})),false);
  f.forward=true;assert(f.guest.canServeHash(card.audioDescriptor.infoHash));
 }finally{f.guest.clear();f.host.clear()}
});

test('restore fences delayed cache writes after revoke, detach, parent loss or local opt-out',async()=>{
 for(const action of ['revoke','detach','parent','optout']){
  const f=await setup(),card=await publish(f),sent=[],put=f.guestEngine.put.bind(f.guestEngine);let allowed=true,enter,release;
  const entered=new Promise(r=>enter=r),gate=new Promise(r=>release=r);
  try{
   let parentLive=true;
   f.guest.detach();f.guest.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:f.guestEngine,current:()=>true,card:id=>parentLive&&id===f.parent.clipId?f.parent:undefined,changed(){},canForward:()=>true,peers:()=>['host'],send:(_p,raw)=>{sent.push(JSON.parse(raw));return true}});
   f.guestEngine.put=async input=>{const result=await put(input);enter();await gate;return result};
   const pending=f.guest.restoreLocal(card,Uint8Array.of(1,2,3),()=>allowed);await entered;
   if(action==='revoke')allowed=false;else if(action==='detach')f.guest.detach();else if(action==='parent')parentLive=false;else {allowed=false;f.guest.clearLocal();allowed=true}
   release();await assert.rejects(pending,{name:'AbortError'});
   assert.equal(f.guest.canServeHash(card.audioDescriptor.infoHash),false,action);assert(!sent.some(m=>m.type==='clip-audio-asset-have'),action);
   if(action==='optout')assert.equal(f.guest.hasLocal(card.clipId),false);
  }finally{f.guest.clear();f.host.clear()}
 }
});

test('delayed restored audio cannot drop a replacement or shared cache object',async()=>{
 for(const replacement of [true,false]){
  const f=await setup(),card=await publish(f),put=f.guestEngine.put.bind(f.guestEngine);let enter,release;
  const entered=new Promise(r=>enter=r),gate=new Promise(r=>release=r);
  try{
   f.guest.detach();f.guest.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:f.guestEngine,current:()=>true,card:()=>f.parent,changed(){},canForward:()=>true,peers:()=>[],send:()=>true,keepObject:()=>!replacement});
   f.guestEngine.put=async input=>{const result=await put(input);enter();await gate;return result};let allowed=true;
   const pending=f.guest.restoreLocal(card,Uint8Array.of(1,2,3),()=>allowed);await entered;
   let target=f.guestEngine;if(replacement){f.guest.detach();target=engine();f.guest.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:target,current:()=>true,card:()=>f.parent,changed(){},canForward:()=>true,peers:()=>[],send:()=>true});target.cache.set(card.audioDescriptor.infoHash,Uint8Array.of(8))}else allowed=false;
   release();await assert.rejects(pending,{name:'AbortError'});assert(target.cache.has(card.audioDescriptor.infoHash));
  }finally{f.guest.clear();f.host.clear()}
 }
});

test('invalid restored audio cannot populate the peer cache',async()=>{
 const f=await setup(),card=await publish(f);try{
  await assert.rejects(f.guest.restoreLocal({...card,signature:'A'.repeat(86)},Uint8Array.of(1,2,3),()=>true));
  await assert.rejects(f.guest.restoreLocal(card,Uint8Array.of(2,2,3),()=>true));
  assert.equal(f.guestEngine.cache.size,0);assert.equal(f.guest.canServeHash(card.audioDescriptor.infoHash),false);
 }finally{f.guest.clear();f.host.clear()}
});

test('restore remains playable when put resolves without retaining the object',async()=>{
 const f=await setup(),card=await publish(f);try{
  const put=f.guestEngine.put.bind(f.guestEngine);f.guestEngine.put=async input=>{const result=await put(input);f.guestEngine.cache.delete(result.infoHash);return result};
  await f.guest.restoreLocal(card,Uint8Array.of(1,2,3),()=>true);
  assert(f.guest.hasLocal(card.clipId));assert.equal(f.guest.has(card.clipId),false);assert.equal(f.guest.canServeHash(card.audioDescriptor.infoHash),false);
 }finally{f.guest.clear();f.host.clear()}
});


test('a stale restore cannot discard a concurrent successful same-hash restore',async()=>{
 const f=await setup(),card=await publish(f),put=f.guestEngine.put.bind(f.guestEngine);let enter,release,calls=0,allowed=true;
 const entered=new Promise(r=>enter=r),gate=new Promise(r=>release=r);
 try{
  f.guestEngine.put=async input=>{const result=await put(input);if(++calls===1){enter();await gate}return result};
  const stale=f.guest.restoreLocal(card,Uint8Array.of(1,2,3),()=>allowed);await entered;
  await f.guest.restoreLocal(card,Uint8Array.of(1,2,3),()=>true);allowed=false;release();await assert.rejects(stale,{name:'AbortError'});
  assert(f.guestEngine.cache.has(card.audioDescriptor.infoHash));assert(f.guest.has(card.clipId));assert(f.guest.canServeHash(card.audioDescriptor.infoHash));
 }finally{f.guest.clear();f.host.clear()}
});

test('an evicted peer object can be reseeded from its signed page copy without inspecting disk media again',async()=>{
 const f=await setup(),card=await publish(f);
 try{
  await f.guest.restoreLocal(card,Uint8Array.of(1,2,3),()=>true);
  assert.equal(f.guest.retainedCopy(card.clipId).seeded,true);
  f.guestEngine.cache.delete(card.audioDescriptor.infoHash);
  assert.equal(f.guest.retainedCopy(card.clipId).seeded,false);
  await assert.rejects(f.guest.restoreLocal({...card,signature:'A'.repeat(86)},undefined,()=>true));
  await assert.rejects(f.guest.restoreLocal(card,undefined,()=>false));
  await f.guest.restoreLocal(card,undefined,()=>true);
  assert.equal(f.guest.retainedCopy(card.clipId).seeded,true);
  f.guest.clearLocal();
  assert.equal(f.guest.retainedCopy(card.clipId),undefined);
  await assert.rejects(f.guest.restoreLocal(card,undefined,()=>true));
 }finally{f.guest.clear();f.host.clear()}
});

test('a same-key signed replacement needs the current parent binding before it can restore',async()=>{
 const f=await setup(),original=await publish(f),bytes=Uint8Array.of(1,2,3);
 try{
  let admitted=f.parent;
  f.guest.attach({roomId:'room',sourceKey:f.identity.publicKey,engine:f.guestEngine,current:()=>true,card:()=>admitted,peers:()=>[],send:()=>true,changed(){},canForward:()=>true});
  await f.guest.restoreLocal(original,bytes,()=>true);
  const {signature,...unsignedParent}=f.parent;
  const replacementParent=await signClipCard({...unsignedParent,caption:'Replacement',manifest:{...f.parent.manifest,sha256:'c'.repeat(64)}},f.identity.privateKey);
  const {signature:oldAudioSignature,...unsignedAudio}=original;
  const replacement=await signClipAudioAssetCard({...unsignedAudio,manifestSha256:replacementParent.manifest.sha256},f.identity.privateKey);
  await assert.rejects(f.guest.restoreLocal(replacement,bytes,()=>true));
  assert.equal(f.guest.retainedCopy(original.clipId).card.signature,original.signature);
  admitted=replacementParent;
  assert.equal(f.guest.retainedCopy(original.clipId),undefined);
  await assert.rejects(f.guest.restoreLocal(original,bytes,()=>true));
  await f.guest.restoreLocal(replacement,bytes,()=>true);
  assert.equal(f.guest.retainedCopy(original.clipId).card.signature,replacement.signature);
 }finally{f.guest.clear();f.host.clear()}
});

test('only verified byte corruption invokes storage repair',async()=>{
 const f=await setup(),card=await publish(f);let repairs=0;
 try{
  const repair=async()=>{repairs++};
  await assert.rejects(f.guest.restoreLocal(card,Uint8Array.of(9,2,3),()=>true,undefined,repair));
  assert.equal(repairs,1);
  await assert.rejects(f.guest.restoreLocal(card,Uint8Array.of(9,2,3),()=>false,undefined,repair));
  globalThis.__inspectAudio=async()=>{throw Error('temporary decoder failure')};
  await assert.rejects(f.guest.restoreLocal(card,Uint8Array.of(1,2,3),()=>true,undefined,repair));
  assert.equal(repairs,1);
 }finally{f.guest.clear();f.host.clear()}
});

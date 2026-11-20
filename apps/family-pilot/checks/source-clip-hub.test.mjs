import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,webcrypto} from 'node:crypto';
import {build} from 'esbuild';
import {makeCommentaryHandler} from '../infra/commentary-handler.mjs';
import {publisherPayload} from '../publisher-contract.mjs';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const built=await build({stdin:{contents:`export {createSourceClipHub} from './src/source-clip-hub';export {createSourceIdentity} from './src/authority';export {buildObjectInfo} from './src/object-integrity';export {createClipAudioAssets} from './src/clip-audio-assets';export {signClipAudioAssetCard} from './src/clip-audio-asset-contract';export {signClipCard} from './src/clip-contract';export {randomKey} from './src/authority';export {signClipAudioProof} from './src/clip-caption-room';export {publisherPostCardDigest,publisherCaptionDigest,publisherAudioDigest} from './src/publisher-post-card';export {markClipResumableError} from './src/audio-safety-cancellation';export {createClipCaptionController} from './src/clip-caption-controller';`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'test-audio-inspector',setup(b){b.onResolve({filter:/^\.\/clip-audio$/},()=>({path:'decode',namespace:'caption-stub'}));b.onResolve({filter:/^\.\/local-transcriber$/},()=>({path:'speech',namespace:'caption-stub'}));b.onLoad({filter:/.*/,namespace:'caption-stub'},args=>({contents:args.path==='decode'?'export const decodeClipAudio=(...args)=>globalThis.__captionPipeline.decode(...args)':'export const localTranscriberPrepared=()=>true;export const acquireLocalSpeechLease=(...args)=>globalThis.__captionPipeline.acquire(...args)',loader:'js'}));b.onResolve({filter:/^\.\/clip-audio-asset-source$/},()=>({path:'inspector',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:'export const inspectClipAudioAsset=async()=>{await globalThis.__sourceAudioGate?.();return {durationMs:2000}}',loader:'js'}))}}]});
const {createSourceClipHub,createSourceIdentity,buildObjectInfo,createClipAudioAssets,signClipAudioAssetCard,signClipCard,randomKey,signClipAudioProof,createClipCaptionController,publisherPostCardDigest,publisherCaptionDigest,publisherAudioDigest,markClipResumableError}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const digest=(name,b)=>createHash(name).update(b).digest('hex');
const input=(kind,sequence,bytes)=>({kind,track:'muxed',sequence,mediaStartMs:0,durationMs:sequence?2000:0,mime:'video/mp4; codecs="avc1.42E01E"',codecConfigId:'test',bytes});
const items=n=>[input('init',0,Uint8Array.of(1,2)),input('media',1,new Uint8Array(n).fill(3))];
function engine(all){const cache=new Map();return {cache,async put(input){const {bytes,...rest}=input,copy=bytes.slice(),info=await buildObjectInfo(copy),d={...rest,lengthBytes:copy.length,infoHash:digest('sha1',info.info),sha256:digest('sha256',copy)};cache.set(d.infoHash,copy);return d},has:id=>cache.has(id),peek:id=>cache.has(id),drop:id=>cache.delete(id),async fetch(d,peers,signal,_progress,lease){if(signal.aborted)throw Error('aborted');const found=cache.get(d.infoHash)||peers.map(p=>all.get(p)?.cache.get(d.infoHash)).find(Boolean);if(!found||digest('sha256',found)!==d.sha256)throw Error('missing or invalid bytes');const bytes=found.slice();lease?.put(0,bytes);cache.set(d.infoHash,bytes);return bytes}}}
test('two independent publishers route only authorized descriptors and survive one departure',async()=>{
 const a=await createSourceIdentity(),b=await createSourceIdentity(),sources=[{member:'a'.repeat(64),sourceKey:a.publicKey,generation:1},{member:'b'.repeat(64),sourceKey:b.publicKey,generation:1}];
 const engines=new Map(),hubs=new Map(),links=new Set(['a','b','v']),allowed=new Set(['a','b']),out=[];const expiresAtMs=Date.now()+120000;let forward=true;
 for(const id of links)engines.set(id,engine(engines));
 for(const id of links){const hub=createSourceClipHub({roomId:'room',expiresAtMs,engine:engines.get(id),current:()=>links.has(id),peers:()=>[...links].filter(x=>x!==id),canForward:()=>forward,send:(to,raw)=>{out.push({from:id,to,raw});return true},mayPublish:(s,peer,local)=>{const who=s.member[0];return allowed.has(who)&&links.has(who)&&(local?id===who:peer===who)},changed(){},added(){}});hubs.set(id,hub);for(const s of sources)hub.register(s,id===s.member[0]?(id==='a'?a.privateKey:b.privateKey):undefined)}
 const drain=()=>{let count=0;while(out.length){if(++count>1000)throw Error('message loop');const m=out.shift();if(links.has(m.to)&&links.has(m.from))hubs.get(m.to).receive(m.from,m.raw)}};
 try{
  for(const id of links)for(const peer of links)if(id!==peer)hubs.get(id).ready(peer);drain();
  const first=await hubs.get('a').publish(sources[0],'Source A',items(11),2000,new AbortController().signal);drain();
  const second=await hubs.get('b').publish(sources[1],'Source B',items(12),2000,new AbortController().signal);drain();
  const viewer=hubs.get('v');assert.equal(viewer.list().length,2);assert.equal(viewer.admission(first.clipId).verifiedComplete,false);assert.equal(viewer.sourceFor(second.clipId).member,sources[1].member);
  assert.equal(viewer.canServeHash(first.manifest.infoHash),false);assert.equal((await viewer.download(first.clipId,new AbortController().signal))[1].length,11);assert.equal(viewer.admission(first.clipId).verifiedComplete,true);assert.equal(viewer.canServeHash(first.manifest.infoHash),true);assert.equal(await viewer.authorizeObject(first.manifest.infoHash),true);
  await viewer.download(second.clipId,new AbortController().signal);const sharedInit=[...engines.get('v').cache.keys()].find(hash=>viewer.clipAssociations(hash).some(c=>c.clipId===first.clipId)&&viewer.clipAssociations(hash).some(c=>c.clipId===second.clipId));assert(sharedInit,'shared init maps to both source clips');forward=false;assert.equal(viewer.clipAssociations(sharedInit).length,0);forward=true;
  const forged=JSON.stringify({type:'source-clip/1',source:sources[1],payload:first});viewer.receive('a',forged);assert.equal(viewer.list().length,2);
  allowed.delete('a');links.delete('a');for(const id of links)hubs.get(id).forgetPeer('a');assert.equal(viewer.has(first.clipId),true);
  const later=await hubs.get('b').publish(sources[1],'B continues',items(13),2000,new AbortController().signal);drain();assert(viewer.list().some(c=>c.clipId===later.clipId));assert.equal((await viewer.download(later.clipId,new AbortController().signal))[1].length,13);
  assert.equal(await viewer.authorizeObject('f'.repeat(40)),false);
 }finally{for(const hub of hubs.values())hub.clear()}
});

test('a revoked or wrong peer cannot admit a new signed descriptor and late capture cannot publish',async()=>{
 const identity=await createSourceIdentity(),source={member:'c'.repeat(64),sourceKey:identity.publicKey,generation:1},engines=new Map(),out=[];let valid=true,release,entered;const seen=new Promise(r=>entered=r),gate=new Promise(r=>release=r);
 const a=engine(engines),b=engine(engines);engines.set('source',a);engines.set('viewer',b);
 const make=(id,eng)=>createSourceClipHub({roomId:'room',expiresAtMs:expires,engine:eng,current:()=>true,peers:()=>id==='source'?['viewer']:['source','attacker'],send:(to,raw)=>{out.push({from:id,to,raw});return true},canForward:()=>true,mayPublish:(_s,peer,local)=>valid&&(local?id==='source':peer==='source'),changed(){},added(){}});
 const expires=Date.now()+120000,producer=make('source',a),viewer=make('viewer',b);producer.register(source,identity.privateKey);viewer.register(source);
 try{
  const first=await producer.publish(source,'First',items(21),2000,new AbortController().signal);
  const descriptor=out.find(m=>JSON.parse(m.raw).payload.type==='clip-card').raw;
  viewer.receive('attacker',descriptor);assert.equal(viewer.list().length,0);
  viewer.receive('source',descriptor);assert.equal(viewer.list().length,1);assert.equal(viewer.admission(first.clipId).verifiedComplete,false);
  out.length=0;const put=a.put;a.put=async input=>{const result=await put(input);entered();await gate;return result};
  const pending=producer.publish(source,'Late',items(22),2000,new AbortController().signal);await seen;valid=false;release();await assert.rejects(pending,/cancelled/i);assert.equal(producer.list().length,1);
  viewer.receive('source',descriptor);assert.equal(viewer.list().length,1);assert.equal(out.some(m=>JSON.parse(m.raw).payload.type==='clip-card'),false);
 }finally{release?.();producer.clear();viewer.clear()}
});

test('rebind preserves locally verified clips and does not turn metadata into bytes',async()=>{
 const identity=await createSourceIdentity(),source={member:'d'.repeat(64),sourceKey:identity.publicKey,generation:1},all=new Map(),e=engine(all),newEngine=engine(all),expiresAtMs=Date.now()+120000;
 const options=eng=>({roomId:'room',expiresAtMs,engine:eng,current:()=>true,peers:()=>[],send:()=>true,canForward:()=>true,mayPublish:()=>true,changed(){},added(){}});
 const hub=createSourceClipHub(options(e));hub.register(source,identity.privateKey);
 try{const card=await hub.publish(source,'Retained',items(15),2000,new AbortController().signal);assert.equal(hub.admission(card.clipId).verifiedComplete,true);hub.detach();await hub.rebind(options(newEngine));assert.equal(hub.has(card.clipId),true);assert.equal(await hub.authorizeObject(card.manifest.infoHash),true);assert.equal(newEngine.has(card.manifest.infoHash),true)}finally{hub.clear()}
});

test('a superseded generation cannot finish publication after a new grant',async()=>{
 const identity=await createSourceIdentity(),first={member:'e'.repeat(64),sourceKey:identity.publicKey,generation:1},second={...first,generation:2},all=new Map(),e=engine(all),expiresAtMs=Date.now()+120000;let generation=1,release,entered;const gate=new Promise(r=>release=r),seen=new Promise(r=>entered=r);
 const hub=createSourceClipHub({roomId:'room',expiresAtMs,engine:e,current:()=>true,peers:()=>[],send:()=>true,canForward:()=>true,mayPublish:s=>s.generation===generation,changed(){},added(){}});hub.register(first,identity.privateKey);
 try{const original=e.put;let once=true;e.put=async input=>{const result=await original(input);if(once){once=false;entered();await gate}return result};const pending=hub.publish(first,'Old generation',items(9),2000,new AbortController().signal);await seen;generation=2;hub.register(second,identity.privateKey);release();await assert.rejects(pending,/cancelled/i);assert.equal(hub.list().length,0);const next=await hub.publish(second,'New generation',items(10),2000,new AbortController().signal);assert.equal(hub.sourceFor(next.clipId).generation,2);assert.equal(hub.admission(next.clipId).verifiedComplete,true)}finally{release?.();hub.clear()}
});

test('repeated regrants preserve old accepted posts without consuming the other publisher slot',async()=>{
 const one=await createSourceIdentity(),two=await createSourceIdentity(),a={member:'f'.repeat(64),sourceKey:one.publicKey,generation:1},b={member:'9'.repeat(64),sourceKey:two.publicKey,generation:1},all=new Map(),e=engine(all);let generation=1;const hub=createSourceClipHub({roomId:'room',expiresAtMs:Date.now()+120000,engine:e,current:()=>true,peers:()=>[],send:()=>true,canForward:()=>true,mayPublish:s=>s.member===a.member?s.generation===generation:true,changed(){},added(){}});hub.register(a,one.privateKey);
 try{const original=await hub.publish(a,'Original',items(8),2000,new AbortController().signal);for(const next of [3,5,7,9]){generation=next;hub.register({...a,generation:next},one.privateKey);const card=await hub.publish({...a,generation:next},`Generation ${next}`,items(next),2000,new AbortController().signal);assert.equal(hub.sourceFor(card.clipId).generation,next)}hub.register(b,two.privateKey);const other=await hub.publish(b,'Another publisher',items(14),2000,new AbortController().signal);assert.equal(hub.sourceFor(original.clipId).generation,1);assert.equal(hub.has(original.clipId),true);assert.equal(hub.sourceFor(other.clipId).member,b.member);assert.equal(hub.list().length,6);assert.throws(()=>hub.register({...a,generation:3},one.privateKey),/Stale/)}finally{hub.clear()}
});

test('ticking refreshes holder claims past thirty seconds and expires them when refresh stops',async()=>{
 const oldDate=Date.now,oldPerf=globalThis.performance;let wall=oldDate(),mono=0;Date.now=()=>wall;Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>mono}});
 const identity=await createSourceIdentity(),source={member:'8'.repeat(64),sourceKey:identity.publicKey,generation:1},engines=new Map(),queue=[],expires=wall+120000;const pe=engine(engines),ve=engine(engines);engines.set('p',pe);engines.set('v',ve);
 const make=(id,eng)=>createSourceClipHub({roomId:'room',expiresAtMs:expires,engine:eng,current:()=>true,peers:()=>[id==='p'?'v':'p'],send:(to,raw)=>{queue.push({from:id,to,raw});return true},canForward:()=>true,mayPublish:(_s,peer,local)=>local?id==='p':peer==='p',changed(){},added(){}});
 const producer=make('p',pe),viewer=make('v',ve);producer.register(source,identity.privateKey);viewer.register(source);const drain=async()=>{for(let cycle=0;cycle<8;cycle++){await Promise.resolve();while(queue.length){const x=queue.shift();(x.to==='p'?producer:viewer).receive(x.from,x.raw)}}};
 try{producer.ready('v');viewer.ready('p');await drain();const card=await producer.publish(source,'Live holder',items(13),2000,new AbortController().signal);await drain();assert.equal(viewer.available(card.clipId),1);for(let i=0;i<4;i++){wall+=11000;mono+=11000;producer.tick();viewer.tick();await drain();assert.equal(viewer.available(card.clipId),1)}wall+=31000;mono+=31000;viewer.tick();await drain();assert.equal(viewer.available(card.clipId),0)}finally{producer.clear();viewer.clear();Date.now=oldDate;Object.defineProperty(globalThis,'performance',{configurable:true,value:oldPerf})}
});

const jpeg=Uint8Array.from(Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDi6KKK+ZP3E//Z','base64'));

test('source-bound still and audio survive unrelated departure and reject forged or revoked additions',async()=>{
 const a=await createSourceIdentity(),b=await createSourceIdentity(),sources=[{member:'a'.repeat(64),sourceKey:a.publicKey,generation:1},{member:'b'.repeat(64),sourceKey:b.publicKey,generation:1}];
 const engines=new Map(),hubs=new Map(),links=new Set(['a','b','v']),allowed=new Set(['a','b']),wire=[],expiresAtMs=Date.now()+120000;
 for(const id of links)engines.set(id,engine(engines));
 for(const id of links){const hub=createSourceClipHub({roomId:'room',expiresAtMs,engine:engines.get(id),current:()=>links.has(id),peers:()=>[...links].filter(x=>x!==id),canForward:()=>true,send:(to,raw)=>{wire.push({from:id,to,raw});return true},mayPublish:(s,peer,local)=>{const who=s.member[0];return allowed.has(who)&&links.has(who)&&(local?id===who:peer===who)},changed(){},added(){}});hubs.set(id,hub);for(const source of sources)hub.register(source,id===source.member[0]?(id==='a'?a.privateKey:b.privateKey):undefined)}
 const drain=()=>{let n=0;while(wire.length){if(++n>2000)throw Error('message loop');const m=wire.shift();if(links.has(m.to)&&links.has(m.from))hubs.get(m.to).receive(m.from,m.raw)}};
 try{
  for(const id of links)for(const peer of links)if(id!==peer)hubs.get(id).ready(peer);drain();
  const ca=await hubs.get('a').publish(sources[0],'A',items(11),2000,new AbortController().signal),cb=await hubs.get('b').publish(sources[1],'B',items(12),2000,new AbortController().signal);drain();
  const v=hubs.get('v'),sig=new AbortController().signal;
  await hubs.get('b').publishStill(sources[1],cb,{bytes:jpeg,width:2,height:2,atMs:100},sig,()=>true);drain();
  await hubs.get('b').publishAudio(sources[1],cb,{bytes:Uint8Array.of(1,2,3),durationMs:2000},sig,()=>true);drain();
  assert.equal(v.images().length,1);assert.equal(v.audios().length,1);assert.equal(v.images()[0].sourceKey,b.publicKey);assert.equal(v.audios()[0].sourceKey,b.publicKey);assert.equal(v.imageAvailable(cb.clipId),1);assert.equal(v.audioAvailable(cb.clipId),1);
  assert.deepEqual(await v.imageDownload(cb.clipId,sig),jpeg);assert.deepEqual([...await v.audioDownload(cb.clipId,sig)],[1,2,3]);
  const tampered={type:'source-asset/1',source:sources[1],payload:{...v.images()[0],width:3}};v.receive('a',JSON.stringify(tampered));assert.equal(v.images().length,1);
  allowed.delete('a');links.delete('a');for(const id of links)hubs.get(id).forgetPeer('a');assert(v.imageHas(cb.clipId));assert(v.audioHas(cb.clipId));assert.equal(v.sourceFor(ca.clipId).member,sources[0].member);
  allowed.delete('b');await assert.rejects(hubs.get('b').publishStill(sources[1],cb,{bytes:jpeg,width:2,height:2,atMs:300},sig,()=>true,true),/authorization/);
 }finally{for(const hub of hubs.values())hub.clear()}
});

test('source enrichments share a bounded budget with existing room assets',async()=>{
 const identity=await createSourceIdentity(),source={member:'d'.repeat(64),sourceKey:identity.publicKey,generation:1},engines=new Map(),e=engine(engines);let count=64;
 const hub=createSourceClipHub({roomId:'room',expiresAtMs:Date.now()+120000,engine:e,current:()=>true,peers:()=>[],send:()=>true,canForward:()=>true,otherAssets:()=>({count,bytes:0}),mayPublish:()=>true,changed(){},added(){}});hub.register(source,identity.privateKey);
 try{const card=await hub.publish(source,'Bounded',items(5),2000,new AbortController().signal);await assert.rejects(hub.publishStill(source,card,{bytes:jpeg,width:2,height:2,atMs:1},new AbortController().signal,()=>true),/budget/);count=63;await hub.publishStill(source,card,{bytes:jpeg,width:2,height:2,atMs:1},new AbortController().signal,()=>true);await assert.rejects(hub.publishAudio(source,card,{bytes:Uint8Array.of(1),durationMs:2000},new AbortController().signal,()=>true),/budget/)}finally{hub.clear()}
});

test('a delayed still cannot commit after its publisher grant is withdrawn',async()=>{
 const identity=await createSourceIdentity(),source={member:'e'.repeat(64),sourceKey:identity.publicKey,generation:1},engines=new Map(),e=engine(engines);let authorized=true,release,entered;
 const hub=createSourceClipHub({roomId:'room',expiresAtMs:Date.now()+120000,engine:e,current:()=>true,peers:()=>[],send:()=>true,canForward:()=>true,mayPublish:()=>authorized,changed(){},added(){}});hub.register(source,identity.privateKey);
 try{const signal=new AbortController().signal,card=await hub.publish(source,'Window',items(6),2000,signal);const put=e.put,seen=new Promise(r=>entered=r),gate=new Promise(r=>release=r);e.put=async input=>{const result=await put(input);entered();await gate;return result};const pending=hub.publishStill(source,card,{bytes:jpeg,width:2,height:2,atMs:1},signal,()=>true);await seen;authorized=false;release();await assert.rejects(pending,/cancelled/i);assert.equal(hub.images().length,0)}finally{release?.();hub.clear()}
});

test('expiring owner audio preserves a shared object still owned by another source',async()=>{
 const owner=await createSourceIdentity(),other=await createSourceIdentity(),source={member:'b'.repeat(64),sourceKey:other.publicKey,generation:1},all=new Map(),e=engine(all),expires=Date.now()+120000,signal=new AbortController().signal;
 const hub=createSourceClipHub({roomId:'room',expiresAtMs:expires,engine:e,current:()=>true,peers:()=>[],send:()=>true,canForward:()=>true,mayPublish:()=>true,changed(){},added(){}});hub.register(source,other.privateKey);
 const ownerAudio=createClipAudioAssets(),now=Date.now();let parentLive=true;
 const parent=await signClipCard({type:'clip-card',version:'semk2-clip/1',roomId:'room',sourceKey:owner.publicKey,clipId:randomKey(),caption:'Owner',issuedAtMs:now,expiresAtMs:expires,durationMs:2000,totalBytes:5,objectCount:2,manifest:{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'application/vnd.same-end.clip+json',codecConfigId:'clip-manifest/1',lengthBytes:100,infoHash:'a'.repeat(40),sha256:'b'.repeat(64)}},owner.privateKey);
 ownerAudio.attach({roomId:'room',sourceKey:owner.publicKey,privateKey:owner.privateKey,engine:e,current:()=>true,peers:()=>[],send:()=>true,canForward:()=>true,changed(){},card:id=>parentLive&&id===parent.clipId?parent:undefined,keepObject:hash=>hub.ownsObject(hash)});
 try{
  const child=await hub.publish(source,'Other publisher',items(7),2000,signal),bytes=Uint8Array.of(4,5,6);
  const otherAsset=await hub.publishAudio(source,child,{bytes,durationMs:2000},signal,()=>true),ownerAsset=await ownerAudio.publish(parent,{bytes,durationMs:2000},signal);
  assert.equal(ownerAsset.audioDescriptor.infoHash,otherAsset.audioDescriptor.infoHash);const hash=ownerAsset.audioDescriptor.infoHash;assert(e.cache.has(hash));
  parentLive=false;assert.equal(ownerAudio.has(parent.clipId),false);assert.equal(hub.audioHas(child.clipId),true);assert.deepEqual([...await hub.audioDownload(child.clipId,signal,true)],[4,5,6]);assert(e.cache.has(hash));
 }finally{ownerAudio.clear();hub.clear()}
});


test('source captions require the authenticated publisher and exact admitted source, and survive unrelated departure',async()=>{
 const identity=await createSourceIdentity(),other=await createSourceIdentity(),source={member:'b'.repeat(64),sourceKey:identity.publicKey,generation:1},foreign={member:'a'.repeat(64),sourceKey:other.publicKey,generation:1};
 const engines=new Map(),wire=[],links=new Set(['p','v','attacker','owner']),expiresAtMs=Date.now()+120000;let authorized=true;
 for(const id of links)engines.set(id,engine(engines));
 const make=id=>{const hub=createSourceClipHub({roomId:'room',expiresAtMs,engine:engines.get(id),current:()=>links.has(id),peers:()=>[...links].filter(x=>x!==id),send:(to,raw)=>{wire.push({from:id,to,raw});return true},canForward:()=>true,mayPublish:(s,peer,local)=>s.member===source.member&&authorized&&(local?id==='p':peer==='p'),changed(){},added(){}});hub.register(source,id==='p'?identity.privateKey:undefined);hub.register(foreign);return hub};
 const producer=make('p'),viewer=make('v'),signal=new AbortController().signal;
 try{
  const card=await producer.publish(source,'B',items(11),2000,signal),cardRaw=wire.find(m=>m.to==='v'&&JSON.parse(m.raw).payload.type==='clip-card').raw;viewer.receive('p',cardRaw);wire.length=0;
  const proof=await signClipAudioProof({type:'clip-audio-transcript',version:'semk2-clip-audio/1',roomId:'room',sourceKey:source.sourceKey,clipId:card.clipId,manifestSha256:card.manifest.sha256,durationMs:card.durationMs,sampleStartMs:0,sampleEndMs:2000,id:randomKey(),revision:0,text:'A shot and a goal.'},identity.privateKey,card);
  const result={text:'A shot is described.',model:'deepseek-flash',evidence:[{id:proof.id,revision:0,quote:'shot'}]};
  await assert.rejects(viewer.publishCaption(source,card,result,[proof],()=>true),/authorization/);
  await assert.rejects(producer.publishCaption(foreign,card,result,[proof],()=>true),/authorization/);
  links.delete('owner');producer.forgetPeer('owner');viewer.forgetPeer('owner');
  await producer.publishCaption(source,card,result,[proof],()=>true);const raw=wire.find(m=>m.to==='v'&&JSON.parse(m.raw).payload.type==='ai-clip-caption').raw;
  viewer.receive('attacker',raw);assert.equal(viewer.captions().length,0);
  const envelope=JSON.parse(raw);viewer.receive('p',JSON.stringify({...envelope,source:foreign}));viewer.receive('p',JSON.stringify({...envelope,payload:{...envelope.payload,manifestSha256:'f'.repeat(64)}}));viewer.receive('p',JSON.stringify({...envelope,source:{...source,generation:2}}));assert.equal(viewer.captions().length,0);
  links.delete('attacker');viewer.receive('p',raw);assert.equal(viewer.captions().length,1);assert.equal(viewer.captions()[0].sourceKey,source.sourceKey);
  // A newcomer may see a paced caption before the parent card. Admission of the
  // card requests a fresh descriptor from the authorized publisher.
  links.add('late');engines.set('late',engine(engines));const late=make('late');
  try{late.receive('p',raw);assert.equal(late.captions().length,0);wire.length=0;late.receive('p',cardRaw);const want=wire.find(m=>m.from==='late'&&m.to==='p'&&JSON.parse(m.raw).payload.type==='clip-caption-want');assert(want);producer.receive('late',want.raw);const replay=wire.find(m=>m.from==='p'&&m.to==='late'&&JSON.parse(m.raw).payload.type==='ai-clip-caption');assert(replay);late.receive('p',replay.raw);assert.equal(late.captions().length,1)}finally{late.clear();links.delete('late')}
  const second=await producer.publish(source,'Another',items(12),2000,signal);
  // A mismatched signed sample is always rejected.
  await assert.rejects(producer.publishCaption(source,second,result,[proof],()=>true));
  authorized=false;assert.equal(producer.canSend('v',raw),false);assert.equal(viewer.captions().length,1);
  await assert.rejects(producer.publishCaption(source,card,result,[proof],()=>true),/authorization/);
 }finally{producer.clear();viewer.clear()}
});

test('additional source sampled speech reaches gateway once and produces a verified peer caption after owner departure',async()=>{
 const owner=await createSourceIdentity(),identity=await createSourceIdentity(),session=randomKey(),member=digest('sha256',session),peerId=randomKey().slice(0,16),source={member,sourceKey:identity.publicKey,generation:1},roomId='0-'+randomKey().slice(0,22),expiresAtMs=Date.now()+120000,engines=new Map(),wire=[],statuses=[];
 const grant={version:'semk2-publisher/1',roomId,member,sourceKey:source.sourceKey,generation:1,action:'grant',issuedAtMs:Date.now(),expiresAtMs};
 const signature=Buffer.from(await crypto.subtle.sign('Ed25519',owner.privateKey,publisherPayload(grant))).toString('base64url');
 const room={roomId,sourceKey:owner.publicKey,profile:'semk2-room/1',started:true,hostHash:'0'.repeat(64),expiresAtMs,members:{p:{id:peerId,role:'viewer',ready:true,sessionHash:member}},publisherRegistry:{revision:1,records:{[member]:{...grant,signature}}}},db=new Map([['ROOM#0',{version:1,data:room}]]);
 const store={async get(k){return structuredClone(db.get(k)||null)},async transact(ops){if(ops.some(o=>db.get(o.key)?.version!==o.expected))return false;for(const o of ops)if(!o.check)db.set(o.key,{version:(o.expected??0)+1,data:structuredClone(o.data)});return true}};
 let calls=0,modelInput;const gateway=makeCommentaryHandler({store,origin:'https://example.test',generate:async input=>{calls++;modelInput=input;const t=input.transcripts[0];return {text:'A shot is described.',model:'deepseek-flash',evidence:[{id:t.id,revision:0,quote:'shot'}]}}});
 for(const id of ['p','v'])engines.set(id,engine(engines));const hubs=new Map();
 for(const id of ['p','v']){const hub=createSourceClipHub({roomId,expiresAtMs,engine:engines.get(id),current:()=>true,peers:()=>[id==='p'?'v':'p'],send:(to,raw)=>{wire.push({from:id,to,raw});return true},canForward:()=>true,mayPublish:(_source,peer,local)=>local?id==='p':peer==='p',changed(){},added(){}});hub.register(source,id==='p'?identity.privateKey:undefined);hubs.set(id,hub)}
 const producer=hubs.get('p'),receiver=hubs.get('v'),controller=createClipCaptionController();let complete;const done=new Promise(r=>complete=r);
 globalThis.__captionPipeline={decode:async()=>[{startMs:0,endMs:2000,pcm:new Float32Array(32000).fill(.25)}],acquire:()=>({ready:Promise.resolve(),submit(_pcm,cb){cb.result({segments:[{text:'A shot and a goal.',startMs:0,endMs:2000}],omittedSegments:0,adjustedSegments:0})},release(){}})};
 try{
  const card=await producer.publish(source,'Original',items(8),2000,new AbortController().signal);receiver.receive('p',wire.find(m=>m.to==='v'&&JSON.parse(m.raw).payload.type==='clip-card').raw);wire.length=0;
  controller.attach({roomId,sourceKey:source.sourceKey,privateKey:identity.privateKey,available:true,current:()=>true,card:id=>producer.list().find(c=>c.clipId===id),read:async()=>({card,parts:[Uint8Array.of(1)]}),request:async(body,_signal)=>{const response=await gateway({rawPath:'/',requestContext:{http:{method:'POST'}},headers:{origin:'https://example.test',authorization:'Bearer '+session,'content-type':'application/json'},body:JSON.stringify({...body,publisher:{generation:1,peerId}})});assert.equal(response.statusCode,200);return JSON.parse(response.body)},publish:(card,result,proofs,current)=>producer.publishCaption(source,card,result,proofs,current),status:text=>{statuses.push(text);if(text.includes('Caption written from'))complete()}});
  controller.enable(true);controller.enqueue(card);let timeout;try{await Promise.race([done,new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error(statuses.join(' | '))),3000)})])}finally{clearTimeout(timeout)};
  const frame=wire.find(m=>m.to==='v'&&JSON.parse(m.raw).payload.type==='ai-clip-caption');assert(frame);receiver.receive('p',frame.raw);assert.equal(receiver.captions().length,1);assert.equal(calls,1);assert.equal(modelInput.transcripts[0].text,'A shot and a goal.');assert(!JSON.stringify(modelInput).includes('0.25'));assert.equal(receiver.captions()[0].sourceKey,source.sourceKey);
 }finally{controller.detach();producer.clear();receiver.clear();delete globalThis.__captionPipeline}
});

test('additional source alone grants exact video, audio and image exports and withdrawal fences queued decisions',async()=>{
 const identity=await createSourceIdentity(),source={member:'e'.repeat(64),sourceKey:identity.publicKey,generation:1},all=new Map(),wire=[],hubs=new Map(),peers=['p','v','r'];let authorized=true,consent=false,generation=1;
 for(const id of peers)all.set(id,engine(all));
 for(const id of peers){let hub;hub=createSourceClipHub({roomId:'room',expiresAtMs:Date.now()+120000,engine:all.get(id),current:()=>true,peers:()=>peers.filter(x=>x!==id),canForward:()=>true,
  send:(to,raw)=>{if(JSON.parse(raw).type==='source-export/1'&&!hub.canSend(to,raw))return false;wire.push({from:id,to,raw});return true},
  mayPublish:(s,peer,local)=>authorized&&s.generation===generation&&(local?id==='p':peer==='p'),publisherPeer:()=>authorized?'p':undefined,exportConsent:()=>id==='p'&&consent,
  resolveExport:b=>{const parentId=b.postId.startsWith('extra:')?b.postId.split(':')[1]:b.postId,card=hub.list().find(c=>c.clipId===parentId&&c.sourceKey===b.sourceKey);return !!card&&([card.manifest.sha256,...hub.audios().filter(a=>a.clipId===parentId).map(a=>a.audioDescriptor.sha256),...hub.images().filter(a=>a.clipId===parentId).map(a=>a.imageDescriptor.sha256)].includes(b.sha256))},changed(){},added(){}});hub.register(source,id==='p'?identity.privateKey:undefined);hubs.set(id,hub)}
 const p=hubs.get('p'),v=hubs.get('v'),drain=async()=>{for(let i=0;i<8;i++){await new Promise(r=>setImmediate(r));while(wire.length){const m=wire.shift();hubs.get(m.to).receive(m.from,m.raw)}}};
 // Signing and verification complete asynchronously. Pump the test wire until
 // the viewer observes the exact grant instead of assuming eight turns suffice.
 async function deliverGrant(binding) {
  const deadline = performance.now() + 2_000;
  do {
   await drain();
   if (v.exportCan(binding)) return;
   await new Promise(resolve => setTimeout(resolve, 1));
  } while (performance.now() < deadline);
  assert.fail('The viewer did not receive permission for the selected asset');
 }
 try{
  const signal=new AbortController().signal,card=await p.publish(source,'Member clip',items(10),2000,signal);await drain();const image=await p.publishStill(source,card,{bytes:jpeg,width:2,height:2,atMs:100},signal,()=>true),audio=await p.publishAudio(source,card,{bytes:Uint8Array.of(1,2,3),durationMs:2000},signal,()=>true);await drain();
  const bindings=[{sourceKey:source.sourceKey,postId:card.clipId,sha256:card.manifest.sha256},{sourceKey:source.sourceKey,postId:card.clipId,sha256:audio.audioDescriptor.sha256},{sourceKey:source.sourceKey,postId:`extra:${card.clipId}:${image.atMs}:${image.imageDescriptor.sha256}`,sha256:image.imageDescriptor.sha256}];
  assert.equal(p.exportLocalConsent(bindings[0]),false);assert.equal(v.exportLocalConsent(bindings[0]),undefined);
  assert.equal(p.exportRequest(bindings[0]),false);assert(v.exportRequest(bindings[0]));await drain();assert.equal(v.exportCan(bindings[0]),false);
  consent=true;for(const b of bindings){assert(p.exportLocalConsent(b));assert(!p.exportCan(b));assert(p.exportRequest(b));assert(p.exportCan(b));assert(v.exportRequest(b));await deliverGrant(b)}
  assert.equal(v.exportCan({...bindings[0],sourceKey:'A'.repeat(43)}),false);assert.equal(v.exportRequest({...bindings[0],sha256:'f'.repeat(64)}),false);
  consent=false;assert.equal(await p.revokeLocalExports(),true);await drain();for(const b of bindings)assert.equal(v.exportCan(b),false);
  consent=true;assert(v.exportRequest(bindings[0]));const req=wire.find(m=>m.from==='v'&&m.to==='p');wire.length=0;p.receive('v',req.raw);await new Promise(r=>setTimeout(r,10));const grant=wire.find(m=>JSON.parse(m.raw).payload.type==='export-permission-grant');assert(grant);assert(p.canSend('v',grant.raw));consent=false;assert(!p.canSend('v',grant.raw));await p.revokeLocalExports();v.receive('r',grant.raw);const forged=JSON.parse(grant.raw);v.receive('p',JSON.stringify({...forged,source:{...source,sourceKey:'A'.repeat(43)}}));v.receive('p',JSON.stringify({...forged,payload:{...forged.payload,sha256:'f'.repeat(64)}}));assert.equal(v.exportCan(bindings[0]),false);wire.length=0;
  consent=true;assert(v.exportRequest(bindings[0]));await deliverGrant(bindings[0]);
  authorized=false;assert.equal(v.exportCan(bindings[0]),false);authorized=true;assert.equal(v.exportCan(bindings[0]),false);assert(v.exportRequest(bindings[0]));await deliverGrant(bindings[0]);
  generation=2;const regrant={...source,generation};p.register(regrant,identity.privateKey);v.register(regrant);assert.equal(p.exportLocalConsent(bindings[0]),false);assert.equal(v.exportCan(bindings[0]),false);assert.equal(v.exportRequest(bindings[0]),false);v.receive('p',grant.raw);assert.equal(v.exportCan(bindings[0]),false);
  authorized=false;assert.equal(p.exportRequest(bindings[0]),false);assert.equal(v.exportRequest(bindings[0]),false);
 }finally{for(const hub of hubs.values())hub.clear()}
});
test('a current committed index lets a holder supply a source-signed post to a newcomer after publisher departure',async()=>{
 const identity=await createSourceIdentity(),source={member:'e'.repeat(64),sourceKey:identity.publicKey,generation:1},engines=new Map(),hubs=new Map(),links=new Set(['p','h','n']),wire=[],expiresAtMs=Date.now()+120000;let authorised=true,receipt,forward=true;
 for(const id of links)engines.set(id,engine(engines));
 for(const id of links){const hub=createSourceClipHub({roomId:'room',expiresAtMs,engine:engines.get(id),current:()=>links.has(id),peers:()=>[...links].filter(x=>x!==id),send:(to,raw)=>{wire.push({from:id,to,raw});return true},canForward:()=>forward,mayPublish:(_s,peer,local)=>authorised&&(local?id==='p':peer==='p'),committed:id=>receipt&&receipt.entry.clipId===id?receipt:undefined,changed(){},added(){}});hubs.set(id,hub);hub.register(source,id==='p'?identity.privateKey:undefined)}
 const drain=async()=>{for(let pass=0;pass<40;pass++){await new Promise(r=>setTimeout(r,10));while(wire.length){const m=wire.shift();if(links.has(m.from)&&links.has(m.to))hubs.get(m.to).receive(m.from,m.raw)}}};
 try{
  // The newcomer is not connected when the publisher introduces the card.
  links.delete('n');const card=await hubs.get('p').publish(source,'Retained source',items(10),2000,new AbortController().signal);await drain();assert.equal(hubs.get('h').list().length,1);await hubs.get('h').download(card.clipId,new AbortController().signal);await drain();
  const receiptTime=Date.now();receipt={now:receiptTime,entry:{...source,clipId:card.clipId,cardSha256:await publisherPostCardDigest(card),expiresAtMs:card.expiresAtMs,committedAtMs:receiptTime}};
  authorised=false;links.delete('p');hubs.get('h').forgetPeer('p');hubs.get('h').register({...source,generation:2});links.add('n');forward=false;await hubs.get('h').refreshCommitted();hubs.get('n').ready('h');await drain();assert.equal(hubs.get('n').list().length,0,'disabled forwarding does not share retained metadata');forward=true;hubs.get('n').ready('h');await drain();
  assert.equal(hubs.get('n').list().length,1);assert.equal(hubs.get('n').sourceFor(card.clipId).member,source.member);assert.equal(hubs.get('n').has(card.clipId),false);
  const data=await hubs.get('n').download(card.clipId,new AbortController().signal);assert.equal(data[1].length,10);assert.equal(hubs.get('n').admission(card.clipId).verifiedComplete,true);
  // A queued retained card must be re-authorised at retry time, even when an
  // earlier enqueue succeeded. Removing the committed proof fences the retry.
  const retained=JSON.stringify({type:'source-retained/1',source,payload:card});
  assert.equal(hubs.get('h').canSend('n',retained),true);
  hubs.get('h').queueExpired('n',retained);wire.length=0;receipt=undefined;
  const originalPerformance=globalThis.performance,after=originalPerformance.now()+3100;
  try{Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>after}});hubs.get('h').tick();assert.equal(wire.some(m=>m.from==='h'&&JSON.parse(m.raw).type==='source-retained/1'),false)}finally{Object.defineProperty(globalThis,'performance',{configurable:true,value:originalPerformance})}
  assert.equal(hubs.get('n').has(card.clipId),true);assert.equal((await hubs.get('n').download(card.clipId,new AbortController().signal,undefined,true))[1].length,10,'already verified copy remains usable while index is unavailable');
  await assert.rejects(hubs.get('h').publish(source,'Holder cannot publish',items(5),2000,new AbortController().signal),/authorization/);
 }finally{for(const hub of hubs.values())hub.clear()}
});

test('a holder cannot introduce an uncommitted, stale, mismatched or forged descriptor',async()=>{
 const identity=await createSourceIdentity(),source={member:'8'.repeat(64),sourceKey:identity.publicKey,generation:1},all=new Map(),engineA=engine(all),engineV=engine(all),expiresAtMs=Date.now()+120000,wire=[];let receipt;
 const common={roomId:'room',expiresAtMs,current:()=>true,peers:()=>['holder'],send:(_to,raw)=>{wire.push(raw);return true},canForward:()=>true,mayPublish:()=>false,committed:id=>receipt&&receipt.entry.clipId===id?receipt:undefined,changed(){},added(){}};
 const producer=createSourceClipHub({...common,peers:()=>[],mayPublish:(_s,_p,local)=>local,engine:engineA}),viewer=createSourceClipHub({...common,engine:engineV});producer.register(source,identity.privateKey);viewer.register(source);
 try{
  const card=await producer.publish(source,'Original',items(10),2000,new AbortController().signal),time=Date.now(),entry={...source,clipId:card.clipId,cardSha256:await publisherPostCardDigest(card),expiresAtMs:card.expiresAtMs,committedAtMs:time},raw=payload=>JSON.stringify({type:'source-retained/1',source,payload});
  const attempt=async()=>{viewer.receive('holder',raw(card));await new Promise(r=>setTimeout(r,10));assert.equal(viewer.list().length,0)};
  await attempt();receipt={now:time,entry:{...entry,cardSha256:'c'.repeat(64)}};await attempt();receipt={now:time,entry:{...entry,generation:2}};await attempt();receipt={now:card.expiresAtMs,entry};await attempt();
  receipt={now:time,entry};viewer.receive('holder',raw({...card,caption:'Forged'}));await new Promise(r=>setTimeout(r,10));assert.equal(viewer.list().length,0);
  viewer.receive('holder',raw(card));await new Promise(r=>setTimeout(r,10));assert.equal(viewer.list().length,1);
 }finally{producer.clear();viewer.clear()}
});


test('historical index discovery does not occupy live publisher contexts',async()=>{
 const identities=await Promise.all([createSourceIdentity(),createSourceIdentity(),createSourceIdentity()]),sources=identities.map((identity,i)=>({member:String(i+1).repeat(64),sourceKey:identity.publicKey,generation:1})),now=Date.now(),entries=sources.slice(0,2).map((s,i)=>({...s,clipId:randomKey(),cardSha256:String(i+1).repeat(64),expiresAtMs:now+60000,committedAtMs:now})),all=new Map(),wire=[];
 const hub=createSourceClipHub({roomId:'room',expiresAtMs:now+120000,engine:engine(all),current:()=>true,peers:()=>['peer'],send:(_peer,raw)=>{wire.push(raw);return true},canForward:()=>true,mayPublish:()=>true,committed:id=>{const entry=entries.find(e=>e.clipId===id);return entry?{entry,now}:undefined},changed(){},added(){}});
 try{hub.discover(entries);assert.equal(wire.length,2);for(const raw of wire)assert(hub.canSend('peer',raw));hub.register(sources[2],identities[2].privateKey);const card=await hub.publish(sources[2],'Live source',items(5),2000,new AbortController().signal);assert.equal(hub.list()[0].clipId,card.clipId)}finally{hub.clear()}
});

test('dormant retained sources preserve verified media while two current publishers join and publish',async()=>{
 const ids=await Promise.all(Array.from({length:7},()=>createSourceIdentity())),sources=ids.map((id,i)=>({member:String(i+1).repeat(64),sourceKey:id.publicKey,generation:1})),engines=new Map(),producers=[],commits=new Map(),sent=[],expiresAtMs=Date.now()+120000,signal=new AbortController().signal;
 for(let i=0;i<7;i++)engines.set('p'+i,engine(engines));engines.set('holder',engine(engines));
 const holder=createSourceClipHub({roomId:'room',expiresAtMs,engine:engines.get('holder'),current:()=>true,peers:()=>Array.from({length:7},(_,i)=>'p'+i),send:(peer,raw)=>{sent.push({peer,raw});return true},canForward:()=>true,mayPublish:(s,peer,local)=>!local&&sources.slice(5).some((x,i)=>x.member===s.member&&peer==='p'+(i+5)),committed:id=>commits.get(id),changed(){},added(){}});
 try{
  for(let i=0;i<7;i++){const producer=createSourceClipHub({roomId:'room',expiresAtMs,engine:engines.get('p'+i),current:()=>true,peers:()=>[],send:()=>true,canForward:()=>true,mayPublish:(_s,_p,local)=>local,changed(){},added(){}});producer.register(sources[i],ids[i].privateKey);producers.push(producer)}
  const historical=[];
  for(let i=0;i<5;i++){
   const card=await producers[i].publish(sources[i],'History '+i,items(8+i),2000,signal),now=Date.now(),entry={...sources[i],clipId:card.clipId,cardSha256:await publisherPostCardDigest(card),expiresAtMs:card.expiresAtMs,committedAtMs:now};commits.set(card.clipId,{entry,now});holder.receive('p'+i,JSON.stringify({type:'source-retained/1',source:sources[i],payload:card}));await new Promise(r=>setTimeout(r,15));holder.receive('p'+i,JSON.stringify({type:'source-clip/1',source:sources[i],payload:{type:'clip-have',clipIds:[card.clipId]}}));assert.equal((await holder.download(card.clipId,signal))[1].length,8+i);historical.push(card);
  }
  holder.syncSources(sources.slice(5));
  for(let i=5;i<7;i++){const card=await producers[i].publish(sources[i],'Live '+i,items(8+i),2000,signal);holder.receive('p'+i,JSON.stringify({type:'source-clip/1',source:sources[i],payload:card}));assert(holder.list().some(x=>x.clipId===card.clipId))}
  for(let i=0;i<5;i++){assert.equal(holder.admission(historical[i].clipId).verifiedComplete,true);assert.equal((await holder.download(historical[i].clipId,signal,undefined,true))[1].length,8+i);assert.equal(holder.sourceFor(historical[i].clipId).member,sources[i].member)}
  assert.equal(holder.list().length,7);await holder.refreshCommitted();for(let i=0;i<5;i++)holder.receive('p0',JSON.stringify({type:'source-clip/1',source:sources[i],payload:{type:'clip-hello'}}));await new Promise(r=>setTimeout(r,1800));const offered=new Set(sent.map(x=>JSON.parse(x.raw)).filter(x=>x.type==='source-retained/1').map(x=>x.payload.clipId));for(const card of historical)assert(offered.has(card.clipId),'every dormant source can respond to a holder request');
 }finally{holder.clear();for(const p of producers)p.clear()}
});

test('source publishers share a bounded payload budget while an earlier publish is in flight',async()=>{
 const ids=await Promise.all([createSourceIdentity(),createSourceIdentity()]),sources=ids.map((id,i)=>({member:String(i+5).repeat(64),sourceKey:id.publicKey,generation:1})),engines=new Map(),e=engine(engines),bytes=new Uint8Array(6*1024*1024).fill(7);let entered,release,settle;const gate=new Promise(r=>release=r),seen=new Promise(r=>entered=r),drain=new Promise(r=>settle=r),put=e.put;e.whenDigestsSettled=()=>drain;e.put=async x=>{if(x.bytes.length===bytes.length){entered();await gate}return put(x)};
 const hub=createSourceClipHub({roomId:'room',expiresAtMs:Date.now()+120000,engine:e,current:()=>true,peers:()=>[],send:()=>true,canForward:()=>true,mayPublish:()=>true,changed(){},added(){}}),inputSet=()=>[input('init',0,Uint8Array.of(1)),...Array.from({length:3},(_,i)=>({...input('media',i+1,i===2?bytes.subarray(0,5*1024*1024):bytes),mediaStartMs:i*600,durationMs:i===2?800:600,bytes:i===1?new Uint8Array(bytes.length).fill(8):i===2?bytes.subarray(0,5*1024*1024):bytes}))],signal=new AbortController().signal;
 try{hub.register(sources[0],ids[0].privateKey);hub.register(sources[1],ids[1].privateKey);const first=hub.publish(sources[0],'First',inputSet(),2000,signal);await seen;await assert.rejects(hub.publish(sources[1],'Second',inputSet(),2000,signal),/Shared source clip memory full/);release();const card=await first;await assert.rejects(hub.publish(sources[1],'Small while draining',items(5),2000,signal),/Shared source clip memory full/);settle();await new Promise(r=>setTimeout(r,0));await assert.rejects(hub.publish(sources[1],'Second',inputSet(),2000,signal),/Shared source clip memory full/);const smaller=await hub.publish(sources[1],'Small after draining',items(5),2000,signal);assert(hub.has(smaller.clipId));assert.equal(hub.has(card.clipId),true);assert.equal((await hub.download(card.clipId,signal,undefined,true))[1].length,bytes.length)}finally{release();settle();hub.clear()}
});


test('a suspended partial transfer reserves shared memory and can resume after another source joins',async()=>{
 const identities=await Promise.all([createSourceIdentity(),createSourceIdentity()]),sources=identities.map((id,i)=>({member:String(i+7).repeat(64),sourceKey:id.publicKey,generation:1})),all=new Map(),senderEngine=engine(all),holderEngine=engine(all),expiresAtMs=Date.now()+120000,receipts=new Map(),signal=new AbortController().signal;all.set('p',senderEngine);all.set('h',holderEngine);
 const bytes=new Uint8Array(6*1024*1024).fill(7),itemsLarge=()=>[input('init',0,Uint8Array.of(1)),...Array.from({length:3},(_,i)=>({...input('media',i+1,i===2?bytes.subarray(0,5*1024*1024):bytes),mediaStartMs:i*600,durationMs:i===2?800:600,bytes:i===1?new Uint8Array(bytes.length).fill(8):i===2?bytes.subarray(0,5*1024*1024):bytes}))];
 const source=createSourceClipHub({roomId:'room',expiresAtMs,engine:senderEngine,current:()=>true,peers:()=>[],send:()=>true,canForward:()=>true,mayPublish:(_s,_p,local)=>local,changed(){},added(){}}),holderOptions={roomId:'room',expiresAtMs,engine:holderEngine,current:()=>true,peers:()=>['p'],send:()=>true,canForward:()=>true,mayPublish:(s,_p,local)=>local&&s.member===sources[1].member,committed:id=>receipts.get(id),changed(){},added(){}},holder=createSourceClipHub(holderOptions);
 try{source.register(sources[0],identities[0].privateKey);const card=await source.publish(sources[0],'Partial',itemsLarge(),2000,signal),now=Date.now();receipts.set(card.clipId,{now,entry:{...sources[0],clipId:card.clipId,cardSha256:await publisherPostCardDigest(card),expiresAtMs:card.expiresAtMs,committedAtMs:now}});holder.receive('p',JSON.stringify({type:'source-retained/1',source:sources[0],payload:card}));await new Promise(r=>setTimeout(r,20));holder.receive('p',JSON.stringify({type:'source-clip/1',source:sources[0],payload:{type:'clip-have',clipIds:[card.clipId]}}));
  let fail=true;const fetch=holderEngine.fetch;holderEngine.fetch=async(d,peers,sig,progress,lease)=>{if(fail&&d.lengthBytes===bytes.length){fail=false;lease.put(0,bytes.subarray(0,16384));const error=Error('temporary loss');markClipResumableError(error);throw error}if(d.lengthBytes>16384){const data=peers.map(peer=>all.get(peer)?.cache.get(d.infoHash)).find(Boolean);if(!data||digest('sha256',data)!==d.sha256)throw Error('missing or invalid bytes');for(let offset=0;offset<data.length;offset+=16384)lease.put(offset/16384,data.subarray(offset,offset+16384));holderEngine.cache.set(d.infoHash,data.slice());return data.slice()}return fetch(d,peers,sig,progress,lease)};await assert.rejects(holder.download(card.clipId,signal),/temporary loss/);assert.equal(holder.canResume(card.clipId),true);holder.syncSources([sources[1]],{source:sources[1],privateKey:identities[1].privateKey});await assert.rejects(holder.publish(sources[1],'Competing',itemsLarge(),2000,signal),/Shared source clip memory full/);assert.equal(holder.canResume(card.clipId),true);holder.detach();await holder.rebind(holderOptions);assert.equal(holder.canResume(card.clipId),true);holder.receive('p',JSON.stringify({type:'source-clip/1',source:sources[0],payload:{type:'clip-have',clipIds:[card.clipId]}}));const resumed=await holder.download(card.clipId,signal);assert.equal(resumed[1].length,bytes.length);assert.equal(holder.has(card.clipId),true);
 }finally{source.clear();holder.clear()}
});

test('empty departed source contexts are reclaimed without blocking later publishers',async()=>{
 const identities=await Promise.all(Array.from({length:70},()=>createSourceIdentity())),all=new Map(),e=engine(all),expiresAtMs=Date.now()+120000,hub=createSourceClipHub({roomId:'room',expiresAtMs,engine:e,current:()=>true,peers:()=>[],send:()=>true,canForward:()=>true,mayPublish:()=>true,changed(){},added(){}});
 try{for(let i=0;i<identities.length;i++){const source={member:i.toString(16).padStart(64,'0'),sourceKey:identities[i].publicKey,generation:1};hub.syncSources([source],{source,privateKey:identities[i].privateKey});if(i===identities.length-1){const card=await hub.publish(source,'Latest',items(7),2000,new AbortController().signal);assert.equal(hub.has(card.clipId),true)}}}finally{hub.clear()}
});

test('a full retained index leaves two transport slots for current publishers',async()=>{
 const identities=await Promise.all(Array.from({length:67},()=>createSourceIdentity())),now=Date.now(),expiresAtMs=now+120000,receipts=new Map(),all=new Map(),e=engine(all),hub=createSourceClipHub({roomId:'room',expiresAtMs,engine:e,current:()=>true,peers:()=>['holder'],send:()=>true,canForward:()=>true,mayPublish:()=>true,committed:id=>receipts.get(id),changed(){},added(){}}),sources=identities.map((identity,i)=>({member:i.toString(16).padStart(64,'0'),sourceKey:identity.publicKey,generation:1}));
 try{
  for(let i=0;i<65;i++){
   const card=await signClipCard({type:'clip-card',version:'semk2-clip/1',roomId:'room',sourceKey:sources[i].sourceKey,clipId:randomKey(),caption:'Retained '+i,issuedAtMs:now,expiresAtMs,durationMs:2000,totalBytes:5,objectCount:2,manifest:{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'application/vnd.same-end.clip+json',codecConfigId:'clip-manifest/1',lengthBytes:100,infoHash:'a'.repeat(40),sha256:'b'.repeat(64)}},identities[i].privateKey),entry={...sources[i],clipId:card.clipId,cardSha256:await publisherPostCardDigest(card),expiresAtMs,committedAtMs:now};receipts.set(card.clipId,{entry,now});hub.receive('holder',JSON.stringify({type:'source-retained/1',source:sources[i],payload:card}));await new Promise(r=>setTimeout(r,2));
  }
  assert.equal(hub.list().length,64);hub.syncSources(sources.slice(65),{source:sources[65],privateKey:identities[65].privateKey});const card=await hub.publish(sources[65],'Current publisher',items(6),2000,new AbortController().signal);assert(hub.has(card.clipId));const remote=await signClipCard({type:'clip-card',version:'semk2-clip/1',roomId:'room',sourceKey:sources[66].sourceKey,clipId:randomKey(),caption:'Other current publisher',issuedAtMs:now,expiresAtMs,durationMs:2000,totalBytes:5,objectCount:2,manifest:{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'application/vnd.same-end.clip+json',codecConfigId:'clip-manifest/1',lengthBytes:100,infoHash:'a'.repeat(40),sha256:'b'.repeat(64)}},identities[66].privateKey);hub.receive('holder',JSON.stringify({type:'source-clip/1',source:sources[66],payload:remote}));assert.equal(hub.list().length,66);
 }finally{hub.clear()}
});

test('busy historical transports do not block another signed retained card or two current sources',async()=>{
 const ids=await Promise.all(Array.from({length:7},()=>createSourceIdentity())),sources=ids.map((x,i)=>({member:(i+20).toString(16).padStart(64,'0'),sourceKey:x.publicKey,generation:1})),engines=new Map(),senders=[],receipts=new Map(),expiresAtMs=Date.now()+120000,signal=new AbortController().signal,holderEngine=engine(engines);engines.set('h',holderEngine);for(let i=0;i<5;i++)engines.set('p'+i,engine(engines));let release,count=0,started;const gate=new Promise(r=>release=r),allStarted=new Promise(r=>started=r),fetch=holderEngine.fetch;holderEngine.fetch=async(...args)=>{if(++count===4)started();await gate;return fetch(...args)};
 const hub=createSourceClipHub({roomId:'room',expiresAtMs,engine:holderEngine,current:()=>true,peers:()=>['p0','p1','p2','p3','p4'],send:()=>true,canForward:()=>true,mayPublish:()=>true,committed:id=>receipts.get(id),changed(){},added(){}}),downloads=[];
 try{
  for(let i=0;i<5;i++){const sender=createSourceClipHub({roomId:'room',expiresAtMs,engine:engines.get('p'+i),current:()=>true,peers:()=>[],send:()=>true,canForward:()=>true,mayPublish:(_s,_p,local)=>local,changed(){},added(){}});sender.register(sources[i],ids[i].privateKey);senders.push(sender);const card=await sender.publish(sources[i],'Retained '+i,items(10+i),2000,signal),now=Date.now();receipts.set(card.clipId,{now,entry:{...sources[i],clipId:card.clipId,cardSha256:await publisherPostCardDigest(card),expiresAtMs:card.expiresAtMs,committedAtMs:now}});hub.receive('p'+i,JSON.stringify({type:'source-retained/1',source:sources[i],payload:card}));await new Promise(r=>setTimeout(r,10));if(i<4){hub.receive('p'+i,JSON.stringify({type:'source-clip/1',source:sources[i],payload:{type:'clip-have',clipIds:[card.clipId]}}));downloads.push(hub.download(card.clipId,signal))}}
  await allStarted;assert.equal(hub.list().length,5);hub.syncSources(sources.slice(5));release();const results=await Promise.all(downloads);assert.deepEqual(results.map(parts=>parts[1].length),[10,11,12,13]);assert.equal(hub.list().length,5);
 }finally{release();hub.clear();for(const sender of senders)sender.clear()}
});

test('rebind preserves retained identities while four old transfers are still draining',async()=>{
 const ids=await Promise.all(Array.from({length:7},()=>createSourceIdentity())),sources=ids.map((x,i)=>({member:(i+20).toString(16).padStart(64,'0'),sourceKey:x.publicKey,generation:1})),engines=new Map(),senders=[],receipts=new Map(),expiresAtMs=Date.now()+120000,signal=new AbortController().signal,holderEngine=engine(engines);engines.set('h',holderEngine);for(let i=0;i<5;i++)engines.set('p'+i,engine(engines));let release,count=0,started;const gate=new Promise(r=>release=r),allStarted=new Promise(r=>started=r),fetch=holderEngine.fetch;holderEngine.fetch=async(...args)=>{if(++count===4)started();await gate;return fetch(...args)};
 const hubOptions={roomId:'room',expiresAtMs,engine:holderEngine,current:()=>true,peers:()=>['p0','p1','p2','p3','p4'],send:()=>true,canForward:()=>true,mayPublish:()=>true,committed:id=>receipts.get(id),changed(){},added(){}},hub=createSourceClipHub(hubOptions),downloads=[];
 try{
  for(let i=0;i<5;i++){const sender=createSourceClipHub({roomId:'room',expiresAtMs,engine:engines.get('p'+i),current:()=>true,peers:()=>[],send:()=>true,canForward:()=>true,mayPublish:(_s,_p,local)=>local,changed(){},added(){}});sender.register(sources[i],ids[i].privateKey);senders.push(sender);const card=await sender.publish(sources[i],'Retained '+i,items(10+i),2000,signal),now=Date.now();receipts.set(card.clipId,{now,entry:{...sources[i],clipId:card.clipId,cardSha256:await publisherPostCardDigest(card),expiresAtMs:card.expiresAtMs,committedAtMs:now}});hub.receive('p'+i,JSON.stringify({type:'source-retained/1',source:sources[i],payload:card}));await new Promise(r=>setTimeout(r,10));if(i<4){hub.receive('p'+i,JSON.stringify({type:'source-clip/1',source:sources[i],payload:{type:'clip-have',clipIds:[card.clipId]}}));downloads.push(hub.download(card.clipId,signal).catch(error=>error))}}
  await allStarted;assert.equal(hub.list().length,5);hub.detach();await hub.rebind(hubOptions);assert.equal(hub.list().length,5);hub.syncSources(sources.slice(5));release();const results=await Promise.all(downloads);assert(results.every(result=>result instanceof Error));for(let i=0;i<4;i++){const card=hub.list().find(x=>x.caption==='Retained '+i);assert(card);hub.receive('p'+i,JSON.stringify({type:'source-clip/1',source:sources[i],payload:{type:'clip-have',clipIds:[card.clipId]}}));assert.equal((await hub.download(card.clipId,signal))[1].length,10+i)}assert.equal(hub.list().length,5);
 }finally{release();hub.clear();for(const sender of senders)sender.clear()}
});

test('three active grants select two deterministically, prioritize local, and reconcile departures',async()=>{
 const ids=await Promise.all(Array.from({length:3},()=>createSourceIdentity())),sources=ids.map((id,i)=>({member:String(i+1).repeat(64),sourceKey:id.publicKey,generation:1})),now=Date.now(),expiresAtMs=now+120000,all=new Map(),e=engine(all),hub=createSourceClipHub({roomId:'room',expiresAtMs,engine:e,current:()=>true,peers:()=>['peer'],send:()=>true,canForward:()=>true,mayPublish:()=>true,changed(){},added(){}});
 const card=async i=>signClipCard({type:'clip-card',version:'semk2-clip/1',roomId:'room',sourceKey:sources[i].sourceKey,clipId:randomKey(),caption:'Source '+i,issuedAtMs:now,expiresAtMs,durationMs:2000,totalBytes:5,objectCount:2,manifest:{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'application/vnd.same-end.clip+json',codecConfigId:'clip-manifest/1',lengthBytes:100,infoHash:'a'.repeat(40),sha256:'b'.repeat(64)}},ids[i].privateKey);
 const deliver=(source,payload)=>hub.receive('peer',JSON.stringify({type:'source-clip/1',source,payload}));
 try{
  assert.equal(hub.syncSources([...sources].reverse()).omitted,1);const a=await card(0),b=await card(1),c=await card(2);deliver(sources[0],a);deliver(sources[1],b);deliver(sources[2],c);assert.deepEqual(new Set(hub.list().map(x=>x.clipId)),new Set([a.clipId,b.clipId]));
  assert.equal(hub.syncSources(sources,{source:sources[2],privateKey:ids[2].privateKey}).omitted,1);const own=await hub.publish(sources[2],'Local source',items(5),2000,new AbortController().signal);assert(hub.has(own.clipId));assert(hub.list().some(x=>x.clipId===a.clipId));assert(hub.list().some(x=>x.clipId===b.clipId));
  assert.equal(hub.syncSources([sources[1],sources[2]],{source:sources[2],privateKey:ids[2].privateKey}).omitted,0);const later=await card(1);deliver(sources[1],later);assert(hub.list().some(x=>x.clipId===later.clipId));
 }finally{hub.clear()}
});


test('newcomer receives exact committed signed caption with retained video after publisher leaves',async()=>{
 const identity=await createSourceIdentity(),source={member:'a'.repeat(64),sourceKey:identity.publicKey,generation:1},all=new Map(),hubs=new Map(),links=new Set(['p','h','n']),wire=[],expiresAtMs=Date.now()+120000;let authorised=true,receipt,captionReceipt;
 for(const id of links)all.set(id,engine(all));
 for(const id of links){const hub=createSourceClipHub({roomId:'room',expiresAtMs,engine:all.get(id),current:()=>links.has(id),peers:()=>[...links].filter(x=>x!==id),send:(to,raw)=>{if(JSON.parse(raw).type.startsWith('source-retained-caption')&&!hub.canSend(to,raw))return false;wire.push({from:id,to,raw});return true},canForward:()=>true,mayPublish:(_s,peer,local)=>authorised&&(local?id==='p':peer==='p'),committed:id=>receipt&&receipt.entry.clipId===id?receipt:undefined,committedCaption:id=>captionReceipt&&captionReceipt.entry.clipId===id?captionReceipt:undefined,changed(){},added(){}});hub.register(source,id==='p'?identity.privateKey:undefined);hubs.set(id,hub)}
 const drain=async()=>{for(let i=0;i<40;i++){await new Promise(r=>setTimeout(r,10));while(wire.length){const m=wire.shift();if(links.has(m.from)&&links.has(m.to))hubs.get(m.to).receive(m.from,m.raw)}}};
 try{
  links.delete('n');const p=hubs.get('p'),h=hubs.get('h'),n=hubs.get('n'),card=await p.publish(source,'Original',items(10),2000,new AbortController().signal);await drain();await h.download(card.clipId,new AbortController().signal);
  const proof=await signClipAudioProof({type:'clip-audio-transcript',version:'semk2-clip-audio/1',roomId:'room',sourceKey:source.sourceKey,clipId:card.clipId,manifestSha256:card.manifest.sha256,durationMs:2000,sampleStartMs:0,sampleEndMs:2000,id:randomKey(),revision:0,text:'A shot and a goal.'},identity.privateKey,card);
  const caption=await p.publishCaption(source,card,{text:'A shot is described.',model:'deepseek-flash',evidence:[{id:proof.id,revision:0,quote:'shot'}]},[proof],()=>true);await drain();assert.equal(h.captions().length,1);
  const now=Date.now(),entry={...source,clipId:card.clipId,cardSha256:await publisherPostCardDigest(card),expiresAtMs:card.expiresAtMs,committedAtMs:now};receipt={now,entry};
  authorised=false;links.delete('p');h.forgetPeer('p');links.add('n');await h.refreshCommitted();n.ready('h');h.ready('n');await drain();assert.equal(n.list().length,1);assert.equal(n.captions().length,0);
  const frame=payload=>JSON.stringify({type:'source-retained-caption/1',source,payload});n.receive('h',frame(caption));await drain();assert.equal(n.captions().length,0);
  captionReceipt={now,entry,captionSha256:await publisherCaptionDigest(caption)};n.receive('h',frame({...caption,text:'Forged'}));n.receive('h',frame({...caption,roomId:'other'}));n.receive('h',frame({...caption,signature:'A'.repeat(86)}));n.receive('h',JSON.stringify({type:'source-retained-caption/1',source:{...source,generation:2},payload:caption}));await drain();assert.equal(n.captions().length,0);
  await h.refreshCommitted();n.ready('h');await drain();assert.equal(n.captions().length,1);assert.equal(n.captions()[0].text,caption.text);assert.equal(n.captions()[0].evidence[0].transcript.signature,proof.signature);assert.equal((await n.download(card.clipId,new AbortController().signal))[1].length,10);
  assert.equal(n.exportRequest({sourceKey:source.sourceKey,postId:card.clipId,sha256:card.manifest.sha256}),false);
 }finally{for(const hub of hubs.values())hub.clear()}
});

test('disconnected source local read keeps its admitted identity and denies changed authority',async()=>{
 const identity=await createSourceIdentity();
 const source={member:'c'.repeat(64),sourceKey:identity.publicKey,generation:1};
 const all=new Map(),e=engine(all);let online=true,allowed=true;
 const hub=createSourceClipHub({roomId:'room',expiresAtMs:Date.now()+120000,engine:e,current:()=>online,peers:()=>[],send:()=>true,canForward:()=>true,mayPublish:()=>true,changed(){},added(){}});
 hub.register(source,identity.privateKey);
 try{
  const card=await hub.publish(source,'Saved',items(9),2000,new AbortController().signal);
  await hub.publishAudio(source,card,{bytes:Uint8Array.of(1,2,3),durationMs:2000},new AbortController().signal,()=>true);
  hub.detach();online=false;e.cache.clear();
  assert.equal(hub.audioHasLocal(card.clipId),true);
  assert.deepEqual([...await hub.readLocalAudio(card.clipId,new AbortController().signal,()=>allowed)],[1,2,3]);
  assert.equal((await hub.readLocal(card.clipId,new AbortController().signal,()=>allowed))[1].length,9);
  allowed=false;
  await assert.rejects(hub.readLocalAudio(card.clipId,new AbortController().signal,()=>allowed),/unavailable/);
  await assert.rejects(hub.readLocal(card.clipId,new AbortController().signal,()=>allowed),/unavailable/);
  allowed=true;hub.clearLocalAudio();assert.equal(hub.audioHasLocal(card.clipId),false);
  await assert.rejects(hub.readLocalAudio(card.clipId,new AbortController().signal,()=>allowed));
  await assert.rejects(hub.readLocal('unknown',new AbortController().signal,()=>allowed),/unavailable/);
  hub.clear();
  await assert.rejects(hub.readLocal(card.clipId,new AbortController().signal,()=>allowed),/unavailable/);
 }finally{hub.clear()}
});

test('saved source audio requires fresh exact live admission and verified bytes',async()=>{
 const identity=await createSourceIdentity(),source={member:'a'.repeat(64),sourceKey:identity.publicKey,generation:1},all=new Map(),expiresAtMs=Date.now()+120000,signal=new AbortController().signal;let allowed=true;
 const common={roomId:'room',expiresAtMs,current:()=>true,send:()=>true,canForward:()=>false,changed(){},added(){}};
 const producer=createSourceClipHub({...common,peers:()=>[],mayPublish:(_s,_p,local)=>local,engine:engine(all)}),viewer=createSourceClipHub({...common,peers:()=>['publisher'],mayPublish:(_s,p,local)=>!local&&p==='publisher'&&allowed,engine:engine(all)});producer.register(source,identity.privateKey);viewer.register(source);
 try{const parent=await producer.publish(source,'saved',items(5),2000,signal),audio=await producer.publishAudio(source,parent,{bytes:Uint8Array.of(1,2,3),durationMs:2000},signal,()=>true);
  assert.equal(await viewer.restoreSavedAudio(parent,audio,Uint8Array.of(1,2,3),source,()=>true),false);
  viewer.receive('publisher',JSON.stringify({type:'source-clip/1',source,payload:parent}));viewer.receive('publisher',JSON.stringify({type:'source-asset/1',source,payload:audio}));
  assert.equal(viewer.savedAudioCandidate(parent.clipId,source.sourceKey),'disk');
  assert.equal(viewer.savedAudioCandidate(parent.clipId,'A'.repeat(43)),undefined);
  assert.equal(await viewer.restoreSavedAudio(parent,audio,Uint8Array.of(9,2,3),source,()=>true),false);assert.equal(viewer.audioHasLocal(parent.clipId),false);
  assert.equal(await viewer.restoreSavedAudio(parent,audio,Uint8Array.of(1,2,3),source,()=>true),true);assert.deepEqual([...await viewer.readLocalAudio(parent.clipId,signal,()=>true)],[1,2,3]);
  assert.equal(viewer.savedAudioCandidate(parent.clipId,source.sourceKey),undefined,'the legacy live-source candidate is already complete');
  allowed=false;viewer.clearLocalAudio();assert.equal(viewer.savedAudioCandidate(parent.clipId,source.sourceKey),undefined);assert.equal(await viewer.restoreSavedAudio(parent,audio,Uint8Array.of(1,2,3),source,()=>true),false);
 }finally{producer.clear();viewer.clear()}
});

test('source speech fallback is bound, authorised and replays only from a current publisher',async()=>{
 const identity=await createSourceIdentity(),source={member:'c'.repeat(64),sourceKey:identity.publicKey,generation:1},all=new Map(),wire=[],expiresAtMs=Date.now()+120000;let authorised=true;
 for(const id of ['p','v','late'])all.set(id,engine(all));
 const make=id=>{const hub=createSourceClipHub({roomId:'room',expiresAtMs,engine:all.get(id),current:()=>true,peers:()=>['p','v','late'].filter(x=>x!==id),send:(to,raw)=>{wire.push({from:id,to,raw});return true},canForward:()=>true,mayPublish:(_s,peer,local)=>authorised&&(local?id==='p':peer==='p'),changed(){},added(){}});hub.register(source,id==='p'?identity.privateKey:undefined);return hub};
 const p=make('p'),v=make('v'),late=make('late');
 try{
  const card=await p.publish(source,'Original',items(9),2000,new AbortController().signal),cardRaw=wire.find(x=>x.to==='v'&&JSON.parse(x.raw).payload.type==='clip-card').raw;v.receive('p',cardRaw);wire.length=0;
  const proof=await signClipAudioProof({type:'clip-audio-transcript',version:'semk2-clip-audio/1',roomId:'room',sourceKey:source.sourceKey,clipId:card.clipId,manifestSha256:card.manifest.sha256,durationMs:card.durationMs,sampleStartMs:0,sampleEndMs:2000,id:randomKey(),revision:0,text:'A shot and a goal.'},identity.privateKey,card);
  assert.equal(p.publishRecognition(source,card,proof,()=>false),false);assert.equal(v.publishRecognition(source,card,proof,()=>true),false);
  assert.equal(p.publishRecognition(source,card,proof,()=>true),true);const frame=wire.find(x=>x.to==='v'&&JSON.parse(x.raw).payload.type==='clip-audio-transcript').raw;
  v.receive('late',frame);v.receive('p',JSON.stringify({...JSON.parse(frame),payload:{...proof,manifestSha256:'f'.repeat(64)}}));assert.equal(v.recognitions().length,0);
  v.receive('p',frame);assert.deepEqual(assertCaptionRead(v).recognitions,v.recognitions());assert.equal(v.recognitions()[0].text,proof.text);assert.equal(v.canSend('late',frame),false);
  late.receive('p',frame);assert.equal(late.recognitions().length,0);wire.length=0;late.receive('p',cardRaw);const want=wire.find(x=>x.from==='late'&&x.to==='p'&&JSON.parse(x.raw).payload.type==='clip-caption-want');assert(want);p.receive('late',want.raw);const replay=wire.find(x=>x.from==='p'&&x.to==='late'&&JSON.parse(x.raw).payload.type==='clip-audio-transcript');assert(replay);late.receive('p',replay.raw);assert.equal(late.recognitions().length,1);
  authorised=false;assert.equal(p.canSend('late',frame),false);assert.equal(p.recognitions().length,0);assert.equal(v.recognitions().length,0);assertCaptionRead(p);assertCaptionRead(v);assert.equal(p.publishRecognition(source,card,proof,()=>true),false);authorised=true;p.register({...source,generation:2},identity.privateKey);v.register({...source,generation:2});assert.equal(p.canSend('late',frame),false);assert.equal(p.recognitions().length,0);assert.equal(v.recognitions().length,0);authorised=false;const newViewer=make('v');try{newViewer.receive('p',cardRaw);newViewer.receive('p',frame);assert.equal(newViewer.recognitions().length,0)}finally{newViewer.clear()}
 }finally{p.clear();v.clear();late.clear()}
});

function assertCaptionRead(hub){const rows=hub.list().map(card=>hub.captionFor(card)),view={captions:rows.flatMap(r=>r.caption?[r.caption]:[]),recognitions:rows.flatMap(r=>r.recognition?[r.recognition]:[]),passages:rows.flatMap(r=>r.passages?[r.passages]:[])};assert.deepEqual(view,{captions:hub.captions(),recognitions:hub.recognitions(),passages:hub.passages()});return view}

test('additional publisher passages require current grant and replay in either order',async()=>{
 const identity=await createSourceIdentity(),source={member:'d'.repeat(64),sourceKey:identity.publicKey,generation:1},all=new Map(),wire=[],expiresAtMs=Date.now()+120000;let authorised=true;
 for(const id of ['p','v','late'])all.set(id,engine(all));
 const make=id=>{const h=createSourceClipHub({roomId:'room',expiresAtMs,engine:all.get(id),current:()=>true,peers:()=>['p','v','late'].filter(x=>x!==id),send:(to,raw)=>{wire.push({from:id,to,raw});return true},canForward:()=>true,mayPublish:(_s,peer,local)=>authorised&&(local?id==='p':peer==='p'),changed(){},added(){}});h.register(source,id==='p'?identity.privateKey:undefined);return h};
 const p=make('p'),v=make('v'),late=make('late');
 try{const card=await p.publish(source,'Original',items(9),2000,new AbortController().signal),cardRaw=wire.find(x=>x.to==='v'&&JSON.parse(x.raw).payload.type==='clip-card').raw;v.receive('p',cardRaw);wire.length=0;
 const base={type:'clip-audio-transcript',version:'semk2-clip-audio/1',roomId:'room',sourceKey:source.sourceKey,clipId:card.clipId,manifestSha256:card.manifest.sha256,durationMs:card.durationMs,revision:0};
 const a=await signClipAudioProof({...base,sampleStartMs:0,sampleEndMs:1000,id:randomKey(),text:'Green United pass into the box.'},identity.privateKey,card),b=await signClipAudioProof({...base,sampleStartMs:1000,sampleEndMs:2000,id:randomKey(),text:'the goalkeeper makes a save.'},identity.privateKey,card);
 assert.equal(p.publishPassages(source,card,a,b,()=>true),false);assert.equal(p.recognitions().length,0);
 assert(p.publishRecognition(source,card,a,()=>true));assert.equal(p.publishPassages(source,card,{...a,text:'Different signed proof.'},b,()=>true),false);assert.equal(p.passages().length,0);
 assert(p.publishPassages(source,card,a,b,()=>true));const frame=wire.find(x=>x.to==='v'&&JSON.parse(x.raw).payload.type==='clip-audio-passages/1').raw;
 v.receive('late',frame);assert.equal(v.passages().length,0);v.receive('p',frame);assertCaptionRead(v);assert.equal(v.passages().length,1);assert.equal(v.recognitions().length,1);assert.equal(v.canSend('late',frame),false);
 late.receive('p',frame);assert.equal(late.passages().length,0);wire.length=0;late.receive('p',cardRaw);const want=wire.find(x=>x.from==='late'&&x.to==='p'&&JSON.parse(x.raw).payload.type==='clip-caption-want');assert(want);p.receive('late',want.raw);const replay=wire.find(x=>x.from==='p'&&x.to==='late'&&JSON.parse(x.raw).payload.type==='clip-audio-passages/1');assert(replay);late.receive('p',replay.raw);assert.equal(late.passages().length,1);
 authorised=false;assert.equal(p.canSend('late',frame),false);assertCaptionRead(p);assertCaptionRead(v);assert.equal(v.passages().length,0);assert.equal(p.publishPassages(source,card,a,b,()=>true),false);
 }finally{p.clear();v.clear();late.clear()}
});

test('a second sharer can correct a call across its authorised peer path',async()=>{
 const identity=await createSourceIdentity();
 const source={member:'e'.repeat(64),sourceKey:identity.publicKey,generation:1};
 const engines=new Map(),frames=[],expiry=Date.now()+120000;
 let authorised=true;
 const hub=id=>{
  const transport=engine(engines);
  engines.set(id,transport);
  const value=createSourceClipHub({
   roomId:'room',expiresAtMs:expiry,engine:transport,current:()=>true,peers:()=>['publisher','viewer','other'].filter(peer=>peer!==id),
   send:(to,raw)=>{frames.push({from:id,to,raw});return true},
   canForward:()=>true,mayPublish:(_source,peer,local)=>authorised&&(local?id==='publisher':peer==='publisher'),
   changed(){},added(){},
  });
  value.register(source,id==='publisher'?identity.privateKey:undefined);
  return value;
 };
 const publisher=hub('publisher'),viewer=hub('viewer');
 try{
  const card=await publisher.publish(source,'Second sharer',items(4),2000,new AbortController().signal);
  const frame=type=>frames.findLast(f=>f.to==='viewer'&&JSON.parse(f.raw).payload.type===type).raw;
  viewer.receive('publisher',frame('clip-card'));
  const sample=(start,text)=>signClipAudioProof({
   type:'clip-audio-transcript',version:'semk2-clip-audio/1',roomId:'room',sourceKey:source.sourceKey,
   clipId:card.clipId,manifestSha256:card.manifest.sha256,durationMs:card.durationMs,
   sampleStartMs:start,sampleEndMs:start+1000,id:randomKey(),revision:0,text,
  },identity.privateKey,card);
  const primary=await sample(0,'The commentator says it was a goal.');
  const correction=await sample(1000,'The referee has ruled the goal out.');
  assert(publisher.publishRecognition(source,card,primary,()=>true));
  const opening=frame('clip-audio-transcript');viewer.receive('publisher',opening);
  assert(publisher.publishRecognition(source,card,correction,()=>true));
  const changed=frame('clip-audio-transcript');
  viewer.receive('other',changed);
  const unsigned=JSON.parse(changed);
  viewer.receive('publisher',JSON.stringify({...unsigned,source:{...source,generation:2}}));
  viewer.receive('publisher',JSON.stringify({...unsigned,payload:{...correction,text:'Correction: the match is over.'}}));
  assert.equal(viewer.recognitions()[0].signature,primary.signature);
  viewer.receive('publisher',changed);viewer.receive('publisher',opening);
  assert.deepEqual(viewer.recognitions().map(e=>e.signature),[correction.signature]);
  assert.equal(publisher.canSend('viewer',opening),false);
  assert.equal(publisher.canSend('viewer',changed),true);
  authorised=false;
  assert.equal(viewer.recognitions().length,0);
  assert.equal(publisher.canSend('viewer',changed),false);
 }finally{publisher.clear();viewer.clear()}
});

test('publisher signed small video negotiates and downloads through source hub, with grant-bound admission',async()=>{
 const identity=await createSourceIdentity(),source={member:'6'.repeat(64),sourceKey:identity.publicKey,generation:1},engines=new Map(),wire=[];let allowed=true;
 const expiresAtMs=Date.now()+120000;for(const id of ['p','v','late'])engines.set(id,engine(engines));
 const hubs=new Map();for(const id of engines.keys()) {const hub=createSourceClipHub({roomId:'room',expiresAtMs,engine:engines.get(id),current:()=>true,peers:()=>[...engines.keys()].filter(x=>x!==id),send:(to,raw)=>{wire.push({from:id,to,raw});return true},canForward:()=>true,mayPublish:(_s,peer,local)=>allowed&&(local?id==='p':peer==='p'),changed(){},added(){}});hubs.set(id,hub);hub.register(source,id==='p'?identity.privateKey:undefined)}
 const drain=async()=>{for(let i=0;i<10;i++){await Promise.resolve();let limit=1000;while(wire.length&&limit--){const m=wire.shift();hubs.get(m.to).receive(m.from,m.raw)}assert(limit>0)}};
 try{
  for(const [id,h] of hubs)for(const peer of engines.keys())if(peer!==id)h.ready(peer);await drain();
  const signal=new AbortController().signal,p=hubs.get('p'),v=hubs.get('v'),late=hubs.get('late');const parent=await p.publish(source,'Parent',items(20000),2000,signal);await drain();
  const envelope=await p.publishRendition(source,parent,items(3000),2000,signal,()=>true);const packets=wire.filter(x=>JSON.parse(x.raw).payload.type==='clip-rendition-card');assert(packets.length);const raw=packets.find(x=>x.to==='late').raw;
  wire.splice(0,wire.length,...wire.filter(x=>x.to!=='late'));await drain();assert.equal(v.parentForAsset(envelope.child.clipId),parent.clipId);assert.equal(v.available(envelope.child.clipId),1);assert.equal(v.representationCurrent(parent.clipId,envelope.child),true);assert.equal((await v.download(envelope.child.clipId,signal))[1].length,3000);assert.equal(v.has(envelope.child.clipId),true);
  const recovery={failed:parent,localOnly:true,eligible:child=>v.parentForAsset(child.clipId)===parent.clipId};
  assert.equal(v.recoveryChild(parent.clipId,recovery)?.clipId,envelope.child.clipId);
  assert.equal(v.recoveryChild(parent.clipId,{...recovery,eligible:()=>false}),undefined);
  const forged=JSON.parse(raw);forged.payload.parentSignature='forged';late.receive('p',JSON.stringify(forged));assert.equal(late.parentForAsset(envelope.child.clipId),undefined);
  assert.equal(p.canSend('late',raw),true);allowed=false;assert.equal(p.canSend('late',raw),false);late.receive('p',raw);assert.equal(late.parentForAsset(envelope.child.clipId),undefined);v.receive('p',raw);assert.equal(v.has(envelope.child.clipId),true);assert.equal((await v.download(envelope.child.clipId,signal))[1].length,3000);
  await assert.rejects(p.publishRendition(source,parent,items(500),2000,signal,()=>true),/authorization/i);
 }finally{for(const h of hubs.values())h.clear()}
});

test('an already-admitted child can be retrieved from retaining peer after publisher leaves',async()=>{
 const identity=await createSourceIdentity(),source={member:'6'.repeat(64),sourceKey:identity.publicKey,generation:1},engines=new Map(),wire=[],peers=new Set(['p','v','late']);let allowed=true;
 const expiresAtMs=Date.now()+120000;for(const id of peers)engines.set(id,engine(engines));
 const hubs=new Map();for(const id of engines.keys()){const hub=createSourceClipHub({roomId:'room',expiresAtMs,engine:engines.get(id),current:()=>true,peers:()=>[...peers].filter(x=>x!==id),send:(to,raw)=>{wire.push({from:id,to,raw});return true},canForward:()=>true,mayPublish:(_s,peer,local)=>allowed&&(local?id==='p':peer==='p'),changed(){},added(){}});hubs.set(id,hub);hub.register(source,id==='p'?identity.privateKey:undefined)}
 const drain=async()=>{for(let i=0;i<10;i++){await Promise.resolve();let limit=1000;while(wire.length&&limit--){const m=wire.shift();if(peers.has(m.from)&&peers.has(m.to))hubs.get(m.to).receive(m.from,m.raw)}assert(limit>0)}};
 try{for(const [id,h] of hubs)for(const peer of peers)if(peer!==id)h.ready(peer);await drain();const s=new AbortController().signal,p=hubs.get('p'),v=hubs.get('v'),late=hubs.get('late');const parent=await p.publish(source,'Parent',items(10000),2000,s);await drain();const child=await p.publishRendition(source,parent,items(3000),2000,s,()=>true);await drain();assert.equal(late.parentForAsset(child.child.clipId),parent.clipId);await v.download(parent.clipId,s);await v.download(child.child.clipId,s);await drain();allowed=false;peers.delete('p');for(const id of peers)hubs.get(id).forgetPeer('p');for(const id of peers)for(const peer of peers)if(id!==peer)hubs.get(id).ready(peer);await drain();assert.equal(late.available(child.child.clipId),1,'retainer should announce child availability');assert.equal((await late.download(child.child.clipId,s))[1].length,3000)}finally{for(const h of hubs.values())h.clear()}
});

test('additional publisher must introduce a fragment manifest before a holder can advertise it',async t=>{
 const identity=await createSourceIdentity(),source={member:'c'.repeat(64),sourceKey:identity.publicKey,generation:1};
 const engines=new Map(),hubs=new Map(),wire=[],expiresAtMs=Date.now()+120000;
 for(const id of ['publisher','helper','viewer'])engines.set(id,engine(engines));
 for(const [id,e] of engines){
  const hub=createSourceClipHub({selfId:id,roomId:'room',expiresAtMs,engine:e,current:()=>true,
   peers:()=>[...engines.keys()].filter(peer=>peer!==id),canForward:()=>true,
   send:(to,raw)=>{wire.push({from:id,to,raw});return true},
   mayPublish:(_source,peer,local)=>local?id==='publisher':peer==='publisher',changed(){},added(){}});
  hub.register(source,id==='publisher'?identity.privateKey:undefined);
  hubs.set(id,hub);t.after(()=>hub.clear());
 }
 const publisher=hubs.get('publisher'),viewer=hubs.get('viewer'),signal=new AbortController().signal;
 const parent=await publisher.publish(source,'Clip',items(9),2000,signal);
 const bytes=Uint8Array.from({length:135000},(_,i)=>(i*7)%251);
 await publisher.publishAudio(source,parent,{bytes,durationMs:2000},signal,()=>true);
 const frames=wire.filter(m=>m.from==='publisher'&&m.to==='viewer').map(m=>JSON.parse(m.raw));
 const deliver=(sender,m)=>viewer.receive(sender,JSON.stringify(m));
 for(const m of frames.filter(m=>!m.payload?.type?.startsWith('clip-audio-fragment-')))deliver('publisher',m);
 const card=frames.find(m=>m.payload?.type==='clip-audio-fragment-card'),have=frames.find(m=>m.payload?.type==='clip-audio-fragment-have');
 assert.ok(card);assert.ok(have);
 const e=engines.get('viewer'),fetch=e.fetch.bind(e),reads=[];
 e.fetch=(d,...args)=>{reads.push(d.infoHash);return fetch(d,...args)};
 deliver('helper',card);
 deliver('publisher',{...card,source:{...source,generation:2}});
 deliver('helper',have);
 await viewer.audioDownload(parent.clipId,signal);
 assert.deepEqual(reads,[viewer.audios()[0].audioDescriptor.infoHash]);
 e.cache.clear();reads.length=0;
 deliver('publisher',card);deliver('publisher',have);
 assert.deepEqual(await viewer.audioDownload(parent.clipId,signal),bytes);
 assert(reads.includes(card.payload.manifest.infoHash));
});

test('a viewer keeps admitted words when the sharer leaves and rejects further speech from that peer', async () => {
  const identity = await createSourceIdentity();
  const source = {member: 'c'.repeat(64), sourceKey: identity.publicKey, generation: 1};
  const engines = new Map(), wire = [], links = new Set(['publisher','viewer']);
  const expiresAtMs = Date.now() + 120000;
  let grant = 1;
  for (const id of links) engines.set(id, engine(engines));
  function hub(id) {
    const result = createSourceClipHub({
      roomId: 'room', expiresAtMs, engine: engines.get(id), current: () => true,
      peers: () => [...links].filter(peer => peer !== id),
      send(to,raw) { wire.push({from:id,to,raw}); return true; },
      canForward: () => true, changed() {}, added() {},
      mayPublish: (s,peer,local) => grant === s.generation && links.has('publisher') &&
        (local ? id === 'publisher' : peer === 'publisher'),
      mayDisplayAccepted: s => grant === s.generation
    });
    result.register(source, id === 'publisher' ? identity.privateKey : undefined);
    return result;
  }
  function sent(type) {
    return wire.find(m => m.to === 'viewer' && JSON.parse(m.raw).payload.type === type).raw;
  }
  const publisher = hub('publisher'), viewer = hub('viewer');
  try {
    const card = await publisher.publish(source, 'Original', items(9), 2000, new AbortController().signal);
    viewer.receive('publisher', sent('clip-card'));
    const reading = await signClipAudioProof({
      type: 'clip-audio-transcript', version: 'semk2-clip-audio/1', roomId: 'room',
      sourceKey: source.sourceKey, clipId: card.clipId, manifestSha256: card.manifest.sha256,
      durationMs: card.durationMs, sampleStartMs: 0, sampleEndMs: 2000,
      id: randomKey(), revision: 0, text: 'A shot and a goal.'
    }, identity.privateKey, card);
    assert(publisher.publishRecognition(source, card, reading, () => true));
    const frame = sent('clip-audio-transcript');
    viewer.receive('publisher', frame);
    assert.equal(viewer.recognitions().length, 1);

    links.delete('publisher');
    viewer.forgetPeer('publisher');
    assert.equal(viewer.recognitions()[0].text, reading.text);
    assert.equal(viewer.captionFor(card).recognition.text, reading.text);
    const {signature, ...unsigned} = reading;
    const revised = await signClipAudioProof({...unsigned, revision: 1, text: 'An unseen correction.'}, identity.privateKey, card);
    viewer.receive('publisher', JSON.stringify({...JSON.parse(frame), payload: revised}));
    assert.equal(viewer.recognitions()[0].text, reading.text);

    links.add('publisher');
    assert.equal(viewer.recognitions().length, 1);
    links.delete('publisher');
    grant = 2;
    assert.equal(viewer.recognitions().length, 0);
    assert.equal(viewer.captionFor(card).recognition, undefined);
    links.add('publisher');
    viewer.register({...source, generation: 2});
    viewer.receive('publisher', frame);
    assert.equal(viewer.recognitions().length, 0);
  } finally {
    publisher.clear();
    viewer.clear();
  }
});
test('additional publication is fenced if its local source interval becomes unsafe during preparation',async()=>{
 const identity=await createSourceIdentity(),source={member:'b'.repeat(64),sourceKey:identity.publicKey,generation:1},all=new Map(),e=engine(all);let current=true,release,entered;const gate=new Promise(r=>release=r),seen=new Promise(r=>entered=r);
 const hub=createSourceClipHub({roomId:'room',expiresAtMs:Date.now()+120000,engine:e,current:()=>true,peers:()=>[],send:()=>true,canForward:()=>true,mayPublish:()=>true,changed(){},added(){}});hub.register(source,identity.privateKey);
 try{const original=e.put;let once=true;e.put=async input=>{const result=await original(input);if(once){once=false;entered();await gate}return result};const pending=hub.publish(source,'Pending',items(9),2000,new AbortController().signal,()=>current);await seen;current=false;release();await assert.rejects(pending,/cancelled/i);assert.equal(hub.list().length,0)}finally{release?.();hub.clear()}
});

test('capture capacity ignores an unrelated source read but preserves local operation and grant fences',async()=>{
 const a=await createSourceIdentity(),b=await createSourceIdentity(),sources=[{member:'a'.repeat(64),sourceKey:a.publicKey,generation:1},{member:'b'.repeat(64),sourceKey:b.publicKey,generation:1}];
 const all=new Map(),wire=[],ea=engine(all),eb=engine(all);all.set('a',ea);all.set('b',eb);let allowed=true,releaseRead,enteredRead,releasePut,enteredPut;
 const expiresAtMs=Date.now()+120000;
 const make=(id,e)=>createSourceClipHub({roomId:'room',expiresAtMs,engine:e,current:()=>true,peers:()=>[id==='a'?'b':'a'],send:(to,raw)=>{wire.push({from:id,to,raw});return true},canForward:()=>true,mayPublish:(s,peer,local)=>allowed&&(local?id===s.member[0]:peer===s.member[0]),changed(){},added(){}});
 const ha=make('a',ea),hb=make('b',eb);for(const s of sources){ha.register(s,s===sources[0]?a.privateKey:undefined);hb.register(s,s===sources[1]?b.privateKey:undefined)}
 const drain=()=>{let n=0;while(wire.length){if(++n>1000)throw Error('message loop');const m=wire.shift();(m.to==='a'?ha:hb).receive(m.from,m.raw)}};
 try{
  ha.ready('b');hb.ready('a');drain();const remote=await hb.publish(sources[1],'Earlier',items(18),2000,new AbortController().signal);drain();
  const fetch=ea.fetch,readGate=new Promise(r=>releaseRead=r),readSeen=new Promise(r=>enteredRead=r);ea.fetch=async (...args)=>{enteredRead();await readGate;return fetch(...args)};
  const pendingRead=ha.download(remote.clipId,new AbortController().signal);await readSeen;assert.equal(ha.busy,true);assert.equal(ha.captureCapacity(sources[0]).busy,false);
  const put=ea.put,putGate=new Promise(r=>releasePut=r),putSeen=new Promise(r=>enteredPut=r);let once=true;ea.put=async value=>{if(once){once=false;enteredPut();await putGate}return put(value)};
  const pendingPost=ha.publish(sources[0],'Moment',items(19),2000,new AbortController().signal);await putSeen;assert.equal(ha.captureCapacity(sources[0]).busy,true);releasePut();const card=await pendingPost;assert.equal(ha.sourceFor(card.clipId).member,sources[0].member);assert.equal(ha.captureCapacity(sources[0]).busy,false);
  allowed=false;await assert.rejects(ha.publish(sources[0],'Revoked',items(20),2000,new AbortController().signal),/authorization/);assert.equal(ha.captureCapacity({...sources[0],generation:2}).busy,true);releaseRead();await pendingRead;
 }finally{releaseRead?.();releasePut?.();ha.clear();hb.clear()}
});


test('saved additional-publisher audio needs exact current committed child and survives source departure',async()=>{
 const identity=await createSourceIdentity(),source={member:'a'.repeat(64),sourceKey:identity.publicKey,generation:1},all=new Map(),expiresAtMs=Date.now()+120000,signal=new AbortController().signal;let proof,audioProof,grant=true,forward=true,changes=0,restoreRequests=0;
 const holderEngine=engine(all);
 const common={roomId:'room',expiresAtMs,current:()=>true,peers:()=>['newcomer'],send:()=>true,canForward:()=>forward,changed(){},added(){},committed:()=>proof,committedAudio:()=>audioProof,mayDisplayAccepted:s=>grant&&s.generation===1};
 const producer=createSourceClipHub({...common,peers:()=>[],mayPublish:(_s,_p,local)=>local,engine:engine(all)}),holder=createSourceClipHub({...common,mayPublish:()=>false,engine:holderEngine,changed:()=>changes++,restoreCandidate:()=>restoreRequests++});producer.register(source,identity.privateKey);await holder.enableStorage();
 try{const parent=await producer.publish(source,'saved',items(5),2000,signal),bytes=Uint8Array.of(1,2,3),audio=await producer.publishAudio(source,parent,{bytes,durationMs:2000},signal,()=>true),now=Date.now();
  proof={entry:{...source,clipId:parent.clipId,cardSha256:await publisherPostCardDigest(parent),committedAtMs:now,expiresAtMs:parent.expiresAtMs},now};audioProof={...proof,audioSha256:await publisherAudioDigest(audio)};
  const correct=audioProof;audioProof=undefined;assert.equal(await holder.restoreSavedAudio(parent,audio,bytes,source,()=>true),false);
  audioProof={...correct,audioSha256:'0'.repeat(64)};assert.equal(holder.savedAudioCandidate(parent.clipId,source.sourceKey),'disk');assert.equal(await holder.restoreSavedAudio(parent,audio,bytes,source,()=>true),false);
  assert.equal(holder.savedAudioCandidate(parent.clipId,source.sourceKey),undefined,'an identical proof does not reload a known mismatched signed row');
  holder.savedAudioWritten(parent.clipId);assert.equal(holder.savedAudioCandidate(parent.clipId,source.sourceKey),'disk');
  audioProof={...correct,entry:{...correct.entry,generation:2}};assert.equal(await holder.restoreSavedAudio(parent,audio,bytes,source,()=>true),false);
  audioProof={...correct,now:parent.expiresAtMs};assert.equal(await holder.restoreSavedAudio(parent,audio,bytes,source,()=>true),false);
  audioProof=correct;const {signature,...unsigned}=audio;const resigned=await signClipAudioAssetCard({...unsigned,manifestSha256:'f'.repeat(64)},identity.privateKey);assert.equal(await holder.restoreSavedAudio(parent,resigned,bytes,source,()=>true),false,'re-signed cross-parent child is not the committed child');
  assert.equal(await holder.restoreSavedAudio(parent,audio,bytes,{...source,generation:2},()=>true),false,'new grant cannot restore old audio');
  assert.equal(await holder.restoreSavedAudio(parent,audio,bytes,source,()=>true),true);assert.deepEqual([...await holder.readLocalAudio(parent.clipId,signal,()=>true)],[1,2,3]);
  assert.equal(holder.savedAudioCandidate(parent.clipId,source.sourceKey),undefined,'the verified portable copy is already complete');
  const before=changes;
  holder.receive('newcomer',JSON.stringify({type:'source-retained-audio/1',source,payload:audio}));
  await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(restoreRequests,0);assert.equal(changes,before,'a repeated authenticated audio card leaves the feed alone');
  holderEngine.cache.delete(audio.audioDescriptor.infoHash);
  const reseed=holder.savedAudioCandidate(parent.clipId,source.sourceKey);
  assert.equal(reseed?.audio?.signature,audio.signature);assert.deepEqual(reseed.source,source);
  const put=holderEngine.put;holderEngine.put=async()=>{throw Error('peer cache full')};
  assert.equal(holder.audioHas(parent.clipId),false,'withdraw the previous holder claim after eviction');
  const beforeFailure=changes;
  assert(await holder.restoreSavedAudio(reseed.parent,reseed.audio,undefined,reseed.source,()=>true));
  assert.equal(changes,beforeFailure,'a refused memory reseed leaves local playback and the feed unchanged');
  holderEngine.put=put;
  assert(await holder.restoreSavedAudio(reseed.parent,reseed.audio,undefined,reseed.source,()=>true));
  assert.equal(holder.savedAudioCandidate(parent.clipId,source.sourceKey),undefined);
  assert.equal(await holder.authorizeObject(audio.audioDescriptor.infoHash),true);grant=false;assert.equal(await holder.authorizeObject(audio.audioDescriptor.infoHash),false);assert.equal(holder.audioHasLocal(parent.clipId),false);grant=true;
  audioProof=undefined;assert.equal(await holder.authorizeObject(audio.audioDescriptor.infoHash),false);audioProof=correct;forward=false;assert.equal(await holder.authorizeObject(audio.audioDescriptor.infoHash),false);
 }finally{producer.clear();holder.clear()}
});


test('returned audio holder introduces exact committed parent and audio to newcomer',async()=>{
 const identity=await createSourceIdentity(),source={member:'b'.repeat(64),sourceKey:identity.publicKey,generation:1},all=new Map(),hubs=new Map(),wire=[],expiresAtMs=Date.now()+120000,signal=new AbortController().signal;let proof,audioProof,peers=['p','h'],forward=true;
 const make=who=>{const e=engine(all);all.set(who,e);const h=createSourceClipHub({roomId:'room',expiresAtMs,engine:e,current:()=>true,peers:()=>peers.filter(x=>x!==who),send:(to,raw)=>(wire.push({who,to,raw}),true),canForward:()=>forward,mayPublish:(_s,p,local)=>local?who==='p':p==='p',mayDisplayAccepted:()=>true,committed:()=>proof,committedAudio:()=>audioProof,changed(){},added(){}});hubs.set(who,h);return h};
 const producer=make('p');let holder=make('h'),newcomer;producer.register(source,identity.privateKey);await holder.enableStorage();
 const drain=async()=>{for(let i=0;i<80;i++){while(wire.length){const x=wire.shift();if(peers.includes(x.who)&&peers.includes(x.to))hubs.get(x.to)?.receive(x.who,x.raw)}for(const x of hubs.values())x.tick();await new Promise(r=>setTimeout(r,20))}};
 try{const parent=await producer.publish(source,'a retained moment',items(5),2000,signal),bytes=Uint8Array.of(1,2,3),audio=await producer.publishAudio(source,parent,{bytes,durationMs:2000},signal,()=>true),now=Date.now();proof={entry:{...source,clipId:parent.clipId,cardSha256:await publisherPostCardDigest(parent),committedAtMs:now,expiresAtMs:parent.expiresAtMs},now};audioProof={...proof,audioSha256:await publisherAudioDigest(audio)};
  peers=['h'];producer.clear();assert(await holder.restoreSavedAudio(parent,audio,bytes,source,()=>true));peers=['h','n'];newcomer=make('n');newcomer.discover([proof.entry]);newcomer.ready('h');holder.ready('n');await drain();
  assert.equal(newcomer.list().length,1);assert.equal(newcomer.audios().length,1);assert.equal(newcomer.audioAvailable(parent.clipId),1);assert.deepEqual([...await newcomer.audioDownload(parent.clipId,signal)], [...bytes]);
 }finally{producer.clear();holder.clear();newcomer?.clear()}
});


test('rebind during saved source audio inspection prevents stale restoration',async()=>{
 const identity=await createSourceIdentity(),source={member:'c'.repeat(64),sourceKey:identity.publicKey,generation:1},all=new Map(),expiresAtMs=Date.now()+120000,signal=new AbortController().signal;let proof,audioProof;
 const common={roomId:'room',expiresAtMs,current:()=>true,peers:()=>[],send:()=>true,canForward:()=>true,changed(){},added(){},committed:()=>proof,committedAudio:()=>audioProof,mayDisplayAccepted:()=>true};
 const producer=createSourceClipHub({...common,mayPublish:(_s,_p,local)=>local,engine:engine(all)}),opts={...common,mayPublish:()=>false,engine:engine(all)},holder=createSourceClipHub(opts);producer.register(source,identity.privateKey);await holder.enableStorage();
 try{const parent=await producer.publish(source,'saved',items(5),2000,signal),bytes=Uint8Array.of(1,2,3),audio=await producer.publishAudio(source,parent,{bytes,durationMs:2000},signal,()=>true),now=Date.now();proof={entry:{...source,clipId:parent.clipId,cardSha256:await publisherPostCardDigest(parent),committedAtMs:now,expiresAtMs:parent.expiresAtMs},now};audioProof={...proof,audioSha256:await publisherAudioDigest(audio)};
  let release,enter;const started=new Promise(r=>enter=r);globalThis.__sourceAudioGate=()=>{enter();return new Promise(r=>release=r)};const pending=holder.restoreSavedAudio(parent,audio,bytes,source,()=>true);await started;await holder.rebind(opts);release();assert.equal(await pending,false);assert.equal(holder.audioHasLocal(parent.clipId),false);
 }finally{delete globalThis.__sourceAudioGate;producer.clear();holder.clear()}
});

test('portable whole audio and a different active fragmented post retain separate object authority',async()=>{
 const identity=await createSourceIdentity(),source={member:'d'.repeat(64),sourceKey:identity.publicKey,generation:1},all=new Map(),wire=[],expiresAtMs=Date.now()+120000,signal=new AbortController().signal;let grant=true,proof,audioProof;
 for(const who of ['p','h'])all.set(who,engine(all));
 const make=who=>createSourceClipHub({roomId:'room',expiresAtMs,engine:all.get(who),current:()=>true,peers:()=>[who==='p'?'h':'p'],send:(to,raw)=>(wire.push({who,to,raw}),true),canForward:()=>true,mayPublish:(_s,p,local)=>local?who==='p':p==='p',mayDisplayAccepted:()=>grant,committed:id=>proof?.entry.clipId===id?proof:undefined,committedAudio:id=>audioProof?.entry.clipId===id?audioProof:undefined,changed(){},added(){}});
 const producer=make('p'),holder=make('h');producer.register(source,identity.privateKey);holder.register(source);await holder.enableStorage();
 const deliver=()=>{for(const m of wire.splice(0))if(m.who==='p'&&m.to==='h')holder.receive('p',m.raw)};
 try{
  const bytesA=Uint8Array.from({length:135000},(_,i)=>i%251),bytesB=Uint8Array.from({length:135000},(_,i)=>(i*7+3)%251);
  const a=await producer.publish(source,'A',items(5),2000,signal);deliver();const aa=await producer.publishAudio(source,a,{bytes:bytesA,durationMs:2000},signal,()=>true);
  const frameA=wire.map(x=>JSON.parse(x.raw)).find(x=>x.payload?.type==='clip-audio-fragment-card'&&x.payload.clipId===a.clipId);assert(frameA);deliver();await holder.audioDownload(a.clipId,signal);
  const now=Date.now();proof={entry:{...source,clipId:a.clipId,cardSha256:await publisherPostCardDigest(a),committedAtMs:now,expiresAtMs:a.expiresAtMs},now};audioProof={...proof,audioSha256:await publisherAudioDigest(aa)};assert(await holder.restoreSavedAudio(a,aa,bytesA,source,()=>true));
  const b=await producer.publish(source,'B',items(6),2000,signal);deliver();await producer.publishAudio(source,b,{bytes:bytesB,durationMs:2000},signal,()=>true);
  const frameB=wire.map(x=>JSON.parse(x.raw)).find(x=>x.payload?.type==='clip-audio-fragment-card'&&x.payload.clipId===b.clipId);assert(frameB);deliver();await holder.audioDownload(b.clipId,signal);
  const manifestA=frameA.payload.manifest.infoHash,manifestB=frameB.payload.manifest.infoHash;
  const bManifest=JSON.parse(new TextDecoder().decode(all.get('h').cache.get(manifestB))),pieceB=bManifest.objects[0].infoHash;
  assert.equal(await holder.authorizeObject(aa.audioDescriptor.infoHash),true,'portable exact whole object remains authorised');
  assert.equal(await holder.authorizeObject(manifestA),false,'uncommitted portable fragment manifest stays blocked');
  assert.equal(await holder.authorizeObject(manifestB),true,'other active post fragment manifest remains available');
  assert.equal(await holder.authorizeObject(pieceB),true,'other active post verified fragment remains available');
  assert.equal(await holder.authorizeObject('f'.repeat(40)),false,'unassociated hash cannot be served');
  grant=false;assert.equal(await holder.authorizeObject(manifestB),false,'revoked source cannot serve a fragment');assert.equal(await holder.authorizeObject(aa.audioDescriptor.infoHash),false,'revoked source cannot serve the portable whole');
 }finally{producer.clear();holder.clear()}
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,webcrypto} from 'node:crypto';
import {build} from 'esbuild';
import {makeCommentaryHandler} from '../infra/commentary-handler.mjs';
import {publisherPayload} from '../publisher-contract.mjs';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const built=await build({stdin:{contents:`export {createSourceClipHub} from './src/source-clip-hub';export {createSourceIdentity} from './src/authority';export {buildObjectInfo} from './src/object-integrity';export {createClipAudioAssets} from './src/clip-audio-assets';export {signClipCard} from './src/clip-contract';export {randomKey} from './src/authority';export {signClipAudioProof} from './src/clip-caption-room';export {createClipCaptionController} from './src/clip-caption-controller';`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'test-audio-inspector',setup(b){b.onResolve({filter:/^\.\/clip-audio$/},()=>({path:'decode',namespace:'caption-stub'}));b.onResolve({filter:/^\.\/local-transcriber$/},()=>({path:'speech',namespace:'caption-stub'}));b.onLoad({filter:/.*/,namespace:'caption-stub'},args=>({contents:args.path==='decode'?'export const decodeClipAudio=(...args)=>globalThis.__captionPipeline.decode(...args)':'export const localTranscriberPrepared=()=>true;export const acquireLocalSpeechLease=(...args)=>globalThis.__captionPipeline.acquire(...args)',loader:'js'}));b.onResolve({filter:/^\.\/clip-audio-asset-source$/},()=>({path:'inspector',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:'export const inspectClipAudioAsset=async()=>({durationMs:2000})',loader:'js'}))}}]});
const {createSourceClipHub,createSourceIdentity,buildObjectInfo,createClipAudioAssets,signClipCard,randomKey,signClipAudioProof,createClipCaptionController}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const digest=(name,b)=>createHash(name).update(b).digest('hex');
const input=(kind,sequence,bytes)=>({kind,track:'muxed',sequence,mediaStartMs:0,durationMs:sequence?2000:0,mime:'video/mp4; codecs="avc1.42E01E"',codecConfigId:'test',bytes});
const items=n=>[input('init',0,Uint8Array.of(1,2)),input('media',1,new Uint8Array(n).fill(3))];
function engine(all){const cache=new Map();return {cache,async put(input){const {bytes,...rest}=input,copy=bytes.slice(),info=await buildObjectInfo(copy),d={...rest,lengthBytes:copy.length,infoHash:digest('sha1',info.info),sha256:digest('sha256',copy)};cache.set(d.infoHash,copy);return d},has:id=>cache.has(id),peek:id=>cache.has(id),drop:id=>cache.delete(id),async fetch(d,peers,signal,_progress,lease){if(signal.aborted)throw Error('aborted');const found=cache.get(d.infoHash)||peers.map(p=>all.get(p)?.cache.get(d.infoHash)).find(Boolean);if(!found||digest('sha256',found)!==d.sha256)throw Error('missing or invalid bytes');const bytes=found.slice();lease?.put(0,bytes);cache.set(d.infoHash,bytes);return bytes}}}
test('two independent publishers route only authorized descriptors and survive one departure',async()=>{
 const a=await createSourceIdentity(),b=await createSourceIdentity(),sources=[{member:'a'.repeat(64),sourceKey:a.publicKey,generation:1},{member:'b'.repeat(64),sourceKey:b.publicKey,generation:1}];
 const engines=new Map(),hubs=new Map(),links=new Set(['a','b','v']),allowed=new Set(['a','b']),out=[];const expiresAtMs=Date.now()+120000;
 for(const id of links)engines.set(id,engine(engines));
 for(const id of links){const hub=createSourceClipHub({roomId:'room',expiresAtMs,engine:engines.get(id),current:()=>links.has(id),peers:()=>[...links].filter(x=>x!==id),canForward:()=>true,send:(to,raw)=>{out.push({from:id,to,raw});return true},mayPublish:(s,peer,local)=>{const who=s.member[0];return allowed.has(who)&&links.has(who)&&(local?id===who:peer===who)},changed(){},added(){}});hubs.set(id,hub);for(const s of sources)hub.register(s,id===s.member[0]?(id==='a'?a.privateKey:b.privateKey):undefined)}
 const drain=()=>{let count=0;while(out.length){if(++count>1000)throw Error('message loop');const m=out.shift();if(links.has(m.to)&&links.has(m.from))hubs.get(m.to).receive(m.from,m.raw)}};
 try{
  for(const id of links)for(const peer of links)if(id!==peer)hubs.get(id).ready(peer);drain();
  const first=await hubs.get('a').publish(sources[0],'Source A',items(11),2000,new AbortController().signal);drain();
  const second=await hubs.get('b').publish(sources[1],'Source B',items(12),2000,new AbortController().signal);drain();
  const viewer=hubs.get('v');assert.equal(viewer.list().length,2);assert.equal(viewer.admission(first.clipId).verifiedComplete,false);assert.equal(viewer.sourceFor(second.clipId).member,sources[1].member);
  assert.equal(viewer.canServeHash(first.manifest.infoHash),false);assert.equal((await viewer.download(first.clipId,new AbortController().signal))[1].length,11);assert.equal(viewer.admission(first.clipId).verifiedComplete,true);assert.equal(viewer.canServeHash(first.manifest.infoHash),true);assert.equal(await viewer.authorizeObject(first.manifest.infoHash),true);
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
  controller.attach({roomId,sourceKey:source.sourceKey,privateKey:identity.privateKey,available:true,current:()=>true,card:id=>producer.list().find(c=>c.clipId===id),read:async()=>({card,parts:[Uint8Array.of(1)]}),request:async(body,_signal)=>{const response=await gateway({rawPath:'/',requestContext:{http:{method:'POST'}},headers:{origin:'https://example.test',authorization:'Bearer '+session,'content-type':'application/json'},body:JSON.stringify({...body,publisher:{generation:1,peerId}})});assert.equal(response.statusCode,200);return JSON.parse(response.body)},publish:(card,result,proofs,current)=>producer.publishCaption(source,card,result,proofs,current),status:text=>{statuses.push(text);if(text.includes('AI description added'))complete()}});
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
 try{
  const signal=new AbortController().signal,card=await p.publish(source,'Member clip',items(10),2000,signal);await drain();const image=await p.publishStill(source,card,{bytes:jpeg,width:2,height:2,atMs:100},signal,()=>true),audio=await p.publishAudio(source,card,{bytes:Uint8Array.of(1,2,3),durationMs:2000},signal,()=>true);await drain();
  const bindings=[{sourceKey:source.sourceKey,postId:card.clipId,sha256:card.manifest.sha256},{sourceKey:source.sourceKey,postId:card.clipId,sha256:audio.audioDescriptor.sha256},{sourceKey:source.sourceKey,postId:`extra:${card.clipId}:${image.atMs}:${image.imageDescriptor.sha256}`,sha256:image.imageDescriptor.sha256}];
  assert.equal(p.exportRequest(bindings[0]),false);assert(v.exportRequest(bindings[0]));await drain();assert.equal(v.exportCan(bindings[0]),false);
  consent=true;for(const b of bindings){assert(p.exportRequest(b));assert(p.exportCan(b));assert(v.exportRequest(b));await drain();assert.equal(v.exportCan(b),true)}
  assert.equal(v.exportCan({...bindings[0],sourceKey:'A'.repeat(43)}),false);assert.equal(v.exportRequest({...bindings[0],sha256:'f'.repeat(64)}),false);
  consent=false;assert.equal(await p.revokeLocalExports(),true);await drain();for(const b of bindings)assert.equal(v.exportCan(b),false);
  consent=true;assert(v.exportRequest(bindings[0]));const req=wire.find(m=>m.from==='v'&&m.to==='p');wire.length=0;p.receive('v',req.raw);await new Promise(r=>setTimeout(r,10));const grant=wire.find(m=>JSON.parse(m.raw).payload.type==='export-permission-grant');assert(grant);assert(p.canSend('v',grant.raw));consent=false;assert(!p.canSend('v',grant.raw));await p.revokeLocalExports();v.receive('r',grant.raw);const forged=JSON.parse(grant.raw);v.receive('p',JSON.stringify({...forged,source:{...source,sourceKey:'A'.repeat(43)}}));v.receive('p',JSON.stringify({...forged,payload:{...forged.payload,sha256:'f'.repeat(64)}}));assert.equal(v.exportCan(bindings[0]),false);wire.length=0;
  consent=true;assert(v.exportRequest(bindings[0]));await drain();assert(v.exportCan(bindings[0]));
  authorized=false;assert.equal(v.exportCan(bindings[0]),false);authorized=true;assert.equal(v.exportCan(bindings[0]),false);assert(v.exportRequest(bindings[0]));await drain();assert(v.exportCan(bindings[0]));
  generation=2;const regrant={...source,generation};p.register(regrant,identity.privateKey);v.register(regrant);assert.equal(v.exportCan(bindings[0]),false);assert.equal(v.exportRequest(bindings[0]),false);v.receive('p',grant.raw);assert.equal(v.exportCan(bindings[0]),false);
  authorized=false;assert.equal(p.exportRequest(bindings[0]),false);assert.equal(v.exportRequest(bindings[0]),false);
 }finally{for(const hub of hubs.values())hub.clear()}
});

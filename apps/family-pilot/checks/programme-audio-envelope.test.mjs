import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const stub = `export function isCleanPeerFetchAbort(){return false}
export function createObjectPeerEngine(){return {async put(x){globalThis.__programmePuts.push(x);return {...Object.fromEntries(Object.entries(x).filter(([k])=>k!=='bytes')),lengthBytes:x.bytes.length,infoHash:(x.sequence+1).toString(16).padStart(40,'0'),sha256:(x.sequence+1).toString(16).padStart(64,'0')}},drop(){},close(){},stats(){return {}}}}`;
const built = await build({stdin:{contents:`export * from './src/programme-audio-envelope';export * from './src/live-audio-room';export * from './src/live-audio-rendition-publisher';export {signAudioRenditionHead} from './src/live-audio-rendition-contract';export {LIVE_AUDIO_MIME,LIVE_AUDIO_CONFIG} from './src/live-audio-contract'`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'fake-peer',setup(b){b.onResolve({filter:/\.\/peer-engine$/},()=>({path:'engine',namespace:'fake'}));b.onLoad({filter:/.*/,namespace:'fake'},()=>({contents:stub,loader:'js'}))}}]});
const {assertProgrammeAudioMediaEnvelope:check,PROGRAMME_AUDIO_SOURCE_ENVELOPE:envelope,createLiveAudioRoom,createLiveAudioRenditionPublisher,signAudioRenditionHead,LIVE_AUDIO_MIME,LIVE_AUDIO_CONFIG} = await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const pair=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
const key=Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url');
const id=n=>Buffer.from(new Uint8Array(32).fill(n)).toString('base64url');
const map={timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000};
const input=(profile,lengthBytes=40960,durationTicks=48000,timescale=48000)=>({profile,lengthBytes,durationTicks,timescale});
const object=(kind,seq,length=2,duration=48000)=>({kind,sequence:seq,bytes:new Uint8Array(length),mapping:map,...kind==='media'?{fragment:{startTicks:(seq-1)*48000,durationTicks:duration}}:{}});
const descriptor=n=>({kind:n?'media':'init',track:'audio',sequence:n,mediaStartMs:n?(n-1)*1000:0,durationMs:n?1000:0,startTicks:n?(n-1)*48000:0,durationTicks:n?48000:0,mime:LIVE_AUDIO_MIME,codecConfigId:LIVE_AUDIO_CONFIG,lengthBytes:100,infoHash:(n+1).toString(16).padStart(40,'0'),sha256:(n+1).toString(16).padStart(64,'0')});

test('per-fragment policy handles supported profiles and exact rational boundaries',()=>{
 assert(Object.isFrozen(envelope));
 for(const profile of ['legacy','aac96','aac48mono']){
  assert.doesNotThrow(()=>check(input(profile)));
  assert.throws(()=>check(input(profile,40961)),/envelope/);
  assert.doesNotThrow(()=>check(input(profile,1,1024)));
  assert.doesNotThrow(()=>check(input(profile,1,1023)));
  assert.doesNotThrow(()=>check({...input(profile,1,24000),previous:{durationTicks:24000,timescale:48000}}));
  assert.doesNotThrow(()=>check({...input(profile,1,24576),previous:{durationTicks:24576,timescale:48000}}));
  assert.throws(()=>check({...input(profile,1,24000),previous:{durationTicks:23999,timescale:48000}}),/sealed/);
  assert.throws(()=>check({...input(profile,1,24000),previous:{durationTicks:1023,timescale:44100}}),/sealed/);
  assert.doesNotThrow(()=>check(input(profile,8192,1,46)));
 }
});
test('fragment byte cap accepts its exact boundary independently of the rate ceiling',()=>{
 for(const profile of ['legacy','aac96','aac48mono']){
  assert.doesNotThrow(()=>check(input(profile,512*1024,16*48000)));
  assert.throws(()=>check(input(profile,512*1024+1,100*48000)),/Invalid programme audio envelope/);
 }
});
test('invalid clocks, sizes, profiles and unsafe integers fail before BigInt conversion',()=>{
 for(const change of [{profile:'other'},{durationTicks:0},{durationTicks:NaN},{durationTicks:Infinity},{durationTicks:1.5},{durationTicks:Number.MAX_SAFE_INTEGER+1},{timescale:0},{timescale:1000001},{timescale:NaN},{lengthBytes:0},{lengthBytes:-1},{lengthBytes:Infinity},{lengthBytes:Number.MAX_SAFE_INTEGER+1}]) assert.throws(()=>check({...input('legacy'),...change}));
 assert.throws(()=>check(input('legacy',Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER,48000)),/envelope/);
});
test('legacy and optional publication reject invalid media before object storage and preserve accepted heads',async()=>{
 const subtle=crypto.subtle,original=Object.getOwnPropertyDescriptor(subtle,'sign'),native=subtle.sign;let signs=0;Object.defineProperty(subtle,'sign',{configurable:true,value:function(...args){signs++;return Reflect.apply(native,this,args)}});
 globalThis.__programmePuts=[];const room=createLiveAudioRoom({selfId:'a',roomId:'r',sourceKey:key,iceServers:[],privateKey:pair.privateKey,enableRenditions:true,send:()=>true,current:()=>true,canForward:()=>false,now:()=>100000});
 try{
  room.beginCapture(id(1));await room.publish(object('init',0));await room.publish(object('media',1));await room.whenRenditionsSettled();const head=room.currentHead(),before=globalThis.__programmePuts.length,signsBefore=signs;
  await assert.rejects(room.publish(object('media',2,40961)),/envelope/);assert.equal(globalThis.__programmePuts.length,before);assert.deepEqual(room.currentHead(),head);assert.equal(signs,signsBefore);
  room.beginRendition('aac48mono',id(2));await room.publishRendition('aac48mono',object('init',0));await room.publishRendition('aac48mono',object('media',1));await room.whenRenditionsSettled();const lowBefore=globalThis.__programmePuts.length,lowHead=room.currentRenditionHead('aac48mono'),lowSigns=signs;assert.ok(lowHead);
  await assert.rejects(room.publishRendition('aac48mono',object('media',2,40961)),/envelope/);assert.equal(globalThis.__programmePuts.length,lowBefore);assert.deepEqual(room.currentRenditionHead('aac48mono'),lowHead);assert.equal(signs,lowSigns);
 }finally{room.close();delete globalThis.__programmePuts;if(original)Object.defineProperty(subtle,'sign',original);else delete subtle.sign}
});
test('lower-level metadata rejects oversized media without signing or replacing the last head',async()=>{
 let signs=0;const heads=[];const pub=createLiveAudioRenditionPublisher({roomId:'r',sourceKey:key,privateKey:pair.privateKey,current:()=>true,onHead:h=>heads.push(h),now:()=>100000,clock:()=>0,sign:async(...args)=>{signs++;return signAudioRenditionHead(...args)}});
 try{pub.beginCapture(id(1));pub.add('aac96',descriptor(0),map);pub.add('aac96',descriptor(1),map);await pub.whenSettled();const previous=pub.head('aac96'),count=signs;
  assert.throws(()=>pub.add('aac96',{...descriptor(2),lengthBytes:40961},map),/envelope/);assert.equal(signs,count);assert.deepEqual(pub.head('aac96'),previous);assert.equal(heads.length,1);
 }finally{pub.close()}
});

test('producer snapshots actual byte length and timing once before admission',async()=>{
 globalThis.__programmePuts=[];const room=createLiveAudioRoom({selfId:'a',roomId:'r',sourceKey:key,iceServers:[],privateKey:pair.privateKey,send:()=>true,current:()=>true,canForward:()=>false,now:()=>100000});
 try{
  room.beginCapture(id(3));await room.publish(object('init',0));await room.publish(object('media',1));const previous=room.currentHead(),count=globalThis.__programmePuts.length;
  const large=new Uint8Array(40961);Object.defineProperty(large,'length',{value:2});
  await assert.rejects(room.publish({...object('media',2),bytes:large}),/envelope/);assert.equal(globalThis.__programmePuts.length,count);assert.deepEqual(room.currentHead(),previous);
  let reads=0;const fragment={startTicks:48000,get durationTicks(){return ++reads===1?48000:1023}};
  await room.publish({...object('media',2),fragment});assert.equal(reads,1);assert.equal(globalThis.__programmePuts.at(-1).durationMs,1000);assert.equal(room.currentHead().media.at(-1).durationTicks,48000);
 }finally{room.close();delete globalThis.__programmePuts}
});

test('optional rendition cannot store a typed array with a false length',async()=>{
 globalThis.__programmePuts=[];const room=createLiveAudioRoom({selfId:'a',roomId:'r',sourceKey:key,iceServers:[],privateKey:pair.privateKey,enableRenditions:true,send:()=>true,current:()=>true,canForward:()=>false,now:()=>100000});
 try{
  room.beginCapture(id(4));room.beginRendition('aac48mono',id(5));await room.publishRendition('aac48mono',object('init',0));await room.publishRendition('aac48mono',object('media',1));await room.whenRenditionsSettled();
  const prior=room.currentRenditionHead('aac48mono'),count=globalThis.__programmePuts.length;assert.ok(prior);
  const large=new Uint8Array(40961);Object.defineProperty(large,'length',{value:2});
  await assert.rejects(room.publishRendition('aac48mono',{...object('media',2),bytes:large}),/envelope/);assert.equal(globalThis.__programmePuts.length,count);assert.deepEqual(room.currentRenditionHead('aac48mono'),prior);
 }finally{room.close();delete globalThis.__programmePuts}
});


test('short final legacy fragment seals capture until a new recording',async()=>{
 globalThis.__programmePuts=[];const room=createLiveAudioRoom({selfId:'a',roomId:'r',sourceKey:key,iceServers:[],privateKey:pair.privateKey,send:()=>true,current:()=>true,canForward:()=>false,now:()=>100000});
 try{room.beginCapture(id(10));await room.publish(object('init',0));await room.publish({...object('media',1),fragment:{startTicks:0,durationTicks:24000}});await room.publish({...object('media',2),fragment:{startTicks:24000,durationTicks:24000}});await room.publish({...object('media',3),fragment:{startTicks:48000,durationTicks:1023}});
  const accepted=room.currentHead(),count=globalThis.__programmePuts.length;assert.equal(accepted.state,'running');await assert.rejects(room.publish({...object('media',4),fragment:{startTicks:49023,durationTicks:24000}}),/sealed/);assert.equal(globalThis.__programmePuts.length,count);assert.deepEqual(room.currentHead(),accepted);
  await room.finish();assert.equal(room.currentHead().state,'ended');room.beginCapture(id(11));await room.publish(object('init',0));await room.publish(object('media',1));assert.equal(room.currentHead().epochId,id(11));
 }finally{room.close();delete globalThis.__programmePuts}
});
test('short optional fragment seals its epoch before storage and a replacement resets it',async()=>{
 globalThis.__programmePuts=[];const room=createLiveAudioRoom({selfId:'a',roomId:'r',sourceKey:key,iceServers:[],privateKey:pair.privateKey,enableRenditions:true,send:()=>true,current:()=>true,canForward:()=>false,now:()=>100000,clock:()=>0});
 try{room.beginCapture(id(12));room.beginRendition('aac48mono',id(13));await room.publishRendition('aac48mono',object('init',0));await room.publishRendition('aac48mono',{...object('media',1),fragment:{startTicks:0,durationTicks:24576}});await room.whenRenditionsSettled();await room.publishRendition('aac48mono',{...object('media',2),fragment:{startTicks:24576,durationTicks:1023}});
  const count=globalThis.__programmePuts.length,head=room.currentRenditionHead('aac48mono');await assert.rejects(room.publishRendition('aac48mono',{...object('media',3),fragment:{startTicks:25599,durationTicks:24000}}),/sealed/);assert.equal(globalThis.__programmePuts.length,count);assert.deepEqual(room.currentRenditionHead('aac48mono'),head);
  await room.finishRendition('aac48mono');assert.equal(room.currentRenditionHead('aac48mono').state,'ended');room.beginRendition('aac48mono',id(14));await room.publishRendition('aac48mono',object('init',0));await room.publishRendition('aac48mono',object('media',1));await room.whenRenditionsSettled();assert.equal(room.currentRenditionHead('aac48mono').epochId,id(14));
 }finally{room.close();delete globalThis.__programmePuts}
});
test('metadata publisher seals a short tail even while a signature is in flight',async()=>{
 let release;const gate=new Promise(r=>release=r);let signs=0;const pub=createLiveAudioRenditionPublisher({roomId:'r',sourceKey:key,privateKey:pair.privateKey,current:()=>true,onHead:()=>{},now:()=>100000,clock:()=>0,sign:async(...args)=>{signs++;await gate;return signAudioRenditionHead(...args)}});
 try{pub.beginCapture(id(15));pub.add('aac96',descriptor(0),map);pub.add('aac96',{...descriptor(1),durationTicks:24000,durationMs:500},map);pub.add('aac96',{...descriptor(2),startTicks:24000,mediaStartMs:500,durationTicks:1023,durationMs:1023*1000/48000},map);
  const before=pub.status('aac96').revision;assert.throws(()=>pub.add('aac96',{...descriptor(3),startTicks:25023,mediaStartMs:25023*1000/48000},map),/sealed/);assert.equal(pub.status('aac96').revision,before);assert.equal(signs,0);release();await pub.whenSettled();pub.finish('aac96');await pub.whenSettled();assert.equal(pub.head('aac96').state,'ended');
 }finally{release?.();pub.close()}
});

test('invalid optional short metadata cannot store, sign, or seal the accepted source',async()=>{
 globalThis.__programmePuts=[];const subtle=crypto.subtle,original=Object.getOwnPropertyDescriptor(subtle,'sign'),native=subtle.sign;let signs=0;Object.defineProperty(subtle,'sign',{configurable:true,value:function(...args){signs++;return Reflect.apply(native,this,args)}});
 const room=createLiveAudioRoom({selfId:'a',roomId:'r',sourceKey:key,iceServers:[],privateKey:pair.privateKey,enableRenditions:true,send:()=>true,current:()=>true,canForward:()=>false,now:()=>100000,clock:()=>0});
 try{
  room.beginCapture(id(16));room.beginRendition('aac48mono',id(17));await room.publishRendition('aac48mono',object('init',0));await room.publishRendition('aac48mono',object('media',1));await room.whenRenditionsSettled();
  const before=room.currentRenditionHead('aac48mono'),count=globalThis.__programmePuts.length,signed=signs;assert.ok(before);
  await assert.rejects(room.publishRendition('aac48mono',{...object('media',3),fragment:{startTicks:48000,durationTicks:1023}}),/Discontinuous/);
  assert.equal(globalThis.__programmePuts.length,count);assert.equal(signs,signed);assert.deepEqual(room.currentRenditionHead('aac48mono'),before);
  await assert.rejects(room.publishRendition('aac48mono',{...object('media',2),mapping:{...map,timescale:44100},fragment:{startTicks:48000,durationTicks:1023}}),/mapping/);
  assert.equal(globalThis.__programmePuts.length,count);assert.equal(signs,signed);assert.deepEqual(room.currentRenditionHead('aac48mono'),before);
  await room.publishRendition('aac48mono',object('media',2));await room.finishRendition('aac48mono');const after=room.currentRenditionHead('aac48mono');assert.equal(after.state,'ended');assert.equal(after.media.at(-1)[0],2);assert.equal(globalThis.__programmePuts.length,count+1);
 }finally{room.close();delete globalThis.__programmePuts;if(original)Object.defineProperty(subtle,'sign',original);else delete subtle.sign}
});

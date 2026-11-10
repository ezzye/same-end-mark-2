import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const stub=`import {createHash} from 'node:crypto';
export function isCleanPeerFetchAbort(e){return e?.cleanEngineAbort===true}
export function createObjectPeerEngine(o){const record={options:o,puts:[],drops:[]};globalThis.__renditionEngines.push(record);return {
 async connect(){},async handleSignal(){},async put(x){record.puts.push(x);const {bytes,...metadata}=x;return {...metadata,lengthBytes:bytes.length,infoHash:createHash('sha1').update(bytes).digest('hex'),sha256:createHash('sha256').update(bytes).digest('hex')}},
 async fetch(d,peers,signal){return globalThis.__renditionFetch?globalThis.__renditionFetch(d,peers,signal):new Uint8Array(d.lengthBytes)},drop(hash){record.drops.push(hash)},closePeer(){},stats(){return {}},close(){}}}`;
const built=await build({stdin:{contents:"export * from './src/live-audio-room';export * from './src/live-audio-rendition-contract'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'peer-fake',setup(b){b.onResolve({filter:/\.\/peer-engine$/},()=>({path:'fake',namespace:'fake'}));b.onLoad({filter:/.*/,namespace:'fake'},()=>({contents:stub,loader:'js'}))}}]});
const {createLiveAudioRoom,expandAudioRenditionDescriptor,signAudioRenditionHead}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
const pair=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']),key=Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url');
const id=n=>Buffer.from(new Uint8Array(32).fill(n)).toString('base64url');
const map={timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000};
const object=(kind,sequence,profile=0)=>({kind,sequence,bytes:new Uint8Array([kind==='init'?1:2,sequence,kind==='init'?0:profile]),mapping:map,...kind==='media'?{fragment:{startTicks:(sequence-1)*48000,durationTicks:48000}}:{}});
function setup(extra={}){let t=100000;const sent=[];globalThis.__renditionEngines??=[];const before=globalThis.__renditionEngines.length;const r=createLiveAudioRoom({selfId:'a',roomId:'r',sourceKey:key,iceServers:[],privateKey:pair.privateKey,current:()=>true,canForward:()=>false,send:(id,raw)=>(sent.push({id,message:JSON.parse(raw)}),true),now:()=>t,enableRenditions:true,...extra});return {r,sent,engine:globalThis.__renditionEngines[before],time:n=>t=n};}
const hello=(f,peer='b')=>{f.r.attach(peer);f.r.receive(peer,JSON.stringify({type:'live-audio-hello',version:1}));};
const subscribe=(f,peer,profiles)=>f.r.receive(peer,JSON.stringify({type:'live-audio-rendition-subscribe',version:2,profiles}));
async function source(){const f=setup();f.r.beginCapture(id(1));f.r.beginRendition('aac48mono',id(2));await f.r.publish(object('init',0));await f.r.publishRendition('aac48mono',object('init',0,1));await f.r.publish(object('media',1));await f.r.publishRendition('aac48mono',object('media',1,1));await f.r.whenRenditionsSettled();return f;}
const descriptors=h=>[expandAudioRenditionDescriptor(h.init,'init',h.profile,h.map),...h.media.map(d=>expandAudioRenditionDescriptor(d,'media',h.profile,h.map))];
test('optional profiles use one engine and store each main descriptor once; shared init hashes retain authority',async()=>{const f=await source();try{assert.equal(f.engine.puts.length,4);const main=f.r.currentRenditionHead('aac96'),low=f.r.currentRenditionHead('aac48mono');assert(main&&low);assert.equal(main.recordingId,low.recordingId);assert.notEqual(main.epochId,low.epochId);assert.equal(main.init[1],low.init[1]);assert(f.engine.options.canServeHash(low.init[1]));assert.equal(f.engine.options.maxCacheBytes,8*1024*1024);assert.equal(f.engine.options.pieceWindow,4);}finally{f.r.close()}});
test('legacy and independent modern subscriptions receive only their requested head profiles',async()=>{const f=await source();try{hello(f,'legacy');hello(f,'fast');hello(f,'slow');await Promise.resolve();subscribe(f,'fast',['aac96']);subscribe(f,'slow',['aac48mono']);f.sent.length=0;await f.r.finish();await f.r.finishRendition('aac48mono');await f.r.whenRenditionsSettled();const messages=p=>f.sent.filter(x=>x.id===p).map(x=>x.message);assert(messages('legacy').some(m=>m.type==='live-audio-head'));assert(messages('fast').some(m=>m.profile==='aac96'));assert(!messages('fast').some(m=>m.profile==='aac48mono'));assert(messages('slow').some(m=>m.profile==='aac48mono'));assert(!messages('slow').some(m=>m.profile==='aac96'));assert(!messages('slow').some(m=>m.type==='live-audio-head'));}finally{f.r.close()}});
test('modern fetches share the exact two-lease budget with legacy and keep slots until engine settlement',async()=>{const f=await source(),work=[];globalThis.__renditionFetch=(d,p,signal)=>new Promise((resolve,reject)=>work.push({resolve,reject,signal}));try{const low=descriptors(f.r.currentRenditionHead('aac48mono'))[1],legacy=f.r.currentHead().media[0];const one=f.r.fetchRendition('aac48mono',low),two=f.r.fetch(legacy);await assert.rejects(f.r.fetchRendition('aac96',descriptors(f.r.currentRenditionHead('aac96'))[1]),/capacity/);f.r.close();assert(work.every(x=>x.signal.aborted));work.forEach(x=>x.resolve(new Uint8Array(3)));await assert.rejects(one);await assert.rejects(two);}finally{delete globalThis.__renditionFetch;f.r.close()}});
test('relayed modern heads are verified, wanted only, and source echoes never replace local capture',async()=>{const src=await source(),viewer=setup({privateKey:undefined});try{hello(viewer);const low=src.r.currentRenditionHead('aac48mono');viewer.r.receive('b',JSON.stringify(low));assert.equal(viewer.r.currentRenditionHead('aac48mono'),undefined);viewer.r.subscribe(['aac48mono']);viewer.r.receive('b',JSON.stringify({...low,signature:'A'.repeat(86)}));assert.equal(viewer.r.currentRenditionHead('aac48mono'),undefined);viewer.r.receive('b',JSON.stringify(low));assert.deepEqual(viewer.r.currentRenditionHead('aac48mono'),low);hello(src);src.r.receive('b',JSON.stringify(low));assert.deepEqual(src.r.currentRenditionHead('aac48mono'),low);const changed=descriptors(low)[1];await assert.rejects(viewer.r.fetchRendition('aac48mono',{...changed,sequence:99}),/no longer available/);}finally{src.r.close();viewer.r.close()}});
test('legacy expiry leaves a still-valid modern profile and its fetch intact; replacement recording revokes it',async()=>{const src=await source(),viewer=setup({privateKey:undefined}),work=[];globalThis.__renditionFetch=(d,p,signal)=>new Promise((resolve,reject)=>work.push({resolve,reject,signal}));try{hello(viewer);viewer.r.subscribe(['aac48mono']);const low=src.r.currentRenditionHead('aac48mono');const {signature,...body}=low;const longer=await signAudioRenditionHead({...body,expiresAtMs:125000},pair.privateKey);viewer.r.receive('b',JSON.stringify(src.r.currentHead()));viewer.r.receive('b',JSON.stringify(longer));viewer.time(110000);const pending=viewer.r.fetchRendition('aac48mono',descriptors(longer)[1]);viewer.time(116000);viewer.r.tick();assert.equal(viewer.r.currentHead(),undefined);assert.equal(work[0].signal.aborted,false);work[0].resolve(new Uint8Array(3));await pending;const next=viewer.r.fetchRendition('aac48mono',descriptors(longer)[1]);src.time(116001);src.r.beginCapture(id(3));await src.r.publish(object('init',0));await src.r.publish(object('media',1));viewer.time(116001);viewer.r.receive('b',JSON.stringify(src.r.currentHead()));assert(work[1].signal.aborted);assert.equal(viewer.r.currentRenditionHead('aac48mono'),undefined);work[1].resolve(new Uint8Array(3));await assert.rejects(next);viewer.r.receive('b',JSON.stringify(longer));assert.equal(viewer.r.currentRenditionHead('aac48mono'),undefined);}finally{delete globalThis.__renditionFetch;src.r.close();viewer.r.close()}});
test('old source fallback and reconnect preserve a usable legacy head without negotiating imaginary availability',async()=>{const old=setup({enableRenditions:undefined}),viewer=setup({privateKey:undefined});try{old.r.beginCapture(id(1));await old.r.publish(object('init',0));await old.r.publish(object('media',1));hello(viewer);viewer.r.subscribe(['aac48mono']);viewer.r.receive('b',JSON.stringify(old.r.currentHead()));assert(viewer.r.currentHead());assert.equal(viewer.r.currentRenditionHead('aac48mono'),undefined);assert.equal(old.sent.some(x=>x.message.type.startsWith('live-audio-rendition')),false);assert.equal(viewer.r.canSend('b',JSON.stringify({type:'live-audio-rendition-subscribe',version:2,profiles:['aac48mono']})),true);}finally{old.r.close();viewer.r.close()}});

test('a held old finish cannot terminate replacement modern capture',async()=>{
 const f=await source(),subtle=crypto.subtle,native=subtle.sign,prior=Object.getOwnPropertyDescriptor(subtle,'sign');let release,started;const gate=new Promise(r=>release=r),observed=new Promise(r=>started=r);
 try{
  Object.defineProperty(subtle,'sign',{configurable:true,value:function(...args){const signed=Reflect.apply(native,this,args);started();return gate.then(()=>signed)}});
  const oldFinish=f.r.finish();await observed;f.r.beginCapture(id(3));
  if(prior)Object.defineProperty(subtle,'sign',prior);else delete subtle.sign;
  await f.r.publish(object('init',0));await f.r.publish(object('media',1));await f.r.whenRenditionsSettled();release();await oldFinish;
  const h=f.r.currentRenditionHead('aac96');assert.equal(h.recordingId,id(3));assert.equal(h.state,'running');
 }finally{release?.();if(prior)Object.defineProperty(subtle,'sign',prior);else delete subtle.sign;f.r.close()}
});
test('subscription and hello churn coalesce latest response and close removes its one timer',async()=>{
 const timers=new Map();let serial=0;const f=setup({setTimer:(fn,ms)=>{const n=++serial;timers.set(n,{fn,ms});return n},clearTimer:n=>timers.delete(n)});
 try{
  f.r.beginCapture(id(1));await f.r.publish(object('init',0));await f.r.publish(object('media',1));await f.r.whenRenditionsSettled();hello(f);await Promise.resolve();subscribe(f,'b',['aac96']);
  f.sent.length=0;for(let i=0;i<100;i++){subscribe(f,'b',i%2?['aac96']:['aac48mono']);f.r.receive('b',JSON.stringify({type:'live-audio-hello',version:1}));}
  assert.equal(f.sent.length,0,'repeated inbound requests do not immediately amplify outbound heads or subscriptions');assert.equal(timers.size,1,'one latest response timer per peer');
  subscribe(f,'b',['aac48mono']);f.r.close();assert.equal(timers.size,0);
 }finally{f.r.close()}
});
test('reentrant observer replacement never broadcasts the abandoned modern head',async()=>{
 let f,replaced=false;f=setup({onRenditionHead:()=>{if(!replaced){replaced=true;f.r.beginCapture(id(3))}}});
 try{hello(f);subscribe(f,'b',['aac96']);f.r.beginCapture(id(1));await f.r.publish(object('init',0));await f.r.publish(object('media',1));await f.r.whenRenditionsSettled();assert(replaced);assert(!f.sent.some(x=>x.message.type==='live-audio-rendition-head'&&x.message.recordingId===id(1)));assert.equal(f.r.currentRenditionHead('aac96'),undefined);}finally{f.r.close()}
});

test('old optional finish cannot end a same-turn capture or rendition replacement',async()=>{
 for(const captureChanged of [false,true]){const f=await source();try{const oldFinish=f.r.finishRendition('aac48mono');if(captureChanged){f.r.beginCapture(id(3));await f.r.publish(object('init',0));await f.r.publish(object('media',1));}f.r.beginRendition('aac48mono',id(4));await f.r.publishRendition('aac48mono',object('init',0,1));await f.r.publishRendition('aac48mono',object('media',1,1));await oldFinish;const settled=await f.r.whenRenditionsSettled();assert.ok(f.r.currentRenditionHead('aac48mono'),JSON.stringify({captureChanged,settled,main:f.r.currentRenditionHead('aac96'),low:f.r.currentRenditionHead('aac48mono')??null}));assert.equal(f.r.currentRenditionHead('aac48mono').epochId,id(4));assert.equal(f.r.currentRenditionHead('aac48mono').state,'running');}finally{f.r.close()}}
});

test('a new legacy fallback recording is newer than the prior optional epoch watermark',async()=>{
 const f=await source(),viewer=setup({privateKey:undefined});try{
  f.r.beginRendition('aac48mono',id(4));await f.r.publishRendition('aac48mono',object('init',0,1));await f.r.publishRendition('aac48mono',object('media',1,1));await f.r.whenRenditionsSettled();
  const optional=f.r.currentRenditionHead('aac48mono');hello(viewer);viewer.r.subscribe(['aac48mono']);viewer.r.receive('b',JSON.stringify(optional));assert(viewer.r.currentRenditionHead('aac48mono'));
  f.r.beginCapture(id(5));await f.r.publish(object('init',0));await f.r.publish(object('media',1));const legacy=f.r.currentHead();assert(legacy.issuedAtMs>optional.issuedAtMs);viewer.r.receive('b',JSON.stringify(legacy));assert.equal(viewer.r.currentHead().epochId,id(5));assert.equal(viewer.r.currentRenditionHead('aac48mono'),undefined);
 }finally{f.r.close();viewer.r.close()}
});

test('held legacy signing cannot regress a newer optional issue watermark',async()=>{
 const f=await source(),subtle=crypto.subtle,native=subtle.sign,prior=Object.getOwnPropertyDescriptor(subtle,'sign');let release,started,first=true;const gate=new Promise(r=>release=r),observed=new Promise(r=>started=r);
 try{
  Object.defineProperty(subtle,'sign',{configurable:true,value:function(...args){const signed=Reflect.apply(native,this,args);if(!first)return signed;first=false;started();return gate.then(()=>signed)}});
  const legacyPublish=f.r.publish(object('media',2));await observed;f.r.beginRendition('aac48mono',id(4));await f.r.publishRendition('aac48mono',object('init',0,1));await f.r.publishRendition('aac48mono',object('media',1,1));await f.r.whenRenditionsSettled();const low=f.r.currentRenditionHead('aac48mono');assert(low.issuedAtMs>f.r.currentHead().issuedAtMs);release();await legacyPublish;
  if(prior)Object.defineProperty(subtle,'sign',prior);else delete subtle.sign;
  f.r.beginCapture(id(5));await f.r.publish(object('init',0));await f.r.publish(object('media',1));assert(f.r.currentHead().issuedAtMs>low.issuedAtMs);
 }finally{release?.();if(prior)Object.defineProperty(subtle,'sign',prior);else delete subtle.sign;f.r.close()}
});
test('primary finishes while optional final signing is held and lower media can drain after primary end',async()=>{
 const f=await source(),subtle=crypto.subtle,native=subtle.sign,prior=Object.getOwnPropertyDescriptor(subtle,'sign');let release,started;const gate=new Promise(r=>release=r),observed=new Promise(r=>started=r);let held=false;
 try{
  await f.r.finish();assert.equal(f.r.currentHead().state,'ended');assert.equal(f.r.sourceCaptureId(),id(1));assert.throws(()=>f.r.beginRendition('aac48mono',id(4)));await f.r.publishRendition('aac48mono',object('media',2,1));
  Object.defineProperty(subtle,'sign',{configurable:true,value:function(...args){const raw=new TextDecoder().decode(args[2]);const signed=Reflect.apply(native,this,args);if(!held&&raw.includes('same-end.live-audio-rendition-head.v2')&&raw.includes('"profile":"aac48mono"')&&raw.includes('"state":"ended"')){held=true;started();return gate.then(()=>signed)}return signed}});
  const lowFinish=f.r.finishRendition('aac48mono');await observed;assert.equal(f.r.currentHead().state,'ended');await assert.rejects(f.r.publishRendition('aac48mono',object('media',3,1)));release();await lowFinish;assert.equal(f.r.currentRenditionHead('aac48mono').state,'ended');
 }finally{release?.();if(prior)Object.defineProperty(subtle,'sign',prior);else delete subtle.sign;f.r.close()}
});
test('held optional finish cannot terminate or corrupt a replacement parent after primary end',async()=>{
 const f=await source(),subtle=crypto.subtle,native=subtle.sign,prior=Object.getOwnPropertyDescriptor(subtle,'sign');let release,started;const gate=new Promise(r=>release=r),observed=new Promise(r=>started=r);let held=false;
 try{Object.defineProperty(subtle,'sign',{configurable:true,value:function(...args){const raw=new TextDecoder().decode(args[2]);const signed=Reflect.apply(native,this,args);if(!held&&raw.includes('same-end.live-audio-rendition-head.v2')&&raw.includes('"profile":"aac48mono"')&&raw.includes('"state":"ended"')){held=true;started();return gate.then(()=>signed)}return signed}});const low=f.r.finishRendition('aac48mono');await observed;await f.r.finish();assert.equal(f.r.currentHead().state,'ended');f.r.beginCapture(id(3));await f.r.publish(object('init',0));await f.r.publish(object('media',1));release();await low;assert.equal(f.r.sourceCaptureId(),id(3));assert.equal(f.r.currentHead().epochId,id(3));assert.equal(f.r.currentHead().state,'running');}finally{release?.();if(prior)Object.defineProperty(subtle,'sign',prior);else delete subtle.sign;f.r.close()}
});

test('main legacy and rendition descriptors authorize the same signed bytes independent of field order',async()=>{
 const f=await source();try{
  const legacy=[f.r.currentHead().init,...f.r.currentHead().media],modern=descriptors(f.r.currentRenditionHead('aac96'));
  for(let i=0;i<legacy.length;i++){
   assert.deepEqual(legacy[i],modern[i],'the signed flat descriptor values are identical');
   assert.notEqual(JSON.stringify(legacy[i]),JSON.stringify(modern[i]),'the two real wire versions insert fields differently');
   assert.equal((await f.r.fetchRendition('aac96',legacy[i])).length,legacy[i].lengthBytes);
   assert.equal((await f.r.fetch(modern[i])).length,modern[i].lengthBytes);
  }
 }finally{f.r.close()}
});
test('audio descriptor aliases still reject changed, extra and accessor fields',async()=>{
 const f=await source();try{
  const d=descriptors(f.r.currentRenditionHead('aac96'))[1];
  for(const change of [{sequence:d.sequence+1},{durationTicks:d.durationTicks+1},{codecConfigId:'other'},{sha256:'0'.repeat(64)},{extra:true}])await assert.rejects(f.r.fetchRendition('aac96',{...d,...change}),/no longer available/);
  let called=0;const accessor={...d};Object.defineProperty(accessor,'sequence',{enumerable:true,get(){called++;return d.sequence}});
  await assert.rejects(f.r.fetchRendition('aac96',accessor),/no longer available/);assert.equal(called,0);
 }finally{f.r.close()}
});

test('partial modern publication keeps legacy main available alongside modern low metadata',async()=>{const f=setup(),subtle=crypto.subtle,native=subtle.sign,prior=Object.getOwnPropertyDescriptor(subtle,'sign');try{Object.defineProperty(subtle,'sign',{configurable:true,value:function(...args){const raw=new TextDecoder().decode(args[2]);if(raw.includes('same-end.live-audio-rendition-head.v2')&&raw.includes('"profile":"aac96"'))return Promise.reject(Error('main metadata unavailable'));return Reflect.apply(native,this,args)}});f.r.beginCapture(id(1));f.r.beginRendition('aac48mono',id(2));await f.r.publish(object('init',0));await f.r.publishRendition('aac48mono',object('init',0,1));await f.r.publish(object('media',1));await f.r.publishRendition('aac48mono',object('media',1,1));await f.r.whenRenditionsSettled();assert.equal(f.r.currentRenditionHead('aac96'),undefined);assert(f.r.currentRenditionHead('aac48mono'));hello(f);subscribe(f,'b',['aac96','aac48mono']);f.sent.length=0;await f.r.publish(object('media',2));await f.r.publishRendition('aac48mono',object('media',2,1));await f.r.finishRendition('aac48mono');await f.r.finish();assert(f.sent.some(x=>x.id==='b'&&x.message.type==='live-audio-head'),'legacy main remains announced despite available modern low');assert(f.sent.some(x=>x.id==='b'&&x.message.profile==='aac48mono'));assert(f.r.canSend('b',JSON.stringify(f.r.currentHead())),'authenticated chat gate also permits the fallback legacy head');}finally{if(prior)Object.defineProperty(subtle,'sign',prior);else delete subtle.sign;f.r.close()}});

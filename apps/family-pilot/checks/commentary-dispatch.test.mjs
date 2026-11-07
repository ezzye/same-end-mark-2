import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';const {build}=createRequire(process.cwd()+'/package.json')('esbuild');
import {webcrypto} from 'node:crypto';
const built=await build({stdin:{contents:"export * from './src/ai-request-queue';export * from './src/ai-request';export * from './src/commentary-controller';export * from './src/transcript-room';export * from './src/authority';",resolveDir:process.cwd(),sourcefile:'ai-queue-test.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createAiRequestQueue,createCommentaryController,createTranscriptRoom,createSourceIdentity,boundedRequest}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
const settled=p=>p.then(value=>({ok:true,value}),error=>({ok:false,error}));
const flush=async()=>{for(let i=0;i<30;i++)await Promise.resolve()};
function fakeClock(){const oldSet=globalThis.setTimeout,oldClear=globalThis.clearTimeout,oldPerf=Object.getOwnPropertyDescriptor(globalThis,'performance');let now=0,id=0;const timers=new Map();globalThis.setTimeout=(fn,delay=0)=>{const n=++id;timers.set(n,{at:now+Math.max(0,Number(delay)),fn});return n};globalThis.clearTimeout=n=>timers.delete(n);Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>now}});return {async tick(ms){const end=now+ms;await flush();for(;;){const next=[...timers].filter(([,v])=>v.at<=end).sort((a,b)=>a[1].at-b[1].at||a[0]-b[0])[0];if(!next)break;now=next[1].at;timers.delete(next[0]);next[1].fn();await flush()}now=end;await flush()},restore(){globalThis.setTimeout=oldSet;globalThis.clearTimeout=oldClear;Object.defineProperty(globalThis,'performance',oldPerf)}}}
const response=value=>new Response(JSON.stringify(value),{status:200});
const config=(overrides={})=>({url:'https://owned.example/api',token:'private-test-token',intervalMs:30000,maxRequests:240,current:()=>true,...overrides});
const go=(q,id,purpose,signal=new AbortController().signal)=>settled(q.request({id},signal,purpose));
async function withMocks(fn){const clock=fakeClock(),original=globalThis.fetch,calls=[];globalThis.fetch=(url,options)=>{const d=deferred();calls.push({url,options,deferred:d,at:performance.now()});return d.promise};try{await fn({clock,calls})}finally{globalThis.fetch=original;clock.restore()}}

async function setup(){
 Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});const identity=await createSourceIdentity(),room=createTranscriptRoom(()=>{});room.attach({roomId:'room',sourceKey:identity.publicKey,privateKey:identity.privateKey,current:()=>true,peers:()=>[],send:()=>true,changed:()=>{}});const q=createAiRequestQueue();q.attach(config({intervalMs:60000}));const published=[];const c=createCommentaryController();c.attach({roomId:'room',sourceKey:identity.publicKey,token:'test',config:{available:true,url:'https://owned.example/',intervalMs:30000,maxRequests:240},current:()=>true,active:()=>true,transcripts:()=>room.list(),request:q.request,publish:async(result,snapshot,current)=>published.push({result,snapshot,current:current()}),status:()=>{}});c.enable(true);return {room,q,c,published,async emit(text,t,end=t+1000){await room.publish(text,t,end);c.observe();await flush()}};
}
test('continuous speech refreshes the actual request at the shared slot and binds its response',()=>withMocks(async({clock,calls})=>{
 const f=await setup();const busy=go(f.q,'busy','clip-caption');calls[0].deferred.resolve(response({}));await busy;
 await f.emit('The final whistle has gone',0);for(let t=10000;t<=50000;t+=10000){await clock.tick(10000);await f.emit('A routine attack continues',t)}
 await clock.tick(10000);assert.equal(calls.length,2);const body=JSON.parse(calls[1].options.body);assert(body.transcripts.every(t=>t.startMs>=30000));assert(!body.transcripts.some(t=>/whistle/.test(t.text)));const cited=body.transcripts.at(-1);await f.emit('Another clear attack',52000);calls[1].deferred.resolve(response({requestId:body.requestId,result:{text:'An attack is heard.',model:'deepseek-flash',evidence:[{id:cited.id,revision:cited.revision,quote:'attack'}]}}));await flush();assert.equal(f.published.length,1);assert.equal(f.published[0].current,true);assert.deepEqual(f.published[0].snapshot.map(t=>t.id),body.transcripts.map(t=>t.id));f.c.detach();f.q.detach();
}));
test('opt-out or correction prevents a waiting request from dispatching',()=>withMocks(async({clock,calls})=>{
 for(const change of ['optout','correction']){const f=await setup();const busy=go(f.q,'busy','clip-caption');calls.at(-1).deferred.resolve(response({}));await busy;await f.emit('A clear attack develops',0);await clock.tick(30000);if(change==='optout')f.c.enable(false);else{await f.room.correct(f.room.list().at(-1).id,'The earlier words were corrected');f.c.observe()}const count=calls.length;await clock.tick(30000);assert.equal(calls.length,count,change);f.c.detach();f.q.detach()}
}));
test('an earlier ending cannot publish after later source-time action arrives',()=>withMocks(async({clock,calls})=>{
 const f=await setup();await f.emit('The final whistle has gone',50000);await clock.tick(30000);assert.equal(calls.length,1);const body=JSON.parse(calls[0].options.body),cited=body.transcripts[0];
 await f.emit('A later attack and save',80000);calls[0].deferred.resolve(response({requestId:body.requestId,result:{text:'An ending is heard.',model:'deepseek-flash',evidence:[{id:cited.id,revision:cited.revision,quote:'final whistle'}]}}));await flush();assert.equal(f.published.length,0);f.c.detach();f.q.detach();
}));

const observedEnding = 'Green United win two goals to one. This ends our fictional match.';
const observedOpening = 'This is a fictional football match, Green United and Blue City are level at one goal each.';

test('the observed ending and restarted opening refresh to only the newest passage at actual shared dispatch',()=>withMocks(async({clock,calls})=>{
 const f=await setup();
 try {
  const busy=go(f.q,'busy','clip-caption');calls[0].deferred.resolve(response({}));await busy;
  await f.emit(observedEnding,60191,64191);await clock.tick(30000);
  assert.equal(calls.length,1,'commentary is waiting for the shared slot');
  await f.emit(observedOpening,70191,77191);await clock.tick(30000);
  assert.equal(calls.length,2);
  const body=JSON.parse(calls[1].options.body);
  assert.deepEqual(body.transcripts.map(t=>t.text),[observedOpening]);
  const cited=body.transcripts[0];
  calls[1].deferred.resolve(response({requestId:body.requestId,result:{text:'The audio describes a fictional match level at one goal each.',model:'deepseek-flash',evidence:[{id:cited.id,revision:cited.revision,quote:observedOpening}]}}));
  await flush();assert.equal(f.published.length,1);assert.equal(f.published[0].current,true);
  assert.deepEqual(f.published[0].snapshot.map(t=>t.id),body.transcripts.map(t=>t.id));
 } finally {f.c.detach();f.q.detach()}
}));

test('the observed ending already in flight cannot publish once the later opening arrives',()=>withMocks(async({clock,calls})=>{
 const f=await setup();
 try {
  await f.emit(observedEnding,60191,64191);await clock.tick(30000);
  assert.equal(calls.length,1);const body=JSON.parse(calls[0].options.body),cited=body.transcripts[0];
  await f.emit(observedOpening,70191,77191);
  calls[0].deferred.resolve(response({requestId:body.requestId,result:{text:'The audio describes an ending.',model:'deepseek-flash',evidence:[{id:cited.id,revision:cited.revision,quote:'This ends our fictional match.'}]}}));
  await flush();assert.equal(f.published.length,0);
 } finally {f.c.detach();f.q.detach()}
}));

test('ordinary adjacent continuation still permits an in-flight signed update',()=>withMocks(async({clock,calls})=>{
 const f=await setup();
 try {
  await f.emit('A cross comes in. It is cleared away.',60191,64191);await clock.tick(30000);
  const body=JSON.parse(calls[0].options.body),cited=body.transcripts[0];
  await f.emit('The ball returns to midfield.',70191,77191);
  calls[0].deferred.resolve(response({requestId:body.requestId,result:{text:'The audio describes a cross being cleared.',model:'deepseek-flash',evidence:[{id:cited.id,revision:cited.revision,quote:cited.text}]}}));
  await flush();assert.equal(f.published.length,1);assert.equal(f.published[0].current,true);
 } finally {f.c.detach();f.q.detach()}
}));

test('correction and source reset separately fence an already-dispatched ending',()=>withMocks(async({clock,calls})=>{
 for(const change of ['correction','source reset']){
  const f=await setup();
  try {
   await f.emit(observedEnding,60191,64191);await clock.tick(30000);
   const call=calls.at(-1),body=JSON.parse(call.options.body),cited=body.transcripts[0];
   if(change==='correction'){await f.room.correct(cited.id,'The earlier ending was corrected.');f.c.observe()}
   else f.c.resetSource();
   call.deferred.resolve(response({requestId:body.requestId,result:{text:'The audio describes an ending.',model:'deepseek-flash',evidence:[{id:cited.id,revision:cited.revision,quote:'This ends our fictional match.'}]}}));
   await flush();assert.equal(f.published.length,0,change);
  } finally {f.c.detach();f.q.detach()}
 }
}));

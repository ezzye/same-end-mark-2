import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';const {build}=createRequire(process.cwd()+'/package.json')('esbuild');
import {webcrypto} from 'node:crypto';
const built=await build({stdin:{contents:"export * from './src/ai-request-queue';export * from './src/ai-request';export * from './src/commentary-controller';export * from './src/transcript-room';export * from './src/authority';",resolveDir:process.cwd(),sourcefile:'ai-queue-test.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createAiRequestQueue,createCommentaryController,createTranscriptRoom,createSourceIdentity,boundedRequest}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
const settled=p=>p.then(value=>({ok:true,value}),error=>({ok:false,error}));
const flush=async()=>{for(let i=0;i<30;i++)await Promise.resolve()};
function fakeClock(){const oldSet=globalThis.setTimeout,oldClear=globalThis.clearTimeout,oldPerf=Object.getOwnPropertyDescriptor(globalThis,'performance');let now=0,id=0;const timers=new Map();globalThis.setTimeout=(fn,delay=0)=>{const n=++id;timers.set(n,{at:now+Math.max(0,Number(delay)),fn});return n};globalThis.clearTimeout=n=>timers.delete(n);Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>now}});return {async tick(ms){const end=now+ms;await flush();for(;;){const next=[...timers].filter(([,v])=>v.at<=end).sort((a,b)=>a[1].at-b[1].at||a[0]-b[0])[0];if(!next)break;now=Math.max(now,next[1].at);timers.delete(next[0]);next[1].fn();await flush()}now=end;await flush()},jump(ms){now+=ms},restore(){globalThis.setTimeout=oldSet;globalThis.clearTimeout=oldClear;Object.defineProperty(globalThis,'performance',oldPerf)}}}
const response=value=>new Response(JSON.stringify(value),{status:200});
const config=(overrides={})=>({url:'https://owned.example/api',token:'private-test-token',intervalMs:30000,maxRequests:240,current:()=>true,...overrides});
const go=(q,id,purpose,signal=new AbortController().signal)=>settled(q.request({id},signal,purpose));
async function withMocks(fn){const clock=fakeClock(),original=globalThis.fetch,calls=[];globalThis.fetch=(url,options)=>{const d=deferred();calls.push({url,options,deferred:d,at:performance.now()});return d.promise};try{await fn({clock,calls})}finally{globalThis.fetch=original;clock.restore()}}

async function setup(editorialBatchMs=0){
 Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});const identity=await createSourceIdentity(),room=createTranscriptRoom(()=>{});room.attach({roomId:'room',sourceKey:identity.publicKey,privateKey:identity.privateKey,current:()=>true,peers:()=>[],send:()=>true,changed:()=>{}});const q=createAiRequestQueue();q.attach(config({intervalMs:60000}));const published=[],statuses=[];const c=createCommentaryController();c.attach({roomId:'room',sourceKey:identity.publicKey,token:'test',config:{available:true,url:'https://owned.example/',editorialBatchMs,maxRequests:240},current:()=>true,active:()=>true,transcripts:()=>room.list(),request:q.request,publish:async(result,snapshot,current)=>published.push({result,snapshot,current:current()}),status:s=>statuses.push(s)});c.enable(true);return {room,q,c,published,statuses,async emit(text,t,end=t+1000){await room.publish(text,t,end);c.observe();await flush()}};
}
test('shared-slot dispatch preserves oldest bounded window and later pending frames',()=>withMocks(async({clock,calls})=>{
 const f=await setup();try{
  const busy=go(f.q,'busy','clip-caption');calls[0].deferred.resolve(response({}));await busy;
  for(let t=0;t<=50000;t+=10000)await f.emit(`A pass at ${t}.`,t);
  await clock.tick(0);assert.equal(calls.length,2);let body=JSON.parse(calls[1].options.body);
  assert.deepEqual(body.transcripts.map(t=>t.startMs),[0,10000,20000]);assert.deepEqual(body.freshRefs,[1,2,3]);
  await f.emit('A later attack.',52000);let cited=body.transcripts[0];calls[1].deferred.resolve(response({requestId:body.requestId,result:{text:'A pass is described.',model:'deepseek-flash',evidence:[{id:cited.id,revision:cited.revision,quote:'A pass'}]}}));await flush();assert.equal(f.published.length,1);
  await clock.tick(0);body=JSON.parse(calls[2].options.body);assert.deepEqual(body.transcripts.filter((_,i)=>body.freshRefs.includes(i+1)).map(t=>t.startMs),[30000,40000,50000,52000]);
  cited=body.transcripts.at(-1);calls[2].deferred.resolve(response({requestId:body.requestId,result:{text:'An attack is described.',model:'deepseek-flash',evidence:[{id:cited.id,revision:cited.revision,quote:'later attack'}]}}));await flush();assert.equal(f.published.length,2);
 }finally{f.c.detach();f.q.detach()}
}));
test('opt-out or correction prevents a waiting request from dispatching',()=>withMocks(async({clock,calls})=>{
 for(const change of ['optout','correction']){const f=await setup();const busy=go(f.q,'busy','clip-caption');calls.at(-1).deferred.resolve(response({}));await busy;await f.emit('A clear attack develops',0);await clock.tick(0);if(change==='optout')f.c.enable(false);else{await f.room.correct(f.room.list().at(-1).id,'The earlier words were corrected');f.c.observe()}const count=calls.length;await clock.tick(0);assert.equal(calls.length,count,change);f.c.detach();f.q.detach()}
}));
test('delayed older result stays bound to its source after later action arrives',()=>withMocks(async({clock,calls})=>{
 const f=await setup();try{await f.emit('The final whistle has gone',50000);await clock.tick(0);const body=JSON.parse(calls[0].options.body),cited=body.transcripts[0];await f.emit('A later attack and save',80000);calls[0].deferred.resolve(response({requestId:body.requestId,result:{text:'An ending is described.',model:'deepseek-flash',evidence:[{id:cited.id,revision:cited.revision,quote:'final whistle'}]}}));await flush();assert.equal(f.published.length,1);assert.equal(f.published[0].snapshot[0].startMs,50000)}finally{f.c.detach();f.q.detach()}
}));

const observedEnding = 'Green United win two goals to one. This ends our fictional match.';
const observedOpening = 'This is a fictional football match, Green United and Blue City are level at one goal each.';

test('an ending and later opening are dispatched as separate ordered source windows',()=>withMocks(async({clock,calls})=>{
 const f=await setup();try{
  const busy=go(f.q,'busy','clip-caption');calls[0].deferred.resolve(response({}));await busy;
  await f.emit(observedEnding,60191,64191);await clock.tick(0);await f.emit(observedOpening,70191,77191);
  let body=JSON.parse(calls[1].options.body);assert.deepEqual(body.transcripts.map(t=>t.text),[observedEnding]);let t=body.transcripts[0];
  calls[1].deferred.resolve(response({requestId:body.requestId,result:{text:'A match ending is described.',model:'deepseek-flash',evidence:[{id:t.id,revision:t.revision,quote:'This ends our fictional match.'}]}}));await flush();assert.equal(f.published.length,1);
  await clock.tick(0);body=JSON.parse(calls[2].options.body);assert.deepEqual(body.transcripts.map(t=>t.text),[observedOpening]);t=body.transcripts[0];calls[2].deferred.resolve(response({requestId:body.requestId,result:{text:'A fictional match is described.',model:'deepseek-flash',evidence:[{id:t.id,revision:t.revision,quote:'fictional football match'}]}}));await flush();assert.equal(f.published.length,2);
 }finally{f.c.detach();f.q.detach()}
}));

test('a later explicit correction fences an older in-flight claim but remains queued',()=>withMocks(async({clock,calls})=>{
 const f=await setup();try{
  await f.emit('The player takes a shot.',0,4000);await clock.tick(0);let body=JSON.parse(calls[0].options.body),cited=body.transcripts[0];
  await f.emit('[ Silence ] Correction to the earlier description.',5000,6000);await f.emit('It was a pass, not a shot.',7000,9000);
  calls[0].deferred.resolve(response({requestId:body.requestId,result:{text:'A shot is described.',model:'deepseek-flash',evidence:[{id:cited.id,revision:cited.revision,quote:'takes a shot'}]}}));await flush();assert.equal(f.published.length,0);
  await clock.tick(0);body=JSON.parse(calls[1].options.body);assert.deepEqual(body.transcripts.map(t=>t.text),['[ Silence ] Correction to the earlier description.','It was a pass, not a shot.']);cited=body.transcripts[1];calls[1].deferred.resolve(response({requestId:body.requestId,result:{text:'A correction describes a pass, not a shot.',model:'deepseek-flash',evidence:[{id:cited.id,revision:cited.revision,quote:'It was a pass, not a shot.'}]}}));await flush();assert.equal(f.published.length,1);
 }finally{f.c.detach();f.q.detach()}
}));

test('ordinary adjacent continuation still permits an in-flight signed update',()=>withMocks(async({clock,calls})=>{
 const f=await setup();
 try {
  await f.emit('A cross comes in. It is cleared away.',60191,64191);await clock.tick(0);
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
   await f.emit(observedEnding,60191,64191);await clock.tick(0);
   const call=calls.at(-1),body=JSON.parse(call.options.body),cited=body.transcripts[0];
   if(change==='correction'){await f.room.correct(cited.id,'The earlier ending was corrected.');f.c.observe()}
   else f.c.resetSource();
   call.deferred.resolve(response({requestId:body.requestId,result:{text:'The audio describes an ending.',model:'deepseek-flash',evidence:[{id:cited.id,revision:cited.revision,quote:'This ends our fictional match.'}]}}));
   await flush();assert.equal(f.published.length,0,change);
  } finally {f.c.detach();f.q.detach()}
 }
}));

test('accepted adjacent evidence supplies bounded context without replaying the same cited wording',()=>withMocks(async({clock,calls})=>{
 const f=await setup();
 try {
  await f.emit('Mara crosses towards the near post.',0,4000);await clock.tick(0);
  let body=JSON.parse(calls[0].options.body),first=body.transcripts[0];
  calls[0].deferred.resolve(response({requestId:body.requestId,result:{text:'Mara sends in a cross.',model:'deepseek-flash',evidence:[{id:first.id,revision:first.revision,quote:first.text}]}}));await flush();
  assert.equal(f.published.length,1);
  await f.emit('The goalkeeper catches the cross.',5000,9000);await clock.tick(0);
  body=JSON.parse(calls[1].options.body);assert.deepEqual(body.transcripts.map(t=>t.text),['Mara crosses towards the near post.','The goalkeeper catches the cross.']);assert.deepEqual(body.freshRefs,[2]);
  calls[1].deferred.resolve(response({requestId:body.requestId,result:{text:'A cross is delivered by Mara.',model:'deepseek-flash',evidence:[{id:first.id,revision:first.revision,quote:first.text}]}}));await flush();
  assert.equal(f.published.length,1,'old-only evidence is suppressed even when wording changes');
  await f.emit('The goalkeeper rolls the ball out.',10000,14000);await clock.tick(0);
  body=JSON.parse(calls[2].options.body);const last=body.transcripts.at(-1);
  calls[2].deferred.resolve(response({requestId:body.requestId,result:{text:'The goalkeeper rolls the ball out.',model:'deepseek-flash',evidence:[{id:last.id,revision:last.revision,quote:last.text}]}}));await flush();assert.equal(f.published.length,2);
 } finally {f.c.detach();f.q.detach()}
}));

test('source reset and a corrected accepted segment discard prior editorial context',()=>withMocks(async({clock,calls})=>{
 for(const change of ['reset','correction']){
  const f=await setup();
  try {
   await f.emit('A player crosses.',0,4000);await clock.tick(0);let body=JSON.parse(calls.at(-1).options.body),first=body.transcripts[0];
   calls.at(-1).deferred.resolve(response({requestId:body.requestId,result:{text:'A cross is heard.',model:'deepseek-flash',evidence:[{id:first.id,revision:first.revision,quote:first.text}]}}));await flush();
   if(change==='reset')f.c.resetSource();else{await f.room.correct(first.id,'A player passes.');f.c.observe()}
   await f.emit('The goalkeeper catches the ball.',5000,9000);await clock.tick(0);
   body=JSON.parse(calls.at(-1).options.body);assert.deepEqual(body.transcripts.map(t=>t.text),['The goalkeeper catches the ball.'],change);
   calls.at(-1).deferred.resolve(response({requestId:body.requestId,result:{text:'',model:'deepseek-flash',evidence:[]}}));await flush();
  } finally {f.c.detach();f.q.detach()}
 }
}));

test('a single overlong frame is left as transcript and never sent as truncated AI input',()=>withMocks(async({clock,calls})=>{
 const f=await setup();try{await f.emit('This long source frame is not cut.',0,25001);await clock.tick(0);assert.equal(calls.length,0);assert.equal(f.room.list().length,1);await f.emit('A short new source passage.',26000,27000);await clock.tick(0);assert.equal(calls.length,1);const body=JSON.parse(calls[0].options.body);assert.deepEqual(body.transcripts.map(t=>t.text),['A short new source passage.']);assert.deepEqual(body.freshRefs,[1]);calls[0].deferred.resolve(response({requestId:body.requestId,result:{text:'',model:'deepseek-flash',evidence:[]}}));await flush()}finally{f.c.detach();f.q.detach()}
}));

test('bounded backlog evicts older frames visibly and advances one request at a time',()=>withMocks(async({clock,calls})=>{
 const f=await setup();try{
  for(let i=0;i<55;i++)await f.emit(`A recorded action ${i}.`,i*1000,i*1000+500);
  assert(f.statuses.some(s=>s.includes('older excerpts were not written up')));
  await clock.tick(0);assert.equal(calls.length,1);const body=JSON.parse(calls[0].options.body);
  assert.equal(body.transcripts[0].startMs,7000);assert.equal(body.transcripts.length,6);assert.equal(body.freshRefs.length,6);
  calls[0].deferred.resolve(response({requestId:body.requestId,result:{text:'',model:'deepseek-flash',evidence:[]}}));await flush();await clock.tick(0);assert.equal(calls.length,2);assert.equal(JSON.parse(calls[1].options.body).transcripts[0].startMs,13000);
 }finally{f.c.detach();f.q.detach()}
}));

test('expired queued excerpts remain raw transcript and are never dispatched',()=>withMocks(async({clock,calls})=>{
 const f=await setup();try{
  await f.emit('An older action.',0);clock.jump(600000);await clock.tick(0);assert.equal(calls.length,0);assert.equal(f.room.list().length,1);assert(f.statuses.some(s=>s.includes('older excerpts were not written up')));
  await f.emit('A newer action.',1000);await clock.tick(0);assert.equal(calls.length,1);const body=JSON.parse(calls[0].options.body);assert.deepEqual(body.transcripts.map(t=>t.text),['A newer action.']);
  calls[0].deferred.resolve(response({requestId:body.requestId,result:{text:'',model:'deepseek-flash',evidence:[]}}));await flush();
 }finally{f.c.detach();f.q.detach()}
}));

test('a failed provider attempt retries its exact selected window and later windows survive',()=>withMocks(async({clock,calls})=>{
 const f=await setup();try{
  const busy=go(f.q,'busy','clip-caption');calls[0].deferred.resolve(response({}));await busy;
  await f.emit('An early passing move.',0,5000);await clock.tick(0);await f.emit('A later clearance.',40000,45000);
  let body=JSON.parse(calls[1].options.body);assert.deepEqual(body.transcripts.map(t=>t.text),['An early passing move.']);calls[1].deferred.reject(Error('provider unavailable'));await flush();assert.equal(f.published.length,0);assert.equal(f.room.list().length,2);
  await clock.tick(0);assert.equal(calls.length,3);body=JSON.parse(calls[2].options.body);assert.deepEqual(body.transcripts.map(t=>t.text),['An early passing move.']);
  calls[2].deferred.resolve(response({requestId:body.requestId,result:{text:'',model:'deepseek-flash',evidence:[]}}));await flush();await clock.tick(0);body=JSON.parse(calls[3].options.body);assert.deepEqual(body.transcripts.map(t=>t.text),['A later clearance.']);calls[3].deferred.resolve(response({requestId:body.requestId,result:{text:'',model:'deepseek-flash',evidence:[]}}));await flush();assert.equal(f.room.list().length,2);
 }finally{f.c.detach();f.q.detach()}
}));

test('opt-out fences a dispatched response and prevents all queued work',()=>withMocks(async({clock,calls})=>{
 const f=await setup();try{await f.emit('The attack develops.',0,1000);await clock.tick(0);const body=JSON.parse(calls[0].options.body),t=body.transcripts[0];await f.emit('The move continues.',10000,11000);f.c.enable(false);calls[0].deferred.resolve(response({requestId:body.requestId,result:{text:'An attack develops.',model:'deepseek-flash',evidence:[{id:t.id,revision:t.revision,quote:'attack develops'}]}}));await flush();await clock.tick(120000);assert.equal(f.published.length,0);assert.equal(calls.length,1);assert.equal(f.room.list().length,2)}finally{f.c.detach();f.q.detach()}
}));

test('expired backlog warning stays visible during and after a fresh request, then clears on reset or opt-out',()=>withMocks(async({clock,calls})=>{
 for(const clear of ['source reset','opt-out']){
  const f=await setup();try{
   await f.emit('Old source passage.',0);clock.jump(600000);await f.emit('Fresh source passage.',1000);await clock.tick(0);
   assert.equal(calls.length>=1,true);const call=calls.at(-1),body=JSON.parse(call.options.body);assert.deepEqual(body.transcripts.map(t=>t.text),['Fresh source passage.']);
   assert.match(f.statuses.at(-1),/^Generating · Some older excerpts were not written up\.$/);
   call.deferred.resolve(response({requestId:body.requestId,result:{text:'',model:'deepseek-flash',evidence:[]}}));await flush();assert.match(f.statuses.at(-1),/^Waiting · Some older excerpts were not written up\.$/);
   if(clear==='source reset')f.c.resetSource();else f.c.enable(false);
   assert.doesNotMatch(f.statuses.at(-1),/older excerpts/,clear);
  }finally{f.c.detach();f.q.detach()}
 }
}));

test('overflow during an active request preserves the generating phase and omission warning',()=>withMocks(async({clock,calls})=>{
 const f=await setup();try{
  await f.emit('Initial action.',0,500);await clock.tick(0);assert.equal(calls.length,1);
  for(let i=1;i<=49;i++)await f.emit(`Later action ${i}.`,i*1000,i*1000+500);
  assert.match(f.statuses.at(-1),/^Generating · Some older excerpts were not written up\.$/);
  const body=JSON.parse(calls[0].options.body);calls[0].deferred.resolve(response({requestId:body.requestId,result:{text:'',model:'deepseek-flash',evidence:[]}}));await flush();assert.match(f.statuses.at(-1),/^Waiting · Some older excerpts were not written up\.$/);
 }finally{f.c.detach();f.q.detach()}
}));

test('recorded spoken timing: failed oldest window, queued correction and later passages cannot starve',()=>withMocks(async({clock,calls})=>{
 const f=await setup();try{
  // Observed run: an event selection occupied the first shared slot; its oldest
  // 0-23 second commentary window failed, with an explicit correction later.
  const busy=go(f.q,'event','event-selection');calls[0].deferred.resolve(response({}));await busy;
  await f.emit('In this fictional match, Mara passes the ball to Joe on the left.',257,7257);
  await f.emit('Joe Sansa Cross.',10257,20257);
  await f.emit('towards the near post. The goalkeeper catches the cross.',20257,23617);
  for(let i=3;i<=8;i++)await f.emit(`Earlier source passage ${i}.`,i*10000+257,i*10000+7257);
  await clock.tick(0);assert.equal(calls.length,2);let body=JSON.parse(calls[1].options.body);assert.deepEqual(body.transcripts.map(t=>t.startMs),[257,10257,20257]);calls[1].deferred.reject(Error('injected provider failure'));await flush();
  await f.emit('Correction to the earlier description.',110257,117257);await f.emit('It was a pass, not a shot.',120257,124257);await f.emit('The ball returns to midfield.',150257,157257);
  await clock.tick(0);assert.equal(calls.length,3,'correction window eventually receives the next shared slot');body=JSON.parse(calls[2].options.body);assert.deepEqual(body.transcripts.map(t=>t.startMs),[110257,120257]);const cited=body.transcripts[1];calls[2].deferred.resolve(response({requestId:body.requestId,result:{text:'A correction describes a pass.',model:'deepseek-flash',evidence:[{id:cited.id,revision:cited.revision,quote:'It was a pass, not a shot.'}]}}));await flush();assert.equal(f.published.length,1);assert(f.statuses.some(s=>s.includes('older excerpts were not written up')));
  await clock.tick(0);assert.equal(calls.length,4);body=JSON.parse(calls[3].options.body);assert(body.transcripts.some(t=>t.startMs===150257));calls[3].deferred.resolve(response({requestId:body.requestId,result:{text:'',model:'deepseek-flash',evidence:[]}}));await flush();assert.equal(f.room.list().length,12,'raw source transcript stays intact');
 }finally{f.c.detach();f.q.detach()}
}));

test('failed selected window retries without new arrivals and releases later backlog after two failures',()=>withMocks(async({clock,calls})=>{
 const f=await setup();try{await f.emit('Earlier complete passage.',0,5000);await f.emit('Later independent passage.',40000,45000);await clock.tick(0);let body=JSON.parse(calls[0].options.body);assert.deepEqual(body.transcripts.map(t=>t.startMs),[0]);calls[0].deferred.reject(Error('failure'));await flush();await clock.tick(0);assert.equal(calls.length,2);body=JSON.parse(calls[1].options.body);assert.deepEqual(body.transcripts.map(t=>t.startMs),[0]);calls[1].deferred.reject(Error('failure again'));await flush();await clock.tick(0);assert.equal(calls.length,3);body=JSON.parse(calls[2].options.body);assert.deepEqual(body.transcripts.map(t=>t.startMs),[40000]);assert(f.statuses.some(s=>s.includes('older excerpts were not written up')));calls[2].deferred.resolve(response({requestId:body.requestId,result:{text:'',model:'deepseek-flash',evidence:[]}}));await flush()}finally{f.c.detach();f.q.detach()}
}));

test('timeout releases the slot and retries exact passage without new arrivals, ignoring late result',()=>withMocks(async({clock,calls})=>{
 const f=await setup();try{
  await f.emit('The goalkeeper catches the ball.',0,4000);await clock.tick(0);
  const first=JSON.parse(calls[0].options.body),cited=first.transcripts[0];
  // ADR-074 allows the gateway's provider fallback to finish within 21 seconds.
  await clock.tick(20999);
  assert.equal(calls.length,1,'do not retry before the provider deadline');
  assert.equal(calls[0].options.signal.aborted,false);
  assert.equal(f.published.length,0);
  await clock.tick(1);
  assert.equal(calls[0].options.signal.aborted,true,'abort the expired request');
  assert.equal(calls.length,2,'retry the passage at the deadline without new arrivals');
  calls[0].deferred.resolve(response({requestId:first.requestId,result:{text:'The goalkeeper catches the ball.',model:'deepseek-flash',evidence:[{id:cited.id,revision:cited.revision,quote:cited.text}]}}));
  await flush();assert.equal(f.published.length,0,'ignore a late response from the timed-out request');
  const second=JSON.parse(calls[1].options.body);assert.deepEqual(second.transcripts.map(t=>t.id),[cited.id]);
  calls[1].deferred.resolve(response({requestId:second.requestId,result:{text:'The goalkeeper catches the ball.',model:'deepseek-flash',evidence:[{id:cited.id,revision:cited.revision,quote:cited.text}]}}));
  await flush();assert.equal(f.published.length,1);assert.equal(f.published[0].current,true);
 }finally{f.c.detach();f.q.detach()}
}));
test('ordinary new frames during backoff do not change the failed retry window',()=>withMocks(async({clock,calls})=>{
 const f=await setup();try{await f.emit('First complete passage.',0,4000);await clock.tick(0);const first=JSON.parse(calls[0].options.body);calls[0].deferred.reject(Error('temporary'));await flush();await f.emit('Another complete passage.',5000,9000);await clock.tick(0);const next=JSON.parse(calls[1].options.body);assert.deepEqual(next.transcripts.map(t=>t.id),first.transcripts.map(t=>t.id));calls[1].deferred.resolve(response({requestId:next.requestId,result:{text:'',model:'deepseek-flash',evidence:[]}}));await flush();await clock.tick(0);const later=JSON.parse(calls[2].options.body);assert(later.transcripts.some(t=>t.startMs===5000));calls[2].deferred.resolve(response({requestId:later.requestId,result:{text:'',model:'deepseek-flash',evidence:[]}}));await flush()}finally{f.c.detach();f.q.detach()}
}));

test('correction arriving while shared slot is busy supersedes only earlier waiting work',()=>withMocks(async({clock,calls})=>{
 const f=await setup(0);try{
  const busy=go(f.q,'busy','clip-caption');await f.emit('Earlier claim.',0,4000);await clock.tick(0);
  await f.emit('Correction to the earlier description.',11000,13000);await f.emit('It was a pass, not a shot.',14000,18000);await f.emit('A later independent passage.',50000,53000);
  calls[0].deferred.resolve(response({}));await busy;await clock.tick(0);assert.equal(calls.length,2);let body=JSON.parse(calls[1].options.body);assert.deepEqual(body.transcripts.map(t=>t.startMs),[11000,14000]);assert(f.statuses.some(s=>s.includes('older excerpts were not written up')));calls[1].deferred.resolve(response({requestId:body.requestId,result:{text:'',model:'deepseek-flash',evidence:[]}}));await flush();await clock.tick(0);body=JSON.parse(calls[2].options.body);assert(body.transcripts.some(t=>t.startMs===50000),JSON.stringify([body.transcripts.map(t=>t.startMs),f.statuses]));calls[2].deferred.resolve(response({requestId:body.requestId,result:{text:'',model:'deepseek-flash',evidence:[]}}));await flush();assert.equal(f.room.list().length,4);
 }finally{f.c.detach();f.q.detach()}
}));

test('source reset during retry backoff cancels the old job and permits new source',()=>withMocks(async({clock,calls})=>{
 const f=await setup();try{await f.emit('Old source passage.',0,4000);await clock.tick(0);calls[0].deferred.reject(Error('temporary'));await flush();f.c.resetSource();await f.emit('Fresh source passage.',5000,9000);await clock.tick(0);assert.equal(calls.length,2);const body=JSON.parse(calls[1].options.body);assert.deepEqual(body.transcripts.map(t=>t.text),['Fresh source passage.']);calls[1].deferred.resolve(response({requestId:body.requestId,result:{text:'',model:'deepseek-flash',evidence:[]}}));await flush()}finally{f.c.detach();f.q.detach()}
}));

test('an overlong correction fences an in-flight claim even though it cannot be model input',()=>withMocks(async({clock,calls})=>{
 const f=await setup();try{await f.emit('A shot is described.',0,4000);await clock.tick(0);const body=JSON.parse(calls[0].options.body),t=body.transcripts[0];await f.emit('Correction to the earlier description.',10000,35001);calls[0].deferred.resolve(response({requestId:body.requestId,result:{text:'A shot is described.',model:'deepseek-flash',evidence:[{id:t.id,revision:t.revision,quote:t.text}]}}));await flush();assert.equal(f.published.length,0);await clock.tick(0);assert.equal(calls.length,1);assert.equal(f.room.list().length,2);assert(f.statuses.some(s=>s.includes('older excerpts were not written up')))}finally{f.c.detach();f.q.detach()}
}));

test('correction during signing fences the old publication and reports the missed update',()=>withMocks(async({clock})=>{
 Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});const identity=await createSourceIdentity(),room=createTranscriptRoom(()=>{});room.attach({roomId:'room',sourceKey:identity.publicKey,privateKey:identity.privateKey,current:()=>true,peers:()=>[],send:()=>true,changed:()=>{}});const signed=deferred(),statuses=[];let published=0,started=false;const c=createCommentaryController();
 c.attach({roomId:'room',sourceKey:identity.publicKey,token:'test',config:{available:true,url:'',editorialBatchMs:0,maxRequests:240},current:()=>true,active:()=>true,transcripts:()=>room.list(),request:async(_body,_signal,_purpose,_current,options)=>{const body=options.prepare(),t=body.transcripts[0];return {requestId:body.requestId,result:{text:'A shot is described.',model:'deepseek-flash',evidence:[{id:t.id,revision:t.revision,quote:t.text}]}}},publish:async(_result,_snapshot,current)=>{started=true;await signed.promise;if(current())published++},status:s=>statuses.push(s)});
 try{c.enable(true);await room.publish('A shot is described.',0,10000);c.observe();await clock.tick(0);assert(started);await room.publish('Correction: it was a pass.',9000,12000);c.observe();signed.resolve();await flush();assert.equal(published,0);assert.match(statuses.at(-1),/^Waiting · Some older excerpts were not written up/)}finally{c.detach()}
}));

test('overlapping correction fences earlier in-flight claim and the correction still proceeds',()=>withMocks(async({clock,calls})=>{
 const f=await setup();try{
  await f.emit('Earlier commentary reports a shot.',0,10000);await clock.tick(0);let body=JSON.parse(calls[0].options.body),old=body.transcripts[0];
  await f.emit('Correction: it was a pass.',9000,12000);
  calls[0].deferred.resolve(response({requestId:body.requestId,result:{text:'A shot is reported.',model:'deepseek-flash',evidence:[{id:old.id,revision:old.revision,quote:old.text}]}}));await flush();assert.equal(f.published.length,0,'overlapping correction must fence the older claim');
  await clock.tick(0);assert.equal(calls.length,2,'correction becomes eligible without any new arrival');body=JSON.parse(calls[1].options.body);assert.deepEqual(body.transcripts.map(t=>t.text),['Correction: it was a pass.']);const corrected=body.transcripts[0];calls[1].deferred.resolve(response({requestId:body.requestId,result:{text:'A correction describes a pass.',model:'deepseek-flash',evidence:[{id:corrected.id,revision:corrected.revision,quote:corrected.text}]}}));await flush();assert.equal(f.published.length,1);assert.equal(f.published[0].current,true);assert(f.statuses.some(s=>s.includes('older excerpts were not written up')));
 }finally{f.c.detach();f.q.detach()}
}));

for(const outcome of ['empty','failure'])test(`accepted context is cleared after ${outcome} before later work`,()=>withMocks(async({clock,calls})=>{
 const f=await setup();try{
  await f.emit('A player crosses.',0,4000);await clock.tick(0);let body=JSON.parse(calls[0].options.body),first=body.transcripts[0];calls[0].deferred.resolve(response({requestId:body.requestId,result:{text:'A player crosses.',model:'deepseek-flash',evidence:[{id:first.id,revision:first.revision,quote:first.text}]}}));await flush();
  await f.emit('An unclear passage.',5000,9000);await clock.tick(0);body=JSON.parse(calls[1].options.body);
  if(outcome==='empty')calls[1].deferred.resolve(response({requestId:body.requestId,result:{text:'',model:'deepseek-flash',evidence:[]}}));else calls[1].deferred.reject(Error('failed'));await flush();
  if(outcome==='failure'){await clock.tick(0);calls[2].deferred.reject(Error('failed again'));await flush()}
  await f.emit('The ball is cleared.',10000,14000);await clock.tick(0);body=JSON.parse(calls.at(-1).options.body);assert.deepEqual(body.transcripts.map(t=>t.text),['The ball is cleared.']);calls.at(-1).deferred.resolve(response({requestId:body.requestId,result:{text:'',model:'deepseek-flash',evidence:[]}}));await flush();
 }finally{f.c.detach();f.q.detach()}
}));

test('commentary pauses through the room-day limit and dispatches again at midnight UTC',()=>withMocks(async({clock,calls})=>{
 const realNow=Date.now,reset=Date.UTC(2026,10,19);
 Date.now=()=>reset-2000+performance.now();
 const f=await setup();
 try{
  await f.emit('The ball goes out of play.',0,2000);
  await clock.tick(0);
  assert.equal(calls.length,1);
  calls[0].deferred.resolve(Response.json({code:'COMMENTARY_ROOM_DAY_LIMIT',retryAtMs:reset},{status:429}));
  await flush();
  assert.match(f.statuses.at(-1),/daily AI allowance/);
  await clock.tick(1999);
  assert.equal(calls.length,1);
  await clock.tick(1);
  assert.equal(calls.length,2);
  const body=JSON.parse(calls[1].options.body);
  assert.deepEqual(body.transcripts.map(item=>item.text),['The ball goes out of play.']);
  calls[1].deferred.resolve(response({requestId:body.requestId,result:{text:'',model:'deepseek-flash',evidence:[]}}));
  await flush();
  assert.equal(f.statuses.at(-1),'Waiting');
 }finally{f.c.detach();f.q.detach();Date.now=realNow}
}));

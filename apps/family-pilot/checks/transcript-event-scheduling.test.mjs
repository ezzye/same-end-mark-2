import test from 'node:test';import assert from 'node:assert/strict';import {webcrypto} from 'node:crypto';import {createRequire} from 'node:module';const {build}=createRequire(process.cwd()+'/package.json')('esbuild');
globalThis.crypto??=webcrypto;
const out=await build({stdin:{contents:"export * from './src/transcript-event-selection';export * from './src/programme-position';export * from './src/transcript-room';export * from './src/ai-request-queue';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createTranscriptEventSelection,createTranscriptRoom,createProgrammePositions,createAiRequestQueue}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].text).toString('base64'));
const id=n=>Buffer.alloc(32,n).toString('base64url');
async function fixture(){
 const keys=await crypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify']),sourceKey=Buffer.from(await crypto.subtle.exportKey('raw',keys.publicKey)).toString('base64url'),recordingId=id(4);let current=true,retained=true;
 const room=createTranscriptRoom(()=>{}),positions=createProgrammePositions();const base={roomId:'r',sourceKey,privateKey:keys.privateKey,current:()=>current,peers:()=>[],send:()=>true,changed:()=>{}};room.attach(base);positions.attach({...base,subject:(kind,key)=>{const e=room.list().find(e=>e.id===key);return e?{signature:e.signature}:undefined}});
 const one=await room.publish('A shot and the crowd goes wild',1000,2000),two=await room.publish('The referee points to the spot',3000,4000);const pos=async e=>positions.publish('transcript',e.id,{recordingId,startMs:e.startMs+100,endMs:e.endMs+100,precision:'estimated',uncertaintyMs:200});const p1=await pos(one),p2=await pos(two),window={continuity:7,startMs:0,endMs:10000,omittedSegments:0};
 const batch=[{entry:one,position:p1,window},{entry:two,position:p2,window}];const ctx={roomId:'r',sourceKey,recordingId,current:()=>current,subject:id=>room.list().find(e=>e.id===id),position:id=>positions.get('transcript',id),retained:()=>retained,now:()=>Date.now()};return {batch,ctx,room,positions,stop:()=>current=false,expire:()=>retained=false};
}
const response={event:{kind:'goal-like',evidence:[{index:0,quote:'crowd goes wild'}]}};
const pick=async()=>response;
test('position revision during pending selector fails closed',async()=>{const f=await fixture(),s=createTranscriptEventSelection();let done;const pending=s.select(f.batch,f.ctx,()=>new Promise(r=>done=r));const e=f.batch[0].entry;await f.positions.publish('transcript',e.id,{recordingId:f.ctx.recordingId,startMs:1100,endMs:2100,precision:'estimated',uncertaintyMs:200});done(response);await assert.rejects(pending)});
test('position expiry during pending selector fails closed',async()=>{const f=await fixture(),s=createTranscriptEventSelection();let done,now=Date.now();f.ctx.now=()=>now;const pending=s.select(f.batch,f.ctx,()=>new Promise(r=>done=r));now=f.batch[0].position.expiresAtMs+1;done(response);await assert.rejects(pending)});
test('loss of retained interval or owner before final validation blocks output',async()=>{for(const action of ['expire','stop']){const f=await fixture(),s=createTranscriptEventSelection();let done;const pending=s.select(f.batch,f.ctx,()=>new Promise(r=>done=r));f[action]();done(response);await assert.rejects(pending)}});

const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
const settled=p=>p.then(value=>({ok:true,value}),error=>({ok:false,error}));
const flush=async()=>{for(let i=0;i<30;i++)await Promise.resolve()};
function fakeClock(){const oldSet=globalThis.setTimeout,oldClear=globalThis.clearTimeout,oldPerf=Object.getOwnPropertyDescriptor(globalThis,'performance');let now=0,id=0;const timers=new Map();globalThis.setTimeout=(fn,delay=0)=>{const n=++id;timers.set(n,{at:now+Math.max(0,Number(delay)),fn});return n};globalThis.clearTimeout=n=>timers.delete(n);Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>now}});return {async tick(ms){const end=now+ms;await flush();for(;;){const next=[...timers].filter(([,v])=>v.at<=end).sort((a,b)=>a[1].at-b[1].at||a[0]-b[0])[0];if(!next)break;now=next[1].at;timers.delete(next[0]);next[1].fn();await flush()}now=end;await flush()},restore(){globalThis.setTimeout=oldSet;globalThis.clearTimeout=oldClear;Object.defineProperty(globalThis,'performance',oldPerf)}}}
const httpResponse=value=>new Response(JSON.stringify(value),{status:200});
const config=(overrides={})=>({url:'https://owned.example/api',token:'private-test-token',intervalMs:30000,maxRequests:240,current:()=>true,...overrides});
const go=(q,id,purpose,signal=new AbortController().signal)=>settled(q.request({id},signal,purpose));
async function withMocks(fn){const clock=fakeClock(),original=globalThis.fetch,calls=[];globalThis.fetch=(url,options)=>{const d=deferred();calls.push({url,options,deferred:d,at:performance.now()});return d.promise};try{await fn({clock,calls})}finally{globalThis.fetch=original;clock.restore()}}


async function freshBatch(f,start,text='A shot and the crowd goes wild'){const entry=await f.room.publish(text,start,start+1000);const position=await f.positions.publish('transcript',entry.id,{recordingId:f.ctx.recordingId,startMs:start+100,endMs:start+1100,precision:'estimated',uncertaintyMs:200});return [{entry,position,window:{continuity:7,startMs:start-1000,endMs:start+9000,omittedSegments:0}}]}
const selector=(q,label)=>(_input,signal,current,onDispatch)=>q.request({id:label},signal,'event-selection',current,{onDispatch});
test('default pacing replaces queued old windows and shares slots with commentary and captions',()=>withMocks(async({clock,calls})=>{
 const f=await fixture(),q=createAiRequestQueue(),s=createTranscriptEventSelection();q.attach(config({intervalMs:60000,maxRequests:4}));
 const comment=go(q,'comment','commentary');calls[0].deferred.resolve(httpResponse({ok:true}));await comment;await flush();
 await clock.tick(1000);const old=settled(s.select(f.batch,{...f.ctx,retained:()=>performance.now()<60000},selector(q,'old')));
 await clock.tick(36000);const newBatch=await freshBatch(f,37000);const newer=settled(s.select(newBatch,{...f.ctx,retained:()=>performance.now()<96000},selector(q,'newer')));await flush();assert.equal((await old).ok,false);
 const caption=go(q,'caption','clip-caption');await clock.tick(23000);assert.equal(JSON.parse(calls[1].options.body).id,'caption');calls[1].deferred.resolve(httpResponse({ok:true}));await caption;await flush();
 await clock.tick(36000);const latestBatch=await freshBatch(f,96000);const latest=settled(s.select(latestBatch,{...f.ctx,retained:()=>performance.now()<156000},selector(q,'latest')));await flush();assert.equal((await newer).ok,false);
 await clock.tick(24000);assert.equal(JSON.parse(calls[2].options.body).id,'latest');calls[2].deferred.resolve(httpResponse(response));assert.equal((await latest).ok,true);q.detach();
}));
test('expired queued evidence is rejected before fetch without consuming a request slot',()=>withMocks(async({clock,calls})=>{
 const f=await fixture(),q=createAiRequestQueue(),s=createTranscriptEventSelection();q.attach(config({intervalMs:60000,maxRequests:2}));const comment=go(q,'comment','commentary');calls[0].deferred.resolve(httpResponse({}));await comment;await flush();
 const old=settled(s.select(f.batch,{...f.ctx,retained:()=>performance.now()<60000},selector(q,'expired')));await clock.tick(60000);assert.equal((await old).ok,false);assert.equal(calls.length,1);const caption=go(q,'next','clip-caption');await flush();assert.equal(calls.length,2);assert.equal(JSON.parse(calls[1].options.body).id,'next');calls[1].deferred.resolve(httpResponse({}));assert.equal((await caption).ok,true);q.detach();
}));
test('in-flight provider is not aborted by replacements, only newest starts after settlement',async()=>{
 const f=await fixture(),s=createTranscriptEventSelection();let done,signal,starts=[];
 const first=settled(s.select(f.batch,f.ctx,(_i,sig,_current,dispatch)=>{signal=sig;dispatch();starts.push('first');return new Promise(r=>done=r)}));
 const mid=settled(s.select(f.batch,f.ctx,async()=>{starts.push('mid');return response}));const last=settled(s.select(f.batch,f.ctx,async()=>{starts.push('last');return response}));
 assert.equal(signal.aborted,false);assert.equal((await mid).ok,false);assert.deepEqual(starts,['first']);done(response);assert.equal((await first).ok,true);assert.equal((await last).ok,true);assert.deepEqual(starts,['first','last']);
});
test('consent, signed correction or room loss at dispatch rejects queued work without fetch',()=>withMocks(async({clock,calls})=>{
 for(const change of ['consent','position','room']){const f=await fixture(),q=createAiRequestQueue(),s=createTranscriptEventSelection();q.attach(config({intervalMs:60000}));const initial=go(q,'initial','commentary');calls.at(-1).deferred.resolve(httpResponse({}));await initial;await flush();let enabled=true;const ctx={...f.ctx,current:()=>enabled};const job=settled(s.select(f.batch,ctx,selector(q,'unwanted')));
 if(change==='consent')enabled=false;else if(change==='room')f.stop();else{const e=f.batch[0].entry;await f.positions.publish('transcript',e.id,{recordingId:f.ctx.recordingId,startMs:1100,endMs:2100,precision:'estimated',uncertaintyMs:200})}
 const count=calls.length;await clock.tick(60000);assert.equal((await job).ok,false);assert.equal(calls.length,count,change);q.detach();}
}));

test('continuing excerpts do not starve a valid dispatched event under the real queue',()=>withMocks(async({clock,calls})=>{
 const f=await fixture(),q=createAiRequestQueue(),s=createTranscriptEventSelection();q.attach(config({intervalMs:60000,maxRequests:3}));
 const first=settled(s.select(f.batch,f.ctx,selector(q,'first')));await flush();assert.equal(calls.length,1);
 await clock.tick(3000);const second=settled(s.select(await freshBatch(f,5000),f.ctx,selector(q,'second')));
 await clock.tick(3000);const third=settled(s.select(await freshBatch(f,9000),f.ctx,selector(q,'third')));assert.equal((await second).ok,false);
 await clock.tick(3000);calls[0].deferred.resolve(httpResponse(response));assert.equal((await first).ok,true);await flush();assert.equal(calls.length,1);
 await clock.tick(60000);assert.equal(calls.length,2);assert.equal(JSON.parse(calls[1].options.body).id,'third');calls[1].deferred.resolve(httpResponse(response));assert.equal((await third).ok,true);q.detach();
}));

// A cancelled new caller must not cancel work which still has valid evidence.
test('already-aborted newcomer preserves a valid undispatched selection', async () => {
 const f = await fixture(), selection = createTranscriptEventSelection();
 let finish, activeSignal;
 const older = settled(selection.select(f.batch, f.ctx, (_input, signal) => {
  activeSignal = signal;
  return new Promise(resolve => { finish = resolve; });
 }));
 const cancelled = new AbortController();
 cancelled.abort();
 await assert.rejects(selection.select(f.batch, f.ctx, pick, cancelled.signal), /cancelled/);
 assert.equal(activeSignal.aborted, false);
 finish(response);
 const result = await older;
 assert.equal(result.ok, true);
 assert.equal(result.value.evidence[0].transcriptSignature, f.batch[0].entry.signature);
});


test('important retained speech survives routine arrivals until the ordinary shared slot',()=>withMocks(async({clock,calls})=>{
 const f=await fixture(),q=createAiRequestQueue(),s=createTranscriptEventSelection();q.attach(config({intervalMs:60000}));
 const c=go(q,'comment','commentary');calls[0].deferred.resolve(httpResponse({}));await c;await flush();await clock.tick(25000);
 const important=settled(s.select(await freshBatch(f,25000,'A goal and now two goals to one'),f.ctx,selector(q,'important')));
 await clock.tick(5000);const routine1=settled(s.select(await freshBatch(f,30000,'Players return to the centre'),f.ctx,selector(q,'routine1')));
 await clock.tick(10000);const routine2=settled(s.select(await freshBatch(f,40000,'The teams restart play'),f.ctx,selector(q,'routine2')));assert.equal((await routine1).ok,false);
 await clock.tick(20000);assert.equal(calls.length,2);assert.equal(JSON.parse(calls[1].options.body).id,'important');calls[1].deferred.resolve(httpResponse({event:null}));assert.equal((await important).ok,true);await flush();
 await clock.tick(60000);assert.equal(JSON.parse(calls[2].options.body).id,'routine2');calls[2].deferred.resolve(httpResponse({event:null}));assert.equal((await routine2).ok,true);q.detach();
}));

test('expired high priority yields to retained routine fallback without spending its slot',()=>withMocks(async({clock,calls})=>{
 const f=await fixture(),q=createAiRequestQueue(),s=createTranscriptEventSelection();q.attach(config({intervalMs:60000}));const c=go(q,'comment','commentary');calls[0].deferred.resolve(httpResponse({}));await c;await flush();
 await clock.tick(1000);const high=settled(s.select(await freshBatch(f,1000,'A goal is announced'),{...f.ctx,retained:()=>performance.now()<55000},selector(q,'high')));
 await clock.tick(49000);const fallback=settled(s.select(await freshBatch(f,50000,'The teams restart play'),f.ctx,selector(q,'fallback')));
 await clock.tick(10000);assert.equal((await high).ok,false);assert.equal(calls.length,2);assert.equal(JSON.parse(calls[1].options.body).id,'fallback');calls[1].deferred.resolve(httpResponse({event:null}));assert.equal((await fallback).ok,true);q.detach();
}));

test('stronger passage replaces weaker, invalid newcomer cannot displace it',()=>withMocks(async({clock,calls})=>{
 const f=await fixture(),q=createAiRequestQueue(),s=createTranscriptEventSelection();q.attach(config({intervalMs:60000}));const c=go(q,'comment','commentary');calls[0].deferred.resolve(httpResponse({}));await c;await flush();
 const weak=settled(s.select(await freshBatch(f,1000,'The keeper makes a save'),f.ctx,selector(q,'weak')));await clock.tick(1000);
 const strong=settled(s.select(await freshBatch(f,2000,'The referee awards a penalty'),f.ctx,selector(q,'strong')));await flush();assert.equal((await weak).ok,false);
 const invalid=settled(s.select(await freshBatch(f,3000,'Another goal is reported'),{...f.ctx,current:()=>false},selector(q,'invalid')));assert.equal((await invalid).ok,false);
 await clock.tick(59000);assert.equal(JSON.parse(calls[1].options.body).id,'strong');calls[1].deferred.resolve(httpResponse({event:null}));assert.equal((await strong).ok,true);q.detach();
}));

test('corrected or unconsented important passage cannot use priority to dispatch',()=>withMocks(async({clock,calls})=>{
 for(const reason of ['correction','consent']){
  const f=await fixture(),q=createAiRequestQueue(),s=createTranscriptEventSelection();q.attach(config({intervalMs:60000}));const c=go(q,'comment','commentary');calls.at(-1).deferred.resolve(httpResponse({}));await c;await flush();let consent=true;
  const b=await freshBatch(f,1000,'A goal is announced');const event=settled(s.select(b,{...f.ctx,current:()=>consent},selector(q,'high')));
  if(reason==='consent')consent=false;else await f.room.correct(b[0].entry.id,'The announcement was corrected');const count=calls.length;
  await clock.tick(60000);assert.equal((await event).ok,false);assert.equal(calls.length,count);q.detach();
 }
}));

test('cancellation from an admission callback cannot resurrect or dispatch the candidate',async()=>{
 const f=await fixture(),s=createTranscriptEventSelection();let calls=0,cancelled=false;
 const ctx={...f.ctx,retained:()=>{if(!cancelled){cancelled=true;s.cancel()}return true}};
 await assert.rejects(s.select(f.batch,ctx,async()=>{calls++;return response}),/cancelled/);
 assert.equal(calls,0);
});

test('a reentrant newer selection owns the slot instead of the older admission',async()=>{
 const f=await fixture(),s=createTranscriptEventSelection();let newer,called=false;const starts=[];
 const ctx={...f.ctx,retained:()=>{if(!called){called=true;newer=s.select(f.batch,f.ctx,async()=>{starts.push('newer');return response})}return true}};
 await assert.rejects(s.select(f.batch,ctx,async()=>{starts.push('older');return response}),/cancelled/);
 assert(await newer);assert.deepEqual(starts,['newer']);
});

test('strong pending work survives a same-turn routine arrival while an aborted queue slot settles',()=>withMocks(async({clock,calls})=>{
 const f=await fixture(),q=createAiRequestQueue(),s=createTranscriptEventSelection();q.attach(config({intervalMs:60000}));
 const initial=go(q,'comment','commentary');calls[0].deferred.resolve(httpResponse({}));await initial;await flush();
 const low=await freshBatch(f,1000,'The teams restart play'),high=await freshBatch(f,3000,'A goal is announced'),later=await freshBatch(f,5000,'Players return to midfield');
 const first=settled(s.select(low,f.ctx,selector(q,'first')));
 const strong=settled(s.select(high,f.ctx,selector(q,'strong')));
 const routine=settled(s.select(later,f.ctx,selector(q,'routine')));
 await flush();assert.equal((await first).ok,false);assert.equal((await routine).ok,false);
 await clock.tick(60000);assert.equal(calls.length,2);assert.equal(JSON.parse(calls[1].options.body).id,'strong');calls[1].deferred.resolve(httpResponse({event:null}));assert.equal((await strong).ok,true);q.detach();
}));

for(const recapText of [
 'Green United and Blue City are level at one goal each.',
 'Green United and Blue City are level at a goal each.',
 'Green United and Blue City are level at a goal apiece.',
]) test(`a retained final-whistle announcement survives a later score-only recap: ${recapText}`, () => withMocks(async ({clock,calls}) => {
 const f=await fixture(),queue=createAiRequestQueue(),selection=createTranscriptEventSelection();
 queue.attach(config({intervalMs:60000}));
 try {
  const initial=go(queue,'comment','commentary');calls[0].deferred.resolve(httpResponse({}));await initial;await flush();
  await clock.tick(1000);
  const ending=settled(selection.select(await freshBatch(f,1000,'Final whistle. Green United win two goals to one.'),f.ctx,selector(queue,'ending')));
  await clock.tick(2000);
  const recap=settled(selection.select(await freshBatch(f,3000,recapText),f.ctx,selector(queue,'recap')));
  await clock.tick(57000);
  assert.equal(calls.length,2);
  assert.equal(JSON.parse(calls[1].options.body).id,'ending','a score mention alone must not displace the retained announcement');
  calls[1].deferred.resolve(httpResponse({event:null}));
  assert.equal((await ending).ok,true);
  queue.detach();assert.equal((await recap).ok,false);
 } finally {queue.detach()}
}));

test('a newer explicit action may replace an undispatched ending announcement', () => withMocks(async ({clock,calls}) => {
 const f=await fixture(),queue=createAiRequestQueue(),selection=createTranscriptEventSelection();
 queue.attach(config({intervalMs:60000}));
 try {
  const initial=go(queue,'comment','commentary');calls[0].deferred.resolve(httpResponse({}));await initial;await flush();
  await clock.tick(1000);
  const ending=settled(selection.select(await freshBatch(f,1000,'Final whistle in the earlier match.'),f.ctx,selector(queue,'ending')));
  await clock.tick(2000);
  const action=settled(selection.select(await freshBatch(f,3000,'The referee awards a penalty.'),f.ctx,selector(queue,'action')));
  await flush();assert.equal((await ending).ok,false);
  await clock.tick(57000);
  assert.equal(JSON.parse(calls[1].options.body).id,'action');
  calls[1].deferred.resolve(httpResponse({event:null}));
  assert.equal((await action).ok,true);
 } finally {queue.detach()}
}));

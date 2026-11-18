import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({stdin:{contents:"export * from './src/ai-request';export * from './src/ai-request-queue'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {boundedRequest,createAiRequestQueue}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const signal=()=>new AbortController().signal;
const errorResponse=body=>new Response(body,{status:503,headers:{'content-type':'application/json'}});
test('only the exact unavailable response latches room AI across queues',async()=>{
 const original=globalThis.fetch;let calls=0;try{
  globalThis.fetch=async()=>{calls++;return errorResponse('{"code":"COMMENTARY_UNAVAILABLE"}')};
  const a=createAiRequestQueue(),b=createAiRequestQueue(),config=scope=>({url:'https://example.test',token:'test',scope,current:()=>true});
  a.attach(config('unavailable-room:host'));b.attach(config('unavailable-room:other'));
  await assert.rejects(a.request({},signal(),'commentary'),{name:'CommentaryUnavailableError'});
  await assert.rejects(b.request({},signal(),'clip-caption'),{name:'CommentaryUnavailableError'});
  assert.equal(calls,1);a.detach();b.detach();
  const c=createAiRequestQueue();c.attach(config('other-room:host'));
  globalThis.fetch=async()=>{calls++;return errorResponse('{"code":"COMMENTARY_UNAVAILABLE","detail":"x"}')};
  await assert.rejects(c.request({},signal(),'commentary'));globalThis.fetch=async()=>{calls++;return new Response('{}')};
  assert.deepEqual(await c.request({},signal(),'commentary'),{});assert.equal(calls,3);c.detach();
 }finally{globalThis.fetch=original}
});
test('unavailable classification requires an exact 503 JSON body',async()=>{
 const original=globalThis.fetch;try{for(const [status,body,type,expected] of [[503,'{"code":"COMMENTARY_UNAVAILABLE"}','application/json',true],[503,'{"code":"COMMENTARY_UNAVAILABLE","detail":"x"}','application/json',false],[503,'{"code":"COMMENTARY_UNAVAILABLE"}','text/plain',false],[500,'{"code":"COMMENTARY_UNAVAILABLE"}','application/json',false]]){globalThis.fetch=async()=>new Response(body,{status,headers:{'content-type':type}});await assert.rejects(boundedRequest('https://example.test',{},signal()),e=>(e.name==='CommentaryUnavailableError')===expected)}}finally{globalThis.fetch=original}
});
test('daily pause is shared for the same room and purpose and expires at UTC midnight',async()=>{
 const originalFetch=globalThis.fetch,originalNow=Date.now;
 const reset=Date.UTC(2026,10,19);
 let now=reset-2000,calls=0;
 const a=createAiRequestQueue(),b=createAiRequestQueue();
 const config=scope=>({url:'https://example.test',token:'test',scope,current:()=>true});
 try{
  Date.now=()=>now;
  a.attach(config('daily-room:host'));b.attach(config('daily-room:other'));
  globalThis.fetch=async()=>++calls===1?Response.json({code:'COMMENTARY_ROOM_DAY_LIMIT',retryAtMs:reset},{status:429}):Response.json({});
  await assert.rejects(a.request({},signal(),'commentary'),{name:'CommentaryRoomDayLimitError',retryAtMs:reset});
  await assert.rejects(b.request({},signal(),'commentary'),{name:'CommentaryRoomDayLimitError',retryAtMs:reset});
  assert.equal(calls,1);
  assert.deepEqual(await b.request({},signal(),'clip-caption'),{});
  now=reset;
  assert.deepEqual(await a.request({},signal(),'commentary'),{});
  assert.equal(calls,3);
 }finally{a.detach();b.detach();Date.now=originalNow;globalThis.fetch=originalFetch}
});

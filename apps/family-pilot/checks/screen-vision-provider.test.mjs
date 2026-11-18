import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {reserveAiCredit} from '../infra/ai-credit-budget.mjs';
import {
 createScreenVisionReaderFromEnv,screenVisionJpegDimensions,screenVisionConfigured,
 SCREEN_VISION_REQUEST_MICRO_USD,SCREEN_VISION_ROOM_MICRO_USD
} from '../infra/screen-vision-provider.mjs';

const jpeg=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/wAALCAAQABABAREA/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAA/AKpAf//Z','base64');
const grant={id:'verified-for-test',startMs:1000,endMs:5000,budgetMicroUsd:100_000};
const enabled={OPENAI_FREE_CREDITS_ONLY:'true',OPENAI_SCREEN_VISION_ENABLED:'true',OPENAI_API_KEY:'local-test-string',OPENAI_CREDIT_GRANT_JSON:JSON.stringify(grant)};
const hash=value=>createHash('sha256').update(value).digest('hex');
const grantKey='AI_CREDIT_GRANT#'+hash(grant.id);
const blockedKey='AI_PROVIDER_OPENAI#'+hash(grant.id);
const visionBlockedKey='AI_PROVIDER_SCREEN_VISION#'+hash(grant.id);
const roomKey='AI_SCREEN_VISION#'+hash('A'.repeat(22));
const input=(requestId,extra={})=>({roomId:'A'.repeat(22),roomExpiresAtMs:3500,requestId,jpeg,...extra});

function memoryStore(rows=new Map()){
 return {rows,async get(key){return structuredClone(rows.get(key)??null)},async transact(ops){
  if(ops.some(op=>rows.get(op.key)?.version!==op.expected))return false;
  for(const op of ops){
   if(op.check)continue;
   rows.set(op.key,{version:(op.expected??0)+1,data:structuredClone(op.data),expiresAtMs:op.expiresAtMs});
  }
  return true;
 }};
}
const readFrom=(store,fetchImpl,overrides={})=>createScreenVisionReaderFromEnv({store,env:enabled,now:()=>2000,fetchImpl,...overrides});
function response(text='FOX 2 - 1 OWL',usage={prompt_tokens:60,completion_tokens:10},finish_reason='stop'){
 return Response.json({usage,choices:[{message:{content:JSON.stringify({text})},finish_reason}]});
}

test('uses one scrubbed high-detail image after charging the room and shared grant',async()=>{
 const store=memoryStore();
 const message='test-app-comment';
 const comment=Buffer.concat([Buffer.from([0xff,0xfe,0,message.length+2]),Buffer.from(message)]);
 const withMetadata=Buffer.concat([jpeg.subarray(0,2),comment,jpeg.subarray(2)]);
 assert.deepEqual(screenVisionJpegDimensions(withMetadata),{width:16,height:16});
 const read=readFrom(store,async(url,options)=>{
  assert.equal(store.rows.get(grantKey).data.reservedMicroUsd,SCREEN_VISION_REQUEST_MICRO_USD);
  assert.equal(store.rows.get(roomKey).data.reservedMicroUsd,SCREEN_VISION_REQUEST_MICRO_USD);
  assert.equal(url,'https://api.openai.com/v1/chat/completions');
  assert.equal(options.redirect,'error');
  const request=JSON.parse(options.body);
  assert.equal(request.model,'gpt-5.6-luna');
  assert.equal(request.service_tier,'default');
  assert.equal(request.reasoning_effort,'none');
  assert.equal(request.max_completion_tokens,160);
  assert.equal(request.store,false);
  assert.equal(request.stream,false);
  assert.match(request.messages[0].content,/visibly readable/);
  assert.deepEqual(Object.keys(request.messages[1]),['role','content']);
  assert.equal(request.messages[1].content.length,1);
  const {type,image_url}=request.messages[1].content[0];
  assert.equal(type,'image_url');
  assert.equal(image_url.detail,'high');
  const sent=Buffer.from(image_url.url.split(',')[1],'base64');
  assert.equal(sent.includes(Buffer.from(message)),false);
  assert.equal(sent.includes(Buffer.from('JFIF')),false);
  assert.deepEqual(screenVisionJpegDimensions(sent),{width:16,height:16});
  return response('FOX 2 - 1 OWL\n \t62:17\u202e');
 });
 assert.deepEqual(await read(input('request-1',{jpeg:withMetadata})),{ok:true,text:'FOX 2 - 1 OWL 62:17'});
 assert.deepEqual(store.rows.get(roomKey).data.requests,[hash('request-1')]);
 assert.doesNotMatch(JSON.stringify([...store.rows]),/FOX|test-app-comment|request-1|room-1/);
});

test('checks validity, authorization and free-credit mode before charging or making a request',async()=>{
 const store=memoryStore(),fetch=async()=>assert.fail('unexpected HTTP request');
 const automatic={...enabled};delete automatic.OPENAI_SCREEN_VISION_ENABLED;
 assert.equal(screenVisionConfigured(automatic,2000),true);
 assert.equal(screenVisionConfigured({...enabled,OPENAI_SCREEN_VISION_ENABLED:'auto'},2000),true);
 assert.equal(screenVisionConfigured(automatic,5000),false);
 for(const env of [{...enabled,OPENAI_FREE_CREDITS_ONLY:'false'},{...enabled,OPENAI_SCREEN_VISION_ENABLED:'false'},{...enabled,OPENAI_API_KEY:''},
  {...enabled,OPENAI_CREDIT_GRANT_JSON:'{}'},{...enabled,OPENAI_CREDIT_GRANT_JSON:JSON.stringify({...grant,endMs:1999})}]){
  assert.equal(screenVisionConfigured(env,2000),false);
  assert.equal((await readFrom(store,fetch,{env})(input('request-1'))).reason,'unavailable');
 }
 const read=readFrom(store,fetch);
 const oversized=Buffer.from(jpeg);oversized.writeUInt16BE(769,oversized.indexOf(Buffer.from([0xff,0xc0]))+7);
 for(const bytes of [Buffer.alloc(100),oversized,jpeg.subarray(0,-2),Buffer.concat([jpeg,jpeg]),Buffer.alloc(96*1024+1)]){
  assert.equal(screenVisionJpegDimensions(bytes),null);
  assert.equal((await read(input('request-1',{jpeg:bytes}))).reason,'invalid_input');
 }
 assert.equal((await read(input('request-1',{roomExpiresAtMs:2000}))).reason,'invalid_input');
 assert.equal((await read(input('request-1',{signal:AbortSignal.abort()}))).reason,'unavailable');
 assert.equal((await read(input('request-1',{roomAuthorizationCheck:()=>null}))).reason,'unavailable');
 assert.equal(store.rows.size,0);
});

test('duplicates and concurrent attempts cannot cross the durable room cap',async()=>{
 const store=memoryStore();let calls=0;
 const fetch=async()=>{calls++;return response()};
 const first=readFrom(store,fetch);
 const restarted=readFrom(memoryStore(store.rows),fetch);
 const duplicateResults=await Promise.all(Array.from({length:12},(_,i)=>(i%2?restarted:first)(input('same'))));
 assert.equal(duplicateResults.filter(result=>result.ok).length,1);
 assert.equal(duplicateResults.filter(result=>result.reason==='duplicate').length,11);
 const other=await Promise.all(Array.from({length:30},(_,i)=>restarted(input(`request-${i}`))));
 assert.equal(other.filter(result=>result.ok).length,19);
 assert.equal(other.filter(result=>result.reason==='budget_exhausted').length,11);
 assert.equal(calls,20);
 assert.equal(store.rows.get(roomKey).data.reservedMicroUsd,SCREEN_VISION_ROOM_MICRO_USD);
 assert.equal(store.rows.get(grantKey).data.reservedMicroUsd,SCREEN_VISION_ROOM_MICRO_USD);
 assert.equal((await restarted(input('request-other-room',{roomId:'B'.repeat(22)}))).ok,true);
 assert.equal(store.rows.get(grantKey).data.reservedMicroUsd,SCREEN_VISION_ROOM_MICRO_USD+SCREEN_VISION_REQUEST_MICRO_USD);
});

test('concurrent text and vision callers consume the same grant, and turnover cannot reset the room cap',async()=>{
 const store=memoryStore();let calls=0;
 const fetch=async()=>{calls++;return response()};
 const read=readFrom(store,fetch);
 const [text,firstRead]=await Promise.all([reserveAiCredit({store,grant,maxMicroUsd:98_000,nowMs:2000}),read(input('request-1'))]);
 assert.equal(text.ok,true);
 assert.equal(firstRead.ok,true);
 assert.equal((await read(input('request-2'))).reason,'unavailable');
 assert.equal(calls,1);
 const nextGrant={...grant,id:'next-verified-grant'};
 const next=readFrom(store,fetch,{env:{...enabled,OPENAI_CREDIT_GRANT_JSON:JSON.stringify(nextGrant)}});
 const results=await Promise.all(Array.from({length:20},(_,i)=>next(input(`request-${i+2}`))));
 assert.equal(results.filter(result=>result.ok).length,19);
 assert.equal(results.filter(result=>result.reason==='budget_exhausted').length,1);
 assert.equal(store.rows.get(roomKey).data.reservedMicroUsd,SCREEN_VISION_ROOM_MICRO_USD);
});

test('honours the existing OpenAI latch and isolates new vision-only failures from text',async()=>{
 for(const rejection of [()=>Response.json({error:'never returned to caller'},{status:403}),()=>Response.json({error:{}},{status:429}),()=>response('FOX',{prompt_tokens:30_000,completion_tokens:30})]){
  const store=memoryStore();let calls=0;
  const read=readFrom(store,async()=>{calls++;return rejection()});
  assert.deepEqual(await read(input('request-1')),{ok:false,reason:'unavailable'});
  assert.ok(store.rows.get(visionBlockedKey).data.blocked);
  assert.equal(store.rows.has(blockedKey),false);
  assert.deepEqual(await read(input('request-2')),{ok:false,reason:'unavailable'});
  assert.equal(calls,1);
  assert.equal(store.rows.get(grantKey).data.reservedMicroUsd,SCREEN_VISION_REQUEST_MICRO_USD);
 }
});

test('honours a latch written by the text provider before any vision reservation',async()=>{
 const store=memoryStore();
 await store.transact([{key:blockedKey,data:{blocked:true},expiresAtMs:5000}]);
 const read=readFrom(store,async()=>assert.fail('unexpected HTTP request'));
 assert.deepEqual(await read(input('request-1')),{ok:false,reason:'unavailable'});
 assert.equal(store.rows.size,1);
});

test('empty, oversized or unfinished OCR is not exposed or refunded',async()=>{
 const store=memoryStore();
 const outcomes=[response(''),response('x'.repeat(241)),response('FOX',{prompt_tokens:380,completion_tokens:160},'length'),new Response('X'.repeat(20_000)),new Response('malformed')];
 const read=readFrom(store,async()=>outcomes.shift());
 for(const [i,reason] of ['no_text','no_text','no_text','unavailable','unavailable'].entries()){
  assert.deepEqual(await read(input(`request-${i}`)),{ok:false,reason});
 }
 assert.equal(store.rows.get(grantKey).data.reservedMicroUsd,5*SCREEN_VISION_REQUEST_MICRO_USD);
 assert.equal(store.rows.get(roomKey).data.reservedMicroUsd,5*SCREEN_VISION_REQUEST_MICRO_USD);
});

test('rejects an expired or disconnected host before transaction or upstream dispatch',async()=>{
 const store=memoryStore(),fetch=async()=>assert.fail('unexpected HTTP request');
 const write=store.transact;
 const roomAuthorityKey='ROOM#'+'A'.repeat(22);
 await write([{key:roomAuthorityKey,data:{host:true},expiresAtMs:3500}]);
 store.transact=async ops=>{
  if(ops.some(op=>op.check&&op.key===roomAuthorityKey)){
   await write([{key:roomAuthorityKey,expected:1,data:{host:false},expiresAtMs:3500}]);
  }
  return write(ops);
 };
 const authorize=async()=>{
  const item=await store.get(roomAuthorityKey);
  return item?.data.host?{key:roomAuthorityKey,expected:item.version,check:true}:null;
 };
 const read=readFrom(store,fetch);
 assert.equal((await read(input('request-1',{roomAuthorizationCheck:authorize}))).reason,'unavailable');
 assert.equal(store.rows.has(grantKey),false);
 assert.equal(store.rows.has(roomKey),false);
 let time=2000;
 const expired=readFrom(memoryStore(),fetch,{now:()=>time});
 assert.equal((await expired(input('request-1',{roomAuthorizationCheck:()=>{time=3500;return {key:roomAuthorityKey,check:true}}}))).reason,'unavailable');
});

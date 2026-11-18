import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,randomBytes,randomUUID,sign} from 'node:crypto';
import canonicalize from 'canonicalize';
import WebSocket from 'ws';
import {makeAdapter} from '../infra/aws-control.mjs';
import {makeCommentaryHandler} from '../infra/commentary-handler.mjs';
import {createAiProviderRouter,deepseekRequestMaxMicroUsd,OPENAI_CALL_RESERVE_MICRO_USD} from '../infra/ai-provider-router.mjs';
import {reserveRoomAi,ROOM_AI_DAILY_MICRO_USD} from '../infra/room-ai-budget.mjs';
import {createScreenVisionReaderFromEnv,SCREEN_VISION_REQUEST_MICRO_USD} from '../infra/screen-vision-provider.mjs';
import {createControlServer} from '../server.mjs';

const UTC_MIDNIGHT=Date.UTC(2026,10,19);
const jpeg='/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/wAALCAAQABABAREA/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAA/AKpAf//Z';
const grant={id:'mock-ai-grant',startMs:UTC_MIDNIGHT-86400000,endMs:UTC_MIDNIGHT+86400000,budgetMicroUsd:900_000};
const primarySource='The ball runs out of play.';
const draft={kind:'update',headline:'Play stops',text:'The ball goes out.',significance:2,evidence:[{ref:'1',quote:primarySource}],notes:[],explain:'',revises:''};
const origin='https://rooms.example';
const secret='test-secret-for-room-authorization';
const randomKey=(bytes=32)=>randomBytes(bytes).toString('base64url');
const hash=value=>createHash('sha256').update(value).digest('hex');
const keyOf=(roomId,now)=>'AI_ROOM_DAY#'+Math.floor(now/86400000)+'#'+hash(roomId);
const mockEnv={OPENAI_FREE_CREDITS_ONLY:'true',OPENAI_API_KEY:'openai-fixture',OPENAI_CREDIT_GRANT_JSON:JSON.stringify(grant)};

function storeWith(rows=new Map()){
 return {rows,async get(key){return structuredClone(rows.get(key)??null)},async transact(ops){
  if(ops.some(op=>rows.get(op.key)?.version!==op.expected))return false;
  for(const op of ops)if(!op.check)rows.set(op.key,{version:(op.expected??0)+1,data:structuredClone(op.data)});
  return true;
 }};
}

function providers(store,now){
 const usage=[];
 const completion=content=>Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(content)}}]});
 const fetchImpl=async(url,options)=>{
  if(url.endsWith('/user/balance'))return Response.json({is_available:true,balance_infos:[{currency:'USD',total_balance:'1.00'}]});
  const body=JSON.parse(options.body);
  usage.push(body);
  if(body.model==='gpt-5.6-luna')return Response.json({choices:[{finish_reason:'stop',message:{content:'{"text":"FOX 1 - 0 OWL"}'}}],usage:{prompt_tokens:64,completion_tokens:8}});
  if(body.model==='gpt-6-luna')return new Response(null,{status:500});
  if(body.max_tokens===32)return completion({supported:true});
  if(body.max_tokens===1400)return completion(draft);
  return completion({text:primarySource,evidence:[{ref:'1',quote:primarySource}]});
 };
 return {
  usage,
  generate:createAiProviderRouter({store,grant,now,openaiApiKey:'openai-fixture',deepseekApiKey:'deepseek-fixture',standard:'strict',fetchImpl}),
  screenVisionReader:createScreenVisionReaderFromEnv({store,now,env:mockEnv,fetchImpl})
 };
}
const pair=generateKeyPairSync('ed25519');
const sourceKey=pair.publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('base64url');
function request(roomId,purpose,requestId=randomKey()){
 const entry={type:'automatic-transcript',version:'semk2-transcript/1',roomId,sourceKey,id:randomKey(),revision:0,text:primarySource,startMs:0,endMs:1000};
 const signature=sign(null,Buffer.from(canonicalize({domain:'same-end.automatic-transcript.v1',entry})),pair.privateKey).toString('base64url');
 return {roomId,sourceKey,requestId,transcripts:[{...entry,signature}],...(purpose?{purpose}:{})};
}
const setupHeaders=(requestOrigin,extra={})=>({origin:requestOrigin,'content-type':'application/json',...extra});
const crop=(roomId,hostToken)=>({roomId,hostToken,requestId:randomUUID(),image:jpeg});

test('AWS screenshot, Editor writer and verifier, and failed OpenAI text plus DeepSeek fallback share one room-day ceiling',async()=>{
 let time=UTC_MIDNIGHT-5000;
 const now=()=>time,store=storeWith(),roomId=randomKey(16),hostToken=randomKey();
 await store.transact([{key:'ROOM#'+roomId,data:{roomId,sourceKey,hostHash:hash(hostToken),profile:'semk2-room/1',started:true,members:{h:{role:'host',ready:true}},expiresAtMs:time+60000}}]);
 const ai=providers(store,now);
 const makeAwsRoutes=(durable,provider)=>({
  text:makeCommentaryHandler({store:durable,now,origin,generate:provider.generate}),
  control:makeAdapter({store:durable,now,secret,signalUrl:'wss://control.example',post:async()=>{},disconnect:async()=>{},screenVisionReader:provider.screenVisionReader})
 });
 let routes=makeAwsRoutes(store,ai);
 const text=body=>routes.text({rawPath:'/',requestContext:{http:{method:'POST'}},headers:setupHeaders(origin,{authorization:'Bearer '+hostToken}),body:JSON.stringify(body)});
 const vision=body=>routes.control({rawPath:'/api/screen-reading',requestContext:{domainName:new URL(origin).host,http:{method:'POST'}},headers:setupHeaders(origin),body:JSON.stringify(body)});
 const daily=()=>store.rows.get(keyOf(roomId,time))?.data.reservedMicroUsd;
 const credit=()=>[...store.rows.entries()].find(([key])=>key.startsWith('AI_CREDIT_GRANT#'))?.[1].data.reservedMicroUsd;
 assert.deepEqual(JSON.parse((await vision(crop(roomId,hostToken))).body),{status:'read',text:'FOX 1 - 0 OWL'});
 assert.equal(daily(),SCREEN_VISION_REQUEST_MICRO_USD);
 assert.equal((await text(request(roomId,'editor'))).statusCode,200);
 assert.deepEqual(ai.usage.map(body=>body.max_tokens),[undefined,1400,32]);
 const editorCost=ai.usage.slice(1).reduce((sum,body)=>sum+deepseekRequestMaxMicroUsd(body),0);
 assert.equal(daily(),SCREEN_VISION_REQUEST_MICRO_USD+editorCost);

 // OpenAI fails, but its reservation is retained and the fallback has its own.
 const selection=request(roomId,'event-selection');
 assert.equal((await text(selection)).statusCode,503);
 assert.deepEqual(ai.usage.slice(3).map(body=>body.model),['gpt-6-luna','deepseek-flash']);
 assert.equal(credit(),SCREEN_VISION_REQUEST_MICRO_USD+OPENAI_CALL_RESERVE_MICRO_USD);
 assert.equal(daily(),SCREEN_VISION_REQUEST_MICRO_USD+editorCost+OPENAI_CALL_RESERVE_MICRO_USD+deepseekRequestMaxMicroUsd(ai.usage[4]));
 assert.equal((await text(selection)).statusCode,409);

 const prior=daily();
 assert.equal((await reserveRoomAi({store,roomId,now,maxMicroUsd:ROOM_AI_DAILY_MICRO_USD-prior})).ok,true);
 const restarted=storeWith(store.rows),restartedAi=providers(restarted,now);
 routes=makeAwsRoutes(restarted,restartedAi);
 const exhausted=await text(request(roomId,'editor'));
 assert.equal(exhausted.statusCode,429);
 assert.deepEqual(JSON.parse(exhausted.body),{code:'COMMENTARY_ROOM_DAY_LIMIT',retryAtMs:UTC_MIDNIGHT});
 assert.deepEqual(JSON.parse((await vision(crop(roomId,hostToken))).body),{status:'day-limited',retryAtMs:UTC_MIDNIGHT});
 assert.deepEqual(restartedAi.usage,[]);
 assert.equal(credit(),SCREEN_VISION_REQUEST_MICRO_USD+OPENAI_CALL_RESERVE_MICRO_USD);
 time=UTC_MIDNIGHT;
 assert.equal((await text(request(roomId,'editor'))).statusCode,200);
 assert.deepEqual(JSON.parse((await vision(crop(roomId,hostToken))).body),{status:'read',text:'FOX 1 - 0 OWL'});
 assert.deepEqual(restartedAi.usage.map(body=>body.model),['deepseek-flash','deepseek-flash','gpt-5.6-luna']);
 assert.equal(store.rows.get(keyOf(roomId,time-1)).data.reservedMicroUsd,ROOM_AI_DAILY_MICRO_USD);

 // If there is enough for a draft alone, the verifier must still reserve.
 const draftCost=deepseekRequestMaxMicroUsd(restartedAi.usage[0]);
 assert.ok((await reserveRoomAi({store,roomId,now,maxMicroUsd:ROOM_AI_DAILY_MICRO_USD-daily()-draftCost})).ok);
 assert.equal((await text(request(roomId,'editor'))).statusCode,429);
 assert.deepEqual(restartedAi.usage.slice(3).map(body=>body.max_tokens),[1400]);
 assert.equal(daily(),ROOM_AI_DAILY_MICRO_USD);
});

test('concurrent room charges from both providers cannot overshoot or debit the grant if denied',async()=>{
 const store=storeWith(),now=()=>UTC_MIDNIGHT,roomId=randomKey(16);
 const reserved=await Promise.all(Array.from({length:32},(_,i)=>reserveRoomAi({
  store:storeWith(store.rows),roomId,now,maxMicroUsd:20_000,...(i%2===0?{grant}:{})
 })));
 assert.equal(reserved.filter(result=>result.ok).length,8);
 assert.equal(reserved.filter(result=>result.reason==='room_day_budget_exhausted').length,24);
 assert.equal(store.rows.get(keyOf(roomId,now())).data.reservedMicroUsd,160_000);
 assert.equal([...store.rows.entries()].find(([key])=>key.startsWith('AI_CREDIT_GRANT#'))?.[1].data.reservedMicroUsd,reserved.filter((result,i)=>result.ok&&i%2===0).length*20_000);
 assert.ok((await reserveRoomAi({store,now,roomId:randomKey(16),maxMicroUsd:ROOM_AI_DAILY_MICRO_USD})).ok);
});

test('a corrupted ledger or UTC rollover during a transaction fails closed',async()=>{
 const store=storeWith(),roomId=randomKey(16);
 let time=UTC_MIDNIGHT-1;
 const now=()=>time,write=store.transact;
 store.transact=async ops=>{const result=await write(ops);time=UTC_MIDNIGHT;return result};
 const first=await reserveRoomAi({store,roomId,now,maxMicroUsd:1000,grant});
 assert.equal(first.reason,'day_changed');
 assert.equal(store.rows.get(keyOf(roomId,time-1)).data.reservedMicroUsd,1000);
 assert.equal((await reserveRoomAi({store,roomId,now,maxMicroUsd:ROOM_AI_DAILY_MICRO_USD})).ok,true);
 store.rows.get(keyOf(roomId,time)).data.reservedMicroUsd=-1;
 assert.equal((await reserveRoomAi({store,roomId,now,maxMicroUsd:1000})).reason,'corrupt_ledger');
});

test('local HTTP paid routes draw on the same durable store while room authority stays local',async()=>{
 const now=()=>Date.now(),store=storeWith();
 const localGrant={...grant,startMs:now()-60_000,endMs:now()+60_000};
 const ai=providers(store,now);
 const visionEnv={...mockEnv,OPENAI_CREDIT_GRANT_JSON:JSON.stringify(localGrant)};
 let visionCalls=0;
 const screenVisionReader=createScreenVisionReaderFromEnv({store,now,env:visionEnv,fetchImpl:async()=>{
  visionCalls++;
  return Response.json({choices:[{finish_reason:'stop',message:{content:'{"text":"FOX 1 - 0 OWL"}'}}],usage:{prompt_tokens:64,completion_tokens:8}});
 }});
 const control=createControlServer({testMode:true,iceServers:[],commentaryGenerate:ai.generate,commentaryRequestStore:store,screenVisionReader});
 let socket;
 try{
  await new Promise((resolve,reject)=>{control.server.once('error',reject);control.server.listen(0,'127.0.0.1',resolve)});
  const base='http://127.0.0.1:'+control.server.address().port;
  const post=(path,body,headers={})=>fetch(base+path,{method:'POST',headers:setupHeaders(base,headers),body:JSON.stringify(body)});
  const room=await (await post('/api/rooms',{sourceKey,profile:'semk2-room/1'})).json();
  socket=new WebSocket(base.replace('http','ws')+'/signal',{headers:{origin:base}});
  await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('Host welcome timed out')),3000);
   socket.once('error',reject);
   socket.once('open',()=>socket.send(JSON.stringify({type:'auth',roomId:room.roomId,token:room.hostToken,sourceKey,forwarding:true,profile:'semk2-room/1',roomChatVersion:1})));
   socket.on('message',raw=>{if(JSON.parse(String(raw)).type==='welcome'){clearTimeout(timer);resolve()}});
  });
  const text=body=>post('/api/commentary',body,{authorization:'Bearer '+room.hostToken});
  assert.deepEqual(await (await post('/api/screen-reading',crop(room.roomId,room.hostToken))).json(),{status:'read',text:'FOX 1 - 0 OWL'});
  const draftRequest=request(room.roomId,'editor');
  assert.equal((await text(draftRequest)).status,200);
  const daily=()=>store.rows.get(keyOf(room.roomId,now())).data.reservedMicroUsd;
  assert.equal(daily(),SCREEN_VISION_REQUEST_MICRO_USD+ai.usage.reduce((sum,body)=>sum+deepseekRequestMaxMicroUsd(body),0));
  assert.ok(store.rows.has('AI_REQ#'+room.roomId+'#'+hash(draftRequest.requestId)));
  assert.equal((await text(draftRequest)).status,409);
  await reserveRoomAi({store,now,roomId:room.roomId,maxMicroUsd:ROOM_AI_DAILY_MICRO_USD-daily()});
  assert.equal((await text(request(room.roomId,'editor'))).status,429);
  assert.deepEqual(await (await post('/api/screen-reading',crop(room.roomId,room.hostToken))).json(),{status:'day-limited',retryAtMs:(Math.floor(now()/86400000)+1)*86400000});
  assert.equal(visionCalls,1);
  assert.equal(ai.usage.length,2);
 }finally{
  if(socket&&socket.readyState!==WebSocket.CLOSED)socket.terminate();
  await control.close();
 }
});

test('successful usage settles the daily balance for OpenAI text and screenshots and both DeepSeek calls',async()=>{
 const store=storeWith(),roomId=randomKey(16),now=()=>UTC_MIDNIGHT-1000;
 const daily=()=>store.rows.get(keyOf(roomId,now())).data.reservedMicroUsd;
 const credit=()=>[...store.rows.entries()].find(([key])=>key.startsWith('AI_CREDIT_GRANT#'))?.[1].data.reservedMicroUsd;
 const observations=[];
 const scenario={
 'gpt-5.6-luna':{usage:{prompt_tokens:64,completion_tokens:20,total_tokens:84,completion_tokens_details:{reasoning_tokens:10}},content:{text:'FOX 1 - 0 OWL'}},
 'gpt-6-luna':{usage:{prompt_tokens:800,completion_tokens:20,total_tokens:820,completion_tokens_details:{reasoning_tokens:10}},content:{text:primarySource,evidence:[{ref:'1',quote:primarySource}]}},
 writer:{usage:{prompt_tokens:4000,completion_tokens:60,total_tokens:4060,prompt_cache_hit_tokens:3700,prompt_cache_miss_tokens:300},content:draft},
 verifier:{usage:{prompt_tokens:600,completion_tokens:12,total_tokens:612,prompt_cache_hit_tokens:0,prompt_cache_miss_tokens:600,completion_tokens_details:{reasoning_tokens:5}},content:{supported:true}}
 };
 const fetchImpl=async(url,options)=>{
  const body=JSON.parse(options.body);
  const sample=scenario[body.model]??scenario[body.max_tokens===32?'verifier':'writer'];
  observations.push({model:body.model,atDispatch:daily(),envelope:body});
  return Response.json({object:'chat.completion',model:body.model,service_tier:'default',usage:sample.usage,
   choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(sample.content)}}]});
 };
 const generate=createAiProviderRouter({store,grant,now,openaiApiKey:'openai-fixture',deepseekApiKey:'deepseek-fixture',standard:'strict',fetchImpl,checkDeepseekBalance:async()=>true});
 const vision=createScreenVisionReaderFromEnv({store,now,env:mockEnv,fetchImpl});
 const context={roomId,check:async()=>true};
 const clip={transcripts:[{id:'clip',revision:0,text:primarySource,sampleStartMs:0,sampleEndMs:1000}],purpose:'clip-caption'};
 const editor={transcripts:[{id:'editor',revision:0,text:primarySource,startMs:0,endMs:1000}],freshRefs:[1],purpose:'editor'};
 assert.equal((await vision({roomId,roomExpiresAtMs:now()+60000,requestId:randomUUID(),jpeg:Buffer.from(jpeg,'base64')})).ok,true);
 const visionCost=62;
 assert.equal(daily(),visionCost);
 assert.equal(credit(),SCREEN_VISION_REQUEST_MICRO_USD);
 assert.equal(observations[0].atDispatch,SCREEN_VISION_REQUEST_MICRO_USD);
 assert.equal((await generate(clip,context)).model,'gpt-6-luna');
 const textCost=252;
 assert.equal(daily(),visionCost+textCost);
 assert.equal(observations[1].atDispatch,visionCost+OPENAI_CALL_RESERVE_MICRO_USD);
 assert.equal(credit(),SCREEN_VISION_REQUEST_MICRO_USD+OPENAI_CALL_RESERVE_MICRO_USD);
 assert.equal((await generate(editor,context)).model,'deepseek-flash');
 const writerCost=1690,verifierCost=258;
 assert.equal(observations[2].atDispatch,visionCost+textCost+deepseekRequestMaxMicroUsd(observations[2].envelope));
 assert.equal(observations[3].atDispatch,visionCost+textCost+writerCost+deepseekRequestMaxMicroUsd(observations[3].envelope));
 assert.equal(daily(),visionCost+textCost+writerCost+verifierCost);
 assert.equal([...store.rows.entries()].filter(([key,row])=>key.startsWith('AI_ROOM_CHARGE#')&&row.data.settledMicroUsd).length,4);
});

test('settlement IDs prevent repeated refunds and malformed or failed usage leaves the full reserve',async()=>{
 const store=storeWith(),roomId=randomKey(16),now=()=>UTC_MIDNIGHT-1000;
 const daily=()=>store.rows.get(keyOf(roomId,now())).data.reservedMicroUsd;
 const seed=()=>reserveRoomAi({store,roomId,now,maxMicroUsd:50_000});
 const [first,second]=await Promise.all([seed(),seed()]);
 assert.equal(daily(),100_000);
 assert.equal(await first.settle(50_001),false);
 assert.equal(await first.settle(0),false);
 assert.equal(await first.settle(400),true);
 assert.equal(daily(),50_400);
 assert.deepEqual(await Promise.all([first.settle(400),first.settle(400),first.settle(500),second.settle(500),second.settle(500)]),[true,true,false,true,true]);
 assert.equal(daily(),900);

 const oldTransact=store.transact;
 const third=await seed();
 store.transact=async()=>{throw Error('write unavailable')};
 assert.equal(await third.settle(600),false);
 assert.equal(daily(),50_900);
 store.transact=oldTransact;

 const envelopes=[
  {model:'gpt-6-luna',usage:{prompt_tokens:800,completion_tokens:20}},
  {model:'gpt-6-luna',usage:{prompt_tokens:800,completion_tokens:20,total_tokens:823}},
  {model:'gpt-6-luna',usage:{prompt_tokens:800,completion_tokens:20,total_tokens:820,completion_tokens_details:{reasoning_tokens:21}}},
  {model:'unpriced-model',usage:{prompt_tokens:800,completion_tokens:20,total_tokens:820}}
 ];
 const generate=createAiProviderRouter({store,grant,now,openaiApiKey:'openai-fixture',fetchImpl:async()=>Response.json({
  object:'chat.completion',...envelopes.shift(),choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify({text:primarySource,evidence:[{ref:'1',quote:primarySource}]})}}]
 })});
 for(let i=0;i<4;i++){
  const output=await generate({transcripts:[{id:'clip',revision:0,text:primarySource,sampleStartMs:0,sampleEndMs:1000}],purpose:'clip-caption'},{roomId,check:async()=>true});
  assert.equal(output.model,'gpt-6-luna');
  assert.equal(daily(),50_900+(i+1)*OPENAI_CALL_RESERVE_MICRO_USD);
 }
});

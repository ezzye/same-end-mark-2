import test from 'node:test';
import assert from 'node:assert/strict';
import {createOpenaiCommentary} from '../openai-commentary.mjs';
import {reserveAiCredit} from '../infra/ai-credit-budget.mjs';
import {createAiProviderRouter,openaiGrantFromEnv,boundedOpenaiRequest,deepseekRequestMaxMicroUsd,deepseekHasBalance} from '../infra/ai-provider-router.mjs';
function memory(){const rows=new Map();return {rows,async get(k){return structuredClone(rows.get(k)??null)},async transact(ops){for(const op of ops)if(rows.get(op.key)?.version!==op.expected)return false;for(const op of ops)if(!op.check)rows.set(op.key,{version:(op.expected??0)+1,data:structuredClone(op.data)});return true}}}
const input={purpose:'clip-caption',transcripts:[{id:'t1',revision:0,text:'A shot is saved.'}]};
const grant={id:'fictional-grant',startMs:100,endMs:10000,budgetMicroUsd:40000};
const body={model:'gpt-6-luna',messages:[{role:'system',content:'JSON'},{role:'user',content:'A shot is saved.'}],max_completion_tokens:512,reasoning_effort:'none',service_tier:'default',store:false,stream:false,response_format:{type:'json_object'}};
const authority={roomId:'A'.repeat(22),check:async()=>true};
const deepseekBody={model:'deepseek-flash',messages:body.messages,thinking:{type:'disabled'},stream:false,max_tokens:512,response_format:{type:'json_object'}};
const credit=store=>[...store.rows.entries()].find(([key])=>key.startsWith('AI_CREDIT_GRANT#'))?.[1].data;
function setup(options={}){
 const calls=[],store=options.store??memory();
 const router=createAiProviderRouter({store,grant,now:()=>1000,openaiApiKey:'fake-openai',deepseekApiKey:'fake-deepseek',checkDeepseekBalance:async()=>true,
  openaiFactory:({beforeRequest})=>async()=>{(await beforeRequest(body)).checkDispatch();calls.push('openai');return {provider:'openai'}},
  deepseekFactory:({beforeRequest})=>async()=>{(await beforeRequest(deepseekBody)).checkDispatch();calls.push('deepseek');return {provider:'deepseek'}},
  ...options});
 return {store,calls,generate:input=>router(input,authority)};
}
test('editor uses DeepSeek; clip and selection use OpenAI then DeepSeek across restart',async()=>{
 const a=setup(),clip={...input,purpose:'clip-caption'};assert.equal((await a.generate({...input,purpose:'editor'})).provider,'deepseek');assert.equal((await a.generate(clip)).provider,'openai');await a.generate({...input,purpose:'event-selection'});assert.equal((await a.generate(clip)).provider,'deepseek');const b=setup({store:a.store});assert.equal((await b.generate(clip)).provider,'deepseek');assert.deepEqual(a.calls,['deepseek','openai','openai','deepseek']);
});
test('no grants, expired grant, missing credentials or failed store cannot spend OpenAI',async()=>{
 for(const overrides of [{grant:undefined},{grant:{...grant,endMs:999}},{openaiApiKey:undefined}]){const a=setup(overrides);assert.equal((await a.generate(input)).provider,'deepseek');assert.deepEqual(a.calls,['deepseek'])}
});
test('paid router requires server room authority and fails closed without it',async()=>{
 const generate=createAiProviderRouter({store:memory(),deepseekApiKey:'fake',fetchImpl:async()=>assert.fail('no HTTP expected')});
 await assert.rejects(generate({...input,roomId:authority.roomId}),{code:'COMMENTARY_UNAVAILABLE'});
 assert.equal(deepseekRequestMaxMicroUsd({...deepseekBody,thinking:{type:'enabled'}}),undefined);
 assert.equal(deepseekRequestMaxMicroUsd({...deepseekBody,tools:[{}]}),undefined);
 assert.equal(deepseekRequestMaxMicroUsd({...deepseekBody,max_tokens:1401}),undefined);
 assert.ok(deepseekRequestMaxMicroUsd(deepseekBody)>0);
});
test('exhausted old screen allowance cannot stop either text provider',async()=>{
 const store=memory();const key='AI_ROOM_DAY#0#legacy';store.rows.set(key,{version:1,data:{reservedMicroUsd:166666}});
 const a=setup({store});assert.equal((await a.generate({...input,purpose:'editor'})).provider,'deepseek');
 assert.equal((await a.generate(input)).provider,'openai');assert.deepEqual(a.calls,['deepseek','openai']);
 assert.equal(store.rows.get(key).data.reservedMicroUsd,166666);
 assert.equal([...store.rows.keys()].filter(k=>k.startsWith('AI_ROOM')).length,1);
 assert.equal(credit(store).reservedMicroUsd,20000);
});
test('prepaid DeepSeek exhaustion uses remaining OpenAI or no AI without provider calls',async()=>{
 const a=setup({checkDeepseekBalance:async()=>false});assert.equal((await a.generate({...input,purpose:'clip-caption'})).provider,'openai');await a.generate(input);await assert.rejects(a.generate(input),{code:'COMMENTARY_UNAVAILABLE'});assert.deepEqual(a.calls,['openai','openai']);
 const b=setup({openaiApiKey:undefined,deepseekApiKey:undefined});await assert.rejects(b.generate(input),{code:'COMMENTARY_UNAVAILABLE'});assert.equal(b.calls.length,0);
});
test('OpenAI quota status latches across restart; uncertain call retains reservation',async()=>{
 let called=0;const a=setup({openaiFactory:({beforeRequest})=>async()=>{await beforeRequest(body);called++;throw Object.assign(Error('quota'),{code:'COMMENTARY_PROVIDER',status:429})}});assert.equal((await a.generate(input)).provider,'deepseek');const b=setup({store:a.store});assert.equal((await b.generate(input)).provider,'deepseek');assert.equal(called,1);assert.equal(credit(a.store).reservedMicroUsd,20000);
});
test('editorial policy and invalid provider output do not purchase another opinion',async()=>{
 for(const code of ['COMMENTARY_POLICY','COMMENTARY_RESPONSE']){const a=setup({openaiFactory:({beforeRequest})=>async()=>{await beforeRequest(body);throw Object.assign(Error(code),{code})}});await assert.rejects(a.generate(input),{code});assert.equal(a.calls.length,0)}
});
test('exact real adapter body is reserved and both providers failing yield no AI',async()=>{
 const store=memory();const calls=[];const generate=createAiProviderRouter({store,grant,now:()=>1000,openaiApiKey:'fake',deepseekApiKey:'fake',fetchImpl:async(url,init)=>{calls.push(url);if(url.endsWith('/user/balance'))return new Response(JSON.stringify({is_available:true,balance_infos:[{currency:'USD',total_balance:'1.00'}]}));if(url.includes('openai')){assert.equal(boundedOpenaiRequest(JSON.parse(init.body)),true);assert.equal(credit(store).reservedMicroUsd,20000)}return new Response('{}',{status:402})}});await assert.rejects(generate(input,authority),{code:'COMMENTARY_UNAVAILABLE'});assert.deepEqual(calls,['https://api.openai.com/v1/chat/completions','https://api.deepseek.com/user/balance','https://api.deepseek.com/chat/completions']);
});
test('bounded request excludes unpriced models, tools, media, long contexts and costly tiers',()=>{
 assert.equal(boundedOpenaiRequest(body),true);for(const patch of [{response_format:{type:'json_schema',json_schema:{}}},{response_format:{type:'json_object',extra:'x'}},{model:'gpt-6-astra'},{tools:[{}]},{service_tier:'priority'},{max_completion_tokens:1401},{messages:[{role:'system',content:'x'.repeat(49000)},{role:'user',content:'x'}]},{messages:[{role:'user',content:[{type:'image_url'}]}]}])assert.equal(boundedOpenaiRequest({...body,...patch}),false);
});
test('grant activation is explicit and balance checks fail closed, including hanging requests',async()=>{
 assert.equal(openaiGrantFromEnv({}),undefined);assert.equal(openaiGrantFromEnv({OPENAI_FREE_CREDITS_ONLY:'true',OPENAI_CREDIT_GRANT_JSON:'oops'}),undefined);assert.deepEqual(openaiGrantFromEnv({OPENAI_FREE_CREDITS_ONLY:'true',OPENAI_CREDIT_GRANT_JSON:JSON.stringify(grant)}),grant);
 for(const value of [{is_available:false,balance_infos:[]},{is_available:true,balance_infos:[{currency:'USD',total_balance:'0'}]},{is_available:true,balance_infos:[{currency:'USD',total_balance:'Infinity'}]},{}])assert.equal(await deepseekHasBalance({apiKey:'fake',fetchImpl:async()=>new Response(JSON.stringify(value))}),false);
 assert.equal(await deepseekHasBalance({apiKey:'fake',fetchImpl:async()=>new Promise(()=>{}),timeoutMs:10}),false);
 assert.equal(await deepseekHasBalance({apiKey:'fake',fetchImpl:async()=>new Response(JSON.stringify({is_available:true,balance_infos:[{currency:'CNY',total_balance:'1.00'}]}))}),true);
});

test('each main and entailment request needs a separate permanent reservation',async()=>{
 const a=setup({openaiFactory:({beforeRequest,standard})=>async()=>{assert.equal(standard,'gist');await beforeRequest({...body,max_completion_tokens:1400});await beforeRequest({...body,max_completion_tokens:32});return {provider:'openai'}}});
 assert.equal((await a.generate(input)).provider,'openai');
 assert.equal(credit(a.store).reservedMicroUsd,40000);
 const b=setup({grant:{...grant,budgetMicroUsd:20000},checkDeepseekBalance:async()=>false,openaiFactory:({beforeRequest})=>async()=>{await beforeRequest(body);await beforeRequest(body);throw Error('unexpected')}});
 await assert.rejects(b.generate(input),{code:'COMMENTARY_UNAVAILABLE'});
 assert.equal(credit(b.store).reservedMicroUsd,20000);
});

test('passes strict editorial standard to the chosen provider',async()=>{
 const a=setup({standard:'strict',openaiFactory:({beforeRequest,standard})=>async()=>{assert.equal(standard,'strict');await beforeRequest(body);return {provider:'openai'}}});
 assert.equal((await a.generate(input)).provider,'openai');
 const b=setup({standard:'strict',openaiApiKey:undefined,deepseekFactory:({standard,beforeRequest})=>async()=>{assert.equal(standard,'strict');(await beforeRequest(deepseekBody)).checkDispatch();return {provider:'deepseek'}}});
 assert.equal((await b.generate(input)).provider,'deepseek');
});

test('concurrent routers share grant ceiling across cold starts',async()=>{
 const store=memory();const routers=Array.from({length:20},()=>setup({store,checkDeepseekBalance:async()=>false}));
 const results=await Promise.allSettled(routers.map(a=>a.generate(input)));
 assert.equal(results.filter(r=>r.status==='fulfilled').length,2);
 assert.equal(credit(store).reservedMicroUsd,40000);
});

test('real OpenAI adapter reserves before both generation and entailment fetch',async()=>{
 const store=memory(),source='The ball runs out of play.',text='The ball goes out.';let calls=0;
 const envelope=content=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(content)}}]}));
 const generate=createOpenaiCommentary({apiKey:'fake',standard:'strict',beforeRequest:async b=>{assert.equal(boundedOpenaiRequest(b),true);assert.equal((await reserveAiCredit({store,grant,maxMicroUsd:20000,nowMs:1000})).ok,true)},fetchImpl:async(url,init)=>{
  assert.equal(url,'https://api.openai.com/v1/chat/completions');calls++;
  assert.equal(credit(store).reservedMicroUsd,calls*20000);
  const b=JSON.parse(init.body);assert.equal(boundedOpenaiRequest(b),true);assert.equal(b.max_completion_tokens,calls===1?1400:32);
  return envelope(calls===1?{kind:'update',headline:'An update',text,significance:2,evidence:[{ref:'1',quote:source}],notes:[],explain:'',revises:''}:{supported:true});
 }});
 const result=await generate({transcripts:[{id:'t1',revision:0,startMs:0,endMs:1000,text:source}],freshRefs:[1],purpose:'editor',context:{brief:'',story:[],profile:'football'}});
 assert.equal(calls,2);assert.equal(result.text,text);
});

test('editor and commentary never route to OpenAI when DeepSeek is unavailable',async()=>{
 for(const purpose of ['editor','commentary']){const a=setup({checkDeepseekBalance:async()=>false});await assert.rejects(a.generate({...input,purpose}),{code:'COMMENTARY_UNAVAILABLE'});assert.deepEqual(a.calls,[]);assert.equal(a.store.rows.size,0)}
});

test('room authorization is checked again before either provider can dispatch',async()=>{
 for(const purpose of ['editor','clip-caption']){
  let checks=0,calls=0;const store=memory();
  const router=createAiProviderRouter({store,grant,now:()=>1000,openaiApiKey:'fixture',deepseekApiKey:'fixture',checkDeepseekBalance:async()=>true,
   openaiFactory:({beforeRequest})=>async()=>{(await beforeRequest(body)).checkDispatch();calls++;return {}},
   deepseekFactory:({beforeRequest})=>async()=>{(await beforeRequest(deepseekBody)).checkDispatch();calls++;return {}}});
  const room={roomId:authority.roomId,check:async()=>++checks===1};
  await assert.rejects(router({...input,purpose},room),{code:'COMMENTARY_UNAVAILABLE'});assert.equal(calls,0);
 }
});

test('local DeepSeek does not need a DynamoDB table; OpenAI still requires durable grant accounting',async()=>{
 const {localAiOptions}=await import('../server.mjs');let selected;
 const makeRouter=options=>{selected=options;return async()=>({})};
 const local=await localAiOptions({DEEPSEEK_API_KEY:'fixture'},{makeRouter});
 assert.equal(typeof local.commentaryGenerate,'function');assert.equal(local.commentaryRequestStore,undefined);assert.equal(selected.deepseekApiKey,'fixture');assert.equal(selected.store,undefined);
 const noTable=await localAiOptions({OPENAI_API_KEY:'fixture',OPENAI_FREE_CREDITS_ONLY:'true',OPENAI_CREDIT_GRANT_JSON:JSON.stringify(grant)},{makeRouter});assert.deepEqual(noTable,{});
 const store=memory();const withTable=await localAiOptions({TABLE_NAME:'fixture',OPENAI_API_KEY:'fixture',OPENAI_FREE_CREDITS_ONLY:'true',OPENAI_CREDIT_GRANT_JSON:JSON.stringify(grant)},{makeRouter,makeStore:async()=>store});
 assert.equal(withTable.commentaryRequestStore,store);assert.equal(selected.openaiApiKey,'fixture');
});

test('local prepaid DeepSeek dispatches without durable billing table',async()=>{
 let calls=0;const router=createAiProviderRouter({deepseekApiKey:'fixture',checkDeepseekBalance:async()=>true,
  deepseekFactory:({beforeRequest})=>async()=>{(await beforeRequest(deepseekBody)).checkDispatch();calls++;return {provider:'deepseek'}}});
 assert.equal((await router({...input,purpose:'editor'},authority)).provider,'deepseek');assert.equal(calls,1);
});

test('production role permits the OpenAI reservation to check its disable flag atomically', async () => {
 const {readFile} = await import('node:fs/promises');
 const template = JSON.parse(await readFile(new URL('../infra/aws-control-template.json',import.meta.url)));
 const policies = template.Resources.AiRole.Properties.Policies;
 const statements = policies.flatMap(p => p.PolicyDocument.Statement);
 const permits = (action,key) => statements.some(s => s.Effect === 'Allow' && s.Action.includes(action) &&
   s.Condition?.['ForAllValues:StringLike']?.['dynamodb:LeadingKeys']?.some(pattern => pattern.endsWith('*') && key.startsWith(pattern.slice(0,-1))));
 assert(permits('dynamodb:ConditionCheckItem','ROOM#1'));
 assert(permits('dynamodb:ConditionCheckItem','AI_PROVIDER_OPENAI#grant'));
 assert(permits('dynamodb:PutItem','AI_CREDIT_GRANT#grant'));
 assert.equal(permits('dynamodb:PutItem','ROOM#1'),false);
 assert.equal(permits('dynamodb:PutItem','AI_ROOM_DAY#screen-budget'),false);
});

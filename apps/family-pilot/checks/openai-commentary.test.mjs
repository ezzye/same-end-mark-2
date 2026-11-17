import test from 'node:test';
import assert from 'node:assert/strict';
import {createOpenaiCommentary} from '../openai-commentary.mjs';
import {validateCommentaryResult} from '../commentary-contract.mjs';
const source='The ball runs out of play.';
const transcripts=[{id:'t1',revision:0,startMs:0,endMs:1000,text:source}];
const context={brief:'',story:[],profile:'football'};
const draft={kind:'update',headline:'An update',text:'The ball goes out.',significance:2,evidence:[{ref:'1',quote:source}],notes:[],explain:'',revises:''};
const envelope=content=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(content)}}],usage:{prompt_tokens:10,completion_tokens:3}}));
const input={transcripts,freshRefs:[1],purpose:'editor',context};
test('both editor requests are reserved with immutable text-only bodies and shared validator',async()=>{
 const reserved=[],sent=[];const generate=createOpenaiCommentary({apiKey:'private',beforeRequest:async body=>{reserved.push(structuredClone(body));body.model='mutated'},fetchImpl:async(url,init)=>{sent.push(JSON.parse(init.body));assert.equal(url,'https://api.openai.com/v1/chat/completions');assert.equal(init.headers.authorization,'Bearer private');return envelope(sent.length===1?draft:{supported:true})}});
 const result=await generate(input);assert.equal(sent.length,2);assert.deepEqual(sent,reserved);assert.deepEqual(sent.map(x=>x.max_completion_tokens),[1400,32]);for(const body of sent){assert.equal(body.model,'gpt-6-luna');assert.equal(body.reasoning_effort,'none');assert.equal(body.service_tier,'default');assert.equal(body.store,false);assert.deepEqual(Object.keys(body).sort(),['model','messages','reasoning_effort','service_tier','store','stream','max_completion_tokens','response_format'].sort())}assert.equal(result.model,'gpt-6-luna');assert.equal(result.text,draft.text);assert.deepEqual(result.usage,{promptTokens:20,completionTokens:6});
 const wire={text:result.text,evidence:result.evidence,model:result.model};assert.equal(validateCommentaryResult(wire,transcripts).model,'gpt-6-luna');assert.throws(()=>validateCommentaryResult({...wire,model:'unknown'},transcripts));
});
test('mandatory guard and denial or timeout on either request cannot cause a late fetch',async()=>{
 assert.throws(()=>createOpenaiCommentary({apiKey:'x'}),{code:'COMMENTARY_CONFIG'});
 for(const stopAt of [1,2]){let reserved=0,calls=0;const denied=Object.assign(new Error('budget denied'),{code:'BUDGET_DENIED'});const generate=createOpenaiCommentary({apiKey:'x',beforeRequest:async()=>{if(++reserved===stopAt)throw denied},fetchImpl:async()=>{calls++;return envelope(draft)}});await assert.rejects(generate(input),e=>e===denied);assert.equal(calls,stopAt-1)}
 for(const stopAt of [1,2]){let reserved=0,calls=0,release;const generate=createOpenaiCommentary({apiKey:'x',timeoutMs:20,beforeRequest:()=>++reserved===stopAt?new Promise(resolve=>{release=resolve}):Promise.resolve(),fetchImpl:async()=>{calls++;return envelope(draft)}});await assert.rejects(generate(input),{code:'COMMENTARY_TIMEOUT'});release();await new Promise(resolve=>setTimeout(resolve,5));assert.equal(calls,stopAt-1)}
});
test('provider status is safe for both primary and verifier errors',async()=>{
 for(const stopAt of [1,2]){let calls=0;const generate=createOpenaiCommentary({apiKey:'x',beforeRequest:async()=>{},fetchImpl:async()=>++calls===stopAt?new Response('secret',{status:429}):envelope(draft)});await assert.rejects(generate(input),e=>e.code==='COMMENTARY_PROVIDER'&&e.status===429&&e.safeDetail==='HTTP_429'&&!String(e).includes('secret'))}
});
test('invalid evidence remains rejected',async()=>{
 const generate=createOpenaiCommentary({apiKey:'x',beforeRequest:async()=>{},fetchImpl:async()=>envelope({text:'A shot.',evidence:[{ref:'1',quote:'not present'}]})});await assert.rejects(generate({transcripts}),{code:'COMMENTARY_RESPONSE'});
});
test('deterministic promoted source moments retain the actual provider model',async()=>{
 const text='Mara races clear and shoots. The shot flashes wide of the far post.';const segments=[{id:'t',revision:0,startMs:0,endMs:1000,text}];const output={kind:'update',headline:'A chance',text,evidence:[{ref:'1',quote:text}],significance:1};
 const generate=createOpenaiCommentary({apiKey:'x',beforeRequest:async()=>{},fetchImpl:async()=>envelope(output),standard:'gist'});const result=await generate({transcripts:segments,freshRefs:[1],purpose:'editor',context});assert.equal(result.model,'gpt-6-luna');assert.equal(result.kind,'key-moment');
});

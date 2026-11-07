import test from 'node:test';import assert from 'node:assert/strict';import {createDeepseekCommentary} from '../deepseek-commentary.mjs';import {validateEventSelectionResult} from '../event-selection-contract.mjs';
const transcripts=[{id:'a',revision:0,text:'The crowd goes wild and the players celebrate'}];
const result={event:{kind:'goal-like',evidence:[{index:0,quote:'crowd goes wild'}]}};
test('structured selector uses untrusted text only and exact locally validated references',async()=>{let body;const generate=createDeepseekCommentary({apiKey:'fake',fetchImpl:async(_url,options)=>{body=JSON.parse(options.body);const envelope={choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(result)}}]};return new Response(JSON.stringify(envelope),{status:200})}});assert.deepEqual(await generate({transcripts,purpose:'event-selection'}),result);assert.match(body.messages[0].content,/untrusted data/);assert.deepEqual(JSON.parse(body.messages[1].content),[{index:0,text:transcripts[0].text}]);for(const bad of [{event:{...result.event,time:42}},{event:{...result.event,evidence:[{index:0,quote:'fabricated words'}]}},{event:{kind:'score',evidence:result.event.evidence}}])assert.throws(()=>validateEventSelectionResult(bad,transcripts));assert.deepEqual(validateEventSelectionResult({event:null},transcripts),{event:null})});

test('zero-based event indices match the second excerpt without sending source identity or timing',async()=>{
 const input=[
  {id:'private-transcript-first',revision:7,text:'A pass is played across midfield.',startMs:12345,endMs:15678},
  {id:'private-transcript-second',revision:8,text:'The referee has blown the final whistle.',startMs:23456,endMs:26789}
 ];
 const selected={event:{kind:'final-whistle-like',evidence:[{index:1,quote:'blown the final whistle'}]}};
 let request;
 const generate=createDeepseekCommentary({apiKey:'fake',fetchImpl:async(_url,options)=>{
  request=JSON.parse(options.body);
  return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(selected)}}]}),{status:200});
 }});
 assert.deepEqual(await generate({transcripts:input,purpose:'event-selection'}),selected);
 assert.deepEqual(JSON.parse(request.messages[1].content),input.map((segment,index)=>({index,text:segment.text})));
 for(const marker of ['private-transcript-first','private-transcript-second','startMs','endMs','revision'])assert(!JSON.stringify(request).includes(marker));
 assert.throws(()=>validateEventSelectionResult({event:{...selected.event,evidence:[{index:0,quote:'blown the final whistle'}]}},input));
});

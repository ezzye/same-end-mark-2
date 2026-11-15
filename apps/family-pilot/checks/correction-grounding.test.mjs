import test from 'node:test';
import assert from 'node:assert/strict';
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';
const response = content => new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(content)}}]}));
const run = (output, transcripts, purpose='commentary', freshRefs) => createDeepseekCommentary({apiKey:'test',fetchImpl:async()=>response(output)})({transcripts,purpose,...(freshRefs?{freshRefs}:{})});
const s=(id,text)=>({id,revision:0,text});
const source=[s('old','The commentator says it was a goal.'),s('new','Correction: it was a save, not a goal.')];
for(const purpose of ['commentary','clip-caption']) test(`${purpose}: preserve the full correction and reject invented or incomplete accounts`,async()=>{
 const exact={text:source[1].text,evidence:[{ref:'2',quote:source[1].text}]};
 assert.equal((await run(exact,source,purpose)).text,source[1].text);
 for(const text of ['A shot was saved, not a goal.','Correction: it was a save.','It was a save, not a goal.','Correction: it was a goal.']) await assert.rejects(run({text,evidence:exact.evidence},source,purpose),{code:'COMMENTARY_POLICY'});
});
test('implicit contrast, freshness, and ordinary paraphrase',async()=>{
 const input=[s('old','A player takes a shot.'),s('new','It was a pass, not a shot.')];
 await assert.rejects(run({text:'A shot was saved.',evidence:[{ref:'2',quote:input[1].text}]},input),{code:'COMMENTARY_POLICY'});
 assert.equal((await run({text:input[1].text,evidence:[{ref:'2',quote:input[1].text}]},input,'commentary',[2])).text,input[1].text);
 await assert.rejects(run({text:input[1].text,evidence:[{ref:'2',quote:input[1].text}]},input,'commentary',[1]),{code:'COMMENTARY_POLICY'});
 const later=[source[1],s('later','A cross comes in. It is cleared away.')];
 assert.equal((await run({text:'The cross is cleared.',evidence:[{ref:'2',quote:'It is cleared away.'}]},later,'commentary',[2])).text,'The cross is cleared.');
});
test('incomplete, overlong and unmatched corrections decline',async()=>{
 for(const text of ['Correction: it was a save, not','Correction: '+ 'very '.repeat(30)+'not a goal.']){
  const t=[s('one',text)];await assert.rejects(run({text,evidence:[{ref:'1',quote:text.slice(0,120)}]},t),{code:'COMMENTARY_POLICY'});
 }
 await assert.rejects(run({text:'Correction: it was a save, not a goal.',evidence:[{ref:'1',quote:'not present'}]},source),{code:'COMMENTARY_RESPONSE'});
});
test('an invented correction cannot be justified by an ordinary exact quote',async()=>{
 const text='The commentator says the striker was fouled.';
 for(const purpose of ['commentary','clip-caption']) await assert.rejects(run({text:'Correction: the striker was offside, not fouled.',evidence:[{ref:'1',quote:text}]},[s('one',text)],purpose),{code:'COMMENTARY_POLICY'});
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';
import {validateCommentaryResult} from '../commentary-contract.mjs';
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
 for(const purpose of ['commentary','clip-caption']) await assert.rejects(run({text:'Actually, the striker was offside.',evidence:[{ref:'1',quote:text}]},[s('one',text)],purpose),{code:'COMMENTARY_POLICY'});
});
test('a complete correction sentence can be selected without unrelated following recognition',async()=>{
 const text='Correction. It was a pass, not a shot. Joe played the ball tomorrow.';
 const output={text:'It was a pass, not a shot.',evidence:[{ref:'1',quote:'It was a pass, not a shot.'}]};
 for(const purpose of ['commentary','clip-caption']) {
  assert.equal((await run(output,[s('one',text)],purpose)).text,output.text);
  await assert.rejects(run({text:'Correction.',evidence:[{ref:'1',quote:'Correction.'}]},[s('one',text)],purpose),{code:'COMMENTARY_POLICY'});
 }
});
test('later corrections, qualifications and incomplete tails prevent selecting an earlier correction',async()=>{
 for(const tail of ['Actually, it was a shot.', 'But the decision was overturned.', 'It was later ruled offside.', 'The referee changed the decision.', 'However']) {
  const text=`It was a pass, not a shot. ${tail}`;
  await assert.rejects(run({text:'It was a pass, not a shot.',evidence:[{ref:'1',quote:'It was a pass, not a shot.'}]},[s('one',text)]),{code:'COMMENTARY_POLICY'});
 }
 const sources=[s('first','It was a pass, not a shot.'),s('second','Actually, it was a shot.')];
 const first={text:sources[0].text,evidence:[{ref:'1',quote:sources[0].text}]};
 for(const purpose of ['commentary','clip-caption']) await assert.rejects(run(first,sources,purpose),{code:'COMMENTARY_POLICY'});
});
test('formatting replay of earlier actual provider result with synthetic source identity and timing',async()=>{
 const input=[{...s('heading','Correction to the earlier description.'),sourceKey:'same',startMs:110257,endMs:117257},{...s('statement','It was a pass, not a shot. Joe played the ball tomorrow.'),sourceKey:'same',startMs:120257,endMs:124257}];
 const candidate={text:'It was a pass, not a shot.',evidence:[{ref:'2',quote:input[1].text}]};
 const result=await run(candidate,input,'commentary',[2]);
 assert.equal(result.text,'Transcript correction: It was a pass, not a shot.');
 assert.deepEqual(result.evidence,[{id:'statement',revision:0,quote:input[1].text},{id:'heading',revision:0,quote:input[0].text}]);
 assert.doesNotThrow(()=>validateCommentaryResult({text:result.text,evidence:result.evidence,model:result.model},input));
 assert.equal((await run(candidate,input)).text,candidate.text);
 for(const changed of [
  [{...input[0],endMs:100000},input[1]],
  [{...input[0],sourceKey:'other'},input[1]],
  [{...input[0],text:'An unrelated heading.'},input[1]],
 ]) assert.equal((await run(candidate,changed,'commentary',[2])).text,candidate.text);
});

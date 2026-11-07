import test from 'node:test';
import assert from 'node:assert/strict';
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';

const badResponses = [
 'The audio says a save was made, and that Green United now let Blue City lead by two goals to one.',
 'The audio says a save was made, and that Green United now let Blue City by two goals to one.',
];
const run = (text, purpose, count = {value: 0}) => createDeepseekCommentary({apiKey:'fixture-only',fetchImpl:async()=>{
 count.value++;
 return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify({text,evidence:[{ref:'1',quote:'A save is heard.'}]})}}]}));
}})({purpose,transcripts:[{id:'signed-source-fixture',revision:0,text:'A save is heard. The remaining score words are unclear.'}]});

test('both actual failed score-shaped responses are declined whole without another provider attempt',async()=>{
 for(const purpose of ['commentary','clip-caption']) for(const text of badResponses){
  const count={value:0};await assert.rejects(run(text,purpose,count),{code:'COMMENTARY_POLICY'});assert.equal(count.value,1);
 }
});

test('score pairs, equal scores and numeric leads are outside action-summary policy',async()=>{
 for(const text of ['The audio says 2–1.','It says TWO GOALS TO ONE.','The score is two-to-one.','The audio says nil:zero.','They are one-all.','The audio says one goal each.','They are level at one each.','They are level on two.','They are three goals ahead.','They are 1 down.','They lead twenty-one to nineteen.']){
  await assert.rejects(run(text,'commentary'),{code:'COMMENTARY_POLICY'},text);
 }
});

test('ordinary action counts remain useful and source text is never rewritten',async()=>{
 for(const purpose of ['commentary','clip-caption']) for(const text of ['The audio describes two shots being saved.','The audio says a cross was headed over the bar.','A goal is described in the audio.','The goalkeeper takes one step and saves.','Three defenders block a shot.']){
  const result=await run(text,purpose);assert.equal(result.text,text);assert.equal(result.evidence[0].quote,'A save is heard. The remaining score words are unclear.');
 }
 // These mocked captions test lexical policy only, not whether each sentence
 // follows from the quote. The existing exact-quote check cannot establish that.
});

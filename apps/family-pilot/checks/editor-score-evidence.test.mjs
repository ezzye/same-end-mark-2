import test from 'node:test';
import assert from 'node:assert/strict';
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';
import {hasUnsupportedScoreState} from '../editor-actor-policy.mjs';
const envelope=value=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(value)}}]}));
const context={brief:'',story:[],profile:'football',notebook:{programme:'',people:[],threads:[],settled:[]}};
async function run(source,text,headline='A chance goes wide'){
 const draft={kind:'key-moment',headline,text,significance:3,evidence:[{ref:'1',quote:source}],notes:[],explain:'',revises:''};let calls=0;
 const gen=createDeepseekCommentary({apiKey:'test',standard:'gist',fetchImpl:async()=>envelope(++calls===1?draft:{supported:true})});
 return gen({transcripts:[{id:'a',revision:0,startMs:0,endMs:5000,text:source}],freshRefs:[1],purpose:'editor',context});
}
test('gist cannot add unreported score state or score comparisons to a genuine chance',async()=>{
 const source='Mara races clear and strikes the ball. It flashes just wide of the post.';
 for(const addition of ['It stays goalless.','There is no change to the score.','Nothing on the board changes.','The game is still waiting for a goal.','That is as close as it has come to a goal.','The teams remain level.','No goals have been scored yet.','Neither side has scored.']){
  const result=await run(source,`${source} ${addition}`);assert(!result.text.includes(addition),addition);assert.match(result.text,/wide of the post/);assert.equal(result.kind,'key-moment');
 }
});
test('conditional and negated source cannot authorise an unconditional score claim',async()=>{
 for(const source of ['If it stays goalless, extra time follows.','It stays goalless only if the goal is disallowed.','It does not stay goalless.']){
  assert.equal(hasUnsupportedScoreState('It stays goalless.',[source]),true,source);
  const result=await run(source,'It stays goalless.');assert.equal(result.text,source);
 }
 assert.equal(hasUnsupportedScoreState('It stays goalless.',['It stays goalless?']),true);
 const source='If it stays goalless, extra time follows.';const exact=await run(source,source);assert.equal(exact.text,source);
});
test('source-reported non-numeric score state survives while ordinary chance wording is not blocked',async()=>{
 const source='Mara shoots just wide. The match remains goalless.';
 const result=await run(source,source);assert.match(result.text,/remains goalless/);assert.equal(result.kind,'key-moment');
 const chance='Mara has a chance to score. The shot goes wide.';const ordinary=await run(chance,chance);assert.equal(ordinary.text,chance);
});
test('unsupported score headline is removed even when the body is accurate',async()=>{
 const source='Mara races clear and strikes the ball. It flashes just wide of the post.';
 const result=await run(source,source,'The match stays goalless');
 assert.equal(result.headline,'Clear chance');assert.equal(result.text,source);
 const routine='The defender rolls the ball back to the goalkeeper.';
 const update=await run(routine,routine,'The match stays goalless');
 assert.equal(update.headline,'From the commentary');assert.equal(update.text,routine);
});

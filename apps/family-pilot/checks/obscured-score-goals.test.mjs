import {build} from 'esbuild';
import assert from 'node:assert/strict';
import test from 'node:test';

const {outputFiles}=await build({entryPoints:['src/programme-event-fusion.ts'],bundle:true,format:'esm',platform:'node',write:false});
const {createProgrammeEventFusion}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
function run(lines, withCrowd=true) {
  const goals=[];
  const fusion=createProgrammeEventFusion({onEvent:e=>{if(e.kind==='goal')goals.push(e)}});
  if(withCrowd)fusion.observe({kind:'crowd',startMs:10_000,endMs:14_000});
  for(const [at,text] of lines)fusion.observe({kind:'asr',startMs:at*1000,endMs:(at+1)*1000,text});
  fusion.advance(50_000);
  return goals;
}
test('recognises current calls with a crowd and an obscured scoreboard',()=>{
  for(const lines of [
    [[16,'Heads the visitors into a two-goal lead.']],
    [[12,"Taylor scores, and third for the visitors."]],
    [[14,"The visitors are back in the game"],[18,"It's 3-1 to the home side."]],
  ]) {
    assert.equal(run(lines).length,1,JSON.stringify(lines));
    assert.equal(run(lines,false).length,0,JSON.stringify(lines));
  }
});
test('does not turn a save, replay, hypothetical, or score recap into a goal',()=>{
  for(const lines of [
    [[12,"It's in the arms of the keeper again."]],
    [[11,'Here is the replay.'],[14,'They are back in the game'],[18,"It's 3-1 to the home side."]],
    [[12,'They could head them into a two-goal lead.']],
    [[12,'They were back in the game earlier.'],[18,"It's 3-1 to the home side."]],
    [[12,"It's 3-1 to the home side."]],
  ]) assert.equal(run(lines).length,0,JSON.stringify(lines));
});

test('a split scoring action needs a matching margin, a recent crowd and a current follow-up',()=>{
  for(const [first,second,expected] of [
    ['Heads the visitors into a two','The visitors lead by two goals to nil.',1],
    ['Puts the hosts into a 2','The hosts lead by two goals.',1],
    ['Sends the hosts into a two','They lead by three goals.',0],
    ['If she heads them into a two','They lead by two goals.',0],
    ['The away side need a goal.','They lead by two goals.',0],
  ]){
    assert.equal(run([[19,first],[23,second]]).length,expected);
    assert.equal(run([[19,first],[23,second]],false).length,0);
  }
});

test('local audio keeps punctuation, spoken score forms and the duration of a scoring call',()=>{
  function evidence(lines,wave) {
    const results=[];
    const detector=createProgrammeEventFusion({onEvent:e=>results.push(e)});
    for(const [start,end,text] of lines)detector.observe({kind:'asr',startMs:start,endMs:end,text});
    detector.observe({kind:'crowd',startMs:wave[0],endMs:wave[1]});
    detector.advance(42_000);
    return results.filter(e=>e.kind==='goal');
  }
  assert.equal(evidence([[6000,15000,'The visitors strike first.']],[16100,18000]).length,1);
  assert.equal(evidence([[6000,8000,'The visitors strike first.']],[13700,18800]).length,1);
  assert.equal(evidence([[14000,16000,'Back in the game.'],[17000,18000,"It's two one to the visitors."]],[13000,15000]).length,1);
  assert.equal(evidence([[7000,14000,'They score. A third for the visitors.']],[13000,15500]).length,1);
  assert.equal(evidence([[7000,14000,'A third for the visitors.']],[13000,15500]).length,0);
  assert.equal(evidence([[7000,14000,'If they score. A third for the visitors.']],[13000,15500]).length,0);
  assert.equal(evidence([[6000,15000,'The visitors strike first.']],[26000,29500]).length,0);
});

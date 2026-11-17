import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewKey, scoreEditorEvents} from './score-editor-events.mjs';
const inputDigest = '4'.repeat(64);
const fixture = {inputDigest,cases:[{id:'a',expected:'new-goal'},{id:'b',expected:'replay'},{id:'c',expected:'advert'}]};
const post = {kind:'key-moment',significance:3,headline:'Opening goal',text:'The visitors score the first goal.'};
const run = {inputDigest,observations:[{id:'a',status:'returned',posts:[post]},{id:'b',status:'returned',posts:[post]},{id:'c',status:'failed',posts:[]}]};
const review = ['a','b'].map(id=>({id:reviewKey(id,post),newGoal:true,supported:true,headlineClear:true,bodyClear:true}));

test('counts a missed or duplicated event against the enrolled windows and records failures separately from editorial silence',()=>{
  const {totals}=scoreEditorEvents(fixture,run,review);
  assert.deepEqual([totals.goals,totals.clearGoals,totals.priorityGoals,totals.falseGoalPosts,totals.failed,totals.advertsWithheld],[1,1,1,1,1,0]);
  const empty={inputDigest,observations:fixture.cases.map(c=>({id:c.id,status:'empty',posts:[]}))};
  const silent=scoreEditorEvents(fixture,empty,[]).totals;
  assert.deepEqual([silent.goals,silent.clearGoals,silent.advertsWithheld,silent.newGoalPosts],[1,0,1,0]);
});

test('requires every input, its digest, and independent judgements of the exact returned words',()=>{
  assert.throws(()=>scoreEditorEvents(fixture,{...run,observations:run.observations.slice(1)},review));
  assert.throws(()=>scoreEditorEvents(fixture,{...run,inputDigest:'0'.repeat(64)},review));
  const changed=structuredClone(run);changed.observations[0].posts[0].headline='Goal overturned';
  assert.throws(()=>scoreEditorEvents(fixture,changed,review));
  const twice=structuredClone(run);twice.observations[0].posts.push(post);
  const duplicates=scoreEditorEvents(fixture,twice,[...review,{...review[0],id:reviewKey('a',post,1)}]).totals;
  assert.deepEqual([duplicates.clearGoals,duplicates.duplicateGoalPosts,duplicates.newGoalPosts],[1,1,3]);
  const firstUnsupported = review.map(j => j.id === review[0].id ? {...j,supported:false} : j);
  const corrected = scoreEditorEvents(fixture,twice,[...firstUnsupported,{...review[0],id:reviewKey('a',post,1)}]).totals;
  assert.equal(corrected.duplicateGoalPosts,0);
  assert.equal(corrected.supportedNewGoalPosts,1);
});

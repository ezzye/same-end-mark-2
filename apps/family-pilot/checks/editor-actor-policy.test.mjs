import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hasUnsupportedActorClaim,hasUnsupportedRefereeDetail,hasUnsupportedFootballDetails} from '../editor-actor-policy.mjs';
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';

const guard=(headline,text,...sources)=>hasUnsupportedActorClaim(headline,text,sources);
test('named actions require an explicit local relationship in cited text',()=>{
 const source='Green United are attacking, a pass into the box, the';
 assert.equal(guard('The save','Green United work a pass into the box and the goalkeeper makes the save.',source,'goalkeeper makes the save.'),true);
 assert.equal(guard('Green United pass','The goalkeeper makes the save.',source,'goalkeeper makes the save.'),true);
 assert.equal(guard('A pass','Blue City pass into the box.','Green United pass into the box.'),true);
 assert.equal(guard('A pass','Green United pass into the box.','Green United pass into the box.'),false);
 assert.equal(guard("Green United's pass",'The goalkeeper makes the save.',source,'goalkeeper makes the save.'),true);
 assert.equal(guard("Green United's pass",'A pass is played.','Green United pass into the box.'),false);
 assert.equal(guard('A save','Green United goalkeeper makes a save.','The goalkeeper makes a save.'),true);
 assert.equal(guard('A shot','Blue City have a shot.','Blue City have a shot.'),false);
 assert.equal(guard('A save',"Green United's goalkeeper makes a save.",'Green United makes a save.'),true);
 assert.equal(guard('A save',"Green United's goalkeeper makes a save.","Green United's goalkeeper makes a save."),false);
 assert.equal(guard('A save','A goalkeeper makes the save.','A goalkeeper makes the save.'),false);
 assert.equal(guard('A pass','Green United pass.','Green United','pass.'),true);
});
const response=output=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(output)}}]}));
const model={kind:'update',headline:'Green United pass',text:'Green United work a pass into the box and the goalkeeper makes the save.',significance:2,evidence:[{ref:'1',quote:'Green United are attacking'},{ref:'2',quote:'goalkeeper makes the save.'}],notes:[{op:'open',text:'An attack',ref:'1'}],revises:'p1',explain:''};
const segments=[{id:'a',revision:0,startMs:0,endMs:1000,text:'Green United are attacking, a pass into the box, the'},{id:'b',revision:0,startMs:1000,endMs:2000,text:'goalkeeper makes the save.'}];
const run=(output,transcripts=segments,freshRefs=[2])=>createDeepseekCommentary({apiKey:'test',entailmentCheck:async()=>({supported:true}),fetchImpl:async()=>response(output)})({purpose:'editor',transcripts,freshRefs,context:{brief:'',story:[{id:'p1',kind:'update',headline:'Earlier',text:'An earlier post.'}]}});
test('unsupported actor uses exact fresh cited words and removes model extras',async()=>{
 await assert.rejects(run(model),{code:'COMMENTARY_POLICY'},'a mixed event without a complete cited source is declined');
 const headlineOnly={...model,text:'The goalkeeper makes the save.'};assert.equal((await run(headlineOnly)).text,'The goalkeeper makes the save.');
 for(const text of ['Green United send the ball into the area.','A pass from Green United reaches the box.',"United’s ball into the box is saved.",'They feed it through.']) assert.equal((await run({...model,headline:'A delivery',text})).text,'The goalkeeper makes the save.');
 const split=[{...segments[0],text:'Green United attack, a pass'}, {...segments[1],text:'into the box. The goalkeeper makes the save.'}];
 const splitPost={...model,headline:'A delivery',text:'They feed it through.',evidence:[{ref:'1',quote:split[0].text},{ref:'2',quote:split[1].text}]};
 await assert.rejects(run(splitPost,split),{code:'COMMENTARY_POLICY'});
 const explicit=[{...segments[0],text:'Green United work a pass into the box.'},segments[1]];
 const p={...model,evidence:[{ref:'1',quote:explicit[0].text},{ref:'2',quote:explicit[1].text}]};await assert.rejects(run(p,explicit),{code:'COMMENTARY_POLICY'},'decline when only fresh cited source is a fragment');
});
test('fallback does not take stale or partial evidence',async()=>{
 const long={...segments[1],text:'goalkeeper makes the save. '+ 'More source words. '.repeat(8)};
 await assert.rejects(run(model,[segments[0],long]),{code:'COMMENTARY_POLICY'});
 const onlyOld={...model,evidence:[{ref:'1',quote:'Green United are attacking'}]};
 await assert.rejects(run(onlyOld),{code:'COMMENTARY_POLICY'});
});

test('an unrelated completed older delivery does not suppress a fresh explicit goal',async()=>{
 const src=[{...segments[0],text:'A pass into the box.'},{...segments[1],text:'Blue City score a goal.'}];
 const p={...model,headline:'Blue City score',text:'Blue City score a goal.',evidence:[{ref:'2',quote:src[1].text}],notes:[],revises:''};
 assert.equal((await run(p,src)).text,p.text);
});

test('nonadjacent source excerpts cannot combine into an attributed delivery',async()=>{
 const src=[{id:'a',revision:0,startMs:0,endMs:900,text:'Green United send'}, {id:'b',revision:0,startMs:1000,endMs:1900,text:'Blue City have won possession.'},{id:'c',revision:0,startMs:2000,endMs:3000,text:'a pass into the box.'}];
 const p={...model,headline:'A delivery',text:'Green United send a pass into the box.',evidence:[{ref:'1',quote:src[0].text},{ref:'3',quote:src[2].text}]};
 await assert.rejects(run(p,src,[3]),{code:'COMMENTARY_POLICY'});
});
test('a complete fresh save is quoted with its original article',async()=>{
 const src=[segments[0],{...segments[1],text:'The goalkeeper makes a save.'}];
 const p={...model,evidence:[{ref:'1',quote:src[0].text},{ref:'2',quote:src[1].text}]};
 const result=await run(p,src);assert.equal(result.kind,'quote');assert.equal(result.text,src[1].text);assert.deepEqual(result.evidence,[{id:'b',revision:0,quote:src[1].text}]);
});
test('the actual fresh two-excerpt input falls back to the complete save regardless of model citation',async()=>{
 const src=[segments[0],{...segments[1],text:'The goalkeeper makes a save.'}];
 const evidence=[{ref:'1',quote:src[0].text},{ref:'2',quote:src[1].text}];
 const r=await run({...model,evidence},src,[1,2]);
 assert.equal(r.kind,'quote');assert.equal(r.headline,'A save');assert.equal(r.text,src[1].text);
 assert.deepEqual(r.evidence,[{id:'b',revision:0,quote:src[1].text}]);assert.deepEqual(r.notes,[]);assert.equal(r.revises,undefined);
 await assert.rejects(run({...model,evidence:[evidence[0]]},src,[1,2]),{code:'COMMENTARY_POLICY'},'an uncited save is not substituted for an unsupported action');
});
test('genuine fresh correction takes precedence over delivery fallback',async()=>{
 const src=[segments[0],{...segments[1],text:'Correction: it was a corner, not a goal.'}];
 const p={...model,kind:'correction',headline:'Decision changed',text:'The decision is corrected.',evidence:[{ref:'2',quote:src[1].text}]};
 const r=await run(p,src,[1,2]);assert.equal(r.kind,'correction');assert.equal(r.headline,'Correction');assert.equal(r.text,src[1].text);
 assert.deepEqual(r.evidence,[{id:'b',revision:0,quote:src[1].text}]);
});

test('invented byline and wrong-side save fall back to complete fresh source, without stripping ordinary negation',async()=>{
 const src=[{id:'a',revision:0,startMs:0,endMs:1000,text:'The shot is saved by the Spanish goalkeeper. England have made a great start.'}];
 const base={...model,headline:'A chance',evidence:[{ref:'1',quote:src[0].text}]};
 for(const text of ["England's fine save follows a great start.",'The ball is pulled back from the byline before the save.']) {
  const result=await run({...base,text},src,[1]);assert.equal(result.text,src[0].text);assert.equal(result.kind,'quote');assert.equal(result.headline,'From the commentary');assert.deepEqual(result.notes,[]);
 }
 const supported=[{...src[0],text:'The ball is pulled back from the byline before the goalkeeper saves.'}];
 const post={...base,text:'The ball is pulled back from the byline before the goalkeeper saves.',evidence:[{ref:'1',quote:supported[0].text}]};
 assert.equal((await run(post,supported,[1])).text,post.text);
 const neg=[{...src[0],text:'The ball does not reach the goalkeeper.'}];
 const negPost={...base,text:'The ball does not reach the goalkeeper.',evidence:[{ref:'1',quote:neg[0].text}]};
 assert.equal((await run(negPost,neg,[1])).text,negPost.text);
});

test('field position and direction require cited support but normal paraphrases remain',async()=>{
 const src=[{id:'a',revision:0,startMs:0,endMs:1000,text:'The ball runs out of play. Fenwick take the throw-in at the touchline.'}];
 const base={...model,headline:'Throw-in for Fenwick',text:'Fenwick take the throw-in.',evidence:[{ref:'1',quote:src[0].text}]};
 for(const patch of [{text:'Fenwick take a throw-in deep.'},{text:'A cross is deflected behind.'}]){
  const result=await run({...base,...patch},src,[1]);assert.equal(result.kind,'quote');assert.equal(result.text,src[0].text);assert.equal(result.headline,'From the commentary');
 }
 const safe={...base,headline:'Throw down the line',text:'The ball goes out and Fenwick take the throw-in.'};
 const corrected=await run(safe,src,[1]);assert.equal(corrected.headline,'From the commentary');assert.equal(corrected.text,safe.text);
 assert.equal((await run({...base,text:'The ball goes out and Fenwick take the throw-in.'},src,[1])).text,'The ball goes out and Fenwick take the throw-in.');
 const supported=[{...src[0],text:'The cross is deflected behind. Fenwick take the throw-in deep.'}];
 const proper={...base,text:'The cross goes behind. Fenwick take a throw-in deep.',evidence:[{ref:'1',quote:supported[0].text}]};
 assert.equal((await run(proper,supported,[1])).text,supported[0].text,'separate source events stay in source order');
 const negative=[{...src[0],text:'The ball did not go behind. Fenwick take a throw-in.'}];
 await assert.rejects(run({...base,text:'The ball goes behind.',evidence:[{ref:'1',quote:negative[0].text}]},[{...negative[0],text:'The ball did not go behind. Fenwick take a throw-in. '+ 'Extra words. '.repeat(9)}],[1]),{code:'COMMENTARY_POLICY'});
 const fragment=[{...src[0],text:'But the ball runs out of play.'}];
 await assert.rejects(run({...base,text:'The cross is deflected behind.',evidence:[{ref:'1',quote:fragment[0].text}]},fragment,[1]),{code:'COMMENTARY_POLICY'});
});
test('a team keeper qualifier needs support even when only the headline asserts it',async()=>{
 const src=[{id:'a',revision:0,startMs:0,endMs:1000,text:'The Spanish goalkeeper makes the save. England make a great start.'}];
 const base={...model,headline:"England's keeper",text:'A save is made.',evidence:[{ref:'1',quote:src[0].text}]};
 const result=await run(base,src,[1]);assert.equal(result.text,base.text);assert.equal(result.headline,'From the commentary');
 const supported=[{...src[0],text:"England's goalkeeper makes the save."}];
 const post={...base,evidence:[{ref:'1',quote:supported[0].text}]};
 assert.equal((await run(post,supported,[1])).headline,'From the commentary','headline paraphrases use the neutral label');
});

test('a ball is not upgraded into a shot and a cited save wins the fallback',async()=>{
 const src=[{id:'a',revision:0,startMs:0,endMs:1000,text:'It is not a goal. The ball rolls past the far post and over the line for a goal kick.'},{id:'b',revision:0,startMs:1000,endMs:2000,text:'The goalkeeper waves the defenders up the pitch.'}];
 const post={...model,headline:'Shot past the post',text:'The shot rolls past the far post for a goal kick.',evidence:[{ref:'1',quote:src[0].text}]};
 const r=await run(post,src,[1,2]);assert.notEqual(r.text,post.text);assert.equal(r.kind,'quote');
 const saves=[{...src[0],text:'That is a fine save by the Fenwick goalkeeper.'},{...src[1],text:'The away team now have a corner.'}];
 const savePost={...model,headline:'A fine save',text:'The shot is saved.',evidence:[{ref:'1',quote:saves[0].text},{ref:'2',quote:saves[1].text}]};
 const result=await run(savePost,saves,[1,2]);assert.equal(result.text,saves[0].text);assert.equal(result.evidence[0].id,'a');
});

test('gist cannot add the referee view or certainty without cited support',async()=>{
 const clean='The referee points to the spot and awards a penalty.';
 for(const phrase of ['The referee had a clear view and awards a penalty.','The referee awards a penalty without hesitation.']){
  assert(hasUnsupportedRefereeDetail(phrase,[clean]));assert(hasUnsupportedFootballDetails(phrase,[clean]));
  const sources=[{id:'a',revision:0,startMs:0,endMs:2000,text:clean},{id:'b',revision:0,startMs:3000,endMs:5000,text:'The players gather around the referee.'}];
  const output={kind:'key-moment',headline:'Penalty awarded',text:phrase,significance:3,evidence:[{ref:'1',quote:clean}],notes:[],revises:'',explain:''};
  const writer=createDeepseekCommentary({apiKey:'test',standard:'gist',entailmentCheck:async()=>({supported:true}),fetchImpl:async()=>response(output)});
  const post=await writer({purpose:'editor',transcripts:sources,freshRefs:[1,2]});assert(!/clear view|without hesitation/i.test(post.text));assert.equal(post.text,clean);
 }
 assert(hasUnsupportedRefereeDetail('The referee had a clear view.', ['The referee did not have a clear view.']));
 const explicit='The referee had a clear view and awarded a penalty without hesitation.';assert.equal(hasUnsupportedRefereeDetail(explicit,[explicit]),false);
 const writer=createDeepseekCommentary({apiKey:'test',standard:'gist',entailmentCheck:async()=>({supported:true}),fetchImpl:async()=>response({kind:'key-moment',headline:'Penalty awarded',text:explicit,significance:3,evidence:[{ref:'1',quote:explicit}]})});
 const post=await writer({purpose:'editor',transcripts:[{id:'a',revision:0,startMs:0,endMs:2000,text:explicit}],freshRefs:[1]});assert.equal(post.text,explicit);
});

test('first-touch claims require cited touch, attribution and debut evidence in gist mode',async()=>{
 const generate=async(source,text,headline='Early play',quote=source)=>{
  const output={kind:'update',headline,text,significance:1,evidence:[{ref:'1',quote}],notes:[],revises:'',explain:''};
  const writer=createDeepseekCommentary({apiKey:'test',standard:'gist',entailmentCheck:async()=>({supported:true}),fetchImpl:async()=>response(output)});
  return writer({purpose:'editor',transcripts:[{id:'a',revision:0,startMs:0,endMs:2000,text:source}],freshRefs:[1]});
 };
 for(const [source,text] of [
  ['They are starting quickly here with Zelmik.','Zelmik has his first touch of the ball.'],
  ['Zelmik has a touch of the ball.','Zelmik has his first touch of the ball.'],
  ['Zelmik has his first touch of the ball.','Zelmik has his first touch on his debut.'],
  ['Zelmik may have had his first touch.','Zelmik has his first touch.'],
  ['Zelmik has his first touch of the ball.','Orven has his first touch of the ball.'],
  ['Orven passes to Zelmik for his first touch.','Orven has his first touch.'],
  ['Orven passes to Zelmik for his first touch.','Zelmik has his first touch.'],
  ['Orven takes his first touch. Zelmik makes his debut.','Orven takes his first touch on his debut.'],
  ['Zelmik did not have his first touch.','Zelmik had his first touch.'],
 ]) await assert.rejects(generate(source,text),{code:'COMMENTARY_POLICY'});
 await assert.rejects(generate('They are starting quickly with Zelmik.','The side start quickly.','Zelmik’s first touch'),{code:'COMMENTARY_POLICY'});
 await assert.rejects(generate('Zelmik has his first touch. He moves forward.','Zelmik has his first touch.','Early play','He moves forward.'),{code:'COMMENTARY_POLICY'});
 await assert.rejects(generate('Zelmik did not have his first touch.','Zelmik had his first touch.','Early play','his first touch.'),{code:'COMMENTARY_POLICY'});
 await assert.rejects(generate('Zelmik did not touch the ball. Zelmik has his first touch.','Zelmik has his first touch.','Early play','Zelmik has his first touch.'),{code:'COMMENTARY_POLICY'});
 for(const source of [
  'Zelmik takes his first touch of the ball.',
  'Zelmik takes his first touch on his debut.',
  'Orven passes to Zelmik for his first touch.',
  'Zelmik touches the ball for the first time.',
  'Zelmik has his first ever touch.',
  'Zelmik has his first touch, but not his last.',
 ]) assert.equal((await generate(source,source)).text,source);

});

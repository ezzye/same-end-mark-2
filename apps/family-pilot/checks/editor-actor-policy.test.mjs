import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hasUnsupportedActorClaim} from '../editor-actor-policy.mjs';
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
const run=(output,transcripts=segments,freshRefs=[2])=>createDeepseekCommentary({apiKey:'test',fetchImpl:async()=>response(output)})({purpose:'editor',transcripts,freshRefs,context:{brief:'',story:[{id:'p1',kind:'update',headline:'Earlier',text:'An earlier post.'}]}});
test('unsupported actor uses exact fresh cited words and removes model extras',async()=>{
 const r=await run(model);assert.deepEqual(r,{kind:'update',headline:'From the commentary',significance:1,text:'The goalkeeper makes the save.',evidence:[{id:'a',revision:0,quote:segments[0].text},{id:'b',revision:0,quote:segments[1].text}],model:'deepseek-flash',usage:{},notes:[]});
 const headlineOnly={...model,text:'The goalkeeper makes the save.'};assert.equal((await run(headlineOnly)).text,'The goalkeeper makes the save.');
 for(const text of ['Green United send the ball into the area.','A pass from Green United reaches the box.',"United’s ball into the box is saved.",'They feed it through.']) assert.equal((await run({...model,headline:'A delivery',text})).text,'The goalkeeper makes the save.');
 const split=[{...segments[0],text:'Green United attack, a pass'}, {...segments[1],text:'into the box. The goalkeeper makes the save.'}];
 const splitPost={...model,headline:'A delivery',text:'They feed it through.',evidence:[{ref:'1',quote:split[0].text},{ref:'2',quote:split[1].text}]};
 await assert.rejects(run(splitPost,split),{code:'COMMENTARY_POLICY'});
 const explicit=[{...segments[0],text:'Green United work a pass into the box.'},segments[1]];
 const p={...model,evidence:[{ref:'1',quote:explicit[0].text},{ref:'2',quote:explicit[1].text}]};assert.equal((await run(p,explicit)).text,p.text);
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
 for(const evidence of [[{ref:'1',quote:src[0].text},{ref:'2',quote:src[1].text}],[{ref:'1',quote:src[0].text}]]) {
  const r=await run({...model,evidence},src,[1,2]);
  assert.equal(r.kind,'quote');assert.equal(r.headline,'From the commentary');assert.equal(r.text,src[1].text);
  assert.deepEqual(r.evidence,[{id:'b',revision:0,quote:src[1].text}]);assert.deepEqual(r.notes,[]);assert.equal(r.revises,undefined);
 }
});
test('genuine fresh correction takes precedence over delivery fallback',async()=>{
 const src=[segments[0],{...segments[1],text:'Correction: it was a corner, not a goal.'}];
 const p={...model,kind:'correction',headline:'Decision changed',text:'The decision is corrected.',evidence:[{ref:'2',quote:src[1].text}]};
 const r=await run(p,src,[1,2]);assert.equal(r.kind,'correction');assert.equal(r.headline,'Correction');assert.equal(r.text,src[1].text);
 assert.deepEqual(r.evidence,[{id:'b',revision:0,quote:src[1].text}]);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const b=await build({stdin:{contents:"export * from './src/commentary-window';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {latestCommentaryWindow,commentaryWindowCurrent}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
const entry=(text,startMs,endMs)=>({text,startMs,endMs});
const next=entry('A new passage begins.',70191,77191);

test('explicit endings form a conservative boundary before later nonoverlapping speech',()=>{
 for(const text of ['This ends our fictional match.','That concludes the match.','The match has ended.','The game has finished.','THE GAME IS OVER!','The final whistle has gone.','Full-time.']){
  const prior=entry(text,60191,64191);
  assert.deepEqual(latestCommentaryWindow([next,prior]),[next],text);
  assert.equal(commentaryWindowCurrent([prior],[next]),false,text);
 }
});

test('negated or speculative endings do not establish a scheduling boundary',()=>{
 for(const text of ['A goal would end the match.','The match has not ended.','The game has never finished.','There is no final whistle yet.','It is not full time.','If the final whistle goes, they win.','This could end our match.','This would conclude the game.']){
  const prior=entry(text,60191,64191);
  assert.deepEqual(latestCommentaryWindow([prior,next]),[prior,next],text);
  assert.equal(commentaryWindowCurrent([prior],[next]),true,text);
 }
});

test('gaps, overlap and ordinary recap have distinct window policies',()=>{
 const ending=entry('This ends our fictional match.',1000,5000);
 const overlap=entry('The closing passage overlaps.',4500,6500);
 assert.deepEqual(latestCommentaryWindow([ending,overlap]),[ending,overlap]);
 assert.equal(commentaryWindowCurrent([ending],[overlap]),true);
 const ordinary=entry('The team are discussing the chance.',1000,5000);
 const boundary=entry('The next passage starts.',13000,14000),gap=entry('The next passage starts.',13001,14000);
 assert.deepEqual(latestCommentaryWindow([ordinary,boundary]),[ordinary,boundary]);
 assert.deepEqual(latestCommentaryWindow([ordinary,gap]),[gap]);
 assert.equal(commentaryWindowCurrent([ordinary],[gap]),false);
 const ongoing=entry('The ball is in midfield.',60191,64191);
 const recap=entry('Earlier they won a cup match.',70191,74191);
 assert.deepEqual(latestCommentaryWindow([ongoing,recap]),[ongoing,recap]);
 assert.equal(commentaryWindowCurrent([],[]),false);
});

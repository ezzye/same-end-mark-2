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
 const boundary=entry('The next passage starts.',24000,26000),gap=entry('The next passage starts.',30001,31000);
 assert.deepEqual(latestCommentaryWindow([ordinary,boundary]),[ordinary,boundary]);
 assert.deepEqual(latestCommentaryWindow([ordinary,gap]),[gap]);
 assert.equal(commentaryWindowCurrent([ordinary],[gap]),false);
 const ongoing=entry('The ball is in midfield.',60191,64191);
 const recap=entry('Earlier they won a cup match.',70191,74191);
 assert.deepEqual(latestCommentaryWindow([ongoing,recap]),[ongoing,recap]);
 assert.equal(commentaryWindowCurrent([],[]),false);
});

test('small timing variation and short pauses do not erase context inside the total window',()=>{
 const previous=entry('The ball is sent out to the left.',180559,182519);
 for(const offset of [-500,-40,0,40,500,2000]){
  const next=entry('(unclear name crosses towards the near post)',190559+offset,197559+offset);
  assert.deepEqual(latestCommentaryWindow([previous,next]),[previous,next]);
  assert.equal(commentaryWindowCurrent([previous],[next]),true);
 }
 const beyondWindow=entry('A later independent passage.',205559,206559);
 assert.deepEqual(latestCommentaryWindow([previous,beyondWindow]),[beyondWindow]);
});

test('actual maximum minus minimum source time never exceeds 25 seconds, including overlaps',()=>{
 const long=entry('One indivisible long frame.',0,25001);
 assert.deepEqual(latestCommentaryWindow([long]),[]);
 const overlap=entry('An earlier frame extends over the next.',0,26000),latest=entry('Newer.',10000,12000);
 assert.deepEqual(latestCommentaryWindow([overlap,latest]),[latest]);
 const fits=entry('A long but valid overlap.',0,25000);
 assert.deepEqual(latestCommentaryWindow([fits,latest]),[fits,latest]);
});

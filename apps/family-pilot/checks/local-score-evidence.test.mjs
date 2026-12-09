import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const b=await build({stdin:{contents:"export * from './src/local-score-evidence.ts';export * from './src/score-line.ts'",resolveDir:process.cwd(),loader:'ts'},bundle:true,format:'esm',platform:'node',write:false});
const {createLocalScoreEvidence,scoreSampleForEvent}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
const source={},scope={roomId:'room',sourceKey:'key',session:1,source,startedAt:10000};
const entry={type:'automatic-transcript',version:'semk2-transcript/1',roomId:'room',sourceKey:'key',id:'entry',revision:0,text:'A shot.',startMs:20000,endMs:25000,signature:'signed'};
test('local transcriber binds signed evidence without a recorder position and serves delayed output',()=>{
 const r=createLocalScoreEvidence();r.begin(scope);assert(r.record(scope,entry));const positions=r.positions(scope,[entry]);assert(positions);
 const reading={sampleMonoMs:33000,atMs:1000,confirmed:true,score:{home:'HAL',homeGoals:1,away:'MAR',awayGoals:0}};
 assert.equal(scoreSampleForEvent([reading],121000,scope.startedAt,'source',positions),reading);
 assert.equal(scoreSampleForEvent([{...reading,sampleMonoMs:9000}],121000,scope.startedAt,'source',positions),undefined,'frame predating source is excluded');
});
test('foreign, revised, forged or old-room evidence never inherits timing',()=>{
 const r=createLocalScoreEvidence();r.begin(scope);assert(r.record(scope,entry));
 for(const bad of [{...scope,roomId:'next'}, {...scope,sourceKey:'other'}, {...scope,session:2}, {...scope,source:{}},{...scope,startedAt:10001}]){assert.equal(r.positions(bad,[entry]),undefined);assert.equal(r.record(bad,entry),false)}
 for(const bad of [{...entry,revision:1},{...entry,text:'Different.'},{...entry,signature:'other'},{...entry,id:'different'},{...entry,roomId:'next'}])assert.equal(r.positions(scope,[bad]),undefined);
 r.begin({...scope,session:2});assert.equal(r.positions({...scope,session:2},[entry]),undefined,'room renewal clears old evidence');r.clear();assert.equal(r.positions(scope,[entry]),undefined);
});
test('registry bounds retention and demands every cited member',()=>{
 const r=createLocalScoreEvidence();r.begin(scope);for(let n=0;n<201;n++)assert(r.record(scope,{...entry,id:String(n)}));assert.equal(r.positions(scope,[{...entry,id:'0'}]),undefined);assert(r.positions(scope,[{...entry,id:'200'}]));assert.equal(r.positions(scope,[{...entry,id:'200'},entry]),undefined);
});

test('a programme declaration clears earlier evidence while the current capture can still record',()=>{
 const r=createLocalScoreEvidence();r.begin(scope);
 assert(r.record(scope,entry));r.clearIntervals();
 assert.equal(r.positions(scope,[entry]),undefined);
 const next={...entry,id:'after-declaration'};
 assert(r.record(scope,next));assert(r.positions(scope,[next]));
 r.clear();assert.equal(r.record(scope,next),false);
});

import test from 'node:test';import assert from 'node:assert/strict';import {tokens,alignment,scoreComplete,lexicalChecks,validCoverage} from './scripted-asr-metrics.mjs';
test('case, punctuation and unicode normalization are explicit',()=>{assert.deepEqual(tokens('ÉCUADOR—one, nil! 2022'),['ecuador'.replace('e','é'),'one','nil','2022']);assert.deepEqual(tokens('ONE-nil'),['one','nil'])});
test('alignment counts substitutions, deletions, insertions and repeated words',()=>{for(const [a,b,want] of [['a b','a c',[1,0,0]],['a b','a',[0,1,0]],['a','a b',[0,0,1]],['goal goal','goal',[0,1,0]]]){const x=alignment(a,b);assert.deepEqual([x.substitutions,x.deletions,x.insertions],want);assert.equal(x.referenceWords,2===a.split(' ').length?2:1)}});
test('empty reference has null rate and deterministic insertions',()=>{const x=alignment('','one one');assert.equal(x.wer,null);assert.equal(x.insertions,2);assert.deepEqual(x.edits.map(e=>e.kind),['insertion','insertion'])});
test('ties are deterministic',()=>{const a=alignment('a b','b a'),b=alignment('a b','b a');assert.deepEqual(a,b);assert.equal(a.substitutions,2)});
test('oversized and malformed inputs fail closed',()=>{assert.throws(()=>alignment('x '.repeat(1801),'x'));assert.throws(()=>alignment('x '.repeat(1000),'x '.repeat(1000)));assert.throws(()=>tokens(null))});
test('incomplete coverage never yields a score',()=>{const windows=Array.from({length:9},(_,index)=>({index,status:'complete',omittedSegments:0,segments:[{text:'x'}]}));assert(scoreComplete('x '.repeat(9),windows,true));assert.equal(scoreComplete('x',windows,false),null);assert.equal(scoreComplete('x',windows.slice(1),true),null);assert.equal(scoreComplete('x',windows.map((w,i)=>i===3?{...w,omittedSegments:1}:w),true),null)});
test('lexical flags do not infer absent or synonymous words',()=>{const x=lexicalChecks('Enner Valencia; Ecuador one nil. No new goal; replay.');assert(x.ennerValencia&&x.oneNil&&x.noNewGoal&&x.replay);assert.equal(x.qatar,false);assert.equal(x.notSecondGoal,false)});

test('exact decoded sample coverage and segment timings are required',()=>{
 const decoded={sampleRate:16000,channels:1,totalSamples:1440000,targetSamples:1440000,trimSamples:0,paddingSamples:0};
 const windows=Array.from({length:9},(_,index)=>({index,startSample:index*160000,endSample:(index+1)*160000,status:'complete',omittedSegments:0,adjustedSegments:0,segments:[{text:'x',startMs:0,endMs:500}]}));
 assert(validCoverage(decoded,windows));
 assert.equal(validCoverage({...decoded,totalSamples:1440001,trimSamples:1},windows),false);
 assert.equal(validCoverage({...decoded,totalSamples:1439999,paddingSamples:1},windows),false);
 assert.equal(validCoverage(decoded,windows.slice(1)),false);
 for(const segment of [{text:'x',startMs:2,endMs:2},{text:'x',startMs:0,endMs:10001},{text:'x',endMs:2}])assert.equal(validCoverage(decoded,windows.map((w,i)=>i===2?{...w,segments:[segment]}:w)),false);
});

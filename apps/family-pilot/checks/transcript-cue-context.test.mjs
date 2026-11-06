import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({stdin:{contents:"export {createTranscriptCueContext} from './src/transcript-cue-context';export {createAdjacentScoreCue} from './src/adjacent-score-cue';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createTranscriptCueContext,createAdjacentScoreCue}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
const window=(startMs,continuity=0,omittedSegments=0)=>({continuity,startMs,endMs:startMs+10000,omittedSegments});
test('continuous windows and multiple segments within one window preserve pairing',()=>{
 const scope=createTranscriptCueContext();assert.deepEqual(scope.observe(window(0)),{reset:true,usable:true});assert.deepEqual(scope.observe(window(0)),{reset:false,usable:true});assert.deepEqual(scope.observe(window(10000)),{reset:false,usable:true});
});
test('late old result cannot bridge a known small PCM gap, while continuous control still joins',()=>{
 for(const gap of [false,true]){
  const scope=createTranscriptCueContext(),adjacent=createAdjacentScoreCue();let selected=0;
  const emit=(entry,evidence)=>{const state=scope.observe(evidence);if(state.reset)adjacent.reset();if(state.usable&&adjacent.observe(entry,21000,false))selected++};
  scope.reset();adjacent.reset(); // Gap warning happened before the old result arrived.
  emit({id:'old',startMs:9000,endMs:10000,text:'Green now lead blue.'},window(0));
  emit({id:'new',startMs:10000+(gap?144:0),endMs:11000+(gap?144:0),text:'city by two goals to one.'},window(10000+(gap?144:0),gap?1:0));
  assert.equal(selected,gap?0:1);
 }
});
test('superseded whole windows clear pairing without inventing a PCM continuity change',()=>{
 const scope=createTranscriptCueContext();scope.observe(window(0));assert.deepEqual(scope.observe(window(20000)),{reset:true,usable:true});
});
test('unknown omission position prevents pairing for the whole batch and the following boundary',()=>{
 const scope=createTranscriptCueContext();scope.observe(window(0));
 for(let i=0;i<3;i++)assert.deepEqual(scope.observe(window(10000,0,1)),{reset:true,usable:false});
 assert.deepEqual(scope.observe(window(20000)),{reset:true,usable:true});assert.deepEqual(scope.observe(window(30000)),{reset:false,usable:true});
});
test('unknown, invalid, reversed and overlapping evidence fails closed for cues',()=>{
 for(const invalid of [undefined,{},window(-1),window(0,-1),window(0,0,65),{...window(0),endMs:10001}]){const scope=createTranscriptCueContext();scope.observe(window(0));assert.deepEqual(scope.observe(invalid),{reset:true,usable:false});assert.deepEqual(scope.observe(window(10000)),{reset:true,usable:true})}
 const scope=createTranscriptCueContext();scope.observe(window(10000));assert.deepEqual(scope.observe(window(0,1)),{reset:true,usable:false});scope.observe(window(10000));assert.deepEqual(scope.observe(window(15000)),{reset:true,usable:false});
});
test('retained window evidence is copied and reset allows an independent new source',()=>{
 const scope=createTranscriptCueContext(),value=window(0);scope.observe(value);value.endMs=500;assert.deepEqual(scope.observe(window(10000)),{reset:false,usable:true});scope.reset();assert.deepEqual(scope.observe(window(0)),{reset:true,usable:true});
});
test('whole concerned window resets cue context for every segment',()=>{const c=createTranscriptCueContext(),good={continuity:0,startMs:0,endMs:10000,omittedSegments:0},review={...good,startMs:10000,endMs:20000,concern:'repetitive-speech'};assert.equal(c.observe(good).usable,true);assert.deepEqual(c.observe(review),{reset:true,usable:false});assert.deepEqual(c.observe(review),{reset:true,usable:false});assert.deepEqual(c.observe({...good,startMs:20000,endMs:30000}),{reset:true,usable:true})});

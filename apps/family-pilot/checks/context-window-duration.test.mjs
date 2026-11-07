import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({entryPoints:['src/clip-window-plan.ts'],bundle:true,format:'esm',platform:'node',write:false});
const {planContextWindow}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const clock={sourceMonoMs:1000,originEarliestMonoMs:1000,originLatestMonoMs:1000};
function inputs(start=0,end=60000,size=32){
 const base={track:'muxed',mime:'video/mp4',codecConfigId:'same-recording'};
 return [{...base,kind:'init',sequence:0,mediaStartMs:0,durationMs:0,bytes:new Uint8Array(10)},
  ...Array.from({length:(end-start)/2000},(_,i)=>({...base,kind:'media',sequence:start/2000+i+1,mediaStartMs:start+i*2000,durationMs:2000,bytes:new Uint8Array(size)}))];
}
const span=plan=>plan.objects.at(-1).mediaStartMs+plan.objects.at(-1).durationMs-plan.objects[1].mediaStartMs;

test('a short clear action receives substantial continuous context on both sides when retained',()=>{
 const objects=inputs(),plan=planContextWindow(objects,{startMs:20000,endMs:26000},clock);
 assert.equal(plan.state,'ready');assert.equal(plan.coverage,'complete');assert(span(plan)>30000&&span(plan)<=39000);
 assert(plan.cueMediaStartMs-plan.objects[1].mediaStartMs>=14000);assert(plan.objects.at(-1).mediaStartMs+2000-plan.cueMediaEndMs>=14000);
 assert.equal(objects.length,31);
});

test('early capture has longer available follow-through without inventing missing lead-in',()=>{
 const plan=planContextWindow(inputs(),{startMs:10200,endMs:16000},{...clock,originLatestMonoMs:3200});
 assert.equal(plan.state,'ready');assert.equal(plan.coverage,'partial');assert(plan.requestedStartMs<0);assert.equal(plan.objects[1].mediaStartMs,0);
 assert(span(plan)>30000&&span(plan)<=39000);
});

test('long speech and uncertain clocks remain bounded and marked partial when both sides cannot fit',()=>{
 const plan=planContextWindow(inputs(),{startMs:15000,endMs:35000},{...clock,originLatestMonoMs:3000});
 assert.equal(plan.state,'ready');assert.equal(plan.coverage,'partial');assert(span(plan)<=39000);
 assert(plan.objects[1].mediaStartMs<=plan.cueMediaStartMs);assert(plan.objects.at(-1).mediaStartMs+2000>=plan.cueMediaEndMs);
});

test('real retained byte sizes can shorten context without a false complete label',()=>{
 const objects=inputs(0,60000,180000),plan=planContextWindow(objects,{startMs:20000,endMs:26000},clock);
 assert.equal(plan.state,'ready');assert.equal(plan.coverage,'partial');assert(plan.objects.reduce((n,o)=>n+o.bytes.byteLength,0)<=3*1024*1024);assert(span(plan)<36000);
 assert(plan.objects[1].mediaStartMs<=plan.cueMediaStartMs);assert(plan.objects.at(-1).mediaStartMs+2000>=plan.cueMediaEndMs);
});

test('post-context waits for actual fragments and deadline fallback cannot claim absent footage',()=>{
 const cue={startMs:20000,endMs:26000},waiting=planContextWindow(inputs(0,30000),cue,clock);
 assert.equal(waiting.state,'wait');assert(waiting.untilMediaMs>=40000);
 const partial=planContextWindow(inputs(0,30000),cue,clock,true);assert.equal(partial.state,'ready');assert.equal(partial.coverage,'partial');assert.equal(partial.objects.at(-1).mediaStartMs+2000,30000);
});

test('evicted or missing cue core remains unavailable despite a desired longer window',()=>{
 const cue={startMs:10000,endMs:16000};assert.deepEqual(planContextWindow(inputs(20000,60000),cue,clock,true),{state:'unavailable',reason:'missing'});
 const objects=inputs().filter(o=>o.kind==='init'||o.mediaStartMs!==12000);assert.deepEqual(planContextWindow(objects,cue,clock,true),{state:'unavailable',reason:'missing'});
});

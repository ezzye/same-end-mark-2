import test from 'node:test';import assert from 'node:assert/strict';import {prepareCapturedPost} from './prepare-captured-post.mjs';
test('a delayed peer advertisement triggers one Get and waits for a verified playable copy',async()=>{
 let time=0,clicks=0;const state=()=>({getVisible:time>=300&&time<900,getEnabled:time>=450&&time<900,playVisible:time>=1200,playEnabled:time>=1200});
 const result=await prepareCapturedPost({read:async()=>state(),clickGet:async()=>{assert(time>=450);clicks++},wait:async ms=>{time+=ms},now:()=>time,deadlineMs:2000});
 assert.equal(clicks,1);assert.equal(result.requested,true);assert(time>=1200);
});
test('an already verified playable copy does not request another transfer',async()=>{
 let clicks=0;const result=await prepareCapturedPost({read:async()=>({getVisible:false,getEnabled:false,playVisible:true,playEnabled:true}),clickGet:async()=>clicks++,wait:async()=>{},deadlineMs:100});assert.equal(clicks,0);assert.equal(result.requested,false);
});
test('missing holder or failed transfer fails at the bounded deadline without claiming playability',async()=>{
 for(const holder of [false,true]){let time=0,clicks=0;await assert.rejects(prepareCapturedPost({read:async()=>({getVisible:holder,getEnabled:holder,playVisible:false,playEnabled:false}),clickGet:async()=>clicks++,wait:async ms=>{time+=ms},now:()=>time,deadlineMs:600}),error=>{assert.equal(error.preparation.requested,holder);assert.equal(error.preparation.last.playVisible,false);return true});assert.equal(clicks,holder?1:0);assert.equal(time,600)}
});

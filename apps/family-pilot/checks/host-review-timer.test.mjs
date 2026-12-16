import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const {outputFiles} = await build({entryPoints:['src/host-review-timer.ts'],bundle:true,format:'esm',platform:'node',write:false});
const {createHostReviewTimer} = await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));

function fixture(blocked=false){
 let now=0,hosting=false,calls=0,closed=0,starts=0;
 const pulses=[];
 const timer=createHostReviewTimer({
  ms:10_000,needed:()=>hosting,now:()=>now,review:()=>calls++,
  start:(ms,pulse,fail)=>{
   assert.equal(ms,10_000);
   starts++;
   if(blocked)throw Error('Worker unavailable');
   pulses.push({pulse,fail});return ()=>closed++;
  },
 });
 return {timer,pulses,set:(value)=>{hosting=value},at:(ms)=>{now=ms},state:()=>({calls,closed,starts})};
}

test('only an inactive host starts a timer, with one immediate review and no duplicate intervals',()=>{
 const f=fixture();f.timer.sync();f.timer.tick();
 assert.deepEqual(f.state(),{calls:0,closed:0,starts:0});
 f.set(true);f.timer.sync();f.timer.sync();
 assert.deepEqual(f.state(),{calls:1,closed:0,starts:1});
 f.at(4500);f.timer.tick();f.at(10000);f.pulses[0].pulse();
 f.at(10001);f.timer.tick();f.at(10003);f.pulses[0].pulse();
 assert.deepEqual(f.state(),{calls:2,closed:0,starts:1});
});

test('minute-long page timer gaps still have reviews, and no catch-up burst after a stall',()=>{
 const f=fixture();f.set(true);f.timer.sync();
 for(let s=10;s<=60;s+=10){f.at(s*1000);f.pulses[0].pulse()}
 f.timer.tick();assert.equal(f.state().calls,7);
 f.at(180000);f.pulses[0].pulse();f.pulses[0].pulse();f.timer.tick();
 assert.equal(f.state().calls,8);
});

test('leaving, showing the tab and a later hosting session reject queued pulses from the old one',()=>{
 const f=fixture();f.set(true);f.timer.sync();
 f.at(11000);f.set(false);f.pulses[0].pulse();f.timer.sync();
 assert.deepEqual(f.state(),{calls:1,closed:1,starts:1});
 f.set(true);f.timer.sync();f.at(24000);f.pulses[0].pulse();f.pulses[0].fail();
 assert.deepEqual(f.state(),{calls:2,closed:1,starts:2});
 f.timer.stop();f.timer.stop();f.at(45000);f.pulses[1].pulse();
 assert.deepEqual(f.state(),{calls:2,closed:2,starts:2});
});

test('with a blocked or failed worker the page timer still checks and does not try to restart every time',()=>{
 for(const blocked of [true,false]){
  const f=fixture(blocked);f.set(true);f.timer.sync();if(!blocked)f.pulses[0].fail();
  f.at(10020);f.timer.tick();f.at(20020);f.timer.tick();f.timer.sync();
  assert.deepEqual(f.state(),{calls:3,closed:blocked?0:1,starts:1});
 }
});

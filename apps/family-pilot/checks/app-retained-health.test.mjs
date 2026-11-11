import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const out=await build({stdin:{contents:"export {retainedNativeHealth,createRetainedClockHealth,needsRetainedReception,retainedTerminalConsumed} from './src/app-retained-health'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {retainedNativeHealth:health,createRetainedClockHealth,needsRetainedReception,retainedTerminalConsumed}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));
test('only the native range containing the playhead counts as playable buffer',()=>{
 const x={begun:true,positioned:true,phase:'playing',native:{currentTime:10,buffered:[],state:'playing'},paused:false,seeking:false};
 assert.deepEqual(health(x),{bufferSeconds:0,ready:false,stalled:true});
 x.native.buffered=[[0,9],[10,10.2],[12,30]];assert.deepEqual(health(x),{bufferSeconds:.1999999999999993,ready:true,stalled:false});
 x.seeking=true;assert.equal(health(x).stalled,true);x.seeking=false;x.native.state='waiting';assert.equal(health(x).stalled,true);
});

test('a granted native clock that does not advance becomes stalled',()=>{
 let at=0;const clock=createRetainedClockHealth(()=>at);assert.equal(clock.stalled(3,true),false);at=1999;assert.equal(clock.stalled(3,true),false);at=2000;assert.equal(clock.stalled(3,true),true);at=2100;assert.equal(clock.stalled(3.1,true),false);at=5000;assert.equal(clock.stalled(3.1,false),false);
});


test('a queued native end still has healthy audible tail while the clock advances',()=>{
 const x={begun:true,positioned:true,phase:'playing',native:{currentTime:2,buffered:[[0,10]],state:'ending'},paused:false,seeking:false};
 assert.deepEqual(health(x),{bufferSeconds:8,ready:true,stalled:false});
 x.paused=true;assert.equal(health(x).stalled,true);
});

test('audio repair remains a receive priority until the final objects are verified',()=>{
 for(const phase of ['awaiting-head','awaiting-media','history-wait','fetching','capacity-wait','owner-wait'])assert.equal(needsRetainedReception(phase),true,phase);
 for(const phase of ['ended','error','closed'])assert.equal(needsRetainedReception(phase),false,phase);
});

test('terminal sound is consumed only after verified receive and committed audible end',()=>{
 const complete={failed:null,receiver:{phase:'ended',ledger:{cursor:9,receivedEdge:9}},playback:{phase:'ended',native:{state:'ended'}}};assert.equal(retainedTerminalConsumed(complete),true);
 for(const mutate of [s=>s.receiver.phase='history-wait',s=>s.receiver.ledger.cursor=8.99,s=>s.receiver.ledger.cursor=null,s=>s.playback.phase='paused',s=>s.playback.phase='error',s=>s.playback.native.state='playing',s=>s.failed='failure']){const s=structuredClone(complete);mutate(s);assert.equal(retainedTerminalConsumed(s),false)}
 assert.equal(retainedTerminalConsumed(undefined),false);
});

test('a verified saved terminal cursor is distinct from a new native playback completion',()=>{
 const saved={failed:null,restoredTerminal:true,receiver:{phase:'ended',ledger:{cursor:9,receivedEdge:9}},playback:{phase:'waiting',native:null}};
 assert.equal(retainedTerminalConsumed(saved),true);
 assert.equal(saved.playback.native,null,'do not manufacture native playback evidence');
 for(const mutate of [s=>s.restoredTerminal=false,s=>s.receiver.phase='awaiting-head',s=>s.receiver.ledger.cursor=8.9,s=>s.failed='failed']){
  const copy=structuredClone(saved);mutate(copy);assert.equal(retainedTerminalConsumed(copy),false);
 }
});

test('a positioned buffered native seek is not start-ready until it settles',()=>{const x={begun:true,positioned:true,phase:'ready',native:{currentTime:.25,buffered:[[0,2]],state:'ready'},paused:true,seeking:true};assert.equal(health(x).ready,false);x.seeking=false;assert.equal(health(x).ready,true)});

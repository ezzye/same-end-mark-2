import test from 'node:test';
import assert from 'node:assert/strict';
import Wire from 'bittorrent-protocol';
import {build} from 'esbuild';
const out=await build({stdin:{contents:"export {observedPieceRequest} from './src/observed-piece-request'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {observedPieceRequest}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));
test('actual wire choking and closed rejection never records an accepted request',()=>{
 for(const mode of ['choked','closed']){
  const wire=new Wire(),events=[];let error;
  if(mode==='closed'){wire._onFinish();assert.equal(wire._finished,true)}
  observedPieceRequest(wire,0,4,e=>{error=e},stage=>events.push(stage));
  assert(error instanceof Error);assert.equal(wire.requests.length,0);assert.deepEqual(events,['invalid']);wire.destroy();
 }
});
test('actual wire accepted completion and later choke distinguish success from failure',()=>{
 for(const fail of [false,true]){
  const wire=new Wire(),events=[];let result;wire.peerChoking=false;
  observedPieceRequest(wire,2,4,(error,block)=>{result={error,block}},stage=>{events.push(stage);if(stage==='accepted')throw Error('observer')});
  assert.equal(wire.requests.length,1);assert.deepEqual(events,['accepted']);
  if(fail)wire._onChoke();else wire._onPiece(2,0,Buffer.from([1,2,3,4]));
  assert.equal(wire.requests.length,0);assert.equal(!!result.error,fail);
  assert.deepEqual(events,fail?['accepted','invalid','settled']:['accepted','settled']);wire.destroy();
 }
});
test('actual wire cancellation invalidates the observed attempt',()=>{
 const wire=new Wire(),events=[];let error;wire.peerChoking=false;
 observedPieceRequest(wire,3,4,e=>{error=e},stage=>events.push(stage));assert.equal(wire.requests.length,1);
 wire.cancel(3,0,4);assert(error instanceof Error);assert.equal(wire.requests.length,0);
 assert.deepEqual(events,['accepted','invalid','settled']);wire.destroy();
});

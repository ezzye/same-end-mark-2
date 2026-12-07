import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';

const built=await build({entryPoints:['src/clip-picture-rate.ts'],bundle:true,write:false,format:'esm',platform:'node'});
const {createClipPictureRate}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));

test('a pending capture retries a refused target and a new room starts at nominal quality',()=>{
  const rates=createClipPictureRate(400_000),attempts=[];
  let ready=false;
  const first={setVideoBitrate(bits){attempts.push(bits);return ready;}};
  assert.equal(rates.set(150_000),false);
  rates.add(first);
  ready=true;
  assert.equal(rates.sync(first),true);
  assert.equal(rates.sync(first),true);
  assert.deepEqual(attempts,[150_000,150_000]);
  rates.remove(first);
  rates.reset();
  rates.add({setVideoBitrate(){assert.fail('a new room should retain nominal quality');}});
  assert.equal(rates.sync(first),false);
});

test('each overlapping capture must accept the target and an accepted encoder is left alone on retry',()=>{
  const rates=createClipPictureRate(400_000),first=[],second=[];
  rates.add({setVideoBitrate(bits){first.push(bits);return true;}});
  rates.add({setVideoBitrate(bits){second.push(bits);return second.length>1;}});
  assert.equal(rates.set(220_000),false);
  assert.equal(rates.set(220_000),true);
  rates.reset();
  assert.deepEqual(first,[220_000,400_000]);
  assert.deepEqual(second,[220_000,220_000,400_000]);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const result=await build({stdin:{contents:`export {classifyPictureEnding} from './src/source-ending'; export {CaptureEndedError} from './src/capture-lifetime';`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {classifyPictureEnding,classifyPictureEnding:classify,CaptureEndedError}=await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`);
test('capture end does not mask independent finalize or timing failures',()=>{
  const capture=new CaptureEndedError('video');
  assert.equal(classify({state:'cancelled'},capture,capture),'cancelled');
  assert.equal(classify({state:'cancelled'},undefined,capture),'cancelled');
  assert.equal(classify({state:'finished'},undefined,capture),'finished');
  assert.equal(classify({state:'failed',detail:'failure'},capture,capture),'failed');
  assert.equal(classify({state:'cancelled'},Error('finalize failed'),capture),'failed');
  assert.equal(classify({state:'finished'},Error('finalize failed'),capture),'failed');
  assert.equal(classify({state:'cancelled'},undefined,undefined),'failed');
  assert.equal(classifyPictureEnding(undefined,undefined,capture),'failed');
});

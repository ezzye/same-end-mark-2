import assert from 'node:assert/strict';
import {build} from 'esbuild';
const b=await build({entryPoints:['checks/fixtures/experimental-tone-spectrum.ts'],bundle:true,write:false,platform:'node',format:'esm'});
const {toneSpectrum}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
const bins=new Float32Array(256).fill(-100);bins[80]=-58;bins[106]=-31.5;
const wrong=toneSpectrum(bins,80);assert(wrong.targetDb> -60);assert(wrong.marginDb<15);
const right=toneSpectrum(bins,106);assert(right.targetDb> -60);assert(right.marginDb>=15);
assert.throws(()=>toneSpectrum(bins,0),/Invalid/);
console.log('tone specificity detects the observed wrong-frequency false positive');

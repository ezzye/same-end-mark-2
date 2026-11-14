import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['src/speech-boundaries.ts'],bundle:true,format:'esm',platform:'node',write:false});
const {createSpeechBoundaries}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));

test('2048 sample blocks preserve exact ownership across quiet and maximum boundaries',()=>{
 const out=[], c=createSpeechBoundaries(x=>out.push(x));
 const total=400*2048, input=new Float32Array(total);
 // Distinct samples prove output copies every sample once in order, including
 // blocks crossing frames and boundaries. Speech followed by 500 ms silence.
 input.fill(.1,0,48000); input.fill(.2,64000,390000); input.fill(.1,410000);
 for(let i=0;i<total;i+=2048)c.push(input.subarray(i,i+2048),i);
 assert.equal(out[0].reason,'quiet'); assert.equal(out[0].endSample,56000);
 assert(out.some(x=>x.reason==='maximum'));
 let offset=0;
 for(const row of out){assert.equal(row.startSample,offset);assert.equal(row.endSample-row.startSample,row.pcm.length);assert(row.pcm.length<=160000);assert.deepEqual(row.pcm,input.slice(row.startSample,row.endSample));offset=row.endSample}
 assert(offset>0 && offset<=total);c.abort();assert.throws(()=>c.push(new Float32Array(2048),total),/closed/);
});
test('reset discards partial frames and windows and starts at the new absolute offset',()=>{
 const out=[],c=createSpeechBoundaries(x=>out.push(x));c.push(new Float32Array(2048).fill(.1),900);
 assert.throws(()=>c.push(new Float32Array(2048),4000),/discontinuous/);c.reset();
 const start=5001;for(let i=0;i<80;i++)c.push(new Float32Array(2048).fill(.1),start+i*2048);
 assert.equal(out.length,1);assert.equal(out[0].startSample,start);assert.equal(out[0].endSample,start+160000);
 c.abort();
});
test('a throwing sink closes the chunker without accepting later samples',()=>{
 const c=createSpeechBoundaries(()=>{throw Error('backpressure')});
 assert.throws(()=>c.push(new Float32Array(160000).fill(.1),0),/backpressure/);
 assert.throws(()=>c.push(new Float32Array(320),160000),/closed/);
});

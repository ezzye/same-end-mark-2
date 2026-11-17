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
 for(const row of out){assert(row.startSample>=offset);assert(input.slice(offset,row.startSample).every(v=>v===0),'only silence is skipped in this fixture');assert.equal(row.endSample-row.startSample,row.pcm.length);assert(row.pcm.length<=160000);assert.deepEqual(row.pcm,input.slice(row.startSample,row.endSample));offset=row.endSample}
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

test('speech onset rather than preceding silence determines the window, without duplicate samples',()=>{
 for(const lead of [32000,64000,96000,160000]){
  const input=new Float32Array(lead+149000+16000);input.fill(.1,lead,lead+149000);
  const out=[],c=createSpeechBoundaries(w=>out.push(w));for(let i=0;i<input.length;i+=2048)c.push(input.subarray(i,i+2048),i);
  const speech=out.find(w=>w.startSample<=lead&&w.endSample>=lead+149000);assert(speech);assert(speech.startSample>=lead-7040&&speech.startSample<=lead);assert(speech.endSample-speech.startSample<=160000);
  let end=0;for(const w of out){assert(w.startSample>=end);assert(input.slice(end,w.startSample).every(v=>v===0));assert.deepEqual(w.pcm,input.slice(w.startSample,w.endSample));end=w.endSample}c.abort();
 }
});
test('a real half-second pause after minimum duration still cuts and stop discards pending audio',()=>{
 const out=[],c=createSpeechBoundaries(w=>out.push(w)),input=new Float32Array(160000);input.fill(.1,0,48000);input.fill(.1,56000,100000);
 c.push(input,0);assert.equal(out[0].reason,'quiet');assert.equal(out[0].endSample,56000);assert(out.length>=2);for(let i=1;i<out.length;i++)assert(out[i].startSample>=out[i-1].endSample);const n=out.length;c.abort();assert.equal(out.length,n);
});

test('quiet speech remains in the original window without an extra cut',()=>{
 const input=new Float32Array(200000);input.fill(.003,16000,48000);input.fill(.1,64000,120000);const out=[],c=createSpeechBoundaries(w=>out.push(w));
 for(let i=0;i<input.length;i+=2048)c.push(input.subarray(i,i+2048),i);assert.equal(out.length,1);assert.equal(out[0].startSample,0);assert(out[0].endSample>120000);assert(out[0].pcm.some(x=>x>0&&x<.008));
 let end=0;for(const w of out){assert.equal(w.startSample,end);assert.deepEqual(w.pcm,input.slice(w.startSample,w.endSample));end=w.endSample}c.abort();
});
test('onset never emits a prefix shorter than the worker minimum',()=>{
 const input=new Float32Array(180000);input.fill(.003,0,10000);input.fill(.1,15000,100000);const out=[],c=createSpeechBoundaries(w=>out.push(w));c.push(input,0);
 assert(out.length>0);assert(out.every(w=>w.pcm.length>=16000));assert.equal(out[0].startSample,0);assert.deepEqual(out[0].pcm,input.slice(0,out[0].endSample));c.abort();
});

test('attack at maximum preserves the boundary, and reset forgets prior silence',()=>{
 const out=[],c=createSpeechBoundaries(w=>out.push(w)),input=new Float32Array(320000);input.fill(.1,159680,240000);c.push(input,0);
 assert.equal(out[0].reason,'maximum');assert.equal(out[0].endSample,160000);assert(out[0].pcm.at(-1)>.09);assert.equal(out[1].startSample,160000);
 c.reset();const fresh=new Float32Array(160000).fill(.1);c.push(fresh,400001);assert.equal(out.at(-1).startSample,400001);c.abort();
});
test('nonzero quiet background is emitted once without crossing the worker silence floor',()=>{
 const input=new Float32Array(240000).fill(.001);input.fill(.1,64000,180000);
 const out=[],c=createSpeechBoundaries(w=>out.push(w));for(let i=0;i<input.length;i+=2048)c.push(input.subarray(i,i+2048),i);
 assert(out.length>=2);assert.equal(out[0].startSample,0);assert.equal(out[0].endSample,64000-7040);
 assert(Math.sqrt(out[0].pcm.reduce((n,x)=>n+x*x,0)/out[0].pcm.length)<.002);
 let end=0;for(const w of out){assert.equal(w.startSample,end);assert.deepEqual(w.pcm,input.slice(w.startSample,w.endSample));end=w.endSample}assert(out[1].endSample>=180000);c.abort();
});
test('one speech-level frame anywhere in the prefix keeps the original boundary',()=>{
 const input=new Float32Array(180000).fill(.001);input.fill(.003,16000,16320);input.fill(.1,64000,130000);
 const out=[],c=createSpeechBoundaries(w=>out.push(w));c.push(input,0);assert.equal(out[0].startSample,0);assert.equal(out[0].reason,'quiet');assert.deepEqual(out[0].pcm,input.slice(0,out[0].endSample));c.abort();
});

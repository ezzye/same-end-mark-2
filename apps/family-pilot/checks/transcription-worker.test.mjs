import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,webcrypto} from 'node:crypto';
import {runInNewContext} from 'node:vm';
import {build} from 'esbuild';

const normalizeBundle=await build({entryPoints:['src/transcription-segments.ts'],bundle:true,format:'esm',platform:'browser',write:false});
const {normalizeTranscriptionSegments:normalize}=await import('data:text/javascript;base64,'+Buffer.from(normalizeBundle.outputFiles[0].text).toString('base64'));
// Numeric segment bounds captured from the real phase-six quantized model run:
// /private/tmp/same-end-asr-feasibility/phase6-bounds.jsonl
const phaseSix=[[0,1280],[1280,3480],[3480,5200],[5200,7440],[7440,9720],[9720,11120]].map(([startMs,endMs],i)=>({text:'segment '+i,startMs,endMs}));
test('real model overflow is clipped to the captured window while all six segments survive',()=>{
 const out=normalize({segments:phaseSix},10000);
 assert.equal(out.segments.length,6);assert.deepEqual(out.segments[5],{text:'segment 5',startMs:9720,endMs:10000});assert.equal(out.adjustedSegments,1);assert.equal(out.omittedSegments,0);
});
test('mixed finite timing never invents an interval and reports discarded or clipped segments',()=>{
 const segments=[{text:' early ',startMs:-200,endMs:600},{text:'normal',startMs:600,endMs:900},{text:'late',startMs:9900,endMs:13000},{text:'outside',startMs:12000,endMs:14000},{text:'reverse',startMs:400,endMs:200},{text:'zero',startMs:100,endMs:100},{text:' ',startMs:20,endMs:40}];
 const out=normalize({segments},10000);assert.deepEqual(out.segments,[{text:'early',startMs:0,endMs:600},{text:'normal',startMs:600,endMs:900},{text:'late',startMs:9900,endMs:10000}]);assert.equal(out.adjustedSegments,2);assert.equal(out.omittedSegments,4);
});
test('malformed, nonfinite, wrong text and excessive inputs remain errors',()=>{
 for(const value of [null,{}, {segments:Array(65).fill({text:'x',startMs:0,endMs:1})},{segments:[null]},{segments:[{text:'x'.repeat(501),startMs:0,endMs:1}]},{segments:[{text:123,startMs:0,endMs:1}]},{segments:[{text:'x',startMs:'0',endMs:1}]},{segments:[{text:'x',startMs:0,endMs:Infinity}]},{segments:[{text:'x',startMs:NaN,endMs:2}]}])assert.throws(()=>normalize(value,10000),/Invalid transcription/);
 for(const duration of [0,10001,NaN])assert.throws(()=>normalize({segments:[]},duration));
});

test('worker returns clipped genuine bounds and continues with the next audio chunk',async()=>{
 const model=Uint8Array.of(1,2,3,4),hash=createHash('sha256').update(model).digest('hex');
 const built=await build({entryPoints:['src/transcription-worker.ts'],bundle:true,format:'iife',platform:'browser',write:false,plugins:[{name:'small-test-model',setup(b){b.onLoad({filter:/asr-assets\.mjs$/},()=>({contents:`export const ASR_MODEL=${JSON.stringify({bytes:model.length,sha256:hash})};export const ASR_RUNTIME={script:'/engine.js',wasm:'/engine.wasm'};`,loader:'js'}))}}]});
 const messages=[];let call=0;const heap=new ArrayBuffer(1024*1024),module={HEAPU8:new Uint8Array(heap),HEAPF32:new Float32Array(heap),_malloc:()=>8,_free(){},_asr_init:()=>0,_asr_transcribe:()=>0,_asr_result:()=>1,_asr_error:()=>2,_asr_destroy(){},UTF8ToString:()=>JSON.stringify({segments:call++===0?phaseSix:[{text:'next',startMs:0,endMs:1000}]})};
 const scope={ArrayBuffer,Float32Array,Uint8Array,Number,Math,JSON,Error,crypto:webcrypto,performance,importScripts(){},createSameEndAsr:async()=>module,postMessage:m=>messages.push(m)};scope.globalThis=scope;
 runInNewContext(built.outputFiles[0].text,scope);
 const waitFor=async n=>{for(let i=0;i<200&&messages.length<n;i++)await new Promise(r=>setTimeout(r,2));assert.equal(messages.length,n)};
 scope.onmessage({data:{type:'init',model:model.buffer}});await waitFor(1);assert.equal(messages[0].type,'ready');
 scope.onmessage({data:{type:'chunk',id:1,pcm:new Float32Array(160000).buffer}});await waitFor(2);assert.equal(messages[1].type,'result');assert.equal(messages[1].adjustedSegments,1);assert.equal(messages[1].omittedSegments,0);assert.equal(messages[1].segments[5].endMs,10000);
 scope.onmessage({data:{type:'chunk',id:2,pcm:new Float32Array(160000).buffer}});await waitFor(3);assert.equal(messages[2].type,'result');assert.equal(messages[2].id,2);assert.equal(messages[2].segments[0].text,'next');
});

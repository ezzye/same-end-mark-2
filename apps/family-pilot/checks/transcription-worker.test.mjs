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

test('worker clips genuine bounds and applies valid UTF-8 hints to only their audio chunk',async()=>{
 const model=Uint8Array.of(1,2,3,4),hash=createHash('sha256').update(model).digest('hex');
 const built=await build({entryPoints:['src/transcription-worker.ts'],bundle:true,format:'iife',platform:'browser',write:false,plugins:[{name:'small-test-model',setup(b){b.onLoad({filter:/asr-assets\.mjs$/},()=>({contents:`export const ASR_MODEL=${JSON.stringify({bytes:model.length,sha256:hash})};export const ASR_RUNTIME={script:'/engine.js',wasm:'/engine.wasm'};`,loader:'js'}))}}]});
 const messages=[],calls=[],frees=[];
 const heap=new ArrayBuffer(1024*1024),bytes=new Uint8Array(heap);
 const read=pointer=>new TextDecoder().decode(bytes.subarray(pointer,bytes.indexOf(0,pointer)));
 const module={
  HEAPU8:bytes,HEAPF32:new Float32Array(heap),_malloc:count=>count===4||count===640000?8:650000,
  _free:pointer=>frees.push(pointer),_asr_init:()=>0,_asr_result:()=>1,_asr_error:()=>2,_asr_destroy(){},
  _asr_transcribe:()=>{calls.push(null);return 0},
  _asr_transcribe_with_hints:(_pcm,_length,full,compact)=>{calls.push({full:read(full),compact:read(compact)});return 0},
  UTF8ToString:()=>JSON.stringify({segments:calls.length===1?phaseSix:[{text:'next',startMs:0,endMs:1000}],hintTokens:18}),
 };
 const scope={ArrayBuffer,Float32Array,Uint8Array,Number,Math,JSON,Error,TextEncoder,crypto:webcrypto,performance,importScripts(){},createSameEndAsr:async()=>module,postMessage:m=>messages.push(m)};scope.globalThis=scope;
 runInNewContext(built.outputFiles[0].text,scope);
 const waitFor=async n=>{for(let i=0;i<200&&messages.length<n;i++)await new Promise(r=>setTimeout(r,2));assert.equal(messages.length,n)};
 scope.onmessage({data:{type:'init',model:model.buffer}});await waitFor(1);assert.equal(messages[0].type,'ready');
 scope.onmessage({data:{type:'chunk',id:1,pcm:new Float32Array(160000).buffer}});await waitFor(2);assert.equal(messages[1].type,'result');assert.equal(messages[1].adjustedSegments,1);assert.equal(messages[1].omittedSegments,0);assert.equal(messages[1].segments[5].endMs,10000);
 const chunk=(id,hints,amplitude=0.02)=>scope.onmessage({data:{type:'chunk',id,pcm:new Float32Array(160000).fill(amplitude).buffer,hints}});
 chunk(2,['Málaga CF','Brighton & Hove Albion','Vicky Lo\u0301pez','Virgil van Dijk','Lucy Bronze']);await waitFor(3);
 assert.equal(messages[2].type,'result');assert.equal(messages[2].id,2);assert.equal(messages[2].segments[0].text,'next');
 assert.equal(messages[2].hintTokens,18);
 assert.deepEqual(calls[1],{
  full:' Málaga CF, Brighton & Hove Albion, Vicky López, Virgil van Dijk, Lucy Bronze.',
  compact:' Málaga CF, Brighton & Hove Albion, López, van Dijk, Bronze.',
 });
 assert.deepEqual(frees,[8,8,650000,8]);
 for(const [i,hints] of [undefined,[],['A\u0000B'],['A\nB'],[42],['A'.repeat(81)],Array(63).fill('A')].entries()){
  chunk(i+3,hints);await waitFor(i+4);
  assert.equal(messages[i+3].type,'result');
  assert.equal(Object.hasOwn(messages[i+3],'hintTokens'),false);
  assert.equal(calls[i+2],null);
 }
 chunk(10,['Málaga CF'],0);await waitFor(11);
 assert.equal(messages[10].hintTokens,0);
 assert.equal(calls[9],null);
});

test('legacy cached pages retain the exact published v1 speech worker',async()=>{
 const {readFile}=await import('node:fs/promises');
 const {ASR_HTTP_ASSETS,LEGACY_ASR_WORKER,ASR_RUNTIME}=await import('../asr-assets.mjs');
 const old=await readFile('../../transcription/vendor/legacy-v1/transcription-worker-v1.js');
 const deployed=await readFile('dist'+LEGACY_ASR_WORKER);
 const hash=createHash('sha256').update(old).digest('hex');
 assert.equal(hash,'f99016ec9556fe1ea3100dcef0e83a48616c12cf772d03034ca3ca578e18e4a8');
 assert.equal(ASR_HTTP_ASSETS[LEGACY_ASR_WORKER].sha256,hash);
 assert.deepEqual(deployed,old);
 assert.notEqual(ASR_RUNTIME.worker,LEGACY_ASR_WORKER);
});

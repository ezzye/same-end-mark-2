import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['src/clip-progressive-source.ts'],bundle:true,format:'esm',write:false});
const {createClipProgressiveSource}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
class BufferMock extends EventTarget {updating=false;parts=[];appendBuffer(x){this.parts.push([...x]);this.updating=true}advance(){this.updating=false;this.dispatchEvent(new Event('updateend'))}abort(){this.updating=false}}
class SourceMock extends EventTarget {static supported=true;static isTypeSupported(){return this.supported}readyState='closed';buffer=new BufferMock();endCount=0;open(){this.readyState='open';this.dispatchEvent(new Event('sourceopen'))}addSourceBuffer(){return this.buffer}endOfStream(){this.endCount++;this.readyState='ended'}}
test('verified objects append in order, complete only after the queue drains, and clean up',()=>{
 const oldM=globalThis.MediaSource,oldURL=globalThis.URL;let source;globalThis.MediaSource=SourceMock;globalThis.URL={createObjectURL:x=>(source=x,'blob:clip')};
 try{let failures=0;const stream=createClipProgressiveSource('video/mp4',10,()=>failures++);assert(stream);stream.append(Uint8Array.of(1));stream.append(Uint8Array.of(2));stream.finish();source.open();assert.deepEqual(source.buffer.parts,[[1]]);assert.equal(source.duration,10);assert.equal(source.endCount,0);source.buffer.advance();assert.deepEqual(source.buffer.parts,[[1],[2]]);source.buffer.advance();assert.equal(source.endCount,1);stream.close();source.dispatchEvent(new Event('sourceclose'));assert.equal(failures,0)}finally{globalThis.MediaSource=oldM;globalThis.URL=oldURL}
});
test('unsupported codecs fall back and append failures notify once',()=>{
 const oldM=globalThis.MediaSource,oldURL=globalThis.URL;let source;globalThis.MediaSource=SourceMock;globalThis.URL={createObjectURL:x=>(source=x,'blob:clip')};
 try{SourceMock.supported=false;assert.equal(createClipProgressiveSource('unsupported',10,()=>{}),undefined);SourceMock.supported=true;let failures=0;const stream=createClipProgressiveSource('video/mp4',10,()=>failures++);source.open();source.buffer.appendBuffer=()=>{throw Error('decode')};stream.append(Uint8Array.of(1));stream.append(Uint8Array.of(2));assert.equal(failures,1);stream.close()}finally{SourceMock.supported=true;globalThis.MediaSource=oldM;globalThis.URL=oldURL}
});

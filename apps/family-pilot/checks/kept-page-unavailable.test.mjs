import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const {outputFiles}=await build({entryPoints:['src/kept-page-unavailable.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createKeptUnavailable}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const asset=key=>({kind:'asset',key});
test('only the same peer, signed head and target is held; retry remains finite and hints cannot spin',()=>{
 let now=100;const c=createKeptUnavailable(()=>now),a=asset('a'),b=asset('b');
 c.unavailable('p','h',a);assert.equal(c.remaining('p','h',a),5000);
 assert.equal(c.remaining('q','h',a),0);assert.equal(c.remaining('p','new-head',a),0);assert.equal(c.remaining('p','h',b),0);
 now+=5000;assert.equal(c.remaining('p','h',a),0);c.unavailable('p','h',a);assert.equal(c.remaining('p','h',a),10000);
 for(let i=0;i<50;i++)c.hinted('p','h','a');assert.equal(c.remaining('p','h',a),5000,'repeated hints cannot bypass the minimum');
 now+=5000;assert.equal(c.remaining('p','h',a),0,'a fresh possession hint permits retry');
 c.unavailable('p','h',a);assert.equal(c.remaining('p','h',a),20000);c.unavailable('p','h',a);assert.equal(c.remaining('p','h',a),30000);
 assert.equal(c.available('p','h',a),true);assert.equal(c.remaining('p','h',a),0);
 c.unavailable('p','h',a);c.forget('p');assert.equal(c.remaining('p','h',a),0);
 c.unavailable('p','h',a);c.clear();assert.equal(c.next(),Infinity);
});

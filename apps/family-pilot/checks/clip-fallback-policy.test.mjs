import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const b=await build({entryPoints:['src/clip-fallback-policy.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {cheaperSmallClip}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
const p={clipId:'p',totalBytes:90,manifest:{lengthBytes:10}},c={clipId:'c',totalBytes:35,manifest:{lengthBytes:5}};
test('requires known exact remaining cost and strict savings',()=>{
 assert.equal(cheaperSmallClip(p,c,{reserved:100,presentBytes:20},undefined,true),true);
 assert.equal(cheaperSmallClip(p,c,{reserved:100,presentBytes:60},undefined,true),false);
 assert.equal(cheaperSmallClip(p,c,{reserved:100,presentBytes:70},undefined,true),false);
 assert.equal(cheaperSmallClip(p,c,undefined,undefined,true),false);
 assert.equal(cheaperSmallClip(p,c,{reserved:99,presentBytes:10},undefined,true),false);
 assert.equal(cheaperSmallClip(p,c,{reserved:100,presentBytes:20},undefined,false),false);
 assert.equal(cheaperSmallClip(p,c,{reserved:100,presentBytes:70},{reserved:40,presentBytes:39},true),false);
});

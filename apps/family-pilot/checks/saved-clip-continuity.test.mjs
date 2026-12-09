import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const {outputFiles}=await build({entryPoints:['src/saved-clip-continuity.ts'],bundle:true,format:'esm',write:false});
const {sameContinuityHead}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'));
const guest={roomId:'room',sourceKey:'source',viewerToken:'viewer'};
const shown={hash:'hash',revision:3};
const head={roomId:'room',sourceKey:'source',...shown};
test('only a fresh identical head and the same guest may bridge',()=>{
 assert.equal(sameContinuityHead(guest,{...guest},shown,head),true);
 for(const altered of [{viewerToken:'other'},{roomId:'other'},{sourceKey:'other'},{privateKey:{}}])
  assert.equal(sameContinuityHead(guest,{...guest,...altered},shown,head),false);
 assert.equal(sameContinuityHead({...guest,privateKey:{}},guest,shown,head),false);
 for(const bad of [null,{...head,hash:'other'},{...head,revision:4},{...head,revision:2},{...head,roomId:'other'},{...head,sourceKey:'other'}])
  assert.equal(sameContinuityHead(guest,guest,shown,bad),false);
});

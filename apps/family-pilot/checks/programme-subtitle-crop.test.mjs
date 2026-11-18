import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['src/programme-cue-text.ts'],bundle:true,format:'esm',platform:'node',write:false});
const {cropProgrammeSubtitle}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

test('caption crop includes raised and conventional lower captions while keeping capture margins',async()=>{
 let calls=[];globalThis.document={createElement(){return {getContext(){return {drawImage(...args){calls.push(args)}}},toBlob(done){done(new Blob(['crop']))}}}};
 try{
  const frame={width:1280,height:720};assert.ok(await cropProgrammeSubtitle(frame,'raised'));
  let [,x,y,w,h]=calls[0];assert.ok(x<=128&&x>0);assert.ok(x+w>=1150&&x+w<=1280);assert.ok(y<=400);assert.ok(y+h>=696&&y+h<=720);
  await cropProgrammeSubtitle(frame,'upper');[,x,y,w,h]=calls[1];assert.ok(y<=79&&y+h>=215);assert.ok(x>0&&x+w<1280);
  await cropProgrammeSubtitle(frame);[,x,y,w,h]=calls[2];assert.equal(y,Math.round(720*.72));assert.equal(h,Math.round(720*.25));
  assert.equal(await cropProgrammeSubtitle({width:399,height:224}),undefined);
 }finally{delete globalThis.document}
});

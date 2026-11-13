import test from 'node:test';import assert from 'node:assert/strict';import {observeEditorialCapture} from './editorial-capture-observation.mjs';
test('capture diagnostics classify absent, wrong, unavailable and matching identities without exposing values',()=>{
 const old=globalThis.editorialProbe;const secret='sensitive-nonce',origin='https://private.example',title='controlled source';
 try{
  globalThis.editorialProbe={capture:[]};let x=observeEditorialCapture({handle:secret,title,origin});assert.equal(x.captureCount,0);assert.equal(x.handleApi,false);
  const track={readyState:'live',label:'Tab: controlled source',getSettings:()=>({displaySurface:'browser'}),getCaptureHandle:()=>null};globalThis.editorialProbe={capture:[{stream:{getAudioTracks:()=>[{readyState:'live'}],getVideoTracks:()=>[track]}}]};
  x=observeEditorialCapture({handle:secret,title,origin});assert.equal(x.handlePresent,false);assert.equal(x.titleMatched,true);assert.equal(x.surface,'browser');
  track.getCaptureHandle=()=>({handle:'other',origin});x=observeEditorialCapture({handle:secret,title,origin});assert.equal(x.handlePresent,true);assert.equal(x.handleMatched,false);assert.equal(x.originMatched,true);
  track.getCaptureHandle=()=>({handle:secret,origin});x=observeEditorialCapture({handle:secret,title,origin});assert.equal(x.handleMatched,true);assert(!JSON.stringify(x).includes(secret));assert(!JSON.stringify(x).includes(origin));assert(!JSON.stringify(x).includes(title));
  track.getCaptureHandle=()=>{throw Error(secret)};x=observeEditorialCapture({handle:secret,title,origin});assert.equal(x.handleError,true);assert(!JSON.stringify(x).includes(secret));
 }finally{globalThis.editorialProbe=old}
});

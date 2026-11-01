import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({entryPoints:['src/independent-source.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createIndependentSource}=await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString('base64')}`);

test('a held put cannot advertise a track after it becomes terminal',async()=>{
  let release,entered;const started=new Promise(resolve=>{entered=resolve});
  const gate=new Promise(resolve=>{release=resolve});const heads=[],errors=[];
  const source=createIndependentSource({engine:{put:async input=>{entered();await gate;const {bytes,...rest}=input;return {...rest,lengthBytes:bytes.length,infoHash:'a'.repeat(40),sha256:'b'.repeat(64)};}},roomId:'room',sourceKey:'A'.repeat(43),privateKey:{},epochId:'A'.repeat(43),roomExpiresAtMs:Date.now()+60000,iceServers:[],signal:new AbortController().signal,isCurrent:()=>true,sendHead:head=>heads.push(head),onError:error=>errors.push(error.message)});
  const input=(kind,sequence)=>({kind,sequence,track:'muxed',bytes:new Uint8Array([1]),mime:'video/mp4; codecs="avc1.42E01E"',codecConfigId:'fixture',mediaStartMs:0,durationMs:kind==='init'?0:1000});
  const mapping={timescale:1000,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:1000,editMediaTimeTicks:0,movieTimescale:1000};
  try {
    await source.onMuxedObject(input('init',0));await source.onMuxedObject(input('media',1));
    const pending=source.onMuxedTimingObject({sequence:1,mapping,fragment:{startTicks:0,durationTicks:1000}});
    await started;source.onMuxedTimingError(Error('controlled timing failure'));await new Promise(resolve=>setTimeout(resolve,0));
    const before={heads:heads.length,media:source.stats().muxedObjects};release();
    await assert.rejects(pending,/became terminal/);await new Promise(resolve=>setTimeout(resolve,0));
    assert.equal(source.stats().muxedObjects,before.media);assert.equal(heads.length,before.heads);assert.deepEqual(errors,['controlled timing failure']);
  }finally{source.close();}
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const compiled=await build({entryPoints:['src/peer-delivery-observer.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createDeliveryObserver}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
test('remote request evidence is explicit, once per fetch and never counted as verified bytes',()=>{
 const events=[],observer=createDeliveryObserver(e=>events.push(e)),fetch=observer.start(8192);
 assert.equal(typeof fetch.remote,'function');assert.deepEqual(events.map(e=>e.kind),['start']);
 fetch.remote();fetch.remote();assert.deepEqual(events.map(e=>e.kind),['start','remote-start']);assert.equal(events[1].remoteVerifiedBytes,0);
 fetch.piece(0,8192);fetch.complete();fetch.remote();assert.deepEqual(events.map(e=>e.kind),['start','remote-start','progress','complete']);assert.equal(events.at(-1).remoteVerifiedBytes,8192);
});
test('local completions and cancelled fetches cannot acquire late remote evidence',()=>{
 const events=[],observer=createDeliveryObserver(e=>events.push(e)),local=observer.start(1024);local.complete();assert.equal(typeof local.remote,'function');local.remote();
 const cancelled=observer.start(1024);cancelled.cancel();cancelled.remote();assert.deepEqual(events.map(e=>e.kind),['start','complete','start','cancelled']);assert(events.every(e=>e.remoteVerifiedBytes===0));
 const noop=createDeliveryObserver().start(1024);assert.doesNotThrow(()=>noop.remote());
});

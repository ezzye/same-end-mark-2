import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const out=await build({stdin:{contents:"export {createRetainedNotifier} from './src/app-retained-notify'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createRetainedNotifier}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));
test('same bridge notifies after reconnect and on clip pause and return; retired callbacks are ignored',()=>{
 let generation=1,owner=true,current,phase='live',observed=[];const queue=[];
 const n=createRetainedNotifier({current:()=>current,owned:()=>owner,enqueue:f=>queue.push(f),notify:()=>observed.push({generation,phase})});
 const bridge={};current=bridge;n.bind(bridge);n.changed();queue.shift()();
 generation=2;phase='clip-paused-live';n.changed();queue.shift()();phase='live-return';n.changed();queue.shift()();
 assert.deepEqual(observed,[{generation:1,phase:'live'},{generation:2,phase:'clip-paused-live'},{generation:2,phase:'live-return'}]);
 n.changed();current={};queue.shift()();assert.equal(observed.length,3);
 current=bridge;n.changed();owner=false;queue.shift()();assert.equal(observed.length,3);
});

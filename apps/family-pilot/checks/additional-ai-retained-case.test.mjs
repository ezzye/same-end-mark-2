import test from 'node:test';
import assert from 'node:assert/strict';
import {ensureClipPreparationControls} from './additional-ai-retained-case.mjs';
test('preparation opens only the named clip disclosure when needed',async()=>{
 let opened=false,clicks=0;const calls=[];
 const row={locator(selector){calls.push(selector);return {isVisible:async()=>false}},getByText(text,options){assert.equal(text,'Clip details and options');assert.equal(options.exact,true);return {evaluate:async fn=>fn({parentElement:{open:opened}}),click:async()=>{opened=true;clicks++}}}};
 await ensureClipPreparationControls(row);assert.equal(clicks,1);await ensureClipPreparationControls(row);assert.equal(clicks,1);assert.deepEqual(calls,['[data-action="get"]','[data-action="play"]','[data-action="get"]','[data-action="play"]']);
});
test('visible preparation controls do not toggle any disclosure',async()=>{
 const row={locator:()=>({isVisible:async()=>true}),getByText:()=>{throw Error('unnecessary disclosure')}};
 await ensureClipPreparationControls(row);
});

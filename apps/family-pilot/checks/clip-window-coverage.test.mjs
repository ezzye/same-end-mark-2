import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({entryPoints:['src/clip-window-coverage.ts'],bundle:true,format:'esm',platform:'node',write:false});
const {sourceWindowContains}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));

test('source coverage permits only the documented five-millisecond rounding allowance',()=>{
 const required={startMs:12000,endMs:13000};
 for(const actual of [{startMs:0,endMs:20000},{startMs:12000,endMs:13000},{startMs:12005,endMs:12995}])assert(sourceWindowContains(actual,required));
 for(const actual of [{startMs:12006,endMs:20000},{startMs:0,endMs:12994},{startMs:NaN,endMs:20000},{startMs:0,endMs:Infinity},{startMs:20000,endMs:0}])assert.equal(sourceWindowContains(actual,required),false);
 for(const target of [{startMs:0,endMs:NaN},{startMs:13000,endMs:12000},{startMs:12000,endMs:12000}])assert.equal(sourceWindowContains({startMs:0,endMs:20000},target),false);
});

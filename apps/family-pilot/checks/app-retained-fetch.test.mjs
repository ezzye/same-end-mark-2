import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const out=await build({stdin:{contents:"export {retainedFetch} from './src/app-retained-fetch'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {retainedFetch}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));
test('each descriptor goes through its actual signed profile lookup and signal',async()=>{
 const calls=[],descriptor={kind:'media'},signal=new AbortController().signal;
 const room={fetch:async(...args)=>{calls.push(['legacy',...args]);return 'legacy'},fetchRendition:async(...args)=>{calls.push(['profile',...args]);return args[0]}};
 assert.equal(await retainedFetch(room,'legacy',descriptor,signal),'legacy');assert.equal(await retainedFetch(room,'aac96',descriptor,signal),'aac96');assert.equal(await retainedFetch(room,'aac48mono',descriptor,signal),'aac48mono');
 assert.deepEqual(calls,[['legacy',descriptor,signal],['profile','aac96',descriptor,signal],['profile','aac48mono',descriptor,signal]]);
});

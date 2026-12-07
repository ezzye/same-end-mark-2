import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const out=await build({entryPoints:['src/situation-picture.ts'],bundle:true,platform:'node',format:'esm',write:false});const {createSituationPicture}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));
function fixture(){let t=0;const c=createSituationPicture(400000,()=>t);return {c,set:v=>t=v,at:()=>t,produce(seq,at){t=at;c.produced(seq,2000)},complete(seq,at,elapsed=1000){t=at;c.completed(seq,elapsed);return c.update()}}}
test('sustained accumulating completion lag lowers; no completions or disconnection hold the working rate',()=>{
 const f=fixture();for(let n=1;n<=15;n++)f.produce(n,n*2000);
 for(let n=1;n<=3;n++)assert.equal(f.complete(n,4000+n*3500,2500),400000);
 assert.equal(f.complete(4,18000,2500),220000);f.set(200000);assert.equal(f.c.update(),220000);f.c.audienceChanged();f.set(300000);assert.equal(f.c.update(),220000);
});
test('fast delivery without growing age does not downshift',()=>{
 const f=fixture();for(let n=1;n<=20;n++){f.produce(n,n*2000);assert.equal(f.complete(n,n*2000+400,400),400000)}
});
test('duplicates, unknown fragments and a future sequence gap cannot manufacture sustained pressure',()=>{
 const f=fixture();for(let n=1;n<=20;n++)f.produce(n,n*2000);
 for(const [n,t] of [[1,12000],[3,16000],[5,20000],[7,24000],[9,28000]]){assert.equal(f.complete(n,t,3500),400000);assert.equal(f.complete(n,t+1,3500),400000)}
 f.c.completed(100,1000);f.set(35000);assert.equal(f.c.update(),400000);
});
test('rate rises only with sustained fresh headroom; stale data cannot raise',()=>{
 const f=fixture();for(let n=1;n<=15;n++)f.produce(n,n*2000);for(let n=1;n<=5;n++)f.complete(n,4000+n*3500,2500);assert.equal(f.c.snapshot().videoBitsPerSecond,220000);
 f.c.audienceChanged();for(let n=20;n<=36;n++){f.produce(n,40000+(n-20)*2000);f.complete(n,40400+(n-20)*2000,400)}assert.equal(f.c.snapshot().videoBitsPerSecond,300000);
});
test('epoch reset restores nominal and clears prior evidence',()=>{const f=fixture();for(let n=1;n<=15;n++)f.produce(n,n*2000);for(let n=1;n<=5;n++)f.complete(n,4000+n*3500,2500);f.c.reset();assert.equal(f.c.update(),400000);assert.equal(f.c.snapshot().samples,0)});

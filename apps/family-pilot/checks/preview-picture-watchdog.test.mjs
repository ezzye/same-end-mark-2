import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const output=await build({entryPoints:['src/preview-picture-watchdog.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createPreviewPictureWatchdog}=await import('data:text/javascript;base64,'+Buffer.from(output.outputFiles[0].text).toString('base64'));
const obs=(time,frames,audio,eligible=true)=>({time,presentedFrames:frames,audioTime:audio,eligible});
function establish(w){assert.equal(w.sample(obs(0,1,0)),false);assert.equal(w.sample(obs(1000,2,1)),false)}
function stall(w,from=2,to=16){let result;for(let n=from;n<=to;n++)result=w.sample(obs(n*1000,2,n));return result}
test('only established sound and picture followed by sustained sound-only requests recovery',()=>{
 const w=createPreviewPictureWatchdog();establish(w);assert.equal(stall(w,2,15),false);assert.equal(stall(w,16,16),true);assert.equal(w.stillStalled(obs(16500,2,16.5)),true);assert.equal(w.stillStalled(obs(16500,3,16.5)),false);
});
test('startup, paused or ineligible playback and zero audio progress cannot arm',()=>{
 const w=createPreviewPictureWatchdog();for(let n=0;n<25;n++)assert.equal(w.sample(obs(n*1000,0,n)),false);
 w.reset();for(let n=0;n<25;n++)assert.equal(w.sample(obs(n*1000,n,0)),false);
 w.reset();establish(w);assert.equal(stall(w,2,10),false);w.sample(obs(11000,2,11,false));for(let n=12;n<32;n++)assert.equal(w.sample(obs(n*1000,2,n)),false);
});
test('advancing picture, stopped sound, invalid clocks and gaps reset or suppress',()=>{
 const w=createPreviewPictureWatchdog();establish(w);stall(w,2,10);w.sample(obs(11000,3,11));for(let n=12;n<=20;n++)assert.equal(w.sample(obs(n*1000,3,11)),false);assert.equal(w.sample(obs(21000,3,NaN)),false);
 establish(w);assert.equal(w.sample(obs(10000,2,10)),false);assert.equal(w.stillStalled(obs(10001,2,10)),false);
});
test('recovered frames and eligibility changes invalidate a pending timer',()=>{
 for(const changed of [obs(16500,3,16.5),obs(16500,2,16.5,false),obs(20000,2,20),obs(16500,2,15)]){const w=createPreviewPictureWatchdog();establish(w);stall(w);assert.equal(w.stillStalled(changed),false)}
});

test('an audio freeze breaks the sustained sound-only window even if sound resumes',()=>{
 const w=createPreviewPictureWatchdog();establish(w);stall(w,2,5);
 for(let n=6;n<=16;n++)assert.equal(w.sample(obs(n*1000,2,5)),false);
 for(let n=17;n<=30;n++)assert.equal(w.sample(obs(n*1000,2,n-11)),false);
 assert.equal(w.sample(obs(31000,2,20)),false);assert.equal(w.sample(obs(32000,2,21)),true);
});

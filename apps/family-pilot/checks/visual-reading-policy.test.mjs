import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['src/visual-reading-policy.ts'],bundle:true,format:'esm',platform:'node',write:false});
const {createVisualReadingPolicy}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
test('healthy football speech reduces local score polling; important moments and lost speech restore it',()=>{
 let now=0;const p=createVisualReadingPolicy(()=>now);
 const check=p.relaxed;
 assert.equal(check(true,true,false),false);
 assert.equal(p.speech('The team passes across the pitch'),false);
 assert.equal(check(true,true,false),true);
 assert.equal(check(false,true,false),false,'other programmes retain normal coverage');
 assert.equal(check(true,false,false),false,'stopped, muted, or absent speech restores coverage');
 assert.equal(check(true,true,true),false,'a score confirmation warrants prompt local work');
 now=1000;assert.equal(p.speech('A goal!'),false);assert.equal(p.speech('The goal is confirmed'),false);
 assert.equal(check(true,true,false),true);
 now=2000;assert.equal(p.speech('VAR checking a possible goal'),true);
 assert.equal(check(true,true,false),false);
 now=3000;assert.equal(p.speech('VAR checking again'),false, 'repetition does not wake');
 now=28001;p.speech('Passing again');assert.equal(check(true,true,false),true);
 now=58001;assert.equal(check(true,true,false),false,'stale speech restores coverage');
 p.reset();for(const annotation of ['[MUSIC]','(cheering)','♪ ♪','!!!','music cheering','MUSIC PLAYING','audience laughing']){assert.equal(p.speech(annotation),false);assert.equal(check(true,true,false),false)}
 p.speech('Passing again');p.reset();assert.equal(check(true,true,false),false,'source changes clear coverage');
});

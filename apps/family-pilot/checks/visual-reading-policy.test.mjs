import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['src/visual-reading-policy.ts'],bundle:true,format:'esm',platform:'node',write:false});
const {createVisualReadingPolicy}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
test('healthy football speech reduces visual work; important moments and lost speech restore it',()=>{
 let now=0;const p=createVisualReadingPolicy(()=>now);
 const check=(football,active,pending)=>[p.subtitle(football,active,pending),p.graphic(football,active,pending),p.relaxed(football,active,pending)];
 assert.deepEqual(check(true,true,false),[true,true,false]);
 assert.equal(p.speech('The team passes across the pitch'),false);
 assert.deepEqual(check(true,true,false),[false,false,true]);
 assert.deepEqual(check(false,true,false),[true,true,false], 'other programmes retain normal coverage');
 assert.deepEqual(check(true,false,false),[true,true,false], 'stopped, muted, or absent speech restores coverage');
 assert.deepEqual(check(true,true,true),[true,false,false], 'a score confirmation warrants local but not paid work');
 now=1000;assert.equal(p.speech('A goal!'),false);assert.equal(p.speech('The goal is confirmed'),false);
 assert.deepEqual(check(true,true,false),[false,false,true]);
 now=2000;assert.equal(p.speech('VAR checking a possible goal'),true);
 assert.deepEqual(check(true,true,false),[true,false,false]);
 now=3000;assert.equal(p.speech('VAR checking again'),false, 'repetition does not wake');
 now=28001;p.speech('Passing again');assert.deepEqual(check(true,true,false),[false,false,true]);
 now=58001;assert.deepEqual(check(true,true,false),[true,true,false], 'stale speech restores coverage');
 p.reset();for(const annotation of ['[MUSIC]','(cheering)','♪ ♪','!!!','music cheering','MUSIC PLAYING','audience laughing']){assert.equal(p.speech(annotation),false);assert.deepEqual(check(true,true,false),[true,true,false])}
 p.speech('Passing again');p.reset();assert.deepEqual(check(true,true,false),[true,true,false], 'source changes clear coverage');
});

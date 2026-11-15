import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['src/media-position-lifecycle.ts'],bundle:true,format:'esm',write:false});
const {createMediaPositionLifecycle}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

test('a stalled position read releases explicit playback after 1500 ms and cannot retry twice',()=>{
 const originalSet=globalThis.setTimeout,originalClear=globalThis.clearTimeout;let fire,delay,retries=0;
 globalThis.setTimeout=(fn,ms)=>{fire=fn;delay=ms;return 1};globalThis.clearTimeout=()=>{};
 try{const media=new EventTarget();Object.assign(media,{duration:30,currentTime:0,ended:false});const position=createMediaPositionLifecycle({media,on:(name,fn)=>media.addEventListener(name,fn),current:()=>true,owned:()=>true,manual:()=>true,durationMatches:()=>true,read:()=>undefined,write:()=>{},waitForRead:()=>new Promise(()=>{})});
 assert.equal(position.ready(()=>retries++),false);assert.equal(delay,1500);fire();assert.equal(retries,1);assert.equal(position.ready(()=>retries++),true);fire();assert.equal(retries,1);position.dispose()}finally{globalThis.setTimeout=originalSet;globalThis.clearTimeout=originalClear}
});

test('a failed position read permits explicit playback',async()=>{
 const media=new EventTarget();Object.assign(media,{duration:30,currentTime:0,ended:false});let retries=0;
 const position=createMediaPositionLifecycle({media,on:(name,fn)=>media.addEventListener(name,fn),current:()=>true,owned:()=>true,manual:()=>true,durationMatches:()=>true,read:()=>undefined,write:()=>{},waitForRead:()=>Promise.reject(Error('storage unavailable'))});
 assert.equal(position.ready(()=>retries++),false);await new Promise(resolve=>setImmediate(resolve));assert.equal(retries,1);assert.equal(position.ready(()=>retries++),true);position.dispose();
});

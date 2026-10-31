// Constructor-selection regression using Chrome's real MSE as a stand-in; not an iOS test.
import {build} from 'esbuild';import {chromium} from 'playwright';import {createServer} from 'node:http';import assert from 'node:assert/strict';
const entry=`import {createPlayout} from './src/playout.ts';window.check=async(managedSupports)=>{
 const Native=window.MediaSource;let constructed=0;class ManagedStandIn {static isTypeSupported(m){return managedSupports&&Native.isTypeSupported(m)} constructor(){constructed++;return new Native()}};
 window.ManagedMediaSource=ManagedStandIn;
 const video=document.createElement('video');document.body.append(video);const p=createPlayout({element:video,onState:()=>{}});
 const bytes=new Uint8Array([0,0,0,8,102,116,121,112]);const descriptor={kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'video/mp4; codecs="avc1.64000c, mp4a.40.2"',codecConfigId:'test',lengthBytes:8,infoHash:'',sha256:''};
 void p.append(descriptor,bytes).catch(()=>{});for(let i=0;i<100&&!p.stats().sourceType;i++)await new Promise(r=>setTimeout(r,20));
 const result={sourceType:p.stats().sourceType,constructed,inline:video.playsInline,disableRemotePlayback:video.disableRemotePlayback};await p.close();delete window.ManagedMediaSource;return result;
};`;
const bundle=(await build({stdin:{contents:entry,resolveDir:process.cwd(),sourcefile:'iphone-selection.ts',loader:'ts'},bundle:true,write:false,format:'iife'})).outputFiles[0].contents;
const server=createServer((req,res)=>{res.setHeader('content-type','text/javascript');res.end(bundle)});await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
try{browser=await chromium.launch({channel:'chrome',headless:true});const page=await browser.newPage();await page.goto(`http://127.0.0.1:${server.address().port}`);await page.addScriptTag({content:Buffer.from(bundle).toString()});const managed=await page.evaluate(()=>window.check(true));const standard=await page.evaluate(()=>window.check(false));assert.deepEqual(managed,{sourceType:'managed',constructed:1,inline:true,disableRemotePlayback:true});assert.deepEqual(standard,{sourceType:'standard',constructed:0,inline:true,disableRemotePlayback:true});console.log(JSON.stringify({scope:'Chrome MSE stand-in; constructor selection only, not iOS',managed,standard}));}finally{await browser?.close();await new Promise(r=>server.close(r));}

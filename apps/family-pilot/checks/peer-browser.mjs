import {build} from 'esbuild';
import {chromium} from 'playwright';
import http from 'node:http';
import assert from 'node:assert/strict';
const bundle=await build({entryPoints:['src/peer-engine.ts'],bundle:true,platform:'browser',format:'iife',globalName:'Engine',write:false});
const server=http.createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/engine.js'?'text/javascript':'text/html');res.end(req.url==='/engine.js'?bundle.outputFiles[0].text:'<script src="/engine.js"></script>');});await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});const contexts=[],pages={};
try {
 for(const id of ['a','b','c']){
  const context=await browser.newContext();
  contexts.push(context);
  if (id === 'b') {
    // This viewer also serves the verified objects to c. Exercise both roles on older engines.
    await context.addInitScript(() => {
      delete Uint8Array.prototype.toHex;
      delete Uint8Array.fromHex;
    });
  }
  const page=await context.newPage();pages[id]=page;page.on('pageerror',e=>console.error(id,e));await page.exposeFunction('signalOut',async(to,data)=>{await pages[to].evaluate(({from,data})=>window.engine.handleSignal(from,data),{from:id,data});});await page.goto(`http://127.0.0.1:${server.address().port}`);await page.evaluate(id=>{window.policy={canServe:true};window.engine=Engine.createPeerEngine({selfId:id,roomId:'test',iceServers:[],canServe:()=>policy.canServe,sendSignal:(id,data)=>void window.signalOut(id,data),onState:(id,state,detail)=>console.log(id,state,detail)});},id);}
 await pages.a.evaluate(()=>engine.connect('b',true));await pages.b.evaluate(()=>engine.connect('c',true));
 await new Promise(r=>setTimeout(r,1000));
 for(let n=1;n<=3;n++){const d=await pages.a.evaluate(async n=>engine.put({kind:'media',track:'muxed',sequence:n,mediaStartMs:n*1000,durationMs:1000,mime:'video/mp4',codecConfigId:'x',bytes:Uint8Array.from({length:40001},(_,i)=>(i*31+n)&255)}),n);const f=await pages.b.evaluate(async d=>Array.from(await engine.fetch(d,['a'])),d);const leaf=await pages.c.evaluate(async d=>Array.from(await engine.fetch(d,['b'])),d);assert.deepEqual(leaf,f);}
 const consentObject=await pages.a.evaluate(()=>engine.put({kind:'media',track:'muxed',sequence:4,mediaStartMs:4000,durationMs:1000,mime:'video/mp4',codecConfigId:'x',bytes:new Uint8Array(40001).fill(44)}));await pages.b.evaluate(d=>engine.fetch(d,['a']),consentObject);const before=await pages.b.evaluate(()=>engine.stats().objectsServed);await pages.b.evaluate(()=>{policy.canServe=false});const denied=await pages.c.evaluate(async d=>{try{await engine.fetch(d,['b']);return false}catch{return !engine.has(d.infoHash)}},consentObject);assert.equal(denied,true);assert.equal(await pages.b.evaluate(()=>engine.stats().objectsServed),before);
 const aborted=await pages.c.evaluate(async()=>{const a=new AbortController();a.abort();try{await engine.fetch({kind:'media',track:'muxed',sequence:1,mediaStartMs:0,durationMs:1,mime:'x',codecConfigId:'x',lengthBytes:1,infoHash:'0'.repeat(40),sha256:'0'.repeat(64)},['b'],a.signal);return false}catch(e){return e.name==='AbortError'}});assert.equal(aborted,true);
 const bad=await pages.a.evaluate(async()=>{const d=await engine.put({kind:'media',track:'muxed',sequence:99,mediaStartMs:0,durationMs:1,mime:'video/mp4',codecConfigId:'x',bytes:new Uint8Array(40000).fill(3)});return {...d,sha256:'0'.repeat(64)}});
 const rejected=await pages.b.evaluate(async d=>{try{await engine.fetch(d,['a']);return false}catch{return !engine.has(d.infoHash)}},bad);assert.equal(rejected,true);
 console.log('PASS independent browser contexts source -> forwarder -> leaf; opt-out blocks direct serving',await pages.b.evaluate(()=>engine.stats()));
}finally{await browser.close();server.close();}

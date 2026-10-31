import {build} from 'esbuild';
import {chromium} from 'playwright';
import http from 'node:http';
import assert from 'node:assert/strict';
const bundle=await build({entryPoints:['src/peer-engine.ts'],bundle:true,platform:'browser',format:'iife',globalName:'Engine',write:false});
const server=http.createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/engine.js'?'text/javascript':'text/html');res.end(req.url==='/engine.js'?bundle.outputFiles[0].text:'<script src="/engine.js"></script>');});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
 const page=await browser.newPage();await page.goto(`http://127.0.0.1:${server.address().port}`);
 const outcome=await page.evaluate(async()=>{
  const settings={selfId:'a',roomId:'test',iceServers:[],sendSignal(){},onState(){}};
  const input={kind:'media',track:'muxed',sequence:1,mediaStartMs:0,durationMs:1,mime:'x',codecConfigId:'x',bytes:new Uint8Array(100000).fill(1)};
  const descriptor={kind:'media',track:'muxed',sequence:1,mediaStartMs:0,durationMs:1,mime:'x',codecConfigId:'x',lengthBytes:1,infoHash:'0'.repeat(40),sha256:'0'.repeat(64)};
  let engine=Engine.createPeerEngine(settings), pending=engine.put(input);engine.close();
  const putClosed=await pending.then(()=>false,e=>e.message==='engine closed');
  const fetchClosed=await engine.fetch(descriptor,[]).then(()=>false,e=>e.message==='engine closed');
  const emptyAfterClose=engine.stats().cacheBytes===0&&!engine.has(descriptor.infoHash);
  const unhandled=[];window.addEventListener('unhandledrejection',e=>{unhandled.push(e.reason?.message);e.preventDefault();});
  let controlBuffer=65537, sends=0;
  window.RTCPeerConnection=class {signalingState='stable';createDataChannel(label){return {label,readyState:'open',get bufferedAmount(){return label==='control'?controlBuffer:0},close(){},send(){sends++}}}async createOffer(){return {type:'offer',sdp:''}}async setLocalDescription(d){this.localDescription={...d,toJSON(){return d}}}close(){}};
  engine=Engine.createPeerEngine(settings);await engine.connect('b',true);
  const backpressure=[];for(let i=0;i<3;i++)backpressure.push(await engine.fetch(descriptor,['b']).then(()=>false,e=>e.message==='control backpressure'));
  engine.close();await new Promise(r=>setTimeout(r,30));
  controlBuffer=0;engine=Engine.createPeerEngine(settings);await engine.connect('b',true);
  const first=engine.fetch(descriptor,['b']).catch(()=>{});await new Promise(r=>setTimeout(r,20));
  const cancel=new AbortController();const queued=engine.fetch(descriptor,['b'],cancel.signal).then(()=> 'resolved',e=>e.name);cancel.abort();
  const aborted=await Promise.race([queued,new Promise(r=>setTimeout(()=>r('still pending'),250))]);
  const controllers=Array.from({length:16},()=>new AbortController());
  const queuedTasks=controllers.map(c=>engine.fetch(descriptor,['b'],c.signal).catch(e=>e.name));
  const full=await engine.fetch(descriptor,['b']).then(()=>false,e=>e.message==='peer queue full');
  controllers.forEach(c=>c.abort());const allAborted=(await Promise.all(queuedTasks)).every(x=>x==='AbortError');
  const sendsBeforeClose=sends;engine.close();await first;await new Promise(r=>setTimeout(r,30));
  return {putClosed,fetchClosed,emptyAfterClose,backpressure,unhandled,aborted,full,allAborted,sendsBeforeClose,sendsAfterClose:sends};
 });
 assert.equal(outcome.putClosed,true);assert.equal(outcome.fetchClosed,true);assert.equal(outcome.emptyAfterClose,true);assert.deepEqual(outcome.backpressure,[true,true,true]);assert.deepEqual(outcome.unhandled,[]);assert.equal(outcome.aborted,'AbortError');assert.equal(outcome.full,true);assert.equal(outcome.allAborted,true);assert.equal(outcome.sendsBeforeClose,outcome.sendsAfterClose);
 console.log('PASS close during hashing, metadata backpressure cleanup, bounded queue and prompt queued cancellation');
}finally{await browser.close();await new Promise(r=>server.close(r));}

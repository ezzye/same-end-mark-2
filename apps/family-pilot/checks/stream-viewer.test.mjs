import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['src/stream-viewer.ts'],bundle:true,write:false,format:'esm',platform:'node',loader:{'.json':'json'}});
const {createStreamViewer}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const config=(await import('../streaming-config.json',{with:{type:'json'}})).default;
const normalized={...config,devices:Object.fromEntries(Object.entries(config.devices).map(([k,v])=>[k,{...v,cacheBytes:v.cacheMiB*1024*1024}]))};
function fixture(extra={}){
 const nodes=new Map();for(const id of ['room-live-player','room-live-play','room-live-pause','room-live-sound','room-live-go-live','room-live-overlay','room-live-status'])nodes.set(id,{hidden:false,dataset:{},style:{setProperty(){}},setAttribute(){},click(){this.onclick?.()}});
 globalThis.document={getElementById:id=>nodes.get(id)};
 let options,seconds=0,plays=0;const element={muted:false,paused:true,currentTime:0,buffered:{length:0}};
 const factory=o=>{options=o;return {stats:()=>({bufferedSeconds:seconds}),append:async()=>{},play:async()=>{plays++;element.paused=false;o.onState('playing')},pause:()=>{element.paused=true;o.onState('paused')},close:async()=>{},end(){}}};
 const viewer=createStreamViewer({element,config:normalized,device:'laptop',bitsPerSecond:496000,playoutFactory:factory,...extra});
 return {viewer,nodes,element,options,buffer:n=>{seconds=n;options.onStats()},plays:()=>plays};
}
test('buffers before muted autoplay; explicit pause remains authoritative',async()=>{
 const f=fixture();f.viewer.setStreamAvailable(true);f.viewer.setCaughtUp(true);f.buffer(19);assert.equal(f.plays(),0);assert.equal(f.viewer.snapshot().state,'filling');f.buffer(20);await Promise.resolve();assert.equal(f.plays(),1);assert.equal(f.element.muted,true);f.viewer.pause();f.buffer(25);await Promise.resolve();assert.equal(f.plays(),1);await f.viewer.play();assert.equal(f.plays(),2);await f.viewer.close();
});
test('stall increases delay and waits to refill, and picture overlay does not cover healthy playback',async()=>{
 const f=fixture();f.viewer.setStreamAvailable(true);f.viewer.setCaughtUp(true);f.buffer(20);await Promise.resolve();f.buffer(10);assert.equal(f.nodes.get('room-live-overlay').hidden,true);f.options.onState('buffering');assert.equal(f.viewer.snapshot().rung,3);assert.equal(f.nodes.get('room-live-overlay').hidden,false);f.buffer(39);await Promise.resolve();assert.equal(f.plays(),1);f.buffer(40);await Promise.resolve();assert.equal(f.plays(),2);await f.viewer.close();
});

test('sound ownership follows audible picture, stalls, resume and external mute',async()=>{
 const changes=[];const f=fixture({onSoundChange:value=>changes.push(value)});f.viewer.setStreamAvailable(true);f.viewer.setCaughtUp(true);f.buffer(20);await Promise.resolve();f.nodes.get('room-live-sound').click();assert.deepEqual(changes,[true]);f.options.onState('buffering');assert.deepEqual(changes,[true,false]);f.buffer(40);await Promise.resolve();assert.deepEqual(changes,[true,false,true]);f.viewer.mute();assert.deepEqual(changes,[true,false,true,false]);await f.viewer.close();
});
test('unsupported picture reports fallback and initial pause survives epoch replacement',async()=>{
 const f=fixture({initialPaused:true});f.viewer.setStreamAvailable(true);f.viewer.setCaughtUp(true);f.buffer(20);await Promise.resolve();assert.equal(f.plays(),0);f.viewer.fail();assert.match(f.nodes.get('room-live-overlay').textContent,/Picture unavailable/);assert.equal(f.nodes.get('room-live-overlay').hidden,false);await f.viewer.close();
});
test('slow delivery offers reading and listening, and recovers automatically',async()=>{
 let time=1000;const f=fixture({now:()=>time});f.viewer.setStreamAvailable(true);f.buffer(20);
 await f.viewer.append({},new Uint8Array(1000),{beganMs:0,endedMs:1000});f.viewer.tick();time=16001;f.viewer.tick();
 assert.equal(f.viewer.snapshot().qualityAdvice,'lower-quality');assert.match(f.nodes.get('room-live-status').textContent,/keep reading and listening/);assert.equal(f.plays(),0);
 time=41000;await f.viewer.append({},new Uint8Array(100000),{beganMs:40000,endedMs:41000});f.viewer.tick();await Promise.resolve();
 assert.equal(f.viewer.snapshot().qualityAdvice,'hold');assert.equal(f.plays(),1);await f.viewer.close();
});
test('delay only steps down after uninterrupted playback',async()=>{
 let time=0;const f=fixture({now:()=>time});f.viewer.setStreamAvailable(true);f.viewer.setCaughtUp(true);f.buffer(20);await Promise.resolve();f.options.onState('buffering');f.buffer(40);await Promise.resolve();assert.equal(f.viewer.snapshot().rung,3);
 f.element.buffered={length:1,start:()=>0,end:()=>100};f.element.currentTime=40;
 time=599999;f.viewer.tick();assert.equal(f.viewer.snapshot().rung,3);
 time=600001;f.viewer.tick();assert.equal(f.viewer.snapshot().rung,2);assert.equal(f.element.currentTime,80);await f.viewer.close();
});
test('network hold preserves user pause and resumes automatically after network recovery',async()=>{
 const f=fixture();f.viewer.setStreamAvailable(true);f.viewer.setCaughtUp(true);f.buffer(20);await Promise.resolve();assert.equal(f.plays(),1);
 f.viewer.setNetworkPaused(true);assert.match(f.nodes.get('room-live-status').textContent,/keep sound steady/);f.buffer(20);await Promise.resolve();assert.equal(f.plays(),1);
 f.viewer.setNetworkPaused(false);await Promise.resolve();assert.equal(f.plays(),2);
 f.viewer.setNetworkPaused(true);f.viewer.pause();f.viewer.setNetworkPaused(false);await Promise.resolve();assert.equal(f.plays(),2);assert.equal(f.viewer.snapshot().pausedByUser,true);await f.viewer.close();
});

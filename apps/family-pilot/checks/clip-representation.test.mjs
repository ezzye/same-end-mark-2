import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const b=await build({stdin:{contents:"export {preferSmallClip,createClipRepresentationWindow} from './src/clip-representation-policy';export {createClipRenditionController} from './src/clip-rendition-controller';export {createHostRenditionAudioGate} from './src/host-rendition-audio-gate';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {preferSmallClip,createClipRepresentationWindow,createClipRenditionController,createHostRenditionAudioGate}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}};
const card=(id='one')=>({clipId:id,signature:id,issuedAtMs:Date.now(),expiresAtMs:Date.now()+180000,durationMs:30000,totalBytes:1000000,objectCount:2,manifest:{lengthBytes:1000}});
test('representation preference is conservative, audio-aware and does not admit either copy',()=>{
 const c=card(),fast=Object.freeze({estimatedBytesPerSecond:1000000,confidence:3,availableBytes:2000000,blocked:false});
 const healthy={required:true,critical:false,reserveBytesPerSecond:18000};
 assert.equal(preferSmallClip(c,fast,healthy),false);
 for(const snapshot of [{...fast,confidence:0},{...fast,availableBytes:100},{...fast,estimatedBytesPerSecond:50000},{...fast,blocked:true},{...fast,estimatedBytesPerSecond:NaN}])assert.equal(preferSmallClip(c,Object.freeze(snapshot),healthy),true);
 assert.equal(preferSmallClip(c,fast,{...healthy,critical:true}),true);
 assert.equal(preferSmallClip(c,{...fast,estimatedBytesPerSecond:140000},{required:false,critical:false,reserveBytesPerSecond:0}),false);
 assert.equal(preferSmallClip(c,{...fast,estimatedBytesPerSecond:140000},healthy),true);
 assert.equal(preferSmallClip({...c,totalBytes:4*1024*1024},{...fast,availableBytes:8*1024*1024},healthy),true);
 assert.equal(fast.availableBytes,2000000);
});
function setup(){
 let clock=0,next=1,current=true;const timers=new Map(),read=[],converted=[],published=[],cards=new Map();
 const nativeSet=globalThis.setTimeout,nativeClear=globalThis.clearTimeout;
 globalThis.setTimeout=(fn,ms)=>{const id=next++;timers.set(id,{fn,at:clock+ms});return id};globalThis.clearTimeout=id=>timers.delete(id);
 let convert=async()=>({available:true,objects:[],durationMs:30000}),reader=async c=>({card:c,parts:[Uint8Array.of(1)],manifestBytes:Uint8Array.of(2)});
 const controller=createClipRenditionController(()=>clock);
 const ctx={current:()=>current,card:id=>cards.get(id),read:async(id,signal)=>{read.push({id,signal});return reader(cards.get(id),signal)},convert:async input=>{converted.push(input);return convert(input)},publish:async(c,objects,durationMs,signal,valid)=>{assert(valid());assert(!signal.aborted);published.push(c.clipId)}};
 controller.attach(ctx);
 return {controller,ctx,cards,read,converted,published,timers,set convert(fn){convert=fn},set reader(fn){reader=fn},add(id){const c=card(id);cards.set(id,c);controller.enqueue(c);return c},advance(ms){clock+=ms;const due=[...timers].filter(([,v])=>v.at<=clock);for(const [id,v]of due){timers.delete(id);v.fn()}},lose(){current=false},close(){controller.detach();globalThis.setTimeout=nativeSet;globalThis.clearTimeout=nativeClear}};
}
test('one conversion coalesces arrivals to the newest moment and observes the host rate limit',async()=>{
 const h=setup(),d=deferred();try{
  h.convert=()=>d.promise;h.add('one');await tick();h.add('two');h.add('three');assert.equal(h.converted.length,1);
  h.convert=async()=>({available:true,objects:[],durationMs:30000});d.resolve({available:true,objects:[],durationMs:30000});await tick();
  assert.deepEqual(h.published,['one']);assert.equal(h.read.length,1);h.advance(60000);await tick();
  assert.deepEqual(h.read.map(x=>x.id),['one','three']);assert.deepEqual(h.published,['one','three']);
 }finally{h.close()}
});
test('held audio blocks optional preparation; cancellation and stale completion cannot publish',async()=>{
 const h=setup(),d=deferred();try{
  h.controller.setHeld(true);h.add('one');await tick();assert.equal(h.read.length,0);
  h.convert=()=>d.promise;h.controller.setHeld(false);await tick();assert.equal(h.converted.length,1);
  h.controller.setHeld(true);assert(h.converted[0].signal.aborted);
  d.resolve({available:true,objects:[],durationMs:30000});await tick();assert.deepEqual(h.published,[]);
  h.controller.setHeld(false);h.advance(60000);h.add('two');h.controller.detach();await tick();assert.deepEqual(h.published,[]);
 }finally{h.close()}
});
test('poisoned worker disables preparation for the page including later room attachment',async()=>{
 const h=setup();try{
  h.convert=async()=>({available:false,reason:'worker-unsettled'});h.add('one');await tick();
  h.advance(60000);h.add('two');h.controller.attach(h.ctx);h.add('three');await tick();
  assert.equal(h.converted.length,1);assert.deepEqual(h.published,[]);assert.equal(h.timers.size,0);
 }finally{h.close()}
});
test('oversized and expired clips are skipped before reading or allocating an encoder',async()=>{
 const h=setup();try{
  for(const patch of [{durationMs:40301},{totalBytes:3*1024*1024},{objectCount:25},{expiresAtMs:Date.now()-1}]){
   const c={...card(String(h.cards.size)),...patch};h.cards.set(c.clipId,c);h.controller.enqueue(c);await tick();
  }
  assert.equal(h.read.length,0);assert.equal(h.converted.length,0);
 }finally{h.close()}
});

test('the preparation grace expires on the same monotonic clock and does not reset on repeated observations',()=>{
 let now=1000;const window=createClipRepresentationWindow(()=>now),c=card();
 assert.equal(window.wait(c),5000);now=3000;assert.equal(window.wait(c),3000);now=6000;assert.equal(window.wait(c),0);now=7000;assert.equal(window.wait(c),0);
 window.clear();assert.equal(window.wait(c),5000);now=100;assert.equal(window.wait(c),0);
});

test('host audio gate requires a baseline and a later fresh advance, including after every recovery',()=>{
 let now=1000;const gate=createHostRenditionAudioGate(()=>now),healthy={required:true,failed:false,expectedEpoch:'one',epoch:'one',state:'running',edgeMs:2000,headAgeMs:100};
 assert.equal(gate.held({...healthy,epoch:undefined}),true);assert.equal(gate.held(healthy),true,'first sample is only a baseline');
 now=1100;assert.equal(gate.held(healthy),true,'stationary baseline does not admit');
 now=1200;healthy.edgeMs=2500;assert.equal(gate.held(healthy),false);
 now=2800;assert.equal(gate.held(healthy),true,'fresh wall metadata cannot renew a nonadvancing audio edge');
 now=2900;healthy.edgeMs=3000;assert.equal(gate.held(healthy),false);
 for(const patch of [{failed:true},{headAgeMs:2000},{epoch:'other'},{state:'error'},{edgeMs:1000},{edgeMs:null}]){
  assert.equal(gate.held({...healthy,...patch}),true);now+=10;assert.equal(gate.held(healthy),true,'recovery is a new baseline');
  now+=10;healthy.edgeMs+=500;assert.equal(gate.held(healthy),false);
 }
 now+=10;healthy.expectedEpoch=healthy.epoch='two';assert.equal(gate.held(healthy),true,'new epoch needs its own baseline');
 now+=10;healthy.edgeMs+=500;assert.equal(gate.held(healthy),false);
 now=2000;assert.equal(gate.held(healthy),true);assert.equal(gate.held({required:false,failed:false}),false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({stdin:{contents:"export {createClipViewer} from './src/clip-viewer';export {createStreamDirector} from './src/stream-director'",resolveDir:process.cwd(),sourcefile:'viewer-test.ts',loader:'ts'},bundle:true,format:'esm',write:false});
const {createClipViewer,createStreamDirector}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const tick=()=>new Promise(r=>setImmediate(r));
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
function setup(n=2,policy,hooks={}){
 const oldURL=globalThis.URL, created=[], revoked=[], calls=[], statuses=[], transfers=[];let peers=1, clock=1000, monotonic, busy=false, local=false;
 globalThis.URL={createObjectURL(){const x='blob:'+created.length;created.push(x);return x},revokeObjectURL(x){revoked.push(x)}};
 class Video extends EventTarget {classList={add(){},remove(){}};ended=false;src='';play(){return Promise.resolve()}pause(){}load(){}getAttribute(k){return k==='src'?(this.src||null):null}removeAttribute(){this.src=''}}
 const video=new Video(), cards=Array.from({length:n},(_,i)=>({clipId:'c'+i,totalBytes:1024,expiresAtMs:1000000,manifest:{lengthBytes:100}}));let download=async id=>{calls.push(id);return [Uint8Array.of(1)]};
 const viewer=createClipViewer({...hooks,cards:()=>cards,has:id=>hooks.has?.(id)??local,available:id=>hooks.available?.(id)??peers,download:(id,s,onProgress,localOnly)=>download(id,s,onProgress,localOnly),...(policy?{delivery:()=>policy}:{}),current:()=>true,busy:()=>busy,video,status:s=>statuses.push(s),transfer:t=>transfers.push(t),changed:hooks.changed??(()=>{}),now:()=>clock,monotonic:()=>monotonic??clock});
 return {viewer,video,cards,calls,statuses,transfers,created,revoked,set download(v){download=v},set peers(v){peers=v},set busy(v){busy=v},set local(v){local=v},set clock(v){clock=v},set monotonic(v){monotonic=v},close(){viewer.stop();globalThis.URL=oldURL}};
}
test('held original settles before a cheaper child obtains a fresh grant',async()=>{
 const first=deferred(),events=[],child={clipId:'small',totalBytes:400,expiresAtMs:1000000,manifest:{lengthBytes:100}};let progress,signal;
 const policy={decide:x=>{events.push(['decide',x]);return {allowed:true,reservationId:events.filter(e=>e[0]==='decide').length}},begin:id=>{events.push(['begin',id]);return true},settle:id=>events.push(['settle',id]),cancel(){},offerVideoContinuation:()=>({})};
 const h=setup(1,policy,{canResume:()=>true,canResumeAsset:()=>true,representationCurrent:()=>true,fallbackChild:()=>{events.push(['fallback']);return child}});
 try{h.download=(id,s,p)=>{h.calls.push(id);if(id==='c0'){signal=s;progress=p;return first.promise}return Promise.resolve([Uint8Array.of(1)])};h.viewer.start('highlights');await tick();progress({clipId:'c0',totalBytes:1024,verifiedBytes:100,remoteVerifiedBytes:100,source:'peer'});h.viewer.setAutomaticHeld(true);assert(signal.aborted);h.viewer.setAutomaticHeld(false);await tick();assert.deepEqual(h.calls,['c0']);first.reject(Error('held'));await tick();await tick();assert.deepEqual(h.calls,['c0','small']);assert(events.findIndex(x=>x[0]==='settle')<events.findIndex(x=>x[0]==='fallback'));const childDecision=events.filter(x=>x[0]==='decide')[1][1];assert.equal(childDecision.bytes,500);assert.equal(childDecision.continuation,undefined);assert.deepEqual(h.viewer.selection,{clipId:'c0'});
 }finally{h.close()}
});
test('a child that cannot reserve memory is not admitted or charged',async()=>{
 const first=deferred(),events=[],child={clipId:'small',totalBytes:400,expiresAtMs:1000000,manifest:{lengthBytes:100}};let progress;
 const policy={decide:x=>{events.push(x);return {allowed:true,reservationId:1}},begin:()=>true,settle(){},cancel(){},offerVideoContinuation:()=>undefined};
 const h=setup(1,policy,{canResume:()=>true,canResumeAsset:()=>true,representationCurrent:()=>true,fallbackChild:()=>child,canStageAsset:()=>false});
 try{h.download=(id,_s,p)=>{h.calls.push(id);progress=p;return first.promise};h.viewer.start('highlights');await tick();progress({clipId:'c0',totalBytes:1024,verifiedBytes:100,remoteVerifiedBytes:100,source:'peer'});h.viewer.setAutomaticHeld(true);first.reject(Error('held'));await tick();h.viewer.setAutomaticHeld(false);await tick();assert.deepEqual(h.calls,['c0']);assert.equal(events.length,1)}finally{h.close()}
});

test('a playing clip cannot remain attributed to a replacement card with the same ID',async()=>{
 const h=setup(1,undefined,{clickOnly:true,prepareOnly:true});h.cards[0].signature='first';h.cards[0].sourceKey='first-source';
 try{h.viewer.request('c0','play');for(let i=0;i<8&&!h.viewer.selection;i++)await tick();for(let i=0;i<8&&!h.created.length;i++)await tick();assert(h.created.length);h.cards[0]={...h.cards[0],signature:'second',sourceKey:'second-source'};h.viewer.observe();assert.deepEqual(h.revoked,['blob:0']);assert.equal(h.viewer.selection,undefined)}finally{h.close()}
});

test('an expired signed card clears its owned player before its wall timer',async()=>{
 const h=setup(1,undefined,{clickOnly:true,prepareOnly:true});h.cards[0].signature='signed-source-card';h.cards[0].sourceKey='source';h.cards[0].expiresAtMs=2000;
 try{h.viewer.request('c0','play');for(let i=0;i<8&&!h.created.length;i++)await tick();assert(h.created.length);h.clock=2001;h.viewer.observe();assert.deepEqual(h.revoked,['blob:0']);assert.equal(h.viewer.selection,undefined)}finally{h.close()}
});

test('manual Get exposes queued and active states, suppresses repeats and permits retry after failure',async()=>{
 const first=deferred(), second=deferred(), h=setup(2,undefined,{clickOnly:true,prepareOnly:true});
 try{
  h.busy=true;h.download=id=>{h.calls.push(id);return h.calls.length===1?first.promise:second.promise};
  h.viewer.request('c0','get');assert.equal(h.viewer.manualGetState('c0'),'queued');assert.equal(h.viewer.manualGetState('c1'),undefined);
  h.viewer.request('c0','get');await tick();assert.deepEqual(h.calls,[]);
  h.busy=false;h.viewer.reattach();await tick();assert.deepEqual(h.calls,['c0']);assert.equal(h.viewer.manualGetState('c0'),'preparing');
  h.viewer.request('c0','get');assert.deepEqual(h.calls,['c0']);first.reject(Error('unavailable'));await tick();assert.equal(h.viewer.manualGetState('c0'),undefined);
  h.viewer.request('c0','get');assert.equal(h.viewer.manualGetState('c0'),'queued');await tick();assert.deepEqual(h.calls,['c0','c0']);assert.equal(h.viewer.manualGetState('c0'),'preparing');second.reject(Error('unavailable'));await tick();assert.equal(h.viewer.manualGetState('c0'),undefined);
 }finally{h.close()}
});

test('manual Get wakes after room busy clears even when automatic viewing is off',async()=>{
 const h=setup(1,undefined,{clickOnly:true,prepareOnly:true});
 try{
  h.busy=true;h.download=id=>{h.calls.push(id);return new Promise(()=>{})};
  h.viewer.request('c0','get');await tick();assert.equal(h.viewer.manualGetState('c0'),'queued');assert.deepEqual(h.calls,[]);
  h.busy=false;h.viewer.observe();await tick();assert.deepEqual(h.calls,['c0']);assert.equal(h.viewer.manualGetState('c0'),'preparing');
 }finally{h.close()}
});

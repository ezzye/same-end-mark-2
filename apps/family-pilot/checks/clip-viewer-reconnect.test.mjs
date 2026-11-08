import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const bundle=await build({entryPoints:['src/clip-viewer.ts'],bundle:true,format:'esm',write:false});
const {createClipViewer}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text+'\n//# sourceURL=clip-viewer-reconnect.bundle.mjs').toString('base64'));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const settle=async()=>{await tick();await tick();await tick()};
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};

function fixture(){
 const originalURL=globalThis.URL,calls=[],resumeActions=[];let clock=1000,busy=false,resumable=true;const unavailable=new Set();
 globalThis.URL={createObjectURL:()=>`blob:manual-${calls.length}`,revokeObjectURL(){}};
 class Video extends EventTarget {
  classList={add(){},remove(){}};src='';ended=false;plays=0;
  play(){this.plays++;return Promise.resolve()}
  pause(){}load(){}
  getAttribute(name){return name==='src'?(this.src||null):null}
  removeAttribute(){this.src=''}
 }
 const video=new Video(),cards=['first','chosen','newer'].map((clipId,i)=>({clipId,issuedAtMs:i+1,totalBytes:1024,expiresAtMs:100000,manifest:{lengthBytes:100}}));
 const viewer=createClipViewer({canResume:()=>resumable,discardResume:id=>resumeActions.push(['discard',id]),retainResumeFor:id=>resumeActions.push(['retain',id]),cards:()=>cards,has:()=>false,available:id=>unavailable.has(id)?0:1,current:()=>true,busy:()=>busy,
  download:(id,signal,progress)=>{const item={id,signal,progress,...deferred()};calls.push(item);return item.promise},
  video,status(){},transfer(){},changed(){},now:()=>clock,monotonic:()=>clock});
 viewer.start('pictures');
 return {viewer,video,calls,cards,resumeActions,unavailable,set resumable(value){resumable=value},set busy(value){busy=value},set clock(value){clock=value},
  close(){viewer.stop();for(const item of calls)item.resolve([Uint8Array.of(1)]);globalThis.URL=originalURL}};
}

for(const action of ['play','get'])test(`reconnect preserves active manual ${action} in picture mode`,async()=>{
 const h=fixture();try{
  h.viewer.request('chosen',action);await settle();assert.equal(h.calls.length,1);
  h.viewer.suspend();assert.equal(h.calls[0].signal.aborted,true);h.viewer.reattach();
  h.calls[0].reject(new DOMException('Old transfer aborted','AbortError'));await settle();
  assert.deepEqual(h.calls.map(call=>call.id),['chosen','chosen']);
  h.calls[1].resolve([Uint8Array.of(1)]);await settle();
  assert.equal(h.video.plays,action==='play'?1:0);
 }finally{h.close()}
});

test('queued manual choice wins over the interrupted request on reconnect',async()=>{
 const h=fixture();try{
  h.viewer.request('first','play');await settle();
  h.viewer.request('chosen','get');h.viewer.suspend();h.viewer.reattach();
  h.calls[0].reject(new DOMException('Old transfer aborted','AbortError'));await settle();
  assert.deepEqual(h.calls.map(call=>call.id),['first','chosen']);
  h.calls[1].resolve([Uint8Array.of(1)]);await settle();assert.equal(h.video.plays,0);
 }finally{h.close()}
});

test('new manual choice during reconnect replaces the retained request',async()=>{
 const h=fixture();try{
  h.viewer.request('first','get');await settle();h.viewer.suspend();
  h.viewer.request('newer','play');h.viewer.reattach();
  h.calls[0].reject(new DOMException('Old transfer aborted','AbortError'));await settle();
  assert.deepEqual(h.calls.map(call=>call.id),['first','newer']);
  h.calls[1].resolve([Uint8Array.of(1)]);await settle();assert.equal(h.video.plays,1);
 }finally{h.close()}
});

test('a newer explicit audio choice supersedes the reconnecting manual video',async()=>{
 const h=fixture();try{
  h.viewer.request('chosen','play');await settle();h.viewer.suspend();h.viewer.setHeld(true);h.viewer.reattach();
  h.calls[0].reject(new DOMException('Old transfer aborted','AbortError'));await settle();assert.equal(h.calls.length,1);
  h.viewer.setHeld(false);await settle();assert.equal(h.calls.length,1);
  h.viewer.request('chosen','play');await settle();assert.deepEqual(h.calls.map(call=>call.id),['chosen','chosen']);
  h.calls[1].resolve([Uint8Array.of(1)]);await settle();
 }finally{h.close()}
});

for(const stop of ['stop','skip'])test(`${stop} during reconnect removes the retained manual request`,async()=>{
 const h=fixture();try{
  h.viewer.request('chosen','play');await settle();h.viewer.suspend();
  if(stop==='stop')h.viewer.stop();else h.viewer.request('chosen','skip');
  h.viewer.reattach();h.calls[0].reject(new DOMException('Old transfer aborted','AbortError'));await settle();
  assert.equal(h.calls.length,1);assert.equal(h.video.plays,0);
 }finally{h.close()}
});

test('expired queued manual choice is not restored after reconnect',async()=>{
 const h=fixture();try{
  h.busy=true;h.viewer.request('chosen','play');await settle();assert.equal(h.calls.length,0);
  h.clock=100000;h.viewer.suspend();h.busy=false;h.viewer.reattach();await settle();
  assert.equal(h.calls.length,0);assert.equal(h.video.plays,0);
 }finally{h.close()}
});


test('explicit skip and stop discard staged work, and manual choices retain only their own clip',()=>{
 const h=fixture();try{h.viewer.request('chosen','get');h.viewer.request('chosen','skip');h.viewer.request('newer','play');h.viewer.stop();assert.deepEqual(h.resumeActions,[['retain','chosen'],['discard','chosen'],['retain','newer'],['discard',undefined]])}finally{h.close()}
});


test('a progressing automatic clip survives hold, a newer arrival and reconnect before the latest follows',async()=>{
 const h=fixture();try{
  h.cards.splice(1);h.viewer.start('highlights');await settle();assert.deepEqual(h.calls.map(c=>c.id),['first']);
  h.calls[0].progress({clipId:'first',verifiedBytes:100,totalBytes:1024,source:'peer',remoteVerifiedBytes:100});
  h.cards.push({clipId:'newest',issuedAtMs:10,totalBytes:1024,expiresAtMs:100000,manifest:{lengthBytes:100}});h.viewer.observe();h.viewer.setAutomaticHeld(true);h.viewer.suspend();h.calls[0].reject(new DOMException('reconnect','AbortError'));await settle();h.viewer.reattach();h.viewer.setAutomaticHeld(false);await settle();
  assert.deepEqual(h.calls.map(c=>c.id),['first','first']);h.calls[1].resolve([Uint8Array.of(1)]);await settle();h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await settle();assert.deepEqual(h.calls.map(c=>c.id),['first','first','newest']);
 }finally{h.close()}
});


for(const cause of ['expiry','unavailable'])test(`a ${cause} resumed clip yields to an available newer clip`,async()=>{
 const h=fixture();try{h.cards.splice(1);h.viewer.start('highlights');await settle();h.calls[0].progress({clipId:'first',verifiedBytes:100,totalBytes:1024,source:'peer',remoteVerifiedBytes:100});h.cards.push({clipId:'newest',issuedAtMs:10,totalBytes:1024,expiresAtMs:100000,manifest:{lengthBytes:100}});h.viewer.observe();h.viewer.setAutomaticHeld(true);h.calls[0].reject(new DOMException('held','AbortError'));await settle();if(cause==='expiry')h.resumable=false;else h.unavailable.add('first');h.viewer.setAutomaticHeld(false);await settle();assert.deepEqual(h.calls.map(c=>c.id),['first','newest']);}finally{h.close()}
});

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
 const viewer=createClipViewer({...hooks,cards:()=>cards,has:id=>hooks.has?.(id)??local,available:id=>hooks.available?.(id)??peers,download:(id,s,onProgress,localOnly,options)=>download(id,s,onProgress,localOnly,options),...(policy?{delivery:()=>policy}:{}),current:()=>hooks.current?.()??true,busy:()=>busy,video,status:s=>statuses.push(s),transfer:t=>transfers.push(t),changed:hooks.changed??(()=>{}),now:()=>clock,monotonic:()=>monotonic??clock});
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

test('Get another video preserves the playing or paused selection through retrieval and replacement',async()=>{
 const b=deferred(), c=deferred(), positions=[], h=setup(3,undefined,{clickOnly:true,prepareOnly:true,localPlaybackCurrent:()=>true,viewingPosition:(...args)=>positions.push(args)});
 try{
  h.download=id=>{h.calls.push(id);return id==='c0'?Promise.resolve([Uint8Array.of(1)]):id==='c1'?b.promise:c.promise};
  h.viewer.request('c0','play');await tick();await tick();assert.equal(h.viewer.selection.clipId,'c0');
  const url=h.video.src, positionCalls=positions.length;h.video.currentTime=7;h.video.muted=false;h.video.paused=true;
  h.viewer.request('c1','get');await tick();assert.equal(h.video.src,url);assert.equal(h.video.currentTime,7);assert.equal(h.video.muted,false);assert.deepEqual(h.revoked,[]);assert.deepEqual(h.calls,['c0','c1']);
  h.viewer.request('c2','get');await tick();assert.equal(h.video.src,url);assert.deepEqual(h.calls,['c0','c1']);b.resolve([Uint8Array.of(2)]);await tick();await tick();assert.deepEqual(h.calls,['c0','c1','c2']);assert.equal(h.video.src,url);
  c.resolve([Uint8Array.of(3)]);await tick();await tick();assert.equal(h.video.src,url);assert.deepEqual(h.revoked,[]);assert.equal(h.viewer.selection.clipId,'c0');assert.equal(positions.length,positionCalls);
 }finally{h.close()}
});

test('Get waits behind a pending deliberate Play without cancelling it',async()=>{
 const a=deferred(), b=deferred(), h=setup(2,undefined,{clickOnly:true,prepareOnly:true,localPlaybackCurrent:()=>true});
 try{
  h.busy=true;h.download=id=>{h.calls.push(id);return id==='c0'?a.promise:b.promise};
  h.viewer.request('c0','play');h.viewer.request('c1','get');h.busy=false;h.viewer.observe();await tick();assert.deepEqual(h.calls,['c0']);
  a.resolve([Uint8Array.of(1)]);await tick();await tick();assert.equal(h.viewer.selection.clipId,'c0');assert.deepEqual(h.calls,['c0','c1']);const url=h.video.src;
  b.resolve([Uint8Array.of(2)]);await tick();assert.equal(h.video.src,url);assert.equal(h.viewer.selection.clipId,'c0');
 }finally{h.close()}
});

test('progressive Get cannot mount over a selected video',async()=>{
 const oldMediaSource=globalThis.MediaSource, b=deferred();let fragment;
 globalThis.MediaSource=class extends EventTarget {static isTypeSupported(){return true}};
 const h=setup(2,undefined,{clickOnly:true,prepareOnly:true,localPlaybackCurrent:()=>true,progressive:()=>true});
 try{
  h.download=(id,_signal,_progress,_local,options)=>{h.calls.push(id);if(id==='c0')return Promise.resolve([Uint8Array.of(1)]);fragment=options.onVerifiedFragment;return b.promise};
  h.viewer.request('c0','play');await tick();await tick();const url=h.video.src;
  h.viewer.request('c1','get');await tick();fragment(Uint8Array.of(2),0,{mime:'video/mp4'});assert.equal(h.video.src,url);assert.deepEqual(h.revoked,[]);
  b.resolve([Uint8Array.of(2)]);await tick();assert.equal(h.video.src,url);assert.equal(h.viewer.selection.clipId,'c0');
 }finally{h.close();globalThis.MediaSource=oldMediaSource}
});

test('explicit Play switches away from an existing player during a queued Get',async()=>{
 const b=deferred(), h=setup(2,undefined,{clickOnly:true,prepareOnly:true,localPlaybackCurrent:()=>true});
 try{
  h.download=id=>{h.calls.push(id);return id==='c0'?Promise.resolve([Uint8Array.of(1)]):b.promise};
  h.viewer.request('c0','play');await tick();await tick();const url=h.video.src;
  h.viewer.request('c1','get');await tick();h.viewer.request('c1','play');assert.equal(h.video.src,'');assert.deepEqual(h.revoked,[url]);
  b.resolve([Uint8Array.of(2)]);await tick();await tick();assert.equal(h.viewer.selection.clipId,'c1');assert.notEqual(h.video.src,url);
 }finally{h.close()}
});

test('reentrant Get during admission retains the later request and current player',async()=>{
 const b=deferred(), c=deferred();let viewer, reentered=false;
 const h=setup(3,undefined,{clickOnly:true,prepareOnly:true,localPlaybackCurrent:()=>true,retainResumeFor:id=>{if(id==='c1'&&!reentered){reentered=true;viewer.request('c2','get')}}});viewer=h.viewer;
 try{
  h.download=id=>{h.calls.push(id);return id==='c0'?Promise.resolve([Uint8Array.of(1)]):id==='c1'?b.promise:c.promise};
  viewer.request('c0','play');await tick();await tick();const url=h.video.src;
  viewer.request('c1','get');await tick();assert.equal(viewer.manualGetState('c2'),'queued');assert.deepEqual(h.calls,['c0','c1']);
  b.resolve([Uint8Array.of(2)]);await tick();await tick();assert.deepEqual(h.calls,['c0','c1','c2']);c.resolve([Uint8Array.of(3)]);await tick();assert.equal(h.video.src,url);assert.equal(viewer.selection.clipId,'c0');
 }finally{h.close()}
});

test('Get preempts unrelated automatic preparation when no player needs protection',async()=>{
 const automatic=deferred(), manual=deferred(), h=setup(2,undefined,{clickOnly:true,prepareOnly:true});let signal;
 try{
  h.download=(id,s,_progress,_local,options)=>{h.calls.push(id);if(id==='c1'){assert.equal(options,undefined);signal=s;return automatic.promise}assert.deepEqual(options,{deliberate:true});return manual.promise};
  h.viewer.start('highlights');await tick();assert.deepEqual(h.calls,['c1']);
  h.viewer.request('c0','get');assert.equal(signal.aborted,true);automatic.reject(Error('cancelled'));await tick();await tick();assert.deepEqual(h.calls,['c1','c0']);manual.resolve([Uint8Array.of(1)]);await tick();
 }finally{h.close()}
});

test('Get preempts automatic preparation without invalidating a separate player',async()=>{
 const automatic=deferred(), manual=deferred();let allowAuto=false, signal;
 const h=setup(3,undefined,{clickOnly:true,prepareOnly:true,localPlaybackCurrent:()=>true,has:id=>id==='c0',available:id=>id==='c2'?(allowAuto?1:0):0});
 try{
  h.download=(id,s)=>{h.calls.push(id);if(id==='c0')return Promise.resolve([Uint8Array.of(1)]);if(id==='c2'){signal=s;return automatic.promise}return manual.promise};
  h.viewer.start('highlights');h.viewer.request('c0','play');await tick();await tick();const url=h.video.src;
  allowAuto=true;h.viewer.observe();await tick();assert.deepEqual(h.calls,['c0','c2']);
  h.viewer.request('c1','get');assert.equal(signal.aborted,true);assert.equal(h.video.src,url);automatic.reject(Error('cancelled'));await tick();await tick();assert.deepEqual(h.calls,['c0','c2','c1']);
  manual.resolve([Uint8Array.of(1)]);await tick();assert.equal(h.video.src,url);assert.equal(h.viewer.selection.clipId,'c0');
 }finally{h.close()}
});

test('cancelling another Get preserves paused playback and suppresses its late completion',async()=>{
 const b=deferred(), h=setup(2,undefined,{clickOnly:true,prepareOnly:true,localPlaybackCurrent:()=>true});let signal;
 try{
  h.download=(id,s)=>{h.calls.push(id);if(id==='c0')return Promise.resolve([Uint8Array.of(1)]);signal=s;return b.promise};
  h.viewer.request('c0','play');await tick();await tick();const url=h.video.src;h.video.currentTime=4;h.video.muted=false;h.video.paused=true;
  h.viewer.request('c1','get');await tick();assert.equal(h.viewer.cancelGet(),true);assert.equal(signal.aborted,true);assert.equal(h.video.src,url);assert.equal(h.video.currentTime,4);assert.equal(h.video.muted,false);
  b.resolve([Uint8Array.of(2)]);await tick();assert.equal(h.video.src,url);assert.equal(h.viewer.selection.clipId,'c0');assert.equal(h.viewer.cancelGet(),false);
  h.viewer.stop();assert.equal(h.video.src,'');assert.deepEqual(h.revoked,[url]);
 }finally{h.close()}
});

test('cancelling queued Get leaves pending deliberate Play intact',async()=>{
 const a=deferred(), h=setup(2,undefined,{clickOnly:true,prepareOnly:true,localPlaybackCurrent:()=>true});
 try{h.busy=true;h.download=id=>{h.calls.push(id);return a.promise};h.viewer.request('c0','play');h.viewer.request('c1','get');assert.equal(h.viewer.cancelGet(),true);h.busy=false;h.viewer.observe();await tick();assert.deepEqual(h.calls,['c0']);a.resolve([Uint8Array.of(1)]);await tick();assert.equal(h.viewer.selection.clipId,'c0')}finally{h.close()}
});

test('cancelled Get is not immediately rediscovered automatically and can be retried manually',async()=>{
 const first=deferred(), retry=deferred();let signal, enabled=false;
 const h=setup(2,undefined,{clickOnly:true,prepareOnly:true,localPlaybackCurrent:()=>true,has:id=>id==='c0',available:id=>id==='c1'&&enabled?1:0});
 try{
  h.download=(id,s)=>{h.calls.push(id);if(id==='c0')return Promise.resolve([Uint8Array.of(1)]);signal=s;return h.calls.filter(x=>x==='c1').length===1?first.promise:retry.promise};
  h.viewer.start('highlights');h.viewer.request('c0','play');await tick();await tick();enabled=true;
  h.viewer.request('c1','get');await tick();assert.equal(h.viewer.cancelGet(),true);assert(signal.aborted);first.reject(Error('cancelled'));await tick();await tick();assert.deepEqual(h.calls,['c0','c1']);
  h.viewer.request('c1','get');await tick();assert.deepEqual(h.calls,['c0','c1','c1']);retry.resolve([Uint8Array.of(2)]);await tick();
 }finally{h.close()}
});

test('Get waits for an in-flight progressively mounted Play and preserves it',async()=>{
 const oldMediaSource=globalThis.MediaSource,a=deferred(),b=deferred();let fragmentA, signalA;
 globalThis.MediaSource=class extends EventTarget {static isTypeSupported(){return true}};
 const h=setup(2,undefined,{clickOnly:true,prepareOnly:true,localPlaybackCurrent:()=>true,progressive:()=>true});
 try{
  h.download=(id,s,_progress,_local,options)=>{h.calls.push(id);assert.equal(options?.deliberate,true);if(id==='c0'){signalA=s;fragmentA=options.onVerifiedFragment;return a.promise}return b.promise};
  h.viewer.request('c0','play');await tick();fragmentA(Uint8Array.of(1),0,{mime:'video/mp4'});const url=h.video.src;assert(url);
  h.video.currentTime=5;h.video.muted=false;h.viewer.request('c1','get');await tick();assert.equal(signalA.aborted,false);assert.deepEqual(h.calls,['c0']);assert.equal(h.video.src,url);
  a.resolve([Uint8Array.of(1)]);await tick();await tick();assert.deepEqual(h.calls,['c0','c1']);b.resolve([Uint8Array.of(2)]);await tick();assert.equal(h.video.src,url);assert.equal(h.video.currentTime,5);assert.equal(h.video.muted,false);assert.equal(h.viewer.selection.clipId,'c0');
 }finally{h.close();globalThis.MediaSource=oldMediaSource}
});

test('promoting progressive Get to Play restores saved offset without an unsolicited start',async()=>{
 const oldMediaSource=globalThis.MediaSource, transfer=deferred();let fragment,plays=0;
 globalThis.MediaSource=class extends EventTarget {static isTypeSupported(){return true}};
 const h=setup(1,undefined,{clickOnly:true,prepareOnly:true,localPlaybackCurrent:()=>true,progressive:()=>true,viewingPosition:(_id,_asset,_duration,_expires,time)=>time===undefined?8:undefined,programmeReady(){}});
 h.cards[0].durationMs=30000;h.cards[0].manifest.sha256='a'.repeat(64);h.video.duration=30;h.video.currentTime=0;h.video.play=()=>{plays++;return Promise.resolve()};
 try{h.download=(_id,_signal,_progress,_local,options)=>{fragment=options.onVerifiedFragment;return transfer.promise};h.viewer.request('c0','get');await tick();fragment(Uint8Array.of(1),0,{mime:'video/mp4'});h.video.dispatchEvent(new Event('loadedmetadata'));assert.equal(h.video.currentTime,0);h.viewer.request('c0','play');assert.equal(h.video.currentTime,8);assert.equal(plays,0);transfer.resolve([Uint8Array.of(1)]);await tick()}finally{h.close();globalThis.MediaSource=oldMediaSource}
});


function selectedChild(hooks={}){
 const child={clipId:'small',totalBytes:400,expiresAtMs:1000000,manifest:{lengthBytes:100,sha256:'child'}};
 const h=setup(1,undefined,{
  localPlaybackCurrent:()=>true,clickOnly:true,prepareOnly:true,
  representation:()=>child,
  representationCurrent:(id,asset)=>id==='c0'&&(asset===child||asset===h.cards[0]),
  ...hooks
 });
 h.cards[0].manifest.sha256='original';
 h.cards[0].signature='parent';
 return h;
}

for(const action of ['play','get','auto'])test(`a rejected selected child falls back to the verified original for ${action}`,async()=>{
 const h=selectedChild();
 let plays=0;
 h.video.play=()=>{plays++;return Promise.resolve()};
 try{
  h.download=async id=>{
   h.calls.push(id);
   if(id==='small')throw Error('child unavailable');
   return [Uint8Array.of(1)];
  };
  if(action==='auto')h.viewer.start('highlights');else h.viewer.request('c0',action);
  await tick();
  assert.deepEqual(h.calls,['small','c0']);
  assert.equal(plays,action==='play'?1:0);
  if(action==='play')assert.equal(h.viewer.selectedVideoManifest('c0'),'original');
  assert.equal(h.viewer.manualGetFailed('c0'),false);
 }finally{h.close()}
});

test('a failed original fallback does not replay the rendition selector',async()=>{
 const failures=[],h=selectedChild({playbackFailed:(...x)=>failures.push(x)});
 try{
  h.download=async id=>{h.calls.push(id);throw Error('unavailable')};
  h.viewer.request('c0','play');await tick();
  assert.deepEqual(h.calls,['small','c0']);
  assert.deepEqual(failures,[['c0','transfer']]);
  assert.equal(h.created.length,0);
 }finally{h.close()}
});

for(const end of ['settle','cancel','skip','expire','replace','session'])test(`a stalled child respects the original fallback fence through ${end}`,async()=>{
 let online=true,stall,signal;
 const h=selectedChild({current:()=>online}),originalTimer=globalThis.setTimeout,first=deferred();
 globalThis.setTimeout=(fn,delay,...args)=>{
  if(delay===40000){stall=fn;return 0}
  return originalTimer(fn,delay,...args);
 };
 try{
  h.download=(id,s)=>{
   h.calls.push(id);
   if(id==='small'){signal=s;return first.promise}
   return Promise.resolve([Uint8Array.of(1)]);
  };
  h.viewer.request('c0','get');await tick();
  stall();
  assert(signal.aborted);
  assert.deepEqual(h.calls,['small'],'the original needs a settled child transfer slot');
  if(end==='cancel')assert(h.viewer.cancelGet());
  if(end==='skip')h.viewer.request('c0','skip');
  if(end==='expire')h.clock=1000001;
  if(end==='replace')h.cards[0]={...h.cards[0],signature:'replacement'};
  if(end==='session')online=false;
  first.resolve([Uint8Array.of(2)]);
  await tick();
  assert.deepEqual(h.calls,end==='settle'?['small','c0']:['small']);
  assert.equal(h.created.length,0);
 }finally{h.close();globalThis.setTimeout=originalTimer}
});


test('an unavailable signed child cannot keep the current original from retrieval',async()=>{
 let childCurrent=true;
 const h=selectedChild({representationCurrent:(id,asset)=>id==='c0'&&(asset.clipId===id||childCurrent)});
 const transfer=deferred();
 try{
  h.download=(id)=>{h.calls.push(id);return id==='small'?transfer.promise:Promise.resolve([Uint8Array.of(1)])};
  h.viewer.request('c0','play');await tick();
  childCurrent=false;
  transfer.reject(Error('rendition departed'));await tick();
  assert.deepEqual(h.calls,['small','c0']);
  assert.equal(h.viewer.selectedVideoManifest('c0'),'original');
 }finally{h.close()}
});

test('a progressive child decoder failure drains the transfer before trying the complete original',async()=>{
 const oldMediaSource=globalThis.MediaSource,transfer=deferred();
 let source,fragment,signal,parentOptions;
 globalThis.MediaSource=class extends EventTarget {
  constructor(){super();source=this}
  static isTypeSupported(){return true}
  addSourceBuffer(){throw Error('decoder unavailable')}
 };
 const h=selectedChild({progressive:()=>true,programmeReady(){}});
 try{
  h.download=(id,s,_progress,_local,options)=>{
   h.calls.push(id);
   if(id==='small'){signal=s;fragment=options.onVerifiedFragment;return transfer.promise}
   parentOptions=options;
   return Promise.resolve([Uint8Array.of(1)]);
  };
  h.viewer.request('c0','play');await tick();
  fragment(Uint8Array.of(2),0,{mime:'video/mp4'});
  source.dispatchEvent(new Event('sourceopen'));
  assert(signal.aborted);
  assert.equal(h.video.src,'');
  assert.deepEqual(h.calls,['small']);
  transfer.resolve([Uint8Array.of(2)]);await tick();
  assert.deepEqual(h.calls,['small','c0']);
  assert.deepEqual(parentOptions,{deliberate:true});
  assert.equal(h.viewer.selectedVideoManifest('c0'),'original');
 }finally{h.close();globalThis.MediaSource=oldMediaSource}
});

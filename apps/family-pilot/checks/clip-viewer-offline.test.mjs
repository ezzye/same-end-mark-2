import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const b=await build({entryPoints:['src/clip-viewer.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createClipViewer}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
const tick=()=>new Promise(r=>setImmediate(r));
function rig(overrides={}){
 const old=globalThis.URL,created=[],revoked=[],reads=[];globalThis.URL={createObjectURL(){const url=`blob:${created.length}`;created.push(url);return url},revokeObjectURL(url){revoked.push(url)}};
 let connected=true,authorized=true,local=true,now=1000,remote=0,plays=0,bookmark;const statuses=[];
 class Video extends EventTarget{classList={add(){},remove(){}};paused=true;ended=false;src='';currentTime=0;duration=1;play(){plays++;this.paused=false;return Promise.resolve()}pause(){this.paused=true}load(){}getAttribute(){return this.src||null}removeAttribute(){this.src=''}}
 const video=new Video(),card={clipId:'one',expiresAtMs:100000,durationMs:1000,signature:'signed',manifest:{sha256:'manifest',lengthBytes:1},totalBytes:1};const cards=[card];let read=async()=>[Uint8Array.of(1)];
 const viewer=createClipViewer({clickOnly:true,prepareOnly:true,localPlaybackCurrent:()=>authorized,current:()=>connected,cards:()=>cards,has:()=>local,available:()=>0,download:async()=>{remote++;throw Error('unexpected network')},viewingPosition:()=>bookmark,programmeReady:undefined,downloadVerifiedLocal:(postId,assetId,signal)=>{reads.push({postId,assetId,signal});return read(assetId,signal)},video,status(text){statuses.push(text)},transfer(){},changed(){},now:()=>now,...overrides});
 viewer.start('highlights');
 return {viewer,video,card,cards,statuses,reads,created,revoked,get remote(){return remote},get plays(){return plays},disconnect(){connected=false;viewer.suspend()},set authorized(v){authorized=v},set local(v){local=v},set now(v){now=v},set read(v){read=v},set bookmark(v){bookmark=v},close(){viewer.stop();globalThis.URL=old}};
}
test('offline prepared clip waits for explicit play and uses verified local reader only',async()=>{const h=rig();try{h.disconnect();await tick();assert.equal(h.reads.length,0);assert.equal(h.plays,0);h.viewer.request('one','play');await tick();assert.equal(h.reads.length,1);assert.equal(h.remote,0);assert.equal(h.plays,1);assert.equal(h.created.length,1);h.video.pause();h.video.dispatchEvent(new Event('pause'));assert.equal(h.viewer.userPaused,true);h.viewer.reattach();assert.equal(h.video.paused,true);assert.equal(h.plays,1)}finally{h.close()}});
test('offline play fails closed for missing, expired or unauthorised content',async()=>{for(const failure of ['missing','expired','authority']){const h=rig();try{h.disconnect();if(failure==='missing')h.local=false;if(failure==='expired')h.now=100001;if(failure==='authority')h.authorized=false;h.viewer.request('one','play');await tick();assert.equal(h.reads.length,0,failure);assert.equal(h.created.length,0,failure);assert.equal(h.remote,0,failure)}finally{h.close()}}});
test('cancelled, expired or revoked delayed local reads cannot mount',async()=>{for(const failure of ['stop','expire','authority','changed']){const h=rig();try{h.disconnect();let resolve;h.read=()=>new Promise(r=>resolve=r);h.viewer.request('one','play');if(failure==='stop')h.viewer.stop();if(failure==='expire')h.now=100001;if(failure==='authority')h.authorized=false;if(failure==='changed')h.card.signature='changed';resolve([Uint8Array.of(1)]);await tick();assert.equal(h.created.length,0,failure);assert.equal(h.plays,0,failure);assert.equal(h.remote,0,failure)}finally{h.close()}}});

test('offline skip cancels an in-flight saved read and its late result cannot play',async()=>{const h=rig();try{h.disconnect();let resolve;h.read=()=>new Promise(r=>resolve=r);h.viewer.request('one','play');h.viewer.request('one','skip');assert(h.reads[0].signal.aborted);resolve([Uint8Array.of(1)]);await tick();assert.equal(h.created.length,0);assert.equal(h.plays,0)}finally{h.close()}});

test('different offline choice cancels earlier read and requests a truthful retry',async()=>{const h=rig();try{h.cards.push({...h.card,clipId:'two'});h.disconnect();let resolve;h.read=()=>new Promise(r=>resolve=r);h.viewer.request('one','play');h.viewer.request('two','play');assert(h.reads[0].signal.aborted);assert.match(h.statuses.at(-1),/Choose Play again/);resolve([Uint8Array.of(1)]);await tick();assert.equal(h.plays,0);h.read=async()=>[Uint8Array.of(2)];h.viewer.request('two','play');await tick();assert.equal(h.reads.at(-1).postId,'two');assert.equal(h.plays,1)}finally{h.close()}});

test('paused local restore uses verified bytes and never starts playback',async()=>{
 const h=rig();try{
  h.bookmark=.4;h.viewer.restorePausedLocal('one','manifest');await tick();
  assert.equal(h.reads.length,1);assert.equal(h.remote,0);assert.equal(h.plays,0);
  assert.equal(h.viewer.playbackSelection.clipId,'one');
  h.video.dispatchEvent(new Event('loadedmetadata'));h.video.dispatchEvent(new Event('canplay'));await tick();assert.equal(h.video.currentTime,.4);assert.equal(h.plays,0);
  h.disconnect();h.viewer.request('one','play');await tick();assert.equal(h.plays,1);
 }finally{h.close()}
});
test('paused local restore rejects wrong identity and cancels stale reads',async()=>{
 for(const failure of ['wrong','cancel','scope','expire','changed','explicit']){const h=rig();try{
  let resolve,visible=true;h.read=()=>new Promise(r=>resolve=r);
  const cancel=h.viewer.restorePausedLocal('one',failure==='wrong'?'other':'manifest',()=>visible);
  if(failure==='wrong'){assert.equal(h.reads.length,0);continue}
  if(failure==='cancel')cancel();if(failure==='scope')visible=false;if(failure==='expire')h.now=100001;if(failure==='changed')h.card.signature='changed';
  if(failure==='explicit')h.viewer.request('one','skip');
  resolve([Uint8Array.of(1)]);await tick();assert.equal(h.created.length,0,failure);assert.equal(h.plays,0,failure);assert.equal(h.remote,0,failure);
 }finally{h.close()}}
});
test('duplicate restores share a local read and cancellation revokes a mounted preview',async()=>{
 const h=rig();try{let resolve;h.read=()=>new Promise(r=>resolve=r);const cancel=h.viewer.restorePausedLocal('one','manifest');h.viewer.restorePausedLocal('one','manifest');assert.equal(h.reads.length,1);resolve([Uint8Array.of(1)]);await tick();assert.equal(h.created.length,1);cancel();assert.deepEqual(h.revoked,['blob:0']);assert.equal(h.plays,0)}finally{h.close()}
});

test('preview status distinguishes busy and failed reads, and mounted preview is not playing ownership',async()=>{
 let resolveTransfer;const h=rig({has:id=>id==='one',available:id=>id==='two'?1:0,download:()=>new Promise(r=>resolveTransfer=r)});
 try{
  h.bookmark=.4;h.viewer.restorePausedLocal('one','manifest');assert.equal(h.viewer.pausedPreviewStatus.state,'reading');await tick();
  assert.equal(h.viewer.pausedPreviewPost,'one');assert.equal(h.viewer.pausedPreviewStatus.state,'mounted');assert.equal(h.viewer.ownership,undefined);assert.equal(h.viewer.debugSnapshot().ownership,null);assert.equal(h.viewer.hasManualIntent,false);
  h.cards.push({...h.card,clipId:'two'});h.viewer.observe();await tick();assert.equal(h.viewer.ownership.phase,'fetching');assert.equal(h.viewer.pausedPreviewPost,'one');assert.equal(h.plays,0);
  resolveTransfer([Uint8Array.of(2)]);await tick();assert.equal(h.viewer.pausedPreviewPost,'one');assert.equal(h.viewer.ownership,undefined);
 }finally{h.close()}
 const busy=rig();try{let resolve;busy.read=()=>new Promise(r=>resolve=r);busy.viewer.restorePausedLocal('one','manifest');busy.viewer.restorePausedLocal('other','manifest');assert.equal(busy.viewer.pausedPreviewStatus.state,'busy');resolve([Uint8Array.of(1)]);await tick()}finally{busy.close()}
 const failed=rig();try{failed.read=async()=>{throw Error('disk')};failed.viewer.restorePausedLocal('one','manifest');await tick();assert.equal(failed.viewer.pausedPreviewStatus.state,'failed');assert.equal(failed.viewer.pausedPreviewPost,undefined)}finally{failed.close()}
 const missing=rig();try{missing.local=false;missing.viewer.restorePausedLocal('one','manifest');assert.equal(missing.viewer.pausedPreviewStatus.state,'unavailable')}finally{missing.close()}
});

test('decode failure is retained as failed and releases preview',async()=>{
 const h=rig();try{h.viewer.restorePausedLocal('one','manifest');await tick();h.video.error={code:3};h.video.dispatchEvent(new Event('error'));assert.equal(h.viewer.pausedPreviewStatus.state,'failed');assert.equal(h.viewer.pausedPreviewPost,undefined);assert.deepEqual(h.revoked,['blob:0']);assert.equal(h.plays,0)}finally{h.close()}
});
test('scope and clock invalidation clear pending reads before they complete',async()=>{
 for(const failure of ['expiry','authority','signature','scope']){const h=rig();try{let resolve,visible=true;h.read=()=>new Promise(r=>resolve=r);h.viewer.restorePausedLocal('one','manifest',()=>visible);
 if(failure==='expiry')h.now=100001;if(failure==='authority')h.authorized=false;if(failure==='signature')h.card.signature='changed';if(failure==='scope')visible=false;
 h.viewer.observe();assert.equal(h.viewer.pausedPreviewStatus.state,'unavailable',failure);assert.equal(h.reads[0].signal.aborted,true);resolve([Uint8Array.of(1)]);await tick();assert.equal(h.viewer.pausedPreviewStatus.state,'unavailable',failure);assert.equal(h.created.length,0);assert.equal(h.plays,0)
 }finally{h.close()}}
});
test('expiry aborts a stalled local read without waiting for it to settle',async()=>{
 const h=rig();try{h.card.expiresAtMs=1005;h.read=()=>new Promise(()=>{});h.viewer.restorePausedLocal('one','manifest');await new Promise(r=>setTimeout(r,15));assert.equal(h.viewer.pausedPreviewStatus.state,'unavailable');assert.equal(h.reads[0].signal.aborted,true)}finally{h.close()}
});

test('paused restore uses the exact saved copy even when the normal choice differs',async()=>{
 const child={clipId:'child',expiresAtMs:100000,durationMs:1000,signature:'signed-child',manifest:{sha256:'child-hash',lengthBytes:1},totalBytes:1};
 let exactAvailable=true;
 const h=rig({representation:()=>child,localRepresentationByHash:(_id,hash)=>hash==='manifest'?h.card:exactAvailable&&hash==='child-hash'?child:undefined,has:id=>id==='one'||id==='child'});
 try{
  h.viewer.restorePausedLocal('one','manifest');await tick();
  assert.equal(h.reads[0]?.assetId,'one','original hash still selects original');assert.equal(h.plays,0);assert.equal(h.remote,0);
 }finally{h.close()}
 const j=rig({representation:()=>j.card,localRepresentationByHash:(_id,hash)=>exactAvailable&&hash==='child-hash'?child:undefined,has:id=>id==='one'||id==='child'});
 try{
  j.viewer.restorePausedLocal('one','child-hash');await tick();
  assert.equal(j.reads[0]?.assetId,'child','child hash selects child despite normal original preference');assert.equal(j.plays,0);assert.equal(j.remote,0);
 }finally{j.close()}
 const k=rig({representation:()=>child,localRepresentationByHash:()=>undefined,has:id=>id==='one'||id==='child'});
 try{
  k.viewer.restorePausedLocal('one','missing-hash');await tick();assert.equal(k.reads.length,0);assert.equal(k.plays,0);assert.equal(k.remote,0);assert.equal(k.viewer.pausedPreviewStatus.state,'unavailable');
 }finally{k.close()}
});


test('offline explicit Play recovers a failed saved child read from the verified local original',async()=>{
 const child={clipId:'child',expiresAtMs:100000,durationMs:1000,signature:'signed-child',manifest:{sha256:'child-hash',lengthBytes:1},totalBytes:1};
 const h=rig({representation:()=>child});
 try{
  h.disconnect();
  h.read=async id=>{if(id==='child')throw Error('read error');return [Uint8Array.of(1)]};
  h.viewer.request('one','play');await tick();
  assert.deepEqual(h.reads.map(read=>read.assetId),['child','one']);
  assert.equal(h.remote,0);
  assert.equal(h.plays,1);
 }finally{h.close()}
});

test('offline Play waits for hydration and reads its exact saved copy without a preview',async()=>{
 let resolve,saved;
 const hydration=new Promise(r=>resolve=r);
 const rendition={clipId:'child',expiresAtMs:100000,durationMs:1000,signature:'signed-child',manifest:{sha256:'exact',lengthBytes:1},totalBytes:1};
 const h=rig({
  waitForBookmark:()=>hydration,
  bookmarkedLocal:()=>saved,
  representation:()=>{throw Error('Existing preference must not replace an exact bookmark')},
 });
 try{
  h.disconnect();h.viewer.request('one','play');await tick();
  assert.deepEqual(h.reads,[]);
  assert.equal(h.viewer.pausedPreviewPost,undefined);
  saved=rendition;resolve();await tick();
  assert.deepEqual(h.reads.map(r=>r.assetId),['child']);
  assert.equal(h.remote,0);
  assert.equal(h.plays,1);
 }finally{h.close()}
});

test('offline Play loses its bookmark intent if scope, authority or the post expires before hydration',async()=>{
 for(const invalid of ['leave','authority','expiry','skip']){
  let resolve;
  const hydration=new Promise(r=>resolve=r);
  const h=rig({waitForBookmark:()=>hydration,bookmarkedLocal:()=>h.card});
  try{
   h.disconnect();h.viewer.request('one','play');
   if(invalid==='leave')h.viewer.stop();
   if(invalid==='authority')h.authorized=false;
   if(invalid==='expiry')h.now=h.card.expiresAtMs;
   if(invalid==='skip')h.viewer.request('one','skip');
   resolve();await tick();
   assert.deepEqual(h.reads,[],invalid);
   assert.equal(h.remote,0,invalid);
   assert.equal(h.plays,0,invalid);
  }finally{h.close()}
 }
});

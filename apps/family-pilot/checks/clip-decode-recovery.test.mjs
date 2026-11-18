import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const b=await build({stdin:{contents:"export {createClipViewer} from './src/clip-viewer';export {createProgrammePlayback} from './src/programme-playback'",resolveDir:process.cwd(),loader:'ts'},bundle:true,format:'esm',platform:'node',write:false});
const {createClipViewer,createProgrammePlayback}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
const tick=()=>new Promise(r=>setImmediate(r));
function fixture(opts={}){
 const oldURL=globalThis.URL;let index=0;globalThis.URL={createObjectURL:()=>`blob:${++index}`,revokeObjectURL(){}};
 class Video extends EventTarget{classList={add(){},remove(){}};paused=true;ended=false;error=null;src='';muted=false;play(){this.paused=false;return Promise.resolve()}pause(){this.paused=true}load(){this.error=null}getAttribute(){return this.src||null}removeAttribute(){this.src=''} fail(code=3){this.error={code};this.dispatchEvent(new Event('error'))}}
 const video=new Video(),calls=[],failures=[],statuses=[];
 const parent={clipId:'parent',signature:'parent-sign',durationMs:1000,totalBytes:1000,expiresAtMs:1000000,manifest:{sha256:'parent-hash',lengthBytes:10}};
 const child={...parent,clipId:'small',totalBytes:500,manifest:{sha256:'small-hash',lengthBytes:10}};
 const viewer=createClipViewer({cards:()=>[parent],has:()=>true,available:()=>1,current:()=>true,video,now:()=>1000,recoveryChild:()=>child,representation:opts.childFirst?()=>child:undefined,canRecoverPlayback:opts.canRecoverPlayback,representationCurrent:()=>true,download:async(id,signal)=>{calls.push(id);return opts.download?opts.download(id,signal,calls.length):[Uint8Array.of(1)]},status:s=>statuses.push(s),transfer(){},changed(){},playbackFailed:(id,reason)=>failures.push([id,reason])});
 return {viewer,video,calls,failures,statuses,parent,child,close(){viewer.stop();globalThis.URL=oldURL}};
}
test('explicit Play retries once, then tries a distinct smaller copy and stops',async()=>{const h=fixture();try{h.viewer.request('parent','play');await tick();assert.deepEqual(h.calls,['parent']);h.video.fail();await tick();assert.deepEqual(h.calls,['parent','parent']);h.video.fail();await tick();assert.deepEqual(h.calls,['parent','parent','small']);h.video.fail();await tick();assert.deepEqual(h.calls,['parent','parent','small']);assert.deepEqual(h.failures,[['parent','decode']]);assert.match(h.statuses.at(-1),/could not play/)}finally{h.close()}});
test('no duplicate or unavailable smaller copy is treated as another variant',async()=>{for(const mode of ['same','unavailable']){const h=fixture();try{if(mode==='same')h.child.manifest.sha256=h.parent.manifest.sha256;else h.child.totalBytes=2000;h.viewer.request('parent','play');await tick();h.video.fail();await tick();h.video.fail();await tick();assert.deepEqual(h.calls,['parent','parent']);assert.deepEqual(h.failures,[['parent','decode']])}finally{h.close()}}});
test('stop cancels a pending retry and rejects its late result',async()=>{let release;const h=fixture({download:(_id,_signal,n)=>n===2?new Promise(r=>release=r):[Uint8Array.of(1)]});try{h.viewer.request('parent','play');await tick();h.video.fail();await tick();assert.deepEqual(h.calls,['parent','parent']);h.viewer.stop();release([Uint8Array.of(1)]);await tick();assert.equal(h.video.src,'');assert.deepEqual(h.failures,[])}finally{h.close()}});
test('automatic playback does not start decoder recovery',async()=>{
 const h=fixture();try{h.viewer.start('highlights');await tick();h.video.fail();await tick();assert.deepEqual(h.calls,['parent']);assert.deepEqual(h.failures,[])}finally{h.close()}
});
test('unsupported original switches directly to a smaller copy on deliberate Play only',async()=>{
 for(const canRecover of [true,false]){
  const h=fixture({canRecoverPlayback:()=>canRecover});try{
   h.viewer.request('parent','play');await tick();h.video.fail(4);await tick();
   assert.deepEqual(h.calls,canRecover?['parent','small']:['parent']);
   if(canRecover){h.video.fail(4);await tick();assert.deepEqual(h.calls,['parent','small'])}
   assert.deepEqual(h.failures,[['parent','unsupported']]);
  }finally{h.close()}
 }
});
test('offline decode recovery reads only verified local copies and remains bounded',async()=>{
 const oldURL=globalThis.URL;let n=0;globalThis.URL={createObjectURL:()=>`blob:${++n}`,revokeObjectURL(){}};
 class Video extends EventTarget{classList={add(){},remove(){}};paused=true;ended=false;error=null;src='';play(){this.paused=false;return Promise.resolve()}pause(){this.paused=true}load(){this.error=null}getAttribute(){return this.src||null}removeAttribute(){this.src=''}fail(){this.error={code:3};this.dispatchEvent(new Event('error'))}}
 const video=new Video(),calls=[],failures=[],parent={clipId:'p',signature:'p',durationMs:1000,totalBytes:1000,expiresAtMs:1000000,manifest:{sha256:'p',lengthBytes:10}},child={...parent,clipId:'s',totalBytes:500,manifest:{sha256:'s',lengthBytes:10}};
 const viewer=createClipViewer({clickOnly:true,localPlaybackCurrent:()=>true,current:()=>false,cards:()=>[parent],has:()=>true,available:()=>0,representationCurrent:()=>true,recoveryChild:()=>child,downloadVerifiedLocal:async(_post,id)=>{calls.push(id);return [Uint8Array.of(1)]},download:()=>{throw Error('network forbidden')},video,now:()=>1000,status(){},transfer(){},changed(){},playbackFailed:(...x)=>failures.push(x)});
 try{viewer.request('p','play');await tick();video.fail();await tick();video.fail();await tick();video.fail();await tick();assert.deepEqual(calls,['p','p','s']);assert.deepEqual(failures,[['p','decode']])}finally{viewer.stop();globalThis.URL=oldURL}
});
for(const code of [3,4])for(const offline of [false,true])for(const pauseKind of ['visual','programme'])test(`${pauseKind} pause during ${offline?'offline':'online'} recovery from error ${code} prevents later autoplay`,async()=>{
 const oldURL=globalThis.URL;let serial=0;globalThis.URL={createObjectURL:()=>`blob:${++serial}`,revokeObjectURL(){}};
 class Video extends EventTarget{classList={add(){},remove(){}};paused=true;ended=false;error=null;src='';duration=1;readyState=3;muted=true;plays=0;get currentSrc(){return this.src}play(){this.plays++;this.paused=false;return Promise.resolve()}pause(){this.paused=true}load(){this.error=null}getAttribute(){return this.src||null}removeAttribute(){this.src=''}fail(){this.error={code};this.dispatchEvent(new Event('error'))}}
 const video=new Video(),card={clipId:'p',signature:'p',durationMs:1000,totalBytes:1000,expiresAtMs:1000000,manifest:{sha256:'p',lengthBytes:10}};let token,reads=0,release,ready=0;
 const alternate={...card,clipId:'s',totalBytes:500,manifest:{sha256:'s',lengthBytes:10}};
 const port={mute(){},pause(){},play:()=>Promise.resolve()};
 const programme=createProgrammePlayback({clickOnly:true,ports:{live:port,audio:port,video:{mute:x=>video.muted=x,pause:()=>video.pause(),play:()=>video.play()}}});
 const read=()=>++reads===2?new Promise(resolve=>release=resolve):Promise.resolve([Uint8Array.of(1)]);
 const viewer=createClipViewer({clickOnly:true,localPlaybackCurrent:()=>true,current:()=>!offline,cards:()=>[card],has:()=>true,available:()=>1,recoveryChild:(id,failed,localOnly)=>{assert.equal(id,'p');assert.equal(failed,card);assert.equal(localOnly,offline);return alternate},download:async id=>{assert.equal(id,reads&&code===4?'s':'p');return read()},downloadVerifiedLocal:async(_post,id)=>{assert.equal(id,reads&&code===4?'s':'p');return read()},video,now:()=>1000,status(){},transfer(){},changed(){},programmeSelect:(id,action)=>{if(action==='play')token=programme.selectClip('video',id,'manual')},programmeReady:()=>{programme.clipReady(token);ready++;return token},programmeClear:t=>programme.clearVisual(t),programmeResume:()=>programme.resumeVisual()});
 try{
  viewer.request('p','play');await tick();video.dispatchEvent(new Event('canplay'));for(let i=0;i<10&&!ready;i++)await tick();assert.equal(ready,1);assert.equal(video.plays,1);
  video.fail();await tick();assert(release);if(pauseKind==='visual')programme.pauseVisual();else programme.pause();release([Uint8Array.of(1)]);await tick();video.dispatchEvent(new Event('canplay'));for(let i=0;i<10&&ready<2;i++)await tick();assert.equal(ready,2);assert.equal(video.plays,1,'the recovered video must remain paused');if(pauseKind==='visual')assert.equal(programme.visualPaused,true);else assert.equal(programme.state.intent,'paused');
  viewer.resume();await tick();assert.equal(video.plays,2,'only an explicit resume starts the recovered video');
 }finally{viewer.stop();globalThis.URL=oldURL}
});


for(const code of [3,4])test(`a selected child with native media error ${code} tries the available original once`,async()=>{
 const h=fixture({childFirst:true});
 try{
  h.viewer.request('parent','play');await tick();
  h.video.fail(code);await tick();
  assert.deepEqual(h.calls,['small','parent']);
  assert.equal(h.viewer.selectedVideoManifest('parent'),'parent-hash');
  assert.deepEqual(h.failures,[]);
  h.video.fail();await tick();
  assert.deepEqual(h.calls,['small','parent']);
  assert.deepEqual(h.failures,[['parent','decode']]);
 }finally{h.close()}
});

for(const intent of ['paused','permission refused'])test(`a selected child never restarts playback when ${intent}`,async()=>{
 const h=fixture({childFirst:true,canRecoverPlayback:()=>intent!=='paused'});
 try{
  let attempts=0;
  if(intent==='permission refused')h.video.play=()=>{attempts++;return Promise.reject(Error('denied'))};
  h.viewer.request('parent','play');await tick();
  h.video.fail();await tick();
  assert.deepEqual(h.calls,['small']);
  if(intent==='permission refused'){
   assert.equal(attempts,1);
   assert.deepEqual(h.failures,[['parent','blocked']]);
  }
 }finally{h.close()}
});

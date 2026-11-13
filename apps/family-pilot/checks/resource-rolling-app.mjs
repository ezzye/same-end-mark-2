import {readApplicationNotices} from '../dependency-notices.mjs';
// Opt-in C3 resource gate. Generated A/V, local control and real app/peer/MSE.
// Requires an explicit owned browser and exact version. No invite/SDP/URL is logged.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createControlServer} from '../server.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {lstat,mkdir,readFile,readdir,readlink,realpath,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import canonicalize from 'canonicalize';
import {ed25519} from '@noble/curves/ed25519.js';
import {validateHeadV2} from '../protocol-v2.mjs';
import {chooseIndependentStart} from '../src/independent-timeline.ts';

const executable=process.env.PILOT_SMOKE_BROWSER,expected=process.env.PILOT_SMOKE_VERSION;
const canonical=process.env.PILOT_CANONICAL_ROOT;
if(!executable?.startsWith('/') || !expected || !canonical?.startsWith('/')) throw Error('Set explicit browser, version and canonical root.');
const cwd=await realpath('.'),origin=await realpath(canonical);
if(cwd===origin || !cwd.startsWith('/private/tmp/same-end-resource-'))throw Error('A distinct private resource copy is required.');
const sha=async path=>new Promise((ok,bad)=>{const h=createHash('sha256'),s=createReadStream(path);s.on('data',x=>h.update(x));s.on('error',bad);s.on('end',()=>ok(h.digest('hex')))});
async function inventory(root){
 const entries={};
 async function visit(rel){const path=join(root,rel),st=await lstat(path);if(st.isSymbolicLink()){entries[rel]='link:'+await readlink(path);return;}if(st.isDirectory()){if(rel)entries[rel]=`dir:${st.mode&0o777}`;for(const name of (await readdir(path)).sort())if(!['.local','.git'].includes(name))await visit(rel?`${rel}/${name}`:name);return;}if(st.isFile()){entries[rel]=`${st.mode&0o777}:`+await sha(path);return;}entries[rel]=`special:${st.mode}`;}
 await visit('');return entries;
}
function differences(a,b){return [...new Set([...Object.keys(a),...Object.keys(b)])].filter(p=>a[p]!==b[p]).sort();}
const beforeCanonical=await inventory(origin), beforeExecution=await inventory(cwd);
const initialDiff=differences(beforeCanonical,beforeExecution);
assert.equal(initialDiff.length,0,'Private copy must match canonical inputs exactly.');
const executablePath=await realpath(executable),binaryHash=await sha(executablePath),nodeHash=await sha(await realpath(process.execPath));
const compilerPath=await realpath(execFileSync('/usr/bin/xcrun',['--find','cc'],{encoding:'utf8',timeout:10000}).trim()),compilerHash=await sha(compilerPath);
const framework=await realpath(resolve(executablePath,'../../Frameworks/Google Chrome Framework.framework/Versions',expected));
const frameworkBefore=await inventory(framework);
const notices = await readApplicationNotices();
const buildOptions={entryPoints:['src/app.ts'],bundle:true,platform:'browser',format:'iife',write:false,target:['chrome120','safari17'],sourcemap:false,banner:{js:notices.join('\n')}};
const privateBundle=(await build({...buildOptions,absWorkingDir:cwd})).outputFiles[0].contents;
const digest=x=>createHash('sha256').update(x).digest('hex');
assert.equal(digest(privateBundle),beforeCanonical['dist/app.js']?.split(':')[1],'Canonical dist differs from the equal private source build.');
assert.equal(digest(privateBundle),beforeExecution['dist/app.js']?.split(':')[1],'Private dist differs from the private source build.');
function verifyHeadV2(head,roomId,sourceKey){
 validateHeadV2(head,roomId,sourceKey);const {signature,...unsigned}=head;
 const decode=value=>Buffer.from(value,'base64url');const key=decode(sourceKey),sig=decode(signature);
 assert.equal(key.toString('base64url'),sourceKey);assert.equal(sig.toString('base64url'),signature);
 assert(ed25519.verify(sig,new TextEncoder().encode(canonicalize(unsigned)||''),key,{zip215:false}),'Source signature rejected');
}
const control=createControlServer({testMode:true,iceServers:[],creationLimit:64});
const results={scope:'C3 generated media, real app and P2P/native playback; three browser contexts on one Mac',resourceScope:'Bounds are checks of sampled snapshots against code limits; transient peaks between samples and complete native/OS heap use are not observed. The muxed publisher delivery queue and other unexposed source queues are not measured.',passed:false,stages:{},bounds:{audioCache:8*1024*1024,muxedCache:56*1024*1024,audioAppend:4*1024*1024,videoAppend:32*1024*1024,sourcePending:32*1024*1024,headQueue:8,trackCount:32,nativeBehindSeconds:30,nativeForwardSeconds:60,audioFragmentToleranceSeconds:.5,videoFragmentToleranceSeconds:2.5},samples:[]};
const errors=[],httpUnexpected=[],pageErrors=[],contexts=[],pages=[];let owned,browser,audit,prodControl,stage='setup';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const timeout=async(p,label,ms=15000)=>{let t;try{return await Promise.race([p,new Promise((_,reject)=>{t=setTimeout(()=>reject(Error(label+' timed out')),ms)})]);}finally{clearTimeout(t)}};
const phase=async(name,fn,ms=15000)=>{try{return await timeout(Promise.resolve().then(fn),name,ms)}catch(e){errors.push(name+': '+(e?.name||'Error'))}};
const knownExpected=new Set(['Sound: Audio forward buffer limit exceeded; rejoin live. Use Rejoin live.','Picture: Playback buffer is full; resume playback or rejoin the live stream.. Use Rejoin live.','Sound: Retained media has moved past your position. Use Rejoin live.','Picture: Retained media has moved past your position. Use Rejoin live.']);
async function newPage(label){
 const context=await browser.newContext();contexts.push(context);const page=await context.newPage();pages.push(page);page.on('pageerror',e=>pageErrors.push({page:label,name:e.name}));
 await page.addInitScript(()=>{
  window.__disposeResourceAnalyser=async()=>{const owned=window.__resourceAnalyser;window.__resourceAnalyser=null;if(!owned)return;let failure;try{if(owned.context.state!=='closed')await owned.context.close()}catch(e){failure=e}finally{for(const track of owned.stream.getTracks())try{track.stop()}catch(e){failure??=e}}if(failure)throw failure};
  window.__leaveResourceSession=async()=>{let failure;try{await window.__disposeResourceAnalyser()}catch(e){failure=e}try{await window.sameEndPilotTest?.leave()}catch(e){failure??=e}if(failure)throw failure};
  const urls=new Set(),pcs=new Set(),originCreate=URL.createObjectURL.bind(URL),originRevoke=URL.revokeObjectURL.bind(URL),Native=window.RTCPeerConnection;let urlCreates=0;const urlIds=new Map(),mediaSources=new WeakMap(),revokedIds=new Set();let nextMediaSource=1;
  URL.createObjectURL=function(value){const url=originCreate(value);urls.add(url);urlCreates++;if(value instanceof MediaSource){if(!mediaSources.has(value))mediaSources.set(value,nextMediaSource++);urlIds.set(url,{urlId:urlCreates,mediaSourceId:mediaSources.get(value)})}return url};URL.revokeObjectURL=function(value){urls.delete(value);if(urlIds.has(value))revokedIds.add(urlIds.get(value).urlId);return originRevoke(value)};
  window.RTCPeerConnection=class extends Native{constructor(...args){super(...args);pcs.add(this)}};
  const capture=HTMLCanvasElement.prototype.captureStream;HTMLCanvasElement.prototype.captureStream=function(...args){const stream=capture.apply(this,args);window.__resourceCapture=stream;return stream};
  window.__resourceObserver={urls,pcs,urlCreates:()=>urlCreates,urlIds,revokedIds,heads:[],receivedHeads:[],appended:{audio:[],muxed:[]},events:[],elements:new WeakMap(),nextElement:1};
  const NativeSocket=window.WebSocket;window.WebSocket=class extends NativeSocket{constructor(...args){super(...args);this.addEventListener('message',event=>{try{const m=JSON.parse(event.data),h=m.type==='welcome'?m.head:m.type==='head'?m.head:null;if(h?.version==='semk2-pilot/2'&&window.__resourceObserver.receivedHeads.length<128)window.__resourceObserver.receivedHeads.push(h)}catch{}})}};
  const tracks=new WeakMap(),add=MediaSource.prototype.addSourceBuffer,append=SourceBuffer.prototype.appendBuffer;
  MediaSource.prototype.addSourceBuffer=function(mime){const buffer=add.call(this,mime);tracks.set(buffer,mime.startsWith('audio/')?'audio':'muxed');return buffer};
  SourceBuffer.prototype.appendBuffer=function(bytes){const track=tracks.get(this),list=window.__resourceObserver.appended[track];if(track&&list.length<2){const copy=bytes instanceof ArrayBuffer?bytes.slice(0):bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);const slot=list.length;list.push(null);void crypto.subtle.digest('SHA-256',copy).then(d=>{list[slot]=Array.from(new Uint8Array(d),x=>x.toString(16).padStart(2,'0')).join('')})}return append.call(this,bytes)};
  const send=WebSocket.prototype.send;WebSocket.prototype.send=function(value){try{const msg=JSON.parse(value),h=msg.head;if(msg.type==='head'&&h?.version==='semk2-pilot/2'&&h.tracks?.audio?.media?.length&&h.tracks?.muxed?.media?.length){const list=window.__resourceObserver.heads;list.push(h);if(list.length>3)list.splice(1,list.length-3)}}catch{}return send.call(this,value)};
 });
 await page.goto(`http://127.0.0.1:${control.server.address().port}/`);await page.waitForFunction(()=>!!window.sameEndPilotTest,null,{timeout:15000});return page;
}
async function inspect(page){return page.evaluate(()=>{
 const api=window.sameEndPilotTest,s=api.snapshot(),r=api.resources(),o=window.__resourceObserver,v=document.querySelector('#player'),a=document.querySelector('audio[data-role="independent-audio"]');
 const identify=el=>{if(!el)return null;if(!o.elements.has(el))o.elements.set(el,o.nextElement++);return o.elements.get(el)};
 const elem=el=>el?{id:identify(el),mediaSourceId:o.urlIds.get(el.currentSrc||el.src)?.mediaSourceId??null,urlId:o.urlIds.get(el.currentSrc||el.src)?.urlId??null,time:el.currentTime,paused:el.paused,ended:el.ended,error:el.error?.code??null,muted:el.muted,ranges:Array.from({length:el.buffered.length},(_,i)=>[el.buffered.start(i),el.buffered.end(i)])}:null;
 let peak=null,tone=null,offTone=null;if(window.__resourceAnalyser){const an=window.__resourceAnalyser.analyser,ac=window.__resourceAnalyser.context,d=new Float32Array(an.fftSize),f=new Float32Array(an.frequencyBinCount);an.getFloatTimeDomainData(d);an.getFloatFrequencyData(f);peak=Math.max(...d.map(Math.abs));const bin=Math.round(440*an.fftSize/ac.sampleRate);tone=f[bin];offTone=Math.max(-120,...Array.from(f,(value,i)=>Math.abs(i-bin)>2&&Number.isFinite(value)?value:-120))}
 return {snapshot:{profile:s.profile,publisherState:s.publisherState,playbackState:s.playbackState,presentedFrames:s.presentedFrames,receivedObjects:s.receivedObjects,errors:s.errors,peerStats:s.peerStats},resources:r,video:elem(v),audio:elem(a),peak,tone,offTone,urls:o.urls.size,revokedUrlIds:[...o.revokedIds],urlCreates:o.urlCreates(),pcCreates:o.pcs.size,activePC:[...o.pcs].filter(pc=>pc.connectionState!=='closed').length,events:[...o.events],tracks:window.__resourceCapture?.getTracks().map(t=>({kind:t.kind,state:t.readyState}))??[]};
 });}
async function analyser(page){await page.evaluate(async()=>{const a=document.querySelector('audio[data-role="independent-audio"]');if(!a)throw Error('Audio element missing');await window.__disposeResourceAnalyser();const stream=a.captureStream(),context=new AudioContext(),source=context.createMediaStreamSource(stream),analyser=context.createAnalyser(),gain=context.createGain();gain.gain.value=0;source.connect(analyser);analyser.connect(gain);gain.connect(context.destination);await context.resume();window.__resourceAnalyser={stream,context,analyser}});}
async function endedListeners(page){await page.evaluate(()=>{const o=window.__resourceObserver;o.events=[];for(const [track,el] of [['video',document.querySelector('#player')],['audio',document.querySelector('audio[data-role="independent-audio"]')]]){if(!el)throw Error('Native playback element missing');for(const type of ['ended','error'])el.addEventListener(type,()=>o.events.push({track,type,code:el.error?.code??null}));}});}
const hasTone=x=>x.peak>.005&&Number.isFinite(x.tone)&&x.tone> -70&&Number.isFinite(x.offTone)&&x.tone-x.offTone>6;
async function waitFor(page,predicate,label,ms=30000){const end=Date.now()+ms;while(Date.now()<end){const value=await inspect(page);if(predicate(value))return value;await sleep(250)}throw Error(label+' timed out');}
function validRanges(ranges,current,fragmentTolerance){for(const [start,end] of ranges){assert(Number.isFinite(start)&&Number.isFinite(end)&&end>=start);assert(start>=current-30-fragmentTolerance,'Native backward buffer exceeded bound');assert(end<=current+60+fragmentTolerance,'Native forward buffer exceeded bound');}}
function boundSample(value,source=false){
 const r=value.resources;assert(r&&r.engine,'Resource snapshot unavailable');
 for(const [track,cacheLimit,putBytes] of [['audio',8*1024*1024,4*1024*1024],['muxed',56*1024*1024,16*1024*1024]]){
  for(const k of ['cacheBytes','pendingPutBytes','pendingPutCount','pendingInit'])assert(Number.isFinite(r.engine[`${track}.${k}`])&&r.engine[`${track}.${k}`]>=0,'Missing or invalid per-track resource counter');
  assert(r.engine[`${track}.cacheBytes`]<=cacheLimit);assert(r.engine[`${track}.pendingPutBytes`]<=putBytes);assert(r.engine[`${track}.pendingPutCount`]<=32);assert(r.engine[`${track}.pendingInit`]<=8);
 }
 if(source){assert(r.source,'Source queue snapshot unavailable');for(const key of ['pendingObjects','pendingBytes','pendingHeads','audioObjects','muxedObjects'])assert(Number.isFinite(r.source[key])&&r.source[key]>=0,'Missing or invalid source counter');assert(r.source.pendingObjects<=32&&r.source.pendingBytes<=32*1024*1024&&r.source.pendingHeads<=8);assert(r.source.audioObjects<=32&&r.source.muxedObjects<=32)}
 if(r.viewer?.player){const p=r.viewer.player;assert(p.audio&&Number.isFinite(p.audio.queuedBytes)&&p.audio.queuedBytes>=0&&Number.isFinite(p.video.queuedBytes)&&p.video.queuedBytes>=0,'Native append queue unavailable');assert(p.audio.queuedBytes<=4*1024*1024&&p.video.queuedBytes<=32*1024*1024);assert(Number.isFinite(r.viewer.pendingHeads)&&r.viewer.pendingHeads>=0&&r.viewer.pendingHeads<=8);if(value.audio)validRanges(value.audio.ranges,value.audio.time,0.5);if(value.video)validRanges(value.video.ranges,value.video.time,2.5)}
}
async function head(page,index){const candidate=await page.evaluate(i=>window.__resourceObserver.heads.at(i),index);assert(candidate,'Source signed head unavailable');await verifyHeadV2(candidate,candidate.roomId,candidate.sourceKey);return candidate;}
function summarizeHead(h){const tracks={};for(const name of ['audio','muxed']){const t=h.tracks[name],seq=t.media.map(o=>o.sequence);assert(seq.length>0&&seq.length<=32);assert(seq.every((n,i)=>i===0||n===seq[i-1]+1),'Non-contiguous source head');tracks[name]={initHash:t.init.sha256,map:t.map,first:seq[0],last:seq.at(-1),count:seq.length,state:t.state};}return {sequence:h.sequence,tracks};}
try{
 assert.equal(await realpath(executable),executablePath);control.server.on('request',req=>{const path=(req.url||'').split('?')[0];if(!(path==='/favicon.ico'&&req.method==='GET')&&!['/','/app.js','/api/config','/api/rooms'].includes(path))httpUnexpected.push({method:req.method,unexpected:true})});
 await timeout(new Promise((resolve,reject)=>{control.server.once('error',reject);control.server.listen(0,'127.0.0.1',resolve)}),'control startup');
 owned=await launchOwnedBrowser({executablePath,version:expected,label:'resource-rolling',args:['--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']});browser=owned.browser;
 stage='production-api-boundary';prodControl=createControlServer({testMode:false,createSecret:'local-test-only-secret-at-least-32-characters',iceServers:[]});await timeout(new Promise((resolve,reject)=>{prodControl.server.once('error',reject);prodControl.server.listen(0,'127.0.0.1',resolve)}),'production control startup');const boundaryContext=await browser.newContext();contexts.push(boundaryContext);const boundaryPage=await boundaryContext.newPage();await boundaryPage.goto(`http://127.0.0.1:${prodControl.server.address().port}/`);await boundaryPage.waitForFunction(()=>!document.querySelector('#join').disabled,null,{timeout:15000});assert.equal(await boundaryPage.evaluate(()=>'sameEndPilotTest' in window),false,'Test API exposed in production mode');await boundaryContext.close();contexts.splice(contexts.indexOf(boundaryContext),1);await phase('production control close',()=>prodControl.close());prodControl=undefined;results.stages.productionTestApiAbsent=true;
 const host=await newPage('host'),first=await newPage('first');await owned.checkpoint('before-media');stage='publish';const published=await timeout(host.evaluate(()=>window.sameEndPilotTest.createAndPublish({independentAudio:true})),'publisher startup',60000);assert(published.inviteUrl);
 const initialSigned=await head(host,0),initialHead=summarizeHead(initialSigned),liveStart=Date.now();await first.evaluate(url=>window.sameEndPilotTest.join(url,{forwarding:true}),published.inviteUrl);stage='first-play';await waitFor(first,x=>x.snapshot.presentedFrames>10&&x.snapshot.receivedObjects>=4&&x.audio&&!x.audio.paused&&!x.video.paused,'first playback',75000);await analyser(first);await waitFor(first,hasTone,'first decoded tone',15000);
 stage='pause';await first.evaluate(()=>window.sameEndPilotTest.pause());const pausedAt=Date.now(),beforePause=await inspect(first),beforePauseHead=summarizeHead(await head(host,-1));assert(beforePause.audio?.paused&&beforePause.video?.paused);let pauseExpected=null,lastHead;
 while(Date.now()-liveStart<85000 || Date.now()-pausedAt<61000){const [h,v]=await Promise.all([inspect(host),inspect(first)]);boundSample(h,true);boundSample(v);if(v.snapshot.errors.length){assert(v.snapshot.errors.every(x=>knownExpected.has(x)),'Unexpected paused-viewer error');pauseExpected=v.snapshot.errors[0];}assert.deepEqual(h.snapshot.errors,[]);const signed=await head(host,-1);assert.equal(signed.roomId,initialSigned.roomId);assert.equal(signed.sourceKey,initialSigned.sourceKey);assert.equal(signed.epochId,initialSigned.epochId);lastHead=summarizeHead(signed);results.samples.push({atMs:Date.now()-liveStart,source:h.resources.source,sourceEngine:h.resources.engine,viewer:v.resources,video:v.video,audio:v.audio,errors:v.snapshot.errors.map(x=>knownExpected.has(x)?x:'unexpected')});await sleep(1000)}
 assert(Date.now()-pausedAt>60000);assert(pauseExpected,'Long pause did not produce a bounded rejoin-required error');assert(lastHead.tracks.audio.first>1&&lastHead.tracks.muxed.first>1,'Both source windows must prune');for(const t of ['audio','muxed']){assert(lastHead.tracks[t].last>beforePauseHead.tracks[t].last,'Source did not advance during pause');assert.equal(lastHead.tracks[t].initHash,initialHead.tracks[t].initHash);assert.deepEqual(lastHead.tracks[t].map,initialHead.tracks[t].map)}
 results.stages.pruning={initial:initialHead,after:lastHead,pauseMs:Date.now()-pausedAt,expectedError:pauseExpected};
 stage='late-join';const late=await newPage('late');await late.evaluate(url=>window.sameEndPilotTest.join(url,{forwarding:true}),published.inviteUrl);let latePlay=await waitFor(late,x=>x.snapshot.presentedFrames>10&&x.snapshot.receivedObjects>=4&&x.audio&&!x.audio.paused&&!x.video.paused,'late playback',60000);await analyser(late);latePlay=await waitFor(late,x=>hasTone(x)&&x.snapshot.presentedFrames>15,'late audio',15000);boundSample(latePlay);assert(latePlay.snapshot.peerStats['audio.objectsVerified']>0&&latePlay.snapshot.peerStats['muxed.objectsVerified']>0);const lateResources=latePlay.resources;assert(lateResources.viewer.lanes.audio.next>1&&lateResources.viewer.lanes.muxed.next>1,'Late viewer did not start from pruned tail');assert.deepEqual(latePlay.snapshot.errors,[]);
 await late.waitForFunction(()=>['audio','muxed'].every(t=>window.__resourceObserver.appended[t].length>=2&&window.__resourceObserver.appended[t].every(Boolean)),null,{timeout:10000});
 const evidence=await late.evaluate(()=>({heads:window.__resourceObserver.receivedHeads,appended:window.__resourceObserver.appended}));let chosen;
 for(const candidate of evidence.heads){assert.equal(candidate.roomId,initialSigned.roomId);assert.equal(candidate.sourceKey,initialSigned.sourceKey);assert.equal(candidate.epochId,initialSigned.epochId);await verifyHeadV2(candidate,initialSigned.roomId,initialSigned.sourceKey);const start=chooseIndependentStart(candidate);if(start){chosen={candidate,start};break}}
 assert(chosen,'No signed common start observed');for(const t of ['audio','muxed']){const track=chosen.candidate.tracks[t],seq=chosen.start.firstSequence[t],object=track.media.find(x=>x.sequence===seq);assert(seq>1&&object,'Late start is not from the pruned window');assert.equal(evidence.appended[t][0],track.init.sha256);assert.equal(evidence.appended[t][1],object.sha256);assert.equal(track.init.sha256,initialHead.tracks[t].initHash);assert.deepEqual(track.map,initialHead.tracks[t].map)}
 results.stages.late={video:latePlay.video,audio:latePlay.audio,peak:latePlay.peak,tone:latePlay.tone,resources:lateResources,firstSequence:chosen.start.firstSequence,commonSeconds:chosen.start.commonSeconds};
 stage='rejoin';const old=await inspect(first);assert(old.audio?.mediaSourceId&&old.video?.mediaSourceId&&old.audio.urlId&&old.video.urlId&&old.audio.mediaSourceId!==old.video.mediaSourceId,'Initial audio/video media sources unavailable');await first.evaluate(()=>{document.querySelector('#rejoin').click()});await waitFor(first,x=>x.audio&&x.audio.id!==old.audio.id&&x.audio.mediaSourceId&&x.video.mediaSourceId&&![old.audio.mediaSourceId,old.video.mediaSourceId].includes(x.audio.mediaSourceId)&&![old.audio.mediaSourceId,old.video.mediaSourceId].includes(x.video.mediaSourceId)&&x.audio.mediaSourceId!==x.video.mediaSourceId&&x.revokedUrlIds.includes(old.audio.urlId)&&x.revokedUrlIds.includes(old.video.urlId)&&x.snapshot.presentedFrames>10&&x.snapshot.receivedObjects>=4,'rejoin playback',60000);await analyser(first);const resumed=await waitFor(first,x=>hasTone(x)&&x.snapshot.presentedFrames>15,'rejoin audio',15000);assert.deepEqual(resumed.snapshot.errors,[]);boundSample(resumed);
 const lateBefore=await inspect(late),rejoinAt=Date.now();while(Date.now()-rejoinAt<10000){for(const page of [first,late]){const value=await inspect(page);boundSample(value);assert.deepEqual(value.snapshot.errors,[])}boundSample(await inspect(host),true);await sleep(1000)}
 const resumedAfter=await inspect(first),lateAfter=await inspect(late);for(const [a,b] of [[resumed,resumedAfter],[lateBefore,lateAfter]]){assert(b.snapshot.presentedFrames>a.snapshot.presentedFrames);assert(b.audio.time>a.audio.time);assert(b.video.time>a.video.time);assert(hasTone(b));assert(b.snapshot.receivedObjects>a.snapshot.receivedObjects)}
 results.stages.rejoin={before:{video:resumed.video,audio:resumed.audio,peak:resumed.peak,resources:resumed.resources},after:{video:resumedAfter.video,audio:resumedAfter.audio,peak:resumedAfter.peak,resources:resumedAfter.resources},observedMs:Date.now()-rejoinAt};
 stage='stop';await Promise.all([first,late].map(endedListeners));await timeout(host.evaluate(()=>window.sameEndPilotTest.stopPublisher()),'publisher stop',45000);const endedEvidence=[];for(const page of [first,late]){const ended=await waitFor(page,x=>x.audio?.ended&&x.video?.ended,'native ended',60000);assert(ended.events.some(x=>x.track==='audio'&&x.type==='ended')&&ended.events.some(x=>x.track==='video'&&x.type==='ended'));assert(!ended.events.some(x=>x.type==='error'));endedEvidence.push({events:ended.events,audio:ended.audio,video:ended.video})}
 const stopped=await inspect(host);assert(stopped.tracks.length===2&&stopped.tracks.every(x=>x.state==='ended'));results.stages.ended={viewers:endedEvidence,sourceTracks:stopped.tracks};
 stage='leave';const cleanupBaselines=new Map();for(const page of [first,late,host]){await page.evaluate(async()=>{await window.__leaveResourceSession()});const done=await inspect(page);assert.equal(done.audio,null);assert.equal(done.urls,0,'Owned blob URL remains');assert.equal(done.activePC,0,'Owned peer connection remains');assert(!done.snapshot.errors.length);cleanupBaselines.set(page,{urlCreates:done.urlCreates,pcCreates:done.pcCreates})}
 for(let i=0;i<6;i++){await sleep(1000);for(const page of [first,late,host]){const done=await inspect(page),base=cleanupBaselines.get(page);assert.equal(done.urls,0);assert.equal(done.activePC,0);assert.equal(done.audio,null);assert.equal(done.resources.engine,null);assert.equal(done.urlCreates,base.urlCreates);assert.equal(done.pcCreates,base.pcCreates);assert(!done.snapshot.errors.length)}}results.stages.cleanupObservedSeconds=6;assert.deepEqual(httpUnexpected,[]);assert.deepEqual(pageErrors,[]);results.passed=true;
}catch(e){errors.push(stage+': '+(e?.name||'Error'));results.failureStage=stage;const callsite=String(e?.stack||'').match(/resource-rolling-app\.mjs:(\d+):(\d+)/);results.failureLocation=callsite?{line:Number(callsite[1]),column:Number(callsite[2])}:null;results.failureDiagnostics=[];for(const page of pages)if(!page.isClosed())try{const d=await timeout(inspect(page),'failure diagnostics',3000);d.snapshot.errors=(d.snapshot.errors||[]).map(x=>knownExpected.has(x)?x:'unexpected');results.failureDiagnostics.push(d)}catch{results.failureDiagnostics.push({unavailable:true})}}
finally{
 for(const page of pages)if(!page.isClosed())await phase('page cleanup',()=>page.evaluate(async()=>{await window.__leaveResourceSession()}));
 for(const c of contexts)await phase('context close',()=>c.close());if(owned){try{audit=await owned.close();if(!audit.passed)errors.push('owned browser cleanup failed')}catch{errors.push('owned browser cleanup failed')}}else errors.push('owned browser not launched');if(prodControl)await phase('production control close',()=>prodControl.close());await phase('control close',()=>control.close());
 const auditFailures=[];
 const collect=async(name,fn)=>{try{return await timeout(Promise.resolve().then(fn),name,90000)}catch(e){const code=typeof e?.code==='string'&&/^E[A-Z0-9_]+$/.test(e.code)?e.code:null;const type=['Error','TypeError','AbortError'].includes(e?.name)?e.name:'Error';auditFailures.push({stage:name,type,code});errors.push(name+' unavailable');return null}};
 const afterCanonical=await collect('canonical inventory',()=>inventory(origin));
 const afterExecution=await collect('execution inventory',()=>inventory(cwd));
 const frameworkAfter=await collect('browser framework inventory',()=>inventory(framework));
 const binaryAfter=await collect('browser executable hash',()=>sha(executablePath));
 const nodeAfter=await collect('node executable hash',async()=>sha(await realpath(process.execPath)));
 const compilerAfter=await collect('compiler executable hash',()=>sha(compilerPath));
 if(afterCanonical&&differences(beforeCanonical,afterCanonical).length)errors.push('canonical inputs changed during run');
 if(afterExecution&&differences(beforeExecution,afterExecution).length)errors.push('execution inputs changed during run');
 if(frameworkAfter&&differences(frameworkBefore,frameworkAfter).length)errors.push('browser framework changed during run');
 if(binaryAfter&&binaryAfter!==binaryHash)errors.push('browser executable changed during run');
 if(nodeAfter&&nodeAfter!==nodeHash)errors.push('node executable changed during run');
 if(compilerAfter&&compilerAfter!==compilerHash)errors.push('compiler executable changed during run');
 if(httpUnexpected.length)errors.push('unexpected HTTP request');if(pageErrors.length)errors.push('page errors');if(errors.length)results.passed=false;
 const file=`.local/pilot/resource-rolling-${randomUUID()}.json`;
 try{await mkdir('.local/pilot',{recursive:true,mode:0o700});await writeFile(file,JSON.stringify({results,errors,auditFailures,httpUnexpected,pageErrors,provenance:{executablePath,expected,binaryHash,nodeHash,compilerPath,compilerHash,framework,frameworkBefore,frameworkAfter,initialDiff,beforeCanonical,afterCanonical,beforeExecution,afterExecution,binaryAfter,nodeAfter,compilerAfter,limitations:'Dynamic OS libraries and processes too short-lived for the owned census are outside these hashes and observations.'},browserAudit:audit},null,2)+'\n',{mode:0o600,flag:'wx'});console.log(JSON.stringify({file,passed:results.passed,stage:results.failureStage,errors,browserCleanup:audit?.passed??false}));}
 catch(e){results.passed=false;errors.push('private receipt write failed');console.error(JSON.stringify({passed:false,stage:results.failureStage,errors,receiptFailure:{type:['Error','TypeError'].includes(e?.name)?e.name:'Error',code:typeof e?.code==='string'&&/^E[A-Z0-9_]+$/.test(e.code)?e.code:null}}));}
}
if(errors.length||!results.passed)process.exitCode=1;

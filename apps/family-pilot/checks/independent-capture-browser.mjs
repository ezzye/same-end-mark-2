// Real UI, production control config, named generated-tab capture only.
import {launchOwnedBrowser} from './owned-browser.mjs';
import {createControlServer} from '../server.mjs';
import {build} from 'esbuild';
import {readFile,writeFile,mkdir,readdir,lstat,readlink,realpath} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {resolve,join} from 'node:path';
import {stabilityInputs} from '../scripts/stability-inputs.mjs';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const diagnosticMode=process.env.CAPTURE_STARTUP_DIAGNOSTIC==='1';
const executable='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',version='156.0.8078.74',id=randomUUID(),title='Generated capture '+id,secret=randomBytes(32).toString('base64url');
const referencePath=process.env.CAPTURE_REFERENCE_ROOT;
if(!referencePath?.startsWith('/'))throw Error('Explicit absolute CAPTURE_REFERENCE_ROOT required');
const executionRoot=await realpath('.'),referenceRoot=await realpath(referencePath);
if(executionRoot===referenceRoot)throw Error('Distinct execution and canonical roots required');
const sources=await stabilityInputs(executionRoot);
assert.deepEqual(sources,await stabilityInputs(resolve(referenceRoot)),'declared input inventories differ');
async function dependencyInputs(root){
 const files=[];
 async function walk(relative){for(const entry of await readdir(join(root,relative),{withFileTypes:true})){const p=relative+'/'+entry.name;if(entry.isDirectory())await walk(p);else if(entry.isFile())files.push(p);else throw Error('unsupported guarded dependency entry');}}
 for(const p of ['node_modules/playwright','node_modules/playwright-core','node_modules/esbuild','node_modules/@esbuild/darwin-arm64'])await walk(p);
 return files.sort();
}
const dependencies=await dependencyInputs(executionRoot);
assert.deepEqual(dependencies,await dependencyInputs(resolve(referenceRoot)),'dependency inventories differ');
const notices=await Promise.all(['@noble/curves','@noble/hashes'].map(async n=>`/*!\n${n}\n${await readFile(`node_modules/${n}/LICENSE`,'utf8')}\n*/`));
const rebuilt=await build({entryPoints:['src/app.ts'],bundle:true,platform:'browser',format:'iife',write:false,target:['chrome120','safari17'],sourcemap:false,metafile:true,banner:{js:notices.join('\n')}});
const virtualInputs=Object.keys(rebuilt.metafile.inputs).filter(p=>p.startsWith('(disabled):')).sort();
const paths=[...new Set([...sources,...dependencies,'dist/app.js',...Object.keys(rebuilt.metafile.inputs).filter(p=>!p.startsWith('(disabled):'))])].sort();
if(paths.some(p=>p.startsWith('/')||p.split('/').includes('..')))throw Error('invalid input path');
const hash=x=>createHash('sha256').update(x).digest('hex');
const hashes=async root=>Object.fromEntries(await Promise.all(paths.map(async p=>[p,hash(await readFile(join(root,p)))])));
const shaFile=async path=>new Promise((ok,bad)=>{const h=createHash('sha256'),s=createReadStream(path);s.on('data',x=>h.update(x));s.on('error',bad);s.on('end',()=>ok(h.digest('hex')));});
const frameworkRoot=await realpath(resolve(executable,'../../Frameworks/Google Chrome Framework.framework/Versions',version));
async function frameworkInputs(){
 const entries={};
 async function walk(rel){const p=join(frameworkRoot,rel),st=await lstat(p);if(st.isSymbolicLink())entries[rel]='link:'+await readlink(p);else if(st.isDirectory()){entries[rel]='directory:'+(st.mode&0o777);for(const name of (await readdir(p)).sort())await walk(rel?rel+'/'+name:name);}else if(st.isFile())entries[rel]=(st.mode&0o777)+':'+await shaFile(p);else throw Error('unsupported browser framework entry');}
 await walk('');return entries;
}
const snapshotInputs=async(bestEffort=false)=>{
 const value={};
 for(const [name,read] of Object.entries({execution:()=>hashes(executionRoot),reference:()=>hashes(referenceRoot),executable:()=>shaFile(executable),node:()=>shaFile(process.execPath),framework:frameworkInputs})){
  try{value[name]=await read();}catch(error){if(!bestEffort)throw error;value[name]={unavailable:true,code:String(error.code||error.name||'Error')};}
 }
 return value;
};
const before=await snapshotInputs();
const control=createControlServer({testMode:false,createSecret:secret,iceServers:[],creationLimit:64}),contexts=[],pages=[],errors=[],http=[],pageErrors=[],intervals=[],result={scope:'Actual UI and real generated-tab capture; two isolated contexts, one Mac; 3 x 30 one-second intervals',version,executable,diagnosticMode,passed:false};let owned,browser,audit,host,viewer,fixture,stage='setup';
const bound=async(p,label,ms=15000)=>{let t;try{return await Promise.race([p,new Promise((_,rej)=>t=setTimeout(()=>rej(Error(label+' timeout')),ms))]);}finally{clearTimeout(t)}};
const phase=async(label,fn,ms=15000)=>{try{await bound(Promise.resolve().then(fn),label,ms)}catch(e){errors.push(label+' failed: '+e.name)}};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const wait=async(fn,label,ms)=>{const end=Date.now()+ms;while(Date.now()<end){const v=await fn();if(v)return v;await sleep(250);}throw Error(label+' timeout');};
async function inspect(p){return p.evaluate(()=>{let d;try{d=JSON.parse(document.querySelector('#diagnostics').textContent)}catch{};const a=document.querySelector('audio[data-role="independent-audio"]'),v=document.querySelector('#player');const elem=x=>x?{time:x.currentTime,paused:x.paused,ended:x.ended,muted:x.muted,ready:x.readyState,error:x.error?.code??null,ranges:Array.from({length:x.buffered.length},(_,i)=>[x.buffered.start(i),x.buffered.end(i)])}:null;let rms=null,tone=null;if(window.captureProbe){const a=new Float32Array(captureProbe.fftSize),f=new Float32Array(captureProbe.frequencyBinCount);captureProbe.getFloatTimeDomainData(a);captureProbe.getFloatFrequencyData(f);rms=Math.sqrt(a.reduce((x,y)=>x+y*y,0)/a.length);tone=f[Math.round(440*captureProbe.fftSize/captureProbeCtx.sampleRate)];}return {at:performance.now(),diagnostics:d?{profile:d.profile,publisherState:d.publisherState,playbackState:d.playbackState,frames:d.presentedFrames,objects:d.receivedObjects,audioState:d.audioState,errors:d.errors,peerStats:d.peerStats}:null,video:elem(v),audio:elem(a),rms,tone,events:window.captureEvents||[],capture:window.captured?.getTracks().map(t=>({kind:t.kind,state:t.readyState,settings:t.kind==='video'?{displaySurface:t.getSettings().displaySurface,frameRate:t.getSettings().frameRate}:undefined}))||[],heads:window.heads||[],captureInitial:window.captureInitial||[],sourceTimeline:window.sourceTimeline||[],viewerStartupTrace:window.viewerStartupTrace??null,message:document.querySelector('#message')?.textContent?.slice(0,200)};});}
const common=(m,t)=>m.firstCommonTicks/m.commonTimescale+t-(m.firstPtsTicks-m.editMediaTimeTicks)/m.timescale;
try{
 assert.deepEqual(before.execution,before.reference,'execution and reference bytes differ');
 assert.equal(hash(rebuilt.outputFiles[0].contents),before.execution['dist/app.js'],'bundle mismatch');
 control.server.on('request',req=>{const path=(req.url||'').split('?')[0];if(!(['GET /','GET /app.js','GET /api/config','POST /api/rooms','GET /favicon.ico'].includes(req.method+' '+path)))http.push({method:req.method,path});});
 await bound(new Promise((res,rej)=>{control.server.once('error',rej);control.server.listen(0,'127.0.0.1',res)}),'control startup');const base=`http://127.0.0.1:${control.server.address().port}`;const config=await(await fetch(base+'/api/config')).json();assert.equal(config.testMode,false);
 owned=await launchOwnedBrowser({executablePath:executable,version,label:'independent-capture',args:[`--auto-select-tab-capture-source-by-title=${title}`]});browser=owned.browser;const hostContext=await browser.newContext(),viewerContext=await browser.newContext();contexts.push(hostContext,viewerContext);fixture=await hostContext.newPage();host=await hostContext.newPage();viewer=await viewerContext.newPage();pages.push(fixture,host,viewer);for(const p of pages)p.on('pageerror',e=>pageErrors.push(e.name));
 await fixture.setContent(`<!doctype html><title>${title}</title><canvas width="640" height="360"></canvas><script>const c=document.querySelector('canvas').getContext('2d');window.drawn=0;setInterval(()=>{c.fillStyle='#133';c.fillRect(0,0,640,360);c.fillStyle='#fc4';c.fillRect((window.drawn++*5)%600,100,40,40)},1000/30);window.audio=new AudioContext();let o=audio.createOscillator(),g=audio.createGain();o.frequency.value=440;g.gain.value=.04;o.connect(g).connect(audio.destination);o.start();audio.resume()</script>`);
 await host.addInitScript(()=>{const native=navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getDisplayMedia=async options=>{const stream=await native(options);window.captured=stream;window.captureInitial=stream.getTracks().map(t=>({kind:t.kind,state:t.readyState,settings:t.kind==='video'?{displaySurface:t.getSettings().displaySurface,frameRate:t.getSettings().frameRate}:undefined}));return stream};window.sourceTimeline=[];const record=(target,kind,text)=>{if(window.sourceTimeline.length<300)window.sourceTimeline.push({at:performance.now(),target,kind,text:String(text||'').replace(/https?:\/\/\S+/g,'[url]').replace(/[A-Za-z0-9_-]{43,}/g,'[redacted]').slice(0,500)});};document.addEventListener('DOMContentLoaded',()=>{for(const target of ['message','publisher-state']){const el=document.getElementById(target);if(!el)continue;record(target,'initial',el.textContent);new MutationObserver(records=>{for(const r of records){if(r.type==='characterData')record(target,'old-text',r.oldValue);for(const n of r.removedNodes)record(target,'removed-text',n.textContent);for(const n of r.addedNodes)record(target,'added-text',n.textContent);record(target,'current',el.textContent);}}).observe(el,{subtree:true,childList:true,characterData:true,characterDataOldValue:true});}});window.addEventListener('error',e=>record('window','error',e.message));window.addEventListener('unhandledrejection',e=>record('window','unhandled',e.reason instanceof Error?e.reason.message:String(e.reason)));window.heads=[];const send=WebSocket.prototype.send;WebSocket.prototype.send=function(data){try{const m=JSON.parse(data);if(m.type==='head'&&m.head.version==='semk2-pilot/2'){const h=m.head;window.heads.push({version:h.version,signed:typeof h.signature==='string'&&h.signature.length>0,audioMap:h.tracks.audio.map,videoMap:h.tracks.muxed.map,audioState:h.tracks.audio.state,videoState:h.tracks.muxed.state,audioSeq:h.tracks.audio.media.at(-1)?.sequence??0,videoSeq:h.tracks.muxed.media.at(-1)?.sequence??0});if(window.heads.length>500)window.heads.shift();}}catch{}return send.call(this,data)}});
 // Test-only observation is installed before navigation and before viewer join.
 // Media events are captured at document level, including audio added later.
 await viewer.addInitScript(()=>{
  const trace=window.viewerStartupTrace={entries:[],overflow:0,active:true,timeOrigin:performance.timeOrigin};
  const clean=text=>String(text??'').replace(/https?:\/\/\S+/g,'[url]').replace(/[A-Za-z0-9_-]{43,}/g,'[redacted]').slice(0,500);
  const media=element=>{
   if(!element)return null;
   try{if(element.buffered.length>128){trace.overflow++;return {unavailable:true};}return {time:element.currentTime,paused:element.paused,ended:element.ended,ready:element.readyState,seeking:element.seeking,error:element.error?.code??null,ranges:Array.from({length:element.buffered.length},(_,i)=>[element.buffered.start(i),element.buffered.end(i)])};}
   catch{return {unavailable:true};}
  };
  const record=(target,kind,text)=>{
   if(!trace.active)return;
   if(trace.entries.length>=512){trace.overflow++;return;}
   trace.entries.push({at:performance.now(),target,kind,text:clean(text),audio:media(document.querySelector('audio[data-role="independent-audio"]')),video:media(document.querySelector('#player'))});
  };
  for(const type of ['play','playing','pause','waiting','seeking','seeked','canplay','error'])document.addEventListener(type,event=>{
   const element=event.target;
   if(!(element instanceof HTMLMediaElement))return;
   const target=element.matches('#player')?'video':element.matches('audio[data-role="independent-audio"]')?'audio':null;
   if(target)record(target,type,element.error?.code??'');
  },true);
  document.addEventListener('DOMContentLoaded',()=>{
   for(const target of ['playback-state','message']){
    const element=document.getElementById(target);if(!element){record(target,'missing','');continue;}
    record(target,'initial',element.textContent);
    new MutationObserver(records=>{for(const mutation of records){
     if(mutation.type==='characterData')record(target,'old-text',mutation.oldValue);
     for(const node of mutation.removedNodes)record(target,'removed-text',node.textContent);
     for(const node of mutation.addedNodes)record(target,'added-text',node.textContent);
     record(target,'current',element.textContent);
    }}).observe(element,{subtree:true,childList:true,characterData:true,characterDataOldValue:true});
   }
  });
 });
 for(const p of [host,viewer])p.on('request',r=>{try{const u=new URL(r.url());if(['http:','https:'].includes(u.protocol)&&(u.origin!==base||u.search||!['/','/app.js','/api/config','/api/rooms','/favicon.ico'].includes(u.pathname)))http.push({method:r.method(),path:u.pathname})}catch{http.push({method:'invalid',path:'unknown'})}});
 const hostURL=new URL(base);hostURL.hash=new URLSearchParams({host:secret}).toString();await host.goto(hostURL.href);await viewer.goto(base);assert.equal(await host.evaluate(()=>typeof window.sameEndPilotTest),'undefined');await owned.checkpoint('before-real-capture');
 stage='real-capture-start';await host.locator('#independent-audio').check();await host.bringToFront();await host.click('#start');if(diagnosticMode){const outcome=await wait(async()=>{const value=await host.locator('#invite-output').inputValue();if(value)return 'invitation';const fatal=await host.locator('#message').evaluate(el=>el.classList.contains('error'));return fatal?'fatal':null;},'host startup',60000);if(outcome==='fatal')throw Error('visible startup failure');result.startupSucceeded=true;await host.click('#stop');throw Error('diagnostic stopped after successful startup');}await wait(async()=>await host.locator('#invite-output').inputValue(),'host invitation',60000);const cap=await inspect(host);result.capture=cap.capture;assert.equal(cap.capture.length,2);assert(cap.capture.every(t=>t.state==='live'));const videoTrack=cap.capture.find(t=>t.kind==='video');assert.equal(videoTrack.settings.displaySurface,'browser');assert.equal(videoTrack.settings.frameRate,30);assert(cap.capture.some(t=>t.kind==='audio'));
 const invitation=await host.locator('#invite-output').inputValue();assert(new URL(invitation).hash.includes('mode=independent-audio-v2'));stage='viewer-join';await viewer.fill('#invite-input',invitation);await viewer.click('#join');await viewer.waitForSelector('#viewer-panel:not(.hidden)',{timeout:30000});await viewer.bringToFront();await viewer.click('#play');
 stage='viewer-start';await wait(async()=>{const x=await inspect(viewer);return x.audio&&x.video&&!x.audio.paused&&!x.video.paused&&x.diagnostics?.frames>10&&x.diagnostics?.profile==='independent-audio-v2'?x:null},'native playback',75000);await viewer.evaluate(()=>{window.viewerStartupTrace.active=false;});await viewer.evaluate(async()=>{const a=document.querySelector('audio[data-role="independent-audio"]'),ctx=new AudioContext(),an=ctx.createAnalyser(),gain=ctx.createGain();an.fftSize=2048;an.smoothingTimeConstant=0;gain.gain.value=0;ctx.createMediaStreamSource(a.captureStream()).connect(an);an.connect(gain).connect(ctx.destination);await ctx.resume();window.captureProbeCtx=ctx;window.captureProbe=an;window.captureEvents=[];for(const [name,el] of [['audio',a],['video',document.querySelector('#player')]])for(const type of ['waiting','stalled','error','ended'])el.addEventListener(type,()=>captureEvents.push({name,type,at:performance.now(),code:el.error?.code??null}));});
 let first=await wait(async()=>{const x=await inspect(viewer);return x.rms>.005&&x.tone>-60?x:null},'actual audio graph',12000);const hostStart=await inspect(host);assert(hostStart.heads.some(h=>h.signed&&h.audioMap&&h.videoMap));assert(first.video.muted);assert(first.diagnostics.peerStats['audio.objectsVerified']>0&&first.diagnostics.peerStats['muxed.objectsVerified']>0);assert.equal(first.diagnostics.peerStats['audio.activePC'],1);assert.equal(first.diagnostics.peerStats['muxed.activePC'],1);const map=hostStart.heads.at(-1),eventBaseline=first.events.length;result.start={viewer:first,host:hostStart};
 stage='healthy-90-intervals';let previous=first,lastSource=hostStart,previousDrawn=await fixture.evaluate(()=>window.drawn);const failures=[];for(let i=0;i<90;i++){await sleep(1000);const [now,src,gen]=await Promise.all([inspect(viewer),inspect(host),fixture.evaluate(()=>({drawn:window.drawn,audioState:audio.state}))]);const elapsed=(now.at-previous.at)/1000,deltaFrames=now.diagnostics.frames-previous.diagnostics.frames,audioDelta=now.audio.time-previous.audio.time,videoDelta=now.video.time-previous.video.time,skew=common(map.videoMap,now.video.time)-common(map.audioMap,now.audio.time);const checks={wall:elapsed>=.95&&elapsed<=1.2,frames:deltaFrames>=29,audioClock:audioDelta>=.95,videoClock:videoDelta>=.95,tone:now.tone>-60,rms:now.rms>.005,skew:Math.abs(skew)<=.1,source:src.capture.length===2&&src.capture.every(t=>t.state==='live')&&src.diagnostics?.publisherState==='encoding'&&gen.audioState==='running'&&gen.drawn>previousDrawn,events:now.events.length===eventBaseline,errors:!now.diagnostics.errors.length};if(i%5===4){checks.objectProgress=now.diagnostics.objects>intervals[Math.max(0,i-5)]?.objects;checks.headProgress=src.heads.at(-1)?.audioSeq>lastSource.heads.at(-1)?.audioSeq&&src.heads.at(-1)?.videoSeq>lastSource.heads.at(-1)?.videoSeq;lastSource=src;}for(const [name,ok] of Object.entries(checks))if(!ok)failures.push({interval:i+1,check:name});intervals.push({interval:i+1,elapsed,deltaFrames,audioDelta,videoDelta,skew,rms:now.rms,tone:now.tone,objects:now.diagnostics.objects,sourceAudioSeq:src.heads.at(-1)?.audioSeq,sourceVideoSeq:src.heads.at(-1)?.videoSeq,drawn:gen.drawn,checks});previous=now;previousDrawn=gen.drawn;}
 result.intervalFailures=failures;assert.equal(intervals.length,90);assert.deepEqual(failures,[]);
 stage='pause-resume';await viewer.click('#pause');const pausedBefore=await inspect(viewer);await sleep(6000);const paused=await inspect(viewer);assert(paused.audio.paused&&paused.video.paused);assert(Math.abs(paused.audio.time-pausedBefore.audio.time)<.2&&Math.abs(paused.video.time-pausedBefore.video.time)<.2);assert(paused.diagnostics.objects>pausedBefore.diagnostics.objects);await viewer.click('#play');const resumed=await wait(async()=>{const x=await inspect(viewer);return !x.audio.paused&&!x.video.paused&&x.audio.time>paused.audio.time+.3&&x.video.time>paused.video.time+.3?x:null},'resume',20000);result.pause={before:pausedBefore,after:paused,resumed};
 stage='native-capture-end';await fixture.close();await wait(async()=>{const h=await inspect(host);return h.heads.some(x=>x.audioState==='ended'&&x.videoState==='ended')?h:null},'terminal signed head',60000);const drained=await wait(async()=>{const x=await inspect(viewer);return x.audio?.ended&&x.video?.ended?x:null},'native drain',60000);const endedHost=await inspect(host);assert(drained.events.some(e=>e.name==='audio'&&e.type==='ended')&&drained.events.some(e=>e.name==='video'&&e.type==='ended'));assert(!drained.events.some(e=>e.type==='error'));assert(endedHost.capture.every(t=>t.state==='ended'));result.nativeEnd={viewer:drained,host:endedHost};assert.deepEqual(http,[]);assert.deepEqual(pageErrors,[]);result.passed=true;
}catch(e){errors.push(stage+': '+e.message.replace(/https?:\/\/\S+/g,'<redacted>'));result.failureStage=stage;result.diagnostics=[];for(const p of [host,viewer])if(p&&!p.isClosed())try{result.diagnostics.push(await bound(inspect(p),'diagnostics',3000))}catch{result.diagnostics.push({unavailable:true})}}
finally{
 if(viewer&&!viewer.isClosed())await phase('viewer startup trace',async()=>{
  result.viewerStartupTrace=await viewer.evaluate(()=>window.viewerStartupTrace??null);
  if(!result.viewerStartupTrace)errors.push('viewer startup trace unavailable');
  else if(result.viewerStartupTrace.overflow)errors.push('viewer startup trace overflow');
 });
 if(viewer&&!viewer.isClosed())await phase('audio graph close',()=>viewer.evaluate(()=>window.captureProbeCtx?.close()));for(const c of contexts)await phase('context close',()=>c.close());if(owned){try{audit=await owned.close();if(!audit.passed)errors.push('owned browser cleanup failed')}catch{errors.push('owned browser cleanup exception')}}else errors.push('owned browser launch incomplete');await phase('control close',()=>control.close());const after=await snapshotInputs(true);for(const root of ['execution','reference']){if(after[root].unavailable)errors.push(root+' final input snapshot unavailable: '+after[root].code);else for(const p of paths)if(before[root][p]!==after[root][p])errors.push(root+' input changed: '+p);}for(const name of ['executable','node','framework']){if(after[name]?.unavailable)errors.push(name+' final input snapshot unavailable: '+after[name].code);else if(JSON.stringify(before[name])!==JSON.stringify(after[name]))errors.push(name+' inputs changed');}if(http.length)errors.push('unexpected HTTP');if(pageErrors.length)errors.push('page error');if(errors.length)result.passed=false;await mkdir('.local/pilot',{recursive:true});const file=`.local/pilot/independent-capture-${id}.json`;await writeFile(file,JSON.stringify({executionRoot,referenceRoot,frameworkRoot,virtualInputs,before,after,result,intervals,errors,http,pageErrors,browserAudit:audit},null,2)+'\n',{flag:'wx',mode:0o600});console.log(JSON.stringify({file,passed:result.passed,stage:result.failureStage,errors,intervals:intervals.length,cleanup:audit?.passed??false}));}
if(!result.passed)process.exitCode=1;

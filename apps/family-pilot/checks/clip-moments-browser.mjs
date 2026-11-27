import {clickChatPost} from './test-nickname.mjs';
import {OWNED_RESOURCE_INPUTS} from './owned-resource-inputs.mjs';
// Generated screen and tone only. Explicit P2P clip selection; no personal capture.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile,readdir} from 'node:fs/promises';
import {createControlServer} from '../server.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';
import {ASR_MODEL,ASR_RUNTIME,ASR_HTTP_ASSETS} from '../asr-assets.mjs';
const executablePath=process.env.PILOT_BROWSER,version=process.env.PILOT_VERSION,reportPath=process.env.PILOT_REPORT,legacy=undefined;
const publicMode=process.env.PILOT_PUBLIC==='1',soundless=false;
assert(executablePath?.startsWith('/')&&version&&reportPath?.startsWith('/'));assert(!publicMode||!legacy);
const hash=b=>createHash('sha256').update(b).digest('hex');
const files=[...(await readdir('src',{recursive:true})).filter(n=>n.endsWith('.ts')).map(n=>'src/'+n),...(await readdir('.')).filter(n=>n.endsWith('.mjs')||n.endsWith('.mts')),'infra/aws-control.mjs','index.html','dist/app.js','package-lock.json','checks/clip-moments-browser.mjs','checks/fixtures/shared-audio-english.wav','../../transcription/vendor/same-end-asr.js','../../transcription/vendor/same-end-asr.wasm',...OWNED_RESOURCE_INPUTS,'checks/owned-browser-safety.mjs','checks/owned-process-native.c','checks/owned-process-native-state.mjs',executablePath,process.execPath];
const hashes=async()=>Object.fromEntries(await Promise.all(files.map(async n=>[n,hash(await readFile(n))])));
let aiPosts=0,providerCalls=0,aiUrl;const before=await hashes(),control=publicMode?undefined:createControlServer({testMode:true,maxPeers:8,iceServers:[],commentaryGenerate:async({transcripts:[t]})=>{providerCalls++;return {text:'The sampled audio contains this speech.',model:'deepseek-flash',evidence:[{id:t.id,revision:t.revision,quote:t.text.slice(0,Math.min(100,t.text.length))}]}}});
const diagnostic={requests:[],responses:[],rows:[],hostStates:{},purposes:{}};const requestPurpose=new WeakMap(),responseTasks=[];
let base,secret,owned,audit,failure,stage='setup';console.log(JSON.stringify({stage}));const pages=[],contexts=[],errors=[],checks={},observations=[],failureStates=[];
const bounded=async(p,ms=20000)=>{let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Deadline exceeded')),ms)})])}finally{clearTimeout(timer)}};
// Record only categories and counts; never persist response text or request contents.
function recordAiRequest(request,body){
 const purpose=body.purpose==='clip-caption'?'clip-caption':'other';
 requestPurpose.set(request,purpose);
 diagnostic.purposes[purpose]=(diagnostic.purposes[purpose]||0)+1;
 diagnostic.requests.push({ordinal:aiPosts,purpose});
}
function recordAiResponse(response){
 const request=response.request();
 if(response.url()!==aiUrl||request.method()!=='POST')return;
 const record={purpose:requestPurpose.get(request)||'unknown',status:response.status(),body:'unread',resultNonempty:false,errored:!response.ok()};
 diagnostic.responses.push(record);
 responseTasks.push((async()=>{
  try{
   const raw=await bounded(response.text(),10000);
   if(raw.length>12288){record.body='oversize';return}
   try{
    const body=JSON.parse(raw);
    record.body='json';
    record.resultNonempty=typeof body?.result?.text==='string'&&!!body.result.text.trim();
    record.errored ||= !!body?.error;
   }catch{record.body='non-json'}
  }catch{record.body='unavailable';record.errored=true}
 })());
}
function recordAiRequestFailure(request){
 if(request.url()!==aiUrl||request.method()!=='POST')return;
 diagnostic.responses.push({purpose:requestPurpose.get(request)||'unknown',status:null,body:'request-failed',resultNonempty:false,errored:true});
}
async function captureRowStates(){
 await Promise.allSettled(responseTasks);
 for(let i=0;i<pages.length;i++){
  const page=i===0?'host':'viewer';
  try{
   const result=await pages[i].evaluate(()=>{
    const state=id=>{
     const text=document.querySelector(id)?.textContent||'';
     if(/unavailable|error|failed|stopped after/i.test(text))return 'error-or-unavailable';
     if(/generating|reading|queued|transcribing/i.test(text))return 'working';
     if(/added|ready|waiting/i.test(text))return 'ready-or-waiting';
     return text?'other':'missing';
    };
    const rows=[...document.querySelectorAll('#room-timeline > li[data-entry-type="clip"]')].slice(0,2).map((row,index)=>({
     ordinal:index+1,descriptionPresent:!!row.querySelector('p.small')?.textContent?.includes('Caption')
    }));
    return {rows,caption:state('#clip-caption-status'),transcript:state('#transcript-status')};
   });
   diagnostic.rows.push({page,rows:result.rows});
   if(i===0)diagnostic.hostStates={caption:result.caption,transcript:result.transcript};
  }catch{diagnostic.rows.push({page,error:'unavailable'})}
 }
}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const cards=p=>p.locator('#room-timeline > li[data-entry-type="clip"][data-clip-id]');
const action=(p,name)=>cards(p).first().locator(`[data-action="${name}"]`);
const diagnostics=p=>p.evaluate(()=>JSON.parse(document.querySelector('#diagnostics').textContent));
const ready=(p,count)=>p.waitForFunction(count=>document.querySelector('#chat-status').textContent.startsWith(count+' chat connection')&&!document.querySelector('#chat-send').disabled&&clipProbe.sockets.at(-1)?.readyState===WebSocket.OPEN,count,{timeout:30000});
async function say(p,text,count){await p.fill('#chat-text',text);await clickChatPost(p);await p.waitForFunction(({text,count})=>[...document.querySelectorAll(document.querySelector('#room-timeline')?'#room-timeline > li[data-entry-type="text"]':'#chat-entries > p')].some(e=>e.textContent.includes(text)&&e.textContent.toLowerCase().includes('accepted by '+count)),{text,count},{timeout:20000});}
async function playback(p){await action(p,'play').click();await p.bringToFront();await p.waitForFunction(()=>{const v=document.querySelector('#clip-player');return v.currentTime>.5&&!v.paused&&v.getVideoPlaybackQuality().totalVideoFrames>5},null,{timeout:30000});await p.evaluate(async()=>{const v=document.querySelector('#clip-player'),c=new AudioContext(),a=c.createAnalyser();a.fftSize=2048;c.createMediaElementSource(v).connect(a);a.connect(c.destination);await c.resume();window.clipTone={c,a}});let rms=0;for(let i=0;i<30;i++){rms=Math.max(rms,await p.evaluate(()=>{const b=new Float32Array(clipTone.a.fftSize);clipTone.a.getFloatTimeDomainData(b);return Math.sqrt(b.reduce((n,v)=>n+v*v,0)/b.length)}));if(rms>.001)break;await wait(100)}assert(rms>.001,'decoded generated speech audio');observations.push({decodedSpeechRms:rms})}
try{
 if(control){
 await bounded(new Promise((r,j)=>{control.server.once('error',j);control.server.listen(0,'127.0.0.1',r)}));base=`http://127.0.0.1:${control.server.address().port}/`;}
 else{const outputs=JSON.parse(await readFile(process.env.PILOT_DEPLOYMENT_FILE,'utf8'));base=Array.isArray(outputs)?outputs.find(x=>x.OutputKey==='FrontendUrl').OutputValue:outputs.FrontendUrl;secret=(await readFile(process.env.PILOT_SECRET_FILE,'utf8')).trim();for(const [path,file]of [['/','index.html'],['/app.js','dist/app.js']]){const r=await fetch(new URL(path,base));assert(r.ok);assert.equal(hash(Buffer.from(await r.arrayBuffer())),hash(await readFile(file)),'served asset matches reviewed release');}}
 const cfg=await bounded(fetch(new URL('/api/config',base),{redirect:'error'}));assert(cfg.ok&&new URL(cfg.url).origin===new URL(base).origin);const configText=await bounded(cfg.text());assert(configText.length<=12288);const ai=JSON.parse(configText).commentary;assert(ai?.available===true&&ai.intervalMs===30000&&ai.maxRequests===240&&typeof ai.url==='string');const target=new URL(ai.url,base);assert(!target.username&&!target.password&&!target.hash&&!target.search);assert(publicMode?(target.protocol==='https:'&&/^[a-z0-9]+\.lambda-url\.eu-west-1\.on\.aws$/.test(target.hostname)&&target.pathname==='/'):(target.origin===new URL(base).origin&&target.pathname==='/api/commentary'));aiUrl=target.href;
 const title='Same End Synthetic Football Moments';const wav=(await readFile('checks/fixtures/shared-audio-english.wav')).toString('base64');
 owned=await launchOwnedBrowser({executablePath,version,label:'clip-rounds',args:[`--auto-select-tab-capture-source-by-title=${title}`,'--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
 for(let i=0;i<2;i++){
  const context=await owned.browser.newContext(i===1?{viewport:{width:393,height:852},isMobile:true,hasTouch:true}:{});contexts.push(context);
  await context.addInitScript(soundless=>{
   const p=window.clipProbe={capture:[],captureRequests:0,clones:[],cardMetadata:[],holdPicker:false,microphone:0,binaryReceived:0,binarySent:0,holdBinary:false,heldBinary:0,cloudMarkers:0,cloudHeads:0,revoked:0,channels:[],sockets:[],transcripts:[]};
   const mono=performance.now.bind(performance);const remember=t=>{if(!p.clones.some(c=>c.track===t))p.clones.push({track:t,kind:t.kind,at:mono()})};const clone=MediaStreamTrack.prototype.clone,streamClone=MediaStream.prototype.clone;MediaStreamTrack.prototype.clone=function(){const result=Reflect.apply(clone,this,[]);remember(result);return result};MediaStream.prototype.clone=function(){const result=Reflect.apply(streamClone,this,[]);for(const track of result.getTracks())remember(track);return result};
   const NativePC=RTCPeerConnection,NativeWS=WebSocket,dcSend=RTCDataChannel.prototype.send,wsSend=WebSocket.prototype.send,revoke=URL.revokeObjectURL;
   const attach=ch=>{p.channels.push(ch);ch.addEventListener('message',e=>{if(e.data instanceof ArrayBuffer)p.binaryReceived+=e.data.byteLength;if(typeof e.data==='string')try{const m=JSON.parse(e.data);if(m.type==='automatic-transcript'&&!p.transcripts.includes(m.id))p.transcripts.push(m.id);if(m.type==='clip-card'&&!p.cardMetadata.some(c=>c.id===m.clipId))p.cardMetadata.push({id:m.clipId,duration:m.durationMs,bytes:m.totalBytes,at:mono()})}catch{}})};
   RTCDataChannel.prototype.send=function(data){if(data instanceof ArrayBuffer||ArrayBuffer.isView(data)){p.binarySent+=data.byteLength;if(p.holdBinary){p.heldBinary++;return}}return Reflect.apply(dcSend,this,[data])};
   window.RTCPeerConnection=new Proxy(NativePC,{construct(target,args,newTarget){const pc=Reflect.construct(target,args,newTarget),create=pc.createDataChannel.bind(pc);pc.createDataChannel=(...args)=>{const ch=create(...args);attach(ch);return ch};pc.addEventListener('datachannel',e=>attach(e.channel));return pc}});
   const inspect=data=>{if(typeof data!=='string')return;if(data.includes('clip-rounds-fixture-'))p.cloudMarkers++;try{if(JSON.parse(data).type==='head')p.cloudHeads++}catch{}};
   WebSocket.prototype.send=function(data){inspect(data);return Reflect.apply(wsSend,this,[data])};
   window.WebSocket=new Proxy(NativeWS,{construct(target,args,newTarget){const ws=Reflect.construct(target,args,newTarget);p.sockets.push(ws);ws.addEventListener('message',e=>inspect(e.data));return ws}});
   URL.revokeObjectURL=function(url){p.revoked++;return Reflect.apply(revoke,this,[url])};
   if(navigator.mediaDevices){const display=navigator.mediaDevices.getDisplayMedia?.bind(navigator.mediaDevices);if(display)navigator.mediaDevices.getDisplayMedia=async options=>{p.captureRequests++;const stream=await display(soundless?{...options,audio:false}:options);p.capture.push(stream);if(p.holdPicker)await new Promise(resolve=>p.releasePicker=resolve);return stream};navigator.mediaDevices.getUserMedia=async()=>{p.microphone++;throw Error('Microphone not used in clip fixture')}}
  },soundless);
  const page=await context.newPage();pages.push(page);page.on('pageerror',e=>errors.push(e.name));await page.route(url=>url.href===aiUrl,async route=>{const r=route.request();if(r.method()==='OPTIONS'){await route.continue();return}if(r.method()!=='POST'||i!==0||++aiPosts>3){errors.push('ai-request-limit');await route.abort();return}try{const b=JSON.parse(r.postData()||'');recordAiRequest(r,b);if(Object.keys(b).sort().join(',')!=='purpose,requestId,roomId,sourceKey,transcripts'||b.purpose!=='clip-caption'||!Array.isArray(b.transcripts)||b.transcripts.length<1||b.transcripts.length>2||b.transcripts.some(t=>t.type!=='clip-audio-transcript'))errors.push('ai-request-shape')}catch{errors.push('ai-request-shape')}await route.continue()});page.on('response',recordAiResponse);page.on('requestfailed',recordAiRequestFailure);page.on('request',r=>{const u=new URL(r.url());if(u.href===aiUrl)return;if(['http:','https:'].includes(u.protocol)&&(u.origin!==new URL(base).origin||u.search||!['/','/app.js','/api/config','/api/rooms','/api/socket-ticket',...Object.keys(ASR_HTTP_ASSETS)].includes(u.pathname)))errors.push('unexpected-http');if(r.url().includes('clip-rounds-fixture-')||r.postData()?.includes('clip-rounds-fixture-'))errors.push('clip-marker-in-http')});
  const url=new URL(base);if(i===0&&secret)url.hash=new URLSearchParams({host:secret}).toString();await page.goto(url.href);await page.waitForFunction(()=>!document.querySelector('#start-chat').disabled);
 }
 const [host,a]=pages,participants=1;
 const fixture=await contexts[0].newPage();await fixture.setContent(`<!doctype html><title>${title}</title><canvas width="640" height="360"></canvas><audio loop autoplay src="data:audio/wav;base64,${wav}"></audio><script>const c=document.querySelector('canvas').getContext('2d');let n=0;setInterval(()=>{c.fillStyle='#173b31';c.fillRect(0,0,640,360);c.strokeStyle='white';c.strokeRect(20,20,600,320);c.fillStyle='#ffd658';c.beginPath();c.arc((n++*7)%560+40,180,12,0,7);c.fill()},50)</script>`);await fixture.waitForFunction(()=>document.querySelector('audio').currentTime>0);
 stage='room';console.log(JSON.stringify({stage}));await host.click('#start-chat');await host.waitForFunction(()=>!!document.querySelector('#invite-output').value);const invite=await host.locator('#invite-output').inputValue();for(const p of pages.slice(1)){await p.fill('#invite-input',invite);await p.locator('#forwarding').setChecked(false);await p.click('#join');await p.waitForSelector('#viewer-panel:not(.hidden)');}for(const p of pages)await ready(p,participants);
 await say(host,'clip-rounds-fixture-before',participants);

 stage='prepare-model';console.log(JSON.stringify({stage}));await host.click('#clip-ai-options > summary');await host.click('#transcript-prepare');await host.waitForFunction(()=>document.querySelector('#transcript-status').textContent.includes('model ready'),null,{timeout:120000});
 stage='start-source';console.log(JSON.stringify({stage}));await host.check('#clip-caption-opt-in');await host.check('#clip-still-opt-in');await owned.checkpoint('before-moments-capture');await host.bringToFront();const started=Date.now();await host.click('#moments-start');await host.waitForFunction(()=>clipProbe.captureRequests===1&&clipProbe.capture[0]?.getVideoTracks().some(t=>t.readyState==='live'),null,{timeout:30000});await host.waitForFunction(()=>clipProbe.clones.filter(c=>c.kind==='video').length>=2&&clipProbe.clones.filter(c=>c.kind==='video').some(c=>c.track.readyState==='ended'),null,{timeout:30000});assert.equal(await cards(a).count(),0);if(!publicMode){const state=await host.evaluate(()=>sameEndPilotTest.storyState());assert(state.drafts>0&&state.retainedBytes>0);observations.push({localDrafts:state.drafts,localDraftBytes:state.retainedBytes})}assert.equal(await host.evaluate(()=>clipProbe.captureRequests),1);assert(await host.evaluate(()=>clipProbe.capture[0].getTracks().every(t=>t.readyState==='live')));checks.onePickerAndPrivateDrafts=true;
 stage='cue-publication';console.log(JSON.stringify({stage}));await host.check('#transcript-opt-in');await a.waitForFunction(()=>[...document.querySelectorAll('#room-timeline > li[data-entry-type="clip"]')].some(e=>/audio hint: goal/i.test(e.textContent)),null,{timeout:100000});assert.equal(await host.evaluate(()=>clipProbe.captureRequests),1);checks.speechCueSelectedMoment=true;
 stage='caption-with-live';console.log(JSON.stringify({stage}));await a.waitForFunction(()=>document.querySelector('#room-timeline > li[data-entry-type=\"clip\"] p.small')?.textContent.includes('Caption'),null,{timeout:150000});assert(await host.locator('#transcript-opt-in').isChecked());assert(aiPosts>=1&&aiPosts<=3);if(!publicMode)assert(providerCalls>=1&&providerCalls<=3);const beforeLater=await a.evaluate(()=>clipProbe.transcripts.length);await a.waitForFunction(n=>clipProbe.transcripts.length>n,beforeLater,{timeout:90000});await host.uncheck('#clip-caption-opt-in');checks.liveAndClipCaptionProgress=true;
 stage='picture-and-playback';console.log(JSON.stringify({stage}));await a.waitForFunction(()=>document.querySelector('[data-action=picture][aria-disabled=false]'),null,{timeout:30000});await action(a,'picture').click();await a.waitForFunction(()=>{const i=document.querySelector('img.clip-picture');return i?.complete&&i.naturalWidth>0},null,{timeout:30000});assert.equal(await cards(a).first().getAttribute('data-local'),'false');await action(a,'get').click();await a.waitForSelector('#room-timeline [data-entry-type="clip"][data-local="true"]',{timeout:60000});await playback(a);checks.pictureAndAudioVideo=true;
 stage='coordinator-reconnect';console.log(JSON.stringify({stage}));const socketCount=await host.evaluate(()=>clipProbe.sockets.length);await host.evaluate(()=>clipProbe.sockets.at(-1).close());await host.waitForFunction(n=>clipProbe.sockets.length>n&&clipProbe.sockets.at(-1).readyState===WebSocket.OPEN,socketCount,{timeout:30000});for(const p of pages)await ready(p,1);assert.equal(await host.evaluate(()=>clipProbe.captureRequests),1);assert(await host.evaluate(()=>clipProbe.capture[0].getTracks().every(t=>t.readyState==='live')));await say(a,'clip-rounds-fixture-after-reconnect',1);checks.retainedSourceAcrossReconnect=true;const transcriptBeforeReconnect=await a.evaluate(()=>clipProbe.transcripts.length);await a.waitForFunction(n=>clipProbe.transcripts.length>n,transcriptBeforeReconnect,{timeout:90000});assert(await host.locator('#transcript-opt-in').isChecked());await host.uncheck('#transcript-opt-in');checks.transcriptResumesAfterReconnect=true;
 stage='baseline-publication';console.log(JSON.stringify({stage}));await a.waitForFunction(()=>[...document.querySelectorAll('#room-timeline > li[data-entry-type="clip"]')].some(e=>/recorded moment/i.test(e.textContent)&&!/audio hint:/i.test(e.textContent)),null,{timeout:Math.max(10000,started+350000-Date.now())});const elapsed=Date.now()-started;assert(elapsed>=295000);assert((await cards(a).count())>=2);observations.push({baselineElapsedMs:elapsed});assert.equal(await host.evaluate(()=>clipProbe.captureRequests),1);checks.productionBaselineAndHistory=true;
 stage='offline-reconnect-stop';console.log(JSON.stringify({stage}));const cdp=await contexts[0].newCDPSession(host);await cdp.send('Network.enable');try{
  await cdp.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  await host.evaluate(()=>clipProbe.sockets.at(-1).close());
  await host.waitForFunction(()=>{const b=document.querySelector('#story-capture-bar'),s=document.querySelector('#moments-connection');return b&&!b.classList.contains('hidden')&&/reconnect/i.test(s?.textContent||'')&&clipProbe.capture[0]?.getTracks().some(t=>t.readyState==='live')},null,{timeout:15000});
  await host.click('#moments-stop-global');await host.waitForFunction(()=>clipProbe.capture.every(s=>s.getTracks().every(t=>t.readyState==='ended'))&&clipProbe.clones.every(c=>c.track.readyState==='ended'),null,{timeout:15000});
  const counts=await host.evaluate(()=>({requests:clipProbe.captureRequests,clones:clipProbe.clones.length}));assert.equal(counts.requests,1);
  await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});await wait(6000);
  assert.deepEqual(await host.evaluate(()=>({requests:clipProbe.captureRequests,clones:clipProbe.clones.length})),counts);assert(await host.evaluate(()=>clipProbe.capture.every(s=>s.getTracks().every(t=>t.readyState==='ended'))&&clipProbe.clones.every(c=>c.track.readyState==='ended')));checks.stopDuringOfflineReconnectReleasesTracks=true;
 }finally{await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1}).catch(()=>{});await cdp.detach().catch(()=>{})}
 for(const p of pages){const x=await p.evaluate(()=>({microphone:clipProbe.microphone,cloudMarkers:clipProbe.cloudMarkers,cloudHeads:clipProbe.cloudHeads}));assert.deepEqual(x,{microphone:0,cloudMarkers:0,cloudHeads:0})}checks.noCoordinatorMediaOrMicrophone=true;assert.deepEqual(errors,[]);
}catch(error){failure={stage,name:error.name,reason:'Controlled moments verification failed; private inputs omitted'};for(const p of pages)try{failureStates.push(await p.evaluate(()=>({requests:clipProbe.captureRequests,activeOriginal:clipProbe.capture.flatMap(s=>s.getTracks()).filter(t=>t.readyState==='live').length,activeClones:clipProbe.clones.filter(c=>c.track.readyState==='live').length,cards:document.querySelectorAll('#room-timeline > li[data-entry-type="clip"]').length,status:document.querySelector('#moments-status')?.textContent}))) }catch{}process.exitCode=1}
finally{await captureRowStates();for(const p of pages)if(!p.isClosed())await bounded(p.evaluate(()=>document.querySelector('#leave')?.click())).catch(()=>errors.push('room-cleanup'));for(const c of contexts)await bounded(c.close()).catch(()=>errors.push('context-cleanup'));if(owned)audit=await owned.close().catch(()=>undefined);if(control)await bounded(control.close()).catch(()=>errors.push('server-cleanup'))}
const required=['onePickerAndPrivateDrafts','speechCueSelectedMoment','pictureAndAudioVideo','retainedSourceAcrossReconnect','productionBaselineAndHistory','stopDuringOfflineReconnectReleasesTracks','noCoordinatorMediaOrMicrophone','liveAndClipCaptionProgress','transcriptResumesAfterReconnect'];
observations.push({aiPosts,providerCalls:publicMode?'not observable':providerCalls});const after=await hashes(),unchanged=JSON.stringify(before)===JSON.stringify(after),report={passed:!failure&&required.every(name=>checks[name]===true)&&Object.keys(checks).length===required.length&&errors.length===0&&audit?.passed&&unchanged,publicMode,scope:'Owned Chrome on one Mac; synthetic football canvas and prerecorded speech; production timing including five-minute baseline; simultaneous local live and clip-sample speech with '+(publicMode?'real bounded AI gateway':'deterministic local AI response')+'; forced host coordinator socket closure and offline Stop during reconnection; physical devices and separate networks not tested.',checks,observations,diagnostic,failureStates,failure,errors,inputsUnchanged:unchanged,before,after,audit,separateNetworks:false,physicalDevices:false,physicalAudibility:false};await writeFile(reportPath,JSON.stringify(report,null,2)+'\n',{mode:0o600});console.log(JSON.stringify({passed:report.passed,publicMode,checks,failure,errors,inputsUnchanged:unchanged,normalCleanup:audit?.passed}));if(!report.passed)process.exitCode=1;

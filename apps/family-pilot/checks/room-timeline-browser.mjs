import {clickChatPost} from './test-nickname.mjs';
import {PAGE_ASSETS} from '../photo-assets.mjs';
import {openJoinSettings, openRoomSettings} from './room-settings-browser-controls.mjs';
import {startAutomaticClipCapture, waitForAutomaticClip, stopAutomaticClipCapture, disableAutomaticClipEnrichment} from './automatic-clip-browser-fixture.mjs';
import {OWNED_RESOURCE_INPUTS} from './owned-resource-inputs.mjs';
// Generated screen and tone only. Explicit P2P clip selection; no personal capture.
import assert from 'node:assert/strict';
import {openFeedPost,playReadyVideo} from './feed-page-browser-helpers.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {readFile,writeFile,readdir} from 'node:fs/promises';
import {createControlServer} from '../server.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';
const executablePath=process.env.PILOT_BROWSER,version=process.env.PILOT_VERSION,reportPath=process.env.PILOT_REPORT,legacy=undefined;
const publicMode=process.env.PILOT_PUBLIC==='1',soundless=process.env.PILOT_CLIP_SOUNDLESS==='1';
assert(executablePath?.startsWith('/')&&version&&reportPath?.startsWith('/'));assert(!publicMode||!legacy);
const hash=b=>createHash('sha256').update(b).digest('hex');
const files=[...(await readdir('src',{recursive:true})).filter(n=>n.endsWith('.ts')).map(n=>'src/'+n),...(await readdir('.')).filter(n=>n.endsWith('.mjs')||n.endsWith('.mts')),'infra/aws-control.mjs','index.html','dist/app.js','package-lock.json','checks/room-timeline-browser.mjs','checks/feed-page-browser-helpers.mjs','checks/automatic-clip-browser-fixture.mjs','checks/room-settings-browser-controls.mjs',...OWNED_RESOURCE_INPUTS,'checks/owned-browser-safety.mjs','checks/owned-process-native.c','checks/owned-process-native-state.mjs',executablePath,process.execPath,...(legacy?[legacy+'/index.html',legacy+'/dist/app.js']:[])];
const hashes=async()=>Object.fromEntries(await Promise.all(files.map(async n=>[n,hash(await readFile(n))])));
const before=await hashes(),control=publicMode?undefined:createControlServer({testMode:true,maxPeers:8,iceServers:[]});
let base,secret,owned,audit,failure,stage='setup';const pages=[],contexts=[],errors=[],checks={},observations=[],failureStates=[];
const bounded=async(p,ms=20000)=>{let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Deadline exceeded')),ms)})])}finally{clearTimeout(timer)}};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const cards=p=>p.locator('#room-timeline > li[data-entry-type="clip"][data-clip-id]');
const action=(p,name)=>cards(p).first().locator(`[data-action="${name}"]`);
const diagnostics=p=>p.evaluate(()=>JSON.parse(document.querySelector('#diagnostics').textContent));
const ready=(p,count)=>p.waitForFunction(count=>document.querySelector('#chat-status').textContent.startsWith(count+' chat connection')&&!document.querySelector('#chat-send').disabled&&clipProbe.sockets.at(-1)?.readyState===WebSocket.OPEN,count,{timeout:30000});
async function say(p,text,count){await p.fill('#chat-text',text);await clickChatPost(p);await p.waitForFunction(({text,count})=>[...document.querySelectorAll(document.querySelector('#room-timeline')?'#room-timeline > li[data-entry-type="text"]':'#chat-entries > p')].some(e=>e.textContent.includes(text)&&e.textContent.toLowerCase().includes('accepted by '+count)),{text,count},{timeout:20000});}
async function playback(p){await playReadyVideo(p,cards(p).first());await p.waitForFunction(()=>{const v=document.querySelector('#clip-player');return v.currentTime>1&&!v.paused&&v.getVideoPlaybackQuality().totalVideoFrames>10},null,{timeout:30000});if(soundless){observations.push({pictureOnlyAdvancing:true});return}await p.evaluate(async()=>{const v=document.querySelector('#clip-player');if(!window.clipTone){const c=new AudioContext(),a=c.createAnalyser();a.fftSize=2048;c.createMediaElementSource(v).connect(a);a.connect(c.destination);window.clipTone={c,a};}await clipTone.c.resume()});let heard=false;for(let i=0;i<10;i++){const s=await p.evaluate(()=>{const {c,a}=clipTone,b=new Float32Array(a.fftSize);a.getFloatTimeDomainData(b);const rms=Math.sqrt(b.reduce((n,v)=>n+v*v,0)/b.length),f=new Float32Array(a.frequencyBinCount);a.getFloatFrequencyData(f);const bin=Math.round(440/(c.sampleRate/a.fftSize)),tone=Math.max(f[bin-1],f[bin],f[bin+1]);const v=document.querySelector('#clip-player');return {rms,tone,frames:v.getVideoPlaybackQuality().totalVideoFrames,time:v.currentTime,running:c.state==='running'}});if(s.rms>.001&&s.tone> -55&&s.running){heard=true;observations.push({decoded440HzTone:true,toneDb:s.tone,frames:s.frames,playhead:s.time});break}await wait(100)}assert(heard,'decoded generated tone from selected clip');}

const texts=p=>p.locator('#room-timeline > li[data-entry-type="text"]');
const textRow=(p,text)=>texts(p).filter({hasText:text});
const wireText=(p,value)=>p.evaluate(value=>{const raw=JSON.stringify(value);for(const ch of clipProbe.channels)if(ch.label.includes('room-chat')&&ch.readyState==='open')ch.send(raw)},value);
const order=p=>p.evaluate(()=>[...document.querySelectorAll('#room-timeline > li')].filter(e=>e.dataset.entryType==='clip'||e.dataset.entryType==='text').map(e=>e.dataset.entryType==='clip'?'clip:'+e.dataset.clipId:'text:'+e.querySelector('span').textContent));
async function readerAnchor(p){
 const card=cards(p).first();await openFeedPost(p,card);
 await card.evaluate(row=>{
  const button=row.querySelector('[data-action="get"]');
  row.scrollIntoView({block:'center'});
  button.focus({preventScroll:true});
  clipProbe.focusButton=button;clipProbe.anchor=row;clipProbe.offset=row.getBoundingClientRect().top;clipProbe.announcementChanges=0;
  if(!clipProbe.observer){
   clipProbe.observer=new MutationObserver(records=>clipProbe.announcementChanges+=records.length);
   clipProbe.observer.observe(document.querySelector('#timeline-announcement'),{subtree:true,childList:true,characterData:true});
  }
 });
}
async function stableReader(p){
 assert(await p.evaluate(()=>document.activeElement===clipProbe.focusButton&&Math.abs(clipProbe.anchor.getBoundingClientRect().top-clipProbe.offset)<3),'focused control and read position preserved');
}

try{
 if(control){if(legacy){const markup=await readFile(legacy+'/index.html','utf8'),oldApp=await readFile(legacy+'/dist/app.js');assert.equal(hash(oldApp),'95725dbc4b6ae3b8be1f7c62ce9dbfc141fc9a569efd9087c375c38a9371b897');const handlers=control.server.listeners('request');control.server.removeAllListeners('request');control.server.on('request',(req,res)=>{if(req.url==='/legacy.html'||req.url==='/legacy-app.js'){res.writeHead(200,{'Content-Type':req.url==='/legacy.html'?'text/html':'text/javascript','Cache-Control':'no-store'});res.end(req.url==='/legacy.html'?markup.replace('src="/app.js"','src="/legacy-app.js"'):oldApp);return}for(const handler of handlers)handler.call(control.server,req,res)});}
 await bounded(new Promise((r,j)=>{control.server.once('error',j);control.server.listen(0,'127.0.0.1',r)}));base=`http://127.0.0.1:${control.server.address().port}/`;}
 else{const outputs=JSON.parse(await readFile(process.env.PILOT_DEPLOYMENT_FILE,'utf8'));base=Array.isArray(outputs)?outputs.find(x=>x.OutputKey==='FrontendUrl').OutputValue:outputs.FrontendUrl;secret=(await readFile(process.env.PILOT_SECRET_FILE,'utf8')).trim();for(const [path,file]of [['/','index.html'],['/app.js','dist/app.js']]){const r=await fetch(new URL(path,base));assert(r.ok);assert.equal(hash(Buffer.from(await r.arrayBuffer())),hash(await readFile(file)),'served asset matches reviewed release');}}
 const title='Same End Selectable Clip Generated Fixture 916f';
 owned=await launchOwnedBrowser({executablePath,version,label:'selectable-clips',headless:false,args:['--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns',`--auto-select-tab-capture-source-by-title=${title}`,'--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
 for(let i=0;i<(legacy?4:3);i++){
  const context=await owned.browser.newContext(i===2?{viewport:{width:393,height:852},isMobile:true,hasTouch:true}:{});contexts.push(context);
  await context.addInitScript(soundless=>{
   const p=window.clipProbe={capture:[],microphone:0,holdAcks:false,heldAcks:[],lastExpiry:0,expiryCallback:null,binaryReceived:0,binarySent:0,holdBinary:false,heldBinary:0,cloudMarkers:0,cloudHeads:0,revoked:0,channels:[],sockets:[]};
   const NativePC=RTCPeerConnection,NativeWS=WebSocket,dcSend=RTCDataChannel.prototype.send,wsSend=WebSocket.prototype.send,revoke=URL.revokeObjectURL;
   const nativeTimeout=window.setTimeout.bind(window);window.setTimeout=(fn,ms,...args)=>{if(ms>1700000&&ms<=1800000)p.expiryCallback=fn;return nativeTimeout(fn,ms,...args)};
   const attach=ch=>{p.channels.push(ch);ch.addEventListener('message',e=>{if(e.data instanceof ArrayBuffer)p.binaryReceived+=e.data.byteLength;if(typeof e.data==='string')try{const m=JSON.parse(e.data);if(m.type==='clip-card')p.lastExpiry=m.expiresAtMs}catch{}})};
   RTCDataChannel.prototype.send=function(data){if(typeof data==='string')try{const m=JSON.parse(data);if(p.holdAcks&&m.type==='ack'){p.heldAcks.push({ch:this,data});return}}catch{}if(data instanceof ArrayBuffer||ArrayBuffer.isView(data)){p.binarySent+=data.byteLength;if(p.holdBinary){p.heldBinary++;return}}return Reflect.apply(dcSend,this,[data])};
   window.RTCPeerConnection=new Proxy(NativePC,{construct(target,args,newTarget){const pc=Reflect.construct(target,args,newTarget),create=pc.createDataChannel.bind(pc);pc.createDataChannel=(...args)=>{const ch=create(...args);attach(ch);return ch};pc.addEventListener('datachannel',e=>attach(e.channel));return pc}});
   const inspect=data=>{if(typeof data!=='string')return;if(data.includes('selectable-clip-fixture-'))p.cloudMarkers++;try{if(JSON.parse(data).type==='head')p.cloudHeads++}catch{}};
   WebSocket.prototype.send=function(data){inspect(data);return Reflect.apply(wsSend,this,[data])};
   window.WebSocket=new Proxy(NativeWS,{construct(target,args,newTarget){const ws=Reflect.construct(target,args,newTarget);p.sockets.push(ws);ws.addEventListener('message',e=>inspect(e.data));return ws}});
   URL.revokeObjectURL=function(url){p.revoked++;return Reflect.apply(revoke,this,[url])};
   if(navigator.mediaDevices){const display=navigator.mediaDevices.getDisplayMedia?.bind(navigator.mediaDevices);if(display)navigator.mediaDevices.getDisplayMedia=async options=>{const stream=await display(soundless?{...options,audio:false}:options);p.capture.push(stream);return stream};navigator.mediaDevices.getUserMedia=async()=>{p.microphone++;throw Error('Microphone not used in clip fixture')}}
  },soundless);
  const page=await context.newPage();pages.push(page);page.on('pageerror',e=>errors.push(e.name));page.on('request',r=>{const u=new URL(r.url());if(['http:','https:'].includes(u.protocol)&&(u.origin!==new URL(base).origin||u.search||!['/','/app.js',...Object.keys(PAGE_ASSETS),'/api/config','/api/rooms','/api/socket-ticket','/api/directory','/legacy.html','/legacy-app.js'].includes(u.pathname)))errors.push('unexpected-http');if(r.url().includes('selectable-clip-fixture-')||r.postData()?.includes('selectable-clip-fixture-'))errors.push('clip-marker-in-http')});
  const url=new URL(i===3?'/legacy.html':base,base);if(i===0&&secret)url.hash=new URLSearchParams({host:secret}).toString();await page.goto(url.href);await page.waitForFunction(()=>!document.querySelector('#start-chat').disabled);
 }

 const [host,a,b]=pages;
 const fixture=await contexts[0].newPage();await fixture.setContent(`<!doctype html><title>${title}</title><canvas width="640" height="360"></canvas><script>const c=document.querySelector('canvas').getContext('2d');let n=0;setInterval(()=>{c.fillStyle='#173b31';c.fillRect(0,0,640,360);c.fillStyle='#ffd658';c.fillRect((n++*11)%560,100,80,80)},50);window.audio=new AudioContext();const o=audio.createOscillator(),g=audio.createGain();o.frequency.value=440;g.gain.value=.12;o.connect(g).connect(audio.destination);o.start();audio.resume();</script>`);
 stage='room';await host.click('#start-chat');await host.waitForFunction(()=>!!document.querySelector('#invite-output').value);const invite=await host.locator('#invite-output').inputValue();for(const p of [a,b]){await p.fill('#invite-input',invite);await openJoinSettings(p);await p.check('#forwarding');await p.uncheck('#join-video-auto');await p.uncheck('#join-pictures-auto');await p.click('#join');await p.waitForSelector('#session-panel:not(.hidden)')}for(const p of pages)await ready(p,2);
 for(const p of pages){assert.equal(await p.locator('#room-timeline').count(),1);assert.equal(await p.locator('#chat-entries,#clip-cards').count(),0)}
 stage='before-clip';await say(host,'selectable-clip-fixture-timeline-before',2);for(let n=0;n<8;n++){await wait(180);await say(host,'selectable-clip-fixture-earlier-'+n,2)}
 stage='capture';await disableAutomaticClipEnrichment(host);const sourceNote='selectable-clip-fixture-middle <b>literal</b>';await owned.checkpoint('before-generated-timeline-clip');await startAutomaticClipCapture(host,sourceNote);await waitForAutomaticClip(host,sourceNote);await stopAutomaticClipCapture(host);for(const p of [a,b])await cards(p).first().waitFor();await say(host,'selectable-clip-fixture-timeline-after',2);
 const mixed=await order(b),beforeIndex=mixed.indexOf('text:selectable-clip-fixture-timeline-before'),clipIndex=mixed.findIndex(x=>x.startsWith('clip:')),afterIndex=mixed.indexOf('text:selectable-clip-fixture-timeline-after');assert(beforeIndex>=0&&beforeIndex<clipIndex&&clipIndex<afterIndex);checks.localArrivalOrderAcrossTextAndClip=true;
 for(const p of [a,b]){assert.equal(await p.evaluate(()=>clipProbe.binaryReceived),0);assert.equal(await p.locator('#room-timeline b').count(),0)}checks.cardsDoNotFetchOrInterpretMarkup=true;await b.screenshot({path:reportPath.replace(/\.json$/,'-phone.png'),fullPage:true});
 stage='sender-collision';const shared=randomUUID(),first={type:'text',id:shared,name:'One',text:'selectable-clip-fixture-collision-one'},second={type:'text',id:shared,name:'Two',text:'selectable-clip-fixture-collision-two <img src=x>'};await wireText(a,first);await textRow(b,first.text).waitFor();await wireText(host,second);await textRow(b,second.text).waitFor();await wireText(host,second);await wait(200);assert.equal(await textRow(b,first.text).count(),1);assert.equal(await textRow(b,second.text).count(),1);stage='sender-collision-literal-markup';assert.equal(await textRow(b,second.text).locator('img').count(),0);assert.equal(await b.locator('#room-timeline img:not(.clip-picture)').count(),0);stage='sender-collision-unloaded-picture';assert.equal(await b.locator('#room-timeline img.clip-picture').count(),1);assert(await b.locator('#room-timeline img.clip-picture').isHidden());assert.equal(await b.locator('#room-timeline img.clip-picture').getAttribute('src'),null);checks.sameWireIdFromDistinctPeersIsKept=true;checks.samePeerDuplicateIsIgnored=true;
 stage='scroll-content';for(let n=0;n<25;n++){await wait(180);await say(host,'selectable-clip-fixture-later-'+n,2)}assert(await b.locator('.grid-head .grid-number').count()>1,'fixture should fill more than one page');
 stage='ack-update-focus';for(const p of [host,a])await p.evaluate(()=>clipProbe.holdAcks=true);await b.fill('#chat-text','selectable-clip-fixture-held-receipt');await clickChatPost(b);await textRow(b,'selectable-clip-fixture-held-receipt').waitFor({state:'attached'});await wait(100);await readerAnchor(b);for(const p of [host,a])await p.evaluate(()=>{clipProbe.holdAcks=false;for(const entry of clipProbe.heldAcks.splice(0))if(entry.ch.readyState==='open')entry.ch.send(entry.data)});await b.waitForFunction(()=>[...document.querySelectorAll('#room-timeline > li[data-entry-type="text"]')].some(e=>e.textContent.includes('selectable-clip-fixture-held-receipt')&&e.textContent.toLowerCase().includes('accepted by 2')));await stableReader(b);assert.equal(await b.evaluate(()=>clipProbe.announcementChanges),0);checks.receiptUpdatePreservesFocusAndScroll=true;
 stage='availability-update';await action(a,'get').click();await a.waitForSelector('#room-timeline [data-entry-type="clip"][data-local="true"]',{timeout:30000});await b.waitForFunction(()=>document.querySelector('#room-timeline [data-entry-type="clip"]').textContent.includes('2 peers report a copy'));await stableReader(b);assert.equal(await b.evaluate(()=>clipProbe.announcementChanges),0);assert.equal(await b.evaluate(()=>clipProbe.binaryReceived),0);checks.availabilityUpdateDoesNotAnnounceOrFetch=true;
 stage='new-text-while-reading';await say(host,'selectable-clip-fixture-new-while-reading',2);await textRow(b,'selectable-clip-fixture-new-while-reading').waitFor({state:'attached'});await stableReader(b);assert(await b.evaluate(()=>clipProbe.announcementChanges>0));checks.newMessagePreservesReadPosition=true;
 stage='rejoin';const beforeOrder=await order(b),socketCount=await b.evaluate(()=>clipProbe.sockets.length);await openRoomSettings(b);await b.click('#rejoin');await b.waitForFunction(n=>clipProbe.sockets.length>n,socketCount,{timeout:30000});await ready(b,2);await b.waitForSelector('#room-timeline [data-action="get"][aria-disabled="false"]',{state:'attached',timeout:20000});assert.deepEqual(await order(b),beforeOrder);assert.equal(await b.evaluate(()=>clipProbe.binaryReceived),0);checks.sameInvitationRetainsLocalOrder=true;
 stage='newest-page';
 const newest=b.locator('.grid-head .grid-latest');
 await newest.click();
 assert.equal(await newest.getAttribute('aria-current'),'page');
 assert(await textRow(b,'selectable-clip-fixture-new-while-reading').isVisible());
 assert(await b.evaluate(()=>document.querySelector('#clip-player').paused),'page turn started video');
 checks.lastNumberOpensNewestPage=true;
 stage='selected-playback';await playback(a);checks.manualClipPlaybackStillAdvances=true;
 stage='player-expiry-focus';await a.locator('#clip-player').focus();await a.evaluate(()=>{clipProbe.actualNow=Date.now;Date.now=()=>clipProbe.lastExpiry+1;if(!clipProbe.expiryCallback)throw Error('No clip expiry callback');clipProbe.expiryCallback()});await a.waitForFunction(()=>document.querySelector('#clip-player').classList.contains('hidden')&&document.activeElement.classList.contains('grid-where'));await a.evaluate(()=>{Date.now=clipProbe.actualNow});checks.expiredPlayerHasVisibleFocusFallback=true;
 stage='focused-card-expiry';
 await readerAnchor(b);
 await b.evaluate(()=>{
  const card=clipProbe.anchor;
  window.scrollBy(0,card.getBoundingClientRect().bottom-2);
  let survivor=card.nextElementSibling;
  while(survivor&&!survivor.getClientRects().length)survivor=survivor.nextElementSibling;
  if(!survivor)throw Error('No surviving post on the current page');
  clipProbe.survivor=survivor;clipProbe.survivorOffset=survivor.getBoundingClientRect().top;
  clipProbe.actualNow=Date.now;Date.now=()=>clipProbe.lastExpiry+1;
 });
 await b.waitForFunction(()=>!document.querySelector('#room-timeline [data-entry-type="clip"]')&&document.activeElement.classList.contains('grid-where'),null,{timeout:10000});
 const expiryAnchor=await b.evaluate(()=>({connected:clipProbe.survivor.isConnected,before:clipProbe.survivorOffset,after:clipProbe.survivor.getBoundingClientRect().top,scrollY}));
 observations.push({expiryAnchor});
 assert(expiryAnchor.connected&&Math.abs(expiryAnchor.after-expiryAnchor.before)<3);
 await b.evaluate(()=>{Date.now=clipProbe.actualNow});
 checks.expiryPreservesSurvivingAnchorAndFocus=true;
 stage='explicit-leave';await b.click('#leave');await b.waitForFunction(()=>JSON.parse(document.querySelector('#diagnostics').textContent).role===null);assert.equal(await b.locator('#room-timeline > li').count(),0);assert.equal(await b.evaluate(()=>document.activeElement.id),'join');assert.equal(await b.locator('#timeline-announcement').textContent(),'');checks.explicitLeaveClearsTimelineAndMovesFocus=true;
 for(const p of pages){const probe=await p.evaluate(()=>({markers:clipProbe.cloudMarkers,heads:clipProbe.cloudHeads,microphone:clipProbe.microphone,activeTracks:clipProbe.capture.flatMap(s=>s.getTracks()).filter(t=>t.readyState==='live').length}));assert.equal(probe.markers,0);assert.equal(probe.heads,0);assert.equal(probe.microphone,0);assert.equal(probe.activeTracks,0)}checks.noObservedCoordinatorCaptionOrHeads=true;assert(await b.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);
}catch(error){failure={stage,name:error.name,reason:'Clip verification failed; private inputs omitted'};for(const p of pages)try{failureStates.push(await p.evaluate(()=>{const d=JSON.parse(document.querySelector('#diagnostics').textContent);return {role:d.role,peers:d.peers,errors:d.errors.length,cards:document.querySelectorAll('#room-timeline > li[data-entry-type="clip"][data-clip-id]').length,revoked:clipProbe.revoked,socketStates:clipProbe.sockets.map(s=>s.readyState),binaryReceived:clipProbe.binaryReceived,heldBinary:clipProbe.heldBinary,playing:!document.querySelector('#clip-player')?.paused}}))}catch{}process.exitCode=1}
finally{for(const p of pages)if(!p.isClosed())await bounded(p.evaluate(()=>document.querySelector('#leave')?.click())).catch(()=>errors.push('room-cleanup'));for(const c of contexts)await bounded(c.close()).catch(()=>errors.push('context-cleanup'));if(owned)audit=await owned.close().catch(()=>undefined);if(control)await bounded(control.close()).catch(()=>errors.push('server-cleanup'));}
const required=['localArrivalOrderAcrossTextAndClip','cardsDoNotFetchOrInterpretMarkup','sameWireIdFromDistinctPeersIsKept','samePeerDuplicateIsIgnored','receiptUpdatePreservesFocusAndScroll','availabilityUpdateDoesNotAnnounceOrFetch','newMessagePreservesReadPosition','sameInvitationRetainsLocalOrder','lastNumberOpensNewestPage','manualClipPlaybackStillAdvances','expiredPlayerHasVisibleFocusFallback','expiryPreservesSurvivingAnchorAndFocus','explicitLeaveClearsTimelineAndMovesFocus','noObservedCoordinatorCaptionOrHeads'];
const after=await hashes(),unchanged=JSON.stringify(before)===JSON.stringify(after),report={passed:!failure&&required.every(name=>checks[name]===true)&&Object.keys(checks).length===required.length&&errors.length===0&&audit?.passed&&unchanged,publicMode,scope:'owned Chrome contexts on one Mac; generated real-tab capture/tone; controlled source timestamp and expiry/timer delivery; phone viewport only; no screen-reader/device/network qualification',checks,observations,failureStates,failure,errors,inputsUnchanged:unchanged,before,after,audit,separateNetworks:false,physicalDevices:false,physicalAudibility:false};await writeFile(reportPath,JSON.stringify(report,null,2)+'\n',{mode:0o600});console.log(JSON.stringify({passed:report.passed,publicMode,checks,failure,errors,inputsUnchanged:unchanged,normalCleanup:audit?.passed}));if(!report.passed)process.exitCode=1;

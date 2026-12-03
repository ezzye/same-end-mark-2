import {clickChatPost} from './test-nickname.mjs';
import {OWNED_RESOURCE_INPUTS} from './owned-resource-inputs.mjs';
// Tab-free room journey with generated text, isolated Chrome profiles and no capture.
// Run after npm run build. Set PILOT_REPORT to a fresh private absolute path.
// PILOT_EXPECTED_RELEASE pins an expressly authorised www.sameend.com run.
// PILOT_CHAT_JOURNEY_ONLY=1 limits a local check to the ordinary room journey.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile,writeFile,readdir} from 'node:fs/promises';
import {createControlServer} from '../server.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';
import {openJoinSettings,openRoomSettings} from './room-settings-browser-controls.mjs';
import {PAGE_ASSETS} from '../photo-assets.mjs';
import {pagesIconPath,pagesRetirementWorkerPath} from '../scripts/prepare-pages.mjs';
const executablePath=process.env.PILOT_BROWSER,version=process.env.PILOT_VERSION,reportPath=process.env.PILOT_REPORT;
const release=process.env.PILOT_EXPECTED_RELEASE;
const publicMode=!!release;
const recovery=!publicMode&&process.env.PILOT_CHAT_JOURNEY_ONLY!=='1';
assert(!release||/^[a-f0-9]{40}$/.test(release),'Expected a full release commit SHA');
assert(process.env.PILOT_PUBLIC!=='1'||publicMode,'Live checks require PILOT_EXPECTED_RELEASE');
assert(executablePath?.startsWith('/')&&version&&reportPath?.startsWith('/'));
const inputs=[...(await readdir('src',{recursive:true})).filter(n=>n.endsWith('.ts')).map(n=>'src/'+n),...(await readdir('.')).filter(n=>n.endsWith('.mjs')||n.endsWith('.mts')),'infra/aws-control.mjs','index.html','dist/app.js','package-lock.json','checks/chat-room-browser.mjs','checks/room-settings-browser-controls.mjs',...OWNED_RESOURCE_INPUTS,'checks/owned-browser-safety.mjs','checks/owned-process-native.c','checks/owned-process-native-state.mjs',executablePath,process.execPath];
const hash=b=>createHash('sha256').update(b).digest('hex');
const hashes=async()=>Object.fromEntries(await Promise.all(inputs.map(async n=>[n,hash(await readFile(n))])));
const before=await hashes(),control=publicMode?undefined:createControlServer({testMode:true,maxPeers:8,iceServers:[],stateFile:''});
let base,controlOrigin,trial,owned,audit,failure,stage='setup',lastMediaObservation;
let appPath='/app.js',withdrawn=false;
const title='Same End chat verification '+randomUUID().slice(0,8);
const requestTimeout=()=>AbortSignal.timeout(12000);
const directoryRooms=async()=>{
 const response=await fetch(controlOrigin+'/api/directory?includeAway=1',{
  headers:{Origin:new URL(base).origin},signal:requestTimeout(),
 });
 assert(response.ok,'Directory response failed');
 return (await response.json()).rooms;
};const failureStates=[],contexts=[],pages=[],errors=[],observations=[],checks={};
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const bounded=async(p,ms=15000)=>{let t;try{return await Promise.race([p,new Promise((_,reject)=>{t=setTimeout(()=>reject(Error('Deadline exceeded')),ms)})])}finally{clearTimeout(t)}};
const status=p=>p.evaluate(()=>JSON.parse(document.querySelector('#diagnostics').textContent));
const row=(p,text)=>p.locator('#room-timeline > li[data-entry-type="text"]').filter({hasText:text});
async function send(p,text,accepted){await p.fill('#chat-text',text);await clickChatPost(p);await p.waitForFunction(({text,accepted})=>[...document.querySelectorAll('#room-timeline > li[data-entry-type="text"]')].some(e=>e.textContent.includes(text)&&e.textContent.toLowerCase().includes('accepted by '+accepted)),{text,accepted},{timeout:15000});}
async function ready(p,count){await p.waitForFunction(count=>document.querySelector('#chat-status').textContent.startsWith(count+' chat connection')&&!document.querySelector('#chat-send').disabled&&roomProbe.sockets.at(-1)?.readyState===WebSocket.OPEN&&roomProbe.channels.filter(ch=>ch.label.includes('room-chat')&&ch.readyState==='open').length>=count,count,{timeout:20000});}
async function zeroMedia(p){const s=await status(p),probe=await p.evaluate(()=>({capture:roomProbe.capture,userMedia:roomProbe.userMedia,heads:roomProbe.heads,leaks:roomProbe.leaks,attached:[...document.querySelectorAll('video,audio')].some(e=>e.srcObject||e.currentSrc||e.getAttribute('src'))}));lastMediaObservation={profileMatches:s.profile==='semk2-room/1',received:s.receivedObjects,peerMedia:Object.fromEntries(['objectsVerified','objectsServed','bytesSent','bytesReceived','cacheBytes'].map(k=>[k,Number(s.peerStats[k]??0)])),probe,errorCount:s.errors.length};assert.equal(s.profile,'semk2-room/1');assert.equal(s.receivedObjects,0);for(const key of ['objectsVerified','objectsServed','bytesSent','bytesReceived','cacheBytes'])assert.equal(Number(s.peerStats[key]??0),0);assert.equal(probe.capture,0);assert.equal(probe.userMedia,0);assert.equal(probe.heads,0);assert.equal(probe.leaks,0);assert.equal(probe.attached,false);assert.equal(s.errors.length,0);return {mediaObjects:0,captureCalls:0,mediaHeads:0,observedCoordinatorMarkers:0};}
try{
 if(control){
  await bounded(new Promise((resolve,reject)=>{control.server.once('error',reject);control.server.listen(0,'127.0.0.1',resolve)}));
  base=`http://127.0.0.1:${control.server.address().port}/`;
  controlOrigin=new URL(base).origin;
 }else{
  base='https://www.sameend.com/';
  const manifestResponse=await fetch(new URL('/manifest.json',base),{cache:'no-store',signal:requestTimeout()});
  assert(manifestResponse.ok,'Could not fetch the live manifest');
  const manifest=await manifestResponse.json();
  assert.equal(manifest.sourceCommit,release,'Live manifest differs from the requested release');
  assert.match(manifest.controlOrigin,/^https:\/\/[a-z0-9-]+\.lambda-url\.[a-z0-9-]+\.on\.aws$/);
  const bundle=await readFile('dist/app.js');
  appPath='/app-'+hash(bundle).slice(0,16)+'.js';
  assert.equal(manifest.appPath,appPath,'Live manifest differs from the local bundle');
  const delivered=await fetch(new URL(appPath,base),{signal:requestTimeout()});
  assert(delivered.ok,'Live application bundle unavailable');
  assert(hash(Buffer.from(await delivered.arrayBuffer()))===hash(bundle),'Live executable differs from the local bundle');
  controlOrigin=manifest.controlOrigin;
 }
 const configResponse=await fetch(controlOrigin+'/api/config',{headers:{Origin:new URL(base).origin},signal:requestTimeout()});
 assert(configResponse.ok,'Room configuration unavailable');
 const config=await configResponse.json();
 assert.equal(config.chatRoomProfile,'semk2-room/1');assert.equal(config.roomChatVersion,1);assert.equal(config.testMode,!publicMode);
 owned=await launchOwnedBrowser({executablePath,version,label:'chat-room',args:[
  '--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns',
 ]});
 for(let i=0;i<3;i++){
  const phone=i===1?{viewport:{width:393,height:852},isMobile:true,hasTouch:true}:{};
  const context=await owned.browser.newContext({...phone,serviceWorkers:'block'});contexts.push(context);
  await context.addInitScript(()=>{
   const probe=window.roomProbe={capture:0,userMedia:0,heads:0,leaks:0,pings:0,pongs:0,sockets:[],channels:[],pcs:[]};
   Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{probe.copied=text}}});
   Object.defineProperty(navigator,'share',{configurable:true,value:async value=>{probe.shared=value}});
   const media=navigator.mediaDevices;if(media){media.getDisplayMedia=async()=>{probe.capture++;throw Error('Capture disabled in fixture')};media.getUserMedia=async()=>{probe.userMedia++;throw Error('Microphone disabled in fixture')}}
   for(const name of ['MediaSource','ManagedMediaSource','AudioContext','webkitAudioContext','VideoEncoder','AudioEncoder','VideoDecoder','AudioDecoder'])Object.defineProperty(window,name,{configurable:true,value:undefined});
   const interval=window.setInterval.bind(window);window.setInterval=(fn,ms,...args)=>interval(fn,ms===240000?3000:ms,...args);
   const NativeWS=WebSocket,send=WebSocket.prototype.send,NativePC=RTCPeerConnection;
   WebSocket.prototype.send=function(data){if(typeof data==='string'){if(data.includes('chat-room-fixture-'))probe.leaks++;try{const m=JSON.parse(data);if(m.type==='head')probe.heads++;if(m.type==='ping'){probe.pings++;this.fixturePings=(this.fixturePings||0)+1}}catch{}}return Reflect.apply(send,this,[data])};
   window.WebSocket=new Proxy(NativeWS,{construct(target,args,newTarget){const ws=Reflect.construct(target,args,newTarget);probe.sockets.push(ws);ws.addEventListener('message',e=>{if(typeof e.data==='string'){if(e.data.includes('chat-room-fixture-'))probe.leaks++;try{const m=JSON.parse(e.data);if(m.type==='head')probe.heads++;if(m.type==='pong')probe.pongs++}catch{}}});return ws}});
   window.RTCPeerConnection=new Proxy(NativePC,{construct(target,args,newTarget){const pc=Reflect.construct(target,args,newTarget);probe.pcs.push(pc);const create=pc.createDataChannel.bind(pc);pc.createDataChannel=(...args)=>{const ch=create(...args);probe.channels.push(ch);return ch};pc.addEventListener('datachannel',e=>probe.channels.push(e.channel));return pc}});
  });
  const p=await context.newPage();pages.push(p);
  p.setDefaultTimeout(20000);
  p.on('pageerror',e=>errors.push(e.name));
  p.on('request',r=>{
   if(r.url().includes('chat-room-fixture-')||r.postData()?.includes('chat-room-fixture-'))errors.push('text-in-http');
  });
  await context.route('**/*',route=>{
   const request=route.request(),url=new URL(request.url()),method=request.method(),path=url.pathname;
   const isApp=url.origin===new URL(base).origin&&method==='GET'&&
    (['/',appPath,pagesIconPath,pagesRetirementWorkerPath].includes(path)||Object.hasOwn(PAGE_ASSETS,path));
   const isControl=url.origin===controlOrigin&&(
    ['/api/config','/api/directory','/api/rooms','/api/socket-ticket'].includes(path)||
    path==='/api/directory-cover'&&method!=='GET'
   );
   // The live homepage may have other hosts' thumbnails. Exercise only this test's text room.
   if(publicMode&&url.origin===controlOrigin&&path==='/api/directory-cover'&&method==='GET')return route.abort();
   if(!publicMode&&url.origin===controlOrigin&&path==='/api/config'&&method==='GET'){
    // This test exercises legacy day-room reconnects; private-room-browser checks lasting-page rooms.
    return route.fetch().then(async response=>{
     const body=await response.json();delete body.persistentPages;
     await route.fulfill({response,json:body});
    });
   }
   if(isApp||isControl)return route.continue();
   errors.push('unexpected-http');
   return route.abort();
  });
 }
 const [host,a,b]=pages;
 stage='home-and-start';
 await host.goto(base);
 if(release)assert.equal(await host.locator('meta[name="same-end-source-commit"]').getAttribute('content'),release);
 await host.getByText('Hosting settings',{exact:true}).click();
 // A new room is private until its owner gives the undertaking (ADR-127). This journey tests discovering a room and asking its owner to enter.
 assert(!await host.locator('#entry-public').isChecked()&&await host.locator('#entry-public').isDisabled(),'New rooms should be private by default');
 await host.locator('#entry-undertaking').check();
 if(!publicMode)await host.locator('#entry-public').check();
 for(const id of ['entry-transcript','entry-commentary','entry-captions','entry-score','entry-cloud']){
  await host.locator('#'+id).uncheck();
 }
 stage='new-day-room';
 await host.locator('#entry-room-name').fill(title);
 const create=host.waitForResponse(response=>response.request().method()==='POST'&&
  new URL(response.url()).pathname==='/api/rooms'&&response.ok()).then(async response=>{
   const {roomId,hostToken,expiresAtMs}=await response.json();
   assert.match(roomId,/^[A-Za-z0-9_-]{22}$/);
   assert.match(hostToken,/^[A-Za-z0-9_-]{43}$/);
   trial={roomId,hostToken,expiresAtMs};
  });
 await Promise.all([create,host.locator('#start-chat').click()]);
 await host.waitForSelector('#session-panel:not(.hidden)');
 await host.waitForFunction(()=>!!document.querySelector('#invite-output').value);
 const invite=await host.locator('#invite-output').inputValue();
 const params=new URLSearchParams(new URL(invite).hash.slice(1));
 assert.equal(params.get('mode'),'semk2-room/1');
 assert(params.get('room')===trial.roomId&&params.has('join')&&!params.has('host'),'Expected a guest invitation');
 assert(await host.locator('#host-media').isHidden());
 assert(await host.locator('#stop').isHidden());
 await zeroMedia(host);
 checks.startedWithoutCapture=true;

 stage='copy-and-share-invite';
 await host.locator('#unified-invite-copy').click();
 await host.waitForFunction(()=>!!roomProbe.copied);
 const copied=await host.evaluate(()=>roomProbe.copied);
 assert(copied===invite,'Copy button wrote the guest invitation');
 await host.locator('#unified-invite-share').click();
 await host.waitForFunction(()=>!!roomProbe.shared);
 const shared=await host.evaluate(()=>roomProbe.shared.url);
 checks.copyAndWebSharePassedGuestInvitation=true;
 await host.evaluate(()=>{
  Object.defineProperty(navigator,'share',{configurable:true,value:undefined});
  delete roomProbe.copied;
 });
 await host.getByRole('button',{name:'Share room',exact:true}).click();
 await host.waitForFunction(()=>!!roomProbe.copied);
 const fallback=await host.evaluate(()=>roomProbe.copied);
 for(const href of [shared,fallback]){
  const url=new URL(href),params=new URLSearchParams(url.hash.slice(1));
  assert.equal(url.origin,new URL(base).origin);
  assert.equal(params.get('room'),trial.roomId);
  assert(params.has('join')&&!params.has('host'),'Handover must carry a guest invitation');
 }
 assert.equal(new Set([copied,shared,fallback]).size,3,'Each handover creates its own invitation');
 checks.shareWithoutNativeSheetCopiedInvitation=true;

 stage='open-invitation-in-fresh-mobile-profile';
 await a.goto(copied);
 await a.waitForSelector('#session-panel:not(.hidden)');
 if(release)assert.equal(await a.locator('meta[name="same-end-source-commit"]').getAttribute('content'),release);
 await ready(a,1);await ready(host,1);
 assert(await a.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'phone layout fits');
 await zeroMedia(a);
 checks.copiedInviteOpenedInMobileViewport=true;

 stage='join-from-homepage';
 if(publicMode){
  await openRoomSettings(host,'#directory-host');
  const form=host.locator('#directory-listing');
  await form.locator('[name="title"]').fill(title);
  await form.locator('[name="description"]').fill('Temporary automated chat verification.');
  await form.locator('[name="host"]').fill('Same End');
  await form.locator('[name="listed"]').check();
  await host.locator('#directory-save').click();
 }
 const directoryActions=[];
 b.on('request',request=>{
  if(request.method()==='POST'&&new URL(request.url()).pathname==='/api/directory')
   directoryActions.push(request.postDataJSON()?.action);
 });
 await b.goto(base);
 if(release)assert.equal(await b.locator('meta[name="same-end-source-commit"]').getAttribute('content'),release);
 const roomCard=b.locator('#directory-rooms .directory-room-card').filter({has:b.getByRole('heading',{name:title,exact:true})});
 const ask=roomCard.getByRole('button',{name:'Ask to follow',exact:true});
 await ask.waitFor();
 const rowInDirectory=(await directoryRooms()).find(room=>room.roomId===trial.roomId);
 assert(rowInDirectory&&!rowInDirectory.availability,'Live room should be listed');
 assert(!rowInDirectory.coverRevision,'Chat room should have no programme thumbnail');
 await ask.click();
 await roomCard.getByLabel('Your nickname').fill('Chat journey guest');
 await roomCard.getByRole('button',{name:'Send to the host',exact:true}).click();
 await b.getByText('Waiting for the host.',{exact:true}).first().waitFor();
 assert(await b.locator('#session-panel').isHidden(),'Guest waits outside the room for approval');
 await host.locator('#room-join-requests').click();
 const person=host.locator('#directory-requests article.join-request').filter({has:host.getByRole('heading',{name:'Chat journey guest',exact:true})});
 await person.getByRole('button',{name:'Accept',exact:true}).click();
 await host.locator('#se-tabs [data-tab=room]').click();
 const enter=b.locator('#directory-pending').getByRole('button',{name:'Join room',exact:true});
 await Promise.race([enter.waitFor(),b.waitForSelector('#session-panel:not(.hidden)')]);
 if(await enter.isVisible())await enter.click();
 for(const page of pages)await ready(page,2);
 assert(directoryActions.includes('request'),'Listed guest requested admission');
 checks.joinedFromHomeAfterApprovalWithoutCapture=true;

 stage='exchange';
 const first='chat-room-fixture-first',reply='chat-room-fixture-reply';
 await send(host,first,2);
 for(const page of [a,b])await row(page,first).waitFor();
 await send(a,reply,2);
 for(const page of [host,b])await row(page,reply).waitFor();
 checks.twoWayTextAcrossThreeProfiles=true;
 if(recovery){
 stage='manual-rejoin';const manualSockets=await a.evaluate(()=>roomProbe.sockets.length);await a.click('#room-controls > summary');await a.click('#rejoin');await a.click('#room-controls > summary');stage='manual-new-socket';await a.waitForFunction(n=>roomProbe.sockets.length>n,manualSockets,{timeout:20000});stage='manual-chat-ready';await ready(a,2);stage='manual-retained-feed';assert.equal(await row(a,first).count(),1);stage='manual-exchange';await send(a,'chat-room-fixture-manual-rejoined',2);checks.manualRejoin=true;
 stage='socket-loss';const oldSockets=await a.evaluate(()=>roomProbe.sockets.length);await a.evaluate(()=>roomProbe.sockets.at(-1).close());await a.waitForFunction(n=>roomProbe.sockets.length>n,oldSockets,{timeout:20000});await ready(a,2);assert.equal(await row(a,first).count(),1);await send(a,'chat-room-fixture-socket-recovered',2);checks.socketRecovery=true;
 stage='channel-loss';const sockets=await a.evaluate(()=>roomProbe.sockets.length);assert(await a.evaluate(()=>roomProbe.pcs.some(pc=>pc.connectionState==='connected')));await a.evaluate(()=>{roomProbe.faultPCs=roomProbe.pcs.filter(pc=>pc.connectionState==='connected');for(const ch of roomProbe.channels)if(ch.label.includes('room-chat')&&ch.readyState==='open')ch.close()});await wait(100);assert(await a.evaluate(()=>roomProbe.faultPCs.length>0&&roomProbe.faultPCs.every(pc=>pc.connectionState==='connected')),'peer connections survive chat close');await a.waitForFunction(n=>roomProbe.sockets.length>n,sockets,{timeout:22000});await ready(a,2);await send(a,'chat-room-fixture-channel-recovered',2);checks.channelRecovery=true;const oldPingCounts=await a.evaluate(()=>roomProbe.sockets.slice(0,-1).map(ws=>ws.fixturePings||0));await wait(3100);assert.deepEqual(await a.evaluate(()=>roomProbe.sockets.slice(0,-1).map(ws=>ws.fixturePings||0)),oldPingCounts,'no stale socket ping');for(const p of pages)assert(await p.evaluate(()=>roomProbe.pings>0&&roomProbe.pongs>0),'actual ping and pong');checks.keepalive=true;
 stage='leave-and-return-with-host-present';
 await a.click('#leave');
 await a.waitForSelector('#session-panel',{state:'hidden'});
 assert.equal(await a.locator('#room-timeline > li[data-entry-type="text"]').count(),0);
 await openJoinSettings(a);
 await a.uncheck('#forwarding');
 await a.fill('#invite-input',invite);
 await a.click('#join');
 await ready(a,2);
 assert.equal(await a.locator('#room-timeline > li[data-entry-type="text"]').count(),0);
 assert.equal(await a.locator('#forwarding').isChecked(),false);
 await send(a,'chat-room-fixture-new-join',2);
 checks.explicitLeaveClears=true;checks.noHistoryReplay=true;
 stage='owner-leaves';
 observations.push(await zeroMedia(host));
 await host.click('#leave');
 await host.waitForSelector('#session-panel',{state:'hidden'});
 const hostPingsAfterLeave=await host.evaluate(()=>roomProbe.pings);
 assert.equal(await host.locator('#room-timeline > li[data-entry-type="text"]').count(),0);
 await ready(a,1);await ready(b,1);
 await send(a,'chat-room-fixture-after-host-leaves',1);
 await row(b,'chat-room-fixture-after-host-leaves').waitFor();
 checks.ownerLeaveContinuation=true;
 await wait(3100);assert.equal(await host.evaluate(()=>roomProbe.pings),hostPingsAfterLeave,'no ping after Leave');checks.keepaliveLeaveCleanup=true;
 }else{
  stage='leave-and-withdraw';
  for(const p of pages)observations.push(await zeroMedia(p));
  await host.click('#leave');
  await host.waitForSelector('#session-panel',{state:'hidden'});
  withdrawn=!(await directoryRooms()).some(room=>room.roomId===trial.roomId);
  assert(withdrawn,'Trial listing remained on Home after Leave');
 }
 if(recovery)for(const p of [a,b])observations.push(await zeroMedia(p));
 assert.deepEqual(errors,[]);
}catch(error){failure={stage,name:error.name,reason:String(error.message).split('\n')[0].replace(/https?:\/\/\S+/g,'[url]')
 .replace(/[A-Za-z0-9_-]{22,}/g,'[value]').slice(0,160)};for(const p of pages)try{failureStates.push(await p.evaluate(()=>{const d=JSON.parse(document.querySelector('#diagnostics').textContent);return {roomStatus:document.querySelector('#room-status').textContent,role:d.role,profile:d.profile,peers:d.peers,errors:d.errors.length,controlError:d.lastControlError,socketStates:roomProbe.sockets.map(ws=>ws.readyState),openChat:roomProbe.channels.filter(ch=>ch.label.includes('room-chat')&&ch.readyState==='open').length,readyCount:Number(document.querySelector('#chat-status').textContent.match(/^(\d+) chat/)?.[1]??0),pings:roomProbe.pings,pongs:roomProbe.pongs}}))}catch{}process.exitCode=1}
finally{
 if(trial&&!withdrawn){
  try{
   const response=await fetch(controlOrigin+'/api/directory',{
    method:'POST',headers:{Origin:new URL(base).origin,'Content-Type':'application/json'},
    body:JSON.stringify({action:'listing',listed:false,roomId:trial.roomId,hostToken:trial.hostToken}),
    signal:requestTimeout(),
   });
   assert(response.ok,'Cleanup request failed');
   assert((await response.json()).saved===true,'Cleanup was not confirmed');
   withdrawn=!(await directoryRooms()).some(room=>room.roomId===trial.roomId);
  }catch{errors.push('trial-withdrawal')}
 }
 for(const p of pages)if(!p.isClosed())await bounded(p.evaluate(()=>{
  const panel=document.querySelector('#session-panel');
  if(panel&&!panel.classList.contains('hidden'))document.querySelector('#leave')?.click();
 })).catch(()=>errors.push('room-cleanup'));
 for(const c of contexts)await bounded(c.close()).catch(()=>errors.push('context-cleanup'));
 if(owned)audit=await owned.close().catch(()=>undefined);
 if(control?.server.listening)await bounded(control.close()).catch(()=>errors.push('server-cleanup'));
}
const after=await hashes(),unchanged=JSON.stringify(before)===JSON.stringify(after);const report={passed:!failure&&observations.length===3&&errors.length===0&&audit?.passed&&unchanged&&withdrawn,publicMode,release,withdrawn,recovery,keepaliveIntervalAcceleratedFromMs:240000,keepaliveIntervalObservedMs:3000,scope:'Three isolated Chrome contexts on one Mac. Capture APIs instrumented to count and reject calls; generated text; clipboard and Web Share API inputs observed without contacting a recipient; phone viewport only.',observations,checks,failureStates,failure,lastMediaObservation,errors,inputsUnchanged:unchanged,before,after,audit,separateNetworks:false};await writeFile(reportPath,JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'});console.log(JSON.stringify({passed:report.passed,publicMode,checks,failure,lastMediaObservation,errors,inputsUnchanged:unchanged,withdrawn,normalCleanup:audit?.passed}));if(!report.passed)process.exitCode=1;

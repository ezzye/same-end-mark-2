// Local synthetic peer qualification; no provider or real programme.
// Run from apps/family-pilot with the owned resource guard enabled.
import {clickChatPost} from './test-nickname.mjs';
import {freshInvitation} from './fresh-invitation-browser.mjs';
import {openRoomSettings} from './room-settings-browser-controls.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile,readdir} from 'node:fs/promises';
import WebSocket from 'ws';
import {createControlServer} from '../server.mjs';
import {launchResourceBrowser} from './owned-resource-browser.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';
import {OWNED_RESOURCE_INPUTS} from './owned-resource-inputs.mjs';
import {instrumentDirectViewer,assertPausedViewer,inspectSharedLink} from './direct-room-native-case.mjs';
import {prepareCapturedPost} from './prepare-captured-post.mjs';
import {acquireOwned} from './direct-owned-acquire.mjs';
import {cleanupDirect} from './direct-cleanup.mjs';
import {allowDirectNetwork,assertLocalSharedLink} from './direct-network-policy.mjs';
import {withDeadline,replaceReport} from './direct-deadline.mjs';
import {directClipSelector,collectDirectFailureUi} from './direct-clip-evidence.mjs';
import {instrumentReplyWire,checkReplyDraft} from './reply-draft-native-case.mjs';
import {checkPeerSelectedExport,inspectActiveMedia} from './peer-selected-export-case.mjs';
import {checkCorrectionShare} from './correction-share-case.mjs';
import {installCorrectionHostRoute, prepareCorrectionFixture, publishCorrectionFixtureClip} from './correction-fixture.mjs';
const replyDraft = process.env.PILOT_REPLY_DRAFT === '1';
const correction=process.env.PILOT_CORRECTION === '1', correctionOnly=correction&&process.env.PILOT_CORRECTION_ONLY==='1';
const functionalOnly = correctionOnly && process.env.PILOT_FUNCTIONAL_ONLY === '1';
const selectedExport = correction || process.env.PILOT_SELECTED_EXPORT === '1';
const executablePath=process.env.PILOT_BROWSER,version=process.env.PILOT_VERSION,reportPath=process.env.PILOT_REPORT;
assert(executablePath?.startsWith('/')&&version&&reportPath?.startsWith('/'),'PILOT_BROWSER, PILOT_VERSION and absolute PILOT_REPORT required');
const sessionFingerprint=(page,room)=>page.evaluate(async roomId=>{
 try{
  const s=JSON.parse(localStorage.getItem('same-end-invitation-session-v1:'+roomId)||'null');
  if(!s||!/^[A-Za-z0-9_-]{43}$/.test(s.key))return null;
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s.key));
  return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
 }catch{return null;}
},room);
const digest=b=>createHash('sha256').update(b).digest('hex');
const started=Date.now(),deadline=started+300000,contexts=[],pages=[],sockets=[],checks={},errors=[],late=[];
let replyEvidence,exportEvidence,owned,control,audit,stage='initializing',failure,before=null,after=null,files=[],cleanupResult,shutdownPromise,targetClipId=null,failureUi=[];const failurePages=[];
const remain=()=>Math.max(1,deadline-Date.now());
const bound=(p,ms=110000)=>withDeadline(p,Math.min(ms,remain()));
const registerLate=p=>{const item={status:'pending'};late.push(item);p.then(()=>item.status='closed',()=>item.status='failed')};
const clean=e=>String(e?.message||e||'error').split(/[\r\n]/,1)[0].replace(/(?:https?|wss?):\/\/\S+/g,'[URL]').replace(/[A-Za-z0-9_-]{32,}/g,'[redacted]').slice(0,180);
const ready=p=>p.waitForFunction(()=>!!document.querySelector('#chat-status')?.textContent.match(/\d+ chat connection/)&&!document.querySelector('#chat-send')?.disabled,null,{timeout:Math.min(30000,remain())});
const walk=async dir=>(await readdir(dir,{recursive:true,withFileTypes:true})).filter(x=>x.isFile()).map(x=>(x.parentPath||x.path)+'/'+x.name);
const hashes=async()=>Object.fromEntries(await Promise.all(files.map(async f=>[f,digest(await readFile(f))])));
// Start all cleanup paths concurrently so a stuck browser cannot hold the server.
function shutdown(){if(shutdownPromise)return shutdownPromise;shutdownPromise=(async()=>{
 const result=await cleanupDirect({sockets,contexts,closeBrowser:()=>owned?owned.close():Promise.resolve(undefined),closeServer:()=>control?.server.listening?control.close():Promise.resolve(),deadlineMs:75000});audit=result.audit;return {status:result.status};
 })();return shutdownPromise}
let watchdog;
// A durable failure marker is created before server, hashes or browser acquisition.
await withDeadline(writeFile(reportPath,JSON.stringify({passed:false,status:'starting',scope:'local synthetic qualification; execution incomplete'})+'\n',{mode:0o600,flag:'wx'}),5000,'initial report');
watchdog=setTimeout(()=>{void shutdown()},300000);
try{
 stage='hash-inputs';files=[...new Set([...await bound(walk('src')),...await bound(walk('dist')),...(await bound(readdir('.'))).filter(n=>n.endsWith('.mjs')||n.endsWith('.mts')),...await bound(walk('infra')),'index.html','package-lock.json','checks/direct-room-native-browser.mjs','checks/fresh-invitation-browser.mjs','checks/room-settings-browser-controls.mjs','checks/peer-selected-export-case.mjs',...(correction?['checks/correction-share-case.mjs','checks/correction-fixture.mjs','checks/timeout-resume-fixture.mjs']:[]),'checks/direct-room-native-case.mjs','checks/direct-room-native-case.test.mjs','checks/reply-draft-native-case.mjs','checks/prepare-captured-post.mjs','checks/prepare-captured-post.test.mjs','checks/direct-owned-acquire.mjs','checks/direct-owned-acquire.test.mjs','checks/direct-network-policy.mjs','checks/direct-network-policy.test.mjs','checks/direct-deadline.mjs','checks/direct-deadline.test.mjs','checks/direct-cleanup.mjs','checks/direct-cleanup.test.mjs','checks/direct-clip-evidence.mjs','checks/direct-clip-evidence.test.mjs',...OWNED_RESOURCE_INPUTS,executablePath,process.execPath])];before=await bound(hashes());
 let parts;
 if (correction) {
  stage = 'fixture';
  ({parts} = await prepareCorrectionFixture(reportPath));
 }
 stage='server';control=createControlServer({testMode:true,maxPeers:3,iceServers:[]});
 await acquireOwned(new Promise((resolve,reject)=>{control.server.once('error',reject);control.server.listen(0,'127.0.0.1',()=>resolve(control))}),Math.min(30000,remain()),v=>v.close(),registerLate,{isClosing:()=>!!shutdownPromise});const base=`http://127.0.0.1:${control.server.address().port}/`,title='Same End local generated source';
 const post=async(path,body)=>{const r=await fetch(new URL(path,base),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});const data=await r.json();assert(r.ok,`local ${path} returned ${r.status}`);return data};
 async function fixture() {
  const sourceKey='A'.repeat(43),room=await bound(post('/api/rooms',{sourceKey}));
  const join=async token=>{
   const ws=new WebSocket(new URL('/signal',base).href.replace('http:','ws:'));sockets.push(ws);
   await bound(new Promise((resolve,reject)=>{ws.once('error',reject);ws.once('open',resolve)}));
   const welcomed=bound(new Promise((resolve,reject)=>{ws.on('message',b=>{
    const m=JSON.parse(b);if(m.type==='welcome')resolve(m);if(m.type==='error')reject(Error('synthetic actor rejected'));
   })}));
   ws.send(JSON.stringify({type:'auth',roomId:room.roomId,token,sourceKey,forwarding:true}));
   await welcomed;
  };
  await bound(join(room.hostToken));
  const mint=async()=>(await bound(post('/api/directory',{action:'invite-create',roomId:room.roomId,hostToken:room.hostToken}))).token;
  const cap=await mint(),link=new URL(base);
  link.hash=new URLSearchParams({room:room.roomId,share:cap});
  return {room,link:link.href,join,mint};
 }
 let full,expired;
 if(!selectedExport&&!replyDraft){
  full=await fixture();
  await bound(full.join(full.room.viewerToken));
  await bound(full.join(await full.mint()));
  expired=await fixture();
  control.rooms.get(expired.room.roomId).expiresAtMs=Date.now()-1;
 }
 const launch=(functionalOnly ? launchOwnedBrowser : launchResourceBrowser)({executablePath,version,label:'direct-room-native',autoplayPolicy:'document-user-activation-required',args:['--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns',`--auto-select-tab-capture-source-by-title=${title}`]});owned=await acquireOwned(launch,Math.min(60000,remain()),v=>v.close(),registerLate,{isClosing:()=>!!shutdownPromise,adopt:v=>{owned=v}});
 async function app(probe=false,expectFollowRequest=false){
  const c=await acquireOwned(owned.browser.newContext({viewport:{width:1200,height:900},serviceWorkers:'block'}),Math.min(30000,remain()),v=>v.close(),registerLate,{isClosing:()=>!!shutdownPromise,adopt:v=>contexts.push(v)});
  await bound(c.route('**/*',route=>allowDirectNetwork(route.request().url(),base)?route.continue():route.abort()));
  // Signed clip references in this media harness are the day-room format. Lasting pages have their own acceptance path.
  await bound(c.route(new URL('/api/config',base).href,async route=>{
   const upstream=await route.fetch(),config=await upstream.json();
   assert.equal(config.approvalEntry,1);
   delete config.persistentPages;
   await route.fulfill({response:upstream,json:config});
  }));
  if(typeof c.routeWebSocket!=='function')throw Error('WebSocket route guard unavailable');
  await bound(c.routeWebSocket('**/*',socket=>allowDirectNetwork(socket.url(),base)?socket.connectToServer():socket.close({code:1008,reason:'Local test only'})));
  if(probe)await bound(instrumentDirectViewer(c,{captureBlobs:selectedExport}));
  const p=await acquireOwned(c.newPage(),Math.min(30000,remain()),v=>v.close(),registerLate,{isClosing:()=>!!shutdownPromise,adopt:v=>pages.push(v)});
  p.on('pageerror',e=>errors.push(clean(e)));
  p.on('request',r=>{
   const u=new URL(r.url());
   if(['http:','https:'].includes(u.protocol)&&u.origin!==new URL(base).origin)errors.push('unexpected external request');
   if(u.pathname==='/api/directory'&&r.method()==='POST'){
    try{if(JSON.parse(r.postData()).action==='request'&&!expectFollowRequest)errors.push('unexpected approval request');}
    catch{errors.push('invalid directory request');}
   }
  });
  return {c,p};
 }
 const host=await app(),viewer=await app(true);
 if (correction) {
  await installCorrectionHostRoute(host.c);
  await viewer.c.addInitScript(() => {
   window.__correctionCopies = [];
   Object.defineProperty(navigator, 'clipboard', {value: {
    writeText: async text => { window.__correctionCopies.push(text); }
   }});
  });
 }
 let fresh=selectedExport?null:await app(true);failurePages.push({role:'host',page:host.p},{role:'viewer',page:viewer.p});if(fresh)failurePages.push({role:'fresh',page:fresh.p});
 await bound(host.c.addInitScript(()=>{window.__captured=[];const original=navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getDisplayMedia=async(...args)=>{const stream=await original(...args);window.__captured.push(stream);return stream}}));
 if(!correction){ const source=await acquireOwned(host.c.newPage(),Math.min(30000,remain()),v=>v.close(),registerLate,{isClosing:()=>!!shutdownPromise,adopt:v=>pages.push(v)});await bound(source.setContent(`<!doctype html><title>${title}</title><canvas width="640" height="360"></canvas><button>Start generated tone</button><script>let n=0,c=document.querySelector('canvas').getContext('2d');setInterval(()=>{c.fillStyle='#253854';c.fillRect(0,0,640,360);c.fillStyle='white';c.fillRect((n++*9)%550,90,70,70)},50);document.querySelector('button').onclick=async()=>{window.audio=new AudioContext();let o=audio.createOscillator(),g=audio.createGain();o.frequency.value=440;g.gain.value=.12;o.connect(g).connect(audio.destination);o.start();await audio.resume()}</script>`));await bound(source.click('button'));await bound(source.waitForFunction(()=>audio.state==='running'));
}
 stage='host';
 const roomTitle='Native approval media check';
 await bound(host.p.goto(base));
 await bound(host.p.waitForFunction(()=>!document.querySelector('#start-chat').disabled));
 await bound(host.p.locator('#entry-room-name').fill(roomTitle));
 await bound(host.p.getByText('Hosting settings',{exact:true}).click());
 await bound(host.p.locator('#entry-undertaking').check());
 assert.equal(await bound(host.p.locator('#entry-public').isChecked()),false);
 await bound(host.p.click('#start-chat'));
 const linkHref=await bound(freshInvitation(host.p)),ip=new URLSearchParams(new URL(linkHref).hash.slice(1));
 assert(ip.get('room')&&ip.get('join')&&ip.get('source'),'owner supplied a day-room invitation');
 assert.deepEqual((await bound((await bound(fetch(new URL('/api/directory',base)))).json())).rooms,[]);
 const crawler=await bound(fetch(linkHref)),html=await bound(crawler.text());
 assert(!html.includes('Generated chat from local host'));assert(!html.includes(ip.get('join')));
 checks.unlisted=true;checks.crawlerNoPrivateContent=true;
 stage='join';
 await bound(viewer.p.goto(linkHref));await bound(ready(viewer.p));
 const sessionBefore=await bound(sessionFingerprint(viewer.p,ip.get('room')));
 assert(sessionBefore,'viewer invitation binding persisted');
 const initial=await bound(assertPausedViewer(viewer.p));
 assert.equal(initial.welcome?.role,'viewer');
 assert(await bound(viewer.p.locator('#session-panel:not(.hidden)').isVisible()));
 assert(!(await bound(viewer.p.locator('#host-panel').isVisible())));
 stage='member-room-link';
 await bound(host.p.waitForFunction(()=>document.querySelector('#direct-links-status')?.textContent.includes('enabled')));
 await bound(openRoomSettings(viewer.p));
 const memberHref=await bound(freshInvitation(viewer.p));
 const capability=new URLSearchParams(new URL(memberHref).hash.slice(1)).get('share');
 assert.match(capability||'',/^[A-Za-z0-9_-]{43}$/);
 const denied=await bound(fetch(new URL('/api/directory',base),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'direct-revoke',roomId:ip.get('room'),hostToken:capability})}));
 assert(!denied.ok);checks.viewerHasNoAdminAuthority=true;checks.immediateViewerJoin=true;
 await bound(host.p.locator('#chat-text').fill('Generated chat from local host'));await bound(clickChatPost(host.p));await bound(viewer.p.waitForFunction(()=>document.querySelector('#room-timeline')?.textContent.includes('Generated chat from local host')));await bound(viewer.p.locator('#chat-text').fill('Generated reply from local viewer'));await bound(clickChatPost(viewer.p));await bound(host.p.waitForFunction(()=>document.querySelector('#room-timeline')?.textContent.includes('Generated reply from local viewer')));await bound(viewer.p.evaluate(()=>scrollBy(0,500)));await bound(assertPausedViewer(viewer.p));checks.realPeerChatAndNoAutoplay=true;
 stage='reload';await bound(viewer.p.reload());await bound(ready(viewer.p));const reload=await bound(assertPausedViewer(viewer.p));assert.equal(reload.welcome.role,'viewer');assert.deepEqual(await bound(sessionFingerprint(viewer.p,ip.get('room'))),sessionBefore,'same session storage on reload');checks.reloadViewer=true;
 stage='host-media-settings';await bound(openRoomSettings(host.p));
 if (correction) {
  stage = 'fixture-publish';
  await bound(host.p.check('#clip-export-opt-in'));
  const card = await bound(publishCorrectionFixtureClip(host.p, parts));
  targetClipId = card.clipId;
  await bound(viewer.p.waitForSelector(directClipSelector(targetClipId), {timeout: 30000}));
 }else{ stage='capture';await bound(host.p.check('#clip-export-opt-in'));await bound(host.p.click('#clip-ai-options > summary'));for(const id of ['commentary-opt-in','clip-caption-opt-in','transcript-opt-in'])await bound(host.p.uncheck('#'+id));await bound(owned.checkpoint('before-native-tab-picker'));await bound(host.p.bringToFront());await bound(host.p.click('#moments-start'));await bound(host.p.waitForFunction(()=>window.__captured.some(s=>s.getVideoTracks().some(t=>t.readyState==='live')&&s.getAudioTracks().some(t=>t.readyState==='live')),null,{timeout:Math.min(30000,remain())}));const received=await bound(viewer.p.waitForSelector('li[data-entry-type="clip"]',{timeout:Math.min(100000,remain())}));targetClipId=await bound(received.getAttribute('data-clip-id'));}
 const candidateSelector=directClipSelector(targetClipId);await bound(assertPausedViewer(viewer.p));const row=viewer.p.locator(candidateSelector),get=row.locator('[data-action="get"]'),play=row.locator('[data-action="play"]');await bound(prepareCapturedPost({deadlineMs:Math.min(60000,remain()),wait:ms=>new Promise(r=>setTimeout(r,ms)),read:async()=>({getVisible:await get.isVisible(),getEnabled:await get.getAttribute('aria-disabled')==='false',playVisible:await play.isVisible(),playEnabled:await play.getAttribute('aria-disabled')==='false'}),clickGet:()=>get.click()}));await bound(assertPausedViewer(viewer.p));
 if(!selectedExport){
 stage='shared-post';
 if(replyDraft)await bound(instrumentReplyWire(fresh.c));
 const clipId=targetClipId,hostRow=host.p.locator(candidateSelector);
 await bound(hostRow.waitFor());
 assert.equal(await bound(hostRow.getAttribute('data-clip-id')),clipId);
 await bound(hostRow.locator('[data-action="share-clip"]').click());
 const dialog=host.p.locator('dialog.selected-share[open]').filter({has:host.p.getByText('Share selected media',{exact:true})});
 await bound(dialog.locator('textarea').fill('Generated local capture'));
 await bound(dialog.getByRole('button',{name:'Prepare caption and room link'}).click());
 await bound(dialog.locator('[data-share-caption]').waitFor({state:'visible',timeout:Math.min(60000,remain())}));
 const caption=await bound(dialog.locator('[data-share-caption]').innerText()),sharedHref=caption.match(/https?:\/\/\S+/)?.[0];
 assert(sharedHref);
 const sharedToken=new URLSearchParams(new URL(sharedHref).hash.slice(1)).get('share');
 assert.notEqual(sharedToken,capability);
 assert.notEqual(sharedToken,ip.get('join'));
 const shared=assertLocalSharedLink(sharedHref,base,ip.get('room'),sharedToken);
 assert.equal(inspectSharedLink(shared.href).hasPostReference,false,'sharer post invitation opens the room');
 await bound(dialog.getByRole('button',{name:'Close',exact:true}).click());
 await bound(dialog.waitFor({state:'hidden'}));
 await bound(fresh.p.goto(sharedHref));await bound(ready(fresh.p));
 await bound(fresh.p.locator(candidateSelector).waitFor({timeout:Math.min(60000,remain())}));
 assert.equal(await bound(fresh.p.locator('li[aria-current="true"][data-shared-post]').count()),0);
 await bound(assertPausedViewer(fresh.p));
 checks.ownerPostOpensRoomAndClipAvailable=true;
 if(replyDraft){
  stage='reply-draft';
  replyEvidence=await checkReplyDraft({fresh,host,candidateSelector,sharedHref,bound,ready,remain,checks,newPage:async()=>{
   const p=await acquireOwned(fresh.c.newPage(),Math.min(30000,remain()),v=>v.close(),registerLate,{isClosing:()=>!!shutdownPromise,adopt:v=>pages.push(v)});
   failurePages[2]={role:'fresh-reopened',page:p};p.on('pageerror',e=>errors.push(clean(e)));return p;
  }});
 }else{
  // Previously issued owner URLs may include a post reference. It cannot select a different row.
  const missing=new URL(sharedHref),mp=new URLSearchParams(missing.hash.slice(1));
  mp.set('post','clip:'+('Z'.repeat(43)));missing.hash=mp.toString();
  await bound(fresh.p.goto(missing.href));await bound(ready(fresh.p));
  await bound(fresh.p.locator(candidateSelector).waitFor({timeout:Math.min(60000,remain())}));
  assert.equal(await bound(fresh.p.locator('li[aria-current="true"][data-shared-post]').count()),0);
  await bound(assertPausedViewer(fresh.p));
  checks.oldOwnerPostReferenceDoesNotRedirect=true;
  await bound(fresh.c.close());fresh=await app(true);failurePages[2]={role:'fresh',page:fresh.p};
 }
 }
 if(!replyDraft){
 stage='play';await bound(play.click());await bound(viewer.p.waitForFunction(()=>{const v=document.querySelector('#clip-player');return v&&!v.paused&&v.currentTime>.2&&v.videoWidth>0&&v.videoHeight>0&&v.getVideoPlaybackQuality().totalVideoFrames>0},null,{timeout:Math.min(60000,remain())}));assert((await bound(viewer.p.evaluate(()=>__directProbe.trustedPlay)))>0);checks.generatedNativeVideoAfterExplicitPlay=true;
 if(selectedExport){
  stage='peer-selected-export';
  const selected=correction?await checkCorrectionShare({host:host.p,viewer:viewer.p,row,base,room:ip.get('room'),capability,clipId:targetClipId,sourceKey:ip.get('source'),bound,output:reportPath}):await checkPeerSelectedExport({viewer:viewer.p,row,base,room:ip.get('room'),capability,clipId:targetClipId,sourceKey:ip.get('source'),bound,playedPath:process.env.PILOT_PLAYED_PATH});
  exportEvidence=selected.evidence;checks.peerSelectedPreviewAndDownloadedBytes=true;checks.selectedPackageExcludesOtherPosts=true;
  if(!correctionOnly){
  stage='export-link-newcomer';
  fresh=await app(true,true);failurePages.push({role:'fresh',page:fresh.p});
  await bound(fresh.p.goto(selected.href));
  const roomCard=fresh.p.locator('.directory-room-card').filter({has:fresh.p.getByRole('heading',{name:roomTitle,exact:true})});
  await bound(roomCard.getByRole('button',{name:'Ask to follow',exact:true}).click());
  assert.equal((await bound(assertPausedViewer(fresh.p))).welcome,null,'member link alone cannot admit');
  await bound(roomCard.getByLabel('Your nickname').fill('Native export reader'));
  await bound(roomCard.getByRole('button',{name:'Send to the host',exact:true}).click());
  await bound(host.p.locator('#room-join-requests').click());
  const visitor=host.p.locator('#directory-requests article.join-request').filter({
   has:host.p.getByRole('heading',{name:'Native export reader',exact:true})
  });
  await bound(visitor.getByRole('button',{name:'Accept',exact:true}).click());
  await bound(fresh.p.locator('#directory-pending').getByRole('button',{name:'Join room',exact:true}).click());
  await bound(ready(fresh.p));
  await bound(fresh.p.locator(candidateSelector).waitFor({timeout:Math.min(60000,remain())}));
  assert.equal(await bound(fresh.p.locator('li[aria-current="true"][data-shared-post]').count()),0);
  checks.memberExportLinkRequiredApproval=true;
  const newcomerRow=fresh.p.locator(candidateSelector),newGet=newcomerRow.locator('[data-action="get"]'),newPlay=newcomerRow.locator('[data-action="play"]');
  await bound(assertPausedViewer(fresh.p));
  await bound(prepareCapturedPost({deadlineMs:Math.min(60000,remain()),wait:ms=>new Promise(r=>setTimeout(r,ms)),read:async()=>({getVisible:await newGet.isVisible(),getEnabled:await newGet.getAttribute('aria-disabled')==='false',playVisible:await newPlay.isVisible(),playEnabled:await newPlay.getAttribute('aria-disabled')==='false'}),clickGet:()=>newGet.click()}));
  const newcomerBeforePlay=await bound(assertPausedViewer(fresh.p));
  assert.equal(newcomerBeforePlay.welcome?.role,'viewer');
  checks.exportLinkNewcomerSelectedPlayableWithoutAutoplay=true;
  stage='export-link-newcomer-play';
  await bound(newPlay.click());
  await bound(fresh.p.waitForFunction(id=>{const v=document.querySelector('#clip-player');return v?.closest('li')?.dataset.clipId===id&&!v.paused&&v.currentTime>.2&&v.videoWidth>0&&v.videoHeight>0&&v.getVideoPlaybackQuality().totalVideoFrames>0},targetClipId,{timeout:Math.min(60000,remain())}));
  assert((await bound(fresh.p.evaluate(()=>__directProbe.trustedPlay)))>0,'newcomer playback requires a trusted Play click');
  const newcomerMedia=await bound(inspectActiveMedia(fresh.p.locator('#clip-player')));
  assert.equal(newcomerMedia.size,selected.evidence.downloadBytes);
  assert.equal(newcomerMedia.sha,selected.evidence.sha256);
  exportEvidence.newcomerPlayedBytes=newcomerMedia.size;
  exportEvidence.newcomerPlayedSha256=newcomerMedia.sha;
  checks.exportLinkNewcomerExplicitDecodedSameFile=true;
  }
 }
 if(!selectedExport){
 stage='disable';
 await bound(openRoomSettings(host.p,'#directory-host'));
 await bound(host.p.click('#direct-links-revoke'));await bound(host.p.waitForFunction(()=>document.querySelector('#direct-links-status')?.textContent.includes('disabled')));await bound(viewer.p.reload());await bound(ready(viewer.p));await bound(assertPausedViewer(viewer.p));checks.existingViewerResumesAfterDisable=true;
 const unavailable=async(url,pattern)=>{
  await fresh.p.goto(url);
  const notice=await fresh.p.waitForFunction(()=>{
   const ended=document.querySelector('#home-ended-notice'),retry=document.querySelector('#tune-in-retry-actions');
   return ended&&!ended.hidden?ended.textContent:retry?.hidden===false?document.querySelector('#tune-in-status-text')?.textContent:false;
  },null,{timeout:Math.min(20000,remain())});
  assert(!(await fresh.p.locator('#session-panel:not(.hidden)').isVisible()));
  assert.match(await notice.jsonValue(),pattern);
  await assertPausedViewer(fresh.p);
 };
 await bound(unavailable(memberHref,/unavailable|invalid|expired|revoked/i));checks.disabledRejectsNew=true;
 await bound(host.p.click('#direct-links-enable'));
 await bound(host.p.waitForFunction(()=>document.querySelector('#direct-links-status')?.textContent.includes('enabled')));
 await bound(unavailable(memberHref,/unavailable|invalid|expired|revoked/i));checks.reenabledOldLinkRevoked=true;
 await bound(unavailable(full.link,/full/i));checks.syntheticFull=true;
 const homeNotice=fresh.p.locator('#home-ended-notice');
 await bound(fresh.p.goto(expired.link));
 await bound(homeNotice.waitFor({state:'visible',timeout:10000}));
 assert.equal(await bound(homeNotice.textContent()),'This room has ended.');
 assert.equal(new URL(fresh.p.url()).hash,'');
 await bound(assertPausedViewer(fresh.p));checks.syntheticExpired=true;

 stage='stopped-share';
 const stoppedLink=await bound(freshInvitation(host.p));
 await bound(host.p.click('#moments-stop-global'));
 await bound(new Promise((resolve,reject)=>{
  const deadline=setTimeout(()=>{clearInterval(poll);reject(Error('Host stop was not confirmed'));},5000);
  const poll=setInterval(()=>{
   if(control.rooms.get(ip.get('room'))?.sharing?.state!=='stopped')return;
   clearTimeout(deadline);clearInterval(poll);resolve();
  },50);
 }));
 await bound(fresh.p.goto(stoppedLink));
 await bound(ready(fresh.p));
 const stoppedJoin=await bound(assertPausedViewer(fresh.p));
 assert.equal(stoppedJoin.welcome?.role,'viewer');
 await bound(fresh.p.locator('#chat-text').fill('Generated reply after the tab stopped sharing'));
 await bound(clickChatPost(fresh.p));
 await bound(host.p.getByText('Generated reply after the tab stopped sharing',{exact:true}).waitFor());
 await bound(ready(viewer.p));checks.stoppedShareAdmitsGuestsToChat=true;
 }
 }
 }catch(e){failure={stage,reason:clean(e),...(e?.preparation?{preparation:{requested:e.preparation.requested===true,last:e.preparation.last?Object.fromEntries(['getVisible','getEnabled','playVisible','playEnabled'].map(k=>[k,e.preparation.last[k]===true])):null}}:{})};process.exitCode=1;for(const entry of failurePages){if(entry.page.isClosed())continue;try{failureUi.push({role:entry.role,ui:await withDeadline(entry.page.evaluate(collectDirectFailureUi,targetClipId),2000,'failure UI')})}catch{failureUi.push({role:entry.role,unavailable:true})}}}
finally{cleanupResult=await shutdown();clearTimeout(watchdog)}
try{after=await withDeadline(hashes(),5000,'final input hash')}catch(e){errors.push('final input hashes unavailable')}
const unchanged=!!before&&!!after&&JSON.stringify(before)===JSON.stringify(after),required=replyDraft?['ownerPostOpensRoomAndClipAvailable','unsentDraftPrivate','samePostAndDraftRestored','noAutoplayOnReopen','explicitSendReceivedOnceSameParent']:['unlisted','crawlerNoPrivateContent','viewerHasNoAdminAuthority','immediateViewerJoin','realPeerChatAndNoAutoplay','reloadViewer','generatedNativeVideoAfterExplicitPlay',...(selectedExport?['peerSelectedPreviewAndDownloadedBytes','selectedPackageExcludesOtherPosts',...(correctionOnly?[]:['memberExportLinkRequiredApproval','exportLinkNewcomerSelectedPlayableWithoutAutoplay','exportLinkNewcomerExplicitDecodedSameFile'])]:['existingViewerResumesAfterDisable','disabledRejectsNew','reenabledOldLinkRevoked','syntheticFull','syntheticExpired','stoppedShareAdmitsGuestsToChat','ownerPostOpensRoomAndClipAvailable','oldOwnerPostReferenceDoesNotRedirect'])];
const report={resourceAudited:!functionalOnly,replyEvidence,exportEvidence,passed:!failure&&required.every(k=>checks[k])&&!errors.length&&!!audit?.passed&&unchanged&&cleanupResult?.status==='closed'&&late.every(x=>x.status==='closed'),checks,failure,failureUi,errors,inputsUnchanged:unchanged,before,after,audit,cleanup:cleanupResult,lateAcquisitions:late.map(x=>x.status),startedAt:new Date(started).toISOString(),elapsedMs:Date.now()-started,scope:correction?(functionalOnly?'Functional-only owned browser lifecycle; no resource audit. Local generated fixture media and host-signed speech; viewer validates normal peer wire.':'Resource-guarded local generated fixture media and host-signed speech; viewer validates normal peer wire.'):selectedExport?'Local one Mac, three browser contexts, generated tab media; no deployed service or provider.':'Local one Mac, max three browser contexts, generated tab media, synthetic full/expired metadata actors; no deployed service or provider. Expiry is controlled local metadata.',noAutoplayObservation:'media play, AudioContext resume and scheduled audio source start APIs before Play; running contexts are observed, not asserted audible',physicalDevices:false,separateNetworks:false,deployedCoordinator:false,physicalAudibility:false,editorialAcceptance:false};
try{await withDeadline(replaceReport(reportPath,report),5000,'final report')}catch{process.exitCode=1;console.error('Final report unavailable; initial failure marker retained if write did not complete')}
console.log(JSON.stringify({passed:report.passed,checks,failure,errors,inputsUnchanged:unchanged,cleanup:cleanupResult?.status,normalCleanup:audit?.passed}));if(!report.passed)process.exitCode=1;

import {OWNED_RESOURCE_INPUTS} from './owned-resource-inputs.mjs';
// Private, controlled same-Mac test fixture. No network handover is performed.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile,writeFile,realpath} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';

const root=await realpath(process.env.APP_ROOT||'');
const executable=process.env.PILOT_BROWSER,version=process.env.PILOT_VERSION;
const expect=process.env.EXPECT;
assert.equal(await realpath(process.cwd()),root,'cwd must equal APP_ROOT');
assert.ok(executable?.startsWith('/')&&version==='156.0.8078.73','explicit CFT .73 executable and version required');
assert.ok(expect==='fault'||expect==='recovery','EXPECT must be fault or recovery');
const {createControlServer}=await import(pathToFileURL(join(root,'server.mjs')));
const {launchOwnedBrowser}=await import(pathToFileURL(join(root,'checks/owned-browser.mjs')));
const runner=fileURLToPath(import.meta.url),id=randomUUID();
const reportPath=`/private/tmp/same-end-handover-native-${expect}-${id}.json`;
const auditPath=`/private/tmp/same-end-handover-native-audit-${id}.json`;
const files={app:'src/app.ts',server:'server.mjs',bundle:'dist/app.js',html:'index.html',owned:...OWNED_RESOURCE_INPUTS,safety:'checks/owned-browser-safety.mjs',native:'checks/owned-process-native.c',nativeState:'checks/owned-process-native-state.mjs'};
async function digest(path){return createHash('sha256').update(await readFile(path)).digest('hex')}
async function hashes(){return Object.fromEntries(await Promise.all([...Object.entries(files).map(async([k,p])=>[k,await digest(join(root,p))]),['runner',await digest(runner)],['browser',await digest(executable)],['node',await digest(process.execPath)]]))}
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const bounded=async(p,ms)=>{let t;try{return await Promise.race([p,new Promise((_,reject)=>{t=setTimeout(()=>reject(Error('timeout')),ms)})])}finally{clearTimeout(t)}};
const before=await hashes(),control=createControlServer({testMode:true,maxPeers:8,iceServers:[]});
let owned,browser,stage='setup',failed=false,audit,after;
const contexts=[],pages=[],errors=[],cases={};
const mark=(name,fn)=>{stage=name;return fn()};
const recordError=()=>{failed=true;errors.push(stage)};
const oneRoom=()=>{const rooms=[...control.rooms.values()];assert.equal(rooms.length,1);return rooms[0]};
const snap=page=>page.evaluate(()=>{const s=window.sameEndPilotTest.snapshot();return {joined:s.joined,paused:s.paused,frames:s.presentedFrames,playhead:s.playhead,received:s.receivedObjects,peak:s.audioSignalPeak,tone:s.audioToneDb,errors:s.errors.length}});
const socketCount=page=>page.evaluate(()=>window.__handoverProbe.count());
async function pageFor(options={},network=true){
 const context=await browser.newContext(options);contexts.push(context);
 await context.addInitScript(({network})=>{
  const connections=[],sockets=[];const originalSocketClose=WebSocket.prototype.close;
  let blocked,suppressedCloseCount=0;
  const RealPC=RTCPeerConnection,RealWS=WebSocket;
  window.RTCPeerConnection=new Proxy(RealPC,{construct(target,args,newTarget){const pc=Reflect.construct(target,args,newTarget);connections.push(pc);return pc}});
  window.WebSocket=new Proxy(RealWS,{construct(target,args,newTarget){const socket=Reflect.construct(target,args,newTarget);sockets.push(socket);socket.close=function(...args){if(socket===blocked){suppressedCloseCount++;return;}return Reflect.apply(originalSocketClose,socket,args)};return socket}});
  let networkInfo;
  if(network){networkInfo=new EventTarget();networkInfo.type='wifi';Object.defineProperty(navigator,'connection',{configurable:true,value:networkInfo});}
  else Object.defineProperty(navigator,'connection',{configurable:true,value:undefined});
  window.__handoverProbe={
   count:()=>sockets.length,heldOpen:()=>!!blocked&&blocked.readyState===RealWS.OPEN,suppressed:()=>suppressedCloseCount,
   fault:({hint,holdSocket})=>{if(holdSocket)blocked=sockets.at(-1);for(const pc of connections){if(pc.connectionState!=='closed'){pc.close();pc.dispatchEvent(new Event('connectionstatechange'))}}if(hint&&networkInfo){networkInfo.type='cellular';networkInfo.dispatchEvent(new Event('change'))}},
   release:()=>{if(blocked){const old=blocked;blocked=undefined;try{Reflect.apply(originalSocketClose,old,[])}catch{}}}
  };
 },{network});
 const page=await context.newPage();pages.push(page);page.on('pageerror',e=>{errors.push('pageerror:'+e.name);failed=true});
 await page.goto(`http://127.0.0.1:${control.server.address().port}/`);await page.waitForFunction(()=>!!window.sameEndPilotTest&&document.querySelector('#join')&&!document.querySelector('#join').disabled,null,{timeout:10000});
 return page;
}
async function joinViewer(page,invite,forwarding){
 await page.locator('#invite-input').fill(invite);
 if(await page.locator('#forwarding').isChecked()!==forwarding)await page.locator('#forwarding').setChecked(forwarding);
 await page.locator('#join').click();
 await page.waitForFunction(()=>window.sameEndPilotTest.snapshot().joined,null,{timeout:15000});
 await page.locator('#play').click();
 await page.waitForFunction(()=>{const s=window.sameEndPilotTest.snapshot();return s.presentedFrames>10&&s.receivedObjects>1&&s.audioSignalPeak>.01&&s.audioToneDb> -70},null,{timeout:35000});
}
async function closeViewer(page){await page.evaluate(()=>window.__handoverProbe.release()).catch(()=>{});await page.evaluate(()=>window.sameEndPilotTest.leave()).catch(()=>{});}
const android={userAgent:'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Mobile Safari/537.36',isMobile:true,hasTouch:true,viewport:{width:393,height:852}};
try{
 await mark('server',()=>bounded(new Promise((resolve,reject)=>{control.server.once('error',reject);control.server.listen(0,'127.0.0.1',resolve)}),10000));
 owned=await mark('browser',()=>launchOwnedBrowser({executablePath:executable,version,label:'handover-native',args:['--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding']}));browser=owned.browser;
 const host=await mark('host-page',()=>pageFor({},false));const observer=await mark('observer-page',()=>pageFor({},false));
 const {inviteUrl}=await mark('publisher',()=>host.evaluate(()=>window.sameEndPilotTest.createAndPublish()));
 await mark('observer-join',()=>joinViewer(observer,inviteUrl,true));
 const viewer=await mark('android-page',()=>pageFor(android,true));
 await mark('android-join',()=>joinViewer(viewer,inviteUrl,false));
 const initial=await snap(viewer),otherInitial=await snap(observer),memberCount=oneRoom().members.size,wsCount=await socketCount(viewer);
 const oldMember=[...oneRoom().members.values()].find(member=>member.role==='viewer'&&!member.forwarding);assert.ok(oldMember);
 assert.equal(await viewer.locator('#forwarding').isChecked(),false);
 await mark('android-fault',()=>viewer.evaluate(()=>window.__handoverProbe.fault({hint:true,holdSocket:true})));
 await mark('stranded-old-socket',async()=>{assert.equal(await viewer.evaluate(()=>window.__handoverProbe.heldOpen()),true);assert.equal(oneRoom().members.get(oldMember.id),oldMember);assert.equal(oneRoom().members.size,memberCount)});
 if(expect==='fault'){
  const deadline=Date.now()+18000;let anchor=await snap(viewer),anchorAt=Date.now(),plateau;
  while(Date.now()<deadline){
   await wait(500);
   const current=await snap(viewer);
   if(current.frames-anchor.frames>2||Math.abs(current.playhead-anchor.playhead)>.1){anchor=current;anchorAt=Date.now();}
   else if(Date.now()-anchorAt>=1500){plateau={start:anchor,observed:current,durationMs:Date.now()-anchorAt};break;}
  }
  await mark('baseline-plateau',async()=>assert.ok(plateau));
  await wait(1800);
  const end=await snap(viewer),endSockets=await socketCount(viewer);
  await mark('baseline-assert',async()=>{
   assert.equal(endSockets,wsCount);
   assert.ok(end.frames-plateau.observed.frames<=2);
   assert.ok(Math.abs(end.playhead-plateau.observed.playhead)<.1);
   assert.equal(await viewer.evaluate(()=>window.__handoverProbe.heldOpen()),true);
   assert.equal(oneRoom().members.get(oldMember.id),oldMember);
   assert.equal(oneRoom().members.size,memberCount);
  });
  cases.baseline={passed:true,initialFrames:initial.frames,plateauFrames:plateau.observed.frames,endFrames:end.frames,plateauMs:plateau.durationMs,confirmationMs:1800,playheadDelta:end.playhead-plateau.observed.playhead,newSockets:endSockets-wsCount,oldSocketHeldOpen:true,oldMemberPresent:true};
 }else{
  await mark('android-reconnect',()=>viewer.waitForFunction(n=>window.__handoverProbe.count()>n,wsCount,{timeout:15000}));
  await mark('android-media',()=>viewer.waitForFunction(()=>{const s=window.sameEndPilotTest.snapshot();return s.joined&&s.presentedFrames>10&&s.playhead>0&&s.receivedObjects>1&&s.audioSignalPeak>.01&&s.audioToneDb> -70},null,{timeout:35000}));
  const fresh=await snap(viewer);await wait(2500);const later=await snap(viewer),otherLater=await snap(observer);
  await mark('android-assert',async()=>{assert.ok(later.frames>fresh.frames);assert.ok(later.playhead>fresh.playhead);assert.ok(later.received>fresh.received);assert.equal(later.errors,0);assert.ok((await viewer.evaluate(()=>window.__handoverProbe.suppressed()))>0);assert.equal(oneRoom().members.has(oldMember.id),false);assert.equal(oneRoom().members.size,memberCount);assert.ok(otherLater.frames>otherInitial.frames);assert.equal(await viewer.locator('#forwarding').isChecked(),false)});
  cases.android={passed:true,oldSocketHeldOpen:true,oldMemberReplaced:true,closeSuppressed:true,memberCountBefore:memberCount,memberCountAfter:oneRoom().members.size,newSockets:(await socketCount(viewer))-wsCount,frameAdvance:later.frames-fresh.frames,playheadAdvance:later.playhead-fresh.playhead,objectsAdvance:later.received-fresh.received,tonePeak:later.peak,toneDb:later.tone,otherFrameAdvance:otherLater.frames-otherInitial.frames,forwarding:false};
  await closeViewer(viewer);
  const desktop=await mark('desktop-page',()=>pageFor({},false));await mark('desktop-join',()=>joinViewer(desktop,inviteUrl,false));
  await desktop.locator('#pause').click();const desktopSockets=await socketCount(desktop);
  await mark('desktop-fault',()=>desktop.evaluate(()=>window.__handoverProbe.fault({hint:false,holdSocket:false})));
  await mark('desktop-reconnect',()=>desktop.waitForFunction(n=>window.__handoverProbe.count()>n,desktopSockets,{timeout:18000}));
  await desktop.waitForFunction(()=>window.sameEndPilotTest.snapshot().joined,null,{timeout:15000});await wait(3500);
  const p1=await snap(desktop);await wait(1000);const p2=await snap(desktop);
  await mark('desktop-pause',async()=>{assert.equal(p2.paused,true);assert.ok(Math.abs(p2.playhead-p1.playhead)<.2);assert.equal(await desktop.locator('#forwarding').isChecked(),false)});
  await desktop.locator('#play').click();await mark('desktop-play',()=>desktop.waitForFunction(x=>{const s=window.sameEndPilotTest.snapshot();return !s.paused&&s.presentedFrames>x},p2.frames,{timeout:30000}));
  const p3=await snap(desktop);cases.desktop={passed:true,paused:p2.paused,pausedPlayheadDelta:p2.playhead-p1.playhead,forwarding:false,frameAdvance:p3.frames-p2.frames,newSockets:(await socketCount(desktop))-desktopSockets};await closeViewer(desktop);
  const cancel=await mark('cancel-page',()=>pageFor(android,true));await mark('cancel-join',()=>joinViewer(cancel,inviteUrl,false));const cancelSockets=await socketCount(cancel);
  await cancel.evaluate(()=>window.__handoverProbe.fault({hint:true,holdSocket:false}));await cancel.locator('#leave').click();await wait(3500);const cancelState=await snap(cancel),cancelAfter=await socketCount(cancel);
  await mark('cancel-assert',async()=>{assert.equal(cancelState.joined,false);assert.equal(cancelAfter,cancelSockets)});cases.cancel={passed:true,joined:cancelState.joined,newSockets:cancelAfter-cancelSockets};
 }
}catch{recordError()}
finally{
 for(const page of pages)if(!page.isClosed())await bounded(page.evaluate(()=>window.__handoverProbe.release()),3000).catch(()=>{failed=true;errors.push('release')});
 for(const context of contexts)await bounded(context.close(),10000).catch(()=>{failed=true;errors.push('context-close')});
 if(owned){try{audit=await bounded(owned.close(),30000);if(!audit.passed){failed=true;errors.push('browser-audit')}await writeFile(auditPath,JSON.stringify(audit,null,2)+'\n',{mode:0o600,flag:'wx'})}catch{failed=true;errors.push('browser-close')}}else{failed=true;errors.push('browser-not-started')}
 try{await bounded(control.close(),10000)}catch{failed=true;errors.push('server-close')}
 try{after=await hashes();if(JSON.stringify(before)!==JSON.stringify(after)){failed=true;errors.push('input-changed')}}catch{failed=true;errors.push('hash-after')}
 const report={passed:!failed,expect,browserVersion:version,cases,errors,before,after,cleanupPassed:!!audit?.passed,limitations:{sameMac:true,networkHandoverSimulated:true,physicalSoundNotVerified:true,physicalDevicesNotVerified:true}};
 await writeFile(reportPath,JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'});
 console.log(JSON.stringify({passed:report.passed,report:reportPath,audit:audit?auditPath:null,failedStage:errors[0]||null}));
 if(failed)process.exitCode=1;
}

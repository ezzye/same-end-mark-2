import {clickChatPost} from './test-nickname.mjs';
import {OWNED_RESOURCE_INPUTS} from './owned-resource-inputs.mjs';
// Generated media and synthetic text only. Four isolated contexts on one Mac.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFile,writeFile,readdir} from 'node:fs/promises';
import {createControlServer} from '../server.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';
const executablePath=process.env.PILOT_BROWSER,version=process.env.PILOT_VERSION,reportPath=process.env.PILOT_REPORT;
const legacyRoot=process.env.PILOT_LEGACY_ROOT;
assert(executablePath?.startsWith('/')&&version&&reportPath?.startsWith('/')&&legacyRoot?.startsWith('/'));
const oldIndex=await readFile(legacyRoot+'/index.html'),oldApp=await readFile(legacyRoot+'/dist/app.js');
const legacyRevision=execFileSync('git',['rev-parse','HEAD'],{cwd:legacyRoot,encoding:'utf8'}).trim();
assert.equal(legacyRevision,'9c255ed34d188a4009fe343fae0c60ee27eaba55');
assert.equal(createHash('sha256').update(oldApp).digest('hex'),'b5ad191bfcfe5e475e71b1bdb8856622621fd50d6587b5eed613726a58a970f3');
assert.equal(createHash('sha256').update(oldIndex).digest('hex'),'7359f1ecd30e7fab1d3e984d99c3baccecb806ea32a42522e442062fb61d2e94');
const sourceFiles=(await readdir('src',{recursive:true})).filter(name=>name.endsWith('.ts')).map(name=>'src/'+name);
const files=[...sourceFiles,'server.mjs','protocol-v2.mjs','infra/aws-control.mjs','index.html','dist/app.js','package-lock.json','checks/room-feed-browser.mjs',...OWNED_RESOURCE_INPUTS,'checks/owned-browser-safety.mjs','checks/owned-process-native.c','checks/owned-process-native-state.mjs',legacyRoot+'/index.html',legacyRoot+'/dist/app.js',executablePath,process.execPath];
const hashes=async()=>Object.fromEntries(await Promise.all(files.map(async name=>[name,createHash('sha256').update(await readFile(name)).digest('hex')])));
const before=await hashes(),control=createControlServer({testMode:true,maxPeers:8,iceServers:[]});
// Serve legacy bytes directly. Browser request interception can change local-network checks.
const legacyMarkup=oldIndex.toString().replace('src="/app.js"','src="/legacy-app.js"');
const ordinaryRequests=control.server.listeners('request');control.server.removeAllListeners('request');
control.server.on('request',(req,res)=>{
 if(req.url==='/legacy.html'||req.url==='/legacy-app.js'){res.writeHead(200,{'Content-Type':req.url==='/legacy.html'?'text/html; charset=utf-8':'text/javascript; charset=utf-8','Cache-Control':'no-store'});res.end(req.url==='/legacy.html'?legacyMarkup:oldApp);return;}
 for(const handler of ordinaryRequests)handler.call(control.server,req,res);
});
const cases=[],contexts=[],pages=[],errors=[],failureObservations=[],upgrades=[],consoleErrors=[];let owned,audit,stage='setup',failure;
control.server.on('upgrade',req=>upgrades.push({pathIsSignal:req.url==='/signal',hostMatches:req.headers.host===`127.0.0.1:${control.server.address().port}`,originMatches:req.headers.origin===`http://127.0.0.1:${control.server.address().port}`}));
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const bounded=async(promise,ms=15000)=>{let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Deadline exceeded')),ms)})])}finally{clearTimeout(timer)}};
const snap=page=>page.evaluate(()=>{const s=window.sameEndPilotTest.snapshot();return {frames:s.presentedFrames,time:s.playhead,objects:s.receivedObjects,errors:s.errors.length}});
const entry=(page,text)=>page.locator('#room-timeline > li[data-entry-type="text"]').filter({hasText:text});
async function send(page,text){await page.fill('#chat-text',text);await clickChatPost(page);}
async function join(page,invite,forwarding=true,picture=true){await page.fill('#invite-input',invite);await page.locator('#forwarding').setChecked(forwarding);await page.click('#join');await page.waitForFunction(()=>{const s=window.sameEndPilotTest.snapshot();return s.joined||s.errors.length>0},null,{timeout:20000});assert(await page.evaluate(()=>window.sameEndPilotTest.snapshot().joined),'joined before playback');if(picture){await page.click('#play');await page.waitForFunction(()=>window.sameEndPilotTest.snapshot().presentedFrames>20,null,{timeout:45000})}else await page.waitForFunction(()=>window.sameEndPilotTest.snapshot().joined&&!document.querySelector('#chat-send').disabled,null,{timeout:20000});}
try{
 await bounded(new Promise((resolve,reject)=>{control.server.once('error',reject);control.server.listen(0,'127.0.0.1',resolve)}));
 owned=await launchOwnedBrowser({executablePath,version,label:'room-feed',args:['--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
 for(let i=0;i<4;i++){
  const context=await owned.browser.newContext(i===1?{viewport:{width:393,height:852},isMobile:true,hasTouch:true}:{});contexts.push(context);
  await context.addInitScript(()=>{
   const probe=window.feedProbe={channels:[],cloudText:0,holdAck:false,heldAcks:0};
   const RealPC=RTCPeerConnection,RealWS=WebSocket,send=WebSocket.prototype.send,dataSend=RTCDataChannel.prototype.send;
   window.RTCPeerConnection=new Proxy(RealPC,{construct(target,args,newTarget){const pc=Reflect.construct(target,args,newTarget),create=pc.createDataChannel.bind(pc);pc.createDataChannel=(...args)=>{const ch=create(...args);probe.channels.push(ch);return ch};pc.addEventListener('datachannel',event=>probe.channels.push(event.channel));return pc}});
   WebSocket.prototype.send=function(data){if(typeof data==='string'&&data.includes('room-feed-fixture-'))probe.cloudText++;return Reflect.apply(send,this,[data]);};
   window.WebSocket=new Proxy(RealWS,{construct(target,args,newTarget){const ws=Reflect.construct(target,args,newTarget);ws.addEventListener('message',event=>{if(typeof event.data==='string'&&event.data.includes('room-feed-fixture-'))probe.cloudText++});return ws}});
   RTCDataChannel.prototype.send=function(data){if(probe.holdAck&&/room-chat/.test(this.label)&&typeof data==='string'&&data.includes('"type":"ack"')){probe.heldAcks++;return}return Reflect.apply(dataSend,this,[data]);};
  });
  const page=await context.newPage();pages.push(page);page.on('pageerror',error=>errors.push(error.name));
  page.on('console',message=>{if(message.type()==='error')consoleErrors.push({page:i,text:message.text().replace(/https?:\/\/\S+|wss?:\/\/\S+/g,'[URL]').replace(/[A-Za-z0-9_-]{32,}/g,'[identifier]')})});
  page.on('request',request=>{const url=new URL(request.url());if(['http:','https:'].includes(url.protocol)&&(url.hostname!=='127.0.0.1'||url.search||!['/','/app.js','/legacy.html','/legacy-app.js','/api/config','/api/rooms','/api/socket-ticket'].includes(url.pathname)))errors.push('unexpected-http');if(request.url().includes('room-feed-fixture-')||request.postData()?.includes('room-feed-fixture-'))errors.push('text-in-http')});
  await page.goto(`http://127.0.0.1:${control.server.address().port}/${i===3?'legacy.html':''}`);await page.waitForFunction(()=>!!window.sameEndPilotTest);
 }
 const [host,a,b,legacy]=pages;
 for(const independentAudio of [false,true]){
  const profile=independentAudio?'preview':'ordinary';stage=profile+':publish';
  const {inviteUrl}=await host.evaluate(options=>window.sameEndPilotTest.createAndPublish(options),{independentAudio});
  await host.fill('#chat-text','room-feed-fixture-unsent');assert(await host.locator('#chat-send').isDisabled(),'no peer does not claim delivery');
  for(const [index,[page,forwarding]] of [[a,false],[b,true],[legacy,true]].entries()){stage=profile+':join-'+index;await join(page,inviteUrl,forwarding);}
  stage=profile+':chat-ready';await host.waitForFunction(()=>document.querySelector('#chat-status').textContent.startsWith('2 chat connections ready.'),null,{timeout:20000});
  await a.waitForFunction(()=>!document.querySelector('#chat-send').disabled);await b.waitForFunction(()=>!document.querySelector('#chat-send').disabled);
  assert((await host.locator('#chat-status').textContent()).includes('do not support chat'),'legacy disclosed');
  assert.equal(await legacy.evaluate(()=>window.feedProbe.channels.filter(ch=>/room-chat/.test(ch.label)).length),0,'no new channel on old client');
  const start=await Promise.all([a,b,legacy].map(snap));
  const text='room-feed-fixture-'+profile+'-hello';await host.fill('#chat-name','room-feed-fixture-Host');await send(host,text);
  for(const page of [host,a,b])await entry(page,text).waitFor();
  await host.waitForFunction(text=>[...document.querySelectorAll('#room-timeline > li[data-entry-type="text"]')].some(p=>p.textContent.includes(text)&&p.textContent.includes('accepted by 2')),text);
  assert.equal(await host.locator('#chat-text').inputValue(),'','draft cleared after queue');
  stage=profile+':literal-text';const literal='room-feed-fixture-'+profile+'-<img src=x onerror="window.feedXss=1">';await a.fill('#chat-name','Host');await send(a,literal);
  for(const page of [host,a,b])await entry(page,literal).waitFor();
  assert.equal(await host.locator('#room-timeline img').count(),0,'text not interpreted as HTML');assert.equal(await host.evaluate(()=>window.feedXss),undefined,'no script execution');
  assert.match(await entry(host,literal).locator('strong').textContent(),/^Participant · Host:/,'alias cannot impersonate role');
  assert(!await host.evaluate(()=>document.querySelector('#diagnostics').textContent.includes('room-feed-fixture-')),'no text in diagnostics');
  stage=profile+':unconfirmed';await b.evaluate(()=>window.feedProbe.holdAck=true);const unconfirmed='room-feed-fixture-'+profile+'-unconfirmed';await wait(1100);await send(host,unconfirmed);
  await entry(b,unconfirmed).waitFor();await host.waitForFunction(text=>[...document.querySelectorAll('#room-timeline > li[data-entry-type="text"]')].some(p=>p.textContent.includes(text)&&p.textContent.includes('accepted by 1; 1 not yet confirmed / unknown')),unconfirmed);
  assert(await b.evaluate(()=>window.feedProbe.heldAcks)>0,'withheld acknowledgement exercised');await b.evaluate(()=>window.feedProbe.holdAck=false);
  stage=profile+':partial-send';
  await host.evaluate(()=>{const ch=window.feedProbe.channels.find(ch=>/room-chat/.test(ch.label)&&ch.readyState==='open');if(!ch)throw Error('No fixture channel');window.blockedChat=ch;Object.defineProperty(ch,'bufferedAmount',{configurable:true,value:1000000})});
  const partial='room-feed-fixture-'+profile+'-partial';await wait(1100);await send(host,partial);
  await host.waitForFunction(text=>[...document.querySelectorAll('#room-timeline > li[data-entry-type="text"]')].some(p=>p.textContent.includes(text)&&p.textContent.includes('queued for 1 of 2')&&p.textContent.includes('accepted by 1')),partial);
  assert.equal(await entry(a,partial).count()+await entry(b,partial).count(),1,'partial fanout is real');await host.evaluate(()=>{delete window.blockedChat.bufferedAmount;window.blockedChat=undefined});
  stage=profile+':pause';await a.click('#pause');const pauseBefore=await snap(a);const pausedMessage='room-feed-fixture-'+profile+'-paused';await send(b,pausedMessage);await entry(a,pausedMessage).waitFor();await wait(1200);assert(Math.abs((await snap(a)).time-pauseBefore.time)<.2,'chat preserves Pause');await a.click('#play');
  stage=profile+':rejoin';if(!await a.locator('#room-controls').evaluate(el=>el.open))await a.click('#room-controls > summary');await a.click('#rejoin');await a.waitForFunction(()=>window.sameEndPilotTest.snapshot().presentedFrames>20,null,{timeout:45000});assert.equal(await entry(a,text).count(),1,'same-room rejoin keeps local feed');
  const end=await Promise.all([a,b,legacy].map(snap));for(let i=0;i<3;i++){assert(end[i].frames>20,'all viewers have picture');assert.equal(end[i].errors,0,'viewer errors');if(i>0)assert(end[i].frames>start[i].frames,'other viewers keep advancing');}
  stage=profile+':stop';await host.click('#stop');await a.waitForFunction(()=>!document.querySelector('#chat-send').disabled,null,{timeout:15000});const stopped='room-feed-fixture-'+profile+'-after-stop';await wait(1100);await send(a,stopped);await entry(host,stopped).waitFor();await entry(b,stopped).waitFor();
  stage=profile+':leave';await a.click('#leave');assert.equal(await a.locator('#room-timeline > li[data-entry-type="text"]').count(),0,'explicit Leave clears');await join(a,inviteUrl,false,false);assert.equal(await a.locator('#room-timeline > li[data-entry-type="text"]').count(),0,'no history replay to new join');
  assert(await a.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'phone layout fits');
  for(const page of pages){assert.equal(await page.evaluate(()=>window.feedProbe.cloudText),0,'no text on coordinator');await page.evaluate(()=>window.sameEndPilotTest.leave())}
  cases.push({profile,modernParticipants:3,legacyMediaViewer:true,chatAcceptedByTwo:true,literalText:true,membershipRoleLabel:true,unconfirmedIsUnknown:true,partialFanoutDisclosed:true,pausePreserved:true,stopKeepsChat:true,sameRoomRejoinKeepsFeed:true,explicitLeaveClears:true,noHistoryReplay:true,noCloudText:true,phoneLayoutFits:true,viewerErrors:0});
 }
 assert.deepEqual(errors,[]);
}catch(error){failure={stage,name:error.name,reason:'Native integration check failed; private inputs omitted'};const debug=[];for(let i=0;i<pages.length;i++)try{failureObservations.push({page:i,...await pages[i].evaluate(()=>{const s=window.sameEndPilotTest?.snapshot();return {joined:s?.joined,role:s?.role,frames:s?.presentedFrames,objects:s?.receivedObjects,errorCount:s?.errors?.length,peers:s?.peers,lastControlError:s?.lastControlError,peerEvents:s?.peerEvents,chatRows:document.querySelector('#room-timeline')?.children.length}})});if(stage.includes('join-')){const text=await pages[i].locator('#message').textContent();debug.push({page:i,redactedMessage:text.replace(/https?:\/\/\S+/g,'[URL]').replace(/[A-Za-z0-9_-]{32,}/g,'[identifier]')})}}catch{}if(debug.length)await writeFile(reportPath+'.debug.json',JSON.stringify({pages:debug,upgrades,consoleErrors},null,2)+'\n',{mode:0o600});process.exitCode=1}
finally{
 for(const page of pages)if(!page.isClosed())await bounded(page.evaluate(()=>window.sameEndPilotTest?.leave())).catch(()=>errors.push('room-cleanup'));
 for(const context of contexts)await bounded(context.close()).catch(()=>errors.push('context-cleanup'));
 if(owned)audit=await owned.close().catch(()=>undefined);
 await bounded(control.close()).catch(()=>errors.push('server-cleanup'));
}
const after=await hashes(),unchanged=JSON.stringify(before)===JSON.stringify(after);
const report={passed:!failure&&cases.length===2&&errors.length===0&&audit?.passed&&unchanged,scope:'generated media and synthetic text; four Chrome contexts on one Mac; phone viewport only',legacyRevision,legacyMarkupScriptPathRewritten:true,cases,errors,failure,failureObservations,audit,inputsUnchanged:unchanged,before,after,separateNetworks:false,physicalAudibility:false};
await writeFile(reportPath,JSON.stringify(report,null,2)+'\n',{mode:0o600});console.log(JSON.stringify({passed:report.passed,cases:cases.length,failure,errors,inputsUnchanged:unchanged,normalCleanup:audit?.passed}));if(!report.passed)process.exitCode=1;

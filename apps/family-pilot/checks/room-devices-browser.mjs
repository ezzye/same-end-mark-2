// Run from apps/family-pilot with Chrome and ffmpeg. Uses separate browser
// processes, never a personal profile. No pairing URL or invitation in reports.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {chromium} from 'playwright';
import {desktopKeeper} from './desktop-keeper-browser.mjs';
import {runKeeper} from '../scripts/keep-device.mjs';
import {createControlServer} from '../server.mjs';
import {openRoomSettings} from './room-settings-browser-controls.mjs';
import {observeVideoBlobs} from './video-blob-proof.mjs';
import {freshInvitation} from './fresh-invitation-browser.mjs';
import {chooseTestNickname,clickChatPost} from './test-nickname.mjs';

const {PILOT_REPORT:output,PILOT_EXPECTED_RELEASE:release,PILOT_BROWSER:executablePath}=process.env;
const minutes=Number(process.env.PILOT_KEEP_MINUTES??0),gap=Number(process.env.PILOT_KEEP_INTERVAL??60);
assert(Number.isFinite(minutes)&&minutes>=0&&minutes<=24*60&&Number.isFinite(gap)&&gap>=1);
const outage=Number(process.env.PILOT_KEEP_OUTAGE??0);
assert(Number.isFinite(outage)&&outage>=0&&outage<=180&&(!outage||!release));
const epochSeconds=Number(process.env.PILOT_KEEP_EPOCH??0);
assert(!epochSeconds||!release&&!outage&&!minutes&&Number.isSafeInteger(epochSeconds)&&epochSeconds>=65&&epochSeconds<=300);
const headlessDevice=process.argv.includes('--headless-device');
const wake=process.argv.includes('--silent-wake');
assert(!wake||!release&&!headlessDevice&&!minutes&&!outage&&!epochSeconds,'Silent path check requires loopback');
const {PILOT_KEEPER_BINARY:binary,PILOT_KEEPER_PREVIOUS:previous}=process.env;
assert(!previous||binary,'An upgrade requires both packaged executables');
assert(!binary||!headlessDevice,'Choose one keeper');
const profile=await mkdtemp(join(tmpdir(),binary?'keeper-journey-':'same-end-edge-'));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const match=await readFile('assets/sample/last-kick-v1.mp4');
const clips=['pattern','penalty'].map((kind,index)=>{
 const buffer=index?match:execFileSync(process.env.PILOT_FFMPEG||'ffmpeg',['-hide_banner','-loglevel','error',
  '-f','lavfi','-i','testsrc2=size=640x360:rate=24','-f','lavfi','-i','sine=frequency=439:sample_rate=48000',
  '-t','5','-c:v','libx264','-preset','veryfast','-crf','19','-pix_fmt','yuv420p',
  '-c:a','aac','-movflags','empty_moov+default_base_moof+frag_keyframe','-f','mp4','pipe:1'],{timeout:30000,maxBuffer:6*1024*1024});
 assert(buffer.length>256*1024);
 return {kind,seconds:index?6.2:5,words:index?'Watch the keeper get back up.':'Under the floodlights.',name:'play-'+index+'.mp4',mimeType:'video/mp4',buffer,sha:sha(buffer)};
});
const note='The last kick before the whistle.',later='That came back off the keeper.';
const label='Private device test '+randomUUID().slice(0,8);
const state={headlessDevice,mode:release?'published':'local',release,bundle:sha(await readFile('dist/app.js')),
 started:new Date().toISOString(),minutes,gap,bytes:clips.map(c=>c.buffer.length),visits:[],errors:[],keeperSockets:[],passed:false};
let base,control,origin,host,keeper,reader,stage='setup',roomId,pairedUrl,closedAt,created=false;
const desktop=binary?desktopKeeper({profile,binary,previous,state}):undefined;
const pages=new Set();
const save=async()=>{if(output)await writeFile(output,JSON.stringify(state,null,2)+'\n',{mode:0o600});};
const step=words=>{stage=words;console.log(new Date().toISOString(),words);};
const clean=message=>String(message).split('\n')[0].replace(/https?:\/\/\S+/g,'[site]').replace(/[\w-]{22,}/g,'[redacted]').slice(0,155);
async function open(name,mobile=false){
 if(name==='keeper'&&desktop)return observe(await desktop.start(base),name);
 const context=await chromium.launchPersistentContext(join(profile,name),{...(executablePath?{executablePath}:{channel:'chrome'}),
  headless:true,viewport:mobile?{width:390,height:844}:{width:1260,height:900},isMobile:mobile,hasTouch:mobile,
  serviceWorkers:'block',args:release?[]:['--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns']});
 return observe(context.pages()[0]??await context.newPage(),name);
}
async function observe(page,name){
 const context=page.context();
 pages.add(page);page.on('close',()=>pages.delete(page));
 page.setDefaultTimeout(25000);
 if(name==='keeper')page.on('websocket',socket=>{
  const record={opened:new Date().toISOString()};state.keeperSockets.push(record);
  socket.on('close',()=>{record.closed=new Date().toISOString();});
 });
 await context.route(/^https?:/,route=>{
  const url=new URL(route.request().url());
  if(url.href.includes('#pair=')||url.search.includes('pair='))state.errors.push('Pairing fragment in network request');
  if(![new URL(base).origin,origin].includes(url.origin))return route.abort();
  if(route.request().resourceType()==='media'||url.pathname.startsWith('/sample/')&&/\.mp4$/i.test(url.pathname))state.errors.push('HTTP media requested');
  return route.continue();
 });
 page.on('pageerror',error=>state.errors.push(clean(error.message)));
 // Observe the Blob actually attached to a real media element, without
 // downloading or exporting from a room or exercising a second player.
 await page.addInitScript(observeVideoBlobs);
 await page.addInitScript(()=>{
  // Count received WebRTC data bytes without recording addresses, peer
  // identifiers, message contents or any network description.
  const connections=new Set();
  window.RTCPeerConnection=new Proxy(window.RTCPeerConnection,{
   construct(Target,args){const pc=Reflect.construct(Target,args);connections.add(pc);return pc;}
  });
  window.receivedData=async()=>{
   let channels=0,received=0,transport=0;
   for(const pc of connections){
    const stats=await pc.getStats();
    for(const row of stats.values()){
     if(row.type==='data-channel'){channels++;received+=row.bytesReceived||0;}
     if(row.type==='transport')transport+=row.bytesReceived||0;
    }
   }
   return {channels,received,transport};
  };
 });
 return page;
}
async function nav(page,url){
 const [app]=await Promise.all([page.waitForResponse(response=>{
  const u=new URL(response.url());
  return u.origin===new URL(base).origin&&/^\/app(?:-[a-f0-9]{16})?\.js$/.test(u.pathname);
 }),page.goto(url)]);
 assert.equal(sha(await app.body()),state.bundle,'A browser loaded different application bytes');
 if(release)assert.equal(await page.locator('meta[name=same-end-source-commit]').getAttribute('content'),release);
}
async function post(page,words,clip){
 await chooseTestNickname(page,'Home end');
 await page.fill('#chat-text',words);
 if(clip){
  const chooser=page.waitForEvent('filechooser');await page.click('#post-add');
  await (await chooser).setFiles({name:clip.name,mimeType:clip.mimeType,buffer:clip.buffer});
  await page.locator('#post-status').filter({hasText:'Attached: '+clip.name}).waitFor();
 }
 await clickChatPost(page);
 if(clip)await page.locator('#post-status').filter({hasText:'Added to your page'}).waitFor();
 else await page.locator('#room-timeline').getByText(words,{exact:true}).first().waitFor();
}
async function create(){
 host=await open('owner');await nav(host,base);
 await host.locator('button[data-view-target="entry"]').first().click();
 await host.fill('#entry-room-name',label);
 assert.equal(await host.isChecked('#entry-public'),false);
 await host.click('#start-chat');
 await host.waitForFunction(()=>document.querySelector('#invite-output')?.value.includes('#go='));
 roomId=new URL(await host.inputValue('#invite-output')).hash.slice(4).split('.')[0];
 created=true;
 const listed=await host.evaluate(async({roomId,origin})=>{
  const response=await fetch(origin+'/api/directory?includeAway=1',{cache:'no-store',credentials:'omit'});
  if(!response.ok)throw Error('Could not read directory');
  const result=await response.json();
  if(!Array.isArray(result.rooms))throw Error('Could not check listed rooms');
  return JSON.stringify(result).includes(roomId);
 },{roomId,origin});
 assert.equal(listed,false);state.unlisted=true;
 await host.click('#device-chip');
 await host.click('#keep-local');
 await host.waitForSelector('#keep-local[aria-checked=true]');
 await host.click('#device-close');
 await post(host,note);await post(host,clips[0].words,clips[0]);
}
async function getPairLink(){
 await host.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async href=>{window.link=href;}}}));
 await host.click('#device-chip');
 await host.click('#pair-device');await host.waitForSelector('#pair-qr');
 await host.click('#pair-copy');await host.waitForFunction(()=>window.link?.includes('#pair='));
 const href=await host.evaluate(()=>{const result=window.link;delete window.link;delete navigator.clipboard;return result;});
 assert.ok(href.startsWith(base+'#pair=')&&!href.includes(roomId+'.undefined'));
 return href;
}
let companion;
async function startCompanion(href){
 const controller=new AbortController(),started=Promise.withResolvers();
 const job=runKeeper({
  root:join(profile,'companion'),base,signal:controller.signal,connected:started.resolve,
  readLink:async()=>{if(!href)throw Error('Should resume without a link.');return href;},
  log:msg=>{
   if(msg.includes(roomId)||msg.includes('#pair=')||msg.includes(label))state.errors.push('Private data printed');
   if(msg.startsWith('Ready.'))state.companionReady=true;
   if(msg.startsWith('Room closed'))state.companionRevoked=true;
  }
 });
 companion={controller,job};
 job.catch(started.reject);
 keeper=await started.promise;
 keeper.on('pageerror',error=>state.errors.push(clean(error.message)));
}
async function stopCompanion(){
 if(!companion)return;
 companion.controller.abort();await companion.job;companion=undefined;
}
async function pair(){
 pairedUrl=await getPairLink();
 if(headlessDevice)await startCompanion(pairedUrl);
 else{
 keeper=await open('keeper',true);
 if(desktop)await desktop.attach(keeper,pairedUrl);
 else await nav(keeper,pairedUrl);
 await keeper.waitForSelector('#accept-pair[open]');
 assert.equal(new URL(keeper.url()).hash,'');
 assert.equal(await keeper.locator('#session-panel').isVisible(),false);
 await keeper.click('#accept-keep');
 await keeper.waitForSelector('#keep-local[aria-checked=true]');
 }
 await keeper.locator('#device-chip[data-state=online]').filter({hasText:'2 saved'}).waitFor({timeout:65000});
 await host.locator('#pair-state[data-state=online]').filter({hasText:'2 saved'}).waitFor({timeout:45000});
 await host.click('#pair-close');await host.click('#device-close');state.initialCopy=true;
 step('addition after first copy');
 await post(host,clips[1].words,clips[1]);await post(host,later);
 await keeper.locator('#device-chip[data-state=online]').filter({hasText:'4 saved'}).waitFor({timeout:65000});
 await host.click('#device-chip');
 await host.locator('#devices-list [data-state=online]').filter({hasText:'4 saved'}).waitFor({timeout:40000});
 await host.click('#device-close');
 state.updatedCopy=true;
 if(desktop)await desktop.hideAndVerify(keeper,roomId);
}
async function play(page,clip,trial){
 const card=page.locator('#room-timeline > li[data-saved-post]').filter({hasText:clip.words}).first();
 await card.waitFor({timeout:65000});
 const button=card.getByRole('button',{name:/^(Get|Play) video$/}).first();
 const start=Date.now();
 await button.click({timeout:45000});
 const video=card.locator('video').first();
 await video.waitFor({timeout:60000});
 const evidence=await video.evaluate(async video=>{
  const frames=()=>video.getVideoPlaybackQuality().totalVideoFrames;
  const end=performance.now()+25000;
  const canvas=document.createElement('canvas');canvas.width=64;canvas.height=36;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const pictures=new Set();let proof;
  let seconds=0,audio=0,shown=0,muted=false,firstFrameMs,visible=false;
  const started=performance.now();
  while(performance.now()<end&&!video.error&&!video.ended){
   if(video.readyState>=2&&video.currentTime>0){
    proof??=window.blobProofs.get(video.currentSrc);
    ctx.drawImage(video,0,0,64,36);
    let hash=0;for(const byte of ctx.getImageData(0,0,64,36).data)hash=(hash*31+byte)|0;
    pictures.add(hash);
    firstFrameMs??=Math.round(performance.now()-started);
    seconds=Math.max(seconds,video.currentTime);
    audio=Math.max(audio,video.webkitAudioDecodedByteCount||0);
    shown=Math.max(shown,frames());muted||=video.muted||video.volume===0;
    visible||=video.checkVisibility();
   }
   await new Promise(resolve=>setTimeout(resolve,100));
  }
  return {hash:await proof,frames:Math.max(shown,frames()),differentFrames:pictures.size,firstFrameMs,
   decodedAudio:audio,seconds:Math.max(seconds,video.currentTime),muted,visible,ended:video.ended,error:video.error?.code};
 });
 const matched=evidence.hash?evidence.hash===clip.sha:null;delete evidence.hash;
 trial.plays.push({kind:clip.kind,matched,...evidence,elapsedMs:Date.now()-start});await save();
 assert.notEqual(matched,null,'Player did not present a verified video blob');
 assert.ok(matched,'Video bytes from peer differ from fixture');
 assert.ok(!evidence.error&&evidence.visible&&evidence.ended&&evidence.frames>=100&&evidence.differentFrames>=20&&
  evidence.seconds>=clip.seconds-.2&&evidence.decodedAudio>0&&!evidence.muted,'Video or sound failed to decode');
}
async function visit(link,i,phase='scheduled'){
 const trial={phase,at:new Date().toISOString(),afterCloseSec:Math.floor((Date.now()-closedAt)/1000),mobileLayout:i%2===0,plays:[],passed:false};
 state.visits.push(trial);await save();
 try{
  step('empty visitor profile '+i);
  if(control){
   const members=[...control.rooms.get(roomId).members.values()];
   assert.equal(members.length,1);assert.equal(members[0].role,'viewer');
  }
  assert.ok(!host||host.isClosed());
  reader=await open('fresh-'+i,trial.mobileLayout);await nav(reader,link);
  await reader.waitForFunction(()=>document.querySelector('#chat-status')?.textContent.includes('1 chat connection ready'),null,{timeout:50000});
  for(const words of [note,later])await reader.locator('#room-timeline').getByText(words,{exact:true}).first().waitFor({timeout:60000});
  trial.bothPosts=true;
  await keeper.locator('#device-chip[data-state=ready]').filter({hasText:'4 saved'}).waitFor({timeout:20000});
  trial.readyWithVisitor=true;
  if(wake&&i===0){
   step('pause the reader with peer channels still open');
   const debuggerSession=await pausePage(reader);
   try{
    await keeper.locator('#device-chip[data-state=online]').filter({hasText:'4 saved'}).waitFor({timeout:11500});
    assert.equal(control.rooms.get(roomId).members.size,2);
    assert.ok((await keeper.textContent('#chat-status')).includes('1 chat connection ready'));
    state.withdrewReady=true;
   }finally{await debuggerSession.send('Debugger.resume');await debuggerSession.detach();}
   await keeper.locator('#device-chip[data-state=ready]').waitFor({timeout:15000});
  }
  for(const [index,clip] of clips.entries()){step('reader '+i+' play '+(index+1));await play(reader,clip,trial);}
  trial.peer=await reader.evaluate(()=>window.receivedData());
  assert.ok(trial.peer.received>=clips.reduce((n,clip)=>n+clip.buffer.length,0),'Missing peer delivery evidence');
  trial.passed=true;
 }catch(error){
  trial.failure={stage,reason:clean(error.message)};console.error(trial.failure);
  await diagnostics();process.exitCode=1;
 }finally{
  await save();
  if(reader&&!reader.isClosed())await reader.context().close();
 }
 if(trial.passed){
  await keeper.locator('#device-chip[data-state=online]').waitFor({timeout:30000});
  trial.idleAfterDeparture=true;await save();
 }
 return trial.passed;
}
async function disconnectKeeper(){
 step('interrupt only the paired browser on loopback');
 const before=[...control.rooms.get(roomId).members.values()];
 assert.equal(before.length,1);assert.equal(before[0].role,'viewer');
 await keeper.context().setOffline(true);
 before[0].ws.terminate();
 const start=Date.now();
 await keeper.locator('#device-chip').filter({hasText:'Offline'}).waitFor({timeout:12000});
 await wait(Math.max(0,start+outage*1000-Date.now()));
 state.offlineMs=Date.now()-start;assert.ok(state.offlineMs>=outage*1000-10);await save();
 step('restore the network without a click or host');
 await keeper.context().setOffline(false);
 await keeper.locator('#device-chip[data-state=online]').filter({hasText:'4 saved'}).waitFor({timeout:100000});
 const after=[...control.rooms.get(roomId).members.values()];
 assert.equal(after.length,1);assert.equal(after[0].role,'viewer');
 assert.notEqual(after[0].id,before[0].id);
 state.recoveredMs=Date.now()-start-state.offlineMs;
}
// Chrome can exempt a tab with live RTC from a lifecycle freeze.
async function pausePage(page){
 const cdp=await page.context().newCDPSession(page);
 await cdp.send('Debugger.enable');
 const paused=new Promise(resolve=>cdp.once('Debugger.paused',()=>resolve()));
 await cdp.send('Debugger.pause');await paused;
 return cdp;
}
// Keep one socket nominally open but silently lose its inbound traffic.
// Only the disposable loopback server is modified. The new socket is normal.
async function silentWake(){
 assert(control&&!release);
 const members=[...control.rooms.get(roomId).members.values()];
 assert.equal(members.length,1);
 const ws=members[0].ws,send=ws.send.bind(ws);
 let drops=0;
 await keeper.evaluate(()=>{
   window.observed=[];
   const chip=document.querySelector('#device-chip');
   const sample=()=>window.observed.push([Date.now(),chip.dataset.state]);
   new MutationObserver(sample).observe(chip,{attributes:true,attributeFilter:['data-state']});
   sample();
 });
 ws.send=(raw,...args)=>{
  const m=JSON.parse(raw);
  if(!['pong','membership-refresh','peer-joined','signal','peer-left'].includes(m.type))return send(raw,...args);
  drops++;
 };
 step('suspend with a silently broken connection');
 const cdp=await pausePage(keeper);
 await wait(18200);
 const begin=Date.now();
 await cdp.send('Debugger.resume');await cdp.detach();
 await keeper.waitForFunction(()=>window.observed.some(e=>e[1]==='waiting')&&document.querySelector('#device-chip')?.dataset.state==='online',null,{timeout:35000,polling:250});
 const samples=await keeper.evaluate(()=>window.observed);
 state.tickGapMs=Math.max(...samples.slice(1).map(([at],i)=>at-samples[i][0]));
 state.checkingAfterWake=samples.find(([at])=>at>=begin)?.[1]==='waiting';
 state.drops=drops;await save();
 assert(state.tickGapMs>=18000&&state.checkingAfterWake&&drops);
 const after=[...control.rooms.get(roomId).members.values()];
 assert.equal(after.length,1);assert.equal(after[0].role,'viewer');
 assert.notEqual(after[0].id,members[0].id);
 state.recoveryAfterWakeMs=Date.now()-begin;
 await save();
}
async function diagnostics(){
 for(const p of pages){
  const data=await p.evaluate(()=>Object.fromEntries(['keep-state','keep-warning','devices-list','pair-state','pair-warning','accept-issue','message','home-create-error','post-status','chat-status','startup-guidance'].map(id=>[id,document.getElementById(id)?.textContent.slice(0,120)]))).catch(()=>({}));
  console.log('Private test controls',Object.fromEntries(Object.entries(data).filter(([,v])=>!!v).map(([k,v])=>[k,clean(v)])));
 }
}
async function resumeOwner(){
 if(host&&!host.isClosed())await host.context().close();
 host=await open('owner');await nav(host,base);
 await host.locator('#kept-home .kept-resume').click();
 await openRoomSettings(host);
 await host.click('#room-devices');
}
async function removeFixture(){
 if(host&&!host.isClosed())await host.context().close();
 host=await open('owner');await nav(host,base);
 await host.locator('button[data-view-target="entry"]').first().click();
 const option=host.locator('#saved-pages option').filter({hasText:label});
 await option.waitFor({state:'attached'});assert.ok((await option.getAttribute('value'))===roomId);
 if(await host.isVisible('#manage-rooms')&&!await host.locator('#page-return-controls').evaluate(el=>el.open))await host.click('#manage-rooms');
 await host.selectOption('#saved-pages',roomId);
 host.once('dialog',async d=>{if(d.type()==='confirm'&&d.message().includes(label))await d.accept();else await d.dismiss();});
 await host.click('#page-delete');await option.waitFor({state:'detached'});
 state.removed=true;
}
try{
 if(release){
  assert.match(release,/^[a-f0-9]{40}$/);base='https://www.sameend.com/';
  const manifest=await (await fetch(base+'manifest.json')).json();assert.equal(manifest.sourceCommit,release);
  origin=manifest.controlOrigin;
 }else{
  control=createControlServer({testMode:true,iceServers:[],testPageEpochMs:epochSeconds*1000});
  await new Promise((ok,no)=>control.server.once('error',no).listen(0,'127.0.0.1',ok));
  origin='http://127.0.0.1:'+control.server.address().port;base=origin+'/';
 }
 step('create unlisted room');await create();
 step('pair and check complete copy');await pair();
 const times=[0];for(let i=gap;i<minutes;i+=gap)times.push(i);if(minutes>0)times.push(minutes);
 assert.ok(times.length<60);
 // Retain any failed first visit. Have a few distinct links available for
 // diagnosis without waking the host or reusing an existing guest profile.
 const invitations=[],spares=[];
 for(const _ of times)invitations.push(await freshInvitation(host));
 const restartInvitation=await freshInvitation(host);
 for(let i=0;i<Math.min(times.length,3);i++)spares.push(await freshInvitation(host));
 const all=[...invitations,restartInvitation,...spares];
 assert.equal(new Set(all).size,all.length);
 step('close host browser');await host.context().close();assert.equal(host.isClosed(),true);
 closedAt=Date.now();state.hostClosed=new Date(closedAt).toISOString();await save();
 await keeper.waitForFunction(()=>!document.querySelector('#chat-status')?.textContent.includes('1 chat connection ready'));
 if(wake)await silentWake();
 if(outage)await disconnectKeeper();
 if(epochSeconds){
  step('let the room connection expire with the host gone');
  const first=control.rooms.get(roomId);
  const limit=first.expiresAtMs+35000;
  const ready=()=>{const next=control.rooms.get(roomId);return next&&next.expiresAtMs>first.expiresAtMs&&next.members.size===1;};
  while(!ready()&&Date.now()<limit)await wait(200);
  assert.ok(ready(),'Kept device did not renew its room connection');
  assert.equal([...control.rooms.get(roomId).members.values()][0].role,'viewer');
  state.renewalMs=Date.now()-first.expiresAtMs;
  await keeper.locator('#device-chip[data-state=online]').filter({hasText:'4 saved'}).waitFor({timeout:12000});
  await save();
 }
 await keeper.locator('#device-chip[data-state=online]').filter({hasText:'4 saved'}).waitFor({timeout:35000});
 state.onlineWithNoVisitor=true;
 for(const [i,m] of times.entries()){
  const due=closedAt+m*60000;
  if(Date.now()<due)await wait(due-Date.now());
  if(!await visit(invitations[i],i)&&spares.length){
   await wait(15000);await visit(spares.pop(),times.length+1+i,'retry');
  }
 }
 if(!headlessDevice){
 step('reload the paired tab without its original link');
 assert.equal(new URL(keeper.url()).hash,'#keeping');
 await keeper.reload();
 await keeper.locator('#device-chip[data-state=online]').filter({hasText:'4 saved'}).waitFor({timeout:45000});
 state.reload=true;
 }
 step('restart keeper while host stays closed');
 if(headlessDevice){await stopCompanion();await startCompanion();}
 else if(desktop){
  // Reopen the same on-disk profile without the link or any manual Resume.
  await desktop.stop();
  keeper=await open('keeper');
 }else{
  await keeper.context().close();keeper=await open('keeper',true);await nav(keeper,base);
  await keeper.locator('#kept-home .kept-resume').click();
 }
 await keeper.locator('#device-chip[data-state=online]').filter({hasText:'4 saved'}).waitFor({timeout:45000});
 if(desktop)await desktop.hideAndVerify(keeper,roomId);
 state.restart=true;
 await visit(restartInvitation,times.length,'after restart');
 step('owner resumes and revokes one device');
 await resumeOwner();
 await host.locator('#devices-list [data-state=online]').filter({hasText:'4 saved'}).waitFor({timeout:45000});
 host.once('dialog',d=>d.accept());
 await host.locator('#devices-list button').click();
 if(headlessDevice){
  for(let i=0;i<25&&!state.companionRevoked;i++)await wait(400);
  assert.ok(state.companionReady&&state.companionRevoked);
  await stopCompanion();
 }else{
 await keeper.getByText('This device is no longer paired.',{exact:true}).waitFor();
 await keeper.reload();
 await keeper.waitForSelector('#startup-guidance.hidden',{state:'attached'});
 assert.equal(await keeper.locator('#kept-home .kept-resume').count(),0);
 }
 state.revoked=true;
 assert.deepEqual(state.errors,[]);
 state.passed=state.visits.length===times.length+1&&state.visits.every(v=>v.passed);
 if(!state.passed)process.exitCode=1;
}catch(error){
 state.failure={stage,reason:clean(error.message)};await diagnostics();console.error(state.failure,state.errors);process.exitCode=1;
}finally{
 if(desktop)await desktop.stop().catch(()=>{state.passed=false;process.exitCode=1;});
 await stopCompanion().catch(()=>{state.passed=false;process.exitCode=1;});
 if(created&&(release||process.env.PILOT_CLEANUP==='1'))try{await removeFixture();}catch(error){state.cleanupError=clean(error.message);state.passed=false;process.exitCode=1;}
 for(const page of [...pages])await page.context().close().catch(()=>{});
 if(control)await control.close();
 if(!release||!created||state.removed)await rm(profile,{recursive:true,force:true});
 else console.error('Test profile kept locally for cleanup',profile);
 state.finished=new Date().toISOString();await save();
 console.log(state.passed?'PASS':'FAIL',state.visits.length,'fresh visits',state.visits.flatMap(v=>v.plays).length,'plays');
}

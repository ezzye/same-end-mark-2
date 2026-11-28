// Mac Chrome host and phone-sized reader with a deliberately delayed, local scripted report writer.
// After npm run build, use PILOT_BROWSER and PILOT_VERSION. Set REPORT_LEGACY_APP to the built
// aa534a12 apps/family-pilot directory to run the same room with an actual older reader.
import {clickChatPost} from './test-nickname.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {createControlServer} from '../server.mjs';
import {ready} from './clip-piece-browser-helpers.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';

const {PILOT_BROWSER:executablePath,PILOT_VERSION:version,REPORT_SHOTS:shots,REPORT_LEGACY_APP:legacyApp,REPORT_BROWSER_RECEIPT:receipt}=process.env;
assert(executablePath?.startsWith('/')&&/^\d+(?:\.\d+){3}$/.test(version??''),'Set the absolute browser path and pinned browser version.');
const paragraphs=[
 'The evening service finally pulled out of the station after a long hold. The conductor walked the platform twice before the doors were shut, and nobody else was allowed to board.',
 'It had been building for a while. Announcements kept changing the platform, and the crowd by the ticket machine moved back and forth each time. One family gave up and sat down on their cases.',
 'The carriage is quiet now and the lights of the town are sliding past. The next stop is twenty minutes away, and the trolley has just started at the far end.',
];
const report=Array.from({length:5},()=>paragraphs).flat().join('\n\n');
const heading='The train gets away at last',question='What is the name of the conductor?',answer='Her name is Marguerite';
const gates=[],requests=[];let failNext=false;
const control=createControlServer({
 testMode:true,maxPeers:4,iceServers:[],commentaryEditor:true,
 async commentaryGenerate({purpose,transcripts,context}){
  if(purpose!=='report')return {kind:'update',headline:'',significance:1,text:'',evidence:[],model:'deepseek-flash',usage:{},notes:[]};
  requests.push(context);
  const index=requests.length;
  await new Promise(resolve=>gates.push(resolve));
  if(failNext)throw Object.assign(Error('scripted failure'),{code:'COMMENTARY_PROVIDER'});
  const anchor=transcripts.at(-1);
  return {headline:index===1?heading:'Further down the line',text:report,evidence:[{id:anchor.id,revision:anchor.revision,quote:anchor.text.slice(0,40).trim()}],model:'deepseek-flash',question:index===1?question:''};
 },
});
const result={passed:false,checks:{},pageErrors:[]};
let owned,host,guest,stage='launch';
const until=async(test,what,ms=24000)=>{
 const end=Date.now()+ms;
 while(!await test()){if(Date.now()>end)throw Error('Timed out: '+what);await delay(100);}
};
const settle=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
const noRaw=async page=>assert.equal(await page.locator('#room-timeline > li[data-entry-type="transcript"]:visible').count(),0);
const pending=page=>page.locator('#room-timeline > li[data-entry-type="commentary"][data-report-pending="true"]');
const liveReport=(page,title)=>page.locator('#room-timeline > li[data-entry-type="commentary"]').filter({hasText:title});
const quoteNormal=text=>text.replace(/\s+/g,' ').trim();
const openAndReadReport=async(row,title,bodySelector)=>{
 const more=row.getByRole('button',{name:'Read the full report',exact:true});
 await row.getByText(title,{exact:true}).waitFor({state:'visible'});
 assert.equal(await row.getAttribute('data-long-report'),'folded');
 await more.waitFor({state:'visible'});
 const control=await more.evaluate(node=>node.ownerDocument.getElementById(node.getAttribute('aria-controls'))?.matches('p.card-body,p.kept-text'));
 assert.equal(control,true);
 assert.equal(await more.getAttribute('aria-expanded'),'false');
 const body=row.locator(bodySelector);
 const before=await body.boundingBox();
 await more.click();assert.equal(await row.getAttribute('data-long-report'),'open');
 assert.equal(quoteNormal(await body.innerText()),quoteNormal(report));
 assert.equal(await body.evaluate(node=>getComputedStyle(node).whiteSpace),'pre-wrap','Report paragraphs remain visible as paragraphs');
 const after=await body.boundingBox();
 assert(after.height>before.height+300,'The full report must expand for reading');
 return after;
};
function observeReportFrames(archiveOnly){
 const Native=window.RTCPeerConnection,seen=new WeakSet();
 const wire=window.__asyncReportWire={commentary:[],dropped:0};
 function watch(channel){
  if(seen.has(channel))return;
  seen.add(channel);
  channel.addEventListener('message',event=>{
   if(typeof event.data!=='string'||event.data.length>16384)return;
   try{
    const frame=JSON.parse(event.data);
    // The saved-page check needs the signed manifest's photo, which would otherwise be represented by its live card.
    if(archiveOnly&&frame.type==='programme-still-card'){wire.dropped++;event.stopImmediatePropagation();return;}
    if(!['ai-commentary','commentary-part/1','commentary-snapshot/1'].includes(frame.type))return;
    if(archiveOnly){wire.dropped++;event.stopImmediatePropagation();}
    if(frame.type==='ai-commentary'&&wire.commentary.length<100)wire.commentary.push({headline:frame.headline,version:frame.version,text:frame.text});
   }catch{/* Other room frames use the same channel. */}
  },true);
 }
 window.RTCPeerConnection=new Proxy(Native,{construct(target,args,newTarget){
  const pc=Reflect.construct(target,args,newTarget),create=pc.createDataChannel.bind(pc);
  pc.addEventListener('datachannel',event=>watch(event.channel),true);
  pc.createDataChannel=(...options)=>{const channel=create(...options);watch(channel);return channel;};
  return pc;
 }});
}
try{
 await new Promise((yes,no)=>{control.server.once('error',no);control.server.listen(0,'127.0.0.1',yes);});
 const base=new URL('http://127.0.0.1:'+control.server.address().port+'/');
 owned=await launchOwnedBrowser({executablePath,version,label:'async-reports'});
 async function openContext(width,height,options={}){
  const {archiveOnly=false,legacy}=options;
  const context=await owned.browser.newContext({viewport:{width,height},serviceWorkers:'block'});
  await context.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.origin!==base.origin)return route.abort();
   if(legacy&&url.pathname==='/app.js'&&!url.search){
    result.legacyBundleLoads=(result.legacyBundleLoads??0)+1;
    return route.fulfill({status:200,contentType:'application/javascript; charset=utf-8',body:legacy});
   }
   return route.continue();
  });
  if(archiveOnly||legacy)await context.addInitScript(observeReportFrames,archiveOnly);
  return context;
 }
 async function openPage(context){
  const page=await context.newPage();
  page.setDefaultTimeout(24000);
  page.on('pageerror',error=>result.pageErrors.push(String(error.message).slice(0,140)));
  await page.goto(base.href);
  return page;
 }
 const hostContext=await openContext(1280,900),guestContext=await openContext(390,780);
 await hostContext.addInitScript(()=>{window.__sameEndReportPacing={firstAfterMs:500,everyMs:1500,questionEveryMs:60000,attemptMs:14000,giveUpMs:35000};});
 host=await openPage(hostContext);guest=await openPage(guestContext);
 await host.locator('#start-chat').click();
 await host.waitForFunction(()=>!!document.querySelector('#invite-output')?.value);
 const invitation=await host.locator('#invite-output').inputValue();
 const joinRoom=async page=>{
  await page.locator('#invite-input').fill(invitation);
  await page.locator('#join').click();
 };
 await joinRoom(guest);
 await Promise.all([ready(host,1),ready(guest,1)]);
 let legacyContext,legacy;
 if(legacyApp){
  stage='previous release joins the same room';
  assert(legacyApp.startsWith('/'));
  const info=JSON.parse(await readFile(join(legacyApp,'dist/build-provenance.json'),'utf8'));
  const script=await readFile(join(legacyApp,'dist/app.js'));
  assert.equal(info.sourceCommit,'aa534a125ebcf5410fa774a2936ff957e88e21dd');
  assert.equal(createHash('sha256').update(script).digest('hex'),info.assets['/app.js']);
  legacyContext=await openContext(390,780,{legacy:script});
  legacy=await openPage(legacyContext);
  assert.equal(result.legacyBundleLoads,1,'The previous bundle must load once');
  await joinRoom(legacy);
  try{
   await Promise.all([ready(host,2),ready(legacy,2)]);
  }catch(error){
   const state=page=>page.evaluate(()=>{
    const snapshot=window.sameEndPilotTest?.snapshot();
    return {joined:snapshot?.joined??false,peers:snapshot?.peers??null,chatEnabled:!document.querySelector('#chat-send')?.disabled,
     chatStatus:document.querySelector('#chat-status')?.textContent,lastError:snapshot?.lastControlError??null};
   });
   const [hostState,guestState,legacyState]=await Promise.all([state(host),state(guest),state(legacy)]);
   result.legacyReadiness={host:hostState,guest:guestState,legacy:legacyState};
   throw error;
  }
 }
 await host.evaluate(()=>sameEndPilotTest.enableFixtureEditor());
 let clock=0;
 const say=async n=>{
  for(let i=0;i<n;i++){
   const start=clock;
   clock+=9000;
   const words='Station announcement '+start/9000+': the evening service is delayed again and passengers should wait by the ticket machine for news. The platform has changed twice already, and staff are walking the concourse to help anyone with heavy cases or small children. Hot drinks are on sale by the main doors until the last train has gone.';
   await host.evaluate(args=>sameEndPilotTest.publishFixtureTranscript(...args),[words,start,start+8000]);
  }
 };
 const chat=async(page,text)=>{
  await page.locator('#chat-text').fill(text);
  await clickChatPost(page);
 };
 stage='hold position before writer responds';
 await say(5);
 for(const page of [host,guest]){
  await pending(page).getByText('Report coming',{exact:true}).waitFor({state:'visible'});
  await noRaw(page);
 }
 await until(()=>requests.length===1,'the first report request');
 assert.equal(requests[0].profile,'general');
 assert.deepEqual(requests[0].answers,[]);
 await pending(guest).evaluate(row=>{row.dataset.reportProbe='place';});
 const marked=guest.locator('#room-timeline > li[data-report-probe="place"]');
 result.checks.placeHeldBeforeTheReport=true;

 stage='a photo arrives during the hold';
 const photo=await host.evaluate(async()=>{
  const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;
  const c=canvas.getContext('2d');c.fillStyle='#244052';c.fillRect(0,0,320,180);c.fillStyle='#e6ab63';c.fillRect(45,55,220,80);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.85));
  return (await sameEndPilotTest.publishFixtureProgrammeStill({bytes:new Uint8Array(await blob.arrayBuffer()),width:320,height:180,capturedAtMs:Date.now(),caption:'Evening at the station.'})).stillId;
 });
 const photoRow=page=>page.locator('li[data-entry-type="programme-still"][data-still-id="'+photo+'"]');
 for(const page of [host,guest])await photoRow(page).waitFor({state:'visible'});
 assert.equal(await pending(guest).count(),1);
 if(shots){
  await pending(guest).scrollIntoViewIfNeeded();await guest.screenshot({path:shots+'/phone-1-place-held.png'});
  await pending(host).scrollIntoViewIfNeeded();await host.screenshot({path:shots+'/laptop-1-place-held.png'});
 }
 // Keep the photo well away from the scroll ends and leave it under the reading area while the report above it changes.
 for(let i=1;i<=4;i++)await chat(host,'Reading position marker '+i+' after the station photo.');
 await guest.getByText('Reading position marker 4 after the station photo.',{exact:true}).waitFor({state:'visible'});
 await photoRow(guest).evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 await settle(guest);
 const observe=()=>guest.evaluate(id=>{
  const timeline=document.getElementById('room-timeline'),rows=[...timeline.children];
  const card=rows.find(li=>li.dataset.reportProbe==='place'),picture=rows.find(li=>li.dataset.stillId===id);
  return {reportIndex:rows.indexOf(card),photoIndex:rows.indexOf(picture),reportHeight:Math.round(card.getBoundingClientRect().height),
    reportTop:Math.round(card.getBoundingClientRect().top+scrollY),photoTop:Math.round(picture.getBoundingClientRect().top),
    photoBottom:Math.round(picture.getBoundingClientRect().bottom),page:picture.dataset.gridPage,scrollY:Math.round(scrollY),viewport:innerHeight};
 },photo);
 const held=await observe();
 assert(held.reportHeight>=200&&held.reportIndex>=0&&held.photoIndex>held.reportIndex);
 assert(held.photoTop>=0&&held.photoBottom<=held.viewport&&held.scrollY>100,'Exercise a visible later card in an already-scrolled viewport');
 result.checks.mediaDoesNotWait=true;

 stage='fill the same place without moving the reader off the photo';
 gates.shift()();
 for(const page of [host,guest]){
  const row=liveReport(page,heading);
  await row.getByText(heading,{exact:true}).waitFor({state:'visible'});
  assert.equal(await row.getAttribute('data-long-report'),'folded');
  assert.equal(await pending(page).count(),0);
  assert.doesNotMatch(await row.textContent(),/Updated|More to follow|Report coming/);
 }
 await settle(guest);
 const filled=await observe();
 assert.equal(await marked.filter({hasText:heading}).count(),1,'the same report row survived filling');
 assert.deepEqual([filled.reportIndex,filled.photoIndex,filled.page],[held.reportIndex,held.photoIndex,held.page]);
 assert(Math.abs(filled.photoTop-held.photoTop)<=3,'the visible later photo moved: '+JSON.stringify({held,filled}));
 result.measured={placeHeightPx:held.reportHeight,reportHeightPx:filled.reportHeight,cardMovedPx:filled.reportTop-held.reportTop,
  visiblePhotoMovedPx:filled.photoTop-held.photoTop,scrollCompensationPx:filled.scrollY-held.scrollY};
 if(shots){
  await marked.scrollIntoViewIfNeeded();await guest.screenshot({path:shots+'/phone-2-report-written.png'});
  await liveReport(host,heading).scrollIntoViewIfNeeded();await host.screenshot({path:shots+'/laptop-2-report-written.png'});
 }
 const expandedBody=await openAndReadReport(marked,heading,'p.card-body');
 result.measured.openReportHeightPx=Math.round(expandedBody.height);
 if(shots)await guest.screenshot({path:shots+'/phone-2b-report-open.png'});
 await marked.getByRole('button',{name:'Show less',exact:true}).click();
 assert.equal(await marked.getAttribute('data-long-report'),'folded');
 result.checks.reportFillsThePlace=true;

 if(legacy){
  stage='older reader receives a real signed opening';
  await until(()=>legacy.evaluate(title=>window.__asyncReportWire.commentary.some(x=>x.headline===title&&x.version==='semk2-commentary/2'),heading),'older reader signed fallback');
  const fallback=await legacy.evaluate(title=>window.__asyncReportWire.commentary.find(x=>x.headline===title&&x.version==='semk2-commentary/2'),heading);
  assert(fallback.text.startsWith('The evening service finally pulled out of the station after a long hold.'));
  assert(fallback.text.length<300&&!fallback.text.includes(paragraphs[1]));
  await liveReport(legacy,heading).getByText(fallback.text,{exact:true}).waitFor({state:'visible'});
  await noRaw(legacy);
  await legacyContext.close();
  await ready(host,1);
  result.checks.previousReleaseReadsTheOpening=true;
 }

 stage='ask viewers and forward only their deliberate Editor answer';
 const questionRow=guest.locator('#room-timeline > li[data-entry-type="text"]').filter({hasText:question});
 await questionRow.waitFor({state:'visible'});
 const roomOnly='Private room chat about meeting on Saturday.';
 const plainReply='Private reply for the room.';
 await chat(guest,roomOnly);
 await questionRow.getByRole('button',{name:'Reply',exact:true}).click();
 const textbox=questionRow.getByRole('textbox',{name:'Your reply'});
 await textbox.fill(plainReply);
 await questionRow.getByRole('button',{name:'Send reply',exact:true}).click();
 await host.getByText(plainReply,{exact:true}).waitFor({state:'visible'});
 if(!await textbox.isVisible())await questionRow.getByRole('button',{name:'Reply',exact:true}).click();
 await textbox.fill(answer);
 await questionRow.getByRole('button',{name:'Send to room and DeepSeek',exact:true}).click();
 await host.getByText(answer,{exact:true}).waitFor({state:'visible'});
 await host.getByText(roomOnly,{exact:true}).waitFor({state:'visible'});
 await say(5);
 await until(()=>requests.length===2,'the second report request');
 assert.deepEqual(requests[1].answers,[{question,answer}]);
 assert.deepEqual(requests[1].asked,[question]);
 assert.equal(requests[1].story.at(-1).headline,heading);
 await pending(guest).waitFor({state:'visible'});
 gates.shift()();
 await liveReport(guest,'Further down the line').waitFor({state:'visible'});
 if(shots){await questionRow.scrollIntoViewIfNeeded();await guest.screenshot({path:shots+'/phone-3-question-and-answer.png'});}
 result.checks.deliberateAnswerOnly=true;

 stage='failed report leaves no item on a live feed';
 failNext=true;
 await say(5);
 await until(()=>requests.length===3,'the third report request');
 await pending(guest).waitFor({state:'visible'});
 gates.shift()();
 await until(()=>requests.length===4,'the single retry');
 gates.shift()();
 for(const page of [host,guest])await until(async()=>await pending(page).count()===0&&await page.locator('#room-timeline > li[data-entry-type="commentary"]:visible').count()===2,'the failed place to go');
 assert.doesNotMatch(await guest.locator('#room-timeline').innerText(),/Commentary removed|Report coming|More to follow/);
 result.checks.failedReportLeavesNoTrace=true;

 stage='fresh reader opens the full saved report from the signed page';
 const archive=await openContext(390,780,{archiveOnly:true});
 const returning=await openPage(archive);
 await joinRoom(returning);
 await ready(returning,2);
 const saved=returning.locator('#room-timeline > li[data-saved-post]').filter({hasText:heading});
 await saved.waitFor({state:'visible'});
 const reportId=await saved.getAttribute('data-saved-post');
 assert(reportId?.startsWith('commentary:'));
 const photoId='photo:'+photo;
 const savedPhoto=returning.locator('#room-timeline > li[data-saved-post="'+photoId+'"]').filter({hasText:'Evening at the station.'});
 await savedPhoto.waitFor({state:'visible'});
 const savedOrder=await returning.locator('#room-timeline').evaluate((list,[reportId,photoId])=>{
  const ids=Array.from(list.children,row=>row.dataset.savedPost);
  const reportIndex=ids.indexOf(reportId),photoIndex=ids.indexOf(photoId);
  return reportIndex>=0&&photoIndex>reportIndex;
 },[reportId,photoId]);
 assert.equal(savedOrder,true,'The signed page kept the report before the photo');
 await openAndReadReport(saved,heading,'p.kept-text');
 assert.equal(await liveReport(returning,heading).count(),0,'archive reader intentionally did not receive live commentary');
 assert.equal(await photoRow(returning).count(),0,'the photo row came from the signed page');
 assert.doesNotMatch(await returning.locator('#room-timeline').innerText(),/Report coming|More to follow/);
 if(shots)await returning.screenshot({path:shots+'/phone-4-saved-report.png'});
 result.checks.savedReportStaysInOrderAndFolds=true;
 const savedReference=await saved.evaluate(card=>({kind:card.dataset.reportKind,time:card.dataset.reportTime}));
 assert.equal(savedReference.kind,'commentary');
 assert(savedReference.time,'The saved report has a displayed time for its report reference');
 await saved.getByRole('button',{name:'Report this post',exact:true}).click();
 await returning.locator('#report-dialog').getByRole('heading',{name:/Report a post in/}).waitFor();
 await returning.locator('#report-close').click();
 result.checks.savedPostReportUsesKindAndTime=true;
 await noRaw(returning);
 assert.deepEqual(result.pageErrors,[]);
 result.passed=true;
}catch(error){
 result.stage=stage;
 result.writerRequests=requests.length;
 result.roomStates=await Promise.all([host,guest].filter(Boolean).map(page=>page.evaluate(()=>({
  report:document.getElementById('report-status')?.textContent,
  pending:document.querySelectorAll('#room-timeline > li[data-report-pending]').length,
  commentaryCards:document.querySelectorAll('#room-timeline > li[data-entry-type="commentary"]').length,
  transcriptStatus:document.getElementById('transcript-status')?.textContent,
 })).catch(()=>null)));

 result.failure=String(error?.message??error).split('\n').slice(0,3).join('\n').slice(0,750);
}finally{
 gates.splice(0).forEach(resolve=>resolve());
 const closed=await owned?.close().catch(()=>undefined);
 result.cleanup=closed?.passed??false;
 if(!result.cleanup)result.passed=false;
 await control.close().catch(()=>{});
}
if(receipt)await writeFile(receipt,JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});
console.log(JSON.stringify(result,null,2));
process.exitCode=result.passed?0:1;

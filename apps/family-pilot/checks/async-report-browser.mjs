// Asynchronous reports in two real pages (ADR-114): a sharer and a reader on a phone-sized screen, a scripted
// gateway whose report can be held back, and a programme photo published while the report is still being written.
// Run from apps/family-pilot after `npm run build`:
//   PILOT_BROWSER=/absolute/path/to/chrome node checks/async-report-browser.mjs
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';
import {ready} from './clip-piece-browser-helpers.mjs';

const executablePath=process.env.PILOT_BROWSER,shots=process.env.REPORT_SHOTS;
assert(executablePath?.startsWith('/'),'Set PILOT_BROWSER to the absolute path of Chrome.');
const paragraphs=[
 'The evening service finally pulled out of the station after a long hold. The conductor walked the platform twice before the doors were shut, and nobody else was allowed to board.',
 'It had been building for a while. Announcements kept changing the platform, and the crowd by the ticket machine moved back and forth each time. One family gave up and sat down on their cases.',
 'The carriage is quiet now and the lights of the town are sliding past. The next stop is twenty minutes away, and the trolley has just started at the far end.',
];
// Five times over makes a long report (about 2,600 characters), which is sent in the version 5 format and shown folded.
const report=Array(5).fill(paragraphs).flat().join('\n\n'),heading='The train gets away at last',question='What is the name of the conductor?';
const gates=[],requests=[];let failNext=false;
const control=createControlServer({
 testMode:true,maxPeers:4,iceServers:[],commentaryEditor:true,
 async commentaryGenerate({purpose,transcripts,context}){
  if(purpose!=='report')return {kind:'update',headline:'',significance:1,text:'',evidence:[],model:'deepseek-flash',usage:{},notes:[]};
  requests.push(context);
  await new Promise(resolve=>gates.push(resolve));
  if(failNext)throw Object.assign(Error('scripted failure'),{code:'COMMENTARY_PROVIDER'});
  const anchor=transcripts.at(-1);
  return {headline:requests.length===1?heading:'Further down the line',text:report,evidence:[{id:anchor.id,revision:anchor.revision,quote:anchor.text.slice(0,40).trim()}],model:'deepseek-flash',question:requests.length===1?question:''};
 },
});
const result={passed:false,checks:{},pageErrors:[]};
let browser,stage='start';
const until=async(test,what,ms=30000)=>{const end=Date.now()+ms;while(!await test()){if(Date.now()>end)throw Error('Timed out: '+what);await new Promise(r=>setTimeout(r,100))}};
try{
 await new Promise((yes,no)=>{control.server.once('error',no);control.server.listen(0,'127.0.0.1',yes)});
 const base='http://127.0.0.1:'+control.server.address().port+'/';
 browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox']});
 const hostContext=await browser.newContext({viewport:{width:1280,height:900}}),guestContext=await browser.newContext({viewport:{width:390,height:780}});
 for(const context of [hostContext,guestContext])await context.route('**/*',route=>new URL(route.request().url()).origin===new URL(base).origin?route.continue():route.abort());
 await hostContext.addInitScript(()=>{window.__sameEndReportPacing={firstAfterMs:500,everyMs:1500,questionEveryMs:60000,attemptMs:8000,giveUpMs:20000}});
 const host=await hostContext.newPage(),guest=await guestContext.newPage();
 for(const page of [host,guest]){page.setDefaultTimeout(45000);page.on('pageerror',error=>result.pageErrors.push(String(error.message).slice(0,160)));await page.goto(base)}
 await host.locator('#start-chat').click();
 await host.waitForFunction(()=>!!document.querySelector('#invite-output')?.value);
 await guest.locator('#invite-input').fill(await host.locator('#invite-output').inputValue());
 await guest.locator('#join').click();
 await Promise.all([ready(host,1),ready(guest,1)]);
 await host.evaluate(()=>sameEndPilotTest.enableFixtureEditor());

 stage='a place is held as soon as there is enough to report';
 let clock=0;
 // The test seam signs at most sixteen excerpts, so each one is a long announcement: five of them make a report's worth.
 const say=async n=>{for(let i=0;i<n;i++){const start=clock;clock+=9000;await host.evaluate(args=>sameEndPilotTest.publishFixtureTranscript(...args),[`Station announcement ${start/9000}: the evening service is delayed again and passengers should wait by the ticket machine for news. The platform has changed twice already, and staff are walking the concourse to help anyone with heavy cases or small children. Hot drinks are on sale by the main doors until the last train has gone.`,start,start+8000])}};
 await say(5);
 const pending=page=>page.locator('#room-timeline > li[data-entry-type="commentary"][data-report-pending="true"]');
 for(const page of [host,guest]){await pending(page).waitFor({state:'visible'});await pending(page).getByText('Report coming',{exact:true}).waitFor({state:'visible'})}
 await until(()=>requests.length===1,'the report request');
 assert.equal(requests[0].profile,'general');assert.deepEqual(requests[0].answers,[]);
 assert.equal(await guest.locator('#room-timeline > li[data-entry-type="transcript"]').count(),0,'no transcript rows in the room');
 const placeId=await pending(guest).evaluate(li=>{li.dataset.probe='place';return li.getBoundingClientRect().height});
 assert(placeId>=200,'the place keeps room for the report: '+placeId);
 result.checks.placeHeldBeforeTheReport=true;

 stage='a photo published meanwhile lands after the place';
 const photo=await host.evaluate(async()=>{
  const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;
  const c=canvas.getContext('2d');c.fillStyle='#244052';c.fillRect(0,0,320,180);c.fillStyle='#e6ab63';c.fillRect(45,55,220,80);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.85));
  return (await sameEndPilotTest.publishFixtureProgrammeStill({bytes:new Uint8Array(await blob.arrayBuffer()),width:320,height:180,capturedAtMs:Date.now(),caption:'Evening at the station.'})).stillId;
 });
 const photoRow=page=>page.locator('li[data-entry-type="programme-still"][data-still-id="'+photo+'"]');
 // On a small or slow device a page loads pictures when pressed, so the photo's card may be there before its picture.
 for(const page of [host,guest])await photoRow(page).waitFor({state:'attached'});
 assert.equal(await pending(guest).count(),1,'the photo did not wait for the report, and the place is still held');
 const order=page=>page.evaluate(id=>{const rows=[...document.querySelectorAll('#room-timeline > li')];return {place:rows.findIndex(li=>li.dataset.probe==='place'||li.dataset.reportPending==='true'||li.dataset.entryType==='commentary'),photo:rows.findIndex(li=>li.dataset.stillId===id)}},photo);
 const before=await order(guest);assert(before.place>=0&&before.photo>before.place,'the place comes before the later photo: '+JSON.stringify(before));
 result.checks.mediaDoesNotWait=true;
 if(shots){await pending(guest).scrollIntoViewIfNeeded();await guest.screenshot({path:shots+'/phone-1-place-held.png'});await pending(host).scrollIntoViewIfNeeded();await host.screenshot({path:shots+'/laptop-1-place-held.png'})}
 const top=()=>guest.locator('#room-timeline > li[data-probe="place"]').evaluate(li=>({top:Math.round(li.getBoundingClientRect().top+scrollY),height:Math.round(li.getBoundingClientRect().height)}));
 const held=await top();

 stage='the report replaces the place where it stands';
 gates.shift()();
 for(const page of [host,guest]){
  const row=page.locator('#room-timeline > li[data-entry-type="commentary"]').filter({hasText:heading});
  await row.getByText(paragraphs[0],{exact:false}).first().waitFor({state:'visible'});
  assert.equal(await row.getAttribute('data-long-report'),'folded');
  assert.equal(await pending(page).count(),0);
  assert.doesNotMatch(await row.textContent(),/Updated|More to follow|Report coming/);
 }
 assert.equal(await guest.locator('#room-timeline > li[data-probe="place"]').filter({hasText:heading}).count(),1,'the same card, filled in');
 const after=await order(guest);assert.deepEqual(after,before,'nothing changed places when the words arrived');
 const filled=await top();result.measured={placeHeightPx:held.height,reportHeightPx:filled.height,cardMovedPx:filled.top-held.top};
 assert.equal(filled.top,held.top,'the card did not move when it was filled');
 if(shots){await guest.screenshot({path:shots+'/phone-2-report-written.png'});await host.locator('#room-timeline > li[data-entry-type="commentary"]').filter({hasText:heading}).scrollIntoViewIfNeeded();await host.screenshot({path:shots+'/laptop-2-report-written.png'})}
 // The reader opens the whole report and folds it again.
 {const row=guest.locator('#room-timeline > li[data-probe="place"]'),more=row.locator('button[data-action="report-more"]');
  assert.equal(await more.textContent(),'Read the full report');await more.click();assert.equal(await row.getAttribute('data-long-report'),'open');
  const open=await top();assert(open.height>filled.height+300,'the whole report is longer than the folded card');result.measured.openReportHeightPx=open.height;
  assert.equal((await row.locator('p.card-body').innerText()).replace(/\s+/g,' ').trim(),report.replace(/\s+/g,' '));
  if(shots)await guest.screenshot({path:shots+'/phone-2b-report-open.png',fullPage:false});
  await more.click();assert.equal(await row.getAttribute('data-long-report'),'folded');}
 result.checks.reportFillsThePlace=true;

 stage='the room asks, a reader answers, the next report hears it';
 await guest.locator('#room-timeline > li[data-entry-type="text"]').filter({hasText:question}).waitFor({state:'visible'});
 await guest.locator('#chat-text').fill('Her name is Marguerite');
 await guest.locator('#chat-send').click();
 await host.locator('#room-timeline > li[data-entry-type="text"]').filter({hasText:'Her name is Marguerite'}).waitFor({state:'visible'});
 await say(5);
 await until(()=>requests.length===2,'the second report request');
 assert.deepEqual(requests[1].answers,[{question,answer:'Her name is Marguerite'}]);assert.deepEqual(requests[1].asked,[question]);
 assert.equal(requests[1].story.at(-1).headline,heading,'the writer is told what the room already said');
 await pending(guest).waitFor({state:'visible'});
 gates.shift()();
 await guest.locator('#room-timeline > li[data-entry-type="commentary"]').filter({hasText:'Further down the line'}).waitFor({state:'visible'});
 if(shots){await guest.locator('#room-timeline > li[data-entry-type="text"]').filter({hasText:question}).scrollIntoViewIfNeeded();await guest.screenshot({path:shots+'/phone-3-question-and-answer.png'})}
 result.checks.questionAndAnswerReachTheWriter=true;

 stage='a report that cannot be written leaves nothing behind';
 failNext=true;await say(5);
 await until(()=>requests.length===3,'the third report request');
 await pending(guest).waitFor({state:'visible'});
 gates.shift()();await until(()=>requests.length===4,'the second attempt');gates.shift()();
 for(const page of [host,guest])await until(async()=>await pending(page).count()===0&&await page.locator('#room-timeline > li[data-entry-type="commentary"]:not([hidden])').count()===2,'the place to go');
 assert.doesNotMatch(await guest.locator('#room-timeline').innerText(),/Commentary removed|Report coming|More to follow/);
 result.checks.failedReportLeavesNoTrace=true;
 assert.deepEqual(result.pageErrors,[]);
 result.passed=true;
}catch(error){result.stage=stage;result.failure=String(error?.message??error).slice(0,600)}
finally{await browser?.close().catch(()=>{});await control.close().catch(()=>{})}
console.log(JSON.stringify(result,null,1));
process.exitCode=result.passed?0:1;

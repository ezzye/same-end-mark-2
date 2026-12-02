// Local ordinary-UI entry checks. No provider, external service or user data.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';
import {freshInvitation} from './fresh-invitation-browser.mjs';

const reportPath=process.env.ENTRY_REPORT;
assert(reportPath?.startsWith('/'),'Set ENTRY_REPORT to an absolute private path');
const report={checks:{},passed:false};
const server=createControlServer({testMode:true,iceServers:[]});
let browser,browser2,racePages=[],stage='start';
const timeout=30000;
const at=name=>{stage=name;console.error(name)};
const bounded=(promise,ms=10000)=>Promise.race([promise,new Promise((_,reject)=>setTimeout(()=>reject(Error('cleanup timeout')),ms))]);
try {
 await new Promise((resolve,reject)=>server.server.once('error',reject).listen(0,'127.0.0.1',resolve));
 const origin=`http://127.0.0.1:${server.server.address().port}`;
 const launch=process.env.PILOT_BROWSER?{executablePath:process.env.PILOT_BROWSER}:{channel:'chrome'};
 browser=await chromium.launch(launch);browser2=await chromium.launch(launch);
 const newPage=async(engine=browser)=>{const context=await engine.newContext({serviceWorkers:'block'});const page=await context.newPage();page.setDefaultTimeout(timeout);return page};
 const host=await newPage();await host.goto(origin);
 await host.locator('#entry-room-name').fill('Invitation entry check');
 await host.getByText('Hosting settings',{exact:true}).click();
 await host.locator('#entry-undertaking').check();
 await host.locator('#start-chat').click();
 await host.waitForFunction(()=>document.querySelector('#invite-output')?.value);
 at('independent copy and share');
 const first=await freshInvitation(host),second=await freshInvitation(host,{share:true}),third=await freshInvitation(host);
 assert.equal(new Set([first,second,third]).size,3,'Every handover must contain a different invitation');
 report.checks.copyAndShareProduceDistinctLinks=true;
 at('two independent browsers compete for the third invitation');
 const a=await newPage(),b=await newPage(browser2);racePages=[a,b];
 await Promise.all([a.goto(third),b.goto(third)]);
 await Promise.all([a,b].map(p=>p.waitForFunction(()=>document.body.dataset.view==='room'||(!document.querySelector('#home-ended-notice')?.hidden&&document.querySelector('#home-ended-notice')?.textContent.includes('invitation has been used')),null,{timeout})));
 const inRoom=await Promise.all([a,b].map(p=>p.evaluate(()=>document.body.dataset.view==='room')));
 assert.equal(inRoom.filter(Boolean).length,1,'Only one independent browser may redeem an invitation');
 const winner=inRoom[0]?a:b,loser=inRoom[0]?b:a;
 assert.equal(await loser.locator('#session-panel:not(.hidden)').count(),0);
 report.checks.oneWinnerForContestedThirdLink=true;
 at('redeem first and second links after third');
 const one=await newPage(),two=await newPage();
 await one.goto(first);await one.waitForFunction(()=>document.body.dataset.view==='room',null,{timeout});
 await two.goto(second);await two.waitForFunction(()=>document.body.dataset.view==='room',null,{timeout});
 report.checks.threePreissuedLinksRedeemedOutOfOrder=true;
 at('each winner reloads and reopens; strangers cannot reuse spent links');
 for (const [page,link] of [[winner,third],[one,first],[two,second]]) {
  await page.reload();await page.waitForFunction(()=>document.body.dataset.view==='room',null,{timeout});
  const context=page.context();await page.close();
  await host.waitForFunction(()=>document.querySelector('#room-people')?.textContent==='3 people in the room',null,{timeout});
  const reopened=await context.newPage();await reopened.goto(link);
  await reopened.waitForFunction(()=>document.body.dataset.view==='room',null,{timeout});
  await host.waitForFunction(()=>document.querySelector('#room-people')?.textContent==='4 people in the room',null,{timeout});
  const stranger=await newPage();await stranger.goto(link);
  await stranger.waitForFunction(()=>(!document.querySelector('#home-ended-notice')?.hidden&&document.querySelector('#home-ended-notice')?.textContent.includes('invitation has been used')),null,{timeout});
  assert.equal(await stranger.locator('#session-panel:not(.hidden)').count(),0);
  await stranger.context().close();
 }
 report.checks.eachWinnerReloadedAndReopened=true;
 report.checks.everySpentLinkRejectedForAnotherBrowser=true;
 report.passed=true;
} catch(error){report.raceState=await Promise.all(racePages.map(p=>p.evaluate(()=>({view:document.body.dataset.view,classes:[...document.body.classList],tune:document.querySelector('#tune-in')?.dataset.state, message:document.querySelector('#message')?.textContent?.slice(0,120),status:document.querySelector('#tune-in-status-text')?.textContent?.slice(0,120)})).catch(()=>null)));report.failure={stage,reason:String(error.message).split('\n')[0].replace(/https?:\/\/\S+/g,'[URL]').replace(/[A-Za-z0-9_-]{22,}/g,'[value]').slice(0,200)};}
finally {await bounded(browser2?.close()??Promise.resolve()).catch(()=>{report.passed=false;report.cleanup='browser2 timeout'});await bounded(browser?.close()??Promise.resolve()).catch(()=>{report.passed=false;report.cleanup='browser timeout'});await bounded(server.close()).catch(()=>{report.passed=false;report.cleanup='server timeout'});await writeFile(reportPath,JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'});console.log(JSON.stringify(report));process.exit(report.passed?0:1);}

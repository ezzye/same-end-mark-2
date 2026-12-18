// Run against the checked-out public UI. Only generated words and isolated temporary profiles are used.
import {clickChatPost} from './test-nickname.mjs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';

const service=createControlServer({testMode:true,iceServers:[]});
await new Promise((ok,no)=>service.server.once('error',no).listen(0,'127.0.0.1',ok));
const base='http://127.0.0.1:'+service.server.address().port;
let browser;
const timeout=25000;
try{
 browser=await chromium.launch({channel:'chrome',headless:true});
 const context=async(mobile=false)=>{
   const p=await browser.newContext(mobile?{viewport:{width:390,height:844},hasTouch:true}:{});
   await p.route(request=>!request.href.startsWith(base+'/'),r=>r.abort());return p;
 };
 const host=await context(),hostPage=await host.newPage();hostPage.setDefaultTimeout(timeout);
 await hostPage.goto(base);await hostPage.locator('button[data-view-target=entry]').first().click();
 await hostPage.locator('#lasting-pages summary').click();await hostPage.fill('#page-name','Weekend highlights');await hostPage.click('#page-create');
 await hostPage.waitForFunction(()=>document.querySelector('#invite-output')?.value.includes('#go='));
 const link=await hostPage.inputValue('#invite-output');
 const post=async(text)=>{await hostPage.fill('#chat-text',text);await clickChatPost(hostPage);};
 const first='Keep this opening exchange.',second='Remove this earlier conversation.';
 const row=(p,t)=>p.locator('#room-timeline > li:visible').filter({hasText:t}).first();
 await post(first);await post(second);
 const firstRow=row(hostPage,first); await firstRow.getByRole('button',{name:'Keep',exact:true}).click();
 await firstRow.getByRole('button',{name:'Kept',exact:true}).waitFor();
 const member=await context(true),guest=await member.newPage();guest.setDefaultTimeout(timeout);
 await guest.goto(link);await row(guest,first).waitFor();await row(guest,second).waitFor();
 assert.equal(await guest.locator('#room-timeline .kept-actions').count(),0);
 const secondRow=row(hostPage,second);
 hostPage.once('dialog',d=>d.accept());
 await secondRow.getByRole('button',{name:'Remove',exact:true}).click();
 await row(hostPage,second).waitFor({state:'hidden'});
 await row(guest,second).waitFor({state:'hidden',timeout});
 await hostPage.close();const returned=await host.newPage();returned.setDefaultTimeout(timeout);
 await returned.goto(base);await returned.locator('button[data-view-target=entry]').first().click();
 await returned.locator('#lasting-pages summary').click();await returned.click('#page-return');
 await returned.waitForFunction(()=>document.querySelector('#invite-output')?.value.includes('#go='));const next=await returned.inputValue('#invite-output');
 assert.ok(new URL(next).hash.split('.')[0]===new URL(link).hash.split('.')[0]&&link!==next,'Same room, new invitation');
 await row(returned,first).waitFor(); await row(returned,first).getByRole('button',{name:'Kept',exact:true}).waitFor();
 assert.equal(await row(returned,second).count(),0);
 const final=await context(true),newcomer=await final.newPage();newcomer.setDefaultTimeout(timeout);await newcomer.goto(next);
 await row(newcomer,first).waitFor();assert.equal(await row(newcomer,second).count(),0);
 assert(await newcomer.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 console.log('PASS real Chrome owner keeps and prunes posts. Mobile-size guest drops removed content. Reloaded owner retains the same room and pin. A fresh reader sees the surviving post only.');
}finally{await browser?.close();await service.close();}

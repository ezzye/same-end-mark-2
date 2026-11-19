// The owner closes or reloads the page and returns to the same room as its owner (ADR-077).
// Local control server, two Chromium contexts, text only. Not a device, network or capture check.
// EDITOR_REPORT=/absolute/private/path.json node checks/owner-return-browser.mjs
import assert from 'node:assert/strict';import {writeFile} from 'node:fs/promises';import {chromium} from 'playwright';import {createControlServer} from '../server.mjs';
const reportPath=process.env.EDITOR_REPORT;assert(reportPath?.startsWith('/'),'Set EDITOR_REPORT to a private absolute path');
const control=createControlServer({testMode:true,iceServers:[]});const log={steps:[],checks:{},passed:false};const step=name=>{log.steps.push(name)};
const ready=p=>p.waitForFunction(()=>!!document.querySelector('#chat-status')?.textContent.match(/\d+ chat connection/)&&!document.querySelector('#chat-send')?.disabled,null,{timeout:60000});
const sees=(p,text)=>p.waitForFunction(t=>[...document.querySelectorAll('#room-timeline li')].some(e=>e.textContent.includes(t)),text,{timeout:60000});
const say=async(p,text)=>{await p.locator('#chat-text').fill(text);await p.locator('#chat-send').click()};
let browser;
try{
 await new Promise(r=>control.server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+control.server.address().port+'/';
 browser=await chromium.launch({...(process.env.PILOT_BROWSER?{executablePath:process.env.PILOT_BROWSER}:{})});
 const ownerContext=await browser.newContext(),owner=await ownerContext.newPage(),friend=await (await browser.newContext()).newPage();
 step('owner starts a room and a friend joins');
 await owner.goto(base);assert.equal(await owner.locator('#owner-return').isVisible(),false,'nothing to return to on a first visit');
 await owner.click('#start-chat');await owner.waitForFunction(()=>document.querySelector('#invite-output').value);const invite=await owner.locator('#invite-output').inputValue();
 await friend.goto(base);await friend.locator('#invite-input').fill(invite);await friend.click('#join');await ready(friend);await ready(owner);
 await say(owner,'Kick-off in ten minutes.');await sees(friend,'Kick-off in ten minutes.');
 step('owner reloads the page');
 await owner.reload();await owner.waitForSelector('#owner-return:not(.hidden)',{timeout:30000});log.banner=await owner.locator('#owner-return').innerText();
 assert.match(log.banner,/Your room is still open/);assert.match(log.banner,/until \d{1,2}[:.]\d{2}/);log.checks.returnOfferedAfterReload=true;
 step('owner returns in one click');
 await owner.click('#owner-return-open');await ready(owner);
 assert.equal(await owner.locator('#invite-output').inputValue(),invite,'the same room and the same invitation');assert.equal(await owner.locator('#owner-return').isVisible(),false);
 assert.equal(await owner.evaluate(()=>[...document.querySelectorAll('[role=status]')].some(e=>/Hosting|back in your room/i.test(e.textContent))),true,'back as the owner');log.checks.ownerRestoredInOneClick=true;
 await say(owner,'Back now. Teams are out.');await sees(friend,'Back now. Teams are out.');log.checks.friendHearsReturnedOwner=true;
 await say(friend,'Good, here we go.');await sees(owner,'Good, here we go.');log.checks.ownerHearsFriend=true;
 log.ownerFeedAfterReturn=await owner.evaluate(()=>[...document.querySelectorAll('#room-timeline li')].map(e=>e.textContent.slice(0,80)));
 log.checks.earlierPostsBackForOwner=log.ownerFeedAfterReturn.some(t=>t.includes('Kick-off in ten minutes.'));
 step('a second tab of the same browser is offered the room too');
 const second=await ownerContext.newPage();await second.goto(base);await second.waitForSelector('#owner-return:not(.hidden)',{timeout:30000});await second.close();log.checks.offeredInAnotherTab=true;
 step('owner leaves; the way back is removed');
 await owner.click('#leave');await owner.waitForTimeout(1500);await owner.goto(base);await owner.waitForTimeout(2500);
 assert.equal(await owner.locator('#owner-return').isVisible(),false,'leaving the room is the owner closing it');log.checks.leavingRemovesTheWayBack=true;
 log.passed=true;
}catch(error){log.error=String(error?.message??error).slice(0,700)}
finally{await writeFile(reportPath,JSON.stringify(log,null,2),{mode:0o600});await browser?.close().catch(()=>{});await new Promise(r=>control.server.close(r));console.log(JSON.stringify({passed:log.passed,checks:log.checks,error:log.error}));process.exit(log.passed?0:1)}

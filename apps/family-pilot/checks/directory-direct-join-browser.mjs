// A room listed on the homepage is entered directly: no request, no approval by the host.
// Local control server, two real browser engines on one machine, text chat only.
// EDITOR_REPORT=/absolute/private/path.json node checks/directory-direct-join-browser.mjs
import assert from 'node:assert/strict';
import {openRoomSettings} from './room-settings-browser-controls.mjs';
import {writeFile} from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {createControlServer} from '../server.mjs';
const reportPath=process.env.EDITOR_REPORT;assert(reportPath?.startsWith('/'),'Set EDITOR_REPORT to a private absolute path');
const control=createControlServer({testMode:true,iceServers:[]});const log={steps:[],checks:{},passed:false};let chrome,fox;
const step=async name=>{log.steps.push(name);await writeFile(reportPath,JSON.stringify(log,null,2),{mode:0o600})};
const ready=p=>p.waitForFunction(()=>!!document.querySelector('#chat-status')?.textContent.match(/\d+ chat connection/)&&!document.querySelector('#chat-send')?.disabled,null,{timeout:60000});
const directoryPosts=page=>{const seen=[];page.on('request',r=>{if(r.method()==='POST'&&new URL(r.url()).pathname==='/api/directory'){try{seen.push(JSON.parse(r.postData()||'{}').action)}catch{}}});return seen};
try{
 await new Promise(r=>control.server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+control.server.address().port+'/';
 chrome=await chromium.launch({...(process.env.PILOT_BROWSER?{executablePath:process.env.PILOT_BROWSER}:{})});fox=await firefox.launch(process.env.PILOT_FIREFOX?{executablePath:process.env.PILOT_FIREFOX}:{});
 const host=await chrome.newPage();
 await step('host starts a room and lists it');
 await host.goto(base);await host.click('#start-chat');await host.waitForFunction(()=>document.querySelector('#invite-output').value);
 await openRoomSettings(host,'#directory-host');const form=host.locator('#directory-listing');
 await form.locator('[name="title"]').fill('Generated listed room');await form.locator('[name="description"]').fill('Local test listing');await form.locator('[name="host"]').fill('Test host');await form.locator('[name="listed"]').check();
 await form.locator('button[type="submit"], button:not([type])').first().click();
 await host.waitForFunction(()=>document.querySelector('#directory-host-status')?.textContent.includes('Visitors can join while there is space'),null,{timeout:20000});log.checks.hostSawDirectAdmissionConfirmed=true;
 await step('a visitor opens the homepage in Firefox and follows the room link');
 const visitorContext=await fox.newContext(),visitor=await visitorContext.newPage(),visitorPosts=directoryPosts(visitor);
 await visitor.goto(base);const card=visitor.locator('#directory-rooms .directory-card');await card.first().waitFor({timeout:20000});
 assert.equal(await card.count(),1);assert.equal(await card.locator('form').count(),0,'no request form');
 const link=card.locator('a.directory-join');assert.equal(await link.textContent(),'Join room');const href=await link.getAttribute('href');
 const publicUrl=new URL(href);assert.equal(publicUrl.hash,'');const roomId=publicUrl.searchParams.get('publicRoom');assert.match(roomId,/^[A-Za-z0-9_-]{22,25}$/);log.checks.cardIsADirectRoomLink=true;
 await link.click();await ready(visitor);log.checks.visitorEnteredFromHomepage=true;
 assert.deepEqual(visitorPosts.filter(a=>['request','status'].includes(a)),[],'the visitor made no invitation request');
 assert.equal(await host.locator('#directory-requests .directory-card').count(),0);log.checks.noRequestOrApproval=true;
 await host.waitForFunction(()=>parseInt(document.querySelector('#chat-status').textContent,10)>=1,null,{timeout:60000});
 await visitor.locator('#chat-text').fill('Hello from the homepage link');await visitor.click('#chat-send');
 await host.waitForFunction(()=>[...document.querySelectorAll('#room-timeline li')].some(e=>e.textContent.includes('Hello from the homepage link')),null,{timeout:30000});log.checks.visitorAndHostShareTheRoom=true;
 await step('the same link opened cold in a new browser goes straight in');
 const coldContext=await fox.newContext(),cold=await coldContext.newPage(),coldPosts=directoryPosts(cold);await cold.goto(href);await ready(cold);
 assert.deepEqual(coldPosts.filter(a=>['request','status'].includes(a)),[]);log.checks.copiedLinkOpensRoom=true;
 await step('a link naming only the listed room goes straight in');
 const namedContext=await chrome.newContext(),named=await namedContext.newPage(),namedPosts=directoryPosts(named);await named.goto(base+'?publicRoom='+roomId);try{await ready(named)}catch(e){log.named=await named.evaluate(()=>({status:document.querySelector('#directory-status')?.textContent,cards:document.querySelector('#directory-rooms')?.textContent.slice(0,300),message:document.querySelector('#message')?.textContent,chat:document.querySelector('#chat-status')?.textContent,publicRoomRoute:new URLSearchParams(location.search).has('publicRoom')}));throw e}
 assert.deepEqual(namedPosts.filter(a=>['request','status'].includes(a)),[]);log.checks.roomNameLinkOpensRoom=true;
 await step('hiding invalidates the copied public link');
 await host.click('#directory-unlist');await host.waitForFunction(()=>document.querySelector('#directory-host-status')?.textContent.includes('hidden'),null,{timeout:20000});
 const hidden=await fox.newPage();await hidden.goto(href);await hidden.waitForFunction(()=>/unavailable|no longer listed/i.test(document.querySelector('#directory-status')?.textContent||''),null,{timeout:20000});assert.equal(await hidden.locator('#session-panel').isVisible().catch(()=>false),false);log.checks.unlistedCopiedLinkUnavailable=true;
 await form.locator('[name=listed]').check();await form.locator('button[type=submit],button:not([type])').first().click();await host.waitForFunction(()=>document.querySelector('#directory-host-status')?.textContent.includes('Visitors can join while there is space'),null,{timeout:20000});
 await step('the host turns shared links off: the homepage offers no link');
 await host.evaluate(()=>{const b=document.querySelector('#direct-links-revoke');b?.closest('details')?.setAttribute('open','');let d=b?.parentElement;while(d){if(d.tagName==='DETAILS')d.open=true;d=d.parentElement}});
 await host.click('#direct-links-revoke');await host.waitForFunction(()=>document.querySelector('#direct-links-status')?.textContent.includes('disabled'),null,{timeout:20000});
 const lateContext=await fox.newContext(),late=await lateContext.newPage();await late.goto(base);await late.locator('#directory-rooms .directory-card').first().waitFor({timeout:20000});
 assert.equal(await late.locator('#directory-rooms a.directory-join').count(),0);assert.equal(await late.locator('#directory-rooms form').count(),1,'with links off the host approves each visitor');
 await late.goto(href);await late.waitForSelector('#directory-rooms form',{timeout:20000});
 const requestForm=late.locator('#directory-rooms form');await requestForm.locator('input[name=name]').fill('Generated visitor');await requestForm.locator('button').click();
 await host.click('#directory-review');await host.waitForSelector('#directory-requests button',{timeout:20000});await host.locator('#directory-requests').getByRole('button',{name:'Approve',exact:true}).click();
 await late.waitForSelector('#directory-pending button',{timeout:25000});await late.locator('#directory-pending button').click();await ready(late);log.checks.optOutApprovalFlow=true;
 log.checks.linksOffWithdrawsTheLink=true;
 log.passed=true;
}catch(error){log.error=String(error?.message??error).slice(0,700)}
finally{await writeFile(reportPath,JSON.stringify(log,null,2),{mode:0o600});await chrome?.close().catch(()=>{});await fox?.close().catch(()=>{});await new Promise(r=>control.server.close(r));console.log(JSON.stringify({passed:log.passed,checks:log.checks,steps:log.steps.length,error:log.error}));process.exit(log.passed?0:1)}

import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';
import {postProgramme,sendChat,waitForRoomChat} from './programme-chat-browser-controls.mjs';
const control=createControlServer({testMode:true,maxPeers:8,iceServers:[]});
await new Promise((resolve,reject)=>{control.server.once('error',reject);control.server.listen(0,'127.0.0.1',resolve)});
const base=`http://127.0.0.1:${control.server.address().port}/`;
const browser=await chromium.launch({headless:true,...(process.env.PILOT_BROWSER?{executablePath:process.env.PILOT_BROWSER}:{})});
try{
 const context=await browser.newContext(),host=await context.newPage();
 const queries=[];
 const unavailable=route=>{
  queries.push(route.request().postDataJSON().query);
  return route.fulfill({status:503,contentType:'application/json',body:'{}'});
 };
 await host.route('**/api/programme-listing',unavailable);
 await host.goto(base);
 await host.locator('#start-chat').click();
 await host.waitForFunction(()=>!!document.querySelector('#invite-output').value);
 const title='Spain v England';
 const lookup=await postProgramme(host,'We’re watching Spain v England',title,title);
 assert.equal(lookup.status(),503,'the sharer can name the programme when enrichment is unavailable');

 const invite=await host.locator('#invite-output').inputValue();
 const viewer=await (await browser.newContext()).newPage();
 await viewer.route('**/api/programme-listing',unavailable);
 await viewer.goto(invite);
 await viewer.waitForFunction(()=>document.body.matches('.room-story:not(.room-host)'));
 assert.equal(await viewer.locator('#room-programme-context').isVisible(),false);

 const guestClaim='We’re watching France v Germany';
 await sendChat(viewer,guestClaim);
 await waitForRoomChat(host,guestClaim);
 await sendChat(host,'This reminds me of the World Cup final.');
 await sendChat(host,'We’re watching France v Germany, right?');
 assert.match(await host.locator('#room-programme-context').textContent(),/Spain v England/);
 assert.deepEqual(queries,[title]);
 const corrected='France v Germany';
 await postProgramme(host,'Actually, we’re watching France v Germany',corrected,corrected);
 assert.doesNotMatch(await host.locator('#room-programme-context').textContent(),/Spain v England/);
 assert.deepEqual(queries,[title,corrected]);
 console.log('The sharer named and corrected the programme without lookup results.');
 console.log('Guest, casual and uncertain chat left the subject and lookup unchanged.');
}finally{await browser.close();await new Promise(resolve=>control.server.close(resolve))}

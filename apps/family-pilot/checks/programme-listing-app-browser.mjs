import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';
const control=createControlServer({testMode:true,maxPeers:8,iceServers:[]});
await new Promise((resolve,reject)=>{control.server.once('error',reject);control.server.listen(0,'127.0.0.1',resolve)});
const base=`http://127.0.0.1:${control.server.address().port}/`;
const browser=await chromium.launch({headless:true,...(process.env.PILOT_BROWSER?{executablePath:process.env.PILOT_BROWSER}:{})});
try{
 const context=await browser.newContext(),host=await context.newPage();
 await host.route('**/api/programme-listing',route=>route.fulfill({status:503,contentType:'application/json',body:'{}'}));
 await host.goto(base);await host.locator('#start-chat').waitFor();await host.waitForFunction(()=>!document.querySelector('#start-chat').disabled);await host.locator('#start-chat').click();
 await host.waitForFunction(()=>document.body.classList.contains('room-host'));const panel=host.locator('#host-programme-listing');await panel.waitFor({state:'attached'});assert.equal(await panel.isHidden(),false);
 if(!await host.locator('#room-controls').evaluate(e=>e.open))await host.locator('#room-controls > summary').click();await panel.locator('summary').click();await panel.locator('textarea').fill('England v Spain\nFrance v Germany');await panel.getByRole('button',{name:'Find and review'}).click();await panel.getByRole('button',{name:'Select England v Spain',exact:true}).click();await panel.getByText('Selected. Switch to another choice when the programme changes.').waitFor();
 const invite=await host.locator('#invite-output').inputValue();const viewer=await (await browser.newContext()).newPage();await viewer.goto(invite);await viewer.waitForFunction(()=>document.body.classList.contains('room-story')&&!document.body.classList.contains('room-host'));assert.equal(await viewer.locator('#host-programme-listing').isVisible(),false);
 await panel.getByRole('button',{name:'Clear listing'}).click();assert.equal(await panel.getByText('Listing cleared.').count(),1);
 console.log('Host room: listing visible, lookup refusal fallback and clear passed; viewer control excluded.');
}finally{await browser.close();await new Promise(resolve=>control.server.close(resolve))}

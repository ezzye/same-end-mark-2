import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';
const control=createControlServer({testMode:true,maxPeers:4,iceServers:[]});
await new Promise((resolve,reject)=>control.server.once('error',reject).listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${control.server.address().port}/`;
const browser=await chromium.launch({headless:true,executablePath:process.env.PILOT_BROWSER||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
try {
 const host=await browser.newPage();await host.goto(base);await host.waitForFunction(()=>!document.querySelector('#start-chat').disabled);
 for(const id of ['entry-public','entry-export','entry-score','entry-transcript','entry-commentary','entry-captions','clip-export-opt-in','publisher-export-opt-in','cloud-ladder-enabled','entry-cloud','independent-audio'])assert.equal(await host.locator('#'+id).isChecked(),true,id+' defaults on');
 assert.equal(await host.locator('#entry-graphic,#graphic-reading-options').count(),0);
 await host.click('#start-chat');await host.waitForFunction(()=>!!document.querySelector('#invite-output').value);
 await host.waitForFunction(()=>document.querySelector('#room-visibility')?.textContent==='Listed on the homepage');
 let rooms=await (await host.request.get(base+'api/directory')).json();assert.equal(rooms.rooms.length,1);assert.ok(rooms.rooms[0].share);
 assert.equal(await host.locator('#clip-export-opt-in').isChecked(),true);
 await host.evaluate(()=>document.querySelector('#directory-unlist').click());await host.waitForFunction(()=>document.querySelector('#directory-host-status').textContent.includes('hidden'));
 rooms=await (await host.request.get(base+'api/directory')).json();assert.equal(rooms.rooms.length,0);
 await host.evaluate(()=>{for(const id of ['entry-public','entry-export']){const e=document.querySelector('#'+id);e.checked=false;e.dispatchEvent(new Event('change',{bubbles:true}))}const e=document.querySelector('#cloud-ladder-enabled');e.checked=false;e.dispatchEvent(new Event('change',{bubbles:true}))});
 await host.evaluate(()=>window.sameEndPilotTest.leave());await host.waitForFunction(()=>!document.querySelector('#start-chat').disabled);await host.evaluate(()=>document.querySelector('#start-chat').click());await host.waitForFunction(()=>!!document.querySelector('#invite-output').value);
 rooms=await (await host.request.get(base+'api/directory')).json();assert.equal(rooms.rooms.length,0);assert.equal(await host.locator('#clip-export-opt-in').isChecked(),false);assert.equal(await host.locator('#directory-listing input[name=listed]').isChecked(),false);
 await host.reload();assert.equal(await host.locator('#cloud-ladder-enabled').isChecked(),false,'saved cloud off survives reload');assert.equal(await host.locator('#entry-cloud').isChecked(),false);
 console.log('New-room defaults: public listing and export on, unlist and pre-entry off honoured, cloud off restored.');
} finally {await browser.close();await new Promise(resolve=>control.server.close(resolve))}

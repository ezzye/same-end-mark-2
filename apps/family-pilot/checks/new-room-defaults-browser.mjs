import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';
// A new room is private until its owner gives the undertaking (ADR-127).
const control=createControlServer({testMode:true,iceServers:[]});
await new Promise((resolve,reject)=>control.server.once('error',reject).listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${control.server.address().port}/`;
const browser=await chromium.launch({headless:true,executablePath:process.env.PILOT_BROWSER||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const directory=async page=>(await (await page.request.get(base+'api/directory')).json()).rooms;
const tick=(page,id,checked=true)=>page.evaluate(([id,checked])=>{const e=document.querySelector('#'+id);e.checked=checked;e.dispatchEvent(new Event('change',{bubbles:true}))},[id,checked]);
const started=page=>page.waitForFunction(()=>!!document.querySelector('#invite-output').value);
const visibility=(page,words)=>page.waitForFunction(words=>document.querySelector('#room-visibility')?.textContent===words,words);
try {
 const host=await browser.newPage();await host.goto(base);await host.waitForFunction(()=>!document.querySelector('#start-chat').disabled);
 for(const id of ['entry-score','entry-transcript','entry-commentary','entry-captions','cloud-ladder-enabled','entry-cloud','independent-audio'])assert.equal(await host.locator('#'+id).isChecked(),true,id+' defaults on');
 for(const id of ['entry-undertaking','entry-public','entry-export','clip-export-opt-in'])assert.equal(await host.locator('#'+id).isChecked(),false,id+' defaults off');
 for(const id of ['entry-public','entry-export'])assert.equal(await host.locator('#'+id).isDisabled(),true,id+' waits for the undertaking');
 assert.equal(await host.locator('#entry-undertakings').isHidden(),true);
 assert.equal(await host.locator('#access-badge').innerText(),'Private');
 await host.locator('.se-setup summary').click();
 assert.equal(await host.locator('#entry-undertakings').isHidden(),false);
 assert.equal(await host.locator('#entry-graphic,#graphic-reading-options').count(),0);

 // Private: off Home, no sharing outside the room, and the owner's invitation still made.
 await host.fill('#entry-room-name','Private by default');
 await host.click('#start-chat');await started(host);await visibility(host,'Off the homepage');
 assert.equal((await directory(host)).length,0);
 await host.waitForFunction(()=>document.body.classList.contains('room-private'));
 assert.equal(await host.locator('#clip-export-opt-in').isChecked(),false);assert.equal(await host.locator('#clip-export-opt-in').isDisabled(),true);
 assert.equal(await host.locator('#directory-listing input[name=listed]').isDisabled(),true);
 assert.equal(await host.locator('#direct-links-enable').isDisabled(),true);

 // The owner unlocks the same room from its settings.
 await tick(host,'room-undertaking');await host.evaluate(()=>document.querySelector('#room-undertaking-save').click());
 await host.waitForFunction(()=>!document.body.classList.contains('room-private'));
 await host.waitForFunction(()=>document.querySelector('#clip-export-opt-in').checked&&!document.querySelector('#clip-export-opt-in').disabled);
 await host.waitForFunction(()=>!document.querySelector('#directory-listing input[name=listed]').disabled);
 assert.equal((await directory(host)).length,0,'unlocking lists nothing by itself');
 await host.evaluate(()=>window.sameEndPilotTest.leave());await host.waitForFunction(()=>!document.querySelector('#start-chat').disabled);
 assert.equal(await host.locator('#entry-export').isDisabled(),true,'Home returns to the private default');

 // Unlocked from the start: sharing on, and listed because the owner also asked for that.
 await host.fill('#entry-room-name','Public by choice');
 await tick(host,'entry-undertaking');
 assert.equal(await host.locator('#entry-public').isDisabled(),false);assert.equal(await host.locator('#entry-public').isChecked(),false);
 assert.equal(await host.locator('#entry-export').isChecked(),true);
 await tick(host,'entry-public');
 await host.evaluate(()=>document.querySelector('#start-chat').click());await started(host);await visibility(host,'Listed · people ask to follow');
 const rooms=await directory(host);assert.equal(rooms.length,1);assert.equal(rooms[0].title,'Public by choice');assert.equal(rooms[0].share,undefined,'a public listing does not grant admission');
 assert.equal(await host.locator('#clip-export-opt-in').isChecked(),true);
 assert.equal(await host.evaluate(()=>document.body.classList.contains('room-private')),false);
 await host.evaluate(()=>document.querySelector('#directory-unlist').click());await visibility(host,'Off the homepage');
 assert.equal((await directory(host)).length,0);
 await tick(host,'cloud-ladder-enabled',false);
 await host.reload();assert.equal(await host.locator('#cloud-ladder-enabled').isChecked(),false,'saved cloud off survives reload');assert.equal(await host.locator('#entry-cloud').isChecked(),false);
 console.log('New-room defaults: private until the undertaking, unlocked from settings or at setup, listing opt-in, cloud off restored.');
} finally {await browser.close();await new Promise(resolve=>control.server.close(resolve))}

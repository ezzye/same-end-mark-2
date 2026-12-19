// Exercise user consent and removal separately from the long playback test.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';
import {freshInvitation} from './fresh-invitation-browser.mjs';
const control=createControlServer({testMode:true,iceServers:[]});
await new Promise((ok,no)=>control.server.once('error',no).listen(0,'127.0.0.1',ok));
const base='http://127.0.0.1:'+control.server.address().port+'/';
const browser=await chromium.launch({...(process.env.PILOT_BROWSER?{executablePath:process.env.PILOT_BROWSER}:{channel:'chrome'}),
 args:['--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns']});
const errors=[];
const mobile={viewport:{width:320,height:660},isMobile:true,hasTouch:true};
async function create(settings={}){
 const context=await browser.newContext(settings);
 context.setDefaultTimeout(20000);
 context.on('page',p=>p.on('pageerror',e=>errors.push(e.name)));
 await context.addInitScript(()=>{
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async href=>{window.copied=href;}}});
 });
 return context.newPage();
}
async function settled(page){
 await page.waitForFunction(()=>document.querySelector('#join')?.disabled===false);
}
async function pairLink(page){
 await page.click('#pair-device');await page.waitForSelector('#pair-qr');
 await page.evaluate(()=>delete window.copied);
 await page.click('#pair-copy');
 await page.waitForFunction(()=>window.copied?.includes('#pair='));
 return page.evaluate(()=>{const res=window.copied;delete window.copied;return res;});
}
async function stale(url){
 const other=await create(mobile);
 await other.goto(url);await other.click('#accept-keep');
 await other.locator('#accept-issue').filter({hasText:/ended|unavailable/}).waitFor();
 assert.equal(await other.locator('#session-panel').isVisible(),false);
 assert.equal(await other.locator('#kept-list .kept-resume').count(),0);
 await other.context().close();
}
async function switchIs(page,checked){
 await page.waitForSelector('#keep-local[aria-checked='+checked+']');
}
let step='create';
try{
 const owner=await create(mobile);
 await owner.goto(base);
 await owner.click('button[data-view-target="entry"]');
 await owner.fill('#entry-room-name','A quiet evening');await owner.click('#start-chat');
 await owner.waitForFunction(()=>document.querySelector('#invite-output')?.value.includes('#go='));
 const invite=await freshInvitation(owner);
 await owner.click('#device-chip');await switchIs(owner,false);
 const full=await owner.locator('#device-panel').evaluate(el=>el.scrollWidth<=el.clientWidth);
 assert.ok(full,'Keep panel is wider than its mobile viewport');
 await owner.click('#keep-local');await switchIs(owner,true);
 await owner.waitForSelector('#keep-state[data-state=online]');
 step='stop and resume membership in a second tab';
 const home=await owner.context().newPage();await home.goto(base);
 await home.waitForSelector('#manage-rooms');
 assert.equal(await home.isVisible('#page-return'),false);
 await home.click('#manage-rooms');await home.waitForSelector('#page-return');
 await home.click('#manage-rooms');
 await home.locator('#kept-list button').filter({hasText:'Stop keeping'}).click();
 await home.waitForSelector('#page-return');
 await switchIs(owner,false);
 await owner.click('#keep-local');await switchIs(owner,true);
 await home.waitForSelector('#kept-list .kept-resume');
 await home.close();
 step='cancel unused codes';
 const cancelled=await pairLink(owner);
 await owner.keyboard.press('Escape');await owner.locator('#pair-sheet').waitFor({state:'hidden'});
 await stale(cancelled);
 step='cancel on the receiving device';
 const available=await pairLink(owner);
 const other=await create(mobile);
 await other.addInitScript(()=>{if(!localStorage.getItem('same-end.temporary-original-clips.v1'))localStorage.setItem('same-end.temporary-original-clips.v1','off');});
 await other.goto(available);
 await other.waitForSelector('#accept-pair[open]');
 assert.equal(other.url(),base);
 await other.click('#accept-close');await other.reload();await settled(other);
 assert.equal(await other.locator('#kept-list .kept-resume').count(),0);
 assert.equal(await other.locator('#session-panel').isVisible(),false);
 step='refuse storage permissions';
 await other.goto(available);await other.waitForSelector('#accept-pair[open]');
 await other.evaluate(()=>{
  const input=document.querySelector('#forwarding');input.checked=false;input.dispatchEvent(new Event('change'));
 });
 let confirmations=0;
 other.once('dialog',d=>{confirmations++;return d.dismiss();});
 await other.click('#accept-keep');assert.equal(confirmations,1);
 assert.equal(await other.isVisible('#accept-keep'),true);
 assert.equal(await other.isChecked('#forwarding'),false);
 assert.equal(await other.evaluate(()=>localStorage.getItem('same-end.temporary-original-clips.v1')),'off');
 step='deliberately enable sharing';
 other.once('dialog',d=>{confirmations++;return d.accept();});
 await other.click('#accept-keep');
 await switchIs(other,true);assert.equal(confirmations,2);
 assert.equal(await other.evaluate(()=>localStorage.getItem('same-end.temporary-original-clips.v1')),'on');
 await owner.waitForSelector('#pair-state[data-state=online]',{timeout:45000});
 assert.equal(await other.isVisible('#pair-device'),false);
 await owner.click('#pair-close');
 await stale(available);
 step='device unpairs itself';
 other.once('dialog',d=>d.accept());
 await other.click('#keep-local');
 await other.waitForSelector('#device-panel',{state:'hidden'});
 await other.reload();await settled(other);
 assert.equal(await other.locator('#kept-list .kept-resume').count(),0);
 await owner.locator('#devices-list button').waitFor({state:'detached',timeout:25000});
 await stale(available);
 await other.context().close();
 step='owner removes a sleeping device';
 const sleeping=await create(mobile);
 const retired=await pairLink(owner);
 await sleeping.goto(retired);await sleeping.click('#accept-keep');
 await owner.waitForSelector('#pair-state[data-state=online]',{timeout:45000});
 await owner.click('#pair-close');
 const parked=await sleeping.context().newPage();
 await sleeping.close();
 await parked.goto(base);await parked.waitForSelector('#kept-list .kept-resume');
 owner.once('dialog',d=>d.accept());
 await owner.locator('#devices-list button').click();
 await owner.locator('#devices-list button').waitFor({state:'detached'});
 await parked.click('#kept-list .kept-resume');
 await parked.locator('#kept-list .kept-resume').waitFor({state:'detached'});
 assert.equal(await parked.isVisible('#session-panel'),false);
 await parked.context().close();await stale(retired);
 step='ordinary guest keeps, restarts and stops';
 const guest=await create(mobile);
 await guest.goto(invite);await guest.click('#device-chip');
 await switchIs(guest,false);assert.equal(await guest.isVisible('#pair-device'),false);
 await guest.click('#keep-local');await switchIs(guest,true);
 await guest.waitForSelector('#keep-state[data-state=online]');
 const fresh=await guest.context().newPage();await guest.close();
 await fresh.goto(base);await fresh.click('#kept-list .kept-resume');
 await fresh.click('#device-chip');await switchIs(fresh,true);
 await fresh.click('#keep-local');await switchIs(fresh,false);
 await fresh.goto(base);await settled(fresh);
 assert.equal(await fresh.locator('#kept-list .kept-resume').count(),0);
 assert.deepEqual(errors,[]);
 console.log('PASS: cross-tab choice, refusal, consent, stale codes, self-unpair, guest restart and stop');
}catch(error){
 console.error('FAIL',step,error.name,String(error.message).split('\n')[0].replace(/https?:\/\/\S+/g,'[URL]'),errors);process.exitCode=1;
}finally{await browser.close();await control.close();}

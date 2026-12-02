// Local release check. A production operator may supply the exact deployed SHA
// to repeat the same visible journey in a temporary, clearly named listing.
import {clickChatPost} from './test-nickname.mjs';
import {freshInvitation} from './fresh-invitation-browser.mjs';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {launchOwnedBrowser} from './owned-browser.mjs';
import {openRoomSettings} from './room-settings-browser-controls.mjs';
import {createControlServer} from '../server.mjs';

const {PILOT_BROWSER:executablePath,PILOT_BROWSER_VERSION:version,PRESENCE_REPORT:output,PRESENCE_LIVE_SHA:sha}=process.env;
assert(output?.startsWith('/') && (!sha || /^[a-f0-9]{40}$/.test(sha)));
// An unlocked room has eight device slots (ADR-127): the owner and seven guests.
const roomSize=Number(process.env.PRESENCE_ROOM_SIZE || '8');
assert(Number.isInteger(roomSize) && roomSize>=2 && roomSize<=8,'Invalid fixture size');
const name='Same End connection check '+randomUUID().slice(0,8);
const receipt={mode:sha?'production':'local',source:sha,browser:version,roomSize,checks:{},started:new Date().toISOString()};
let control,owned,host,board,visibleListing=false,stage='start';
const peers=[];
const people=n=>n===1?'1 person in the room':n+' people in the room';
const waitPeople=(p,n)=>p.waitForFunction(text=>document.querySelector('#room-people')?.textContent===text,people(n),{timeout:40000});
const waitFor=async(p,fn,value)=>p.waitForFunction(fn,value,{timeout:75000});
try {
 let origin='https://www.sameend.com';
 if(!sha){
  control=createControlServer({testMode:true,publicCreation:true,iceServers:[]});
  await new Promise((resolve,reject)=>{control.server.once('error',reject);control.server.listen(0,'127.0.0.1',resolve)});
  origin='http://127.0.0.1:'+control.server.address().port;
 }
 owned=await launchOwnedBrowser({executablePath,version,label:'live-room-presence',autoplayPolicy:'user-gesture-required'});
 const pageFor=async(width)=>{
  const ctx=await owned.browser.newContext({viewport:{width,height:825},serviceWorkers:'block'});
  const page=await ctx.newPage();page.setDefaultTimeout(15000);await page.goto(origin);
  if(sha)assert.equal(await page.locator('meta[name="same-end-source-commit"]').getAttribute('content'),sha);
  return page;
 };
 host=await pageFor(1190);board=await pageFor(390);peers.push(host);
 stage='unlisted host';await host.locator('#host-start-controls .se-setup > summary').click();
 // The owner gives the undertaking, which unlocks eight slots and the listing made from Room settings below.
 await host.locator('#entry-undertaking').check();
 for(const id of ['entry-public','entry-transcript','entry-commentary','entry-captions','entry-score','entry-cloud'])await host.locator('#'+id).uncheck();
 await host.locator('#start-chat').click();await waitPeople(host,1);
 assert.equal(await host.locator('#room-peer-connections').textContent(),'0 peer connections from this device');
 assert(await host.locator('#room-people').isVisible());receipt.checks.hostAlone=true;
 await openRoomSettings(host,'#directory-host');
 const form=host.locator('#directory-listing');
 await form.locator('[name=title]').fill(name);await form.locator('[name=description]').fill('Temporary count verification. Closes after the check.');
 await form.locator('[name=host]').fill('Same End');await form.locator('[name=listed]').check();
 await form.locator('#directory-save').click();visibleListing=true;
 const card=p=>p.locator('#directory-rooms .directory-card').filter({has:p.getByRole('heading',{name,exact:true})});
 const assertDirectory=async n=>{
   await board.locator('#directory-refresh').click();
   await waitFor(board,({name,text})=>[...document.querySelectorAll('#directory-rooms .directory-card')].some(c=>
     c.querySelector('h3')?.textContent===name && c.querySelector('.directory-room-presence')?.textContent.includes(text)),{name,text:people(n)});
 };
 await assertDirectory(1);receipt.checks.directoryAlone=true;
 for(let i=1;i<roomSize;i++){
  stage='join '+(i+1);
  const guest=await pageFor(i===roomSize-1?390:1000);peers.push(guest);
  await guest.goto(await freshInvitation(host));
  await waitPeople(guest,i+1);await waitPeople(host,i+1);
 }
 stage='directory and all peers';await assertDirectory(roomSize);
 await Promise.all(peers.map(p=>waitPeople(p,roomSize)));
 for(const p of peers)await waitFor(p,n=>{
   const direct=document.querySelector('#room-peer-connections')?.textContent??'';
   return direct.startsWith(n+' peer connection') && !document.querySelector('#chat-send')?.disabled;
 },roomSize-1);
 receipt.checks.allBrowserRoomCounts=true;receipt.checks.allBrowserPeerCounts=true;
 receipt.checks.directoryAtPeak=roomSize;
 const last=peers.at(-1);await last.evaluate(()=>scrollTo(0,0));
 const heading=await last.locator('#unified-room-name').boundingBox(), membership=await last.locator('#room-people').boundingBox();
 assert(membership&&heading&&membership.y<825&&Math.abs(membership.y-heading.y)<180);
 receipt.checks.visibleNearRoomHeadingOnPhoneWidth=true;
 for(const [sender,words] of [[last,'A post from the last person to join.'],[host,'A reply from the first person in the room.']]){
  stage=words;await sender.locator('#chat-text').fill(words);await clickChatPost(sender);
  await Promise.all(peers.map(p=>waitFor(p,text=>[...document.querySelectorAll('#room-timeline > li')].some(e=>e.textContent.includes(text)),words)));
 }
 receipt.checks.twoWayChatOnEveryBrowser=true;
 stage='leave';await last.locator('#leave').click();peers.pop();await waitPeople(host,roomSize-1);await assertDirectory(roomSize-1);
 receipt.checks.directoryAndRoomAfterLeave=roomSize-1;
 stage='unlist';await host.locator('#directory-unlist').click();
 await board.locator('#directory-refresh').click();
 await card(board).waitFor({state:'detached',timeout:30000});visibleListing=false;receipt.checks.listingRemoved=true;
} catch(error) {
 receipt.failure={stage,reason:String(error.message).split('\n')[0].replace(/https?:\/\/\S+/g,'[url]').slice(0,180)};
 if(host)receipt.lastHost=await host.locator('#room-presence').textContent({timeout:1500}).catch(()=>null);
} finally {
 if(visibleListing && host)await host.locator('#directory-unlist').click({timeout:4000}).catch(()=>{});
 for(const page of peers.reverse())await page.locator('#leave').click({timeout:2000}).catch(()=>{});
 if(owned)receipt.browserCleanup=(await owned.close()).passed;
 if(control)await control.close();
 receipt.passed=!receipt.failure && receipt.browserCleanup===true;
 await writeFile(output,JSON.stringify(receipt,null,2)+'\n',{mode:0o600});
 console.log(JSON.stringify(receipt));if(!receipt.passed)process.exitCode=1;
}

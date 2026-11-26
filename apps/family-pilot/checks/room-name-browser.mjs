// Room names (ADR-111): a room started from Home carries its owner's name to the
// room heading and to its card on Home, which shows an emblem until it has a photo.
// Run from apps/family-pilot after npm run build:
//   PILOT_BROWSER=/path/to/chrome node checks/room-name-browser.mjs
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';

const executablePath=process.env.PILOT_BROWSER;
assert(executablePath?.startsWith('/'),'Set PILOT_BROWSER to an absolute Chrome path');
const control=createControlServer({testMode:true,maxPeers:2,maxRooms:2,iceServers:[]});
await new Promise((yes,no)=>control.server.once('error',no).listen(0,'127.0.0.1',yes));
const base=`http://127.0.0.1:${control.server.address().port}/`;
const browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox']});
const errors=[];
let failed=false;
try{
 const owner=await (await browser.newContext({viewport:{width:1280,height:900}})).newPage();
 owner.on('pageerror',e=>errors.push('owner: '+e.message));
 await owner.goto(base);
 if(!await owner.locator('#start-chat').isVisible())await owner.getByRole('button',{name:'Start a room',exact:true}).click();
 const name=owner.getByLabel('Room name');
 assert(await name.isVisible(),'the room name is asked for beside the start buttons');
 await name.fill('Spain v England');
 await owner.locator('#entry-public').check();
 await owner.locator('#entry-cover').check();
 await owner.locator('#start-chat').click();
 await owner.waitForFunction(()=>document.querySelector('#unified-room-name')?.textContent==='Spain v England',null,{timeout:30000});
 assert.equal(await owner.locator('#room-rename').isHidden(),true,'a named room does not ask for a name');
 await owner.locator('#room-controls > summary').click();
 await owner.locator('#directory-listing input[name="title"]').waitFor({state:'attached'});
 await owner.waitForFunction(()=>document.querySelector('#directory-listing input[name="title"]')?.value==='Spain v England',null,{timeout:20000});
 const cover=owner.locator('#directory-listing input[name="cover"]');
 if(await cover.count())assert.equal(await cover.isChecked(),true,'a lasting page room may show a picture on Home');
 console.log('ok   the owner sees the name in the heading and in the listing, with the picture setting on');

 const visitor=await (await browser.newContext({viewport:{width:390,height:844}})).newPage();
 visitor.on('pageerror',e=>errors.push('visitor: '+e.message));
 await visitor.goto(base);
 const card=visitor.locator('#directory-rooms .directory-card').filter({hasText:'Spain v England'}).first();
 await card.waitFor({timeout:30000});
 assert.equal(await card.locator('h3').innerText(),'Spain v England');
 assert.equal(await card.locator('.directory-room-emblem').innerText(),'⚽');
 assert.equal(await card.locator('.directory-room-visual').getAttribute('data-emblem'),'match');
 assert.equal(await card.locator('.directory-room-mark').isHidden(),true,'the emblem replaces the generic mark');
 assert.equal(await visitor.locator('#directory-rooms').getByText(/^Room · /).count(),0,'no room on Home is named by its date');
 const invite=await owner.locator('#invite-output').inputValue();
 const invited=await (await browser.newContext()).newPage();
 invited.on('pageerror',e=>errors.push('invited: '+e.message));
 await invited.goto(new URL(invite,base).href);
 await invited.waitForFunction(()=>document.querySelector('#unified-room-name')?.textContent==='Spain v England',null,{timeout:30000});
 await visitor.screenshot({path:process.env.ROOM_NAME_SHOT??'/tmp/room-name-home.png'});await card.scrollIntoViewIfNeeded();await card.screenshot({path:'/tmp/room-name-card.png'});
 console.log('ok   a visitor sees the room’s name and an emblem for what it is on Home');
 assert.deepEqual(errors,[]);
}catch(error){failed=true;console.log('FAIL '+(error?.message??error).split('\n')[0].slice(0,400));if(errors.length)console.log(errors.join('\n'));}
finally{await browser.close();control.server.close();control.close?.();}
console.log(failed?'FAIL: room names':'PASS: rooms are named when made and show what they are for');
process.exit(failed?1:0);

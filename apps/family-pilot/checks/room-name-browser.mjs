// Room names (ADR-111): a room started from Home carries its owner's name to the
// room heading and to its card on Home, which shows an emblem until it has a photo.
// Run from apps/family-pilot after npm run build:
//   PILOT_BROWSER=/path/to/chrome node checks/room-name-browser.mjs
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';

const executablePath=process.env.PILOT_BROWSER;
assert(executablePath?.startsWith('/'),'Set PILOT_BROWSER to an absolute Chrome path');
const control=createControlServer({testMode:true,maxPeers:2,maxRooms:2,iceServers:[]});
await new Promise((yes,no)=>control.server.once('error',no).listen(0,'127.0.0.1',yes));
const base=`http://127.0.0.1:${control.server.address().port}/`;
const browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox']});
const errors=[];
let failed=false,stage='owner creation';
async function waitForListing(predicate){
 const deadline=Date.now()+20000;
 do{
  const response=await fetch(new URL('/api/directory?includeAway=1',base));
  assert(response.ok);
  const room=(await response.json()).rooms.find(room=>room.title==='Spain v England');
  if(room&&predicate(room))return room;
  await new Promise(resolve=>setTimeout(resolve,250));
 }while(Date.now()<deadline);
 throw Error('The directory did not publish the expected room state');
}
try{
 const owner=await (await browser.newContext({viewport:{width:1280,height:900}})).newPage();
 owner.on('pageerror',e=>errors.push('owner: '+e.message));
 await owner.goto(base);
 if(!await owner.locator('#start-chat').isVisible())await owner.getByRole('button',{name:'Start a room',exact:true}).click();
 const name=owner.getByLabel('Room name');
 assert(await name.isVisible(),'the room name is asked for beside the start buttons');
 await name.fill('Spain v England');
 await owner.locator('.se-setup summary').click();
 await owner.locator('#entry-undertaking').check();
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

 stage='advertised title';
 await waitForListing(()=>true);
 const visitor=await (await browser.newContext({viewport:{width:390,height:844}})).newPage();
 visitor.on('pageerror',e=>errors.push('visitor: '+e.message));
 await visitor.goto(base);
 await visitor.locator('header [data-view-target="board"]').click();
 const card=visitor.locator('#directory-rooms .directory-card').filter({hasText:'Spain v England'}).first();
 await card.waitFor({timeout:30000});
 assert.equal(await card.locator('h3').innerText(),'Spain v England');
 assert.equal(await card.locator('.directory-room-emblem').innerText(),'⚽');
 assert.equal(await card.locator('.directory-room-visual').getAttribute('data-emblem'),'match');
 assert.equal(await card.locator('.directory-room-mark').isHidden(),true,'the emblem replaces the generic mark');
 assert.equal(await visitor.locator('#directory-rooms').getByText(/^Room · /).count(),0,'no room on Home is named by its date');
 stage='admitted guest title';
 const invite=await owner.locator('#invite-output').inputValue();
 const invited=await (await browser.newContext()).newPage();
 invited.on('pageerror',e=>errors.push('invited: '+e.message));
 await invited.goto(new URL(invite,base).href);
 await invited.waitForFunction(()=>document.querySelector('#unified-room-name')?.textContent==='Spain v England',null,{timeout:30000});
 // This test hook calls the normal signed programme-photo publisher.
 // The full photo stays in the room and only its small opted-in cover leaves it.
 stage='signed programme thumbnail';
 const browserThumbnail=visitor.waitForResponse(response=>
  new URL(response.url()).pathname==='/api/directory-cover'&&response.ok(),{timeout:25000}
 ).catch(()=>null);
 await owner.waitForFunction(()=>typeof window.sameEndPilotTest?.publishFixtureProgrammeStill==='function');
 await owner.evaluate(async ()=>{
  const canvas=document.createElement('canvas');
  canvas.width=640;
  canvas.height=360;
  const image=canvas.getContext('2d');
  image.fillStyle='#25464b';
  image.fillRect(0,0,640,360);
  image.fillStyle='#eb8d5f';
  image.fillRect(144,72,352,216);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.88));
  await window.sameEndPilotTest.publishFixtureProgrammeStill({
   bytes:new Uint8Array(await blob.arrayBuffer()),width:640,height:360,
   capturedAtMs:Date.now(),caption:'A generated field for the room cover check.',
  });
 });
 const published=await waitForListing(room=>!!room.coverRevision);
 const coverURL=new URL('/api/directory-cover',base);
 coverURL.search=new URLSearchParams({roomId:published.roomId,revision:published.coverRevision});
 const response=await fetch(coverURL);
 assert(response.ok,'the opted-in room must serve the advertised revision');
 assert.equal(response.headers.get('content-type'),'image/jpeg');
 const advertisedHash=createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex');
 await visitor.reload();
 await visitor.locator('header [data-view-target="board"]').click();
 const coverImage=card.locator('.directory-room-visual img');
 await coverImage.waitFor();
 await coverImage.evaluate(image=>image.decode());
 const photo=await coverImage.evaluate(image=>({width:image.naturalWidth,height:image.naturalHeight}));
 assert(photo.width===320&&photo.height===180,'the cover must be smaller than the programme photo');
 const delivered=await browserThumbnail;
 assert(delivered,'the browser must request the advertised directory thumbnail');
 const deliveredURL=new URL(delivered.url());
 assert.equal(deliveredURL.searchParams.get('revision'),published.coverRevision);
 assert.equal(createHash('sha256').update(await delivered.body()).digest('hex'),advertisedHash,
  'the exact advertised thumbnail must reach the browser');
 await coverImage.scrollIntoViewIfNeeded();
 assert(await card.locator('.directory-room-emblem').evaluate(emblem=>{
  const box=emblem.getBoundingClientRect();
  const visible=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);
  return visible===emblem.parentElement.querySelector('img');
 }),'the recent still must cover the emblem where the visitor sees it');
 console.log('ok   a signed programme photo replaces the emblem with a smaller opted-in cover');
 await visitor.screenshot({path:process.env.ROOM_NAME_SHOT??'/tmp/room-name-home.png'});await card.scrollIntoViewIfNeeded();await card.screenshot({path:'/tmp/room-name-card.png'});
 console.log('ok   a visitor sees the room’s name and an emblem for what it is on Home');
 assert.deepEqual(errors,[]);
}catch(error){failed=true;console.log('FAIL '+stage+': '+(error?.message??error).split('\n')[0].slice(0,400));if(errors.length)console.log(errors.join('\n'));}
finally{await browser.close();control.server.close();control.close?.();}
console.log(failed?'FAIL: room names':'PASS: rooms are named when made and show what they are for');
process.exit(failed?1:0);

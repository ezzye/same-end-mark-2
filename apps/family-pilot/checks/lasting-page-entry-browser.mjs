import {clickChatPost} from './test-nickname.mjs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';
const listed=process.argv.includes('--listed');
const service=createControlServer({testMode:true,iceServers:[]});
await new Promise((ok,no)=>service.server.once('error',no).listen(0,'127.0.0.1',ok));
const base='http://127.0.0.1:'+service.server.address().port;
let browser;
try{
  browser=await chromium.launch({channel:'chrome',headless:true});
  const newContext=async()=>{const context=await browser.newContext();await context.route(request=>!request.href.startsWith(base+'/'),r=>r.abort());return context;};
  const owner=await newContext(),first=await owner.newPage();
  first.setDefaultTimeout(12000);
  await first.goto(base);
  await first.locator('button[data-view-target=entry]').first().click();
  await first.locator('#lasting-pages summary').click();
  await first.fill('#page-name','Our evenings');
  assert.equal(await first.locator('#page-list-public').isDisabled(),true);
  if(listed){
    await first.check('#page-undertaking');
    await first.check('#page-list-public');
  }
  await first.click('#page-create');
  const accessReady=(isListed)=>document.querySelector('#invite-output')?.value.includes('#go=')&&document.body.classList.contains('room-private')!==isListed;
  await first.waitForFunction(accessReady,listed);
  const invitation=await first.inputValue('#invite-output'), id=new URL(invitation).hash.slice(4).split('.')[0];
  assert.ok(id);
  if(listed)await first.waitForFunction(async roomId=>(await (await fetch('/api/directory?includeAway=1')).json()).rooms.some(r=>r.roomId===roomId&&r.share&&r.title==='Our evenings'),id);
  else assert.equal((await (await first.request.get(base+'/api/directory?includeAway=1')).json()).rooms.some(r=>r.roomId===id),false);
  await first.close();
  const second=await owner.newPage();await second.goto(base);
  await second.locator('button[data-view-target=entry]').first().click();
  await second.locator('#page-return-controls').waitFor();
  await second.waitForFunction(()=>document.querySelector('#saved-pages')?.selectedOptions[0]?.text==='Our evenings');
  await second.click('#page-return');
  await second.waitForFunction(accessReady,listed);
  assert.equal(await second.inputValue('#invite-output'),invitation);
  const holder=await newContext(),peer=await holder.newPage();
  await peer.goto(invitation);
  await peer.waitForFunction(()=>window.sameEndPilotTest?.snapshot().role==='viewer'&&window.sameEndPilotTest?.snapshot().peers===1);
  await owner.close();
  await peer.waitForFunction(()=>window.sameEndPilotTest?.snapshot().peers===0);
  const visitor=await newContext(),guest=await visitor.newPage();
  if(listed){
    const directory=await (await fetch(base+'/api/directory?includeAway=1')).json();
    const card=directory.rooms.find(room=>room.roomId===id);
    assert.ok(card?.share);assert.notEqual(card.share,new URL(invitation).hash.slice(4).split('.')[1]);
    await guest.goto(base+'/?publicRoom='+encodeURIComponent(id));
  }else await guest.goto(invitation);
  await guest.waitForFunction(()=>document.querySelector('#chat-status')?.textContent?.includes('1 chat connection ready'));
  await peer.waitForFunction(()=>document.querySelector('#chat-status')?.textContent?.includes('1 chat connection ready'));
  await guest.fill('#chat-name','Visitor');
  await guest.fill('#chat-text','Anyone here for the evening?');
  await clickChatPost(guest);
  await peer.getByText('Anyone here for the evening?',{exact:true}).first().waitFor();
  console.log('PASS Chrome Home owner create/return and viewer-to-viewer chat after owner departure via '+(listed?'opted-in public directory card':'private invitation')+'.');
}finally{await browser?.close();await service.close();}

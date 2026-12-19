import {freshInvitation} from './fresh-invitation-browser.mjs';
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
  const id=new URL(await first.inputValue('#invite-output')).hash.slice(4).split('.')[0];
  assert.ok(id);
  if(listed)await first.waitForFunction(async roomId=>(await (await fetch('/api/directory?includeAway=1')).json()).rooms.some(r=>r.roomId===roomId&&r.title==='Our evenings'),id);
  else assert.equal((await (await first.request.get(base+'/api/directory?includeAway=1')).json()).rooms.some(r=>r.roomId===id),false);
  await first.close();
  const second=await owner.newPage();await second.goto(base);
  await second.locator('button[data-view-target=entry]').first().click();
  await second.locator('#page-return-controls').waitFor();
  await second.waitForFunction(()=>document.querySelector('#saved-pages')?.selectedOptions[0]?.text==='Our evenings');
  await second.click('#page-return');
  await second.waitForFunction(accessReady,listed);
  // Returning opens the same page. A host now makes a separate link for each browser (ADR-142).
  assert.equal(new URL(await second.inputValue('#invite-output')).hash.slice(4).split('.')[0],id);
  const invitation=await freshInvitation(second);
  const next=await freshInvitation(second);
  assert.ok(next!==invitation);
  const holder=await newContext(),peer=await holder.newPage();
  if(!listed){
    // A campaign tag cannot make a private #go link eligible for the sample or bypass its query check.
    const tagged=new URL(invitation);tagged.search='?fbclid=fixture';
    await peer.goto(tagged.href);
    await peer.waitForSelector('body.invite-failed');
    assert(await peer.locator('#sample-card').evaluate(card=>card.hidden));
    assert.ok(peer.url()===tagged.href);
    assert.notEqual(await peer.evaluate(()=>window.sameEndPilotTest?.snapshot().role),'viewer');
  }
  await peer.goto(invitation);
  await peer.waitForFunction(()=>window.sameEndPilotTest?.snapshot().role==='viewer'&&window.sameEndPilotTest?.snapshot().peers===1);
  const visitor=await newContext(),guest=await visitor.newPage();
  if(listed){
    const directory=await (await fetch(base+'/api/directory?includeAway=1')).json();
    const card=directory.rooms.find(room=>room.roomId===id);
    assert.equal(card?.title,'Our evenings');
    assert(!Object.hasOwn(card,'share'));
    for(const link of [invitation,next])assert(!JSON.stringify(directory).includes(new URL(link).hash.slice(4).split('.')[1]));
    await guest.goto(base+'/?publicRoom='+encodeURIComponent(id));
    await guest.waitForSelector('.directory-room-card .directory-join');
    assert.equal(await guest.innerText('.directory-room-card h3'),'Our evenings');
    assert(!await guest.isVisible('#sample-open'));
    assert(!await guest.isVisible('#leave'));
  }
  await owner.close();
  await peer.waitForFunction(()=>window.sameEndPilotTest?.snapshot().peers===0);
  await guest.goto(next);
  await guest.waitForFunction(()=>document.querySelector('#chat-status')?.textContent?.includes('1 chat connection ready'));
  await peer.waitForFunction(()=>document.querySelector('#chat-status')?.textContent?.includes('1 chat connection ready'));
  await guest.fill('#chat-name','Visitor');
  await guest.fill('#chat-text','Anyone here for the evening?');
  await clickChatPost(guest);
  await peer.getByText('Anyone here for the evening?',{exact:true}).first().waitFor();
  console.log('PASS Chrome Home owner create/return and viewer-to-viewer chat after owner departure via separate invitations for a '+(listed?'listed page with public entry controls':'private page')+'.');
}finally{await browser?.close();await service.close();}

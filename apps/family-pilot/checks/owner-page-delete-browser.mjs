// Only the two rooms named and created by this run can be deleted. Both use a fresh owner profile.
import {clickChatPost} from './test-nickname.mjs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';

const published = process.argv.includes('--published');
const service = published ? null : createControlServer({testMode:true,iceServers:[]});
let browser;
const checked = [];
try {
  if (service) await new Promise((resolve,reject)=>service.server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const origin = service ? 'http://127.0.0.1:'+service.server.address().port : 'https://www.sameend.com';
  const run = randomUUID().slice(0,10);
  const owned = new Map();
  const allowed = new Set([origin]);
  if (published) {
    const manifest = await (await fetch(origin+'/manifest.json',{cache:'no-store'})).json();
    assert.equal(manifest.sourceCommit,process.env.EXPECTED_SOURCE_COMMIT,'Public client must be the qualified release');
    allowed.add(new URL(manifest.controlOrigin).origin);
  }
  browser = await chromium.launch({...(process.env.PILOT_BROWSER ? {executablePath:process.env.PILOT_BROWSER} : {channel:'chrome'}),headless:true});
  const makeContext = async ()=>{
    const context = await browser.newContext({serviceWorkers:'block'});
    await context.route(/^https?:/,route=>allowed.has(new URL(route.request().url()).origin)?route.continue():route.abort());
    return context;
  };
  const owner = await makeContext(), reader = await makeContext();
  const home = async context=>{
    const page = await context.newPage();
    await page.goto(origin);
    if (published) assert.equal(await page.locator('meta[name="same-end-source-commit"]').getAttribute('content'),process.env.EXPECTED_SOURCE_COMMIT);
    await page.locator('button[data-view-target="entry"]').first().click();
    return page;
  };
  async function create(suffix) {
    const name='Release check '+run+' '+suffix, page=await home(owner);
    await page.locator('#lasting-pages summary').click();
    await page.fill('#page-name',name);
    await page.locator('#page-list-public').uncheck();
    await page.click('#page-create');
    await page.waitForFunction(()=>document.querySelector('#invite-output')?.value.includes('#go='));
    const invitation=await page.locator('#invite-output').inputValue();
    const url=new URL(invitation), match=/^#go=([\w-]{22})\.([\w-]{43})$/.exec(url.hash);
    assert.equal(url.origin,origin);
    assert.ok(match,'Expected a compact private room invitation');
    await page.fill('#chat-text','A saved note for '+suffix);
    await clickChatPost(page);
    await page.locator('#room-timeline > li:visible').getByText('A saved note for '+suffix,{exact:true}).first().waitFor();
    owned.set(match[1],name);
    return {id:match[1],name,invitation,page,word:'A saved note for '+suffix};
  }
  async function remove(page,room,confirm) {
    assert.equal(owned.get(room.id),room.name);
    await page.selectOption('#saved-pages',room.id);
    assert.equal(await page.locator('#saved-pages option:checked').textContent(),room.name);
    const dialog=page.waitForEvent('dialog').then(async d=>{
      const matches=d.type()==='confirm'&&d.message().includes(room.name);
      if(!matches||!confirm)await d.dismiss();else await d.accept();
      assert.ok(matches,'The confirmation names exactly the selected fixture room');
    });
    await Promise.all([dialog,page.click('#page-delete')]);
  }
  const first=await create('first'), guest=await reader.newPage();
  await guest.goto(first.invitation);
  await guest.locator('#room-timeline > li:visible').getByText(first.word,{exact:true}).first().waitFor();
  checked.push('A clean guest opened the compact link and read the owner’s post.');
  await first.page.close();
  const sibling=await create('sibling');
  await sibling.page.close();
  const management=await home(owner);
  if (published) assert.equal(await management.locator('#page-list-public').isChecked(),false);
  await remove(management,first,false);
  assert.equal(await management.locator('#saved-pages option').count(),2);
  checked.push('Cancel kept both rooms.');
  // A lost acknowledgement must leave the local key available for a second, idempotent request.
  if(!published){
    const lost=Promise.withResolvers();
    await management.route('**/api/page',async route=>{
      const data=route.request().postDataJSON();
      if(data.action!=='delete'||data.roomId!==first.id){await route.continue();return;}
      const response=await route.fetch();
      await route.abort('connectionreset'); lost.resolve(response.status());
    });
    await remove(management,first,true);
    const timeout = setTimeout(()=>lost.reject(new Error('No delete acknowledgement within 30 seconds')),30_000);
    const status = await lost.promise.finally(()=>clearTimeout(timeout));
    assert.equal(status,200,'Coordinator deleted the targeted room before the lost acknowledgement');
    await management.unroute('**/api/page');
    await management.reload();
    await management.locator('button[data-view-target="entry"]').first().click();
    await management.waitForFunction(()=>document.querySelector('#saved-pages')?.options.length===2);
    checked.push('Local ownership survived a lost delete acknowledgement.');
  }
  await remove(management,first,true);
  await management.waitForFunction(id=>![...document.querySelectorAll('#saved-pages option')].some(o=>o.value===id),first.id);
  assert.equal(await management.locator('#saved-pages option').count(),1);
  const visitor=await reader.newPage();
  const denial=visitor.waitForResponse(r=>r.url().endsWith('/api/page')&&r.request().postDataJSON()?.roomId===first.id&&[403,404,410].includes(r.status()));
  await visitor.goto(first.invitation);
  await denial;
  await visitor.waitForFunction(()=>!document.body.classList.contains('room-story'));
  await visitor.getByText('This room has been deleted.',{exact:true}).first().waitFor();
  await guest.getByText('This room has been deleted.',{exact:true}).first().waitFor({timeout:55_000});
  checked.push('A fresh guest and an already connected guest both reached the deleted-room notice.');
  await management.selectOption('#saved-pages',sibling.id);
  await management.click('#page-return');
  await management.waitForFunction(()=>document.querySelector('#invite-output')?.value.includes('#go='));
  // Returning to an owned room issues a new single-use invitation. Check
  // the original unused invitation by actually opening it in a clean profile.
  const next=new URL(await management.inputValue('#invite-output'));
  assert.equal(next.origin,origin);
  assert.ok(next.hash.startsWith('#go='+sibling.id+'.'),'Returned to the sibling room');
  const siblingReader=await makeContext(),arrival=await siblingReader.newPage();
  await arrival.goto(sibling.invitation);
  await arrival.locator('#room-timeline > li:visible').getByText(sibling.word,{exact:true}).first().waitFor();
  await siblingReader.close();
  await management.locator('#room-timeline > li:visible').getByText(sibling.word,{exact:true}).first().waitFor();
  checked.push('Sibling room, invitation and post survived.');
  await management.close();
  const cleanup=await home(owner);
  await remove(cleanup,sibling,true);
  await cleanup.waitForFunction(()=>document.querySelector('#saved-pages')?.options.length===0);
  checked.push('Both synthetic rooms were cleared.');
  console.log(JSON.stringify({passed:true,published,checked}));
} finally {
  await browser?.close();
  await service?.close();
}

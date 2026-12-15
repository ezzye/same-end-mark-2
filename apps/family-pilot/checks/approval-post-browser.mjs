// Owner and member share the text they actually posted. The public check uses an unlisted synthetic room.
import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';
import {freshInvitation} from './fresh-invitation-browser.mjs';
import {chooseTestNickname,clickChatPost} from './test-nickname.mjs';

const output = process.env.ENTRY_REPORT;
const source = process.env.EXPECTED_RELEASE;
assert(output?.startsWith('/'));
assert(!source || /^[a-f0-9]{40}$/.test(source));
const report = {mode:source ? 'production' : 'local', checks:{}, passed:false};
const name = 'Room entry check ' + randomUUID().slice(0,8);
const title = page => page.locator('#session-panel');
const inRoom = page => page.waitForFunction(() => document.body.dataset.view === 'room' && !document.querySelector('#chat-send')?.disabled);
const peers = [];
let server, browser, host, hostContext, ownerProfile, roomId, created = false, stage = 'setup';
let base = 'https://www.sameend.com', asset;
async function visit(href, existingContext) {
  assert.equal(new URL(href).origin, base);
  const context = existingContext ?? await browser.newContext({serviceWorkers:'block'});
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  peers.push(page);
  const response = asset && page.waitForResponse(r => r.url() === base + asset.path && r.ok());
  await page.goto(href);
  if (response) assert.equal(createHash('sha256').update(await (await response).body()).digest('hex'), asset.sha256);
  return page;
}
async function sharePost(page, text) {
  const who = page === host ? 'owner' : 'member';
  stage = who + ' composes a post';
  await chooseTestNickname(page);
  await page.locator('#chat-text').fill(text);
  stage = who + ' sends the post';
  await page.locator('#chat-send').click();
  const row = page.locator('#room-timeline li').filter({has:page.getByText(text,{exact:true})}).first();
  stage = who + ' reads their posted text';
  await row.waitFor({state:'visible'});
  stage = who + ' opens Share on the post';
  await row.getByRole('button',{name:'Share',exact:true}).click();
  const dialog = page.locator('dialog.selected-share[open]');
  const caption = dialog.locator('[data-share-caption]');
  await caption.waitFor({state:'visible'});
  const link = (await caption.innerText()).match(/https?:\/\/\S+/)?.[0];
  assert(link && new URL(link).origin === base);
  await dialog.getByRole('button',{name:'Close',exact:true}).click();
  return link;
}
try {
  if (source) {
    const manifest = await (await fetch(base + '/manifest.json')).json();
    assert.equal(source, manifest.sourceCommit);
    asset = manifest.assets.find(item => item.path === manifest.appPath);
    assert(asset?.sha256);
    const cfg = await (await fetch(manifest.controlOrigin + '/api/config')).json();
    assert.equal(cfg.approvalEntry, 1);
    report.source = source;
  } else {
    server = createControlServer({testMode:true,iceServers:[]});
    await new Promise((ok,no) => server.server.once('error',no).listen(0,'127.0.0.1',ok));
    base = 'http://127.0.0.1:' + server.server.address().port;
  }
  browser = await chromium.launch({executablePath:process.env.PILOT_BROWSER || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
  if (source) {
    ownerProfile = await mkdtemp(join(tmpdir(),'same-end-approval-qa-'));
    hostContext = await chromium.launchPersistentContext(ownerProfile,{executablePath:process.env.PILOT_BROWSER || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',serviceWorkers:'block'});
  }
  host = await visit(base, hostContext);
  const settings = host.getByText('Hosting settings',{exact:true});
  if (await settings.isVisible()) await settings.click();
  await host.locator('#entry-room-name').fill(name);
  await host.locator('#entry-undertaking').check();
  assert.equal(await host.locator('#entry-public').isChecked(),false);
  for (const id of ['entry-transcript','entry-commentary','entry-captions','entry-score','entry-cloud']) await host.locator('#'+id).uncheck();
  await host.locator('#start-chat').click();
  created = true;
  await inRoom(host);
  const initial = await freshInvitation(host);
  const fragment = new URLSearchParams(new URL(initial).hash.slice(1));
  roomId = fragment.get('go')?.split('.')[0];
  const member = await visit(initial);
  await inRoom(member);
  stage = 'owner and invited member connect';
  await Promise.all([host,member].map(page => page.waitForFunction(() => /[1-9]\d* chat connection/.test(document.querySelector('#chat-status')?.textContent || ''))));
  stage = 'owner post invitation';
  const invitation = await sharePost(host, 'Generated post from the room owner.');
  const recipient = await visit(invitation);
  await inRoom(recipient);
  assert.equal(await recipient.locator('#room-timeline [aria-current="true"][data-shared-post]').count(),0);
  const duplicate = await visit(invitation);
  await duplicate.getByText(/This invitation has been used/i).filter({visible:true}).first().waitFor();
  assert.equal(await title(duplicate).isVisible(),false);
  await recipient.reload();
  await inRoom(recipient);
  report.checks.ownerPostAdmitsOneBrowserToRoomAndReturns = true;

  stage = 'member post approval';
  stage = 'prepare the member post';
  const referral = await sharePost(member,'Generated post from an invited member.');
  const visitor = await visit(referral);
  stage = 'find Ask to follow on the member link';
  const card = visitor.locator('#directory-rooms .directory-room-card').filter({has:visitor.getByRole('heading',{name,exact:true})});
  await card.getByRole('button',{name:'Ask to follow',exact:true}).click();
  stage = 'send sealed request';
  await card.getByLabel('Your nickname').fill('Test reader');
  await card.getByRole('button',{name:'Send to the host',exact:true}).click();
  await visitor.getByText('Waiting for the host.',{exact:true}).first().waitFor();
  assert.equal(await title(visitor).isVisible(),false);
  stage = 'owner receives and accepts the follow';
  await host.locator('#room-join-requests').click();
  const person = host.locator('#directory-requests article.join-request').filter({has:host.getByRole('heading',{name:'Test reader',exact:true})});
  await person.getByText('Wants to follow you',{exact:true}).waitFor();
  await person.getByRole('button',{name:'Accept',exact:true}).click();
  await person.getByText('Let in',{exact:true}).waitFor();
  stage = 'approved visitor enters and chats';
  const enter = visitor.locator('#directory-pending').getByRole('button',{name:'Join room',exact:true});
  await Promise.race([enter.waitFor(),inRoom(visitor)]);
  if(await enter.isVisible()) await enter.click();
  await inRoom(visitor);
  await visitor.locator('#chat-text').fill('Generated message from the accepted follower.');
  await clickChatPost(visitor);
  await member.locator('#room-timeline').getByText('Generated message from the accepted follower.',{exact:true}).first().waitFor();
  report.checks.memberPostNeedsAcceptedFollowAndEnablesPeerChat = true;
  assert.equal(await recipient.locator('#people-following-list li').count(),0,'An owner post has no automatic follow');
  report.checks.postDoesNotCreateFollower = true;
} catch(error) {
  if(!source) report.localState = await Promise.all(peers.map(page => page.evaluate(() => ({
    view:document.body.dataset.view,
    chat:document.querySelector('#chat-status')?.textContent,
    people:document.querySelector('#room-people')?.textContent,
    sendEnabled:!document.querySelector('#chat-send')?.disabled,
    messageCount:document.querySelectorAll('#room-timeline li').length,
    privateRoom:document.body.classList.contains('room-private'),
    share:[...document.querySelectorAll('#room-timeline button')].filter(button=>button.textContent?.trim()==='Share').map(button=>({
      action:button.dataset.action,label:button.getAttribute('aria-label'),hidden:button.hidden,disabled:button.disabled,
      width:button.getBoundingClientRect().width,display:getComputedStyle(button).display,
      row:button.closest('li')?.dataset.entryType
    })),
    tuneIn:document.querySelector('#tune-in')?.dataset.state,
    cards:[...document.querySelectorAll('#directory-rooms .directory-room-card')].map(c => ({title:c.querySelector('h3')?.textContent,buttons:[...c.querySelectorAll('button')].map(b=>b.textContent)})),
    status:document.querySelector('#directory-status')?.textContent
  })).catch(()=>({closed:true}))));
  report.failure = {stage,message:String(error.message).split('\n')[0].replace(/https?:\/\/\S+/g,'[URL]').replace(/[\w-]{22,}/g,'[value]').slice(0,180)};
  if(!source)report.failure.detail=String(error.message).replace(/\u001b\[[\d;]*m/g,'').split('\n').slice(1,13).join(' ').replace(/https?:\/\/\S+/g,'[URL]').replace(/[\w-]{22,}/g,'[value]').slice(0,850);
} finally {
  for(const page of peers.toReversed()) {
    const leave = page.locator('#leave');
    if(await leave.isVisible().catch(()=>false)) await leave.click({timeout:2500}).catch(()=>{});
  }
  if(created && host && source) {
    try {
      await host.goto(base);
      await host.locator('button[data-view-target="entry"]').first().click();
      const option = host.locator('#saved-pages option').filter({hasText:name});
      await option.waitFor({state:'attached'});
      assert.equal(await option.count(),1);
      const savedId = await option.getAttribute('value');
      if (roomId) assert.equal(savedId,roomId);
      await host.selectOption('#saved-pages',savedId);
      const confirmed = host.waitForEvent('dialog').then(async d => {
        if(d.type()==='confirm' && d.message().includes(name)) await d.accept();
        else {await d.dismiss();throw Error('Unexpected delete confirmation');}
      });
      await Promise.all([confirmed,host.locator('#page-delete').click()]);
      await option.waitFor({state:'detached'});
      report.syntheticPageRemoved = true;
    } catch {report.syntheticPageRemoved = false;}
  }
  await hostContext?.close();
  if(ownerProfile) {
    if(report.syntheticPageRemoved === false) report.cleanupProfile = ownerProfile;
    else await rm(ownerProfile,{recursive:true,force:true});
  }
  await browser?.close();
  if(server) await server.close();
  report.passed = !report.failure && report.syntheticPageRemoved !== false;
  await writeFile(output,JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'});
  console.log(JSON.stringify(report));
  if(!report.passed) process.exitCode=1;
}

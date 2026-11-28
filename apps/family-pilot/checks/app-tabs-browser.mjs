// Run after npm run build. One Chrome, a host and a guest in separate contexts, synthetic text only.
// APP_TABS_SCREENSHOTS=/absolute/dir node checks/app-tabs-browser.mjs
import assert from 'node:assert/strict';
import {isAbsolute,join} from 'node:path';
import {chromium, webkit, firefox} from 'playwright';
import {createControlServer} from '../server.mjs';

const screenshots = process.env.APP_TABS_SCREENSHOTS;
assert.ok(!screenshots || isAbsolute(screenshots),'Screenshot directory must be an absolute path');
const engine = process.env.APP_TABS_ENGINE || 'chromium';
const browserType = {chromium, webkit, firefox}[engine];
assert.ok(browserType,'Choose chromium, webkit or firefox');
const launch = {headless:true,...(engine === 'chromium' ?
  (process.env.PILOT_BROWSER ? {executablePath:process.env.PILOT_BROWSER} : {channel:'chrome'}) : {})};
const service = createControlServer({testMode:true,iceServers:[]});
const report = {engine,passed:false,checked:[]};
const wait = {timeout:25_000};
let browser, stage = 'start';

const marked = page => page.locator('#se-tabs [aria-current=page]').evaluateAll(tabs => tabs.map(tab => tab.dataset.tab));
const tab = (page,name) => page.locator(`#se-tabs [data-tab=${name}]`);
const shot = async (page,name) => { if (screenshots) await page.screenshot({path:join(screenshots,name+'.png')}); };
async function barIsUsable(page) {
  const box = await page.locator('#se-tabs .se-tabs-row').boundingBox();
  const size = page.viewportSize();
  assert.ok(box && box.x >= 0 && box.x + box.width <= size.width && box.y + box.height <= size.height,'The tab bar is inside the viewport');
  for (const name of ['home','room','people']) {
    const button = await tab(page,name).boundingBox();
    assert.ok(button.height >= 44 && button.width >= 44,name+' is a 44px target');
  }
}

function controlsClearTheBar(page) {
  return page.evaluate(() => {
    const nav = document.querySelector('#se-tabs .se-tabs-row');
    const playing = document.querySelector('.grid-playing');
    const notice = document.getElementById('message');
    if (!nav || !playing || !notice) return false;
    const wasHidden = playing.hidden;
    const hadNotice = notice.classList.contains('hidden');
    const oldText = notice.textContent;
    playing.hidden = false;
    notice.classList.remove('hidden');
    notice.textContent = 'Connection notice';
    const bar = nav.getBoundingClientRect();
    const player = playing.getBoundingClientRect();
    const note = notice.getBoundingClientRect();
    const hit = document.elementFromPoint(player.left + player.width / 2, player.top + player.height / 2);
    const fits = player.width > 0 && note.width > 0 && player.bottom <= bar.top && note.bottom <= bar.top;
    playing.hidden = wasHidden;
    notice.classList.toggle('hidden', hadNotice);
    notice.textContent = oldText;
    return fits && playing.contains(hit);
  });
}

try {
  await new Promise((resolve,reject) => service.server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const origin = 'http://127.0.0.1:'+service.server.address().port;
  browser = await browserType.launch({...launch,timeout:20_000});
  const open = async () => {
    const context = await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844}});
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    await page.route(/^https?:/,route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.goto(origin);
    return page;
  };

  stage = 'outside a room';
  const host = await open();
  await host.locator('#se-tabs').waitFor();
  await barIsUsable(host);
  await tab(host,'home').click();
  await host.waitForFunction(() => document.body.dataset.view === 'board');
  assert.deepEqual(await marked(host),['home']);
  await shot(host,'phone-1-home');
  await tab(host,'people').click();
  await host.getByText('Join or start a room to see who is here.',{exact:true}).waitFor();
  assert.deepEqual(await marked(host),['people']);
  assert.ok(await host.locator('#people-requests').isHidden());
  await barIsUsable(host);
  await tab(host,'room').click();
  await host.locator('#people-dialog').waitFor({state:'hidden'});
  await host.waitForFunction(() => document.body.dataset.view === 'entry');
  assert.deepEqual(await marked(host),['room']);
  report.checked.push('Outside a room: Home lists rooms, Room is where one is started, People says nobody is here.');

  stage = 'the host in their room';
  await host.locator('#entry-room-name').fill('Tab check');
  await host.locator('#start-chat').click();
  await host.waitForFunction(() => /[#&](go|room)=/.test(document.querySelector('#invite-output')?.value || ''),null,wait);
  const invitation = await host.locator('#invite-output').inputValue();
  assert.deepEqual(await marked(host),['room']);
  await tab(host,'home').click();
  // An owner sees Home in front of their room, which keeps running (ADR-120).
  await host.locator('#room-home-dialog').waitFor();
  assert.deepEqual(await marked(host),['home']);
  await tab(host,'room').click();
  assert.ok(await host.locator('#room-home-dialog').isHidden());
  assert.deepEqual(await marked(host),['room']);
  await tab(host,'people').click();
  await host.getByRole('heading',{name:'People asking to join',exact:true}).waitFor();
  assert.equal(await host.locator('#se-tabs-status').textContent(),'');
  await tab(host,'room').click();
  report.checked.push('The host opened Home, returned to the same room and found requests under People.');

  stage = 'a guest moves between Room, Home and People';
  const guest = await open();
  await guest.goto(invitation);
  await guest.locator('#chat-send').waitFor(wait);
  await guest.waitForFunction(() => /\d+ chat connection/.test(document.querySelector('#chat-status')?.textContent || ''),null,wait);
  assert.deepEqual(await marked(guest),['room']);
  await barIsUsable(guest);
  await guest.locator('#chat-text').fill('Half a thought');
  await shot(guest,'phone-2-room');
  await tab(guest,'home').click();
  await guest.locator('#room-home-dialog').waitFor();
  await guest.waitForFunction(() => document.querySelector('#se-tabs').parentElement.id === 'room-home-dialog');
  assert.deepEqual(await marked(guest),['home']);
  await barIsUsable(guest);
  await shot(guest,'phone-3-home-from-room');
  await tab(guest,'people').click();
  await guest.locator('#people-dialog').waitFor();
  assert.ok(await guest.locator('#room-home-dialog').isHidden(),'Home closes before People opens');
  assert.deepEqual(await marked(guest),['people']);
  assert.match(await guest.locator('#people-in-room').textContent(),/2 /,'People says how many are in the room');
  assert.ok(await guest.locator('#people-requests').isHidden(),'A guest is not shown the owner\'s requests');
  await shot(guest,'phone-4-people');
  await guest.keyboard.press('Escape');
  await guest.locator('#people-dialog').waitFor({state:'hidden'});
  assert.deepEqual(await marked(guest),['room']);
  assert.equal(await guest.locator('#se-tabs').evaluate(nav => nav.parentElement.tagName),'HEADER');
  await guest.waitForFunction(() => document.activeElement?.getAttribute('data-tab') === 'people');
  assert.equal(await guest.locator('#chat-text').inputValue(),'Half a thought','The room and its draft stayed mounted');
  await guest.locator('#chat-text').evaluate(input => {
    input.focus();
    input.setSelectionRange(2,7);
  });
  await tab(guest,'home').click();
  await guest.locator('#room-home-dialog').waitFor();
  await tab(guest,'room').click();
  await guest.locator('#room-home-dialog').waitFor({state:'hidden'});
  assert.deepEqual(await marked(guest),['room']);
  await guest.waitForFunction(() => {
    const input = document.getElementById('chat-text');
    return document.activeElement === input && input.selectionStart === 2 && input.selectionEnd === 7;
  });
  await tab(guest,'home').focus();
  await guest.keyboard.press('Enter');
  await guest.locator('#room-home-dialog').waitFor();
  await guest.keyboard.press('Escape');
  await guest.locator('#room-home-dialog').waitFor({state:'hidden'});
  await guest.waitForFunction(() => document.activeElement?.id === 'tab-home');
  report.checked.push('Guest navigation preserves the room, draft selection, and keyboard focus.');

  stage = 'navigation and bottom controls across viewports';
  for (const width of [320,390,1280]) {
    await guest.setViewportSize({width,height:800});
    await barIsUsable(guest);
    assert.ok(await controlsClearTheBar(guest),'Playback return and room notices clear the bar at '+width+'px');
  }
  await shot(guest,'laptop-room');
  report.checked.push('Playback return and notices are clear of the tab bar at 320px, 390px and 1280px.');
  report.passed = true;
} catch (error) {
  report.failure = {stage,message:String(error?.message || error).split('\n')[0].slice(0,200)};
} finally {
  await browser?.close();
  await new Promise(resolve => service.server.close(resolve));
  service.server.closeAllConnections?.();
}
console.log(JSON.stringify(report));
process.exit(report.passed ? 0 : 1);

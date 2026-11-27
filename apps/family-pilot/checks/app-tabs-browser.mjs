// Run after npm run build. One Chrome, a host and a guest in separate contexts, synthetic text only.
// APP_TABS_SCREENSHOTS=/absolute/dir node checks/app-tabs-browser.mjs
import assert from 'node:assert/strict';
import {isAbsolute,join} from 'node:path';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';

const screenshots = process.env.APP_TABS_SCREENSHOTS;
assert.ok(!screenshots || isAbsolute(screenshots),'Screenshot directory must be an absolute path');
const launch = {headless:true,...(process.env.PILOT_BROWSER ? {executablePath:process.env.PILOT_BROWSER} : {channel:'chrome'})};
const service = createControlServer({testMode:true,iceServers:[]});
const report = {passed:false,checked:[]};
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

try {
  await new Promise((resolve,reject) => service.server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const origin = 'http://127.0.0.1:'+service.server.address().port;
  browser = await chromium.launch({...launch,timeout:20_000});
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
  await host.getByText('Home is closed while you are sharing. Your room stays open.',{exact:true}).waitFor();
  assert.ok(await host.locator('#room-home-dialog').isHidden());
  assert.deepEqual(await marked(host),['room']);
  await tab(host,'people').click();
  await host.getByRole('heading',{name:'People asking to join',exact:true}).waitFor();
  assert.equal(await host.locator('#se-tabs-status').textContent(),'');
  await tab(host,'room').click();
  report.checked.push('The host is told why Home is closed, and finds requests under People.');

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
  assert.equal(await guest.locator('#chat-text').inputValue(),'Half a thought','The room and its draft stayed mounted');
  await tab(guest,'home').click();
  await guest.locator('#room-home-dialog').waitFor();
  await tab(guest,'room').click();
  await guest.locator('#room-home-dialog').waitFor({state:'hidden'});
  assert.deepEqual(await marked(guest),['room']);
  report.checked.push('A guest went Room, Home, People and back with the bar always in front; the draft survived.');

  stage = 'laptop width';
  await guest.setViewportSize({width:1280,height:800});
  await barIsUsable(guest);
  await shot(guest,'laptop-room');
  report.checked.push('The bar fits at 1280px.');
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

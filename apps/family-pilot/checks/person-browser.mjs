// Run after npm run build. One Chrome, an owner and a guest in separate contexts, synthetic text only.
// PERSON_SCREENSHOTS=/absolute/dir node checks/person-browser.mjs
import assert from 'node:assert/strict';
import {isAbsolute,join} from 'node:path';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';

const screenshots = process.env.PERSON_SCREENSHOTS;
assert.ok(!screenshots || isAbsolute(screenshots),'Screenshot directory must be an absolute path');
const launch = {headless:true,...(process.env.PILOT_BROWSER ? {executablePath:process.env.PILOT_BROWSER} : {channel:'chrome'})};
const service = createControlServer({testMode:true,iceServers:[]});
const report = {passed:false,checked:[]};
const wait = {timeout:25_000};
let browser, stage = 'start';

const tab = (page,name) => page.locator(`#se-tabs [data-tab=${name}]`);
const shot = async (page,name) => { if (screenshots) await page.screenshot({path:join(screenshots,name+'.png')}); };
const connected = page => page.waitForFunction(() => /\d+ chat connection/.test(document.querySelector('#chat-status')?.textContent || ''),null,wait);
async function post(page,words,nickname) {
  if (nickname !== undefined) await page.locator('#chat-name').fill(nickname);
  await page.locator('#chat-text').fill(words);
  await page.locator('#chat-send').click();
}
const saved = page => page.evaluate(() => new Promise((resolve,reject) => {
  const open = indexedDB.open('same-end-person',1);
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const get = open.result.transaction('person').objectStore('person').get('me');
    get.onsuccess = () => {
      const me = get.result;
      resolve(me && {nickname:me.nickname,publicKey:me.publicKey,extractable:me.privateKey.extractable,type:me.privateKey.type});
      open.result.close();
    };
  };
}));

try {
  await new Promise((resolve,reject) => service.server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const origin = 'http://127.0.0.1:'+service.server.address().port;
  browser = await chromium.launch({...launch,timeout:20_000});
  // Chrome under Playwright says it is automated, and an automated page is never asked. `asPerson` removes that mark.
  const context = async (asPerson = false) => {
    const made = await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844}});
    if (asPerson) await made.addInitScript(() => Object.defineProperty(Navigator.prototype,'webdriver',{get:() => false}));
    await made.route(/^https?:/,route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    return made;
  };
  const open = async (inside,url = origin) => {
    const page = await inside.newPage();
    page.setDefaultTimeout(15_000);
    await page.goto(url);
    return page;
  };

  stage = 'the owner starts a room';
  const owner = await open(await context());
  await owner.locator('#se-tabs [data-tab=room]').click();
  await owner.locator('#entry-room-name').fill('Nickname check');
  await owner.locator('#start-chat').click();
  await owner.waitForFunction(() => /[#&](go|room)=/.test(document.querySelector('#invite-output')?.value || ''),null,wait);
  const invitation = await owner.locator('#invite-output').inputValue();

  stage = 'a new guest is asked once';
  const guests = await context(true);
  const guest = await open(guests,invitation);
  await connected(guest);
  await guest.locator('#chat-name-field').waitFor();
  const first = await saved(guest);
  assert.match(first.publicKey,/^[A-Za-z0-9_-]{43}$/,'A key is made without asking');
  assert.equal(first.nickname,'');
  assert.deepEqual([first.extractable,first.type],[false,'private'],'The private key cannot be copied out of the browser');
  await tab(guest,'people').click();
  await guest.getByText('You have not picked a nickname.',{exact:true}).waitFor();
  await guest.getByText('1 person has not said anything yet.',{exact:true}).waitFor();
  await tab(guest,'room').click();
  await post(guest,'Evening all');
  await guest.getByText('Pick a nickname to post. Any nickname will do.',{exact:true}).waitFor();
  assert.equal(await guest.locator('#chat-text').inputValue(),'Evening all','The words stay while the nickname is asked for');
  assert.equal(await guest.evaluate(() => document.activeElement?.id),'chat-name');
  assert.equal(await owner.getByText('Evening all').count(),0,'Nothing was sent without a nickname');
  await shot(guest,'phone-1-asked');
  await post(guest,'Evening all','  Kit9 ');
  await owner.getByText('Evening all').first().waitFor(wait);
  await guest.locator('#chat-name-field').waitFor({state:'hidden'});
  assert.equal((await saved(guest)).nickname,'Kit9');
  await post(guest,'Second thought');
  await owner.getByText('Second thought').first().waitFor(wait);
  report.checked.push('A key was made silently; a post without a nickname was held and the nickname asked for; it was saved with the first post and not asked again.');

  stage = 'People names who is here';
  await tab(owner,'people').click();
  await owner.locator('#people-here-list li').filter({hasText:/^Kit9$/}).waitFor(wait);
  await owner.getByText('You have not picked a nickname.',{exact:true}).waitFor();
  await tab(owner,'room').click();
  await post(owner,'Unnamed and automated');
  await guest.getByText('Unnamed and automated').first().waitFor(wait);
  await tab(guest,'people').click();
  await guest.locator('#people-here-list li').filter({hasText:'Automated check · room owner'}).waitFor(wait);
  await tab(guest,'room').click();
  await post(owner,'Welcome','Ada');
  await tab(guest,'people').click();
  await guest.locator('#people-here-list li').filter({hasText:'Ada · room owner'}).waitFor(wait);
  await guest.getByText('You are Kit9.',{exact:true}).waitFor();
  assert.equal(await guest.locator('#people-here-quiet').textContent(),'');
  await shot(guest,'phone-2-people');
  report.checked.push('People listed each person by the name they posted under and marked the room owner.');

  stage = 'changing the nickname';
  await guest.getByRole('button',{name:'Change',exact:true}).click();
  await guest.locator('#person-nickname').fill('Kit the Ninth');
  await guest.getByRole('button',{name:'Save',exact:true}).click();
  await guest.getByText('You are Kit the Ninth.',{exact:true}).waitFor();
  await tab(guest,'room').click();
  await post(guest,'Under a new name');
  await tab(owner,'people').click();
  await owner.locator('#people-here-list li').filter({hasText:/^Kit the Ninth$/}).waitFor(wait);
  await tab(owner,'room').click();
  report.checked.push('The nickname was changed under People and the next post carried it.');

  stage = 'the same person on the next visit';
  await guest.close();
  const back = await open(guests,invitation);
  await connected(back);
  assert.ok(await back.locator('#chat-name-field').isHidden(),'A returning person is not asked again');
  const second = await saved(back);
  assert.equal(second.publicKey,first.publicKey,'The key is the same on the next visit');
  assert.equal(second.nickname,'Kit the Ninth');
  await post(back,'Back again');
  await owner.getByText('Back again').first().waitFor(wait);
  await tab(owner,'people').click();
  await owner.locator('#people-here-list li').filter({hasText:/^Kit the Ninth$/}).waitFor(wait);
  report.checked.push('On the next visit the same key and nickname were there and nothing was asked.');
  report.passed = true;
} catch (error) {
  report.failure = {stage,message:String(error?.message || error).split('\n')[0].slice(0,220)};
} finally {
  await browser?.close();
  await new Promise(resolve => service.server.close(resolve));
  service.server.closeAllConnections?.();
}
console.log(JSON.stringify(report));
process.exit(report.passed ? 0 : 1);

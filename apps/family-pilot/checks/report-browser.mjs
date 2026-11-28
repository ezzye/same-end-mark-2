// Run after npm run build. A room owner, a visitor and the site owner in separate browser contexts; synthetic text only.
// REPORT_SCREENSHOTS=/absolute/dir node checks/report-browser.mjs
import assert from 'node:assert/strict';
import {isAbsolute,join} from 'node:path';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';

const screenshots = process.env.REPORT_SCREENSHOTS;
assert.ok(!screenshots || isAbsolute(screenshots),'Screenshot directory must be an absolute path');
const launch = {headless:true,...(process.env.PILOT_BROWSER ? {executablePath:process.env.PILOT_BROWSER} : {channel:'chrome'})};
const ownerKey = 'k'.repeat(48), contact = 'hello@same-end.test', alerts = [];
const company = {number:'01234567',place:'England and Wales',office:'Suite 1, 2 Example Street, Exampleton EX1 2MP'};
const service = createControlServer({testMode:true,iceServers:[],ownerKey,contact,company,reportAlert:async detail => { alerts.push(detail); }});
const report = {passed:false,checked:[]};
const wait = {timeout:40_000};
const calls = [], reads = [];
let browser, stage = 'start';
const at = label => { stage = label; if (process.env.REPORT_STAGES === '1') console.error(stage); };
async function bounded(work,description) {
  let timer;
  try { return await Promise.race([work,new Promise((_,reject) => { timer = setTimeout(() => reject(Error(`Timed out ${description}`)),10_000); })]); }
  finally { clearTimeout(timer); }
}
const tab = (page,name) => page.locator(`#se-tabs [data-tab=${name}]`);
const shot = async (page,name) => { if (screenshots) await page.screenshot({path:join(screenshots,name+'.png')}); };
const card = (page,title) => page.locator('#directory-rooms .directory-room-card').filter({has:page.getByRole('heading',{name:title,exact:true})});
const titles = page => page.locator('#directory-rooms .directory-room-card h3').allTextContents();
const refresh = page => page.locator('#directory-refresh').click();
const inRoom = (page,title) => page.waitForFunction(expected => document.body.dataset.view === 'room' &&
  document.querySelector('#unified-room-name')?.textContent === expected,title,wait);
async function nickname(page,name) {
  await tab(page,'people').click();
  await page.getByRole('button',{name:'Pick a nickname',exact:true}).click();
  await page.locator('#person-nickname').fill(name);
  await page.getByRole('button',{name:'Save',exact:true}).click();
  await page.getByText(`You are ${name}.`,{exact:true}).waitFor();
}
async function start(page,title) {
  await tab(page,'room').click();
  await page.locator('#entry-room-name').fill(title);
  await page.locator('#start-chat').click();
  await inRoom(page,title);
}
async function gone(page,title) {
  for (let tries = 0; tries < 40; tries++) {
    await refresh(page);
    await page.waitForTimeout(600);
    if (!(await titles(page)).includes(title)) return;
  }
  throw Error(title+' never left Home');
}

try {
  await new Promise((resolve,reject) => service.server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const origin = 'http://127.0.0.1:'+service.server.address().port;
  browser = await chromium.launch({...launch,timeout:20_000});
  const person = async who => {
    const context = await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844},locale:'en-GB'});
    await context.route(/^https?:/,route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    context.on('requestfinished',request => {
      if (new URL(request.url()).pathname !== '/api/directory' || request.method() !== 'POST') return;
      reads.push((async () => { const heard = await request.response(); calls.push({who,body:request.postDataJSON(),status:heard.status(),raw:await heard.text()}); })().catch(() => {}));
    });
    return context;
  };
  const visit = async context => {
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    await page.goto(origin);
    await page.locator('#se-tabs').waitFor();
    return page;
  };

  at('two owners start listed rooms');
  const ada = await person('room owner'), owner = await visit(ada);
  await nickname(owner,'Ada');
  await start(owner,'Film night');
  const bo = await person('other owner'), other = await visit(bo);
  await nickname(other,'Bo');
  await start(other,'Quiz hour');

  at('About and House rules');
  const sam = await person('visitor'), visitor = await visit(sam);
  await tab(visitor,'home').click();
  await card(visitor,'Film night').waitFor(wait);
  await visitor.getByRole('button',{name:'House rules',exact:true}).first().click();
  const rules = visitor.locator('#rules-dialog');
  await rules.getByRole('heading',{name:'House rules',exact:true}).waitFor();
  await rules.getByText('You must be 18 or over to use it.').waitFor();
  await rules.getByRole('link',{name:contact,exact:true}).waitFor();
  await shot(visitor,'phone-1-house-rules');
  await rules.getByRole('button',{name:'About Same End',exact:true}).click();
  const about = visitor.locator('#about-dialog');
  await about.getByRole('heading',{name:'About Same End',exact:true}).waitFor();
  assert.equal(await rules.evaluate(dialog => dialog.open),false,'One page at a time');
  for (const words of ['The writing uses an outside AI service.','People in a room can see each other\'s internet address.','Gone is not secret.','cannot delete anything from someone\'s own device','no adverts and no tracking'])
    await about.getByText(words).waitFor();
  assert.equal(await about.getByRole('link',{name:contact,exact:true}).getAttribute('href'),'mailto:'+contact);
  await about.getByText('Unsigned Media Ltd is a company registered in England and Wales, number 01234567. Registered office: Suite 1, 2 Example Street, Exampleton EX1 2MP.',{exact:true}).waitFor();
  await shot(visitor,'phone-2-about');
  await about.getByRole('button',{name:'Close',exact:true}).click();
  report.checked.push('House rules and About opened from Home with no request, showed the 18+ rule, the three plain statements and the contact address the coordinator supplied.');

  at('a visitor reports a room from Home');
  const tell = card(visitor,'Film night').getByRole('button',{name:'Report Film night',exact:true});
  const box = await tell.boundingBox();
  assert.ok(box.height >= 44,'Report is big enough to press');
  await tell.click();
  const form = visitor.locator('#report-dialog');
  await form.getByRole('heading',{name:'Report Film night',exact:true}).waitFor();
  await form.getByRole('button',{name:'Send report',exact:true}).click();
  await form.getByText('Choose a reason.',{exact:true}).waitFor();
  await form.getByLabel('Threats, harassment or bullying').check();
  await form.locator('#report-note').fill('Synthetic check note');
  await shot(visitor,'phone-3-report');
  await form.getByRole('button',{name:'Send report',exact:true}).click();
  await form.locator('#moderation-report-status').waitFor();
  await visitor.waitForFunction(() => { const t=document.querySelector('#moderation-report-status')?.textContent; return !!t && t !== 'Sending…'; },null,wait);
  assert.equal(await form.locator('#moderation-report-status').textContent(),'Sent to the site owner. Thank you.');
  await form.getByRole('button',{name:'Close',exact:true}).click();

  at('a visitor reports a post from inside a room');
  await card(visitor,'Quiz hour').getByRole('link',{name:'Join room',exact:true}).click();
  await inRoom(visitor,'Quiz hour');
  await other.locator('#chat-text').fill('Synthetic chat line');
  await other.locator('#chat-send').click();
  const post = visitor.locator('#room-timeline .story-card').filter({hasText:'Synthetic chat line'});
  await post.waitFor(wait);
  await post.getByRole('button',{name:'Report this post',exact:true}).click();
  await form.getByRole('heading',{name:'Report a post in Quiz hour',exact:true}).waitFor();
  await form.getByLabel('Something else',{exact:true}).check();
  await form.getByRole('button',{name:'Send report',exact:true}).click();
  await form.getByText('Sent to the site owner. Thank you.',{exact:true}).waitFor(wait);
  await form.getByRole('button',{name:'Close',exact:true}).click();
  await tab(visitor,'people').click();
  await visitor.getByRole('button',{name:'Report this room',exact:true}).waitFor();
  await visitor.getByRole('button',{name:'Report this room',exact:true}).click();
  await form.getByRole('heading',{name:'Report Quiz hour',exact:true}).waitFor();
  await form.getByRole('button',{name:'Close',exact:true}).click();
  await bounded(Promise.all(reads.slice()),'collecting replies');
  const sent = calls.filter(call => call.body.action === 'report');
  assert.deepEqual(sent.map(call => [call.who,call.status,call.body.kind,call.body.reason]),[['visitor',200,'room','threat'],['visitor',200,'post','other']]);
  assert.equal(JSON.stringify(sent).includes('Synthetic chat line'),false,'A report never carries what was posted');
  assert.match(sent[1].body.post,/^text\..+$/,'Chat report identifies its type and displayed time without content');
  assert.deepEqual(alerts,[{reason:'threat'}],'One alert, with the reason only');
  report.checked.push('A visitor reported a room from its card on Home and a chat post from inside another room. Each report held the room and a reason; the post report held no words from the post. One alert was raised, carrying the reason only.');

  at('the site owner reads the reports');
  const site = await person('site owner'), desk = await visit(site);
  await tab(desk,'home').click();
  await desk.getByRole('button',{name:'About',exact:true}).click();
  await desk.locator('#about-dialog').getByRole('button',{name:'Site owner',exact:true}).click();
  const page = desk.locator('#owner-dialog');
  await page.locator('#owner-key').fill('not the key at all, not even close');
  await page.getByRole('button',{name:'Open',exact:true}).click();
  await page.getByText('That key did not open the owner page.',{exact:true}).waitFor(wait);
  await page.locator('#owner-key').fill(ownerKey);
  await page.getByRole('button',{name:'Open',exact:true}).click();
  const reports = page.locator('.owner-report');
  await reports.first().waitFor(wait);
  assert.equal(await desk.evaluate(secret => JSON.stringify({local:Object.entries(localStorage),session:Object.entries(sessionStorage),url:location.href}).includes(secret), ownerKey),false,'Owner key stays out of URL and browser storage');
  assert.equal(await reports.count(),2);
  const film = reports.filter({hasText:'Film night'});
  await film.getByText('Threats, harassment or bullying',{exact:true}).waitFor();
  await film.getByText('Note: Synthetic check note',{exact:true}).waitFor();
  await film.getByText(/owner Ada/).waitFor();
  await shot(desk,'phone-4-owner-page');

  at('the switch: off Home, closed, key refused');
  await film.getByRole('button',{name:'Take room off Home',exact:true}).click();
  await page.locator('#owner-rooms li').filter({hasText:'Film night'}).waitFor(wait);
  const fresh = await visit(await person('newcomer'));
  await tab(fresh,'home').click();
  await card(fresh,'Quiz hour').waitFor(wait);
  await gone(fresh,'Film night');
  assert.equal(await owner.locator('body').getAttribute('data-view'),'room','The room itself carries on for the people in it');
  await reports.filter({hasText:'Film night'}).getByRole('button',{name:'Close room',exact:true}).click();
  await page.locator('#owner-rooms li').filter({hasText:'closed'}).waitFor(wait);
  await reports.filter({hasText:'Film night'}).getByRole('button',{name:"Refuse the room owner's key",exact:true}).click();
  await page.locator('#owner-keys li').filter({hasText:'Ada'}).waitFor(wait);
  await shot(desk,'phone-5-switch');
  await bounded(Promise.all(reads.slice()),'collecting replies');
  const adaRoom = calls.find(call => call.body.action === 'owner-room').body.roomId;
  const refused = await (await fetch(origin+'/api/directory',{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify({action:'request',roomId:adaRoom,name:'Late',message:''})})).json();
  assert.match(refused.error,/closed by the site owner/,'A closed room takes no new requests');
  const ada2 = await visit(ada);
  await start(ada2,'Second try');
  await fresh.waitForTimeout(1500);
  await refresh(fresh);
  await fresh.waitForTimeout(800);
  assert.equal((await titles(fresh)).includes('Second try'),false,'A refused key cannot put another room on Home');
  assert.deepEqual(await titles(fresh),['Quiz hour']);
  report.checked.push('The site owner opened the owner page with the key (a wrong key was refused), took the reported room off Home, closed it and refused its owner\'s key. The room left Home for a newcomer, took no new requests, and a second room from the same key did not reach Home. The other room was untouched.');

  at('allow again, and dismiss');
  await page.locator('#owner-keys li').filter({hasText:'Ada'}).getByRole('button',{name:'Allow again',exact:true}).click();
  await page.locator('#owner-rooms li').filter({hasText:'Film night'}).getByRole('button',{name:'Allow again',exact:true}).click();
  await page.locator('#owner-keys li').first().waitFor({state:'detached',...wait});
  for (let left = 2; left > 0; left--) {
    await reports.first().getByRole('button',{name:'Dismiss',exact:true}).click();
    await desk.waitForFunction(count => document.querySelectorAll('#owner-reports .owner-report').length === count,left-1,wait);
  }
  await page.getByText('No reports are waiting.',{exact:true}).waitFor(wait);
  await bounded(Promise.all(reads.slice()),'collecting replies');
  assert.ok(calls.filter(call => String(call.body.action).startsWith('owner-')).every(call => call.who === 'site owner'),'Only the site owner used the switch');
  assert.equal(calls.some(call => call.who !== 'site owner' && call.raw.includes('Synthetic check note')),false,'Nobody else is sent a report');
  report.checked.push('Allow again undid the refusal and the hold, and Dismiss cleared both reports. No report was sent to anyone but the site owner.');
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await desk.getByRole('button',{name:'About',exact:true}).click();
  await desk.locator('#about-dialog').getByRole('button',{name:'Site owner',exact:true}).click();
  assert.equal(await page.locator('#owner-form').isVisible(),true,'Closing the owner page forgets its key');
  assert.equal(await page.locator('#owner-key').inputValue(),'');
  report.checked.push('The owner key was absent from URL and browser storage, and reopening the owner page required it again.');
  report.passed = true;
} catch (error) {
  report.failure = {stage,message:String(error?.message || error).split('\n')[0].slice(0,300), actions:calls.map(call => ({action:call.body.action,status:call.status}))};
} finally {
  if (service.server.listening) await bounded(service.close(),'closing the coordinator').catch(() => {});
  if (browser) await bounded(browser.close(),'closing the browser').catch(() => {});
}
console.log(JSON.stringify(report));
process.exit(report.passed ? 0 : 1);

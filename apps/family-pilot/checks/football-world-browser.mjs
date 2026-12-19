// Real Home, reader, private feedback inbox and owner desk. Synthetic fixtures and two isolated visitors.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {chromium,webkit} from 'playwright';
import {createControlServer} from '../server.mjs';
import {DAY, FOOTBALL_PATH, FOOTBALL_FEEDBACK_PATH, utcDay} from '../football-fixture.mjs';
import {localPageStore} from '../infra/local-page-store.mjs';
import {publishDays} from '../infra/football-collection.mjs';
import {worldReader} from '../infra/football-published.mjs';

const at = Date.now(), today = utcDay(at), start = Date.parse(today);
const store = localPageStore(null,'temporary');
const matches = Array.from({length:6},(_,d) => ({
  id:'round-' + d, home:'Côte City', away:'River Park', league:'Example Cup', state:'scheduled',
  at:start + d*DAY + 20*3600_000, sources:['Example fixtures'],tv:{IE:['Virgin Media Two'],US:['Peacock']},
  tips:{ZA:['Example Sports'],IN:['Example Plus']},pick:true,
}));
await publishDays({store,now:at,rows:[...matches,
  {...matches[0],at:start + DAY/2,id:'untimed',home:'Hill Town',tv:{},tips:{},dateOnly:true,pick:false},
  {...matches[0],at:start + 3600_000,id:'score',home:'North End',state:'finished',score:[1,2],pick:false}]});
const footballGuide = worldReader({store,now:()=>at,hasFeedback:true});
const ownerKey = randomBytes(36).toString('base64url');
const app = createControlServer({testMode:true,stateFile:'',ownerKey,footballGuide,iceServers:[]});
const engine = process.env.FOOTBALL_ENGINE === 'webkit' ? webkit : chromium;
let browser;
const errors = [], posts = [], gets = [];
function firstPage(width) {
  return browser.newPage({viewport:{width,height:820},locale:'en-GB',timezoneId:'UTC',
    isMobile:width < 600,hasTouch:width < 600,serviceWorkers:'block'});
}
async function fits(page) {
  const issue = await page.evaluate(() => {
    const root = document.querySelector('#fg-tip-dialog[open]') || document.querySelector('#football-guide');
    const overflow = document.documentElement.scrollWidth > innerWidth || root.scrollWidth > root.clientWidth + 1;
    const bad = [...root.querySelectorAll('button,select,textarea,label,input:not([type=checkbox]),summary')].filter(el => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && (r.left < -1 || r.right > innerWidth + 1 || r.height < 43);
    }).map(el => el.id || el.className);
    return {overflow,bad};
  });
  assert.deepEqual(issue,{overflow:false,bad:[]},'phone layout');
}
try {
  await new Promise((ok,fail) => app.server.once('error',fail).listen(0,'127.0.0.1',ok));
  const origin = 'http://127.0.0.1:' + app.server.address().port;
  browser = await engine.launch(engine === chromium ? {channel:'chrome'} : {});
  const page = await firstPage(320);
  page.setDefaultTimeout(6500);
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => {
    const u = new URL(r.url());
    if (u.protocol.startsWith('http') && u.origin !== origin) errors.push('unexpected destination');
    if (u.pathname === FOOTBALL_PATH) gets.push(u.search);
    if (r.method() === 'POST') posts.push(u.pathname);
  });
  await page.goto(origin + '/?guide=football');
  const q = id => page.locator('#fg-' + id);
  const rows = q('matches summary');
  await rows.first().waitFor();
  assert.equal(await q('data').getAttribute('href'),FOOTBALL_PATH + '?date=' + today);
  assert.equal(await q('data').getAttribute('rel'),'noreferrer');
  assert.equal(await page.locator('[data-schedule]:visible').count(),3);
  await page.evaluate(() => document.fonts.ready);
  assert.match(await page.locator('.fg-notice').innerText(),/best guess.*unofficial/i);
  assert.equal(await q('matches .fg-score').count(),0);
  const compare = page.locator('[data-fixture=round-0]');
  await compare.locator('summary').click();
  await compare.locator('select').selectOption('IN');
  assert.match(await compare.innerText(),/Try Example Plus/);
  await compare.locator('.fg-correct').click();
  assert.equal(await q('country').inputValue(),'India');
  await q('close').click();
  await compare.locator('summary').click();
  await q('scores').check();
  assert.match(await q('matches').innerText(),/1–2/);
  await page.locator('[data-mode=all]').click();
  assert.equal(await page.locator('[data-fixture=untimed] time').innerText(),'TBC');
  await q('market').selectOption('ZA');
  assert.equal(await page.locator('[data-schedule]:visible').count(),0);
  assert(!await q('schedule-label').isVisible());
  assert(await q('data').isVisible());
  await q('query').fill('cote example sports');
  assert.match(await q('matches').innerText(),/Try Example Sports/);
  await q('filters').click();
  await fits(page);
  await q('exact').check();
  assert.equal(await rows.count(),0,'only a lead, not a confirmed broadcast');
  await q('exact').uncheck();
  await q('apply').click();
  await q('range').click();
  await page.locator('[data-fixture=round-5]').waitFor();
  assert.equal(await rows.count(),6);
  assert.equal(await q('range').getAttribute('aria-pressed'),'true');
  await page.locator('[data-mode=picks]').click();
  assert(await rows.count() >= 5);
  assert.match(await q('status').innerText(),/DeepSeek/);
  await q('market').selectOption('IE');
  assert.equal(await page.locator('[data-schedule="IE"]:visible').count(),2);
  assert.equal(await page.locator('[data-schedule]:visible').count(),2);
  assert(await q('schedule-label').isVisible());
  await q('query').fill('Cote Virgin');
  assert.match(await q('matches').innerText(),/Virgin Media Two/);
  await page.locator('[data-fixture=round-1] summary').click();
  await page.locator('[data-fixture=round-1] .fg-correct').click();
  assert.equal(await q('teams').inputValue(),'Côte City v River Park');
  assert.equal(await q('country').inputValue(),'Ireland');
  assert.equal(await q('tip-date').inputValue(),utcDay(at + DAY));
  await fits(page);
  await q('note').fill('Please check https://example.test');
  await q('send').click();
  assert.match(await q('tip-status').innerText(),/links/);
  assert.deepEqual(posts,[]);
  async function send(text) {
    await q('note').fill(text);
    const pending = page.waitForResponse(r => r.url() === origin + FOOTBALL_FEEDBACK_PATH);
    await q('send').click();
    const result = await pending;
    assert.equal(result.status(),202,'the owner can receive the suggestion');
    const headers = await result.request().allHeaders();
    assert.equal(headers.origin,origin);
    assert(!headers.referer && !headers.cookie);
    await q('tip-status').getByText(/waiting for the site owner/).waitFor();
    await q('close').click();
    await q('tip-dialog').waitFor({state:'hidden'});
  }
  await send('Please check Example Two.');
  await q('missing').click();
  assert.equal(await q('teams').inputValue(),'');
  assert.equal(await q('note').inputValue(),'');
  assert.equal(await q('kind').inputValue(),'missing');
  await q('teams').fill('Park v Valley');
  await send('Local derby on Example Four.');
  assert.deepEqual(posts,[FOOTBALL_FEEDBACK_PATH,FOOTBALL_FEEDBACK_PATH]);
  assert(gets.every(query => /^\?date=\d{4}-\d\d-\d\d$/.test(query)));
  assert(!(await (await fetch(origin + FOOTBALL_PATH + '?date=' + today)).text()).includes('Local derby'));
  const desk = await firstPage(390);
  desk.setDefaultTimeout(15_000);
  desk.on('pageerror',e => errors.push(e.message));
  // Let the lazy guide fill in above the footer and the coordinator enable the owner link.
  await desk.goto(origin + '/?guide=football');
  await desk.locator('#fg-matches summary').first().waitFor();
  await desk.locator('#about-dialog [data-open-page=owner]:not([hidden])').waitFor({state:'attached'});
  await desk.evaluate(() => document.fonts.ready);
  await desk.getByRole('button',{name:'About',exact:true}).click();
  await desk.locator('#about-dialog[open]').waitFor();
  await desk.locator('#about-dialog').getByRole('button',{name:'Site owner',exact:true}).click();
  const dialog = desk.locator('#owner-dialog');
  await dialog.locator('#owner-key').fill(ownerKey);
  await dialog.getByRole('button',{name:'Open',exact:true}).click();
  await dialog.getByText('Football guide suggestions').waitFor();
  await dialog.getByText('Local derby on Example Four.').waitFor();
  await dialog.getByText('Please check Example Two.').waitFor();
  const dismiss = dialog.getByRole('button',{name:'Dismiss suggestion',exact:true});
  assert.equal(await dismiss.count(),2);
  await dismiss.first().click();
  await dialog.getByText('Local derby on Example Four.').waitFor({state:'detached'});
  await dismiss.click();
  await dismiss.waitFor({state:'detached'});
  assert.deepEqual(errors,[]);
  console.log('PASS',engine.name(),browser.version(),'six days, score privacy, filters, missing and incorrect listings, owner read and dismiss');
} finally {
  await browser?.close();
  await app.close();
}

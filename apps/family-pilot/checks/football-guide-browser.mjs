// Real Home and local coordinator. The clock and provider reply are synthetic, including the scores.
import assert from 'node:assert/strict';
import {chromium, webkit} from 'playwright';
import {createControlServer} from '../server.mjs';
import {FOOTBALL_PATH, DAY, utcDay} from '../football-fixture.mjs';

const at = Date.parse('2026-12-19T14:30:00Z');
const today = utcDay(at);
const service = createControlServer({testMode:true, iceServers:[]});
const engine = process.env.FOOTBALL_ENGINE === 'webkit' ? webkit : chromium;
const problems = [], traffic = [];
let browser;

function snapshot(date) {
  const start = Date.parse(date);
  const item = {
    id:'main-' + date, home:'North End', away:'Köln United', league:'Winter Cup',
    state:date === today ? 'live' : 'scheduled', at:start + 14 * 3600_000, sources:['Example fixtures'],
    tv:{GB:['Sports One', 'Sports Two'], IE:['Virgin Media Two'], US:['Peacock']},
    ...(date === today ? {score:[0, 2], checked:at} : {}),
  };
  const fixtures = [
    item, {...item, id:'early-' + date, home:'Early City', state:'finished', at:start + 3600_000},
    {...item, id:'unknown-' + date, home:'Hill Town', state:'scheduled', tv:{}, at:start + 20 * 3600_000},
    ...Array.from({length:14}, (_, i) => ({...item, id:'cup-' + date + '-' + i,
      home:'Coastal Town ' + i, away:'Western Valley Wanderers', league:"Women's Premier Cup",
      at:start + 17 * 3600_000, state:'scheduled', tv:{GB:['Channel ' + i]}})),
  ];
  return {version:1, date, asOf:at, fixtures};
}

async function fits(page, width) {
  const issue = await page.evaluate(() => {
    const overflow = document.documentElement.scrollWidth > window.innerWidth;
    const query = '#football-guide button, #football-guide select, #football-guide input, header button, #find-rooms';
    const bad = Array.from(document.querySelectorAll(query)).filter(el => {
      const box = el.getBoundingClientRect();
      return box.width && (box.left < -1 || box.right > window.innerWidth + 1 || box.height < 43);
    });
    const overlaps = [...document.querySelectorAll('.fg-tools label')].filter(label => {
      const icon = label.querySelector('svg').getBoundingClientRect();
      const field = label.querySelector('select,input');
      const start = field.getBoundingClientRect().left + parseFloat(getComputedStyle(field).paddingLeft);
      return icon.width && icon.right > start;
    });
    return {overflow, bad:bad.map(el => el.id || el.className), overlaps:overlaps.map(label => {
      const field = label.querySelector('select,input');
      return [field.id, getComputedStyle(field).paddingLeft, label.querySelector('svg').getBoundingClientRect().right,
        field.getBoundingClientRect().left];
    })};
  });
  assert.deepEqual(issue, {overflow:false, bad:[], overlaps:[]}, 'layout at ' + width);
}

async function open(origin, width, direct = false) {
  const page = await browser.newPage({viewport:{width, height:844}, hasTouch:width < 600, isMobile:width < 600,
    timezoneId:'Europe/London', locale:'en-GB', serviceWorkers:'block'});
  page.setDefaultTimeout(10_000);
  const network = {fail:false, requests:[]};
  await page.clock.setFixedTime(at);
  page.on('pageerror', error => problems.push(error.message));
  await page.route(/^https?:/, async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin) {
      problems.push('unexpected external request');
      return route.abort();
    }
    if (request.method() !== 'GET') traffic.push(url.pathname);
    if (url.pathname !== FOOTBALL_PATH) return route.continue();
    const headers = await request.allHeaders();
    network.requests.push({query:url.search, referer:headers.referer, cookie:headers.cookie});
    if (network.fail) return route.fulfill({status:503, json:{}});
    const date = url.searchParams.get('date');
    return route.fulfill({json:snapshot(date)});
  });
  await page.goto(origin + (direct ? '/?guide=football' : '/'));
  await page.waitForFunction(() => !document.getElementById('join').disabled);
  await page.evaluate(() => document.fonts.ready);
  if (!direct && width === 360) {
    await page.waitForFunction(() => document.querySelector('#football-guide').getBoundingClientRect().top > 780);
    await page.evaluate(() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok))));
    assert.equal(network.requests.length, 0, 'guide below the fixed navigation makes no background read');
  }
  if (!direct) await page.locator('#football-jump').click();
  await page.locator('#fg-matches summary').first().waitFor();
  await page.waitForFunction(() => document.querySelector('#fg-title').getBoundingClientRect().top < 180);
  await fits(page, width);
  return {page, network};
}

try {
  await new Promise((ok, fail) => service.server.once('error', fail).listen(0, '127.0.0.1', ok));
  const origin = 'http://127.0.0.1:' + service.server.address().port;
  browser = await engine.launch(engine === chromium ? {channel:'chrome'} : {});
  const {page, network} = await open(origin, 390, true);
  const q = selector => page.locator('#fg-' + selector);
  const card = page.locator('[data-fixture="main-' + today + '"]');
  assert.equal(await q('matches summary').count(), 10);
  assert.equal(await q('matches .fg-score').count(), 0);
  assert(!(await card.innerText()).includes('0–2'));
  assert.match(await card.innerText(), /IE, US/);
  await q('more').click();
  assert.equal(await q('matches summary').count(), 16);
  await q('scores').check();
  assert.match(await card.innerText(), /0–2/);
  await card.locator('summary').focus();
  await page.keyboard.press('Enter');
  assert.equal(await card.locator('dt').count(), 3);
  assert.match(await card.innerText(), /Virgin Media Two/);
  assert.match(await card.innerText(), /Peacock/);
  await q('scores').uncheck();
  assert.equal(await card.getAttribute('open'), '');
  assert.equal(await q('matches .fg-score').count(), 0);
  await q('market').selectOption('IE');
  assert.equal(await q('matches summary').count(), 2);
  await q('query').fill('koln virgin');
  await q('filters').click();
  await q('league').selectOption('Winter Cup');
  await q('channel').selectOption('Virgin Media Two');
  await fits(page, 390);
  await q('apply').click();
  assert(await q('options').isHidden());
  await card.locator('summary').click();
  assert.match(await card.locator('summary').innerText(), /Virgin Media Two/);
  assert.doesNotMatch(await card.locator('summary').innerText(), /Peacock/);
  await page.locator('[data-mode=live]').click();
  assert.equal(await q('matches summary').count(), 1);
  await q('query').fill('no results');
  assert(await q('clear').isVisible());
  await q('clear').click();
  await page.locator('[data-mode=all]').click();
  await q('query').fill('Hill Town');
  assert.match(await q('matches').innerText(), /No TV listing/);
  await q('clear').click();
  assert.equal(network.requests.length, 1, 'local filtering never sends a search or extra fetch');

  await q('market').selectOption('US');
  await q('filters').click();
  await q('zone').selectOption('America/New_York');
  await page.waitForFunction(() => !document.querySelector('#fg-refresh').disabled);
  assert.equal(await card.locator('time').innerText(), '09:00');
  assert.match(await card.innerText(), /Peacock/);
  assert.equal(await page.locator('[data-fixture="early-' + today + '"]').count(), 0);
  assert.equal(await page.locator('[data-fixture="early-' + utcDay(at + DAY) + '"]').count(), 1);
  await q('apply').click();
  await q('scores').check();
  await page.reload();
  await page.locator('#fg-matches summary').first().waitFor();
  assert.equal(await q('market').inputValue(), 'US');
  assert.equal(await q('zone').inputValue(), 'America/New_York');
  assert.equal(await q('scores').isChecked(), false);
  await q('scores').check();
  network.fail = true;
  await q('refresh').click();
  await q('retry').waitFor();
  assert.match(await q('status').innerText(), /couldn’t refresh/);
  assert.doesNotMatch(await card.innerText(), /0–2/);
  network.fail = false;
  await q('retry').click();
  await q('retry').waitFor({state:'hidden'});
  assert.match(await card.innerText(), /0–2/);

  await q('days button').nth(2).click();
  await page.locator('[data-fixture="main-' + utcDay(at + DAY) + '"]').waitFor();
  assert.equal(await card.count(), 0);
  await q('days button').nth(1).click();
  await card.waitFor();
  await card.locator('summary').click();
  await card.locator('button').click();
  assert.equal(await page.locator('#entry-room-name').inputValue(), 'North End v Köln United');
  assert.equal(await page.locator('body').getAttribute('data-view'), 'entry');
  assert(await page.locator('#football-guide').isHidden());
  await page.locator('#entry-room-name').fill('Existing draft');
  await page.locator('#tab-home').click();
  await page.locator('#football-jump').click();
  await card.locator('button').click();
  assert.equal(await page.locator('#entry-room-name').inputValue(), 'Existing draft');
  assert(network.requests.every(r => /^\?date=\d{4}-\d\d-\d\d$/.test(r.query) && !r.referer && !r.cookie));
  await page.close();

  for (const width of [320, 360, 412, 680, 768, 1280]) {
    const {page:sample} = await open(origin, width);
    await sample.locator('#fg-filters').click();
    await fits(sample, width);
    await sample.locator('#fg-matches summary').first().click();
    await fits(sample, width);
    await sample.locator('[data-theme-toggle]').click();
    assert.equal(await sample.locator('body').getAttribute('data-theme'), 'dark');
    await fits(sample, width);
    await sample.close();
  }
  assert.deepEqual(traffic, [], 'guide setup does not start or join a room');
  assert.deepEqual(problems, []);
  console.log('PASS', engine.name(), browser.version(), 'Home, 7 widths, themes, dates, regions, privacy and recovery');
} finally {
  await browser?.close();
  await service.close();
}

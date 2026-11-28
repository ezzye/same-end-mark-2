// Run after npm run build. An owner, a follower and a stranger in separate browser contexts and time zones; synthetic text only.
// HOME_SCREENSHOTS=/absolute/dir node checks/home-for-you-browser.mjs
import assert from 'node:assert/strict';
import {isAbsolute,join} from 'node:path';
import {chromium,firefox,webkit} from 'playwright';
import {createControlServer} from '../server.mjs';

const screenshots = process.env.HOME_SCREENSHOTS;
assert.ok(!screenshots || isAbsolute(screenshots),'Screenshot directory must be an absolute path');
const engine = process.env.HOME_ENGINE ?? 'chromium';
const browserType = {chromium,firefox,webkit}[engine];
assert.ok(browserType,'Select chromium, firefox or webkit');
const launch = {headless:true,...(engine === 'chromium'
  ? (process.env.PILOT_BROWSER ? {executablePath:process.env.PILOT_BROWSER} : {channel:'chrome'}) : {})};
const service = createControlServer({testMode:true,iceServers:[]});
const report = {engine,passed:false,checked:[]};
const wait = {timeout:40_000};
const traffic = [], directoryCalls = [], trafficReads = [];
let browser, stage = 'start';
const at = label => {
  stage = label;
  if (process.env.HOME_STAGES === '1') console.error(stage);
};
async function bounded(work,description) {
  let timer;
  try {
    return await Promise.race([work,new Promise((_,reject) => {
      timer = setTimeout(() => reject(Error(`Timed out ${description}`)),10_000);
    })]);
  } finally { clearTimeout(timer); }
}

const tab = (page,name) => page.locator(`#se-tabs [data-tab=${name}]`);
const shot = async (page,name) => { if (screenshots) await page.screenshot({path:join(screenshots,name+'.png')}); };
const card = (page,title) => page.locator('#directory-rooms .directory-room-card').filter({has:page.getByRole('heading',{name:title,exact:true})});
const plan = (page,title) => page.locator('#directory-plans .directory-plan-card').filter({has:page.getByRole('heading',{name:title,exact:true})});
const titles = page => page.locator('#directory-rooms .directory-room-card h3').allTextContents();
const asked = (page,name) => page.locator('#directory-requests article.join-request').filter({has:page.getByRole('heading',{name,exact:true})});
const inRoom = (page,title) => page.waitForFunction(expected => document.body.dataset.view === 'room' &&
  document.querySelector('#unified-room-name')?.textContent === expected,title,wait);
const refresh = page => page.locator('#directory-refresh').click();
// Browser ICU data can use different punctuation or zone abbreviations than Node.
const said = (page,atMs,timeZone) => page.evaluate(({instant,zone}) =>
  new Intl.DateTimeFormat(navigator.language,{timeZone:zone,weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZoneName:'short'}).format(instant),
  {instant:atMs.getTime(),zone:timeZone});


/** Presses Refresh until a room is, or is no longer, on Home. */
async function shown(page,title,expected) {
  for (let tries = 0; tries < 40; tries++) {
    await refresh(page);
    await page.waitForTimeout(700);
    if ((await titles(page)).includes(title) === expected) return;
  }
  throw Error(`${title} ${expected ? 'never reached' : 'never left'} Home`);
}
async function nickname(page,name) {
  await tab(page,'people').click();
  await page.getByRole('button',{name:'Pick a nickname',exact:true}).click();
  await page.locator('#person-nickname').fill(name);
  await page.getByRole('button',{name:'Save',exact:true}).click();
  await page.getByText(`You are ${name}.`,{exact:true}).waitFor();
}
async function start(page,title,{listed = true,ask = true} = {}) {
  await tab(page,'room').click();
  await page.locator('#entry-room-name').fill(title);
  if (!listed) await page.locator('#entry-public').uncheck();
  else if (ask) await page.locator('input[name=entry-join][value=ask]').check();
  await page.locator('#start-chat').click();
  await inRoom(page,title);
}

try {
  await new Promise((resolve,reject) => service.server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const origin = 'http://127.0.0.1:'+service.server.address().port;
  browser = await browserType.launch({...launch,timeout:20_000});
  const person = async (who,timezoneId) => {
    const context = await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844},timezoneId,locale:'en-GB'});
    await context.route(/^https?:/,route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    context.on('request',sent => { if (sent.postData()) traffic.push(sent.postData()); });
    context.on('requestfinished',request => {
      const path = new URL(request.url()).pathname;
      if (!path.startsWith('/api/')) return;
      trafficReads.push((async () => {
        const heard = await request.response();
        const raw = await heard.text();
        traffic.push(raw);
        if (path !== '/api/directory') return;
        const body = request.method() === 'POST' ? request.postDataJSON() : null;
        directoryCalls.push({who,action:body?.action ?? request.method(),body,status:heard.status(),data:JSON.parse(raw)});
      })().catch(() => {}));
    });
    return context;
  };
  const open = async context => {
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    await page.goto(origin);
    await page.locator('#se-tabs').waitFor();
    return page;
  };

  at('a stranger and an owner each start a room');
  const sam = await person('stranger','Europe/London'), stranger = await open(sam);
  await nickname(stranger,'Sam');
  await start(stranger,'Open house',{ask:false});
  const ada = await person('owner','Europe/London'), owner = await open(ada);
  await nickname(owner,'Ada');
  await start(owner,'Home check one');

  at('a visitor in New York follows the owner');
  const kit = await person('follower','America/New_York'), visitor = await open(kit);
  await nickname(visitor,'Kit9');
  await tab(visitor,'home').click();
  await refresh(visitor);
  assert.deepEqual(await titles(visitor),['Open house','Home check one'],'Before following, rooms come in the order they were listed');
  assert.equal(await visitor.locator('#home-people').isHidden(),true,'Nobody is followed yet, so there is no people row');
  await card(visitor,'Home check one').locator('.directory-ask > button').filter({hasText:/^Ask to follow$/}).click(wait);
  await card(visitor,'Home check one').getByRole('button',{name:'Send to the host',exact:true}).click();
  await tab(owner,'people').click();
  await owner.locator('#directory-review').click();
  await asked(owner,'Kit9').getByRole('button',{name:'Accept',exact:true}).click(wait);
  await refresh(visitor);
  await visitor.locator('#directory-pending').getByText('You follow Ada now. Your invitation is approved.',{exact:true}).waitFor(wait);

  at('Home puts the person you follow first');
  await refresh(visitor);
  await visitor.waitForFunction(() => document.querySelector('#directory-rooms .directory-room-card h3')?.textContent === 'Home check one',null,wait);
  assert.deepEqual(await titles(visitor),['Home check one','Open house']);
  await card(visitor,'Home check one').getByText(/^You follow Ada · /).waitFor();
  await card(visitor,'Open house').getByText(/^Hosted by Sam · /).waitFor();
  for (const title of ['Home check one','Open house'])
    assert.equal(await card(visitor,title).locator('.directory-room-badge').textContent(),'Live now');
  const face = visitor.locator('#home-people').getByRole('button',{name:'Ada: Live now',exact:true});
  await face.waitFor();
  assert.equal(await face.getAttribute('data-state'),'live');
  const box = await face.boundingBox();
  assert.ok(box.width >= 44 && box.height >= 44,'A person in the row is big enough to press');
  await face.click();
  assert.equal(await visitor.evaluate(() => document.activeElement?.textContent),'Home check one','Pressing a person goes to their room');
  await visitor.locator('#directory-heading').scrollIntoViewIfNeeded();
  await shot(visitor,'phone-1-home-for-you');
  report.checked.push('After following, the follower\'s Home showed the owner in a people row with a ring, put the owner\'s room first and labelled both rooms Live now.');

  at('the owner looks at Home from their room');
  await tab(owner,'home').click();
  await owner.locator('#room-home-dialog').waitFor();
  await card(owner,'Open house').waitFor(wait);
  const own = card(owner,'Home check one');
  await own.getByRole('button',{name:'Back to your room',exact:true}).waitFor();
  await card(owner,'Open house').getByRole('link',{name:'Join room',exact:true}).click();
  await card(owner,'Open house').getByText('You are hosting a room. Leave it to join this one.',{exact:true}).waitFor();
  await shot(owner,'phone-2-owner-home');
  assert.equal(await owner.locator('body').getAttribute('data-view'),'room','The room is still running behind Home');

  at('the owner plans a room in their own time');
  const startsAt = new Date(Math.ceil((Date.now()+20*60_000)/60_000)*60_000);
  const london = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/London',dateStyle:'short',timeStyle:'short'}).format(startsAt).replace(' ','T');
  await owner.locator('#plan-room summary').click();
  await owner.getByText('Times are in Europe/London. You can change the time zone under People.',{exact:true}).waitFor();
  await owner.locator('#plan-title').fill('Home check one');
  await owner.locator('#plan-when').fill(london);
  await owner.getByRole('button',{name:'Put it on Home',exact:true}).click();
  at('the planner confirms the room was published');
  await owner.getByText('It is on Home.',{exact:true}).waitFor(wait);
  at('the owner sees the planned room in London time');
  const ownedPlan=plan(owner,'Home check one');
  await ownedPlan.waitFor(wait);
  assert.equal(await ownedPlan.locator('.directory-room-presence').textContent(),'Your room · '+await said(owner,startsAt,'Europe/London'));
  await plan(owner,'Home check one').getByRole('button',{name:'Take down',exact:true}).waitFor();
  await shot(owner,'phone-3-planned-by-owner');
  await own.getByRole('button',{name:'Back to your room',exact:true}).click();
  await owner.locator('#room-home-dialog').waitFor({state:'hidden'});
  report.checked.push('The owner opened Home from their own room, could not join another room while hosting, planned a room there and went back by their own card.');

  at('the follower reads the time in New York, then Tokyo');
  await refresh(visitor);
  const planned = plan(visitor,'Home check one');
  await planned.getByText('You follow Ada · '+await said(visitor,startsAt,'America/New_York'),{exact:true}).waitFor(wait);
  assert.equal(await planned.locator('.directory-plan-badge').textContent(),'Planned');
  assert.notEqual(await said(visitor,startsAt,'America/New_York'),await said(owner,startsAt,'Europe/London'));
  await planned.scrollIntoViewIfNeeded();
  await shot(visitor,'phone-4-planned-new-york');
  await tab(visitor,'people').click();
  assert.equal(await visitor.locator('#person-zone').inputValue(),'','Until chosen, the time zone follows the device');
  await visitor.locator('#person-zone').selectOption('Asia/Tokyo');
  await shot(visitor,'phone-5-time-zone');
  await tab(visitor,'home').click();
  await planned.getByText('You follow Ada · '+await said(visitor,startsAt,'Asia/Tokyo'),{exact:true}).waitFor(wait);
  await visitor.reload();
  await plan(visitor,'Home check one').getByText('You follow Ada · '+await said(visitor,startsAt,'Asia/Tokyo'),{exact:true}).waitFor(wait);
  report.checked.push('The same planned room read as London time for the owner, New York time for the follower, then Tokyo time once the follower chose that zone under People, and still after a reload.');

  at('Remind me');
  const remind = plan(visitor,'Home check one').getByRole('button',{name:'Remind me',exact:true});
  assert.equal(await remind.getAttribute('aria-pressed'),'false');
  await remind.click();
  await plan(visitor,'Home check one').getByRole('button',{name:'Reminder set',exact:true}).waitFor();
  await plan(visitor,'Home check one').getByText('When a room with this title opens, it will be at the top of Home in this browser.',{exact:true}).waitFor();
  await card(visitor,'Home check one').getByText(/^You asked for a reminder · You follow Ada · /).waitFor(wait);
  assert.equal((await titles(visitor))[0],'Home check one');
  await plan(visitor,'Home check one').scrollIntoViewIfNeeded();
  await shot(visitor,'phone-6-reminder');
  report.checked.push('Remind me marked the planned room in the follower\'s browser; with the time near and the owner live, the matching room said so at the top of Home.');

  at('a room kept off Home reaches the follower only');
  const owner2 = await open(ada);
  await start(owner2,'Just us',{listed:false});
  await tab(owner2,'people').click();
  await owner2.locator('#directory-review').click();
  await shown(visitor,'Just us',true);
  await card(visitor,'Just us').getByText(/You follow Ada · For followers · /).waitFor();
  assert.equal(await card(visitor,'Just us').getByText(/You asked for a reminder/).count(),0,'A different room by the same owner is not promoted');
  await card(visitor,'Home check one').getByText(/^You asked for a reminder · /).waitFor(wait);

  await card(visitor,'Just us').scrollIntoViewIfNeeded();
  await shot(visitor,'phone-7-for-followers');
  const outsider = await open(sam);
  await tab(outsider,'home').click().catch(() => {});
  await refresh(outsider);
  await card(outsider,'Home check one').waitFor(wait);
  assert.equal(await card(outsider,'Just us').count(),0,'A stranger does not see the room');
  await card(visitor,'Just us').locator('.directory-ask > button').filter({hasText:/^Join room$/}).click(wait);
  await inRoom(visitor,'Just us');
  assert.equal(await asked(owner2,'Kit9').getByRole('button',{name:'Accept',exact:true}).count(),0,'The owner was not asked');
  report.checked.push('The owner started a room kept off Home. It appeared on the follower\'s Home marked For followers, the follower went in with one press, and a stranger never saw it.');

  at('removing the follower takes the room off their Home');
  await owner2.getByRole('button',{name:'Remove Kit9',exact:true}).click();
  await owner2.locator('#people-followers').waitFor({state:'hidden'});
  await owner2.locator('#directory-review').click();
  const visitor2 = await open(kit);
  await card(visitor2,'Home check one').waitFor(wait);
  await shown(visitor2,'Just us',false);
  report.checked.push('After the owner removed the follower, the room left the follower\'s Home.');

  at('the owner takes the plan down');
  await tab(owner,'home').click();
  await plan(owner,'Home check one').getByRole('button',{name:'Take down',exact:true}).click(wait);
  await owner.getByText('Taken down.',{exact:true}).waitFor(wait);
  await refresh(visitor2);
  await visitor2.locator('#directory-plans-section').waitFor({state:'hidden',...wait});
  assert.equal(await card(visitor2,'Home check one').getByText(/You asked for a reminder/).count(),0,'A removed plan no longer promotes its room');

  at('what the coordinator could read');
  const keysOf = page => page.evaluate(() => new Promise((resolve,reject) => {
    const open = indexedDB.open('same-end-person',1);
    open.onupgradeneeded = () => open.transaction.abort();
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const get = open.result.transaction('person').objectStore('person').get('me');
      get.onerror = () => { reject(get.error); open.result.close(); };
      get.onsuccess = () => { resolve([get.result?.publicKey,get.result?.sealPublic,get.result?.timeZone]); open.result.close(); };
    };
  }));
  const [[ownerKey],[followerKey,followerSeal,followerZone]] = await bounded(Promise.all([keysOf(owner),keysOf(visitor2)]),'reading local person keys');
  assert.equal(followerZone,'Asia/Tokyo','The time zone is saved with the person');
  await bounded(Promise.all(trafficReads.slice()),'collecting completed coordinator replies');
  const all = traffic.join('\n');
  assert.ok(all.includes(ownerKey),'The owner\'s key is public');
  assert.equal(all.includes(followerKey),false,'The follower\'s key never reached the coordinator');
  assert.equal(all.includes(followerSeal),false,'Nor did the follower\'s sealing key');
  assert.equal(all.includes('Asia/Tokyo'),false,'Nor did their time zone');
  assert.equal(all.includes('same-end-reminders') || directoryCalls.some(call => /remind/i.test(JSON.stringify(call.body ?? ''))),false,'A reminder is not sent anywhere');
  const published = directoryCalls.filter(call => call.action === 'followers' && call.status === 200);
  const lookups = directoryCalls.filter(call => call.action === 'followed');
  assert.ok(published.length >= 2 && published.filter(call => call.body.handles.length).every(call => call.who === 'owner'),'Only the owner published handles');
  assert.ok(published.some(call => call.body.handles.length === 1) && published.at(-1).body.handles.length === 0,'One handle while Kit followed, none after removal');
  assert.ok(lookups.length > 0 && lookups.every(call => call.who === 'follower' &&
    Object.keys(call.body).sort().join() === 'action,handles' && call.body.handles.length === 2 &&
    call.body.handles.every(handle => /^[A-Za-z0-9_-]{11}$/.test(handle))),
    'Discovery sent only rotating handles, with no owner or follower identifiers');
  assert.ok(lookups.some(call => call.data.rooms?.some(room => room.title === 'Just us')) && !directoryCalls.some(call => call.action === 'GET' && call.data.rooms?.some(room => room.title === 'Just us')),
    'The room was never in the public list');
  const plans = directoryCalls.filter(call => call.action === 'plan');
  assert.equal(plans.length,1);
  assert.equal(plans[0].body.plan.atMs,startsAt.getTime(),'The plan carries the instant, not a local time');
  assert.equal(JSON.stringify(plans[0].body).includes('Europe/London'),false,'The planner\'s time zone is not sent');
  report.checked.push('The coordinator saw the owner\'s key, the plan as an instant and opaque daily handles. It never saw the follower\'s keys, anyone\'s time zone or a reminder.');
  report.passed = true;
} catch (error) {
  report.failure = {stage,message:String(error?.message || error).split('\n').slice(0,4).join(' ').slice(0,480)};
} finally {
  if (service.server.listening) await bounded(service.close(),'closing the coordinator').catch(error => {
    report.passed = false;
    report.failure ??= {stage:'server cleanup',message:String(error?.message || error)};
  });
  if (browser) await bounded(browser.close(),'closing the browser').catch(error => {
    report.passed = false;
    report.failure ??= {stage:'browser cleanup',message:String(error?.message || error)};
  });
}
console.log(JSON.stringify(report));
process.exit(report.passed ? 0 : 1);

// Run after npm run build. An owner, a follower and a stranger in separate browser contexts; synthetic text only.
// FOLLOW_SCREENSHOTS=/absolute/dir node checks/follow-browser.mjs
import assert from 'node:assert/strict';
import {isAbsolute,join} from 'node:path';
import {chromium,firefox,webkit} from 'playwright';
import {createControlServer} from '../server.mjs';

const screenshots = process.env.FOLLOW_SCREENSHOTS;
assert.ok(!screenshots || isAbsolute(screenshots),'Screenshot directory must be an absolute path');
const engine = process.env.FOLLOW_ENGINE ?? 'chromium';
const browserType = {chromium,firefox,webkit}[engine];
assert.ok(browserType,'Select chromium, firefox or webkit');
const launch = {headless:true,...(engine === 'chromium'
  ? (process.env.PILOT_BROWSER ? {executablePath:process.env.PILOT_BROWSER} : {channel:'chrome'}) : {})};
const service = createControlServer({testMode:true,iceServers:[]});
const report = {engine,passed:false,checked:[]};
const wait = {timeout:40_000};
const traffic = [];
const directoryReplies = [], trafficReads = [];
let browser, stage = 'start';
const at = label => {
  stage = label;
  if (process.env.FOLLOW_STAGES === '1') console.error(stage);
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
const asked = (page,name) => page.locator('#directory-requests article.join-request').filter({has:page.getByRole('heading',{name,exact:true})});
const listed = (page,list) => page.locator(`#people-${list}-list li > span:first-child`).allTextContents();
const inRoom = (page,title) => page.waitForFunction(expected => document.body.dataset.view === 'room' &&
  document.querySelector('#unified-room-name')?.textContent === expected,title,wait);

async function nickname(page,name) {
  await tab(page,'people').click();
  await page.getByRole('button',{name:'Pick a nickname',exact:true}).click();
  await page.locator('#person-nickname').fill(name);
  await page.getByRole('button',{name:'Save',exact:true}).click();
  await page.getByText(`You are ${name}.`,{exact:true}).waitFor();
}
async function startAskFirst(page,title) {
  await tab(page,'room').click();
  await page.locator('#entry-room-name').fill(title);
  // A new room is private until its owner gives the undertaking (ADR-127). Asking first needs a listed room.
  assert.ok(!await page.locator('#entry-public').isChecked(),'A new room is private unless the owner says otherwise');
  const settings=page.locator('.se-setup');
  if(!await settings.evaluate(el=>el.open))await settings.locator('summary').click();
  await page.locator('#entry-undertaking').check();
  await page.locator('#entry-public').check();
  await page.locator('#start-chat').click();
  await inRoom(page,title);
}
async function askToFollow(page,title,host) {
  await tab(page,'home').click();
  await page.locator('#directory-refresh').click();
  const ask = card(page,title).locator('.directory-ask > button');
  await ask.filter({hasText:/^Ask to follow$/}).click(wait);
  await card(page,title).getByText(`Follow ${host}`,{exact:true}).waitFor();
  return card(page,title);
}

try {
  await new Promise((resolve,reject) => service.server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const origin = 'http://127.0.0.1:'+service.server.address().port;
  browser = await browserType.launch({...launch,timeout:20_000});
  // Each context is one person's own browser profile.
  const person = async who => {
    const context = await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844}});
    await context.route(/^https?:/,route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    // Everything any browser sends to or hears from the coordinator, to show afterwards what it could have read.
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
        directoryReplies.push({who,action:body?.action ?? request.method(),status:heard.status(),data:JSON.parse(raw)});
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

  at('an owner starts a room that asks first');
  const ada = await person('owner'), owner = await open(ada);
  await nickname(owner,'Ada');
  await startAskFirst(owner,'Follow check one');

  at('a visitor asks to follow');
  const kit = await person('follower'), visitor = await open(kit);
  await nickname(visitor,'Kit9');
  const first = await askToFollow(visitor,'Follow check one','Ada');
  assert.equal(await first.locator('input[name=name]').inputValue(),'Kit9','The request starts with the nickname');
  await first.locator('textarea[name=message]').fill('From the five-a-side');
  await shot(visitor,'phone-1-ask-to-follow');
  await first.getByRole('button',{name:'Send to the host',exact:true}).click();
  await first.locator('.directory-ask > button').filter({hasText:/^Asked to follow$/}).waitFor();
  await visitor.reload();
  await visitor.locator('#directory-pending').getByText('Waiting for the host.',{exact:true}).waitFor(wait);

  at('the owner accepts');
  await tab(owner,'people').click();
  await owner.locator('#directory-review').click();
  const request = asked(owner,'Kit9');
  await request.getByText('Wants to follow you',{exact:true}).waitFor(wait);
  await request.getByText('From the five-a-side',{exact:true}).waitFor();
  await shot(owner,'phone-2-wants-to-follow');
  await request.getByRole('button',{name:'Accept',exact:true}).click();
  await owner.getByText('Kit9 follows you now and can request entry to rooms you host without another approval.',{exact:true}).waitFor();
  await owner.waitForFunction(() => [...document.querySelectorAll('#people-followers-list li span')].some(node => node.textContent === 'Kit9'));
  report.checked.push('A visitor asked to follow and could still see the request after reloading. The owner accepted and saw the visitor under Following you.');

  at('the follower is let in and remembers the owner');
  await visitor.locator('#directory-refresh').click();
  await visitor.locator('#directory-pending').getByText('You follow Ada now. Your invitation is approved.',{exact:true}).waitFor(wait);
  await visitor.locator('#directory-pending').getByRole('button',{name:'Join room',exact:true}).click();
  await inRoom(visitor,'Follow check one');
  await tab(visitor,'people').click();
  assert.deepEqual(await listed(visitor,'following'),['Ada']);
  await visitor.getByRole('button',{name:'Report Ada',exact:true}).click();
  const personReport = visitor.locator('#report-dialog');
  await personReport.getByRole('heading',{name:'Report Ada',exact:true}).waitFor();
  await personReport.getByLabel('Something else',{exact:true}).check();
  await personReport.getByRole('button',{name:'Send report',exact:true}).click();
  await personReport.getByText('Sent to the site owner. Thank you.',{exact:true}).waitFor(wait);
  await personReport.getByRole('button',{name:'Close',exact:true}).click();
  report.checked.push('A follower reported a person successfully even though no owner key was configured.');
  const old = await kit.newPage();
  await old.route('**/api/config',async route => {
    const response = await route.fetch();
    const data = await response.json();
    delete data.report;
    await route.fulfill({response,json:data});
  });
  await old.goto(origin);
  await tab(old,'people').click();
  await old.getByRole('button',{name:'Unfollow Ada',exact:true}).waitFor(wait);
  assert.equal(await old.getByRole('button',{name:'Report Ada',exact:true}).count(),0,'Older coordinators do not advertise person reporting');
  await old.close();
  const oldRoomContext = await person('legacy host');
  const oldRoom = await oldRoomContext.newPage();
  await oldRoom.route('**/api/config',async route => {
    const response = await route.fetch();
    const data = await response.json();
    delete data.report;
    await route.fulfill({response,json:data});
  });
  await oldRoom.goto(origin);
  await nickname(oldRoom,'Legacy');
  await tab(oldRoom,'room').click();
  await oldRoom.locator('#entry-room-name').fill('Older coordinator check');
  await oldRoom.locator('#start-chat').click();
  await inRoom(oldRoom,'Older coordinator check');
  await oldRoom.locator('#chat-text').fill('A synthetic post');
  await oldRoom.locator('#chat-send').click();
  const oldPost = oldRoom.locator('#room-timeline .story-card').filter({hasText:'A synthetic post'});
  await oldPost.waitFor(wait);
  assert.equal(await oldPost.getByRole('button',{name:'Report this post'}).count(),0);
  await tab(oldRoom,'people').click();
  assert.equal(await oldRoom.getByRole('button',{name:'Report this room'}).isVisible(),false);
  await oldRoom.close();
  report.checked.push('With an older coordinator that does not advertise reporting, person, room and post report controls stayed hidden.');
  await shot(visitor,'phone-3-you-follow');
  await tab(visitor,'room').click();
  report.checked.push('The follower went in and now lists the owner under You follow, by the nickname the owner chose.');

  at('the next room needs no asking');
  const owner2 = await open(ada);
  await startAskFirst(owner2,'Follow check two');
  const again = await open(kit);
  await tab(again,'home').click();
  await again.locator('#directory-refresh').click();
  const join2 = card(again,'Follow check two').locator('.directory-ask > button');
  await join2.filter({hasText:/^Join room$/}).waitFor(wait);
  // The host is watching the match in another tab. Headless browsers can keep
  // every page visible, so exercise the document visibility gate explicitly.
  await owner2.evaluate(() => {
    Object.defineProperty(document,'hidden',{configurable:true,value:true});
    Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const startReplies = directoryReplies.length;
  const pressedAt = performance.now();
  await join2.filter({hasText:/^Join room$/}).click(wait);
  await inRoom(again,'Follow check two');
  report.followerJoinWaitMs = Math.round(performance.now()-pressedAt);
  assert.equal(await owner2.evaluate(() => document.hidden),true);
  assert.ok(directoryReplies.slice(startReplies).some(r => r.who==='owner' && r.action==='review' &&
    r.data.requests?.some(q => q.name==='Kit9' && q.status==='approved')), 'The hidden owner approved the sealed request');
  await owner2.evaluate(() => {
    delete document.hidden;
    delete document.visibilityState;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  assert.equal(await asked(owner2,'Kit9').getByRole('button',{name:'Accept',exact:true}).count(),0,'The owner was not asked again');
  report.checked.push('In the owner\'s next room with the host tab hidden, the follower pressed Join once and was let in by the owner\'s browser, with nothing for the owner to press.');

  at('a stranger is blocked');
  const mal = await person('stranger'), stranger = await open(mal);
  await nickname(stranger,'Mal');
  const third = await askToFollow(stranger,'Follow check two','Ada');
  await third.getByRole('button',{name:'Send to the host',exact:true}).click();
  await tab(owner2,'people').click();
  await owner2.locator('#directory-review').click();
  await asked(owner2,'Mal').getByRole('button',{name:'Block',exact:true}).click(wait);
  await owner2.getByText('Mal is blocked. Verified requests from that browser are turned away.',{exact:true}).waitFor();
  await owner2.waitForFunction(() => [...document.querySelectorAll('#people-blocked-list li span')].some(node => node.textContent === 'Mal'));
  assert.equal(await asked(owner2,'Mal').count(),0,'A blocked person leaves the list');
  await stranger.locator('#directory-refresh').click();
  const turnedAway = stranger.locator('#directory-pending .directory-card').filter({hasText:'The host declined this request.'});
  await turnedAway.getByRole('button',{name:'Dismiss',exact:true}).click(wait);
  const fourth = await askToFollow(stranger,'Follow check two','Ada');
  await fourth.getByRole('button',{name:'Send to the host',exact:true}).click();
  await owner2.locator('#directory-review').click();
  await stranger.locator('#directory-refresh').click();
  await stranger.locator('#directory-pending .directory-card').filter({hasText:'The host declined this request.'}).waitFor(wait);
  assert.equal(await asked(owner2,'Mal').count(),0,'A blocked person\'s later request never reaches the owner');
  await shot(owner2,'phone-4-people-lists');
  report.checked.push('A stranger was blocked; their second request was turned away by the owner\'s browser and never shown.');

  at('removing and unblocking');
  const owner3 = await open(ada);
  await startAskFirst(owner3,'Follow check three');
  await tab(owner3,'people').click();
  await owner3.getByRole('button',{name:'Remove Kit9',exact:true}).waitFor();
  await owner2.getByRole('button',{name:'Remove Kit9',exact:true}).click();
  await owner2.locator('#people-followers').waitFor({state:'hidden'});
  await owner2.getByRole('button',{name:'Unblock Mal',exact:true}).click();
  await owner2.locator('#people-blocked').waitFor({state:'hidden'});
  const kept = await owner.evaluate(() => new Promise((resolve,reject) => {
    const open = indexedDB.open('same-end-follows',1);
    open.onupgradeneeded = () => open.transaction.abort();
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const get = open.result.transaction('people').objectStore('people').getAll();
      get.onerror = () => { reject(get.error); open.result.close(); };
      get.onsuccess = () => { resolve(get.result.length); open.result.close(); };
    };
  }));
  assert.equal(kept,0,'Both changes were committed to the separate follows database');
  report.checked.push('The owner removed the follower and unblocked the stranger. Both changes were saved.');

  at('the removal also applies in an owner tab that was already open');
  const removedVisitor = await open(kit);
  const join3 = card(removedVisitor,'Follow check three').getByRole('button',{name:'Join room',exact:true});
  await join3.click(wait);
  await removedVisitor.locator('#directory-pending').getByText('Waiting for the host.',{exact:true}).waitFor(wait);
  await owner3.locator('#directory-review').click();
  await asked(owner3,'Kit9').getByRole('button',{name:'Accept',exact:true}).waitFor(wait);
  await owner3.locator('#people-followers').waitFor({state:'hidden'});
  assert.notEqual(await removedVisitor.locator('body').getAttribute('data-view'),'room');
  report.checked.push('An already-open owner tab required manual approval after removal in a different tab.');

  at('what the coordinator could read');
  const keyOf = page => page.evaluate(() => new Promise((resolve,reject) => {
    const open = indexedDB.open('same-end-person',1);
    open.onupgradeneeded = () => open.transaction.abort();
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const get = open.result.transaction('person').objectStore('person').get('me');
      get.onerror = () => { reject(get.error); open.result.close(); };
      get.onsuccess = () => { resolve(get.result?.publicKey); open.result.close(); };
    };
  }));
  const [ownerKey,followerKey,strangerKey] = await bounded(Promise.all([keyOf(owner3),keyOf(removedVisitor),keyOf(stranger)]),'reading local person keys');
  for (const key of [ownerKey,followerKey,strangerKey]) assert.match(key,/^[A-Za-z0-9_-]{43}$/);
  assert.equal(new Set([ownerKey,followerKey,strangerKey]).size,3);
  await bounded(Promise.all(trafficReads.slice()),'collecting completed coordinator replies');
  const all = traffic.join('\n');
  assert.ok(all.includes(ownerKey),'The owner\'s key is public: it is in the listing');
  assert.equal(all.includes(followerKey),false,'The follower\'s key never reached the coordinator');
  assert.equal(all.includes(strangerKey),false,'The stranger\'s key never reached the coordinator');
  const requests = traffic.filter(body => body.startsWith('{') && JSON.parse(body).action === 'request').map(body => JSON.parse(body));
  assert.equal(requests.length,5);
  assert.ok(requests.every(body => /^[A-Za-z0-9_-]{60,800}$/.test(body.sealed) && !('person' in body)),'Every request said who was asking only as ciphertext');
  assert.equal(new Set(requests.map(body => body.sealKey)).size,requests.length,'Each request used a key of its own');
  const tagged = field => directoryReplies.filter(reply => JSON.stringify(reply.data).includes(`"${field}":`));
  const commitments = tagged('tokenHash'), acceptances = tagged('followAcceptance');
  assert.ok(commitments.length > 0 && commitments.every(reply => reply.who === 'owner' && reply.action === 'review' && reply.status === 200),
    'Only authenticated owner review responses carry the token commitment');
  assert.ok(acceptances.length > 0 && acceptances.every(reply => reply.who === 'follower' && reply.action === 'status' &&
    reply.status === 200 && reply.data.status === 'approved' && /^[A-Za-z0-9_-]{85}[AQgw]$/.test(reply.data.followAcceptance)),
    'Only an approved requester checking its receipt gets the owner-signed acceptance');
  report.checked.push('Requesters’ stable keys stayed out of coordinator traffic. Five requests used five one-time keys, and response fields stayed scoped to the owner and approved requester.');
  report.passed = true;
} catch (error) {
  report.failure = {stage,message:String(error?.message || error).split('\n')[0].slice(0,260)};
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

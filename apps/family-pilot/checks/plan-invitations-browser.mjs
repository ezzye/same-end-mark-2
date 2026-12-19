// Run after npm run build. A host plans a room for invited people, a guest in another time zone replies and comes in
// with their own link, and a second browser with the same link stays out (ADR-138). Synthetic text only.
// INVITE_SHOTS=/absolute/dir INVITE_REPORT=/absolute/file.json node checks/plan-invitations-browser.mjs
import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {isAbsolute, join} from 'node:path';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';

const shots = process.env.INVITE_SHOTS, reportPath = process.env.INVITE_REPORT;
assert.ok((!shots || isAbsolute(shots)) && (!reportPath || isAbsolute(reportPath)), 'Use absolute paths');
const launch = {headless:true, ...(process.env.PILOT_BROWSER ? {executablePath:process.env.PILOT_BROWSER} : {channel:'chrome'})};
// Keep all rooms and plans in this disposable process, even on a Mac used for hosting.
const service = createControlServer({testMode:true, stateFile:'', createSecret:'', iceServers:[]});
const report = {passed:false, checked:[]};
const wait = {timeout:60_000};
const traffic = [];
let browser, stage = 'start';
const at = label => { stage = label; if (process.env.INVITE_STAGES === '1') console.error(label); };
const tab = (page, name) => page.locator(`#se-tabs [data-tab=${name}]`);
const shot = async (page, name) => {
  if (shots) await page.screenshot({path:join(shots, name + '.png'), mask:[page.locator('#invite-input:visible')]});
};
const safeError = error => String(error?.message ?? error)
  .replace(/#invite=[^\s"'<>]+/g, '#invite=[redacted]')
  .replace(/(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/g, '[redacted]')
  .slice(0, 600);
const plan = (page, title) => page.locator('#directory-plans .directory-plan-card').filter({has:page.getByRole('heading', {name:title, exact:true})});
const inRoom = (page, title) => page.waitForFunction(expected => document.body.dataset.view === 'room' &&
  document.querySelector('#unified-room-name')?.textContent === expected, title, wait);
const said = (page, atMs, timeZone) => page.evaluate(({instant, zone}) =>
  new Intl.DateTimeFormat(navigator.language, {timeZone:zone, weekday:'short', day:'numeric', month:'short', hour:'2-digit', minute:'2-digit', timeZoneName:'short'}).format(instant),
  {instant:atMs.getTime(), zone:timeZone});
const saved = async download => (await readFile(await download.path(), 'utf8')).replace(/\r\n /g, '');

try {
  await new Promise((resolve, reject) => service.server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + service.server.address().port;
  browser = await chromium.launch({...launch, timeout:20_000});
  const person = async (timezoneId, viewport = {width:390, height:844}) => {
    const context = await browser.newContext({serviceWorkers:'block', viewport, timezoneId, locale:'en-GB', acceptDownloads:true});
    await context.addInitScript(()=>{
      let copied='';
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
        writeText:async text=>{copied=text},readText:async()=>copied
      }});
    });
    await context.route(/^https?:/, route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    context.on('request', sent => { if (sent.postData()) traffic.push(sent.postData()); });
    context.on('requestfinished', request => {
      if (new URL(request.url()).pathname.startsWith('/api/')) void request.response().then(heard => heard.text()).then(raw => traffic.push(raw)).catch(() => {});
    });
    return context;
  };
  const open = async (context, href = origin) => {
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    await page.goto(href);
    await page.locator('#se-tabs').waitFor();
    return page;
  };

  at('the host picks a nickname and plans a room for invited people');
  const host = await open(await person('Europe/London'));
  await tab(host, 'people').click();
  await host.getByRole('button', {name:'Pick a nickname', exact:true}).click();
  await host.locator('#person-nickname').fill('Ada');
  await host.getByRole('button', {name:'Save', exact:true}).click();
  await host.getByText('You are Ada.', {exact:true}).waitFor();
  await tab(host, 'home').click();
  const startsAt = new Date(Math.ceil((Date.now() + 20 * 60_000) / 60_000) * 60_000);
  const london = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/London', dateStyle:'short', timeStyle:'short'}).format(startsAt).replace(' ', 'T');
  await host.locator('#plan-room summary').click();
  await host.getByRole('button', {name:'Put it on Home', exact:true}).waitFor();
  await host.locator('#plan-on-home').uncheck();
  await host.getByText('Only people you invite can see it. It stays until a day after its time. You can plan three at a time.', {exact:true}).waitFor();
  await host.locator('#plan-title').fill('Family quiz');
  await host.locator('#plan-when').fill(london);
  await host.getByRole('button', {name:'Plan it for invited people', exact:true}).click();
  await host.getByText('Planned. Invite people from its card above.', {exact:true}).waitFor(wait);
  const card = plan(host, 'Family quiz');
  await card.waitFor(wait);
  assert.equal(await card.locator('.directory-plan-badge').textContent(), 'Planned · invited only');
  report.checked.push('The host unticked Show it on Home and planned a room; their own Home showed it marked invited only.');

  at('nobody else sees it on Home');
  const stranger = await open(await person('Europe/London'));
  await tab(stranger, 'home').click();
  const [directory] = await Promise.all([
    stranger.waitForResponse(response => new URL(response.url()).pathname === '/api/directory' && response.request().method() === 'GET'),
    stranger.locator('#directory-refresh').click()
  ]);
  assert.equal(directory.ok(), true);
  const {plans} = await directory.json();
  assert.ok(Array.isArray(plans) && !plans.some(item => item.title === 'Family quiz'), 'Private plan missing from the public response');
  await stranger.locator('#directory-heading').waitFor();
  assert.equal(await stranger.locator('#directory-plans .directory-plan-card').count(), 0);
  report.checked.push('A stranger\'s Home did not show the planned room.');

  at('the host invites Mum and copies her invitation');
  await card.locator('.plan-guests summary').click();
  await card.getByLabel('Who is it for').fill('Mum');
  await card.getByRole('button', {name:'Add', exact:true}).click();
  const mum = card.locator('.plan-guest-list li[data-guest="Mum"]');
  await mum.waitFor(wait);
  await mum.getByText('Not sent yet', {exact:true}).waitFor();
  for (const name of ['WhatsApp', 'Messages', 'Email', 'Copy', 'Calendar file']) await mum.getByRole('button', {name, exact:true}).waitFor();
  const seenBefore = traffic.join('\n');
  await host.bringToFront();
  await mum.getByRole('button', {name:'Copy', exact:true}).click();
  await card.getByText('Copied. Paste it into a message.', {exact:true}).waitFor();
  await mum.getByText('Ready to send. No reply yet', {exact:true}).waitFor();
  const message = await host.evaluate(() => navigator.clipboard.readText());
  const link = message.split('\n').at(-1);
  assert.equal(new URL(link).origin, origin);
  assert.ok(/^#invite=[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{43}$/.test(new URL(link).hash), 'A personalised invitation was copied');
  const ticket = link.split('.').at(-1);
  assert.ok(message.startsWith(`Ada invites you to “Family quiz” on Same End, ${await said(host, startsAt, 'Europe/London')}.`), 'Copied message starts with the host, event and local time');
  assert.equal(seenBefore.includes(ticket) || seenBefore.includes('Mum'), false, 'Neither the guest\'s name nor her ticket went to the coordinator');
  const [hostFile] = await Promise.all([host.waitForEvent('download'), mum.getByRole('button', {name:'Calendar file', exact:true}).click()]);
  assert.equal(hostFile.suggestedFilename(), 'Same End Family quiz.ics');
  const calendarStamp = date => date.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const stamp = calendarStamp(startsAt), end = calendarStamp(new Date(startsAt.getTime() + 2 * 60 * 60_000));
  const entry = await saved(hostFile);
  assert.ok(entry.includes('DTSTART:' + stamp) && entry.includes('SUMMARY:Family quiz') && entry.includes('URL:' + link), 'The calendar file carries the time and Mum\'s own link');
  const [plannerFile] = await Promise.all([host.waitForEvent('download'), card.getByRole('button', {name:'Add to my calendar', exact:true}).click()]);
  const plannerEntry = await saved(plannerFile);
  assert.ok(plannerEntry.includes('DTEND:' + end) && plannerEntry.includes('DTSTART:' + stamp) && plannerEntry.includes('TRIGGER:-PT15M'));
  assert.ok(!plannerEntry.includes('#invite=') && !plannerEntry.includes(ticket), 'The planner’s calendar does not contain a guest’s admission link');
  const box = await mum.getByRole('button', {name:'Send', exact:true}).boundingBox();
  assert.ok(box.height >= 40, 'Send is big enough to press on a phone');
  assert.equal(await host.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'Nothing scrolls sideways on a phone');
  await card.scrollIntoViewIfNeeded();
  await shot(host, 'phone-1-host-invites');
  report.checked.push('The host added a guest by name and copied her invitation: a message with the time and a link of her own. The calendar file held the same time and link. Her name and ticket stayed in the host\'s browser.');

  at('a pasted planned-room link opens on Home without joining or sending a reply');
  await stranger.locator('#invite-input').fill(link);
  await stranger.locator('#join').click();
  await stranger.locator('#invitation-dialog').getByRole('heading', {name:'Family quiz', exact:true}).waitFor(wait);
  await stranger.locator('#invitation-close').click();
  assert.equal(new URL(stranger.url()).hash, '');
  report.checked.push('Home accepted the pasted invitation without using its one-browser admission.');

  at('Mum opens her invitation in New York');
  const guest = await open(await person('America/New_York'), link);
  const dialog = guest.locator('#invitation-dialog');
  assert(await guest.locator('#sample-card').evaluate(card=>card.hidden));
  await dialog.getByRole('heading', {name:'Family quiz', exact:true}).waitFor(wait);
  assert.equal(await dialog.locator('#invitation-when').textContent(), 'Ada invites you · ' + await said(guest, startsAt, 'America/New_York'));
  await dialog.getByText('When the room opens, Come in appears here. Keep this link: it is your way in, once, from this browser.', {exact:true}).waitFor();
  assert.equal(await dialog.getByRole('button', {name:'Come in', exact:true}).isVisible(), false);
  const [guestFile] = await Promise.all([guest.waitForEvent('download'), dialog.getByRole('button', {name:'Add to calendar', exact:true}).click()]);
  assert.ok((await saved(guestFile)).includes('DTSTART:' + stamp));
  const google = new URL(await dialog.getByRole('link', {name:'Google Calendar', exact:true}).getAttribute('href'));
  assert.deepEqual([google.hostname, google.searchParams.get('text'), google.searchParams.get('dates')], ['calendar.google.com', 'Family quiz', stamp + '/' + end]);
  assert.ok(google.searchParams.get('location') === link && google.searchParams.get('details').includes(link), 'Guest Google Calendar entry carries the correct link');
  await dialog.getByRole('button', {name:'Going', exact:true}).click();
  await dialog.getByText('Give your name so they know who replied.', {exact:true}).waitFor();
  await dialog.getByLabel('Your name').fill('Shirl');
  await dialog.getByRole('button', {name:'Going', exact:true}).click();
  await dialog.getByText('Ada will see that you are going.', {exact:true}).waitFor(wait);
  await shot(guest, 'phone-2-guest-invitation');
  report.checked.push('The guest opened her link in New York and saw the room\'s time in her own zone, added it to a calendar, and replied Going under her own name.');

  at('the host sees the reply');
  await card.locator('.plan-guests summary').click();
  await card.locator('.plan-guests summary').click();
  await mum.getByText('Going, as Shirl', {exact:true}).waitFor(wait);
  await card.getByText('Invite people · 1 invited, 1 going', {exact:true}).waitFor();
  await card.scrollIntoViewIfNeeded();
  await shot(host, 'phone-3-host-sees-reply');
  report.checked.push('The host\'s guest list showed Going, as Shirl.');

  at('the host starts the room and the guest comes in');
  await tab(host, 'room').click();
  await host.locator('#entry-room-name').fill('Family quiz');
  await host.locator('#start-chat').click();
  await inRoom(host, 'Family quiz');
  const enter = dialog.getByRole('button', {name:'Come in', exact:true});
  await enter.waitFor(wait);
  await dialog.getByText('The room is open.', {exact:true}).waitFor();
  await shot(guest, 'phone-4-guest-room-open');
  await enter.click();
  await inRoom(guest, 'Family quiz');
  at('the host keeps the calendar name locally and the guest follows automatically');
  await host.waitForFunction(()=>[...document.querySelectorAll('#people-followers-list li span')].some(node=>node.textContent==='Mum'),null,wait);
  await guest.waitForFunction(()=>document.querySelector('#people-following-list li'),null,wait);
  report.checked.push('The host saved Mum under the private calendar label and her browser followed the host.');
  report.checked.push('With no further press from the host, starting a room near the planned time let the guest in: Come in appeared on her open invitation and took her into the room.');

  at('the same link in another browser stays out, and her own browser can come back');
  const other = await open(await person('Europe/London'), link);
  await other.locator('#invitation-dialog').getByRole('button', {name:'Come in', exact:true}).click(wait);
  await other.waitForFunction(() => !document.querySelector('#home-ended-notice')?.hidden &&
    document.querySelector('#home-ended-notice')?.textContent.includes('invitation has been used'), null, wait);
  assert.notEqual(await other.locator('body').getAttribute('data-view'), 'room');
  await guest.reload();
  await inRoom(guest, 'Family quiz');
  report.checked.push('A second browser with the guest\'s link was told the invitation had been used. The guest reloaded and was still in.');

  at('a late guest gets their own door, and an unused invitation can be withdrawn');
  await tab(host, 'home').click();
  await card.waitFor(wait);
  if (!await card.locator('.plan-guests').evaluate(element => element.open)) await card.locator('.plan-guests summary').click();
  const addWhileOpen = async name => {
    await host.bringToFront();
    await card.getByLabel('Who is it for').fill(name);
    await card.getByRole('button', {name:'Add', exact:true}).click();
    const row = card.locator('.plan-guest-list li').filter({has:host.getByText(name, {exact:true})});
    await row.getByRole('button', {name:'Copy', exact:true}).click(wait);
    await row.getByText('Ready to send. No reply yet', {exact:true}).waitFor();
    const url = (await host.evaluate(() => navigator.clipboard.readText())).split('\n').at(-1);
    assert.ok(new URL(url).origin === origin && /^#invite=/.test(new URL(url).hash) && url !== link, 'Each guest receives a distinct local fixture invitation');
    const visitor = await open(await person('Europe/London'), url);
    await visitor.getByRole('button', {name:'Come in', exact:true}).waitFor(wait);
    return {row, visitor, url};
  };
  const pageLookup = request => new URL(request.url()).pathname === '/api/page' &&
    request.method() === 'POST' && request.postDataJSON()?.action === 'viewer';
  const proveUnusedIsClosed = async ({visitor, url}, remove, duringPageLookup) => {
    const observed = {pageResponses:[], invitationResponses:[], receivedRoomWelcome:false};
    const watchSocket = socket => socket.on('framereceived',({payload}) => {
      if (typeof payload !== 'string') return;
      try { if (JSON.parse(payload)?.type === 'welcome') observed.receivedRoomWelcome = true; } catch {}
    });
    const record = response => {
      const request = response.request();
      if (pageLookup(request)) observed.pageResponses.push(response.status());
      if (new URL(request.url()).pathname === '/api/directory' && request.method() === 'POST' && request.postDataJSON()?.action === 'invitation')
        observed.invitationResponses.push(response.status());
    };
    visitor.on('response',record);
    visitor.on('websocket',watchSocket);
    let resumePageLookup;
    try {
      if (duringPageLookup) {
        // The invitation is valid at the click. Hold only the subsequent room lookup until cancellation commits.
        const gate = new Promise(resolve => { resumePageLookup = resolve; });
        await visitor.route('**/api/page',async route => {
          if (pageLookup(route.request())) await gate;
          await route.fallback();
        });
        await Promise.all([
          visitor.waitForRequest(pageLookup,wait),
          visitor.getByRole('button',{name:'Come in',exact:true}).click()
        ]);
        await remove();
        resumePageLookup();
      } else {
        await remove();
        // The invitation may already have refreshed and shown the withdrawal notice.
        await visitor.locator('#invitation-enter').evaluate(button => { if (!button.hidden) button.click(); });
      }
      const result = await visitor.waitForFunction(() => {
        const dialog = document.querySelector('#invitation-dialog'), notice = document.querySelector('#home-ended-notice');
        if (dialog?.open && dialog.querySelector('#invitation-state')?.textContent.includes('no longer available')) return 'invitation';
        if (notice && !notice.hidden && /unavailable|no longer available|has ended|new invitation/i.test(notice.textContent)) return 'home';
        if (document.body.dataset.view === 'room') return 'entered';
        return false;
      },null,{...wait,polling:200});
      assert.notEqual(await result.jsonValue(),'entered','The withdrawn or cancelled invitation admitted its guest');
      if (duringPageLookup) assert.ok(observed.pageResponses.length && observed.pageResponses.every(status => status === 403),'The room lookup rejected the delayed admission');
      assert.equal(observed.receivedRoomWelcome,false,'The coordinator never admitted this guest');
      const fresh = await open(await person('Europe/London'),url);
      await fresh.locator('#invitation-state').filter({hasText:'no longer available'}).waitFor(wait);
      assert.equal(await fresh.getByRole('button',{name:'Come in',exact:true}).isVisible(),false);
      await fresh.context().close();
    } catch (error) {
      // Keep diagnostics usable in release reports without including URLs, credentials, guest names or message bodies.
      const ui = await visitor.evaluate(() => {
        const dialog=document.querySelector('#invitation-dialog'), notice=document.querySelector('#home-ended-notice');
        const tuneIn=document.querySelector('#tune-in');
        return {
          documentView:document.body.dataset.view,
          dialogOpen:!!dialog?.open,
          doorVisible:!!document.querySelector('#invitation-enter')?.getClientRects().length,
          invitationGone:dialog?.querySelector('#invitation-state')?.textContent.includes('no longer available'),
          homeNoticeVisible:!!notice?.getClientRects().length,
          homeNoticeGone:/unavailable|no longer available|has ended/i.test(notice?.textContent??''),
          tuneInState:tuneIn?.dataset?.state,
          documentVisible:!document.hidden
        };
      }).catch(() => ({pageClosed:true}));
      report.doorFailure = {...observed,...ui};
      throw error;
    } finally {
      resumePageLookup?.();
      visitor.off('response',record);
      visitor.off('websocket',watchSocket);
    }
  };
  const withdrawn = await addWhileOpen('Guest Willow');
  at('withdrawing an invitation before the guest clicks the already-open door');
  await proveUnusedIsClosed(withdrawn,async () => {
    await withdrawn.row.getByRole('button',{name:'Remove',exact:true}).click();
    await withdrawn.row.waitFor({state:'detached'});
  },false);
  report.checked.push('An invitation created after the room opened offered Come in. Withdrawal closed both the already-open door and a fresh visit.');

  at('taking down the plan between the guest’s click and the room lookup');
  const unused = await addWhileOpen('Guest Fern');
  await proveUnusedIsClosed(unused,async () => {
    await card.getByRole('button',{name:'Take down',exact:true}).click();
    await card.waitFor({state:'detached'});
  },true);
  report.checked.push('Cancelling the plan while a guest was entering rejected the pending room lookup, explained the denial, and closed the invitation for a fresh browser.');

  at('what the coordinator could read');
  const all = traffic.join('\n');
  assert.equal(['Mum','Shirl','Guest Willow','Guest Fern'].some(name => all.includes(name)), false, 'The coordinator saw neither the host\'s name for the guest nor the name she replied with');
  report.checked.push('Nothing sent to or from the coordinator contained either name.');
  report.passed = true;
} catch (error) {
  report.failure = {stage, message:safeError(error)};
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  await service.close();
  if (reportPath) await writeFile(reportPath, JSON.stringify(report, null, 1));
  console.log(JSON.stringify(report));
}

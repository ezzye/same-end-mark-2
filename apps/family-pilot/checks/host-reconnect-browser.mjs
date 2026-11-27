// The same visible text-room journey runs against loopback or an explicitly pinned release.
// Only the host's coordinator connection is interrupted. No network interface is changed.
import {clickChatPost} from './test-nickname.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';
import {createControlServer} from '../server.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';

const {
  PILOT_BROWSER: executablePath, PILOT_BROWSER_VERSION: version, HOST_RECONNECT_REPORT: output,
  HOST_RECONNECT_LIVE_SHA: sourceCommit, HOST_RECONNECT_APP_SHA256: appHash,
} = process.env;
assert(executablePath?.startsWith('/') && version && output?.startsWith('/'), 'Set the browser, version and fresh absolute report path');
assert(sourceCommit ? /^[a-f0-9]{40}$/.test(sourceCommit) && /^[a-f0-9]{64}$/.test(appHash) : !appHash,
  'Production requires the exact source commit and SHA-256 of the deployed bundle');
await writeFile(output, '{"state":"running"}\n', {flag: 'wx', mode: 0o600});

const result = {mode: sourceCommit ? 'production' : 'loopback', sourceCommit, appHash, browser: version, checks: {}};
const errors = [];
const contexts = [];
const pages = [];
let stage = 'setup', control, owned, hostConnection, unavailable = false;
let rejected = 0, creates = 0, fixtureRoom;
const sanitize = error => String(error?.message ?? error).split('\n')[0]
  .replace(/(?:https?|wss?):\/\/[^\s)]+/g, '[URL]').replace(/[A-Za-z0-9_-]{22,}/g, '[id]').slice(0, 180);
const waitFor = (page, fn, arg, timeout = 20000) => page.waitForFunction(fn, arg, {timeout});
const chatReady = page => waitFor(page, () =>
  /^1 chat connection/.test(document.querySelector('#chat-status')?.textContent ?? '') &&
  !document.querySelector('#chat-send')?.disabled);
const saw = (page, words) => waitFor(page, text =>
  [...document.querySelectorAll('#room-timeline > li')].some(row => row.textContent.includes(text)), words);
const send = async (page, text) => {
  await page.locator('#chat-text').fill(text);
  await clickChatPost(page);
};
const status = (page, text, timeout) => waitFor(page, expected =>
  document.querySelector('#room-status')?.textContent === expected, text, timeout);

try {
  let base = 'https://www.sameend.com/';
  if (!sourceCommit) {
    control = createControlServer({testMode: true, maxRooms: 1, iceServers: []});
    await new Promise((resolve, reject) => {
      control.server.once('error', reject);
      control.server.listen(0, '127.0.0.1', resolve);
    });
    base = `http://127.0.0.1:${control.server.address().port}/`;
  }
  let coordinator = base;
  if (sourceCommit) {
    const release = await fetch(base, {redirect: 'error', signal: AbortSignal.timeout(12000)});
    assert(release.ok, 'Could not verify production index');
    const html = await release.text();
    assert(html.includes(`<meta name="same-end-source-commit" content="${sourceCommit}">`), 'Unexpected public source commit');
    const controlOrigin = html.match(/<meta name="same-end-control-origin" content="(https:\/\/[^"/]+)">/)?.[1];
    assert(controlOrigin, 'Missing production coordinator origin');
    coordinator = controlOrigin;
  }
  const configResponse = await fetch(new URL('/api/config', coordinator), {
    redirect: 'error', signal: AbortSignal.timeout(12000), headers: {origin: new URL(base).origin},
  });
  assert(configResponse.ok, 'Could not verify coordinator configuration');
  const config = await configResponse.json();
  assert.equal(config.testMode, !sourceCommit);
  assert.equal(config.chatRoomProfile, 'semk2-room/1');
  const signaling = new URL(config.signalUrl || config.signalPath, base);
  if (!config.signalUrl) signaling.protocol = signaling.protocol === 'https:' ? 'wss:' : 'ws:';
  assert.equal(signaling.protocol, sourceCommit ? 'wss:' : 'ws:');

  owned = await launchOwnedBrowser({executablePath, version, label: 'host-reconnect', autoplayPolicy: 'user-gesture-required'});
  async function open(isHost, href = base) {
    const context = await owned.browser.newContext({
      viewport: isHost ? {width: 1200, height: 860} : {width: 390, height: 844},
      isMobile: !isHost, hasTouch: !isHost, serviceWorkers: 'block',
    });
    contexts.push(context);
    await context.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return route.continue();
      if (request.method() === 'POST' && url.origin === new URL(coordinator).origin) {
        if (url.pathname === '/api/rooms' && isHost && creates === 0) {
          creates++;
          return route.continue();
        }
        if (url.pathname === '/api/socket-ticket') {
          if (isHost && unavailable) {
            rejected++;
            return route.abort('internetdisconnected');
          }
          return route.continue();
        }
        if (url.pathname === '/api/directory') {
          const body = request.postDataJSON();
          if ((body.action === 'listing' && body.listed === false && isHost && body.roomId === fixtureRoom) ||
              ['direct-status', 'cover-status'].includes(body.action) ||
              (body.action === 'review' && !Object.hasOwn(body, 'id') && !Object.hasOwn(body, 'decision'))) {
            return route.continue();
          }
          errors.push('Blocked unexpected directory action: ' + body.action);
          return route.abort();
        }
      }
      errors.push('Blocked unexpected write to ' + url.pathname);
      return route.abort();
    });
    await context.routeWebSocket('**/*', async socket => {
      const url = new URL(socket.url());
      if (url.origin !== signaling.origin || url.pathname !== signaling.pathname) {
        errors.push('Blocked unexpected websocket');
        return socket.close({code: 1008});
      }
      if (isHost && unavailable) {
        rejected++;
        return socket.close({code: 1012});
      }
      const server = socket.connectToServer();
      if (isHost) hostConnection = {socket, server};
    });
    const page = await context.newPage();
    pages.push(page);
    page.setDefaultTimeout(12000);
    page.on('pageerror', error => errors.push(sanitize(error)));
    if (isHost) await page.clock.install();
    const bundle = sourceCommit ? page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.origin === new URL(base).origin && /^\/app-[a-f0-9]{16}\.js$/.test(url.pathname);
    }) : undefined;
    await page.goto(href);
    if (sourceCommit) {
      assert.equal(await page.locator('meta[name="same-end-source-commit"]').getAttribute('content'), sourceCommit);
      assert.equal(createHash('sha256').update(await (await bundle).body()).digest('hex'), appHash);
      result.checks.deployedBytes = true;
    }
    return page;
  }

  stage = 'create one unlisted room';
  const host = await open(true);
  const reconnect = host.locator('#host-reconnect');
  assert.equal(await reconnect.count(), 1);
  if (!await host.locator('#start-chat').isVisible()) {
    await host.getByRole('button', {name: 'Start a room', exact: true}).click();
  }
  await host.locator('#entry-public').uncheck();
  await host.locator('#start-chat').click();
  await waitFor(host, () => !!document.querySelector('#invite-output')?.value);
  const invite = await host.locator('#invite-output').inputValue();
  fixtureRoom = new URLSearchParams(new URL(invite).hash.slice(1)).get('room');
  assert(fixtureRoom, 'The fixture must have a room ID');
  await status(host, 'Hosting');
  assert.equal(await reconnect.isVisible(), false);
  assert(await host.locator('#moments-start').isVisible());

  stage = 'join from the original invitation and exchange initial posts';
  const guest = await open(false, invite);
  await chatReady(guest);
  await chatReady(host);
  await send(host, 'Host connection check before the interruption.');
  await saw(guest, 'Host connection check before the interruption.');
  await send(guest, 'Guest reply before the interruption.');
  await saw(host, 'Guest reply before the interruption.');
  result.checks.initialChat = true;

  async function interrupt(draft) {
    await host.locator('#chat-text').fill(draft);
    const before = rejected;
    unavailable = true;
    const active = hostConnection;
    assert(active, 'No host coordinator connection to interrupt');
    // Close both legs of the test proxy. A non-recoverable RTC close code keeps
    // an old peer lane from making a subsequent chat exchange look like recovery.
    await Promise.all([active.socket.close({code: 4001}), active.server.close({code: 4001})]);
    await waitForRejected(before + 1);
    await reconnect.waitFor({state: 'visible'});
    await status(host, 'Disconnected · retrying');
    if (control) {
      assert.equal(await host.evaluate(() => window.sameEndPilotTest.snapshot().role), null);
      result.checks.retryableWithoutSessionRole = true;
    }
    assert.equal(await reconnect.and(host.getByRole('button', {name: 'Reconnect room', exact: true})).count(), 1);
    assert.equal(await host.locator('#chat-text').inputValue(), draft);
    return before;
  }

  async function waitForRejected(total) {
    for (let attempts = 0; rejected < total && attempts < 100; attempts++) await sleep(40);
    assert(rejected >= total, `Expected at least ${total} failed coordinator attempts, observed ${rejected}`);
  }

  async function restored(draft, guestReply) {
    await status(host, 'Hosting', 7000);
    await reconnect.waitFor({state: 'hidden'});
    assert(await host.locator('#invite-output').inputValue() === invite, 'Host invitation changed');
    assert(await host.locator('#moments-start').isVisible(), 'Host sharing control did not return');
    assert.equal(await host.locator('#chat-text').inputValue(), draft);
    await saw(host, 'Guest reply before the interruption.');
    const localRoom = control?.rooms.get(fixtureRoom);
    if (control) {
      assert.equal(control.rooms.size, 1);
      assert.equal([...localRoom.members.values()].filter(member => member.role === 'host').length, 1);
    }
    await chatReady(host);
    await chatReady(guest);
    await clickChatPost(host);
    await saw(guest, draft);
    await send(guest, guestReply);
    await saw(host, guestReply);
  }

  stage = 'online recovery after eight failed retries';
  const onlineDraft = 'Host draft carried through the first interruption.';
  const before = await interrupt(onlineDraft);
  for (let count = 2; count <= 8; count++) {
    await host.clock.fastForward(8000);
    await waitForRejected(before + count);
  }
  await host.clock.fastForward(8000);
  result.checks.atLeastEightFailed = rejected - before;
  unavailable = false;
  await host.evaluate(() => window.dispatchEvent(new Event('online')));
  await restored(onlineDraft, 'Guest reply after the online event.');
  result.checks.onlineSameRoom = true;

  stage = 'manual recovery during a second retry delay';
  const manualDraft = 'Host draft carried through the second interruption.';
  await interrupt(manualDraft);
  unavailable = false;
  const previousConnection = hostConnection;
  await reconnect.click();
  await restored(manualDraft, 'Guest reply after the header reconnect.');
  assert.notEqual(hostConnection, previousConnection, 'The header action did not replace the host coordinator connection');
  result.checks.manualSameRoom = true;
  assert.equal(creates, 1, 'Exactly one fixture room was created');
  result.checks.singleUnlistedRoom = true;

  if (control) {
    stage = 'explicit leave while same-room retry is armed';
    await interrupt('This draft belongs to the room being left.');
    await host.locator('#leave').click();
    await waitFor(host, () => ['board', 'entry'].includes(document.body.dataset.view));
    const attemptsAtLeave = rejected;
    await host.evaluate(() => window.dispatchEvent(new Event('online')));
    await host.clock.fastForward(65_000);
    assert.equal(rejected, attemptsAtLeave, 'Explicit leave allowed another coordinator attempt');
    assert.equal(await host.locator('#owner-return').isVisible(), false);
    assert.equal([...control.rooms.get(fixtureRoom).members.values()].filter(member => member.role === 'host').length, 0);
    result.checks.leaveCancelsRecovery = true;
  }
} catch (error) {
  errors.push(stage + ': ' + sanitize(error));
} finally {
  unavailable = false;
  let left = true;
  for (const page of [...pages].reverse()) {
    try {
      const leave = page.locator('#leave');
      if (!(await leave.isVisible())) continue;
      await leave.click({timeout: 5000});
      await waitFor(page, () => ['board', 'entry'].includes(document.body.dataset.view), null, 5000);
    } catch (error) {
      left = false;
      errors.push('leave: ' + sanitize(error));
    }
  }
  result.checks.leftRoom = left;
  for (const context of contexts) {
    try { await context.close(); } catch (error) { errors.push('context cleanup: ' + sanitize(error)); }
  }
  try { if (owned) result.checks.browserCleanup = (await owned.close()).passed; }
  catch (error) { errors.push('browser cleanup: ' + sanitize(error)); }
  try { await control?.close(); } catch (error) { errors.push('server cleanup: ' + sanitize(error)); }
  result.errors = errors;
  result.passed = !errors.length && result.checks.browserCleanup === true &&
    result.checks.onlineSameRoom === true && result.checks.manualSameRoom === true &&
    (Boolean(sourceCommit) || result.checks.leaveCancelsRecovery === true);
  result.scope = 'Disposable unlisted text room and two browser contexts on the same Mac. Coordinator loss and the online event are simulated. No capture or physical network transition.';
  await writeFile(output, JSON.stringify(result, null, 2) + '\n', {mode: 0o600});
  console.log(JSON.stringify(result));
  if (!result.passed) process.exitCode = 1;
}

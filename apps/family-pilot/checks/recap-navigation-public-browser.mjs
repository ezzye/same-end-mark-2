// Explicit post-release check. The author hook lives only in one disposable browser
// context. Both recipients load and execute the ordinary deployed app.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {allowedPublicRequest, publicAppAssets} from './public-app-assets.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';

const {
  PILOT_BROWSER: executablePath, PILOT_VERSION: version, PILOT_REPORT: output,
  PILOT_PAGES_DIR: pagesDir, PILOT_CONTROL_ORIGIN: controlOrigin,
  PILOT_EXPECTED_APP_SHA256: expectedHash, PILOT_RUN_PUBLIC: runPublic,
} = process.env;
assert(executablePath?.startsWith('/') && version && output?.startsWith('/') && pagesDir && controlOrigin &&
  /^[a-f0-9]{64}$/.test(expectedHash), 'Set the pinned browser, manifest, control origin, SHA-256 and fresh private report');
const release = await publicAppAssets({base: controlOrigin, pagesDir});
assert.equal(release.base, 'https://www.sameend.com/');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
assert.equal(digest(release.app), expectedHash);
const correction = 'Correction: it was a free kick, not a penalty.';
const headline = 'Free kick replaces penalty';
const checks = {}, observations = {}, errors = [], contexts = [], pages = [];
const sanitize = err => String(err?.message ?? err).split('\n')[0].replace(/(?:https?|wss?):\/\/[^\s)]+/g, '[URL]').replace(/[A-Za-z0-9_-]{30,}/g, '[id]').slice(0, 250);
let owned, stage = 'offline author setup';

const marker = '  function matchCurrent() {';
const signer = `
  let recapFixturePublished = false;
  Object.defineProperty(window, 'publishOwnedRecapFixture', {value: async () => {
    if (recapFixturePublished || !matchCurrent() || chatReady.size !== 1 ||
        document.querySelector('#directory-listing input[name="listed"]')?.checked !== false) {
      throw Error('Owned unlisted fixture room required');
    }
    recapFixturePublished = true;
    const text = ${JSON.stringify(correction)};
    const transcript = await transcripts.publish(text, 40000, 44000, matchCurrent);
    if (!transcript?.signature) throw Error('Source excerpt could not be signed');
    await commentary.publish({
      kind: 'correction', headline: ${JSON.stringify(headline)}, text, significance: 3, model: 'deepseek-flash',
      evidence: [{id: transcript.id, revision: transcript.revision, quote: transcript.text}],
    }, [transcript], matchCurrent);
    const post = commentary.list().find(entry => entry.evidence.some(({transcript: source}) => source.signature === transcript.signature));
    if (!post?.signature) throw Error('Editor post could not be signed');
    return {postSignature: post.signature, sourceSignature: transcript.signature};
  }});
`;
const app = release.app.toString();
assert.equal(app.split(marker).length, 2, 'Expected exactly one author fixture location');
const authorBundle = app.replace(marker, () => signer + marker);
new Function(authorBundle); // Offline parse validation, without running the bundle.
if (runPublic === 'prepare') {
  console.log('Offline author bundle parsed and deployed manifest validated.');
  process.exit(0);
}
assert.equal(runPublic, '1', 'Set PILOT_RUN_PUBLIC=1 after the expected release is confirmed');
await writeFile(output, '{"state":"running"}\n', {flag: 'wx', mode: 0o600});

const appUrl = new URL(release.appPath, release.base).href;
function observeReceiver() {
  const probe = window.recapReception = {messages: [], playCalls: 0, nativePlays: 0, captures: 0};
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...args) {
    probe.playCalls++;
    return Reflect.apply(play, this, args);
  };
  for (const type of ['play', 'playing']) document.addEventListener(type, () => { probe.nativePlays++; }, true);
  if (navigator.mediaDevices) for (const name of ['getDisplayMedia', 'getUserMedia']) navigator.mediaDevices[name] = async () => {
    probe.captures++;
    throw Error('Public text fixture supplies no capture');
  };
  function watch(channel) {
    channel.addEventListener('message', event => {
      if (typeof event.data !== 'string' || probe.messages.length >= 128) return;
      let entry;
      try { entry = JSON.parse(event.data); } catch { return; }
      if (entry?.type === 'commentary-proof/1') probe.messages.push([entry.type, entry.transcript?.signature]);
      if (['automatic-transcript', 'ai-commentary', 'commentary-snapshot/1'].includes(entry?.type))
        probe.messages.push([entry.type, entry.signature]);
    });
  }
  window.RTCPeerConnection = new Proxy(RTCPeerConnection, {
    construct(target, args, newTarget) {
      const connection = Reflect.construct(target, args, newTarget);
      const create = connection.createDataChannel.bind(connection);
      connection.createDataChannel = (...parameters) => {
        const channel = create(...parameters);
        watch(channel);
        return channel;
      };
      connection.addEventListener('datachannel', event => watch(event.channel));
      return connection;
    },
  });
}

try {
  stage = 'verify the live static files before any room action';
  for (const [url, expected] of [[release.base, release.index], [appUrl, release.app]]) {
    const response = await fetch(url, {redirect: 'error', signal: AbortSignal.timeout(20000)});
    assert(response.ok && Buffer.from(await response.arrayBuffer()).equals(expected), 'Public asset does not match expected release bytes');
  }
  const configResponse = await fetch(new URL('/api/config', controlOrigin), {
    redirect: 'error', signal: AbortSignal.timeout(15000), headers: {Origin: release.frontendOrigin},
  });
  assert(configResponse.ok);
  assert.equal(configResponse.headers.get('access-control-allow-origin'), release.frontendOrigin);
  const config = await configResponse.json();
  assert.equal(config.testMode, false);
  assert.equal(config.chatRoomProfile, 'semk2-room/1');
  const signaling = new URL(config.signalUrl);
  assert(signaling.protocol === 'wss:' && !signaling.username && !signaling.password && !signaling.search && !signaling.hash);
  checks.publicBytes = true;
  stage = 'open owned browser contexts';
  owned = await launchOwnedBrowser({executablePath, version, label: 'public-recap-navigation',
    autoplayPolicy: 'document-user-activation-required'});
  async function open(author = false) {
    const context = await owned.browser.newContext({viewport: author ? {width: 1280, height: 900} : {width: 390, height: 844},
      isMobile: !author, hasTouch: !author, serviceWorkers: 'block'});
    contexts.push(context);
    await context.addInitScript(observeReceiver);
    await context.route('**/*', async route => {
      const request = route.request();
      const url = request.url();
      const method = request.method();
      const address = new URL(url);
      // The ordinary host checks link status and pending requests using read-only POSTs.
      // Block every directory mutation and any call to the model gateway.
      const directory = method === 'POST' && address.pathname === '/api/directory' ? request.postDataJSON() : null;
      const forbiddenDirectoryWrite = !!directory && directory.action !== 'direct-status' &&
        !(directory.action === 'review' && !Object.hasOwn(directory, 'id') && !Object.hasOwn(directory, 'decision'));
      if (forbiddenDirectoryWrite ||
          !allowedPublicRequest(release, url, method, await request.allHeaders())) {
        errors.push('Blocked unexpected HTTP request: ' + method + ' ' + address.pathname);
        return route.abort();
      }
      if (author && url === appUrl) return route.fulfill({contentType: 'text/javascript', body: authorBundle});
      return route.continue();
    });
    await context.routeWebSocket('**/*', socket => {
      const url = new URL(socket.url());
      if (url.protocol === 'wss:' && url.host === signaling.host && url.pathname === signaling.pathname) return socket.connectToServer();
      errors.push('Blocked unexpected websocket');
      return socket.close({code: 1008});
    });
    const page = await context.newPage();
    pages.push(page);
    page.setDefaultTimeout(18000);
    page.on('pageerror', err => errors.push(sanitize(err)));
    const delivery = page.waitForResponse(r => r.url() === appUrl);
    await page.goto(release.base, {timeout: 25000});
    const bytes = await (await delivery).body();
    if (author) assert.equal(digest(bytes), digest(authorBundle));
    else {
      assert.equal(digest(bytes), expectedHash);
      assert.equal(await page.evaluate(() => typeof window.publishOwnedRecapFixture), 'undefined');
    }
    await page.waitForFunction(() => !document.querySelector('#start-chat').disabled);
    return page;
  }
  const host = await open(true);
  const witness = await open();
  stage = 'create owned unlisted room and post signed fixture';
  await host.click('#start-chat');
  await host.waitForFunction(() => !!document.querySelector('#invite-output')?.value);
  const invite = await host.locator('#invite-output').inputValue();
  assert.equal(new URL(invite).origin, release.frontendOrigin);
  async function join(page) {
    await page.fill('#invite-input', invite);
    await page.click('#join');
    await page.waitForFunction(() => /[1-9] chat connection/.test(document.querySelector('#chat-status')?.textContent));
  }
  await join(witness);
  await host.waitForFunction(() => /1 chat connection/.test(document.querySelector('#chat-status')?.textContent));
  const signed = await host.evaluate(() => window.publishOwnedRecapFixture());
  assert.match(signed.postSignature, /^[A-Za-z0-9_-]{86}$/);
  assert.match(signed.sourceSignature, /^[A-Za-z0-9_-]{86}$/);
  async function received(page) {
    await page.waitForFunction(signature => window.recapReception.messages.some(([kind, value]) =>
      kind === 'ai-commentary' && value === signature), signed.postSignature);
  }
  await received(witness);
  checks.existingViewerReceived = true;

  stage = 'fresh viewer Catch up';
  const newcomer = await open();
  await join(newcomer);
  await received(newcomer);
  const replay = await newcomer.waitForFunction(({sourceSignature, postSignature}) => {
    const wire = window.recapReception.messages;
    const proof = wire.findIndex(([kind, sig]) => kind === 'commentary-proof/1' && sig === sourceSignature);
    if (proof < 0) return false;
    const marker = wire.findIndex(([kind, sig], index) => index > proof && kind === 'commentary-snapshot/1' && sig === postSignature);
    if (marker < 0 || !wire.some(([kind, sig], index) => index > marker && kind === 'ai-commentary' && sig === postSignature)) return false;
    return {proofPrecedesSnapshotAndPost: true,
      earlierCompatibilityPost: wire.some(([kind, sig], index) => index < proof && kind === 'ai-commentary' && sig === postSignature),
      ordinaryTranscriptReplayed: wire.some(([kind, sig]) => kind === 'automatic-transcript' && sig === sourceSignature)};
  }, signed);
  try { observations.replay = await replay.jsonValue(); } finally { await replay.dispose(); }
  assert(!observations.replay.ordinaryTranscriptReplayed);
  checks.citedProof = true;
  await newcomer.click('#room-catch-up');
  const item = newcomer.locator('#catch-up-posts > li').filter({has: newcomer.getByText(correction, {exact: true})});
  await item.waitFor();
  assert.equal(await item.count(), 1);
  observations.catchUp = await item.innerText();
  assert.match(observations.catchUp, /Room sharer.*Live text correction/);
  await newcomer.screenshot({path: output + '.catch-up.png'});
  await item.getByRole('button', {name: 'Go to post'}).click();
  observations.destination = await newcomer.evaluate(({headline, correction}) => {
    const focused = document.activeElement;
    const p = focused.querySelector('.card-body');
    const r = p?.getBoundingClientRect();
    const copies = [...document.querySelectorAll('#room-timeline p')].filter(node => node.textContent === correction &&
      !node.closest('[hidden], details:not([open])') && node.checkVisibility());
    return {exactEditor: focused.dataset.editorKind === 'correction' && focused.querySelector('.card-headline')?.textContent === headline,
      wordsVisible: p?.textContent === correction && p.checkVisibility() && r.top >= 0 && r.bottom <= innerHeight,
      visibleCopies: copies.length};
  }, {headline, correction});
  assert.deepEqual(observations.destination, {exactEditor: true, wordsVisible: true, visibleCopies: 1});
  checks.destination = true;
  await newcomer.screenshot({path: output + '.destination.png'});
  observations.media = await Promise.all([host, witness, newcomer].map(p => p.evaluate(() => {
    const {captures, playCalls, nativePlays} = window.recapReception;
    return {captures, playCalls, nativePlays};
  })));
  assert(observations.media.every(counters => Object.values(counters).every(value => value === 0)));
  checks.noPlaybackOrCapture = true;
} catch (error) {
  errors.push(stage + ': ' + sanitize(error));
} finally {
  let left = true;
  for (const page of [...pages].reverse()) {
    try {
      if (!(await page.locator('#unified-leave').isVisible())) continue;
      await page.locator('#unified-leave').click({timeout: 6000});
      await page.waitForFunction(() => ['board', 'entry'].includes(document.body.dataset.view), null, {timeout: 6000});
    } catch (error) {
      left = false;
      errors.push('Leave room: ' + sanitize(error));
    }
  }
  checks.leftRoom = left;
  for (const context of contexts) try { await context.close(); } catch (error) { errors.push(sanitize(error)); }
  if (owned) try { checks.ownedCleanup = (await owned.close()).passed; } catch (error) { errors.push(sanitize(error)); }
}
const passed = !errors.length &&
  ['publicBytes', 'existingViewerReceived', 'citedProof', 'destination', 'noPlaybackOrCapture', 'leftRoom', 'ownedCleanup'].every(key => checks[key]);
const report = {passed, scope: 'Actual public receiver bundle and coordinator, unlisted room on one Mac, with a private disposable host fixture using the normal per-room transcript and Editor signers. No provider or capture.', expectedHash, stage, checks, observations, errors};
await writeFile(output, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report));
process.exitCode = passed ? 0 : 1;

import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {createControlServer} from '../server.mjs';
import {validateTranscript} from '../transcript-contract.mjs';
import {allowDirectNetwork} from './direct-network-policy.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';

const {PILOT_BROWSER: executablePath, PILOT_VERSION: version, PILOT_REPORT: output} = process.env;
assert(executablePath?.startsWith('/') && version && output?.startsWith('/'), 'Set PILOT_BROWSER, PILOT_VERSION and a fresh absolute PILOT_REPORT');
const width = Number(process.env.PILOT_VIEWPORT_WIDTH || 375);
assert([375, 390].includes(width), 'Set PILOT_VIEWPORT_WIDTH to 375 or 390');
const narrow = {width, height: width === 375 ? 812 : 844};
const verifyPreviousAccount = process.env.PILOT_PREVIOUS_ACCOUNT === '1';
await writeFile(output, '{"state":"running"}\n', {mode: 0o600, flag: 'wx'});

const ordinary = 'It is a penalty to Halden.';
const ordinaryHeadline = 'Penalty to Halden';
const correction = 'Correction: it was a free kick, not a penalty.';
const correctionHeadline = 'Free kick replaces penalty';
const revision = 'Correction: it was a corner, not a penalty.';
const checks = {}, observations = {}, errors = [], contexts = [];
const started = performance.now();
const hash = async path => createHash('sha256').update(await readFile(path)).digest('hex');
const before = await hash('dist/app.js');
const scriptHash = await hash(new URL(import.meta.url));
const control = createControlServer({
  testMode: true, iceServers: [], maxPeers: 3, commentaryEditor: true,
  commentaryGenerate: async ({transcripts, freshRefs}) => {
    const t = transcripts[freshRefs.at(-1) - 1];
    const headline = t.text === ordinary ? ordinaryHeadline : t.text === correction ? correctionHeadline : null;
    assert(headline, 'Unexpected fixture transcript');
    return {
      kind: t.text === ordinary ? 'key-moment' : 'correction',
      model: 'deepseek-flash', significance: 3, headline, text: t.text,
      notes: [], evidence: [{id: t.id, revision: t.revision, quote: t.text}],
    };
  },
});
let owned, audit, stage = 'server';
const sanitize = error => String(error?.message ?? error).replace(/(?:https?|wss?):\/\/[^\s)]+/g, '[URL]').replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[id]').slice(0, 500);
const setStage = name => { stage = name; console.log(name); };
const selectorFor = id => `#story-so-far-list button[data-moment-id="${id}"]`;

function probeRoom() {
  const probe = window.recapProbe = {incoming: [], plays: 0, nativePlays: 0, capture: 0, clicks: []};
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...args) {
    probe.plays++;
    return Reflect.apply(play, this, args);
  };
  for (const event of ['play', 'playing']) document.addEventListener(event, () => { probe.nativePlays++; }, true);
  document.addEventListener('click', event => {
    const button = event.target.closest?.('#story-so-far-list button');
    if (button && event.isTrusted) probe.clicks.push(button.dataset.momentId);
  }, true);
  const media = navigator.mediaDevices;
  if (media) for (const method of ['getDisplayMedia', 'getUserMedia']) media[method] = async () => {
    probe.capture++;
    throw Error('Capture disabled in fixture');
  };
  function inspect(channel) {
    channel.addEventListener('message', event => {
      if (typeof event.data !== 'string') return;
      let data;
      try { data = JSON.parse(event.data); } catch { return; }
      if (['automatic-transcript', 'ai-commentary', 'commentary-proof/1'].includes(data?.type) && probe.incoming.length < 256) probe.incoming.push(data);
    });
  }
  const Native = RTCPeerConnection;
  window.RTCPeerConnection = new Proxy(Native, {
    construct(target, args, newTarget) {
      const connection = Reflect.construct(target, args, newTarget);
      const create = connection.createDataChannel.bind(connection);
      connection.createDataChannel = (...parameters) => {
        const channel = create(...parameters);
        inspect(channel);
        return channel;
      };
      connection.addEventListener('datachannel', event => inspect(event.channel));
      return connection;
    },
  });
}

async function waitForWire(viewer, fields) {
  const handle = await viewer.waitForFunction(fields => window.recapProbe.incoming.find(data =>
    Object.entries(fields).every(([key, value]) => data[key] === value)), fields, {timeout: 45000});
  try { return await handle.jsonValue(); } finally { await handle.dispose(); }
}

async function showMoment(viewer, post) {
  const summary = viewer.locator('#story-so-far-summary');
  await summary.waitFor();
  if (!(await viewer.locator('#story-so-far').evaluate(details => details.open))) await summary.click();
  const moment = viewer.locator(selectorFor(post.id));
  await moment.waitFor();
  assert.equal(await moment.count(), 1);
  assert.match(await moment.innerText(), new RegExp(post.headline));
  return moment;
}

async function navigate(viewer, post, expected) {
  const button = await showMoment(viewer, post);
  await button.focus();
  await viewer.keyboard.press('Enter');
  const result = await focusedDestination(viewer, post, expected);
  result.trustedActivation = await viewer.evaluate(id => window.recapProbe.clicks.includes(id), post.id);
  return result;
}

async function catchUp(viewer, post, expected) {
  await viewer.click('#room-catch-up');
  const item = viewer.locator('#catch-up-posts > li').filter({has: viewer.getByText(post.text, {exact: true})});
  await item.waitFor();
  assert.equal(await item.count(), 1, 'The signed correction has one Catch up listing');
  const row = await item.innerText();
  await item.getByRole('button', {name: 'Go to post'}).click();
  const destination = await focusedDestination(viewer, post, expected);
  return {...destination, recap: row};
}

async function focusedDestination(viewer, post, expected) {
  // Let browser layout settle after opening a disclosure and bringing its target into view.
  await viewer.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  return viewer.evaluate(({post, expected}) => {
    const active = document.activeElement;
    const bounds = active.getBoundingClientRect();
    const showing = node => node.checkVisibility({visibilityProperty: true, contentVisibilityAuto: true}) &&
      !node.closest('[hidden], details:not([open])') && !!node.getClientRects().length;
    const narrowContent = [...document.querySelectorAll('#room-timeline p, #transcript-pending p')];
    const copies = narrowContent.filter(node => node.textContent.trim() === post.text && showing(node));
    const fragmentKey = JSON.stringify([expected.roomId, expected.sourceKey, expected.id]);
    const exactFragment = [...active.querySelectorAll('[data-fragment-key]')].some(fragment => fragment.dataset.fragmentKey === fragmentKey);
    const exactTranscript = active.dataset.transcriptId === expected.id ||
      [...active.querySelectorAll('[data-transcript-id]')].some(transcript => transcript.dataset.transcriptId === expected.id);
    const exactEditor = active.dataset?.editorKind === post.kind && active.querySelector('.card-headline')?.textContent === post.headline &&
      active.querySelector('.card-body')?.textContent === post.text;
    return {
      exactFragment, exactTranscript, exactEditor,
      targetType: active.dataset?.entryType ?? active.tagName,
      focusInViewport: showing(active) && bounds.bottom > 0 && bounds.top < innerHeight,
      wordsVisibleOnTarget: copies.some(node => {
        if (!active.contains(node)) return false;
        const rect = node.getBoundingClientRect();
        return rect.top >= 0 && rect.bottom <= innerHeight && rect.width > 0;
      }),
      visibleCopies: copies.length,
      disclosureOpen: !!active.closest('details[open]'),
      coordinates: {top: Math.round(bounds.top), bottom: Math.round(bounds.bottom), height: innerHeight, width: innerWidth},
    };
  }, {post, expected});
}

function bind(post, entry) {
  assert.match(post.signature, /^[A-Za-z0-9_-]{86}$/);
  assert.equal(post.sourceKey, entry.sourceKey);
  assert.equal(post.roomId, entry.roomId);
  assert.equal(post.evidence.length, 1);
  assert.deepEqual(post.evidence[0].transcript, entry);
  assert.equal(post.evidence[0].quote, entry.text);
  assert.equal(post.text, entry.text);
}

try {
  await new Promise((resolve, reject) => {
    control.server.once('error', reject);
    control.server.listen(0, '127.0.0.1', resolve);
  });
  const base = `http://127.0.0.1:${control.server.address().port}/`;
  setStage('launch owned browser');
  owned = await launchOwnedBrowser({executablePath, version, label: 'recap-navigation',
    autoplayPolicy: 'document-user-activation-required',
    args: ['--allow-loopback-in-peer-connection', '--disable-features=WebRtcHideLocalIpsWithMdns'],
  });
  async function page(viewport, viewer = false) {
    const context = await owned.browser.newContext({viewport, isMobile: viewer, hasTouch: viewer, serviceWorkers: 'block'});
    contexts.push(context);
    await context.route('**/*', route => allowDirectNetwork(route.request().url(), base) ? route.continue() : route.abort());
    await context.routeWebSocket('**/*', ws => allowDirectNetwork(ws.url(), base) ? ws.connectToServer() : ws.close({code: 1008}));
    await context.addInitScript(probeRoom);
    const p = await context.newPage();
    p.setDefaultTimeout(12000);
    p.on('pageerror', error => errors.push(sanitize(error)));
    await p.goto(base);
    await p.waitForFunction(() => !document.querySelector('#start-chat').disabled);
    return p;
  }
  const host = await page({width: 1280, height: 900});
  const viewer = await page(narrow, true);
  setStage('join private two-peer room');
  await host.click('#start-chat');
  await host.waitForFunction(() => !!document.querySelector('#invite-output').value);
  const invite = await host.locator('#invite-output').inputValue();
  async function ready(p) {
    await p.waitForFunction(() => /^\d+ chat connection/.test(document.querySelector('#chat-status').textContent));
  }
  async function join(p) {
    await p.fill('#invite-input', invite);
    await p.click('#join');
    await ready(p);
  }
  await join(viewer);
  await ready(host);
  checks.connected = true;
  await host.evaluate(() => window.sameEndPilotTest.enableFixtureEditor());

  async function say(text, start) {
    const entry = await host.evaluate(({text, start}) => window.sameEndPilotTest.publishFixtureTranscript(text, start, start + 4000), {text, start});
    assert(entry);
    const received = await waitForWire(viewer, {type: 'automatic-transcript', id: entry.id, revision: entry.revision});
    assert.deepEqual(validateTranscript(received, entry.roomId, entry.sourceKey), entry);
    return entry;
  }

  setStage('navigate ordinary Editor post');
  const first = await say(ordinary, 0);
  const keyMoment = await waitForWire(viewer, {type: 'ai-commentary', headline: ordinaryHeadline});
  bind(keyMoment, first);
  observations.ordinary = await navigate(viewer, keyMoment, first);
  checks.ordinary = observations.ordinary.exactEditor && observations.ordinary.focusInViewport &&
    observations.ordinary.wordsVisibleOnTarget && observations.ordinary.trustedActivation;

  setStage('navigate identical signed correction');
  const cited = await say(correction, 40000);
  const editor = await waitForWire(viewer, {type: 'ai-commentary', headline: correctionHeadline});
  bind(editor, cited);
  await viewer.locator('#room-timeline > li[data-editor-kind="correction"]').waitFor({state: 'hidden'});
  observations.correction = await navigate(viewer, editor, cited);
  checks.correction = (observations.correction.exactTranscript || observations.correction.exactFragment) &&
    observations.correction.focusInViewport && observations.correction.wordsVisibleOnTarget &&
    observations.correction.visibleCopies === 1 && observations.correction.trustedActivation;
  await viewer.screenshot({path: output + '.correction.png'});

  setStage('catch up as a fresh viewer with original correction');
  const newcomer = await page(narrow, true);
  try {
    await join(newcomer);
    const replayed = await waitForWire(newcomer, {type: 'ai-commentary', id: editor.id, revision: editor.revision});
    assert.deepEqual(replayed, editor);
    observations.newcomerWire = await newcomer.evaluate(({editor, cited}) => {
      const incoming = window.recapProbe.incoming;
      const postIndex = incoming.findIndex(e => e.type === 'ai-commentary' && e.signature === editor.signature);
      const proofIndex = incoming.findIndex(e => e.type === 'commentary-proof/1' && e.transcript.signature === cited.signature);
      const originalTranscriptReplayed = incoming.some(e => e.type === 'automatic-transcript' && e.signature === cited.signature);
      return {proofPrecededPost: proofIndex !== -1 && proofIndex < postIndex, originalTranscriptReplayed};
    }, {editor, cited});
    const result = observations.newcomer = await catchUp(newcomer, replayed, cited);
    checks.newcomer = (result.exactEditor || result.exactTranscript || result.exactFragment) &&
      result.focusInViewport && result.wordsVisibleOnTarget && result.visibleCopies === 1 &&
      /Room sharer.*Live text correction/.test(result.recap) && observations.newcomerWire.proofPrecededPost &&
      !observations.newcomerWire.originalTranscriptReplayed;
    await newcomer.screenshot({path: output + '.newcomer.png'});
  } catch (error) {
    errors.push(stage + ': ' + sanitize(error));
  }

  setStage('change signed excerpt and verify revised Catch up');
  const excerpt = host.locator(`#room-timeline [data-transcript-id="${cited.id}"]`);
  await excerpt.locator('..').evaluate(element => { const details = element.closest('details'); if (details) details.open = true; });
  host.once('dialog', dialog => dialog.accept(revision));
  await excerpt.getByRole('button', {name: 'Correct this excerpt'}).click();
  const updated = await waitForWire(viewer, {type: 'automatic-transcript', id: cited.id, revision: 1});
  assert.equal(validateTranscript(updated, cited.roomId, cited.sourceKey).text, revision);
  await viewer.locator(selectorFor(editor.id)).waitFor({state: 'detached'});
  checks.staleRemoved = true;
  observations.revised = await catchUp(viewer, {text: revision}, updated);
  checks.revised = (observations.revised.exactTranscript || observations.revised.exactFragment) &&
    observations.revised.focusInViewport && observations.revised.wordsVisibleOnTarget &&
    observations.revised.visibleCopies === 1 && /Room sharer.*Transcript correction.*Updated/.test(observations.revised.recap);
  await viewer.screenshot({path: output + '.revised.png'});

  if (verifyPreviousAccount) {
    setStage('check the current ruling and optional previous account');
    const feed = viewer.locator('#room-timeline');
    const stale = feed.locator('li[data-entry-type="commentary"]').filter({hasText: correction});
    const disclosure = stale.getByRole('button', {name: /source quotes|previous account/i}).or(stale.locator('details > summary').filter({hasText: /source quotes|previous account/i}));
    const visibleOldWords = async () => feed.getByText(correction, {exact: true}).evaluateAll(nodes =>
      nodes.filter(n => n.checkVisibility() && !n.closest('[hidden], details:not([open])')).length);
    const previous = observations.previousAccount = {
      oldRulingBeforeOpening: await visibleOldWords(),
      oldHeadlineBeforeOpening: await feed.getByText(correctionHeadline, {exact: true}).evaluateAll(nodes =>
        nodes.filter(n => n.checkVisibility() && !n.closest('[hidden], details:not([open])')).length),
      currentCardHeader: await viewer.evaluate(() => document.activeElement.querySelector('.card-header')?.innerText.trim()),
    };
    await disclosure.click();
    previous.oldRulingAfterOpening = await visibleOldWords();
    await viewer.screenshot({path: output + '.previous-account.png'});
    checks.previousAccount = previous.oldRulingBeforeOpening === 0 && previous.oldHeadlineBeforeOpening === 0 &&
      previous.oldRulingAfterOpening > 0 && /^Transcript\b/.test(previous.currentCardHeader) &&
      !/\bTranscript\s+Transcript\b/i.test(previous.currentCardHeader);
  }

  setStage('verify no capture or playback');
  observations.media = await Promise.all([host, viewer, newcomer].map(p => p.evaluate(() => {
    const {capture, plays, nativePlays} = window.recapProbe;
    return {capture, plays, nativePlays, activeMedia: [...document.querySelectorAll('video, audio')].filter(media => !media.paused).length};
  })));
  checks.noPlaybackOrCapture = observations.media.every(counters => Object.values(counters).every(count => count === 0));
} catch (error) {
  errors.push(stage + ': ' + sanitize(error));
} finally {
  for (const context of contexts) try { await context.close(); } catch (error) { errors.push(sanitize(error)); }
  if (owned) try { audit = await owned.close(); } catch (error) { errors.push(sanitize(error)); }
  try { await control.close(); } catch (error) { errors.push(sanitize(error)); }
}
const after = await hash('dist/app.js');
checks.unchangedBundle = before === after;
checks.unchangedScript = scriptHash === await hash(new URL(import.meta.url));
checks.ownedCleanup = audit?.passed === true;
const required = ['connected', 'ordinary', 'correction', 'newcomer', 'staleRemoved', 'revised', 'noPlaybackOrCapture', 'unchangedBundle', 'unchangedScript', 'ownedCleanup'];
if (verifyPreviousAccount) required.push('previousAccount');
const passed = required.every(key => checks[key]) && errors.length === 0;
const report = {passed, scope: 'A sharer, viewer and later newcomer in owned Chrome on one Mac. Synthetic signed source text and a deterministic local gateway, with no capture or external provider.', viewport: narrow, verifyPreviousAccount, stage, seconds: Math.round((performance.now() - started) / 1000), bundle: before, scriptHash, checks, observations, errors};
await writeFile(output, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report));
process.exitCode = passed ? 0 : 1;

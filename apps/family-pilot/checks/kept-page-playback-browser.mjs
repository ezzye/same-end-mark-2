// Run from apps/family-pilot with Chrome and ffmpeg. The byte gate stands in for a verified peer read.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const movie = execFileSync(process.env.PILOT_FFMPEG || 'ffmpeg', [
  '-hide_banner', '-loglevel', 'error',
  '-f', 'lavfi', '-i', 'testsrc2=size=192x108:rate=16',
  '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
  '-t', '2.5', '-c:v', 'libx264', '-profile:v', 'baseline', '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-movflags', 'empty_moov+default_base_moof+frag_keyframe', '-f', 'mp4', 'pipe:1',
], {timeout: 15000, maxBuffer: 1024 * 1024});

const source = `
import {createPageView} from './src/kept-page-view';
import {createGridView} from './src/grid-view';
import {TEMPLATES} from './src/grid-page';
import {pageContentHash} from './page-manifest.mjs';

const movie = Uint8Array.from(atob('${movie.toString('base64')}'), c => c.charCodeAt(0));
const ids = ['first', 'second'];
const list = document.querySelector('#room-timeline');
const controls = document.querySelector('aside');
const available = new Set();
const liveRows = new Map();
const gates = new Map();
const requests = [];
const playbackSignals = [];
const events = [];
const sound = [];
const clicks = [];
const roomId = 'A'.repeat(22);
const idOf = player => player.closest('[data-saved-post]')?.dataset.savedPost;
const video = id => list.querySelector('[data-saved-post="' + id + '"] video');
const snapshot = player => {
  const box = player.getBoundingClientRect();
  return {
    id: idOf(player), paused: player.paused, muted: player.muted,
    audioBytes: player.webkitAudioDecodedByteCount, frames: player.getVideoPlaybackQuality().totalVideoFrames,
    seconds: player.currentTime, duration: player.duration,
    visible: document.visibilityState === 'visible' && player.checkVisibility() &&
      box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < innerHeight,
  };
};
document.addEventListener('click', event => {
  if (event.target.closest('.kept-media button')) {
    clicks.push({trusted: event.isTrusted, activated: navigator.userActivation.isActive});
  }
}, true);
for (const name of ['play', 'playing', 'pause', 'ended', 'error']) {
  document.addEventListener(name, event => {
    if (event.target.tagName === 'VIDEO') events.push({name, trusted: event.isTrusted, ...snapshot(event.target)});
  }, true);
}
const parts = await Promise.all(ids.map(async id => {
  // Distinct verified payloads allow the two clip requests to settle independently.
  const bytes = id === 'first' ? movie : new Uint8Array([...movie, 0, 0, 0, 8, 102, 114, 101, 101]);
  return {id, bytes, hash: await pageContentHash(bytes)};
}));
const entries = parts.map(({id, hash}, index) => ({
  id, kind: 'clip', hash: String(index + 1).repeat(64), assets: [hash], kept: false, sessionId: null,
}));
const held = new Set(parts.map(part => part.hash));
let reachable = true;
let authorised = true;
const manifest = {roomId, hash: 'a'.repeat(64), entries};
for (const id of ids) {
  const row = document.createElement('li');
  row.dataset.livePost = id;
  row.textContent = 'Live copy of ' + id;
  list.append(row);
  liveRows.set(id, row);
}
const readAsset = hash => {
  const part = parts.find(item => item.hash === hash);
  if (!part) throw Error('Unexpected archive asset');
  requests.push(part.id);
  let queue = gates.get(part.id);
  if (!queue) gates.set(part.id, queue = []);
  return new Promise(resolve => queue.push(success => resolve(success ? part.bytes : null)));
};
const grid=createGridView({list,template:{...TEMPLATES.standard,posts:entries.length}});
const view = createPageView({
  roomId, list, grid, controls, owner: false, shareAllowed:()=>true, currentDisplay: () => authorised,
  postLink: async () => '', archiveOwnWords: () => false,
  archiveSharedTarget: () => ({canScroll: () => false}),
  readPost: async id => new TextEncoder().encode(JSON.stringify({
    title: 'Earlier clip ' + id, text: '', session: '', by: 'Host', mime: 'video/mp4',
  })),
  held: async hashes => new Set(hashes.filter(hash => held.has(hash))), reachable: () => reachable,
  asset: readAsset,
  async assets(entry, signal) {
    playbackSignals.push(signal);
    const bytes = await readAsset(entry.assets[0]);
    return bytes ? [bytes] : null;
  },
  change: async () => {}, budget: async () => {},
  sound: player => sound.push(player ? idOf(player) : null),
  muted: () => false,
  liveMedia: id => available.has(id),
});
view.live(liveRows);
await view.update(manifest);
window.fixture = {
  requests, clicks, events, sound, video, playbackSignals,
  authorise(value) { authorised = value;view.authorityChanged(); },
  async gone() {
    for (const row of liveRows.values()) row.remove();
    liveRows.clear();
    view.live(new Map());
    await view.update(null);
  },
  media: id => video(id) ? snapshot(video(id)) : null,
  live(id) { available.add(id); view.live(new Map(liveRows)); },
  availability(id, local, offered) {
    const {hash} = parts.find(part => part.id === id);
    if (local) held.add(hash); else held.delete(hash);
    reachable = offered;
    view.availability();
  },
  settle(id, success = true) {
    const settle = gates.get(id)?.shift();
    if (!settle) throw Error('Archive read is not pending');
    settle(success);
  },
  blockNextPlay() {
    const original = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      HTMLMediaElement.prototype.play = original;
      return Promise.reject(new DOMException('Fixture requires another tap', 'NotAllowedError'));
    };
  },
  pause: () => view.pause(),
  async remove(id) {
    liveRows.get(id).remove();
    liveRows.delete(id);
    view.live(new Map(liveRows));
    await view.update({...manifest, hash: 'b'.repeat(64), entries: entries.filter(entry => entry.id !== id)});
  },
  close: () => view.close(),
};
`;
const bundle = await build({stdin: {contents: source, resolveDir: process.cwd(), loader: 'ts'},
  bundle: true, platform: 'browser', format: 'esm', write: false});
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
assert(html.includes('*{box-sizing:border-box}'));
const css = '*{box-sizing:border-box}\n' + html.split('\n').filter(line =>
  /^#room-timeline\[data-grid\]|^#room-timeline (?:\[data-kept-replaced\]|\.kept-story)|^\.kept-media /.test(line)).join('\n');
assert(css.includes('[data-kept-replaced]'));
const server = createServer((request, response) => {
  if (request.url === '/fixture.js') {
    response.writeHead(200, {'Content-Type': 'text/javascript'});
    response.end(bundle.outputFiles[0].contents);
  } else {
    response.writeHead(200, {'Content-Type': 'text/html'});
    response.end(`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
      <style>${css}</style><aside></aside><ol id="room-timeline"></ol><script type="module" src="/fixture.js"></script>`);
  }
});
await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + server.address().port;
let browser;
const outcomes = {};

async function scenario(name, run) {
  const context = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const cdp = await context.newCDPSession(page);
    const withoutGesture = async expression => {
      // Playwright evaluate supplies a synthetic CDP user gesture. Here the only gesture
      // that arms playback is a real page tap, even while the peer read is outstanding.
      const result = await cdp.send('Runtime.evaluate', {expression, userGesture: false, returnByValue: true, awaitPromise: true});
      assert(!result.exceptionDetails, result.exceptionDetails?.exception?.description);
      return result.result.value;
    };
    await page.goto(base);
    const saved = id => page.locator('[data-saved-post="' + id + '"]');
    const live = id => page.locator('[data-live-post="' + id + '"]');
    const play = id => saved(id).getByRole('button', {name: 'Play video', exact: true});
    const until = async expression => {
      const deadline = Date.now() + 7000;
      while (Date.now() < deadline) {
        const value = await withoutGesture(expression);
        if (value) return value;
        await new Promise(resolve => setTimeout(resolve, 30));
      }
      assert.deepEqual(errors, []);
      assert.fail('Native browser state did not reach: ' + expression);
    };
    await until('Boolean(window.fixture)');
    assert.equal(await withoutGesture('navigator.userActivation.hasBeenActive'), false);
    const tap = async id => {
      await play(id).tap({timeout: 5000});
      assert.deepEqual((await withoutGesture('fixture.clicks')).at(-1), {trusted: true, activated: true});
      assert.equal((await withoutGesture('fixture.requests')).at(-1), id);
    };
    const flip = id => withoutGesture(`fixture.live('${id}')`);
    const settle = (id, success = true) => withoutGesture(`fixture.settle('${id}', ${success})`);
    outcomes[name] = await run({saved, live, tap, flip, settle, withoutGesture, until});
    assert.deepEqual(errors, []);
  } catch (error) {
    error.message = name + ': ' + error.message;
    throw error;
  } finally {
    await context.close();
  }
}

const liveVisible = async (saved, live, id) => {
  assert.equal(await live(id).isVisible(), true, 'Ready live copy should become visible after the archive selection ends');
  assert.equal(await saved(id).isVisible(), false);
};
const flushMediaTasks = 'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))';
const nativeStart = id => `fixture.events.find(e => e.id === '${id}' && e.name === 'playing')`;
const nativeEnd = id => `fixture.events.find(e => e.id === '${id}' && e.name === 'ended')`;

try {
  const executablePath = process.env.PILOT_BROWSER;
  browser = await chromium.launch({...executablePath ? {executablePath} : {channel: 'chrome'},
    headless: true, args: ['--autoplay-policy=document-user-activation-required']});

  await scenario('local inventory and peer offers', async ({saved, withoutGesture, until}) => {
    const control = id => saved(id).locator('button[data-saved-play]');
    const state = id => `document.querySelector('[data-saved-post="${id}"] button[data-saved-play]')?.dataset.savedPlay`;
    await until(state('first') + " === 'ready'");
    await withoutGesture("fixture.availability('first', false, true)");
    await until(state('first') + " === 'checking'");
    assert.equal(await control('first').innerText(), 'Get video');
    await withoutGesture("fixture.availability('first', false, false)");
    await until(state('first') + " === 'waiting'");
    assert.equal(await control('second').innerText(), 'Play video');
    assert.deepEqual(await withoutGesture('fixture.requests'), []);
    return {localBytesAndPeerOfferIndependent: true};
  });

  await scenario('one early tap', async ({saved, live, tap, flip, settle, withoutGesture, until}) => {
    await tap('first');
    await flip('first');
    assert.equal(await withoutGesture('fixture.events.length'), 0, 'The peer read must still be pending during the live-card swap');
    assert.equal(await withoutGesture("document.querySelector('[data-saved-post=first]').checkVisibility()"), true,
      'The tapped archive row disappeared while its verified copy was arriving');
    assert.equal(await withoutGesture("document.querySelector('[data-live-post=first]').checkVisibility()"), false,
      'The replacement obscured the tapped archive row');
    await until('!navigator.userActivation.isActive');
    await settle('first');
    const start = await until(nativeStart('first'));
    assert.equal(start.trusted && start.visible && !start.muted && !start.paused, true, JSON.stringify(start));
    const proof = await until("(() => {const p = fixture.media('first'); return p?.visible && !p.muted && p.seconds > 0.35 && p.frames > 0 && p.audioBytes > 0 ? p : null})()");
    const ended = await until(nativeEnd('first'));
    assert.equal(ended.trusted && ended.visible && !ended.muted && ended.paused, true, JSON.stringify(ended));
    assert(ended.seconds >= ended.duration - 0.04 && ended.seconds > 2 && ended.audioBytes >= proof.audioBytes, JSON.stringify(ended));
    await until("!fixture.media('first')?.visible && !document.querySelector('[data-live-post=first]').hasAttribute('data-kept-replaced')");
    await liveVisible(saved, live, 'first');
    assert.equal(await withoutGesture('fixture.clicks.length'), 1);
    assert.deepEqual(await withoutGesture('fixture.sound'), ['first', null]);
    return {trustedTaps: 1, transientActivationExpiredBeforeSettlement: true, started: start, decodedWhileVisible: proof, ended};
  });

  await scenario('superseding tap', async ({saved, live, tap, flip, settle, withoutGesture, until}) => {
    await tap('first');
    await flip('first');
    await tap('second');
    await liveVisible(saved, live, 'first');
    await settle('first');
    await withoutGesture(flushMediaTasks);
    assert.deepEqual(await withoutGesture('fixture.events'), []);
    await settle('second');
    const start = await until(nativeStart('second'));
    assert(start.trusted && start.visible && !start.muted, JSON.stringify(start));
    await until(nativeEnd('second'));
    assert.deepEqual(await withoutGesture('fixture.sound'), ['second', null]);
    return {stalePlaybackEvents: 0, replacement: 'second'};
  });

  await scenario('cancel and retry', async ({saved, live, tap, flip, settle, withoutGesture, until}) => {
    await tap('first');
    await saved('first').getByRole('button', {name: 'Cancel', exact: true}).tap();
    assert.deepEqual((await withoutGesture('fixture.clicks')).at(-1), {trusted: true, activated: true});
    await tap('first');
    await flip('first');
    await settle('first');
    await withoutGesture(flushMediaTasks);
    assert.deepEqual(await withoutGesture('fixture.events'), []);
    assert.deepEqual(await withoutGesture('fixture.requests'), ['first', 'first']);
    assert.equal(await saved('first').getByRole('button', {name: 'Cancel', exact: true}).isVisible(), true);
    await settle('first');
    const start = await until(nativeStart('first'));
    assert(start.trusted && start.visible && !start.muted, JSON.stringify(start));
    await until(nativeEnd('first'));
    await liveVisible(saved, live, 'first');
    assert.deepEqual(await withoutGesture('fixture.sound'), ['first', null]);
    return {trustedCancel: true, stalePlaybackEvents: 0, retryEnded: true};
  });

  await scenario('browser blocks autoplay', async ({saved, live, tap, flip, settle, withoutGesture, until}) => {
    await withoutGesture('fixture.blockNextPlay()');
    await tap('first');
    await flip('first');
    await settle('first');
    await until("document.querySelector('aside [role=status]').textContent.includes('Press play')");
    assert.equal(await saved('first').isVisible(), true);
    assert.equal(await live('first').isVisible(), false);
    const player = await withoutGesture("fixture.media('first')");
    assert(player.visible && player.paused && player.seconds === 0, JSON.stringify(player));
    assert.equal(await withoutGesture("fixture.video('first').controls"), true);
    assert.deepEqual(await withoutGesture('fixture.sound'), []);
    return {visibleNativeControls: true, playedDespiteBlock: false};
  });

  await scenario('native pause and resume', async ({saved, live, tap, flip, settle, withoutGesture, until}) => {
    await tap('first');
    await flip('first');
    await settle('first');
    await until(nativeStart('first'));
    await withoutGesture("fixture.pausedPlayer = fixture.video('first'); fixture.pausedPlayer.pause()");
    await until("fixture.media('first')?.paused && fixture.sound.at(-1) === null");
    assert.equal(await saved('first').isVisible(), true);
    assert.equal(await live('first').isVisible(), false);
    assert.equal(await withoutGesture("fixture.pausedPlayer === fixture.video('first')"), true);
    await withoutGesture('fixture.pausedPlayer.play()');
    await until(nativeEnd('first'));
    await liveVisible(saved, live, 'first');
    assert.deepEqual(await withoutGesture('fixture.sound'), ['first', null, 'first', null]);
    return {sameVisiblePlayer: true, resumedToEnd: true};
  });

  await scenario('retained cards lose playback and sharing authority', async ({saved, tap, settle, withoutGesture, until}) => {
    await tap('first');
    await withoutGesture('fixture.authorise(false)');
    assert.equal(await withoutGesture('fixture.playbackSignals.at(-1).aborted'), true);
    assert.equal(await saved('first').isVisible(), true);
    await settle('first');
    await withoutGesture(flushMediaTasks);
    assert.deepEqual(await withoutGesture('fixture.events'), []);
    assert.deepEqual(await withoutGesture('fixture.requests'), ['first']);

    await withoutGesture('fixture.authorise(true)');
    await tap('first');
    await settle('first');
    await until(nativeStart('first'));
    await withoutGesture("fixture.revokedPlayer = fixture.video('first')");
    await saved('second').getByRole('button', {name: 'Send video', exact: true}).tap();
    await until("document.querySelector('dialog[open]') && fixture.requests.at(-1) === 'second'");
    await withoutGesture('fixture.authorise(false)');
    assert.equal(await withoutGesture('fixture.revokedPlayer.paused && fixture.revokedPlayer.inert && fixture.revokedPlayer.isConnected'), true);
    assert.equal(await withoutGesture("!document.querySelector('dialog[open]')"), true);
    assert.equal(await saved('first').isVisible(), true);
    assert.equal(await saved('second').isVisible(), true);
    await settle('second');

    // Replay stale actions through the existing DOM to verify their handlers also
    // refuse them. Then settle the revoked share read before clearing the page.
    await withoutGesture(`(() => {
      const row = document.querySelector('[data-saved-post="second"]');
      row.querySelector('[data-saved-play]').click();
      [...row.querySelectorAll('button')].find(button => button.textContent === 'Send video').click();
    })()`);
    await withoutGesture(flushMediaTasks);
    assert.deepEqual(await withoutGesture('fixture.requests'), ['first', 'first', 'second']);
    assert.deepEqual(await withoutGesture('fixture.sound'), ['first', null]);
    assert.equal(await withoutGesture("!document.querySelector('dialog[open]')"), true);
    await withoutGesture('fixture.authorise(true)');
    await until('fixture.revokedPlayer.isConnected && !fixture.revokedPlayer.paused && !fixture.revokedPlayer.inert');
    assert.equal(await withoutGesture('fixture.requests.length'), 3);
    await withoutGesture('fixture.gone()');
    assert.equal(await saved('first').count(), 0);
    assert.equal(await saved('second').count(), 0);
    return {pendingPlaybackAborted: true, activePlaybackStopped: true, shareClosed: true, retainedUntilGone: true};
  });

  for (const operation of ['failure', 'pause', 'remove', 'close']) {
    await scenario(operation, async ({saved, live, tap, flip, settle, withoutGesture, until}) => {
      await tap('first');
      await flip('first');
      if (operation === 'failure') {
        await settle('first', false);
        await until("document.querySelector('aside [role=status]').textContent.length > 0");
      } else {
        const call = operation === 'remove' ? "remove('first')" : operation + '()';
        await withoutGesture('fixture.' + call);
        await settle('first');
      }
      await withoutGesture(flushMediaTasks);
      assert.deepEqual(await withoutGesture('fixture.events'), []);
      assert.deepEqual(await withoutGesture('fixture.sound'), []);
      if (operation !== 'remove') await liveVisible(saved, live, 'first');
      else assert.equal(await saved('first').count(), 0);
      return {stalePlaybackEvents: 0};
    });
  }

  console.log(JSON.stringify({passed: true, fixture: 'generated video and tone, controlled verified-byte read', scenarios: outcomes}));
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}

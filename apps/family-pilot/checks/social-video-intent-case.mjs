import assert from 'node:assert/strict';

export const socialVideoViewports = [
  {width: 320, height: 720},
  {width: 390, height: 844},
  {width: 1280, height: 900},
];
export const socialVideoCompanions = ['none', 'audio', 'picture'];

// Use genuine browser touch input, including separate start and end so the
// ready-copy render can happen with a finger still over Get.
function sendTouch(touch, type, point) {
  return touch.send('Input.dispatchTouchEvent', {type, touchPoints: point ? [point] : []});
}

function getPoints(rect) {
  const center = {x: rect.x + rect.width / 2, y: rect.y + rect.height / 2};
  const nearCorners = [rect.x + 2, rect.x + rect.width - 2].flatMap(x =>
    [rect.y + 2, rect.y + rect.height - 2].map(y => ({x, y})));
  return [center, ...nearCorners];
}

async function hitControls(page, points) {
  return page.evaluate(points => points.map(({x, y}) => {
    const node = document.elementFromPoint(x, y)?.closest('button, summary, a[href], input, video[controls]');
    if (!node || node.matches(':disabled, [aria-disabled="true"]')) return null;
    return node.dataset.action || node.localName;
  }), points);
}

async function setup(page, get, companion, retry, settleScroll) {
  await page.evaluate(({companion, retry}) => window.fixture.setupVideoIntent(companion, retry), {companion, retry});
  await get.evaluate(button => button.scrollIntoView({block: 'center', behavior: 'instant'}));
  await settleScroll(page);
}

async function observation(page) {
  return page.evaluate(() => {
    const video = document.querySelector('#clip-player');
    const reply = document.querySelector('[data-clip-id="base"] [data-action="reply"]');
    return {
      actions: [...window.fixture.videoIntentActions()],
      paused: video.paused,
      time: video.currentTime,
      replyExpanded: reply?.getAttribute('aria-expanded'),
    };
  });
}

export async function checkSocialVideoIntent({page, touch, companion, settleScroll, presentedFrames}) {
  const row = page.locator('#room-timeline [data-entry-type="clip"][data-clip-id="base"]');
  // The longer retry label may wrap on the narrow layouts.
  const retry = companion === 'audio';
  const get = row.getByRole('button', {name: retry ? /^Video did not arrive · Try again:/ : /^Get video:/});
  const play = row.getByRole('button', {name: /^Play video:/});
  await setup(page, get, companion, retry, settleScroll);
  const listen = row.getByRole('button', {name: 'Play audio', exact: true});
  if (companion === 'audio') await listen.waitFor();
  if (companion === 'picture') await row.getByRole('button', {name: /^Show picture:/}).waitFor();
  await row.getByRole('button', {name: 'Share', exact: true}).waitFor();
  await row.getByRole('button', {name: 'Reply', exact: true}).waitFor();
  const status = page.locator('#stream-status');
  const statusBefore = await status.boundingBox();
  const getBox = await get.boundingBox();
  assert(getBox && getBox.width >= 44 && getBox.height >= 44, 'Get must initially have a visible touch target');
  const points = getPoints(getBox);
  assert.equal((await hitControls(page, points))[0], 'get', 'touch begins on the visible Get button');

  await row.evaluate(card => {
    window.__socialIntentInput = [];
    for (const type of ['pointerdown', 'click']) card.addEventListener(type, event => {
      if (window.__socialIntentInput.length >= 30) return;
      window.__socialIntentInput.push({
        type,
        action: event.target.closest('[data-action]')?.dataset.action ?? null,
        pointer: event.pointerType ?? null,
        trusted: event.isTrusted,
      });
    }, true);
  });
  await sendTouch(touch, 'touchStart', points[0]);
  const start = await page.evaluate(() => window.__socialIntentInput[0]);
  let retryProgress;
  try {
    assert.deepEqual(start, {type: 'pointerdown', action: 'get', pointer: 'touch', trusted: true});
    if (retry) {
      const listenBefore = await listen.boundingBox();
      await page.evaluate(() => window.fixture.setVideoIntentPhase('preparing'));
      const progress = row.getByRole('button', {name: /^Preparing video… 50%:/});
      await progress.waitFor();
      const listenDuring = await listen.boundingBox();
      const activeOldTargets = await hitControls(page, points);
      assert(await progress.isDisabled(), 'progress must not accept another request');
      assert(listenDuring.y >= listenBefore.y - 2, 'shorter progress copy must not move audio up into the retry target');
      assert(activeOldTargets.every(target => target === null), 'the old retry position stays inert during progress');
      retryProgress = {listenBefore, listenDuring, activeOldTargets};
    }
    await page.evaluate(() => window.fixture.setVideoIntentPhase('ready'));
    await play.waitFor();
  } finally {
    await sendTouch(touch, 'touchEnd');
  }
  await page.evaluate(() => window.fixture.frame());
  const statusAfter = await status.boundingBox();
  const afterHeldTouch = await observation(page);
  assert.deepEqual(afterHeldTouch, {actions: [], paused: true, time: 0, replyExpanded: 'false'},
    'a touch that started on Get must not activate the newly ready video or another action');

  const replacementTargets = await hitControls(page, points);
  for (const point of points) await page.touchscreen.tap(point.x, point.y);
  await page.evaluate(() => window.fixture.frame());
  const afterOldTaps = await observation(page);
  assert.deepEqual(afterOldTaps, afterHeldTouch,
    'a fresh tap at the former Get position must leave the video and companion actions untouched');
  assert(replacementTargets.every(target => target === null),
    'the former Get touch target must be inert when the video is ready');
  assert(statusAfter.height >= statusBefore.height - 1,
    'the shorter ready status above the feed must not collapse the reserved space');
  assert(await get.isHidden(), 'the old Get control must be gone from the accessible controls');

  const playBox = await play.boundingBox();
  assert(playBox && playBox.width >= 44 && playBox.height >= 44, 'ready Play must have a usable touch target');
  const [target] = getPoints(playBox);
  assert.equal((await hitControls(page, [target]))[0], 'play', 'Play must be unobstructed');
  await page.touchscreen.tap(target.x, target.y);
  await page.waitForFunction(() => !document.querySelector('#clip-player').paused);
  const touchPlayback = await presentedFrames(page);
  assert(await play.isHidden(), 'inline playback must leave only the active playback controls');
  assert.deepEqual((await observation(page)).actions, ['play'], 'a fresh touch on Play starts the picture once');
  const touchedPlay = await page.evaluate(() => window.__socialIntentInput.find(event => event.type === 'click' && event.action === 'play'));
  assert.deepEqual(touchedPlay, {type: 'click', action: 'play', pointer: 'touch', trusted: true});

  // Space activates a button on keyup. A readiness render between those events
  // must not transfer that activation from Get to Play.
  await setup(page, get, companion, retry, settleScroll);
  await get.focus();
  assert(await get.evaluate(button => document.activeElement === button), 'Get must receive keyboard focus');
  await page.keyboard.down('Space');
  await page.evaluate(() => window.fixture.setVideoIntentPhase('ready'));
  await play.waitFor();
  await page.keyboard.up('Space');
  await page.evaluate(() => window.fixture.frame());
  const afterHeldKey = await observation(page);
  assert(afterHeldKey.paused && afterHeldKey.actions.length === 0, 'held Space on Get must not activate Play');

  // Traverse the real tab order so a visible, focusable Play is required.
  for (let i = 0; i < 40 && !await play.evaluate(button => document.activeElement === button); i++) {
    await page.keyboard.press('Tab');
  }
  assert(await play.evaluate(button => document.activeElement === button), 'Tab must reach ready Play');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !document.querySelector('#clip-player').paused);
  const keyboardPlayback = await presentedFrames(page);
  assert.deepEqual((await observation(page)).actions, ['play'], 'Enter on the focused Play starts the picture once');

  await setup(page, get, companion, retry, settleScroll);
  await get.focus();
  assert(await get.evaluate(button => document.activeElement === button), 'Get must receive keyboard focus');
  await page.keyboard.down('Space');
  try {
    await page.evaluate(() => window.fixture.setVideoIntentPhase('unavailable'));
  } finally {
    await page.keyboard.up('Space');
  }
  assert(await get.isHidden() && await play.isHidden(), 'without a holder neither action is offered');
  const holderLost = await row.evaluate(card => {
    const focused = document.activeElement;
    return card.contains(focused) && focused.getBoundingClientRect().height > 0;
  });
  assert(holderLost, 'when the holder vanishes, focus must stay at the same card');
  await page.keyboard.press('Tab');
  const holderLostNextAction = await row.evaluate(card => {
    const focused = document.activeElement;
    return card.contains(focused) && focused.matches('button:not([hidden]), summary');
  });
  assert(holderLostNextAction, 'Tab must reach a remaining action after the holder vanishes');
  const afterHolderLost = await observation(page);
  assert(afterHolderLost.paused && afterHolderLost.actions.length === 0,
    'a held key must not request or play a video after its holder vanishes');

  return {getBox, playBox, points, start, statusBefore, statusAfter, retryProgress, afterHeldTouch, replacementTargets, afterOldTaps,
    touchedPlay, touchPlayback, afterHeldKey, keyboardPlayback, holderLost, holderLostNextAction, afterHolderLost};
}

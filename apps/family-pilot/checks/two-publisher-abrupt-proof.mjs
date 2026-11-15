import assert from 'node:assert/strict';

// This predicate runs in the viewer. A card may arrive more than once.
function freshSurvivorCard(mark) {
  const envelope = window.twoPublisherProbe.cards.slice(mark.receiptIndex).find(item =>
    item.type === 'source-clip/1' && item.payload?.type === 'clip-card' &&
    item.source.member === mark.member && item.source.sourceKey === mark.key &&
    item.source.generation === mark.generation && item.payload.sourceKey === mark.key &&
    !mark.knownIds.includes(item.payload.clipId) && item.payload.issuedAtMs >= mark.atMs
  );
  return envelope?.payload.clipId;
}

export async function runAbruptDepartureProof({
  host, viewer, tabA, tabB, ids, prepare, owned, ready, remaining, bounded, base,
  checks, evidence, setStage, setFailureTarget
}) {
  const page = viewer.p;
  const player = page.locator('#clip-player');
  const timeout = ms => Math.min(ms, remaining());
  const draft = 'draft remains after a member leaves';

  async function play(row, id, previousPlays) {
    assert.equal(await page.evaluate(() => twoPublisherProbe.plays.length), previousPlays);
    await row.locator('[data-action="play"]').click();
    await page.waitForFunction(id => {
      const video = document.querySelector('#clip-player');
      return video?.closest('li')?.dataset.clipId === id && !video.paused &&
        video.currentTime > .4 && video.videoWidth > 0 && video.getVideoPlaybackQuality().totalVideoFrames > 0;
    }, id, {timeout: timeout(60000)});

    const read = () => player.evaluate(v => ({time: v.currentTime, frames: v.getVideoPlaybackQuality().totalVideoFrames}));
    const first = await read();
    await page.waitForFunction(first => {
      const v = document.querySelector('#clip-player');
      return !v.paused && v.currentTime > first.time + .3 && v.getVideoPlaybackQuality().totalVideoFrames > first.frames;
    }, first, {timeout: timeout(10000)});
    const second = await read();
    assert.equal(await page.evaluate(id => twoPublisherProbe.clicks.filter(c => c.trusted && c.clipId === id).length, id), 1);
    assert.equal(await page.evaluate(() => twoPublisherProbe.plays.length), previousPlays + 1);
    return {first, second};
  }

  const inspectPlayingVideo = (throughEnd = false) => bounded(player.evaluate((v, throughEnd) => {
    const entry = twoPublisherProbe.blobs.find(x => x.url === v.src);
    if (!entry) throw Error('Selected video blob unavailable');
    return window.inspectResizeFrames(entry.blob, throughEnd);
  }, throughEnd), 30000);

  setStage('retained-copy-before-departure');
  const retained = await prepare(ids.a);
  assert.equal(await page.evaluate(() => twoPublisherProbe.plays.length), 0);
  checks.departedPostVerifiedBeforeDeparture = true;
  await page.fill('#chat-text', draft);

  setStage('abrupt-owner-departure');
  await owned.checkpoint('before-abrupt-owner-departure');
  await host.c.close();
  assert(host.p.isClosed() && tabA.isClosed());
  await ready(page, 1);
  assert.equal(await page.locator('#chat-text').inputValue(), draft);
  checks.abruptContextClosedAndDraftPreserved = true;

  // Green first appears on the surviving captured tab after the owner has gone.
  await tabB.evaluate(() => { window.fixtureColour = '#1a9a30'; });
  const departure = await page.evaluate(ids => ({
    atMs: Date.now(), receiptIndex: twoPublisherProbe.cards.length,
    knownIds: twoPublisherProbe.cards.filter(m => m.type === 'source-clip/1' && m.payload?.type === 'clip-card').map(m => m.payload.clipId),
    member: ids.bMember, key: ids.bKey, generation: ids.bGeneration
  }), ids);

  setStage('retained-post-play');
  assert.equal(await retained.getAttribute('data-local'), 'true');
  evidence.retainedPlayback = await play(retained, ids.a, 0);
  checks.departedPostFirstPlayedAfterDeparture = true;
  await page.addScriptTag({url: new URL('/two-publisher-inspect.js', base).href});
  const resize = await inspectPlayingVideo();
  assert(resize.before > 0 && resize.after > 0);
  assert(resize.samples.every(s => s.width === 640 && s.height === 360));
  checks.decodedFramesAcrossResize = true;
  evidence.decodedResize = resize;

  setStage('survivor-post');
  const handle = await page.waitForFunction(freshSurvivorCard, departure, {timeout: timeout(100000)});
  const later = await handle.jsonValue();
  await handle.dispose();
  setFailureTarget(later);
  const fresh = await prepare(later);
  const playback = await play(fresh, later, 1);
  checks.newSurvivorPostAndExplicitPlayback = true;
  evidence.departure = {knownCount: departure.knownIds.length, newPostReceivedAfterDeparture: true,
    newPostIssuedAfterDeparture: true, ...playback};

  setStage('post-departure-content');
  const visual = await inspectPlayingVideo(true);
  assert(visual.green > 0, 'Fresh post lacks the visual marker set after departure');
  checks.postDepartureCaptureContent = true;
  evidence.freshVisual = {greenSamples: visual.green};
}

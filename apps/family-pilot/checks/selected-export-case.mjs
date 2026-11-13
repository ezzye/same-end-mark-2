import assert from 'node:assert/strict';
import twitterText from 'twitter-text';
import {observation, passiveCheckpoint, playPost} from './social-feed-journey-observer.mjs';

// Generated, source-signed media over the ordinary peer link. Native sharing
// and clipboard are browser handoff stubs; downloaded bytes are actually read.
export async function runSelectedExportCase({host, viewer, invite, inputObjects,
  sourcePlayable, actualPost, prepareVideo, pause, wait, screenshot, hash, result}) {
  const caption = 'Generated test: moving colours and a steady tone. 球⚽';
  const card = await actualPost(host, viewer, inputObjects, caption);
  await prepareVideo(viewer, card.clipId);
  await wait(viewer, id => [...document.querySelectorAll('li[data-entry-type="clip"]')]
    .some(row => row.dataset.clipId === id && row.dataset.postFormat === 'video'), card.clipId, 45000);
  await playPost(viewer, card.clipId, 'video');
  await pause(viewer, 'video');
  await viewer.evaluate(() => { window.__exportPlayer = document.getElementById('clip-player'); });
  const start = await observation(viewer);
  const position = start.media.find(media => media.id === 'clip-player').time;

  const row = viewer.locator(`li[data-clip-id="${card.clipId}"]`);
  const dialog = viewer.locator('dialog.selected-share[open]');
  const button = name => dialog.getByRole('button', {name, exact: true});
  const prepared = () => wait(viewer, () => {
    const node = document.querySelector('dialog.selected-share[open]');
    return [...(node?.querySelectorAll('button') || [])]
      .some(button => button.textContent === 'Download media' && !button.hidden);
  }, undefined, 20000);
  await viewer.evaluate(() => {
    window.__exportHandoff = {copies: [], files: [], mode: 'success'};
    Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {
      writeText: async text => {
        if (window.__exportHandoff.copyMode === 'denied') throw new DOMException('Denied', 'NotAllowedError');
        window.__exportHandoff.copies.push(text);
      }
    }});
    Object.defineProperty(navigator, 'canShare', {configurable: true, value: () => false});
    Object.defineProperty(navigator, 'share', {configurable: true, value: async data => {
      if (window.__exportHandoff.mode === 'cancel') throw new DOMException('Cancelled', 'AbortError');
      const file = data.files?.[0];
      const bytes = file ? await file.arrayBuffer() : null;
      window.__exportHandoff.files.push({text: data.text, name: file?.name, type: file?.type,
        bytes: file?.size, sha256: bytes ? [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
          .map(value => value.toString(16).padStart(2, '0')).join('') : null});
    }});
  });

  await passiveCheckpoint(viewer, 'denied source permission', async () => {
    assert.equal(await host.locator('#clip-export-opt-in').isChecked(), false);
    await row.locator('[data-action="share-clip"]').click();
    await button('Prepare selected clip').click();
    await wait(viewer, () => document.querySelector('dialog.selected-share[open] [role="status"]')
      ?.textContent.includes('Permission was not received'), undefined, 10000);
    assert.equal(await button('Download media').isVisible(), false);
    assert.equal(await button('Share file').isVisible(), false);
  }, 200);
  result.checks.exportRequiresSourcePermission = true;

  await host.locator('#directory-host > summary').click();
  const listing = host.locator('#directory-listing');
  await listing.locator('[name="title"]').fill('Synthetic selected-export room');
  await listing.locator('[name="description"]').fill('Generated local export trial');
  await listing.locator('[name="host"]').fill('Synthetic source');
  await listing.locator('[name="listed"]').check();
  await listing.locator('button[type="submit"], button:not([type])').first().click();
  await wait(host, () => document.querySelector('#directory-host-status')?.textContent
    === 'Room listing saved. People can request an invitation.');
  await host.locator('#clip-export-opt-in').check();
  await passiveCheckpoint(viewer, 'prepare and download selected video', async () => {
    await button('Prepare selected clip').click();
    await prepared();
    assert.equal(await button('Share file').isVisible(), false, 'unsupported native share stays hidden');
    await wait(viewer, () => {
      const media = document.querySelector('dialog.selected-share[open] video');
      return media?.readyState >= 2 && media.videoWidth > 0 && media.paused && media.muted;
    });
    await screenshot(viewer, 'export-preview');
    const event = viewer.waitForEvent('download', {timeout: 10000});
    await button('Download media').click();
    const download = await event;
    assert.equal(download.suggestedFilename(), 'same-end-clip.mp4');
    const stream = await download.createReadStream();
    assert(stream, 'actual download bytes required');
    const chunks = []; for await (const chunk of stream) chunks.push(chunk);
    const bytes = Buffer.concat(chunks);
    assert.equal(hash(bytes), hash(sourcePlayable), 'download must contain only the selected signed clip');
    await button('Copy caption').click();
    await wait(viewer, () => window.__exportHandoff.copies.length === 1);
    const text = await viewer.evaluate(() => window.__exportHandoff.copies[0]);
    const roomId = new URLSearchParams(new URL(invite).hash.slice(1)).get('room');
    const expected = `${caption}\n\nSource: clip supplied by the room sharer.\n\nJoin our private watchalong: https://www.sameend.com/?publicRoom=${roomId}`;
    assert.equal(text, expected);
    await viewer.evaluate(() => { window.__exportHandoff.copyMode = 'denied'; });
    await button('Copy caption').click();
    await wait(viewer, () => document.querySelector('dialog.selected-share[open] [role="status"]')
      ?.textContent.includes('Select and copy the full prepared caption'));
    assert.equal(await dialog.locator('[data-share-caption]').textContent(), expected);
    assert(await dialog.locator('[data-share-caption]').isVisible());
    await viewer.evaluate(() => { window.__exportHandoff.copyMode = 'success'; });
    for (const [key, value] of new URLSearchParams(new URL(invite).hash.slice(1))) {
      if (key !== 'room' && value.length > 16) assert(!text.includes(value), 'private invitation field leaked');
    }
    const fit = (await dialog.locator('p').allTextContents()).find(text => text.startsWith('X: '));
    assert(fit?.startsWith(`X: ${twitterText.parseTweet(expected).weightedLength}/280`));
    result.evidence.selectedDownload = {sha256: hash(bytes), bytes: bytes.length,
      mime: 'video/mp4', exactSelectedClip: true, publicLinkOnly: true, weightedFit: true, manualFullCaptionFallback: true};
  }, 200);
  result.checks.verifiedSelectedDownloadAndCaption = true;

  await passiveCheckpoint(viewer, 'native file handoff and cancellation', async () => {
    await viewer.evaluate(() => Object.defineProperty(navigator, 'canShare', {
      configurable: true, value: data => data.files?.length === 1
    }));
    await button('Prepare selected clip').click(); await prepared();
    await button('Share file').click();
    await wait(viewer, () => window.__exportHandoff.files.length === 1);
    const payload = await viewer.evaluate(() => window.__exportHandoff.files[0]);
    assert.equal(payload.sha256, hash(sourcePlayable));
    assert.equal(payload.type, 'video/mp4');
    assert.equal(payload.bytes, sourcePlayable.length);
    assert.equal(payload.text, await viewer.evaluate(() => window.__exportHandoff.copies[0]));
    await viewer.evaluate(() => { window.__exportHandoff.mode = 'cancel'; });
    await button('Share file').click();
    await wait(viewer, () => document.querySelector('dialog.selected-share[open] [role="status"]')
      ?.textContent.includes('Share cancelled'));
    assert.equal(await dialog.locator('textarea').inputValue(), caption);
    result.evidence.nativeFileHandoff = {selectedSha256: payload.sha256, cancellationKeepsDraft: true,
      browserStub: true, actualExternalTarget: false, posted: false};
  }, 200);
  result.checks.nativeFileHandoffAndCancel = true;

  const beforePreview = await observation(viewer);
  await button('Play muted preview').click();
  await wait(viewer, () => {
    const media = document.querySelector('dialog.selected-share[open] video');
    return media && !media.paused && media.muted && media.currentTime > 0.15;
  });
  const afterPreview = await observation(viewer);
  const previewCalls = afterPreview.observer.calls.slice(beforePreview.observer.calls.length);
  assert.equal(previewCalls.length, 1, 'one explicit preview action must cause one play');
  assert.equal(previewCalls[0].activation, true);
  assert.equal(afterPreview.media.find(media => media.id === 'clip-player').paused, true);
  await button('Pause preview').click();
  assert(await dialog.locator('video').evaluate(media => media.paused && media.muted));
  result.evidence.explicitPreview = {oneActivatedPlay: true, muted: true, pausedAfter: true};
  result.checks.exportPreviewExplicitOnly = true;

  await passiveCheckpoint(viewer, 'withdrawal blocks prepared handoff', async () => {
    const revokes = await viewer.evaluate(() => window.__socialWire.cards
      .filter(card => card.type === 'export-permission-revoke').length);
    await host.locator('#clip-export-opt-in').uncheck();
    await wait(viewer, count => window.__socialWire.cards
      .filter(card => card.type === 'export-permission-revoke').length > count, revokes, 10000);
    await button('Share file').click();
    assert.equal(await viewer.evaluate(() => window.__exportHandoff.files.length), 1);
    assert.equal(await button('Download media').isVisible(), false);
    await button('Close').click();
    await row.locator('[data-action="share-clip"]').click();
    assert.equal(await dialog.locator('textarea').inputValue(), caption);
    await button('Close').click();
  }, 200);
  result.checks.revocationBlocksPreparedExport = true;

  await passiveCheckpoint(viewer, 'own words only', async () => {
    for (const [sender, text] of [[host, 'Private source conversation, not for export'],
      [viewer, 'My own view of this generated clip']]) {
      await sender.fill('#chat-text', text); await sender.click('#chat-send');
      await wait(viewer, text => [...document.querySelectorAll('li[data-entry-type="text"]')]
        .some(row => row.textContent.includes(text)), text);
    }
    const received = viewer.locator('li[data-entry-type="text"]').filter({hasText: 'Private source conversation, not for export'});
    assert.equal(await received.locator('[data-action="share-own"]').count(), 0);
    const own = viewer.locator('li[data-entry-type="text"]').filter({hasText: 'My own view of this generated clip'});
    await own.locator('[data-action="share-own"]').click();
    await button('Copy caption').click();
    await wait(viewer, () => window.__exportHandoff.copies.length === 2);
    const copied = await viewer.evaluate(() => window.__exportHandoff.copies[1]);
    assert(copied.startsWith('My own view of this generated clip'));
    assert(!copied.includes('Private source conversation'));
    await screenshot(viewer, 'export-own-text');
    await viewer.evaluate(() => { window.__exportHandoff.copyMode = 'denied'; });
    await button('Copy caption').click();
    await wait(viewer, () => document.querySelector('dialog.selected-share[open] [role="status"]')
      ?.textContent.includes('Select and copy the full prepared caption'));
    assert.equal(await dialog.locator('[data-share-caption]').textContent(), copied);
    assert(await dialog.locator('[data-share-caption]').isVisible());
    await viewer.evaluate(() => { window.__exportHandoff.copyMode = 'success'; });
    result.evidence.ownTextManualFallback = true;
    const boundary = '球'.repeat(120);
    assert(twitterText.parseTweet(boundary).valid, 'Caption must fit before public link');
    await dialog.locator('textarea').fill(boundary);
    await button('Prepare share text').click();
    await wait(viewer, () => document.querySelector('dialog.selected-share[open] [role="status"]')
      ?.textContent.includes('public listing confirmed'));
    const roomId = new URLSearchParams(new URL(invite).hash.slice(1)).get('room');
    const fullText = `${boundary}\n\nJoin our private watchalong: https://www.sameend.com/?publicRoom=${roomId}`;
    const weighted = twitterText.parseTweet(fullText);
    assert(weighted.weightedLength > 280 && !weighted.valid);
    const fit = (await dialog.locator('p').allTextContents()).find(text => text.startsWith('X: '));
    assert.equal(fit, `X: ${weighted.weightedLength}/280 weighted characters — edit to fit`);
    result.evidence.ownTextFit = {fullPayloadCounted: true, publicLinkCrossesLimit: true, overLimitWarned: true, truncated: false};
    await button('Close').click();
  }, 200);
  result.checks.ownTextOnlyExport = true;

  const end = await observation(viewer);
  assert(await viewer.evaluate(() => document.getElementById('clip-player') === window.__exportPlayer));
  const player = end.media.find(media => media.id === 'clip-player');
  assert(player?.paused && Math.abs(player.time - position) < 0.15, 'export changed paused playback');
  assert.equal(end.observer.calls.length, start.observer.calls.length + 1, 'unexpected media start outside explicit preview');
  result.evidence.exportPlayback = {positionBefore: position, positionAfter: player.time,
    samePlayer: true, paused: true, unsolicitedPlay: false, explicitMutedPreviewPlays: 1};
  result.checks.exportPreservesPlayback = true;
  await listing.locator('[name="listed"]').uncheck();
  await listing.locator('button[type="submit"], button:not([type])').first().click();
  await wait(host, () => document.querySelector('#directory-host-status')?.textContent === 'Room listing saved.');
  result.checks.exportRoomUnlisted = true;
}

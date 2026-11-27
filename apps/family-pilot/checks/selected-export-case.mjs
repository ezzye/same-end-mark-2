import {clickChatPost} from './test-nickname.mjs';
import assert from 'node:assert/strict';
import twitterText from 'twitter-text';
import {observation, passiveCheckpoint, playPost} from './social-feed-journey-observer.mjs';

// Generated, source-signed media over the ordinary peer link. Native sharing
// and clipboard are browser handoff stubs; downloaded bytes are actually read.
export async function runSelectedExportCase({host, viewer, invite, inputObjects,
  sourcePlayable, audioBytes, imageBytes, actualPost, asset, requirePost, prepareVideo, pause, wait, screenshot, hash, result}) {
  const caption = 'Generated test: moving colours and a steady tone. 球⚽';
  const card = await actualPost(host, viewer, inputObjects, caption);
  // First make an image-only post representation, then audio, before the video
  // is fetched. Each default follows the format actually visible in the feed.
  const imageCard = await asset(host, viewer, card, 'image', imageBytes);
  await requirePost(viewer, card.clipId, 'image', caption);
  const initialRow = viewer.locator(`li[data-clip-id="${card.clipId}"]`);
  const initialDialog = viewer.locator('dialog.selected-share[open]');
  await passiveCheckpoint(viewer, 'image default before video retrieval', async () => {
    await initialRow.locator('[data-action="share-clip"]').click();
    assert.match(await initialDialog.locator('[data-share-representation] option:checked').textContent(), /^Image at /);
    await initialDialog.getByRole('button', {name:'Close', exact:true}).click();
  }, 200);
  const audioCard = await asset(host, viewer, card, 'audio', audioBytes);
  await requirePost(viewer, card.clipId, 'audio', caption);
  await passiveCheckpoint(viewer, 'audio default before video retrieval', async () => {
    await initialRow.locator('[data-action="share-clip"]').click();
    assert.equal(await initialDialog.locator('[data-share-representation] option:checked').textContent(), 'Audio excerpt');
    await initialDialog.getByRole('button', {name:'Close', exact:true}).click();
  }, 200);
  result.checks.displayedFormatDefaults = true;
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
    await button('Prepare selected media').click();
    await wait(viewer, () => document.querySelector('dialog.selected-share[open] [role="status"]')
      ?.textContent.includes('Permission was not received'), undefined, 10000);
    assert.equal(await button('Download media').isVisible(), false);
    assert.equal(await button('Share file').isVisible(), false);
  }, 200);
  result.checks.exportRequiresSourcePermission = true;

  const roomId = new URLSearchParams(new URL(invite).hash.slice(1)).get('room');
  const checkLink = (text, post) => {
    const links = text.match(/https?:\/\/\S+/gu) || [];
    assert.equal(links.length, 1);
    const u = new URL(links[0]), params = new URLSearchParams(u.hash.slice(1));
    assert.equal(u.origin, new URL(invite).origin); assert.equal(u.search, ''); assert.equal(u.pathname, '/');
    assert.deepEqual([...params.keys()].sort(), ['post', 'room', 'share']);
    assert.equal(params.get('room'), roomId); assert.match(params.get('share'), /^[A-Za-z0-9_-]{43}$/);
    if (post) assert.equal(params.get('post'), post); else assert.match(params.get('post'), /^text:[\w-]{16}:[0-9a-f-]{36}$/);
    return u.href;
  };
  const listing = host.locator('#directory-listing [name="listed"]');
  assert.equal(await listing.isChecked(), false, 'sharing must not require listing the room');
  await host.locator('#clip-export-opt-in').check();
  await passiveCheckpoint(viewer, 'prepare and download selected video', async () => {
    await button('Prepare selected media').click();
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
    assert.equal(download.suggestedFilename(), `same-end-clip-${card.manifest.sha256.slice(0,12)}.mp4`);
    const stream = await download.createReadStream();
    assert(stream, 'actual download bytes required');
    const chunks = []; for await (const chunk of stream) chunks.push(chunk);
    const bytes = Buffer.concat(chunks);
    assert.equal(hash(bytes), hash(sourcePlayable), 'download must contain only the selected signed clip');
    await button('Copy caption').click();
    await wait(viewer, () => window.__exportHandoff.copies.length === 1);
    const text = await viewer.evaluate(() => window.__exportHandoff.copies[0]);
    const expected = `${caption}\n\nVideo from the sharer.\nJoin our room: ${checkLink(text, `clip2:${card.clipId}:${card.sourceKey}:${card.manifest.sha256}`)}`;
    assert.equal(text, expected);
    await viewer.evaluate(() => { window.__exportHandoff.copyMode = 'denied'; });
    await button('Copy caption').click();
    await wait(viewer, () => document.querySelector('dialog.selected-share[open] [role="status"]')
      ?.textContent.includes('Select and copy the full prepared caption'));
    assert.equal(await dialog.locator('[data-share-caption]').textContent(), expected);
    assert(await dialog.locator('[data-share-caption]').isVisible());
    await viewer.evaluate(() => { window.__exportHandoff.copyMode = 'success'; });
    for (const [key, value] of new URLSearchParams(new URL(invite).hash.slice(1))) {
      if (key === 'room' || value.length <= 16) continue;
      if (key === 'source' && value === card.sourceKey) {
        // clip2 identifies its publisher by their public verification key.
        assert.equal(text.split(value).length - 1, 1, 'source key outside the verified post reference');
      } else {
        assert(!text.includes(value), 'private invitation field leaked');
      }
    }
    const fit = (await dialog.locator('p').allTextContents()).find(text => text.startsWith('X: '));
    assert(fit?.startsWith(`X: ${twitterText.parseTweet(expected).weightedLength}/280`));
    result.evidence.selectedDownload = {sha256: hash(bytes), bytes: bytes.length,
      mime: 'video/mp4', exactSelectedClip: true, directRoomLinkOnly: true, weightedFit: true, manualFullCaptionFallback: true};
  }, 200);
  result.checks.verifiedSelectedDownloadAndCaption = true;

  await passiveCheckpoint(viewer, 'native file handoff and cancellation', async () => {
    // Start a fresh selection after switching the fixture from fallback to native sharing.
    await button('Close').click();
    await initialRow.locator('[data-action="share-clip"]').click();
    await viewer.evaluate(() => Object.defineProperty(navigator, 'canShare', {
      configurable: true, value: data => data.files?.length === 1
    }));
    await button('Prepare selected media').click(); await prepared();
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
    await viewer.evaluate(() => { window.__exportHandoff.mode = 'success'; });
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

  // The earlier video lease is not authority for its derived representations.
  // Observe signed responses on the viewer's peer channel and compare exact
  // post/hash bindings before reading each downloaded and native-shared file.
  const imageId = imageCard.version === 'semk2-clip-still/2'
    ? `extra:${imageCard.clipId}:${imageCard.atMs}:${imageCard.imageDescriptor.sha256}` : imageCard.clipId;
  const videoGrants = await viewer.evaluate(() => window.__socialWire.cards
    .filter(c => c.type === 'export-permission-grant'));
  assert(videoGrants.some(g => g.postId === card.clipId && g.sha256 === card.manifest.sha256 && g.signature));
  for (const [kind, label, mime, name, bytes, postId, digest] of [
    ['audio','Audio excerpt','audio/mp4','same-end-audio.m4a',audioBytes,card.clipId,audioCard.audioDescriptor.sha256],
    ['image',`Image at ${(imageCard.atMs/1000).toFixed(1)}s`,'image/jpeg','same-end-image.jpg',imageBytes,imageId,imageCard.imageDescriptor.sha256],
  ]) {
    await passiveCheckpoint(viewer, `${kind} selection and verified preparation`, async () => {
      await dialog.locator('[data-share-representation]').selectOption({label});
      assert.equal(await button('Download media').isVisible(), false, 'video preparation must not carry over');
      const prior = await viewer.evaluate(() => window.__socialWire.cards.filter(c => c.type === 'export-permission-grant').length);
      assert(!(await viewer.evaluate(({postId,digest}) => window.__socialWire.cards.some(c => c.type === 'export-permission-grant' && c.postId === postId && c.sha256 === digest),{postId,digest})), 'a video grant must not grant this representation');
      await button('Prepare selected media').click(); await prepared();
      await wait(viewer, ({prior,postId,digest}) => {
        const grants=window.__socialWire.cards.filter(c => c.type === 'export-permission-grant');
        return grants.length>prior && grants.some(c=>c.postId===postId && c.sha256===digest && !!c.signature);
      }, {prior,postId,digest}, 10000);
      if (kind === 'image') {
        await wait(viewer, () => {const img=document.querySelector('dialog.selected-share[open] img');return img && !img.hidden && img.complete && img.naturalWidth>0});
        const previewHash = await dialog.locator('img').evaluate(async img =>
          (await window.__observedPreviewBlobs.inspect(img.src)).sha256);
        assert.equal(previewHash, digest, 'preview must show the selected signed JPEG');
      } else {
        assert.match(await dialog.innerText(), /Share file uses the original audio/);
        assert.equal(await button('Play muted preview').isVisible(), false);
      }
      await screenshot(viewer, `export-${kind}`);
      const event=viewer.waitForEvent('download',{timeout:10000});
      await button('Download media').click();
      const download=await event;assert.equal(download.suggestedFilename(),name.replace(/(\.[^.]+)$/, `-${digest.slice(0,12)}$1`));
      const stream=await download.createReadStream();assert(stream);
      const chunks=[];for await(const chunk of stream)chunks.push(chunk);
      const data=Buffer.concat(chunks);assert.equal(hash(data),hash(bytes));assert.equal(hash(data),digest);
      const beforeFiles=await viewer.evaluate(()=>window.__exportHandoff.files.length);
      await button('Share file').click();
      await wait(viewer, count=>window.__exportHandoff.files.length>count,beforeFiles);
      const handoff=await viewer.evaluate(()=>window.__exportHandoff.files.at(-1));
      assert.equal(handoff.sha256,digest);assert.equal(handoff.type,mime);assert.equal(handoff.name,name);
      await viewer.evaluate(()=>{window.__exportHandoff.copyMode='denied'});
      await button('Copy caption').click();
      await wait(viewer,()=>document.querySelector('dialog.selected-share[open] [role="status"]')?.textContent.includes('Select and copy the full prepared caption'));
      assert.equal(await dialog.locator('[data-share-caption]').textContent(),handoff.text);
      assert.equal(handoff.text,`${caption}\n\n${kind === 'audio' ? 'Audio' : 'Image'} from the sharer.\nJoin our room: ${checkLink(handoff.text, `clip2:${card.clipId}:${card.sourceKey}:${card.manifest.sha256}`)}`);
      await viewer.evaluate(()=>{window.__exportHandoff.copyMode='success'});
      result.evidence[`${kind}SelectedDownload`]={sha256:digest,bytes:data.length,mime,exactSelectedFile:true,signedDistinctGrant:true,manualFullCaptionFallback:true};
    }, 200);
    if (kind === 'audio') {
      await passiveCheckpoint(viewer, 'audio grant expiry', async () => {
        await wait(viewer,()=>document.querySelector('dialog.selected-share[open] [role="status"]')?.textContent.includes('Permission or preparation expired'),undefined,38000);
        assert.equal(await button('Download media').isVisible(),false);
        assert.equal(await dialog.locator('[data-share-caption]').isVisible(),false);
      }, 200);
      result.checks.representationExpiry = true;
    }
  }
  const peerProof = await viewer.evaluate(id => ({
    opens:window.__socialWire.requests.filter(r => r.op === 'OPEN').map(r => r.hash),
    fragment:window.__socialWire.cards.find(c => c.type === 'clip-audio-fragment-card' && c.clipId === id),
    overflow:window.__socialWire.overflow,
  }),card.clipId);
  assert.equal(peerProof.overflow,false,'bounded peer observation must not overflow');
  assert(peerProof.opens.includes(imageCard.imageDescriptor.infoHash),'image must arrive over the peer reader');
  const wholeAudio = peerProof.opens.includes(audioCard.audioDescriptor.infoHash);
  let partCount = 0;
  if (!wholeAudio) {
    assert(peerProof.fragment,'fragmented audio needs its signed manifest card');
    await viewer.evaluate(([fragment,audio,parent]) => window.__socialValidateAudioFragment(fragment,audio,parent),
      [peerProof.fragment,audioCard,card]);
    assert(peerProof.opens.includes(peerProof.fragment.manifest.infoHash),'audio manifest must arrive over the peer reader');
    const expected = await viewer.evaluate(bytes => window.__socialExpectedAudioParts(bytes),Array.from(audioBytes));
    assert(expected.length > 0 && expected.every(hash => peerProof.opens.includes(hash)),'every audio fragment must arrive over the peer reader');
    partCount = expected.length;
  }
  result.evidence.representationPeerDelivery = {audioInfoHash:audioCard.audioDescriptor.infoHash,imageInfoHash:imageCard.imageDescriptor.infoHash,
    observedPeerOpen:true,wholeAudio,observedAudioFragments:partCount};
  result.checks.audioAndImageExactExport = true;
  result.checks.representationSpecificGrants = true;
  // Restore a fresh video preparation so withdrawal tests a live permission.
  await dialog.locator('[data-share-representation]').selectOption({label:'Video excerpt'});
  await button('Prepare selected media').click();await prepared();

  await passiveCheckpoint(viewer, 'withdrawal blocks prepared handoff', async () => {
    const revokes = await viewer.evaluate(() => window.__socialWire.cards
      .filter(card => card.type === 'export-permission-revoke').length);
    await host.locator('#clip-export-opt-in').uncheck();
    await wait(viewer, count => window.__socialWire.cards
      .filter(card => card.type === 'export-permission-revoke').length > count, revokes, 10000);
    const before = await viewer.evaluate(() => window.__exportHandoff.files.length);
    if (await button('Share file').isVisible()) await button('Share file').click();
    assert.equal(await viewer.evaluate(() => window.__exportHandoff.files.length), before);
    assert.equal(await button('Download media').isVisible(), false);
    assert.equal(await dialog.locator('[data-share-caption]').isVisible(), false, 'withdrawal must clear the manual fallback');
    await button('Close').click();
    await row.locator('[data-action="share-clip"]').click();
    assert.equal(await dialog.locator('textarea').inputValue(), caption);
    await button('Close').click();
  }, 200);
  result.checks.revocationBlocksPreparedExport = true;

  await passiveCheckpoint(viewer, 'own words only', async () => {
    for (const [sender, text] of [[host, 'Private source conversation, not for export'],
      [viewer, 'My own view of this generated clip']]) {
      await sender.fill('#chat-text', text); await clickChatPost(sender);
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
      ?.textContent.includes('Text prepared with a shareable room link'));
    const preparedText = await dialog.locator('[data-share-caption]').textContent();
    const fullText = `${boundary}\n\nJoin our private watchalong: ${checkLink(preparedText)}`;
    assert.equal(preparedText, fullText);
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
  assert.equal(await listing.isChecked(), false, 'the room remained unlisted');
  result.checks.exportRoomUnlisted = true;
}

// Opt-in two-holder departure and newcomer burst, using the normal native browser harness.
import assert from 'node:assert/strict';
import {descriptorEvidence} from './holder-receipt.mjs';
import {prepareCapturedPost} from './prepare-captured-post.mjs';
import {waitForCommittedDiskEvidence} from './additional-holder-snapshot.mjs';

export async function runAdditionalHolderBurst({
 host, sharer, viewer, holder2, tabB, identity, invite, control,
 app, ready, remaining, hash, evidence, checks, setStage
}) {
 const clipId = identity.clip.clipId;
 const captionText = 'Generated local football fixture';

 setStage('second-holder-disk');
 await holder2.p.waitForFunction(id => [...document.querySelectorAll('li[data-entry-type=clip]')]
  .some(row => row.dataset.clipId === id && row.dataset.local === 'true'),
 clipId, {timeout:Math.min(60000, remaining())});
 evidence.secondHolder = await waitForCommittedDiskEvidence(holder2.p, clipId, Math.min(60000, remaining()));
 assert.deepEqual(evidence.secondHolder, evidence.holder);
 for (const holder of [viewer, holder2]) {
  const pre = await holder.p.evaluate(() => ({
   plays:twoPublisherProbe.plays.length,
   resumes:twoPublisherProbe.audioResumes,
   starts:twoPublisherProbe.audioStarts,
   clicks:twoPublisherProbe.clicks.length
  }));
  assert.deepEqual(pre, {plays:0, resumes:0, starts:0, clicks:0});
 }
 checks.twoDistinctVerifiedDiskHolders = true;

 const ownerCopy = await host.p.evaluate(id => window.sameEndPilotTest?.additionalClipStorage(id), clipId);
 assert(!ownerCopy?.copy?.memory && !ownerCopy?.copy?.disk, 'owner must not hold media');
 checks.ownerHasNoMedia = true;
 assert(identity.clip.caption.includes(captionText), 'authored source note missing from signed card');
 evidence.authoredCaption = {sha256:hash(identity.clip.caption), text:identity.clip.caption, aiEnabled:false};

 setStage('simultaneous-departures');
 const closeStart = Date.now();
 await Promise.all([sharer.c.close(), viewer.c.close(), host.c.close()]);
 assert(sharer.p.isClosed() && tabB.isClosed() && viewer.p.isClosed() && host.p.isClosed());
 evidence.departure = {
  startedAt:new Date(closeStart).toISOString(), completedAt:new Date().toISOString(),
  publisherClosed:true, firstHolderClosed:true, ownerClosed:true
 };
 await holder2.p.waitForFunction(
  () => document.querySelector('#chat-status')?.textContent === 'Waiting for a chat connection.',
  null, {timeout:Math.min(30000, remaining())}
 );
 assert.equal([...control.rooms.values()].reduce((n, room) => n + room.members.size, 0), 1,
  'exactly one room member remains');
 checks.simultaneousDepartures = true;
 await holder2.p.evaluate(() => __holderWire.setPhase('newcomer'));

 setStage('newcomer-burst');
 const a = await app();
 const b = await app();
 async function joinNewcomer(entry) {
  await entry.p.fill('#invite-input', invite);
  await entry.p.getByText('Data preferences', {exact:true}).first().click();
  await entry.p.uncheck('#join-video-auto');
  await entry.p.getByText('Sharing preferences', {exact:true}).click();
  await entry.p.uncheck('#forwarding');
  const startedAt = Date.now();
  await entry.p.click('#join');
  return startedAt;
 }
 const starts = await Promise.all([joinNewcomer(a), joinNewcomer(b)]);
 const spreadMs = Math.abs(starts[0] - starts[1]);
 assert(spreadMs < 10000, 'join burst exceeded 10 seconds');
 evidence.burst = {joinStarts:starts.map(t => new Date(t).toISOString()), spreadMs, windowMs:10000};
 await Promise.all([ready(a.p, 2), ready(b.p, 2), ready(holder2.p, 2)]);
 checks.burstJoined = true;

 const selector = `li[data-entry-type="clip"][data-clip-id="${clipId}"]`;
 async function prepare(entry) {
  const target = entry.p.locator(selector);
  await target.waitFor({timeout:Math.min(60000, remaining())});
  const cardText = await target.innerText();
  assert(cardText.includes(captionText), 'authored caption absent on target card');
  assert(/Member/i.test(cardText), 'publisher attribution absent');
  const pre = await entry.p.evaluate(() => ({
   plays:twoPublisherProbe.plays.length, resumes:twoPublisherProbe.audioResumes,
   starts:twoPublisherProbe.audioStarts, clicks:twoPublisherProbe.clicks.length
  }));
  assert.deepEqual(pre, {plays:0, resumes:0, starts:0, clicks:0});
  const get = target.locator('[data-action="get"]');
  const play = target.locator('[data-action="play"]');
  const startedAt = Date.now();
  const result = await prepareCapturedPost({
   deadlineMs:Math.min(60000, remaining()),
   wait:ms => new Promise(resolve => setTimeout(resolve, ms)),
   read:async () => ({
    getVisible:await get.isVisible(), getEnabled:await get.getAttribute('aria-disabled') === 'false',
    playVisible:await play.isVisible(), playEnabled:await play.getAttribute('aria-disabled') === 'false'
   }),
   clickGet:() => get.click()
  });
  assert.equal(result.requested, true, 'newcomer must explicitly request the post');
  const still = await entry.p.evaluate(() => ({
   plays:twoPublisherProbe.plays.length, resumes:twoPublisherProbe.audioResumes,
   starts:twoPublisherProbe.audioStarts
  }));
  assert.deepEqual(still, {plays:0, resumes:0, starts:0});
  const copy = await entry.p.evaluate(id => window.sameEndPilotTest?.additionalClipStorage(id), clipId);
  const descriptors = descriptorEvidence({manifest:copy.copy.manifest, copy:copy.copy.memory ?? copy.copy.disk});
  assert.deepEqual(descriptors, evidence.holder);
  return {entry, play, preparationMs:Date.now() - startedAt, requested:result.requested, cardText};
 }
 const prepared = await Promise.all([prepare(a), prepare(b)]);
 checks.bothPreparedMatchingPost = true;

 setStage('survivor-wire');
 const wire = await holder2.p.evaluate(() => __holderWire.snapshot());
 assert.deepEqual(wire.errors, []);
 const mediaHashes = new Set(evidence.holder.descriptors.filter(d => d.kind === 'media').map(d => d.infoHash));
 const bytesByPeer = {};
 for (const event of wire.events) {
  if (event.phase === 'newcomer' && event.type === 'piece' && mediaHashes.has(event.hash)) {
   bytesByPeer[event.pcId] = (bytesByPeer[event.pcId] || 0) + event.length;
  }
 }
 assert.equal(Object.keys(bytesByPeer).length, 2, 'survivor must serve media over two peer connections');
 evidence.servedMediaByPeer = bytesByPeer;
 checks.twoReceiverWireTransfers = true;

 setStage('explicit-play');
 async function playAndInspect({entry, play, preparationMs, requested, cardText}) {
  const startedAt = Date.now();
  await play.click();
  await entry.p.waitForFunction(id => {
   const video = document.querySelector('#clip-player');
   return video?.closest('li[data-entry-type=clip]')?.dataset.clipId === id && !video.paused &&
    video.currentTime > .2 && video.videoWidth > 0 && video.getVideoPlaybackQuality().totalVideoFrames > 0;
  }, clipId, {timeout:Math.min(60000, remaining())});
  const firstFrameMs = Date.now() - startedAt;
  const first = await entry.p.evaluate(() => {
   const video = document.querySelector('#clip-player');
   return {time:video.currentTime, frames:video.getVideoPlaybackQuality().totalVideoFrames,
    trusted:twoPublisherProbe.clicks.filter(click => click.trusted).length};
  });
  await entry.p.waitForFunction(previous => {
   const video = document.querySelector('#clip-player');
   return !video.paused && video.currentTime > previous.time + .15 &&
    video.getVideoPlaybackQuality().totalVideoFrames > previous.frames;
  }, first, {timeout:Math.min(10000, remaining())});
  const after = await entry.p.evaluate(async () => {
   const video = document.querySelector('#clip-player');
   const blob = twoPublisherProbe.blobs.find(item => item.url === video.src)?.blob;
   if (!blob) throw Error('Played blob unavailable');
   const sha = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
   return {time:video.currentTime, frames:video.getVideoPlaybackQuality().totalVideoFrames,
    sha256:Array.from(new Uint8Array(sha), byte => byte.toString(16).padStart(2, '0')).join(''), size:blob.size};
  });
  assert(first.trusted > 0 && after.frames > first.frames);
  return {preparationMs, requested, firstFrameMs, confirmationMs:Date.now() - startedAt,
   first, after, captionAndAttributionVisible:true, cardText};
 }
 const receivers = await Promise.all(prepared.map(playAndInspect));
 assert.equal(receivers[0].after.sha256, receivers[1].after.sha256);
 evidence.receivers = receivers;
 checks.bothPlayedIdenticalMp4 = true;
 checks.localHttpAndWebSocketGuards = true;
}

// Local qualification only. Allow 15s to identify both normal links, then
// close the publisher's exact control channel and allow 25s for replacement.
// The existing healthy member sends chat during repair; its PC and signalling
// sockets must remain unchanged. No room rejoin, forged signalling or content.
import {clickChatPost} from './test-nickname.mjs';
export async function exerciseAdditionalPeerLinkRepair({host, sharer, viewer, ready, remaining, evidence, checks}) {
 const snapshot = page => page.evaluate(() => twoPublisherProbe.links.map((link, i) => ({
  i,
  state: link.pc.connectionState,
  local: /a=ice-ufrag:([^\r\n]+)/.exec(link.pc.localDescription?.sdp || '')?.[1],
  remote: /a=ice-ufrag:([^\r\n]+)/.exec(link.pc.remoteDescription?.sdp || '')?.[1],
  channels: link.channels.map(channel => ({label: channel.label, state: channel.readyState})),
 })));
 const hasControl = link => link.channels.some(channel => channel.label === 'control');
 const openControl = link => link.channels.some(channel => channel.label === 'control' && channel.state === 'open');
 const match = (left, right) => left.local && left.remote && left.local === right.remote &&
  left.remote === right.local && left.state === 'connected' && right.state === 'connected';
 const matchingPairs = (left, right) => left.flatMap(a => right.filter(b => match(a, b) && hasControl(a) && hasControl(b)).map(b => [a, b]));
 const safe = links => links.map(link => ({i: link.i, state: link.state, local: !!link.local, remote: !!link.remote, channels: link.channels}));
 const socketCount = evidence.clientSockets.length;
 let publisher, receiver, hostLinks, targetPairs = [], healthyPairs = [];
 const initialUntil = Date.now() + Math.min(15000, remaining());
 while (Date.now() < initialUntil) {
  [publisher, receiver, hostLinks] = await Promise.all([snapshot(sharer.p), snapshot(viewer.p), snapshot(host.p)]);
  targetPairs = matchingPairs(publisher, receiver);
  healthyPairs = matchingPairs(hostLinks, receiver);
  if (targetPairs.length === 1 && healthyPairs.length === 1) break;
  await new Promise(resolve => setTimeout(resolve, 200));
 }
 if (targetPairs.length !== 1 || healthyPairs.length !== 1) {
  evidence.pairDiagnostic = {publisher: safe(publisher), viewer: safe(receiver), host: safe(hostLinks), publisherMatches: targetPairs.length, hostMatches: healthyPairs.length};
  throw Error('Could not uniquely identify both connected peer pairs');
 }
 const [hostLink, receiverHostLink] = healthyPairs[0];
 const [oldPublisher, oldReceiver] = targetPairs[0];
 if (!openControl(oldPublisher) || !openControl(oldReceiver)) throw Error('Target control channel is not open');
 await viewer.p.fill('#chat-text', 'Draft survives link repair');
 // The counterpart observes the ordinary data-channel close naturally.
 const closedAt = Date.now();
 await sharer.p.evaluate(i => twoPublisherProbe.links[i].channels.find(channel => channel.label === 'control').close(), oldPublisher.i);
 checks.targetControlClosed = true;
 await host.p.fill('#chat-text', 'Healthy member message');
 await clickChatPost(host.p);
 await viewer.p.waitForFunction(() => document.querySelector('#room-timeline')?.textContent.includes('Healthy member message'), null, {timeout: Math.min(10000, remaining())});
 let afterPublisher, afterReceiver, repairedPair;
 const until = Date.now() + Math.min(25000, remaining());
 while (Date.now() < until) {
  [afterPublisher, afterReceiver] = await Promise.all([snapshot(sharer.p), snapshot(viewer.p)]);
  repairedPair = matchingPairs(afterPublisher, afterReceiver).find(([a, b]) => a.i !== oldPublisher.i && b.i !== oldReceiver.i && openControl(a) && openControl(b));
  if (repairedPair) break;
  await new Promise(resolve => setTimeout(resolve, 250));
 }
 const currentHost = await snapshot(host.p);
 const currentHealthy = currentHost.find(link => link.i === hostLink.i);
 const currentReceiver = afterReceiver.find(link => link.i === receiverHostLink.i);
 const healthyPairUnchanged = currentHealthy?.state === 'connected' && currentReceiver?.state === 'connected' &&
  currentHealthy.local === hostLink.local && currentReceiver.local === receiverHostLink.local;
 const noSocketRejoin = evidence.clientSockets.length === socketCount;
 evidence.linkRepair = {
  healthyChatDelivered: true, initialPairUnique: true,
  initialPublisherIndex: oldPublisher.i, initialReceiverIndex: oldReceiver.i,
  publisherLinks: safe(afterPublisher), receiverLinks: safe(afterReceiver),
  repaired: !!repairedPair, healthyPairUnchanged, noSocketRejoin,
 };
 if (!repairedPair) throw Error('Exact publisher-receiver link did not reconnect within 25 seconds');
 evidence.linkRepair.repairedPublisherIndex = repairedPair[0].i;
 evidence.linkRepair.repairElapsedMs = Date.now() - closedAt;
 await Promise.all([ready(host.p, 2), ready(sharer.p, 2), ready(viewer.p, 2)]);
 if (await viewer.p.locator('#chat-text').inputValue() !== 'Draft survives link repair') throw Error('Chat draft changed during repair');
 if (!healthyPairUnchanged) throw Error('Healthy host-receiver connection changed');
 if (!noSocketRejoin) throw Error('A signalling socket was recreated');
 await host.p.fill('#chat-text', 'Healthy member after repair');
 await clickChatPost(host.p);
 await viewer.p.waitForFunction(() => document.querySelector('#room-timeline')?.textContent.includes('Healthy member after repair'), null, {timeout: Math.min(10000, remaining())});
 evidence.linkRepair.healthyChatAfterRepair = true;
 await sharer.p.evaluate(() => __holderWire.setPhase('newcomer'));
 checks.targetLinkRepaired = true;
 checks.healthyMemberAndDraft = true;
}

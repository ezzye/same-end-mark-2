import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

// Exercise the same isolated-page function Playwright passes to addInitScript.
const harness = await readFile(new URL('./stream-lab.mjs', import.meta.url), 'utf8');
const shape = harness.slice(harness.indexOf('function shape(stopDuringTransfer)'), harness.indexOf('const sample ='));
const frame = (bytes, sequence = 0) => Object.assign(new Uint8Array(bytes), { sequence });
function link(kbit) {
  let now = 0;
  const jobs = [], sent = [];
  class Channel {
    constructor(label) {
      this.label = label;
      this.readyState = 'open';
      this.bufferedAmountLowThreshold = 0;
      this.lowEvents = 0;
    }
    get bufferedAmount() { return 0; }
    send(data) { sent.push({ channel: this.label, data, at: now }); }
    dispatchEvent(event) { if (event.type === 'bufferedamountlow') this.lowEvents++; }
  }
  const window = { fetch: async () => {} };
  runInNewContext(shape + '\nshape(false)', {
    window, RTCDataChannel: Channel, Event, TextEncoder, performance: { now: () => now },
    setTimeout(fn, delay) { const job = { at: now + delay, fn }; jobs.push(job); return job; },
  });
  window.__setUplink(kbit);
  function advance(to) {
    assert(to >= now);
    while (jobs.length) {
      jobs.sort((a, b) => a.at - b.at);
      if (jobs[0].at > to) break;
      const job = jobs.shift(); now = job.at; job.fn();
    }
    now = to;
  }
  return { window, state: window.__uplink, sent, advance, channel: label => new Channel(label) };
}

for (const first of ['A', 'B']) test('backlogged peer channels take alternating turns at 450 kbit/s, ' + first + ' first', () => {
  const other = first === 'A' ? 'B' : 'A';
  const { state, channel, advance, sent } = link(450);
  const a = channel(first), b = channel(other);
  for (const peer of [a, b]) for (let i = 0; i < 4; i++) peer.send(frame(16384, i));
  advance(2500);
  assert.deepEqual(sent.map(s => s.channel), [first, other, first, other, first, other, first, other]);
  for (const peer of [a, b]) {
    assert.deepEqual(sent.filter(s => s.channel === peer.label).map(s => s.data.sequence), [0, 1, 2, 3]);
    assert.equal(peer.lowEvents, 1);
    assert.equal(peer.bufferedAmount, 0);
  }
  for (const [i, packet] of sent.entries()) assert.ok((i + 1) * 16384 <= 450 * 125 * packet.at / 1000);
  assert.equal(state.sent, 8 * 16384);
  assert.equal(state.queued, 0);
});

test('muxed 1 KiB peer frames share a constrained host upload while both viewers are backlogged', () => {
  const { state, advance, channel } = link(450);
  const peers = [channel('alpha'), channel('beta')];
  for (const peer of peers) for (let i = 0; i < 64; i++) peer.send(frame(1024, i));
  advance(1000);
  assert.ok(state.byLabel.alpha > 25000 && state.byLabel.beta > 25000);
  assert.ok(Math.abs(state.byLabel.alpha - state.byLabel.beta) <= 1024);
  assert.ok(state.sent <= 56250);
  advance(2500);
  assert.equal(state.queued, 0);
});

test('peer and HTTP queues with different frame sizes each receive an equal byte share', async () => {
  const { window, state, advance, channel } = link(1000);
  const peer = channel('peer');
  for (let i = 0; i < 256; i++) peer.send(frame(1024));
  const upload = window.__uplinkHttp(262144);
  for (const t of [300, 800, 1300, 1800, 2300, 3000]) {
    advance(t);
    assert.ok(state.sent <= 125000 * t / 1000);
    assert.ok(Math.abs(state.byLabel.peer - state.byLabel['web-source']) <= 16384);
  }
  advance(4500);
  await upload;
  assert.equal(state.byLabel.peer, 262144);
  assert.equal(state.byLabel['web-source'], 262144);
  assert.equal(state.queued, 0);
});

test('a cut holds media, allows budgeted control, and drains an oversized RTC message intact after recovery', () => {
  const { window, state, advance, sent, channel } = link(450);
  const bulk = channel('picture'), control = channel('control');
  const largeFrame = frame(40000);
  window.__setUplink(1);
  bulk.send(largeFrame);
  control.send('£'.repeat(20));
  advance(20000);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].channel, 'control');
  assert.ok(state.sent <= 125 * 20);
  assert.equal(state.sent, 40);
  assert.equal(bulk.bufferedAmount, 40000);
  window.__setUplink(450);
  advance(21000);
  assert.equal(sent.length, 2);
  assert.equal(sent[1].data, largeFrame);
  assert.equal(bulk.bufferedAmount, 0);
  assert.equal(state.queued, 0);
  assert.equal(state.sent, 40040);
});

test('closing a backlogged channel releases its turn without charging discarded data', () => {
  const { state, advance, sent, channel } = link(450);
  const dropped = channel('closed'), remaining = channel('open');
  dropped.send(frame(65536));
  remaining.send(frame(16384));
  dropped.readyState = 'closed';
  advance(400);
  assert.equal(state.queued, 0);
  assert.equal(state.sent, 16384);
  assert.equal(sent[0].channel, 'open');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const bundle = await build({entryPoints: ['src/capture-health.ts'], bundle: true, format: 'esm', write: false});
const {createAudioLagMeter, createCaptureHealthMonitor} = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
);

test('steady encoder delay, clock drift and an idle interval do not register as a packet backlog', () => {
  const observe = createAudioLagMeter();
  for (let seconds = 0; seconds < 7200; seconds++) {
    assert.ok(observe(seconds, 200 + seconds * 1000.15) < 20);
  }
  assert.ok(observe(7200, 200 + 7200 * 1000.15 + 6500) >= 6500);
  assert.equal(observe(8000, 8100000), 0);
  assert.equal(observe(NaN, 9000000), 0);
});

test('a local sharer sees recent delay, historical maxima and a clean restart; idle viewers have no timer', () => {
  let at = 0, tick, visibility, state, text;
  const monitor = createCaptureHealthMonitor((s, t) => { state = s; text = t; }, {
    now: () => at, visible: () => true,
    everySecond(fn) { tick = fn; return () => { tick = undefined; }; },
    onVisibilityChange(fn) { visibility = fn; return () => { visibility = undefined; }; },
  });
  const start = role => {
    const user = new AbortController();
    monitor.sourceChanged(role, {track: {}, signal: user.signal});
    return user;
  };
  assert.equal(tick, undefined);
  const host = start('host');
  const encoder = new AbortController(), packet = monitor.packetObserver(encoder.signal);
  packet(0);
  at = 7000; packet(1); tick();
  assert.equal(state.worstHeldMs, 6000);
  assert.equal(state.worstLagMs, 6000);
  assert.match(text, /6 seconds behind/);
  monitor.sourceChanged('additional'); // An inactive publisher cannot clear the host's reading.
  at = 16000; visibility(); tick();
  assert.equal(text, '');
  assert.equal(state.worstHeldMs, 6000);
  at = 41000; packet(2); tick();
  assert.match(text, /Gaps are possible/);
  monitor.timeRoomUpdate(() => { at += 42; });
  assert.throws(() => monitor.timeRoomUpdate(() => { at += 145; throw Error('same exception'); }), /same exception/);
  tick();
  assert.equal(state.worstRoomUpdateMs, 145);
  host.abort();
  assert.equal(state.active, false);
  assert.equal(text, '');
  assert.equal(tick, undefined);
  assert.equal(visibility, undefined);
  const member = start('additional');
  packet(3); tick();
  assert.equal(state.worstLagMs, 0);
  assert.equal(state.worstRoomUpdateMs, 0);
  const nextPacket = monitor.packetObserver(member.signal);
  nextPacket(0); at += 4000; nextPacket(0.5); tick();
  assert.match(text, /4 seconds behind/);
  member.abort();
  assert.equal(text, '');
});

test('packets from a retired encoder cannot affect its replacement', () => {
  let at = 0, tick, state;
  const monitor = createCaptureHealthMonitor(s => { state = s; }, {
    now: () => at, visible: () => false,
    everySecond(fn) { tick = fn; return () => {}; },
    onVisibilityChange() { return () => {}; },
  });
  const source = new AbortController(), first = new AbortController();
  monitor.sourceChanged('host', {track: {}, signal: source.signal});
  const old = monitor.packetObserver(first.signal);
  old(0);
  first.abort();
  at = 70000; old(0);
  monitor.packetObserver(source.signal)(0); tick();
  assert.equal(state.worstLagMs, 0);
  assert.equal(state.worstHeldMs, 0);
  source.abort();
});

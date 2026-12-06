// The crowd heard underneath the commentary (src/crowd-bed.ts, ADR-131). The sound here is generated: a crowd as
// noise at a level and a commentator as a harmonic tone that speaks and pauses. How the measure does on real
// matches is in docs/verification/commentary-goal-reading-20261205.md.
import {build} from 'esbuild';
import assert from 'node:assert/strict';
import test from 'node:test';

const {outputFiles} = await build({
  stdin: {contents: `export * from './src/crowd-bed'; export * from './src/audio-excitement'; export * from './src/streaming-config';`, resolveDir: process.cwd()},
  bundle: true, format: 'esm', platform: 'node', write: false, loader: {'.json': 'json'},
});
const {createCrowdBed, createAudioExcitement, readStreamingConfig, CROWD_BED_HOLD_S} = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));

const RATE = 16000, N = 2048;
let seed = 7; const noise = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff * 2 - 1; };
/** Seconds of programme: a crowd at a level, and a voice that speaks for 0.7 s of each second and pauses for 0.3 s. */
function sound(steps) {
  const total = Math.round(steps.reduce((n, s) => n + s[0], 0) * RATE), out = new Float32Array(total); let at = 0;
  for (const [seconds, {crowd = 0.01, voice = 0.05} = {}] of steps) {
    for (let i = 0, n = Math.round(seconds * RATE); i < n; i++, at++) {
      const t = at / RATE, speaking = t % 1 < 0.7;
      out[at] = crowd * noise() + (speaking ? voice * (Math.sin(2 * Math.PI * 130 * t) + 0.5 * Math.sin(2 * Math.PI * 260 * t)) : 0);
    }
  }
  return out;
}
function hear(samples, make = createCrowdBed, startMs = 0) {
  const events = [], listener = make({onEvent: e => events.push(e)});
  for (let i = 0; i + N <= samples.length; i += N) listener.push(samples.subarray(i, i + N), startMs + i / RATE * 1000);
  return {events, listener};
}

test('steady commentary over a steady crowd is not an event', () => {
  assert.deepEqual(hear(sound([[240, {}]])).events, []);
});

test('a crowd that roars under the commentary is one event, placed where the roar is', () => {
  const {events} = hear(sound([[120, {}], [10, {crowd: 0.08}], [60, {}]]));
  assert.equal(events.length, 1);
  const [e] = events;
  assert.ok(e.startMs >= 117_000 && e.startMs <= 122_000, 'starts with the roar: ' + e.startMs);
  assert.ok(e.endMs >= 128_000 && e.endMs <= 134_000, 'ends with it: ' + e.endMs);
  assert.ok(e.peakRiseDb >= 12, 'a fourfold crowd is a rise of about 18 dB: ' + e.peakRiseDb);
});

test('a commentator who gets much louder over the same crowd is not an event, though the overall level rises', () => {
  const louder = sound([[120, {}], [10, {voice: 0.4}], [60, {}]]);
  assert.deepEqual(hear(louder).events, [], 'the bed in the pauses has not moved');
  assert.ok(hear(louder, createAudioExcitement).events.length >= 1, 'the level listener of ADR-072 does report this sound');
});

test('a roar shorter than the hold is not an event, and two roars are two events', () => {
  assert.ok(CROWD_BED_HOLD_S >= 6);
  assert.deepEqual(hear(sound([[120, {}], [2, {crowd: 0.08}], [60, {}]])).events, []);
  assert.equal(hear(sound([[120, {}], [10, {crowd: 0.08}], [120, {}], [10, {crowd: 0.08}], [60, {}]])).events.length, 2);
});

test('nothing is reported before there is a minute and a half to compare with', () => {
  assert.deepEqual(hear(sound([[40, {}], [10, {crowd: 0.08}], [30, {}]])).events, []);
});

test('a crowd that stays up is reported once and then becomes the new ordinary', () => {
  const {events} = hear(sound([[120, {}], [400, {crowd: 0.08}]]));
  assert.equal(events.length, 1);
  assert.ok(events[0].endMs - events[0].startMs <= 61_000, 'cut at a minute: ' + (events[0].endMs - events[0].startMs));
});

test('times follow the programme clock; a break in the sound starts the listening again', () => {
  const samples = sound([[120, {}], [10, {crowd: 0.08}], [60, {}]]);
  const [e] = hear(samples, createCrowdBed, 500_000).events;
  assert.ok(e.startMs >= 617_000 && e.startMs <= 622_000, String(e.startMs));
  const events = [], listener = createCrowdBed({onEvent: e => events.push(e)}), quiet = sound([[100, {}]]), roar = sound([[10, {crowd: 0.08}], [30, {}]]);
  for (let i = 0; i + N <= quiet.length; i += N) listener.push(quiet.subarray(i, i + N), i / RATE * 1000);
  for (let i = 0; i + N <= roar.length; i += N) listener.push(roar.subarray(i, i + N), 900_000 + i / RATE * 1000);
  assert.deepEqual(events, [], 'the roar after the break has nothing before it to be compared with');
  assert.ok(listener.stats().seconds < 60);
});

test('bad input and a failing listener are ignored', () => {
  const listener = createCrowdBed({onEvent() { throw Error('listener'); }});
  listener.push([], 0); listener.push(new Float32Array(0), 0); listener.push(new Float32Array(N), NaN); listener.push(undefined, 0);
  const samples = sound([[120, {}], [10, {crowd: 0.08}], [60, {}]]);
  assert.doesNotThrow(() => { for (let i = 0; i + N <= samples.length; i += N) listener.push(samples.subarray(i, i + N), i / RATE * 1000); });
  assert.equal(listener.stats().events, 1);
});

test('the setting is off unless the config says true', async () => {
  const {readFile} = await import('node:fs/promises'), config = JSON.parse(await readFile('streaming-config.json', 'utf8'));
  const edited = change => { const c = structuredClone(config); change(c); return c; };
  assert.equal(readStreamingConfig(config).highlights.crowdBed, false, 'the shipped config leaves it off');
  assert.equal(readStreamingConfig(edited(c => { delete c.highlights.crowdBed; })).highlights.crowdBed, false);
  assert.equal(readStreamingConfig(edited(c => { c.highlights.crowdBed = true; })).highlights.crowdBed, true);
  assert.throws(() => readStreamingConfig(edited(c => { c.highlights.crowdBed = 1; })), /highlights\.crowdBed/);
});

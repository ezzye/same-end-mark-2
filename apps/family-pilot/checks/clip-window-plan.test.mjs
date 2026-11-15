import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';

const directory = await mkdtemp(join(tmpdir(), 'same-end-window-plan-'));
const bundle = await build({entryPoints: ['src/clip-window-plan.ts'], bundle: true,
  platform: 'node', format: 'esm', write: false});
const modulePath = join(directory, 'plan.mjs');
await writeFile(modulePath, bundle.outputFiles[0].contents);
const {planContextWindow, planBaselineWindow} = await import(pathToFileURL(modulePath).href);
await rm(directory, {recursive: true, force: true});

function input(start = 0, end = 60_000, size = 10) {
  const base = {track: 'muxed', mime: 'video/mp4', codecConfigId: 'same-continuous-source'};
  return [
    {...base, kind: 'init', sequence: 0, mediaStartMs: 0, durationMs: 0, bytes: new Uint8Array(10)},
    ...Array.from({length: (end - start) / 2_000}, (_, index) => ({
      ...base, kind: 'media', sequence: start / 2_000 + index + 1,
      mediaStartMs: start + index * 2_000, durationMs: 2_000, bytes: new Uint8Array(size),
    })),
  ];
}
const clock = {sourceMonoMs: 1_000, originEarliestMonoMs: 1_000, originLatestMonoMs: 1_000};
const cue = {startMs: 20_000, endMs: 26_000};

test('context covers both sides of a cue crossing the old ten-second boundary', () => {
  const objects = input();
  const plan = planContextWindow(objects, cue, clock);
  assert.equal(plan.state, 'ready');
  assert.equal(plan.coverage, 'complete');
  assert.equal(plan.objects[1].mediaStartMs, 4_000);
  assert.equal(plan.objects.at(-1).mediaStartMs + plan.objects.at(-1).durationMs, 42_000);
  assert(plan.objects.some(o => o.mediaStartMs === 24_000));
  assert(plan.objects.some(o => o.mediaStartMs === 34_000));
  assert.equal(objects.length, 31, 'selection does not mutate the retained ring');
});

test('measured clock uncertainty expands coverage rather than guessing an exact offset', () => {
  const plan = planContextWindow(input(), cue, {...clock,
    originEarliestMonoMs: 1_100, originLatestMonoMs: 1_300});
  assert.equal(plan.state, 'ready');
  assert.equal(plan.cueMediaStartMs, 19_700);
  assert.equal(plan.cueMediaEndMs, 25_900);
  assert(plan.objects[1].mediaStartMs <= 4_700);
  assert(plan.objects.at(-1).mediaStartMs + 2_000 >= 40_900);
  assert.equal(plan.coverage, 'complete');
});

test('post-event context waits; an explicit deadline fallback remains labelled partial', () => {
  assert.deepEqual(planContextWindow(input(0, 30_000), cue, clock),
    {state: 'wait', untilMediaMs: 41_000});
  const partial = planContextWindow(input(0, 30_000), cue, clock, true);
  assert.equal(partial.state, 'ready');
  assert.equal(partial.coverage, 'partial');
  assert.equal(partial.objects.at(-1).mediaStartMs + 2_000, 30_000);
});

test('missing past context is honest and missing cue fragments never join across a hole', () => {
  const partial = planContextWindow(input(20_000, 50_000), cue, clock);
  assert.equal(partial.state, 'ready');
  assert.equal(partial.coverage, 'partial');
  const hole = input().filter(o => o.mediaStartMs !== 24_000);
  assert.deepEqual(planContextWindow(hole, cue, clock), {state: 'unavailable', reason: 'missing'});
});

test('a cue near capture start cannot claim the missing desired lead-in', () => {
  const early = planContextWindow(input(), {startMs: 2_000, endMs: 4_000}, clock);
  assert.equal(early.state, 'ready');
  assert.equal(early.requestedStartMs, -13_000);
  assert.equal(early.coverage, 'partial');
  const uncertain = {...clock, originEarliestMonoMs: 3_000, originLatestMonoMs: 4_000};
  const straddling = planContextWindow(input(), {startMs: 1_000, endMs: 5_000}, uncertain);
  assert.equal(straddling.state, 'ready');
  assert.equal(straddling.coverage, 'partial');
  assert.equal(straddling.cueMediaStartMs, 0);
  assert.deepEqual(planContextWindow(input(), {startMs: 100, endMs: 500}, uncertain),
    {state: 'unavailable', reason: 'missing'});
});

test('a window cannot silently exceed duration or payload bounds', () => {
  const oversized = input(20_000, 32_000, 1024 * 1024);
  const rejected = planContextWindow(oversized, cue, clock, true);
  assert.equal(rejected.state, 'unavailable');
  assert.equal(rejected.reason, 'budget');
  const longCue = planContextWindow(input(), {startMs: 10_000, endMs: 40_000}, clock);
  assert.equal(longCue.state, 'ready');
  assert.equal(longCue.coverage, 'partial');
  const duration = longCue.objects.at(-1).mediaStartMs + 2_000 - longCue.objects[1].mediaStartMs;
  assert(duration <= 40_000);
});

test('uncertain or invalid source clocks do not create fabricated cue timing', () => {
  assert.deepEqual(planContextWindow(input(), cue, {...clock, originLatestMonoMs: 6_000}),
    {state: 'unavailable', reason: 'clock'});
  assert.notEqual(planContextWindow(input(), cue, {...clock, originEarliestMonoMs: 999}).reason,'clock','capture may predate source observation');
});

test('first and later baselines select distinct roughly thirty-second windows', () => {
  const first = planBaselineWindow(input(), true), latest = planBaselineWindow(input());
  assert.equal(first.state, 'ready');
  assert.equal(first.objects[1].mediaStartMs, 0);
  assert.equal(first.objects.at(-1).mediaStartMs + 2_000, 30_000);
  assert.equal(latest.state, 'ready');
  assert.equal(latest.objects[1].mediaStartMs, 30_000);
  assert.equal(latest.objects.at(-1).mediaStartMs + 2_000, 60_000);
  assert.equal(planBaselineWindow(input(0, 8_000)).state, 'wait');
});

test('configuration changes are rejected before exporting a composite', () => {
  const objects = input(); objects[4] = {...objects[4], codecConfigId: 'another-encoder'};
  assert.deepEqual(planContextWindow(objects, cue, clock), {state: 'unavailable', reason: 'input'});
});

test('split score cue reserves remux headroom and retains the complete cue core',()=>{
  const plan=planContextWindow(input(),{startMs:17200,endMs:37100},clock);
  assert.equal(plan.state,'ready');assert.equal(plan.coverage,'partial');
  const start=plan.objects[1].mediaStartMs,end=plan.objects.at(-1).mediaStartMs+plan.objects.at(-1).durationMs;
  assert(end-start<=39000);assert(start<=plan.cueMediaStartMs);assert(end>=plan.cueMediaEndMs);
});

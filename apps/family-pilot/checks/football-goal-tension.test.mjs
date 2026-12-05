// The commentary goal reading (ADR-131). Every passage here was written for this check; none is broadcast speech.
// These prove the behaviour of the module. How often it is right on real matches is measured by
// scripts/goal-tension-bench.mjs, which needs data that is not kept in this repository.
import {build} from 'esbuild';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GOAL_TENSION_NAMES, GOAL_TENSION_REFRACTORY_MS, GOAL_TENSION_STEP_MS, createGoalTension, goalTensionCounts, goalTensionLines,
  goalTensionPeaks, goalTensionScore, spokenScorelines,
} from '../football-goal-tension.mjs';
import {GOAL_TENSION_WEIGHTS as weights} from '../football-goal-tension-weights.mjs';

const {outputFiles} = await build({
  stdin: {contents: `export * from './src/programme-event-fusion'; export * from './src/streaming-config';`, resolveDir: process.cwd()},
  bundle: true, format: 'esm', platform: 'node', write: false, loader: {'.json': 'json'},
});
const {createProgrammeEventFusion, readStreamingConfig} = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));

const quiet = ['Harlow knocks it back to Reyes.', 'Reyes, square to Okoro.', 'Okoro takes a touch and plays it wide.', 'Throw-in on the near side.',
  'Brandt with plenty of time on the ball.', 'Back to the goalkeeper, who rolls it out.', 'Patient from the visitors, nothing on yet.', 'Sideways again to Harlow.'];
const goal = ['Okoro slips it through for Varga.', 'Varga, in behind!', 'He scores! Varga!', 'And the home side have the lead, it is 1-0.',
  'What a finish that is from the young striker.', 'Lovely ball from Okoro and he never looked like missing.', 'The goalkeeper had no chance with that.',
  'Here it is again. Great run in behind, one touch, and a brilliant finish into the far corner.', 'That is his first goal of the season and how he has deserved it.',
  'Poor defending, they were caught ball-watching.', 'So the home side in front after twenty minutes.'];
const save = ['Okoro slips it through for Varga.', 'Varga, in behind!', 'Saved! What a stop from the goalkeeper.', 'He got down low and pushed it wide for a corner.',
  'Varga will feel he should have scored there.', 'The corner is cleared at the near post.', 'Back with Harlow now.', 'Reyes, square to Okoro.'];
const ruledOut = ['Okoro slips it through for Varga.', 'Varga, in behind!', 'He scores! Varga!', 'But the flag is up, and that will not count.',
  'No goal. Offside against Varga, and it was tight.', 'He was just beyond the last defender when the ball was played.',
  'So it stays goalless, free-kick to the visitors.', 'Brandt takes it short.', 'Back to the goalkeeper, who rolls it out.'];
const LINE_MS = 4_000, four = [quiet, quiet, quiet, quiet];
/** Speaks the passages one line every four seconds, then lets two and a half quiet minutes pass. */
function play(passages, feed = (detector, line) => detector.observe(line)) {
  const events = [], detector = createGoalTension({weights, thresholds: weights.thresholds, onEvent: e => events.push(e)}), starts = [], lines = []; let t = 0;
  for (const passage of passages) { starts.push(t); for (const text of passage) { const line = {startMs: t, endMs: t + LINE_MS - 200, text}; lines.push(line); feed(detector, line); t += LINE_MS; detector.advance(t); } }
  for (let x = t; x < t + 150_000; x += 1_000) detector.advance(x);
  return {events, starts, lines, detector};
}
const stages = events => events.map(e => e.stage);

test('the families hear goal talk and leave the pitch furniture alone', () => {
  assert.equal(goalTensionCounts('He scores! What a finish.').scoreVerb, 1);
  assert.equal(goalTensionCounts('A goal kick, taken by the goalkeeper on the goal line.').goalWord, undefined);
  assert.equal(goalTensionCounts('That is his first goal of the season.').tally, 1);
  assert.ok(goalTensionCounts('Saved, and pushed wide for a corner.').miss >= 3);
  assert.equal(goalTensionCounts('The flag is up for offside.').ruling, 2);
  assert.equal(goalTensionCounts('Four words in all.').words, 4);
  assert.ok(GOAL_TENSION_NAMES.includes('novelScore'));
});

test('a spoken scoreline is read as a state of the match, and a count of minutes is not', () => {
  assert.deepEqual(spokenScorelines('It is 2-1 now, two one, and it was two nil.'), ['2-1', '2-0']);
  assert.deepEqual(spokenScorelines('1-2 to the visitors'), ['2-1']);
  assert.deepEqual(spokenScorelines('One to nothing.'), ['1-0']);
  assert.deepEqual(spokenScorelines('Twenty minutes gone, four four two, 3 of them forward.'), []);
  const lines = goalTensionLines([{startMs: 0, text: 'It is 1-0.'}, {startMs: 4_000, text: 'Still 1-0.'}, {startMs: 8_000, text: 'Now 1-1!'}]);
  assert.deepEqual(lines.map(l => l.counts.novelScore ?? 0), [1, 0, 1], 'only the first time each scoreline is spoken');
});

test('ordinary play reports nothing', () => {
  assert.deepEqual(play([...four, ...four, ...four]).events, []);
});

test('a goal is called provisionally within about half a minute and confirmed by the talk that follows', () => {
  const {events, starts} = play([...four, goal, ...four, ...four]), spoken = starts[4] + 2 * LINE_MS;
  assert.deepEqual(stages(events), ['provisional', 'confirmed']);
  const [call, confirmed] = events;
  assert.ok(Math.abs(call.atMs - spoken) <= 20_000 && Math.abs(confirmed.atMs - spoken) <= 20_000, 'both are placed within twenty seconds of the call');
  assert.ok(call.detectedAtMs - call.atMs <= 32_000, 'early enough to cut from a sixty-second recording');
  assert.equal(confirmed.provisionalAtMs, call.atMs, 'the confirmation names the call it settles');
  assert.ok(confirmed.detectedAtMs > call.detectedAtMs);
});

test('a save is not confirmed as a goal', () => {
  const {events} = play([...four, save, ...four, ...four]);
  assert.ok(!stages(events).includes('confirmed') && !stages(events).includes('overturned'));
  // The words at the moment can still sound like a chance worth footage; the following talk does not bear it out.
  if (events.length) assert.deepEqual(stages(events), ['provisional', 'unconfirmed']);
});

test('a goal ruled out is reported as overturned, not confirmed', () => {
  const {events} = play([...four, ruledOut, ...four, ...four]);
  assert.deepEqual(stages(events), ['provisional', 'overturned']);
  assert.equal(events[1].provisionalAtMs, events[0].atMs);
});

test('two goals a few minutes apart are two calls, and one goal is never called twice', () => {
  const {events} = play([...four, goal, ...four, goal, ...four, ...four]);
  assert.deepEqual(stages(events).filter(s => s === 'confirmed').length, 2);
  const calls = events.filter(e => e.stage === 'provisional').map(e => e.atMs);
  for (let i = 1; i < calls.length; i++) assert.ok(calls[i] - calls[i - 1] >= GOAL_TENSION_REFRACTORY_MS);
});

test('the live reading reports the same moments as scoring the finished transcript', () => {
  const {events, lines} = play([...four, goal, ...four, save, ...four, ruledOut, ...four, ...four]);
  const read = goalTensionLines(lines), end = lines.at(-1).startMs + 150_000;
  for (const stage of ['provisional', 'confirmed']) {
    const scores = [];
    for (let t = 20_000; t < end; t += GOAL_TENSION_STEP_MS) scores.push([t, goalTensionScore(weights, read, t, stage)]);
    assert.deepEqual(events.filter(e => e.stage === stage).map(e => e.atMs), goalTensionPeaks(scores, weights.thresholds[stage]).map(p => p.atMs), stage);
  }
});

test('lines that arrive late, twice or malformed do not change the reading', () => {
  const tidy = play([...four, goal, ...four, ...four]).events;
  let held;
  const untidy = play([...four, goal, ...four, ...four], (detector, line) => {
    detector.observe({startMs: NaN, endMs: 1, text: 'He scores!'}); detector.observe({startMs: 5, endMs: 5, text: 'He scores!'}); detector.observe(undefined);
    if (held) { detector.observe(line); detector.observe(held); detector.observe(held); held = undefined; } else held = line;
  }).events;
  // Each pair is swapped, so a line is at most four seconds late: inside what the reading waits for.
  assert.deepEqual(untidy.map(e => [e.stage, e.atMs]), tidy.map(e => [e.stage, e.atMs]));
  assert.doesNotThrow(() => createGoalTension({weights, thresholds: weights.thresholds, onEvent() { throw Error('listener'); }}));
});

test('a long programme does not grow the reading without bound', () => {
  const {detector} = play(Array.from({length: 150}, () => quiet));
  assert.ok(detector.stats().lines < 120, 'only the last few minutes of lines are kept');
});

const asr = line => ({kind: 'asr', startMs: line.startMs, endMs: line.endMs, text: line.text});
function fused(passages, goalTension) {
  const goals = [], highlights = [], fusion = createProgrammeEventFusion({football: true, goalTension, onEvent: e => { if (e.kind === 'goal') goals.push(e); }, onScoringHighlight: (at, span) => highlights.push({at, span})});
  let t = 0;
  for (const passage of passages) for (const text of passage) { fusion.observe(asr({startMs: t, endMs: t + LINE_MS - 200, text})); t += LINE_MS; fusion.advance(t); }
  for (let x = t; x < t + 150_000; x += 1_000) fusion.advance(x);
  return {goals, highlights};
}

test('in the fusion the reading selects footage only when switched on, and never reports a goal to the feed', () => {
  const passages = [...four, goal, ...four, ...four];
  const on = fused(passages, () => true);
  assert.equal(on.highlights.length, 1, 'one clip is asked for');
  assert.ok(on.highlights[0].span.endMs - on.highlights[0].span.startMs <= 24_000);
  assert.deepEqual(on.goals, [], 'words alone are not a corroborated goal');
  assert.deepEqual(fused(passages, () => false).highlights, [], 'switched off');
  assert.deepEqual(fused(passages, undefined).highlights, [], 'callers that do not ask for it are unchanged');
  assert.deepEqual(fused([...four, ...four, ...four], () => true).highlights, [], 'ordinary play asks for nothing');
});

test('the setting is off unless the config says true', async () => {
  const {readFile} = await import('node:fs/promises'), config = JSON.parse(await readFile('streaming-config.json', 'utf8'));
  const edited = change => { const c = structuredClone(config); change(c); return c; };
  assert.equal(readStreamingConfig(edited(c => { delete c.highlights.goalTension; })).highlights.goalTension, false);
  assert.equal(readStreamingConfig(edited(c => { c.highlights.goalTension = true; })).highlights.goalTension, true);
  assert.throws(() => readStreamingConfig(edited(c => { c.highlights.goalTension = 'yes'; })), /highlights\.goalTension/);
  assert.equal(readStreamingConfig(config).highlights.goalTension, false, 'the shipped config leaves it off');
});

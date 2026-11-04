import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = await build({
  entryPoints: ['src/goal-event-cue.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const source = Buffer.from(bundle.outputFiles[0].text).toString('base64');
const { isGoalEventCue } = await import('data:text/javascript;base64,' + source);

test('event announcements and explicit replay are goal hints', () => {
  const examples = [
    'Goal for Green United!',
    'Goal for Green United. Green lead 2 goals to 1.',
    'Goal for Green! They are now level at two goals each',
    'Green United have scored',
    'The Green team has scored the second goal. The score is 2-1.',
    'Smith has scored!',
    'What a goal!',
    'Goal!',
    'A replay of the earlier goal',
    'A replay of the goal from last year',
  ];
  for (const text of examples) assert.equal(isGoalEventCue(text), true, text);
});

test('score recaps, negations, restarts, mentions and historical statistics are not goal hints', () => {
  const examples = [
    'Green United and Blue City are level at one goal each',
    'No goal for Green United',
    'The goal was disallowed',
    'Not a goal!',
    'Goal kick for Green',
    'A goal is mentioned',
    'They need a goal',
    'Smith has scored 20 goals this season',
    'Smith has scored 20 goals',
    'Smith has scored twice last week',
    'Smith has scored last month',
    'Goal for Green last year',
    'Goal for Green last week',
    'What a goal years ago',
    'goal',
  ];
  for (const text of examples) assert.equal(isGoalEventCue(text), false, text);
});

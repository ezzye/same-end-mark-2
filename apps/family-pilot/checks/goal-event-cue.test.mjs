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
    'The keeper saves but Ward scores from the rebound!',
    'Ward scores on the rebound.',
    'What a goal!',
    'Goal!',
    'Goal, the red team scored again. After the owner left, the red team scored a fresh goal, the ball is in the net.',
    'Goal. They scored!',
    'Goal: the home side scored.',
    'Goal — United scored.',
    'Goal for Red. That will change the game.',
    'Goal, the red team scored. They might win now.',
    'Goal... They scored.',
    'Goal... They scored. That could decide it.',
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
    'What happens if Ward scores from the rebound?',
    'Does Ward score on the rebound?',
    'Ward scores from the rebound, but the flag is up.',
    'The replay shows how Ward scores from the rebound.',
    'Ward often scores from the rebound.',
    'Ward scores from the rebound in another match.',
    'Ward scores from the rebound?',
    'They need a goal',
    'Smith has scored 20 goals this season',
    'Smith has scored 20 goals',
    'Smith has scored twice last week',
    'Smith has scored last month',
    'Goal for Green last year',
    'Goal for Green last week',
    'What a goal years ago',
    'goal',
    'Goal, a player might have scored.',
    'Goal, Red scored if that decision stands.',
    'Goal for Red if that decision stands.',
    'If confirmed, goal for Red.',
    'Goal, they would have scored.',
    'Goal. If the red team scored, they would win.',
    "Goal, the red team didn't score.",
    'Goal, the red team scored last week.',
    'Goal, the crowd hoped the team scored.',
    'The red team scored again.',
    'Our goal, the red team scored again.',
    'Goal, the team needs to score.',
    'Goal, the red team almost scored.',
    'Goal, the red team nearly scored.',
    'Goal, the red team could have scored.',
    'Goal, the red team scored again yesterday.',
    'Goal, the red team scored 20 goals this season.',
    'Goal, the red team scored a great deal.',
    'Goal, they scored a great deal.',
    'Goal, our ambition is to improve.',
  ];
  for (const text of examples) assert.equal(isGoalEventCue(text), false, text);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = await build({
  entryPoints: ['src/score-report-cue.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const source = Buffer.from(bundle.outputFiles[0].text).toString('base64');
const { isScoreReportCue } = await import('data:text/javascript;base64,' + source);

test('bounded present score announcements are score hints', () => {
  const examples = [
    'Gulfo Green United, Green United now let Blue City by two goals to one.',
    'The visitors now lead the home side by 2 goals to 1.',
    'United now ahead by one goal to zero',
    'Blue now leads by 9 goals to 0',
  ];
  for (const text of examples) assert.equal(isScoreReportCue(text), true, text);
});

test('recaps, predictions, quotations, negations and history are not score hints', () => {
  const examples = [
    'Green and Blue are level at one goal each',
    'Green lead by two goals to one',
    'If Green score now they could lead by two goals to one',
    'Green will now lead by two goals to one',
    'Green do not now lead by two goals to one',
    'Last week Green now lead by two goals to one',
    'The commentator said Green now lead by two goals to one',
    '"Green now lead by two goals to one"',
    'Green now lead by 10 goals to 1',
    'Green now ' + 'x'.repeat(51) + ' by two goals to one',
  ];
  for (const text of examples) assert.equal(isScoreReportCue(text), false, text);
});

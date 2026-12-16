// Saves and near misses called in live commentary ask for footage (football-chance-commentary.mjs, ADR-131).
// Every line here is invented for the check.
import {build} from 'esbuild';
import assert from 'node:assert/strict';
import test from 'node:test';
import {footballChanceCommentary} from '../football-chance-commentary.mjs';

const {outputFiles} = await build({entryPoints: ['src/moment-speech-hint.ts'], bundle: true, format: 'esm', platform: 'node', write: false});
const {momentSpeechHint, footballSaveOrNearMiss, isFootballMomentCue, isFootballChanceCue} = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
const line = (text, startMs = 60_000, endMs = startMs + 5_000) => ({text, startMs, endMs});

test('a save called in live play is a save, in the common ways of saying it', () => {
  for (const text of [
    'What a save that is from Halloran.',
    'Brilliant save from the keeper, down low to his left.',
    'Marwick shoots, saved by Halloran.',
    'Marwick shoots, save by Halloran.',
    'Tipped over the bar by the goalkeeper.',
    'And it is held on to by Halloran.',
    'It took a deflection and that made it straight forward for Halloran.',
  ]) assert.equal(footballSaveOrNearMiss(line(text)), 'save', text);
});

test('a pass at a named defender needs shot context before it can cost a save slot',()=>{
  for(const text of [
    'Bale drives it straight at West.',
    'The pass was right at Halloran.',
    'The cross went straight at Walker in midfield.'
  ])assert.equal(footballSaveOrNearMiss(line(text)),undefined,text);
  for(const text of [
    'Straight at the keeper.',
    'She hits the shot straight at West.',
    'Straight into the arms of Halloran.',
    'The header is right at Halloran.'
  ])assert.equal(footballSaveOrNearMiss(line(text)),'save',text);
  assert.equal(footballSaveOrNearMiss(line('Straight at Halloran.'),line('A header!',55000)),'save');
});

test('a shot that stays out without the keeper is a near miss', () => {
  for (const text of [
    'Marwick hits the post!',
    'The header goes just wide.',
    'Side netting from Marwick.',
    'The volley flies inches over the bar.',
  ]) assert.equal(footballSaveOrNearMiss(line(text)), 'near miss', text);
});

test('talk about a save that is not happening now asks for nothing', () => {
  for (const text of [
    'He has not had to make a save all afternoon.',
    'On the replay you can see it was a great save.',
    'Last season he made a brilliant save in this fixture.',
    'They will save money on the post-match travel.',
    'The wide players have been just over the halfway line all half.',
    'A long ball forward, and the keeper collects the cross.',
    'Marwick passes back to Dorrell in midfield.',
  ]) assert.equal(footballSaveOrNearMiss(line(text)), undefined, text);
});

test('a shot in one line and the stop in the next are read together, but only when they run on', () => {
  const shot = line('Marwick lines up the shot from distance', 60_000, 64_000);
  assert.equal(footballSaveOrNearMiss(line('gathers it comfortably.', 64_500, 66_000)), undefined, 'the stop alone names no shot');
  assert.equal(footballSaveOrNearMiss(line('gathers it comfortably.', 64_500, 66_000), shot), 'save');
  assert.equal(footballSaveOrNearMiss(line('gathers it comfortably.', 90_000, 92_000), shot), undefined, 'half a minute later is another passage');
});

test('on the football page such a line asks for a clip as a chance, and only there', () => {
  const save = line('What a save that is from Halloran.');
  assert.equal(momentSpeechHint(save.text, true, save), 'chance');
  assert.equal(momentSpeechHint(save.text, true), undefined, 'without its timing the earlier rule stands');
  assert.equal(momentSpeechHint(save.text, false, save), undefined, 'not outside the football page');
  const red = line('That is a red card for Marwick. What a save from Halloran.');
  assert.equal(momentSpeechHint(red.text, true, red), 'red card', 'a decision still comes first');
});

test('substitution and elapsed-time commentary can surround a live football action', () => {
  for (const [text, expected] of [
    ["It's been 14 minutes since the red card. The double substitution is ready.", undefined],
    ['Just over ten minutes left and White is coming off.', undefined],
    ['The substitution board is up. Their striker, who has scored their only goal, is coming off.', undefined],
    ['Just over ten minutes left. The substitute fires just over!', 'chance'],
    ['Since the red card, the referee awards a penalty.', 'penalty'],
    ['A second yellow and Brown is sent off. The manager makes a change.', 'red card'],
    ['The substitute has just scored!', 'goal'],
    ['Their substitute is on, and what a great save by the keeper!', 'chance'],
  ]) {
    assert.equal(momentSpeechHint(text, true, line(text)), expected, text);
    if (!expected) assert.equal(isFootballMomentCue(text), false, text);
  }
});

test('what the Editor may post is unchanged: these lines are not key-moment evidence', () => {
  for (const text of ['What a save that is from Halloran.', 'Side netting from Marwick.']) {
    assert.equal(isFootballMomentCue(text), false, text);
    assert.equal(isFootballChanceCue(text), false, text);
  }
});

test('the reading keeps what triggered it and when in the line it fell', () => {
  const read = footballChanceCommentary({start: 100, end: 110, body: 'A long spell of passing and then Marwick shoots, saved by Halloran.'});
  assert.equal(read.outcome, 'save');
  assert.match(read.trigger, /saved by/i);
  assert.ok(read.time > 100 && read.time < 110);
});

test('a live denied finish or keeper intervention can be called without shot or save', () => {
  const stop = line('Ainsley looking to get there, and Clarke and the goalkeeper combining well.');
  const miss = line('She is still going, across the box, and Rathbone can’t quite turn it home.');
  assert.equal(footballSaveOrNearMiss(stop), 'save');
  assert.equal(footballSaveOrNearMiss(miss), 'near miss');
  assert.equal(momentSpeechHint(stop.text, true, stop), 'chance');
  assert.equal(momentSpeechHint(miss.text, true, miss), 'chance');
  assert.equal(isFootballMomentCue(stop.text), false, 'footage cue only');
  assert.equal(isFootballMomentCue(miss.text), false, 'footage cue only');

  const approach = line('Ainsley is racing to reach it.', 60_000, 64_000);
  const response = line('Clarke and the goalkeeper combining well.', 64_500, 66_000);
  assert.equal(footballSaveOrNearMiss(response, approach), 'save');
  assert.equal(footballSaveOrNearMiss({...response, startMs: 70_000, endMs: 71_000}, approach), undefined);
});

test('a partial pursuit can run over a contiguous text-only audio window', () => {
  const lead = line('He did not get there. Ainsley looking.', 60_000, 70_000);
  const next = line('to get there, and Clarke and the goalkeeper combining well.', 70_000, 80_000);
  assert.equal(footballSaveOrNearMiss(next, lead), 'save');
  assert.equal(footballSaveOrNearMiss({...next, startMs: 72_000}, lead), undefined, 'a pause may start a different move');
  assert.equal(footballSaveOrNearMiss(next, {...lead, text:'Earlier, Ainsley was looking.'}), undefined);
});

test('keeper build-up, hypothetical play and retrospective finishes do not ask for footage', () => {
  for (const text of [
    'Clarke and the goalkeeper combining well again.',
    'He is looking to get there on the backpass and the goalkeeper combines well.',
    'If Ainsley were racing to reach it, Clarke and the goalkeeper would combine well.',
    'On the replay Rathbone can’t quite turn it home.',
    'Ainsley can’t quite turn it on.',
    'If Rathbone can’t quite turn it home, somebody else will.',
    'Might Rathbone not be able to turn it home?',
  ]) assert.equal(footballSaveOrNearMiss(line(text)), undefined, text);
});

test('a recap of a dismissal does not crowd out a live chance or a new decision',()=>{
 for(const [text,expected] of [
   ['They had a player sent off in an incident that changed the game.',undefined],
   ['They have gone down to ten men. A brilliant double save!', 'chance'],
   ['I thought it was a penalty.',undefined],
   ['The sending off has made a big difference.',undefined],
   ['They held on to win, down to ten men.',undefined],
   ['Since Joe Hill was sent off.',undefined],
   ['I think without the red card it was a different game.',undefined],
   ['Remember they did miss a penalty to go two up.',undefined],
   ['We dug in. The goalkeeper made some great saves.',undefined],
   ['We got the result in the end. A brilliant double save.',undefined],
   ['The red card and the penalty always influence a game.',undefined],
   ['Since Taylor was sent off, the referee gives a penalty!', 'penalty'],
   ['A straight red card. They are down to ten men.', 'red card'],
   ['The red card has changed things. Vale win a corner. Fine save by Jones!', 'chance'],
   ["That's the penalty from Reed. Her 23rd goal.",undefined],
   ["That's the penalty from Reed. Vale have been given a penalty!",'penalty'],
   ['Since then they have settled. The referee points to the spot.', 'penalty'],
   ['His shot hits the post. It has stayed out.', 'chance'],
   ['Gray hooks the ball off the goal line!', 'chance'],
   ['What a triple save!', 'chance'],
 ]){
   assert.equal(momentSpeechHint(text,true,line(text)),expected,text);
 }
});

test('a recent dismissal can be followed by a player count, a new save or another dismissal',()=>{
  const call=text=>momentSpeechHint(text,true,line(text),undefined,true);
  assert.equal(call('The visitors down to ten.'),undefined);
  assert.equal(call('The visitors down to ten. A terrific save!'),'chance');
  assert.equal(call('A second yellow for Hill. Both teams down to ten!'),'red card');
  assert.equal(call('Down to ten men, but a penalty to the visitors!'),'penalty');
  const initial='They are down to ten men.';
  assert.equal(momentSpeechHint(initial,true,line(initial)),'red card');
});

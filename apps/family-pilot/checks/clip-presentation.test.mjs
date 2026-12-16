// What a clip says about itself in the feed. A clip with nothing natural to say carries no caption.
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const bundle = await build({
  entryPoints: ['src/clip-context-moments.ts', 'src/clip-presentation.ts'],
  outdir: 'out', bundle: true, platform: 'node', format: 'esm', write: false,
});
const modules = await Promise.all(
  bundle.outputFiles.map(file => import('data:text/javascript;base64,' + Buffer.from(file.contents).toString('base64'))),
);
const {sourceNoteCaption} = modules.find(m => m.sourceNoteCaption);
const {matchClipLabel, goalClipCandidate, clipPresentation, sharedClipTime, clipMomentTitle, clipMomentReference, clipSourceNote, clipContextNote, displayClipCaption,
  suggestedShareCaption, needsProgrammeWords} = modules.find(m => m.clipSourceNote);

const utc = '2026-11-04T12:34:56Z';
const automatic = `Recorded moment · about ${utc}`;
const card = (caption, issuedAtMs = 1000) => Object.freeze({caption, issuedAtMs});
const systemWords = /shared screen|possible moment|audio suggests|scoreboard|supplied by|clip's sound|picture (?:cuts|goes)|title card/i;

test('a caption the sharer typed is shown exactly as typed', () => {
  const typed = card('<script>unsafe</script>');
  const shown = clipPresentation(typed);
  assert.equal(shown.caption, typed.caption);
  assert.equal(shown.heading, 'Highlight');
  assert.equal(shown.timing, `First shared ${sharedClipTime(1000)}`);
  assert.equal(shown.provenance, '');
  assert.equal(clipMomentTitle(typed), typed.caption);
  assert.equal(clipMomentReference(typed), `${typed.caption} · first shared ${sharedClipTime(1000)}`);
  assert.equal(sharedClipTime(NaN), 'time unavailable');
});

test('an automatic clip with no words says nothing, whatever cue made it', () => {
  const cues = ['', ' · Possible goal detected', ' · audio hint: red card · partial context', ' · partial clip', ' · Audio suggests a possible moment',
    ' · Audio suggests a possible moment · partial context', ' · Selected from programme commentary'];
  for (const cue of cues) {
    const clip = card(automatic + cue);
    assert.equal(clipPresentation(clip).caption, '', cue);
    assert.equal(displayClipCaption(clip.caption), '');
    assert.equal(suggestedShareCaption(clip.caption), '');
    assert.equal(needsProgrammeWords(clip.caption), true);
    assert.equal(clipMomentTitle(clip), `Clip shared at ${sharedClipTime(1000)}`);
    assert.equal(clipMomentReference(clip), clipMomentTitle(clip));
    assert.equal(clipPresentation(clip).original, clip.caption, 'the signed caption is kept for the details');
  }
  assert.equal(clipMomentTitle(card(automatic, NaN)), 'Clip shared at time unavailable');
});

test('words written for the clip replace the silence, for a first showing and a replay', () => {
  const words = 'A chance is saved at the near post.';
  for (const caption of [automatic, 'A typed caption']) {
    const first = clipPresentation(card(caption), words);
    const again = clipPresentation(card(caption), words, true);
    assert.equal(first.caption, words);
    assert.equal(again.caption, words);
    assert.equal(first.heading, 'Highlight');
    assert.equal(again.heading, 'Earlier highlight');
    assert.equal(first.original, caption);
    assert.doesNotMatch(Object.values(first).join(' '), systemWords);
  }
});

test('a clip cut short keeps that fact for the details only', () => {
  const clip = card(automatic + ' · partial clip');
  assert.equal(clipContextNote(clip), 'Partial context');
  for (const words of [undefined, 'The keeper holds it.']) {
    const shown = clipPresentation(clip, words);
    assert.match(shown.timing, /Partial context/);
    assert.equal(shown.provenance, 'Partial context');
    assert.doesNotMatch(shown.caption, /partial/i);
  }
});

test('text that only looks like an automatic caption is treated as typed', () => {
  const lookalikes = [`${automatic} extra`, `${automatic} · audio hint: other`, 'Recorded moment · about 2026-02-30T12:34:56Z',
    `${automatic} · partial`, 'Recorded moment · 2026-11-04T12:34:56+00:00', `<b>${automatic}</b>`,
    `${automatic} · Audio suggests a possible momen`, `${automatic} · partial context · Audio suggests a possible moment`];
  for (const caption of lookalikes) {
    assert.equal(clipPresentation(card(caption)).caption, caption);
    assert.equal(clipMomentTitle(card(caption)), caption);
  }
});

test('the clip title follows the reader\'s clock and never the time inside the caption', () => {
  const issuedAtMs = Date.UTC(2026, 10, 5, 12, 34, 5, 100);
  const previous = process.env.TZ;
  try {
    process.env.TZ = 'UTC';
    const inUtc = clipMomentTitle(card(automatic, issuedAtMs));
    assert.equal(inUtc, clipMomentTitle(card(automatic, issuedAtMs + 500)));
    assert.doesNotMatch(inUtc, /2026-11-04|12:34:56/);
    process.env.TZ = 'America/New_York';
    assert.notEqual(clipMomentTitle(card(automatic, issuedAtMs)), inUtc);
  } finally {
    if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous;
  }
});

test('the sharer\'s own note is shown as the note and nothing else', () => {
  const note = 'Archive: Qatar v Ecuador, 2022. Same penalty replayed. Generated voice.';
  const caption = sourceNoteCaption(note, `${automatic} · audio hint: penalty · partial context`);
  assert(caption.length <= 120);
  assert.match(caption, / · partial · penalty\? · Source: /);
  assert.equal(matchClipLabel(caption),'Possible penalty');
  assert.equal(clipSourceNote({caption:caption.replace('penalty?', 'possible')}),note,'old signed markers still parse');
  assert.equal(clipSourceNote({caption}), note);
  assert.equal(clipPresentation(card(caption)).caption, note);
  assert.equal(clipPresentation(card(caption)).original, note);
  assert.equal(clipMomentTitle(card(caption)), `Clip shared at ${sharedClipTime(1000)}`);
  assert.equal(clipSourceNote({caption: 'Source: a manually supplied caption'}), undefined);
  assert.throws(() => sourceNoteCaption('x'.repeat(72), automatic));
});

test('a score change is said the way a person would say it', () => {
  const cases = [
    ['2-2>3-2', 'The scoreboard showed HAL 3–2 MAR.'], ['0-0>0-1', 'The scoreboard showed HAL 0–1 MAR.'],
    ['1-2>2-2', 'The scoreboard showed HAL 2–2 MAR.'], ['4-3>4-4', 'The scoreboard showed HAL 4–4 MAR.'],
    ['1-0>2-0', 'The scoreboard showed HAL 2–0 MAR.'], ['0-1>0-2', 'The scoreboard showed HAL 0–2 MAR.'],
    ['0-3>1-3', 'The scoreboard showed HAL 1–3 MAR.'], ['4-1>4-2', 'The scoreboard showed HAL 4–2 MAR.'],
  ];
  for (const [change, said] of cases) {
    const shown = clipPresentation(card(`Score: HAL MAR ${change}`));
    assert.equal(shown.caption, said);
    assert.equal(suggestedShareCaption(`Score: HAL MAR ${change}`), said);
  }
  for (const impossible of ['0-1>1-0', '1-0>0-0', '0-0>0-0', '0-0>0-2']) {
    const caption = `Score: HAL MAR ${impossible}`;
    assert.equal(clipPresentation(card(caption)).caption, caption);
  }
});

test('a scene clip says a title it read, and nothing for a cut or a fade', () => {
  assert.equal(clipPresentation(card('Screen: title "The Long Field"')).caption, 'The title comes up: “The Long Field”.');
  for (const caption of ['Screen: picture change', 'Screen: dark transition', 'Screen: title card', 'Screen: picture change · partial']) {
    assert.equal(clipPresentation(card(caption)).caption, '', caption);
    assert.equal(needsProgrammeWords(caption), false);
    assert.equal(clipMomentTitle(card(caption)), `Clip shared at ${sharedClipTime(1000)}`);
  }
  assert.equal(clipPresentation(card('Screen: picture change · Source: The Long Field')).caption, '');
});

test('automatic match labels distinguish footage requests from a verified score and a manually written caption',()=>{
 for(const [marker,label,preferred] of [
  ['Possible goal detected','Possible goal',true],
  ['audio hint: goal','Possible goal',true],
  ['audio hint: chance','Chance or save',false],
  ['audio hint: penalty','Possible penalty',false],
  ['audio hint: red card','Possible red card',false],
  ['audio hint: final whistle','Possible final whistle',false],
  ['The score changed on the shared screen.','Score change',true],
  ['Audio suggests a possible moment',undefined,false],
 ]){
  for(const suffix of ['',' · partial context']){
   const caption=automatic+' · '+marker+suffix;
   assert.equal(matchClipLabel(caption),label,caption);
   const withNote=sourceNoteCaption('A'.repeat(71),caption);
   assert.ok(withNote.length<=120);
   assert.equal(matchClipLabel(withNote),label,withNote);
   assert.equal(clipSourceNote({caption:withNote}),'A'.repeat(71));
   assert.equal(goalClipCandidate(caption),preferred);
   assert.doesNotMatch(displayClipCaption(caption),/Recorded moment|audio hint/);
  }
 }
 for(const text of ['Goal!', 'Their defender scores!', 'Possible goal detected', automatic+' · audio hint: goal and more',
    automatic.replace('11-04','13-35')+' · audio hint: goal']){
  assert.equal(matchClipLabel(text),undefined);assert.equal(goalClipCandidate(text),false);
  assert.equal(displayClipCaption(text),text);
 }
 const note='n'.repeat(71);
 const caption=sourceNoteCaption(note,automatic+' · audio hint: goal · partial context');
 assert.ok(caption.length<=120);
 assert.equal(clipSourceNote({caption}),note);assert.equal(goalClipCandidate(caption),true);
 assert.equal(clipContextNote({caption}),'This clip may start late or end early.');
 assert.equal(clipContextNote({caption:automatic+' · Possible goal detected · partial context'}),'This clip may start late or end early.');
 assert.equal(clipContextNote({caption:automatic+' · audio hint: chance'}),'');
 assert.equal(matchClipLabel(caption),'Possible goal');
 assert.equal(matchClipLabel('Score: HAL MAR 0-0>1-0'),'Score change');
});

test('a verified goal picture without sound keeps its source note and tentative label',()=>{
 const {pictureGoalCaption,pictureOnlyGoal}=modules.find(m=>m.pictureGoalCaption);
 assert.equal(pictureOnlyGoal(automatic+" · audio hint: goal"),false);
 for(const note of ['', 'x'.repeat(71)]){
  const caption=pictureGoalCaption(Date.parse(utc),note);
  assert.ok(caption.length<=120);
  assert.equal(matchClipLabel(caption),'Possible goal · No sound');
  assert.ok(pictureOnlyGoal(caption));
  assert.equal(goalClipCandidate(caption),true);
  assert.equal(clipSourceNote(card(caption)),note||undefined);
  assert.equal(displayClipCaption(caption),note);
  assert.equal(needsProgrammeWords(caption),false);
  assert.match(clipContextNote(card(caption)),/has no sound/);
 }
 assert.throws(()=>pictureGoalCaption(Date.parse(utc),'x'.repeat(72)));
 for(const text of ['Goal? · no sound','2026-99-99T12:34Z · goal? · no sound','2026-11-04T12:34Z · goal? · no sound tonight']){
   assert.equal(matchClipLabel(text),undefined);
   assert.equal(displayClipCaption(text),text);
 }
});

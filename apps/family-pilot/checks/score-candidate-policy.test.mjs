// When a confirmed scoreboard change is acted on, and whether it cuts a clip (ADR-130).
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({stdin:{contents:"export * from './src/score-candidate-policy';export {SCORE_HIGHLIGHT_LIFETIME_MS} from './src/score-highlight-delivery'",resolveDir:process.cwd(),loader:'ts'},bundle:true,format:'esm',platform:'node',write:false});
const p=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));

test('with speech present the sparse page still cuts the scoreboard change; the fuller page keeps the text score',()=>{
 assert.equal(p.scoreClipWanted({sparse:true,hasSpeechTrack:true,hasHighlight:true}),true,'the case the Pixel retest failed');
 assert.equal(p.scoreClipWanted({sparse:false,hasSpeechTrack:true,hasHighlight:true}),false,'unchanged on the fuller page, where routine clips cover it');
 assert.equal(p.scoreClipWanted({sparse:false,hasSpeechTrack:false,hasHighlight:true}),true,'unchanged with no speech stream');
 assert.equal(p.scoreClipWanted({sparse:true,hasSpeechTrack:true,hasHighlight:false}),false,'a reading with no frame of the change cannot be placed in a clip');
});
test('the reading waits for delayed speech, and waiting for the detector never outlasts the recording',()=>{
 const due=(now,extra={})=>p.scoreCandidateDue({now,anchor:100_000,speechCanArrive:true,awaitingAudioGoal:false,clipWanted:true,...extra});
 assert.equal(due(100_000+p.SCORE_SPEECH_WAIT_MS-1),false);
 assert.equal(due(100_000+p.SCORE_SPEECH_WAIT_MS),true,'nothing heard: acted on after the speech wait');
 assert.equal(due(100_000+p.SCORE_QUIET_WAIT_MS,{speechCanArrive:false}),true,'no speech stream: only the reading settles');
 assert.equal(due(100_000+p.SCORE_QUIET_WAIT_MS),false);
 // A crowd surge with a misheard call keeps the detector hopeful for up to 42 seconds. The clip cannot wait that long.
 const hopeful={awaitingAudioGoal:true};
 assert.equal(due(100_000+p.SCORE_SPEECH_WAIT_MS,hopeful),false,'the detector is given its chance first');
 const last=100_000+p.SCORE_HIGHLIGHT_LIFETIME_MS-p.SCORE_CLIP_MARGIN_MS;
 assert.equal(due(last-1,hopeful),false);
 assert.equal(due(last,hopeful),true,'offered while the clip can still be placed');
 assert.ok(p.SCORE_HIGHLIGHT_LIFETIME_MS-p.SCORE_CLIP_MARGIN_MS>p.SCORE_SPEECH_WAIT_MS,'the settings leave the detector a turn before the fallback');
 assert.equal(due(last+20_000,{...hopeful,clipWanted:false}),false,'with no clip at stake the text score still waits for the detector, as before');
 assert.equal(due(NaN),false);
});
test('confirmed frames or the same exact score suppress duplicate footage without discarding a rapid second goal',()=>{
 const score={home:'GRN',away:'BLU',fromHome:1,fromAway:1,toHome:2,toAway:1};
 const clips=[{lastOld:195_000,firstChanged:200_000,score}];
 assert.equal(p.coveredByScoreClip(clips,193_000),true);
 assert.equal(p.coveredByScoreClip(clips,216_000),false);
 assert.equal(p.coveredByScoreClip(clips,193_000,{...score,fromHome:2,toAway:2}),false);
 assert.equal(p.coveredByScoreClip(clips,216_000,score),true);
 assert.equal(p.coveredByScoreClip([],200_000),false);
 assert.equal(p.coveredByScoreClip([{...clips[0],available:()=>false}],200_000),false,'a refused offer does not claim the play');
});

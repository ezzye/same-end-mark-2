import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {repetitiveSpeech,transcriptNeedsReview} from '../speech-concern.mjs';
const {segments}=JSON.parse(await readFile('checks/fixtures/speech-review-observed.json','utf8'));
test('flags observed long repeating phrases without declaring a factual error',()=>assert(repetitiveSpeech(segments.map(x=>x.text).join(' '))));
test('short chants, repeated names, and normal repeated phrases remain unchanged',()=>{
 for(const text of ['Goal! Goal! Goal!','Valencia Valencia Valencia','The crowd chants go go go go, go go go go, go go go go.','The score remains one nil. The score remains one nil. Play continues and the crowd waits.','A corner for Ecuador and the players gather. The referee waves them back into position.'])assert.equal(repetitiveSpeech(text),false,text);
});
test('only original automatic v1 or marked v2 entries require review',()=>{
 const text=segments.map(x=>x.text).join(' ');assert(transcriptNeedsReview({revision:0,text}));assert(!transcriptNeedsReview({revision:1,text}));assert(transcriptNeedsReview({revision:0,text:'short',concern:'repetitive-speech'}));assert(!transcriptNeedsReview({revision:1,text:'short',concern:'repetitive-speech'}));
});

test('ordinary repeated play and short chants are not concerns',()=>{
 for(const text of [
  'Down the left wing comes Smith; his cross is cleared. Down the left wing comes Jones; the defender blocks. Down the left wing comes Brown; he earns a corner.',
  'Goal for Manchester United! Goal for Manchester United! Goal for Manchester United! What a finish from the striker!',
  'Come on you Reds! Come on you Reds! Come on you Reds! The whole stand is joining in with them.'
 ])assert.equal(repetitiveSpeech(text),false,text);
});
test('requires three non-overlapping identical eight-word phrases and at least ninety characters',()=>{
 const eight='alpha bravo charlie delta echo foxtrot golf hotel';
 assert(repetitiveSpeech([eight,eight,eight].join(' ')));
 assert(!repetitiveSpeech([eight,eight,'different words now finish this otherwise ordinary report'].join(' ')));
 assert(!repetitiveSpeech('a b c d e f g h '.repeat(3)));
 assert(!repetitiveSpeech('alpha bravo charlie delta echo foxtrot golf '.repeat(3)));
});

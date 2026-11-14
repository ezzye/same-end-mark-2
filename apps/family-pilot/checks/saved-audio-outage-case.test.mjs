import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertNoAudioStarts} from './saved-audio-outage-case.mjs';
test('rejects either unsolicited WebAudio start',()=>{assertNoAudioStarts({resumes:0,starts:0});assert.throws(()=>assertNoAudioStarts({resumes:1,starts:0}));assert.throws(()=>assertNoAudioStarts({resumes:0,starts:1}));});

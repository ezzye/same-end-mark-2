import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertNoAudioStarts,assertResumePosition} from './saved-audio-outage-case.mjs';
test('rejects either unsolicited WebAudio start',()=>{assertNoAudioStarts({resumes:0,starts:0});assert.throws(()=>assertNoAudioStarts({resumes:1,starts:0}));assert.throws(()=>assertNoAudioStarts({resumes:0,starts:1}));});

test('resume rejects zero, drifted and non-advancing positions',()=>{assertResumePosition(3,3.1,3.4);for(const values of [[0,0,1],[3,0,3.5],[3,5.6,6],[3,3,3.1]])assert.throws(()=>assertResumePosition(...values));});

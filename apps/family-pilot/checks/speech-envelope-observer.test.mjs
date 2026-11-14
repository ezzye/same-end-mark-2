import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalSpeechEnvelope as parse} from './speech-envelope-observer.mjs';
test('recognises live and retained envelopes only for the exact payload kind',()=>{
 const source={member:'m',sourceKey:'k',generation:1};
 for(const type of ['source-clip/1','source-retained/1'])assert.deepEqual(parse({type,source,payload:{type:'clip-card'}}),{kind:'parent',path:type,source,payload:{type:'clip-card'}});
 for(const type of ['source-caption/1','source-retained-caption/1'])assert.equal(parse({type,source,payload:{type:'clip-audio-transcript'}}).kind,'recognition');
 assert.equal(parse({type:'source-retained-caption/1',source,payload:{type:'ai-clip-caption'}}),null);
 assert.equal(parse({type:'source-retained/1',source,payload:{type:'clip-have'}}),null);
 assert.equal(parse({type:'source-clip/1',payload:{type:'clip-card'}}),null);
});

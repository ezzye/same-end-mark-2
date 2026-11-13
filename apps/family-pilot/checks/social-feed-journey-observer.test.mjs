import test from 'node:test';
import assert from 'node:assert/strict';
import {passiveCheckpoint,decodedAudioEvidence,assertPlayAttribution,assertNoPlaySinceNavigation} from './social-feed-journey-observer.mjs';
function pageFor(samples){return {evaluate:async()=>samples.shift(),waitForTimeout:async()=>{}}}
const sample=(calls=[],options={})=>({observer:{calls,clicks:[],overflow:false,maxAudible:0,...options},media:[]});
test('passive checkpoint rejects even a blocked unsolicited play attempt',async()=>{
 await assert.rejects(passiveCheckpoint(pageFor([sample(),sample([{outcome:'rejected'}])]),'arrival',async()=>{},0),/unsolicited play attempt/);
});
test('passive checkpoint rejects an observed overlap and overflow',async()=>{
 await assert.rejects(passiveCheckpoint(pageFor([sample(),sample([],{maxAudible:2})]),'scroll',async()=>{},0),/multiple audible/);
 await assert.rejects(passiveCheckpoint(pageFor([sample(),sample([],{overflow:true})]),'scroll',async()=>{},0),/overflow/);
});
test('native decoded bytes require measurable progress and do not invent support',()=>{
 const snap=v=>({media:[{id:'clip-audio-player',decodedAudioBytes:v}]});
 assert.equal(decodedAudioEvidence(snap(null),snap(null),'clip-audio-player').qualified,false);
 assert.throws(()=>decodedAudioEvidence(snap(7),snap(7),'clip-audio-player'),/must advance/);
 assert.equal(decodedAudioEvidence(snap(7),snap(11),'clip-audio-player').qualified,true);
});

test('navigation rejects a play attempt before the first checkpoint',async()=>{
 await assert.rejects(assertNoPlaySinceNavigation(pageFor([sample([{id:'clip-player',outcome:'rejected'}])])),/load or restore/);
 await assert.doesNotReject(assertNoPlaySinceNavigation(pageFor([sample()])));
});
test('explicit action rejects wrong or extra native play targets',()=>{
 const before=sample(),one=sample([{id:'clip-player',post:'A'}]);
 assert.equal(assertPlayAttribution(before,one,'A','clip-player').post,'A');
 assert.throws(()=>assertPlayAttribution(before,one,'B','clip-player'),/different post/);
 assert.throws(()=>assertPlayAttribution(before,one,'A','clip-audio-player'),/different player/);
 assert.throws(()=>assertPlayAttribution(before,sample([{id:'clip-player',post:'A'},{id:'clip-player',post:'A'}]),'A','clip-player'),/exactly one/);
});

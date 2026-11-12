import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './clip-app-fixture.mjs';
test('test-mode expiry counters record only current media classes while preserving actual routing',async()=>{
 const f=await fixture({testMode:true});const routed=[];const room={queueExpired:(peer,raw)=>routed.push([peer,JSON.parse(raw).type]),close(){}};
 f.room.queueExpired=(peer,raw)=>routed.push([peer,JSON.parse(raw).type]);
 for(const type of ['live-audio-hello','live-audio-rendition-head','clip-rendition-ack','text'])f.api.testQueueExpired(room,'generated-peer',JSON.stringify({type}));
 assert.deepEqual(window.sameEndPilotTest.mediaRecoverySnapshot().validExpiredByType,{'live-audio-hello':1,'live-audio-rendition-head':1,'clip-rendition-ack':1});
 assert.equal(routed.length,8,'diagnostics leave both recovery owners invoked');
 await f.api.leave();assert.deepEqual(window.sameEndPilotTest.mediaRecoverySnapshot().validExpiredByType,{});
});
test('normal mode does not install the test diagnostics API',async()=>{
 const f=await fixture({testMode:false});assert.equal(window.sameEndPilotTest,undefined);
 const room={queueExpired(){},close(){}};f.room.queueExpired=()=>{};f.api.testQueueExpired(room,'generated-peer',JSON.stringify({type:'live-audio-hello'}));
 assert.equal(window.sameEndPilotTest,undefined);
});

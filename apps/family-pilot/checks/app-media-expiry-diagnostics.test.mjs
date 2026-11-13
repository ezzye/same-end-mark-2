import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './clip-app-fixture.mjs';
test('test-mode expiry counters record only current media classes while preserving actual routing',async()=>{
 const f=await fixture({testMode:true});const routed=[];const room={queueExpired:(peer,raw)=>routed.push([peer,JSON.parse(raw).type]),inspectTransfer:()=>({peers:[]}),close(){}};
 f.room.queueExpired=(peer,raw)=>routed.push([peer,JSON.parse(raw).type]);
 for(const type of ['live-audio-hello','live-audio-rendition-head','clip-rendition-ack','live-audio-signal','live-audio-reset','live-audio-reset-request','text'])f.api.testQueueExpired(room,'generated-peer',JSON.stringify({type}));
 assert.deepEqual(window.sameEndPilotTest.mediaRecoverySnapshot().validExpiredByType,{'live-audio-hello':1,'live-audio-rendition-head':1,'clip-rendition-ack':1,'live-audio-signal':1,'live-audio-reset':1,'live-audio-reset-request':1});
 assert.equal(routed.length,14,'diagnostics leave both recovery owners invoked');
 await f.api.leave();assert.deepEqual(window.sameEndPilotTest.mediaRecoverySnapshot().validExpiredByType,{});
});
test('normal mode does not install the test diagnostics API',async()=>{
 const f=await fixture({testMode:false});assert.equal(window.sameEndPilotTest,undefined);
 const room={queueExpired(){},inspectTransfer:()=>({peers:[]}),close(){}};f.room.queueExpired=()=>{};f.api.testQueueExpired(room,'generated-peer',JSON.stringify({type:'live-audio-hello'}));
 assert.equal(window.sameEndPilotTest,undefined);
});

test('audio inspection exposes bounded states and counters without touching retention or exposing peer IDs',async()=>{
 const f=await fixture({testMode:true});const peerId='z'.repeat(16);let inspected=0;
 const room={queueExpired(){},close(){},stats(){throw Error('Retention-mutating statistics forbidden')},inspectTransfer(){inspected++;return {counters:{pcCreated:1,activePC:1,offers:1,bytesSent:0,bytesReceived:0,objectsVerified:0},peers:[{id:peerId,state:'new'}]}}};
 f.room.queueExpired=()=>{};f.api.testQueueExpired(room,'generated-peer',JSON.stringify({type:'live-audio-hello'}));
 const value=window.sameEndPilotTest.mediaRecoverySnapshot();assert.equal(inspected,1);assert.equal(value.audio.offers,1);assert.equal(value.audio.bytesReceived,0);
 assert.deepEqual(value.audio.connections,[{state:'new',initiator:null}]);assert.equal(JSON.stringify(value).includes(peerId),false);
});

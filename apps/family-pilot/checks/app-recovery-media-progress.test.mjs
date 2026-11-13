import test from 'node:test';import assert from 'node:assert/strict';import {fixture} from './clip-app-fixture.mjs';
const invite='http://localhost/#'+new URLSearchParams({room:'room',source:'A'.repeat(43),join:'J'.repeat(43),mode:'semk2-room/1'});
async function setup(){const f=await fixture(),b={status:()=>({}),close:async()=>{},pause(){},setMuted(){}};f.api.setConfig({testMode:false,maxPeers:4,signalPath:'/signal',roomChatVersion:1,chatRoomProfile:'semk2-room/1',viewerResume:true});f.api.setupRecovery(invite,b);f.api.testProgressHarness(b);f.api.testAttempts(3);return f}
test('only completed authenticated peer audio renews network retries',async()=>{
 const f=await setup();for(const event of [{kind:'complete',remoteVerifiedBytes:0},{kind:'progress',remoteVerifiedBytes:100},{kind:'start',remoteVerifiedBytes:100},{kind:'failed',remoteVerifiedBytes:100},{kind:'cancelled',remoteVerifiedBytes:100},{kind:'complete',remoteVerifiedBytes:NaN}]){f.api.testRemote(event);assert.equal(f.api.testGetAttempts(),3)}
 f.api.testRemote({kind:'complete',remoteVerifiedBytes:100},true);assert.equal(f.api.testGetAttempts(),3,'stale session');f.api.testRemote({kind:'complete',remoteVerifiedBytes:100},false,true);assert.equal(f.api.testGetAttempts(),3,'old room');
 f.api.testRemote({kind:'complete',remoteVerifiedBytes:100});assert.equal(f.api.testGetAttempts(),0);
});
test('current transfer restores the existing two-second retry after next outage',async()=>{
 const f=await setup();f.api.testRemote({kind:'complete',remoteVerifiedBytes:100});assert.equal(f.api.testGetAttempts(),0);
 const original=globalThis.setTimeout,delays=[];try{globalThis.setTimeout=(fn,ms)=>{delays.push(ms);return 999};f.api.testSocketClosed();f.api.testSchedule();assert.deepEqual(delays,[2000])}finally{globalThis.setTimeout=original}
});
test('closed room or absent peer cannot renew retries',async()=>{for(const method of ['testSocketClosed','testRoomInactive','testPeerUnavailable']){const f=await setup();f.api[method]();f.api.testRemote({kind:'complete',remoteVerifiedBytes:100});assert.equal(f.api.testGetAttempts(),3,method)}});
test('feed never reserves continuous source audio even when a retained harness reports a deadline',async()=>{
 const f=await fixture();let safe=false;const state={failed:null,identity:{recordingId:'r',epochId:'e',profile:'aac96'},receiver:{phase:'fetching',verifiedMediaObjects:1,verifiedPayloadBytesPerSecond:100,lastVerifiedMonoMs:1,serviceTiming:{durationMs:1000,atMs:0,current:()=>true},ledger:{cursor:1,receivedEdge:2}},playback:{deadline:{state:'playing',deadlineAtMs:1},native:{state:'playing',buffered:[[0,2]]}}};const bridge={status:()=>state,close:async()=>{},pause(){},setMuted(){}};f.api.testProgressHarness(bridge);const live={status:()=>({recordingId:'r',bufferSeconds:2,sourceState:'running',stalled:false,native:{state:'playing',buffered:[[0,2]]},startReady:true}),pause(){},play(){},close(){}};f.api.setLiveAudioHarness(live,{isActive:()=>true,currentHead:()=>({state:'running'}),close(){}});f.api.syncProgrammeLive();assert.notEqual(f.api.delivery().reason,'saved-audio-deadline');state.receiver.serviceTiming.current=()=>safe;f.api.syncProgrammeLive();assert.notEqual(f.api.delivery().reason,'saved-audio-deadline');
});
test('test-mode retained diagnostics expose bounded deadline and service fields', async () => {
 const f = await fixture({testMode: true});
 const state = {failed: null, failureDiagnostic: {origin:'playback',code:'playback-position',exceptionName:'unknown'}, identity: {recordingId: 'r', epochId: 'e', profile: 'aac96'},
  receiver: {ledger: {cursor: 1, receivedEdge: 2}, serviceTiming: {durationMs: 50, fetchMs: 40, appendMs: 10, atMs: 10, current: () => true}},
  playback: {deadline: {state: 'playing', deadlineAtMs: 100, preparationMs: null}, positioned: true, native: null}};
 f.api.testProgressHarness({status: () => state, close: async () => {}, pause() {}, setMuted() {}});
 const snapshot = window.sameEndPilotTest.retainedQualificationSnapshot();
 assert.deepEqual(snapshot.failureDiagnostic,state.failureDiagnostic);
 assert.deepEqual(snapshot.deadline, state.playback.deadline);
 assert.deepEqual(snapshot.serviceTiming, {durationMs: 50, fetchMs: 40, appendMs: 10, atMs: 10});
 assert.equal('current' in snapshot.serviceTiming, false);
});

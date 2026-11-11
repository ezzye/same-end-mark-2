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

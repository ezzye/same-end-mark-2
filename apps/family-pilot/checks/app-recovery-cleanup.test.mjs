import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,tick,defer} from './clip-app-fixture.mjs';

// This exercises actual app join/leave bookkeeping with modeled media and peer boundaries;
// it is not evidence of native playback or RTC delivery.
const invite=(room='room',source='A'.repeat(43))=>'http://localhost/#'+new URLSearchParams({room,source,join:'J'.repeat(43),mode:'semk2-room/1'});
function bridge(){
 let closed=0,suspended=0,plays=0;
 const value={identity:{recordingId:'r',epochId:'e',profile:'aac96'},receiver:{phase:'awaiting-media',detail:'',ledger:{recordingId:'r',cursor:17.25,receivedEdge:40}},playback:{phase:'paused',positioned:true,sourceCurrentTime:17.25,native:{state:'paused',currentTime:17.25,buffered:[[0,40]]}}};
 return {status:()=>value,suspendNetwork:async()=>{suspended++},close:async()=>{closed++},pause(){},pauseCommitted:()=>true,setMuted(){},play:async()=>{plays++},tick(){},get plays(){return plays},get closed(){return closed},get suspended(){return suspended}};
}
function config(f){f.api.setConfig({testMode:false,maxPeers:4,signalPath:'/signal',roomChatVersion:1,chatRoomProfile:'semk2-room/1',viewerResume:true})}
for(const intent of ['paused','live'])test(`failed same-room recovery retains ${intent} intent and saved source`,async()=>{
 const f=await fixture(),b=bridge(),old=globalThis.WebSocket;config(f);f.api.setupRecovery(invite(),b);
 const programme=f.api.programmer();programme.setLive({sourceId:'r',available:true,connected:true,decodable:true,startReady:true});
 if(intent==='live'){programme.backToLive();await tick()}else programme.pause();
 const prior=programme.state.intent;
 try{
  globalThis.WebSocket=class {static OPEN=1;constructor(){throw Error('offline')}};
  await assert.rejects(f.api.retryRecovery(invite()),/offline/);
  assert.equal(f.api.retained(),b);assert.equal(b.closed,0);assert.equal(b.status().receiver.ledger.cursor,17.25);assert.equal(b.status().receiver.ledger.receivedEdge,40);assert.equal(f.api.soundEnabled(),true);assert.equal(programme.state.intent,prior);
  // A later pre-welcome failure follows a distinct asynchronous socket path.
  globalThis.WebSocket=class {static OPEN=1;constructor(){queueMicrotask(()=>this.onerror?.())}close(){}};
  await assert.rejects(f.api.retryRecovery(invite()),/Could not connect to the room service/);
  assert.equal(f.api.retained(),b);assert.equal(b.closed,0);assert.equal(b.status().receiver.ledger.cursor,17.25);assert.equal(f.api.soundEnabled(),true);assert.equal(programme.state.intent,prior);assert(b.suspended>=2);
  await f.api.leave();assert.equal(b.closed,1);assert.equal(b.plays,0);assert.equal(f.api.retained(),undefined);assert.equal(f.api.soundEnabled(),true);
 }finally{globalThis.WebSocket=old}
});
test('an unreachable different room leaves the active sound and position available',async()=>{
 const f=await fixture(),b=bridge(),old=globalThis.WebSocket;config(f);f.api.setupRecovery(invite(),b);
 try{
  globalThis.WebSocket=class {static OPEN=1;constructor(){throw Error('offline')}};
  await assert.rejects(f.api.joinInvitation(invite('other','B'.repeat(43))),/offline/);
  assert.equal(b.closed,0);assert.equal(b.suspended,0);assert.equal(b.plays,0);
  assert.equal(f.api.retained(),b);assert.equal(b.status().receiver.ledger.cursor,17.25);
  assert.equal(f.api.soundEnabled(),true);
 }finally{globalThis.WebSocket=old}
});
test('intentional leave during a pending reconnect fences late socket callbacks',async()=>{
 const f=await fixture(),b=bridge(),old=globalThis.WebSocket;config(f);f.api.setupRecovery(invite(),b);let socket;
 try{
  globalThis.WebSocket=class {static OPEN=1;constructor(){socket=this}close(){}};
  const pending=f.api.retryRecovery(invite());const rejected=assert.rejects(pending);await tick();
  const lateError=socket.onerror;assert.equal(typeof lateError,'function');
  await f.api.leave();await rejected;
  lateError();await tick();assert.equal(b.closed,1);assert.equal(b.plays,0);assert.equal(f.api.retained(),undefined);assert.equal(f.api.soundEnabled(),true);
 }finally{globalThis.WebSocket=old}
});

test('cancelled reconnect cannot re-enter a deferred owner teardown',async()=>{
 const f=await fixture(),b=bridge(),old=globalThis.WebSocket,closing=defer();config(f);f.api.setupRecovery(invite(),b);let socket,closes=0;
 b.close=()=>{closes++;return closing.promise};
 try{
  globalThis.WebSocket=class {static OPEN=1;constructor(){socket=this}close(){}};
  const pending=f.api.retryRecovery(invite());const rejected=assert.rejects(pending);await tick();
  const lateError=socket.onerror;const beforeSuspends=b.suspended;
  const teardown=f.api.leave();await tick();
  assert.equal(closes,1);assert.equal(b.suspended,beforeSuspends);assert.equal(f.api.retained(),b);
  lateError();await tick();assert.equal(closes,1);assert.equal(b.suspended,beforeSuspends);assert.equal(f.api.retained(),b);
  closing.resolve();await teardown;await rejected;await tick();
  assert.equal(closes,1);assert.equal(f.api.retained(),undefined);assert.equal(f.api.soundEnabled(),true);
 }finally{closing.resolve();globalThis.WebSocket=old}
});

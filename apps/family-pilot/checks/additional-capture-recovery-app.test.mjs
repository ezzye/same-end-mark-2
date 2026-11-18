import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const app=await readFile(new URL('../src/app.ts',import.meta.url),'utf8');
const helper=app.slice(app.indexOf('function suspendExtraCaptureForReconnect(){'),app.indexOf('\nfunction handleExtraCaptureSocketClose('));

test('socket close invokes the real suspension helper, which stops recording and bounds held tracks',async()=>{
 const close=app.slice(app.indexOf('activeSocket.onclose=event=>'),app.indexOf('const receive=async(event:'));
 assert.match(close,/handleExtraCaptureSocketClose\(!!\(socialSession/);assert.match(close,/!joined&&\[1000,1001,1006,1011,1012,1013\]\.includes\(event\?\.code\)&&!signal\.aborted&&generation===session&&!leaving/);
 let suspended=0,stopped=0,callback,delay;
 const context={extraCaptureRecoveryEpoch:0,extraCaptureSuspended:false,extraCaptureSource:{member:'member'},extraCaptureRoom:{wallDeadline:Date.now()+300000,monoDeadline:300000},extraCaptureTimer:undefined,extraMoments:{suspendRecording(){suspended++;return Promise.resolve(true)},stop(){stopped++}},Date,performance:{now:()=>0},clearTimeout(){},setTimeout(fn,ms){callback=fn;delay=ms;return 1},renderPublisher(){}};
 vm.runInNewContext(helper.replaceAll('scope!.','scope.')+'\nsuspendExtraCaptureForReconnect();',context);await Promise.resolve();
 assert.equal(suspended,1);assert.equal(delay,120000);assert.equal(context.extraCaptureSuspended,true);callback();assert.equal(stopped,1);
 // Stop remains accessible for every active capture, including suspended recovery.
 assert.match(app,/const visible=.*\|\|extraMoments\.active;/);
 assert.match(app,/publisher-stop'\)\.classList\.toggle\('hidden',!extraMoments\.active\|\|role!=='viewer'&&!extraCaptureSuspended\)/);
});

test('a second close suspends an already restarted encoder without extending the deadline',async()=>{
 let pauses=0,timers=0,resolveResume,starts=0;const source={member:'m',sourceKey:'s',generation:2},control={};
 const context={extraCaptureRecoveryEpoch:0,extraCaptureResuming:undefined,extraCaptureSuspended:false,extraCaptureSource:source,extraCaptureRoom:{wallDeadline:Date.now()+300000,monoDeadline:300000},extraCaptureTimer:undefined,session:1,publisherControl:control,extraMoments:{suspendRecording(){pauses++;return Promise.resolve(true)},resumeRecording(){starts++;return new Promise(r=>resolveResume=r)},stop(){},wake(){}},Date,performance:{now:()=>0},clearTimeout(){},setTimeout(){timers++;return 1},renderPublisher(){},extraCaptureCurrent:()=>true,additionalCurrent:()=>true,startExtraEnrichment(){throw Error('stale resume must not enrich')},extraStillController:{enable(){}},extraAudioController:{enable(){}}};
 const {transform}=await import('esbuild');const both=app.slice(app.indexOf('function suspendExtraCaptureForReconnect(){'),app.indexOf("const publisherRequestsBox=$('publisher-requests');"));const js=(await transform(both,{loader:'ts'})).code;
 vm.createContext(context);vm.runInContext(js,context);context.suspendExtraCaptureForReconnect();context.resumeExtraCaptureAfterGrant(source);context.resumeExtraCaptureAfterGrant(source);assert.equal(starts,1);context.suspendExtraCaptureForReconnect();assert.equal(pauses,2);assert.equal(timers,1);resolveResume(true);await Promise.resolve();await Promise.resolve();assert.equal(context.extraCaptureSuspended,true);
});


test('joined close then failed same-room retries preserve only the original bounded capture until fresh authority',async()=>{
 const {transform}=await import('esbuild');const both=app.slice(app.indexOf('function suspendExtraCaptureForReconnect(){'),app.indexOf("const publisherRequestsBox=$('publisher-requests');"));const js=(await transform(both,{loader:'ts'})).code;
 let pauses=0,timers=0,stops=0,resumes=0,ready=false;const source={member:'m',sourceKey:'s',generation:2},control={};
 const ctx={extraCaptureRecoveryEpoch:0,extraCaptureResuming:undefined,extraCaptureSuspended:false,extraCaptureSource:source,extraCaptureRoom:{roomId:'r',sourceKey:'k',wallDeadline:Date.now()+300000,monoDeadline:300000},extraCaptureTimer:undefined,session:1,publisherControl:control,extraCaptureCurrent:()=>true,additionalCurrent:()=>ready,extraMoments:{suspendRecording(){pauses++;return Promise.resolve(true)},canRetainCapture:()=>true,resumeRecording(check){resumes++;return Promise.resolve(check())},stop(){stops++;ctx.extraCaptureSuspended=false;ctx.extraCaptureSource=undefined},wake(){}},Date,performance:{now:()=>0},clearTimeout(){},setTimeout(){timers++;return 1},renderPublisher(){},startExtraEnrichment(){},extraStillController:{enable(){}},extraAudioController:{enable(){}}};
 vm.createContext(ctx);vm.runInContext(js,ctx);ctx.handleExtraCaptureSocketClose(true,false);await Promise.resolve();assert.equal(pauses,1);assert.equal(timers,1);
 for(let i=0;i<3;i++)ctx.handleExtraCaptureSocketClose(false,true);assert.equal(stops,0);assert.equal(pauses,1);assert.equal(timers,1);assert.equal(resumes,0);
 ready=true;ctx.resumeExtraCaptureAfterGrant(source);await Promise.resolve();await Promise.resolve();assert.equal(resumes,1);assert.equal(ctx.extraCaptureSuspended,false);
 ctx.handleExtraCaptureSocketClose(true,false);await Promise.resolve();ctx.extraMoments.stop();ctx.handleExtraCaptureSocketClose(false,true);assert.equal(resumes,1);
});
test('failed retries cannot retain expired or foreign room scope',async()=>{
 const {transform}=await import('esbuild');const fn=app.slice(app.indexOf('function handleExtraCaptureSocketClose('),app.indexOf('\nfunction resumeExtraCaptureAfterGrant('));const js=(await transform(fn,{loader:'ts'})).code;
 for(const [valid,retry] of [[false,true],[true,false]]){let stops=0;const ctx={extraCaptureCurrent:()=>valid,extraCaptureSuspended:true,extraCaptureSource:{},extraCaptureRoom:{},extraMoments:{canRetainCapture:()=>true,stop(){stops++}},suspendExtraCaptureForReconnect(){throw Error('unexpected')}};vm.createContext(ctx);vm.runInContext(js,ctx);ctx.handleExtraCaptureSocketClose(false,retry);assert.equal(stops,1)}
});
test('denied room recovery retires held capture without needing an interrupted socket',async()=>{
 const {transform}=await import('esbuild');const fn=app.slice(app.indexOf('function retireDeniedRecovery('),app.indexOf('// Keep already admitted peers'));const js=(await transform(fn,{loader:'ts'})).code;let stops=0;const ctx={roomId:'room',extraCaptureSuspended:true,extraCaptureRoom:{roomId:'room'},extraMoments:{stop(){stops++}},ws:undefined,interruptedRoomSockets:new WeakSet(),activeEngine:()=>undefined};vm.createContext(ctx);vm.runInContext(js,ctx);ctx.retireDeniedRecovery(503,'room');ctx.retireDeniedRecovery(403,'different');assert.equal(stops,0);ctx.retireDeniedRecovery(403,'room');assert.equal(stops,1);
 assert.match(app,/reason instanceof RoomTicketError&&preserved&&generation===session&&!leaving/);
});

test('recovery keeps the old engine until welcome and closes it before replacement teardown',async()=>{
 const {transform}=await import('esbuild');
 const fn=app.slice(app.indexOf('async function withRecoverySocket('),app.indexOf('\nasync function connectRoom('));
 const js=(await transform(fn,{loader:'ts'})).code;
 let resolveWelcome,resolveReplace,replaceStarted=false,oldCloses=0,newCloses=0;
 const previous={},controller=new AbortController(),interruptedRoomSockets=new WeakSet([previous]);
 let suspended=0;
 const oldEngine={close(reason){assert.equal(suspended,1);assert.equal(reason,'reconnect');oldCloses++}},newEngine={close(){newCloses++}};
 let currentEngine=oldEngine;
 class Socket {static OPEN=1;readyState=1;send(){} close(){this.readyState=3}}
 const welcome={dispose(){}};
 const ctx={ws:previous,session:1,controller,interruptedRoomSockets,peersEnabled:true,hasUsablePeer:()=>true,
  CHAT_ROOM_PROFILE:'chat',roomId:'room',sourceKey:'source',role:'viewer',localSocialPlaybackCurrent:()=>true,
  config:{},WebSocket:Socket,signalUrl:()=>'',awaitOpenRecoverySocket:async()=>{},
  awaitRecoveryWelcome:()=>new Promise(resolve=>{resolveWelcome=resolve}),roomAuthentication:()=>'',
  viewer:{suspend(){suspended++}},activeEngine:()=>currentEngine,peers:new Map(),membershipFloor:0,membershipRevisions:new Map(),DOMException,
  RoomTicketError:class extends Error{},retireDeniedRecovery(){throw Error('unexpected denial')}};
 vm.createContext(ctx);vm.runInContext(js,ctx);
 const pending=ctx.withRecoverySocket({roomId:'room',sourceKey:'source',profile:'chat'},'viewer',true,'',async()=>{
  replaceStarted=true;
  currentEngine=newEngine;await new Promise(resolve=>{resolveReplace=resolve});
 });
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(oldCloses,0);assert.equal(suspended,0);assert.equal(replaceStarted,false);
 resolveWelcome(welcome);await new Promise(resolve=>setImmediate(resolve));
 const closesDuringTeardown=oldCloses;
 assert.equal(replaceStarted,true);assert.equal(newCloses,0);
 resolveReplace();await pending;assert.equal(closesDuringTeardown,1,'old engine must close before teardown awaits');assert.equal(newCloses,0);
});

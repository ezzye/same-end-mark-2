import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const app=await readFile(new URL('../src/app.ts',import.meta.url),'utf8');
const helper=app.slice(app.indexOf('function suspendExtraCaptureForReconnect(){'),app.indexOf('\nfunction resumeExtraCaptureAfterGrant('));

test('socket close invokes the real suspension helper, which stops recording and bounds held tracks',async()=>{
 const close=app.slice(app.indexOf('activeSocket.onclose=event=>'),app.indexOf('activeSocket.onmessage=event=>'));
 assert.match(close,/extraMoments\.canRetainCapture\(\)\)suspendExtraCaptureForReconnect\(\)/);
 let suspended=0,stopped=0,callback,delay;
 const context={extraCaptureRecoveryEpoch:0,extraCaptureSuspended:false,extraCaptureSource:{member:'member'},extraCaptureRoom:{wallDeadline:Date.now()+300000,monoDeadline:300000},extraCaptureTimer:undefined,extraMoments:{suspendRecording(){suspended++;return Promise.resolve(true)},stop(){stopped++}},Date,performance:{now:()=>0},clearTimeout(){},setTimeout(fn,ms){callback=fn;delay=ms;return 1},renderPublisher(){}};
 vm.runInNewContext(helper.replaceAll('scope!.','scope.')+'\nsuspendExtraCaptureForReconnect();',context);await Promise.resolve();
 assert.equal(suspended,1);assert.equal(delay,120000);assert.equal(context.extraCaptureSuspended,true);callback();assert.equal(stopped,1);
 assert.match(app,/const visible=.*extraCaptureSuspended&&extraMoments\.active/);
 assert.match(app,/publisher-stop'\)\.classList\.toggle\('hidden',!extraMoments\.active\|\|role!=='viewer'&&!extraCaptureSuspended\)/);
});

test('a second close suspends an already restarted encoder without extending the deadline',async()=>{
 let pauses=0,timers=0,resolveResume,starts=0;const source={member:'m',sourceKey:'s',generation:2},control={};
 const context={extraCaptureRecoveryEpoch:0,extraCaptureResuming:undefined,extraCaptureSuspended:false,extraCaptureSource:source,extraCaptureRoom:{wallDeadline:Date.now()+300000,monoDeadline:300000},extraCaptureTimer:undefined,session:1,publisherControl:control,extraMoments:{suspendRecording(){pauses++;return Promise.resolve(true)},resumeRecording(){starts++;return new Promise(r=>resolveResume=r)},stop(){},wake(){}},Date,performance:{now:()=>0},clearTimeout(){},setTimeout(){timers++;return 1},renderPublisher(){},extraCaptureCurrent:()=>true,additionalCurrent:()=>true,startExtraEnrichment(){throw Error('stale resume must not enrich')},extraStillController:{enable(){}},extraAudioController:{enable(){}}};
 const {transform}=await import('esbuild');const both=app.slice(app.indexOf('function suspendExtraCaptureForReconnect(){'),app.indexOf("const publisherRequestsBox=$('publisher-requests');"));const js=(await transform(both,{loader:'ts'})).code;
 vm.createContext(context);vm.runInContext(js,context);context.suspendExtraCaptureForReconnect();context.resumeExtraCaptureAfterGrant(source);context.resumeExtraCaptureAfterGrant(source);assert.equal(starts,1);context.suspendExtraCaptureForReconnect();assert.equal(pauses,2);assert.equal(timers,1);resolveResume(true);await Promise.resolve();await Promise.resolve();assert.equal(context.extraCaptureSuspended,true);
});

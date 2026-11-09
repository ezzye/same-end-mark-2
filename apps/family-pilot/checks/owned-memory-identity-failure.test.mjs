import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeNativeFailure,collectMemory} from './owned-process-memory.mjs';

test('identity details are bounded and malformed stderr cannot become proof',()=>{
 for(const [fault,returned,errno] of [['proc-pidinfo',0,3],['proc-pidinfo',16,0],['uid',128,0],['zombie',128,0],['start',128,0],['pid',128,0],['status',128,0]]){
  const out=normalizeNativeFailure({code:3,stderr:`memory-sample set=A pid=42 phase=identity-before return=${returned} errno=${errno} fault=${fault}\n`});
  assert.deepEqual(out.nativeFailure,{set:'A',pid:42,phase:'identity-before',identity:{returned,errno,fault}});assert.equal(out.childExit.code,3);
 }
 for(const stderr of ['memory-sample set=A pid=42 phase=identity-before return=0 errno=3 fault=proc-pidinfo\nextra','memory-sample set=A pid=42 phase=identity-before return=0 errno=-1 fault=proc-pidinfo','random'])assert.equal(normalizeNativeFailure({stderr}).nativeFailure,null);
 const usage=normalizeNativeFailure({code:3,stderr:'memory-sample set=B pid=42 phase=usage return=0 errno=0 fault=none\n'});assert.equal(usage.nativeFailure.identity,null);
 const timeout=normalizeNativeFailure({code:'ETIMEDOUT',signal:'SIGTERM',killed:true});assert.equal(timeout.nativeFailure,null);assert.deepEqual(timeout.childExit,{code:null,signal:'SIGTERM',killed:true});
});

test('native failure retains matched census identity but cannot become available',async()=>{
 const root={pid:42,ppid:10,uid:process.getuid(),status:2,startSec:100,startUsec:4};
 const owned={audit:{snapshots:[],observed:[root]},async checkpoint(label){this.audit.snapshots.push({label,pids:[42]})}};
 const error=Error('native memory collector failed');error.nativeFailure={set:'A',pid:42,phase:'identity-before',identity:{returned:0,errno:3,fault:'proc-pidinfo'}};error.childExit={code:3,signal:null,killed:false};
 const result=await collectMemory(owned,{sampleNative:async()=>{throw error}});assert.equal(result.available,false);assert.equal(result.identityComplete,false);assert.equal(result.nativeFailure.pid,42);assert.deepEqual(result.censusIdentity,{pid:42,uid:process.getuid(),startSec:100,startUsec:4,ppid:10});
 const reused={audit:{snapshots:[],observed:[{...root}]},async checkpoint(label){this.audit.snapshots.push({label,pids:[42]})}};
 const bad=await collectMemory(reused,{sampleNative:async()=>{reused.audit.observed[0].startSec=101;return {}}});assert.equal(bad.available,false);assert.equal(bad.reason,'census identity changed during sample');
});

test('native identity failure survives the census and bounded final anomaly without leaking input',async()=>{
 const {memoryAnomalyEvidence,pairedMemoryFailure}=await import('./audio-now-memory-diagnostics.mjs');
 const root={pid:42,ppid:10,uid:process.getuid(),status:2,startSec:100,startUsec:4};
 const owned={audit:{snapshots:[],observed:[root]},async checkpoint(label){this.audit.snapshots.push({label,pids:[42]})}};
 for(const [returned,errno,fault] of [[0,3,'proc-pidinfo'],[16,0,'proc-pidinfo'],[128,0,'uid'],[128,0,'zombie'],[128,0,'start'],[128,0,'pid']]){
  const parsed=normalizeNativeFailure({code:3,stderr:`memory-sample set=A pid=42 phase=identity-before return=${returned} errno=${errno} fault=${fault}\n`,command:'secret-command',env:{TOKEN:'secret'}});
  const error=Object.assign(Error(parsed.reason),parsed);const sample=await collectMemory(owned,{sampleNative:async()=>{throw error}});
  const final=memoryAnomalyEvidence(sample,{uid:process.getuid()});
  assert.equal(final.available,false);assert.ok(pairedMemoryFailure(sample));
  assert.deepEqual(final.nativeFailure.identity,{returned,errno,fault});assert.equal(final.censusIdentity.pid,42);assert.deepEqual(final.childExit,{code:3,signal:null,killed:false});
  assert.doesNotMatch(JSON.stringify(final),/secret|TOKEN|command/);
 }
 const mismatch=memoryAnomalyEvidence({nativeFailure:{set:'A',pid:43,phase:'identity-before',identity:{returned:0,errno:3,fault:'proc-pidinfo'}},censusIdentity:root});assert.equal(mismatch.censusIdentity,null);
 const usage=memoryAnomalyEvidence({nativeFailure:{set:'B',pid:42,phase:'usage',identity:{returned:128,errno:3,fault:'uid'}}});assert.equal(usage.nativeFailure.identity,null);
 const bad=memoryAnomalyEvidence({nativeFailure:{set:'A',pid:42,phase:'identity-before',identity:{returned:Number.MAX_SAFE_INTEGER,errno:65536,fault:'secret'}},childExit:{code:999,signal:'secret',killed:'yes'}});assert.equal(bad.nativeFailure.identity,null);assert.deepEqual(bad.childExit,{code:null,signal:null,killed:null});assert.doesNotMatch(JSON.stringify(bad),/secret/);
 for(const stderr of ['memory-sample set=A pid=42 phase=identity-before return=99999999999 errno=0 fault=pid','memory-sample set=A pid=42 phase=identity-before return=0 errno=0 fault=uid\nsecret','memory-sample set=A pid=2147483648 phase=identity-before return=0 errno=0 fault=pid'])assert.equal(normalizeNativeFailure({stderr}).nativeFailure,null);
});

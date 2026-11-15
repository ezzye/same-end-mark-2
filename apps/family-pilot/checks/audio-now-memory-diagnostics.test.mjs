import test from 'node:test';
import assert from 'node:assert/strict';
import {memoryAnomalyEvidence,MAX_DIAGNOSTIC_ROWS,MAX_DIAGNOSTIC_BYTES} from './audio-now-memory-diagnostics.mjs';
import {createRuntimeCensus} from './owned-runtime-census.mjs';
import {unavailableCombinedSample} from './owned-process-memory.mjs';
test('census zombie rejection survives sidecar sanitization',()=>{const combinedFailure={phase:'census-identity',pid:42,errno:0,detail:'census',returned:5,fault:'zombie'};const evidence=memoryAnomalyEvidence({available:false,combinedFailure},{stage:'runtime',uid:501});assert.deepEqual(evidence.combinedFailure,combinedFailure)});
const uid=501;
const row={pid:42,uid,startSec:10,startUsec:20,ledgerChargeBytes:100,rssBytes:200,lifetimePeakLedgerBytes:100,userCpuMachTicks:5,systemCpuMachTicks:6};
const sample={available:true,identityComplete:true,ledgerMetricComplete:true,lifetimePeaksComplete:false,sampleStartMonotonicMs:10.2,sampleEndMonotonicMs:11.4,rows:[row]};
test('a poisoned census survives serialization in driver samples and the first anomaly',async()=>{
 const census=createRuntimeCensus({read:async()=>{throw Object.assign(Error('private-token'),{signal:'SIGTERM',killed:true,stderr:'private-token'})},commit:()=>assert.fail(),onError:()=>{}});
 assert.equal(census.periodic(),true);
 const failed=await census.exclusive(()=>assert.fail('poisoned work must not run')).catch(unavailableCombinedSample);
 const stage='observe-constrained-trial',reason='paired owned process identity or memory telemetry unavailable';
 const resources={samples:[{stage,available:failed.available,rawPair:memoryAnomalyEvidence(failed,{stage,reason:'paired observation',uid})}],stop:{stage,reason},firstAnomaly:memoryAnomalyEvidence(failed,{stage,reason,uid})};
 const encoded=JSON.stringify({resources}),saved=JSON.parse(encoded).resources;
 for(const evidence of [saved.samples[0].rawPair,saved.firstAnomaly]){
  assert.equal(evidence.available,false);assert.equal(evidence.failureDetail.phase,'periodic-read');assert.equal(evidence.failureDetail.signal,'SIGTERM');assert.equal(evidence.failureDetail.killed,true);assert.equal(evidence.failureDetail.errno,null);assert.equal(evidence.failureDetail.helperPid,null);assert.equal(evidence.ledgerChargeSumBytes,null);
 }
 assert.deepEqual(saved.stop,{stage,reason});assert(!encoded.includes('private-token'));assert(Buffer.byteLength(encoded)<2*MAX_DIAGNOSTIC_BYTES);await census.close();
});
test('retains current ledger and identifies peak failure branches without changing the values',()=>{
 for(const [peak,classification] of [[0,'peak_zero'],[99,'peak_below_current'],[100,'other'],[101,'other']]){
  const r=memoryAnomalyEvidence({...sample,reason:'native reason',rows:[{...row,lifetimePeakLedgerBytes:peak}]},{uid,stage:'test',reason:'guard'});
  assert.equal(r.rows[0].peakClassification,classification);assert.equal(r.rows[0].ledgerChargeBytes,100);assert.equal(r.rows[0].lifetimePeakLedgerBytes,peak);assert.equal(r.rows[0].identityMatchesCurrentUid,true);assert.equal(r.nativeReason,'native reason');assert.equal(r.sampleStartMonotonicMs,10.2);assert.equal(r.sampleEndMonotonicMs,11.4);assert.equal(r.ledgerMetricComplete,true);assert.equal(r.lifetimePeaksComplete,false);
 }
});
test('unknown and malformed fields stay null, and never invent a peak comparison',()=>{
 const d=memoryAnomalyEvidence({...sample,rows:[{...row,uid:undefined,ledgerChargeBytes:undefined,lifetimePeakLedgerBytes:9},{...row,ledgerChargeBytes:0,lifetimePeakLedgerBytes:NaN},null]},{uid});
 assert.equal(d.rows[0].ledgerChargeBytes,null);assert.equal(d.rows[0].identityMatchesCurrentUid,null);assert.equal(d.rows[0].peakClassification,'unknown');assert.equal(d.rows[1].ledgerChargeBytes,0);assert.equal(d.rows[1].lifetimePeakLedgerBytes,null);assert.equal(d.rows[1].peakClassification,'unknown');assert.equal(d.rows[2].pid,null);
 const missing=memoryAnomalyEvidence(null);assert.equal(missing.rows,null);assert.equal(missing.rowsTruncated,null);assert.equal(missing.rowCount,null);assert.equal(missing.available,null);assert.equal(missing.nativeReason,null);
});
test('bounded rows prioritise peak anomalies and snapshot bytes are capped',()=>{
 const rows=Array.from({length:MAX_DIAGNOSTIC_ROWS+9},(_,i)=>({...row,pid:i+1}));rows.at(-1).lifetimePeakLedgerBytes=0;
 const d=memoryAnomalyEvidence({...sample,rows,reason:'x'.repeat(10000)},{uid,stage:'s'.repeat(10000),reason:'r'.repeat(10000)});
 assert.equal(d.rowCount,rows.length);assert.equal(d.rowsTruncated,true);assert.equal(d.rows.length,MAX_DIAGNOSTIC_ROWS);assert.equal(d.rows[0].pid,rows.length);assert.equal(d.rows[0].peakClassification,'peak_zero');assert.ok(Buffer.byteLength(JSON.stringify(d))<=MAX_DIAGNOSTIC_BYTES);assert.equal(d.nativeReason.length,240);
 const exact=memoryAnomalyEvidence({...sample,rows:rows.slice(0,MAX_DIAGNOSTIC_ROWS)},{uid});assert.equal(exact.rowsTruncated,false);
});

test('paired guard enforces both complete sums and both system readings',async()=>{
 const {pairedMemoryFailure}=await import('./audio-now-memory-diagnostics.mjs');
 const system={available:true,pressureLevel:1,normalLevel:1,warningLevel:2,criticalLevel:4,swapUsedBytes:0};
 const options={ledgerMaxBytes:300,swapGrowthMaxBytes:100,preflight:system};
 const v={schema:2,available:true,identityComplete:true,ledgerMetricComplete:true,laterLedgerMetricComplete:true,pairedPeakComplete:true,ledgerChargeSumBytes:300,laterLedgerChargeSumBytes:300,rssSumBytes:1,laterRssSumBytes:2,systemMemory:system,laterSystemMemory:system};
 assert.equal(pairedMemoryFailure(v,options),null);
 for(const bad of [{...v,ledgerChargeSumBytes:301},{...v,laterLedgerChargeSumBytes:301},{...v,pairedPeakComplete:false},{...v,laterLedgerMetricComplete:false},{...v,schema:1},{...v,laterLedgerChargeSumBytes:undefined},{...v,systemMemory:{...system,pressureLevel:2}},{...v,laterSystemMemory:{...system,pressureLevel:2}},{...v,systemMemory:{...system,swapUsedBytes:101}},{...v,laterSystemMemory:{...system,swapUsedBytes:101}},{...v,laterSystemMemory:{available:false}}])assert.notEqual(pairedMemoryFailure(bad,options),null);
});
test('later peak failure beyond the row cap is retained with its matching first row',()=>{
 const rows=Array.from({length:MAX_DIAGNOSTIC_ROWS+5},(_,i)=>({...row,pid:i+1,ledgerChargeBytes:100,lifetimePeakLedgerBytes:100}));
 const later=rows.map(r=>({...r}));later.at(-1).lifetimePeakLedgerBytes=99;
 const d=memoryAnomalyEvidence({...sample,rows,laterRows:later},{uid});assert.equal(d.rows[0].pid,rows.length);assert.equal(d.laterRows[0].pid,rows.length);assert.equal(d.laterRows[0].lifetimePeakLedgerBytes,99);assert.equal(d.rowsTruncated,true);assert.equal(d.laterRowsTruncated,true);assert.ok(Buffer.byteLength(JSON.stringify(d))<=MAX_DIAGNOSTIC_BYTES);
});

test('incomplete evidence fails and paired failures outrank many first-only anomalies',async()=>{
 const {pairedEvidenceComplete}=await import('./audio-now-memory-diagnostics.mjs');
 const rows=Array.from({length:MAX_DIAGNOSTIC_ROWS+2},(_,i)=>({...row,pid:i+1,ledgerChargeBytes:100,lifetimePeakLedgerBytes:99}));const later=rows.map(r=>({...r,lifetimePeakLedgerBytes:100}));later.at(-1).lifetimePeakLedgerBytes=99;
 const d=memoryAnomalyEvidence({...sample,rows,laterRows:later},{uid});assert.equal(d.rows[0].pid,rows.length);assert.equal(pairedEvidenceComplete(d),false);assert.ok(Buffer.byteLength(JSON.stringify({resources:{samples:[{rawPair:d}]}},null,2))<=MAX_DIAGNOSTIC_BYTES);
 const complete=memoryAnomalyEvidence({...sample,rows:rows.slice(0,3),laterRows:later.slice(0,3)},{uid});assert.equal(pairedEvidenceComplete(complete),true);assert.equal(pairedEvidenceComplete({...complete,laterRows:null}),false);
});

test('preflight A establishes swap baseline and both preflight readings must pass',async()=>{
 const {systemMemoryFailure}=await import('./audio-now-memory-diagnostics.mjs');
 const a={available:true,pressureLevel:1,normalLevel:1,warningLevel:2,criticalLevel:4,swapUsedBytes:20};
 const check=x=>systemMemoryFailure(x,{baseline:a,swapGrowthMaxBytes:100});
 assert.equal(check(a),null);assert.equal(check({...a,swapUsedBytes:120}),null);assert.notEqual(check({...a,swapUsedBytes:121}),null);assert.notEqual(check({...a,pressureLevel:2}),null);assert.notEqual(check(null),null);
});


test('combined failures survive actual bounded report construction',()=>{
 const failure={phase:'measure-a',pid:123,errno:3,detail:'identity-before',returned:0,fault:'proc-pidinfo'};
 const evidence=memoryAnomalyEvidence({measurementProcedure:'combined-native/1',available:false,identityComplete:false,combinedFailure:failure,childExit:{code:3,signal:null,killed:false}},{stage:'runtime',uid:501});
 const saved=JSON.parse(JSON.stringify({resources:{firstAnomaly:evidence}}));assert.deepEqual(saved.resources.firstAnomaly.combinedFailure,failure);assert.equal(saved.resources.firstAnomaly.childExit.code,3);assert.equal(saved.resources.firstAnomaly.measurementProcedure,'combined-native/1');
});
test('only bounded exact known-exit evidence survives sample diagnostics',()=>{
 const reacquisition={kind:'known-owned-exit',identity:{pid:42,uid:501,startSec:10,startUsec:20,ppid:1},nativeFailure:{phase:'measure-a',pid:42,errno:3,detail:'identity-before',returned:0,fault:'proc-pidinfo'},childExit:{code:3,signal:null,killed:false},helperPid:43,observedAtMs:123,attemptStartMonotonicMs:10};
 const x=memoryAnomalyEvidence({...sample,reacquisition},{stage:'runtime',reason:'test',uid});assert.deepEqual(x.reacquisition,reacquisition);
 for(const bad of [{...reacquisition,kind:'private/path'},{...reacquisition,nativeFailure:{...reacquisition.nativeFailure,errno:1}},{...reacquisition,identity:{...reacquisition.identity,startUsec:1000000}}])assert.equal(memoryAnomalyEvidence({...sample,reacquisition:bad},{stage:'runtime',reason:'test',uid}).reacquisition,null);
});

test('version two combined observation is preserved without changing legacy support',()=>{
 const v=memoryAnomalyEvidence({...sample,measurementProcedure:'combined-native/2'},{stage:'runtime',reason:'test',uid});assert.equal(v.measurementProcedure,'combined-native/2');
});

test('ineligible combined failure retains bounded original census identity',()=>{
 const combinedFailure={phase:'measure-a',pid:42,errno:1,detail:'identity-before',returned:0,fault:'proc-pidinfo'};
 const censusIdentity={pid:42,uid:501,startSec:10,startUsec:20,ppid:1};
 const evidence=memoryAnomalyEvidence({measurementProcedure:'combined-native/2',available:false,combinedFailure,censusIdentity},{stage:'runtime',reason:'test',uid});
 assert.deepEqual(evidence.combinedCensusIdentity,censusIdentity);assert.equal(evidence.reacquisition,null);
});

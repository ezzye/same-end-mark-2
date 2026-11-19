import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createOwnedMemorySampler,collectMemory,parseSystemMemory} from './owned-process-memory.mjs';
import {validateEnvelope} from './owned-combined-validation.mjs';
import {validateNativeSnapshot,reconcileNative} from './owned-process-native-state.mjs';

const dir=dirname(fileURLToPath(import.meta.url));
const paired=(a,b=a)=>({schema:2,setA:{processes:a,startMonotonicMs:1,endMonotonicMs:2},setB:{processes:b,startMonotonicMs:3,endMonotonicMs:4}});
function ownedFor(row, mutate=()=>{}){
 const owned={audit:{snapshots:[],observed:[{...row,status:2}]},async checkpoint(label){this.audit.snapshots.push({label,pids:[row.pid]});mutate(this,label)}};return owned;
}
test('owned child accounting, missing process and invalid native inputs',{
 skip:process.platform==='darwin'?false:'native Mach process accounting requires macOS',
},async()=>{
 const temp=await mkdtemp(join(tmpdir(),'memory-test-'));const binary=join(temp,'test-helper');let child,sampler;
 try{
  execFileSync('/usr/bin/clang',['-std=c11','-Wall','-Wextra','-Werror','-O2','-o',binary,join(dir,'owned-process-memory.c')]);
  child=spawn(process.execPath,['-e',"process.on('message',()=>process.exit(0));if(process.send)process.send('ready')"],{stdio:['ignore','ignore','ignore','ipc']});
  await new Promise((resolve,reject)=>{child.once('message',resolve);child.once('error',reject)});
  const pid=child.pid;
  const row=JSON.parse(execFileSync(binary,[String(pid)],{encoding:'utf8'})).setA.processes[0];
  sampler=await createOwnedMemorySampler();const os=await sampler.system();assert.equal(os.available,true,os.reason);assert.ok([os.normalLevel,os.warningLevel,os.criticalLevel].includes(os.pressureLevel));assert.ok(Number.isSafeInteger(os.swapUsedBytes));const p=sampler.provenance();assert.match(p.sourceHash,/^[a-f0-9]{64}$/);assert.match(p.binaryHash,/^[a-f0-9]{64}$/);
  const combinedOwner={combinedResourceSample:async read=>{const start=performance.now(),e=await read([pid]),root=e.before.records.find(x=>x.pid===pid);if(!root)throw Error('root missing');const result=validateEnvelope(e,{known:new Map([[pid,{...root,zombie:false,updaterTainted:false}]]),rootPid:pid,uid:process.getuid(),exists:()=>true,validateNativeSnapshot,reconcileNative,parseSystemMemory});return {...result.value,sampleStartMonotonicMs:start,sampleEndMonotonicMs:performance.now()}}};
  const value=await sampler.sample(combinedOwner);assert.equal(value.available,true);assert.equal(value.identityComplete,true);assert.equal(value.systemMemory.available,true);assert.ok(value.rows.some(x=>x.pid===pid));assert.equal(value.ledgerChargeSumBytes,value.rows.reduce((sum,x)=>sum+x.ledgerChargeBytes,0));assert.equal(value.rssSumBytes,value.rows.reduce((sum,x)=>sum+x.rssBytes,0));assert.ok(value.rssSumBytes>0);assert.equal(value.ledgerMetricComplete,true);assert.equal(value.lifetimePeaksComplete,true);assert.equal(value.pairedPeakComplete,true);assert.equal(value.laterLedgerChargeSumBytes,value.laterRows[0].ledgerChargeBytes);assert.equal(value.schema,2);assert.equal(value.atomic,false);assert.ok(value.sampleEndMonotonicMs>=value.sampleStartMonotonicMs);
  for(const args of [[String(pid),String(pid)],['0'],['-1'],['1x'],['+1'],[' 1']])assert.throws(()=>execFileSync(binary,args,{stdio:'ignore'}));
  const ended=new Promise(resolve=>child.once('exit',resolve));child.send('exit');await ended;
  assert.throws(()=>execFileSync(binary,[String(pid)],{stdio:'ignore'}));
  const missing=await sampler.sample(combinedOwner);assert.equal(missing.available,false);assert.equal(missing.identityComplete,false);
  let release;const gate=new Promise(resolve=>{release=resolve});const delayed={combinedResourceSample:async()=>{await gate;throw Error('fixture ended')}};
  const inflight=sampler.sample(delayed);const osInflight=sampler.system();const close1=sampler.close(),close2=sampler.close();assert.equal(close1,close2);let closed=false;close1.then(()=>{closed=true});await new Promise(resolve=>setImmediate(resolve));assert.equal(closed,false);release();await inflight;assert.equal((await osInflight).available,true);await Promise.all([close1,close2,sampler.close()]);assert.equal((await sampler.sample(delayed)).available,false);assert.equal((await sampler.system()).available,false);sampler=null;
 }finally{if(child?.connected)child.send('exit');if(sampler)await sampler.close();await rm(temp,{recursive:true,force:true})}
});
test('fails closed on identity change, duplicate or missing rows',async()=>{
 const row={pid:process.pid,uid:process.getuid(),startSec:1,startUsec:1,ledgerChargeBytes:20,rssBytes:30,userCpuMachTicks:1,systemCpuMachTicks:2,lifetimePeakLedgerBytes:40};
 for(const [o,fn] of [
  [ownedFor(row, (obj,label)=>{if(label.endsWith('-after'))obj.audit.observed[0].startSec++}),async()=>paired([row])],
  [ownedFor(row),async()=>paired([])],
  [ownedFor(row),async()=>paired([row,row])],
  [ownedFor(row),async()=>paired([{...row,uid:row.uid+1}])],
  [ownedFor(row,(obj,label)=>{obj.audit.snapshots.at(-1).pids.push(row.pid)}),async()=>paired([row])],
 ]) {const value=await collectMemory(o,{sampleNative:fn});assert.equal(value.available,false);assert.equal(value.identityComplete,false);assert.equal(value.ledgerChargeSumBytes,undefined)}
});

test('zero and inconsistent metrics are retained but marked incomplete',async()=>{
 const row={pid:process.pid,uid:process.getuid(),startSec:1,startUsec:1,ledgerChargeBytes:10,rssBytes:30,userCpuMachTicks:1,systemCpuMachTicks:2,lifetimePeakLedgerBytes:15};
 for(const [patch,ledger,peak] of [[{ledgerChargeBytes:0},false,true],[{lifetimePeakLedgerBytes:0},true,false],[{lifetimePeakLedgerBytes:9},true,false]]){
  const measured={...row,...patch};const value=await collectMemory(ownedFor(row),{sampleNative:async()=>paired([measured])});
  assert.equal(value.available,true);assert.equal(value.identityComplete,true);assert.equal(value.systemMemory.available,false);assert.equal(value.ledgerMetricComplete,ledger);assert.equal(value.lifetimePeaksComplete,peak);assert.equal(value.rows[0].ledgerChargeBytes,measured.ledgerChargeBytes);assert.equal(value.rows[0].lifetimePeakLedgerBytes,measured.lifetimePeakLedgerBytes);assert.equal(value.atomic,false);assert.ok(value.sampleEndMonotonicMs>=value.sampleStartMonotonicMs);
 }
});

test('system parser fails closed for missing, unknown and failed readings',()=>{
 const good={pressureValid:true,swapValid:true,pressureLevel:1,normalLevel:1,warningLevel:2,criticalLevel:4,swapUsedBytes:0};
 assert.deepEqual(parseSystemMemory(good),{available:true,pressureLevel:1,normalLevel:1,warningLevel:2,criticalLevel:4,swapUsedBytes:0});
 for(const bad of [null,{}, {...good,pressureValid:false}, {...good,swapValid:false}, {...good,pressureLevel:3}, {...good,pressureLevel:NaN}, {...good,swapUsedBytes:Infinity}, {...good,swapUsedBytes:-1}, {...good,criticalLevel:8}, {...good,swapUsedBytes:null}])assert.equal(parseSystemMemory(bad).available,false);
});

test('paired comparison retains burst and rejects persistent or zero peaks',async()=>{
 const row={pid:process.pid,uid:process.getuid(),startSec:1,startUsec:1,ledgerChargeBytes:100,rssBytes:30,userCpuMachTicks:1,systemCpuMachTicks:2,lifetimePeakLedgerBytes:90};
 for(const [a,b,complete] of [[row,{...row,ledgerChargeBytes:200,lifetimePeakLedgerBytes:100},true],[row,{...row,lifetimePeakLedgerBytes:99},false],[{...row,lifetimePeakLedgerBytes:0},{...row,lifetimePeakLedgerBytes:100},false],[row,{...row,lifetimePeakLedgerBytes:0},false]]){
  const value=await collectMemory(ownedFor(row),{sampleNative:async()=>paired([a],[b])});assert.equal(value.available,true);assert.equal(value.pairedPeakComplete,complete);assert.equal(value.rows[0].ledgerChargeBytes,a.ledgerChargeBytes);assert.equal(value.laterRows[0].ledgerChargeBytes,b.ledgerChargeBytes);
 }
});
test('paired schema rejects changed identities, missing values, overflow, bad times and retries',async()=>{
 const r={pid:process.pid,uid:process.getuid(),startSec:1,startUsec:1,ledgerChargeBytes:100,rssBytes:30,userCpuMachTicks:1,systemCpuMachTicks:2,lifetimePeakLedgerBytes:100};
 for(const bad of [paired([r],[{...r,pid:r.pid+1}]),paired([r],[{...r,uid:r.uid+1}]),paired([r],[{...r,startSec:2}]),paired([r],[]),paired([r],[{...r,ledgerChargeBytes:undefined}]),paired([r],[{...r,lifetimePeakLedgerBytes:undefined}]),paired([r],[{...r,ledgerChargeBytes:Number.MAX_SAFE_INTEGER+1}]),{schema:1,processes:[r]},{...paired([r]),setB:{...paired([r]).setB,startMonotonicMs:0}}]){
  let calls=0;const value=await collectMemory(ownedFor(r),{sampleNative:async()=>{calls++;return bad}});assert.equal(value.available,false);assert.equal(calls,1);
 }
 let calls=0;const timed=await collectMemory(ownedFor(r),{sampleNative:async()=>{calls++;throw Error('timeout')}});assert.equal(timed.available,false);assert.equal(calls,1);assert.match(timed.reason,/timeout/);
 const other={...r,pid:r.pid+1,ledgerChargeBytes:Number.MAX_SAFE_INTEGER};const owner=ownedFor(r);owner.audit.observed.push({...other,status:2});owner.checkpoint=async function(label){this.audit.snapshots.push({label,pids:[r.pid,other.pid]})};const overflow=await collectMemory(owner,{sampleNative:async()=>paired([r,other])});assert.equal(overflow.available,false);assert.match(overflow.reason,/sum exceeds/);
});

test('changed census preserves validated pair and cannot hide native data errors',async()=>{
 const {memoryAnomalyEvidence,changedCensusFailure}=await import('./audio-now-memory-diagnostics.mjs');
 const r={pid:process.pid,uid:process.getuid(),startSec:1,startUsec:1,ledgerChargeBytes:100,rssBytes:30,userCpuMachTicks:1,systemCpuMachTicks:2,lifetimePeakLedgerBytes:100};
 const other={...r,pid:r.pid+1};const system={pressureValid:true,swapValid:true,pressureLevel:1,normalLevel:1,warningLevel:2,criticalLevel:4,swapUsedBytes:0};
 function owner(){const o=ownedFor(r);o.audit.observed.push({...other,status:2});o.checkpoint=async function(label){this.audit.snapshots.push({label,pids:label.endsWith('-after')?[r.pid,other.pid]:[r.pid]})};return o}
 const opts={ledgerMaxBytes:300,swapGrowthMaxBytes:100,preflight:{swapUsedBytes:0}};
 for(const [patch,expected] of [[{},null],[{laterPeak:99},'peak'],[{current:301},'3 GiB'],[{pressure:2},'pressure']]){
  const a={...r,ledgerChargeBytes:patch.current??100},b={...r,lifetimePeakLedgerBytes:patch.laterPeak??301};const data=paired([a],[b]);data.setA.systemMemory={...system,pressureLevel:patch.pressure??1};data.setB.systemMemory=system;
  const value=await collectMemory(owner(),{sampleNative:async()=>data});assert.equal(value.available,false);assert.equal(value.reason,'census changed during sample');assert.equal(value.rows[0].pid,r.pid);const snapshot=memoryAnomalyEvidence(value,{uid:r.uid});assert.equal(snapshot.systemMemory.pressureLevel,patch.pressure??1);assert.equal(snapshot.laterSystemMemory.swapUsedBytes,0);const reason=changedCensusFailure(value,snapshot,opts);if(expected===null)assert.equal(reason,null);else assert.match(reason,new RegExp(expected));
 }
 const broken=paired([r],[{...r,ledgerChargeBytes:undefined}]);const invalid=await collectMemory(owner(),{sampleNative:async()=>broken});assert.equal(invalid.available,false);assert.notEqual(invalid.reason,'census changed during sample');
});

test('system-only census comparison rejects changed membership and reused identities',async()=>{
 const {requireMatchingSystemCensuses}=await import('./owned-process-memory.mjs');const row={pid:1,ppid:0,uid:501,status:2,startSec:2,startUsec:0,role:'other'};const snap=records=>({schema:1,recordSize:648,records});
 const valid={before:snap([row]),after:snap([{...row}])};assert.doesNotThrow(()=>requireMatchingSystemCensuses(valid));
 for(const after of [snap([]),snap([{...row,startSec:3}]),snap([{...row,uid:502}]),snap([row,{...row,pid:2}]),snap([row,row])])assert.throws(()=>requireMatchingSystemCensuses({...valid,after}));
});

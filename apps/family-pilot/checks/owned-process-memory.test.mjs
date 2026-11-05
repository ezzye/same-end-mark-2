import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createOwnedMemorySampler,collectMemory,parseSystemMemory} from './owned-process-memory.mjs';

const dir=dirname(fileURLToPath(import.meta.url));
function ownedFor(row, mutate=()=>{}){
 const owned={audit:{snapshots:[],observed:[{...row,status:2}]},async checkpoint(label){this.audit.snapshots.push({label,pids:[row.pid]});mutate(this,label)}};return owned;
}
test('owned child accounting, missing process and invalid native inputs',async()=>{
 const temp=await mkdtemp(join(tmpdir(),'memory-test-'));const binary=join(temp,'test-helper');let child,sampler;
 try{
  execFileSync('/usr/bin/clang',['-std=c11','-Wall','-Wextra','-Werror','-O2','-o',binary,join(dir,'owned-process-memory.c')]);
  child=spawn(process.execPath,['-e',"process.on('message',()=>process.exit(0));if(process.send)process.send('ready')"],{stdio:['ignore','ignore','ignore','ipc']});
  await new Promise((resolve,reject)=>{child.once('message',resolve);child.once('error',reject)});
  const pid=child.pid;
  const row=JSON.parse(execFileSync(binary,[String(pid)],{encoding:'utf8'})).processes[0];
  sampler=await createOwnedMemorySampler();const os=await sampler.system();assert.equal(os.available,true,os.reason);assert.ok([os.normalLevel,os.warningLevel,os.criticalLevel].includes(os.pressureLevel));assert.ok(Number.isSafeInteger(os.swapUsedBytes));const p=sampler.provenance();assert.match(p.sourceHash,/^[a-f0-9]{64}$/);assert.match(p.binaryHash,/^[a-f0-9]{64}$/);
  const value=await sampler.sample(ownedFor(row));assert.equal(value.available,true);assert.equal(value.identityComplete,true);assert.equal(value.systemMemory.available,true);assert.equal(value.rows.length,1);assert.equal(value.rows[0].pid,pid);assert.equal(value.ledgerChargeSumBytes,value.rows[0].ledgerChargeBytes);assert.equal(value.rssSumBytes,value.rows[0].rssBytes);assert.ok(value.rssSumBytes>0);assert.equal(value.ledgerMetricComplete,true);assert.equal(value.lifetimePeaksComplete,true);assert.equal(value.atomic,false);assert.ok(value.sampleEndMonotonicMs>=value.sampleStartMonotonicMs);
  for(const args of [[String(pid),String(pid)],['0'],['-1'],['1x'],['+1'],[' 1']])assert.throws(()=>execFileSync(binary,args,{stdio:'ignore'}));
  const ended=new Promise(resolve=>child.once('exit',resolve));child.send('exit');await ended;
  assert.throws(()=>execFileSync(binary,[String(pid)],{stdio:'ignore'}));
  const missing=await sampler.sample(ownedFor(row));assert.equal(missing.available,false);assert.equal(missing.identityComplete,false);
  let release;const gate=new Promise(resolve=>{release=resolve});const delayed=ownedFor(row);delayed.checkpoint=async()=>{await gate};
  const inflight=sampler.sample(delayed);const osInflight=sampler.system();const close1=sampler.close(),close2=sampler.close();assert.equal(close1,close2);let closed=false;close1.then(()=>{closed=true});await new Promise(resolve=>setImmediate(resolve));assert.equal(closed,false);release();await inflight;assert.equal((await osInflight).available,true);await Promise.all([close1,close2,sampler.close()]);assert.equal((await sampler.sample(delayed)).available,false);assert.equal((await sampler.system()).available,false);sampler=null;
 }finally{if(child?.connected)child.send('exit');if(sampler)await sampler.close();await rm(temp,{recursive:true,force:true})}
});
test('fails closed on identity change, duplicate or missing rows',async()=>{
 const row={pid:process.pid,uid:process.getuid(),startSec:1,startUsec:1,ledgerChargeBytes:20,rssBytes:30,userCpuMachTicks:1,systemCpuMachTicks:2,lifetimePeakLedgerBytes:40};
 for(const [o,fn] of [
  [ownedFor(row, (obj,label)=>{if(label.endsWith('-after'))obj.audit.observed[0].startSec++}),async()=>({schema:1,processes:[row]})],
  [ownedFor(row),async()=>({schema:1,processes:[]})],
  [ownedFor(row),async()=>({schema:1,processes:[row,row]})],
  [ownedFor(row),async()=>({schema:1,processes:[{...row,uid:row.uid+1}]})],
  [ownedFor(row,(obj,label)=>{obj.audit.snapshots.at(-1).pids.push(row.pid)}),async()=>({schema:1,processes:[row]})],
 ]) {const value=await collectMemory(o,{sampleNative:fn});assert.equal(value.available,false);assert.equal(value.identityComplete,false);assert.equal(value.ledgerChargeSumBytes,undefined)}
});

test('zero and inconsistent metrics are retained but marked incomplete',async()=>{
 const row={pid:process.pid,uid:process.getuid(),startSec:1,startUsec:1,ledgerChargeBytes:10,rssBytes:30,userCpuMachTicks:1,systemCpuMachTicks:2,lifetimePeakLedgerBytes:15};
 for(const [patch,ledger,peak] of [[{ledgerChargeBytes:0},false,true],[{lifetimePeakLedgerBytes:0},true,false],[{lifetimePeakLedgerBytes:9},true,false]]){
  const measured={...row,...patch};const value=await collectMemory(ownedFor(row),{sampleNative:async()=>({schema:1,processes:[measured]})});
  assert.equal(value.available,true);assert.equal(value.identityComplete,true);assert.equal(value.systemMemory.available,false);assert.equal(value.ledgerMetricComplete,ledger);assert.equal(value.lifetimePeaksComplete,peak);assert.equal(value.rows[0].ledgerChargeBytes,measured.ledgerChargeBytes);assert.equal(value.rows[0].lifetimePeakLedgerBytes,measured.lifetimePeakLedgerBytes);assert.equal(value.atomic,false);assert.ok(value.sampleEndMonotonicMs>=value.sampleStartMonotonicMs);
 }
});

test('system parser fails closed for missing, unknown and failed readings',()=>{
 const good={pressureValid:true,swapValid:true,pressureLevel:1,normalLevel:1,warningLevel:2,criticalLevel:4,swapUsedBytes:0};
 assert.deepEqual(parseSystemMemory(good),{available:true,pressureLevel:1,normalLevel:1,warningLevel:2,criticalLevel:4,swapUsedBytes:0});
 for(const bad of [null,{}, {...good,pressureValid:false}, {...good,swapValid:false}, {...good,pressureLevel:3}, {...good,pressureLevel:NaN}, {...good,swapUsedBytes:Infinity}, {...good,swapUsedBytes:-1}, {...good,criticalLevel:8}, {...good,swapUsedBytes:null}])assert.equal(parseSystemMemory(bad).available,false);
});

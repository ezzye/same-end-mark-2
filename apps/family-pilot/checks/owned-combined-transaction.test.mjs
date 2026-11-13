import {admitOwnedMemory} from './owned-memory-admission.mjs';
import {validateNativeSnapshot,reconcileNative} from "./owned-process-native-state.mjs";
import {parseSystemMemory,unavailableCombinedSample} from "./owned-process-memory.mjs";
import {pairedMemoryFailure,memoryAnomalyEvidence} from "./audio-now-memory-diagnostics.mjs";
import test from 'node:test';import assert from 'node:assert/strict';
import {validateEnvelope} from './owned-combined-validation.mjs';
import {commitCombinedTransaction} from './owned-resource-transaction.mjs';
import {createRuntimeCensus} from './owned-runtime-census.mjs';
const rec={pid:10,ppid:1,uid:501,status:2,startSec:20,startUsec:0,role:'other'};
const child={...rec,pid:11,ppid:10,startSec:21};
const system={pressureValid:true,swapValid:true,pressureLevel:1,normalLevel:1,warningLevel:2,criticalLevel:4,swapUsedBytes:0};
const row=r=>({pid:r.pid,uid:r.uid,startSec:r.startSec,startUsec:r.startUsec,ledgerChargeBytes:100,rssBytes:90,userCpuMachTicks:1,systemCpuMachTicks:2,lifetimePeakLedgerBytes:110});
const make=()=>({schema:1,before:{schema:1,recordSize:648,records:[{...rec},{...child}]},after:{schema:1,recordSize:648,records:[{...rec},{...child}]},memory:{schema:2,setA:{startMonotonicMs:3,endMonotonicMs:4,processes:[row(rec),row(child)],systemMemory:{...system}},setB:{startMonotonicMs:5,endMonotonicMs:6,processes:[row(rec),row(child)],systemMemory:{...system}}},window:{beforeStart:1,beforeEnd:2,afterStart:7,afterEnd:8,clock:'CLOCK_MONOTONIC milliseconds'}});
const options=()=>({known:new Map([[10,{...rec,updaterTainted:false,zombie:false}]]),rootPid:10,uid:501,exists:()=>true,validateNativeSnapshot,reconcileNative,parseSystemMemory});
const policy=x=>pairedMemoryFailure(x,{ledgerMaxBytes:1000,swapGrowthMaxBytes:100,preflight:parseSystemMemory(system)});
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
test('real ownership adopts every new candidate and leaves input immutable',()=>{const o=options(),r=validateEnvelope(make(),o);assert.equal(r.value.atomic,false);assert.equal(r.value.ledgerChargeSumBytes,200);assert.equal(r.known.size,2);assert.equal(o.known.size,1);assert.equal(r.known.get(11).adoption.parentPid,10);assert.equal(policy(r.value),null)});
test('updaters are measured and retain taint; valid new grandchildren are measured',()=>{const e=make();e.before.records[1].role=e.after.records[1].role='updater';const grand={...child,pid:12,ppid:11,startSec:22};for(const k of ['before','after'])e[k].records.push({...grand});for(const k of ['setA','setB'])e.memory[k].processes.push(row(grand));const r=validateEnvelope(e,options());assert.equal(r.value.rows.length,3);assert.equal(r.value.ledgerChargeSumBytes,300);assert.equal(r.known.get(11).updaterTainted,true)});
test('record ordering may differ without fabricating a changed census',()=>{const e=make();e.after.records.reverse();e.memory.setB.processes.reverse();assert.equal(policy(validateEnvelope(e,options()).value),null)});
test('changed, missing, duplicate, foreign, reused and unowned candidate sets fail',()=>{for(const change of [e=>e.after.records.pop(),e=>e.after.records.push({...child,pid:12}),e=>e.after.records[1].startUsec++,e=>e.before.records.push({...child}),e=>{for(const k of ['before','after'])e[k].records[1].uid=502},e=>{for(const k of ['before','after'])e[k].records[1].status=5},e=>{for(const k of ['before','after'])e[k].records[1].ppid=99},e=>{for(const k of ['before','after'])e[k].records[1].startSec=19},e=>{for(const k of ['before','after'])e[k].records.shift()}]){const e=make();change(e);assert.throws(()=>validateEnvelope(e,options()))}});
test('all native census and memory boundaries must be ordered and in one declared clock',()=>{for(const change of [e=>e.window.beforeEnd=4,e=>e.window.afterStart=5,e=>e.window.afterEnd=6,e=>e.memory.setB.startMonotonicMs=1,e=>e.window.clock='wall',e=>e.window.beforeStart=NaN]){const e=make();change(e);assert.throws(()=>validateEnvelope(e,options()))}});
test('missing, invalid, duplicate and mismatched resource rows fail',()=>{for(const change of [e=>e.memory.setA.processes.pop(),e=>e.memory.setB.processes.push(row(child)),e=>delete e.memory.setA.processes[1].rssBytes,e=>e.memory.setB.processes[1].startSec++,e=>e.memory.setA.processes[0].ledgerChargeBytes=-1,e=>e.memory.setB.processes[0].rssBytes=Number.MAX_SAFE_INTEGER+1]){const e=make();change(e);assert.throws(()=>validateEnvelope(e,options()))}});
test('existing zero/peak, both-set bounds, pressure/swap and overflow guards remain effective',()=>{for(const change of [e=>e.memory.setA.processes[0].ledgerChargeBytes=0,e=>e.memory.setB.processes[0].ledgerChargeBytes=0,e=>e.memory.setB.processes[0].lifetimePeakLedgerBytes=0,e=>e.memory.setB.processes[0].lifetimePeakLedgerBytes=99,e=>{e.memory.setA.processes[0].ledgerChargeBytes=1001;e.memory.setB.processes[0].lifetimePeakLedgerBytes=1001},e=>e.memory.setB.processes[0].ledgerChargeBytes=1001,e=>e.memory.setA.systemMemory.pressureLevel=2,e=>e.memory.setB.systemMemory.pressureLevel=4,e=>e.memory.setB.systemMemory.swapUsedBytes=101]){const e=make();change(e);assert.ok(policy(validateEnvelope(e,options()).value))}const e=make();e.memory.setA.processes.forEach(x=>x.rssBytes=Number.MAX_SAFE_INTEGER);assert.throws(()=>validateEnvelope(e,options()))});
test('unavailable pressure or swap never becomes zero',()=>{for(const set of ['setA','setB'])for(const key of ['pressureValid','swapValid']){const e=make();e.memory[set].systemMemory[key]=false;assert.throws(()=>validateEnvelope(e,options()))}});
function transaction(extra={}){const o=options(),audit={backend:{recordSize:648},snapshots:[],observed:[],zombies:[]},writes=[],commits=[];return {o,audit,writes,commits,args:{...o,audit,readCombined:async()=>make(),writeReceipt:async a=>writes.push(a),commit:(known,a)=>commits.push({known,a}),signal:new AbortController().signal,token:'test',...extra}}}
test('transaction persists once then commits full ownership with no third census',async()=>{const x=transaction();const r=await commitCombinedTransaction(x.args);assert.equal(policy(r),null);assert.equal(x.writes.length,1);assert.equal(x.commits.length,1);assert.equal(x.commits[0].known.size,2);assert.equal(x.writes[0].snapshots.length,2);assert.equal(x.o.known.size,1);assert.equal(x.audit.snapshots.length,0)});
test('native/ABI/validation/write failures cannot commit state',async()=>{for(const extra of [{readCombined:async()=>{throw Error('ESRCH')}},{readCombined:async()=>{const e=make();e.before.recordSize=1;return e}},{readCombined:async()=>{const e=make();e.after.records.pop();return e}},{writeReceipt:async()=>{throw Error('disk failure')}}]){const x=transaction(extra);await assert.rejects(commitCombinedTransaction(x.args));assert.equal(x.commits.length,0);assert.equal(x.o.known.size,1);assert.equal(x.audit.snapshots.length,0)}});
test('abort before read and while awaiting a late receipt prevents commit',async()=>{const abort=new AbortController();abort.abort();let reads=0;const x=transaction({signal:abort.signal,readCombined:async()=>{reads++;return make()}});await assert.rejects(commitCombinedTransaction(x.args));assert.equal(reads,0);const gate=deferred(),a=new AbortController(),y=transaction({signal:a.signal,writeReceipt:()=>gate.promise});const p=commitCombinedTransaction(y.args);await new Promise(r=>setImmediate(r));a.abort();gate.resolve();await assert.rejects(p,/aborted/);assert.equal(y.commits.length,0)});
test('checkpoint waits for exclusive receipt and duplicate kinds reject',async()=>{const gate=deferred(),calls=[],queue=createRuntimeCensus({read:l=>{calls.push(l);return l},commit:()=>{},onError:()=>assert.fail()});const x=transaction({writeReceipt:()=>gate.promise});const p=queue.exclusive(()=>commitCombinedTransaction(x.args));await new Promise(r=>setImmediate(r));assert.equal(queue.periodic(),false);const checkpoint=queue.checkpoint('after');await assert.rejects(queue.checkpoint('duplicate'),/already pending/);await assert.rejects(queue.exclusive(()=>{}),/already pending/);assert.deepEqual(calls,[]);gate.resolve();await p;await checkpoint;assert.equal(x.commits.length,1);assert.deepEqual(calls,['after']);await queue.close()});
test('close aborts a held measurement and drains without a late state commit',async()=>{const gate=deferred(),queue=createRuntimeCensus({read:()=>{},commit:()=>{},onError:()=>assert.fail()}),x=transaction({writeReceipt:()=>gate.promise});const p=queue.exclusive(({signal})=>commitCombinedTransaction({...x.args,signal}));await new Promise(r=>setImmediate(r));const close=queue.close();gate.resolve();await assert.rejects(p,/aborted/);assert.match((await close).error.message,/aborted/);assert.equal(x.commits.length,0);assert.equal(queue.periodic(),false)});


test('combined native census change is fatal at admission without retry or followup',async()=>{
 let samples=0,systems=0;const value={measurementProcedure:'combined-native/1',available:false,identityComplete:false,reason:'combined observation unavailable',combinedFailure:{phase:'census-changed',pid:0,errno:0}};
 const r=await admitOwnedMemory({sample:async()=>{samples++;return value},system:async()=>{systems++;return {}},checkValue:()=> 'paired owned process identity or memory telemetry unavailable',checkChanged:()=>{throw Error('legacy retry path')},checkSystem:()=>null,evidence:()=>({})});
 assert.equal(r.accepted,false);assert.equal(samples,1);assert.equal(systems,0);
});
function knownExitError(){const e=Error('bounded collector failure');e.nativeFailure={phase:'measure-a',pid:11,errno:3,detail:'identity-before',returned:0,fault:'proc-pidinfo'};e.censusIdentity={pid:11,uid:501,startSec:21,startUsec:0,ppid:10};e.childExit={code:3,signal:null,killed:false};e.helperPid=12;return e}
function afterExit(){const e=make();for(const k of ['before','after'])e[k].records=e[k].records.filter(r=>r.pid!==11);for(const k of ['setA','setB'])e.memory[k].processes=e.memory[k].processes.filter(r=>r.pid!==11);return e}
function knownExitOptions(extra={}){let calls=0;const x=transaction({known:new Map([[10,{...rec,zombie:false}],[11,{...child,zombie:false}]]),exists:id=>id===10,readCombined:async()=>{calls++;if(calls===1)throw knownExitError();return afterExit()},...extra});return {...x,get calls(){return calls}}}
test('one exact known exit records failure before a fully validated fresh pair commits',async()=>{
 const times=[10,20,30],x=knownExitOptions({now:()=>times.shift()});const result=await commitCombinedTransaction(x.args);
 assert.equal(x.calls,2);assert.equal(x.writes.length,2);assert.equal(x.writes[0].measurementCommit.status,'failed-attempt-recorded');assert.equal(x.writes[0].reacquisitions[0].identity.pid,11);
 assert.equal(x.commits.length,1);assert.equal(result.sampleStartMonotonicMs,20);assert.equal(result.sampleEndMonotonicMs,30);assert.equal(result.rows.length,1);assert.equal(result.reacquisition.kind,'known-owned-exit');assert.equal(result.reacquisition.helperPid,12);assert.equal(result.measurementProcedure,'combined-native/2');assert.equal(policy(result),null);
});
test('unknown, reused, live, root, permission and malformed failures never reacquire',async()=>{
 const mutations=[e=>e.nativeFailure.errno=1,e=>e.nativeFailure.phase='measure-b',e=>e.nativeFailure.fault='uid',e=>e.nativeFailure.returned=1,e=>e.childExit.code=2,e=>e.childExit.killed=true,e=>e.censusIdentity.startSec++,e=>e.censusIdentity.ppid++,e=>e.censusIdentity=null,e=>{e.nativeFailure.pid=10;e.censusIdentity.pid=10}];
 for(const mutate of mutations){let calls=0;const err=knownExitError();mutate(err);const x=knownExitOptions({readCombined:async()=>{calls++;throw err}});await assert.rejects(commitCombinedTransaction(x.args));assert.equal(calls,1);assert.equal(x.writes.length,0);assert.equal(x.commits.length,0)}
 for(const exists of [()=>true,()=>false,()=>{throw Error('EPERM')}]){let calls=0;const x=knownExitOptions({exists,readCombined:async()=>{calls++;throw knownExitError()}});await assert.rejects(commitCombinedTransaction(x.args));assert.equal(calls,1);assert.equal(x.writes.length,0)}
 const unknown=knownExitOptions({known:new Map([[10,{...rec,zombie:false}]])});await assert.rejects(commitCombinedTransaction(unknown.args));assert.equal(unknown.calls,1);
});
test('second failure or changed identity never commits and retains failed attempt evidence',async()=>{
 for(const mode of ['second-failure','reused-pid']){let calls=0;const x=knownExitOptions({readCombined:async()=>{calls++;if(calls===1)throw knownExitError();if(mode==='second-failure')throw Error('second failure');const e=make();e.before.records[1].startSec++;e.after.records[1].startSec++;e.memory.setA.processes[1].startSec++;e.memory.setB.processes[1].startSec++;return e}});
  await assert.rejects(commitCombinedTransaction(x.args));assert.equal(calls,2);assert.equal(x.writes.length,1);assert.equal(x.commits.length,0);assert.equal(x.audit.reacquisitions.length,1);
 }
});
test('abort while failed-attempt receipt is pending prevents retry and ownership commit',async()=>{
 const controller=new AbortController(),gate=deferred();let calls=0,entered;const started=new Promise(r=>entered=r);const x=knownExitOptions({signal:controller.signal,readCombined:async()=>{calls++;throw knownExitError()},writeReceipt:async()=>{entered();await gate.promise}});
 const pending=commitCombinedTransaction(x.args);await started;controller.abort();gate.resolve();await assert.rejects(pending,/aborted/);assert.equal(calls,1);assert.equal(x.commits.length,0);
});
test('abort while the fresh pair is pending prevents any ownership commit',async()=>{
 const controller=new AbortController(),gate=deferred();let calls=0,entered;const started=new Promise(r=>entered=r);
 const x=knownExitOptions({signal:controller.signal,readCombined:async()=>{calls++;if(calls===1)throw knownExitError();entered();return gate.promise}});
 const pending=commitCombinedTransaction(x.args);await started;controller.abort();gate.resolve(afterExit());await assert.rejects(pending,/aborted/);
 assert.equal(calls,2);assert.equal(x.writes.length,1);assert.equal(x.commits.length,0);assert.equal(x.audit.reacquisitions.length,1);
});
test('PID appearing after failed-attempt receipt refuses the fresh sample',async()=>{
 let childChecks=0,calls=0;const x=knownExitOptions({exists:id=>id===10?true:++childChecks>1,readCombined:async()=>{calls++;throw knownExitError()}});
 await assert.rejects(commitCombinedTransaction(x.args));assert.equal(calls,1);assert.equal(x.writes.length,1);assert.equal(x.commits.length,0);assert.equal(x.audit.reacquisitions.length,1);
});

test('failed diagnostic receipt preserves bounded error evidence and never retries',async()=>{
 let calls=0;const x=knownExitOptions({readCombined:async()=>{calls++;throw knownExitError()},writeReceipt:async()=>{throw Error('disk failure')}});
 await assert.rejects(commitCombinedTransaction(x.args),error=>{assert.equal(error.reacquisition.kind,'known-owned-exit');assert.equal(error.reacquisition.helperPid,12);return true});
 assert.equal(calls,1);assert.equal(x.commits.length,0);
});

test('delayed failed attempt and receipt are excluded from observed fresh sample start',async()=>{
 let elapsed=100,reads=0;const x=knownExitOptions({now:()=>elapsed,readCombined:async()=>{reads++;if(reads===1){elapsed=1200;throw knownExitError()}elapsed=4200;return afterExit()},writeReceipt:async()=>{elapsed+=500}});
 const value=await commitCombinedTransaction(x.args);assert.equal(value.reacquisition.attemptStartMonotonicMs,100);assert.equal(value.sampleStartMonotonicMs,1700);assert.equal(value.sampleEndMonotonicMs,4700);
 assert.equal(value.sampleStartMonotonicMs-100,1600);assert.equal(reads,2);
});

test('failed fresh pair retains bounded first-attempt evidence in unavailable diagnostics',async()=>{
 let calls=0;const x=knownExitOptions({readCombined:async()=>{calls++;if(calls===1)throw knownExitError();throw Error('fresh pair failed')}});
 await assert.rejects(commitCombinedTransaction(x.args),error=>{const unavailable=unavailableCombinedSample(error);const evidence=memoryAnomalyEvidence(unavailable,{stage:'runtime',reason:'test',uid:501});assert.equal(evidence.available,false);assert.equal(evidence.reacquisition.identity.pid,11);assert.equal(evidence.reacquisition.helperPid,12);return true});
 assert.equal(x.audit.reacquisitions.length,1);assert.equal(x.commits.length,0);
});

test('real publisher durably records an unaccepted failed attempt before a fresh pair',async()=>{
 const {publishPendingReceipt}=await import('./owned-persist-observation.mjs');const fs=await import('node:fs/promises');const os=await import('node:os');const path=await import('node:path');
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'owned-receipt-'));let calls=0;const statuses=[];
 try{const x=knownExitOptions({readCombined:async()=>{calls++;if(calls===1)throw knownExitError();const recorded=JSON.parse(await fs.readFile(path.join(dir,'receipt'),'utf8'));assert.equal(recorded.measurementCommit.status,'failed-attempt-recorded');assert.equal(recorded.measurementCommit.resourceAccepted,false);assert.equal(recorded.passed,false);return afterExit()},writeReceipt:async(data,signal)=>{statuses.push(data.measurementCommit.status);await publishPendingReceipt({receipt:path.join(dir,'receipt'),temp:path.join(dir,'temp'),data,signal})}});x.audit.passed=false;await commitCombinedTransaction(x.args);assert.equal(calls,2);assert.deepEqual(statuses,['failed-attempt-recorded','pending']);assert.equal(x.commits.length,1);assert.equal(JSON.parse(await fs.readFile(path.join(dir,'receipt'),'utf8')).measurementCommit.status,'pending')}
 finally{await fs.rm(dir,{recursive:true,force:true})}
});
test('failed receipt write failure blocks the second actual measurement',async()=>{
 const {publishPendingReceipt}=await import('./owned-persist-observation.mjs');let calls=0;const fs={open:async()=>{throw Error('disk failure')},rm:async()=>{}};
 const x=knownExitOptions({readCombined:async()=>{calls++;throw knownExitError()},writeReceipt:(data,signal)=>publishPendingReceipt({receipt:'/receipt',temp:'/temp',data,signal,fs})});x.audit.passed=false;await assert.rejects(commitCombinedTransaction(x.args),/disk failure/);assert.equal(calls,1);assert.equal(x.commits.length,0)
});

function addedMembership(){const e=make();const added={...child,pid:12,ppid:10,startSec:22};e.after.records.push(added);return e}
function stableAdded(){const e=addedMembership();const added=e.after.records[2];e.before.records.push({...added});for(const k of ['setA','setB'])e.memory[k].processes.push(row(added));return e}
test('owned addition records complete unaccepted pair before one fresh pair',async()=>{
 let calls=0;const x=transaction({checkChangedObservation:policy,readCombined:async()=>{calls++;if(calls===1)return addedMembership();assert.equal(x.writes[0].measurementCommit.status,'failed-attempt-recorded');return stableAdded()}});
 const v=await commitCombinedTransaction(x.args);assert.equal(calls,2);assert.equal(x.commits.length,1);assert.equal(v.reacquisition.unknownInterval,true);assert.equal(v.reacquisition.difference.added[0].pid,12);assert.equal(v.reacquisition.observation.rows.length,2);assert.equal(policy(v),null);assert.equal(memoryAnomalyEvidence(v,{uid:501}).membershipReacquisition.unknownInterval,true);
});
test('changed pair guard and ambiguous identity failures never trigger retry',async()=>{
 const changes=[e=>e.memory.setA.processes[0].ledgerChargeBytes=1001,e=>e.memory.setB.systemMemory.pressureLevel=2,e=>e.memory.setB.systemMemory.swapUsedBytes=101,e=>e.after.records[1].startSec++,e=>e.after.records[2].ppid=99,e=>e.after.records[2].uid=502,e=>e.memory.setA.processes.pop()];
 for(const mutate of changes){let calls=0;const e=addedMembership();mutate(e);const x=transaction({checkChangedObservation:policy,readCombined:async()=>{calls++;return e}});await assert.rejects(commitCombinedTransaction(x.args));assert.equal(calls,1);assert.equal(x.commits.length,0)}
});
test('repeated membership churn, failed receipt, and no explicit policy fail closed',async()=>{
 for(const mode of ['again','write','no-policy']){let calls=0;const x=transaction({...(mode==='no-policy'?{}:{checkChangedObservation:policy}),...(mode==='write'?{writeReceipt:async()=>{throw Error('disk failure')}}:{}),readCombined:async()=>{calls++;return addedMembership()}});await assert.rejects(commitCombinedTransaction(x.args));assert.equal(calls,mode==='again'?2:1);assert.equal(x.commits.length,0)}
});
test('changed observation pressure breach retains evidence and cannot reacquire',async()=>{
 let calls=0;const e=addedMembership();e.memory.setB.systemMemory.pressureLevel=2;const x=transaction({checkChangedObservation:policy,readCombined:async()=>{calls++;return e}});
 await assert.rejects(commitCombinedTransaction(x.args),error=>{const evidence=memoryAnomalyEvidence(unavailableCombinedSample(error),{uid:501});assert.equal(evidence.membershipReacquisition.observation.laterSystemMemory.pressureLevel,2);assert.equal(evidence.membershipReacquisition.unknownInterval,true);return true});assert.equal(calls,1);assert.equal(x.writes[0].measurementCommit.resourceAccepted,false);assert.equal(x.commits.length,0)
});
test('timeout or abort during fresh pair never commits after membership change',async()=>{
 for(const mode of ['timeout','abort']){let calls=0;const controller=new AbortController(),gate=deferred();const x=transaction({signal:controller.signal,checkChangedObservation:policy,readCombined:async()=>{calls++;if(calls===1)return addedMembership();if(mode==='timeout')throw Object.assign(Error('timeout'),{childExit:{code:null,signal:'SIGTERM',killed:true}});await gate.promise;return stableAdded()}});const pending=commitCombinedTransaction(x.args);if(mode==='abort'){await new Promise(r=>setImmediate(r));controller.abort();gate.resolve()}await assert.rejects(pending);assert.equal(calls,2);assert.equal(x.commits.length,0);assert.equal(x.writes.length,1)}
});
test('repeated churn checks and reports the second complete pressure breach without a third read',async()=>{
 let calls=0,checked=0;const x=transaction({checkChangedObservation:v=>{checked++;return policy(v)},readCombined:async()=>{calls++;if(calls===1)return addedMembership();const e=stableAdded();e.after.records.push({...child,pid:13,ppid:10,startSec:23});e.memory.setB.systemMemory.pressureLevel=2;return e}});
 await assert.rejects(commitCombinedTransaction(x.args),error=>{assert.match(error.message,/resource guard/);const d=memoryAnomalyEvidence(unavailableCombinedSample(error),{uid:501});assert.equal(d.membershipReacquisition.followingObservation.observation.laterSystemMemory.pressureLevel,2);return true});assert.equal(calls,2);assert.equal(checked,2);assert.equal(x.writes.length,2);assert.equal(x.writes[1].reacquisitions.length,2);assert.equal(x.commits.length,0);
});
test('failed first changed receipt keeps unaccepted observation in failure diagnostics',async()=>{
 let calls=0;const x=transaction({checkChangedObservation:policy,readCombined:async()=>{calls++;return addedMembership()},writeReceipt:async()=>{throw Error('disk failure')}});
 await assert.rejects(commitCombinedTransaction(x.args),error=>{const d=memoryAnomalyEvidence(unavailableCombinedSample(error),{uid:501});assert.equal(d.membershipReacquisition.observation.ledgerChargeSumBytes,200);return true});assert.equal(calls,1);assert.equal(x.commits.length,0);
});

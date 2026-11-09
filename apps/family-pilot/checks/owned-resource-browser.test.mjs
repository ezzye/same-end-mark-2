import {OWNED_RESOURCE_INPUTS} from './owned-resource-inputs.mjs';
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {createResourceBrowserLauncher} from './owned-resource-browser.mjs';
const system={available:true,pressureLevel:1,normalLevel:1,warningLevel:2,criticalLevel:3,swapUsedBytes:0};
const row={pid:1,uid:process.getuid(),startSec:1,startUsec:1,ledgerChargeBytes:1,rssBytes:1,lifetimePeakLedgerBytes:2,userCpuMachTicks:1,systemCpuMachTicks:1};
const sample=(sum=1)=>({schema:2,available:true,identityComplete:true,ledgerMetricComplete:true,laterLedgerMetricComplete:true,lifetimePeaksComplete:true,pairedPeakComplete:true,ledgerChargeSumBytes:sum,laterLedgerChargeSumBytes:sum,rssSumBytes:1,laterRssSumBytes:1,systemMemory:system,laterSystemMemory:system,rows:[row],laterRows:[row]});
const defer=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function fixture(run){const dir=await mkdtemp(join(tmpdir(),'guard-unit-'));try{await run(join(dir,'report'))}finally{await rm(dir,{recursive:true,force:true})}}
function setup(path,read,override={}){let closes=0,samplerCloses=0;const sampler={provenance:()=>({mock:true}),system:async()=>({...system,laterSample:system}),sample:async()=>read(),close:async()=>{samplerCloses++}};const browser={browser:{},close:async()=>{closes++;return {passed:true,flags:['test']}}};const launch=createResourceBrowserLauncher({launch:async()=>browser,createSampler:async()=>sampler,admit:async()=>({accepted:true,value:sample(),attempts:[]}),intervalMs:5,reportPath:()=>path,fingerprint:async()=>Object.fromEntries(OWNED_RESOURCE_INPUTS.map(x=>[x,'a'.repeat(64)])),...override});return {launch,closes:()=>closes,samplerCloses:()=>samplerCloses}}
test('normal close retains original audit and durable bounded resource evidence',()=>fixture(async path=>{const f=setup(path,()=>sample());const owned=await f.launch({});await wait(15);const audit=await owned.close();assert(audit.passed);assert(audit.originalCleanup.passed);assert(audit.resources.samples.length>=1);assert.equal(f.closes(),1);assert.equal(f.samplerCloses(),1);assert.equal(JSON.parse(await readFile(path+'.resources.json')).passed,true)}));
test('runtime breach closes browser and can never pass',()=>fixture(async path=>{const f=setup(path,()=>sample(4*1024**3));const owned=await f.launch({});await wait(30);const audit=await owned.close();assert.equal(audit.passed,false);assert.match(audit.resources.stop.reason,/3 GiB/);assert(audit.originalCleanup.passed);assert.equal(f.closes(),1);assert.equal(JSON.parse(await readFile(path+'.resources.json')).passed,false)}));
test('late browser launch is closed; timeout is durably failed',t=>fixture(async path=>{
 const d=defer(),entered=defer();let closes=0,watchdogTimer;
 // Use a real watchdog for test failures, but control the guard's clock so a
 // busy event loop cannot run the deferred launch before the timeout handler.
 const watchdog=new Promise((_,reject)=>{watchdogTimer=setTimeout(()=>reject(Error('guard test watchdog expired')),2000)});
 t.mock.timers.enable({apis:['setTimeout']});
 try{
  const f=setup(path,()=>sample(),{launch:()=>{entered.resolve();return d.promise},limits:{launch:5,lateBrowser:1000}});
  const result=assert.rejects(f.launch({}),/resource guard.*timed out/);
  await Promise.race([entered.promise,watchdog]);t.mock.timers.tick(5);
  // Let the timeout's rejection and cleanup continuation run before resolving
  // the launch; the outer launch cannot reject until its late cleanup settles.
  await new Promise(resolve=>setImmediate(resolve));
  d.resolve({close:async()=>{closes++;return {passed:true}}});
  await Promise.race([result,watchdog]);assert.equal(closes,1);
  const evidence=JSON.parse(await readFile(path+'.resources.json'));assert.equal(evidence.passed,false);assert(evidence.originalCleanup.passed);assert.equal(evidence.cleanup.browser,true);assert.match(evidence.stop.reason,/timed out/);
 }finally{d.resolve({close:async()=>({passed:true})});t.mock.timers.reset();clearTimeout(watchdogTimer)}
}));
test('non-normal system pressure fails before browser launch with evidence',()=>fixture(async path=>{let launched=false;const f=setup(path,()=>sample(),{launch:async()=>{launched=true;return {}},createSampler:async()=>({provenance:()=>({}),system:async()=>({...system,pressureLevel:2,laterSample:system}),close:async()=>{}})});await assert.rejects(f.launch({}),/pressure/);assert.equal(launched,false);const evidence=JSON.parse(await readFile(path+'.resources.json'));assert.equal(evidence.passed,false);assert.match(evidence.stop.reason,/pressure/)}));
test('a failed original cleanup cannot become resource success',()=>fixture(async path=>{const f=setup(path,()=>sample(),{launch:async()=>({browser:{},close:async()=>({passed:false,errors:['mock cleanup failure']})})});const owned=await f.launch({});const audit=await owned.close();assert.equal(audit.passed,false);assert.equal(audit.originalCleanup.passed,false);assert.equal(audit.resources.cleanup.browser,false)}));
test('resource input drift prevents success and appears in the report',()=>fixture(async path=>{let count=0;const fp=async()=>Object.fromEntries(OWNED_RESOURCE_INPUTS.map((x,i)=>[x,(++count>OWNED_RESOURCE_INPUTS.length&&i===0?'b':'a').repeat(64)]));const f=setup(path,()=>sample(),{fingerprint:fp});const owned=await f.launch({});const audit=await owned.close();assert.equal(audit.passed,false);assert.equal(audit.resources.inputIntegrity.unchanged,false);assert.match(audit.resources.stop.reason,/inputs changed/);assert.equal(JSON.parse(await readFile(path+'.resources.json')).passed,false)}));

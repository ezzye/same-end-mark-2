// macOS owned-process accounting. A sampler uses the existing owned browser
// checkpoint/audit interface; close it after the run.
// No measurement here establishes a resource or compatibility qualification.
import {execFileSync,execFile} from 'node:child_process';
import {promisify} from 'node:util';
const execFileAsync=promisify(execFile);
import {mkdtemp,chmod,readFile,rm,realpath,lstat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';

const source=join(dirname(fileURLToPath(import.meta.url)),'owned-process-memory.c');
const digest=b=>createHash('sha256').update(b).digest('hex');
async function prepare(){
 const dir=await mkdtemp(join(await realpath(tmpdir()),'same-end-memory-'));await chmod(dir,0o700);
 try {
  const st=await lstat(dir);if(!st.isDirectory()||st.isSymbolicLink()||st.uid!==process.getuid()||(st.mode&0o777)!==0o700)throw Error('private helper directory invalid');
  const before=digest(await readFile(source)),binary=join(dir,'memory');
  execFileSync('/usr/bin/clang',['-std=c11','-Wall','-Wextra','-Werror','-O2','-o',binary,source],{timeout:15000,maxBuffer:1024*1024});
  await chmod(binary,0o700);if(digest(await readFile(source))!==before)throw Error('helper source changed during compilation');
  return {dir,binary,sourceHash:before,binaryHash:digest(await readFile(binary))};
 }catch(e){await rm(dir,{recursive:true,force:true});throw e}
}
// Only accept fixed-format collector output; never preserve exec command arguments.
export function normalizeNativeFailure(error){
 const match=typeof error?.stderr==='string'?/^memory-sample set=([AB]) pid=([1-9][0-9]{0,9}) phase=(identity-before|usage|identity-after|identity-changed|set-identity-changed|counter-range) return=(-?[0-9]{1,10}) errno=([0-9]{1,6}) fault=(none|proc-pidinfo|pid|uid|status|zombie|start)\n?$/.exec(error.stderr):null;
 const n=match?.slice(2,3).map(Number)[0],returned=match?Number(match[4]):null,err=match?Number(match[5]):null;
 const nativeFailure=match&&Number.isSafeInteger(n)&&n<=2147483647&&Number.isSafeInteger(returned)&&Math.abs(returned)<=2147483647&&Number.isSafeInteger(err)&&err<=65535?{set:match[1],pid:n,phase:match[3],identity:(match[3]==='identity-before'||match[3]==='identity-after')?{returned,errno:err,fault:match[6]}:null}:null;
 const code=Number.isSafeInteger(error?.code)&&error.code>=0&&error.code<=255?error.code:null;
 const signal=typeof error?.signal==='string'&&['SIGTERM','SIGKILL','SIGABRT','SIGSEGV'].includes(error.signal)?error.signal:null;
 return {reason:'native memory collector failed',nativeFailure,childExit:{code,signal,killed:error?.killed===true}};
}
// Compile once into a private directory. Close waits for all started samples.
export async function createOwnedMemorySampler(){
 const h=await prepare();let closed=false,closePromise;const pending=new Set();
 const sampleNative=async ids=>{
  if(digest(await readFile(source))!==h.sourceHash||digest(await readFile(h.binary))!==h.binaryHash)throw Error('memory helper changed');
  let stdout;try{({stdout}=await execFileAsync(h.binary,ids.map(String),{encoding:'utf8',timeout:3000,maxBuffer:4*1024*1024}))}catch(error){const normalized=normalizeNativeFailure(error);const clean=Error(normalized.reason);clean.nativeFailure=normalized.nativeFailure;clean.childExit=normalized.childExit;throw clean}
  return JSON.parse(stdout);
 };
 const track=p=>{pending.add(p);p.then(()=>pending.delete(p),()=>pending.delete(p));return p};
 return {
  sample(owned){
   if(closed)return Promise.resolve({available:false,identityComplete:false,systemMemory:{available:false,reason:'sampler closed'},reason:'sampler closed'});
   return track(collectMemory(owned,{sampleNative}));
  },
  system(){
   if(closed)return Promise.resolve({available:false,reason:'sampler closed'});
   return track((async()=>{try{const data=await sampleNative([process.pid]);if(data?.schema!==2||!Array.isArray(data.setA?.processes)||!Array.isArray(data.setB?.processes)||data.setA.processes.length!==1||data.setB.processes.length!==1)throw Error('self identity unavailable');const a=data.setA.processes[0],b=data.setB.processes[0];if(a.pid!==process.pid||a.uid!==process.getuid()||['pid','uid','startSec','startUsec'].some(k=>a[k]!==b[k]))throw Error('self identity changed');const first=parseSystemMemory(data.setA.systemMemory),later=parseSystemMemory(data.setB.systemMemory);if(!first.available||!later.available)return {available:false,reason:'paired system reading unavailable'};return {...first,laterSample:later}}catch(e){return {available:false,reason:String(e?.message||'system sample failed').slice(0,240)}}})());
  },
  provenance(){return {sourceHash:h.sourceHash,binaryHash:h.binaryHash,nativeSchema:2,counterUnits:{memory:'bytes',cpu:'mach_absolute_time_ticks',nativeWindow:'CLOCK_MONOTONIC milliseconds'}}},
  close(){if(!closePromise){closed=true;closePromise=(async()=>{await Promise.allSettled([...pending]);await rm(h.dir,{recursive:true,force:false})})()}return closePromise}
 };
}
const safe=(n,min=0)=>Number.isSafeInteger(n)&&n>=min;
// Native validity flags distinguish real zero swap use from an unavailable read.
export function parseSystemMemory(x){
 if(!x||x.pressureValid!==true||x.swapValid!==true)return {available:false,reason:'system pressure or swap unavailable'};
 const {pressureLevel,normalLevel,warningLevel,criticalLevel,swapUsedBytes}=x;
 if(![pressureLevel,normalLevel,warningLevel,criticalLevel,swapUsedBytes].every(n=>safe(n))||normalLevel!==1||warningLevel!==2||criticalLevel!==4||![normalLevel,warningLevel,criticalLevel].includes(pressureLevel))return {available:false,reason:'invalid system pressure or swap reading'};
 return {available:true,pressureLevel,normalLevel,warningLevel,criticalLevel,swapUsedBytes};
}
function census(owned,label){
 const invalid=(reason,pid=null)=>{const e=Error('unavailable census identity');e.identityDetail={reason,pid};throw e};
 const matches=owned.audit.snapshots.filter(x=>x.label===label);if(matches.length!==1||!Array.isArray(matches[0].pids)||!matches[0].pids.length)throw Error('invalid census snapshot');
 const seen=new Set(),byId=new Map();for(const x of owned.audit.observed){if(!x||!safe(x.pid,1)||byId.has(x.pid))throw Error('invalid census identities');byId.set(x.pid,x)}
 return matches[0].pids.map(pid=>{
  if(!safe(pid,1)||seen.has(pid))throw Error('duplicate or invalid census PID');seen.add(pid);const x=byId.get(pid);
  if(!x)invalid('missing observed identity',pid);if(x.uid!==process.getuid())invalid('uid mismatch',pid);if(!safe(x.startSec,1)||!safe(x.startUsec)||x.startUsec>=1000000)invalid('invalid start identity',pid);if(!safe(x.status,1))invalid('invalid status',pid);if(x.status===5)invalid('zombie status',pid);
  return {pid,uid:x.uid,startSec:x.startSec,startUsec:x.startUsec};
 }).sort((a,b)=>a.pid-b.pid);
}
function validate(data,expected){
 if(!Array.isArray(data?.processes)||data.processes.length!==expected.length)throw Error('native process count mismatch');
 const rows=[...data.processes].sort((a,b)=>a.pid-b.pid);const keys=['pid','uid','startSec','startUsec'];
 for(let i=0;i<rows.length;i++){
  const x=rows[i];if(!x||keys.some(k=>x[k]!==expected[i][k]))throw Error('native process identity mismatch');
  for(const k of ['ledgerChargeBytes','rssBytes','userCpuMachTicks','systemCpuMachTicks','lifetimePeakLedgerBytes'])if(!safe(x[k]))throw Error('invalid native counter');
 }
 const sum=k=>{let s=0;for(const x of rows){s+=x[k];if(!Number.isSafeInteger(s))throw Error('sum exceeds safe integer')}return s};
 return {processes:rows,ledgerChargeSumBytes:sum('ledgerChargeBytes'),rssSumBytes:sum('rssBytes')};
}
/** Paired native schema 2 only. A and B are sequential complete sets, not atomic. */
export async function collectMemory(owned,{sampleNative}={}){
 let phase='interface';
 try{
  if(!owned||typeof owned.checkpoint!=='function'||!Array.isArray(owned.audit?.snapshots)||!Array.isArray(owned.audit?.observed)||typeof sampleNative!=='function')throw Error('invalid owned census interface');
  const sampleStartMonotonicMs=performance.now();const prefix='memory-'+randomUUID();phase='before checkpoint';await owned.checkpoint(prefix+'-before');phase='before identity lookup';const before=census(owned,prefix+'-before');
  phase='native sample';let data;try{data=await sampleNative(before.map(x=>x.pid))}catch(error){const id=error?.nativeFailure?.pid;const row=owned.audit.observed.find(x=>x.pid===id);const expected=before.find(x=>x.pid===id);if(row&&expected&&['pid','uid','startSec','startUsec'].every(k=>row[k]===expected[k])&&Number.isSafeInteger(row.ppid))error.censusIdentity={...expected,ppid:row.ppid};throw error};phase='after checkpoint';await owned.checkpoint(prefix+'-after');phase='after identity lookup';const after=census(owned,prefix+'-after');phase='comparison';
  const afterByPid=new Map(after.map(x=>[x.pid,x]));for(const x of before){const y=afterByPid.get(x.pid);if(y&&JSON.stringify(x)!==JSON.stringify(y))throw Error('census identity changed during sample')}
  const censusChanged=JSON.stringify(before)!==JSON.stringify(after);
  const beforePids=new Set(before.map(x=>x.pid)),afterPids=new Set(after.map(x=>x.pid));const removed=before.filter(x=>!afterPids.has(x.pid)),added=after.filter(x=>!beforePids.has(x.pid));
  const censusDifference={addedCount:added.length,removedCount:removed.length,added:added.slice(0,32),removed:removed.slice(0,32),truncated:added.length>32||removed.length>32};
  if(data?.schema!==2)throw Error('paired native schema 2 required');
  const a=validate(data.setA,before),b=validate(data.setB,before);
  const times=[data.setA?.startMonotonicMs,data.setA?.endMonotonicMs,data.setB?.startMonotonicMs,data.setB?.endMonotonicMs];
  if(!times.every(n=>typeof n==='number'&&Number.isFinite(n)&&n>=0)||times.some((n,i)=>i>0&&n<times[i-1]))throw Error('invalid native sample windows');
  const sampleEndMonotonicMs=performance.now();
  return {schema:2,available:!censusChanged,identityComplete:!censusChanged,...(censusChanged?{reason:'census changed during sample',censusChanged:true,censusDifference}:{}),systemMemory:parseSystemMemory(data.setA.systemMemory),laterSystemMemory:parseSystemMemory(data.setB.systemMemory),ledgerMetricComplete:a.processes.every(x=>x.ledgerChargeBytes>0),laterLedgerMetricComplete:b.processes.every(x=>x.ledgerChargeBytes>0),lifetimePeaksComplete:a.processes.every(x=>x.lifetimePeakLedgerBytes>0&&x.lifetimePeakLedgerBytes>=x.ledgerChargeBytes),pairedPeakComplete:a.processes.every((x,i)=>x.lifetimePeakLedgerBytes>0&&b.processes[i].lifetimePeakLedgerBytes>0&&b.processes[i].lifetimePeakLedgerBytes>=x.ledgerChargeBytes),sampleStartMonotonicMs,sampleEndMonotonicMs,nativeWindows:{a:{start:times[0],end:times[1]},b:{start:times[2],end:times[3]},clock:'CLOCK_MONOTONIC milliseconds'},atomic:false,...a,rows:a.processes,laterRows:b.processes,laterLedgerChargeSumBytes:b.ledgerChargeSumBytes,laterRssSumBytes:b.rssSumBytes,scope:'A and B are sequential complete sets of per-PID identity-checked reads, not atomic snapshots. A public rows and sums are first reads; laterRows and later sums are B reads. Each is observed owned process ledger charges, not guaranteed unique physical RAM; RSS may count shared pages repeatedly. Census can miss short-lived descendants. Excludes non-owned processes and services.'};
 }catch(e){return {available:false,identityComplete:false,systemMemory:{available:false,reason:'process sample unavailable'},laterSystemMemory:{available:false,reason:'process sample unavailable'},reason:String(e?.message||'sampling failed').slice(0,240),diagnosticPhase:phase,identityDetail:e?.identityDetail??null,nativeFailure:e?.nativeFailure??null,childExit:e?.childExit??null,censusIdentity:e?.censusIdentity??null}}
}

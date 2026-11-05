// macOS owned-process accounting. A sampler uses the existing owned browser
// checkpoint/audit interface; close it after the run.
// No measurement here establishes a resource or compatibility qualification.
import {execFileSync} from 'node:child_process';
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
// Compile once into a private directory. Close waits for all started samples.
export async function createOwnedMemorySampler(){
 const h=await prepare();let closed=false,closePromise;const pending=new Set();
 const sampleNative=async ids=>{
  if(digest(await readFile(source))!==h.sourceHash||digest(await readFile(h.binary))!==h.binaryHash)throw Error('memory helper changed');
  const raw=execFileSync(h.binary,ids.map(String),{encoding:'utf8',timeout:3000,maxBuffer:2*1024*1024});
  return JSON.parse(raw);
 };
 const track=p=>{pending.add(p);p.then(()=>pending.delete(p),()=>pending.delete(p));return p};
 return {
  sample(owned){
   if(closed)return Promise.resolve({available:false,identityComplete:false,systemMemory:{available:false,reason:'sampler closed'},reason:'sampler closed'});
   return track(collectMemory(owned,{sampleNative}));
  },
  system(){
   if(closed)return Promise.resolve({available:false,reason:'sampler closed'});
   return track((async()=>{try{const data=await sampleNative([process.pid]);if(data?.schema!==1||!Array.isArray(data.processes)||data.processes.length!==1||data.processes[0].pid!==process.pid||data.processes[0].uid!==process.getuid())throw Error('self identity unavailable');return parseSystemMemory(data.systemMemory)}catch(e){return {available:false,reason:String(e?.message||'system sample failed').slice(0,240)}}})());
  },
  provenance(){return {sourceHash:h.sourceHash,binaryHash:h.binaryHash,counterUnits:{memory:'bytes',cpu:'mach_absolute_time_ticks'}}},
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
 const matches=owned.audit.snapshots.filter(x=>x.label===label);if(matches.length!==1||!Array.isArray(matches[0].pids)||!matches[0].pids.length)throw Error('invalid census snapshot');
 const seen=new Set(),byId=new Map();for(const x of owned.audit.observed){if(!x||!safe(x.pid,1)||byId.has(x.pid))throw Error('invalid census identities');byId.set(x.pid,x)}
 return matches[0].pids.map(pid=>{
  if(!safe(pid,1)||seen.has(pid))throw Error('duplicate or invalid census PID');seen.add(pid);const x=byId.get(pid);
  if(!x||x.uid!==process.getuid()||!safe(x.startSec,1)||!safe(x.startUsec)||x.startUsec>=1000000||!safe(x.status,1)||x.status===5)throw Error('unavailable census identity');
  return {pid,uid:x.uid,startSec:x.startSec,startUsec:x.startUsec};
 }).sort((a,b)=>a.pid-b.pid);
}
function validate(data,expected){
 if(data?.schema!==1||!Array.isArray(data.processes)||data.processes.length!==expected.length)throw Error('native process count mismatch');
 const rows=[...data.processes].sort((a,b)=>a.pid-b.pid);const keys=['pid','uid','startSec','startUsec'];
 for(let i=0;i<rows.length;i++){
  const x=rows[i];if(!x||keys.some(k=>x[k]!==expected[i][k]))throw Error('native process identity mismatch');
  for(const k of ['ledgerChargeBytes','rssBytes','userCpuMachTicks','systemCpuMachTicks','lifetimePeakLedgerBytes'])if(!safe(x[k]))throw Error('invalid native counter');
 }
 const sum=k=>{let s=0;for(const x of rows){s+=x[k];if(!Number.isSafeInteger(s))throw Error('sum exceeds safe integer')}return s};
 return {processes:rows,ledgerChargeSumBytes:sum('ledgerChargeBytes'),rssSumBytes:sum('rssBytes')};
}
/** `sampleNative` is injectable for deterministic tests only. Returns unavailable on any failure. */
export async function collectMemory(owned,{sampleNative}={}){
 for(let attempt=0;attempt<2;attempt++)try{
  if(!owned||typeof owned.checkpoint!=='function'||!Array.isArray(owned.audit?.snapshots)||!Array.isArray(owned.audit?.observed)||typeof sampleNative!=='function')throw Error('invalid owned census interface');
  const sampleStartMonotonicMs=performance.now();const prefix='memory-'+randomUUID();await owned.checkpoint(prefix+'-before');const before=census(owned,prefix+'-before');
  const data=await sampleNative(before.map(x=>x.pid));await owned.checkpoint(prefix+'-after');const after=census(owned,prefix+'-after');
  if(JSON.stringify(before)!==JSON.stringify(after))throw Error('census changed during sample');
  const result=validate(data,before);
  const sampleEndMonotonicMs=performance.now();
  return {available:true,identityComplete:true,systemMemory:parseSystemMemory(data.systemMemory),ledgerMetricComplete:result.processes.every(x=>x.ledgerChargeBytes>0),lifetimePeaksComplete:result.processes.every(x=>x.lifetimePeakLedgerBytes>0&&x.lifetimePeakLedgerBytes>=x.ledgerChargeBytes),sampleStartMonotonicMs,sampleEndMonotonicMs,atomic:false,...result,rows:result.processes,scope:'Sequential per-PID reads over the recorded monotonic window, not an atomic snapshot. Sum of identity-checked observed owned processes; per-process physical-footprint ledger charges are not guaranteed unique physical RAM; RSS may count shared pages repeatedly. Census can miss short-lived or unobserved descendants. Excludes non-owned processes and services.'};
 }catch(e){if(attempt===1)return {available:false,identityComplete:false,systemMemory:{available:false,reason:'process sample unavailable'},reason:String(e?.message||'sampling failed').slice(0,240)}}
}

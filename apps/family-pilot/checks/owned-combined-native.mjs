// Private launcher. Output is an unaccepted observation; ownership and policy live elsewhere.
import {execFile,execFileSync} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,chmod,readFile,rm,realpath,lstat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const invoke=promisify(execFile),source=join(dirname(fileURLToPath(import.meta.url)),'owned-combined-native.c');
const dependency=join(dirname(fileURLToPath(import.meta.url)),'owned-process-memory.c');
const digest=x=>createHash('sha256').update(x).digest('hex');
export function validateSeeds(ids){if(!Array.isArray(ids)||ids.length<1||ids.length>4096||ids.some(x=>!Number.isSafeInteger(x)||x<1||x>2147483647)||new Set(ids).size!==ids.length)throw Error('invalid seed PIDs');return [...ids]}
export function parseEnvelope(stdout){if(typeof stdout!=='string'||Buffer.byteLength(stdout)>4*1024*1024)throw Error('invalid combined output size');const x=JSON.parse(stdout);if(!x||x.schema!==1||x.before?.schema!==1||x.after?.schema!==1||x.memory?.schema!==2||!Array.isArray(x.before.records)||!Array.isArray(x.after.records)||!Array.isArray(x.memory.setA?.processes)||!Array.isArray(x.memory.setB?.processes)||x.window?.clock!=='CLOCK_MONOTONIC milliseconds')throw Error('invalid combined envelope');return x}
export function normalizeFailure(e){
 const m=typeof e?.stderr==='string'?/^combined-sample phase=([a-z-]{1,32}) pid=([0-9]{1,10}) errno=([0-9]{1,6})(?: detail=(census|identity-before|usage|identity-after|identity-changed|counter-range) return=(-?[0-9]{1,10}) fault=(none|proc-pidinfo|pid|uid|status|zombie|start)(?: uid=([0-9]{1,10}) startSec=([0-9]{1,16}) startUsec=([0-9]{1,6}) ppid=([0-9]{1,10}))?)?\n?$/.exec(e.stderr):null;
 const pid=m?Number(m[2]):null,err=m?Number(m[3]):null,returned=m?.[5]===undefined?null:Number(m[5]);
 const valid=m&&Number.isSafeInteger(pid)&&pid>=0&&pid<=2147483647&&Number.isSafeInteger(err)&&err>=0&&err<=65535&&(returned===null||Number.isSafeInteger(returned)&&Math.abs(returned)<=2147483647);
 const fields=m?.[7]===undefined?null:m.slice(7,11).map(Number);
 const censusIdentity=valid&&fields&&fields.every(Number.isSafeInteger)&&fields[0]>=0&&fields[1]>0&&fields[2]>=0&&fields[2]<1000000&&fields[3]>=0&&fields[3]<=2147483647?{pid,uid:fields[0],startSec:fields[1],startUsec:fields[2],ppid:fields[3]}:null;
 return {reason:'combined native collector failed',censusIdentity,nativeFailure:valid?{phase:m[1],pid,errno:err,detail:m[4]??null,returned,fault:m[6]??null}:null,childExit:{code:Number.isInteger(e?.code)&&e.code>=0&&e.code<=255?e.code:null,signal:['SIGTERM','SIGKILL','SIGABRT','SIGSEGV'].includes(e?.signal)?e.signal:null,killed:typeof e?.killed==='boolean'?e.killed:null}};
}
export async function createCombinedNative(){
 const dir=await mkdtemp(join(await realpath(tmpdir()),'same-end-combined-'));await chmod(dir,0o700);let h;
 try{
  const st=await lstat(dir);if(!st.isDirectory()||st.isSymbolicLink()||st.uid!==process.getuid()||(st.mode&0o777)!==0o700||await realpath(dir)!==dir)throw Error('private helper directory invalid');
  const sourceHash=digest(await readFile(source)),dependencyHash=digest(await readFile(dependency)),binary=join(dir,'combined-native');
  execFileSync('/usr/bin/clang',['-std=c11','-Wall','-Wextra','-Werror','-O2','-o',binary,source],{timeout:15000,maxBuffer:1024*1024,stdio:['ignore','pipe','pipe']});await chmod(binary,0o700);
  if(digest(await readFile(source))!==sourceHash||digest(await readFile(dependency))!==dependencyHash)throw Error('helper source changed during compilation');
  h={binary,sourceHash,dependencyHash,binaryHash:digest(await readFile(binary)),dev:st.dev,ino:st.ino};
 }catch{await rm(dir,{recursive:true,force:true});throw Error('combined helper preparation failed')}
 let closed=false,closing,directoryRemoved=false;const pending=new Set(),observedHelpers=[];
 const track=p=>{pending.add(p);p.then(()=>pending.delete(p),()=>pending.delete(p));return p};
 return {
  sample(ids){if(closed)return Promise.reject(Error('combined helper closed'));return track((async()=>{
   const seeds=validateSeeds(ids);if(digest(await readFile(source))!==h.sourceHash||digest(await readFile(dependency))!==h.dependencyHash||digest(await readFile(h.binary))!==h.binaryHash)throw Error('combined helper provenance changed');
   const task=invoke(h.binary,seeds.map(String),{encoding:'utf8',timeout:3000,maxBuffer:4*1024*1024});
   const pid=task.child?.pid,entry={parentPid:process.pid,pid:Number.isSafeInteger(pid)&&pid>0?pid:null,settled:false};observedHelpers.push(entry);
   let stdout;try{({stdout}=await task);if(entry.pid===null)throw Error('combined helper identity unavailable')}catch(e){const n=normalizeFailure(e),clean=Error(n.reason);clean.nativeFailure=n.nativeFailure;clean.childExit=n.childExit;clean.censusIdentity=n.censusIdentity;clean.helperPid=entry.pid;throw clean}finally{entry.settled=true}return parseEnvelope(stdout);
  })())},
  provenance(){return {sourceHash:h.sourceHash,dependencyHash:h.dependencyHash,binaryHash:h.binaryHash,directory:{path:dir,dev:h.dev,ino:h.ino,removed:directoryRemoved},observedHelpers:observedHelpers.map(x=>({...x}))}},
  close(){if(!closing){closed=true;closing=(async()=>{await Promise.allSettled([...pending]);const st=await lstat(dir);if(!st.isDirectory()||st.isSymbolicLink()||st.uid!==process.getuid()||st.dev!==h.dev||st.ino!==h.ino||await realpath(dir)!==dir)throw Error('private helper directory identity changed');await rm(dir,{recursive:true,force:false});try{await lstat(dir);throw Error('private helper directory remains')}catch(e){if(e.code!=='ENOENT')throw e;directoryRemoved=true}})()}return closing}
 };
}

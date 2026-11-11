// Read an independently pinned, private regular receipt without following a final symlink.
import {open,lstat,realpath} from 'node:fs/promises';
import {constants} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
export async function readSecureReceipt({path,expectedPath,expectedSha256,uid=process.getuid(),maxBytes=1024*1024}){
 if(typeof path!=='string'||path!==expectedPath||!path.startsWith('/')||resolve(path)!==path||!/^[a-f0-9]{64}$/.test(expectedSha256)||!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>1024*1024)throw Error('invalid pinned receipt input');
 const before=await lstat(path),actual=await realpath(path);if(actual!==path||!before.isFile()||before.isSymbolicLink()||before.uid!==uid||(before.mode&0o777)!==0o600||before.size<2||before.size>maxBytes)throw Error('receipt identity unavailable');
 const f=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);try{const st=await f.stat();if(!st.isFile()||st.dev!==before.dev||st.ino!==before.ino||st.uid!==uid||(st.mode&0o777)!==0o600||st.size!==before.size)throw Error('receipt changed before open');const bytes=await f.readFile();const end=await f.stat();if(bytes.length!==st.size||end.dev!==st.dev||end.ino!==st.ino||end.size!==st.size||end.mtimeMs!==st.mtimeMs||createHash('sha256').update(bytes).digest('hex')!==expectedSha256)throw Error('receipt bytes changed');return {bytes,value:JSON.parse(bytes.toString('utf8')),dev:st.dev,ino:st.ino}}finally{await f.close()}
}
export function validateFreshClearance({clearance,runId,handoffSha256,barrierSha256,profile,controller,firstSwapBytes,lockSha256,now=Date.now()}){
 const h=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
 if(clearance?.schema!=='r30-adoption-clearance/1'||clearance.approved!==true||clearance.independent!==true||typeof clearance.reviewer!=='string'||!clearance.reviewer.trim()||clearance.runId!==runId||clearance.generation!==2||clearance.handoffSha256!==handoffSha256||clearance.barrierSha256!==barrierSha256||clearance.profile!==profile||clearance.firstSwapBytes!==firstSwapBytes||clearance.lockSha256!==lockSha256||!h(lockSha256)||!Number.isSafeInteger(clearance.expiresAtMs)||!Number.isSafeInteger(clearance.issuedAtMs)||clearance.issuedAtMs>now||clearance.expiresAtMs<=now||clearance.expiresAtMs-clearance.issuedAtMs>300000||!controller||!['pid','uid','startSec','startUsec','origin'].every(k=>clearance.controller?.[k]===controller[k]))throw Error('fresh clearance invalid');
 return true;
}

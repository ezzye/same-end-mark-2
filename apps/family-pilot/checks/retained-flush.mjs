import {open,readFile} from 'node:fs/promises';import {createHash} from 'node:crypto';import {assembleRetainedReceipt} from './retained-receipt.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
// Called only after browser close, sampling/sampler close and durable sidecar.
export async function flushRetainedReceipt({session,owned,resource,sidecar,read=readFile,openFile=open}){
 if(!session||session.mode!=='retain'||typeof session.receiptPath!=='string'||!session.receiptPath.startsWith('/')||!owned?.evidencePaths?.audit||!owned.evidencePaths.ownership)throw Error('retained receipt configuration missing');
 const [ab,ob,rb]=await Promise.all([read(owned.evidencePaths.audit),read(owned.evidencePaths.ownership),read(sidecar)]),audit=JSON.parse(ab),ownership=JSON.parse(ob),flushed=JSON.parse(rb);
 if(JSON.stringify(flushed)!==JSON.stringify(resource)||JSON.stringify(audit)!==JSON.stringify(resource.originalCleanup))throw Error('retained evidence mismatch');
 const baseline={swapUsedBytes:resource.preflight?.swapUsedBytes,sha256:sha(Buffer.from(JSON.stringify(resource.preflight)))};
 const receipt=assembleRetainedReceipt({runId:session.runId,handoffId:session.handoffId,profile:audit.retainedProfile,controller:session.controller,baseline,audit,resource,auditSha256:sha(ab),resourceSha256:sha(rb),inputsSha256:sha(Buffer.from(JSON.stringify(resource.inputIntegrity.before))),sidecar,ownership});
 const bytes=Buffer.from(JSON.stringify(receipt,null,2)+'\n'),f=await openFile(session.receiptPath,'wx',0o600);try{await f.writeFile(bytes);await f.sync()}finally{await f.close()}
 return {path:session.receiptPath,sha256:sha(bytes),state:receipt.state};
}

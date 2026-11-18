import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';

const MAX_BYTES=32*1024*1024, JOB_MS=48*60*60*1000, TOKEN_MS=10*60*1000;
const profiles=new Set(['tiny','small','medium']);
const hash=x=>createHash('sha256').update(x).digest('hex');
const fail=(code)=>{const e=new Error(code);e.code=code;throw e};
const isHash=x=>typeof x==='string' && /^[a-f0-9]{64}$/.test(x);
const nonempty=x=>typeof x==='string' && x.length>0 && x.length<=256;
const eq=(a,b)=>{if(!isHash(a)||!isHash(b))return false;return timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'))};
/**
 * Cloud is an injected trusted adapter: signUpload({key,bytes,sha256,expiresSeconds})
 * enforces exact size and checksum; headInput({key}) returns {bytes}; startJob(job)
 * is durable and idempotent by job.id; getJobResult(job) returns pending or a
 * trusted {status:'complete', key, sha256, bytes} / {status:'failed',code};
 * signDownload({key,expiresSeconds}) issues a publisher-only short-lived URL.
 * getQueueDepth() reports approximate queued, delayed and in-flight work.
 * Store implements state-store.mjs get/transact optimistic CAS semantics.
 */
export function createMediaLadderBroker({enabled=false,authorizePublisher,verifySignedParent,store,cloud,clock=()=>Date.now(),limits={}}={}){
 const maxDailyPublisher=limits.maxDailyPublisher??30,maxDailyRoom=limits.maxDailyRoom??100,maxMinutePublisher=limits.maxMinutePublisher??3,maxMinuteRoom=limits.maxMinuteRoom??10;
 const maxDailyJobs=limits.maxDailyJobs??100;
 const maxDailyInputBytes=limits.maxDailyInputBytes??512*1024*1024;
 const maxQueueDepth=limits.maxQueueDepth??10;
 if(enabled && (![authorizePublisher,verifySignedParent,clock].every(x=>typeof x==='function') || !store?.get || !store?.transact || !cloud?.signUpload || !cloud?.headInput || !cloud?.startJob || !cloud?.getJobResult || !cloud?.signDownload || typeof cloud?.getQueueDepth!=='function')) throw new Error('missing required trusted adapters');
 if(![maxDailyPublisher,maxDailyRoom,maxMinutePublisher,maxMinuteRoom,maxDailyJobs,maxDailyInputBytes,maxQueueDepth].every(x=>Number.isSafeInteger(x)&&x>0)) throw new Error('invalid limits');
 const requireOn=()=>{if(!enabled)fail('disabled')};
 async function requireQueueCapacity(){
  const depth=await cloud.getQueueDepth();
  if(!Number.isSafeInteger(depth)||depth<0||depth>=maxQueueDepth)fail('queue_busy');
 }
 async function authorize(ctx,roomId,publisherId){if(await authorizePublisher({publisherContext:ctx,roomId,publisherId})!==true)fail('not_authorized')}
 function credential(job,token,now){if(!nonempty(token)||now>=job.expiresAtMs||now>=job.tokenExpiresAtMs||!eq(hash(token),job.tokenHash))fail('invalid_or_expired_ticket')}
 function urlTTL(job){const seconds=Math.min(300,Math.floor((Math.min(job.tokenExpiresAtMs,job.expiresAtMs)-clock())/1000));if(seconds<1)fail('invalid_or_expired_ticket');return seconds}
 function tokenFor(job){const token=randomBytes(32).toString('base64url');return {token,tokenHash:hash(token),tokenExpiresAtMs:Math.min(clock()+TOKEN_MS,job.expiresAtMs)}}
 async function validJob({publisherContext,jobId,token}){
  requireOn();if(!/^[a-f0-9]{32}$/.test(jobId??''))fail('invalid_ticket');const rec=await store.get('ml:job:'+jobId);if(!rec)fail('invalid_ticket');const job=rec.data;
  await authorize(publisherContext,job.roomId,job.publisherId);credential(job,token,clock());return rec;
 }
 async function createTicket({publisherContext,signedParent,manifest,profile,idempotencyKey,inputSha256,inputBytes}={}){
  requireOn();if(!profiles.has(profile)||!isHash(inputSha256)||!Number.isSafeInteger(inputBytes)||inputBytes<1||inputBytes>MAX_BYTES||!nonempty(idempotencyKey)||typeof manifest!=='string'||Buffer.byteLength(manifest,'utf8')<1||Buffer.byteLength(manifest,'utf8')>65536)fail('invalid_request');
  const parent=await verifySignedParent({publisherContext,signedParent,manifest,inputSha256,inputBytes});
  if(!parent||![parent.roomId,parent.publisherId,parent.parentId,parent.manifestDigest].every(nonempty)||parent.inputSha256!==inputSha256||parent.inputBytes!==inputBytes||!Number.isSafeInteger(parent.expiresAtMs)||parent.expiresAtMs<=clock())fail('invalid_parent');
  if(!isHash(parent.manifestDigest)||hash(Buffer.from(manifest,'utf8'))!==parent.manifestDigest)fail('invalid_manifest');
  if(!Array.isArray(parent.inputObjects)||parent.inputObjects.length<2||parent.inputObjects.length>96||!parent.inputObjects.every(o=>o&&Number.isSafeInteger(o.lengthBytes)&&o.lengthBytes>0&&isHash(o.sha256))||parent.inputObjects.reduce((n,o)=>n+o.lengthBytes,0)!==inputBytes)fail('invalid_parent_objects');
  await authorize(publisherContext,parent.roomId,parent.publisherId);
  const inputObjects=parent.inputObjects.map(({lengthBytes,sha256})=>({lengthBytes,sha256}));
  const fingerprint=hash(JSON.stringify([parent.roomId,parent.publisherId,parent.parentId,parent.manifestDigest,parent.expiresAtMs,profile,inputSha256,inputBytes,inputObjects]));
  const idem='ml:idem:'+hash(JSON.stringify([parent.roomId,parent.publisherId,idempotencyKey]));
  for(let attempt=0;attempt<12;attempt++){
   const now=clock();const old=await store.get(idem);
   if(old&&old.data.expiresAtMs>now){
    if(!eq(old.data.fingerprint,fingerprint))fail('idempotency_conflict');
    const rec=await store.get('ml:job:'+old.data.jobId);if(!rec||rec.data.expiresAtMs<=now)fail('ticket_expired');
    const auth=tokenFor(rec.data), next={...rec.data,tokenHash:auth.tokenHash,tokenExpiresAtMs:auth.tokenExpiresAtMs};
    if(!await store.transact([{key:'ml:job:'+next.id,expected:rec.version,data:next,expiresAtMs:next.expiresAtMs}]))continue;
    const upload=next.status==='created'?await cloud.signUpload({key:next.inputKey,bytes:next.inputBytes,sha256:next.inputSha256,expiresSeconds:urlTTL(next)}):null;
    return {jobId:next.id,token:auth.token,tokenExpiresAtMs:auth.tokenExpiresAtMs,expiresAtMs:next.expiresAtMs,status:next.status,...(upload?{uploadUrl:upload.url,uploadHeaders:upload.headers??{}}:{})};
   }
   const day=Math.floor(now/86400000), pub='ml:quota:pub:'+hash(parent.roomId+'\0'+parent.publisherId)+':'+day, room='ml:quota:room:'+hash(parent.roomId)+':'+day;
   const account='ml:quota:account:'+day;
   const minute=Math.floor(now/60000),pubMinute='ml:rate:pub:'+hash(parent.roomId+'\0'+parent.publisherId)+':'+minute,roomMinute='ml:rate:room:'+hash(parent.roomId)+':'+minute;
   const [p,r,pm,rm,global]=await Promise.all([store.get(pub),store.get(room),store.get(pubMinute),store.get(roomMinute),store.get(account)]);if((p?.data.count??0)>=maxDailyPublisher||(r?.data.count??0)>=maxDailyRoom)fail('quota_exceeded');if((pm?.data.count??0)>=maxMinutePublisher||(rm?.data.count??0)>=maxMinuteRoom)fail('rate_limited');
   const count=(global?.data.count??0)+1,bytes=(global?.data.bytes??0)+inputBytes;
   if(count>maxDailyJobs||bytes>maxDailyInputBytes)fail('quota_exceeded');
   await requireQueueCapacity();
   const id=randomBytes(16).toString('hex'), expiresAtMs=Math.min(now+JOB_MS,parent.expiresAtMs);if(expiresAtMs-now<1000)fail('invalid_parent');let job={id,roomId:parent.roomId,publisherId:parent.publisherId,parentId:parent.parentId,manifestDigest:parent.manifestDigest,inputObjects,profile,inputSha256,inputBytes,inputKey:`inputs/${id}.mp4`,outputKey:`outputs/${id}.mp4`,createdAtMs:now,expiresAtMs,status:'created'};const auth=tokenFor(job);job={...job,tokenHash:auth.tokenHash,tokenExpiresAtMs:auth.tokenExpiresAtMs};
   const end=(day+2)*86400000;
   const ops=[{key:'ml:job:'+id,data:job,expiresAtMs},{key:idem,...(old?{expected:old.version}:{}),data:{jobId:id,fingerprint,expiresAtMs},expiresAtMs},{key:pub,...(p?{expected:p.version}:{}),data:{count:(p?.data.count??0)+1},expiresAtMs:end},{key:room,...(r?{expected:r.version}:{}),data:{count:(r?.data.count??0)+1},expiresAtMs:end},{key:pubMinute,...(pm?{expected:pm.version}:{}),data:{count:(pm?.data.count??0)+1},expiresAtMs:(minute+2)*60000},{key:roomMinute,...(rm?{expected:rm.version}:{}),data:{count:(rm?.data.count??0)+1},expiresAtMs:(minute+2)*60000}];
   ops.push({key:account,expected:global?.version,data:{count,bytes},expiresAtMs:end});
   if(!await store.transact(ops))continue;
   const upload=await cloud.signUpload({key:job.inputKey,bytes:inputBytes,sha256:inputSha256,expiresSeconds:urlTTL(job)});
   return {jobId:id,token:auth.token,tokenExpiresAtMs:auth.tokenExpiresAtMs,expiresAtMs,status:'created',uploadUrl:upload.url,uploadHeaders:upload.headers??{}};
  }fail('contention');
 }
 async function completeTicket(request){
  for(let i=0;i<12;i++){
   const rec=await validJob(request),job=rec.data;
   if(job.status==='created'){
    await requireQueueCapacity();
    const h=await cloud.headInput({key:job.inputKey});if(!h||h.bytes!==job.inputBytes)fail('input_not_ready');
    const next={...job,status:'processing'};if(!await store.transact([{key:'ml:job:'+job.id,expected:rec.version,data:next,expiresAtMs:job.expiresAtMs}]))continue;
    await cloud.startJob(next);return {jobId:job.id,status:'processing'};
   }
   if(job.status==='processing')await cloud.startJob(job); // adapter must be durable and idempotent
   return {jobId:job.id,status:job.status};
  }fail('contention');
 }
 async function pollResult(request){
  const rec=await validJob(request),job=rec.data;if(job.status==='created')return {jobId:job.id,status:'created'};
  const result=await cloud.getJobResult(job);if(!result||result.status==='pending')return {jobId:job.id,status:'processing'};
  if(result.status==='failed')return {jobId:job.id,status:result.code==='not_smaller'?'not-beneficial':'failed'};
  if(result.status!=='complete'||result.key!==job.outputKey||!isHash(result.sha256)||!Number.isSafeInteger(result.bytes)||result.bytes<1||result.bytes>=job.inputBytes)fail('invalid_worker_result');
  const download=await cloud.signDownload({key:job.outputKey,expiresSeconds:urlTTL(job)});return {jobId:job.id,status:'ready',profile:job.profile,sha256:result.sha256,bytes:result.bytes,downloadUrl:download};
 }
 return {createTicket,completeTicket,pollResult};
}

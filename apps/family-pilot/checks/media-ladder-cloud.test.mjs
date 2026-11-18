import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,writeFile,copyFile,stat,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createMediaLadderBroker} from '../infra/media-ladder-broker.mjs';
import {createMediaLadderWorker} from '../infra/media-ladder-worker.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
function memoryStore(){const records=new Map();return {async get(k){const r=records.get(k);return r?structuredClone(r):null},async transact(ops){for(const op of ops){const r=records.get(op.key);if(op.expected===undefined?r!==undefined:r?.version!==op.expected)return false}for(const op of ops)records.set(op.key,{version:(op.expected??0)+1,data:structuredClone(op.data)});return true}}}
function fixture(limits={}){
 let now=1000000,active=true,starts=0,depth=0;const inputSha256='a'.repeat(64),inputBytes=1000;const parent={roomId:'room',publisherId:'publisher',parentId:'parent',manifestDigest:sha('manifest-data'),inputSha256,inputBytes,inputObjects:[{lengthBytes:400,sha256:'1'.repeat(64)},{lengthBytes:600,sha256:'2'.repeat(64)}],expiresAtMs:1000000+48*3600000};const items=new Map();
 const cloud={async signUpload(x){assert.equal(x.bytes,inputBytes);assert.equal(x.sha256,inputSha256);assert.equal(x.expiresSeconds,300);return {url:'private-upload',fields:{}}},async headInput(){return {bytes:inputBytes}},async startJob(j){if(!items.has(j.id)){starts++;items.set(j.id,{status:'pending'})}},async getJobResult(j){return items.get(j.id)},async signDownload({key,expiresSeconds}){assert.match(key,/^outputs\/[a-f0-9]{32}\.mp4$/);assert.equal(expiresSeconds,300);return 'private-download'},async getQueueDepth(){return depth}};
 const scope=context=>context==='publisher-session'?parent:/^room-[a-z]+$/.test(context)?{roomId:context,publisherId:context}:undefined;
 const auth=async({publisherContext,roomId,publisherId})=>{const current=scope(publisherContext);return active&&current?.roomId===roomId&&current.publisherId===publisherId};
 const broker=createMediaLadderBroker({enabled:true,authorizePublisher:auth,verifySignedParent:async({publisherContext})=>({...parent,...scope(publisherContext)}),store:memoryStore(),cloud,clock:()=>now,limits:{maxDailyPublisher:2,maxDailyRoom:3,...limits}});
 const req={publisherContext:'publisher-session',signedParent:'signed',manifest:'manifest-data',profile:'tiny',idempotencyKey:'unique',inputSha256,inputBytes};
 return {broker,req,items,clock:n=>now+=n,disable:()=>active=false,starts:()=>starts,queue:n=>depth=n};
}
test('disabled by default and all trusted adapters required',async()=>{await assert.rejects(createMediaLadderBroker().createTicket({}),/disabled/);assert.throws(()=>createMediaLadderBroker({enabled:true}),/missing/)});
test('ticket binds source and parent, authorizes every operation, and handles idempotency',async()=>{
 const f=fixture();await assert.rejects(f.broker.createTicket({...f.req,inputSha256:'b'.repeat(64)}),/invalid_parent/);await assert.rejects(f.broker.createTicket({...f.req,manifest:'tampered'}),/invalid_manifest/);const a=await f.broker.createTicket(f.req);assert.equal(a.uploadUrl,'private-upload');assert.equal(a.expiresAtMs,1000000+48*3600000);assert.equal(a.tokenExpiresAtMs,1000000+600000);
 await assert.rejects(f.broker.createTicket({...f.req,profile:'small'}),/idempotency_conflict/);const again=await f.broker.createTicket(f.req);assert.equal(again.jobId,a.jobId);await assert.rejects(f.broker.completeTicket({publisherContext:'publisher-session',jobId:a.jobId,token:a.token}),/invalid_or_expired_ticket/);
 const request={publisherContext:'publisher-session',jobId:a.jobId,token:again.token};await f.broker.completeTicket(request);await f.broker.completeTicket(request);assert.equal(f.starts(),1);assert.equal((await f.broker.pollResult(request)).status,'processing');
 f.items.set(a.jobId,{status:'complete',key:`outputs/${a.jobId}.mp4`,sha256:'b'.repeat(64),bytes:500});assert.equal((await f.broker.pollResult(request)).downloadUrl,'private-download');f.disable();await assert.rejects(f.broker.pollResult(request),/not_authorized/);
});
test('expiry, quota, incorrect result, and foreign user cannot obtain URLs',async()=>{
 const f=fixture();const a=await f.broker.createTicket(f.req);await assert.rejects(f.broker.completeTicket({publisherContext:'other',jobId:a.jobId,token:a.token}),/not_authorized/);await f.broker.createTicket({...f.req,idempotencyKey:'other'});await assert.rejects(f.broker.createTicket({...f.req,idempotencyKey:'third'}),/quota_exceeded/);
 await f.broker.completeTicket({publisherContext:'publisher-session',jobId:a.jobId,token:a.token});f.items.set(a.jobId,{status:'complete',key:'outputs/other.mp4',sha256:'b'.repeat(64),bytes:10});await assert.rejects(f.broker.pollResult({publisherContext:'publisher-session',jobId:a.jobId,token:a.token}),/invalid_worker_result/);f.clock(600001);await assert.rejects(f.broker.pollResult({publisherContext:'publisher-session',jobId:a.jobId,token:a.token}),/invalid_or_expired_ticket/);
});
test('real worker verifies source and packet-copy integrity, rejects oversize and forged hash',async(t)=>{
 try{execFileSync('ffmpeg',['-version'],{stdio:'ignore'});execFileSync('ffprobe',['-version'],{stdio:'ignore'})}catch{t.skip('ffmpeg and ffprobe required');return}
 const dir=await mkdtemp(join(tmpdir(),'media-ladder-test-'));
 try{
  const source=join(dir,'source.mp4');execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=640x360:rate=30','-f','lavfi','-i','sine=frequency=1000:sample_rate=48000','-t','4','-c:v','libx264','-preset','veryfast','-b:v','1200k','-c:a','aac','-b:a','96k','-y',source],{timeout:30000});
  const data=await readFile(source), id='1'.repeat(32);let uploaded=null;const storage={async head(){return {bytes:data.length}},async download({path}){await writeFile(path,data)},async putIfAbsent({path,...meta}){assert.equal(uploaded,null);uploaded={...meta,data:await readFile(path)}}};
  const run=createMediaLadderWorker({storage,ffmpeg:'ffmpeg',ffprobe:'ffprobe'});const job={id,inputKey:`inputs/${id}.mp4`,outputKey:`outputs/${id}.mp4`,inputSha256:sha(data),inputBytes:data.length,inputObjects:[{lengthBytes:Math.floor(data.length/2),sha256:sha(data.subarray(0,Math.floor(data.length/2)))},{lengthBytes:data.length-Math.floor(data.length/2),sha256:sha(data.subarray(Math.floor(data.length/2)))}],profile:'tiny'};
  await assert.rejects(run({...job,inputSha256:'b'.repeat(64)}),/input_integrity/);await assert.rejects(run({...job,inputObjects:[{...job.inputObjects[0],sha256:'b'.repeat(64)},job.inputObjects[1]]}),/parent_object_integrity/);await assert.rejects(run({...job,inputBytes:32*1024*1024+1}),/invalid_job/);await assert.rejects(run({...job,outputKey:'outputs/else.mp4'}),/invalid_job/);
  const result=await run(job);assert.equal(result.status,'complete');assert.ok(result.bytes<data.length);assert.equal(result.sha256,sha(uploaded.data));const p=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_name,width,height,avg_frame_rate','-of','json',join(dir,'source.mp4')]));assert.equal(p.streams[0].codec_name,'h264');
 }finally{await rm(dir,{recursive:true,force:true})}
});
test('worker rejects changed audio packets before storing output and uses file-only protocols',async()=>{
 const source=Buffer.alloc(2000,1),id='3'.repeat(32);let stored=false,probes=0,packetReads=0;const storage={async head(){return {bytes:source.length}},async download({path}){await writeFile(path,source)},async putIfAbsent(){stored=true}};
 const execute=async(file,args)=>{assert.ok(Array.isArray(args));assert.deepEqual(args.slice(args.indexOf('-protocol_whitelist'),args.indexOf('-protocol_whitelist')+2),['-protocol_whitelist','file,pipe']);if(file==='ffmpeg'){await writeFile(args.at(-1),Buffer.alloc(500));return ''}if(args.includes('-show_packets')){packetReads++;return JSON.stringify({packets:[{pts_time:'0.000000',dts_time:'0.000000',duration_time:'0.021333',data_hash:packetReads===1?'SHA256:original':'SHA256:changed'}]})}probes++;return JSON.stringify({format:{duration:'4'},streams:[{codec_type:'video',codec_name:'h264',width:probes===1?640:320,height:probes===1?360:180,duration:'4'},{codec_type:'audio',codec_name:'aac'}]})};
 const run=createMediaLadderWorker({storage,execute,ffmpeg:'ffmpeg',ffprobe:'ffprobe'});await assert.rejects(run({id,inputKey:`inputs/${id}.mp4`,outputKey:`outputs/${id}.mp4`,inputSha256:sha(source),inputBytes:source.length,inputObjects:[{lengthBytes:1000,sha256:sha(source.subarray(0,1000))},{lengthBytes:1000,sha256:sha(source.subarray(1000))}],profile:'tiny'}),/audio_integrity/);assert.equal(stored,false);
});
test('concurrent repeated ticket creation charges quota once and rotates bearer',async()=>{
 const f=fixture();const [a,b]=await Promise.all([f.broker.createTicket(f.req),f.broker.createTicket(f.req)]);assert.equal(a.jobId,b.jobId);await f.broker.createTicket({...f.req,idempotencyKey:'second'});await assert.rejects(f.broker.createTicket({...f.req,idempotencyKey:'third'}),/quota_exceeded/);
});
test('account-wide daily ticket quota is atomic across publishers and lets a winner retry',async()=>{
 const f=fixture({maxDailyJobs:1});
 const requests=['room-one','room-two'].map(publisherContext=>({...f.req,publisherContext}));
 const results=await Promise.allSettled(requests.map(request=>f.broker.createTicket(request)));
 const winner=results.findIndex(result=>result.status==='fulfilled');
 assert.notEqual(winner,-1);
 assert.equal(results[1-winner].status,'rejected');
 assert.match(results[1-winner].reason.message,/quota_exceeded/);
 const retry=await f.broker.createTicket(requests[winner]);
 assert.equal(retry.jobId,results[winner].value.jobId);
 f.clock(86400000);
 await f.broker.createTicket(requests[1-winner]);
});
test('account-wide daily input-byte quota counts reserved bytes even before upload',async()=>{
 const f=fixture({maxDailyInputBytes:2000});
 await f.broker.createTicket({...f.req,publisherContext:'room-one'});
 await f.broker.createTicket({...f.req,publisherContext:'room-two'});
 await assert.rejects(f.broker.createTicket({...f.req,publisherContext:'room-three'}),/quota_exceeded/);
});
test('queue pressure prevents new uploads and dispatch but retains previously admitted tickets',async()=>{
 const f=fixture({maxQueueDepth:2,maxDailyJobs:1});
 f.queue(2);
 await assert.rejects(f.broker.createTicket(f.req),/queue_busy/);
 f.queue(1);
 const ticket=await f.broker.createTicket(f.req);
 f.queue(2);
 const renewed=await f.broker.createTicket(f.req);
 assert.equal(renewed.jobId,ticket.jobId);
 const request={publisherContext:f.req.publisherContext,jobId:renewed.jobId,token:renewed.token};
 await assert.rejects(f.broker.completeTicket(request),/queue_busy/);
 assert.equal((await f.broker.pollResult(request)).status,'created');
 assert.equal(f.starts(),0);
 f.queue(0);
 await f.broker.completeTicket(request);
 f.queue(2);
 await f.broker.completeTicket(request);
 assert.equal(f.starts(),1);
});
test('AWS queue pressure includes visible, in-flight and delayed messages',async()=>{
 const {createAwsMediaLadderCloud}=await import('../infra/media-ladder-aws.mjs');
 class GetQueueAttributesCommand{constructor(input){this.input=input}}
 const names=['ApproximateNumberOfMessages','ApproximateNumberOfMessagesNotVisible','ApproximateNumberOfMessagesDelayed'];
 const attributes=Object.fromEntries(names.map((name,i)=>[name,String(i+1)]));
 const sqs={async send(command){assert.ok(command instanceof GetQueueAttributesCommand);assert.deepEqual(command.input,{QueueUrl:'private-queue',AttributeNames:names});return {Attributes:attributes}}};
 const cloud=await createAwsMediaLadderCloud({region:'eu-west-2',bucket:'private',queueUrl:'private-queue',resultTable:'results',clients:{s3:{},sqs,ddb:{}},modules:[{},{GetQueueAttributesCommand},{},{}]});
 assert.equal(await cloud.getQueueDepth(),6);
 delete attributes[names[1]];
 await assert.rejects(cloud.getQueueDepth(),/invalid queue depth/);
});
test('AWS FIFO adapter strips bearer secrets and outbox dispatches only processing jobs',async()=>{
 const {createAwsMediaLadderCloud}=await import('../infra/media-ladder-aws.mjs');const {createMediaLadderOutbox}=await import('../infra/media-ladder-dispatch-handler.mjs');class Cmd{constructor(input){this.input=input}};const sent=[];const mod={PutObjectCommand:Cmd,HeadObjectCommand:Cmd,GetObjectCommand:Cmd,SendMessageCommand:Cmd,GetItemCommand:Cmd};const cloud=await createAwsMediaLadderCloud({region:'eu-west-2',bucket:'private',queueUrl:'private-queue',resultTable:'results',clients:{s3:{send:async()=>({ContentLength:42})},sqs:{send:async c=>sent.push(c.input)},ddb:{send:async()=>({})}},modules:[mod,mod,mod,{getSignedUrl:async()=> 'signed-url'}]});
 const id='2'.repeat(32),job={id,inputKey:`inputs/${id}.mp4`,outputKey:`outputs/${id}.mp4`,inputSha256:'a'.repeat(64),inputBytes:42,inputObjects:[],profile:'tiny',expiresAtMs:9000,tokenHash:'secret',roomId:'private-room',status:'processing'};const dispatch=createMediaLadderOutbox({cloud,clock:()=>1000});await dispatch({Records:[{dynamodb:{NewImage:{pk:{S:`ml:job:${id}`},data:{S:JSON.stringify(job)}}}},{dynamodb:{NewImage:{pk:{S:'other'},data:{S:'{}'}}}}]});assert.equal(sent.length,1);assert.equal(sent[0].MessageDeduplicationId,id);assert.equal(sent[0].MessageGroupId,'media-ladder');const message=JSON.parse(sent[0].MessageBody);assert.equal(message.id,id);assert.equal(message.tokenHash,undefined);assert.equal(message.roomId,undefined);
});
test('only sub-millisecond rounding of the final AAC packet duration is tolerated',async()=>{
 const source=Buffer.alloc(2000,1),id='4'.repeat(32),objects=[{lengthBytes:1000,sha256:sha(source.subarray(0,1000))},{lengthBytes:1000,sha256:sha(source.subarray(1000))}];
 async function trial(duration){let reads=0,probes=0,stored=false;const storage={async head(){return {bytes:source.length}},async download({path}){await writeFile(path,source)},async putIfAbsent(){stored=true}};const execute=async(file,args)=>{if(file==='ffmpeg'){await writeFile(args.at(-1),Buffer.alloc(500));return ''}if(args.includes('-show_packets'))return JSON.stringify({packets:[{pts_time:'0.000',dts_time:'0.000',duration_time:++reads===1?'0.021333':duration,data_hash:'SHA256:same'}]});probes++;return JSON.stringify({format:{duration:'4'},streams:[{codec_type:'video',codec_name:'h264',width:probes===1?640:320,height:probes===1?360:180,duration:'4'},{codec_type:'audio',codec_name:'aac'}]})};const run=createMediaLadderWorker({storage,execute,ffmpeg:'ffmpeg',ffprobe:'ffprobe'});const result=run({id,inputKey:`inputs/${id}.mp4`,outputKey:`outputs/${id}.mp4`,inputSha256:sha(source),inputBytes:source.length,inputObjects:objects,profile:'tiny'});return {result,get stored(){return stored}}}
 const ok=await trial('0.022000');await ok.result;assert.equal(ok.stored,true);const bad=await trial('0.023000');await assert.rejects(bad.result,/audio_integrity/);assert.equal(bad.stored,false);
});

import {createWriteStream,createReadStream} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import {Transform} from 'node:stream';
import {randomBytes} from 'node:crypto';
import {createMediaLadderWorker} from './media-ladder-worker.mjs';

export async function createAwsWorkerHandler({region,bucket,resultTable,ffmpeg='/opt/bin/ffmpeg',ffprobe='/opt/bin/ffprobe',clients,modules,clock=()=>Date.now()}={}){
 if(!region||!bucket||!resultTable)throw Error('missing AWS ladder worker configuration');
 const [s3m,dbm]=modules??await Promise.all([import('@aws-sdk/client-s3'),import('@aws-sdk/client-dynamodb')]);const s3=clients?.s3??new s3m.S3Client({region}),db=clients?.ddb??new dbm.DynamoDBClient({region});
 const storage={
  async head({key}){const r=await s3.send(new s3m.HeadObjectCommand({Bucket:bucket,Key:key}));return {bytes:r.ContentLength}},
  async download({key,path,maxBytes}){const r=await s3.send(new s3m.GetObjectCommand({Bucket:bucket,Key:key}));if(r.ContentLength!==maxBytes)throw Error('input_size_mismatch');let seen=0;const bounded=new Transform({transform(chunk,enc,cb){seen+=chunk.length;if(seen>maxBytes)cb(Error('input_size_mismatch'));else cb(null,chunk)}});await pipeline(r.Body,bounded,createWriteStream(path,{flags:'wx',mode:0o600}));if(seen!==maxBytes)throw Error('input_size_mismatch')},
  async putIfAbsent({key,path,bytes,sha256,inputSha256,profile}){
   try{await s3.send(new s3m.PutObjectCommand({Bucket:bucket,Key:key,Body:createReadStream(path),ContentLength:bytes,ContentType:'video/mp4',IfNoneMatch:'*',ChecksumSHA256:Buffer.from(sha256,'hex').toString('base64'),Metadata:{sha256,inputsha256:inputSha256,profile}}));return {bytes,sha256}}
   catch(e){if(e.$metadata?.httpStatusCode!==412&&e.name!=='PreconditionFailed')throw e;const r=await s3.send(new s3m.HeadObjectCommand({Bucket:bucket,Key:key}));if(r.Metadata?.inputsha256!==inputSha256||r.Metadata?.profile!==profile||!/^[a-f0-9]{64}$/.test(r.Metadata?.sha256??''))throw Error('existing_output_invalid');return {bytes:r.ContentLength,sha256:r.Metadata.sha256}}
  }
 };
 const work=createMediaLadderWorker({storage,ffmpeg,ffprobe,clock});
 const terminal=new Set(['invalid_job','input_size_mismatch','input_integrity','parent_object_integrity','invalid_media','invalid_output','video_timing','audio_integrity','not_smaller','existing_output_invalid']);
 return async function(event,context){
  if(!Array.isArray(event?.Records)||event.Records.length!==1)throw Error('exactly one queued job required');
  const job=JSON.parse(event.Records[0].body);if(!/^[a-f0-9]{32}$/.test(job?.id??''))throw Error('invalid job id');const now=clock();if(!Number.isSafeInteger(job.expiresAtMs)||job.expiresAtMs<=now) return;
  const lease=randomBytes(16).toString('hex');
  try{await db.send(new dbm.UpdateItemCommand({TableName:resultTable,Key:{id:{S:job.id}},UpdateExpression:'SET #s = :processing, leaseUntil = :until, leaseToken = :token, expiresAt = :expiry',ConditionExpression:'attribute_not_exists(id) OR (#s = :processing AND leaseUntil < :now)',ExpressionAttributeNames:{'#s':'status'},ExpressionAttributeValues:{':processing':{S:'processing'},':until':{N:String(now+110000)},':token':{S:lease},':now':{N:String(now)},':expiry':{N:String(Math.ceil(job.expiresAtMs/1000))}}}))}
  catch(e){if(e.name!=='ConditionalCheckFailedException')throw e;const r=await db.send(new dbm.GetItemCommand({TableName:resultTable,Key:{id:{S:job.id}},ConsistentRead:true}));if(['complete','failed'].includes(r.Item?.status?.S))return;throw Error('job lease active')}
  let result;try{result=await work(job,context)}catch(e){if(!terminal.has(e.code??e.message))throw e;result={status:'failed',code:e.code??e.message}}
  const values={':s':{S:result.status},':token':{S:lease},':result':{S:result.status==='complete'?JSON.stringify({key:result.key,sha256:result.sha256,bytes:result.bytes}):JSON.stringify({code:result.code})}};
  // Stored JSON is internal; result reader validates its shape before issuing URL.
  await db.send(new dbm.UpdateItemCommand({TableName:resultTable,Key:{id:{S:job.id}},UpdateExpression:'SET #s = :s, #r = :result REMOVE leaseUntil, leaseToken',ConditionExpression:'leaseToken = :token AND #s = :processing',ExpressionAttributeNames:{'#s':'status','#r':'result'},ExpressionAttributeValues:{...values,':processing':{S:'processing'}}}));
 };
}
let handlerPromise;
export async function handler(event,context){handlerPromise??=createAwsWorkerHandler({region:process.env.AWS_REGION,bucket:process.env.MEDIA_LADDER_BUCKET,resultTable:process.env.MEDIA_LADDER_RESULT_TABLE,ffmpeg:process.env.MEDIA_LADDER_FFMPEG??'/opt/bin/ffmpeg',ffprobe:process.env.MEDIA_LADDER_FFPROBE??'/opt/bin/ffprobe'});return (await handlerPromise)(event,context)}

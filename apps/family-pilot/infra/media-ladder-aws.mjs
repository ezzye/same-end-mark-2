/** AWS adapters. No client-selected bucket or URL. IAM must limit writes to inputs/
 * for the broker and outputs/ for the worker. The SQS event mapping has batch 1,
 * and the result ledger is writable only by the worker. */
export async function createAwsMediaLadderCloud({region,bucket,queueUrl,resultTable,clients,modules}={}){
 if(!region||!bucket||!queueUrl||!resultTable)throw new Error('missing AWS ladder configuration');
 const [s3mod,sqsmod,ddbmod,presign]=modules??await Promise.all([import('@aws-sdk/client-s3'),import('@aws-sdk/client-sqs'),import('@aws-sdk/client-dynamodb'),import('@aws-sdk/s3-request-presigner')]);
 const s3=clients?.s3??new s3mod.S3Client({region}),sqs=clients?.sqs??new sqsmod.SQSClient({region}),ddb=clients?.ddb??new ddbmod.DynamoDBClient({region});
 const validKey=(key,prefix)=>{if(!new RegExp(`^${prefix}/[a-f0-9]{32}\\.mp4$`).test(key))throw new Error('invalid key')};
 return {
  async signUpload({key,bytes,sha256,expiresSeconds}){
   validKey(key,'inputs');if(!Number.isSafeInteger(bytes)||bytes<1||bytes>32*1024*1024||!/^[a-f0-9]{64}$/.test(sha256)||expiresSeconds<1||expiresSeconds>300)throw new Error('invalid upload');
   const checksum=Buffer.from(sha256,'hex').toString('base64');const cmd=new s3mod.PutObjectCommand({Bucket:bucket,Key:key,ContentLength:bytes,ChecksumSHA256:checksum,IfNoneMatch:'*',ContentType:'video/mp4'});
   const url=await presign.getSignedUrl(s3,cmd,{expiresIn:expiresSeconds,unhoistableHeaders:new Set(['x-amz-checksum-sha256'])});return {url,headers:{'if-none-match':'*','x-amz-checksum-sha256':checksum,'content-type':'video/mp4'}};
  },
  async headInput({key}){validKey(key,'inputs');try{const r=await s3.send(new s3mod.HeadObjectCommand({Bucket:bucket,Key:key}));return {bytes:r.ContentLength}}catch(e){if(e.$metadata?.httpStatusCode===404||e.name==='NotFound'||e.name==='NoSuchKey')return null;throw e}},
  async getQueueDepth(){
   const names=['ApproximateNumberOfMessages','ApproximateNumberOfMessagesNotVisible','ApproximateNumberOfMessagesDelayed'];
   const result=await sqs.send(new sqsmod.GetQueueAttributesCommand({QueueUrl:queueUrl,AttributeNames:names}));
   const counts=names.map(name=>result.Attributes?.[name]);
   if(!counts.every(count=>typeof count==='string'&&/^\d+$/.test(count)&&Number.isSafeInteger(Number(count))))throw Error('invalid queue depth');
   return counts.reduce((depth,count)=>depth+Number(count),0);
  },
  async startJob(job){
   if(!/^[a-f0-9]{32}$/.test(job.id)||job.inputKey!==`inputs/${job.id}.mp4`||job.outputKey!==`outputs/${job.id}.mp4`)throw new Error('invalid job');
   // Strip room, publisher, bearer hash and other coordinator metadata from queue.
   const {id,inputKey,outputKey,inputSha256,inputBytes,inputObjects,profile,expiresAtMs}=job;
   await sqs.send(new sqsmod.SendMessageCommand({QueueUrl:queueUrl,MessageGroupId:'media-ladder',MessageDeduplicationId:id,MessageBody:JSON.stringify({id,inputKey,outputKey,inputSha256,inputBytes,inputObjects,profile,expiresAtMs})}));
  },
  async getJobResult(job){
   const r=await ddb.send(new ddbmod.GetItemCommand({TableName:resultTable,Key:{id:{S:job.id}},ConsistentRead:true}));if(!r.Item||r.Item.status?.S==='processing')return {status:'pending'};
   if(r.Item.status?.S==='complete'){const x=JSON.parse(r.Item.result.S);return {status:'complete',key:x.key,sha256:x.sha256,bytes:x.bytes}}
   if(r.Item.status?.S==='failed'){const x=JSON.parse(r.Item.result.S);return {status:'failed',code:x.code??'processing_failed'}}throw new Error('invalid result ledger');
  },
  async signDownload({key,expiresSeconds}){validKey(key,'outputs');if(expiresSeconds<1||expiresSeconds>300)throw new Error('invalid expiry');return presign.getSignedUrl(s3,new s3mod.GetObjectCommand({Bucket:bucket,Key:key}),{expiresIn:expiresSeconds})}
 };
}

/** DynamoDB Stream outbox for the shared coordinator state table. Configure the
 * table stream with NEW_IMAGE and a batch-size-one event mapping. A committed
 * ml:job processing state is durably retried into the FIFO queue even when the
 * coordinator dies after its CAS and before startJob. Unrelated state is ignored.
 */
import {createAwsMediaLadderCloud} from './media-ladder-aws.mjs';
export function createMediaLadderOutbox({cloud,clock=()=>Date.now()}){
 if(!cloud?.startJob)throw Error('missing cloud adapter');
 return async event=>{for(const record of event.Records??[]){const image=record.dynamodb?.NewImage;if(!image?.pk?.S?.startsWith('ml:job:')||!image.data?.S)continue;const job=JSON.parse(image.data.S);if(job.status!=='processing'||!Number.isSafeInteger(job.expiresAtMs)||job.expiresAtMs<=clock())continue;await cloud.startJob(job)}};
}
let outbox;
export async function handler(event){outbox??=createAwsMediaLadderCloud({region:process.env.AWS_REGION,bucket:process.env.MEDIA_LADDER_BUCKET,queueUrl:process.env.MEDIA_LADDER_QUEUE_URL,resultTable:process.env.MEDIA_LADDER_RESULT_TABLE}).then(cloud=>createMediaLadderOutbox({cloud}));return (await outbox)(event)}

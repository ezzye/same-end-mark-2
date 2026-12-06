import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import test from 'node:test';
import {CHAT_ROOM_PROFILE} from '../room-profile.mjs';
import {roomStorageKey} from '../room-storage-key.mjs';
import {openaiGrantBlockKey,reserveAiCredit} from '../infra/ai-credit-budget.mjs';
import {makeProgrammeTranscriptionHandler,PROGRAMME_TRANSCRIPTION_PATH} from '../infra/programme-transcription.mjs';
import {makeAdapter} from '../infra/aws-control.mjs';

const origin='https://same-end.example',preview='https://preview.example';
const roomId='R'.repeat(22),sourceKey='S'.repeat(43),hostToken='H'.repeat(43),requestId='Q'.repeat(43);
const start=Date.UTC(2026,11,6,12),dayMs=86_400_000,rate=16_000;
const digest=value=>createHash('sha256').update(value).digest('hex');
const roomKey=roomStorageKey(roomId);
const creditKey='AI_CREDIT_GRANT#'+digest('synthetic-test-grant');
const dayKey=ms=>`AI_TRANSCRIBE_ROOM#${Math.floor(ms/dayMs)}#${roomId}`;
const response=result=>Response.json(result);

function wave(samples=10*rate){
 const wav=Buffer.alloc(44+samples*2);
 wav.write('RIFF'); wav.writeUInt32LE(wav.length-8,4); wav.write('WAVEfmt ',8); wav.writeUInt32LE(16,16);
 wav.writeUInt16LE(1,20); wav.writeUInt16LE(1,22); wav.writeUInt32LE(rate,24); wav.writeUInt32LE(rate*2,28);
 wav.writeUInt16LE(2,32); wav.writeUInt16LE(16,34); wav.write('data',36); wav.writeUInt32LE(wav.length-44,40);
 return wav;
}

function fixture({fetchImpl,grantOptions,room:roomOverrides={},...options}={}){
 let time=start, beforeCommit, afterCommit;
 const rows=new Map(),calls=[];
 const store={
  async get(key){return structuredClone(rows.get(key)??null);},
  async transact(operations){
   beforeCommit?.(operations);
   if(operations.some(op=>rows.get(op.key)?.version!==op.expected))return false;
   for(const op of operations)if(!op.check)rows.set(op.key,{version:(op.expected??0)+1,data:structuredClone(op.data),expiresAtMs:op.expiresAtMs});
   afterCommit?.(operations);
   return true;
  },
 };
 const set=(key,data)=>rows.set(key,{version:(rows.get(key)?.version??0)+1,data});
 const room={roomId,sourceKey,profile:CHAT_ROOM_PROFILE,started:true,expiresAtMs:start+2*dayMs,hostHash:digest(hostToken),members:{live:{role:'host',ready:true}},...roomOverrides};
 set(roomKey,room);
 const grant={id:'synthetic-test-grant',startMs:start-dayMs,endMs:start+3*dayMs,budgetMicroUsd:100_000,...grantOptions};
 const handle=makeProgrammeTranscriptionHandler({store,grant,mode:'free-only',apiKey:'fixture-only',origin,additionalFrontendOrigins:[preview],now:()=>time,
  fetchImpl:async(url,request)=>{calls.push({url,request});return fetchImpl?fetchImpl(url,request):response({text:' The keeper tips it wide. '});},...options});
 const upload=({headers={},id=requestId,samples,bytes=wave(samples),...event}={})=>handle({rawPath:PROGRAMME_TRANSCRIPTION_PATH,
  requestContext:{http:{method:'POST'}},headers:{Origin:origin,Authorization:`Bearer ${hostToken}`,'Content-Type':'audio/wav',
   'X-Room-Id':roomId,'X-Source-Key':sourceKey,'X-Request-Id':id,...headers},isBase64Encoded:true,body:bytes.toString('base64'),...event});
 return {handle,upload,rows,calls,store,grant,room,set,clock:ms=>{time=ms;},beforeCommit:hook=>{beforeCommit=hook;},afterCommit:hook=>{afterCommit=hook;}};
}

const body=reply=>JSON.parse(reply.body);
const code=reply=>body(reply).code;

test('coordinator advertises only the explicit free-credit mode and keeps the existing AI origin',async()=>{
 const options={store:{},post:()=>{},disconnect:()=>{},secret:'K'.repeat(43),signalUrl:'wss://signal.example',
  commentary:{url:'https://fixture.lambda-url.eu-west-1.on.aws/',available:true}};
 const request={rawPath:'/api/config',requestContext:{domainName:new URL(origin).host,http:{method:'GET'}}};
 assert.equal(body(await makeAdapter(options)(request)).transcription,undefined);
 assert.equal(body(await makeAdapter({...options,programmeTranscriptionMode:'paid-capped'})(request)).transcription,undefined);
 const reply=await makeAdapter({...options,programmeTranscriptionMode:'free-only'})(request);
 assert.deepEqual(body(reply).transcription,{available:true,url:'https://fixture.lambda-url.eu-west-1.on.aws/api/transcription',maxDurationMs:15_000});
 assert.match(reply.headers['Content-Security-Policy'],/https:\/\/fixture\.lambda-url\.eu-west-1\.on\.aws/);
});

test('preflight permits the declared upload headers only on an approved origin',async()=>{
 const f=fixture();
 const event={rawPath:PROGRAMME_TRANSCRIPTION_PATH,requestContext:{http:{method:'OPTIONS'}},headers:{origin:preview,
  'access-control-request-method':'POST','access-control-request-headers':'Content-Type, Authorization, X-Room-Id, X-Source-Key, X-Request-Id'}};
 const allowed=await f.handle(event);
 assert.equal(allowed.statusCode,204);
 assert.equal(allowed.body,'');
 assert.equal(allowed.headers['Access-Control-Allow-Origin'],preview);
 assert.equal(allowed.headers['Access-Control-Allow-Headers'],'authorization, content-type, x-room-id, x-source-key, x-request-id');
 assert.equal((await f.handle({...event,headers:{...event.headers,origin:'https://other.example'}})).statusCode,403);
 assert.equal((await f.handle({...event,headers:{...event.headers,'access-control-request-headers':'cookie'}})).statusCode,403);
 assert.deepEqual(f.calls,[]);
});

test('authorizes the ready host of the current source, the durable epoch or a reserved slot',async()=>{
 const f=fixture();
 assert.equal((await f.upload({headers:{Origin:'https://unapproved.example'}})).statusCode,403);
 assert.equal((await f.upload({headers:{Authorization:''}})).statusCode,401);
 assert.equal((await f.upload({headers:{Authorization:`Bearer ${'V'.repeat(43)}`}})).statusCode,403);
 assert.equal((await f.upload({headers:{'X-Source-Key':'T'.repeat(43)}})).statusCode,403);
 assert.equal((await f.upload({headers:{'X-Room-Id':'X'.repeat(22)}})).statusCode,403);
 f.set(roomKey,{...f.room,members:{host:{role:'host',ready:false},viewer:{role:'viewer',ready:true}}});
 assert.equal((await f.upload()).statusCode,403);
 f.set(roomKey,{...f.room,expiresAtMs:start});
 assert.equal((await f.upload()).statusCode,403);
 f.set(roomKey,{...f.room,pageEpoch:true});
 f.set('NOTE#SITE',{rooms:{[roomId]:{closed:true}}});
 assert.equal((await f.upload()).statusCode,403);
 f.set('NOTE#SITE',{rooms:{[roomId]:{closed:false}}});
 assert.equal((await f.upload()).statusCode,200);
 const slotId='32-'+roomId;
 f.set(roomStorageKey(slotId),{...f.room,roomId:slotId});
 assert.equal((await f.upload({headers:{'X-Room-Id':slotId}})).statusCode,200);
 assert.equal(f.calls.length,2);
});

test('rejects oversized, undersized, non-canonical and falsely declared audio before reservations',async()=>{
 const f=fixture();
 assert.equal((await f.upload({samples:15*rate+1})).statusCode,413);
 assert.equal((await f.upload({samples:rate-1})).statusCode,400);
 assert.equal((await f.upload({bytes:Buffer.from('not a waveform')})).statusCode,400);
 assert.equal((await f.upload({body:wave().toString('base64').replace(/=$/,'')})).statusCode,400);
 assert.equal((await f.upload({isBase64Encoded:false})).statusCode,400);
 assert.equal((await f.upload({headers:{'Content-Type':'video/webm'}})).statusCode,415);
 assert.equal((await f.upload({headers:{'content-encoding':'gzip'}})).statusCode,415);
 assert.equal((await f.upload({queryStringParameters:{roomId},rawQueryString:`roomId=${roomId}`})).statusCode,400);
 const stereo=wave(); stereo.writeUInt16LE(2,22);
 assert.equal((await f.upload({bytes:stereo})).statusCode,400);
 const truncatedHeader=wave();truncatedHeader.writeUInt32LE(64,40);
 assert.equal((await f.upload({bytes:truncatedHeader})).statusCode,400);
 assert.deepEqual(f.calls,[]);
 assert.equal(f.rows.has(creditKey),false);
});

test('sends only canonical audio and provider parameters, returns coarse text and stores only quota metadata',async()=>{
 const f=fixture();
 const bytes=wave(10*rate+80);
 bytes.writeInt16LE(27_000,44);
 assert.deepEqual(body(await f.upload({bytes})),{requestId,model:'gpt-transcribe',text:'The keeper tips it wide.'});
 const [{url,request}]=f.calls;
 assert.equal(url,'https://api.openai.com/v1/audio/transcriptions');
 assert.equal(request.method,'POST');
 assert.equal(request.redirect,'error');
 assert.deepEqual([...request.body.keys()],['file','model','response_format','languages[]']);
 assert.equal(request.body.get('file').name,'programme.wav');
 assert.equal(request.body.get('file').type,'audio/wav');
 assert.deepEqual(Buffer.from(await request.body.get('file').arrayBuffer()),bytes);
 assert.equal(request.body.get('model'),'gpt-transcribe');
 assert.equal(request.body.get('languages[]'),'en');
 assert.equal(f.rows.get(creditKey).data.reservedMicroUsd,11*75);
 assert.deepEqual(f.rows.get(dayKey(start)).data,{samples:160080});
 const claim=f.rows.get(`AI_TRANSCRIBE_REQ#${roomId}#${digest(requestId)}`);
 assert.deepEqual(claim.data,{reservedAtMs:start});
 assert.ok(claim.expiresAtMs>=f.room.expiresAtMs);
 const rows=JSON.stringify([...f.rows]);
 for(const privateValue of [hostToken,requestId,bytes.toString('base64'),'The keeper tips it wide.'])assert.equal(rows.includes(privateValue),false);
});

test('optional Whisper returns provider word offsets and keeps language and reservation pricing explicit',async()=>{
 const f=fixture({model:'whisper-1',fetchImpl:()=>response({text:'Cup final',words:[{word:'Cup',start:0.18,end:0.29},{word:' final',start:0.29,end:0.61}]})});
 assert.deepEqual(body(await f.upload()),{requestId,text:'Cup final',model:'whisper-1',words:[{text:'Cup',startMs:180,endMs:290},{text:'final',startMs:290,endMs:610}]});
 assert.equal(f.calls[0].request.body.get('language'),'en');
 assert.equal(f.calls[0].request.body.get('response_format'),'verbose_json');
 assert.equal(f.calls[0].request.body.get('timestamp_granularities[]'),'word');
 assert.equal(f.rows.get(creditKey).data.reservedMicroUsd,1000);
});

test('two in-flight copies of an upload make one provider call and one financial reservation',async()=>{
 const f=fixture();
 const replies=await Promise.all([f.upload(),f.upload()]);
 assert.deepEqual(replies.map(reply=>reply.statusCode).sort(),[200,409]);
 assert.equal(code(replies.find(reply=>reply.statusCode===409)),'TRANSCRIPTION_DUPLICATE');
 assert.equal(f.calls.length,1);
 assert.equal(f.rows.get(creditKey).data.reservedMicroUsd,750);
});

test('concurrent requests respect the two-hour room allowance and the UTC reset',async()=>{
 const f=fixture();
 f.set(dayKey(start),{samples:(120*60-15)*rate});
 const replies=await Promise.all([f.upload({samples:15*rate}),f.upload({samples:15*rate,id:'B'.repeat(43)})]);
 assert.deepEqual(replies.map(reply=>reply.statusCode).sort(),[200,429]);
 const denied=replies.find(reply=>reply.statusCode===429);
 assert.equal(code(denied),'TRANSCRIPTION_ROOM_LIMIT');
 assert.equal(denied.headers['Retry-After'],'43200');
 assert.equal(denied.headers['Access-Control-Expose-Headers'],'Retry-After');
 assert.deepEqual(f.rows.get(dayKey(start)).data,{samples:120*60*rate});
 f.clock(start+dayMs/2);
 assert.equal((await f.upload({id:'C'.repeat(43)})).statusCode,200);
 assert.equal(f.calls.length,2);
});

test('concurrent audio and editorial reservations cannot exceed the shared grant',async()=>{
 const f=fixture({grantOptions:{budgetMicroUsd:1250}});
 const [text,one,two]=await Promise.all([
  reserveAiCredit({store:f.store,grant:f.grant,now:()=>start,maxMicroUsd:500}),
  f.upload(),f.upload({id:'B'.repeat(43)}),
 ]);
 assert.ok(text.ok);
 assert.deepEqual([one.statusCode,two.statusCode].sort(),[200,503]);
 assert.equal(f.rows.get(creditKey).data.reservedMicroUsd,1250);
 assert.deepEqual(f.rows.get(dayKey(start)).data,{samples:10*rate});
 assert.equal(f.calls.length,1);
});

test('credit-only switch, expiry and prior provider block fail closed',async()=>{
 for(const options of [{mode:'off'},{mode:'paid-capped'},{grant:undefined},{grantOptions:{endMs:start}},{apiKey:undefined}]){
  const f=fixture(options);
  assert.equal((await f.upload()).statusCode,503);
  assert.deepEqual(f.calls,[]);
 }
 const f=fixture();
 f.set(openaiGrantBlockKey(f.grant),{blocked:true});
 assert.equal((await f.upload()).statusCode,503);
 assert.deepEqual(f.calls,[]);
 assert.equal(f.rows.has(creditKey),false);
});

test('authority lost during the transaction cancels the grant, room duration and request claim together',async()=>{
 const f=fixture();
 f.beforeCommit(()=>{
  f.beforeCommit(undefined);
  f.set(roomKey,{...f.room,sourceKey:'T'.repeat(43)});
 });
 assert.equal(code(await f.upload()),'TRANSCRIPTION_STALE');
 assert.deepEqual(f.calls,[]);
 assert.deepEqual([...f.rows.keys()],[roomKey]);
});

test('provider timeouts retain claims and allow later windows to recover',async()=>{
 let attempts=0;
 const f=fixture({providerTimeoutMs:10,fetchImpl:async(_url,{signal})=>{
  if(attempts++===0)await delay(500,undefined,{signal});
  return response({text:''});
 }});
 assert.equal((await f.upload()).statusCode,503);
 assert.equal((await f.upload()).statusCode,409);
 assert.deepEqual(body(await f.upload({id:'B'.repeat(43)})),{requestId:'B'.repeat(43),text:'',model:'gpt-transcribe'});
 assert.equal(f.rows.get(creditKey).data.reservedMicroUsd,1500);
});

test('known transient throttling can recover, quota exhaustion latches for text and audio',async()=>{
 let attempts=0;
 const f=fixture({fetchImpl:()=>{
  if(attempts++===0)return Response.json({error:{code:'rate_limit_exceeded'}},{status:429});
  return Response.json({error:{code:'insufficient_quota',message:'provider-private detail'}},{status:429});
 }});
 assert.equal(code(await f.upload()),'TRANSCRIPTION_PROVIDER');
 assert.equal(f.rows.has(openaiGrantBlockKey(f.grant)),false);
 const exhausted=await f.upload({id:'B'.repeat(43)});
 assert.deepEqual(body(exhausted),{code:'TRANSCRIPTION_PROVIDER'});
 assert.deepEqual(f.rows.get(openaiGrantBlockKey(f.grant)).data,{blocked:true});
 assert.equal((await f.upload({id:'C'.repeat(43)})).statusCode,503);
 assert.equal(attempts,2);
});

test('an epoch that ends after reservation never dispatches, even if the room later reopens',async()=>{
 const f=fixture();
 f.afterCommit(()=>{
  f.afterCommit(undefined);
  f.set(roomKey,{...f.room,members:{}});
 });
 assert.equal(code(await f.upload()),'TRANSCRIPTION_STALE');
 assert.equal(f.calls.length,0);
 assert.equal(f.rows.get(creditKey).data.reservedMicroUsd,750);
 assert.equal(f.rows.get(dayKey(start)).data.samples,10*rate);
 f.set(roomKey,f.room);
 assert.equal(code(await f.upload()),'TRANSCRIPTION_DUPLICATE');
 assert.equal(f.calls.length,0);
});

test('late provider output cannot escape after an active room closes',async()=>{
 const f=fixture({fetchImpl:()=>{
  f.set('NOTE#SITE',{rooms:{[roomId]:{closed:true}}});
  return response({text:'Private programme speech'});
 }});
 const result=await f.upload();
 assert.equal(result.statusCode,409);
 assert.deepEqual(body(result),{code:'TRANSCRIPTION_STALE'});
 assert.equal(f.rows.get(creditKey).data.reservedMicroUsd,750);
 assert.equal(f.calls.length,1);
 f.set('NOTE#SITE',{rooms:{}});
 assert.equal(code(await f.upload()),'TRANSCRIPTION_DUPLICATE');
 assert.equal(f.calls.length,1);
});

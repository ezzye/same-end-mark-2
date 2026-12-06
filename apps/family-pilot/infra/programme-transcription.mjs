import {createHash,timingSafeEqual} from 'node:crypto';
import {CHAT_ROOM_PROFILE} from '../room-profile.mjs';
import {roomStorageKey} from '../room-storage-key.mjs';
import {blockOpenaiGrant,openaiGrantBlockKey,reserveAiCredit,validAiCreditGrant} from './ai-credit-budget.mjs';
import {parseFrontendOrigins} from './frontend-origins.mjs';
import {makeSiteSafety} from './site-safety.mjs';

export const PROGRAMME_TRANSCRIPTION_PATH='/api/transcription';
export const PROGRAMME_TRANSCRIPTION_MAX_MS=15_000;
const WAV_HEADER_BYTES=44;
const WAV_SAMPLES_PER_SECOND=16_000;
const WAV_MAX_BYTES=WAV_HEADER_BYTES+PROGRAMME_TRANSCRIPTION_MAX_MS/1000*WAV_SAMPLES_PER_SECOND*2;
const WAV_MAX_BASE64_BYTES=4*Math.ceil(WAV_MAX_BYTES/3);
const DAY_MS=86_400_000;
const PROVIDER_TIMEOUT_MS=7_000;
const uploadHeaders=['authorization','content-type','x-room-id','x-source-key','x-request-id'];
const openaiEndpoint='https://api.openai.com/v1/audio/transcriptions';
const whisperShutdown=Date.UTC(2027,1,26);
// OpenAI's published duration prices per second, verified 6 December 2026.
// https://developers.openai.com/api/docs/models/gpt-transcribe
// https://platform.openai.com/pricing/
const microUsdPerSecond=new Map([['gpt-transcribe',75],['whisper-1',100]]);
const digest=value=>createHash('sha256').update(value).digest('hex');
const keyShape=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{43}$/.test(value);
const utcDay=ms=>Math.floor(ms/DAY_MS);

export function programmeTranscriptionConfig(mode,url){
 if(mode!=='free-only'||typeof url!=='string')return;
 return {available:true,url,maxDurationMs:PROGRAMME_TRANSCRIPTION_MAX_MS};
}

function waveSamples(bytes){
 if(bytes.length<WAV_HEADER_BYTES||bytes.toString('ascii',0,4)!=='RIFF'||bytes.readUInt32LE(4)!==bytes.length-8||
    bytes.toString('ascii',8,16)!=='WAVEfmt '||bytes.readUInt32LE(16)!==16||bytes.readUInt16LE(20)!==1||
    bytes.readUInt16LE(22)!==1||bytes.readUInt32LE(24)!==WAV_SAMPLES_PER_SECOND||bytes.readUInt32LE(28)!==2*WAV_SAMPLES_PER_SECOND||
    bytes.readUInt16LE(32)!==2||bytes.readUInt16LE(34)!==16||bytes.toString('ascii',36,40)!=='data'||
    bytes.readUInt32LE(40)!==bytes.length-WAV_HEADER_BYTES)return;
 const samples=(bytes.length-WAV_HEADER_BYTES)/2;
 if(Number.isInteger(samples)&&samples>=WAV_SAMPLES_PER_SECOND)return samples;
}

function reservedSamples(item){
 if(item===null)return 0;
 const count=item?.data?.samples;
 if(!Number.isSafeInteger(item?.version)||item.version<1||!Number.isSafeInteger(count)||count<0)return;
 return count;
}

async function readProviderJson(response){
 const reader=response.body?.getReader();
 if(!reader)throw Error('Missing transcription reply');
 const chunks=[];
 let size=0;
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   size+=value.byteLength;
   if(size>32_768)throw Error('Large transcription reply');
   chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
 }finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
}

function transcript(payload,model,samples){
 if(typeof payload?.text!=='string'||payload.text.length>500)throw Error('Invalid transcription reply');
 const text=payload.text.trim();
 if(model!=='whisper-1'||!text||!Array.isArray(payload.words)||!payload.words.length||payload.words.length>150)return {text};
 const durationMs=Math.floor(samples*1000/WAV_SAMPLES_PER_SECOND);
 const words=[];
 for(const word of payload.words){
  if(typeof word?.word!=='string'||!word.word.trim()||word.word.length>128||
     !Number.isFinite(word.start)||!Number.isFinite(word.end)||word.start<0||word.end<=word.start)return {text};
  const startMs=Math.round(word.start*1000),endMs=Math.min(durationMs,Math.round(word.end*1000));
  if(startMs>=endMs||startMs<(words.at(-1)?.endMs??0))return {text};
  words.push({text:word.word.trim(),startMs,endMs});
 }
 return {text,words};
}

// This endpoint owns no media store. Only duration, committed credit and a
// request-ID digest are written to the same DynamoDB table as room authority.
export function makeProgrammeTranscriptionHandler({store,apiKey,grant,origin,additionalFrontendOrigins=[],mode='off',
 model='gpt-transcribe',roomMinutes=120,fetchImpl=fetch,now=Date.now,providerTimeoutMs=PROVIDER_TIMEOUT_MS}={}){
 const origins=parseFrontendOrigins(additionalFrontendOrigins);
 const safety=makeSiteSafety({notes:{get:key=>store.get('NOTE#'+key)},now});
 const blockKey=validAiCreditGrant(grant)?openaiGrantBlockKey(grant):undefined;
 const price=microUsdPerSecond.get(model);
 const maxRoomSamples=roomMinutes*60*WAV_SAMPLES_PER_SECOND;
 const configured=mode==='free-only'&&!!apiKey&&!!store&&!!price&&Number.isInteger(roomMinutes)&&roomMinutes>=1&&roomMinutes<=120;
 const enabled=()=>configured&&!!blockKey&&now()>=grant.startMs&&now()<grant.endMs&&(model!=='whisper-1'||now()<whisperShutdown);

 return async event=>{
  const h=Object.fromEntries(Object.entries(event.headers??{}).map(([key,value])=>[key.toLowerCase(),value]));
  const trusted=typeof h.origin==='string'&&(h.origin===origin||origins.includes(h.origin));
  const reply=(statusCode,body,extra={})=>({statusCode,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',
   'X-Content-Type-Options':'nosniff',Vary:'Origin',...(trusted?{'Access-Control-Allow-Origin':h.origin,'Access-Control-Expose-Headers':'Retry-After'}:{}),...extra},
   body:statusCode===204?'':JSON.stringify(body)});
  const failure=(status,code,extra)=>reply(status,{code:`TRANSCRIPTION_${code}`},extra);
  if(!trusted)return failure(403,'ORIGIN');
  const method=event.requestContext?.http?.method;
  if(event.rawPath!==PROGRAMME_TRANSCRIPTION_PATH)return failure(404,'NOT_FOUND');
  if(event.rawQueryString||Object.keys(event.queryStringParameters??{}).length)return failure(400,'INPUT');
  if(method==='OPTIONS'){
   const requested=String(h['access-control-request-headers']??'').toLowerCase().split(',').map(part=>part.trim()).filter(Boolean);
   if(h['access-control-request-method']!=='POST'||requested.some(header=>!uploadHeaders.includes(header)))return failure(403,'ORIGIN');
   return reply(204,null,{'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':uploadHeaders.join(', '),'Access-Control-Max-Age':'300'});
  }
  if(method!=='POST')return failure(405,'METHOD',{Allow:'POST, OPTIONS'});
  const token=String(h.authorization??'').match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
  if(!token)return failure(401,'HOST');
  if(h['content-type']!=='audio/wav'||h['content-encoding']!==undefined)return failure(415,'FORMAT');
  const roomId=h['x-room-id'],sourceKey=h['x-source-key'],requestId=h['x-request-id'];
  const roomKey=roomStorageKey(roomId);
  if(!roomKey||!keyShape(sourceKey)||!keyShape(requestId))return failure(400,'INPUT');
  if(event.isBase64Encoded!==true||typeof event.body!=='string')return failure(400,'FORMAT');
  if(event.body.length>WAV_MAX_BASE64_BYTES)return failure(413,'SIZE');
  if(!enabled())return failure(503,'UNAVAILABLE');

  const tokenHash=Buffer.from(digest(token),'hex');
  const authorize=async()=>{
   const [item,condition]=await Promise.all([store.get(roomKey),safety.admissionCondition(roomId)]);
   const room=item?.data,t=now();
   if(!condition||room?.roomId!==roomId||room.profile!==CHAT_ROOM_PROFILE||room.sourceKey!==sourceKey||room.started!==true||
      !(room.expiresAtMs>t)||room.pendingUntil&&room.pendingUntil<=t||
      typeof room.hostHash!=='string'||!/^[a-f0-9]{64}$/.test(room.hostHash)||!timingSafeEqual(tokenHash,Buffer.from(room.hostHash,'hex'))||
      !Object.values(room.members??{}).some(member=>member.role==='host'&&member.ready===true))return;
   return {expiresAtMs:room.expiresAtMs,conditions:[{key:roomKey,expected:item.version,check:true},{...condition,key:'NOTE#'+condition.key}]};
  };
  try{
   if(!await authorize())return failure(403,'HOST');
   const audio=Buffer.from(event.body,'base64');
   if(audio.length>WAV_MAX_BYTES)return failure(413,'SIZE');
   if(audio.toString('base64')!==event.body)return failure(400,'FORMAT');
   const samples=waveSamples(audio);
   if(!samples)return failure(400,'FORMAT');
   const start=now(),day=utcDay(start),dayEnd=(day+1)*DAY_MS;
   const dailyKey=`AI_TRANSCRIBE_ROOM#${day}#${roomId}`;
   const requestKey=`AI_TRANSCRIBE_REQ#${roomId}#${digest(requestId)}`;
   const reserveMicroUsd=Math.ceil(samples/WAV_SAMPLES_PER_SECOND)*price;
   const stillActive=()=>enabled()&&utcDay(now())===day;
   const retryAfter=()=>({'Retry-After':String(Math.max(1,Math.ceil((dayEnd-now())/1000)))});

   // The request claim, duration, financial reservation and current room and
   // site versions commit together. Retries and uncertain provider calls keep
   // their reservations, so concurrent uploads cannot overrun either cap.
   const prepareTransaction=async()=>{
    if(!stillActive())return {ok:false,reason:'unavailable'};
    const [authorization,roomDay,prior,blocked]=await Promise.all([
     authorize(),store.get(dailyKey),store.get(requestKey),store.get(blockKey),
    ]);
    if(!authorization)return {ok:false,reason:'stale'};
    if(prior)return {ok:false,reason:'duplicate'};
    if(blocked!==null)return {ok:false,reason:'unavailable'};
    const taken=reservedSamples(roomDay);
    if(taken===undefined)return {ok:false,reason:'unavailable'};
    if(taken+samples>maxRoomSamples)return {ok:false,reason:'room_limit'};
    const expiresAtMs=dayEnd+2*DAY_MS;
    return {ok:true,operations:[
     ...authorization.conditions,{key:blockKey,check:true},
     {key:requestKey,data:{reservedAtMs:start},expiresAtMs:Math.max(authorization.expiresAtMs,expiresAtMs)},
     {key:dailyKey,expected:roomDay?.version,data:{samples:taken+samples},expiresAtMs},
    ]};
   };
   const reservation=await reserveAiCredit({store,grant,maxMicroUsd:reserveMicroUsd,now,prepareTransaction});
   if(!reservation.ok){
    switch(reservation.reason){
     case 'room_limit': return failure(429,'ROOM_LIMIT',retryAfter());
     case 'duplicate': return failure(409,'DUPLICATE');
     case 'stale': return failure(409,'STALE');
     default: return failure(503,'UNAVAILABLE');
    }
   }
   const form=new FormData();
   form.set('file',new Blob([audio],{type:'audio/wav'}),'programme.wav');
   form.set('model',model);
   if(model==='whisper-1'){
    form.set('response_format','verbose_json');
    form.append('timestamp_granularities[]','word');
    form.set('language','en');
   }else{
    form.set('response_format','json');
    form.append('languages[]','en');
   }
   const [authorization,blocked]=await Promise.all([authorize(),store.get(blockKey)]);
   if(!authorization)return failure(409,'STALE');
   if(blocked!==null||!stillActive())return failure(503,'UNAVAILABLE');
   const result=await fetchImpl(openaiEndpoint,{method:'POST',headers:{authorization:`Bearer ${apiKey}`},body:form,
    redirect:'error',signal:AbortSignal.timeout(providerTimeoutMs)});
   if(!result.ok){
    let block=[401,402,403].includes(result.status);
    if(result.status===429){
     const error=await readProviderJson(result).catch(()=>null);
     // Permit recovery from explicit transient rate limits. Ambiguous quota
     // failures use the same fail-closed latch as the text provider.
     block=error?.error?.code!=='rate_limit_exceeded';
    }else void result.body?.cancel().catch(()=>{});
    if(block)await blockOpenaiGrant({store,grant});
    return failure(503,'PROVIDER');
   }
   const output=transcript(await readProviderJson(result),model,samples);
   if(!await authorize())return failure(409,'STALE');
   return reply(200,{requestId,...output,model});
  }catch{return failure(503,'UNAVAILABLE');}
 };
}

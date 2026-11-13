import {validateFreshRefs} from '../fresh-refs.mjs';
import {parseFrontendOrigins} from './frontend-origins.mjs';
import {createHash,timingSafeEqual} from 'node:crypto';
import {validateCommentaryInput,validateCommentaryResult} from '../commentary-contract.mjs';
import {validateEventSelectionInput,validateEventSelectionResult} from '../event-selection-contract.mjs';
import {validateClipCaptionInput} from '../clip-caption-contract.mjs';
import {CHAT_ROOM_PROFILE} from '../room-profile.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
const exact=(v,keys)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const key=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const roomKey=id=>typeof id==='string'&&/^([0-9]|[12][0-9]|3[01])-[A-Za-z0-9_-]{22}$/.test(id)?'ROOM#'+id.split('-')[0]:undefined;
const matches=(token,digest)=>typeof digest==='string'&&/^[a-f0-9]{64}$/.test(digest)&&timingSafeEqual(Buffer.from(hash(token),'hex'),Buffer.from(digest,'hex'));
const limits={intervalMs:30000,roomRequests:240,dayRequests:512};
export const COMMENTARY_LIMITS=Object.freeze(limits);
/** Separate text-only endpoint: room control and programme media never await it. */
export function makeCommentaryHandler({store,generate,origin,additionalFrontendOrigins=[],now=Date.now,roomKeyForId=roomKey,reportError=()=>{},publicDayRequests=100}={}){
 if(!Number.isSafeInteger(publicDayRequests)||publicDayRequests<0||publicDayRequests>512)throw Error('Invalid public AI limit');
 if(!store||typeof origin!=='string'||!/^https?:\/\//.test(origin)||new URL(origin).origin!==origin)throw Error('Invalid commentary configuration');
 const allowedOrigins=parseFrontendOrigins(additionalFrontendOrigins);
 return async event=>{
  const requestOrigin=Object.fromEntries(Object.entries(event.headers||{}).map(([k,v])=>[k.toLowerCase(),v])).origin;
 const reply=(statusCode,body,cors=false,extra={})=>({statusCode,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...(cors?{'Access-Control-Allow-Origin':requestOrigin,Vary:'Origin'}:{}),...extra},body:JSON.stringify(body)});
  const h=Object.fromEntries(Object.entries(event.headers||{}).map(([k,v])=>[k.toLowerCase(),v]));
  const method=event.requestContext?.http?.method;
  if(h.origin!==origin&&!allowedOrigins.includes(h.origin))return reply(403,{code:'COMMENTARY_ORIGIN'});
  if(method==='OPTIONS'){
   const requested=String(h['access-control-request-headers']||'').toLowerCase().split(',').map(x=>x.trim()).filter(Boolean);
   if(h['access-control-request-method']!=='POST'||requested.some(x=>!['authorization','content-type'].includes(x)))return reply(403,{code:'COMMENTARY_ORIGIN'},true);
   return reply(204,null,true,{'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'authorization, content-type','Access-Control-Max-Age':'300'});
  }
  if(method!=='POST'||!['/','/api/commentary'].includes(event.rawPath))return reply(404,{code:'COMMENTARY_NOT_FOUND'},true);
  if(event.isBase64Encoded||typeof event.body!=='string'||Buffer.byteLength(event.body)>20000)return reply(413,{code:'COMMENTARY_SIZE'},true);
  if(!/^application\/json(?:;\s*charset=utf-8)?$/i.test(h['content-type']||''))return reply(400,{code:'COMMENTARY_INPUT'},true);
  const token=String(h.authorization||'').match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];if(!token)return reply(401,{code:'COMMENTARY_HOST'},true);
  let body,transcripts,purpose,freshRefs;
  try{body=JSON.parse(event.body);purpose=Object.hasOwn(body||{},'purpose')?body.purpose:'commentary';if(!(exact(body,['roomId','sourceKey','requestId','transcripts'])||exact(body,['roomId','sourceKey','requestId','transcripts','purpose'])||exact(body,['roomId','sourceKey','requestId','transcripts','freshRefs'])||exact(body,['roomId','sourceKey','requestId','transcripts','purpose','freshRefs']))||!['commentary','clip-caption','event-selection'].includes(purpose)||!roomKeyForId(body.roomId)||!key(body.sourceKey)||!key(body.requestId))throw 0;transcripts=purpose==='clip-caption'?validateClipCaptionInput(body.transcripts,body.roomId,body.sourceKey):purpose==='event-selection'?validateEventSelectionInput(body.transcripts,body.roomId,body.sourceKey):validateCommentaryInput(body.transcripts,body.roomId,body.sourceKey);if(Object.hasOwn(body,'freshRefs')){if(purpose!=='commentary')throw 0;freshRefs=validateFreshRefs(body.freshRefs,transcripts.length)}}catch{return reply(400,{code:'COMMENTARY_INPUT'},true)}
  const report=error=>{let code='COMMENTARY_RESULT',detail='UNSPECIFIED';try{const c=error?.code,d=error?.safeDetail;if(typeof c==='string'&&['COMMENTARY_ABORTED','COMMENTARY_TIMEOUT','COMMENTARY_PROVIDER','COMMENTARY_RESPONSE','COMMENTARY_INPUT','COMMENTARY_CONFIG','COMMENTARY_POLICY'].includes(c))code=c;if(typeof d==='string'&&(/^HTTP_[1-5][0-9]{2}$/.test(d)||['UND_ERR_CONNECT_TIMEOUT','CERT_HAS_EXPIRED','ECONNRESET','ENOTFOUND','UNABLE_TO_VERIFY_LEAF_SIGNATURE','FETCH_FAILED','HTTP_INVALID','BODY_OR_JSON','RESULT_SHAPE_OR_LIMIT','DUPLICATE_REFERENCE','UNMATCHED_QUOTE','SUPPORT_TOO_WIDE'].includes(d)))detail=d}catch{}try{reportError({code,detail})}catch{}};
  try{
   const item=await store.get(roomKeyForId(body.roomId)),room=item?.data,t=now();
   if(!room||room.roomId!==body.roomId||room.sourceKey!==body.sourceKey||room.profile!==CHAT_ROOM_PROFILE||room.expiresAtMs<=t||!room.started||!matches(token,room.hostHash)||!Object.values(room.members||{}).some(m=>m.role==='host'&&m.ready))return reply(403,{code:'COMMENTARY_HOST'},true);
   if(typeof generate!=='function')return reply(503,{code:'COMMENTARY_UNAVAILABLE'},true);
   // These counters authenticate source-signed input, not its freshness, truth,
   // acceptance by another peer, or the accuracy of the recognizer.
   const day=new Date(t).toISOString().slice(0,10),quotaKey='AI_ROOM#'+body.roomId,globalKey='AI_DAY#'+day,requestKey='AI_REQ#'+body.roomId+'#'+hash(body.requestId);
   let reserved=false;
   for(let attempt=0;attempt<8;attempt++){
    const authorization=await store.get(roomKeyForId(body.roomId)),authorized=authorization?.data;
    if(!authorized||authorized.roomId!==room.roomId||authorized.sourceKey!==room.sourceKey||authorized.profile!==CHAT_ROOM_PROFILE||authorized.expiresAtMs<=now()||!authorized.started||!matches(token,authorized.hostHash)||!Object.values(authorized.members||{}).some(m=>m.role==='host'&&m.ready))return reply(403,{code:'COMMENTARY_HOST'},true);
    if(authorized.creationClass!==undefined&&authorized.creationClass!=='public')return reply(503,{code:'COMMENTARY_UNAVAILABLE'},true);
    const publicKey='AI_PUBLIC_DAY#'+day,isPublic=authorized.creationClass==='public';
    const [seen,q,g,p]=await Promise.all([store.get(requestKey),store.get(quotaKey),store.get(globalKey),isPublic?store.get(publicKey):null]);
    if(seen)return reply(409,{code:'COMMENTARY_DUPLICATE'},true);
    const qt=q?.data||{count:0,lastAt:undefined},gt=g?.data||{count:0},pt=p?.data||{count:0};
    if(!Number.isSafeInteger(qt.count)||qt.count<0||!Number.isSafeInteger(gt.count)||gt.count<0||!Number.isSafeInteger(pt.count)||pt.count<0||qt.lastAt!==undefined&&!Number.isSafeInteger(qt.lastAt))return reply(503,{code:'COMMENTARY_UNAVAILABLE'},true);
    if(isPublic&&pt.count>=publicDayRequests)return reply(429,{code:'COMMENTARY_PUBLIC_LIMIT'},true);
    if(qt.count>=limits.roomRequests||gt.count>=limits.dayRequests||qt.lastAt!==undefined&&t-qt.lastAt<limits.intervalMs)return reply(429,{code:'COMMENTARY_LIMIT'},true);
    const ops=[{key:roomKeyForId(body.roomId),expected:authorization.version,check:true},{key:quotaKey,expected:q?.version,data:{count:qt.count+1,lastAt:t},expiresAtMs:room.expiresAtMs},{key:globalKey,expected:g?.version,data:{count:gt.count+1},expiresAtMs:Date.parse(day+'T00:00:00Z')+3*86400000},{key:requestKey,expected:undefined,data:{reservedAt:t},expiresAtMs:room.expiresAtMs}];
    if(isPublic)ops.push({key:publicKey,expected:p?.version,data:{count:pt.count+1},expiresAtMs:Date.parse(day+'T00:00:00Z')+3*86400000});
    if(await store.transact(ops)){reserved=true;break}
   }
   if(!reserved)return reply(503,{code:'COMMENTARY_UNAVAILABLE'},true);
   // Reservation precedes billing. Failed or uncertain provider calls consume it;
   // duplicates never replay a call, and no transcript/output is persisted.
   const beforeProvider=(await store.get(roomKeyForId(body.roomId)))?.data;
   if(!beforeProvider||beforeProvider.roomId!==room.roomId||beforeProvider.sourceKey!==room.sourceKey||beforeProvider.expiresAtMs<=now()||!matches(token,beforeProvider.hostHash)||!Object.values(beforeProvider.members||{}).some(m=>m.role==='host'&&m.ready))return reply(409,{code:'COMMENTARY_STALE'},true);
   let result;
   try{const generated=await generate({transcripts,...(purpose!=='commentary'?{purpose}:{}),...(freshRefs?{freshRefs}:{})});result=purpose==='event-selection'?validateEventSelectionResult(generated,transcripts):validateCommentaryResult({text:generated.text,evidence:generated.evidence,model:generated.model},transcripts,purpose)}catch(error){report(error);if(error?.code==='COMMENTARY_POLICY')return reply(422,{code:'COMMENTARY_DECLINED'},true);return reply(503,{code:'COMMENTARY_FAILED'},true)}
   const current=(await store.get(roomKeyForId(body.roomId)))?.data;
   if(!current||current.roomId!==room.roomId||current.sourceKey!==room.sourceKey||current.expiresAtMs<=now()||!Object.values(current.members||{}).some(m=>m.role==='host'&&m.ready))return reply(409,{code:'COMMENTARY_STALE'},true);
   return reply(200,{requestId:body.requestId,result},true);
  }catch{return reply(503,{code:'COMMENTARY_UNAVAILABLE'},true)}
 };
}

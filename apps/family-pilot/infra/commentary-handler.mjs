import {validateFreshRefs} from '../fresh-refs.mjs';
import {parseFrontendOrigins} from './frontend-origins.mjs';
import {createHash,timingSafeEqual} from 'node:crypto';
import {validateCommentaryInput,validateCommentaryResult} from '../commentary-contract.mjs';
import {validateEventSelectionInput,validateEventSelectionResult} from '../event-selection-contract.mjs';
import {validateClipCaptionInput} from '../clip-caption-contract.mjs';
import {validateEditorContext,validateEditorInput,validateEditorResult} from '../editor-contract.mjs';
import {publisherMayPublish} from '../publisher-contract.mjs';
import {CHAT_ROOM_PROFILE} from '../room-profile.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
const exact=(v,keys)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const key=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const roomKey=id=>typeof id==='string'&&/^([0-9]|[12][0-9]|3[0-4])-[A-Za-z0-9_-]{22}$/.test(id)?'ROOM#'+id.split('-')[0]:undefined;
const matches=(token,digest)=>typeof digest==='string'&&/^[a-f0-9]{64}$/.test(digest)&&timingSafeEqual(Buffer.from(hash(token),'hex'),Buffer.from(digest,'hex'));
// The daily ceilings are a tripwire for a runaway loop, not a budget: the provider account is prepaid, which bounds spend.
// Ordinary use is bounded by the 30-second interval and the per-room and per-source counts.
export const AI_DAY_CEILING=100000;
const limits={intervalMs:30000,roomRequests:240,sourceRequestsWithPublishers:80,dayRequests:AI_DAY_CEILING};
export const COMMENTARY_LIMITS=Object.freeze(limits);
/** Separate text-only endpoint: room control and programme media never await it. */
export function makeCommentaryHandler({store,generate,origin,additionalFrontendOrigins=[],now=Date.now,roomKeyForId=roomKey,reportError=()=>{},publicDayRequests=AI_DAY_CEILING}={}){
 if(!Number.isSafeInteger(publicDayRequests)||publicDayRequests<0||publicDayRequests>AI_DAY_CEILING)throw Error('Invalid public AI limit');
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
  if(event.isBase64Encoded||typeof event.body!=='string'||Buffer.byteLength(event.body)>32000)return reply(413,{code:'COMMENTARY_SIZE'},true);
  if(!/^application\/json(?:;\s*charset=utf-8)?$/i.test(h['content-type']||''))return reply(400,{code:'COMMENTARY_INPUT'},true);
  const token=String(h.authorization||'').match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];if(!token)return reply(401,{code:'COMMENTARY_HOST'},true);
  let body,transcripts,purpose,freshRefs,publisher,context;
  try{body=JSON.parse(event.body);purpose=Object.hasOwn(body||{},'purpose')?body.purpose:'commentary';if(!(exact(body,['roomId','sourceKey','requestId','transcripts'])||exact(body,['roomId','sourceKey','requestId','transcripts','purpose'])||exact(body,['roomId','sourceKey','requestId','transcripts','freshRefs'])||exact(body,['roomId','sourceKey','requestId','transcripts','purpose','freshRefs'])||exact(body,['roomId','sourceKey','requestId','transcripts','purpose','publisher'])||exact(body,['roomId','sourceKey','requestId','transcripts','purpose','context'])||exact(body,['roomId','sourceKey','requestId','transcripts','purpose','freshRefs','context']))||!['commentary','clip-caption','event-selection','editor'].includes(purpose)||!roomKeyForId(body.roomId)||!key(body.sourceKey)||!key(body.requestId))throw 0;if(Object.hasOwn(body,'publisher')){publisher=body.publisher;if(purpose!=='clip-caption'||!exact(publisher,['generation','peerId'])||!Number.isSafeInteger(publisher.generation)||publisher.generation<1||typeof publisher.peerId!=='string'||!/^[A-Za-z0-9_-]{16}$/.test(publisher.peerId))throw 0}transcripts=purpose==='clip-caption'?validateClipCaptionInput(body.transcripts,body.roomId,body.sourceKey):purpose==='event-selection'?validateEventSelectionInput(body.transcripts,body.roomId,body.sourceKey):purpose==='editor'?validateEditorInput(body.transcripts,body.roomId,body.sourceKey):validateCommentaryInput(body.transcripts,body.roomId,body.sourceKey);if(Object.hasOwn(body,'freshRefs')){if(purpose!=='commentary'&&purpose!=='editor')throw 0;freshRefs=validateFreshRefs(body.freshRefs,transcripts.length)}if(Object.hasOwn(body,'context')){if(purpose!=='editor'&&purpose!=='clip-caption')throw 0;context=validateEditorContext(body.context);if(purpose==='clip-caption'&&(context.story.length||context.revise||context.explained))throw 0}}catch{return reply(400,{code:'COMMENTARY_INPUT'},true)}
  const report=error=>{let code='COMMENTARY_RESULT',detail='UNSPECIFIED';try{const c=error?.code,d=error?.safeDetail;if(typeof c==='string'&&['COMMENTARY_ABORTED','COMMENTARY_TIMEOUT','COMMENTARY_PROVIDER','COMMENTARY_RESPONSE','COMMENTARY_INPUT','COMMENTARY_CONFIG','COMMENTARY_POLICY'].includes(c))code=c;if(typeof d==='string'&&(/^HTTP_[1-5][0-9]{2}$/.test(d)||['UND_ERR_CONNECT_TIMEOUT','CERT_HAS_EXPIRED','ECONNRESET','ENOTFOUND','UNABLE_TO_VERIFY_LEAF_SIGNATURE','FETCH_FAILED','HTTP_INVALID','BODY_OR_JSON','RESULT_SHAPE_OR_LIMIT','DUPLICATE_REFERENCE','UNMATCHED_QUOTE','SUPPORT_TOO_WIDE'].includes(d)))detail=d}catch{}try{reportError({code,detail})}catch{}};
  try{
   const item=await store.get(roomKeyForId(body.roomId)),room=item?.data,t=now();
   // Viewer session secret is never a room-wide viewer token. Its hash must be
   // the coordinator's active, exact member session and owner-signed grant.
   const authorised=(r,time)=>{
    if(!r||r.roomId!==body.roomId||r.sourceKey!==room?.sourceKey||r.profile!==CHAT_ROOM_PROFILE||r.expiresAtMs<=time||!r.started)return false;
    if(!publisher)return r.sourceKey===body.sourceKey&&matches(token,r.hostHash)&&Object.values(r.members||{}).some(m=>m.role==='host'&&m.ready);
    const member=hash(token),matchesPeer=Object.values(r.members||{}).filter(m=>m.role==='viewer'&&m.ready&&m.sessionHash===member&&m.id===publisher.peerId);
    const record=r.publisherRegistry?.records?.[member];
    return matchesPeer.length===1&&publisherMayPublish(record,{roomId:r.roomId,ownerKey:r.sourceKey,roomExpiresAtMs:r.expiresAtMs,member,sourceKey:body.sourceKey,generation:publisher.generation,peerMember:member,now:time});
   };
   if(!authorised(room,t))return reply(403,{code:'COMMENTARY_HOST'},true);
   if(typeof generate!=='function')return reply(503,{code:'COMMENTARY_UNAVAILABLE'},true);
   // These counters authenticate source-signed input, not its freshness, truth,
   // acceptance by another peer, or the accuracy of the recognizer.
   const day=new Date(t).toISOString().slice(0,10),quotaKey='AI_ROOM#'+body.roomId,globalKey='AI_DAY#'+day,requestKey='AI_REQ#'+body.roomId+'#'+hash(body.requestId);
   let reserved=false;
   for(let attempt=0;attempt<8;attempt++){
    const authorization=await store.get(roomKeyForId(body.roomId)),authorized=authorization?.data;
    if(!authorised(authorized,now()))return reply(403,{code:'COMMENTARY_HOST'},true);
    if(authorized.creationClass!==undefined&&authorized.creationClass!=='public')return reply(503,{code:'COMMENTARY_UNAVAILABLE'},true);
    const publicKey='AI_PUBLIC_DAY#'+day,isPublic=authorized.creationClass==='public';
    const sourceQuotaKey='AI_SOURCE#'+body.roomId+'#'+hash(body.sourceKey);
    const [seen,q,g,p,sq]=await Promise.all([store.get(requestKey),store.get(quotaKey),store.get(globalKey),isPublic?store.get(publicKey):null,store.get(sourceQuotaKey)]);
    if(seen)return reply(409,{code:'COMMENTARY_DUPLICATE'},true);
    const qt=q?.data||{count:0,lastAt:undefined},gt=g?.data||{count:0},pt=p?.data||{count:0},st=sq?.data||{count:0};
    if(qt.lastSource!==undefined&&!/^[a-f0-9]{64}$/.test(qt.lastSource)||!Number.isSafeInteger(qt.count)||qt.count<0||!Number.isSafeInteger(gt.count)||gt.count<0||!Number.isSafeInteger(pt.count)||pt.count<0||!Number.isSafeInteger(st.count)||st.count<0||qt.lastAt!==undefined&&!Number.isSafeInteger(qt.lastAt))return reply(503,{code:'COMMENTARY_UNAVAILABLE'},true);
    if(isPublic&&pt.count>=publicDayRequests)return reply(429,{code:'COMMENTARY_PUBLIC_LIMIT'},true);
    const hasPublishers=Object.values(authorized.publisherRegistry?.records||{}).some(r=>r.action==='grant'&&r.expiresAtMs>now());
    if(qt.count>=limits.roomRequests||st.count>=(hasPublishers?limits.sourceRequestsWithPublishers:limits.roomRequests)||gt.count>=limits.dayRequests)return reply(429,{code:'COMMENTARY_LIMIT'},true);
    // Reserve one ordinary interval for another currently connected source.
    // A silent or departed source cannot hold the slot beyond the grace period.
    const activeSources=new Set();
    if(Object.values(authorized.members||{}).some(m=>m.role==='host'&&m.ready))activeSources.add(hash(authorized.sourceKey));
    for(const record of Object.values(authorized.publisherRegistry?.records||{})){
     if(Object.values(authorized.members||{}).some(m=>m.role==='viewer'&&m.ready&&m.sessionHash===record?.member)&&publisherMayPublish(record,{roomId:authorized.roomId,ownerKey:authorized.sourceKey,roomExpiresAtMs:authorized.expiresAtMs,member:record.member,sourceKey:record.sourceKey,generation:record.generation,peerMember:record.member,now:t}))activeSources.add(hash(record.sourceKey));
    }
    const sourceHash=hash(body.sourceKey),otherActive=[...activeSources].some(source=>source!==sourceHash);
    const spacing=qt.lastSource===sourceHash&&otherActive?limits.intervalMs*2:limits.intervalMs;
    if(qt.lastAt!==undefined&&t-qt.lastAt<spacing)return reply(429,{code:'COMMENTARY_LIMIT',retryAfterMs:Math.min(60000,Math.max(1,spacing-(t-qt.lastAt)))},true);
    const ops=[{key:roomKeyForId(body.roomId),expected:authorization.version,check:true},{key:quotaKey,expected:q?.version,data:{count:qt.count+1,lastAt:t,lastSource:sourceHash},expiresAtMs:room.expiresAtMs},{key:sourceQuotaKey,expected:sq?.version,data:{count:st.count+1},expiresAtMs:room.expiresAtMs},{key:globalKey,expected:g?.version,data:{count:gt.count+1},expiresAtMs:Date.parse(day+'T00:00:00Z')+3*86400000},{key:requestKey,expected:undefined,data:{reservedAt:t},expiresAtMs:room.expiresAtMs}];
    if(isPublic)ops.push({key:publicKey,expected:p?.version,data:{count:pt.count+1},expiresAtMs:Date.parse(day+'T00:00:00Z')+3*86400000});
    if(await store.transact(ops)){reserved=true;break}
   }
   if(!reserved)return reply(503,{code:'COMMENTARY_UNAVAILABLE'},true);
   // Reservation precedes billing. Failed or uncertain provider calls consume it;
   // duplicates never replay a call, and no transcript/output is persisted.
   const beforeProvider=(await store.get(roomKeyForId(body.roomId)))?.data;
   if(!authorised(beforeProvider,now()))return reply(409,{code:'COMMENTARY_STALE'},true);
   let result;
   try{const generated=await generate({transcripts,...(purpose!=='commentary'?{purpose}:{}),...(freshRefs?{freshRefs}:{}),...(context?{context}:{})});result=purpose==='event-selection'?validateEventSelectionResult(generated,transcripts):purpose==='editor'?validateEditorResult({kind:generated.kind,headline:generated.headline,text:generated.text,significance:generated.significance,evidence:generated.evidence,model:generated.model,...(generated.notes?.length?{notes:generated.notes}:{}),...(generated.explainer?{explainer:generated.explainer}:{}),...(generated.revises?{revises:generated.revises}:{})},transcripts,freshRefs):validateCommentaryResult({text:generated.text,evidence:generated.evidence,model:generated.model},transcripts,purpose)}catch(error){report(error);if(error?.code==='COMMENTARY_POLICY')return reply(422,{code:'COMMENTARY_DECLINED'},true);return reply(503,{code:'COMMENTARY_FAILED'},true)}
   const current=(await store.get(roomKeyForId(body.roomId)))?.data;
   if(!authorised(current,now()))return reply(409,{code:'COMMENTARY_STALE'},true);
   return reply(200,{requestId:body.requestId,result},true);
  }catch{return reply(503,{code:'COMMENTARY_UNAVAILABLE'},true)}
 };
}

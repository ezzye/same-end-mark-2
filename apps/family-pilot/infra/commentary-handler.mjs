import {validateFreshRefs} from '../fresh-refs.mjs';
import {parseFrontendOrigins} from './frontend-origins.mjs';
import {createHash,timingSafeEqual} from 'node:crypto';
import {validateCommentaryInput,validateCommentaryResult} from '../commentary-contract.mjs';
import {validateEventSelectionInput,validateEventSelectionResult} from '../event-selection-contract.mjs';
import {validateClipCaptionInput} from '../clip-caption-contract.mjs';
import {validateEditorContext,validateEditorInput,validateEditorResult} from '../editor-contract.mjs';
import {dramaProgrammeReference} from '../programme-reference.mjs';
import {publisherMayPublish} from '../publisher-contract.mjs';
import {CHAT_ROOM_PROFILE} from '../room-profile.mjs';
import {roomStorageKey} from '../room-storage-key.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
const exact=(v,keys)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const key=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const matches=(token,digest)=>typeof digest==='string'&&/^[a-f0-9]{64}$/.test(digest)&&timingSafeEqual(Buffer.from(hash(token),'hex'),Buffer.from(digest,'hex'));
/** Separate text-only endpoint: room control and programme media never await it. */
export function makeCommentaryHandler({store,requestStore=store,generate,origin,additionalFrontendOrigins=[],now=Date.now,roomKeyForId=roomStorageKey,reportError=()=>{}}={}){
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
  try{body=JSON.parse(event.body);purpose=Object.hasOwn(body||{},'purpose')?body.purpose:'commentary';if(!(exact(body,['roomId','sourceKey','requestId','transcripts'])||exact(body,['roomId','sourceKey','requestId','transcripts','purpose'])||exact(body,['roomId','sourceKey','requestId','transcripts','freshRefs'])||exact(body,['roomId','sourceKey','requestId','transcripts','purpose','freshRefs'])||exact(body,['roomId','sourceKey','requestId','transcripts','purpose','publisher'])||exact(body,['roomId','sourceKey','requestId','transcripts','purpose','context'])||exact(body,['roomId','sourceKey','requestId','transcripts','purpose','freshRefs','context']))||!['commentary','clip-caption','event-selection','editor'].includes(purpose)||!roomKeyForId(body.roomId)||!key(body.sourceKey)||!key(body.requestId))throw 0;if(Object.hasOwn(body,'publisher')){publisher=body.publisher;if(purpose!=='clip-caption'||!exact(publisher,['generation','peerId'])||!Number.isSafeInteger(publisher.generation)||publisher.generation<1||typeof publisher.peerId!=='string'||!/^[A-Za-z0-9_-]{16}$/.test(publisher.peerId))throw 0}transcripts=purpose==='clip-caption'?validateClipCaptionInput(body.transcripts,body.roomId,body.sourceKey):purpose==='event-selection'?validateEventSelectionInput(body.transcripts,body.roomId,body.sourceKey):purpose==='editor'?validateEditorInput(body.transcripts,body.roomId,body.sourceKey):validateCommentaryInput(body.transcripts,body.roomId,body.sourceKey);if(Object.hasOwn(body,'freshRefs')){if(purpose!=='commentary'&&purpose!=='editor')throw 0;freshRefs=validateFreshRefs(body.freshRefs,transcripts.length)}if(Object.hasOwn(body,'context')){if(purpose!=='editor'&&purpose!=='clip-caption')throw 0;context=validateEditorContext(body.context);if(purpose==='clip-caption'&&(context.listing||context.story.length||context.revise||context.explained))throw 0}}catch{return reply(400,{code:'COMMENTARY_INPUT'},true)}
  if(purpose==='editor'&&context?.profile==='drama'&&context.listing){
   const fresh=freshRefs?.map(ref=>transcripts[ref-1])??[];
   context.listing=dramaProgrammeReference(context.listing,fresh);
  }
  const report=error=>{let code='COMMENTARY_RESULT',detail='UNSPECIFIED';try{const c=error?.code,d=error?.safeDetail;if(typeof c==='string'&&['COMMENTARY_ABORTED','COMMENTARY_TIMEOUT','COMMENTARY_PROVIDER','COMMENTARY_RESPONSE','COMMENTARY_INPUT','COMMENTARY_CONFIG','COMMENTARY_POLICY'].includes(c))code=c;if(typeof d==='string'&&(/^HTTP_[1-5][0-9]{2}$/.test(d)||['UND_ERR_CONNECT_TIMEOUT','CERT_HAS_EXPIRED','ECONNRESET','ENOTFOUND','UNABLE_TO_VERIFY_LEAF_SIGNATURE','FETCH_FAILED','HTTP_INVALID','BODY_OR_JSON','RESULT_SHAPE_OR_LIMIT','RESULT_TOO_LARGE','EVIDENCE_SHAPE','EVIDENCE_QUOTE_LIMIT','DUPLICATE_REFERENCE','UNMATCHED_QUOTE','SUPPORT_TOO_WIDE'].includes(d)))detail=d}catch{}try{reportError({code,detail})}catch{}};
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
   // Claim the request before billing and include a room revision check when
   // room authority and request records live in the same store.
   const roomStateKey=roomKeyForId(body.roomId);
   const requestKey='AI_REQ#'+body.roomId+'#'+hash(body.requestId);
   let reserved=false;
   let authorization=item;
   for(let attempt=0;attempt<8;attempt++){
    const authorized=authorization?.data;
    if(!authorised(authorized,now()))return reply(403,{code:'COMMENTARY_HOST'},true);
    if(authorized.creationClass!==undefined&&authorized.creationClass!=='public')return reply(503,{code:'COMMENTARY_UNAVAILABLE'},true);
    if(await requestStore.get(requestKey))return reply(409,{code:'COMMENTARY_DUPLICATE'},true);
    reserved=await requestStore.transact([
     ...(requestStore===store?[{key:roomStateKey,expected:authorization.version,check:true}]:[]),
     {key:requestKey,expected:undefined,data:{reservedAt:t},expiresAtMs:authorized.expiresAtMs}
    ]);
    if(reserved)break;
    authorization=await store.get(roomStateKey);
   }
   if(!reserved)return reply(503,{code:'COMMENTARY_UNAVAILABLE'},true);
   // Failed or uncertain provider calls retain the claim. Duplicates never
   // replay a provider call, and the claim contains no transcript or output.
   const checkRoom=async()=>{
    const current=await store.get(roomStateKey);
    if(!authorised(current?.data,now()))return null;
    return {key:roomStateKey,expected:current.version,check:true};
   };
   if(!await checkRoom())return reply(409,{code:'COMMENTARY_STALE'},true);
   const roomAuthorization={roomId:room.roomId,store,check:checkRoom};
   let result;
   try{const generated=await generate({transcripts,...(purpose!=='commentary'?{purpose}:{}),...(freshRefs?{freshRefs}:{}),...(context?{context}:{})},roomAuthorization);result=purpose==='event-selection'?validateEventSelectionResult(generated,transcripts):purpose==='editor'?validateEditorResult({kind:generated.kind,headline:generated.headline,text:generated.text,significance:generated.significance,evidence:generated.evidence,model:generated.model,...(generated.notes?.length?{notes:generated.notes}:{}),...(generated.explainer?{explainer:generated.explainer}:{}),...(context?.lookedUp&&generated.background?{background:generated.background}:{}),...(context?.take===true&&generated.take?{take:generated.take}:{}),...(generated.revises?{revises:generated.revises}:{})},transcripts,freshRefs):validateCommentaryResult({text:generated.text,evidence:generated.evidence,model:generated.model},transcripts,purpose)}catch(error){
    let code;try{code=error?.code}catch{}
    report(error);
    if(code==='COMMENTARY_UNAVAILABLE')return reply(503,{code:'COMMENTARY_UNAVAILABLE'},true);
    if(code==='COMMENTARY_POLICY')return reply(422,{code:'COMMENTARY_DECLINED'},true);
    return reply(503,{code:'COMMENTARY_FAILED'},true);
   }
   const current=(await store.get(roomKeyForId(body.roomId)))?.data;
   if(!authorised(current,now()))return reply(409,{code:'COMMENTARY_STALE'},true);
   return reply(200,{requestId:body.requestId,result},true);
  }catch{return reply(503,{code:'COMMENTARY_UNAVAILABLE'},true)}
 };
}

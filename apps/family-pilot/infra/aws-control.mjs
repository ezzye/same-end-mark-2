import {makeScreenReadingHandler,SCREEN_READING_BODY_LIMIT} from './screen-reading-gateway.mjs';
import {createScreenVisionReaderFromEnv,screenVisionConfigured} from './screen-vision-provider.mjs';
import {makeProgrammeListingHandler} from './programme-listing.mjs';
import {createMediaLadderService} from './media-ladder-service.mjs';
import {ROOM_LIFETIME_MS} from '../room-lifetime.mjs';
import {descriptionAllowed,validDescription} from './description-relay.mjs';
import {makeKinesisTurnProvider} from './turn-provider.mjs';
import {holderInventoryValid,holderLookupValid,replaceHolderInventory,holderLookupAllowed,findHolders} from './holder-directory.mjs';
import {makeRoomDirectory,approvedViewer,admittedViewerSession,rememberViewerSession,RoomCapacityError} from './room-directory.mjs';
import {applyPublisherRecord,publisherSnapshot,PublisherStaleDecision} from './publisher-registry.mjs';
import {registerMemberBinding,memberBindingSnapshot} from './member-bindings.mjs';
import {commitPublisherPost,commitPublisherCaption,commitPublisherRendition,commitPublisherAudio,commitPublisherStill,readPublisherPostIndex,publisherPostSnapshotFor} from './publisher-post-index.mjs';
import {parseFrontendOrigins} from './frontend-origins.mjs';
import {CHAT_ROOM_PROFILE} from '../room-profile.mjs';
import {deliverySettings,deliverySettingsFromJson} from '../delivery-policy.mjs';
import {audioDeliverySettings,audioDeliverySettingsFromJson} from '../audio-delivery-policy.mjs';
// Isolated metadata coordinator. No media bytes are accepted or served.
import {randomBytes, createHash, timingSafeEqual} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {ASR_HTTP_ASSETS} from '../asr-assets.mjs';
import {PAGE_ASSETS} from '../photo-assets.mjs';
import {readRenditionAssets} from '../scripts/read-rendition-assets.mjs';
import {makeStateStore} from './state-store.mjs';
import {makePublicAdmission} from './public-admission.mjs';
import {roomStorageKey as keyForRoom,standaloneRoomId} from '../room-storage-key.mjs';
import {validateHead, validSignal, validSignalV2, shouldAcceptHeadV2} from '../server.mjs';
import {PROFILE_V2,validateHeadV2,validateHeadTransitionV2,validateWelcomeCapacityV2,validSourceKeyV2} from '../protocol-v2.mjs';
const random=n=>randomBytes(n).toString('base64url');
const hash=s=>createHash('sha256').update(s).digest('hex');
const equal=(v,h)=>typeof v==='string'&&v.length<128&&typeof h==='string'&&timingSafeEqual(Buffer.from(hash(v),'hex'),Buffer.from(h,'hex'));
const exact=(o,k)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(x=>k.includes(x));
const exactV2=(o,k)=>exact(o,k)&&Object.keys(o).length===k.length;
const joinV2=(o,required,optional)=>exact(o,[...required,...optional])&&required.every(k=>Object.hasOwn(o,k))&&[PROFILE_V2,CHAT_ROOM_PROFILE].includes(o.profile)&&typeof o.forwarding==='boolean';
const safeKey=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s);
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Permissions-Policy':'camera=(), microphone=(), display-capture=(self)','Content-Security-Policy':"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; connect-src 'self' wss:; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"};
const response=(statusCode,body,extra={})=>({statusCode,headers:{...headers,...extra},body:typeof body==='string'?body:JSON.stringify(body)});
const normalize=h=>Object.fromEntries(Object.entries(h||{}).map(([k,v])=>[k.toLowerCase(),v]));
const available=(room,now)=>room&&room.expiresAtMs>now&&(!room.pendingUntil||room.pendingUntil>now);
const copy=x=>structuredClone(x);

// Storage contract supports optimistic, multi-item compare-and-swap; tests inject a memory implementation.
export function makeAdapter({store,post,disconnect,secret,signalUrl,holderLookup=false,iceServers=[],turnProvider,now=()=>Date.now(),readAsset,readTranscriptionAsset,readFontAsset,commentary,programmeLookup,screenVisionReader,additionalFrontendOrigins=[],publicCreation=false,publicIdentitySecret,deliveryPolicy,audioDeliveryPolicy,renditionAssets,mediaLadder:mediaLadderConfiguration,logAdmission=entry=>console.log(JSON.stringify(entry))}={}){
 deliveryPolicy=deliveryPolicy===undefined?deliverySettingsFromJson(process.env.PILOT_DELIVERY_POLICY_JSON):deliverySettings(deliveryPolicy);
 audioDeliveryPolicy=audioDeliveryPolicy===undefined?audioDeliverySettingsFromJson(process.env.PILOT_AUDIO_DELIVERY_POLICY_JSON):audioDeliverySettings(audioDeliveryPolicy);
 if(!store||!post||!disconnect||typeof secret!=='string'||secret.length<32||!/^wss:\/\//.test(signalUrl||''))throw Error('Invalid coordinator configuration');
 if(publicCreation&&publicIdentitySecret===secret)throw Error('Public identity secret must be independent');
 const admission=makePublicAdmission({enabled:publicCreation,secret:publicIdentitySecret});
 const allowedOrigins=parseFrontendOrigins(additionalFrontendOrigins);
 const secretHash=hash(secret);
 // Older cached pages require these historical wire values to recognise the coordinator.
 const ai=commentary&&typeof commentary.url==='string'&&/^https:\/\/[a-z0-9]+\.lambda-url\.eu-west-1\.on\.aws\/$/.test(commentary.url)?{available:commentary.available===true,url:commentary.url,requestPolicy:'unmetered',intervalMs:30000,maxRequests:240,editor:1}:undefined;
 const mediaLadder=createMediaLadderService({configuration:mediaLadderConfiguration,getRoom:async id=>(await getRoom(id))?.data,store,clock:now});
 const security=ai?{...headers,'Content-Security-Policy':headers['Content-Security-Policy'].replace("connect-src 'self' wss:","connect-src 'self' wss: "+new URL(ai.url).origin)}:{...headers};
 if(mediaLadder)security['Content-Security-Policy']=security['Content-Security-Policy'].replace("connect-src 'self' wss:","connect-src 'self' wss: "+mediaLadder.config.storageOrigin);
 const answerBase=(status,body,extra={})=>({...response(status,body,extra),headers:{...security,...extra}});
 async function getRoom(id){const key=keyForRoom(id);if(!key)return null;const item=await store.get(key);return item?.data?.roomId===id?item:null;}
 const relayGate=async room=>{if(!/^ROOM#3[2-4]$/.test(keyForRoom(room.roomId)))return null;try{const gate=await store.get('DESCRIPTION-PILOT');return descriptionAllowed(gate?.data,room,now())?gate:null}catch{return null}};
 const skipWrite=Symbol('skipWrite');
 const roomWrite=(item,room)=>({key:keyForRoom(room.roomId),expected:item?.version,data:room,expiresAtMs:room.expiresAtMs,...(standaloneRoomId(room.roomId)&&room.listing?.listed===true?{listedDirectory:true}:{})});
 async function mutateRoom(id,fn){for(let attempt=0;attempt<8;attempt++){const item=await getRoom(id);if(!item||!available(item.data,now()))throw Error('Room unavailable');const room=copy(item.data);const result=fn(room);if(result===skipWrite)return {room,result:false};if(await store.transact([roomWrite(item,room)]))return {room,result};}throw Error('Concurrent room update');}
 async function directoryRooms(){
  const rooms=new Map();
  const read=async keys=>Promise.all(keys.map(async key=>{
   if(rooms.has(key))return;
   const room=(await store.get(key))?.data;
   // The index is eventually consistent. Only the current, exact base record
   // can authorise discovery. Restricted pilot rows never enter this list.
   if(available(room,now())&&room.listing?.listed===true&&keyForRoom(room.roomId)===key)rooms.set(key,room);
  }));
  for(let offset=0;offset<32;offset+=16)await read(Array.from({length:16},(_,index)=>'ROOM#'+(offset+index)));
  for await(const keys of store.listedRoomKeys?.()??[])await read(keys.filter(key=>typeof key==='string'&&key.startsWith('ROOM#')&&standaloneRoomId(key.slice(5))));
  return [...rooms.values()];
 }
 const programmeListing = makeProgrammeListingHandler(async (id, token) => {
  const room = (await getRoom(id))?.data;
  return available(room, now()) && equal(token, room.hostHash);
 }, programmeLookup);
 const screenReading=makeScreenReadingHandler(async(id,token)=>{
  const authorised=async()=>{const item=await getRoom(id),room=item?.data;return available(room,now())&&room.started&&Object.values(room.members||{}).some(m=>m.role==='host'&&m.ready)&&equal(token,room.hostHash)?item:null};
  const item=await authorised();if(!item)return null;
  return {roomId:item.data.roomId,expiresAtMs:item.data.expiresAtMs,roomAuthorizationCheck:async()=>{const live=await authorised();return live?{key:keyForRoom(id),expected:live.version,check:true}:null}};
 },screenVisionReader ?? createScreenVisionReaderFromEnv({store,now}));
 const directory=makeRoomDirectory({now,directSecret:secret,hostAuthorised:(r,t)=>equal(t,r.hostHash),viewerAuthorised:(r,t)=>equal(t,r.viewerHash),mutate:mutateRoom,list:directoryRooms});
 async function removeConnection(id,expected,quiet=false){const c=await store.get(`CONN#${id}`);if(!c||expected&&(c.version!==expected.version||c.data.memberId!==expected.memberId||c.data.roomId!==expected.roomId))return;for(let attempt=0;attempt<8;attempt++){const item=await getRoom(c.data.roomId);if(!item){await store.transact([{key:`CONN#${id}`,expected:c.version,remove:true}]);return;}const room=copy(item.data),member=room.members[id];if(expected&&member?.id!==expected.memberId)return;delete room.members[id];if(member?.ready)room.membershipRevision=(room.membershipRevision||0)+1;if(room.started&&Object.keys(room.members).length===0&&room.profile!==CHAT_ROOM_PROFILE)room.expiresAtMs=now()-1;if(await store.transact([roomWrite(item,room),{key:`CONN#${id}`,expected:c.version,remove:true}])){if(member?.ready){const message={type:'peer-left',id:member.id,revision:room.membershipRevision};if(quiet)return {room,message};await broadcast(room,message,id)}return;}}}
 async function send(id,value){try{await post(id,JSON.stringify(value));}catch(e){if(e?.name==='GoneException'||e?.$metadata?.httpStatusCode===410)await removeConnection(id);else throw e;}}
 async function broadcast(room,message,except){await Promise.all(Object.entries(room.members).filter(([id,m])=>id!==except&&m.ready).map(([id])=>send(id,message)));}
 // The production SDK observes AbortSignal; a timeout never authorizes removal.
 async function boundedPost(id,message){const controller=new AbortController();let timer;try{await Promise.race([post(id,JSON.stringify(message),{abortSignal:controller.signal}),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('probe timeout'))},1000)})]);return 'ok'}catch(e){return e?.name==='GoneException'||e?.$metadata?.httpStatusCode===410?'gone':'failed'}finally{clearTimeout(timer)}}
 async function http(event){const h=normalize(event.headers),method=event.requestContext?.http?.method,path=event.rawPath,sameOrigin=`https://${event.requestContext?.domainName}`,origin=h.origin;
  const trusted=origin===sameOrigin||allowedOrigins.includes(origin);
  const answer=(status,body,extra={})=>answerBase(status,body,{Vary:'Origin',...(trusted?{'Access-Control-Allow-Origin':origin}:{}),...extra});
  if(origin&&!trusted)return answer(403,{error:'Origin denied'});
  if((method==='POST'||method==='OPTIONS')&&!trusted)return answer(403,{error:'Origin required'});
  if(method==='OPTIONS'){
   const requested=String(h['access-control-request-headers']||'').toLowerCase().split(',').map(x=>x.trim()).filter(Boolean), requestedMethod=h['access-control-request-method'];
   const route=(['/api/config','/api/directory'].includes(path)&&requestedMethod==='GET')||(['/api/rooms','/api/pilot-rooms','/api/socket-ticket','/api/directory','/api/programme-listing','/api/screen-reading'].includes(path)&&requestedMethod==='POST');
   const validHeaders=requestedMethod==='GET'?requested.length===0:requested.every(x=>['content-type','x-create-key'].includes(x))&&(['/api/rooms','/api/pilot-rooms'].includes(path)||!requested.includes('x-create-key'));
   if(!route||!validHeaders)return answer(403,{error:'Preflight denied'});
   return answer(204,'',{'Access-Control-Allow-Methods':requestedMethod,'Access-Control-Allow-Headers':['/api/rooms','/api/pilot-rooms'].includes(path)?'content-type, x-create-key':'content-type','Access-Control-Max-Age':'300'});
  }
  if(path==='/api/screen-reading'&&method==='POST'&&(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(h['content-type']||'')||h['content-encoding']))return answer(415,{status:'unavailable'});
  let body={};if(method==='POST'){if(event.isBase64Encoded||typeof event.body!=='string'||Buffer.byteLength(event.body)>(path==='/api/screen-reading'?SCREEN_READING_BODY_LIMIT:2048))return answer(413,{error:'Request too large'});try{body=JSON.parse(event.body)}catch{return answer(400,{error:'Invalid request'})}}
  if(path==='/api/screen-reading'&&method==='POST'){const result=await screenReading(body);return answer(result.status,result.data);}
  if(path==='/api/programme-listing'&&method==='POST'){
   const result=await programmeListing(body);return answer(result.status,result.data);
  }
  if(path==='/api/directory'&&['GET','POST'].includes(method)){const result=await directory(method,body);return answer(result.status,result.data);}
  if(method==='GET'&&path==='/health')return answer(200,{ok:true,mediaServer:false});
  if(method==='GET'&&path==='/api/config')return answer(200,{testMode:false,screenVisionAvailable:typeof screenVisionReader==='function'||screenVisionConfigured(process.env,now()),deliveryPolicy,audioDeliveryPolicy,...(mediaLadder?{mediaLadder:mediaLadder.config}:{}),...(holderLookup?{holderLookup:1}:{}),...(renditionAssets?{renditionWorker:renditionAssets.asset}:{}),publicCreation:admission.enabled,signalUrl,socketAuth:'ticket',viewerResume:true,publisherAuthority:1,memberHistory:1,publisherPostIndex:1,publisherPostPerSource:32,publisherCaptionIndex:1,publisherRenditionIndex:1,publisherLadderIndex:2,publisherAudioIndex:1,publisherStillIndex:1,roomChatVersion:1,chatRoomProfile:CHAT_ROOM_PROFILE,maxPeers:8,...(ai?{commentary:ai}:{})});
  if(method==='GET'&&(path==='/'||path==='/app.js')){const data=await readAsset(path);return answer(200,data,{'Content-Type':path==='/'?'text/html; charset=utf-8':'text/javascript; charset=utf-8'});}
  if(method==='GET'&&renditionAssets&&path===renditionAssets.asset.path)return {...answer(200,renditionAssets.bytes.toString('base64'),{'Content-Type':renditionAssets.asset.mime,'Cache-Control':'public, max-age=31536000, immutable'}),isBase64Encoded:true};
  if(method==='GET'&&Object.hasOwn(PAGE_ASSETS,path)){
   if(!readFontAsset)return answer(404,{error:'Font assets unavailable'});
   const asset=PAGE_ASSETS[path],data=Buffer.from(await readFontAsset(path));
   if(data.length!==asset.bytes)return answer(503,{error:'Font asset incomplete'});
   return {...answer(200,data.toString('base64'),{'Content-Type':asset.mime}),isBase64Encoded:true};
  }
  if(method==='GET'&&Object.hasOwn(ASR_HTTP_ASSETS,path)){
   if(!readTranscriptionAsset)return answer(404,{error:'Local transcription assets unavailable'});
   const asset=ASR_HTTP_ASSETS[path],data=Buffer.from(await readTranscriptionAsset(path));
   if(data.length>4*1024*1024||asset.bytes!==undefined&&data.length!==asset.bytes)return answer(503,{error:'Local transcription asset incomplete'});
   return {...answer(200,data.toString('base64'),{'Content-Type':asset.mime}),isBase64Encoded:true};
  }
  if(method==='POST'&&['/api/rooms','/api/pilot-rooms'].includes(path)){
   const isPilot=path==='/api/pilot-rooms';
   const hasKey=Object.hasOwn(h,'x-create-key');
   if((isPilot&&!hasKey)||(hasKey&&!equal(h['x-create-key'],secretHash)))return answer(403,{error:'Host access key required'});
   const isPublic=!hasKey;
   if(isPublic&&!admission.enabled)return answer(403,{error:'Host access key required'});
   if(!(exact(body,['sourceKey'])&&body.profile===undefined||exactV2(body,['sourceKey','profile'])&&[PROFILE_V2,CHAT_ROOM_PROFILE].includes(body.profile))||!safeKey(body.sourceKey)||body.profile!==undefined&&!validSourceKeyV2(body.sourceKey))return answer(400,{error:'Invalid source key'});
   if(isPublic&&!admission.hasTrustedAddress(event.requestContext?.http?.sourceIp))return answer(403,{error:'Room creation unavailable'});
   const nowMs=now(),hostToken=random(32),viewerToken=random(32);
   const denied=()=>{
    const candidate=event.requestContext?.requestId;
    const requestId=typeof candidate==='string'&&/^[A-Za-z0-9_=-]{1,128}$/.test(candidate)?candidate:undefined;
    const code='contention',error='Room creation is busy. Please try again shortly.';
    const reasons=[code],record={event:'public-admission-denied',...(requestId?{requestId}:{}),reasons,time:new Date(nowMs).toISOString()};
    try{logAdmission(record)}catch{} // Diagnostics must not change the admission decision.
    return answer(429,{error,code,reasons,...(requestId?{requestId}:{})});
   };
   const expiresAtMs=nowMs+ROOM_LIFETIME_MS;
   const reserveRoom=async(roomId,old)=>{
    const room={roomId,hostHash:hash(hostToken),viewerHash:hash(viewerToken),sourceKey:body.sourceKey,...(body.profile?{profile:body.profile}:{}),...(isPublic?{creationClass:'public'}:{}),expiresAtMs,pendingUntil:nowMs+120000,members:{},head:null,lastHeadSequence:-1,epochId:null};
    if(await store.transact([roomWrite(old,room)]))return answer(201,{roomId,hostToken,viewerToken,sourceKey:body.sourceKey,expiresAtMs,...(body.profile?{profile:body.profile}:{})});
   };
   for(let attempt=0;attempt<8;attempt++){
    if(!isPilot){
     // A conditional put prevents even a random ID collision from overwriting a room.
     const created=await reserveRoom(random(16));
     if(created)return created;
     continue;
    }
    for(let slot=32;slot<35;slot++){
     const old=await store.get(`ROOM#${slot}`);
     if(old&&available(old.data,nowMs))continue;
     const created=await reserveRoom(`${slot}-${random(16)}`,old);
     if(created)return created;
    }
   }
   if(isPublic)return denied();
   return answer(429,{error:'Room creation is busy. Please try again later.'});
  }
  if(method==='POST'&&path==='/api/socket-ticket'){
   if(!(exact(body,['roomId','token','sourceKey','forwarding','viewerSessionKey','roomChatVersion'])&&body.profile===undefined||joinV2(body,['roomId','token','sourceKey','forwarding','profile'],['viewerSessionKey','roomChatVersion']))||(body.roomChatVersion!==undefined&&body.roomChatVersion!==1)||(body.profile===CHAT_ROOM_PROFILE&&body.roomChatVersion!==1)||(body.viewerSessionKey!==undefined&&!safeKey(body.viewerSessionKey))||!safeKey(body.sourceKey)||body.profile===PROFILE_V2&&typeof body.forwarding!=='boolean'||typeof body.token!=='string')return answer(400,{error:'Invalid join'});
   let probed=false;
   for(let attempt=0;attempt<8;attempt++){
    const item=await getRoom(body.roomId),room=item&&copy(item.data);if(!available(room,now())||room.sourceKey!==body.sourceKey||room.profile!==body.profile)return answer(403,{error:'Invitation unavailable'});
    const sessionHash=body.viewerSessionKey?hash(body.viewerSessionKey):undefined;
    const role=equal(body.token,room.hostHash)?'host':(equal(body.token,room.viewerHash)||approvedViewer(room,body.token)||admittedViewerSession(room,sessionHash,body.token))?'viewer':null;
    if(sessionHash&&role!=='viewer')return answer(403,{error:'Join unavailable'});const matches=sessionHash?Object.entries(room.members).filter(([,m])=>m.role==='viewer'&&m.sessionHash===sessionHash):[];if(matches.length>1)return answer(403,{error:'Join unavailable'});const previous=matches[0];if(!role)return answer(403,{error:'Join unavailable'});let previousConnection;if(previous){previousConnection=await store.get(`CONN#${previous[0]}`);if(!previousConnection||previousConnection.data.roomId!==room.roomId||previousConnection.data.memberId!==previous[1].id||previousConnection.data.sessionHash!==sessionHash)return answer(403,{error:'Join unavailable'});}const currentMembers=Object.entries(room.members).filter(([id,m])=>(m.ready||m.joinedAt+10000>now())&&id!==previous?.[0]);const hostConflict=role==='host'&&currentMembers.some(([,m])=>m.role==='host');if(hostConflict&&room.profile!==CHAT_ROOM_PROFILE)return answer(403,{error:'Join unavailable'});if(currentMembers.length>=8||hostConflict){
     if(room.profile!==CHAT_ROOM_PROFILE)return answer(403,{error:new RoomCapacityError().message,code:'room-full'});
     // Socket-ticket admission only; directory requests retain existing capacity behavior.
     // Only an authenticated admission may claim the room-wide cooldown. Never
     // evict on age, a timeout, or an error other than API Gateway Gone.
     if(probed||room.capacityProbeUntil>now())return answer(403,{error:new RoomCapacityError().message,code:'room-full'});
     room.capacityProbeUntil=now()+10000;if(!await store.transact([roomWrite(item,room)]))continue;probed=true;
     const candidates=hostConflict?currentMembers.filter(([,m])=>m.ready&&m.role==='host'):currentMembers.filter(([,m])=>m.ready);
     await Promise.all(candidates.map(async([id,member])=>{
      const c=await store.get(`CONN#${id}`);if(!c||c.data.roomId!==room.roomId||c.data.memberId!==member.id)return;
      if(await boundedPost(id,{type:'pong'})!=='gone')return;
      const removed=await removeConnection(id,{version:c.version,memberId:member.id,roomId:room.roomId},true);
      if(removed)await Promise.all(Object.entries(removed.room.members).filter(([,m])=>m.ready).map(([peer])=>boundedPost(peer,removed.message)));
     }));continue;
    }
    const windowStart=room.ticketWindowStart||now();if(now()-windowStart>=10000){room.ticketWindowStart=now();room.ticketCount=0;}else room.ticketWindowStart=windowStart;
    if((room.ticketCount||0)>=16)return answer(429,{error:'Please retry later'});room.ticketCount=(room.ticketCount||0)+1;
    const ticket=random(32),expiresAtMs=now()+10000;const data={roomId:room.roomId,role,sourceKey:room.sourceKey,...(room.profile?{profile:room.profile}:{}),forwarding:role==='host'||body.forwarding===true,...(body.roomChatVersion===1?{roomChatVersion:1}:{}),origin:h.origin,expiresAtMs,...(sessionHash?{sessionHash,previous:previous?{connectionId:previous[0],memberId:previous[1].id}:null}:{})};
    if(await store.transact([roomWrite(item,room),{key:`TICKET#${hash(ticket)}`,expected:undefined,data,expiresAtMs},...(previousConnection?[{key:`CONN#${previous[0]}`,expected:previousConnection.version,check:true}]:[])]))return answer(200,{ticket});
   }return answer(503,{error:'Please retry'});
  }
  return answer(404,{error:'Not found'});
 }
 async function connect(event){
  const h=normalize(event.headers),protocols=String(h['sec-websocket-protocol']||'').split(',').map(x=>x.trim()),ticket=protocols[1],id=event.requestContext.connectionId;
  if(protocols.length!==2||protocols[0]!=='semk2'||!safeKey(ticket))return response(403,'Denied');
  const tk=`TICKET#${hash(ticket)}`,claim=await store.get(tk);if(!claim||claim.data.expiresAtMs<=now()||h.origin!==claim.data.origin)return response(403,'Denied');const info=claim.data;
  for(let n=0;n<8;n++){
   const item=await getRoom(info.roomId);if(!item||!available(item.data,now())||item.data.sourceKey!==info.sourceKey||item.data.profile!==info.profile||info.expiresAtMs<=now())return response(403,'Denied');
   const room=copy(item.data),stale=[];
   // A ticket binds to the exact logical member observed at issuance. A newer
   // member with the same secret makes an older ticket unusable.
   let replaced;
   if(info.sessionHash){
    if(info.role!=='viewer')return response(403,'Denied');
    const matches=Object.entries(room.members).filter(([,m])=>m.role==='viewer'&&m.sessionHash===info.sessionHash);
    if(matches.length>1)return response(403,'Denied');
    const match=matches[0];
    if(!!match!==!!info.previous||match&&(!info.previous||match[0]!==info.previous.connectionId||match[1].id!==info.previous.memberId))return response(403,'Denied');
    if(match){const connection=await store.get(`CONN#${match[0]}`);if(!connection||connection.data.memberId!==match[1].id||connection.data.sessionHash!==info.sessionHash)return response(403,'Denied');replaced={id:match[0],member:match[1],connection};delete room.members[match[0]];if(match[1].ready)room.membershipRevision=(room.membershipRevision||0)+1;}
   }
   for(const [other,member] of Object.entries(room.members))if(!member.ready&&member.joinedAt+10000<=now()){const connection=await store.get(`CONN#${other}`);stale.push({id:other,connection});delete room.members[other];}
   if(Object.keys(room.members).length>=8||info.role==='host'&&Object.values(room.members).some(m=>m.role==='host'))return response(403,'Denied');
   const member={id:random(12),role:info.role,forwarding:info.forwarding,...(info.roomChatVersion===1?{roomChatVersion:1}:{}),ready:false,joinedAt:now(),...(info.sessionHash?{sessionHash:info.sessionHash}:{})};room.members[id]=member;
   const data={roomId:room.roomId,role:info.role,sourceKey:info.sourceKey,...(info.profile?{profile:info.profile}:{}),memberId:member.id,...(info.roomChatVersion===1?{roomChatVersion:1}:{}),expiresAtMs:room.expiresAtMs,...(info.sessionHash?{sessionHash:info.sessionHash}:{})};
   const removed=[...stale.filter(x=>x.connection).map(x=>({key:`CONN#${x.id}`,expected:x.connection.version,remove:true})),...(replaced?[{key:`CONN#${replaced.id}`,expected:replaced.connection.version,remove:true}]:[])];
   if(await store.transact([{key:tk,expected:claim.version,remove:true},roomWrite(item,room),{key:`CONN#${id}`,expected:undefined,data,expiresAtMs:room.expiresAtMs},...removed])){
    if(replaced?.member.ready)await broadcast(room,{type:'peer-left',id:replaced.member.id,revision:room.membershipRevision},id);
    await Promise.all([...stale.map(x=>x.id),...(replaced?[replaced.id]:[])].map(x=>disconnect(x).catch(()=>{})));
    return response(200,'',{'Sec-WebSocket-Protocol':'semk2'});
   }
  }return response(403,'Denied');
 }
 async function message(event){const id=event.requestContext.connectionId,conn=await store.get(`CONN#${id}`);if(!conn||conn.data.expiresAtMs<=now())return response(403,'Denied');if(event.isBase64Encoded||typeof event.body!=='string'||Buffer.byteLength(event.body)>30*1024){await disconnect(id);return response(413,'Rejected');}let m;try{m=JSON.parse(event.body)}catch{await disconnect(id);return response(400,'Rejected')};try{const item=await getRoom(conn.data.roomId);if(!item||!available(item.data,now()))throw Error('expired');const current=item.data.members[id];if(!current||current.id!==conn.data.memberId)throw Error('missing member');if(!current.ready){if(!(exact(m,['type','roomId','token','sourceKey','forwarding','roomChatVersion'])&&m.profile===undefined||(exactV2(m,['type','roomId','token','sourceKey','forwarding','profile'])||exactV2(m,['type','roomId','token','sourceKey','forwarding','profile','roomChatVersion']))&&[PROFILE_V2,CHAT_ROOM_PROFILE].includes(m.profile))||(m.profile===CHAT_ROOM_PROFILE&&m.roomChatVersion!==1)||m.roomChatVersion!==conn.data.roomChatVersion||current.roomChatVersion!==conn.data.roomChatVersion||m.type!=='auth'||m.profile===PROFILE_V2&&typeof m.forwarding!=='boolean'||m.roomId!==item.data.roomId||m.sourceKey!==conn.data.sourceKey||m.profile!==conn.data.profile||!(conn.data.role==='host'?equal(m.token,item.data.hostHash):(equal(m.token,item.data.viewerHash)||approvedViewer(item.data,m.token)||admittedViewerSession(item.data,current.sessionHash,m.token))))throw Error('invalid auth');const {room}=await mutateRoom(conn.data.roomId,r=>{if(!r.members[id]||r.members[id].ready||!(conn.data.role==='host'?equal(m.token,r.hostHash):(equal(m.token,r.viewerHash)||approvedViewer(r,m.token)||admittedViewerSession(r,r.members[id]?.sessionHash,m.token))))throw Error('invalid member');r.members[id].ready=true;if(r.members[id].role==='viewer')rememberViewerSession(r,r.members[id].sessionHash,m.token);r.membershipRevision=(r.membershipRevision||0)+1;if(r.members[id].role==='host'){r.started=true;r.pendingUntil=null;}});const turn=turnProvider?await Promise.resolve().then(()=>turnProvider(`${room.roomId}:${current.id}`)).catch(()=>null):null;const active=await getRoom(room.roomId),activeConn=await store.get(`CONN#${id}`);if(!active||!available(active.data,now())||active.data.members[id]?.id!==current.id||!active.data.members[id]?.ready||activeConn?.data.memberId!==current.id)return response(403,'Denied');const peers=Object.entries(active.data.members).filter(([other,p])=>other!==id&&p.ready).map(([,p])=>({id:p.id,role:p.role,forwarding:p.forwarding,...(p.roomChatVersion===1?{roomChatVersion:1}:{})}));const welcome={type:'welcome',roomId:room.roomId,selfId:current.id,role:current.role,sourceKey:room.sourceKey,expiresAtMs:room.expiresAtMs,peers,iceServers:[...iceServers,...(turn?.iceServers||[])],...(turnProvider?{iceRefresh:true,iceStaticCount:iceServers.length}:{}),...(turn?{iceExpiresAtMs:turn.expiresAtMs}:{}),head:active.data.head,revision:active.data.membershipRevision,...(room.profile?{profile:room.profile}:{}),...(await relayGate(active.data)?{descriptionRelay:1}:{})};if(Buffer.byteLength(JSON.stringify(welcome))>30*1024&&turn){welcome.iceServers=iceServers;delete welcome.iceExpiresAtMs;}await send(id,welcome);await broadcast(room,{type:'peer-joined',peer:{id:current.id,role:current.role,forwarding:current.forwarding,...(current.roomChatVersion===1?{roomChatVersion:1}:{})},revision:room.membershipRevision},id);return response(200,'');}
   if(turnProvider&&m.type==='ice-config-request'&&exactV2(m,['type'])){
    // The room CAS makes this rate limit effective across Lambda instances.
    const {result}=await mutateRoom(item.data.roomId,r=>{const peer=r.members[id];if(!peer?.ready||peer.id!==conn.data.memberId)throw Error('invalid member');if(peer.turnRequestedAt!==undefined&&now()-peer.turnRequestedAt<30000)return skipWrite;peer.turnRequestedAt=now();return true;});
    if(result){const turn=await Promise.resolve().then(()=>turnProvider(`${item.data.roomId}:${current.id}`)).catch(()=>null);const fresh=await getRoom(item.data.roomId),c=await store.get(`CONN#${id}`);if(fresh&&available(fresh.data,now())&&fresh.data.members[id]?.ready&&fresh.data.members[id].id===conn.data.memberId&&c?.data.memberId===conn.data.memberId)await send(id,{type:'ice-config',iceServers:turn?.iceServers||[],...(turn?{expiresAtMs:turn.expiresAtMs}:{})});}
   }
   else if(m.type==='media-ladder-request'){let result;try{result=mediaLadder?await mediaLadder.receive(m,{roomId:item.data.roomId,peerId:current.id,sourceKey:m.sourceKey}):{type:'media-ladder-result',requestId:m.requestId,error:'Smaller video unavailable'}}catch{result={type:'media-ladder-result',requestId:m.requestId,error:'Smaller video unavailable'}}const live=await getRoom(item.data.roomId);if(live?.data?.members?.[id]?.id===current.id&&available(live.data,now()))await send(id,result);}
   else if(m.type==='description-put'||m.type==='description-get'){
    // Feature failure or a disabled cohort must never interrupt normal P2P.
    try{
     const gate=await relayGate(item.data);
     if(gate&&m.type==='description-put'&&exactV2(m,['type','card'])&&current.role==='host'&&validDescription(m.card,item.data,now())){
      const k=`DESCRIPTION#${item.data.roomId}`;
      for(let attempt=0;attempt<3;attempt++){
       const live=await getRoom(item.data.roomId),peer=live?.data?.members?.[id];
       if(!live||!available(live.data,now())||!peer?.ready||peer.id!==conn.data.memberId||peer.role!=='host'||!descriptionAllowed(gate.data,live.data,now())||!validDescription(m.card,live.data,now()))break;
       const previous=await store.get(k);if(previous&&previous.data.card.issuedAtMs>=m.card.issuedAtMs)break;
       const until=Math.min(m.card.expiresAtMs,live.data.expiresAtMs,gate.data.expiresAtMs);
       if(await store.transact([{key:k,expected:previous?.version,data:{card:m.card,expiresAtMs:until},expiresAtMs:until},{key:keyForRoom(live.data.roomId),expected:live.version,check:true},{key:`CONN#${id}`,expected:conn.version,check:true},{key:'DESCRIPTION-PILOT',expected:gate.version,check:true}]))break;
      }
     }else if(m.type==='description-get'&&exactV2(m,['type','nonce'])&&typeof m.nonce==='string'&&/^[A-Za-z0-9_-]{22}$/.test(m.nonce)){
      let card=null;if(gate){const row=await store.get(`DESCRIPTION#${item.data.roomId}`);if(row?.data?.expiresAtMs>now()&&validDescription(row.data.card,item.data,now()))card=row.data.card;}
      await send(id,{type:'description-result',nonce:m.nonce,card});
     }
    }catch{} // P2P discovery remains independent of this optional relay.
   }
   else if(holderLookup&&item.data.profile===CHAT_ROOM_PROFILE&&m.type==='holder-inventory'){
    if(holderInventoryValid(m))try{await mutateRoom(item.data.roomId,r=>{const p=r.members[id];if(!p?.ready||p.id!==conn.data.memberId)return skipWrite;return replaceHolderInventory(p,m.hashes,now())||skipWrite})}catch{} // Directory errors must not break the room.
   }
   else if(holderLookup&&item.data.profile===CHAT_ROOM_PROFILE&&m.type==='holder-lookup'){
    if(holderLookupValid(m)){
     let peers=[];
     try{
      const rateKey=`HOLDER-RATE#${id}`,rateItem=await store.get(rateKey),rate=copy(rateItem?.data||{});
      if(holderLookupAllowed(rate,now())&&await store.transact([{key:rateKey,expected:rateItem?.version,data:rate,expiresAtMs:now()+60000}])){
       const candidates=findHolders(Object.values(item.data.members),current.id,m.hash,now());
       const connections=Object.entries(item.data.members).filter(([,member])=>candidates.includes(member.id));
       const available=await Promise.all(connections.map(async([connection,member])=>await boundedPost(connection,{type:'pong'})==='ok'?member.id:null));
       peers=available.filter(Boolean);
      }
     }catch{/* Let normal peer discovery handle a busy or unavailable directory. */}
     try{await post(id,JSON.stringify({type:'holder-result',hash:m.hash,peers}))}catch{/* Receiver may already have left. */}
    }
   }
   else if(m.type==='member-bind'&&exactV2(m,['type','key'])&&item.data.profile===CHAT_ROOM_PROFILE){
    const {room,result}=await mutateRoom(item.data.roomId,r=>{const peer=r.members[id];if(!peer?.ready||peer.id!==conn.data.memberId)throw Error('invalid member');if(!registerMemberBinding(r,peer,m.key,now()))return skipWrite;peer.memberBindingSubscribed=true;return true;});
    if(result){const snapshot=memberBindingSnapshot(room);await Promise.all(Object.entries(room.members).filter(([,p])=>p.ready&&p.memberBindingSubscribed).map(([connection])=>send(connection,snapshot)));}
   }
   else if(m.type==='member-bindings-sync'&&exactV2(m,['type'])&&item.data.profile===CHAT_ROOM_PROFILE){
    const {room,result}=await mutateRoom(item.data.roomId,r=>{const peer=r.members[id];if(!peer?.ready||peer.id!==conn.data.memberId)throw Error('invalid member');if(peer.memberBindingSyncAt!==undefined&&now()-peer.memberBindingSyncAt<1000)return skipWrite;peer.memberBindingSyncAt=now();peer.memberBindingSubscribed=true;return true;});if(result)await send(id,memberBindingSnapshot(room));
   }
   else if(m.type==='publisher-sync'&&(exactV2(m,['type'])||exactV2(m,['type','nonce'])&&safeKey(m.nonce))){
    const {room}=await mutateRoom(item.data.roomId,r=>{const peer=r.members[id];if(!peer?.ready||peer.id!==conn.data.memberId)throw Error('invalid member');if(peer.publisherSyncAt!==undefined&&now()-peer.publisherSyncAt<1000)throw Error('sync rate');peer.publisherSyncAt=now();peer.publisherSubscribed=true;});
    await send(id,{...publisherSnapshot(room,now()),...(m.nonce?{syncNonce:m.nonce}:{})});
   }
   else if(m.type==='publisher-post-sync'&&(exactV2(m,['type','nonce'])||exactV2(m,['type','nonce','maxPerSource'])&&m.maxPerSource===32||exactV2(m,['type','nonce','maxPerSource','includeCaptions'])&&m.maxPerSource===32&&m.includeCaptions===1||exactV2(m,['type','nonce','maxPerSource','includeRenditions'])&&m.maxPerSource===32&&m.includeRenditions===1||exactV2(m,['type','nonce','maxPerSource','includeRenditions'])&&m.maxPerSource===32&&['ladder-tiny/2','ladder-small/2','ladder-medium/2'].includes(m.includeRenditions)||exactV2(m,['type','nonce','maxPerSource','includeAudio'])&&m.maxPerSource===32&&m.includeAudio===1||exactV2(m,['type','nonce','maxPerSource','includeStills'])&&m.maxPerSource===32&&['primary','extra'].includes(m.includeStills))&&safeKey(m.nonce)){
    try{const {result}=await mutateRoom(item.data.roomId,r=>{const peer=r.members[id],at=now();if(!peer?.ready||peer.id!==conn.data.memberId||peer.postSyncAt!==undefined&&at-peer.postSyncAt<1000)throw Error('invalid member');const snapshot=readPublisherPostIndex(r,peer.id,at,m.includeCaptions===1,m.includeRenditions===1?true:m.includeRenditions,m.includeAudio===1,m.includeStills);peer.postSyncAt=at;peer.postSubscribed=true;return snapshot});await send(id,{type:'publisher-post-snapshot',nonce:m.nonce,...publisherPostSnapshotFor(result,m.maxPerSource)})}catch{await send(id,{type:'publisher-post-error',nonce:m.nonce})}
   }
   else if((m.type==='publisher-caption-commit'||m.type==='publisher-rendition-commit'||m.type==='publisher-audio-commit'||m.type==='publisher-still-commit')&&exactV2(m,['type','nonce','proof'])&&safeKey(m.nonce)){
    try{await mutateRoom(item.data.roomId,r=>{const peer=r.members[id],at=now();if(!peer?.ready||peer.id!==conn.data.memberId||peer.postCommitAt!==undefined&&at-peer.postCommitAt<1000)throw Error('invalid member');peer.postCommitAt=at;return true});const {room,result}=await mutateRoom(item.data.roomId,r=>{const peer=r.members[id];if(!peer?.ready||peer.id!==conn.data.memberId)throw Error('invalid member');return (m.type==='publisher-still-commit'?commitPublisherStill:m.type==='publisher-audio-commit'?commitPublisherAudio:m.type==='publisher-rendition-commit'?commitPublisherRendition:commitPublisherCaption)(r,peer.id,m.proof,now())});await send(id,{type:'publisher-post-committed',nonce:m.nonce,revision:result.revision});if(result.inserted)await Promise.all(Object.entries(room.members).filter(([,p])=>p.ready&&p.postSubscribed).map(([connection])=>send(connection,{type:'publisher-post-changed'})))}catch{await send(id,{type:'publisher-post-error',nonce:m.nonce})}
   }
   else if(m.type==='publisher-post-commit'&&exactV2(m,['type','nonce','proof'])&&safeKey(m.nonce)){
    try{await mutateRoom(item.data.roomId,r=>{const peer=r.members[id],at=now();if(!peer?.ready||peer.id!==conn.data.memberId||peer.postCommitAt!==undefined&&at-peer.postCommitAt<1000)throw Error('invalid member');peer.postCommitAt=at;return true});const {room,result}=await mutateRoom(item.data.roomId,r=>{const peer=r.members[id];if(!peer?.ready||peer.id!==conn.data.memberId)throw Error('invalid member');return commitPublisherPost(r,peer.id,m.proof,now())});await send(id,{type:'publisher-post-committed',nonce:m.nonce,revision:result.revision});if(result.inserted)await Promise.all(Object.entries(room.members).filter(([,p])=>p.ready&&p.postSubscribed).map(([connection])=>send(connection,{type:'publisher-post-changed'})))}catch{await send(id,{type:'publisher-post-error',nonce:m.nonce})}
   }
   else if(m.type==='publisher-request'&&exactV2(m,['type','sourceKey'])){
    if(!current.sessionHash||current.role!=='viewer'||!validSourceKeyV2(m.sourceKey)||m.sourceKey===item.data.sourceKey)throw Error('invalid publisher request');
    const {room}=await mutateRoom(item.data.roomId,r=>{const peer=r.members[id];if(!peer?.ready||peer.id!==conn.data.memberId||peer.sessionHash!==current.sessionHash)throw Error('invalid member');if(peer.publisherRequestAt!==undefined&&now()-peer.publisherRequestAt<1000)throw Error('request rate');peer.publisherRequestAt=now();});
    const host=Object.entries(room.members).find(([,p])=>p.ready&&p.role==='host'&&p.publisherSubscribed);if(host)await send(host[0],{type:'publisher-request',member:current.sessionHash,sourceKey:m.sourceKey,peerId:current.id});
   }
   else if(m.type==='publisher-authority'&&exactV2(m,['type','record'])&&current.role==='host'){
    let stale=false;const {room}=await mutateRoom(item.data.roomId,r=>{const host=r.members[id];if(!host?.ready||host.id!==conn.data.memberId||host.role!=='host')throw Error('invalid host');try{applyPublisherRecord(r,m.record,now())}catch(error){if(!(error instanceof PublisherStaleDecision))throw error;stale=true;return skipWrite}});
    const snapshot=publisherSnapshot(room,now());if(stale)await send(id,{type:'publisher-stale',snapshot});else await Promise.all(Object.entries(room.members).filter(([,p])=>p.ready&&p.publisherSubscribed).map(([connection])=>send(connection,snapshot)));
   }
   else if(m.type==='signal'){if(!(item.data.profile===PROFILE_V2?exactV2(m,['type','to','data']):exact(m,['type','to','data']))||typeof m.to!=='string'||!(item.data.profile===PROFILE_V2?validSignalV2(m.data):validSignal(m.data)))throw Error('invalid signal');const target=Object.entries(item.data.members).find(([other,p])=>other!==id&&p.ready&&p.id===m.to);if(target)await send(target[0],{type:'signal',from:current.id,data:m.data});}
   else if(m.type==='head'&&current.role==='host'){if(item.data.profile===CHAT_ROOM_PROFILE)throw Error('Head prohibited');if(!exact(m,['type','head']))throw Error('invalid head');const head=item.data.profile===PROFILE_V2?validateHeadV2(m.head,item.data.roomId,item.data.sourceKey):validateHead(m.head,item.data.roomId);const {room,result}=await mutateRoom(item.data.roomId,r=>{if(!r.members[id]?.ready||r.members[id].id!==conn.data.memberId||r.members[id].role!=='host'||r.epochId&&r.epochId!==head.epochId)throw Error('invalid head');if(r.profile===PROFILE_V2){if(!shouldAcceptHeadV2(head,r.head))return skipWrite;validateHeadTransitionV2(head,r.head);validateWelcomeCapacityV2(head,r.roomId,r.sourceKey,r.expiresAtMs,iceServers);}else if(head.sequence<=r.lastHeadSequence)return false;r.head=head;r.epochId=head.epochId;r.lastHeadSequence=head.sequence;return true;});if(result)await broadcast(room,{type:'head',head},id);}
   else if(m.type==='ping'&&exact(m,['type']))await send(id,{type:'pong'});else throw Error('operation denied');return response(200,'');
  }catch{await send(id,{type:'error',message:'Control request rejected'}).catch(()=>{});await disconnect(id).catch(()=>{});await removeConnection(id);return response(403,'Rejected');}}
 return async event=>{try{if(event.requestContext?.http)return await http(event);const route=event.requestContext?.routeKey;if(route==='$connect')return await connect(event);if(route==='$disconnect'){await removeConnection(event.requestContext.connectionId);return response(200,'');}if(route==='$default')return await message(event);return response(400,{error:'Request rejected'});}catch{return response(500,{error:'Request unavailable'});}};
}

let cached;
async function production(){
 const [{DynamoDBClient,GetItemCommand,TransactWriteItemsCommand,QueryCommand},{ApiGatewayManagementApiClient,PostToConnectionCommand,DeleteConnectionCommand}]=await Promise.all([import('@aws-sdk/client-dynamodb'),import('@aws-sdk/client-apigatewaymanagementapi')]);
 const db=new DynamoDBClient({}),api=new ApiGatewayManagementApiClient({endpoint:process.env.WS_ENDPOINT}),table=process.env.TABLE_NAME;
 const store=makeStateStore({db,table,GetItemCommand,TransactWriteItemsCommand,QueryCommand});
 const turnProvider=process.env.PILOT_TURN_CHANNEL_ARN?await makeKinesisTurnProvider(process.env.PILOT_TURN_CHANNEL_ARN):undefined;
 const renditionAssets=await readRenditionAssets(new URL('./',import.meta.url)).catch(()=>undefined);
 let mediaLadder;if(process.env.MEDIA_LADDER_ENABLED==='true'){try{const {createAwsMediaLadderCloud}=await import('./media-ladder-aws.mjs');const region=process.env.MEDIA_LADDER_REGION||process.env.AWS_REGION,bucket=process.env.MEDIA_LADDER_BUCKET;if(!process.env.MEDIA_LADDER_STATE_TABLE)throw Error('Missing processing state table');mediaLadder={enabled:true,store:makeStateStore({db:new DynamoDBClient({region}),table:process.env.MEDIA_LADDER_STATE_TABLE,GetItemCommand,TransactWriteItemsCommand,QueryCommand}),storageOrigin:`https://${bucket}.s3.${region}.amazonaws.com`,cloud:await createAwsMediaLadderCloud({region,bucket,queueUrl:process.env.MEDIA_LADDER_QUEUE_URL,resultTable:process.env.MEDIA_LADDER_RESULT_TABLE})};}catch{console.warn('Optional media preparation configuration unavailable')}}
 return makeAdapter({store,renditionAssets,mediaLadder,turnProvider,holderLookup:process.env.PILOT_HOLDER_LOOKUP==='1',publicCreation:process.env.PUBLIC_CREATION_ENABLED==='true',publicIdentitySecret:process.env.PUBLIC_IDENTITY_SECRET,additionalFrontendOrigins:process.env.ADDITIONAL_FRONTEND_ORIGINS||'[]',commentary:process.env.PILOT_COMMENTARY_URL?{url:process.env.PILOT_COMMENTARY_URL,available:process.env.PILOT_COMMENTARY_ENABLED==='true'}:undefined,secret:process.env.PILOT_CREATE_SECRET,signalUrl:process.env.SIGNAL_URL,iceServers:JSON.parse(process.env.PILOT_ICE_SERVERS||'[]'),post:(id,data,options)=>api.send(new PostToConnectionCommand({ConnectionId:id,Data:Buffer.from(data)}),options),disconnect:id=>api.send(new DeleteConnectionCommand({ConnectionId:id})),readAsset:path=>readFile(new URL(path==='/'?'./index.html':'./app.js',import.meta.url),'utf8'),readTranscriptionAsset:path=>readFile(new URL('.'+path,import.meta.url)),readFontAsset:path=>readFile(new URL('.'+path,import.meta.url))});
}
export async function handler(event){cached??=production();return (await cached)(event);}


import {FOOTBALL_PATH,FOOTBALL_FEEDBACK_PATH} from '../football-fixture.mjs';
import {configuredFootball, footballReply} from './football-guide.mjs';
import {makePageRequestMutation} from './page-directory-requests.mjs';
import {pageDirectoryKey,pageInboxKey,pageFollowersKey,listedPageId,directoryState,restoreDirectory,offlinePage} from './page-directory-state.mjs';
import {PAGE_ENDPOINT,makePageCoordinator,pageKey} from './page-coordinator.mjs';
import {WIKIMEDIA_PICTURE_CSP} from '../background-card.mjs';
import {makeProgrammeListingHandler} from './programme-listing.mjs';
import {awsWebSource} from './web-source-aws.mjs';
import {makeWebSourceHandler,publicWebSource,webSourceOrigins,WEB_SOURCE_PATH,WEB_SOURCE_REQUEST_BYTES} from './web-source.mjs';
import {PROGRAMME_TRANSCRIPTION_PATH,programmeTranscriptionConfig} from './programme-transcription.mjs';
import {createMediaLadderService} from './media-ladder-service.mjs';
import {DAY_ROOM_HOURS, LEGACY_ROOM_LIFETIME_MS, ROOM_LIFETIME_MS} from '../room-lifetime.mjs';
import {descriptionAllowed,validDescription} from './description-relay.mjs';
import {makeKinesisTurnProvider} from './turn-provider.mjs';
import {holderInventoryValid,holderLookupValid,replaceHolderInventory,holderLookupAllowed,findHolders} from './holder-directory.mjs';
import {makeRoomDirectory,roomTitleMetadata,roomUnlocked,roomSlots,roomFullForViewer,viewerAdmission,rememberRequestSession,matchesFollowerRequest,
 RoomExpiredError,RoomClosedError,RoomSharingUnavailableError,roomSharingMessage,reportRoomSharing,approvedRequest} from './room-directory.mjs';
import {readPlannedClaim} from './plan-invitations.mjs';
import {bindDevice,revokedDevice} from './room-devices.mjs';
import {invitationAccess,useInvitation,InvitationUsedError,RoomLinkUnavailableError} from './room-invitations.mjs';
import {DIRECTORY_COVER_PATH,DIRECTORY_COVER_REQUEST_BYTES} from './directory-cover.mjs';
import {legacyPublisherResponse} from './legacy-publisher-control.mjs';
import {registerMemberBinding,memberBindingSnapshot} from './member-bindings.mjs';
import {makeRoomMembershipStore} from './room-membership-store.mjs';
import {bindingFrames,membershipRefreshFrames,peerSummary,welcomeFrames} from './membership-frames.mjs';
import {parseFrontendOrigins} from './frontend-origins.mjs';
import {CHAT_ROOM_PROFILE} from '../room-profile.mjs';
import {deliverySettings,deliverySettingsFromJson} from '../delivery-policy.mjs';
import {audioDeliverySettings,audioDeliverySettingsFromJson} from '../audio-delivery-policy.mjs';
// The coordinator serves room metadata and the opted-in public directory cover.
import {randomBytes, createHash, timingSafeEqual} from 'node:crypto';
import {makePushRelay} from './push-relay.mjs';
import {makeSiteSafety} from './site-safety.mjs';
import {makeReportAlert,siteCompany,siteContact} from './report-alert.mjs';
import {readFile} from 'node:fs/promises';
import {ASR_HTTP_ASSETS} from '../asr-assets.mjs';
import {COORDINATOR_ASSETS as PAGE_ASSETS} from '../photo-assets.mjs';
import {readRenditionAssets,readPreviousRenditionAsset} from '../scripts/read-rendition-assets.mjs';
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
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Permissions-Policy':'camera=(self), microphone=(self), display-capture=(self)','Content-Security-Policy':`default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; connect-src 'self' wss: ${WIKIMEDIA_PICTURE_CSP}; img-src 'self' data: blob: ${WIKIMEDIA_PICTURE_CSP}; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`};
const response=(statusCode,body,extra={})=>({statusCode,headers:{...headers,...extra},body:typeof body==='string'?body:JSON.stringify(body)});
const normalize=h=>Object.fromEntries(Object.entries(h||{}).map(([k,v])=>[k.toLowerCase(),v]));
const available=(room,now)=>room&&room.expiresAtMs>now&&(!room.pendingUntil||room.pendingUntil>now);
const copy=x=>structuredClone(x);
const coverKey=id=>`DIRECTORY-COVER#${id}`;
const ROOM_CAS_ATTEMPTS=32;
const durableDirectoryActions=new Set(['undertakings','pair-create','pair-revoke','pair-stop','invite-create','invite-adopt','direct-create','direct-revoke','direct-enable','room-title','follow-question','listing','followers','viewer-auth']);

// Storage contract supports optimistic, multi-item compare-and-swap; tests inject a memory implementation.
export function makeAdapter({store,post,disconnect,secret,signalUrl,footballGuide,holderLookup=false,probeConnection,iceServers=[],turnProvider,now=()=>Date.now(),readAsset,readTranscriptionAsset,readFontAsset,commentary,programmeTranscriptionMode,programmeLookup,additionalFrontendOrigins=[],publicCreation=false,publicIdentitySecret,deliveryPolicy,audioDeliveryPolicy,renditionAssets,previousRenditionAsset,mediaLadder:mediaLadderConfiguration,logAdmission=entry=>console.log(JSON.stringify(entry)),pushRelay,ownerKey,reportAlert,contact,company,webSource}={}){
 deliveryPolicy=deliveryPolicy===undefined?deliverySettingsFromJson(process.env.PILOT_DELIVERY_POLICY_JSON):deliverySettings(deliveryPolicy);
 audioDeliveryPolicy=audioDeliveryPolicy===undefined?audioDeliverySettingsFromJson(process.env.PILOT_AUDIO_DELIVERY_POLICY_JSON):audioDeliverySettings(audioDeliveryPolicy);
 if(!store||!post||!disconnect||typeof secret!=='string'||secret.length<32||!/^wss:\/\//.test(signalUrl||''))throw Error('Invalid coordinator configuration');
 if(publicCreation&&publicIdentitySecret===secret)throw Error('Public identity secret must be independent');
 const admission=makePublicAdmission({enabled:publicCreation,secret:publicIdentitySecret});
 const allowedOrigins=parseFrontendOrigins(additionalFrontendOrigins);
 const football=footballGuide ?? configuredFootball(process.env,now,{store,hasFeedback:!!ownerKey&&/^[\w-]{43,128}$/.test(ownerKey)});
 const secretHash=hash(secret);
 // Older cached pages require these historical wire values to recognise the coordinator.
 const ai=commentary&&typeof commentary.url==='string'&&/^https:\/\/[a-z0-9]+\.lambda-url\.eu-west-1\.on\.aws\/$/.test(commentary.url)?{available:commentary.available===true,url:commentary.url,requestPolicy:'unmetered',intervalMs:30000,maxRequests:240,editor:1,...(commentary.available===true?{richerFeed:1,reports:1,summaries:1}:{})}:undefined;
 const transcription=programmeTranscriptionConfig(programmeTranscriptionMode,ai&&new URL(PROGRAMME_TRANSCRIPTION_PATH,ai.url).href);
 const mediaLadder=createMediaLadderService({configuration:mediaLadderConfiguration,getRoom:async id=>(await getRoom(id))?.data,store,clock:now});
 const security=ai?{...headers,'Content-Security-Policy':headers['Content-Security-Policy'].replace("connect-src 'self' wss:","connect-src 'self' wss: "+new URL(ai.url).origin)}:{...headers};
 if(mediaLadder)security['Content-Security-Policy']=security['Content-Security-Policy'].replace("connect-src 'self' wss:","connect-src 'self' wss: "+mediaLadder.config.storageOrigin);
 if(webSource)security['Content-Security-Policy']=security['Content-Security-Policy'].replace("connect-src 'self' wss:","connect-src 'self' wss: "+webSourceOrigins(webSource));
 const answerBase=(status,body,extra={})=>({...response(status,body,extra),headers:{...security,...extra}});
 const membership=makeRoomMembershipStore(store);
 async function getRoom(id){const key=keyForRoom(id);return key?membership.get(key,id):null;}
 async function readRoomRoot(id){const key=keyForRoom(id);if(!key)return null;const row=await store.get(key);return row?.data?.roomId===id?row:null;}
 const relayGate=async room=>{if(!/^ROOM#3[2-4]$/.test(keyForRoom(room.roomId)))return null;try{const gate=await store.get('DESCRIPTION-PILOT');return descriptionAllowed(gate?.data,room,now())?gate:null}catch{return null}};
 const skipWrite=Symbol('skipWrite');
 const roomWrite=(item,room,jpegBase64)=>{
  const {root,writes}=membership.split(item,room);
  const previous=item?.data.directoryCover;
  if(jpegBase64!==undefined){
   const expected=previous?.storageVersion;
   root.directoryCover={...root.directoryCover,storageVersion:(expected??0)+1};
   writes.push({key:coverKey(room.roomId),expected,expiresAtMs:room.expiresAtMs,data:{revision:root.directoryCover.revision,jpegBase64}});
  }else if(previous?.storageVersion!==undefined&&(!root.directoryCover?.revision||room.expiresAtMs<=now())){
   if(root.directoryCover)root.directoryCover={enabled:false,generation:root.directoryCover.generation};
   writes.push({key:coverKey(room.roomId),expected:previous.storageVersion,remove:true});
  }
  return [{key:keyForRoom(room.roomId),expected:item?.version,data:root,expiresAtMs:room.expiresAtMs,...(!room.pageEpoch&&standaloneRoomId(room.roomId)&&room.listing?.listed===true?{listedDirectory:true}:{})},...writes];
 };
 const requestedEpoch=async({roomId,sourceKey},token,sessionHash)=>{
  const room=(await getRoom(roomId))?.data,at=now();
  if(room?.pageEpoch&&room.sourceKey===sourceKey&&available(room,at)&&viewerAdmission(room,token,sessionHash,undefined,at)){
   await readPlannedClaim(store,room,token,sessionHash,at);
   return room.expiresAtMs;
  }
 };
 const pages=makePageCoordinator({store,secret,now,requestedEpoch,deletion:async(roomId,sourceKey)=>{
  const key=keyForRoom(roomId), item=await getRoom(roomId), room=item?.data;
  if(room && (!room.pageEpoch||room.sourceKey!==sourceKey))return;
  const writes=[{key,expected:item?.version,...(item?{remove:true}:{check:true})}];
  const cover=await store.get(coverKey(roomId));
  if(cover)writes.push({key:coverKey(roomId),expected:cover.version,remove:true});
  return {writes,async close(){
   const ids=Object.keys(room?.members??{});
   await fanout(ids,async id=>{
    await boundedPost(id,{type:'page-deleted',roomId});
    await boundedConnectionCall(options=>disconnect(id,options));
   },Date.now()+3000);
  }};
 },epoch:async({roomId,sourceKey,viewerToken,hostFor})=>{
  const key=keyForRoom(roomId);
  for(let attempt=0;attempt<8;attempt++){
   const old=await store.get(key), at=now();
   if(old && (!old.data.pageEpoch||old.data.sourceKey!==sourceKey))return null;
   if(old && available(old.data,at))return old.data.expiresAtMs;
   const expiresAtMs=at+ROOM_LIFETIME_MS;
   const room={roomId,sourceKey,profile:CHAT_ROOM_PROFILE,pageEpoch:true,started:true,hostHash:hash(hostFor(expiresAtMs)),viewerHash:hash(viewerToken),
    expiresAtMs,membershipStorageEpoch:expiresAtMs,members:{},membershipRevision:0,head:null,lastHeadSequence:-1,epochId:null};
   const listingKey=pageDirectoryKey(roomId),headKey=pageKey(roomId),followersKey=pageFollowersKey(roomId);
   const [listing,head,followers]=await Promise.all([store.get(listingKey),store.get(headKey),store.get(followersKey)]);
   if(head?.data?.sourceKey!==sourceKey)return null;
   const legacy=!listing?.data.followersStored&&!followers&&old?.data.followers;
   const migrate=legacy?.handles?.length&&legacy.expiresAtMs>at;
   restoreDirectory(room,listing?.data,migrate?legacy:followers?.data,at);
   const writes=[{key,expected:old?.version,data:room,expiresAtMs},{key:headKey,expected:head.version,check:true}];
   if(migrate){
    const {person,personSeal,personProof,host}=legacy;
    room.directoryIdentity={person,personSeal,personProof,host};
    room.followersStored=true;
    writes.push({key:listingKey,expected:listing?.version,durable:true,listedDirectory:room.listing?.listed===true,
     data:{roomId,sourceKey,...directoryState(room)}},
     {key:followersKey,expected:undefined,data:legacy,expiresAtMs:legacy.expiresAtMs});
   }else writes.push({key:listingKey,expected:listing?.version,check:true},{key:followersKey,expected:followers?.version,check:true});
   if(await store.transact(writes)){
    if(migrate)await directory.restoreFollowerIndex(room).catch(()=>{});
    return expiresAtMs;
   }
  }
  return null;
 }});
 async function mutateRoom(id,fn,directoryAction,joinGuard=false,guest){
  for(let attempt=0;attempt<ROOM_CAS_ATTEMPTS;attempt++){
   const item=await getRoom(id);
   if(!item||!available(item.data,now()))throw Error('Room unavailable');
   const room=copy(item.data);
   let jpegBase64;
   // Notification requests are separate TTL records, never part of a durable page or room.
   const isTellAction=!!pushRelay&&['tell','tells','review','review-decision'].includes(directoryAction);
   const tellKey=`TELL#${id}`;
   const tellRow=isTellAction?await store.get(tellKey):undefined;
   if(isTellAction)room.tells=(tellRow?.data?.epoch===room.expiresAtMs?tellRow.data.tells:[]).filter(note=>note.expiresAtMs>now());
   else delete room.tells; // discard any legacy inline queue on the next room write
   const claim=guest?await readPlannedClaim(store,room,guest.token,guest.sessionHash,now()):undefined;
   const result=fn(room,bytes=>{jpegBase64=bytes});
   if(result===skipWrite)return {room,result:false};
   if((result===false&&directoryAction==='request')||['review','status','direct-status','follow-owner','pair-list'].includes(directoryAction))return {room,result};
   const tells=room.tells;
   delete room.tells;
   const removed=revokedDevice(item.data.devices,room,directoryAction);
   const departed=removed&&Object.entries(room.members).find(([,member])=>member.role==='viewer'&&
    member.viewerTokenHash===removed.hash&&member.sessionHash===removed.session);
   let connection;
   if(departed){
    const [socket,member]=departed;
    const row=await store.get(`CONN#${socket}`);
    if(row&&(row.data.memberId!==member.id||row.data.roomId!==id))continue;
    if(row)connection={key:`CONN#${socket}`,expected:row.version,remove:true};
    delete room.members[socket];
    room.membershipRevision=(room.membershipRevision||0)+1;
   }
   const writes=roomWrite(item,room,jpegBase64);
   if(connection)writes.push(connection);
   if(isTellAction){
    if(tells?.length)writes.push({key:tellKey,expected:tellRow?.version,data:{epoch:room.expiresAtMs,tells},expiresAtMs:Math.max(...tells.map(note=>note.expiresAtMs))});
    else if(tellRow)writes.push({key:tellKey,expected:tellRow.version,remove:true});
    else writes.push({key:tellKey,expected:undefined,check:true});
   }
   if(room.pageEpoch&&durableDirectoryActions.has(directoryAction)&&JSON.stringify(directoryState(room))!==JSON.stringify(directoryState(item.data))){
    const key=pageDirectoryKey(id),previous=await store.get(key);
    if(room.listingGeneration!==item.data.listingGeneration){
     const inboxKey=pageInboxKey(id),inbox=await store.get(inboxKey);
     writes.push({key:inboxKey,expected:inbox?.version,...(inbox?{remove:true}:{check:true})});
    }
    writes.push({key,expected:previous?.version,durable:true,listedDirectory:room.listing?.listed===true,
     data:{roomId:id,sourceKey:room.sourceKey,...directoryState(room)}});
   }
   if(room.pageEpoch&&directoryAction==='followers'&&JSON.stringify(room.followers)!==JSON.stringify(item.data.followers)){
    const key=pageFollowersKey(id),previous=await store.get(key);
    if(room.followers?.handles.length)writes.push({key,expected:previous?.version,data:room.followers,expiresAtMs:room.followers.expiresAtMs});
    else if(previous)writes.push({key,expected:previous.version,remove:true});
   }
   if(joinGuard)writes.push(await roomAdmissionCondition(id));
   if(claim)writes.push(claim);
   if(await store.transact(writes)){
    if(departed){
     const [socket,member]=departed;
     await Promise.all([
      broadcast(room,{type:'peer-left',id:member.id,revision:room.membershipRevision},socket),
      (async()=>{
       await boundedPost(socket,{type:'device-removed',roomId:id});
       await boundedConnectionCall(options=>disconnect(socket,options));
      })()
     ]);
    }
    return {room,result};
   }
  }
  throw Error('Concurrent room update');
 }
 async function directoryRooms(){
  const rooms=new Map();
  const read=async keys=>Promise.all(keys.map(async key=>{
   if(rooms.has(key))return;
   const pageId=listedPageId(key);
   if(pageId){
    const record=(await store.get(key))?.data;
    if(record?.roomId!==pageId||!record.listing?.listed)return;
    const rootKey=keyForRoom(pageId),active=(await store.get(rootKey))?.data;
    if(!available(active,now()))rooms.set(rootKey,offlinePage(record));
    else if(active.listing?.listed){
     const fresh=await refreshPresence(active).catch(()=>readRoomRoot(pageId).then(row=>row?.data));
     if(fresh?.listing?.listed)rooms.set(rootKey,fresh);
    }
    return;
   }
   const room=(await store.get(key))?.data;
   // The index is eventually consistent. Only the current, exact base record
   // can authorise discovery. Restricted pilot rows never enter this list.
   if(available(room,now())&&room.listing?.listed===true&&keyForRoom(room.roomId)===key){
    const fresh=await refreshPresence(room).catch(()=>readRoomRoot(room.roomId).then(row=>row?.data));
    if(available(fresh,now())&&fresh.listing?.listed===true)rooms.set(key,fresh);
   }
  }));
  for(let offset=0;offset<32;offset+=16)await read(Array.from({length:16},(_,index)=>'ROOM#'+(offset+index)));
  for await(const keys of store.listedRoomKeys?.()??[])await read(keys.filter(key=>listedPageId(key)||typeof key==='string'&&key.startsWith('ROOM#')&&standaloneRoomId(key.slice(5))));
  return [...rooms.values()];
 }
 const programmeListing = makeProgrammeListingHandler(async (id, token) => {
  const room = (await getRoom(id))?.data;
  return available(room, now()) && equal(token, room.hostHash);
 }, programmeLookup);
 const webSourceSign = makeWebSourceHandler(async (id, token) => {
  const room = (await getRoom(id))?.data;
  if(!available(room,now()) || !equal(token,room.hostHash))return false;
  // A listed room admits guests by the ordinary room rules. The public card never grants storage access.
  const listed=room.listing?.listed===true;
  if(listed!==roomUnlocked(room))return false;
  const active=Object.values(room.members??{}).filter(m=>m.ready===true);
  const guests=active.filter(m=>m.role==='viewer').length;
  return active.some(m=>m.role==='host') && guests>=(listed?1:2) && guests<roomSlots(room);
 }, webSource);
 // Small shared records, such as planned rooms, sit beside the rooms in the same table and expire by its TTL.
 const writeNotes=ops=>store.transact(ops.map(op=>({...op,key:'NOTE#'+op.key})));
 const notes={get:key=>store.get('NOTE#'+key),transact:writeNotes,put:(key,data,expected,expiresAtMs)=>writeNotes([{key,expected,data,expiresAtMs}])};
 // Reports and the site owner's switch (ADR-124).
 const safety=makeSiteSafety({notes,now,ownerKey,alert:reportAlert,read:async id=>{
  if(!keyForRoom(id))return null;
  const room=(await readRoomRoot(id))?.data;
  if(room?.started&&available(room,now()))return room;
  if(!standaloneRoomId(id))return null;
  const saved=(await store.get(pageDirectoryKey(id)))?.data;
  return saved?.roomId===id&&saved.listing?.listed===true?saved:null;
 }});
 async function roomAdmissionCondition(id){
  const condition=await safety.admissionCondition(id);
  if(!condition)throw new RoomClosedError();
  return {...condition,key:'NOTE#'+condition.key};
 }
 const directory=makeRoomDirectory({openDevice:body=>pages(body,{boundDeviceOnly:true}),safety,pushRelay,notes,planNotes:notes,now,directSecret:secret,hostAuthorised:(r,t)=>equal(t,r.hostHash),read:async id=>(await getRoom(id))?.data,
  // Membership snapshots keep the host inline even when viewer records spill
  // to pages, so a cover read does not need to hydrate the viewer list.
  readCoverRoom:async id=>(await readRoomRoot(id))?.data,
  readCoverBytes:async (id,revision)=>{const row=(await store.get(coverKey(id)))?.data;return row?.revision===revision?row.jpegBase64:undefined},
  mutatePageRequest:makePageRequestMutation({store,now,readEpoch:getRoom,
   readTells:pushRelay?async(id,room,at)=>{const row=await store.get(`TELL#${id}`);return row?.data?.epoch===room.expiresAtMs?(row.data.tells??[]).filter(note=>note.expiresAtMs>at):[]}:undefined,
   commit:(epoch,updated,ops)=>store.transact(updated?[...ops,...roomWrite(epoch,updated)]:ops)}),
  mutate:mutateRoom,list:directoryRooms});
 async function removeConnection(id,expected,quiet=false){
  const key=`CONN#${id}`,c=await store.get(key);
  if(!c||expected&&(c.version!==expected.version||c.data.memberId!==expected.memberId||c.data.roomId!==expected.roomId))return;
  for(let attempt=0;attempt<ROOM_CAS_ATTEMPTS;attempt++){
   const item=await getRoom(c.data.roomId);
   if(!item){await store.transact([{key,expected:c.version,remove:true}]);return;}
   const room=copy(item.data),member=room.members[id];
   if(expected&&member?.id!==expected.memberId||member&&member.id!==c.data.memberId)return;
   delete room.members[id];
   if(member?.ready)room.membershipRevision=(room.membershipRevision||0)+1;
   if(room.started&&Object.keys(room.members).length===0&&room.profile!==CHAT_ROOM_PROFILE)room.expiresAtMs=now()-1;
   if(!await store.transact([...roomWrite(item,room),{key,expected:c.version,remove:true}]))continue;
   if(member?.ready){
    const message={type:'peer-left',id:member.id,revision:room.membershipRevision};
    if(quiet)return {room,message};
    await broadcast(room,message,id);
   }
   return;
  }
 }
 const gone=e=>e?.name==='GoneException'||e?.$metadata?.httpStatusCode===410;
 async function fanout(entries,work,deadline=Infinity){
  const result=[];
  for(let i=0;i<entries.length&&Date.now()<deadline;i+=16)result.push(...await Promise.all(entries.slice(i,i+16).map(work)));
  return result;
 }
 async function send(id,value){
  try{await post(id,JSON.stringify(value));return true;}
  catch(error){if(!gone(error))throw error;await removeConnection(id);return false;}
 }
 async function broadcast(room,message,except){
  const peers=Object.entries(room.members).filter(([id,m])=>id!==except&&m.ready);
  const stale=(await fanout(peers,async([id,peer])=>await boundedPost(id,message)==='gone'?[id,peer]:undefined,Date.now()+7000)).filter(Boolean);
  const departures=[];
  for(const [id,member] of stale){
   const c=await store.get(`CONN#${id}`);
   if(c?.data.roomId!==room.roomId||c.data.memberId!==member.id)continue;
   const removed=await removeConnection(id,{version:c.version,memberId:member.id,roomId:room.roomId},true);
   if(removed)departures.push(removed);
  }
  await announceDepartures(departures);
 }
 async function announceDepartures(notices){
  if(!notices.length)return;
  const {room}=notices.at(-1),deadline=Date.now()+2000;
  await fanout(Object.entries(room.members).filter(([,m])=>m.ready),async([id])=>{
   for(const {message} of notices){
    if(Date.now()>=deadline||await boundedPost(id,message)!=='ok')break;
   }
  },deadline);
 }
 // The production SDK observes AbortSignal. Only an explicit Gone response
 // supplies evidence that a known connection has left.
 async function boundedConnectionCall(call){
  const controller=new AbortController();let timer;
  try{
   await Promise.race([call({abortSignal:controller.signal}),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('probe timeout'))},1000)})]);
   return 'ok';
  }catch(error){return gone(error)?'gone':'failed';}
  finally{clearTimeout(timer);}
 }
 const boundedPost=(id,message)=>boundedConnectionCall(options=>post(id,JSON.stringify(message),options));
 async function refreshPresence(root){
  if(!probeConnection||!root.started||root.participantCount===0)return root;
  const at=now(),key=`PRESENCE#${root.roomId}`;
  const previous=await store.get(key);
  if(previous?.data.next>at)return root;
  const item=await getRoom(root.roomId);
  if(!item||!available(item.data,at))return item?.data;
  const peers=Object.entries(item.data.members).filter(([,m])=>m.ready).sort(([a],[b])=>a.localeCompare(b));
  if(!peers.length)return item.data;
  // A shared cooldown bounds probe cost independently of homepage traffic.
  // Rotate through the ready sockets so a large room still has bounded work
  // per directory request. The listing host is checked each time.
  const cursor=previous?.data.cursor,remaining=peers.filter(([id])=>cursor===undefined||id.localeCompare(cursor)>0);
  const batch=(remaining.length?remaining:peers).slice(0,32);
  const host=peers.find(([,m])=>m.role==='host');
  if(host&&!batch.some(([id])=>id===host[0]))batch.unshift(host);
  const data={next:at+10000,cursor:batch.at(-1)[0]};
  if(!await store.transact([{key,expected:previous?.version,data,expiresAtMs:root.expiresAtMs}]))return (await readRoomRoot(root.roomId))?.data;
  const stale=(await fanout(batch,async([id,member])=>{
   const c=await store.get(`CONN#${id}`);
   if(c?.data.roomId!==root.roomId||c.data.memberId!==member.id)return;
   if(await boundedConnectionCall(options=>probeConnection(id,options))==='gone')return [id,c];
  })).filter(Boolean);
  const departures=[];
  for(const [id,c] of stale){
   const removed=await removeConnection(id,{version:c.version,memberId:c.data.memberId,roomId:root.roomId},true);
   if(removed)departures.push(removed);
  }
  await announceDepartures(departures);
  return (await readRoomRoot(root.roomId))?.data;
 }
 async function http(event){const h=normalize(event.headers),method=event.requestContext?.http?.method,path=event.rawPath,sameOrigin=`https://${event.requestContext?.domainName}`,origin=h.origin;
  const trusted=origin===sameOrigin||allowedOrigins.includes(origin);
  const answer=(status,body,extra={})=>answerBase(status,body,{Vary:'Origin',...(trusted?{'Access-Control-Allow-Origin':origin}:{}),...extra});
  if(origin&&!trusted)return answer(403,{error:'Origin denied'});
  if((method==='POST'||method==='OPTIONS')&&!trusted)return answer(403,{error:'Origin required'});
  if(method==='OPTIONS'){
   const requested=String(h['access-control-request-headers']||'').toLowerCase().split(',').map(x=>x.trim()).filter(Boolean), requestedMethod=h['access-control-request-method'];
   const route=(['/api/config','/api/directory',DIRECTORY_COVER_PATH,FOOTBALL_PATH].includes(path)&&requestedMethod==='GET')||([PAGE_ENDPOINT,'/api/rooms','/api/pilot-rooms','/api/socket-ticket','/api/directory','/api/programme-listing',WEB_SOURCE_PATH,DIRECTORY_COVER_PATH,FOOTBALL_FEEDBACK_PATH].includes(path)&&requestedMethod==='POST');
   const validHeaders=requestedMethod==='GET'?requested.length===0:requested.every(x=>['content-type','x-create-key'].includes(x))&&([PAGE_ENDPOINT,'/api/rooms','/api/pilot-rooms'].includes(path)||!requested.includes('x-create-key'));
   if(!route||!validHeaders)return answer(403,{error:'Preflight denied'});
   return answer(204,'',{'Access-Control-Allow-Methods':requestedMethod,'Access-Control-Allow-Headers':[PAGE_ENDPOINT,'/api/rooms','/api/pilot-rooms'].includes(path)?'content-type, x-create-key':'content-type','Access-Control-Max-Age':'300'});
  }
  if(path===FOOTBALL_PATH&&method==='GET'){
   const query=event.rawQueryString ?? new URLSearchParams(event.queryStringParameters ?? {}).toString();
   const result=await footballReply(football,query,h,now());
   const encoded=result.headers['Content-Encoding']==='gzip';
   const body=result.body.toString(encoded?'base64':'utf8');
   return {...answer(result.status,body,result.headers),isBase64Encoded:encoded};
  }
  if(path===DIRECTORY_COVER_PATH&&method==='GET'){
   const {roomId,revision}=event.queryStringParameters??{};
   const cover=await directory.readCover(roomId,revision);
   if(!cover)return answer(404,{error:'Room cover unavailable'});
   return {...answer(200,cover,{'Content-Type':'image/jpeg'}),isBase64Encoded:true};
  }
  let body={};if(method==='POST'){const limit=path===DIRECTORY_COVER_PATH?DIRECTORY_COVER_REQUEST_BYTES:path===WEB_SOURCE_PATH?WEB_SOURCE_REQUEST_BYTES:2048;if(event.isBase64Encoded||typeof event.body!=='string'||Buffer.byteLength(event.body)>limit)return answer(413,{error:'Request too large'});try{body=JSON.parse(event.body)}catch{return answer(400,{error:'Invalid request'})}}
  if(path===FOOTBALL_FEEDBACK_PATH&&method==='POST'){
   if(event.rawQueryString||!safety?.tips)return answer(400,{sent:false});
   const result=await safety.tips.receive(body,event.requestContext?.http?.sourceIp,h['content-type']);
   return answer(result.status,result.data,{'Cache-Control':'no-store'});
  }
  if(path===PAGE_ENDPOINT&&method==='POST'){
   const hasKey=Object.hasOwn(h,'x-create-key');
   if(hasKey&&!equal(h['x-create-key'],secretHash))return answer(403,{error:'Host access key required'});
   const canRegister=hasKey||(admission.enabled&&admission.hasTrustedAddress(event.requestContext?.http?.sourceIp));
   const result=await pages(body,{canRegister});
   return answer(result.status,result.data);
  }
  if(path===DIRECTORY_COVER_PATH&&method==='POST'){
   const result=await directory('COVER-POST',body);return answer(result.status,result.data);
  }
  if(path===WEB_SOURCE_PATH&&method==='POST'){
   const result=await webSourceSign(body);return answer(result.status,result.data);
  }
  if(path==='/api/programme-listing'&&method==='POST'){
   const result=await programmeListing(body);return answer(result.status,result.data);
  }
  if(path==='/api/directory'&&['GET','POST'].includes(method)){
   if(probeConnection&&body?.action==='request'&&(body.handle||body.followerHandles)){
    const room=(await readRoomRoot(body.roomId))?.data;
    if(room?.pageEpoch&&available(room,now())&&matchesFollowerRequest(room,body,now()))await refreshPresence(room).catch(()=>{});
   }
   const result=await directory(method,body,event.queryStringParameters?.includeAway==='1');
   return answer(result.status,result.data);
  }
  if(method==='GET'&&path==='/health')return answer(200,{ok:true,mediaServer:false});
  // Cached clients require maxPeers to parse config. Actual admission uses the room's own limit.
  if(method==='GET'&&path==='/api/config')return answer(200,{testMode:false,screenVisionAvailable:false,...publicWebSource(webSource),...(safety?{report:1}:{}),...(safety?.hasOwner?{ownerPage:1}:{}),...(contact?{contact}:{}),...(company?{company}:{}),...(pushRelay?{pushKey:pushRelay.publicKey}:{}),deliveryPolicy,audioDeliveryPolicy,...(mediaLadder?{mediaLadder:mediaLadder.config}:{}),...(holderLookup?{holderLookup:1}:{}),...(renditionAssets?{renditionWorker:renditionAssets.asset}:{}),publicCreation:admission.enabled,signalUrl,socketAuth:'ticket',viewerResume:true,persistentPages:1,roomSharing:1,roomAwayListing:1,directoryCover:1,memberHistory:1,roomChatVersion:1,chatRoomProfile:CHAT_ROOM_PROFILE,roomLifetimeHours:DAY_ROOM_HOURS,maxPeers:8,roomUndertakings:1,approvalEntry:1,membershipPages:1,...(ai?{commentary:ai}:{}),...(transcription?{transcription}:{})});
  if(method==='GET'&&(path==='/'||path==='/app.js')){const data=await readAsset(path);return answer(200,data,{'Content-Type':path==='/'?'text/html; charset=utf-8':'text/javascript; charset=utf-8'});}
  const rendition=path===renditionAssets?.asset.path?renditionAssets:path===previousRenditionAsset?.asset.path?previousRenditionAsset:undefined;
  if(method==='GET'&&rendition)return {...answer(200,rendition.bytes.toString('base64'),{'Content-Type':rendition.asset.mime,'Cache-Control':'public, max-age=31536000, immutable'}),isBase64Encoded:true};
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
   if(!(exact(body,['sourceKey'])&&body.profile===undefined||exactV2(body,['sourceKey','profile'])&&[PROFILE_V2,CHAT_ROOM_PROFILE].includes(body.profile)||exactV2(body,['sourceKey','profile','roomLifetimeHours'])&&body.profile===CHAT_ROOM_PROFILE&&body.roomLifetimeHours===DAY_ROOM_HOURS)||!safeKey(body.sourceKey)||body.profile!==undefined&&!validSourceKeyV2(body.sourceKey))return answer(400,{error:'Invalid source key'});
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
   const expiresAtMs=nowMs+(body.roomLifetimeHours===DAY_ROOM_HOURS?ROOM_LIFETIME_MS:LEGACY_ROOM_LIFETIME_MS);
   const reserveRoom=async(roomId,old)=>{
    const room={roomId,hostHash:hash(hostToken),viewerHash:hash(viewerToken),sourceKey:body.sourceKey,...(body.profile?{profile:body.profile}:{}),...(isPublic?{creationClass:'public'}:{}),expiresAtMs,pendingUntil:nowMs+120000,members:{},head:null,lastHeadSequence:-1,epochId:null};
    if(await store.transact(roomWrite(old,room)))return answer(201,{roomId,hostToken,viewerToken,sourceKey:body.sourceKey,expiresAtMs,...(body.profile?{profile:body.profile}:{})});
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
   if(!(exact(body,['roomId','token','sourceKey','forwarding','viewerSessionKey','roomChatVersion','resume','membershipPages'])&&body.profile===undefined||joinV2(body,['roomId','token','sourceKey','forwarding','profile'],['viewerSessionKey','roomChatVersion','resume','membershipPages']))||(body.membershipPages!==undefined&&body.membershipPages!==1)||(body.resume!==undefined&&typeof body.resume!=='boolean')||(body.roomChatVersion!==undefined&&body.roomChatVersion!==1)||(body.profile===CHAT_ROOM_PROFILE&&body.roomChatVersion!==1)||(body.viewerSessionKey!==undefined&&!safeKey(body.viewerSessionKey))||!safeKey(body.sourceKey)||body.profile===PROFILE_V2&&typeof body.forwarding!=='boolean'||typeof body.token!=='string')return answer(400,{error:'Invalid join'});
   let probed=false;
   for(let attempt=0;attempt<8;attempt++){
    const item=await getRoom(body.roomId),room=item&&copy(item.data),at=now();
    if(!room||room.sourceKey!==body.sourceKey||room.profile!==body.profile)return answer(403,{error:'Invitation unavailable'});
    if(room.started&&room.expiresAtMs<=at&&invitationAccess(room,body.token)){
     const error=new RoomExpiredError();
     return answer(error.status,{code:error.code,error:error.message});
    }
    if(!available(room,at))return answer(403,{error:'Invitation unavailable'});
    const sessionHash=body.viewerSessionKey?hash(body.viewerSessionKey):undefined;
    let role;
    try{
     if(equal(body.token,room.hostHash))role='host';
     else if(viewerAdmission(room,body.token,sessionHash,body.resume,at)){
      await readPlannedClaim(store,room,body.token,sessionHash,at);
      role='viewer';
     }
    }catch(error){
     if(error.code==='invitation-gone'||error instanceof InvitationUsedError||error instanceof RoomSharingUnavailableError)return answer(error.status,{code:error.code,error:error.message});
     throw error;
    }
    if(!role&&room.pageEpoch)return answer(403,{error:'Join unavailable',code:'link-unavailable'});
    if(sessionHash&&role!=='viewer')return answer(403,{error:'Join unavailable'});const matches=sessionHash?Object.entries(room.members).filter(([,m])=>m.role==='viewer'&&m.sessionHash===sessionHash):[];if(matches.length>1)return answer(403,{error:'Join unavailable'});const previous=matches[0];if(!role)return answer(403,{error:'Join unavailable'});let previousConnection;if(previous){previousConnection=await store.get(`CONN#${previous[0]}`);if(!previousConnection||previousConnection.data.roomId!==room.roomId||previousConnection.data.memberId!==previous[1].id||previousConnection.data.sessionHash!==sessionHash)return answer(403,{error:'Join unavailable'});}const host=role==='host'&&Object.entries(room.members).find(([,m])=>m.role==='host'&&(m.ready||m.joinedAt+10000>at));
    // A private room has four device slots and an unlocked room eight; one is the owner's (ADR-127).
    if(role==='viewer'&&roomFullForViewer(room,previous?1:0,at))return answer(403,{error:'This room is full. Try again when someone leaves.',code:'room-full'});
    let admissionCondition;
    try{admissionCondition=await roomAdmissionCondition(room.roomId);}
    catch(error){if(error instanceof RoomClosedError)return answer(error.status,{error:error.message,code:error.code});throw error;}
    if(host){
     if(room.profile!==CHAT_ROOM_PROFILE)return answer(403,{error:'Join unavailable'});
     const ownerActive=()=>answer(403,{error:'Your room is open in another tab. Close that tab and try again.',code:'owner-active'});
     if(probed||room.hostProbeUntil>at||!host[1].ready)return ownerActive();
     room.hostProbeUntil=at+10000;
     if(!await store.transact([...roomWrite(item,room),admissionCondition]))continue;
     probed=true;
     const [id,member]=host,c=await store.get(`CONN#${id}`);
     if(c?.data.roomId===room.roomId&&c.data.memberId===member.id&&await boundedPost(id,{type:'pong'})==='gone'){
      const removed=await removeConnection(id,{version:c.version,memberId:member.id,roomId:room.roomId},true);
      if(removed)await announceDepartures([removed]);
     }
     continue;
    }
    const windowStart=room.ticketWindowStart||now();if(now()-windowStart>=10000){room.ticketWindowStart=now();room.ticketCount=0;}else room.ticketWindowStart=windowStart;
    if((room.ticketCount||0)>=16)return answer(429,{error:'Please retry later'});room.ticketCount=(room.ticketCount||0)+1;
    const ticket=random(32),expiresAtMs=Math.min(now()+10000,room.expiresAtMs);const data={roomId:room.roomId,role,admissionTokenHash:hash(body.token),sourceKey:room.sourceKey,...(room.profile?{profile:room.profile}:{}),forwarding:role==='host'||body.forwarding===true,...(body.roomChatVersion===1?{roomChatVersion:1}:{}),origin:h.origin,expiresAtMs,...(body.membershipPages===1?{membershipPages:1}:{}),...(body.resume!==undefined?{resume:body.resume}:{}),...(sessionHash?{sessionHash,previous:previous?{connectionId:previous[0],memberId:previous[1].id}:null}:{})};
    if(await store.transact([...roomWrite(item,room),{key:`TICKET#${hash(ticket)}`,expected:undefined,data,expiresAtMs},admissionCondition,...(previousConnection?[{key:`CONN#${previous[0]}`,expected:previousConnection.version,check:true}]:[])]))return answer(200,{ticket});
   }return answer(503,{error:'Please retry'});
  }
  return answer(404,{error:'Not found'});
 }
 async function connect(event){
  const h=normalize(event.headers),protocols=String(h['sec-websocket-protocol']||'').split(',').map(x=>x.trim()),ticket=protocols[1],id=event.requestContext.connectionId;
  if(protocols.length!==2||protocols[0]!=='semk2'||!safeKey(ticket))return response(403,'Denied');
  const tk=`TICKET#${hash(ticket)}`,claim=await store.get(tk);if(!claim||claim.data.expiresAtMs<=now()||h.origin!==claim.data.origin)return response(403,'Denied');const info=claim.data;
  for(let n=0;n<ROOM_CAS_ATTEMPTS;n++){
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
   for(const [other,member] of Object.entries(room.members))if(!member.ready&&member.joinedAt+10000<=now()&&(stale.length<16||member.role==='host'&&info.role==='host')){const connection=await store.get(`CONN#${other}`);stale.push({id:other,connection});delete room.members[other];}
   if(info.role==='host'&&Object.values(room.members).some(m=>m.role==='host'))return response(403,'Denied');
   // Two tickets can be issued for one free slot. The room record decides who gets it.
   if(info.role==='viewer'&&roomFullForViewer(room,0,now()))return response(403,'Denied');
   const member={id:random(12),role:info.role,forwarding:info.forwarding,...(info.roomChatVersion===1?{roomChatVersion:1}:{}),ready:false,joinedAt:now(),...(info.membershipPages===1?{membershipPages:1}:{}),...(info.sessionHash?{sessionHash:info.sessionHash}:{})};room.members[id]=member;
   const data={roomId:room.roomId,role:info.role,sourceKey:info.sourceKey,...(info.profile?{profile:info.profile}:{}),memberId:member.id,...(info.admissionTokenHash?{admissionTokenHash:info.admissionTokenHash}:{}),...(info.roomChatVersion===1?{roomChatVersion:1}:{}),expiresAtMs:room.expiresAtMs,...(info.resume!==undefined?{resume:info.resume}:{}),...(info.sessionHash?{sessionHash:info.sessionHash}:{})};
   const removed=[...stale.filter(x=>x.connection).map(x=>({key:`CONN#${x.id}`,expected:x.connection.version,remove:true})),...(replaced?[{key:`CONN#${replaced.id}`,expected:replaced.connection.version,remove:true}]:[])];
   let admissionCondition;
   try{admissionCondition=await roomAdmissionCondition(room.roomId);}
   catch(error){if(error instanceof RoomClosedError)return response(403,'Denied');throw error;}
   if(await store.transact([{key:tk,expected:claim.version,remove:true},...roomWrite(item,room),{key:`CONN#${id}`,expected:undefined,data,expiresAtMs:room.expiresAtMs},admissionCondition,...removed])){
    if(replaced?.member.ready)await broadcast(room,{type:'peer-left',id:replaced.member.id,revision:room.membershipRevision},id);
    await Promise.all([...stale.map(x=>x.id),...(replaced?[replaced.id]:[])].map(x=>disconnect(x).catch(()=>{})));
    return response(200,'',{'Sec-WebSocket-Protocol':'semk2'});
   }
  }return response(403,'Denied');
 }
 async function message(event){const id=event.requestContext.connectionId,conn=await store.get(`CONN#${id}`);if(!conn)return response(403,'Denied');if(event.isBase64Encoded||typeof event.body!=='string'||Buffer.byteLength(event.body)>30*1024){await disconnect(id);return response(413,'Rejected');}let m;try{m=JSON.parse(event.body)}catch{await disconnect(id);return response(400,'Rejected')};
  const membershipSync=m?.type==='ping'&&exactV2(m,['type','membershipSync'])&&m.membershipSync===1;
  try{
   const item=await getRoom(conn.data.roomId).catch(error=>{if(!membershipSync)throw error;});
   if(item===undefined)return response(503,'Please retry');
   if(item?.data.started&&item.data.expiresAtMs<=now()&&conn.data.role==='viewer'&&
    m?.type==='auth'&&m.roomId===conn.data.roomId&&m.sourceKey===item.data.sourceKey&&
    m.profile===item.data.profile&&invitationAccess(item.data,m.token))throw new RoomExpiredError();
   if(!item||!available(item.data,now())||conn.data.expiresAtMs<=now())throw Error('expired');const current=item.data.members[id];if(!current||current.id!==conn.data.memberId)throw Error('missing member');if(!current.ready){
   if(!(exact(m,['type','roomId','token','sourceKey','forwarding','roomChatVersion','membershipPages'])&&m.profile===undefined||joinV2(m,['type','roomId','token','sourceKey','forwarding','profile'],['roomChatVersion','membershipPages']))||(m.profile===CHAT_ROOM_PROFILE&&m.roomChatVersion!==1)||(m.membershipPages!==undefined&&m.membershipPages!==current.membershipPages)||m.roomChatVersion!==conn.data.roomChatVersion||current.roomChatVersion!==conn.data.roomChatVersion||m.type!=='auth'||m.profile===PROFILE_V2&&typeof m.forwarding!=='boolean'||m.roomId!==item.data.roomId||m.sourceKey!==conn.data.sourceKey||m.profile!==conn.data.profile)throw Error('invalid auth');
   if(conn.data.admissionTokenHash&&!equal(m.token,conn.data.admissionTokenHash))throw Error('invalid credentials');
   const pageViewer=item.data.pageEpoch===true&&current.role==='viewer';
   const access=(r,member)=>viewerAdmission(r,m.token,member.sessionHash,conn.data.resume,now());
   const readTurn=()=>turnProvider?Promise.resolve().then(()=>turnProvider(`${item.data.roomId}:${current.id}`)).catch(()=>null):null;
   // Resolve TURN before admitting a page guest. The room CAS checks the
   // current grant and spends an invitation alongside the ready membership.
   if(pageViewer&&!access(item.data,current))throw new RoomLinkUnavailableError();
   if(pageViewer&&await safety.closed(conn.data.roomId))throw new RoomClosedError();
   const pageTurn=pageViewer?await readTurn():null;
   const {room,result:admission}=await mutateRoom(conn.data.roomId,r=>{
    const member=r.members[id];
    if(!member||member.ready||member.id!==conn.data.memberId)throw Error('invalid member');
    const grant=member.role==='viewer'?access(r,member):undefined;
    if(r.pageEpoch&&member.role==='viewer'&&!grant)throw new RoomLinkUnavailableError();
    if(member.role==='host'?!equal(m.token,r.hostHash):!grant)throw Error('invalid credentials');
    member.ready=true;
    if(grant){
     member.viewerTokenHash=hash(m.token);
     if(grant==='device')bindDevice(r,m.token,member.sessionHash,now());
     if(grant==='invitation')useInvitation(r,m.token,member.sessionHash);
     if(grant==='request')rememberRequestSession(r,member.sessionHash,m.token);
    }
    r.membershipRevision=(r.membershipRevision||0)+1;
    if(member.role==='host'){r.started=true;r.pendingUntil=null;if(r.profile===CHAT_ROOM_PROFILE)r.lastHostId=member.id;}
    return grant;
   },'viewer-auth',true,current.role==='viewer'?{token:m.token,sessionHash:current.sessionHash}:undefined);
   const turn=pageViewer?pageTurn:await readTurn();
   const activeConn=await store.get(`CONN#${id}`),active=await getRoom(room.roomId);
   if(!active||!available(active.data,now())||active.data.members[id]?.id!==current.id||!active.data.members[id]?.ready||activeConn?.data.memberId!==current.id)return response(403,'Denied');
   if(pageViewer&&admission==='request'&&!approvedRequest(active.data,m.token,now(),current.sessionHash))throw Error('invalid credentials');
   const peers=Object.entries(active.data.members).filter(([other,p])=>other!==id&&p.ready).map(([,p])=>peerSummary(p));
   const welcome={type:'welcome',roomId:room.roomId,selfId:current.id,role:current.role,sourceKey:room.sourceKey,expiresAtMs:room.expiresAtMs,peers,iceServers:[...iceServers,...(turn?.iceServers||[])],...(turnProvider?{iceRefresh:true,iceStaticCount:iceServers.length}:{}),...(turn?{iceExpiresAtMs:turn.expiresAtMs}:{}),head:active.data.head,revision:active.data.membershipRevision,...(room.profile?{profile:room.profile}:{}),...roomTitleMetadata(active.data),...(await relayGate(active.data)?{descriptionRelay:1}:{})};
   for(const frame of welcomeFrames(welcome,{iceServers,paged:current.membershipPages===1}))if(!await send(id,frame))return response(200,'');
   await broadcast(room,{type:'peer-joined',peer:peerSummary(current),revision:room.membershipRevision},id);
   return response(200,'');
   }
   const legacyResponse=legacyPublisherResponse(m,item.data,current,now());
   if(legacyResponse!==undefined){
    if(legacyResponse)await send(id,legacyResponse);
    return response(200,'');
   }
   if(item.data.profile===CHAT_ROOM_PROFILE&&current.role==='host'&&roomSharingMessage(m)){
    const {room}=await mutateRoom(item.data.roomId,r=>{
     const host=r.members[id];
     if(!host?.ready||host.id!==conn.data.memberId||host.role!=='host')throw Error('invalid host');
     if(!reportRoomSharing(r,host.id,m))return skipWrite;
    });
    await send(id,{type:'room-sharing',state:room.sharing.state,sequence:room.sharing.sequence});
   }
   else if(turnProvider&&m.type==='ice-config-request'&&exactV2(m,['type'])){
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
       const candidates=findHolders(Object.values(item.data.members),current.id,m.hash,now()).slice(0,64);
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
    if(result){const snapshot=memberBindingSnapshot(room);await fanout(Object.entries(room.members).filter(([,p])=>p.ready&&p.memberBindingSubscribed),async([connection,p])=>{for(const frame of bindingFrames(snapshot,p.membershipPages===1))if(!await send(connection,frame))break;});}
   }
   else if(m.type==='member-bindings-sync'&&exactV2(m,['type'])&&item.data.profile===CHAT_ROOM_PROFILE){
    const {room,result}=await mutateRoom(item.data.roomId,r=>{const peer=r.members[id];if(!peer?.ready||peer.id!==conn.data.memberId)throw Error('invalid member');if(peer.memberBindingSyncAt!==undefined&&now()-peer.memberBindingSyncAt<1000)return skipWrite;peer.memberBindingSyncAt=now();peer.memberBindingSubscribed=true;return true;});if(result)for(const frame of bindingFrames(memberBindingSnapshot(room),current.membershipPages===1))if(!await send(id,frame))break;
   }
   else if(m.type==='signal'){if(!(item.data.profile===PROFILE_V2?exactV2(m,['type','to','data']):exact(m,['type','to','data']))||typeof m.to!=='string'||!(item.data.profile===PROFILE_V2?validSignalV2(m.data):validSignal(m.data)))throw Error('invalid signal');const target=Object.entries(item.data.members).find(([other,p])=>other!==id&&p.ready&&p.id===m.to);if(target)await send(target[0],{type:'signal',from:current.id,data:m.data});}
   else if(m.type==='head'&&current.role==='host'){if(item.data.profile===CHAT_ROOM_PROFILE)throw Error('Head prohibited');if(!exact(m,['type','head']))throw Error('invalid head');const head=item.data.profile===PROFILE_V2?validateHeadV2(m.head,item.data.roomId,item.data.sourceKey):validateHead(m.head,item.data.roomId);const {room,result}=await mutateRoom(item.data.roomId,r=>{if(!r.members[id]?.ready||r.members[id].id!==conn.data.memberId||r.members[id].role!=='host'||r.epochId&&r.epochId!==head.epochId)throw Error('invalid head');if(r.profile===PROFILE_V2){if(!shouldAcceptHeadV2(head,r.head))return skipWrite;validateHeadTransitionV2(head,r.head);validateWelcomeCapacityV2(head,r.roomId,r.sourceKey,r.expiresAtMs,iceServers);}else if(head.sequence<=r.lastHeadSequence)return false;r.head=head;r.epochId=head.epochId;r.lastHeadSequence=head.sequence;return true;});if(result)await broadcast(room,{type:'head',head},id);}
   else if(m.type==='ping'&&exact(m,['type'])){
    if(await send(id,{type:'pong'}))await refreshPresence(item.data).catch(()=>{});
   }else if(membershipSync&&current.membershipPages===1){
    // A missed optional refresh can be retried without closing a live room.
    await refreshPresence(item.data).catch(()=>{});
    const active=await getRoom(item.data.roomId).catch(()=>undefined);
    if(active===undefined)return response(503,'Please retry');
    if(!available(active?.data,now())||active.data.members[id]?.id!==current.id||!active.data.members[id]?.ready)return response(403,'Denied');
    const peers=Object.entries(active.data.members).filter(([other,p])=>other!==id&&p.ready).map(([,p])=>peerSummary(p));
    for(const frame of membershipRefreshFrames(current.id,active.data.membershipRevision,peers,roomTitleMetadata(active.data))){
     const status=await boundedPost(id,frame);
     if(status==='gone'){
      await removeConnection(id,{version:conn.version,memberId:current.id,roomId:item.data.roomId}).catch(()=>{});
      break;
     }
     if(status!=='ok')return response(503,'Please retry');
    }
   }else throw Error('operation denied');
   return response(200,'');
  }catch(error){
   const entryError=error instanceof RoomLinkUnavailableError||error.code==='invitation-gone'||error instanceof RoomSharingUnavailableError||error instanceof RoomExpiredError||
    error instanceof RoomClosedError||error instanceof InvitationUsedError;
   await send(id,entryError?{type:'error',message:error.message,code:error.code}:{type:'error',message:'Control request rejected'}).catch(()=>{});
   await disconnect(id).catch(()=>{});
   await removeConnection(id);
   return response(entryError?error.status:403,'Rejected');
  }}

 return async event=>{try{if(event.requestContext?.http)return await http(event);const route=event.requestContext?.routeKey;if(route==='$connect')return await connect(event);if(route==='$disconnect'){await removeConnection(event.requestContext.connectionId);return response(200,'');}if(route==='$default')return await message(event);return response(400,{error:'Request rejected'});}catch{return response(500,{error:'Request unavailable'});}};
}

let cached;
async function production(){
 const [{DynamoDBClient,GetItemCommand,TransactWriteItemsCommand,QueryCommand},{ApiGatewayManagementApiClient,PostToConnectionCommand,DeleteConnectionCommand,GetConnectionCommand}]=await Promise.all([import('@aws-sdk/client-dynamodb'),import('@aws-sdk/client-apigatewaymanagementapi')]);
 const db=new DynamoDBClient({}),api=new ApiGatewayManagementApiClient({endpoint:process.env.WS_ENDPOINT}),table=process.env.TABLE_NAME;
 const store=makeStateStore({db,table,GetItemCommand,TransactWriteItemsCommand,QueryCommand});
 const turnProvider=process.env.PILOT_TURN_CHANNEL_ARN?await makeKinesisTurnProvider(process.env.PILOT_TURN_CHANNEL_ARN):undefined;
 const root=new URL('./',import.meta.url);
 const [renditionAssets,previousRenditionAsset]=await Promise.all([
  readRenditionAssets(root).catch(()=>undefined),
  readPreviousRenditionAsset(root).catch(()=>undefined),
 ]);
 let mediaLadder;if(process.env.MEDIA_LADDER_ENABLED==='true'){try{const {createAwsMediaLadderCloud}=await import('./media-ladder-aws.mjs');const region=process.env.MEDIA_LADDER_REGION||process.env.AWS_REGION,bucket=process.env.MEDIA_LADDER_BUCKET;if(!process.env.MEDIA_LADDER_STATE_TABLE)throw Error('Missing processing state table');mediaLadder={enabled:true,store:makeStateStore({db:new DynamoDBClient({region}),table:process.env.MEDIA_LADDER_STATE_TABLE,GetItemCommand,TransactWriteItemsCommand,QueryCommand}),storageOrigin:`https://${bucket}.s3.${region}.amazonaws.com`,cloud:await createAwsMediaLadderCloud({region,bucket,queueUrl:process.env.MEDIA_LADDER_QUEUE_URL,resultTable:process.env.MEDIA_LADDER_RESULT_TABLE})};}catch{console.warn('Optional media preparation configuration unavailable')}}
 // Notifications are on only when the signing secret is set (ADR-123).
 const pushRelay=makePushRelay({privateKey:process.env.PUSH_VAPID_PRIVATE_KEY,subject:process.env.PUSH_CONTACT});
 // Reports (ADR-124): the owner page needs SITE_OWNER_KEY; the email alert needs both SES addresses.
 const reportAlert=makeReportAlert({to:process.env.REPORT_EMAIL_TO,from:process.env.REPORT_EMAIL_FROM,site:process.env.SITE_URL||undefined});
 return makeAdapter({webSource:awsWebSource({store}),ownerKey:process.env.SITE_OWNER_KEY,reportAlert,contact:siteContact(process.env.SITE_CONTACT),
  company:siteCompany({number:process.env.SITE_COMPANY_NUMBER,place:process.env.SITE_COMPANY_PLACE,office:process.env.SITE_COMPANY_OFFICE}),pushRelay,store,renditionAssets,previousRenditionAsset,mediaLadder,turnProvider,holderLookup:process.env.PILOT_HOLDER_LOOKUP==='1',publicCreation:process.env.PUBLIC_CREATION_ENABLED==='true',publicIdentitySecret:process.env.PUBLIC_IDENTITY_SECRET,additionalFrontendOrigins:process.env.ADDITIONAL_FRONTEND_ORIGINS||'[]',programmeTranscriptionMode:process.env.PROGRAMME_TRANSCRIPTION_MODE,commentary:process.env.PILOT_COMMENTARY_URL?{url:process.env.PILOT_COMMENTARY_URL,available:process.env.PILOT_COMMENTARY_ENABLED==='true'}:undefined,secret:process.env.PILOT_CREATE_SECRET,signalUrl:process.env.SIGNAL_URL,iceServers:JSON.parse(process.env.PILOT_ICE_SERVERS||'[]'),post:(id,data,options)=>api.send(new PostToConnectionCommand({ConnectionId:id,Data:Buffer.from(data)}),options),probeConnection:(id,options)=>api.send(new GetConnectionCommand({ConnectionId:id}),options),disconnect:(id,options)=>api.send(new DeleteConnectionCommand({ConnectionId:id}),options),readAsset:path=>readFile(new URL(path==='/'?'./index.html':'./app.js',import.meta.url),'utf8'),readTranscriptionAsset:path=>readFile(new URL('.'+path,import.meta.url)),readFontAsset:path=>readFile(new URL('.'+path,import.meta.url))});
}
export async function handler(event){cached??=production();return (await cached)(event);}


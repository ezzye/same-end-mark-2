import {FOOTBALL_PATH,FOOTBALL_FEEDBACK_PATH} from './football-fixture.mjs';
import {configuredFootball, footballReply} from './infra/football-guide.mjs';
import {makePageRequestMutation} from './infra/page-directory-requests.mjs';
import {pageDirectoryKey,pageFollowersKey,directoryState,restoreDirectory,offlinePage} from './infra/page-directory-state.mjs';
import {PAGE_ENDPOINT,makePageCoordinator,pageKey} from './infra/page-coordinator.mjs';
import {localPageStore} from './infra/local-page-store.mjs';
import {WIKIMEDIA_PICTURE_CSP} from './background-card.mjs';
import {createAiProviderRouter,openaiGrantFromEnv} from './infra/ai-provider-router.mjs';
import {makeStateStore} from './infra/state-store.mjs';
import {makeProgrammeListingHandler} from './infra/programme-listing.mjs';
import {makeWebSourceHandler,publicWebSource,webSourceOrigins,WEB_SOURCE_PATH,WEB_SOURCE_REQUEST_BYTES} from './infra/web-source.mjs';
import {createMediaLadderService} from './infra/media-ladder-service.mjs';
import {DAY_ROOM_HOURS, LEGACY_ROOM_LIFETIME_MS, ROOM_LIFETIME_MS} from './room-lifetime.mjs';
import {holderInventoryValid,holderLookupValid,replaceHolderInventory,holderLookupAllowed,findHolders} from './infra/holder-directory.mjs';
import {localRoomSnapshot} from './infra/local-room-snapshot.mjs';
import {makeRoomDirectory,roomTitleMetadata,viewerAdmission,rememberRequestSession,RoomCapacityError,roomFullForViewer,
 RoomExpiredError,RoomClosedError,RoomSharingUnavailableError,roomSharingMessage,reportRoomSharing} from './infra/room-directory.mjs';
import {plannedClaim,readPlannedClaim} from './infra/plan-invitations.mjs';
import {bindDevice,revokedDevice} from './infra/room-devices.mjs';
import {invitationAccess,useInvitation,InvitationUsedError,RoomLinkUnavailableError} from './infra/room-invitations.mjs';
import {DIRECTORY_COVER_PATH,DIRECTORY_COVER_REQUEST_BYTES} from './infra/directory-cover.mjs';
import {legacyPublisherResponse} from './infra/legacy-publisher-control.mjs';
import {registerMemberBinding,memberBindingSnapshot} from './infra/member-bindings.mjs';
import {bindingFrames,membershipRefreshFrames,peerSummary,welcomeFrames} from './infra/membership-frames.mjs';
import {CHAT_ROOM_PROFILE} from './room-profile.mjs';
import {deliverySettings,deliverySettingsFromJson} from './delivery-policy.mjs';
import {audioDeliverySettings,audioDeliverySettingsFromJson} from './audio-delivery-policy.mjs';
import http from 'node:http';
import {isDeepStrictEqual} from 'node:util';
import {readFile} from 'node:fs/promises';
import {ASR_HTTP_ASSETS} from './asr-assets.mjs';
import {OCR_HTTP_ASSETS} from './ocr-assets.mjs';
import {PAGE_ASSETS} from './photo-assets.mjs';
import {readRenditionAssets} from './scripts/read-rendition-assets.mjs';
import {makeCommentaryHandler} from './infra/commentary-handler.mjs';
import {randomBytes,createHash,timingSafeEqual,generateKeyPairSync} from 'node:crypto';
import {makePushRelay} from './infra/push-relay.mjs';
import {makeSiteSafety} from './infra/site-safety.mjs';
import {siteCompany,siteContact} from './infra/report-alert.mjs';
import {fileURLToPath} from 'node:url';
import {WebSocketServer,WebSocket} from 'ws';
import {PROFILE_V2,validateHeadV2,validateHeadTransitionV2,validateWelcomeCapacityV2,validSourceKeyV2} from './protocol-v2.mjs';

const encode=n=>randomBytes(n).toString('base64url');
const hash=s=>createHash('sha256').update(s).digest();
const equal=(value,expected)=>typeof value==='string'&&value.length<128&&timingSafeEqual(hash(value),expected);
const exact=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).every(k=>keys.includes(k));
const exactV2=(o,k)=>exact(o,k)&&Object.keys(o).length===k.length;
const joinV2=(o,required,optional)=>exact(o,[...required,...optional])&&required.every(k=>Object.hasOwn(o,k))&&[PROFILE_V2,CHAT_ROOM_PROFILE].includes(o.profile)&&typeof o.forwarding==='boolean';
const safeKey=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s);
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
class RoomUnavailableError extends Error {}
class OwnerActiveError extends Error {}
const send=(ws,value)=>{if(ws.readyState===WebSocket.OPEN&&ws.bufferedAmount<512*1024)ws.send(JSON.stringify(value));else ws.close(1013,'Control queue full')};

// Caller first validates structure, room and source. Same-epoch old heads are harmless;
// an equivocation at the current sequence or an epoch change is a protocol error.
export function shouldAcceptHeadV2(head,previous){
 if(!previous)return true;
 if(head.epochId!==previous.epochId)throw Error('Changed v2 epoch');
 if(head.sequence<previous.sequence)return false;
 if(head.sequence===previous.sequence){if(!isDeepStrictEqual(head,previous))throw Error('Conflicting v2 head');return false;}
 return true;
}
export function validateHead(h,roomId){
 if(!exact(h,['version','roomId','epochId','sequence','issuedAtMs','expiresAtMs','ended','objects','signature'])||h.version!=='semk2-pilot/1'||h.roomId!==roomId||!safeKey(h.epochId)||!integer(h.sequence,0,Number.MAX_SAFE_INTEGER)||!integer(h.issuedAtMs,0,Number.MAX_SAFE_INTEGER)||!integer(h.expiresAtMs,h.issuedAtMs,h.issuedAtMs+60000)||Math.abs(Date.now()-h.issuedAtMs)>60000||h.expiresAtMs<Date.now()||typeof h.ended!=='boolean'||typeof h.signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(h.signature)||!Array.isArray(h.objects)||h.objects.length>128)throw Error('Invalid live metadata');
 for(const o of h.objects){
  if(!exact(o,['kind','track','sequence','mediaStartMs','durationMs','mime','codecConfigId','lengthBytes','infoHash','sha256'])||!['init','media'].includes(o.kind)||o.track!=='muxed'||!integer(o.sequence,0,Number.MAX_SAFE_INTEGER)||!integer(o.mediaStartMs,0,Number.MAX_SAFE_INTEGER)||!integer(o.durationMs,o.kind==='init'?0:1,o.kind==='init'?0:6000)||!integer(o.lengthBytes,1,8*1024*1024)||typeof o.mime!=='string'||o.mime.length>180||!/^video\/mp4;\s*codecs=/.test(o.mime)||typeof o.codecConfigId!=='string'||o.codecConfigId.length>128||!/^[a-f0-9]{40}$/.test(o.infoHash)||!/^[a-f0-9]{64}$/.test(o.sha256))throw Error('Invalid object metadata');
 }
 return h;
}


// SDP and ICE remain peer-supplied data; shape and size limits cannot prevent steganography.
export function validSignal(data){
 if(!data||typeof data!=='object'||Array.isArray(data))return false;
 if(exact(data,['description'])&&data.description){const d=data.description;return exact(d,['type','sdp'])&&['offer','answer'].includes(d.type)&&typeof d.sdp==='string'&&d.sdp.length<=24576&&d.sdp.startsWith('v=0\r\n')&&/\r\nm=application /.test(d.sdp)&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(d.sdp)&&!/(^|\r\n)m=(audio|video) /.test(d.sdp)&&d.sdp.split('\r\n').every(line=>!line||/^[a-z]=[^\r\n]*$/.test(line));}
 if(exact(data,['candidate'])&&data.candidate){
  const c=data.candidate;
  if(!exact(c,['candidate','sdpMid','sdpMLineIndex','usernameFragment'])||typeof c.candidate!=='string'||c.candidate.length>2048)return false;
  // Firefox sends an empty candidate to signal the end of gathering for this ICE generation.
  // The peer passes it to addIceCandidate with the same routing and generation fields.
  const validValue=c.candidate===''||/^candidate:[A-Za-z0-9+/=_-]+ [1-9][0-9]* (?:udp|tcp) [0-9]+ [A-Za-z0-9.:%_-]+ [0-9]+ typ (?:host|srflx|prflx|relay)(?: [A-Za-z0-9.:_%+\/-]+)*$/i.test(c.candidate);
  return validValue&&(c.sdpMid==null||typeof c.sdpMid==='string'&&c.sdpMid.length<=64)&&(c.sdpMLineIndex==null||integer(c.sdpMLineIndex,0,255))&&(c.usernameFragment==null||typeof c.usernameFragment==='string'&&/^[A-Za-z0-9+/=_-]{1,256}$/.test(c.usernameFragment));
 }
 return false;
}

export function validSignalV2(data){
 return exactV2(data,['track','signal'])&&['muxed','audio'].includes(data.track)&&validSignal(data.signal);
}

export function createControlServer(options={}){
 const rooms=new Map();
 const mediaLadder=createMediaLadderService({configuration:options.mediaLadder,getRoom:async id=>rooms.get(id)});
 const expiredRoomLinks=new Map();
 const holderLookup=options.holderLookup??process.env.PILOT_HOLDER_LOOKUP==='1';
 const renditionAssets=readRenditionAssets(new URL('./dist/',import.meta.url)).catch(()=>undefined);
 const deliveryPolicy=options.deliveryPolicy!==undefined?deliverySettings(options.deliveryPolicy):deliverySettingsFromJson(process.env.PILOT_DELIVERY_POLICY_JSON);
 const audioDeliveryPolicy=options.audioDeliveryPolicy!==undefined?audioDeliverySettings(options.audioDeliveryPolicy):audioDeliverySettingsFromJson(process.env.PILOT_AUDIO_DELIVERY_POLICY_JSON);
 const testMode=Boolean(options.testMode??process.env.PILOT_TEST_MODE==='1');
 const createSecret=options.createSecret??process.env.PILOT_CREATE_SECRET;
 if(!testMode && (typeof createSecret!=='string'||createSecret.length<16))throw Error('PILOT_CREATE_SECRET of at least 16 characters is required');
 const createHashValue=createSecret?hash(createSecret):null;
 const maxRooms=options.maxRooms??Infinity;
 const maxPeers=testMode?options.maxPeers:undefined; // Explicit bounded test fixtures only.
 const snapshot=localRoomSnapshot(options.stateFile??process.env.PILOT_STATE_FILE,createSecret,maxRooms);
 for(const room of snapshot?.load()??[])rooms.set(room.roomId,room);
 let storageFailed=false;const persist=()=>{if(storageFailed)throw Error('Local room storage unavailable');try{snapshot?.save(rooms)}catch(error){storageFailed=true;throw error}};
 const pendingTtlMs=options.pendingTtlMs??120000;
 const maxPendingSockets=options.maxPendingSockets??64, maxPendingPerIp=options.maxPendingPerIp??16;
 let pendingSockets=0; const pendingByIp=new Map();
 const iceServers=options.iceServers??JSON.parse(process.env.PILOT_ICE_SERVERS||'[{"urls":"stun:stun.l.google.com:19302"}]');
 const allowedOrigins=new Set(options.allowedOrigins??(process.env.PILOT_ALLOWED_ORIGINS||'').split(',').filter(Boolean));
 // Off unless the settings are given: a store behind a CDN that helps a room carry its stream (infra/web-source.mjs).
 // Only synthetic loopback fixtures use this server. Production grants come from the gated AWS adapter.
 const webSource = testMode && options.webSource || null;
 if(webSource&&(!/^http:\/\/127\.0\.0\.1:\d+$/.test(webSource.pullBase)||webSource.uploadOrigin!==webSource.pullBase))
  throw Error('Q30 qualification requires a local test store');
 const security={ 'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cache-Control':'no-store','Permissions-Policy':'camera=(self), microphone=(self), display-capture=(self)','Content-Security-Policy':`default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; connect-src 'self' ws: wss: ${WIKIMEDIA_PICTURE_CSP}; img-src 'self' data: blob: ${WIKIMEDIA_PICTURE_CSP}; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`};
 if(mediaLadder)security['Content-Security-Policy']=security['Content-Security-Policy'].replace("connect-src 'self' ws: wss:","connect-src 'self' ws: wss: "+mediaLadder.config.storageOrigin);
 if(webSource)security['Content-Security-Policy']=security['Content-Security-Policy'].replace("connect-src 'self' ws: wss:","connect-src 'self' ws: wss: "+webSourceOrigins(webSource));
 const isLoopback=req=>['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
 const allowed=(req)=>{const address=server.address();if(!address||typeof address==='string')return false;const port=address.port;const host=req.headers.host;if(typeof host!=='string')return false;const validHosts=new Set([`127.0.0.1:${port}`,`localhost:${port}`,`[::1]:${port}`]);for(const origin of allowedOrigins){try{validHosts.add(new URL(origin).host)}catch{}}if(!validHosts.has(host))return false;const origin=req.headers.origin;if(!origin)return true;return allowedOrigins.has(origin)||((host===`127.0.0.1:${port}`||host===`localhost:${port}`||host===`[::1]:${port}`)&&origin===`http://${host}`);};
 const expireRooms=()=>{
  const now=Date.now();
  let changed=false;
  for(const [id,room] of rooms){
   if(room.expiresAtMs>now&&(!room.pendingUntil||room.pendingUntil>now))continue;
   for(const member of room.members.values())member.ws.close(1008,'Room expired');
   rooms.delete(id);
   changed=true;
   if(room.started&&room.expiresAtMs<=now){
    expiredRoomLinks.set(id,{
     started:true,expiresAtMs:room.expiresAtMs,sourceKey:room.sourceKey,profile:room.profile,
     viewerHash:room.viewerHash,invites:room.invites,directJoinHash:room.directJoinHash,directDisabled:room.directDisabled,undertakings:room.undertakings
    });
   }
  }
  // Retain only bounded proof of a previously valid link after sweeping its room.
  for(const [id,proof] of expiredRoomLinks){
   if(proof.expiresAtMs+ROOM_LIFETIME_MS<=now||expiredRoomLinks.size>256)expiredRoomLinks.delete(id);
  }
  if(changed)persist();
 };
 const reply=(res,status,data)=>{res.writeHead(status,{...security,'Content-Type':'application/json'});res.end(JSON.stringify(data))};
 // Release deduplication records when the corresponding room expires or is removed.
 const aiRequests=new WeakMap();
 const aiRoomRecord=k=>{const r=rooms.get(k.slice(5));if(!r)return null;const data={roomId:r.roomId,sourceKey:r.sourceKey,profile:r.profile,hostHash:r.hostHash.toString('hex'),expiresAtMs:r.expiresAtMs,started:!r.pendingUntil,members:Object.fromEntries([...r.members].sort(([a],[b])=>a.localeCompare(b)).map(([id,m])=>[id,{id:m.id,role:m.role,ready:m.ws.readyState===WebSocket.OPEN,...(m.sessionHash?{sessionHash:m.sessionHash}:{})}]))};return {version:parseInt(hash(JSON.stringify(data)).toString('hex').slice(0,12),16),data}};
 const readAiRecord=key=>{
  if(key.startsWith('ROOM#'))return aiRoomRecord(key);
  const room=rooms.get(key.split('#')[1]);
  return aiRequests.get(room)?.get(key)??null;
 };
 const aiStore={
  async get(key){return structuredClone(readAiRecord(key))},
  async transact(ops){
   if(ops.some(op=>readAiRecord(op.key)?.version!==op.expected))return false;
   for(const op of ops){
    if(op.check)continue;
    const room=rooms.get(op.key.split('#')[1]);
    if(!room)return false;
    let requests=aiRequests.get(room);
    if(!requests){requests=new Map();aiRequests.set(room,requests)}
    requests.set(op.key,{version:(op.expected??0)+1,data:structuredClone(op.data)});
   }
   return true;
  }
 };

 const programmeListing = makeProgrammeListingHandler((id, token) => {
  expireRooms();
  const room = rooms.get(id);
  return !!room && equal(token, room.hostHash);
 }, options.programmeLookup);
 const webSourceSign = makeWebSourceHandler((id, token) => {
  expireRooms();
  const room = rooms.get(id);
  return !!room && equal(token, room.hostHash);
 }, webSource);
 // Test and operator coordinators keep cover bytes for the running process.
 // The authenticated local room snapshot remains a metadata record.
 const pageSecret=createSecret||encode(32);
 const pageStore=localPageStore(options.stateFile??process.env.PILOT_STATE_FILE,pageSecret);
 const coverBytes=new WeakMap();
 // Sealed push requests exist only in process memory, never in snapshots.
 const tellQueues=new WeakMap();
 const readTells=room=>(tellQueues.get(room)?.tells??[]).filter(note=>note.expiresAtMs>Date.now());
 const saveTells=(room,tells)=>{
  const previous=tellQueues.get(room);if(previous)clearTimeout(previous.timer);
  if(!tells?.length){tellQueues.delete(room);return}
  const entry={tells};
  entry.timer=setTimeout(()=>{if(tellQueues.get(room)===entry)saveTells(room,readTells(room))},Math.max(1,Math.min(...tells.map(note=>note.expiresAtMs))-Date.now()));
  entry.timer.unref?.();tellQueues.set(room,entry);
 };
 // Private follower discovery pointers last for the running process here.
 const noteRows=new Map();
 const notes={get:async key=>noteRows.get(key)??null,
  put:async(key,data,expected,expiresAtMs)=>{if(noteRows.get(key)?.version!==expected)return false;noteRows.set(key,{version:(expected??0)+1,data:structuredClone(data),expiresAtMs});return true}};
 // Keep a plan and its withdrawal in the same authenticated, expiring store.
 const footballGuide=options.footballGuide ?? configuredFootball(process.env,Date.now,{
  store:pageStore,dispatch:options.footballDispatch,hasFeedback:/^[\w-]{43,128}$/.test(options.ownerKey??process.env.SITE_OWNER_KEY??'')});
 const planNotes={get:async key=>pageStore.get('NOTE#'+key),
  transact:ops=>pageStore.transact(ops.map(op=>({...op,key:'NOTE#'+op.key})))};
 // The local server signs notifications with a key made for this run. `pushOrigins` lets a check stand in for a push service.
 const pushRelay=options.pushRelay===null?undefined:makePushRelay({privateKey:generateKeyPairSync('ec',{namedCurve:'P-256'}).privateKey.export({format:'jwk'}).d,
  subject:'mailto:local@same-end.test',extraOrigins:options.pushOrigins??[]});
 // Reports and the site owner's switch (ADR-124). A check passes its own owner key, alert and contact.
 const safety=makeSiteSafety({notes:planNotes,ownerKey:options.ownerKey??process.env.SITE_OWNER_KEY,alert:options.reportAlert,read:async id=>{
  expireRooms();
  const room=rooms.get(id);
  if(room?.started)return room;
  const saved=pageStore.get(pageDirectoryKey(id))?.data;
  return saved?.roomId===id&&saved.listing?.listed===true?saved:null;
 }});
 const directory=makeRoomDirectory({openDevice:body=>pages(body,{boundDeviceOnly:true}),safety,pushRelay,notes,planNotes,maxPeers,directSecret:createSecret||encode(32),hostAuthorised:(r,t)=>equal(t,r.hostHash),list:async()=>{expireRooms();return [...rooms.values(),...pageStore.listedPages().filter(page=>!rooms.has(page.roomId)).map(offlinePage)]},read:async id=>{expireRooms();return rooms.get(id)??expiredRoomLinks.get(id);},
  mutatePageRequest:makePageRequestMutation({store:pageStore,readTells:pushRelay?async(id,room)=>readTells(rooms.get(id)):undefined,readEpoch:id=>{expireRooms();const data=rooms.get(id);return data?{data,requests:data.directoryRequests,membershipRevision:data.membershipRevision}:null},
   commit:(epoch,updated,ops)=>{
    if(storageFailed)throw Error('Local room storage unavailable');
    if(updated&&(rooms.get(updated.roomId)!==epoch.data||epoch.data.directoryRequests!==epoch.requests||epoch.data.membershipRevision!==epoch.membershipRevision||updated.expiresAtMs<=Date.now()))return false;
    if(!updated)return pageStore.transact(ops);
    // Journal the decision alongside removal of the pending note. Recover it
    // if the process exits before the separate signaling snapshot is written.
    const key='PAGE-DECISION#'+updated.roomId, journal=pageStore.get(key);
    const prior=new Map((epoch.requests??[]).map(q=>[q.id,q.status]));
    const changed=updated.directoryRequests.filter(q=>prior.get(q.id)!==q.status);
    if(!pageStore.transact([...ops,{key,expected:journal?.version,expiresAtMs:updated.expiresAtMs,
      data:{epoch:updated.expiresAtMs,changed}}]))return false;
    epoch.data.directoryRequests=updated.directoryRequests;persist();
    pageStore.transact([{key,expected:pageStore.get(key).version,remove:true}]);
    return true;
   }}),
  readCoverBytes:(id,revision)=>{const row=coverBytes.get(rooms.get(id));return row?.revision===revision?row.jpegBase64:undefined},
  mutate:async(id,fn,action)=>{
   expireRooms();const room=rooms.get(id);if(!room)throw Error('Room unavailable');
   const before=room.pageEpoch?JSON.stringify(directoryState(room)):undefined;
   const devicesBefore=room.devices;
   const followersBefore=room.pageEpoch&&action==='followers'?JSON.stringify(room.followers):undefined;
   const tellAction=!!pushRelay&&['tell','tells','review','review-decision'].includes(action);
   if(tellAction)room.tells=readTells(room);
   let changed;
   try{changed=fn(room,jpegBase64=>coverBytes.set(room,{revision:room.directoryCover.revision,jpegBase64}));
    if(tellAction&&action!=='review')saveTells(room,room.tells);
   }finally{delete room.tells;}
   if(changed===false||['review','status','direct-status','pair-list'].includes(action))return;
   const followersChanged=action==='followers'&&followersBefore!==JSON.stringify(room.followers);
   if(room.pageEpoch&&(followersChanged||JSON.stringify(directoryState(room))!==before)){
    try{pageStore.setDirectory(id,{roomId:id,sourceKey:room.sourceKey,...directoryState(room)},followersChanged?(room.followers??null):undefined);}
    catch(error){storageFailed=true;throw error;}
   }
   const removed=revokedDevice(devicesBefore,room,action);
   if(removed)for(const member of room.members.values()){
    if(member.role!=='viewer'||member.viewerTokenHash!==removed.hash||member.sessionHash!==removed.session)continue;
    room.members.delete(member.id);room.membershipRevision++;
    send(member.ws,{type:'device-removed',roomId:id});member.ws.close(1008,'Device removed');
    for(const peer of room.members.values())send(peer.ws,{type:'peer-left',id:member.id,revision:room.membershipRevision});
   }
   if(!room.directoryCover?.revision)coverBytes.delete(room);
   persist();
  }});
 for(const room of rooms.values())if(room.pageEpoch){
  if(pageStore.get(pageKey(room.roomId))?.data?.deleted){rooms.delete(room.roomId);continue;}
  restoreDirectory(room,pageStore.get(pageDirectoryKey(room.roomId))?.data,pageStore.get(pageFollowersKey(room.roomId))?.data);
  const key='PAGE-DECISION#'+room.roomId,journal=pageStore.get(key);
  if(journal?.data.epoch!==room.expiresAtMs)continue;
  const decisions=new Map((room.directoryRequests??[]).map(q=>[q.id,q]));
  for(const q of journal.data.changed)if(q.listingGeneration===room.listingGeneration)decisions.set(q.id,q);
  room.directoryRequests=[...decisions.values()];persist();
  pageStore.transact([{key,expected:journal.version,remove:true}]);
 }
 const restoredFollowers=Promise.all([...rooms.values()].map(room=>directory.restoreFollowerIndex(room))).catch(()=>{});
 const requestedEpoch=async({roomId,sourceKey},token,sessionHash)=>{
  expireRooms();
  const room=rooms.get(roomId);
  if(room?.pageEpoch&&room.sourceKey===sourceKey&&viewerAdmission(room,token,sessionHash)){
   await readPlannedClaim(pageStore,room,token,sessionHash,Date.now());
   return room.expiresAtMs;
  }
 };
 const pages=makePageCoordinator({store:pageStore,secret:pageSecret,requestedEpoch,deletion:(roomId,sourceKey)=>{
  const room=rooms.get(roomId);
  if(room&&(!room.pageEpoch||room.sourceKey!==sourceKey))return;
  const key='PAGE-DECISION#'+roomId,journal=pageStore.get(key);
  return {writes:journal?[{key,expected:journal.version,remove:true}]:[],close(){
   if(room){
    rooms.delete(roomId);
    for(const {ws} of room.members.values()){send(ws,{type:'page-deleted',roomId});ws.close(1000,'Page deleted');}
    room.members.clear();
   }
   expiredRoomLinks.delete(roomId);
   persist();
  }};
 },epoch:async({roomId,sourceKey,viewerToken,hostFor})=>{
   expireRooms();
   if(pageStore.get(pageKey(roomId))?.data?.sourceKey!==sourceKey)return null;
   const old=rooms.get(roomId);
   if(old) return old.pageEpoch===true && old.sourceKey===sourceKey ? old.expiresAtMs : null;
   if(rooms.size>=maxRooms) return null;
   const duration=testMode && Number.isSafeInteger(options.testPageEpochMs) && options.testPageEpochMs>=5000
     ? Math.min(ROOM_LIFETIME_MS,options.testPageEpochMs):ROOM_LIFETIME_MS;
   const expiresAtMs=Date.now()+duration;
   rooms.set(roomId,{roomId,sourceKey,profile:CHAT_ROOM_PROFILE,pageEpoch:true,started:true,hostHash:hash(hostFor(expiresAtMs)),viewerHash:hash(viewerToken),
     expiresAtMs,members:new Map(),membershipRevision:0,head:null,lastHeadSequence:-1,epochId:null});
   const room=restoreDirectory(rooms.get(roomId),pageStore.get(pageDirectoryKey(roomId))?.data,pageStore.get(pageFollowersKey(roomId))?.data);
   persist();
   await directory.restoreFollowerIndex(room);
   return expiresAtMs;
 }});
 const server=http.createServer(async(req,res)=>{
  try{
   if(storageFailed)return reply(res,503,{error:'Local room storage unavailable'});
   if(!allowed(req))return reply(res,403,{error:'Origin denied'});
   const url=new URL(req.url,'http://localhost');
   if(url.pathname===FOOTBALL_PATH && req.method==='GET'){
    const result=await footballReply(footballGuide,url.search.slice(1),req.headers);
    res.writeHead(result.status,{...security,...result.headers});
    res.end(result.body);
    return;
   }
   if(req.url===FOOTBALL_FEEDBACK_PATH&&req.method==='POST'){
    if(!req.headers.origin)return reply(res,403,{sent:false});
    if(!safety?.tips)return reply(res,503,{sent:false});
    let size=0,body;const chunks=[];
    for await(const chunk of req){size+=chunk.length;if(size>2048)return reply(res,413,{sent:false});chunks.push(chunk)}
    try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{return reply(res,400,{sent:false})}
    const result=await safety.tips.receive(body,req.socket.remoteAddress,req.headers['content-type']);
    return reply(res,result.status,result.data);
   }
   const coverRoute=url.pathname===DIRECTORY_COVER_PATH;
   if(coverRoute&&req.method==='GET'){
    const cover=await directory.readCover(url.searchParams.get('roomId'),url.searchParams.get('revision'));
    if(!cover)return reply(res,404,{error:'Room cover unavailable'});
    const bytes=Buffer.from(cover,'base64');
    res.writeHead(200,{...security,'Content-Type':'image/jpeg','Content-Length':bytes.length});res.end(bytes);return;
   }
   const includeAway=req.method==='GET'&&req.url==='/api/directory?includeAway=1';
   if((req.url===PAGE_ENDPOINT&&req.method==='POST')||includeAway||(req.url==='/api/directory'&&['GET','POST'].includes(req.method))||((req.url==='/api/programme-listing'||req.url===WEB_SOURCE_PATH||coverRoute)&&req.method==='POST')){
    let body={};
    if(req.method==='POST'){
     const limit=coverRoute?DIRECTORY_COVER_REQUEST_BYTES:req.url===WEB_SOURCE_PATH?WEB_SOURCE_REQUEST_BYTES:2048;
     let size=0;const chunks=[];
     for await(const chunk of req){size+=chunk.length;if(size>limit)return reply(res,413,{error:'Request too large'});chunks.push(chunk)}
     try{body=JSON.parse(Buffer.concat(chunks).toString())}catch{return reply(res,400,{error:'Invalid request'})}
    }
    if(body?.action==='followed')await restoredFollowers;
    const result=req.url===PAGE_ENDPOINT?await pages(body,{canRegister:(testMode&&isLoopback(req))||!!(createHashValue&&equal(req.headers['x-create-key'],createHashValue))}):req.url==='/api/programme-listing'?await programmeListing(body):req.url===WEB_SOURCE_PATH?await webSourceSign(body):await directory(coverRoute?'COVER-POST':req.method,body,includeAway);
    return reply(res,result.status,result.data);
   }
   if(req.method==='GET'&&req.url==='/health')return reply(res,200,{ok:true,mediaServer:false});
 // Older cached pages require these historical wire values to recognise the coordinator.
   // Older cached clients require maxPeers in config before connecting.
   if(req.method==='GET'&&req.url==='/api/config'){const built=await renditionAssets;return reply(res,200,{testMode,screenVisionAvailable:false,...(safety?{report:1}:{}),...(safety?.hasOwner?{ownerPage:1}:{}),...(siteContact(options.contact)?{contact:options.contact}:{}),...(siteCompany(options.company)?{company:siteCompany(options.company)}:{}),...(pushRelay?{pushKey:pushRelay.publicKey}:{}),deliveryPolicy,audioDeliveryPolicy,...(mediaLadder?{mediaLadder:mediaLadder.config}:{}),...publicWebSource(webSource),...(holderLookup?{holderLookup:1}:{}),...(built?{renditionWorker:built.asset}:{}),signalPath:'/signal',viewerResume:true,persistentPages:1,roomSharing:1,roomAwayListing:1,directoryCover:1,memberHistory:1,roomChatVersion:1,chatRoomProfile:CHAT_ROOM_PROFILE,roomLifetimeHours:DAY_ROOM_HOURS,maxPeers:maxPeers??8,roomUndertakings:1,approvalEntry:1,membershipPages:1,...(options.commentaryGenerate?{commentary:{available:true,url:`http://${req.headers.host}/api/commentary`,requestPolicy:'unmetered',intervalMs:30000,maxRequests:240,...(options.commentaryEditor===true?{editor:1,richerFeed:1,reports:1,summaries:1}:{})}}:{})});}
   if(req.method==='POST'&&req.url==='/api/commentary'&&options.commentaryGenerate){
    const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>48000)return reply(res,413,{code:'COMMENTARY_SIZE'});chunks.push(chunk)}
    const body=Buffer.concat(chunks).toString('utf8');
    if(size>20000){
     let purpose;try{purpose=JSON.parse(body)?.purpose}catch{}
     if(purpose!=='report')return reply(res,413,{code:'COMMENTARY_SIZE'});
    }
    const endpoint=makeCommentaryHandler({store:aiStore,requestStore:options.commentaryRequestStore,generate:options.commentaryGenerate,origin:`http://${req.headers.host}`,roomKeyForId:id=>typeof id==='string'&&/^[A-Za-z0-9_-]{22}$/.test(id)?'ROOM#'+id:undefined});
    const result=await endpoint({rawPath:'/api/commentary',requestContext:{http:{method:'POST'}},headers:req.headers,body});res.writeHead(result.statusCode,{...security,...result.headers});res.end(result.body);return;
   }
   if(req.method==='POST'&&req.url==='/api/rooms'){
    const trustedTest=testMode&&isLoopback(req);if(!trustedTest&&(!createHashValue||!equal(req.headers['x-create-key'],createHashValue)))return reply(res,403,{error:'Host access key required'});
    expireRooms();if(rooms.size>=maxRooms)return reply(res,429,{error:'Please retry later'});
    let bytes=0;const chunks=[];for await(const chunk of req){bytes+=chunk.length;if(bytes>2048)return reply(res,413,{error:'Request too large'});chunks.push(chunk)}
    const body=JSON.parse(Buffer.concat(chunks).toString());if(!(exact(body,['sourceKey'])&&body.profile===undefined||exactV2(body,['sourceKey','profile'])&&[PROFILE_V2,CHAT_ROOM_PROFILE].includes(body.profile)||exactV2(body,['sourceKey','profile','roomLifetimeHours'])&&body.profile===CHAT_ROOM_PROFILE&&body.roomLifetimeHours===DAY_ROOM_HOURS)||!safeKey(body.sourceKey)||body.profile!==undefined&&!validSourceKeyV2(body.sourceKey))return reply(res,400,{error:'A valid source key is required'});expireRooms();if(rooms.size>=maxRooms)return reply(res,429,{error:'Please retry later'});
    const roomId=encode(16),hostToken=encode(32),viewerToken=encode(32),expiresAtMs=Date.now()+(body.roomLifetimeHours===DAY_ROOM_HOURS?ROOM_LIFETIME_MS:LEGACY_ROOM_LIFETIME_MS);
    rooms.set(roomId,{roomId,hostHash:hash(hostToken),viewerHash:hash(viewerToken),sourceKey:body.sourceKey,profile:body.profile,expiresAtMs,pendingUntil:Date.now()+pendingTtlMs,members:new Map(),membershipRevision:0,head:null,lastHeadSequence:-1,epochId:null});
    persist();return reply(res,201,{roomId,hostToken,viewerToken,sourceKey:body.sourceKey,expiresAtMs,...(body.profile?{profile:body.profile}:{})});
   }
   if(req.method==='GET'&&['/rooms/','/rooms/index.html','/room-search.js'].includes(req.url.split('?')[0])){
    const js=req.url.split('?')[0]==='/room-search.js';
    const body=await readFile(new URL(js?'./dist/room-search.js':'./rooms.html',import.meta.url));
    res.writeHead(200,{...security,'Content-Type':js?'text/javascript; charset=utf-8':'text/html; charset=utf-8'});res.end(body);return;
   }
   if(req.method==='GET'&&(req.url==='/'||req.url.startsWith('/?')||req.url==='/app.js')){
    const js=req.url==='/app.js';const body=await readFile(new URL(js?'./dist/app.js':'./index.html',import.meta.url));res.writeHead(200,{...security,'Content-Type':js?'text/javascript; charset=utf-8':'text/html; charset=utf-8'});res.end(body);return;
   }
   if(req.method==='GET'&&req.url.startsWith('/rendition/')){
    const built=await renditionAssets;if(!built||req.url!==built.asset.path)return reply(res,404,{error:'Not found'});
    res.writeHead(200,{...security,'Content-Type':built.asset.mime,'Cache-Control':'public, max-age=31536000, immutable','Content-Length':built.bytes.length});res.end(built.bytes);return;
   }
   if(req.method==='GET'&&Object.hasOwn(OCR_HTTP_ASSETS,req.url)){
    const asset=OCR_HTTP_ASSETS[req.url],body=await readFile(new URL('./dist'+req.url,import.meta.url));
    if(asset.bytes!==undefined&&body.length!==asset.bytes)throw Error('Screen-reading asset is incomplete');
    res.writeHead(200,{...security,'Content-Type':asset.mime,'Content-Length':body.length});res.end(body);return;
   }
   if(req.method==='GET'&&Object.hasOwn(ASR_HTTP_ASSETS,req.url)){
    const asset=ASR_HTTP_ASSETS[req.url],body=await readFile(new URL('./dist'+req.url,import.meta.url));
    if(asset.bytes!==undefined&&body.length!==asset.bytes)throw Error('Transcription asset is incomplete');
    res.writeHead(200,{...security,'Content-Type':asset.mime,'Content-Length':body.length});res.end(body);return;
   }
   if(req.method==='GET'&&Object.hasOwn(PAGE_ASSETS,req.url)){
    const asset=PAGE_ASSETS[req.url],body=await readFile(new URL('./dist'+req.url,import.meta.url));
    if(body.length!==asset.bytes)throw Error('Page asset is incomplete');
    // Safari asks for small byte ranges, including a two-byte capability check.
    // This path only serves fixed, build-pinned sample assets.
    if(asset.mime==='video/mp4'){
     const headers={...security,'Content-Type':asset.mime,'Accept-Ranges':'bytes'};
     const range=req.headers.range;
     if(!range){res.writeHead(200,{...headers,'Content-Length':body.length});res.end(body);return;}
     const m=/^bytes=(\d*)-(\d*)$/.exec(range);
     const start=m?.[1]?Number(m[1]):Math.max(0,body.length-Number(m?.[2]));
     const end=m?.[1]&&m[2]?Math.min(body.length-1,Number(m[2])):body.length-1;
     if(!m||!Number.isSafeInteger(start)||start>end){
      res.writeHead(416,{...headers,'Content-Range':'bytes */'+body.length});res.end();return;
     }
     res.writeHead(206,{...headers,'Content-Range':'bytes '+start+'-'+end+'/'+body.length,'Content-Length':end-start+1});
     res.end(body.subarray(start,end+1));return;
    }
    res.writeHead(200,{...security,'Content-Type':asset.mime,'Content-Length':body.length});res.end(body);return;
   }
   return reply(res,404,{error:'Not found'});
  }catch{return reply(res,400,{error:'Request rejected'})}
 });
 const wss=new WebSocketServer({noServer:true,maxPayload:192*1024,perMessageDeflate:false});
 server.on('upgrade',(req,socket,head)=>{if(req.url!=='/signal'||!allowed(req)){socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');socket.destroy();return}const ip=req.socket.remoteAddress||'unknown';if(pendingSockets>=maxPendingSockets||(pendingByIp.get(ip)||0)>=maxPendingPerIp){socket.write('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n');socket.destroy();return}pendingSockets++;pendingByIp.set(ip,(pendingByIp.get(ip)||0)+1);let reserved=true;const release=()=>{if(!reserved)return;reserved=false;pendingSockets--;const n=(pendingByIp.get(ip)||1)-1;if(n)pendingByIp.set(ip,n);else pendingByIp.delete(ip)};socket.once('close',release);try{wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws,req,release))}catch{release();socket.destroy()}});
 wss.on('connection',(ws,req,release)=>{
  let member=null,room=null,count=0,controlBytes=0,windowAt=Date.now();
  const authDeadline=setTimeout(()=>ws.terminate(),10000);
  ws.on('error',()=>{});
  ws.on('pong',()=>{if(member)member.awaitingPong=false;});
  ws.on('message',async(raw,binary)=>{
   try{
    if(storageFailed)throw Error('Local room storage unavailable');
    if(binary)throw Error('Binary control is prohibited');
    if(Date.now()-windowAt>1000){windowAt=Date.now();count=0;controlBytes=0}controlBytes+=raw.length;if(++count>100||controlBytes>128*1024)throw Error('Rate limit');
    const m=JSON.parse(raw.toString());
    if(!member){
     if(!(exact(m,['type','roomId','token','sourceKey','forwarding','viewerSessionKey','roomChatVersion','resume','membershipPages'])&&m.profile===undefined||joinV2(m,['type','roomId','token','sourceKey','forwarding','profile'],['viewerSessionKey','roomChatVersion','resume','membershipPages']))||(m.membershipPages!==undefined&&m.membershipPages!==1)||(m.resume!==undefined&&typeof m.resume!=='boolean')||(m.roomChatVersion!==undefined&&m.roomChatVersion!==1)||(m.profile===CHAT_ROOM_PROFILE&&m.roomChatVersion!==1)||(m.viewerSessionKey!==undefined&&!safeKey(m.viewerSessionKey))||m.type!=='auth'||m.profile===PROFILE_V2&&typeof m.forwarding!=='boolean'||typeof m.roomId!=='string'||!safeKey(m.sourceKey))throw Error('Invalid join');
     if(await directory.closed(m.roomId))throw new RoomClosedError();
     if(member||ws.readyState!==WebSocket.OPEN)return;
     expireRooms();room=rooms.get(m.roomId);
     if(!room||room.expiresAtMs<=Date.now()||m.sourceKey!==room.sourceKey||m.profile!==room.profile){
      const ended=expiredRoomLinks.get(m.roomId);
      if(ended?.sourceKey===m.sourceKey&&ended.profile===m.profile&&invitationAccess(ended,m.token)){
       throw new RoomExpiredError();
      }
      if(m.profile===CHAT_ROOM_PROFILE)throw new RoomUnavailableError('This room is unavailable.');
      throw Error('Invitation unavailable');
     }
     const sessionHash=m.viewerSessionKey?hash(m.viewerSessionKey).toString('hex'):undefined;
     const isHost=equal(m.token,room.hostHash);
     const grant=isHost?undefined:viewerAdmission(room,m.token,sessionHash,m.resume);
     const role=isHost?'host':grant?'viewer':undefined;
     const claim=grant==='invitation'?plannedClaim(room,m.token,sessionHash,Date.now()):undefined;
     const claimOp=claim?.operation(pageStore.get(claim.key));
     if(!role&&room.pageEpoch)throw new RoomLinkUnavailableError();
     if(sessionHash&&role!=='viewer')throw Error('Join unavailable');const previous=sessionHash?[...room.members.values()].find(p=>p.role==='viewer'&&p.sessionHash===sessionHash):undefined;if(!role){if(room.profile===CHAT_ROOM_PROFILE)throw new RoomUnavailableError('This room is unavailable.');throw Error('Join unavailable')}if(role==='host'&&[...room.members.values()].some(p=>p.role==='host')){if(room.profile===CHAT_ROOM_PROFILE)throw new OwnerActiveError('Your room is open in another tab. Close that tab and try again.');throw Error('Join unavailable')}if(maxPeers!==undefined?room.members.size-(previous?1:0)>=maxPeers:role==='viewer'&&roomFullForViewer(room,previous?1:0))throw new RoomCapacityError();
     if(claimOp&&!pageStore.transact([claimOp]))throw Error('The guest list has changed. Try again.');
     if(previous){room.members.delete(previous.id);room.membershipRevision++;for(const p of room.members.values())send(p.ws,{type:'peer-left',id:previous.id,revision:room.membershipRevision});previous.ws.close(1000,'Viewer replaced');}
     member={id:encode(12),role,forwarding:role==='host'||m.forwarding===true,...(m.roomChatVersion===1?{roomChatVersion:1}:{}),ws,membershipPages:m.membershipPages,...(sessionHash?{sessionHash}:{})};
     if(role==='host'){
      room.pendingUntil=null;room.started=true;
      if(room.profile===CHAT_ROOM_PROFILE)room.lastHostId=member.id;
      persist();
     }else{
      member.viewerTokenHash=hash(m.token).toString('hex');
      if(grant==='device')bindDevice(room,m.token,sessionHash,Date.now());
      if(grant==='device'||grant==='invitation'&&useInvitation(room,m.token,sessionHash)){
       if(room.pageEpoch){
        try{pageStore.setDirectory(room.roomId,{roomId:room.roomId,sourceKey:room.sourceKey,...directoryState(room)});}
        catch(error){storageFailed=true;throw error;}
       }else persist();
      }
      if(grant==='request'&&sessionHash&&!room.pageEpoch){
       rememberRequestSession(room,sessionHash,m.token);
       persist();
      }
     }
     release();
     room.members.set(member.id,member);
     const revision=++room.membershipRevision;
     clearTimeout(authDeadline);
     const turn=options.turnProvider?await Promise.resolve().then(()=>options.turnProvider(`${room.roomId}:${member.id}`)).catch(()=>null):null;
     if(rooms.get(room.roomId)!==room||room.members.get(member.id)!==member||room.expiresAtMs<=Date.now()||ws.readyState!==WebSocket.OPEN)return;
     const peers=[...room.members.values()].filter(p=>p!==member&&p.ws.readyState===WebSocket.OPEN).map(peerSummary);
     const welcome={type:'welcome',roomId:room.roomId,selfId:member.id,role,sourceKey:room.sourceKey,expiresAtMs:room.expiresAtMs,peers,iceServers:[...iceServers,...(turn?.iceServers||[])],...(options.turnProvider?{iceRefresh:true,iceStaticCount:iceServers.length}:{}),...(turn?{iceExpiresAtMs:turn.expiresAtMs}:{}),head:room.head,revision:room.membershipRevision,...(room.profile?{profile:room.profile}:{}),...roomTitleMetadata(room)};
     for(const frame of welcomeFrames(welcome,{iceServers,paged:member.membershipPages===1}))send(ws,frame);
     for(const p of room.members.values())if(p!==member)send(p.ws,{type:'peer-joined',peer:peerSummary(member),revision});
     return;
    }
    if(room.expiresAtMs<=Date.now()||room.members.get(member.id)!==member)throw Error('Room expired or member replaced');
    if(room.profile===CHAT_ROOM_PROFILE&&member.role==='host'&&roomSharingMessage(m)){
     if(reportRoomSharing(room,member.id,m))persist();
     send(ws,{type:'room-sharing',state:room.sharing.state,sequence:room.sharing.sequence});
     return;
    }
    if(m.type==='media-ladder-request'){let response;try{response=mediaLadder?await mediaLadder.receive(m,{roomId:room.roomId,peerId:member.id,sourceKey:m.sourceKey}):{type:'media-ladder-result',requestId:m.requestId,error:'Smaller video unavailable'}}catch{response={type:'media-ladder-result',requestId:m.requestId,error:'Smaller video unavailable'}}if(rooms.get(room.roomId)===room&&room.members.get(member.id)===member&&room.expiresAtMs>Date.now())send(ws,response);return;}
    if(options.turnProvider&&m.type==='ice-config-request'&&exactV2(m,['type'])){
     const at=Date.now();if(member.turnRequestedAt!==undefined&&at-member.turnRequestedAt<30000)return;member.turnRequestedAt=at;
     const turn=await Promise.resolve().then(()=>options.turnProvider(`${room.roomId}:${member.id}`)).catch(()=>null);if(rooms.get(room.roomId)===room&&room.members.get(member.id)===member&&room.expiresAtMs>Date.now()&&ws.readyState===WebSocket.OPEN)send(ws,{type:'ice-config',iceServers:turn?.iceServers||[],...(turn?{expiresAtMs:turn.expiresAtMs}:{})});return;
    }
    if(holderLookup&&room.profile===CHAT_ROOM_PROFILE&&m.type==='holder-inventory'){
     if(holderInventoryValid(m)&&replaceHolderInventory(member,m.hashes,Date.now())&&options.holderDirectory){
      member.holderHookHasOffers=m.hashes.length>0;delete member.holderHashes;
      const at=member.holderHookAt=Math.max(Date.now(),(member.holderHookAt??0)+1);
      try{await options.holderDirectory.replace({roomId:room.roomId,memberId:member.id,hashes:m.hashes,now:at})}catch{}
     }return;
    }
    if(holderLookup&&room.profile===CHAT_ROOM_PROFILE&&m.type==='holder-lookup'){
     if(holderLookupValid(m)){
      let peers=[];if(holderLookupAllowed(member,Date.now())){
       if(options.holderDirectory){try{const found=await options.holderDirectory.lookup({roomId:room.roomId,memberId:member.id,hash:m.hash,now:Date.now()});if(Array.isArray(found))peers=found.filter(id=>{const p=room.members.get(id);return id!==member.id&&p&&p.ws.readyState===WebSocket.OPEN&&(p.role==='host'||p.forwarding)&&p.holderExpiresAt>Date.now()}).slice(0,64)}catch{}}
       else peers=findHolders([...room.members.values()].filter(p=>p.ws.readyState===WebSocket.OPEN),member.id,m.hash,Date.now()).slice(0,64);
      }
      if(rooms.get(room.roomId)===room&&room.members.get(member.id)===member&&room.expiresAtMs>Date.now()&&ws.readyState===WebSocket.OPEN&&ws.bufferedAmount<512*1024)ws.send(JSON.stringify({type:'holder-result',hash:m.hash,peers}));
     }return;
    }
    if(m.type==='member-bind'&&exactV2(m,['type','key'])&&room.profile===CHAT_ROOM_PROFILE){
     if(!registerMemberBinding(room,member,m.key,Date.now()))return;persist();member.memberBindingSubscribed=true;
     const snapshot=memberBindingSnapshot(room);for(const peer of room.members.values())if(peer.memberBindingSubscribed)for(const frame of bindingFrames(snapshot,peer.membershipPages===1))send(peer.ws,frame);return;
    }
    if(m.type==='member-bindings-sync'&&exactV2(m,['type'])&&room.profile===CHAT_ROOM_PROFILE){const time=Date.now();if(member.memberBindingSyncAt!==undefined&&time-member.memberBindingSyncAt<1000)return;member.memberBindingSyncAt=time;member.memberBindingSubscribed=true;for(const frame of bindingFrames(memberBindingSnapshot(room),member.membershipPages===1))send(ws,frame);return;}
    const legacyResponse=legacyPublisherResponse(m,room,member,Date.now());
    if(legacyResponse!==undefined){
     if(legacyResponse)send(ws,legacyResponse);
     return;
    }
    if(m.type==='signal'){
     if(!(room.profile===PROFILE_V2?exactV2(m,['type','to','data']):exact(m,['type','to','data']))||typeof m.to!=='string'||!(room.profile===PROFILE_V2?validSignalV2(m.data):validSignal(m.data)))throw Error('Invalid signal');
     const target=room.members.get(m.to);if(target&&target!==member)send(target.ws,{type:'signal',from:member.id,data:m.data});return;
    }
    if(m.type==='head'&&member.role==='host'){if(room.profile===CHAT_ROOM_PROFILE)throw Error('Head prohibited');
     if(!exact(m,['type','head']))throw Error('Invalid head');const head=room.profile===PROFILE_V2?validateHeadV2(m.head,room.roomId,room.sourceKey):validateHead(m.head,room.roomId);if(room.profile===PROFILE_V2){if(!shouldAcceptHeadV2(head,room.head))return;validateHeadTransitionV2(head,room.head);validateWelcomeCapacityV2(head,room.roomId,room.sourceKey,room.expiresAtMs,iceServers);}
     else if(head.sequence<=room.lastHeadSequence||room.epochId&&room.epochId!==head.epochId)throw Error('Stale live metadata');
     room.head=head;room.epochId=head.epochId;room.lastHeadSequence=head.sequence;
     for(const p of room.members.values())if(p!==member)send(p.ws,{type:'head',head});return;
    }
    if(m.type==='ping'){
     if(exact(m,['type'])){send(ws,{type:'pong'});return;}
     if(member.membershipPages===1&&exactV2(m,['type','membershipSync'])&&m.membershipSync===1){
      const peers=[...room.members.values()].filter(p=>p!==member&&p.ws.readyState===WebSocket.OPEN).map(peerSummary);
      for(const frame of membershipRefreshFrames(member.id,room.membershipRevision,peers,roomTitleMetadata(room)))send(ws,frame);
      return;
     }
    }
    throw Error('Operation denied');
   }catch(error){send(ws,error instanceof RoomLinkUnavailableError||error.code==='invitation-gone'||error instanceof RoomSharingUnavailableError||error instanceof RoomExpiredError||error instanceof RoomClosedError||error instanceof InvitationUsedError?{type:'error',message:error.message,code:error.code}:error instanceof RoomCapacityError||error instanceof RoomUnavailableError||error instanceof OwnerActiveError?{type:'error',message:error.message,code:error instanceof RoomCapacityError?'room-full':error instanceof OwnerActiveError?'owner-active':'room-unavailable'}:{type:'error',message:'Control request rejected'});ws.close(1008,'Request rejected')}
  });
  ws.on('close',()=>{release();clearTimeout(authDeadline);if(member&&room&&rooms.get(room.roomId)===room&&room.members.get(member.id)===member){room.members.delete(member.id);room.membershipRevision++;for(const p of room.members.values())send(p.ws,{type:'peer-left',id:member.id,revision:room.membershipRevision});if(room.started&&room.members.size===0&&room.profile!==CHAT_ROOM_PROFILE){rooms.delete(room.roomId);try{persist()}catch{}}}});
 });
 const sweep=setInterval(()=>{
  try{expireRooms();pageStore.pruneExpired()}catch{}
  for(const room of rooms.values())for(const member of room.members.values()){
   if(member.ws.readyState!==WebSocket.OPEN)continue;
   if(member.awaitingPong){member.ws.terminate();continue;}
   member.awaitingPong=true;
   member.ws.ping();
  }
 },15000);sweep.unref();
 server.on('close',()=>{clearInterval(sweep);for(const ws of wss.clients)ws.terminate();wss.close()});
 return {server,close:async()=>{const closed=[...wss.clients].map(ws=>new Promise(resolve=>{if(ws.readyState===WebSocket.CLOSED)return resolve();ws.once('close',resolve);ws.terminate()}));await Promise.all(closed);await new Promise(resolve=>server.close(resolve));if(storageFailed)throw Error('Local room storage unavailable')},rooms};
}
// OpenAI requires durable grant accounting. DeepSeek is prepaid and can run
// locally without a DynamoDB table; its room authority remains the local server.
export async function localAiOptions(env=process.env,{makeRouter=createAiProviderRouter,makeStore}={}){
 const {TABLE_NAME,OPENAI_API_KEY,DEEPSEEK_API_KEY,EDITOR_STANDARD}=env;
 const grant=openaiGrantFromEnv(env);let store;
 if(TABLE_NAME){
  if(makeStore)store=await makeStore(TABLE_NAME);
  else {const aws=await import('@aws-sdk/client-dynamodb');store=makeStateStore({db:new aws.DynamoDBClient({maxAttempts:1}),table:TABLE_NAME,...aws});}
 }
 const text=DEEPSEEK_API_KEY||(store&&OPENAI_API_KEY&&grant);
 if(!text)return {};
 return {commentaryEditor:!!DEEPSEEK_API_KEY,...(store?{commentaryRequestStore:store}:{}),commentaryGenerate:makeRouter({store,openaiApiKey:store?OPENAI_API_KEY:undefined,deepseekApiKey:DEEPSEEK_API_KEY,grant,standard:EDITOR_STANDARD==='strict'?'strict':'gist'})};
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const port=Number(process.env.PORT||4180),bind=process.env.BIND||'127.0.0.1';
 const options=await localAiOptions();
 const control=createControlServer(options);control.server.listen(port,bind,()=>console.log(`Same End pilot ready on port ${port}`));
 for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>control.close().then(()=>process.exit(0),error=>{console.error(error.message);process.exit(1)}));
}


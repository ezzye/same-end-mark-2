import {WIKIMEDIA_PICTURE_CSP} from './background-card.mjs';
import {createAiProviderRouter,openaiGrantFromEnv} from './infra/ai-provider-router.mjs';
import {makeStateStore} from './infra/state-store.mjs';
import {makeProgrammeListingHandler} from './infra/programme-listing.mjs';
import {createMediaLadderService} from './infra/media-ladder-service.mjs';
import {DAY_ROOM_HOURS, LEGACY_ROOM_LIFETIME_MS, ROOM_LIFETIME_MS} from './room-lifetime.mjs';
import {holderInventoryValid,holderLookupValid,replaceHolderInventory,holderLookupAllowed,findHolders} from './infra/holder-directory.mjs';
import {localRoomSnapshot} from './infra/local-room-snapshot.mjs';
import {makeRoomDirectory,approvedViewer,admittedViewerSession,rememberViewerSession,RoomCapacityError} from './infra/room-directory.mjs';
import {applyPublisherRecord,publisherSnapshot,PublisherStaleDecision} from './infra/publisher-registry.mjs';
import {registerMemberBinding,memberBindingSnapshot} from './infra/member-bindings.mjs';
import {commitPublisherPost,commitPublisherCaption,commitPublisherRendition,commitPublisherAudio,commitPublisherStill,readPublisherPostIndex,publisherPostSnapshotFor} from './infra/publisher-post-index.mjs';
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
import {randomBytes,createHash,timingSafeEqual} from 'node:crypto';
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
 const maxRooms=options.maxRooms??Infinity, maxPeers=options.maxPeers??8;
 const snapshot=localRoomSnapshot(options.stateFile??process.env.PILOT_STATE_FILE,createSecret,maxRooms);
 for(const room of snapshot?.load()??[])rooms.set(room.roomId,room);
 let storageFailed=false;const persist=()=>{if(storageFailed)throw Error('Local room storage unavailable');try{snapshot?.save(rooms)}catch(error){storageFailed=true;throw error}};
 const pendingTtlMs=options.pendingTtlMs??120000;
 const maxPendingSockets=options.maxPendingSockets??64, maxPendingPerIp=options.maxPendingPerIp??16;
 let pendingSockets=0; const pendingByIp=new Map();
 const iceServers=options.iceServers??JSON.parse(process.env.PILOT_ICE_SERVERS||'[{"urls":"stun:stun.l.google.com:19302"}]');
 const allowedOrigins=new Set(options.allowedOrigins??(process.env.PILOT_ALLOWED_ORIGINS||'').split(',').filter(Boolean));
 const security={ 'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cache-Control':'no-store','Permissions-Policy':'camera=(), microphone=(), display-capture=(self)','Content-Security-Policy':`default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; connect-src 'self' ws: wss: ${WIKIMEDIA_PICTURE_CSP}; img-src 'self' data: blob: ${WIKIMEDIA_PICTURE_CSP}; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`};
 if(mediaLadder)security['Content-Security-Policy']=security['Content-Security-Policy'].replace("connect-src 'self' ws: wss:","connect-src 'self' ws: wss: "+mediaLadder.config.storageOrigin);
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
   if(room.started&&room.expiresAtMs<=now&&(room.directJoinHash||room.listedJoinHash)){
    expiredRoomLinks.set(id,{started:true,expiresAtMs:room.expiresAtMs,directJoinHash:room.directJoinHash,listedJoinHash:room.listedJoinHash});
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
 const aiRoomRecord=k=>{const r=rooms.get(k.slice(5));if(!r)return null;const data={roomId:r.roomId,sourceKey:r.sourceKey,profile:r.profile,hostHash:r.hostHash.toString('hex'),expiresAtMs:r.expiresAtMs,started:!r.pendingUntil,publisherRegistry:r.publisherRegistry,members:Object.fromEntries([...r.members].sort(([a],[b])=>a.localeCompare(b)).map(([id,m])=>[id,{id:m.id,role:m.role,ready:m.ws.readyState===WebSocket.OPEN,...(m.sessionHash?{sessionHash:m.sessionHash}:{})}]))};return {version:parseInt(hash(JSON.stringify(data)).toString('hex').slice(0,12),16),data}};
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
 const directory=makeRoomDirectory({maxPeers,directSecret:createSecret||encode(32),hostAuthorised:(r,t)=>equal(t,r.hostHash),viewerAuthorised:(r,t)=>equal(t,r.viewerHash),list:async()=>{expireRooms();return [...rooms.values()]},read:async id=>{expireRooms();return rooms.get(id)??expiredRoomLinks.get(id);},mutate:async(id,fn)=>{expireRooms();const room=rooms.get(id);if(!room)throw Error('Room unavailable');fn(room);persist();}});
 const server=http.createServer(async(req,res)=>{
  try{
   if(storageFailed)return reply(res,503,{error:'Local room storage unavailable'});
   if(!allowed(req))return reply(res,403,{error:'Origin denied'});
   if((req.url==='/api/directory'&&['GET','POST'].includes(req.method))||(req.url==='/api/programme-listing'&&req.method==='POST')){let body={};if(req.method==='POST'){let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>2048)return reply(res,413,{error:'Request too large'});chunks.push(chunk)}try{body=JSON.parse(Buffer.concat(chunks).toString())}catch{return reply(res,400,{error:'Invalid request'})}}const result=req.url==='/api/programme-listing'?await programmeListing(body):await directory(req.method,body);return reply(res,result.status,result.data);}
   if(req.method==='GET'&&req.url==='/health')return reply(res,200,{ok:true,mediaServer:false});
 // Older cached pages require these historical wire values to recognise the coordinator.
   if(req.method==='GET'&&req.url==='/api/config'){const built=await renditionAssets;return reply(res,200,{testMode,screenVisionAvailable:false,deliveryPolicy,audioDeliveryPolicy,...(mediaLadder?{mediaLadder:mediaLadder.config}:{}),...(holderLookup?{holderLookup:1}:{}),...(built?{renditionWorker:built.asset}:{}),signalPath:'/signal',viewerResume:true,publisherAuthority:1,memberHistory:1,publisherPostIndex:1,publisherPostPerSource:32,publisherCaptionIndex:1,publisherRenditionIndex:1,publisherLadderIndex:2,publisherAudioIndex:1,publisherStillIndex:1,roomChatVersion:1,chatRoomProfile:CHAT_ROOM_PROFILE,roomLifetimeHours:DAY_ROOM_HOURS,maxPeers,...(options.commentaryGenerate?{commentary:{available:true,url:`http://${req.headers.host}/api/commentary`,requestPolicy:'unmetered',intervalMs:30000,maxRequests:240,...(options.commentaryEditor===true?{editor:1,richerFeed:1}:{})}}:{})});}
   if(req.method==='POST'&&req.url==='/api/commentary'&&options.commentaryGenerate){
    const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>20000)return reply(res,413,{code:'COMMENTARY_SIZE'});chunks.push(chunk)}
    const endpoint=makeCommentaryHandler({store:aiStore,requestStore:options.commentaryRequestStore,generate:options.commentaryGenerate,origin:`http://${req.headers.host}`,roomKeyForId:id=>typeof id==='string'&&/^[A-Za-z0-9_-]{22}$/.test(id)?'ROOM#'+id:undefined});
    const result=await endpoint({rawPath:'/api/commentary',requestContext:{http:{method:'POST'}},headers:req.headers,body:Buffer.concat(chunks).toString('utf8')});res.writeHead(result.statusCode,{...security,...result.headers});res.end(result.body);return;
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
  ws.on('message',async(raw,binary)=>{
   try{
    if(storageFailed)throw Error('Local room storage unavailable');
    if(binary)throw Error('Binary control is prohibited');
    if(Date.now()-windowAt>1000){windowAt=Date.now();count=0;controlBytes=0}controlBytes+=raw.length;if(++count>100||controlBytes>128*1024)throw Error('Rate limit');
    const m=JSON.parse(raw.toString());
    if(!member){
     if(!(exact(m,['type','roomId','token','sourceKey','forwarding','viewerSessionKey','roomChatVersion'])&&m.profile===undefined||joinV2(m,['type','roomId','token','sourceKey','forwarding','profile'],['viewerSessionKey','roomChatVersion']))||(m.roomChatVersion!==undefined&&m.roomChatVersion!==1)||(m.profile===CHAT_ROOM_PROFILE&&m.roomChatVersion!==1)||(m.viewerSessionKey!==undefined&&!safeKey(m.viewerSessionKey))||m.type!=='auth'||m.profile===PROFILE_V2&&typeof m.forwarding!=='boolean'||typeof m.roomId!=='string'||!safeKey(m.sourceKey))throw Error('Invalid join');
     expireRooms();room=rooms.get(m.roomId);if(!room||room.expiresAtMs<=Date.now()||m.sourceKey!==room.sourceKey||m.profile!==room.profile){if(m.profile===CHAT_ROOM_PROFILE)throw new RoomUnavailableError('This room is unavailable.');throw Error('Invitation unavailable')}
     const sessionHash=m.viewerSessionKey?hash(m.viewerSessionKey).toString('hex'):undefined;
     const role=equal(m.token,room.hostHash)?'host':(equal(m.token,room.viewerHash)||approvedViewer(room,m.token)||admittedViewerSession(room,sessionHash,m.token))?'viewer':null;
     if(sessionHash&&role!=='viewer')throw Error('Join unavailable');const previous=sessionHash?[...room.members.values()].find(p=>p.role==='viewer'&&p.sessionHash===sessionHash):undefined;if(!role){if(room.profile===CHAT_ROOM_PROFILE)throw new RoomUnavailableError('This room is unavailable.');throw Error('Join unavailable')}if(role==='host'&&[...room.members.values()].some(p=>p.role==='host')){if(room.profile===CHAT_ROOM_PROFILE)throw new OwnerActiveError('Your room is open in another tab. Close that tab and try again.');throw Error('Join unavailable')}if(room.members.size-(previous?1:0)>=maxPeers)throw new RoomCapacityError();if(previous){room.members.delete(previous.id);room.membershipRevision++;for(const p of room.members.values())send(p.ws,{type:'peer-left',id:previous.id,revision:room.membershipRevision});previous.ws.close(1000,'Viewer replaced');}
     if(role==='host'){room.pendingUntil=null;room.started=true;}else rememberViewerSession(room,sessionHash,m.token);persist();release();member={id:encode(12),role,forwarding:role==='host'||m.forwarding===true,...(m.roomChatVersion===1?{roomChatVersion:1}:{}),ws,...(sessionHash?{sessionHash}:{})};
     room.members.set(member.id,member);room.membershipRevision++;clearTimeout(authDeadline);
     const turn=options.turnProvider?await Promise.resolve().then(()=>options.turnProvider(`${room.roomId}:${member.id}`)).catch(()=>null):null;if(rooms.get(room.roomId)!==room||room.members.get(member.id)!==member||room.expiresAtMs<=Date.now()||ws.readyState!==WebSocket.OPEN)return;const peers=[...room.members.values()].filter(p=>p!==member).map(({id,role,forwarding,roomChatVersion})=>({id,role,forwarding,...(roomChatVersion===1?{roomChatVersion:1}:{})}));
     const welcome={type:'welcome',roomId:room.roomId,selfId:member.id,role,sourceKey:room.sourceKey,expiresAtMs:room.expiresAtMs,peers,iceServers:[...iceServers,...(turn?.iceServers||[])],...(options.turnProvider?{iceRefresh:true,iceStaticCount:iceServers.length}:{}),...(turn?{iceExpiresAtMs:turn.expiresAtMs}:{}),head:room.head,revision:room.membershipRevision,...(room.profile?{profile:room.profile}:{})};if(Buffer.byteLength(JSON.stringify(welcome))>30*1024&&turn){welcome.iceServers=iceServers;delete welcome.iceExpiresAtMs;}send(ws,welcome);
     for(const p of room.members.values())if(p!==member)send(p.ws,{type:'peer-joined',peer:{id:member.id,role,forwarding:member.forwarding,...(member.roomChatVersion===1?{roomChatVersion:1}:{})},revision:room.membershipRevision});
     return;
    }
    if(room.expiresAtMs<=Date.now()||room.members.get(member.id)!==member)throw Error('Room expired or member replaced');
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
       if(options.holderDirectory){try{const found=await options.holderDirectory.lookup({roomId:room.roomId,memberId:member.id,hash:m.hash,now:Date.now()});if(Array.isArray(found))peers=found.filter(id=>{const p=room.members.get(id);return id!==member.id&&p&&p.ws.readyState===WebSocket.OPEN&&(p.role==='host'||p.forwarding)&&p.holderExpiresAt>Date.now()}).slice(0,maxPeers)}catch{}}
       else peers=findHolders([...room.members.values()].filter(p=>p.ws.readyState===WebSocket.OPEN),member.id,m.hash,Date.now());
      }
      if(rooms.get(room.roomId)===room&&room.members.get(member.id)===member&&room.expiresAtMs>Date.now()&&ws.readyState===WebSocket.OPEN&&ws.bufferedAmount<512*1024)ws.send(JSON.stringify({type:'holder-result',hash:m.hash,peers}));
     }return;
    }
    if(m.type==='member-bind'&&exactV2(m,['type','key'])&&room.profile===CHAT_ROOM_PROFILE){
     if(!registerMemberBinding(room,member,m.key,Date.now()))return;persist();member.memberBindingSubscribed=true;
     const snapshot=memberBindingSnapshot(room);for(const peer of room.members.values())if(peer.memberBindingSubscribed)send(peer.ws,snapshot);return;
    }
    if(m.type==='member-bindings-sync'&&exactV2(m,['type'])&&room.profile===CHAT_ROOM_PROFILE){const time=Date.now();if(member.memberBindingSyncAt!==undefined&&time-member.memberBindingSyncAt<1000)return;member.memberBindingSyncAt=time;member.memberBindingSubscribed=true;send(ws,memberBindingSnapshot(room));return;}
    if(m.type==='publisher-sync'&&(exactV2(m,['type'])||exactV2(m,['type','nonce'])&&safeKey(m.nonce))){
     const now=Date.now();if(member.publisherSyncAt!==undefined&&now-member.publisherSyncAt<1000)throw Error('Sync rate');member.publisherSyncAt=now;member.publisherSubscribed=true;send(ws,{...publisherSnapshot(room,now),...(m.nonce?{syncNonce:m.nonce}:{})});return;
    }
    if(m.type==='publisher-post-sync'&&(exactV2(m,['type','nonce'])||exactV2(m,['type','nonce','maxPerSource'])&&m.maxPerSource===32||exactV2(m,['type','nonce','maxPerSource','includeCaptions'])&&m.maxPerSource===32&&m.includeCaptions===1||exactV2(m,['type','nonce','maxPerSource','includeRenditions'])&&m.maxPerSource===32&&m.includeRenditions===1||exactV2(m,['type','nonce','maxPerSource','includeRenditions'])&&m.maxPerSource===32&&['ladder-tiny/2','ladder-small/2','ladder-medium/2'].includes(m.includeRenditions)||exactV2(m,['type','nonce','maxPerSource','includeAudio'])&&m.maxPerSource===32&&m.includeAudio===1||exactV2(m,['type','nonce','maxPerSource','includeStills'])&&m.maxPerSource===32&&['primary','extra'].includes(m.includeStills))&&safeKey(m.nonce)){
     try{const now=Date.now();if(member.postSyncAt!==undefined&&now-member.postSyncAt<1000)throw Error('Sync rate');const snapshot=readPublisherPostIndex(room,member.id,now,m.includeCaptions===1,m.includeRenditions===1?true:m.includeRenditions,m.includeAudio===1,m.includeStills);persist();member.postSyncAt=now;member.postSubscribed=true;send(ws,{type:'publisher-post-snapshot',nonce:m.nonce,...publisherPostSnapshotFor(snapshot,m.maxPerSource)})}catch{send(ws,{type:'publisher-post-error',nonce:m.nonce})}return;
    }
    if((m.type==='publisher-caption-commit'||m.type==='publisher-rendition-commit'||m.type==='publisher-audio-commit'||m.type==='publisher-still-commit')&&exactV2(m,['type','nonce','proof'])&&safeKey(m.nonce)){
     try{const now=Date.now();if(member.postCommitAt!==undefined&&now-member.postCommitAt<1000)throw Error('Commit rate');member.postCommitAt=now;const result=(m.type==='publisher-still-commit'?commitPublisherStill:m.type==='publisher-audio-commit'?commitPublisherAudio:m.type==='publisher-rendition-commit'?commitPublisherRendition:commitPublisherCaption)(room,member.id,m.proof,now);persist();send(ws,{type:'publisher-post-committed',nonce:m.nonce,revision:result.revision});if(result.inserted)for(const p of room.members.values())if(p.postSubscribed)send(p.ws,{type:'publisher-post-changed'});}catch{send(ws,{type:'publisher-post-error',nonce:m.nonce})}return;
    }
    if(m.type==='publisher-post-commit'&&exactV2(m,['type','nonce','proof'])&&safeKey(m.nonce)){
     try{const now=Date.now();if(member.postCommitAt!==undefined&&now-member.postCommitAt<1000)throw Error('Commit rate');member.postCommitAt=now;const result=commitPublisherPost(room,member.id,m.proof,now);persist();send(ws,{type:'publisher-post-committed',nonce:m.nonce,revision:result.revision});if(result.inserted)for(const p of room.members.values())if(p.postSubscribed)send(p.ws,{type:'publisher-post-changed'});}catch{send(ws,{type:'publisher-post-error',nonce:m.nonce})}return;
    }
    if(m.type==='publisher-request'&&exactV2(m,['type','sourceKey'])){
     const now=Date.now();if(!member.sessionHash||member.role!=='viewer'||!validSourceKeyV2(m.sourceKey)||m.sourceKey===room.sourceKey||member.publisherRequestAt!==undefined&&now-member.publisherRequestAt<1000)throw Error('Invalid publisher request');member.publisherRequestAt=now;const host=[...room.members.values()].find(p=>p.role==='host'&&p.publisherSubscribed);if(host)send(host.ws,{type:'publisher-request',member:member.sessionHash,sourceKey:m.sourceKey,peerId:member.id});return;
    }
    if(m.type==='publisher-authority'&&exactV2(m,['type','record'])&&member.role==='host'){
     try{applyPublisherRecord(room,m.record,Date.now())}catch(error){if(!(error instanceof PublisherStaleDecision))throw error;send(ws,{type:'publisher-stale',snapshot:publisherSnapshot(room,Date.now())});return}persist();const snapshot=publisherSnapshot(room,Date.now());for(const peer of room.members.values())if(peer.publisherSubscribed)send(peer.ws,snapshot);return;
    }
    if(m.type==='signal'){
     if(!(room.profile===PROFILE_V2?exactV2(m,['type','to','data']):exact(m,['type','to','data']))||typeof m.to!=='string'||!(room.profile===PROFILE_V2?validSignalV2(m.data):validSignal(m.data)))throw Error('Invalid signal');
     const target=room.members.get(m.to);if(target&&target!==member)send(target.ws,{type:'signal',from:member.id,data:m.data});return;
    }
    if(m.type==='head'&&member.role==='host'){if(room.profile===CHAT_ROOM_PROFILE)throw Error('Head prohibited');
     if(!exact(m,['type','head']))throw Error('Invalid head');const head=room.profile===PROFILE_V2?validateHeadV2(m.head,room.roomId,room.sourceKey):validateHead(m.head,room.roomId);if(room.profile===PROFILE_V2){if(!shouldAcceptHeadV2(head,room.head))return;validateHeadTransitionV2(head,room.head);validateWelcomeCapacityV2(head,room.roomId,room.sourceKey,room.expiresAtMs,iceServers,maxPeers);}
     else if(head.sequence<=room.lastHeadSequence||room.epochId&&room.epochId!==head.epochId)throw Error('Stale live metadata');
     room.head=head;room.epochId=head.epochId;room.lastHeadSequence=head.sequence;
     for(const p of room.members.values())if(p!==member)send(p.ws,{type:'head',head});return;
    }
    if(m.type==='ping'&&exact(m,['type'])){send(ws,{type:'pong'});return}
    throw Error('Operation denied');
   }catch(error){send(ws,error instanceof RoomCapacityError||error instanceof RoomUnavailableError||error instanceof OwnerActiveError?{type:'error',message:error.message,code:error instanceof RoomCapacityError?'room-full':error instanceof OwnerActiveError?'owner-active':'room-unavailable'}:{type:'error',message:'Control request rejected'});ws.close(1008,'Request rejected')}
  });
  ws.on('close',()=>{release();clearTimeout(authDeadline);if(member&&room&&rooms.get(room.roomId)===room&&room.members.get(member.id)===member){room.members.delete(member.id);room.membershipRevision++;for(const p of room.members.values())send(p.ws,{type:'peer-left',id:member.id,revision:room.membershipRevision});if(room.started&&room.members.size===0&&room.profile!==CHAT_ROOM_PROFILE){rooms.delete(room.roomId);try{persist()}catch{}}}});
 });
 const sweep=setInterval(()=>{try{expireRooms()}catch{}},10000);sweep.unref();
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


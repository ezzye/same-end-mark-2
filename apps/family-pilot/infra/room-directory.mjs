// Report capacity and expiry only after authenticating the joining participant.
export class RoomExpiredError extends Error {
 static code='room-expired';
 constructor(){super('This room has ended.');this.code=RoomExpiredError.code;this.status=410;}
}

export class RoomClosedError extends Error {
 constructor(){super('This room has been closed by the site owner');this.code='room-unavailable';this.status=403;}
}

export class RoomCapacityError extends Error { constructor(){super('This room is full. Try again when someone leaves.');this.name='RoomCapacityError';} }

// The undertaking unlocks eight slots, public listing, and member links (ADR-127).
export const ROOM_SLOTS=Object.freeze({private:4,unlocked:8});
export const UNDERTAKING_NEEDED='Confirm that you own this content and can share it freely before listing this room or turning on links.';
export const roomUnlocked=room=>room?.undertakings?.ownContent===true;
export const roomSlots=room=>roomUnlocked(room)?ROOM_SLOTS.unlocked:ROOM_SLOTS.private;
/** True when one more follower device would not fit. One slot is always the owner's, present or away.
 * A connection that never finished joining stops counting after ten seconds. */
export function roomFullForViewer(room,replacing=0,at=Date.now()){
 const list=room.members instanceof Map?[...room.members.values()]:Object.values(room.members??{});
 const counted=list.filter(member=>member.role==='viewer'&&(member.ready!==false||member.joinedAt+10000>at));
 return counted.length-replacing>=roomSlots(room)-1;
}
/** What a member's browser is told about the room's level, beside its title. */
export const roomAccessMetadata=room=>({roomAccess:{unlocked:roomUnlocked(room),slots:roomSlots(room)}});
import {pushEndpoint} from './push-relay.mjs';
import {ECDH,createHash,createHmac,createPublicKey,randomBytes,verify as verifySignature} from 'node:crypto';
import {CHAT_ROOM_PROFILE} from '../room-profile.mjs';
import {standaloneRoomId} from '../room-storage-key.mjs';
import {sanitizeDirectoryCover,validCoverRevision} from './directory-cover.mjs';
import {RoomLinkUnavailableError,admissionToken,adoptInvitations,createInvitation,invitationAccess,personalInvitation,InvitationUsedError,viewerSessionHash} from './room-invitations.mjs';
import {deviceActions,deviceAccess,manageDevices} from './room-devices.mjs';
import {guestActions,makePlanInvitations,planGuestKey,readPlannedClaim} from './plan-invitations.mjs';
const digest=s=>createHash('sha256').update(s).digest('hex');
const text=(s,n)=>typeof s==='string'&&s.trim().length>0&&s.length<=n&&!/[\x00-\x1f\x7f]/.test(s);
// The directory carries the owner's public keys and room-bound proof. Browsers verify it before sealing
// requester identity to the advertised owner or using a saved follow (ADR-119).
const sealKey=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{87}$/.test(s);
const signature=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{86}$/.test(s);
const ED25519_SPKI=Buffer.from('302a300506032b6570032100','hex');
/** True when the person key signed these words. The coordinator checks what it publishes under a person's key. */
const signedBy=(person,proof,words)=>{
 try{return verifySignature(null,Buffer.from(words),createPublicKey({key:Buffer.concat([ED25519_SPKI,Buffer.from(person,'base64url')]),format:'der',type:'spki'}),Buffer.from(proof,'base64url'))}catch{return false}
};
const DAY_MS=86_400_000;
export const PLAN_LIMITS={perPerson:3,all:150,aheadMs:60*DAY_MS,keptMs:DAY_MS};
/** One follower's opaque name for an owner's rooms on one day. Only that owner and that follower can work it out (ADR-122). */
const followerHandle=s=>canonicalBytes(s,8);
const followerDay=at=>Math.floor(at/DAY_MS);
const followerPublication=(room,at)=>room.followers?.expiresAtMs>at?room.followers:undefined;
const offeredFollowerHandles=body=>[body.handle,...(Array.isArray(body.followerHandles)?body.followerHandles.slice(0,2):[])].filter(followerHandle);
const acceptedFollowerHandle=(publication,body)=>publication&&offeredFollowerHandles(body).find(handle=>publication.handles.includes(handle));
export const matchesFollowerRequest=(room,body,at)=>!!acceptedFollowerHandle(followerPublication(room,at),body);
const realSealingKey=key=>{
 if(!canonicalBytes(key,65))return false;
 try{return ECDH.convertKey(key,'prime256v1','base64url','base64url','uncompressed')===key}catch{return false}
};
export const FOLLOWER_LIMITS={handles:100,rooms:3,owners:16};
const REQUEST_LIMITS={pending:24,active:200,declined:24};
const ownerWords=(roomId,seal)=>`same-end-owner-v2\0${roomId}\0${seal}`;
const planId=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{16}$/.test(s);
// A plan for invited people only is signed as such, so nobody can put it on Home or take one off it (ADR-138).
export const planWords=plan=>JSON.stringify(plan.invited===true?['same-end-plan-v2',plan.id,plan.person,plan.host,plan.title,plan.atMs,'invited']
 :['same-end-plan-v1',plan.id,plan.person,plan.host,plan.title,plan.atMs]);
export const unplanWords=plan=>JSON.stringify(['same-end-unplan-v1',plan.id,plan.person]);
const planShape=plan=>!!plan&&typeof plan==='object'&&planId(plan.id)&&canonicalBytes(plan.person,32)&&text(plan.host,40)&&text(plan.title,80)&&
 plan.host===plan.host.trim()&&plan.title===plan.title.trim()&&!/https?:|www\.|:\/\//i.test(plan.title+' '+plan.host)&&Number.isSafeInteger(plan.atMs)&&signature(plan.proof)&&(plan.invited===undefined||plan.invited===true);
// A follower's notification address, sealed to the owner (ADR-123). It waits on the room only until the owner's browser collects it.
const sealedTell=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{60,1500}$/.test(s);
export const TELL_LIMITS={waiting:24,perRoom:150,waitingMs:5*60*1000};
const sealedProof=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{60,800}$/.test(s);
const canonicalBytes=(value,bytes)=>typeof value==='string'&&value.length===Math.ceil(bytes*4/3)&&
 Buffer.from(value,'base64url').toString('base64url')===value;
const members=r=>r.members instanceof Map?[...r.members.values()]:Object.values(r.members);
const ready=m=>m.ready!==false&&(m.ws===undefined||m.ws.readyState===1);
const unexpiredStarted=(room,now)=>room?.started&&room.expiresAtMs>now;
const hostPresent=room=>members(room).some(member=>member.role==='host'&&ready(member));
const active=(room,now)=>unexpiredStarted(room,now)&&hostPresent(room);
// A listing saved before the undertakings were asked for stays off Home until the owner gives them.
// A room is on the list only once its owner has given the undertaking (ADR-127, kept by ADR-128).
const publiclyListed=room=>room.listing?.listed===true&&roomUnlocked(room);
// A private room's card carries no picture from the programme.
const coverEligible=room=>standaloneRoomId(room.roomId)&&publiclyListed(room)&&roomUnlocked(room)&&room.directDisabled!==true;

function coverState(room){
 const cover=room.directoryCover;
 const enabled=coverEligible(room)&&cover?.enabled===true;
 return {enabled,generation:cover?.generation??0,...(enabled&&cover.revision?{coverRevision:cover.revision}:{})};
}

function setCoverEnabled(room,enabled){
 if((room.directoryCover?.enabled===true)===enabled)return;
 // Treat this as an opaque consent generation. A local coordinator restart
 // drops its covers and cannot re-use a previous host's in-flight generation.
 room.directoryCover={enabled,generation:randomBytes(6).readUIntBE(0,6)+1};
}

/** Expose the saved title to authenticated room members only. */
export function roomTitleMetadata(room){
 if(room.profile!==CHAT_ROOM_PROFILE)return {};
 const title=room.roomTitle??(room.listing?.listed===true?{name:room.listing.title,revision:0}:undefined);
 // The room's level travels with its title: members hide sharing and downloads in a private room (ADR-127).
 return {...(title?{roomTitle:title}:{}),...roomAccessMetadata(room)};
}

function setRoomTitle(room,name){
 if(room.roomTitle?.name!==name)room.roomTitle={name,revision:(room.roomTitle?.revision??0)+1};
}

function publicCoverRevision(room,at){
 if(!unexpiredStarted(room,at))return;
 if(room.profile!==CHAT_ROOM_PROFILE&&!hostPresent(room))return;
 return coverState(room).coverRevision;
}
export class RoomSharingUnavailableError extends Error {
 constructor(){
  super('The host is temporarily away.');
  this.code='room-host-away';
  this.status=503;
 }
}

export function roomSharingMessage(message){
 return message.type==='room-sharing'&&Object.keys(message).length===3&&
  ['active','stopped'].includes(message.state)&&Number.isSafeInteger(message.sequence)&&message.sequence>0;
}

export function reportRoomSharing(room,hostId,{state,sequence}){
 const previous=room.sharing;
 if(previous?.hostId===hostId&&previous.sequence>=sequence)return false;
 room.sharing={state,hostId,sequence};
 return true;
}

const directLinkCurrent=room=>roomUnlocked(room)&&room.directDisabled!==true;
export const memberLink=(room,token)=>directLinkCurrent(room)&&admissionToken(token)&&room.directJoinHash===digest(token);

const currentRequest=(room,request,at)=>{
 if(request.followerHandle){
  const publication=followerPublication(room,at);
  return (request.awayGrant===true||!publiclyListed(room))&&!!publication&&publication.person===request.followerOwner&&publication.handles.includes(request.followerHandle);
 }
 if(request.linkGeneration!==undefined)return directLinkCurrent(room)&&request.linkGeneration===(room.directGeneration||0);
 // From a browser the sharer's invitation already let in: it asks only to follow, in any room, listed or private.
 if(request.invited===true)return request.followOwner===ownerIdentity(room)?.person;
 return roomUnlocked(room)&&(room.pageEpoch!==true||(publiclyListed(room)&&request.listingGeneration===room.listingGeneration));
};
const matchingRequest=(room,hash)=>room.directoryRequests?.find(request=>request.tokenHash===hash);
const admittedSession=(room,sessionHash,hash)=>sessionHash&&room.admittedViewerSessions?.find(entry=>entry.sessionHash===sessionHash&&entry.tokenHash===hash);
const requestGrants=(room,request,sessionHash,at)=>!!sessionHash&&request?.status==='approved'&&!request.invited&&currentRequest(room,request,at)&&
 (request.sessionHash?request.sessionHash===sessionHash:!!admittedSession(room,sessionHash,request.tokenHash));
export const approvedRequest=(room,token,at=Date.now(),sessionHash)=>admissionToken(token)&&requestGrants(room,matchingRequest(room,digest(token)),sessionHash,at);
const legacySession=(room,sessionHash,hash)=>{
 const previous=admittedSession(room,sessionHash,hash);
 if(!roomUnlocked(room)||!previous||previous.request)return false;
 if(room.directDisabled!==true&&room.directJoinHash===hash)return true;
 return !room.pageEpoch&&room.legacyDirectJoinHash===hash;
};

/** The credential's kind determines whether it can enter and which checks it must keep satisfying. */
export function viewerAdmission(room,token,sessionHash,resume,at=Date.now()){
 if(!admissionToken(token))return;
 if(room.pageEpoch&&deviceAccess(room,token,sessionHash,at))return 'device';
 const invitation=invitationAccess(room,token,sessionHash);
 if(invitation==='used')throw new InvitationUsedError();
 const hash=digest(token);
 const request=invitation?undefined:matchingRequest(room,hash);
 const kind=invitation?'invitation':requestGrants(room,request,sessionHash,at)?'request':
  !request&&legacySession(room,sessionHash,hash)?'legacy':undefined;
 if(!kind)return;
 if(room.profile===CHAT_ROOM_PROFILE&&!room.pageEpoch&&room.sharing&&!hostPresent(room)&&
    invitation!=='returning'&&kind!=='legacy'&&!(resume!==false&&kind==='request'&&admittedSession(room,sessionHash,hash))){
  throw new RoomSharingUnavailableError();
 }
 return kind;
}

export function rememberRequestSession(room,sessionHash,token){
 if(!sessionHash||room.pageEpoch)return;
 const tokenHash=digest(token);
 room.admittedViewerSessions=(room.admittedViewerSessions??[]).filter(entry=>entry.sessionHash!==sessionHash);
 room.admittedViewerSessions.push({sessionHash,tokenHash,request:true});
 if(room.admittedViewerSessions.length>256)room.admittedViewerSessions.shift();
}

const ownerIdentity=room=>room.listing?.listed===true&&room.listing.person?room.listing:room.directoryIdentity??room.followers;
const publicIdentity=room=>{
 const owner=ownerIdentity(room);
 return owner?.person?{person:owner.person,personSeal:owner.personSeal,personProof:owner.personProof}:{};
};

/** The sharer's own question to anyone asking to follow them. Shown with the room wherever a request can be made. */
export const FOLLOW_QUESTION_MAX=200;
const followQuestion=room=>typeof room.followQuestion==='string'&&room.followQuestion?{followQuestion:room.followQuestion}:{};

/** What the holder of a member or post link is shown: enough to ask the sharer, and nothing that lets them in. */
export function linkedCard(room){
 const shown=room.directoryIdentity??room.followers,listed=room.listing?.listed===true;
 const present=room.members?members(room).filter(ready).length:0;
 return {roomId:room.roomId,title:room.roomTitle?.name??(listed?room.listing.title:'Room'),host:(listed?room.listing.host:shown?.host)??'',
  participants:room.participantCount??present,
  ...publicIdentity(room),...followQuestion(room),
  ...(room.members&&hostPresent(room)?{}:{availability:'host-away'})};
}
export function approvalNeeded(room){
 return {code:'approval-needed',error:'Ask the sharer to let you in.',room:linkedCard(room)};
}

export function makeRoomDirectory({list,read,readCoverRoom=read,readCoverBytes,mutate,mutatePageRequest,openDevice,hostAuthorised,directSecret,now=Date.now,maxPeers,notes,planNotes,pushRelay,safety}){
 // The site owner's switch (ADR-124). With none, nothing is held off.
 const open={rooms:{},keys:{}};
 const siteState=()=>safety?safety.state():open;
 const roomOff=(site,id)=>safety?.roomOff(site,id)??false;
 const roomClosed=(site,id)=>safety?.roomClosed(site,id)??false;
 const refused=(site,person)=>safety?.refused(site,person)??false;
 const refusedOwner=(site,room)=>[room.listing?.person,room.directoryPerson,room.followers?.person].some(person=>refused(site,person));
 const heldOff=(site,room)=>roomOff(site,room.roomId)||refusedOwner(site,room);
 // Planned rooms are small public cards, each signed by the person planning it (ADR-121). One bounded record holds them all.
 const currentPlans=(item,at=now())=>(Array.isArray(item?.data?.plans)?item.data.plans:[])
  .filter(plan=>planShape(plan)&&plan.atMs+PLAN_LIMITS.keptMs>at);
 const publicPlan=({id,person,host,title,atMs,proof,invited})=>({id,person,host,title,atMs,proof,...(invited?{invited:true}:{})});
 const samePlan=(a,b)=>a.id===b.id&&a.person===b.person;
 async function changePlans(plan,action){
  const key='PLAN-WITHDRAWN#'+planGuestKey(plan);
  for(let attempt=0;attempt<5;attempt++){
   const [item,withdrawal]=await Promise.all([planNotes.get('PLANS'),planNotes.get(key)]);
   const at=now(),plans=currentPlans(item,at);
   const removed=withdrawal?.data?.untilMs>at;
   const previous=plans.find(saved=>samePlan(saved,plan));
   const others=plans.filter(saved=>saved!==previous);
   const marker={key,expected:withdrawal?.version,check:true};
   if(action==='unplan'){
    if(removed||!previous)return;
    const untilMs=(previous.lastScheduledMs??previous.atMs)+PLAN_LIMITS.keptMs;
    delete marker.check;
    marker.data={untilMs};
    marker.expiresAtMs=untilMs;
   }else{
    if(removed)throw Error('This plan has been taken down. Make a new plan to put it on Home.');
    if(previous&&planWords(previous)===planWords(plan))return;
    if(plan.atMs<at-3_600_000||plan.atMs>at+PLAN_LIMITS.aheadMs)throw Error('Pick a time in the next sixty days');
    if(others.filter(saved=>saved.person===plan.person).length>=PLAN_LIMITS.perPerson)throw Error('You can plan three rooms at a time. Take one down first.');
    if(others.length>=PLAN_LIMITS.all)throw Error('Home has no space for another planned room right now.');
    const lastScheduledMs=Math.max(previous?.lastScheduledMs??previous?.atMs??0,plan.atMs);
    others.push({...publicPlan(plan),lastScheduledMs});
    if(previous&&previous.atMs!==plan.atMs&&withdrawal?.data.tickets){
     delete marker.check;
     marker.expiresAtMs=plan.atMs+PLAN_LIMITS.keptMs;
     marker.data={...withdrawal.data,guestsUntilMs:marker.expiresAtMs};
    }
   }
   const expiresAtMs=Math.max(at,...others.map(plan=>plan.atMs+PLAN_LIMITS.keptMs));
   const update={key:'PLANS',expected:item?.version,data:{plans:others},expiresAtMs};
   if(await planNotes.transact([update,marker])){
    if(action==='unplan'&&withdrawal?.data.roomId)await retirePlanInvitations(withdrawal.data.roomId,planGuestKey(plan));
    return;
   }
  }
  throw Error('Home is busy. Try again.');
 }
 async function planned(body){
  if(!planNotes)throw Error('Planned rooms are not available');
  if(body.action==='unplan'){
   if(!planId(body.id)||!canonicalBytes(body.person,32)||!signature(body.proof)||!signedBy(body.person,body.proof,unplanWords(body)))throw Error('Invalid plan');
   await changePlans(body,'unplan');
  }else{
   const plan=body.plan;
   if(!planShape(plan))throw Error('Add a title and a time');
   if(refused(await siteState(),plan.person))throw Error('This room cannot be shown on Home. See the House rules.');
   if(!signedBy(plan.person,plan.proof,planWords(plan)))throw Error('Invalid plan');
   await changePlans(plan,'plan');
  }
  return {status:200,data:{saved:true}};
 }
 // Guests of a planned room (ADR-138). Their tickets become the room's one-use invitations when its host opens it for them.
 async function retirePlanInvitations(roomId,planKey,hash){
  // Admission already honours withdrawal. Reclaim unused places in the room's bounded invitation list, if it still exists.
  try{await mutate(roomId,room=>{
   room.invites=(room.invites??[]).filter(invite=>invite.session!==undefined||invite.plan!==planKey||(hash&&invite.hash!==hash));
  },'invite-adopt');}catch{ /* Expired unused entries are also pruned when the room issues its next invitation. */ }
 }
 const planGuests=planNotes&&makePlanInvitations({notes:planNotes,now,keptMs:PLAN_LIMITS.keptMs,signedBy,sealKey:realSealingKey,retire:retirePlanInvitations,
  plans:async id=>{
   const site=await siteState();
   return planId(id)?currentPlans(await planNotes.get('PLANS')).filter(plan=>plan.id===id&&!refused(site,plan.person)):[];
  },
  roomFor:async(plan,data,ticket)=>{
   const id=data.roomId,room=await read(id);
   if(!unexpiredStarted(room,now())||!members(room).some(ready)||roomClosed(await siteState(),id))return;
   const planKey=planGuestKey(plan);
   if(!room.invites?.some(invite=>invite.hash===ticket.hash&&invite.plan===planKey)){
    // Opening the invitation completes a late addition even if its planner closed their browser
    // after saving it. The plan's existing room binding is the host's authorisation.
    try{
     await mutate(id,current=>{
      if(!unexpiredStarted(current,now())||!members(current).some(ready))throw Error('Room unavailable');
      adoptInvitations(current,data.tickets.map(guest=>guest.hash),planKey,data.guestsUntilMs,now());
     },'invite-adopt');
    }catch(error){if(error.code==='invitation-limit')return;throw error;}
   }
   return id;
  },
  adopt:async(roomId,hostToken,hashes,planKey,untilMs)=>{
   if(roomClosed(await siteState(),roomId))throw new RoomClosedError();
   await mutate(roomId,room=>{
    if(!active(room,now()))throw Error('This room is no longer available');
    if(!hostAuthorised(room,hostToken))throw Error('Host access required');
    adoptInvitations(room,hashes,planKey,untilMs,now());
   },'invite-adopt');
  }});
 // A lookup can miss without disclosing whom the reader follows. Index only
 // expiring room pointers; the live room authorizes every result independently.
 const handleNote=handle=>'FOLLOW#'+digest(handle);
 async function indexFollowerRoom(handle,roomId,untilMs){
  const key=handleNote(handle);
  for(let attempt=0;attempt<5;attempt++){
   const item=await notes.get(key);
   const rows=(item?.data?.rooms??[]).filter(row=>row.untilMs>now());
   if(rows.some(row=>row.roomId===roomId&&row.untilMs===untilMs))return;
   const rooms=[...rows.filter(row=>row.roomId!==roomId),{roomId,untilMs}].slice(-FOLLOWER_LIMITS.rooms);
   if(await notes.put(key,{rooms},item?.version,Math.max(...rooms.map(row=>row.untilMs))))return;
  }
  throw Error('Home is busy. Try again.');
 }
 async function indexPublication(roomId,{handles,untilMs}){
  for(let start=0;start<handles.length;start+=8)
   await Promise.all(handles.slice(start,start+8).map(handle=>indexFollowerRoom(handle,roomId,untilMs)));
 }
 async function followed(body){
  const handles=body.handles,site=await siteState();
  if(!notes||Object.keys(body).some(key=>key!=='action'&&key!=='handles')||
     !Array.isArray(handles)||handles.length>2*FOLLOWER_LIMITS.owners||!handles.every(followerHandle))throw Error('Invalid directory request');
  const at=now(),candidates=new Set();
  for(const entry of await Promise.all([...new Set(handles)].map(handle=>notes.get(handleNote(handle))))){
   for(const pointer of entry?.data?.rooms??[])if(pointer.untilMs>at)candidates.add(pointer.roomId);
  }
  const rooms=[];
  const ids=[...candidates];
  for(let start=0;start<ids.length;start+=8){
   const batch=await Promise.all(ids.slice(start,start+8).map(id=>read(id)));
   for(const record of batch){
    const checkedAt=now();
    if(!unexpiredStarted(record,checkedAt)||publiclyListed(record)||heldOff(site,record))continue;
    const shown=followerPublication(record,checkedAt);
    const handle=shown&&handles.find(value=>shown.handles.includes(value));
    if(!handle)continue;
    const participants=record.participantCount??members(record).filter(ready).length;
    rooms.push({roomId:record.roomId,title:record.roomTitle?.name??'Room',description:'',host:shown.host,
     person:shown.person,personSeal:shown.personSeal,personProof:shown.personProof,participants,handle,
     ...(hostPresent(record)?{}:participants>0&&record.pageEpoch===true?{held:true}:{availability:'host-away'})});
   }
  }
  return {status:200,data:{rooms}};
 }
 if(typeof directSecret!=='string'||directSecret.length<16)throw Error('Direct room secret required');
 const directToken=r=>createHmac('sha256',directSecret).update('same-end-direct-room-v1\0').update(r.roomId).update('\0'+(r.directGeneration||0)).digest('base64url');
 async function resolveDirectLink({roomId,token,viewerSessionKey,resume}) {
  let room;
  try { room=await read(roomId); }
  catch { return {status:503,data:{error:'Could not check this room. Try again.'}}; }
  const unavailable={status:400,data:{error:'Room link unavailable'}};
  if((resume!==undefined&&typeof resume!=='boolean')||!room?.started||typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))return unavailable;
  const at=now(), sessionHash=viewerSessionHash(viewerSessionKey);
  const invitation=invitationAccess(room,token,sessionHash);
  const link=memberLink(room,token);
  if(room.expiresAtMs<=at){
   if(!invitation&&!link)return unavailable;
   const ended=new RoomExpiredError();
   return {status:ended.status,data:{code:ended.code,error:ended.message}};
  }
  // Views of a member link show a card, including while the host is away.
  // The legacy exception is only for its already admitted browser session.
  if(link&&!legacySession(room,sessionHash,digest(token)))
   return {status:403,data:approvalNeeded(room)};
  const admission=viewerAdmission(room,token,sessionHash,resume,at);
  if(admission!=='invitation'&&admission!=='legacy')return unavailable;
  if(planNotes&&admission==='invitation'){
   await readPlannedClaim({get:key=>planNotes.get(key.slice(5))},room,token,sessionHash,at);
  }
  return {status:200,data:{sourceKey:room.sourceKey,...(room.profile?{profile:room.profile}:{}),...(invitation?{ownerInvite:true}:{})}};
 }
 async function directory(method,body={},includeAway=false){
  try{
   // Cached directory code compares capacity numerically. Report the same
   // limit that admission enforces.
   if(method==='GET'){
    const rooms=[],site=await siteState();
    for(const room of await list()){
     if((!room.pageOffline&&!unexpiredStarted(room,now()))||!publiclyListed(room)||heldOff(site,room))continue;
     const participants=room.participantCount??members(room).filter(ready).length;
     const ownerHere=hostPresent(room);
     const held=!ownerHere&&room.pageEpoch===true&&participants>0;
     const availability=ownerHere||held?undefined:'host-away';
     if(availability&&(!includeAway||room.profile!==CHAT_ROOM_PROFILE))continue;
     const coverRevision=coverState(room).coverRevision;
     rooms.push({
      roomId:room.roomId,title:room.listing.title,description:room.listing.description,host:room.listing.host,
      ...publicIdentity(room),...followQuestion(room),
      participants,capacity:maxPeers??roomSlots(room),
      ...(room.pageEpoch?{pageSource:room.sourceKey}:{expiresAtMs:room.expiresAtMs}),...(availability?{availability}:{}),
      // A connected participant is evidence of presence only.
      ...(held?{held:true}:{}),...(coverRevision?{coverRevision}:{})
     });
    }
    // A coordinator that keeps planned rooms says so by sending the list, even when it is empty.
    const plans=planNotes?currentPlans(await planNotes.get('PLANS').catch(()=>null)).filter(plan=>!plan.invited&&!refused(site,plan.person)).map(publicPlan).sort((a,b)=>a.atMs-b.atMs):undefined;
    return {status:200,data:{rooms,...(plans?{plans,guests:1}:{}),...(notes?{followers:1}:{}),...(safety?{report:1}:{})}};
   }
   if(method==='POST'&&body&&typeof body==='object'&&(body.action==='plan'||body.action==='unplan'))return await planned(body);
   if(method==='POST'&&body&&typeof body==='object'&&guestActions.has(body.action)){
    if(!planGuests)throw Error('Planned rooms are not available');
    return {status:200,data:await planGuests(body)};
   }
   if(method==='POST'&&body&&typeof body==='object'&&body.action==='followed')return await followed(body);
   if(method==='POST'&&body&&typeof body==='object'&&!Array.isArray(body)&&(body.action==='report'||String(body.action).startsWith('owner-'))){
    if(!safety)throw Error('Reports are not available');
    return body.action==='report'?await safety.report(body):await safety.owner(body);
   }
   if(!body||typeof body!=='object'||Array.isArray(body)||typeof body.roomId!=='string'||
    (body.action==='cover-publish'?method!=='COVER-POST':method!=='POST'))return {status:400,data:{error:'Invalid directory request'}};
   const site=await siteState();
   if(body.action==='direct-resolve'){
    if(roomClosed(site,body.roomId))throw new RoomClosedError();
    return await resolveDirectLink(body);
   }
   // A pin on Home outlives any one signalling epoch. Restore the epoch
   // only for a bound device, then check its proof again inside the write.
   if(body.action==='pair-stop'&&openDevice){
    if(!standaloneRoomId(body.roomId)||roomClosed(site,body.roomId))throw new RoomLinkUnavailableError();
    if(!unexpiredStarted(await read(body.roomId),now())){
     const reply=await openDevice({action:'viewer',roomId:body.roomId,viewerToken:body.token,viewerSessionKey:body.viewerSessionKey});
     if(reply.status===409)throw Error('Room busy. Try again.');
     if(!reply.data?.deviceId)throw new RoomLinkUnavailableError();
    }
   }
   if(body.action==='cover-status'){
    if(roomClosed(site,body.roomId))throw new RoomClosedError();
    const room=await readCoverRoom(body.roomId);
    if(!unexpiredStarted(room,now())||!hostAuthorised(room,body.hostToken))throw Error('Host approval required');
    return {status:200,data:coverState(room)};
   }
   let result,ownerRoom,push;
   const apply=(r,writeCover)=>{
    ownerRoom=undefined;push=undefined;
    const directAction=['direct-create','direct-revoke','direct-enable','direct-status'].includes(body.action);
    // Leaving deliberately can unlist even if the host socket already closed.
    const unlist=body.action==='listing'&&body.listed===false;
    const guestRequest=r?.profile===CHAT_ROOM_PROFILE&&(body.action==='request'||body.action==='status'||body.action==='follow-owner');
    const mayBeAway=directAction||body.action==='pair-stop'||body.action==='pair-revoke'||body.action==='cover-settings'||guestRequest||(unlist&&r?.profile===CHAT_ROOM_PROFILE);
    const at=now();
    if(!(guestRequest&&r.pageOffline)&&!(mayBeAway?unexpiredStarted(r,at):active(r,at)))throw Error('This room is no longer available');
    const host=!r.pageOffline&&hostAuthorised(r,body.hostToken);
    // The site owner's switch: a closed room does nothing more here, and a room held off or a refused key lists nothing.
    if(roomClosed(site,r.roomId)&&!unlist)throw new RoomClosedError();
    const publishingFollowers=body.action==='followers'&&Array.isArray(body.handles)&&body.handles.length>0;
    if((body.action==='listing'&&body.listed===true||publishingFollowers)&&(heldOff(site,r)||refused(site,body.person)))
     throw Error('This room cannot be shown on Home. See the House rules.');
    if(body.action==='cover-publish'&&heldOff(site,r))throw Error('This cover is no longer available');
    r.directoryRequests ||= [];
    const unlocked=roomUnlocked(r);
    if(deviceActions.has(body.action)){
     result=manageDevices(r,body,host,members(r).filter(ready),at);
    }else if(body.action==='undertakings'){
     // The owner's statement is kept with the room, with when it was made. It is not withdrawn: the owner's other
     // settings (listing, links, sharing outside the room) turn each thing back off.
     if(!host)throw Error('Host approval required');
     if(body.ownContent!==true||Object.keys(body).some(key=>!['action','roomId','hostToken','ownContent'].includes(key)))throw Error('Invalid undertaking');
     if(!unlocked)r.undertakings={ownContent:true,atMs:at};
     result={saved:true,unlocked:true,slots:roomSlots(r)};
    }else if(body.action==='invite-create'){
     // Each issued invitation stays available until someone uses it (ADR-128).
     if(!host)throw Error('Host access required');
     if((body.post!==undefined&&body.post!==true)||Object.keys(body).some(key=>!['action','roomId','hostToken','post'].includes(key)))throw Error('Invalid invitation request');
     result={token:createInvitation(r,at,body.post===true)};
    }else if(body.action==='direct-create'){
     if(!unlocked||r.directDisabled===true)throw Error('Shared room links are disabled by the host');
     const sessionHash=viewerSessionHash(body.viewerSessionKey), tokenHash=admissionToken(body.token)?digest(body.token):undefined;
     const liveMember=!deviceAccess(r,body.token,sessionHash,at)&&members(r).some(member=>member.role==='viewer'&&ready(member)&&
      (member.viewerTokenHash?member.viewerTokenHash===tokenHash&&member.sessionHash===sessionHash:
       !!sessionHash&&member.sessionHash===sessionHash));
     if(!host&&!liveMember)throw Error('Room membership required');
     const token=directToken(r);r.directJoinHash=digest(token);result={token,generation:r.directGeneration||0};
    }else if(body.action==='direct-revoke'){
     if(!host)throw Error('Host access required');
     if(r.directJoinHash&&r.admittedViewerSessions?.some(entry=>!entry.request&&entry.tokenHash===r.directJoinHash))r.legacyDirectJoinHash=r.directJoinHash;
     r.directGeneration=(r.directGeneration||0)+1;r.directDisabled=true;delete r.directJoinHash;delete r.listedJoinHash;setCoverEnabled(r,false);result={revoked:true,generation:r.directGeneration};
    }else if(body.action==='direct-enable'){
     if(!host)throw Error('Host access required');if(!unlocked)throw Error(UNDERTAKING_NEEDED);r.directDisabled=false;result={enabled:true};
    }else if(body.action==='direct-status'){
     if(!host)throw Error('Host access required');result={enabled:unlocked&&r.directDisabled!==true,unlocked,slots:roomSlots(r),...(publiclyListed(r)?{openDirect:false}:{})};
    }else if(body.action==='room-title'){
     if(!host)throw Error('Host approval required');
     if(!text(body.title,80)||body.onlyIfMissing!==undefined&&body.onlyIfMissing!==true||
        Object.keys(body).some(key=>!['action','roomId','hostToken','title','onlyIfMissing'].includes(key)))throw Error('Enter a room name');
     const name=r.roomTitle?.name??(r.listing?.listed===true?r.listing.title:undefined);
     const title=body.onlyIfMissing&&name?name:body.title.trim();
     setRoomTitle(r,title);
     if(r.listing?.listed===true&&r.listing.title!==title)r.listing={...r.listing,title};
     result={saved:true,title};
    }else if(body.action==='follow-question'){
     // One question, in the sharer's words, for people asking to follow. Empty takes it away.
     if(!host)throw Error('Host approval required');
     if(typeof body.question!=='string'||body.question.length>FOLLOW_QUESTION_MAX||/[\x00-\x1f\x7f]/.test(body.question)||
        Object.keys(body).some(key=>!['action','roomId','hostToken','question'].includes(key)))throw Error('Enter a question of up to 200 characters');
     const question=body.question.trim();
     if(question)r.followQuestion=question;else delete r.followQuestion;
     result={saved:true,question};
    }else if(body.action==='listing'){
     if(!host)throw Error('Host approval required');
     if(body.leavingHostId!==undefined){
      if(!unlist||typeof body.leavingHostId!=='string'||!/^[-_A-Za-z0-9]{16}$/.test(body.leavingHostId))throw Error('Invalid host departure');
      const owner=members(r).find(member=>member.role==='host');
      if((owner?.id??r.lastHostId)!==body.leavingHostId)throw Error('The host session has changed');
     }
     if(body.listed===true&&!unlocked)throw Error(UNDERTAKING_NEEDED);
     if(typeof body.listed!=='boolean'||body.listed&&(!text(body.title,80)||!text(body.description,400)||!text(body.host,60)))throw Error('Add a title, description and host name');
     if(body.coverEnabled!==undefined&&typeof body.coverEnabled!=='boolean')throw Error('Invalid cover setting');
     if((body.person!==undefined||body.personSeal!==undefined||body.personProof!==undefined)&&
        !(body.listed&&canonicalBytes(body.person,32)&&realSealingKey(body.personSeal)&&canonicalBytes(body.personProof,64)&&
        signedBy(body.person,body.personProof,ownerWords(r.roomId,body.personSeal))))throw Error('Invalid owner identity');
     const listing=body.listed?{listed:true,title:body.title.trim(),description:body.description.trim(),host:body.host.trim(),...(body.person?{person:body.person,personSeal:body.personSeal,personProof:body.personProof}:{})}:{listed:false};
     // Keep the room's last identified owner through unlisting and updates from older pages.
     r.directoryPerson=listing.person??r.directoryPerson??r.listing?.person;
     if(listing.listed){
      setRoomTitle(r,listing.title);
      // A title edit or the first identity added to a legacy listing preserves existing admission and cover state.
      const previous=r.listing;
      const sameIdentity=!previous?.person||
       previous.person===listing.person&&previous.personSeal===listing.personSeal&&previous.personProof===listing.personProof;
      const sameSettings=previous?.listed&&previous.description===listing.description&&
       previous.host===listing.host&&sameIdentity&&
       (body.coverEnabled===undefined||body.coverEnabled===coverState(r).enabled);
      if(sameSettings){
       r.listing=listing;
       delete r.listedJoinHash;
       result={saved:true,direct:false,...(body.coverEnabled!==undefined?{cover:coverState(r)}:{})};
       return;
      }
     }
     r.listingGeneration=(r.listingGeneration||0)+1;delete r.listedJoinHash;r.listing=listing;
     if(listing.listed)r.directoryRequests=r.directoryRequests.filter(request=>!request.followerHandle||request.awayGrant===true);
     if(!coverEligible(r)||body.coverEnabled!==undefined)setCoverEnabled(r,coverEligible(r)&&body.coverEnabled===true);
     result={saved:true,direct:false,...(body.coverEnabled!==undefined?{cover:coverState(r)}:{})};
    }else if(body.action==='followers'){
     if(!host)throw Error('Host approval required');
     if(!notes)throw Error('Rooms for followers are not available');
     if(Array.isArray(body.handles)&&body.handles.length===0&&body.person===undefined){
      if(r.pageEpoch)r.followersStored=true;
      r.directoryPerson??=r.followers?.person;
      delete r.followers;
      delete r.directoryIdentity;
      r.directoryRequests=r.directoryRequests.filter(request=>!request.followerHandle);
      result={saved:true};
      return;
     }
     if(!canonicalBytes(body.person,32)||!realSealingKey(body.personSeal)||!canonicalBytes(body.personProof,64)||!text(body.host,60)||
        !Array.isArray(body.handles)||body.handles.length>FOLLOWER_LIMITS.handles||!body.handles.every(followerHandle)||
        !signedBy(body.person,body.personProof,ownerWords(r.roomId,body.personSeal)))throw Error('Invalid owner identity');
     const today=followerDay(at);
     if(!Number.isSafeInteger(body.day)||body.day<today-1||body.day>today)throw Error('Room handles have expired. Check your device clock and try again.');
     const expiresAtMs=(body.day+2)*DAY_MS;
     const handles=[...new Set(body.handles)];
     // Dropped receipts must stay withdrawn if their handle is published again later.
     const prior=followerPublication(r,at);
     if(r.pageEpoch)r.followersStored=true;
     r.directoryIdentity={person:body.person,personSeal:body.personSeal,personProof:body.personProof,host:body.host.trim()};
     r.followers={...r.directoryIdentity,handles,expiresAtMs};
     r.directoryPerson=body.person;
     r.directoryRequests=r.directoryRequests.filter(request=>!request.followerHandle||
      prior?.person===body.person&&currentRequest(r,request,at));
     result={saved:true};
    }else if(body.action==='cover-settings'){
     if(!host)throw Error('Host approval required');
     if(typeof body.enabled!=='boolean'||body.enabled&&!coverEligible(r))throw Error('List this room with shared links on to add a cover');
     setCoverEnabled(r,body.enabled);result=coverState(r);
    }else if(body.action==='cover-publish'){
     if(!host)throw Error('Host approval required');
     const current=coverState(r);
     if(!current.enabled)throw Error('This cover is no longer available');
     if(body.generation!==current.generation||body.previousRevision!==(current.coverRevision??null))throw Error('This cover has changed');
     if(Object.keys(body).length!==6)throw Error('Invalid cover request');
     const jpegBase64=sanitizeDirectoryCover(body.jpegBase64);
     if(!jpegBase64)throw Error('Invalid room cover image');
     r.directoryCover.revision=randomBytes(16).toString('base64url');
     writeCover(jpegBase64);
     result=coverState(r);
    }else if(body.action==='follow-owner'){
     // Who to follow, for the browser that came in on one of the sharer's invitations (ADR-128). Nobody else is told.
     if(Object.keys(body).some(key=>!['action','roomId','invitation','viewerSessionKey'].includes(key))||
        !personalInvitation(r,body.invitation,viewerSessionHash(body.viewerSessionKey)))throw Error('Request unavailable');
     const owner=ownerIdentity(r);
     if(!owner?.person||!owner.personSeal||!owner.personProof)throw Object.assign(new Error('The sharer has not published who they are.'),{status:403,code:'follow-unavailable'});
     result={person:owner.person,personSeal:owner.personSeal,personProof:owner.personProof,host:typeof owner.host==='string'?owner.host:''};
     return false;
    }else if(body.action==='request'){
     // Private requests use the live room, where the owner can open the sealed proof.
     const publication=followerPublication(r,at);
     // The owner gave the coordinator a handle for each person they accepted (ADR-122). While the owner is away from a
     // lasting page that someone is keeping open, holding one of those handles is the owner's acceptance (ADR-128).
     const accepted=acceptedFollowerHandle(publication,body);
     const held=r.pageEpoch===true&&!hostPresent(r)&&members(r).some(ready);
     const awayGrant=!!accepted&&held;
     const asFollower=awayGrant||!publiclyListed(r)&&accepted===body.handle&&!!accepted&&hostPresent(r);
     const linked=!asFollower&&memberLink(r,body.link);
     if(body.link!==undefined&&!linked&&!asFollower)throw Error('This room link is unavailable');
     // The sharer's invitation is their word for this browser: its request to follow needs no listing, link or answer,
     // and the sharer's own browser accepts it without asking them. Only the browser that used the invitation can say so.
     const invited=!asFollower&&body.invitation!==undefined&&personalInvitation(r,body.invitation,viewerSessionHash(body.viewerSessionKey));
     const invitationHash=invited?digest(body.invitation):undefined;
     if(invited&&(linked||body.message!==''||body.handle!==undefined||body.followerHandles!==undefined))throw Error('Request unavailable');
     if(body.invitation!==undefined&&!invited&&!asFollower)throw Error('Request unavailable');
     if(!publiclyListed(r)&&!asFollower&&!linked&&!invited)throw Error('This room is not accepting requests');
     if(!text(body.name,60)||typeof body.message!=='string'||body.message.length>300||/[\x00-\x1f\x7f]/.test(body.message))throw Error('Enter your name and a short message');
     // Someone the sharer already accepted is not asked again.
     const asked=!accepted&&!invited&&typeof r.followQuestion==='string'&&r.followQuestion?r.followQuestion:undefined;
     if(!accepted&&!invited&&body.answerTo!==undefined&&body.answerTo!==digest(asked??''))throw Error('The question changed. Refresh the room and answer the new question.');
     if(asked&&!body.message.trim())throw Error('Answer the sharer\u2019s question to ask to follow');
     const followOwner=asFollower?publication.person:ownerIdentity(r)?.person;
     if(!followOwner)throw Object.assign(new Error('The sharer needs to reopen and update this room before you can ask to follow. You can also ask them for an invitation.'),{status:403,code:'follow-unavailable'});
     const sessionHash=viewerSessionHash(body.viewerSessionKey);
     if(!sessionHash)throw Error('This browser could not prepare a follow request. Reload the room card and try again.');
     if(!sealedProof(body.sealed)||!sealKey(body.sealKey)||!canonicalBytes(body.requestToken,32)||
        body.person!==undefined||body.nonce!==undefined||body.proof!==undefined)throw Error('Invalid follow request');
     const current=r.directoryRequests.filter(request=>currentRequest(r,request,at));
     const token=body.requestToken,tokenHash=digest(token);
     const previous=matchingRequest(r,tokenHash);
     if(previous){
      if(current.includes(previous)&&previous.sessionHash===sessionHash&&previous.sealed===body.sealed&&previous.sealKey===body.sealKey&&
         previous.name===body.name.trim()&&previous.message===body.message.trim()&&
         previous.linkGeneration===(linked?(r.directGeneration||0):undefined)&&previous.followerHandle===(asFollower?accepted:undefined)&&previous.invitationHash===invitationHash){
       result={id:previous.id,token,status:previous.status};
       return false;
      }
      throw Error('Request unavailable');
     }
     // Retry only the same sealed request. One invitation cannot enrol another identity.
     if(invited&&current.some(q=>q.invitationHash===invitationHash))throw Error('Request unavailable');
     if(invitationAccess(r,token)||memberLink(r,token)||r.devices?.some(device=>device.hash===tokenHash))throw Error('Request unavailable');
     if(!awayGrant&&current.filter(request=>request.status==='pending').length>=REQUEST_LIMITS.pending)throw Error('This room has too many pending requests');
     if(current.filter(request=>request.status!=='declined').length>=REQUEST_LIMITS.active)
      throw Error('This room has no space for more requests. Ask the sharer to send an invitation.');
     if(!invited&&maxPeers!==undefined&&members(r).length>=maxPeers)throw Error('This room is full');
     const keepDeclines=new Set(current.filter(request=>request.status==='declined').slice(-REQUEST_LIMITS.declined));
     r.directoryRequests=current.filter(request=>request.status!=='declined'||keepDeclines.has(request));
     const id=randomBytes(12).toString('base64url');
     r.directoryRequests.push({id,tokenHash,sessionHash,name:body.name.trim(),message:body.message.trim(),...(asked?{question:asked}:{}),...(invited?{invited:true,invitationHash}:{}),status:awayGrant?'approved':'pending',
      sealed:body.sealed,sealKey:body.sealKey,...(!asFollower?{followOwner}:{}),...(asFollower?{followerHandle:accepted,followerOwner:publication.person,...(awayGrant?{awayGrant:true}:{})}:linked?{linkGeneration:r.directGeneration||0}:{}),
      ...(r.pageEpoch&&publiclyListed(r)?{listingGeneration:r.listingGeneration}:{})});
     result={id,token,status:awayGrant?'approved':'pending'};
    }else if(body.action==='tell'){
     // Anyone who can ask to enter may leave a sealed address for the owner. Only the owner's browser can open it.
     const publication=followerPublication(r,at);
     const allowed=publiclyListed(r)||(!!publication&&followerHandle(body.handle)&&publication.handles.includes(body.handle));
     if(!pushRelay||!allowed||!hostPresent(r))throw Error('This room is not taking notification requests');
     if(!sealedTell(body.sealed)||!sealKey(body.sealKey))throw Error('Invalid notification request');
     r.tells=(r.tells??[]).filter(waiting=>waiting.sealKey!==body.sealKey);
     if(r.tells.length>=TELL_LIMITS.waiting)throw Error('Try again in a moment');
     r.tells.push({sealed:body.sealed,sealKey:body.sealKey,expiresAtMs:at+TELL_LIMITS.waitingMs});
     result={saved:true};
    }else if(body.action==='tells'){
     // Collecting removes them: the coordinator keeps a sealed address only until this call.
     if(!host)throw Error('Host approval required');
     result={tells:(r.tells??[]).map(({sealed,sealKey})=>({sealed,sealKey}))};
     delete r.tells;
    }else if(body.action==='notify'){
     if(!host)throw Error('Host approval required');
     if(!pushRelay)throw Error('Notifications are not available');
     if(!pushEndpoint(body.endpoint,pushRelay.extraOrigins)||typeof body.message!=='string'||!/^[A-Za-z0-9_-]{1,1200}$/.test(body.message))throw Error('Invalid notification');
     // Only a count is kept. It bounds how many notifications one room can send.
     if((r.notified??0)>=TELL_LIMITS.perRoom)throw Error('This room has sent all its notifications');
     r.notified=(r.notified??0)+1;
     push={endpoint:body.endpoint,message:body.message};
     result={};
    }else if(body.action==='status'){
     const request=r.directoryRequests.find(q=>q.id===body.id&&currentRequest(r,q,at)&&typeof body.token==='string'&&body.token.length===43&&q.tokenHash===digest(body.token));
     if(!request)throw Error('Request unavailable');
     result={status:request.status};
     if(request.status==='approved'){
      result.sourceKey=r.sourceKey;result.profile=r.profile;
      if(request.awayGrant===true)result.followerGrant=true;
      if(r.pageEpoch)result.persistentPage=true;
      if(request.sealed&&request.followAcceptance)result.followAcceptance=request.followAcceptance;
     }
    }else if(body.action==='review'){
     if(!host)throw Error('Host approval required');
     if(!body.id&&body.followAcceptance!==undefined)throw Error('Invalid follow acceptance');
     if(body.id){
      const request=r.directoryRequests.find(q=>q.id===body.id&&currentRequest(r,q,at));
      if(!request||!['approved','declined'].includes(body.decision)||request.status!=='pending')throw Error('Request unavailable');
      const acceptance=body.followAcceptance;
      if(acceptance!==undefined&&(!request.sealed||body.decision!=='approved'||!canonicalBytes(acceptance,64)))throw Error('Invalid follow acceptance');
      if(body.decision==='approved'){
       const owner=request.followerOwner??request.followOwner??ownerIdentity(r)?.person;
       if(!request.sealed||!owner||!acceptance||!signedBy(owner,acceptance,JSON.stringify(['same-end-follow-accept-v1',r.roomId,request.tokenHash])))
        throw Error('A signed follow acceptance is required. Ask this person to request again with the current room link.');
       if(!request.followerOwner)request.followOwner=owner;
       request.followAcceptance=acceptance;
      }
      request.status=body.decision;
     }
     // Keep routine host review responses small. Only the owner can see a sealed request's token commitment.
     const current=r.directoryRequests.filter(q=>currentRequest(r,q,at));
     const recent=new Set(current.filter(q=>q.status!=='pending').slice(-24));
     result={requests:current.filter(q=>q.status==='pending'||recent.has(q)).map(({id,name,message,question,invited,invitationHash,status,sealed,sealKey,tokenHash,followerHandle})=>
      ({id,name,message,...(question?{question}:{}),...(invited?{invited:true,invitationHash}:{}),status,...(sealed?{sealed,sealKey,tokenHash}:{}),...(followerHandle?{forFollowers:true}:{})})),
      ...(r.tells?.length?{tells:r.tells.length}:{})};
    }else throw Error('Unknown directory action');
    if(!publiclyListed(r)&&(body.action==='followers'||unlist)){
     const grant=followerPublication(r,at);
     if(grant?.handles.length)ownerRoom={handles:grant.handles,untilMs:r.pageEpoch?grant.expiresAtMs:Math.min(grant.expiresAtMs,r.expiresAtMs)};
    }
   };
   if(!await mutatePageRequest?.(body.roomId,body,apply))await mutate(body.roomId,apply,body.action==='review'&&body.id?'review-decision':body.action);
   // The address and the message go straight to the push service. Neither is written anywhere.
   if(push)result=await pushRelay.send(push.endpoint,push.message);
   if(ownerRoom)await indexPublication(body.roomId,ownerRoom);
   return {status:200,data:result};
  }catch(e){return {status:e.status??400,data:{...(e.code&&e.status?{code:e.code}:{}),error:e.message||'Room unavailable'}};}
 }
 directory.restoreFollowerIndex=async room=>{
  const publication=followerPublication(room,now());
  if(notes&&publication?.handles.length&&!publiclyListed(room))
   await indexPublication(room.roomId,{handles:publication.handles,untilMs:room.pageEpoch?publication.expiresAtMs:Math.min(publication.expiresAtMs,room.expiresAtMs)});
 };
 /** True when the site owner closed this room: the door that hands out connections asks before letting anyone in. */
 directory.closed=async roomId=>!!safety&&safety.closed(roomId);
 directory.readCover=async (roomId,revision)=>{
  if(!standaloneRoomId(roomId)||!validCoverRevision(revision))return;
  const [room,site]=await Promise.all([readCoverRoom(roomId),siteState()]);
  if(!room||heldOff(site,room)||publicCoverRevision(room,now())!==revision)return;
  const jpegBase64=await readCoverBytes(roomId,revision);
  // A listing may have become private or received a replacement while bytes
  // were being fetched. Check the current room record again before serving.
  if(jpegBase64){
   const [current,site]=await Promise.all([readCoverRoom(roomId),siteState()]);
   if(current&&!heldOff(site,current)&&publicCoverRevision(current,now())===revision)return jpegBase64;
  }
 };
 return directory;
}

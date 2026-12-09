import {createHash} from 'node:crypto';
import {admissionToken,InvitationUsedError,tokenHash} from './room-invitations.mjs';

// A planned room's guests (ADR-138). The planner's browser makes one ticket per guest and keeps the names; the
// coordinator keeps only each ticket's hash, the guest's sealed reply and the room the planner opened for them.
export const GUEST_LIMITS=Object.freeze({perPlan:24,reply:900,askSkewMs:5*60_000});
const digest=value=>createHash('sha256').update(value).digest('hex');
const ticketHash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const sealedReply=value=>typeof value==='string'&&value.length<=GUEST_LIMITS.reply&&/^[A-Za-z0-9_-]{120,}$/.test(value);
const only=(body,keys)=>Object.keys(body).every(key=>keys.includes(key));
export const guestWords=body=>JSON.stringify(['same-end-guest-v1',body.id,body.person,body.revision,body.add??'',body.withdraw??'']);
export const guestSealWords=body=>JSON.stringify(['same-end-guest-seal-v1',body.id,body.person,body.seal]);
export const guestRepliesWords=body=>JSON.stringify(['same-end-guest-replies-v1',body.id,body.person,body.atMs]);
export const planRoomWords=body=>JSON.stringify(['same-end-plan-room-v1',body.id,body.person,body.roomId]);
export const guestActions=new Set(['guest','guest-replies','plan-room','invitation','invitation-reply']);
const gone=()=>Object.assign(Error('This invitation is no longer available.'),{status:404,code:'invitation-gone'});

export const planGuestKey=plan=>digest(plan.person+'\0'+plan.id);
const unavailable=()=>Object.assign(Error('This invitation is no longer available.'),{status:403,code:'invitation-gone'});

// Only an unused planned invitation needs the live guest record. A successful admission commits this operation
// with membership, so withdrawal, rebinding and simultaneous claims are ordered at the room door.
export function plannedClaim(room,token,sessionHash,at){
 if(!admissionToken(token)||!room.invites?.length)return;
 const hash=tokenHash(token),invite=room.invites.find(invite=>invite.hash===hash);
 if(!invite?.plan||invite.session!==undefined)return;
 const key='NOTE#PLAN-WITHDRAWN#'+invite.plan;
 return {key,operation(row){
  const data=row?.data,guest=data?.tickets?.find(ticket=>ticket.hash===hash);
  if(!guest||data.roomId!==room.roomId||!(data.guestsUntilMs>at))throw unavailable();
  if(guest.session!==undefined){
   if(!sessionHash||guest.session!==sessionHash)throw new InvitationUsedError();
   return {key,expected:row.version,check:true};
  }
  return {key,expected:row.version,expiresAtMs:data.guestsUntilMs,data:{...data,
   tickets:data.tickets.map(ticket=>ticket===guest?{...guest,session:sessionHash??'spent'}:ticket)}};
 }};
}

export async function readPlannedClaim(store,room,token,sessionHash,at){
 const claim=plannedClaim(room,token,sessionHash,at);
 if(claim)return claim.operation(await store.get(claim.key));
}

/**
 * `plans(id)` gives the current plans with that id; `signedBy` checks a person's signature; `sealKey` a sealing key;
 * `adopt(roomId,hostToken,hashes,planKey,untilMs)` makes the tickets one-use invitations to a room its host is in.
 */
export function makePlanInvitations({notes,now,plans,keptMs,signedBy,sealKey,adopt,roomFor,retire}){
 // The existing per-plan withdrawal marker doubles as its guest record. Taking the plan down
 // replaces every grant in the same transaction as its removal from Home.
 const noteKey=plan=>'PLAN-WITHDRAWN#'+planGuestKey(plan);
 const read=async plan=>{
  const item=await notes.get(noteKey(plan));
  if(item?.data.untilMs>now())throw gone();
  return {item,data:item?.data.guestsUntilMs>now()?item.data:{revision:0,tickets:[]}};
 };
 const write=(plan,item,data)=>notes.transact([{key:noteKey(plan),expected:item?.version,data:{...data,guestsUntilMs:plan.atMs+keptMs},expiresAtMs:plan.atMs+keptMs}]);
 const own=async body=>{
  const plan=(await plans(body.id)).find(plan=>plan.person===body.person);
  if(!plan)throw gone();
  return plan;
 };
 /** The plan a ticket belongs to, with its guests. */
 async function held(body){
  if(!admissionToken(body.ticket))throw gone();
  const hash=tokenHash(body.ticket);
  for(const plan of await plans(body.id)){
   const {item,data}=await read(plan);
   const ticket=data.tickets.find(ticket=>ticket.hash===hash);
   if(ticket)return {plan,item,data,ticket};
  }
  throw gone();
 }
 async function change(find,apply){
  for(let attempt=0;attempt<5;attempt++){
   const found=await find();
   const data=apply(found);
   if(!data||await write(found.plan,found.item,data))return found;
  }
  throw Error('Home is busy. Try again.');
 }
 return async function guests(body){
  if(body.action==='guest'){
   // One guest is added or withdrawn at a time, in the planner's own order, so a request stays small and none can be replayed.
   const one=[body.add,body.withdraw].filter(hash=>hash!==undefined);
   if(!only(body,['action','id','person','revision','add','withdraw','seal','sealProof','proof'])||!Number.isSafeInteger(body.revision)||body.revision<1||
    one.length!==1||!ticketHash(one[0])||!sealKey(body.seal)||!signedBy(body.person,body.sealProof,guestSealWords(body))||
    !signedBy(body.person,body.proof,guestWords(body)))throw Error('Invalid guest list');
   const previous=await change(async()=>{const plan=await own(body);return {plan,...await read(plan)}},({data})=>{
    if(body.revision<=data.revision)throw Object.assign(Error('This guest list has changed. Refresh and try again.'),{status:409,code:'guest-list-changed'});
    const others=data.tickets.filter(ticket=>ticket.hash!==one[0]);
    if(body.add&&others.length>=GUEST_LIMITS.perPlan)throw Error(`A planned room can have ${GUEST_LIMITS.perPlan} invitations.`);
    return {...data,revision:body.revision,seal:body.seal,sealProof:body.sealProof,
     tickets:body.add?[...others,data.tickets.find(ticket=>ticket.hash===body.add)??{hash:body.add}]:others};
   });
   if(body.withdraw&&previous.data.roomId)await retire(previous.data.roomId,planGuestKey(previous.plan),body.withdraw);
   return {saved:true};
  }
  if(body.action==='guest-replies'){
   if(!only(body,['action','id','person','atMs','proof'])||!Number.isSafeInteger(body.atMs)||Math.abs(body.atMs-now())>GUEST_LIMITS.askSkewMs||
    !signedBy(body.person,body.proof,guestRepliesWords(body)))throw Error('Invalid guest list');
   const {data}=await read(await own(body));
   return {revision:data.revision,...(data.roomId?{roomId:data.roomId}:{}),
    replies:data.tickets.filter(ticket=>ticket.reply).map(({hash,reply,repliedAtMs})=>({hash,reply,repliedAtMs}))};
  }
  if(body.action==='plan-room'){
   if(!only(body,['action','id','person','roomId','hostToken','proof'])||typeof body.roomId!=='string'||
    !signedBy(body.person,body.proof,planRoomWords(body)))throw Error('Invalid guest list');
   for(let attempt=0;attempt<5;attempt++){
    const plan=await own(body),{item,data}=await read(plan);
    const hashes=data.tickets.map(ticket=>ticket.hash);
    await adopt(body.roomId,body.hostToken,hashes,planGuestKey(plan),plan.atMs+keptMs);
    if(await write(plan,item,{...data,roomId:body.roomId}))return {saved:true,guests:hashes.length};
   }
   throw Error('Home is busy. Try again.');
  }
  if(body.action==='invitation'){
   if(!only(body,['action','id','ticket']))throw gone();
   const {plan,data,ticket}=await held(body);
   const {id,person,host,title,atMs,proof,invited}=plan;
   const roomId=data.roomId&&await roomFor(plan,data,ticket);
   return {plan:{id,person,host,title,atMs,proof,...(invited?{invited:true}:{})},seal:data.seal,sealProof:data.sealProof,
    replied:!!ticket.reply,...(roomId?{roomId}:{})};
  }
  if(!only(body,['action','id','ticket','reply'])||!sealedReply(body.reply))throw Error('Invalid reply');
  await change(()=>held(body),({data,ticket})=>({...data,
   tickets:data.tickets.map(saved=>saved===ticket?{...saved,reply:body.reply,repliedAtMs:now()}:saved)}));
  return {saved:true};
 };
}

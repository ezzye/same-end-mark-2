import {createHash,randomBytes} from 'node:crypto';

export const INVITE_LIMITS=Object.freeze({unused:64,kept:200});
export const tokenHash=token=>createHash('sha256').update(token).digest('hex');
export const admissionToken=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{43}$/.test(value);
export const viewerSessionHash=value=>admissionToken(value)?tokenHash(value):undefined;
const hashText=value=>typeof value==='string'?value:value?.toString('hex');

/** The page credential grants no current admission. The same response covers unknown and withdrawn links. */
export class RoomLinkUnavailableError extends Error {
 constructor(){super('This room link is unavailable.');this.status=403;this.code='link-unavailable';}
}

export class InvitationUsedError extends Error {
 constructor(){super('This invitation has been used. Ask the sharer for a new one.');this.code='invitation-used';this.status=403;}
}

export function invitationAccess(room,token,sessionHash){
 if(!admissionToken(token))return;
 const hash=tokenHash(token);
 const first=hashText(room.viewerHash)===hash;
 const invite=first?undefined:room.invites?.find(invite=>invite.hash===hash);
 if(!first&&!invite)return;
 const session=first?room.viewerInviteSession:invite.session;
 if(session===undefined)return 'unused';
 return sessionHash&&session===sessionHash?'returning':'used';
}

export function useInvitation(room,token,sessionHash){
 if(invitationAccess(room,token,sessionHash)!=='unused')return false;
 const session=sessionHash??'spent';
 const hash=tokenHash(token);
 if(hashText(room.viewerHash)===hash)room.viewerInviteSession=session;
 else room.invites=room.invites.map(invite=>invite.hash===hash?{...invite,session}:invite);
 return true;
}

// DynamoDB TTL and a closed host browser can leave expired, unused plan grants in a lasting room.
const retainedInvitations=(room,at)=>(room.invites??[]).filter(invite=>invite.session!==undefined||invite.untilMs===undefined||invite.untilMs>at);

export function personalInvitation(room,token,sessionHash){
 if(invitationAccess(room,token,sessionHash)!=='returning')return false;
 const hash=tokenHash(token);
 return !room.invites?.some(invite=>invite.hash===hash&&invite.post===true);
}

export function createInvitation(room,at=Date.now(),post=false){
 const invites=retainedInvitations(room,at);
 const unused=invites.filter(invite=>invite.session===undefined).length+Number(room.viewerInviteSession===undefined);
 if(unused>=INVITE_LIMITS.unused)throw Object.assign(new Error('This room already has 64 unused invitations. Share one you have already made, or ask new guests to follow.'),{status:409,code:'invitation-limit'});
 if(invites.length>=INVITE_LIMITS.kept-1){
  const retired=invites.findIndex(invite=>invite.session==='spent');
  if(retired<0)throw Object.assign(new Error('This room has used all its invitations. New guests can ask to follow.'),{status:409,code:'invitation-limit'});
  invites.splice(retired,1);
 }
 const token=randomBytes(32).toString('base64url');
 invites.push({hash:tokenHash(token),...(post?{post:true}:{})});
 room.invites=invites;
 return token;
}

/** Makes a planned room's guest tickets into this room's one-use invitations, and takes back unused ones that were withdrawn (ADR-138). */
export function adoptInvitations(room,hashes,plan,untilMs,at){
 const invites=retainedInvitations(room,at).filter(invite=>invite.plan!==plan||invite.session!==undefined||hashes.includes(invite.hash));
 if(hashes.includes(hashText(room.viewerHash))||invites.some(invite=>invite.plan!==plan&&hashes.includes(invite.hash)))
  throw Error('This invitation already belongs to another guest list. Create a fresh invitation.');
 const fresh=hashes.filter(hash=>!invites.some(invite=>invite.hash===hash));
 const unused=invites.filter(invite=>invite.session===undefined).length+Number(room.viewerInviteSession===undefined);
 if(unused+fresh.length>INVITE_LIMITS.unused||invites.length+fresh.length>INVITE_LIMITS.kept-1)
  throw Object.assign(new Error('This room has too many unused invitations to take your guests. Start a new room for them.'),{status:409,code:'invitation-limit'});
 room.invites=[...invites,...fresh.map(hash=>({hash,plan,untilMs}))];
 return fresh.length;
}

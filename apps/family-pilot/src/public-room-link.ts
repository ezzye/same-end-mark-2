import {CHAT_ROOM_PROFILE, ROOM_ID_PATTERN} from '../room-profile.mjs';
import {validSharedPost} from './shared-post-reference';

export const roomLinkEntryHelp = 'A link from the sharer admits one browser. A member’s link requires an approved follow.';

// A public directory identifier carries no authority. Never derive this URL
// from the current address, which may contain private invitation fragments.
export type PublicRoomRoute = {kind:'none'} | {kind:'invalid'} | {kind:'target';roomId:string};

export function publicRoomLink(roomId:string):string {
 if(!ROOM_ID_PATTERN.test(roomId)) throw new Error('Invalid public room identifier');
 const url=new URL('https://www.sameend.com/');
 url.searchParams.set('publicRoom',roomId);
 return url.href;
}

/** The public apex redirects to www. Treat a pasted apex link the same as opening it directly. */
export function roomEntryUrl(href:string,origin:string):URL {
 const url=new URL(href);
 if(url.origin===origin&&!url.username&&!url.password)return url;
 if(origin==='https://www.sameend.com'&&url.origin==='https://sameend.com'&&!url.username&&!url.password) {
  url.hostname='www.sameend.com';
  return url;
 }
 throw Error('Open this invitation in its original website.');
}

export function parsePublicRoomRoute(search:string,hash:string):PublicRoomRoute {
 const params=new URLSearchParams(search);
 if(!params.has('publicRoom')) return {kind:'none'};
 const values=params.getAll('publicRoom');
 if(values.length!==1||[...params.keys()].length!==1||hash||!ROOM_ID_PATTERN.test(values[0])) return {kind:'invalid'};
 return {kind:'target',roomId:values[0]};
}

/** Show an actionable reason only when supplied by the link service. */
export function roomInvitationLimit(error:unknown):string|undefined {
 if(!(error instanceof Error)||!('code' in error)||error.code!=='invitation-limit')return;
 const exhausted='This room has used all its invitations. New guests can ask to follow.';
 return error.message===exhausted?exhausted:'This room already has 64 unused invitations. Share one you already made, or try again once a friend joins.';
}
export function roomLinkPreparationMessage(error: unknown): string {
 if (error instanceof Error && error.message === 'Shared room links are disabled by the host')
  return 'The host has turned off member and post links. The host can enable new links in Room access.';
 return roomInvitationLimit(error)??'Could not prepare a room link. Try again.';
}

// The capability is deliberately in the fragment: it is not sent in HTTP requests or referrers.
export function directRoomLink(origin:string,roomId:string,capability:string,post?:string):string {
 if(!ROOM_ID_PATTERN.test(roomId)||!/^[A-Za-z0-9_-]{43}$/.test(capability)||post!==undefined&&!validSharedPost(post)) throw Error('Invalid room link');
 const url=new URL('/',origin);url.hash=new URLSearchParams({room:roomId,share:capability,...(post?{post}:{})}).toString();return url.href;
}
export function parseDirectRoomLink(hash:string):{roomId:string;capability:string;post?:string}|undefined {
 const p=new URLSearchParams(hash.startsWith('#')?hash.slice(1):hash);
 const keys=[...p.keys()];if((keys.length!==2&&keys.length!==3)||keys.filter(k=>k==='room').length!==1||keys.filter(k=>k==='share').length!==1||keys.some(k=>!['room','share','post'].includes(k))||keys.filter(k=>k==='post').length>1)return;
 const roomId=p.get('room')||'',capability=p.get('share')||'';
 const post=p.get('post');if(!ROOM_ID_PATTERN.test(roomId)||!/^[A-Za-z0-9_-]{43}$/.test(capability)||post!==null&&!validSharedPost(post))return;
 return {roomId,capability,...(post?{post}:{})};
}

export function privatePageLink(origin:string,roomId:string,sourceKey:string,viewerToken:string,post?:string) {
  if(!ROOM_ID_PATTERN.test(roomId)||![sourceKey,viewerToken].every(s=>/^[A-Za-z0-9_-]{43}$/.test(s))||post!==undefined&&!validSharedPost(post))throw Error('Invalid page link');
  const link=new URL('/',origin);
  link.hash=new URLSearchParams({page:'1',room:roomId,source:sourceKey,join:viewerToken,mode:CHAT_ROOM_PROFILE,...(post?{post}:{})}).toString();
  return link.href;
}

const SHORT_PAGE=/^#go=([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})(?:\.([a-f0-9]{16}))?$/;
/**
 * A page link short enough to send in a message: the room, the viewer's token and, for one post, the start of its
 * reference. The page's public key is left out. It is looked up when the link is opened and must hash to the room id.
 */
export function shortPageLink(origin:string,roomId:string,viewerToken:string,post?:string) {
  if(!ROOM_ID_PATTERN.test(roomId)||!/^[A-Za-z0-9_-]{43}$/.test(viewerToken)||post!==undefined&&!/^saved:[a-f0-9]{64}$/.test(post))throw Error('Invalid page link');
  return new URL('/',origin).href+'#go='+roomId+'.'+viewerToken+(post?'.'+post.slice(6,22):'');
}
export function parseShortPageLink(hash:string):{roomId:string;viewerToken:string;post?:string}|undefined {
  const m=SHORT_PAGE.exec(hash);
  if(!m||!ROOM_ID_PATTERN.test(m[1]))return;
  return {roomId:m[1],viewerToken:m[2],...(m[3]?{post:'saved:'+m[3]}:{})};
}
/** The short form of a full page invitation, for sending. Any other link is returned as it came. */
export function shortenPageLink(href:string) {
  try{
    const url=new URL(href),p=new URLSearchParams(url.hash.slice(1)),post=p.get('post')??undefined;
    const expected=['page','room','source','join','mode',...(post===undefined?[]:['post'])];
    if(!['https:','http:'].includes(url.protocol)||url.pathname!=='/'||url.search||url.username||url.password||
      [...p].length!==expected.length||expected.some(k=>p.getAll(k).length!==1)||
      p.get('page')!=='1'||p.get('mode')!==CHAT_ROOM_PROFILE||!/^[A-Za-z0-9_-]{43}$/.test(p.get('source')??''))return href;
    return shortPageLink(url.origin,p.get('room')??'',p.get('join')??'',post);
  }catch{return href;}
}

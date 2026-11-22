import {CHAT_ROOM_PROFILE, ROOM_ID_PATTERN} from '../room-profile.mjs';
import {validSharedPost} from './shared-post-reference';
// A public directory identifier carries no authority. Never derive this URL
// from the current address, which may contain private invitation fragments.
export type PublicRoomRoute = {kind:'none'} | {kind:'invalid'} | {kind:'target';roomId:string};

export function publicRoomLink(roomId:string):string {
 if(!ROOM_ID_PATTERN.test(roomId)) throw new Error('Invalid public room identifier');
 const url=new URL('https://www.sameend.com/');
 url.searchParams.set('publicRoom',roomId);
 return url.href;
}

export function parsePublicRoomRoute(search:string,hash:string):PublicRoomRoute {
 const params=new URLSearchParams(search);
 if(!params.has('publicRoom')) return {kind:'none'};
 const values=params.getAll('publicRoom');
 if(values.length!==1||[...params.keys()].length!==1||hash||!ROOM_ID_PATTERN.test(values[0])) return {kind:'invalid'};
 return {kind:'target',roomId:values[0]};
}

/** Show an actionable reason only when supplied by the link service. */
export function roomLinkPreparationMessage(error: unknown): string {
 if (error instanceof Error && error.message === 'Shared room links are disabled by the host')
  return 'The host has turned off member and post links. The host can enable new links in Room access.';
 return 'Could not prepare a room link. Try again.';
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

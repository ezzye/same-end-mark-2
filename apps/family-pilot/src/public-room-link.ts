// A public directory identifier carries no authority. Never derive this URL
// from the current address, which may contain private invitation fragments.
const ROOM_ID = /^(?:[A-Za-z0-9_-]{22}|(?:[0-9]|[12][0-9]|3[01])-[A-Za-z0-9_-]{22})$/;
export type PublicRoomRoute = {kind:'none'} | {kind:'invalid'} | {kind:'target';roomId:string};

export function publicRoomLink(roomId:string):string {
 if(!ROOM_ID.test(roomId)) throw new Error('Invalid public room identifier');
 const url=new URL('https://www.sameend.com/');
 url.searchParams.set('publicRoom',roomId);
 return url.href;
}

export function parsePublicRoomRoute(search:string,hash:string):PublicRoomRoute {
 const params=new URLSearchParams(search);
 if(!params.has('publicRoom')) return {kind:'none'};
 const values=params.getAll('publicRoom');
 if(values.length!==1||[...params.keys()].length!==1||hash||!ROOM_ID.test(values[0])) return {kind:'invalid'};
 return {kind:'target',roomId:values[0]};
}

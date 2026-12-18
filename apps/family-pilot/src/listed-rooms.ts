import {ROOM_ID_PATTERN} from '../room-profile.mjs';
import {stateOrder,roomState,type RoomState} from './home-people';
import {parsePublicRoomRoute,type PublicRoomRoute} from './public-room-link';

/** Only the anonymous GET /api/directory?includeAway=1 is a source of searchable listings.
 * Never pass the personalised Home collection, a link resolution or a POST response here. */
export type Listing = {
 roomId:string;
 title:string;
 description:string;
 host:string;
 state:RoomState;
 expiresAtMs?:number;
};

// Reject unexpected rows, including capabilities, follower handles and private-link cards.
// From the public wire format retain only the fields used for navigation, display and expiry.
const publicKeys=new Set(['roomId','title','description','host','person','personSeal','personProof',
 'followQuestion','participants','capacity','pageSource','expiresAtMs','availability','held','coverRevision']);
const text=(value:unknown,limit:number):value is string=>typeof value==='string'&&value.length<=limit&&
 !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(value)&&!/[#&?](?:host|join|share|source|invite|room|go|page)=/i.test(value);

export function publicListings(data:unknown,now:number):Listing[]{
 if(!data||typeof data!=='object'||!('rooms' in data)||!Array.isArray(data.rooms))throw Error('Invalid room directory');
 const rooms:Listing[]=[],seen=new Set<string>(),duplicates=new Set<string>();
 for(const row of data.rooms){
  if(!row||typeof row!=='object'||typeof row.roomId!=='string'||!ROOM_ID_PATTERN.test(row.roomId))continue;
  const {roomId,title,description,host,expiresAtMs,pageSource}=row;
  if(seen.has(roomId)){duplicates.add(roomId);continue}
  seen.add(roomId);
  if(!Object.keys(row).every(key=>publicKeys.has(key))||
    !text(title,80)||!title.trim()||!text(host,60)||!host.trim()||!text(description,400)||
    !Number.isSafeInteger(row.participants)||row.participants<0||!Number.isSafeInteger(row.capacity)||row.capacity<1||
    row.availability!==undefined&&row.availability!=='host-away'||row.held!==undefined&&row.held!==true)continue;
  if(pageSource===undefined?(!Number.isSafeInteger(expiresAtMs)||expiresAtMs<=now)
    :(expiresAtMs!==undefined||typeof pageSource!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(pageSource)))continue;
  rooms.push({roomId,title:title.trim(),host:host.trim(),description:description.trim()==='Join the conversation.'?'':description.trim(),
   state:roomState(row),...(expiresAtMs===undefined?{}:{expiresAtMs})});
 }
 return rooms.filter(room=>!duplicates.has(room.roomId)).sort((a,b)=>stateOrder[a.state]-stateOrder[b.state]||a.title.localeCompare(b.title));
}

const normalise=(s:string)=>s.normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').trim();
export function matchingListings(rooms:Listing[],query:string,now:number):Listing[]{
 const terms=normalise(query).split(/\s+/).filter(Boolean);
 return rooms.filter(room=>{
  if(room.expiresAtMs!==undefined&&room.expiresAtMs<=now)return false;
  const words=normalise([room.title,room.description,room.host].join(' '));
  return terms.every(term=>words.includes(term));
 });
}

export function listingRoute(search:string,hash:string):PublicRoomRoute{
 if(hash)return {kind:'invalid'};
 if(!search)return {kind:'none'};
 const route=parsePublicRoomRoute(search,'');
 return route.kind==='target'&&search==='?publicRoom='+route.roomId?route:{kind:'invalid'};
}

import {CHAT_ROOM_PROFILE} from '../room-profile.mjs';
import {standaloneRoomId} from '../room-storage-key.mjs';
const prefix='PAGE-DIRECTORY#';
export const pageDirectoryKey=id=>prefix+id;
export const pageInboxKey=id=>'PAGE-ASK#'+id;
export const pageFollowersKey=id=>'PAGE-FOLLOWERS#'+id;
export const listedPageId=key=>typeof key==='string'&&key.startsWith(prefix)&&standaloneRoomId(key.slice(prefix.length))?key.slice(prefix.length):null;
// Explicit public listing consent and separate revocable share credentials.
// Preserve generations on withdrawal so relisting cannot revive an old link.
const keys=['roomTitle','followQuestion','listing','directoryPerson','directoryIdentity','followersStored','listingGeneration','listedJoinHash','directJoinHash','directGeneration','directDisabled','undertakings','invites','viewerInviteSession','devices'];
export function directoryState(room) {
  return Object.fromEntries(keys.filter(key=>room[key]!==undefined).map(key=>[key,room[key]]));
}
export function restoreDirectory(room,state,followers,at=Date.now()) {
  for(const key of keys)delete room[key];
  delete room.followers;
  if(state)Object.assign(room,directoryState(state));
  if(followers?.expiresAtMs>at)room.followers=followers;
  return room;
}
export function offlinePage(record) {
  return {...record,profile:CHAT_ROOM_PROFILE,pageEpoch:true,pageOffline:true,started:true,expiresAtMs:0,members:{}};
}

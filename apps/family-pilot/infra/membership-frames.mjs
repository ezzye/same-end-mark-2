import {CONTROL_LIMIT_V2} from '../protocol-v2.mjs';

const fits=message=>Buffer.byteLength(JSON.stringify(message))<=CONTROL_LIMIT_V2;
const ROSTER_PAGE_SIZE=256;
const BINDING_PAGE_SIZE=64;

export function peerSummary({id,role,forwarding,roomChatVersion}){
 return {id,role,forwarding,...(roomChatVersion===1?{roomChatVersion:1}:{})};
}

export function welcomeFrames(message,{iceServers,paged}){
 const {peers,revision}=message;
 let welcome={...message,participants:peers.length+1};
 // Older cached clients cannot assemble pages. Deliver a compatible initial
 // roster where possible and follow it with the remaining membership deltas.
 if(fits(welcome))return [welcome];
 if(welcome.iceExpiresAtMs!==undefined){
  welcome={...welcome,iceServers};
  delete welcome.iceExpiresAtMs;
  if(fits(welcome))return [welcome];
 }
 if(!paged){
  const initial=peers.filter(peer=>peer.role==='host');
  const rest=peers.filter(peer=>peer.role!=='host');
  const legacy={...welcome,revision:Math.max(0,revision-1),peers:initial,participants:initial.length+1};
  if(!fits(legacy))throw Error('Welcome exceeds control limit');
  return [legacy,...rest.map(peer=>({type:'peer-joined',peer,revision}))];
 }
 return pagedRoster(welcome,'membership-page');
}

function pagedRoster(snapshot,type){
 const {peers,revision}=snapshot;
 const membershipPages=Math.ceil(peers.length/ROSTER_PAGE_SIZE);
 const envelope={...snapshot,peers:[],membershipPages};
 if(!fits(envelope))throw Error('Membership envelope exceeds control limit');
 return [envelope,...Array.from({length:membershipPages},(_,i)=>({
  type,revision,page:i+1,peers:peers.slice(i*ROSTER_PAGE_SIZE,(i+1)*ROSTER_PAGE_SIZE)
 }))];
}

export function membershipRefreshFrames(selfId,revision,peers,titleMetadata={}){
 const snapshot={type:'membership-refresh',selfId,revision,participants:peers.length+1,peers,...titleMetadata};
 return fits(snapshot)?[snapshot]:pagedRoster(snapshot,'membership-refresh-page');
}

export function bindingFrames(snapshot,paged){
 const {records}=snapshot;
 if(records.length<=BINDING_PAGE_SIZE)return [snapshot];
 if(!paged)return [{...snapshot,revision:BINDING_PAGE_SIZE,records:records.slice(0,BINDING_PAGE_SIZE)}];
 const pages=Math.ceil(records.length/BINDING_PAGE_SIZE);
 return Array.from({length:pages},(_,i)=>({...snapshot,type:'member-bindings-page',page:i+1,pages,records:records.slice(i*BINDING_PAGE_SIZE,(i+1)*BINDING_PAGE_SIZE)}));
}

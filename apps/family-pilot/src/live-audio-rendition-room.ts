import type {AudioRenditionProfile} from './live-audio-rendition-contract';

type SubscribeMessage={type:'live-audio-rendition-subscribe';version:2;profiles:AudioRenditionProfile[];priorityProfiles?:AudioRenditionProfile[]};
const PROFILES:AudioRenditionProfile[]=['aac96','aac48mono'];
const exact=(value:unknown,keys:string[])=>!!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
/** This helper tracks negotiated interest only: no signatures, availability or transfer ownership. */
export function createRenditionSubscriptions(){
 const peers=new Map<string,{hello:boolean;wanted:AudioRenditionProfile[]|undefined;priority:AudioRenditionProfile[]|undefined}>();let closed=false;
 const add=(id:string)=>{if(closed||!id||id.length>256||!peers.has(id)&&peers.size>=7)return false;if(!peers.has(id))peers.set(id,{hello:false,wanted:undefined,priority:undefined});return true};
 const hello=(id:string)=>{const peer=peers.get(id);if(closed||!peer)return false;peer.hello=true;return true};
 const receive=(id:string,value:unknown)=>{const peer=peers.get(id);if(closed||!peer?.hello)return false;const m=value as SubscribeMessage;
  if(!(exact(m,['type','version','profiles'])||exact(m,['type','version','profiles','priorityProfiles']))||m.type!=='live-audio-rendition-subscribe'||m.version!==2||!Array.isArray(m.profiles)||m.profiles.length<1||m.profiles.length>2||Object.keys(m.profiles).length!==m.profiles.length||m.profiles.some(p=>!PROFILES.includes(p))||new Set(m.profiles).size!==m.profiles.length)return false;
  if(m.priorityProfiles!==undefined&&(!Array.isArray(m.priorityProfiles)||m.priorityProfiles.length<1||m.priorityProfiles.length>2||Object.keys(m.priorityProfiles).length!==m.priorityProfiles.length||new Set(m.priorityProfiles).size!==m.priorityProfiles.length||m.priorityProfiles.some(p=>!m.profiles.includes(p))))return false;
  peer.wanted=[...m.profiles];peer.priority=[...(m.priorityProfiles??m.profiles)];return true;
 };
 const wants=(id:string,p:AudioRenditionProfile)=>{const peer=peers.get(id);return !closed&&!!peer?.hello&&!!peer.wanted?.includes(p)};
 const negotiated=(id:string)=>!closed&&!!peers.get(id)?.hello&&!!peers.get(id)?.wanted;
 const requested=(id:string)=>closed?[]:[...(peers.get(id)?.wanted??[])];
 const priority=(id:string)=>closed?[]:[...(peers.get(id)?.priority??[])];
 const reset=(id:string)=>{const peer=peers.get(id);if(peer){peer.hello=false;peer.wanted=undefined;peer.priority=undefined}};
 const remove=(id:string)=>{peers.delete(id)};
 const close=()=>{closed=true;peers.clear()};
 return {add,hello,receive,wants,negotiated,requested,priority,reset,remove,close};
}

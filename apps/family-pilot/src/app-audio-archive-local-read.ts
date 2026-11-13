import canonicalize from 'canonicalize';
import type {AudioArchiveStore} from './audio-archive-store';
import type {ArchiveGroup,ArchiveScope} from './audio-archive-contract';
import type {AudioTimebase} from './audio-mp4-timing';
import type {ObjectDescriptorV2} from './contracts-v2';
const same=(a:unknown,b:unknown)=>canonicalize(a)===canonicalize(b);
/** A local result is a capability only for this exact verified object and owner. */
export async function readOwnVerifiedArchiveObject(store:AudioArchiveStore,scope:ArchiveScope,expiresAtMs:number,group:ArchiveGroup,map:AudioTimebase,descriptor:ObjectDescriptorV2,signal:AbortSignal,current:()=>boolean){
 const valid=()=>{try{return !signal.aborted&&current()}catch{return false}};
 try{
  if(!valid())return undefined;
  const generation=await store.currentGeneration(scope);if(!valid())return undefined;
  const loaded=await store.loadVerified(scope,group,descriptor.sequence,generation,signal);if(!valid()||!loaded)return undefined;
  if(!same(loaded.record.group,group)||!same(loaded.record.map,map)||!same(loaded.object.descriptor,descriptor)||loaded.record.policy.roomExpiresAtMs!==expiresAtMs||loaded.record.policy.forward!=='members-until-expiry')return undefined;
  if(await store.currentGeneration(scope)!==generation||!valid())return undefined;
  return {bytes:loaded.object.bytes,current:valid,confirm:async()=>{try{if(!valid())return false;const again=await store.loadVerified(scope,group,descriptor.sequence,generation,signal);return !!again&&valid()&&same(again.record.group,group)&&same(again.record.map,map)&&same(again.object.descriptor,descriptor)&&again.record.policy.roomExpiresAtMs===expiresAtMs&&again.record.policy.forward==='members-until-expiry'}catch{return false}}};
 }catch{return undefined}
}

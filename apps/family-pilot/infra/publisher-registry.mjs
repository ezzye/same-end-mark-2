import {validatePublisherRecord} from '../publisher-contract.mjs';
export const PUBLISHER_LIMIT=8;
// A correctly signed decision can lose a race with time or membership.
// Distinguish that recoverable conflict from malformed or forged requests.
export class PublisherStaleDecision extends Error {}
const members=r=>r.members instanceof Map?[...r.members.values()]:Object.values(r.members);
export function publisherSnapshot(room,now){
 const records=Object.values(room.publisherRegistry?.records||{});
 return {type:'publisher-snapshot',revision:room.publisherRegistry?.revision||0,membershipRevision:room.membershipRevision||0,records,active:members(room).filter(m=>m.ready!==false&&m.sessionHash&&records.some(r=>r.member===m.sessionHash&&r.action==='grant')).map(m=>({member:m.sessionHash,peerId:m.id})),roomExpiresAtMs:room.expiresAtMs,asOfMs:now};
}
export function applyPublisherRecord(room,record,now){
 validatePublisherRecord(record,room.roomId,room.sourceKey,room.expiresAtMs);
 if(record.issuedAtMs>now||now-record.issuedAtMs>60000||record.expiresAtMs<=now)throw new PublisherStaleDecision('Stale publisher authority');
 const registry=room.publisherRegistry||{revision:0,records:{}};const previous=registry.records[record.member];
 if(record.generation!==(previous?.generation||0)+1)throw new PublisherStaleDecision('Stale publisher generation');
 if(!previous&&Object.keys(registry.records).length>=PUBLISHER_LIMIT)throw Error('Publisher registry full');
 if(previous&&previous.sourceKey!==record.sourceKey)throw Error('Publisher key rotation requires a new identity');
 if(record.action==='grant'){
  if(!members(room).some(m=>m.ready!==false&&m.role==='viewer'&&m.sessionHash===record.member))throw new PublisherStaleDecision('Publisher member unavailable');
  if(Object.values(registry.records).some(x=>x.member!==record.member&&x.sourceKey===record.sourceKey))throw Error('Publisher key already bound');
 }else if(!previous||previous.action!=='grant'||previous.sourceKey!==record.sourceKey)throw Error('No publisher grant');
 registry.records[record.member]=record;registry.revision++;room.publisherRegistry=registry;return registry.revision;
}

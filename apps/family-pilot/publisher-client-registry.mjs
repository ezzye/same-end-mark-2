import {publisherMayPublish,validatePublisherRecord,publisherPayload} from './publisher-contract.mjs';
// Only feed snapshots received directly from the authenticated coordinator.
// Live peer generation must come from the separately authenticated peer lifecycle.
export function createPublisherRegistry({roomId,ownerKey,roomExpiresAtMs,now=Date.now,monotonic=()=>performance.now(),isPeerCurrent,isSelfCurrent,maxAgeMs=30000}){
 if(typeof isPeerCurrent!=='function'||!Number.isFinite(maxAgeMs)||maxAgeMs<=0||maxAgeMs>30000)throw Error('Live peer and bounded freshness required');
 let revision=-1,membershipRevision=-1,membershipFloor=-1,snapshot=null,anchor=null,poisoned=false,departed=new Map(),pending=null,lastAsOf=-1;
 function clocks(){const wall=now(),mono=monotonic();if(!Number.isFinite(wall)||!Number.isFinite(mono)||anchor&&(wall<anchor.lastWall||mono<anchor.lastMono)){poisoned=true;snapshot=null;return null}if(anchor){anchor.lastWall=wall;anchor.lastMono=mono}return {wall,mono}}
 function elapsed(c){return Math.max(c.wall-anchor.wall,c.mono-anchor.mono)}
 function observe(rev){if(!Number.isSafeInteger(rev)||rev<0)throw Error('Invalid membership revision');membershipFloor=Math.max(membershipFloor,rev)}
 return {
  beginSync(){const c=clocks();if(!c||poisoned)throw Error('Clock rollback');const nonce=btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/=+$/,'').replace(/\+/g,'-').replace(/\//g,'_');pending={nonce,wall:c.wall,mono:c.mono};return {type:'publisher-sync',nonce};},
  reconcile(value){
   const c=clocks();if(!c||poisoned)throw Error('Clock rollback');
   if(!value||value.type!=='publisher-snapshot'||!Number.isSafeInteger(value.revision)||value.revision<0||!Number.isSafeInteger(value.membershipRevision)||value.membershipRevision<0||!Number.isSafeInteger(value.asOfMs)||value.asOfMs<0||value.roomExpiresAtMs!==roomExpiresAtMs||!Array.isArray(value.records)||value.records.length>8||!Array.isArray(value.active)||value.active.length>8)throw Error('Invalid publisher snapshot');
   if(value.revision<revision||value.membershipRevision<membershipRevision||value.membershipRevision<membershipFloor||value.asOfMs<lastAsOf)return false;
   const records=new Map(),keys=new Set(),peers=new Set(),identities=new Set();
   for(const r of value.records){validatePublisherRecord(r,roomId,ownerKey,roomExpiresAtMs);if(records.has(r.member)||keys.has(r.sourceKey))throw Error('Duplicate publisher authority');records.set(r.member,structuredClone(r));keys.add(r.sourceKey)}
   for(const x of value.active){if(!x||Object.keys(x).sort().join(',')!=='member,peerId'||!/^[a-f0-9]{64}$/.test(x.member)||typeof x.peerId!=='string'||!x.peerId||x.peerId.length>128||peers.has(x.peerId)||identities.has(x.member)||!records.has(x.member)||records.get(x.member).action!=='grant')throw Error('Invalid peer binding');peers.add(x.peerId);identities.add(x.member)}
   for(const [peer,leaveRev] of departed)if(value.membershipRevision>=leaveRev&&peers.has(peer))throw Error('Departed peer in snapshot');
   if(snapshot&&value.revision===revision&&value.membershipRevision===membershipRevision&&JSON.stringify([value.records,value.active])!==JSON.stringify([snapshot.records,snapshot.active]))throw Error('Conflicting snapshot');
   // Only a nonce-correlated response refreshes the lease. Charge the entire
   // request round trip against expiry and the freshness window.
   if(value.syncNonce!==undefined){
    if(!pending||value.syncNonce!==pending.nonce)throw Error('Unmatched publisher sync');
    if(c.wall<pending.wall||c.mono<pending.mono){poisoned=true;pending=null;snapshot=null;throw Error('Clock rollback')}
    const roundTrip=Math.max(c.wall-pending.wall,c.mono-pending.mono);pending=null;
    if(roundTrip<0||roundTrip>=maxAgeMs)throw Error('Publisher sync timed out');
    const estimated=anchor?anchor.serverAt+elapsed(c):value.asOfMs;
    const serverAt=Math.max(value.asOfMs+roundTrip,estimated);
    anchor={wall:c.wall-roundTrip,mono:c.mono-roundTrip,lastWall:c.wall,lastMono:c.mono,serverAt:serverAt-roundTrip,syncAsOf:value.asOfMs};
   }else if(!anchor)throw Error('Publisher sync required');
   lastAsOf=value.asOfMs;
   for(const [peer,leaveRev] of departed)if(value.membershipRevision>=leaveRev)departed.delete(peer);
   revision=value.revision;membershipRevision=value.membershipRevision;membershipFloor=Math.max(membershipFloor,membershipRevision);snapshot=structuredClone(value);return true;
  },
  mayPublish({member,sourceKey,generation,peerId,peerGeneration}){const c=clocks();if(!c||poisoned||!snapshot||!anchor||elapsed(c)>=maxAgeMs||departed.has(peerId)||!Number.isSafeInteger(peerGeneration)||!isPeerCurrent(peerId,member,peerGeneration))return false;const binding=snapshot.active.find(x=>x.peerId===peerId);const record=snapshot.records.find(x=>x.member===member);return !!binding&&publisherMayPublish(record,{roomId,ownerKey,roomExpiresAtMs,member,sourceKey,generation,peerMember:binding.member,now:anchor.serverAt+elapsed(c)});},
  // Displaying an already admitted signed reading does not require a live
  // publisher peer. It does require a fresh coordinator grant and a snapshot
  // at least as recent as the last observed membership change.
  mayDisplayAccepted({member,sourceKey,generation}){
   const c=clocks();
   if(!c||poisoned||!snapshot||!anchor||membershipRevision<membershipFloor)return false;
   const age=elapsed(c),at=anchor.serverAt+age;
   if(age>=maxAgeMs||at>=roomExpiresAtMs)return false;
   // reconcile verifies every signature before taking a private snapshot. A
   // feed render can consult the same record for many already received clips.
   const record=snapshot.records.find(r=>r.member===member);
   return !!record&&record.action==='grant'&&record.sourceKey===sourceKey&&record.generation===generation&&
    record.issuedAtMs<=at&&at<record.expiresAtMs;
  },
  mayPublishSelf({member,sourceKey,generation,peerId,sessionGeneration}){const c=clocks();if(!c||poisoned||!snapshot||!anchor||elapsed(c)>=maxAgeMs||departed.has(peerId)||typeof isSelfCurrent!=='function'||!Number.isSafeInteger(sessionGeneration)||!isSelfCurrent(peerId,member,sessionGeneration))return false;const binding=snapshot.active.find(x=>x.peerId===peerId);const record=snapshot.records.find(x=>x.member===member);return !!binding&&publisherMayPublish(record,{roomId,ownerKey,roomExpiresAtMs,member,sourceKey,generation,peerMember:binding.member,now:anchor.serverAt+elapsed(c)});},
  selfGrantRemaining({member,sourceKey,generation,peerId,sessionGeneration}){
   if(!this.mayPublishSelf({member,sourceKey,generation,peerId,sessionGeneration}))return 0;
   const c=clocks(),record=snapshot?.records.find(r=>r.member===member&&r.sourceKey===sourceKey&&r.generation===generation);
   return c&&record&&anchor?Math.max(0,Math.min(record.expiresAtMs,roomExpiresAtMs)-(anchor.serverAt+elapsed(c))):0;
  },
  // Sign and hand off immediately. Coordinator CAS and its 60-second issue-time
  // check remain authoritative if membership or network state changes in transit.
  async submitOwnerRecord({member,sourceKey,action,durationMs,ownerGeneration,isOwnerCurrent,targetPeerId,targetPeerGeneration,sign,submit}){
   const c=clocks();if(!c||poisoned||!snapshot||!anchor||elapsed(c)>=Math.min(maxAgeMs,25000)||membershipRevision<membershipFloor||typeof isOwnerCurrent!=='function'||!Number.isSafeInteger(ownerGeneration)||!isOwnerCurrent(ownerGeneration)||typeof sign!=='function'||typeof submit!=='function')throw Error('Fresh owner authority required');
   if(!/^[a-f0-9]{64}$/.test(member)||typeof sourceKey!=='string'||!['grant','revoke'].includes(action)||!Number.isSafeInteger(durationMs)||durationMs<=0||durationMs>4*3600000)throw Error('Invalid publisher request');
   const previous=snapshot.records.find(r=>r.member===member);
   if(previous&&previous.sourceKey!==sourceKey||!previous&&snapshot.records.length>=8||snapshot.records.some(r=>r.member!==member&&r.sourceKey===sourceKey))throw Error('Publisher source conflict');
   if(action==='revoke'&&(!previous||previous.action!=='grant'))throw Error('No publisher grant');
   if(action==='grant'&&(typeof targetPeerId!=='string'||!Number.isSafeInteger(targetPeerGeneration)||!isPeerCurrent(targetPeerId,member,targetPeerGeneration)))throw Error('Publisher session unavailable');
   const issuedAtMs=anchor.syncAsOf,expiresAtMs=Math.min(roomExpiresAtMs,issuedAtMs+durationMs),generation=(previous?.generation||0)+1;
   if(expiresAtMs<=anchor.serverAt+elapsed(c)||generation>1000000)throw Error('Publisher grant would already expire');
   const unsigned={version:'semk2-publisher/1',roomId,member,sourceKey,generation,action,issuedAtMs,expiresAtMs};
   const capturedSnapshot=snapshot,capturedAnchor=anchor,capturedFloor=membershipFloor,signature=await sign(publisherPayload(unsigned));
   const after=clocks();if(!after||poisoned||snapshot!==capturedSnapshot||anchor!==capturedAnchor||membershipFloor!==capturedFloor||elapsed(after)>=Math.min(maxAgeMs,25000)||!isOwnerCurrent(ownerGeneration)||action==='grant'&&!isPeerCurrent(targetPeerId,member,targetPeerGeneration)||expiresAtMs<=anchor.serverAt+elapsed(after))throw Error('Publisher authority changed while signing');
   const record={...unsigned,signature};validatePublisherRecord(record,roomId,ownerKey,roomExpiresAtMs);return submit({type:'publisher-authority',record});
  },
  peerLeft(peerId,revision){observe(revision);if(typeof peerId!=='string'||!peerId||peerId.length>128)throw Error('Invalid peer');if(!departed.has(peerId)&&departed.size>=8){snapshot=null;poisoned=true;throw Error('Membership fence capacity exceeded')}departed.set(peerId,Math.max(departed.get(peerId)||0,revision));},
  membershipChanged(revision){observe(revision);},
  clear(){snapshot=null;pending=null;}
 };
}

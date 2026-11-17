import {ROOM_LIFETIME_MS} from '../room-lifetime.mjs';
import {publisherMayPublish} from '../publisher-contract.mjs';
import {validatePublisherPostCommit,validatePublisherCaptionCommit,validatePublisherRenditionCommit,validatePublisherAudioCommit,validatePublisherStillCommit} from '../publisher-post-contract.mjs';

// Metadata-only authority ledger. The caller must atomically commit the
// modified room using its existing room-version CAS. This module does not
// expose a socket, HTTP route, tracker snapshot or grant admission to peers.
export const PUBLISHER_POST_LIMIT=64;
export const PUBLISHER_POST_MEMBER_LIMIT=32;
export const PUBLISHER_POST_MAX_RETAIN_MS=ROOM_LIFETIME_MS;
const integer=n=>Number.isSafeInteger(n)&&n>=0;
const members=room=>room.members instanceof Map?[...room.members.values()]:Object.values(room.members||{});
const authenticated=(room,peerId)=>members(room).find(m=>m?.id===peerId&&m.ready!==false&&['host','viewer'].includes(m.role));
function roomCurrent(room,now){if(!room||!integer(now)||!integer(room.expiresAtMs)||now>=room.expiresAtMs)throw Error('Room expired');}
const key=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s)&&'AEIMQUYcgkosw048'.includes(s[42]);
function validLedger(ledger,room){
 if(!ledger||!integer(ledger.revision)||!integer(ledger.observedAtMs)||ledger.revision>=Number.MAX_SAFE_INTEGER||!Array.isArray(ledger.entries)||ledger.entries.length>PUBLISHER_POST_LIMIT)return false;
 const ids=new Set(),counts=new Map(),byMember=new Map(),bySource=new Map();for(const e of ledger.entries){
  if(!e||typeof e!=='object'||Array.isArray(e)||Object.keys(e).sort().join(',')!=='cardSha256,clipId,committedAtMs,expiresAtMs,generation,member,sourceKey'||typeof e.member!=='string'||!/^[a-f0-9]{64}$/.test(e.member)||!key(e.sourceKey)||!key(e.clipId)||typeof e.cardSha256!=='string'||!/^[a-f0-9]{64}$/.test(e.cardSha256)||!integer(e.generation)||e.generation<1||e.generation>1000000||!integer(e.committedAtMs)||!integer(e.expiresAtMs)||e.committedAtMs>=e.expiresAtMs||e.expiresAtMs>room.expiresAtMs||e.expiresAtMs-e.committedAtMs>PUBLISHER_POST_MAX_RETAIN_MS||ids.has(e.clipId))return false;if(e.committedAtMs>ledger.observedAtMs||e.sourceKey===room.sourceKey||byMember.has(e.member)&&byMember.get(e.member)!==e.sourceKey||bySource.has(e.sourceKey)&&bySource.get(e.sourceKey)!==e.member)return false;byMember.set(e.member,e.sourceKey);bySource.set(e.sourceKey,e.member);ids.add(e.clipId);counts.set(e.member,(counts.get(e.member)||0)+1);if(counts.get(e.member)>PUBLISHER_POST_MEMBER_LIMIT)return false;
 }
 const captions=ledger.captions??[];if(!Array.isArray(captions)||captions.length>ledger.entries.length)return false;
 const seenCaptions=new Set();for(const c of captions){if(!c||Object.keys(c).sort().join(',')!=='captionSha256,clipId'||!key(c.clipId)||typeof c.captionSha256!=='string'||!/^[a-f0-9]{64}$/.test(c.captionSha256)||seenCaptions.has(c.clipId)||!ids.has(c.clipId))return false;seenCaptions.add(c.clipId)}
 const renditions=ledger.renditions??[];if(!Array.isArray(renditions)||renditions.length>ledger.entries.length)return false;const seenRenditions=new Set();for(const r of renditions){if(!r||Object.keys(r).sort().join(',')!=='clipId,renditionSha256'||!ids.has(r.clipId)||seenRenditions.has(r.clipId)||typeof r.renditionSha256!=='string'||!/^[a-f0-9]{64}$/.test(r.renditionSha256))return false;seenRenditions.add(r.clipId)}
 const ladder=ledger.renditionsV2??[];if(!Array.isArray(ladder)||ladder.length>ledger.entries.length*3)return false;
 const slots=new Set();for(const r of ladder){const k=JSON.stringify([r?.clipId,r?.profile]);if(!r||Object.keys(r).sort().join(',')!=='clipId,profile,renditionSha256'||!ids.has(r.clipId)||!['tiny','small','medium'].includes(r.profile)||typeof r.renditionSha256!=='string'||!/^[a-f0-9]{64}$/.test(r.renditionSha256)||slots.has(k)||r.profile==='small'&&seenRenditions.has(r.clipId))return false;slots.add(k)}
 const audio=ledger.audio??[];if(!Array.isArray(audio)||audio.length>ledger.entries.length)return false;const seenAudio=new Set();for(const a of audio){if(!a||Object.keys(a).sort().join(',')!=='audioSha256,clipId'||!ids.has(a.clipId)||seenAudio.has(a.clipId)||typeof a.audioSha256!=='string'||!/^[a-f0-9]{64}$/.test(a.audioSha256))return false;seenAudio.add(a.clipId)}for(const name of ['stillsPrimary','stillsExtra']){const list=ledger[name]??[];if(!Array.isArray(list)||list.length>ledger.entries.length)return false;const seen=new Set();for(const a of list){if(!a||Object.keys(a).sort().join(',')!=='clipId,stillSha256'||!ids.has(a.clipId)||seen.has(a.clipId)||typeof a.stillSha256!=='string'||!/^[a-f0-9]{64}$/.test(a.stillSha256))return false;seen.add(a.clipId)}}return true;
}

/** Atomically persist this mutation with the rest of the room, or discard it.
 * Current-grant and session checks happen before any state mutation. An exact
 * retry while still authorised is idempotent. Committed entries outlive a later
 * publisher departure, grant expiry or revocation, but not their own expiry or
 * the room expiry. None of this creates a new publisher or proves media exists. */
export function commitPublisherPost(room,peerId,proof,now){
 roomCurrent(room,now);validatePublisherPostCommit(proof,room.roomId,room.expiresAtMs);
 const peer=authenticated(room,peerId),grant=room.publisherRegistry?.records?.[proof.member];
 if(!peer||peer.role!=='viewer'||peer.sessionHash!==proof.member||!publisherMayPublish(grant,{roomId:room.roomId,ownerKey:room.sourceKey,roomExpiresAtMs:room.expiresAtMs,member:proof.member,sourceKey:proof.sourceKey,generation:proof.generation,peerMember:peer.sessionHash,now}))throw Error('Current publisher authority required');
 if(proof.expiresAtMs<=now||proof.expiresAtMs-now>PUBLISHER_POST_MAX_RETAIN_MS)throw Error('Invalid publisher post expiry');
 const old=room.publisherPostIndex??{revision:0,observedAtMs:0,entries:[]};if(!validLedger(old,room))throw Error('Publisher post index unavailable');if(old.observedAtMs>now||old.entries.some(entry=>entry.committedAtMs>now))throw Error('Publisher post clock rollback');
 const entries=old.entries.filter(item=>item.expiresAtMs>now),existing=entries.find(item=>item.clipId===proof.clipId);
 if(existing){if(existing.member===proof.member&&existing.sourceKey===proof.sourceKey&&existing.generation===proof.generation&&existing.cardSha256===proof.cardSha256&&existing.expiresAtMs===proof.expiresAtMs){room.publisherPostIndex={renditionsV2:(old.renditionsV2??[]).filter(c=>entries.some(e=>e.clipId===c.clipId)),stillsPrimary:(old.stillsPrimary??[]).filter(c=>entries.some(e=>e.clipId===c.clipId)),stillsExtra:(old.stillsExtra??[]).filter(c=>entries.some(e=>e.clipId===c.clipId)),revision:old.revision+(entries.length!==old.entries.length?1:0),observedAtMs:now,entries,captions:(old.captions??[]).filter(c=>entries.some(e=>e.clipId===c.clipId)),renditions:(old.renditions??[]).filter(c=>entries.some(e=>e.clipId===c.clipId)),audio:(old.audio??[]).filter(c=>entries.some(e=>e.clipId===c.clipId))};return {entry:{...existing},revision:room.publisherPostIndex.revision,inserted:false}};throw Error('Publisher post identity conflict')}
 if(entries.length>=PUBLISHER_POST_LIMIT||entries.filter(x=>x.member===proof.member).length>=PUBLISHER_POST_MEMBER_LIMIT)throw Error('Publisher post index full');
 const entry={member:proof.member,sourceKey:proof.sourceKey,generation:proof.generation,clipId:proof.clipId,cardSha256:proof.cardSha256,expiresAtMs:proof.expiresAtMs,committedAtMs:now};
 room.publisherPostIndex={renditionsV2:(old.renditionsV2??[]).filter(c=>entries.some(e=>e.clipId===c.clipId)),stillsPrimary:(old.stillsPrimary??[]).filter(c=>entries.some(e=>e.clipId===c.clipId)),stillsExtra:(old.stillsExtra??[]).filter(c=>entries.some(e=>e.clipId===c.clipId)),revision:old.revision+1,observedAtMs:now,entries:[...entries,entry],captions:(old.captions??[]).filter(c=>entries.some(e=>e.clipId===c.clipId)),renditions:(old.renditions??[]).filter(c=>entries.some(e=>e.clipId===c.clipId)),audio:(old.audio??[]).filter(c=>entries.some(e=>e.clipId===c.clipId))};
 return {entry:{...entry},revision:old.revision+1,inserted:true};
}

/** Read only from an authenticated, currently admitted room connection. */
export function readPublisherPostIndex(room,peerId,now,includeCaptions=false,includeRenditions=false,includeAudio=false,includeStills=undefined){
 roomCurrent(room,now);if(!authenticated(room,peerId))throw Error('Room membership required');
 const index=room.publisherPostIndex??{revision:0,observedAtMs:0,entries:[]};if(!validLedger(index,room))throw Error('Publisher post index unavailable');if(index.observedAtMs>now||index.entries.some(entry=>entry.committedAtMs>now))throw Error('Publisher post clock rollback');
 const entries=index.entries.filter(entry=>entry.expiresAtMs>now);const revision=index.revision+(entries.length!==index.entries.length?1:0);const captions=(index.captions??[]).filter(c=>entries.some(e=>e.clipId===c.clipId));const renditions=(index.renditions??[]).filter(c=>entries.some(e=>e.clipId===c.clipId));const audio=(index.audio??[]).filter(c=>entries.some(e=>e.clipId===c.clipId));room.publisherPostIndex={renditionsV2:(index.renditionsV2??[]).filter(c=>entries.some(e=>e.clipId===c.clipId)),stillsPrimary:(index.stillsPrimary??[]).filter(c=>entries.some(e=>e.clipId===c.clipId)),stillsExtra:(index.stillsExtra??[]).filter(c=>entries.some(e=>e.clipId===c.clipId)),revision,observedAtMs:now,entries,captions,renditions,audio};
 return {revision,roomExpiresAtMs:room.expiresAtMs,asOfMs:now,entries:entries.map(entry=>({...entry})),...(includeCaptions?{captions:captions.map(c=>({...c}))}:{}),...(includeRenditions===true?{renditions:renditions.map(c=>({...c}))}:{}),...(['ladder-tiny/2','ladder-small/2','ladder-medium/2'].includes(includeRenditions)?{renditionsV2:room.publisherPostIndex.renditionsV2.filter(c=>includeRenditions===`ladder-${c.profile}/2`).map(c=>({clipId:c.clipId,renditionSha256:c.renditionSha256}))}:{}),...(includeAudio?{audio:audio.map(c=>({...c}))}:{}),...(includeStills?{stills:(room.publisherPostIndex[includeStills==='primary'?'stillsPrimary':'stillsExtra']).map(c=>({...c}))}:{})};
}

/** Old clients understand at most eight entries per publisher. Keep the
 * newest entries for those clients without changing the durable index. */
export function publisherPostSnapshotFor(snapshot,perSource){
 if(perSource===PUBLISHER_POST_MEMBER_LIMIT)return snapshot;
 const counts=new Map(),chosen=[];for(let i=snapshot.entries.length-1;i>=0;i--){const e=snapshot.entries[i],count=counts.get(e.member)||0;if(count<8){chosen.push(e);counts.set(e.member,count+1)}}
 const entries=chosen.reverse(),ids=new Set(entries.map(e=>e.clipId));return {...snapshot,entries,...(snapshot.captions?{captions:snapshot.captions.filter(c=>ids.has(c.clipId))}:{}),...(snapshot.renditions?{renditions:snapshot.renditions.filter(c=>ids.has(c.clipId))}:{}),...(snapshot.renditionsV2?{renditionsV2:snapshot.renditionsV2.filter(c=>ids.has(c.clipId))}:{}),...(snapshot.audio?{audio:snapshot.audio.filter(c=>ids.has(c.clipId))}:{}),...(snapshot.stills?{stills:snapshot.stills.filter(c=>ids.has(c.clipId))}:{})};
}

/** Only the current author can commit a caption for an already committed parent. */
export function commitPublisherCaption(room,peerId,proof,now){
 roomCurrent(room,now);validatePublisherCaptionCommit(proof,room.roomId,room.expiresAtMs);
 const peer=authenticated(room,peerId),grant=room.publisherRegistry?.records?.[proof.member],index=room.publisherPostIndex;
 if(!peer||peer.role!=='viewer'||peer.sessionHash!==proof.member||!publisherMayPublish(grant,{roomId:room.roomId,ownerKey:room.sourceKey,roomExpiresAtMs:room.expiresAtMs,member:proof.member,sourceKey:proof.sourceKey,generation:proof.generation,peerMember:peer.sessionHash,now})||!validLedger(index,room)||index.observedAtMs>now)throw Error('Current publisher authority required');
 const parent=index.entries.find(e=>e.clipId===proof.clipId);if(!parent||parent.member!==proof.member||parent.sourceKey!==proof.sourceKey||parent.generation!==proof.generation||parent.cardSha256!==proof.cardSha256||parent.expiresAtMs!==proof.expiresAtMs||now>=parent.expiresAtMs)throw Error('Committed parent required');
 const entries=index.entries.filter(e=>e.expiresAtMs>now),captions=(index.captions??[]).filter(c=>entries.some(e=>e.clipId===c.clipId)),old=captions.find(c=>c.clipId===proof.clipId);
 if(old&&old.captionSha256!==proof.captionSha256)throw Error('Caption commitment conflict');
 if(!old)captions.push({clipId:proof.clipId,captionSha256:proof.captionSha256});
 const changed=!old||entries.length!==index.entries.length;room.publisherPostIndex={renditionsV2:(index.renditionsV2??[]).filter(c=>entries.some(e=>e.clipId===c.clipId)),stillsPrimary:(index.stillsPrimary??[]).filter(c=>entries.some(e=>e.clipId===c.clipId)),stillsExtra:(index.stillsExtra??[]).filter(c=>entries.some(e=>e.clipId===c.clipId)),revision:index.revision+(changed?1:0),observedAtMs:now,entries,captions,renditions:(index.renditions??[]).filter(c=>entries.some(e=>e.clipId===c.clipId)),audio:(index.audio??[]).filter(c=>entries.some(e=>e.clipId===c.clipId))};return {revision:room.publisherPostIndex.revision,inserted:!old};
}

/** Commit one exact signed rendition digest under an existing parent grant. */
export function commitPublisherRendition(room,peerId,proof,now){
 roomCurrent(room,now);
 validatePublisherRenditionCommit(proof,room.roomId,room.expiresAtMs);
 const peer=authenticated(room,peerId);
 const grant=room.publisherRegistry?.records?.[proof.member];
 const index=room.publisherPostIndex;
 const authority={roomId:room.roomId,ownerKey:room.sourceKey,roomExpiresAtMs:room.expiresAtMs,
  member:proof.member,sourceKey:proof.sourceKey,generation:proof.generation,peerMember:peer?.sessionHash,now};
 if(!peer||peer.role!=='viewer'||peer.sessionHash!==proof.member||
    !publisherMayPublish(grant,authority)||!validLedger(index,room)||index.observedAtMs>now)
  throw Error('Current publisher authority required');
 const parent=index.entries.find(e=>e.clipId===proof.clipId);
 if(!parent||parent.member!==proof.member||parent.sourceKey!==proof.sourceKey||
    parent.generation!==proof.generation||parent.cardSha256!==proof.cardSha256||
    parent.expiresAtMs!==proof.expiresAtMs||now>=parent.expiresAtMs)
  throw Error('Committed parent required');
 const entries=index.entries.filter(e=>e.expiresAtMs>now);
 const renditions=(index.renditions??[]).filter(r=>entries.some(e=>e.clipId===r.clipId));
 const v2=proof.version==='semk2-source-rendition/2';
 const ladder=(index.renditionsV2??[]).filter(r=>entries.some(e=>e.clipId===r.clipId));
 const old=v2?ladder.find(r=>r.clipId===proof.clipId&&r.profile===proof.profile):renditions.find(r=>r.clipId===proof.clipId);
 if(v2&&proof.profile==='small'&&renditions.some(r=>r.clipId===proof.clipId)||!v2&&ladder.some(r=>r.clipId===proof.clipId&&r.profile==='small'))throw Error('Rendition commitment conflict');
 if(old&&old.renditionSha256!==proof.renditionSha256)throw Error('Rendition commitment conflict');
 if(!old){if(v2)ladder.push({clipId:proof.clipId,profile:proof.profile,renditionSha256:proof.renditionSha256});else renditions.push({clipId:proof.clipId,renditionSha256:proof.renditionSha256})}
 const changed=!old||entries.length!==index.entries.length;
 const captions=(index.captions??[]).filter(c=>entries.some(e=>e.clipId===c.clipId));
 room.publisherPostIndex={renditionsV2:ladder,stillsPrimary:(index.stillsPrimary??[]).filter(c=>entries.some(e=>e.clipId===c.clipId)),stillsExtra:(index.stillsExtra??[]).filter(c=>entries.some(e=>e.clipId===c.clipId)),revision:index.revision+(changed?1:0),observedAtMs:now,entries,renditions,captions,audio:(index.audio??[]).filter(c=>entries.some(e=>e.clipId===c.clipId))};
 return {revision:room.publisherPostIndex.revision,inserted:!old};
}

/** Commit one exact signed audio asset under the committed parent. */
export function commitPublisherAudio(room,peerId,proof,now){
 roomCurrent(room,now);
 validatePublisherAudioCommit(proof,room.roomId,room.expiresAtMs);
 const peer=authenticated(room,peerId);
 const grant=room.publisherRegistry?.records?.[proof.member];
 const index=room.publisherPostIndex;
 const authority={roomId:room.roomId,ownerKey:room.sourceKey,roomExpiresAtMs:room.expiresAtMs,
  member:proof.member,sourceKey:proof.sourceKey,generation:proof.generation,peerMember:peer?.sessionHash,now};
 if(!peer||peer.role!=='viewer'||peer.sessionHash!==proof.member||
    !publisherMayPublish(grant,authority)||!validLedger(index,room)||index.observedAtMs>now)
  throw Error('Current publisher authority required');
 const parent=index.entries.find(e=>e.clipId===proof.clipId);
 if(!parent||parent.member!==proof.member||parent.sourceKey!==proof.sourceKey||
    parent.generation!==proof.generation||parent.cardSha256!==proof.cardSha256||
    parent.expiresAtMs!==proof.expiresAtMs||now>=parent.expiresAtMs)
  throw Error('Committed parent required');
 const entries=index.entries.filter(e=>e.expiresAtMs>now);
 const audio=(index.audio??[]).filter(r=>entries.some(e=>e.clipId===r.clipId));
 const old=audio.find(r=>r.clipId===proof.clipId);
 if(old&&old.audioSha256!==proof.audioSha256)throw Error('Audio commitment conflict');
 if(!old)audio.push({clipId:proof.clipId,audioSha256:proof.audioSha256});
 const changed=!old||entries.length!==index.entries.length;
 const captions=(index.captions??[]).filter(c=>entries.some(e=>e.clipId===c.clipId));
 room.publisherPostIndex={renditionsV2:(index.renditionsV2??[]).filter(c=>entries.some(e=>e.clipId===c.clipId)),stillsPrimary:(index.stillsPrimary??[]).filter(c=>entries.some(e=>e.clipId===c.clipId)),stillsExtra:(index.stillsExtra??[]).filter(c=>entries.some(e=>e.clipId===c.clipId)),revision:index.revision+(changed?1:0),observedAtMs:now,entries,audio,captions,renditions:(index.renditions??[]).filter(c=>entries.some(e=>e.clipId===c.clipId))};
 return {revision:room.publisherPostIndex.revision,inserted:!old};
}

/** Commit one exact signed stills asset under the committed parent. */
export function commitPublisherStill(room,peerId,proof,now){
 roomCurrent(room,now);
 validatePublisherStillCommit(proof,room.roomId,room.expiresAtMs);
 const peer=authenticated(room,peerId);
 const grant=room.publisherRegistry?.records?.[proof.member];
 const index=room.publisherPostIndex;
 const authority={roomId:room.roomId,ownerKey:room.sourceKey,roomExpiresAtMs:room.expiresAtMs,
  member:proof.member,sourceKey:proof.sourceKey,generation:proof.generation,peerMember:peer?.sessionHash,now};
 if(!peer||peer.role!=='viewer'||peer.sessionHash!==proof.member||
    !publisherMayPublish(grant,authority)||!validLedger(index,room)||index.observedAtMs>now)
  throw Error('Current publisher authority required');
 const parent=index.entries.find(e=>e.clipId===proof.clipId);
 if(!parent||parent.member!==proof.member||parent.sourceKey!==proof.sourceKey||
    parent.generation!==proof.generation||parent.cardSha256!==proof.cardSha256||
    parent.expiresAtMs!==proof.expiresAtMs||now>=parent.expiresAtMs)
  throw Error('Committed parent required');
 const entries=index.entries.filter(e=>e.expiresAtMs>now);
 const field=proof.variant==='primary'?'stillsPrimary':'stillsExtra';
 const stills=(index[field]??[]).filter(r=>entries.some(e=>e.clipId===r.clipId));
 const other=(index[proof.variant==='primary'?'stillsExtra':'stillsPrimary']??[]).find(r=>r.clipId===proof.clipId);
 if(other?.stillSha256===proof.stillSha256)throw Error('Still variant conflict');
 const old=stills.find(r=>r.clipId===proof.clipId);
 if(old&&old.stillSha256!==proof.stillSha256)throw Error('Still commitment conflict');
 if(!old)stills.push({clipId:proof.clipId,stillSha256:proof.stillSha256});
 const changed=!old||entries.length!==index.entries.length;
 const captions=(index.captions??[]).filter(c=>entries.some(e=>e.clipId===c.clipId));
 room.publisherPostIndex={renditionsV2:(index.renditionsV2??[]).filter(c=>entries.some(e=>e.clipId===c.clipId)),stillsPrimary:(index.stillsPrimary??[]).filter(c=>entries.some(e=>e.clipId===c.clipId)),stillsExtra:(index.stillsExtra??[]).filter(c=>entries.some(e=>e.clipId===c.clipId)),revision:index.revision+(changed?1:0),observedAtMs:now,entries,[field]:stills,captions,audio:(index.audio??[]).filter(c=>entries.some(e=>e.clipId===c.clipId)),renditions:(index.renditions??[]).filter(c=>entries.some(e=>e.clipId===c.clipId))};
 return {revision:room.publisherPostIndex.revision,inserted:!old};
}

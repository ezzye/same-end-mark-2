import canonicalize from 'canonicalize';
import {verifySourceSignature} from './source-signature.mjs';

// The digest is SHA-256 of canonical JSON for the complete signed clip card.
// This proof contains no card text, descriptors, media, invitation or key.
const fields=['version','roomId','member','sourceKey','generation','clipId','cardSha256','expiresAtMs','signature'];
const key=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s)&&'AEIMQUYcgkosw048'.includes(s[42]);
const int=n=>Number.isSafeInteger(n)&&n>=0;
export const publisherPostPayload=record=>new TextEncoder().encode(canonicalize({domain:'same-end.publisher-post-commit.v1',record})||'');
export function validatePublisherPostCommit(record,roomId,roomExpiresAtMs){
 if(!record||typeof record!=='object'||Array.isArray(record)||Object.keys(record).length!==fields.length||!fields.every(k=>Object.hasOwn(record,k))||record.version!=='semk2-source-post/1'||record.roomId!==roomId||typeof record.member!=='string'||!/^[a-f0-9]{64}$/.test(record.member)||!key(record.sourceKey)||!int(record.generation)||record.generation<1||record.generation>1000000||!key(record.clipId)||typeof record.cardSha256!=='string'||!/^[a-f0-9]{64}$/.test(record.cardSha256)||!int(record.expiresAtMs)||record.expiresAtMs>roomExpiresAtMs)throw Error('Invalid publisher post commitment');
 const {signature,...unsigned}=record;
 if(!verifySourceSignature(signature,publisherPostPayload(unsigned),record.sourceKey))throw Error('Publisher post signature rejected');
 return record;
}

// A second immutable metadata-only commitment authorises relay of one exact
// source-signed caption. It never grants publication or export rights.
const captionFields=['version','roomId','member','sourceKey','generation','clipId','cardSha256','captionSha256','expiresAtMs','signature'];
export const publisherCaptionPayload=record=>new TextEncoder().encode(canonicalize({domain:'same-end.publisher-caption-commit.v1',record})||'');
export function validatePublisherCaptionCommit(record,roomId,roomExpiresAtMs){
 if(!record||typeof record!=='object'||Array.isArray(record)||Object.keys(record).length!==captionFields.length||!captionFields.every(k=>Object.hasOwn(record,k))||record.version!=='semk2-source-caption/1'||record.roomId!==roomId||typeof record.member!=='string'||!/^[a-f0-9]{64}$/.test(record.member)||!key(record.sourceKey)||!int(record.generation)||record.generation<1||record.generation>1000000||!key(record.clipId)||typeof record.cardSha256!=='string'||!/^[a-f0-9]{64}$/.test(record.cardSha256)||typeof record.captionSha256!=='string'||!/^[a-f0-9]{64}$/.test(record.captionSha256)||!int(record.expiresAtMs)||record.expiresAtMs>roomExpiresAtMs)throw Error('Invalid publisher caption commitment');
 const {signature,...unsigned}=record;if(!verifySourceSignature(signature,publisherCaptionPayload(unsigned),record.sourceKey))throw Error('Publisher caption signature rejected');return record;
}

// Only the canonical digest of the exact signed envelope is sent to the
// coordinator. It is bound to an existing parent and the current grant.
const renditionFields=['version','roomId','member','sourceKey','generation','clipId','cardSha256','renditionSha256','expiresAtMs','signature'];
export function publisherRenditionPayload(record){
 return new TextEncoder().encode(canonicalize({domain:record.version==='semk2-source-rendition/2'?'same-end.publisher-rendition-commit.v2':'same-end.publisher-rendition-commit.v1',record})||'');
}
export function validatePublisherRenditionCommit(record,roomId,roomExpiresAtMs){
 const v2=record?.version==='semk2-source-rendition/2', fields=v2?[...renditionFields,'profile']:renditionFields;
 const validShape=record&&typeof record==='object'&&!Array.isArray(record)&&
  Object.keys(record).length===fields.length&&fields.every(k=>Object.hasOwn(record,k));
 if(!validShape||!(record.version==='semk2-source-rendition/1'||v2&&['tiny','small','medium'].includes(record.profile))||record.roomId!==roomId||
    typeof record.member!=='string'||!/^[a-f0-9]{64}$/.test(record.member)||!key(record.sourceKey)||
    !int(record.generation)||record.generation<1||record.generation>1000000||!key(record.clipId)||
    typeof record.cardSha256!=='string'||!/^[a-f0-9]{64}$/.test(record.cardSha256)||
    typeof record.renditionSha256!=='string'||!/^[a-f0-9]{64}$/.test(record.renditionSha256)||
    !int(record.expiresAtMs)||record.expiresAtMs>roomExpiresAtMs)throw Error('Invalid publisher rendition commitment');
 const {signature,...unsigned}=record;
 if(!verifySourceSignature(signature,publisherRenditionPayload(unsigned),record.sourceKey))throw Error('Publisher rendition signature rejected');
 return record;
}

// Exact audio asset envelope commitment under the same parent and grant.
const audioFields=['version','roomId','member','sourceKey','generation','clipId','cardSha256','audioSha256','expiresAtMs','signature'];
export function publisherAudioPayload(record){
 return new TextEncoder().encode(canonicalize({domain:'same-end.publisher-audio-commit.v1',record})||'');
}
export function validatePublisherAudioCommit(record,roomId,roomExpiresAtMs){
 const validShape=record&&typeof record==='object'&&!Array.isArray(record)&&
  Object.keys(record).length===audioFields.length&&audioFields.every(k=>Object.hasOwn(record,k));
 if(!validShape||record.version!=='semk2-source-audio/1'||record.roomId!==roomId||
    typeof record.member!=='string'||!/^[a-f0-9]{64}$/.test(record.member)||!key(record.sourceKey)||
    !int(record.generation)||record.generation<1||record.generation>1000000||!key(record.clipId)||
    typeof record.cardSha256!=='string'||!/^[a-f0-9]{64}$/.test(record.cardSha256)||
    typeof record.audioSha256!=='string'||!/^[a-f0-9]{64}$/.test(record.audioSha256)||
    !int(record.expiresAtMs)||record.expiresAtMs>roomExpiresAtMs)throw Error('Invalid publisher audio commitment');
 const {signature,...unsigned}=record;
 if(!verifySourceSignature(signature,publisherAudioPayload(unsigned),record.sourceKey))throw Error('Publisher audio signature rejected');
 return record;
}

// Exact still card envelope commitment under the same parent and grant.
const stillFields=['version','roomId','member','sourceKey','generation','clipId','cardSha256','variant','stillSha256','expiresAtMs','signature'];
export function publisherStillPayload(record){
 return new TextEncoder().encode(canonicalize({domain:'same-end.publisher-still-commit.v1',record})||'');
}
export function validatePublisherStillCommit(record,roomId,roomExpiresAtMs){
 const validShape=record&&typeof record==='object'&&!Array.isArray(record)&&
  Object.keys(record).length===stillFields.length&&stillFields.every(k=>Object.hasOwn(record,k));
 if(!validShape||record.version!=='semk2-source-still/1'||record.roomId!==roomId||
    typeof record.member!=='string'||!/^[a-f0-9]{64}$/.test(record.member)||!key(record.sourceKey)||
    !int(record.generation)||record.generation<1||record.generation>1000000||!key(record.clipId)||
    typeof record.cardSha256!=='string'||!/^[a-f0-9]{64}$/.test(record.cardSha256)||
    !['primary','extra'].includes(record.variant)||
    typeof record.stillSha256!=='string'||!/^[a-f0-9]{64}$/.test(record.stillSha256)||
    !int(record.expiresAtMs)||record.expiresAtMs>roomExpiresAtMs)throw Error('Invalid publisher still commitment');
 const {signature,...unsigned}=record;
 if(!verifySourceSignature(signature,publisherStillPayload(unsigned),record.sourceKey))throw Error('Publisher still signature rejected');
 return record;
}

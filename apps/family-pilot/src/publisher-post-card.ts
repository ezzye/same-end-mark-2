import {ROOM_LIFETIME_MS} from '../room-lifetime.mjs';
import canonicalize from 'canonicalize';
import {validateClipCard,type ClipCard} from './clip-contract';

export type CommittedPublisherPost={member:string;sourceKey:string;generation:number;clipId:string;cardSha256:string;expiresAtMs:number;committedAtMs:number};
const key=(s:unknown):s is string=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s)&&'AEIMQUYcgkosw048'.includes(s[42]);
const integer=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const hex=(bytes:Uint8Array)=>[...bytes].map(b=>b.toString(16).padStart(2,'0')).join('');

/** Canonical SHA-256 binds the complete signed card including its signature. */
export async function publisherPostCardDigest(card:ClipCard):Promise<string>{
 const canonical=canonicalize(card);if(!canonical)throw Error('Invalid committed card');
 const bytes=new TextEncoder().encode(canonical);if(bytes.byteLength>4096)throw Error('Committed card too large');
 return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));
}

/** Checks the exact card against one already-authenticated index entry.
 * This function is not a source of coordinator authentication or freshness.
 * Callers must establish both on the current room connection before using it. */
export async function validateCommittedPublisherCard(value:unknown,entry:CommittedPublisherPost,roomId:string,roomExpiresAtMs:number,now=Date.now()):Promise<ClipCard>{
 const commitment=structuredClone(entry);
 if(!integer(now)||!integer(roomExpiresAtMs)||!commitment||Object.keys(commitment).sort().join(',')!=='cardSha256,clipId,committedAtMs,expiresAtMs,generation,member,sourceKey'||typeof commitment.member!=='string'||!/^[a-f0-9]{64}$/.test(commitment.member)||!key(commitment.sourceKey)||!key(commitment.clipId)||!Number.isSafeInteger(commitment.generation)||commitment.generation<1||commitment.generation>1000000||typeof commitment.cardSha256!=='string'||!/^[a-f0-9]{64}$/.test(commitment.cardSha256)||!integer(commitment.committedAtMs)||!integer(commitment.expiresAtMs)||commitment.committedAtMs>=commitment.expiresAtMs||commitment.committedAtMs>now||commitment.expiresAtMs-commitment.committedAtMs>ROOM_LIFETIME_MS||commitment.expiresAtMs>roomExpiresAtMs||now>=commitment.expiresAtMs||now>=roomExpiresAtMs)throw Error('Invalid committed post metadata');
 // Own a snapshot before awaiting hashing, so the caller cannot mutate the card
 // between the signature check, digest comparison and returned result.
 const snapshot=structuredClone(value);const card=validateClipCard(snapshot,roomId,commitment.sourceKey,now);
 if(card.clipId!==commitment.clipId||card.expiresAtMs!==commitment.expiresAtMs||await publisherPostCardDigest(card)!==commitment.cardSha256)throw Error('Committed descriptor mismatch');
 return card;
}

/** The complete signed caption and its embedded signed evidence are committed. */
export async function publisherCaptionDigest(caption:unknown):Promise<string>{
 const canonical=canonicalize(caption);if(!canonical)throw Error('Invalid committed caption');const bytes=new TextEncoder().encode(canonical);if(bytes.byteLength>4096)throw Error('Committed caption too large');return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));
}

/** Canonical hash of the complete signed rendition envelope. */
export async function publisherRenditionDigest(envelope:unknown):Promise<string>{
 const canonical=canonicalize(envelope);if(!canonical)throw Error('Invalid committed rendition');const bytes=new TextEncoder().encode(canonical);if(bytes.byteLength>4096)throw Error('Committed rendition too large');return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));
}

/** Canonical hash of the complete signed audio asset card. */
export async function publisherAudioDigest(envelope:unknown):Promise<string>{
 const canonical=canonicalize(envelope);if(!canonical)throw Error('Invalid committed audio');const bytes=new TextEncoder().encode(canonical);if(bytes.byteLength>4096)throw Error('Committed audio too large');return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));
}

/** Canonical hash of the complete signed still asset card. */
export async function publisherStillDigest(envelope:unknown):Promise<string>{
 const canonical=canonicalize(envelope);if(!canonical)throw Error('Invalid committed still');const bytes=new TextEncoder().encode(canonical);if(bytes.byteLength>4096)throw Error('Committed still too large');return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));
}

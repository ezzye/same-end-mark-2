import canonicalize from 'canonicalize';
import {verifySourceSignature} from './source-signature.mjs';

// These records contain authority metadata only, never media or credentials.
const fields=['version','roomId','member','sourceKey','generation','action','issuedAtMs','expiresAtMs','signature'];
const key=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s)&&'AEIMQUYcgkosw048'.includes(s[42]);
const integer=n=>Number.isSafeInteger(n)&&n>=0;
export const publisherPayload=record=>new TextEncoder().encode(canonicalize({domain:'same-end.publisher-authority.v1',record})||'');
export function validatePublisherRecord(record,roomId,ownerKey,roomExpiresAtMs){
 if(!record||typeof record!=='object'||Array.isArray(record)||Object.keys(record).length!==fields.length||!fields.every(k=>Object.hasOwn(record,k))||record.version!=='semk2-publisher/1'||record.roomId!==roomId||!key(ownerKey)||!key(record.sourceKey)||record.sourceKey===ownerKey||!/^([a-f0-9]{64})$/.test(record.member)||!integer(record.generation)||record.generation<1||record.generation>1000000||!['grant','revoke'].includes(record.action)||!integer(record.issuedAtMs)||!integer(record.expiresAtMs)||record.expiresAtMs<=record.issuedAtMs||record.expiresAtMs>roomExpiresAtMs||record.expiresAtMs-record.issuedAtMs>4*3600000)throw Error('Invalid publisher authority');
 const {signature,...unsigned}=record;if(!verifySourceSignature(signature,publisherPayload(unsigned),ownerKey))throw Error('Publisher signature rejected');return record;
}
// A live decision requires a fresh reconciled registry AND a current authenticated peer binding.
export function publisherMayPublish(record,{roomId,ownerKey,roomExpiresAtMs,member,sourceKey,generation,peerMember,now=Date.now()}){
 try{validatePublisherRecord(record,roomId,ownerKey,roomExpiresAtMs);return record.action==='grant'&&record.member===member&&record.member===peerMember&&record.sourceKey===sourceKey&&record.generation===generation&&record.issuedAtMs<=now&&now<record.expiresAtMs&&now<roomExpiresAtMs}catch{return false}
}

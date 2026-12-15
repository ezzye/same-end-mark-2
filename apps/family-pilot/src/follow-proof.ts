import {b64, unb64} from './b64url';
import {isPersonKey, isSealKey, type Person} from './person-store';

/** A proof of the requester's identity, sealed to the room's owner. */
export type SealedFollow = {sealed:string; sealKey:string};
export type FollowReview = SealedFollow & {invitationHash?:string; tokenHash:string; name:string; message:string};
/** What an owner publishes with a listed room: their key, the key to seal requests to, and their signature over both and the room. */
export type OwnerProof = {person:string; personSeal:string; personProof:string};

const signed = (value:unknown):value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{85}[AQgw]$/.test(value);
const isToken = (value:unknown):value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(value);
const isTokenHash = (value:unknown):value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const text = (words:string) => new TextEncoder().encode(words);
const tokenDigest = async (token:string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', text(token))),
  byte => byte.toString(16).padStart(2, '0')).join('');
// Use the same normalized display fields the coordinator records. The token commitment binds admission to this proof.
const followWords = (roomId:string, tokenHash:string, name:string, message:string, invitationHash?:string) =>
  text(JSON.stringify(invitationHash ? ['same-end-invited-follow-v1', roomId, tokenHash, name, message, invitationHash]
    : ['same-end-follow-v2', roomId, tokenHash, name, message]));
const followSealWords = (roomId:string, tokenHash:string, seal:string) =>
  text(JSON.stringify(['same-end-follow-seal-key-v1', roomId, tokenHash, seal]));
const acceptanceWords = (roomId:string, tokenHash:string) => text(JSON.stringify(['same-end-follow-accept-v1', roomId, tokenHash]));
// The owner's person key comes from the trusted directory at first contact. Its signature binds the sealing key to that claim.
const ownerWords = (roomId:string, seal:string) => text(`same-end-owner-v2\0${roomId}\0${seal}`);
const curve = {name:'ECDH', namedCurve:'P-256'} as const;
const importSealingKey = (key:string) => crypto.subtle.importKey('raw', unb64(key), curve, false, []);

export async function sign(person:Person, message:BufferSource) {
  if (!isPersonKey(person.publicKey) || !person.privateKey) return;
  try { return b64(new Uint8Array(await crypto.subtle.sign('Ed25519', person.privateKey, message))); } catch { /* No proof. */ }
}
export async function verify(key:unknown, proof:unknown, message:BufferSource) {
  if (!isPersonKey(key) || !signed(proof)) return false;
  try {
    const publicKey = await crypto.subtle.importKey('raw', unb64(key), 'Ed25519', false, ['verify']);
    return await crypto.subtle.verify('Ed25519', publicKey, unb64(proof), message);
  } catch { return false; }
}

export async function proveOwner(person:Person, roomId:string):Promise<OwnerProof|undefined> {
  if (!isSealKey(person.sealPublic)) return;
  const personProof = await sign(person, ownerWords(roomId, person.sealPublic));
  return personProof ? {person:person.publicKey!, personSeal:person.sealPublic, personProof} : undefined;
}
export async function provedOwner(room:Partial<OwnerProof> & {roomId:string}):Promise<boolean> {
  if (!isSealKey(room.personSeal) || !await verify(room.person, room.personProof, ownerWords(room.roomId, room.personSeal))) return false;
  try { await importSealingKey(room.personSeal); return true; } catch { return false; }
}

/** Records the owner's explicit acceptance of this request as a following relationship. */
export async function signFollowAcceptance(owner:Person, roomId:string, tokenHash:string):Promise<string|undefined> {
  if (isTokenHash(tokenHash)) return sign(owner, acceptanceWords(roomId, tokenHash));
}

/** The requester checks the decision against the owner and token saved for this request. */
export async function verifyFollowAcceptance(ownerKey:unknown, roomId:string, requestToken:unknown, signature:unknown):Promise<boolean> {
  if (!isPersonKey(ownerKey) || !isToken(requestToken) || !signed(signature)) return false;
  try { return await verify(ownerKey, signature, acceptanceWords(roomId, await tokenDigest(requestToken))); } catch { return false; }
}

/** One key for one request, agreed between a one-time key and the owner's sealing key, and tied to the room. */
async function sealingKey(mine:CryptoKey, theirs:string, roomId:string, use:'encrypt'|'decrypt') {
  const other = await importSealingKey(theirs);
  const shared = await crypto.subtle.importKey('raw', await crypto.subtle.deriveBits({name:'ECDH', public:other}, mine, 256), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name:'HKDF', hash:'SHA-256', salt:text(roomId), info:text('same-end-follow-seal-v2')}, shared,
    {name:'AES-GCM', length:256}, false, [use]);
}

/** Produces a fresh admission token and seals the identity proof for its request. */
export async function sealFollow(person:Person, room:{roomId:string; personSeal?:string; invitationHash?:string}, name:string, message:string):
  Promise<(SealedFollow & {requestToken:string})|undefined> {
  if (!isSealKey(room.personSeal)) return;
  try {
    const requestToken = b64(crypto.getRandomValues(new Uint8Array(32)));
    const tokenHash = await tokenDigest(requestToken);
    if (room.invitationHash !== undefined && !isTokenHash(room.invitationHash)) return;
    const proof = await sign(person, followWords(room.roomId, tokenHash, name, message, room.invitationHash));
    if (!proof) return;
    // Keep the original proof so owners on the earlier release can still open and approve the request.
    const seal = isSealKey(person.sealPublic) ? person.sealPublic : undefined;
    const sealProof = seal && await sign(person, followSealWords(room.roomId, tokenHash, seal));
    const once = await crypto.subtle.generateKey(curve, false, ['deriveBits']) as CryptoKeyPair;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const sealed = new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM', iv, additionalData:text(room.roomId)},
      await sealingKey(once.privateKey, room.personSeal, room.roomId, 'encrypt'), text(JSON.stringify({person:person.publicKey, proof, ...(sealProof ? {seal, sealProof} : {})}))));
    const whole = new Uint8Array(iv.length + sealed.length);
    whole.set(iv);
    whole.set(sealed, iv.length);
    return {sealed:b64(whole), sealKey:b64(new Uint8Array(await crypto.subtle.exportKey('raw', once.publicKey))), requestToken};
  } catch { /* The browser could not seal this request. */ }
}

/** Only a proof for this admission, room and display text establishes the requester's identity. */
export const openFollow = async (owner:Person, request:Partial<FollowReview>, roomId:string):Promise<string|undefined> =>
  (await openFollowRequest(owner, request, roomId))?.person;

/** The requester's key and, from newer browsers, the sealing key they sent with it for rooms kept off Home (ADR-122). */
export async function openFollowRequest(owner:Person, request:Partial<FollowReview>, roomId:string):Promise<{person:string; seal?:string}|undefined> {
  if (!owner.sealPrivate || !isSealKey(request.sealKey) || typeof request.sealed !== 'string' || !/^[A-Za-z0-9_-]{60,800}$/.test(request.sealed) ||
      !isTokenHash(request.tokenHash) || typeof request.name !== 'string' || request.name.length > 60 ||
      typeof request.message !== 'string' || request.message.length > 300) return;
  try {
    const whole = unb64(request.sealed);
    const opened = await crypto.subtle.decrypt({name:'AES-GCM', iv:whole.slice(0, 12), additionalData:text(roomId)},
      await sealingKey(owner.sealPrivate, request.sealKey, roomId, 'decrypt'), whole.slice(12));
    const proof = JSON.parse(new TextDecoder().decode(opened)) as {person?:string; proof?:string; seal?:unknown; sealProof?:unknown};
    if (request.invitationHash !== undefined && !isTokenHash(request.invitationHash)) return;
    if (!await verify(proof.person, proof.proof, followWords(roomId, request.tokenHash, request.name, request.message, request.invitationHash))) return;
    const seal = isSealKey(proof.seal) && await verify(proof.person, proof.sealProof, followSealWords(roomId, request.tokenHash, proof.seal))
      ? proof.seal : undefined;
    if (seal) {
      try { await importSealingKey(seal); return {person:proof.person!, seal}; } catch { /* Keep the original verified identity. */ }
    }
    return {person:proof.person!};
  } catch { /* This record did not produce a verified request. */ }
}

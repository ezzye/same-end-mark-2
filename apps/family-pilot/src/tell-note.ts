import {b64, unb64} from './b64url';
import {sign, verify} from './follow-proof';
import {isPersonKey, isSealKey, type Person} from './person-store';
import {isPushAddress, type PushAddress} from './push-seal';

/**
 * Tell me (ADR-123). A follower gives an owner the address their browser can be notified at, sealed so that only the
 * owner's browser can read it. The owner's browser keeps it beside the follower and uses it when the owner starts a room.
 */
export type SealedTell = {sealed:string; sealKey:string};
export type Told = {person:string; at:number; address?:PushAddress};

const text = (words:string) => new TextEncoder().encode(words);
const curve = {name:'ECDH', namedCurve:'P-256'} as const;
// An empty address means "stop telling me".
const tellWords = (owner:string, at:number, address?:PushAddress) =>
  text(JSON.stringify(['same-end-tell-v1', owner, at, address?.endpoint ?? '', address?.p256dh ?? '', address?.auth ?? '']));
const roomWords = (owner:string, roomId:string, title:string, at:number) => text(JSON.stringify(['same-end-tell-room-v1', owner, roomId, title, at]));

async function noteKey(mine:CryptoKey, theirs:string, owner:string, use:'encrypt'|'decrypt') {
  const other = await crypto.subtle.importKey('raw', unb64(theirs), curve, false, []);
  const shared = await crypto.subtle.importKey('raw', await crypto.subtle.deriveBits({name:'ECDH', public:other}, mine, 256), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name:'HKDF', hash:'SHA-256', salt:text(owner), info:text('same-end-tell-seal-v1')}, shared,
    {name:'AES-GCM', length:256}, false, [use]);
}

/** Seals this person's address, or their wish to stop, to one owner. */
export async function sealTell(person:Person, owner:{key:string; seal?:string}, at:number, address?:PushAddress):Promise<SealedTell|undefined> {
  if (!isPersonKey(person.publicKey) || !isPersonKey(owner.key) || !isSealKey(owner.seal) || !Number.isSafeInteger(at) ||
      (address !== undefined && !isPushAddress(address))) return;
  try {
    const proof = await sign(person, tellWords(owner.key, at, address));
    if (!proof) return;
    const once = await crypto.subtle.generateKey(curve, false, ['deriveBits']) as CryptoKeyPair;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const sealed = new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM', iv, additionalData:text(owner.key)},
      await noteKey(once.privateKey, owner.seal, owner.key, 'encrypt'), text(JSON.stringify({person:person.publicKey, at, proof, ...(address ? {address} : {})}))));
    const whole = new Uint8Array(iv.length + sealed.length);
    whole.set(iv);
    whole.set(sealed, iv.length);
    return {sealed:b64(whole), sealKey:b64(new Uint8Array(await crypto.subtle.exportKey('raw', once.publicKey)))};
  } catch { /* This browser could not seal the note. */ }
}

/** Opens a note left for this owner. Only one the named person signed, for this owner, is returned. */
export async function openTell(owner:Person, note:Partial<SealedTell>):Promise<Told|undefined> {
  if (!owner.sealPrivate || !isPersonKey(owner.publicKey) || !isSealKey(note.sealKey) || typeof note.sealed !== 'string' ||
      !/^[A-Za-z0-9_-]{60,1500}$/.test(note.sealed)) return;
  try {
    const whole = unb64(note.sealed);
    const opened = await crypto.subtle.decrypt({name:'AES-GCM', iv:whole.slice(0, 12), additionalData:text(owner.publicKey)},
      await noteKey(owner.sealPrivate, note.sealKey, owner.publicKey, 'decrypt'), whole.slice(12));
    const told = JSON.parse(new TextDecoder().decode(opened)) as {person?:string; at?:number; proof?:string; address?:unknown};
    if (!isPersonKey(told.person) || !Number.isSafeInteger(told.at)) return;
    const address = told.address === undefined ? undefined : isPushAddress(told.address) ? told.address : null;
    if (address === null || !await verify(told.person, told.proof, tellWords(owner.publicKey, told.at!, address))) return;
    return {person:told.person, at:told.at!, ...(address ? {address:{endpoint:address.endpoint, p256dh:address.p256dh, auth:address.auth}} : {})};
  } catch { /* Not a note this owner can read. */ }
}

/** What an owner's browser tells a follower's browser when a room starts. The notification worker checks the signature. */
export async function roomStarted(owner:Person, roomId:string, title:string, at:number):Promise<Uint8Array|undefined> {
  const named = title.replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 80);
  if (!isPersonKey(owner.publicKey) || !named || roomId.length > 64) return;
  const signed = await sign(owner, roomWords(owner.publicKey, roomId, named, at));
  return signed ? text(JSON.stringify({o:owner.publicKey, r:roomId, t:named, a:at, s:signed})) : undefined;
}

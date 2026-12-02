import {b64, unb64} from './b64url';
import {proveOwner, type OwnerProof} from './follow-proof';
import type {KnownPerson} from './follow-store';
import {isPersonKey, isSealKey, type Person} from './person-store';

/**
 * Rooms kept off Home that an owner's followers still see (ADR-122).
 * An owner and each follower can both work out one private code from their two sealing keys. Nobody else can. From it
 * comes a short handle that changes every day. The owner gives the coordinator the day's handles for a room; a follower
 * asks by handle. The coordinator holds no list of who follows whom.
 */
export const FOLLOWER_ROOM_LIMITS = {handles:100, owners:16} as const;
const DAY_MS = 86_400_000;
const text = (words:string) => new TextEncoder().encode(words);
const curve = {name:'ECDH', namedCurve:'P-256'} as const;

/** The code two people share: this person's sealing key with the other's, tied to who owns and who follows. */
async function sharedCode(me:Person, theirSeal:string, owner:string, follower:string):Promise<CryptoKey|undefined> {
  if (!me.sealPrivate || !isSealKey(theirSeal) || !isPersonKey(owner) || !isPersonKey(follower)) return;
  try {
    const other = await crypto.subtle.importKey('raw', unb64(theirSeal), curve, false, []);
    const shared = await crypto.subtle.importKey('raw', await crypto.subtle.deriveBits({name:'ECDH', public:other}, me.sealPrivate, 256), 'HKDF', false, ['deriveKey']);
    return await crypto.subtle.deriveKey({name:'HKDF', hash:'SHA-256', salt:text(`${owner}\0${follower}`), info:text('same-end-follower-code-v1')}, shared,
      {name:'HMAC', hash:'SHA-256', length:256}, false, ['sign']);
  } catch { /* No code: this pair cannot use rooms for followers. */ }
}
async function handleFor(code:CryptoKey, day:number):Promise<string> {
  return b64(new Uint8Array(await crypto.subtle.sign('HMAC', code, text(`same-end-follower-room-v1\0${day}`))).slice(0, 8));
}

export type FollowerLookup = {person:string; handles:string[]};
export type FollowerPublication = {handles:[]} | (OwnerProof & {host:string; day:number; handles:string[]});
type Lists = {list(list:'followers'|'following'):KnownPerson[]};

export function createFollowerRooms(options:{person():Promise<Person>; follows:Lists; now?:()=>number}) {
  const now = options.now ?? Date.now;
  const codes = new Map<string,Promise<CryptoKey|undefined>>();
  const code = (me:Person, role:'owner'|'follower', other:Pick<KnownPerson,'key'|'seal'>) => {
    const id = `${role}:${me.publicKey}:${me.sealPublic}:${other.key}:${other.seal}`;
    if (!codes.has(id)) codes.set(id, role === 'owner' ? sharedCode(me, other.seal!, me.publicKey!, other.key) : sharedCode(me, other.seal!, other.key, me.publicKey!));
    return codes.get(id)!;
  };
  const recent = (people:KnownPerson[], limit:number) => people.filter(person => isSealKey(person.seal))
    .sort((a, b) => b.since - a.since).slice(0, limit);
  async function followerHandles(me:Person,owner:Pick<KnownPerson,'key'|'seal'>,day:number) {
    if (!isPersonKey(me.publicKey) || !me.sealPrivate || !isSealKey(owner.seal)) return [];
    const shared=await code(me,'follower',owner);
    return shared?[await handleFor(shared,day),await handleFor(shared,day-1)]:[];
  }
  return {
    /** What an owner gives the coordinator for a room: proof it is theirs and today's handle for each follower. */
    async publication(roomId:string,fallbackHost=''):Promise<FollowerPublication> {
      const me = await options.person();
      const host=me.nickname||fallbackHost;
      const proof = host ? await proveOwner(me, roomId) : undefined;
      if (!proof) return {handles:[]};
      const day = Math.floor(now() / DAY_MS);
      const derived = await Promise.all(recent(options.follows.list('followers'), FOLLOWER_ROOM_LIMITS.handles).map(async follower => {
        const shared = await code(me, 'owner', follower);
        return shared ? handleFor(shared, day) : undefined;
      }));
      const handles = derived.filter((handle):handle is string => !!handle).sort();
      return {...proof, host, day, handles};
    },
    /** What a follower asks with: for each owner, today's handle and yesterday's, in case the owner has been away. */
    async lookups():Promise<FollowerLookup[]> {
      const me = await options.person();
      if (!isPersonKey(me.publicKey) || !me.sealPrivate) return [];
      const day = Math.floor(now() / DAY_MS);
      const asked = await Promise.all(recent(options.follows.list('following'), FOLLOWER_ROOM_LIMITS.owners).map(async owner => {
        const handles=await followerHandles(me,owner,day);
        return handles.length ? {person:owner.key,handles} : undefined;
      }));
      return asked.filter((row):row is FollowerLookup => !!row);
    },
    /** A listed or linked card already proved this owner's key. Derive current handles on the join action. */
    async handlesFor(owner:Pick<KnownPerson,'key'|'seal'>):Promise<string[]> {
      const me=await options.person();
      return followerHandles(me,owner,Math.floor(now()/DAY_MS));
    },
  };
}

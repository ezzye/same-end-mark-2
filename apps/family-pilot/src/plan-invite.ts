import {b64, unb64} from './b64url';
import {sign, verify} from './follow-proof';
import {cleanNickname} from './nickname';
import {isPersonKey, isSealKey, type Person} from './person-store';
import {isPlanId, type RoomPlan} from './room-plan';

// Invitations to a planned room (ADR-138). Each guest has a ticket of their own. It shows them the plan, carries their
// reply to the planner, and becomes a one-use invitation to the room the planner opens. The coordinator keeps only its hash.
export type GuestReply = {going:boolean; name:string};
type Words = (string|number)[];

const text = (words:string) => new TextEncoder().encode(words);
const said = (...words:Words) => text(JSON.stringify(words));
const TICKET = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;
const LINK = /^#invite=([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{43})$/;
const curve = {name:'ECDH', namedCurve:'P-256'} as const;
const REPLY_BYTES = 176;

export const isTicket = (value:unknown):value is string => typeof value === 'string' && TICKET.test(value);
export const newTicket = () => b64(crypto.getRandomValues(new Uint8Array(32)));
export const ticketHash = async (ticket:string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', text(ticket))),
  byte => byte.toString(16).padStart(2, '0')).join('');

/** The ticket rides in the fragment, which browsers do not send to the site. */
export const invitationLink = (origin:string, planId:string, ticket:string) => `${new URL('/', origin).href}#invite=${planId}.${ticket}`;
export function parseInvitationLink(hash:string):{id:string; ticket:string}|undefined {
  const found = LINK.exec(hash);
  return found && isPlanId(found[1]) && isTicket(found[2]) ? {id:found[1], ticket:found[2]} : undefined;
}

type Planner = Person & {publicKey:string; sealPublic:string};
const planner = (person:Person):person is Planner => isPersonKey(person.publicKey) && isSealKey(person.sealPublic);

/** Adds or withdraws one guest's ticket, in the planner's own order. */
export async function signGuest(person:Person, id:string, revision:number, change:{add:string}|{withdraw:string}) {
  if (!planner(person)) return;
  const who = {id, person:person.publicKey, seal:person.sealPublic};
  const [sealProof, proof] = await Promise.all([sign(person, said('same-end-guest-seal-v1', id, who.person, who.seal)),
    sign(person, said('same-end-guest-v1', id, who.person, revision, 'add' in change ? change.add : '', 'withdraw' in change ? change.withdraw : ''))]);
  return sealProof && proof ? {action:'guest', ...who, revision, ...change, sealProof, proof} : undefined;
}
export async function signGuestReplies(person:Person, id:string, atMs:number) {
  const proof = planner(person) && await sign(person, said('same-end-guest-replies-v1', id, person.publicKey, atMs));
  return proof ? {action:'guest-replies', id, person:person.publicKey!, atMs, proof} : undefined;
}
/** Says which room the plan's guests come into. Only the room's host can make it so. */
export async function signPlanRoom(person:Person, id:string, roomId:string, hostToken:string) {
  const proof = planner(person) && await sign(person, said('same-end-plan-room-v1', id, person.publicKey, roomId));
  return proof ? {action:'plan-room', id, person:person.publicKey!, roomId, hostToken, proof} : undefined;
}
/** True when the planner signed this as the key to seal replies to. */
export const provedGuestSeal = async (plan:RoomPlan, seal:unknown, sealProof:unknown) =>
  isSealKey(seal) && verify(plan.person, sealProof, said('same-end-guest-seal-v1', plan.id, plan.person, seal));

async function replyKey(mine:CryptoKey, theirs:Uint8Array, planId:string, use:'encrypt'|'decrypt') {
  const other = await crypto.subtle.importKey('raw', theirs as BufferSource, curve, false, []);
  const shared = await crypto.subtle.importKey('raw', await crypto.subtle.deriveBits({name:'ECDH', public:other}, mine, 256), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name:'HKDF', hash:'SHA-256', salt:text(planId), info:text('same-end-guest-reply-v1')}, shared,
    {name:'AES-GCM', length:256}, false, [use]);
}

/** A reply only the planner's browser can read. Every reply is the same length, so its size says nothing. */
export async function sealReply(seal:string, planId:string, reply:GuestReply):Promise<string|undefined> {
  const name = cleanNickname(reply.name);
  if (!isSealKey(seal) || !name) return;
  try {
    const once = await crypto.subtle.generateKey(curve, false, ['deriveBits']) as CryptoKeyPair;
    const mine = new Uint8Array(await crypto.subtle.exportKey('raw', once.publicKey)), iv = crypto.getRandomValues(new Uint8Array(12));
    const words = text(JSON.stringify([reply.going ? 1 : 0, name])), padded = new Uint8Array(Math.max(REPLY_BYTES, words.length + 1)).fill(32);
    padded.set(words);
    const sealed = new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM', iv}, await replyKey(once.privateKey, unb64(seal), planId, 'encrypt'), padded));
    const whole = new Uint8Array(mine.length + iv.length + sealed.length);
    whole.set(mine); whole.set(iv, mine.length); whole.set(sealed, mine.length + iv.length);
    return b64(whole);
  } catch { /* No reply can be sealed to this key. */ }
}

export async function openReply(person:Person, planId:string, sealed:unknown):Promise<GuestReply|undefined> {
  if (!person.sealPrivate || typeof sealed !== 'string' || !/^[A-Za-z0-9_-]{120,900}$/.test(sealed)) return;
  try {
    const whole = unb64(sealed), key = await replyKey(person.sealPrivate, whole.subarray(0, 65), planId, 'decrypt');
    const opened = await crypto.subtle.decrypt({name:'AES-GCM', iv:whole.subarray(65, 77)}, key, whole.subarray(77));
    const [going, name]:unknown[] = JSON.parse(new TextDecoder().decode(opened));
    return (going === 1 || going === 0) && typeof name === 'string' && name && name === cleanNickname(name) ? {going:going === 1, name} : undefined;
  } catch { /* Not a reply for this planner. */ }
}

import {b64} from './b64url';
import {sign, verify} from './follow-proof';
import {cleanNickname} from './nickname';
import {isPersonKey, type Person} from './person-store';

/** A room someone means to open: a small public card, signed by the person planning it (ADR-121). */
export type RoomPlan = {id:string; person:string; host:string; title:string; atMs:number; proof:string;
  /** Kept off Home: only people holding an invitation see it (ADR-138). */
  invited?:true};

export const PLAN_TITLE_LIMIT = 80;
export const PLAN_AHEAD_MS = 60 * 86_400_000;
const text = (words:string) => new TextEncoder().encode(words);
// The coordinator checks the same words before it publishes a plan.
const planWords = (plan:Omit<RoomPlan,'proof'>) => text(JSON.stringify(plan.invited === true
  ? ['same-end-plan-v2', plan.id, plan.person, plan.host, plan.title, plan.atMs, 'invited']
  : ['same-end-plan-v1', plan.id, plan.person, plan.host, plan.title, plan.atMs]));
const unplanWords = (id:string, person:string) => text(JSON.stringify(['same-end-unplan-v1', id, person]));
export const isPlanId = (value:unknown):value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{16}$/.test(value);

/** A title as it will be shown: one line, no links. Empty means it cannot be used. */
export function cleanPlanTitle(value:unknown):string {
  if (typeof value !== 'string') return '';
  const title = value.replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, PLAN_TITLE_LIMIT).trim();
  return /https?:|www\.|:\/\//i.test(title) ? '' : title;
}

export function isRoomPlan(value:unknown):value is RoomPlan {
  const plan = value as RoomPlan;
  return !!plan && typeof plan === 'object' && isPlanId(plan.id) && isPersonKey(plan.person) &&
    typeof plan.host === 'string' && !!plan.host && plan.host === cleanNickname(plan.host) &&
    typeof plan.title === 'string' && !!plan.title && plan.title === cleanPlanTitle(plan.title) &&
    Number.isSafeInteger(plan.atMs) && typeof plan.proof === 'string' && (plan.invited === undefined || plan.invited === true);
}

/** Signs a plan as this person. Without a nickname, a key or a usable title there is no plan. */
export async function signPlan(person:Person, title:unknown, atMs:number, invited = false):Promise<RoomPlan|undefined> {
  const host = cleanNickname(person.nickname), named = cleanPlanTitle(title);
  if (!host || !named || !isPersonKey(person.publicKey) || !Number.isSafeInteger(atMs)) return;
  const plan = {id:b64(crypto.getRandomValues(new Uint8Array(12))), person:person.publicKey, host, title:named, atMs, ...(invited ? {invited:true as const} : {})};
  const proof = await sign(person, planWords(plan));
  return proof ? {...plan, proof} : undefined;
}

/** Only a plan its person signed is shown. */
export const provedPlan = async (plan:unknown):Promise<boolean> => isRoomPlan(plan) && verify(plan.person, plan.proof, planWords(plan));

/** What the coordinator needs to take a plan down: the same person saying so. */
export async function signUnplan(person:Person, id:string):Promise<{id:string; person:string; proof:string}|undefined> {
  if (!isPlanId(id) || !isPersonKey(person.publicKey)) return;
  const proof = await sign(person, unplanWords(id, person.publicKey));
  return proof ? {id, person:person.publicKey, proof} : undefined;
}

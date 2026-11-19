import {ROOM_LIFETIME_MS} from '../room-lifetime.mjs';
import canonicalize from 'canonicalize';
import {PROGRAMME_EVENT_SIGNALS,type ProgrammeEvent} from './programme-event-fusion';
import { b64, verifySourceSignature } from './authority';

export type MatchScore = { home: string; away: string; homeGoals: number; awayGoals: number; minute: number | null; second?: number };
export type MatchEditorial = { title: string; text: string; removed: boolean };
export type MatchProgrammeEvent = ProgrammeEvent & { captureId:string };
export type MatchUpdate = {
  type: 'match-update'; version: 'semk2-match/1'; roomId: string; sourceKey: string;
  id: string; revision: number; sequence: number; issuedAtMs: number; expiresAtMs: number;
  kind: 'score' | 'screen-score' | 'editorial' | 'programme-event'; score: MatchScore | null; editorial: MatchEditorial | null;
  programmeEvent?: MatchProgrammeEvent;
  signature: string;
};
export type MatchEntry = MatchUpdate;
export type ScoreSnapshot = MatchScore;
export type UnsignedMatchUpdate = Omit<MatchUpdate, 'signature'>;
// Keep recently read cards and their conversation available on the receiving page.
export const SCREEN_SCORE_HISTORY = 8;
export const MATCH_LIFETIME_MS = ROOM_LIFETIME_MS;
export const matchBytes = (value: string) => new TextEncoder().encode(value).length;
const exact = (value: unknown, keys: string[]) => !!value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const integer = (n: unknown, min: number, max: number): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= min && n <= max;
const text = (s: unknown, chars: number, bytes: number, multiline = false): s is string =>
  typeof s === 'string' && !!s.trim() && [...s].length <= chars && matchBytes(s) <= bytes &&
  !(multiline ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/).test(s);
const key = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9_-]{43}$/.test(s);
export const matchPayload = (entry: UnsignedMatchUpdate): Uint8Array<ArrayBuffer> =>
  new TextEncoder().encode(canonicalize({ domain: 'same-end.match-update.v1', entry }) || '');

function validProgrammeEvent(value:unknown) {
  const e=value as MatchProgrammeEvent;
  if(!exact(e, ['kind','captureId','atMs','detectedAtMs','startMs','endMs','signals',...(e?.score!==undefined?['score']:[])]) ||
     !['goal','ad-start','ad-end'].includes(e.kind) || !key(e.captureId) ||
     !integer(e.startMs,0,86_400_000)||!integer(e.endMs,e.startMs+1,86_400_000)||
     !integer(e.atMs,e.startMs,e.endMs)||!integer(e.detectedAtMs,e.atMs,86_400_000)||
     e.endMs>e.detectedAtMs ||
     (e.kind==='ad-start'&&e.atMs!==e.startMs)||(e.kind==='ad-end'&&e.atMs!==e.endMs)||
     !Array.isArray(e.signals)||!e.signals.length||e.signals.length>PROGRAMME_EVENT_SIGNALS.length||
     new Set(e.signals).size!==e.signals.length||e.signals.some(signal=>!PROGRAMME_EVENT_SIGNALS.includes(signal)))return false;
  if(e.score===undefined)return e.kind!=='goal'||(!e.signals.includes('scoreboard')&&e.signals.length>=2);
  const s=e.score;
  if(e.kind!=='goal'||!e.signals.includes('scoreboard')||
     !exact(s,['home','away','fromHome','fromAway','toHome','toAway'])||
     ![s.home,s.away].every(label=>typeof label==='string'&&/^[A-Z0-9]{2,5}$/.test(label))||s.home===s.away||
     ![s.fromHome,s.fromAway,s.toHome,s.toAway].every(n=>integer(n,0,30)))return false;
  return s.toHome>=s.fromHome&&s.toAway>=s.fromAway&&s.toHome+s.toAway===s.fromHome+s.fromAway+1;
}

/** A signature identifies the sharer, and does not verify the facts in an update. */
export function validateMatchUpdate(value: unknown, roomId: string, sourceKey: string, now = Date.now()): MatchUpdate {
  const e = value as MatchUpdate;
  if (!exact(e, ['type','version','roomId','sourceKey','id','revision','sequence','issuedAtMs','expiresAtMs','kind','score','editorial','signature',...(e?.kind==='programme-event'?['programmeEvent']:[])]) ||
      e.type !== 'match-update' || e.version !== 'semk2-match/1' || e.roomId !== roomId || e.sourceKey !== sourceKey ||
      !key(e.id) || !integer(e.revision, 0, 99) || !integer(e.sequence, 0, 1999) ||
      !integer(e.issuedAtMs, 0, Number.MAX_SAFE_INTEGER - MATCH_LIFETIME_MS) ||
      !integer(e.expiresAtMs, e.issuedAtMs + 1, e.issuedAtMs + MATCH_LIFETIME_MS) ||
      e.issuedAtMs > now + 60000 || e.expiresAtMs <= now || matchBytes(JSON.stringify(e)) > 4096) throw Error('Invalid match update');
  if (e.kind === 'score' || e.kind === 'screen-score') {
    const s = e.score;
    if (e.revision !== 0 || e.editorial !== null || !exact(s, e.kind === 'screen-score' ? ['home','away','homeGoals','awayGoals','minute','second'] : ['home','away','homeGoals','awayGoals','minute']) ||
        !text(s?.home, 40, 80) || !text(s?.away, 40, 80) || s.home.trim().toLowerCase() === s.away.trim().toLowerCase() ||
        !integer(s.homeGoals, 0, 30) || !integer(s.awayGoals, 0, 30) ||
        !(s.minute === null || integer(s.minute, 0, 150)) ||
        (e.kind === 'screen-score' && (!/^[A-Z]{2,4}$/.test(s.home) || !/^[A-Z]{2,4}$/.test(s.away) || !integer(s.minute, 0, 150) || !integer(s.second, 0, 59)))) throw Error('Invalid score');
  } else if (e.kind === 'editorial') {
    const d = e.editorial;
    if (e.score !== null || !exact(d, ['title','text','removed']) || typeof d?.removed !== 'boolean' ||
        (d.removed ? (e.revision === 0 || d.title !== '' || d.text !== '') :
          (!text(d.title, 100, 400) || !text(d.text, 600, 1000, true) || matchBytes(d.title + d.text) > 1000))) throw Error('Invalid editorial');
  } else if (e.kind === 'programme-event') {
    if(e.revision!==0 || e.score!==null || e.editorial!==null || !validProgrammeEvent(e.programmeEvent))throw Error('Invalid programme event');
  } else throw Error('Invalid match kind');
  const { signature, ...unsigned } = e;
  if (!verifySourceSignature(signature, matchPayload(unsigned), sourceKey)) throw Error('Match signature rejected');
  return e;
}
export async function signMatchUpdate(unsigned: UnsignedMatchUpdate, privateKey: CryptoKey, stillCurrent: () => boolean = () => true): Promise<MatchUpdate | undefined> {
  if (!stillCurrent()) return;
  const signature = b64(new Uint8Array(await crypto.subtle.sign('Ed25519', privateKey, matchPayload(unsigned))));
  if (!stillCurrent()) return;
  return validateMatchUpdate({ ...unsigned, signature }, unsigned.roomId, unsigned.sourceKey);
}

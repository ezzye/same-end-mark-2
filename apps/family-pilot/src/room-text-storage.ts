import {validateCommentaryEntry, validateCommentaryFallback, type CommentaryEntry} from './commentary-room';
import {validateMatchUpdate, SCREEN_SCORE_HISTORY, type MatchUpdate} from './match-contract';
import {receiptTime, earliestReceipt} from './post-receipt-time';
import {validateTranscript, type TranscriptEntry} from './transcript-room';

export type RoomTextEntry = TranscriptEntry | CommentaryEntry | MatchUpdate;
export type RoomTextCopy = {entry: RoomTextEntry; receivedAt?: number; positionAt?:number; fallback?: CommentaryEntry};
export const roomTextKinds = ['automatic-transcript', 'ai-commentary', 'match-update'] as const;
type Kind = RoomTextEntry['type'];

const prefix = '\u0000room-text:';
export const roomTextKey = (scope: string, kind: Kind) => prefix + scope + ':' + kind;
export const roomTextRange = () => IDBKeyRange.bound(prefix, '\u0000room-text;', false, true);

function verifiedCopy(value: unknown, kind: Kind, room: string, source: string): RoomTextCopy {
  const {entry, receivedAt, positionAt, fallback} = value as RoomTextCopy;
  if (entry?.type !== kind) throw Error('Invalid room text kind');
  const when = {receivedAt:receiptTime(receivedAt), ...(receiptTime(positionAt)!==undefined ? {positionAt} : {})};
  switch (entry.type) {
    case 'automatic-transcript': return {entry:validateTranscript(entry,room,source), ...when};
    case 'ai-commentary': {
      const copy:RoomTextCopy={entry:validateCommentaryEntry(entry,room,source), ...when};
      if(fallback)try{copy.fallback=validateCommentaryFallback(fallback,entry)}catch{}
      return copy;
    }
    case 'match-update': return {entry:validateMatchUpdate(entry,room,source), ...when};
  }
}

type StoredRoomText = {ns: string; epoch: number; until: number; copies: RoomTextCopy[]};

export function expiredRoomText(row: StoredRoomText | undefined, now = Date.now()) {
  return !row || !Number.isSafeInteger(row.until) || row.until <= now;
}

export function roomTextCandidates(row: StoredRoomText | undefined, kind: Kind, epoch: number, until: number) {
  if (expiredRoomText(row) || row?.epoch !== epoch || row.until !== until || !Array.isArray(row.copies)) return [];
  return row.copies.slice(-600).filter(copy => copy?.entry?.type === kind && typeof copy.entry.id === 'string');
}

export function readRoomText(row: StoredRoomText | undefined, kind: Kind, epoch: number, until: number, room: string, source: string) {
  return roomTextCandidates(row,kind,epoch,until).flatMap(copy => {
    try { return [verifiedCopy(copy, kind, room, source)]; }
    catch { return []; }
  });
}

export function mergeRoomText(previous: RoomTextCopy[], incoming: RoomTextCopy[], kind: Kind, room: string, source: string) {
  const copies = new Map(previous.map(copy => [copy.entry.id, copy]));
  for (const item of incoming) {
    const copy = verifiedCopy(item, kind, room, source);
    const entry = copy.entry;
    let prior = copies.get(entry.id);
    if (prior) {
      try { prior = verifiedCopy(prior,kind,room,source); }
      catch { prior = undefined; }
    }
    if (prior) {
      const old = prior.entry;
      if (entry.signature===old.signature) {
        copies.set(entry.id,{...prior,receivedAt:earliestReceipt(prior.receivedAt,copy.receivedAt),...(prior.positionAt!==undefined||copy.positionAt!==undefined?{positionAt:earliestReceipt(prior.positionAt,copy.positionAt)}:{}),fallback:prior.fallback??copy.fallback});
        continue;
      }
      if (entry.revision < old.revision || old.type === 'ai-commentary' && old.withdrawn) continue;
      if (entry.revision === old.revision &&
          !(old.type === 'ai-commentary' && old.version === 'semk2-commentary/2' &&
            entry.type === 'ai-commentary' && ['semk2-commentary/3','semk2-commentary/4','semk2-commentary/5'].includes(entry.version))) continue;
      if(prior.positionAt!==undefined)copy.positionAt=earliestReceipt(prior.positionAt,copy.positionAt);
      copy.receivedAt = earliestReceipt(prior.receivedAt, copy.receivedAt);
    }
    copies.set(entry.id, copy);
  }
  const records = [...copies.values()];
  if (kind === 'automatic-transcript') return records.slice(-600);
  if (kind === 'ai-commentary') return records.slice(-200);
  const match = records.filter((copy): copy is {entry: MatchUpdate; receivedAt?: number} => copy.entry.type === 'match-update');
  const signedOrder = (a: typeof match[number], b: typeof match[number]) => a.entry.sequence - b.entry.sequence;
  return (['editorial','score','screen-score','programme-event'] as const).flatMap(group =>
    match.filter(copy => copy.entry.kind === group).sort(signedOrder).slice(-(group === 'screen-score' ? SCREEN_SCORE_HISTORY : 60))).sort(signedOrder);
}

import type {TranscriptEntry} from './transcript-room';

type CaptureScope = {
  roomId: string;
  sourceKey: string;
  session: number;
  source: object;
  startedAt: number;
};
type SignedInterval = { raw: string; startMs: number; endMs: number };
const maxEntries = 200;

/** Timing of locally signed speech. Never infer its position from arrival at a peer. */
export function createLocalScoreEvidence() {
  let active: CaptureScope | undefined;
  const entries = new Map<string, SignedInterval>();

  function isCurrent(scope: CaptureScope) {
    return active?.roomId === scope.roomId && active.sourceKey === scope.sourceKey &&
      active.session === scope.session && active.source === scope.source && active.startedAt === scope.startedAt;
  }

  return {
    begin(scope: CaptureScope) {
      entries.clear();
      active = {...scope};
    },
    clearIntervals() { entries.clear(); },
    clear() {
      entries.clear();
      active = undefined;
    },
    record(scope: CaptureScope, entry: TranscriptEntry) {
      if (!isCurrent(scope) || !Number.isFinite(scope.startedAt) || entry.roomId !== scope.roomId ||
          entry.sourceKey !== scope.sourceKey || !entry.signature || !Number.isSafeInteger(entry.startMs) ||
          !Number.isSafeInteger(entry.endMs) || entry.startMs < 0 || entry.endMs <= entry.startMs) return false;
      // Revisions replace their old timing and move to the end of the bounded history.
      entries.delete(entry.id);
      entries.set(entry.id, {raw: JSON.stringify(entry), startMs: entry.startMs, endMs: entry.endMs});
      if (entries.size > maxEntries) entries.delete(entries.keys().next().value!);
      return true;
    },
    positions(scope: CaptureScope, proof: readonly TranscriptEntry[]) {
      if (!isCurrent(scope) || !proof.length) return;
      const positions = [];
      for (const entry of proof) {
        const interval = entries.get(entry.id);
        if (!interval || interval.raw !== JSON.stringify(entry)) return;
        positions.push({recordingId: 'source', startMs: interval.startMs, endMs: interval.endMs, uncertaintyMs: 1000});
      }
      return positions;
    },
  };
}

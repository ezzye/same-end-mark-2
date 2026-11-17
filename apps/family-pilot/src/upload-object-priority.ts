import type { ClipCard } from './clip-contract';
import type { CommentaryEntry } from './commentary-room';
import type { ProgrammePosition } from './programme-position';
import { keyMomentClips } from './key-moment-clips';

type UploadPriorityContext = {
  entries: readonly CommentaryEntry[];
  proofState: (entry: CommentaryEntry) => 'current' | 'unknown' | 'stale';
  clips: readonly ClipCard[];
  position: (
    kind: 'clip' | 'transcript',
    id: string,
  ) => ProgrammePosition | undefined;
  /** Every locally servable clip association, including other source rooms. */
  associations: readonly ClipCard[];
  /** The hash also serves a non-clip object. */
  otherServable: boolean;
};

/** A local, per-transfer hint; shared or uncertain hashes remain routine. */
export function preferUploadObject(context: UploadPriorityContext): boolean {
  if (context.otherServable || !context.associations.length) return false;
  const preferred = keyMomentClips(
    context.entries.filter((e) => e.kind === 'key-moment' && !e.edited),
    (e) => (context.proofState(e) === 'current' ? 'current' : 'stale'),
    context.clips,
    context.position,
  );
  return context.associations.every(
    (card) =>
      preferred.has(card.clipId) &&
      context.clips.some(
        (current) =>
          current.clipId === card.clipId &&
          current.roomId === card.roomId &&
          current.sourceKey === card.sourceKey &&
          current.signature === card.signature,
      ),
  );
}

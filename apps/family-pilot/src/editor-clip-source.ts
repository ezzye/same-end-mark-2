import type {CommentaryEntry} from './commentary-room';
import {isDeskVersion} from './desk-version';
import {eventFromEditorCitations, type EventEvidence, type EventSelectionContext, type TranscriptEvent} from './transcript-event-selection';

type Source = {
  context: (recordingId: string) => EventSelectionContext;
  standing: (post: CommentaryEntry) => boolean;
  includeNotable?: () => boolean;
  offer: (event: TranscriptEvent, current: () => boolean, post: CommentaryEntry) => boolean;
};
type Observed = {item: EventEvidence; validWindow: () => boolean};

/** One capture session. Only the local signing path offers a post. Remember just
 * enough recent speech observations for an Editor reply to arrive after signing. */
export function createEditorClipSource(source: Source) {
  const observed = new Map<string, Observed>();
  type Prepared = {event: TranscriptEvent; current: () => boolean};
  type Candidate = {post: CommentaryEntry; until: number; prepared?: Prepared};
  const pending = new Map<string, Candidate>();
  // Two recent decisions can wait for a position signature or a busy recorder.
  // The capture ring itself checks whether any usable video still exists.
  const waitMs = 30_000;

  function prepare(post: CommentaryEntry): Prepared | undefined {
    const cited: Observed[] = [];
    for (const proof of post.evidence) {
      const row = observed.get(proof.transcript.id);
      if (!row) return; // The position may still be signing.
      if (row.item.entry.signature !== proof.transcript.signature) throw Error('Transcript changed');
      cited.push(row);
    }
    if (!cited.length) throw Error('Missing source words');
    const start = Math.min(...cited.map(row => row.item.entry.startMs));
    const end = Math.max(...cited.map(row => row.item.entry.endMs));
    const recordingId = cited[0].item.position.recordingId;
    const span = [...observed.values()].filter(({item}) => item.position.recordingId === recordingId &&
      item.entry.startMs >= start && item.entry.endMs <= end).sort((a,b) => a.item.entry.startMs - b.item.entry.startMs);
    // Intermediate signed speech can establish continuity, but only the words
    // actually cited by the Editor determine the event bounds and attribution.
    const ctx = source.context(recordingId);
    const event = eventFromEditorCitations(cited.map((row, i) => ({item:row.item, quote:post.evidence[i].quote})),
      span.map(row => row.item), ctx);
    const current = () => ctx.current() && source.standing(post) && span.every(row => {
      const {entry, position} = row.item;
      return observed.get(entry.id) === row && row.validWindow() && ctx.subject(entry.id)?.signature === entry.signature &&
        ctx.position(entry.id)?.signature === position.signature && position.expiresAtMs > ctx.now();
    });
    return {event, current};
  }

  function retry() {
    for (const [id, item] of pending) {
      if (performance.now() >= item.until || !source.standing(item.post)) {pending.delete(id); continue;}
      // Cache validation of signatures. Subsequent fragments recheck the live
      // references and the recorder's capacity without redoing cryptography.
      try {item.prepared ??= prepare(item.post);}
      catch {pending.delete(id); continue;}
      const prepared = item.prepared;
      if (prepared && (!prepared.current() || source.offer(prepared.event, prepared.current, item.post))) pending.delete(id);
    }
  }

  return {
    observe(item: EventEvidence, validWindow: () => boolean) {
      if (observed.get(item.entry.id)?.item.position.signature !== item.position.signature)
        observed.set(item.entry.id, {item, validWindow});
      if (observed.size > 32) observed.delete(observed.keys().next().value!);
      retry();
    },
    issued(post: CommentaryEntry) {
      pending.delete(post.id);
      if (!isDeskVersion(post.version) || post.edited || post.withdrawn) return;
      const keyMoment = post.kind === 'key-moment';
      const selected = source.includeNotable?.()
        ? keyMoment || (post.kind === 'update' && (post.significance ?? 0) >= 2)
        : keyMoment && post.significance === 3;
      if (!selected) return;
      if (pending.size >= 2) pending.delete(pending.keys().next().value!);
      pending.set(post.id, {post, until:performance.now()+waitMs});
      retry();
    },
    retry,
    clear() { observed.clear(); pending.clear(); },
  };
}

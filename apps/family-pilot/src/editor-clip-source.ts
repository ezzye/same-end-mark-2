import type {CommentaryEntry} from './commentary-room';
import type {EditorPost} from './commentary-contract';
import type {TranscriptEntry} from './transcript-room';
import {isDeskVersion} from './desk-version';
import {eventFromEditorCitations, type EventEvidence, type EventSelectionContext, type TranscriptEvent} from './transcript-event-selection';

export type EditorClipJudgment = Pick<EditorPost, 'kind' | 'significance' | 'headline' | 'evidence'>;
type ClipProof = Pick<CommentaryEntry, 'kind' | 'significance' | 'headline' | 'evidence'>;
type Source = {
  context: (recordingId: string) => EventSelectionContext;
  standing: (post: CommentaryEntry) => boolean;
  sparseNonFootball?: () => boolean;
  offer: (event: TranscriptEvent, current: () => boolean, post: ClipProof) => boolean;
};
type Observed = {item: EventEvidence; validWindow: () => boolean};

const headlineWords = (text: string) => new Set((text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])
  .map(word => word.replace(/(?:ing|ed|es|s)$/u,'')));

/** One capture session. A local signed post or a checked local judgment can
 * select media, using only current signed speech and recording positions. */
export function createEditorClipSource(source: Source) {
  const observed = new Map<string, Observed>();
  type Prepared = {event: TranscriptEvent; current: () => boolean; retained: () => boolean};
  type Candidate = {post: ClipProof; current: () => boolean; until: number; prepared?: Prepared[]};
  const pending = new Map<string, Candidate>();
  // Two recent decisions can wait for a position signature or a busy recorder.
  // The capture ring itself checks whether any usable video still exists.
  const waitMs = 30_000;

  function prepare({post,current:stillCurrent}: Candidate): Prepared[] | undefined {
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
    const ctx = source.context(recordingId);
    const citations = cited.map((row, i) => ({item:row.item, quote:post.evidence[i].quote}));
    function prepareEvent(event: TranscriptEvent, supporting: Observed[]): Prepared {
      const current = () => ctx.current() && stillCurrent() && supporting.every(row => {
        const {entry, position} = row.item;
        return observed.get(entry.id) === row && row.validWindow() && ctx.subject(entry.id)?.signature === entry.signature &&
          ctx.position(entry.id)?.signature === position.signature && position.expiresAtMs > ctx.now();
      });
      const retained = () => ctx.retained(recordingId, event.startMs - event.uncertaintyMs, event.endMs + event.uncertaintyMs);
      return {event, current, retained};
    }
    // Intermediate signed speech can establish continuity, but only the words
    // actually cited by the Editor determine the event bounds and attribution.
    const prepareSpan = () => prepareEvent(eventFromEditorCitations(citations, span.map(row => row.item), ctx), span);
    if (!source.sparseNonFootball?.() || cited.length < 2) return [prepareSpan()];

    const continuity = cited[0].item.window.continuity;
    if (cited.some(({item}) => item.position.recordingId !== recordingId || item.window.continuity !== continuity))
      throw Error('Editor citations cross a capture break');

    const offsets = cited.flatMap(({item:{entry,position}}) => [
      position.startMs - entry.startMs, position.endMs - entry.endMs,
    ].map(offset => ({offset, uncertainty:position.uncertaintyMs})));
    if (Math.max(...offsets.map(sample => sample.offset - sample.uncertainty)) >
        Math.min(...offsets.map(sample => sample.offset + sample.uncertainty)))
      throw Error('Inconsistent recording clock');

    // A general-programme post can connect events well beyond a single clip.
    // Validate each citation on its own. Prefer the headline's event when the
    // full passage cannot be cut, then the newest supporting excerpt. Both
    // citations must remain current, but the clip's proof names only its excerpt.
    const headline = headlineWords(post.headline ?? '');
    const excerpts = citations.map(citation => ({
      prepared:prepareEvent(eventFromEditorCitations([citation], [citation.item], ctx), cited),
      relevance:[...headlineWords(citation.quote)].filter(word => headline.has(word)).length,
    })).sort((a, b) => b.relevance - a.relevance || b.prepared.event.endMs - a.prepared.event.endMs)
      .map(option => option.prepared);
    try {return [prepareSpan(), ...excerpts];}
    catch {return excerpts;}
  }

  function retry(offering?: string) {
    let offered = false;
    for (const [id, item] of pending) {
      if (performance.now() >= item.until || !item.current()) {pending.delete(id); continue;}
      // Cache validation of signatures. Subsequent fragments recheck the live
      // references and the recorder's capacity without redoing cryptography.
      try {item.prepared ??= prepare(item);}
      catch {pending.delete(id); continue;}
      if (!item.prepared) continue;
      const current = item.prepared.filter(option => option.current());
      if (!current.length) {pending.delete(id); continue;}
      const selected = current.find(option => option.retained());
      if (selected && source.offer(selected.event, selected.current, item.post)) {
        pending.delete(id);
        if (offering === id) offered = true;
      }
    }
    return offered;
  }

  function queue(id: string, post: ClipProof, current: () => boolean) {
    if (pending.has(id)) return false;
    if (pending.size >= 2) pending.delete(pending.keys().next().value!);
    pending.set(id, {post, current, until:performance.now()+waitMs});
    return retry(id) || pending.has(id);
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
      const selected = source.sparseNonFootball?.()
        ? keyMoment || (post.kind === 'update' && (post.significance ?? 0) >= 2)
        : keyMoment && post.significance === 3;
      if (!selected) return;
      queue(post.id, post, () => source.standing(post));
    },
    checked(judgment: EditorClipJudgment, snapshot: readonly TranscriptEntry[], current: () => boolean) {
      if (!source.sparseNonFootball?.() || !current() || pending.size >= 2 || judgment.significance < 2 ||
          (judgment.kind !== 'key-moment' && judgment.kind !== 'update')) return false;
      const evidence: ClipProof['evidence'] = [];
      for (const citation of judgment.evidence) {
        const transcript = snapshot.find(entry => entry.id === citation.id && entry.revision === citation.revision);
        if (!transcript || !transcript.text.includes(citation.quote)) return false;
        evidence.push({transcript, quote:citation.quote});
      }
      if (!evidence.length) return false;
      const key = 'judgment:' + evidence.map(item => item.transcript.signature).sort().join(':');
      return queue(key, {...judgment, evidence}, () => source.sparseNonFootball?.() === true && current());
    },
    retry,
    clear() { observed.clear(); pending.clear(); },
  };
}

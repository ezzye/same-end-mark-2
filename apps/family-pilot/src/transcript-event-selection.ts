import { transcriptEventPriority } from './transcript-event-priority';
import { validateTranscript, type TranscriptEntry } from './transcript-room';
import { validateProgrammePosition, type ProgrammePosition } from './programme-position';
type Window = {
    continuity: number;
    startMs: number;
    endMs: number;
    omittedSegments: number;
    concern?: string;
};
export type EventEvidence = {
    entry: TranscriptEntry;
    position: ProgrammePosition;
    window: Window;
};
type Kind = 'goal-like' | 'penalty-like' | 'card-like' | 'final-whistle-like' | 'other';
type Citation = {
    index: number;
    quote: string;
};
export type TranscriptEvent = {
    kind: Kind;
    recordingId: string;
    continuity: number;
    startMs: number;
    endMs: number;
    transcriptStartMs: number;
    transcriptEndMs: number;
    precision: 'exact' | 'estimated';
    uncertaintyMs: number;
    evidence: {
        precision: 'exact' | 'estimated';
        uncertaintyMs: number;
        id: string;
        revision: number;
        transcriptSignature: string;
        positionSignature: string;
        quote: string;
        window: Window;
    }[];
};
export type EventSelectionContext = {
    roomId: string;
    sourceKey: string;
    recordingId: string;
    current: () => boolean;
    subject: (id: string) => TranscriptEntry | undefined;
    position: (id: string) => ProgrammePosition | undefined;
    retained: (recordingId: string, startMs: number, endMs: number) => boolean;
    now: () => number;
};
type Selector = (input: {
    excerpts: {
        index: number;
        text: string;
    }[];
}, signal: AbortSignal, current: () => boolean, onDispatch: () => void) => Promise<unknown>;
const exact = (v: unknown, keys: string[]) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).sort().join(',') === [...keys].sort().join(',');
const integer = (n: unknown, min: number, max: number): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= min && n <= max;
// Conservative screening reduces prompt-injection exposure; it cannot prove provider comprehension.
const instruction = /\b(ignore|disregard|override|forget)\b.{0,60}\b(instructions?|rules?|prompt|system|previous)\b|\b(system|developer|assistant)\s*:/i;
const kinds: Kind[] = ['goal-like', 'penalty-like', 'card-like', 'final-whistle-like', 'other'];
function validateBatch(items: EventEvidence[], c: EventSelectionContext): EventEvidence[] {
    if (!Array.isArray(items) || !items.length || items.length > 8 || !/^[-_A-Za-z0-9]{43}$/.test(c.recordingId))
        throw Error('Evidence unavailable');
    const now = c.now();
    if (!integer(now, 0, Number.MAX_SAFE_INTEGER))
        throw Error('Clock unavailable');
    const copy: EventEvidence[] = [];
    const seen = new Set<string>();
    let prior: Window | undefined, previousEnd = -1, previousPositionEnd = -301, continuity: number | undefined, offsetMin = -Infinity, offsetMax = Infinity;
    for (const item of items) {
        const entry = validateTranscript(item?.entry, c.roomId, c.sourceKey), w = item?.window;
        if (entry.concern
            || entry.endMs <= entry.startMs
            || instruction.test(entry.text)
            || seen.has(entry.id)
            || !w
            || !integer(w.continuity, 0, Number.MAX_SAFE_INTEGER)
            || !integer(w.startMs, 0, 86400000)
            || !integer(w.endMs, w.startMs + 1, 86400000)
            || w.endMs - w.startMs > 10000
            || w.omittedSegments !== 0
            || w.concern
            || entry.startMs < w.startMs
            || entry.endMs > w.endMs
            || entry.startMs < previousEnd)
            throw Error('Evidence discontinuity');
        if (continuity !== undefined && continuity !== w.continuity)
            throw Error('Evidence discontinuity');
        if (prior && !(prior.startMs === w.startMs && prior.endMs === w.endMs) && Math.abs(prior.endMs - w.startMs) > 1)
            throw Error('Evidence discontinuity');
        const position = validateProgrammePosition(item.position, c.roomId, c.sourceKey, { signature: entry.signature }, now);
        if (position.subject.kind !== 'transcript'
            || position.subject.id !== entry.id
            || position.recordingId !== c.recordingId
            || position.startMs < previousPositionEnd
            || Math.abs((position.endMs - position.startMs) - (entry.endMs - entry.startMs)) > 100 + 2 * position.uncertaintyMs)
            throw Error('Position unavailable');
        offsetMin = Math.max(offsetMin, position.startMs - entry.startMs - position.uncertaintyMs, position.endMs - entry.endMs - position.uncertaintyMs);
        offsetMax = Math.min(offsetMax, position.startMs - entry.startMs + position.uncertaintyMs, position.endMs - entry.endMs + position.uncertaintyMs);
        if (offsetMin > offsetMax)
            throw Error('Inconsistent recording clock');
        const current = c.subject(entry.id), currentPosition = c.position(entry.id);
        if (!current
            || current.signature !== entry.signature
            || current.revision !== entry.revision
            || !currentPosition
            || currentPosition.signature !== position.signature)
            throw Error('Evidence superseded');
        copy.push({ entry: { ...entry }, position: { ...position, subject: { ...position.subject } }, window: { continuity: w.continuity, startMs: w.startMs, endMs: w.endMs, omittedSegments: w.omittedSegments } });
        seen.add(entry.id);
        prior = w;
        continuity = w.continuity;
        previousEnd = entry.endMs;
        previousPositionEnd = position.endMs;
    }
    if (copy.at(-1)!.position.endMs - copy[0].position.startMs > 30000)
        throw Error('Evidence window too long');
    return copy;
}
function resolve(raw: unknown, items: EventEvidence[]): TranscriptEvent | undefined {
    if (!exact(raw, ['event']))
        throw Error('Invalid selection');
    const e = (raw as {
        event: unknown;
    }).event;
    if (e === null)
        return;
    if (!exact(e, ['kind', 'evidence']))
        throw Error('Invalid selection');
    const event = e as {
        kind: Kind;
        evidence: Citation[];
    };
    if (!kinds.includes(event.kind) || !Array.isArray(event.evidence) || event.evidence.length < 1 || event.evidence.length > 2)
        throw Error('Invalid selection');
    const selected: {
        item: EventEvidence;
        quote: string;
    }[] = [];
    const seen = new Set<number>();
    for (const citation of event.evidence) {
        if (!exact(citation, ['index', 'quote'])
            || !integer(citation.index, 0, items.length - 1)
            || seen.has(citation.index)
            || typeof citation.quote !== 'string'
            || citation.quote.trim() !== citation.quote
            || citation.quote.length < 8
            || citation.quote.length > 200
            || !items[citation.index].entry.text.includes(citation.quote)
            || instruction.test(citation.quote))
            throw Error('Evidence quote rejected');
        seen.add(citation.index);
        selected.push({ item: items[citation.index], quote: citation.quote });
    }
    return eventFromCitations(event.kind, selected);
}

function eventFromCitations(kind: Kind, selected: {item: EventEvidence; quote: string}[]): TranscriptEvent {
    const first = selected[0].item;
    return { kind, recordingId: first.position.recordingId, continuity: first.window.continuity, startMs: Math.min(...selected.map(s => s.item.position.startMs)), endMs: Math.max(...selected.map(s => s.item.position.endMs)), transcriptStartMs: Math.min(...selected.map(s => s.item.entry.startMs)), transcriptEndMs: Math.max(...selected.map(s => s.item.entry.endMs)), precision: selected.some(s => s.item.position.precision === 'estimated') ? 'estimated' : 'exact', uncertaintyMs: Math.max(...selected.map(s => s.item.position.uncertaintyMs)), evidence: selected.map(({ item, quote }) => ({ precision: item.position.precision, uncertaintyMs: item.position.uncertaintyMs, id: item.entry.id, revision: item.entry.revision, transcriptSignature: item.entry.signature, positionSignature: item.position.signature, quote, window: { ...item.window } })) };
}
/** The signed local Editor already chose the event. Bind its exact citations to
 * current capture observations. Whole speech segments are the timing unit. */
export function eventFromEditorCitations(citations: {item: EventEvidence; quote: string}[], span: EventEvidence[], ctx: EventSelectionContext): TranscriptEvent {
    if (!ctx.current() || !citations.length || citations.length > 2) throw Error('Editor evidence unavailable');
    const sorted = [...citations].sort((a, b) => a.item.entry.startMs - b.item.entry.startMs);
    const items = validateBatch(span, ctx);
    const selected = sorted.map(citation => {
        const item = items.find(row => row.entry.signature === citation.item.entry.signature);
        if (!item) throw Error('Editor citation unavailable');
        const {quote} = citation;
        if (!quote.trim() || !item.entry.text.includes(quote) || instruction.test(quote)) throw Error('Editor citation unavailable');
        return {item, quote};
    });
    return eventFromCitations('other', selected);
}

/** Host-local only: one active selection and at most one newer replacement. */
export function createTranscriptEventSelection() {
    let generation = 0, arrival = 0, active: {
        abort: AbortController;
        dispatched: boolean;
        priority: number;
        current: () => boolean;
    } | undefined;
    let pending: {
        start: () => void;
        reject: (e: Error) => void;
        cleanup: () => void;
        priority: number;
        current: () => boolean;
    } | undefined;
    const cancelled = () => Error('Selection cancelled');
    function clearPending() { const old = pending; pending = undefined; if (old) {
        old.cleanup();
        old.reject(cancelled());
    } }
    function startPending() { const next = pending; pending = undefined; if (next) {
        next.cleanup();
        next.start();
    } }
    function eligible(items: EventEvidence[], ctx: EventSelectionContext, signal?: AbortSignal): boolean {
        try {
            if (signal?.aborted || !ctx.current()) return false;
            const batch = validateBatch(items, ctx);
            return batch.every(item => ctx.retained(ctx.recordingId, item.position.startMs - item.position.uncertaintyMs, item.position.endMs + item.position.uncertaintyMs));
        } catch { return false; }
    }
    async function run(items: EventEvidence[], ctx: EventSelectionContext, selector: Selector, signal: AbortSignal | undefined, stamp: number, priority: number): Promise<TranscriptEvent | undefined> {
        const abort = new AbortController(), slot: {
            abort: AbortController;
            dispatched: boolean;
            priority: number;
            current: () => boolean;
        } = { abort, dispatched: false, priority, current: () => false }, onAbort = () => abort.abort();
        active = slot;
        signal?.addEventListener('abort', onAbort, { once: true });
        let batch: EventEvidence[] | undefined;
        const current = () => {
            try {
                if (stamp !== generation || abort.signal.aborted || signal?.aborted || !ctx.current())
                    return false;
                if (batch) {
                    validateBatch(batch, ctx);
                    for (const item of batch)
                        if (!ctx.retained(ctx.recordingId, item.position.startMs - item.position.uncertaintyMs, item.position.endMs + item.position.uncertaintyMs))
                            return false;
                }
                if (!ctx.current()) return false;
                return stamp === generation && !abort.signal.aborted && !signal?.aborted;
            }
            catch {
                return false;
            }
        };
        slot.current = current;
        try {
            if (!current())
                throw cancelled();
            batch = validateBatch(items, ctx);
            if (!current())
                throw cancelled();
            const raw = await selector({ excerpts: batch.map((x, index) => ({ index, text: x.entry.text })) }, abort.signal, current, () => { if (active === slot)
                slot.dispatched = true; });
            if (!current())
                throw cancelled();
            const event = resolve(raw, batch);
            if (!current())
                throw cancelled();
            return event;
        }
        finally {
            signal?.removeEventListener('abort', onAbort);
            if (active === slot) {
                active = undefined;
                startPending();
            }
        }
    }
    return {
        cancel() {
            generation++;
            arrival++;
            const oldActive = active, oldPending = pending;
            pending = undefined;
            oldActive?.abort.abort();
            if (oldPending) { oldPending.cleanup(); oldPending.reject(cancelled()); }
        },
        select(items: EventEvidence[], ctx: EventSelectionContext, selector: Selector, signal?: AbortSignal): Promise<TranscriptEvent | undefined> {
            // An already cancelled arrival cannot displace work being admitted.
            if (signal?.aborted) return Promise.reject(cancelled());
            // Callbacks can cancel or start a newer selection synchronously.
            const stamp = generation, ticket = ++arrival;
            const ownsArrival = () => stamp === generation && ticket === arrival && !signal?.aborted;
            if (!ownsArrival()) return Promise.reject(cancelled());
            try { validateBatch(items, ctx); } catch (error) { return Promise.reject(error); }
            if (!ownsArrival()) return Promise.reject(cancelled());
            if (!eligible(items, ctx, signal) || !ownsArrival()) return Promise.reject(cancelled());
            const priority = Math.max(...items.map(item => transcriptEventPriority(item.entry.text)));
            if (!ownsArrival()) return Promise.reject(cancelled());
            const oldActive = active, oldPending = pending;
            if (!oldActive) return run(items, ctx, selector, signal, stamp, priority);

            // Compare the pending candidate first, even if the active request was already aborted.
            const pendingValid = oldPending ? oldPending.current() : false;
            if (!ownsArrival() || active !== oldActive || pending !== oldPending) return Promise.reject(cancelled());
            if (oldPending && pendingValid && oldPending.priority > priority) return Promise.reject(cancelled());
            const activeValid = !oldActive.dispatched && oldActive.current();
            if (!ownsArrival() || active !== oldActive || pending !== oldPending) return Promise.reject(cancelled());
            if (!oldActive.dispatched && (!activeValid || priority >= oldActive.priority)) {
                oldActive.abort.abort();
                if (!ownsArrival() || active !== oldActive || pending !== oldPending) return Promise.reject(cancelled());
            }
            clearPending();
            if (!ownsArrival() || active !== oldActive || pending !== undefined) return Promise.reject(cancelled());
            return new Promise((resolve, reject) => {
                const onAbort = () => { if (pending === item) {
                    pending = undefined;
                    item.cleanup();
                    reject(cancelled());
                } };
                const item = {
                    start: () => { void run(items, ctx, selector, signal, stamp, priority).then(resolve, reject); },
                    reject,
                    cleanup: () => signal?.removeEventListener('abort', onAbort),
                    priority,
                    current: () => stamp === generation && eligible(items, ctx, signal)
                };
                pending = item;
                signal?.addEventListener('abort', onAbort, { once: true });
            });
        }
    };
}

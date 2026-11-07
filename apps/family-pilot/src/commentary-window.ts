import type {TranscriptEntry} from './transcript-room';

// Recording-relative times are comparable only within the controller's current source.
const MAX_GAP_MS = 8000;
const MAX_WINDOW_MS = 25000;
const ending = /\b(?:final whistle|full[ -]?time|(?:match|game) (?:is over|has ended|has finished)|(?:this|that|it) (?:ends|concludes) (?:our|the|this|that) (?:[a-z-]+\s+){0,2}(?:match|game))\b/i;
const qualified = /\b(?:no|not|never|would|could|might|may|if|unless|before|until)\b|n['’]t\b/i;

// A conservative English scheduling hint, not evidence of a result or a new match.
// Negation/speculation in the same sentence leaves continuity undecided.
function hasEndingCue(text: string): boolean {
    return text.split(/[.!?;]+/).some(sentence => ending.test(sentence) && !qualified.test(sentence));
}

function breaksAfter(previous: TranscriptEntry, next: TranscriptEntry): boolean {
    return next.startMs - previous.endMs > MAX_GAP_MS ||
        (next.startMs >= previous.endMs && hasEndingCue(previous.text));
}

/** Return the newest continuous source-time window, leaving older backlogged words behind. */
export function latestCommentaryWindow(entries: readonly TranscriptEntry[]): TranscriptEntry[] {
    const ordered = [...entries].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
    if (!ordered.length) return [];
    let start = ordered.length - 1;
    const end = ordered[start].endMs;
    while (start > 0 && !breaksAfter(ordered[start - 1], ordered[start]) &&
        end - ordered[start - 1].startMs <= MAX_WINDOW_MS) start--;
    return ordered.slice(start);
}

/** A later clear break fences the old update; adjacent speech alone does not. */
export function commentaryWindowCurrent(snapshot: readonly TranscriptEntry[], newer: readonly TranscriptEntry[]): boolean {
    if (!snapshot.length) return false;
    let previous = snapshot[snapshot.length - 1];
    const ordered = [...newer].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
    for (const item of ordered) {
        if (item.endMs <= previous.endMs) continue;
        if (breaksAfter(previous, item)) return false;
        previous = item;
    }
    return true;
}

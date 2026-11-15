import type {TranscriptEntry} from './transcript-room';

// Recording-relative times are comparable only within the controller's current source.
export const MAX_COMMENTARY_WINDOW_MS = 25000;
const ending = /\b(?:final whistle|full[ -]?time|(?:match|game) (?:is over|has ended|has finished)|(?:this|that|it) (?:ends|concludes) (?:our|the|this|that) (?:[a-z-]+\s+){0,2}(?:match|game))\b/i;
const qualified = /\b(?:no|not|never|would|could|might|may|if|unless|before|until)\b|n['’]t\b/i;

// A conservative English scheduling hint, not evidence of a result or a new match.
// Negation/speculation in the same sentence leaves continuity undecided.
function hasEndingCue(text: string): boolean {
    return text.split(/[.!?;]+/).some(sentence => ending.test(sentence) && !qualified.test(sentence));
}

function breaksAfter(previous: TranscriptEntry, next: TranscriptEntry, maxMs = MAX_COMMENTARY_WINDOW_MS): boolean {
    // A pause inside the already bounded source window must not erase useful
    // context. The model sees the separate excerpts and must establish any
    // relationship from their words; these offsets do not prove continuity.
    return next.startMs - previous.endMs > maxMs ||
        (next.startMs >= previous.endMs && hasEndingCue(previous.text));
}

/** Return the newest continuous source-time window, leaving older backlogged words behind. */
export function latestCommentaryWindow(entries: readonly TranscriptEntry[], maxMs = MAX_COMMENTARY_WINDOW_MS): TranscriptEntry[] {
    const ordered = [...entries].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
    if (!ordered.length) return [];
    let start = ordered.length - 1;
    let end = ordered[start].endMs;
    if (end - ordered[start].startMs > maxMs) return [];
    while (start > 0 && !breaksAfter(ordered[start - 1], ordered[start], maxMs)) {
        const candidateEnd = Math.max(end, ordered[start - 1].endMs);
        if (candidateEnd - ordered[start - 1].startMs > maxMs) break;
        end = candidateEnd;
        start--;
    }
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

// This recognizes a scheduling cue only; it does not establish which event was corrected.
export function isCorrectionCue(text:string):boolean {
 return /^(?:\s*\[[^\]\r\n]{1,30}\]\s*){0,3}\s*(?:correction|clarification|retraction|to clarify|to correct the record)\b/iu.test(text);
}

/** A later explicit correction may make an older in-flight claim unsafe to
 * present after it. This is a conservative publication fence, not a claim
 * that the two excerpts concern the same event. */
export function correctionAfter(snapshot:readonly TranscriptEntry[],newer:readonly TranscriptEntry[]):boolean {
 if(!snapshot.length)return false;
 const end=Math.max(...snapshot.map(t=>t.endMs));
 return newer.some(t=>t.startMs>=end&&isCorrectionCue(t.text));
}

import type {TranscriptEntry} from './transcript-room';

/** A presentation-only collection; every member remains a separate signed excerpt. */
export type TranscriptPassage={members:TranscriptEntry[]};
// Pair complete excerpts rather than growing a single card for a whole minute.
export const PASSAGE_MAX_MEMBERS=2;
export const PASSAGE_MAX_SPAN_MS=60000;
export const PASSAGE_MAX_GAP_MS=10000;

/** V1 does not identify capture epochs, so a match never proves continuous audio. */
export function canAppendTranscript(passage:TranscriptPassage,next:TranscriptEntry):boolean {
 const first=passage.members[0],last=passage.members.at(-1);
 if(!first||!last||passage.members.length>=PASSAGE_MAX_MEMBERS||first.endMs<=first.startMs||last.endMs<=last.startMs)return false;
 if(next.roomId!==first.roomId||next.sourceKey!==first.sourceKey)return false;
 if(!Number.isSafeInteger(next.startMs)||!Number.isSafeInteger(next.endMs)||next.startMs>=next.endMs)return false;
 return next.startMs>=last.endMs&&next.startMs-last.endMs<=PASSAGE_MAX_GAP_MS&&next.endMs-first.startMs<=PASSAGE_MAX_SPAN_MS;
}

import type {TranscriptEntry} from './transcript-room';

/** A presentation-only collection; every member remains a separate signed excerpt. */
export type TranscriptPassage={members:TranscriptEntry[]; uncertainStart?:boolean};
/** Punctuation is a presentation cue, not evidence of correct recognition. */
export function completeTextEnd(text:string):number { const re=/[.!?](?:["'”’)]*)?(?=\s|$)/gu; let match:RegExpExecArray|null, end=0; while((match=re.exec(text)))end=match.index+match[0].length; return end; }
export function passageComplete(p:TranscriptPassage):boolean { const t=p.members.map(x=>x.text).join(' ');return completeTextEnd(t)===t.trimEnd().length; }
// Group a bounded run of complete, separately signed excerpts.
export const PASSAGE_MAX_MEMBERS=4;
export const PASSAGE_PENDING_MAX_MEMBERS=32;
export const PASSAGE_MAX_SPAN_MS=90000;
export const PASSAGE_MAX_GAP_MS=10000;

/** V1 does not identify capture epochs, so a match never proves continuous audio. */
export function canAppendTranscript(passage:TranscriptPassage,next:TranscriptEntry):boolean {
 const first=passage.members[0],last=passage.members.at(-1);
 if(!first||!last||passage.members.length>=(passageComplete(passage)?PASSAGE_MAX_MEMBERS:PASSAGE_PENDING_MAX_MEMBERS)||first.endMs<=first.startMs||last.endMs<=last.startMs)return false;
 if(next.roomId!==first.roomId||next.sourceKey!==first.sourceKey)return false;
 if(!Number.isSafeInteger(next.startMs)||!Number.isSafeInteger(next.endMs)||next.startMs>=next.endMs)return false;
 return next.startMs>=last.endMs&&next.startMs-last.endMs<=PASSAGE_MAX_GAP_MS&&next.endMs-first.startMs<=PASSAGE_MAX_SPAN_MS;
}

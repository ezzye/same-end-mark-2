import type {TranscriptEntry} from './transcript-room';

/** A presentation-only collection; every member remains a separate signed excerpt. */
export type TranscriptPassage={members:TranscriptEntry[]; uncertainStart?:boolean};
/** A short discourse heading carries no corrected facts by itself. Keep its
 * signed words pending until a nearby source excerpt supplies the statement.
 * This English scheduling cue never asserts that two events are related. */
export function unresolvedEditorialLead(text:string):boolean {
 // Recognition can prefix a discourse heading with a non-speech marker.
 // Ignore only known markers for grouping; the signed text stays untouched.
 const t=text.trim().replace(/^(?:\[\s*(?:silence|music|applause|laughter|noise|inaudible)\s*\]\s*){1,3}/iu,'');
 if(!t||t.length>160)return false;
 return /^(?:(?:correction|clarification|update|retraction)(?:\s+(?:to|of|on|about|regarding)\s+[^.!?:]+)?|(?:to clarify|to correct the record|one correction))[.!?:]$/iu.test(t);
}
/** Punctuation is a presentation cue, not evidence of correct recognition. */
export function completeTextEnd(text:string):number { if(unresolvedEditorialLead(text))return 0; const re=/[.!?](?:["'”’)]*)?(?=\s|$)/gu; let match:RegExpExecArray|null, end=0; while((match=re.exec(text)))end=match.index+match[0].length; return end; }
export function passageComplete(p:TranscriptPassage):boolean { const t=p.members.map(x=>x.text).join(' ');return completeTextEnd(t)===t.trimEnd().length; }
// Group a bounded run of complete, separately signed excerpts.
export const isRecognitionBlank=(text:string):boolean=>text==='[BLANK_AUDIO]';
export const PASSAGE_MAX_MEMBERS=4;
export const PASSAGE_PENDING_MAX_MEMBERS=32;
export const PASSAGE_MAX_SPAN_MS=90000;
export const PASSAGE_MAX_GAP_MS=10000;

/** V1 does not identify capture epochs, so a match never proves continuous audio. */
export function canAppendTranscript(passage:TranscriptPassage,next:TranscriptEntry):boolean {
 const first=passage.members[0],last=passage.members.at(-1);
 if(isRecognitionBlank(next.text)||(last&&isRecognitionBlank(last.text)))return false;
 if(!first||!last||passage.members.length>=(passageComplete(passage)?PASSAGE_MAX_MEMBERS:PASSAGE_PENDING_MAX_MEMBERS)||first.endMs<=first.startMs||last.endMs<=last.startMs)return false;
 if(next.roomId!==first.roomId||next.sourceKey!==first.sourceKey)return false;
 if(!Number.isSafeInteger(next.startMs)||!Number.isSafeInteger(next.endMs)||next.startMs>=next.endMs)return false;
 return next.startMs>=last.endMs&&next.startMs-last.endMs<=PASSAGE_MAX_GAP_MS&&next.endMs-first.startMs<=PASSAGE_MAX_SPAN_MS;
}

/** A correction cue signals caution, not an identified earlier claim. */
export function correctionLead(text:string):boolean {return /^(?:\[\s*(?:silence|music|applause|laughter|noise|inaudible)\s*\]\s*){0,3}(?:correction|clarification|retraction|to clarify|to correct the record|one correction)\b/iu.test(text.trim())}

/** A deliberately narrow standalone form, not a general grammar or truth test.
 * Both the decision and its explicit contrast must be in the same excerpt. */
export function standaloneDecisionCorrection(text:string):boolean {
 // Only a single, whole, explicit contrast with named alternatives qualifies.
 // Unknown sentence forms stay in fragments; this does not verify the words.
 const match=/^Correction:\s+(?:it (?:was|is)|(?:the|a|an) [\p{L}-]+(?: [\p{L}-]+){0,2} (?:gave|awarded|called|made|scored|was|is))\s+(?:a|an|the) ([\p{L}-]+(?: [\p{L}-]+){0,3}),\s+not (?:a|an|the) ([\p{L}-]+(?: [\p{L}-]+){0,3})\.$/iu.exec(text.trim());
 if(!match)return false;
 const vague=/\b(?:maybe|perhaps|possibly|uncertain|alleged|apparent|possible|suspected|same|other|different|thing|one|something|anything|nothing)\b/iu;
 return !vague.test(text)&&match[1].toLowerCase()!==match[2].toLowerCase();
}

import {containsNumericalScore} from '../numerical-score-policy.mjs';
import {repetitiveSpeech} from '../speech-concern.mjs';
import type {ClipAudioProof} from './clip-caption-contract';

// These English cues identify passages whose exact wording matters. They
// select a source passage; they never establish what happened in the match.
const correction = /\b(?:correction|I (?:stand corrected|meant|was wrong)|rather than|ruled (?:out|offside)|ruled (?:it|(?:the|that) goal) out|disallowed|overturned|chalked off|(?:wasn[’']t|isn[’']t|(?:was|is) not|not|no) (?:a |the )?goal|goal (?:was |is )?(?:not given|not awarded))\b/i;
const revisedCall = /(?:^|[.!?]\s+)no,?\s+(?:it|that) (?:is|was)\b/i;
const replayOrUncertainty = /\b(?:replays?|replayed|shown again|earlier in the (?:game|match|half)|may(?:be| have| be)|might|perhaps|possibly|not sure|can(?:not|[’']t) tell|looks? (?:like|as (?:if|though)))\b/i;

// A period inside a signed sample may belong to an abbreviation or reported
// speech. For explicit score claims, keep the entire sample and its citation.
const scoringLanguage = /\b(?:goals?|scor(?:e[ds]?|ing)|equali[sz](?:e[ds]?|ers?|ing)|winners?|netted|nets|netting|(?:back of|finds?|found|hit|hits) the net|(?:take|takes|taken|took) the lead|(?:put[s]?|go|goes|went) ahead|ball (?:goes|went|is) in)\b/i;
const spokenWording = (text:string) => text.trim().replace(/[.!]+$/u,'').replace(/\s+/gu,' ').toLowerCase();

export function supportsClipCaption(text:string, evidence:readonly {transcript:ClipAudioProof;quote:string}[]):boolean {
  if(spansUnsampledAudio(evidence.map(entry=>entry.transcript)))return false;
  if(!scoringLanguage.test(text) && !containsNumericalScore(text))return true;
  // Keep a cited utterance intact, including other sentences in that sample.
  const [entry]=evidence;
  return evidence.length===1 && /[.!]$/u.test(entry.transcript.text.trim()) &&
    spokenWording(text)===spokenWording(entry.transcript.text) &&
    spokenWording(text)===spokenWording(entry.quote);
}

/** A single caption must not join events across unsampled audio. */
export function spansUnsampledAudio(samples:readonly ClipAudioProof[]):boolean {
  if(samples.length!==2)return false;
  const [a,b]=samples;
  return a.sampleEndMs<b.sampleStartMs || b.sampleEndMs<a.sampleStartMs;
}

export function qualifiedClipSample(samples: readonly ClipAudioProof[]): ClipAudioProof | undefined {
  let selected: ClipAudioProof | undefined;
  let priority = 0;
  for (const sample of samples) {
    const rank = (correction.test(sample.text) || revisedCall.test(sample.text)) ? 2 : replayOrUncertainty.test(sample.text) ? 1 : 0;
    if (rank > priority || rank > 0 && rank === priority && selected && sample.sampleStartMs > selected.sampleStartMs) {
      selected = sample;
      priority = rank;
    }
  }
  return selected;
}

/** Preserve short explicit corrections and replays even when normal ASR punctuation varies in case. */
export function completeRecognition(text:string):boolean {
  if(typeof text!=='string' || repetitiveSpeech(text) || text!==text.trim() || text.length>350 ||
      /[\r\n]/.test(text) || !/[.!?][”’"']?$/.test(text) || /(?:\.{2,}|…)/.test(text))return false;
  if (/^(?:no goal|not a goal|goal (?:ruled out|disallowed)|(?:it|that) (?:was|is) (?:no|not a) goal)[.!]$/i.test(text))return true;
  const startAllowed=/^[\p{Lu}\p{Lt}]/u.test(text) || /^(?:correction\b|on (?:the )?replay\b)/i.test(text);
  return startAllowed && text.split(/\s+/u).length>=5;
}

/** Trim only a repeated tail of the same signed sample. A changed outcome,
 * qualifier or name keeps the whole passage. The original proof is retained. */
export function clipReadingExcerpt(text:string):string {
  // Require a repeated complete sentence. A bare replay lead-in is the only
  // partial sentence we drop, and only when it opens the same earlier clause.
  for(const end of text.matchAll(/[.!?]\s+/gu)){
    const opening=text.slice(0,end.index+1);
    const tail=text.slice(end.index+end[0].length);
    if(tail.length<12 || !/[.!?]\s+/.test(opening))continue;
    if(opening.startsWith(tail) && /[.!?]$/u.test(tail) &&
        (tail.length===opening.length || opening[tail.length]===' '))return opening;
    const replay=/^(.*[.!?]\s+)(On (?:the )?replay)[.!]$/iu.exec(tail);
    if(replay && opening.startsWith(replay[1]+replay[2]+','))return opening;
  }
  return text;
}

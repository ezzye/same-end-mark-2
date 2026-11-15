import {containsNumericalScore} from './numerical-score-policy.mjs';

// A period inside a signed sample may belong to an abbreviation or reported
// speech. For explicit score claims, keep the entire sample and its citation.
const scoringLanguage = /\b(?:goals?|scor(?:e[ds]?|ing)|equali[sz](?:e[ds]?|ers?|ing)|winners?|netted|nets|netting|(?:back of|finds?|found|hit|hits) the net|(?:take|takes|taken|took) the lead|(?:put[s]?|go|goes|went) ahead|ball (?:goes|went|is) in)\b/i;
const spokenWording = (text) => text.trim().replace(/[.!]+$/u,'').replace(/\s+/gu,' ').toLowerCase();

export function supportsClipCaption(text, evidence) {
  if(spansUnsampledAudio(evidence.map(entry=>entry.transcript)))return false;
  if(!scoringLanguage.test(text) && !containsNumericalScore(text))return true;
  // Keep a cited utterance intact, including other sentences in that sample.
  const [entry]=evidence;
  return evidence.length===1 && /[.!]$/u.test(entry.transcript.text.trim()) &&
    spokenWording(text)===spokenWording(entry.transcript.text) &&
    spokenWording(text)===spokenWording(entry.quote);
}

/** A single caption must not join events across unsampled audio. */
export function spansUnsampledAudio(samples) {
  if(samples.length!==2)return false;
  const [a,b]=samples;
  return a.sampleEndMs<b.sampleStartMs || b.sampleEndMs<a.sampleStartMs;
}

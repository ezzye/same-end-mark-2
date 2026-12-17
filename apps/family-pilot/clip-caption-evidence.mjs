import {containsNumericalScore} from './numerical-score-policy.mjs';

// Both live reporting and captions can imply a score without naming a goal.
export const levelResult=/\b(?:equali[sz](?:es|ed)|(?:draws?|drew|drawn|pulls?|pulled|go(?:es)?|went|brings?|brought|puts?|are|is|were|was) (?:(?:the )?(?:teams?|sides?|visitors?|hosts?|game|match|scores?|them|things) )?(?:back )?level|(?:levels?|levell?ed) (?:it|things|the (?:game|match|scores?))|back on terms|all square)\b/iu;

// A team name may come between the verb and "lead", with or without a
// possessive. A doubled lead implies a result even without the word goal.
export const doubledLead=/\b(?:doubl(?:e[sd]?|ing) (?!save\b|block\b|substitution\b)(?:[\p{L}’'-]+ ){0,4}(?:lead|advantage)|(?:lead|advantage) (?:doubles|(?:(?:is|was|has(?: been)?) )?(?:now )?doubled)|(?:go(?:es)?|went|move[sd]?) two goals? (?:ahead|up|clear)|now leads? by two goals?)\b/iu;

// A period inside a signed sample may belong to an abbreviation or reported
// speech. For explicit score claims, keep the entire sample and its citation.
const scoringLanguage = /\b(?:goals?|scor(?:e[ds]?|ing)|equali[sz](?:e[ds]?|ers?|ing)|winners?|netted|nets|netting|(?:back of|finds?|found|hit|hits) the net|(?:take|takes|taken|took) the lead|(?:put[s]?|go|goes|went) ahead|ball (?:goes|went|is) in)\b/i;
const spokenWording = (text) => text.trim().replace(/[.!]+$/u,'').replace(/\s+/gu,' ').toLowerCase();

export function supportsClipCaption(text, evidence) {
  if(spansUnsampledAudio(evidence.map(entry=>entry.transcript)))return false;
  if(!scoringLanguage.test(text) && !levelResult.test(text) && !doubledLead.test(text) && !containsNumericalScore(text))return true;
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

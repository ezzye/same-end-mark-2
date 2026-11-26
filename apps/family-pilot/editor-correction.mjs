// This is a scheduling/editorial cue, not an assertion that a correction is true
// or that two excerpts describe the same event. Unrecognised phrasings remain a
// limitation of this narrow guard.
export const correctionCue = /\b(?:actually|correction|clarification|retraction|corrected|i (?:meant|was wrong|stand corrected)|rather than|instead of|not (?:a |the )?\w+|no goal|(?:wasn['’]t|isn['’]t|was not|is not)\b|(?:ruled (?:out|offside)|disallowed|overturned|chalked off))\b/iu;
export const headingOnly = /^(?:correction|clarification|retraction|actually|to clarify|to correct the record)(?:\s+(?:to|of|on|about|regarding)\s+[^.!?]+)?[.!]$/iu;
// Live commentary says "not", "isn't" and "actually" all the time. For the Editor, only explicit correction language, or the
// Editor's own choice of the correction kind, puts a passage under the verbatim-correction rule; otherwise it is written up as live text.
export const strongCorrectionCue = /\b(?:correction|clarification|retraction|corrected|i (?:meant|was wrong|stand corrected)|no goal|(?:ruled (?:out|offside)|disallowed|overturned|chalked off))\b/iu;
export const qualifyingLead = /^(?:but|however|though|although|yet|instead|except|unless|if|it|that|this|they|he|she|the (?:decision|call|referee|official|replay|review))\b/iu;
// Sentence punctuation is a conservative textual boundary, not a guarantee
// that ASR is complete or accurate. Incomplete or qualifying tails fail closed.
export function correctionSentence(source, selected) {
  if (!selected || selected !== selected.trim() || !/^[\p{Lu}\p{Lt}]/u.test(selected) || !/[.!](?:["'”’)]*)$/u.test(selected) || headingOnly.test(selected) || !correctionCue.test(selected)) return false;
  const start = source.indexOf(selected);
  if (start < 0 || source.indexOf(selected, start + 1) !== -1) return false;
  if ((start && !/\s/u.test(source[start - 1])) || (start + selected.length < source.length && !/\s/u.test(source[start + selected.length]))) return false;
  const before = source.slice(0, start).trimEnd();
  const after = source.slice(start + selected.length).trim();
  if (before && !/[.!?]["'”’)]*$/u.test(before)) return false;
  if (after && (!/[.!?]["'”’)]*$/u.test(after) || correctionCue.test(after) || after.split(/(?<=[.!?])\s+/u).some(sentence => qualifyingLead.test(sentence)))) return false;
  return true;
}

// A repetition concern is a prompt to review, not a judgement about truth or intent.
export function repetitiveSpeech(text) {
  if (typeof text !== 'string' || text.length < 90 || text.length > 32064) return false;
  const words = text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  if (words.length < 24 || words.length > 16032) return false;

  // Require three non-overlapping occurrences of the same eight-word phrase.
  const size = 8;
  const seen = new Map();
  for (let i = 0; i + size <= words.length; i++) {
    const phrase = words.slice(i, i + size).join(' ');
    const previous = seen.get(phrase);
    if (!previous) {
      seen.set(phrase, {last: i, count: 1});
    } else if (i >= previous.last + size) {
      previous.last = i;
      if (++previous.count >= 3) return true;
    }
  }
  return false;
}

export function transcriptNeedsReview(entry) {
  return entry?.revision === 0 && (entry.concern === 'repetitive-speech' || repetitiveSpeech(entry.text));
}

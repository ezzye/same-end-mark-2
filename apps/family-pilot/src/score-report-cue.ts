/** A fallible audio hint only: this does not verify or update the score. */
export function isScoreReportCue(text: string): boolean {
  const s = text.toLowerCase().replace(/[’]/g, "'");
  // Predictions, quoted reports, negations and historical accounts are not
  // sufficiently clear. Even an accepted report may be a recap or ASR error.
  if (
    /["“”‘’]/.test(text) ||
    /\b(?:no|not|never|without|if|unless|could|would|might|may|should|will|predict|prediction|forecast|reported|reportedly|said|says|quoted|earlier|previously|yesterday|last (?:match|game|week|month|season|year)|years? ago|history)\b/.test(s)
  ) return false;

  // Keep the gap short and do not infer an event from a score alone.
  const number = '(?:[0-9]|zero|one|two|three|four|five|six|seven|eight|nine)';
  return new RegExp(`\\bnow\\b[^.!?]{0,50}\\bby\\s+${number}\\s+goals?\\s+to\\s+${number}\\b`).test(s);
}

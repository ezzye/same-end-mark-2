/** A conservative speech hint, not confirmation that a goal or score is real. */
export function isGoalEventCue(text: string): boolean {
  const s = text.toLowerCase().replace(/[’]/g, "'");
  if (
    /\b(?:no|not|never|without|disallowed|ruled out|denied)\b/.test(s) ||
    /\bgoal[ -]?kicks?\b/.test(s)
  ) return false;

  // Explicit replay commentary can refer to an older goal or score.
  if (/\breplay\b.{0,60}\bgoal\b|\bgoal\b.{0,60}\breplay\b/.test(s)) return true;

  // Avoid historical claims without rejecting a new score stated after an
  // announcement. A score recap alone does not match an event phrase below.
  if (
    /\b(?:earlier|previously|yesterday|last (?:match|game|week|month|season|year)|years? ago|career|this season|previous seasons?|history)\b/.test(s) ||
    /\b(?:has|have)\s+scored\s+(?:\d+|twenty|thirty|forty|fifty|hundred)\s+goals\b/.test(s)
  ) return false;

  // Check conditions only in the announcement clause, not later analysis.
  const conditional = /\b(?:if|unless|whether|would|could|might|may|should|will|hope|hoped|wish|wished|imagine|suppose|perhaps|possibly)\b|\b(?:didn|wasn|weren|hasn|haven|isn|aren|won|wouldn|couldn|shouldn)'t\b/;

  // A standalone ASR announcement needs an affirmative scoring clause; a
  // bare mention of a goal or a past-tense score alone is insufficient.
  const natural = s.match(/(?:^|[.!?]\s*)goal\s*[,.:;…—–-]+\s*(?:they|he|she|[a-z]+|the (?:[a-z]+ ){0,3}(?:team|side|club))\s+scored\b(?!\s+(?:a\s+(?:great\s+)?deal|points?\s+on)\b)[^.!?]*/);
  if (natural && !conditional.test(natural[0])) return true;

  return (s.match(/[^.!?]+[.!?]?/g) || []).some(clause => !conditional.test(clause) && (
    /\bgoal\s+for\s+[a-z]/.test(clause) ||
    /\b(?:has|have|just)\s+scored\b/.test(clause) ||
    /\bwhat\s+a\s+goal\b/.test(clause) ||
    /^\s*goal\s*!/.test(clause)
  ));
}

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

  return /\bgoal\s+for\s+[a-z]/.test(s) ||
    /\b(?:has|have|just)\s+scored\b/.test(s) ||
    /\bwhat\s+a\s+goal\b/.test(s) ||
    /(?:^|[.!?]\s*)goal\s*!/.test(s);
}

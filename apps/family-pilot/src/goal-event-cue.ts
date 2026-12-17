// A departing player's earlier finish can be described in the same breath as a change.
// Strip the retrospective phrase only, so another scoring call in the window still counts.
export function withoutDepartingScorerRecap(text: string): string {
  return text.replace(/[^.!?;]+/gu, clause => {
    if (!/\b(?:com(?:es|ing) off|go(?:es|ing) off|taken off|makes? way|(?:is|being) replaced|leaves? the (?:field|pitch))\b/iu.test(clause)) return clause;
    return clause.replace(/\b(?:who (?:has |had )?scored|having scored|after scoring|(?:has|had) scored (?:today|tonight))\b(?:(?!\b(?:and|but|now)\b)[^,;.!?])*/giu, ' ');
  });
}

/** A ruling can make a report timely, but should not create a second video cue. */
export const isAffirmativeGoalRuling=(line:string)=>
  /^(?:the )?(?:goal|equali[sz]er) (?:stands|counts|is confirmed)[.!]*$/iu.test(line.trim());

/** A conservative speech hint, not confirmation that a goal or score is real. */
export function isGoalEventCue(text: string): boolean {
  const s = withoutDepartingScorerRecap(text).toLowerCase().replace(/[’]/g, "'");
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

  // A parried shot and a finish can be described in the same call.
  // A claim about a rebound is a cue for footage, never a confirmed score.
  if (!conditional.test(s) && !/\b(?:replay|offside|flag|var|often|usually|every|another match|elsewhere|imagine|whenever)\b|\?/.test(s) &&
      /(?:^|\bbut |\band )[\p{L}'-]+ scores (?:from|on) the rebound[.!]*$/u.test(s.trim())) return true;

  return (s.match(/[^.!?]+[.!?]?/g) || []).some(clause => !conditional.test(clause) && (
    /\bgoal\s+for\s+[a-z]/.test(clause) ||
    /\b(?:has|have|just)\s+scored\b/.test(clause) ||
    /\bwhat\s+a\s+goal\b/.test(clause) ||
    /^\s*goal\s*!/.test(clause)
  ));
}

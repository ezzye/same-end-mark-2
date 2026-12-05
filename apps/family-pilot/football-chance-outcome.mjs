// A spoken football chance is a cue to check the evidence, not confirmation.
const retrospective = /\b(?:replay(?:ed|ing)?|looking back|previously|yesterday|earlier|last (?:time|night|week|month|season|match|game|year)|back then|\d+ (?:minutes?|days?|years?) ago)\b/iu;
const qualified = /\b(?:if|unless|could|would|might|may|should|perhaps|no|not|never)\b|n['’]t\b|\?/iu;
const frame = /\b(?:hit(?:s|ting)?|strik(?:es|ing)|struck|clips?|cannons? off|cannoned off|rebounds? off|bounces? off|(?:comes?|came) back off|(?:shot|hits?|drives?|sends?|fired?|fires?|steers?)\b[^.!?;]{0,35}\bagainst)\s+(?:the\s+)?((?:near[ -]|far[ -])?post|upright|crossbar|bar|woodwork)\b/iu;

function directClauses(text) {
  return retrospective.test(text) ? [] : (text.match(/[^.!?;]+[.!?;]?/gu) ?? []).filter(clause => !qualified.test(clause));
}

export function footballFrameContact(text) {
  for (const clause of directClauses(text)) {
    const match=frame.exec(clause);
    if (match) return {clause, frame:match[1].toLowerCase()};
  }
}

export function isFootballChanceOutcome(text) {
  return !!footballFrameContact(text) || directClauses(text).some(clause =>
    /\b(?:just|inches) (?:wide|over)|(?:great|brilliant|point[ -]blank|superb|fine) save|(?:shot|header|effort|strike) (?:is |was )?(?:saved|blocked)|(?:saved|blocked) (?:the |his |her |their )?(?:shot|header|effort|strike)\b/iu.test(clause));
}

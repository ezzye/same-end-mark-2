const STRONG = [
  /\bterms(?: and|\s*&) conditions\b/i, /\bt ?(?:&|and) ?c'?s apply\b/i, /\bgamble ?aware\b/i, /\bwhen the fun stops\b/i,
  /\bdrink ?aware\b/i, /\bplease (?:drink|gamble|play) responsibly\b/i, /\bsubject to (?:status|availability)\b/i,
  /\brepresentative a ?p ?r\b/i, /\bwhile stocks last\b/i, /\b(?:eighteen|18) ?(?:plus|\+)(?: only)?\b/i,
  /\bdownload (?:the|our) (?:free )?app\b/i, /\b(?:order|book|buy|shop|apply|switch|subscribe|sign up) (?:now|today|online)\b/i,
  /\bdot com\b/i, /\bdot co dot u ?k\b/i, /\b[a-z0-9-]+\.(?:com|co\.uk|org)\b/i, /\bsearch (?:for )?[a-z' ]{2,30} (?:online|today|now)\b/i,
  /\b(?:proud |official )?(?:sponsors?|partners?) of\b/i, /\bsponsored by\b/i, /\bin association with\b/i, /\bbrought to you by\b/i,
  /\bsave (?:£ ?[\d,]+|[\d,]+ pounds?)\b/i, /\bnew (?:drama|series)\b.{0,80}\bavailable (?:now|on)\b/i,
  /\bfree delivery\b/i, /\bhalf price\b/i, /\b(?:sale|offer) (?:now on|ends|must end)\b/i, /\bavailable (?:now|in stores?|online|at your)\b/i,
  /\b(?:new|brand new) series\b/i, /\bcoming soon\b/i, /\bstream(?:ing)? (?:it )?now\b/i, /\bonly (?:on|at|in cinemas)\b/i,
];
const WEAK = [
  /£ ?\d/, /\b\d+ ?(?:pounds?|p|pence)\b(?: a| per)? ?(?:month|week|day)?/i, /\b(?:a|per) month\b/i, /\b\d+ ?(?:percent|%) off\b/i,
  /\bfrom (?:just|only)\b/i, /\b(?:broadband|insurance|mortgage|credit card|car finance|loan)s?\b/i, /\bcall (?:us|now|free)\b/i,
  /\bnew (?:and improved|flavou?r|range|collection)\b/i, /\bask (?:your|in) (?:pharmacist|store)\b/i, /\btry it (?:today|now|free)\b/i,
];
/** 0 for ordinary speech; 2 for a phrase advertising uses and commentary rarely does; 1 for a weaker sign. Summed, to at most 4. */
export function adCueScore(text) {
  if (typeof text !== 'string' || !text.trim() || text.length > 2000) return 0;
  let score = 0;
  for (const cue of STRONG) if (cue.test(text)) score += 2;
  for (const cue of WEAK) if (cue.test(text)) score += 1;
  return Math.min(4, score);
}

/** Conservative filter for Editor evidence; a lone sponsor mention stays eligible. */
export const isEditorAdvertising = text => adCueScore(text) >= 3;

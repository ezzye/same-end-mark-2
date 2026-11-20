// Vetted explainer wording, one glossary per programme profile. The model never
// writes an explanation: it may only name a key from the glossary of the current
// profile, and the adapter substitutes the wording below. A profile without a
// glossary gets no explainers. To cover a new kind of programme, add a profile
// here with its own entries; nothing else needs to change.
//
// Each entry: headline (at most 60 characters), text (at most 400 characters and
// 640 UTF-8 bytes, no numerical score), and match (lower-case words, one of which
// must occur in the quoted transcript excerpt). Keep entries general and timeless:
// no people, teams, competitions, dates, records or statistics.
//
// Football entries were written on 15 November 2026 from general knowledge of the
// Laws of the Game and have not been checked against the current published Laws.
// Review them when the Laws change.
const football = {
  'offside': { headline: 'What offside means', match: ['offside'], text: 'A player is in an offside position if, when a team-mate plays the ball, they are in the other side\'s half and nearer the goal line than both the ball and the second-last opponent, who is usually the last defender. It only counts if they then get involved in the play.' },
  'advantage': { headline: 'What playing advantage means', match: ['advantage'], text: 'The referee can let play carry on after a foul when stopping the game would only help the side that committed it. The referee can still go back and caution the player once play stops.' },
  'video review': { headline: 'How a video review works', match: ['video assistant', 'video review', 'var'], text: 'A video assistant referee watches the replays and can advise the referee to look again at goals, penalty decisions, straight red cards and cases of mistaken identity. The referee on the pitch makes the final decision.' },
  'penalty': { headline: 'What a penalty is', match: ['penalty', 'the spot'], text: 'A penalty is given when a defending player commits a foul inside their own penalty area that would otherwise be a direct free kick. One attacker shoots from the penalty spot with only the goalkeeper to beat.' },
  'added time': { headline: 'What added time is', match: ['added time', 'stoppage time', 'injury time', 'additional time'], text: 'Added time is played at the end of each half to make up for time lost to injuries, substitutions and other stoppages. The referee decides how long it lasts.' },
  'yellow card': { headline: 'What a yellow card means', match: ['yellow card', 'booked', 'booking', 'caution'], text: 'A yellow card is a caution. A player who is shown a second yellow card in the same match is sent off.' },
  'red card': { headline: 'What a red card means', match: ['red card', 'sent off', 'sending off'], text: 'A red card means the player is sent off. They cannot be replaced, so their side carries on with one player fewer.' },
  'extra time': { headline: 'What extra time is', match: ['extra time'], text: 'Extra time is a further period, split into halves, played when a knockout match is level at the end of normal time. If the sides are still level afterwards, the match usually goes to a penalty shoot-out.' },
  'hat-trick': { headline: 'What a hat-trick is', match: ['hat-trick', 'hat trick', 'hattrick'], text: 'A hat-trick is when the same player scores three times in one match.' },
};

// Boxing entries were written on 16 November 2026 from general knowledge of professional boxing and have not been
// checked against any commission's current rules. Rules differ between bodies; the wording stays general for that reason.
const boxing = {
  'knockdown': { headline: 'What a knockdown is', match: ['knockdown', 'knocked down', 'goes down', 'on the canvas', 'count'], text: 'A knockdown is scored when a punch puts a boxer down, or leaves them held up only by the ropes. The referee counts, and the boxer must be up and fit to carry on before the count reaches ten.' },
  'knockout': { headline: 'What a knockout is', match: ['knockout', 'knocked out', 'counted out'], text: 'A knockout ends the fight: a boxer who has been put down cannot get up and continue before the referee finishes the count.' },
  'stoppage': { headline: 'What a stoppage is', match: ['stoppage', 'stopped it', 'stops the fight', 'waved it off', 'technical knockout', 'tko', 'corner retire', 'towel'], text: 'A stoppage, or technical knockout, is when the fight is ended without a full count because a boxer cannot safely continue. The referee, the ringside doctor or the boxer\'s own corner can end it.' },
  'scorecards': { headline: 'How a fight is scored', match: ['scorecard', 'scorecards', 'on the cards', 'the judges', 'decision'], text: 'If a fight goes the distance, three judges decide it. Each scores every round separately, giving more points to the boxer they thought won the round, and the totals are added up at the end.' },
  'split decision': { headline: 'What a split decision is', match: ['split decision', 'majority decision', 'unanimous'], text: 'A unanimous decision means all three judges scored the fight for the same boxer. In a split decision two judges favour one boxer and the third favours the other. In a majority decision two favour one boxer and the third scores it level.' },
  'clinch': { headline: 'What a clinch is', match: ['clinch', 'clinching', 'holding', 'tied up', 'break'], text: 'A clinch is when the boxers hold or lean on each other at close range so that neither can punch freely. The referee separates them and tells them to box on.' },
  'low blow': { headline: 'What a low blow is', match: ['low blow', 'below the belt', 'point deduction', 'point taken'], text: 'A low blow is a punch that lands below the belt line. It is a foul. The referee can warn the boxer or take a point away, and the boxer who was hit may be given time to recover.' },
  'jab': { headline: 'What the jab is', match: ['jab', 'jabs', 'jabbing'], text: 'The jab is a straight punch thrown with the lead hand. It is used to keep an opponent at a distance, to score, and to set up heavier punches from the other hand.' },
};

export const EDITOR_PROFILES = Object.freeze(['football', 'boxing', 'drama', 'general']);
export const EDITOR_DEFAULT_PROFILE = 'football';
export const EDITOR_GLOSSARIES = Object.freeze({ football: Object.freeze(football), boxing: Object.freeze(boxing), drama: Object.freeze({}), general: Object.freeze({}) });

// Not all bytes are the same: what each kind of programme treats as its most valuable moments. The Editor marks these as
// key moments (significance 3); the fullest writing and the first clips go to them.
export const EDITOR_VALUABLE_MOMENTS = Object.freeze({
  football: 'a goal, a clear chance to score (a shot saved, blocked, off the woodwork or just wide, or a player through on goal), a penalty award, a sending-off or the final whistle',
  boxing: 'a knockdown, a knockout, a stoppage, a boxer badly hurt or in real trouble, a point deduction, or the announcement of the result',
  drama: 'a death, a confession or a reveal, a confrontation that changes how things stand between people, a decision that sends the story a new way, a parting or a reunion, or the ending',
  general: 'a result announced, a decision made, a reveal or the end of the programme',
});
export const editorGlossary = profile => EDITOR_GLOSSARIES[profile] ?? {};
// Whole-word matching, so that "var" does not match "various".
const words = text => ' ' + String(text).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
/** True when the excerpt uses one of the entry's terms as whole words. */
export const glossaryMatches = (entry, excerpt) => { const spoken = words(excerpt); return entry.match.some(term => spoken.includes(words(term))); };
/** True when the text is exactly the vetted wording of some glossary entry. */
export const isGlossaryText = text => Object.values(EDITOR_GLOSSARIES).some(glossary => Object.values(glossary).some(entry => entry.text === text));

/** The first glossary key of this profile whose term the excerpt uses, skipping keys already explained. */
export const glossaryKeyFor = (profile, excerpt, explained = []) => Object.entries(editorGlossary(profile)).find(([key, entry]) => !explained.includes(key) && glossaryMatches(entry, excerpt))?.[0];
const utf8 = new TextEncoder();
/** An exact piece of the excerpt, at most 120 characters and 160 UTF-8 bytes, that
 * contains the term where it can be located. A short excerpt is quoted whole. */
export function glossaryQuote(entry, excerpt) {
  const fits = text => text.length <= 120 && utf8.encode(text).length <= 160;
  if (fits(excerpt)) return excerpt.trim() ? excerpt : undefined;
  const lower = excerpt.toLowerCase();
  const at = Math.max(0, ...entry.match.map(term => lower.indexOf(term)));
  let start = Math.max(0, at - 40), end = Math.min(excerpt.length, start + 110);
  if (start > 0) { const space = excerpt.indexOf(' ', start); if (space >= 0 && space < at) start = space + 1; }
  if (end < excerpt.length) { const space = excerpt.lastIndexOf(' ', end); if (space > start + 20) end = space; }
  let quote = excerpt.slice(start, end).trim();
  while (quote && !fits(quote)) quote = quote.slice(0, -1).trim();
  return quote || undefined;
}

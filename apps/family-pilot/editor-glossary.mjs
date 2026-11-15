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

export const EDITOR_PROFILES = Object.freeze(['football', 'general']);
export const EDITOR_DEFAULT_PROFILE = 'football';
export const EDITOR_GLOSSARIES = Object.freeze({ football: Object.freeze(football), general: Object.freeze({}) });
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

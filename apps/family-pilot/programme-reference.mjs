// Only this subset of the host's selected result may enter the Editor request.
// Source links and the original lookup text stay with the host.
const allowed = new Set(['kind', 'title', 'teams', 'people', 'competition', 'date', 'episode', 'dateScope', 'peopleContext']);
const simpleLine = (value, limit) => typeof value === 'string' && value.length > 0
  && value.length <= limit && value.trim() === value && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value);
const names = (value, limit) => Array.isArray(value) && value.length <= limit
  && value.every(name => simpleLine(name, 100)) && new Set(value).size === value.length;

export function validateProgrammeReference(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some(key => !allowed.has(key))
    || !['football', 'programme'].includes(value.kind) || !simpleLine(value.title, 240)
    || !names(value.teams, 2) || !names(value.people, 64)
    || (Object.hasOwn(value, 'competition') && !simpleLine(value.competition, 120))
    || (Object.hasOwn(value, 'date') && !simpleLine(value.date, 40))
    || (Object.hasOwn(value, 'dateScope') && !simpleLine(value.dateScope, 40))
    || (Object.hasOwn(value, 'episode') && !simpleLine(value.episode, 240))
    || (Object.hasOwn(value, 'peopleContext') && !['match squad', 'episode title credits', 'episode presenter', 'episode guest cast', 'series cast', 'film cast'].includes(value.peopleContext))
    || new TextEncoder().encode(JSON.stringify(value)).length > 4200) {
    throw Error('Invalid programme reference');
  }
  return value;
}

/** A selected screen title and public credits provide context for spelling. */
export function dramaProgrammeReference(reference) {
  if (reference.kind === 'football') return reference;
  const {title, date, dateScope, peopleContext} = reference;
  const cast = peopleContext === 'film cast' || peopleContext === 'series cast';
  return {kind:'programme', title, teams:[], people:cast ? [...reference.people] : [],
    ...(cast ? {peopleContext} : {}), ...(date ? {date} : {}), ...(dateScope ? {dateScope} : {})};
}

const words = text => (text.normalize('NFKD').replace(/\p{M}+/gu, '')
  .toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
const phraseIn = (words, phrase) => (' ' + words.join(' ') + ' ').includes(' ' + phrase.join(' ') + ' ');

// A listed name can disambiguate a spelling. A roster cannot supply the
// missing actor in a goal, and two people can share the same spoken surname.
// The ordinary evidence checks still evaluate what the named person did.
export function hasUncitedListedPerson(copy, evidence, people) {
  const headlineAndBody = words(copy);
  const quotes = evidence.map(item => words(item.quote));
  const roster = people.map(words).filter(parts => parts.length);
  const surnames = roster.map(parts => parts.at(-1));
  for (const person of roster) {
    const surname = person.at(-1);
    const fullNameUsed = phraseIn(headlineAndBody, person);
    if (!fullNameUsed && (surname.length < 4 || !headlineAndBody.includes(surname))) continue;
    if (quotes.some(quote => phraseIn(quote, person))) continue;
    // A surname on its own can always be reproduced as spoken. Expanding it
    // to a full name also requires it to identify one person in this listing.
    const unique = surnames.indexOf(surname) === surnames.lastIndexOf(surname);
    if ((!fullNameUsed || unique) && quotes.some(quote => quote.includes(surname))) continue;
    // A distinctive given name can also be the form the commentator uses.
    const given = person[0];
    if (fullNameUsed && given.length >= 4 && roster.filter(parts => parts.includes(given)).length === 1
        && quotes.some(quote => quote.includes(given))) continue;
    return true;
  }
  return false;
}

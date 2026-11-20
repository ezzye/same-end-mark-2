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
    || (Object.hasOwn(value, 'peopleContext') && !['match squad', 'episode title credits', 'episode presenter', 'episode guest cast', 'series cast', 'film cast', 'scene character names'].includes(value.peopleContext))
    || new TextEncoder().encode(JSON.stringify(value)).length > 4200) {
    throw Error('Invalid programme reference');
  }
  return value;
}

const words = text => (text.normalize('NFKD').replace(/\p{M}+/gu, '')
  .toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
const phraseIn = (words, phrase) => (' ' + words.join(' ') + ' ').includes(' ' + phrase.join(' ') + ' ');

const SCENE_NAMES = 'scene character names';
const MAX_SCENE_NAMES = 8;
const genericRole = /^(?:a |an |the |young |older? |first |second )*(?:man|woman|girl|boy|child|baby|police|guard|guest|nurse|doctor|driver|soldier|officer|detective|stranger|narrator|mother|father|brother|sister|self|himself|herself)(?: \d+)?$/i;
const roleParts = name => simpleLine(name,80) && /^\p{Lu}[\p{L}\p{M}.'’ -]*$/u.test(name) && !genericRole.test(name) ? words(name) : [];
const nameKey = parts => parts.join(' ');
const ordinaryWords = new Set(['will','may','march','june','august','mark','rose','hope','faith','grace','summer','winter','autumn','spring','sunny','chance','bill','page','knight','hunter','smith','cook','judge','friend','baker','king','queen','detective','nurse','officer','guest','voice']);
function usableRole(parts) {
  return parts.length > 1 || parts.length === 1 && parts[0].length >= 3 && !ordinaryWords.has(parts[0]);
}
function supportedNames(names, source) {
  const excerpts = source.filter(row => !row.concern).map(row => words(row.text));
  return names.filter(name => {
    const parts = roleParts(name);
    return usableRole(parts) && excerpts.some(text => phraseIn(text, parts));
  }).slice(0,MAX_SCENE_NAMES);
}

/** Project only independently heard character spellings. Input without
 * excerpts is the host context shape; the gateway must supply verified speech. */
export function dramaProgrammeReference(reference, excerpts) {
  const {title,date,dateScope,peopleContext} = reference;
  const names = peopleContext === SCENE_NAMES ? reference.people.filter(name => usableRole(roleParts(name))) : [];
  const people = excerpts === undefined ? names.slice(0,MAX_SCENE_NAMES) : supportedNames(names,excerpts);
  return {kind:'programme',title,teams:[],people,
    ...(people.length ? {peopleContext:SCENE_NAMES} : {}),...(date ? {date} : {}),...(dateScope ? {dateScope} : {})};
}

/** Cast links stay in the host. An explicitly listed alias can be used on its
 * own when it is heard, without forwarding any of the linked names. */
export function dramaCharacterReference(reference, credits, excerpts) {
  const aliases = credits.flatMap(({role},credit) => role.split(/\s*\/\s*/u).slice(0,3).flatMap(name => {
    const parts = roleParts(name);
    return usableRole(parts) ? [{name,parts,key:nameKey(parts),credit}] : [];
  }));
  const distinct = aliases.filter(({parts,key,credit})=>aliases.every(alias=>alias.credit===credit ||
    alias.key!==key && (parts.length!==1 || !alias.parts.includes(parts[0]))));
  const people = [...new Map(distinct.map(alias=>[alias.key,alias.name])).values()];
  return dramaProgrammeReference({...reference,people,peopleContext:SCENE_NAMES},excerpts);
}

/** An online character spelling in public copy must appear in a cited line.
 * Matching ignores case and accents and never expands initials or surnames. */
export function hasUncitedDramaCharacter(copy,evidence,people) {
  const output = words(copy);
  const cited = evidence.map(item=>words(item.quote));
  return people.some(name=>{
    const parts=roleParts(name);
    return parts.length>0&&phraseIn(output,parts)&&!cited.some(line=>phraseIn(line,parts));
  });
}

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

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
    || (Object.hasOwn(value, 'peopleContext') && !['match squad', 'episode title credits', 'episode presenter', 'episode guest cast', 'series cast', 'film cast', 'scene character names', 'programme names'].includes(value.peopleContext))
    || new TextEncoder().encode(JSON.stringify(value)).length > 4200) {
    throw Error('Invalid programme reference');
  }
  return value;
}

const words = text => (text.normalize('NFKD').replace(/\p{M}+/gu, '')
  .toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
const phraseIn = (words, phrase) => (' ' + words.join(' ') + ' ').includes(' ' + phrase.join(' ') + ' ');

const SCENE_NAMES = 'scene character names';
const PROGRAMME_NAMES = 'programme names';
const MAX_SCENE_NAMES = 8;
const MAX_PROGRAMME_NAMES = 48;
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
 * excerpts is the host context shape; the gateway must supply verified speech.
 * A programme-names list (ADR-110) is the exception: it is a flat list of public
 * spellings with no links between aliases, sent whole so that the Editor can
 * repair a misheard name. The output check still requires a cited sound-alike. */
export function dramaProgrammeReference(reference, excerpts) {
  const {title,date,dateScope,peopleContext} = reference;
  if (peopleContext === PROGRAMME_NAMES) {
    const people = reference.people.filter(name => usableRole(roleParts(name))).slice(0,MAX_PROGRAMME_NAMES);
    return {kind:'programme',title,teams:[],people,...(people.length ? {peopleContext:PROGRAMME_NAMES} : {}),...(date ? {date} : {}),...(dateScope ? {dateScope} : {})};
  }
  const names = peopleContext === SCENE_NAMES ? reference.people.filter(name => usableRole(roleParts(name))) : [];
  const people = excerpts === undefined ? names.slice(0,MAX_SCENE_NAMES) : supportedNames(names,excerpts);
  return {kind:'programme',title,teams:[],people,
    ...(people.length ? {peopleContext:SCENE_NAMES} : {}),...(date ? {date} : {}),...(dateScope ? {dateScope} : {})};
}

// Credited roles often carry a job title and a quoted nickname:
// 'GBI Special Agent Wilbur "Will" Trent' gives "Wilbur Trent" and "Will Trent".
const roleTitle = /^(?:(?:GBI|APD|FBI|CIA|NYPD|LAPD|Deputy|Assistant|District|Special|Senior|Chief|Head|Agent|Detective|Director|Attorney|Inspector|Sergeant|Sgt\.?|Lieutenant|Lt\.?|Captain|Capt\.?|Officer|Constable|DCI|DI|DS|Dr\.?|Doctor|Professor|Prof\.?|Mr\.?|Mrs\.?|Ms\.?|Miss|Sir|Dame|Lord|Lady|Judge|Nurse|Father|Sister)\s+)+/u;
function roleSpellings(role) {
  const nick = /^(.*?)\s*[“"]([^”"]+)[”"]\s*(.*)$/u.exec(role.trim());
  const plain = text => text.replace(roleTitle, '').replace(/\s+/gu, ' ').trim();
  if (!nick) return [plain(role)];
  const first = plain(nick[1]), last = nick[3].trim(), short = nick[2].trim();
  // The nickname stays a separate entry: joining it to the surname would link two names.
  return [[first, last].filter(Boolean).join(' '), short].filter(Boolean);
}
const creditOnly = /#|\d|\b(?:girl|boy|man|woman|officer|student|producer|guard|nurse|doctor|driver|soldier|reporter|waiter|waitress|bartender|agent|cop|technician|paramedic|neighbou?r|clerk|assistant|manager|host|announcer|narrator|guest|customer|patient|victim|suspect|witness|teacher|kid|child|baby|security|crowd|voice)s?$/iu;

/** Public spellings for the Editor: every credited role and alias as its own
 * entry, never linked, then verified web names. Order keeps credits first. */
export function programmeNamesReference(reference, credits, extraNames = []) {
  const seen = new Set(), people = [];
  const add = name => {
    const clean = typeof name === 'string' ? name.normalize('NFC').replace(/\s+/gu,' ').trim() : '';
    if (creditOnly.test(clean)) return;
    const parts = roleParts(clean);
    if (!usableRole(parts) || seen.has(nameKey(parts)) || people.length >= MAX_PROGRAMME_NAMES) return;
    seen.add(nameKey(parts)); people.push(clean);
  };
  for (const {role} of credits) for (const name of role.split(/\s*\/\s*/u).slice(0,3)) for (const spelling of roleSpellings(name)) add(spelling);
  for (const name of extraNames) add(name);
  const {title,date,dateScope} = reference;
  return {kind:'programme',title,teams:[],people,...(people.length ? {peopleContext:PROGRAMME_NAMES} : {}),...(date ? {date} : {}),...(dateScope ? {dateScope} : {})};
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

/** An online character spelling in public copy must appear in a cited line,
 * exactly or as a sound-alike of the whole name (speech recognition mishears
 * names). Matching ignores case and accents and never expands initials or
 * surnames, so an alias that sounds different can never be revealed. */
export function hasUncitedDramaCharacter(copy,evidence,people) {
  const output = words(copy);
  const cited = evidence.map(item=>words(item.quote));
  return people.some(name=>{
    const parts=roleParts(name);
    return parts.length>0&&phraseIn(output,parts)&&!cited.some(line=>phraseIn(line,parts)||soundsIn(line,parts));
  });
}

// A rough English sound key: enough to match "Raphael"/"Rafael", "Slow Breezy"/
// "Slo Blizzy" or "Silia"/"Celia", not a general phonetic algorithm.
function soundKey(text) {
  let s = text.replace(/[^a-z]/g,'');
  s = s.replace(/ph/g,'f').replace(/th/g,'t').replace(/ck/g,'k').replace(/c(?=[eiy])/g,'s').replace(/[cq]/g,'k')
    .replace(/x/g,'ks').replace(/z/g,'s').replace(/dg/g,'j').replace(/gh/g,'g').replace(/wh/g,'w').replace(/^kn/,'n').replace(/mb$/,'m');
  const head = s.slice(0,1), rest = s.slice(1).replace(/[aeiouwhy]/g,'');
  return (head + rest).replace(/(.)\1+/g,'$1');
}
function distance(a,b) {
  const row = Array.from({length:b.length+1},(_,i)=>i);
  for (let i=1;i<=a.length;i++) {
    let prev=row[0]; row[0]=i;
    for (let j=1;j<=b.length;j++) { const keep=row[j]; row[j]=Math.min(row[j]+1,row[j-1]+1,prev+(a[i-1]===b[j-1]?0:1)); prev=keep; }
  }
  return row[b.length];
}
function soundAlike(a, b) {
  return a.length >= 2 && a[0] === b[0] && (a === b || (Math.min(a.length,b.length) >= 3 && distance(a,b) <= 1));
}
/** Each part of the name sounds like its own heard word, in order; a name heard
 * as one fused word ("Hbeltline") also counts. A partial name never matches. */
function soundsIn(line, parts) {
  const keys = parts.map(soundKey), heard = line.map(soundKey);
  const fused = soundKey(parts.join(''));
  for (let start = 0; start < heard.length; start++) {
    if (parts.length > 1 && fused.length >= 4 && soundAlike(heard[start], fused)) return true;
    if (start + keys.length <= heard.length && keys.every((key, i) => soundAlike(heard[start + i], key))) return true;
  }
  return false;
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

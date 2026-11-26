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
 * Programme names supply spellings only. Their use in copy still requires a
 * whole-name match to the cited speech. */
export function dramaProgrammeReference(reference, excerpts) {
  const {title,date,dateScope,peopleContext} = reference;
  if (peopleContext === PROGRAMME_NAMES) {
    const spellings=new Map();
    for(const name of reference.people){
      const parts=roleParts(name);
      if(usableRole(parts)&&!spellings.has(nameKey(parts)))spellings.set(nameKey(parts),name);
    }
    const people=[...spellings.values()].slice(0,MAX_PROGRAMME_NAMES);
    return {kind:'programme',title,teams:[],people,...(people.length ? {peopleContext:PROGRAMME_NAMES} : {}),...(date ? {date} : {}),...(dateScope ? {dateScope} : {})};
  }
  const names = peopleContext === SCENE_NAMES ? reference.people.filter(name => usableRole(roleParts(name))) : [];
  const people = excerpts === undefined ? names.slice(0,MAX_SCENE_NAMES) : supportedNames(names,excerpts);
  return {kind:'programme',title,teams:[],people,
    ...(people.length ? {peopleContext:SCENE_NAMES} : {}),...(date ? {date} : {}),...(dateScope ? {dateScope} : {})};
}

// Credited roles often carry a job title and a quoted nickname:
// 'GBI Special Agent Wilbur "Will" Trent' yields the two separate credits "Wilbur Trent" and "Will".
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

/** Public credited character spellings, with actors and roles kept locally. */
export function programmeNamesReference(reference, credits) {
  const actors=new Set(credits.map(credit=>nameKey(words(credit.person))));
  const seen = new Set(), people = [];
  const add = name => {
    const clean = typeof name === 'string' ? name.normalize('NFC').replace(/\s+/gu,' ').trim() : '';
    if (creditOnly.test(clean)) return;
    const parts = roleParts(clean);
    if (!usableRole(parts) || actors.has(nameKey(parts)) || seen.has(nameKey(parts)) || people.length >= MAX_PROGRAMME_NAMES) return;
    seen.add(nameKey(parts)); people.push(clean);
  };
  for (const {role} of credits) for (const name of role.split(/\s*\/\s*/u).slice(0,3)) for (const spelling of roleSpellings(name)) add(spelling);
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

const token = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu;
const tokenise = text => [...text.matchAll(token)].map(match=>({
  text:match[0], key:words(match[0])[0], start:match.index, end:match.index+match[0].length,
}));
const castRole = /\b(?:actors?|actress(?:es)?|cast members?|played by|portrayed by|stars? as|cast as|who plays)\b/iu;
const role = /^(?:agent|detective|director|captain|doctor|dr|nurse|officer|inspector|sergeant|lieutenant|professor|judge|lawyer|teacher|presenter|manager)$/iu;
const subjectVerb = /^(?:am|is|was|are|were|has|have|had|did|does|says?|said|leaves?|left|brags?|boasts?|shouts?|presents?|reveals?|admits?|opens?|owns?|kills?|killed|waits?|asks?|promises?|refuses?|admired?|heard|hears?|runs?|sat|sits?|drives?|called?|told|tells?|works?|shows?|walks?|takes?|stops?|wins?|visits?)$/iu;
const neutralMention = /^(?:(?:is|was|gets?) (?:briefly )?(?:mentioned|named|discussed)|comes? up)\b/iu;
const targetRole = /^(?:a|an|the|as|is|was|works|called|appointed|became)$/iu;
const namedRoleAfter=words=>words.slice(0,4).find((word,i)=>role.test(word.key)&&
  words.slice(0,i).every(part=>targetRole.test(part.key)))?.key;
const startOfClause=(text,at)=>!text.slice(0,at).trim()||/[.!?;]\s*$/u.test(text.slice(0,at));
function adjacentNameParts(text,tokens,start,length) {
  for(let index=start;index<start+length-1;index++){
    const pair=text.slice(tokens[index].end,tokens[index+1].start);
    if(!/^[\s'’-]*$/u.test(pair)&&!(tokens[index].key.length===1&&/^\.\s+$/u.test(pair)))return false;
  }
  return true;
}
const nameMatches = (text,tokens,start,parts) => parts.every((part,i)=>tokens[start+i]?.key===part)&&adjacentNameParts(text,tokens,start,parts.length);

function citedNameSpans(text, roster) {
  const line=tokenise(text);
  const spans=line.flatMap((_,start)=>{
    const exact=roster.filter(parts=>nameMatches(text,line,start,parts));
    if(exact.length)return exact.filter(parts=>parts.length===exact[0].length)
      .map(parts=>({parts,start,length:parts.length}));
    const phonetic=roster.flatMap(parts=>{
      const length=soundSpan(line,start,parts);
      return length&&adjacentNameParts(text,line,start,length)?[{parts,start,length}]:[];
    });
    const longest=Math.max(0,...phonetic.map(match=>match.length));
    const whole=phonetic.filter(match=>match.length===longest);
    return whole.length===1?whole:[];
  });
  return {text,line,spans};
}

function groundedNamedClaim(output, index, length, citation, at, count) {
  const {text,line}=citation, before=output.line[index-1]?.key, after=output.line.slice(index+length);
  const nameEnd=line[at+count-1].end;
  const preceding=line[at-1];
  const nextWords=line.slice(at+count,at+count+4).filter(next=>!/[.!?;]/u.test(text.slice(nameEnd,next.start)));
  const citedTitle=preceding&&role.test(preceding.key)&&/^[\s.]*$/u.test(text.slice(preceding.end,line[at].start))?preceding.key:undefined;
  const statedRole=namedRoleAfter(after);
  if((role.test(before??'')&&citedTitle!==before)||
    (statedRole&&statedRole!==citedTitle&&statedRole!==namedRoleAfter(nextWords)))return false;
  const predicate=after[0];
  const outputSubject=startOfClause(output.text,output.line[index].start)||
    (role.test(before??'')&&startOfClause(output.text,output.line[index-1].start));
  if(!predicate||!subjectVerb.test(predicate.key)||!outputSubject||
    neutralMention.test(after.map(word=>word.key).join(' ')))return true;
  const following=line[at+count];
  const titledSubject=!!citedTitle&&startOfClause(text,preceding.start);
  // A vocative, a named object, or a description in another sentence does not
  // establish that the person was the one who performed the action.
  if(!following||text.slice(nameEnd,following.start).trim()||
    (!titledSubject&&!startOfClause(text,line[at].start)&&!/^(?:and|but)$/iu.test(preceding?.key??'')))return false;
  const normalVerb=value=>value.replace(/(?:ies)$/u,'y').replace(/(?:s)$/u,'');
  return normalVerb(predicate.key)===normalVerb(following.key);
}

/** Check every use of a cited programme spelling, including incomplete names.
 * A phonetic match only repairs a spelling and supplies no new fact. */
export function hasUncitedDramaCharacter(copy,evidence,people) {
  const roster=people.map(roleParts).filter(parts=>parts.length).sort((a,b)=>b.length-a.length);
  const quotes=evidence.map(item=>citedNameSpans(item.quote,roster));
  const output={text:copy,line:tokenise(copy)};
  const castClaims=copy.split(/[.!?;]+/u).filter(line=>castRole.test(line));
  if(castClaims.some(line=>!evidence.some(item=>phraseIn(words(item.quote),words(line)))))return true;
  for(let index=0;index<output.line.length;index++){
    const full=roster.find(parts=>nameMatches(copy,output.line,index,parts));
    if(full){
      if(!quotes.some(citation=>citation.spans.some(span=>span.parts===full&&
        groundedNamedClaim(output,index,full.length,citation,span.start,span.length))))return true;
      index+=full.length-1;
      continue;
    }
    const {key,text}=output.line[index];
    if(key.length>=3&&!ordinaryWords.has(key)&&/^\p{Lu}/u.test(text)&&roster.some(parts=>parts.length>1&&parts.includes(key)))return true;
  }
  return false;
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
/** Each name part must occupy its own adjacent word. A fused source token
 * can match the exact combined sound key. */
function soundSpan(line,start,parts) {
  const keys=parts.map(soundKey), fused=soundKey(parts.join(''));
  if(parts.length>1&&fused.length>=4&&soundKey(line[start].key)===fused)return 1;
  return keys.every((key,i)=>line[start+i]&&soundAlike(soundKey(line[start+i].key),key))?keys.length:0;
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

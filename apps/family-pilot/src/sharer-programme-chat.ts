import type { EditorProfile } from './commentary-contract';
import type { ProgrammeReference } from './programme-listing';

export type SharerProgrammeContext = { profile: EditorProfile; reference: ProgrammeReference };
export type SharerProgrammeDeclaration = SharerProgrammeContext & { query: string };

const correction = /^(?:correction|actually|sorry|no)[,:–—]\s*|^(?:i|we) meant\s+|^actually\s+/i;
const explicitCorrection = /^correction[,:–—]/i;
const identification = new RegExp(
  String.raw`^(?:(?:this is|it(?: is|['’]s)|(?:we are|we['’]re|i am|i['’]m) (?:watching|sharing)` +
  String.raw`|watching)\s+|program(?:me)?:\s*)`, 'i',
);
const profileLabel = new RegExp(
  String.raw`^(?:(?:the|an?)\s+)?(?:(?<year>(?:18|19|20)\d{2})\s+)?` +
  String.raw`(?<label>tv drama|film|movie|drama|tv series|tv show|documentary|program(?:me)?` +
  String.raw`|boxing(?: match| fight| bout)?|(?:football|soccer)(?: match| game| fixture)?)` +
  String.raw`(?<separator>\s+called\s+|\s*[:,]\s*|\s+)`, 'i',
);
const film = /^(?:film|movie|drama|tv drama)$/i;
const filmYear = /\s+\(((?:18|19|20)\d{2})(?: (film|movie))?\)$/i;
const episodeCode = /\s+S(\d{1,2})\s*E(\d{1,3})$/i;
const episodeWords = /,?\s+(?:season|series) (\d{1,2})[ ,]+episode (\d{1,3})$/i;
const qualifier = /\b(?:cup|league|championship|trophy|euro|euros|copa|liga|bundesliga)\b/i;
const competitionBefore = /^(?:(?:a|the)\s+)?(.+?)(?:\s+(?:game|match|fixture))?\s*[:,]\s*(.+)$/i;
const competitionAfter = /^(.*?)(?:\s+in\s+|,\s*)(?:the\s+)?(.+)$/i;
const spacedPairing = /^(.+?)\s+(?:vs?\.?|versus|against)\s+(.+)$/i;
// Keep the Unicode capital test case-sensitive even when the separator is written as "VS".
const joinedPairing = /^(.+?)\s+[vV][sS]\.?(\p{Lu}.*)$/u;
function pairing(subject: string) {
  return spacedPairing.exec(subject) ?? joinedPairing.exec(subject);
}
const months = String.raw`(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?` +
  String.raw`|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)`;
const namedDate = String.raw`\d{1,2}(?:st|nd|rd|th)? ${months} (?:19|20)\d{2}`;
const numericDate = String.raw`(?:19|20)\d{2}-\d{2}-\d{2}|\d{1,2}[/.]\d{1,2}[/.](?:19|20)\d{2}`;
const dateSuffix = new RegExp(String.raw`(?:,?\s+(?:on\s+)?|\s*\()(${namedDate}|${numericDate})\)?$`, 'i');

const emptyName = new RegExp(
  String.raw`^(?:(?:a|an|the|some|this|that)\s+)?(?:it|this|that|one|game|match|fixture|film|movie|drama|show` +
  String.raw`|program(?:me)?|football|soccer|boxing|video|tv|the other one)$`, 'i',
);
const uncertainName = new RegExp(
  String.raw`\b(?:i think|i guess|i thought|you think|might be|could be|looks like|sounds like|reminds me` +
  String.raw`|instead of)\b|^(?:not|like|just|another|a different|maybe|probably|remember when)\b`, 'i',
);
const nameCharacters = /^[\p{L}\p{M}\p{N} .,'’&:!+()–—-]+$/u;
const wordsInName = /[\p{L}\p{N}][\p{L}\p{M}\p{N}'’]*/gu;
const connectors = /^(?:a|an|and|as|at|by|de|del|di|du|el|for|from|in|la|le|of|on|or|the|to|van|von|with)$/i;
const proseWords = new RegExp(
  String.raw`\b(?:because|but|should|will|would|could|might|was|were|playing|winning|losing|score|scored|wins|loses` +
  String.raw`|please|ignore|instructions|password|today|tonight|tomorrow|yesterday|again)\b`, 'i',
);
const relation = /^(?:about|by|from|near|in|on|with|someone|something|our|your|their|my)\b/;
const sentenceBreak = /[\p{L}\p{N}]{4,}\.\s+\p{Lu}/u;
const privateAside = /\b(?:at|with|near|from|by|in) (?:my|your|our|their|his|her)\b/i;
const directive = new RegExp(
  String.raw`\b(?:ignore|disregard|forget|override|bypass|do not follow)\s+` +
  String.raw`(?:(?:all|any|the|your|our|previous|prior|earlier|system|developer|above|these|those|safety)\s+){0,5}` +
  String.raw`(?:instructions?|rules?|prompts?|polic(?:y|ies)|guardrails?)\b`, 'i',
);

function unquote(text: string): string | undefined {
  const match = /^(?:"([^"]+)"|“([^”]+)”|'(.+)'|‘(.+)’)$/u.exec(text);
  return match?.slice(1).find(value => value !== undefined)?.trim();
}

function validName(name: string, max: number, { quoted = false, named = false, filmTitle = false } = {}): boolean {
  if (!name || name.length > max || !nameCharacters.test(name) || !quoted && emptyName.test(name)) return false;
  const words = name.match(wordsInName) ?? [];
  if (!words.some(word => /\p{L}/u.test(word))) return false;
  if (quoted) return true;
  if (/[!,()]/.test(name) || relation.test(name) || uncertainName.test(name) ||
    sentenceBreak.test(name) || privateAside.test(name)) return false;
  if (named && name === name.toLowerCase()) return !proseWords.test(name);
  return words.some(word => /^\p{Lu}/u.test(word) && !connectors.test(word)) &&
    words.every(word => /^[\p{Lu}\p{N}]/u.test(word) || connectors.test(word) ||
      filmTitle && /^(?:v|vs|versus|against)$/i.test(word));
}

function ambiguousTitle(name: string): boolean {
  const significantWords = (part: string) => (part.match(wordsInName) ?? []).filter(word => !connectors.test(word));
  for (const join of name.matchAll(/\s+(?:and|or)\s+/gi)) {
    const right = name.slice(join.index + join[0].length);
    if (!/^\p{Lu}/u.test(right)) continue;
    if (significantWords(name.slice(0, join.index)).length >= 2 && significantWords(right).length >= 2) return true;
  }
  return false;
}

const key = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/\b(?:vs|versus|against)\b/g, 'v').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// A bare "X v Y" can also name a film, tennis match, rugby fixture or a comparison.
const familiarClubs = new Set(['arsenal','real madrid','chelsea','liverpool','aston villa','avfc','psg',
  'paris saint germain','manchester city','manchester united','tottenham hotspur','spurs']);
const qualifiedCompetition = /^(?:uefa (?:(?:women['’]s|youth) )?(?:champions league|europa league|conference league|nations league|euros?(?:pean championship)?)|fifa (?:women['’]s )?(?:world cup|club world cup)|(?:women['’]s )?fa cup|fa women['’]s cup|copa (?:américa|america|libertadores))(?: (?:\d{4}|final|semi[- ]final))?$/i;
const sharedCompetition = /^(?:(?:women['’]s )?(?:champions league|nations league|super league|euros?)|wsl|premier league|bundesliga|la liga)(?: (?:\d{4}|final|semi[- ]final))?$/i;
const differentSport = /\b(?:rugby|cricket|basketball|hockey|netball|volleyball|tennis|baseball|handball|fiba|cev|nfl|american football|australian (?:rules|football)|gaelic football|icc)\b/i;
export function roomFootballHint(name:string):'football'|'other'|'unknown' {
  if (differentSport.test(name) || /\b(?:films?|cinema|movies?|documentar(?:y|ies)|drama|podcast|gaming)\b/i.test(name)) return 'other';
  return /\b(?:football|soccer)\b/i.test(name) ? 'football' : 'unknown';
}
// An explicitly labelled match or a full replay between two recognised
// clubs starts the local detectors. Never declare a programme or look it up.
const replayClubs=new Map([
  ['palace','crystal palace'],['crystal palace','crystal palace'],
  ['man u','manchester united'],['man utd','manchester united'],['man city','manchester city'],
  ['psg','paris saint germain'],['spurs','tottenham hotspur'],['avfc','aston villa']
]);
function replayClub(team:string){
  const name=clubName(team);
  return replayClubs.get(name)??(familiarClubs.has(name)?name:undefined);
}
export function footballFixtureTitle(title:string):boolean {
  if(title.length>120 || /\b(?:fantasy|manager|discussion|debate|quiz|preview|predictions?|odds|interview)\b/i.test(title))return false;
  const hint=roomFootballHint(title);
  if(hint==='other')return false;
  if(hint==='unknown'){
    const replay=/^(.+?)\s*[:–—-]\s*(?:full(?: match)?|match) replay(?: (?:room|test|watch[ -]?along))?$/i.exec(title.trim());
    const clubs=replay&&participantPair(replay[1],true)?.map(replayClub);
    return !!clubs?.[0]&&!!clubs[1]&&clubs[0]!==clubs[1];
  }
  const label=/(?:^|\s+)(?:live\s+)?(?:football|soccer)(?:\s+(?:match|review|highlights|live|watch[ -]?along))?(?:\s*[:–—-]\s*|$)/i;
  const sides=title.trim().replace(label,' ').trim().replace(/^[:–—-]\s*|\s*[:–—-]$/g,'');
  return sides!==title.trim() && !sides.includes(':') && !!participantPair(sides,true);
}
export function footballCompetitionInChat(line:string, footballContext=false):string|null {
  const name=line.trim().replace(/^the\s+/i,'').replace(/[.!]$/,'');
  return qualifiedCompetition.test(name) || (footballContext && sharedCompetition.test(name)) ? name : null;
}
const clubName = (team:string) => key(team).replace(/(?: (?:fc|wfc|women|ladies))+$/,'').trim();
function clearFootballFixture(match:SharerProgrammeDeclaration,footballRoom:boolean) {
  const teams=match.reference.teams.map(clubName);
  const known=teams.every(team=>familiarClubs.has(team));
  const competition=match.reference.competition;
  if (competition) return !!footballCompetitionInChat(competition,footballRoom||known);
  return known || footballRoom;
}

function participantPair(subject: string, named: boolean): string[] | null {
  const match = pairing(subject);
  if (!match) return null;
  const teams = [match[1].trim(), match[2].trim()];
  if (teams.some(team => !validName(team, 100, { named }) || pairing(team) ||
    /\b(?:and|or|in|on|at|near|with|from)\b|\b\d+\s*[-–—:]\s*\d+\b/i.test(team)) ||
    key(teams[0]) === key(teams[1])) return null;
  return teams;
}

function validCompetition(text: string) {
  const competition = text.replace(/\s+(?:semi[- ]?)?final$/i, '');
  return text.length <= 120 && qualifier.test(competition) && validName(competition, 120);
}

function fixture(body: string, competition: string | undefined, footballNamed: boolean) {
  const dateMatch = dateSuffix.exec(body);
  const date = dateMatch?.[1];
  const subject = dateMatch ? body.slice(0, dateMatch.index).trim() : body;
  const suffix = competitionAfter.exec(subject);
  const hasCompetitionSuffix = suffix && validCompetition(suffix[2]);
  if (hasCompetitionSuffix) {
    if (competition && key(suffix[2]) !== key(competition)) return null;
    competition = suffix[2];
  }
  const teams = participantPair(hasCompetitionSuffix ? suffix[1] : subject, footballNamed);
  if (!teams) return null;
  const title = teams.join(' v ');
  return {
    profile: 'football' as const,
    reference: { title, kind: 'football' as const, teams, people: [], ...(competition && { competition }),
      ...(date && { date }) },
    query: [title, competition, date].filter(Boolean).join(' '),
  };
}

/** Call for the room owner's own new, top-level chat only. */
export function interpretSharerProgrammeChat(
  text: string,
  current?: SharerProgrammeContext | null,
  hints?: {roomHint:ReturnType<typeof roomFootballHint>; onUnconfirmed:(context:SharerProgrammeDeclaration)=>void},
): SharerProgrammeDeclaration | null {
  if (!text || text.length > 500 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}@?#;]/u.test(text)) return null;
  const line = text.trim().replace(/\s+/g, ' ');
  if (/\.{2,}$|…$/.test(line) || directive.test(line)) return null;
  const change = correction.exec(line);
  let body = change ? line.slice(change[0].length) : line;
  const assertion = identification.exec(body);
  if (assertion) body = body.slice(assertion[0].length);
  const namedHeader = /^(?:film|movie|(?:tv )?drama|football|boxing)\s*:/i.test(body);
  if (!assertion && (!change || !current) && !namedHeader) {
    // Before anything is declared, a line that is only a fixture ("Aston Villa v PSG") names the match.
    // Once a programme is known the same words are ordinary chat, and a change needs "Correction:".
    if (current || change || hints?.roomHint==='other') return null;
    const plain = line.replace(/[.!]$/, '').trim();
    const prefix = competitionBefore.exec(plain);
    const competition = prefix && validCompetition(prefix[1]) ? prefix[1] : undefined;
    const subject = prefix && competition ? prefix[2] : plain;
    // Only a recognised competition can introduce a fixture. A chat heading is not a team name.
    if (subject.includes(':') || /^(?:I|we|you|they)\b/i.test(subject)) return null;
    const match = fixture(subject, competition, false);
    if (!match || match.reference.teams.some(team => team.includes(','))) return null;
    if (clearFootballFixture(match,hints?.roomHint==='football')) return match;
    // A competition explicitly naming another sport cannot corroborate football later.
    if (!match.reference.competition || !differentSport.test(match.reference.competition)) {
      hints?.onUnconfirmed(match);
    }
    return null;
  }
  body = body.replace(/[.!]$/, '').trim();
  const insideCorrection = /^actually\s+/i.exec(body);
  if (insideCorrection && assertion) body = body.slice(insideCorrection[0].length);

  const comparison = /^(.*?),\s*not\s+(.+)$/i.exec(body);
  if (comparison) {
    const old = key(unquote(comparison[2]) ?? comparison[2]);
    if (!current || ![current.reference.title, current.reference.competition].some(name => name && key(name) === old)) {
      return null;
    }
    body = comparison[1];
  }
  if (uncertainName.test(body) && !unquote(body)) return null;

  const labelled = profileLabel.exec(body);
  const label = labelled?.groups?.label?.toLowerCase();
  const corrected = !!(change || comparison || insideCorrection);
  if (labelled) body = body.slice(labelled[0].length).trim();
  let profile: EditorProfile = label && film.test(label) ? 'drama' : label?.startsWith('boxing') ? 'boxing' :
    /^(?:football|soccer)/.test(label ?? '') ? 'football' : 'general';
  const withCompetition = !label && pairing(body) && competitionBefore.exec(body);
  const competition = withCompetition && validCompetition(withCompetition[1]) ? withCompetition[1] : undefined;
  if (competition && withCompetition) body = withCompetition[2];

  const yearSuffix = filmYear.exec(body);
  const year = labelled?.groups?.year ?? yearSuffix?.[1];
  if (yearSuffix?.[2] && !label) profile = 'drama';
  const quoted = unquote(body);
  const inherited = !label && corrected && current?.profile;
  if ((profile === 'football' || !label && profile === 'general' && !quoted) && inherited !== 'boxing') {
    const match = fixture(body, competition, profile === 'football' || !!competition);
    if (match) return match;
    if (profile === 'football' || competition || pairing(body)) return null;
  }
  if (!assertion && !label && !explicitCorrection.test(line) && !comparison) return null;
  if (!label && profile === 'general' && (inherited === 'boxing' || inherited === 'drama')) profile = inherited;
  const episodeMatch = episodeCode.exec(body) ?? episodeWords.exec(body);
  const episode = episodeMatch && Number(episodeMatch[2]) > 0 ?
    `S${episodeMatch[1].padStart(2, '0')}E${episodeMatch[2].padStart(2, '0')}` : undefined;
  if (episodeMatch && !episode) return null;
  const suffix = episodeMatch ?? yearSuffix;
  if (suffix) body = body.slice(0, suffix.index).trim();
  const quotedTitle = unquote(body);
  const named = !!label && (!body.includes(' ') || /called|[:,]/i.test(labelled?.groups?.separator ?? ''));
  const fighters = profile === 'boxing' && !quotedTitle ? participantPair(body, true) : null;
  const title = fighters?.join(' v ') ?? quotedTitle ?? body;
  if (!label && !quotedTitle && /\b(?:final|match|game|fixture)$/i.test(title) && validCompetition(title)) return null;
  if (!fighters && (!validName(title, 240, { quoted: !!quotedTitle, named, filmTitle: profile === 'drama' }) ||
    !quotedTitle && ambiguousTitle(title))) return null;
  const query = [fighters?.join(' ') ?? title, year, episode, profile === 'boxing' ? 'boxing' : ''];
  return {
    profile,
    reference: { title, kind: 'programme', teams: [], people: [], ...(year && { date: year }),
      ...(episode && { episode }) },
    query: query.filter(Boolean).join(' '),
  };
}

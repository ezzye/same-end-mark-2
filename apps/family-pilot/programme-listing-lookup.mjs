// Public metadata only. Never pass room transcripts, messages or credentials here.
const MAX_BYTES = 512 * 1024;
const TIMEOUT_MS = 3000;
const MAX_RESULTS = 12;
const MAX_PEOPLE = 60, MAX_ROLES = 48;
const SOURCES = ['Wikipedia', 'TVmaze', 'ESPN Premier League', 'ESPN Nations League'];
const EXTRA_LEAGUES = [
  { match: /women.?s?\s*(?:euro|european)/i, code: 'uefa.weuro', name: 'UEFA Women’s EURO' },
  { match: /champions\s+league|\bucl\b/i, code: 'uefa.champions', name: 'UEFA Champions League' },
  { match: /\bfa\s+cup\b/i, code: 'eng.fa', name: 'English FA Cup' },
  { match: /(?:carabao|efl|league)\s+cup/i, code: 'eng.league_cup', name: 'English League Cup' },
  { match: /europa\s+league/i, code: 'uefa.europa', name: 'UEFA Europa League' },
];

function cleanText(value, max = 200) {
  return typeof value === 'string' ? value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

// Outside the approved episode-page fetches, public paths can supply a search term;
// all other URLs are stripped, including their potentially sensitive parameters.
function searchText(value) {
  if (typeof value !== 'string' || value.length > 500) throw new RangeError('Listing must be text of at most 500 characters');
  let text = value.replace(/https?:\/\/[^\s<>]+/gi, raw => {
    try {
      const url = new URL(raw);
      let match;
      if (url.hostname === 'en.wikipedia.org' && (match = /^\/wiki\/([^/]+)$/.exec(url.pathname))) return decodeURIComponent(match[1]).replace(/_/g, ' ');
      if (url.hostname === 'www.englandfootball.com' && (match = /\/([^/]+-v-[^/]+-20\d{2}-match-centre)\/?$/.exec(url.pathname))) return match[1].replace(/-/g, ' ');
      if (['www.itv.com', 'www.uefa.com', 'www.pbs.org'].includes(url.hostname) && (match = /^\/(?:news\/\d{4}-\d{2}-\d{2}\/|(?:womenseuro|uefachampionsleague)\/news\/|(?:show|watch)\/)([a-z0-9-]{4,150})(?:\/|$)/i.exec(url.pathname))) return match[1].replace(/-/g, ' ');
      if (url.hostname === 'www.tvmaze.com' && (match = /^\/shows\/\d+\/([^/]+)\/?$/.exec(url.pathname))) return decodeURIComponent(match[1]).replace(/-/g, ' ');
    } catch {}
    return ' ';
  });
  text = cleanText(text, 500);
  return text;
}

async function readJson(url, fetchImpl, { html = false, timeout = TIMEOUT_MS } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetchImpl(url, { signal: controller.signal, redirect: 'error', headers: { accept: html ? 'text/html' : 'application/json', 'user-agent': 'SameEndProgrammeLookup/1.0 (public programme metadata)' } });
    if (!response.ok || !response.body) throw new Error('provider unavailable');
    const declared = Number(response.headers.get('content-length'));
    if (declared > MAX_BYTES) throw new Error('response too large');
    const reader = response.body.getReader();
    const chunks = []; let size = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BYTES) throw new Error('response too large');
        chunks.push(value);
      }
    } catch (error) { await reader.cancel().catch(() => {}); throw error; }
    const bytes = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    const text = new TextDecoder().decode(bytes);
    return html ? text : JSON.parse(text);
  } finally { clearTimeout(timer); }
}

function wikipedia(data) {
  if (!Array.isArray(data?.query?.search)) throw new Error('invalid response');
  return data.query.search.flatMap(item => {
    const title = cleanText(item?.title);
    if (!title || /\b\d+\s*[-–:]\s*\d+\b/.test(title)) return [];
    return [{ title, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`, source: 'Wikipedia', kind: 'programme', people: [], teams: [] }];
  }).slice(0, 4);
}
function tvmaze(data) {
  if (!Array.isArray(data)) throw new Error('invalid response');
  return data.flatMap(item => {
    const title = cleanText(item?.show?.name);
    const id = item?.show?.id;
    if (!title || !Number.isSafeInteger(id) || id <= 0) return [];
    const year = /^(\d{4})-\d{2}-\d{2}$/.exec(item?.show?.premiered ?? '')?.[1];
    return [{ title, url: `https://www.tvmaze.com/shows/${id}`, source: 'TVmaze', kind: 'programme', people: [], teams: [], ...(year ? {dateScope:year} : {}) }];
  }).slice(0, 4);
}
function castOf(cast) {
  if (!Array.isArray(cast)) throw Error('cast unavailable');
  const roles = [];
  const people = new Set();
  for (const item of cast) {
    const person = cleanText(item?.person?.name, 80), role = cleanText(item?.character?.name, 90);
    if (!person) continue;
    if (people.size < MAX_PEOPLE) people.add(person);
    if (role && people.has(person) && roles.length < MAX_ROLES && !roles.some(entry => entry.person === person && entry.role === role)) roles.push({person, role});
  }
  return {people:[...people], ...(roles.length ? {roles} : {})};
}

const filmTypes = new Set(['Q11424','Q24862','Q506240','Q202866','Q24869','Q93204','Q17517379','Q18011172']);
const filmLabel = /\s+\((?:(?:18|19|20)\d{2}\s+)?(?:[a-z]+\s+)?film\)$/i;
const itemId = snak => /^Q[1-9]\d*$/.test(snak?.datavalue?.value?.id) ? snak.datavalue.value.id : '';
const statements = (entity, prop) => Array.isArray(entity?.claims?.[prop]) ? entity.claims[prop].filter(row => row.rank !== 'deprecated') : [];
function wikiUrl(options) {
  const url = new URL('https://www.wikidata.org/w/api.php');
  for (const [key,value] of Object.entries({action:'wbgetentities',format:'json',...options})) url.searchParams.set(key,value);
  return url;
}
function listingKey(title) {
  return title.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}
function filmMatch(query, title) {
  const key = listingKey(title.replace(filmLabel,''));
  const searched = listingKey(query);
  const qualified = listingKey(query.replace(filmLabel,'').replace(/\s+(?:film|movie)$/i,'').replace(/\s+(?:18|19|20)\d{2}$/,''));
  return !!key && (key===searched || key===qualified);
}

async function addFilmCredits(results, query, fetchImpl) {
  const matches = results.filter(result => result.source === 'Wikipedia' && filmMatch(query,result.title)).slice(0,2);
  if (!matches.length) return false;
  const response = await readJson(wikiUrl({sites:'enwiki',titles:matches.map(item=>item.title).join('|'),redirects:'yes',props:'claims|sitelinks'}), fetchImpl);
  if (!response?.entities || typeof response.entities !== 'object') throw Error('credits unavailable');
  const films = [];
  const ids = new Set();
  for (const entity of Object.values(response.entities)) {
    const title = entity?.sitelinks?.enwiki?.title;
    const match = matches.find(item => item.title === title);
    if (!match || !statements(entity,'P31').some(row => filmTypes.has(itemId(row.mainsnak)))) continue;
    const cast = [];
    for (const row of statements(entity,'P161').slice(0,24)) {
      const actor = itemId(row.mainsnak);
      if (!actor) continue;
      const role = itemId(row.qualifiers?.P453?.[0]);
      const namedRole = cleanText(row.qualifiers?.P4633?.[0]?.datavalue?.value,90);
      cast.push({actor, role, namedRole});
      ids.add(actor);
      if (role && !namedRole) ids.add(role);
    }
    const date = statements(entity,'P577').flatMap(row => {
      const year = /^\+((?:18|19|20)\d{2})-/.exec(row.mainsnak?.datavalue?.value?.time)?.[1];
      return year ? [year] : [];
    }).sort()[0];
    if (date) match.dateScope = date;
    films.push({match,cast});
  }
  const labels = {};
  // The ordinary two-title enquiry is limited to one label lookup.
  if (ids.size) {
    const reply = await readJson(wikiUrl({ids:[...ids].slice(0,48).join('|'),props:'labels',languages:'en',languagefallback:'1'}),fetchImpl);
    if (!reply?.entities || typeof reply.entities !== 'object') throw Error('credits unavailable');
    for (const [id,entity] of Object.entries(reply.entities)) if (ids.has(id)) labels[id] = cleanText(entity?.labels?.en?.value,80);
  }
  for (const {match,cast} of films) {
    Object.assign(match,castOf(cast.map(({actor,role,namedRole})=>({person:{name:labels[actor]},character:{name:namedRole||labels[role]}}))));
    if (match.people.length) match.peopleContext = 'film cast';
  }
  return films.length > 0;
}

function fixtureMatches(query, names) {
  const normalise = str => str.toLocaleLowerCase('en').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const q = ` ${normalise(query)} `;
  const matched = names.filter(aliases => aliases.some(name => {
    const n = normalise(name);
    return n.length >= 4 && q.includes(` ${n} `);
  })).length;
  return /\b(?:v|vs|versus|against)\b/i.test(query) ? matched === 2 : matched >= 1;
}
function fixtures(data, query, competition, source, scope) {
  if (!Array.isArray(data?.events)) throw new Error('invalid response');
  return data.events.flatMap(event => {
    if (!/^\d+$/.test(String(event?.id))) return [];
    const date = Date.parse(event.date);
    if (!Number.isFinite(date) || date < scope.earliest) return [];
    const localDay = new Intl.DateTimeFormat('en-CA', {timeZone:'Europe/London', year:'numeric', month:'2-digit', day:'2-digit'}).format(new Date(date));
    if (scope.day && localDay !== scope.day) return [];
    if (scope.month && !localDay.startsWith(scope.month)) return [];
    if (scope.year && !localDay.startsWith(scope.year)) return [];
    if (scope.season && (localDay < `${scope.season}-07-01` || localDay >= `${Number(scope.season)+1}-07-01`)) return [];
    const teams = event?.competitions?.[0]?.competitors;
    if (!Array.isArray(teams) || teams.length !== 2) return [];
    const home = teams.find(t => t.homeAway === 'home');
    const away = teams.find(t => t.homeAway === 'away');
    const h = cleanText(home?.team?.displayName, 80), a = cleanText(away?.team?.displayName, 80);
    if (!h || !a || !fixtureMatches(query, teams.map(t => [cleanText(t.team?.displayName), cleanText(t.team?.shortDisplayName)].filter(Boolean)))) return [];
    return [{ title: `${h} v ${a}`, url: `https://www.espn.com/soccer/match/_/gameId/${event.id}`, source, kind: 'football', people: [], teams: [h, a], competition, date: new Date(date).toISOString() }];
  }).slice(0, 4);
}


export function listingDate(text) {
  const iso = /\b((?:19|20)\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/.exec(text);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const uk = /\b([0-2]?\d|3[01])[\/\.](0?[1-9]|1[0-2])[\/\.]((?:19|20)\d{2}|\d{2})\b/.exec(text);
  if (uk) return `${uk[3].length === 2 ? '20' + uk[3] : uk[3]}-${uk[2].padStart(2, '0')}-${uk[1].padStart(2, '0')}`;
  const named = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+((?:19|20)\d{2}|\d{2})\b/i.exec(text);
  if (named) {
    const month = ['january','february','march','april','may','june','july','august','september','october','november','december'].findIndex(m => m.startsWith(named[2].toLowerCase().slice(0, 3))) + 1;
    return `${named[3].length === 2 ? '20' + named[3] : named[3]}-${String(month).padStart(2, '0')}-${named[1].padStart(2, '0')}`;
  }
  return '';
}

function decodeEntities(s) {
  return s.replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>');
}
function meta(html, key) {
  let count = 0;
  for (const matched of html.matchAll(/<meta\b[^>]{0,8192}>/gi)) {
    if (++count > 256) break;
    const tag = matched[0];
    if (!new RegExp(`(?:property|name)=["']${key}["']`, 'i').test(tag)) continue;
    const content = /\bcontent=(["'])(.*?)\1/i.exec(tag);
    if (content) return cleanText(decodeEntities(content[2]), 1500);
  }
  return '';
}
async function lookupPublicPage(query, fetchImpl) {
  if (typeof query !== 'string' || query.length > 500) return null;
  const raw = query.trim();
  let u; try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
  const itv = u.hostname === 'www.itv.com' && /^\/watch\/[a-z0-9-]{3,100}\/[0-9][a-z][0-9]{4}\/[0-9][a-z][0-9]{4}a[0-9]{4}\/?$/i.test(u.pathname);
  const pbs = u.hostname === 'www.pbs.org' && /^\/video\/[a-z0-9-]{5,150}\/?$/i.test(u.pathname);
  if (!itv && !pbs) return null;
  u.search = ''; u.hash = '';
  const source = itv ? 'ITVX' : 'PBS';
  try {
    const html = await readJson(u, fetchImpl, {html:true, timeout: 3500});
    const title = meta(html, 'og:title');
    const description = meta(html, 'og:description') || meta(html, 'description');
    if (!title) throw new Error('public metadata unavailable');
    const results = [];
    if (pbs) {
      const parts = title.split('|').map(part => part.trim());
      const episodeTitle = parts[1] || parts[0];
      const people = [];
      // PBS's title identifies guests by their proper names; no prose is returned.
      const names = episodeTitle.split(/\s*(?:&| and | with (?:special )?guest )\s*/i);
      for (const name of names) if (/^[A-Z][A-Za-z'-]+(?:\s+[A-Z][A-Za-z'-]+){1,3}$/.test(name)) people.push(name);
      results.push({title: parts[0], episode: episodeTitle, source, url:u.href, kind:'programme', people, teams:[], peopleContext:'episode title credits'});
    } else {
      const label = title.replace(/\s*[-|]\s*ITVX\s*$/i, '').trim();
      const presenter = /^\s*(?:Episode\s+\d+\s*[-–:]\s*)?([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,3})\s+introduces\b/.exec(description);
      const scope = /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(19\d{2}|20\d{2})\b/i.exec(description)?.[0];
      results.push({title:label, source, url:u.href, kind:'programme', people:presenter ? [presenter[1]] : [], teams:[], peopleContext:'episode presenter', ...(scope ? {dateScope:scope} : {})});
      // Restrict parsing to the selected episode's own metadata, not other episodes.
      const tail = /\bincluding\s+(.+?)(?:\.|$)/i.exec(description)?.[1] || '';
      for (const item of tail.split(/,\s*|\s+and\s+/i)) {
        const match = /^\s*(?:and\s+)?([A-Z][\w.' -]{1,60}?)\s+(?:against|v(?:s)?\.?|versus)\s+([A-Z][\w.' -]{1,60})\s*$/i.exec(item);
        if (!match) continue;
        const teams = [cleanText(match[1], 80), cleanText(match[2], 80)];
        results.push({title:`${teams[0]} v ${teams[1]}`, source, url:u.href, kind:'football', people:[], teams, ...(scope ? {dateScope:scope} : {})});
      }
    }
    return {status:'results', results, sources:[{name:source, status:'ok'}]};
  } catch { return {status:'unavailable', results:[], sources:[{name:source, status:'unavailable'}]}; }
}

async function lookupEpisodeUrl(query, fetchImpl) {
  if (typeof query !== 'string' || query.length > 500) return null;
  let u; try { u = new URL(query.trim()); } catch { return null; }
  const match = /^\/episodes\/(\d+)(?:\/[a-z0-9-]+)?\/?$/i.exec(u.pathname);
  if (u.protocol !== 'https:' || u.hostname !== 'www.tvmaze.com' || u.username || u.password || u.port || !match) return null;
  const id = match[1];
  try {
    const episodeUrl = new URL(`https://api.tvmaze.com/episodes/${id}`); episodeUrl.searchParams.set('embed', 'show');
    const [ep, cast] = await Promise.all([readJson(episodeUrl, fetchImpl), readJson(new URL(`https://api.tvmaze.com/episodes/${id}/guestcast`), fetchImpl)]);
    const title = cleanText(ep?._embedded?.show?.name, 120);
    if (!title || !Array.isArray(cast)) throw Error('episode unavailable');
    if(ep.id!==undefined&&String(ep.id)!==id)throw Error('episode unavailable');
    const episode = Number.isInteger(ep.season) && Number.isInteger(ep.number) ? `S${String(ep.season).padStart(2,'0')}E${String(ep.number).padStart(2,'0')}` : '';
    const showId=ep._embedded.show.id;
    const regulars=Number.isSafeInteger(showId)&&showId>0
      ? await readJson(new URL(`https://api.tvmaze.com/shows/${showId}/cast`),fetchImpl).catch(()=>[]) : [];
    return {status:'results', results:[{title:episode?`${title} ${episode}`:title, ...(episode?{episode}:{}), source:'TVmaze', url:`https://www.tvmaze.com/episodes/${id}`, kind:'programme', ...castOf([...(Array.isArray(regulars)?regulars:[]),...cast]), teams:[], peopleContext:'episode guest cast'}], sources:[{name:'TVmaze',status:'ok'}]};
  } catch { return {status:'unavailable',results:[],sources:[{name:'TVmaze',status:'unavailable'}]}; }
}

export async function lookupProgrammeListing({ query, fetchImpl = globalThis.fetch, now = Date.now() } = {}) {
  const episodePage = await lookupEpisodeUrl(query, fetchImpl);
  if (episodePage) return episodePage;
  const publicPage = await lookupPublicPage(query, fetchImpl);
  if (publicPage) return publicPage;
  const text = searchText(query);
  if (!text) return { status: 'empty', results: [], sources: [] };
  const wiki = new URL('https://en.wikipedia.org/w/api.php');
  for (const [key, value] of Object.entries({ action: 'query', list: 'search', srsearch: text, srlimit: '4', format: 'json', formatversion: '2' })) wiki.searchParams.set(key, value);
  const episodeCode = /\bS(\d{1,2})\s*E(\d{1,3})\b/i.exec(text);
  const seriesQuery = text.replace(/\bS\d{1,2}\s*E\d{1,3}\b/i, '').trim();
  const seriesYear = /\s((?:18|19|20)\d{2})$/.exec(seriesQuery);
  const seriesTitle = seriesYear ? seriesQuery.slice(0, seriesYear.index) : seriesQuery;
  const tv = new URL('https://api.tvmaze.com/search/shows'); tv.searchParams.set('q', seriesTitle);
  const date = listingDate(text);
  const explicitYear = /\b((?:19|20)\d{2})\b/.exec(text);
  const season = /\b((?:19|20)\d{2})\s*[-–/]\s*(\d{2}|(?:19|20)\d{2})\b/.exec(text);
  const validSeason = season && Number(season[2]) % 100 === (Number(season[1]) + 1) % 100 ? season[1] : '';
  const monthNames = ['january','february','march','april','may','june','july','august','september','october','november','december'];
  const monthYear = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+((?:19|20)\d{2})\b/i.exec(text);
  const month = monthYear ? `${monthYear[2]}-${String(monthNames.findIndex(m=>m.startsWith(monthYear[1].toLowerCase().slice(0,3)))+1).padStart(2,'0')}` : '';
  const scope = {day:date, month:date ? '' : month, season:date || month ? '' : validSeason, year:date || month || validSeason ? '' : explicitYear?.[1] || '', earliest:date || explicitYear ? -Infinity : now - 24 * 60 * 60 * 1000};
  const allLeagues = [{code:'eng.1', name:'English Premier League', source:SOURCES[2], match:/\bpremier league\b/i}, {code:'uefa.nations', name:'UEFA Nations League', source:SOURCES[3], match:/\bnations league\b/i}, ...EXTRA_LEAGUES.map(entry => ({...entry, source:`ESPN ${entry.name}`}))];
  const specified = allLeagues.filter(entry=>entry.match.test(text));
  const women = /\b(?:women(?:'s|’s|s)?|female|ladies)\b/i.test(text);
  const leagues = women ? specified.filter(entry=>entry.code==='uefa.weuro') : specified.length ? specified : allLeagues.slice(0,2);
  const providers = [[wiki, wikipedia, SOURCES[0]], [tv, tvmaze, SOURCES[1]], ...leagues.map(league => { const u = new URL(`https://site.api.espn.com/apis/site/v2/sports/soccer/${league.code}/scoreboard`); u.searchParams.set('limit', '100'); if (date) u.searchParams.set('dates', date.replaceAll('-', '')); else if (explicitYear && !validSeason) u.searchParams.set('dates', explicitYear[1]); return [u, data => fixtures(data, text, league.name, league.source, scope), league.source]; })];
  const settled = await Promise.allSettled(providers.map(async ([url, parse]) => parse(await readJson(url, fetchImpl))));
  const sources = settled.map((item, i) => ({ name: providers[i][2], status: item.status === 'fulfilled' ? 'ok' : 'unavailable' }));
  let results = settled.flatMap(item => item.status === 'fulfilled' ? item.value : []);
  results.sort((a, b) => (a.kind === 'football' ? 0 : a.source === 'TVmaze' ? 1 : 2) - (b.kind === 'football' ? 0 : b.source === 'TVmaze' ? 1 : 2));
  // A fixture match is stronger evidence than general search hits, which can
  // mention unrelated events and reveal outcomes in their titles.
  if (episodeCode) results = results.filter(item => item.source === 'TVmaze');
  const footballWords = /\b(?:football|soccer|nations league|champions league|europa league|fa cup|women.?s?\s*euro)\b/i.test(text);
  const matchedFilmTitle = results.some(item => item.source === 'Wikipedia' && filmLabel.test(item.title) && filmMatch(text,item.title));
  if (results.some(item => item.kind === 'football') || footballWords ||
      !matchedFilmTitle && /\b(?:v|vs|versus|against)\b/i.test(text)) results = results.filter(item => item.kind === 'football');
  results = results.slice(0, MAX_RESULTS);
  // Only top fixture gets a roster lookup, bounded to one additional fixed-host request.
  const fixture = results.find(item => item.kind === 'football');
  if (fixture) {
    try {
      const id = fixture.url.split('/').pop();
      const league = leagues.find(item => item.source === fixture.source).code;
      const summary = new URL(`https://site.api.espn.com/apis/site/v2/sports/soccer/${league}/summary`);
      summary.searchParams.set('event', id);
      const data = await readJson(summary, fetchImpl);
      if (!Array.isArray(data?.rosters)) throw new Error('roster unavailable');
      fixture.peopleContext = 'match squad';
      fixture.people = [...new Set(data.rosters.flatMap(team => Array.isArray(team.roster) ? team.roster.map(player => cleanText(player?.athlete?.displayName, 80)).filter(Boolean) : []))].slice(0, 60);
    } catch { sources.find(source => source.name === fixture.source).status = 'partial'; }
  }
  let episodeMatch;
  if (!fixture) await Promise.all([
    addFilmCredits(results,text,fetchImpl).catch(()=>{const source=sources.find(item=>item.name==='Wikipedia');if(source)source.status='partial'}),
    (async () => {
    const candidates = results.filter(item => item.source === 'TVmaze' &&
      (listingKey(item.title)===listingKey(seriesQuery)||
        (seriesYear&&item.dateScope===seriesYear[1]&&listingKey(item.title)===listingKey(seriesTitle))));
    const programme = candidates.length === 1 ? candidates[0] : undefined;
    if (programme) {
      try {
        const id = programme.url.split('/').pop();
        let castUrl = new URL(`https://api.tvmaze.com/shows/${id}/cast`);
        if (episodeCode) {
          const epUrl = new URL(`https://api.tvmaze.com/shows/${id}/episodebynumber`);
          epUrl.searchParams.set('season', String(Number(episodeCode[1]))); epUrl.searchParams.set('number', String(Number(episodeCode[2])));
          const episode = await readJson(epUrl, fetchImpl);
          const season = Number(episodeCode[1]), number = Number(episodeCode[2]);
          if (!Number.isSafeInteger(episode?.id) || episode.id <= 0 ||
            (episode.season !== undefined && episode.season !== season) ||
            (episode.number !== undefined && episode.number !== number)) throw new Error('episode unavailable');
          programme.episode = `S${String(season).padStart(2, '0')}E${String(number).padStart(2, '0')}`;
          programme.title = `${programme.title} ${programme.episode}`;
          programme.url = `https://www.tvmaze.com/episodes/${episode.id}`;
          castUrl = new URL(`https://api.tvmaze.com/episodes/${episode.id}/guestcast`);
          programme.seriesCastUrl = new URL(`https://api.tvmaze.com/shows/${id}/cast`);
          programme.peopleContext = 'episode guest cast';
          episodeMatch = programme;
          if (typeof episode.airdate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(episode.airdate)) programme.date = episode.airdate;
        } else programme.peopleContext = 'series cast';
        // An episode's guest list leaves out the regulars, who are the names most
        // often heard, so the series cast comes first when both are available.
        const seriesCastUrl = programme.seriesCastUrl; delete programme.seriesCastUrl;
        const [cast, regulars] = await Promise.all([readJson(castUrl, fetchImpl), seriesCastUrl ? readJson(seriesCastUrl, fetchImpl).catch(() => []) : []]);
        if (!Array.isArray(cast)) throw new Error('cast unavailable');
        Object.assign(programme,castOf([...(Array.isArray(regulars) ? regulars : []), ...cast]));
      } catch { sources.find(source => source.name === 'TVmaze').status = 'partial'; }
    }
    })(),
  ]);
  if (episodeCode) results = episodeMatch ? [episodeMatch] : [];
  if (!fixture && !episodeCode) {
    const filmYear = /\s((?:18|19|20)\d{2})(?:\s+(?:film|movie))?$/i.exec(text)?.[1];
    const rank = item => item.source !== 'Wikipedia' || !filmMatch(text,item.title) ? 2
      : item.dateScope && filmYear === item.dateScope ? 0 : 1;
    results.sort((a,b)=>rank(a)-rank(b));
  }
  const good = sources.filter(source => source.status !== 'unavailable').length;
  const status = good === 0 ? 'unavailable' : sources.some(source => source.status !== 'ok') ? 'partial' : results.length ? 'results' : 'empty';
  return { status, results, sources };
}

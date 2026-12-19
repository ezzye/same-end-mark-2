// A single server-side collector. Never let a browser, a model or a tip choose a network destination.
import {createHash} from 'node:crypto';
import {setTimeout as pause} from 'node:timers/promises';
import {DAY, cleanText, fixtureRow, readGuideJson, readGuideText, utcDay} from '../football-fixture.mjs';

const liga = 'https://api.openligadb.de/';
const raw = 'https://raw.githubusercontent.com/openfootball/';
const agent = 'SameEndFootball/1.0 (+https://www.sameend.com/)';
const hour = 3600_000;
const timeFormatters = new Map();
const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
export const ODBL = 'Data from OpenLigaDB (https://www.openligadb.de), licensed under ODbL 1.0 https://opendatacommons.org/licenses/odbl/1-0/';
export const windowStart = at => Math.floor(at / DAY) * DAY - 3 * DAY;

export function calendarSources(now) {
  const date = new Date(now), year = date.getUTCFullYear();
  const start = date.getUTCMonth() >= 6 ? year : year - 1;
  const season = start + '-' + String(start + 1).slice(2);
  const db = [
    ['pl','Premier League'], ['bl1','Bundesliga'], ['bl2','2. Bundesliga'],
    ['ffb1','Frauen-Bundesliga'], ['ere','Eredivisie'], ['ucl','UEFA Champions League'],
    ['uel2026','UEFA Europa League'], ['uecl2026','UEFA Conference League'], ['dfb','DFB-Pokal'],
    ['WCL',"UEFA Women's Champions League"],
  ].map(([code,league]) => {
    code = code.replace('2026', String(start));
    return {key:code + '-' + start, league, provider:'liga', path:code + '/' + start};
  });
  const json = [
    ['es.1','La Liga','Europe/Madrid'], ['fr.1','Ligue 1','Europe/Paris'],
    ['it.1','Serie A','Europe/Rome'], ['pt.1','Primeira Liga','Europe/Lisbon'],
    ['en.2','EFL Championship','Europe/London'], ['br.1','Brasileirão Série A','America/Sao_Paulo'],
  ].map(([code,league,zone]) => {
    const y = code === 'br.1' ? year : season;
    return {key:code + '-' + y, league, zone, provider:'json', path:'football.json/master/' + y + '/' + code + '.json'};
  });
  const txt = [
    ['scotland','sco1','Scottish Premiership','Europe/London'],
    ['turkey','tr1','Süper Lig','Europe/Istanbul'], ['greece','gr1','Super League Greece','Europe/Athens'],
    ['switzerland','ch1','Swiss Super League','Europe/Zurich'],
    ['czech-republic','cz1','Czech First League','Europe/Prague'],
  ].map(([folder,code,league,zone]) => ({key:code + '-' + season, league, zone, provider:'txt', start,
    path:'europe/master/' + folder + '/' + season + '_' + code + '.txt'}));
  return [...db, ...json, ...txt];
}

// Convert a published local time to a UTC instant. Reject skipped and repeated hours at DST changes.
export function kickOff(date, time, zone) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return;
  const target = Date.parse(date + 'T' + time + ':00Z');
  if (!Number.isFinite(target) || utcDay(target) !== date) return;
  if (!timeFormatters.has(zone)) timeFormatters.set(zone, new Intl.DateTimeFormat('en-GB', {
    timeZone:zone, hourCycle:'h23', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit',
  }));
  const formatter = timeFormatters.get(zone);
  function parts(at) {
    const [day,month,year,hour,minute] = formatter.format(at).match(/[0-9]+/g);
    return Date.UTC(+year, +month-1, +day, +hour, +minute);
  }
  const possibilities = new Set([target - DAY, target + DAY].map(sample => target - (parts(sample) - sample)));
  const matches = [...possibilities].filter(at => parts(at) === target);
  return matches.length === 1 ? matches[0] : undefined;
}

export function footballText(text, start) {
  const matches = [];
  let date, time;
  for (const line of text.split(/\r?\n/)) {
    const header = line.trim().match(/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) ([A-Z][a-z]{2}) (\d{1,2})(?: (20\d\d))?$/);
    if (header) {
      const month = months.indexOf(header[1]);
      const year = Number(header[3] || (month >= 6 ? start : start + 1));
      const dateAt = new Date(Date.UTC(year, month, +header[2]));
      date = month !== -1 && month === dateAt.getUTCMonth() ? utcDay(dateAt) : undefined;
      time = undefined;
      continue;
    }
    if (!line.trim() || /^[▪#=]/.test(line.trim())) { date = time = undefined; continue; }
    if (!date) continue;
    const match = line.trim().match(/^(?:(\d\d:\d\d)\s+)?(.+?)\s+v\s+(.+?)$/);
    if (!match || /(?:\s@|\[|\]|\d+[-:]\d+)/.test(match[3])) continue;
    if (match[1]) time = match[1];
    matches.push({date, time, team1:match[2], team2:match[3]});
  }
  return matches;
}

export function fixtureId(prefix, parts) {
  return prefix + '-' + createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 18);
}
const goodDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) && utcDay(Date.parse(s)) === s;
function publicRow(item, source) {
  const {league, zone} = source;
  if (!goodDate(item?.date) || item.time && typeof item.time !== 'string') return;
  // Never reinterpret an unexpected published time zone as local time.
  const stamp = item.time?.trim().match(/^(\d\d:\d\d)(?:\s+(UTC|GMT))?$/);
  const time = stamp?.[1];
  const at = time ? kickOff(item.date, time, stamp[2] ? 'UTC' : zone) : Date.parse(item.date) + DAY/2;
  if (!at) return;
  const name = value => league === 'Premier League' ? cleanText(value).replace(/ (?:AFC|FC)$/,'') : cleanText(value);
  const home = name(item.team1), away = name(item.team2);
  const id = fixtureId('open', [source.key, item.date, home, away]);
  const score = item?.score?.ft;
  const state = time && Array.isArray(score) ? 'finished' : 'scheduled';
  return {id, at, home, away, league, state, tv:{}, sources:['OpenFootball'],
    ...(time ? {} : {dateOnly:true}), ...(state === 'finished' ? {score} : {})};
}

function ligaRow(item, source) {
  if (!Number.isSafeInteger(item?.matchID) || !Number.isInteger(item.group?.groupOrderID) ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(item.matchDateTimeUTC) ||
      String(item.leagueShortcut).toLowerCase() !== source.path.split('/')[0].toLowerCase() ||
      String(item.leagueSeason) !== source.path.split('/')[1]) return;
  const at = Date.parse(item.matchDateTimeUTC);
  const name = team => {
    const n = cleanText(team?.teamName);
    if (source.league === 'Premier League') return n.replace(/^FC /,'').replace(/ (?:F\.C\.|FC)$/,'');
    if (source.league === 'Frauen-Bundesliga') return n.replace(/ Frauen$/,'').replace(/^1\. FC Köln$/, 'FC Köln');
    return n;
  };
  const home = name(item.team1), away = name(item.team2);
  if (!home || !away || !Number.isFinite(at)) return;
  const result = item.matchIsFinished === true && Array.isArray(item.matchResults) &&
    item.matchResults.find(r => r?.resultTypeID === 2);
  const score = result ? [result.pointsTeam1, result.pointsTeam2] : undefined;
  return {id:'liga-' + item.matchID, at, home, away, league:source.league, tv:{},
    sources:['OpenLigaDB'], state:score ? 'finished' : 'scheduled', ...(score ? {score} : {}),
    round:item.group.groupOrderID, changed:cleanText(item.lastUpdateDateTime, 40)};
}

export function parseSeason(payload, source, now) {
  const db = source.provider === 'liga';
  const items = db ? payload : source.provider === 'txt' ? footballText(payload, source.start) : payload?.matches;
  if (!Array.isArray(items) || !items.length || items.length > 1200) throw Error('No calendar');
  const rows = [], changes = {};
  for (const entry of items) {
    const value = db ? ligaRow(entry, source) : publicRow(entry, source);
    if (!value || value.at < windowStart(now) - 2 * DAY || value.at > now + 35 * DAY) continue;
    const day = utcDay(value.at);
    // Validate names and scores even when reserving the next month in the private cache.
    const row = fixtureRow(value, day, value.at);
    if (!row || row.score && value.at > now) continue;
    if (db) {
      row.round = value.round;
      changes[row.round] = [changes[row.round] || '', value.changed].sort().pop();
    }
    rows.push(row);
  }
  if (Buffer.byteLength(JSON.stringify(rows)) > 300_000) throw Error('Calendar too large');
  return {rows, changes};
}

async function fetchSource(source, store, now, fetchImpl) {
  const key = 'FOOTBALL#source#' + source.key;
  const entry = await store.get(key);
  const previous = entry?.data ?? {};
  const available = data => (data?.rows || []).filter(row => row.at >= windowStart(now) && row.at < windowStart(now) + 12 * DAY);
  if (previous.next > now) return {rows:available(previous), stale:Boolean(previous.failures)};
  const get = (url, headers = {}) => fetchImpl(url, {headers:{'user-agent':agent, ...headers},
    signal:AbortSignal.timeout(10_000), redirect:'error', credentials:'omit', referrerPolicy:'no-referrer'});
  const db = source.provider === 'liga';
  let data;
  try {
    if (db) {
      const rounds = new Set(available(previous).map(row => row.round));
      // Only refresh a full season for a new planning window, otherwise poll the relevant rounds first.
      if (previous.fetched > now - 6 * DAY && rounds.size <= 5) {
        data = {...previous};
        for (const round of rounds) {
          const path = source.path + '/' + round;
          const last = await readGuideJson(await get(liga + 'getlastchangedate/' + path), 512);
          if (typeof last !== 'string') throw Error('No update marker');
          if (last === previous.changes[round]) continue;
          const part = parseSeason(await readGuideJson(await get(liga + 'getmatchdata/' + path), 2_000_000), source, now);
          data.rows = [...data.rows.filter(row => row.round !== round), ...part.rows];
          data.changes = {...data.changes, [round]:last};
        }
      } else {
        const payload = await readGuideJson(await get(liga + 'getmatchdata/' + source.path), 5_000_000);
        data = {...parseSeason(payload, source, now), fetched:now};
      }
    } else {
      const headers = previous.etag && previous.fetched > now - 6 * DAY ? {'if-none-match':previous.etag} : {};
      const response = await get(raw + source.path, headers);
      if (response.status === 304 && previous.rows) data = {...previous};
      else {
        const payload = await (source.provider === 'txt' ? readGuideText : readGuideJson)(response, 1_200_000);
        const etag = response.headers.get('etag')?.slice(0, 140);
        data = {...parseSeason(payload, source, now), fetched:now, ...(etag ? {etag} : {})};
      }
    }
    data.checked = now;
    data.next = now + (db ? 5 : 20) * hour;
    data.failures = 0;
  } catch {
    const failures = Math.min(5, (previous.failures || 0) + 1);
    data = {...(previous.checked > now - 2 * DAY ? previous : {}), failures,
      next:now + Math.min(48, 3 * 2 ** failures) * hour};
  }
  await store.transact([{key, expected:entry?.version, data, expiresAtMs:now + 10 * DAY}]);
  return {rows:available(data), stale:data.failures > 0};
}

export async function openFixtures({store, now, fetchImpl = fetch, sources = calendarSources(now), stagger = 120}) {
  const queue = [...sources], results = [], failed = [];
  async function collect() {
    while (queue.length) {
      const source = queue.shift();
      if (stagger) await pause(stagger + Math.floor(Math.random() * stagger));
      try {
        const {rows, stale} = await fetchSource(source, store, now, fetchImpl);
        if (stale) failed.push(source.key);
        results.push(...rows);
      } catch { failed.push(source.key); }
    }
  }
  await Promise.all([collect(),collect(),collect()]);
  // A second independent Premier League calendar can keep the most requested league available.
  // Use only one source at a time to avoid duplicating games or carrying over a changed kick-off.
  const premier = sources.find(s => s.league === 'Premier League' && s.provider === 'liga');
  let total = sources.length;
  if (premier && failed.includes(premier.key) && !results.some(r => r.league === premier.league)) {
    const year = Number(premier.path.split('/')[1]);
    const season = year + '-' + String(year + 1).slice(-2);
    queue.push({key:'en.1-' + season,provider:'json',league:premier.league,zone:'Europe/London',
      path:'football.json/master/' + season + '/en.1.json'});
    total++;
    await collect();
  }
  const fixtures = results.map(row => fixtureRow(row, utcDay(row.at), now)).filter(Boolean)
    .sort((a,b) => a.at - b.at || a.id.localeCompare(b.id));
  return {fixtures, failed, total};
}

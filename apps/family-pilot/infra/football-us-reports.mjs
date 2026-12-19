// A compact TV table can lose its column headers when an article is shortened.
// Read only the dated, Eastern-time rows from a recent NBC Sports press release
// returned by DeepSeek Search. No article URL is fetched. No calendar row is created.
import {DAY, fixtureRow, utcDay} from '../football-fixture.mjs';
import {fixtureId} from './football-open.mjs';

const eastern = new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York', weekday:'short',
  day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit',hourCycle:'h12'});
const words = value => value.toLowerCase().replace(/['’.]/g,'').replace(/\s+/g,' ').trim();
const shortNames = new Map([
  ['afc bournemouth','bournemouth'],['brighton & hove albion','brighton'],['brighton and hove albion','brighton'],
  ['tottenham hotspur','spurs'],['tottenham','spurs'],['man utd','manchester united'],['man city','manchester city'],
  ['newcastle','newcastle united'],['nottm forest','nottingham forest'],['hull','hull city'],['ipswich','ipswich town'],
  ['leeds','leeds united'],['coventry','coventry city'],
]);
function club(value) {
  const name = words(value).replace(/ fc$/,'');
  return shortNames.get(name) ?? name;
}
const networks = new Set(['Peacock','NBC','NBCSN','USA Network','Telemundo','Universo','CNBC']);
const headings = /\bDate\s+Time\s+\(ET\)\s+Match\s+Platform\b/i;
const starts = /\b([a-z]{3})\.?,?\s+([a-z]{3,9})\.?\s+(\d{1,2})(?:,?\s+(20\d\d))?\s+(\d{1,2})(?::(\d\d))?\s*([ap])\.?m\.?(?:\s+ET)?\s+/gi;

function sameTime(row, date) {
  const parts = Object.fromEntries(eastern.formatToParts(row.at).map(p=>[p.type,p.value]));
  return parts.weekday.toLowerCase() === date[1].toLowerCase() &&
    parts.month.toLowerCase() === date[2].slice(0,3).toLowerCase() && +parts.day === +date[3] &&
    (!date[4] || parts.year === date[4]) && +parts.hour === +date[5] &&
    parts.minute === (date[6] || '00') && parts.dayPeriod[0].toLowerCase() === date[7].toLowerCase();
}

function rowsFromSearch(result, now) {
  let url;
  try { url = new URL(result.url); } catch { return []; }
  if (!['https://www.nbcsports.com','https://nbcsports.com'].includes(url.origin) || url.username || url.password ||
      !url.pathname.startsWith('/pressbox/press-releases/') || typeof result.content !== 'string') return [];
  const body = result.content.slice(0,90_000).replace(/[|*]/g,' ').replace(/[ \t]+/g,' ');
  const published = Date.parse(result.date || body.match(/\bPublished\s+([A-Z][a-z]+ \d{1,2}, 20\d\d)\b/)?.[1]);
  if (!Number.isFinite(published) || published > now + DAY || published < now - 14*DAY) return [];
  const header = headings.exec(body);
  if (!header) return [];
  const introduction = body.slice(Math.max(0,header.index - 650),header.index);
  if (!/\bPremier League\b/i.test(introduction) ||
      /\b(?:all )?times? (?:in )?(?:[PCM][SD]?T|BST|GMT|UTC|Pacific|Central|Mountain)\b/i.test(introduction)) return [];
  const table = body.slice(header.index + header[0].length,header.index + 12_000);
  const dates = [...table.matchAll(starts)].slice(0,70);
  const list = [];
  for (let i=0; i<dates.length; i++) {
    const date = dates[i];
    const text = table.slice(date.index + date[0].length,dates[i+1]?.index).trim().split(/[\r\n]/)[0].trim();
    if (text.length > 165 || /\b(?:replay|delayed|highlights|cancelled|postponed|women|u\d{2})\b/i.test(text)) continue;
    const game = /^(.{2,64}?)\s+v(?:s)?\.?\s+(.{2,64}?)#?\s+((?:Peacock|NBCSN|NBC|USA Network|Telemundo|Universo|CNBC)\b.*)$/.exec(text);
    if (!game) continue;
    const services = game[3].split(/\s*,\s*/);
    if (services.some(item=>!networks.has(item.replace(/\^$/,'')))) continue;
    // Omit footnoted access tiers. Only the broadcaster's literal service names survive.
    const names = [...new Set(services.filter(item=>networks.has(item)))];
    if (names.length) list.push({date,published,home:club(game[1]),away:club(game[2]),names});
  }
  return list;
}

export function usBroadcastTips(search, rows, now) {
  const games = rows.filter(m=>m.league === 'Premier League' && !m.dateOnly && !m.tv.US?.length &&
    m.state === 'scheduled' && m.at > now && m.at < now + 9*DAY &&
    m.sources.some(s=>s === 'OpenLigaDB' || s === 'OpenFootball'));
  const found = new Map();
  for (const result of Array.isArray(search?.results) ? search.results.slice(0,5) : []) {
    for (const item of rowsFromSearch(result,now)) {
      const matches = games.filter(m=>club(m.home) === item.home && club(m.away) === item.away &&
        m.at >= item.published - DAY && m.at < item.published + 16*DAY && sameTime(m,item.date));
      if (matches.length !== 1) continue;
      const game = matches[0];
      const prior = found.get(game.id);
      if (found.has(game.id) && (!prior || prior.tips.US.slice().sort().join() !== item.names.slice().sort().join())) {
        found.set(game.id,null);
        continue;
      }
      const {home,away,league,at} = game;
      const row = fixtureRow({id:fixtureId('broadcast',[at,home,away]),home,away,league,at,tv:{},
        tips:{US:item.names},state:'scheduled',sources:['NBC Sports','DeepSeek Search'],researched:now}, utcDay(at), now);
      if (row) found.set(game.id,row);
    }
  }
  return [...found.values()].filter(Boolean);
}

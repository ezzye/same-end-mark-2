import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {fixtureRow, GUIDE_BYTES, GUIDE_LIMIT, utcDay, validDay} from '../football-fixture.mjs';
import {editorialGames} from './football-edition.mjs';
import {footballSources} from './football-sources.mjs';
import {datedSelection} from './football-selection.mjs';
import {dispatchCollection,worldReader} from './football-published.mjs';

function combine(a, b) {
  const result = {...a, tv:{...a.tv}, sources:[...new Set([...a.sources, ...b.sources])]};
  if (!['postponed', 'cancelled'].includes(a.state)) {
    for (const [market, channels] of Object.entries(b.tv)) {
      result.tv[market] = [...new Set([...(a.tv[market] || []), ...channels])].slice(0, 16);
    }
  }
  return result;
}

// Require the same instant, ordered teams and competition even for a known ID.
// Only map checked spelling differences. Fuzzy joins risk mixing senior, women's and youth scores.
function identity(row) {
  const normal = text => text.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
  const league = normal(row.league).replace(/^english premier league$/, 'premier league')
    .replace(/^laliga$/, 'la liga');
  function team(value) {
    const name = normal(value);
    if (league === 'premier league' && name === 'afc bournemouth') return 'bournemouth';
    if (league === 'a-league women' && name === 'western sydney') return 'western sydney wanderers';
    return name;
  }
  return JSON.stringify([row.at, team(row.home), team(row.away), league]);
}

export function mergeFixtures(primary, edition) {
  const byId = new Map();
  for (const row of primary) {
    const previous = byId.get(row.id);
    if (!previous) byId.set(row.id, row);
    else if (identity(previous) === identity(row)) byId.set(row.id, combine(previous, row));
  }
  for (const listed of edition) {
    const row = byId.get(listed.id);
    if (!row) byId.set(listed.id, listed);
    else if (identity(row) === identity(listed)) {
      // A new kick-off invalidates a dated listing. Prefer editorial names for this edition.
      byId.set(row.id, {...combine(row, listed), home:listed.home, away:listed.away, league:listed.league});
    }
  }
  const byMatch = new Map();
  for (const row of byId.values()) {
    const key = identity(row);
    byMatch.set(key, byMatch.has(key) ? combine(byMatch.get(key), row) : row);
  }
  return [...byMatch.values()].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
}

export function makeFootballGuide({
  now = Date.now, fetchImpl = fetch, worldKey, scoreboard = false, feed, edition = editorialGames,
} = {}) {
  const sources = footballSources({now, fetchImpl, worldKey, scoreboard, feed});
  return async day => {
    if (!validDay(day, now())) throw Error('Invalid date');
    const responses = await Promise.allSettled(sources(day));
    const available = responses.filter(r => r.status === 'fulfilled').map(r => r.value);
    const at = now(), rows = available.flatMap(data => data.fixtures)
      .filter(row => utcDay(row.at) === day).map(row => fixtureRow(row, day, at)).filter(Boolean);
    const selected = feed ? [] : edition(day);
    if (responses.length && !available.length && !selected.length) throw Error('No football source');
    const fixtures = mergeFixtures(rows, selected);
    const partial = responses.length !== available.length || available.some(data => data.partial) ||
      fixtures.length > GUIDE_LIMIT;
    return {
      version:1, date:day, asOf:Math.max(...available.map(data => data.asOf || 0), 0) || at,
      selection:available.every(data => data.selection === true), partial, fixtures:fixtures.slice(0, GUIDE_LIMIT),
    };
  };
}

export function configuredFootball(env, now = Date.now, {store,dispatch,hasFeedback} = {}) {
  if (store && (dispatch || env.PILOT_FOOTBALL_WORKER) && !env.PILOT_FOOTBALL_FEED) {
    return worldReader({store,now,hasFeedback,dispatch:dispatch ?? dispatchCollection(env.PILOT_FOOTBALL_WORKER),
      fallback:makeFootballGuide({now,edition:datedSelection})});
  }
  return makeFootballGuide({now, worldKey:env.PILOT_FOOTBALL_WORLD_KEY,
    scoreboard:env.PILOT_FOOTBALL_ESPN === '1', feed:env.PILOT_FOOTBALL_FEED});
}

const bad = status => ({status, headers:{'Content-Type':'application/json', 'Cache-Control':'no-store'},
  body:Buffer.from('{"error":"Football guide unavailable"}')});

// Identical cache and media boundaries for the local coordinator and the hosted function.
export async function footballReply(guide, query, headers, now = Date.now()) {
  if (!/^date=\d{4}-\d{2}-\d{2}$/.test(query) || !validDay(query.slice(5), now)) return bad(400);
  try {
    const snapshot = await guide(query.slice(5));
    const raw = Buffer.from(JSON.stringify(snapshot));
    if (raw.length > GUIDE_BYTES) return bad(503);
    const etag = 'W/"' + createHash('sha256').update(raw).digest('hex').slice(0, 24) + '"';
    const meta = {
      'Content-Type':'application/json; charset=utf-8', Vary:'Origin, Accept-Encoding', ETag:etag,
      'Cache-Control':'public, max-age=30, must-revalidate',
    };
    if (headers['if-none-match'] === etag) return {status:304, headers:meta, body:Buffer.alloc(0)};
    if (raw.length > 750 && /(?:^|,)\s*gzip\s*(?:,|$)/i.test(headers['accept-encoding'] || '')) {
      return {status:200, headers:{...meta, 'Content-Encoding':'gzip'}, body:gzipSync(raw)};
    }
    return {status:200, headers:meta, body:raw};
  } catch {
    return bad(503);
  }
}

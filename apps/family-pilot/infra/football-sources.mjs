import {DAY, cleanText, fixtureRow, readGuide, readGuideJson, utcDay} from '../football-fixture.mjs';

const minute = 60_000;
const channels = new Map([['USA Net', 'USA Network'], ['Tele', 'Telemundo'], ['CBSSN', 'CBS Sports Network']]);
const supplementalLimit = 4 * 1024 * 1024;

function phase(status) {
  const name = status?.name;
  if (name === 'STATUS_POSTPONED') return 'postponed';
  if (['STATUS_CANCELED', 'STATUS_CANCELLED', 'STATUS_ABANDONED'].includes(name)) return 'cancelled';
  if (['STATUS_DELAYED', 'STATUS_SUSPENDED', 'STATUS_INTERRUPTED'].includes(name)) return 'delayed';
  if (name === 'STATUS_HALFTIME') return 'break';
  if (status?.completed === true && status.state === 'post') return 'finished';
  if (status?.state === 'in') return 'live';
  return name === 'STATUS_SCHEDULED' ? 'scheduled' : 'unknown';
}

function fixtureTime(value) {
  return typeof value === 'string' && /(?:Z|[+-]\d\d:\d\d)$/.test(value) ? Date.parse(value) : NaN;
}

export function scoreboardRows(data, now) {
  if (!Array.isArray(data?.events)) throw Error('Missing scoreboard');
  const fixtures = [];
  for (const event of data.events.slice(0, 300)) {
    const game = event?.competitions?.[0], at = fixtureTime(event?.date);
    if (!Number.isFinite(at) || !/^\d{1,16}$/.test(event?.id) || !game?.timeValid ||
        !Array.isArray(game.competitors)) continue;
    const side = name => game.competitors.find(team => team?.homeAway === name);
    const home = side('home'), away = side('away');
    const tv = {};
    for (const item of Array.isArray(game.geoBroadcasts) ? game.geoBroadcasts : []) {
      const market = cleanText(item?.region, 2).toUpperCase(), name = cleanText(item?.media?.shortName, 64);
      if (name && /^[A-Z]{2}$/.test(market)) (tv[market] ??= []).push(channels.get(name) ?? name);
    }
    const goal = value => /^\d{1,2}$/.test(String(value)) ? Number(value) : NaN;
    const row = fixtureRow({
      id:'espn-' + event.id, at, home:home?.team?.displayName, away:away?.team?.displayName,
      league:cleanText(game.altGameNote, 180).split(', ')[0], tv, sources:['ESPN'],
      state:phase(event.status?.type), score:[goal(home?.score), goal(away?.score)], checked:now,
      minute:typeof event.status?.displayClock === 'string'
        ? event.status.displayClock.replace(/['′]/g, '').replace(/\s/g, '') : undefined,
    }, utcDay(at), now);
    if (row) fixtures.push(row);
  }
  return {fixtures, asOf:now, partial:data.events.length >= 300};
}

export function broadcastRows(data, market, day, now) {
  if (!Array.isArray(data?.items)) throw Error('Missing listings');
  const fixtures = [];
  for (const item of data.items.slice(0, 200)) {
    if (item?.sport_id !== 1 || !Number.isSafeInteger(item.id) || item.time_precision !== 'exact' ||
        item.schedule_status !== 'scheduled' || item.schedule_under_review || !Array.isArray(item.broadcasts)) continue;
    const names = item.broadcasts.filter(b => b?.market === market && b.broadcast_kind === 'live' &&
      b.availability === 'listed' && ['observed', 'editorial'].includes(b.evidence_level))
      .map(b => b.channel?.name);
    const row = fixtureRow({
      id:'world-' + item.id, at:fixtureTime(item.starts_at), home:item.home_team?.name, away:item.away_team?.name,
      league:item.competition?.name, state:'scheduled', tv:{[market]:names}, sources:['World Sports API'],
    }, day, now);
    if (row?.tv[market]) fixtures.push(row);
  }
  return {fixtures, asOf:now, partial:Boolean(data.next_cursor) || data.items.length > 200};
}

// Shared per coordinator process. A cold start has its own cache. Failures also get a cooldown.
function coalescer(now) {
  const entries = new Map();
  return (key, ttl, load) => {
    const at = now();
    for (const [id, item] of entries) if (item.until <= at) entries.delete(id);
    if (entries.has(key)) return entries.get(key).promise;
    const item = {until:at + ttl};
    item.promise = Promise.resolve().then(load).catch(error => {
      item.until = now() + minute;
      throw error;
    });
    entries.set(key, item);
    return item.promise;
  };
}

export function footballSources({now, fetchImpl, worldKey, scoreboard, feed}) {
  const cached = coalescer(now);
  async function get(url, headers, limit) {
    const response = await fetchImpl(url, {headers, redirect:'error', credentials:'omit',
      referrerPolicy:'no-referrer', signal:AbortSignal.timeout(5500)});
    return readGuideJson(response, limit);
  }
  function regional(day, market) {
    const withinDay = Math.abs(Date.parse(day) - now()) < DAY;
    return cached(market + day, withinDay ? 6 * 60 * minute : DAY, async () => {
      const url = new URL('https://worldsportsapi.com/api/v2/matches');
      url.search = new URLSearchParams({
        market, start_date:day, end_date:day, timezone:'UTC', sport_ids:'1', broadcasts_only:'true',
        broadcast_kind:'live', limit:'100',
      });
      const page = () => get(url, {'x-api-key':worldKey}, supplementalLimit);
      const data = await page();
      const first = broadcastRows(data, market, day, now());
      if (typeof data.next_cursor !== 'string' || !data.next_cursor || data.next_cursor.length > 1024) return first;
      url.searchParams.set('cursor', data.next_cursor);
      try {
        const second = broadcastRows(await page(), market, day, now());
        return {...first, fixtures:[...first.fixtures, ...second.fixtures], partial:second.partial};
      } catch { return {...first, partial:true}; }
    });
  }
  function scores(date) {
    const url = new URL('https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard');
    url.search = new URLSearchParams({dates:date.replaceAll('-', ''), limit:'300'});
    const time = now() - Date.parse(date);
    const ttl = time >= 0 && time < DAY + 10 * 60 * minute ? minute : 30 * minute;
    return cached('scores' + date, ttl, async () => scoreboardRows(await get(url, {}, supplementalLimit), now()));
  }
  function hosted(day) {
    return cached('feed' + day, minute, async () => {
      const url = new URL(feed);
      if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.search) {
        throw Error('Invalid football source');
      }
      url.searchParams.set('date', day);
      return readGuide(await get(url, {}), day, now());
    });
  }
  return day => {
    if (feed) return [hosted(day)];
    const sources = [];
    // The scoreboard groups fixtures by US Eastern day. Keep only the requested UTC instants below.
    if (scoreboard) sources.push(scores(utcDay(Date.parse(day) - DAY)), scores(day));
    if (worldKey) sources.push(regional(day, 'GB'), regional(day, 'IE'));
    return sources;
  };
}

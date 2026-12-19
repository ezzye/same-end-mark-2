// The same small, allow-listed representation crosses both guide boundaries.
// A market is where the channel is listed. It says nothing about the teams or the viewer.
export const FOOTBALL_PATH = '/api/football-guide';
export const GUIDE_LIMIT = 500;
export const GUIDE_BYTES = 256 * 1024;
export const LIVE_AGE = 3 * 60_000;
export const DAY = 86_400_000;

/** @typedef {'scheduled'|'live'|'break'|'finished'|'postponed'|'cancelled'|'delayed'|'unknown'} MatchState */
/** @typedef {{id:string, at:number, home:string, away:string, league:string, state:MatchState,
 * tv:Record<string,string[]>, sources:string[], score?:[number,number], checked?:number, minute?:string}} Fixture */

const states = new Set(['scheduled', 'live', 'break', 'finished', 'postponed', 'cancelled', 'delayed', 'unknown']);
export const utcDay = ms => new Date(ms).toISOString().slice(0, 10);
export const inPlay = fixture => fixture.state === 'live' || fixture.state === 'break';

export function validDay(day, now) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const at = Date.parse(day);
  const today = Math.floor(now / DAY) * DAY;
  return at >= today - 3 * DAY && at <= today + 8 * DAY && utcDay(at) === day;
}

export function cleanText(value, size = 90) {
  if (typeof value !== 'string' || value.length > size ||
      /[<>\p{Cc}\p{Cf}]|:\/\/|www\./iu.test(value)) return '';
  return value.trim().replace(/\s+/g, ' ');
}

export function channels(input) {
  /** @type {Record<string,string[]>} */
  const tv = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return tv;
  for (const [market, names] of Object.entries(input).slice(0, 80)) {
    if (!/^[A-Z]{2}$/.test(market) || !Array.isArray(names)) continue;
    const unique = [...new Set(names.slice(0, 16).map(n => cleanText(n, 64)).filter(Boolean))];
    if (unique.length) tv[market] = unique;
  }
  return tv;
}

/** @returns {Fixture | undefined} */
export function fixtureRow(input, day, now) {
  if (!input || typeof input.id !== 'string' || !/^[\w-]{1,64}$/.test(input.id) ||
      !Number.isSafeInteger(input.at) || Math.abs(input.at - now) > 12 * DAY ||
      utcDay(input.at) !== day || !states.has(input.state)) return;
  const {id, at, state, score, checked} = input;
  const home = cleanText(input.home), away = cleanText(input.away), league = cleanText(input.league, 110);
  if (!home || !away || !league || home === away || !Array.isArray(input.sources)) return;
  const sources = [...new Set(input.sources.slice(0, 8).map(n => cleanText(n, 64)).filter(Boolean))];
  if (!sources.length) return;
  const tv = ['cancelled', 'postponed'].includes(state) ? {} : channels(input.tv);
  /** @type {Fixture} */
  const row = {id, at, home, away, league, state, tv, sources};
  if (inPlay(row)) {
    if (!Number.isSafeInteger(checked) || checked > now + 60_000 || now - checked > LIVE_AGE) {
      row.state = 'unknown';
    } else {
      row.checked = checked;
      if (state === 'live' && typeof input.minute === 'string' &&
          /^(?:[0-9]{1,2}|1[0-2][0-9])(?:\+[1-9][0-9]?)?$/.test(input.minute)) row.minute = input.minute;
    }
  }
  if ((inPlay(row) || state === 'finished') && Array.isArray(score) && score.length === 2 &&
      score.every(n => Number.isInteger(n) && n >= 0 && n < 100)) row.score = [score[0], score[1]];
  return row;
}

/** Reject the entire snapshot if two rows claim the same identity or the day is wrong. */
export function readGuide(input, day, now) {
  if (!input || input.version !== 1 || !validDay(day, now) || input.date !== day ||
      !Number.isSafeInteger(input.asOf) || input.asOf > now + 60_000 || now - input.asOf > DAY ||
      !Array.isArray(input.fixtures) || input.fixtures.length > GUIDE_LIMIT) throw Error('Invalid guide');
  const ids = new Set();
  const fixtures = input.fixtures.map(entry => {
    const row = fixtureRow(entry, day, now);
    if (!row || ids.has(row.id)) throw Error('Invalid match');
    ids.add(row.id);
    return row;
  });
  return {
    version:1, date:day, asOf:input.asOf, selection:input.selection === true,
    partial:input.partial === true, fixtures,
  };
}

// Enforce the limit on decoded bytes, even when the host compresses the response.
export async function readGuideJson(response, limit = GUIDE_BYTES) {
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel().catch(() => {});
    throw Error('Guide unavailable');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', {fatal:true});
  let total = 0, text = '';
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) throw Error('Guide too large');
      text += decoder.decode(value, {stream:true});
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    await reader.cancel().catch(() => {});
  }
}

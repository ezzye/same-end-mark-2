import {randomUUID} from 'node:crypto';
import {DAY, FOOTBALL_NOTICE, fixtureRow, validDay} from '../football-fixture.mjs';
import {directoryFor} from './football-directory.mjs';
import {ODBL} from './football-open.mjs';

export const QUEUE = 'FOOTBALL#update';
export const dayKey = day => 'FOOTBALL#day#' + day;
const minute = 60_000;
const jobTime = 4 * minute;
const oneHour = 60 * minute;

// One conditional ticket across all dates, visitors and cold starts. The request never chooses the research.
export function worldReader({store, dispatch, now, fallback, hasFeedback = false}) {
  const cached = new Map();
  let nextPoll = 0, pending, busy = false;
  async function update() {
    const at = now();
    const item = await store.get(QUEUE);
    if (item?.data?.next > at) {
      busy = !!item.data.running && item.data.started + jobTime > at;
      nextPoll = Math.min(item.data.next, at + (busy ? 12_000 : 5 * minute));
      return;
    }
    const ticket = randomUUID();
    const acquired = await store.transact([{key:QUEUE, expected:item?.version,
      data:{ticket, started:at, next:at + 25 * minute, running:true}, expiresAtMs:at + 2 * DAY}]);
    nextPoll = at + 12_000;
    busy = true;
    if (acquired) await dispatch(ticket);
  }
  return async day => {
    const at = now();
    if (!validDay(day, at)) throw Error('Invalid date');
    let offline = false;
    if (dispatch && at >= nextPoll) {
      pending ??= update().finally(() => { pending = undefined; });
      try { await pending; } catch { offline = true; busy = false; nextPoll = at + minute; }
    }
    for (const [id, item] of cached) if (item.until <= at) cached.delete(id);
    if (!cached.has(day)) cached.set(day, {promise:Promise.resolve().then(() => store.get(dayKey(day))),
      until:at + (busy ? 12_000 : 3 * minute)});
    let data;
    try { data = (await cached.get(day).promise)?.data; } catch { offline = true; cached.delete(day); }
    const fresh = data?.date === day && data.collected <= at + minute && data.collected > at - 3 * DAY &&
      Array.isArray(data.fixtures);
    const base = fresh ? {
      version:1, date:day, asOf:data.collected >= at - DAY + minute ? data.collected : Math.floor(at/oneHour)*oneHour,
      collected:data.collected, selection:true, partial:offline || data.collected < at - DAY || data.partial === true,
      fixtures:data.fixtures.map(row => fixtureRow(row, day, at)).filter(Boolean),
    } : await fallback(day);
    const leads = {};
    for (const row of base.fixtures) {
      if (!Object.hasOwn(leads,row.league)) {
        const info = directoryFor(row.league,row.at);
        if (info) leads[row.league] = info;
      }
    }
    return {...base, unofficial:true, notice:FOOTBALL_NOTICE, feedback:hasFeedback, updating:busy && !offline,
      guide:'UTC milliseconds. tv lists reported match channels by country. tips are unconfirmed. leads cover competitions. everyGame marks a provider offering the entire round or season. For dateOnly use the UTC date and ignore the placeholder time.',
      partial:base.partial || offline || (!fresh && !busy), leads,
      ...(base.fixtures.some(row => row.sources.includes('OpenLigaDB')) ? {licence:ODBL} : {})};
  };
}

// Only the coordinator can invoke this private function. Never forward request headers, query strings or IPs.
export function dispatchCollection(functionName) {
  let client;
  return async ticket => {
    const {LambdaClient,InvokeCommand} = await import('@aws-sdk/client-lambda');
    client ??= new LambdaClient({maxAttempts:1});
    const reply = await client.send(new InvokeCommand({FunctionName:functionName, InvocationType:'Event',
      Payload:Buffer.from(JSON.stringify({ticket}))}), {abortSignal:AbortSignal.timeout(3500)});
    if (reply.StatusCode !== 202) throw Error('Calendar refresh unavailable');
  };
}

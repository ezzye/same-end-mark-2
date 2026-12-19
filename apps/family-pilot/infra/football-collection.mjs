import {DAY, GUIDE_LIMIT, fixtureRow, utcDay} from '../football-fixture.mjs';
import {openFixtures, windowStart} from './football-open.mjs';
import {mergeFixtures} from './football-guide.mjs';
import {pairingKey, reconcileOpen, selectionWindow} from './football-selection.mjs';
import {deepseekDesk, researchRound} from './football-research.mjs';
import {dayKey, QUEUE} from './football-published.mjs';
import {withClubBroadcast} from './football-club-reports.mjs';

const hour = 3600_000;
export function addResearch(fixtures, research) {
  const picks = new Set(research.picks);
  const rows = fixtures.map(row => picks.has(row.id) ? {...row,pick:true} : row);
  for (const addition of research.fixtures) {
    const index = rows.findIndex(row => pairingKey(row) === pairingKey(addition) && Math.abs(row.at-addition.at) < 4*DAY);
    if (addition.id.startsWith('broadcast-') && (index < 0 || rows[index].dateOnly || rows[index].tv.US?.length ||
        rows[index].at !== addition.at || rows[index].at <= addition.researched ||
        !rows[index].sources.some(s=>s === 'OpenFootball' || s === 'OpenLigaDB'))) continue;
    if (index === -1) { rows.push(addition); continue; }
    const row = rows[index];
    if (row.state !== 'scheduled' || (!row.dateOnly && row.at !== addition.at)) continue;
    if (row.dateOnly && addition.dateOnly && row.at !== addition.at) continue;
    // DeepSeek can fill an untimed calendar slot or suggest a service. It cannot move a timed match.
    rows[index] = {...row, ...(row.dateOnly && !addition.dateOnly ? {at:addition.at,dateOnly:undefined} : {}),
      sources:[...new Set([...row.sources,...addition.sources])], researched:addition.researched,
      ...(addition.tips ? {tips:{...row.tips,...addition.tips}} : {})};
  }
  return mergeFixtures(rows, []);
}

export async function publishDays({store, now, rows, partial = false, provisional = false}) {
  const ops = [];
  for (let offset = 0; offset < 12; offset++) {
    const day = utcDay(windowStart(now) + offset*DAY), key = dayKey(day);
    const old = await store.get(key);
    if (old?.data?.collected > now || provisional && old?.data?.collected > now - DAY) continue;
    const fixtures = rows.filter(m => utcDay(m.at) === day).map(row => fixtureRow(row, day, now)).filter(Boolean);
    // Leave a useful previous day intact when every remote source has failed.
    if (partial && !fixtures.length && old?.data?.fixtures?.length && old.data.collected > now - 2*DAY) continue;
    let bytes = 0;
    const small = [];
    for (const item of fixtures) {
      bytes += Buffer.byteLength(JSON.stringify(item)) + 1;
      if (bytes > 185_000 || small.length >= GUIDE_LIMIT) break;
      small.push(item);
    }
    ops.push({key,expected:old?.version,expiresAtMs:now + 4 * DAY,
      data:{date:day, collected:now, fixtures:small, partial:partial || small.length < fixtures.length}});
  }
  if (ops.length && !await store.transact(ops)) throw Error('Newer collection exists');
}

export async function collectCalendar({store, now, desk, load = openFixtures, edition = selectionWindow(now)}) {
  const sources = await load({store, now});
  const baseline = mergeFixtures(reconcileOpen(sources.fixtures,edition), edition).map(withClubBroadcast);
  const partial = sources.failed.length === sources.total;
  // The first reader can see public fixtures while optional research is still running.
  await publishDays({store,now,rows:baseline,partial,provisional:true});
  const ai = await researchRound({store,desk,now,rows:baseline}).catch(() => ({fixtures:[],picks:[],activity:'offline'}));
  const rows = addResearch(baseline, ai);
  await publishDays({store,now,rows,partial});
  return {count:rows.length, sources:sources.total, unavailable:sources.failed, ai:ai.activity, ...(ai.meta ? {research:ai.meta} : {})};
}

export async function runTicket({ticket, store, now = Date.now, desk, load}) {
  if (typeof ticket !== 'string' || !/^[a-f0-9-]{36}$/.test(ticket)) return {started:false};
  const entry = await store.get(QUEUE), at = now();
  if (entry?.data?.ticket !== ticket || entry.data.started > at || entry.data.started + 4 * 60_000 < at) return {started:false};
  const data = {running:true, started:at, next:at + hour};
  if (!await store.transact([{key:QUEUE,expected:entry.version,data,expiresAtMs:at + 2*DAY}])) return {started:false};
  try {
    const summary = await collectCalendar({store, now:at, desk, load});
    const failed = summary.unavailable.length === summary.sources;
    await store.transact([{key:QUEUE,expected:entry.version+1,
      data:{running:false, started:at, next:at + (failed ? 2 : 6)*hour, ...summary}, expiresAtMs:at + 2*DAY}]);
    return {started:true,...summary};
  } catch {
    return {started:true,failed:true};
  }
}

export async function handler(event) {
  const {DynamoDBClient,GetItemCommand,TransactWriteItemsCommand} = await import('@aws-sdk/client-dynamodb');
  const {makeStateStore} = await import('./state-store.mjs');
  const store = makeStateStore({db:new DynamoDBClient({}),table:process.env.TABLE_NAME,GetItemCommand,TransactWriteItemsCommand});
  const apiKey = process.env.DEEPSEEK_API_KEY;
  return runTicket({ticket:event?.ticket, store, desk:apiKey ? deepseekDesk({store,apiKey}) : undefined});
}

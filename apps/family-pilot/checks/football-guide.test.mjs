import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {gunzipSync} from 'node:zlib';
import {build} from 'esbuild';
import {createControlServer} from '../server.mjs';
import {makeAdapter} from '../infra/aws-control.mjs';
import {DAY, FOOTBALL_PATH, fixtureRow, readGuide, readGuideJson, utcDay, validDay} from '../football-fixture.mjs';
import {footballReply, makeFootballGuide, mergeFixtures} from '../infra/football-guide.mjs';
import {scoreboardRows, broadcastRows} from '../infra/football-sources.mjs';
import {editorialGames} from '../infra/football-edition.mjs';

const built = await build({entryPoints:['src/football-guide-model.ts'], bundle:true, format:'esm', write:false});
const source = Buffer.from(built.outputFiles[0].contents).toString('base64');
const {guideClock, filteredGuide, currentFixture} = await import('data:text/javascript;base64,' + source);
const day = '2026-12-19', time = Date.parse(day + 'T12:45:00Z');
const match = {
  id:'game-17', at:time - 60_000, home:'North End', away:'Köln United', league:'Example Cup',
  tv:{GB:['Channel One', 'Channel Two'], IE:['Virgin Media Two'], US:['Peacock']},
  sources:['Example'], state:'live', checked:time, score:[0, 1],
};
const blank = {market:'', query:'', league:'', channel:''};
const mockDay = (fixtures = [match]) => ({version:1, date:day, asOf:time, fixtures});
const clock = () => time;
const json = value => new Response(JSON.stringify(value));
const fakeEvent = {
  id:'17', date:day + 'T12:44Z', status:{type:{state:'in', name:'STATUS_FIRST_HALF'}, displayClock:"45'+2'"},
  competitions:[{
    timeValid:true, altGameNote:'Example Cup, Round 3', competitors:[
      {homeAway:'away', score:'1', team:{displayName:match.away}},
      {homeAway:'home', score:'0', team:{displayName:match.home}},
    ],
    geoBroadcasts:[{region:'us', media:{shortName:'Peacock'}}, {region:'us', media:{shortName:'Peacock'}},
      {media:{shortName:'Unknown market'}}],
  }],
};
const worldItem = {
  sport_id:1, id:700, starts_at:day + 'T12:44:00+00:00', time_precision:'exact', schedule_status:'scheduled',
  competition:{name:match.league}, home_team:{name:match.home}, away_team:{name:match.away},
  broadcasts:[{market:'IE', broadcast_kind:'live', evidence_level:'observed',
    channel:{name:'Virgin Media Two'}, availability:'listed'}],
};

test('browse by market, channel, competition or club without crossing broadcast territories', () => {
  const show = opts => filteredGuide([match], {...blank, ...opts}, time);
  assert.deepEqual(show({market:'IE'}).tv[0].matching, [{code:'IE', name:'Virgin Media Two'}]);
  assert.equal(show({query:'KOLN utd ROI virgin'}).tv.length, 1);
  assert.equal(show({query:'PeacockTV'}).tv[0].matching[0].code, 'US');
  assert.equal(show({query:'USA Peacock TV'}).tv[0].matching[0].code, 'US');
  assert.equal(show({market:'GB', query:'peacock'}).tv.length, 0);
  assert.equal(show({channel:'Channel Two', league:'Example Cup'}).tv[0].matching[0].name, 'Channel Two');
  assert.equal(show({channel:'Peacock', market:'IE'}).all.length, 0);
  assert.equal(show({league:'Another Cup'}).all.length, 0);
  assert.equal(show({market:'ES'}).live.length, 0);
  assert.deepEqual(show({market:'ES'}).all[0].channels, []);
  assert.equal(show({query:'virgin peacock'}).tv.length, 0);
});

test('the local calendar spans both UTC days at midnight, DST and half-hour boundaries', () => {
  const london = guideClock('Europe/London'), la = guideClock('America/Los_Angeles');
  assert.deepEqual(london.requestedDays(day), [day]);
  assert.deepEqual(la.requestedDays(day), [day, '2026-12-20']);
  assert.deepEqual(guideClock('Asia/Kolkata').requestedDays(day), ['2026-12-18', day]);
  assert.deepEqual(london.requestedDays('2026-03-29'), ['2026-03-29']);
  assert.deepEqual(london.requestedDays('2026-10-25'), ['2026-10-24', '2026-10-25']);
  assert.equal(london.day(Date.parse(day + 'T01:00Z')), day);
  assert.equal(la.day(Date.parse(day + 'T01:00Z')), '2026-12-18');
  assert.equal(la.time(time), '04:45');
  assert.equal(guideClock('Asia/Kathmandu').time(time), '18:30');
  assert.equal(london.shift('2027-01-01', -1), '2026-12-31');
  assert.equal(guideClock('Pacific/Kiritimati').day(time), '2026-12-20');
});

test('kick-off alone never establishes live play and an old score cannot stay live', () => {
  const older = {...match, id:'older', state:'finished', at:time - 5 * 3600_000};
  const next = {...match, state:'scheduled', id:'next', at:time + 3600_000};
  const past = {...match, state:'scheduled', id:'past', at:time - 3600_000};
  const list = filteredGuide([older, next, past, match], blank, time);
  assert.deepEqual(list.tv.map(game => game.row.id), ['game-17', 'next', 'past', 'older']);
  assert.deepEqual(list.live.map(game => game.row.id), ['game-17']);
  assert.equal(currentFixture(match, time + 181_000).state, 'unknown');
  assert.equal(currentFixture(match, time + 181_000).score, undefined);
  assert.deepEqual(currentFixture(older, time + DAY).score, [0, 1]);
  assert.equal(fixtureRow(next, day, time).score, undefined);
  assert.equal(fixtureRow({...match, score:[4, -1]}, day, time).score, undefined);
  assert.deepEqual(fixtureRow({...match, state:'postponed'}, day, time).tv, {});
});

test('the ESPN projection preserves home and away, nil, competition, explicit markets and no media', () => {
  const game = structuredClone(fakeEvent);
  game.highlights = [{link:'https://example.invalid/video'}];
  const [row] = scoreboardRows({events:[game]}, time).fixtures;
  assert.equal(row.home, match.home);
  assert.equal(row.away, match.away);
  assert.deepEqual(row.score, [0, 1]);
  assert.deepEqual(row.tv, {US:['Peacock']});
  assert.equal(row.league, 'Example Cup');
  assert.equal(row.minute, '45+2');
  assert.equal(fixtureRow({...row, minute:'Not a clock'}, day, time).minute, undefined);
  assert(!JSON.stringify(row).includes('https:'));
  game.status.type = {state:'pre', name:'STATUS_SCHEDULED'};
  assert.equal(scoreboardRows({events:[game]}, time).fixtures[0].score, undefined);
  game.status.type = {state:'in', name:'STATUS_HALFTIME'};
  assert.equal(scoreboardRows({events:[game]}, time).fixtures[0].state, 'break');
  game.status.type = {state:'post', completed:true, name:'STATUS_CANCELED'};
  assert.equal(scoreboardRows({events:[game]}, time).fixtures[0].state, 'cancelled');
  game.competitions[0].timeValid = false;
  assert.equal(scoreboardRows({events:[game]}, time).fixtures.length, 0);
});

test('the regional guide only shows observed or editorial live listings with exact time and market', () => {
  const parse = item => broadcastRows({items:[item]}, 'IE', day, time).fixtures;
  assert.deepEqual(parse(worldItem)[0].tv, {IE:['Virgin Media Two']});
  for (const change of [{market:'GB'}, {broadcast_kind:'replay'}, {broadcast_kind:'highlights'},
    {availability:'varies_by_region'}, {evidence_level:'inferred'}, {channel:null}]) {
    assert.deepEqual(parse({...worldItem, broadcasts:[{...worldItem.broadcasts[0], ...change}]}), []);
  }
  for (const change of [{sport_id:2}, {time_precision:'date_only'}, {schedule_under_review:true},
    {schedule_status:'postponed'}, {starts_at:'2026-12-19T17:00:00'}]) {
    assert.deepEqual(parse({...worldItem, ...change}), []);
  }
  assert.equal(broadcastRows({items:[], next_cursor:'next'}, 'IE', day, time).partial, true);
});

test('strict fixture joins never attach a channel to the reverse tie or a changed kick-off', () => {
  const other = {...match, id:'b', tv:{DE:['Example']}, state:'scheduled', score:undefined};
  const merged = mergeFixtures([match, other], []);
  assert.equal(merged.length, 1);
  assert.deepEqual(merged[0].score, [0, 1]);
  assert.deepEqual(merged[0].tv.DE, ['Example']);
  assert.equal(mergeFixtures([match, {...other, league:'Youth Cup'}], []).length, 2);
  assert.equal(mergeFixtures([match, {...other, home:match.away, away:match.home}], []).length, 2);
  assert.equal(mergeFixtures([match], [{...other, id:match.id, at:match.at + DAY}])[0].tv.DE, undefined);
  const reversed = {...other, id:match.id, home:match.away, away:match.home};
  assert.deepEqual(mergeFixtures([match], [reversed]), [match]);
  assert.deepEqual(mergeFixtures([match], [{...other, id:match.id, league:'Youth Cup'}]), [match]);
  assert.deepEqual(mergeFixtures([{...match, tv:{}, state:'cancelled'}], [other])[0].tv, {});
});

test('the checked selection is date-bound and City v Hull separates Ireland, the US and the UK', async () => {
  const guide = makeFootballGuide({now:clock, fetchImpl:() => assert.fail('unexpected provider')});
  const edition = readGuide(await guide(day), day, time);
  assert.equal(edition.selection, true);
  const city = edition.fixtures.find(f => f.home === 'Manchester City');
  assert(city.tv.IE.includes('Premier Sports 1'));
  assert(city.tv.US.includes('Peacock'));
  assert.equal(city.tv.GB, undefined);
  assert(edition.fixtures.some(f => f.league.includes('Women')));
  assert(edition.fixtures.some(f => f.league.includes('U18')));
  assert(!edition.fixtures.some(f => f.score || f.state === 'live'));
  const sunday = await guide('2026-12-20');
  assert.equal(sunday.fixtures.find(f => f.home === 'Nottingham Forest').tv.IE[0], 'Sky Sports Main Event');
  assert.equal(sunday.fixtures.find(f => f.home === 'Sunderland').tv.GB[0], 'Sky Sports+');
  assert.deepEqual(editorialGames('2027-12-19'), []);
  assert.deepEqual(editorialGames('2026-12-24'), []);
});

test('the five-day edition is valid, searchable and keeps every listing in its own market', async () => {
  const guide = makeFootballGuide({now:clock});
  const rows = [];
  for (const d of [19, 20, 21, 22, 23]) {
    const date = '2026-12-' + d;
    const data = readGuide(await guide(date), date, time);
    assert.equal(data.fixtures.length, editorialGames(date).length);
    rows.push(...data.fixtures);
  }
  assert.equal(new Set(rows.map(r => r.id)).size, 51);
  const find = (query, market) => filteredGuide(rows, {...blank, query, market}, time).tv;
  assert.equal(find('koln women', 'GB')[0].matching[0].name, 'DAZN');
  assert.equal(find('reading u18', 'GB')[0].matching[0].name, 'AFCBTV');
  assert.equal(find('man utd wsl spurs', 'GB')[0].matching[0].name, 'BBC iPlayer');
  assert.equal(find('man utd wsl spurs', 'IE')[0].matching[0].name, 'Sky Sports Mix');
  assert.equal(find('Inter Lazio Super Cup', 'IT')[0].matching[0].name, 'Canale 5');
  assert.equal(find('Ayr United', 'IE')[0].matching[0].name, 'SPFL Player');
  assert.equal(find('Ayr United', 'US').length, 0);
});

test('a shared read fetches each scoreboard date once and each TV country on its own slower clock', async () => {
  let now = time;
  const calls = [];
  const guide = makeFootballGuide({now:() => now, scoreboard:true, worldKey:'example', edition:() => [],
    fetchImpl:async (url, init) => {
      calls.push(url);
      assert.equal(init.credentials, 'omit');
      assert.equal(init.redirect, 'error');
      if (url.hostname === 'worldsportsapi.com') {
        assert.equal(init.headers['x-api-key'], 'example');
        assert.equal(url.searchParams.get('sport_ids'), '1');
        assert.equal(url.searchParams.get('start_date'), day);
        assert(!url.href.includes('example'));
        return json({items:[worldItem]});
      }
      assert.equal(url.hostname, 'site.api.espn.com');
      assert.equal(init.headers['x-api-key'], undefined);
      return json({events:url.searchParams.get('dates') === '20261218' ? [fakeEvent] : []});
    }});
  const first = await Promise.all(Array.from({length:10}, () => guide(day)));
  assert.equal(calls.length, 4);
  assert.deepEqual(first[0].fixtures[0].tv, {US:['Peacock'], IE:['Virgin Media Two']});
  assert(!JSON.stringify(first).includes('example'));
  now += 61_000;
  await guide(day);
  assert.equal(calls.filter(url => url.hostname === 'worldsportsapi.com').length, 2);
  assert.equal(calls.filter(url => url.hostname === 'site.api.espn.com').length, 3);
});

test('a hosted feed overrides built-in sources and projects plain text only', async () => {
  let calls = 0;
  const guide = makeFootballGuide({now:clock, feed:'https://listings.example/sport', scoreboard:true,
    worldKey:'private-code', fetchImpl:async (url, init) => {
      calls++;
      assert.equal(url.href, 'https://listings.example/sport?date=' + day);
      assert.deepEqual(init.headers, {});
      return json(mockDay([{...match, stream:'private', image:'photo', tv:{
        IE:['Virgin Media Two', '<bad>', 'Virgin Media Two'], GB:['https://not-a-channel'], invalid:['bad'],
      }}]));
    }});
  const data = await guide(day);
  assert.equal(calls, 1);
  assert.equal(data.fixtures.length, 1);
  assert.deepEqual(data.fixtures[0].tv, {IE:['Virgin Media Two']});
  assert(!JSON.stringify(data).includes('private'));
  assert(!JSON.stringify(data).includes('image'));
  assert.throws(() => readGuide(mockDay([match, match]), day, time));
  assert.throws(() => readGuide(mockDay([{...match, home:'<b>Bad</b>'}]), day, time));
  assert.throws(() => readGuide({...mockDay(), asOf:time - 2 * DAY}, day, time));
  assert.throws(() => readGuide({...mockDay(), date:'2026-12-18'}, day, time));
  assert.throws(() => readGuide({...mockDay(), version:2}, day, time));
  await assert.rejects(readGuideJson(new Response('0123456789'), 9), /too large/);
});

test('an upstream error retains verified fixtures, never leaks provider diagnostics and backs off', async () => {
  let calls = 0;
  const guide = makeFootballGuide({now:clock, worldKey:'private', fetchImpl:async () => {
    calls++;
    throw Error('secret');
  }});
  const partial = await guide(day);
  assert(partial.partial && partial.fixtures.length);
  assert(!JSON.stringify(partial).includes('secret'));
  await guide(day);
  assert.equal(calls, 2);
  const broken = await footballReply(guide, 'date=2026-12-24', {}, time);
  assert.equal(broken.status, 503);
  assert(!broken.body.toString().includes('secret'));
  assert.equal(broken.headers['Cache-Control'], 'no-store');
});

test('only a single valid date close to today can trigger a feed read', async () => {
  const fail = () => assert.fail('unexpected call');
  for (const query of ['date=2026-12-19&market=IE', 'date=2026-12-19&date=2026-12-19', 'date=2026-13-01',
    'date=2026-12-31', 'date=2026-12-10', 'url=https://example.invalid', '', 'date=2026-12-19%00']) {
    assert.equal((await footballReply(fail, query, {}, time)).status, 400);
  }
  assert.equal(validDay('2026-02-30', Date.parse('2026-02-28')), false);
});

test('the local route compresses listings, supports revalidation and returns no room information', async () => {
  const date = utcDay(Date.now());
  const fixtures = Array.from({length:100}, (_, i) => ({...match, id:String(i), at:Date.parse(date) + i * 60_000}));
  const server = createControlServer({testMode:true, iceServers:[], footballGuide:async () => ({
    ...mockDay(fixtures), asOf:Date.now(), date,
  })});
  try {
    await new Promise(resolve => server.server.listen(0, '127.0.0.1', resolve));
    const url = 'http://127.0.0.1:' + server.server.address().port + FOOTBALL_PATH + '?date=' + date;
    const response = await fetch(url);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-encoding'), 'gzip');
    assert.equal((await response.json()).fixtures.length, 100);
    assert.equal((await fetch(url + '&room=private')).status, 400);
  } finally { await server.close(); }
});

test('the hosted coordinator serves the same compressed text and respects its frontend allow-list', async () => {
  const origin = 'https://front.example';
  const adapter = makeAdapter({store:{}, post:() => {}, disconnect:() => {}, now:clock,
    secret:'s'.repeat(43), signalUrl:'wss://example.test', additionalFrontendOrigins:[origin],
    footballGuide:makeFootballGuide({now:clock})});
  const request = headers => adapter({rawPath:FOOTBALL_PATH, rawQueryString:'date=' + day, headers:{origin, ...headers},
    requestContext:{domainName:'example.test', http:{method:'GET'}}});
  const compressed = await request({'accept-encoding':'gzip'});
  assert.equal(compressed.statusCode, 200);
  assert.equal(compressed.headers['Access-Control-Allow-Origin'], origin);
  assert.equal(compressed.isBase64Encoded, true);
  const bytes = Buffer.from(compressed.body, 'base64');
  const text = gunzipSync(bytes).toString();
  assert(bytes.length < text.length);
  assert.equal(JSON.parse(text).fixtures.length, editorialGames(day).length);
  const ordinary = await request({'accept-encoding':'gzip;q=0'});
  assert.equal(ordinary.isBase64Encoded, false);
  assert.equal(ordinary.body, text);
  const unchanged = await request({'if-none-match':ordinary.headers.ETag});
  assert.equal(unchanged.statusCode, 304);
  assert.equal(unchanged.body, '');
  assert.equal((await request({origin:'https://other.example'})).statusCode, 403);
});

test('live provider options ship disabled and the optional key stays server-side', async () => {
  const stack = JSON.parse(await readFile('infra/aws-control-template.json', 'utf8'));
  assert.equal(stack.Parameters.FootballWorldKey.NoEcho, true);
  assert.equal(stack.Parameters.FootballWorldKey.Default, '');
  assert.equal(stack.Parameters.FootballScoreboard.Default, '0');
  assert.equal(stack.Parameters.FootballFeed.Default, '');
  assert.equal(stack.Resources.Function.Properties.Environment.Variables.PILOT_FOOTBALL_WORLD_KEY.Ref,
    'FootballWorldKey');
});

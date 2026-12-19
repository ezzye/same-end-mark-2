import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {DAY, FOOTBALL_FEEDBACK_PATH, fixtureRow, readGuide, utcDay} from '../football-fixture.mjs';
import {localPageStore} from '../infra/local-page-store.mjs';
import {makeAdapter} from '../infra/aws-control.mjs';
import {calendarSources, kickOff, footballText, parseSeason, openFixtures} from '../infra/football-open.mjs';
import {directoryFor} from '../infra/football-directory.mjs';
import {configuredFootball, footballReply, mergeFixtures} from '../infra/football-guide.mjs';
import {selectionWindow,reconcileOpen} from '../infra/football-selection.mjs';
import {dayKey,QUEUE} from '../infra/football-published.mjs';
import {addResearch,runTicket} from '../infra/football-collection.mjs';
import {newsrooms,selectReports,extractFixtures,deepseekDesk,reserveResearch,MONTHLY_MICRO_USD,choosePicks,researchRound}
  from '../infra/football-research.mjs';
import {footballInbox} from '../infra/football-feedback.mjs';

const at = Date.parse('2026-12-19T09:00:00Z'), day = utcDay(at);
const now = () => at, memory = () => localPageStore(null,'unused');
const response = (data,headers) => new Response(JSON.stringify(data),{headers});
const code = await build({entryPoints:['src/football-guide-model.ts'],bundle:true,format:'esm',write:false});
const {leadsFor, filteredGuide,availableMarkets} = await import('data:text/javascript;base64,' +
  Buffer.from(code.outputFiles[0].contents).toString('base64'));
const row = {id:'g1',at:at+DAY,home:'Athletic',away:'Rovers',league:'Premier League',state:'scheduled',
  tv:{US:['Example Sports']}, sources:['Public report']};
const pl = calendarSources(at)[0];
const item = {matchID:33,team1:{teamName:'West United FC',teamIconUrl:'not-used'},team2:{teamName:'Harbourside FC'},
  leagueSeason:2026,leagueShortcut:'pl',matchIsFinished:true, matchDateTimeUTC:'2026-12-18T17:30:00Z',
  group:{groupOrderID:16},lastUpdateDateTime:'2026-12-18T19:40:00',matchResults:[
    {resultTypeID:1,pointsTeam1:0,pointsTeam2:1},{resultTypeID:2,pointsTeam1:2,pointsTeam2:1}]};

test('worldwide guide separates local leads, match reports, and confirmed live play', () => {
  const search = overrides => filteredGuide([row],{market:'IN',channel:'',league:'',query:'',leads:true,...overrides},at);
  assert(availableMarkets([row],'',true).length > 150);
  assert.equal(search({}).tv[0].possible[0].code,'IN');
  assert.deepEqual(search({}).tv[0].matching,[]);
  assert.equal(search({leads:false}).tv.length,0);
  assert.equal(search({market:'US',query:'Peacock'}).tv.length,0,'explicit listing takes precedence');
  assert.equal(search({market:'US'}).tv[0].matching[0].name,'Example Sports');
  assert.equal(search({market:'KE'}).live.length,0);
  assert.equal(search({market:'BR',query:'ESPN'}).tv.length,1);
  assert.equal(search({market:'AU',query:'Stan'}).tv.length,1);
  assert.equal(search({market:'JP',query:'U-Next'}).tv.length,1);
  assert.equal(search({market:'IN',query:'Peacock'}).all.length,0);
  assert.equal(leadsFor({...row,state:'postponed'},'FR').length,0);
  assert.equal(leadsFor({...row,at:Date.parse(day + 'T15:00Z')},'GB').length,0);
  assert.equal(leadsFor({...row,at:Date.parse(day + 'T17:30Z')},'GB')[0].name,'Sky Sports');
  assert.equal(leadsFor({...row,tips:{IN:['Other Sports']}},'IN')[0].specific,true);
  assert.equal(directoryFor('__proto__',at),undefined);
  assert.equal(directoryFor('Premier League',Date.parse('2028-07-01')),undefined);
  assert(directoryFor('UEFA Champions League',at).markets.IE.includes('Virgin Media'));
  assert.deepEqual(search({}).picks,[]);
});

test('wall-clock conversion handles non-integer offsets, DST, invalid dates and unknown times', () => {
  assert.equal(kickOff('2026-12-20','17:00','Asia/Kolkata'), Date.parse('2026-12-20T11:30Z'));
  assert.equal(kickOff(day,'15:00','Australia/Sydney'), Date.parse(day+'T04:00Z'));
  assert.equal(kickOff('2026-10-25','01:30','Europe/London'),undefined);
  assert.equal(kickOff('2026-03-29','01:30','Europe/London'),undefined);
  assert.equal(kickOff('2026-02-29','12:00','Europe/London'),undefined);
  assert.equal(kickOff(day,'25:00','Europe/London'),undefined);
  const source = calendarSources(at).find(x => x.league === 'La Liga');
  const payload = {matches:[{date:day,team1:'FC Barcelona',team2:'Real Sociedad de Fútbol'},
    {date:day,team1:'Sevilla FC',team2:'Real Racing Club de Santander'},
    {date:day,team1:'North',team2:'West'}]};
  const {rows} = parseSeason(payload,source,at);
  assert.equal(rows[0].dateOnly,true);
  assert.equal(rows[0].at,Date.parse(day)+DAY/2);
  assert.equal(fixtureRow({...rows[0],at:at+60000},day,at),undefined);
  assert.deepEqual(reconcileOpen(rows,selectionWindow(at)).map(r=>r.home),['North']);
  const future = footballText('Sat Dec 19\n  15:00   Dundee v Celtic\n          North v South\n\nFri Jan 1 2027\n          West v East',2026);
  assert.equal(future[1].time,'15:00');
  assert.equal(future[2].date,'2027-01-01');
  assert.equal(future[2].time,undefined);
});

test('the market and broadcast slot narrow tentative services, never creating a confirmed channel', () => {
  const names = (league,code,time) => leadsFor({...row,league,at:Date.parse(time)},code).map(x=>x.name);
  assert.deepEqual(names('Bundesliga','GB','2026-12-19T14:30Z'),[]);
  assert.deepEqual(names('Bundesliga','IE','2026-12-19T17:30Z'),['Sky Sports']);
  assert.deepEqual(names('Bundesliga','GB','2026-12-20T18:30Z'),['Amazon Prime Video (pay-per-view)']);
  assert.deepEqual(names('Bundesliga','DE','2026-12-20T18:30Z'),['DAZN']);
  assert.deepEqual(names('La Liga','GB','2026-12-19T15:15Z'),[]);
  assert.deepEqual(names('La Liga','IE','2026-12-19T20:00Z'),['Disney+']);
  assert.deepEqual(names('UEFA Europa League','IE','2026-12-17T20:00Z'),['Premier Sports']);
  assert(availableMarkets([],'IN',true).includes('IN'));
  const dated = mergeFixtures([],selectionWindow(at));
  const spanish = dated.filter(m=>m.league === 'La Liga');
  assert.equal(spanish.length,10);
  assert(spanish.every(m=>m.tv.ES?.length && m.tv.US.includes('ESPN+')));
  assert(!spanish.find(m=>m.home==='Valencia').tv.GB);
  assert.equal(dated.filter(m=>m.league === 'Primeira Liga' && m.tv.PT).length,9);
  assert.equal(dated.filter(m=>m.league === 'Süper Lig' && m.tv.TR).length,9);
  assert.equal(dated.find(m=>m.home === 'Odisha FC').at,Date.parse('2026-12-20T14:00Z'));
  assert.deepEqual(dated.find(m=>m.home === 'Manchester City' && m.away === 'Hull City').tv.AU,['Stan Sport']);
});

test('a failed first Premier League read falls back to one independent calendar and backs off',async () => {
  const store = memory(), urls = [];
  const read = () => openFixtures({store,now:at,sources:[pl],stagger:0,fetchImpl:async url => {
    urls.push(url);
    if (url.includes('openligadb')) throw Error('offline');
    return response({matches:[{date:day,time:'15:00',team1:'Fulham FC',team2:'Wolverhampton Wanderers FC'}]});
  }});
  const data = await read();
  assert.equal(data.total,2);
  assert.equal(data.failed.length,1);
  assert.equal(data.fixtures.length,1);
  assert.equal(data.fixtures[0].home,'Fulham');
  assert.match(urls[1],/2026-27\/en\.1\.json$/);
  assert.equal((await read()).fixtures.length,1);
  assert.equal(urls.length,2);
});

test('score use requires explicit final status and the exact pairing and kick-off', () => {
  const {rows} = parseSeason([item,{...item,matchID:34,matchIsFinished:false},
    {...item,matchID:35,leagueShortcut:'unexpected'}],pl,at);
  assert.equal(rows.length,2);
  assert.deepEqual(rows[0].score,[2,1]);
  assert.equal(rows[1].score,undefined);
  assert(!JSON.stringify(rows).includes('not-used'));
  const other = {...rows[0],at:rows[0].at+60000};
  assert.deepEqual(reconcileOpen(rows,[other]),[]);
  assert.equal(reconcileOpen(rows,[{...other,home:other.away,away:other.home}]).length,2);
});

test('source cache uses the round change check and failure cooldown instead of repeat full downloads',async () => {
  const store = memory(), calls = [];
  const get = time => openFixtures({store,now:time,sources:[pl],stagger:0,fetchImpl:async (url,options) => {
    calls.push(url);
    assert.equal(options.redirect,'error');
    assert.match(options.headers['user-agent'],/sameend\.com/);
    if(calls.length === 1) return response([item]);
    if(calls.length === 2) return response(item.lastUpdateDateTime);
    return new Response(null,{status:429});
  }});
  assert.equal((await get(at)).fixtures.length,1);
  await get(at+60_000);
  assert.equal(calls.length,1);
  await get(at+DAY/4);
  assert.match(calls[1],/getlastchangedate\/pl\/2026\/16/);
  const down = await get(at+DAY/2);
  assert.equal(down.failed.length,1);
  assert.equal(down.fixtures[0].home,'West United');
  await get(at+DAY/2+60000);
  assert.equal(calls.length,3);
});

const topic = newsrooms[0];
const passage = 'Sunday 20 December 2026: Harbour City v Hill Rovers, 7pm AEDT live on Example Sports.';
const proposal = {article:0,home:'Harbour City',away:'Hill Rovers',date:'2026-12-20',time:'7pm',
  zone:'AEDT',channel:'Example Sports',market:'AU',passage};
test('DeepSeek rows require dated literal evidence and never become confirmed stations or scores', () => {
  const extract = change => extractFixtures({games:[{...proposal,...change}]},[passage],topic,at);
  const [result] = extract({score:[7,1],state:'finished',source:'invented'});
  assert.equal(result.at,Date.parse('2026-12-20T08:00Z'));
  assert.deepEqual(result.tips,{AU:['Example Sports']});
  assert.deepEqual(result.tv,{});
  assert.equal(result.state,'scheduled');
  assert.equal(result.score,undefined);
  for (const bad of [{article:2},{passage:'A plausible invention'},{date:'2026-12-21'},{time:'2pm'},{zone:''},
    {home:'<bad>'},{away:'Other City'},{zone:'ET'},{home:'Hill Rovers',away:'Harbour City'}]) assert.deepEqual(extract(bad),[]);
  assert.equal(extract({channel:'Invented Stream'})[0].tips,undefined);
  assert.equal(extract({market:'GB'})[0].tips,undefined);
  const twoMatches = passage.replace(' v ', ' v Town and East v ');
  assert.deepEqual(extractFixtures({games:[{...proposal,passage:twoMatches}]},[twoMatches],topic,at),[]);
  const youth = passage + ' Under 18 match.';
  assert.deepEqual(extractFixtures({games:[{...proposal,passage:youth}]},[youth],topic,at),[]);
  const local = passage.replace('Sunday 20 December 2026','20 de diciembre de 2026');
  assert.equal(extractFixtures({games:[{...proposal,passage:local}]},[local],topic,at).length,1);
  const safe = selectReports({results:['https://aleagues.com.au.evil.test/test','https://evil.test',
    'http://aleagues.com.au/page','https://aleagues.com.au/news/preview'].map(url => ({url,content:passage}))},topic,at);
  assert.deepEqual(safe,[passage]);
  const existing = {...result,id:'trusted',at:result.at+3600_000,tips:undefined};
  const merged = addResearch([existing],{fixtures:[result],picks:['trusted']});
  assert.equal(merged.length,1);
  assert.equal(merged[0].at,existing.at);
  assert.equal(merged[0].pick,true);
  assert(!merged[0].tips);
});

test('prepaid balance and conditional monthly reservations fail closed even across concurrent workers',async () => {
  const store = memory();
  const granted = await Promise.all(Array.from({length:12},() => reserveResearch(store,at,MONTHLY_MICRO_USD)));
  assert.equal(granted.filter(Boolean).length,1);
  assert.equal(await reserveResearch(store,at,1),false);
  assert.equal(await reserveResearch(store,at,1,MONTHLY_MICRO_USD+1),false);
  assert.equal(await reserveResearch(store,Date.parse('2027-01-01'),1),true);
  const calls = [];
  const desk = deepseekDesk({store,apiKey:'unused',clock:now,fetchImpl:async url => {
    calls.push(url);
    return response({is_available:false});
  }});
  assert.equal(await desk.ready(),false);
  await assert.rejects(desk.ask([{role:'system',content:'test'},{role:'user',content:'[]'}],75));
  await assert.rejects(desk.search('test'));
  assert.deepEqual(calls,['https://api.deepseek.com/user/balance']);
});

test('actual research request format, strict IDs, allowance debits and unchanged article bypass',async () => {
  const store = memory(), calls = [];
  const desk = deepseekDesk({store,apiKey:'example',clock:now,fetchImpl:async (url,init) => {
    assert.equal(init.redirect,'error');
    calls.push(url);
    if (url.endsWith('/balance')) return response({is_available:true,balance_infos:[{currency:'USD',total_balance:'1'}]});
    const body = JSON.parse(init.body);
    if (url.endsWith('/search')) {
      assert.equal(body.need_content,true);
      return response({results:[{url:'https://aleagues.com.au/preview',snippet:passage}]});
    }
    assert.equal(body.model,'deepseek-flash');
    assert.equal(body.thinking.type,'disabled');
    assert.equal(body.stream,false);
    assert.equal(body.response_format.type,'json_object');
    const data = body.max_tokens === 170 ? {picks:[0,0,5,-1,'0']} : {games:[proposal]};
    return response({choices:[{finish_reason:'stop',message:{content:JSON.stringify(data)}}]});
  }});
  const run = stamp => researchRound({store,desk,now:stamp,rows:[row],topics:[topic]});
  const result = await run(at);
  assert.deepEqual(result.picks,[row.id]);
  assert.equal(result.fixtures.length,1);
  assert.equal(calls.length,4);
  await run(at+60_000);
  assert.equal(calls.length,4);
  await run(at+DAY/2);
  assert.equal(calls.length,7);
  assert.equal(store.get('FOOTBALL#spend#2026-12').data.calls,5);
  const shortlist = await choosePicks(Array.from({length:6},(_,i)=>({...row,id:'g'+i})),
    {ask:async()=>({picks:[0,1,2,3,4,5]})},at);
  assert.equal(shortlist.length,3);
});

test('one first visit ticket serves every UTC day and survives duplicate deliveries, small gzip body', async () => {
  const store = memory(), tickets = [];
  let clock = at;
  const make = () => configuredFootball({},()=>clock,{store,dispatch:async t=>tickets.push(t),hasFeedback:true});
  const read = make();
  const results = await Promise.all([read(day),read(day),make()('2026-12-20'),make()('2026-12-22')]);
  assert.equal(tickets.length,1);
  assert(results[0].updating);
  assert.match(results[0].notice,/best guess.*unofficial/);
  assert.equal(results[0].feedback,true);
  const load = async () => ({fixtures:[row],failed:[],total:1});
  const run = ticket => runTicket({ticket,store,now:()=>clock,load});
  assert.equal((await run('invalid')).started,false);
  assert.equal((await Promise.all([run(tickets[0]),run(tickets[0])])).filter(x=>x.started).length,1);
  assert.equal(store.get(QUEUE).data.running,false);
  assert(store.get(dayKey(day)).data.fixtures.length > 20);
  clock += 21_000;
  const dayData = await read(day);
  assert(!dayData.updating);
  assert(dayData.leads['Premier League'].markets.NG);
  const res = await footballReply(read,'date='+day,{'accept-encoding':'gzip'},clock);
  assert(res.body.length < 15000);
  const data = readGuide(JSON.parse(gunzipSync(res.body)),day,clock);
  assert(data.unofficial && data.collected === at);
  assert.equal(data.fixtures.filter(m=>m.home === 'Manchester City').length,1);
  await make()(day);
  assert.equal(tickets.length,1);
  clock += DAY/4;
  await make()(day);
  assert.equal(tickets.length,2);
  assert.equal((await run(tickets[0])).started,false);
  assert.equal(mergeFixtures([],selectionWindow(at)).filter(m=>m.id==='espn-401892118').length,1);
});

const ownerKey = 'o'.repeat(48);
const tip = {date:day,kind:'channel',match:'Town v City',country:'Ireland',note:'Check Example Sports instead.'};
test('private football inbox is duplicate-safe, bounded, expires and never stores addresses or unknown fields',async () => {
  let time = at;
  const notes = memory();
  const tips = footballInbox({ownerKey,notes,now:()=>time});
  const send = change => tips.receive({...tip,...change},'192.0.2.6','application/json');
  assert.equal((await send({roomId:'irrelevant'})).status,400);
  assert.equal((await send({note:'https://example.test'})).status,400);
  assert.equal((await send({note:'user@example.test'})).status,400);
  assert.equal((await send({date:'2026-12-01'})).status,400);
  assert.equal((await send({})).status,202);
  assert.equal((await send({})).status,202);
  assert.equal((await tips.read()).length,1);
  for (let i=0;i<4;i++) assert.equal((await send({note:'Change '+i})).status,202);
  assert.equal((await send({note:'too many'})).status,429);
  assert(!JSON.stringify(notes.get('FOOTBALL-TIPS')).includes('192.0.2.'));
  time += 14*DAY;
  assert.deepEqual(await tips.read(),[]);
});

test('hosted feedback needs a trusted origin, JSON and an owner. Only the owner can read or dismiss',async () => {
  const store = memory(), alerts = [], origin = 'https://app.example';
  const adapter = makeAdapter({store,now,ownerKey,post:()=>{},disconnect:()=>{},secret:'x'.repeat(48),signalUrl:'wss://example.test',
    additionalFrontendOrigins:[origin],reportAlert:async detail=>alerts.push(detail)});
  const call = async (body, headers={}, path=FOOTBALL_FEEDBACK_PATH, method='POST') => adapter({rawPath:path,
    headers:{origin,'content-type':'application/json',...headers},body:JSON.stringify(body),
    requestContext:{domainName:'control.test',http:{method,sourceIp:'192.0.2.6'}}});
  assert.equal((await call(tip,{origin:'https://elsewhere.example'})).statusCode,403);
  assert.equal((await call(tip,{'content-type':'text/plain'})).statusCode,415);
  assert.equal((await call(tip,{'access-control-request-method':'POST','access-control-request-headers':'content-type'},
    FOOTBALL_FEEDBACK_PATH,'OPTIONS')).statusCode,204);
  const result = await call(tip);
  assert.equal(result.statusCode,202);
  assert.deepEqual(JSON.parse(result.body),{sent:true});
  assert(!JSON.stringify(await call({}, {}, FOOTBALL_FEEDBACK_PATH,'GET')).includes(tip.note));
  const owner = async extra => JSON.parse((await call({action:'owner-reports',ownerKey,...extra},{},'/api/directory')).body);
  assert(!JSON.stringify(await owner({ownerKey:'wrong'})).includes(tip.note));
  const state = await owner({});
  assert.equal(state.football[0].note,tip.note);
  assert.deepEqual(state.reports,[]);
  assert.deepEqual(alerts,[]);
  assert.equal((await owner({action:'owner-football-dismiss',id:state.football[0].id})).football,undefined);
});

test('private worker can only access its calendar prefix. No HTTP endpoint or credential on the public function',async () => {
  const t = JSON.parse(await readFile('infra/aws-control-template.json','utf8'));
  const resources = t.Resources;
  const role = resources.FootballCollectorRole.Properties.Policies[0].PolicyDocument.Statement[0];
  assert.deepEqual(role.Condition['ForAllValues:StringLike']['dynamodb:LeadingKeys'],['FOOTBALL#*']);
  assert(!JSON.stringify(resources.Function.Properties.Environment).includes('DeepseekKey'));
  assert.equal(t.Parameters.FootballCollection.Default,'off');
  for (const resource of Object.values(resources).filter(r=>r.Type==='AWS::Lambda::Url')) {
    assert(!JSON.stringify(resource).includes('FootballCollector'));
  }
});

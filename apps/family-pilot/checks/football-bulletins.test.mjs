import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
import {DAY, utcDay} from '../football-fixture.mjs';
import {addResearch,collectCalendar} from '../infra/football-collection.mjs';
import {localPageStore} from '../infra/local-page-store.mjs';
import {directoryFor,marketReference} from '../infra/football-directory.mjs';
import {withClubBroadcast} from '../infra/football-club-reports.mjs';
import {usBroadcastTips} from '../infra/football-us-reports.mjs';
import {researchRound} from '../infra/football-research.mjs';
import {worldReader} from '../infra/football-published.mjs';

const bundled = await build({entryPoints:['src/football-guide-model.ts'],bundle:true,format:'esm',write:false});
const {filteredGuide,leadsFor} = await import('data:text/javascript;base64,' +
  Buffer.from(bundled.outputFiles[0].contents).toString('base64'));
const now = Date.parse('2026-12-25T14:00Z');
const game = {id:'m1',at:Date.parse('2026-12-26T17:30Z'),home:'Hull City',away:'Liverpool',
  tv:{},league:'Premier League',sources:['OpenLigaDB'],state:'scheduled'};
const ireland = {...game,id:'m2',home:'Tottenham Hotspur',away:'AFC Bournemouth',at:Date.parse('2026-12-26T15:00Z')};
const memory = () => localPageStore(null,'private');
const hit = {url:'https://www.nbcsports.com/pressbox/press-releases/test',date:'2026-12-24T12:00Z'};
const header = 'Premier League listings (all times ET)\nDate | Time (ET) | Match | Platform\n';
const line = 'Sat., Dec. 26 | 12:30 p.m. | Hull v. Liverpool | Peacock, NBCSN^';
const source = (text = line,extra = {}) => ({...hit,content:header+text,...extra});
const read = (reports,rows=[game]) => usBroadcastTips({results:reports},rows,now);

test('club notices annotate a dated, ordered calendar pairing in its named market only', () => {
  assert.deepEqual(withClubBroadcast(game).tv,{GB:['Sky Sports']});
  assert.deepEqual(withClubBroadcast(ireland).tv,{IE:['Premier Sports 1']});
  assert.deepEqual(withClubBroadcast({...ireland,away:'Bournemouth'}).tv,{IE:['Premier Sports 1']});
  for (const change of [{home:game.away,away:game.home},{at:game.at+60000},{dateOnly:true},
    {league:'FA Cup'},{sources:['DeepSeek']},{state:'postponed'},{state:'cancelled'},{tv:{GB:['New channel']}}]) {
    const row={...game,...change};
    assert.equal(withClubBroadcast(row),row);
  }
  assert.deepEqual(game.tv,{});
});

test('slot suggestions are selective and never turn a forecast into a match listing', () => {
  const at=(day,time)=>Date.parse(day+'T'+time+'Z');
  const choices=(code,day,time,extra={})=>leadsFor({...game,at:at(day,time),...extra}, code).map(x=>x.name);
  for (const code of ['GB','IE']) {
    assert.deepEqual(choices(code,'2026-12-26','12:30'),['TNT Sports']);
    assert.deepEqual(choices(code,'2026-12-26','17:30'),['Sky Sports']);
    assert.deepEqual(choices(code,'2026-12-27','16:30'),['Sky Sports']);
    assert.deepEqual(choices(code,'2026-12-26','15:00'),[]);
    assert.deepEqual(choices(code,'2027-04-10','11:30'),['TNT Sports']);
  }
  assert.deepEqual(choices('IE','2027-01-02','15:00'),['Premier Sports']);
  assert.deepEqual(choices('GB','2027-01-02','15:00'),[]);
  assert.deepEqual(choices('GB','2027-01-02','12:30',{tips:{GB:['TNT Sports 1']}}),['TNT Sports 1']);
  assert.equal(leadsFor(withClubBroadcast(ireland),'IE').length,0);
  const options={channel:'',query:'',market:'AU',league:'',leads:true};
  const au=filteredGuide([game],options,now).tv[0];
  assert.equal(au.possible[0].scope,'season');
  assert.equal(au.possible[0].specific,false);
  assert.equal(filteredGuide([game],{...options,leads:false},now).tv.length,0);
  assert.equal(filteredGuide([withClubBroadcast(game)],{...options,market:'GB',leads:false},now).tv.length,1);
});

test('full season services expire, festive round exception does not leak into other dates or countries', () => {
  const league='EFL Championship';
  const festive={...game,at:ireland.at,league};
  assert.deepEqual(leadsFor(festive,'GB').map(l=>[l.name,l.scope]),[['Sky Sports','round']]);
  assert.equal(leadsFor(festive,'IE').length,0);
  assert.equal(leadsFor({...festive,at:festive.at-7*DAY},'GB').length,0);
  assert.equal(leadsFor({...festive,at:festive.at+14*DAY},'GB').length,0);
  assert.equal(leadsFor({...festive,at:Date.parse('2027-01-01T12:00Z'),dateOnly:true},'GB')[0].scope,'round');
  assert.equal(directoryFor(league,Date.parse('2027-01-03'))?.everyGame,undefined);
  assert.equal(directoryFor('Premier League',Date.parse('2027-07-01'))?.everyGame,undefined);
  assert.equal(directoryFor('Premier League',game.at).everyGame.US,undefined);
  assert.equal(directoryFor('Premier League',game.at).everyGame.GB,undefined);
  for (const competition of [league,game.league,'Ligue 1','La Liga','A-League Men','A-League Women']) {
    const coverage=directoryFor(competition,game.at);
    for(const [code,service] of Object.entries(coverage.everyGame)) {
      assert.equal(leadsFor({...game,league:competition},code)[0].name,service);
      assert.match(marketReference(competition,code,game.at).url,/^https:\/\//);
    }
  }
});

test('US press table accepts known aliases at the advertised Eastern kick-off and skips restricted tiers', () => {
  const next = 'Sat., Dec. 26 | 10 a.m. | Spurs v. Bournemouth | NBC, Peacock, Telemundo';
  for (const text of [line+'\n'+next,line+' '+next,(line+'\n'+next).replaceAll('|','')]) {
    const tips=read([source(text)],[game,ireland]);
    assert.equal(tips.length,2);
    assert.deepEqual(tips[0].tips,{US:['Peacock']});
    assert.deepEqual(tips[1].tips,{US:['NBC','Peacock','Telemundo']});
    assert(tips.every(t=>!t.score&&!Object.keys(t.tv).length));
  }
  const summer={...game,at:Date.parse('2027-04-10T16:30Z')};
  assert.equal(usBroadcastTips({results:[source(line.replace('Dec. 26','Apr. 10'),{date:'2027-04-08'})]},
    [summer],summer.at-DAY).length,1);
});

test('irrelevant, stale, conflicting, malformed or ambiguous publication evidence cannot create a US tip', () => {
  const wrongText = ['Sun., Dec. 26','Sat., Dec. 27','Sat., Dec. 26, 2025'].map(date=>line.replace('Sat., Dec. 26',date));
  wrongText.push(line.replace('Hull v. Liverpool','Liverpool v. Hull'),line.replace('12:30','12:00'),
    line.replace('p.m.','a.m.'),line.replace('Peacock','Example'),line.replace('Peacock','Peacock replay'),
    line.replace('Hull','Hull Women'),line.replace('Peacock','Peacock^'));
  for (const text of wrongText) assert.equal(read([source(text)]).length,0,text);
  for (const extra of [{date:'2025-12-24'},{date:'2026-12-30'},{url:'https://nbcsports.com.invalid/pressbox/press-releases/foo'},
    {content:line},{content:header.replace('ET','PT')+line},{content:header.replaceAll('ET','PT')+line},
    {content:undefined,summary:header+line},
    {url:'https://www.nbcsports.com/other'}]) assert.equal(read([source(line,extra)]).length,0);
  assert.equal(read([source(),source(line.replace('Peacock','Universo'))]).length,0);
  assert.equal(read([source(),source()]).length,1);
  assert.equal(read([source()],[game,{...game,id:'duplicate'}]).length,0);
  for (const change of [{state:'finished'},{tv:{US:['Existing']}},{dateOnly:true},{sources:['Unverified']},
    {league:'Championship'},{at:game.at+60000}]) assert.equal(read([source()],[{...game,...change}]).length,0);
});

test('calendar-bound research costs one search, survives caching and cannot recreate a missing fixture',async()=>{
  const store=memory();
  let queries=0,models=0;
  const desk={ready:async()=>true,ask:async()=>{models++;return {picks:[0]}},
    search:async()=>{queries++;return {results:[source()]}}};
  const run=at=>researchRound({store,desk,now:at,rows:[game],
    topics:[{host:'nbcsports.com',terms:'test',league:game.league,market:'US'}]});
  const report=await run(now);
  assert.equal(report.meta.received,1);
  assert.equal(queries,1);
  assert.equal(models,1,'shortlist only');
  const cached=await run(now+3600000);
  assert.equal(cached.activity,'cached');
  assert.equal(cached.fixtures.length,1);
  assert.equal(queries,1);
  assert.deepEqual(addResearch([],cached),[]);
  const added=addResearch([game],cached)[0];
  assert.deepEqual(added.tips,{US:['Peacock']});
  assert.deepEqual(added.tv,{});
  assert.equal(added.pick,true);
  for (const change of [{state:'cancelled'},{at:game.at+60000},{tv:{US:['Existing']}},{dateOnly:true}]) {
    assert.equal(addResearch([{...game,...change}],cached)[0].tips,undefined);
  }
});

test('new calendar publication reaches the public reader with club listings and separate package evidence',async()=>{
  const store=memory();
  const load=async()=>({fixtures:[game,ireland],total:1,failed:[]});
  await collectCalendar({store,now,load,edition:[]});
  const read=worldReader({store,now:()=>now});
  const out=await read(utcDay(game.at));
  assert.equal(out.fixtures.length,2);
  assert.deepEqual(out.fixtures.find(m=>m.id===ireland.id).tv,{IE:['Premier Sports 1']});
  assert.deepEqual(out.fixtures.find(m=>m.id===game.id).tv,{GB:['Sky Sports']});
  assert.equal(out.leads['Premier League'].everyGame.AU,'Stan Sport');
});

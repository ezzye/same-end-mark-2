import test from 'node:test';
import assert from 'node:assert/strict';
import { lookupProgrammeListing } from '../programme-listing-lookup.mjs';

const response = data => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
const fixture = { id: '12345', date: '2026-11-15T19:45Z', status: { type: { name: 'STATUS_FINAL' } }, competitions: [{ competitors: [
  { homeAway: 'home', team: { displayName: 'Spain' }, score: '99' },
  { homeAway: 'away', team: { displayName: 'England' }, score: '88' },
] }], name: 'Spain 99 - 88 England' };
function provider(calls, failures = []) { return async url => {
  const u = new URL(url); calls.push(u);
  if (failures.includes(u.hostname)) throw Error('offline');
  if (u.pathname.endsWith('/summary')) return response({ rosters: [{ roster: [{ athlete: { displayName: 'Example Player' }, stats: [{ value: 99 }] }] }] });
  if (u.pathname.endsWith('/cast')) return response([{ person: { name: 'Example Actor' } }]);
  if (u.hostname === 'en.wikipedia.org') return response({ query: { search: [{ title: 'Unrelated outcome' }] } });
  if (u.hostname === 'api.tvmaze.com') return response([{ show: { name: 'Doctor Who', id: 1, summary: 'Spoiler' } }]);
  return response({ events: u.pathname.includes('uefa.nations') ? [fixture] : [] });
}; }

test('dated fixture returns grounded roster and no scores or unrelated search hits', async () => {
  const calls = [];
  const result = await lookupProgrammeListing({ query: 'Spain v England 15 November 2026', fetchImpl: provider(calls) });
  assert.equal(result.status, 'results');
  assert.equal(result.results.length, 1);
  assert.deepEqual(result.results[0].teams, ['Spain', 'England']);
  assert.deepEqual(result.results[0].people, ['Example Player']);
  assert.equal(result.results[0].competition, 'UEFA Nations League');
  assert.equal(result.results[0].date, '2026-11-15T19:45:00.000Z');
  assert.doesNotMatch(JSON.stringify(result), /99|88|outcome|Spoiler/);
  assert.equal(calls.find(u => u.pathname.includes('uefa.nations') && u.pathname.endsWith('scoreboard')).searchParams.get('dates'), '20261115');
});

test('extracts show cast only from matched TVmaze show', async () => {
  const calls = []; const result = await lookupProgrammeListing({ query: 'Doctor Who', fetchImpl: provider(calls) });
  assert.deepEqual(result.results.find(r => r.source === 'TVmaze').people, ['Example Actor']);
  assert.equal(calls.filter(u => u.pathname.endsWith('/cast')).length, 1);
});

test('unknown links and their secrets are never fetched or sent to providers', async () => {
  const calls = []; const result = await lookupProgrammeListing({ query: 'Doctor Who https://private.example/secret?token=abc', fetchImpl: provider(calls) });
  assert.equal(result.status, 'results');
  assert.ok(calls.every(u => !u.href.includes('secret') && !u.href.includes('token')));
  assert.ok(calls.every(u => ['en.wikipedia.org', 'api.tvmaze.com', 'site.api.espn.com'].includes(u.hostname)));
  assert.deepEqual(await lookupProgrammeListing({ query: 'https://private.example/secret', fetchImpl: () => { throw Error('must not fetch'); } }), { status: 'empty', results: [], sources: [] });
});

test('provider failure yields partial or unavailable and input length is bounded', async () => {
  const partial = await lookupProgrammeListing({ query: 'Doctor Who', fetchImpl: provider([], ['en.wikipedia.org']) });
  assert.equal(partial.status, 'partial');
  const unavailable = await lookupProgrammeListing({ query: 'Doctor Who', fetchImpl: async () => { throw Error('offline'); } });
  assert.equal(unavailable.status, 'unavailable');
  await assert.rejects(lookupProgrammeListing({ query: 'x'.repeat(501) }), RangeError);
});

test('oversized provider bodies do not reach the parser', async () => {
  const result = await lookupProgrammeListing({ query: 'test', fetchImpl: async () => new Response('x'.repeat(530000)) });
  assert.equal(result.status, 'unavailable');
});

test('public ITVX episode extracts all listed pairs without returning prose', async () => {
  const html = `<meta property="og:title" content="Historic Highlights - Series 9 - Episode 3 - ITVX"><meta property="og:description" content="Episode 3 - Brian Moore introduces football highlights from August 1975 including Queens Park Rangers against West Ham, Leeds United against Sheffield United, and Sunderland against Blackpool.">`;
  const calls = [];
  const x = await lookupProgrammeListing({query:'https://www.itv.com/watch/historic-highlights/1a6464/1a6464a0183?secret=xyz',fetchImpl:async u => {calls.push(u.href); return new Response(html);}});
  assert.deepEqual(x.results.filter(r => r.kind === 'football').map(r => r.teams), [['Queens Park Rangers','West Ham'], ['Leeds United','Sheffield United'], ['Sunderland','Blackpool']]);
  assert.deepEqual(x.results[0].people, ['Brian Moore']);
  assert.equal(x.results[0].dateScope, 'August 1975');
  assert.doesNotMatch(JSON.stringify(x), /football highlights|secret|xyz/);
  assert.equal(calls[0], 'https://www.itv.com/watch/historic-highlights/1a6464/1a6464a0183');
});

test('football cues suppress unrelated programme candidates', async () => {
  const x = await lookupProgrammeListing({query:'Foo v Bar football 27 Jul 2025',fetchImpl:provider([])});
  assert.deepEqual(x.results, []);
  assert.equal(x.status, 'empty');
});

test('episode link extracts guest cast and strips query parameters', async () => {
  const calls=[];
  const x=await lookupProgrammeListing({query:'https://www.tvmaze.com/episodes/123/example?token=secret',fetchImpl:async url=>{const u=new URL(url);calls.push(u.href);return response(u.pathname.endsWith('/guestcast') ? [{person:{name:'Guest Name'}}] : {_embedded:{show:{name:'Example Show'}},season:2,number:3});}});
  assert.equal(x.results[0].title, 'Example Show S02E03');
  assert.deepEqual(x.results[0].people, ['Guest Name']);
  assert.equal(x.results[0].peopleContext, 'episode guest cast');
  assert.ok(calls.every(u => !u.includes('secret')));
});

test('named and short UK dates select the relevant competition and day', async () => {
  for (const text of ['England v Spain Women’s Euro 27 Jul 2025', 'England v Spain Womens Euro 27/07/25']) {
    const calls=[];
    const fetchImpl=async url => {const u=new URL(url);calls.push(u);if(u.pathname.endsWith('/summary')) return response({rosters:[]}); if(u.hostname==='en.wikipedia.org') return response({query:{search:[]}}); if(u.hostname==='api.tvmaze.com') return response([]); return response({events:u.pathname.includes('uefa.weuro')?[{...fixture,date:'2025-07-27T16:00Z'}]:[]});};
    const result=await lookupProgrammeListing({query:text,fetchImpl});
    assert.equal(result.results[0].competition,'UEFA Women’s EURO');
    assert.equal(calls.find(u=>u.pathname.includes('uefa.weuro') && u.pathname.endsWith('scoreboard')).searchParams.get('dates'),'20250727');
  }
});

test('series episode number resolves episode guest cast', async () => {
  const fetchImpl=async url=>{const u=new URL(url); if(u.pathname.endsWith('episodebynumber')) return response({id:123,airdate:'2024-05-01'}); if(u.pathname.endsWith('guestcast')) return response([{person:{name:'Guest Name'}}]); if(u.hostname==='api.tvmaze.com') return response([{show:{name:'Example Show: Discussion',id:7}},{show:{name:'Example Show',id:4}}]); if(u.hostname==='en.wikipedia.org') return response({query:{search:[{title:'Irrelevant'}]}}); return response({events:[]});};
  const x=await lookupProgrammeListing({query:'Example Show S02E03',fetchImpl});
  assert.equal(x.results.length,1);
  assert.equal(x.results[0].title,'Example Show S02E03');
  assert.equal(x.results[0].date,'2024-05-01');
  assert.deepEqual(x.results[0].people,['Guest Name']);
});

test('prioritises fixture results before truncation of unrelated public search candidates', async () => {
  const x=await lookupProgrammeListing({query:'Spain v England 15 November 2026', fetchImpl: async url=>{
    const u=new URL(url);
    if(u.pathname.endsWith('/summary')) return response({rosters:[]});
    if(u.hostname==='en.wikipedia.org') return response({query:{search:Array.from({length:4},(_,i)=>({title:`Reference ${i}`}))}});
    if(u.hostname==='api.tvmaze.com') return response(Array.from({length:4},(_,i)=>({show:{id:i+1,name:`Programme ${i}`}})));
    const events=Array.from({length:4},(_,i)=>({...fixture,id:String((u.pathname.includes('uefa.weuro')?300:u.pathname.includes('uefa.nations')?200:100)+i)}));
    return response({events});
  }});
  assert.equal(x.results.length,8);
  assert.ok(x.results.some(r=>r.competition==='UEFA Nations League'));
  assert.ok(x.results.every(r=>r.kind==='football'));
});

test('undated fixture lookup excludes a stale fixture but explicit past date remains searchable', async () => {
  const fetchImpl=async url=>{const u=new URL(url);if(u.pathname.endsWith('/summary'))return response({rosters:[]});if(u.hostname==='en.wikipedia.org')return response({query:{search:[]}});if(u.hostname==='api.tvmaze.com')return response([]);return response({events:u.pathname.includes('uefa.nations')?[fixture]:[]});};
  const now=Date.parse('2027-11-01T00:00:00Z');
  assert.deepEqual((await lookupProgrammeListing({query:'Spain v England',fetchImpl,now})).results,[]);
  assert.equal((await lookupProgrammeListing({query:'Spain v England 15 November 2026',fetchImpl,now})).results.length,1);
});

test('enforces explicit day, month, year and season on upstream results', async () => {
  const fetchImpl=async url=>{const u=new URL(url);if(u.pathname.endsWith('/summary'))return response({rosters:[]});if(u.hostname==='en.wikipedia.org')return response({query:{search:[]}});if(u.hostname==='api.tvmaze.com')return response([]);return response({events:u.pathname.includes('uefa.nations')?[fixture]:[]});};
  for (const query of ['Spain against England 14 Nov 2026', 'Spain against England August 1975', 'Spain against England 1975', 'Spain against England 1975-76']) assert.equal((await lookupProgrammeListing({query,fetchImpl})).results.length,0,query);
  assert.equal((await lookupProgrammeListing({query:'Spain against England November 2026',fetchImpl})).results.length,1);
  assert.equal((await lookupProgrammeListing({query:'Spain against England 2026-27',fetchImpl})).results.length,1);
  assert.equal((await lookupProgrammeListing({query:'Spain against Italy 15 Nov 2026',fetchImpl})).results.length,0);
});

test('explicit women’s competition never returns a men’s league result', async () => {
  const calls=[];const x=await lookupProgrammeListing({query:'Spain v England Womens Euro 15 Nov 2026',fetchImpl:async url=>{const u=new URL(url);calls.push(u);if(u.hostname==='en.wikipedia.org')return response({query:{search:[]}});if(u.hostname==='api.tvmaze.com')return response([]);return response({events:[]});}});
  assert.equal(x.results.length,0);
  const scoreboards=calls.filter(u=>u.pathname.endsWith('/scoreboard'));
  assert.equal(scoreboards.length,1);assert.ok(scoreboards[0].pathname.includes('uefa.weuro'));
});

test('looks up a named film and keeps character credits separate from Editor context', async () => {
  const {validateProgrammeReference, dramaProgrammeReference} = await import('../programme-reference.mjs');
  const calls = [];
  const item = id => ({datavalue:{value:{id}}});
  const title = 'Ford v Ferrari (film)';
  const fetchImpl = async url => {
    const u=new URL(url); calls.push(u);
    if(u.hostname==='en.wikipedia.org')return response({query:{search:[{title, snippet:'A spoiler in the search snippet'}]}});
    if(u.hostname==='api.tvmaze.com')return response([]);
    if(u.hostname!=='www.wikidata.org')return response({events:[]});
    if(u.searchParams.has('titles'))return response({entities:{Q1:{sitelinks:{enwiki:{title}},claims:{
      P31:[{mainsnak:item('Q11424')}], P577:[{mainsnak:{datavalue:{value:{time:'+2019-08-30T00:00:00Z'}}}}],
      P161:[{mainsnak:item('Q2'),qualifiers:{P453:[item('Q3')]}},{rank:'deprecated',mainsnak:item('Q4')}],
    }}}});
    return response({entities:{Q2:{labels:{en:{value:'Matt Damon'}}},Q3:{labels:{en:{value:'Carroll Shelby'}}}}});
  };
  const result = await lookupProgrammeListing({query:'Ford v Ferrari 2019',fetchImpl});
  assert.equal(result.status,'results');
  assert.deepEqual(result.results[0], {title,kind:'programme',teams:[],people:['Matt Damon'],dateScope:'2019',
    peopleContext:'film cast',roles:[{person:'Matt Damon',role:'Carroll Shelby'}],source:'Wikipedia',
    url:'https://en.wikipedia.org/wiki/Ford_v_Ferrari_(film)'});
  assert.equal(calls.filter(u=>u.hostname==='www.wikidata.org').length,2);
  assert.doesNotMatch(JSON.stringify(result),/spoiler/i);
  const {roles,source,url,...reference}=result.results[0];
  const safe=dramaProgrammeReference(validateProgrammeReference(reference));
  assert.deepEqual(safe,{kind:'programme',title,teams:[],people:['Matt Damon'],dateScope:'2019',peopleContext:'film cast'});
  assert.throws(()=>validateProgrammeReference({...reference,roles}),/Invalid programme reference/);
});

test('TV episode role, synopsis and episode title stay outside the drama Editor', async () => {
  const {dramaProgrammeReference} = await import('../programme-reference.mjs');
  const data = await lookupProgrammeListing({query:'https://www.tvmaze.com/episodes/123/example',fetchImpl:async url=>
    response(new URL(url).pathname.endsWith('guestcast')?
      [{person:{name:'Guest Name'},character:{name:'The Stranger'},summary:'a spoiler'}]:
      {_embedded:{show:{name:'Example Show'}},season:2,number:3,name:'The culprit',summary:'a spoiler'})});
  const {roles,source,url,...reference}=data.results[0];
  assert.deepEqual(roles,[{person:'Guest Name',role:'The Stranger'}]);
  assert.deepEqual(dramaProgrammeReference({...reference,episode:'The culprit'}),{kind:'programme',title:'Example Show S02E03',people:[],teams:[]});
  assert.doesNotMatch(JSON.stringify(data),/a spoiler|The culprit/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createProgrammeNamesSearch, verifiedNames, namesSearchText} from '../programme-names-search.mjs';
import {lookupProgrammeListing} from '../programme-listing-lookup.mjs';
import {programmeNamesReference, dramaProgrammeReference, hasUncitedDramaCharacter, validateProgrammeReference} from '../programme-reference.mjs';

const json = data => new Response(JSON.stringify(data), {status: 200, headers: {'content-type': 'application/json'}});
const reply = (names, snippets) => ({content: [
  ...(snippets ? [{type: 'web_search_tool_result', content: snippets.map(snippet => ({title: 'Episode recap', snippet}))}] : []),
  {type: 'text', text: JSON.stringify(names)},
]});

test('searched names count only when the retrieved results contain them', () => {
  const snippets = ['Will and Faith investigate after H. Beltline is killed; Slo Blizzy brags online.', 'Rafael Wexford runs the label.'];
  assert.deepEqual(verifiedNames(reply(['Slo Blizzy', 'H. Beltline', 'Rafael Wexford', 'Snow Biscuit', 'Duke'], snippets)), ['Slo Blizzy', 'H. Beltline', 'Rafael Wexford']);
  assert.deepEqual(verifiedNames(reply(['Thom', 'Celia'])), [], 'no search, no names');
  assert.deepEqual(verifiedNames(reply(['lowercase', '<script>', 'x'.repeat(90)], ['lowercase <script> ' + 'x'.repeat(90)])), []);
  assert.deepEqual(verifiedNames({content: [{type: 'text', text: 'not json'}]}), []);
});

test('the search sends only the public programme words and fails closed', async () => {
  const seen = [];
  const search = createProgrammeNamesSearch({apiKey: 'test-key', fetchImpl: async (url, init) => { seen.push({url, init}); return json(reply(['Celia', 'Thom'], ['Thom and Celia'])); }});
  assert.deepEqual(await search('Tears of Steel'), ['Celia', 'Thom']);
  const body = JSON.parse(seen[0].init.body);
  assert.equal(seen[0].url, 'https://api.deepseek.com/anthropic/v1/messages');
  assert.equal(body.model, 'deepseek-flash');
  assert.deepEqual(body.tools, [{type: 'deepseek_web_search', name: 'deepseek_web_search'}]);
  assert.deepEqual(body.thinking, {type: 'disabled'});
  assert.ok(body.max_tokens <= 1200);
  assert.match(body.messages[0].content, /Tears of Steel/);
  assert.equal(namesSearchText('Will Trent S03E09'), 'Will Trent season 3 episode 9');
  assert.equal(createProgrammeNamesSearch({apiKey: ''}), undefined, 'off without a key');
  const failing = createProgrammeNamesSearch({apiKey: 'k', fetchImpl: async () => { throw Error('offline'); }});
  assert.deepEqual(await failing('Divergent'), []);
  const slow = createProgrammeNamesSearch({apiKey: 'k', timeoutMs: 20, fetchImpl: (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(Error('aborted'))))});
  assert.deepEqual(await slow('Divergent'), []);
});

test('an episode lookup keeps the regular cast and adds the guests; searched names attach to programmes', async () => {
  const fetchImpl = async url => {
    const u = new URL(url);
    if (u.hostname === 'en.wikipedia.org') return json({query: {search: []}});
    if (u.pathname === '/search/shows') return json([{show: {name: 'Will Trent', id: 61740}}]);
    if (u.pathname.endsWith('/episodebynumber')) return json({id: 3149674, airdate: '2025-03-11'});
    if (u.pathname === '/shows/61740/cast') return json([{person: {name: 'Ramón Rodríguez'}, character: {name: 'GBI Special Agent Wilbur "Will" Trent'}}]);
    if (u.pathname === '/episodes/3149674/guestcast') return json([{person: {name: 'Cris Ruiz'}, character: {name: 'Slo Blizzy'}}]);
    return json({events: []});
  };
  const result = await lookupProgrammeListing({query: 'Will Trent S03E09', fetchImpl, namesSearch: async query => query === 'Will Trent S03E09' ? ['H. Beltline'] : []});
  const episode = result.results[0];
  assert.equal(episode.peopleContext, 'episode guest cast');
  assert.deepEqual(episode.roles.map(r => r.role), ['GBI Special Agent Wilbur "Will" Trent', 'Slo Blizzy']);
  assert.deepEqual(episode.names, ['H. Beltline']);
  const broken = await lookupProgrammeListing({query: 'Will Trent S03E09', fetchImpl, namesSearch: async () => { throw Error('down'); }});
  assert.equal(broken.results[0].names, undefined, 'a failed search leaves the public lookup intact');
});

test('programme names are plain separate spellings that reach the Editor whole', () => {
  const credits = ['GBI Special Agent Wilbur "Will" Trent', 'Detective Angie Polaski', 'Dr. Seth McDale', 'Student #2', 'Headset Girl', 'Narcotics Officer', 'Tobias "Four" Eaton', 'Élodie D’Orsay / Mara'].map(role => ({person: 'x', role}));
  const reference = programmeNamesReference({kind: 'programme', title: 'Example', date: '2025'}, credits, ['Will Trent', 'Abnegation', 'the fence', 'Angie Polaski']);
  assert.deepEqual(reference.people, ['Wilbur Trent', 'Angie Polaski', 'Seth McDale', 'Tobias Eaton', 'Four', 'Élodie D’Orsay', 'Mara', 'Will Trent', 'Abnegation']);
  assert.ok(!reference.people.includes('Four Eaton'), 'a nickname is never joined to a surname');
  assert.equal(reference.peopleContext, 'programme names');
  assert.deepEqual(validateProgrammeReference(reference), reference);
  assert.deepEqual(dramaProgrammeReference(reference, [{text: 'nothing named here'}]).people, reference.people, 'not reduced to names already heard');
  const many = programmeNamesReference({kind: 'programme', title: 'Many'}, [], Array.from({length: 70}, (_, i) => 'Name ' + String.fromCharCode(65 + i % 26) + 'x'.repeat(i)));
  assert.ok(many.people.length <= 48);
});

test('a listed name needs a cited sound-alike of the whole name', () => {
  const cited = quote => [{quote}];
  assert.equal(hasUncitedDramaCharacter('Slo Blizzy brags.', cited('have on slow breezy, his real name'), ['Slo Blizzy']), false);
  assert.equal(hasUncitedDramaCharacter('Rafael Wexford owns it.', cited('fill you in on Raphael Wexford'), ['Rafael Wexford']), false);
  assert.equal(hasUncitedDramaCharacter('Celia shouts.', cited('Look Silia, we have to follow our passions'), ['Celia']), false);
  assert.equal(hasUncitedDramaCharacter('H. Beltline is killed.', cited('so that hit was a nice hbeltline'), ['H. Beltline']), false);
  assert.equal(hasUncitedDramaCharacter('Tobias waits.', cited('Four is waiting'), ['Tobias', 'Four']), true, 'an alias that sounds different stays hidden');
  assert.equal(hasUncitedDramaCharacter('Jeanine speaks.', cited('We already tried that one'), ['Jeanine']), true);
  assert.equal(hasUncitedDramaCharacter('Élodie D’Orsay hears.', cited('Elodie hears an admission.'), ['Élodie D’Orsay']), true, 'never expands a partial name');
});

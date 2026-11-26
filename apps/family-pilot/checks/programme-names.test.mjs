import test from 'node:test';
import assert from 'node:assert/strict';
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';
import {lookupProgrammeListing} from '../programme-listing-lookup.mjs';
import {programmeNamesReference, dramaProgrammeReference, hasUncitedDramaCharacter, validateProgrammeReference} from '../programme-reference.mjs';

const json = data => new Response(JSON.stringify(data), {status: 200, headers: {'content-type': 'application/json'}});

test('an exact episode lookup keeps the regular cast and adds only its own guests', async () => {
  const fetchImpl = async url => {
    const u = new URL(url);
    if (u.hostname === 'en.wikipedia.org') return json({query: {search: []}});
    if (u.pathname === '/search/shows') return json([{show: {name: 'Will Trent', id: 61740}}]);
    if (u.pathname.endsWith('/episodebynumber')) return json({id: 3149674, airdate: '2025-03-11'});
    if (u.pathname === '/shows/61740/cast') return json([{person: {name: 'Ramón Rodríguez'}, character: {name: 'GBI Special Agent Wilbur "Will" Trent'}}]);
    if (u.pathname === '/episodes/3149674/guestcast') return json([{person: {name: 'Cris Ruiz'}, character: {name: 'Slo Blizzy'}}]);
    return json({events: []});
  };
  const result = await lookupProgrammeListing({query: 'Will Trent S03E09', fetchImpl});
  const episode = result.results[0];
  assert.equal(episode.peopleContext, 'episode guest cast');
  assert.deepEqual(episode.roles.map(r => r.role), ['GBI Special Agent Wilbur "Will" Trent', 'Slo Blizzy']);
  assert.equal(episode.episode,'S03E09');
  assert.equal(episode.names,undefined);
});

test('programme names are plain separate spellings that reach the Editor whole', () => {
  const credits = ['GBI Special Agent Wilbur "Will" Trent', 'Detective Angie Polaski', 'Dr. Seth McDale', 'Student #2', 'Headset Girl', 'Narcotics Officer', 'Tobias "Four" Eaton', 'Élodie D’Orsay / Mara'].map(role => ({person: 'Test Actor', role}));
  credits.push({person:'Guest Actor',role:'Guest Actor'});
  const reference = programmeNamesReference({kind: 'programme', title: 'Example', date: '2025'}, credits);
  assert.deepEqual(reference.people, ['Wilbur Trent', 'Angie Polaski', 'Seth McDale', 'Tobias Eaton', 'Four', 'Élodie D’Orsay', 'Mara']);
  assert.ok(!reference.people.includes('Four Eaton'), 'a nickname is never joined to a surname');
  assert.equal(reference.peopleContext, 'programme names');
  assert.deepEqual(validateProgrammeReference(reference), reference);
  assert.deepEqual(dramaProgrammeReference(reference, [{text: 'nothing named here'}]).people, reference.people, 'not reduced to names already heard');
  const many = programmeNamesReference({kind: 'programme', title: 'Many'}, Array.from({length: 70}, (_, i) => ({person:'Test Actor',role:'Name ' + String.fromCharCode(65 + i % 26) + 'x'.repeat(i)})));
  assert.ok(many.people.length <= 48);
});

test('a listed name needs a unique whole-word match in the cited line', () => {
  const cited = quote => [{quote}];
  assert.equal(hasUncitedDramaCharacter('Slo Blizzy brags.', cited('Slow Breezy brags about the money.'), ['Slo Blizzy']), false);
  assert.equal(hasUncitedDramaCharacter('Rafael Wexford owns it.', cited('Raphael Wexford owns this one.'), ['Rafael Wexford']), false);
  assert.equal(hasUncitedDramaCharacter('Celia is mentioned.', cited('Look Silia, we have to follow our passions.'), ['Celia']), false);
  assert.equal(hasUncitedDramaCharacter('A mention of H. Beltline.', cited('That hit was a nice hbeltline.'), ['H. Beltline']), false);
  assert.equal(hasUncitedDramaCharacter('Tobias waits.', cited('Four is waiting'), ['Tobias', 'Four']), true, 'an alias that sounds different stays hidden');
  assert.equal(hasUncitedDramaCharacter('Jeanine speaks.', cited('We already tried that one'), ['Jeanine']), true);
  assert.equal(hasUncitedDramaCharacter('Élodie D’Orsay hears.', cited('Elodie hears an admission.'), ['Élodie D’Orsay']), true, 'never expands a partial name');
  assert.equal(hasUncitedDramaCharacter('Blizzy leaves.', cited('Someone leaves.'), ['Slo Blizzy']), true, 'does not let an unsupported fragment through');
  assert.equal(hasUncitedDramaCharacter('There is mention of Manda.', cited('Amanda was mentioned.'), ['Manda']), true, 'does not match a substring within a name');
  assert.equal(hasUncitedDramaCharacter('A mention of Slo Blizzy.', cited('Go slow. Breezy is the next forecast.'), ['Slo Blizzy']), true, 'does not join words across sentences');
  assert.equal(hasUncitedDramaCharacter('A mention of Slo Blizzy.', cited('Someone mentions Slow Breezy.'), ['Slo Blizzy','Slo Blazzy']), true, 'an ambiguous sound match is insufficient');
  assert.equal(hasUncitedDramaCharacter('A mention of Slo Blizzy.', cited('Someone mentions Slo Blizzy.'), ['Slo Blizzy','Slo Blazzy']), false, 'an exact credited name resolves the ambiguity');
});

test('a corrected spelling cannot supply the actor or their role',()=>{
  const cited = quote => [{quote}];
  const names=['Slo Blizzy','Celia'];
  assert.equal(hasUncitedDramaCharacter('Slo Blizzy left.',cited('Slow Breezy sat quietly. Someone left.'),names),true);
  assert.equal(hasUncitedDramaCharacter('Celia shouts.',cited('Look Silia, we have to follow our passions.'),names),true);
  assert.equal(hasUncitedDramaCharacter('Detective Slo Blizzy left.',cited('Slow Breezy left. The detective followed.'),names),true);
  assert.equal(hasUncitedDramaCharacter('Detective Slo Blizzy left.',cited('Detective Slow Breezy left.'),names),false);
  assert.equal(hasUncitedDramaCharacter('Slo Blizzy is a detective.',cited('The detective is listening. Slow Breezy is quiet.'),names),true);
  assert.equal(hasUncitedDramaCharacter('The role is played by Sam Lee.',cited('I yelled for the actor.'),names),true);
});

test('ambiguous series titles and mismatched episode metadata never acquire episode credits',async()=>{
  const lookup=async(query,series,episode)=>{
    const calls=[];
    const result=await lookupProgrammeListing({query,fetchImpl:async url=>{
      const u=new URL(url);calls.push(u.pathname);
      if(u.pathname==='/search/shows')return json(series.map(show=>({show})));
      if(u.pathname.endsWith('/episodebynumber'))return json(episode);
      if(u.pathname.endsWith('/guestcast'))return json([]);
      if(u.hostname==='en.wikipedia.org')return json({query:{search:[]}});
      return json({events:[]});
    }});
    return {result,calls};
  };
  const originals=[{name:'The Key',id:1,premiered:'1990-01-01'},{name:'The Key',id:2,premiered:'2025-02-01'}];
  const valid={id:12,season:1,number:2};
  const ambiguous=await lookup('The Key S01E02',originals,valid);
  assert.deepEqual(ambiguous.result.results,[]);
  assert.ok(!ambiguous.calls.some(path=>path.endsWith('/episodebynumber')));
  const scoped=await lookup('The Key 2025 S01E02',originals,valid);
  assert.equal(scoped.result.results[0].episode,'S01E02');
  assert.ok(scoped.calls.includes('/shows/2/episodebynumber'));
  const wrong=await lookup('The Key 2025 S01E02',originals,{...valid,number:3});
  assert.deepEqual(wrong.result.results,[]);
  assert.ok(!wrong.calls.some(path=>path.endsWith('/guestcast')));
});

test('the production writer path checks quote-bound names even if the model verdict approves', async()=>{
  const listing={kind:'programme',title:'The Key',teams:[],people:['Slo Blizzy'],peopleContext:'programme names'};
  const run=async (text,quote)=>{
    const writer=createDeepseekCommentary({apiKey:'test',standard:'gist',
      entailmentCheck:async()=>({supported:true}),
      fetchImpl:async()=>json({choices:[{finish_reason:'stop',message:{role:'assistant',
        content:JSON.stringify({kind:'update',headline:'A turn in the conversation',text,significance:2,
          evidence:[{ref:'1',quote}],notes:[],explain:'',revises:''})}}]})});
    return writer({purpose:'editor',context:{profile:'drama',brief:'',story:[],listing},
      transcripts:[{id:'speech',revision:0,text:quote,startMs:0,endMs:3500}],freshRefs:[1]});
  };
  const positive=await run('The conversation turns to Slo Blizzy.', 'Tell me about Slow Breezy.');
  assert.equal(positive.text,'The conversation turns to Slo Blizzy.');
  assert.equal(positive.evidence[0].quote,'Tell me about Slow Breezy.');
  await assert.rejects(run('Slo Blizzy left.', 'Slow Breezy sat quietly. Someone left.'),
    error=>error.safeDetail==='UNCITED_LISTED_PERSON');
});

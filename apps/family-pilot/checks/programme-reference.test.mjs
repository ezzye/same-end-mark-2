import test from 'node:test';
import assert from 'node:assert/strict';
import {hasUncitedListedPerson, validateProgrammeReference} from '../programme-reference.mjs';
import {validateEditorContext} from '../editor-contract.mjs';

const reference = {kind:'football', title:'Town v City', teams:['Town', 'City'], people:['Alice Marsh', 'Zoe Ruiz']};
test('the Editor receives one bounded reference and a closed set of metadata fields', () => {
  const context = {brief:'', story:[], listing:{...reference, peopleContext:'match squad'}};
  assert.deepEqual(validateEditorContext(context), context);
  for (const invalid of [
    {url:'https://example.net'}, {score:'1–0'}, {hostToken:'credential'}, {peopleContext:'invented'},
    {people:Array(70).fill('A')}, {title:'Two\nlines'}, {teams:['A','B','C']},
  ]) assert.throws(() => validateProgrammeReference({...reference,...invalid}));
  assert.doesNotThrow(() => validateEditorContext({brief:'',story:[]}));
});

test('roster names in a post need a matching identity in its cited words', () => {
  const people = ['Harry Kane','Declan Rice','Jude Bellingham','Unai Simón','Alex Scott','Jordan Scott'];
  const check = (text, quote) => hasUncitedListedPerson(text, [{quote}], people);
  assert.equal(check('Kane scores.', 'England take the lead.'), true);
  assert.equal(check('Harry Kane scores.', 'It is a hurricane of noise.'), true);
  assert.equal(check('Kane combines with Rice.', 'Kane has the ball.'), true);
  assert.equal(check('Unai Simón saves.', 'Simon saves.'), false);
  assert.equal(check('Jude Bellingham shoots.', 'Bellingham shoots.'), false);
  assert.equal(check('Alex Scott scores.', 'Scott scores.'), true);
  assert.equal(check('Scott scores.', 'Scott scores.'), false);
  assert.equal(check('Jordan Scott scores.', 'Jordan Scott scores.'), false);
});

test('only exact heard character names follow the selected programme', async () => {
  const {dramaCharacterReference,dramaProgrammeReference,hasUncitedDramaCharacter}=await import('../programme-reference.mjs');
  const film={kind:'programme',title:'After the Fire',teams:[],people:['Test Actor'],peopleContext:'film cast',dateScope:'2018'};
  const series={kind:'programme',title:'The Key S01E02',teams:[],people:['Test Actor'],peopleContext:'episode guest cast',episode:'Spoiler',date:'2021-04-12'};
  const filmRoles=[
    {person:'Test Actor',role:'Élodie D’Orsay / Mara'},
    {person:'Second Actor',role:'Jon Bell'},
    {person:'Third Actor',role:'Bell'},
    {person:'Voice Actor',role:'Jon Bell'},
    {person:'Guest Actor',role:'The Guard'},
    {person:'Guest Actor',role:'Will'},
  ];
  const seriesRoles=[
    {person:'Test Actor',role:'Eve Hart'},
    {person:'Third Actor',role:'Mara Vance'},
  ];
  const first=[{text:"elodie d'orsay, i admit i burned the letter. Tell the guard that jon bell is waiting. I will stay."},
               {text:'You can trust Mara.'}];
  const second=[{text:'Tell Eve Hart her brother left the key. Has Mara seen it?'}];
  const filmResult=dramaCharacterReference(film,filmRoles,first);
  assert.deepEqual(filmResult.people,['Élodie D’Orsay','Mara']);
  assert.equal(filmResult.peopleContext,'scene character names');
  assert.deepEqual(dramaCharacterReference(film,filmRoles,[first[1]]).people,['Mara'],'sending an alias does not expose its linked name');
  assert.deepEqual(dramaCharacterReference(series,seriesRoles,second),
    {kind:'programme',title:series.title,teams:[],people:['Eve Hart'],peopleContext:'scene character names',date:series.date});
  assert.deepEqual(dramaCharacterReference(series,seriesRoles,first).people,[],'the previous programme cannot supply a name in the new scene');
  assert.deepEqual(dramaProgrammeReference(filmResult,[{text:'Elodie bought it.'},first[1]]).people,['Mara'],'the source check never expands a partial name');
  assert.deepEqual(dramaProgrammeReference(filmResult,[{...first[1],concern:'speech incomplete'}]).people,[]);
  assert.equal(hasUncitedDramaCharacter('An admission addressed to Élodie D’Orsay.',[{quote:first[0].text}],filmResult.people),false);
  assert.equal(hasUncitedDramaCharacter('Élodie D’Orsay hears an admission.',[{quote:'Elodie hears an admission.'}],filmResult.people),true);
});

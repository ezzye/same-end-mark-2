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

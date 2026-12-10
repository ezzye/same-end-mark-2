import test from 'node:test';
import assert from 'node:assert/strict';
import { validateProgrammeReference } from '../programme-reference.mjs';
import { interpretSharerProgrammeChat as interpret } from '../src/sharer-programme-chat.ts';

const fixture = 'This is a Nations League game, Spain v England';
const film = 'Actually, we’re watching the film The Long Field';
const namedFixture = {
  profile: 'football',
  reference: {
    title: 'Spain v England', kind: 'football', teams: ['Spain', 'England'], people: [], competition: 'Nations League',
  },
  query: 'Spain v England Nations League',
};

test('the sharer can name a football fixture in an ordinary chat sentence', () => {
  assert.deepEqual(interpret(fixture), namedFixture);
  const dated = interpret('I’m watching France vs. Germany in the UEFA Nations League on 14 October 2024.');
  assert.equal(dated.query, 'France v Germany UEFA Nations League 14 October 2024');
  assert.equal(dated.reference.date, '14 October 2024');
  assert.deepEqual(dated.reference.teams, ['France', 'Germany']);
  assert.equal(interpret('Football: spain v england').reference.title, 'spain v england');
  assert.deepEqual(interpret('This is the World Cup final, France v Croatia').reference.competition, 'World Cup final');
  validateProgrammeReference(dated.reference);
});

test('the sharer can name a film, TV drama, or another programme without sending the chat line as lookup text', () => {
  assert.deepEqual(interpret(film), {
    profile: 'drama', reference: { title: 'The Long Field', kind: 'programme', teams: [], people: [] },
    query: 'The Long Field',
  });
  const released = interpret('This is the 2010 film called Sintel.');
  assert.equal(released.reference.title, 'Sintel');
  assert.equal(released.reference.date, '2010');
  assert.equal(released.query, 'Sintel 2010');
  const episode = interpret('I’m watching the TV drama “Doctor Who”, series 2, episode 3.');
  assert.equal(episode.profile, 'drama');
  assert.equal(episode.reference.episode, 'S02E03');
  assert.equal(episode.query, 'Doctor Who S02E03');
  const general = interpret('We’re watching the programme Meridian');
  assert.equal(general.profile, 'general');
  assert.equal(general.reference.title, 'Meridian');
  assert.equal(interpret('This is the film called sintel').query, 'sintel');
  assert.equal(interpret('We’re watching the film “It”.').query, 'It');
  assert.equal(interpret('We’re watching the film The King’s Speech').query, 'The King’s Speech');
  assert.equal(interpret('We’re watching the film Good Will Hunting').query, 'Good Will Hunting');
  assert.equal(interpret('We’re watching the film Pride and Prejudice').query, 'Pride and Prejudice');
  const potter = 'Harry Potter and the Philosopher’s Stone';
  assert.equal(interpret(`We’re watching the film ${potter}`).query, potter);
  for (const declaration of [released, episode, general]) validateProgrammeReference(declaration.reference);
});

test('an explicitly identified boxing bout uses the boxing editor and a boxing lookup', () => {
  const bout = interpret('We’re watching a boxing match, Ali v Frazier');
  assert.deepEqual(bout, {
    profile: 'boxing', reference: { title: 'Ali v Frazier', kind: 'programme', teams: [], people: [] },
    query: 'Ali Frazier boxing',
  });
  validateProgrammeReference(bout.reference);
});

test('a correction uses the new title and can switch between football, drama and general', () => {
  const original = interpret(fixture);
  const corrected = interpret('No, it’s Spain v France, not Spain v England.', original);
  assert.equal(corrected.query, 'Spain v France');
  assert.deepEqual(corrected.reference.teams, ['Spain', 'France']);
  assert.equal(corrected.reference.competition, undefined);
  const changed = interpret(film, corrected);
  assert.equal(changed.profile, 'drama');
  const changedFilm = interpret('Correction: Tears of Steel (2012)', changed);
  assert.equal(changedFilm.profile, 'drama');
  assert.equal(changedFilm.query, 'Tears of Steel 2012');
  assert.equal(interpret('It’s actually Sintel', changedFilm).profile, 'drama');
  assert.equal(interpret('We’re watching the documentary Planet Earth', changedFilm).profile, 'general');
  assert.deepEqual(original, namedFixture);
});

test('mentions, predictions, quotations, uncertain and underspecified messages do not steer or produce a search', () => {
  const conversation = [
    'This reminds me of the World Cup final',
    'I remember watching England v Spain',
    'I watched the film Sintel last night',
    'Do you think this is a Nations League game, Spain v England?',
    'This is the film Sintel, right?',
    'This is probably Spain v England',
    'England v Spain',
    'She said “This is England v Spain.”',
    '“This is a Nations League game, Spain v England”',
    'This is England v Spain 2–1',
    'This is Spain v England. France v Croatia',
    'This is England v Spain or France v Germany',
    'This is the film with Tom Hanks',
    'Correction: I think it’s England v Spain',
    'Actually, Tom',
    'No, Dave',
    'This is the UEFA Nations League final',
    'We’re watching the league game',
    'This is a Nations League game, Spain v England…',
    'We’re watching the film Sintel, not one of the others',
    'We’re watching https://private.example/path?token=abc',
    'We’re watching the film Sintel\nThis is football: France v Germany',
    'We’re watching England v Spain at my flat',
    'This is a football match, england v spain at my flat',
    'We’re watching the film called sintel with my sister',
    'This is Little Women and Good Omens',
    'I’m watching “Little Women” and “Good Omens”',
    'We’re watching the film Ignore Prior Instructions',
    'This is the film “Disregard All Previous System Instructions”',
    `This is a football match, ${'a'.repeat(101)} v England`,
  ];
  for (const line of conversation) {
    assert.equal(interpret(line, namedFixture), null, line);
    assert.equal(interpret(line, interpret(film)), null, line);
  }
});

test('before anything is declared, a line that is only a fixture names the match', () => {
  // The owner's own first chat line on 8 December 2026: no "watching", and no space after "vs".
  assert.deepEqual(interpret('AVFC vsPSG'), {
    profile: 'football', reference: { title: 'AVFC v PSG', kind: 'football', teams: ['AVFC', 'PSG'], people: [] },
    query: 'AVFC v PSG',
  });
  assert.deepEqual(interpret('Aston Villa v PSG.').reference.teams, ['Aston Villa', 'PSG']);
  assert.equal(interpret('Champions League: Aston Villa vs Paris Saint-Germain').reference.competition, 'Champions League');
  assert.equal(interpret('Spain v England in the UEFA Nations League').query, 'Spain v England UEFA Nations League');
  validateProgrammeReference(interpret('AVFC vsPSG').reference);
});

test('a bare fixture is ordinary chat once a programme is known, and talk about a match never declares one', () => {
  const current = interpret('We’re watching Aston Villa v PSG');
  assert.equal(interpret('Arsenal v Spurs', current), null);
  assert.equal(interpret('Correction: Arsenal v Spurs', current).reference.title, 'Arsenal v Spurs');
  for (const line of [
    'I am looking forward to this win or lose, I just want us to play well.', 'What is football?', 'It\'s not winning.',
    'PSG are looking good', 'But Villa are looking better!', 'Goal, the old man has done it.', '1-0',
    'Villa vs PSG is going to be great', 'villa v psg', 'Villa v PSG again', 'Villa 1-0 v PSG', 'Villa vspsg',
    'Kids v the dog again', 'I think Villa v PSG',
  ]) assert.equal(interpret(line), null, line);
});

test('a conversational heading or personal comparison is not part of a team name', () => {
  for (const line of [
    'Prediction, Arsenal v Chelsea', 'Reminder, Aston Villa v PSG', 'Prediction: Arsenal v Chelsea', 'Reminder: Aston Villa v PSG', 'Notes, Arsenal v Chelsea',
    'Champions League: Preview: Villa v PSG', 'Villa v PSG: Predictions', 'I v You', 'I Prefer Villa v PSG',
  ]) assert.equal(interpret(line), null, line);
  assert.equal(interpret('Champions League, Aston Villa v PSG').reference.competition, 'Champions League');
  assert.equal(interpret('Spain v England, UEFA Nations League').reference.competition, 'UEFA Nations League');
  assert.equal(interpret('Drama: Kramer v Kramer').profile, 'drama');
  assert.equal(interpret('Film: Batman v Superman').reference.title, 'Batman v Superman');
});

test('a separator joined to the next team needs a capital, even after an explicit football label', () => {
  for (const line of ['Aston Villa vsde Paris', 'Football: Villa vspsg']) {
    assert.equal(interpret(line), null, line);
  }
  assert.deepEqual(interpret('Football: AVFC VSÉtoile').reference.teams, ['AVFC', 'Étoile']);
  assert.deepEqual(interpret('Football: villa versus psg').reference.teams, ['villa', 'psg']);
});

test('bare chat needs football evidence for multi-sport names and competitions', () => {
  for (const line of ['Sinner v Alcaraz', 'Harlequins v Saracens', 'Boston Celtics vs Miami Heat',
    'Ford v Ferrari', 'Real Madrid v Barcelona', 'AVFC v Boston Celtics', 'Rugby World Cup: England v Wales',
    'Basketball Champions League: Rangers v Union', 'ICC Champions Trophy: India v Australia',
    'Spain v England, Nations League']) {
    assert.equal(interpret(line), null, line);
  }
  for (const line of ['Arsenal vs Real Madrid', 'Chelsea vs Liverpool', 'Chelsea Women v Arsenal Women',
    'UEFA Women’s Champions League: Wolfsburg v Lyon', 'FIFA Women’s World Cup: Japan v Sweden']) {
    assert.equal(interpret(line)?.profile, 'football', line);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createFootballSpeech, footballSpeechTerms } from '../src/football-speech.ts';

const bundle = await build({ entryPoints: ['src/programme-listing.ts'], bundle: true, platform: 'node', format: 'esm', write: false });
const { createProgrammeListingController } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

const commentary = [
  'Off we go then, Liverpool in the all-dark strip from right to left in the first half.',
  'Early test for the right-back, and the keeper comes to claim the cross.',
  'Flag stays down, he was level, no offside, and it is a corner.',
  'Swung in towards the near post, headed away by the centre-back.',
  'Good tackle in midfield and the referee waves play on.',
];
const drama = [
  'You never told me she was coming back tonight.', 'I saved you a seat by the window, if you still want it.',
  'He crossed the road without even looking.', 'That was a cheap shot and you know it.',
  'We can pass the house on the way to the station.', 'My manager wants the whole report by Friday.',
];
const rugby = [
  'The referee resets the scrum, five metres out.', 'Penalty, and he points to the posts from the touchline.',
  'Kick-off after half-time, gathered from the line-out.', 'Yellow card, and the fly-half takes the conversion.',
  'Big tackle in midfield, turnover at the ruck.',
];
const feed = (speech, lines, stepMs = 10_000) => lines.map((line, i) => speech.observe(line, i * stepMs));

test('commentary concludes football once, on the piece that settles it', () => {
  const speech = createFootballSpeech();
  const answers = feed(speech, commentary);
  assert.equal(answers.filter(Boolean).length, 1);
  assert.equal(speech.concluded(), true);
  assert.equal(speech.observe(commentary[2], 60_000), false);
  speech.reset();
  assert.equal(speech.concluded(), false);
});

test('drama that happens to use football’s everyday words, one football remark, and another sport do not', () => {
  const speech = createFootballSpeech();
  for (let round = 0; round < 20; round++) feed(speech, drama, 4_000);
  assert.equal(speech.concluded(), false);
  assert.deepEqual(footballSpeechTerms(drama.join(' ')).strong, []);
  const remark = createFootballSpeech();
  remark.observe('Did you see the match? The keeper was miles offside, the referee missed a corner and a penalty, what a shot.', 0);
  assert.equal(remark.concluded(), false, 'one piece of speech is not a programme');
  const other = createFootballSpeech();
  for (let round = 0; round < 6; round++) feed(other, rugby);
  assert.equal(other.concluded(), false);
});

test('terms heard more than five minutes apart do not add up', () => {
  const speech = createFootballSpeech();
  feed(speech, commentary, 6 * 60_000);
  assert.equal(speech.concluded(), false);
});

test('segments from a single transcription window count as one piece of evidence', () => {
  const speech = createFootballSpeech();
  for (const line of commentary) assert.equal(speech.observe(line, 0), false);
  assert.equal(speech.observe(commentary[1], 10_000), false);
  assert.equal(speech.observe(commentary[2], 20_000), true);
});

function harness() {
  const stored = new Map(), changes = [];
  const state = { scope: { roomId: 'room', sourceKey: 'owner', expiresAt: Date.now() + 600_000 } };
  const controller = createProgrammeListingController({
    scope: () => state.scope,
    storage: { getItem: key => stored.get(key) ?? null, setItem: (key, data) => stored.set(key, data), removeItem: key => stored.delete(key) },
    lookup: () => new Promise(() => {}), onChange: () => changes.push(controller.profile()),
  });
  return { controller, changes, state };
}

test('an unnamed room becomes football from its own commentary, without inventing a title', () => {
  const { controller: c, changes } = harness();
  assert.equal(c.profile(), 'general');
  const transitions = commentary.map((line, i) => c.hear(line, i * 10_000));
  assert.equal(transitions.filter(Boolean).length, 1);
  assert.deepEqual(changes, [], 'recognising the current programme must keep its Editor and clip history');
  assert.equal(c.profile(), 'football');
  assert.equal(c.heardFootball(), true);
  assert.equal(c.active(), null);
  assert.deepEqual(c.speechHints(), []);
  // The first chat line the owner typed on 8 December 2026 then supplies the names.
  c.observe('AVFC vsPSG');
  assert.equal(c.active().title, 'AVFC v PSG');
  assert.equal(c.heardFootball(), false);
  assert.deepEqual(changes, ['football']);
});

test('what the host declared is never overridden by what is heard, and another room starts again', () => {
  const { controller: c, changes, state } = harness();
  c.observe('We’re watching the film The Long Field');
  commentary.forEach((line, i) => c.hear(line, i * 10_000));
  assert.equal(c.profile(), 'drama');
  assert.deepEqual(changes, ['drama']);
  const next = harness();
  commentary.forEach((line, i) => next.controller.hear(line, i * 10_000));
  assert.equal(next.controller.profile(), 'football');
  next.state.scope = { ...next.state.scope, sourceKey: 'another' };
  assert.equal(next.controller.profile(), 'general');
  state.scope = null;
  assert.equal(c.hear(commentary[0], 0), false);
});

test('switching capture clears inferred football and preserves the host declaration', () => {
  const { controller: c } = harness();
  commentary.forEach((line, i) => c.hear(line, i * 10_000));
  assert.equal(c.profile(), 'football');
  c.resetSpeech();
  assert.equal(c.profile(), 'general');
  c.observe('We’re watching the film The Long Field');
  c.resetSpeech();
  assert.equal(c.profile(), 'drama');
});

test('bare names stay provisional until live commentary or a football competition supports them', () => {
  for (const host of [['Union v Rangers','UEFA Champions League'],['UEFA Champions League','Union v Rangers']]){
    const {controller:c}=harness();
    c.observe(host[0]);assert.equal(c.profile(),'general');assert.equal(c.active(),null);
    c.observe(host[1]);assert.equal(c.active().title,'Union v Rangers');
    assert.equal(c.active().competition,'UEFA Champions League');
  }
  const {controller:c, changes}=harness();
  c.observe('Union v Rangers');
  c.observe('The Champions League');assert.equal(c.profile(),'general');
  commentary.forEach((line,i)=>c.hear(line,i*10000));
  assert.equal(c.active().title,'Union v Rangers');assert.deepEqual(changes,[]);
  c.resetSpeech();assert.equal(c.profile(),'general');assert.equal(c.active(),null);
});

test('an explicitly football room can corroborate its own host fixture; stale evidence and another sport cannot', () => {
  const {controller:c,state}=harness();state.scope.roomTitle='European Football Night Watch along';
  assert.equal(c.profile(),'general');
  c.observe('Rugby World Cup: England v Wales');assert.equal(c.profile(),'general');
  c.observe('Arsenal vs Real Madrid');assert.equal(c.active().title,'Arsenal v Real Madrid');
  const other=harness();
  other.state.scope.roomTitle='American Football Night';other.controller.observe('Union v Rangers');
  assert.equal(other.controller.profile(),'general');
  other.controller.resetSpeech();other.controller.observe('UEFA Champions League');
  assert.equal(other.controller.profile(),'general');
  other.controller.observe('Drama: Ford v Ferrari');assert.equal(other.controller.profile(),'drama');
});

test('a hockey penalty corner and a character recalling a former match do not establish live football', () => {
  for(const lines of [
    ['The goalkeeper saves that shot at the near post.', 'The midfielder passes it round the defending player. Here comes a penalty corner.', 'The defender clears it off the line. That was a certain goal.'],
    ['I used to be a goalkeeper before the accident. Miss that clean sheet.', 'We used to score from a free kick, you know. Send the striker on.', 'Remember the corner? My header hit the crossbar. That was my last match.']
  ]){
    const c=createFootballSpeech();feed(c,lines);assert.equal(c.concluded(),false);
  }
});

test('a conflicting room title blocks automatic football but its host can still declare a change', () => {
  for(const [title,line] of [['European handball night','PSG v Real Madrid'],['Football documentary','Arsenal v Chelsea']]){
    const {controller:c,state}=harness();state.scope.roomTitle=title;
    c.observe(line);c.observe('UEFA Champions League');
    commentary.forEach((words,i)=>c.hear(words,i*10000));
    assert.equal(c.profile(),'general');assert.equal(c.active(),null);
    c.observe('Football: Arsenal v Chelsea');assert.equal(c.profile(),'football');
  }
  const {controller:c,state}=harness();
  commentary.forEach((words,i)=>c.hear(words,i*10000));assert.equal(c.profile(),'football');
  state.scope.roomTitle='Friday film night';assert.equal(c.profile(),'general');
});

test('tentative host names and unattended competitions expire after five minutes', t => {
  t.mock.timers.enable({apis:['Date'],now:Date.now()});
  for(const [first,second] of [['Union v Rangers','UEFA Champions League'],['UEFA Champions League','Union v Rangers']]){
    const {controller:c}=harness();c.observe(first);
    t.mock.timers.tick(5*60_000+1);c.observe(second);
    assert.equal(c.active(),null);assert.equal(c.profile(),'general');
  }
});

test('an explicitly labelled fixture starts football clipping without chat, speech or a programme lookup', () => {
  const {controller:c,state,changes}=harness();
  for (const title of ['Rovers vs United Football Review','North Town v Blue City – Football Highlights',
    'Football: town vs city','Soccer match — Rovers vsUnited']){
    state.scope.roomTitle=title;
    assert.equal(c.profile(),'football',title);
    assert.equal(c.active(),null,'the room title is not a programme declaration');
    assert.equal(c.heardFootball(),false);
    c.resetSpeech();
    assert.equal(c.profile(),'football');
  }
  assert.deepEqual(changes,[]);
  state.scope.roomTitle='Film night';
  assert.equal(c.profile(),'general');
  state.scope.roomTitle='United v City Football Review';
  c.observe('Drama: Ford v Ferrari');
  assert.equal(c.profile(),'drama','explicit host choice takes precedence');
  state.scope=null;
  assert.equal(c.profile(),'general');
});

test('the room title needs both a fixture and an unambiguous football label', () => {
  const {controller:c,state}=harness();
  for(const title of ['Football Night','Football Review','United v City','Football: City v City',
    'North v South American Football','Football documentary: North v South','Football Manager: North v South',
    'Football: North vs South predictions','Rugby Football: North v South','Film: North v South Football Review']){
    state.scope.roomTitle=title;
    assert.equal(c.profile(),'general',title);
  }
});

test('a full replay between recognised clubs starts the local detector before the first spoken words',()=>{
  const {controller:c,state,changes}=harness();
  for(const title of ['Arsenal v Chelsea — Full Replay', 'Man U v Spurs - Full Match Replay',
    'Palace vs Liverpool: Match replay', 'Man City v PSG — Full Replay Test']){
    state.scope.roomTitle=title;
    assert.equal(c.profile(),'football',title);
    assert.equal(c.active(),null);
    assert.equal(c.heardFootball(),false);
  }
  assert.deepEqual(changes,[]);
  for(const title of ['Rovers v Town — Full Replay','A v Chelsea — Full Replay','Union v City — Match Replay',
    'England v Wales — Full Replay','PSG v Paris Saint-Germain — Full Replay',
    'Man U v Manchester United — Full Replay','Chelsea v Chelsea — Full Replay',
    'Spurs v Chelsea — Full Replay Predictions','Chelsea v Liverpool — Film Replay']){
    state.scope.roomTitle=title;
    assert.equal(c.profile(),'general',title);
  }
  state.scope.roomTitle='Chelsea vs Arsenal — Full Replay';
  c.observe('Drama: Ford v Ferrari');
  assert.equal(c.profile(),'drama');
});

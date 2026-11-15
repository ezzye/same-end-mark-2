import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {build}=createRequire(process.cwd()+'/package.json')('esbuild');
const built=await build({stdin:{contents:"export * from './src/editor-subedit';",resolveDir:process.cwd(),sourcefile:'editor-subedit-test.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {subedit,SUBEDIT_BANNED,dropClosingQuestion}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));

const post=(text,headline='Plain label here',kind='update')=>({kind,headline,text});
const prior=(text)=>({headline:'Earlier label',text});

test('a clean post returns no notes',()=>{
  assert.deepEqual(subedit(post('Okoro threads a pass through to Vance.')),[]);
});

test('explainer and quote kinds are exempt even when they would fail',()=>{
  const bad='What a game? Stay tuned?';
  assert.deepEqual(subedit(post(bad,'Why?','explainer')),[]);
  assert.deepEqual(subedit(post(bad,'Why?','quote')),[]);
  assert.notDeepEqual(subedit(post(bad,'Why?','update')),[]);
});

test('repeated opening checks the latest and the one before, not older posts',()=>{
  const note='Do not open with "okoro scores again" again; a recent post opened that way.';
  const t='Okoro scores again, and the lead doubles.';
  assert.deepEqual(subedit(post(t),[prior('Something else entirely.'),prior('Okoro, scores again! Wow.')]),[note]);
  assert.deepEqual(subedit(post(t),[prior('Okoro scores again at last.'),prior('Something else entirely.')]),[note]);
  assert.deepEqual(subedit(post(t),[prior('Okoro scores again at last.'),prior('Another one here.'),prior('Third different one.')]),[]);
  assert.deepEqual(subedit(post('Okoro scores.'),[prior('Okoro scores.')]),[]);
});

test('stock phrases are found in text and in headline',()=>{
  assert.deepEqual(subedit(post('Fans say it is time to buckle up for the finish.')),['Remove the stock phrase "buckle up".']);
  assert.deepEqual(subedit(post('A quiet finish.','Stay tuned for more')),['Remove the stock phrase "stay tuned".']);
});

test('stock phrases ignore case and punctuation but not word boundaries',()=>{
  assert.deepEqual(subedit(post('WHAT A GAME! Goals everywhere.')),['Remove the stock phrase "what a game".']);
  assert.deepEqual(subedit(post('The edge-of your seat finish, at the end of the day.')),['Remove the stock phrase "edge of your seat".','Remove the stock phrase "at the end of the day".']);
  assert.deepEqual(subedit(post('Whatever a game plan, stay tunedx and buckle upward.')),[]);
});

test('at most two stock-phrase notes are added, in list order',()=>{
  const notes=subedit(post('What a game, what a match, stay tuned and buckle up.'));
  assert.deepEqual(notes,['Remove the stock phrase "what a game".','Remove the stock phrase "what a match".']);
});

test('more than one question mark is flagged; one is not',()=>{
  assert.deepEqual(subedit(post('Who scores? Who saves?')),['Ask the room at most one question.']);
  assert.deepEqual(subedit(post('Who scores next? We will see.')),[]);
});

test('ending on a question after a question is flagged, otherwise not',()=>{
  const note='Do not end with a question; the previous post ended with one.';
  assert.deepEqual(subedit(post('Can they hold on?  '),[prior('Is it over? ')]),[note]);
  assert.deepEqual(subedit(post('Can they hold on?'),[prior('It is over.')]),[]);
  assert.deepEqual(subedit(post('They hold on.'),[prior('Is it over?')]),[]);
});

test('a question headline is flagged',()=>{
  assert.deepEqual(subedit(post('Okoro scores.','Who wins? ')),['The headline must not be a question.']);
  assert.deepEqual(subedit(post('Okoro scores.','Who wins')),[]);
});

test('a headline copying the first sentence is flagged ignoring case and punctuation',()=>{
  const note='The headline repeats the first sentence; make it a label, not a copy.';
  assert.deepEqual(subedit(post('Okoro scores late. Then more follows.','okoro SCORES, late!')),[note]);
  assert.deepEqual(subedit(post('Okoro scores late and wins. More.','Okoro scores late')),[]);
});

test('title-case headlines are flagged, sentence case and short ones pass',()=>{
  const body='Something else entirely happens here.';
  assert.deepEqual(subedit(post(body,'Okoro Threads Vance Through')),['Write the headline in sentence case.']);
  assert.deepEqual(subedit(post(body,'Okoro threads Vance through')),[]);
  assert.deepEqual(subedit(post(body,'Okoro Threads Vance')),[]);
});

test('name misspellings are flagged only where the rules say',()=>{
  const names=['Vance Okoro'];
  assert.deepEqual(subedit(post('Pass to Vanse inside.'),[],names),['Spell "Vance" as it was recognised, not "Vanse".']);
  assert.deepEqual(subedit(post('Pass to Vance inside.'),[],names),[]);
  assert.deepEqual(subedit(post('Vanse passes now.'),[],names),[]);
  assert.deepEqual(subedit(post('Done. Vanse passes now.'),[],names),[]);
  assert.deepEqual(subedit(post('Pass to vanse inside.'),[],names),[]);
  assert.deepEqual(subedit(post('Pass to Vonse inside.'),[],names),[]);
  assert.deepEqual(subedit(post('Pass inside.','Label with Vanse'),[],names),['Spell "Vance" as it was recognised, not "Vanse".']);
  assert.deepEqual(subedit(post('Then Vanse met Okora and Browm.'),[],['Vance','Okoro','Brown']).length,2);
});

test('at most four notes overall and each is one line of at most 160 characters',()=>{
  const notes=subedit(post('Okoro scores again. What a game? Stay tuned? Vanse.','Why?'),[prior('Okoro scores again?')],['Vance']);
  assert.equal(notes.length,4);
  for(const n of notes){assert.ok(n.length<=160);assert.ok(!/[\r\n]/.test(n));}
});

test('odd input does not throw',()=>{
  assert.doesNotThrow(()=>subedit({kind:'update',headline:5,text:null}));
  const r=subedit({kind:'update',headline:5,text:null},[null,5,'x',{headline:1,text:2}],[1,null,{},'Vance']);
  assert.ok(Array.isArray(r));
  assert.deepEqual(subedit(post('Fine text here.'),'abc',7),[]);
  assert.doesNotThrow(()=>subedit(undefined));
});

test('SUBEDIT_BANNED is frozen and has the specified list',()=>{
  assert.ok(Object.isFrozen(SUBEDIT_BANNED));
  assert.deepEqual([...SUBEDIT_BANNED],['what a game','what a match','the crowd goes wild','stay tuned','edge of your seat','edge of their seats','buckle up','you could not make it up','game of two halves','at the end of the day']);
});

test('dropClosingQuestion removes only a final question sentence', () => {
  assert.equal(dropClosingQuestion('Okoro scores. Did you see that coming?'), 'Okoro scores.');
  assert.equal(dropClosingQuestion('It is in! Halden lead.  Who called it? '), 'It is in! Halden lead.');
  assert.equal(dropClosingQuestion('Okoro scores from distance.'), 'Okoro scores from distance.');
  assert.equal(dropClosingQuestion('Was that a penalty?'), 'Was that a penalty?', 'a post that is only a question is left alone');
  assert.equal(dropClosingQuestion('Is it in? It is.'), 'Is it in? It is.', 'a question in the middle stays');
  assert.equal(dropClosingQuestion(undefined), '');
});

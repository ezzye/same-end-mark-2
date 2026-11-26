import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';

const bundle=await build({stdin:{contents:`
  export * from './src/programme-still-caption';
  export {validProgrammeStillCaption} from './src/programme-still-contract';
`,resolveDir:process.cwd()},bundle:true,format:'esm',write:false});
const {reportingPhotoCaption,programmeStillCaption,programmeStillScoreAt,programmeStillSpeechText,programmeStillTeamsAt,validProgrammeStillCaption}=
  await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));

const at=56_340;
const score={home:'ESP',away:'ENG',homeGoals:0,awayGoals:2};
const title='Spain v England';
const football={title,football:true};
const speech=(text,startMs=at-1_700,endMs=at+300)=>({text,startMs,endMs});
const reading=(sampleMonoMs,clock,extra={})=>({score,clock,sampleMonoMs,confirmed:true,atMs:1_700_000_000_000+sampleMonoMs,...extra});
const garbledHandball='There was claiming a handball against the Manchester City man.';

test('a football caption combines the selected fixture with grounded play and an attributed scoreboard reading',()=>{
  const caption=programmeStillCaption([
    speech('Okay, Virgil.'),
    speech('The goalkeeper tips the ball over the bar!',at-2_900,at-500),
  ],at,{...football,score,clock:'56:54'});
  assert.equal(caption,'Spain v England. The commentator described the goalkeeper tipping the ball over the bar. Just before the photo, the scoreboard read ESP 0–2 ENG at 56:54 on the match clock.');
});

test('drops a copied football sentence and retains grounded context',()=>{
  const words='The defender gets a foot to the ball before the striker can shoot.';
  assert.equal(programmeStillCaption([
    speech(garbledHandball),
    speech(words,at-3_000,at-750),
  ],at,football),'Spain v England. The commentary mentioned a possible handball.');
});

test('reports a clear handball topic without repeating the malformed sentence, team or decision',()=>{
  assert.equal(programmeStillCaption([speech(garbledHandball)],at,{...football,score}),
    'Spain v England. The commentary mentioned a possible handball. Just before the photo, the scoreboard read ESP 0–2 ENG.');
  for(const earlier of ['On the replay now.','That was during last season.','No handball.']){
    assert.equal(programmeStillCaption([speech(earlier,at-2_000,at),speech(garbledHandball)],at,football),
      'A photo from Spain v England.');
  }
});

test('recovers a clear corner call from noisy speech without forwarding uncertainty or names',()=>{
  for(const text of ['He wins the corner.','Still going, Belling him and he wins the corner. That’s good, that’s.']){
    assert.equal(programmeStillCaption([speech(text)],at,football),'Spain v England. The commentator called a corner.');
  }
  for(const text of ['He might win a corner.','Last season he won a corner.','He wins the corner?']){
    assert.equal(programmeStillCaption([speech(text)],at,football),'A photo from Spain v England.');
  }
  assert.equal(programmeStillCaption([speech('It’s a corner.'),speech('No, it’s a goal kick instead.',at+500,at+1_700)],at,football),
    'A photo from Spain v England.');
});

test('a fixture and a read score stand alone when nearby speech is filler, past, disputed, or incomplete',()=>{
  const expected='Spain v England. Just before the photo, the scoreboard read ESP 0–2 ENG.';
  for(const text of [
    'Okay, Virgil.',
    'Manchester City and then the handball it wasn’t, he did with, on the.',
    'It’s a goal? I think it might be.',
    'What a goal last season for Cape Verde. Colombia were level at the break.',
    'Here is another look. The goalkeeper tips the ball over the bar.',
    'He gets there first.',
    'The shot goes to the',
    '[Crowd cheering]',
  ])assert.equal(programmeStillCaption([speech(text)],at,{...football,score}),expected,text);
});

test('an adjacent correction vetoes a goal or penalty call before the photo is sent',()=>{
  for(const [call,correction] of [
    ['It’s a goal.','No goal. The offside flag goes up.'],
    ['That’s a penalty.','No, never a penalty.'],
    ['The referee gives a penalty.','VAR review.'],
  ]){
    const caption=programmeStillCaption([speech(call),speech(correction,at+500,at+1_700)],at,football);
    assert.doesNotMatch(caption,/called a goal|penalty had been awarded|gives a penalty/i);
  }
  assert.equal(programmeStillCaption([speech('The referee points to the spot.')],at,football),
    'Spain v England. The commentator said a penalty had been awarded.');
});

test('speech source timestamps bound caption evidence independently of recognition arrival time',()=>{
  const text='What a save!';
  assert.equal(programmeStillCaption([
    speech(text,at-9_000,at-3_001),
    speech(text,at+2_001,at+3_000),
    speech(text,at-10_001,at+100),
  ],at,football),'A photo from Spain v England.');
  assert.equal(programmeStillCaption([speech(text,at+1_000,at+2_500)],at,football),
    'Spain v England. The commentator described a save.');
  assert.equal(programmeStillCaption([speech('The ball is in midfield. It’s a goal!',at+1_900,at+11_900)],at,football),
    'A photo from Spain v England.');
});

test('nearby explicit replay or overturned calls veto otherwise eligible football lines',()=>{
  for(const [call,correction] of [
    ['The midfielder wins a corner.','Goal kick instead.'],
    ['What a brilliant goal!','The flag was up.'],
    ['The goalkeeper makes a great save.','Here is another look at yesterday’s match.'],
  ]){
    assert.equal(programmeStillCaption([speech(call),speech(correction,at+500,at+1_700)],at,{...football,score}),
      'Spain v England. Just before the photo, the scoreboard read ESP 0–2 ENG.');
  }
});

test('football notes identify complete familiar fixture names but do not publish private notes',()=>{
  assert.equal(programmeStillCaption([],at,{football:true,fixtureNote:'Spain v England'}),'A photo from Spain v England.');
  for(const note of ['Spain v England call me after', 'Spain v England. Password: example', 'Alice v Bob', 'My secret notes v Another private note']){
    assert.equal(programmeStillCaption([],at,{football:true,fixtureNote:note}),'A photo from the shared football coverage.');
  }
  assert.equal(programmeStillCaption([],at,{football:false,fixtureNote:'Spain v England'}),'A photo from the shared programme.');
});

test('a clearly different on-screen matchup disqualifies the local title while unknown code mappings stay unknown',()=>{
  const expected='Just before the photo, the scoreboard read ESP 0–2 ENG.';
  for(const context of [
    {title:'Liverpool v Manchester City'},
    {title:'Our Saturday football',teams:['Liverpool','Manchester City']},
    {title:'LIV v MCI'},
    {fixtureNote:'France v Germany'},
  ])assert.equal(programmeStillCaption([],at,{...context,football:true,score}),expected);
  assert.equal(programmeStillCaption([],at,{...football,score:{...score,home:'COL',away:'CPV'}}),
    'Just before the photo, the scoreboard read COL 0–2 CPV.');
  assert.equal(programmeStillCaption([],at,{...football,score:{...score,home:'SPA'}}),
    'Spain v England. Just before the photo, the scoreboard read SPA 0–2 ENG.');
});

test('general programme captions use confirmed context without copying speech or guessing what is visible',()=>{
  assert.equal(programmeStillCaption([speech('Watch the circle move across the board.')],at),
    'A photo from the shared programme.');
  assert.equal(programmeStillCaption([speech('Okay, Virgil.')],at,{title:'The night train'}),
    'A photo from The night train.');
  assert.equal(programmeStillCaption([],at),'A photo from the shared programme.');
  assert.equal(programmeStillSpeechText('[music]'), '');
  assert.equal(programmeStillSpeechText('Order now. Terms and conditions apply.'), '');
  assert.equal(programmeStillSpeechText('[crowd] The goalkeeper gathers the ball.'),'The goalkeeper gathers the ball.');
});

test('photo captions satisfy text and UTF-8 protocol limits without cutting a sentence',()=>{
  const label='界'.repeat(240);
  const words='The '+('界'.repeat(25)+' ').repeat(7)+'train is here.';
  const caption=programmeStillCaption([speech(words)],at,{title:label});
  assert.equal(caption,'A photo from '+label+'.');
  assert.ok(validProgrammeStillCaption(caption));
  assert.ok(Buffer.byteLength(caption)<1800);
  assert.equal(programmeStillCaption([],at,{title:'界'.repeat(241)}),'A photo from the shared programme.');
  assert.equal(programmeStillCaption([],at,{title:'The\u202enight train'}),'A photo from the shared programme.');
});

test('the latest confirmed pre-shutter scoreboard supplies an observed clock without extrapolation',()=>{
  const history=[reading(42_000,'56:42',{confirmed:false}),reading(54_000,'56:54'),reading(67_000,'57:07',{score:{...score,homeGoals:1}})];
  assert.deepEqual(programmeStillScoreAt(history,at,30_000),{score,clock:'56:54'});
  assert.deepEqual(programmeStillScoreAt([reading(51_000),reading(54_000)],at,30_000),{score});
  assert.deepEqual(programmeStillScoreAt([reading(53_900,'56:54'),reading(54_000,'56:54')],at,30_000),{score});
});

test('stale, future, ineligible-source, corrected, and replay-like OCR readings cannot supply match details',()=>{
  assert.equal(programmeStillScoreAt([reading(44_339,'56:54')],at,30_000),undefined);
  assert.equal(programmeStillScoreAt([reading(at+1,'56:54')],at,30_000),undefined);
  assert.equal(programmeStillScoreAt([reading(54_000,'56:54')],at,55_000),undefined);
  assert.equal(programmeStillScoreAt([reading(51_000,'56:51'),reading(54_000,'56:54')],at,52_000),undefined);
  assert.deepEqual(programmeStillScoreAt([reading(54_000,'56:54',{confirmed:false})],at,30_000),{score:null});
  assert.deepEqual(programmeStillScoreAt([reading(50_000,'56:54'),reading(55_000,'56:52')],at,30_000),{score:null});
  assert.deepEqual(programmeStillScoreAt([
    reading(51_000,'56:51'),reading(54_000,'56:54'),
    reading(at+1,'56:57',{score:{...score,homeGoals:1},confirmed:false}),
  ],at,30_000),{score:null});
});

test('blank or ambiguous OCR near either side of the shutter vetoes earlier confirmed evidence',()=>{
  const pair=[reading(49_000,'56:49'),reading(53_000,'56:53')];
  const missing={score:undefined,confirmed:false};
  assert.deepEqual(programmeStillScoreAt([reading(42_000,'56:42'),reading(49_000,'56:49'),reading(at-3_500,undefined,missing)],at,30_000),{score:null});
  assert.deepEqual(programmeStillScoreAt([...pair,reading(at-50,undefined,missing)],at,30_000),{score:null});
  assert.deepEqual(programmeStillScoreAt([...pair,reading(at+50,undefined,missing)],at,30_000),{score:null});
  assert.deepEqual(programmeStillScoreAt([...pair,reading(at+3_001,undefined,missing)],at,30_000),{score,clock:'56:53'});
});

test('a missing score graphic can use corroborated earlier labels without repeating its score or clock',()=>{
  const history=[
    reading(27_000,'51:04',{confirmed:false}),
    reading(31_000,'51:08'),
    reading(at-20,undefined,{score:undefined,confirmed:false}),
  ];
  const prior=programmeStillTeamsAt(history,at,0);
  assert.deepEqual(prior,{priorTeams:['ESP','ENG']});
  const earlier='Earlier in this broadcast, the scoreboard listed ESP and ENG.';
  assert.equal(programmeStillCaption([speech('Okay, Virgil.')],at,{football:true,...prior}),earlier);
  assert.equal(programmeStillCaption([speech('He wins the corner.')],at,{football:true,...prior}),
    'The commentator called a corner. '+earlier);
  assert.equal(programmeStillCaption([],at,{...football,...prior}),'A photo from Spain v England.');
  assert.equal(programmeStillCaption([],at,{football:true,score,...prior}),'Just before the photo, the scoreboard read ESP 0–2 ENG.');
  assert.equal(programmeStillCaption([],at,prior),'A photo from the shared programme.');
});

test('prior team labels expire and require two source-local pre-shutter readings',()=>{
  const first=reading(25_000,'51:04',{confirmed:false}),second=reading(30_000,'51:09');
  assert.equal(programmeStillTeamsAt([first,second],100_001,0),undefined);
  assert.equal(programmeStillTeamsAt([first,second],at,27_000),undefined);
  assert.equal(programmeStillTeamsAt([first,second],at,at+1),undefined);
  assert.equal(programmeStillTeamsAt([first,reading(at+10,'51:12')],at,0)?.priorTeams,null);
  assert.deepEqual(programmeStillTeamsAt([first,second,reading(at-10,'51:29',{score:{...score,awayGoals:3},confirmed:false})],at,0),{
    priorTeams:['ESP','ENG'],
  });
});

test('a competing scoreboard pairing vetoes earlier identity despite a blank frame',()=>{
  const pair=[reading(27_000,'51:04'),reading(31_000,'51:08')];
  const other=reading(at+10,'14:18',{score:{home:'COL',away:'CPV',homeGoals:0,awayGoals:0},confirmed:false});
  const prior=programmeStillTeamsAt([...pair,other],at,0);
  assert.deepEqual(prior,{priorTeams:null});
  assert.equal(programmeStillCaption([],at,{football:true,...prior}),'A photo from the shared football coverage.');
});

test('old signed captions retain the programme and confirmed score without their raw excerpt',()=>{
 const legacy='Spain v England. The commentator said, “The defender gets a foot to the ball.” Just before the photo, the scoreboard read ESP 0–2 ENG.';
 assert.equal(reportingPhotoCaption(legacy),'Spain v England. Just before the photo, the scoreboard read ESP 0–2 ENG.');
 assert.equal(reportingPhotoCaption('In the programme, someone said, “The last train is coming.”'),'A photo from the shared programme.');
 assert.equal(reportingPhotoCaption('Spain v England. The commentator called a corner.'),'Spain v England. The commentator called a corner.');
});

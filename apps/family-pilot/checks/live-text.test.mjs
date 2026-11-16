import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
import {editorPrompt,editorCaptionPrompt} from '../editor-prompts.mjs';
const b=await build({stdin:{contents:"export * from './src/editor-subedit.ts';export * from './src/score-line.ts';export * from './src/editor-context.ts'",resolveDir:process.cwd(),loader:'ts'},bundle:true,format:'esm',platform:'node',write:false});
const {subedit,LIVE_TEXT_MAX,scoreLine,withScoreLine,splitScoreLine,scoreSampleForEvent,editorStory}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
const good='Spain work the ball into the box and the cross is cleared at the near post. It drops to a midfielder on the edge of the area, who lifts his shot over the bar. The speakers think England were lucky to get away with it.';
const live=(text,kind='update')=>subedit({kind,headline:'A chance goes over',text},[],[],{liveText:true});

test('the Editor is told to write live text from the transcript, not to pass it through',()=>{
 for(const profile of ['football','general']){const p=editorPrompt(profile);
  assert.match(p,/Write live text, not a transcript\./);assert.match(p,/a single accurate sentence is better/);assert.match(p,/never print the garble/);assert.match(p,/Never state a numerical score yourself/);
  assert.match(p,/Repair the grammar and ordinary words of garbled speech when you write/);assert.doesNotMatch(p,/Never silently repair garbled speech/);assert.match(p,/never guess a person, team, role or score/);
  assert.match(p,/The room reads your posts instead of the raw transcript/);}
 assert.match(editorCaptionPrompt('football'),/Never silently repair garbled speech/,'captions keep the stricter rule');
});

test('live-text sub-editing asks for complete sentences without padding',()=>{
 assert.deepEqual(live(good),[]);assert.equal(LIVE_TEXT_MAX,340);
 assert.deepEqual(live('Spain have the ball.'),[],'a short supported sentence does not prompt padding');
 assert.match(live('A fine save from the Fenwick goalkeeper, whose fingertips turn the ball over the bar.').join(' '),/main clause a finite verb/);
 assert.match(live('A fine save from the Fenwick goalkeeper, fingertips turning the ball over the bar.').join(' '),/main clause a finite verb/);
 assert.deepEqual(live('A fine save from the Fenwick goalkeeper, whose fingertips turn the ball over the bar, keeps the score level.'),[]);
 assert.deepEqual(live('The Fenwick goalkeeper makes a fine save, turning the ball over the bar.'),[]);
 assert.match(live('walking past where the basket and the ropes are. The crew go to collect the').join(' '),/stops mid-sentence/);
 assert.match(live('the way they started it. England have settled quickly and are keeping the ball well in midfield, which is exactly what the speakers hoped to see from them tonight.').join(' '),/reads as a fragment/);
 assert.match(live('[NOISE] Spain keep the ball for a long spell in the England half. >> England sit deep and wait, and the speakers say the home side will be happy with that for now.').join(' '),/speech-recognition markers/);
 assert.match(live((good+' ').repeat(2)).join(' '),/under 340 characters/);
 assert.deepEqual(live(good+' Did anyone see that coming?'),[],'a closing question does not count against the copy');
 assert.deepEqual(live('Correction: it was a corner.','correction'),[],'a correction is the speakers\' own words');
 assert.deepEqual(subedit({kind:'update',headline:'A chance goes over',text:'Spain have the ball.'}),[],'the rules apply only where the desk asks for them');
 assert.deepEqual(subedit({kind:'quote',headline:'x',text:'Short.'},[],[],{liveText:true}),[]);
});

test('the score line is the app\'s, comes only from a screen reading, and fits the signed limit or is left off',()=>{
 const reading={score:{home:'ESP',homeGoals:0,away:'ENG',awayGoals:0},clock:'8:42'};
 assert.equal(scoreLine(reading),'Score on screen: ESP 0–0 ENG (8:42).');assert.equal(scoreLine({score:reading.score}),'Score on screen: ESP 0–0 ENG.');
 for(const bad of [undefined,{},{clock:'8:42'},{score:{home:'Spain',homeGoals:0,away:'ENG',awayGoals:0}},{score:{home:'ESP',homeGoals:25,away:'ENG',awayGoals:0}},{score:{home:'ESP',homeGoals:1.5,away:'ENG',awayGoals:0}}])assert.equal(scoreLine(bad),'');
 assert.equal(scoreLine({score:reading.score,clock:'<b>'}),'Score on screen: ESP 0–0 ENG.');
 const timed=scoreLine({...reading,atMs:Date.UTC(2026,10,16,12,34,56)});assert.equal(timed,'OCR 12:34 UTC, may err/replay: ESP 0–0 ENG (8:42).');
 assert.deepEqual(splitScoreLine(withScoreLine(good,timed)),{body:good,score:'ESP 0–0 ENG',clock:'8:42',sampleTime:'12:34 UTC'});
 assert.notEqual(withScoreLine('x'.repeat(339)+'.',timed),'x'.repeat(339)+'.','compact provenance fits a 340-character post');
 const post=withScoreLine(good,scoreLine(reading));assert.equal(post,good+' Score on screen: ESP 0–0 ENG (8:42).');assert(post.length<=400);
 assert.deepEqual(splitScoreLine(post),{body:good,score:'ESP 0–0 ENG',clock:'8:42'});assert.deepEqual(splitScoreLine(good),{body:good});
 assert.equal(withScoreLine(post,scoreLine(reading)),post,'never added twice');assert.equal(withScoreLine('x'.repeat(380)+'.',scoreLine(reading)),'x'.repeat(380)+'.','too long: the copy wins');
 assert.equal(withScoreLine('',scoreLine(reading)),'');assert.equal(withScoreLine(good,''),good);
 assert.deepEqual(splitScoreLine(good+' Score on screen: Spain 2–0 England.'),{body:good+' Score on screen: Spain 2–0 England.'},'only the app\'s exact form is treated as a score line');
 const entry={id:'p',version:'semk2-commentary/2',kind:'update',headline:'A chance goes over',text:post,withdrawn:false,edited:false,updated:false,revision:0};
 assert.equal(editorStory([entry],()=>'current')[0].text,good,'the running order sent back to the model never carries the score');
});

test('delayed post uses a confirmed event-time frame and rejects score transitions',()=>{
 const p={recordingId:'r',startMs:20000,endMs:25000,uncertaintyMs:1000};
 const score={home:'HAL',homeGoals:1,away:'MAR',awayGoals:0},a={sampleMonoMs:23000,atMs:1000,confirmed:true,score};
 assert.equal(scoreSampleForEvent([a],121000,0,'r',[p]),a,'two-minute provider delay uses the event sample');
 assert.equal(scoreSampleForEvent([{...a,sampleMonoMs:25000}],121000,0,'r',[p]),undefined,'a later frame cannot be assigned');
 assert.equal(scoreSampleForEvent([a],121000,0,'other',[p]),undefined);assert.equal(scoreSampleForEvent([a],121000,0,'r',[p,undefined]),undefined);assert.equal(scoreSampleForEvent([a],400000,0,'r',[p]),undefined);
 const changed={...a,sampleMonoMs:26000,confirmed:false,score:{...score,homeGoals:2}};
 assert.equal(scoreSampleForEvent([a,changed],121000,0,'r',[p]),undefined,'even an unconfirmed change makes the event ambiguous');
});


test('a new host starts with transcript, DeepSeek and disclosed screen scoring enabled',async()=>{
 const html=await readFile('index.html','utf8');
 for(const id of ['entry-transcript','transcript-opt-in','entry-commentary','commentary-opt-in','entry-score','screen-reading-opt-in']){
  const label=html.match(new RegExp('<label><input id="'+id+'"[^>]*>[^<]*</label>'))?.[0];
  assert.ok(label,id);assert.match(label,/<input[^>]*\bchecked\b/);if(id.includes('score')||id==='screen-reading-opt-in')assert.match(label,/score in Editor posts/);
 }
 assert.doesNotMatch(html,/reaches the room only if you post it yourself/);
});

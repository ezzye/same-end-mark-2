import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
import {editorPrompt,editorCaptionPrompt} from '../editor-prompts.mjs';
const b=await build({stdin:{contents:"export * from './src/editor-subedit.ts';export * from './src/score-line.ts';export * from './src/editor-context.ts'",resolveDir:process.cwd(),loader:'ts'},bundle:true,format:'esm',platform:'node',write:false});
const {subedit,LIVE_TEXT_MAX,scoreLine,withScoreLine,splitScoreLine,scoreSampleForEvent,editorStory}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
const good='Spain work the ball into the box and the cross is cleared at the near post. It drops to a midfielder on the edge of the area, who lifts his shot over the bar. The speakers think England were lucky to get away with it.';
const live=(text,kind='update')=>subedit({kind,headline:'A chance goes over',text},[],[],{liveText:true});

test('the Editor is told to write live text from the transcript, not to pass it through',()=>{
 for(const profile of ['football','general']){const p=editorPrompt(profile);
  assert.match(p,/Write live text, not a transcript\./);assert.match(p,/Write a full passage, not a single sentence\./);assert.match(p,/two or three short paragraphs, separated by a blank line, of about 90 to 180 words/);assert.match(p,/rather than padding/);assert.match(p,/at most 1,500 characters and 2,400 UTF-8 bytes/);assert.match(p,/never print the garble/);assert.match(p,/Never take a numerical score from the commentary alone/);
  assert.match(p,/Repair the grammar and ordinary words of garbled speech when you write/);assert.doesNotMatch(p,/Never silently repair garbled speech/);assert.match(p,/never guess a person, team, role or score/);
  assert.match(p,/The room reads your posts instead of the raw transcript/);}
 assert.match(editorCaptionPrompt('football'),/Never silently repair garbled speech/,'captions keep the stricter rule');
});

test('live-text sub-editing asks for complete sentences without padding',()=>{
 assert.deepEqual(live(good),[]);assert.equal(LIVE_TEXT_MAX,1400);
 const rich=(text,sourceWords)=>subedit({kind:'update',headline:'A chance goes over',text},[],[],{liveText:true,sourceWords});
 assert.match(rich('Spain have the ball.',120).join(' '),/Too thin for what was said\. Write a full passage of two or three short paragraphs/,'plenty was said, one sentence was written');
 assert.deepEqual(rich('Spain have the ball.',20),[],'little was said: a short post is right');
 assert.deepEqual(rich(good+'\n\n'+good,400),[],'two paragraphs separated by a blank line');
 assert.match(rich(good+'\n'+good,400).join(' '),/one blank line and use no other line breaks/);assert.match(rich(good+'\n\n\n'+good,400).join(' '),/one blank line/);
 assert.deepEqual(live('Spain have the ball.'),[],'a short supported sentence does not prompt padding');
 assert.match(live('A fine save from the Fenwick goalkeeper, whose fingertips turn the ball over the bar.').join(' '),/main clause a finite verb/);
 assert.match(live('A fine save from the Fenwick goalkeeper, fingertips turning the ball over the bar.').join(' '),/main clause a finite verb/);
 assert.deepEqual(live('A fine save from the Fenwick goalkeeper, whose fingertips turn the ball over the bar, keeps the score level.'),[]);
 assert.deepEqual(live('The Fenwick goalkeeper makes a fine save, turning the ball over the bar.'),[]);
 assert.match(live('walking past where the basket and the ropes are. The crew go to collect the').join(' '),/stops mid-sentence/);
 assert.match(live('the way they started it. England have settled quickly and are keeping the ball well in midfield, which is exactly what the speakers hoped to see from them tonight.').join(' '),/reads as a fragment/);
 assert.match(live('[NOISE] Spain keep the ball for a long spell in the England half. >> England sit deep and wait, and the speakers say the home side will be happy with that for now.').join(' '),/speech-recognition markers/);
 assert.match(live((good+' ').repeat(8)).join(' '),/under 1400 characters/);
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
 const timed=scoreLine({...reading,atMs:Date.UTC(2026,10,16,12,34,56)});assert.equal(timed,'Score on screen: ESP 0–0 ENG (8:42).');
 assert.deepEqual(splitScoreLine(withScoreLine(good,timed)),{body:good,score:'ESP 0–0 ENG',clock:'8:42'});assert.deepEqual(splitScoreLine(good+' OCR 12:34 UTC, may err/replay: ESP 0–0 ENG (8:42).'),{body:good,score:'ESP 0–0 ENG',clock:'8:42',sampleTime:'12:34 UTC'},'posts already in a room still split');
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

test('a passage of several paragraphs is a signed post of its own version; short posts keep the earlier one',async()=>{
 const {build}=await import('esbuild');
 const client=await build({stdin:{contents:"export * from './src/transcript-room.ts';export * from './src/authority.ts';export * from './src/commentary-room.ts';export * from './src/editor-context.ts';export * from './src/story-so-far.ts';export * from './src/desk-version.ts'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
 const m=await import('data:text/javascript;base64,'+Buffer.from(client.outputFiles[0].contents).toString('base64'));
 const source=await m.createSourceIdentity(),ctx=extra=>({roomId:'room',sourceKey:source.publicKey,privateKey:source.privateKey,current:()=>true,peers:()=>[],send:()=>true,changed(){},...extra});
 const transcripts=m.createTranscriptRoom();transcripts.attach(ctx({}));const heard=await transcripts.publish('The referee points to the spot after a tangle in the area.',1000,5000);
 const host=m.createCommentaryRoom(()=>{});host.attach(ctx({transcripts:()=>transcripts.list()}));
 const para='The referee points to the spot after a tangle in the area, and the home side have a penalty. The speakers think the decision is the right one and say the defender had hold of his man for a long time before the whistle went.';
 const passage=[para,para.replace('The referee','Earlier the referee'),para.replace('The referee','In the end the referee')].join('\n\n'),evidence=[{id:heard.id,revision:0,quote:'points to the spot'}];
 assert(passage.length>400&&passage.length<=1500);
 await host.publish({kind:'key-moment',headline:'Penalty given',significance:3,text:passage,evidence,model:'deepseek-flash'},transcripts.list(),()=>true);const long=host.list().at(-1);
 assert.equal(long.version,'semk2-commentary/3');assert.equal(long.text,passage);assert(m.isDeskVersion(long.version));
 await host.publish({kind:'update',headline:'Play goes on',significance:1,text:para,evidence,model:'deepseek-flash'},transcripts.list(),()=>true);const short=host.list().at(-1);
 assert.equal(short.version,'semk2-commentary/2','copy that fits the earlier format keeps it, so nothing changes for short posts');
 // A viewer accepts the passage, and refuses one that is too long, mislabelled or carrying the speakers' own words.
 assert.equal(m.validateCommentaryEntry(long,'room',source.publicKey).id,long.id);
 for(const bad of [{...long,text:'x'.repeat(1501)},{...long,text:para},{...long,kind:'quote'},{...long,kind:'explainer'},{...short,text:passage},{...long,version:'semk2-commentary/4'}])assert.throws(()=>m.validateCommentaryEntry(bad,'room',source.publicKey));
 // Everything that reads Editor posts treats the two versions alike.
 assert.deepEqual(m.storySoFar([long,short],()=>'current').map(p=>p.headline),['Penalty given']);
 const story=m.editorStory([long,short],()=>'current');assert.equal(story.length,2);assert(story[0].text.length<=400,'the running order carries the opening of a passage, not all of it');assert(para.startsWith(story[0].text.slice(0,60)));assert.match(story[0].text,/[.!?]$/);
});

test('the gist standard accepts a full passage the strict standard would replace, and still refuses an invented decisive event',async()=>{
 const {createDeepseekCommentary}=await import('../deepseek-commentary.mjs');
 const lines=['England press high and win the ball back in the Spanish half.','An early ball goes into the box and the goalkeeper gathers it.','The England fans can be heard louder than anybody else right now.'];
 const transcripts=lines.map((text,i)=>({id:'g'+i,revision:0,text,startMs:i*9000,endMs:i*9000+8000}));
 const passage='England are pressing high and winning the ball back in the Spanish half, and the home side are being made to work.\n\nAn early ball is sent into the box and the goalkeeper gathers it. The move comes to nothing, but the intent is clear from the visitors.\n\nIn the stands the England fans are making themselves heard above everyone else.';
 const model={kind:'update',headline:'England press and probe',text:passage,significance:2,evidence:[{ref:'1',quote:'England press high and win the ball back'}],notes:[],explain:'',revises:''};
 const reply=content=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(content)}}]}),{status:200});
 const run=(standard,verdict,seen=[])=>createDeepseekCommentary({apiKey:'k',timeoutMs:1000,standard,fetchImpl:async()=>reply(model),entailmentCheck:async input=>{seen.push(input);return {supported:verdict}}})({transcripts,purpose:'editor',freshRefs:[1,2,3],context:{brief:'',story:[],profile:'football'}});
 const seen=[];const accepted=await run('gist',true,seen);
 assert.equal(accepted.text,passage);assert.equal(accepted.headline,'England press and probe','the Editor\'s headline is kept');assert.equal(accepted.kind,'update');
 assert.deepEqual(seen[0].excerpts,lines,'the check reads the passage against everything said, not two short quotations');assert.equal(seen[0].sources,undefined);
 await assert.rejects(run('gist',false),{code:'COMMENTARY_POLICY'},'a passage the check rejects is refused, not replaced by raw transcript');
 const strict=await run('strict',true);assert.notEqual(strict.headline,'England press and probe','the strict standard is unchanged where a caller asks for it');
 assert.throws(()=>createDeepseekCommentary({apiKey:'k',standard:'loose'}),{code:'COMMENTARY_CONFIG'});
 const text=await (await import('node:fs/promises')).readFile(new URL('../infra/ai-commentary.mjs',import.meta.url),'utf8');assert.match(text,/standard:process\.env\.EDITOR_STANDARD==='strict'\?'strict':'gist'/,'the deployed gateway uses the gist standard unless told otherwise');
});

test('each kind of programme names its most valuable moments, and the Editor marks them as key moments',async()=>{
 const {EDITOR_PROFILES,EDITOR_GLOSSARIES,EDITOR_VALUABLE_MOMENTS}=await import('../editor-glossary.mjs');
 assert.deepEqual(Object.keys(EDITOR_VALUABLE_MOMENTS).sort(),[...EDITOR_PROFILES].sort());
 const football=editorPrompt('football'),boxing=editorPrompt('boxing');
 assert.match(football,/"key-moment": the fresh excerpts clearly describe one of the moments this programme is watched for: a goal, a clear chance to score/);assert.match(football,/These moments get your fullest writing\./);
 assert.doesNotMatch(football,/notable \(a clear chance/,'a clear chance is no longer merely notable');
 assert.match(boxing,/The programme is boxing/);assert.match(boxing,/watched for: a knockdown, a knockout, a stoppage, a boxer badly hurt or in real trouble/);assert.doesNotMatch(boxing,/a goal, a clear chance|Describe football actions/);
 assert.match(boxing,/do not score the fight yourself/);
 for(const profile of EDITOR_PROFILES)assert(editorPrompt(profile).includes(EDITOR_VALUABLE_MOMENTS[profile].split(',')[0]),profile);
 assert(Object.keys(EDITOR_GLOSSARIES.boxing).length>=6);assert(EDITOR_GLOSSARIES.boxing.knockdown.match.includes('knockdown'));
});

test('what the sharer\'s screen shows reaches the Editor as context, and only that score may be written',async()=>{
 const {createDeepseekCommentary}=await import('../deepseek-commentary.mjs');const {validateEditorContext}=await import('../editor-contract.mjs');
 const {build}=await import('esbuild');const b2=await build({stdin:{contents:"export * from './src/screen-reading.ts';export * from './src/editor-context.ts'",resolveDir:process.cwd(),loader:'ts'},bundle:true,format:'esm',platform:'node',write:false});
 const {screenWords,composeEditorContext}=await import('data:text/javascript;base64,'+Buffer.from(b2.outputFiles[0].contents).toString('base64'));
 assert.equal(screenWords('UEFA NATIONS LEAGUE\n8:42 ESP 0-0 ENG  ||| x'),'UEFA NATIONS LEAGUE 8:42 ESP 0-0 ENG');assert.equal(screenWords('| . ~ x q'),'');assert.equal(screenWords('ROUND 7 2:14 FURY v USYK').includes('ROUND 7'),true);assert(screenWords('WORD '.repeat(80)).length<=200);
 const screen='Scoreboard: ESP 0–1 ENG · clock 34:12. Words on screen: UEFA NATIONS LEAGUE';
 assert.equal(composeEditorContext({brief:'',story:[],profile:'football',screen}).context.screen,screen);assert.equal(composeEditorContext({brief:'',story:[],profile:'football',screen:''}).context.screen,undefined);
 assert.equal(composeEditorContext({brief:'',story:[],profile:'football',screen:'a\nb c'}).context.screen,'a b c','always one plain line');
 assert.throws(()=>validateEditorContext({brief:'',story:[],screen:'x'.repeat(301)}));assert.throws(()=>validateEditorContext({brief:'',story:[],screen:'two\nlines'}));
 assert.match(editorPrompt('football'),/"screen", when present, is text the sharer's computer has just read from the picture/);assert.match(editorPrompt('football'),/State a numerical score only when screen gives a Scoreboard/);
 const lines=['England take the lead through a header at the far post.','The away end is bouncing and the home crowd has gone quiet.'],transcripts=lines.map((text,i)=>({id:'s'+i,revision:0,text,startMs:i*9000,endMs:i*9000+8000}));
 const reply=content=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(content)}}]}),{status:200});
 let sent;const run=(text,ctxScreen)=>createDeepseekCommentary({apiKey:'k',timeoutMs:1000,standard:'gist',entailmentCheck:async()=>({supported:true}),fetchImpl:async(_u,o)=>{sent=JSON.parse(o.body);return reply({kind:'key-moment',headline:'England lead in Madrid',text,significance:3,evidence:[{ref:'1',quote:'England take the lead'}],notes:[],explain:'',revises:''})}})({transcripts,purpose:'editor',freshRefs:[1,2],context:{brief:'',story:[],profile:'football',...(ctxScreen?{screen:ctxScreen}:{})}});
 const ok=await run('England take the lead with a header at the far post, and it is 0-1 in Madrid. The away end is bouncing and the home crowd has gone quiet.',screen);
 assert.match(ok.text,/it is 0-1 in Madrid/);assert.equal(JSON.parse(sent.messages[1].content).screen,screen,'the screen line is sent beside the excerpts');
 assert.match((await run('England lead 1–0 after a header at the far post, and the away end is bouncing while the home crowd has gone quiet.',screen)).text,/1–0/,'either order of the same two numbers');
 await assert.rejects(run('England take the lead with a header, and it is 2-1 in Madrid. The away end is bouncing and the home crowd has gone quiet.',screen),{code:'COMMENTARY_POLICY'},'a score the screen does not show');
 await assert.rejects(run('England take the lead with a header, and it is 0-1 in Madrid. The away end is bouncing and the home crowd has gone quiet.',undefined),{code:'COMMENTARY_POLICY'},'no scoreboard, no score');
 await assert.rejects(run('England take the lead with a header, and it is 0-1 in Madrid. The away end is bouncing and the home crowd has gone quiet.','Words on screen: UEFA NATIONS LEAGUE 0-1'),{code:'COMMENTARY_POLICY'},'loose words on screen are not a scoreboard');
});

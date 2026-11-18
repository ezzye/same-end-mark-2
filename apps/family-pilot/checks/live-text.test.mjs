import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
import {editorPrompt,editorCaptionPrompt} from '../editor-prompts.mjs';
const b=await build({stdin:{contents:"export * from './src/editor-subedit.ts';export * from './src/score-line.ts';export * from './src/editor-context.ts'",resolveDir:process.cwd(),loader:'ts'},bundle:true,format:'esm',platform:'node',write:false});
const {subedit,LIVE_TEXT_MAX,scoreLine,withScoreLine,splitScoreLine,scoreSampleForEvent,editorStory}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
const good='Spain work the ball into the box and the cross is cleared at the near post. It drops to a midfielder on the edge of the area, who lifts his shot over the bar. The speakers think England were lucky to get away with it.';
const live=(text,kind='update')=>subedit({kind,headline:'A chance goes over',text},[],[],{liveText:true});

test('the Editor is told to write live text from the transcript, not to pass it through',()=>{
 for(const profile of ['football','general']){const p=editorPrompt(profile);
  assert.match(p,/Write live text, not a transcript\./);assert.match(p,/Choose its length to fit the distinct facts supported by the quotations you cite/);assert.match(p,/Never repeat the same action in different words to fill space/);assert.match(p,/do not merge separate actions/);assert.match(p,/at most 1,500 characters and 2,400 UTF-8 bytes/);assert.match(p,/never print the garble/);assert.match(p,/Never state a numerical score in the text or headline/);
  assert.match(p,/Repair the grammar and ordinary words of garbled speech when you write/);assert.doesNotMatch(p,/Never silently repair garbled speech/);assert.match(p,/never guess a person, team, role or score/);
  assert.match(p,/The room reads your posts instead of the raw transcript/);}
 assert.match(editorCaptionPrompt('football'),/Never silently repair garbled speech/,'captions keep the stricter rule');
});

test('live-text sub-editing asks for complete sentences without padding',()=>{
 assert.deepEqual(live(good),[]);assert.equal(LIVE_TEXT_MAX,1400);
 const rich=text=>subedit({kind:'update',headline:'A chance goes over',text},[],[],{liveText:true});
 assert.deepEqual(rich('Spain have the ball.'),[],'a short complete account is not forced longer by repeated source words');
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

test('a signed score sentence keeps order, provenance, limits and old formats',()=>{
 const reading={score:{home:'ESP',homeGoals:0,away:'ENG',awayGoals:1},clock:'8:42',atMs:Date.UTC(2026,10,16,12,34,56)};
 const line=scoreLine(reading);assert.equal(line,'At 12:34 UTC the scoreboard showed ESP 0–1 ENG with 8:42 on screen.');
 assert.equal(splitScoreLine('Existing text. '+line.replace('on screen','on the match clock')).clock,'8:42');
 const post=withScoreLine(good,line,1500,2400);assert.equal(post,good+' '+line);assert.equal(withScoreLine(post,line,1500,2400),post);
 assert.deepEqual(splitScoreLine(post),{body:good,score:'ESP 0–1 ENG',clock:'8:42',sampleTime:'12:34 UTC',prose:true});
 assert.deepEqual(splitScoreLine(good+' OCR 12:34 UTC, may err/replay: ESP 0–0 ENG (8:42).'),{body:good,score:'ESP 0–0 ENG',clock:'8:42',sampleTime:'12:34 UTC'});
 assert.equal(withScoreLine('x'.repeat(1490),line,1500,2400),'x'.repeat(1490));
 assert.equal(scoreLine({score:{...reading.score,homeGoals:20}}),'');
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
  assert.ok(label,id);assert.match(label,/<input[^>]*\bchecked\b/);if(id.includes('score')||id==='screen-reading-opt-in')assert.match(label,/Read the score or round for Editor posts and football highlights/);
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

test('the live-text verifier receives cited quotations and refusal falls back to source words',async()=>{
 const {createDeepseekCommentary}=await import('../deepseek-commentary.mjs');
 const lines=['England press high and win the ball back in the Spanish half.','An early ball goes into the box and the goalkeeper gathers it.','The England team is on the front foot.'];
 const transcripts=lines.map((text,i)=>({id:'g'+i,revision:0,text,startMs:i*9000,endMs:i*9000+8000}));
 const passage='England are pressing high and winning the ball back in the Spanish half, and the home side are being made to work.\n\nAn early ball is sent into the box and the goalkeeper gathers it. The move comes to nothing, but the intent is clear from the visitors.\n\nEngland are on the front foot.';
 const model={kind:'update',headline:'England press and probe',text:passage,significance:2,evidence:[{ref:'1',quote:'England press high and win the ball back'}],notes:[],explain:'',revises:''};
 const reply=content=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(content)}}]}),{status:200});
 const run=(standard,verdict,seen=[])=>createDeepseekCommentary({apiKey:'k',timeoutMs:1000,standard,fetchImpl:async()=>reply(model),entailmentCheck:async input=>{seen.push(input);return {supported:verdict}}})({transcripts,purpose:'editor',freshRefs:[1,2,3],context:{brief:'',story:[],profile:'football'}});
 const seen=[];const accepted=await run('gist',true,seen);
 assert.equal(accepted.text,passage);assert.equal(accepted.headline,'England press and probe','the Editor\'s headline is kept');assert.equal(accepted.kind,'update');
 assert.deepEqual(seen[0].sources,[{quote:model.evidence[0].quote,passage:lines[0]}],'the check sees the cited quote and its context, not uncited excerpts');assert.equal(seen[0].excerpts,undefined);
 const fallback=await run('gist',false);assert.equal(fallback.kind,'quote');assert.equal(fallback.text,lines[0]);assert.equal(fallback.evidence[0].quote,lines[0]);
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

test('only a structured scoreboard reaches the editor, and model scores are refused',async()=>{
 const {createDeepseekCommentary}=await import('../deepseek-commentary.mjs');const {validateEditorContext}=await import('../editor-contract.mjs');
 const screen='Scoreboard: ESP 0–1 ENG · clock 34:12.';
 assert.equal(validateEditorContext({brief:'',story:[],screen}).screen,screen);assert.equal(validateEditorContext({brief:'',story:[],screen:'Round: 7.'}).screen,'Round: 7.');
 for(const bad of ['Words on screen: private message','Scoreboard: ESP 0–1 ENG. Words on screen: private message','Scoreboard: ESP 99–1 ENG.','two\nlines'])assert.throws(()=>validateEditorContext({brief:'',story:[],screen:bad}));
 const lines=['England take the lead through a header at the far post.','The away end is bouncing and the home crowd has gone quiet.'],transcripts=lines.map((text,i)=>({id:'s'+i,revision:0,text,startMs:i*9000,endMs:i*9000+8000}));
 const reply=content=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(content)}}]}),{status:200});
 let sent;const run=(text,ctxScreen)=>createDeepseekCommentary({apiKey:'k',timeoutMs:1000,standard:'gist',entailmentCheck:async()=>({supported:true}),fetchImpl:async(_u,o)=>{sent=JSON.parse(o.body);return reply({kind:'key-moment',headline:'England lead',text,significance:3,evidence:[{ref:'1',quote:'England take the lead'}],notes:[],explain:'',revises:''})}})({transcripts,purpose:'editor',freshRefs:[1,2],context:{brief:'',story:[],profile:'football',...(ctxScreen?{screen:ctxScreen}:{})}});
 const plain='England take the lead through a header at the far post. The away end is bouncing and the home crowd has gone quiet.';
 await run(plain,screen);assert.equal(JSON.parse(sent.messages[1].content).screen,screen);
 await run(plain,undefined);assert.equal(JSON.parse(sent.messages[1].content).screen,undefined);
 for(const score of ['0-1','1–0','2-1'])await assert.rejects(run(`England lead ${score} after a header at the far post. The away end is bouncing and the home crowd has gone quiet.`,screen),{code:'COMMENTARY_POLICY'});
});

test('provider verification checks factual claims rather than accepting invented details',async()=>{
 const {createDeepseekCommentary}=await import('../deepseek-commentary.mjs');
 const calls=[],response=x=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(x)}}]}),{status:200});
 const transcripts=[{id:'s',revision:0,text:'England take the lead through a header.',startMs:0,endMs:8000}];
 const fetchImpl=async(_url,options)=>{const body=JSON.parse(options.body);calls.push(body);return calls.length===1?response({kind:'key-moment',headline:'England lead',text:'England take the lead through a header.',significance:3,evidence:[{ref:'1',quote:'England take the lead'}],notes:[],explain:'',revises:''}):response({supported:true});};
 await createDeepseekCommentary({apiKey:'fixture',timeoutMs:1000,standard:'gist',fetchImpl})({transcripts,purpose:'editor',freshRefs:[1],context:{brief:'',story:[],profile:'football',screen:'Scoreboard: ESP 0–1 ENG · clock 34:12.'}});
 assert.equal(calls.length,2);const check=calls[1].messages;assert.match(check[0].content,/never invent or infer actors/);assert.match(check[0].content,/unsupported, ambiguous or contradicted/);assert.deepEqual(JSON.parse(check[1].content).sources,[{quote:'England take the lead',passage:transcripts[0].text}]);assert.match(check[0].content,/never support for a claim absent from its quotation/);
});

test('invented audience reactions and questions fall back to complete fresh source words',async()=>{
 const {createDeepseekCommentary}=await import('../deepseek-commentary.mjs');
 const source='Blue beats the count and stands up. The fight continues.';
 const transcripts=[{id:'b',revision:0,text:source,startMs:0,endMs:8000}];
 const reply=x=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(x)}}]}),{status:200});
 for(const text of ['Blue beats the count. The room goes quiet.','Blue beats the count. The crowd erupts.','Blue beats the count. What did you make of it?']){
  const model={kind:'update',headline:'Blue rises',text,significance:2,evidence:[{ref:'1',quote:'Blue beats the count'}]};
  const result=await createDeepseekCommentary({apiKey:'fixture',standard:'gist',fetchImpl:async()=>reply(model)})({transcripts,purpose:'editor',freshRefs:[1],context:{brief:'',story:[],profile:'boxing'}});
  assert.equal(result.kind,'quote');assert.equal(result.text,source);assert.equal(result.evidence[0].quote,source);assert.equal(result.headline,'From the commentary');
 }
});

test('explicit fresh valuable moments retain action and outcome without promoting speculation, replay or reversals',async()=>{
 const {createDeepseekCommentary}=await import('../deepseek-commentary.mjs');
 const reply=x=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(x)}}]}),{status:200});
 const run=async(lines,profile)=>{const transcripts=lines.map((text,i)=>({id:'s'+i,revision:0,text,startMs:i*9000,endMs:i*9000+8000}));return createDeepseekCommentary({apiKey:'k',standard:'gist',fetchImpl:async()=>reply({kind:'update',headline:'Moment',text:'The room goes quiet.',significance:1,evidence:[{ref:'1',quote:lines[0].slice(0,20)}]})})({transcripts,purpose:'editor',freshRefs:[1,2],context:{brief:'',story:[],profile}})};
 const boxing=['The boxer in blue takes a right hand and goes down on one knee. The referee sends the boxer in red to a neutral corner.','Blue beats the count and stands up. The referee takes a look, then waves the two boxers back together. The fight continues.'];
 const chance=['The cross reaches the striker. He has a clear chance to equalise.','He sends it inches outside the far post. The chance has gone.'];
 for(const [lines,profile] of [[boxing,'boxing'],[chance,'football']]){const r=await run(lines,profile);assert.equal(r.kind,'key-moment');assert.equal(r.significance,3);assert.equal(r.text,lines.join(' '));assert.equal(r.evidence.length,2)}
 for(const bad of [['A replay shows a clear chance to equalise.','He sends it wide.'],['It is not a clear chance to equalise.','He sends it wide.'],['The ball is in the net.','No goal. The flag is up for offside.']]){const r=await run(bad,'football');assert.notEqual(r.kind,'key-moment')}
});

test('closing question is removed before checking and notebook notes retain source wording',async()=>{
 const {createDeepseekCommentary}=await import('../deepseek-commentary.mjs');
 const source='The home side exchange passes between their two centre backs.';
 const transcripts=[{id:'s',revision:0,text:source,startMs:0,endMs:8000}];
 const model={kind:'update',headline:'Home side pass',text:'The home side exchange passes between their two centre backs.\n\nWhat happens next?',significance:1,evidence:[{ref:'1',quote:source}],notes:[{op:'open',text:'exchange passes',ref:'1'},{op:'programme',text:'waiting for an opening',ref:'1'}]};
 const response=x=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(x)}}]}),{status:200});
 let checked;const result=await createDeepseekCommentary({apiKey:'k',standard:'gist',fetchImpl:async()=>response(model),entailmentCheck:async input=>{checked=input.text;return {supported:true}}})({transcripts,purpose:'editor',freshRefs:[1],context:{brief:'',story:[],profile:'football'}});
 assert.equal(checked,source);assert.equal(result.text,source);assert.deepEqual(result.notes,[{op:'open',text:'exchange passes',id:'s',revision:0}]);
});

test('restart and feelings are removed when sources establish only preparation and positioning',async()=>{
 const {createDeepseekCommentary}=await import('../deepseek-commentary.mjs');
 const lines=['The striker has a clear chance to equalise and meets the cross first time.','Her shot goes inches outside the far post, with no touch from the goalkeeper.','The goalkeeper prepares the goal kick. The visitors hold their shape near halfway.'];
 const transcripts=lines.map((text,i)=>({id:'s'+i,revision:0,text,startMs:i*9000,endMs:i*9000+8000}));
 const text='A clear chance to equalise ends with a shot inches outside the far post.\n\nPlay restarts with a goal kick, and the striker moves away. The visitors are content to stay organised. The goalkeeper prepares the goal kick.';
 const output={kind:'key-moment',headline:'Striker heads the cross wide',text,significance:3,evidence:[{ref:'1',quote:lines[0]},{ref:'2',quote:lines[1]}]};
 const reply=x=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(x)}}]}),{status:200});let checked;
 const result=await createDeepseekCommentary({apiKey:'k',standard:'gist',fetchImpl:async()=>reply(output),entailmentCheck:async input=>{checked=input.text;return {supported:true}}})({transcripts,purpose:'editor',freshRefs:[1,2,3],context:{brief:'',story:[],profile:'football'}});
 assert.doesNotMatch(checked,/restarts|content/);assert.match(checked,/prepares the goal kick/);assert.equal(result.text,checked);assert.equal(result.headline,'From the commentary');assert.equal(result.significance,3);
});

test('a sparse single source cannot be padded with invented play, while longer source material stays useful',async()=>{
 const {createDeepseekCommentary}=await import('../deepseek-commentary.mjs');
 const reply=x=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(x)}}]}),{status:200});
 const source='In this fictional match, Mara passes the ball to Joe on the left.';
 const text='Mara plays the ball out to Joe on the left side. The move is a simple one, a pass to feet wide on the left, and play carries on from there.';
 const model={kind:'update',headline:'Mara finds Joe on the left',text,significance:1,evidence:[{ref:'1',quote:source}],notes:[]};
 const segment={id:'event-a',revision:4,text:source,startMs:0,endMs:8000};let checkCalls=0,request;
 const run=async(transcripts,output)=>createDeepseekCommentary({apiKey:'fixture',standard:'gist',fetchImpl:async(_url,options)=>{request=JSON.parse(options.body);return reply(output)},entailmentCheck:async()=>{checkCalls++;return {supported:true}}})({transcripts,purpose:'editor',freshRefs:transcripts.map((_,i)=>i+1),context:{brief:'',story:[],profile:'football',screen:'Scoreboard: HAL 1–0 MAR · clock 34:12.'}});
 const paddedSentence=await run([segment],{...model,text:'Mara calmly plays a simple pass to Joe’s feet on the left.'});
 assert.equal(paddedSentence.text,source);assert.equal(paddedSentence.evidence[0].id,'event-a');assert.equal(checkCalls,0);
 const result=await run([segment],model);
 assert.equal(result.text,source);assert.equal(result.kind,'quote');assert.equal(result.headline,'From the commentary');
 assert.deepEqual(result.evidence,[{id:'event-a',revision:4,quote:source}]);assert.equal(checkCalls,0);
 assert.equal(JSON.parse(request.messages[1].content).screen,'Scoreboard: HAL 1–0 MAR · clock 34:12.');
 assert.doesNotMatch(result.text,/to feet|wide|carries on|1–0/);
 const second={id:'event-b',revision:0,text:'Joe controls the ball and passes back to Mara.',startMs:8001,endMs:16000};
 const richer='Mara passes to Joe on the left. Joe controls the ball and passes it back to Mara.';
 const longer=await run([segment,second],{...model,text:richer,evidence:[{ref:'1',quote:source},{ref:'2',quote:second.text}]});
 assert.equal(longer.text,richer);assert.equal(checkCalls,1);
 const longSource=source+' Joe controls the ball, sends it back to Mara, and the move continues along the left side before Joe receives it again.';
 const singleLong={...segment,text:longSource};const singleLongText='Mara passes to Joe on the left. Joe controls the ball and sends it back to Mara.';
 const longerSingle=await run([singleLong],{...model,text:singleLongText,evidence:[{ref:'1',quote:source}]});assert.equal(longerSingle.text,singleLongText);assert.equal(checkCalls,2);
 const concise='Mara passes the ball to Joe on the left.';
 const short=await run([segment],{...model,text:concise});assert.equal(short.text,concise);assert.equal(checkCalls,3);
 const goal='England take the lead through a header at the far post.';
 const goalPost=await run([{...segment,text:goal}],{kind:'key-moment',headline:'England lead',text:goal,significance:3,evidence:[{ref:'1',quote:goal}]});
 assert.equal(goalPost.kind,'key-moment');assert.equal(goalPost.significance,3);assert.equal(goalPost.text,goal);assert.equal(checkCalls,4);
 const correction='Correction: it was a corner, not a goal.';
 const corrected=await run([{...segment,text:correction}],{kind:'correction',headline:'Correction',text:correction,significance:2,evidence:[{ref:'1',quote:correction}]});
 assert.equal(corrected.kind,'correction');assert.equal(corrected.text,correction);assert.equal(corrected.evidence[0].id,'event-a');
});

test('one fresh clear chance and keeper save is a key moment even when the model labels it an update',async()=>{
 const {createDeepseekCommentary}=await import('../deepseek-commentary.mjs');
 const reply=x=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(x)}}]}),{status:200});
 const run=async text=>{const source={id:'chance',revision:3,text,startMs:0,endMs:8000};const model={kind:'update',headline:'Chance',text,significance:2,evidence:[{ref:'1',quote:text}]};return createDeepseekCommentary({apiKey:'fixture',standard:'gist',fetchImpl:async()=>reply(model),entailmentCheck:async()=>({supported:true})})({transcripts:[source],purpose:'editor',freshRefs:[1],context:{brief:'',story:[],profile:'football',screen:'Scoreboard: HAL 1–0 MAR · clock 34:12.'}})};
 const line='A clear chance to score and the keeper saves it.';const result=await run(line);
 assert.equal(result.kind,'key-moment');assert.equal(result.significance,3);assert.equal(result.text,line);assert.deepEqual(result.evidence,[{id:'chance',revision:3,quote:line}]);
 for(const text of ['A replay shows a clear chance to score and the keeper saves it.','It is not a clear chance to score and the keeper saves it.', 'A clear chance to score from a wide position.']){
  const result=await run(text);assert.notEqual(result.kind,'key-moment');
 }
});

test('near miss ranking follows cited fresh evidence and preserves meaningful skips',async()=>{
 const {createDeepseekCommentary}=await import('../deepseek-commentary.mjs');
 const reply=x=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(x)}}]}),{status:200});
 const line='Marr races clear and strikes the ball. It flashes just wide of the post.';
 const a={id:'chance',revision:0,text:line,startMs:1000,endMs:7000},b={id:'other',revision:0,text:'The goalkeeper holds the ball.',startMs:8000,endMs:10000};
 const invoke=(model,transcripts=[a],refs=[1],check=async()=>({supported:true}),story=[])=>createDeepseekCommentary({apiKey:'fixture',standard:'gist',fetchImpl:async()=>reply(model),entailmentCheck:check})({transcripts,purpose:'editor',freshRefs:refs,context:{brief:'',story,profile:'football'}});
 const output=(text,ref='1')=>({kind:'update',headline:'A chance',text,significance:2,evidence:[{ref,quote:ref==='1'?line:b.text}]});
 assert.equal((await invoke(output(line))).kind,'key-moment');
 const other=await invoke(output(b.text,'2'),[a,b],[1,2]);assert.notEqual(other.kind,'key-moment');assert(other.evidence.some(e=>e.id==='other'));
 let checked=0;const rejected=await invoke(output('Marr scores a stunning goal.'),[a],[1],async()=>{checked++;return {supported:false}});assert(checked>0);assert.equal(rejected.kind,'key-moment');assert.equal(rejected.text,line);
 const skip={kind:'update',headline:'',text:'',significance:1,evidence:[]};assert.equal((await invoke(skip)).text,'');
 for(const text of ['Jo breaks clear and shoots. The shot flies narrowly wide of the far post.','Mara runs through on goal and hits a shot just wide of the post.']){const source={...a,text};const model={kind:'quote',headline:'From the commentary',text,significance:1,evidence:[{ref:'1',quote:text}]};const r=await invoke(model,[source]);assert.equal(r.kind,'key-moment',text)}
 for(const text of ['No races clear and strikes the ball. It flashes just wide of the post.','If runs clear and hits the ball. It goes wide of the post.','If Marr races clear and strikes the ball. It flashes just wide of the post.','A replay shows Marr races clear and strikes the ball. It flashes just wide of the post.','Marr does not race clear and strike the ball. It flashes just wide of the post.','Marr races clear and strikes the ball. It might flash just wide of the post.','Marr races clear. Jo strikes the ball. It flashes just wide of the post.','Marr races clear and strikes the ball. It flashes just wide of the post. The referee disallows the goal.','Marr races clear and strikes the ball. It flashes just wide of the post']){const source={...a,text};const model={kind:'quote',headline:'From the commentary',text,significance:1,evidence:[{ref:'1',quote:text}]};assert.notEqual((await invoke(model,[source])).kind,'key-moment')}
 const story=[{kind:'key-moment',headline:'Previous event',text:line}];assert.equal((await invoke(output(line),[a],[1],async()=>({supported:true}),story)).kind,'key-moment','old story text alone cannot identify this timed incident');
 const old={...a,id:'earlier',startMs:0,endMs:500};const model={kind:'quote',headline:'From the commentary',text:line,significance:1,evidence:[{ref:'2',quote:line}]};assert.equal((await invoke(model,[old,a],[2])).kind,'key-moment','independently timed evidence can repeat words');
});

test('boxing replay and slip cannot become a fresh knockdown, including recovery',async()=>{
 const {createDeepseekCommentary}=await import('../deepseek-commentary.mjs');
 const reply=x=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(x)}}]}),{status:200});
 const run=async(lines,model, fresh=lines.map((_,i)=>i+1),starts=lines.map((_,i)=>i*9000))=>{const transcripts=lines.map((text,i)=>({id:'b'+i,revision:0,text,startMs:starts[i],endMs:starts[i]+8000}));return createDeepseekCommentary({apiKey:'k',standard:'gist',fetchImpl:async()=>reply(model(lines)),entailmentCheck:async()=>({supported:true})})({transcripts,purpose:'editor',freshRefs:fresh,context:{brief:'',story:[],profile:'boxing'}})};
 const live=['Blue is knocked down by the right hand.','Blue beats the count and the fight continues.'];
 const replay=['Let us look at that knockdown again.','Blue beats the count and the fight continues.'];
 const suggested=lines=>({kind:'key-moment',headline:'Knockdown and count',text:live.join(' '),significance:3,evidence:[{ref:'1',quote:lines[0]}]});
 const recovered=lines=>({kind:'update',headline:'Moment',text:'The room goes quiet.',significance:1,evidence:[{ref:'1',quote:lines[0]}]});
 for(const model of [suggested,recovered]){
  const bad=await run(replay,model);assert.notEqual(bad.kind,'key-moment');assert.notEqual(bad.text,live.join(' '));
  const good=await run(live,model);assert.equal(good.kind,'key-moment');assert.equal(good.text,live.join(' '));assert.deepEqual(good.evidence.map(e=>e.quote),live);
 }
 const slip=['Blue is knocked down by the right hand.','The referee calls it a slip, not a knockdown.'];
 assert.notEqual((await run(slip,suggested)).kind,'key-moment');
 const hypothetical=['If Blue is knocked down, the referee will count.','Blue beats the count and the fight continues.'];
 assert.notEqual((await run(hypothetical,suggested)).kind,'key-moment');
 const retrospective=lines=>({kind:'update',headline:'Looking back',text:'They look again at the earlier knockdown.',significance:1,evidence:[{ref:'1',quote:lines[0]}]});
 assert.equal((await run(replay,retrospective)).text,'They look again at the earlier knockdown.');
 const later=[...replay,...live];const result=await run(later,lines=>({...suggested(lines),evidence:[{ref:'3',quote:lines[2]}]}));assert.equal(result.kind,'key-moment');assert.equal(result.text,live.join(' '));assert.equal(result.evidence[0].id,'b2');
 const again=['Blue is knocked down again by the right hand.','Blue beats the count and the fight continues.'];const againResult=await run(again,lines=>({...suggested(lines),text:lines.join(' ')}));assert.equal(againResult.kind,'key-moment');assert.equal(againResult.text,again.join(' '));
 const adjacent=['Here is a replay.','Blue is knocked down by the right hand.','Blue beats the count and the fight continues.'];const adjacentResult=await run(adjacent,lines=>({...suggested(lines),evidence:[{ref:'2',quote:lines[1]}]}),[2,3]);assert.notEqual(adjacentResult.kind,'key-moment');
 const neutral=lines=>({kind:'quote',headline:'From the commentary',text:lines[1],significance:1,evidence:[{ref:'2',quote:lines[1]}]});
 for(const model of [suggested,recovered,neutral]){const r=await run(replay,model);assert.equal(r.kind,'update');assert.equal(r.text,replay.join(' '));assert.deepEqual(r.evidence.map(e=>e.quote),replay);}
 const negative=['Blue was not knocked down by the right hand.','Blue beats the count and the fight continues.'];const neg=await run(negative,suggested);assert.notEqual(neg.kind,'key-moment');assert.equal(neg.text,negative.join(' '));
 const previous=['Blue is knocked down by the right hand.','Blue beats the count and the fight continues, although that was the previous round.'];assert.notEqual((await run(previous,suggested)).kind,'key-moment');
 const different=['Blue is knocked down by the right hand.','Red beats the count and the fight continues.'];for(const model of [recovered,suggested])assert.notEqual((await run(different,model)).kind,'key-moment');
 const misleading=lines=>({kind:'update',headline:'Blue beats the count',text:'Blue is up. They are looking back at the earlier knockdown.',significance:2,evidence:[{ref:'1',quote:lines[0]},{ref:'2',quote:lines[1]}]});const framedReplay=await run(replay,misleading);assert.equal(framedReplay.headline,'Looking back');assert.equal(framedReplay.text,replay.join(' '));assert.deepEqual(framedReplay.evidence.map(e=>e.quote),replay);
 const clearlyPast=await run(replay,retrospective);assert.equal(clearlyPast.headline,'Looking back');assert.equal(clearlyPast.text,'They look again at the earlier knockdown.');
 const distant=['Here is a replay.',...live];const distantResult=await run(distant,lines=>({...suggested(lines),evidence:[{ref:'2',quote:lines[1]}]}),[2,3],[0,120000,129000]);assert.equal(distantResult.kind,'key-moment');assert.equal(distantResult.text,live.join(' '));
 const late=[...live,'The referee calls it a slip, not a knockdown.'];const lateResult=await run(late,suggested,[1,2,3],[0,9000,120000]);assert.equal(lateResult.kind,'key-moment');assert.equal(lateResult.text,live.join(' '));
 const prefix=['Here is a replay.',...live];const countOnly=lines=>({kind:'quote',headline:'From the commentary',text:lines[2],significance:1,evidence:[{ref:'3',quote:lines[2]}]});const prefixed=await run(prefix,countOnly,[2,3]);assert.equal(prefixed.text,prefix.slice(0,2).join(' '));assert.deepEqual(prefixed.evidence.map(e=>e.quote),prefix.slice(0,2));
 const back=['That was a replay. Back live now.',...live];const backResult=await run(back,lines=>({...suggested(lines),evidence:[{ref:'2',quote:lines[1]}]}),[2,3]);assert.equal(backResult.kind,'key-moment');assert.equal(backResult.text,live.join(' '));
 const crowd=['Earlier the crowd was loud.',...live];const crowdResult=await run(crowd,lines=>({...suggested(lines),evidence:[{ref:'2',quote:lines[1]}]}),[2,3]);assert.equal(crowdResult.kind,'key-moment');assert.equal(crowdResult.text,live.join(' '));
 const exclaim=['A knockdown!','Blue beats the count and the fight continues.'];const exclaimed=await run(exclaim,recovered);assert.equal(exclaimed.kind,'key-moment');assert.equal(exclaimed.text,exclaim.join(' '));
 const pronoun=['Blue is knocked down by the right hand.','He beats the count and the fight continues.'];assert.equal((await run(pronoun,recovered)).kind,'key-moment');
 const unrelated=['Blue is knocked down by the right hand. If the crowd is loud, the bell may be hard to hear.','Blue beats the count and the fight continues.'];assert.equal((await run(unrelated,recovered)).text,unrelated.join(' '));
 for(const qualified of [
  ['Blue is not actually knocked down by the right hand.','Blue beats the count and the fight continues.'],
  ['Blue is knocked down by the right hand, or at least that is what the commentator thought.','Blue beats the count and the fight continues.']
 ])for(const model of [suggested,recovered,neutral]){const r=await run(qualified,model);assert.equal(r.kind,'update');assert.equal(r.text,qualified.join(' '));assert.deepEqual(r.evidence.map(e=>e.quote),qualified);}
 const broken=()=>({kind:'update',headline:'Moment',text:'Blue is down.',significance:1,evidence:[{ref:'1',quote:'words not in the source'}]});
 for(const qualified of [replay,['Blue is not actually knocked down by the right hand.','Blue beats the count and the fight continues.'],['Blue is knocked down by the right hand, or at least that is what the commentator thought.','Blue beats the count and the fight continues.']]){const r=await run(qualified,broken);assert.equal(r.kind,'update');assert.equal(r.text,qualified.join(' '));assert.deepEqual(r.evidence.map(e=>e.quote),qualified);}
 const noise=['Blue is knocked down by the right hand. [NOISE]','Blue beats the count and the fight continues.'];await assert.rejects(run(noise,suggested),{code:'COMMENTARY_POLICY'});
 const correction=['Correction: the referee called it a slip, not a knockdown.'];const corrected=await run(correction,lines=>({kind:'correction',headline:'Correction',text:lines[0],significance:2,evidence:[{ref:'1',quote:lines[0]}]}));assert.equal(corrected.kind,'correction');assert.equal(corrected.text,correction[0]);
});

test('goal headline relations need support in one cited quotation, independently of verifier verdict',async()=>{
 const {createDeepseekCommentary}=await import('../deepseek-commentary.mjs');
 const reply=x=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(x)}}]}),{status:200});
 const run=async(headline,lines,text='The home team scores. The ball is in the net.')=>{
  const transcripts=lines.map((text,i)=>({id:'goal'+i,revision:0,text,startMs:i*9000,endMs:i*9000+8000}));let checked;
  const model={kind:'key-moment',headline,text,significance:3,evidence:lines.map((quote,i)=>({ref:String(i+1),quote})),notes:[],explain:'',revises:''};
  const result=await createDeepseekCommentary({apiKey:'fixture',standard:'gist',timeoutMs:1000,fetchImpl:async()=>reply(model),entailmentCheck:async input=>{checked=input;return {supported:true}}})({transcripts,purpose:'editor',freshRefs:lines.map((_,i)=>i+1),context:{brief:'',story:[],profile:'football'}});
  return {result,checked};
 };
 const split=['The home team attacks down the right, across comes into the penalty area.','Goal - The Home Team has scored. The ball is in the net. The Home Team needs one more.'];
 for(const headline of ['Home team score from the right','Ball crosses into net']){const {result,checked}=await run(headline,split);assert.equal(result.headline,'Goal');assert.equal(checked.headline,'Goal');assert.equal(result.text,'The home team scores. The ball is in the net.');assert.deepEqual(result.evidence.map(e=>e.quote),split);}
 for(const [headline,source] of [['Home team score from the right','The home team scores from the right. The ball is in the net.'],['Ball crosses into net','The ball crosses into the net. Goal for the home team.']]){const {result}=await run(headline,[source]);assert.equal(result.headline,headline);}
});

test('goal headline tripwire leaves negated and replay accounts to their existing policies',async()=>{
 const {unsupportedGoalHeadlineRelation:guard}=await import('../editor-actor-policy.mjs');
 assert.equal(guard('Goal not scored from the right',['The goal was not scored from the right.']),false);
 assert.equal(guard('Replay: ball crosses into net',['A replay shows the ball crosses into the net.']),false);
 assert.equal(guard('Home team score from the right',['The attack comes from the right.','The goal was disallowed.']),false);
 assert.equal(guard('Home team score from the right',['The attack comes from the right.','The home team scores.']),true);
 assert.equal(guard('Home team score from the right',['The home team scores from the left.']),true);
 assert.equal(guard('Home team score from the left',['The home team scores from the right.']),true);
 assert.equal(guard('Home team score from the right',['The home team scores from the right.']),false);
 assert.equal(guard('Home team score from the left',['The home team scores from the left.']),false);
});

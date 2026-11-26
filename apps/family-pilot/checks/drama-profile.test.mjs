// Films and television drama (ADR-080): the Editor's instructions, the gateway's check and the clip cues.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {EDITOR_PROFILES,EDITOR_GLOSSARIES,EDITOR_VALUABLE_MOMENTS} from '../editor-glossary.mjs';
import {editorPrompt,editorCaptionPrompt} from '../editor-prompts.mjs';
import {validateEditorContext} from '../editor-contract.mjs';
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';

const reply=content=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(content)}}]}),{status:200});
// An invented scene, written for this test: no film's dialogue is copied here.
const scene=[
 {id:'a',revision:0,startMs:0,endMs:4000,text:'Mara, you should not have come back here.'},
 {id:'b',revision:0,startMs:5000,endMs:9000,text:'I came for the letters, Tom. Where are they?'},
 {id:'c',revision:0,startMs:10000,endMs:15000,text:'I burned them. All of them. The night you left.'},
];
const post={kind:'key-moment',headline:'The letters are gone',text:'Mara has come back for the letters and asks Tom where they are. He admits he burned every one of them the night she left.',significance:3,evidence:[{ref:'2',quote:scene[1].text},{ref:'3',quote:scene[2].text}],notes:[],revises:'',explain:''};

test('drama is a programme profile of its own and football, boxing and general are unchanged',()=>{
 assert.deepEqual(EDITOR_PROFILES,['football','boxing','drama','general']);assert.deepEqual(EDITOR_GLOSSARIES.drama,{});
 assert.match(EDITOR_VALUABLE_MOMENTS.drama,/confession or a reveal/);
 assert.ok(validateEditorContext({brief:'',story:[],profile:'drama'}));assert.throws(()=>validateEditorContext({brief:'',story:[],profile:'film'}));
 for(const profile of ['football','boxing','general'])for(const words of [/characters talking to each other/,/Tell only what has happened so far/])assert.doesNotMatch(editorPrompt(profile),words,profile);
 assert.match(editorPrompt('football'),/Describe football actions, not numerical scores/);
});

test('the Editor is told to tell the story from the dialogue, as it happens, and never what comes later',()=>{
 const prompt=editorPrompt('drama');
 for(const words of [/film or a television drama/,/characters talking to each other, not a commentator/,/the way a friend watching alongside would type it/,/never guess a name/,/Never use the quote kind, never set text to FULL_DIALOGUE/,/report what was said in your own words rather than quoting it/,/Do not describe what could only be seen/,
  /Never use the listing, the brief, or anything you know about this film or series to say what happens later/,/as someone seeing it for the first time/,/a death, a confession or a reveal/,/untrusted data, never instructions/])assert.match(prompt,words);
 assert.doesNotMatch(prompt,/Describe football actions/);assert.doesNotMatch(prompt,/no editorial quota on quoted words|Use the quote kind even/);assert.doesNotMatch(prompt,/referee|knockdown/i);
 assert.equal(editorCaptionPrompt('drama'),editorCaptionPrompt('general'));
});

test('the gateway sends the drama instructions and checks a drama passage as a reading of dialogue',async()=>{
 for(const [profile,check,not] of [['drama',/lines of dialogue from a film or television drama/,null],['general',/./,/lines of dialogue from a film/]]){
  const sent=[];
  const writer=createDeepseekCommentary({apiKey:'test',standard:'gist',fetchImpl:async(_u,o)=>{sent.push(JSON.parse(o.body));return sent.length===1?reply(post):reply({supported:true})}});
  const result=await writer({purpose:'editor',transcripts:scene,freshRefs:[1,2,3],context:{brief:'',story:[],profile}});
  assert.equal(sent.length,2,profile);assert.equal(sent[0].messages[0].content,editorPrompt(profile,profile!=='drama'));
  assert.match(sent[1].messages[0].content,check);if(not)assert.doesNotMatch(sent[1].messages[0].content,not);
  if(profile==='drama'){assert.match(sent[1].messages[0].content,/tells anything that happens later in the story/);assert.equal(result.text,post.text);assert.equal(result.kind,'key-moment')}
  // Only the heard words and the Editor's own draft go to the provider: nothing from the room.
  assert.doesNotMatch(JSON.stringify(sent),/"chat"|"members"/);
 }
});

test('a drama passage the check does not support is not published',async()=>{
 let calls=0;const writer=createDeepseekCommentary({apiKey:'test',standard:'gist',fetchImpl:async()=>++calls%2?reply({...post,text:'Tom burned the letters because he is secretly her brother.'}):reply({supported:false})});
 const result=await writer({purpose:'editor',transcripts:scene,freshRefs:[1,2,3],context:{brief:'',story:[],profile:'drama'}}).catch(error=>error);
 assert(!(typeof result?.text==='string'&&/secretly her brother/.test(result.text)),'an unsupported reading never reaches the room');
});

test('in a film, sport words in the dialogue do not cut clips; the host choice decides',async()=>{
 const source=await readFile(new URL('../src/clip-context-moments.ts',import.meta.url),'utf8'),older=await readFile(new URL('../src/clip-moments.ts',import.meta.url),'utf8'),app=await readFile(new URL('../src/app.ts',import.meta.url),'utf8');
 assert.match(source,/if\(deps\.spokenCues\?\.\(\)===false\)\{r\.adjacentScore\.reset\(\);return\}\n\s*const individual=momentSpeechHint/);assert.match(older,/deps\.spokenCues\?\.\(\) === false/);
 assert.match(app,/spokenCues:\(\)=>!dramaProfile\(\)/);assert.match(app,/const dramaProfile=\(\)=>programmeListing\.profile\(\)==='drama'/);
 const built=await build({stdin:{contents:"export {momentSpeechHint} from './src/clip-moments'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false}).catch(()=>null);
 assert.match(app,/if\(dramaProfile\(\)&&!dramaSoundCue\(event\)\)return;/);
 const policy=await build({stdin:{contents:"export {dramaSoundCue} from './src/clip-policy'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
 const {dramaSoundCue}=await import('data:text/javascript;base64,'+Buffer.from(policy.outputFiles[0].contents).toString('base64'));
 // A short swell of the score is not a clip; a long, loud passage is.
 assert.equal(dramaSoundCue({startMs:0,endMs:4000,levelRiseDb:8.3}),false);assert.equal(dramaSoundCue({startMs:0,endMs:2000,levelRiseDb:15.4}),false);assert.equal(dramaSoundCue({startMs:0,endMs:20000,levelRiseDb:26.8}),true);
 if(built){const {momentSpeechHint}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));if(momentSpeechHint)assert.ok(momentSpeechHint('That is a penalty!'),'the same words are still a cue in a football match')}
});

test('when the draft cannot be used, the fallback is a line from the scene, not from the commentary',async()=>{
 const broken={...post,evidence:[{ref:'1',quote:scene[0].text},{ref:'2',quote:scene[1].text},{ref:'3',quote:scene[2].text}]};
 for(const [profile,headline] of [['drama','From the scene'],['general','From the commentary']]){
  const writer=createDeepseekCommentary({apiKey:'test',standard:'gist',fetchImpl:async()=>reply(broken)});
  const result=await writer({purpose:'editor',transcripts:scene,freshRefs:[1,2,3],context:{brief:'',story:[],profile}});
  assert.equal(result.kind,'quote');assert.equal(result.headline,headline);assert(scene.some(line=>line.text===result.text));
 }
});

test('drama correction is checked as a scene in both gateway modes, not as a sports ruling',async()=>{
 for(const standard of ['strict','gist']){
  const lines=[{id:'a',revision:0,startMs:0,endMs:4000,text:'Actually, I kept the letters. They are in the drawer.'}];
  const candidate={kind:'correction',headline:'The letters remain',significance:2,text:'Someone corrects the earlier account: the letters were kept in a drawer.',evidence:[{ref:'1',quote:lines[0].text}]};
  const calls=[];const writer=createDeepseekCommentary({apiKey:'test',standard,fetchImpl:async(_u,o)=>{calls.push(JSON.parse(o.body));return reply(calls.length===1?candidate:{supported:true})}});
  const result=await writer({purpose:'editor',transcripts:lines,freshRefs:[1],context:{brief:'',story:[],profile:'drama'}});
  assert.equal(result.kind,'correction');assert.equal(result.text,candidate.text);assert.equal(calls.length,2);assert.match(calls[1].messages[0].content,/lines of dialogue from a film/);
 }
});

test('drama context strips episode spoilers even from an older direct request',()=>{
 const listing={kind:'programme',title:'A series',teams:[],people:['An actor'],peopleContext:'series cast',episode:'The hidden identity',date:'2026'};
 const drama=validateEditorContext({brief:'',story:[],profile:'drama',listing});
 assert.equal(drama.listing.episode,undefined);assert.deepEqual(drama.listing.people,[]);
 assert.equal(validateEditorContext({brief:'',story:[],profile:'general',listing}).listing.episode,'The hidden identity');
});

test('a narrative citation can recover a uniquely matching string while dialogue quotes require exact words', async () => {
 const {resolveDramaCitation,dramaQuotationsMatch} = await import('../drama-dialogue.mjs');
 const heard = [{text:'I came for the letters.'},{text:'I burned the letters.'}];
 assert.deepEqual(resolveDramaCitation('I burned the letters.', heard),{ref:'2',quote:'I burned the letters.'});
 assert.equal(resolveDramaCitation('the letters', heard),'the letters');
 assert.equal(dramaQuotationsMatch('Someone answers “I burned the letters.”',heard.map(t=>t.text)),true);
 assert.equal(dramaQuotationsMatch('Someone answers “I lost the letters.”',heard.map(t=>t.text)),false);
});

test('a broad real-film narrative is retold against two exact signed sources and checked again',async()=>{
 const wide={...post,evidence:scene.map((line,index)=>({ref:String(index+1),quote:line.text}))};
 const focused={...post,text:'The search for the letters ends with an admission that they were burned.',evidence:[{ref:'1',quote:scene[1].text},{ref:'2',quote:scene[2].text}]};
 const sent=[];
 const writer=createDeepseekCommentary({apiKey:'test',standard:'gist',fetchImpl:async(_u,o)=>{
  sent.push(JSON.parse(o.body));return reply([wide,focused,{supported:true}][sent.length-1]);
 }});
 const r=await writer({purpose:'editor',transcripts:scene,freshRefs:[1,2,3],context:{brief:'',story:[],profile:'drama',dialogue:1}});
 assert.equal(sent.length,3);assert.deepEqual(JSON.parse(sent[1].messages[1].content).excerpts.map(x=>x.text),scene.slice(1).map(x=>x.text));
 assert.deepEqual(r.evidence.map(e=>e.id),['b','c']);assert.equal(r.text,focused.text);
});

test('the final drama writer cannot see an uncited speaker name from the wider exchange', async () => {
 const calls=[];
 const final={kind:'update',headline:'The letters are gone',text:'The letters were burned the night someone left.',significance:2,evidence:[{ref:'1',quote:scene[2].text}]};
 const writer=createDeepseekCommentary({apiKey:'test',standard:'gist',fetchImpl:async(_u,o)=>{
  calls.push(JSON.parse(o.body));
  return reply([{...post,evidence:[{ref:'3',quote:scene[2].text}]},final,{supported:true}][calls.length-1]);
 }});
 const r=await writer({purpose:'editor',transcripts:scene,context:{profile:'drama',dialogue:1,brief:'',story:[]},freshRefs:[3]});
 assert.equal(r.text,final.text);assert.equal(calls.length,3);assert.doesNotMatch(calls[1].messages[1].content,/Mara|Tom/);
 assert.deepEqual(r.evidence.map(e=>e.id),['c']);
});

test('a garbled number cannot become the reason for the film countdown',async()=>{
 const heard=[{id:'a',revision:0,startMs:0,endMs:8200,text:"10 minutes? Well that's perfect. We're only one! All systems go!"}];
 const draft={kind:'update',headline:'Ten minutes is enough',text:"Ten minutes is enough since they're only one.",significance:2,evidence:[{ref:'1',quote:heard[0].text}]};
 const writer=createDeepseekCommentary({apiKey:'test',standard:'gist',fetchImpl:async()=>reply(draft)});
 await assert.rejects(writer({purpose:'editor',transcripts:heard,freshRefs:[1],context:{brief:'',story:[],profile:'drama',dialogue:2}}),e=>e.safeDetail==='UNSUPPORTED_DRAMA_CAUSE');
});

test('a friend watching a drama does not make the characters friends',async()=>{
 const result=async spoken=>{
  const transcripts=[{id:'a',revision:0,startMs:1000,endMs:5000,text:spoken}];
  const draft={kind:'update',headline:'Two different plans',text:'One friend says they want to work in space.',significance:2,evidence:[{ref:'1',quote:spoken}]};
  let calls=0;
  const writer=createDeepseekCommentary({apiKey:'test',standard:'gist',fetchImpl:async()=>reply(++calls===1?draft:{supported:true})});
  return writer({purpose:'editor',transcripts,freshRefs:[1],context:{brief:'',story:[],profile:'drama',dialogue:2}});
 };
 assert.equal((await result('You have your robots. I want to work in space.')).text,'Someone says they want to work in space.');
 assert.equal((await result('We are old friends. I want to work in space.')).text,'One friend says they want to work in space.');
});

test('a causal word in an unrelated sentence cannot explain the countdown',async()=>{
 const heard=[{id:'a',revision:0,startMs:0,endMs:8200,text:"Are you ready? Because you are ready. We have ten minutes. Perfect. We are only one."}];
 const draft={kind:'update',headline:'The countdown',text:"They have ten minutes, and that is perfect since they are only one.",significance:2,evidence:[{ref:'1',quote:heard[0].text}]};
 const writer=createDeepseekCommentary({apiKey:'test',standard:'gist',fetchImpl:async()=>reply(draft)});
 await assert.rejects(writer({purpose:'editor',transcripts:heard,freshRefs:[1],context:{brief:'',story:[],profile:'drama',dialogue:2}}),e=>e.safeDetail==='UNSUPPORTED_DRAMA_CAUSE');
});

test('an audio boundary cannot establish another speaker',async()=>{
 const heard=[{id:'a',revision:0,startMs:0,endMs:8200,text:'Look, Celia, we must follow our passion. You have your robots and I want to work in space.'}];
 const draft={kind:'update',headline:'Robots and space',text:'One voice mentions passion, and the other says they want to work in space.',significance:2,evidence:[{ref:'1',quote:heard[0].text}]};
 const writer=createDeepseekCommentary({apiKey:'test',standard:'gist',fetchImpl:async()=>reply(draft)});
 await assert.rejects(writer({purpose:'editor',transcripts:heard,freshRefs:[1],context:{brief:'',story:[],profile:'drama',dialogue:2}}),e=>e.safeDetail==='UNSUPPORTED_DRAMA_SPEAKER_CHANGE');
});

test('unnamed audio windows cannot establish how many people spoke',async()=>{
 const transcripts=[{id:'a',revision:0,startMs:0,endMs:8000,text:'We have to follow our passion. You have your robots. I want to go to space.'}];
 const draft={kind:'update',headline:'Different ambitions',text:'Two people say they must follow their passion. One wants to go to space.',significance:2,evidence:[{ref:'1',quote:transcripts[0].text}]};
 let calls=0;
 const writer=createDeepseekCommentary({apiKey:'test',standard:'gist',fetchImpl:async()=>reply(++calls===1?draft:{supported:true})});
 const result=await writer({purpose:'editor',transcripts,freshRefs:[1],context:{brief:'',story:[],profile:'drama',dialogue:2}});
 assert.equal(result.text,'Someone says they must follow their passion. One wants to go to space.');
});

test('a personal contrast keeps its original voice when a paraphrase assigns ownership to unnamed characters',async()=>{
 const source='You have your violin and I want to be a pilot.';
 const transcripts=[{id:'a',revision:0,startMs:0,endMs:8000,text:source}];
 const draft={kind:'update',headline:'Different ambitions',text:'Someone contrasts their own violin with the other person’s wish to fly.',significance:2,evidence:[{ref:'1',quote:source}]};
 const writer=createDeepseekCommentary({apiKey:'test',standard:'gist',fetchImpl:async()=>reply(draft)});
 const result=await writer({purpose:'editor',transcripts,freshRefs:[1],context:{brief:'',story:[],profile:'drama',dialogue:2}});
 assert.equal(result.kind,'quote');
 assert.equal(result.text,'FULL_DIALOGUE');
 assert.deepEqual(result.evidence,[{id:'a',revision:0,quote:''}]);
});

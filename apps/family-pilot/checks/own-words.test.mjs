import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {build} from 'esbuild';
import {editorPrompt} from '../editor-prompts.mjs';

const load=async entry=>{const out=await build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});return import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].text).toString('base64'))};
const {isVerbatimPost,OWN_WORDS_NOTE,timelinePost,RICHER_PACING,HIGHLIGHT_PACING,RICHER_STILL_PACING,PROGRAMME_STILL_PACING,PROGRAMME_STILL_LIMIT}=await load(
 "export * from './src/editor-own-words';export {timelinePost} from './src/kept-page-post';export {RICHER_PACING,HIGHLIGHT_PACING} from './src/clip-policy';export {RICHER_STILL_PACING,PROGRAMME_STILL_PACING} from './src/programme-still-capture';export {PROGRAMME_STILL_LIMIT} from './src/programme-still-contract';");

const source={id:'a',revision:0,text:'I came here for the letters, and I am not leaving this house without them tonight.'};
const cite=[{id:'a',revision:0,quote:'I came here for the letters'}];
const post=(fields)=>({kind:'update',headline:'The letters',text:'',evidence:cite,...fields});

test('a post that passes on the speakers’ words is recognised, and reporting is not (ADR-111)',()=>{
 assert.ok(isVerbatimPost(post({kind:'quote',text:source.text}),[source]));
 assert.ok(isVerbatimPost(post({text:'FULL_DIALOGUE'}),[source]));
 assert.ok(isVerbatimPost(post({text:source.text}),[source]),'the excerpt copied as an update');
 assert.ok(isVerbatimPost(post({text:'Someone says: I came here for the letters, and I am not leaving this house without them.'}),[source]),'a long copied run');
 assert.ok(!isVerbatimPost(post({text:'A visitor has come for the letters and refuses to leave without them. The standoff is set for the night.'}),[source]));
 assert.ok(!isVerbatimPost(post({kind:'correction',text:source.text}),[source]),'a ruling is still copied exactly');
 assert.ok(!isVerbatimPost(post({kind:'explainer',text:source.text}),[source]));
 assert.ok(!isVerbatimPost(post({text:''}),[source]));
 assert.ok(OWN_WORDS_NOTE.length<=160,'the note fits the Editor context limit');
});

test('the Editor is told to write full posts in its own words and never to quote',()=>{
 for(const profile of ['football','boxing','general','drama']){
  const prompt=editorPrompt(profile,true);
  assert.match(prompt,/Never use the quote kind/);assert.doesNotMatch(prompt,/"quote": a striking line/);
  assert.doesNotMatch(prompt,/Use the quote kind even for many lines|set text to FULL_DIALOGUE and list/);
  assert.match(prompt,profile==='drama'?/one to three natural paragraphs IN YOUR OWN WORDS, without quotation marks/:/two to four paragraphs[^.]*give key moments your longest, richest account/);
 }
 assert.match(editorPrompt('football'),/aim for 450 to 1,200 characters/);assert.doesNotMatch(editorPrompt('general'),/how the speakers reacted/);
});

test('lasting pages keep no transcript posts unless asked',()=>{
 const row={key:'transcript:a',type:'transcript',value:{members:[{id:'a',text:'Recognised words here.',signature:'s'}]}};
 const access={clipText:()=>'',isPublished:()=>true,read:async()=>[]};
 assert.equal(timelinePost(row,access),null);
 assert.equal(timelinePost(row,{...access,transcripts:true}).story.by,'Transcript');
});

test('the room gets more video and pictures, within the existing retention bounds',()=>{
 assert.ok(RICHER_PACING.limit>HIGHLIGHT_PACING.limit&&RICHER_PACING.baselineMs<HIGHLIGHT_PACING.baselineMs&&RICHER_PACING.firstBaselineMs<HIGHLIGHT_PACING.firstBaselineMs);
 assert.ok(RICHER_PACING.lowPriorityLimit<RICHER_PACING.limit,'slots stay kept for the moments that matter');
 assert.equal(RICHER_STILL_PACING.intervalMs*2,PROGRAMME_STILL_PACING.intervalMs);
 assert.equal(PROGRAMME_STILL_LIMIT,96);
 const app=fs.readFileSync('src/app.ts','utf8');
 assert.match(app,/pacing:\{\.\.\.RICHER_PACING,/);assert.match(app,/createProgrammeStillCapture\(\{pacing:RICHER_STILL_PACING,/);
 assert.match(app,/timelineView\.setTranscriptPosts\(transcriptPostsWanted\(\)\);/);assert.match(app,/localStorage\.getItem\('same-end-transcript-posts'\)==='1'/);assert.match(app,/editor:\{liveText:true,ownWords:true,/);
});

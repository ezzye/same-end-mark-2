import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {build} from 'esbuild';
import {editorPrompt} from '../editor-prompts.mjs';

const load=async entry=>{const out=await build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});return import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].text).toString('base64'))};
const {reportingCommentary,reportingClipDescription,isVerbatimPost,OWN_WORDS_NOTE,timelinePost,reportingKeptStory,RICHER_PACING,HIGHLIGHT_PACING,RICHER_STILL_PACING,PROGRAMME_STILL_PACING,PROGRAMME_STILL_LIMIT}=await load(
 "export * from './src/editor-own-words';export {reportingCommentary} from './src/public-narrative';export {reportingClipDescription} from './src/clip-caption-binding';export {timelinePost,reportingKeptStory} from './src/kept-page-post';export {RICHER_PACING,HIGHLIGHT_PACING} from './src/clip-policy';export {RICHER_STILL_PACING,PROGRAMME_STILL_PACING} from './src/programme-still-capture';export {PROGRAMME_STILL_LIMIT} from './src/programme-still-contract';");

const source={id:'a',revision:0,text:'I came here for the letters, and I am not leaving this house without them tonight.'};
const cite=[{id:'a',revision:0,quote:'I came here for the letters'}];
const post=(fields)=>({kind:'update',headline:'The letters',text:'',evidence:cite,...fields});

test('a post that passes on the speakers’ words is recognised, and reporting is not (ADR-111)',()=>{
 assert.ok(isVerbatimPost(post({kind:'quote',text:source.text}),[source]));
 assert.ok(isVerbatimPost(post({text:'FULL_DIALOGUE'}),[source]));
 assert.ok(isVerbatimPost(post({text:source.text}),[source]),'the excerpt copied as an update');
 assert.ok(isVerbatimPost(post({text:'Someone says: I came here for the letters, and I am not leaving this house without them.'}),[source]),'a long copied run');
 assert.ok(!isVerbatimPost(post({text:'A visitor has come for the letters and refuses to leave without them. The standoff is set for the night.'}),[source]));
 const ruling={id:'a',revision:0,text:'Correction: it was a save, not a goal.'};
 assert.equal(isVerbatimPost(post({kind:'correction',headline:'Correction',text:ruling.text,evidence:[{id:'a',revision:0,quote:ruling.text}]}),[ruling]),false,'a signed ruling is still quoted exactly');
 assert.ok(isVerbatimPost(post({kind:'correction',text:source.text}),[source]),'a correction label cannot bypass the check');
 assert.ok(isVerbatimPost(post({kind:'explainer',text:source.text}),[source]));
 assert.ok(!isVerbatimPost(post({text:''}),[source]));
 assert.ok(OWN_WORDS_NOTE.length<=160,'the note fits the Editor context limit');
});

test('reporting gate checks headlines, uncited speech, short excerpts and stitched copying',()=>{
 const a={id:'a',revision:0,text:'They waited through the night. They went out to find the red truck.'};
 const b={id:'b',revision:0,text:'She drove west along the narrow river road.'};
 assert.ok(isVerbatimPost(post({headline:'They waited through the night',text:'The search begins before daylight.'}),[a,b]));
 assert.ok(isVerbatimPost(post({text:'They waited through the night.'}),[a,b]));
 assert.ok(isVerbatimPost(post({text:b.text}),[a,b]));
 assert.ok(isVerbatimPost(post({text:'They waited through the night. Then, she drove west along the narrow river road.'}),[a,b]));
 assert.equal(isVerbatimPost(post({text:'The hunt for the missing lorry resumes at daybreak. A driver follows the river.'}),[a,b]),false);
});

test('signed legacy dialogue and extractive editor or clip descriptions remain compatible with private proof review',()=>{
 const evidence=[{transcript:source,quote:source.text}];
 assert.equal(reportingCommentary({kind:'quote',headline:'From the scene',text:source.text,evidence}),false);
 assert.equal(reportingCommentary({kind:'update',headline:'A visitor',text:source.text,evidence}),false);
 const caption={type:'clip-caption',text:'A visitor wants the letters and is determined to stay.',evidence};
 assert.equal(reportingClipDescription({...caption,type:'clip-audio-transcript'}),undefined);
 assert.equal(reportingClipDescription({...caption,text:source.text}),undefined);
 assert.equal(reportingClipDescription(caption),caption);
});

test('the Editor gives each profile its own length guidance and writes in its own words',()=>{
 const lengthRules={
  football:/For one goal or clear chance, lead with its outcome and write exactly two short, complete sentences in one paragraph/,
  boxing:/two to four paragraphs[^.]*give key moments your longest, richest account/,
  general:/one short paragraph of two or three substantive sentences when that is all the words support/,
  drama:/one to three natural paragraphs IN YOUR OWN WORDS, without quotation marks/,
 };
 for(const [profile,lengthRule] of Object.entries(lengthRules)){
  const prompt=editorPrompt(profile,true);
  assert.match(prompt,/Never use the quote kind/);assert.doesNotMatch(prompt,/"quote": a striking line/);
  assert.doesNotMatch(prompt,/Use the quote kind even for many lines|set text to FULL_DIALOGUE and list/);
  assert.match(prompt,lengthRule);
 }
 assert.match(editorPrompt('football'),/Let the second sentence add a distinct detail from the excerpts/);
 assert.doesNotMatch(editorPrompt('football'),/aim for 450 to 1,200 characters/);
 assert.match(editorPrompt('boxing'),/aim for 450 to 1,200 characters/);
 assert.doesNotMatch(editorPrompt('general'),/how the speakers reacted/);
});

test('lasting pages keep no transcript posts unless asked',()=>{
 const row={key:'transcript:a',type:'transcript',value:{members:[{id:'a',text:'Recognised words here.',signature:'s'}]}};
 const access={clipText:()=>'',isPublished:()=>true,read:async()=>[]};
 assert.equal(timelinePost(row,access),null);
 assert.equal(timelinePost(row,{...access,transcripts:true}).story.by,'Transcript');
});

test('saved stories keep signed content while hiding known legacy transcript and quote posts',()=>{
 const story={by:'Transcript',title:'',text:'Old recognised speech.',session:'archive'};
 assert.equal(reportingKeptStory('transcript',story),null);
 assert.equal(reportingKeptStory('commentary',{...story,by:'Room editor',title:'From the scene'}),null);
 const comment={...story,by:'Room editor',title:'A missed appointment',text:'The visitor reaches the house too late.'};
 assert.equal(reportingKeptStory('commentary',comment),comment);
 const photo={...story,title:'',by:'Room photo',text:'The night train. In the programme, someone said, “The lights went out.”'};
 assert.equal(reportingKeptStory('photo',photo).text,'The night train.');
 assert.match(photo.text,/lights went out/,'the signed source story stays intact');
});

test('the room gets more video and pictures, within the existing retention bounds',()=>{
 assert.ok(RICHER_PACING.limit>HIGHLIGHT_PACING.limit&&RICHER_PACING.baselineMs<HIGHLIGHT_PACING.baselineMs&&RICHER_PACING.firstBaselineMs<HIGHLIGHT_PACING.firstBaselineMs);
 assert.ok(RICHER_PACING.lowPriorityLimit<RICHER_PACING.limit,'slots stay kept for the moments that matter');
 assert.equal(RICHER_STILL_PACING.intervalMs*2,PROGRAMME_STILL_PACING.intervalMs);
 assert.equal(PROGRAMME_STILL_LIMIT,96);
 const app=fs.readFileSync('src/app.ts','utf8');
 // ADR-130 puts the page beside the stream first; the fuller cadence is what a room gets when that is switched off.
 assert.match(app,/pacing:highlights\.enabled\?highlightPacing\(highlights,\(\)=>true,\{suppressed:programmeAdActive,blocked:programmeAdOverlaps\}\):\{\.\.\.RICHER_PACING,suppressed:programmeAdActive,blocked:programmeAdOverlaps\}/);assert.match(app,/createProgrammeStillCapture\(\{pacing:highlights\.enabled\?momentStillPacing\(highlights\.pictureGapMs,highlights\.routinePictures\):RICHER_STILL_PACING,/);
 assert.match(app,/timelineView\.setTranscriptPosts\(transcriptPostsWanted\(\)\);/);assert.match(app,/localStorage\.getItem\('same-end-transcript-posts'\)==='1'/);assert.match(app,/editor:\{liveText:true,ownWords:true,/);
});

test('a saved goal keeps its film and distinct tentative label across a return, including old archives',async()=>{
 const caption='Recorded moment · about 2026-11-04T12:34:56Z · audio hint: goal';
 const before=Object.freeze({by:'Video',title:'',text:caption,mime:'video/mp4',session:'Match'});
 const display=reportingKeptStory('clip',before);
 assert.equal(display.title,'Possible goal');
 assert.equal(display.text,'');assert.equal(before.text,caption);
 const row={type:'clip',value:{clipId:'abc',caption,signature:'signed',issuedAtMs:1000}};
 const access={clipText:()=>'A corner comes in from the right.',read:async()=>[new Uint8Array([7,3,1])]};
 const video=timelinePost(row,access);
 assert.equal(video.id,'clip:abc');assert.equal(video.story.title,'Possible goal');assert.equal(video.story.text,access.clipText());
 assert.equal(video.media.mime,'video/mp4');
 assert.deepEqual(await video.media.read(new AbortController().signal),await access.read());
 assert.equal(reportingKeptStory('audio',{...before,by:'Audio'}).title,'');
 assert.equal(reportingKeptStory('clip',{...before,text:'An actual caption'}).text,'An actual caption');
 assert.equal(reportingKeptStory('text',before),before);
});

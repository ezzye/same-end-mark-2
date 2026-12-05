// Which earlier posts a summary retells, the line under the feed heading, and the timed round-up's contract (ADR-130).
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {REPORT_SUMMARIES,validateReportContext} from '../report-contract.mjs';
import {createReportWriter,reportPrompt} from '../report-writer.mjs';
const built=await build({stdin:{contents:"export * from './src/summary-story';export * from './src/feed-note'",resolveDir:process.cwd(),loader:'ts'},bundle:true,format:'esm',platform:'node',write:false});
const {summaryStory,feedKeptNote}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));

const post=(kind,headline,text,significance=kind==='key-moment'?3:2)=>({kind,headline,text,significance});
const firstHalf=[post('key-moment','Okafor hits the post','Okafor gets clear down the right and shoots across the goalkeeper. The ball comes back off the far post and Rovers scramble it away.'),
 post('update','Throw-in','A throw on the left.',1),
 post('key-moment','Lindqvist scores','Marsh Rovers lead. Lindqvist meets a corner at the near post and heads it in.')];
const half=post('recap','Rovers lead at half-time','Marsh Rovers lead 1–0 at half-time. Okafor hit the post. Lindqvist headed in from a corner.');
const secondHalf=[post('key-moment','Brennan levels from the spot','Harbour Town are level. Brennan sends the goalkeeper the wrong way from the penalty spot.'),
 post('correction','Lindqvist sent off, not booked','Lindqvist was shown a second yellow and is off.'),
 post('key-moment','Okafor wins it late','Harbour Town lead for the first time. Okafor turns in a low cross at the far post.')];

test('a report is told the latest posts; a summary at the break retells the moments of that period only',()=>{
 assert.deepEqual(summaryStory([...firstHalf,half,...secondHalf]).map(p=>p.headline),['Throw-in','Lindqvist scores','Rovers lead at half-time','Brennan levels from the spot','Lindqvist sent off, not booked','Okafor wins it late']);
 assert.deepEqual(summaryStory(firstHalf,'half').map(p=>p.headline),['Okafor hits the post','Lindqvist scores'],'routine posts and round-ups are not moments');
 assert.deepEqual(summaryStory([...firstHalf,half,...secondHalf],'so-far').map(p=>p.headline),['Brennan levels from the spot','Lindqvist sent off, not booked','Okafor wins it late'],'a timed round-up starts after the last summary');
 assert.deepEqual(summaryStory([],'half'),[]);
});
test('the summary at the end keeps earlier outcomes and the account of what followed',()=>{
 const story=summaryStory([...firstHalf,half,...secondHalf],'full');
 assert.deepEqual(story.map(p=>p.headline),['Okafor hits the post','Lindqvist scores','Brennan levels from the spot','Lindqvist sent off, not booked','Okafor wins it late']);
 assert.equal(story[0].text,firstHalf[0].text,'a dependent rebound needs the shot to make sense');
 assert.equal(story[1].text,'Lindqvist meets a corner at the near post and heads it in.','keep the goal, not the bare lead');
 assert.equal(story[2].text,secondHalf[0].text,'and the full account of what followed');
 const firstChars=story.slice(0,2).reduce((n,p)=>n+p.text.length,0),fullChars=firstHalf.filter(p=>p.kind==='key-moment').reduce((n,p)=>n+p.text.length,0);
 assert.ok(firstChars<fullChars,'the first half loses the repeated state of play');
 // With no earlier summary the whole programme is told in full, and the newest ten moments are the ones kept.
 assert.equal(summaryStory([...firstHalf,...secondHalf],'full')[0].text,firstHalf[0].text);
 const many=Array.from({length:14},(_,i)=>post('key-moment','Moment '+i,'Moment '+i+' happened. More about it.'));
 assert.deepEqual(summaryStory([...many.slice(0,8),half,...many.slice(8)],'full').map(p=>p.headline),['Moment 4','Moment 5','Moment 6','Moment 7','Moment 8','Moment 9','Moment 10','Moment 11','Moment 12','Moment 13']);
 assert.deepEqual(summaryStory([...many.slice(0,4),half,...many.slice(4)],'full').map(p=>p.headline),many.slice(4).map(p=>p.headline),'a full later window leaves no slots for earlier events');
});
test('the timed round-up is a third summary kind: it never says anything has ended, and states a lead but not a result',async()=>{
 assert.deepEqual([...REPORT_SUMMARIES],['half','full','so-far']);
 const base={profile:'football',names:['Marsh Rovers'],story:[],answers:[],asked:[]};
 assert.equal(validateReportContext({...base,summary:'so-far'}).summary,'so-far');
 assert.match(reportPrompt('football','so-far'),/the programme so far, which is still going on\. Nothing has ended/);
 assert.equal(reportPrompt('general'),reportPrompt('general',undefined));
 const call=async(kind,closing,opening)=>{
  let sent;
  const write=createReportWriter('deepseek',{apiKey:'k',fetchImpl:async(_url,init)=>{sent=JSON.parse(init.body);return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify({opening,moments:[{ref:'1',sentences:[1,2]},{ref:'2',sentences:[1,2]}],refs:['1']})}}]}),{status:200})}});
  const out=await write({transcripts:[{id:'t1',revision:0,startMs:0,endMs:9000,text:closing}],context:{...base,summary:kind,story:firstHalf.filter(p=>p.kind==='key-moment').map(p=>({headline:p.headline,text:p.text}))}});
  return {out,sent};
 };
 const lead=await call('so-far','Marsh Rovers lead by one goal to nil as we pass the half hour.',{ref:'1',team:'Marsh Rovers'});
 assert.equal(lead.out.headline,'Marsh Rovers lead 1–0');
 assert.match(lead.out.text,/^Marsh Rovers lead 1–0\. Okafor gets clear/);
 assert.equal(/half-time|full-time/i.test(lead.out.text+lead.out.headline),false);
 assert.equal(JSON.parse(lead.sent.messages[1].content).summary,'so-far');
 assert.ok(!lead.out.text.includes('Marsh Rovers lead.'),'the explicit score replaces the bare lead');
 const noOpening=await call('so-far','Marsh Rovers lead by one goal to nil as we pass the half hour.',null);
 assert.equal(noOpening.out.headline,'Marsh Rovers lead 1–0','the latest excerpt states the current score directly');
 const won=await call('so-far','Marsh Rovers won by one goal to nil the last time these two met.',{ref:'1',team:'Marsh Rovers'});
 assert.equal(won.out.headline,'The story so far','a result is not stated while play goes on');
 assert.equal(/\bwon\b/.test(won.out.text),false);
});
test('the line under the feed heading names what the page keeps for this kind of programme',()=>{
 const sparse={enabled:true,routineClips:false,routinePictures:false,writing:'moments'};
 assert.equal(feedKeptNote(sparse,'football'),'The live picture comes first. This page keeps the goals, the big chances and decisions, and a summary.');
 assert.equal(feedKeptNote(sparse,'general'),'The live picture comes first. This page keeps the main moments, and a summary.');
 assert.equal(feedKeptNote(sparse,'drama'),feedKeptNote(sparse,'general'));
 for(const profile of ['general','drama','boxing'])assert.equal(/goal|football|match/i.test(feedKeptNote(sparse,profile)),false,profile);
 assert.equal(feedKeptNote({...sparse,enabled:false},'football'),'','the fuller page needs no note');
 assert.equal(feedKeptNote({...sparse,writing:'all'},'general'),'The live picture comes first. This page keeps clips and pictures of the main moments, with the full written account.');
 for(const profile of ['football','boxing','drama','general'])assert.ok(feedKeptNote(sparse,profile).length<=110,'one short line');
});

import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const b=await build({entryPoints:['src/transcript-passage.ts'],bundle:true,format:'esm',platform:'node',write:false});const {canAppendTranscript,PASSAGE_MAX_MEMBERS,PASSAGE_PENDING_MAX_MEMBERS,PASSAGE_MAX_SPAN_MS,PASSAGE_MAX_GAP_MS}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
const item=(id,startMs,endMs,extra={})=>({id,roomId:'room',sourceKey:'source',startMs,endMs,text:id,revision:0,...extra});
test('groups only scoped forward non-overlapping excerpts with small gaps',()=>{
 const group={members:[item('a',0,10000)]};assert(canAppendTranscript(group,item('b',10000,20000)));assert(canAppendTranscript(group,item('b',16000,20000)));assert(canAppendTranscript(group,item('b',20000,21000)));
 for(const entry of [item('x',20001,21000),item('x',9999,20000),item('x',0,1000),item('x',10000,20000,{roomId:'other'}),item('x',10000,20000,{sourceKey:'other'}),item('x',10000,10000),item('x',NaN,20000)])assert(!canAppendTranscript(group,entry));
 assert.equal(PASSAGE_MAX_GAP_MS,10000);
});
test('group span and member limits are explicit and bounded',()=>{
 const group={members:[item('a',0,10000)]};assert(canAppendTranscript(group,item('x',10000,PASSAGE_MAX_SPAN_MS)));assert(!canAppendTranscript(group,item('x',10000,PASSAGE_MAX_SPAN_MS+1)));
 group.members=Array.from({length:PASSAGE_MAX_MEMBERS},(_,i)=>item(String(i),i*1000,(i+1)*1000,{text:'Sentence.'}));assert(!canAppendTranscript(group,item('next',12000,13000)));
 group.members=Array.from({length:PASSAGE_PENDING_MAX_MEMBERS},(_,i)=>item(String(i),i*1000,(i+1)*1000));assert(!canAppendTranscript(group,item('next',32000,33000)));
});

test('a long individual excerpt remains separate rather than joining more text',()=>{
 const group={members:[item('long',0,95000)]};assert(!canAppendTranscript(group,item('later',95000,96000)));
});

test('a zero-duration signed excerpt remains separate',()=>{assert(!canAppendTranscript({members:[item('zero',1000,1000)]},item('next',1000,2000)))});

test('standalone editorial headings wait for source words, without hiding a complete correction',async()=>{
 const b=await build({entryPoints:['src/transcript-passage.ts'],bundle:true,format:'esm',platform:'node',write:false});const {completeTextEnd,unresolvedEditorialLead}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
 for(const text of ['[ Silence ] Correction to the earlier description.','[music] Clarification:','Correction.','Correction to the earlier description.','Clarification:','Update regarding the earlier report.','To clarify.','One correction.']){assert(unresolvedEditorialLead(text),text);assert.equal(completeTextEnd(text),0,text);assert.equal(completeTextEnd(text+' The claim was withdrawn.'),(text+' The claim was withdrawn.').length)}
 for(const text of ['Correction: it was a pass.','The correction was announced.','An update has arrived.','Correction to the score: the home side is ahead.']){assert.equal(unresolvedEditorialLead(text),false,text);assert(completeTextEnd(text)>0,text)}
});

// Explicit operator-run only: two sequential DeepSeek calls on author-created, fictional text (ADR-130).
// It asks the report writer for the summary at a break and the one at the end, the way the report desk would, and
// prints source and output as JSON lines for an independent Editor to read. A passing contract is not editorial
// acceptance. Does not use the app, the gateway or a room.
//   DEEPSEEK_API_KEY=<key> node checks/summary-provider-fixture.mjs
import {readFile} from 'node:fs/promises';
import {createReportWriter} from '../report-writer.mjs';
import {REPORT_LIMITS,validateReportContext} from '../report-contract.mjs';
const apiKey=process.env.DEEPSEEK_API_KEY;
if(!apiKey)throw Error('Set DEEPSEEK_API_KEY in the operator environment; do not put it in files or output.');
const fixture=JSON.parse(await readFile(new URL('./fixtures/editorial/summary-author-created.json',import.meta.url),'utf8'));
if(!Array.isArray(fixture.cases)||fixture.cases.length>2)throw Error('The batch is limited to two calls.');
const write=createReportWriter('deepseek',{apiKey,timeoutMs:20000});
for(const item of fixture.cases){
 const context=validateReportContext({profile:'football',summary:item.summary,title:fixture.title,names:fixture.names,story:item.story,answers:[],asked:[]});
 const record={id:item.id,summary:item.summary,source:item.transcripts,story:item.story,editorChecks:item.editorChecks};
 try{
  const result=await write({transcripts:item.transcripts,context});
  console.log(JSON.stringify({...record,result,chars:result.text.length,withinLimit:result.text.length<=REPORT_LIMITS.chars}));
 }catch(error){console.log(JSON.stringify({...record,error:{code:error?.code||'UNKNOWN',safeDetail:error?.safeDetail||null}}))}
}

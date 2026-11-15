// Explicit operator-run only: at most six sequential DeepSeek calls on author-created text.
// Each accepted post joins the running order sent with the next call, as in a room.
// Prints source and output as JSON lines for an independent Editor to read; a
// passing contract is not editorial acceptance. Does not use the app, gateway or a room.
import {readFile} from 'node:fs/promises';
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';
import {validateEditorContext} from '../editor-contract.mjs';
const apiKey=process.env.DEEPSEEK_API_KEY;
if(!apiKey)throw Error('Set DEEPSEEK_API_KEY in the operator environment; do not put it in files or output.');
const fixture=JSON.parse(await readFile(new URL('./fixtures/editorial/editor-desk-author-created.json',import.meta.url),'utf8'));
if(!Array.isArray(fixture.cases)||fixture.cases.length>6)throw Error('The batch is limited to six calls.');
const generate=createDeepseekCommentary({apiKey,timeoutMs:12000}),story=[];
for(const item of fixture.cases){
 const context=validateEditorContext({brief:fixture.brief,story:story.slice(-4)});
 const record={id:item.id,source:item.transcripts,freshRefs:item.freshRefs,context,editorChecks:item.editorChecks};
 try{
  const result=await generate({transcripts:item.transcripts,purpose:'editor',freshRefs:item.freshRefs,context});
  if(result.text)story.push({kind:result.kind,headline:result.headline,text:result.text});
  console.log(JSON.stringify({...record,result}));
 }catch(error){console.log(JSON.stringify({...record,error:{code:error?.code||'UNKNOWN',safeDetail:error?.safeDetail||null}}))}
}

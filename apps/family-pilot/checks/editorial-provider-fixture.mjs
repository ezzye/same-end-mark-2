// Explicit operator-run only; at most four calls, author-created text only.
// Prints source and output for independent reading. Does not access the app or room.
import {readFile} from 'node:fs/promises';
import {validateEditorialFixture} from './editorial-fixture-validation.mjs';
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';
const apiKey=process.env.DEEPSEEK_API_KEY;
if(!apiKey)throw Error('Set DEEPSEEK_API_KEY in the operator environment; do not put it in files or output.');
const fixtures=validateEditorialFixture(JSON.parse(await readFile(new URL('./fixtures/editorial/football-author-created.json',import.meta.url),'utf8')));
const generate=createDeepseekCommentary({apiKey,timeoutMs:12000});
let firstAccepted=false;
for(const item of fixtures.cases){
 if(item.id==='build-up-outcome-sequential'&&!firstAccepted){console.log(JSON.stringify({id:item.id,source:item.transcripts,freshRefs:item.freshRefs,editorChecks:item.editorChecks,skipped:'Prior fixture produced no nonempty valid result; simulated accepted context unavailable.'}));continue;}
 try {const result=await generate({transcripts:item.transcripts,purpose:item.purpose,freshRefs:item.freshRefs});if(item.id==='build-up')firstAccepted=!!result.text;console.log(JSON.stringify({id:item.id,source:item.transcripts,freshRefs:item.freshRefs,editorChecks:item.editorChecks,result}));}
 catch(error){console.log(JSON.stringify({id:item.id,source:item.transcripts,freshRefs:item.freshRefs,editorChecks:item.editorChecks,error:{code:error?.code||'UNKNOWN',safeDetail:error?.safeDetail||null}}));}
}

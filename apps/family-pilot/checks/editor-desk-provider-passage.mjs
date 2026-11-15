// Explicit operator-run only: one real DeepSeek call per window of an author-created
// fictional passage (at most twelve windows), plus at most one sub-editing retry each.
// It drives the adapter the way the host desk does: running order with revisable
// posts, notebook, glossary terms already explained, and the sub-editor's notes.
// Prints JSON lines for an independent Editor to read. A passing contract is not
// editorial acceptance. Does not use the gateway, a room, speech recognition or peers.
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';
import {EDITOR_GLOSSARIES} from '../editor-glossary.mjs';
const apiKey=process.env.DEEPSEEK_API_KEY;
if(!apiKey)throw Error('Set DEEPSEEK_API_KEY in the operator environment; do not put it in files or output.');
const {build}=createRequire(process.cwd()+'/package.json')('esbuild');
const built=await build({stdin:{contents:"export * from './src/editor-notebook';export * from './src/editor-subedit';export * from './src/editor-context';",resolveDir:process.cwd(),sourcefile:'passage.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createEditorNotebook,subedit,dropClosingQuestion,composeEditorContext}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const fixture=JSON.parse(await readFile(new URL('./fixtures/editorial/'+(process.env.EDITOR_PASSAGE||'editor-desk-passage.json'),import.meta.url),'utf8'));
if(!Array.isArray(fixture.windows)||fixture.windows.length>12)throw Error('The batch is limited to twelve windows.');
const profile=fixture.profile==='general'?'general':'football';
const generate=createDeepseekCommentary({apiKey,timeoutMs:15000}),notebook=createEditorNotebook(),heard=[],posts=[];let explained=[],serial=0,lastExplainerEnd=-Infinity;
const glossaryKey=headline=>Object.entries(EDITOR_GLOSSARIES[profile]).find(([,entry])=>entry.headline===headline)?.[0];
for(const window of fixture.windows){
 const fresh=window.excerpts.map(e=>({revision:0,...e})),end=Math.max(...fresh.map(e=>e.endMs));
 const earlier=heard.filter(e=>end-e.startMs<=90000).slice(-(12-fresh.length)),transcripts=[...earlier,...fresh],freshRefs=fresh.map((_,i)=>earlier.length+i+1);
 let revise,attempt=0,record;
 for(;;){
  const story=posts.slice(-4).map(p=>({entryId:p.entryId,kind:p.kind,headline:p.headline,text:p.text,revisable:!p.updated&&['update','key-moment','atmosphere'].includes(p.kind)}));
  const {context,ids}=composeEditorContext({brief:fixture.brief||'',story,profile,notebook:notebook.context(),revise,explained});
  record={window:window.id,attempt:++attempt,fresh:fresh.map(e=>e.text),context,editorChecks:window.editorChecks};
  try{
   const result=await generate({transcripts,purpose:'editor',freshRefs,context});
   notebook.apply(result.notes);
   if(story.at(-1)?.text.trim().endsWith('?')&&result.kind!=='quote')result.text=dropClosingQuestion(result.text);
   const target=result.revises?ids.get(result.revises):undefined;
   const faults=result.text?subedit(result,story.filter(p=>p.entryId!==target),notebook.context().people.map(p=>p.name)):[];
   console.log(JSON.stringify({...record,result,faults,notebookAfter:notebook.context()}));
   if(faults.length&&attempt===1){revise=faults;continue}
   if(result.text&&!(faults.length&&result.significance<3&&result.kind!=='correction')){
    const post={entryId:target??'post'+(++serial),kind:result.kind,headline:result.headline,text:result.text,updated:!!target};
    const at=posts.findIndex(p=>p.entryId===target);if(at>=0)posts[at]=post;else posts.push(post);
   }
   if(result.explainer&&result.kind!=='correction'&&end-lastExplainerEnd>=180000){const term=glossaryKey(result.explainer.headline);if(term&&!explained.includes(term)){lastExplainerEnd=end;explained=[...explained,term];posts.push({entryId:'post'+(++serial),kind:'explainer',headline:result.explainer.headline,text:result.explainer.text})}}
  }catch(error){console.log(JSON.stringify({...record,error:{code:error?.code||'UNKNOWN',safeDetail:error?.safeDetail||null,message:error?.code?undefined:String(error?.message).slice(0,200)}}))}
  break;
 }
 heard.push(...fresh);
}
console.log(JSON.stringify({feed:posts.map(p=>({kind:p.kind,headline:p.headline,text:p.text,...(p.updated?{updated:true}:{})}))}));

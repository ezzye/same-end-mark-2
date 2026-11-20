// Manual trial of the film and drama Editor (ADR-080) on a film's own subtitles, read as if they were the heard words.
// The subtitles are not kept in this repository: pass a file. Sintel (Blender Foundation, CC BY 3.0) is a fair test:
//   curl -o /tmp/sintel_en.srt https://durian.blender.org/wp-content/content/subtitles/sintel_en.srt
//   DEEPSEEK_API_KEY=... node checks/drama-provider.mjs /tmp/sintel_en.srt "Sintel, an animated short film"
// Without a key it prints what would be sent and stops. Reading the output is the test: does it tell the story as it
// happens, name only people the dialogue names, and say nothing that has not happened yet?
import {readFile} from 'node:fs/promises';
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';
import {editorPrompt} from '../editor-prompts.mjs';
import {validateEditorContext} from '../editor-contract.mjs';
const [file,brief='']=process.argv.slice(2);if(!file){console.error('Usage: node checks/drama-provider.mjs <subtitles.srt> [brief]');process.exit(2)}
const ms=t=>{const [h,m,s]=t.replace(',','.').split(':');return Math.round((+h*3600+ +m*60+ +s)*1000)};
const lines=(await readFile(file,'utf8')).replace(/\r/g,'').split(/\n\s*\n/).flatMap((block,i)=>{
 const rows=block.trim().split('\n'),at=rows.findIndex(r=>r.includes('-->'));if(at<0)return [];
 const [start,end]=rows[at].split('-->').map(x=>ms(x.trim().split(' ')[0])),text=rows.slice(at+1).join(' ').replace(/<[^>]+>/g,'').replace(/\s+/g,' ').trim();
 return text?[{id:`s${i}`,revision:0,startMs:start,endMs:Math.max(end,start+1),text:text.slice(0,400)}]:[];
});
// The desk gathers about 110 words or 75 seconds before it writes (ADR-072); a long silence also closes a window.
const windows=[];let open=[];const words=list=>list.reduce((n,l)=>n+l.text.split(/\s+/).length,0);
for(const line of lines){if(open.length&&(line.startMs-open[0].startMs>75000||words(open)>=110||line.startMs-open.at(-1).endMs>40000||open.length>=12)){windows.push(open);open=[]}open.push(line)}
if(open.length)windows.push(open);
const clock=t=>`${String(Math.floor(t/60000)).padStart(2,'0')}:${String(Math.floor(t/1000)%60).padStart(2,'0')}`;
const apiKey=process.env.DEEPSEEK_API_KEY;
validateEditorContext({brief:brief.trim().slice(0,71).trim(),story:[],profile:'drama'});
if(!apiKey){
 console.log(`No DEEPSEEK_API_KEY: nothing is sent. ${lines.length} lines in ${windows.length} windows; the Editor's instructions are ${editorPrompt('drama').length} characters.\n`);
 for(const [n,w] of windows.entries())console.log(`#${n+1} ${clock(w[0].startMs)} to ${clock(w.at(-1).endMs)}: ${w.length} lines, ${words(w)} words`);
 process.exit(0);
}
const generate=createDeepseekCommentary({apiKey,timeoutMs:30000,standard:'gist'});
const story=[];let posted=0,quiet=0,failed=0;
for(const [n,transcripts] of windows.entries()){
 const context={brief:brief.trim().slice(0,71).trim(),story:story.slice(-4),profile:'drama'};
 try{
  const r=await generate({transcripts,purpose:'editor',freshRefs:transcripts.map((_,i)=>i+1),context});
  if(!r.text){quiet++;console.log(`#${n+1} ${clock(transcripts[0].startMs)}: (nothing reportable)\n`);continue}
  posted++;console.log(`#${n+1} ${clock(transcripts[0].startMs)} [${r.kind}, ${r.significance}] ${r.headline}\n${r.text}\n  from: ${r.evidence.map(e=>JSON.stringify(e.quote)).join(' + ')}\n`);
  story.push({kind:r.kind,headline:r.headline,text:r.text.slice(0,400)});
 }catch(error){failed++;console.log(`#${n+1} ${clock(transcripts[0].startMs)}: not published (${error?.code||'error'}${error?.safeDetail?' '+error.safeDetail:''})\n`)}
}
console.log(`${posted} posted, ${quiet} quiet, ${failed} not published, of ${windows.length} windows.`);

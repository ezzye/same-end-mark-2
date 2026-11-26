// Renderer-only native DOM qualification. Synthetic records imitate verified
// positions; this does not verify signatures, peer delivery, ASR or media.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFile,writeFile,access} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {launchResourceBrowser} from './owned-resource-browser.mjs';

const fixture=String.raw`
import {createTimelineView} from './src/timeline-view';
import {createGridView} from './src/grid-view';
import {TEMPLATES} from './src/grid-page';
const $=(id:string)=>document.getElementById(id)!;
const list=$('room-timeline') as HTMLOListElement;
const card=(id:string)=>({clipId:id,roomId:'room',sourceKey:'source',signature:'sig-'+id,caption:'Synthetic moment',issuedAtMs:1000,durationMs:5000,totalBytes:100,manifest:{sha256:'hash-'+id}});
const a=card('a'),b=card('b');
let entry={id:'fragment',roomId:'room',sourceKey:'source',signature:'sig-fragment',revision:0,text:'Correction: the ball went toward the',startMs:1200,endMs:2000};
let ambiguous=false,items:any[]=[];
const position=(kind:string,id:string)=>({roomId:'room',sourceKey:'source',subject:{kind,id,signature:kind==='clip'?'sig-'+id:entry.signature},recordingId:'recording',startMs:kind==='clip'?0:1200,endMs:kind==='clip'?5000:2000,uncertaintyMs:0});
const grid=createGridView({list,template:TEMPLATES.standard});
const view=createTimelineView(list,$('timeline-announcement'),grid.focusTarget,()=>({available:0,local:false,busy:false}),()=>{},undefined,()=>true,()=>{},undefined,undefined,undefined,undefined,undefined);
view.setPlaceRows(grid);view.setSocialFeed(true);view.setFragmentPosition(position as any);
function render(){items=[{key:'clip:a',type:'clip',value:a},...(ambiguous?[{key:'clip:b',type:'clip',value:b}]:[]),{key:'transcript:fragment',type:'transcript',value:{members:[entry]}}];view.render(items)}
Object.assign(window,{r119:{render,ambiguous(value:boolean){ambiguous=value;render()},revise(){entry={...entry,signature:'sig-revised',revision:1,text:'Correction: revised words remain incomplete'};render()}}});render();
`;
const bundle=()=>build({stdin:{contents:fixture,resolveDir:process.cwd(),sourcefile:'r119-fixture.ts',loader:'ts'},bundle:true,platform:'browser',format:'iife',write:false});
if(process.argv.includes('--check-fixture')){await bundle();console.log('R119 renderer fixture compiled; no browser launched.');process.exit(0)}
const executablePath=process.env.PILOT_BROWSER,version=process.env.PILOT_VERSION,reportPath=process.env.PILOT_REPORT;
assert(executablePath?.startsWith('/')&&/^\d+(?:\.\d+){3}$/.test(version||'')&&reportPath?.startsWith('/'),'Set absolute PILOT_BROWSER and PILOT_REPORT and exact PILOT_VERSION');
try{await access(reportPath);throw Error('PILOT_REPORT must be fresh')}catch(e){if(e.code!=='ENOENT')throw e}
const html=await readFile('index.html','utf8'),css=html.match(/<style[^>]*>([\s\S]*?)<\/style>/i)?.[1];assert(css,'production styles missing');
const script=(await bundle()).outputFiles[0].text,sourceHash=createHash('sha256').update(script).digest('hex');
let owner,audit;const cases=[],errors=[];
try{
 owner=await launchResourceBrowser({executablePath,version,label:'r119-fragment-renderer',autoplayPolicy:'user-gesture-required'});
 for(const width of [390,1280]){
  const context=await owner.browser.newContext({viewport:{width,height:844}}),page=await context.newPage();
  page.on('pageerror',e=>errors.push('page error: '+e.message));
  await page.setContent(`<style>${css}</style><main id="session-panel" class="room-story"><div id="room-composer"><label for="chat-text">Message</label><input id="chat-text"></div><div id="room-feed"><ol id="room-timeline"></ol><details id="transcript-pending"><summary>Transcript fragments awaiting context</summary><div id="transcript-pending-content"></div></details><p id="timeline-announcement" role="status"></p></div></main>`);
  await page.addScriptTag({content:script});
  const card=page.locator('[data-entry-type=clip][data-clip-id=a]'),attached=card.locator('[data-transcript-fragments]'),pending=page.locator('#transcript-pending');
  await card.locator('details').first().evaluate(e=>e.open=true);
  assert.equal(await attached.locator('p').count(),1);assert.match(await attached.innerText(),/Correction: the ball went toward the/);assert.match(await attached.innerText(),/automatic excerpt, may be incomplete or misheard/);assert.equal(await pending.isVisible(),false);
  const draft=page.locator('#chat-text');await draft.click();await draft.fill('Unsent draft for the room');await draft.evaluate(e=>e.setSelectionRange(3,9));
  const before=await draft.evaluate(e=>({top:e.getBoundingClientRect().top,value:e.value}));
  await page.evaluate(()=>window.r119.ambiguous(true));
  const after=await draft.evaluate(e=>({top:e.getBoundingClientRect().top,value:e.value,focused:document.activeElement===e,selection:[e.selectionStart,e.selectionEnd]}));
  assert.equal(await attached.locator('p').count(),0);assert.equal(await pending.isVisible(),true);await pending.evaluate(e=>e.open=true);assert.match(await pending.innerText(),/Correction: the ball went toward the/);
  assert.equal(after.value,before.value);assert(after.focused);assert.deepEqual(after.selection,[3,9]);assert(Math.abs(after.top-before.top)<=2,'focused draft moved');
  await page.evaluate(()=>window.r119.ambiguous(false));assert.equal(await attached.locator('p').count(),1);assert.equal(await pending.isVisible(),false);
  const button=attached.locator('[data-action=correct-transcript]');await button.focus();await page.evaluate(()=>window.r119.revise());assert(await button.evaluate(e=>document.activeElement===e),'focused correction control was replaced');
  cases.push({width,passed:true,scope:'Synthetic direct renderer and DOM; position objects are not cryptographically verified or peer delivered.'});
 }
}catch(e){errors.push(String(e?.message||e))}
finally{if(owner)try{audit=await owner.close()}catch(e){errors.push('owned cleanup failed: '+String(e?.message||e))}else errors.push('browser not launched')}
const result={schema:'same-end-r119-fragment-renderer/1',passed:cases.length===2&&!errors.length&&audit?.passed===true,scope:'Synthetic renderer-only browser test; no signed P2P, real capture, semantic grounding, actual playing media, human listening, screen reader, physical device or owner acceptance.',sourceHash,cases,errors,cleanup:{passed:audit?.passed===true,originalPassed:audit?.originalCleanup?.passed===true,resourcesPassed:audit?.resources?.passed===true}};
await writeFile(reportPath,JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});console.log(JSON.stringify({passed:result.passed,cases:cases.length,errors}));if(!result.passed)process.exitCode=1;

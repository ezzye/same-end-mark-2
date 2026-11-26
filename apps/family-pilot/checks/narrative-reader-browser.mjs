// Synthetic renderer-only checks: no signatures, provider, P2P or real media.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFile,writeFile} from 'node:fs/promises';
import {launchResourceBrowser} from './owned-resource-browser.mjs';
import {pathToFileURL} from 'node:url';
const source=String.raw`
import {createTimelineView} from './src/timeline-view';
import {createGridView} from './src/grid-view';
import {TEMPLATES} from './src/grid-page';
import {createRoomTimeline} from './src/room-timeline';
const $=(id:string)=>document.getElementById(id)!;
const list=$('room-timeline') as HTMLOListElement;
const proof=(id:string,text:string,startMs:number)=>({id,roomId:'room',sourceKey:'source',signature:'proof-'+id,revision:0,startMs,endMs:startMs+900,text});
const full=proof('full','The home side wins the ball. A cross reaches the far post.',0);
const thin=proof('thin','A cross from the right.',1000);
const correction=proof('correction','Correction: it was a save, not a goal.',2000);
const clip={clipId:'clip',roomId:'room',sourceKey:'source',signature:'clip-sig',caption:'A supporter shares this clip.',issuedAtMs:1000,durationMs:5000,totalBytes:100,manifest:{sha256:'hash'}};
const sample={text:'The ball is played into the',sampleStartMs:0,sampleEndMs:1500};
const description={type:'clip-audio-transcript',kind:'speech-recognition',roomId:'room',sourceKey:'source',clipId:'clip',manifestSha256:'hash',durationMs:5000,signature:'sample-sig',text:sample.text,evidence:[{transcript:sample}]};
const grid=createGridView({list,template:TEMPLATES.standard});
const view=createTimelineView(list,$('timeline-announcement'),grid.focusTarget,()=>({available:0,local:false,busy:false,description}),()=>{},undefined,()=>false,undefined,()=> 'current');
view.setPlaceRows(grid);view.setSocialFeed(true);
const item=(e:any)=>({key:'transcript:'+e.id,type:'transcript',value:{members:[e]}});
const post=(id:string,text:string,source:any,kind?:string)=>({key:'commentary:'+id,type:'commentary',value:{id,roomId:'room',sourceKey:'source',signature:'ai-'+id,revision:0,version:kind?'semk2-commentary/2':'semk2-commentary/1',kind,headline:'Update',significance:kind?2:undefined,text,edited:false,withdrawn:false,evidence:[{transcript:source,quote:source.text}]}});
const chat={key:'text:chat',type:'text',value:{id:'chat',name:'Family',text:'Watching here!',role:'viewer',own:false,recipients:[],queued:[],accepted:[]}};
const clipItem={key:'clip:clip',type:'clip',value:clip};
function show(mode:string){view.clear();grid.reset();if(mode==='transcript')view.render([item(full),item(thin),item(correction),clipItem,chat] as any);else view.render([post('long','The home side wins the ball. A cross reaches the far post.',full,'update'),post('legacy','A cross from the right.',thin),post('correction','Correction: it was a save, not a goal.',correction,'correction'),clipItem,chat] as any)}
Object.assign(window,{narrativeFixture:{show,correction:()=>!!view.correctionTarget('source','correction'),story:()=>!!view.storyTarget('correction')}});`;
const script=(await build({stdin:{contents:source,resolveDir:process.cwd(),sourcefile:'narrative-fixture.ts',loader:'ts'},bundle:true,platform:'browser',format:'iife',write:false})).outputFiles[0].text;
const html=await readFile('index.html','utf8'),css=html.match(/<style[^>]*>([\s\S]*?)<\/style>/i)?.[1];assert(css);
const executablePath=process.env.PILOT_BROWSER,version=process.env.PILOT_VERSION,examples=process.env.PILOT_EXAMPLES;assert(executablePath?.startsWith('/')&&version&&examples?.startsWith('/'),'Set PILOT_BROWSER, PILOT_VERSION and PILOT_EXAMPLES');
const shell=`<style>${css}</style><main id="session-panel" class="room-story"><div id="room-feed"><ol id="room-timeline"></ol><details id="transcript-pending"><summary>Transcript fragments awaiting context</summary><div id="transcript-pending-content"></div></details><p id="timeline-announcement" role="status"></p></div></main>`;
let owner;const snapshots=[];
try{
 owner=await launchResourceBrowser({executablePath,version,label:'narrative-reader',autoplayPolicy:'user-gesture-required'});
 for(const mode of ['transcript','ai']){
  const context=await owner.browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage();await page.setContent(shell);await page.addScriptTag({content:script});await page.evaluate(mode=>window.narrativeFixture.show(mode),mode);
  const visible=await page.locator('#room-feed').innerText();assert(visible.includes('The home side wins the ball. A cross reaches the far post.'));assert(visible.includes('Watching here!'));assert(!visible.includes('A cross from the right.'));assert(!visible.includes('The ball is played into the'));
  const clip=page.locator('[data-entry-type="clip"]');assert((await clip.innerText()).includes('A supporter shares this clip.'));const clipDetails=clip.locator('details').first();await clipDetails.evaluate(e=>e.open=true);assert((await clipDetails.innerText()).includes('The ball is played into the'));await clipDetails.evaluate(e=>e.open=false);
  if(mode==='transcript'){
   const pending=page.locator('#transcript-pending');assert(await pending.isVisible());await pending.evaluate(e=>e.open=true);assert((await pending.innerText()).includes('A cross from the right.'));assert((await pending.innerText()).includes('Correction: it was a save, not a goal.'));assert(await page.evaluate(()=>window.narrativeFixture.correction()));await pending.evaluate(e=>e.open=false);
  }else{
   const held=page.locator('[data-entry-type="commentary"][data-held-copy="true"]');assert.equal(await held.count(),2);for(const node of await held.all()){const details=node.locator('details').first();assert(!(await node.innerText()).includes('A cross from the right.'));await details.evaluate(e=>e.open=true);assert((await details.innerText()).includes('signed transcript'));await details.evaluate(e=>e.open=false)}assert(await page.evaluate(()=>window.narrativeFixture.story()));
  }
  snapshots.push({mode,html:await page.locator('#room-feed').evaluate(e=>e.outerHTML)});await context.close();
 }
 const controls=`<script>const save=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['<!doctype html>'+document.documentElement.outerHTML],{type:'text/html'}));a.download='narrative-reader-examples.html';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)};document.getElementById('save').onclick=save;document.getElementById('share').onclick=async()=>{const file=new File(['<!doctype html>'+document.documentElement.outerHTML],'narrative-reader-examples.html',{type:'text/html'});if(navigator.canShare?.({files:[file]})){try{await navigator.share({files:[file],title:document.title});return}catch(e){if(e.name==='AbortError')return}}save();alert('File saved. Attach it to your message.')}<\/script>`;
 await writeFile(examples,`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Narrative reader examples</title><style>${css}\nbody{background:#f6f7fb;color:#171925;font-family:system-ui;margin:2rem}main{max-width:52rem;margin:auto}section{margin:2rem 0}button{margin:.3rem}</style></head><body><main><h1>Narrative reader examples</h1><p>Synthetic fixture rendered by the current feed code. Open the disclosures to inspect held source words and captions. This is not a real-provider or live-room result.</p><button id="save">Save HTML</button><button id="share">Share file</button>${snapshots.map(x=>`<section><h2>${x.mode==='transcript'?'Transcript only':'AI only, including older posts'}</h2>${x.html}</section>`).join('')}</main>${controls}</body></html>`);
 const saved=await owner.browser.newContext({acceptDownloads:true}),page=await saved.newPage();await page.goto(pathToFileURL(examples).href);
 assert((await page.locator('h1').innerText()).includes('Narrative reader examples'));
 const download=page.waitForEvent('download');await page.locator('#save').click();assert.equal((await download).suggestedFilename(),'narrative-reader-examples.html');
 await page.evaluate(()=>Object.defineProperty(navigator,'canShare',{value:()=>false,configurable:true}));page.on('dialog',dialog=>dialog.dismiss());const fallback=page.waitForEvent('download');await page.locator('#share').click();assert.equal((await fallback).suggestedFilename(),'narrative-reader-examples.html');await saved.close();
 console.log(JSON.stringify({passed:true,modes:snapshots.map(s=>s.mode),examples,save:true,shareFallback:true}));
}finally{if(owner){const audit=await owner.close();assert(audit.passed,'browser cleanup failed')}}

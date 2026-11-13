// Synthetic offered-choice presentation and shipped jump handler; no room or media.
// Run from apps/family-pilot with pinned PILOT_BROWSER, PILOT_VERSION and fresh absolute PILOT_REPORT.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {access,readFile,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {build} from 'esbuild';
import {OWNED_RESOURCE_INPUTS} from './owned-resource-inputs.mjs';
import {launchResourceBrowser} from './owned-resource-browser.mjs';
const browser=process.env.PILOT_BROWSER,version=process.env.PILOT_VERSION,report=process.env.PILOT_REPORT;
assert(browser?.startsWith('/')&&version&&report?.startsWith('/'),'pinned browser/version and fresh absolute report required');
try{await access(report);throw Error('report exists')}catch(e){if(e.code!=='ENOENT')throw e}
const files=[...new Set(['index.html','src/app.ts','src/readable-viewport.ts','src/room-composer-layout.ts','checks/sound-choice-layout-browser.mjs','checks/owned-resource-browser.mjs',...OWNED_RESOURCE_INPUTS,'package-lock.json',process.execPath,browser])];
const hashes=async()=>Object.fromEntries(await Promise.all(files.map(async p=>[p,createHash('sha256').update(await readFile(p)).digest('hex')])));
const before=await hashes();let after,owner,audit,failure;const errors=[],observations=[],contexts=[];
const bounded=async(p,label,ms=15000)=>{let t;try{return await Promise.race([p,new Promise((_,reject)=>{t=setTimeout(()=>reject(Error(label+' deadline')),ms)})])}finally{clearTimeout(t)}};
try{
 const html=await readFile('index.html','utf8'),app=await readFile('src/app.ts','utf8');
 const start=app.indexOf("$('stream-sound-choice-jump').onclick=()=>{"),end=app.indexOf("\nfor(const id of ['video-back-live'",start);
 assert(start>=0&&end>start,'actual jump handler boundaries missing');
 const handler=app.slice(start,end);
 const bundle=await build({stdin:{contents:`import {correctReadableScroll} from './readable-viewport';\nconst $=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;\n${handler}`,resolveDir:resolve('src'),loader:'ts'},bundle:true,write:false,format:'iife'});
 const clean=html.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi,'');
 // The managed launcher owns late-start cleanup; never race and abandon it.
 owner=await launchResourceBrowser({executablePath:browser,version,label:'sound-choice-layout'});
 // Cooperative work deadline: checked between bounded browser operations.
 // Managed launch and cleanup are outside this window and have their own safeguards.
 const workDeadline=Date.now()+30000;
 const remaining=()=>{const ms=workDeadline-Date.now();if(ms<=0)throw Error('fixture work deadline');return ms};
 for(const [width,height,role] of [[320,640,'viewer'],[390,844,'viewer'],[667,375,'viewer'],[1280,900,'host']]){
  remaining();
  const context=await bounded(owner.browser.newContext({viewport:{width,height},reducedMotion:'reduce'}),'context',remaining());contexts.push(context);
  const page=await bounded(context.newPage(),'page',remaining());page.setDefaultTimeout(5000);
  page.on('pageerror',()=>errors.push('page error'));await page.route('**/*',route=>route.abort());
  await bounded(page.setContent(clean,{waitUntil:'domcontentloaded'}),'fixture',remaining());
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const offer=await page.evaluate(role=>{
   document.body.classList.add('room-story');if(role==='host')document.body.classList.add('room-host');
   document.querySelector('#welcome').classList.add('hidden');
   for(const id of ['session-panel','watch-stage','programme-source-choice','stream-sound-choice-jump'])document.getElementById(id).classList.remove('hidden');
   document.querySelector('#programme-source-choice-note').textContent='Saved audio could not be checked. Retry temporary storage, or choose current shared sound. This choice will move your listening position forward and leave unheard saved commentary behind.';
   const spacer=document.createElement('div');spacer.style.height='1800px';spacer.setAttribute('aria-hidden','true');document.querySelector('#room-main').append(spacer);
   window.__confirmCount=0;document.querySelector('#programme-source-switch').addEventListener('click',()=>window.__confirmCount++);
   return document.activeElement.id;
  },role);
  assert.notEqual(offer,'programme-source-switch','offering choice must not focus confirm');
  await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
  await page.locator('#stream-sound-choice-jump').focus();
  if(width===390)await page.keyboard.press('Enter');else await page.locator('#stream-sound-choice-jump').click();
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const obs=await page.evaluate(()=>{
   const q=id=>document.getElementById(id), rect=e=>{const r=e.getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,height:r.height,width:r.width}};
   const button=q('programme-source-switch'),warning=q('programme-source-switch-warning'),toolbar=q('stream-primary-controls');
   const rgb=c=>{const m=c.match(/^rgba?\(([^)]+)\)$/);if(!m)throw Error('non-solid color');const n=m[1].split(/[, /]+/).filter(Boolean).map(Number);if(n.length>3&&n[3]!==1)throw Error('transparent color');return n.slice(0,3).map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4})};
   const lum=c=>{const [r,g,b]=rgb(c);return .2126*r+.7152*g+.0722*b},contrast=(a,b)=>{a=lum(a);b=lum(b);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)};
   const bs=getComputedStyle(button),ws=getComputedStyle(warning),bg=getComputedStyle(q('programme-source-choice')).backgroundColor,jump=q('stream-sound-choice-jump'),js=getComputedStyle(jump);
   return {width:innerWidth,height:innerHeight,focused:document.activeElement===button,button:rect(button),warning:rect(warning),toolbar:rect(toolbar),heading:q('programme-source-choice-title').textContent.trim(),jump:rect(jump),jumpContrast:contrast(js.color,js.backgroundColor),buttonContrast:contrast(bs.color,bs.backgroundColor),warningContrast:contrast(ws.color,bg),confirmCount:window.__confirmCount,overflow:document.documentElement.scrollWidth>innerWidth+1,scrollY};
  });
  const clear=(r,t)=>r.bottom<=t.top||r.top>=t.bottom||r.right<=t.left||r.left>=t.right;
  const visible=r=>r.top>=-1&&r.bottom<=height+1&&r.left>=-1&&r.right<=width+1;
  observations.push({role,...obs});
  await page.screenshot({path:resolve(dirname(report),`sound-choice-${role}-${width}x${height}.png`),animations:'disabled'});
  assert(obs.focused&&visible(obs.button)&&visible(obs.warning)&&clear(obs.button,obs.toolbar)&&clear(obs.warning,obs.toolbar),'jump must focus button with warning and button visible and unobscured');
  assert.equal(obs.heading,'Shared sound options','choice heading');assert(obs.warning.bottom<=obs.button.top&&obs.button.height>=48&&obs.button.width>=48&&obs.jump.height>=48&&obs.jump.width>=48,'warning and target geometry');
  assert(obs.buttonContrast>=7&&obs.warningContrast>=7&&obs.jumpContrast>=7,'solid color contrast');assert(!obs.overflow,'horizontal overflow');assert.equal(obs.confirmCount,0,'jump activated confirm');
  remaining();
  const disabled=await page.evaluate(()=>{const b=document.querySelector('#programme-source-switch');b.disabled=true;scrollTo(0,document.documentElement.scrollHeight);document.querySelector('#stream-sound-choice-jump').focus({preventScroll:true});const before=scrollY;document.querySelector('#stream-sound-choice-jump').click();return {before,after:scrollY,focus:document.activeElement.id,count:window.__confirmCount}});
  assert.equal(disabled.before,disabled.after,'disabled/busy choice scrolled');assert.equal(disabled.focus,'stream-sound-choice-jump','disabled/busy choice moved focus');assert.equal(disabled.count,0,'disabled choice confirmed');
  await bounded(context.close(),'context cleanup',Math.min(5000,remaining()));contexts.pop();
 }
}catch(e){failure=String(e?.message||e).replace(/(?:https?|wss?):\/\/\S+/g,'[URL]').slice(0,300)}
finally{for(const c of contexts)try{await bounded(c.close(),'context cleanup',3000)}catch{errors.push('context cleanup')}if(owner)try{audit=await bounded(owner.close(),'browser cleanup',60000);if(!audit.passed)errors.push('owned audit')}catch{errors.push('browser cleanup')}else errors.push('browser launch incomplete');try{after=await hashes();if(JSON.stringify(before)!==JSON.stringify(after))errors.push('hashed input changed')}catch{errors.push('after hashes unavailable')}}
const passed=!failure&&!errors.length&&audit?.passed===true&&observations.length===4;
await writeFile(report,JSON.stringify({passed,scope:'Synthetic offered-choice layout and actual jump handler only; no real recovery, media, screen-reader or physical-device acceptance.',observations,failure,errors,before,after,audit},null,2)+'\n',{mode:0o600,flag:'wx'});
console.log(JSON.stringify({passed,failure,errors,cleanup:audit?.passed??false}));if(!passed)process.exitCode=1;

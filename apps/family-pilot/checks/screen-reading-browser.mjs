// On-screen text trial: the built recogniser, loaded from this server only, reads generated scoreboards in a
// real browser page. Fictional graphics drawn on a canvas; no capture, no real broadcast. Measures load time,
// read time and accuracy on those graphics only.
// EDITOR_REPORT=/absolute/private/path.json node checks/screen-reading-browser.mjs
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {build} from 'esbuild';
import {createControlServer} from '../server.mjs';
import {OCR_RUNTIME,OCR_HTTP_ASSETS} from '../ocr-assets.mjs';
const reportPath=process.env.EDITOR_REPORT;assert(reportPath?.startsWith('/'),'Set EDITOR_REPORT to a private absolute path');
const b=await build({entryPoints:['src/screen-reading.ts'],bundle:true,format:'esm',platform:'node',write:false});const {parseScreenReading}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
const control=createControlServer({testMode:true,iceServers:[]});const log={checks:{},passed:false};let browser;
const boards=[
 {home:'HAL',away:'MAR',hg:1,ag:0,clock:'34:12',style:'dark'},{home:'HAL',away:'MAR',hg:2,ag:2,clock:'90:00',style:'dark'},{home:'RVR',away:'UTD',hg:0,ag:3,clock:'7:05',style:'light'},
 {home:'KES',away:'DUN',hg:4,ag:1,clock:'61:48',style:'light'},{home:'ABF',away:'WYC',hg:0,ag:0,clock:'0:30',style:'small'},{home:'NOR',away:'SOU',hg:1,ag:1,clock:'45:00',style:'small'},
];
try{
 await new Promise(r=>control.server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+control.server.address().port;
 browser=await chromium.launch({...(process.env.PILOT_BROWSER?{executablePath:process.env.PILOT_BROWSER}:{})});const page=await browser.newPage();
 const requests=[];page.on('request',r=>requests.push(r.url()));
 await page.goto(base+'/');await page.waitForFunction(()=>!!window.sameEndPilotTest);
 assert.equal(requests.filter(u=>new URL(u).pathname.startsWith('/ocr/')).length,0);log.checks.nothingFetchedBeforeEnabled=true;
 const result=await page.evaluate(async({runtime,boards})=>{
  const url=p=>new URL(p,location.origin).href,module=await import(url(runtime.engine)),engine=await module.createScreenReadingEngine({worker:url(runtime.worker),core:url(runtime.core),lang:url(runtime.lang)});
  const reads=[];
  for(const board of boards){
   // A 1280x720 picture: moving-looking pitch, a scoreboard top left, a clock beside it. Then the same crop the app takes.
   const frame=document.createElement('canvas');frame.width=1280;frame.height=720;const c=frame.getContext('2d');
   c.fillStyle='#2f7d3a';c.fillRect(0,0,1280,720);for(let i=0;i<12;i++){c.fillStyle=i%2?'#2a7335':'#348a41';c.fillRect(i*110,0,110,720)}
   const small=board.style==='small',size=small?20:30,x=40,y=small?30:36,dark=board.style!=='light';
   c.fillStyle=dark?'#101820':'#f4f4f4';c.fillRect(x,y,small?330:470,size+18);c.fillStyle=dark?'#ffffff':'#101820';c.font=`bold ${size}px Arial, Helvetica, sans-serif`;c.textBaseline='top';
   c.fillText(`${board.home} ${board.hg} - ${board.ag} ${board.away}`,x+14,y+9);c.fillText(board.clock,x+(small?235:340),y+9);
   const height=Math.round(720*0.28),scale=Math.min(3,Math.max(1,2560/1280)),strip=document.createElement('canvas');strip.width=Math.round(1280*scale);strip.height=Math.round(height*scale);strip.getContext('2d').drawImage(frame,0,0,1280,height,0,0,strip.width,strip.height);
   const blob=await new Promise(r=>strip.toBlob(r,'image/png')),started=performance.now(),read=await engine.recognise(blob);reads.push({board,text:read.text,confidence:read.confidence,ms:Math.round(performance.now()-started)});
  }
  await engine.close();return {loadMs:engine.loadMs,reads};
 },{runtime:OCR_RUNTIME,boards});
 const ocrRequests=[...new Set(requests.filter(u=>new URL(u).pathname.startsWith('/ocr/')||u.startsWith('blob:')===false&&!u.startsWith(base)))];
 log.requests=ocrRequests.map(u=>u.replace(base,''));assert(ocrRequests.every(u=>u.startsWith(base+'/ocr/')&&Object.hasOwn(OCR_HTTP_ASSETS,new URL(u).pathname)),'only pinned same-origin recogniser files were fetched');log.checks.onlyPinnedSameOriginFiles=true;
 log.downloadBytes=log.requests.reduce((n,p)=>n+(OCR_HTTP_ASSETS[p].bytes??0),0);
 log.loadMs=result.loadMs;log.reads=result.reads.map(r=>{const parsed=parseScreenReading(r.text),want=r.board;const scoreRight=!!parsed?.score&&parsed.score.home===want.home&&parsed.score.away===want.away&&parsed.score.homeGoals===want.hg&&parsed.score.awayGoals===want.ag;return {want:`${want.home} ${want.hg}-${want.ag} ${want.away} ${want.clock} (${want.style})`,text:r.text.trim().replace(/\s+/g,' '),ms:r.ms,scoreRight,scoreWrong:!!parsed?.score&&!scoreRight,clockRight:parsed?.clock===want.clock}});
 log.summary={boards:log.reads.length,scoreRight:log.reads.filter(r=>r.scoreRight).length,scoreWrong:log.reads.filter(r=>r.scoreWrong).length,clockRight:log.reads.filter(r=>r.clockRight).length,averageReadMs:Math.round(log.reads.reduce((n,r)=>n+r.ms,0)/log.reads.length)};
 assert.equal(log.summary.scoreWrong,0,'a misread scoreboard must not parse as a different score');log.checks.noWrongScore=true;assert(log.summary.scoreRight>=3,'the recogniser reads generated scoreboards');log.checks.recogniserRunsInPage=true;log.passed=true;
}catch(error){log.error=String(error?.message??error).slice(0,600)}
finally{await writeFile(reportPath,JSON.stringify(log,null,2),{mode:0o600});await browser?.close().catch(()=>{});await new Promise(r=>control.server.close(r));console.log(JSON.stringify({passed:log.passed,checks:log.checks,summary:log.summary,loadMs:log.loadMs,downloadBytes:log.downloadBytes,error:log.error}));process.exit(log.passed?0:1)}

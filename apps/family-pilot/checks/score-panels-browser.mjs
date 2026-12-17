// After npm run build, run node checks/score-panels-browser.mjs.
// Exercises local OCR, actual system fonts and the voting window. No match,
// remote service, credentials or saved recordings needed.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';
import {OCR_RUNTIME} from '../ocr-assets.mjs';

const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),contents:
 "export * from './src/screen-reading'; export * from './src/score-digits'; export * from './src/score-watch';"},
 bundle:true,format:'esm',platform:'browser',write:false});
const browser=await chromium.launch({executablePath:process.env.PILOT_BROWSER,headless:true});
const {server}=createControlServer({testMode:true,iceServers:[]});
try{
 await new Promise(done=>server.listen(0,'127.0.0.1',done));
 const base='http://127.0.0.1:'+server.address().port;
 const page=await browser.newPage({serviceWorkers:'block'});
 await page.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.origin!==base&&!['blob:','data:','about:'].includes(url.protocol))return route.abort();
  if(url.pathname==='/trial.mjs')return route.fulfill({body:Buffer.from(outputFiles[0].contents),contentType:'application/javascript'});
  if(url.pathname==='/runner')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Scoreboard check</title>'});
  return route.continue();
 });
 await page.goto(base+'/runner');
 const results=await page.evaluate(async runtime=>{
  const api=await import('/trial.mjs');
  const canvas=document.createElement('canvas');
  const pen=canvas.getContext('2d',{willReadFrequently:true});
  const text=(value,x,y,size,width)=>{
   pen.font='800 '+size+'px Arial';pen.fillStyle='#171520';
   pen.textAlign='center';pen.textBaseline='middle';pen.fillText(String(value),x,y,width);
  };
  const digits=[];
  canvas.width=400;canvas.height=80;
  for(const offset of [0,-19,19]){
   let correct=0,wrong=0;
   for(let a=0;a<10;a++)for(let b=0;b<10;b++){
    pen.fillStyle='#f5f5f9';pen.fillRect(0,0,400,80);
    text(a,164+offset,40,48,43);text(b,236+offset,40,48,43);
    const pixels=pen.getImageData(0,0,400,80);
    if(api.corroborateDigits(pixels,a,b))correct++;
    for(let n=0;n<10;n++){
     if(a!==n&&api.corroborateDigits(pixels,n,b))wrong++;
     if(b!==n&&api.corroborateDigits(pixels,a,n))wrong++;
    }
   }
   digits.push({offset,correct,wrong});
  }
  const mod=await import(runtime.engine),url=s=>new URL(s,location.origin).href;
  const reader=await mod.createScreenReadingEngine({worker:url(runtime.worker),core:url(runtime.core),lang:url(runtime.lang)});
  const runs=[];
  try{
   for(const [w,h] of [[640,360],[800,418],[1104,790],[1280,720],[1536,864],[1728,962],[1920,1080]]){
    const changes=[];
    const watch=api.createScoreWatch({onChange:c=>changes.push([c.toHome,c.toAway,c.firstNewMs])});
    const wrongVotes=[];
    for(let i=0;i<16;i++){
     const [a,b]=[[0,0],[1,0],[2,0],[2,1]][Math.floor(i/4)];
     canvas.width=w;canvas.height=h;
     pen.fillStyle=['#66862d','#667747','#8da355','#33333d','#767986','#506339'][i%6];
     pen.fillRect(0,0,w,h);
     const scale=Math.min(w/622,h/349);
     pen.translate((w-622*scale)/2,(h-349*scale)/2);pen.scale(scale,scale);
     pen.fillStyle='#141720';pen.fillRect(47,304,139,18);
     pen.fillStyle='#eeeeef';pen.fillRect(63,304,82,18);
     text('HAL',79,313.8,9.2,18);text('MAR',129,313.8,9.2,19);
     text(a,95.8,313.8,10.3,7);text(b,111.5,313.8,10.3,7);
     pen.fillStyle='#eee';pen.font='650 9.6px Arial';pen.fillText('34:'+String(10+i*3),164,313.8,29);
     const frame=await createImageBitmap(canvas);
     try{
      const crops=await api.cropScreenReadingFrame(frame);
      const result=await api.readScreenReadingFrame(crops,reader);
      for(const vote of result.ribbons??[])if(vote.homeGoals!==a||vote.awayGoals!==b)wrongVotes.push(i);
      watch.observe(i*3000,result.ribbons);
     }finally{frame.close()}
    }
    runs.push({w,h,changes,wrongVotes});
   }
  }finally{await reader.close()}
  return {...digits[0],digits,runs};
 },OCR_RUNTIME);
 console.log(JSON.stringify(results));
 for(const trial of results.digits){
  assert.equal(trial.wrong,0,'a wrong digit must never corroborate the reading');
  assert.ok(trial.correct>=50,'at least half of the distinct pairs were corroborated at offset '+trial.offset);
 }
 for(const run of results.runs){
  assert.deepEqual(run.wrongVotes,[]);
  for(const [home,away,ms] of run.changes){
   assert.deepEqual([home,away],[[0,0],[1,0],[2,0],[2,1]][Math.floor(ms/12000)]);
  }
 }
 // Font rasterisation is host-dependent. Print every miss as well as hits.
 assert.ok(results.runs.some(r=>r.changes.length===3),'expected a complete match at one or more sizes');
}finally{
 await browser.close();
 server.closeAllConnections?.();
 await new Promise(done=>server.close(done));
}

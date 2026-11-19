// Does captured sound survive a busy page? (ADR-079)
// The capture code the app ships (its patched Mediabunny: MediaStreamTrackProcessor, the awaited encoder and the gap
// filling) records a steady tone in a real Chromium while the page's main thread is held for seconds at a time. It runs
// once with the sound queue the app had before (256 buffers) and once with the installed one. A hole in the recording is
// sound that was lost and replaced with silence. Opus stands in for AAC, which this Chromium build cannot encode; the
// queue and the gap filling are the same code for both. Not a capture of a tab, not a Mac, not a match.
// Needs ffmpeg. AUDIO_QUEUE_REPORT=/absolute/private/path.json node checks/audio-queue-browser.mjs
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {build} from 'esbuild';
import {chromium} from 'playwright';
const reportPath=process.env.AUDIO_QUEUE_REPORT;assert(reportPath?.startsWith('/'),'Set AUDIO_QUEUE_REPORT to a private absolute path');
const pin=/maxBufferSize: (\d+)/;
async function bundle(queue){
 let installed;const swap={name:'queue',setup(b){b.onLoad({filter:/mediabunny[\\/]dist[\\/]modules[\\/]src[\\/]media-source\.js$/},async args=>{let code=await readFile(args.path,'utf8');const found=code.match(new RegExp(pin.source,'g'))||[];assert.equal(found.length,1,'one sound queue in the installed Mediabunny');installed=Number(pin.exec(code)[1]);if(queue)code=code.replace(pin,'maxBufferSize: '+queue);return {contents:code,loader:'js'}})}};
 const out=await build({entryPoints:['checks/audio-queue-browser-fixture.ts'],bundle:true,format:'iife',write:false,plugins:[swap]});return {js:out.outputFiles[0].text,installed};
}
// Seconds of the 440 Hz tone that came out, and every stretch of at least 5 ms of silence inside it.
function listen(webm,file){
 execFileSync('ffmpeg',['-v','error','-y','-i','pipe:0','-ac','1','-ar','44100','-f','s16le',file],{input:webm});
 const pcm=execFileSync('cat',[file],{maxBuffer:1<<28}),n=pcm.length>>1;let run=0,silent=0;const holes=[];
 for(let i=0;i<n;i++){if(Math.abs(pcm.readInt16LE(i*2))<=40)run++;else{if(run>=220){holes.push(run);silent+=run}run=0}}
 if(run>=220){holes.push(run);silent+=run}
 return {seconds:+(n/44100).toFixed(2),holes:holes.length,silentSeconds:+(silent/44100).toFixed(2),silentPercent:+(100*silent/Math.max(1,n)).toFixed(2),longestHoleSeconds:+(Math.max(0,...holes)/44100).toFixed(2)};
}
// name, seconds of capture, how the page is held, seconds allowed afterwards for waiting sound to be encoded
const cases=[['page free',6,null,3],['page held 6 seconds at a time',8,{busyMs:6000,idleMs:800,sliceMs:6000},8],['page held 12 seconds at a time',14,{busyMs:12000,idleMs:1500,sliceMs:12000},14]];
const report={passed:false,runs:[]};let browser,server,work;
try{
 work=await mkdtemp(join(tmpdir(),'same-end-audio-queue-'));
 const before=await bundle(256),after=await bundle(undefined);report.installedQueue=after.installed;assert(after.installed>=3000,'the installed sound queue holds at least thirty seconds');
 const pages={'/before.js':before.js,'/after.js':after.js};
 server=createServer((request,response)=>{const path=request.url.split('?')[0];if(pages[path]){response.setHeader('content-type','text/javascript');response.end(pages[path])}else{response.setHeader('content-type','text/html');response.end(`<!doctype html><title>sound queue</title><script src="/${request.url.includes('before')?'before':'after'}.js"></script>`)}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port+'/';
 browser=await chromium.launch({args:['--autoplay-policy=no-user-gesture-required'],...(process.env.PILOT_BROWSER?{executablePath:process.env.PILOT_BROWSER}:{})});report.browser=browser.version();
 for(const [queue,label] of [['before',256],['after',after.installed]])for(const [name,seconds,stall,drain] of cases){
  const page=await browser.newPage();await page.goto(base+'?'+queue);await page.evaluate(ms=>{window.drainMs=ms},drain*1000);
  const result=await page.evaluate(([s,st])=>window.runCapture(s,st||undefined),[seconds,stall]);await page.close();
  const heard=listen(Buffer.from(result.webm,'base64'),join(work,'out.pcm'));report.runs.push({queue:label,case:name,pageHeldSeconds:+(result.stalledMs/1000).toFixed(1),...heard});
 }
 const pick=(queue,name)=>report.runs.find(r=>r.queue===queue&&r.case===name);
 for(const queue of [256,after.installed])assert.equal(pick(queue,'page free').holes,0,'a free page loses nothing with either queue');
 assert(pick(256,'page held 6 seconds at a time').silentSeconds>=3,'the old queue loses sound when the page is held for six seconds');
 assert(pick(256,'page held 12 seconds at a time').longestHoleSeconds>=8,'and loses most of a twelve second hold');
 for(const [name] of cases.slice(1)){const run=pick(after.installed,name);assert.equal(run.holes,0,'the installed queue loses nothing: '+name);assert.equal(run.silentSeconds,0)}
 assert(pick(after.installed,'page held 12 seconds at a time').seconds>pick(256,'page held 12 seconds at a time').seconds+8,'and the sound that was lost before is now in the recording');
 report.passed=true;
}catch(error){report.error=String(error?.message??error).slice(0,600)}
finally{await writeFile(reportPath,JSON.stringify(report,null,2),{mode:0o600});await browser?.close().catch(()=>{});if(server)await new Promise(resolve=>server.close(resolve));if(work)await rm(work,{recursive:true,force:true});for(const run of report.runs)console.log(JSON.stringify(run));console.log(JSON.stringify({passed:report.passed,installedQueue:report.installedQueue,error:report.error}));process.exit(report.passed?0:1)}

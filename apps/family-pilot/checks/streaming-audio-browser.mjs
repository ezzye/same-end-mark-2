import {OWNED_RESOURCE_INPUTS} from './owned-resource-inputs.mjs';
// One generated-audio case per fresh browser. No HTTP programme media.
import {build} from 'esbuild';
import {launchOwnedBrowser} from './owned-browser.mjs';
import {createServer} from 'node:http';
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const browserPath=process.env.STREAM_BROWSER,version=process.env.STREAM_BROWSER_VERSION, mode=process.env.STREAM_CASE||'all', held=process.env.STREAM_HOLD==='1';
if(!['all','publisher','baseline'].includes(mode))throw Error('Invalid STREAM_CASE');
if(!browserPath?.startsWith('/')||!version)throw Error('Explicit STREAM_BROWSER and STREAM_BROWSER_VERSION required');
const entry='checks/fixtures/streaming-audio-browser.ts';
const buildOptions={entryPoints:[entry],bundle:true,write:false,platform:'browser',format:'iife',metafile:true};
const initial=await build(buildOptions);
const fixedPaths=[...new Set([...(Object.keys(initial.metafile.inputs).filter(p=>!p.startsWith('(disabled):'))),'checks/fixtures/streaming-audio-browser.ts','checks/streaming-audio-browser.mjs',...OWNED_RESOURCE_INPUTS,'checks/owned-process-native.c','checks/owned-process-native-state.mjs','checks/owned-browser-safety.mjs','package.json','package-lock.json','node_modules/mediabunny/package.json'])].sort();
if(fixedPaths.some(p=>p.startsWith('/')||p.split('/').includes('..')))throw Error('Invalid diagnostic input path');
// Freeze the actual runner/browser tooling as well as esbuild's bundled dependencies.
async function guardedInputs(){
  const found=[];async function walk(dir){for(const item of await readdir(dir,{withFileTypes:true})){const path=dir+'/'+item.name;if(item.isDirectory())await walk(path);else if(item.isFile())found.push(path);else throw Error('Unexpected link or non-file in guarded dependency: '+path);}}
  for(const dir of ['node_modules/playwright','node_modules/playwright-core','node_modules/esbuild','node_modules/@esbuild'])await walk(dir);
  return [...new Set([...fixedPaths,...found])].sort();
}
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const hashes=async()=>{const paths=await guardedInputs();return {files:Object.fromEntries(await Promise.all(paths.map(async p=>[p,digest(await readFile(p))]))),executable:digest(await readFile(browserPath)),node:digest(await readFile(process.execPath))};};
const before=await hashes(),rebuilt=await build(buildOptions);
assert.deepEqual(Object.keys(rebuilt.metafile.inputs).sort(),Object.keys(initial.metafile.inputs).sort());
assert.equal(digest(rebuilt.outputFiles[0].contents),digest(initial.outputFiles[0].contents),'fixture bundle changed during build');
assert.deepEqual(await hashes(),before,'diagnostic inputs changed during build');
const bundle=rebuilt.outputFiles[0].text,bundleHash=digest(rebuilt.outputFiles[0].contents);
const server=createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end('<!doctype html><title>Local streaming AAC</title>');});
const errors=[],runId=randomUUID(),pageErrors=[];let owned,browser,context,page,audit,encoderTrace;const results=[];
const bound=async(p,label,ms=10000)=>{let t;try{return await Promise.race([p,new Promise((_,reject)=>{t=setTimeout(()=>reject(Error(label+' timeout')),ms);})]);}finally{clearTimeout(t);}};
const phase=async(label,fn)=>{try{await bound(Promise.resolve().then(fn),label);}catch(e){errors.push(`${label}: ${e.message}`);}};
try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  owned=await launchOwnedBrowser({executablePath:browserPath,version,label:'streaming-audio'});browser=owned.browser;
  context=await bound(browser.newContext(),'context');page=await bound(context.newPage(),'page');page.on('pageerror',e=>pageErrors.push(e.message));
  await bound(page.goto(`http://127.0.0.1:${server.address().port}/`),'page load');await bound(page.addScriptTag({content:bundle}),'fixture load');
  await owned.checkpoint('before-media');
  if(mode==='all')for(const rate of [44100,48000]){
    let zeroInputFirst;
    for(const offset of [-.1,0,.1,'calibrated-zero']){
      const actualOffset=offset==='calibrated-zero'?-zeroInputFirst:offset;
      const result=await bound(page.evaluate(({rate,offset})=>window.runStreamingAudioCase(rate,offset),{rate,offset:actualOffset}),'generated AAC',30000);result.label=offset;results.push(result);
      assert.deepEqual(pageErrors,[]);assert.equal(result.status.state,'finished');assert.equal(result.packets,result.parsed);assert(result.maxDifference<=2/rate);assert(result.objects.length>=3);assert.equal(result.objects[0].kind,'init');assert(result.totalBytes<2*1024*1024);
      if(offset===0)zeroInputFirst=result.firstPacket.timestamp;if(offset==='calibrated-zero')assert(Math.abs(result.firstPacket.timestamp)<=1/rate,'calibrated verification did not produce a zero first PTS');
    }
  }
  for(const hold of (mode==='baseline'?[false]:mode==='publisher'?[held]:[false,true])){const publisher=await bound(page.evaluate(({hold,baseline})=>window.runMuxedTimingCase(hold,baseline),{hold,baseline:mode==='baseline'}),'generated publisher',30000);results.push({publisher});assert.deepEqual(pageErrors,[]);assert.deepEqual(publisher.errors,[]);assert(publisher.muxed.filter(x=>x.kind==='media').length>=2);if(mode!=='baseline'){assert.equal(publisher.videoStatus.state,'finished');assert.equal(publisher.audioStatus.state,'finished');assert(publisher.timings.length>=2);assert(publisher.audio.length>=3);if(hold){assert(publisher.held>0);assert(publisher.stopMs<4000,'primary Stop waited for held timing consumer');}}}
}catch(e){if(e.audit)audit=e.audit;errors.push(`case: ${e.message}`);try{if(mode==='baseline'&&page)encoderTrace=await bound(page.evaluate(()=>window.encoderTrace),'encoder trace',1000);}catch(traceError){errors.push(`trace: ${traceError.message}`);}}
finally{
  if(context)await phase('context-close',()=>context.close());
  if(owned){try{audit=await owned.close();if(!audit.passed)errors.push('owned browser cleanup failed');}catch(e){errors.push('owned browser close: '+e.message);}}
  else if(!audit)errors.push('owned browser launch incomplete');
  server.closeAllConnections();if(server.listening)await phase('http-close',()=>new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve())));
  let after;try{after=await hashes();assert.deepEqual(after,before);}catch(e){errors.push('input verification: '+e.message);}
  const file=`.local/pilot/streaming-audio-${runId}.json`;await mkdir('.local/pilot',{recursive:true});
  await writeFile(file,JSON.stringify({version,browserPath,mode,held,bundleHash,before,after,results,encoderTrace,pageErrors,errors,browserAudit:audit},null,2)+'\n',{mode:0o600,flag:'wx'});
  console.log(JSON.stringify({file,cases:results.length,errors,cleanup:audit?.passed??false}));
}
if(errors.length)process.exitCode=1;

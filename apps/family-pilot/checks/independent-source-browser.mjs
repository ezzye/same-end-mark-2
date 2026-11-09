import {OWNED_RESOURCE_INPUTS} from './owned-resource-inputs.mjs';
// One generated-audio case per fresh browser. No HTTP programme media.
import {build} from 'esbuild';
import {launchOwnedBrowser} from './owned-browser.mjs';
import {createServer} from 'node:http';
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const browserPath=process.env.STREAM_BROWSER,version=process.env.STREAM_BROWSER_VERSION, mode='independent-source';
if(!browserPath?.startsWith('/')||!version)throw Error('Explicit STREAM_BROWSER and STREAM_BROWSER_VERSION required');
const entry='checks/fixtures/independent-source-browser.ts';
const buildOptions={entryPoints:[entry],bundle:true,write:false,platform:'browser',format:'iife',metafile:true};
const initial=await build(buildOptions);
const fixedPaths=[...new Set([...(Object.keys(initial.metafile.inputs).filter(p=>!p.startsWith('(disabled):'))),'checks/fixtures/independent-source-browser.ts','checks/independent-source-browser.mjs',...OWNED_RESOURCE_INPUTS,'checks/owned-process-native.c','checks/owned-process-native-state.mjs','checks/owned-browser-safety.mjs','package.json','package-lock.json','node_modules/mediabunny/package.json'])].sort();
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
  owned=await launchOwnedBrowser({executablePath:browserPath,version,label:'independent-source'});browser=owned.browser;
  context=await bound(browser.newContext(),'context');page=await bound(context.newPage(),'page');page.on('pageerror',e=>pageErrors.push(e.message));
  await bound(page.goto(`http://127.0.0.1:${server.address().port}/`),'page load');await bound(page.addScriptTag({content:bundle}),'fixture load');
  await owned.checkpoint('before-media');
  const result=await bound(page.evaluate(()=>window.runIndependentSource()),'independent source',30000);results.push(result);assert.deepEqual(pageErrors,[]);assert.deepEqual(result.errors,[]);assert.equal(result.videoStatus.state,'finished');assert.equal(result.audioStatus.state,'finished');assert.equal(result.lateHeads,0);assert(result.headCount>0);for(const track of ['audio','muxed']){assert(result.last.tracks[track].init);assert(result.last.tracks[track].media.length>0);assert.equal(result.last.tracks[track].state,'ended');}
}catch(e){if(e.audit)audit=e.audit;errors.push(`case: ${e.message}`);}
finally{
  if(context)await phase('context-close',()=>context.close());
  if(owned){try{audit=await owned.close();if(!audit.passed)errors.push('owned browser cleanup failed');}catch(e){errors.push('owned browser close: '+e.message);}}
  else if(!audit)errors.push('owned browser launch incomplete');
  server.closeAllConnections();if(server.listening)await phase('http-close',()=>new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve())));
  let after;try{after=await hashes();assert.deepEqual(after,before);}catch(e){errors.push('input verification: '+e.message);}
  const file=`.local/pilot/independent-source-${runId}.json`;await mkdir('.local/pilot',{recursive:true});
  await writeFile(file,JSON.stringify({version,browserPath,mode,bundleHash,before,after,results,encoderTrace,pageErrors,errors,browserAudit:audit},null,2)+'\n',{mode:0o600,flag:'wx'});
  console.log(JSON.stringify({file,cases:results.length,errors,cleanup:audit?.passed??false}));
}
if(errors.length)process.exitCode=1;

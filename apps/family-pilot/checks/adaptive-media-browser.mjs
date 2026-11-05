// Explicit invocation only. This is a component fixture, not full UI acceptance.
import {build} from 'esbuild';
import {launchOwnedBrowser} from './owned-browser.mjs';
import {createServer} from 'node:http';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
const executablePath=process.env.ADAPTIVE_BROWSER,version=process.env.ADAPTIVE_BROWSER_VERSION;
const errors=[],pageErrors=[],requests=[],runId=randomUUID();let server,owned,context,page,audit,result,bundleHash,browserHash;
const bounded=async(p,label,ms)=>{let timer;try{return await Promise.race([p,new Promise((_,reject)=>timer=setTimeout(()=>reject(Error(label+' timeout')),ms))])}finally{clearTimeout(timer)}};
try{
 if(!executablePath?.startsWith('/')||!version)throw Error('ADAPTIVE_BROWSER and ADAPTIVE_BROWSER_VERSION required');
 const digest=x=>createHash('sha256').update(x).digest('hex');browserHash=digest(await readFile(executablePath));
 const bundle=await build({entryPoints:['checks/fixtures/adaptive-media-browser.ts'],bundle:true,write:false,platform:'browser',format:'iife',metafile:true});bundleHash=digest(bundle.outputFiles[0].contents);
 server=createServer((req,res)=>{requests.push({method:req.method,path:req.url});if(req.method==='GET'&&req.url==='/'){res.writeHead(200,{'content-type':'text/html','cache-control':'no-store'});res.end('<!doctype html><title>Synthetic adaptive media fixture</title>')}else{res.writeHead(404);res.end()}});
 await bounded(new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)}),'server listen',5000);
 owned=await launchOwnedBrowser({executablePath,version,label:'adaptive-media'});context=await bounded(owned.browser.newContext(),'context',10000);page=await bounded(context.newPage(),'page',10000);page.on('pageerror',e=>pageErrors.push(e.message));
 await bounded(page.goto(`http://127.0.0.1:${server.address().port}/`),'page load',10000);await bounded(page.addScriptTag({content:bundle.outputFiles[0].text}),'fixture load',10000);await owned.checkpoint('before-components');
 result=await bounded(page.evaluate(slow=>slow?window.runSlowVideoProbe():window.runAdaptiveMedia(),process.env.ADAPTIVE_SLOW_ONLY==='1'),'component fixture',360000);if(result.errors?.length)errors.push(...result.errors);if(result.shaper?.queued!==0)errors.push('outbound shaper queue did not drain');if(pageErrors.length)errors.push(...pageErrors.map(x=>'page: '+x));
}catch(e){if(e.audit)audit=e.audit;errors.push(e.message)}finally{
 if(context)try{await bounded(context.close(),'context close',10000)}catch(e){errors.push(e.message)}
 if(owned)try{audit=await bounded(owned.close(),'owned browser close',60000);if(!audit.passed)errors.push('owned browser closure failed')}catch(e){errors.push(e.message)}else if(!audit)errors.push('owned browser not started');
 if(server){server.closeAllConnections();if(server.listening)try{await bounded(new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve())),'server close',10000)}catch(e){errors.push(e.message)}}
 if(requests.some(x=>x.method!=='GET'||!['/','/favicon.ico'].includes(x.path)))errors.push('unexpected HTTP request');
 const report={scope:(process.env.ADAPTIVE_SLOW_ONLY==='1'?'cold slow video probe; ':'')+'synthetic component fixture; shaped data-channel application bytes are not ISP capacity; no full UI acceptance',version,executablePath,browserHash,bundleHash,runId,result,requests,pageErrors,errors,browserAudit:audit,serverClosed:!server?.listening};
 try{await mkdir('.local/pilot',{recursive:true});const file=`.local/pilot/adaptive-media-${runId}.json`;await writeFile(file,JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'});console.log(JSON.stringify({file,errors,cleanup:audit?.passed??false,serverClosed:report.serverClosed,queued:result?.shaper?.queued??null}))}catch(e){console.log(JSON.stringify({errors:[...errors,'report write: '+e.message],cleanup:audit?.passed??false,serverClosed:report.serverClosed}))}
}
if(errors.length)process.exitCode=1;

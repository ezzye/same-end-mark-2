// Prepared synthetic component test. Run only under the owner's frozen-manifest wrapper.
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {launchOwnedBrowser} from './owned-browser.mjs';
const executablePath=process.env.PILOT_BROWSER,version=process.env.PILOT_VERSION,reportPath=process.env.PILOT_REPORT;
const runFile=promisify(execFile);
const digest=b=>createHash('sha256').update(b).digest('hex');
const bounded=async(p,label,ms=15000)=>{let timer;try{return await Promise.race([p,new Promise((_,reject)=>timer=setTimeout(()=>reject(Error(label+' timeout')),ms))])}finally{clearTimeout(timer)}};
const server=createServer((_req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Generated still test</title>')});
let owned,context,observations,failure,audit,executableHash,bundleHash,fixtureTypechecked=false,stage='configuration';const cleanupErrors=[];
try{
 if(!executablePath?.startsWith('/')||!version||!reportPath?.startsWith('/'))throw Error('Set PILOT_BROWSER, PILOT_VERSION and absolute PILOT_REPORT');
 stage='typecheck';await runFile(process.execPath,['node_modules/typescript/bin/tsc','--noEmit','-p','checks/moment-still-tsconfig.json'],{timeout:15000,maxBuffer:1024*1024});fixtureTypechecked=true;
 stage='hash executable';executableHash=digest(await bounded(readFile(executablePath),stage));
 stage='bundle';const built=await bounded(build({entryPoints:['checks/moment-still-browser-fixture.ts'],bundle:true,format:'iife',globalName:'momentFixture',platform:'browser',write:false}),stage);bundleHash=digest(built.outputFiles[0].contents);
 stage='server';await bounded(new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)}),stage);
 stage='launch';let timedOut=false;const launch=launchOwnedBrowser({executablePath,version,label:'moment-still'});launch.then(x=>{if(timedOut)void x.close().catch(()=>{})},()=>{});try{owned=await bounded(launch,stage,45000)}catch(e){timedOut=true;throw e}
 stage='context';context=await bounded(owned.browser.newContext(),stage);const page=await bounded(context.newPage(),'new page');
 stage='navigation';await bounded(page.goto(`http://127.0.0.1:${server.address().port}/`,{timeout:15000}),stage);
 stage='inject';await bounded(page.addScriptTag({content:built.outputFiles[0].text}),stage);
 stage='evaluate';observations=await bounded(page.evaluate(()=>window.momentFixture.verifyMomentStill()),stage,90000);
}catch(e){failure={stage,name:e?.name||'Error',message:e?.message||'failure'}}
finally{
 if(context)try{await bounded(context.close(),'context close')}catch(e){cleanupErrors.push(String(e))}
 if(owned)try{audit=await bounded(owned.close(),'owner close',45000)}catch(e){cleanupErrors.push(String(e))}
 if(server.listening)try{await bounded(new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve())),'server close')}catch(e){cleanupErrors.push(String(e));server.closeAllConnections()}
}
const report={passed:!!observations&&!failure&&!!audit?.passed&&!cleanupErrors.length,scope:'Synthetic component peers in one owned browser; no separate-network, physical-device or full app-flow acceptance.',executablePath,executableHash,bundleHash,fixtureTypechecked,observations:observations??null,failure:failure??null,cleanup:{passed:!!audit?.passed&&!cleanupErrors.length,audit:audit??null,errors:cleanupErrors}};
try{if(reportPath?.startsWith('/'))await bounded(writeFile(reportPath,JSON.stringify(report,null,2)+'\n',{mode:0o600}),'report write')}catch(e){report.passed=false;report.reportWriteFailure=String(e)}
console.log(JSON.stringify(report));if(!report.passed)process.exitCode=1;

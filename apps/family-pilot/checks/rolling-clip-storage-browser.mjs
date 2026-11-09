import {OWNED_RESOURCE_INPUTS} from './owned-resource-inputs.mjs';
// Real IndexedDB acceptance in an owned browser; synthetic signed objects only.
// Run from apps/family-pilot with absolute PILOT_BROWSER and fresh PILOT_REPORT,
// plus exact PILOT_VERSION. No programme capture, provider call or public site.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createHash} from 'node:crypto';
import {readFile,writeFile,readdir} from 'node:fs/promises';
import {createControlServer} from '../server.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';
const executablePath=process.env.PILOT_BROWSER,version=process.env.PILOT_VERSION,reportPath=process.env.PILOT_REPORT;
assert(executablePath?.startsWith('/')&&version&&reportPath?.startsWith('/'));
const files=[...(await readdir('src',{recursive:true})).filter(n=>n.endsWith('.ts')).map(n=>'src/'+n),
  'server.mjs','index.html','package-lock.json','checks/rolling-clip-storage-browser.mjs',
  'checks/fixtures/rolling-clip-storage.ts',...OWNED_RESOURCE_INPUTS,'checks/owned-browser-safety.mjs',
  'checks/owned-process-native.c','checks/owned-process-native-state.mjs',executablePath,process.execPath];
const hash=b=>createHash('sha256').update(b).digest('hex');
const hashes=async()=>Object.fromEntries(await Promise.all(files.map(async f=>[f,hash(await readFile(f))])));
const before=await hashes(),bundle=await build({entryPoints:['checks/fixtures/rolling-clip-storage.ts'],bundle:true,platform:'browser',format:'iife',write:false,target:['chrome120','safari17']});
const bundleHash=hash(bundle.outputFiles[0].contents),control=createControlServer({testMode:true,maxPeers:8,iceServers:[]});
const handlers=control.server.listeners('request');control.server.removeAllListeners('request');
control.server.on('request',(req,res)=>{
  if(req.url==='/rolling-fixture.html'||req.url==='/rolling-fixture.js'){
    res.writeHead(200,{'Content-Type':req.url.endsWith('.html')?'text/html':'text/javascript','Cache-Control':'no-store'});
    res.end(req.url.endsWith('.html')?'<!doctype html><title>Generated rolling storage fixture</title><script src="/rolling-fixture.js"></script>':bundle.outputFiles[0].contents);return;
  }
  for(const h of handlers)h.call(control.server,req,res);
});
const checks={},observations={},errors=[];let owned,audit,context,page,failure,stage='setup';
const bounded=async(p,ms=120000)=>{let t;try{return await Promise.race([p,new Promise((_,reject)=>{t=setTimeout(()=>reject(Error('Stage deadline exceeded')),ms)})])}finally{clearTimeout(t)}};
try{
  await bounded(new Promise((resolve,reject)=>{control.server.once('error',reject);control.server.listen(0,'127.0.0.1',resolve)}),20000);
  const base=`http://127.0.0.1:${control.server.address().port}`;
  owned=await launchOwnedBrowser({executablePath,version,label:'rolling-clip-storage'});
  context=await owned.browser.newContext();page=await context.newPage();
  page.on('pageerror',e=>errors.push('pageerror:'+e.name));
  page.on('request',r=>{const u=new URL(r.url());if(['http:','https:'].includes(u.protocol)&&(u.origin!==base||!['/rolling-fixture.html','/rolling-fixture.js'].includes(u.pathname)||u.search))errors.push('unexpected-http')});
  await page.goto(base+'/rolling-fixture.html');await page.waitForFunction(()=>!!window.rollingFixture);
  stage='room-byte-limit-and-rollback';observations.byteRollover=await bounded(page.evaluate(()=>window.rollingFixture.largeRollover()));checks.roomBytesProtectedRollback=true;
  stage='room-card-limit';observations.cardRollover=await bounded(page.evaluate(()=>window.rollingFixture.countRollover()));checks.roomCardLimit=true;
  stage='read-write-generation';observations.readGeneration=await bounded(page.evaluate(()=>window.rollingFixture.callbacksAndRead()));checks.readWriteGeneration=true;
  stage='commit-callback';observations.callback=await bounded(page.evaluate(()=>window.rollingFixture.callbackAfterCommit()));checks.callbackAfterCommit=true;
  stage='postcommit-rebind';observations.rebind=await bounded(page.evaluate(()=>window.rollingFixture.rebindAfterCommit()));checks.postcommitRebindCleanup=true;
  stage='cross-namespace-global-race';observations.global=await bounded(page.evaluate(()=>window.rollingFixture.globalFull()),180000);checks.crossNamespaceGlobalRace=true;
  await bounded(page.evaluate(()=>window.rollingFixture.closeAll()),20000);assert.deepEqual(errors,[]);
}catch(e){const first=String(e?.message||'Synthetic IndexedDB acceptance failed').split(/[\r\n]/,1)[0].replace(/(?:https?|wss?):\/\/[^\s)]+/gi,'[URL]').replace(/\b[A-Za-z0-9_-]{43,}\b/g,'[redacted]').slice(0,200);failure={stage,name:e?.name||'Error',reason:first};process.exitCode=1}
finally{
  if(page&&!page.isClosed())await bounded(page.evaluate(()=>window.rollingFixture?.closeAll()),20000).catch(()=>errors.push('fixture-cleanup'));
  if(context)await bounded(context.close(),20000).catch(()=>errors.push('context-cleanup'));
  if(owned)audit=await owned.close().catch(()=>undefined);
  await bounded(control.close(),20000).catch(()=>errors.push('server-cleanup'));
}
const after=await hashes(),unchanged=JSON.stringify(before)===JSON.stringify(after);
const required=['roomBytesProtectedRollback','roomCardLimit','readWriteGeneration','callbackAfterCommit','postcommitRebindCleanup','crossNamespaceGlobalRace'];
const report={passed:!failure&&required.every(k=>checks[k]===true)&&!errors.length&&!!audit?.passed&&unchanged,
 checks,observations,failure,errors,inputsUnchanged:unchanged,before,after,bundleHash,audit,
 scope:'Real IndexedDB in one owned Chrome profile on one Mac using locally generated signed fixture objects; no programme media or P2P playback.',
 physicalDevices:false,separateNetworks:false,programmePlayback:false};
await writeFile(reportPath,JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'});
console.log(JSON.stringify({passed:report.passed,checks,failure,errors,inputsUnchanged:unchanged,normalCleanup:audit?.passed}));
if(!report.passed)process.exitCode=1;

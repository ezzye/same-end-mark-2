// One fresh local browser server per case. Diagnostic is deliberately never an acceptance pass.
// Blank localhost HTML only; media and scripts are passed by the test-only CDP bridge.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {evaluatePaced,evaluateFreshnessNegative} from './experimental-paced-gates.mjs';
import {mkdir,writeFile,realpath,stat} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
const bounded=async(p,label,ms=10000)=>{let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label+' timeout')),ms);})]);}finally{clearTimeout(timer);}};
const bundle=async entry=>(await build({entryPoints:[entry],bundle:true,write:false,platform:'browser',format:'iife'})).outputFiles[0].text;
const [source,receiver]=await Promise.all([bundle('checks/fixtures/experimental-paced-source.ts'),bundle('checks/fixtures/experimental-paced-receiver.ts')]);
const server=createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end('<!doctype html><title>Local paced diagnostic</title><iframe></iframe>');});
const runId=process.env.PACED_RUN_ID||`${Date.now()}-${randomUUID()}`;
if(!/^[a-zA-Z0-9-]{1,100}$/.test(runId))throw Error('Invalid run identity');
const requestedExecutable=process.env.PACED_EXECUTABLE_PATH;
let executablePath;
if(requestedExecutable){
  if(!isAbsolute(requestedExecutable)||!process.env.PACED_ENGINE_LABEL||!process.env.PACED_ENGINE_VERSION)throw Error('Explicit executable requires absolute path, engine label and exact version');
  executablePath=await realpath(requestedExecutable);const info=await stat(executablePath);if(!info.isFile()||(info.mode&0o111)===0)throw Error('Explicit browser executable is not executable');
}
const requestedEngine=executablePath?{executablePath,label:process.env.PACED_ENGINE_LABEL,expectedVersion:process.env.PACED_ENGINE_VERSION}:{label:'installed branded Chrome',channel:'chrome'};
const mode=process.env.PACED_CASE||'normal';if(!['normal','no-new-audio','wrong-frequency'].includes(mode))throw Error('Unknown diagnostic mode');
let browserServer,browser,context,page,report={},rootPid,exit,inventoryTimer;
const audit={identities:[],snapshots:[],errors:[],phases:[],signals:[]}, known=new Map();
const details=(pids)=>{const rows=execFileSync('ps',['-axo','pid=,ppid=,comm='],{encoding:'utf8'}).trim().split('\n');const all=rows.map(row=>{const m=row.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/);return m?{pid:+m[1],ppid:+m[2],name:m[3].split('/').pop()}:null;}).filter(Boolean);return all.filter(x=>pids.includes(x.pid)).map(x=>{try{return {...x,started:execFileSync('ps',['-p',String(x.pid),'-o','lstart='],{encoding:'utf8'}).trim()};}catch(error){if(!alive(x.pid))return null;throw error;}}).filter(Boolean);};
const alive=pid=>{try{process.kill(pid,0);return true;}catch(e){if(e.code==='ESRCH')return false;throw e;}};
const detailsStrict=pids=>{const rows=details(pids);for(const pid of pids)if(!rows.some(x=>x.pid===pid)&&alive(pid))throw Error(`living process identity unavailable ${pid}`);return rows;};
function inventory(label){
  try{
    const rows=execFileSync('ps',['-axo','pid=,ppid='],{encoding:'utf8'}).trim().split('\n').map(s=>s.trim().split(/\s+/).map(Number));
    const found=new Set([rootPid]);let changed=true;while(changed){changed=false;for(const [pid,ppid] of rows)if(found.has(ppid)&&!found.has(pid)){found.add(pid);changed=true;}}
    const identities=detailsStrict([...found]);if(!identities.some(x=>x.pid===rootPid))throw Error('owned browser identity unavailable');
    for(const item of identities){const old=known.get(item.pid);if(old && (old.started!==item.started||old.name!==item.name))throw Error('process identity changed');known.set(item.pid,item);}
    audit.snapshots.push({label,at:Date.now(),pids:identities.map(x=>x.pid)});
  }catch(e){audit.errors.push(`inventory ${label}: ${e.message}`);throw e;}
}
async function phase(label,fn,ms=10000){try{await bounded(Promise.resolve().then(fn),label,ms);audit.phases.push({label,ok:true});}catch(e){audit.phases.push({label,ok:false,error:e.message});audit.errors.push(`${label}: ${e.message}`);}}
try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  browserServer=await chromium.launchServer({headless:true,...(executablePath?{executablePath}:{channel:'chrome'}),timeout:10000,ignoreDefaultArgs:['--mute-audio'],args:['--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
  rootPid=browserServer.process().pid;if(!rootPid)throw Error('Missing owned browser PID');
  browserServer.process().once('exit',(code,signal)=>{exit={code,signal};});
  inventory('before-connect');
  browser=await bounded(chromium.connect(browserServer.wsEndpoint()),'browser connect');const actualVersion=browser.version();if(executablePath&&actualVersion!==process.env.PACED_ENGINE_VERSION)throw Error(`Browser version mismatch: ${actualVersion}`);report.engine={...requestedEngine,actualVersion};context=await bounded(browser.newContext(),'context create');
  page=await bounded(context.newPage(),'page create');const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await bounded(page.goto(`http://127.0.0.1:${server.address().port}/`),'page navigation');const frame=page.frames().find(f=>f!==page.mainFrame());if(!frame)throw Error('Receiver frame unavailable');
  await bounded(frame.addScriptTag({content:receiver}),'receiver script');await bounded(page.addScriptTag({content:source}),'source script');
  inventory('before-media');
  await mkdir('.local/pilot',{recursive:true});
  await writeFile(`.local/pilot/experimental-paced-ownership-${mode}-${runId}.json`,JSON.stringify({rootPid,engine:report.engine,identities:[...known.values()],snapshots:audit.snapshots},null,2)+'\n',{mode:0o600,flag:'wx'});
  inventoryTimer=setInterval(()=>{try{inventory('during-media');}catch{/* recorded and gate fails */}},2000);
  report={...(await bounded(page.evaluate(mode=>window.runPacedProof(mode),mode),'fixture',45000)),engine:report.engine,errors};
}catch(e){let partial;try{if(page)partial=await bounded(page.evaluate(()=>window.pacedPartial),'partial evidence',1000);}catch{}report={...report,error:String(e),partial,scope:'LOCAL paced diagnostic failed'};}
finally{
  clearInterval(inventoryTimer);
  if(rootPid)try{inventory('before-cleanup');}catch{/* recorded */}
  if(context)await phase('context-close',()=>context.close());
  if(browser)await phase('client-close',()=>browser.close());
  if(browserServer)await phase('server-close',()=>browserServer.close());
  if(rootPid){
    try{
      if(alive(rootPid)){audit.errors.push('owned browser survived normal close');await phase('owned-browser-kill',()=>browserServer.kill(),5000);}
      const candidates=[...known.values()];let remaining=detailsStrict(candidates.filter(x=>alive(x.pid)).map(x=>x.pid));
      if(remaining.length)audit.errors.push('known owned processes survived normal close');
      for(const signal of ['SIGTERM','SIGKILL']){
        for(const item of remaining){const original=known.get(item.pid);if(original?.started && item.started===original.started && item.name===original.name){try{process.kill(item.pid,signal);audit.signals.push({pid:item.pid,signal});}catch(e){audit.errors.push(`signal ${item.pid}: ${e.message}`);}}else audit.errors.push(`identity mismatch ${item.pid}`);}
        if(!remaining.length)break;await new Promise(r=>setTimeout(r,500));remaining=detailsStrict(candidates.filter(x=>alive(x.pid)).map(x=>x.pid));
      }
      audit.remaining=remaining;audit.exit=exit;if(remaining.length||!exit||exit.code!==0||exit.signal!==null)audit.errors.push('owned cleanup not verified or abnormal exit');
    }catch(e){audit.errors.push(`cleanup inventory: ${e.message}`);}
  }else audit.errors.push('owned PID unavailable');
  server.closeAllConnections();if(server.listening)await phase('http-close',()=>new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve())));
  audit.identities=[...known.values()];report={...report,audit,runId,freezeManifestSha256:process.env.PACED_FREEZE_SHA256||null};report.localGates=mode==='normal'?evaluatePaced(report):evaluateFreshnessNegative(report);
  const reportPath=process.env.PACED_REPORT_PATH||`.local/pilot/experimental-paced-diagnostic-${mode}-${runId}.json`;
  if(process.env.PACED_REPORT_PATH&&!isAbsolute(reportPath))throw Error('Report path must be absolute');
  await mkdir('.local/pilot',{recursive:true});await writeFile(reportPath,JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'});
}
// Exploratory result is intentionally failed until all frozen gates are implemented.
process.exitCode=1;
if(audit.errors.length)setTimeout(()=>process.exit(1),3000).unref();

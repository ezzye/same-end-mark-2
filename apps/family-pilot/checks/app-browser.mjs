import {OWNED_RESOURCE_INPUTS} from './owned-resource-inputs.mjs';
import {freshInvitation} from './fresh-invitation-browser.mjs';
// Three-context synthetic playback regression in an owned browser and local test server.
// Run after build with PILOT_BROWSER, PILOT_VERSION and a fresh absolute PILOT_REPORT.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {open,readFile,readdir} from 'node:fs/promises';
import {createControlServer} from '../server.mjs';
import {launchResourceBrowser as launchOwnedBrowser} from './owned-resource-browser.mjs';

const executablePath=process.env.PILOT_BROWSER,version=process.env.PILOT_VERSION,reportPath=process.env.PILOT_REPORT;
assert(executablePath?.startsWith('/')&&version&&reportPath?.startsWith('/'),'Set PILOT_BROWSER, PILOT_VERSION and a fresh absolute PILOT_REPORT');
const reportFile=await open(reportPath,'wx',0o600);
const hash=b=>createHash('sha256').update(b).digest('hex');
const walk=async dir=>(await readdir(dir,{recursive:true,withFileTypes:true})).filter(x=>x.isFile()).map(x=>(x.parentPath||x.path)+'/'+x.name);
const bounded=async(p,label,ms=15000)=>{let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label+' timed out')),ms)})])}finally{clearTimeout(timer)}};
const contexts=[],pages=[],pageErrors=[],cleanupErrors=[],samples=[],failureStates=[];
let files,before,after,control,owned,audit,summary,failure,stage='setup',base;
try{
 files=[...new Set([...await walk('src'),...await walk('dist'),...(await readdir('.')).filter(n=>n.endsWith('.mjs')||n.endsWith('.mts')),'infra/aws-control.mjs','index.html','package-lock.json','checks/app-browser.mjs','checks/fresh-invitation-browser.mjs','checks/owned-resource-browser.mjs','checks/owned-runtime-census.mjs','checks/owned-process-memory.mjs','checks/owned-process-memory.c','checks/owned-memory-admission.mjs','checks/audio-now-memory-diagnostics.mjs',...OWNED_RESOURCE_INPUTS,'checks/owned-browser-safety.mjs','checks/owned-process-native.c','checks/owned-process-native-state.mjs',executablePath,process.execPath])];
 const hashes=async()=>Object.fromEntries(await Promise.all(files.map(async f=>[f,hash(await readFile(f))])));
 before=await hashes();
 control=createControlServer({testMode:true,maxPeers:8,iceServers:[]});
 await bounded(new Promise((resolve,reject)=>{control.server.once('error',reject);control.server.listen(0,'127.0.0.1',resolve)}),'server startup');
 base=`http://127.0.0.1:${control.server.address().port}/`;
 const config=await (await fetch(new URL('/api/config',base))).json();assert.equal(config.testMode,true);
 owned=await launchOwnedBrowser({executablePath,version,label:'app-browser',args:['--disable-background-timer-throttling','--disable-renderer-backgrounding']});
 const browser=owned.browser;
 for(let i=0;i<3;i++)contexts.push(await browser.newContext());
 for(const context of contexts)pages.push(await context.newPage());
 for(const p of pages){p.on('pageerror',e=>pageErrors.push(e.name));await p.goto(base);await p.waitForFunction(()=>!!window.sameEndPilotTest)}
 stage='publish';
 const host=pages[0];
 await host.evaluate(()=>window.sameEndPilotTest.createAndPublish());
 stage='first viewer admission';
 const firstInvitation=await freshInvitation(host,{legacyCast:true});
 await pages[1].evaluate(url=>window.sameEndPilotTest.join(url,{forwarding:true}),firstInvitation);
 await pages[1].waitForFunction(()=>window.sameEndPilotTest.snapshot().presentedFrames>20,null,{timeout:40000});
 stage='second viewer admission';
 const secondInvitation=await freshInvitation(host,{legacyCast:true});
 assert(firstInvitation!==secondInvitation,'The host must hand each viewer a distinct invitation');
 await pages[2].evaluate(url=>window.sameEndPilotTest.join(url,{forwarding:true}),secondInvitation);
 await pages[2].waitForFunction(()=>window.sameEndPilotTest.snapshot().presentedFrames>20,null,{timeout:40000});
 stage='playback';
 for(let n=0;n<12;n++){samples.push(await Promise.all(pages.map(p=>p.evaluate(()=>window.sameEndPilotTest.snapshot()))));await new Promise(r=>setTimeout(r,2000))}
 for(const index of [1,2]){const first=samples[0][index],last=samples.at(-1)[index];assert(last.presentedFrames>first.presentedFrames+30,'frames must keep advancing');assert(last.audioSignalPeak>.01,'decoded audio signal');assert(last.receivedObjects>first.receivedObjects+4,'continuous objects');assert.equal(last.errors.length,0,'viewer error');}
 stage='pause';
 await pages[1].evaluate(()=>window.sameEndPilotTest.pause());const beforePause=await pages[1].evaluate(()=>window.sameEndPilotTest.snapshot().playhead);await new Promise(r=>setTimeout(r,3000));const afterPause=await pages[1].evaluate(()=>window.sameEndPilotTest.snapshot().playhead);assert(afterPause-beforePause<.2,'deliberate pause must persist');await pages[1].evaluate(()=>window.sameEndPilotTest.play());
 stage='stop';
 await pages[0].evaluate(()=>window.sameEndPilotTest.stopPublisher());await new Promise(r=>setTimeout(r,3000));
 summary={scope:'three isolated Chromium contexts on one Mac',browser:browser.version(),viewers:samples.at(-1).slice(1).map(s=>({frames:s.presentedFrames,receivedObjects:s.receivedObjects,audioSignalPeak:s.audioSignalPeak,audioToneDb:s.audioToneDb,routes:s.routes,peerStats:s.peerStats,errorCount:s.errors.length})),pausePreserved:true,sourceStopRequestedReturned:true,pageErrors};
 assert.deepEqual(pageErrors,[]);
 stage='leave';for(const p of pages)await p.evaluate(()=>window.sameEndPilotTest.leave());
 stage='complete';
}catch(e){
 failure={stage,name:String(e?.name||'Error'),reason:String(e?.message||'failed').split(/[\r\n]/,1)[0].replace(/(?:https?|wss?):\/\/[^\s)]+/gi,'[URL]').replace(/\b[A-Za-z0-9_-]{43,}\b/g,'[redacted]').slice(0,240)};
 for(const p of pages)if(!p.isClosed())try{failureStates.push(await bounded(p.evaluate(()=>{const s=window.sameEndPilotTest?.snapshot();return s?{presentedFrames:s.presentedFrames,receivedObjects:s.receivedObjects,audioSignalPeak:s.audioSignalPeak,playhead:s.playhead,errorCount:s.errors?.length}:null}),'failure snapshot',3000))}catch{failureStates.push(null)}
}finally{
 for(const p of pages)if(!p.isClosed())await bounded(p.evaluate(()=>window.sameEndPilotTest?.leave()),'room cleanup',10000).catch(()=>cleanupErrors.push('room-cleanup'));
 for(const c of contexts)await bounded(c.close(),'context cleanup',10000).catch(()=>cleanupErrors.push('context-cleanup'));
 if(owned)await bounded(owned.close(),'owned browser cleanup',85000).then(x=>{audit=x;if(!x?.passed)cleanupErrors.push('owned-audit')}).catch(()=>cleanupErrors.push('owned-cleanup'));else cleanupErrors.push('owned-not-started');
 if(control)await bounded(control.close(),'server cleanup',10000).catch(()=>cleanupErrors.push('server-cleanup'));
 try{if(files)after=Object.fromEntries(await Promise.all(files.map(async f=>[f,hash(await readFile(f))])))}catch{cleanupErrors.push('input-hashes')}
 const inputsUnchanged=!!before&&!!after&&JSON.stringify(before)===JSON.stringify(after);
 const report={passed:!failure&&stage==='complete'&&cleanupErrors.length===0&&!!audit?.passed&&inputsUnchanged,summary:summary??null,failure:failure??null,failureStates,pageErrors,cleanupErrors,inputsUnchanged,before:before??null,after:after??null,audit:audit??null,scope:'Synthetic test-mode source and three isolated browser contexts on one Mac; no physical-device, separate-network or physical-audibility claim.'};
 try{await reportFile.writeFile(JSON.stringify(report,null,2)+'\n')}finally{await reportFile.close()}
 console.log(JSON.stringify({passed:report.passed,failure,cleanupErrors,inputsUnchanged,normalCleanup:audit?.passed??false}));
 if(!report.passed)process.exitCode=1;
}

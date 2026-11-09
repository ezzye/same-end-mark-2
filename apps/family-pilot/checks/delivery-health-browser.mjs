import {OWNED_RESOURCE_INPUTS} from './owned-resource-inputs.mjs';
// Targeted generated-media UI integration; one Mac, not physical Android/network acceptance.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {createControlServer} from '../server.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';

const executablePath=process.env.PILOT_BROWSER,version=process.env.PILOT_VERSION;
assert(executablePath?.startsWith('/')&&version,'Explicit browser and version required');
const reportPath=process.env.PILOT_REPORT;
assert(reportPath?.startsWith('/'),'Explicit private report path required');
const inputs=['src/app.ts','src/independent-viewer.ts','src/delivery-health.ts','dist/app.js','index.html',
 'checks/delivery-health-browser.mjs',...OWNED_RESOURCE_INPUTS,'checks/owned-browser-safety.mjs',
 'checks/owned-process-native.c','checks/owned-process-native-state.mjs',executablePath,process.execPath];
const hashes=async()=>Object.fromEntries(await Promise.all(inputs.map(async name=>
 [name,createHash('sha256').update(await readFile(name)).digest('hex')])));
const before=await hashes(),control=createControlServer({testMode:true,maxPeers:8,iceServers:[]});
const cases=[],observations=[],contexts=[],pages=[],errors=[];let owned,audit,stage='setup',failure;
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const bounded=async(promise,ms=15000)=>{let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Deadline exceeded')),ms)})])}finally{clearTimeout(timer)}};
const rate=(text,label)=>Number(text.match(new RegExp(label+': ([0-9.]+) Mbps'))?.[1]);
try{
 await bounded(new Promise((resolve,reject)=>{control.server.once('error',reject);control.server.listen(0,'127.0.0.1',resolve)}));
 owned=await launchOwnedBrowser({executablePath,version,label:'delivery-health',args:['--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
 for(const options of [{},{viewport:{width:393,height:852},isMobile:true,hasTouch:true,userAgent:'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Mobile Safari/537.36'}]){
  const context=await owned.browser.newContext(options);contexts.push(context);
  await context.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.copiedDeliveryReport={value,visible:document.querySelector('#delivery-report').textContent}}}}));
  const page=await context.newPage();pages.push(page);page.on('pageerror',e=>errors.push(e.name));
  await page.goto(`http://127.0.0.1:${control.server.address().port}/`);
  await page.waitForFunction(()=>!!window.sameEndPilotTest);
 }
 const [host,viewer]=pages;
 for(const independentAudio of [false,true]){
  stage=independentAudio?'independent-audio':'ordinary';
  const {inviteUrl}=await host.evaluate(options=>window.sameEndPilotTest.createAndPublish(options),{independentAudio});
  await viewer.fill('#invite-input',inviteUrl);await viewer.click('#join');await viewer.click('#play');
  await viewer.waitForFunction(()=>window.sameEndPilotTest.snapshot().presentedFrames>20,null,{timeout:45000});
  const details=viewer.locator('details').filter({has:viewer.locator('#delivery-report')});
  if(!await details.evaluate(element=>element.open))await details.locator('summary').click();
  await viewer.waitForFunction(()=>/Received data rate: [0-9.]+ Mbps/.test(document.querySelector('#delivery-report').textContent)&&/Cast payload rate: [0-9.]+ Mbps/.test(document.querySelector('#delivery-report').textContent)&&/Sample window: (?:[89]|1[0-9])\./.test(document.querySelector('#delivery-report').textContent),null,{timeout:25000});
  const first=await viewer.evaluate(()=>({report:document.querySelector('#delivery-report').textContent,frames:window.sameEndPilotTest.snapshot().presentedFrames}));
  observations.push({profile:stage,...first});
  assert(rate(first.report,'Received data rate')>0,'actual peer data measured');
  assert(rate(first.report,'Cast payload rate')>0,'verified cast payload measured');
  assert.match(first.report,/Status: (Measuring|Measurements available|Buffer rebuilding|Low and shrinking buffer)/,'neutral observation label');
  assert(await viewer.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'phone layout fits');
  await viewer.click('#copy-delivery');const copied=await viewer.evaluate(()=>window.copiedDeliveryReport);assert.equal(copied.value,copied.visible);
  assert(!first.report.includes(inviteUrl),'copy does not include invitation');
  assert(!/https?:|#join=|peerId|sourceKey|roomId|10\.0\./.test(first.report),'fixed report privacy');
  await viewer.click('#pause');await viewer.waitForFunction(()=>document.querySelector('#delivery-report').textContent.includes('Status: Paused'));
  const paused=await viewer.evaluate(()=>window.sameEndPilotTest.snapshot().playhead);await wait(1200);
  assert(Math.abs(await viewer.evaluate(()=>window.sameEndPilotTest.snapshot().playhead)-paused)<.2,'measurement preserves Pause');
  await viewer.click('#play');await viewer.waitForFunction(()=>!document.querySelector('#delivery-report').textContent.includes('Status: Paused'));
  await wait(1500);assert(await viewer.evaluate(()=>window.sameEndPilotTest.snapshot().presentedFrames)>first.frames,'measurement preserves playback');
  await host.click('#stop');await viewer.waitForFunction(()=>document.querySelector('#delivery-report').textContent.includes('Cast payload rate: Unavailable'),null,{timeout:16000});
  await viewer.click('#leave');assert.match(await viewer.locator('#delivery-report').textContent(),/Received data rate: Unavailable/);
  await host.click('#leave');
  cases.push({profile:stage,positivePeerRate:true,verifiedDemand:true,copyFixedFields:true,pausePreserved:true,playbackContinued:true,sourceStopDemandUnavailable:true,leaveResets:true,phoneLayoutFits:true,report:first.report});
 }
 assert.deepEqual(errors,[]);
}catch(error){const safe=['actual peer data measured','verified cast payload measured','phone layout fits','copy does not include invitation','fixed report privacy','measurement preserves Pause','measurement preserves playback'];failure={stage,name:error.name,reason:safe.includes(error.message)?error.message:'Targeted integration assertion or operation failed; private input omitted'};process.exitCode=1}
finally{
 for(const page of pages)if(!page.isClosed())await bounded(page.evaluate(()=>window.sameEndPilotTest?.leave())).catch(()=>errors.push('room-cleanup'));
 for(const context of contexts)await bounded(context.close()).catch(()=>errors.push('context-cleanup'));
 if(owned)audit=await owned.close().catch(()=>undefined);
 await bounded(new Promise(resolve=>control.server.close(resolve))).catch(()=>errors.push('server-cleanup'));
}
const after=await hashes(),unchanged=JSON.stringify(before)===JSON.stringify(after);
const report={passed:!failure&&cases.length===2&&errors.length===0&&audit?.passed&&unchanged,scope:'generated local cast, two Chrome contexts on one Mac; phone viewport/user agent only',cases,observations,errors,failure,audit,inputsUnchanged:unchanged,before,after};
await writeFile(reportPath,JSON.stringify(report,null,2)+'\n',{mode:0o600});
console.log(JSON.stringify({passed:report.passed,cases:cases.length,failure,errors,inputsUnchanged:unchanged,normalCleanup:audit?.passed}));
if(!report.passed)process.exitCode=1;

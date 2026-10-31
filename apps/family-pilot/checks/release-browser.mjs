// Production-control smoke with real capture of a named generated tab only.
// Credentials are read from private local files; never printed or embedded here.
import {chromium} from 'playwright';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const hash=b=>createHash('sha256').update(b).digest('hex');
const outputs=JSON.parse(await readFile(process.env.PILOT_DEPLOYMENT_FILE||'.local/pilot/deployment.json','utf8'));
const base=outputs.find(x=>x.OutputKey==='FrontendUrl').OutputValue;
assert.equal(new URL(base).protocol,'https:');
const secret=(await readFile(process.env.PILOT_SECRET_FILE||'.local/pilot/host-secret.txt','utf8')).trim();
const fetchBytes=async path=>{const response=await fetch(new URL(path,base),{signal:AbortSignal.timeout(15000)});assert(response.ok);return Buffer.from(await response.arrayBuffer())};
const health=JSON.parse(await fetchBytes('/health')),config=JSON.parse(await fetchBytes('/api/config'));
assert.equal(health.mediaServer,false);assert.equal(config.testMode,false);assert.equal(config.socketAuth,'ticket');
const assetHashes={};for(const [path,file] of [['/','index.html'],['/app.js','dist/app.js']]){assetHashes[path]=hash(await fetchBytes(path));assert.equal(assetHashes[path],hash(await readFile(file)),'Deployed asset differs from merged source build')}
const title='Same End Release Capture Fixture 2c01';
const server=await chromium.launchServer({channel:'chrome',headless:true,ignoreDefaultArgs:['--mute-audio'],args:[`--auto-select-tab-capture-source-by-title=${title}`,'--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
let browser,host,viewer,fixture;const contexts=[];let stage='setup',result,cleanupFailed=false,unexpectedHttpRequests=0;
const bounded=(p,label,ms=15000)=>{let timer;return Promise.race([p,new Promise((_,reject)=>timer=setTimeout(()=>reject(Error(label+' timed out')),ms))]).finally(()=>clearTimeout(timer))};
try{
 browser=await chromium.connect(server.wsEndpoint());
 for(let i=0;i<2;i++)contexts.push(await browser.newContext());
 fixture=await contexts[0].newPage();await fixture.setContent(`<!doctype html><title>${title}</title><canvas width="640" height="360"></canvas><script>const c=document.querySelector('canvas').getContext('2d');let n=0;window.draw=setInterval(()=>{c.fillStyle='#12372c';c.fillRect(0,0,640,360);c.fillStyle='#ffc139';c.fillRect((n++*7)%580,100,60,60)},50);window.audio=new AudioContext();window.osc=audio.createOscillator();const gain=audio.createGain();osc.frequency.value=440;gain.gain.value=.1;osc.connect(gain).connect(audio.destination);osc.start();audio.resume();</script>`);
 host=await contexts[0].newPage();viewer=await contexts[1].newPage();for(const p of [host,viewer])p.on('request',r=>{try{const u=new URL(r.url());if(['http:','https:'].includes(u.protocol)&&(u.origin!==new URL(base).origin||u.search||!['/','/app.js','/api/config','/api/rooms','/api/socket-ticket'].includes(u.pathname)))unexpectedHttpRequests++}catch{unexpectedHttpRequests++}});const hostUrl=new URL(base);hostUrl.hash=new URLSearchParams({host:secret}).toString();
 await host.goto(hostUrl.href);await host.bringToFront();stage='capture';await host.click('#start');await host.waitForFunction(()=>Boolean(document.querySelector('#invite-output').value),null,{timeout:30000});
 const capture=await host.evaluate(()=>{window.releaseTracks=document.querySelector('#preview').srcObject.getTracks();return releaseTracks.map(t=>({kind:t.kind,state:t.readyState}))});assert.equal(capture.length,2);assert(capture.every(x=>x.state==='live'));
 const invitation=await host.locator('#invite-output').inputValue();stage='join';await viewer.goto(base);await viewer.fill('#invite-input',invitation);await viewer.click('#join');await viewer.waitForSelector('#viewer-panel:not(.hidden)',{timeout:30000});await viewer.click('#play');
 await viewer.evaluate(async()=>{window.probeAudio=new AudioContext();window.probe=probeAudio.createAnalyser();probeAudio.createMediaElementSource(document.querySelector('#player')).connect(probe);probe.connect(probeAudio.destination);await probeAudio.resume()});
 const sample=()=>viewer.evaluate(()=>{const d=JSON.parse(document.querySelector('#diagnostics').textContent),v=document.querySelector('#player'),a=new Float32Array(probe.fftSize),f=new Float32Array(probe.frequencyBinCount);probe.getFloatTimeDomainData(a);probe.getFloatFrequencyData(f);return {frames:v.getVideoPlaybackQuality().totalVideoFrames,time:v.currentTime,objects:d.receivedObjects,signal:Math.max(...a.map(Math.abs)),tone:f[Math.round(440*probe.fftSize/probeAudio.sampleRate)],errors:d.errors,routes:d.routes}});
 stage='playback';await viewer.waitForFunction(()=>document.querySelector('#player').getVideoPlaybackQuality().totalVideoFrames>20,null,{timeout:45000});const first=await sample();await new Promise(r=>setTimeout(r,8000));const last=await sample();assert(last.frames>first.frames+20);assert(last.time>first.time+3);assert(last.objects>first.objects);assert(last.signal>.001&&last.tone>-60);assert.deepEqual(last.errors,[]);
 stage='stop';await host.click('#stop');assert(await host.evaluate(()=>releaseTracks.every(t=>t.readyState==='ended')));await viewer.click('#leave');await host.click('#leave');
 stage='startup deadline';await host.route('**/api/rooms',()=>{});await host.bringToFront();await host.click('#start');await host.waitForFunction(()=>!!document.querySelector('#preview').srcObject);await host.evaluate(()=>window.timeoutTracks=document.querySelector('#preview').srcObject.getTracks());const timeoutStart=Date.now();await host.waitForFunction(()=>!document.querySelector('#start').disabled,null,{timeout:25000});const timeoutObservedMs=Date.now()-timeoutStart;assert(timeoutObservedMs>=14000);assert(await host.evaluate(()=>timeoutTracks.every(t=>t.readyState==='ended')));assert.match(await host.locator('#message').textContent(),/timed out/i);assert.equal(await host.locator('#room-status').textContent(),'No room joined');await host.unroute('**/api/rooms');
 assert.equal(unexpectedHttpRequests,0);result={scope:'fresh deployed control and matching assets; actual getDisplayMedia generated tab; two Chrome contexts on one Mac',assetHashes,capture,first,last,unexpectedHttpRequests,captureStopped:true,startupTimeoutVerified:true,timeoutObservedMs,physicalAudibility:false,separateNetworks:false};
}catch{console.error('Release browser check failed at '+stage+'; private capabilities and addresses omitted.');process.exitCode=1}
finally{
 if(fixture)await bounded(fixture.evaluate(async()=>{clearInterval(window.draw);window.osc?.stop();await window.audio?.close()}),'fixture cleanup',5000).catch(()=>{cleanupFailed=true});
 if(viewer)await bounded(viewer.evaluate(()=>window.probeAudio?.close()),'probe cleanup',5000).catch(()=>{});
 for(const c of contexts)await bounded(c.close(),'context cleanup',10000).catch(()=>{cleanupFailed=true});
 if(browser)await bounded(browser.close(),'browser cleanup',10000).catch(()=>{cleanupFailed=true});
 await bounded(server.close(),'browser server cleanup',10000).catch(async()=>{cleanupFailed=true;await server.kill()});
}
if(cleanupFailed){console.error('Browser cleanup did not complete normally');process.exitCode=1}
if(result){result.cleanupPassed=!cleanupFailed;await writeFile(process.env.PILOT_RELEASE_REPORT||'.local/pilot/release-browser-result.json',JSON.stringify(result,null,2)+'\n',{mode:0o600});console.log(JSON.stringify(result))}

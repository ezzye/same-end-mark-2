// Controlled Chrome tab-capture check. No personal content is opened or selected.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const title='Same End Capture Fixture 8b74e6';
const browser=await chromium.launch({channel:'chrome',headless:true,ignoreDefaultArgs:['--mute-audio'],args:[`--auto-select-tab-capture-source-by-title=${title}`,'--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']});
const contexts=[];
let fixture;
const bounded=(promise,label)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error(label+' timed out')),10000);promise.then(value=>{clearTimeout(timer);resolve(value)},error=>{clearTimeout(timer);reject(error)})});
let stage='setup';
try {
 const hostContext=await browser.newContext(),viewerContext=await browser.newContext();
 contexts.push(hostContext,viewerContext);
 fixture=await hostContext.newPage();
 await fixture.setContent(`<!doctype html><title>${title}</title><canvas width="640" height="360"></canvas><script>
 const c=document.querySelector('canvas').getContext('2d');let n=0;window.fixtureTimer=setInterval(()=>{c.fillStyle='#12372c';c.fillRect(0,0,640,360);c.fillStyle='#ffc139';c.fillRect((n*7)%580,100,60,60);c.fillStyle='white';c.font='32px sans-serif';c.fillText('Synthetic fixture '+n,20,290);n++},50);
 const audio=new AudioContext();const osc=audio.createOscillator(),gain=audio.createGain();osc.frequency.value=440;gain.gain.value=.2;osc.connect(gain).connect(audio.destination);osc.start();audio.resume();
 </script>`);
 assert.equal(await fixture.title(),title);
 const host=await hostContext.newPage(),viewer=await viewerContext.newPage(),pageErrors=[];
 for(const p of [host,viewer]){p.on('pageerror',e=>pageErrors.push(e.message));await p.goto('http://127.0.0.1:4180/');await p.waitForFunction(()=>!!window.sameEndPilotTest);}
 stage='capture'; await host.locator('#start').click();
 await host.waitForFunction(()=>document.querySelector('#preview').srcObject instanceof MediaStream,null,{timeout:20000});
 const capture=await host.evaluate(()=>{const s=document.querySelector('#preview').srcObject;return {video:s.getVideoTracks().length,audio:s.getAudioTracks().length,surface:s.getVideoTracks()[0]?.getSettings().displaySurface,videoState:s.getVideoTracks()[0]?.readyState,audioState:s.getAudioTracks()[0]?.readyState};});
 await host.evaluate(()=>{window.captureAudio=new AudioContext();window.captureAnalyser=window.captureAudio.createAnalyser();window.captureAudio.createMediaStreamSource(document.querySelector('#preview').srcObject).connect(window.captureAnalyser);});
 assert.deepEqual(capture,{video:1,audio:1,surface:'browser',videoState:'live',audioState:'live'});
 await host.waitForFunction(()=>window.sameEndPilotTest.snapshot().publisherState==='encoding',null,{timeout:20000});
 const invitation=await host.locator('#invite-output').inputValue(); assert.ok(invitation);
 stage='viewer'; await viewer.evaluate(url=>window.sameEndPilotTest.join(url,{forwarding:true}),invitation);
 await viewer.waitForFunction(()=>window.sameEndPilotTest.snapshot().presentedFrames>20,null,{timeout:45000});
 const first=await viewer.evaluate(()=>window.sameEndPilotTest.snapshot());
 await new Promise(r=>setTimeout(r,16000));
 const last=await viewer.evaluate(()=>window.sameEndPilotTest.snapshot());
 const capturedRms=await host.evaluate(()=>{const x=new Float32Array(window.captureAnalyser.fftSize);window.captureAnalyser.getFloatTimeDomainData(x);return Math.sqrt(x.reduce((a,v)=>a+v*v,0)/x.length);});
 assert.ok(capturedRms>.001,'captured tab must contain audio before encoding');
 assert.ok(last.presentedFrames>first.presentedFrames+30,'decoded video frames advance');
 assert.ok(last.receivedObjects>first.receivedObjects+3,'peer objects continue');
 assert.ok(last.audioSignalPeak>.01,'decoded audio signal');assert.ok(last.audioToneDb > -60,'decoded 440 Hz tone');
 assert.deepEqual(last.errors,[]);assert.deepEqual(pageErrors,[]);
 stage='stop';await host.evaluate(()=>window.sameEndPilotTest.stopPublisher());
 const summary={scope:'Controlled synthetic tab captured by real getDisplayMedia; host and viewer use isolated browser contexts on one Mac',browser:await browser.version(),capture,capturedRms,viewer:{framesFirst:first.presentedFrames,framesLast:last.presentedFrames,playheadFirst:first.playhead,playheadLast:last.playhead,objectsFirst:first.receivedObjects,objectsLast:last.receivedObjects,audioSignalPeak:last.audioSignalPeak,audioToneDb:last.audioToneDb,routes:last.routes},pageErrors};
 console.log(JSON.stringify(summary,null,2));
 await viewer.evaluate(()=>window.sameEndPilotTest.leave());await host.evaluate(()=>window.sameEndPilotTest.leave());
} catch(e){console.error(`Capture check failed at ${stage}: ${e.message}`);throw e;} finally {
 try{
  if(fixture&&!fixture.isClosed()){
   let timer;try{await Promise.race([fixture.evaluate(async()=>{clearInterval(window.fixtureTimer);osc.stop();await audio.close()}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Fixture cleanup timed out')),5000)})])}finally{clearTimeout(timer)}
  }
 }finally{try{await bounded(Promise.all(contexts.map(context=>context.close())),'Context cleanup')}finally{await bounded(browser.close(),'Browser cleanup')}}
}

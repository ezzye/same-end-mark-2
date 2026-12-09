// Guests' sources on the host's desk, through the ordinary controls (ADR-137): a host on a desktop, a guest on a
// phone-sized browser and a second guest on a desktop, on local loopback. Chrome's own pretend cameras supply the
// footage, so nothing real is recorded and no provider is used. This checks both pages' controls and that a real
// picture travels from the guest to the host over a real peer link. With DESK_VIEWER_MEDIA=1, a separate viewer
// must also decode the guest's distinctive picture and sound through the room's live stream.
// Run after npm run build. Set DESK_GUEST_REPORT to a fresh private absolute path.
// DESK_GUEST_SHOTS, an existing absolute folder, also keeps screenshots of each stage.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';
import {freshInvitation} from './fresh-invitation-browser.mjs';

const reportPath=process.env.DESK_GUEST_REPORT,shots=process.env.DESK_GUEST_SHOTS;
const qualifyViewer=process.env.DESK_VIEWER_MEDIA==='1';
assert(reportPath?.startsWith('/'),'Set DESK_GUEST_REPORT to an absolute private path');
assert(!shots||shots.startsWith('/'),'DESK_GUEST_SHOTS must be an absolute folder');
const report={checks:{},passed:false};
const server=createControlServer({testMode:true,maxPeers:8,iceServers:[]});
let browser,stage='start',pages=[];
const timeout=Number(process.env.DESK_GUEST_TIMEOUT)||30000,errors=[];
const at=name=>{stage=name;console.error(name)};
const bounded=(promise,ms=10000)=>Promise.race([promise,new Promise((_,reject)=>setTimeout(()=>reject(Error('cleanup timeout')),ms))]);
const shot=async(page,name)=>{if(shots)await page.screenshot({path:`${shots}/${name}.png`})};
const text=(page,id)=>page.locator(id).textContent();
try{
 await new Promise((resolve,reject)=>server.server.once('error',reject).listen(0,'127.0.0.1',resolve));
 const origin=`http://127.0.0.1:${server.server.address().port}`;
 const launch=process.env.PILOT_BROWSER?{executablePath:process.env.PILOT_BROWSER}:{channel:'chrome'};
 browser=await chromium.launch({...launch,args:['--use-mock-keychain','--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns','--use-fake-device-for-media-stream=device-count=2','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required']});
 const newPage=async(options={},phoneBrowser=false)=>{
  const context=await browser.newContext({serviceWorkers:'block',locale:'en-GB',...options});
  await context.grantPermissions(['camera','microphone'],{origin});
  await context.addInitScript(({phoneBrowser,qualifyViewer})=>{
   if(phoneBrowser&&navigator.mediaDevices)delete MediaDevices.prototype.getDisplayMedia;
   window.__cameraStreams=[];
   const open=navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices);
   if(open)navigator.mediaDevices.getUserMedia=async constraints=>{
    if(!constraints.video)return open(constraints);
    let stream;
    if(phoneBrowser&&qualifyViewer){
     const canvas=document.createElement('canvas');
     canvas.width=640;canvas.height=360;
     const paint=canvas.getContext('2d');
     let offset=0;
     const draw=()=>{
      paint.fillStyle='#df1919';paint.fillRect(0,0,640,360);
      paint.fillStyle='#ffffff';paint.fillRect(offset,120,80,80);
      offset=(offset+12)%560;
     };
     draw();
     const picture=canvas.captureStream(15);
     const audio=new AudioContext({sampleRate:48000});
     const tone=audio.createOscillator(), volume=audio.createGain(), sound=audio.createMediaStreamDestination();
     tone.frequency.value=733;volume.gain.value=0.2;
     tone.connect(volume).connect(sound);tone.start();
     await audio.resume();
     const track=picture.getVideoTracks()[0];
     stream=new MediaStream([track,...sound.stream.getAudioTracks()]);
     const repaint=setInterval(()=>{
      if(track.readyState==='live'){draw();return}
      clearInterval(repaint);tone.stop();void audio.close();
     },66);
    }else stream=await open(constraints);
    window.__cameraStreams.push(stream);
    return stream;
   };
  },{phoneBrowser,qualifyViewer});
  const page=await context.newPage();page.setDefaultTimeout(timeout);pages.push(page);
  page.on('pageerror',error=>errors.push(String(error.message).split('\n')[0]));
  return page;
 };
 const desktop={viewport:{width:1280,height:800}},phone={viewport:{width:393,height:852},isMobile:true,hasTouch:true};
 const ready=page=>page.waitForFunction(()=>document.body.dataset.view==='room'&&!document.querySelector('#chat-send').disabled,null,{timeout});
 const say=async(page,nickname,words)=>{if(await page.locator('#chat-name').isVisible())await page.locator('#chat-name').fill(nickname);await page.locator('#chat-text').fill(words);await page.locator('#chat-text').press('Enter')};
 const join=async(page,link)=>{await page.goto(link);await ready(page)};
 const tiles=page=>page.locator('#host-desk .desk-tile').evaluateAll(buttons=>buttons.map(button=>`${button.querySelector('strong').textContent}/${button.querySelector('.desk-state').textContent}`));
 const tile=(page,label)=>page.locator('#host-desk .desk-tile').filter({hasText:label});
 const tileState=(page,label,state)=>page.waitForFunction(([label,state])=>[...document.querySelectorAll('#host-desk .desk-tile')].some(button=>button.textContent.includes(label)&&button.dataset.deskState===state),[label,state],{timeout});
 const guestPhase=(page,phase)=>page.waitForFunction(phase=>{const box=document.querySelector('#guest-offer');return box&&!box.classList.contains('hidden')&&box.dataset.desk===phase},phase,{timeout});
 const barSays=(page,words)=>page.waitForFunction(words=>document.querySelector('#capture-bar-label')?.textContent===words&&!document.querySelector('#story-capture-bar').classList.contains('hidden'),words,{timeout});
 const cameraTracks=page=>page.evaluate(()=>window.__cameraStreams.flatMap(stream=>stream.getVideoTracks()).filter(track=>track.readyState==='live').map(track=>track.enabled));
 // A picture is really arriving: the element has a size and its clock moves.
 const pictureMoves=page=>page.waitForFunction(()=>{const v=document.querySelector('#desk-next-video');if(!v?.srcObject||!v.videoWidth)return false;window.__deskClock??=v.currentTime;return v.currentTime>window.__deskClock+0.3},null,{timeout});
 const fits=page=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);

 at('a host with nothing shared has no desk, and a guest is offered a way to ask');
 const host=await newPage(desktop);await host.goto(origin);
 await host.locator('#entry-room-name').fill('Desk check');
 await host.locator('#start-chat').click();
 await host.waitForFunction(()=>document.querySelector('#invite-output')?.value);await ready(host);
 await say(host,'Errol','Room is open');
 assert(await host.locator('#story-capture-bar').isHidden(),'No bar while nothing is shared and nobody asks');
 assert(await host.locator('#guest-offer').isHidden(),'The host is not offered a way to ask themselves');
 const ama=await newPage(phone,true);await join(ama,await freshInvitation(host));await say(ama,'Ama','I am at the gate');
 const viewer=qualifyViewer?await newPage(desktop):undefined;
 if(viewer)await join(viewer,await freshInvitation(host));
 await host.locator('#chat-log .chat-text',{hasText:'I am at the gate'}).waitFor();
 await ama.locator('#guest-open').waitFor({state:'visible'});
 assert(await ama.locator('#guest-offer-form').isHidden(),'One button until the guest opens it');
 assert(await ama.locator('#host-desk').isHidden()&&await ama.locator('#moments-start').isHidden(),'A guest has no host controls');
 await shot(ama,'1-guest-offered');
 report.checks.offered=true;

 at('the guest reads what asking means, then asks once');
 await ama.locator('#guest-open').click();
 assert.match(await text(ama,'#guest-offer-terms'),/can put it on air until you undo your request/);
 assert.match(await text(ama,'#guest-offer-terms'),/can be transcribed and can appear in the room’s posts/);
 assert.deepEqual(await ama.locator('#guest-source-choice option').evaluateAll(options=>options.map(option=>option.value)),['camera','file'],'A phone offers a camera or a file, never a tab');
 assert(await fits(ama));
 await shot(ama,'2-guest-terms');
 await ama.locator('#guest-ask').click();
 await guestPhase(ama,'desk');
 assert.equal(await text(ama,'#guest-offer-title'),'Waiting for the host');
 assert.deepEqual(await cameraTracks(ama),[false],'The camera is open and nothing is being sent');
 await ama.waitForFunction(()=>{const v=document.querySelector('#guest-self');return v.srcObject&&v.muted},null,{timeout});
 report.checks.asks=true;

 at('the host sees who is asking, with no picture until they accept');
 await barSays(host,'Nothing on air');
 assert.deepEqual(await tiles(host),['Ama · Camera/Asking']);
 assert(await host.locator('#moments-stop-global').isHidden(),'Nothing to stop');
 assert(await host.locator('#moments-start').isVisible(),'The host can still start a share of their own');
 await tile(host,'Ama').click();
 await host.locator('#desk-next').waitFor({state:'visible'});
 assert.equal(await text(host,'#desk-next-title'),'Ama wants to share a camera');
 assert(await host.locator('.desk-next-picture').isHidden());
 assert(await host.locator('#desk-accept').isVisible()&&await host.locator('#desk-decline').isVisible()&&await host.locator('#desk-air').isHidden());
 assert.equal(await host.evaluate(()=>document.querySelector('#desk-next-video').srcObject),null);
 await shot(host,'3-host-asked');
 report.checks.hostAsked=true;

 at('accepting brings the guest’s picture to the host alone');
 await host.locator('#desk-accept').click();
 await pictureMoves(host);
 await tileState(host,'Ama','next');
 assert.equal(await text(host,'#desk-next-title'),'Next: Ama’s camera');
 assert.equal(await text(host,'#desk-next-note'),'Live to you only. Nobody else sees it yet.');
 assert.equal(await host.evaluate(()=>document.querySelector('#desk-next-video').muted),false,'The host hears a guest’s camera as it happens');
 await ama.waitForFunction(()=>document.querySelector('#guest-offer-title').textContent==='The host is looking at your camera',null,{timeout});
 assert.deepEqual(await cameraTracks(ama),[true]);
 assert.equal(await text(host,'#capture-bar-label'),'Nothing on air');
 if(viewer)assert(await viewer.locator('#room-live-player').isHidden(),'The preview does not start the room stream');
 await shot(host,'4-host-next');await shot(ama,'4-guest-on-desk');
 report.checks.preview=true;

 at('both are talking; the host puts the guest on air');
 await host.locator('#voice-talk').click();await ama.locator('#voice-talk').click();
 for(const page of [host,ama])await page.waitForFunction(()=>document.querySelector('#voice-talk').dataset.voice==='live',null,{timeout});
 await host.waitForFunction(()=>document.querySelector('#desk-next-video').muted===true,null,{timeout}).catch(()=>{throw Error('A guest heard in Talk should not also be heard in the Next panel')});
 const onAirAt=performance.now();
 await host.locator('#desk-air').click();
 await barSays(host,'On air: Ama’s camera');
 await tileState(host,'Ama','on-air');
 await host.waitForFunction(()=>document.querySelector('#desk-next-video').muted===false,null,{timeout}).catch(()=>{throw Error('On air and muted in Talk, the guest should be heard in the panel')});
 await guestPhase(ama,'air');
 assert.equal(await text(ama,'#guest-offer-title'),'You are on air');
 assert.match(await text(ama,'#guest-offer-detail'),/about 20 seconds from now\. You are muted in Talk for the room/);
 await ama.waitForFunction(()=>document.querySelector('#voice-talk').dataset.voice==='muted',null,{timeout});
 assert(await host.locator('#desk-off-air').isVisible()&&await host.locator('#desk-air').isHidden());
 assert.equal(await text(host,'#desk-next-note'),'The room sees and hears this about 20 seconds after you.');
 assert(await host.locator('#source-controls').isHidden(),'While something is on air the host’s own sources are tiles');
 assert((await tiles(host)).includes('Tab or screen/Ready')&&(await tiles(host)).includes('Video file/Ready'));
 assert.equal((await tiles(host)).filter(words=>words.endsWith('/On air')).length,1);
 assert(await fits(ama)&&await fits(host));
 await shot(host,'5-host-guest-on-air');await shot(ama,'5-guest-on-air');
 report.checks.onAir=true;

 if(viewer){
  at('a separate viewer plays the guest camera and hears its tone');
  await viewer.locator('#room-live-player').waitFor({state:'visible',timeout:90000});
  if(await viewer.locator('#room-live-play').isVisible())await viewer.locator('#room-live-play').click();
  const sound=viewer.locator('#room-live-sound');
  if(await sound.getAttribute('aria-pressed')!=='true')await sound.click();
  await viewer.evaluate(async()=>{
   const video=document.querySelector('#room-live-video'),audio=new AudioContext();
   const meter=audio.createAnalyser();meter.fftSize=4096;meter.smoothingTimeConstant=0;
   audio.createMediaElementSource(video).connect(meter).connect(audio.destination);
   await audio.resume();
   const canvas=document.createElement('canvas');canvas.width=16;canvas.height=9;
   window.__viewerDeskMedia={video,audio,meter,paint:canvas.getContext('2d'),firstFrame:undefined};
  });
  const result=await (await viewer.waitForFunction(()=>{
   const probe=window.__viewerDeskMedia,{video,audio,meter,paint}=probe;
   if(video.paused||video.muted||video.readyState<2||!video.videoWidth)return;
   paint.drawImage(video,0,0,16,9);
   const image=paint.getImageData(0,0,16,9).data;
   let red=0;
   for(let i=0;i<image.length;i+=4){
    if(image[i]>120&&image[i]>3*image[i+1]&&image[i]>3*image[i+2])red++;
   }
   if(red<100)return;
   const bins=new Float32Array(meter.frequencyBinCount);meter.getFloatFrequencyData(bins);
   const index=Math.round(733*meter.fftSize/audio.sampleRate);
   const toneDb=Math.max(...bins.subarray(index-1,index+2));
   if(toneDb<-42||toneDb<Math.max(bins[index-4],bins[index+4])+8)return;
   const frames=video.getVideoPlaybackQuality().totalVideoFrames;
   probe.firstFrame??=frames;
   if(frames-probe.firstFrame>=8)return {frames:frames-probe.firstFrame,width:video.videoWidth,toneDb};
  },null,{timeout:90000})).jsonValue();
  report.checks.viewerMedia={...result,observedAfterSeconds:(performance.now()-onAirAt)/1000};
 }

 at('taking the guest off air leaves the request open, and Talk comes back');
 await host.locator('#desk-off-air').click();
 await barSays(host,'Nothing on air');
 await guestPhase(ama,'desk');
 await ama.waitForFunction(()=>document.querySelector('#voice-talk').dataset.voice==='live',null,{timeout});
 await tileState(host,'Ama','next');
 assert.deepEqual(await cameraTracks(ama),[true],'Still open, and still shown to the host who is looking');
 report.checks.offAir=true;

 at('the same request goes on air again, then the host’s own camera, then the guest again');
 await host.locator('#desk-air').click();
 await barSays(host,'On air: Ama’s camera');await guestPhase(ama,'air');
 await host.locator('#host-desk .desk-tile[data-desk-kind=camera]').first().click();
 await barSays(host,'Sharing your camera');
 await guestPhase(ama,'desk');
 assert.equal((await tiles(host)).filter(words=>words.endsWith('/On air')).length,1,'Exactly one tile is on air');
 await tileState(host,'Ama','next');
 await pictureMoves(host);
 await host.locator('#desk-air').click();
 await barSays(host,'On air: Ama’s camera');await guestPhase(ama,'air');
 assert.deepEqual(await host.evaluate(()=>window.__cameraStreams.flatMap(stream=>stream.getTracks()).filter(track=>track.readyState==='live').length),0,'The host’s own camera is let go');
 report.checks.backAndForth=true;

 at('a second guest asks while the first is on air');
 const kofi=await newPage(desktop);await join(kofi,await freshInvitation(host));await say(kofi,'Kofi','I can show the pub');
 await host.locator('#chat-log .chat-text',{hasText:'I can show the pub'}).waitFor();
 await kofi.locator('#guest-open').click();
 assert((await kofi.locator('#guest-source-choice option').evaluateAll(options=>options.map(option=>option.value))).includes('display'),'A desktop guest may offer a tab');
 await kofi.locator('#guest-source-choice').selectOption('camera');
 await kofi.locator('#guest-ask').click();
 await tileState(host,'Kofi','asking');
 assert.equal((await tiles(host))[0],'Kofi · Camera/Asking','Someone asking comes first in the row');
 await tile(host,'Kofi').click();
 assert.equal(await text(host,'#desk-next-title'),'Kofi wants to share a camera');
 await guestPhase(ama,'air');
 await host.locator('#desk-decline').click();
 await kofi.waitForFunction(()=>document.querySelector('#guest-offer-problem').textContent==='The host did not take up your request this time.',null,{timeout});
 assert.deepEqual(await cameraTracks(kofi),[],'A declined camera is let go');
 assert(await kofi.locator('#guest-open').isVisible(),'They can ask again');
 assert(!(await tiles(host)).some(words=>words.startsWith('Kofi')));
 await barSays(host,'On air: Ama’s camera');
 report.checks.secondGuest=true;

 at('the guest undoes the request while on air');
 await tile(host,'Ama').click();
 await ama.locator('#guest-undo').click();
 await guestPhase(ama,'idle');
 await host.waitForFunction(()=>document.querySelector('#story-capture-bar').classList.contains('hidden')&&!document.querySelector('#host-desk .desk-tile')&&document.querySelector('#desk-next').classList.contains('hidden'),null,{timeout});
 assert.equal(await text(host,'#host-capture-notice'),'Ama is off air: their source stopped.');
 assert(await host.locator('#moments-start').isVisible(),'The host can share something of their own straight away');
 assert.deepEqual(await cameraTracks(ama),[],'The camera is let go');
 assert(await ama.locator('#guest-open').isVisible());
 await ama.waitForFunction(()=>document.querySelector('#voice-talk').dataset.voice==='live',null,{timeout});
 assert.equal(await host.evaluate(()=>document.body.dataset.view),'room');
 report.checks.undo=true;

 at('a guest who leaves is taken off the desk');
 await kofi.locator('#guest-open').click();await kofi.locator('#guest-source-choice').selectOption('camera');await kofi.locator('#guest-ask').click();
 await tileState(host,'Kofi','asking');
 await kofi.context().close();pages=pages.filter(page=>page!==kofi);
 await host.waitForFunction(()=>![...document.querySelectorAll('#host-desk .desk-tile')].some(button=>button.textContent.includes('Kofi')),null,{timeout});
 report.checks.leaves=true;

 report.errors=errors;
 assert.deepEqual(errors,[],'No page errors');
 report.passed=true;
}catch(error){
 report.failure={stage,message:String(error?.message??error).split('\n')[0]};
 if(shots)for(const [i,page] of pages.entries())await page.screenshot({path:`${shots}/failure-${i}.png`}).catch(()=>{});
 throw error;
}finally{
 await writeFile(reportPath,JSON.stringify(report,null,1),{mode:0o600});
 await bounded(Promise.all(pages.map(page=>page.context().close().catch(()=>{})))).catch(()=>{});
 await bounded(browser?.close()??Promise.resolve()).catch(()=>{});
 await bounded(new Promise(resolve=>server.server.close(resolve)),5000).catch(()=>{});
}
console.log(JSON.stringify(report.checks));

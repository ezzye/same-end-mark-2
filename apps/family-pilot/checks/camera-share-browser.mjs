// Sharing a camera, through the ordinary controls (ADR-134): a host on a phone-sized browser that cannot capture a
// screen, and a host on a desktop. Chrome's own pretend camera and microphone supply the footage, so nothing real is
// recorded and no provider is used. This checks the host's side: what is offered, what is asked of the camera, that
// the room reports a shared camera, and that no sound is sent for transcription. Delivery to viewers is the existing
// stream path and is covered by the stream checks and the device runs in the ADR.
// Set CAMERA_SHARE_VIDEO to the absolute path of a short MP4 with sound (H.264 and AAC, 20 seconds or more) to also
// check playing a video file to the room; without it that part is skipped and the report says so.
// Run after npm run build. Set CAMERA_SHARE_REPORT to a fresh private absolute path.
// CAMERA_SHARE_SHOTS, an existing absolute folder, also keeps screenshots of each stage.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';

const reportPath=process.env.CAMERA_SHARE_REPORT,shots=process.env.CAMERA_SHARE_SHOTS;
const videoPath=process.env.CAMERA_SHARE_VIDEO;
assert(!videoPath||videoPath.startsWith('/'),'CAMERA_SHARE_VIDEO must be an absolute path');
assert(reportPath?.startsWith('/'),'Set CAMERA_SHARE_REPORT to an absolute private path');
assert(!shots||shots.startsWith('/'),'CAMERA_SHARE_SHOTS must be an absolute folder');
const report={checks:{},passed:false};
const server=createControlServer({testMode:true,maxPeers:8,iceServers:[]});
let browser,stage='start',pages=[];
const timeout=Number(process.env.CAMERA_SHARE_TIMEOUT)||30000,errors=[],transcription=[];
const at=name=>{stage=name;console.error(name)};
const bounded=(promise,ms=10000)=>Promise.race([promise,new Promise((_,reject)=>setTimeout(()=>reject(Error('cleanup timeout')),ms))]);
const shot=async(page,name)=>{if(shots)await page.screenshot({path:`${shots}/${name}.png`})};
const text=(page,id)=>page.locator(id).textContent();

try{
 await new Promise((resolve,reject)=>server.server.once('error',reject).listen(0,'127.0.0.1',resolve));
 const origin=`http://127.0.0.1:${server.server.address().port}`;
 const launch=process.env.PILOT_BROWSER?{executablePath:process.env.PILOT_BROWSER}:{channel:'chrome'};
 browser=await chromium.launch({...launch,args:['--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required']});
 const newPage=async(options={},phoneBrowser=false)=>{
  const context=await browser.newContext({serviceWorkers:'block',locale:'en-GB',...options});
  await context.grantPermissions(['camera','microphone'],{origin});
  await context.addInitScript(phoneBrowser=>{
   // A phone browser has no screen capture. Record what the page asks of the camera, and every stream it is given.
   if(phoneBrowser&&navigator.mediaDevices)delete MediaDevices.prototype.getDisplayMedia;
   window.__cameraAsks=[];window.__cameraStreams=[];
   const open=navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices);
   if(open)navigator.mediaDevices.getUserMedia=async constraints=>{window.__cameraAsks.push(JSON.parse(JSON.stringify(constraints)));const stream=await open(constraints);window.__cameraStreams.push(stream);return stream};
  },phoneBrowser);
  const page=await context.newPage();page.setDefaultTimeout(timeout);pages.push(page);
  page.on('pageerror',error=>errors.push(String(error.message).split('\n')[0]));
  page.on('request',request=>{if(new URL(request.url()).pathname==='/api/transcription')transcription.push(request.url())});
  return page;
 };
 const inRoom=page=>page.waitForFunction(()=>document.body.dataset.view==='room',null,{timeout});
 const sharing=page=>page.waitForFunction(()=>document.querySelector('#capture-bar-label')?.textContent==='Sharing your camera'&&!document.querySelector('#story-capture-bar').classList.contains('hidden'),null,{timeout});
 const liveTracks=page=>page.evaluate(()=>window.__cameraStreams.flatMap(stream=>stream.getTracks()).filter(track=>track.readyState==='live').map(track=>track.kind).sort());

 at('a phone browser is offered a camera, not a tab');
 const phone=await newPage({viewport:{width:393,height:852},isMobile:true,hasTouch:true},true);await phone.goto(origin);
 await phone.locator('#camera-create').waitFor({state:'visible'});
 await phone.waitForFunction(()=>!document.querySelector('#camera-create').disabled,null,{timeout});
 assert(await phone.locator('#share-create').isHidden(),'No tab offer where the browser cannot capture a screen');
 assert.match(await text(phone,'#entry-device-hint'),/share a camera on this device/);
 assert.deepEqual(await phone.evaluate(()=>window.__cameraAsks),[],'Nothing asks for the camera before the person does');
 await shot(phone,'1-phone-home');
 report.checks.phoneOffer=true;

 at('the phone starts a room with its back camera and microphone');
 await phone.locator('#entry-room-name').fill('Camera check');
 await phone.locator('#camera-create').click();
 await inRoom(phone);await sharing(phone);
 const asks=await phone.evaluate(()=>window.__cameraAsks);
 assert.equal(asks.length,1,'One request covers the camera and the microphone');
 assert.deepEqual(asks[0].video.facingMode,{ideal:'environment'});
 assert.deepEqual(asks[0].audio,{echoCancellation:true,noiseSuppression:false,autoGainControl:true});
 assert.deepEqual(await liveTracks(phone),['audio','video']);
 assert(await phone.locator('#moments-camera').isHidden(),'The offer gives way to the sharing bar');
 await shot(phone,'2-phone-sharing');
 report.checks.phoneShares=true;

 at('stopping releases the camera and microphone, and the room stays open');
 await phone.locator('#moments-stop-global').click();
 await phone.waitForFunction(()=>window.__cameraStreams.every(stream=>stream.getTracks().every(track=>track.readyState==='ended')),null,{timeout});
 await phone.locator('#moments-camera').waitFor({state:'visible'});
 assert.equal(await phone.evaluate(()=>document.body.dataset.view),'room');
 assert(await phone.locator('#moments-start').isHidden(),'Still no tab offer on the phone');
 await phone.waitForFunction(()=>document.querySelector('#camera-choice').options.length>2,null,{timeout});
 report.checks.cameraNames=await phone.locator('#camera-choice option').allTextContents();
 assert.deepEqual(report.checks.cameraNames.slice(0,2),['Back camera','Front camera']);
 report.checks.stopReleases=true;

 at('the phone shares a camera it picked by name');
 await phone.locator('#camera-choice').selectOption({index:2});
 await phone.waitForFunction(()=>!document.querySelector('#moments-camera').disabled,null,{timeout});
 await phone.locator('#moments-camera').click();
 await sharing(phone);
 const named=(await phone.evaluate(()=>window.__cameraAsks)).at(-1);
 assert.equal(typeof named.video.deviceId?.exact,'string');assert.equal('facingMode' in named.video,false);
 await shot(phone,'3-phone-named-camera');
 report.checks.namedCamera=true;

 at('a desktop is offered both a tab and a camera');
 const desk=await newPage({viewport:{width:1280,height:800}});await desk.goto(origin);
 await desk.waitForFunction(()=>!document.querySelector('#share-create').disabled&&!document.querySelector('#camera-create').disabled,null,{timeout});
 assert(await desk.locator('#share-create').isVisible());assert(await desk.locator('#camera-create').isVisible());
 await desk.locator('#entry-room-name').fill('Desk camera check');
 await desk.locator('#camera-create').click();
 await inRoom(desk);await sharing(desk);
 const deskAsk=(await desk.evaluate(()=>window.__cameraAsks))[0];
 assert.equal('facingMode' in deskAsk.video,false,'A desktop asks for its default camera');
 await shot(desk,'4-desktop-sharing');
 report.checks.desktopShares=true;

 at('a video file plays to the room from a phone browser');
 if(videoPath){
  const filer=await newPage({viewport:{width:393,height:852},isMobile:true,hasTouch:true},true);await filer.goto(origin);
  await filer.waitForFunction(()=>!document.querySelector('#file-create').disabled,null,{timeout});
  await filer.locator('#entry-room-name').fill('File check');
  const chooser=filer.waitForEvent('filechooser');
  await filer.locator('#file-create').click();
  await (await chooser).setFiles(videoPath);
  await inRoom(filer);
  await filer.waitForFunction(()=>document.querySelector('#capture-bar-label')?.textContent==='Playing your video to the room'&&!document.querySelector('#story-capture-bar').classList.contains('hidden'),null,{timeout});
  await filer.locator('#file-player').waitFor({state:'visible'});
  const playing=await filer.evaluate(async()=>{const player=document.querySelector('#file-player'),from=player.currentTime;await new Promise(r=>setTimeout(r,2000));return {moved:player.currentTime-from,paused:player.paused,muted:player.muted,blob:player.src.startsWith('blob:')}});
  assert(playing.moved>1&&!playing.paused&&!playing.muted&&playing.blob,'The file plays on the host with its own sound');
  assert.deepEqual(await filer.evaluate(()=>window.__cameraAsks),[],'A file asks for no camera or microphone');
  await shot(filer,'5-phone-file');
  await filer.locator('#moments-stop-global').click();
  await filer.waitForFunction(()=>{const player=document.querySelector('#file-player');return !player.getAttribute('src')&&document.querySelector('#file-player-row').classList.contains('hidden')},null,{timeout});
  await filer.locator('#moments-file').waitFor({state:'visible'});
  report.checks.filePlays=true;
 }else report.checks.filePlays='skipped: CAMERA_SHARE_VIDEO not set';

 at('a camera\'s sound is never sent for transcription');
 await desk.waitForTimeout(8000);
 assert.deepEqual(transcription,[],'No transcription request while cameras are shared');
 report.checks.noTranscription=true;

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

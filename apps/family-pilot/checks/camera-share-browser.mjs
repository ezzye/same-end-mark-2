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
 browser=await chromium.launch({...launch,args:['--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns','--use-fake-device-for-media-stream=device-count=2','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required']});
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
 // One menu and one button on Home (ADR-135): a phone's menu holds a camera and a video file, never a tab.
 const pick=(page,menu,kind)=>page.locator(menu).selectOption(kind);
 await phone.locator('[data-tab=room]').click();
 await phone.locator('#share-create').waitFor({state:'visible'});
 await phone.waitForFunction(()=>!document.querySelector('#share-create').disabled,null,{timeout});
 assert.deepEqual(await phone.locator('#entry-source option').evaluateAll(options=>options.map(option=>option.value)),['camera','file'],'No tab offer where the browser cannot capture a screen');
 assert.equal(await text(phone,'#share-create'),'Start with a camera');
 assert.match(await text(phone,'#entry-device-hint'),/To share a tab, use desktop Chrome or Edge/);
 assert.deepEqual(await phone.evaluate(()=>window.__cameraAsks),[],'Nothing asks for the camera before the person does');
 await shot(phone,'1-phone-home');
 report.checks.phoneOffer=true;

 at('the phone starts a room with its back camera and microphone');
 await phone.waitForFunction(()=>document.querySelector('#camera-choice')?.options[0]?.value==='environment',null,{timeout});
 await phone.locator('#entry-room-name').fill('Camera check');
 await phone.locator('#share-create').click();
 await inRoom(phone);await sharing(phone);
 const asks=await phone.evaluate(()=>window.__cameraAsks);
 assert.equal(asks.length,1,'One request covers the camera and the microphone');
 assert.deepEqual(asks[0].video.facingMode,{ideal:'environment'});
 assert.deepEqual(asks[0].audio,{echoCancellation:true,noiseSuppression:false,autoGainControl:true});
 assert.deepEqual(await liveTracks(phone),['audio','video']);
 assert(await phone.locator('#moments-start').isHidden(),'The offer gives way to the sharing bar');
 // The desk (ADR-136): every source this browser can share is a tile in the bar, and the one on air says so.
 const tiles=page=>page.locator('#host-desk .desk-tile').evaluateAll(buttons=>buttons.map(button=>`${button.querySelector('strong').textContent}/${button.querySelector('.desk-state').textContent}`));
 const tile=(page,label)=>page.locator('#host-desk .desk-tile').filter({has:page.locator('strong',{hasText:new RegExp('^'+label+'$')})});
 const fileTile=page=>page.locator('#host-desk .desk-tile[data-desk-kind=file]');
 await phone.locator('#host-desk').waitFor({state:'visible'});
 assert.deepEqual((await tiles(phone)).filter(words=>!/^fake_device/.test(words)),['Back camera/On air','Front camera/Ready','Video file/Ready'],'A phone desk: back and front cameras and a file, no tab');
 assert(await phone.locator('#camera-flip').isVisible(),'The bar keeps Flip camera');
 assert(await phone.locator('#capture-change').isHidden(),'Tiles take the place of Change');
 assert.equal(await phone.evaluate(()=>{const desk=document.querySelector('#host-desk');return desk.scrollHeight<=desk.clientHeight+1&&getComputedStyle(desk).overflowX}),'auto','One row that scrolls sideways');
 const fits=page=>page.evaluate(()=>{const bar=document.querySelector('#story-capture-bar').getBoundingClientRect();return document.documentElement.scrollWidth<=innerWidth&&bar.right<=innerWidth});
 await shot(phone,'2-phone-sharing');
 report.checks.phoneShares=true;

 at('stopping releases the camera and microphone, and the room stays open');
 await phone.locator('#moments-stop-global').click();
 await phone.waitForFunction(()=>window.__cameraStreams.every(stream=>stream.getTracks().every(track=>track.readyState==='ended')),null,{timeout});
 await phone.locator('#moments-start').waitFor({state:'visible'});
 assert.equal(await phone.evaluate(()=>document.body.dataset.view),'room');
 assert.deepEqual(await phone.locator('#source-choice option').evaluateAll(options=>options.map(option=>option.value)),['camera','file'],'Still no tab offer on the phone');
 await phone.waitForFunction(()=>document.querySelector('#camera-choice').options.length>2,null,{timeout});
 report.checks.cameraNames=await phone.locator('#camera-choice option').allTextContents();
 assert.deepEqual(report.checks.cameraNames.slice(0,2),['Back camera','Front camera']);
 report.checks.stopReleases=true;

 at('the phone shares a camera it picked by name');
 await phone.locator('#camera-choice').selectOption({index:2});
 await phone.waitForFunction(()=>!document.querySelector('#moments-start').disabled,null,{timeout});
 await phone.locator('#moments-start').click();
 await sharing(phone);
 const named=(await phone.evaluate(()=>window.__cameraAsks)).at(-1);
 assert.equal(typeof named.video.deviceId?.exact,'string');assert.equal('facingMode' in named.video,false);
 await shot(phone,'3-phone-named-camera');
 report.checks.namedCamera=true;

 at('a press on another camera tile puts it on air, in the same room (ADR-136)');
 const room=await phone.evaluate(()=>location.hash),asked=()=>phone.evaluate(()=>window.__cameraAsks.length);
 {
  const names=await tiles(phone);
  assert.equal(names.filter(words=>words.endsWith('/On air')).length,1,'Exactly one tile is on air: '+names.join(', '));
  assert.equal(names.at(-1),'Video file/Ready');
  const count=await asked();
  await tile(phone,'Front camera').click();
  await phone.waitForFunction(count=>window.__cameraAsks.length>count,count,{timeout});await sharing(phone);
  assert.deepEqual((await phone.evaluate(()=>window.__cameraAsks)).at(-1).video.facingMode,{ideal:'user'},'The tile asks for the camera it names');
  await phone.waitForFunction(()=>[...document.querySelectorAll('#host-desk .desk-tile')].filter(button=>button.dataset.deskState==='on-air').length===1&&[...document.querySelectorAll('#host-desk .desk-tile')].every(button=>!button.disabled),null,{timeout});
  assert.deepEqual(await liveTracks(phone),['audio','video'],'The earlier camera was let go');
  assert.equal(await phone.evaluate(()=>location.hash),room,'Same room');
  // The tile on air has nothing to press for: no new camera is opened.
  const steady=await asked();
  await phone.locator('#host-desk .desk-tile[data-desk-state=on-air]').click();await phone.waitForTimeout(400);
  assert.equal(await asked(),steady);
  assert(await fits(phone),'Five tiles scroll inside the bar: the page is no wider than the phone');
  assert(await phone.evaluate(()=>{const desk=document.querySelector('#host-desk');return desk.scrollWidth>desk.clientWidth}),'The row itself scrolls');
  await shot(phone,'3b-phone-desk');
  report.checks.deskTiles=await tiles(phone);
  // Back to the camera that was shared by name, by its own tile.
  const wasOn=names.find(words=>words.endsWith('/On air')).replace(/\/On air$/,''),again=await asked();
  await phone.locator('#host-desk .desk-tile').filter({hasText:wasOn}).click();
  await phone.waitForFunction(count=>window.__cameraAsks.length>count,again,{timeout});await sharing(phone);
  assert.equal(typeof (await phone.evaluate(()=>window.__cameraAsks)).at(-1).video.deviceId?.exact,'string','A named tile asks for that camera exactly');
  await phone.waitForFunction(label=>[...document.querySelectorAll('#host-desk .desk-tile')].some(button=>button.dataset.deskState==='on-air'&&button.textContent.includes(label))&&[...document.querySelectorAll('#host-desk .desk-tile')].every(button=>!button.disabled),wasOn,{timeout});
  report.checks.deskSwitches=true;
 }

 at('the phone flips between its cameras and changes source without leaving the room (ADR-135)');
 const before=await asked();
 const liveCameraId=()=>phone.evaluate(()=>window.__cameraStreams.at(-1).getVideoTracks()[0].getSettings().deviceId);
 const originalCamera=await liveCameraId();
 await phone.locator('#camera-flip').click();
 await phone.waitForFunction(count=>window.__cameraAsks.length>count,before,{timeout});await sharing(phone);
 const flipped=(await phone.evaluate(()=>window.__cameraAsks)).at(-1);
 assert(flipped.video.facingMode||flipped.video.deviceId,'The flip opens another camera');
 assert(originalCamera&&await liveCameraId()!==originalCamera,'A different camera delivered the accepted stream');
 assert.deepEqual(await liveTracks(phone),['audio','video'],'The earlier camera was let go before the next was opened');
 assert.equal(await phone.evaluate(()=>document.body.dataset.view),'room');assert.equal(await phone.evaluate(()=>location.hash),room,'Same room');
 report.checks.flips=true;
 if(videoPath){
  const playing=()=>phone.waitForFunction(()=>document.querySelector('#capture-bar-label')?.textContent==='Playing your video to the room'&&document.querySelector('#file-player').currentTime>1,null,{timeout});
  let chooser=phone.waitForEvent('filechooser');await fileTile(phone).click();await (await chooser).setFiles(videoPath);
  await playing();
  await phone.waitForFunction(()=>document.querySelector('#host-desk .desk-tile[data-desk-kind=file]')?.dataset.deskState==='on-air',null,{timeout});
  assert.deepEqual(await liveTracks(phone),[],'The camera and microphone are released when a file takes over');
  // A cancelled picker changes nothing: the file keeps playing to the room.
  chooser=phone.waitForEvent('filechooser');await fileTile(phone).click();await (await chooser).setFiles([]);
  const at1=await phone.evaluate(()=>document.querySelector('#file-player').currentTime);await phone.waitForTimeout(1500);
  assert(await phone.evaluate(from=>document.querySelector('#file-player').currentTime>from,at1),'Still playing after a cancelled picker');
  assert.equal(await text(phone,'#capture-bar-label'),'Playing your video to the room');
  await tile(phone,'Back camera').click();await sharing(phone);
  await phone.waitForFunction(()=>!document.querySelector('#file-player').getAttribute('src'),null,{timeout});
  assert.equal(await phone.evaluate(()=>location.hash),room,'Same room after three changes');
  // A picker that completes after the host stopped sharing cannot reopen the camera or the file.
  chooser=phone.waitForEvent('filechooser');await fileTile(phone).click();
  const latePicker=await chooser;
  await phone.locator('#moments-stop-global').click();
  await latePicker.setFiles(videoPath);
  await phone.waitForTimeout(500);
  assert(await phone.locator('#story-capture-bar').isHidden());
  assert.deepEqual(await liveTracks(phone),[]);
  assert.equal(await phone.locator('#file-player').getAttribute('src'),null);
  assert.equal(await phone.evaluate(()=>location.hash),room);
  report.checks.stopDuringSwitch=true;
  report.checks.switches=true;
 }else report.checks.switches='skipped: CAMERA_SHARE_VIDEO not set';

 at('a desktop is offered both a tab and a camera');
 const desk=await newPage({viewport:{width:1280,height:800}});await desk.goto(origin);
 await desk.waitForFunction(()=>!document.querySelector('#share-create').disabled,null,{timeout});
 const offered=await desk.locator('#entry-source option').evaluateAll(options=>options.map(option=>option.value));
 assert(offered.includes('display')&&offered.includes('camera'),'A desktop is offered a tab and a camera');
 assert.equal(await text(desk,'#share-create'),'Start with a tab','A tab is the default where one can be shared');
 await desk.locator('#entry-room-name').fill('Desk camera check');
 await pick(desk,'#entry-source','camera');
 assert.equal(await text(desk,'#share-create'),'Start with a camera');
 await desk.locator('#share-create').click();
 await inRoom(desk);await sharing(desk);
 const deskAsk=(await desk.evaluate(()=>window.__cameraAsks))[0];
 assert.equal('facingMode' in deskAsk.video,false,'A desktop asks for its default camera');
 await desk.locator('#host-desk').waitFor({state:'visible'});
 const deskNames=await tiles(desk);
 assert.equal(deskNames[0],'Tab or screen/Ready','A desktop desk starts with the tab');
 assert.equal(deskNames.at(-1),'Video file/Ready');
 assert.equal(deskNames.filter(words=>words.endsWith('/On air')).length,1,'The shared camera is the one tile on air: '+deskNames.join(', '));
 assert(await desk.locator('#capture-change').isHidden()&&await desk.locator('#source-controls').isHidden(),'No menu beside the desk');
 report.checks.desktopDesk=deskNames;
 await shot(desk,'4-desktop-sharing');
 report.checks.desktopShares=true;

 at('a video file plays to the room from a phone browser');
 if(videoPath){
  const filer=await newPage({viewport:{width:393,height:852},isMobile:true,hasTouch:true},true);await filer.goto(origin);
  await filer.waitForFunction(()=>!document.querySelector('#share-create').disabled,null,{timeout});
  await filer.locator('#entry-room-name').fill('File check');
  await pick(filer,'#entry-source','file');
  const chooser=filer.waitForEvent('filechooser');
  await filer.locator('#share-create').click();
  await (await chooser).setFiles(videoPath);
  await inRoom(filer);
  await filer.waitForFunction(()=>document.querySelector('#capture-bar-label')?.textContent==='Playing your video to the room'&&!document.querySelector('#story-capture-bar').classList.contains('hidden'),null,{timeout});
  await filer.locator('#file-player').waitFor({state:'visible'});
  await filer.waitForFunction(()=>{const p=document.querySelector('#file-player');return p.currentTime>1&&!p.paused&&!p.muted&&p.src.startsWith('blob:')},null,{timeout});
  assert.deepEqual(await filer.evaluate(()=>window.__cameraAsks),[],'A file asks for no camera or microphone');
  await shot(filer,'5-phone-file');
  await filer.locator('#moments-stop-global').click();
  await filer.waitForFunction(()=>{const player=document.querySelector('#file-player');return !player.getAttribute('src')&&document.querySelector('#file-player-row').classList.contains('hidden')},null,{timeout});
  await filer.locator('#moments-start').waitFor({state:'visible'});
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

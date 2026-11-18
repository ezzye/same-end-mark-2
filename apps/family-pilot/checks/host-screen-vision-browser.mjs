// Local-only integration: genuine room/authentication and JPEG processing, synthetic media and recogniser.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';
import {screenVisionJpegDimensions} from '../infra/screen-vision-provider.mjs';

const reads=[], editorRequests=[];
const control=createControlServer({testMode:true,maxPeers:2,iceServers:[],commentaryEditor:true,
 screenVisionReader:async input=>{reads.push({dimensions:screenVisionJpegDimensions(input.jpeg),bytes:input.jpeg.length,magic:input.jpeg.subarray(0,2).toString('hex')});return {ok:true,text:'HALDEN WIN BY TWO POINTS'}},
 commentaryGenerate:async ({transcripts,freshRefs=[]})=>{const t=transcripts[(freshRefs.at(-1)??transcripts.length)-1];return {kind:'update',headline:'The action continues',significance:2,text:'The players keep moving as the speakers describe the action.',model:'fixture',usage:{},notes:[],evidence:[{id:t.id,revision:t.revision,quote:t.text}]}}
});
await new Promise((resolve,reject)=>control.server.once('error',reject).listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${control.server.address().port}/`;
const browser=await chromium.launch({headless:true,executablePath:process.env.PILOT_BROWSER||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
let stage='setup';
try {
 const host=await browser.newPage();
 await host.addInitScript(()=>{
  window.captureProbe={display:0,user:0};
  navigator.mediaDevices.getUserMedia=async()=>{window.captureProbe.user++;throw Error('unexpected camera or microphone')};
  navigator.mediaDevices.getDisplayMedia=async()=>{
   window.captureProbe.display++;
   const canvas=document.createElement('canvas');canvas.width=1280;canvas.height=720;
   const p=canvas.getContext('2d');p.fillStyle='#286a37';p.fillRect(0,0,1280,720);p.fillStyle='#fff';p.fillRect(310,270,660,180);p.fillStyle='#111';p.font='bold 48px sans-serif';p.fillText('HALDEN WIN BY TWO POINTS',330,370);
   const stream=canvas.captureStream(4),track=stream.getVideoTracks()[0];
   const settings=track.getSettings.bind(track);track.getSettings=()=>({...settings(),displaySurface:'browser'});
   const audio=new AudioContext(),osc=audio.createOscillator(),gain=audio.createGain(),sink=audio.createMediaStreamDestination();gain.gain.value=.01;osc.connect(gain).connect(sink);osc.start();await audio.resume();window.syntheticScreen={canvas,stream,audio,osc};return new MediaStream([...stream.getVideoTracks(),...sink.stream.getAudioTracks()]);
  };
 });
 host.on('request',request=>{if(new URL(request.url()).pathname==='/api/commentary'&&request.method()==='POST')editorRequests.push(request.postDataJSON())});
 await host.goto(base);await host.waitForFunction(()=>!document.querySelector('#start-chat').disabled);await host.click('#start-chat');
 await host.waitForFunction(()=>!!document.querySelector('#invite-output').value);
 const viewer=await browser.newPage();await viewer.goto(base);await viewer.fill('#invite-input',await host.locator('#invite-output').inputValue());await viewer.click('#join');
 await host.waitForFunction(()=>document.querySelector('#chat-status').textContent.startsWith('1 chat connection'),null,{timeout:30000});
 const room=host.locator('#room-controls');if(!await room.evaluate(e=>e.open))await room.locator(':scope > summary').click();
 const options=host.locator('#clip-ai-options');if(!await options.evaluate(e=>e.open))await options.locator(':scope > summary').click();
 await host.locator('#screen-reading-opt-in').uncheck();
 const opt=host.locator('#graphic-reading-opt-in');assert.equal(await opt.isChecked(),true,'graphic reading must default on');await opt.uncheck();
 stage='off';await host.locator('#moments-start').click();await host.waitForFunction(()=>window.sameEndPilotTest.storyState().captureRecordingId,null,{timeout:30000});
 const started=Date.now();await host.waitForTimeout(1500);assert.equal(reads.length,0,'no reader call when off');
 stage='preview';await opt.check();await host.locator('#graphic-reading-region').selectOption('centre');await host.locator('#graphic-reading-preview').click();
 await host.waitForFunction(()=>{const e=document.querySelector('#graphic-reading-image');return e && !!e.getAttribute('src')},null,{timeout:15000});
 assert.equal(reads.length,0,'local preview must not send');await host.locator('#graphic-reading-send').click();
 await host.waitForFunction(()=>document.querySelector('#graphic-reading-result').textContent.includes('HALDEN WIN BY TWO POINTS'),null,{timeout:15000});
 assert.equal(reads.length,1);assert.equal(reads[0].magic,'ffd8');assert(reads[0].dimensions.width<=768&&reads[0].dimensions.height<=768&&reads[0].bytes<=96*1024);
 stage='editor';await host.evaluate(()=>sameEndPilotTest.enableFixtureEditor());
 const end=Math.max(1000,Date.now()-started);const signed=await host.evaluate(async end=>sameEndPilotTest.publishFixtureTranscript('The players move forward and the crowd reacts to the decisive moment.',end-1000,end),end);
 assert(signed?.signature,'fixture transcript must be signed');
 const deadline=Date.now()+35000;while(Date.now()<deadline&&!editorRequests.some(r=>r.purpose==='editor'&&JSON.stringify(r.context).includes('HALDEN WIN BY TWO POINTS')&&r.transcripts.some(t=>t.signature)))await new Promise(resolve=>setTimeout(resolve,100));
 assert(editorRequests.some(r=>r.purpose==='editor'&&JSON.stringify(r.context).includes('HALDEN WIN BY TWO POINTS')&&r.transcripts.some(t=>t.signature)), 'normal signed Editor request includes graphic context');
 stage='static';await host.waitForTimeout(18000);assert.equal(reads.length,1,'static graphic should not be repeatedly sent');
 stage='automatic';
 await host.evaluate(()=>{
  const {canvas}=window.syntheticScreen;
  const draw=()=>{
   const pen=canvas.getContext('2d');
   pen.fillStyle='#286a37';pen.fillRect(0,0,1280,720);
   pen.fillStyle='#eeeeee';pen.fillRect(60,48,310,56);
   pen.fillStyle='#151515';pen.font='bold 29px Arial';pen.fillText('FOX 2 - 1 OWL',73,87);
  };
  draw();window.syntheticScreen.ticker=setInterval(draw,250);
 });
 const until=Date.now()+50000;while(reads.length===1&&Date.now()<until)await new Promise(resolve=>setTimeout(resolve,150));
 assert.equal(reads.length,2,'a steady new edge graphic is sent automatically with no further host action');
 assert(reads[1].dimensions.height<reads[0].dimensions.height,'automatic capture is restricted to the graphic');
 await host.waitForTimeout(18000);assert.equal(reads.length,2,'an unchanged automatic graphic is not sent again');
 stage='source-change';await host.locator('#moments-stop').click();assert.equal(await opt.isChecked(),true,'source stop preserves enabled choice');await opt.uncheck();
 await host.locator('#moments-start').click();await host.waitForFunction(()=>window.sameEndPilotTest.storyState().captureRecordingId,null,{timeout:30000});
 assert.equal(await opt.isChecked(),false,'new source preserves explicit off choice');await host.waitForTimeout(1500);assert.equal(reads.length,2,'disabled reading does not send on the new source');
 assert.deepEqual(await host.evaluate(()=>window.captureProbe),{display:2,user:0},'no camera or microphone requested');
 console.log(JSON.stringify({status:'passed',reads,editorRequests:editorRequests.length,source:'synthetic canvas track',capture:{display:2,user:0}}));
} catch(error) {console.error(JSON.stringify({stage,error:String(error),reads,editorRequests:editorRequests.map(r=>({purpose:r.purpose,context:r.context,transcripts:r.transcripts?.map(t=>({signed:!!t.signature,text:t.text}))}))}));throw error}
finally {await browser.close();await new Promise(resolve=>control.server.close(resolve))}

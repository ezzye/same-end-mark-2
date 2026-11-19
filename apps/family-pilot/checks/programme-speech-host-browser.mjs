// Observe the normal host capture path with a synthetic local track and a real worker.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';
import {ASR_RUNTIME} from '../asr-assets.mjs';

const names=['Halden','Marsh Town','Ada Hall'];
const control=createControlServer({testMode:true,maxPeers:2,iceServers:[],programmeLookup:async()=>({
  status:'results',results:[{title:'Halden v Marsh Town',source:'Test registry',url:'https://example.com/game/4',
    kind:'football',teams:names.slice(0,2),people:names.slice(2),peopleContext:'match squad'}]
})});
await new Promise((resolve,reject)=>control.server.once('error',reject).listen(0,'127.0.0.1',resolve));
let browser;
try{
  browser=await chromium.launch({headless:true,...(process.env.PILOT_BROWSER?{executablePath:process.env.PILOT_BROWSER}:{})});
  const page=await browser.newPage();
  await page.addInitScript(workerPath=>{
    window.nameHints=[];
    const WorkerImpl=window.Worker;
    window.Worker=class extends WorkerImpl {
      constructor(url,options){super(url,options);this.isSpeech=new URL(url,location.href).pathname===workerPath}
      postMessage(msg,transfer){if(this.isSpeech&&msg.type==='chunk')window.nameHints.push(msg.hints??[]);super.postMessage(msg,transfer)}
    };
    navigator.mediaDevices.getDisplayMedia=async()=>{
      const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;
      const pen=canvas.getContext('2d'),video=canvas.captureStream(4);
      const audio=new AudioContext(),tone=audio.createOscillator(),gain=audio.createGain(),sink=audio.createMediaStreamDestination();
      gain.gain.value=.08;tone.connect(gain).connect(sink);tone.start();await audio.resume();
      const timer=setInterval(()=>pen.fillRect(0,0,320,180),250);
      // Keep the synthetic source alive until this test page closes.
      window.testSource={canvas,audio,tone,sink,timer};
      return new MediaStream([...video.getVideoTracks(),...sink.stream.getAudioTracks()]);
    };
  },ASR_RUNTIME.worker);
  await page.goto('http://127.0.0.1:'+control.server.address().port);
  await page.locator('#start-chat').click();
  await page.waitForFunction(()=>document.body.classList.contains('room-host'));
  const room=page.locator('#room-controls');
  if(!await room.evaluate(el=>el.open))await room.locator(':scope > summary').click();
  const panel=page.locator('#host-programme-listing');
  await panel.locator(':scope > details > summary').click();
  await panel.locator('textarea').fill('Halden v Marsh Town');
  await panel.getByRole('button',{name:'Find and review'}).click();
  const result=panel.locator('li').filter({hasText:'Test registry'});
  await result.getByRole('button',{name:'Select Halden v Marsh Town'}).click();
  const toggle=result.getByRole('checkbox',{name:/team-sheet names/});
  assert.equal(await toggle.isChecked(),true);
  await page.locator('#moments-start').click();
  await page.waitForFunction(()=>window.nameHints.length>0,null,{timeout:65000});
  assert.deepEqual(await page.evaluate(()=>window.nameHints[0]),names);
  await toggle.uncheck();
  await page.waitForFunction(()=>window.nameHints.some(h=>!h.length),null,{timeout:45000});
  await page.locator('#moments-stop-global').click();
  console.log('Host selected a fixture and changed its team-sheet switch during capture. The real local worker received the roster then received an unhinted window.');
}finally{await browser?.close();await new Promise(resolve=>control.server.close(resolve))}

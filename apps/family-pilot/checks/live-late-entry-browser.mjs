// Local Chrome check. Share a generated film, fill the host cache with no
// viewers, then prove a new viewer can watch live and play a saved clip.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';
import {generatedFixture} from './clip-piece-browser-helpers.mjs';
import {freshInvitation} from './fresh-invitation-browser.mjs';
import {clickChatPost} from './test-nickname.mjs';

// Exercise the normal cache eviction path in minutes. Only this in-memory
// host build has a smaller cache. The viewer loads the regular app bundle.
const cacheMiB=8;
const config=JSON.parse(await readFile('streaming-config.json','utf8'));
config.devices.laptop.cacheMiB=cacheMiB;
const hostApp=await build({
  entryPoints:['src/app.ts'],bundle:true,platform:'browser',format:'iife',
  target:['chrome120','safari17'],write:false,
  plugins:[{name:'test-cache-size',setup(b){
    b.onLoad({filter:/[/\\]streaming-config\.json$/},()=>({contents:JSON.stringify(config),loader:'json'}));
  }}],
});
const dir=await mkdtemp(join(tmpdir(),'live-late-'));
const room=createControlServer({testMode:true,maxPeers:3,iceServers:[]});
const errors=[];
let browser;
try {
  const source=join(dir,'programme.mp4');
  execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i',
    'testsrc2=size=640x360:rate=25','-f','lavfi','-i','sine=frequency=440:sample_rate=48000',
    '-t','300','-c:v','libx264','-threads','2','-preset','veryfast','-b:v','950k',
    '-pix_fmt','yuv420p','-c:a','aac',source]);
  const {objects}=await generatedFixture(dir);
  await new Promise((resolve,reject)=>room.server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+room.server.address().port;
  browser=await chromium.launch({executablePath:process.env.PILOT_BROWSER,headless:true,
    args:['--use-mock-keychain','--mute-audio','--disable-background-timer-throttling',
      '--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows',
      '--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns']});
  async function participant(url,isHost){
    const page=await browser.newPage({serviceWorkers:'block'});
    page.on('pageerror',e=>errors.push(e.name));
    await page.route(/^https?:/,route=>{
      const u=new URL(route.request().url());
      if(u.origin!==base)return route.abort();
      if(isHost&&u.pathname==='/app.js')return route.fulfill({contentType:'text/javascript',body:hostApp.outputFiles[0].text});
      return route.continue();
    });
    await page.goto(url);
    await page.waitForFunction(()=>!!window.sameEndPilotTest);
    return page;
  }
  const host=await participant(base,true);
  if(!await host.isVisible('#start-chat'))await host.locator('[data-tab=room]').first().click();
  await host.fill('#entry-room-name','Generated late arrival check');
  assert(!await host.isChecked('#entry-public'));
  await host.click('#start-chat');
  await host.waitForFunction(()=>sameEndPilotTest.snapshot().role==='host');
  await host.fill('#chat-text','Generated late arrival post');
  await clickChatPost(host);
  await host.evaluate(()=>{
    for(const id of ['transcript-opt-in','commentary-opt-in','score-watch-opt-in']){
      const input=document.getElementById(id);
      if(input?.checked){input.checked=false;input.dispatchEvent(new Event('change',{bubbles:true}));}
    }
  });
  for(let i=1;i<=4;i++){
    await host.waitForTimeout(900);
    await host.evaluate(async ({objects,i})=>{await sameEndPilotTest.publishFixtureClip(
      objects.map(({data,...part})=>({...part,bytes:Uint8Array.from(atob(data),c=>c.charCodeAt(0))})),
      6000,'Saved video '+i);
    },{objects,i});
  }
  await host.selectOption('#source-choice','file');
  const chooser=host.waitForEvent('filechooser');
  await host.click('#moments-start');
  await (await chooser).setFiles(source);
  const limit=cacheMiB*1024*1024;
  await host.waitForFunction(limit=>sameEndPilotTest.snapshot().peerStats.cacheBytes>=limit*.97,limit,{timeout:220000,polling:500});
  const filledAt=await host.evaluate(()=>sameEndPilotTest.edgeStream().published);
  console.log('Host cache reached 97% after',filledAt,'objects');
  await host.waitForFunction(n=>sameEndPilotTest.edgeStream().published>=n+8,filledAt,{timeout:36000});
  const before=await host.evaluate(()=>sameEndPilotTest.snapshot());
  assert.equal(before.peers,0);
  assert(before.peerStats.cacheBytes<=limit);
  const viewer=await participant(await freshInvitation(host),false);
  await viewer.waitForFunction(()=>{
    const v=document.querySelector('#room-live-video');
    return v.videoWidth>0&&!v.paused&&v.getVideoPlaybackQuality().totalVideoFrames>8;
  },null,{timeout:45000});
  await viewer.evaluate(()=>{
    const ac=new AudioContext(),meter=ac.createAnalyser();
    meter.fftSize=4096;
    ac.createMediaElementSource(document.querySelector('#room-live-video')).connect(meter).connect(ac.destination);
    window.testMeter=meter;
    void ac.resume();
  });
  await viewer.click('#room-live-sound');
  await viewer.waitForFunction(()=>{
    const meter=window.testMeter,bins=new Float32Array(meter.frequencyBinCount);
    meter.getFloatFrequencyData(bins);
    const peak=Math.max(...bins),freq=bins.indexOf(peak)*meter.context.sampleRate/meter.fftSize;
    const v=document.querySelector('#room-live-video');
    return !v.muted&&!v.paused&&v.getVideoPlaybackQuality().totalVideoFrames>70&&peak>-60&&Math.abs(freq-440)<15;
  });
  await viewer.waitForFunction(()=>document.body.innerText.includes('Generated late arrival post')&&
    document.querySelectorAll('li[data-entry-type=clip]').length===4);
  // The automatic download can finish between finding Get and clicking it.
  // Follow the same post when its visible action changes to Play.
  const post=viewer.locator('li[data-entry-type=clip]').first();
  const details=post.locator('details:not([open]):has([data-action=get]) > summary');
  if(await details.isVisible())await details.click();
  const action=post.locator('[data-action=get]:visible, [data-action=play]:visible').first();
  await viewer.evaluate(()=>document.addEventListener('click',e=>{
    window.clickedVideoAction=e.target.closest('[data-action]')?.dataset.action;
  },{capture:true,once:true}));
  await action.click();
  if(await viewer.evaluate(()=>window.clickedVideoAction==='get'))await post.locator('[data-action=play]').click();
  await viewer.waitForFunction(()=>{
    const v=document.querySelector('#clip-player');
    return v.videoWidth>0&&!v.paused&&v.currentTime>.6&&v.getVideoPlaybackQuality().totalVideoFrames>8;
  });
  const at=await viewer.evaluate(()=>document.querySelector('#room-live-video').currentTime);
  await viewer.waitForFunction(at=>{
    const v=document.querySelector('#room-live-video'),clip=document.querySelector('#clip-player');
    return (clip.paused||clip.ended)&&!v.paused&&v.currentTime>at+3;
  },at);
  assert.deepEqual(errors,[]);
  await host.click('#moments-stop-global');
  console.log(JSON.stringify({passed:true,cacheMiB,filledAt,livePicture:true,toneHz:440,posts:true,savedVideo:true,liveAfterClip:true}));
} finally {
  await browser?.close();
  room.server.closeAllConnections();
  room.server.close();
  await rm(dir,{recursive:true,force:true});
}

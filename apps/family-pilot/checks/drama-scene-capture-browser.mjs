// A synthetic silent source in a real chosen browser tab. No fixture clip or Editor injection.
import assert from 'node:assert/strict';
import {createControlServer} from '../server.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';
import {OCR_HTTP_ASSETS} from '../ocr-assets.mjs';

const executablePath=process.env.PILOT_BROWSER, version=process.env.PILOT_VERSION;
assert(executablePath?.startsWith('/')&&version);
const control=createControlServer({testMode:true,maxPeers:8,iceServers:[],
  programmeLookup:async ({query})=>{
    assert.equal(query,'England v Spain');
    return {status:'results',results:[{title:'England v Spain football fixture',kind:'football',teams:['England','Spain'],
      people:[],source:'Controlled listing',url:'https://example.com/football'}]};
  }
});
const title='Same End Controlled Silent Scene';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let owned, stage='start', host, viewer;
const errors=[], network=[];
try {
  await new Promise((resolve,reject)=>{control.server.once('error',reject);control.server.listen(0,'127.0.0.1',resolve)});
  const base=new URL(`http://127.0.0.1:${control.server.address().port}/`);
  owned=await launchOwnedBrowser({executablePath,version,label:'drama-scene',args:[`--auto-select-tab-capture-source-by-title=${title}`]});
  const sharer=await owned.browser.newContext(), guest=await owned.browser.newContext();
  await sharer.addInitScript(()=>{
    const getDisplayMedia=navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getDisplayMedia=async options=>{
      const stream=await getDisplayMedia({...options,audio:false});
      window.capturedSceneTracks=stream.getTracks();
      return stream;
    };
  });
  const source=await sharer.newPage();
  await source.setContent(`<!doctype html><title>${title}</title>
    <style>html,body {margin:0;overflow:hidden;background:black} canvas {width:100vw;height:100vh;display:block}</style>
    <canvas width="1280" height="720"></canvas><script>
      let scene='first',frame=0;
      window.scene=value=>{scene=value};
      const c=document.querySelector('canvas').getContext('2d');
      setInterval(()=>{
        c.fillStyle=scene==='first'?'#18472d':scene==='second'?'#cf5129':'#000';
        c.fillRect(0,0,1280,720);
        if(scene==='card'){
          c.fillStyle='#fff';c.font='700 90px sans-serif';c.textAlign='center';c.textBaseline='middle';
          c.fillText('THREE YEARS LATER',640,324);
        }else if(scene==='ending'){
          c.fillStyle='#fff';c.font='700 100px sans-serif';c.textAlign='center';c.textBaseline='middle';
          c.fillText('THE END',640,324);
        }else if(scene==='credits'){
          c.fillStyle='#fff';c.font='700 74px sans-serif';c.textAlign='center';c.textBaseline='middle';
          c.fillText('DIRECTED BY ALEX',640,324);
        }else if(scene!=='black'){
          c.fillStyle=scene==='first'?'#74b3a2':'#000';
          c.fillRect(120+frame++%30,390,400,90);
        }
      },83);
    </script>`);
  host=await sharer.newPage();
  viewer=await guest.newPage();
  const allowed=new Set(['/', '/app.js','/favicon.ico','/api/config','/api/rooms','/api/socket-ticket','/api/directory','/api/programme-listing','/rendition/manifest.json',...Object.keys(OCR_HTTP_ASSETS)]);
  for(const page of [host,viewer]){
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',request=>{
      const url=new URL(request.url());
      if(!['http:','https:'].includes(url.protocol))return;
      if(url.origin!==base.origin||request.method()==='POST'&&request.postData()?.includes('THREE YEARS LATER'))
        network.push('programme data sent over HTTP');
      if(!allowed.has(url.pathname) && !url.pathname.startsWith('/fonts/') && !url.pathname.startsWith('/photos/') && !/^\/rendition\/small-video-[a-f0-9]{16}\.js$/.test(url.pathname))
        network.push(url.pathname);
    });
  }
  stage='join';
  await host.goto(base.href);
  await host.locator('#start-chat').click();
  await host.waitForFunction(()=>!!document.querySelector('#invite-output').value);
  const invite=await host.locator('#invite-output').inputValue();
  await viewer.goto(invite);
  await viewer.waitForFunction(()=>document.body.classList.contains('room-story'));
  await host.waitForFunction(()=>document.querySelector('#chat-status').textContent.startsWith('1 chat connection'));
  const panel=host.locator('#room-controls');
  if(!await panel.evaluate(element=>element.open))await panel.locator(':scope > summary').click();
  const ai=host.locator('#clip-ai-options');
  if(!await ai.evaluate(element=>element.open))await ai.locator(':scope > summary').click();
  stage='listing-profile-switch';
  const profile=host.locator('#editor-profile');
  await profile.selectOption('drama');
  const listing=host.locator('#host-programme-listing');
  await listing.locator('details > summary').first().click();
  const listingName='England v Spain football fixture';
  await listing.locator('textarea').fill('England v Spain');
  await listing.getByRole('button',{name:'Find and review'}).click();
  await listing.getByRole('button',{name:`Select ${listingName}`,exact:true}).click();
  assert.equal(await profile.inputValue(),'football','a newly selected football listing sets the effective profile');
  await profile.selectOption('drama');
  assert.equal(await listing.getByRole('button',{name:`Selected: ${listingName}`,exact:true}).count(),0);
  assert.equal(await listing.getByRole('button',{name:`Select ${listingName}`,exact:true}).count(),1);
  assert.equal(await profile.inputValue(),'drama','an explicit move to drama clears the incompatible selection');
  await host.locator('#screen-reading-opt-in').setChecked(true);
  await host.locator('#moments-source-note').fill('Controlled silent scene');
  stage='capture';
  await host.bringToFront();
  await owned.checkpoint('before-real-tab-capture');
  await host.locator('#moments-start').click();
  const counts=await host.waitForFunction(()=>window.capturedSceneTracks?.map(track=>[track.kind,track.getSettings().displaySurface]));
  assert.deepEqual(await counts.jsonValue(),[['video','browser']]);
  await host.waitForFunction(()=>document.querySelector('#screen-reading-status').textContent.includes('Reading centred title cards'),null,{timeout:35_000});
  await host.waitForFunction(()=>window.sameEndPilotTest.storyState().retainedBytes>0);

  stage='credits';
  await source.evaluate(()=>window.scene('credits'));
  await wait(7_000);
  const clips=viewer.locator('#room-timeline > li[data-entry-type="clip"]');
  assert.equal(await clips.count(),0,'a centred credit does not become a title-card clip');
  await source.evaluate(()=>window.scene('first'));
  await wait(5_800);
  stage='title-and-clip';
  await source.evaluate(()=>window.scene('card'));
  const card=clips.filter({hasText:'The title comes up: “THREE YEARS LATER”.'});
  try { await card.waitFor({timeout:25_000}); }
  catch(error) {
    const status=await host.locator('#moments-status').textContent();
    const text=await host.locator('#screen-reading-status').textContent();
    const capture=await host.evaluate(()=>window.sameEndPilotTest.storyState());
    throw Error(`${error.message}\nCapture status ${status}\nReader status ${text}\n${JSON.stringify(capture)}`);
  }
  await source.evaluate(()=>window.scene('second'));
  assert.equal(await card.getAttribute('data-local'),'false');
  assert.match(await card.textContent(),/Scene clip/);
  assert.match(await card.textContent(),/Controlled silent scene/);
  await card.locator('[data-action="get"]').click();
  await viewer.waitForFunction(()=>[...document.querySelectorAll('#room-timeline [data-entry-type="clip"][data-local="true"]')].some(card=>card.textContent.includes('THREE YEARS LATER')),null,{timeout:35_000});
  stage='play-peer-clip';
  await card.locator('[data-action="play"]').click();
  await viewer.bringToFront();
  await viewer.waitForFunction(()=>{const clip=document.querySelector('#clip-player');return clip?.currentTime>.25&&!clip.paused&&clip.getVideoPlaybackQuality().totalVideoFrames>3},null,{timeout:30_000});
  // Disabling picture interpretation invalidates the local sampler and queued cues.
  await host.locator('#screen-reading-opt-in').setChecked(false);
  assert.equal(await host.locator('#screen-reading-status').textContent(),'');
  await source.evaluate(()=>window.scene('ending'));
  await wait(11_000);
  assert.equal(await clips.count(),1,'turning off the scene reader prevents a second quiet title clip');
  assert.deepEqual(errors,[]);
  assert.deepEqual(network,[]);
  console.log(JSON.stringify({passed:true,capture:'video-only native Chrome browser tab',read:'THREE YEARS LATER',
    creditsSkipped:true,staleFootballListingCleared:true,explicitPeerGet:true,renderedVideo:true,screenReaderCanStop:true,httpProgrammeRequests:network.length}));
} catch(error) {
  console.error(`Drama clip check failed at ${stage}`);
  throw error;
} finally {
  try { if(owned) assert((await owned.close()).passed,'the isolated Chrome process did not close cleanly'); }
  finally { await new Promise(resolve=>control.server.close(resolve)); }
}

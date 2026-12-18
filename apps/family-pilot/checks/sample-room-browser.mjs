// Run after npm run build. All peers, verdicts, mail handlers and sharing are local fixtures.
import assert from 'node:assert/strict';
import {chromium,webkit,firefox} from 'playwright';
import {createControlServer} from '../server.mjs';
const service=createControlServer({testMode:true,iceServers:[],contact:'sample@example.test'});
let browser;
try{
 await new Promise((ok,fail)=>service.server.once('error',fail).listen(0,'127.0.0.1',ok));
 const origin='http://127.0.0.1:'+service.server.address().port;
 browser=process.env.SAMPLE_FIREFOX?await firefox.launch({executablePath:process.env.SAMPLE_FIREFOX}):process.env.SAMPLE_WEBKIT?await webkit.launch({executablePath:process.env.SAMPLE_WEBKIT}):await chromium.launch({channel:'chrome'});
 const errors=[],traffic=[],films=[];
 const open=async(width,path='')=>{
  const page=await browser.newPage({viewport:{width,height:844},serviceWorkers:'block'});
  page.setDefaultTimeout(15000);
  page.on('pageerror',err=>errors.push(err.message));
  await page.route(/^https?:/,route=>{
   const url=new URL(route.request().url());
   if(url.origin!==origin){errors.push('unexpected origin');return route.abort()}
   if(url.pathname.endsWith('.mp4'))films.push(url.pathname);
   if(route.request().method()!=='GET')traffic.push(url.pathname);
   return route.continue();
  });
  await page.addInitScript(()=>{
   Object.defineProperty(navigator,'share',{configurable:true,value:async data=>{window.sampleHandoff=data}});
   for(const method of ['getUserMedia','getDisplayMedia'])if(navigator.mediaDevices)Object.defineProperty(navigator.mediaDevices,method,{configurable:true,value:async()=>{window.asked=true;throw Error('No capture')}});
  });
  await page.goto(origin+'/'+path);
  await page.waitForFunction(()=>!document.getElementById('join').disabled);
  return page;
 };
 const page=await open(390);
 const shown=selector=>page.locator(selector).isVisible();
 assert(await shown('#sample-card'));
 assert(!await shown('#entry-undertaking')&&!await shown('#room-feedback'));
 assert.equal(await page.getAttribute('#tab-home','aria-current'),'page');
 assert.equal(await page.locator('#sample-room').isVisible(),false);
 for(const width of [320,390,768,1024,1280]){
  await page.setViewportSize({width,height:844});
  assert(await page.evaluate(()=>{
   const r=id=>document.querySelector(id).getBoundingClientRect();
   const start=document.querySelector('#start-chat'),css=getComputedStyle(start);
   const clear=r('.sample-hook').top>=r('.sample-poster').bottom-2||r('.sample-hook').right<r('.sample-poster').left;
   return clear&&document.documentElement.scrollWidth<=innerWidth+1&&css.backgroundColor!=='rgba(0, 0, 0, 0)';
  }),'No overlapping text or page overflow at '+width);
 }
 await page.click('#explore');assert.equal(await page.locator('#explore-dialog article svg').count(),5);
 await page.keyboard.press('Escape');
 assert.deepEqual(films,[],'The film must wait for Play');
 await page.click('#sample-open');
 await page.waitForFunction(()=>document.getElementById('sample-film').currentTime>.1);
 await page.click('#sample-pause');
 assert.equal(await page.getAttribute('#sample-pause','aria-label'),'Resume');
 assert.equal(await page.getAttribute('#sample-sound','aria-pressed'),'true');
 await page.click('#sample-sound');assert.equal(await page.getAttribute('#sample-sound','aria-pressed'),'false');
 assert.equal(await page.locator('#sample-film').evaluate(v=>v.muted),true);
 await page.click('#sample-pause');
 await page.click('#sample-react button:first-child');
 await page.fill('#sample-message','<b>private text</b>');await page.press('#sample-message','Enter');
 assert((await page.innerText('#sample-log')).includes('<b>private text</b>'));
 await page.waitForSelector('#sample-out');
 assert.deepEqual([...new Set(films)],['/sample/whistle-v1.mp4']);
 assert.equal(await page.locator('#sample-film').evaluate(v=>v.ended&&v.videoWidth===960&&v.currentTime>3),true);
 assert(!await shown('#sample-result'));
 await page.click('#sample-out');
 await page.waitForFunction(()=>document.getElementById('sample-score').textContent.includes('REPLAY'));
 await page.waitForSelector('#sample-result');
 assert.equal(await page.innerText('#sample-answer'),'Saved! Linz go up.');
 assert.equal(await page.locator('#sample-film').evaluate(v=>v.ended&&v.currentTime>6),true);
 assert(await shown('#sample-credit'));assert(films.includes('/sample/last-kick-v1.mp4'));
 await page.click('#sample-share');
 const challenge=await page.evaluate(()=>window.sampleHandoff);
 assert.equal(challenge.url,'https://www.sameend.com/#kick=save');
 assert(!JSON.stringify(challenge).includes('private text'));
 assert.equal(await page.evaluate(()=>window.asked),undefined);
 assert.deepEqual(traffic.filter(p=>/rooms|invitation|commentary|transcri|signal/.test(p)),[]);
 await page.click('#sample-exit');assert(!await shown('#room-feedback'));
 const friend=await open(390,new URL(challenge.url).hash);
 assert.match(await friend.innerText('#sample-kicker'),/friend/i);
 await friend.click('#sample-open');await friend.waitForSelector('#sample-goal');
 assert(!await friend.isVisible('#sample-result'));
 await friend.click('#sample-goal');await friend.waitForSelector('#sample-share');
 assert.match(await friend.innerText('#sample-compare'),/You · Goal.*Friend · Save/);
 await friend.click('#sample-start');
 assert.equal(await friend.evaluate(()=>document.activeElement.id),'entry-room-name');
 assert(!await friend.isChecked('#entry-public'));
 await friend.fill('#entry-room-name','Local only');await friend.click('#start-chat');
 await friend.waitForFunction(()=>document.body.dataset.view==='room');
 assert(!await friend.isVisible('#sample-card'));
 assert(!await friend.isVisible('#room-peer-connections'));
 await friend.click('#room-check-connections');assert(await friend.isVisible('#room-peer-connections'));
 await friend.click('#leave');await friend.waitForSelector('#room-feedback');
 assert.equal(await friend.getAttribute('#room-feedback','href'),'mailto:sample@example.test?subject=Same%20End%20feedback');
 const before=films.length;
 const legacy=await open(390,'#call=goal');await legacy.click('#sample-open');
 assert(await legacy.isVisible('#sample-picture'));assert(!await legacy.isVisible('#sample-film'));
 await legacy.click('#sample-out');await legacy.waitForSelector('#sample-result');
 assert.match(await legacy.innerText('#sample-compare'),/You · No goal.*Friend · Goal/);
 assert.equal(films.length,before);
 const direct=await open(320,'?publicRoom=invalid');
 assert(!await direct.isVisible('#sample-open'));
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({pass:true,engine:browser.browserType().name(),viewports:5,challenge:true,privateStart:true,feedbackAfterUse:true}));
}finally{
 await browser?.close();await service.close();
}

// The room feed must not flash while posts are being made.
// One sharer and several readers, each a separate browser context shaped like a
// different device (screen, touch, processor speed, link speed). The sharer makes
// transcript lines, chat and Editor posts for FEED_SECONDS; every reader's feed is
// watched for words that vanish and return. Simulated devices only: this is not a
// physical-device, separate-network or Safari claim. See docs/verification/device-matrix.md.
// Run after build: PILOT_BROWSER=/path/to/chrome node checks/feed-steady-browser.mjs
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';

const executablePath=process.env.PILOT_BROWSER,seconds=Number(process.env.FEED_SECONDS||100),reportPath=process.env.PILOT_REPORT;
assert(executablePath?.startsWith('/'),'Set PILOT_BROWSER to an absolute Chrome or Chrome for Testing path');
// cpu: how many times slower than this machine. kbps and latencyMs shape what the device sends to peers.
export const DEVICES={
  sharer:{viewport:{width:1280,height:800}},
  'iphone-size':{viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:3,cpu:2,kbps:4000,latencyMs:40},
  'android-mid':{viewport:{width:412,height:915},isMobile:true,hasTouch:true,deviceScaleFactor:2.6,cpu:4,kbps:1500,latencyMs:80},
  'android-slow-3g':{viewport:{width:360,height:740},isMobile:true,hasTouch:true,deviceScaleFactor:2,cpu:6,kbps:400,latencyMs:300},
  'macbook':{viewport:{width:1440,height:900},deviceScaleFactor:2,cpu:1,kbps:20000,latencyMs:10},
  'windows-laptop':{viewport:{width:1366,height:768},cpu:3,kbps:8000,latencyMs:30},
};
const chosen=(process.env.FEED_DEVICES||Object.keys(DEVICES).join(',')).split(',').filter(name=>DEVICES[name]);
if(!chosen.includes('sharer'))chosen.unshift('sharer');
const probe=await readFile(new URL('./feed-steady-probe.js',import.meta.url),'utf8');
const lines=['Kick-off at the fictional ground and the home side press high straight away.','A long ball over the top, the striker is through, and the keeper saves with his feet.','Corner swung in, header, off the bar! So close for the visitors.','The referee waves play on after a strong tackle in midfield.','GOAL! A curling shot from twenty yards finds the top corner.','The crowd are on their feet as the players celebrate by the corner flag.','Yellow card shown for a late challenge near the touchline.','Half chance, dragged wide of the far post.'];
let editorCalls=0,browser,control,failure;const errors=[],report={scope:'Simulated devices in one Chrome on one computer',seconds,devices:{}};
try{
  control=createControlServer({testMode:true,maxPeers:8,iceServers:[],commentaryGenerate:async input=>{editorCalls++;await new Promise(r=>setTimeout(r,1500));const t=input?.transcripts?.[0];if(!t)return {text:'',evidence:[],model:'fixture'};const quote=t.text.slice(0,100).trim();return {text:quote,evidence:[{id:t.id,revision:t.revision,quote}],model:'deepseek-flash'}}});
  await new Promise((resolve,reject)=>{control.server.once('error',reject);control.server.listen(0,'127.0.0.1',resolve)});
  const base=`http://127.0.0.1:${control.server.address().port}/`,title='Same End steady feed fixture';
  browser=await chromium.launch({executablePath,headless:process.env.FEED_HEADLESS==='1',args:[...(process.env.FEED_NO_SANDBOX==='1'?['--no-sandbox']:[]),`--auto-select-tab-capture-source-by-title=${title}`,'--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows','--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns']});
  const pages={};
  for(const name of chosen){
    const {cpu,kbps,latencyMs,...shape}=DEVICES[name],context=await browser.newContext(shape);
    await context.addInitScript({content:`window.__feedLink=${JSON.stringify({kbps,latencyMs})};\n${probe}`});
    const page=pages[name]=await context.newPage();
    page.on('pageerror',e=>errors.push(`${name}: ${String(e.message).slice(0,160)}`));
    if(cpu>1){const session=await context.newCDPSession(page);await session.send('Emulation.setCPUThrottlingRate',{rate:cpu})}
    await page.goto(base);await page.waitForFunction(()=>!document.querySelector('#start-chat').disabled);
  }
  const sharer=pages.sharer,readers=chosen.filter(name=>name!=='sharer');
  const fixture=await sharer.context().newPage();
  await fixture.route(base+'__steady_fixture',route=>route.fulfill({status:200,contentType:'text/html',body:`<!doctype html><title>${title}</title><style>html,body{margin:0;height:100%;background:#173b31}canvas{width:100vw;height:100vh}</style><button>Start</button><canvas width=640 height=360></canvas><script>const c=document.querySelector('canvas').getContext('2d');let n=0;setInterval(()=>{c.fillStyle=n%200<100?'#173b31':'#3b1731';c.fillRect(0,0,640,360);c.fillStyle='#ffd658';c.fillRect((n++*11)%560,100+60*Math.sin(n/9),80,80);c.font='30px sans-serif';c.fillText('FICTIONAL MATCH '+n,20,45)},50);document.querySelector('button').onclick=async e=>{e.currentTarget.hidden=true;const audio=new AudioContext(),o=audio.createOscillator(),g=audio.createGain();o.frequency.value=440;g.gain.value=.12;o.connect(g);g.connect(audio.destination);o.start();setInterval(()=>{o.frequency.value=300+Math.random()*500;g.gain.value=Math.random()*.3},700);await audio.resume()}</script>`}));
  await fixture.goto(base+'__steady_fixture');await fixture.click('button');
  await sharer.click('#start-chat');await sharer.waitForFunction(()=>!!document.querySelector('#invite-output').value);
  const invite=await sharer.locator('#invite-output').inputValue();
  for(const name of readers){await pages[name].fill('#invite-input',invite);await pages[name].click('#join')}
  await Promise.all(chosen.map(name=>pages[name].waitForFunction(()=>window.sameEndPilotTest?.snapshot()?.joined===true,null,{timeout:60000})));
  await sharer.bringToFront();await sharer.click('#moments-start');
  await sharer.evaluate(()=>window.sameEndPilotTest.enableFixtureEditor()).catch(()=>{});
  const began=Date.now();
  for(let i=0;Date.now()-began<seconds*1000;i++){
    // The signed fixture allows sixteen transcript lines a session; chat carries on after that.
    if(i<16)await sharer.evaluate(([text,at])=>window.sameEndPilotTest.publishFixtureTranscript(text,at,at+6000),[lines[i%lines.length],i*7000]).catch(()=>{});
    if(i%3===2){await sharer.fill('#chat-input',`What a game this is, line ${i}`).catch(()=>{});await sharer.click('#chat-send').catch(()=>{})}
    await new Promise(r=>setTimeout(r,i<16?7000:4000));
  }
  await new Promise(r=>setTimeout(r,3000));
  for(const name of chosen)report.devices[name]={shape:DEVICES[name],...await pages[name].evaluate(()=>window.__feedSteady())};
  report.editorCalls=editorCalls;report.pageErrors=[...new Set(errors)];
  for(const name of chosen){const d=report.devices[name];assert(d.posts>0,`${name}: no posts reached the feed`);assert.deepEqual(d.flashes,[],`${name}: words left the feed and came back`)}
  assert.deepEqual(report.pageErrors,[]);
}catch(e){failure=String(e?.message||e).split('\n',1)[0].slice(0,300)}
finally{await browser?.close().catch(()=>{});await control?.close?.().catch?.(()=>{})}
report.passed=!failure;report.failure=failure??null;
const out=JSON.stringify(report,null,1);if(reportPath)await writeFile(reportPath,out+'\n',{flag:'wx',mode:0o600});
for(const [name,d] of Object.entries(report.devices))console.log(`${name}: ${d.posts} posts, ${d.sentences} passages watched, ${d.flashes.length} flashes, ${d.feedShrinks} feed shrinks, ${d.longFrames}/${d.frames} slow frames`);
console.log(report.passed?'PASS: no reader saw words vanish and return':'FAIL: '+failure);
process.exit(report.passed?0:1);

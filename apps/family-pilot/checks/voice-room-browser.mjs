// Talking in a room, through the ordinary controls (ADR-130): a host on a desktop, a guest on a phone and a second
// guest who never chooses Talk, on local loopback. Chrome's own pretend microphone supplies a test tone, so this
// checks that real sound travels over a real peer link and stops when muted. It records nothing and uses no provider.
// Run after npm run build. Set VOICE_ROOM_REPORT to a fresh private absolute path.
// VOICE_ROOM_SHOTS, an existing absolute folder, also keeps screenshots of each stage.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';
import {freshInvitation} from './fresh-invitation-browser.mjs';

const reportPath=process.env.VOICE_ROOM_REPORT,shots=process.env.VOICE_ROOM_SHOTS;
assert(reportPath?.startsWith('/'),'Set VOICE_ROOM_REPORT to an absolute private path');
assert(!shots||shots.startsWith('/'),'VOICE_ROOM_SHOTS must be an absolute folder');
const report={checks:{},passed:false};
const server=createControlServer({testMode:true,maxPeers:8,iceServers:[]});
let browser,stage='start',pages=[];
const timeout=Number(process.env.VOICE_ROOM_TIMEOUT)||30000,errors=[];
const at=name=>{stage=name;console.error(name)};
const bounded=(promise,ms=10000)=>Promise.race([promise,new Promise((_,reject)=>setTimeout(()=>reject(Error('cleanup timeout')),ms))]);
const shot=async(page,name)=>{if(shots)await page.screenshot({path:`${shots}/${name}.png`})};
const talk=page=>page.locator('#voice-talk');
const voice=page=>talk(page).getAttribute('data-voice');
// How loud the voices arriving on this page are, measured from the audio elements the page itself plays.
const heard=(page,ms=1200)=>page.evaluate(async ms=>{
 const elements=[...document.querySelectorAll('#voice-audio audio')].filter(a=>a.srcObject);
 if(!elements.length)return {voices:0,peak:0};
 const context=window.__voiceMeter??=new AudioContext();await context.resume();
 let peak=0;const nodes=elements.map(a=>{const source=context.createMediaStreamSource(a.srcObject),analyser=context.createAnalyser();analyser.fftSize=2048;source.connect(analyser);return {source,analyser}});
 const data=new Float32Array(2048),end=performance.now()+ms;
 while(performance.now()<end){for(const {analyser} of nodes){analyser.getFloatTimeDomainData(data);for(const v of data)peak=Math.max(peak,Math.abs(v))}await new Promise(r=>setTimeout(r,50))}
 for(const {source} of nodes)source.disconnect();
 return {voices:elements.length,peak,playing:elements.every(a=>!a.paused)};
},ms);
try{
 await new Promise((resolve,reject)=>server.server.once('error',reject).listen(0,'127.0.0.1',resolve));
 const origin=`http://127.0.0.1:${server.server.address().port}`;
 const launch=process.env.PILOT_BROWSER?{executablePath:process.env.PILOT_BROWSER}:{channel:'chrome'};
 browser=await chromium.launch({...launch,args:['--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required']});
 const newPage=async(options={},microphone=true)=>{
  const context=await browser.newContext({serviceWorkers:'block',locale:'en-GB',...options});
  if(microphone)await context.grantPermissions(['microphone'],{origin});
  const page=await context.newPage();page.setDefaultTimeout(timeout);pages.push(page);
  page.on('pageerror',error=>errors.push(String(error.message).split('\n')[0]));
  return page;
 };
 const desktop={viewport:{width:1280,height:800}},phone={viewport:{width:393,height:852},isMobile:true,hasTouch:true};
 const ready=page=>page.waitForFunction(()=>document.body.dataset.view==='room'&&!document.querySelector('#chat-send').disabled,null,{timeout});
 const join=async(page,link,nickname)=>{await page.goto(link);await ready(page);if(await page.locator('#chat-name').isVisible())await page.locator('#chat-name').fill(nickname)};

 at('Talk is not offered outside a room, and is in one');
 const host=await newPage(desktop);await host.goto(origin);
 assert(await talk(host).isHidden(),'No Talk button on Home');
 await host.locator('#entry-room-name').fill('Voice check');
 await host.locator('#start-chat').click();
 await host.waitForFunction(()=>document.querySelector('#invite-output')?.value);
 await ready(host);
 if(await host.locator('#chat-name').isVisible())await host.locator('#chat-name').fill('Errol');
 await talk(host).waitFor({state:'visible'});
 assert.equal(await host.locator('#voice-talk-label').textContent(),'Talk');assert.equal(await voice(host),'off');
 assert(await host.locator('#voice-leave').isHidden());assert(await host.locator('#voice-bar').isHidden());
 await shot(host,'1-host-talk-offered');
 report.checks.offeredOnlyInRoom=true;

 at('typed chat works before, during and after the call');
 await host.locator('#chat-text').fill('Typed before anyone talks');await host.locator('#chat-text').press('Enter');
 await host.locator('#chat-log .chat-text',{hasText:'Typed before anyone talks'}).waitFor();

 at('the host starts talking alone');
 await talk(host).click();
 await host.waitForFunction(()=>document.querySelector('#voice-talk').dataset.voice==='live',null,{timeout});
 assert.equal(await host.locator('#voice-talk-label').textContent(),'Mute');
 assert(await host.locator('#voice-leave').isVisible());
 assert.match(await host.locator('#voice-status').textContent(),/Nobody else is in the call yet/);
 report.checks.startsAlone=true;

 at('a guest on a phone sees the call and joins it');
 const ama=await newPage(phone);await join(ama,await freshInvitation(host),'Ama');
 await ama.waitForFunction(()=>document.querySelector('#voice-talk-label').textContent==='Talk · 1 in',null,{timeout});
 assert.equal((await heard(ama,300)).voices,0,'Nothing is heard before choosing Talk');
 await shot(ama,'2-phone-sees-call');
 await host.evaluate(()=>{const original=HTMLMediaElement.prototype.play;let rejectOnce=true;HTMLMediaElement.prototype.play=function(){if(rejectOnce&&this.parentElement?.id==='voice-audio'){rejectOnce=false;return Promise.reject(new DOMException('Blocked','NotAllowedError'))}return original.call(this)}});
 await talk(ama).click();
 for(const page of [host,ama])await page.waitForFunction(()=>document.querySelectorAll('#voice-people .voice-chip[data-voice=live]').length===2,null,{timeout});
 await ama.locator('#chat-text').fill('Typed while talking');await ama.locator('#chat-send').click();
 await host.locator('#chat-log .chat-text',{hasText:'Typed while talking'}).waitFor();
 await host.waitForFunction(()=>/In the call with Ama\./.test(document.querySelector('#voice-status').textContent),null,{timeout});
 assert.match(await ama.locator('#voice-status').textContent(),/In the call with (Errol|The host)\./);
 await host.locator('#voice-floating-controls button',{hasText:'Enable call sound'}).waitFor({state:'visible'});
 await host.locator('#voice-floating-controls button',{hasText:'Enable call sound'}).click();
 await host.locator('#voice-floating-controls button',{hasText:'Enable call sound'}).waitFor({state:'hidden'});
 await ama.locator('#tab-home').click();
 await ama.locator('#room-home-dialog').waitFor({state:'visible'});
 assert(await ama.locator('#voice-floating-controls').isVisible(),'microphone controls remain visible on Home');
 await ama.locator('#voice-floating-controls button',{hasText:'Mute'}).click();
 assert.match(await ama.locator('#voice-floating-controls').textContent(),/Microphone muted/);
 await ama.locator('#voice-floating-controls button',{hasText:'Unmute'}).click();
 await ama.locator('#home-return-room').click();
 const hostHears=await heard(host),amaHears=await heard(ama);
 assert.equal(hostHears.voices,1);assert.equal(amaHears.voices,1);
 assert(hostHears.peak>0.01&&amaHears.peak>0.01,'Sound travels both ways: '+JSON.stringify({hostHears,amaHears}));
 assert(hostHears.playing&&amaHears.playing);
 await shot(host,'3-host-in-call');await shot(ama,'4-phone-in-call');
 report.checks.soundBothWays={host:hostHears.peak,phone:amaHears.peak};

 at('mute stops the sound and shows on both sides; unmute brings it back');
 await talk(ama).click();
 await ama.waitForFunction(()=>document.querySelector('#voice-talk').dataset.voice==='muted',null,{timeout});
 assert.equal(await ama.locator('#voice-talk-label').textContent(),'Unmute');assert.equal(await talk(ama).getAttribute('aria-pressed'),'true');
 await host.waitForFunction(()=>document.querySelectorAll('#voice-people .voice-chip[data-voice=muted]').length===1,null,{timeout});
 await new Promise(r=>setTimeout(r,600));
 const muted=await heard(host);
 assert(muted.peak<0.005,'A muted microphone sends silence: '+JSON.stringify(muted));
 assert((await heard(ama)).peak>0.01,'The host can still be heard');
 await shot(ama,'5-phone-muted');
 await talk(ama).click();
 await ama.waitForFunction(()=>document.querySelector('#voice-talk').dataset.voice==='live',null,{timeout});
 await new Promise(r=>setTimeout(r,600));
 assert((await heard(host)).peak>0.01,'Unmuted, the guest is heard again');
 report.checks.muteAndUnmute=true;

 at('a second guest who never chooses Talk hears and sends nothing');
 const ben=await newPage(desktop,false);await join(ben,await freshInvitation(host),'Ben');
 await ben.waitForFunction(()=>document.querySelector('#voice-talk-label').textContent==='Talk · 2 in',null,{timeout});
 assert.equal((await heard(ben,300)).voices,0);
 assert.equal(await ben.evaluate(()=>document.querySelectorAll('#voice-audio audio').length),0);
 assert(await ben.locator('#voice-bar').isHidden());
 await ben.locator('#chat-text').fill('Typing only, thanks');await ben.locator('#chat-text').press('Enter');
 await host.locator('#chat-log .chat-text',{hasText:'Typing only, thanks'}).waitFor();
 assert.equal(await host.evaluate(()=>document.querySelectorAll('#voice-people .voice-chip').length),2,'The call is still the two who chose it');
 await shot(ben,'6-desktop-not-talking');
 report.checks.optInOnly=true;

 at('leaving ends the call for that person and frees the microphone');
 await ama.locator('#voice-leave').click();
 await ama.waitForFunction(()=>document.querySelector('#voice-talk').dataset.voice==='off',null,{timeout});
 await host.waitForFunction(()=>/Nobody else is in the call yet/.test(document.querySelector('#voice-status').textContent),null,{timeout});
 assert.equal(await host.evaluate(()=>document.querySelectorAll('#voice-audio audio').length),0);
 assert.equal(await ama.evaluate(()=>document.querySelectorAll('#voice-audio audio').length),0);
 await ama.waitForFunction(()=>document.querySelector('#voice-talk-label').textContent==='Talk · 1 in',null,{timeout});
 await host.locator('#chat-text').fill('Typed after the call');await host.locator('#chat-text').press('Enter');
 await ama.locator('#chat-log .chat-text',{hasText:'Typed after the call'}).waitFor();
 report.checks.leaveEndsCall=true;

 at('during a muted call on a phone, Home, Room and People stay tappable and the call controls stay reachable');
 // The Pixel retest of 4 December found the floating call bar over the centres of Room and People.
 await talk(ama).click();
 await ama.waitForFunction(()=>document.querySelector('#voice-talk').dataset.voice==='live',null,{timeout});
 await talk(ama).click();
 await ama.waitForFunction(()=>document.querySelector('#voice-talk').dataset.voice==='muted',null,{timeout});
 const navigation=page=>page.evaluate(()=>{
  const bar=document.querySelector('#voice-floating-controls'),shown=!bar.hidden&&getComputedStyle(bar).display!=='none',box=bar.getBoundingClientRect();
  const tabs=[...document.querySelectorAll('#se-tabs .se-tabs-row button')].map(button=>{const r=button.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
   return {name:button.textContent.trim().slice(0,6),reachable:hit===button||button.contains(hit),overlapped:shown&&!(box.right<=r.left||box.left>=r.right||box.bottom<=r.top||box.top>=r.bottom)}});
  const mute=[...bar.querySelectorAll('button')].find(b=>/mute/i.test(b.textContent)),m=mute?.getBoundingClientRect();
  const headingMute=document.querySelector('#voice-talk'),h=headingMute.getBoundingClientRect(),headingHit=document.elementFromPoint(h.left+h.width/2,h.top+h.height/2);
  const open=document.querySelector('#chat-open'),o=open&&!open.hidden?open.getBoundingClientRect():undefined,openHit=o&&document.elementFromPoint(o.left+o.width/2,o.top+o.height/2);
  return {shown,tabs,openChatReachable:!o||o.width===0||openHit===open||open.contains(openHit),floatingMuteReachable:!!m&&shown&&(el=>el===mute||mute.contains(el))(document.elementFromPoint(m.left+m.width/2,m.top+m.height/2)),
   headingMuteReachable:h.bottom>0&&h.top<innerHeight&&(headingHit===headingMute||headingMute.contains(headingHit)),inside:!shown||box.left>=0&&box.right<=innerWidth&&box.top>=0&&box.bottom<=innerHeight}});
 const checkNavigation=async label=>{
  const state=await navigation(ama);
  assert.equal(state.tabs.length,3,label);
  for(const tab of state.tabs)assert(tab.reachable&&!tab.overlapped,label+': '+JSON.stringify(state));
  assert(state.floatingMuteReachable||state.headingMuteReachable,label+': mute is reachable: '+JSON.stringify(state));
  assert(state.inside,label+': '+JSON.stringify(state));
  assert(state.openChatReachable,label+': the open-chat button is not covered: '+JSON.stringify(state));
  return state;
 };
 const top=await checkNavigation('chat heading in view');
 assert.equal(top.shown,false,'with the heading’s own Mute and Leave call on screen the floating copy is not shown as well');
 // Scroll the chat heading away, as when reading the feed: the floating controls appear, above the bar.
 await ama.evaluate(()=>{const filler=document.createElement('div');filler.id='voice-check-filler';filler.style.height='1600px';document.querySelector('#room-feed').append(filler);scrollTo(0,document.documentElement.scrollHeight)});
 await ama.waitForFunction(()=>!document.querySelector('#voice-floating-controls').hidden,null,{timeout});
 const scrolled=await checkNavigation('chat heading scrolled away');
 assert.equal(scrolled.shown,true);assert.equal(scrolled.floatingMuteReachable,true);
 await shot(ama,'7-phone-muted-navigation-clear');
 // With the keyboard open the visible area is shorter; the controls and the bar still do not meet.
 await ama.setViewportSize({width:393,height:520});await new Promise(r=>setTimeout(r,250));
 await checkNavigation('short viewport, as with the keyboard open');
 await ama.setViewportSize({width:393,height:852});
 await ama.evaluate(()=>{document.querySelector('#voice-check-filler')?.remove();scrollTo(0,0)});
 await ama.locator('#voice-floating-controls button',{hasText:'Leave call'}).click().catch(()=>ama.locator('#voice-leave').click());
 await ama.waitForFunction(()=>document.querySelector('#voice-talk').dataset.voice==='off',null,{timeout});
 report.checks.navigationClearDuringCall=true;

 at('the controls fit a phone and a narrow desktop column');
 for(const [page,name] of [[ama,'phone'],[host,'desktop']]){
  const fit=await page.evaluate(()=>{const head=document.querySelector('.chat-head').getBoundingClientRect(),button=document.querySelector('#voice-talk').getBoundingClientRect();
   return {inside:button.left>=head.left-1&&button.right<=head.right+1,height:button.height,overflow:document.documentElement.scrollWidth>innerWidth+1}});
  assert(fit.inside&&!fit.overflow,name+': '+JSON.stringify(fit));
  if(name==='phone')assert(fit.height>=44,'A phone gets a 44px target: '+fit.height);
 }
 report.checks.fits=true;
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

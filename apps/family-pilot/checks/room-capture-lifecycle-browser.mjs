import {clickChatPost} from './test-nickname.mjs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {createControlServer} from '../server.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';
import {publicAppAssets, allowedPublicRequest} from './public-app-assets.mjs';
import {startAutomaticClipCapture, disableAutomaticClipEnrichment, stopAutomaticClipCapture} from './automatic-clip-browser-fixture.mjs';

const {PILOT_BROWSER:executablePath, PILOT_VERSION:version, PILOT_REPORT:reportPath}=process.env;
assert(executablePath?.startsWith('/') && version && reportPath?.startsWith('/') && process.env.PILOT_PUBLIC !== '1');
const control=createControlServer({testMode:true,maxPeers:4,iceServers:[]});
const result={passed:false,steps:[],pageErrors:[],unexpectedRequests:0};
const title='Generated Same End capture '+randomUUID();
const cards='#room-timeline > li[data-entry-type="clip"]';
let owned, stage='setup';
function step(name){stage=name;console.log(name);}
function passed(){result.steps.push(stage);}
const wait=(page,fn,arg=null,timeout=20000)=>page.waitForFunction(fn,arg,{timeout,polling:100});

// Keep the real picker, tracks and peer connection. The two late-return cases
// hold the resolved picker promise to reproduce Stop or Leave happening first.
function observe(){
 const state=window.captureCheck={streams:[],clones:[],receivedFrames:0,pickCount:0};
 const actual=navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
 navigator.mediaDevices.getDisplayMedia=async options=>{
  state.pickCount++;
  const stream=await actual(options);
  state.streams.push(stream);
  if(state.hold)await new Promise(resolve=>state.release=resolve);
  return stream;
 };
 for(const type of [MediaStreamTrack,MediaStream]){
  const clone=type.prototype.clone;
  type.prototype.clone=function(){const copy=clone.call(this);state.clones.push(...(type===MediaStream?[...copy.getTracks()]:[copy]));return copy};
 }
 const observeChannel=channel=>channel.addEventListener('message',e=>{if(typeof e.data!=='string')state.receivedFrames++});
 window.RTCPeerConnection=new Proxy(RTCPeerConnection,{construct(target,args,newTarget){
  const pc=Reflect.construct(target,args,newTarget),create=pc.createDataChannel.bind(pc);
  pc.createDataChannel=(...args)=>{const ch=create(...args);observeChannel(ch);return ch};
  pc.addEventListener('datachannel',e=>observeChannel(e.channel));return pc;
 }});
 document.addEventListener('click',e=>{
  if(!e.target.closest('[data-action="play"]')||state.analyser||state.pickCount)return;
  const ctx=state.audio=new AudioContext(),analyser=state.analyser=ctx.createAnalyser();
  analyser.fftSize=4096;ctx.createMediaElementSource(document.querySelector('#clip-player')).connect(analyser);
  analyser.connect(ctx.destination);void ctx.resume();
 },{capture:true});
 window.clipTone=()=>{
  if(!state.analyser)return 0;
  const spectrum=new Float32Array(state.analyser.frequencyBinCount);state.analyser.getFloatFrequencyData(spectrum);
  const peak=Math.max(...spectrum);return peak> -55?spectrum.indexOf(peak)*state.audio.sampleRate/state.analyser.fftSize:0;
 };
}
try{
 await new Promise((ok,no)=>{control.server.once('error',no);control.server.listen(0,'127.0.0.1',ok)});
 const base='http://127.0.0.1:'+control.server.address().port+'/';
 const assets=await publicAppAssets({base});
 owned=await launchOwnedBrowser({executablePath,version,label:'room-capture-lifecycle',headless:false,
  autoplayPolicy:'document-user-activation-required',args:['--auto-select-tab-capture-source-by-title='+title,'--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns']});
 const hostContext=owned.browser.contexts()[0],guestContext=await owned.browser.newContext({viewport:{width:393,height:852}});
 const source=hostContext.pages()[0];
 await hostContext.addInitScript(observe);await guestContext.addInitScript(observe);
 const host=await hostContext.newPage(),guest=await guestContext.newPage();
 for(const page of [host,guest]){
  page.on('pageerror',error=>result.pageErrors.push(error.name));
  await page.route('**/*',async route=>{
   const request=route.request(),url=request.url();
   if(!/^https?:/.test(url)||allowedPublicRequest(assets,url,request.method(),request.headers()))return route.continue();
   result.unexpectedRequests++;return route.abort();
  });
  await page.goto(base);
 }
 await source.setContent('<title>'+title+'</title><button>Start fixture</button><canvas width="640" height="360"></canvas>');
 await source.evaluate(()=>document.querySelector('button').onclick=async()=>{
  const ctx=new AudioContext(),tone=ctx.createOscillator(),gain=ctx.createGain();tone.frequency.value=440;
  gain.gain.value=.12;tone.connect(gain).connect(ctx.destination);tone.start();await ctx.resume();
  const canvas=document.querySelector('canvas').getContext('2d');let x=0;
  setInterval(()=>{canvas.fillStyle='teal';canvas.fillRect(0,0,640,360);canvas.fillStyle='white';canvas.fillRect(x++%540,95,90,90)},50);
 });
 await source.bringToFront();await source.getByRole('button').click();
 step('Host and viewer join the room');
 await host.bringToFront();await host.locator('#start-chat').click();
 await wait(host,()=>!!document.querySelector('#invite-output').value);
 await guest.goto(await host.locator('#invite-output').inputValue());
 await wait(guest,()=>!document.querySelector('#chat-send').disabled&&document.querySelector('#chat-status')?.textContent.startsWith('1 chat connection'));
 const post=async(from,to,text)=>{await from.locator('#chat-text').fill(text);await clickChatPost(from);await to.getByText(text,{exact:false}).first().waitFor({state:'attached'})};
 await post(guest,host,'Fixture ready');passed();
 step('One picker starts automatic highlights');
 await disableAutomaticClipEnrichment(host);
 const began=Date.now();await startAutomaticClipCapture(host,'Generated picture and commentary');
 await host.locator('#room-controls > summary').click();
 await wait(host,()=>captureCheck.pickCount===1&&captureCheck.streams[0]?.getTracks().every(t=>t.readyState==='live'));
 await source.bringToFront();passed();
 step('Peer receives and plays the paced clip with its original tone');
 await host.locator(cards).first().waitFor({timeout:160000});result.elapsedToFirstCardMs=Date.now()-began;
 assert(result.elapsedToFirstCardMs>=119000);const play=guest.locator(cards+' [data-action="play"]').first();
 await play.waitFor({timeout:35000});await guest.bringToFront();await play.click();
 await wait(guest,()=>{const v=document.querySelector('#clip-player');return captureCheck.receivedFrames>0&&v.currentTime>.2&&!v.paused&&!v.muted&&v.getVideoPlaybackQuality().totalVideoFrames>4&&Math.abs(clipTone()-440)<25},null,35000);
 result.peerPlayback=await guest.evaluate(()=>({peakHz:clipTone(),frames:document.querySelector('#clip-player').getVideoPlaybackQuality().totalVideoFrames,receivedFrames:captureCheck.receivedFrames}));passed();
 const stopped=()=>wait(host,()=>captureCheck.streams.flatMap(s=>s.getTracks()).concat(captureCheck.clones).every(t=>t.readyState==='ended'));
 step('A browser-ended source can be selected again and stopped');
 await host.evaluate(()=>{const track=captureCheck.streams[0].getVideoTracks()[0];track.stop();track.dispatchEvent(new Event('ended'))});
 await stopped();await host.bringToFront();await host.locator('#capture-reselect').click();
 await wait(host,()=>captureCheck.pickCount===2&&captureCheck.streams[1]?.getVideoTracks()[0]?.readyState==='live');
 await host.getByRole('button',{name:'Stop sharing',exact:true}).waitFor();
 await stopAutomaticClipCapture(host);await stopped();await post(guest,host,'Still connected after Stop');passed();
 for(const action of ['Cancel sharing','Leave room']){
  step('Late picker result after '+action);
  await host.evaluate(()=>{captureCheck.hold=true;captureCheck.release=undefined});
  await host.bringToFront();await host.locator('#moments-start').click();
  await wait(host,()=>typeof captureCheck.release==='function');
  await host.getByRole('button',{name:action,exact:true}).click();
  await host.evaluate(()=>{captureCheck.hold=false;captureCheck.release()});await stopped();passed();
 }
 assert.deepEqual(result.pageErrors,[]);assert.equal(result.unexpectedRequests,0);result.passed=true;
}catch(error){result.failedAt=stage;result.reason=error.message.split('\n')[0].replace(/https?:\S+/g,'[url]').slice(0,220);}
finally{
 if(owned){result.browserClosed=(await owned.close()).passed;result.passed&&=result.browserClosed;}
 await control.close();
 await writeFile(reportPath,JSON.stringify(result,null,2)+'\n',{mode:0o600});
 console.log(JSON.stringify(result));if(!result.passed)process.exitCode=1;
}

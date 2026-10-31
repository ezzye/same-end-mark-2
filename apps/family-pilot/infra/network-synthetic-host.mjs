// Private, time-limited synthetic host for authorized real-device tests.
// Serves the short-lived viewer invitation only over a mode-600 local socket.
import {readFile,chmod,unlink} from 'node:fs/promises';
import net from 'node:net';
import {chromium} from 'playwright';
process.umask(0o077);
const state=JSON.parse(await readFile('.local/pilot/deployment.json','utf8'));
const base=state.find(x=>x.OutputKey==='FrontendUrl').OutputValue;
const secret=(await readFile('.local/pilot/host-secret.txt','utf8')).trim();
const invitationPath='.local/pilot/temporary-invite.sock',statusPath='.local/pilot/temporary-status.sock';
const duration=Math.min(900,Math.max(120,Number(process.env.PILOT_HOST_SECONDS||600)));
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:['--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
let stopping=false,ipc,statusIpc;for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{stopping=true});
try{
 const page=await browser.newPage({viewport:{width:1280,height:800}});
 await page.addInitScript(()=>{navigator.mediaDevices.getDisplayMedia=async()=>{const c=document.createElement('canvas');c.width=640;c.height=360;const g=c.getContext('2d');let i=0;setInterval(()=>{g.fillStyle='#12372c';g.fillRect(0,0,640,360);g.fillStyle='#f2bc42';g.fillRect((i++*7)%580,100,60,60)},50);const a=new AudioContext({sampleRate:48000}),o=a.createOscillator(),gain=a.createGain(),d=a.createMediaStreamDestination();o.frequency.value=440;gain.gain.value=.2;o.connect(gain);gain.connect(d);o.start();await a.resume();const s=c.captureStream(20);s.addTrack(d.stream.getAudioTracks()[0]);return s;};});
 const url=new URL(base);url.hash=new URLSearchParams({host:secret}).toString();await page.goto(url.href);await page.locator('#start').click();await page.waitForFunction(()=>Boolean(document.querySelector('#invite-output').value),null,{timeout:30000});
 const invitation=await page.locator('#invite-output').inputValue();await unlink(invitationPath).catch(()=>{});ipc=net.createServer(socket=>socket.end(invitation));await new Promise((resolve,reject)=>{ipc.once('error',reject);ipc.listen(invitationPath,resolve)});await chmod(invitationPath,0o600);
 await unlink(statusPath).catch(()=>{});statusIpc=net.createServer(socket=>{void page.evaluate(()=>{const s=JSON.parse(document.querySelector('#diagnostics').textContent),p=s.peerStats||{},known=['The room connection closed','Signal from an unknown participant','peer closed','peer timeout','signalling failed','control closed','Control request rejected'];return {joined:s.joined,publisherState:s.publisherState,peers:s.peers,peerEvents:s.peerEvents,lastControlError:s.lastControlError,errorKinds:(s.errors||[]).map(x=>known.includes(x)?x:'other'),pcCreated:p.pcCreated,channels:p.channels,bytesSent:p.bytesSent,bytesReceived:p.bytesReceived,objectsServed:p.objectsServed,cacheBytes:p.cacheBytes};}).then(v=>socket.end(JSON.stringify(v))).catch(()=>socket.end('{}'))});await new Promise((resolve,reject)=>{statusIpc.once('error',reject);statusIpc.listen(statusPath,resolve)});await chmod(statusPath,0o600);console.log('SYNTHETIC_HOST_READY');
 const deadline=Date.now()+duration*1000;while(!stopping&&Date.now()<deadline)await new Promise(r=>setTimeout(r,1000));
 await page.locator('#stop').click().catch(()=>{});
}catch{console.error('Synthetic host failed');process.exitCode=1;}
finally{ipc?.close();statusIpc?.close();await unlink(invitationPath).catch(()=>{});await unlink(statusPath).catch(()=>{});await browser.close();console.log('SYNTHETIC_HOST_CLOSED');}

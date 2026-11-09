import {OWNED_RESOURCE_INPUTS} from './owned-resource-inputs.mjs';
// Controlled same-Mac video-transfer delay; not a physical 5G bandwidth test.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile,writeFile,realpath,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
const root=await realpath(process.env.APP_ROOT||'');
assert.equal(await realpath(process.cwd()),root);
const mode=process.env.EXPECT;
assert(['baseline','recovery'].includes(mode));
const executablePath=process.env.PILOT_BROWSER,version=process.env.PILOT_VERSION;
assert(executablePath?.startsWith('/')&&version);
const reportPath=process.env.PILOT_REPORT||`/private/tmp/same-end-preview-recovery-${mode}-${randomUUID()}.json`;
const {createControlServer}=await import(pathToFileURL(join(root,'server.mjs')));
const {launchOwnedBrowser}=await import(pathToFileURL(join(root,'checks/owned-browser.mjs')));
const sourceFiles=(await readdir(join(root,'src'),{recursive:true})).filter(name=>name.endsWith('.ts')).map(name=>'src/'+name);
const files=[...sourceFiles,'server.mjs','protocol-v2.mjs','package-lock.json','dist/app.js','index.html',...OWNED_RESOURCE_INPUTS,'checks/owned-browser-safety.mjs','checks/owned-process-native.c','checks/owned-process-native-state.mjs',fileURLToPath(import.meta.url),executablePath,process.execPath];
const hashes=async()=>Object.fromEntries(await Promise.all(files.map(async name=>[name,createHash('sha256').update(await readFile(name.startsWith('/')?name:join(root,name))).digest('hex')])));
const before=await hashes(),control=createControlServer({testMode:true,maxPeers:8,iceServers:[]});
let owned,audit,failure,stage='setup';const contexts=[],pages=[],errors=[],observations=[];
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const bounded=async(p,ms=15000)=>{let t;try{return await Promise.race([p,new Promise((_,reject)=>{t=setTimeout(()=>reject(Error('Deadline exceeded')),ms)})])}finally{clearTimeout(t)}};
async function sample(viewer){return viewer.evaluate(()=>{const d=window.sameEndPilotTest.snapshot(),v=document.querySelector('#player'),a=document.querySelector('audio[data-role="independent-audio"]');return {frames:d.presentedFrames,videoTime:v.currentTime,audioTime:a?.currentTime??0,audioPaused:a?.paused??true,videoPaused:v.paused,buffer:d.bufferedSeconds,muxedObjects:d.peerStats['muxed.objectsVerified']??0,audioObjects:d.peerStats['audio.objectsVerified']??0,ws:window.pictureProbe.sockets.length,connected:window.pictureProbe.pcs.filter(pc=>pc.connectionState==='connected').length,sourceSequence:window.pictureProbe.sequence,sourceHeads:window.pictureProbe.heads,errorCount:d.errors.length}})}
try{
 await bounded(new Promise((resolve,reject)=>{control.server.once('error',reject);control.server.listen(0,'127.0.0.1',resolve)}));
 owned=await launchOwnedBrowser({executablePath,version,label:'preview-picture-recovery',args:['--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
 const hostContext=await owned.browser.newContext(),viewerContext=await owned.browser.newContext();contexts.push(hostContext,viewerContext);
 await hostContext.addInitScript(()=>{
  const send=RTCDataChannel.prototype.send,channels=new Set(),queues=new Set();let originals=new Set(),delayed=0;
  const seen=new WeakMap();
  RTCDataChannel.prototype.send=function(data){
   if(!this.label.startsWith('v2-muxed-slot-'))return Reflect.apply(send,this,[data]);
   channels.add(this);
   const bytes=data instanceof ArrayBuffer?new Uint8Array(data):ArrayBuffer.isView(data)?new Uint8Array(data.buffer,data.byteOffset,data.byteLength):undefined;
   if(!originals.has(this)||!bytes||bytes.length<5)return Reflect.apply(send,this,[data]);
   const generation=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(0);
   let transfers=seen.get(this);if(!transfers){transfers=new Map();seen.set(this,transfers)}
   let queue=transfers.get(generation);
   if(!queue){queue={channel:this,ready:false,frames:[],timer:undefined};transfers.set(generation,queue);queues.add(queue);delayed++;
    queue.flush=()=>{clearTimeout(queue.timer);queue.ready=true;queues.delete(queue);for(const frame of queue.frames.splice(0))if(queue.channel.readyState==='open')Reflect.apply(send,queue.channel,[frame]);};
    queue.timer=setTimeout(queue.flush,9000);
   }
   if(queue.ready){queue.ready=false;queues.add(queue);queue.timer=setTimeout(queue.flush,9000);}
   queue.frames.push(bytes.slice());
  };
  window.pictureFault={arm:()=>{originals=new Set(channels);return originals.size},release:()=>{originals.clear();for(const q of [...queues])q.flush()},stats:()=>({delayed,pending:queues.size})};
 });
 await viewerContext.addInitScript(()=>{
  const probe=window.pictureProbe={sockets:[],pcs:[],sequence:0,heads:0};
  window.WebSocket=new Proxy(WebSocket,{construct(target,args,newTarget){const ws=Reflect.construct(target,args,newTarget);probe.sockets.push(ws);ws.addEventListener('message',event=>{try{const m=JSON.parse(event.data);if(m.type==='head'){probe.heads++;const n=m.head?.tracks?.muxed?.media?.at(-1)?.sequence;if(Number.isSafeInteger(n))probe.sequence=n}}catch{}});return ws}});
  window.RTCPeerConnection=new Proxy(RTCPeerConnection,{construct(target,args,newTarget){const pc=Reflect.construct(target,args,newTarget);probe.pcs.push(pc);return pc}});
 });
 const host=await hostContext.newPage(),viewer=await viewerContext.newPage();pages.push(host,viewer);
 for(const p of pages){p.on('pageerror',error=>errors.push(error.name));await p.goto(`http://127.0.0.1:${control.server.address().port}/`);await p.waitForFunction(()=>!!window.sameEndPilotTest)}
 stage='established-playback';const {inviteUrl}=await host.evaluate(()=>window.sameEndPilotTest.createAndPublish({independentAudio:true}));
 await viewer.fill('#invite-input',inviteUrl);await viewer.uncheck('#forwarding');await viewer.click('#join');await viewer.click('#play');
 await viewer.waitForFunction(()=>window.sameEndPilotTest.snapshot().presentedFrames>30,null,{timeout:45000});
 const initial=await sample(viewer);await wait(1500);const established=await sample(viewer);assert(established.frames>initial.frames&&established.audioTime>initial.audioTime+.5);
 stage='muxed-delay';assert(await host.evaluate(()=>window.pictureFault.arm())>0);
 let anchor=await sample(viewer),anchorAt=Date.now(),plateau;
 const deadline=Date.now()+18000;
 while(Date.now()<deadline){await wait(500);const s=await sample(viewer);if(s.frames>anchor.frames){anchor=s;anchorAt=Date.now()}else if(Date.now()-anchorAt>=2000&&s.audioTime>anchor.audioTime+1.5){plateau=s;break}}
 assert(plateau,'picture plateau with audio advance');observations.push({stage:'plateau',...plateau});
 assert.equal(plateau.connected,2,'plateau retains both peer lanes');
 assert(plateau.sourceSequence>established.sourceSequence,'source advances during plateau');
 assert.equal(plateau.errorCount,0,'plateau has no reported lane errors');
 assert(!plateau.audioPaused&&!plateau.videoPaused,'plateau preserves native play intent');
 if(mode==='baseline'){
  stage='baseline-remains-stalled';await wait(18000);const last=await sample(viewer);observations.push({stage:'baseline-later',...last});
  assert.equal(last.ws,initial.ws,'baseline no fresh viewer');assert.equal(last.frames,plateau.frames,'baseline picture remains stalled');assert(last.audioTime>plateau.audioTime+10,'sound clock advances');assert(last.connected===2,'both transport lanes remain connected');assert(last.sourceSequence>plateau.sourceSequence,'signed source keeps publishing');
 }else{
  stage='automatic-rejoin';await viewer.waitForFunction(n=>window.pictureProbe.sockets.length>n,initial.ws,{timeout:25000});
  await viewer.waitForFunction(()=>window.sameEndPilotTest.snapshot().presentedFrames>20,null,{timeout:45000});
  const fresh=await sample(viewer);await wait(2500);const last=await sample(viewer);observations.push({stage:'fresh-viewer',...fresh},{stage:'recovered',...last});
  assert(last.frames>fresh.frames,'fresh picture advances');assert(last.audioTime>fresh.audioTime+1,'fresh sound clock advances');assert(last.muxedObjects>fresh.muxedObjects,'fresh verified picture objects');assert.equal(last.errorCount,0,'recovered viewer errors');assert.equal(await viewer.locator('#forwarding').isChecked(),false,'forwarding preserved');
  const sockets=last.ws;await host.evaluate(()=>window.pictureFault.release());await wait(5000);assert.equal((await sample(viewer)).ws,sockets,'healthy recovery does not reconnect again');
 }
 stage='cleanup';await host.evaluate(()=>window.pictureFault.release());assert.deepEqual(errors,[]);
}catch(error){const safe=['picture plateau with audio advance','plateau retains both peer lanes','source advances during plateau','plateau has no reported lane errors','plateau preserves native play intent','baseline no fresh viewer','baseline picture remains stalled','sound clock advances','both transport lanes remain connected','signed source keeps publishing','fresh picture advances','fresh sound clock advances','fresh verified picture objects','recovered viewer errors','forwarding preserved','healthy recovery does not reconnect again'];failure={stage,name:error.name,reason:safe.includes(error.message.split('\n')[0])?error.message.split('\n')[0]:'Controlled check failed; private inputs omitted'};process.exitCode=1}
finally{
 if(pages[0])await bounded(pages[0].evaluate(()=>window.pictureFault?.release())).catch(()=>errors.push('fault-cleanup'));
 for(const p of pages)if(!p.isClosed())await bounded(p.evaluate(()=>window.sameEndPilotTest?.leave())).catch(()=>errors.push('room-cleanup'));
 for(const c of contexts)await bounded(c.close()).catch(()=>errors.push('context-cleanup'));
 if(owned)audit=await owned.close().catch(()=>undefined);
 await bounded(new Promise(resolve=>control.server.close(resolve))).catch(()=>errors.push('server-cleanup'));
}
const after=await hashes(),unchanged=JSON.stringify(before)===JSON.stringify(after);
const report={passed:!failure&&errors.length===0&&audit?.passed&&unchanged,mode,scope:'two Chrome contexts on one Mac; generated media; 9-second ordered wire-response burst delay on original muxed channels only',observations,failure,errors,audit,inputsUnchanged:unchanged,before,after,soundInterruptionDuringRejoin:'possible; not a continuity claim',separateNetworks:false,physicalAudibility:false};
await writeFile(reportPath,JSON.stringify(report,null,2)+'\n',{mode:0o600});console.log(JSON.stringify({passed:report.passed,mode,failure,errors,inputsUnchanged:unchanged,normalCleanup:audit?.passed,reportPath}));if(!report.passed)process.exitCode=1;

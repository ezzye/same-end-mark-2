import {OWNED_RESOURCE_INPUTS} from './owned-resource-inputs.mjs';
// Owned-browser acceptance with one generated tab and 440 Hz tone. No programme capture.
// Run from apps/family-pilot with PILOT_BROWSER, exact PILOT_VERSION and a fresh
// absolute PILOT_REPORT. PILOT_PUBLIC=1 also requires private PILOT_DEPLOYMENT_FILE
// and PILOT_SECRET_FILE paths. Root owns browser execution; this script never publishes.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile,readdir} from 'node:fs/promises';
import {build} from 'esbuild';
import {createControlServer} from '../server.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';
const executablePath=process.env.PILOT_BROWSER,version=process.env.PILOT_VERSION,reportPath=process.env.PILOT_REPORT,publicMode=process.env.PILOT_PUBLIC==='1';
assert(executablePath?.startsWith('/')&&version&&reportPath?.startsWith('/'));
const hash=b=>createHash('sha256').update(b).digest('hex');
const walk=async dir=>(await readdir(dir,{recursive:true,withFileTypes:true})).filter(x=>x.isFile()).map(x=>(x.parentPath||x.path)+'/'+x.name);
const files=[...new Set([...await walk('src'),...await walk('dist'),...(await readdir('.')).filter(n=>n.endsWith('.mjs')||n.endsWith('.mts')),'infra/aws-control.mjs','index.html','package-lock.json','checks/audio-storage-browser.mjs',...OWNED_RESOURCE_INPUTS,'checks/owned-browser-safety.mjs','checks/owned-process-native.c','checks/owned-process-native-state.mjs',executablePath,process.execPath])];
const hashes=async()=>Object.fromEntries(await Promise.all(files.map(async f=>[f,hash(await readFile(f))]))),before=await hashes();
const inspector=await build({stdin:{contents:`import {Input,BlobSource,MP4} from 'mediabunny';import {verifyObjectBytes} from './src/object-integrity';import {validateClipCard,validateClipManifest} from './src/clip-contract';window.audioFixtureInspect=async blob=>{const input=new Input({source:new BlobSource(blob),formats:[MP4]});try{const videos=await input.getVideoTracks(),tracks=await input.getAudioTracks(),codec=tracks.length===1?await tracks[0].getCodecParameterString():null;const data=await blob.arrayBuffer(),offline=new OfflineAudioContext(1,48000,48000),decoded=await offline.decodeAudioData(data.slice(0));let sum=0,count=0;for(let c=0;c<decoded.numberOfChannels;c++){const values=decoded.getChannelData(c);for(const x of values){sum+=x*x;count++}}return {videos:videos.length,audios:tracks.length,codec,bytes:blob.size,rms:Math.sqrt(sum/count),sha256:[...new Uint8Array(await crypto.subtle.digest('SHA-256',data))].map(x=>x.toString(16).padStart(2,'0')).join('')}}finally{input.dispose()}};
window.storageFixtureProof=async parent=>{
 const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('same-end-temporary-clips-v1');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)}),ns=JSON.stringify([parent.roomId,parent.sourceKey]);
 const request=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
 const completion=tx=>new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error)});
 try{
  const first=db.transaction(['clips-v2','parts-v2'],'readonly'),firstDone=completion(first),hPromise=request(first.objectStore('clips-v2').get([ns,parent.clipId])),mPromise=request(first.objectStore('parts-v2').get([ns,parent.clipId,0]));
  const [header,mrow]=await Promise.all([hPromise,mPromise]);await firstDone;
  if(!header||!mrow||!(mrow.data instanceof Blob)||header.id!==parent.clipId||header.card.signature!==parent.signature)throw Error('Missing or changed disk header');
  validateClipCard(header.card,parent.roomId,parent.sourceKey);const manifestBytes=new Uint8Array(await mrow.data.arrayBuffer());
  if(JSON.stringify(mrow.descriptor)!==JSON.stringify(parent.manifest)||!await verifyObjectBytes(manifestBytes,parent.manifest))throw Error('Disk manifest integrity failed');
  const manifest=validateClipManifest(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(manifestBytes)),parent);
  const next=db.transaction(['clips-v2','parts-v2'],'readonly'),nextDone=completion(next),again=request(next.objectStore('clips-v2').get([ns,parent.clipId])),rows=manifest.objects.map((_,i)=>request(next.objectStore('parts-v2').get([ns,parent.clipId,i+1])));
  const [headerAgain,parts]=await Promise.all([again,Promise.all(rows)]);await nextDone;if(!headerAgain||headerAgain.writeId!==header.writeId)throw Error('Disk generation changed');
  for(let i=0;i<parts.length;i++){const row=parts[i],descriptor=manifest.objects[i];if(!row||!(row.data instanceof Blob)||JSON.stringify(row.descriptor)!==JSON.stringify(descriptor)||!await verifyObjectBytes(new Uint8Array(await row.data.arrayBuffer()),descriptor))throw Error('Disk part integrity failed')}
  return {headerId:header.id,manifestHash:parent.manifest.infoHash,videoHashes:[parent.manifest.infoHash,...manifest.objects.map(x=>x.infoHash)],verifiedParts:parts.length+1};
 }finally{db.close()}
};`,resolveDir:process.cwd(),sourcefile:'audio-inspect.ts',loader:'ts'},bundle:true,platform:'browser',format:'iife',write:false});
const bundleHash=hash(inspector.outputFiles[0].contents),control=publicMode?undefined:createControlServer({testMode:true,maxPeers:8,iceServers:[]});
const contexts=[],pages=[],checks={},observations={},errors=[],failureStates=[];let owned,audit,stage='setup',failure;
const bounded=async(p,ms=20000)=>{let t;try{return await Promise.race([p,new Promise((_,reject)=>{t=setTimeout(()=>reject(Error('deadline exceeded')),ms)})])}finally{clearTimeout(t)}};
const clean=x=>String(x||'').split(/[\r\n]/,1)[0].replace(/(?:https?|wss?):\/\/[^\s)]+/gi,'[URL]').replace(/\b[A-Za-z0-9_-]{43,}\b/g,'[redacted]').slice(0,200);
const ready=(p,n=1)=>p.waitForFunction(n=>document.querySelector('#chat-status')?.textContent.startsWith(n+' chat connection')&&!document.querySelector('#chat-send')?.disabled,n,{timeout:30000});
try{
 let base,secret;
 if(control){
  await bounded(new Promise((resolve,reject)=>{control.server.once('error',reject);control.server.listen(0,'127.0.0.1',resolve)}));base=`http://127.0.0.1:${control.server.address().port}/`;
 }else{
  const outputs=JSON.parse(await readFile(process.env.PILOT_DEPLOYMENT_FILE,'utf8'));
  base=Array.isArray(outputs)?outputs.find(x=>x.OutputKey==='FrontendUrl')?.OutputValue:outputs.FrontendUrl;
  secret=(await readFile(process.env.PILOT_SECRET_FILE,'utf8')).trim();assert.equal(new URL(base).protocol,'https:');assert(secret);
  for(const [path,file] of [['/','index.html'],['/app.js','dist/app.js']]){const r=await bounded(fetch(new URL(path,base),{redirect:'error'}));assert(r.ok);assert.equal(hash(Buffer.from(await r.arrayBuffer())),hash(await readFile(file)),'served asset differs from reviewed release')}
 }
 const title='Same End Audio Cards Generated Fixture 20261105';
 owned=await launchOwnedBrowser({executablePath,version,label:'audio-storage',autoplayPolicy:'document-user-activation-required',args:[`--auto-select-tab-capture-source-by-title=${title}`]});
 async function createPage(index){
  const ctx=await owned.browser.newContext(index===1?{viewport:{width:375,height:812},isMobile:true,hasTouch:true}:{viewport:{width:1200,height:900}});contexts.push(ctx);
  await ctx.route(new URL('/audio-fixture-inspect.js',base).href,route=>route.fulfill({status:200,contentType:'text/javascript',body:Buffer.from(inspector.outputFiles[0].contents)}));
  await ctx.addInitScript(()=>{
   const p=window.audioProbe={cacheMaps:new Set(),rejections:[],rejectionCount:0,busyRejectionCount:0,captures:[],clones:[],microphone:0,urls:[],revoked:[],cards:[],requests:[],socketPrivate:0,listenClicks:[],audioPlays:[],sockets:[]};
   // Observe handled promise rejections without changing their fulfillment,
   // rejection, callback receiver, or returned value. Retain bounded safe text.
   const nativeThen=Promise.prototype.then;
   Promise.prototype.then=function(onFulfilled,onRejected){
    const observe=typeof onRejected!=='function'?onRejected:function(reason){
     try{p.rejectionCount++;const message=String(reason?.message||reason||'').split(/[\r\n]/,1)[0].replace(/(?:https?|wss?):\/\/[^\s)]+/gi,'[URL]').replace(/\b[A-Za-z0-9_-]{43,}\b/g,'[redacted]').slice(0,180);if(/another clip operation is in progress/i.test(message))p.busyRejectionCount++;if(p.rejections.length<64)p.rejections.push({name:String(reason?.name||'Error').slice(0,40),message})}catch{/* Probe must never affect promise semantics. */}
     return Reflect.apply(onRejected,this,[reason]);
    };
    return Reflect.apply(nativeThen,this,[onFulfilled,observe]);
   };
   // Capture map references only; inspect their live contents later, after deletes.
   const mapSet=Map.prototype.set;
   Map.prototype.set=function(key,value){const result=Reflect.apply(mapSet,this,[key,value]);if(typeof key==='string'&&/^[a-f0-9]{40}$/.test(key)&&value?.descriptor?.infoHash===key&&value.bytes instanceof Uint8Array&&value.info instanceof Uint8Array&&value.hashes instanceof Uint8Array&&typeof value.touched==='number')p.cacheMaps.add(this);return result};
   const clone=MediaStreamTrack.prototype.clone,streamClone=MediaStream.prototype.clone;
   MediaStreamTrack.prototype.clone=function(){const t=Reflect.apply(clone,this,[]);p.clones.push(t);return t};
   MediaStream.prototype.clone=function(){const s=Reflect.apply(streamClone,this,[]);p.clones.push(...s.getTracks());return s};
   if(navigator.mediaDevices){const display=navigator.mediaDevices.getDisplayMedia?.bind(navigator.mediaDevices);if(display)navigator.mediaDevices.getDisplayMedia=async options=>{const s=await display(options);p.captures.push(s);return s};navigator.mediaDevices.getUserMedia=async()=>{p.microphone++;throw Error('No microphone in fixture')}}
   const make=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);URL.createObjectURL=x=>{const u=make(x);if(x instanceof Blob)p.urls.push({url:u,type:x.type,size:x.size,blob:x});return u};URL.revokeObjectURL=u=>{p.revoked.push(u);return revoke(u)};
   const PC=RTCPeerConnection,send=RTCDataChannel.prototype.send,WS=WebSocket,wsSend=WS.prototype.send;
   const attach=ch=>ch.addEventListener('message',event=>{if(typeof event.data!=='string')return;try{const m=JSON.parse(event.data);if(m.type==='clip-card'||m.type==='clip-audio-asset-card')p.cards.push(m)}catch{}});
   RTCDataChannel.prototype.send=function(data){if(typeof data==='string')try{const m=JSON.parse(data);if((m.op==='META_REQ'||m.op==='OPEN')&&m.hash)p.requests.push({op:m.op,hash:m.hash})}catch{}return Reflect.apply(send,this,[data])};
   window.RTCPeerConnection=new Proxy(PC,{construct(target,args,newTarget){const pc=Reflect.construct(target,args,newTarget),create=pc.createDataChannel.bind(pc);pc.createDataChannel=(...args)=>{const ch=create(...args);attach(ch);return ch};pc.addEventListener('datachannel',e=>attach(e.channel));return pc}});
   WS.prototype.send=function(data){if(typeof data==='string'&&/audio-fixture-private|clip-audio-asset-card|clip-card/.test(data))p.socketPrivate++;return Reflect.apply(wsSend,this,[data])};
   window.WebSocket=new Proxy(WS,{construct(target,args,newTarget){const ws=Reflect.construct(target,args,newTarget);p.sockets.push(ws);return ws}});
   document.addEventListener('click',event=>{if(event.target.closest?.('[data-action="listen"],#audio-resume'))p.listenClicks.push({trusted:event.isTrusted,at:Date.now()})},true);
   const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){if(this.id==='clip-audio-player')p.audioPlays.push(Date.now());return Reflect.apply(play,this,[])};
  });
  const p=await ctx.newPage();pages.push(p);p.on('pageerror',e=>errors.push('pageerror:'+clean(e.message)));p.on('request',r=>{const u=new URL(r.url());if(!['http:','https:'].includes(u.protocol))return;if(u.origin!==new URL(base).origin||u.search||!['/','/app.js','/api/config','/api/rooms','/api/socket-ticket','/audio-fixture-inspect.js'].includes(u.pathname))errors.push('unexpected-http');if((r.postData()||'').includes('audio-fixture-private'))errors.push('private-marker-in-http')});const url=new URL(base);if(index===0&&secret)url.hash=new URLSearchParams({host:secret}).toString();await p.goto(url.href);await p.waitForFunction(()=>!document.querySelector('#start-chat').disabled);return p;
 }
 const host=await createPage(0),viewer=await createPage(1);
 const source=await contexts[0].newPage();await source.setContent(`<!doctype html><title>${title}</title><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#173b31}canvas{position:fixed;inset:0;width:100vw;height:100vh;object-fit:contain}button{position:fixed;z-index:1;top:12px;left:12px}</style><button>Start generated tone</button><canvas width="640" height="360"></canvas><script>const c=document.querySelector('canvas').getContext('2d');let n=0;setInterval(()=>{c.fillStyle='#173b31';c.fillRect(0,0,640,360);c.fillStyle='#ffd658';c.fillRect((n++*11)%560,100,80,80)},50);document.querySelector('button').onclick=async e=>{e.currentTarget.hidden=true;window.audio=new AudioContext();const o=audio.createOscillator(),g=audio.createGain();o.frequency.value=440;g.gain.value=.12;o.connect(g).connect(audio.destination);o.start();await audio.resume()}</script>`);await source.click('button');await source.waitForFunction(()=>audio.state==='running');
 stage='room';await host.click('#start-chat');await host.waitForFunction(()=>!!document.querySelector('#invite-output').value);const invite=await host.locator('#invite-output').inputValue();
 await viewer.fill('#invite-input',invite);await viewer.getByText('Data preferences',{exact:true}).first().click();await viewer.uncheck('#join-video-auto');await viewer.uncheck('#join-pictures-auto');await viewer.getByText('Sharing preferences',{exact:true}).click();await viewer.check('#forwarding');await viewer.click('#join');await Promise.all([ready(host),ready(viewer)]);
 // This isolated media regression explicitly opts out before capture; it does not test defaults.
 await host.click('#clip-ai-options > summary');for(const id of ['commentary-opt-in','clip-caption-opt-in','transcript-opt-in'])await host.uncheck('#'+id);
 assert.equal(await viewer.locator('#stream-video-auto').isChecked(),false);assert.equal(await viewer.locator('#clip-pictures-auto').isChecked(),false);assert(await host.locator('#clip-audio-opt-in').isChecked());for(const id of ['transcript-opt-in','commentary-opt-in','clip-caption-opt-in'])assert(!(await host.locator('#'+id).isChecked()));checks.explicitViewerChoicesAndConsent=true;
 stage='host-storage-opt-in';await host.click('#viewing-options > summary');await host.click('#clip-storage > summary');await host.check('#clip-storage-opt-in');await host.waitForFunction(()=>JSON.parse(document.querySelector('#diagnostics').textContent).clipStats?.storageEnabled,null,{timeout:30000});assert(await host.locator('#clip-audio-opt-in').isChecked());assert(await host.locator('#clip-still-opt-in').isChecked());checks.hostStorageEnabledWithAudio=true;
 stage='capture';await owned.checkpoint('before-generated-audio-capture');await host.bringToFront();await host.click('#moments-start');await host.waitForFunction(()=>audioProbe.captures.length===1&&audioProbe.captures[0].getVideoTracks().some(t=>t.readyState==='live')&&audioProbe.captures[0].getAudioTracks().some(t=>t.readyState==='live'),null,{timeout:30000});
 await Promise.race([
  viewer.waitForFunction(()=>{const row=document.querySelector('li[data-entry-type="audio"]'),b=row?.querySelector('[data-action="listen"]');return !!row&&b?.getAttribute('aria-disabled')==='false'},null,{timeout:60000}),
  host.waitForFunction(()=>/clip audio unavailable/i.test(document.querySelector('#clip-audio-source-status')?.textContent||''),null,{timeout:60000}).then(()=>{throw Error('Host reported clip audio unavailable')})
 ]);
 const id=await viewer.locator('li[data-entry-type="audio"]').first().getAttribute('data-parent-clip-id');assert(id);
 await viewer.waitForFunction(id=>audioProbe.cards.some(c=>c.type==='clip-card'&&c.clipId===id)&&audioProbe.cards.some(c=>c.type==='clip-audio-asset-card'&&c.clipId===id),id,{timeout:20000});
 const parent=await viewer.evaluate(id=>audioProbe.cards.find(c=>c.type==='clip-card'&&c.clipId===id),id);
 const signed=await viewer.evaluate(id=>{const a=audioProbe.cards.find(c=>c.type==='clip-audio-asset-card'&&c.clipId===id),v=audioProbe.cards.find(c=>c.type==='clip-card'&&c.clipId===id);return {audioHash:a.audioDescriptor.infoHash,audioSha:a.audioDescriptor.sha256,audioBytes:a.audioDescriptor.lengthBytes,parentBytes:v.totalBytes,parentManifest:v.manifest.infoHash}},id);
 assert(signed.audioBytes>0&&signed.audioBytes<signed.parentBytes);assert.equal(await viewer.evaluate(()=>audioProbe.requests.length),0);checks.audioCardBeforeMediaDownload=true;
 stage='disk-and-live-cache';
 await host.addScriptTag({url:new URL('/audio-fixture-inspect.js',base).href});
 const diskProof=await host.evaluate(parent=>window.storageFixtureProof(parent),parent);
 assert.equal(diskProof.headerId,parent.clipId);assert.equal(diskProof.manifestHash,signed.parentManifest);assert(diskProof.videoHashes.length>=2);assert(diskProof.verifiedParts===diskProof.videoHashes.length);
 await host.waitForFunction(({audioHash,videoHashes})=>{const d=JSON.parse(document.querySelector('#diagnostics').textContent),maps=[...audioProbe.cacheMaps],present=key=>maps.some(m=>m.has(key));return d.clipStats?.storageEnabled&&d.clipStats.diskBytes>0&&d.clipStats.memoryBytes===0&&maps.length>0&&present(audioHash)&&videoHashes.every(h=>!present(h))},{audioHash:signed.audioHash,videoHashes:diskProof.videoHashes},{timeout:30000});
 const liveCache=await host.evaluate(({audioHash,videoHashes})=>{const d=JSON.parse(document.querySelector('#diagnostics').textContent),maps=[...audioProbe.cacheMaps],present=key=>maps.some(m=>m.has(key));return {memoryBytes:Number(d.clipStats.memoryBytes),diskBytes:Number(d.clipStats.diskBytes),cacheBytes:Number(d.peerStats.cacheBytes||0),cacheMaps:maps.length,audioResident:present(audioHash),parentManifestResident:present(videoHashes[0]),residentVideoHashes:videoHashes.filter(present)}},{audioHash:signed.audioHash,videoHashes:diskProof.videoHashes});
 assert(liveCache.audioResident&&liveCache.cacheMaps>0&&liveCache.memoryBytes===0&&liveCache.diskBytes>0&&!liveCache.parentManifestResident&&liveCache.residentVideoHashes.length===0);
 observations.storageCache={...liveCache,verifiedVideoObjects:diskProof.verifiedParts,videoObjectHashes:diskProof.videoHashes,audioHash:signed.audioHash};checks.diskOffloadsParentWhileAudioRemainsCached=true;

 stage='listen';await viewer.locator(`li[data-entry-type="audio"][data-parent-clip-id="${id}"] [data-action="listen"]`).click();
 await viewer.waitForFunction(()=>!!document.querySelector('#clip-audio-player')?.getAttribute('src'),null,{timeout:60000});
 if(await viewer.locator('#clip-audio-player').evaluate(a=>a.paused)){await viewer.locator('#audio-resume').waitFor({state:'visible',timeout:10000});await viewer.click('#audio-resume')}
 await viewer.waitForFunction(id=>{const a=document.querySelector('#clip-audio-player');return a?.closest('li[data-entry-type="audio"]')?.dataset.parentClipId===id&&!a.paused&&a.currentTime>.3},id,{timeout:20000});
 const start=await viewer.locator('#clip-audio-player').evaluate(a=>a.currentTime);await viewer.waitForFunction(t=>document.querySelector('#clip-audio-player').currentTime>t+.2,start,{timeout:5000});
 const evidence=await viewer.evaluate(hash=>({requests:audioProbe.requests,urls:audioProbe.urls.filter(x=>x.type.startsWith('audio/')).map(({type,size})=>({type,size})),trusted:audioProbe.listenClicks.some(x=>x.trusted),plays:audioProbe.audioPlays.length,expected:hash}),signed.audioHash);
 assert(evidence.trusted&&evidence.plays>0);assert(evidence.requests.some(x=>x.op==='OPEN'&&x.hash===signed.audioHash));assert(evidence.requests.every(x=>x.hash===signed.audioHash),'audio choice requested a non-audio object');assert(evidence.urls.some(x=>x.size===signed.audioBytes));checks.p2pAudioOnlyRetrievalAndPlayback=true;
 stage='inspect-audio';await viewer.click('#watch-stop');await viewer.waitForFunction(()=>document.querySelector('#clip-audio-player').paused);await viewer.addScriptTag({url:new URL('/audio-fixture-inspect.js',base).href});const inspected=await viewer.evaluate(()=>{const url=document.querySelector('#clip-audio-player').src,entry=audioProbe.urls.find(x=>x.url===url);if(!entry)throw Error('Audio Blob is unavailable');return window.audioFixtureInspect(entry.blob)});assert.equal(inspected.videos,0);assert.equal(inspected.audios,1);assert.equal(inspected.codec,'mp4a.40.2');assert.equal(inspected.sha256,signed.audioSha);assert(inspected.rms>.01,'decoded synthetic tone too quiet');observations.decodedAudio={bytes:inspected.bytes,rms:inspected.rms,videoTracks:inspected.videos,audioTracks:inspected.audios,codec:inspected.codec};checks.aacAudioOnlyAndTone=true;
 const rejectionSummary=await host.evaluate(()=>({busyRejections:audioProbe.busyRejectionCount,totalHandledRejections:audioProbe.rejectionCount}));
 observations.hostRejections=rejectionSummary;assert.equal(rejectionSummary.busyRejections,0,'host enrichment hit clip-operation busy');
 stage='cleanup';await host.click('#moments-stop-global');await host.waitForFunction(()=>audioProbe.captures.every(s=>s.getTracks().every(t=>t.readyState==='ended'))&&audioProbe.clones.every(t=>t.readyState==='ended'),null,{timeout:20000});for(const p of pages){await p.click('#leave');await p.waitForFunction(()=>audioProbe.urls.every(x=>audioProbe.revoked.includes(x.url))&&audioProbe.clones.every(t=>t.readyState==='ended'),null,{timeout:20000});assert.deepEqual(await p.evaluate(()=>({microphone:audioProbe.microphone,socketPrivate:audioProbe.socketPrivate})),{microphone:0,socketPrivate:0})}assert.equal(await host.evaluate(()=>audioProbe.captures.length),1);assert.deepEqual(errors,[]);checks.cleanupAndNoProgrammeHttp=true;
}catch(e){failure={stage,name:e?.name||'Error',reason:clean(e?.message||'Audio acceptance failed')};for(const p of pages)try{failureStates.push(await bounded(p.evaluate(()=>({sourceStatus:document.querySelector('#clip-audio-source-status')?.textContent,stillStatus:document.querySelector('#clip-still-status')?.textContent,rejectionCount:audioProbe.rejectionCount,rejections:audioProbe.rejections,busyRejections:audioProbe.busyRejectionCount,audioStatus:document.querySelector('#audio-status')?.textContent,videoStatus:document.querySelector('#watch-status')?.textContent,audioCards:document.querySelectorAll('li[data-entry-type="audio"]').length,clipCards:document.querySelectorAll('li[data-entry-type="clip"]').length,clipStats:(()=>{try{const d=JSON.parse(document.querySelector('#diagnostics').textContent);return {memoryBytes:Number(d.clipStats?.memoryBytes||0),diskBytes:Number(d.clipStats?.diskBytes||0),storageEnabled:!!d.clipStats?.storageEnabled,cacheBytes:Number(d.peerStats?.cacheBytes||0),cacheMaps:audioProbe.cacheMaps.size}}catch{return null}})(),audioSrc:!!document.querySelector('#clip-audio-player')?.getAttribute('src'),audioPaused:document.querySelector('#clip-audio-player')?.paused,videoPaused:document.querySelector('#clip-player')?.paused,requests:audioProbe.requests.length,captures:audioProbe.captures.length})),5000))}catch{}process.exitCode=1}
finally{for(const p of pages)if(!p.isClosed())await bounded(p.evaluate(()=>document.querySelector('#leave')?.click())).catch(()=>errors.push('room-cleanup'));for(const c of contexts)await bounded(c.close()).catch(()=>errors.push('context-cleanup'));if(owned)audit=await owned.close().catch(()=>undefined);if(control)await bounded(control.close()).catch(()=>errors.push('server-cleanup'))}
const after=await hashes(),unchanged=JSON.stringify(before)===JSON.stringify(after),required=['explicitViewerChoicesAndConsent','hostStorageEnabledWithAudio','audioCardBeforeMediaDownload','diskOffloadsParentWhileAudioRemainsCached','p2pAudioOnlyRetrievalAndPlayback','aacAudioOnlyAndTone','cleanupAndNoProgrammeHttp'];
const report={publicMode,passed:!failure&&required.every(k=>checks[k]===true)&&errors.length===0&&!!audit?.passed&&unchanged,checks,observations,failure,errors,failureStates,inputsUnchanged:unchanged,before,after,inspectorBundleHash:bundleHash,audit,scope:'Explicit transcript and AI opt-out; one owned Chrome on one Mac; generated tab and tone; actual IDB video objects and live peer-engine cache, with an audio-only peer listener on a phone-sized viewport.',physicalDevices:false,separateNetworks:false,physicalAudibility:false};
await writeFile(reportPath,JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'});console.log(JSON.stringify({passed:report.passed,checks,failure,errors,inputsUnchanged:unchanged,normalCleanup:audit?.passed}));if(!report.passed)process.exitCode=1;

import {readBrowserRenditionCode,allowedRenditionCodeRequest} from './rendition-browser-assets.mjs';
import {OWNED_RESOURCE_INPUTS} from './owned-resource-inputs.mjs';
import {PAGE_ASSETS} from '../photo-assets.mjs';
// First-card acceptance: real tab capture of a generated canvas and tone, with private peers.
// Run from apps/family-pilot after the reviewed build. PILOT_BROWSER, PILOT_VERSION and
// a fresh absolute PILOT_REPORT are required. Public mode also requires private paths in
// PILOT_DEPLOYMENT_FILE and PILOT_SECRET_FILE; never print those inputs or invitations.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createHash} from 'node:crypto';
import {readFile, writeFile, readdir} from 'node:fs/promises';
import {createControlServer} from '../server.mjs';
import {launchResourceBrowser as launchOwnedBrowser} from './owned-resource-browser.mjs';
import {isRestartObservation} from './card-stream-restart-observer.mjs';

const recoveryOverallDeadline=Date.now()+1170000; // Leave 30s inside the runner's existing 20-minute bound for cleanup.
const renditionCode=await readBrowserRenditionCode();
const executablePath=process.env.PILOT_BROWSER, version=process.env.PILOT_VERSION;
const reportPath=process.env.PILOT_REPORT, publicMode=process.env.PILOT_PUBLIC==='1';
assert(executablePath?.startsWith('/') && version && reportPath?.startsWith('/'));
const hash=b=>createHash('sha256').update(b).digest('hex');
const walk=async dir=>(await readdir(dir,{recursive:true,withFileTypes:true}))
  .filter(x=>x.isFile()).map(x=>(x.parentPath||x.path)+'/'+x.name);
const files=[...renditionCode.inputPaths,...new Set([...await walk('src'),...await walk('dist'),
  ...(await readdir('.')).filter(n=>n.endsWith('.mjs')||n.endsWith('.mts')),
  'infra/aws-control.mjs','index.html','package-lock.json','checks/card-stream-browser.mjs','checks/card-stream-restart-observer.mjs',
  'checks/owned-resource-browser.mjs','checks/owned-runtime-census.mjs','checks/owned-process-memory.mjs','checks/owned-process-memory.c','checks/owned-memory-admission.mjs','checks/audio-now-memory-diagnostics.mjs',...OWNED_RESOURCE_INPUTS,'checks/owned-browser-safety.mjs','checks/owned-process-native.c',
  'checks/owned-process-native-state.mjs',executablePath,process.execPath])];
const hashes=async()=>Object.fromEntries(await Promise.all(files.map(async f=>[f,hash(await readFile(f))])));
const before=await hashes();
const control=publicMode?undefined:createControlServer({testMode:true,maxPeers:8,iceServers:[]});
const checks={}, observations={}, errors=[], pages=[], contexts=[], failureStates=[];
let base,secret,owned,audit,failure,stage='setup';
const bounded=async(p,ms=20000)=>{let t;try{return await Promise.race([p,new Promise((_,j)=>{t=setTimeout(()=>j(Error('deadline exceeded')),ms)})])}finally{clearTimeout(t)}};
const ready=p=>p.waitForFunction(()=>document.querySelector('#chat-status')?.textContent.startsWith('1 chat connection')&&!document.querySelector('#chat-send')?.disabled,null,{timeout:30000});
// Keep diagnostics useful while excluding URLs, invitation fragments and bearer-like values.
const sanitize=value=>String(value||'').split(/[\r\n]/,1)[0]
  .replace(/(?:https?|wss?):\/\/[^\s)]+/gi,'[URL]')
  .replace(/\b[A-Za-z0-9_-]{43,}\b/g,'[redacted]')
  .slice(0,240);
// Observe decoded live PCM and a muted, moving native video in the same window.
// Sampling does not establish physical audibility or every instant between samples.
async function proveLiveUnderMutedVideo(page,hz){
 const before=await page.evaluate(()=>{const v=document.querySelector('#clip-player'),a=document.querySelector('#programme-live-audio');return {videoTime:v.currentTime,frames:v.getVideoPlaybackQuality().totalVideoFrames,src:v.currentSrc,audioTime:a.currentTime}});
 assert(before.src,'video source unavailable');
 await page.waitForFunction(x=>{const v=document.querySelector('#clip-player'),a=document.querySelector('#programme-live-audio');return v.currentSrc===x.src&&v.muted&&!v.paused&&v.currentTime>x.videoTime+.3&&v.getVideoPlaybackQuality().totalVideoFrames>=x.frames+5&&!a.muted&&!a.paused&&a.currentTime>x.audioTime+.3},before,{timeout:10000,polling:100});
 const proof=await page.evaluate(async({before,hz})=>{const v=document.querySelector('#clip-player'),live=document.querySelector('#programme-live-audio'),{a,c}=streamTone,bins=new Float32Array(a.frequencyBinCount),wave=new Float32Array(a.fftSize);let matches=0,peak=0;for(let i=0;i<10;i++){a.getFloatFrequencyData(bins);a.getFloatTimeDomainData(wave);const rms=Math.sqrt(wave.reduce((n,x)=>n+x*x,0)/wave.length),band=f=>Math.max(-120,...[-1,0,1].map(d=>bins[Math.round(f*a.fftSize/c.sampleRate)+d]));if(!v.paused&&v.muted&&!live.paused&&!live.muted&&rms>.01&&band(hz)>-60)matches++;peak=Math.max(peak,rms);await new Promise(r=>setTimeout(r,100))}return {videoMuted:v.muted,videoPlaying:!v.paused,videoAdvanced:v.currentTime>before.videoTime+.3,framesAdvanced:v.getVideoPlaybackQuality().totalVideoFrames>=before.frames+5,sameVideo:v.currentSrc===before.src,livePlaying:!live.paused&&!live.muted,liveAdvanced:live.currentTime>before.audioTime+.3,context:c.state,pcmSamples:matches,rms:peak,expectedHz:hz}}, {before,hz});
 assert(proof.videoMuted&&proof.videoPlaying&&proof.videoAdvanced&&proof.framesAdvanced&&proof.sameVideo&&proof.livePlaying&&proof.liveAdvanced&&proof.context==='running'&&proof.pcmSamples>=3,'muted moving video and independently advancing live PCM required');return proof;
}
async function evidenceScreenshots(kind){
  for(let i=0;i<pages.length;i++){
    if(pages[i].isClosed())continue;
    try{
      const png=await bounded(pages[i].screenshot({fullPage:true,mask:[pages[i].locator('#invite-output'),pages[i].locator('#invite-input')],maskColor:'#222'}),10000);
      await writeFile(`${reportPath}.${kind}.${i===0?'desktop':'phone'}.png`,png,{mode:0o600,flag:'wx'});
    }catch{errors.push(`${kind}-screenshot-unavailable`)}
  }
}
async function collectFailureStates(){
  for(let i=0;i<pages.length;i++){
    if(pages[i].isClosed())continue;
    try{
      const state=await bounded(pages[i].evaluate(()=>{
        const text=id=>document.querySelector(id)?.textContent||'';
        const v=document.querySelector('#clip-player'), rect=v?.getBoundingClientRect(), card=v?.closest('li[data-entry-type]');
        const p=window.streamProbe;
        return {
          captureCount:p?.captures.length||0,
          captures:(p?.captures||[]).map(x=>x.stream.getTracks().map(t=>({kind:t.kind,state:t.readyState}))),
          clones:(p?.clones||[]).map(t=>({kind:t.kind,state:t.readyState})),
          socketStates:(p?.sockets||[]).map(x=>x.readyState),microphone:p?.microphone||0,
          watchStatus:text('#watch-status'),momentsStatus:text('#moments-status'),
          audioStatus:text('#moments-audio-status'),connectionStatus:text('#connection-state'),
          video:v?{cardType:card?.dataset.entryType||null,cardIdPresent:!!(card?.dataset.clipId||card?.dataset.parentClipId),
            currentTime:v.currentTime,frames:v.getVideoPlaybackQuality?.().totalVideoFrames??null,
            muted:v.muted,paused:v.paused,ended:v.ended,readyState:v.readyState,networkState:v.networkState,errorCode:v.error?.code??null,srcPresent:!!v.currentSrc||!!v.getAttribute('src'),
            rect:rect?{top:rect.top,bottom:rect.bottom,width:rect.width,height:rect.height}:null,
            windowHeight:innerHeight}:null,
          counts:Object.fromEntries(['clip','image','text'].map(k=>[k,document.querySelectorAll(`li[data-entry-type="${k}"]`).length])),
          autoCheckbox:document.querySelector('#stream-video-auto')?.checked??null,
          documentVisibility:{hidden:document.hidden,state:document.visibilityState,hasFocus:document.hasFocus(),scrollX,scrollY,viewport:{width:innerWidth,height:innerHeight}},
          director:(()=>{const x=window.sameEndPilotTest?.sharedLinkState?.(),w=x?.viewer,q=x?.programme;return x?{hidden:x.hidden,directorWaiting:x.directorWaiting,following:x.following,policy:x.policy,viewer:w?{enabled:w.enabled,mode:w.mode,held:w.held,manualIntent:w.manualIntent,ownership:w.ownership?{origin:w.ownership.origin,phase:w.ownership.phase}:null,waitReason:w.automaticWait?.reason??null,active:!!w.active,pending:!!w.pending}:null,programme:q?{intent:q.intent,owner:q.owner,pending:!!q.pending,selectionKind:q.selection?.kind??null,selectionReady:q.selection?.ready??null}:null}:null})(),
          timelineRows:[...document.querySelectorAll('#room-timeline > li[data-entry-type]')].slice(0,20).map(row=>{const r=row.getBoundingClientRect();return {type:row.dataset.entryType,top:r.top,bottom:r.bottom,width:r.width,height:r.height}}),
          transferStatus:text('#watch-transfer').slice(0,180)
        };
      }),5000);
      for(const key of ['watchStatus','momentsStatus','audioStatus','connectionStatus','transferStatus'])state[key]=sanitize(state[key]);
      failureStates.push({page:i===0?'desktop-host':'phone-viewer',...state});
    }catch{failureStates.push({page:i===0?'desktop-host':'phone-viewer',unavailable:true})}
  }
}

try {
  if(control){
    await bounded(new Promise((resolve,reject)=>{control.server.once('error',reject);control.server.listen(0,'127.0.0.1',resolve)}));
    base=`http://127.0.0.1:${control.server.address().port}/`;
  } else {
    const output=JSON.parse(await readFile(process.env.PILOT_DEPLOYMENT_FILE,'utf8'));
    base=Array.isArray(output)?output.find(x=>x.OutputKey==='FrontendUrl')?.OutputValue:output.FrontendUrl;
    secret=(await readFile(process.env.PILOT_SECRET_FILE,'utf8')).trim();
    assert.equal(new URL(base).protocol,'https:');assert(secret);
    for(const [path,file] of [['/','index.html'],['/app.js','dist/app.js']]){
      const r=await bounded(fetch(new URL(path,base),{redirect:'error'}));assert(r.ok);
      assert.equal(hash(Buffer.from(await r.arrayBuffer())),hash(await readFile(file)),'served release differs from reviewed file');
    }
  }
  // Compile the frozen geometry helper before launching Chrome. Context init
  // installs the code before app navigation without changing the application's CSP.
  const viewportScript=await build({entryPoints:['src/readable-viewport.ts'],bundle:true,format:'iife',globalName:'sameEndReaderGeometry',platform:'browser',write:false});
  const cardVerifier=await build({stdin:{contents:"import {validateClipCard} from './src/clip-contract';globalThis.verifyBudgetDiagnosticCard=validateClipCard",resolveDir:process.cwd(),sourcefile:'card-budget-verifier.ts',loader:'ts'},bundle:true,format:'iife',platform:'browser',write:false});
  const title='Same End Card Stream Synthetic Fixture 20261104';
  owned=await launchOwnedBrowser({executablePath,version,label:'card-stream',
    autoplayPolicy:'document-user-activation-required',args:[...(process.env.PILOT_LOCAL_LOOPBACK==='1'?['--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns']:[]),`--auto-select-tab-capture-source-by-title=${title}`]});
  async function makePage(index){
    const context=await owned.browser.newContext(index===1?{viewport:{width:375,height:812},isMobile:true,hasTouch:true}:{viewport:{width:1200,height:900}});
    contexts.push(context);
    if(index===1)await context.addInitScript({content:viewportScript.outputFiles[0].text+'\nglobalThis.sameEndReaderGeometry = sameEndReaderGeometry;\n'+cardVerifier.outputFiles[0].text});
    await context.addInitScript(()=>{
      const p=window.streamProbe={captures:[],clones:[],microphone:0,urls:[],revoked:[],plays:[],soundClicks:[],resumeClicks:[],sockets:[],privateSignalling:0,trustedInputCount:0,trustedInputOverflow:0,videoSources:new Set(),videoSourceOverflow:0};
      const clone=MediaStreamTrack.prototype.clone, streamClone=MediaStream.prototype.clone;
      MediaStreamTrack.prototype.clone=function(){const t=Reflect.apply(clone,this,[]);p.clones.push(t);return t};
      MediaStream.prototype.clone=function(){const s=Reflect.apply(streamClone,this,[]);p.clones.push(...s.getTracks());return s};
      const display=navigator.mediaDevices?.getDisplayMedia?.bind(navigator.mediaDevices);
      if(display)navigator.mediaDevices.getDisplayMedia=async options=>{
        const s=await display(options);p.captures.push({stream:s,readyAt:Date.now()});return s;
      };
      if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=async()=>{p.microphone++;throw Error('Microphone forbidden in fixture')};
      const make=URL.createObjectURL.bind(URL), revoke=URL.revokeObjectURL.bind(URL);
      URL.createObjectURL=x=>{const u=make(x);if(x instanceof Blob)p.urls.push(u);return u};
      URL.revokeObjectURL=u=>{p.revoked.push(u);return revoke(u)};
      let inSoundClick=false;
      document.addEventListener('click',event=>{
        if(event.target.closest?.('#watch-resume'))p.resumeClicks.push({trusted:event.isTrusted,at:Date.now()});
        if(event.target.closest?.('#stream-sound')){
          p.soundClicks.push({trusted:event.isTrusted,at:Date.now()});inSoundClick=event.isTrusted;
          setTimeout(()=>{inSoundClick=false},0);
        }
      },true);
      for(const type of ['pointerdown','touchstart','click','keydown','wheel'])document.addEventListener(type,event=>{if(!event.isTrusted)return;if(p.trustedInputCount<1000000)p.trustedInputCount++;else p.trustedInputOverflow++},true);
      const rememberVideoSource=element=>{const src=element?.currentSrc;if(!src||p.videoSources.has(src))return;if(p.videoSources.size<256)p.videoSources.add(src);else p.videoSourceOverflow++};
      for(const type of ['playing','loadedmetadata'])document.addEventListener(type,e=>{if(e.target?.id==='clip-player')rememberVideoSource(e.target)},true);
      const play=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(){
        if(this.id==='clip-player')rememberVideoSource(this);
        if(['clip-player','programme-live-audio'].includes(this.id))p.plays.push({id:this.id,at:Date.now(),inSoundClick,muted:this.muted});
        return Reflect.apply(play,this,[]);
      };
      const WS=WebSocket,wsSend=WS.prototype.send;
      WS.prototype.send=function(data){if(typeof data==='string'&&/card-stream-fixture-|clip-card|clip-replay/.test(data))p.privateSignalling++;return Reflect.apply(wsSend,this,[data])};
      window.WebSocket=new Proxy(WS,{construct(target,args,newTarget){const ws=Reflect.construct(target,args,newTarget);p.sockets.push(ws);return ws}});
      // Observe independently validated incoming signed cards; never alter sends.
      p.signedCards=[];p.signedDropped=0;p.signedErrors=0;p.expected=null;
      const NativePC=RTCPeerConnection,seen=new WeakSet();function observeChannel(ch){if(seen.has(ch))return;seen.add(ch);ch.addEventListener('message',e=>{if(typeof e.data!=='string'||!p.expected)return;let m;try{m=JSON.parse(e.data)}catch{return}if(m.type!=='clip-card')return;try{const c=globalThis.verifyBudgetDiagnosticCard(m,p.expected.room,p.expected.source);if(!p.signedCards.some(x=>x.id===c.clipId)){if(p.signedCards.length>=256){p.signedDropped++;return}p.signedCards.push({id:c.clipId,issuedAtMs:c.issuedAtMs,receivedAtMs:Date.now()})}}catch{p.signedErrors++}})}
      window.RTCPeerConnection=new Proxy(NativePC,{construct(target,args,newTarget){const pc=Reflect.construct(target,args,newTarget),create=pc.createDataChannel.bind(pc);pc.createDataChannel=(...args)=>{const ch=create(...args);observeChannel(ch);return ch};pc.addEventListener('datachannel',e=>observeChannel(e.channel));return pc}});

    });
    const p=await context.newPage();pages.push(p);
    p.on('pageerror',e=>errors.push('pageerror:'+sanitize(e?.message||e?.name)));
    p.on('request',r=>{const u=new URL(r.url());if(allowedRenditionCodeRequest(renditionCode,new URL(base).origin,r.url(),r.method(),r.postData()))return;if(!['http:','https:'].includes(u.protocol))return;
      if(u.origin!==new URL(base).origin||u.search||!(u.pathname==='/api/directory'?['GET','POST'].includes(r.method()):['/','/app.js','/api/config','/api/rooms','/api/socket-ticket',...Object.keys(PAGE_ASSETS)].includes(u.pathname))){errors.push('unexpected-http');const rows=observations.httpDiagnostics??=[];if(rows.length<32)rows.push({sameOrigin:u.origin===new URL(base).origin,queryPresent:!!u.search,method:r.method(),pathClass:u.pathname==='/api/directory'?'directory':u.pathname.startsWith('/photos/')?'photo':u.pathname.startsWith('/api/')?'other-api':'other'});}
      if((r.postData()||'').includes('card-stream-fixture-'))errors.push('private-marker-in-http');
    });
    const url=new URL(base);if(index===0&&secret)url.hash=new URLSearchParams({host:secret}).toString();
    await p.goto(url.href);await p.waitForFunction(()=>!document.querySelector('#start-chat').disabled);
    return p;
  }
  const host=await makePage(0), viewer=await makePage(1);
  const fixture=await contexts[0].newPage();
  const generatedFixtureUrl=new URL('/__same_end_generated_stream_fixture',base).href;const generatedFixtureHtml=`<!doctype html><title>${title}</title><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#173b31}canvas{position:fixed;inset:0;width:100vw;height:100vh;object-fit:contain}button{position:fixed;z-index:1;top:12px;left:12px}</style><button>Start generated tone</button><canvas width="640" height="360"></canvas><script>
    const c=document.querySelector('canvas').getContext('2d');let n=0;
    setInterval(()=>{c.fillStyle='#173b31';c.fillRect(0,0,640,360);c.fillStyle='#ffd658';c.fillRect((n++*11)%560,100,80,80);c.font='30px sans-serif';c.fillText('FICTIONAL MATCH',20,45)},50);
    document.querySelector('button').onclick=async event=>{event.currentTarget.hidden=true;window.audio=new AudioContext();const o=window.fixtureOsc=audio.createOscillator(),g=audio.createGain(),a=window.fixtureAnalyser=audio.createAnalyser(),silent=audio.createGain();a.fftSize=4096;silent.gain.value=0;o.frequency.value=440;g.gain.value=.12;o.connect(g);g.connect(audio.destination);g.connect(a);a.connect(silent).connect(audio.destination);o.start();await audio.resume()};
  </script>`;
  await fixture.route(generatedFixtureUrl,route=>route.fulfill({status:200,contentType:'text/html',headers:{'cache-control':'no-store'},body:generatedFixtureHtml}));const fixtureResponse=await fixture.goto(generatedFixtureUrl);assert.equal(fixtureResponse?.status(),200);assert(!(await fixtureResponse.allHeaders())['content-security-policy']);assert.equal(await fixture.title(),title);
  // This is the source's normal action to start its own generated sound, not a viewer gesture.
  await fixture.click('button');await fixture.waitForFunction(()=>audio.state==='running');
  stage='join';
  assert(await host.locator('#start-chat').isVisible());assert(await host.locator('#start').isHidden());
  assert(await viewer.locator('#watch-mode').isHidden());
  await host.click('#start-chat');await host.waitForFunction(()=>!!document.querySelector('#invite-output').value);
  const invite=await host.locator('#invite-output').inputValue();
  await viewer.fill('#invite-input',invite);await viewer.evaluate(()=>{const p=new URLSearchParams(new URL(document.querySelector('#invite-input').value).hash.slice(1));window.streamProbe.expected={room:p.get('room'),source:p.get('source')}});await viewer.click('#join');
  await Promise.all([ready(host),ready(viewer)]);
  // This isolated stream regression explicitly opts out before capture; it does not test defaults.
  await host.click('#clip-ai-options > summary');for(const id of ['commentary-opt-in','clip-caption-opt-in','transcript-opt-in'])await host.uncheck('#'+id);
  assert(await host.locator('#clip-still-opt-in').isChecked(),'still default must survive attachment');
  assert(!(await host.locator('#transcript-opt-in').isChecked()));
  assert(!(await host.locator('#commentary-opt-in').isChecked()));
  assert(!(await host.locator('#clip-caption-opt-in').isChecked()));
  assert(await viewer.locator('#watch-mode').isHidden());checks.singleStreamAndConsent=true;

  stage='capture-and-first-video';
  await owned.checkpoint('before-card-stream-capture');await host.bringToFront();await host.click('#moments-start');
  await host.waitForFunction(()=>streamProbe.captures[0]?.stream.getVideoTracks().some(t=>t.readyState==='live'),null,{timeout:20000});
  assert(await host.evaluate(()=>streamProbe.captures[0].stream.getAudioTracks().some(t=>t.readyState==='live')),'capture has no shared source audio');
  const started=await host.evaluate(()=>streamProbe.captures[0].readyAt);
  await viewer.waitForFunction(()=>document.querySelector('li[data-entry-type="clip"]'),null,{timeout:Math.max(1,started+55000-Date.now())});
  const received=Date.now()-started;assert(received<=55000,'first card arrived later than 55 seconds');
  await viewer.waitForFunction(()=>{
    const v=document.querySelector('#clip-player'),row=v?.closest('li[data-entry-type="clip"]');
    const r=v?.getBoundingClientRect();return !!row&&!!r&&r.width>0&&r.height>0&&r.top>=0&&r.bottom<=innerHeight&&v.muted&&!v.paused&&v.currentTime>.5&&v.getVideoPlaybackQuality().totalVideoFrames>=5;
  },null,{timeout:15000});
  observations.firstCardMs=received;
  const first=await viewer.evaluate(()=>{const v=document.querySelector('#clip-player');return {id:v.closest('li').dataset.clipId,frames:v.getVideoPlaybackQuality().totalVideoFrames,time:v.currentTime,src:v.src,duration:v.duration}});
  assert(Number.isFinite(first.duration)&&first.duration>=29.5&&first.duration<=36.1,'first decoded clip duration is not approximately 30 seconds');observations.firstDecodedDurationSeconds=first.duration;
  await viewer.waitForFunction(v=>{const x=document.querySelector('#clip-player');return x.currentTime>v.time+.2&&x.getVideoPlaybackQuality().totalVideoFrames>=v.frames+5},first,{timeout:5000});
  // Host settings were deliberately read above; explicitly resume host following.
  // The viewer's first-video assertion above remains entirely automatic.
  await host.click('#timeline-latest');observations.hostChoseLatestAfterSettings=true;
  await host.waitForFunction(()=>{const v=document.querySelector('#clip-player');return !!v?.closest('li[data-entry-type="clip"]')&&v.muted&&!v.paused&&v.currentTime>.2},null,{timeout:10000});
  observations.hostPreviewAdvanced=true;
  checks.firstVideoVisibleMutedAndAdvancing=true;

  stage='sound';
  const soundState=()=>({pressed:document.querySelector('#stream-sound').getAttribute('aria-pressed'),live:(()=>{const a=document.querySelector('#programme-live-audio');return {paused:a.paused,muted:a.muted,ready:a.readyState,time:a.currentTime}})(),video:(()=>{const v=document.querySelector('#clip-player');return {paused:v.paused,muted:v.muted,time:v.currentTime}})(),lastClick:streamProbe.soundClicks.at(-1)??null,clickCount:streamProbe.soundClicks.length,playCount:streamProbe.plays.length,plays:streamProbe.plays.slice(-20)});
  observations.soundNormalization={initial:await viewer.evaluate(soundState)};
  assert(['true','false'].includes(observations.soundNormalization.initial.pressed),'sound preference state unavailable');
  if(observations.soundNormalization.initial.pressed==='true'){
    await viewer.click('#stream-sound');
    observations.soundNormalization.afterMute=await viewer.evaluate(soundState);
    assert(observations.soundNormalization.afterMute.lastClick?.trusted&&observations.soundNormalization.afterMute.clickCount===observations.soundNormalization.initial.clickCount+1,'normalizing mute click must be a new trusted gesture');
    assert.equal(observations.soundNormalization.afterMute.pressed,'false','normalizing mute did not turn sound off');
    assert(observations.soundNormalization.afterMute.live.muted,'normalizing mute did not mute live sound');
  }
  const beforeEnable=await viewer.evaluate(soundState);observations.soundNormalization.beforeEnable=beforeEnable;
  assert(beforeEnable.pressed==='false'&&beforeEnable.live.muted,'live sound must be muted before the explicit enable gesture');
  await viewer.click('#stream-sound');
  const gesture=await viewer.evaluate(before=>({click:streamProbe.soundClicks.at(-1),clickCount:streamProbe.soundClicks.length,newPlays:streamProbe.plays.slice(before.playCount)}),beforeEnable);
  observations.soundNormalization.afterEnable=await viewer.evaluate(soundState);observations.soundNormalization.enableGesture=gesture;
  assert(gesture.click?.trusted&&gesture.clickCount===beforeEnable.clickCount+1,'enable sound click must be a new trusted gesture');
  assert.equal(observations.soundNormalization.afterEnable.pressed,'true','enable sound did not turn sound on');
  assert((!beforeEnable.live.paused&&beforeEnable.live.muted)||gesture.newPlays.some(x=>x.id==='programme-live-audio'&&x.inSoundClick),'trusted sound click must unmute already playing live audio or synchronously start it');
  observations.liveBeforeSound=beforeEnable.live;
  await viewer.evaluate(async()=>{const v=document.querySelector('#programme-live-audio'),c=new AudioContext(),a=c.createAnalyser();a.fftSize=2048;c.createMediaElementSource(v).connect(a);a.connect(c.destination);await c.resume();window.streamTone={c,a}});
  await viewer.waitForFunction(()=>{const a=window.streamTone.a,b=new Float32Array(a.fftSize);a.getFloatTimeDomainData(b);const rms=Math.sqrt(b.reduce((n,v)=>n+v*v,0)/b.length);window.streamTone.max=Math.max(window.streamTone.max||0,rms);return rms>.01},null,{timeout:5000});
  observations.decodedToneRms=await viewer.evaluate(()=>streamTone.max);
  await viewer.waitForFunction(()=>{const {a,c}=streamTone,f=new Float32Array(a.frequencyBinCount);a.getFloatFrequencyData(f);const band=hz=>Math.max(-120,...[-1,0,1].map(d=>f[Math.round(hz*a.fftSize/c.sampleRate)+d]));streamTone.firstBands={hz440:band(440),hz660:band(660)};return streamTone.firstBands.hz440>-60&&streamTone.firstBands.hz440-streamTone.firstBands.hz660>=12},null,{timeout:5000});
  observations.firstDecodedToneBandsDb=await viewer.evaluate(()=>streamTone.firstBands);observations.firstConcurrent=await proveLiveUnderMutedVideo(viewer,440);checks.trustedSoundAndDecodedTone=true;

  stage='preserve-view';
  // Explicit wheel-last reading intent: centre this same muted video, with real input.
  assert(await viewer.evaluate(()=>{const v=document.querySelector('#clip-player');return !v.paused&&!v.ended&&v.muted}), 'muted clip must still be active before reader-preservation check');
  assert.equal(await viewer.evaluate(()=>typeof window.sameEndReaderGeometry?.readableViewport),'function','preinstalled readable viewport helper unavailable');
  await viewer.locator('#room-timeline').focus();
  const wheelStart=await viewer.evaluate(()=>{window.savedVideo=document.querySelector('#clip-player');window.savedVideoUrl=savedVideo.src;window.readerTrustedWheels=0;document.addEventListener('wheel',e=>{if(e.isTrusted)window.readerTrustedWheels++},{capture:true});return {windowY:scrollY,timelineY:document.querySelector('#room-timeline').scrollTop}});
  const readerGeometry=()=>viewer.evaluate(()=>{const v=document.querySelector('#clip-player'),r=v.getBoundingClientRect(),b=window.sameEndReaderGeometry.readableViewport(document.querySelector('#room-timeline')),x=innerWidth/2,y=(b.top+b.bottom)/2,bounds={top:b.top,bottom:b.bottom,left:b.left,right:b.right},inside=r.left<=x&&r.right>=x&&r.top<=y&&r.bottom>=y,pointVideo=document.elementFromPoint(x,y)===v;return {samePlayer:v===savedVideo,sameSource:v.src===savedVideoUrl,connected:v.isConnected,playing:!v.paused&&!v.ended,muted:v.muted,focused:document.activeElement===document.querySelector('#room-timeline'),visible:r.width>0&&r.height>0&&r.top>=0&&r.bottom<=innerHeight,centreHit:inside&&pointVideo,pointVideo,bounds,top:r.top,bottom:r.bottom,videoCentre:(r.top+r.bottom)/2,viewportCentre:y,centreX:x,viewportHeight:innerHeight,windowY:scrollY,timelineY:document.querySelector('#room-timeline').scrollTop,trustedWheels:window.readerTrustedWheels}});
  const initialPolls=[];for(let i=0;i<3;i++){await viewer.waitForTimeout(100);initialPolls.push(await readerGeometry())}
  assert(initialPolls.every((p,i)=>!i||(Math.abs(p.top-initialPolls[i-1].top)<=.5&&Math.abs(p.bottom-initialPolls[i-1].bottom)<=.5&&Math.abs(p.windowY-initialPolls[i-1].windowY)<=.5&&Math.abs(p.timelineY-initialPolls[i-1].timelineY)<=.5)),'reader geometry did not settle before wheel');
  let reading,stable=false;
  for(let attempt=0;attempt<3;attempt++){
    const before=await readerGeometry();assert(before.samePlayer&&before.sameSource&&before.connected&&before.playing&&before.muted&&before.focused,'reader video changed before wheel');
    await viewer.mouse.move(before.centreX,Math.max(1,Math.min(before.viewportHeight-1,before.videoCentre)));
    const delta=before.videoCentre-before.viewportCentre;await viewer.mouse.wheel(0,Math.abs(delta)<1?1:delta);
    await viewer.waitForFunction(n=>window.readerTrustedWheels>n,before.trustedWheels,{timeout:5000,polling:100});
    const polls=[];for(let i=0;i<3;i++){await viewer.waitForTimeout(100);polls.push(await readerGeometry())}
    reading=polls.at(-1);stable=polls.every((p,i)=>!i||(Math.abs(p.top-polls[i-1].top)<=.5&&Math.abs(p.bottom-polls[i-1].bottom)<=.5&&Math.abs(p.windowY-polls[i-1].windowY)<=.5&&Math.abs(p.timelineY-polls[i-1].timelineY)<=.5));
    if(stable&&reading.centreHit&&reading.visible)break;
  }
  observations.readerWheel={trustedWheels:reading?.trustedWheels??0,centreHit:reading?.centreHit===true,pointVideo:reading?.pointVideo===true,readableBounds:reading?.bounds??null,stable,windowYBefore:wheelStart.windowY,timelineYBefore:wheelStart.timelineY,windowYAfter:reading?.windowY??null,timelineYAfter:reading?.timelineY??null};
  assert(stable&&reading?.trustedWheels>0&&reading.centreHit&&reading.visible&&reading.samePlayer&&reading.sameSource&&reading.connected&&reading.playing&&reading.muted&&reading.focused,'trusted wheel could not establish centred readable-viewport video anchor');
  const readerBefore=await viewer.evaluate(()=>{
    window.savedFocus=document.activeElement;
    const r=savedVideo.getBoundingClientRect();window.savedVideoRect={top:r.top,bottom:r.bottom};
    return {windowY:scrollY,timelineY:document.querySelector('#room-timeline').scrollTop,connected:savedVideo.isConnected,visible:r.width>0&&r.height>0&&r.top>=0&&r.bottom<=innerHeight,...savedVideoRect};
  });observations.readerBeforeSend=readerBefore;assert(readerBefore.connected&&readerBefore.visible,'reader anchor must begin connected and visible');
  await host.fill('#chat-text','card-stream-fixture-preserve');await host.click('#chat-send');
  await viewer.locator('li[data-entry-type="text"]').filter({hasText:'card-stream-fixture-preserve'}).waitFor({timeout:20000});
  const readerAfter=await viewer.evaluate(()=>{
    const r=savedVideo.getBoundingClientRect(),b=window.sameEndReaderGeometry.readableViewport(document.querySelector('#room-timeline')),x=innerWidth/2,y=(b.top+b.bottom)/2,pointVideo=document.elementFromPoint(x,y)===savedVideo,centreHit=r.left<=x&&r.right>=x&&r.top<=y&&r.bottom>=y&&pointVideo;return {centreHit,pointVideo,readableBounds:{top:b.top,bottom:b.bottom,left:b.left,right:b.right},samePlayer:document.querySelector('#clip-player')===savedVideo,sameSource:savedVideo.src===savedVideoUrl,sameFocus:document.activeElement===savedFocus,connected:savedVideo.isConnected,visible:r.width>0&&r.height>0&&r.top>=0&&r.bottom<=innerHeight,playing:!savedVideo.paused&&!savedVideo.ended,muted:savedVideo.muted,topShift:Math.abs(r.top-savedVideoRect.top),bottomShift:Math.abs(r.bottom-savedVideoRect.bottom),windowY:scrollY,timelineY:document.querySelector('#room-timeline').scrollTop};
  });observations.readerAfterItem=readerAfter;
  assert(readerAfter.centreHit&&readerAfter.pointVideo&&readerAfter.samePlayer&&readerAfter.sameSource&&readerAfter.sameFocus&&readerAfter.connected&&readerAfter.visible&&readerAfter.playing&&readerAfter.muted&&readerAfter.topShift<=2&&readerAfter.bottomShift<=2,'new item changed player, focus or visible video position');
  checks.incomingTextPreservesReader=true;

  stage='image-and-content';
  await viewer.waitForFunction(()=>{const i=document.querySelector('li[data-entry-type="image"] img');return i?.complete&&i.naturalWidth>0},null,{timeout:30000});
  await host.fill('#chat-text','card-stream-fixture-chat');await host.click('#chat-send');
  await viewer.locator('li[data-entry-type="text"]').filter({hasText:'card-stream-fixture-chat'}).waitFor({timeout:20000});
  await host.getByLabel('Home team').fill('A');await host.getByLabel('Away team').fill('B');
  await host.getByLabel('Home score').fill('1');await host.getByLabel('Away score').fill('0');
  await host.getByRole('button',{name:'Update score'}).click();
  await viewer.locator('li[data-entry-type="match"]').filter({hasText:'A 1 – 0 B'}).waitFor({timeout:20000});
  await host.getByLabel('Title',{exact:true}).fill('card-stream-fixture-note');await host.getByLabel('Note',{exact:true}).fill('Fixture editorial text');
  await host.getByRole('button',{name:'Publish note'}).click();
  await viewer.locator('li[data-entry-type="match"]').filter({hasText:'card-stream-fixture-note'}).waitFor({timeout:20000});
  checks.imageChatScoreEditorialCards=true;

  stage='replay';
  // A replay cue for the currently playing clip is intentionally ignored; wait
  // for natural completion before the host shares the same clip again.
  await viewer.waitForFunction(()=>document.querySelector('#clip-player')?.classList.contains('hidden')&&/highlight finished/i.test(document.querySelector('#watch-status')?.textContent||''),null,{timeout:Math.ceil(first.duration*1000)+10000});
  // Reader preservation was checked above; explicitly return to following
  // before the host sends a new replay cue.
  const following=()=>viewer.evaluate(()=>{const f=window.sameEndPilotTest?.sharedLinkState?.()?.following;return f?{reading:f.reading,focusManaged:f.focusManaged,directorArmed:f.directorArmed}:null});
  observations.replayReturnToWatching={before:await following()};
  await viewer.evaluate(()=>{window.replayLatestTrusted=false;document.querySelector('#timeline-latest').addEventListener('click',e=>{window.replayLatestTrusted=e.isTrusted},{once:true})});
  await viewer.locator('#timeline-latest').click();
  await viewer.waitForFunction(()=>{const f=window.sameEndPilotTest?.sharedLinkState?.()?.following;return f?.reading===false&&f?.focusManaged===false&&f?.directorArmed===true},null,{timeout:10000,polling:100});
  observations.replayReturnToWatching.after=await following();observations.replayReturnToWatching.trusted=await viewer.evaluate(()=>window.replayLatestTrusted);
  assert(observations.replayReturnToWatching.trusted,'return to watching must be a trusted click');
  const hostCard=host.locator(`li[data-entry-type="clip"][data-clip-id="${first.id}"]`);
  await hostCard.getByText('Clip details and options',{exact:true}).click();await hostCard.locator('[data-action="replay"]').click();
  await viewer.waitForFunction(id=>{const v=document.querySelector('#clip-player');return v===window.savedVideo&&v.closest('li[data-entry-type="replay"]')?.dataset.parentClipId===id},first.id,{timeout:30000});
  await viewer.waitForFunction(()=>{const v=document.querySelector('#clip-player');return !v.paused&&!v.ended&&v.currentTime>.5&&v.getVideoPlaybackQuality().totalVideoFrames>=5},null,{timeout:15000});
  const replayProgress=await viewer.evaluate(()=>{const v=document.querySelector('#clip-player');return {time:v.currentTime,frames:v.getVideoPlaybackQuality().totalVideoFrames,duration:v.duration}});
  assert(Number.isFinite(replayProgress.duration)&&Math.abs(replayProgress.duration-first.duration)<=.25,'replay decoded duration differs from original');
  await viewer.waitForFunction(before=>{const v=document.querySelector('#clip-player');return v===window.savedVideo&&v.closest('li[data-entry-type="replay"]')&&!v.paused&&v.currentTime>before.time+.2&&v.getVideoPlaybackQuality().totalVideoFrames>=before.frames+5},replayProgress,{timeout:5000});
  stage='paused-intent';
  // Controlled native pause tests the paused state; it is not a claim that this
  // synthetic pause was a trusted user gesture. The sound clicks are trusted.
  assert.equal(await viewer.locator('#stream-sound').getAttribute('aria-pressed'),'true');
  await viewer.click('#stream-sound');
  assert(await viewer.evaluate(()=>document.querySelector('#clip-player').muted));
  await viewer.evaluate(()=>document.querySelector('#clip-player').pause());
  await viewer.waitForFunction(()=>document.querySelector('#clip-player').paused,null,{timeout:5000});
  const pausedAt=await viewer.evaluate(()=>document.querySelector('#clip-player').currentTime);
  await viewer.click('#stream-sound');
  assert(await viewer.evaluate(()=>streamProbe.soundClicks.at(-1)?.trusted));
  await new Promise(resolve=>setTimeout(resolve,300));
  assert(await viewer.evaluate(time=>{const v=document.querySelector('#clip-player');return v.paused&&v.muted&&Math.abs(v.currentTime-time)<.05},pausedAt),'enabling sound restarted a paused replay');
  observations.soundEnablePreservedPause=true;
  checks.samePlayerMountedInReplay=true;

  stage='later-muted-video-live-sound';
  // Finish the deliberately paused replay, then receive a distinct muted clip while
  // the live sound preference stays on. Real browser permission behaviour is observed,
  // rather than forcing its policy through a mocked play() result.
  await viewer.click('#watch-resume');
  await viewer.waitForFunction(()=>document.querySelector('#clip-player')?.classList.contains('hidden')&&/highlight finished/i.test(document.querySelector('#watch-status')?.textContent||''),null,{timeout:Math.ceil(replayProgress.duration*1000)+10000});
  // Sound and replay controls may have moved the reader off following. Return
  // explicitly before the next capture; this does not start or select media.
  observations.laterReturnToWatching={before:await following()};
  await viewer.evaluate(()=>{window.laterLatestTrusted=false;document.querySelector('#timeline-latest').addEventListener('click',e=>{window.laterLatestTrusted=e.isTrusted},{once:true})});
  await viewer.locator('#timeline-latest').click();
  await viewer.waitForFunction(()=>{const f=window.sameEndPilotTest?.sharedLinkState?.()?.following;return f?.reading===false&&f?.focusManaged===false&&f?.directorArmed===true},null,{timeout:10000,polling:100});
  observations.laterReturnToWatching.after=await following();observations.laterReturnToWatching.trusted=await viewer.evaluate(()=>window.laterLatestTrusted);
  assert(observations.laterReturnToWatching.trusted,'return to watching before recapture must be a trusted click');
  await host.click('#moments-stop-global');
  // Every capture and every clone observed so far must have ended before
  // changing the generated source, or old work could contain the new tone.
  await Promise.all([host,viewer].map(p=>p.waitForFunction(()=>streamProbe.captures.every(x=>x.stream.getTracks().every(t=>t.readyState==='ended'))&&streamProbe.clones.every(t=>t.readyState==='ended'),null,{timeout:15000})));
  assert.equal(await host.evaluate(()=>streamProbe.captures.length),1);
  const preRestartIds=[...new Set((await Promise.all([host,viewer].map(p=>p.evaluate(()=>[...document.querySelectorAll('li[data-entry-type="clip"][data-clip-id]')].map(row=>row.dataset.clipId))))).flat())];
  assert(preRestartIds.includes(first.id));
  const signedBaseline=await viewer.evaluate(()=>({ids:streamProbe.signedCards.map(c=>c.id),dropped:streamProbe.signedDropped,errors:streamProbe.signedErrors}));
  assert.equal(signedBaseline.dropped,0,'signed-card baseline overflow');assert.equal(signedBaseline.errors,0,'signed-card verification incomplete');assert(signedBaseline.ids.includes(first.id),'first signed received card absent');
  for(const id of signedBaseline.ids)if(!preRestartIds.includes(id))preRestartIds.push(id);
  observations.signedBaseline={count:signedBaseline.ids.length,overflow:signedBaseline.dropped,verificationErrors:signedBaseline.errors};

  // AudioParam.value immediately after scheduling can still reflect the prior
  // render quantum. Verify the generated source itself, not that property alone.
  await fixture.bringToFront();
  observations.sourceToneChange=await bounded(fixture.evaluate(()=>({before:{state:audio.state,time:audio.currentTime,value:fixtureOsc.frequency.value}})),5000);
  const scheduled=await bounded(fixture.evaluate(async()=>{await audio.resume();const at=audio.currentTime;fixtureOsc.frequency.setValueAtTime(660,at);return {state:audio.state,time:at,value:fixtureOsc.frequency.value}}),7000);
  observations.sourceToneChange.scheduled=scheduled;
  const sourceTone=await bounded(fixture.evaluate(async(start)=>{const deadline=performance.now()+9000,a=fixtureAnalyser,c=audio;let last=null;while(performance.now()<deadline){const bins=new Float32Array(a.frequencyBinCount),wave=new Float32Array(a.fftSize);a.getFloatFrequencyData(bins);a.getFloatTimeDomainData(wave);const band=hz=>Math.max(-120,...[-1,0,1].map(d=>bins[Math.round(hz*a.fftSize/c.sampleRate)+d]));last={state:c.state,time:c.currentTime,value:fixtureOsc.frequency.value,rms:Math.sqrt(wave.reduce((sum,x)=>sum+x*x,0)/wave.length),hz440:band(440),hz660:band(660)};if(last.state==='running'&&last.time>start+.15&&last.rms>.01&&last.hz660>-60&&last.hz660-last.hz440>=12)return {confirmed:true,...last};await new Promise(resolve=>setTimeout(resolve,100))}return {confirmed:false,...last}},scheduled.time),11000);
  observations.sourceToneChange.observed=sourceTone;
  assert(sourceTone.confirmed,'generated 660Hz source did not become measurable before restart');
  const interactionBaseline=await viewer.evaluate(()=>{const p=streamProbe,v=document.querySelector('#clip-player');if(v?.currentSrc&&!p.videoSources.has(v.currentSrc)){if(p.videoSources.size<256)p.videoSources.add(v.currentSrc);else p.videoSourceOverflow++}window.__restartSourceBaseline=new Set(p.videoSources);window.__restartInputBaseline={count:p.trustedInputCount,overflow:p.trustedInputOverflow};return {sourceCount:window.__restartSourceBaseline.size,sourceOverflow:p.videoSourceOverflow,inputOverflow:p.trustedInputOverflow}});
  assert(interactionBaseline.sourceCount>0&&interactionBaseline.sourceOverflow===0&&interactionBaseline.inputOverflow===0,'pre-recapture evidence incomplete');
  observations.sourceIdentity={baselineCount:interactionBaseline.sourceCount,baselineOverflow:interactionBaseline.sourceOverflow,fresh:false};
  observations.viewerInputAfterRecapture={count:null,overflow:null};
  await host.bringToFront();await host.click('#moments-start');
  await host.waitForFunction(()=>streamProbe.captures[1]?.stream.getVideoTracks().some(t=>t.readyState==='live'),null,{timeout:20000});
  const restarted=await host.evaluate(()=>streamProbe.captures[1].readyAt),deadline=Math.min(restarted+135000,recoveryOverallDeadline);
  observations.budgetedRecovery={scope:'Bounded automatic video after recapture; any policy wait is recorded when observed; the stronger 55-second observation is reported separately and the qualified18 failure remains a separate receipt.',strictPostRecapture55:{passed:false,observedAtMs:null},requestedWindowMs:135000,allowedWindowMs:Math.max(0,deadline-restarted),sampleOverflow:0};
  assert(deadline>restarted,'overall runner bound left no observation time');let matched;
  observations.laterSamples=[];
  while(Date.now()<deadline){
    const remaining=deadline-Date.now();if(remaining<900)break;
    const sample=await bounded(viewer.evaluate(async({ids,started})=>{
      const v=document.querySelector('#clip-player'),live=document.querySelector('#programme-live-audio');
      const identity=()=>({id:v?.closest('li[data-entry-type="clip"]')?.dataset.clipId||null,src:v?.currentSrc||null,samePlayer:v===window.savedVideo,paused:v?.paused,muted:v?.muted,time:v?.currentTime,frames:v?.getVideoPlaybackQuality().totalVideoFrames});
      const liveState=()=>({src:live.currentSrc,paused:live.paused,muted:live.muted,time:live.currentTime});const before=identity(),liveBefore=liveState();await new Promise(resolve=>setTimeout(resolve,700));
      const after=identity(),liveAfter=liveState(),{a,c}=streamTone,frequencies=new Float32Array(a.frequencyBinCount),wave=new Float32Array(a.fftSize);a.getFloatFrequencyData(frequencies);a.getFloatTimeDomainData(wave);
      const band=hz=>Math.max(-120,...[-1,0,1].map(d=>frequencies[Math.round(hz*a.fftSize/c.sampleRate)+d]));
      const state=window.sameEndPilotTest?.sharedLinkState?.(),w=state?.viewer?.automaticWait,pending=state?.viewer?.pending,card=streamProbe.signedCards.find(x=>x.id===after.id),now=Date.now(),mono=performance.now();
      const eligibility={sourceFresh:!!after.src&&!window.__restartSourceBaseline.has(after.src),sourceTraceOverflow:streamProbe.videoSourceOverflow,verifiedReceived:!!card,receivedAfterRestart:!!card&&card.receivedAtMs>=started,createdAfterRestart:!!card&&card.issuedAtMs>=started,notInBaseline:!!card&&!ids.includes(card.id),signedDropped:streamProbe.signedDropped,signedErrors:streamProbe.signedErrors};
      const input={count:streamProbe.trustedInputCount-window.__restartInputBaseline.count,overflow:streamProbe.trustedInputOverflow-window.__restartInputBaseline.overflow};const waiting={atMono:mono,reason:w?.reason??null,retryAtMs:w?.retryAtMs??null,retryInMs:Number.isFinite(w?.retryAtMs)?w.retryAtMs-mono:null,pending:!!pending,pendingNew:!!pending&&!ids.includes(pending.clipId),waitMatchesPending:!!w&&!!pending&&w.clipId===pending.clipId,health:state?.policy??null,following:state?.following?{reading:state.following.reading,focusManaged:state.following.focusManaged,directorArmed:state.following.directorArmed}:null,newSignedReceived:streamProbe.signedCards.filter(x=>!ids.includes(x.id)&&x.receivedAtMs>=started&&x.issuedAtMs>=started).length};
      return {before,after,liveBefore,liveAfter,eligibility,waiting,input,rms:Math.sqrt(wave.reduce((sum,x)=>sum+x*x,0)/wave.length),hz440:band(440),hz660:band(660)};
    },{ids:preRestartIds,started:restarted}),Math.max(1,Math.min(remaining,3000)));
    const atMs=Date.now()-restarted,original=observations.budgetedRecovery.strictPostRecapture55;
    if(atMs>=55000&&original.observedAtMs===null)original.observedAtMs=atMs;
    const e=sample.eligibility;observations.viewerInputAfterRecapture=sample.input;assert(sample.input.count===0&&sample.input.overflow===0,'trusted viewer input after recapture or input counter overflow');assert(e.signedDropped===0&&e.signedErrors===0&&e.sourceTraceOverflow===0,'signed-card or source trace incomplete');
    const qualifies=isRestartObservation(sample,preRestartIds)&&e.verifiedReceived&&e.receivedAfterRestart&&e.createdAfterRestart&&e.notInBaseline&&e.sourceFresh;
    if(observations.laterSamples.length<150)observations.laterSamples.push({atMs,waiting:sample.waiting,eligibility:e,newClip:!!sample.after.id&&!preRestartIds.includes(sample.after.id),samePlayer:sample.after.samePlayer,sourcePresent:!!sample.after.src,sameVideoSource:!!sample.before.src&&sample.before.src===sample.after.src,videoPaused:sample.after.paused,videoMuted:sample.after.muted,videoAdvance:sample.after.time-sample.before.time,frameAdvance:sample.after.frames-sample.before.frames,liveSourcePresent:!!sample.liveAfter.src,sameLiveSource:!!sample.liveBefore.src&&sample.liveBefore.src===sample.liveAfter.src,livePaused:sample.liveAfter.paused,liveMuted:sample.liveAfter.muted,liveAdvance:sample.liveAfter.time-sample.liveBefore.time,rms:sample.rms,hz440:sample.hz440,hz660:sample.hz660});else observations.budgetedRecovery.sampleOverflow++;
    if(qualifies){matched=sample;observations.sourceIdentity.fresh=e.sourceFresh;observations.budgetedRecovery.recoveredAtMs=atMs;if(atMs<=55000){original.passed=true;original.observedAtMs=atMs}break}
    await new Promise(resolve=>setTimeout(resolve,Math.max(0,Math.min(200,deadline-Date.now()))));
  }
  observations.budgetedRecovery.endedAtMs=Date.now()-restarted;
  assert.equal(observations.budgetedRecovery.sampleOverflow,0,'observation sample bound exceeded');
  assert(matched&&Date.now()<=deadline,'no new signed muted video and advancing live 660Hz audio before bounded recovery deadline');
  observations.laterClipMs=Date.now()-restarted;observations.laterMutedPermissionRequired=false;observations.laterConcurrent=await proveLiveUnderMutedVideo(viewer,660);
  observations.laterDecodedToneRms=matched.rms;observations.laterDecodedToneBandsDb={hz440:matched.hz440,hz660:matched.hz660};
  // Keep the existing requirement for video progress after selection.
  await viewer.waitForFunction(before=>{const v=document.querySelector('#clip-player');return v===window.savedVideo&&v.currentSrc===before.src&&v.closest('li[data-entry-type="clip"]')?.dataset.clipId===before.id&&v.muted&&!v.paused&&v.currentTime>before.time+.2&&v.getVideoPlaybackQuality().totalVideoFrames>=before.frames+5},matched.before,{timeout:5000});
  observations.sourceIdentity.finalOverflow=await viewer.evaluate(()=>streamProbe.videoSourceOverflow);assert.equal(observations.sourceIdentity.finalOverflow,0,'video source trace overflow');
  observations.viewerInputAfterRecapture=await viewer.evaluate(()=>({count:streamProbe.trustedInputCount-window.__restartInputBaseline.count,overflow:streamProbe.trustedInputOverflow-window.__restartInputBaseline.overflow}));assert(observations.viewerInputAfterRecapture.count===0&&observations.viewerInputAfterRecapture.overflow===0,'trusted viewer input after recapture or counter overflow');
  checks['later-video-within-bounded-window']=true;
  await evidenceScreenshots('success');
  stage='cleanup';
  await host.click('#moments-stop-global');
  await host.waitForFunction(()=>streamProbe.captures.length===2&&streamProbe.captures.every(x=>x.stream.getTracks().every(t=>t.readyState==='ended'))&&streamProbe.clones.every(t=>t.readyState==='ended'),null,{timeout:15000});
  for(const p of pages){await p.click('#leave');await p.waitForFunction(()=>streamProbe.urls.every(u=>streamProbe.revoked.includes(u))&&streamProbe.clones.every(t=>t.readyState==='ended'),null,{timeout:15000});
    const result=await p.evaluate(()=>({microphone:streamProbe.microphone,privateSignalling:streamProbe.privateSignalling}));assert.deepEqual(result,{microphone:0,privateSignalling:0});}
  assert.equal(await host.evaluate(()=>streamProbe.captures.length),2);assert.deepEqual(errors,[]);
  checks.captureCleanupAndPrivacy=true;
} catch(e){const primitive=value=>value===null||['number','boolean'].includes(typeof value)?value:typeof value==='string'?sanitize(value):null;failure={stage,name:sanitize(e?.name||'Error'),reason:sanitize(e?.message||'Controlled acceptance failed'),actual:primitive(e?.actual),expected:primitive(e?.expected),operator:typeof e?.operator==='string'?sanitize(e.operator):null};await collectFailureStates();await evidenceScreenshots('failure');process.exitCode=1}
finally {
  for(const p of pages)if(!p.isClosed())await bounded(p.evaluate(()=>document.querySelector('#leave')?.click())).catch(()=>errors.push('room-cleanup'));
  // owned.close drains resource sampling before its owned-context shutdown.
  if(owned)audit=await owned.close().catch(()=>undefined);
  if(control)await bounded(control.close()).catch(()=>errors.push('server-cleanup'));
}
const after=await hashes(),unchanged=JSON.stringify(before)===JSON.stringify(after);
const required=['singleStreamAndConsent','firstVideoVisibleMutedAndAdvancing','trustedSoundAndDecodedTone','imageChatScoreEditorialCards','incomingTextPreservesReader','samePlayerMountedInReplay','later-video-within-bounded-window','captureCleanupAndPrivacy'];
const report={scenario:'same-end-card-bounded-video/1',passed:!failure&&required.every(x=>checks[x]===true)&&errors.length===0&&audit?.passed&&unchanged,
  publicMode,ciPeerNetworkFlags:process.env.PILOT_LOCAL_LOOPBACK==='1'?['--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns']:[],localLoopbackCandidatesEnabled:process.env.PILOT_LOCAL_LOOPBACK==='1',checks,observations,failure,failureStates,errors,inputsUnchanged:unchanged,before,after,audit,
  scope:'Bounded automatic video after recapture, with a new signed clip and live generated 660 Hz audio; a stricter 55-second observation is reported separately and does not erase qualified18. Explicit transcript and AI opt-out; one owned browser on one Mac; following resumed after reader and playback-control interactions. No 55-second latency, continuous sound, sustained cadence, separate-network, physical-device or physical-listening claim.',
  physicalDevices:false,separateNetworks:false,physicalAudibility:false};
await writeFile(reportPath,JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'});
console.log(JSON.stringify({passed:report.passed,checks,failure,errors,inputsUnchanged:unchanged,normalCleanup:audit?.passed}));
if(!report.passed)process.exitCode=1;

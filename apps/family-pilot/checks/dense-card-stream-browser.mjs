import {OWNED_RESOURCE_INPUTS} from './owned-resource-inputs.mjs';
import {PAGE_ASSETS} from '../photo-assets.mjs';
// First-card acceptance: real tab capture of a generated canvas and tone, with private peers.
// Run from apps/family-pilot after the reviewed build. PILOT_BROWSER, PILOT_VERSION and
// a fresh absolute PILOT_REPORT are required. Public mode also requires private paths in
// PILOT_DEPLOYMENT_FILE and PILOT_SECRET_FILE; never print those inputs or invitations.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, writeFile, readdir} from 'node:fs/promises';
import {createControlServer} from '../server.mjs';
import {launchResourceBrowser as launchOwnedBrowser} from './owned-resource-browser.mjs';

const executablePath=process.env.PILOT_BROWSER, version=process.env.PILOT_VERSION;
const reportPath=process.env.PILOT_REPORT, publicMode=process.env.PILOT_PUBLIC==='1', diagnosticOnly=process.env.PILOT_DENSE_DIAGNOSTIC_ONLY==='1';
assert(executablePath?.startsWith('/') && version && reportPath?.startsWith('/'));
const hash=b=>createHash('sha256').update(b).digest('hex');
const walk=async dir=>(await readdir(dir,{recursive:true,withFileTypes:true}))
  .filter(x=>x.isFile()).map(x=>(x.parentPath||x.path)+'/'+x.name);
const files=[...new Set([...await walk('src'),...await walk('dist'),
  ...(await readdir('.')).filter(n=>n.endsWith('.mjs')||n.endsWith('.mts')),
  'infra/aws-control.mjs','index.html','package-lock.json','checks/dense-card-stream-browser.mjs',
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
          viewportTrace:p?.viewportTrace?{input:p.viewportTrace.input,scroll:p.viewportTrace.scroll,marks:p.viewportTrace.marks}:null,captureCount:p?.captures.length||0,lastCadenceVideo:p?.cadenceVideoSample||null,cadence:p?.cadence?{wanted:p.cadence.wanted,samples:p.cadence.samples,events:p.cadence.events}:null,playAttempts:p?.plays.length||0,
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
  const title='Same End Card Stream Synthetic Fixture 20261104';
  owned=await launchOwnedBrowser({executablePath,version,label:'dense-card-stream',
    autoplayPolicy:'document-user-activation-required',args:[`--auto-select-tab-capture-source-by-title=${title}`]});
  async function makePage(index){
    const context=await owned.browser.newContext(index===1?{viewport:{width:375,height:812},isMobile:true,hasTouch:true}:{viewport:{width:1200,height:900}});
    contexts.push(context);
    await context.addInitScript(()=>{
      const p=window.streamProbe={captures:[],clones:[],microphone:0,urls:[],blobMeta:new Map(),revoked:[],plays:[],soundClicks:[],resumeClicks:[],sockets:[],privateSignalling:0};
      const clone=MediaStreamTrack.prototype.clone, streamClone=MediaStream.prototype.clone;
      MediaStreamTrack.prototype.clone=function(){const t=Reflect.apply(clone,this,[]);p.clones.push(t);return t};
      MediaStream.prototype.clone=function(){const s=Reflect.apply(streamClone,this,[]);p.clones.push(...s.getTracks());return s};
      const display=navigator.mediaDevices?.getDisplayMedia?.bind(navigator.mediaDevices);
      if(display)navigator.mediaDevices.getDisplayMedia=async options=>{
        const s=await display(options);p.captures.push({stream:s,readyAt:Date.now()});return s;
      };
      if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=async()=>{p.microphone++;throw Error('Microphone forbidden in fixture')};
      const make=URL.createObjectURL.bind(URL), revoke=URL.revokeObjectURL.bind(URL);
      URL.createObjectURL=x=>{const u=make(x);if(x instanceof Blob){p.urls.push(u);p.blobMeta.set(u,{bytes:x.size,type:x.type.slice(0,80)})}return u};
      URL.revokeObjectURL=u=>{p.revoked.push(u);return revoke(u)};
      let inSoundClick=false,inResumeClick=false;
      document.addEventListener('click',event=>{
        if(event.target.closest?.('#watch-resume')){p.resumeClicks.push({trusted:event.isTrusted,at:Date.now()});inResumeClick=event.isTrusted;setTimeout(()=>{inResumeClick=false},0)}
        if(event.target.closest?.('#stream-sound')){
          p.soundClicks.push({trusted:event.isTrusted,at:Date.now()});inSoundClick=event.isTrusted;
          setTimeout(()=>{inSoundClick=false},0);
        }
      },true);
      // A bounded rolling history keeps the last sixteen seconds even if a card
      // takes a minute to arrive. IDs stay in page memory; reports contain only
      // the arrival index and whether the mounted card is the requested one.
      const snapshot=(event)=>{const v=document.querySelector('#clip-player'),card=v?.closest('li[data-entry-type]'),r=v?.getBoundingClientRect(),id=card?.dataset.clipId||card?.dataset.parentClipId, arrivals=p.arrivals||[];return {at:Date.now(),event,cardType:card?.dataset.entryType||null,cardIndex:id?arrivals.findIndex(x=>x.id===id)+1:0,wantedMounted:!!p.cadence?.expected&&id===p.cadence.expected,time:v?.currentTime??null,duration:Number.isFinite(v?.duration)?v.duration:null,frames:v?.getVideoPlaybackQuality?.().totalVideoFrames??null,paused:v?.paused??null,ended:v?.ended??null,muted:v?.muted??null,readyState:v?.readyState??null,networkState:v?.networkState??null,error:v?.error?.code??null,srcPresent:!!(v?.currentSrc||v?.getAttribute('src')),blob:p.blobMeta.get(v?.currentSrc||v?.getAttribute('src'))||null,scrollY,focusedId:/^[a-zA-Z0-9_-]{1,80}$/.test(document.activeElement?.id||'')?document.activeElement.id:null,playingJumpHidden:document.querySelector('#stream-playing-jump')?.hidden??null,videoHidden:!!v?.classList.contains('hidden'),resumeHidden:document.querySelector('#watch-resume')?.hidden??null,watchHidden:document.querySelector('#watch-status')?.hidden??null,highlightFinished:/highlight finished/i.test(document.querySelector('#watch-status')?.textContent||''),rect:r?{top:r.top,bottom:r.bottom,width:r.width,height:r.height}:null,viewport:{width:innerWidth,height:innerHeight}}};
      // Separate input and scroll rings keep intentional gestures visible when
      // frequent programmatic/layout scroll events occur. Only navigation keys
      // and fixed element metadata are retained, never field values or URLs.
      p.viewportTrace=null;
      const tracePush=(list,item)=>{list.push(item);if(list.length>256)list.shift()};
      const traceState=(type,target,extra={})=>{const t=target instanceof Element?target:null,v=document.querySelector('#clip-player'),r=v?.getBoundingClientRect(),card=v?.closest('li[data-entry-type]'),id=card?.dataset.clipId||card?.dataset.parentClipId,arrivals=p.arrivals||[];return {at:Date.now(),type,targetId:/^[a-zA-Z0-9_-]{1,80}$/.test(t?.id||'')?t.id:null,targetType:t?.tagName?.toLowerCase()||null,withinTimeline:!!t?.closest('#room-timeline'),withinPlayback:!!t?.closest('#clip-player, [data-entry-type=clip], [data-entry-type=replay], #watch-resume, #stream-playing-jump'),scrollY,cardIndex:id?arrivals.findIndex(x=>x.id===id)+1:0,cardType:card?.dataset.entryType||null,playerHidden:!!v?.classList.contains('hidden'),rect:r?{top:r.top,bottom:r.bottom,width:r.width,height:r.height}:null,viewport:{width:innerWidth,height:innerHeight},...extra}};
      p.traceBegin=()=>{p.viewportTrace={input:[],scroll:[],marks:[]};tracePush(p.viewportTrace.marks,traceState('trace-begin',document.activeElement))};
      p.traceMark=label=>{if(p.viewportTrace)tracePush(p.viewportTrace.marks,traceState(String(label).slice(0,40),document.activeElement))};
      for(const type of ['wheel','touchstart','touchmove','touchend','pointerdown','focusin','keydown','scroll'])document.addEventListener(type,e=>{if(!p.viewportTrace)return;if(type==='keydown'&&!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','PageUp','PageDown','Home','End',' '].includes(e.key))return;const extra={trusted:e.isTrusted,...(type==='keydown'?{key:e.key}:{}),...(type==='wheel'?{deltaY:e.deltaY}:{}),...(type==='pointerdown'?{pointerType:e.pointerType}:{} )};tracePush(type==='scroll'?p.viewportTrace.scroll:p.viewportTrace.input,traceState(type,e.target,extra))},{capture:true,passive:true});
      window.addEventListener('scroll',e=>{if(p.viewportTrace)tracePush(p.viewportTrace.scroll,traceState('window-scroll',document.scrollingElement,{trusted:e.isTrusted}))},{passive:true});
      p.cadencePush=(list,item)=>{list.push(item);if(list.length>160)list.shift()};
      p.cadenceStart=wanted=>{if(p.cadence?.timer)clearInterval(p.cadence.timer);const state=p.cadence={wanted,expected:null,samples:[],events:[],timer:null};state.timer=setInterval(()=>p.cadencePush(state.samples,snapshot('sample')),100);p.cadencePush(state.samples,snapshot('start'))};
      p.cadenceStop=()=>{const c=p.cadence;if(!c)return null;if(c.timer)clearInterval(c.timer);c.timer=null;p.cadencePush(c.samples,snapshot('stop'));return {wanted:c.wanted,samples:c.samples,events:c.events}};
      for(const type of ['loadstart','loadedmetadata','canplay','play','playing','pause','ended','error','waiting','stalled','seeking','seeked','emptied'])document.addEventListener(type,e=>{if(e.target?.id==='clip-player'&&p.cadence)p.cadencePush(p.cadence.events,{...snapshot(type),trusted:e.isTrusted})},true);
      const play=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(){
        if(this.id==='programme-live-audio')p.plays.push({id:this.id,at:Date.now(),inSoundClick,muted:this.muted});
        if(this.id==='clip-player'){p.plays.push({id:this.id,at:Date.now(),inSoundClick,muted:this.muted});if(p.cadence)p.cadencePush(p.cadence.events,{...snapshot('play-call'),inSoundClick,inResumeClick,activation:navigator.userActivation.isActive})}
        const result=Reflect.apply(play,this,[]);if(this.id==='clip-player'&&p.cadence)result?.then?.(()=>{if(p.cadence)p.cadencePush(p.cadence.events,snapshot('play-resolved'))},e=>{if(p.cadence)p.cadencePush(p.cadence.events,{...snapshot('play-rejected'),name:String(e?.name||'Error').slice(0,40)})});return result;
      };
      const WS=WebSocket,wsSend=WS.prototype.send;
      WS.prototype.send=function(data){if(typeof data==='string'&&/card-stream-fixture-|clip-card|clip-replay/.test(data))p.privateSignalling++;return Reflect.apply(wsSend,this,[data])};
      window.WebSocket=new Proxy(WS,{construct(target,args,newTarget){const ws=Reflect.construct(target,args,newTarget);p.sockets.push(ws);return ws}});
    });
    const p=await context.newPage();pages.push(p);
    p.on('pageerror',e=>errors.push('pageerror:'+sanitize(e?.message||e?.name)));
    p.on('request',r=>{const u=new URL(r.url());if(!['http:','https:'].includes(u.protocol))return;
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
    document.querySelector('button').onclick=async event=>{event.currentTarget.hidden=true;window.audio=new AudioContext();const o=audio.createOscillator(),g=audio.createGain();o.frequency.value=440;g.gain.value=.12;o.connect(g).connect(audio.destination);o.start();await audio.resume()};
  </script>`;
  await fixture.route(generatedFixtureUrl,route=>route.fulfill({status:200,contentType:'text/html',headers:{'cache-control':'no-store'},body:generatedFixtureHtml}));const fixtureResponse=await fixture.goto(generatedFixtureUrl);assert.equal(fixtureResponse?.status(),200);assert(!(await fixtureResponse.allHeaders())['content-security-policy']);assert.equal(await fixture.title(),title);
  // This is the source's normal action to start its own generated sound, not a viewer gesture.
  await fixture.click('button');await fixture.waitForFunction(()=>audio.state==='running');
  stage='join';
  assert(await host.locator('#start-chat').isVisible());assert(await host.locator('#start').isHidden());
  assert(await viewer.locator('#watch-mode').isHidden());
  await host.click('#start-chat');await host.waitForFunction(()=>!!document.querySelector('#invite-output').value);
  const invite=await host.locator('#invite-output').inputValue();
  await viewer.fill('#invite-input',invite);await viewer.evaluate(()=>streamProbe.traceBegin());await viewer.click('#join');
  await Promise.all([ready(host),ready(viewer)]);
  // This isolated stream regression explicitly opts out before capture; it does not test defaults.
  await host.click('#clip-ai-options > summary');for(const id of ['commentary-opt-in','clip-caption-opt-in','transcript-opt-in'])await host.uncheck('#'+id);
  assert(await host.locator('#clip-still-opt-in').isChecked(),'still default must survive attachment');
  assert(!(await host.locator('#transcript-opt-in').isChecked()));
  assert(!(await host.locator('#commentary-opt-in').isChecked()));
  assert(!(await host.locator('#clip-caption-opt-in').isChecked()));
  assert(await viewer.locator('#watch-mode').isHidden());checks.singleStreamAndConsent=true;

  await viewer.evaluate(()=>{const seen=new Set();streamProbe.arrivals=[];new MutationObserver(()=>{for(const row of document.querySelectorAll('li[data-entry-type="clip"]')){const id=row.dataset.clipId;if(id&&!seen.has(id)){seen.add(id);streamProbe.arrivals.push({id,at:Date.now()})}}}).observe(document.querySelector('#room-timeline'),{childList:true,subtree:true})});
  stage='capture-and-first-video';await viewer.evaluate(()=>streamProbe.traceMark('capture-start'));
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
  const first=await viewer.evaluate(()=>{const v=document.querySelector('#clip-player');const id=v.closest('li').dataset.clipId,src=v.src;streamProbe.firstEnd=null;v.addEventListener('ended',event=>{if(v.src===src&&v.closest('li[data-entry-type=clip]')?.dataset.clipId===id)streamProbe.firstEnd={at:Date.now(),time:v.currentTime,duration:v.duration,trusted:event.isTrusted}}, {once:true,capture:true});return {id,frames:v.getVideoPlaybackQuality().totalVideoFrames,time:v.currentTime,src:v.src,duration:v.duration}});
  assert(Number.isFinite(first.duration)&&first.duration>=29.5&&first.duration<=36.1,'first decoded clip duration is not approximately 30 seconds');
  observations.firstDecodedDurationSeconds=first.duration;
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
  observations.decodedToneRms=await viewer.evaluate(()=>streamTone.max);observations.firstConcurrent=await proveLiveUnderMutedVideo(viewer,440);checks.trustedSoundAndDecodedTone=true;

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

  await viewer.evaluate(()=>window.savedVideo=document.querySelector('#clip-player'));
  stage='replay';await viewer.evaluate(()=>streamProbe.traceMark('replay-start'));
  // A replay cue for the currently playing clip is intentionally ignored; wait
  // for natural completion before the host shares the same clip again.
  await viewer.waitForFunction(()=>!!streamProbe.firstEnd,null,{timeout:40000});
  observations.firstNaturalEnd=await viewer.evaluate(()=>streamProbe.firstEnd);
  assert(observations.firstNaturalEnd.trusted===true&&Number.isFinite(observations.firstNaturalEnd.duration)&&observations.firstNaturalEnd.time>=observations.firstNaturalEnd.duration-.1,'first clip did not naturally reach its end');
  const hostCard=host.locator(`li[data-entry-type="clip"][data-clip-id="${first.id}"]`);
  await hostCard.getByText('Clip details and options',{exact:true}).click();await hostCard.locator('[data-action="replay"]').click();
  await viewer.waitForFunction(id=>{const v=document.querySelector('#clip-player');return v===window.savedVideo&&v.closest('li[data-entry-type="replay"]')?.dataset.parentClipId===id},first.id,{timeout:30000});
  await viewer.waitForFunction(()=>{const v=document.querySelector('#clip-player');return !v.paused&&!v.ended&&v.currentTime>.5&&v.getVideoPlaybackQuality().totalVideoFrames>=5},null,{timeout:15000});
  const replayProgress=await viewer.evaluate(()=>{const v=document.querySelector('#clip-player');return {time:v.currentTime,frames:v.getVideoPlaybackQuality().totalVideoFrames}});
  await viewer.waitForFunction(before=>{const v=document.querySelector('#clip-player');return v===window.savedVideo&&v.closest('li[data-entry-type="replay"]')&&!v.paused&&v.currentTime>before.time+.2&&v.getVideoPlaybackQuality().totalVideoFrames>=before.frames+5},replayProgress,{timeout:5000});
  stage='paused-intent';await viewer.evaluate(()=>streamProbe.traceMark('pause-intent'));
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

  stage='regular-muted-video-live-sound';await viewer.evaluate(()=>streamProbe.traceMark('replay-resume'));
  await viewer.evaluate(()=>{const v=document.querySelector('#clip-player'),src=v.src,id=v.closest('li[data-entry-type=replay]')?.dataset.parentClipId;if(!id)throw Error('Replay is no longer mounted');streamProbe.replayEnd=null;v.addEventListener('ended',event=>{if(v.src===src&&v.closest('li[data-entry-type=replay]')?.dataset.parentClipId===id)streamProbe.replayEnd={at:Date.now(),time:v.currentTime,duration:v.duration,trusted:event.isTrusted}}, {once:true,capture:true})});
  await viewer.click('#watch-resume');
  await viewer.waitForFunction(()=>!!streamProbe.replayEnd,null,{timeout:40000});
  observations.replayNaturalEnd=await viewer.evaluate(()=>streamProbe.replayEnd);
  assert(observations.replayNaturalEnd.trusted===true&&Number.isFinite(observations.replayNaturalEnd.duration)&&observations.replayNaturalEnd.time>=observations.replayNaturalEnd.duration-.1,'replay did not naturally reach its end');
  await viewer.evaluate(()=>streamProbe.traceMark('replay-finished'));
  observations.viewportTrace=await viewer.evaluate(()=>({input:streamProbe.viewportTrace.input,scroll:streamProbe.viewportTrace.scroll,marks:streamProbe.viewportTrace.marks}));
  if(!diagnosticOnly){
  // The deliberate replay/resume above can leave the reader focused on that
  // replay. Restore following explicitly before testing later automatic cadence;
  // this does not claim uninterrupted following through the replay interaction.
  const followingState=()=>{const x=window.sameEndPilotTest?.sharedLinkState?.();return x?{hook:true,reading:x.following?.reading??null,focusManaged:x.following?.focusManaged??null,focused:x.following?.focused??null,enabled:x.viewer?.enabled??null,manualIntent:x.viewer?.manualIntent??null}: {hook:false}};
  observations.followingAfterReplay={before:await viewer.evaluate(followingState)};
  if(!publicMode)assert(observations.followingAfterReplay.before.hook,'local following evidence unavailable');
  await viewer.locator('#timeline-latest').evaluate(el=>{window.__cadenceLatestClick=null;el.addEventListener('click',event=>{window.__cadenceLatestClick={trusted:event.isTrusted,at:performance.now()}},{capture:true,once:true})});
  await viewer.locator('#timeline-latest').click();
  observations.followingAfterReplay.click=await viewer.evaluate(()=>window.__cadenceLatestClick);
  assert(observations.followingAfterReplay.click?.trusted,'following reset must use a trusted Go to latest click');
  if(observations.followingAfterReplay.before.hook)await viewer.waitForFunction(()=>{const x=window.sameEndPilotTest?.sharedLinkState?.();return x?.following?.reading===false&&x.following.focusManaged===false&&x.viewer.enabled===true&&!x.viewer.manualIntent},null,{timeout:5000,polling:100});
  observations.followingAfterReplay.after=await viewer.evaluate(followingState);
  observations.followingAfterReplay.scope='One trusted Go to latest after the deliberate replay; subsequent clips are automatically selected, and playback may require a trusted resume click.';
  for(let wanted=2;wanted<=3;wanted++){
    await viewer.evaluate(n=>streamProbe.cadenceStart(n),wanted);
    await viewer.waitForFunction(n=>streamProbe.arrivals.length>=n,wanted,{timeout:80000});
    const id=await viewer.evaluate(n=>streamProbe.arrivals[n-1].id,wanted);
    await viewer.evaluate(id=>{streamProbe.cadence.expected=id},id);
    await viewer.waitForFunction(id=>{const v=document.querySelector('#clip-player');return v===window.savedVideo&&v.closest('li[data-entry-type="clip"]')?.dataset.clipId===id&&!!v.getAttribute('src')},id,{timeout:15000});
    await viewer.waitForFunction(()=>{const v=document.querySelector('#clip-player');return !v.paused&&v.currentTime>.2||!document.querySelector('#watch-resume').hidden},null,{timeout:10000});
    const permission=await viewer.evaluate(()=>document.querySelector('#clip-player').paused);
    const resumeCount=await viewer.evaluate(()=>streamProbe.resumeClicks.length);
    observations['clip'+wanted]={permissionRequired:permission,permissionRecovery:{attempted:permission,observedClick:false,trusted:null}};
    if(permission){await viewer.click('#watch-resume');observations['clip'+wanted].permissionRecovery=await viewer.evaluate(before=>{const clicks=streamProbe.resumeClicks.slice(before);return {attempted:true,observedClick:clicks.length>0,trusted:clicks.at(-1)?.trusted??null}},resumeCount);}
    await viewer.waitForFunction(()=>{const v=document.querySelector('#clip-player'),r=v.getBoundingClientRect();streamProbe.cadenceVideoSample={muted:v.muted,paused:v.paused,time:v.currentTime,frames:v.getVideoPlaybackQuality().totalVideoFrames,top:r.top,bottom:r.bottom,height:innerHeight};return v.muted&&!v.paused&&v.currentTime>.5&&v.getVideoPlaybackQuality().totalVideoFrames>=5&&r.top>=0&&r.bottom<=innerHeight},null,{timeout:10000});
    await viewer.evaluate(()=>streamTone.max=0);
    await viewer.waitForFunction(()=>{const a=streamTone.a,b=new Float32Array(a.fftSize);a.getFloatTimeDomainData(b);const rms=Math.sqrt(b.reduce((n,v)=>n+v*v,0)/b.length);streamTone.max=Math.max(streamTone.max,rms);return rms>.01},null,{timeout:5000});
    Object.assign(observations['clip'+wanted],{decodedToneRms:await viewer.evaluate(()=>streamTone.max),concurrent:await proveLiveUnderMutedVideo(viewer,440),cadence:await viewer.evaluate(()=>streamProbe.cadenceStop())});
  }
  observations.arrivalIntervalsMs=await viewer.evaluate(()=>streamProbe.arrivals.slice(1,3).map((x,i)=>x.at-streamProbe.arrivals[i].at));
  assert(observations.arrivalIntervalsMs.every(ms=>ms>=50000&&ms<=75000),'regular cards were not about a minute apart');
  checks.laterDistinctVideoAndSound=true;checks.threeAutomaticMinuteClips=true;
  }
  await evidenceScreenshots(diagnosticOnly?'diagnostic':'success');
  stage='cleanup';
  await host.click('#moments-stop-global');
  await host.waitForFunction(()=>streamProbe.captures.length===1&&streamProbe.captures.every(x=>x.stream.getTracks().every(t=>t.readyState==='ended'))&&streamProbe.clones.every(t=>t.readyState==='ended'),null,{timeout:15000});
  for(const p of pages){await p.click('#leave');await p.waitForFunction(()=>streamProbe.urls.every(u=>streamProbe.revoked.includes(u))&&streamProbe.clones.every(t=>t.readyState==='ended'),null,{timeout:15000});
    const result=await p.evaluate(()=>({microphone:streamProbe.microphone,privateSignalling:streamProbe.privateSignalling}));assert.deepEqual(result,{microphone:0,privateSignalling:0});}
  assert.equal(await host.evaluate(()=>streamProbe.captures.length),1);assert.deepEqual(errors,[]);
  checks.captureCleanupAndPrivacy=true;
} catch(e){failure={stage,name:sanitize(e?.name||'Error'),reason:sanitize(e?.message||'Controlled acceptance failed')};await collectFailureStates();await evidenceScreenshots('failure');process.exitCode=1}
finally {
  for(const p of pages)if(!p.isClosed())await bounded(p.evaluate(()=>{streamProbe.cadenceStop?.();document.querySelector('#leave')?.click()})).catch(()=>errors.push('room-cleanup'));
  for(const c of contexts)await bounded(c.close()).catch(()=>errors.push('context-cleanup'));
  if(owned)audit=await owned.close().catch(()=>undefined);
  if(control)await bounded(control.close()).catch(()=>errors.push('server-cleanup'));
}
const after=await hashes(),unchanged=JSON.stringify(before)===JSON.stringify(after);
const required=['singleStreamAndConsent','firstVideoVisibleMutedAndAdvancing','trustedSoundAndDecodedTone','imageChatScoreEditorialCards','samePlayerMountedInReplay','laterDistinctVideoAndSound','threeAutomaticMinuteClips','captureCleanupAndPrivacy'];
const report={diagnosticOnly,passed:!diagnosticOnly&&!failure&&required.every(x=>checks[x]===true)&&errors.length===0&&audit?.passed&&unchanged,
  publicMode,checks,observations,failure,failureStates,errors,inputsUnchanged:unchanged,before,after,audit,
  scope:diagnosticOnly?'Explicit transcript and AI opt-out; one owned browser on one Mac: generated capture and viewport/input trace through first replay; diagnostic only, no cadence acceptance.':'Explicit transcript and AI opt-out; one owned browser on one Mac: one generated capture, advancing replay, and three automatically selected clips about a minute apart; a trusted Go to latest restores following after the deliberate replay, and playback may require a trusted resume click. Bounded two-minute cadence, not gesture-free playback, uninterrupted following or full-match coverage.',
  physicalDevices:false,separateNetworks:false,physicalAudibility:false};
await writeFile(reportPath,JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'});
console.log(JSON.stringify({passed:report.passed,checks,failure,errors,inputsUnchanged:unchanged,normalCleanup:audit?.passed}));
if(!report.passed&&!diagnosticOnly)process.exitCode=1;if(failure)process.exitCode=1;

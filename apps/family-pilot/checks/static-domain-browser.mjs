import {clickChatPost} from './test-nickname.mjs';
import {OWNED_RESOURCE_INPUTS} from './owned-resource-inputs.mjs';
// Pre-cutover only: locally fulfill reviewed Pages bytes at www.sameend.com.
// DNS, TLS, Pages headers and frame-ancestors are deliberately NOT tested here.
// The control API and signalling WebSocket are the real staged production backend.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile,writeFile,readdir,lstat,realpath} from 'node:fs/promises';
import {resolve,join,dirname,isAbsolute,extname} from 'node:path';
import {launchOwnedBrowser} from './owned-browser.mjs';

const frontend='https://www.sameend.com', untrusted='https://untrusted.invalid';
const env=process.env, reportPath=env.PILOT_REPORT, startedAt=Date.now(), endAt=startedAt+220000;
const hash=b=>createHash('sha256').update(b).digest('hex');
const checks={},observations={},errors=[],contexts=[],pages=[];
let stage='input',failure,owned,audit,secret,backend,assets,fixtureBefore,sourceBefore;
const clean=value=>{let s=String(value||'').split(/[\r\n]/,1)[0];if(secret)s=s.split(secret).join('[secret]');return s.replace(/(?:https?|wss?|data):\S+/gi,'[URL]').replace(/#[^\s]*/g,'[fragment]').replace(/[A-Za-z0-9_-]{20,}/g,'[redacted]').slice(0,160)};
const bounded=async(p,ms=15000)=>{let t;const remaining=Math.min(ms,endAt-Date.now());if(remaining<=0)throw Error('run deadline');try{return await Promise.race([p,new Promise((_,reject)=>{t=setTimeout(()=>reject(Error('operation deadline')),remaining)})])}finally{clearTimeout(t)}};
const call=(fn,ms)=>bounded(Promise.resolve().then(fn),ms);
const privateFile=async path=>{assert(isAbsolute(path||''),'private input path must be absolute');const st=await lstat(path);assert(st.isFile()&&!st.isSymbolicLink()&&st.uid===process.getuid()&&(st.mode&0o077)===0,'private input permissions');return readFile(path)};
const sourceFiles=['index.html','dist/app.js','infra/aws-control.mjs','infra/frontend-origins.mjs','scripts/prepare-pages.mjs','checks/static-domain-browser.mjs',...OWNED_RESOURCE_INPUTS,'checks/owned-browser-safety.mjs','checks/owned-process-native.c','checks/owned-process-native-state.mjs'];
const walk=async d=>(await readdir(d,{withFileTypes:true,recursive:true})).filter(x=>x.isFile()).map(x=>join(x.parentPath||x.path,x.name)).sort();
const digestFiles=async paths=>Object.fromEntries(await Promise.all(paths.map(async p=>[p,hash(await readFile(p))])));
const contentType=path=>({'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.wasm':'application/wasm','.woff2':'font/woff2','.json':'application/json','.bin':'application/octet-stream','.onnx':'application/octet-stream'}[extname(path)]||'application/octet-stream');
const ready=p=>p.waitForFunction(()=>document.querySelector('#chat-status')?.textContent.startsWith('1 chat connection')&&!document.querySelector('#chat-send')?.disabled&&probe.sockets.at(-1)?.readyState===WebSocket.OPEN&&probe.channels.some(c=>c.label.includes('room-chat')&&c.readyState==='open'),null,{timeout:20000});
const row=(p,t)=>p.locator('#room-timeline > li[data-entry-type="text"]').filter({hasText:t});
async function send(p,t){await call(()=>p.fill('#chat-text',t));await call(()=>clickChatPost(p));await call(()=>p.waitForFunction(t=>[...document.querySelectorAll('#room-timeline > li[data-entry-type="text"]')].some(e=>e.textContent.includes(t)&&e.textContent.toLowerCase().includes('accepted by 1')),t,{timeout:15000}));}
try {
 assert.equal(env.PILOT_DOMAIN_PREFLIGHT,'1','explicit preflight required');
 assert(isAbsolute(env.PILOT_PAGES_DIR||'')&&isAbsolute(env.PILOT_BROWSER||'')&&env.PILOT_VERSION&&isAbsolute(reportPath||''),'absolute paths and browser version required');
 const reportDir=await lstat(dirname(reportPath));assert(reportDir.isDirectory()&&reportDir.uid===process.getuid()&&(reportDir.mode&0o077)===0,'private report directory required');
 try{await lstat(reportPath);throw Error('report must be fresh')}catch(e){if(e.code!=='ENOENT')throw e}
 const prepared=await realpath(env.PILOT_PAGES_DIR),manifestBytes=await readFile(join(prepared,'manifest.json'));
 const manifest=JSON.parse(manifestBytes);assert.equal(manifest.version,1);assert.equal(manifest.assets.length,20);
 assets=new Map();for(const a of manifest.assets){assert(/^\/(?!\/)[a-zA-Z0-9_./-]+$/.test(a.path)&&!a.path.split('/').includes('..')&&!assets.has(a.path));const bytes=await readFile(join(prepared,a.path));assert.equal(bytes.length,a.bytes);assert.equal(hash(bytes),a.sha256);assets.set(a.path,bytes)}
 assert(assets.has('/index.html'));assert.equal((await readFile(join(prepared,'CNAME'),'utf8')).trim(),'www.sameend.com');
 const fixturePaths=await walk(prepared);assert.equal(fixturePaths.length,23,'only prepared manifest assets and metadata expected');fixtureBefore=await digestFiles(fixturePaths);
 sourceBefore=await digestFiles([...sourceFiles,...await walk('src'),env.PILOT_BROWSER,process.execPath]);
 const deploy=JSON.parse(await privateFile(env.PILOT_DEPLOYMENT_FILE));const raw=Array.isArray(deploy)?deploy.find(x=>x.OutputKey==='FrontendUrl')?.OutputValue:deploy.FrontendUrl;
 backend=new URL(raw).origin;assert.equal(new URL(backend).protocol,'https:');assert.notEqual(backend,frontend);
 secret=(await privateFile(env.PILOT_SECRET_FILE)).toString().trim();assert(secret.length>=16);
 const html=assets.get('/index.html').toString();assert(html.includes(`content="${backend}"`),'prepared control origin must match staged backend');
 const title='Same End Preflight '+randomUUID();
 owned=await call(()=>launchOwnedBrowser({executablePath:env.PILOT_BROWSER,version:env.PILOT_VERSION,label:'static-domain',autoplayPolicy:'document-user-activation-required',args:[`--auto-select-tab-capture-source-by-title=${title}`]}),30000);
 async function context(kind='normal'){
  const c=await call(()=>owned.browser.newContext(kind==='viewer'?{viewport:{width:375,height:812},isMobile:true,hasTouch:true}:{viewport:{width:1200,height:900}}));contexts.push(c);
  await call(()=>c.addInitScript(()=>{
   const p=window.probe={captures:[],clones:[],microphone:0,sockets:[],channels:[],soundClicks:[],plays:[],displayCalls:0,displayRejections:[]};
   const tc=MediaStreamTrack.prototype.clone,sc=MediaStream.prototype.clone;
   MediaStreamTrack.prototype.clone=function(){const t=Reflect.apply(tc,this,[]);p.clones.push(t);return t};MediaStream.prototype.clone=function(){const s=Reflect.apply(sc,this,[]);p.clones.push(...s.getTracks());return s};
   const display=navigator.mediaDevices?.getDisplayMedia?.bind(navigator.mediaDevices);if(display)navigator.mediaDevices.getDisplayMedia=async o=>{p.displayCalls++;try{const s=await display(o);p.captures.push({stream:s,at:Date.now()});return s}catch(e){p.displayRejections.push(String(e?.name||'Error').slice(0,50));throw e}};
   if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=async()=>{p.microphone++;throw Error('Microphone forbidden')};
   let inClick=false;document.addEventListener('click',e=>{if(e.target.closest?.('#stream-sound')){inClick=e.isTrusted;p.soundClicks.push(e.isTrusted);setTimeout(()=>inClick=false,0)}},true);
   const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){if(this.id==='clip-player')p.plays.push({inClick,muted:this.muted});return Reflect.apply(play,this,[])};
   const WS=WebSocket,PC=RTCPeerConnection;window.WebSocket=new Proxy(WS,{construct(t,a,n){const w=Reflect.construct(t,a,n);p.sockets.push(w);return w}});
   window.RTCPeerConnection=new Proxy(PC,{construct(t,a,n){const pc=Reflect.construct(t,a,n),create=pc.createDataChannel.bind(pc);pc.createDataChannel=(...a)=>{const ch=create(...a);p.channels.push(ch);return ch};pc.addEventListener('datachannel',e=>p.channels.push(e.channel));return pc}});
  }));
  await call(()=>c.route('**/*',async route=>{const req=route.request(),u=new URL(req.url());
   if(u.origin===frontend){const path=u.pathname==='/'?'/index.html':u.pathname;if(req.method()!=='GET'||u.search||!assets.has(path)){errors.push('unexpected-static-request');return route.abort()}
    let bytes=assets.get(path);if(kind==='bad-meta'&&path==='/index.html')bytes=Buffer.from(bytes.toString().replace(`content="${backend}"`,'content="http://invalid.example"'));
    return route.fulfill({status:200,headers:{'content-type':contentType(path)},body:bytes});}
   if(u.origin===untrusted&&u.pathname==='/'){return route.fulfill({status:200,headers:{'content-type':'text/html; charset=utf-8'},body:'<!doctype html><title>Untrusted fixture</title>'})}
   if(u.origin===backend&&['/api/config','/api/rooms','/api/socket-ticket'].includes(u.pathname)&&!u.search){if((req.postData()||'').includes('domain-preflight-chat-'))errors.push('chat-in-http');return route.continue()}
   if(['http:','https:'].includes(u.protocol)){errors.push('unexpected-http-request');return route.abort()}return route.continue();
  }));return c;
 }
 // Meta CSP is exercised by the JS-enabled browser. No synthetic HTTP CSP is added.
 stage='csp';const csp=await context(), cp=await call(()=>csp.newPage());
 await call(()=>cp.goto(frontend+'/'));await call(()=>cp.waitForFunction(()=>!document.querySelector('#start-chat')?.disabled,null,{timeout:20000}));
 const policy=await call(()=>cp.evaluate(async()=>{window.__inlineExecuted=false;let blocked=[];document.addEventListener('securitypolicyviolation',e=>blocked.push(e.effectiveDirective));const s=document.createElement('script');s.textContent='window.__inlineExecuted=true';document.body.append(s);let denied=false;try{await fetch('https://unlisted.invalid/probe')}catch{denied=true}await new Promise(r=>setTimeout(r,150));return {inline:window.__inlineExecuted,denied,blocked}}));
 assert.equal(policy.inline,false);assert(policy.denied&&policy.blocked.includes('script-src-elem')&&policy.blocked.includes('connect-src'));checks.metaCspBrowser=true;
 const config=await call(()=>cp.evaluate(async origin=>{const r=await fetch(origin+'/api/config');return {status:r.status,data:await r.json()}},backend));assert.equal(config.status,200);assert.equal(config.data.testMode,false);assert.equal(config.data.chatRoomProfile,'semk2-room/1');assert.equal(new URL(config.data.signalUrl).protocol,'wss:');checks.productionConfig=true;
 stage='embedded-guard';const frameContext=await context(),outer=await call(()=>frameContext.newPage());let frameApi=0;
 outer.on('request',r=>{try{if(new URL(r.url()).origin===backend&&r.frame()!==outer.mainFrame())frameApi++}catch{}});
 await call(()=>outer.goto(untrusted+'/'));await call(()=>outer.evaluate(url=>{const f=document.createElement('iframe');f.src=url;document.body.append(f)},frontend+'/'));
 await call(()=>outer.waitForFunction(()=>document.querySelector('iframe')?.contentWindow?.document?.body?.textContent.includes('opened directly'),null,{timeout:10000})).catch(async()=>{const f=outer.frames().find(x=>x.url().startsWith(frontend));assert(f);await call(()=>f.waitForFunction(()=>document.body.textContent.includes('opened directly'),null,{timeout:10000}))});
 assert.equal(frameApi,0);checks.frameGuardBeforeApi=true;
 stage='invalid-control';const bad=await context('bad-meta'),bp=await call(()=>bad.newPage());let badApi=0;bp.on('request',r=>{if(new URL(r.url()).origin===backend)badApi++});await call(()=>bp.goto(frontend+'/'));await call(()=>bp.waitForFunction(()=>document.body.textContent.includes('configuration is invalid'),null,{timeout:10000}));assert.equal(badApi,0);checks.invalidControlBeforeApi=true;
 stage='untrusted-cors';const wrong=await context(),wp=await call(()=>wrong.newPage());await call(()=>wp.goto(untrusted+'/'));
 const denied=await call(()=>wp.evaluate(async url=>{try{const r=await fetch(url+'/api/config');return {readable:true,status:r.status}}catch{return {readable:false}}},backend));assert.equal(denied.readable,false);
 const deniedResponse=await call(()=>fetch(backend+'/api/config',{headers:{Origin:untrusted},redirect:'error'}));assert.equal(deniedResponse.status,403);checks.untrustedOriginDenied=true;
 // The security assertions are complete; close these four isolated contexts before capture.
 stage='close-security-contexts';for(const c of [csp,frameContext,bad,wrong]){await call(()=>c.close());contexts.splice(contexts.indexOf(c),1)}
 stage='join';const hc=await context(),vc=await context('viewer'),host=await call(()=>hc.newPage()),viewer=await call(()=>vc.newPage());pages.push(host,viewer);
 for(const p of pages){p.on('pageerror',()=>errors.push('app-page-error'));p.on('websocket',ws=>{try{if(new URL(ws.url()).protocol!=='wss:'||ws.url()!==config.data.signalUrl)errors.push('unexpected-websocket')}catch{errors.push('unexpected-websocket')}})}
 const hostUrl=new URL(frontend);hostUrl.hash=new URLSearchParams({host:secret}).toString();await call(()=>host.goto(hostUrl.href));await call(()=>viewer.goto(frontend+'/'));
 for(const p of pages)await call(()=>p.waitForFunction(()=>!document.querySelector('#start-chat')?.disabled,null,{timeout:20000}));
 await call(()=>host.click('#start-chat'));await call(()=>host.waitForFunction(()=>!!document.querySelector('#invite-output').value,null,{timeout:20000}));const invite=await call(()=>host.locator('#invite-output').inputValue());assert.equal(new URL(invite).origin,frontend);
 await call(()=>viewer.fill('#invite-input',invite));await call(()=>viewer.click('#join'));await Promise.all(pages.map(p=>call(()=>ready(p),25000)));
 const first='domain-preflight-chat-first';await send(host,first);await call(()=>row(viewer,first).waitFor({timeout:15000}));
 const sockets=await call(()=>viewer.evaluate(()=>probe.sockets.length));await call(()=>viewer.click('#rejoin'));await call(()=>viewer.waitForFunction(n=>probe.sockets.length>n,sockets,{timeout:20000}));await call(()=>ready(viewer),25000);assert.equal(await call(()=>row(viewer,first).count()),1);await send(viewer,'domain-preflight-chat-resumed');checks.createJoinChatAckAndRejoin=true;
 await call(()=>host.click('#clip-ai-options > summary'));for(const id of ['transcript-opt-in','commentary-opt-in','clip-caption-opt-in']){await call(()=>host.uncheck('#'+id));assert.equal(await call(()=>host.locator('#'+id).isChecked()),false)}assert(await call(()=>host.locator('#clip-still-opt-in').isChecked()));checks.aiOptOutBeforeCapture=true;
 stage='fixture';const fixture=await call(()=>hc.newPage());await call(()=>fixture.setContent(`<!doctype html><title>${title}</title><style>html,body{margin:0;background:#173b31}canvas{width:100vw;height:100vh}button{position:fixed;top:1em;left:1em}</style><button>Start tone</button><canvas width="640" height="360"></canvas><script>const c=document.querySelector('canvas').getContext('2d');let n=0;setInterval(()=>{c.fillStyle='#173b31';c.fillRect(0,0,640,360);c.fillStyle='#ffd658';c.fillRect((n++*11)%560,100,80,80);c.font='30px sans-serif';c.fillText('FICTIONAL MATCH',20,45)},50);document.querySelector('button').onclick=async e=>{e.target.hidden=true;window.audio=new AudioContext();const o=audio.createOscillator(),g=audio.createGain();o.frequency.value=440;g.gain.value=.12;o.connect(g).connect(audio.destination);o.start();await audio.resume()}</script>`));assert.equal(await call(()=>fixture.title()),title,'capture fixture title mismatch');assert.equal(await call(()=>fixture.url()),'about:blank','capture fixture must stay in memory');await call(()=>fixture.click('button'));await call(()=>fixture.waitForFunction(()=>audio.state==='running'));
 stage='capture-checkpoint';await call(()=>owned.checkpoint('before-domain-capture'));stage='capture-focus-host';await call(()=>host.bringToFront());stage='capture-click';await call(()=>host.click('#moments-start'));stage='capture-await-display';await call(()=>host.waitForFunction(()=>probe.captures[0]?.stream.getVideoTracks().some(t=>t.readyState==='live'),null,{timeout:20000}),21000);stage='capture-audio-track';assert(await call(()=>host.evaluate(()=>probe.captures[0].stream.getAudioTracks().some(t=>t.readyState==='live'))),'capture has no live audio track');const captureAt=await call(()=>host.evaluate(()=>probe.captures[0].at));
 stage='capture-first-card';
 await call(()=>viewer.waitForFunction(()=>!!document.querySelector('li[data-entry-type="clip"]'),null,{timeout:Math.max(1,captureAt+55000-Date.now())}),Math.max(1,captureAt+55000-Date.now()));observations.firstCardMs=Date.now()-captureAt;assert(observations.firstCardMs<=55000);
 stage='capture-visible-video';await call(()=>viewer.waitForFunction(()=>{const v=document.querySelector('#clip-player'),r=v?.getBoundingClientRect();return !!v?.closest('li[data-entry-type="clip"]')&&r?.width>0&&r.height>0&&r.top>=0&&r.bottom<=innerHeight&&v.muted&&!v.paused&&v.currentTime>.5&&v.getVideoPlaybackQuality().totalVideoFrames>=5},null,{timeout:15000}));
 stage='capture-duration-and-progress';const firstVideo=await call(()=>viewer.evaluate(()=>{const v=document.querySelector('#clip-player');return {duration:v.duration,time:v.currentTime,frames:v.getVideoPlaybackQuality().totalVideoFrames}}));assert(Number.isFinite(firstVideo.duration)&&firstVideo.duration>=29.5&&firstVideo.duration<36);await call(()=>viewer.waitForFunction(b=>{const v=document.querySelector('#clip-player');return v.currentTime>b.time+.2&&v.getVideoPlaybackQuality().totalVideoFrames>=b.frames+5},firstVideo,{timeout:5000}));observations.firstDecodedSeconds=firstVideo.duration;checks.firstVideoVisibleMutedAdvancing=true;
 stage='sound';await call(()=>viewer.click('#stream-sound'));const gesture=await call(()=>viewer.evaluate(()=>({click:probe.soundClicks.at(-1),plays:probe.plays})));assert(gesture.click&&gesture.plays.some(x=>x.inClick));await call(()=>viewer.evaluate(async()=>{const v=document.querySelector('#clip-player'),c=new AudioContext(),a=c.createAnalyser();a.fftSize=2048;c.createMediaElementSource(v).connect(a);a.connect(c.destination);await c.resume();window.tone={c,a}}));await call(()=>viewer.waitForFunction(()=>{const a=tone.a,b=new Float32Array(a.fftSize);a.getFloatTimeDomainData(b);tone.rms=Math.sqrt(b.reduce((s,x)=>s+x*x,0)/b.length);return tone.rms>.01},null,{timeout:5000}));observations.decodedRms=await call(()=>viewer.evaluate(()=>tone.rms));checks.trustedSoundAndDecodedAudio=true;
 stage='image';await call(()=>viewer.waitForFunction(()=>{const i=document.querySelector('li[data-entry-type="image"] img');return i?.complete&&i.naturalWidth>0},null,{timeout:30000}),32000);checks.imageReady=true;
 stage='cleanup';await call(()=>host.click('#moments-stop-global'));for(const p of pages){await call(()=>p.click('#leave'));await call(()=>p.waitForFunction(()=>probe.captures.every(x=>x.stream.getTracks().every(t=>t.readyState==='ended'))&&probe.clones.every(t=>t.readyState==='ended'),null,{timeout:15000}));assert.equal(await call(()=>p.evaluate(()=>probe.microphone)),0)}checks.captureAndRoomCleanup=true;
 assert.deepEqual(errors,[]);
} catch(e){failure={stage,name:clean(e?.name||'Error'),reason:clean(e?.message||'Preflight did not complete')};
 // Only bounded, non-identifying capture state; never collect invitation, DOM or URLs.
 if(stage.startsWith('capture-')&&pages[0]&&!pages[0].isClosed())try{const state=await call(()=>pages[0].evaluate(()=>({displayCalls:probe.displayCalls,displayRejections:probe.displayRejections,captures:probe.captures.map(x=>x.stream.getTracks().map(t=>({kind:t.kind,state:t.readyState}))),buttonDisabled:document.querySelector('#moments-start')?.disabled??null,socketOpen:probe.sockets.at(-1)?.readyState===WebSocket.OPEN,momentsStatus:document.querySelector('#moments-status')?.textContent||'',audioStatus:document.querySelector('#moments-audio-status')?.textContent||''})),3000);state.momentsStatus=clean(state.momentsStatus);state.audioStatus=clean(state.audioStatus);observations.captureFailure=state}catch{observations.captureFailure={unavailable:true}}
 process.exitCode=1}
finally {
 // Reserve the final 20 seconds of the 240-second run for owned shutdown.
 const cleanupBound=async(p,ms)=>{let t;try{return await Promise.race([p,new Promise((_,reject)=>{t=setTimeout(()=>reject(Error('cleanup deadline')),ms)})])}finally{clearTimeout(t)}};
 for(const p of pages)if(!p.isClosed())await cleanupBound(p.evaluate(()=>document.querySelector('#leave')?.click()),1000).catch(()=>errors.push('room-cleanup'));
 for(const c of contexts)await cleanupBound(c.close(),1000).catch(()=>errors.push('context-cleanup'));
 if(owned)audit=await cleanupBound(owned.close(),Math.max(1,startedAt+240000-Date.now())).catch(()=>{errors.push('browser-cleanup');return undefined});
}
let fixtureAfter,sourceAfter;try{if(fixtureBefore)fixtureAfter=await digestFiles(Object.keys(fixtureBefore));if(sourceBefore)sourceAfter=await digestFiles(Object.keys(sourceBefore))}catch{errors.push('hash-recheck-failed')}
const unchanged=!!fixtureBefore&&!!sourceBefore&&JSON.stringify(fixtureBefore)===JSON.stringify(fixtureAfter)&&JSON.stringify(sourceBefore)===JSON.stringify(sourceAfter);
const required=['metaCspBrowser','productionConfig','frameGuardBeforeApi','invalidControlBeforeApi','untrustedOriginDenied','createJoinChatAckAndRejoin','aiOptOutBeforeCapture','firstVideoVisibleMutedAdvancing','trustedSoundAndDecodedAudio','imageReady','captureAndRoomCleanup'];
const report={passed:!failure&&!errors.length&&unchanged&&audit?.passed===true&&required.every(k=>checks[k]),stage,checks,observations,failure,errors,inputsUnchanged:unchanged,fixtureBefore,fixtureAfter,sourceBefore,sourceAfter,normalOwnedCleanup:audit?.passed===true,ownedAudit:audit??null,elapsedMs:Date.now()-startedAt,scope:'Pre-cutover: prepared 20 static assets locally fulfilled at branded origin; actual production control API and WSS. Static responses bypass DNS and TLS; no HTTP CSP or frame-ancestors parity. One owned browser on one Mac, generated canvas and tone, AI features opted out. No physical-device, independent-network or physical listening claim.',physicalDevices:false,separateNetworks:false,physicalAudibility:false};
if(reportPath&&isAbsolute(reportPath)){try{await writeFile(reportPath,JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'})}catch{process.exitCode=1}}
console.log(JSON.stringify({passed:report.passed,stage,failure:failure?{stage:failure.stage,name:failure.name}:null,checks,errors,inputsUnchanged:unchanged,normalOwnedCleanup:report.normalOwnedCleanup}));if(!report.passed)process.exitCode=1;

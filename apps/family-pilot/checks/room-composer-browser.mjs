import {OWNED_RESOURCE_INPUTS} from './owned-resource-inputs.mjs';
// Focused persistent-composer qualification. Component media is a generated
// local Blob; the app cases use synthetic local P2P chat only. No programme,
// HTTP media fallback, capture permission, ASR or AI request occurs.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {access,mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {dirname,join,resolve} from 'node:path';
import {build} from 'esbuild';
import {createControlServer} from '../server.mjs';
import {FONT_ASSETS} from '../font-assets.mjs';
import {launchResourceBrowser} from './owned-resource-browser.mjs';
import {checkSocialVideoIntent, socialVideoCompanions, socialVideoViewports} from './social-video-intent-case.mjs';

export const fixtureSource=String.raw`
import {createTimelineView} from './src/timeline-view';
import {createClipCardStage} from './src/clip-card-stage';
import {createMediaAnchoring} from './src/media-anchoring';
import {createDirectorScroll} from './src/director-scroll';
import {readableViewport} from './src/readable-viewport';
import {createRoomComposerLayout} from './src/room-composer-layout';
const $=(id:string)=>document.getElementById(id)!;
const list=$('room-timeline') as HTMLOListElement,panel=$('session-panel');
const video=$('clip-player') as HTMLVideoElement,audio=$('clip-audio-player') as HTMLAudioElement;
const input=$('chat-text') as HTMLInputElement,name=$('chat-name') as HTMLInputElement,latest=$('timeline-latest') as HTMLButtonElement;
const composer=$('room-composer'),stream=$('room-stream'),composerLayout=createRoomComposerLayout(composer,{write:change=>director.write(change)});
const director=createDirectorScroll(list),anchors=createMediaAnchoring(panel);
const events:any[]=[],scrollEvents:any[]=[],explicitScrollWrites:any[]=[],explicitScrollDetails:any[]=[];const nativeScrollBy=window.scrollBy.bind(window),nativeScrollTo=window.scrollTo.bind(window),nativeScrollIntoView=Element.prototype.scrollIntoView;window.scrollBy=((...args:any[])=>{explicitScrollWrites.push('window.scrollBy');if(explicitScrollDetails.length<100)explicitScrollDetails.push({method:'window.scrollBy',top:typeof args[0]==='object'?args[0]?.top:args[1],left:typeof args[0]==='object'?args[0]?.left:args[0],behavior:typeof args[0]==='object'?args[0]?.behavior:undefined});return nativeScrollBy(...args as [any])}) as typeof window.scrollBy;window.scrollTo=((...args:any[])=>{explicitScrollWrites.push('window.scrollTo');return nativeScrollTo(...args as [any])}) as typeof window.scrollTo;Element.prototype.scrollIntoView=function(...args:any[]){explicitScrollWrites.push('element.scrollIntoView');return nativeScrollIntoView.apply(this,args as [any])};
for(const type of ['input','wheel','click','keydown'])addEventListener(type,e=>{if(events.length<100)events.push({type,trusted:e.isTrusted})},true);
addEventListener('scroll',()=>{if(scrollEvents.length<100)scrollEvents.push({owned:director.ownsWindow(),following:panel.classList.contains('media-following')})},{passive:true});
const now=Date.UTC(2026,10,8,12),card={clipId:'base',caption:'Synthetic recorded moment',issuedAtMs:now,durationMs:30000,totalBytes:4096,signature:'fixture-parent',manifest:{sha256:'0'.repeat(64)}};
const picture='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#264e3f"/><circle cx="160" cy="90" r="40" fill="#e6d665"/></svg>');
let items:any[]=[],sequence=0,videoSelection:any,audioSelection:any,blobUrl='',recordingTracks:MediaStreamTrack[]=[],analysis:any;
type VideoIntentPhase='offered'|'retry'|'preparing'|'ready'|'unavailable';
let videoIntent:{phase:VideoIntentPhase;companion:string;actions:string[]}|undefined;
const state=()=>({available:videoIntent?.phase==='unavailable'?0:1,local:!videoIntent||videoIntent.phase==='ready',
 manualGet:videoIntent?.phase==='preparing'?'preparing' as const:undefined,manualProgress:.5,
 manualFailed:videoIntent?.phase==='retry',busy:false,card,picture:!videoIntent||videoIntent.companion==='picture'?{url:picture,width:320,height:180,available:true,busy:false}:undefined,momentPicture:{local:true,reported:true}});
const view=createTimelineView(list,$('timeline-announcement'),latest,state,(id,kind)=>{
 if(videoIntent&&id===card.clipId){videoIntent.actions.push(kind);if(kind==='play')void select('video')}
},undefined,()=>false,undefined,()=> 'current',undefined,undefined,undefined,{
 audioState:()=>({parent:card,available:1,local:!videoIntent||videoIntent.companion==='audio',busy:false,selected:!!audioSelection}),
 playAudio:()=>{videoIntent?.actions.push('listen')}
},director);
const videoStage=createClipCardStage({playback:$('clip-playback'),media:video,parking:$('clip-player-parking'),timeline:list,jump:$('video-jump') as HTMLButtonElement,target:s=>view.mediaTarget(s),ready:()=>!!video.getAttribute('src'),ownsDirectorScroll:()=>director.ownsWindow(),moveOwned:t=>director.move(t,'nearest'),onFollowingMediaChange:anchors.owner('video')});
const audioStage=createClipCardStage({playback:$('audio-playback'),media:audio,parking:$('audio-player-parking'),timeline:list,jump:$('audio-jump') as HTMLButtonElement,target:s=>view.audioMediaTarget(s.clipId),ready:()=>!!audio.getAttribute('src'),ownsDirectorScroll:()=>director.ownsWindow(),moveOwned:t=>director.move(t,'nearest'),onFollowingMediaChange:anchors.owner('audio')});
const frame=()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())));
function render(){
 view.render(items);
 // The social timeline folds picture and audio entries into their parent clip.
 for(const item of items){const target=view.directorTarget(item.key);if(target)target.dataset.fixtureKey=item.key}
 view.layoutMedia(()=>{videoStage.update(videoSelection);audioStage.update(audioSelection)})
}
const text=(id:string,words:string)=>({key:'text:'+id,type:'text',value:{id,name:'Fixture',text:words,role:'viewer',own:false,recipients:[],queued:[],accepted:[],arrivedAtMs:now+sequence++}});
function reset(many=false){
 video.pause();audio.pause();videoSelection=audioSelection=undefined;videoStage.clear();audioStage.clear();view.clear();saved=undefined;document.activeElement instanceof HTMLElement&&document.activeElement.blur();input.value='';name.value='';if(analysis)analysis.lastTone=undefined;$('delivery-hold-note').hidden=true;document.body.style.fontSize='';latest.style.fontSize='';latest.parentElement!.style.fontSize='';
 items=[text('old','Older synthetic message.'),{key:'clip:base',type:'clip',value:card},{key:'image:base',type:'image',value:{clipId:'base',version:'semk2-clip-still/1',atMs:1000,issuedAtMs:now,width:320,height:180}},{key:'audio:base',type:'audio',value:{clipId:'base',issuedAtMs:now,durationMs:30000,audioDescriptor:{lengthBytes:4096}}},text('reader','Read this synthetic passage while newer events arrive. Its keyed row, words and position should remain available. '.repeat(3)),{key:'transcript:one',type:'transcript',value:{members:[{id:'one',text:'A synthetic excerpt for timeline ordering.',startMs:0,endMs:2000,signature:'fixture-one',issuedAtMs:now}]}},{key:'match:score',type:'match',value:{id:'score',kind:'score',issuedAtMs:now,score:{home:'Synthetic home',away:'Synthetic away',homeGoals:2,awayGoals:1,minute:72}}},text('latest','Newest synthetic message.')];
 if(many)for(let i=0;i<16;i++)items.push(text('seed-'+i,'Synthetic stream entry '+i+'. A short readable line makes the real document scroll. '.repeat(3)));
 render();composerLayout.update();scrollTo({top:0,left:0,behavior:'instant'});events.length=0;scrollEvents.length=0;
}
function prepend(count=1){for(let i=0;i<count;i++){const id='arrival-'+sequence;items.push(text(id,'New synthetic arrival '+id+'. '.repeat(5)))}render()}
const textLines=(node:Element)=>{const range=document.createRange();range.selectNodeContents(node);return range.getClientRects().length};
const box=(node:Element|null)=>node?.getBoundingClientRect().toJSON()||null;
let saved:any;
function save(kind:string){const node=kind==='reader'?(view.directorTarget('text:reader')!.querySelector('.card-body')||view.directorTarget('text:reader')):kind==='editor'?input:kind==='audio'?$('audio-playback'):video;saved={kind,node,top:node!.getBoundingClientRect().top,rect:box(node!),bounds:readableViewport(list),source:(kind==='audio'?audio:video).currentSrc,time:(kind==='audio'?audio:video).currentTime,video,audio,selection:[input.selectionStart,input.selectionEnd],value:input.value,nameValue:name.value,input,name,scrollY};scrollEvents.length=0;explicitScrollWrites.length=0;explicitScrollDetails.length=0;return snapshot()}
function snapshot(){
 const bounds=readableViewport(list),native=(media:HTMLMediaElement)=>({time:media.currentTime,paused:media.paused,ended:media.ended,readyState:media.readyState,hidden:media.hidden,hasSource:!!media.currentSrc,frames:media instanceof HTMLVideoElement?media.getVideoPlaybackQuality().totalVideoFrames:null,rect:box(media)});
 return {scrollBehavior:getComputedStyle(document.documentElement).scrollBehavior,explicitScrollWrites:[...explicitScrollWrites],explicitScrollDetails:[...explicitScrollDetails],order:[...list.children].map(n=>(n as HTMLElement).dataset.fixtureKey),scrollY,document:{scrollHeight:document.documentElement.scrollHeight,clientHeight:document.documentElement.clientHeight,scrollMax:Math.max(0,document.documentElement.scrollHeight-document.documentElement.clientHeight)},deliveryNote:{hidden:$('delivery-hold-note').hidden,rect:box($('delivery-hold-note'))},viewport:{width:innerWidth,height:innerHeight},bounds:{top:bounds.top,bottom:bounds.bottom},first:box(list.firstElementChild),composer:{rect:box(composer),position:getComputedStyle(composer).position,stickyTop:getComputedStyle(composer).top,fieldRects:[name,input,$('chat-send')].map(box),name:name.value,sameFields:!saved||(saved.input===$('chat-text')&&saved.name===$('chat-name')),stream:box(stream),feed:{rect:box($('room-feed')),display:getComputedStyle($('room-feed')).display,scrollWidth:$('room-feed').scrollWidth,clientWidth:$('room-feed').clientWidth}},focus:(document.activeElement as HTMLElement)?.id,input:{value:input.value,selection:[input.selectionStart,input.selectionEnd],rect:box(input)},latest:{textLines:textLines(latest),fontSize:getComputedStyle(latest).fontSize,text:latest.textContent,label:latest.getAttribute('aria-label'),count:Number(latest.dataset.count||0),floating:latest.dataset.floating==='true',compact:latest.dataset.compact==='true',rect:box(latest),scrollHeight:latest.scrollHeight,clientHeight:latest.clientHeight},saved:saved?{kind:saved.kind,rect:box(saved.node),beforeRect:saved.rect,beforeBounds:{top:saved.bounds.top,bottom:saved.bounds.bottom},connected:saved.node.isConnected,sameNode:saved.video===$('clip-player')&&saved.audio===$('clip-audio-player')&&(saved.kind!=='reader'||saved.node===(view.directorTarget('text:reader')!.querySelector('.card-body')||view.directorTarget('text:reader'))),sourceUnchanged:saved.source===(saved.kind==='audio'?audio:video).currentSrc,top:saved.node.getBoundingClientRect().top,beforeTop:saved.top,beforeScrollY:saved.scrollY,timeBefore:saved.time}:null,video:native(video),audio:native(audio),audioWrapper:box($('audio-playback')),tone:analysis?.lastTone||null,videoControls:[$('watch-pause-current'),$('fixture-fullscreen')].map(box),following:panel.classList.contains('media-following'),owned:director.ownsWindow(),fullscreen:document.fullscreenElement?.id||null,fullscreenEnabled:document.fullscreenEnabled,events:[...events],scrollEvents:[...scrollEvents],horizontalOverflow:document.documentElement.scrollWidth>innerWidth};
}
async function prepareMedia(){
 const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;const ctx=canvas.getContext('2d')!,stream=canvas.captureStream(20),sound=new AudioContext();await sound.resume();
 const oscillator=sound.createOscillator(),gain=sound.createGain(),destination=sound.createMediaStreamDestination();oscillator.frequency.value=440;gain.gain.value=.1;oscillator.connect(gain).connect(destination);oscillator.start();stream.addTrack(destination.stream.getAudioTracks()[0]);recordingTracks=stream.getTracks();
 const chunks:Blob[]=[];const recorder=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8,opus'}),stopped=new Promise<void>((resolve,reject)=>{recorder.onstop=()=>resolve();recorder.onerror=()=>reject(Error('Synthetic recording failed'))});recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};recorder.start();
 for(let i=0;i<45;i++){ctx.fillStyle=i%2?'#245a42':'#38628a';ctx.fillRect(0,0,320,180);ctx.fillStyle='#efd25b';ctx.fillRect((i*7)%260,55,60,60);await new Promise(r=>setTimeout(r,40))}
 recorder.stop();await stopped;oscillator.stop();recordingTracks.forEach(t=>t.stop());await sound.close();blobUrl=URL.createObjectURL(new Blob(chunks,{type:recorder.mimeType}));
 await Promise.all([video,audio].map(media=>new Promise<void>((resolve,reject)=>{media.onloadeddata=()=>resolve();media.onerror=()=>reject(Error('Native generated media decode failed'));media.preload='auto';media.src=blobUrl;media.loop=true;media.load()})));video.muted=true;
 const context=new AudioContext(),analyser=context.createAnalyser(),silent=context.createGain();silent.gain.value=0;analyser.fftSize=4096;context.createMediaElementSource(audio).connect(analyser);analyser.connect(silent).connect(context.destination);analysis={context,analyser};
}
async function select(kind:string){document.activeElement instanceof HTMLElement&&document.activeElement.blur();if(kind==='video'){audio.pause();audioSelection=undefined;videoSelection={clipId:'base'};videoStage.follow();render();video.currentTime=.1;await video.play();videoStage.reveal()}else{video.pause();videoSelection=undefined;audioSelection={clipId:'base'};audioStage.follow();render();audio.currentTime=.1;await analysis.context.resume();await audio.play();director.move($('audio-playback'),'center')}await frame();return snapshot()}
// Drive the production social timeline at the verified-local-copy boundary.
function setupVideoIntent(companion:string,retry:boolean){
 reset(true);
 video.currentTime=0;
 videoIntent={phase:retry?'retry':'offered',companion,actions:[]};
 $('watch-stage').hidden=false;
 $('stream-status').textContent='Posts appear below. Choose Play when a video or audio post is ready.';
 view.setShareClip(()=>videoIntent?.actions.push('share'));
 view.setReplies({entries:()=>[],send:()=>false});
 view.setSocialFeed(true);
 render();
}
function setVideoIntentPhase(phase:VideoIntentPhase){
 if(!videoIntent)throw Error('Video intent fixture is inactive');
 videoIntent.phase=phase;
 if(phase==='preparing')$('stream-status').textContent='Preparing the complete video…';
 if(phase==='ready')$('stream-status').textContent='Clip ready. Press Play in the timeline.';
 render();
}
async function tone(){
 const {context,analyser}=analysis,wave=new Float32Array(analyser.fftSize),bins=new Float32Array(analyser.frequencyBinCount),source=audio.currentSrc,started=performance.now(),samples:any[]=[];
 let matches=0,peak=0,band=-120,previousMedia=audio.currentTime,previousContext=context.currentTime;
 for(let i=0;i<24;i++){
  await new Promise(r=>setTimeout(r,50));
  analyser.getFloatTimeDomainData(wave);analyser.getFloatFrequencyData(bins);
  const rms=Math.sqrt(wave.reduce((n,x)=>n+x*x,0)/wave.length),index=Math.round(440*analyser.fftSize/context.sampleRate),db=Math.max(bins[index-1],bins[index],bins[index+1]),mediaTime=audio.currentTime,contextTime=context.currentTime;
  const advancing=contextTime>previousContext&&Math.abs(mediaTime-previousMedia)>.001,owned=$('clip-audio-player')===audio&&audio.currentSrc===source&&!audio.paused&&!audio.ended&&audio.readyState>=2;
  peak=Math.max(peak,rms);band=Math.max(band,db);samples.push({rms,toneDb:db,mediaTime,contextTime,advancing,owned});
  if(context.state==='running'&&owned&&advancing&&rms>.005&&db>-60)matches++;
  previousMedia=mediaTime;previousContext=contextTime;
  if(matches>=3||!owned)break;
 }
 return analysis.lastTone={matches,rms:peak,toneDb:band,expectedHz:440,context:context.state,sourceStable:audio.currentSrc===source,elapsedMs:performance.now()-started,samples,physicalAudibility:false};
}
$('watch-pause-current').onclick=()=>video.pause();$('fixture-fullscreen').onclick=()=>{void $('clip-playback').requestFullscreen()};
latest.addEventListener('click',()=>{director.layout(()=>{videoStage.follow();audioStage.follow()});const first=list.firstElementChild;if(first instanceof HTMLElement)director.move(first,'start')});
Object.assign(window,{fixture:{reset,render,setupVideoIntent,setVideoIntentPhase,videoIntentActions:()=>videoIntent?.actions,prepend,frame,snapshot,save,prepareMedia,select,tone,reader:()=>view.directorTarget('text:reader'),pause:()=>video.pause(),note:(show:boolean)=>view.setFeedNoticeVisible($('delivery-hold-note'),show),enlargeLabel:()=>{document.body.style.fontSize='32px';latest.parentElement!.style.fontSize='48px';view.refreshLatest()},dispose:async()=>{composerLayout.dispose();video.pause();audio.pause();videoStage.clear();audioStage.clear();video.removeAttribute('src');audio.removeAttribute('src');video.load();audio.load();if(blobUrl)URL.revokeObjectURL(blobUrl);recordingTracks.forEach(t=>t.stop());await analysis?.context.close()}}});reset();
`;

const bounded=async(p,label,ms=20000)=>{let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>{const error=Error(label+' deadline exceeded');error.deadline=true;reject(error)},ms)})])}finally{clearTimeout(timer)}};
const sanitise=value=>String(value||'').replace(/(?:https?|wss?|blob):\/\/[^\s)"']+/gi,'[URL]').replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g,'[address]').replace(/\b[A-Za-z0-9_-]{32,}\b/g,'[redacted]');
const bundle=()=>build({stdin:{contents:fixtureSource,resolveDir:process.cwd(),sourcefile:'room-composer-native-fixture.ts',loader:'ts'},bundle:true,write:false,platform:'browser',format:'iife'});

async function main(){
 const declaredScope=process.env.PILOT_COMPOSER_SCOPE??'all';
 assert(['all','components','peers','video-intent'].includes(declaredScope),'PILOT_COMPOSER_SCOPE must be all, components, peers or video-intent');
 const videoIntentOnly=declaredScope==='video-intent';
 const videoIntentCases=socialVideoViewports.length*socialVideoCompanions.length;
 const expectedCases=videoIntentOnly?videoIntentCases:declaredScope==='components'?9+videoIntentCases:declaredScope==='peers'?2:11+videoIntentCases;
 const executablePath=process.env.PILOT_BROWSER,version=process.env.PILOT_VERSION,reportPath=process.env.PILOT_REPORT;
 assert(executablePath?.startsWith('/')&&/^\d+\.\d+\.\d+\.\d+$/.test(version||'')&&reportPath?.startsWith('/'),'absolute browser/report and exact version required');
 try{await access(reportPath);throw Error('PILOT_REPORT must be fresh')}catch(e){if(e.code!=='ENOENT')throw e}
 await mkdir(dirname(reportPath),{recursive:true,mode:0o700});
 const fingerprintFiles=[...(await readdir('src',{recursive:true})).filter(n=>n.endsWith('.ts')).map(n=>'src/'+n),'index.html','dist/app.js','server.mjs','package-lock.json','checks/room-composer-browser.mjs','checks/social-video-intent-case.mjs','checks/owned-resource-browser.mjs',...OWNED_RESOURCE_INPUTS,'checks/owned-browser-safety.mjs','checks/owned-process-native-state.mjs','checks/owned-process-native.c','checks/owned-runtime-census.mjs','checks/owned-process-memory.mjs','checks/owned-process-memory.c','checks/owned-memory-admission.mjs','checks/audio-now-memory-diagnostics.mjs'];
 const digest=b=>createHash('sha256').update(b).digest('hex');
 const hashes=async()=>Object.fromEntries(await Promise.all([...fingerprintFiles.map(p=>[p,p]),['runtime:node',process.execPath],['runtime:chrome',executablePath]].map(async([key,p])=>[key,digest(await readFile(p))])));
 const before=await hashes(),cases=[],errors=[],contexts=[];let owner,audit,fixtureServer,control,after,currentPage,appStage='not-started',appPages=[];
 const artifacts=dirname(reportPath),prefix=reportPath.replace(/\.json$/,'');
 const snap=p=>p.evaluate(()=>window.fixture.snapshot()),settle=p=>p.evaluate(()=>window.fixture.frame());
 const settleScroll=page=>page.evaluate(async()=>{let previous=scrollY,stable=0;for(let i=0;i<60;i++){await new Promise(r=>requestAnimationFrame(r));const current=scrollY;stable=Math.abs(current-previous)<.5?stable+1:0;if(stable>=4)return;previous=current}throw Error('fixture scroll did not settle before measuring')});
 // Decoded-frame totals can stay flat when this short clip was predecoded.
 // Require two new native presentation callbacks after the prepend instead.
 const presentedFrames=page=>bounded(page.evaluate(()=>new Promise((resolve,reject)=>{
  const video=document.querySelector('#clip-player'),source=video.currentSrc,started=performance.now(),samples=[];let callback,timer,finished=false;
  const finish=(error,pair)=>{if(finished)return;finished=true;clearTimeout(timer);if(callback!==undefined)video.cancelVideoFrameCallback(callback);if(error)reject(error);else resolve({elapsedMs:performance.now()-started,pair,samples,sourceStable:video.currentSrc===source})};
  if(typeof video.requestVideoFrameCallback!=='function'||typeof video.cancelVideoFrameCallback!=='function'){finish(Error('native video presentation callbacks unavailable'));return}
  timer=setTimeout(()=>finish(Error('two advancing native presented frames were not observed within 3000ms')),3000);
  const observe=(now,metadata)=>{
   if(document.querySelector('#clip-player')!==video||video.currentSrc!==source||video.paused||video.ended){finish(Error('native presentation lost player/source/playing ownership'));return}
   const sample={callbackAtMs:now,mediaTime:metadata.mediaTime,presentedFrames:metadata.presentedFrames,width:metadata.width,height:metadata.height};
   if(![sample.callbackAtMs,sample.mediaTime,sample.presentedFrames,sample.width,sample.height].every(Number.isFinite)||sample.width<=0||sample.height<=0){finish(Error('native presentation metadata unavailable'));return}
   const previous=samples.at(-1);samples.push(sample);
   // A loop can reset mediaTime. Keep that observation, then require an
   // increasing consecutive pair from the next part of the same source.
   if(previous&&sample.callbackAtMs>previous.callbackAtMs&&sample.presentedFrames>previous.presentedFrames&&sample.mediaTime>previous.mediaTime){finish(undefined,[previous,sample]);return}
   if(samples.length>=8){finish(Error('native presentation metadata did not advance within eight callbacks'));return}
   callback=video.requestVideoFrameCallback(observe);
  };
  callback=video.requestVideoFrameCallback(observe);
 })),'native presented-frame observation',4500);

 const peerNetworkStats=page=>page.evaluate(async()=>{const probe=window.__newestPeer,kind=c=>{const a=String(c?.address||c?.ip||'');return !a?'unknown':a.endsWith('.local')?'mdns':a==='::1'||a.startsWith('127.')?'loopback':/^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.|f[cd]|fe80:)/i.test(a)?'private':'public'};const result=[];for(const pc of (probe?.pcs||[]).slice(-4)){const stats=await pc.getStats(),pairs=[],transports=[];stats.forEach(row=>{if(row.type==='candidate-pair'&&pairs.length<8)pairs.push({state:row.state,nominated:row.nominated===true,requestsSent:row.requestsSent||0,responsesReceived:row.responsesReceived||0,bytesSent:row.bytesSent||0,bytesReceived:row.bytesReceived||0,localKind:kind(stats.get(row.localCandidateId)),remoteKind:kind(stats.get(row.remoteCandidateId))});if(row.type==='transport')transports.push({dtls:row.dtlsState||'unknown',ice:row.iceState||'unknown'})});const iceSchemes={};for(const server of pc.getConfiguration().iceServers||[])for(const url of Array.isArray(server.urls)?server.urls:[server.urls]){const scheme=String(url).split(':')[0];if(['stun','stuns','turn','turns'].includes(scheme))iceSchemes[scheme]=(iceSchemes[scheme]||0)+1}result.push({connection:pc.connectionState,ice:pc.iceConnectionState,iceSchemes,pairs,transports})}return result});
 const intersects=(a,b)=>!!(a&&b&&Math.min(a.right,b.right)-Math.max(a.left,b.left)>2&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2);
 const visible=(rect,bounds)=>rect&&rect.width>0&&rect.height>0&&rect.bottom>bounds.top&&rect.top<bounds.bottom;
 const controlsVisible=s=>{
  assert(!s.horizontalOverflow,'document must not overflow horizontally');
  assert(s.composer.feed.scrollWidth<=s.composer.feed.clientWidth+2,'feed must not overflow horizontally');
  for(const rect of s.composer.fieldRects)assert(rect&&rect.width>0&&rect.height>0&&rect.left>=-1&&rect.right<=s.viewport.width+1&&rect.top>=-1&&rect.bottom<=s.viewport.height+1,'name, message and Send controls must all be fully visible');
  assert(s.composer.sameFields,'responsive composer must keep the original name/message nodes');
  if(s.viewport.width>=920){assert.equal(s.composer.feed.display,'grid');assert(Math.abs(s.composer.rect.width-Math.max(250,s.composer.feed.rect.width*.31))<=2,'desktop composer must use its 31% side column, at least 250px');assert(s.composer.rect.left>=s.composer.stream.right+8,'desktop composer must sit to the right of the stream')}
  else assert(s.composer.rect.left>=s.composer.feed.rect.left-2&&s.composer.rect.right<=s.composer.feed.rect.right+2,'mobile composer must fit its feed');
  for(let i=0;i<s.composer.fieldRects.length;i++)for(let j=i+1;j<s.composer.fieldRects.length;j++)assert(!intersects(s.composer.fieldRects[i],s.composer.fieldRects[j]),'composer controls must not overlap');
  if(s.latest.floating){const r=s.latest.rect;assert(r&&r.left>=-1&&r.right<=s.viewport.width+1&&r.top>=-1&&r.bottom<=s.viewport.height+1,'floating Latest must be fully inside the viewport');assert(!intersects(r,s.composer.rect),'Latest must not cover the composer');if(s.viewport.width<920)assert(r.top>=s.composer.rect.bottom-1,'mobile Latest must remain below the top composer');}
 };
 const stuck=s=>{controlsVisible(s);assert.equal(s.composer.position,'sticky','composer must use its sticky in-flow layout');assert(Math.abs(s.composer.rect.top-parseFloat(s.composer.stickyTop))<=2,'scrolled composer must remain at its computed top offset')};
 const draftPreserved=(s,before)=>{controlsVisible(s);assert.equal(s.focus,'chat-text');assert.equal(s.input.value,before.input.value);assert.equal(s.composer.name,before.composer.name);assert.deepEqual(s.input.selection,before.input.selection)};
 const stable=s=>{
  assert(s.saved?.connected&&s.saved.sameNode,'saved native/reader node disconnected or replaced');
  assert(visible(s.saved.beforeRect,s.saved.beforeBounds),'protected content was not visible before mutation');
  assert(visible(s.saved.rect,s.bounds),'protected content is not visible after mutation');
  assert(Math.abs(s.saved.top-s.saved.beforeTop)<=2,'protected content moved by more than 2px: '+JSON.stringify({kind:s.saved.kind,before:s.saved.beforeTop,after:s.saved.top}));
  assert(!intersects(s.saved.rect,s.composer.rect),'composer must not cover the protected reader/media');
  if(s.saved.kind==='video'&&s.saved.rect.height<=s.bounds.bottom-s.bounds.top-4)assert(s.saved.rect.top>=s.bounds.top-2&&s.saved.rect.bottom<=s.bounds.bottom+2,'a fitting selected picture must remain completely visible');
  controlsVisible(s);
 };
 const settleProtected=page=>bounded(page.evaluate(async()=>{
  const samples=[];let previous,quiet=0;
  for(let i=0;i<90;i++){
   await new Promise(r=>requestAnimationFrame(r));
   const box=id=>{const r=document.getElementById(id).getBoundingClientRect();return {top:r.top,left:r.left,width:r.width,height:r.height}},sample={scrollY,media:box('audio-playback'),input:box('chat-text'),composer:box('room-composer'),bounds:window.fixture.snapshot().bounds};
   const vector=[sample.scrollY,...Object.values(sample.media),...Object.values(sample.input),...Object.values(sample.composer),sample.bounds.top,sample.bounds.bottom];
   quiet=previous&&vector.every((v,n)=>Math.abs(v-previous[n])<.25)?quiet+1:0;previous=vector;samples.push(sample);
   if(quiet>=8)return {observations:samples.length,quietFrames:quiet,lastSamples:samples.slice(-12)};
  }
  throw Error('audio setup geometry did not settle within90 native frames');
 }),'audio setup geometry settlement',2500);
 const focusDraft=async(page,label)=>{await page.locator('#chat-name').fill('Synthetic '+label);await page.locator('#chat-text').click();await page.locator('#chat-text').fill('Synthetic draft survives composer updates');await page.locator('#chat-text').evaluate(e=>e.setSelectionRange(4,12));await settle(page);return snap(page)};
 const readOlder=async page=>{
  // Settle resized/enlarged sticky headers before placing the protected passage.
  // DOM scrollIntoView centres against the whole viewport and can hide text under
  // the composer, so fixture setup explicitly uses the production readable bounds.
  await settleScroll(page);await settle(page);
  await page.evaluate(()=>window.fixture.reader().scrollIntoView({block:'center',behavior:'instant'}));
  await page.mouse.move(220,400);await page.mouse.wheel(0,12);await settleScroll(page);await settle(page);
  await page.evaluate(()=>{
   const row=window.fixture.reader(),node=row.querySelector('.card-body')||row,{bounds}=window.fixture.snapshot(),r=node.getBoundingClientRect(),available=bounds.bottom-bounds.top;
   if(r.height>available-24)throw Error('fixture passage does not fit the readable viewport');
   const target=bounds.top+(available-r.height)/2;
   window.scrollBy({top:r.top-target,behavior:'instant'});
  });
  await settleScroll(page);await settle(page);
  const setup=await snap(page);assert(setup.bounds.bottom>setup.bounds.top,'fixture requires a nonempty readable viewport');
  const passage=await page.evaluate(()=>{const row=window.fixture.reader();return(row.querySelector('.card-body')||row).getBoundingClientRect().toJSON()});
  assert(passage.top>=setup.bounds.top-1&&passage.bottom<=setup.bounds.bottom+1,'fixture must reveal the full passage before measuring preservation');
 };
 const latestRevealsFirst=async page=>{await page.locator('#timeline-latest').click();await settleScroll(page);await settle(page);const s=await snap(page);assert(s.first.top>=s.bounds.top-2&&s.first.top<s.bounds.bottom,'Latest must reveal the newest row below sticky obstruction');assert.equal(s.latest.count,0);controlsVisible(s);return s};
 async function evidence(page,name){await page.evaluate(()=>{for(const id of ['invite-input','invite-output']){const r=document.getElementById(id)?.getBoundingClientRect();if(r&&r.width>0&&r.height>0&&r.bottom>0&&r.top<innerHeight)throw Error('invitation control would be visible in evidence')}});await page.screenshot({path:join(artifacts,name+'.png'),fullPage:false});const text=await page.locator('#room-feed').innerText();assert(text.length<=16000,'synthetic rendered evidence exceeds its review bound');await writeFile(join(artifacts,name+'.txt'),sanitise(text)+'\n',{mode:0o600})}
 async function run(name,fn){try{const observation=await bounded(Promise.resolve().then(fn),name,60000);cases.push({name,passed:true,observation});console.log(JSON.stringify({case:name,passed:true}))}catch(e){cases.push({name,passed:false,error:sanitise(e.message)});errors.push(name+': '+sanitise(e.message));let failureObservation,diagnosticDeadline=false;if(currentPage&&!currentPage.isClosed()){try{failureObservation=await bounded(snap(currentPage),'failure snapshot',3000);cases[cases.length-1].observation=failureObservation}catch(d){diagnosticDeadline||=d.deadline===true}try{await bounded(evidence(currentPage,(name.startsWith('full-app-peer-')?'full-app-peer-stream-':'')+name+'-failure'),'failure evidence',5000)}catch(d){diagnosticDeadline||=d.deadline===true}try{await bounded(currentPage.evaluate(async()=>{if(document.fullscreenElement)await document.exitFullscreen()}),'failure fullscreen cleanup',3000)}catch(d){diagnosticDeadline||=d.deadline===true}}if(name.startsWith('full-app-peer-')){const appStates=[];for(const page of appPages)try{appStates.push(await bounded(page.evaluate(()=>({chat:document.querySelector('#chat-status')?.textContent,room:document.querySelector('#room-status')?.textContent,sendEnabled:!document.querySelector('#chat-send')?.disabled,rows:document.querySelectorAll('#room-timeline > li').length,connections:window.__newestPeer?.pcs.map(pc=>({connection:pc.connectionState,ice:pc.iceConnectionState,gathering:pc.iceGatheringState,signalling:pc.signalingState,localType:pc.localDescription?.type||null,remoteType:pc.remoteDescription?.type||null,currentLocalType:pc.currentLocalDescription?.type||null,currentRemoteType:pc.currentRemoteDescription?.type||null,pendingLocalType:pc.pendingLocalDescription?.type||null,pendingRemoteType:pc.pendingRemoteDescription?.type||null,localCandidateCount:(pc.localDescription?.sdp.match(/^a=candidate:/gm)||[]).length,remoteCandidateCount:(pc.remoteDescription?.sdp.match(/^a=candidate:/gm)||[]).length})),channels:window.__newestPeer?.channels.map(c=>({state:c.readyState})),received:window.__newestPeer?.received,coordinatorContent:window.__newestPeer?.coordinatorContent,localCandidates:window.__newestPeer?.localCandidates,iceErrors:window.__newestPeer?.iceErrors})),'app failure state',3000))}catch(d){diagnosticDeadline||=d.deadline===true}const network=[];for(const page of appPages)try{network.push(await bounded(peerNetworkStats(page),'peer failure statistics',3000))}catch(d){diagnosticDeadline||=d.deadline===true}failureObservation={stage:appStage,appStates,network};cases[cases.length-1].observation=failureObservation;}console.log(JSON.stringify({caseIndex:cases.length,case:name,passed:false,error:sanitise(e.message),observation:failureObservation}));if(e.deadline||diagnosticDeadline)throw e;}}
 try{
  if(declaredScope!=='peers'){
  const built=await bundle(),styles=[...(await readFile('index.html','utf8')).matchAll(/<style[^>]*>[\s\S]*?<\/style>/g)].map(m=>m[0]).join('\n');assert(styles,'production styles missing');
  const html='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+styles+'</head><body class="room-story"><section id="session-panel"><div id="room-main" class="room-main"><div id="scoreboard" style="position:sticky;top:0;z-index:8;background:#173b2d;padding:8px">Synthetic composer qualification fixture</div><div id="watch-stage" class="watch-stage" hidden><p id="stream-status" role="status"></p></div><div id="room-feed"><div id="room-composer" class="composer"><label class="composer-name">Display name (optional)<input id="chat-name" type="text" maxlength="40" autocomplete="off" placeholder="Your name (optional)"></label><label class="composer-text">Message<input id="chat-text" type="text" maxlength="1000" autocomplete="off" placeholder="Say something to the room"></label><button id="chat-send">Send message</button></div><div id="room-stream"><h2>Your stream</h2><p class="small">Synthetic qualification content. Newest accepted moments appear first.</p><p id="chat-status" role="status">Synthetic local component fixture.</p><p id="delivery-hold-note" class="delivery-hold-note" hidden>Video is waiting. Words, pictures and sound take priority when available.</p><ol id="room-timeline" tabindex="0"></ol><div id="timeline-latest-slot" data-reserve-label="Back to latest"><button id="timeline-latest" class="secondary">Back to latest</button></div><p id="timeline-announcement" class="sr-only" role="status"></p></div></div><div id="clip-player-parking"><div id="clip-playback" hidden><video id="clip-player" playsinline></video><button id="watch-pause-current">Pause picture</button><button id="fixture-fullscreen">Fullscreen picture</button><p>Generated local picture. Native decode component evidence.</p></div></div><div id="audio-player-parking"><div id="audio-playback" hidden><p>Generated local sound. Native decode component evidence.</p><audio id="clip-audio-player" hidden preload="none"></audio><button>Pause this audio</button><p>Sound position and controls remain in this card.</p></div></div><button id="video-jump" hidden>Current picture</button><button id="audio-jump" hidden>Current sound</button></div><div id="room-rail" class="room-rail"></div></section><script src="/fixture.js"></script></body></html>';
  fixtureServer=createServer(async(req,res)=>{const path=new URL(req.url,'http://localhost').pathname;if(path==='/'){res.writeHead(200,{'content-type':'text/html; charset=utf-8'});return res.end(html)}if(path==='/fixture.js'){res.writeHead(200,{'content-type':'application/javascript; charset=utf-8'});return res.end(built.outputFiles[0].contents)}if(FONT_ASSETS[path]){res.writeHead(200,{'content-type':'font/woff2'});return res.end(await readFile('dist'+path))}res.writeHead(404);res.end()});
  await bounded(new Promise((r,j)=>{fixtureServer.once('error',j);fixtureServer.listen(0,'127.0.0.1',r)}),'fixture listener');
  }
  owner=await launchResourceBrowser({executablePath,version,label:'room-composer-'+declaredScope,autoplayPolicy:'user-gesture-required',args:process.env.PILOT_LOCAL_LOOPBACK==='1'?['--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns']:[]});
  if(declaredScope!=='peers'){
   const context=await owner.browser.newContext({viewport:socialVideoViewports[0],hasTouch:true});contexts.push(context);
   const page=await context.newPage();currentPage=page;page.setDefaultTimeout(5000);page.on('pageerror',()=>errors.push('video-intent page error'));
   await page.goto('http://127.0.0.1:'+fixtureServer.address().port+'/');await page.evaluate(()=>document.fonts.ready);await page.evaluate(()=>window.fixture.prepareMedia());
   const touch=await context.newCDPSession(page);
   try{
    for(const viewport of socialVideoViewports){
     await page.setViewportSize(viewport);
     for(const companion of socialVideoCompanions)await run(viewport.width+'-video-intent-'+companion,()=>checkSocialVideoIntent({page,touch,companion,settleScroll,presentedFrames}));
     await owner.checkpoint('video-intent-'+viewport.width+'-complete');
    }
   }finally{
    await touch.detach();
    await page.evaluate(()=>window.fixture.dispose());currentPage=undefined;
   }
  }
  for(const viewport of declaredScope==='peers'||videoIntentOnly?[]:[{width:1280,height:900},{width:390,height:844}]){
   const context=await owner.browser.newContext({viewport});contexts.push(context);const page=await context.newPage();currentPage=page;page.setDefaultTimeout(10000);page.on('pageerror',()=>errors.push('component page error'));
   await page.goto('http://127.0.0.1:'+fixtureServer.address().port+'/');await page.evaluate(()=>document.fonts.ready);await page.evaluate(()=>window.fixture.prepareMedia());
   if(viewport.width===390)await run('phone-play-tap-after-composer-edit',async()=>{
    await page.evaluate(()=>window.fixture.reset(true));await page.locator('#room-timeline [data-entry-type=clip] details summary').click();await focusDraft(page,'tap');
    const play=page.locator('#room-timeline [data-action="play"]').first();await play.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));await settleScroll(page);
    const before=await play.boundingBox();assert(before&&before.width>0&&before.height>0,'play must be visible before the tap');const x=before.x+before.width/2,y=before.y+before.height/2;
    await page.evaluate(()=>{window.__playTapCount=0;document.querySelector('#room-timeline [data-action="play"]').addEventListener('click',()=>window.__playTapCount++)});
    await page.mouse.move(x,y);await page.mouse.down();const during=await play.boundingBox();assert(during);assert(Math.abs(during.y-before.y)<=2,'composer blur must not move the play target during a tap');await page.mouse.up();
    assert.equal(await page.evaluate(()=>window.__playTapCount),1,'the original play control receives the trusted click');assert.equal(await page.locator('#chat-text').inputValue(),'Synthetic draft survives composer updates');
    return {before,during,clicks:1};
   });
   await run(viewport.width+'-reader-composer-middle-and-end',async()=>{
    await page.evaluate(()=>window.fixture.reset(true));const draft=await focusDraft(page,'reader');await readOlder(page);const before=await page.evaluate(()=>window.fixture.save('reader'));stuck(before);draftPreserved(before,draft);await page.evaluate(()=>window.fixture.prepend(2));await settle(page);const after=await snap(page);stable(after);draftPreserved(after,before);assert(after.order[0].startsWith('text:arrival-'));assert.equal(after.latest.count,2,'an older visible passage must report the two new entries');assert(!intersects(after.latest.rect,after.saved.rect),'Latest must not cover readable passage text');await evidence(page,viewport.width+'-reader');
    await page.evaluate(()=>document.querySelector('#room-timeline').lastElementChild.scrollIntoView({block:'end',behavior:'instant'}));await settleScroll(page);const end=await snap(page);stuck(end);draftPreserved(end,before);await evidence(page,viewport.width+'-end');const latest=await latestRevealsFirst(page);assert.equal(latest.input.value,before.input.value);assert.equal(latest.composer.name,before.composer.name);return {before,after,end,latest};
   });
   await run(viewport.width+'-focused-playing-and-paused-picture',async()=>{
    await page.evaluate(()=>window.fixture.reset(true));await page.evaluate(()=>window.fixture.select('video'));await focusDraft(page,'picture');const before=await page.evaluate(()=>window.fixture.save('video'));stuck(before);await page.evaluate(()=>window.fixture.prepend(2));await settle(page);const after=await snap(page);stable(after);draftPreserved(after,before);assert(after.saved.sourceUnchanged&&!after.video.paused&&after.video.readyState>=2);const presentation=await presentedFrames(page);assert(presentation.sourceStable&&presentation.pair.length===2);await evidence(page,viewport.width+'-playing-picture');
    await page.locator('#watch-pause-current').click();await page.locator('#chat-text').click();await page.locator('#chat-text').evaluate(e=>e.setSelectionRange(4,12));const paused=await page.evaluate(()=>window.fixture.save('video'));await page.evaluate(()=>window.fixture.prepend());await settle(page);const afterPause=await snap(page);stable(afterPause);draftPreserved(afterPause,paused);assert(afterPause.video.paused);assert.equal(afterPause.video.time,paused.video.time);for(const rect of afterPause.videoControls)assert(visible(rect,afterPause.bounds)&&!intersects(rect,afterPause.composer.rect),'picture controls must remain visible below the composer');await evidence(page,viewport.width+'-paused-picture');const latest=await latestRevealsFirst(page);assert(latest.video.paused,'Latest must preserve a deliberate picture pause');return {before,after,presentation,paused,afterPause,latest};
   });
   await run(viewport.width+'-focused-audio-and-delivery-note',async()=>{
    await page.evaluate(()=>window.fixture.reset(true));await page.evaluate(()=>window.fixture.select('audio'));const pcm=await page.evaluate(()=>window.fixture.tone());assert(pcm.matches>=3&&pcm.sourceStable,'three advancing native PCM tone matches from the same source required');await focusDraft(page,'sound');const setup=await settleProtected(page);const before=await page.evaluate(()=>window.fixture.save('audio'));stuck(before);assert(before.audio.hidden&&!before.audio.paused);await page.evaluate(()=>{window.fixture.prepend(2);window.fixture.note(true)});await settle(page);const after=await snap(page);stable(after);draftPreserved(after,before);assert(after.saved.sourceUnchanged&&!after.audio.paused&&after.audioWrapper.height>0);await page.evaluate(()=>window.fixture.note(false));await settle(page);const collapsed=await snap(page);stable(collapsed);draftPreserved(collapsed,before);await evidence(page,viewport.width+'-sound');return {pcm,setup,before,after,collapsed};
   });
   await run(viewport.width+'-breakpoint-fields-and-large-short-viewport',async()=>{
    await page.evaluate(()=>window.fixture.reset(true));await focusDraft(page,'resize');await readOlder(page);const before=await page.evaluate(()=>window.fixture.save('reader'));for(const width of [1099,1100,390,1280]){await page.setViewportSize({width,height:900});await settleScroll(page);await settle(page);const resized=await snap(page);draftPreserved(resized,before)}
    await page.setViewportSize({width:390,height:620});await page.evaluate(()=>window.fixture.enlargeLabel());await readOlder(page);const largeBefore=await page.evaluate(()=>window.fixture.save('reader'));draftPreserved(largeBefore,before);await page.evaluate(()=>window.fixture.prepend());await settle(page);const largeAfter=await snap(page);stable(largeAfter);draftPreserved(largeAfter,largeBefore);if(largeAfter.latest.compact)assert.equal(largeAfter.latest.fontSize,'0px','inherited large text must retain the compact arrow treatment');await evidence(page,viewport.width+'-large-short-reader');
    await page.evaluate(()=>document.querySelector('#timeline-latest-slot').scrollIntoView({block:'end',behavior:'instant'}));await settleScroll(page);await settle(page);const end=await snap(page);draftPreserved(end,largeBefore);assert.equal(end.latest.fontSize,'48px','in-flow Latest must retain the enlarged label');assert(end.latest.textLines>=2,'390px enlarged in-flow label must wrap');assert(end.latest.scrollHeight<=end.latest.clientHeight+2,'enlarged label must not clip');assert(!intersects(end.latest.rect,end.composer.rect));await evidence(page,viewport.width+'-large-short-end');await page.setViewportSize(viewport);await page.evaluate(()=>window.fixture.reset(true));return {before,largeBefore,largeAfter,end};
   });
   await page.evaluate(()=>window.fixture.dispose());currentPage=undefined;await owner.checkpoint('viewport-'+viewport.width+'-complete');
  }
  for(const targetIndex of declaredScope==='components'||videoIntentOnly?[]:[0,1])await run('full-app-peer-'+(targetIndex===0?'desktop':'phone'),async()=>{
   if(!appPages.length){
   control=createControlServer({testMode:true,maxPeers:2});await bounded(new Promise((r,j)=>{control.server.once('error',j);control.server.listen(0,'127.0.0.1',r)}),'coordinator listener');const base='http://127.0.0.1:'+control.server.address().port+'/',pages=[];appPages=pages;appStage='open-app';
   for(const viewport of [{width:1280,height:900},{width:390,height:844}]){const context=await owner.browser.newContext({viewport});contexts.push(context);await context.addInitScript(()=>{const probe=window.__newestPeer={pcs:[],channels:[],received:0,coordinatorContent:0,localCandidates:[],iceErrors:[]},Native=RTCPeerConnection,send=WebSocket.prototype.send;const attach=channel=>{probe.channels.push(channel);channel.addEventListener('message',e=>{probe.watchChat?.(e);if(typeof e.data==='string'&&e.data.includes('newest-peer-fixture-'))probe.received++})};window.RTCPeerConnection=new Proxy(Native,{construct(t,a,n){const pc=Reflect.construct(t,a,n),create=pc.createDataChannel.bind(pc);probe.pcs.push(pc);pc.addEventListener('icecandidate',e=>{if(e.candidate&&probe.localCandidates.length<64)probe.localCandidates.push({type:e.candidate.type||'unknown',protocol:e.candidate.protocol||'unknown',addressKind:e.candidate.address?.endsWith('.local')?'mdns':e.candidate.address==='::1'||e.candidate.address?.startsWith('127.')?'loopback':/^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(e.candidate.address||'')?'private':'other'})});pc.addEventListener('icecandidateerror',e=>{if(probe.iceErrors.length<32)probe.iceErrors.push(e.errorCode)});pc.createDataChannel=(...a)=>{const ch=create(...a);attach(ch);return ch};pc.addEventListener('datachannel',e=>attach(e.channel));return pc}});WebSocket.prototype.send=function(data){if(typeof data==='string'&&data.includes('newest-peer-fixture-'))probe.coordinatorContent++;return Reflect.apply(send,this,[data])}});const page=await context.newPage();pages.push(page);currentPage=page;page.setDefaultTimeout(10000);page.on('pageerror',()=>errors.push('app page error'));await page.route('**/*',route=>{const u=new URL(route.request().url());if(['http:','https:'].includes(u.protocol)&&u.origin!==new URL(base).origin){errors.push('unexpected external app request');return route.abort()}return route.continue()});await page.goto(base);await page.evaluate(()=>document.fonts.ready);await page.waitForFunction(()=>!document.querySelector('#start-chat').disabled)}
   const [host,viewer]=pages;appStage='create-room';await host.click('#start-chat');await host.waitForFunction(()=>!!document.querySelector('#invite-output').value);appStage='join-room';await viewer.fill('#invite-input',await host.locator('#invite-output').inputValue());await viewer.click('#join');appStage='peer-connections';for(const page of pages)await page.waitForFunction(()=>document.querySelector('#chat-status').textContent.startsWith('1 chat connection')&&!document.querySelector('#chat-send').disabled,null,{timeout:30000});

    for(const page of appPages)await page.evaluate(()=>{
     const $=id=>document.getElementById(id),input=$('chat-text'),name=$('chat-name'),composer=$('room-composer');
     const fields={input,name,composer};
     window.__composerSnapshot=()=>{
      const box=node=>node?.getBoundingClientRect().toJSON()||null,rect=box(composer),stream=box($('room-stream')),score=$('scoreboard'),scoreRect=box(score),latest=$('timeline-latest'),list=$('room-timeline');
      let top=visualViewport?.offsetTop||0;const bottom=top+(visualViewport?.height||innerHeight);
      if(scoreRect&&scoreRect.height>0&&getComputedStyle(score).position==='sticky'&&scoreRect.top<=top+1&&scoreRect.bottom>top)top=scoreRect.bottom;
      const overlapX=rect&&stream&&rect.right>stream.left&&rect.left<stream.right;
      if(overlapX&&['sticky','fixed'].includes(getComputedStyle(composer).position)&&rect.top<=parseFloat(getComputedStyle(composer).top)+1&&rect.bottom>top)top=rect.bottom;
      return {viewport:{width:innerWidth,height:innerHeight},bounds:{top,bottom},horizontalOverflow:document.documentElement.scrollWidth>innerWidth,composer:{rect,position:getComputedStyle(composer).position,stickyTop:getComputedStyle(composer).top,fieldRects:[name,input,$('chat-send')].map(box),name:name.value,sameFields:fields.input===$('chat-text')&&fields.name===$('chat-name')&&fields.composer===$('room-composer'),stream,feed:{rect:box($('room-feed')),display:getComputedStyle($('room-feed')).display,scrollWidth:$('room-feed').scrollWidth,clientWidth:$('room-feed').clientWidth}},focus:document.activeElement?.id,input:{value:input.value,selection:[input.selectionStart,input.selectionEnd],rect:box(input)},latest:{rect:box(latest),count:Number(latest.dataset.count||0),floating:latest.dataset.floating==='true'},first:box(list.firstElementChild),firstText:list.firstElementChild?.querySelector('.card-body')?.textContent,reader:box(list.lastElementChild?.querySelector('.card-body')),readerNode:list.lastElementChild?.querySelector('.card-body')};
     };
    });
   }
   const viewer=appPages[targetIndex],host=appPages[1-targetIndex],label=targetIndex===0?'desktop':'phone',marker='newest-peer-fixture-'+label+'-';currentPage=viewer;
   const appSnap=()=>viewer.evaluate(()=>{const s=window.__composerSnapshot();delete s.readerNode;return s});
   // Mask invitation fields even when the controls rail is open or moves during a screenshot.
   const safeShot = suffix => viewer.screenshot({
    path: join(artifacts, 'full-app-peer-stream-' + label + '-' + suffix + '.png'),
    fullPage: false,
    mask: [viewer.locator('#invite-input'), viewer.locator('#invite-output')],
    maskColor: '#202020',
   });
   async function checkPhoneReceipt() {
    // Seed from the desktop so the phone has no prior posts awaiting receipts.
    const [desktop,phone]=appPages;
    const seed='newest-peer-fixture-receipt-seed-';
    const words=index=>seed+index+' '+Array(4).fill('Synthetic text for the older reading anchor.').join(' ');
    for(let index=0;index<10;index++){
     await desktop.locator('#chat-text').fill(words(index));
     await desktop.locator('#chat-send').click();
     await phone.getByText(words(index),{exact:true}).first().waitFor();
     await phone.waitForTimeout(120);
    }
    const retry=phone.locator('#chat-retry-posts'),input=phone.locator('#chat-text');
    const passage=phone.locator('#room-timeline > li .card-body').filter({hasText:words(4)});
    const reading=()=>passage.evaluate(node=>({rect:node.getBoundingClientRect().toJSON(),same:window.__composerReceiptAnchor===node,
     remaining:document.documentElement.scrollHeight-innerHeight-scrollY,retryHeight:document.getElementById('chat-retry-posts').getBoundingClientRect().height}));
    const snapshot=()=>phone.evaluate(()=>{
     const state=window.__composerSnapshot();delete state.readerNode;return state;
    });

    appStage='phone-hold-post-receipt';
    await retry.waitFor({state:'hidden'});
    const pendingPost='newest-peer-fixture-phone-receipt';
    await desktop.evaluate(words=>{
     const probe=window.__newestPeer,prototype=RTCDataChannel.prototype,nativeSend=prototype.send;
     if(!probe.channels.some(channel=>channel.label.endsWith('room-chat-1')&&channel.readyState==='open')){
      throw Error('The host must have an open peer chat channel');
     }
     const held=new Map();
     let postId;
     const read=data=>{if(typeof data==='string')try{return JSON.parse(data)}catch{/* Other chat-channel data is not a receipt. */}};
     // A secondary transport can be open even while the app reports one peer.
     // The common receive observer also sees any chat channel opened after this point.
     probe.watchChat=event=>{
      if(!event.currentTarget.label.endsWith('room-chat-1'))return;
      const post=read(event.data);
      if((post?.type==='member-post/1'||post?.type==='text')&&post.text===words)postId??=post.id;
     };
     prototype.send=function(data){
      if(postId&&this.label.endsWith('room-chat-1')){
       const receipt=read(data);
       if(receipt?.type==='ack'&&receipt.id===postId){held.set(this,data);return;}
      }
      return nativeSend.call(this,data);
     };
     const restore=()=>{
      prototype.send=nativeSend;
      delete probe.watchChat;
      delete window.__composerHeldReceipt;
     };
     window.__composerHeldReceipt={
      get pending(){return held.size>0},
      restore,
      release(){
       restore();
       const originals=[...held].filter(([channel])=>channel.readyState==='open');
       if(!originals.length)throw Error('No held native receipt is on an open channel');
       for(const [channel,receipt] of originals)nativeSend.call(channel,receipt);
       return originals.length;
      }
     };
    },pendingPost);

    // Begin below Retry and far enough from the document end to avoid a clamp.
    await input.fill(pendingPost);
    await passage.evaluate(node=>{
     node.scrollIntoView({block:'center',behavior:'instant'});
     window.__composerReceiptAnchor=node;
    });
    await phone.mouse.move(260,400);
    await phone.mouse.wheel(0,12);
    await settleScroll(phone);
    const beforePending=await reading();
    assert(beforePending.retryHeight===0&&beforePending.remaining>120&&visible(beforePending.rect,(await snapshot()).bounds),
     'begin reading below the Retry control with space to scroll');
    await phone.locator('#chat-send').click();
    await desktop.getByText(pendingPost,{exact:true}).first().waitFor();
    await desktop.waitForFunction(()=>window.__composerHeldReceipt.pending);
    await retry.waitFor({state:'visible'});
    await settleScroll(phone);
    const shown=await reading(),shownBounds=(await snapshot()).bounds;

    appStage='phone-acknowledge-post-while-reading';
    await input.click();
    await input.fill('Unsent draft during peer acknowledgement');
    await input.evaluate(field=>field.setSelectionRange(6,18));
    await settleScroll(phone);
    const pending=await reading(),draft=await snapshot();
    assert(pending.retryHeight>0&&pending.remaining>120&&visible(pending.rect,draft.bounds),'read below the pending Retry control with space to scroll');
    const heldChannels=await desktop.evaluate(()=>window.__composerHeldReceipt.release());
    await retry.waitFor({state:'hidden'});
    await settleScroll(phone);
    const acknowledged=await reading(),current=await snapshot();
    draftPreserved(current,draft);
    const appearedPx=shown.rect.top-beforePending.rect.top,disappearedPx=acknowledged.rect.top-pending.rect.top;
    assert(shown.same&&shown.retryHeight>0&&visible(shown.rect,shownBounds));
    assert(acknowledged.same&&acknowledged.retryHeight===0&&visible(acknowledged.rect,current.bounds));
    assert(Math.abs(appearedPx)<=2&&Math.abs(disappearedPx)<=2,
     'Retry must preserve the older passage while appearing ('+appearedPx+'px) and collapsing ('+disappearedPx+'px)');
    return {beforePending,shown,pending,acknowledged,appearedPx,disappearedPx,heldChannels,draftPreserved:true};
   }
   let emptyRoom,receiptTransition;const settingsViews=[];
   if(targetIndex===0){
    appStage='empty-desktop-host-rail-end';assert.equal(await viewer.locator('#room-timeline > li').count(),0,'empty-room check must precede synthetic messages');
    const initial = await appSnap();
    const settings = viewer.locator('#room-controls');
    assert.equal(await settings.evaluate(e => e.open), false, 'settings start folded in an ordinary room');
    const leaveButton = viewer.locator('#leave');
    assert.equal(await leaveButton.count(), 1);
    await leaveButton.scrollIntoViewIfNeeded();
    const atControl = await appSnap();
    const leave = await leaveButton.boundingBox();
    assert(leave && leave.y >= 0 && leave.y + leave.height <= atControl.viewport.height, 'Leave must be reachable with settings closed');
    assert(await leaveButton.evaluate(e => {
     const r = e.getBoundingClientRect();
     return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }), 'the composer must not cover Leave');
    await settings.locator(':scope > summary').click();
    await viewer.locator('#room-rail').evaluate(e => e.scrollIntoView({block: 'end', behavior: 'instant'}));
    await settleScroll(viewer);
    const railEnd = await appSnap();
    const rail = await viewer.locator('#room-rail').evaluate(e => e.getBoundingClientRect().toJSON());
    controlsVisible(railEnd);
    assert.equal(railEnd.viewport.width, 1280);
    assert.equal(railEnd.input.value, '');
    if (rail.height > railEnd.viewport.height) stuck(railEnd);
    await safeShot('empty-host-rail-end');
    emptyRoom = {initial, railEnd, rail, atControl, leave};
    currentPage=appPages[1];
    appStage='seed-phone-receipt-reader';
    try{receiptTransition=await checkPhoneReceipt()}
    finally{if(!viewer.isClosed())await viewer.evaluate(()=>window.__composerHeldReceipt?.restore())}
    currentPage=viewer;
   }
   if(targetIndex===0){
    // Room settings share the composer's containing area. They must remain
    // usable at the desktop breakpoint and on a short phone-width viewport.
    const field=viewer.locator('.match-context textarea');
    for(const viewport of [{width:920,height:700},{width:390,height:500},{width:1280,height:900}]){
     appStage='settings-edit-'+viewport.width;await viewer.setViewportSize(viewport);await settleScroll(viewer);if(!await viewer.locator('#room-controls').evaluate(e=>e.open))await viewer.locator('#room-controls > summary').click();
     await field.fill('Unsent match note stays here');await field.click();await field.evaluate(e=>e.setSelectionRange(7,18));
     await viewer.locator('.match-context').getByLabel('Title',{exact:true}).click();await viewer.keyboard.press('Tab');await settleScroll(viewer);await field.evaluate(e=>e.setSelectionRange(7,18));
     const settingsSnap=()=>field.evaluate(e=>({rect:e.getBoundingClientRect().toJSON(),value:e.value,selection:[e.selectionStart,e.selectionEnd],focused:document.activeElement===e,hit:document.elementFromPoint(e.getBoundingClientRect().left+8,e.getBoundingClientRect().top+8)===e}));
     const beforeSettings=await settingsSnap(),layout=await appSnap();controlsVisible(layout);assert(beforeSettings.focused&&beforeSettings.hit,'focused room setting must be reachable');assert(beforeSettings.rect.top>=layout.bounds.top&&beforeSettings.rect.bottom<=layout.bounds.bottom,'entire room setting must fit below composer: '+JSON.stringify({rect:beforeSettings.rect,bounds:layout.bounds}));
     const words=marker+'settings-'+viewport.width;await host.fill('#chat-text',words);await host.click('#chat-send');await viewer.waitForFunction(words=>document.querySelector('#room-timeline > li .card-body')?.textContent.includes(words),words);await settleScroll(viewer);
     const afterSettings=await settingsSnap();assert(afterSettings.focused&&afterSettings.hit,'incoming post must not hide or blur the room setting');assert.equal(afterSettings.value,beforeSettings.value);assert.deepEqual(afterSettings.selection,beforeSettings.selection);assert(Math.abs(afterSettings.rect.top-beforeSettings.rect.top)<=2,'incoming post must preserve the room setting position');controlsVisible(await appSnap());
     await safeShot('settings-'+viewport.width);settingsViews.push({viewport,before:beforeSettings,after:afterSettings});
    }
   }
   for(let i=0;i<7;i++){appStage=label+'-message-'+i;const words=marker+i+' '+Array(3).fill('Synthetic local peer content.').join(' ');await host.fill('#chat-text',words);await host.click('#chat-send');await viewer.waitForFunction(words=>document.querySelector('#room-timeline > li .card-body')?.textContent.includes(words),words)}
   await viewer.locator('#chat-name').fill('Synthetic '+label);await viewer.locator('#chat-text').click();await viewer.locator('#chat-text').fill('Unsent synthetic composer draft');await viewer.locator('#chat-text').evaluate(e=>e.setSelectionRange(3,9));
   await viewer.locator('#room-timeline > li').last().evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));await viewer.mouse.move(260,400);await viewer.mouse.wheel(0,12);await settleScroll(viewer);const before=await appSnap();stuck(before);assert.equal(before.focus,'chat-text');assert(visible(before.reader,before.bounds),'actual peer older passage must be visible before prepend');
   await viewer.evaluate(()=>{window.__composerReader=document.querySelector('#room-timeline > li:last-child .card-body')});await host.fill('#chat-text',marker+'final');await host.click('#chat-send');await viewer.waitForFunction(marker=>document.querySelector('#room-timeline > li .card-body')?.textContent.includes(marker+'final'),marker);await settleScroll(viewer);const after=await appSnap();draftPreserved(after,before);assert(visible(after.reader,after.bounds));assert(Math.abs(after.reader.top-before.reader.top)<=2,'actual peer prepend must preserve older reading position');assert(await viewer.evaluate(()=>window.__composerReader===document.querySelector('#room-timeline > li:last-child .card-body')),'actual peer passage node must remain identical');assert(after.firstText.includes(marker+'final'));await safeShot('editor');
   await viewer.locator('#timeline-latest').click();await settleScroll(viewer);const latest=await appSnap();controlsVisible(latest);assert(latest.first.top>=latest.bounds.top-2&&latest.first.top<latest.bounds.bottom,'actual peer Latest must reveal first row below sticky composer');assert.equal(latest.latest.count,0);assert.equal(latest.input.value,before.input.value);assert.equal(latest.composer.name,before.composer.name);await safeShot('stream');
   await viewer.locator('#chat-text').click();await viewer.locator('#chat-text').evaluate(e=>e.setSelectionRange(3,9));const preResize=await appSnap(),original=preResize.viewport;await viewer.setViewportSize({width:targetIndex===0?390:1280,height:844});await settleScroll(viewer);const resized=await appSnap();draftPreserved(resized,preResize);await safeShot('resized');await viewer.setViewportSize(original);await settleScroll(viewer);const restored=await appSnap();draftPreserved(restored,preResize);
   const reply=marker+'reply';
   await viewer.locator('#chat-text').fill(reply);
   await viewer.locator('#chat-send').click();
   await host.waitForFunction(reply=>document.querySelector('#room-timeline > li .card-body')?.textContent.includes(reply),reply);
   assert.equal(await viewer.locator('#chat-text').inputValue(),'','successful send must clear the message field');
   assert.equal(await viewer.locator('#chat-name').inputValue(),before.composer.name,'send must retain display name');
   const transport=await viewer.evaluate(()=>{const p=window.__newestPeer;return {connectedPeers:p.pcs.filter(pc=>pc.connectionState==='connected').length,openDataChannels:p.channels.filter(ch=>ch.readyState==='open').length,receivedMarkers:p.received,coordinatorContent:p.coordinatorContent}});assert(transport.connectedPeers>0&&transport.openDataChannels>0&&transport.receivedMarkers>=8);assert.equal(transport.coordinatorContent,0);const network=await peerNetworkStats(viewer);await writeFile(join(artifacts,'full-app-peer-stream-'+label+'.txt'),sanitise(await viewer.locator('#room-feed').innerText())+'\n',{mode:0o600});
   if(targetIndex===1)for(const page of appPages)await page.evaluate(()=>document.querySelector('#leave').click());return {emptyRoom,settingsViews,before,after,latest,resized,restored,receiptTransition,transport,network,scope:'Real app, one local coordinator, two exact-version Chrome contexts, synthetic RTC data-channel chat. No P2P media, capture, separate network or physical phone claim'};
  });
 }catch(e){if(!errors.length)errors.push('setup: '+sanitise(e.message))}
 finally{
  // The resource owner stops sampling and drains its paired read before its
  // owned browser closes contexts. Disposed component contexts stay open until then.
  if(owner)try{audit=await bounded(owner.close(),'owned resource cleanup',120000);if(!audit.passed)errors.push('owned resource cleanup failed')}catch{errors.push('owned resource cleanup unavailable')}else errors.push('owned browser did not launch');
  if(fixtureServer)try{fixtureServer.closeAllConnections();await bounded(new Promise(r=>fixtureServer.close(r)),'fixture listener cleanup',5000)}catch{errors.push('fixture listener cleanup failed')}
  if(control)try{await bounded(control.close(),'coordinator cleanup',5000)}catch{errors.push('coordinator cleanup failed')}
  try{after=await hashes();if(JSON.stringify(before)!==JSON.stringify(after))errors.push('hashed inputs changed')}catch{errors.push('final fingerprints unavailable')}
 }
 // Aggregate the last observations without process identities or raw native text.
 const resources=audit?.resources;
 const safeNumber=value=>Number.isSafeInteger(value)&&value>=0?value:null;
 const safeBoolean=value=>typeof value==='boolean'?value:null;
 const enumValue=(value,allowed)=>allowed.includes(value)?value:null;
 const rowCounts=rows=>Array.isArray(rows)?{count:rows.length,zeroLedger:rows.filter(row=>row.ledgerChargeBytes===0).length,unknownLedger:rows.filter(row=>safeNumber(row.ledgerChargeBytes)===null).length,zeroPeak:rows.filter(row=>row.peakClassification==='peak_zero').length,peakBelowCurrent:rows.filter(row=>row.peakClassification==='peak_below_current').length,unknownPeak:rows.filter(row=>row.peakClassification==='unknown').length,identityMismatch:rows.filter(row=>row.identityMatchesCurrentUid===false).length}:null;
 const systemSummary=value=>value?Object.fromEntries(['available','pressureLevel','normalLevel','warningLevel','criticalLevel','swapUsedBytes'].map(key=>[key,key==='available'?safeBoolean(value[key]):safeNumber(value[key])])):null;
 const resourceDiagnostics={contextShutdown:'resource owner drains sampling before closing retained contexts',retainedContexts:contexts.length,cleanup:resources?.cleanup?Object.fromEntries(['sampling','browser','sampler'].map(key=>[key,safeBoolean(resources.cleanup[key])])):null,lastSamples:(resources?.samples||[]).slice(-3).map((sample,index)=>({index:(resources.samples.length-Math.min(3,resources.samples.length))+index,flags:Object.fromEntries(['available','identityComplete','ledgerMetricComplete','laterLedgerMetricComplete','lifetimePeaksComplete','pairedPeakComplete','rowsTruncated','laterRowsTruncated'].map(key=>[key,safeBoolean(sample[key])])),counts:Object.fromEntries(['rowCount','laterRowCount','rowLimit'].map(key=>[key,safeNumber(sample[key])])),ledgerChargeSumBytes:safeNumber(sample.ledgerChargeSumBytes),laterLedgerChargeSumBytes:safeNumber(sample.laterLedgerChargeSumBytes),firstRows:rowCounts(sample.rows),laterRows:rowCounts(sample.laterRows),system:systemSummary(sample.systemMemory),laterSystem:systemSummary(sample.laterSystemMemory),phase:enumValue(sample.diagnosticPhase,['interface','before checkpoint','before identity lookup','native sample','after checkpoint','after identity lookup','comparison']),nativeFailure:sample.nativeFailure?{set:enumValue(sample.nativeFailure.set,['A','B']),phase:enumValue(sample.nativeFailure.phase,['identity-before','usage','identity-after','identity-changed','set-identity-changed','counter-range'])}:null,identityFailure:enumValue(sample.identityLookup?.reason,['missing observed identity','uid mismatch','invalid start identity','invalid status','zombie status']),censusDifference:sample.censusDifference?{added:safeNumber(sample.censusDifference.addedCount),removed:safeNumber(sample.censusDifference.removedCount),truncated:safeBoolean(sample.censusDifference.truncated)}:null}))};
 const cleanup={passed:audit?.passed===true,nativePassed:audit?.originalCleanup?.passed===true,resourcePassed:audit?.resources?.passed===true,resourceSamples:audit?.resources?.samples.length||0,resourcePolicy:audit?.resources?.policy,stop:audit?.resources?.stop?sanitise(audit.resources.stop.reason):null,errors:(audit?.errors||[]).map(sanitise),nativeBackend:audit?.backend?.kind,normalExit:audit?.exit?.code===0&&audit?.exit?.signal===null,observedProcesses:audit?.observed?.length||0,remainingProcesses:audit?.remaining?.length??null,resourceDiagnostics};
 const coverage=videoIntentOnly?'Social clip controls in the production timeline and styles with native touch, keyboard and generated local Blob picture. The already-verified local copy transition is driven at the component boundary.':declaredScope==='components'?'Persistent composer and social video controls in production layout with generated native Blob picture/tone; no actual-app or peer-transport qualification.':declaredScope==='peers'?'Actual app synthetic local P2P chat in desktop and 390px directions; no generated-picture or tone component qualification.':'Persistent composer production layout and components with generated native Blob picture/tone; actual app synthetic local P2P chat in desktop and 390px directions.';
 const report={passed:cases.length===expectedCases&&cases.every(c=>c.passed)&&!errors.length&&cleanup.passed,declaredScope,expectedCases,scope:coverage+' Exact-version browser viewport simulation only: no physical phone, separate network, P2P media continuity, capture, ASR/AI or physical audibility. CI-only loopback/mDNS flags, when enabled, qualify that labelled local transport only.',browserVersion:version,ciPeerNetworkFlags:process.env.PILOT_LOCAL_LOOPBACK==='1'?['--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns']:[],localLoopbackCandidatesEnabled:process.env.PILOT_LOCAL_LOOPBACK==='1',inputsUnchanged:JSON.stringify(before)===JSON.stringify(after),before,after,cases,errors,cleanup};
 await writeFile(reportPath,JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});console.log(JSON.stringify({passed:report.passed,declaredScope,expectedCases,cases:cases.length,errors,cleanup}));if(!report.passed)process.exitCode=1;
}

if(process.argv.includes('--check-fixture')){await bundle();console.log('Persistent composer native fixture compiles; no listener or browser was started.')}else await main();

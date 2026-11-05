import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {build} from 'esbuild';
const source=await readFile('src/app.ts','utf8');
const stubs={
 './local-transcriber':`export const prepareLocalTranscriber=async()=>{};export const localTranscriberPrepared=()=>true;export const localTranscriberSupported=()=>true;export const createLocalTranscriber=async options=>{globalThis.__clip.transcriberOptions=options;options.onState('listening');return {stop:async()=>{}}}`,
 './transcript-room':`export const validateTranscript=v=>v;export const createTranscriptRoom=()=>({list:()=>[],attach(){},detach(){},clear(){},receive(){},forgetPeer(){},publish:(...args)=>globalThis.__clip.transcriptPublish(...args),correct:async()=>{}})`,
 './clip-audio-assets':`export const createClipAudioAssets=()=>({attach(){globalThis.__clip.audioEvents.push('assets-attach')},detach(){globalThis.__clip.audioEvents.push('assets-detach')},clear(){globalThis.__clip.audioEvents.push('assets-clear')},list:()=>[],get:()=>undefined,has:()=>false,available:()=>0,ready(){},receive:()=>false,canSend:()=>false,forgetPeer(){},tick(){},ownsObject:()=>false,canServeHash:()=>false,authorizeObject:async()=>false,download:async()=>new Uint8Array()})`,
 './clip-audio-asset-controller':`export const createClipAudioAssetController=()=>({attach(){globalThis.__clip.audioEvents.push('controller-attach')},detach(){globalThis.__clip.audioEvents.push('controller-detach')},enable(value){globalThis.__clip.audioEvents.push(['enable',value])},enqueue(){},resetSource(){}})`,
 './clip-replay-room':`export const createClipReplayRoom=()=>({attach(){},detach(){},clearLeave(){},list:()=>[],ready(){},receive:()=>false,forgetPeer(){},canSend:()=>false})`,
 './clip-still-room':`export const createClipStillRoom=()=>({attach(){},detach(){},clear(){},list:()=>[],request(){},ready(){},receive:()=>false,forgetPeer(){}})`,
 './clip-still-controller':`export const createClipStillController=()=>({attach(){},detach(){},enable(){},enqueue(){},resetSource(){}})`,
 './clip-picture-viewer':`export const createClipPictureViewer=()=>({clear(){},refresh(){},get(){},enableAuto(){},busy:false})`,
 './clip-enrichment-reader':`export const createClipEnrichmentReader=read=>({read,clear(){}})`,
 './match-room':`export const createMatchRoom=()=>({attach(){},detach(){},clearLeave(){},list:()=>[],score:()=>undefined,ready(){},receive:()=>false,forgetPeer(){}})`,
 './match-context-view':`export const createMatchContextView=()=>({render(){},reset(){},destroy(){}})`,
 './room-message-budget':`export const createRoomMessageBudget=send=>({send,clear(){},forget(){},discardTranscripts(options){globalThis.__clip?.transcriptDiscards?.push(options)}})`,
 './clip-caption-controller':`export const createClipCaptionController=()=>({attach(){},detach(){},resetSource(){},enqueue(...args){globalThis.__clip.captionJobs.push(args)},enable(){}})`,
 './clip-caption-room':`export const createClipCaptionRoom=()=>({attach(){},detach(){},clear(){},list:()=>[],request(){},ready(){},receive:()=>false,forgetPeer(){}})`,
 './ai-request-queue':`export const createAiRequestQueue=()=>({attach(){},detach(){},request(){}})`,
 './peer-engine':`export function createPeerEngine(){}` ,
 './peer-engine-v2':`export function createPeerEngineV2(){}` ,
 './independent-source':`export function createIndependentSource(){}` ,
 './independent-viewer':`export function createIndependentViewer(){}` ,
 './playout':`export function createPlayout(){}` ,
 './clip-room':`export const createClipRoom=()=>globalThis.__clip.room`,
 './viewing-capability':`export function checkRoomCapabilities(){};export function checkViewerCapabilities(){};export function selectMediaSource(){};export class ViewingUnavailableError extends Error{}`,
 './clip-contract':`export const CLIP_MAX_BYTES=33554432,CLIP_MAX_OBJECTS=96,CLIP_MAX_AGE=1800000`,
 './media-source':`export const startPublisher=(...args)=>globalThis.__clip.start(...args)`,
 './capture-lifetime':`export const abortReason=s=>s.reason;export class CaptureEndedError extends Error{};export const selectCaptureTracks=s=>s;export const ownCaptureTracks=s=>()=>s.getTracks().forEach(t=>t.stop());export function createCaptureLifetime(){}`,
 './authority':`export const b64=()=>'';export const verifySourceSignature=()=>false;export function createSourceIdentity(){};export function randomKey(){return 'K'.repeat(43)};export function signHead(){};export function verifyHead(){}`,
};
const built=await build({stdin:{contents:source+`\nwindow.__clipApp={stage:clipStage,prepare:()=>{role='host';roomProfile=CHAT_ROOM_PROFILE},authenticate:()=>{joinedRoom={roomId:'room',sourceKey:'A'.repeat(43)}},setConfig:v=>config=v,connect:()=>{ws={readyState:WebSocket.OPEN,close(){}}},watch:()=>({enabled:viewer.enabled,mode:viewer.mode,suspended:viewer.suspended}),request:(id,action)=>viewer.request(id,action),userPaused:()=>viewer.userPaused,reattach:()=>viewer.reattach(),startTranscript,stopTranscript,publishClip,joinInvitation,recordClip,finishClip,clearClipPlayer,leave,renderClips,addClip:card=>timeline.addClip(card),capture:()=>clipCapture};`,resolveDir:process.cwd()+'/src',sourcefile:'app.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'boundaries',setup(b){b.onResolve({filter:/^\.\//},a=>stubs[a.path]?{path:a.path,namespace:'stub'}:undefined);b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path],loader:'js'}))}}]});
globalThis.setInterval=()=>0;globalThis.clearInterval=()=>{};
const url='data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'),tick=()=>new Promise(r=>setTimeout(r,0)),defer=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
class Element extends EventTarget{constructor(){super();this.classList={add(){},remove(){},toggle(){}};this.textContent='';this.children=[];this.value='';this.paused=true;this.src='';this.currentSrc='';this.srcObject=null;this.buffered={length:0};this.dataset={};this.attrs={};this.scrollTop=0;this.scrollHeight=0;this.clientHeight=100;}replaceChildren(){this.children=[]}append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n)}}remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=null}contains(node){return node===this||this.children.some(x=>x.contains(node))}get isConnected(){return !!this.parent}getBoundingClientRect(){return {top:0,bottom:100}}setAttribute(k,v){this.attrs[k]=v}getAttribute(k){return this.attrs[k]??null}focus(){}cloneNode(){return new Element()}replaceWith(){}removeAttribute(){this.src=''}pause(){this.paused=true}play(){this.paused=false;return Promise.resolve()}load(){}}
let serial=0;async function fixture({checkedBefore=false}={}){const els=new Map(),elements=id=>{if(!els.has(id))els.set(id,new Element());return els.get(id)},gate=defer(),track={readyState:'live',stop(){this.readyState='ended'}},stream={getTracks:()=>[track],getVideoTracks:()=>[track],getAudioTracks:()=>[],addEventListener(){},removeEventListener(){}};elements('clip-storage-opt-in').checked=checkedBefore;globalThis.document={getElementById:elements,createElement:()=>new Element()};globalThis.window=new EventTarget();globalThis.location=new URL('http://localhost/');Object.defineProperty(globalThis,'navigator',{configurable:true,value:{mediaDevices:{getDisplayMedia:()=>gate.promise}}});globalThis.fetch=async()=>({ok:true,json:async()=>({testMode:false,maxPeers:4,signalPath:'/signal'})});let opts,publisher={stop:async()=>{}};const room={list:()=>[],has:()=>false,available:()=>0,storageEnabled:()=>false,diskBytes:0,deleteStorage:async()=>{},clearStorage:async()=>{},closeStorage(){},clear(){},detach(){},get busy(){return false},get used(){return 0},download:()=>new Promise(()=>{})};globalThis.__clip={room,audioEvents:[],captionJobs:[],transcriptDiscards:[],transcriptPublish:async()=>{},start:async(s,o)=>{opts=o;return publisher}};await import(url+'#'+(++serial));await tick();elements('clip-caption').value='Test';window.__clipApp.prepare();return {api:window.__clipApp,elements,gate,track,stream,get options(){return opts},room}};
test('cancel while picker is pending stops late returned tracks and never starts publisher',async()=>{const f=await fixture(),pending=f.api.recordClip();f.elements('clip-cancel').onclick();f.gate.resolve(f.stream);await pending;assert.equal(f.track.readyState,'ended');assert.equal(f.options,undefined);assert.equal(f.api.capture(),undefined)});
test('capture-ended during active recording releases tracks and clears UI ownership',async()=>{const f=await fixture(),pending=f.api.recordClip();f.gate.resolve(f.stream);await pending;assert.ok(f.api.capture());f.options.onState('capture-ended','Capture stopped');assert.equal(f.track.readyState,'ended');assert.equal(f.api.capture(),undefined);assert.equal(f.elements('clip-status').textContent,'Capture stopped')});
test('cancel selected download aborts only its operation',async()=>{const f=await fixture();let signal;f.api.connect();f.room.list=()=>[{clipId:'id',expiresAtMs:Date.now()+60000,totalBytes:1}];f.room.download=(id,s)=>{signal=s;return new Promise((resolve,reject)=>s.addEventListener('abort',()=>reject(s.reason),{once:true}))};f.api.request('id','get');await tick();assert.equal(signal.aborted,false);f.elements('clip-download-cancel').onclick();await tick();assert.equal(signal.aborted,true);assert.match(f.elements('clip-status').textContent,/Download cancelled/)});
test('capture ends during publisher preparation and late publisher is stopped',async()=>{const f=await fixture(),gate=defer();let stopped=0,options;globalThis.__clip.start=async(s,o)=>{options=o;return gate.promise};const pending=f.api.recordClip();f.gate.resolve(f.stream);await tick();options.onState('capture-ended','Capture stopped');gate.resolve({stop:async()=>{stopped++}});await pending;assert.equal(f.track.readyState,'ended');assert.equal(f.api.capture(),undefined);assert.equal(stopped,1)});
test('an overdue capture callback stops tracks and cannot emit another fragment',async()=>{const f=await fixture(),pending=f.api.recordClip();f.gate.resolve(f.stream);await pending;f.api.capture().startedAt=performance.now()-180001;await assert.rejects(f.options.onObject({bytes:new Uint8Array([1])}),/three minutes/);assert.equal(f.track.readyState,'ended');assert.equal(f.options.signal.aborted,true);f.elements('clip-cancel').onclick()});

test('explicit Leave clears rendered clip cards',async()=>{const f=await fixture(),card={clipId:'id',caption:'Test',durationMs:1000};let cards=[card];f.room.list=()=>cards;f.room.clear=()=>{cards=[]};f.api.addClip(card);f.api.renderClips();assert.equal(f.elements('room-timeline').children.length,1);await f.api.leave();assert.equal(f.elements('room-timeline').children.length,0)});

test('Get waits for a reported peer copy and updates the visible card availability',async()=>{
 const f=await fixture();let available=0;
 f.room.list=()=>[{clipId:'id',caption:'Test',durationMs:1000,totalBytes:1048576}];f.room.available=()=>available;
 f.api.addClip(f.room.list()[0]);f.api.renderClips();
 const nodes=root=>[root,...root.children.flatMap(nodes)];
 const item=f.elements('room-timeline').children[0];
 const status=nodes(item).find(node=>node.className==='card-time');
 const get=nodes(item).find(node=>node.dataset.action==='get');
 assert.match(status.textContent,/Waiting for a copy/);assert.equal(get.getAttribute('aria-disabled'),'true');
 available=1;f.api.renderClips();
 assert.match(status.textContent,/Available from a participant/);assert.equal(get.getAttribute('aria-disabled'),'false');
});
test('a delayed deadline timer releases capture and never publishes an overlong clip',async()=>{
 const originalPerformance=Object.getOwnPropertyDescriptor(globalThis,'performance'),nativeSetTimeout=globalThis.setTimeout,nativeClearTimeout=globalThis.clearTimeout;let now=1000,timer,published=0;
 Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>now}});
 globalThis.setTimeout=(fn,ms,...args)=>{if(ms===179000){timer=fn;return 987654}return nativeSetTimeout(fn,ms,...args)};
 globalThis.clearTimeout=id=>{if(id!==987654)nativeClearTimeout(id)};
 try{const f=await fixture();f.room.publish=async()=>{published++};const pending=f.api.recordClip();f.gate.resolve(f.stream);await pending;assert.equal(typeof timer,'function');now=181001;timer();await tick();assert.equal(f.track.readyState,'ended');assert.equal(published,0);assert.equal(f.api.capture(),undefined);assert.match(f.elements('clip-status').textContent,/exceeded the three-minute limit/)}finally{globalThis.setTimeout=nativeSetTimeout;globalThis.clearTimeout=nativeClearTimeout;if(originalPerformance)Object.defineProperty(globalThis,'performance',originalPerformance)}
});
test('an object callback at the deadline aborts capture before publication',async()=>{
 const originalPerformance=Object.getOwnPropertyDescriptor(globalThis,'performance');let now=1000,published=0;Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>now}});
 try{const f=await fixture();f.room.publish=async()=>{published++};const pending=f.api.recordClip();f.gate.resolve(f.stream);await pending;now=181000;await assert.rejects(f.options.onObject({bytes:new Uint8Array([1])}),/three minutes/);assert.equal(f.track.readyState,'ended');assert.equal(f.options.signal.aborted,true);assert.equal(published,0);f.elements('clip-cancel').onclick()}finally{if(originalPerformance)Object.defineProperty(globalThis,'performance',originalPerformance)}
});

test('unjoined cleanup does not delete storage; explicit joined Leave does',async()=>{const f=await fixture();let deletes=0;f.room.deleteStorage=async()=>{deletes++};await f.api.leave(false,true);assert.equal(deletes,0);f.api.prepare();f.api.authenticate();await f.api.leave(false,true);assert.equal(deletes,1)});
test('joined room can delete old temporary copies while storage is off',async()=>{const f=await fixture();let deletes=0;f.room.deleteStorage=async()=>{deletes++};f.api.authenticate();f.elements('clip-storage-delete').onclick();await tick();assert.equal(deletes,1);assert.match(f.elements('clip-storage-status').textContent,/deleted/i)});

test('transient room A teardown preserves copies until a different room is joined',async()=>{const f=await fixture(),removed=[];f.room.deleteStorage=async(id,key)=>{removed.push([id,key])};f.api.authenticate();await f.api.leave();assert.equal(removed.length,0);f.api.setConfig({testMode:false,maxPeers:4,signalPath:'/signal',roomChatVersion:1,chatRoomProfile:'semk2-room/1'});const old=globalThis.WebSocket;globalThis.WebSocket=class{constructor(){throw Error('socket unavailable')}};try{const invite='http://localhost/#'+new URLSearchParams({room:'room-b',source:'B'.repeat(43),join:'J'.repeat(43),mode:'semk2-room/1'});await assert.rejects(f.api.joinInvitation(invite));assert.deepEqual(removed,[['room','A'.repeat(43)]])}finally{globalThis.WebSocket=old}});

test('fresh page resets opt-in and unjoined checkbox cannot open storage',async()=>{const f=await fixture({checkedBefore:true});let opens=0;f.room.enableStorage=async()=>{opens++};const box=f.elements('clip-storage-opt-in');assert.equal(box.checked,false);box.checked=true;box.onchange();await tick();assert.equal(opens,0);assert.equal(box.checked,false);f.api.authenticate();box.checked=true;box.onchange();await tick();assert.equal(opens,1)});
test('failed delete reports failure instead of claiming success',async()=>{const f=await fixture();f.api.authenticate();f.room.deleteStorage=async()=>{throw Error('blocked')};f.elements('clip-storage-delete').onclick();await tick();assert.match(f.elements('clip-storage-status').textContent,/Could not delete/)});

test('hiding a focused clip player moves focus to Latest without moving unrelated focus',async()=>{const f=await fixture(),video=f.elements('clip-player'),latest=f.elements('timeline-latest'),other=f.elements('chat-text');f.api.connect();const card={clipId:'id',expiresAtMs:Date.now()+60000,totalBytes:1};f.room.list=()=>[card];f.room.download=async()=>[Uint8Array.of(1)];latest.focus=()=>{document.activeElement=latest};f.api.request('id','play');await tick();document.activeElement=video;f.api.clearClipPlayer();assert.equal(document.activeElement,latest);f.api.request('id','play');await tick();document.activeElement=other;f.api.clearClipPlayer();assert.equal(document.activeElement,other)});
test('Leave from focused clip player moves focus out of the hidden session',async()=>{const f=await fixture(),video=f.elements('clip-player'),latest=f.elements('timeline-latest'),join=f.elements('join');latest.focus=()=>{document.activeElement=latest};join.focus=()=>{document.activeElement=join};document.activeElement=video;await f.api.leave();assert.equal(document.activeElement,join)});

test('explicit Leave button focus moves to Join before its panel is hidden',async()=>{const f=await fixture(),leave=f.elements('leave'),panel=f.elements('session-panel'),join=f.elements('join');panel.contains=node=>node===leave;join.focus=()=>{document.activeElement=join};document.activeElement=leave;await f.api.leave(false,true);assert.equal(document.activeElement,join)});
test('stopping rounds moves focus from the hidden Stop button to Start',async()=>{const f=await fixture();f.elements('rounds-start').focus=()=>{document.activeElement=f.elements('rounds-start')};f.elements('rounds-start').onclick();document.activeElement=f.elements('rounds-stop');f.elements('rounds-stop').onclick();assert.equal(document.activeElement,f.elements('rounds-start'));f.gate.resolve(f.stream);await tick();assert.equal(f.track.readyState,'ended')});
test('recovery retains automatic clip intent and the independent picture preference',async()=>{
 const f=await fixture();f.api.connect();f.elements('clip-pictures-auto').checked=false;
 f.elements('watch-start').onclick();assert.equal(f.elements('clip-pictures-auto').checked,false);
 await f.api.leave(true);assert.deepEqual(f.api.watch(),{enabled:true,mode:'highlights',suspended:true});
 assert.equal(f.elements('clip-pictures-auto').checked,false);
 await f.api.leave(false);assert.equal(f.api.watch().enabled,false);assert.equal(f.elements('clip-pictures-auto').checked,false);
});
test('cancel download pauses automatic clips without changing picture consent',async()=>{
 const f=await fixture();f.api.connect();f.elements('clip-pictures-auto').checked=true;
 f.elements('watch-start').onclick();assert.equal(f.elements('clip-pictures-auto').checked,true);
 f.elements('clip-download-cancel').onclick();assert.equal(f.elements('clip-pictures-auto').checked,true);
 assert.equal(f.elements('stream-video-auto').checked,false);assert.equal(f.api.watch().enabled,false);
});

// These controlled pause events verify intent state; actual trusted sound/frames are checked in the browser fixture.
test('enabling sound keeps an explicitly paused clip paused until Play',async()=>{
 const f=await fixture(),video=f.elements('clip-player');f.api.connect();
 const card={clipId:'id',expiresAtMs:Date.now()+60000,totalBytes:1};f.room.list=()=>[card];f.room.download=async()=>[Uint8Array.of(1)];
 let plays=0;video.play=()=>{plays++;video.paused=false;return Promise.resolve()};
 f.api.request('id','play');await tick();video.pause();video.dispatchEvent(new Event('pause'));
 assert.equal(f.api.userPaused(),true);const before=plays;f.elements('stream-sound').onclick();
 assert.equal(video.muted,false);assert.equal(video.paused,true);assert.equal(plays,before);assert.equal(f.api.userPaused(),true);
 f.elements('watch-resume').onclick();assert.equal(plays,before+1);assert.equal(f.api.userPaused(),false);await f.api.leave();
});
test('paused intent survives reconnect and enabling sound cannot restart fetching',async()=>{
 const f=await fixture(),video=f.elements('clip-player');f.api.connect();
 const card={clipId:'id',expiresAtMs:Date.now()+60000,totalBytes:1};f.room.list=()=>[card];let fetched=0;f.room.available=()=>1;f.room.download=async()=>{fetched++;return [Uint8Array.of(1)]};
 f.elements('watch-start').onclick();await tick();assert.equal(fetched,1);video.pause();video.dispatchEvent(new Event('pause'));assert.equal(f.api.userPaused(),true);
 await f.api.leave(true);f.api.prepare();f.api.connect();f.api.reattach();
 const before=fetched;f.elements('stream-sound').onclick();await tick();
 assert.equal(f.api.userPaused(),true);assert.equal(fetched,before);await f.api.leave();
});

test('audio sharing choice follows capture, survives same-room teardown, and resets on explicit leave',async()=>{
 const f=await fixture(),choice=f.elements('clip-audio-opt-in'),events=globalThis.__clip.audioEvents;
 choice.checked=false;choice.onchange();assert.deepEqual(events.at(-1),['enable',false]);events.length=0;
 const capture=f.api.recordClip();f.gate.resolve(f.stream);await capture;
 assert(events.some(event=>Array.isArray(event)&&event[0]==='enable'&&event[1]===false));
 await f.api.leave(true);assert.equal(choice.checked,false);assert(events.includes('assets-detach'));assert(events.includes('controller-detach'));
 await f.api.leave(false);assert.equal(choice.checked,true);assert(events.includes('assets-clear'));
});

// Fractional monotonic capture clocks must still reach the integer-millisecond sampler.
test('event caption focus survives fractional source-clock offsets and is clipped to the signed duration',async()=>{
 const f=await fixture(),card={clipId:'context',signature:'signed-context'};f.room.publish=async()=>card;
 const signal=new AbortController().signal;
 await f.api.publishClip('Event',[],30000,signal,()=>true,{cueMediaStartMs:18000.25,cueMediaEndMs:21000.75,sourceStartMs:10000,sourceEndMs:40000,coverage:'complete',hint:'goal'});
 assert.deepEqual(globalThis.__clip.captionJobs.at(-1),[card,{startMs:8000,endMs:11001}]);
 await f.api.publishClip('Edge',[],30000,signal,()=>true,{cueMediaStartMs:9999.25,cueMediaEndMs:40000.75,sourceStartMs:10000,sourceEndMs:40000,coverage:'partial',hint:'score'});
 assert.deepEqual(globalThis.__clip.captionJobs.at(-1),[card,{startMs:0,endMs:30000}]);
 await f.api.publishClip('Baseline',[],10000,signal);assert.deepEqual(globalThis.__clip.captionJobs.at(-1),[card,undefined]);
});

test('app source abort invalidates the actual publisher callback, discards queued originals and preserves corrections',async()=>{
 const f=await fixture(),abort=new AbortController(),held=defer();let operation;
 f.elements('transcript-opt-in').checked=true;
 globalThis.__clip.transcriptPublish=(...args)=>{operation=args;return held.promise};
 await f.api.startTranscript({track:f.track,startedAt:performance.now(),signal:abort.signal});
 const recognizer=globalThis.__clip.transcriberOptions;
 recognizer.onSegment({text:'old source',startMs:0,endMs:100});await tick();
 assert(operation);assert.equal(operation[3](),true);
 const before=globalThis.__clip.transcriptDiscards.length;
 abort.abort();assert.equal(operation[3](),false);
 assert.equal(globalThis.__clip.transcriptDiscards.length,before+1);
 assert.deepEqual(globalThis.__clip.transcriptDiscards.at(-1),{preserveCorrections:true});
 assert.match(f.elements('transcript-status').textContent,/source ended/);
 const text=f.elements('transcript-status').textContent;
 recognizer.onSegment({text:'late old result',startMs:100,endMs:200});recognizer.onState('listening');
 held.resolve();await tick();assert.equal(f.elements('transcript-status').textContent,text);
 f.api.stopTranscript();
});
test('app keeps publication failure visible across later speech-recognition state updates and keeps recognition running',async()=>{
 const f=await fixture(),abort=new AbortController();let attempts=0;
 f.elements('transcript-opt-in').checked=true;
 globalThis.__clip.transcriptPublish=async()=>{attempts++;throw Error('temporary publication error')};
 await f.api.startTranscript({track:f.track,startedAt:performance.now(),signal:abort.signal});
 const recognizer=globalThis.__clip.transcriberOptions;
 recognizer.onSegment({text:'words',startMs:0,endMs:100});await tick();
 assert.equal(attempts,1);assert.equal(recognizer.signal.aborted,false);
 assert.match(f.elements('transcript-status').textContent,/could not be shared/);
 recognizer.onState('listening');assert.match(f.elements('transcript-status').textContent,/could not be shared/);
 recognizer.onState('incomplete');assert.match(f.elements('transcript-status').textContent,/could not be shared/);
 f.api.stopTranscript();assert.equal(recognizer.signal.aborted,true);
});

// Geometry and visible frames are verified separately by the native card-stream fixture.
test('enabling sound on a playing clip restores following, while mute and explicit pause preserve the reading position',async()=>{
 const f=await fixture(),video=f.elements('clip-player');f.api.connect();
 const card={clipId:'id',expiresAtMs:Date.now()+60000,totalBytes:1};f.room.list=()=>[card];f.room.download=async()=>[Uint8Array.of(1)];
 f.api.request('id','play');await tick();let reveals=0;f.api.stage.reveal=()=>reveals++;
 video.muted=true;f.elements('stream-sound').onclick();assert.equal(reveals,1);assert.equal(video.muted,false);
 f.elements('stream-sound').onclick();assert.equal(reveals,1);assert.equal(video.muted,true);
 await tick(); // Let the trusted resume's play promise settle before the separate native pause event.
 video.pause();video.dispatchEvent(new Event('pause'));assert.equal(f.api.userPaused(),true);
 f.elements('stream-sound').onclick();assert.equal(reveals,1);assert.equal(video.paused,true);
 await f.api.leave();
});

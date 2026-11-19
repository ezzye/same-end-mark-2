import {fakeStyle} from './fake-style.mjs';
import {fakeClassList} from './fake-class-list.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {build} from 'esbuild';
const rawSource=await readFile('src/app.ts','utf8');
const source=rawSource.replace("await connectRoom({roomId:created.roomId,token:created.hostToken,sourceKey,profile:CHAT_ROOM_PROFILE},'host',true,signal);", "role='host';roomProfile=CHAT_ROOM_PROFILE;ws={readyState:WebSocket.OPEN,close(){}};joinedRoom={roomId:'room',sourceKey};socialPlaybackAuthority.begin('room',sourceKey,Date.now()+60000);liveAudioRoom=globalThis.__clip.hostRoom;if(globalThis.__clip.realRoom){joinedRoom={roomId:'room',sourceKey};clips.attach({roomId:'room',sourceKey,engine:{drop(){},has(){return false}},privateKey:sourcePrivate,current:()=>true,peers:()=>[],send:()=>true,canForward:()=>true,changed:()=>{}});activateRoomStorage(()=>true)};").replace("const {response,data:created}=await roomRequest('/api/rooms',{method:'POST',headers:{'Content-Type':'application/json',...(hostAccess?{'X-Create-Key':hostAccess}:{})},body:JSON.stringify({sourceKey,profile:CHAT_ROOM_PROFILE})},signal);", "const response={ok:true},created={profile:CHAT_ROOM_PROFILE,sourceKey,roomId:'room',hostToken:'host',viewerToken:'viewer',expiresAtMs:Date.now()+60000};");
const stubs={
 // The real entry/focus view is qualified in invite-entry-browser.mjs; keep this non-UI boundary isolated.
 './retained-programme-audio-bridge':`export const createRetainedProgrammeAudioBridge=o=>globalThis.__clip.createBridge(o)`,
 './invite-entry-view':`export const createInviteEntryView=()=>{let state='off';return {get state(){return state},set(next){state=next},restoreFocus(){}}}`,
 './clip-audio-assets':`export const createClipAudioAssets=()=>({attach(){globalThis.__clip.audioEvents.push('assets-attach')},detach(){globalThis.__clip.audioEvents.push('assets-detach')},clear(){globalThis.__clip.audioEvents.push('assets-clear')},list:()=>[],get:()=>undefined,has:()=>false,hasLocal:()=>false,localSnapshot:()=>[],clearLocal(){},readLocal:async()=>{throw Error('fixture has no verified local audio')},available:()=>0,ready(){},receive:()=>false,canSend:()=>false,forgetPeer(){},tick(){},ownsObject:()=>false,canServeHash:()=>false,authorizeObject:async()=>false,download:async()=>new Uint8Array()})`,
 './clip-audio-asset-controller':`export const createClipAudioAssetController=()=>({attach(){globalThis.__clip.audioEvents.push('controller-attach')},detach(){globalThis.__clip.audioEvents.push('controller-detach')},enable(value){globalThis.__clip.audioEvents.push(['enable',value])},enqueue(){},resetSource(){}})`,
 './clip-replay-room':`export const createClipReplayRoom=()=>({attach(){},detach(){},clearLeave(){},list:()=>[],ready(){},receive:()=>false,forgetPeer(){},canSend:()=>false})`,
 './clip-still-room':`export const createClipStillRoom=()=>({attach(){},detach(){},clear(){},list:()=>[],request(){},ready(){},receive:()=>false,forgetPeer(){}})`,
 './clip-still-controller':`export const createClipStillController=()=>({attach(){},detach(){},enable(){},enqueue(){},resetSource(){}})`,
 './clip-picture-viewer':`export const createClipPictureViewer=()=>({clear(){},suspend(){},refresh(){},get(){},enableAuto(){},busy:false})`,
 './clip-enrichment-reader':`export const createClipEnrichmentReader=read=>({read,clear(){}})`,
 './match-room':`export const createMatchRoom=()=>({attach(){},detach(){},clearLeave(){},list:()=>[],score:()=>undefined,ready(){},receive:()=>false,forgetPeer(){}})`,
 './match-context-view':`export const createMatchContextView=()=>({render(){},reset(){},destroy(){}})`,
 './room-message-budget':`export const createRoomMessageBudget=send=>({send,clear(){},forget(){},discardTranscripts(options){globalThis.__clip?.transcriptDiscards?.push(options)}})`,
 './clip-caption-controller':`export const createClipCaptionController=()=>({attach(){},detach(){},resetSource(){},enqueue(){},enable(){}})`,
 './clip-caption-room':`export const validateClipCaptionEntry=()=>{throw Error('Caption validation outside this fixture')}; export const validateClipRecognition=()=>{throw Error('Recognition validation outside this fixture')}; export const createClipCaptionRoom=()=>({attach(){},detach(){},clear(){},list:()=>[],recognitions:()=>[],passages:()=>[],publish(){},publishRecognition(){},publishPassages(){},restore(){},restoreRecognition(){},restorePassages(){},request(){},ready(){},tick(){},canSend:()=>false,receive:()=>false,forgetPeer(){}})`,
 './ai-request-queue':`export const createAiRequestQueue=()=>({attach(){},detach(){},setInterval(){},request(){}})`,
 './peer-engine':`export function isCleanPeerFetchAbort(){return false};export function createPeerEngine(){};export function createObjectPeerEngine(){}` ,
 './peer-engine-v2':`export function createPeerEngineV2(){}` ,
 './independent-source':`export function createIndependentSource(){}` ,
 './independent-viewer':`export function createIndependentViewer(){}` ,
 './playout':`export function createPlayout(){}` ,
 './clip-room':`export const createClipRoom=()=>globalThis.__clip.room`,
 './viewing-capability':`export function checkRoomCapabilities(){};export function checkViewerCapabilities(){};export function selectMediaSource(){};export class ViewingUnavailableError extends Error{}`,
 './clip-contract':`export const CLIP_MAX_BYTES=33554432,CLIP_MAX_OBJECTS=96,LEGACY_CLIP_LIFETIME_MS=1800000;export function validateClipCard(){throw Error('Unexpected clip validation in isolated app fixture')};export function validateClipManifest(){throw Error('Unexpected clip manifest validation in isolated app fixture')}`,
 './media-source':`export const startPublisher=(...args)=>globalThis.__clip.start(...args)`,
 './capture-lifetime':`export const abortReason=s=>s.reason;export class CaptureEndedError extends Error{};export const selectCaptureTracks=s=>s;export const ownCaptureTracks=s=>()=>s.getTracks().forEach(t=>t.stop());export function createCaptureLifetime(){}`,
 './authority':`export const unb64=text=>Uint8Array.from(atob(text.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));export const b64=()=>'';export const verifySourceSignature=()=>false;export async function createSourceIdentity(){return {privateKey:'key',publicKey:'A'.repeat(43)}};export function randomKey(){return 'K'.repeat(43)};export function signHead(){};export function verifyHead(){}`,
};
const built=await build({stdin:{contents:source+`\nwindow.__clipApp={prepare:()=>{role='host';roomProfile=CHAT_ROOM_PROFILE},authenticate:()=>{joinedRoom={roomId:'room',sourceKey:'A'.repeat(43)}},setConfig:v=>config=v,connect:()=>{ws={readyState:WebSocket.OPEN,close(){}};joinedRoom={roomId:'room',sourceKey:'A'.repeat(43)};socialPlaybackAuthority.begin(joinedRoom.roomId,joinedRoom.sourceKey,Date.now()+60000)},watch:()=>({enabled:viewer.enabled,mode:viewer.mode,suspended:viewer.suspended}),request:(id,action)=>viewer.request(id,action),userPaused:()=>viewer.userPaused,reattach:()=>viewer.reattach(),startChatRoom,testDefaultListing:()=>{roomId='room';return listNewRoom({roomId:'room',hostToken:'host'},new AbortController().signal)},joinInvitation,recordClip,finishClip,clearClipPlayer,leave,renderClips,addClip:card=>timeline.addClip(card),capture:()=>clipCapture,programme:()=>programme.state,soundEnabled:()=>streamSoundEnabled,acceptHostHead:head=>acceptRoomLegacyHead('host',head,liveAudioRoom,session,ws),retained:()=>retainedAudio,sourceChoice:()=>retainedSourceChoice?.state()};`,resolveDir:process.cwd()+'/src',sourcefile:'app.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,alias:{punycode:'punycode/'},plugins:[{name:'boundaries',setup(b){b.onResolve({filter:/^\.\//},a=>stubs[a.path]?{path:a.path,namespace:'stub'}:undefined);b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path],loader:'js'}))}}]});
globalThis.setInterval=()=>0;globalThis.clearInterval=()=>{};
const url='data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'),tick=()=>new Promise(r=>setTimeout(r,0)),defer=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
class Element extends EventTarget{insertBefore(node,before){node.parent=this;const index=this.children.indexOf(before);if(index<0)this.children.push(node);else this.children.splice(index,0,node);return node}after(...nodes){const parent=this.parent;if(!parent)return;let index=parent.children.indexOf(this)+1;for(const node of nodes){if(node.parent){const old=node.parent.children.indexOf(node);if(old>=0){node.parent.children.splice(old,1);if(node.parent===parent&&old<index)index--}}node.parent=parent;parent.children.splice(index++,0,node)}}get parentElement(){return this.parent??null}constructor(){super();this.style=fakeStyle();this.classList=fakeClassList();this.textContent='';this.children=[];this.value='';this.paused=true;this.src='';this.currentSrc='';this.srcObject=null;this.buffered={length:0};this.dataset={};this.attrs={};this.scrollTop=0;this.scrollHeight=0;this.clientHeight=100;}replaceChildren(){this.children=[]}append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n)}}remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=null}contains(node){return node===this||this.children.some(x=>x.contains(node))}querySelector(){return null}get isConnected(){return !!this.parent}getBoundingClientRect(){return {top:0,bottom:100}}setAttribute(k,v){this.attrs[k]=v}getAttribute(k){return k==='src'?(this.src||null):(this.attrs[k]??null)}focus(){}cloneNode(){return new Element()}replaceWith(){}removeAttribute(){this.src=''}pause(){this.paused=true}play(){this.paused=false;return Promise.resolve()}load(){}}
let serial=0;async function fixture({checkedBefore=false,realRoom,storage}={}){
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:storage});
 const els=new Map(),elements=id=>{if(!els.has(id))els.set(id,new Element());return els.get(id)},gate=defer(),track={readyState:'live',getSettings:()=>({displaySurface:'browser'}),addEventListener(){},removeEventListener(){},stop(){this.readyState='ended'}},stream={getTracks:()=>[track],getVideoTracks:()=>[track],getAudioTracks:()=>[],addEventListener(){},removeEventListener(){},clone(){return this}};for(const id of ['stream-video-auto','join-video-auto','join-pictures-auto','clip-pictures-auto','clip-audio-opt-in','clip-still-opt-in','transcript-opt-in','clip-caption-opt-in','commentary-opt-in'])elements(id).checked=true;elements('clip-storage-opt-in').checked=checkedBefore;globalThis.document=Object.assign(new EventTarget(),{body:new Element(),querySelector:()=>null,getElementById:elements,createElement:()=>new Element()});globalThis.window=new EventTarget();window.top=window;window.self=window;globalThis.location=new URL('http://localhost/');Object.defineProperty(globalThis,'navigator',{configurable:true,value:{mediaDevices:{getDisplayMedia:()=>gate.promise}}});globalThis.fetch=async()=>({ok:true,json:async()=>({testMode:false,maxPeers:4,signalPath:'/signal'})});let opts,publisher={stop:async()=>{}};const room={parentForAsset:id=>room.list().some(card=>card.clipId===id)?id:undefined,hasPlayable:id=>room.has(id),availablePlayable:id=>room.available(id),representation:id=>room.list().find(c=>c.clipId===id),representationCurrent:(id,asset)=>JSON.stringify(room.list().find(c=>c.clipId===id))===JSON.stringify(asset),discardResume(){},retainResumeFor(){},hasResume:()=>false,list:()=>[],has:()=>false,available:()=>0,storageEnabled:()=>false,postStorageEnabled:()=>false,postStorageFailure:()=>undefined,viewingStore:()=>undefined,enableStorage:async()=>{throw Error('fixture storage unavailable')},diskBytes:0,deleteStorage:async()=>{},clearStorage:async()=>{},closeStorage(){},clear(){},detach(){},get busy(){return false},get used(){return 0},download:()=>new Promise(()=>{})};globalThis.__clip={room:realRoom||room,realRoom:!!realRoom,audioEvents:[],start:async(s,o)=>{opts=o;return publisher}};await import(url+'#'+(++serial));await tick();elements('clip-caption').value='Test';window.__clipApp.prepare();return {api:window.__clipApp,elements,gate,track,stream,get options(){return opts},room}};
test('fresh join applies the selected data choices before connection begins',async()=>{
 const f=await fixture();f.api.setConfig({testMode:false,maxPeers:4,signalPath:'/signal',roomChatVersion:1,chatRoomProfile:'semk2-room/1'});
 f.elements('join-video-auto').checked=false;f.elements('join-pictures-auto').checked=false;
 const previous=globalThis.WebSocket;let observed;globalThis.WebSocket=class{constructor(){observed={video:f.elements('stream-video-auto').checked,pictures:f.elements('clip-pictures-auto').checked};throw Error('socket unavailable')}};
 try{const invite='http://localhost/#'+new URLSearchParams({room:'room',source:'B'.repeat(43),join:'J'.repeat(43),mode:'semk2-room/1'});await assert.rejects(f.api.joinInvitation(invite));assert.deepEqual(observed,{video:false,pictures:false})}finally{globalThis.WebSocket=previous}
});

test('the default listing status requires a saved listing and direct admission from the service',async()=>{
 const f=await fixture();
 const status=f.elements('directory-host-status');
 let response={},requests=[];
 globalThis.fetch=async(_url,options)=>{requests.push(JSON.parse(options.body));return {ok:true,json:async()=>response}};
 f.elements('entry-public').checked=false;
 await f.api.testDefaultListing();
 assert.match(status.textContent,/not listed/);
 assert.equal(requests.length,0);

 f.elements('entry-public').checked=true;
 await f.api.testDefaultListing();
 assert.match(status.textContent,/could not be listed/);
 assert.equal(requests.length,1);
 assert.equal(requests[0].openDirect,true);

 response={saved:true,direct:false};
 await f.api.testDefaultListing();
 assert.match(status.textContent,/Visitors must request an invitation/);
 response={saved:true,direct:true};
 await f.api.testDefaultListing();
 assert.match(status.textContent,/Anyone can join/);
 await f.api.leave();
});

const autoPreferenceKey='same-end.video-preparation.automatic.v1';
const keyOnlyPreferenceKey='same-end.video-preparation.key-moments-only.v1';

function memoryStorage(entries=[]){
 const values=new Map(entries);
 return {values,getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
}

function videoPreferences(f){
 return {
  join:f.elements('join-video-auto').checked,
  room:f.elements('stream-video-auto').checked,
  keyOnly:f.elements('stream-video-key-only').checked,
 };
}

function choose(f,id,value){
 const input=f.elements(id);
 input.checked=value;
 input.onchange();
}

async function preferencesAtConnection(f,fragment){
 f.api.setConfig(roomConfig);
 const previous=globalThis.WebSocket;
 const unavailable=Error('socket unavailable');
 let observed;
 globalThis.WebSocket=class{
  constructor(){
   observed=videoPreferences(f);
   throw unavailable;
  }
 };
 try {
  await assert.rejects(f.api.joinInvitation('http://localhost/#'+new URLSearchParams(fragment)),error=>error===unavailable);
  return observed;
 } finally {
  globalThis.WebSocket=previous;
 }
}

test('viewing options persist across leave and new page loads before joining a room or a shared post',async()=>{
 const storage=memoryStorage();
 const f=await fixture({storage});
 assert.deepEqual(videoPreferences(f),{join:true,room:true,keyOnly:false});
 assert.equal(storage.values.size,0);
 choose(f,'stream-video-auto',false);
 choose(f,'stream-video-key-only',true);
 await f.api.leave();
 const selected={join:false,room:false,keyOnly:true};
 assert.deepEqual(videoPreferences(f),selected);
 assert.deepEqual(storage.values,new Map([[autoPreferenceKey,'off'],[keyOnlyPreferenceKey,'on']]));

 const reload=await fixture({storage});
 assert.deepEqual(videoPreferences(reload),selected);
 const invitation={room:'R'.repeat(22),source:'S'.repeat(43),join:'J'.repeat(43),mode:roomConfig.chatRoomProfile};
 assert.deepEqual(await preferencesAtConnection(reload,invitation),selected);

 const shared=await fixture({storage});
 globalThis.fetch=async()=>({ok:true,json:async()=>({sourceKey:invitation.source,profile:invitation.mode})});
 const link={room:invitation.room,share:'C'.repeat(43),post:'clip:'+'A'.repeat(43)};
 assert.deepEqual(await preferencesAtConnection(shared,link),selected);
 assert.deepEqual(storage.values,new Map([[autoPreferenceKey,'off'],[keyOnlyPreferenceKey,'on']]));

 choose(shared,'join-video-auto',true);
 choose(shared,'stream-video-key-only',false);
 assert.deepEqual(videoPreferences(await fixture({storage})),{join:true,room:true,keyOnly:false});
 assert.deepEqual(storage.values,new Map([[autoPreferenceKey,'on'],[keyOnlyPreferenceKey,'off']]));
});

test('unavailable or unsupported saved preferences retain defaults, with changes kept on the current page',async()=>{
 const blocked=()=>{throw Error('storage unavailable')};
 for(const storage of [
  {getItem:blocked,setItem:blocked},
  memoryStorage([[autoPreferenceKey,'obsolete'],[keyOnlyPreferenceKey,'obsolete']]),
 ]){
  const f=await fixture({storage});
  assert.deepEqual(videoPreferences(f),{join:true,room:true,keyOnly:false});
  choose(f,'stream-video-auto',false);
  choose(f,'stream-video-key-only',true);
  await f.api.leave();
  assert.deepEqual(videoPreferences(f),{join:false,room:false,keyOnly:true});
 }
});

test('a rejected save is visible on both surfaces until each failed choice is saved',async()=>{
 const storage=memoryStorage([[autoPreferenceKey,'on'],[keyOnlyPreferenceKey,'off']]);
 const failedKeys=new Set([autoPreferenceKey]);
 const f=await fixture({storage:{
  getItem:storage.getItem,
  setItem(key,value){
   if(failedKeys.has(key))throw Error('storage write rejected');
   storage.setItem(key,value);
  },
 }});
 const warning='This video choice applies while this page is open. Your browser could not save it.';
 const assertSaveStatus=expected=>{
  assert.equal(f.elements('join-video-save-status').textContent,expected);
  assert.equal(f.elements('stream-video-save-status').textContent,expected);
 };
 assertSaveStatus('');
 choose(f,'stream-video-auto',false);
 assert.equal(storage.getItem(autoPreferenceKey),'on');
 await f.api.leave();
 assert.deepEqual(videoPreferences(f),{join:false,room:false,keyOnly:false});
 assertSaveStatus(warning);

 choose(f,'stream-video-key-only',true);
 assertSaveStatus(warning);
 failedKeys.add(keyOnlyPreferenceKey);
 choose(f,'stream-video-key-only',false);
 assertSaveStatus(warning);

 failedKeys.delete(autoPreferenceKey);
 choose(f,'join-video-auto',true);
 choose(f,'join-video-auto',false);
 assert.equal(storage.getItem(autoPreferenceKey),'off');
 assertSaveStatus(warning);
 failedKeys.delete(keyOnlyPreferenceKey);
 choose(f,'stream-video-key-only',true);
 assert.equal(storage.getItem(keyOnlyPreferenceKey),'on');
 assertSaveStatus('');
});

test('changing the current watch state does not change the saved preparation choice',async()=>{
 const storage=memoryStorage();
 const f=await fixture({storage});
 f.api.connect();
 f.elements('watch-start').onclick();
 assert.equal(f.api.watch().enabled,true);
 f.api.clearClipPlayer();
 assert.equal(f.api.watch().enabled,false);
 assert.equal(f.elements('stream-video-auto').checked,false);
 assert.equal(storage.values.size,0);
 await f.api.leave();
 assert.deepEqual(videoPreferences(f),{join:true,room:true,keyOnly:false});
});

test('host starting capture does not resume a deliberately paused clip',async()=>{
 const f=await fixture(),video=f.elements('clip-player');f.api.connect();f.elements('watch-start').onclick();
 const card={clipId:'id',durationMs:30000,expiresAtMs:Date.now()+60000,totalBytes:1,manifest:{lengthBytes:1}};f.room.list=()=>[card];f.room.available=()=>1;f.room.download=async()=>[Uint8Array.of(1)];
 let plays=0;video.play=()=>{plays++;video.paused=false;return Promise.resolve()};
 f.api.request('id','play');await tick();assert(video.src);video.currentSrc=video.src;video.readyState=3;video.duration=30;video.dispatchEvent(new Event('canplay'));await tick();f.elements('stream-video-auto').checked=true;video.pause();video.dispatchEvent(new Event('pause'));
 assert.equal(f.api.userPaused(),true);assert.equal(f.elements('stream-video-auto').checked,true);const before=plays;
 f.elements('moments-start').onclick();await tick();assert.equal(f.api.userPaused(),true);assert.equal(f.elements('stream-video-auto').checked,true);assert.equal(plays,before);assert.equal(video.paused,true);
 f.elements('moments-stop-global').onclick();f.gate.resolve(f.stream);await tick();await f.api.leave();
});

test('fresh host prepares posts and later capture respects a native pause',async()=>{
 const f=await fixture(),video=f.elements('clip-player');f.api.setConfig({testMode:false,maxPeers:4,signalPath:'/signal',roomChatVersion:1,chatRoomProfile:'semk2-room/1'});
 await f.api.startChatRoom();assert.equal(f.api.watch().enabled,true);assert.equal(f.api.userPaused(),false);
 const card={clipId:'id',durationMs:30000,expiresAtMs:Date.now()+60000,totalBytes:1,manifest:{lengthBytes:1}};f.room.list=()=>[card];f.room.available=()=>1;f.room.download=async()=>[Uint8Array.of(1)];
 let plays=0;video.play=()=>{plays++;video.paused=false;return Promise.resolve()};f.api.request('id','play');await tick();assert(video.src);video.currentSrc=video.src;video.readyState=3;video.duration=30;video.dispatchEvent(new Event('canplay'));await tick();video.pause();video.dispatchEvent(new Event('pause'));
 assert.equal(f.api.userPaused(),true);const before=plays;f.elements('moments-start').onclick();await tick();assert.equal(f.api.userPaused(),true);assert.equal(f.elements('stream-video-auto').checked,true);assert.equal(plays,before);assert.equal(video.paused,true);
 f.elements('moments-stop-global').onclick();f.gate.resolve(f.stream);await tick();await f.api.leave();
});

test('a fresh host room preserves an audio opt-out and applies it to capture',async()=>{
 const f=await fixture();f.api.setConfig({testMode:false,maxPeers:4,signalPath:'/signal',roomChatVersion:1,chatRoomProfile:'semk2-room/1'});
 const choice=f.elements('clip-audio-opt-in');choice.checked=false;
 await f.api.startChatRoom();assert.equal(choice.checked,false);
 choice.checked=false;choice.onchange();globalThis.__clip.audioEvents.length=0;
 const capture=f.api.recordClip();f.gate.resolve(f.stream);await capture;
 assert(globalThis.__clip.audioEvents.some(event=>Array.isArray(event)&&event[0]==='enable'&&event[1]===false));
 await f.api.leave();
});

test('blocked play exposes explicit controls and an obsolete native play cannot undo pause',async()=>{
 const f=await fixture(),video=f.elements('clip-player');f.api.connect();f.elements('watch-start').onclick();
 const card={clipId:'id',durationMs:30000,expiresAtMs:Date.now()+60000,totalBytes:1,manifest:{lengthBytes:1}};f.room.list=()=>[card];f.room.available=()=>1;f.room.download=async()=>[Uint8Array.of(1)];
 video.play=()=>Promise.reject(Error('blocked'));f.api.request('id','play');await tick();assert(video.src);video.currentSrc=video.src;video.readyState=3;video.duration=30;video.dispatchEvent(new Event('canplay'));await tick();
 assert.equal(f.api.programme().visual.blocked,true);assert.equal(f.elements('watch-start').hidden,true);assert.equal(f.elements('watch-resume').hidden,false);assert.equal(video.controls,false);
 f.elements('watch-stop').onclick();video.paused=false;video.dispatchEvent(new Event('play'));await tick();
 assert.equal(f.api.programme().intent,'paused');assert.equal(f.api.programme().selection.id,'id');assert.equal(video.paused,true);assert.equal(video.muted,true);
 await f.api.leave();
});

test('stream pause preserves the mounted picture while picture pause does not pause the stream',async()=>{
 const f=await fixture(),video=f.elements('clip-player');f.api.connect();f.elements('watch-start').onclick();
 const card={clipId:'id',durationMs:30000,expiresAtMs:Date.now()+60000,totalBytes:1,manifest:{lengthBytes:1}};f.room.list=()=>[card];f.room.available=()=>1;f.room.download=async()=>[Uint8Array.of(1)];
 video.play=()=>{video.paused=false;return Promise.resolve()};f.api.request('id','play');await tick();assert(video.src);video.currentSrc=video.src;video.readyState=3;video.duration=30;video.dispatchEvent(new Event('canplay'));await tick();video.currentTime=12;
 f.elements('watch-pause-current').onclick();assert.equal(f.api.programme().intent,'manual');assert.equal(f.api.programme().visual.playing,false);assert.equal(video.currentTime,12);
 f.elements('watch-resume').onclick();await tick();assert.equal(f.api.programme().visual.playing,true);
 const src=video.src;f.elements('watch-stop').onclick();assert.equal(f.api.programme().intent,'paused');assert.equal(video.src,src);assert.equal(video.currentTime,12);assert.equal(video.paused,true);
 globalThis.HTMLElement=Element;f.elements('timeline-latest').dispatchEvent(new Event('click'));assert.equal(f.api.programme().intent,'paused');
 f.elements('watch-start').onclick();await tick();assert.equal(f.api.programme().intent,'manual');assert.equal(video.src,src);assert.equal(video.currentTime,12);assert.equal(video.paused,false);
 await f.api.leave();
});

function watchMediaPlays(f){
 const calls=[];
 for(const id of ['programme-live-audio','programme-live-audio-alternate','clip-player','clip-audio-player'])f.elements(id).play=()=>{calls.push(id);return Promise.resolve()};
 return calls;
}
const roomConfig={testMode:false,maxPeers:4,signalPath:'/signal',roomChatVersion:1,chatRoomProfile:'semk2-room/1'};
async function settleCapture(){for(let i=0;i<20;i++)await tick()}

test('homepage sharing starts finite capture without playing or attaching background sound',async()=>{
 const f=await fixture(),calls=watchMediaPlays(f);f.api.setConfig(roomConfig);f.stream.getAudioTracks=()=>[f.track];
 try{
  f.elements('share-create').onclick({isTrusted:true});f.gate.resolve(f.stream);await settleCapture();
  assert(f.options,'finite source publisher starts after room creation');assert.deepEqual(calls,[]);
  assert.equal(f.api.retained(),undefined);assert.equal(f.api.programme().owner,null);
 }finally{await f.api.leave().catch(()=>{})}
});

test('in-room capture preserves mute or pause and cannot start a player',async()=>{
 for(const choice of ['default','muted','paused','no-audio','cancelled']){
  const f=await fixture();f.api.setConfig(roomConfig);await f.api.startChatRoom();const calls=watchMediaPlays(f);
  if(choice==='muted')f.elements('stream-sound').onclick();
  if(choice==='paused')f.elements('watch-stop').onclick();
  const sound=f.api.soundEnabled();
  if(choice!=='no-audio')f.stream.getAudioTracks=()=>[f.track];
  try{
   f.elements('moments-start').onclick({isTrusted:true});
   if(choice==='cancelled')f.elements('moments-stop-global').onclick();
   f.gate.resolve(f.stream);await settleCapture();
   assert.equal(f.api.soundEnabled(),sound,choice);assert.deepEqual(calls,[],choice);assert.equal(f.api.programme().owner,null);
   if(choice==='paused')assert.equal(f.api.programme().intent,'paused');
   if(choice!=='cancelled')assert(f.options,'finite capture continues independently of playback');
   else assert.equal(f.options,undefined,'cancelled picker must not start a source publisher');
  }finally{await f.api.leave().catch(()=>{})}
 }
});

test('screen and window sharing never attach or start a local source monitor',async()=>{
 for(const surface of ['monitor','window',undefined]){
  const f=await fixture(),calls=watchMediaPlays(f);f.track.getSettings=()=>({displaySurface:surface});f.stream.getAudioTracks=()=>[f.track];f.api.setConfig(roomConfig);await f.api.startChatRoom();
  try{
   f.elements('moments-start').onclick({isTrusted:true});f.gate.resolve(f.stream);await settleCapture();
   assert(f.options);assert.deepEqual(calls,[]);assert.equal(f.api.retained(),undefined);
   f.elements('stream-sound').onclick();f.elements('stream-sound').onclick();assert.deepEqual(calls,[],'sound preference must not start a monitor');
  }finally{await f.api.leave().catch(()=>{})}
 }
});

test('changing capture surface cannot start a player or override post mute preference',async()=>{
 const f=await fixture(),calls=watchMediaPlays(f);let surface='browser';f.track.getSettings=()=>({displaySurface:surface});f.stream.getAudioTracks=()=>[f.track];f.api.setConfig(roomConfig);await f.api.startChatRoom();
 try{
  f.elements('moments-start').onclick({isTrusted:true});f.gate.resolve(f.stream);await settleCapture();assert(f.options);
  surface='monitor';f.elements('stream-sound').onclick();assert.equal(f.api.soundEnabled(),false);
  f.elements('stream-sound').onclick();assert.equal(f.api.soundEnabled(),true);assert.deepEqual(calls,[]);assert.equal(f.api.programme().owner,null);
 }finally{await f.api.leave().catch(()=>{})}
});

test('ending browser capture retains post sound preference',async()=>{
 const f=await fixture();let surface='browser';f.track.getSettings=()=>({displaySurface:surface});f.stream.getAudioTracks=()=>[f.track];
 f.api.setConfig({testMode:false,maxPeers:4,signalPath:'/signal',roomChatVersion:1,chatRoomProfile:'semk2-room/1'});await f.api.startChatRoom();
 f.elements('moments-start').onclick({isTrusted:true});f.gate.resolve(f.stream);for(let i=0;i<8;i++)await tick();assert.equal(f.api.soundEnabled(),true);
 f.track.readyState='ended';surface=undefined;f.elements('stream-sound').onclick();assert.equal(f.api.soundEnabled(),false);f.elements('stream-sound').onclick();assert.equal(f.api.soundEnabled(),true);await f.api.leave().catch(()=>{});
});


test('homepage starts selected capture while default clip storage is opening',async()=>{
 const diskGate=defer();let diskStarted=false;
 globalThis.__testClipDisk={rebind(){},expire(){},clear(){},forget(){},discard(){},discardById(){},hashes:()=>[],pinnedIds:()=>[],hasHash:()=>false,has:()=>false,close(){},get enabled(){return false},get bytes(){return 0},async enable(){diskStarted=true;await diskGate.promise;return []}};
 const real=await build({entryPoints:['src/clip-room.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'disk-boundary',setup(b){b.onResolve({filter:/^\.\/clip-disk$/},()=>({path:'disk',namespace:'boundary'}));b.onLoad({filter:/.*/,namespace:'boundary'},()=>({contents:'export const createClipDisk=()=>globalThis.__testClipDisk',loader:'js'}))}}]});
 const {createClipRoom}=await import('data:text/javascript;base64,'+Buffer.from(real.outputFiles[0].contents).toString('base64'));
 const room=createClipRoom(),f=await fixture({realRoom:room}),oldMediaSource=globalThis.MediaSource;let recording='';globalThis.MediaSource={isTypeSupported:()=>true};
 globalThis.__clip.hostRoom={beginCapture:id=>{recording=id},sourceCaptureId:()=>recording,currentHead:()=>undefined,currentRenditionHead:()=>undefined,isActive:()=>true,close(){},finish:async()=>{}};
 f.api.setConfig({testMode:false,maxPeers:4,signalPath:'/signal',roomChatVersion:1,chatRoomProfile:'semk2-room/1'});f.stream.getAudioTracks=()=>[f.track];
 try{f.elements('share-create').onclick({isTrusted:true});f.gate.resolve(f.stream);for(let i=0;i<15&&!diskStarted;i++)await tick();assert.equal(diskStarted,true);assert.equal(room.busy,true,'real clip room owns pending storage');for(let i=0;i<5;i++)await tick();assert(f.options,'finite source publisher starts before storage resolves');assert.equal(f.track.readyState,'live');assert.equal(room.busy,true,'recording does not bypass storage ownership');diskGate.resolve();for(let i=0;i<5;i++)await tick();assert.equal(room.busy,false)}finally{diskGate.resolve();await f.api.leave().catch(()=>{});globalThis.MediaSource=oldMediaSource}
});

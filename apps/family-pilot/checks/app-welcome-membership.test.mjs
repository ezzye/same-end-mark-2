import {fakeStyle} from './fake-style.mjs';
import {fakeClassList} from './fake-class-list.mjs';
// Actual app message handler with controlled fake DOM, socket and peer boundaries.
import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {build} from 'esbuild';
const entry=process.env.TEST_ORIGINAL||'src/app.ts',app=await readFile(entry,'utf8');
// Keep identity creation deterministic for the membership fixture, while using
// real key material for the production session export/restore boundary.
const fixtureKeys=await crypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify']);
globalThis.__membershipSigningIdentity={privateKey:fixtureKeys.privateKey,publicKey:Buffer.from(await crypto.subtle.exportKey('raw',fixtureKeys.publicKey)).toString('base64url')};

const stubs={
 // The real entry/focus view is qualified in invite-entry-browser.mjs; keep this non-UI boundary isolated.
 './invite-entry-view':`export const createInviteEntryView=()=>{let state='off';return {get state(){return state},set(next){state=next},restoreFocus(){}}}`,
 './capture-profile':`export const declaredSoundProfile=()=>'';export const profileNotice=()=>'';`,
 './viewing-capability':`export function checkRoomCapabilities(){};export function checkViewerCapabilities(){};export function selectMediaSource(mime){return globalThis.__fixture.selectMediaSource(mime)};export class ViewingUnavailableError extends Error{}`,
 './pipeline-trace':`export function enableTrace(){};export function trace(){};export function traceSnapshot(){return []}`,
 './peer-engine':`export function isCleanPeerFetchAbort(){return false};export const createPeerEngine=o=>globalThis.__fixture.createEngine(o);;export function createObjectPeerEngine(){return {connect:async()=>{},handleSignal:async()=>{},close(){},closePeer(){},stats:()=>({}),drop(){},fetch:async()=>{throw Error("audio unavailable")},put:async()=>{throw Error("audio unavailable")}}}`,
 './peer-engine-v2':`export const createPeerEngineV2=o=>globalThis.__fixture.createEngine(o);`,
 './independent-source':`export function createIndependentSource(){}`,
 './independent-viewer':`export const createIndependentViewer=o=>globalThis.__fixture.createViewer(o);`,
 './contracts-v2':`export const INDEPENDENT_AUDIO_PROFILE='independent-audio-v2';`,
 './source-ending':`export function classifyPictureEnding(){return 'finished'}`,
 './media-source':`export function startPublisher(){}`,
 './playout':`export function createPlayout(){return {stats:()=>({}),close:async()=>{},pause(){},append:async()=>{}}}`,
 './capture-lifetime':`export const abortReason=s=>s.reason;export class CaptureEndedError extends Error{};export function createCaptureLifetime(){};export function selectCaptureTracks(){};export function ownCaptureTracks(){}`,
 './authority':`export const unb64=text=>Uint8Array.from(atob(text.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));export const b64=bytes=>btoa(String.fromCharCode(...bytes)).replace(/=/g,'').replace(/\\+/g,'-').replace(/\\//g,'_');export const verifySourceSignature=()=>false;export const validateDescriptor=()=>{};export function createSourceIdentity(){return globalThis.__membershipSigningIdentity};export function randomKey(){return 'K'.repeat(43)};export function signHead(){};export const verifyHead=(...a)=>globalThis.__fixture.verifyHead(...a);`,
};
const built=await build({stdin:{contents:app+`\nwindow.__membershipTest={connectRoom,joinInvitation,cancelPendingRoomEntry,openInvitation,leave,ui,requireRoomName,newListing,getRole:()=>role,setClipRestore:fn=>{clips.restore=fn},setOwnerRestore:fn=>{restoreReturningOwnerText=fn},setClipDelete:fn=>{clips.deleteStorage=fn},suppliers,snapshot,processMedia,feed,validConfig,setConfig:v=>config=v,setIdentity:(id,key,invite)=>{roomId=id;sourceKey=key;lastInvitation=invite},prepareRecovery:()=>{config.viewerResume=true;viewerSessionKey='K'.repeat(43);lastInvitation='http://localhost/#room=rrrrrrrrrrrrrrrrrrrrrr&join='+('J'.repeat(43))+'&source='+('A'.repeat(43));},scheduleRecovery,cancelRecovery,recoverNow:()=>joinInvitation(lastInvitation,true,{recovery:true,epoch:recoveryEpoch}),getIntent:()=>wantsPlay,getGuestPictureIntent:()=>guestPictureIntent,testDeliveryHold:(overrides,testRole)=>{if(testRole!==undefined)role=testRole;window.__holdDescriptors??={};for(const [k,v] of Object.entries(overrides)){window.__holdDescriptors[k]??=Object.getOwnPropertyDescriptor(viewer,k);Object.defineProperty(viewer,k,{value:v,configurable:true})}renderStreamControls()},restoreDeliveryViewer:()=>{for(const [k,v] of Object.entries(window.__holdDescriptors||{}))Object.defineProperty(viewer,k,v)}};`,resolveDir:process.cwd()+'/src',sourcefile:'app.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,alias:{punycode:'punycode/'},plugins:[{name:'app-boundaries',setup(b){b.onResolve({filter:/^\.\//},a=>stubs[a.path]?{path:a.path,namespace:'stub'}:undefined);b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path],loader:'js'}));}}]});
const dataUrl='data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'),tick=()=>new Promise(r=>setTimeout(r,0)),defer=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
class Element extends EventTarget{after(...nodes){const parent=this.parent;if(!parent)return;let index=parent.children.indexOf(this)+1;for(const node of nodes){if(node.parent){const old=node.parent.children.indexOf(node);if(old>=0){node.parent.children.splice(old,1);if(node.parent===parent&&old<index)index--}}node.parent=parent;parent.children.splice(index++,0,node)}}get parentElement(){return this.parent??null}constructor(){super();this.style=fakeStyle();this.classList=fakeClassList();this.textContent='';this.children=[];this.value='';this.paused=true;this.src='';this.currentSrc='';this.srcObject=null;this.buffered={length:0};this.dataset={};this.attrs={};this.scrollTop=0;this.scrollHeight=0;this.clientHeight=100;}replaceChildren(){this.children=[]}append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n)}}insertBefore(node,reference){node.remove();const index=this.children.indexOf(reference);if(index<0)return this.append(node);node.parent=this;this.children.splice(index,0,node)}remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=null}contains(node){return node===this||this.children.some(x=>x.contains(node))}querySelector(selector){if(selector!=='source')return null;for(const child of this.children){if(child.tagName?.toLowerCase()==='source')return child;const nested=child.querySelector?.(selector);if(nested)return nested}return null}get isConnected(){return !!this.parent}getBoundingClientRect(){return {top:0,bottom:100}}hasAttribute(k){return !!this.attrs&&k in this.attrs}toggleAttribute(k,force){this.attrs||={};const on=force??!(k in this.attrs);if(on)this.attrs[k]='';else delete this.attrs[k];return on}setAttribute(k,v){this.attrs[k]=v}getAttribute(k){return k==='src'?(this.attrs[k]??(this.src||null)):(this.attrs[k]??null)}focus(){}cloneNode(){return new Element()}replaceWith(){}removeAttribute(){this.src=''}pause(){this.paused=true}load(){}}
class Socket extends EventTarget {static OPEN=1;static instances=[];static connecting=false;constructor(url,protocols){super();this.protocols=protocols;this.readyState=Socket.connecting?0:1;this.sent=[];this.welcomed=false;this.revision=0;Socket.instances.push(this)}send(value){this.sent.push(JSON.parse(value))}close(){this.readyState=3}emit(value,raw=false){value={...value};if(!raw&&value.type==='welcome'){if(value.revision===undefined)value.revision=0;if(value.expiresAtMs===undefined)value.expiresAtMs=Date.now()+60000;this.revision=value.revision;this.welcomed=true}else if(!raw&&(value.type==='peer-joined'||value.type==='peer-left')){if(value.revision===undefined)value.revision=this.welcomed?++this.revision:0;else if(this.welcomed&&Number.isSafeInteger(value.revision))this.revision=Math.max(this.revision,value.revision)}const event=new MessageEvent('message',{data:JSON.stringify(value)});this.dispatchEvent(event);this.onmessage?.(event)}}
const oldInterval=globalThis.setInterval;globalThis.setInterval=()=>0;globalThis.clearInterval=()=>{};globalThis.WebSocket=Socket;const elements=new Map();globalThis.document=Object.assign(new EventTarget(),{body:new Element(),querySelector:()=>null,createElement(){return new Element()},getElementById(id){if(!elements.has(id))elements.set(id,new Element());return elements.get(id)}});globalThis.window=new EventTarget();window.top=window;window.self=window;globalThis.location=new URL('http://localhost/');globalThis.fetch=async()=>({ok:true,json:async()=>({testMode:false,maxPeers:4,signalPath:'/signal'})});
let n=0;async function setup(profile,holdConnect=false,holdSignal=false,sequenceGate=false){elements.clear();globalThis.window=new EventTarget();window.top=window;window.self=window;const verify=defer(),signalGate=defer(),engines=[],signals=[],accepted=[];globalThis.__fixture={unsupported:false,selectMediaSource(){if(this.unsupported)throw Error('unsupported codec')},verifyHead:head=>{accepted.push(head.sequence);return sequenceGate&&head.sequence!==2?Promise.resolve():verify.promise},createEngine(options){const connection=defer(),engine={options,connection,connects:[],closedPeers:[],closed:false,fetches:0,fetch(){this.fetches++;return Promise.reject(Error('unexpected fetch'))},sendChat(id,raw,current){if(current&&!current())return false;this.sentChat??=[];this.sentChat.push([id,raw]);return this.chatSend!==false},connect(id){this.connects.push(id);return holdConnect?connection.promise:Promise.resolve()},async handleSignal(id,data){signals.push([id,data]);if(holdSignal)await signalGate.promise},closePeer(id){this.closedPeers.push(id)},close(){this.closed=true},stats(){return {}}};engines.push(engine);return engine},createViewer(options){return {acceptHead:head=>{accepted.push(head.sequence);if(sequenceGate&&head.sequence!==2){if(options.suppliers().length)options.engine.fetch();return Promise.resolve()}return verify.promise},pump(){},stats:()=>({}),pause(){},close:async()=>{},audioElement:()=>null}}};await import(dataUrl+'#'+(++n));await tick();const api=window.__membershipTest;api.setConfig({testMode:false,maxPeers:4,signalPath:'/signal'});const info={roomId:'r'.repeat(22),sourceKey:profile==='chat'?'A'.repeat(43):'source',token:'token',...(profile?{profile:profile==='chat'?'semk2-room/1':'independent-audio-v2'}:{})};const join=api.connectRoom(info,'viewer');void join.catch(()=>{});const socket=Socket.instances.at(-1);return {api,verify,signalGate,engines,signals,accepted,join,socket,info,close:async()=>{verify.resolve();signalGate.resolve();for(const e of engines)e.connection.resolve();await api.leave();await join.catch(()=>{})}};}
const peer=id=>({id,role:'host',forwarding:true}),A='bbbbbbbbbbbbbbbb',B='cccccccccccccccc';
const welcome=(f,peers,head=true)=>({type:'welcome',...f.info,role:'viewer',selfId:'aaaaaaaaaaaaaaaa',iceServers:[],peers,head:head?{sequence:1,epochId:'e',objects:[]}:undefined});
for(const v2 of [false,true]){
 test(`${v2?'v2':'v1'} joins and queued signals survive a held welcome head`,async()=>{const f=await setup(v2);try{f.socket.emit(welcome(f,[peer(A)]));await tick();f.socket.emit({type:'signal',from:B,data:{candidate:'queued'}});f.socket.emit({type:'peer-joined',peer:peer(B)});await tick();f.verify.resolve();await f.join;assert.deepEqual(f.api.suppliers(),[A,B]);assert.deepEqual(f.signals,[[B,{candidate:'queued'}]]);}finally{await f.close()}});
 test(`${v2?'v2':'v1'} departure during welcome is not resurrected`,async()=>{const f=await setup(v2);try{f.socket.emit(welcome(f,[peer(A)]));await tick();f.socket.emit({type:'peer-left',id:A});f.verify.resolve();await f.join;assert.deepEqual(f.api.suppliers(),[]);assert.equal(f.engines[0].connects.filter(x=>x===A).length,0);}finally{await f.close()}});
 test(`${v2?'v2':'v1'} held connect cannot drain departed peer signals`,async()=>{const f=await setup(v2,true);try{f.socket.emit(welcome(f,[]));await tick();f.socket.emit({type:'signal',from:B,data:{candidate:'queued'}});f.socket.emit({type:'peer-joined',peer:peer(B)});await tick();f.socket.emit({type:'peer-left',id:B});f.engines[0].connection.resolve();await tick();f.verify.resolve();await f.join;assert.deepEqual(f.signals,[]);assert.deepEqual(f.api.suppliers(),[]);}finally{await f.close()}});
 test(`${v2?'v2':'v1'} old held welcome cannot mutate a replacement session`,async()=>{const f=await setup(v2);try{f.socket.emit(welcome(f,[peer(A)]));await tick();await f.api.leave();const newer=f.api.connectRoom(f.info,'viewer');void newer.catch(()=>{});const socket=Socket.instances.at(-1);socket.emit(welcome(f,[peer(B)],false));await newer;f.verify.resolve();await tick();assert.deepEqual(f.api.suppliers(),[B]);}finally{await f.close()}});
}
process.on('exit',()=>{globalThis.setInterval=oldInterval});

for(const v2 of [false,true]){
 test(`${v2?'v2':'v1'} consistent pre-welcome membership, signals and signed heads are staged`,async()=>{const f=await setup(v2);try{f.socket.emit({type:'peer-joined',peer:peer(A)});f.socket.emit({type:'peer-left',id:B});f.socket.emit({type:'signal',from:A,data:{candidate:'staged'}});f.socket.emit({type:'head',head:{sequence:2,epochId:'e',objects:[]}});f.socket.emit(welcome(f,[peer(A)]));await tick();f.socket.emit({type:'head',head:{sequence:3,epochId:'e',objects:[]}});f.verify.resolve();await f.join;assert.deepEqual(f.accepted,[1,2,3]);assert.deepEqual(f.api.suppliers(),[A]);assert.deepEqual(f.signals,[[A,{candidate:'staged'}]]);assert.equal(f.engines[0].connects.filter(x=>x===A).length,1);}finally{await f.close()}});
 for(const kind of ['join','left'])test(`${v2?'v2':'v1'} contradictory pre-welcome ${kind} fails closed`,async()=>{const f=await setup(v2);try{f.socket.emit(kind==='join'?{type:'peer-joined',peer:peer(B),revision:1}:{type:'peer-left',id:A,revision:1});f.socket.emit(welcome(f,kind==='join'?[peer(A)]:[peer(A)],false));await assert.rejects(f.join,/membership changed.*Rejoin/i);assert.deepEqual(f.api.suppliers(),[]);}finally{await f.close()}});
 test(`${v2?'v2':'v1'} duplicate welcome cannot replace the engine`,async()=>{const f=await setup(v2);try{f.socket.emit(welcome(f,[peer(A)]));await tick();f.socket.emit(welcome(f,[peer(B)],false));await assert.rejects(f.join,/Duplicate room welcome/);assert.equal(f.engines.length,1);f.verify.resolve();await tick();assert.deepEqual(f.api.suppliers(),[]);}finally{await f.close()}});
 test(`${v2?'v2':'v1'} cancellation before welcome rejects join and creates no engine`,async()=>{const f=await setup(v2);try{f.socket.emit({type:'peer-left',id:A});await f.api.leave();await assert.rejects(f.join);f.socket.emit(welcome(f,[peer(A)],false));await tick();assert.equal(f.engines.length,0);assert.deepEqual(f.api.suppliers(),[]);}finally{await f.close()}});
}
test('pre-welcome control staging rejects the 65th message',async()=>{const f=await setup(false);try{for(let i=0;i<65;i++)f.socket.emit({type:'peer-left',id:A});await assert.rejects(f.join,/control limit/);assert.equal(f.engines.length,0);}finally{await f.close()}});
test('pre-welcome control staging rejects excess total bytes',async()=>{const f=await setup(false);try{const data='x'.repeat(29000);for(let i=0;i<38;i++)f.socket.emit({type:'head',head:{sequence:i,data}});await assert.rejects(f.join,/control limit/);assert.equal(f.engines.length,0);}finally{await f.close()}});
test('unknown pre-welcome control fails closed',async()=>{const f=await setup(false);try{f.socket.emit({type:'unknown'});await assert.rejects(f.join,/Unexpected room startup/);assert.equal(f.engines.length,0);}finally{await f.close()}});

for(const v2 of [false,true])test(`${v2?'v2':'v1'} stale connect cannot drain a later membership signal`,async()=>{const f=await setup(v2,true);try{f.socket.emit(welcome(f,[],false));await f.join;f.socket.emit({type:'peer-joined',peer:peer(B)});await tick();f.socket.emit({type:'peer-left',id:B});f.socket.emit({type:'signal',from:B,data:{candidate:'later'}});f.engines[0].connection.resolve();await tick();assert.deepEqual(f.signals,[]);f.socket.emit({type:'peer-joined',peer:peer(B)});await tick();assert.deepEqual(f.signals,[[B,{candidate:'later'}]]);f.verify.resolve();await f.join;}finally{await f.close()}});
for(const v2 of [false,true])test(`${v2?'v2':'v1'} invalid staged head fails the join through its verifier`,async()=>{const f=await setup(v2);try{f.socket.emit({type:'head',head:{sequence:2,epochId:'e',objects:[]}});f.socket.emit(welcome(f,[peer(A)],false));await tick();f.verify.reject(Error('invalid signature'));await assert.rejects(f.join,/invalid signature/);assert.deepEqual(f.api.suppliers(),[]);}finally{await f.close()}});
test('head arrivals while welcome verification is held are bounded',async()=>{const f=await setup(false);try{f.socket.emit(welcome(f,[peer(A)]));await tick();for(let i=0;i<65;i++)f.socket.emit({type:'head',head:{sequence:i+2,epochId:'e',objects:[]}});await assert.rejects(f.join,/control limit/);f.verify.resolve();await tick();assert.deepEqual(f.api.suppliers(),[]);}finally{await f.close()}});
test('a single oversized pre-welcome message fails the join',async()=>{const f=await setup(false);try{f.socket.emit({type:'head',head:{sequence:1,data:'x'.repeat(31*1024)}});await assert.rejects(f.join,/control limit/);assert.equal(f.engines.length,0);}finally{await f.close()}});
for(const v2 of [false,true])test(`${v2?'v2':'v1'} unknown staged signal waits for later membership`,async()=>{const f=await setup(v2);try{f.socket.emit({type:'signal',from:B,data:{candidate:'before-welcome'}});f.socket.emit(welcome(f,[],false));await f.join;assert.deepEqual(f.signals,[]);f.socket.emit({type:'peer-joined',peer:peer(B)});await tick();assert.deepEqual(f.signals,[[B,{candidate:'before-welcome'}]]);}finally{await f.close()}});

for(const v2 of [false,true])test(`${v2?'v2':'v1'} a departed member’s delayed signal failure cannot report on its replacement`,async()=>{const f=await setup(v2,false,true);try{f.socket.emit(welcome(f,[peer(A)],false));await f.join;f.socket.emit({type:'signal',from:A,data:{candidate:'held'}});await tick();f.socket.emit({type:'peer-left',id:A});f.socket.emit({type:'peer-joined',peer:peer(A)});f.signalGate.reject(Error('old signal failed'));await tick();assert.deepEqual(f.api.suppliers(),[A]);assert.deepEqual(f.api.snapshot().errors,[]);}finally{await f.close()}});
for(const v2 of [false,true])test(`${v2?'v2':'v1'} socket close during held welcome cannot finish a join`,async()=>{const f=await setup(v2);try{f.socket.emit(welcome(f,[peer(A)]));await tick();f.socket.onclose();f.verify.resolve();await assert.rejects(f.join,/room connection closed/);await tick();assert.deepEqual(f.api.suppliers(),[]);}finally{await f.close()}});

for(const v2 of [false,true])test(`${v2?'v2':'v1'} invalid welcome with concurrent joins and signals creates no links or fetches`,async()=>{const f=await setup(v2);try{f.socket.emit(welcome(f,[peer(A)]));await tick();f.socket.emit({type:'peer-joined',peer:peer(B)});f.socket.emit({type:'signal',from:A,data:{candidate:'a'}});f.socket.emit({type:'signal',from:B,data:{candidate:'b'}});await tick();assert.equal(f.engines[0].connects.length,0);assert.equal(f.engines[0].fetches,0);assert.deepEqual(f.signals,[]);f.verify.reject(Error('invalid signed head'));await assert.rejects(f.join,/invalid signed head/);assert.equal(f.engines[0].connects.length,0);assert.equal(f.engines[0].fetches,0);assert.deepEqual(f.signals,[]);}finally{await f.close()}});
for(const v2 of [false,true])test(`${v2?'v2':'v1'} verified welcome followed by invalid staged head cannot activate peer work`,async()=>{const f=await setup(v2,false,false,true);try{f.socket.emit({type:'head',head:{sequence:2,epochId:'e',objects:[]}});const w=welcome(f,[peer(A)]);w.head.objects=[{kind:'init',mime:'video/mp4'},{kind:'media',sequence:1}];f.socket.emit(w);await tick();f.socket.emit({type:'peer-joined',peer:peer(B)});f.socket.emit({type:'signal',from:A,data:{candidate:'held'}});await tick();assert.equal(f.engines[0].connects.length,0);assert.equal(f.engines[0].fetches,0);assert.deepEqual(f.signals,[]);f.verify.reject(Error('invalid later head'));await assert.rejects(f.join,/invalid later head/);assert.equal(f.engines[0].connects.length,0);assert.equal(f.engines[0].fetches,0);assert.deepEqual(f.signals,[]);}finally{await f.close()}});
test('unsupported v1 welcome cannot activate peer work',async()=>{const f=await setup(false);try{globalThis.__fixture.unsupported=true;const w=welcome(f,[peer(A)]);w.head.objects=[{kind:'init',mime:'video/unsupported'}];f.socket.emit(w);await tick();f.socket.emit({type:'peer-joined',peer:peer(B)});f.socket.emit({type:'signal',from:A,data:{candidate:'held'}});f.verify.resolve();await assert.rejects(f.join,/unsupported codec/);assert.equal(f.engines[0].connects.length,0);assert.equal(f.engines[0].fetches,0);assert.deepEqual(f.signals,[]);}finally{await f.close()}});
test('unsupported v2 welcome cannot activate peer work',async()=>{const f=await setup(true);try{f.socket.emit(welcome(f,[peer(A)]));await tick();f.socket.emit({type:'peer-joined',peer:peer(B)});f.socket.emit({type:'signal',from:A,data:{candidate:'held'}});f.verify.reject(Error('unsupported sound'));await assert.rejects(f.join,/unsupported sound/);assert.equal(f.engines[0].connects.length,0);assert.equal(f.engines[0].fetches,0);assert.deepEqual(f.signals,[]);}finally{await f.close()}});

test('untyped gateway error before welcome promptly rejects and cleans up',async()=>{
 const f=await setup(false);
 try{
  f.socket.emit({message:'Internal server error',requestId:'private',connectionId:'private'});
  await assert.rejects(f.join,/The room service could not deliver a connection update/);
  assert.equal(f.socket.readyState,3);
  assert.equal(f.engines.length,0);
  assert.deepEqual(f.api.suppliers(),[]);
 }finally{await f.close()}
});
test('untyped gateway error after join remains visible without closing media',async()=>{
 const f=await setup(false);
 try{
  f.socket.emit(welcome(f,[peer(A)],false));await f.join;
  f.socket.emit({message:'Internal server error',requestId:'private',connectionId:'private'});await tick();
  assert.deepEqual(f.api.snapshot().errors,['The room service could not deliver a connection update. Use Rejoin live to retry.']);
  assert.equal(f.engines[0].closed,false);
  assert.deepEqual(f.api.suppliers(),[A]);
 }finally{await f.close()}
});

// The app handler is real; native peer connections and the v2 viewer are controlled.
test('v1 and v2 create a passive host link before a delayed offer',async()=>{
 const {outputFiles}=await build({stdin:{contents:"export {createPeerEngine} from './src/peer-engine';export {createPeerEngineV2} from './src/peer-engine-v2';",resolveDir:process.cwd(),sourcefile:'passive-peer.ts',loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false});
 const Module=(await import('node:module')).default,mod=new Module(process.cwd()+'/passive-peer-bundle.cjs');mod.filename=process.cwd()+'/passive-peer-bundle.cjs';mod.paths=Module._nodeModulePaths(process.cwd());mod._compile(outputFiles[0].text,mod.filename);const real=mod.exports;
 const previousPC=globalThis.RTCPeerConnection, previousCrypto=globalThis.crypto;
 if(!globalThis.crypto)globalThis.crypto=(await import('node:crypto')).webcrypto;
 const pcs=[];class FakePC{constructor(){this.signalingState='stable';this.closed=false;pcs.push(this)}close(){this.closed=true}createDataChannel(){throw Error('passive peer must not offer')}}
 globalThis.RTCPeerConnection=FakePC;
 try{for(const v2 of [false,true]){
  const f=await setup(v2);let fetchResult='not-started',transport,task;
  try{
   globalThis.__fixture.createEngine=options=>{transport=(v2?real.createPeerEngineV2:real.createPeerEngine)(options);transport.connection={resolve(){}};f.engines.push(transport);return transport};
   const writer=(v2?real.createPeerEngineV2:real.createPeerEngine)({selfId:'aaaaaaaaaaaaaaaa',roomId:'r'.repeat(22),iceServers:[],sendSignal(){},onState(){}});
   const init=await writer.put({kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'video/mp4',codecConfigId:'x',bytes:new Uint8Array([1]),...(v2?{startTicks:0,durationTicks:0}:{})});
   if(v2)globalThis.__fixture.createViewer=options=>({acceptHead:async()=>{},pump(){if(task)return;task=(async()=>{for(let i=0;i<3;i++){try{await options.engine.fetch(init,options.suppliers(),options.signal);fetchResult='resolved';return}catch(e){if(options.signal.aborted)return;fetchResult=e.message;if(i<2)await new Promise(r=>setTimeout(r,500))}}})()},stats:()=>({}),pause(){},close:async()=>{},audioElement:()=>null});
   const w=welcome(f,[peer('aaaaaaaaaaaaaaaa')]);w.selfId='zzzzzzzzzzzzzzzz';w.head={sequence:1,epochId:'e',expiresAtMs:Date.now()+60000,objects:[init,{...init,kind:'media',sequence:1,durationMs:1}]};
   f.socket.emit(w);f.verify.resolve();await f.join;
   if(!v2){task=f.api.processMedia().then(()=>{fetchResult='resolved'},e=>{fetchResult=e.message});}
   await new Promise(r=>setTimeout(r,1750));
   assert.equal(fetchResult,'not-started','fetch should wait for delayed offer, not exhaust suppliers');
   const lanes=v2?2:1;assert.equal(pcs.length,lanes);assert.equal(pcs.every(pc=>!pc.closed),true);
   f.socket.emit({type:'peer-left',id:'aaaaaaaaaaaaaaaa'});
   f.socket.emit({type:'peer-joined',peer:peer('aaaaaaaaaaaaaaaa')});await tick();
   assert.equal(pcs.length,lanes*2);assert.equal(pcs.slice(0,lanes).every(pc=>pc.closed),true);assert.equal(pcs.slice(lanes).every(pc=>!pc.closed),true);
   await f.api.leave();await task;writer.close();pcs.length=0;
  }finally{await f.close()}
 }}finally{globalThis.RTCPeerConnection=previousPC;if(previousCrypto===undefined)delete globalThis.crypto}
});

for(const v2 of [false,true])test(`${v2?'v2':'v1'} delayed older membership cannot resurrect departed peer`,async()=>{
 const f=await setup(v2);try{const w=welcome(f,[],false);w.revision=2;f.socket.emit(w);await f.join;
 f.socket.emit({type:'peer-left',id:A,revision:5});f.socket.emit({type:'peer-joined',peer:peer(A),revision:4});await tick();assert.deepEqual(f.api.suppliers(),[]);
 f.socket.emit({type:'peer-joined',peer:peer(B),revision:3});await tick();assert.deepEqual(f.api.suppliers(),[B]);
 }finally{await f.close()}
});


test('network recovery preserves a pause made during debounce and forwarding choice',async()=>{
 const f=await setup(false);try{f.socket.emit(welcome(f,[peer(A)],false));await f.join;f.api.prepareRecovery();document.getElementById('forwarding').checked=false;f.api.scheduleRecovery();document.getElementById('pause').onclick();
 await new Promise(r=>setTimeout(r,2100));const socket=Socket.instances.at(-1);assert.notEqual(socket,f.socket);socket.onopen();assert.equal(socket.sent[0].forwarding,false);assert.equal(socket.sent[0].viewerSessionKey,'K'.repeat(43));
 socket.emit({type:'welcome',roomId:'r'.repeat(22),sourceKey:'A'.repeat(43),role:'viewer',selfId:'aaaaaaaaaaaaaaaa',iceServers:[],peers:[],head:null});await tick();assert.equal(f.api.getIntent(),false);
 }finally{f.api.cancelRecovery();await f.close()}
});

test('manual leave cancels pending recovery before a replacement socket is made',async()=>{
 const f=await setup(false);try{f.socket.emit(welcome(f,[peer(A)],false));await f.join;f.api.prepareRecovery();const before=Socket.instances.length;f.api.scheduleRecovery();f.api.cancelRecovery();await f.api.leave();await new Promise(r=>setTimeout(r,2100));assert.equal(Socket.instances.length,before);
 }finally{await f.close()}
});

test('membership revision overflow stops peer work and ignores later deltas',async()=>{
 const f=await setup(false);try{const w=welcome(f,[peer(A)],false);w.revision=1;f.socket.emit(w);await f.join;
 for(let i=0;i<257;i++)f.socket.emit({type:'peer-left',id:i.toString().padStart(16,'0'),revision:i+2});await tick();assert.equal(f.engines[0].closed,true);assert.deepEqual(f.api.suppliers(),[]);
 f.socket.emit({type:'peer-joined',peer:peer(B),revision:300});await tick();assert.deepEqual(f.api.suppliers(),[]);
 }finally{await f.close()}
});

test('quality-only network changes leave a healthy supplier connected',async()=>{
 const original=Object.getOwnPropertyDescriptor(globalThis,'navigator'),connection=new EventTarget();connection.type='wifi';Object.defineProperty(globalThis,'navigator',{configurable:true,value:{connection}});
 const f=await setup(false);try{f.socket.emit(welcome(f,[peer(A)],false));await f.join;f.api.prepareRecovery();f.engines[0].options.onState(A,'connected');const before=Socket.instances.length;connection.dispatchEvent(new Event('change'));connection.dispatchEvent(new Event('change'));await new Promise(r=>setTimeout(r,2100));assert.equal(Socket.instances.length,before);
 }finally{f.api.cancelRecovery();await f.close();if(original)Object.defineProperty(globalThis,'navigator',original);else delete globalThis.navigator}
});

test('Leave cancels an in-flight recovery and late welcome cannot restore it',async()=>{
 const f=await setup(false);try{f.socket.emit(welcome(f,[peer(A)],false));await f.join;f.api.prepareRecovery();f.api.scheduleRecovery();await new Promise(r=>setTimeout(r,2100));const replacement=Socket.instances.at(-1);assert.notEqual(replacement,f.socket);document.getElementById('leave').onclick();replacement.emit({type:'welcome',roomId:'r'.repeat(22),sourceKey:'A'.repeat(43),role:'viewer',selfId:'aaaaaaaaaaaaaaaa',iceServers:[],peers:[],head:null});await tick();assert.equal(f.api.snapshot().joined,false);assert.deepEqual(f.api.suppliers(),[]);
 }finally{f.api.cancelRecovery();await f.close()}
});

test('failed recovery retries with the same viewer capability and play intent',async()=>{
 const f=await setup(false);try{f.socket.emit(welcome(f,[peer(A)],false));await f.join;f.api.prepareRecovery();document.getElementById('play').onclick();f.api.scheduleRecovery();await new Promise(r=>setTimeout(r,2100));const first=Socket.instances.at(-1);first.onopen();first.onclose();await new Promise(r=>setTimeout(r,4100));const second=Socket.instances.at(-1);assert.notEqual(second,first);second.onopen();assert.equal(second.sent[0].viewerSessionKey,first.sent[0].viewerSessionKey);second.emit({type:'welcome',roomId:'r'.repeat(22),sourceKey:'A'.repeat(43),role:'viewer',selfId:'aaaaaaaaaaaaaaaa',iceServers:[],peers:[],head:null});await tick();assert.equal(f.api.getIntent(),true);
 }finally{f.api.cancelRecovery();await f.close()}
});

test('recovery with no supplier retries after its bounded path deadline',async(t)=>{
 const f=await setup(false);try{
  f.socket.emit(welcome(f,[peer(A)],false));await f.join;f.api.prepareRecovery();
  t.mock.timers.enable({apis:['setTimeout']});
  const settle=()=>new Promise(resolve=>setImmediate(resolve));
  f.api.scheduleRecovery();t.mock.timers.tick(2000);
  await settle();
  const first=Socket.instances.at(-1);assert.notEqual(first,f.socket);first.onopen();
  first.emit({...welcome(f,[],false),head:null});
  await settle();
  t.mock.timers.tick(14999);assert.equal(Socket.instances.at(-1),first);
  t.mock.timers.tick(1);
  t.mock.timers.tick(3999);assert.equal(Socket.instances.at(-1),first);
  t.mock.timers.tick(1);await settle();assert.notEqual(Socket.instances.at(-1),first);
 }finally{f.api.cancelRecovery();await f.close()}
});

test('reported interface change reconnects even if the old peer still appears connected',async()=>{
 const original=Object.getOwnPropertyDescriptor(globalThis,'navigator'),connection=new EventTarget();connection.type='wifi';Object.defineProperty(globalThis,'navigator',{configurable:true,value:{connection}});
 const f=await setup(false);try{f.socket.emit(welcome(f,[peer(A)],false));await f.join;f.api.prepareRecovery();f.engines[0].options.onState(A,'connected');const before=Socket.instances.length;connection.type='cellular';connection.dispatchEvent(new Event('change'));await new Promise(r=>setTimeout(r,2100));assert.equal(Socket.instances.length,before+1);
 }finally{f.api.cancelRecovery();await f.close();if(original)Object.defineProperty(globalThis,'navigator',original);else delete globalThis.navigator}
});

test('actual app renders text safely, preserves draft on unavailable send and clears on leave',async()=>{
 const f=await setup(false);try{
  f.api.setConfig({testMode:false,maxPeers:4,signalPath:'/signal',roomChatVersion:1});f.socket.emit(welcome(f,[{...peer(A),roomChatVersion:1}],false));await f.join;
  document.getElementById('chat-name').value='Kit9';
  const engine=f.engines[0],input=document.getElementById('chat-text');input.value='<img src=x onerror=alert(1)>';elements.get('chat-send').onclick();assert.equal(input.value,'<img src=x onerror=alert(1)>');
  engine.options.onChatState(A,true);elements.get('chat-send').onclick();assert.equal(input.value,'');const row=elements.get('room-timeline').children[0];assert.equal(row.children[1].children[1].textContent,'<img src=x onerror=alert(1)>');assert.equal(engine.sentChat.length,1);
  const received=JSON.stringify({type:'text',id:crypto.randomUUID(),name:'<b>',text:'<script>'});engine.options.onChatMessage(A,received);
  const timeline=elements.get('room-timeline'),receivedRow=timeline.children[1];assert.equal(timeline.children[0],row,'a page fills from the top: new messages go under the existing own row (ADR-110)');
  assert.equal(receivedRow.children[1].children[0].textContent,'<b>: ');assert.equal(receivedRow.children[1].children[1].textContent,'<script>');const receivedDetails=receivedRow.children.find(n=>n.children[0]?.textContent==='Delivery'),ownDetails=row.children.find(n=>n.children[0]?.textContent==='Delivery');assert.equal(receivedDetails.hidden,true);assert.match(ownDetails.children[2].textContent,/Accepted by 0 of 1 devices; not read receipts/);assert.match(ownDetails.children[1].textContent,/1 not yet confirmed or unknown/);
  f.socket.emit({type:'peer-joined',peer:{id:B,role:'viewer',forwarding:false,roomChatVersion:1}});await tick();engine.options.onChatState(B,true);engine.options.onChatMessage(B,JSON.stringify({type:'text',id:crypto.randomUUID(),name:'Host',text:'hello'}));assert.equal(timeline.children[2].children[1].children[0].textContent,'Host: ');assert.equal(timeline.children[2].children[1].children[1].textContent,'hello');assert.equal(timeline.children[1],receivedRow);assert.equal(timeline.children[0],row);
  await f.api.leave();assert.equal(elements.get('room-timeline').children.length,0);engine.options.onChatMessage(A,received);assert.equal(elements.get('room-timeline').children.length,0);
 }finally{await f.close()}
});
for(const v2 of [false,true])test(`${v2?'v2':'v1'} capability contradictions during staged welcome reject join`,async()=>{
 const f=await setup(v2);try{f.socket.emit({type:'peer-joined',peer:{...peer(A),roomChatVersion:1},revision:1});f.socket.emit(welcome(f,[peer(A)],false));await assert.rejects(f.join,/membership changed/i)}finally{await f.close()}
});

test('same invitation rejoins with feed and draft, different invitation clears them',async()=>{
 const f=await setup(false);try{
  f.api.setConfig({testMode:false,maxPeers:4,signalPath:'/signal',roomChatVersion:1});f.socket.emit(welcome(f,[{...peer(A),roomChatVersion:1}],false));await f.join;
  document.getElementById('chat-name').value='Kit9';
  f.engines[0].options.onChatState(A,true);document.getElementById('chat-text').value='retained message';elements.get('chat-send').onclick();document.getElementById('chat-text').value='draft';
  const key='A'.repeat(43),join='J'.repeat(43),invite=`http://localhost/#room=rrrrrrrrrrrrrrrrrrrrrr&join=${join}&source=${key}`;f.api.setIdentity('r'.repeat(22),key,invite);
  const rejoin=f.api.joinInvitation(invite);await tick();const sock=Socket.instances.at(-1);sock.emit({type:'welcome',roomId:'r'.repeat(22),sourceKey:key,role:'viewer',selfId:'aaaaaaaaaaaaaaaa',iceServers:[],peers:[],head:null});await rejoin;
  assert.equal(elements.get('room-timeline').children.length,1);assert.equal(document.getElementById('chat-text').value,'draft');
  const other=`http://localhost/#room=oooooooooooooooooooooo&join=${join}&source=${key}`,replacement=f.api.joinInvitation(other);await tick();const next=Socket.instances.at(-1);next.emit({type:'welcome',roomId:'o'.repeat(22),sourceKey:key,role:'viewer',selfId:'aaaaaaaaaaaaaaaa',iceServers:[],peers:[],head:null});await replacement;
  assert.equal(elements.get('room-timeline').children.length,0);assert.equal(document.getElementById('chat-text').value,'');
 }finally{await f.close()}
});

test('a different room keeps the active seat and draft until a single successful admission', async () => {
 const f = await setup('chat');
 try {
  const profile = 'semk2-room/1', roomB = 'o'.repeat(22), sourceKey = 'B'.repeat(43);
  f.api.setConfig({ testMode: false, maxPeers: 8, signalPath: '/signal', roomChatVersion: 1, chatRoomProfile: profile });
  f.socket.emit({ ...welcome(f, [{ ...peer(A), roomChatVersion: 1 }], false), head: null });
  await f.join;
  const oldPlayer = document.getElementById('player'), draft = document.getElementById('chat-text');
  oldPlayer.paused = false;
  oldPlayer.currentTime = 17.25;
  draft.value = 'Unsent in room A';
  const link = 'http://localhost/#' + new URLSearchParams({ room: roomB, join: 'J'.repeat(43), source: sourceKey, mode: profile });
  const candidateWelcome = { type: 'welcome', roomId: roomB, sourceKey, profile, role: 'viewer',
   selfId: 'eeeeeeeeeeeeeeee', head: null, peers: [{ ...peer(B), roomChatVersion: 1 }], iceServers: [] };
  const constructCandidate = async () => {
   const result = f.api.joinInvitation(link);
   void result.catch(() => {});
   await tick();
   const candidate = Socket.instances.at(-1);
   assert.notEqual(candidate, f.socket);
   assert.equal(candidate.sent.filter(x => x.type === 'auth').length, 1);
   assert.equal(f.socket.readyState, Socket.OPEN);
   assert.equal(f.engines.length, 1);
   return { result, candidate };
  };
  for (const rejectCandidate of [
   socket => socket.emit({ type: 'error', code: 'room-full', message: 'This room is full.' }),
   socket => socket.emit({ ...candidateWelcome, peers: [] }),
   socket => socket.dispatchEvent(new Event('error')),
   () => assert.equal(f.api.cancelPendingRoomEntry(), true),
  ]) {
   const { result, candidate } = await constructCandidate();
   await assert.rejects(f.api.joinInvitation(link), { name: 'AbortError' });
   rejectCandidate(candidate);
   await assert.rejects(result);
   candidate.emit(candidateWelcome);
   assert.equal(candidate.readyState, 3);
   assert.equal(f.socket.readyState, Socket.OPEN);
   assert.equal(f.engines[0].closed, false);
   assert.equal(draft.value, 'Unsent in room A');
   assert.equal(oldPlayer.paused, false);
   assert.equal(oldPlayer.currentTime, 17.25);
  }

  const { result, candidate } = await constructCandidate();
  f.api.setClipRestore(async () => {
   assert.equal(f.socket.readyState, 3, 'room A must have released its seat');
   assert.equal(f.engines[0].closed, true, 'room A must have retired its peer engine');
   assert.equal(oldPlayer.paused, true, 'room A sound must stop before B restores media');
   assert.equal(draft.value, '');
  });
  candidate.emit(candidateWelcome);
  await result;
  assert.equal(f.api.getRole(), 'viewer');
  assert.equal(f.engines.length, 2);
  assert.deepEqual(f.api.suppliers(), [B]);
  f.socket.emit({ type: 'peer-joined', peer: peer(A) });
  await tick();
  assert.deepEqual(f.api.suppliers(), [B]);
 } finally { await f.close(); }
});

test('a capacity race during socket upgrade keeps the current room and reports full', async () => {
 const f = await setup('chat'), oldFetch = globalThis.fetch;
 try {
  f.socket.emit({ ...welcome(f, [peer(A)], false), head: null });
  await f.join;
  const profile = 'semk2-room/1';
  f.api.setConfig({ testMode: false, maxPeers: 8, signalPath: '/signal', socketAuth: 'ticket',
   roomChatVersion: 1, chatRoomProfile: profile });
  const draft = document.getElementById('chat-text');
  draft.value = 'Keep me in A';
  let tickets = 0;
  globalThis.fetch = async () => {
   tickets++;
   return tickets === 1 ? { ok: true, json: async () => ({ ticket: 'T'.repeat(43) }) }
    : { ok: false, status: 403, json: async () => ({ code: 'room-full', error: 'This room is full.' }) };
  };
  Socket.connecting = true;
  const params = new URLSearchParams({ room: 'b'.repeat(22), source: 'B'.repeat(43), join: 'J'.repeat(43), mode: profile });
  const result = f.api.joinInvitation('http://localhost/#' + params);
  const rejected = assert.rejects(result, { code: 'room-full', status: 403 });
  await tick();
  Socket.instances.at(-1).dispatchEvent(new Event('error'));
  await rejected;
  assert.equal(tickets, 2);
  assert.equal(f.socket.readyState, Socket.OPEN);
  assert.equal(draft.value, 'Keep me in A');
 } finally {
  Socket.connecting = false;
  globalThis.fetch = oldFetch;
  await f.close();
 }
});

test('a disconnect after admission reports the interrupted switch and discards the candidate', async () => {
 const f = await setup('chat'), cleanup = defer();
 try {
  f.socket.emit({ ...welcome(f, [peer(A)], false), head: null });
  await f.join;
  const profile = 'semk2-room/1', roomB = 'o'.repeat(22), sourceKey = 'B'.repeat(43);
  f.api.setConfig({ testMode: false, maxPeers: 8, signalPath: '/signal', roomChatVersion: 1, chatRoomProfile: profile });
  f.api.setClipDelete(() => cleanup.promise);
  const link = 'http://localhost/#' + new URLSearchParams({ room: roomB, join: 'J'.repeat(43), source: sourceKey, mode: profile });
  const result = f.api.joinInvitation(link);
  const rejected = assert.rejects(result, error => error.constructor.name === 'CommittedRoomSwitchError');
  await tick();
  const candidate = Socket.instances.at(-1);
  candidate.emit({ type: 'welcome', roomId: roomB, sourceKey, profile, role: 'viewer',
   selfId: 'eeeeeeeeeeeeeeee', head: null, peers: [peer(B)], iceServers: [] });
  await tick();
  assert.equal(f.socket.readyState, 3);
  assert.equal(f.api.cancelPendingRoomEntry(), true, 'leave and cancel cannot start teardown a second time');
  candidate.readyState = 3;
  candidate.dispatchEvent(new Event('close'));
  cleanup.resolve();
  await rejected;
  assert.equal(f.api.getRole(), null);
  assert.equal(f.engines.length, 1, 'the disconnected candidate must never activate its peer engine');
  assert.equal(f.api.cancelPendingRoomEntry(), false);
 } finally {
  cleanup.resolve();
  await f.close();
 }
});

test('future advertised chat version leaves casting config valid without enabling chat',async()=>{const f=await setup(false);try{assert.equal(f.api.validConfig({testMode:false,maxPeers:4,signalPath:'/signal',roomChatVersion:2}),true);f.api.setConfig({testMode:false,maxPeers:4,signalPath:'/signal',roomChatVersion:2});f.socket.onopen();assert.equal(f.socket.sent.at(-1).roomChatVersion,undefined);f.socket.emit(welcome(f,[{...peer(A),roomChatVersion:1}],false));await f.join;assert.equal(f.engines[0].options.chatAllowed(A),false)}finally{await f.close()}});


test('chat welcome creates only normal peer work with no media serving',async()=>{const f=await setup('chat');try{f.api.setConfig({testMode:false,maxPeers:4,signalPath:'/signal',roomChatVersion:1,chatRoomProfile:'semk2-room/1'});const w=welcome(f,[{...peer(A),roomChatVersion:1}],false);w.head=null;f.socket.emit(w);await f.join;assert.equal(f.engines.length,1);assert.equal(f.engines[0].options.canServeHash('a'.repeat(40)),false);assert.equal(f.engines[0].fetches,0);assert.equal(f.api.snapshot().profile,'semk2-room/1');}finally{await f.close()}});
test('chat welcome and staged media heads fail before peer work',async()=>{for(const staged of [false,true]){const f=await setup('chat');try{const w=welcome(f,[],false);w.head=staged?null:{sequence:1};if(staged)f.socket.emit({type:'head',head:{sequence:1}});f.socket.emit(w);await assert.rejects(f.join,/Unexpected media/);assert.equal(f.engines.length,0)}finally{await f.close()}}});
test('chat late welcome cannot resurrect cancelled room',async()=>{const f=await setup('chat');try{await f.api.leave();const w=welcome(f,[],false);w.head=null;f.socket.emit(w);await assert.rejects(f.join);assert.equal(f.engines.length,0);assert.equal(f.api.snapshot().joined,false)}finally{await f.close()}});

async function ticketFixture(role='viewer',options={}){
 elements.clear();window=new EventTarget();window.top=window;window.self=window;const requests=[];let releaseTicket;const gate=new Promise(resolve=>{releaseTicket=resolve});
 globalThis.fetch=async(path,init)=>{if(path==='/api/config')return {ok:true,json:async()=>({testMode:false,maxPeers:4,signalPath:'/signal'})};if(path==='/api/directory')return {ok:true,json:async()=>({sourceKey:'A'.repeat(43),profile:'semk2-room/1'})};requests.push(JSON.parse(init.body));if(options.holdSecond&&requests.length===2)await gate;const denied=options.deny||(options.denySecond&&requests.length===2);return {ok:!denied,json:async()=>denied?{error:options.denialMessage||'denied'}:{ticket:String(requests.length).repeat(43)}}};
 globalThis.__fixture={engineCount:0,createEngine:()=>{globalThis.__fixture.engineCount++;return {connect:async()=>{},close(){},stats:()=>({})}},createViewer:()=>{throw Error('unexpected viewer')},selectMediaSource(){throw Error('unexpected media')},verifyHead(){throw Error('unexpected head')}};
 await import(dataUrl+'#'+(++n));await tick();const api=window.__membershipTest;api.setConfig({testMode:false,maxPeers:4,signalPath:'/signal',socketAuth:'ticket',viewerResume:true,roomChatVersion:1,chatRoomProfile:'semk2-room/1'});api.prepareRecovery();
 const info={roomId:'r'.repeat(22),sourceKey:'A'.repeat(43),token:'J'.repeat(43),profile:'semk2-room/1'};const start=Socket.instances.length;const join=options.directEntry?(api.openInvitation('http://localhost/#room='+info.roomId+'&share='+info.token),Promise.resolve()):api.connectRoom(info,role,false);void join.catch(()=>{});await tick();if(options.directEntry){const until=Date.now()+2000;while(Socket.instances.length===start&&Date.now()<until)await tick()}return {api,info,join,requests,releaseTicket,get sockets(){return Socket.instances.slice(start)},close:async()=>{releaseTicket();await api.leave();await join.catch(()=>{})}};
}
const failUpgrade=socket=>{socket.onerror?.();socket.onclose?.()};
const chatWelcome=(info,role='viewer')=>({type:'welcome',...info,role,selfId:'aaaaaaaaaaaaaaaa',iceServers:[],peers:[],head:null});
test('an owner undertaking confirmed during text restoration stays applied after welcome',async()=>{
 const f=await setup('chat'),restore=defer(),restoring=defer(),consent=defer(),originalFetch=globalThis.fetch;
 let joining;
 try{
  await f.api.leave();
  f.api.setConfig({testMode:false,signalPath:'/signal',roomChatVersion:1,chatRoomProfile:'semk2-room/1',roomUndertakings:1});
  f.api.setOwnerRestore(()=>{restoring.resolve();return restore.promise});
  globalThis.fetch=async(path,init)=>{
   if(!String(path).startsWith('/api/directory'))return originalFetch(path,init);
   const action=init?.body?JSON.parse(init.body).action:undefined;
   if(action==='undertakings')await consent.promise;
   return {ok:true,json:async()=>action==='undertakings'?{saved:true,unlocked:true}:
    action==='direct-status'?{enabled:true,unlocked:true}:{rooms:[]}};
  };
  const info={...f.info,restoreOwner:true,newListing:{listed:false,askFirst:false,cover:false,undertaking:true}};
  joining=f.api.connectRoom(info,'host',true);
  void joining.catch(error=>restoring.reject(error));
  Socket.instances.at(-1).emit({...chatWelcome(f.info,'host'),expiresAtMs:Date.now()+60000,roomAccess:{unlocked:false}});
  await restoring.promise;
  assert.equal(document.body.classList.contains('room-private'),true,'the welcome starts locked pending coordinator confirmation');
  consent.resolve();
  for(let remaining=30;remaining>0&&document.body.classList.contains('room-private');remaining--)await tick();
  assert.equal(document.body.classList.contains('room-private'),false,'the newer undertaking is applied while history is still loading');
  restore.resolve();
  await joining;
  assert.equal(document.body.classList.contains('room-private'),false,'finishing the original welcome does not put the owner back in private mode');
 }finally{
  consent.resolve();restore.resolve();
  await f.close();
  await joining?.catch(()=>{});
  globalThis.fetch=originalFetch;
 }
});

test('a stale membership refresh keeps confirmed room access, and another room starts private',async()=>{
 const f=await setup('chat');
 try{
  f.api.setConfig({testMode:false,signalPath:'/signal',roomChatVersion:1,chatRoomProfile:'semk2-room/1',roomUndertakings:1,membershipPages:1});
  f.socket.emit({...chatWelcome(f.info),roomAccess:{unlocked:true},expiresAtMs:Date.now()+60000});
  await f.join;
  assert.equal(document.body.classList.contains('room-private'),false);
  for(const roomAccess of [{unlocked:false},undefined]){
   f.socket.emit({type:'membership-refresh',revision:10,selfId:'aaaaaaaaaaaaaaaa',participants:1,peers:[],roomAccess});
   await tick();
   assert.equal(document.body.classList.contains('room-private'),false);
  }
  await f.api.leave();
  assert.equal(document.body.classList.contains('room-private'),true,'leaving clears the confirmed undertaking');
  const next={...f.info,roomId:'t'.repeat(22)},joining=f.api.connectRoom(next,'viewer',true);
  Socket.instances.at(-1).emit({...chatWelcome(next),roomAccess:{unlocked:false},expiresAtMs:Date.now()+60000});
  await joining;
  assert.equal(document.body.classList.contains('room-private'),true,'a different room still needs its own undertaking');
 }finally{await f.close()}
});

test('viewer ticket upgrade retries once with same invitation, profile, forwarding and key',async()=>{const f=await ticketFixture();try{f.api.feed.entries.push({id:'retained',own:false});const old=f.sockets[0],late={open:old.onopen,message:old.onmessage,error:old.onerror,close:old.onclose};failUpgrade(old);await tick();assert.equal(f.requests.length,2);assert.equal(f.api.feed.entries[0].id,'retained');assert.deepEqual(f.requests[0],f.requests[1]);assert.equal(f.requests[0].profile,'semk2-room/1');assert.equal(f.requests[0].forwarding,false);assert.equal(f.requests[0].viewerSessionKey,'K'.repeat(43));assert.equal(f.sockets.length,2);const next=f.sockets[1];assert.notEqual(old.protocols[1],next.protocols[1]);assert.equal(next.protocols[1],'2'.repeat(43));late.open?.();late.message?.({data:JSON.stringify(chatWelcome(f.info))});late.error?.();late.close?.();await tick();assert.equal(globalThis.__fixture.engineCount,0);assert.equal(next.sent.length,0);next.onopen();next.emit(chatWelcome(f.info));await f.join;assert.equal(f.api.snapshot().profile,'semk2-room/1')}finally{await f.close()}});
test('retry is bounded to one failed replacement and host never retries',async()=>{for(const role of ['viewer','host']){const f=await ticketFixture(role);try{failUpgrade(f.sockets[0]);await tick();if(role==='viewer'){assert.equal(f.sockets.length,2);failUpgrade(f.sockets[1])}await assert.rejects(f.join);assert.equal(f.requests.length,role==='viewer'?2:1);assert.equal(f.api.snapshot().joined,false)}finally{await f.close()}}});
test('leave while the fresh ticket is pending cannot open a replacement socket',async()=>{const f=await ticketFixture('viewer',{holdSecond:true});try{failUpgrade(f.sockets[0]);await tick();assert.equal(f.requests.length,2);await f.api.leave();f.releaseTicket();await assert.rejects(f.join);await tick();assert.equal(f.sockets.length,1)}finally{await f.close()}});
test('ticket denial and failures after open or malformed welcome never retry',async()=>{const denied=await ticketFixture('viewer',{deny:true});try{await assert.rejects(denied.join);assert.equal(denied.requests.length,1);assert.equal(denied.sockets.length,0)}finally{await denied.close()}for(const kind of ['socket','profile','head','auth']){const f=await ticketFixture();try{const socket=f.sockets[0];socket.onopen();if(kind==='socket')socket.onerror();else if(kind==='auth')socket.emit({type:'error',message:'Control request rejected'});else{const w=chatWelcome(f.info);if(kind==='profile')w.profile='independent-audio-v2';else w.head={};socket.emit(w)}await assert.rejects(f.join);assert.equal(f.requests.length,1,kind);assert.equal(f.sockets.length,1,kind)}finally{await f.close()}}});

test('fresh ticket denial stops without a third request',async()=>{const f=await ticketFixture('viewer',{denySecond:true});try{failUpgrade(f.sockets[0]);await assert.rejects(f.join,/denied/);assert.equal(f.requests.length,2);assert.equal(f.sockets.length,1)}finally{await f.close()}});

test('cancel during first handshake prevents retry and ignores late failures',async()=>{const f=await ticketFixture();try{const socket=f.sockets[0],late=socket.onerror;document.getElementById('cancel-action').onclick();await assert.rejects(f.join);late?.();await tick();assert.equal(f.requests.length,1);assert.equal(f.sockets.length,1);assert.equal(f.api.snapshot().joined,false)}finally{await f.close()}});

test('chat membership deltas survive a delayed clip restoration',async()=>{const f=await setup('chat'),gate=defer();try{f.api.setClipRestore(()=>gate.promise);const w=welcome(f,[{...peer(A),roomChatVersion:1}],false);w.head=null;w.revision=1;f.socket.emit(w);await tick();f.socket.emit({type:'peer-left',id:A,revision:2});f.socket.emit({type:'peer-joined',peer:{...peer(B),roomChatVersion:1},revision:3});f.socket.emit({type:'signal',from:B,data:{candidate:'queued'}});await tick();gate.resolve();await f.join;await tick();assert.deepEqual(f.engines[0].connects,[B]);assert.deepEqual(f.signals,[[B,{candidate:'queued'}]])}finally{gate.resolve();await f.close()}});

// Exercise the real app control render and leave, with only the viewer decision inputs controlled.
test('delivery hold note follows only the active viewer allowance decision and clears on leave',async()=>{
 const f=await setup('chat');try{f.api.setConfig({testMode:false,maxPeers:4,signalPath:'/signal',roomChatVersion:1,chatRoomProfile:'semk2-room/1'});const welcomeMessage=welcome(f,[{...peer(A),roomChatVersion:1}],false);welcomeMessage.head=null;f.socket.emit(welcomeMessage);await f.join;const base={enabled:true,mode:'highlights',suspended:false,held:false,userPaused:false,canResume:false,hasManualIntent:false,ownership:undefined,automaticWait:{clipId:'clip',reason:'delivery-budget'}};const note=elements.get('delivery-hold-note');f.api.testDeliveryHold(base,'viewer');assert.equal(note.hidden,false);for(const patch of [{automaticWait:{clipId:'clip',reason:'probe-timeout'}},{automaticWait:{clipId:'clip',reason:'peer-transfer-failed'}},{automaticWait:undefined},{userPaused:true},{held:true},{canResume:true},{hasManualIntent:true},{suspended:true},{enabled:false},{mode:'pictures'},{ownership:{origin:'manual',clipId:'clip',phase:'playing'}}]){f.api.testDeliveryHold({...base,...patch},'viewer');assert.equal(note.hidden,true,JSON.stringify(patch));}f.api.testDeliveryHold(base,'host');assert.equal(note.hidden,true);f.api.testDeliveryHold(base,'viewer');assert.equal(note.hidden,false);f.api.testDeliveryHold({...base,automaticWait:undefined},'viewer');assert.equal(note.hidden,true);f.api.testDeliveryHold(base,'viewer');assert.equal(note.hidden,false);f.api.restoreDeliveryViewer();await f.api.leave();assert.equal(note.hidden,true);
 }finally{await f.close()}
});

test('welcome controls follow invitation access and recover correctly after an action',async()=>{
 const originalLocation=globalThis.location,originalFetch=globalThis.fetch;
 try{
  for(const scenario of [
   {hash:'',testMode:false,publicCreation:false,canHost:false},
   {hash:'',testMode:false,publicCreation:true,canHost:true},
   {hash:'#room=rrrrrrrrrrrrrrrrrrrrrr&join=viewer&source=source',testMode:false,canHost:false},
   {hash:'#host=private',testMode:false,canHost:true},
   {hash:'',testMode:true,canHost:true},
  ]){
   elements.clear();globalThis.window=new EventTarget();window.top=window;window.self=window;
   globalThis.location=new URL('http://localhost/'+scenario.hash);
   globalThis.fetch=async()=>({ok:true,json:async()=>({testMode:scenario.testMode,...(scenario.publicCreation===undefined?{}:{publicCreation:scenario.publicCreation}),maxPeers:4,signalPath:'/signal'})});
   await import(dataUrl+'#'+(++n));await tick();
   const host=elements.get('host-start-controls'),start=elements.get('start-chat'),join=elements.get('join');
   assert.equal(host.classList.contains('hidden'),false);
   assert.equal(elements.get('private-host-guidance').classList.contains('hidden'),scenario.canHost);
   assert.equal(start.disabled,!scenario.canHost);assert.equal(join.disabled,false);
   if(scenario.hash.includes('join='))assert.equal(elements.get('invite-input').value,location.href);
   document.getElementById('invite-input').value='invalid invitation';join.onclick();await tick();
   assert.equal(host.classList.contains('hidden'),false);
   assert.equal(start.disabled,!scenario.canHost);assert.equal(join.disabled,false);
  }
 }finally{globalThis.location=originalLocation;globalThis.fetch=originalFetch}
});


test('welcome follows same-tab hash changes without interrupting pending actions or joined rooms',async()=>{
 const originalLocation=globalThis.location,originalFetch=globalThis.fetch;
 try{
  elements.clear();globalThis.window=new EventTarget();window.top=window;window.self=window;globalThis.location=new URL('http://localhost/');
  globalThis.fetch=async()=>({ok:true,json:async()=>({testMode:false,maxPeers:4,signalPath:'/signal'})});
  await import(dataUrl+'#'+(++n));await tick();const api=window.__membershipTest,host=elements.get('host-start-controls'),start=elements.get('start-chat'),input=document.getElementById('invite-input');
  const change=hash=>{location.hash=hash;window.dispatchEvent(new Event('hashchange'))};
  input.value='manual';change('#host=private');assert.equal(host.classList.contains('hidden'),false);assert.equal(start.disabled,false);assert.equal(input.value,'manual');
  change('#room=rrrrrrrrrrrrrrrrrrrrrr&join=viewer&source=source');assert.equal(host.classList.contains('hidden'),false);assert.equal(start.disabled,true);assert.equal(input.value,location.href);
  input.value='manual again';change('');assert.equal(input.value,'manual again');assert.equal(host.classList.contains('hidden'),false);
  const gate=defer(),action=api.ui(()=>gate.promise);change('#host=private');assert.equal(host.classList.contains('hidden'),false);assert.equal(start.disabled,true);gate.resolve();await action;assert.equal(host.classList.contains('hidden'),false);assert.equal(start.disabled,false);
  globalThis.__fixture={createEngine:()=>({connect:async()=>{},close(){},stats:()=>({})})};
  const info={roomId:'r'.repeat(22),sourceKey:'source',token:'token'},joined=api.connectRoom(info,'viewer');await tick();const socket=Socket.instances.at(-1);socket.emit({type:'welcome',...info,role:'viewer',selfId:'aaaaaaaaaaaaaaaa',iceServers:[],peers:[],head:null});await joined;
  input.value='keep while joined';change('#room=another&join=viewer&source=source');assert.equal(input.value,'keep while joined');assert.equal(api.snapshot().joined,true);await api.leave();assert.equal(input.value,location.href);assert.equal(host.classList.contains('hidden'),false);
 }finally{globalThis.location=originalLocation;globalThis.fetch=originalFetch}
});

test('welcome config rejects a non-boolean public creation setting',async()=>{
 await import(dataUrl+'#'+(++n));await tick();const valid=window.__membershipTest.validConfig,base={testMode:false,maxPeers:4,signalPath:'/signal'};
 assert.equal(valid({...base,publicCreation:true}),true);assert.equal(valid({...base,publicCreation:false}),true);for(const value of ['true',1,null,{}])assert.equal(valid({...base,publicCreation:value}),false);
 assert.equal(valid({testMode:false,signalPath:'/signal',membershipPages:1}),true);
 assert.equal(valid({testMode:false,signalPath:'/signal',membershipPages:2}),false);
});


test('malformed live chat membership invalidates peer work before roster mutation',async()=>{for(const delta of [{type:'peer-joined',peer:{...peer(B),roomChatVersion:1}},{type:'peer-left',id:A,revision:1.5},{type:'peer-joined',peer:peer('bad'),revision:2}]){const f=await setup('chat');try{const w=welcome(f,[{...peer(A),roomChatVersion:1}],false);w.head=null;w.revision=1;f.socket.emit(w);await f.join;f.socket.emit(delta,true);await tick();assert.equal(f.engines[0].closed,true);assert.deepEqual(f.api.suppliers(),[])}finally{await f.close()}}});

test('media fixture reflects a loaded src attribute and source descendants',()=>{const media=new Element(),source=new Element();media.src='blob:loaded';assert.equal(media.getAttribute('src'),'blob:loaded');source.tagName='SOURCE';media.append(source);assert.equal(media.querySelector('source'),source)});

test('public selectors suppress private automatic entry while private invitations retain it',async()=>{
 const originalLocation=globalThis.location,originalFetch=globalThis.fetch;
 try{
  const room='r'.repeat(22),fragment=`#room=${room}&join=${'J'.repeat(43)}&source=${'A'.repeat(43)}`;
  for(const search of [`?publicRoom=${room}`,`?publicRoom=${room}&publicRoom=${room}`,'?publicRoom=bad','']){
   elements.clear();globalThis.window=new EventTarget();window.top=window;window.self=window;globalThis.location=new URL(`http://localhost/${search}${fragment}`);const paths=[];
   globalThis.fetch=async url=>{const path=new URL(url,location.origin).pathname;paths.push(path);if(path==='/api/config')return {ok:true,json:async()=>({testMode:false,maxPeers:4,signalPath:'/signal'})};if(path==='/api/directory')return {ok:true,json:async()=>({rooms:[]})};return {ok:false,json:async()=>({error:'unavailable'})}};
   await import(dataUrl+'#'+(++n));await tick();await tick();
   if(search)assert.equal(paths.includes('/api/socket-ticket'),false);
   assert.equal(elements.get('invite-input')?.value===location.href,search==='');
   if(!search)assert.notEqual(elements.get('tune-in-title')?.textContent,undefined);
  }
 }finally{globalThis.location=originalLocation;globalThis.fetch=originalFetch}
});


test('a room is not made without a name, and its owner is told why (ADR-111)',async()=>{
 const originalLocation=globalThis.location,originalFetch=globalThis.fetch;
 try{
  elements.clear();globalThis.window=new EventTarget();window.top=window;window.self=window;globalThis.location=new URL('http://localhost/#host=credential');const creates=[];
  globalThis.fetch=async (url,init)=>{const path=new URL(url,location.origin).pathname;if(path==='/api/config')return {ok:true,json:async()=>({testMode:false,publicCreation:true,maxPeers:4,signalPath:'/signal',roomChatVersion:1,chatRoomProfile:'semk2-room/1'})};if(path==='/api/directory')return {ok:true,json:async()=>({rooms:[]})};if(path==='/api/rooms')creates.push(init);return {ok:false,json:async()=>({error:'unavailable'})}};
  await import(dataUrl+'#'+(++n));await tick();
  elements.get('start-chat').onclick();await tick();await tick();
  assert.equal(creates.length,0,'no room without a name');
  assert.match(document.getElementById('home-create-error').textContent,/Give your room a name/);
  document.getElementById('entry-room-name').value='Room · Nov 26, 14:37';elements.get('start-chat').onclick();await tick();await tick();
  assert.equal(creates.length,0,'not with a made-up date name either');
  document.getElementById('entry-room-name').value='Friday film night';elements.get('start-chat').onclick();await tick();await tick();
  assert.equal(creates.length,1);
 }finally{globalThis.location=originalLocation;globalThis.fetch=originalFetch}
});
test('public creation never sends a host fragment from a mixed public route',async()=>{
 const originalLocation=globalThis.location,originalFetch=globalThis.fetch;
 try{for(const search of ['?publicRoom='+('r'.repeat(22)),'?publicRoom=invalid','']){
  elements.clear();globalThis.window=new EventTarget();window.top=window;window.self=window;globalThis.location=new URL(`http://localhost/${search}#host=credential`);const creates=[];
  globalThis.fetch=async (url,init)=>{const path=new URL(url,location.origin).pathname;if(path==='/api/config')return {ok:true,json:async()=>({testMode:false,publicCreation:true,maxPeers:4,signalPath:'/signal',roomChatVersion:1,chatRoomProfile:'semk2-room/1'})};if(path==='/api/directory')return {ok:true,json:async()=>({rooms:[]})};if(path==='/api/rooms')creates.push(init);return {ok:false,json:async()=>({error:'unavailable'})}};
  await import(dataUrl+'#'+(++n));await tick();document.getElementById('entry-room-name').value='Spain v England';elements.get('start-chat').onclick();await tick();await tick();assert.equal(creates.length,1);assert.equal(creates[0].headers['X-Create-Key'],search?undefined:'credential',search||'private route');
 }}finally{globalThis.location=originalLocation;globalThis.fetch=originalFetch}
});


test('direct-entry upgrade race resets provisional role and displays full-room state',async()=>{
 const f=await ticketFixture('viewer',{directEntry:true,denySecond:true,denialMessage:'This room is full. Try again when someone leaves.'});try{
  assert.equal(f.sockets.length,1,JSON.stringify({status:elements.get('tune-in-status-text')?.textContent,warning:elements.get('warning')?.textContent,requests:f.requests.length}));failUpgrade(f.sockets[0]);
  for(let i=0;i<30&&!elements.get('tune-in-status-text')?.textContent.includes('This room is full.');i++)await tick();
  assert.equal(f.requests.length,2);assert.equal(f.sockets.length,1);
  assert.equal(f.sockets[0].readyState,3);assert.equal(f.api.getRole(),null);assert.equal(f.api.snapshot().joined,false);
  assert.equal(elements.get('tune-in-status-text').textContent,'This room is full. Try again when someone leaves.');
 }finally{await f.close()}
});

test('a direct post link shows Home for confirmed expiry, stop or host-away', async () => {
 const { location: oldLocation, fetch: oldFetch, history: oldHistory, sessionStorage: oldStorage } = globalThis;
 try {
  const unavailable = {
   expired: { status: 410, code: 'room-expired', notice: 'This room has ended.' },
   stopped: { status: 410, code: 'room-sharing-stopped', notice: 'The host has stopped sharing.' },
   away: { status: 503, code: 'room-host-away', notice: 'The host is away.' },
  };
  for (const kind of ['expired', 'stopped', 'away', 'temporary', 'network']) {
   elements.clear();
   globalThis.window = new EventTarget();
   window.top = window;
   window.self = window;
   const link = 'http://localhost/#' + new URLSearchParams({ room: 'r'.repeat(22), share: 'J'.repeat(43),
    post: 'clip:' + 'C'.repeat(43) });
   globalThis.location = new URL(link);
   globalThis.history = { replaceState(_state, _title, path) { location.href = new URL(path, location.href).href; } };
   const notice = document.getElementById('home-ended-notice');
   notice.hidden = true;
   const sessionKey = 'V'.repeat(43);
   const keySlot = 'same-end-direct-viewer-session-v2';
   const savedSession = new Map([[keySlot, JSON.stringify({
    roomId: 'r'.repeat(22),
    key: sessionKey,
    expiresAt: Date.now() + 60000,
    publicKey: globalThis.__membershipSigningIdentity.publicKey,
    privateKey: Buffer.from(await crypto.subtle.exportKey('pkcs8', fixtureKeys.privateKey)).toString('base64url'),
   })]]);
   globalThis.sessionStorage = {
    getItem: key => savedSession.get(key) ?? null,
    setItem: (key, value) => savedSession.set(key, value),
    removeItem: key => savedSession.delete(key),
   };
   let lookups = 0;
   globalThis.fetch = async (url, init) => {
    const path = new URL(url, location.origin).pathname;
    if (path === '/api/config') return { ok: true, json: async () => ({ testMode: false, maxPeers: 8, signalPath: '/signal', roomSharing: 1, viewerResume: true }) };
    assert.equal(path, '/api/directory');
    if (init?.method !== 'POST') return { ok: true, json: async () => ({ rooms: [] }) };
    const request = JSON.parse(init.body);
    assert.equal(request.action, 'direct-resolve');
    assert.equal(request.viewerSessionKey, sessionKey);
    assert.equal(request.resume, false, 'a saved key does not turn a new link visit into an in-room reconnect');
    lookups++;
    if (kind === 'network') throw new TypeError('The room service could not be reached');
    const ended = unavailable[kind];
    return ended
     ? { ok: false, status: ended.status, json: async () => ({ code: ended.code, error: ended.notice }) }
     : { ok: false, status: 503, json: async () => ({ error: 'Could not check this room. Try again.' }) };
   };
   await import(dataUrl + '#' + (++n));
   for (let attempt = 0; attempt < 30 && lookups === 0; attempt++) await tick();
   await tick();
   assert.equal(lookups, 1, kind);
   assert.equal(notice.hidden, !unavailable[kind], kind);
   assert.equal(location.href, kind === 'expired' || kind === 'stopped' ? 'http://localhost/' : link, kind);
   assert.equal(window.__membershipTest.getRole(), null);
   if (unavailable[kind]) {
    assert.equal(notice.textContent.trim(), unavailable[kind].notice);
    assert.deepEqual(notice.children.map(child=>child.textContent), kind === 'away' ? ['Try this room again'] : []);
   } else assert.match(elements.get('tune-in-status-text').textContent, /Try again/i);
  }
 } finally { Object.assign(globalThis, { location: oldLocation, fetch: oldFetch, history: oldHistory, sessionStorage: oldStorage }); }
});

test('an active room survives a temporary disconnect and returns Home at its confirmed expiry', async () => {
 const f = await setup('chat');
 const { location: oldLocation, history: oldHistory } = globalThis;
 try {
  const link = 'http://localhost/#' + new URLSearchParams({ room: f.info.roomId, share: 'J'.repeat(43) });
  globalThis.location = new URL(link);
  globalThis.history = { replaceState(_state, _title, path) { location.href = new URL(path, location.href).href; } };
  const notice = document.getElementById('home-ended-notice');
  notice.hidden = true;
  let copiesDeleted = 0;
  f.api.setClipDelete(async (id, key) => {
   assert.equal(id, f.info.roomId);
   assert.equal(key, f.info.sourceKey);
   copiesDeleted++;
  });
  f.socket.emit({ ...welcome(f, [peer(A)], false), head: null, expiresAtMs: Date.now() + 250 });
  await f.join;
  f.socket.readyState = 3;
  f.socket.onclose({ code: 1006 });
  assert.equal(f.api.getRole(), 'viewer');
  assert.equal(notice.hidden, true);
  assert.equal(location.href, link);
  assert.equal(copiesDeleted, 0);
  const deadline = Date.now() + 1500;
  while (notice.hidden && Date.now() < deadline) await tick();
  assert.equal(notice.hidden, false);
  assert.equal(f.api.getRole(), null);
  assert.equal(location.href, 'http://localhost/');
  assert.equal(copiesDeleted, 1);
 } finally {
  await f.close();
  Object.assign(globalThis, { location: oldLocation, history: oldHistory });
 }
});


test('authoritative close retires an admitted peer',async()=>{
 for(const code of [1000,1008]){const f=await setup('chat');try{
  f.api.setConfig({testMode:false,maxPeers:4,signalPath:'/signal',roomChatVersion:1,chatRoomProfile:'semk2-room/1'});
  const w=welcome(f,[{...peer(A),roomChatVersion:1}],false);w.head=null;f.socket.emit(w);await f.join;
  f.engines[0].options.onChatState(A,true);f.socket.readyState=3;f.socket.onclose({code});
  assert.equal(f.engines[0].closed,true,`close ${code}`);
 }finally{await f.close()}}
});

async function recoveryFixture(){
 const f=await setup('chat');
 const invitation=`http://localhost/#room=${f.info.roomId}&join=${'J'.repeat(43)}&source=${'A'.repeat(43)}&mode=semk2-room%2F1`;
 f.api.setConfig({testMode:false,maxPeers:4,signalPath:'/signal',socketAuth:'ticket',viewerResume:true,roomChatVersion:1,chatRoomProfile:'semk2-room/1'});
 f.api.prepareRecovery();f.api.setIdentity(f.info.roomId,'A'.repeat(43),invitation);
 const requests=[];globalThis.fetch=async(path,init)=>{requests.push(JSON.parse(init.body));return {ok:true,json:async()=>({ticket:'T'.repeat(43)})}};
 const w=welcome(f,[{...peer(A),roomChatVersion:1}],false);w.head=null;f.socket.emit(w);await f.join;
 f.engines[0].options.onChatState(A,true);f.socket.readyState=3;f.socket.onclose({code:1006});
 return {...f,requests};
}
test('interrupted admitted peer survives failed ticket preconnect then authenticates one replacement',async()=>{
 const f=await recoveryFixture();Socket.connecting=true;try{
  const channel={readyState:'open',bufferedAmount:0,send(){}};const sender=f.engines[0].options.sharedSender.register(channel,A,'essential');assert.equal(sender.trySend('before',()=>true),true);assert.equal(f.engines[0].closed,false);let pending=f.api.recoverNow();await tick();let candidate=Socket.instances.at(-1);
  assert.equal(candidate.sent.length,0);candidate.readyState=3;candidate.dispatchEvent(new Event('error'));await assert.rejects(pending);assert.equal(f.engines[0].closed,false);assert.equal(sender.trySend('during',()=>true),true);
  pending=f.api.recoverNow();await tick();candidate=Socket.instances.at(-1);assert.equal(candidate.sent.length,0);candidate.readyState=1;candidate.dispatchEvent(new Event('open'));
  await tick();assert.equal(candidate.sent.filter(x=>x.type==='auth').length,1);assert.equal(f.engines[0].closed,false);assert.equal(sender.trySend('awaiting welcome',()=>true),true);candidate.emit({...welcome(f,[],false),head:null});await pending;
  assert.equal(f.engines[0].closed,true);assert.equal(f.requests.length,2);
 }finally{Socket.connecting=false;await f.close()}
});
test('cancelling during recovery preconnect cannot revive old room',async()=>{
 const f=await recoveryFixture();Socket.connecting=true;try{
  const pending=f.api.recoverNow();await tick();const candidate=Socket.instances.at(-1);await f.api.leave();candidate.readyState=1;candidate.dispatchEvent(new Event('open'));await assert.rejects(pending);await tick();
  assert.equal(candidate.sent.length,0);assert.equal(f.api.snapshot().joined,false);assert.equal(f.engines[0].closed,true);
 }finally{Socket.connecting=false;await f.close()}
});

test('authority refusal closes the preserved peer without opening a replacement',async()=>{
 const f=await recoveryFixture();try{
  const start=Socket.instances.length;globalThis.fetch=async()=>({ok:false,status:403,json:async()=>({error:'access revoked'})});
  await assert.rejects(f.api.recoverNow(),/access revoked/);assert.equal(Socket.instances.length,start);assert.equal(f.engines[0].closed,true);
 }finally{await f.close()}
});

test('the room header counts admitted members while peer links connect independently', async () => {
 const f=await setup(false,true);
 try {
  f.api.setConfig({testMode:false,signalPath:'/signal',membershipPages:1});
  const roster=Array.from({length:10},(_,i)=>peer(String(i).padStart(16,'p')));
  const newcomer=peer('x'.repeat(16)),replaced=roster[0];
  const header=document.getElementById('room-people');
  const connections=document.getElementById('room-peer-connections');
  f.socket.emit({type:'peer-joined',peer:newcomer,revision:11});
  f.socket.emit({...welcome(f,[],false),revision:10,participants:11,membershipPages:2});
  f.socket.emit({type:'membership-page',revision:10,page:2,peers:roster.slice(5)});
  f.socket.emit({type:'peer-left',id:replaced.id,revision:12});
  await tick();
  assert.equal(f.engines.length,0,'incomplete roster does not activate the room');
  f.socket.emit({type:'membership-page',revision:10,page:1,peers:roster.slice(0,5)});
  await f.join;
  assert.equal(header.textContent,'11 people in the room');
  assert.equal(connections.textContent,'0 peer connections from this device');
  assert.ok(f.api.suppliers().includes(newcomer.id));
  assert.ok(!f.api.suppliers().includes(replaced.id));
  f.engines[0].options.onState(newcomer.id,'connected');
  assert.equal(header.textContent,'11 people in the room');
  assert.equal(connections.textContent,'1 peer connection from this device');
  f.socket.emit({type:'peer-left',id:newcomer.id,revision:13});
  assert.equal(header.textContent,'10 people in the room');
  assert.equal(connections.textContent,'0 peer connections from this device');
  // An open room stays usable across many changes in the roster.
  for(let i=0;i<260;i++)f.socket.emit({type:'peer-left',id:String(i).padStart(16,'0'),revision:i+14});
  await tick();
  assert.equal(f.engines[0].closed,false);
  assert.equal(header.textContent,'10 people in the room');
  f.socket.readyState=3;
  f.socket.onclose({code:1006});
  assert.equal(header.textContent,'Room count unavailable');
 } finally {await f.close()}
});

test('a keepalive roster repairs missed joins and leaves without disturbing newer links',async()=>{
 const f=await setup(false,true);
 try{
  f.api.setConfig({testMode:false,signalPath:'/signal',membershipPages:1});
  const selfId='aaaaaaaaaaaaaaaa',stayed=peer('bbbbbbbbbbbbbbbb'),left=peer('cccccccccccccccc');
  const missed=peer('dddddddddddddddd'),newer=peer('eeeeeeeeeeeeeeee');
  f.socket.emit({...welcome(f,[stayed,left],false),revision:3,participants:3});
  await f.join;
  f.engines[0].options.onState(stayed.id,'connected');
  const refresh={type:'membership-refresh',selfId,revision:6,participants:3,peers:[],membershipPages:2};
  f.socket.emit(refresh);
  f.socket.emit({type:'membership-refresh-page',revision:6,page:2,peers:[missed]});
  f.socket.emit({type:'peer-joined',peer:newer,revision:7});
  f.socket.emit({type:'membership-refresh-page',revision:6,page:1,peers:[stayed]});
  await tick();
  assert.deepEqual(f.api.suppliers().sort(),[stayed.id,missed.id,newer.id].sort());
  assert.equal(document.getElementById('room-people').textContent,'4 people in the room');
  assert.equal(document.getElementById('room-peer-connections').textContent,'1 peer connection from this device');
  f.socket.emit({type:'peer-joined',peer:left,revision:5});
  assert.ok(!f.api.suppliers().includes(left.id));
 }finally{await f.close()}
});


test('the authenticated room name updates on membership refresh and ignores an older name',async()=>{
 const f=await setup('chat');
 try{
  f.api.setConfig({testMode:false,maxPeers:4,signalPath:'/signal',membershipPages:1,roomChatVersion:1,chatRoomProfile:'semk2-room/1'});
  const initial={...welcome(f,[],false),head:null,roomTitle:{name:'Friday film night',revision:1}};
  f.socket.emit(initial);
  await f.join;
  const name=document.getElementById('unified-room-name');
  assert.equal(name.textContent,'Friday film night');
  const refresh={type:'membership-refresh',selfId:initial.selfId,revision:0,participants:1,peers:[]};
  f.socket.emit({...refresh,roomTitle:{name:'Saturday film night',revision:2}});
  await tick();
  assert.equal(name.textContent,'Saturday film night');
  f.socket.emit({...refresh,roomTitle:initial.roomTitle});
  await tick();
  assert.equal(name.textContent,'Saturday film night');
 }finally{await f.close();}
});


test('creation uses the name and visible photo setting from its own surface',async()=>{
 const f=await setup('chat');
 try{
  f.api.setConfig({testMode:false,directoryCover:1,roomChatVersion:1,chatRoomProfile:'semk2-room/1'});
  const input=id=>document.getElementById(id);
  input('entry-room-name').value='Home room';
  input('page-name').value='My lasting page';
  input('entry-public').checked=true;
  input('page-list-public').checked=true;
  input('entry-cover-setting').hidden=false;
  input('page-cover-setting').hidden=false;
  input('entry-cover').checked=true;
  input('page-cover').checked=false;
  assert.equal(f.api.requireRoomName('entry-room-name'),'Home room');
  assert.equal(f.api.requireRoomName('page-name'),'My lasting page');
  assert.equal(f.api.newListing('entry').cover,true);
  assert.equal(f.api.newListing('page').cover,false);
  input('page-cover').checked=true;
  input('page-cover-setting').hidden=true;
  assert.equal(f.api.newListing('page').cover,false);
  input('page-name').value='';
  assert.equal(f.api.requireRoomName('page-name'),undefined,'the other name cannot fill the omitted name');
 }finally{await f.api.leave();await assert.rejects(f.join);await f.close();}
});


for(const muted of [false,true])test(`same-room reconnection retains picture sound choice muted=${muted}`,async()=>{
 const f=await setup('chat');try{
  const w=welcome(f,[],false);w.head=null;f.socket.emit(w);await f.join;
  const choice=f.api.getGuestPictureIntent();assert.deepEqual(choice,{paused:false,muted:true});
  choice.muted=muted;choice.paused=true;await f.api.leave(true);
  const joined=f.api.connectRoom(f.info,'viewer');const socket=Socket.instances.at(-1);socket.emit(w);await joined;
  assert.equal(f.api.getGuestPictureIntent(),choice);assert.deepEqual(choice,{paused:true,muted});
  await f.api.leave();const fresh=f.api.connectRoom(f.info,'viewer');Socket.instances.at(-1).emit(w);await fresh;
  assert.deepEqual(f.api.getGuestPictureIntent(),{paused:false,muted:true});
 }finally{await f.close()}
});

for(const outcome of ['ready','empty','departure','newer message'])test('automatic return clears just the finished wait on '+outcome, async t=>{
 const savedFetch=globalThis.fetch;
 const f=await recoveryFixture();
 try{
  f.api.cancelRecovery();
  t.mock.timers.enable({apis:['setTimeout']});
  const settle=async()=>{for(let i=0;i<3;i++)await new Promise(resolve=>setImmediate(resolve))};
  const text=id=>document.getElementById(id).textContent;
  const waiting='Back in the room. Reconnecting to other people…';
  f.api.scheduleRecovery();
  t.mock.timers.tick(2000);await settle();
  const socket=Socket.instances.at(-1);
  assert.notEqual(socket,f.socket);
  if(!socket.sent.length){socket.onopen?.();await settle()}
  assert.equal(socket.sent.filter(x=>x.type==='auth').length,1);
  const members=outcome==='empty'?[]:[{...peer(A),roomChatVersion:1}];
  socket.emit({...welcome(f,members,false),head:null});
  await settle();
  assert.equal(text('room-status'),'In the room');
  if(outcome!=='empty'){
   assert.equal(text('message'),waiting);
   const engine=f.engines.at(-1);
   engine.options.onState(A,'connected');
   assert.equal(text('message'),waiting,'a peer connection alone does not prove the chat is ready');
   if(outcome==='newer message')document.getElementById('message').textContent='New warning';
   if(outcome==='departure')socket.emit({type:'peer-left',id:A});
   else engine.options.onChatState(A,true);
   await settle();
  }
  assert.equal(text('message'),outcome==='newer message'?'New warning':'');
  for(const id of ['watch-status','stream-status'])assert.notEqual(text(id),'Reconnecting to the same room…');
  t.mock.timers.tick(19_500);await settle();
  assert.equal(Socket.instances.at(-1),socket);
 }finally{f.api.cancelRecovery();await f.close();globalThis.fetch=savedFetch}
});

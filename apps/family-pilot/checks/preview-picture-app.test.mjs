import {fakeStyle} from './fake-style.mjs';
import {fakeClassList} from './fake-class-list.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {build} from 'esbuild';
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
 './authority':`export const unb64=text=>Uint8Array.from(atob(text.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));export const b64=()=>'';export const verifySourceSignature=()=>false;export const validateDescriptor=()=>{};export function createSourceIdentity(){};export function randomKey(){return 'K'.repeat(43)};export function signHead(){};export const verifyHead=(...a)=>globalThis.__fixture.verifyHead(...a);`,
};
const original=await readFile('src/app.ts','utf8');
const call=/await connectRoom\(\s*info,\s*'viewer',\s*forwarding,\s*controller\.signal,\s*undefined,\s*preserved,\s*prepared\s*\)/;
assert.equal(original.split(call).length,2,'viewer connect boundary must match exactly once');
// Retire an aborted provisional viewer as the real connectRoom boundary does.
const app=original.replace(call,`await globalThis.__previewFixture.connect(controller.signal, forwarding).catch(async error => {
 if (session === expected && !leaving && controller.signal.aborted) await leave(preserve);
 throw error;
})`);
const built=await build({stdin:{contents:app+`\nwindow.__previewTest={prepare:(viewer)=>{config={testMode:false,maxPeers:4,signalPath:'/signal',viewerResume:true};role='viewer';roomProfile=INDEPENDENT_AUDIO_PROFILE;viewerSessionKey='K'.repeat(43);lastInvitation='http://localhost/#room=room&join='+('J'.repeat(43))+'&source='+('A'.repeat(43))+'&mode=independent-audio-v2';wantsPlay=true;independentViewer=viewer;peers.set('p',{id:'p',role:'host',forwarding:true});peerStates.set('p','connected');laneStates.set('p',{audio:'connected',muxed:'connected'});},lane:(track,state)=>{laneStates.get('p')[track]=state;},sample:samplePictureWatchdog,stats:()=>({pictureEpisodes,pictureTimer,pictureJoining,recoveryAttempts,role,leaving,eligible:pictureObservation().eligible}),reset:()=>{cancelRecovery();pictureWatchdog.reset();pictureEpisodes=0;pictureLimitNotified=false;},networkReset:()=>{cancelRecoveryTimer();recoveryAttempts=0;},setAttempts:n=>{recoveryAttempts=n;},manual:()=>joinInvitation(lastInvitation,selectedForwarding()),pause:()=>$('pause').onclick?.(new MouseEvent('click')),leave:()=>$('leave').onclick?.(new MouseEvent('click'))};`,resolveDir:process.cwd()+'/src',sourcefile:'app.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,alias:{punycode:'punycode/'},plugins:[{name:'app-boundaries',setup(b){b.onResolve({filter:/^\.\//},a=>stubs[a.path]?{path:a.path,namespace:'stub'}:undefined);b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path],loader:'js'}));}}]});
const data='data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64');
class Element extends EventTarget {insertBefore(node,before){node.parent=this;const index=this.children.indexOf(before);if(index<0)this.children.push(node);else this.children.splice(index,0,node);return node}remove(){if(!this.parent)return;const index=this.parent.children.indexOf(this);if(index>=0)this.parent.children.splice(index,1);this.parent=null}after(...nodes){const parent=this.parent;if(!parent)return;let index=parent.children.indexOf(this)+1;for(const node of nodes){if(node.parent){const old=node.parent.children.indexOf(node);if(old>=0){node.parent.children.splice(old,1);if(node.parent===parent&&old<index)index--}}node.parent=parent;parent.children.splice(index++,0,node)}}get parentElement(){return this.parent??null}constructor(){super();this.style=fakeStyle();this.classList=fakeClassList();this.children=[];this.value='';this.paused=false;this.src='';this.srcObject=null;this.attrs={};this.dataset={};}setAttribute(k,v){this.attrs[k]=String(v)}getAttribute(k){return this.attrs[k]??null}getBoundingClientRect(){return {top:0,bottom:100}} contains(){return false} append(...nodes){this.children.push(...nodes)} replaceChildren(...nodes){this.children=[];this.append(...nodes)} focus(){} cloneNode(){return new Element()}replaceWith(){}removeAttribute(){this.src=''}pause(){this.paused=true}load(){}}
let now=0,next=0;const timers=new Map(),elements=new Map();globalThis.performance={now:()=>now};globalThis.setInterval=()=>0;globalThis.clearInterval=()=>{};globalThis.setTimeout=(fn,delay)=>{const id=++next;timers.set(id,{fn,at:now+delay});return id};globalThis.clearTimeout=id=>timers.delete(id);globalThis.MouseEvent=class extends Event{};
const documentTarget=new EventTarget();documentTarget.visibilityState='visible';
Object.defineProperty(documentTarget,'hidden',{get:()=>documentTarget.visibilityState==='hidden'});
documentTarget.body=new Element();documentTarget.querySelector=()=>null;documentTarget.createElement=()=>new Element();documentTarget.getElementById=id=>{if(!elements.has(id))elements.set(id,new Element());return elements.get(id)};globalThis.document=documentTarget;globalThis.window=new EventTarget();window.top=window;window.self=window;globalThis.location=new URL('http://localhost/');globalThis.fetch=async()=>({ok:true,json:async()=>({testMode:false,maxPeers:4,signalPath:'/signal'})});
let calls=0,holdConnection, lastSignal, lastForwarding;globalThis.__previewFixture={connect:async(signal,forwarding)=>{calls++;lastSignal=signal;lastForwarding=forwarding;if(holdConnection)await holdConnection;if(signal.aborted)throw new DOMException('cancelled','AbortError')}};
await import(data);await Promise.resolve();const api=window.__previewTest;
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function sampleAt(t,frames,audio,eligible=true){now=t;state={eligible,audioTime:audio,presentedFrames:frames};api.sample()}
let state;const viewer={pictureWatchSnapshot:()=>state,stats:()=>({}),pause(){},close:async()=>{},pump(){}};
function prepare(forwarding=true){document.getElementById('forwarding').checked=forwarding;api.reset();timers.clear();document.visibilityState='visible';calls=0;holdConnection=undefined;now=0;api.prepare(viewer);sampleAt(0,1,0);sampleAt(1000,2,1);for(let n=2;n<=16;n++)sampleAt(n*1000,2,n);assert.equal(api.stats().pictureTimer,true)}
function tick(t){now=t;for(const [id,item] of [...timers])if(item.at<=now){timers.delete(id);item.fn()}}
test('pause and resumed frames cancel the actual pending app timer',async()=>{prepare();sampleAt(17000,3,17);tick(18000);await flush();assert.equal(calls,0);prepare();api.pause();tick(18000);await flush();assert.equal(calls,0)});
test('timer revalidates source and visibility before tearing down',async()=>{prepare();sampleAt(17000,2,17);state={eligible:false,audioTime:18,presentedFrames:2};tick(18000);await flush();assert.equal(calls,0);prepare();sampleAt(17000,2,17);document.visibilityState='hidden';tick(18000);await flush();assert.equal(calls,0)});
test('valid timer starts one replacement with selected forwarding',async()=>{prepare(false);sampleAt(17000,2,17);sampleAt(18000,2,18);tick(18000);await flush();assert.equal(calls,1);assert.equal(lastForwarding,false);assert.equal(api.stats().pictureEpisodes,1)});

test('pause during awaited replacement aborts it and prevents stale completion',async()=>{
 prepare();let release;holdConnection=new Promise(r=>release=r);sampleAt(17000,2,17);sampleAt(18000,2,18);tick(18000);await flush();assert.equal(calls,1);assert.equal(api.stats().pictureJoining,true);
 api.pause();assert.equal(lastSignal.aborted,true);release();await flush();assert.equal(api.stats().pictureJoining,false);
});
test('three picture episodes survive replacement and require manual rejoin',async()=>{
 api.reset();calls=0;holdConnection=undefined;
 for(let episode=0;episode<3;episode++){
  timers.clear();now=0;document.visibilityState='visible';api.networkReset();api.prepare(viewer);sampleAt(0,1,0);sampleAt(1000,2,1);for(let n=2;n<=18;n++)sampleAt(n*1000,2,n);tick(18000);await flush();assert.equal(api.stats().pictureEpisodes,episode+1);
 }
 timers.clear();now=0;api.networkReset();api.prepare(viewer);sampleAt(0,1,0);sampleAt(1000,2,1);for(let n=2;n<=18;n++)sampleAt(n*1000,2,n);tick(18000);await flush();assert.equal(calls,3);assert.match(document.getElementById('message').textContent,/Use Rejoin live/);
});

test('one connected lane cannot qualify a supplier and cancelled picture timer preserves network attempts',()=>{
 prepare();api.setAttempts(2);api.lane('muxed','closed');sampleAt(17000,2,17);tick(18000);assert.equal(calls,0);assert.equal(api.stats().recoveryAttempts,2);
});

test('hidden and Leave cancel a replacement while connection is awaiting',async()=>{
 for(const action of ['hidden','leave']){
  prepare();let release;holdConnection=new Promise(r=>release=r);sampleAt(17000,2,17);sampleAt(18000,2,18);tick(18000);await flush();assert.equal(calls,1);
  if(action==='hidden'){document.visibilityState='hidden';document.dispatchEvent(new Event('visibilitychange'))}else api.leave();
  assert.equal(lastSignal.aborted,true);release();await flush();assert.equal(api.stats().pictureJoining,false);
 }
});
test('explicit manual rejoin clears the picture episode cap',async()=>{
 api.reset();api.setAttempts(0);holdConnection=undefined;api.prepare(viewer);
 for(let i=0;i<3;i++){
  timers.clear();api.networkReset();now=0;api.prepare(viewer);sampleAt(0,1,0);sampleAt(1000,2,1);for(let n=2;n<=18;n++)sampleAt(n*1000,2,n);tick(18000);await flush();
 }
 assert.equal(api.stats().pictureEpisodes,3);await api.manual();assert.equal(api.stats().pictureEpisodes,0);
});

test('queued source stop cancels a pending picture replacement before teardown',async()=>{
 prepare();sampleAt(17000,2,17);state={eligible:false,sourceRunning:false,audioTime:18,presentedFrames:2};tick(18000);await flush();assert.equal(calls,0);assert.equal(api.stats().pictureEpisodes,0);
});

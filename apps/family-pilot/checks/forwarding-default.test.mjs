import {fakeStyle} from './fake-style.mjs';
import {fakeClassList} from './fake-class-list.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';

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
 './authority':`export const unb64=text=>Uint8Array.from(atob(text.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));export const b64=()=>'';export const verifySourceSignature=()=>false;export const validateDescriptor=()=>{};export function createSourceIdentity(){};export function randomKey(){return ''};export function signHead(){};export const verifyHead=(...a)=>globalThis.__fixture.verifyHead(...a);`,
};

const source=await readFile('src/app.ts','utf8');
const connectCall=/await connectRoom\(\s*info,\s*'viewer',\s*forwarding,\s*controller\.signal,\s*undefined,\s*preserved,\s*prepared\s*\)/;
const audioMeasurement=/if\s*\(\s*config\.testMode\s*&&\s*roomProfile\s*!==\s*CHAT_ROOM_PROFILE\s*\)\s*enableAudioMeasurement\(\);/;
assert.equal(source.split(connectCall).length,2,'viewer connect boundary must match exactly once');
assert.equal(source.split(audioMeasurement).length,2,'audio measurement boundary must match exactly once');
const app=source.replace(connectCall,'await globalThis.__fixture.connect(forwarding,controller.signal)')
  .replace(audioMeasurement,'');
assert.notEqual(app,source);
const built=await build({stdin:{contents:app,resolveDir:process.cwd()+'/src',sourcefile:'app.ts',loader:'ts'},
  bundle:true,platform:'node',format:'esm',write:false,alias:{punycode:'punycode/'},
  plugins:[{name:'app-boundaries',setup(b){
    b.onResolve({filter:/^\.\//},a=>stubs[a.path]?{path:a.path,namespace:'stub'}:undefined);
    b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path],loader:'js'}));
  }}]});
const dataUrl=result=>'data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64');
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
globalThis.setInterval=()=>0;globalThis.clearInterval=()=>{};

class Element extends EventTarget {insertBefore(node,before){node.parent=this;const index=this.children.indexOf(before);if(index<0)this.children.push(node);else this.children.splice(index,0,node);return node}remove(){if(!this.parent)return;const index=this.parent.children.indexOf(this);if(index>=0)this.parent.children.splice(index,1);this.parent=null}after(...nodes){const parent=this.parent;if(!parent)return;let index=parent.children.indexOf(this)+1;for(const node of nodes){if(node.parent){const old=node.parent.children.indexOf(node);if(old>=0){node.parent.children.splice(old,1);if(node.parent===parent&&old<index)index--}}node.parent=parent;parent.children.splice(index++,0,node)}}get parentElement(){return this.parent??null}
  constructor(){super();this.dataset={};this.style=fakeStyle();this.classList=fakeClassList();this.children=[];this.textContent='';this.value='';this.src='';this.currentSrc='';this.srcObject=null;this.buffered={length:0};}
  setAttribute(k,v){(this.attrs ||= {})[k]=String(v)}
  getAttribute(k){return this.attrs?.[k]??null}
  getBoundingClientRect(){return {top:0,bottom:100}} contains(){return false} append(...nodes){this.children.push(...nodes)} replaceChildren(...nodes){this.children=[];this.append(...nodes)} focus(){} cloneNode(){return new Element()} replaceWith(){} removeAttribute(){} pause(){} load(){}
}
// Models the checkbox dirty-checked contract for controlled app tests; browser QA verifies native behavior.
class Checkbox extends Element {
  constructor(){super();this._checked=true;this._defaultChecked=true;this.dirty=false;}
  get checked(){return this._checked} set checked(value){this._checked=value;this.dirty=true}
  get defaultChecked(){return this._defaultChecked} set defaultChecked(value){this._defaultChecked=value;if(!this.dirty)this._checked=value}
}
let serial=0;
async function fixture({hints={},missing=false,missingDashboardOutput=false,beforeLoad,hold=false,settings=new Map()}={}){
  const elements=new Map(), checkbox=new Checkbox(),calls=[];
  if(beforeLoad)beforeLoad(checkbox);
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:key=>settings.get(key)??null,setItem:(key,value)=>settings.set(key,value),removeItem:key=>settings.delete(key),
  }});
  globalThis.document=Object.assign(new EventTarget(),{body:new Element(),querySelector:()=>null,createElement(){return new Element()},getElementById(id){if(id==='transfer-dashboard-values'&&missingDashboardOutput)return null;if(id==='forwarding')return missing?null:checkbox;if(!elements.has(id))elements.set(id,new Element());return elements.get(id)}});
  globalThis.window=new EventTarget();window.top=window;window.self=window;globalThis.location=new URL('http://localhost/');
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:hints});
  globalThis.fetch=async()=>({ok:true,json:async()=>({testMode:true,maxPeers:4,signalPath:'/signal'})});
  globalThis.__fixture={hold,connect(forwarding,signal){calls.push(forwarding);if(!this.hold)return Promise.resolve();return new Promise((_,reject)=>{if(signal.aborted)return reject(signal.reason);signal.addEventListener('abort',()=>reject(signal.reason),{once:true});});}};
  await import(dataUrl(built)+'#'+(++serial));await tick();
  const get=id=>document.getElementById(id);
  get('invite-input').value='http://localhost/#'+new URLSearchParams({room:'room',join:'a'.repeat(43),source:'b'.repeat(43)});
  return {get,checkbox,calls,api:window.sameEndPilotTest};
}
const phone={userAgent:'Mozilla/5.0 (Linux; Android 14; Pixel)'};

test('phone default reaches Join and persists through Rejoin',async()=>{
  const f=await fixture({hints:phone});assert.equal(f.checkbox.checked,true);
  f.get('join').onclick();await tick();f.get('rejoin').onclick();await tick();
  assert.deepEqual(f.calls,[true,true]);
});
test('explicit opt-in and opt-out win before Join and survive Rejoin',async()=>{
  for(const [hints,choice] of [[phone,true],[{userAgent:'desktop'},false]]){
    const f=await fixture({hints,beforeLoad:checkbox=>{checkbox.checked=choice}});
    assert.equal(f.checkbox.checked,choice);f.get('join').onclick();await tick();f.get('rejoin').onclick();await tick();
    assert.deepEqual(f.calls,[choice,choice]);
  }
});
test('an explicit forwarding choice persists when the browser reloads',async()=>{
  const settings=new Map(),first=await fixture({settings});
  assert.equal(first.checkbox.checked,true);
  first.checkbox.checked=false;first.checkbox.dispatchEvent(new Event('change'));
  const second=await fixture({settings});
  assert.equal(second.checkbox.checked,false);
  second.get('join').onclick();await tick();assert.deepEqual(second.calls,[false]);
  second.checkbox.checked=true;second.checkbox.dispatchEvent(new Event('change'));
  const third=await fixture({settings});
  assert.equal(third.checkbox.checked,true);
});
test('pre-load toggle back to original is still an explicit choice',async()=>{
  const f=await fixture({hints:phone,beforeLoad:checkbox=>{checkbox.checked=false;checkbox.checked=true}});
  assert.equal(f.checkbox.checked,true);f.get('join').onclick();await tick();assert.deepEqual(f.calls,[true]);
});
test('missing control safely follows the selected policy',async()=>{
  for(const [hints,expected] of [[phone,true],[{userAgent:'desktop'},true]]){
    const f=await fixture({hints,missing:true});f.get('join').onclick();await tick();f.get('rejoin').onclick();await tick();
    assert.deepEqual(f.calls,[expected,expected]);
  }
});
test('Join and Leave continue when optional dashboard output markup is absent',async()=>{const f=await fixture({hints:phone,missingDashboardOutput:true});assert(f.get('transfer-dashboard'));assert.equal(f.get('transfer-dashboard-values'),null);f.get('join').onclick();await tick();assert.deepEqual(f.calls,[true]);f.get('leave').onclick();await tick();assert.equal(f.get('invite-output').value,'');});
test('test API omitted choice follows UI while explicit booleans win',async()=>{
  const f=await fixture({hints:phone});const invite=f.get('invite-input').value;
  await f.api.join(invite);await f.api.join(invite,{forwarding:true});await f.api.join(invite,{forwarding:false});
  assert.deepEqual(f.calls,[true,true,false]);
});
test('cancelled Join leaves choice intact for a later attempt',async()=>{
  const f=await fixture({hints:phone,hold:true});f.checkbox.checked=true;f.get('join').onclick();await tick();
  f.get('cancel-action').onclick();await tick();assert.equal(f.checkbox.checked,true);
  globalThis.__fixture.hold=false;f.get('rejoin').onclick();await tick();assert.deepEqual(f.calls,[true,true]);
});

test('embedded app rejects before reading configuration or making a request',async()=>{
  let reads=0,requests=0;const body=new Element();
  globalThis.document={body,querySelector(){reads++;return null}};
  globalThis.window=new EventTarget();window.self=window;window.top={};
  globalThis.fetch=async()=>{requests++;throw Error('unexpected request')};
  await assert.rejects(import(dataUrl(built)+'#frame-guard-'+(++serial)),/Embedded Same End is not supported/);
  assert.match(body.textContent,/opened directly/);assert.equal(reads,0);assert.equal(requests,0);
});
test('invalid control configuration rejects before starting any request',async()=>{
  let requests=0;const body=new Element();
  globalThis.document={body,querySelector(){return {content:'https://control.example/path'}}};
  globalThis.window=new EventTarget();window.self=window;window.top=window;
  globalThis.fetch=async()=>{requests++;throw Error('unexpected request')};
  await assert.rejects(import(dataUrl(built)+'#invalid-origin-'+(++serial)),/Invalid Same End control origin configuration/);
  assert.match(body.textContent,/configuration is invalid/);assert.equal(requests,0);
});

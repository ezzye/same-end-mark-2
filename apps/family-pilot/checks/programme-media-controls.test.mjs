import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {build}=createRequire(process.cwd()+'/package.json')('esbuild');
import {fileURLToPath} from 'node:url';
const entry=fileURLToPath(new URL('../src/programme-media-controls.ts',import.meta.url));
const bundle=await build({entryPoints:[entry],bundle:true,platform:'node',format:'esm',write:false});
const {createProgrammeMediaControls}=await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);
class Element extends EventTarget {constructor(){super();this.attrs={};this.hidden=false;this.disabled=false;this.value='0';this.textContent=''}setAttribute(k,v){this.attrs[k]=v}getAttribute(k){return this.attrs[k]??null}cloneNode(){const next=new Element();next.attrs={...this.attrs};next.id=this.id;return next}replaceWith(next){this.replacedBy=next}focus(){this.focused=true}}
class Media extends Element {constructor(src='blob:one'){super();this.attrs.src=src;this.currentTime=0;this.duration=20;this.ranges=[[0,5],[10,20]];this.seekable={get length(){return this.owner.ranges.length},start:i=>this.ranges[i][0],end:i=>this.ranges[i][1],owner:this};this.plays=0;this.muted=true}play(){this.plays++;throw Error('must never play')}}
function setup(){const range=new Element(),time=new Element(),fullscreen=new Element(),target=new Element(),doc=new Element(),media=new Media();doc.fullscreenEnabled=true;doc.fullscreenElement=null;let calls=0,exit=0,promotions=[];target.requestFullscreen=()=>{calls++;return Promise.resolve()};doc.exitFullscreen=()=>{exit++;return Promise.resolve()};const controls=createProgrammeMediaControls({range,time,fullscreen,fullscreenTarget:target,document:doc,promoteManual:id=>{promotions.push(id);return true}}),id={kind:'video',id:'v',token:1,media,source:'blob:one'};controls.setSource(id);return {get range(){return controls.range},time,fullscreen,target,doc,media,id,controls,promotions,get calls(){return calls},get exits(){return exit}}}
test('explicit seek is clamped to playable ranges and never starts or unmutes',()=>{const f=setup();f.range.dispatchEvent(new Event('pointerdown'));f.range.value='8';f.range.dispatchEvent(new Event('input'));assert.equal(f.media.currentTime,10);assert.equal(f.promotions[0].token,1);assert.equal(f.media.plays,0);assert.equal(f.media.muted,true);assert.equal(f.time.textContent,'0:10 / 0:20');f.controls.dispose()});
test('several drag inputs work but an old drag cannot seek a replacement source',()=>{const f=setup();f.range.dispatchEvent(new Event('pointerdown'));f.range.value='4';f.range.dispatchEvent(new Event('input'));f.range.value='3';f.range.dispatchEvent(new Event('input'));assert.equal(f.media.currentTime,3);const oldRange=f.range,replacement=new Media('blob:two');f.controls.setSource({kind:'video',id:'v',token:2,media:replacement,source:'blob:two'});oldRange.value='15';oldRange.dispatchEvent(new Event('input'));assert.notEqual(f.range,oldRange);assert.equal(replacement.currentTime,0);assert.equal(f.promotions.length,2);f.controls.dispose()});
test('expired source and unseekable or live media cannot seek',()=>{const f=setup();f.media.ranges=[];f.controls.refresh();assert(f.range.disabled);f.range.dispatchEvent(new Event('pointerdown'));f.range.value='5';f.range.dispatchEvent(new Event('input'));assert.equal(f.promotions.length,0);f.media.ranges=[[0,20]];f.media.duration=Infinity;f.controls.refresh();assert(f.range.disabled);f.media.attrs.src='blob:other';f.range.dispatchEvent(new Event('pointerdown'));f.range.dispatchEvent(new Event('input'));assert.equal(f.promotions.length,0);f.controls.dispose()});
test('fullscreen request is synchronous to click and includes the supplied player container',()=>{const f=setup();f.fullscreen.dispatchEvent(new Event('click'));assert.equal(f.calls,1);f.doc.fullscreenElement=f.target;f.doc.dispatchEvent(new Event('fullscreenchange'));assert.equal(f.fullscreen.attrs['aria-pressed'],'true');f.fullscreen.dispatchEvent(new Event('click'));assert.equal(f.exits,1);f.doc.fullscreenEnabled=false;f.controls.refresh();assert.equal(f.fullscreen.hidden,true);f.controls.dispose()});
test('a failed promotion or a changed source during promotion never seeks',()=>{const f=setup();f.controls.dispose();let instance;instance=createProgrammeMediaControls({range:f.range,time:f.time,fullscreen:f.fullscreen,fullscreenTarget:f.target,document:f.doc,promoteManual:()=>{f.media.attrs.src='blob:changed';return true}});instance.setSource(f.id);instance.range.value='3';instance.range.dispatchEvent(new Event('input'));assert.equal(f.media.currentTime,0);instance.dispose()});
test('keyboard seek is explicit and a rejected promotion changes no position or sound',()=>{const f=setup();f.controls.dispose();const instance=createProgrammeMediaControls({range:f.range,time:f.time,fullscreen:f.fullscreen,fullscreenTarget:f.target,document:f.doc,promoteManual:()=>false});instance.setSource(f.id);instance.range.value='4';instance.range.dispatchEvent(new Event('input'));assert.equal(f.media.currentTime,0);assert.equal(f.media.plays,0);assert.equal(f.media.muted,true);instance.dispose()});

test('late fullscreen fulfillment after disposal exits the abandoned container',async()=>{
 const f=setup();let resolve;f.target.requestFullscreen=()=>new Promise(r=>{resolve=r});f.fullscreen.dispatchEvent(new Event('click'));f.controls.dispose();f.doc.fullscreenElement=f.target;resolve();await Promise.resolve();await Promise.resolve();assert.equal(f.exits,1);
});
test('late fullscreen for an old token exits even if a new clip now uses the container',async()=>{
 const f=setup();let resolve;f.target.requestFullscreen=()=>new Promise(r=>{resolve=r});f.fullscreen.dispatchEvent(new Event('click'));const other=new Media('blob:two');f.controls.setSource({kind:'video',id:'next',token:2,media:other,source:'blob:two'});f.doc.fullscreenElement=f.target;resolve();await Promise.resolve();await Promise.resolve();assert.equal(f.exits,1);f.controls.dispose();
});

test('assistive input and change work without prior pointer or key events and retain label identity',()=>{const f=setup();const old=f.range;old.id='video-seek';f.controls.setSource({...f.id,token:2});assert.equal(f.range.id,'video-seek');f.range.value='4';f.range.dispatchEvent(new Event('input'));assert.equal(f.media.currentTime,4);f.range.value='12';f.range.dispatchEvent(new Event('change'));assert.equal(f.media.currentTime,12);old.value='2';old.dispatchEvent(new Event('input'));assert.equal(f.media.currentTime,12);f.controls.dispose()});
test('focused old range moves focus to its player container on source replacement',()=>{const f=setup();f.doc.activeElement=f.range;f.controls.setSource({...f.id,token:2});assert.equal(f.target.focused,true);f.controls.dispose()});

const gate=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
const settle=async()=>{await Promise.resolve();await Promise.resolve()};
test('newer successful fullscreen survives old request fulfillment',async()=>{
 const f=setup(),a=gate(),b=gate();let calls=0;f.target.requestFullscreen=()=>[a,b][calls++].promise;
 f.fullscreen.dispatchEvent(new Event('click'));const other=new Media('blob:two');f.controls.setSource({kind:'video',id:'next',token:2,media:other,source:'blob:two'});f.fullscreen.dispatchEvent(new Event('click'));assert.equal(calls,2);
 f.doc.fullscreenElement=f.target;b.resolve();await settle();f.doc.dispatchEvent(new Event('fullscreenchange'));a.resolve();await settle();assert.equal(f.exits,0);f.controls.dispose();
});
test('pending newer request protects container until rejection then cleans stale entry',async()=>{
 const f=setup(),a=gate(),b=gate();let calls=0;f.target.requestFullscreen=()=>[a,b][calls++].promise;
 f.fullscreen.dispatchEvent(new Event('click'));const other=new Media('blob:two');f.controls.setSource({kind:'video',id:'next',token:2,media:other,source:'blob:two'});f.fullscreen.dispatchEvent(new Event('click'));
 f.doc.fullscreenElement=f.target;f.doc.dispatchEvent(new Event('fullscreenchange'));a.resolve();await settle();assert.equal(f.exits,0);b.reject(Error('denied'));await settle();assert.equal(f.exits,1);f.controls.dispose();
});
test('explicit exit invalidates pending entry and late fullscreen is cleaned',async()=>{
 const f=setup(),a=gate();f.target.requestFullscreen=()=>a.promise;f.fullscreen.dispatchEvent(new Event('click'));f.doc.fullscreenElement=f.target;f.fullscreen.dispatchEvent(new Event('click'));assert.equal(f.exits,1);await settle();f.doc.fullscreenElement=null;a.resolve();await settle();f.doc.fullscreenElement=f.target;f.doc.dispatchEvent(new Event('fullscreenchange'));assert.equal(f.exits,2);f.controls.dispose();
});

test('newer rejection before stale entry does not suppress later stale cleanup',async()=>{
 const f=setup(),a=gate(),b=gate();let calls=0;f.target.requestFullscreen=()=>[a,b][calls++].promise;f.fullscreen.dispatchEvent(new Event('click'));const other=new Media('blob:two');f.controls.setSource({kind:'video',id:'next',token:2,media:other,source:'blob:two'});f.fullscreen.dispatchEvent(new Event('click'));b.reject(Error('denied'));await settle();assert.equal(f.exits,0);f.doc.fullscreenElement=f.target;a.resolve();await settle();assert.equal(f.exits,1);f.controls.dispose();
});
test('an unrelated fullscreen event is not claimed without a managed request',()=>{const f=setup();f.doc.fullscreenElement=f.target;f.doc.dispatchEvent(new Event('fullscreenchange'));assert.equal(f.exits,0);f.controls.dispose()});

test('Escape after newer fullscreen prevents stale entry from reclaiming it',async()=>{
 const f=setup(),a=gate(),b=gate();let calls=0;f.target.requestFullscreen=()=>[a,b][calls++].promise;f.fullscreen.dispatchEvent(new Event('click'));const other=new Media('blob:two');f.controls.setSource({kind:'video',id:'next',token:2,media:other,source:'blob:two'});f.fullscreen.dispatchEvent(new Event('click'));f.doc.fullscreenElement=f.target;b.resolve();await settle();f.doc.dispatchEvent(new Event('fullscreenchange'));f.doc.fullscreenElement=null;f.doc.dispatchEvent(new Event('fullscreenchange'));f.doc.fullscreenElement=f.target;a.resolve();await settle();assert.equal(f.exits,1);f.controls.dispose();
});

test('Escape during newer pending request prevents delayed entries from reopening fullscreen',async()=>{
 const f=setup(),a=gate(),b=gate();let calls=0;f.target.requestFullscreen=()=>[a,b][calls++].promise;f.fullscreen.dispatchEvent(new Event('click'));const other=new Media('blob:two');f.controls.setSource({kind:'video',id:'next',token:2,media:other,source:'blob:two'});f.fullscreen.dispatchEvent(new Event('click'));f.doc.fullscreenElement=f.target;f.doc.dispatchEvent(new Event('fullscreenchange'));f.doc.fullscreenElement=null;f.doc.dispatchEvent(new Event('fullscreenchange'));b.resolve();await settle();f.doc.fullscreenElement=f.target;a.resolve();await settle();assert.equal(f.exits,1);f.controls.dispose();
});
test('stale entry during pending exit is cleaned after that exit settles',async()=>{
 const f=setup(),entry=gate(),exit=gate();let exits=0;f.target.requestFullscreen=()=>entry.promise;f.doc.exitFullscreen=()=>{exits++;return exits===1?exit.promise:Promise.resolve()};f.fullscreen.dispatchEvent(new Event('click'));f.doc.fullscreenElement=f.target;f.fullscreen.dispatchEvent(new Event('click'));assert.equal(exits,1);f.doc.fullscreenElement=null;f.doc.dispatchEvent(new Event('fullscreenchange'));f.doc.fullscreenElement=f.target;f.doc.dispatchEvent(new Event('fullscreenchange'));entry.resolve();await settle();assert.equal(exits,1);exit.resolve();await settle();assert.equal(exits,2);f.controls.dispose();
});

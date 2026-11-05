import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const b=await build({entryPoints:['src/clip-card-stage.ts'],bundle:true,format:'esm',platform:'node',write:false});const {createClipCardStage}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
function fixture(){const previous=globalThis.Node;class Element extends EventTarget{parentElement=null;hidden=false;children=[];rect={top:1000,bottom:1500};revealed=0;classList={add(){},remove(){}};matches(){return false}contains(x){return x===this||this.children.includes(x)}append(x){x.parentElement=this;this.children.push(x)}getBoundingClientRect(){return this.rect}scrollIntoView(){this.revealed++;this.rect={top:20,bottom:520};win.scrollY+=100}}
 globalThis.Node=Element;const win=new EventTarget();win.scrollY=0;win.innerHeight=812;const doc={activeElement:null,defaultView:win},playback=new Element(),media=new Element(),parking=new Element(),timeline=new Element(),jump=new Element(),first=new Element(),next=new Element();playback.ownerDocument=doc;let ready=true;const stage=createClipCardStage({playback,media,parking,timeline,jump,target:s=>s.clipId==='first'?first:next,ready:()=>ready});return{stage,win,doc,first,next,media,set ready(v){ready=v},close(){globalThis.Node=previous}}}
test('layout scrolling between clips keeps automatic following for the next clip',()=>{const f=fixture();try{f.stage.update({clipId:'first'});assert.equal(f.media.revealed,1);f.win.dispatchEvent(new Event('scroll'));f.stage.park();f.win.scrollY+=300;f.win.dispatchEvent(new Event('scroll'));f.stage.update({clipId:'next'});assert.equal(f.media.revealed,2)}finally{f.close()}});
test('a deliberate reader scroll during the gap prevents automatic navigation until explicit reveal',()=>{const f=fixture();try{f.stage.update({clipId:'first'});f.stage.park();f.win.dispatchEvent(new Event('wheel'));f.stage.update({clipId:'next'});assert.equal(f.media.revealed,1);f.stage.reveal();assert.equal(f.media.revealed,2)}finally{f.close()}});
test('unrecognised scroll moving an active clip out of view preserves the reader',()=>{const f=fixture();try{f.stage.update({clipId:'first'});f.win.dispatchEvent(new Event('scroll'));f.media.rect={top:-600,bottom:-100};f.win.scrollY+=200;f.win.dispatchEvent(new Event('scroll'));f.stage.update({clipId:'next'});assert.equal(f.media.revealed,1)}finally{f.close()}});
test('typing prevents a new clip moving the page or stealing focus',()=>{const f=fixture();try{const input={matches:()=>true};f.doc.activeElement=input;f.stage.update({clipId:'first'});assert.equal(f.media.revealed,0);assert.equal(f.doc.activeElement,input);f.doc.activeElement=null;f.stage.update({clipId:'first'});assert.equal(f.media.revealed,1)}finally{f.close()}});

test('a tall card does not cancel following while its media remains visible',()=>{const f=fixture();try{f.stage.update({clipId:'first'});f.win.dispatchEvent(new Event('scroll'));f.first.rect={top:-300,bottom:1500};f.media.rect={top:300,bottom:500};f.win.scrollY+=50;f.win.dispatchEvent(new Event('scroll'));f.stage.park();f.stage.update({clipId:'next'});assert.equal(f.media.revealed,2)}finally{f.close()}});
test('a queued reader scroll before a no-op update still cancels following',()=>{const f=fixture();try{f.stage.update({clipId:'first'});f.win.dispatchEvent(new Event('scroll'));f.media.rect={top:-600,bottom:-100};f.win.scrollY+=250;f.stage.update({clipId:'first'});f.win.dispatchEvent(new Event('scroll'));f.stage.park();f.stage.update({clipId:'next'});assert.equal(f.media.revealed,1)}finally{f.close()}});

for (const [edge, rect] of Object.entries({top:{top:-0.125,bottom:456.625},bottom:{top:355.703125,bottom:812.453125}})) {
 test(`fractional ${edge} layout overflow does not lose the next playing clip`,()=>{const f=fixture();try{
  f.stage.update({clipId:'first'});f.win.dispatchEvent(new Event('scroll'));
  f.media.rect=rect;f.win.scrollY+=24;f.win.dispatchEvent(new Event('scroll'));
  f.stage.park();f.stage.update({clipId:'next'});assert.equal(f.media.revealed,2);
 }finally{f.close()}});
 test(`owned ${edge} reveal scroll keeps following with a fractional edge`,()=>{const f=fixture();try{
  f.stage.update({clipId:'first'});f.media.rect=rect;f.win.dispatchEvent(new Event('scroll'));
  f.stage.park();f.stage.update({clipId:'next'});assert.equal(f.media.revealed,2);
 }finally{f.close()}});
}
test('larger unrecognised or assistive scroll still preserves reading intent',()=>{
 for(const rect of [{top:-1.01,bottom:455.74},{top:356.26,bottom:813.01}]){const f=fixture();try{
  f.stage.update({clipId:'first'});f.win.dispatchEvent(new Event('scroll'));
  f.media.rect=rect;f.win.scrollY+=24;f.win.dispatchEvent(new Event('scroll'));
  f.stage.park();f.stage.update({clipId:'next'});assert.equal(f.media.revealed,1);
 }finally{f.close()}}
});
test('wheel, touch and navigation keys stop following even at a fractional edge',()=>{
 for(const kind of ['wheel','touchmove','keydown']){const f=fixture();try{
  f.stage.update({clipId:'first'});f.win.dispatchEvent(new Event('scroll'));f.media.rect={top:-0.125,bottom:456.625};
  const event=new Event(kind);if(kind==='keydown')Object.defineProperty(event,'key',{value:'PageUp'});f.win.dispatchEvent(event);
  f.stage.park();f.stage.update({clipId:'next'});assert.equal(f.media.revealed,1);
 }finally{f.close()}}
});

import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const b=await build({entryPoints:['src/clip-card-stage.ts'],bundle:true,format:'esm',platform:'node',write:false});const {createClipCardStage}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
function fixture(onFollowingMediaChange){const previous=globalThis.Node;class Element extends EventTarget{parentElement=null;hidden=false;paused=false;ended=false;children=[];rect={top:1000,bottom:1500};revealed=0;classList={add(){},remove(){}};matches(){return false}contains(x){return x===this||this.children.includes(x)}append(x){x.parentElement=this;this.children.push(x)}getBoundingClientRect(){return this.rect}scrollIntoView(){this.revealed++;this.rect={top:20,bottom:520};win.scrollY+=100}}
 globalThis.Node=Element;const win=new EventTarget();win.scrollY=0;win.innerHeight=812;const doc=new EventTarget();doc.activeElement=null;doc.defaultView=win;const playback=new Element(),media=new Element(),parking=new Element(),timeline=new Element(),jump=new Element(),first=new Element(),next=new Element();playback.ownerDocument=timeline.ownerDocument=doc;let ready=true;const stage=createClipCardStage({playback,media,parking,timeline,jump,target:s=>s.clipId==='first'?first:next,ready:()=>ready,onFollowingMediaChange});return{stage,win,doc,timeline,first,next,media,set ready(v){ready=v},close(){globalThis.Node=previous}}}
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

test('same playing clip is revealed again after layout shifts without a scroll',()=>{const f=fixture();try{
 f.stage.update({clipId:'first'});f.win.dispatchEvent(new Event('scroll'));const before=f.win.scrollY;
 f.media.rect={top:-25,bottom:145};f.stage.update({clipId:'first'});
 assert.equal(f.media.revealed,2);assert(f.win.scrollY>before);
}finally{f.close()}});
test('same clip layout shift does not move a reader who is typing',()=>{const f=fixture();try{
 f.stage.update({clipId:'first'});f.win.dispatchEvent(new Event('scroll'));f.media.rect={top:-25,bottom:145};f.doc.activeElement={matches:()=>true};f.stage.update({clipId:'first'});assert.equal(f.media.revealed,1);
}finally{f.close()}});
test('same clip fractional edge within one pixel does not trigger repeated scrolling',()=>{const f=fixture();try{
 f.stage.update({clipId:'first'});f.win.dispatchEvent(new Event('scroll'));f.media.rect={top:-0.1875,bottom:145};f.stage.update({clipId:'first'});assert.equal(f.media.revealed,1);
}finally{f.close()}});

test('paused or ended player stays still on a layout shift until explicit reveal',()=>{for(const state of ['paused','ended']){const f=fixture();try{
 f.stage.update({clipId:'first'});f.win.dispatchEvent(new Event('scroll'));f.media[state]=true;f.media.rect={top:-25,bottom:145};f.stage.update({clipId:'first'});assert.equal(f.media.revealed,1);f.stage.reveal();assert.equal(f.media.revealed,2);
}finally{f.close()}}});
test('oversized or unmeasurable player does not oscillate on repeated updates',()=>{for(const rect of [{top:-25,bottom:790},{top:-25,bottom:-25},{top:NaN,bottom:100}]){const f=fixture();try{
 f.stage.update({clipId:'first'});f.win.dispatchEvent(new Event('scroll'));f.media.rect=rect;for(let i=0;i<5;i++)f.stage.update({clipId:'first'});assert.equal(f.media.revealed,1);
}finally{f.close()}}});
test('a player cannot fit when viewport is too short for the inset',()=>{const f=fixture();try{
 f.stage.update({clipId:'first'});f.win.dispatchEvent(new Event('scroll'));f.win.innerHeight=3;f.media.rect={top:-25,bottom:145};for(let i=0;i<5;i++)f.stage.update({clipId:'first'});assert.equal(f.media.revealed,1);
}finally{f.close()}});


test('anchoring follows the playing replay through incoming card and next selection',()=>{let active=false;const f=fixture(v=>active=v);try{
 f.stage.update({clipId:'first',replayId:'replay'});assert(active);f.win.dispatchEvent(new Event('scroll'));
 f.stage.update({clipId:'first',replayId:'replay'});assert(active);
 f.media.ended=true;f.media.dispatchEvent(new Event('ended'));assert(!active);f.stage.park();assert(!active);
 f.media.ended=false;f.stage.update({clipId:'next'});assert(active);assert.equal(f.media.revealed,2);
}finally{f.close()}});
test('media pause, end, emptied, park and clear restore anchoring',()=>{for(const action of ['pause','ended','emptied','park','clear']){let active=false;const f=fixture(v=>active=v);try{
 f.stage.update({clipId:'first'});assert(active);
 if(action==='park'||action==='clear')f.stage[action]();else{if(action==='pause')f.media.paused=true;if(action==='ended')f.media.ended=true;if(action==='emptied')f.ready=false;f.media.dispatchEvent(new Event(action))}
 assert.equal(active,false,action);
}finally{f.close()}}});
test('typing suspends anchoring and restores it after focus leaves without changing follow intent',async()=>{let active=false;const f=fixture(v=>active=v);try{
 f.stage.update({clipId:'first'});f.doc.activeElement={matches:()=>true};f.doc.dispatchEvent(new Event('focusin'));assert(!active);
 f.doc.activeElement=null;f.doc.dispatchEvent(new Event('focusout'));await Promise.resolve();assert(active);
}finally{f.close()}});
test('reader wheel, touch, key, focus and unexplained scroll restore anchoring',()=>{for(const kind of ['wheel','touchmove','keydown','focusin','scroll']){let active=false;const f=fixture(v=>active=v);try{
 f.stage.update({clipId:'first'});f.win.dispatchEvent(new Event('scroll'));assert(active);
 if(kind==='focusin')f.timeline.dispatchEvent(new Event('focusin'));else if(kind==='scroll'){f.media.rect={top:-50,bottom:450};f.win.scrollY+=100;f.win.dispatchEvent(new Event('scroll'))}else {const e=new Event(kind);if(kind==='keydown')Object.defineProperty(e,'key',{value:'PageDown'});f.win.dispatchEvent(e)}
 assert.equal(active,false,kind);f.stage.park();f.stage.update({clipId:'next'});assert.equal(active,false,kind);
}finally{f.close()}}});

test('media error releases anchoring and stale playback events cannot reacquire it',()=>{let active=false;const f=fixture(v=>active=v);try{
 f.stage.update({clipId:'first'});assert(active);f.media.error={code:3};f.media.dispatchEvent(new Event('error'));assert(!active);
 for(const type of ['play','playing']){f.media.dispatchEvent(new Event(type));assert(!active,type)}
}finally{f.close()}});

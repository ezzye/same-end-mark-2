import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const b=await build({entryPoints:['src/timeline-scroll-anchor.ts'],bundle:true,format:'esm',platform:'node',write:false});const {captureTimelineScroll,restoreTimelineScroll,scrollTimelineLatest}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
function fixture({surface='document',following=false,focus=false,atBottom=false}={}){
 let y=100,growth=0,scrollCalls=0;const panel={classList:{contains:()=>following}},viewport={innerHeight:600,get scrollY(){return y},scrollBy(_x,delta){scrollCalls++;y+=delta},getComputedStyle:()=>({overflowY:surface==='document'?'visible':'auto'})};
 const doc={defaultView:viewport,body:{},documentElement:{},activeElement:null};
 const container={ownerDocument:doc,scrollHeight:surface==='document'?800:1000,clientHeight:surface==='document'?800:400,scrollTop:surface==='document'?0:(atBottom?600:100),closest:()=>panel,getBoundingClientRect(){return {top:surface==='document'?-y:0,bottom:surface==='document'?(atBottom?590:1000)+growth-y+100:400,height:surface==='document'?800+growth:400}}};
 const pos=(top,height)=>({isConnected:true,getBoundingClientRect(){const offset=surface==='document'?y:container.scrollTop;return {top:top+growth-offset,bottom:top+growth-offset+height,height}}});
 const above={isConnected:true,getBoundingClientRect(){const offset=surface==='document'?y:container.scrollTop;return {top:-offset,bottom:(surface==='element'?260:300)+growth-offset,height:(surface==='element'?260:300)+growth}}},marker=pos(surface==='element'?280:450,80),input=pos(500,40);if(focus)doc.activeElement=input;
 return {container,viewport,above,marker,input,set growth(n){growth=n},set y(n){y=n},get y(){return y},get calls(){return scrollCalls},set following(v){following=v}};
}
test('document scroll preserves a visible card when earlier passage grows or is corrected',()=>{for(const added of [true,false]){const f=fixture(),s=captureTimelineScroll(f.container,[f.above,f.marker]),before=f.marker.getBoundingClientRect().top;f.growth=120;restoreTimelineScroll(s,added,true);assert.equal(f.marker.getBoundingClientRect().top,before);assert.equal(f.y,220);}});
test('focused composer stays put during growth and correction',()=>{const f=fixture({focus:true}),s=captureTimelineScroll(f.container,[f.above,f.marker]),before=f.input.getBoundingClientRect().top;f.growth=80;restoreTimelineScroll(s,true,false);assert.equal(f.input.getBoundingClientRect().top,before)});
test('media following and intervening scroll input are never counteracted',()=>{const f=fixture({following:true}),s=captureTimelineScroll(f.container,[f.above,f.marker]);f.growth=80;restoreTimelineScroll(s,true,true);assert.equal(f.calls,0);const g=fixture(),v=captureTimelineScroll(g.container,[g.above,g.marker]);g.growth=80;g.y+=30;restoreTimelineScroll(v,true,true);assert.equal(g.calls,0)});
test('actual inner scrolling surface compensates without moving the window',()=>{const f=fixture({surface:'element'}),s=captureTimelineScroll(f.container,[f.above,f.marker]);f.growth=80;restoreTimelineScroll(s,false,true);assert.equal(f.container.scrollTop,180);assert.equal(f.calls,0)});
test('document bottom follows new content, while a reader remains anchored',()=>{const f=fixture({atBottom:true}),s=captureTimelineScroll(f.container,[f.above,f.marker]);f.growth=100;restoreTimelineScroll(s,true,false);assert.equal(f.y,190);const g=fixture({atBottom:true}),v=captureTimelineScroll(g.container,[g.above,g.marker]),before=g.marker.getBoundingClientRect().top;g.growth=100;restoreTimelineScroll(v,true,true);assert.equal(g.marker.getBoundingClientRect().top,before)});

test('Latest moves the document or nested timeline using its actual surface',()=>{
 const doc=fixture();doc.container.lastElementChild={scrollIntoView(){doc.y=640}};const a=scrollTimelineLatest(doc.container);assert.equal(doc.y,640);assert.deepEqual(a,{surface:'document',position:640});
 const inner=fixture({surface:'element'});const b=scrollTimelineLatest(inner.container);assert.equal(inner.container.scrollTop,inner.container.scrollHeight);assert.deepEqual(b,{surface:'element',position:inner.container.scrollTop});assert.equal(inner.calls,0);
});
test('reader intent wins over a still-focused composer; renewed typing restores composer anchoring',()=>{
 for(const surface of ['document','element']){
  const f=fixture({surface,focus:true});let extra=0;
  f.input.getBoundingClientRect=()=>{const offset=surface==='document'?f.viewport.scrollY:f.container.scrollTop;return {top:500+extra-offset,bottom:540+extra-offset,height:40}};
  const markerBefore=f.marker.getBoundingClientRect().top;
  const reading=captureTimelineScroll(f.container,[f.above,f.marker],true);extra=120;restoreTimelineScroll(reading,true,true);
  assert.equal(f.marker.getBoundingClientRect().top,markerBefore,surface);
  const inputBefore=f.input.getBoundingClientRect().top;
  const typing=captureTimelineScroll(f.container,[f.above,f.marker],false);extra+=80;restoreTimelineScroll(typing,true,true);
  assert.equal(f.input.getBoundingClientRect().top,inputBefore,surface);
 }
});

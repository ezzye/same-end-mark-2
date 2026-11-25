import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const b=await build({entryPoints:['src/timeline-scroll-anchor.ts'],bundle:true,format:'esm',platform:'node',write:false});const {captureTimelineScroll,restoreTimelineScroll,scrollTimelineLatest,captureExplicitLayoutAnchor,captureSharedReplyAnchor}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
function fixture({surface='document',following=false,focus=false,atBottom=false,smooth=false}={}){
 let y=100,growth=0,scrollCalls=0;const scrollRequests=[];const panel={classList:{contains:()=>following}},viewport={innerHeight:600,scrollX:0,get scrollY(){return y},scrollTo(options){scrollCalls++;scrollRequests.push(options);if(!smooth||options?.behavior==='instant')y=options.top},scrollBy(options,delta){scrollCalls++;scrollRequests.push(options);if(!smooth||options?.behavior==='instant')y+=typeof options==='object'?options.top:delta},getComputedStyle:()=>({overflowY:surface==='document'?'visible':'auto',scrollBehavior:smooth?'smooth':'auto'})};
 const doc={defaultView:viewport,body:{},documentElement:{},activeElement:null};
 const container={ownerDocument:doc,scrollHeight:surface==='document'?800:1000,clientHeight:surface==='document'?800:400,scrollTop:surface==='document'?0:(atBottom?600:100),closest:()=>panel,getBoundingClientRect(){return {top:surface==='document'?-y:0,bottom:surface==='document'?(atBottom?590:1000)+growth-y+100:400,height:surface==='document'?800+growth:400}}};
 const pos=(top,height)=>({isConnected:true,getBoundingClientRect(){const offset=surface==='document'?y:container.scrollTop;return {top:top+growth-offset,bottom:top+growth-offset+height,height}}});
 const above={isConnected:true,getBoundingClientRect(){const offset=surface==='document'?y:container.scrollTop;return {top:-offset,bottom:(surface==='element'?260:300)+growth-offset,height:(surface==='element'?260:300)+growth}}},marker=pos(surface==='element'?280:450,80),input=pos(500,40);if(focus)doc.activeElement=input;
 return {container,viewport,above,marker,input,set growth(n){growth=n},set y(n){y=n},get y(){return y},get calls(){return scrollCalls},scrollRequests,set following(v){following=v}};
}
test('document scroll preserves a visible card when earlier passage grows or is corrected',()=>{for(const added of [true,false]){const f=fixture(),s=captureTimelineScroll(f.container,[f.above,f.marker]),before=f.marker.getBoundingClientRect().top;f.growth=120;restoreTimelineScroll(s,added,true);assert.equal(f.marker.getBoundingClientRect().top,before);assert.equal(f.y,220);}});
test('a floating Latest hit at the centre never becomes the reader content anchor',()=>{
 const f=fixture(),doc=f.container.ownerDocument,pill={isConnected:true,dataset:{floating:'true'},matches:()=>false,getBoundingClientRect:()=>({top:280,bottom:324,height:44,left:162,right:378})};
 f.viewport.innerWidth=390;f.viewport.getComputedStyle=e=>e===pill?{position:'fixed'}:{overflowY:'visible'};doc.getElementById=id=>id==='timeline-latest'?pill:null;doc.elementFromPoint=()=>pill;f.container.closest=()=>({classList:{contains:()=>false},contains:()=>true});f.container.contains=()=>false;
 const before=f.marker.getBoundingClientRect().top,snapshot=captureTimelineScroll(f.container,[f.above,f.marker],true);assert.equal(snapshot.anchor,f.marker);assert.equal(snapshot.anchorFromCentre,false);f.growth=100;restoreTimelineScroll(snapshot,false,true);assert.equal(f.marker.getBoundingClientRect().top,before);
});
test('a retry control about to disappear leaves the visible passage as the anchor',()=>{
 for(const preferReader of [false,true]){
  const f=fixture({focus:true}),doc=f.container.ownerDocument;
  const retry={contains:node=>node===f.input};
  doc.elementFromPoint=()=>f.input;
  const snapshot=captureTimelineScroll(f.container,[f.marker],preferReader,'start',retry);
  assert.equal(snapshot.anchor,f.marker);
  const before=f.marker.getBoundingClientRect().top;
  f.growth=-58;
  restoreTimelineScroll(snapshot,false,true);
  assert.equal(f.marker.getBoundingClientRect().top,before);
 }
});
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


test('centre hit chooses an external reader and compensates its real position',()=>{
 const f=fixture();let growth=0;const doc=f.container.ownerDocument,panel={classList:{contains:()=>false},contains:e=>e===external||e===f.marker};f.container.closest=()=>panel;f.container.contains=()=>false;f.viewport.innerWidth=390;
 const external={isConnected:true,getBoundingClientRect:()=>({top:380+growth-f.y,bottom:430+growth-f.y,height:50}),matches:()=>false};doc.elementFromPoint=()=>external;
 f.above.contains=f.marker.contains=()=>false;const snap=captureTimelineScroll(f.container,[f.above,f.marker],true);assert.equal(snap.anchor,external);assert.equal(snap.anchorFromCentre,true);const before=external.getBoundingClientRect().top;growth=120;restoreTimelineScroll(snap,true,true);assert.equal(external.getBoundingClientRect().top,before);
});
test('centre hit in a card chooses its keyed row, not a different visible row',()=>{
 const f=fixture(),doc=f.container.ownerDocument,child={},panel={classList:{contains:()=>false},contains:()=>true};f.container.closest=()=>panel;f.container.contains=()=>true;f.viewport.innerWidth=390;f.marker.getBoundingClientRect=()=>({top:250,bottom:350,height:100});f.marker.contains=x=>x===child;f.above.contains=()=>false;doc.elementFromPoint=()=>child;
 const snap=captureTimelineScroll(f.container,[f.above,f.marker],true);assert.equal(snap.anchor,f.marker);assert.equal(snap.anchorFromCentre,true);
});
test('gaps and overlays do not adopt an incidental off-centre card',()=>{
 for(const hit of [null,{matches:()=>true},{matches:()=>false}]){const f=fixture(),doc=f.container.ownerDocument,panel={classList:{contains:()=>false},contains:e=>e!==hit||e?.matches?.()===true};f.container.closest=()=>panel;f.container.contains=()=>false;f.viewport.innerWidth=390;doc.elementFromPoint=()=>hit;f.above.contains=f.marker.contains=()=>false;const snap=captureTimelineScroll(f.container,[f.above,f.marker],true);assert.equal(snap.anchor,undefined);assert.equal(snap.anchorFromCentre,false)}
});
test('a visible retained card keeps the reading position while hit testing skips its inert controls',()=>{
 const f=fixture(),doc=f.container.ownerDocument,rect=f.marker.getBoundingClientRect;
 f.viewport.innerWidth=390;
 f.container.closest=()=>({classList:{contains:()=>false},contains:()=>true});
 f.container.matches=selector=>selector.includes('#room-timeline');
 f.container.contains=node=>node===f.container||node===f.marker;
 f.marker.getBoundingClientRect=()=>{
  const box=rect();
  return {...box,top:box.top-90,bottom:box.bottom-90,left:20,right:370};
 };
 f.marker.hasAttribute=name=>name==='inert';
 f.marker.contains=f.above.contains=()=>false;
 doc.elementFromPoint=()=>f.container;
 const before=f.marker.getBoundingClientRect().top;
 const snapshot=captureTimelineScroll(f.container,[f.above,f.marker],true,'start');
 assert.equal(snapshot.anchor,f.marker);
 assert.equal(snapshot.anchorFromCentre,true);
 f.growth=150;
 restoreTimelineScroll(snapshot,true,true);
 assert.equal(f.marker.getBoundingClientRect().top,before);
});
test('nested surface does not adopt a connected external element or move to preserve it',()=>{
 const f=fixture({surface:'element'}),doc=f.container.ownerDocument,panel={classList:{contains:()=>false},contains:()=>true};f.container.closest=()=>panel;f.container.contains=()=>false;f.viewport.innerWidth=390;let point;const external={isConnected:true,matches:()=>false,getBoundingClientRect:()=>({top:150,bottom:250,height:100})};doc.elementFromPoint=(x,y)=>(point=[x,y],external);f.marker.contains=f.above.contains=()=>false;const snap=captureTimelineScroll(f.container,[f.marker],true);assert.deepEqual(point,[195,200]);assert.equal(snap.anchor,undefined);assert.equal(snap.anchorFromCentre,false);f.growth=100;restoreTimelineScroll(snap,false,true);assert.equal(f.container.scrollTop,100);assert.equal(f.calls,0);
});
test('a removed document reader never causes a restore',()=>{
 const f=fixture(),doc=f.container.ownerDocument,panel={classList:{contains:()=>false},contains:()=>true};f.container.closest=()=>panel;f.container.contains=()=>false;f.viewport.innerWidth=390;const external={isConnected:true,matches:()=>false,getBoundingClientRect:()=>({top:250,bottom:350,height:100})};doc.elementFromPoint=()=>external;f.marker.contains=f.above.contains=()=>false;const snap=captureTimelineScroll(f.container,[f.marker],true);assert.equal(snap.anchor,external);external.isConnected=false;f.growth=100;restoreTimelineScroll(snap,false,true);assert.equal(f.y,100);assert.equal(f.calls,0);
});
test('focus remains the fallback when centre has no eligible reader',()=>{const f=fixture({focus:true}),doc=f.container.ownerDocument;f.viewport.innerWidth=390;f.container.contains=()=>false;doc.elementFromPoint=()=>null;f.marker.contains=f.above.contains=()=>false;const s=captureTimelineScroll(f.container,[f.marker],true);assert.equal(s.anchor,f.input);assert.equal(s.anchorFromCentre,false)});

test('explicit anchor outside nested scroll content follows document reflow, not nested scroll; user input and removal win',()=>{
 for(const surface of ['document','element']){const f=fixture({surface}),anchor={isConnected:true,getBoundingClientRect(){return {top:300+growth-f.y,height:40,bottom:340+growth-f.y}}};let growth=0;const prior=f.container.scrollTop,restore=captureExplicitLayoutAnchor(f.container,anchor),top=anchor.getBoundingClientRect().top;growth=80;restore();assert.equal(anchor.getBoundingClientRect().top,top);assert.equal(f.container.scrollTop,prior);const moved=captureExplicitLayoutAnchor(f.container,anchor);growth+=40;f.y+=20;const calls=f.calls;moved();assert.equal(f.calls,calls,'intervening input must win');const removed=captureExplicitLayoutAnchor(f.container,anchor);growth+=40;anchor.isConnected=false;removed();assert.equal(f.calls,calls,'removed target must not move the page');}
});

test('start snapshots use the 24px tolerance on the real surface and retain end as the default',()=>{
 for(const surface of ['document','element']){
  const f=fixture({surface});
  assert.equal(captureTimelineScroll(f.container,[]).edge,'end');
  if(surface==='document')f.y=24;else f.container.scrollTop=24;
  const near=captureTimelineScroll(f.container,[],false,'start');assert.equal(near.edge,'start');assert.equal(near.atStart,true,surface);
  if(surface==='document')f.y=25;else f.container.scrollTop=25;
  assert.equal(captureTimelineScroll(f.container,[],false,'start').atStart,false,surface);
 }
 const f=fixture(),score={contains:()=>false,getBoundingClientRect:()=>({top:0,bottom:80,height:80})};let top=56;
 f.container.ownerDocument.getElementById=id=>id==='scoreboard'?score:null;
 f.viewport.getComputedStyle=node=>node===score?{position:'sticky'}:{overflowY:'visible'};
 f.container.getBoundingClientRect=()=>({top,bottom:1000,height:944});
 assert.equal(captureTimelineScroll(f.container,[],false,'start').atStart,true,'sticky scoreboard defines the readable top');
 top=55;assert.equal(captureTimelineScroll(f.container,[],false,'start').atStart,false);
});

test('new rows at the start stay visible without jumping the document past the room controls',()=>{
 const f=fixture();f.y=0;
 const snapshot=captureTimelineScroll(f.container,[f.marker],false,'start');f.growth=120;restoreTimelineScroll(snapshot,true,false);
 assert.equal(f.y,0);assert.equal(f.calls,0);assert.equal(f.marker.getBoundingClientRect().top,570,'older row moves down to make room for the new row');
 const inner=fixture({surface:'element'});inner.container.scrollTop=24;
 const nested=captureTimelineScroll(inner.container,[inner.marker],false,'start');inner.growth=120;restoreTimelineScroll(nested,true,false);
 assert.equal(inner.container.scrollTop,0);assert.equal(inner.y,100);assert.equal(inner.calls,0);
});

test('a reader away from the start keeps the same row even without a recent input flag',()=>{
 for(const surface of ['document','element']){
  const f=fixture({surface}),before=f.marker.getBoundingClientRect().top,snapshot=captureTimelineScroll(f.container,[f.marker],false,'start');
  assert.equal(snapshot.atStart,false);f.growth=120;restoreTimelineScroll(snapshot,true,false);
  assert.equal(f.marker.getBoundingClientRect().top,before,surface);
 }
});

test('reading, typing and corrections preserve the visible row even at the start',()=>{
 for(const surface of ['document','element'])for(const intent of ['reading','typing','correction']){
  const f=fixture({surface});if(surface==='document')f.y=0;else f.container.scrollTop=0;
  if(intent==='typing')f.container.ownerDocument.activeElement=f.marker;
  const before=f.marker.getBoundingClientRect().top,snapshot=captureTimelineScroll(f.container,[f.marker],intent==='reading','start');
  assert.equal(snapshot.atStart,true);assert.equal(snapshot.focused,intent==='typing');
  f.growth=80;restoreTimelineScroll(snapshot,intent!=='correction',intent==='reading');
  assert.equal(f.marker.getBoundingClientRect().top,before,`${surface}: ${intent}`);
 }
});

test('start following still respects an intervening scroll and active media following',()=>{
 for(const following of [true,false]){
  const f=fixture({following});f.y=0;const snapshot=captureTimelineScroll(f.container,[f.marker],false,'start');f.growth=120;
  if(!following)f.y=30;
  restoreTimelineScroll(snapshot,true,false);assert.equal(f.y,following?0:30);assert.equal(f.calls,0);
 }
});

test('start Latest targets the first row and corrects its position below a sticky scoreboard',()=>{
 const f=fixture(),score={contains:()=>false,getBoundingClientRect:()=>({top:0,bottom:60,height:60})};let requested;
 f.container.ownerDocument.getElementById=id=>id==='scoreboard'?score:null;
 f.viewport.getComputedStyle=node=>node===score?{position:'sticky'}:{overflowY:'visible'};
 f.container.firstElementChild={scrollIntoView(options){requested=options;f.y=200},getBoundingClientRect:()=>({top:200-f.y,bottom:280-f.y,height:80})};
 f.container.lastElementChild={scrollIntoView(){assert.fail('oldest row must not be selected')}};
 assert.deepEqual(scrollTimelineLatest(f.container,'start'),{surface:'document',position:140});
 assert.deepEqual(requested,{block:'start',behavior:'instant'});assert.equal(f.container.firstElementChild.getBoundingClientRect().top,60);
 const inner=fixture({surface:'element'});
 inner.container.firstElementChild={getBoundingClientRect:()=>({top:-inner.container.scrollTop,bottom:80-inner.container.scrollTop,height:80}),scrollIntoView(){assert.fail('nested Latest must not scroll the outer document')}};
 assert.deepEqual(scrollTimelineLatest(inner.container,'start'),{surface:'element',position:0});assert.equal(inner.calls,0);assert.equal(inner.y,100);
});

test('an explicit playing row inside a nested timeline preserves its screen position on that surface',()=>{
 const f=fixture({surface:'element'});f.container.contains=node=>node===f.marker;
 const before=f.marker.getBoundingClientRect().top,restore=captureExplicitLayoutAnchor(f.container,f.marker);f.growth=120;restore();
 assert.equal(f.marker.getBoundingClientRect().top,before);assert.equal(f.container.scrollTop,220);assert.equal(f.y,100);assert.equal(f.calls,0);
 const pending=captureExplicitLayoutAnchor(f.container,f.marker);f.growth=200;f.container.scrollTop+=20;pending();
 assert.equal(f.container.scrollTop,240,'intervening nested scrolling wins');assert.equal(f.calls,0);
});

test('explicit anchors never compensate across fullscreen or after their container disconnects',()=>{
 for(const reason of ['already fullscreen','entered fullscreen','left fullscreen','disconnected container','removed player']){
  const f=fixture({surface:'element'}),doc=f.container.ownerDocument;f.container.contains=node=>node===f.marker;
  if(reason==='already fullscreen'||reason==='left fullscreen')doc.fullscreenElement=f.marker;
  const restore=captureExplicitLayoutAnchor(f.container,f.marker);f.growth=80;
  if(reason==='entered fullscreen')doc.fullscreenElement=f.marker;
  if(reason==='left fullscreen')doc.fullscreenElement=null;
  if(reason==='disconnected container')f.container.isConnected=false;
  if(reason==='removed player')f.marker.isConnected=false;
  restore();assert.equal(f.container.scrollTop,100,reason);assert.equal(f.calls,0,reason);
 }
});


test('document compensation and explicit anchors finish synchronously under smooth page navigation',()=>{
 for(const explicit of [false,true]){
  const f=fixture({smooth:true});
  const before=f.marker.getBoundingClientRect().top;
  const restore=explicit?captureExplicitLayoutAnchor(f.container,f.marker):(()=>{const snapshot=captureTimelineScroll(f.container,[f.marker],false,'start');return ()=>restoreTimelineScroll(snapshot,true,true)})();
  f.growth=120;const position=restore();
  assert.equal(f.marker.getBoundingClientRect().top,before,'compensation must not be queued as a smooth animation');
  assert.equal(position,220,'the returned position must already describe the completed correction');
  assert.deepEqual(f.scrollRequests,[{left:0,top:explicit?120:220,behavior:'instant'}]);
 }
});

test('Latest settles before measuring scoreboard correction even when navigation defaults to smooth',()=>{
 const f=fixture({smooth:true}),score={contains:()=>false,getBoundingClientRect:()=>({top:0,bottom:60,height:60})};let requested;
 f.container.ownerDocument.getElementById=id=>id==='scoreboard'?score:null;
 f.viewport.getComputedStyle=node=>node===score?{position:'sticky'}:{overflowY:'visible',scrollBehavior:'smooth'};
 f.container.firstElementChild={scrollIntoView(options){requested=options;if(options.behavior==='instant')f.y=200},getBoundingClientRect:()=>({top:200-f.y,bottom:280-f.y,height:80})};
 assert.deepEqual(scrollTimelineLatest(f.container,'start'),{surface:'document',position:140});
 assert.deepEqual(requested,{block:'start',behavior:'instant'});
 assert.deepEqual(f.scrollRequests,[{left:0,top:-60,behavior:'instant'}]);
 assert.equal(f.container.firstElementChild.getBoundingClientRect().top,60);
});

test('reader hit testing uses the visible timeline column rather than the window centre',()=>{
 const f=fixture(),doc=f.container.ownerDocument;f.viewport.innerWidth=1200;let point;
 f.container.getBoundingClientRect=()=>({left:400,right:1000,top:0,bottom:1000,height:1000});
 f.container.closest=()=>({classList:{contains:()=>false},contains:()=>true});f.container.contains=node=>node===f.marker;
 f.marker.getBoundingClientRect=()=>({left:400,right:1000,top:250,bottom:350,height:100,width:600});
 f.marker.contains=f.above.contains=()=>false;doc.elementFromPoint=(x,y)=>{point=[x,y];return x===700?f.marker:null};
 const snapshot=captureTimelineScroll(f.container,[f.above,f.marker],true,'start');
 assert.deepEqual(point,[700,300]);assert.equal(snapshot.anchor,f.marker);assert.equal(snapshot.anchorFromCentre,true);
});

test('wheel reader intent preserves the nearby visible row when focused floating Latest sits over a centre gap',()=>{
 // The timeline calls capture with preferReaderAnchor=true after a wheel. This
 // unit fixture models that resulting state; it does not dispatch a trusted DOM event.
 const f=fixture(),doc=f.container.ownerDocument;
 const latest={isConnected:true,dataset:{floating:'true'},matches:()=>false,contains:()=>false,getBoundingClientRect:()=>({top:520,bottom:564,height:44,left:90,right:300})};
 const panel={classList:{contains:()=>false},contains:node=>node===f.container||node===f.marker||node===f.above};
 f.viewport.innerWidth=390;f.viewport.getComputedStyle=node=>node===latest?{position:'fixed'}:{overflowY:'visible'};
 f.container.closest=()=>panel;f.container.contains=node=>node===f.marker||node===f.above;f.container.matches=selector=>selector.includes('#room-timeline');
 f.marker.contains=f.above.contains=()=>false;doc.activeElement=latest;doc.getElementById=id=>id==='timeline-latest'?latest:null;
 let centreHit;doc.elementFromPoint=(x,y)=>(centreHit={x,y},f.container);
 const before=f.marker.getBoundingClientRect().top;
 // The structural timeline occupies the empty centre; the row is visible below it.
 const snapshot=captureTimelineScroll(f.container,[f.above,f.marker],true,'start');
 assert.deepEqual(centreHit,{x:195,y:300});assert(before>centreHit.y&&before<600);
 assert.equal(snapshot.anchor,f.marker,'a stale focused floating control must not replace the visible reader after wheel intent');
 f.growth=414;restoreTimelineScroll(snapshot,true,true);
 assert.equal(f.marker.getBoundingClientRect().top,before,'new replay above the reader must preserve its position');
});

test('selected reply replacement keeps its exact position on either scroll surface and yields to movement',()=>{
 for(const surface of ['document','element']){
  const f=fixture({surface}),before=f.marker.getBoundingClientRect().top,restore=captureSharedReplyAnchor(f.container,f.marker);assert.ok(restore);
  f.growth=120;const replacement={isConnected:true,getBoundingClientRect:()=>f.marker.getBoundingClientRect()};restore(replacement);assert.equal(replacement.getBoundingClientRect().top,before);
  const next=captureSharedReplyAnchor(f.container,replacement);f.growth+=50;if(surface==='document')f.y+=20;else f.container.scrollTop+=20;const prior=surface==='document'?f.y:f.container.scrollTop;next(replacement);assert.equal(surface==='document'?f.y:f.container.scrollTop,prior);
 }
});


test('keyboard-panned Safari restores from visual page position, not layout scroll offset',()=>{
 const f=fixture();f.y=502;f.viewport.visualViewport={offsetTop:337,height:377,width:390,offsetLeft:0};
 // Model the observed jump if a relative correction uses the layout offset.
 f.viewport.scrollBy=options=>{f.y=f.y-337+options.top};
 let growth=0;f.marker.getBoundingClientRect=()=>({top:759+growth-f.y,bottom:941+growth-f.y,height:182});
 const before=f.marker.getBoundingClientRect().top,snapshot=captureTimelineScroll(f.container,[f.marker],false,'start');
 growth=119;restoreTimelineScroll(snapshot,true,true);
 assert.equal(f.y,621);assert.equal(f.marker.getBoundingClientRect().top,before);
 assert.deepEqual(f.scrollRequests,[{left:0,top:621,behavior:'instant'}]);
});

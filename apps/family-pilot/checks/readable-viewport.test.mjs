import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const b=await build({stdin:{contents:"export * from './src/readable-viewport';export {createRoomComposerLayout,streamControlsPlacement} from './src/room-composer-layout';",resolveDir:process.cwd(),sourcefile:'readable-viewport-test.ts',loader:'ts'},bundle:true,format:'esm',platform:'node',write:false});const {readableViewport,correctReadableScroll,visibleMediaFraction,createRoomComposerLayout,streamControlsPlacement}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
function fixture({sticky=true,scoreTop=0,scoreHeight=80,nested=false,smooth=false}={}){let y=0;const scrollRequests=[];const score={getBoundingClientRect:()=>({top:scoreTop,bottom:scoreTop+scoreHeight,height:scoreHeight})},view={innerHeight:800,getComputedStyle:el=>el===score?{position:sticky?'sticky':'static'}:{overflowY:nested?'auto':'visible',scrollBehavior:smooth?'smooth':'auto'},scrollBy(options,d){scrollRequests.push(options);if(!smooth||options?.behavior==='instant')y+=typeof options==='object'?options.top:d}},doc={defaultView:view,getElementById:()=>score},container={ownerDocument:doc,scrollHeight:1000,clientHeight:400,scrollTop:0,getBoundingClientRect:()=>({top:40,bottom:440})};return{container,view,scrollRequests,get y(){return y}}}
test('only a stuck, visible scoreboard reduces the readable height',()=>{for(const options of [{sticky:false},{scoreTop:30},{scoreHeight:0}])assert.equal(readableViewport(fixture(options).container).top,0);for(const height of [40,150,900]){const v=readableViewport(fixture({scoreHeight:height}).container);assert.equal(v.top,Math.min(height,800));assert.equal(v.height,800-v.top)}});
test('nested surface is intersected and correction uses that surface',()=>{const f=fixture({nested:true,scoreHeight:100}),b=readableViewport(f.container);assert.deepEqual([b.top,b.bottom,b.height],[100,440,340]);correctReadableScroll(f.container,{getBoundingClientRect:()=>({top:70-f.container.scrollTop,bottom:200-f.container.scrollTop})});assert.equal(f.container.scrollTop,-30);assert.equal(f.y,0)});
test('one-pixel tolerance and oversized targets do not jitter',()=>{const f=fixture();correctReadableScroll(f.container,{getBoundingClientRect:()=>({top:79.5,bottom:300})});assert.equal(f.y,0);correctReadableScroll(f.container,{getBoundingClientRect:()=>({top:10-f.y,bottom:900-f.y})});assert.equal(f.y,-70);correctReadableScroll(f.container,{getBoundingClientRect:()=>({top:80,bottom:970})});assert.equal(f.y,-70)});

test('a second measurement handles a scoreboard that becomes stuck during the first correction',()=>{let y=0;const score={getBoundingClientRect:()=>({top:y<=-50?0:20,bottom:y<=-50?80:100,height:80})},view={innerHeight:800,getComputedStyle:e=>e===score?{position:'sticky'}:{overflowY:'visible'},scrollBy(options,d){y+=typeof options==='object'?options.top:d}},container={ownerDocument:{defaultView:view,getElementById:()=>score},scrollHeight:1000,clientHeight:1000},target={getBoundingClientRect:()=>({top:-100-y,bottom:100-y})};correctReadableScroll(container,target);assert.equal(y,-180);assert.equal(target.getBoundingClientRect().top,80)});

test('floating Latest is a local obstruction and remains a valid focus target',()=>{
 const score={getBoundingClientRect:()=>({top:0,bottom:80,height:80})},button={dataset:{floating:'true'},getBoundingClientRect:()=>({top:710,bottom:760,height:50,left:200,right:390})},view={innerWidth:390,innerHeight:800,getComputedStyle:e=>e===score?{position:'sticky'}:e===button?{position:'fixed'}:{overflowY:'visible'},scrollBy(){}},container={ownerDocument:{defaultView:view,getElementById:id=>id==='scoreboard'?score:id==='timeline-latest'?button:null},scrollHeight:1000,clientHeight:1000};assert.equal(readableViewport(container).bottom,800);assert.equal(readableViewport(container).occlusions.length,1);assert.equal(readableViewport(container,true,button).occlusions.length,0);button.dataset.floating=undefined;assert.equal(readableViewport(container).occlusions.length,0);
});

test('a hidden or horizontally separate floating control does not obscure the stream or target',()=>{
 let left=900,display='block';const pill={dataset:{floating:'true'},getBoundingClientRect:()=>({top:710,bottom:760,height:50,left,right:left+120})},view={innerWidth:500,innerHeight:800,getComputedStyle:e=>e===pill?{position:'fixed',display,visibility:'visible',opacity:'1'}:{overflowY:'visible'},scrollBy(){}},container={ownerDocument:{defaultView:view,getElementById:id=>id==='timeline-latest'?pill:null},scrollHeight:1000,clientHeight:1000,getBoundingClientRect:()=>({left:0,right:500,top:0,bottom:900})},target={getBoundingClientRect:()=>({left:0,right:200,top:100,bottom:200})};assert.equal(readableViewport(container).occlusions.length,0);left=300;assert.equal(readableViewport(container).bottom,800);assert.equal(readableViewport(container).occlusions.length,1);assert.equal(visibleMediaFraction(target.getBoundingClientRect(),readableViewport(container)),1);display='none';assert.equal(readableViewport(container).occlusions.length,0);
});


test('readable correction finishes immediately despite a smooth root scrolling policy',()=>{
 const f=fixture({smooth:true});
 const target={getBoundingClientRect:()=>({top:10-f.y,bottom:210-f.y,height:200})};
 correctReadableScroll(f.container,target);
 assert.equal(f.y,-70,'the geometry recheck must observe a completed correction');
 assert.equal(target.getBoundingClientRect().top,80);
 assert.deepEqual(f.scrollRequests,[{left:0,top:-70,behavior:'instant'}]);
});

function composerFixture({sidebar=false,pinned=true,visualTop=0,visualHeight=800,nested=false,partial=false}={}){
 let y=0,display='block';
 const input={},composer={contains:node=>node===input,getBoundingClientRect:()=>({top:pinned?visualTop+40:visualTop+200,bottom:(pinned?visualTop+40:visualTop+200)+100,left:sidebar?0:partial?250:0,right:sidebar?180:390,width:sidebar?180:partial?140:390,height:100})};
 const view={innerWidth:390,innerHeight:800,visualViewport:{offsetTop:visualTop,offsetLeft:0,height:visualHeight,width:390},getComputedStyle:node=>node===composer?{position:'sticky',top:(visualTop+40)+'px',display,visibility:'visible',opacity:'1'}:{overflowY:nested?'auto':'visible'},scrollBy:options=>{y+=options.top}};
 const container={ownerDocument:{defaultView:view,getElementById:id=>id==='room-composer'?composer:null},scrollHeight:1200,clientHeight:nested?300:1200,scrollTop:0,getBoundingClientRect:()=>({top:visualTop+20,bottom:visualTop+500,left:sidebar?200:0,right:390,width:sidebar?190:390,height:480})};
 return {container,view,composer,input,get y(){return y},hide(){display='none'}};
}

test('only the stuck composer spanning the stream reduces its readable top; desktop sidebar and in-flow editor do not',()=>{
 const mobile=composerFixture();assert.deepEqual([readableViewport(mobile.container).top,readableViewport(mobile.container).bottom],[140,800]);
 const sidebar=composerFixture({sidebar:true});assert.equal(readableViewport(sidebar.container).top,0);assert.equal(readableViewport(sidebar.container).occlusions.length,0);
 const flowing=composerFixture({pinned:false});assert.equal(readableViewport(flowing.container).top,0);
 mobile.hide();assert.equal(readableViewport(mobile.container).top,0);
});

test('the composer remains its own valid focus target while a partial overlay stays local',()=>{
 const f=composerFixture();assert.equal(readableViewport(f.container,false,f.input).top,0);assert.equal(readableViewport(f.container,false,f.composer).top,0);
 const partial=composerFixture({partial:true}),bounds=readableViewport(partial.container);assert.equal(bounds.top,0);assert.equal(bounds.occlusions.length,1);
 assert.equal(visibleMediaFraction({left:0,right:200,top:40,bottom:140},bounds),1,'a partial editor must not remove readable content beside it');
});

test('software-keyboard visual viewport bounds and pinned editor produce the real visible reading area',()=>{
 const f=composerFixture({visualTop:120,visualHeight:330}),bounds=readableViewport(f.container);
 assert.deepEqual([bounds.top,bounds.bottom,bounds.height,bounds.left,bounds.right],[260,450,190,0,390]);
 correctReadableScroll(f.container,{getBoundingClientRect:()=>({top:220-f.y,bottom:320-f.y,left:0,right:390})});assert.equal(f.y,-40,'owned reveal clears the bar rather than using the layout viewport top');
 const nested=composerFixture({visualTop:120,visualHeight:330,nested:true});assert.deepEqual([readableViewport(nested.container).top,readableViewport(nested.container).bottom],[260,450]);
});

test('visual viewport horizontal panning preserves visible bounds and clips a nested surface',()=>{
 const f=composerFixture({sidebar:true});f.view.visualViewport={offsetTop:50,offsetLeft:100,height:300,width:200};
 const bounds=readableViewport(f.container);assert.deepEqual([bounds.left,bounds.right,bounds.top,bounds.bottom],[100,300,50,350]);
});

test('the first Latest correction refreshes a newly stuck scoreboard before the queued animation frame',()=>{
 let stuck=false,y=0,next=0;const frames=new Map(),properties=new Map(),writes=[],scrolls=[];
 const score={getBoundingClientRect:()=>({top:stuck?0:50,bottom:stuck?80:130,height:80})};
 const composer={style:{getPropertyValue:key=>properties.get(key)||'',getPropertyPriority:()=>'',setProperty(key,value){properties.set(key,value);writes.push(value)},removeProperty:key=>properties.delete(key)},contains:()=>false,getBoundingClientRect(){const top=Number.parseFloat(properties.get('--composer-sticky-top')||'0');return {top,bottom:top+100,left:0,right:390,width:390,height:100}}};
 const view=new EventTarget();Object.assign(view,{innerWidth:390,innerHeight:800,requestAnimationFrame:fn=>{const id=++next;frames.set(id,fn);return id},cancelAnimationFrame:id=>frames.delete(id),getComputedStyle:node=>node===score?{position:'sticky'}:node===composer?{position:'sticky',top:properties.get('--composer-sticky-top')||'0px'}:{overflowY:'visible'},scrollBy:options=>{scrolls.push(options);y+=options.top}});
 const doc={defaultView:view,getElementById:id=>id==='scoreboard'?score:id==='room-composer'?composer:null};composer.ownerDocument=doc;
 const container={ownerDocument:doc,scrollHeight:1400,clientHeight:1400,getBoundingClientRect:()=>({top:-y,bottom:1400-y,left:0,right:390})},target={getBoundingClientRect:()=>({top:-y,bottom:60-y,left:0,right:390,width:390,height:60})};
 const layout=createRoomComposerLayout(composer);assert.equal(properties.get('--composer-sticky-top'),'0px');stuck=true;view.dispatchEvent(new Event('scroll'));assert.equal(frames.size,1);
 correctReadableScroll(container,target);
 assert.equal(properties.get('--composer-sticky-top'),'80px');assert.equal(target.getBoundingClientRect().top,composer.getBoundingClientRect().bottom);assert.deepEqual(scrolls,[{left:0,top:-180,behavior:'instant'}]);
 const position=y,count=writes.length;for(const fn of frames.values())fn();frames.clear();assert.equal(y,position);assert.equal(writes.length,count,'flushing deferred work must not move the offset after correction');layout.dispose();
});

test('visible fixed stream controls obstruct only their actual rectangle',()=>{
 const controls={getBoundingClientRect:()=>({top:720,bottom:780,left:250,right:390})},view={innerWidth:400,innerHeight:800,getComputedStyle:e=>e===controls?{position:'fixed',display:'flex',visibility:'visible',opacity:'1'}:{overflowY:'visible'},scrollBy(){}},container={ownerDocument:{defaultView:view,getElementById:id=>id==='stream-primary-controls'?controls:null},scrollHeight:1000,clientHeight:1000,getBoundingClientRect:()=>({left:0,right:400,top:0,bottom:800})};
 let bounds=readableViewport(container);assert.equal(bounds.occlusions.length,1);assert.equal(visibleMediaFraction({left:0,right:200,top:600,bottom:800},bounds),1);assert(visibleMediaFraction({left:200,right:390,top:600,bottom:800},bounds)<1);assert.equal(readableViewport(container,true,controls).occlusions.length,0);
 view.getComputedStyle=e=>e===controls?{position:'fixed',display:'flex',visibility:'hidden',opacity:'1'}:{overflowY:'visible'};bounds=readableViewport(container);assert.equal(bounds.occlusions.length,0);
});

test('narrow viewport accounts for a wrapped stream control group without treating hidden controls as an obstacle',()=>{
 let visible=true;const controls={getBoundingClientRect:()=>({top:530,bottom:630,left:8,right:312})},view={innerWidth:320,innerHeight:640,getComputedStyle:e=>e===controls?{position:'fixed',display:'flex',visibility:visible?'visible':'hidden',opacity:'1'}:{overflowY:'visible'},scrollBy(){}},container={ownerDocument:{defaultView:view,getElementById:id=>id==='stream-primary-controls'?controls:null},scrollHeight:1000,clientHeight:1000,getBoundingClientRect:()=>({left:0,right:320,top:0,bottom:900})};
 let b=readableViewport(container);assert.deepEqual(b.occlusions,[{top:530,bottom:630,left:8,right:312}]);assert.equal(visibleMediaFraction({left:0,right:320,top:350,bottom:520},b),1);visible=false;b=readableViewport(container);assert.equal(b.occlusions.length,0);
});

test('stream controls move above the actual intersecting composer and reset without oscillation',()=>{
 const viewport={width:320,height:640,top:0,bottom:640},bar={width:246,height:58},composer={left:0,right:320,top:507,bottom:710};
 assert.deepEqual(streamControlsPlacement(viewport,bar,composer),{flow:false,bottom:141,raised:true});
 assert.deepEqual(streamControlsPlacement(viewport,bar,composer),{flow:false,bottom:141,raised:true},'placement uses the original lower-right candidate, not the last moved position');
 assert.deepEqual(streamControlsPlacement(viewport,bar,{left:0,right:50,top:507,bottom:710}),{flow:false,bottom:8,raised:false},'a separate desktop sidebar does not move the controls');
 assert.deepEqual(streamControlsPlacement(viewport,bar,{left:0,right:320,top:40,bottom:710}),{flow:true,bottom:8,raised:false},'insufficient space falls back to flow');
 assert.equal(streamControlsPlacement(viewport,{width:0,height:0},composer),undefined,'unmeasured hidden bar does not acquire a position');
});

test('actual composer layout updates control position on scroll without moving focus or writing repeatedly',()=>{
 let top=507,seq=0,writes=0;const frames=new Map(),props=new Map(),style={getPropertyValue:k=>props.get(k)||'',getPropertyPriority:()=>'',setProperty(k,v){props.set(k,v);writes++},removeProperty:k=>props.delete(k)},controls={style,dataset:{},getBoundingClientRect:()=>({left:66,right:312,top:574,bottom:632,width:246,height:58})},input={},composer={style,contains:x=>x===input,getBoundingClientRect:()=>({left:0,right:320,top,bottom:top+200,width:320,height:200})};
 const view=new EventTarget();Object.assign(view,{innerWidth:320,innerHeight:640,scrollX:0,scrollY:0,requestAnimationFrame:fn=>{const id=++seq;frames.set(id,fn);return id},cancelAnimationFrame:id=>frames.delete(id),getComputedStyle:e=>e===composer?{position:'sticky',display:'block',visibility:'visible',opacity:'1'}:{position:'fixed'},scrollBy(){throw Error('unexpected scroll')}});const doc={defaultView:view,activeElement:input,getElementById:id=>id==='stream-primary-controls'?controls:null};composer.ownerDocument=doc;
 const layout=createRoomComposerLayout(composer);assert.equal(props.get('--stream-controls-bottom'),'141px');assert.equal(controls.dataset.raised,'true');controls.getBoundingClientRect=()=>({left:179,right:312,top:390,bottom:499,width:133,height:109});const first=writes;layout.update();assert.equal(writes,first,'narrow raised geometry does not flip back to wide');assert.equal(controls.dataset.raised,'true');assert.equal(doc.activeElement,input);
 top=100;view.dispatchEvent(new Event('scroll'));for(const fn of frames.values())fn();frames.clear();assert.equal(props.get('--stream-controls-bottom'),'8px');assert.equal(controls.dataset.raised,undefined);assert.equal(doc.activeElement,input);layout.dispose();
});

test('stream controls respect an offset visual viewport bottom and visible-top fallback',()=>{
 const viewport={width:320,height:640,top:100,bottom:400},bar={width:246,height:58};
 assert.deepEqual(streamControlsPlacement(viewport,bar),{flow:false,bottom:248,raised:false});
 assert.deepEqual(streamControlsPlacement({...viewport,top:350},bar),{flow:true,bottom:248,raised:false},'no intersection does not override insufficient visual space');
 assert.deepEqual(streamControlsPlacement(viewport,bar,{left:0,right:320,top:350,bottom:500}),{flow:false,bottom:298,raised:true});
 assert.deepEqual(streamControlsPlacement(viewport,{width:133,height:160},{left:0,right:320,top:240,bottom:500},{width:246,height:58}),{flow:true,bottom:248,raised:false});
});

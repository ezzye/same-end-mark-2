import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({entryPoints:['src/room-composer-layout.ts'],bundle:true,format:'esm',platform:'node',write:false});
const {createRoomComposerLayout,isPersistentComposerControl,refreshRoomComposerLayout}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));

function fixture({position='sticky',scoreTop=0,scoreHeight=80,visualTop=0,saved=''}={}){
 const frames=new Map(),writes=[],properties=new Map(saved?[['--composer-sticky-top',saved]]:[]);let frame=0;
 const visual=new EventTarget();Object.assign(visual,{offsetTop:visualTop,height:400,width:390});
 const view=new EventTarget();Object.assign(view,{visualViewport:visual,requestAnimationFrame:fn=>{const id=++frame;frames.set(id,fn);return id},cancelAnimationFrame:id=>frames.delete(id),scrollBy(){throw Error('Layout must not scroll the document')}});
 const composer={id:'room-composer',isConnected:true,parent:null,style:{getPropertyValue:key=>properties.get(key)||'',getPropertyPriority:()=>'',setProperty(key,value){properties.set(key,value);writes.push([key,value])},removeProperty:key=>properties.delete(key)},contains(target){return target===this||target?.parent===this},getBoundingClientRect:()=>({top:0,bottom:120,width:200,height:120})};
 const field={parent:composer,value:'Unsent draft',selectionStart:2,selectionEnd:7,focus(){throw Error('Layout must not move focus')}};
 const score={getBoundingClientRect:()=>({top:scoreTop,bottom:scoreTop+scoreHeight,height:scoreHeight})};
 const panel={contains:node=>node===composer},doc={defaultView:view,activeElement:field,getElementById:id=>id==='scoreboard'?score:id==='room-composer'?composer:null};
 const container={ownerDocument:doc,closest:()=>panel};composer.ownerDocument=doc;
 view.getComputedStyle=element=>element===score?{position,display:'block',visibility:'visible'}:{position:'sticky',display:'block',visibility:'visible',opacity:'1'};
 const layout=createRoomComposerLayout(composer);
 return {layout,view,visual,doc,composer,field,container,writes,properties,frames,flush(){for(const [id,fn] of [...frames]){frames.delete(id);fn()}},set scoreTop(value){scoreTop=value},set scoreHeight(value){scoreHeight=value},set position(value){position=value}};
}

test('the editor clears only a visible stuck scoreboard and follows the visible viewport edge',()=>{
 const f=fixture();assert.equal(f.properties.get('--composer-sticky-top'),'80px');
 f.scoreTop=25;f.layout.update();assert.equal(f.properties.get('--composer-sticky-top'),'0px','an in-flow scoreboard must not create a phantom bar');
 f.visual.offsetTop=120;f.layout.update();assert.equal(f.properties.get('--composer-sticky-top'),'120px','keyboard panning uses layout-coordinate visual viewport top');
 f.scoreTop=120;f.scoreHeight=60;f.layout.update();assert.equal(f.properties.get('--composer-sticky-top'),'180px');
 f.position='static';f.layout.update();assert.equal(f.properties.get('--composer-sticky-top'),'120px');f.layout.dispose();
});

test('scroll, resize and keyboard event bursts produce one bounded frame without touching the draft or focus',()=>{
 const f=fixture(),original=f.doc.activeElement;f.scoreHeight=96;
 for(let i=0;i<20;i++){f.view.dispatchEvent(new Event('scroll'));f.view.dispatchEvent(new Event('resize'));f.visual.dispatchEvent(new Event('scroll'));f.visual.dispatchEvent(new Event('resize'))}
 assert.equal(f.frames.size,1);assert.equal(f.writes.length,1);f.flush();assert.equal(f.properties.get('--composer-sticky-top'),'96px');
 assert.equal(f.doc.activeElement,original);assert.equal(f.field.value,'Unsent draft');assert.deepEqual([f.field.selectionStart,f.field.selectionEnd],[2,7]);
 f.view.dispatchEvent(new Event('scroll'));f.flush();assert.equal(f.writes.length,2,'unchanged geometry does not repeatedly write CSS');f.layout.dispose();
});

test('scoreboard and composer resizing share the same scheduler and disposal disconnects all observations',()=>{
 const previous=globalThis.ResizeObserver;let callback,observed=[],disconnected=false;
 globalThis.ResizeObserver=class{constructor(fn){callback=fn}observe(node){observed.push(node)}disconnect(){disconnected=true}};
 try{
  const f=fixture({saved:'13px'});assert.equal(observed.length,2);f.scoreHeight=100;callback();callback();assert.equal(f.frames.size,1);f.flush();assert.equal(f.properties.get('--composer-sticky-top'),'100px');
  f.view.dispatchEvent(new Event('scroll'));f.layout.dispose();assert.equal(f.frames.size,0);assert(disconnected);assert.equal(f.properties.get('--composer-sticky-top'),'13px');
  f.view.dispatchEvent(new Event('scroll'));f.visual.dispatchEvent(new Event('resize'));callback();f.layout.update();assert.equal(f.frames.size,0);assert.equal(f.properties.get('--composer-sticky-top'),'13px');
 }finally{if(previous===undefined)delete globalThis.ResizeObserver;else globalThis.ResizeObserver=previous}
});

test('only visible persistent composer chrome in this session is excluded from timeline anchors',()=>{
 const f=fixture();assert(isPersistentComposerControl(f.container,f.field));assert(isPersistentComposerControl(f.container,f.composer));
 assert.equal(isPersistentComposerControl(f.container,null),false);assert.equal(isPersistentComposerControl(f.container,{parent:null}),false);
 f.view.getComputedStyle=()=>({position:'static'});assert.equal(isPersistentComposerControl(f.container,f.field),false);
 f.view.getComputedStyle=()=>({position:'sticky',display:'none'});assert.equal(isPersistentComposerControl(f.container,f.field),false);
 f.view.getComputedStyle=()=>({position:'sticky'});f.composer.isConnected=false;assert.equal(isPersistentComposerControl(f.container,f.field),false);
 f.composer.isConnected=true;f.container.closest=()=>({contains:()=>false});assert.equal(isPersistentComposerControl(f.container,f.field),false);f.layout.dispose();
});

test('disposing an older instance cannot unregister or overwrite its replacement',()=>{
 const f=fixture(),replacement=createRoomComposerLayout(f.composer);f.layout.dispose();f.scoreHeight=110;
 refreshRoomComposerLayout(f.composer);assert.equal(f.properties.get('--composer-sticky-top'),'110px');
 f.layout.update();assert.equal(f.properties.get('--composer-sticky-top'),'110px');replacement.dispose();
 const count=f.writes.length;refreshRoomComposerLayout(f.composer);assert.equal(f.writes.length,count,'a disposed registration cannot write again');
});

function resizeFixture({flowTop=1000,height=200,fieldOffset=60,fieldHeight=44}={}){
 const f=fixture(),scrolls=[];let owned=0;f.layout.dispose();
 Object.assign(f.view,{innerHeight:800,innerWidth:390,scrollX:0,scrollY:0,scrollBy(change){scrolls.push(change);this.scrollX+=change.left;this.scrollY+=change.top}});f.visual.height=800;
 f.composer.getBoundingClientRect=()=>{const top=Math.max(Number.parseFloat(f.properties.get('--composer-sticky-top')||'0'),flowTop-f.view.scrollY);return {top,bottom:top+height,left:0,right:200,width:200,height}};
 f.field.matches=()=>true;f.field.getBoundingClientRect=()=>{const group=f.composer.getBoundingClientRect(),top=group.top+fieldOffset;return {top,bottom:top+fieldHeight,left:10,right:190,width:180,height:fieldHeight}};
 f.view.getComputedStyle=node=>node===f.composer?{position:'sticky',top:f.properties.get('--composer-sticky-top')||'0px'}:{position:'sticky',display:'block',visibility:'visible'};
 f.layout=createRoomComposerLayout(f.composer,{write(change){owned++;change()}});
 return {...f,scrolls,get owned(){return owned}};
}

test('responsive resize reveals an offscreen active composer group with one owned nearest scroll and no focus or caret changes',()=>{
 const f=resizeFixture(),active=f.doc.activeElement;f.view.dispatchEvent(new Event('resize'));assert.equal(f.frames.size,2);
 refreshRoomComposerLayout(f.composer);assert.equal(f.frames.size,1,'a readable-bounds update must not discard the separate resize reveal');assert.equal(f.scrolls.length,0,'bounds reads must never reveal');f.flush();
 assert.deepEqual(f.scrolls,[{left:0,top:400,behavior:'instant'}]);assert.equal(f.owned,1);assert.equal(f.composer.getBoundingClientRect().bottom,800);
 assert.equal(f.doc.activeElement,active);assert.equal(f.field.value,'Unsent draft');assert.deepEqual([f.field.selectionStart,f.field.selectionEnd],[2,7]);f.layout.dispose();
});

test('a keyboard viewport resize uses its visible bounds, while an already visible active field does not pull the whole composer into view',()=>{
 const f=resizeFixture({flowTop:400});f.visual.height=500;f.visual.dispatchEvent(new Event('resize'));f.flush();assert.deepEqual(f.scrolls,[{left:0,top:100,behavior:'instant'}]);f.layout.dispose();
 const visible=resizeFixture({flowTop:700,fieldOffset:10});visible.view.dispatchEvent(new Event('resize'));visible.flush();assert.equal(visible.scrolls.length,0);visible.layout.dispose();
});

test('a focused inline message row clears the bottom navigation after a keyboard resize',()=>{
 const f=resizeFixture({flowTop:200,height:620,fieldOffset:160});
 f.layout.dispose();
 f.view.getComputedStyle=()=>({position:'static',top:'auto'});
 f.field.closest=()=>({getBoundingClientRect(){const r=f.field.getBoundingClientRect();return {...r,bottom:r.bottom+16,height:r.height+16}}});
 f.layout=createRoomComposerLayout(f.composer,{readableBottom:()=>375});
 f.visual.height=435;f.visual.dispatchEvent(new Event('resize'));f.flush();
 assert.deepEqual(f.scrolls,[{left:0,top:45,behavior:'instant'}]);
 assert.equal(f.doc.activeElement,f.field);
 f.layout.dispose();
});

test('intervening user navigation, focus, position changes and disposal cancel the resize reveal',()=>{
 for(const event of ['wheel','touchmove','pointerdown','keydown','focusin','focusout']){const f=resizeFixture();f.view.dispatchEvent(new Event('resize'));f.view.dispatchEvent(new Event(event));f.flush();assert.equal(f.scrolls.length,0,event);f.layout.dispose()}
 for(const change of [f=>{f.doc.activeElement=null},f=>{f.view.scrollY=20},f=>{f.layout.dispose()}]){const f=resizeFixture();f.view.dispatchEvent(new Event('resize'));change(f);f.flush();assert.equal(f.scrolls.length,0);f.layout.dispose()}
});

test('ordinary reading scrolls and explicit offset updates cannot reveal an offscreen active field',()=>{
 const f=resizeFixture();f.view.dispatchEvent(new Event('scroll'));f.visual.dispatchEvent(new Event('scroll'));f.flush();f.layout.update();assert.equal(f.scrolls.length,0);f.layout.dispose();
});

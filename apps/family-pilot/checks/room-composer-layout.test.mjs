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

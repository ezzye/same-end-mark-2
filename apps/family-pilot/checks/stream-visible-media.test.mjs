import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built = await build({stdin: {contents: "export * from './src/readable-viewport.ts';export * from './src/stream-video-focus.ts'", resolveDir: process.cwd()}, bundle: true, format: 'esm', platform: 'node', write: false});
const {readableViewport, visibleMediaFraction, targetUnobscured, correctReadableScroll, createStreamVideoFocus} = await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].text).toString('base64'));

function fixture() {
  const button = {dataset: {floating: 'true'}, getBoundingClientRect: () => ({top: 384, bottom: 428, left: 162, right: 378, height: 44})};
  let y=0;
  const view = {innerWidth: 390, innerHeight: 844, getComputedStyle: e => e === button ? {position: 'fixed'} : {overflowY: 'visible'},scrollBy(options,delta){y+=typeof options==='object'?(options.top??0):(delta??0);}};
  const container = {ownerDocument: {defaultView: view, getElementById: id => id === 'stream-primary-controls' ? button : null}, scrollHeight: 1600, clientHeight: 1600, getBoundingClientRect: () => ({top: -848, bottom: 900, left: 38, right: 390})};
  return {container,button,view,get y(){return y}};
}

test('a floating control in a gap cannot end a visible video below it', () => {
  const {container} = fixture(), actions = [], focus = createStreamVideoFocus({apply: id => actions.push(id)});
  focus.adopt('playing');
  focus.update([{id: 'playing', top: 629, bottom: 802}], readableViewport(container));
  assert.equal(focus.current, 'playing'); assert.deepEqual(actions, []);
});

test('true two-dimensional overlap preserves above/below pictures and subtracts only covered pixels',()=>{
 const {container}=fixture(),bounds=readableViewport(container);
 for(const rect of [{top:150,bottom:320,left:70,right:378},{top:629,bottom:802,left:70,right:378},{top:384,bottom:428,left:0,right:100}])assert.equal(visibleMediaFraction(rect,bounds),1);
 assert.equal(visibleMediaFraction({top:384,bottom:428,left:162,right:378},bounds),0);
 assert.equal(visibleMediaFraction({top:340,bottom:428,left:162,right:378},bounds),.5);
 assert.equal(visibleMediaFraction({top:384,bottom:428,left:54,right:270},bounds),.5);
 for(const rect of [{top:900,bottom:1000,left:70,right:378},{top:629,bottom:802,left:NaN,right:378},{top:629,bottom:629,left:70,right:378}])assert.equal(visibleMediaFraction(rect,bounds),0);
});

test('actual local coverage governs focus dwell and cannot be overridden by an offscreen claim',()=>{
 const {container}=fixture(),bounds=readableViewport(container),actions=[];let timer;
 const focus=createStreamVideoFocus({apply:id=>actions.push(id),setTimer:fn=>(timer=fn,1),clearTimer:()=>{timer=undefined}});
 const picture={top:629,bottom:802,left:70,right:378};
 focus.update([{id:'below',...picture,visibleFraction:visibleMediaFraction(picture,bounds)}],bounds);timer();assert.equal(focus.current,'below');
 const covered={top:384,bottom:428,left:162,right:378};focus.update([{id:'below',...covered,visibleFraction:visibleMediaFraction(covered,bounds)}],bounds);assert.deepEqual(actions,['below',undefined]);
 focus.update([{id:'offscreen',top:900,bottom:1000,visibleFraction:1}],bounds);timer?.();assert.equal(focus.current,undefined);
});

test('explicit reveal moves only a genuinely covered target, using the nearer fitting side',()=>{
 for(const rect of [{top:150,bottom:320,left:70,right:378},{top:629,bottom:802,left:70,right:378},{top:384,bottom:428,left:0,right:100}]){
  const f=fixture();correctReadableScroll(f.container,{getBoundingClientRect:()=>rect});assert.equal(f.y,0);
 }
 const f=fixture(),target={getBoundingClientRect:()=>({top:370-f.y,bottom:543-f.y,left:70,right:378})};correctReadableScroll(f.container,target);assert.equal(f.y,-58);assert.equal(target.getBoundingClientRect().top,428);
});

test('a director cannot claim a covered target when neither side fits',()=>{
 const f=fixture(),target={getBoundingClientRect:()=>({top:100-f.y,bottom:700-f.y,left:70,right:378})};
 correctReadableScroll(f.container,target);assert.equal(f.y,0);assert.equal(targetUnobscured(target.getBoundingClientRect(),readableViewport(f.container)),false);
 for(const rect of [{top:150,bottom:320,left:70,right:378},{top:629,bottom:802,left:70,right:378},{top:384,bottom:428,left:0,right:100}])assert(targetUnobscured(rect,readableViewport(f.container)));
 assert.equal(targetUnobscured({top:100,bottom:900,left:70,right:378},readableViewport(f.container)),false);
});

test('nested surfaces and a sticky score still clip the real edges',()=>{
 const f=fixture(),score={getBoundingClientRect:()=>({top:0,bottom:80,height:80})};f.container.scrollHeight=1600;f.container.clientHeight=400;f.container.getBoundingClientRect=()=>({top:40,bottom:440,left:38,right:390});
 f.container.ownerDocument.getElementById=id=>id==='scoreboard'?score:id==='stream-primary-controls'?f.button:null;f.view.getComputedStyle=e=>e===score?{position:'sticky'}:e===f.button?{position:'fixed'}:{overflowY:'auto'};
 const bounds=readableViewport(f.container);assert.deepEqual([bounds.top,bounds.bottom,bounds.left,bounds.right],[80,440,38,390]);assert.equal(visibleMediaFraction({top:50,bottom:150,left:70,right:170},bounds),.7);assert.equal(visibleMediaFraction({top:450,bottom:550,left:70,right:170},bounds),0);
});

test('hidden or in-flow controls do not remove picture area',()=>{
 for(const patch of [{position:'static'},{display:'none'},{visibility:'hidden'},{opacity:'0'}]){
  const f=fixture();f.view.getComputedStyle=e=>e===f.button?{position:'fixed',...patch}:{overflowY:'visible'};
  const bounds=readableViewport(f.container);assert.equal(bounds.occlusions.length,0);assert.equal(visibleMediaFraction({top:384,bottom:428,left:162,right:378},bounds),1);
 }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const {outputFiles}=await build({entryPoints:['src/replay-layout.ts'],format:'esm',bundle:true,platform:'node',write:false});
const {keepReplayInView}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));

test('changing the chat breakpoint restores a displaced replay only while it was being watched',t=>{
 const events={},moves=[];
 class Video{
  matches(){return true}
  paused=false;
  isConnected=true;
  rect={top:820,bottom:1000,height:180};
  getBoundingClientRect(){return this.rect}
 }
 const panel={hidden:false,getBoundingClientRect:()=>({bottom:54})};
 const doc={hidden:false,body:{classList:{contains:()=>false}},getElementById:()=>panel,
  addEventListener(type,fn){events[type]=fn}};
 const env={document:doc,innerHeight:820,HTMLVideoElement:Video,
  matchMedia:()=>({addEventListener:(event,fn)=>{events[event]=fn}}),
  IntersectionObserver:class{constructor(fn){events.sample=fn} disconnect(){} observe(){}},
 };
 for(const [name,value] of Object.entries(env)){
  const old=Object.getOwnPropertyDescriptor(globalThis,name);
  t.after(()=>{if(old)Object.defineProperty(globalThis,name,old);else delete globalThis[name]});
  Object.defineProperty(globalThis,name,{configurable:true,value});
 }
 keepReplayInView(v=>moves.push(v));
 const target=new Video();
 const see=intersectionRatio=>events.sample([{target,intersectionRatio}]);
 events.playing({target});
 events.change();see(.3);events.change();
 assert.deepEqual(moves,[],'leave manual scroll alone');
 see(.97);events.change();assert.deepEqual(moves,[target]);
 target.rect.top=220;target.rect.bottom=400;events.change();
 target.rect.top=31;target.rect.bottom=211;
 for(const [object,key,value] of [[target,'paused',true],[target,'isConnected',false],[doc,'hidden',true],
  [panel,'hidden',true],[doc,'fullscreenElement',target],[doc,'activeElement',{matches:()=>true}]]){
  const old=object[key];object[key]=value;events.change();object[key]=old;
 }
 assert.deepEqual(moves,[target]);
 events.change();assert.equal(moves.length,2);
 events.pause({target});see(1);events.change();assert.equal(moves.length,2);
});

test('one deliberate play keeps the bottom controls above navigation after the feed hands over to a saved post',t=>{
 const events={},moves=[];
 class Video{
   matches(){return true}
   paused=false; isConnected=true; saved='clip:finish';
   closest(){return {dataset:{savedPost:this.saved}}}
   getBoundingClientRect(){return {top:557,bottom:917,height:360}}
 }
 const panel={hidden:false,getBoundingClientRect:()=>({bottom:54})};
 const doc={hidden:false,body:{classList:{contains:()=>false}},getElementById:()=>panel,addEventListener(type,fn){events[type]=fn}};
 const env={document:doc,innerHeight:900,HTMLVideoElement:Video,
  matchMedia:()=>({addEventListener:(event,fn)=>{events[event]=fn}}),
  IntersectionObserver:class{constructor(fn){events.sample=fn} disconnect(){} observe(){}},
 };
 for(const [name,value] of Object.entries(env)){
  const old=Object.getOwnPropertyDescriptor(globalThis,name);
  t.after(()=>{if(old)Object.defineProperty(globalThis,name,old);else delete globalThis[name]});
  Object.defineProperty(globalThis,name,{configurable:true,value});
 }
 keepReplayInView(v=>moves.push(v));
 const target=new Video(),see=()=>events.sample([{target,intersectionRatio:.95}]);
 const click=(dataset={clipId:'finish'})=>events.click?.({target:{closest:()=>({closest:()=>({dataset})})}});
 const play=()=>{events.playing({target});see();see();events.pause({target})};
 click();play();assert.deepEqual(moves,[target]);
 play();assert.equal(moves.length,1,'no second correction on resume');
 click({savedPost:'clip:finish'});play();assert.equal(moves.length,2,'saved card button');
 click({clipId:'another'});play();
 for(const name of ['wheel','pointerdown','keydown','touchmove']){
  click();events[name]?.({});play();
 }
 click();doc.hidden=true;play();doc.hidden=false;
 click();doc.activeElement={matches:()=>true};play();doc.activeElement=null;
 assert.equal(moves.length,2,'other selections, scrolling and typing win');
});

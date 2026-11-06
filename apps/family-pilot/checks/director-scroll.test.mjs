import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const b=await build({entryPoints:['src/director-scroll.ts'],bundle:true,format:'esm',platform:'node',write:false});
const {createDirectorScroll}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
test('one owned move is observable by every listener until user input cancels it',()=>{
 const viewport={scrollY:10},container={scrollTop:0,ownerDocument:{defaultView:viewport}};
 const scroll=createDirectorScroll(container),target={scrollIntoView(){viewport.scrollY=120;container.scrollTop=40}};
 scroll.move(target);assert(scroll.ownsWindow());assert(scroll.ownsWindow());assert(scroll.ownsElement());assert(scroll.ownsElement());
 viewport.scrollY=130;assert(!scroll.ownsWindow());scroll.cancel();assert(!scroll.ownsElement());
});
test('known synchronous layout is owned even after the scroll-event window expires',()=>{
 const original=globalThis.performance;let time=0;globalThis.performance={now:()=>time};try{const viewport={scrollY:100},container={scrollTop:0,ownerDocument:{defaultView:viewport},getBoundingClientRect(){return {top:0}}},scroll=createDirectorScroll(container);scroll.move({scrollIntoView(){viewport.scrollY=200}});for(const delay of [0,600]){time+=delay;scroll.layout(()=>{viewport.scrollY+=44});assert(scroll.ownsWindow());assert(scroll.ownsElement())}}finally{globalThis.performance=original}
});
test('layout never claims mismatched pending movement or a cancelled owner',()=>{
 const viewport={scrollY:100},container={scrollTop:0,ownerDocument:{defaultView:viewport},getBoundingClientRect(){return {top:0}}},scroll=createDirectorScroll(container),target={scrollIntoView(){viewport.scrollY=200}};scroll.move(target);viewport.scrollY=215;scroll.layout(()=>{viewport.scrollY+=44});assert(!scroll.ownsWindow());scroll.move(target);container.scrollTop=5;scroll.layout(()=>{viewport.scrollY+=44});assert(!scroll.ownsElement());scroll.move(target);scroll.cancel();scroll.layout(()=>{viewport.scrollY+=44});assert(!scroll.ownsWindow());scroll.move(target);scroll.layout(()=>{scroll.cancel();viewport.scrollY+=44});assert(!scroll.ownsWindow());
});
test('layout flush exposes an earlier pending scroll before ownership is considered',()=>{
 const viewport={scrollY:100};let pending=false;const container={scrollTop:0,ownerDocument:{defaultView:viewport},getBoundingClientRect(){if(pending){viewport.scrollY+=20;pending=false}return {top:0}}},scroll=createDirectorScroll(container);scroll.move({scrollIntoView(){viewport.scrollY=200}});pending=true;scroll.layout(()=>{viewport.scrollY+=44});assert(!scroll.ownsWindow());
});
test('known writes are owned only when no earlier scroll is awaiting observation',()=>{
 const listeners=[],viewport={scrollY:0,addEventListener(name,fn){if(name==='scroll')listeners.push(fn)}},container={scrollTop:0,ownerDocument:{defaultView:viewport},getBoundingClientRect(){return {top:0}}},scroll=createDirectorScroll(container);
 scroll.write(()=>{container.scrollTop=50});assert(scroll.ownsElement());for(const listener of listeners)listener();scroll.cancel();container.scrollTop=75;scroll.write(()=>{container.scrollTop=100});assert.equal(scroll.ownsElement(),false,'an unobserved earlier movement cannot be claimed');for(const listener of listeners)listener();scroll.write(()=>{container.scrollTop=110});assert(scroll.ownsElement());
});

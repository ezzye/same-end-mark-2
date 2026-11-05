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

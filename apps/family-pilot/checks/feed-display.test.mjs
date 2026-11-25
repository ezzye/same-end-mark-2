import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const {outputFiles}=await build({entryPoints:['src/feed-display.ts'],bundle:true,format:'esm',write:false});
const {createFeedDisplay,STALE_LIMIT_MS}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'));
const list=(revision,hash,...ids)=>({kind:'list',page:{revision,hash,entries:ids.map(id=>({id}))}});

test('a verified list is shown, and a newer one replaces it in one step',()=>{
 const d=createFeedDisplay();
 assert.equal(d.accept(list(1,'1','a','b')),'changed');assert(d.includes('a')&&d.includes('b'));
 assert.equal(d.accept(list(1,'1','a','b')),'same');
 assert.equal(d.accept(list(2,'2','a','c')),'changed');assert(d.includes('c')&&!d.includes('b'));
});

test('waiting for a replacement leaves every post on screen',()=>{
 let now=1000;const d=createFeedDisplay({now:()=>now});
 d.accept(list(1,'1','a','b'));
 assert.equal(d.accept({kind:'waiting'}),'same');
 assert(d.waiting()&&d.includes('a')&&d.includes('b'));assert.equal(d.page().hash,'1');
 now+=STALE_LIMIT_MS-1;assert.equal(d.expire(),false);assert(d.includes('a'));
 assert.equal(d.accept(list(2,'2','a')),'changed');assert(!d.waiting()&&!d.includes('b'));
 now+=STALE_LIMIT_MS*2;assert.equal(d.expire(),false,'a replaced list no longer expires');
});

test('repeated waiting does not extend the limit, and the list comes down when it passes',()=>{
 let now=0;const d=createFeedDisplay({now:()=>now,staleLimitMs:100});
 d.accept(list(1,'1','a'));d.accept({kind:'waiting'});now=60;d.accept({kind:'waiting'});
 assert.equal(d.waitLeftMs(),40);now=100;assert.equal(d.expire(),true);
 assert.equal(d.page(),null);assert(!d.includes('a'));
});

test('a page that is gone is taken down at once',()=>{
 const d=createFeedDisplay();d.accept(list(1,'1','a'));
 assert.equal(d.accept({kind:'gone'}),'changed');assert.equal(d.page(),null);
 assert.equal(d.accept({kind:'gone'}),'same');
 assert.equal(d.accept({kind:'waiting'}),'same');assert(!d.waiting(),'nothing on screen means nothing to wait for');
});

test('an older list or a fork is never shown, even after the page was gone',()=>{
 const d=createFeedDisplay();d.accept(list(2,'2','a'));d.accept({kind:'gone'});
 assert.equal(d.accept(list(1,'1','b')),'rejected');assert(!d.includes('b'));
 assert.equal(d.accept(list(2,'other','b')),'rejected');assert(!d.includes('b'));
 assert.equal(d.accept(list(2,'2','a')),'changed');
});

test('a pruned post is not mistaken for a new chat after a gap',()=>{
 const d=createFeedDisplay();d.accept(list(1,'1','a','b'));d.accept({kind:'gone'});
 assert.equal(d.includes('b'),false);assert.equal(d.newChat('b'),false);
 d.accept(list(2,'2','a'));assert.equal(d.newChat('b'),false);assert.equal(d.newChat('fresh'),true);
});

test('a never-listed live row stops being retained when the next verified list omits it',()=>{
 const d=createFeedDisplay();
 d.accept(list(1,'1','a'));
 assert(!d.mayKeepLive('live-only'));
 d.accept({kind:'waiting'});
 assert(d.mayKeepLive('live-only'));
 d.accept(list(2,'2','a'));
 assert(!d.mayKeepLive('live-only'));
 assert(d.mayKeepLive('a'));
});

const {createHeldRows,savedCovers}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'));
const row=()=>{const e={dataset:{},inert:false,removed:false,remove(){this.removed=true}};return e};

test('a saved copy covers a live row only when it says everything the row said',()=>{
 assert.equal(savedCovers('Corner swung in.  The referee waves play on.','corner swung in. The referee waves play on.'),true);
 assert.equal(savedCovers('Corner swung in.','Corner swung in. The referee waves play on.'),false);
 assert.equal(savedCovers(undefined,'anything'),false);
});

test('a held row stays switched off until its saved copy catches up',()=>{
 const held=createHeldRows(),a=row();held.hold('a',a,'one two');
 assert(a.inert);assert.equal(held.settle(()=>true).get('a'),a);assert(!a.removed);
 assert.equal(held.settle(()=>false).size,0);assert(a.removed);assert.equal(held.size(),0);
});

test('a held row is let go when the limit passes, and holding again replaces the old row',()=>{
 let now=0;const held=createHeldRows({now:()=>now,limitMs:100}),a=row(),b=row();
 held.hold('a',a,'w');now=40;held.hold('a',b,'w');assert(a.removed&&!b.removed);
 assert.equal(held.nextCheckMs(),100);now=139;assert.equal(held.settle(()=>true).size,1);
 now=140;assert.equal(held.settle(()=>true).size,0);assert(b.removed);assert.equal(held.nextCheckMs(),undefined);
});


test('a new live row can bridge its first saved reading, but a removed row cannot return',()=>{
 const display=createFeedDisplay();
 display.accept(list(1,'first','old'));
 display.accept({kind:'waiting'});
 assert.equal(display.mayKeepLive('just posted'),true);
 display.accept(list(2,'second','just posted'));
 assert.equal(display.mayKeepLive('old'),false);
 assert.equal(display.mayKeepLive('just posted'),true);
 display.accept({kind:'gone'});
 assert.equal(display.mayKeepLive('unknown'),false);
});

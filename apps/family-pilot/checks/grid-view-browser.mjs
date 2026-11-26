// Steady pages (ADR-109): the grid view against a list that is reordered, swapped
// and pruned the way the two feed renderers do it. One Chrome page, no room.
// Run: PILOT_BROWSER=/path/to/chrome node checks/grid-view-browser.mjs
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const executablePath=process.env.PILOT_BROWSER;
assert(executablePath?.startsWith('/'),'Set PILOT_BROWSER to an absolute Chrome path');
const {outputFiles}=await build({stdin:{contents:"export {createGridView} from './src/grid-view';export {TEMPLATES} from './src/grid-page';",resolveDir:'.',loader:'ts'},bundle:true,format:'iife',globalName:'steady',write:false});
const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
const from=html.indexOf('/* Steady pages (ADR-109)'),to=html.indexOf('#timeline-latest-slot{display:grid');
assert(from>0&&to>from,'The steady pages styles are missing from index.html');
const page_=`<!doctype html><meta name=viewport content="width=device-width"><style>[hidden]{display:none!important}body{margin:0}ol{list-style:none;padding:0;margin:0}li{box-sizing:border-box;padding:0 0 22px;position:relative}${html.slice(from,to)}</style><ol id="room-timeline"></ol><script>${outputFiles[0].text}</script>`;

const browser=await chromium.launch({executablePath,headless:true,args:process.env.FEED_NO_SANDBOX==='0'?[]:['--no-sandbox']});
let failed=0;
async function scene(name,run){
 const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage();
 try{
  await page.setContent(page_);
  await page.evaluate(()=>{
   const list=document.getElementById('room-timeline');window.list=list;window.clock=1000;
   window.grid=steady.createGridView({list,template:steady.TEMPLATES.lean,now:()=>window.clock});grid.enable();
   // A row as a renderer makes it: newest first in the list.
   window.row=(name,o={})=>{const li=document.createElement('li');li.id=name;li.textContent=name;li.style.height=(o.height??60)+'px';if(o.type)li.dataset.entryType=o.type;if(o.saved)li.dataset.savedPost=o.saved;if(o.part)li.dataset.moment='part';list.prepend(li);return li};
   window.tops=()=>Object.fromEntries([...list.children].filter(e=>e.id&&e.getClientRects().length).map(e=>[e.id,Math.round(e.getBoundingClientRect().top)]));
   window.seenOrder=()=>Object.entries(tops()).sort((a,b)=>a[1]-b[1]).map(x=>x[0]);
  });
  await run(page);console.log('ok   '+name);
 }catch(error){failed++;console.log('FAIL '+name+': '+String(error?.message??error).split('\n')[0].slice(0,300));}
 finally{await context.close();}
}
const same=(before,after,why)=>{for(const [id,top] of Object.entries(before))if(id in after)assert.equal(after[id],top,`${why}: ${id} moved from ${top} to ${after[id]}`)};

await scene('new posts go underneath and move nothing',async page=>{
 const steps=await page.evaluate(()=>{const out=[];for(const n of ['a','b','c','d','e']){row(n,{height:40+n.charCodeAt(0)%3*30});grid.sync();out.push(tops())}return {out,order:seenOrder()}});
 for(let i=1;i<steps.out.length;i++)same(steps.out[i-1],steps.out[i],'after post '+(i+1));
 assert.deepEqual(steps.order,['a','b','c','d','e']);
});

await scene('a renderer reordering the list moves nothing on screen',async page=>{
 const {before,after}=await page.evaluate(()=>{for(const n of ['a','b','c','d','e','f'])row(n);grid.sync();const before=tops();
  for(const id of ['c','a','f','b','e','d'])list.append(document.getElementById(id));grid.sync();return {before,after:tops()}});
 assert.equal(Object.keys(after).length,6);same(before,after,'after reordering');
});

await scene('a saved copy takes the place and the height of its live row',async page=>{
 const r=await page.evaluate(()=>{const a=row('a'),b=row('b',{height:140}),c=row('c');grid.claim('post-b','transcript',[b]);grid.sync();const before=tops();
  const saved=row('b-saved',{height:90,saved:'post-b'});b.hidden=true;grid.claim('post-b','transcript',[b,saved]);grid.sync();
  return {before,after:tops(),height:saved.offsetHeight,holds:list.querySelectorAll('.grid-hold').length}});
 assert.equal(r.after['b-saved'],r.before.b);assert.equal(r.after.c,r.before.c);assert.equal(r.after.a,r.before.a);
 assert(r.height>=140,'the copy is shorter than the row it replaced: '+r.height);assert.equal(r.holds,0);
});

await scene('a row replaced in the same spot without an id keeps the position',async page=>{
 const r=await page.evaluate(()=>{row('a');const b=row('b');row('c');grid.sync();const before=tops();
  const again=document.createElement('li');again.id='b2';again.textContent='b2';again.style.height='60px';b.replaceWith(again);grid.sync();return {before,after:tops()}});
 assert.equal(r.after.b2,r.before.b);assert.equal(r.after.c,r.before.c);
});

await scene('a row that vanishes without news keeps its space, then closes',async page=>{
 const r=await page.evaluate(()=>{row('a');const b=row('b',{height:120});row('c');grid.sync();const before=tops();
  b.hidden=true;grid.sync();const held=tops(),holds=list.querySelectorAll('.grid-hold').length;window.dbg=[...list.children].map(e=>[e.id,e.className,e.style.order,e.style.height,e.offsetHeight,getComputedStyle(e).display]);
  b.hidden=false;grid.sync();const back=tops();
  b.hidden=true;grid.sync();clock+=6000;grid.sync();return {dbg,before,held,holds,back,closed:tops(),left:list.querySelectorAll('.grid-hold').length}});
 assert.equal(r.holds,1);assert.equal(r.held.c,r.before.c,'the row below moved while the space was held '+JSON.stringify([r.dbg,r.before,r.held]));
 assert.equal(r.back.b,r.before.b);assert.equal(r.back.c,r.before.c);
 assert.equal(r.left,0);assert.equal(r.closed.c,r.before.c-120);
});

await scene('a listed post keeps its space for two minutes, and a removal closes it at once',async page=>{
 const r=await page.evaluate(()=>{row('a');const b=row('b',{height:100,saved:'post-b'});row('c');grid.claim('post-b','text',[b]);grid.sync();const before=tops();
  b.remove();grid.sync();clock+=100_000;grid.sync();const waiting=tops();
  const again=row('b-again',{height:100,saved:'post-b'});grid.claim('post-b','text',[again]);grid.sync();const back=tops();
  grid.release('post-b');again.remove();grid.sync();return {before,waiting,back,gone:tops()}});
 assert.equal(r.waiting.c,r.before.c);assert.equal(r.back['b-again'],r.before.b);assert.equal(r.gone.c,r.before.c-100);
});

await scene('a full page stays put; the next page is a link, never a jump',async page=>{
 const r=await page.evaluate(()=>{for(let i=0;i<12;i++)row('p'+i);grid.sync();const before=tops();clock+=5000;
  for(let i=12;i<15;i++){row('p'+i);grid.sync()}
  return {before,after:tops(),state:grid.state(),next:[...document.querySelectorAll('.grid-nav button')].filter(b=>b.getClientRects().length).map(b=>b.textContent),where:document.querySelector('.grid-where').textContent}});
 same(r.before,r.after,'after the page filled');assert.equal(Object.keys(r.after).length,12);
 assert.equal(r.state.pages,2);assert.equal(r.state.shown,0);assert.deepEqual(r.next,['Next page · 3 new posts']);assert.equal(r.where,'Page 1 of 2');
 await page.getByRole('button',{name:/^Next page/}).click();
 const second=await page.evaluate(()=>({order:seenOrder(),state:grid.state(),where:document.querySelector('.grid-where').textContent}));
 assert.deepEqual(second.order,['p12','p13','p14']);assert.equal(second.where,'Page 2 of 2');
 await page.getByRole('button',{name:'Earlier page'}).click();
 same(r.before,await page.evaluate(()=>tops()),'after coming back to the first page');
});

await scene('a reader arriving late opens on the newest page that has something to read',async page=>{
 const sparse=await page.evaluate(()=>{for(let i=0;i<13;i++)row('p'+i);grid.sync();return grid.state()});
 assert.equal(sparse.pages,2);assert.equal(sparse.shown,0,'a newest page with one post should not be the welcome');
 const fuller=await page.evaluate(()=>{for(let i=13;i<17;i++)row('p'+i);grid.sync();return {state:grid.state(),order:seenOrder()}});
 assert.equal(fuller.state.shown,1);assert.deepEqual(fuller.order,['p12','p13','p14','p15','p16']);
});

await scene('a page fills from the top: later posts wait briefly for one that has not arrived',async page=>{
 const r=await page.evaluate(()=>{grid.claim('one','transcript',[]);grid.claim('two','photo',[]);const c=row('c',{saved:'three'});grid.claim('three','text',[c]);grid.sync();
  const waiting=Object.keys(tops());
  const a=row('a',{saved:'one',height:80});grid.claim('one','transcript',[a]);grid.sync();const first=Object.keys(tops());
  clock+=3500;grid.sync();const shownAnyway=tops(),block=document.querySelector('.grid-hold[data-grid-waiting]')?.offsetHeight;
  const b=row('b',{saved:'two',height:240});grid.claim('two','photo',[b]);grid.sync();return {waiting,first,shownAnyway,block,filled:tops(),order:seenOrder()}});
 assert.deepEqual(r.waiting,[]);assert.deepEqual(r.first,['a']);
 assert('c' in r.shownAnyway,'a post must not wait for ever behind a missing one');assert.equal(r.block,240);
 assert.equal(r.filled.c,r.shownAnyway.c,'the late picture moved the post under it');assert.deepEqual(r.order,['a','b','c']);
});

await scene('the parts of a moment stay under its head',async page=>{
 const order=await page.evaluate(()=>{row('old');grid.sync();row('part2',{part:true});row('part1',{part:true});row('head');grid.sync();row('new');grid.sync();return seenOrder()});
 assert.deepEqual(order,['old','head','part1','part2','new']);
});

await scene('turning steady pages off leaves the list as the renderers made it',async page=>{
 const r=await page.evaluate(()=>{for(let i=0;i<14;i++)row('p'+i,{saved:'id'+i});grid.claim('id3','text',[document.getElementById('p3')]);grid.sync();document.getElementById('p5').hidden=true;grid.sync();grid.disable();
  return {styled:[...list.children].filter(e=>e.style.order||e.style.minHeight||e.hasAttribute('data-grid-away')||e.dataset.gridPage).length,extra:document.querySelectorAll('.grid-hold,.grid-nav').length,attr:list.dataset.grid??null,order:seenOrder()[0]}});
 assert.deepEqual(r,{styled:0,extra:0,attr:null,order:'p13'});
});

await browser.close();
console.log(failed?`FAIL: ${failed} scene(s)`:'PASS: steady pages hold every position');
process.exit(failed?1:0);

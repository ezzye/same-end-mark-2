// The feed in pages (ADR-109, ADR-110): exercise renderer-style updates in an isolated feed.
// Run from apps/family-pilot with PILOT_BROWSER, PILOT_VERSION and a fresh absolute
// PILOT_REPORT. Installed WebKit and Firefox run after Chrome's cleanup passes.
// PILOT_GRID_ENGINES=chromium,webkit,firefox requires every selected engine.
import assert from 'node:assert/strict';
import {access,readFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import {build} from 'esbuild';
import {firefox,webkit} from 'playwright';
import {launchResourceBrowser} from './owned-resource-browser.mjs';

const optionalEngines={webkit,firefox};
const requested=process.env.PILOT_GRID_ENGINES;
const engines=requested?.split(',').map(name=>name.trim())??['chromium',...Object.keys(optionalEngines)];
assert(engines.every(name=>name==='chromium'||Object.hasOwn(optionalEngines,name))&&new Set(engines).size===engines.length,
 'Set PILOT_GRID_ENGINES to a comma-separated selection of chromium,webkit,firefox');
const {outputFiles}=await build({stdin:{contents:"export {createGridView} from './src/grid-view';export {TEMPLATES} from './src/grid-page';export {createTimelineView} from './src/timeline-view';",resolveDir:'.',loader:'ts'},bundle:true,format:'iife',globalName:'steady',target:['chrome120','safari17','firefox120'],write:false});
const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
const css=[...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map(([,rules])=>rules).join('\n');
assert(css,'Expected the room stylesheet in index.html');
const fixture=`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<style>${css}
 [hidden]{display:none!important}#room-timeline{margin:0}
 /* Positions here are measured without the space between cards. */
 body.room-story #room-timeline[data-grid]{gap:0}
 #room-timeline>li{position:relative;padding:0 0 22px}
</style>
<body class="room-story"><div id="room-feed">
 <div class="composer"><label>Message <input id="chat-text" type="text"></label></div>
 <div id="room-stream">
  <div class="se-feed-head"><h2>Room feed</h2></div>
  <ol id="room-timeline" tabindex="0" aria-label="Room feed"></ol>
 </div>
</div><script>${outputFiles[0].text}</script>`;

const scenes=[];
let failed=0;
function scene(name,run){scenes.push({name,run});}
async function runScene(engine,page,{name,run}){
 const pageErrors=[];
 const capture=error=>pageErrors.push(error.message);
 try{
  await page.goto('about:blank');
  await page.setViewportSize({width:390,height:844});
  page.on('pageerror',capture);
  await page.setContent(fixture);
  await page.evaluate(()=>{
   const list=document.getElementById('room-timeline');
   window.list=list;
   window.clock=1000;
   // A fixed template, so these scenes do not change when feed-pages.json is edited.
   const template={...steady.TEMPLATES.lean,posts:12,limits:{video:8,picture:6,sound:6},pictures:'press'};
   window.grid=steady.createGridView({list,template,now:()=>window.clock});
   // A row as a renderer makes it: newest first in the list.
   window.row=(name,o={})=>{
    const li=document.createElement('li');
    li.id=name;
    li.textContent=name;
    li.style.height=(o.height??60)+'px';
    if(o.type)li.dataset.entryType=o.type;
    if(o.saved)li.dataset.savedPost=o.saved;
    if(o.part)li.dataset.moment='part';
    if(o.action){
     const action=document.createElement('input');
     action.id=`control-${name}`;
     action.setAttribute('aria-label',`Control for ${name}`);
     li.append(action);
    }
    list.prepend(li);
    return li;
   };
   window.tops=()=>Object.fromEntries([...list.children].filter(e=>e.id&&e.getClientRects().length).map(e=>[e.id,Math.round(e.getBoundingClientRect().top+scrollY)]));
   window.domOrder=()=>Object.keys(tops());
   window.seenOrder=()=>Object.entries(tops()).sort((a,b)=>a[1]-b[1]).map(x=>x[0]);
   window.signedSnapshot=(count,native=new Map())=>{
    for(let i=native.size;i<count;i++){
     const id='signed-'+i;
     native.set(id,row(id,{type:'text',saved:id}));
    }
    grid.setEntries([...native.keys()].map(id=>({id,kind:'text'})),native);
    grid.sync();
    return native;
   };
  });
  await run(page);
  assert.deepEqual(pageErrors,[],'uncaught browser page errors');
  console.log(`ok   [${engine}] ${name}`);
 }catch(error){
  failed++;
  console.log(`FAIL [${engine}] ${name}: ${String(error?.message??error).slice(0,700)}`);
 }
 finally{page.off('pageerror',capture);}
}
async function runScenes(engine,browser){
 const context=await browser.newContext({viewport:{width:390,height:844}});
 try{
   const page=await context.newPage();
   page.setDefaultTimeout(5000);
   for(const test of scenes)await runScene(engine,page,test);
 }finally{await context.close();}
}
const same=(before,after,why)=>{
 for(const [id,top] of Object.entries(before))assert.equal(after[id],top,`${why}: ${id} moved from ${top} to ${after[id]}`);
};

scene('new posts go underneath and move nothing',async page=>{
 const steps=await page.evaluate(()=>{const out=[];for(const n of ['a','b','c','d','e']){row(n,{height:40+n.charCodeAt(0)%3*30});grid.sync();out.push(tops())}return {out,order:seenOrder(),dom:domOrder()}});
 for(let i=1;i<steps.out.length;i++)same(steps.out[i-1],steps.out[i],'after post '+(i+1));
 assert.deepEqual(steps.order,['a','b','c','d','e']);
 assert.deepEqual(steps.dom,steps.order);
});

scene('renderer reordering without moveBefore preserves visual, DOM and Tab order',async page=>{
 const {before,after,dom}=await page.evaluate(()=>{
  Object.defineProperty(list,'moveBefore',{value:undefined});
  for(const n of ['a','b','c','d','e','f'])row(n,{action:true});
  grid.sync();
  const before=tops();
  for(const id of ['c','a','f','b','e','d'])list.append(document.getElementById(id));
  grid.sync();
  return {before,after:tops(),dom:domOrder()};
 });
 assert.equal(Object.keys(after).length,6);same(before,after,'after reordering');
 assert.deepEqual(dom,['a','b','c','d','e','f']);
 await page.locator('#room-timeline').focus();
 for(const id of dom){
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(()=>document.activeElement.id),`control-${id}`);
 }
});

scene('a saved copy takes the place and the height of its live row',async page=>{
 const r=await page.evaluate(()=>{const a=row('a'),b=row('b',{height:140}),c=row('c');grid.claim('post-b','transcript',[b]);grid.sync();const before=tops();
  const saved=row('b-saved',{height:90,saved:'post-b'});b.hidden=true;grid.claim('post-b','transcript',[b,saved]);grid.sync();
  return {before,after:tops(),height:saved.offsetHeight,holds:list.querySelectorAll('.grid-hold').length}});
 assert.equal(r.after['b-saved'],r.before.b);assert.equal(r.after.c,r.before.c);assert.equal(r.after.a,r.before.a);
 assert(r.height>=140,'the copy is shorter than the row it replaced: '+r.height);assert.equal(r.holds,0);
});

scene('a clip shortcut follows only the visible copy of the same signed post',async page=>{
 const result=await page.evaluate(()=>{
  const live=row('live'),saved=row('saved',{saved:'clip:one'}),other=row('other',{saved:'clip:two'});
  grid.claim('clip:one','video',[live,saved]);
  grid.claim('clip:two','video',[other]);
  saved.hidden=true;grid.sync();
  const go=()=>{
   const shown=grid.revealElement(live);
   if(!shown)return null;
   shown.tabIndex=-1;shown.focus({preventScroll:true});
   return document.activeElement.id;
  };
  const first=go();
  live.toggleAttribute('data-kept-replaced',true);saved.hidden=false;grid.sync();
  const second=go();
  saved.hidden=true;grid.sync();
  return [first,second,go()];
 });
 assert.deepEqual(result,['live','saved',null]);
});

scene('a row replaced in the same spot without a signed id keeps the position',async page=>{
 const r=await page.evaluate(()=>{row('a');const b=row('b');row('c');grid.sync();const before=tops();
  const again=document.createElement('li');again.id='b2';again.textContent='b2';again.style.height='60px';b.replaceWith(again);grid.sync();return {before,after:tops()}});
 assert.equal(r.after.b2,r.before.b);assert.equal(r.after.c,r.before.c);
});

scene('a row that vanishes without news keeps its space, then closes',async page=>{
 const r=await page.evaluate(()=>{row('a');const b=row('b',{height:120});row('c');grid.sync();const before=tops();
  b.hidden=true;grid.sync();const held=tops(),holds=list.querySelectorAll('.grid-hold').length;window.dbg=[...list.children].map(e=>[e.id,e.className,e.style.order,e.style.height,e.offsetHeight,getComputedStyle(e).display]);
  b.hidden=false;grid.sync();const back=tops();
  b.hidden=true;grid.sync();clock+=6000;grid.sync();return {dbg,before,held,holds,back,closed:tops(),left:list.querySelectorAll('.grid-hold').length}});
 assert.equal(r.holds,1);assert.equal(r.held.c,r.before.c,'the row below moved while the space was held '+JSON.stringify([r.dbg,r.before,r.held]));
 assert.equal(r.back.b,r.before.b);assert.equal(r.back.c,r.before.c);
 assert.equal(r.left,0);assert.equal(r.closed.c,r.before.c-120);
});

scene('a listed post keeps its space for two minutes, and a removal closes it at once',async page=>{
 const r=await page.evaluate(()=>{row('a');const b=row('b',{height:100,saved:'post-b'});row('c');grid.claim('post-b','text',[b]);grid.sync();const before=tops();
  b.remove();grid.sync();clock+=100_000;grid.sync();const waiting=tops();
  const again=row('b-again',{height:100,saved:'post-b'});grid.claim('post-b','text',[again]);grid.sync();const back=tops();
  grid.release('post-b');again.remove();grid.sync();return {before,waiting,back,gone:tops()}});
 assert.equal(r.waiting.c,r.before.c);assert.equal(r.back['b-again'],r.before.b);assert.equal(r.gone.c,r.before.c-100);
});

scene('a full page stays put until the reader turns the page',async page=>{
 const r=await page.evaluate(()=>{for(let i=0;i<12;i++)row('p'+i,{action:true});grid.sync();const before=tops();
  for(let i=12;i<15;i++){row('p'+i,{action:true});grid.sync()}
  return {before,after:tops(),state:grid.state(),numbers:[...document.querySelectorAll('.grid-head .grid-number')].map(b=>b.getAttribute('aria-label')),where:document.querySelector('.grid-where').textContent}});
 same(r.before,r.after,'after the page filled');assert.equal(Object.keys(r.after).length,12);
 assert.equal(r.state.pages,2);assert.equal(r.state.shown,0);assert.deepEqual(r.numbers,['Page 1','Page 2, latest, 3 new posts']);assert.equal(r.where,'Page 1 of 2');
 assert.equal(await page.getByRole('textbox',{name:'Control for p12'}).count(),0);
 const next=page.locator('.grid-head').getByRole('button',{name:'Next page',exact:true});
 await next.focus();
 await page.keyboard.press('Enter');
 const second=await page.evaluate(()=>({order:seenOrder(),dom:domOrder(),state:grid.state(),where:document.querySelector('.grid-where').textContent}));
 assert.deepEqual(second.order,['p12','p13','p14']);assert.equal(second.where,'Page 2 of 2');
 assert.deepEqual(second.dom,second.order);
 assert.equal(second.state.shown,1);
 assert.equal(await page.evaluate(()=>document.activeElement.classList.contains('grid-where')),true,
  'turning a page did not move focus to its status');
 assert.equal(await page.getByRole('textbox',{name:'Control for p0'}).count(),0);
 assert.equal(await page.getByRole('textbox',{name:'Control for p12'}).count(),1);
 await page.locator('#room-timeline').focus();
 await page.keyboard.press('Tab');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'control-p12');
 assert.deepEqual(await page.evaluate(()=>{
  const ids=[...document.querySelectorAll('[id]')].map(e=>e.id);
  return {unique:new Set(ids).size===ids.length,root:list===document.getElementById('room-timeline')};
 }),{unique:true,root:true});
 await page.locator('.grid-head').getByRole('button',{name:'Page 1',exact:true}).click();
 same(r.before,await page.evaluate(()=>tops()),'after coming back to the first page');
});

scene('a populated initial signed snapshot opens at the newest usable page',async page=>{
 const initial=await page.evaluate(()=>{
  signedSnapshot(17);
  return {page:grid.state().shown,order:seenOrder(),dom:domOrder()};
 });
 assert.deepEqual(initial.order,['signed-12','signed-13','signed-14','signed-15','signed-16']);
 assert.deepEqual(initial.dom,initial.order);
 assert.equal(initial.page,1);
});

scene('a sparse initial signed page stays the welcome after later signed arrivals',async page=>{
 const result=await page.evaluate(()=>{
  const rows=signedSnapshot(13);
  const before={page:grid.state().shown,top:tops()};
  signedSnapshot(17,rows);
  return {before,page:grid.state().shown,top:tops(),dom:domOrder()};
 });
 assert.equal(result.before.page,0);
 assert.equal(result.page,0);
 assert.deepEqual(result.dom,Array.from({length:12},(_,i)=>'signed-'+i));
 same(result.before.top,result.top,'after the signed snapshot expanded');
 assert.equal(await page.locator('.grid-head').getByRole('button',{name:'Page 2, latest, 5 new posts'}).count(),1);
});

scene('a page fills from the top: later posts wait briefly for one that has not arrived',async page=>{
 const r=await page.evaluate(()=>{grid.claim('one','transcript',[]);grid.claim('two','photo',[]);const c=row('c',{saved:'three'});grid.claim('three','text',[c]);grid.sync();
  const waiting=Object.keys(tops());
  const a=row('a',{saved:'one',height:80});grid.claim('one','transcript',[a]);grid.sync();const first=Object.keys(tops());
  clock+=3500;grid.sync();const shownAnyway=tops(),reserve=document.querySelector('.grid-hold[data-grid-waiting]');
  const block=reserve?.offsetHeight,reserveHidden=reserve?.getAttribute('aria-hidden');
  const b=row('b',{saved:'two',height:240});grid.claim('two','photo',[b]);grid.sync();
  return {waiting,first,shownAnyway,block,reserveHidden,reserve:grid.template().reserve.picture,filled:tops(),order:seenOrder(),dom:domOrder(),autoPictures:grid.autoPictures()}});
 assert.deepEqual(r.waiting,[]);assert.deepEqual(r.first,['a']);
 assert('c' in r.shownAnyway,'a post must not wait for ever behind a missing one');assert.equal(r.block,r.reserve);
 assert.equal(r.reserveHidden,'true');
 assert.equal(r.autoPictures,false);
 assert.equal(r.filled.c,r.shownAnyway.c,'the late picture moved the post under it');assert.deepEqual(r.order,['a','b','c']);
 assert.deepEqual(r.dom,r.order);
});

scene('a direct destination can be opened during an earlier wait, and verified deletion closes the empty slot',async page=>{
 const r=await page.evaluate(()=>{
  const target=row('target',{saved:'target',action:true});
  grid.setEntries([{id:'pending',kind:'photo'},{id:'target',kind:'text'}],new Map([['target',target]]));
  grid.sync();
  const before=domOrder();
  grid.revealElement(target.querySelector('input'));
  target.querySelector('input').focus();
  const opened=domOrder(),focused=document.activeElement.id;
  grid.setEntries([{id:'target',kind:'text'}],new Map([['target',target]]));
  grid.sync();
  return {before,opened,focused,holds:grid.state().held,order:domOrder()};
 });
 assert.deepEqual(r,{before:[],opened:['target'],focused:'control-target',holds:0,order:['target']});
});

scene('large signed histories reserve only the active page and skip empty page numbers',async page=>{
 const r=await page.evaluate(()=>{
  const entries=Array.from({length:1200},(_,index)=>({id:'ledger-'+index,kind:'text'}));
  grid.setEntries(entries);grid.sync();
  const before=grid.state();
  grid.setEntries(entries.slice(1000,1012));grid.sync();
  return {before,after:grid.state(),rows:list.children.length};
 });
 assert.equal(r.before.pages,100);
 assert.equal(r.before.held,12);
 assert(r.after.pages<=2);
 assert(r.rows<=12);
});

scene('an existing media element and its focused control stay attached when a post arrives',async page=>{
 const state=await page.evaluate(()=>{
  Object.defineProperty(list,'moveBefore',{value:undefined});
  const mediaRow=row('media',{type:'clip',action:true,height:200});
  const control=mediaRow.querySelector('input');
  const media=document.createElement('video');
  media.preload='none';
  media.muted=true;
  mediaRow.append(media);
  grid.sync();
  control.value='preserved';
  control.focus();
  control.setSelectionRange(2,5);
  const changes=new MutationObserver(()=>{});
  changes.observe(list,{childList:true});
  row('new-post');
  grid.sync();
  const removed=changes.takeRecords().some(record=>[...record.removedNodes].includes(mediaRow));
  changes.disconnect();
  return {
   connected:media.isConnected&&document.querySelector('video')===media,
   focus:document.activeElement===control,
   value:control.value,
   selection:[control.selectionStart,control.selectionEnd],
   removed,
   order:domOrder(),
  };
 });
 // This checks DOM continuity during a renderer update. The video has no source.
 assert.deepEqual(state,{connected:true,focus:true,value:'preserved',selection:[2,5],removed:false,order:['media','new-post']});
});

scene('on a phone the composer scrolls away with the page; on a wide screen it stays beside the feed',async page=>{
 const position=()=>page.locator('.composer').evaluate(el=>getComputedStyle(el).position);
 assert.equal(await position(),'static');
 await page.setViewportSize({width:1024,height:900});
 assert.equal(await position(),'sticky');
 await page.setViewportSize({width:390,height:844});
});

scene('page numbers run in order with the latest last, and a long book shows the ends and the neighbours',async page=>{
 const labels=()=>page.evaluate(()=>[...document.querySelector('.grid-head .grid-numbers').children].map(li=>(li.querySelector('[aria-current]')?'*':'')+(li.querySelector('button')?.firstChild?.textContent??li.textContent).trim()));
 await page.evaluate(()=>signedSnapshot(9*12));
 const start=await page.evaluate(()=>grid.state().shown);
 assert.equal(start,8,'a reader arriving at a full book opens on the latest page');
 assert.deepEqual(await labels(),['1','…','6','7','8','*9']);
 await page.locator('.grid-head').getByRole('button',{name:'Page 1',exact:true}).click();
 assert.deepEqual(await labels(),['*1','2','3','4','…','9']);
 await page.locator('.grid-head').getByRole('button',{name:'Page 3',exact:true}).click();
 assert.deepEqual(await labels(),['1','2','*3','4','…','9']);
 assert.equal(await page.locator('.grid-head').getByRole('button',{name:'Previous page'}).isEnabled(),true);
 const last=page.locator('.grid-head .grid-number').last();
 assert.equal(await last.getAttribute('aria-label'),'Page 9, latest');
 await last.click();
 assert.equal(await page.locator('.grid-head').getByRole('button',{name:'Next page'}).isDisabled(),true);
});

scene('the list keeps its space before there is a second page, so the first page never moves down',async page=>{
 const r=await page.evaluate(()=>{for(let i=0;i<12;i++)row('f'+i);grid.sync();const before=tops();row('f12');grid.sync();return {before,after:tops(),pages:grid.state().pages};});
 assert.equal(r.pages,2);same(r.before,r.after,'when the second page appeared');
});

scene('caption-first clips use their video slots before any video arrives',async page=>{
 const result=await page.evaluate(()=>{
  const clips=Array.from({length:10},(_,i)=>row('clip-'+i,{type:'clip'}));
  for(const clip of clips)clip.dataset.postFormat='text';
  grid.sync();
  const slots=()=>clips.map(clip=>[clip.dataset.gridPage,clip.dataset.gridKind]);
  const before=slots();
  for(const clip of clips)clip.dataset.postFormat='video';
  grid.sync();
  return {before,after:slots(),visible:domOrder()};
 });
 const expected=Array.from({length:10},(_,i)=>[i<8?'0':'1','video']);
 assert.deepEqual(result.before,expected);
 assert.deepEqual(result.after,expected);
 assert.deepEqual(result.visible,Array.from({length:8},(_,i)=>'clip-'+i));
});

scene('same-minute chat keeps the same reading order in a batch and one post at a time',async page=>{
 const result=await page.evaluate(()=>{
  const messages=['first','second','third'];
  const message=(name,i)=>{
   const chat=row(name,{type:'text'});
   if(i>0)chat.dataset.chatContinuation='true';
  };
  messages.forEach((name,i)=>{message(name,i);grid.sync()});
  const incremental=domOrder();
  grid.reset();
  list.replaceChildren();
  messages.forEach(message);
  const rendered=[...list.children];
  // Before the first grid pass, the newest row is the first in the DOM.
  rendered.forEach((chat,i)=>{if(i>0)chat.dataset.chatContinuation='true';else delete chat.dataset.chatContinuation});
  grid.sync(rendered);
  return {incremental,batch:domOrder()};
 });
 assert.deepEqual(result,{incremental:['first','second','third'],batch:['first','second','third']});
});

scene('more posts on the latest page update its badge without replacing the focused button',async page=>{
 await page.evaluate(()=>{window.latestRows=signedSnapshot(17)});
 const pager=page.locator('.grid-head .grid-pager');
 await pager.getByRole('button',{name:'Page 1',exact:true}).click();
 const latest=pager.getByRole('button',{name:'Page 2, latest',exact:true});
 await latest.focus();
 await page.evaluate(()=>{
  window.focusedPageButton=document.activeElement;
  signedSnapshot(19,latestRows);
 });
 assert.equal(await page.evaluate(()=>focusedPageButton.isConnected&&document.activeElement===focusedPageButton),true);
 assert.equal(await pager.getByRole('button',{name:'Page 2, latest, 2 new posts',exact:true}).count(),1);
 await page.keyboard.press('Enter');
 assert.equal(await page.evaluate(()=>grid.state().shown),1);
 assert.equal(await pager.getByRole('button',{name:'Page 2, latest',exact:true}).count(),1);
});

scene('a late poster fits the reserved frame and a mounted player replaces it',async page=>{
 const frame=await page.evaluate(()=>{
  list.dataset.socialFeed='true';
  const clip=row('clip-with-poster',{type:'clip'});
  const media=document.createElement('div'),poster=document.createElement('figure');
  media.className='card-media';media.setAttribute('data-poster-reserved','');
  poster.className='video-placeholder';poster.hidden=true;media.append(poster);clip.append(media);
  grid.sync();
  const waitingHeight=media.getBoundingClientRect().height;
  poster.hidden=false;
  const posterHeight=media.getBoundingClientRect().height;
  const before=getComputedStyle(poster).display;
  media.classList.add('card-media-active');
  return {waitingHeight,posterHeight,before,after:getComputedStyle(poster).display};
 });
 assert(frame.waitingHeight>0);
 assert.equal(frame.waitingHeight,frame.posterHeight);
 assert.equal(frame.before,'grid');
 assert.equal(frame.after,'none');
});

scene('a Lean clip offers an explicit picture load with no video or automatic pictures',async page=>{
 const id='extra:lean-clip:1200:fixture-hash';
 await page.evaluate(id=>{
  const clip={clipId:'lean-clip',caption:'The game continues.',issuedAtMs:1000,durationMs:2000,totalBytes:1024};
  const state={available:0,local:false,busy:false,momentPicture:{local:false,reported:true,requestId:id}};
  window.pictureRequests=[];
  const view=steady.createTimelineView(list,document.createElement('p'),grid.focusTarget,()=>state,()=>{},undefined,undefined,undefined,undefined,undefined,request=>{
   pictureRequests.push(request);
   state.momentPicture.loading=true;
   view.render(items);
  });
  view.setPlaceRows(grid);
  view.setSocialFeed(true);
  const items=[{type:'clip',key:'clip:lean-clip',value:clip}];
  view.render(items);
  window.deliverPicture=()=>{
   const canvas=document.createElement('canvas');
   canvas.width=32;canvas.height=18;
   state.poster={url:canvas.toDataURL('image/png'),width:32,height:18,id};
   state.momentPicture.loading=false;
   view.render(items);
  };
 },id);
 assert.equal(await page.evaluate(()=>grid.autoPictures()),false);
 assert.deepEqual(await page.evaluate(()=>pictureRequests),[]);
 const load=page.getByRole('button',{name:/^Load picture:/});
 await load.focus();
 await page.keyboard.press('Enter');
 assert.deepEqual(await page.evaluate(()=>pictureRequests),[id]);
 const waiting=page.getByRole('button',{name:/^Loading picture/});
 assert(await waiting.isDisabled());
 await page.evaluate(()=>deliverPicture());
 const open=page.getByRole('button',{name:/^Open image:/});
 await open.waitFor({state:'visible'});
 assert(await open.evaluate(button=>document.activeElement===button));
 await page.keyboard.press('Enter');
 assert.equal(await page.getByRole('button',{name:/^Close image:/}).getAttribute('aria-expanded'),'true');
});

scene('reset clears the previous room’s page and permits the same post id in a new context',async page=>{
 const result=await page.evaluate(()=>{
  for(let i=0;i<12;i++)row('old-'+i);
  grid.sync();
  const old=row('old-shared',{saved:'shared-id'});
  grid.claim('shared-id','text',[old]);
  grid.claim('old-photo','photo',[]);
  grid.titles(new Map([[1,'Old room']]));
  grid.sync();
  grid.reveal('shared-id');
  const before={page:grid.state().shown,held:grid.state().held,title:document.querySelector('.grid-where').textContent};
  grid.reset();
  list.replaceChildren();
  const fresh=row('new-shared',{saved:'shared-id'});
  grid.claim('shared-id','text',[fresh]);
  grid.sync();
  return {before,after:{page:grid.state().shown,pages:grid.state().pages,places:grid.state().places,
   held:grid.state().held,order:domOrder(),where:grid.where('shared-id')?.page,
   title:document.querySelector('.grid-where').textContent}};
 });
 assert.equal(result.before.page,1);
 assert.equal(result.before.held,1);
 assert.match(result.before.title,/Old room/);
 assert.deepEqual(result.after,{page:0,pages:1,places:1,held:0,order:['new-shared'],where:0,title:''});
});

scene('the parts of a moment stay under its head',async page=>{
 const {order,dom}=await page.evaluate(()=>{row('old');grid.sync();row('part2',{part:true});row('part1',{part:true});row('head');grid.sync();row('new');grid.sync();return {order:seenOrder(),dom:domOrder()}});
 assert.deepEqual(order,['old','head','part1','part2','new']);
 assert.deepEqual(dom,order);
});

// Exercise the production picture markup and styles here. Playback, muting
// and source changes are covered separately in the player checks.
scene('a video post leaves a compact live picture, a return button and reachable chat',async page=>{
 const picture=html.match(/<section id="room-live-player"[\s\S]*?<\/section>/)?.[0];
 assert(picture);
 await page.evaluate(markup=>{
  const main=document.createElement('div'),feed=document.getElementById('room-feed');
  main.id='room-main';main.className='room-main';feed.before(main);
  main.innerHTML=markup;main.append(feed);
  const composer=feed.querySelector('.composer');
  composer.id='room-composer';composer.classList.add('chat-panel');
  composer.innerHTML='<button style="float:right">Talk</button>';
  document.getElementById('room-live-player').hidden=false;
  feed.style.minHeight='2400px';
 },picture);
 const back=page.locator('#room-live-post-return');
 assert(await back.isHidden());
 for(const width of [320,390,1280]){
  await page.setViewportSize({width,height:800});
  for(const saved of [true,false]){
   const boxes=await page.evaluate(saved=>{
    const panel=document.getElementById('room-live-player'),list=document.getElementById('room-timeline');
    panel.toggleAttribute('data-post-video',!saved);
    list.innerHTML=saved?'<li class="kept-story"><video controls></video></li>':'<li><video controls></video></li>';
    window.scrollTo({top:600,behavior:'instant'});
    const box=s=>document.querySelector(s).getBoundingClientRect().toJSON();
    return {panel:box('#room-live-player'),back:box('#room-live-post-return'),talk:box('#room-composer button')};
   },saved);
   assert(boxes.panel.height<=64&&boxes.back.height>=44&&boxes.back.left>=0&&boxes.back.right<=width);
   if(width>=920)assert(boxes.talk.top>=boxes.panel.bottom,'chat must sit below the compact picture');
   await page.evaluate(()=>{
    document.getElementById('room-timeline').replaceChildren();
    document.getElementById('room-live-player').removeAttribute('data-post-video');
   });
   assert(await back.isHidden());
  }
 }
});

for(const engine of engines){
 if(engine==='chromium'){
  const executablePath=process.env.PILOT_BROWSER,version=process.env.PILOT_VERSION;
  assert(executablePath?.startsWith('/')&&version&&process.env.PILOT_REPORT?.startsWith('/'),
   'Set PILOT_BROWSER, PILOT_VERSION and a fresh absolute PILOT_REPORT for owned Chrome');
  const owned=await launchResourceBrowser({executablePath,version,label:'grid-view',
   args:process.env.FEED_NO_SANDBOX==='0'?[]:['--no-sandbox']});
  try{
   console.log(`[chromium] Chrome ${owned.browser.version()}`);
   await runScenes(engine,owned.browser);
  }finally{
   const audit=await owned.close();
   assert(audit.passed,'Owned Chrome cleanup or resource verification failed. See PILOT_REPORT.resources.json');
   console.log('[chromium] owned browser cleanup verified');
  }
  continue;
 }

 const browserType=optionalEngines[engine];
 try{
  await access(browserType.executablePath(),constants.X_OK);
 }catch(error){
  if(requested||error.code!=='ENOENT')throw error;
  console.log(`SKIP [${engine}] Playwright browser is not installed`);
  continue;
 }
 const browser=await browserType.launch({headless:true,timeout:15000});
 try{
  console.log(`[${engine}] ${browser.version()}`);
  await runScenes(engine,browser);
 }finally{
  await browser.close();
  assert(!browser.isConnected(),`Playwright ${engine} did not disconnect after closing`);
  console.log(`[${engine}] Playwright browser closed`);
 }
}
console.log(failed?`FAIL: ${failed} scene(s)`:'PASS: feed pages hold every position on the engines tested');
process.exitCode=failed?1:0;

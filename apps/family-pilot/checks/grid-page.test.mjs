import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import config from '../feed-pages.json' with {type:'json'};

const {outputFiles}=await build({entryPoints:['src/grid-page.ts'],bundle:true,format:'esm',write:false});
const {chooseTemplate,createGridBook,readTemplates,slotKind,TEMPLATES}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'));

test('a browser that says nothing about itself gets the standard page',()=>{
 assert.equal(chooseTemplate({}).name,'standard');
 assert.equal(chooseTemplate({cores:8}).name,'standard','cores alone do not make a device rich');
});

test('a slow link or a small device gets the lean page, whatever else is true',()=>{
 for(const d of [{saveData:true,memoryGb:16,cores:12},{effectiveType:'3g'},{effectiveType:'2g'},{downlinkMbps:1.2,memoryGb:8,cores:8},{memoryGb:2,cores:8},{cores:2,downlinkMbps:50}])
  assert.equal(chooseTemplate(d).name,'lean',JSON.stringify(d));
 assert.equal(chooseTemplate({saveData:true}).pictures,'press');
});

test('a fast link on a large device gets the rich page',()=>{
 assert.equal(chooseTemplate({memoryGb:8,cores:8,downlinkMbps:10,effectiveType:'4g'}).name,'rich');
 assert.equal(chooseTemplate({memoryGb:8,cores:8}).name,'rich','no link report is not a slow link');
 assert.equal(chooseTemplate({memoryGb:8,cores:8,downlinkMbps:5}).name,'standard');
 assert.equal(chooseTemplate({memoryGb:4,cores:8,downlinkMbps:50}).name,'standard');
});

test('what a page holds comes from feed-pages.json',()=>{
 for(const name of ['lean','standard','rich']){
  const t=config.templates[name],tpl=TEMPLATES[name];
  assert.equal(tpl.posts,t.posts);
  assert.deepEqual(tpl.limits,{video:t.videos,picture:t.pictures,sound:t.sounds});
  assert.equal(tpl.pictures,t.pictureLoading);
 }
});

test('a page holds twice the videos it held under ADR-109',()=>{
 // ADR-109: units of 12, 20 and 30, a video costing 3, so at most 4, 6 and 10 videos a page.
 const before={lean:4,standard:6,rich:10};
 for(const [name,videos] of Object.entries(before)){
  const book=createGridBook(TEMPLATES[name]);
  let n=0;while(book.next('video').page===0)n++;
  assert.equal(n,videos*2,name);
 }
});

test('places are handed out in order and never change',()=>{
 const book=createGridBook(TEMPLATES.lean),given=[];
 for(let i=0;i<60;i++)given.push(book.next(i%5===0?'video':'words'));
 assert.deepEqual(given.map(s=>s.n),[...given.keys()]);
 for(let i=1;i<given.length;i++)assert(given[i].page>=given[i-1].page);
 assert.equal(book.size(),60);assert.equal(book.pages(),given.at(-1).page+1);
});

test('a page closes at its total, or when one kind reaches its limit',()=>{
 const t={...TEMPLATES.lean,posts:5,limits:{video:2,picture:3,sound:3}};
 const words=createGridBook(t);
 assert.deepEqual(Array.from({length:6},()=>words.next('chat').page),[0,0,0,0,0,1]);
 const films=createGridBook(t);
 assert.deepEqual(['video','words','video','video'].map(k=>films.next(k).page),[0,0,0,1],'a third video opens the next page');
 const fresh=createGridBook(t);
 for(const k of ['video','video'])fresh.next(k);
 assert.equal(fresh.next('picture').page,0,'other kinds still fit beside two videos');
});

test('a config that cannot work is refused, with the field named',()=>{
 const broken=structuredClone(config);
 broken.templates.standard.videos=0;
 assert.throws(()=>readTemplates(broken),/templates\.standard\.videos/);
 const tooMany=structuredClone(config);
 tooMany.templates.lean.videos=tooMany.templates.lean.posts+1;
 assert.throws(()=>readTemplates(tooMany),/more videos than posts/);
 const loading=structuredClone(config);
 loading.templates.rich.pictureLoading='sometimes';
 assert.throws(()=>readTemplates(loading),/pictureLoading/);
});

test('the kind of place follows the media, then the type',()=>{
 assert.equal(slotKind('clip'),'video');assert.equal(slotKind('clip','text'),'video');
 assert.equal(slotKind('text','image'),'picture');assert.equal(slotKind('photo'),'picture');assert.equal(slotKind('programme-still'),'picture');
 assert.equal(slotKind('audio'),'sound');assert.equal(slotKind('text'),'chat');
 assert.equal(slotKind('transcript'),'words');assert.equal(slotKind('commentary'),'words');assert.equal(slotKind(undefined),'words');
});

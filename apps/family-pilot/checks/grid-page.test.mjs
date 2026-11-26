import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const {outputFiles}=await build({entryPoints:['src/grid-page.ts'],bundle:true,format:'esm',write:false});
const {chooseTemplate,createGridBook,slotKind,TEMPLATES}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'));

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

test('places are handed out in order and never change',()=>{
 const book=createGridBook(TEMPLATES.lean),given=[];
 for(let i=0;i<40;i++)given.push(book.next(i%5===0?'video':'words'));
 assert.deepEqual(given.map(s=>s.n),[...given.keys()]);
 for(let i=1;i<given.length;i++)assert(given[i].page>=given[i-1].page);
 assert.equal(book.size(),40);assert.equal(book.pages(),given.at(-1).page+1);
});

test('a page closes when the next post would overfill it, and heavy posts fill it sooner',()=>{
 const words=createGridBook(TEMPLATES.lean);
 const pages=Array.from({length:13},()=>words.next('words').page);
 assert.deepEqual(pages,[...Array(12).fill(0),1]);
 const films=createGridBook(TEMPLATES.lean);
 assert.deepEqual(Array.from({length:5},()=>films.next('video').page),[0,0,0,0,1]);
 const mixed=createGridBook(TEMPLATES.lean);
 for(let i=0;i<11;i++)mixed.next('words');
 assert.equal(mixed.next('picture').page,1,'a picture that does not fit opens the next page');
});

test('a further row in a place counts against the page without splitting the place',()=>{
 const book=createGridBook(TEMPLATES.lean);
 book.next('words');for(let i=0;i<10;i++)book.extend('words');
 assert.equal(book.pages(),1);
 assert.equal(book.next('words').page,0);assert.equal(book.next('words').page,1);
});

test('one post larger than a page still gets a page',()=>{
 const book=createGridBook({...TEMPLATES.lean,capacity:2});
 assert.deepEqual([book.next('video').page,book.next('video').page,book.next('words').page],[0,1,2]);
});

test('the kind of place follows the media, then the type',()=>{
 assert.equal(slotKind('clip'),'video');assert.equal(slotKind('clip','text'),'video');
 assert.equal(slotKind('text','image'),'picture');assert.equal(slotKind('photo'),'picture');assert.equal(slotKind('programme-still'),'picture');
 assert.equal(slotKind('audio'),'sound');assert.equal(slotKind('text'),'chat');
 assert.equal(slotKind('transcript'),'words');assert.equal(slotKind('commentary'),'words');assert.equal(slotKind(undefined),'words');
});

// Native share is intercepted on the test page, so no file or invitation leaves the two fixture contexts.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {build} from 'esbuild';
import {chromium} from 'playwright';
const source=`
import {createPageView} from './src/kept-page-view';
import {savedReference} from './src/kept-page-share';
import {shortPageLink} from './src/public-room-link';
import {pageContentHash} from './page-manifest.mjs';
 window.fixture=async (owner,shortTarget)=>{
 const room='A'.repeat(22),bytes=Uint8Array.of(7,2,8,1,8,2,8),asset=await pageContentHash(bytes);
 const story={title:'Earlier play',text:'One post on the family page',session:'Sunday',by:'Host',mime:'video/mp4'};
 const body=new TextEncoder().encode(JSON.stringify(story));
 const entries=Array.from({length:76},(_,i)=>({id:'post-'+i,kind:i?'text':'clip',hash:i?('0'.repeat(60)+String(i).padStart(4,'0')):'9'.repeat(64),kept:false,sessionId:null,...(!i?{assets:[asset]}:{})}));
 const ref=await savedReference(room,'post-0');let p={roomId:room,hash:'1'.repeat(64),entries};
 window.payload=[];window.linkCalls=0;
 Object.defineProperty(navigator,'share',{value:async d=>{window.payload.push({keys:Object.keys(d),fileHash:d.files?await pageContentHash(new Uint8Array(await d.files[0].arrayBuffer())):null,text:d.text,url:d.url});}});
 Object.defineProperty(navigator,'canShare',{value:()=>true});
 const view=createPageView({roomId:room,list:document.querySelector('ol'),controls:document.querySelector('aside'),owner,
  postLink:async(r,f)=>{window.linkCalls++;return shortPageLink(location.origin,r,'j'.repeat(43),f);},
  archiveSharedTarget:()=>({reference:shortTarget?ref.slice(0,22):ref,canScroll:()=>true}),archiveOwnWords:()=>false,
  readPost:async id=>id==='post-0'?body:new TextEncoder().encode(JSON.stringify({title:'',text:'private chat words',session:'Sunday',by:'Guest'})),
  asset:async()=>bytes,held:async()=>new Set(),reachable:()=>true,change:async()=>{},budget:async()=>{},sound(){},muted:()=>true,liveMedia:()=>false});
 await view.update(p);
 window.removeSelected=()=>view.update({...p,hash:'2'.repeat(64),entries:entries.slice(1)});
 return {ref,asset,chatRef:await savedReference(room,'post-75')};
};`;
const app=await build({stdin:{contents:source,resolveDir:process.cwd()},bundle:true,platform:'browser',write:false});
const server=createServer((req,res)=>{if(req.url==='/app.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(app.outputFiles[0].contents);}else{res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><aside></aside><ol></ol><script src="/app.js"></script>');}});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
let browser,whatsappLinkLength;
try{
 browser=await chromium.launch({executablePath:process.env.PILOT_BROWSER,headless:true});const url='http://127.0.0.1:'+server.address().port;
 for(const owner of [true,false]){
  const ctx=await browser.newContext();
  await ctx.route(/^https:\/\/wa\.me\//,route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>WhatsApp navigation intercepted</title>'}));
  const page=await ctx.newPage();await page.goto(url);const {ref,asset,chatRef}=await page.evaluate(owner=>fixture(owner,owner),owner);
  const row=page.locator('[data-saved-post="post-0"][aria-current="true"]');await row.waitFor();
  assert.equal(await row.getAttribute('data-shared-post'),owner?ref.slice(0,22):ref);
  if(owner){await row.getByRole('button',{name:'Send video',exact:true}).click();await page.getByRole('dialog',{name:'Send video'}).getByRole('button',{name:'Send video',exact:true}).click();assert.equal(await page.evaluate(()=>linkCalls),0);
   await page.waitForFunction(()=>payload.length===1);assert.deepEqual(await page.evaluate(()=>payload.map(p=>[p.keys,p.fileHash])),[[['files'],asset]]);assert.equal(await page.getByRole('dialog').getByText('Post to X',{exact:true}).count(),0);
   await page.getByRole('button',{name:'Close',exact:true}).click();
  }else assert.equal(await row.getByRole('button',{name:'Send video',exact:true}).count(),1,'a reader can send the video privately too');
  const chat=page.locator('[data-saved-post="post-75"]');await chat.getByRole('button',{name:'Share post',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Share post'});
  await dialog.getByRole('button',{name:'Share',exact:true}).click();
  const shared=await page.evaluate(()=>payload.at(-1));assert.equal(shared.text,'Open this post on Same End.');assert(!shared.fileHash);
  assert.match(new URL(shared.url).hash,/^#go=[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\.[a-f0-9]{16}$/);
  assert.equal(new URL(shared.url).hash.split('.').at(-1),chatRef.slice(6,22));
  if(owner){
   const [popup]=await Promise.all([ctx.waitForEvent('page'),dialog.locator('[data-social="whatsapp"]').click()]);
   await popup.waitForURL(/^https:\/\/wa\.me\//,{waitUntil:'domcontentloaded'});
   assert.equal(await popup.title(),'WhatsApp navigation intercepted');
   const handoff=new URL(popup.url());
   assert.equal(handoff.origin,'https://wa.me');
   assert.equal(handoff.searchParams.get('text'),'Open this post on Same End.\n\n'+shared.url);
   whatsappLinkLength=shared.url.length;
   await popup.close();
  }
  await page.getByRole('button',{name:'Close',exact:true}).click();await page.evaluate(()=>removeSelected());assert.equal(await row.count(),0);await ctx.close();
 }
 console.log(JSON.stringify({passed:true,shortAndLongTargets:true,ownerVideoPayload:'files only',guestVideoExport:false,otherMemberWordsShared:false,prunedTargetRemoved:true,whatsappNavigationIntercepted:true,whatsappExactPostReference:true,whatsappLinkLength}));
}finally{await browser?.close();await new Promise(ok=>server.close(ok));}

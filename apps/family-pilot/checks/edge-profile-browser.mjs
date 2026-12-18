// Feasibility check only. No service, installer or new import path. Uses a temporary
// profile, a local coordinator, generated text and the same browser controls as a visitor.
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {chromium} from 'playwright';
import {pageProof,verifyPageProof} from '../page-manifest.mjs';
import {createControlServer} from '../server.mjs';
import {clickChatPost} from './test-nickname.mjs';
import {freshInvitation} from './fresh-invitation-browser.mjs';

const root=await mkdtemp(join(tmpdir(),'same-end-edge-profile-'));
const service=createControlServer({testMode:true,iceServers:[]});
const opts={channel:'chrome',headless:true,args:['--allow-loopback-in-peer-connection']};
let owner,holder,browser;
const checked=[];
try{
 await new Promise((ok,fail)=>service.server.once('error',fail).listen(0,'127.0.0.1',ok));
 const origin='http://127.0.0.1:'+service.server.address().port;
 const name='Edge profile test',words='A blue kite over the park.';
 const profile=async key=>chromium.launchPersistentContext(join(root,key),{...opts,serviceWorkers:'block'});
 async function visit(context,url=origin){
  await context.route(/^https?:/,r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const page=await context.newPage();
  page.setDefaultTimeout(30000);
  await page.goto(url);
  await page.waitForFunction(()=>window.sameEndPilotTest!==undefined);
  return page;
 }
 const connected=(page,role)=>page.waitForFunction(role=>window.sameEndPilotTest.snapshot().role===role,role);
 const read=page=>page.locator('#room-timeline').getByText(words,{exact:true}).first().waitFor();
 const select=async(page,descriptor)=>{
  const option=page.locator('#saved-pages option').filter({hasText:name});
  await option.waitFor({state:'attached'});
  assert.equal(await option.getAttribute('value'),descriptor.proof.roomId);
  await page.selectOption('#saved-pages',descriptor.proof.roomId);
  await page.click('#page-return');
  await connected(page,'host');
 };
 const valid=async record=>!!record&&Object.keys(record).sort().join(',')==='proof,sourceKey,version'&&
  record.version===1&&await verifyPageProof(record.proof,record.sourceKey);
 owner=await profile('owner');
 let host=await visit(owner);
 await host.fill('#entry-room-name',name);
 assert.equal(await host.isChecked('#entry-public'),false);
 await host.click('#start-chat');
 await connected(host,'host');
 await host.fill('#chat-text',words);
 await clickChatPost(host);
 await read(host);
 const first=await freshInvitation(host);
 const invitation=await freshInvitation(host);
 const afterRestart=await freshInvitation(host);
 assert.equal(new Set([first,invitation,afterRestart]).size,3);
 const roomId=new URLSearchParams(new URL(first).hash.slice(1)).get('go')?.split('.')[0];
 assert(roomId);
 const current=await host.waitForFunction(async id=>{
  const response=await fetch('/api/page',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'head',roomId:id})});
  const head=await response.json();
  return response.ok&&head.revision>=2?head:null;
 },roomId);
 const head=await current.jsonValue();
 const saved=await host.waitForFunction(async ({roomId:id,hash})=>{
  const get=request=>new Promise((ok,no)=>{request.onsuccess=()=>ok(request.result);request.onerror=()=>no(request.error)});
  const db=await get(indexedDB.open('same-end-lasting-pages'));
  try{
   const record=await get(db.transaction('owners').objectStore('owners').get(id));
   const {revision,hash:digest,previousHash,signature}=record.manifest;
   if(hash!==digest)return null;
   return {key:record.sourceKey,extractable:record.privateKey.extractable,proof:{roomId:id,revision,hash:digest,previousHash,signature}};
  }finally{db.close()}
 },head);
 const {key,extractable,proof}=await saved.jsonValue();
 assert.equal(key,head.sourceKey);
 assert.equal(extractable,false);
 const file=join(root,'pointer.json');
 await writeFile(file,JSON.stringify({version:1,sourceKey:key,proof:pageProof(proof)}),{flag:'wx',mode:0o600});
 const pointer=JSON.parse(await readFile(file,'utf8'));
 assert(await valid(pointer));
 assert(!await valid({...pointer,proof:{...pointer.proof,revision:pointer.proof.revision+1}}));
 assert(!await valid({...pointer,launch:'ignored'}));
 assert(!(await readFile(file,'utf8')).includes(words));
 checked.push('Ordinary private room, non-exportable owner key, signed JSON proof, modified proof rejected');
 console.log(checked.at(-1));

 browser=await chromium.launch(opts);
 const clean=await visit(await browser.newContext());
 await clean.waitForSelector('#start-chat:enabled');
 assert.equal(await clean.locator('#saved-pages option').count(),0);
 const unknown=await clean.evaluate(async id=>(await fetch('/api/directory?includeAway=1').then(r=>r.json())).rooms.some(r=>r.roomId===id),pointer.proof.roomId);
 assert.equal(unknown,false);
 await clean.context().close();
 holder=await profile('holder');
 const peer=await visit(holder,first);
 await connected(peer,'viewer');
 await read(peer);
 await owner.close();owner=undefined;
 await peer.waitForFunction(()=>window.sameEndPilotTest.snapshot().peers===0);
 checked.push('Authorised headless peer received the signed post and outlasted the owner process');
 console.log(checked.at(-1));
 const next=await visit(await browser.newContext(),invitation);
 await connected(next,'viewer');
 await read(next);
 assert.equal(await next.evaluate(()=>window.sameEndPilotTest.snapshot().peers),1);
 checked.push('Fresh invited browser received the post with only the holder online');
 console.log(checked.at(-1));
 await browser.close();browser=undefined;
 await holder.close();holder=undefined;
 // A restarted seed must use the same admitted viewer profile. The invitation
 // is kept in the test process, outside the public proof and any exported bytes.
 holder=await profile('holder');
 const returning=await visit(holder,first);
 await connected(returning,'viewer');
 await read(returning);
 assert.equal(await returning.evaluate(()=>window.sameEndPilotTest.snapshot().peers),0);
 browser=await chromium.launch(opts);
 const independent=await visit(await browser.newContext(),afterRestart);
 await connected(independent,'viewer');
 await read(independent);
 assert.equal(await independent.evaluate(()=>window.sameEndPilotTest.snapshot().peers),1);
 checked.push('Holder restarted with the owner offline and served a second fresh invited browser');
 console.log(checked.at(-1));
 await browser.close();browser=undefined;
 await holder.close();holder=undefined;
 owner=await profile('owner');
 host=await visit(owner);
 const restored=JSON.parse(await readFile(file,'utf8'));
 assert(await valid(restored));
 const latest=await (await fetch(origin+'/api/page',{method:'POST',headers:{'content-type':'application/json'},
  body:JSON.stringify({action:'head',roomId:restored.proof.roomId})})).json();
 assert.equal(latest.hash,restored.proof.hash);
 assert.equal(latest.revision,restored.proof.revision);
 await select(host,restored);
 await read(host);
 const late=await freshInvitation(host);
 browser=await chromium.launch(opts);
 const reader=await visit(await browser.newContext(),late);
 await connected(reader,'viewer');
 await read(reader);
 checked.push('Same owner profile restarted and served a fresh reader with no prior peer running');
 console.log(JSON.stringify({pass:true,scope:'local, text only',checked}));
}finally{
 await Promise.allSettled([owner?.close(),holder?.close(),browser?.close()]);
 await service.close();
 await rm(root,{recursive:true,force:true});
}

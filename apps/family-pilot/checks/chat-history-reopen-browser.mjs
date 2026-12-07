// A disposable shared-tab room on loopback. Both participants close the page before
// the shortened live session expires. The host returns using the same browser profile.
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';
import {chooseTestNickname} from './test-nickname.mjs';
import {freshInvitation} from './fresh-invitation-browser.mjs';

const control=createControlServer({testMode:true,testPageEpochMs:30_000,iceServers:[]});
const title='Generated programme for chat history';
const texts=Array.from({length:12},(_,i)=>'Chat history message '+String(i+1).padStart(2,'0'));
const previousApp=process.env.CHAT_HISTORY_PREVIOUS_APP;
const closeImmediately=process.env.CHAT_HISTORY_IMMEDIATE_CLOSE==='1';
let browser,returned=false,holdPublish=false;
const allowPublish=Promise.withResolvers(),publishStarted=Promise.withResolvers();

async function savedTexts(page){
 return page.evaluate(async()=>{
  const read=request=>new Promise((ok,no)=>{request.onsuccess=()=>ok(request.result);request.onerror=()=>no(request.error)});
  const db=await read(indexedDB.open('same-end-kept-pages'));
  try{
   const tx=db.transaction(['rooms','bytes']);
   const [room]=await read(tx.objectStore('rooms').getAll());
   if(!room?.page)return [];
   const texts=room.page.entries.filter(entry=>entry.kind==='text');
   return Promise.all(texts.map(async entry=>{
    const bytes=await read(tx.objectStore('bytes').get([room.page.roomId,entry.hash]));
    return bytes?JSON.parse(new TextDecoder().decode(bytes)).text:null;
   }));
  }finally{db.close()}
 });
}
async function waitForSaved(page,expected){
 const deadline=Date.now()+8000;
 do{
  const held=await savedTexts(page);
  if(expected.every(text=>held.includes(text)))return;
  await sleep(80);
 }while(Date.now()<deadline);
 assert.fail('All expected messages must reach the lasting page before this test continues');
}

try {
 await new Promise((ok,no)=>control.server.once('error',no).listen(0,'127.0.0.1',ok));
 const origin='http://127.0.0.1:'+control.server.address().port;
 browser=await chromium.launch({executablePath:process.env.PILOT_BROWSER,headless:false,
  args:['--auto-select-tab-capture-source-by-title='+title,'--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns']});
 const owner=await browser.newContext({serviceWorkers:'block'}),visitor=await browser.newContext({serviceWorkers:'block'});
 for(const context of [owner,visitor])await context.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin!==origin)return route.abort();
  if(holdPublish&&context===owner&&url.pathname==='/api/page'&&route.request().postDataJSON()?.action==='publish'){
   publishStarted.resolve();
   await allowPublish.promise;
  }
  if(!returned&&previousApp&&url.pathname==='/app.js')return route.fulfill({path:previousApp,contentType:'text/javascript'});
  if(url.pathname==='/fixture-programme')return route.fulfill({contentType:'text/html',body:'<title>'+title+'</title><canvas></canvas><script>setInterval(()=>{const c=document.querySelector("canvas").getContext("2d");c.fillRect(Date.now()%120,5,4,4)},80)</script>'});
  return route.continue();
 });
 const programme=await owner.newPage();await programme.goto(origin+'/fixture-programme');
 const host=await owner.newPage(),guest=await visitor.newPage();
 let expires=0;
 host.on('websocket',socket=>socket.on('framereceived',({payload})=>{
  try{const m=JSON.parse(payload);if(m.type==='welcome'&&m.role==='host'&&!expires)expires=m.expiresAtMs}catch{}
 }));
 await host.addInitScript(()=>{
  const devices=navigator.mediaDevices,get=devices.getDisplayMedia.bind(devices);
  devices.getDisplayMedia=async opts=>{
   const stream=await get(opts);
   window.capturedSurface=stream.getVideoTracks()[0]?.getSettings().displaySurface;
   return stream;
  };
 });
 await host.goto(origin);
 await host.locator('#entry-room-name').fill('Chat history test');
 await host.locator('#share-create').click();
 await host.waitForFunction(()=>window.capturedSurface==='browser');
 await guest.goto(await freshInvitation(host));
 await Promise.all([host,guest].map(page=>page.waitForFunction(()=>document.querySelector('#chat-status')?.textContent.startsWith('1 chat connection ready'))));
 await chooseTestNickname(host,'Host tester');await chooseTestNickname(guest,'Guest tester');
 for(const [i,words] of texts.entries()){
  const from=i%2?guest:host,to=i%2?host:guest;
  if(closeImmediately&&i===texts.length-1){
   await waitForSaved(host,texts.slice(0,-1));
   holdPublish=true;
  }
  if(i===1)await guest.locator('#chat-log li').filter({hasText:texts[0]}).getByRole('button',{name:/Reply/}).click();
  await from.locator('#chat-text').fill(words);await from.locator('#chat-send').click();
  await to.locator('#chat-log .chat-text').filter({hasText:words}).waitFor({state:'attached'});
 }
 const rendered=page=>page.locator('#chat-log .chat-text').allTextContents();
 assert.deepEqual(await rendered(host),texts);
 if(!closeImmediately)await waitForSaved(host,texts);
 assert(expires>Date.now(),'The participants must close the original live session before expiry');
 if(closeImmediately){
  // Hold the final publish response so the Leave path is exercised with a real pending write.
  await Promise.race([publishStarted.promise,sleep(5000).then(()=>{throw Error('The final publish did not start')})]);
  assert(await host.evaluate(()=>!dispatchEvent(new Event('beforeunload',{cancelable:true}))),'Closing while the final write is pending requests a warning');
  await host.locator('#leave').click();
  assert.equal(await host.locator('body').getAttribute('data-view'),'room');
  holdPublish=false;allowPublish.resolve();
  await host.waitForFunction(()=>document.body.dataset.view!=='room');
 }
 await host.close();await guest.close();await programme.close();
 await sleep(Math.max(0,expires-Date.now())+300);
 returned=true;
 const reopened=await owner.newPage();await reopened.goto(origin);
 await reopened.locator('#page-return').click();
 await reopened.waitForFunction(()=>document.body.dataset.view==='room'&&!document.querySelector('#chat-send').disabled);
 try {
  await reopened.waitForFunction(count=>document.querySelectorAll('#chat-log .chat-text').length===count,texts.length,{timeout:10000});
 }catch{ /* Include the actual recovered rows in the comparison. */ }
 const restored=await rendered(reopened);
 console.log(JSON.stringify({sharedTab:true,closeImmediately,upgraded:!!previousApp,live:texts.length,reopened:restored.length,ordered:JSON.stringify(restored)===JSON.stringify(texts)}));
 assert.deepEqual(restored,texts);
 assert.match(await reopened.locator('#chat-log li').filter({has:reopened.getByText(texts[1],{exact:true})}).locator('.chat-quote').textContent(),new RegExp(texts[0]));
 const newcomer=await visitor.newPage();await newcomer.goto(await freshInvitation(reopened));
 await newcomer.waitForFunction(expected=>[...document.querySelectorAll('#chat-log .chat-text')].map(node=>node.textContent).join('|')===expected.join('|'),texts,{timeout:18000});
 await chooseTestNickname(reopened,'Host tester');
 await reopened.locator('#chat-text').fill('Back in the room');await reopened.locator('#chat-send').click();
 await newcomer.locator('#chat-log .chat-text').filter({hasText:'Back in the room'}).waitFor({state:'attached'});
 assert.deepEqual(await rendered(newcomer),[...texts,'Back in the room']);
 console.log('Guest return and new message at the bottom passed.');
} finally {
 allowPublish.resolve();
 try{await browser?.close()}finally{await control.close()}
}

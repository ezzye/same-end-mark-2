// Run after npm run build. An owner and a reader in separate browser profiles; synthetic words only.
// KEEP_SCREENSHOTS=/absolute/dir node checks/keep-longer-browser.mjs
import {clickChatPost} from './test-nickname.mjs';
import {freshInvitation} from './fresh-invitation-browser.mjs';
import assert from 'node:assert/strict';
import {isAbsolute,join} from 'node:path';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';

const screenshots=process.env.KEEP_SCREENSHOTS;
assert.ok(!screenshots||isAbsolute(screenshots),'Screenshot directory must be an absolute path');
const launch={headless:true,args:['--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns'],...(process.env.PILOT_BROWSER?{executablePath:process.env.PILOT_BROWSER}:{channel:'chrome'})};
const service=createControlServer({testMode:true,iceServers:[]});
await new Promise((ok,no)=>service.server.once('error',no).listen(0,'127.0.0.1',ok));
const base='http://127.0.0.1:'+service.server.address().port;
const report={passed:false,checked:[]},timeout=30000;
let browser,stage='start';
const done=words=>{report.checked.push(words);stage=words;if(process.env.KEEP_STAGES==='1')console.error(words);};
const shot=async(page,name)=>{if(screenshots)await page.screenshot({path:join(screenshots,name+'.png')});};
const row=(page,text)=>page.locator('#room-timeline > li:visible').filter({hasText:text}).first();
const named=(scope,name)=>scope.getByRole('button',{name,exact:true});
try{
 browser=await chromium.launch(launch);
 const context=async(extra={})=>{
   const made=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,...extra});
   await made.route(request=>!request.href.startsWith(base+'/'),route=>route.abort());return made;
 };
 const open=async made=>{const page=await made.newPage();page.setDefaultTimeout(timeout);return page;};
 const owner=await context(),ownerPage=await open(owner);
 await ownerPage.goto(base);await ownerPage.locator('button[data-view-target=entry]').first().click();
 await ownerPage.locator('#lasting-pages summary').click();
 assert.equal(await ownerPage.locator('#keeper-attach-controls').isVisible(),false,'a browser is not offered the app\'s own controls');
 await ownerPage.fill('#page-name','Sunday match');await ownerPage.click('#page-create');
 await ownerPage.waitForFunction(()=>document.querySelector('#invite-output')?.value.includes('#go='));
 const link=await freshInvitation(ownerPage);
 const post=async words=>{await ownerPage.fill('#chat-text',words);await clickChatPost(ownerPage);};
 const first='The first goal went in early.',second='A long quiet spell after that.',third='Late equaliser from a corner.';
 await post(first);await post(second);await post(third);

 // The owner: Keep and Remove are plain buttons on every post and change the page for everyone.
 for(const words of [first,second,third]){
   await named(row(ownerPage,words).locator('.kept-actions'),'Keep').waitFor();
   await named(row(ownerPage,words).locator('.kept-actions'),'Remove').waitFor();
 }
 assert.equal(await ownerPage.getByText('Manage post',{exact:true}).count(),0);
 await named(row(ownerPage,first),'Keep').click();
 const kept=named(row(ownerPage,first),'Kept');await kept.waitFor();
 assert.equal(await kept.getAttribute('aria-pressed'),'true');
 done('the owner sees Keep and Remove on every post, and Keep shows as Kept');
 await ownerPage.locator('#kept-page-controls summary').click();
 await ownerPage.getByText(/MB used of a 5 GB limit\./).waitFor();
 await ownerPage.getByText('When the limit is reached, the oldest posts you have not kept make way, pictures and clips first. Kept posts are never taken.',{exact:true}).waitFor();
 await ownerPage.locator('#kept-page-controls input').fill('2');await named(ownerPage.locator('#kept-page-controls'),'Save limit').click();
 await ownerPage.getByText(/MB used of a 2 GB limit\./).waitFor();
 await shot(ownerPage,'phone-1-owner-keep-remove');
 await ownerPage.locator('#kept-page-controls summary').click();
 done('the owner sees what this device holds against its limit and can change the limit');

 // A reader: Keep and Remove change that reader's own device and nothing else.
 const reader=await context(),readerPage=await open(reader);
 await readerPage.goto(link);
 for(const words of [first,second,third])await row(readerPage,words).waitFor();
 if(process.env.KEEP_REAL_MEDIA==='1'){
 // Disable automatic pictures before publication, so Keep must request the file.
 await readerPage.locator('#clip-pictures-auto').evaluate(input=>{input.checked=false;input.dispatchEvent(new Event('change',{bubbles:true}));});
 assert.equal(await readerPage.locator('#clip-pictures-auto').isChecked(),false);
 // A real signed picture travels over the peer connection and Keep stores its bytes.
 const pictureCaption='A generated green picture for the reader.';
 const picture=await ownerPage.evaluate(async caption=>{
   const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;
   const ctx=canvas.getContext('2d');ctx.fillStyle='#147b35';ctx.fillRect(0,0,320,180);
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.8));
   const bytes=new Uint8Array(await blob.arrayBuffer());
   const sha256=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
   await window.sameEndPilotTest.publishFixtureProgrammeStill({caption,width:320,height:180,capturedAtMs:Date.now(),bytes:[...bytes]});return sha256;
 },pictureCaption);
 await row(readerPage,pictureCaption).waitFor({timeout:60000});
 const held=()=>readerPage.evaluate(async expected=>{
   const req=indexedDB.open('same-end-kept-pages',1);
   const db=await new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});
   const q=db.transaction('bytes').objectStore('bytes').getAll();
   const bytes=await new Promise((resolve,reject)=>{q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)});db.close();
   for(const value of bytes){const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',value))].map(x=>x.toString(16).padStart(2,'0')).join('');if(hash===expected)return true}return false;
 },picture);
 assert.equal(await held(),false,'picture bytes were not already stored before Keep');
 await named(row(readerPage,pictureCaption).locator('.kept-here'),'Keep').click();
 await named(row(readerPage,pictureCaption).locator('.kept-here'),'Kept here').waitFor();
 const until=Date.now()+60000;while(Date.now()<until&&!await held())await readerPage.waitForTimeout(250);
 assert(await held(),'Keep fetched and stored the exact peer picture');
 await readerPage.reload();await row(readerPage,pictureCaption).waitFor();
 await named(row(readerPage,pictureCaption).locator('.kept-here'),'Kept here').waitFor();
 assert(await held(),'the exact peer picture bytes persist after reload');
 done('a reader keeps a signed peer picture and its bytes persist after reload');
 readerPage.once('dialog',dialog=>void dialog.accept());
 await named(row(readerPage,pictureCaption).locator('.kept-here'),'Remove').click();
 await row(readerPage,pictureCaption).waitFor({state:'hidden'});
 const removalDeadline=Date.now()+15000;while(Date.now()<removalDeadline&&await held())await readerPage.waitForTimeout(250);
 assert.equal(await held(),false,'Remove drops the reader picture bytes');
 await row(ownerPage,pictureCaption).waitFor();
 done('removing the picture drops its local bytes while the owner retains the post');
 await readerPage.locator('#kept-page-controls summary').click();
 await named(readerPage.locator('#kept-page-controls'),'Show the post I removed from this device').click();
 await row(readerPage,pictureCaption).waitFor();
 await readerPage.locator('#kept-page-controls summary').click();
 }
 assert.equal(await readerPage.locator('#room-timeline .kept-actions').count(),0,'a reader never gets the owner\'s controls');
 await named(row(readerPage,first).locator('.kept-here'),'Keep').click();
 await named(row(readerPage,first).locator('.kept-here'),'Kept here').waitFor();
 await named(row(ownerPage,second),'Keep').waitFor();
 done('a reader keeps a post on their own device; the owner\'s page is unchanged');
 readerPage.once('dialog',dialog=>{assert.match(dialog.message(),/off this device\? It stays in the room for everyone else\./);void dialog.accept();});
 await named(row(readerPage,second).locator('.kept-here'),'Remove').click();
 await row(readerPage,second).waitFor({state:'hidden'});
 await readerPage.getByText('Removed from this device. It is still in the room for everyone else.',{exact:true}).waitFor();
 await row(ownerPage,second).waitFor();
 await shot(readerPage,'phone-2-reader-kept-and-removed');
 done('a reader removes a post from their own device; the owner still has it');

 await readerPage.reload();
 await row(readerPage,first).waitFor();await row(readerPage,third).waitFor();
 await named(row(readerPage,first).locator('.kept-here'),'Kept here').waitFor();
 assert.equal(await row(readerPage,second).count(),0);
 done('the reader\'s choices are still there after the page is opened again');
 await readerPage.locator('#kept-page-controls summary').click();
 await readerPage.getByText('When the limit is reached, the oldest posts you have not kept here make way. This changes your device only.',{exact:true}).waitFor();
 await readerPage.locator('#kept-page-controls').scrollIntoViewIfNeeded();
 await shot(readerPage,'phone-3-reader-storage');
 await named(readerPage.locator('#kept-page-controls'),'Show the post I removed from this device').click();
 await row(readerPage,second).waitFor();
 await readerPage.locator('#kept-page-controls summary').click();
 done('the reader brings back what they removed');

 // The owner's page decides what is in the room: a post the owner removes goes from the reader too, kept or not.
 ownerPage.once('dialog',dialog=>{assert.match(dialog.message(),/goes from every device in the room/);void dialog.accept();});
 await named(row(ownerPage,first),'Kept').click();await named(row(ownerPage,first),'Keep').waitFor();
 await named(row(ownerPage,first),'Remove').click();
 await row(ownerPage,first).waitFor({state:'hidden'});
 await row(readerPage,first).waitFor({state:'hidden'});
 await readerPage.waitForFunction(()=>!Object.keys(localStorage).some(key=>key.startsWith('same-end.local-keep.v2:')&&localStorage.getItem(key)==='k'));
 done('a post the owner removes goes from the reader\'s device even when the reader kept it');

 // A reader who explicitly turned off temporary copies still controls what they see and can consent to storage from Keep.
 const memoryReader=await context();
 await memoryReader.addInitScript(()=>{
   if(!localStorage.getItem('same-end.temporary-original-clips.v1'))localStorage.setItem('same-end.temporary-original-clips.v1','off');
 });
 const memoryPage=await open(memoryReader);
 await memoryPage.goto(await freshInvitation(ownerPage));
 const keepOnMemory=named(row(memoryPage,second).locator('.kept-here'),'Keep');
 await keepOnMemory.waitFor();
 memoryPage.once('dialog',dialog=>{assert.match(dialog.message(),/may also save other posts, clips and audio/);void dialog.dismiss();});
 await keepOnMemory.click();
 assert.equal(await memoryPage.evaluate(()=>localStorage.getItem('same-end.temporary-original-clips.v1')),'off');
 memoryPage.once('dialog',dialog=>void dialog.accept());
 await named(row(memoryPage,third).locator('.kept-here'),'Remove').click();
 await row(memoryPage,third).waitFor({state:'hidden'});
 memoryPage.once('dialog',dialog=>void dialog.accept());
 await keepOnMemory.click();
 await named(row(memoryPage,second).locator('.kept-here'),'Kept here').waitFor();
 assert.equal(await memoryPage.evaluate(()=>localStorage.getItem('same-end.temporary-original-clips.v1')),'on');
 assert.equal(await row(memoryPage,third).count(),0);
 await memoryReader.close();
 done('a reader can Remove with storage off and Keep after consenting to temporary copies');

 // Keep a room for longer: opened from People and from About, with the choice to hold the screen on.
 await readerPage.locator('#se-tabs [data-tab=people]').click();
 await named(readerPage.locator('#people-dialog'),'Keep a room for longer').click();
 const apps=readerPage.locator('#apps-dialog');
 await apps.getByRole('heading',{name:'Keep a room for longer',exact:true}).waitFor();
 await apps.getByText(/A phone can suspend a browser tab when you lock the screen or switch apps/).waitFor();
 await apps.getByText(/In someone else's room, Keep holds a copy on this device/).waitFor();
 const awake=apps.locator('#stay-awake');
 if(await apps.locator('#stay-awake-row').isVisible()){
   await awake.check();
   await apps.locator('#stay-awake-status').filter({hasText:/screen/}).waitFor();
   assert.equal(await readerPage.evaluate(()=>localStorage.getItem('same-end.stay-awake.v1')),'on');
   done('a phone\'s browser can be asked to keep its screen on while in a room');
 }
 await shot(readerPage,'phone-4-keep-for-longer');
 await named(apps,'Close').click();
 assert(await readerPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no sideways scrolling at phone width');
 done('Keep a room for longer opens from People and says plainly what keeps a room');

 // Inside the Android app the page says "keep" with the room's name, and "stop" when the room is left.
 const phone=await context({userAgent:'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36 SameEndAndroid/0.1.0'});
 await phone.addInitScript(()=>{window.shellSaid=[];window.sameEndAndroid={postMessage:message=>window.shellSaid.push(message)};});
 const phonePage=await open(phone);
 await phonePage.goto(base);await phonePage.locator('button[data-view-target=entry]').first().click();
 await phonePage.locator('#lasting-pages summary').click();
 await phonePage.locator('#keeper-attach-controls').waitFor();
 await phonePage.fill('#keeper-invitation',await freshInvitation(ownerPage));await named(phonePage,'Keep this room in this app').click();
 await row(phonePage,third).waitFor();
 await phonePage.waitForFunction(()=>window.shellSaid.some(message=>message.startsWith('keep:')));
 await phonePage.waitForFunction(()=>window.shellSaid.includes('keep:Sunday match'),undefined,{timeout:15000});
 assert.equal(await phonePage.locator('#room-timeline .kept-here').count(),0,'the app holds the whole room, so it offers no choice post by post');
 assert.equal(await phonePage.locator('#stay-awake-row').isVisible(),false);
 await row(phonePage,third).scrollIntoViewIfNeeded();
 await shot(phonePage,'phone-5-android-app-keeping');
 await phonePage.evaluate(()=>window.dispatchEvent(new Event('same-end-shell-stop')));
 await phonePage.waitForFunction(()=>window.shellSaid.at(-1)==='stop');
 done('the Android app is told to keep the named room, and to stop when Stop keeping is pressed');
 report.passed=true;
}catch(error){report.failedAfter=stage;report.error=String(error?.stack??error);process.exitCode=1;}
finally{await browser?.close();await service.close();console.log(JSON.stringify(report,null,1));}
